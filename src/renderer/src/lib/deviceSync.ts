import { getAudioCurrentTime, getAudioDuration, getAudioTrackId, seekAudio, usePlayerLoading } from '../components/Player'
import { showAppToast } from './appToast'
import { deviceTrackKey, deviceTrackNow, deviceTrackOf, isElsewhereTrack, queueKeyOf, queueWindow } from './devicesApi'
import type { DeviceCommand, DeviceQueue, DeviceState, DeviceTrack } from './devicesApi'
import { devicesServerNow, onDeviceEvent, sendDeviceFrame, startDevicesSocket } from './devicesSocket'
import type { DeviceEvent } from './devicesSocket'
import { fillPlayingTracks } from './fillTracks'
import { ls } from './persist'
import { IS_ELECTRON } from './platform'
import { onPlayerSeek } from './playerIntent'
import { resumeHere, setRemotePlayer, useRemotePlayback } from './remotePlayback'
import type { RemotePlayer } from './remotePlayback'
import { runPlayerCommand } from './windowSync'
import { deviceLabel, otherActiveDevice, useDevicesStore } from '../store/devicesStore'
import { usePartyStore } from '../store/partyStore'
import { IS_FLOAT_WINDOW, useStore } from '../store/useStore'
import type { Track } from '../types'

// One account, several open players, one of them making sound.
//  - The active device (the one playing) reports what it plays, where it is
//    and what's up next, and does what the others ask.
//  - Every other device goes remote: its store holds the active device's song,
//    queue and position, so every view shows them, while its own player stays
//    empty (Player checks useRemotePlayback). What the listener does there
//    changes the store at once and goes out as a command.
//  - Playing on a device that isn't remote makes it the active one.
// A device in a listening party or playing 999 FM is never remote: it has
// something of its own on.
// Main window only: pop-outs mirror the main window's player.

const TICK_MS = 250
const SEND_DELAY_MS = 30
// The server takes five reports and ten commands a second.
const REPORT_GAP_MS = 250
const COMMAND_GAP_MS = 120
// A report that repeats the position, so a missed one can't last.
const HEARTBEAT_MS = 30_000
// The player this far from where it last said it was (a skipped silence, a
// loop, buffering) says so again.
const JUMP_S = 1
// How long a command's answer may take before whatever the active device
// says counts again.
const ANSWER_MS = 3000
// Send the next part of a long queue once this little of the last one is left.
const REFILL_AT = 20
// With the connection lost, the other device is shown for this long.
const LOST_MS = 25_000
// After the server restarts, the device that plays needs a moment to say so.
const RETURN_MS = 6000

type StoreState = ReturnType<typeof useStore.getState>

/** Set while this file changes the store, so it isn't read as the listener. */
let applying = false

function quietly(change: () => void): void {
  const outer = applying
  applying = true
  try { change() } finally { applying = outer }
}

const isRemote = (): boolean => useRemotePlayback.getState().on

function isActive(): boolean {
  const d = useDevicesStore.getState()
  return !!d.me && d.active === d.me
}

/** This device has something of its own on, so it doesn't show another's. */
function independent(): boolean {
  return !!usePartyStore.getState().party || useStore.getState().radioFmActive
}

/** A web page nobody has touched yet may not make sound. */
function soundAllowed(): boolean {
  return IS_ELECTRON || navigator.userActivation?.hasBeenActive !== false
}

/** The queue as it will play: with radio's next pick, and with the song that
 *  is on even when Change version played one the queue doesn't hold. */
function playOrder(st: StoreState): Track[] {
  const queue = st.radioMode && st.radioNext ? [...st.queue, st.radioNext] : [...st.queue]
  if (st.currentTrack && queue[st.queueIndex]?.id !== st.currentTrack.id) {
    if (st.queueIndex < 0) queue.unshift(st.currentTrack)
    else queue[st.queueIndex] = st.currentTrack
  }
  return queue
}

const placeOf = (st: StoreState): number => Math.max(0, st.queueIndex)

/** This device's own copies of tracks, which carry more than what is sent. */
function ownTracks(st: StoreState): Map<string, Track> {
  return new Map(playOrder(st).map((track) => [deviceTrackKey(deviceTrackOf(track)), track]))
}

const progressAt = (position: number, duration: number): number => duration > 0 ? Math.min(1, position / duration) : 0

// ── the active device ───────────────────────────────────────────────────────

/** The newest command this player has done. */
let seen = 0
let reportTimer: ReturnType<typeof setTimeout> | null = null
let lastReportAt = 0
let claimOwed = false
/** The part of the queue the others have. */
let sent: { begin: number; end: number; key: string; more: boolean } | null = null
let said: { trackId: string; position: number; at: number; playing: boolean; speed: number } | null = null

function playsHere(st: StoreState): boolean {
  return !isRemote() && st.isPlaying && !!st.currentTrack && !st.radioFmActive
}

/** The queue to send, or undefined when the others have it already. */
function queueToSend(st: StoreState): DeviceQueue | undefined {
  if (!st.currentTrack) {
    sent = null
    return { tracks: [], index: -1, more: false }
  }
  const all = playOrder(st)
  const at = placeOf(st)
  if (sent && !claimOwed && at >= sent.begin && at < sent.end
    && (!sent.more || sent.end - at > REFILL_AT) && all.length > sent.end === sent.more
    && queueKeyOf(all.slice(sent.begin, sent.end).map(deviceTrackOf)) === sent.key) return undefined
  const { start: begin, ...part } = queueWindow(all, at)
  sent = { begin, end: begin + part.tracks.length, key: queueKeyOf(part.tracks), more: part.more }
  return part
}

function report(): void {
  if (reportTimer) clearTimeout(reportTimer)
  reportTimer = null
  if (isRemote()) claimOwed = false
  if (!claimOwed && (isRemote() || !isActive())) return
  const st = useStore.getState()
  const track = st.currentTrack
  // Still picking which version of the song plays; the pick reports it.
  if (track && st.versionSwapPending === track.id) return
  // Until the player has loaded it, the element's times are the last song's.
  const loaded = !!track && getAudioTrackId() === track.id
  const starting = !loaded || usePlayerLoading.getState().on
  const length = starting ? 0 : getAudioDuration()
  const position = !track ? 0 : Math.max(0, loaded ? getAudioCurrentTime() : st.currentTime)
  const queue = queueToSend(st)
  const ok = sendDeviceFrame({
    type: 'report',
    ...(claimOwed ? { claim: true } : {}),
    track: track ? deviceTrackOf(track) : null,
    playing: !!track && st.isPlaying && !st.radioFmActive,
    position,
    duration: length > 0 && Number.isFinite(length) ? length : track?.duration || 0,
    speed: st.playbackSpeed || 1,
    volume: st.volume,
    shuffle: st.shuffle,
    repeat: st.repeat,
    seen,
    ...(queue ? { queue } : { index: placeOf(st) - sent!.begin }),
  })
  // Not connected: the next welcome starts over.
  if (!ok) { sent = null; return }
  if (claimOwed) {
    claimOwed = false
    useDevicesStore.setState({ active: useDevicesStore.getState().me })
  }
  lastReportAt = Date.now()
  said = track ? { trackId: track.id, position, at: lastReportAt, playing: st.isPlaying && !starting, speed: st.playbackSpeed || 1 } : null
}

function reportSoon(): void {
  if (!reportTimer) reportTimer = setTimeout(report, Math.max(SEND_DELAY_MS, lastReportAt + REPORT_GAP_MS - Date.now()))
}

/** Become the device that plays for the account. */
function claim(): void {
  claimOwed = true
  reportSoon()
}

const REPORTED = [
  'isPlaying', 'queue', 'queueIndex', 'radioNext', 'radioMode', 'radioFmActive', 'volume', 'shuffle', 'repeat', 'playbackSpeed',
] as const satisfies readonly (keyof StoreState)[]

function onLocalChange(s: StoreState, prev: StoreState): void {
  const trackChanged = s.currentTrack?.id !== prev.currentTrack?.id
  const versionPicked = prev.versionSwapPending != null && s.versionSwapPending == null
  if (isActive() || claimOwed) {
    if (trackChanged || versionPicked || REPORTED.some((key) => s[key] !== prev[key])) reportSoon()
  } else if (playsHere(s) && (trackChanged || !prev.isPlaying || prev.radioFmActive)) claim()
}

/** Where a list another device sent sits in this queue: it was picked out of
 *  the part this device had sent. -1 when it is something else. */
function placeOfList(all: Track[], list: DeviceQueue): number {
  if (!sent) return -1
  const begin = sent.end - list.tracks.length
  return begin >= sent.begin && queueKeyOf(all.slice(begin, sent.end).map(deviceTrackOf)) === queueKeyOf(list.tracks) ? begin + list.index : -1
}

function playAsked(play: NonNullable<DeviceCommand['play']>, playing: boolean): void {
  const st = useStore.getState()
  const at = play.radio ? -1 : placeOfList(playOrder(st), play)
  if (at >= 0) {
    if (at >= st.queue.length) st.nextTrack()
    else st.jumpToTrack(st.queue[at], at)
  } else {
    const known = ownTracks(st)
    const mine = play.tracks.map((t) => known.get(deviceTrackKey(t)) ?? (t.kind === 'other' ? null : deviceTrackNow(t)))
    const track = mine[play.index]
    if (!track) { showAppToast(`“${play.tracks[play.index]?.title}” isn’t on this device.`); return }
    if (play.radio) st.startRadio(track, play.radio)
    else {
      const queue = mine.filter((t): t is Track => !!t)
      st.mirrorPlayback({ queue, index: mine.slice(0, play.index).filter(Boolean).length, playing, position: 0 })
    }
    fillPlayingTracks(quietly)
  }
  // The player only loads a song that isn't loaded yet; this one was on.
  if (st.currentTrack && useStore.getState().currentTrack?.id === st.currentTrack.id) seekAudio(0)
  if (!playing) useStore.getState().setIsPlaying(false)
}

function upcomingAsked(list: DeviceQueue): void {
  const st = useStore.getState()
  // Made against a song that is over: the report that follows shows the rest.
  if (!st.currentTrack || deviceTrackKey(list.tracks[0]) !== deviceTrackKey(deviceTrackOf(st.currentTrack))) return
  const known = ownTracks(st)
  const tracks = list.tracks.slice(1)
    .map((t) => known.get(deviceTrackKey(t)) ?? (t.kind === 'other' ? null : deviceTrackNow(t)))
    .filter((t): t is Track => !!t)
  // Cut where the part this device sent was cut: the rest is here.
  const all = playOrder(st)
  const { begin, end } = sent ?? { begin: 0, end: 0 }
  if (list.more && end > begin && all[end - 1]
    && deviceTrackKey(list.tracks[list.tracks.length - 1]) === deviceTrackKey(deviceTrackOf(all[end - 1]))) tracks.push(...all.slice(end))
  const pick = st.radioMode ? st.radioNext : null
  st.followUpcoming(tracks, st.radioMode ? !!pick && tracks.includes(pick) : list.more)
}

/** Do what another of the account's devices asked. */
function obey(at: number, c: DeviceCommand): void {
  // Moved away while it was on its way; whoever plays now got the state.
  if (isRemote() || !isActive()) return
  seen = at
  const store = useStore.getState
  const starts = !!c.play || !!c.skip || c.playing === true
  const blocked = starts && !store().isPlaying && !soundAllowed()
  if (starts && store().radioFmActive) store().setRadioFmActive(false)
  if (c.volume !== undefined) store().setVolume(c.volume)
  if (c.repeat && c.repeat !== store().repeat) store().setRepeat(c.repeat)
  if (c.shuffle !== undefined && c.shuffle !== store().shuffle) store().toggleShuffle()
  if (c.play) playAsked(c.play, c.playing !== false)
  else {
    if (c.upcoming) upcomingAsked(c.upcoming)
    if (c.skip) runPlayerCommand(c.skip)
    if (c.position !== undefined) seekAudio(c.position)
    if (c.playing !== undefined && c.playing !== store().isPlaying) store().setIsPlaying(c.playing)
  }
  if (blocked) {
    store().setIsPlaying(false)
    askForClick()
  }
  reportSoon()
}

function askForClick(): void {
  showAppToast('This browser needs a click before it can play here.', {
    tone: 'info',
    action: { label: 'Play', onClick: () => useStore.getState().setIsPlaying(true) },
  })
}

// ── showing another device ──────────────────────────────────────────────────

/** Where the other device is, by this computer's clock. */
let clock = { position: 0, at: 0, playing: false, speed: 1, duration: 0 }
let ownVolume: number | null = null
let returnTimer: ReturnType<typeof setTimeout> | null = null
let lostTimer: ReturnType<typeof setTimeout> | null = null

function remotePosition(): number {
  const at = clock.playing ? clock.position + (Math.max(0, Date.now() - clock.at) / 1000) * clock.speed : clock.position
  return clock.duration > 0 ? Math.min(at, clock.duration) : at
}

function setClock(position: number, playing: boolean, duration = clock.duration): void {
  clock = { ...clock, position, playing, duration, at: Date.now() }
}

function clockFrom(state: DeviceState): void {
  const speed = state.speed || 1
  const late = state.playing ? (Math.max(0, devicesServerNow() - state.at) / 1000) * speed : 0
  clock = {
    position: state.position + late, at: Date.now(), playing: state.playing, speed,
    duration: state.duration || state.track?.duration || 0,
  }
}

function showPosition(): void {
  const position = remotePosition()
  quietly(() => useStore.setState({ currentTime: position, progress: progressAt(position, clock.duration) }))
}

/** The other device's queue, and the place of its song in it. */
function queueOf(state: DeviceState, queue: DeviceQueue | null): { tracks: DeviceTrack[]; index: number } {
  if (!state.track) return { tracks: [], index: -1 }
  const key = deviceTrackKey(state.track)
  const tracks = queue?.tracks ?? []
  const at = state.index ?? queue?.index ?? -1
  const index = tracks[at] && deviceTrackKey(tracks[at]) === key ? at : tracks.findIndex((t) => deviceTrackKey(t) === key)
  return index >= 0 ? { tracks, index } : { tracks: [state.track], index: 0 }
}

/** Show the active device's last report. */
function mirror(): void {
  const { state, queue } = useDevicesStore.getState()
  if (!state) return
  clockFrom(state)
  const st = useStore.getState()
  const theirs = queueOf(state, queue)
  const position = remotePosition()
  const same = !st.radioMode && st.queueIndex === theirs.index && st.queue.length === theirs.tracks.length
    && queueKeyOf(playOrder(st).map(deviceTrackOf)) === queueKeyOf(theirs.tracks)
  quietly(() => {
    if (same) useStore.setState({ isPlaying: state.playing, currentTime: position, progress: progressAt(position, clock.duration) })
    else {
      const known = ownTracks(st)
      st.mirrorPlayback({
        queue: theirs.tracks.map((t) => known.get(deviceTrackKey(t)) ?? deviceTrackNow(t)),
        index: theirs.index, playing: state.playing, position, duration: clock.duration,
      })
    }
    useStore.setState({ shuffle: state.shuffle, repeat: state.repeat, ...(state.volume != null ? { volume: state.volume } : {}) })
  })
  if (!same) fillPlayingTracks(quietly)
}

function clearTimers(): void {
  if (returnTimer) clearTimeout(returnTimer)
  if (lostTimer) clearTimeout(lostTimer)
  returnTimer = null
  lostTimer = null
}

function enterRemote(): void {
  if (isRemote()) return
  ownVolume = useStore.getState().volume
  claimOwed = false
  sent = null
  said = null
  useRemotePlayback.setState({ on: true })
}

/** Put a song and queue in this player, without what only another device has. */
function settleHere(queue: Track[], index: number, playing: boolean, position: number): void {
  const here = queue.filter((t) => !isElsewhereTrack(t))
  const kept = !!queue[index] && !isElsewhereTrack(queue[index])
  const at = queue.slice(0, Math.max(0, index)).filter((t) => !isElsewhereTrack(t)).length
  useStore.getState().mirrorPlayback({
    queue: here, index: Math.min(at, here.length - 1), playing: kept && playing,
    position: kept ? position : 0, duration: kept ? clock.duration : 0,
  })
}

/** Stop showing the other device. Its song and queue stay here, paused
 *  unless they carry on here. */
function leaveRemote(playing = false): void {
  if (!isRemote()) return
  clearTimers()
  forgetAsks()
  const position = remotePosition()
  const st = useStore.getState()
  quietly(() => {
    if (st.queue.some(isElsewhereTrack)) settleHere(st.queue, st.queueIndex, playing, position)
    else useStore.setState({ isPlaying: playing && !!st.currentTrack, currentTime: position, progress: progressAt(position, clock.duration) })
    if (ownVolume != null) useStore.getState().setVolume(ownVolume)
  })
  ownVolume = null
  resumeHere(useStore.getState().currentTrack?.id ?? null)
  useRemotePlayback.setState({ on: false })
}

/** Show whatever plays elsewhere, or stop showing it. */
function follow(): void {
  const d = useDevicesStore.getState()
  if (!d.active || d.active === d.me || independent()) { leaveRemote(); return }
  clearTimers()
  enterRemote()
  mirror()
}

/** Playback was moved to this device. */
function takeOver(): void {
  const { state, queue } = useDevicesStore.getState()
  if (!state?.track) return
  const playing = state.playing && soundAllowed()
  seen = state.at
  sent = null
  if (isRemote()) {
    forgetAsks()
    mirror()
    leaveRemote(playing)
  } else {
    // It had something of its own on (a party, 999 FM), which this replaces.
    clockFrom(state)
    const theirs = queueOf(state, queue)
    const known = ownTracks(useStore.getState())
    const loaded = getAudioTrackId()
    settleHere(theirs.tracks.map((t) => known.get(deviceTrackKey(t)) ?? deviceTrackNow(t)), theirs.index, playing, remotePosition())
    const now = useStore.getState().currentTrack?.id ?? null
    if (loaded && loaded === now) seekAudio(remotePosition())
    else resumeHere(now)
  }
  if (state.playing && !playing) askForClick()
  reportSoon()
  fillPlayingTracks(quietly)
}

// ── what is asked from here ─────────────────────────────────────────────────

type Asks = Pick<DeviceCommand, 'playing' | 'shuffle' | 'repeat' | 'position' | 'volume'> & { play?: true; upcoming?: true }

let asks: Asks = {}
let askTimer: ReturnType<typeof setTimeout> | null = null
let lastAskAt = 0
let unanswered = 0
/** Reports that haven't done this command yet crossed with it. */
let needSeen = 0
let answerTimer: ReturnType<typeof setTimeout> | null = null

function forgetAsks(): void {
  if (askTimer) clearTimeout(askTimer)
  if (answerTimer) clearTimeout(answerTimer)
  askTimer = null
  answerTimer = null
  asks = {}
  unanswered = 0
  needSeen = 0
}

/** The active device's last report doesn't have what was just done here, and
 *  would undo it on screen. */
function waitingForAnswer(): boolean {
  return Object.keys(asks).length > 0 || unanswered > 0 || (useDevicesStore.getState().state?.seen ?? 0) < needSeen
}

function mirrorIfCurrent(): void {
  if (isRemote() && !waitingForAnswer()) mirror()
}

function sendAsk(command: DeviceCommand): void {
  if (!sendDeviceFrame({ type: 'command', ...command })) {
    const d = useDevicesStore.getState()
    const other = otherActiveDevice(d)
    showAppToast(`Not connected to ${other ? deviceLabel(other, d.devices) : 'your other device'}.`)
    forgetAsks()
    mirror()
    return
  }
  lastAskAt = Date.now()
  unanswered += 1
  if (answerTimer) clearTimeout(answerTimer)
  answerTimer = setTimeout(() => {
    answerTimer = null
    unanswered = 0
    needSeen = 0
    mirrorIfCurrent()
  }, ANSWER_MS)
}

function flushAsks(): void {
  if (askTimer) clearTimeout(askTimer)
  askTimer = null
  const { play, upcoming, ...out }: Asks = asks
  const st = useStore.getState()
  // Still picking which version of the song plays; the pick sends it.
  if (play && st.currentTrack && st.versionSwapPending === st.currentTrack.id) return
  asks = {}
  const command: DeviceCommand = out
  if (play && st.currentTrack) {
    if (deviceTrackOf(st.currentTrack).kind === 'other' && !isElsewhereTrack(st.currentTrack)) {
      // A file only this device has can only play here.
      leaveRemote(st.isPlaying)
      claim()
      return
    }
    const { start: _start, ...list } = queueWindow(playOrder(st), placeOf(st))
    command.play = { ...list, ...(st.radioMode ? { radio: st.radioFilter ?? { category: '', era: '', search: '', total: 0 } } : {}) }
    command.playing = st.isPlaying
    delete command.position
  } else if (upcoming && st.currentTrack) {
    const { tracks, more } = queueWindow(playOrder(st).slice(placeOf(st)), 0)
    // Its queue goes on past the part shown here, unless the end was changed.
    const shown = useDevicesStore.getState().queue
    const goesOn = !!shown?.more && tracks.length > 1
      && deviceTrackKey(tracks[tracks.length - 1]) === deviceTrackKey(shown.tracks[shown.tracks.length - 1])
    command.upcoming = { tracks, index: 0, more: more || goesOn }
  }
  if (Object.keys(command).length) sendAsk(command)
}

function ask(more: Asks): void {
  asks = { ...asks, ...more }
  if (!askTimer) askTimer = setTimeout(flushAsks, Math.max(SEND_DELAY_MS, lastAskAt + COMMAND_GAP_MS - Date.now()))
}

function upcomingKey(st: StoreState): string {
  return queueKeyOf(playOrder(st).slice(placeOf(st) + 1).map(deviceTrackOf))
}

/** The listener did something here while another device plays. */
function onRemoteChange(s: StoreState, prev: StoreState): void {
  if (s.radioFmActive && !prev.radioFmActive) {
    // 999 FM plays here; the other device shouldn't go on under it.
    if (clock.playing) sendDeviceFrame({ type: 'command', playing: false })
    leaveRemote()
    return
  }
  const trackChanged = s.currentTrack?.id !== prev.currentTrack?.id
  const restarted = !trackChanged && s.currentTime === 0 && prev.currentTime > 0
  const queueChanged = s.queue !== prev.queue || s.queueIndex !== prev.queueIndex
  const playChanged = s.isPlaying !== prev.isPlaying
  const versionPicked = !!asks.play && prev.versionSwapPending != null && s.versionSwapPending == null
  const next: Asks = {}
  if (!s.currentTrack) {
    if (clock.playing) next.playing = false
  } else if (trackChanged || (restarted && queueChanged)) {
    next.play = true
  } else {
    if (restarted) next.position = 0
    if (playChanged) next.playing = s.isPlaying
    // Shuffling is for the device that has the whole queue.
    if (queueChanged && s.shuffle === prev.shuffle && !s.radioMode && upcomingKey(s) !== upcomingKey(prev)) next.upcoming = true
  }
  if (trackChanged || restarted) setClock(s.currentTime, s.isPlaying, trackChanged ? s.currentTrack?.duration || 0 : clock.duration)
  else if (playChanged) setClock(remotePosition(), s.isPlaying)
  if (s.shuffle !== prev.shuffle) next.shuffle = s.shuffle
  if (s.repeat !== prev.repeat) next.repeat = s.repeat
  if (s.volume !== prev.volume) {
    next.volume = s.volume
    // The slider is the other device's now; this one's own level stays saved.
    const own = ownVolume
    if (own != null) queueMicrotask(() => ls.set('volume', own))
  }
  if (versionPicked || Object.keys(next).length) ask(next)
}

/** The player's controls here, while another device plays. */
const controls: RemotePlayer = {
  position: remotePosition,
  duration: () => clock.duration,
  seek: (seconds) => {
    const to = Math.max(0, clock.duration > 0 ? Math.min(seconds, clock.duration) : seconds)
    setClock(to, clock.playing)
    showPosition()
    ask({ position: to })
  },
  skip: (way) => {
    flushAsks()
    if (!isRemote()) return
    const st = useStore.getState()
    const at = way === 'next' ? st.queueIndex + 1 : st.queueIndex - 1
    if (way === 'previous' && (remotePosition() > 3 || !st.queue[at])) {
      setClock(0, clock.playing)
      showPosition()
    } else if (st.queue[at]) {
      setClock(0, true, st.queue[at].duration)
      quietly(() => st.mirrorPlayback({ queue: st.queue, index: at, playing: true, position: 0 }))
    }
    sendAsk({ skip: way })
  },
}

/** Move what plays (or is paused) to another of the account's devices. */
export function movePlayback(deviceId: string): void {
  const d = useDevicesStore.getState()
  if (!deviceId || d.active === deviceId) return
  if (isRemote()) flushAsks()
  else if (!d.active || d.active === d.me) {
    if (deviceId === d.me) return
    if (!useStore.getState().currentTrack) { showAppToast('Nothing is playing to move.', { tone: 'info' }); return }
    // The newest position goes first, so it carries on from there.
    if (!isActive()) claimOwed = true
    report()
  }
  if (sendDeviceFrame({ type: 'transfer', to: deviceId })) return
  // Offline, the song on screen can still carry on here.
  if (deviceId === d.me && isRemote()) {
    leaveRemote(true)
    claim()
  } else showAppToast('Not connected to your devices.')
}

// ── wiring ──────────────────────────────────────────────────────────────────

let welcomed = false
/** A copied tab took this tab's place, but what plays here is still ours. */
let copied = false

/** Which device is active changed, or this one just connected. */
function onPlayback(welcome: boolean): void {
  const d = useDevicesStore.getState()
  const first = welcome && (!welcomed || copied)
  if (welcome) {
    welcomed = true
    copied = false
    sent = null
  }
  clearTimers()
  forgetAsks()
  if (d.me && d.active === d.me) {
    leaveRemote()
    reportSoon()
    return
  }
  if (playsHere(useStore.getState())) {
    // Started here while the connection was down: that was the last word.
    if (!d.active || first || (welcome && claimOwed)) { claim(); return }
    // Another device started playing: one at a time.
    claimOwed = false
    quietly(() => useStore.getState().setIsPlaying(false))
    const other = otherActiveDevice(d)
    if (other) {
      showAppToast(`Now playing on ${deviceLabel(other, d.devices)}.`, {
        tone: 'info',
        action: { label: 'Play here', onClick: () => movePlayback(useDevicesStore.getState().me) },
      })
    }
  }
  if (welcome && !d.active && isRemote()) returnTimer = setTimeout(follow, RETURN_MS)
  else follow()
}

function onEvent(event: DeviceEvent): void {
  switch (event.type) {
    case 'welcome': onPlayback(true); break
    case 'playback': onPlayback(false); break
    case 'take': takeOver(); break
    case 'report': mirrorIfCurrent(); break
    case 'report.ok':
      // Two devices pressed play in the same moment and this one was later.
      if (event.active && event.active === useDevicesStore.getState().me && isRemote()) {
        useDevicesStore.setState({ active: event.active })
        onPlayback(false)
      }
      break
    case 'command': obey(event.at, event.command); break
    case 'command.ok':
      unanswered = Math.max(0, unanswered - 1)
      needSeen = Math.max(needSeen, event.at)
      mirrorIfCurrent()
      break
    case 'error':
      showAppToast(event.detail)
      if (isRemote()) { forgetAsks(); mirror() }
      break
    case 'replaced': copied = true; break
    case 'closed':
      if (isRemote() && !lostTimer) lostTimer = setTimeout(leaveRemote, LOST_MS)
      break
    case 'off':
      welcomed = false
      claimOwed = false
      sent = null
      leaveRemote()
      break
  }
}

function tick(): void {
  const st = useStore.getState()
  if (isRemote()) {
    if (st.sleepTimerEnd && Date.now() >= st.sleepTimerEnd) {
      st.setSleepTimer(null)
      st.setIsPlaying(false)
    }
    // The other device moves on by itself, so stop it just before its song ends.
    const length = st.progress > 0 ? st.currentTime / st.progress : 0
    if (st.sleepAfterSong && st.isPlaying && length > 0 && length - st.currentTime < 1.5) {
      st.setSleepAfterSong(false)
      st.setIsPlaying(false)
    }
    if (clock.playing) showPosition()
    return
  }
  if (!said || reportTimer || !isActive() || !playsHere(st)) return
  if (said.trackId !== getAudioTrackId() || said.trackId !== st.currentTrack?.id || usePlayerLoading.getState().on) return
  const now = Date.now()
  const expected = said.playing ? said.position + ((now - said.at) / 1000) * said.speed : said.position
  if (Math.abs(getAudioCurrentTime() - expected) > JUMP_S || now - lastReportAt > HEARTBEAT_MS) reportSoon()
}

let started = false

/** Connect this player with the account's other devices. Main window only. */
export function startDeviceSync(): () => void {
  if (started || IS_FLOAT_WINDOW) return () => {}
  started = true
  setRemotePlayer(controls)
  const offEvents = onDeviceEvent(onEvent)
  // Back from something of its own: show what plays elsewhere again.
  const back = (): void => { if (!isActive() && !claimOwed && !playsHere(useStore.getState())) follow() }
  const offStore = useStore.subscribe((s, prev) => {
    if (applying) return
    if (isRemote()) onRemoteChange(s, prev)
    else onLocalChange(s, prev)
    if (prev.radioFmActive && !s.radioFmActive) queueMicrotask(back)
  })
  const offParty = usePartyStore.subscribe((s, prev) => { if (!s.party !== !prev.party) back() })
  const offSeek = onPlayerSeek(() => { if (isActive() && !isRemote()) reportSoon() })
  // The song plays now, from a known position.
  const offLoading = usePlayerLoading.subscribe((s, prev) => { if (prev.on && !s.on && isActive()) reportSoon() })
  const timer = setInterval(tick, TICK_MS)
  const offSocket = startDevicesSocket()
  return () => {
    offSocket()
    offEvents()
    offStore()
    offParty()
    offSeek()
    offLoading()
    clearInterval(timer)
    if (reportTimer) clearTimeout(reportTimer)
    reportTimer = null
    setRemotePlayer(null)
    started = false
  }
}
