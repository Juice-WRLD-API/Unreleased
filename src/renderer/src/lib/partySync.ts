import { getAudioCurrentTime, getAudioDuration, seekAudio, usePlayerLoading } from '../components/Player'
import { showAppToast } from './appToast'
import { partyTrackOf, samePartyTrack, trackFromParty } from './partyApi'
import type { PartyState } from './partyApi'
import { currentPosition, onPartyState, requestPartySync, sendPartyState } from './partySocket'
import { partySoundToSend } from './partyEq'
import { canControlParty, isPartyHost, usePartyStore } from '../store/partyStore'
import { IS_FLOAT_WINDOW, useStore } from '../store/useStore'

// Keeps this window's player in step with the listening party.
//  - A controller (the host, or anyone while the host lets everyone control)
//    sends what it plays: on every track change, play or pause and seek, and
//    every few seconds while playing so late joiners and drift stay right.
//  - Everyone else follows: loads the party's track, plays or pauses with it,
//    and seeks when their position drifts too far from the party's.
// A follower who plays, pauses or picks something on their own stops
// following until they press Sync, rather than being fought by the party.
// On a page nobody has touched yet, following waits for the first tap.
// Main window only: pop-outs mirror the main window's player.

const TICK_MS = 1000
const HEARTBEAT_MS = 5000
const SEND_DELAY_MS = 250
// Store changes this soon after we applied the party's state are our own.
const OURS_MS = 1500
// How far off a follower may be before seeking (seconds).
const DRIFT_PLAYING_S = 0.75
const DRIFT_PAUSED_S = 0.3
// A seek buffers for a moment, which puts the follower behind again; give
// each correction time to land and widen the window after repeated ones, or a
// slow connection would seek forever.
const CORRECTION_GAP_MS = 4000
const MAX_DRIFT_S = 4
// A controller's position jumping this far between ticks is a seek.
const SEEK_JUMP_S = 2
// Within this many seconds of the end, a stop or a new track is the song
// finishing, not the listener acting.
const END_SLACK_S = 2.5

let started = false
let oursUntil = 0
let applyToken = 0
let applying = false
let sendTimer: ReturnType<typeof setTimeout> | null = null
let lastSentAt = 0
let lastCorrectionAt = 0
let corrections = 0
let lastTick: { trackId: string | null; pos: number; dur: number; at: number; playing: boolean } | null = null

function ours(): void {
  oursUntil = Date.now() + OURS_MS
}

function isOurs(): boolean {
  return Date.now() < oursUntil
}

function inParty(): boolean {
  return !!usePartyStore.getState().party
}

function controller(): boolean {
  return canControlParty(usePartyStore.getState())
}

/** The party's song has run out and the next state hasn't come yet: hold
 *  still, or the follower would load or restart the song that just ended.
 *  `localDuration` is this player's own length of the same song. */
function partyOver(state: PartyState, localDuration = 0): boolean {
  if (!state.playing || !state.track) return false
  const dur = localDuration || state.track.duration
  return dur > 0 && currentPosition(state) >= dur - (localDuration ? 1 : -1)
}

/** State from someone else, that this player should follow. */
function followable(state: PartyState | null): state is PartyState {
  const p = usePartyStore.getState()
  return !!state && !!p.me && state.by !== p.me.id && p.following
}

// ── controller side ─────────────────────────────────────────────────────────

function broadcastNow(): void {
  sendTimer = null
  if (!inParty() || !controller()) return
  const st = useStore.getState()
  // Mid-load the element can still report the last song's length.
  const track = partyTrackOf(st.currentTrack, usePlayerLoading.getState().on ? undefined : getAudioDuration())
  const sent = sendPartyState({
    track,
    playing: !!track && st.isPlaying,
    position: track ? Math.max(0, getAudioCurrentTime()) : 0,
    eq: partySoundToSend(),
  })
  if (sent) lastSentAt = Date.now()
}

/** Coalesce a burst of changes (track + play) into one frame. */
export function broadcastPartyState(): void {
  if (sendTimer) clearTimeout(sendTimer)
  sendTimer = setTimeout(broadcastNow, SEND_DELAY_MS)
}

// ── autoplay ────────────────────────────────────────────────────────────────
// A browser won't start sound on a page nobody has touched (opened from an
// invite link, or reloaded). Trying anyway ends with the player's recovery
// skipping songs, so playback waits for the first tap or key press.

let stopTapWait: (() => void) | null = null

function soundBlocked(): boolean {
  const activation = (navigator as unknown as { userActivation?: { hasBeenActive: boolean } }).userActivation
  return !!activation && !activation.hasBeenActive
}

function waitForTap(): void {
  if (stopTapWait) return
  const events = ['pointerup', 'keydown'] as const
  const onTap = (): void => {
    stopTapWait?.()
    // After the tapped control's own handler, so this doesn't undo it.
    setTimeout(() => {
      const state = usePartyStore.getState().state
      if (followable(state)) void apply(state)
    }, 0)
  }
  stopTapWait = () => {
    for (const name of events) window.removeEventListener(name, onTap, true)
    stopTapWait = null
    usePartyStore.setState({ awaitingTap: false })
  }
  for (const name of events) window.addEventListener(name, onTap, true)
  usePartyStore.setState({ awaitingTap: true })
  showAppToast('Tap anywhere to listen along.', { tone: 'info' })
}

// ── follower side ───────────────────────────────────────────────────────────

async function apply(state: PartyState): Promise<void> {
  const token = ++applyToken
  const st = useStore.getState()
  if (!state.track) {
    if (st.isPlaying) { ours(); st.setIsPlaying(false) }
    return
  }
  if (state.playing && soundBlocked()) { waitForTap(); return }
  if (!samePartyTrack(partyTrackOf(st.currentTrack), state.track)) {
    if (partyOver(state)) return
    applying = true
    try {
      const track = await trackFromParty(state.track)
      if (token !== applyToken || !inParty()) return
      ours()
      useStore.getState().playTrack(track, [track])
      if (!state.playing) useStore.getState().setIsPlaying(false)
      corrections = 0
      lastCorrectionAt = 0
    } catch (e) {
      if (token === applyToken) showAppToast(`Couldn’t load the party’s song: ${(e as Error).message}`)
    } finally {
      if (token === applyToken) applying = false
    }
    return
  }
  if (partyOver(state, getAudioDuration())) return
  if (st.isPlaying !== state.playing) { ours(); st.setIsPlaying(state.playing) }
  correctDrift(state, true)
}

function correctDrift(state: PartyState, now = false): void {
  if (usePlayerLoading.getState().on) return
  const dur = getAudioDuration()
  if (!dur || !Number.isFinite(dur)) return
  const expected = currentPosition(state)
  if (expected >= dur - 0.5) return
  const actual = getAudioCurrentTime()
  const base = state.playing ? DRIFT_PLAYING_S : DRIFT_PAUSED_S
  const limit = Math.min(MAX_DRIFT_S, base * 2 ** corrections)
  const off = Math.abs(expected - actual)
  if (off <= base) { corrections = 0; return }
  if (off <= limit) return
  if (!now && Date.now() - lastCorrectionAt < CORRECTION_GAP_MS) return
  ours()
  seekAudio(expected)
  lastCorrectionAt = Date.now()
  corrections = Math.min(corrections + 1, 3)
}

function onRemoteState(state: PartyState | null, fromSnapshot: boolean): void {
  if (!inParty()) return
  // Rejoining as the host: this player is the source, so say what it plays.
  if (fromSnapshot && controller() && (!state || state.by === usePartyStore.getState().me?.id)) {
    broadcastPartyState()
    return
  }
  if (!followable(state)) return
  // A newer frame replaces one still waiting on its song to load.
  void apply(state)
}

/** Follow the party again after playing on your own. */
export function syncToParty(): void {
  const p = usePartyStore.getState()
  if (!p.party) return
  usePartyStore.setState({ following: true })
  // The newest state too, in case a frame went missing while on our own.
  requestPartySync()
  corrections = 0
  lastCorrectionAt = 0
  const state = usePartyStore.getState().state
  if (followable(state)) void apply(state)
}

function stopFollowing(): void {
  if (!usePartyStore.getState().following) return
  usePartyStore.setState({ following: false })
  showAppToast('You’re listening on your own now.', { tone: 'info', action: { label: 'Sync with party', onClick: syncToParty } })
}

/** The song just ran out, so whatever the player does next isn't the listener. */
function endedNaturally(trackId: string | null): boolean {
  const t = lastTick
  return !!t && t.trackId === trackId && t.dur > 0 && t.pos >= t.dur - END_SLACK_S
}

/** Only whoever sent the last state repeats it, so two controllers never
 *  talk over each other; the host takes over when that member is gone. */
function keepsHeartbeat(state: PartyState | null): boolean {
  const p = usePartyStore.getState()
  if (!p.party || !p.me) return false
  if (!state || state.by === p.me.id) return true
  if (p.party.hostId !== p.me.id) return false
  return !p.party.members.some((m) => m.id === state.by && !m.away)
}

// ── wiring ──────────────────────────────────────────────────────────────────

function tick(): void {
  const p = usePartyStore.getState()
  if (!p.party) { lastTick = null; stopTapWait?.(); return }
  const st = useStore.getState()
  const now = Date.now()
  const loading = usePlayerLoading.getState().on
  const pos = getAudioCurrentTime()
  const prev = lastTick
  lastTick = { trackId: st.currentTrack?.id ?? null, pos, dur: getAudioDuration(), at: now, playing: st.isPlaying }

  const state = p.state
  if (controller() && !isOurs() && !loading) {
    if (prev && prev.trackId === lastTick.trackId) {
      const speed = st.playbackSpeed || 1
      const expected = prev.playing && st.isPlaying ? prev.pos + ((now - prev.at) / 1000) * speed : prev.pos
      if (Math.abs(pos - expected) > (st.isPlaying ? SEEK_JUMP_S : 0.5)) { broadcastPartyState(); return }
    }
    if (st.isPlaying && now - lastSentAt > HEARTBEAT_MS && keepsHeartbeat(state)) broadcastPartyState()
  }

  if (!followable(state) || applying) return
  if (state.playing && soundBlocked()) { waitForTap(); return }
  if (!samePartyTrack(partyTrackOf(st.currentTrack), state.track)) {
    void apply(state)
    return
  }
  if (partyOver(state, getAudioDuration())) return
  if (st.isPlaying !== state.playing && !loading && state.track) {
    ours()
    st.setIsPlaying(state.playing)
    return
  }
  correctDrift(state)
}

/** Start following and broadcasting for this window. Main window only. */
export function startPartySync(): () => void {
  if (started || IS_FLOAT_WINDOW) return () => {}
  started = true
  const offState = onPartyState(onRemoteState)

  const offPlayer = useStore.subscribe((s, prev) => {
    const trackChanged = s.currentTrack?.id !== prev.currentTrack?.id
    const playChanged = s.isPlaying !== prev.isPlaying
    if ((!trackChanged && !playChanged) || !inParty() || isOurs()) return
    if (controller()) { broadcastPartyState(); return }
    const p = usePartyStore.getState()
    if (!p.following || !p.state?.track) return
    if (endedNaturally(prev.currentTrack?.id ?? null)) return
    // A follower whose player already matches the party (they pressed play
    // as the party resumed) is still following.
    if (samePartyTrack(partyTrackOf(s.currentTrack), p.state.track) && s.isPlaying === p.state.playing) return
    stopFollowing()
  })

  // The host's EQ is the party's sound: send it on when it changes.
  const offEq = useStore.subscribe((s, prev) => {
    if (s.eqEnabled === prev.eqEnabled && s.eqGains === prev.eqGains && s.eqBoost === prev.eqBoost && s.audioFx === prev.audioFx) return
    if (isPartyHost(usePartyStore.getState())) broadcastPartyState()
  })

  // A controller's song finishing loading puts it back at a known position.
  const offLoading = usePlayerLoading.subscribe((s, prev) => {
    if (prev.on && !s.on && inParty() && controller() && !isOurs() && keepsHeartbeat(usePartyStore.getState().state)) broadcastPartyState()
  })

  const timer = setInterval(tick, TICK_MS)
  return () => {
    started = false
    offState()
    offPlayer()
    offEq()
    offLoading()
    clearInterval(timer)
    stopTapWait?.()
    if (sendTimer) clearTimeout(sendTimer)
  }
}
