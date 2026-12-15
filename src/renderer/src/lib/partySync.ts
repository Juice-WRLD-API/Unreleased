import { getAudioCurrentTime, getAudioDuration, getAudioTrackId, seekAudio, usePlayerLoading } from '../components/Player'
import { showAppToast } from './appToast'
import { partyTrackKey, partyTrackNow, partyTrackOf, samePartyTrack, shareableQueue, trackFromParty } from './partyApi'
import type { PartyQueue, PartyState, PartyTrack } from './partyApi'
import { currentPosition, onPartyQueue, onPartyState, requestPartySync, sendPartyQueue, sendPartyState } from './partySocket'
import { partySoundToSend } from './partyEq'
import { fillPlayingTracks } from './fillTracks'
import { onPlayerSeek, playerReason } from './playerIntent'
import { canControlParty, isPartyHost, usePartyStore } from '../store/partyStore'
import { IS_FLOAT_WINDOW, useStore } from '../store/useStore'
import type { Track } from '../types'

// Keeps this window's player in step with the listening party.
//  - A controller (the host, or anyone while the host lets everyone control)
//    sends what it plays when they play, skip, pause or seek, and what is up
//    next whenever that changes, so the queue is the same for everyone.
//  - One controller at a time is the driver: whoever changed the party last,
//    or the host once they are gone. Only the driver moves the party on when a
//    song runs out, and repeats its position every few seconds. The others'
//    copies end a moment apart, and each reporting its own ending would stop
//    the party or pull it back to the song that just finished.
//  - Everyone else follows: moves to the party's track in their own copy of
//    the queue, plays or pauses with it, and seeks when they drift too far.
// A follower who can't control the party and plays, pauses or picks something
// stops following until they press Sync, rather than being fought by it.
// On a page nobody has touched yet, following waits for the first tap.
// Main window only: pop-outs mirror the main window's player.

const TICK_MS = 1000
const HEARTBEAT_MS = 5000
// Changes made together (track and play) go out as one frame, and a run of
// skips as a few: the server drops what comes much faster.
const SEND_DELAY_MS = 30
const SEND_GAP_MS = 250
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
// The driver's song starts a moment after its frame says, while it loads. It
// sends another once it plays, so don't chase the first one.
const FRESH_START_MS = 1500
// This close to the end, a follower whose copy already ran out waits for the
// party's next song instead of going back for the last seconds.
const NEAR_END_S = 4
// A driver this far past the end of its song isn't coming back (its tab was
// put to sleep, its connection died): another controller moves the party on.
const HOST_TAKEOVER_S = 4
const OTHERS_TAKEOVER_S = 8

let started = false
/** Set while this file changes the store, so those changes aren't read as the
 *  listener's. Store subscribers run inside the change. */
let applying = false
let loadToken = 0
let loadingTrack = false
let sendTimer: ReturnType<typeof setTimeout> | null = null
/** A state on its way out: 'news' when the listener changed something, which
 *  comes after whatever the party says meanwhile, 'repeat' when it only says
 *  again where we are, which anyone's change replaces. */
let owed: 'news' | 'repeat' | null = null
let lastSentAt = 0
let lastCorrectionAt = 0
let corrections = 0
/** Ticks in a row this follower's queue hasn't been the party's. */
let queueOff = 0
let clock: { trackId: string; pos: number; at: number; playing: boolean } | null = null
let measured: { trackId: string; duration: number } | null = null
/** The party's song that already ran out here, and how long it really was. */
let ahead: { track: PartyTrack; duration: number } | null = null

function asParty(change: () => void): void {
  applying = true
  try { change() } finally { applying = false }
  clock = null
}

function forget(): void {
  loadToken++
  loadingTrack = false
  if (sendTimer) clearTimeout(sendTimer)
  sendTimer = null
  owed = null
  corrections = 0
  lastCorrectionAt = 0
  queueOff = 0
  clock = null
  ahead = null
}

function inParty(): boolean {
  return !!usePartyStore.getState().party
}

function controller(): boolean {
  return canControlParty(usePartyStore.getState())
}

/** Who moves the party on: whoever sent the last state, or the host when that
 *  member is gone or may not control it any more. */
function driverId(): number | null {
  const { party, state } = usePartyStore.getState()
  if (!party) return null
  if (!state || state.by === party.hostId) return party.hostId
  const there = party.members.some((m) => m.id === state.by && !m.away)
  return there && party.everyoneControls ? state.by : party.hostId
}

function driving(): boolean {
  const p = usePartyStore.getState()
  return !!p.me && driverId() === p.me.id && (p.following || p.state?.by === p.me.id)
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

function flush(): void {
  sendTimer = null
  if (!inParty() || !controller()) { owed = null; return }
  const st = useStore.getState()
  // Still picking which version of the song plays; the pick sends it.
  if (st.versionSwapPending != null && st.versionSwapPending === st.currentTrack?.id) return
  if (owed) {
    owed = null
    // Until the player has loaded it, the element's times are the last song's.
    const loaded = getAudioTrackId() === st.currentTrack?.id
    const track = partyTrackOf(st.currentTrack, !loaded || usePlayerLoading.getState().on ? undefined : getAudioDuration())
    const sent = sendPartyState({
      track,
      playing: !!track && st.isPlaying,
      position: track ? Math.max(0, loaded ? getAudioCurrentTime() : st.currentTime) : 0,
      eq: partySoundToSend(),
    })
    if (sent) {
      lastSentAt = Date.now()
      usePartyStore.setState({ following: true })
    }
  }
  shareQueue()
}

function schedule(): void {
  if (sendTimer) return
  sendTimer = setTimeout(flush, Math.max(SEND_DELAY_MS, lastSentAt + SEND_GAP_MS - Date.now()))
}

/** Tell the party what this controller plays. */
function broadcast(): void {
  owed = 'news'
  ahead = null
  schedule()
}

/** The driver says again where it is. */
function repeatState(): void {
  owed ??= 'repeat'
  schedule()
}

// ── the shared queue ────────────────────────────────────────────────────────

type QueueState = Pick<ReturnType<typeof useStore.getState>, 'queue' | 'queueIndex' | 'radioMode' | 'radioNext'>

function upcomingOf(st: QueueState): Track[] {
  const rest = st.queue.slice(st.queueIndex + 1)
  return st.radioMode && st.radioNext ? [...rest, st.radioNext] : rest
}

function queueKey(tracks: readonly PartyTrack[]): string {
  return tracks.map(partyTrackKey).join('\n')
}

function keyOfUpcoming(st: QueueState): string {
  return queueKey(shareableQueue(upcomingOf(st)).tracks)
}

/** The party's queue, however it last changed; null when it has none. */
function partyQueueKey(): string | null {
  const { queue } = usePartyStore.getState()
  return queue ? queueKey(queue.tracks) : null
}

function shareQueue(): void {
  const p = usePartyStore.getState()
  if (!controller() || !(p.following || driving())) return
  const st = useStore.getState()
  const { tracks, cut } = shareableQueue(upcomingOf(st))
  if (queueKey(tracks) === partyQueueKey()) return
  // A list that was cut short when it came to us still is when we pass it on.
  const last = tracks[tracks.length - 1]
  const partyLast = p.queue?.more ? p.queue.tracks[p.queue.tracks.length - 1] : undefined
  const more = cut || !!st.queueFilter?.hasMore || (!!last && !!partyLast && partyTrackKey(last) === partyTrackKey(partyLast))
  sendPartyQueue({ tracks, more })
}

/** Make what's up next here the same as the party's. */
function takeQueue(queue: PartyQueue): void {
  const st = useStore.getState()
  if (!st.currentTrack || queueKey(queue.tracks) === keyOfUpcoming(st)) return
  // Our own copies where we have them: they carry more than the party sends.
  const mine = upcomingOf(st)
  const known = new Map<string, Track>()
  for (const track of [...st.queue, ...mine]) {
    const t = partyTrackOf(track)
    if (t) known.set(partyTrackKey(t), track)
  }
  const tracks = queue.tracks.map((t) => known.get(partyTrackKey(t)) ?? partyTrackNow(t))
  if (queue.more && queue.tracks.length) {
    // The list was cut short. If it came from this queue, the rest is here.
    const last = partyTrackKey(queue.tracks[queue.tracks.length - 1])
    for (let i = mine.length - 1; i >= 0; i--) {
      const t = partyTrackOf(mine[i])
      if (t && partyTrackKey(t) === last) { tracks.push(...mine.slice(i + 1)); break }
    }
  }
  const pick = st.radioMode ? partyTrackOf(st.radioNext) : null
  const sameRadio = !!pick && queue.tracks.some((t) => partyTrackKey(t) === partyTrackKey(pick))
  asParty(() => useStore.getState().followUpcoming(tracks, st.radioMode ? sameRadio : queue.more))
  fillIn()
}

function onRemoteQueue(queue: PartyQueue | null): void {
  const p = usePartyStore.getState()
  if (!p.party || !p.me || !queue || queue.by === p.me.id || !p.following) return
  // Ours is about to go out, if it still differs from this one.
  if (owed !== 'news') takeQueue(queue)
}

/** The rest of the current and next song, which the party doesn't send. */
function fillIn(): void {
  fillPlayingTracks(asParty)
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
      // Our own state counts too while nothing is loaded: the one playing
      // reloaded this page (see onRemoteState).
      if (state && inParty() && (followable(state) || !useStore.getState().currentTrack)) apply(state)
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

/** Where the party's track is in this queue: just ahead or behind first. */
function placeInQueue(track: PartyTrack): number {
  const { queue, queueIndex } = useStore.getState()
  const is = (i: number): boolean => samePartyTrack(partyTrackOf(queue[i]), track)
  for (let i = queueIndex + 1; i < queue.length; i++) if (is(i)) return i
  for (let i = queueIndex - 1; i >= 0; i--) if (is(i)) return i
  return -1
}

function moveTo(target: PartyTrack, state: PartyState, track?: Track): void {
  const st = useStore.getState()
  const at = placeInQueue(target)
  const pick = st.radioMode ? partyTrackOf(st.radioNext) : null
  asParty(() => {
    if (at >= 0) {
      st.followTrack(st.queue[at], { playing: state.playing, at })
    } else if (pick && samePartyTrack(pick, target) && st.queueIndex === st.queue.length - 1) {
      st.nextTrack()
      if (!state.playing) useStore.getState().setIsPlaying(false)
    } else {
      // Keep what's up next only if it is the party's already.
      const keep = partyQueueKey() === keyOfUpcoming(st)
      const rest = usePartyStore.getState().queue?.tracks ?? []
      st.followTrack(track ?? partyTrackNow(target), { playing: state.playing, upcoming: keep ? undefined : rest.map(partyTrackNow) })
    }
  })
  corrections = 0
  lastCorrectionAt = 0
  fillIn()
}

async function load(target: PartyTrack, state: PartyState): Promise<void> {
  const token = ++loadToken
  loadingTrack = true
  try {
    const track = await trackFromParty(target)
    if (token !== loadToken || !inParty() || owed === 'news') return
    const now = usePartyStore.getState().state
    moveTo(target, followable(now) && samePartyTrack(now.track, target) ? now : state, track)
  } catch (e) {
    if (token === loadToken) showAppToast(`Couldn’t load the party’s song: ${(e as Error).message}`)
  } finally {
    if (token === loadToken) loadingTrack = false
  }
}

/** This player's copy of the party's song ran out a little early: stay where
 *  it went until the party gets there too. */
function waitingForNext(state: PartyState): boolean {
  if (!ahead) return false
  if (state.playing && samePartyTrack(state.track, ahead.track) && currentPosition(state) >= ahead.duration - NEAR_END_S) return true
  ahead = null
  return false
}

function ranOutHere(track: Track | null): void {
  const t = partyTrackOf(track)
  const state = usePartyStore.getState().state
  if (!t || !state?.playing || !samePartyTrack(t, state.track)) return
  ahead = { track: t, duration: measured?.trackId === track?.id ? measured!.duration : t.duration }
}

function apply(state: PartyState): void {
  // A newer state replaces one still waiting on its song to load.
  loadToken++
  loadingTrack = false
  const st = useStore.getState()
  if (!state.track) {
    if (st.isPlaying) asParty(() => st.setIsPlaying(false))
    return
  }
  if (state.playing && soundBlocked()) { waitForTap(); return }
  if (waitingForNext(state)) return
  if (!samePartyTrack(partyTrackOf(st.currentTrack), state.track)) {
    if (partyOver(state)) return
    // A song sent without its file has to be looked up first.
    if (state.track.kind === 'song' && !state.track.path && placeInQueue(state.track) < 0) void load(state.track, state)
    else moveTo(state.track, state)
    return
  }
  if (partyOver(state, getAudioDuration())) return
  if (st.isPlaying !== state.playing) asParty(() => st.setIsPlaying(state.playing))
  correctDrift(state, true)
}

function startingUp(state: PartyState): boolean {
  return state.playing && state.position < 1 && currentPosition(state) - state.position < FRESH_START_MS / 1000
}

function correctDrift(state: PartyState, now = false): void {
  if (usePlayerLoading.getState().on || getAudioTrackId() !== useStore.getState().currentTrack?.id) return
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
  asParty(() => seekAudio(expected))
  lastCorrectionAt = Date.now()
  corrections = Math.min(corrections + 1, 3)
}

function onRemoteState(state: PartyState | null, fromSnapshot: boolean): void {
  if (!inParty()) { forget(); return }
  if (fromSnapshot) {
    ahead = null
    if (controller() && (!state || state.by === usePartyStore.getState().me?.id)) {
      if (useStore.getState().currentTrack || !state?.track) {
        // Rejoining as the one playing: this player is the source.
        broadcast()
        return
      }
      // Back from a reload with an empty player: pick the party up again
      // rather than stopping it.
      apply(state)
      return
    }
  }
  // The listener just did something; that goes out next and comes after this.
  if (owed === 'news' || !followable(state)) return
  owed = null
  apply(state)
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
  owed = null
  ahead = null
  if (followable(state)) apply(state)
  onRemoteQueue(usePartyStore.getState().queue)
}

function stopFollowing(): void {
  if (!usePartyStore.getState().following) return
  usePartyStore.setState({ following: false })
  showAppToast('You’re listening on your own now.', { tone: 'info', action: { label: 'Sync with party', onClick: syncToParty } })
}

// ── wiring ──────────────────────────────────────────────────────────────────

function tick(): void {
  const p = usePartyStore.getState()
  if (!p.party) { clock = null; stopTapWait?.(); return }
  const st = useStore.getState()
  const trackId = st.currentTrack?.id ?? null
  const steady = !!trackId && getAudioTrackId() === trackId && !usePlayerLoading.getState().on
  const now = Date.now()
  const pos = getAudioCurrentTime()
  const prev = clock
  clock = steady ? { trackId, pos, at: now, playing: st.isPlaying } : null
  const duration = steady ? getAudioDuration() : 0
  if (steady && duration > 0 && Number.isFinite(duration)) measured = { trackId, duration }
  if (owed) { schedule(); return }

  if (driving()) {
    if (!steady) return
    if (prev?.trackId === trackId) {
      const speed = st.playbackSpeed || 1
      const expected = prev.playing && st.isPlaying ? prev.pos + ((now - prev.at) / 1000) * speed : prev.pos
      if (Math.abs(pos - expected) > (st.isPlaying ? SEEK_JUMP_S : 0.5)) { broadcast(); return }
    }
    if (st.isPlaying && now - lastSentAt > HEARTBEAT_MS) repeatState()
    return
  }

  const state = p.state
  if (!followable(state) || loadingTrack) return
  if (state.playing && soundBlocked()) { waitForTap(); return }
  if (waitingForNext(state)) {
    const late = currentPosition(state) - ahead!.duration
    if (controller() && st.isPlaying && late > (isPartyHost(p) ? HOST_TAKEOVER_S : OTHERS_TAKEOVER_S)
      && !samePartyTrack(partyTrackOf(st.currentTrack), state.track)) broadcast()
    return
  }
  if (!samePartyTrack(partyTrackOf(st.currentTrack), state.track)) { apply(state); return }
  if (partyOver(state, getAudioDuration())) return
  if (st.isPlaying !== state.playing && state.track && !usePlayerLoading.getState().on) {
    asParty(() => st.setIsPlaying(state.playing))
    return
  }
  if (!startingUp(state)) correctDrift(state)
  // The queue follows its own frames; this catches one that crossed with a
  // change here. A single tick apart is just the next frame on its way.
  queueOff = p.queue && partyQueueKey() !== keyOfUpcoming(st) ? queueOff + 1 : 0
  if (queueOff > 1 && p.queue) { queueOff = 0; takeQueue(p.queue) }
}

/** Someone who can't control the party edited the queue they see. */
function undoQueueEdit(): void {
  const p = usePartyStore.getState()
  const host = p.party?.members.find((m) => m.id === p.party?.hostId)?.name ?? 'the host'
  if (!p.queue) return
  takeQueue(p.queue)
  showAppToast(`Only ${host} can change the party’s queue.`, { tone: 'info' })
}

/** Start following and broadcasting for this window. Main window only. */
export function startPartySync(): () => void {
  if (started || IS_FLOAT_WINDOW) return () => {}
  started = true
  const offState = onPartyState(onRemoteState)
  const offQueue = onPartyQueue(onRemoteQueue)

  const offPlayer = useStore.subscribe((s, prev) => {
    const trackChanged = s.currentTrack?.id !== prev.currentTrack?.id
    const playChanged = s.isPlaying !== prev.isPlaying
    const queueChanged = s.queue !== prev.queue || s.queueIndex !== prev.queueIndex
      || s.radioNext !== prev.radioNext || s.radioMode !== prev.radioMode
    const versionPicked = prev.versionSwapPending != null && s.versionSwapPending == null
    if ((!trackChanged && !playChanged && !queueChanged && !versionPicked) || applying || !inParty()) return
    const p = usePartyStore.getState()
    const reason = playerReason()
    if (versionPicked && owed) schedule()
    if (trackChanged) queueMicrotask(fillIn)
    if (trackChanged || playChanged) {
      if (driving()) { broadcast(); return }
      if (reason === 'ended') { if (p.following) ranOutHere(prev.currentTrack); return }
      if (versionPicked) return
      if (controller() && reason === null) { broadcast(); return }
      if (!p.following || !p.state?.track) return
      // A follower whose player already matches the party (they pressed play
      // as the party resumed) is still following.
      if (samePartyTrack(partyTrackOf(s.currentTrack), p.state.track) && s.isPlaying === p.state.playing) return
      stopFollowing()
      return
    }
    if (!queueChanged || ahead || !(p.following || driving()) || keyOfUpcoming(s) === keyOfUpcoming(prev)) return
    if (controller()) schedule()
    else if (p.queue) queueMicrotask(undoQueueEdit)
  })

  const offSeek = onPlayerSeek(() => {
    if (applying || !inParty()) return
    clock = null
    const reason = playerReason()
    if (driving()) broadcast()
    else if (reason === 'ended') ranOutHere(useStore.getState().currentTrack)
    else if (reason === null && controller()) broadcast()
  })

  // The host's EQ is the party's sound: send it on when it changes.
  const offEq = useStore.subscribe((s, prev) => {
    if (s.eqEnabled === prev.eqEnabled && s.eqGains === prev.eqGains && s.eqBoost === prev.eqBoost && s.audioFx === prev.audioFx) return
    if (isPartyHost(usePartyStore.getState())) broadcast()
  })

  // The driver's song is playing now, at a known position. A follower's just
  // became able to seek to the party's.
  const offLoading = usePlayerLoading.subscribe((s, prev) => {
    if (!prev.on || s.on || !inParty() || owed) return
    if (driving()) { repeatState(); return }
    const { state } = usePartyStore.getState()
    if (!followable(state) || loadingTrack || waitingForNext(state) || startingUp(state)) return
    if (samePartyTrack(partyTrackOf(useStore.getState().currentTrack), state.track)) correctDrift(state, corrections === 0)
  })

  const timer = setInterval(tick, TICK_MS)
  return () => {
    started = false
    offState()
    offQueue()
    offPlayer()
    offSeek()
    offEq()
    offLoading()
    clearInterval(timer)
    stopTapWait?.()
    forget()
  }
}
