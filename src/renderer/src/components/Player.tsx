import { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react'
import * as desktopActions from '../desktop/actions'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Volume2,
  VolumeX,
  Maximize2,
  ListOrdered,
  Heart,
  ChevronUp,
  MoreHorizontal,
  PictureInPicture2,
  Radio,
  Info,
  SlidersHorizontal,
} from 'lucide-react'
import { pressBack } from '../lib/pressBack'
import { namedOutputs, outputChoices, outputInUse } from '../lib/audioOutputs'
import { useStore, useStorePick } from '../store/useStore'
import type { PlayTrackOpts, QueueFilter } from '../store/queueSlice'
import { useVizStore } from '../store/vizStore'
import { useQuickOpen } from '../store/quickOpenStore'
import { useShortcutsSheet } from '../store/shortcutsStore'
import { registerPlayerCommandHandler, runPlayerCommand } from '../lib/windowSync'
import { eventToCombo, resolveAction, getAction, effectiveGlobalBinding, comboToAccelerator, registerHotkeyDispatch, HOTKEY_ACTIONS } from '../lib/hotkeys'
import { formatDuration } from '../lib/format'
import { takeEqAnchor } from '../lib/eqAnchor'
import { useHostSound } from '../lib/partyEq'
import { coverCrossOrigin, forgetSongById, fullCoverUrl, getSongById, smallCoverUrl, fileStem, apiFileIdToRef } from '../lib/juicewrldApi'
import { offlineCoverUrl, playingCover } from '../lib/playingCover'
import { trackIdToSongId, showStaffProfile, staffProfileView, isTrusted } from '../lib/userApi'
import { rememberRecentTrack } from '../lib/recentTracks'
import { useCanEdit } from '../hooks/useChannelRoles'
import { toggleRadioFm } from '../hooks/useWrldCore'
import { toFileUrl } from '../lib/fileTypes'
import { openPerson } from '../lib/peopleNav'
import { FullTrack, OfflineTrackMeta, Track } from '../types'
import SongContextMenu, { openInFiles } from './SongContextMenu'
import { openSongPage } from '../lib/songPage'
import { openTrackerSearch } from '../lib/trackerNav'
import ContextMenu from './ContextMenu'
import EqualizerPanel from './EqualizerPanel'
import {
  attachAudioElement, applyAudioEffects, resumeEffectsContext,
  setEffectsOutputDevice, getCurrentPeak, setEffectsChainWanted, fxInUse,
} from '../lib/audioEffects'
import { LibraryTrack } from '../types'
import { cachedDonorUrl, donorFileIdFromTrackId, ensureDonorUrl, isDonorStreamUrl } from '../lib/donorPlayback'
import { isSessionEditPlaceholder } from '../lib/sessionEditLinksMirror'
import { automatically, notePlayerSeek } from '../lib/playerIntent'
import { remotePlayer, takeResumeHere, useRemotePlayback } from '../lib/remotePlayback'
import { SessionEditNotFoundError, replaceGoneSessionFile, peekSessionEditFile, sessionEditSongForFile } from '../lib/sessionEditsApi'
import { showPlaybackNotice } from '../lib/playbackNotice'
import { EMPTY_OUTPUT_WATCH, nextOutputWatch } from '../lib/outputDisconnect'
import { showQueueEndedToast } from '../lib/queueEndedToast'
import PartyBarButton from './PartyBarButton'
import DevicesBarButton from './DevicesBarButton'
import CommentsBarButton from './CommentsBarButton'
import WaveformSeek from './WaveformSeek'
import PlaybackNotice from './PlaybackNotice'
import { ensureDonorCover } from '../lib/donorCoverArt'
import { showAppToast } from '../lib/appToast'
import { clearQueueWithUndo } from '../lib/queueTools'
import { expandToWrld as runWrldExpand, isExpandingToWrld } from '../lib/wrldExpand'
import { API_HOST } from '../lib/apiServers'
import { getStatus, recheck, subscribeStatus, useServiceState } from '../lib/serviceStatus'
import { runLog } from '../lib/runLog'
import { isOfflineCopyUnreadable, markOfflineCopyUnreadable } from '../lib/offlineCopies'
import { CoverFade, LikePop, SwapIcon, TrackSwap } from './PlayerMotion'
import { PopLayer } from './PopLayer'
import { useLiquidLens } from '../hooks/useLiquidLens'

const PLAYER_LENS = { bezel: 18, strength: 14, coreBlur: 16 }

// Downloaded-for-offline audio always wins over streaming — same track id,
// just playing from local disk instead of the API. Donor cloud files can't be
// streamed by URL (the route needs the auth header), so their `donor://`
// marker resolves to a fetched blob URL - or '' while that fetch is still
// pending. Callers that can wait use ensureDonorUrl first.
// Chromium plays AAC and does not play ALAC. Once a source has been transcoded
// to FLAC, every later load of that same URL (seek recovery, the next play)
// uses the FLAC. Local files are swapped inside the local-media handler, so
// they are not entered here.
const alacPlayable = new Map<string, string>()

function isAlacCandidate(url: string): boolean {
  let name = url
  try {
    if (url.startsWith('local-media:')) name = new URL(url).searchParams.get('p') || ''
    else name = new URL(url, 'https://local.invalid').pathname
  } catch { /* keep the raw string */ }
  return /\.(m4a|mp4|caf|alac)$/i.test(name)
}

function resolvePlaybackUrl(track: { id: string; streamUrl?: string; path: string }): string {
  const offline = useStore.getState().offlineTracks[track.id]
  const url = offline && !isOfflineCopyUnreadable(track.id, offline)
    ? toFileUrl(offline.localPath)
    : isDonorStreamUrl(track.streamUrl) ? (cachedDonorUrl(track.streamUrl) ?? '')
    : (track.streamUrl ?? toFileUrl(track.path))
  return alacPlayable.get(url) ?? url
}

// A session whose file wasn't known when its Track was built shows the file's
// name as its artist line once the lookup finds it, like songToTrack does.
function fillSessionArtist(trackId: string, streamUrl: string | undefined): void {
  if (!isSessionEditPlaceholder(streamUrl)) return
  const link = peekSessionEditFile(streamUrl)
  if (!link) return
  const artist = fileStem(link.path)
  const { currentTrack, currentTrackFull, queue } = useStore.getState()
  if (currentTrack?.id !== trackId || currentTrack.artist === artist) return
  useStore.setState({
    currentTrack: { ...currentTrack, artist },
    currentTrackFull: currentTrackFull?.id === trackId ? { ...currentTrackFull, artist } : currentTrackFull,
    queue: queue.map((t) => (t.id === trackId ? { ...t, artist } : t)),
  })
}

// Asks the server why a source failed. Chrome reports an HTTP error on the
// first request exactly like a file it can't decode ("Format error",
// MEDIA_ERR_SRC_NOT_SUPPORTED), so a server having a bad moment (the API's
// intermittent 500/502s) used to read as a broken file and skip straight to
// the next song. 'down': a 5xx/429 or no answer at all - the connection or
// the server, which comes back. 'playable': the file downloads fine now in a
// type this browser plays. 'broken': a 4xx, or a type it can't play - that
// won't come back.
// Files on this computer (local-media://) are asked too: the protocol handler
// answers a missing or unreadable file with a 500 carrying the fs error. They
// are never 'down' - there's no connection to come back.
// `reason` finishes the stop toast ("couldn't be played (reason)"); `detail`
// goes to the run log.
type SourceVerdict = 'down' | 'playable' | 'broken'
interface SourceProbe { verdict: SourceVerdict; reason: string; detail: string; gone?: boolean }
// A probe that hasn't answered by now counts as no answer: a request on a
// dropped connection can hang for minutes instead of failing.
const PROBE_TIMEOUT_MS = 10000
async function probeSource(url: string): Promise<SourceProbe> {
  const local = url.startsWith('local-media:')
  if (!local && !/^https?:/.test(url)) {
    return { verdict: 'broken', reason: "the player couldn't open them", detail: `no way to check a ${url.split(':')[0] || 'blank'} source` }
  }
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS)
  try {
    const res = await fetch(url, { headers: { Range: 'bytes=0-1' }, cache: 'no-store', signal: ctrl.signal })
    if (local && !res.ok) {
      const text = (await res.text().catch(() => '')).slice(0, 300)
      const missing = /ENOENT|ENOTDIR/.test(text)
      return { verdict: 'broken', reason: missing ? 'their files are missing from this computer' : "their files couldn't be read", detail: `HTTP ${res.status} ${text}` }
    }
    void res.body?.cancel().catch(() => {})
    if (res.status >= 500 || res.status === 429) return { verdict: 'down', reason: `the server is having trouble: HTTP ${res.status}`, detail: `HTTP ${res.status}` }
    if (!res.ok) return { verdict: 'broken', reason: `the server refused them: HTTP ${res.status}`, detail: `HTTP ${res.status}`, gone: res.status === 404 }
    const type = res.headers.get('Content-Type')?.split(';')[0].trim() ?? ''
    if (!type || document.createElement('audio').canPlayType(type) === '') {
      return {
        verdict: 'broken',
        reason: local ? `this player can't play their format: ${type || 'unknown type'}` : `the server didn't send audio: ${type || 'no type'}`,
        detail: `HTTP ${res.status} ${type || 'no Content-Type'}`,
      }
    }
    return { verdict: 'playable', reason: "they couldn't be decoded", detail: `HTTP ${res.status} ${type}` }
  } catch (e) {
    const detail = ctrl.signal.aborted ? `no answer in ${PROBE_TIMEOUT_MS / 1000}s` : String(e)
    if (local) return { verdict: 'broken', reason: "their files couldn't be read", detail }
    return { verdict: 'down', reason: "the server couldn't be reached", detail }
  } finally {
    clearTimeout(timer)
  }
}

// A folder move repoints the offline index on disk, not this window's copy of
// it (Settings moves the folder without telling the player). Re-read it before
// writing a downloaded copy off - at most every 30s, since with Sync the
// index holds the whole catalogue.
const OFFLINE_INDEX_REREAD_MS = 30000
let offlineIndexReadAt = 0
async function rereadOfflineIndex(): Promise<void> {
  if (Date.now() - offlineIndexReadAt < OFFLINE_INDEX_REREAD_MS) return
  offlineIndexReadAt = Date.now()
  await useStore.getState().loadOfflineLibrary()
}

// For the run log: what a media element failed on, in words.
function describeMediaError(err: MediaError | null): string {
  if (!err) return 'no media error'
  const kind = ['', 'aborted', 'network', 'decode', 'unsupported source'][err.code] ?? 'unknown'
  return `MediaError ${err.code} (${kind})${err.message ? `: ${err.message}` : ''}`
}

function describeSource(url: string): string {
  if (url.startsWith('local-media:')) {
    try { return `file ${new URL(url).searchParams.get('p')}` } catch { return url }
  }
  return url.startsWith('blob:') ? 'blob' : url || '(none)'
}

// Hotkey actions that keep firing while their key is held down.
const REPEATABLE_HOTKEYS = new Set(['seek-forward', 'seek-backward', 'volume-up', 'volume-down', 'speed-up', 'speed-down'])

// How long the pause-fade ramps volume when "smooth fade when pausing" is on.
const PAUSE_FADE_MS = 400

// Gap around the floating desktop bar, in px: left-2/right-2/bottom-2 below,
// and the same again above it in --player-dock. On wide windows the bar stops
// at max-w-[1080px] and sits centred (mx-auto).
const PLAYER_DOCK_GAP = 8

// How much of a song counts as having played it (or half its length, for
// anything shorter). See creditPlayIfListened.
const PLAYCOUNT_THRESHOLD_SECONDS = 30

// ── Stream recovery tuning ───────────────────────────────────────────────────
// How many quick reloads (1s, 2s, 4s, 8s apart) a track gets before the player
// asks the server whether the connection or the file is the problem.
const MAX_RECOVERY_ATTEMPTS = 4
// The quick reloads only cover ~15 seconds, and a dead spot on a train or a
// lift ride lasts longer than that - giving up there is what left the player
// stopped for good once the signal came back. While the server stays
// unreachable, keep retrying at this slower pace...
const SLOW_RETRY_MS = 10000
// ...for up to this long after the first failed reload, then stop.
const RECOVERY_WINDOW_MS = 5 * 60 * 1000
// How long playback may sit with the clock not advancing before that counts as
// a dead stream rather than ordinary rebuffering. Generous, because a phone on
// a weak connection legitimately stalls for a while and re-fetching costs data.
const STALL_TIMEOUT_MS = 20000
// Grace period after a reload before healthy playback is allowed to reset the
// attempt counter — otherwise a stream that plays half a second and dies each
// time would retry forever.
const RECOVERY_SETTLE_MS = 10000
// Ceiling on consecutively skipped unplayable tracks, so an API outage that
// 404s everything stops the queue instead of racing through it.
const MAX_CONSECUTIVE_SKIPS = 3

let _seek: ((t: number) => void) | null = null
let _getAudioDuration: (() => number) | null = null
let _getAudioCurrentTime: (() => number) | null = null
let _getAudioTrackId: (() => string | null) | null = null
export function seekAudio(t: number): void { _seek?.(t); notePlayerSeek() }
export function getAudioDuration(): number { return _getAudioDuration?.() ?? 0 }
// "Loading" = the app wants to play but the active slot isn't producing sound
// yet (fetching, buffering or seeking). Lives outside the Player so WRLD's
// scrubber can show the same sweep as the bars here.
export const usePlayerLoading = create<{ on: boolean }>(() => ({ on: false }))
// Live audio.currentTime, not the Zustand-stored value (which only updates on
// the native 'timeupdate' event, ~4x/sec) — used to drive smooth per-frame
// synced-lyrics highlighting instead of choppy ~250ms jumps.
export function getAudioCurrentTime(): number { return _getAudioCurrentTime?.() ?? 0 }
// Which track those times belong to. Right after a skip the store is already
// on the next song while the element still holds the last one.
export function getAudioTrackId(): string | null { return _getAudioTrackId?.() ?? null }

// Cache of the API-derived lyrics for tracker songs, keyed by numeric song
// id. The metadata-load effect runs on every track change; without this,
// replaying or revisiting a song re-hits `/songs/{id}/` every single time.
// Entries expire after LYRICS_CACHE_TTL_MS so lyrics edited on the backend
// (outside this app, where invalidateLyricsCache never fires) still show up
// within a bounded time instead of staying stale for the rest of the session.
const LYRICS_CACHE_TTL_MS = 2 * 60 * 1000
const lyricsCache = new Map<number, { lyrics: string | null; syncedLyrics: string | null; ts: number }>()
export function invalidateLyricsCache(songId: number): void { lyricsCache.delete(songId); forgetSongById(songId) }

// `audio.src` reads back the browser-normalized URL, so a raw string with
// spaces or non-ASCII characters never compares equal to what was assigned.
function sameMediaSrc(current: string, wanted: string): boolean {
  if (current === wanted) return true
  try { return new URL(wanted, window.location.href).href === current } catch { return false }
}

// Playback position (progress / currentTime) changes ~4x/sec. Reading it in the
// Player body re-rendered the entire (huge) component on every tick, so the
// parts that actually display it subscribe on their own.
function ProgressFill({ seekDrag, className }: { seekDrag: number | null; className: string }): JSX.Element {
  const progress = useStore((s) => s.progress)
  return <div className={className} style={{ width: `${(seekDrag !== null ? seekDrag : progress) * 100}%` }} />
}

function ElapsedTime(): JSX.Element {
  const currentTime = useStore((s) => s.currentTime)
  return <>{formatDuration(currentTime)}</>
}

// 999 FM's elapsed time, ticking locally between WS updates. Same reasoning as
// above: a 500ms tick in the Player body re-rendered all of it twice a second
// for as long as FM played, so only the parts that show it tick.
function useFmElapsedMs(): number {
  const active = useStore((s) => s.radioFmActive)
  const elapsed = useStore((s) => s.radioFmNowPlaying?.elapsed_ms)
  const [ms, setMs] = useState(0)
  const base = useRef({ elapsed: 0, at: 0 })
  const tick = useRef<ReturnType<typeof setInterval> | null>(null)
  // Keyed on elapsed_ms rather than the whole now-playing object: that object is
  // replaced on every metadata broadcast, which tore the interval down and
  // rebuilt it faster than its own 500ms tick, so the bar sat still.
  useEffect(() => {
    if (!active || !elapsed) {
      if (tick.current) { clearInterval(tick.current); tick.current = null }
      setMs(0)
      return
    }
    base.current = { elapsed, at: Date.now() }
    setMs(elapsed)
    if (!tick.current) {
      tick.current = setInterval(() => setMs(base.current.elapsed + (Date.now() - base.current.at)), 500)
    }
  }, [active, elapsed])
  useEffect(() => () => { if (tick.current) { clearInterval(tick.current); tick.current = null } }, [])
  return ms
}

function useFmProgress(): number {
  const elapsed = useFmElapsedMs()
  const duration = useStore((s) => s.radioFmNowPlaying?.duration_ms ?? 0)
  return duration > 0 ? Math.min(elapsed / duration, 1) : 0
}

function FmProgressFill({ className }: { className: string }): JSX.Element {
  const progress = useFmProgress()
  return <div className={className} style={{ width: `${progress * 100}%` }} />
}

function FmElapsedTime(): JSX.Element {
  const elapsed = useFmElapsedMs()
  return <>{formatDuration(Math.floor(elapsed / 1000))}</>
}

interface SeekRangeProps {
  seekDrag: number | null
  radioFmActive: boolean
  disabled: boolean
  onMouseDown?: () => void
  onTouchStart?: () => void
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void
  onMouseUp?: () => void
  onTouchEnd?: () => void
  onKeyUp?: () => void
}
function SeekRange({ seekDrag, radioFmActive, ...rest }: SeekRangeProps): JSX.Element {
  const progress = useStore((s) => s.progress)
  const fmProgress = useFmProgress()
  const v = radioFmActive ? fmProgress : (seekDrag !== null ? seekDrag : progress)
  return (
    <input
      type="range" min={0} max={1} step={0.001} value={v} className="w-full" aria-label="Seek"
      style={{ '--val': `${v * 100}%`, ...(radioFmActive ? { pointerEvents: 'none' as const } : {}) } as React.CSSProperties}
      {...rest}
    />
  )
}

// Media Session position state — for the lock screen / OS seek bar.
function MediaSessionPosition({ active, playbackSpeed }: { active: boolean; playbackSpeed: number }): null {
  const currentTime = useStore((s) => s.currentTime)
  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    if (!active) return
    const duration = getAudioDuration()
    if (!duration || isNaN(duration)) return
    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: playbackSpeed,
        position:     Math.min(currentTime, duration),
      })
    } catch {/* ignore */}
  }, [currentTime, playbackSpeed, active])
  return null
}

export default function Player(): JSX.Element {
  const {
    currentTrack,
    currentTrackFull,
    isPlaying,
    volume,
    shuffle,
    repeat,
    setIsPlaying,
    setVolume,
    setProgress,
    setCurrentTime,
    setCurrentTrackFull,
    toggleShuffle,
    toggleRepeat,
    setRepeat,
    nextTrack,
    prevTrack,
    setShowNowPlaying,
    showNowPlaying,
    showQueue,
    setShowQueue,
    queue,
    queueIndex,
    crossfadeEnabled,
    crossfadeDuration,
    sleepTimerEnd,
    audioOutput,
    setAudioOutput,
    playbackSpeed,
    setPlaybackSpeed,
    likedTrackIds,
    toggleLike,
    setActiveView,
    activeView,
    playNext, account, updateLibraryTrack } = useStorePick('currentTrack', 'currentTrackFull', 'isPlaying', 'volume', 'shuffle', 'repeat', 'setIsPlaying', 'setVolume', 'setProgress', 'setCurrentTime', 'setCurrentTrackFull', 'toggleShuffle', 'toggleRepeat', 'setRepeat', 'nextTrack', 'prevTrack', 'setShowNowPlaying', 'showNowPlaying', 'showQueue', 'setShowQueue', 'queue', 'queueIndex', 'crossfadeEnabled', 'crossfadeDuration', 'sleepTimerEnd', 'setSleepTimer', 'audioOutput', 'setAudioOutput', 'playbackSpeed', 'setPlaybackSpeed', 'likedTrackIds', 'toggleLike', 'setActiveView', 'activeView', 'playNext', 'account', 'updateLibraryTrack')
  const canEditSong = useCanEdit()
  const waveformSeekOn = useStore((s) => s.waveformSeek)
  const seekCommentsOn = useStore((s) => s.seekBarComments)
  // The bar grows into WRLD (lib/wrldExpand.ts).
  const expandToWrld = useCallback(() => runWrldExpand(() => setActiveView('wrld'), useStore.getState().activeView), [setActiveView])

  const [showContextMenu, setShowContextMenu] = useState(false)
  // Cursor position for a right-click-spawned menu. null → menu was opened via
  // the 3-dot button, so it anchors to the button rect instead.
  const [ctxMenuPos, setCtxMenuPos] = useState<{ x: number; y: number } | null>(null)
  const contextMenuBtnRef = useRef<HTMLButtonElement>(null)
  const currentSongId = currentTrack ? trackIdToSongId(currentTrack.id) : null
  const { radioMode, radioNext } = useStorePick('radioMode', 'radioNext')
  // The queue is still checking which version of this song to play (see
  // versionSwapPending) - nothing loads until it answers.
  const versionHeld = useStore(s => s.versionSwapPending != null && s.versionSwapPending === s.currentTrack?.id)
  // Another of the account's devices makes the sound: the store shows its
  // song, the controls go to it, and both slots here stay empty.
  const remoteOn = useRemotePlayback((s) => s.on)
  const { radioFmActive, radioFmNowPlaying, radioFmMatchedSong } = useStorePick('radioFmActive', 'radioFmNowPlaying', 'radioFmMatchedSong')
  const { globalHotkeysEnabled, globalHotkeyBindings } = useStorePick('globalHotkeysEnabled', 'globalHotkeyBindings')
  const { mediaOverlayEnabled } = useStorePick('mediaOverlayEnabled')
  const { eqEnabled, eqGains, eqBalance, eqMono, eqBoost, skipSilence } = useStorePick('eqEnabled', 'eqGains', 'eqBalance', 'eqMono', 'eqBoost', 'skipSilence')
  const { reverbEnabled, reverbMix, reverbDecay, pitchShift, audioFx } = useStorePick('reverbEnabled', 'reverbMix', 'reverbDecay', 'pitchShift', 'audioFx')
  const { abLoopStart, abLoopEnd, setAbLoopPoint, clearAbLoop } = useStorePick('abLoopStart', 'abLoopEnd', 'setAbLoopPoint', 'clearAbLoop')

  // Applies the playback rate to an element, letting the pitch follow the
  // rate while the pitch-shift option is on.
  const applyRate = (audio: HTMLAudioElement): void => {
    const s = useStore.getState()
    audio.playbackRate = s.playbackSpeed
    audio.preservesPitch = !s.pitchShift
  }

  // Re-assert the rate once a slot has actually loaded a resource. Setting
  // playbackRate/preservesPitch right after assigning .src (or on a slot the
  // crossfade preloaded) can be dropped when the element loads the new
  // media — which is what made a slowed/pitched track silently revert to 1x
  // partway through a playlist until some setting was toggled.
  const handleLoadedMetadata = (e: React.SyntheticEvent<HTMLAudioElement>): void => {
    const audio = e.currentTarget
    applyRate(audio)
    if (audio === getActive() && resumeTrackId.current) {
      const state = useStore.getState()
      if (state.currentTrack?.id === resumeTrackId.current) {
        const duration = Number.isFinite(audio.duration) ? audio.duration : state.currentTrack.duration
        const time = duration > 0 ? Math.min(state.currentTime, Math.max(0, duration - 0.1)) : state.currentTime
        try { audio.currentTime = time } catch { return }
        recoveryResumeAt.current = time
        setCurrentTime(time)
        if (duration > 0) setProgress(time / duration)
      }
      resumeTrackId.current = null
    }
    // Both slots share this handler - only the active slot finishing its
    // load means the current track is ready (a preload landing on the
    // inactive slot doesn't unblock preloading the track after it).
    if (audio === getActive()) setCurrentTrackReady(true)
  }


  // FM elapsed time ticks in FmElapsedTime / FmProgressFill / SeekRange.
  const fmDurationMs = radioFmNowPlaying?.duration_ms ?? 0
  // Global infoSongId (not local state) so the info panel survives switching
  // to another tab, which unmounts this view.
  const openSongInfo = (): void => {
    setShowContextMenu(false)
    if (radioFmActive) {
      const songId = radioFmNowPlaying?.song_id ?? radioFmMatchedSong?.songId
      if (songId == null) return
      useStore.getState().setInfoSongId(songId)
      return
    }
    if (!currentTrack) return
    const songId = trackIdToSongId(currentTrack.id)
    if (songId == null) return
    useStore.getState().setInfoSongId(songId)
  }

  // Two audio slots — ping-pong between them for crossfade
  const slotA = useRef<HTMLAudioElement>(null)
  const slotB = useRef<HTMLAudioElement>(null)
  const activeSlot = useRef<'A' | 'B'>('A')

  // Seek drag buffering — only commit audio.currentTime on mouse release
  const [seekDrag, setSeekDrag] = useState<number | null>(null)

  // Crossfade state (all refs — no re-renders needed)
  const cfActive     = useRef(false)
  const cfSourceIdx  = useRef(-1)
  const cfSourceUrl  = useRef<string | null>(null)
  const cfTargetIdx  = useRef(-1)
  const cfTargetUrl  = useRef<string | null>(null)
  const cfIsRadio    = useRef(false)
  const cfAttempt    = useRef(0)
  const cfOutRaf     = useRef<number | null>(null)
  const cfInRaf      = useRef<number | null>(null)
  // URL-scoped handoff marker. A boolean can go stale when a crossfade target
  // has the same track id and therefore does not trigger the load effect.
  const skipNextLoadUrl = useRef<string | null>(null)
  // Track id the active slot was last loaded for (null while held).
  const loadedTrackId = useRef<string | null>(null)

  // Pause-fade ramp ("smooth fade when pausing" setting)
  const pauseFadeRaf = useRef<number | null>(null)
  // Timer backstop for the pause-fade's final audio.pause(). requestAnimationFrame
  // is frozen while the window is hidden/occluded, so if the user pauses and
  // immediately switches tabs/apps the RAF ramp never reaches its end and the
  // audio would keep playing. A timer still fires in the background — use it to
  // guarantee the element actually pauses.
  const pauseFadeTimer = useRef<number | null>(null)
  // The current ramp's finalize(). Held in a ref so a visibilitychange handler
  // can snap the ramp to its end state the moment the window hides — RAF is
  // frozen and the timer backstop above is throttled while hidden, so without
  // this a resume ramp gets stuck mid-fade and the song plays at reduced volume
  // (and a pause ramp keeps playing) until the throttled timer eventually fires.
  const pauseFadeFinalize = useRef<(() => void) | null>(null)

  // Keep a ref of volume so RAF callbacks (created once) always see the latest value
  const volumeRef = useRef(volume)
  useEffect(() => { volumeRef.current = volume }, [volume])

  // A recovery reload is delayed by backoff and then again by metadata loading.
  // Keep its resume position live so a seek/restart during either wait cannot be
  // overwritten by the timestamp captured when recovery was first scheduled.
  const recoveryResumeAt = useRef(0)
  const recoveryGeneration = useRef(0)
  // Held while a remote (or not-yet-transcodable) ALAC file is being turned
  // into FLAC, so the stall watchdog doesn't skip a song that hasn't started
  // only because the converter is still working.
  const alacPreparing = useRef(false)
  const alacPrepGen = useRef(0)
  const alacPrepUrl = useRef<string | null>(null)
  const recoverPlaybackRef = useRef<(reason: string) => void>(() => {})
  // Calling load() resets currentTime to zero and queues a timeupdate before
  // metadata is ready. Remember which recovery owns that reload so the native
  // reset cannot overwrite the user's live resume intent.
  const recoveryLoading = useRef<{ audio: HTMLAudioElement; generation: number } | null>(null)
  // Restored tracks load paused with preload="none". Keep their position
  // through load's zero-time events, then seek when metadata becomes ready.
  const resumeTrackId = useRef(useStore.getState().currentTime > 0 ? currentTrack?.id ?? null : null)

  const getActive = (): HTMLAudioElement | null =>
    activeSlot.current === 'A' ? slotA.current : slotB.current
  const getNext = (): HTMLAudioElement | null =>
    activeSlot.current === 'A' ? slotB.current : slotA.current

  // Shown only after a short delay so cached and offline songs that start at
  // once never flash it.
  const audioLoading = usePlayerLoading((s) => s.on)
  // What a song that won't start is waiting for, said in place of the artist.
  const service = useServiceState()
  // One that does start says the outage may be over, before the next check would.
  useEffect(() => { if (!audioLoading && isPlaying && service === 'down') void recheck() }, [audioLoading, isPlaying, service])
  const waitingFor = !audioLoading || radioFmActive || (service !== 'down' && service !== 'offline')
    || !currentTrack || !resolvePlaybackUrl(currentTrack)?.startsWith('http')
    ? null : service === 'offline' ? 'Waiting for a connection…' : `Waiting for ${API_HOST}…`
  const loadingTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isAudioLoading = (): boolean => {
    const s = useStore.getState()
    const a = getActive()
    if (!a || !s.isPlaying || !s.currentTrack || s.radioFmActive || remotePlayer()) return false
    return a.paused || a.seeking || a.readyState < HTMLMediaElement.HAVE_FUTURE_DATA
  }
  const syncAudioLoading = (): void => {
    if (!isAudioLoading()) {
      if (loadingTimer.current) { clearTimeout(loadingTimer.current); loadingTimer.current = null }
      usePlayerLoading.setState({ on: false })
      return
    }
    if (loadingTimer.current) return
    loadingTimer.current = setTimeout(() => {
      loadingTimer.current = null
      usePlayerLoading.setState({ on: isAudioLoading() })
    }, 300)
  }
  const onSlotLoadingEvent = (e: React.SyntheticEvent<HTMLAudioElement>): void => {
    if (e.currentTarget === getActive()) syncAudioLoading()
  }
  useEffect(() => { syncAudioLoading() }, [isPlaying, currentTrack?.id, radioFmActive, remoteOn])
  useEffect(() => () => { if (loadingTimer.current) clearTimeout(loadingTimer.current) }, [])

  // Tracks each slot's in-flight play() promise. With preload="none" the
  // element only starts fetching once play() is called, so pausing right
  // after selecting a track (before that fetch/decode settles) races the
  // pending play() request - calling pause() while it's still outstanding
  // can lose to it and leave the track audibly playing once the data
  // arrives. Deferring the pause until play() has settled closes that gap.
  // Every play() on a slot goes through playSlot so this covers all of them
  // (recovery, the watchdog, repeat-one), not just the play button.
  const pendingPlays = useRef(new WeakMap<HTMLAudioElement, Promise<unknown>>()).current

  const playSlot = (audio: HTMLAudioElement, onRejected: (err: unknown) => void = (err) => {
    // Skipping on before a song has loaded: nothing went wrong.
    if ((err as Error | null)?.name !== 'AbortError') console.error(err)
  }): void => {
    if (remotePlayer()) return
    // The first one builds the effects graph on desktop; it must exist before
    // play() so the element never starts out unrouted.
    resumeEffectsContext()
    const p = audio.play().catch(onRejected)
    pendingPlays.set(audio, p)
    p.finally(() => { if (pendingPlays.get(audio) === p) pendingPlays.delete(audio) })
  }

  const pauseSlot = (audio: HTMLAudioElement): void => {
    const pending = pendingPlays.get(audio)
    if (pending) {
      // Wait for this play() to settle before pausing - pausing while it's
      // still outstanding can lose the race and leave the track audibly
      // playing once the data arrives. Skip the pause if a newer play()
      // has since superseded this one (a quick resume raced back in).
      pending.finally(() => { if (!pendingPlays.has(audio) || pendingPlays.get(audio) === pending) audio.pause() })
    } else if (!audio.paused) {
      // Never pause() what's paused already: after a phone call or Siri took the sound, WebKit plays
      // the song again by itself, unless a pause() in between tells it the listener wanted it off.
      audio.pause()
    }
  }

  const cancelPauseFade = (): void => {
    if (pauseFadeRaf.current != null) { cancelAnimationFrame(pauseFadeRaf.current); pauseFadeRaf.current = null }
    if (pauseFadeTimer.current != null) { clearTimeout(pauseFadeTimer.current); pauseFadeTimer.current = null }
    pauseFadeFinalize.current = null
  }

  const cancelCF = (): void => {
    cfAttempt.current++
    if (cfOutRaf.current != null) { cancelAnimationFrame(cfOutRaf.current); cfOutRaf.current = null }
    if (cfInRaf.current  != null) { cancelAnimationFrame(cfInRaf.current);  cfInRaf.current  = null }
    if (cfActive.current) {
      const na = getNext()
      if (na) {
        na.pause()
        na.removeAttribute('src')
        na.load()
        na.volume = 0
      }
      cfActive.current = false
      cfSourceIdx.current = -1
      cfSourceUrl.current = null
      cfTargetIdx.current = -1
      cfTargetUrl.current = null
      cfIsRadio.current = false
    }
    // Restore current audio to proper volume
    const a = getActive()
    if (a) a.volume = volumeRef.current
  }

  // A crossfade preloads audio for a particular source/target pair. Queue
  // appends and lazy insertion behind that pair are harmless, but a jump or
  // reorder that changes either position must cancel synchronously so the
  // audible track and displayed metadata cannot diverge.
  useLayoutEffect(() => {
    if (!cfActive.current || cfIsRadio.current) return
    const source = queue[cfSourceIdx.current]
    const target = queue[cfTargetIdx.current]
    const sequentialNext = queueIndex + 1
    const expectedTargetIdx = repeat === 'one'
      ? queueIndex
      : sequentialNext < queue.length
        ? sequentialNext
        : repeat === 'all' ? 0 : -1
    const pairChanged =
      queueIndex !== cfSourceIdx.current ||
      cfTargetIdx.current !== expectedTargetIdx ||
      !source || resolvePlaybackUrl(source) !== cfSourceUrl.current ||
      !target || resolvePlaybackUrl(target) !== cfTargetUrl.current
    if (pairChanged) cancelCF()
  }, [queue, queueIndex, repeat])

  // Compute what the next queue index would be (mirrors store's nextTrack logic,
  // without advancing). Shuffle included: the store pre-shuffles the upcoming
  // list and then advances sequentially, so the next track is queueIndex + 1
  // there too — picking a random index here (as this used to) could crossfade
  // into already-played history and desync from what nextTrack() would play.
  const computeNextIdx = (): number => {
    if (queue.length === 0) return -1
    if (repeat === 'one') return queueIndex
    const next = queueIndex + 1
    if (next >= queue.length) return repeat === 'all' ? 0 : -1
    return next
  }

  // Preload next track into inactive slot — only when crossfade is on: the
  // inactive slot is never played otherwise, so preloading just streamed data
  // that got thrown away on every track change. Shuffle queues are
  // pre-shuffled, so the next track is deterministic (queueIndex + 1) there
  // too. Radio's next track lives in radioNext, not the queue — nothing to
  // preload from here.
  // Gated on currentTrackReady: starting this fetch before the current track
  // has loaded would fight it for bandwidth, which is exactly backwards -
  // the song actually playing should never be starved for one that's just
  // getting a head start.
  const [currentTrackReady, setCurrentTrackReady] = useState(false)
  useEffect(() => {
    if (!crossfadeEnabled || radioMode || !isPlaying || queue.length === 0 || cfActive.current || !currentTrackReady || remotePlayer()) return
    let nextIdx: number
    if (repeat === 'one') nextIdx = queueIndex
    else {
      nextIdx = queueIndex + 1
      if (nextIdx >= queue.length) {
        if (repeat === 'all') nextIdx = 0
        else return
      }
    }
    const nextTrackData = queue[nextIdx]
    if (!nextTrackData) return
    if (isDonorStreamUrl(nextTrackData.streamUrl) && !cachedDonorUrl(nextTrackData.streamUrl)) {
      // Not fetched yet: fetch, then load it into the spare slot if it's still
      // the upcoming track.
      void ensureDonorUrl(nextTrackData.streamUrl).then((u) => {
        const s = useStore.getState()
        const spare = getNext()
        if (!spare || s.queue[nextIdx]?.id !== nextTrackData.id || s.currentTrack?.id === nextTrackData.id) return
        spare.src = u
        spare.load()
        applyRate(spare)
      }).catch(() => { /* the main load will surface a real failure */ })
      return
    }
    const url = resolvePlaybackUrl(nextTrackData)
    const na = getNext()
    if (!na) return
    if (sameMediaSrc(na.src, url)) {
      if (
        na.readyState === HTMLMediaElement.HAVE_NOTHING &&
        na.networkState !== HTMLMediaElement.NETWORK_LOADING &&
        !na.error
      ) na.load()
      return
    }
    na.src = url
    na.load()
    // Preloaded slots inherit the current rate too — the loadedmetadata
    // handler re-asserts it once this load settles.
    applyRate(na)
  }, [queue, queueIndex, isPlaying, repeat, crossfadeEnabled, radioMode, currentTrackReady])

  // Crossfade is the only reason to keep a speculative second media request.
  // Turning it off aborts that one inactive target while leaving pauses alone,
  // so resuming playback does not download the same next song again.
  useEffect(() => {
    if (crossfadeEnabled) return
    cancelCF()
    const na = getNext()
    if (!na) return
    na.pause()
    na.removeAttribute('src')
    na.load()
    na.volume = 0
  }, [crossfadeEnabled])

  // Route both slots through the shared Web Audio effects chain (EQ, balance,
  // mono, silence detection). Elements keep their own volume/rate handling.
  //
  // On mobile the chain only gets built once an effect is actually switched on
  // (see setEffectsChainWanted): routing a media element through Web Audio is
  // what makes background playback fragile there, and the overwhelming
  // majority of listeners never touch the EQ — no reason to make them pay for
  // it. Desktop registers them here and routes them on the first play (see
  // resumeEffectsContext).
  // In a listening party the host's EQ, boost and effects stand in for this
  // listener's own (lib/partyEq.ts); balance, mono and reverb stay theirs.
  const hostSound = useHostSound()
  const soundEq = hostSound ? hostSound.eqEnabled : eqEnabled
  const soundGains = hostSound ? hostSound.gains : eqGains
  const soundBoost = hostSound ? hostSound.boost : eqBoost
  const soundFx = hostSound ? hostSound.fx : audioFx
  const effectsInUse = soundEq || eqBalance !== 0 || eqMono || soundBoost !== 1 || reverbEnabled || skipSilence || fxInUse(soundFx, soundEq)
  useEffect(() => {
    if (effectsInUse) setEffectsChainWanted(true)
    attachAudioElement(slotA.current)
    attachAudioElement(slotB.current)
  }, [effectsInUse])

  // Push effect settings into the chain whenever they change.
  useEffect(() => {
    applyAudioEffects({
      eqEnabled: soundEq,
      gains: soundGains,
      balance: eqBalance,
      mono: eqMono,
      reverbMix: reverbEnabled ? reverbMix : 0,
      reverbDecay,
      boost: soundBoost,
      fx: soundFx,
    })
  }, [soundEq, soundGains, eqBalance, eqMono, soundBoost, reverbEnabled, reverbMix, reverbDecay, soundFx])

  // Expose seek and duration to other components
  useEffect(() => {
    _seek = (t) => {
      const remote = remotePlayer()
      if (remote) { remote.seek(t); return }
      const audio = getActive()
      if (!audio) return
      cancelCF()
      const target = Math.max(0, t)
      // Record intent before touching the media element: assigning currentTime
      // can throw while its source is in an error/reload state.
      recoveryResumeAt.current = target
      audio.volume = volumeRef.current
      try { audio.currentTime = target } catch { /* recovery will apply it once seekable */ }
      setCurrentTime(target)
      const dur = isFinite(audio.duration) ? audio.duration : (useStore.getState().currentTrack?.duration || 0)
      if (dur > 0) setProgress(Math.min(target / dur, 1))
    }
    _getAudioDuration = () => remotePlayer()?.duration() ?? getActive()?.duration ?? 0
    _getAudioCurrentTime = () => remotePlayer()?.position() ?? (resumeTrackId.current ? useStore.getState().currentTime : getActive()?.currentTime ?? 0)
    _getAudioTrackId = () => remotePlayer() ? useStore.getState().currentTrack?.id ?? null : loadedTrackId.current
    return () => { _seek = null; _getAudioDuration = null; _getAudioCurrentTime = null; _getAudioTrackId = null }
  }, []) // stable — only depends on refs

  // Load full metadata when track changes or currentTrackFull is cleared
  useEffect(() => {
    if (!currentTrack) return
    if (currentTrackFull) return  // already populated — skip
    // Guard against stale async responses: if the track changes again before
    // a fetch resolves, that response must not overwrite the new track's
    // metadata (this is what caused a finished song's metadata to bleed
    // into the next one).
    const trackId = currentTrack.id
    const isStale = (): boolean => useStore.getState().currentTrack?.id !== trackId
    // Build synthetic FullTrack immediately so cover art + artist show
    // A downloaded song's cover is saved to disk alongside its audio - use that
    // copy so the (possibly personalized) art shows with no network, as long
    // as it was saved from the cover this track currently resolves to.
    const localArt = offlineCoverUrl(currentTrack, useStore.getState().offlineTracks)
    const synthetic: FullTrack = {
      ...currentTrack,
      albumArt: localArt ?? currentTrack.imageUrl ?? null,
      lyrics: null,
      syncedLyrics: null,
      producer: null,
      notes: null,
      ext: '',
    }
    setCurrentTrackFull(synthetic)
    // Donor files carry their art embedded in the file itself (MP3 ID3), not
    // on the API - fetch just the tag and show it once it's read.
    const donorFileId = donorFileIdFromTrackId(currentTrack.id)
    if (donorFileId && !synthetic.albumArt) {
      void ensureDonorCover(donorFileId).then((url) => {
        if (url && !isStale()) setCurrentTrackFull({ ...synthetic, albumArt: url })
      })
    }
    // Fetch lyrics from API if this is a tracker song (id = "jw-{n}")
    const songId = trackIdToSongId(currentTrack.id)
    if (songId != null) {
      // Serve from session cache to avoid re-hitting /songs/ when replaying
      // or revisiting a song.
      const cached = lyricsCache.get(songId)
      if (cached && Date.now() - cached.ts < LYRICS_CACHE_TTL_MS) {
        setCurrentTrackFull({ ...synthetic, lyrics: cached.lyrics, syncedLyrics: cached.syncedLyrics })
      } else {
        // Show the offline-downloaded snapshot immediately (if any) so a
        // synced/downloaded song doesn't sit blank waiting on the network —
        // the live fetch below overwrites it with fresh data when it succeeds.
        const offlineMeta = useStore.getState().offlineTracks[currentTrack.id]
        if (offlineMeta) {
          setCurrentTrackFull({ ...synthetic, albumArt: localArt ?? offlineMeta.imageUrl ?? synthetic.albumArt, lyrics: offlineMeta.lyrics, syncedLyrics: offlineMeta.syncedLyrics })
        } else {
          // Flagged pending so WRLD's layout doesn't read the still-null
          // lyrics as "this song has none" and snap to the centered,
          // no-lyrics arrangement before the fetch below has a chance to say
          // otherwise.
          setCurrentTrackFull({ ...synthetic, lyricsPending: true })
        }
        getSongById(songId)
          .then((song) => {
            const syncedLyrics = song.synced_lyrics || null
            const lyrics = song.lyrics || null
            lyricsCache.set(songId, { lyrics, syncedLyrics, ts: Date.now() })
            if (isStale()) return
            setCurrentTrackFull({ ...synthetic, lyrics, syncedLyrics })
          })
          .catch(() => { if (!offlineMeta && !isStale()) setCurrentTrackFull(synthetic) /* no network - treat as no lyrics; an offline snapshot (if any) was already applied above */ })
      }
    } else if (!donorFileId) {
      // Local track — load lyrics + cover art from IPC
      const el = (window as any).electron
      if (el && currentTrack.path) {
        el.readTrackMetadata(currentTrack.path).then((meta: Record<string, any> | null) => {
          if (isStale()) return
          if (meta && !meta.error) {
            setCurrentTrackFull(prev => prev ? {
              ...prev,
              lyrics: meta.lyrics || null,
              syncedLyrics: meta.syncedLyrics || null,
              ext: currentTrack.path.split('.').pop() || prev.ext,
              bitrate: meta.bitrate ?? prev.bitrate,
              sampleRate: meta.sampleRate ?? prev.sampleRate,
              bitsPerSample: meta.bitsPerSample ?? prev.bitsPerSample,
              channels: meta.channels ?? prev.channels,
              fileSize: meta.fileSize ?? prev.fileSize,
            } : prev)
          }
        }).catch(() => {})
        if (!currentTrack.imageUrl) {
          el.readAlbumArt(currentTrack.path, 512).then((a: string | null) => {
            if (isStale()) return
            if (a) {
              updateLibraryTrack(currentTrack.id, { albumArt: a })
              setCurrentTrackFull(prev => prev ? { ...prev, albumArt: a } : prev)
            }
          }).catch(() => {})
        }
      }
    }
  }, [currentTrack?.id, currentTrackFull])

  // Ask the main process to transcode an ALAC source to FLAC and play that.
  // AAC in the same container comes back as 'other' and is left to the caller.
  // `recoverOnOther` retries a file that already failed; the offline-copy
  // fallback passes false so a corrupt AAC file still falls through to streaming.
  const requestAlac = (audio: HTMLAudioElement, trackId: string, url: string, recoverOnOther = true): Promise<'alac' | 'other' | 'error'> => {
    const el = (window as any).electron
    if (!el?.preparePlayback || !trackId || !url) return Promise.resolve('other')
    const ready = alacPlayable.get(url)
    if (ready) {
      if (!sameMediaSrc(audio.currentSrc || audio.src, ready)) {
        audio.src = ready
        audio.volume = volumeRef.current
        applyRate(audio)
        if (useStore.getState().isPlaying) playSlot(audio)
      }
      return Promise.resolve('alac')
    }
    if (alacPreparing.current && alacPrepUrl.current === url) return Promise.resolve('alac')
    const gen = ++alacPrepGen.current
    alacPrepUrl.current = url
    alacPreparing.current = true
    runLog('playback', `preparing ALAC playback for ${describeSource(url)}`)
    return el.preparePlayback({ url }).then((result: { path?: string; error?: string } | null) => {
      if (gen !== alacPrepGen.current) return 'alac' as const
      alacPreparing.current = false
      const a = getActive()
      const s = useStore.getState()
      if (!a || s.currentTrack?.id !== trackId) return 'alac' as const
      if (result?.path) {
        const play = toFileUrl(result.path)
        alacPlayable.set(url, play)
        if (!sameMediaSrc(a.currentSrc || a.src, play)) {
          a.src = play
          a.volume = volumeRef.current
          applyRate(a)
          if (s.isPlaying) playSlot(a)
        }
        return 'alac' as const
      }
      if (result?.error) {
        runLog('playback', `ALAC prepare failed for "${s.currentTrack?.title}": ${result.error}`)
        if (s.isPlaying) {
          showAppToast(`Couldn't play "${s.currentTrack?.title}" (${result.error})`)
          automatically('failed', () => setIsPlaying(false))
        }
        return 'error' as const
      }
      if (recoverOnOther && a.error && s.isPlaying) recoverPlaybackRef.current('error')
      return 'other' as const
    }).catch((err: unknown) => {
      if (gen !== alacPrepGen.current) return 'alac' as const
      alacPreparing.current = false
      runLog('playback', `ALAC prepare failed: ${String(err)}`)
      return 'error' as const
    })
  }

  // Load audio into active slot when track changes
  useEffect(() => {
    const audio = getActive()
    if (resumeTrackId.current !== currentTrack?.id) resumeTrackId.current = null
    if (remoteOn) {
      // Nothing is loaded while another device plays, so nothing here can
      // start, end or count as a listen.
      loadedTrackId.current = null
      skipNextLoadUrl.current = null
      resumeTrackId.current = null
      setCurrentTrackReady(false)
      cancelCF()
      cancelPauseFade()
      for (const slot of [slotA.current, slotB.current]) {
        if (!slot) continue
        slot.removeAttribute('src')
        slot.load()
      }
      return
    }
    if (!audio || !currentTrack) return
    // Playback moved here from another device: pick up where it was.
    if (takeResumeHere(currentTrack.id) && loadedTrackId.current !== currentTrack.id && useStore.getState().currentTime > 0) {
      resumeTrackId.current = currentTrack.id
    }
    // Already loaded (a crossfade started it, or the hold began after it
    // loaded): a version hold starting or ending must not reload or stop it.
    if (loadedTrackId.current === currentTrack.id) return
    const fileUrl = resolvePlaybackUrl(currentTrack)
    fillSessionArtist(currentTrack.id, currentTrack.streamUrl)

    if (skipNextLoadUrl.current === fileUrl) {
      // Crossfade just swapped — audio already playing on active slot
      skipNextLoadUrl.current = null
      loadedTrackId.current = currentTrack.id
      audio.volume = volumeRef.current
      // This slot was loaded by the crossfade preload, which never ran the
      // rate setup below — apply it now or the faded-in track plays at 1x.
      applyRate(audio)
      setCurrentTrackReady(true)
      return
    }
    // A same-id crossfade can leave the marker unconsumed. It must never skip
    // a later, genuinely different source change.
    skipNextLoadUrl.current = null

    if (versionHeld) {
      // Stop the previous song and wait: the store either swaps in the
      // preferred version (a new id, loaded below) or clears the hold.
      loadedTrackId.current = null
      setCurrentTrackReady(false)
      cancelCF()
      cancelPauseFade()
      audio.removeAttribute('src')
      audio.load()
      return
    }
    loadedTrackId.current = currentTrack.id

    // Donor cloud files can't be streamed by URL (the route needs the auth
    // header) - fetch the blob first, then load it once it's ready.
    if (isDonorStreamUrl(currentTrack.streamUrl) && !cachedDonorUrl(currentTrack.streamUrl)) {
      const trackId = currentTrack.id
      const { streamUrl, title } = currentTrack
      setCurrentTrackReady(false)
      cancelCF()
      cancelPauseFade()
      // Stop the previous track while the file downloads.
      audio.removeAttribute('src')
      audio.load()
      ensureDonorUrl(currentTrack.streamUrl).then((url) => {
        const s = useStore.getState()
        const a = getActive()
        if (!a || s.currentTrack?.id !== trackId) return
        fillSessionArtist(trackId, streamUrl)
        a.src = url
        a.volume = volumeRef.current
        applyRate(a)
        // Through playSlot like every other play: it wakes the effects graph
        // and lets a quick pause wait for this play() to settle.
        if (s.isPlaying) playSlot(a)
      }).catch((err) => {
        console.error('Could not load donor file', err)
        const s = useStore.getState()
        if (s.currentTrack?.id !== trackId) return
        const notFound = err instanceof SessionEditNotFoundError
        if (isSessionEditPlaceholder(streamUrl)) {
          showPlaybackNotice(notFound
            ? `No session edit found for "${title}"`
            : `Couldn't load the session edit for "${title}"`)
        }
        // A file that isn't there won't appear on retry, and stopping the
        // queue on it is the wrong call: move on, as with any other
        // unplayable song. Offline, every later fetch fails the same way, so
        // stop there instead of burning through the queue.
        if (!s.isPlaying) return
        if (!notFound && navigator.onLine === false) { automatically('failed', () => setIsPlaying(false)); return }
        skipUnplayableTrack(
          notFound ? 'no session edit was found for them' : "their files couldn't be loaded",
          `${notFound ? 'session edit not found' : 'donor/session-edit load failed'} for ${streamUrl}: ${String(err)}`,
        )
      })
      return
    }

    setCurrentTrackReady(false)
    cancelCF()
    cancelPauseFade()
    audio.src = fileUrl
    audio.volume = volumeRef.current
    applyRate(audio)
    if (isPlaying) playSlot(audio)
    // Local ALAC is transcoded inside the local-media handler. A remote file
    // starts as itself (so AAC is not delayed) and is swapped if it is ALAC.
    if (!fileUrl.startsWith('local-media:') && isAlacCandidate(fileUrl)) requestAlac(audio, currentTrack.id, fileUrl)
  }, [currentTrack?.id, versionHeld, remoteOn])

  // Rotate suggested covers (when the setting is on and the song has no cover
  // the user set). Keyed on the track id rather than the play-credit threshold
  // so the cover is picked as the song starts and then holds for the whole
  // play — advancing mid-song would swap the art out from under the user.
  // Released songs are excluded: they already have real official artwork, so
  // "suggestions" there would just be fan-made covers overriding it.
  useEffect(() => {
    // The device that plays picks; two would rotate it twice.
    if (currentSongId == null || currentTrack?.genre === 'released' || remotePlayer()) return
    useStore.getState()._maybeRotateCover(currentSongId)
  }, [currentSongId, currentTrack?.genre])

  // Play / pause
  useEffect(() => {
    const audio = getActive()
    if (!audio || remoteOn) return
    cancelPauseFade()
    // Only ramp when the window is actually visible. A play/pause fired while
    // hidden (mini player, tray, another tab in front) can't animate — RAF is
    // frozen — so skip the fade and apply the end state instantly instead of
    // starting a ramp that would sit stuck at the wrong volume until a
    // throttled timer catches up.
    const smoothFade = useStore.getState().pauseFadeEnabled && !cfActive.current
      && document.visibilityState === 'visible'
    // Autoplay policy can leave the effects AudioContext suspended until a
    // gesture — kick it on every play so audio never routes into a dead graph.
    if (isPlaying) resumeEffectsContext()
    if (isPlaying) {
      if (smoothFade) {
        // Ramp back up — from 0 on a normal resume, or from wherever a
        // still-running fade-out left the volume when it got cancelled above.
        const from = audio.paused ? 0 : audio.volume
        audio.volume = from
        playSlot(audio)
        const startTime = performance.now()
        // Land the ramp at full volume — from the RAF ramp completing, or from
        // the timer backstop below. RAF is frozen while this window is hidden/
        // occluded, so a resume triggered remotely (mini player or tray with
        // the main window minimized) would otherwise start playback with the
        // volume stuck at the 0 set above — the song "plays" silently.
        const finalize = (): void => {
          cancelPauseFade()
          audio.volume = volumeRef.current
        }
        const tick = (): void => {
          const t = Math.min((performance.now() - startTime) / PAUSE_FADE_MS, 1)
          // volumeRef read per-frame so slider moves mid-ramp still land
          audio.volume = from + (volumeRef.current - from) * t
          if (t < 1) pauseFadeRaf.current = requestAnimationFrame(tick)
          else finalize()
        }
        pauseFadeFinalize.current = finalize
        pauseFadeRaf.current = requestAnimationFrame(tick)
        pauseFadeTimer.current = window.setTimeout(finalize, PAUSE_FADE_MS + 50)
      } else {
        // Instant resume (fade off, or fired while hidden). Restore volume in
        // case a previous ramp was snapped/cancelled mid-fade at a low value.
        audio.volume = volumeRef.current
        playSlot(audio)
      }
    } else {
      // Pause must stop BOTH slots. Mid-crossfade the incoming slot is also
      // playing, and a boundary race (the outgoing's `ended` firing around the
      // same tick) can clear cfActive before this effect runs — so relying on
      // cancelCF() alone to stop the incoming element isn't race-proof.
      // Pausing both elements unconditionally guarantees nothing keeps playing.
      if (cfActive.current) cancelCF()
      if (smoothFade && !audio.paused && !audio.ended) {
        // Fade only the active slot; the inactive one is silenced immediately
        // (it should never be audible outside a crossfade anyway).
        const next = getNext()
        if (next) pauseSlot(next)
        const startVol = audio.volume
        const startTime = performance.now()
        // Finalize the pause. Runs from whichever fires first — the RAF ramp
        // completing, or the timer backstop below (which still fires when the
        // window is hidden and RAF is frozen). cancelPauseFade() makes it
        // idempotent by clearing the other pending handle.
        const finalize = (): void => {
          cancelPauseFade()
          pauseSlot(audio)
          // Restore element volume while silent so any code path that plays
          // this slot without going through the resume ramp isn't stuck at 0.
          audio.volume = volumeRef.current
        }
        const tick = (): void => {
          const t = Math.min((performance.now() - startTime) / PAUSE_FADE_MS, 1)
          audio.volume = startVol * (1 - t)
          if (t < 1) pauseFadeRaf.current = requestAnimationFrame(tick)
          else finalize()
        }
        pauseFadeFinalize.current = finalize
        pauseFadeRaf.current = requestAnimationFrame(tick)
        // Backstop so the pause still lands if RAF is frozen (tab hidden / app
        // backgrounded) before the ramp finishes. Small margin past the ramp so
        // it normally loses the race to RAF and only wins when RAF is stalled.
        pauseFadeTimer.current = window.setTimeout(finalize, PAUSE_FADE_MS + 50)
      } else {
        if (slotA.current) pauseSlot(slotA.current)
        if (slotB.current) pauseSlot(slotB.current)
      }
    }
  }, [isPlaying, remoteOn])

  // ── Stream recovery ────────────────────────────────────────────────────────
  // Mobile networks drop connections mid-song constantly — a wifi/cellular
  // handoff, a dead spot on a train, the radio powering down behind a lock
  // screen. When that happens the element either fires 'error' or simply stops
  // advancing, and neither state fixes itself: play() on an errored element
  // rejects, so playback stayed dead for the rest of the session while the UI
  // cheerfully showed a playing state. That is what "it randomly stops" is.
  //
  // Reload the same URL and resume from where it died instead, on a bounded
  // backoff. Everything here is event- or wall-clock-driven rather than
  // tick-counted, because a hidden mobile tab has its timers throttled to a
  // fraction of their nominal rate.
  const recoveryAttempts   = useRef(0)
  const recoveryTimer      = useRef<number | null>(null)
  const lastRecoveryAt     = useRef(0)
  const recoveryStartedAt  = useRef(0)
  const recoveryProbe      = useRef<object | null>(null)
  // Last observed playhead position and when it was observed — the pair that
  // distinguishes "buffering" from "the stream is gone".
  const lastProgressTime   = useRef(0)
  const lastProgressAt     = useRef(Date.now())
  // Pauses the app didn't ask for (audio focus lost to a call or another app).
  const unexpectedPauses   = useRef(0)
  // Tracks skipped in a row for being unplayable.
  const consecutiveSkips   = useRef(0)
  // The missing session file already searched for, so a song is looked up once and not in a loop.
  const lookedAgainFor     = useRef('')

  const clearRecoveryTimer = (): void => {
    if (recoveryTimer.current != null) { clearTimeout(recoveryTimer.current); recoveryTimer.current = null }
  }

  useEffect(() => {
    recoveryAttempts.current = 0
    unexpectedPauses.current = 0
    lastProgressTime.current = 0
    lastProgressAt.current = Date.now()
    // A normal source change has already reset the active element to zero;
    // after a crossfade swap it is already partway through the incoming song.
    recoveryResumeAt.current = getActive()?.currentTime ?? 0
    recoveryGeneration.current++
    recoveryLoading.current = null
    recoveryProbe.current = null
    clearRecoveryTimer()
  }, [currentTrack?.id])
  useEffect(() => () => {
    recoveryGeneration.current++
    recoveryLoading.current = null
    recoveryProbe.current = null
    clearRecoveryTimer()
  }, [])

  const scheduleReload = (audio: HTMLAudioElement, trackId: string, url: string, delay: number): void => {
    const queueIndex = useStore.getState().queueIndex
    lastRecoveryAt.current = Date.now()
    // Scheduling a replacement must not invalidate an in-flight load yet: the
    // user can pause during backoff, canceling this retry, while the prior load
    // is still capable of restoring its position once metadata arrives.
    const scheduledGeneration = recoveryGeneration.current

    recoveryTimer.current = window.setTimeout(() => {
      recoveryTimer.current = null
      const a = getActive()
      const s = useStore.getState()
      // The user may have paused or skipped away while we waited, or a newer
      // recovery may already own this slot. Track objects are also replaced
      // for artwork and display-preference updates, so compare stable playback
      // identity rather than object reference.
      if (!a || a !== audio || !s.isPlaying || s.currentTrack?.id !== trackId
        || resolvePlaybackUrl(s.currentTrack) !== url || s.queueIndex !== queueIndex
        || recoveryGeneration.current !== scheduledGeneration || cfActive.current) return
      // Only an actual replacement load supersedes the previous metadata
      // callback and its timeupdate quarantine.
      const generation = ++recoveryGeneration.current
      const onReady = (): void => {
        a.removeEventListener('loadedmetadata', onReady)
        if (recoveryLoading.current?.audio === a
          && recoveryLoading.current.generation === generation) {
          recoveryLoading.current = null
        }
        const latest = useStore.getState()
        if (latest.currentTrack?.id !== trackId || resolvePlaybackUrl(latest.currentTrack) !== url
          || latest.queueIndex !== queueIndex
          || getActive() !== a || recoveryGeneration.current !== generation
          || cfActive.current) return
        // This load recovered while a follow-up retry was still backing off.
        // Its successful metadata handoff makes that replacement unnecessary.
        clearRecoveryTimer()
        const latestResumeAt = recoveryResumeAt.current
        // Streamed audio reports Infinity duration until the server has sent
        // enough to know the length; seeking then silently no-ops, and the
        // stall detector picks that up as another round.
        if (latestResumeAt > 0 && isFinite(a.duration) && latestResumeAt < a.duration) {
          try { a.currentTime = latestResumeAt } catch { /* not seekable yet */ }
        }
        applyRate(a)
        a.volume = volumeRef.current
        // A pause that lands during metadata loading should suppress autoplay,
        // not discard the restored position needed by the next manual resume.
        if (latest.isPlaying) playSlot(a, () => {})
      }
      a.addEventListener('loadedmetadata', onReady)
      recoveryLoading.current = { audio: a, generation }
      a.src = url
      a.load()
      // Fresh stall budget so the reload itself isn't immediately judged.
      lastProgressAt.current = Date.now()
    }, delay)
  }

  // Reloads the active slot and picks up where it stopped. Reads everything
  // from the store/refs so a stale closure (the watchdog interval holds one)
  // can still call it safely.
  const recoverPlayback = (reason: string): void => {
    const audio = getActive()
    const track = useStore.getState().currentTrack
    if (!audio || !track || !useStore.getState().isPlaying || remotePlayer()) return
    // A crossfade deliberately drives one slot to silence - never reload
    // through one. (A pending seek is filtered by the caller, not here: a
    // stream that dies mid-seek leaves `seeking` stuck true, and that case
    // still has to be recoverable.)
    if (cfActive.current) return
    // A retry is already queued, or the server is being asked what's wrong.
    if (recoveryTimer.current != null || recoveryProbe.current) return

    const url = resolvePlaybackUrl(track)
    if (!url) return  // donor file still downloading - nothing to reload yet
    // Nothing to retry into while the device is offline - don't burn attempts;
    // the 'online' listener in the watchdog retries the moment it's back.
    // Downloaded and local files are unaffected by connectivity.
    if (url.startsWith('http') && navigator.onLine === false) return

    if (recoveryAttempts.current >= MAX_RECOVERY_ATTEMPTS) {
      // Out of quick retries. Whether to keep going depends on what's broken,
      // so ask the server.
      const probe = {}
      recoveryProbe.current = probe
      const trackId = track.id
      const generation = recoveryGeneration.current
      void probeSource(url).then((result) => {
        if (recoveryProbe.current !== probe) return
        recoveryProbe.current = null
        const s = useStore.getState()
        // Paused, skipped or crossfaded away while the server answered.
        if (getActive() !== audio || !s.isPlaying || s.currentTrack?.id !== trackId
          || recoveryGeneration.current !== generation || cfActive.current || recoveryTimer.current != null) return
        if (result.verdict === 'down' && Date.now() - recoveryStartedAt.current < RECOVERY_WINDOW_MS) {
          runLog('playback', `${reason} on "${track.title}" (${trackId}), ${result.detail} - retrying in ${SLOW_RETRY_MS / 1000}s`)
          scheduleReload(audio, trackId, url, SLOW_RETRY_MS)
          return
        }
        if (recoveryLoading.current?.audio === audio) recoveryLoading.current = null
        if (result.verdict === 'down') {
          // Still no connection. Stop pretending - a paused player the user
          // can tap is far better than a play button that lies.
          runLog('playback', `gave up on "${track.title}" (${trackId}) after ${RECOVERY_WINDOW_MS / 60000} minutes (${reason}), ${result.detail}`)
          showAppToast(`Couldn't play "${track.title}" (${result.reason})`)
          automatically('failed', () => setIsPlaying(false))
          return
        }
        // The server answers fine, so it's this file that won't play through
        // (cut short, or broken at this point). Stopping the whole queue on it
        // is the wrong call - move on, as with any other unplayable song.
        const why = result.verdict === 'broken' ? result.reason
          : reason === 'stalled' ? (lastProgressTime.current === 0 ? 'they never started playing' : 'playback kept stalling')
          : reason === 'play-rejected' ? "the player wouldn't start them"
          : 'they kept failing to load'
        skipUnplayableTrack(why, `${reason} after ${MAX_RECOVERY_ATTEMPTS} reloads, ${describeMediaError(audio.error)}, ${describeSource(url)}, probe ${result.verdict}: ${result.detail}`)
      })
      return
    }

    if (recoveryAttempts.current === 0) recoveryStartedAt.current = Date.now()
    const attempt = recoveryAttempts.current++
    // Zero is a meaningful user intent (restart/seek-to-start), so fall back to
    // the live intent ref rather than an older progress sample.
    // This ref is authoritative: the element can retain an obsolete non-zero
    // currentTime when a user seek/restart throws during an error state.
    const resumeAt = recoveryResumeAt.current
    runLog('playback', `${reason} on "${track.title}" (${track.id}) - reloading at ${resumeAt.toFixed(1)}s (attempt ${attempt + 1}/${MAX_RECOVERY_ATTEMPTS})`)
    scheduleReload(audio, track.id, url, Math.min(1000 * 2 ** attempt, 8000))
  }
  recoverPlaybackRef.current = recoverPlayback

  // A source the browser can't play at all — a 404, a codec it doesn't
  // support — will never come back on retry, and stopping dead in the middle
  // of a queue is the same complaint from the user's side. Move past it.
  // `reason` finishes the stop toast; `detail` is for the run log.
  const skipUnplayableTrack = (reason: string, detail: string): void => {
    const track = useStore.getState().currentTrack
    const label = track ? `"${track.title}" (${track.id})` : 'the current track'
    // Repeat one would only pick the same song again.
    if (track && useStore.getState().repeat === 'one' && !useStore.getState().radioMode) {
      runLog('playback', `stopping on ${label}, on repeat one: ${detail}`)
      showAppToast(`"${track.title}" can't be played (${reason})`)
      automatically('failed', () => setIsPlaying(false))
      return
    }
    if (consecutiveSkips.current >= MAX_CONSECUTIVE_SKIPS) {
      const count = consecutiveSkips.current + 1
      runLog('playback', `stopping after ${count} unplayable songs in a row, the last ${label}: ${detail}`)
      showAppToast(`Stopped: ${count} songs in a row couldn't be played (${reason})`)
      automatically('failed', () => setIsPlaying(false))
      return
    }
    consecutiveSkips.current++
    runLog('playback', `skipping ${label}, ${consecutiveSkips.current} in a row: ${detail}`)
    automatically('failed', () => { if (!nextTrack()) setIsPlaying(false) })
  }

  // A downloaded copy that won't open (deleted, its drive gone, or left behind
  // by a folder move that didn't finish) used to count as an unplayable song,
  // with no retry. With Sync on nearly every song plays from its copy, so they
  // all failed the same way and playback stopped for good, restart or not.
  // The song itself is fine: play the copy's new location if the index on
  // disk moved, otherwise stream it. The next playlist resync downloads it
  // again (see isOfflineCopyUnreadable).
  const fallBackFromOfflineCopy = async (audio: HTMLAudioElement, track: Track, entry: OfflineTrackMeta, failure: string): Promise<void> => {
    const src = audio.currentSrc || audio.src
    // Holds off the watchdog's own reload of the same copy meanwhile.
    const probe = {}
    recoveryProbe.current = probe
    clearRecoveryTimer()
    const result = await probeSource(src)
    // The copy is there and this player understands the type. ALAC reports
    // that way (audio/mp4, same as AAC) and then fails to decode. Transcode
    // it; marking the copy missing would throw away a file that's fine.
    if (result.verdict === 'playable' && isAlacCandidate(src)) {
      if (recoveryProbe.current !== probe) return
      recoveryProbe.current = null
      const s = useStore.getState()
      if (getActive() !== audio || !s.isPlaying || s.currentTrack?.id !== track.id) return
      // false: a container that is not actually ALAC must still be marked
      // unreadable below, the same as any other copy that won't open.
      const kind = await requestAlac(audio, track.id, src, false)
      if (kind !== 'other') return
    }
    markOfflineCopyUnreadable(track.id, entry)
    await rereadOfflineIndex()
    if (recoveryProbe.current !== probe) return
    recoveryProbe.current = null
    const s = useStore.getState()
    if (getActive() !== audio || !s.isPlaying || s.currentTrack?.id !== track.id) return
    const next = resolvePlaybackUrl(track)
    runLog('playback', `downloaded copy of "${track.title}" (${track.id}) won't play: ${failure}, ${describeSource(src)}, ${result.detail}. ${next ? `Trying ${describeSource(next)}` : 'No other source'}`)
    if (!next || sameMediaSrc(src, next)) {
      skipUnplayableTrack(result.reason, `${failure}, ${result.detail}`)
      return
    }
    recoveryAttempts.current = 0
    scheduleReload(audio, track.id, next, 0)
  }

  // Data still arriving means the element is buffering, not dead. On a slow
  // connection a song can take longer than STALL_TIMEOUT_MS to buffer enough
  // to start or resume, and treating that as a stall threw away what had
  // downloaded and started the wait over - four times, then stopped. A
  // connection that's really gone sends nothing, so the stall still shows.
  const handleAudioProgress = (audio: HTMLAudioElement): void => {
    if (audio === getActive()) lastProgressAt.current = Date.now()
  }

  // The file a session plays was moved or renamed in Files: look for it once before giving the song up.
  const isGoneSession = (track: Track, src: string): boolean =>
    track.genre === 'recording_session' && trackIdToSongId(track.id) != null && lookedAgainFor.current !== src

  const playMovedSession = async (track: Track, src: string, giveUp: () => void): Promise<void> => {
    lookedAgainFor.current = src
    const songId = trackIdToSongId(track.id)
    const gone = new URL(src).searchParams.get('path') ?? ''
    const found = songId == null ? null : await replaceGoneSessionFile(songId, gone).catch((e) => {
      console.error('Could not look for the moved session file', e)
      return null
    })
    const s = useStore.getState()
    const audio = getActive()
    if (!audio || !s.isPlaying || s.currentTrack?.id !== track.id || remotePlayer()) return
    if (!found) { giveUp(); return }
    runLog('playback', `"${track.title}" (${track.id}): ${gone} is gone, playing ${found.path}`)
    if (found.relinked) s._scheduleProfilePush(['userSettings'])
    const at = { path: found.path, streamUrl: found.url, artist: fileStem(found.path) }
    useStore.setState({
      currentTrack: { ...s.currentTrack, ...at },
      currentTrackFull: s.currentTrackFull?.id === track.id ? { ...s.currentTrackFull, ...at } : s.currentTrackFull,
      queue: s.queue.map((t) => (t.id === track.id ? { ...t, ...at } : t)),
    })
    audio.src = found.url
    audio.volume = volumeRef.current
    applyRate(audio)
    playSlot(audio)
  }

  const handleAudioError = (audio: HTMLAudioElement, slot: string): void => {
    // The inactive slot gets its src blanked by cancelCF(), which fires an
    // error of its own, and a preload dying is harmless either way.
    const err = audio.error
    if (!err || err.code === MediaError.MEDIA_ERR_ABORTED || remotePlayer()) return
    // A failed recovery load may never produce loadedmetadata, so its
    // timeupdate quarantine must be released by the terminal error instead.
    if (recoveryLoading.current?.audio === audio) recoveryLoading.current = null
    if (audio !== getActive()) {
      if (cfActive.current && audio === getNext()) cancelCF()
      return
    }
    const src = audio.currentSrc || audio.src
    const { currentTrack: track, offlineTracks, isPlaying: playing } = useStore.getState()
    runLog('playback', `error on "${track?.title}" (${track?.id}) in ${slot}: ${describeMediaError(err)}, ${describeSource(src)}`)
    if (!playing) return
    // An ALAC file fails immediately. Hold recovery while it is transcoded to
    // FLAC; the swap lands in requestAlac. Local files usually never get here
    // — the protocol handler transcodes them before the element sees ALAC —
    // and only do when ffmpeg is not installed yet.
    if (alacPreparing.current) return
    const offline = track ? offlineTracks[track.id] : undefined
    if (track && offline && src.startsWith('local-media:') && !isOfflineCopyUnreadable(track.id, offline)) {
      void fallBackFromOfflineCopy(audio, track, offline, describeMediaError(err))
      return
    }
    if (track && isAlacCandidate(src)
      && (err.code === MediaError.MEDIA_ERR_DECODE || err.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED)
      && lastProgressTime.current === 0) {
      requestAlac(audio, track.id, src)
      return
    }
    // Unsupported before a single frame played = the file itself is the
    // problem, or the server errored on the first request (see probeSource) -
    // retry that, skip the rest. Mid-song it means the connection died, which
    // is recoverable.
    if (err.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED && lastProgressTime.current === 0) {
      const trackId = track?.id
      void probeSource(src).then((result) => {
        // Moved on while the server answered: skipped, paused, or a reload
        // already cleared the error.
        if (audio !== getActive() || !audio.error || !useStore.getState().isPlaying
          || useStore.getState().currentTrack?.id !== trackId) return
        // A file on this computer that reads fine, in a type this player
        // plays, yet won't open is damaged: no reload changes that.
        if (result.verdict === 'down' || (result.verdict === 'playable' && !src.startsWith('local-media:'))) {
          runLog('playback', `"${track?.title}" (${trackId}) failed to open, ${result.detail} - retrying`)
          recoverPlayback('server error')
        } else if (result.gone && track && isGoneSession(track, src)) {
          void playMovedSession(track, src, () => skipUnplayableTrack(result.reason, `${describeMediaError(err)}, ${describeSource(src)}, probe ${result.verdict}: ${result.detail}`))
        } else {
          skipUnplayableTrack(result.reason, `${describeMediaError(err)}, ${describeSource(src)}, probe ${result.verdict}: ${result.detail}`)
        }
      })
      return
    }
    recoverPlayback('error')
  }

  // Something outside the app paused us: audio focus went to a phone call or
  // another player, or the browser dropped the media session. One nudge back
  // is worth trying (hidden tabs do get spuriously paused, which is what the
  // watchdog below was built for), but if it happens again straight away the
  // OS means it — stop fighting and let the UI say so.
  const handleAudioPause = (audio: HTMLAudioElement): void => {
    if (audio !== getActive() || remotePlayer()) return
    if (!useStore.getState().isPlaying) return   // our own pause; already in sync
    if (audio.ended || audio.error) return       // handled by ended/error paths
    if (cfActive.current || pauseFadeRaf.current != null) return
    // Assigning .src fires a pause of its own (the media load algorithm pauses
    // the element before tearing down the old resource), and it resets
    // readyState to HAVE_NOTHING. Without this, every track change - and every
    // recovery reload - would read as the OS taking playback away, so a quick
    // triple-tap on skip was enough to stop the player outright.
    if (audio.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return
    unexpectedPauses.current++
    if (unexpectedPauses.current > 2) {
      console.warn('Playback paused externally - yielding')
      setIsPlaying(false)
      return
    }
    playSlot(audio, () => {})
  }

  // The reverse: the active slot started playing without the app asking -
  // the browser resuming after an interruption it caused (Android gives audio
  // back after a call or another app's sound and resumes the element itself),
  // or a deferred pause losing its race. Follow it. A store left saying
  // "paused" while the song plays on makes onAudioEnded ignore the end of
  // that song, so the queue just stops there.
  const handleAudioPlaying = (audio: HTMLAudioElement): void => {
    if (audio !== getActive() || audio.paused || remotePlayer()) return
    if (useStore.getState().isPlaying) return
    // Our own play() still settling (its pause is queued behind it), a
    // crossfade, or a pause ramp still fading out - all expected.
    if (pendingPlays.has(audio) || cfActive.current || pauseFadeFinalize.current) return
    setIsPlaying(true)
  }

  // Mobile background watchdog — browsers can silently pause an audio
  // element (or never finish a play() call) while the tab is hidden, with
  // no event firing to tell the app. Periodically nudge it back, and
  // recheck immediately when the tab regains focus.
  //
  // A locked screen can also suspend JS badly enough that the native
  // 'ended' event dispatch for a track that finished never actually reaches
  // our handler — audio.paused and audio.ended both end up true with
  // playback just stuck there forever ("next song doesn't play"). Calling
  // .play() on an already-ended element only replays it from 0, so that
  // case needs to go through the real advance-to-next-track logic instead.
  useEffect(() => {
    // The "last advanced" stamp goes stale while paused — a five-minute pause
    // would otherwise read as a five-minute stall the instant playback resumes.
    lastProgressAt.current = Date.now()
    if (isPlaying) {
      // Pressing play after the player gave up is a fresh attempt. With the
      // old budget still spent, the first check stopped it again within
      // seconds - the "it pauses itself" the user just tried to undo.
      recoveryAttempts.current = 0
      unexpectedPauses.current = 0
      consecutiveSkips.current = 0
      // play() can't revive an element that errored; only a reload can. Start
      // it now rather than at the next tick.
      if (getActive()?.error) recoverPlayback('error')
    }

    const check = (): void => {
      if (!isPlaying || remotePlayer()) return
      // Held for a version check: the slot is empty on purpose.
      const st = useStore.getState()
      if (st.versionSwapPending != null && st.versionSwapPending === st.currentTrack?.id) return
      // ALAC is being transcoded to something this player can decode. There is
      // no progress yet, and treating that as a stall skips the song.
      if (alacPreparing.current) return
      // A reload is already queued — let it land before judging anything.
      if (recoveryTimer.current != null) return
      // The audio graph can be suspended by the OS (screen off / Android doze)
      // while the element still reports as playing — that silences output since
      // audio routes through the graph, and the checks below wouldn't catch it.
      // Nudge it back on every tick (complements the graph's own statechange
      // auto-resume, which timer throttling in the background can starve).
      resumeEffectsContext()
      const audio = getActive()
      if (!audio) return
      if (audio.ended) { onAudioEnded(audio); return }
      if (audio.error) { recoverPlayback('error'); return }
      if (audio.paused) {
        playSlot(audio, (e) => {
          runLog('playback', `play() refused on "${useStore.getState().currentTrack?.title}": ${String(e)}`)
          recoverPlayback('play-rejected')
        })
        return
      }
      // Playing on paper, but the clock isn't moving. Very common on mobile:
      // the connection goes away without the element ever firing 'error', so it
      // sits in a rebuffer that will never finish. Nothing else detects this.
      if (!audio.seeking && !cfActive.current
        && Date.now() - lastProgressAt.current > STALL_TIMEOUT_MS) {
        recoverPlayback('stalled')
      }
    }
    const id = setInterval(check, 8000)
    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') { check(); return }
      // Going hidden mid-ramp: RAF is about to freeze and the timer backstop is
      // throttled, so snap the fade to its end state now (full volume on a
      // resume, paused on a pause) rather than leaving it stuck partway.
      pauseFadeFinalize.current?.()
    }
    // Connectivity came back — retry immediately with a clean slate instead of
    // waiting out a backoff that was scheduled against a dead network.
    const onOnline = (): void => {
      const waiting = recoveryTimer.current != null
      clearRecoveryTimer()
      recoveryAttempts.current = 0
      lastProgressAt.current = Date.now()
      if (waiting) recoverPlayback('reconnected')
      else check()
    }
    // So is the server answering again after an outage.
    let service = getStatus().state
    const offStatus = subscribeStatus(() => {
      const now = getStatus().state
      if (now === 'up' && service !== 'up' && service !== 'unknown') onOnline()
      service = now
    })
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('online', onOnline)
    return () => {
      offStatus()
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('online', onOnline)
    }
  }, [isPlaying])

  // Sleep timer, on a clock of its own: timeupdate stops while paused (so a timer that ran out then paused the next
  // Play) and never fires here for 999 FM. While another device plays, deviceSync does this.
  useEffect(() => {
    if (!sleepTimerEnd || remoteOn) return
    const id = setInterval(() => {
      const s = useStore.getState()
      if (!s.sleepTimerEnd || Date.now() < s.sleepTimerEnd) return
      s.setSleepTimer(null)
      if (s.radioFmActive) s.setRadioFmActive(false)
      if (s.isPlaying) s.setIsPlaying(false)
    }, 1000)
    return () => clearInterval(id)
  }, [sleepTimerEnd, remoteOn])

  // "Stop after this song" on 999 FM: off once the station moves on to the next one.
  const fmSong = radioFmActive ? radioFmNowPlaying?.title ?? null : null
  const fmSongWas = useRef(fmSong)
  useEffect(() => {
    const before = fmSongWas.current
    fmSongWas.current = fmSong
    const s = useStore.getState()
    if (!s.sleepAfterSong || !before || !fmSong || before === fmSong) return
    s.setSleepAfterSong(false)
    s.setRadioFmActive(false)
  }, [fmSong])

  // Volume — only change if not mid-crossfade or mid-pause-fade (the resume
  // ramp reads volumeRef per-frame, so slider moves still apply through it)
  useEffect(() => {
    const audio = getActive()
    if (!audio) return
    if (!cfActive.current && pauseFadeRaf.current == null) audio.volume = volume
  }, [volume])

  // Playback rate — apply to both audio slots (speed and the pitch-shift
  // option both funnel through applyRate)
  useEffect(() => {
    for (const ref of [slotA, slotB]) {
      if (ref.current) applyRate(ref.current)
    }
  }, [playbackSpeed, pitchShift])

  // ── Skip silence ───────────────────────────────────────────────────────────
  // Polls the effects chain's analyser; once silence is confirmed, playback
  // leaps forward in JUMP_S-second hops until sound is found, then steps back
  // one hop and plays the remainder normally — long gaps vanish near-instantly
  // (a 30s gap costs ~2s of hops + at most one hop of real-time run-in) and
  // the sound's onset is never clipped by an overshooting hop.
  const silentTicks = useRef(0)
  // Position before the first hop of the current silence run; null = not
  // hopping. Doubles as the back-stop so a step-back can't rewind past the
  // silence we already confirmed.
  const silenceJumpStart = useRef<number | null>(null)
  // Wall-clock timestamp until which detection sleeps after a step-back, so
  // the deliberately replayed (≤ one hop) tail of silence can't re-trigger.
  const skipCooldownUntil = useRef(0)
  useEffect(() => {
    silentTicks.current = 0
    silenceJumpStart.current = null
    skipCooldownUntil.current = 0
  }, [currentTrack?.id])

  // A-B loop points are positions within one track — meaningless (and
  // possibly out of range) once the track changes, so clear them whenever it
  // does. Deliberately not keyed on abLoopStart/End too, or this would fight
  // the very set/clear it's meant to react to.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { clearAbLoop() }, [currentTrack?.id])
  useEffect(() => {
    if (!skipSilence) return
    const JUMP_S = 1.5
    const reset = (): void => { silentTicks.current = 0; silenceJumpStart.current = null }
    const id = setInterval(() => {
      const audio = getActive()
      // Only ever touch normal, active playback — never mid-crossfade (the
      // fade-out deliberately approaches silence) and never while paused.
      if (!audio || audio.paused || !useStore.getState().isPlaying || cfActive.current) { reset(); return }
      // A dead stream can continue reporting its previous readyState while a
      // bounded recovery is waiting. Do not mistake its silent analyser output
      // for intentional silence and overwrite the user's recovery position.
      if (audio.error || recoveryTimer.current != null) { reset(); return }
      // Wait out an in-flight seek or rebuffer: a stalled element outputs
      // silence, which would otherwise read as more silence to hop over.
      if (audio.seeking || audio.readyState < 2) return
      if (performance.now() < skipCooldownUntil.current) return
      // The analyser reads the element-volume-scaled mix, so silence under
      // mute is indistinguishable from real silence — bail instead of
      // fast-forwarding a muted song into oblivion.
      const vol = volumeRef.current
      if (vol <= 0.01) { reset(); return }
      // Leave the track's run-out alone: the ended/crossfade boundary logic
      // must play out normally, and no hop may land inside that window.
      const s = useStore.getState()
      const endGuard = Math.max(2, s.crossfadeEnabled ? s.crossfadeDuration + 0.5 : 0)
      const dur = isFinite(audio.duration) ? audio.duration : 0
      if (dur > 0 && dur - audio.currentTime < endGuard) { reset(); return }
      // Scale the threshold by volume to undo the element-volume scaling.
      if (getCurrentPeak() < 0.005 * vol) {
        // ~300ms of confirmed silence before engaging, so inter-word gaps
        // and drum rests don't trigger it.
        silentTicks.current++
        if (silentTicks.current >= 3) {
          if (silenceJumpStart.current == null) silenceJumpStart.current = audio.currentTime
          const cap = dur > 0 ? dur - endGuard : audio.currentTime + JUMP_S
          const nextPosition = Math.min(audio.currentTime + JUMP_S, cap)
          recoveryResumeAt.current = nextPosition
          try { audio.currentTime = nextPosition } catch { reset(); return }
        }
      } else {
        if (silenceJumpStart.current != null) {
          // Sound found mid-hop — the onset lies somewhere inside the hop we
          // just crossed. Step back one hop (never before the run's start,
          // which also no-ops after a user seek reshuffled positions) so the
          // onset plays from the top.
          const back = audio.currentTime - JUMP_S
          if (back > silenceJumpStart.current) {
            recoveryResumeAt.current = back
            try {
              audio.currentTime = back
              const rate = Math.max(0.25, s.playbackSpeed)
              skipCooldownUntil.current = performance.now() + (JUMP_S / rate) * 1000 + 500
            } catch { reset(); return }
          }
        }
        reset()
      }
    }, 100)
    return () => { clearInterval(id); reset() }
  }, [skipSilence])

  // Disabling this only makes sense on desktop (Electron) — it exists to stop
  // Windows from popping up its System Media Transport Controls overlay on
  // media-key presses. Mobile relies on Media Session staying alive to keep
  // the background/lock-screen session from being torn down, so the toggle
  // is a no-op there (and hidden in Settings).
  const mediaSessionActive = mediaOverlayEnabled || !(window as any).electron

  // Media Session API — lock screen / notification metadata
  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    if (!mediaSessionActive) { navigator.mediaSession.metadata = null; return }
    const title  = radioFmActive ? (radioFmNowPlaying?.title  ?? '') : (currentTrack?.title  ?? '')
    const artist = radioFmActive ? (radioFmNowPlaying?.artist ?? '') : (currentTrack?.artist ?? '')
    const rawArt = radioFmActive
      ? radioFmMatchedSong?.imageUrl
      : (currentTrackFull?.albumArt ?? currentTrack?.imageUrl)
    // Only pass HTTP URLs to MediaMetadata — data URIs crash Windows media transport
    // The browser fetches artwork itself, so a raw /files/download/ cover would
    // pull the whole original (often several MB) - cap it like every other cover.
    // A downloaded song's cover is a local file, so it shows the API's instead.
    const artSrc = fullCoverUrl([rawArt, radioFmActive ? null : currentTrack?.imageUrl].find((u) => u?.startsWith('http')))
    navigator.mediaSession.metadata = new MediaMetadata({
      title,
      artist,
      album: '',
      artwork: artSrc ? [{ src: artSrc }] : [],
    })
  }, [
    currentTrack?.id,
    currentTrack?.title,
    currentTrack?.artist,
    currentTrack?.imageUrl,
    currentTrackFull?.albumArt,
    radioFmActive,
    radioFmNowPlaying?.title,
    radioFmNowPlaying?.artist,
    radioFmMatchedSong?.imageUrl,
    mediaSessionActive,
  ])

  // Media Session playback state — mobile browsers (Android Chrome in
  // particular) use this to decide whether the background media session is
  // still "active" and worth keeping alive. Never setting it meant the OS
  // could treat a locked-screen session as stale and tear it down mid-track,
  // which silently stopped playback with no 'ended' event ever firing — so
  // the queue never advanced to the next song.
  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    if (!mediaSessionActive) return
    navigator.mediaSession.playbackState = isPlaying || radioFmActive ? 'playing' : 'paused'
  }, [isPlaying, radioFmActive, mediaSessionActive])

  // Media Session action handlers — play/pause/skip
  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    if (!mediaSessionActive) return
    // The keys work 999 FM while it's on: Pause turns it off, and Play brings
    // back whichever of the two was paused. (Play used to start the song over it.)
    let fmPaused = false
    const stopWatching = useStore.subscribe((s) => { if (s.isPlaying) fmPaused = false })
    navigator.mediaSession.setActionHandler('play', () => {
      const { radioFmActive: fm } = useStore.getState()
      if (fm) return
      if (fmPaused) { fmPaused = false; toggleRadioFm(); return }
      setIsPlaying(true)
    })
    navigator.mediaSession.setActionHandler('pause', () => {
      fmPaused = useStore.getState().radioFmActive
      if (fmPaused) toggleRadioFm()
      else setIsPlaying(false)
    })
    navigator.mediaSession.setActionHandler('nexttrack',     () => runPlayerCommand('next'))
    navigator.mediaSession.setActionHandler('previoustrack', () => runPlayerCommand('previous'))
    return () => {
      stopWatching()
      navigator.mediaSession.setActionHandler('play',          null)
      navigator.mediaSession.setActionHandler('pause',         null)
      navigator.mediaSession.setActionHandler('nexttrack',     null)
      navigator.mediaSession.setActionHandler('previoustrack', null)
    }
  }, [setIsPlaying, mediaSessionActive])

  // Media Session position state — for lock screen seek bar. Lives in its own
  // component (rendered below) so the ~4x/sec currentTime updates re-render
  // only it, not the whole player.

  // Audio output device
  useEffect(() => {
    // Attached elements emit through the effects AudioContext, so the device
    // choice must land there too (element sinkIds no longer carry the sound).
    setEffectsOutputDevice(audioOutput)
    const apply = async (): Promise<void> => {
      for (const audio of [slotA.current, slotB.current]) {
        if (!audio) continue
        try {
          // setSinkId is a Web Audio API — available in Electron's Chromium
          await (audio as HTMLAudioElement & { setSinkId(id: string): Promise<void> }).setSinkId(audioOutput || '')
        } catch (e) {
          console.warn('setSinkId failed:', e)
        }
      }
    }
    apply()
  }, [audioOutput])

  // Headphones or Bluetooth disconnecting mid-song: pause, and play again once
  // that device is the output again (lib/outputDisconnect).
  useEffect(() => {
    const media = navigator.mediaDevices
    if (!media?.enumerateDevices) return
    let watch = EMPTY_OUTPUT_WATCH
    let seq = 0
    const check = async (): Promise<void> => {
      const mine = ++seq
      let devices: MediaDeviceInfo[]
      try { devices = await media.enumerateDevices() } catch { return }
      if (mine !== seq) return
      const s = useStore.getState()
      // Another device's sound has nothing to do with this one's outputs.
      if (remotePlayer()) { watch = EMPTY_OUTPUT_WATCH; return }
      const step = nextOutputWatch(watch, devices.filter((d) => d.kind === 'audiooutput'), s.audioOutput, s.isPlaying)
      watch = step.watch
      if (!s.pauseOnDisconnect) {
        watch = { ...watch, lost: null, lostLabel: '' }
        return
      }
      if (step.action === 'pause') {
        s.setIsPlaying(false)
        showPlaybackNotice(`Paused: ${watch.lostLabel || 'audio device'} disconnected`)
      } else if (step.action === 'resume') {
        s.setIsPlaying(true)
      }
    }
    void check()
    media.addEventListener('devicechange', check)
    // A new pick, or the user starting a song again, ends the wait.
    const unsubscribe = useStore.subscribe((state, prev) => {
      if (state.audioOutput !== prev.audioOutput) {
        watch = { ...watch, lost: null, lostLabel: '' }
        void check()
      } else if (watch.lost && state.isPlaying && !prev.isPlaying) {
        watch = { ...watch, lost: null, lostLabel: '' }
      }
    })
    return () => {
      seq++
      media.removeEventListener('devicechange', check)
      unsubscribe()
    }
  }, [])

  // Credits a play once the track has actually been listened to, rather than
  // the moment it starts — skipping through a queue or letting a crossfade
  // preload the next song shouldn't count. Whichever comes first: a fixed
  // number of seconds in, or halfway through anything shorter than that.
  const creditedTrackId = useRef<string | null>(null)
  const creditPlayIfListened = (position: number, dur: number): void => {
    const track = useStore.getState().currentTrack
    if (!track || dur <= 0) return
    // Back at the start of a track that already counted — repeat-one came
    // around, or the user seeked back — so let it count again as a new play.
    if (creditedTrackId.current === track.id && position < 1) creditedTrackId.current = null
    if (creditedTrackId.current === track.id) return
    if (position < Math.min(PLAYCOUNT_THRESHOLD_SECONDS, dur / 2)) return
    const songId = trackIdToSongId(track.id)
    creditedTrackId.current = track.id
    if (songId != null) {
      useStore.getState().bumpSongPlaycount(songId)
      // Same moment, but kept separate: bumpSongPlaycount only receives the id,
      // and Home needs the whole Track to render (and replay) a row offline.
      rememberRecentTrack(track)
      return
    }
    // A file has no song id of its own, but a session edit stands for its
    // session song, so playing it from Files, Community works or a playlist
    // counts for that song. Local files and other archive files don't count.
    const ref = apiFileIdToRef(track.id)
    if (!ref) return
    void sessionEditSongForFile(ref.path, ref.channel ?? '').then((sessionId) => {
      if (sessionId == null) return
      useStore.getState().bumpSongPlaycount(sessionId)
      rememberRecentTrack(track)
    }, () => {})
  }

  const handleTimeUpdate = (e: React.SyntheticEvent<HTMLAudioElement>): void => {
    const audio = e.currentTarget
    if (audio !== getActive() || remotePlayer()) return  // ignore pre-loading slot's events
    // The media load algorithm resets currentTime to zero and emits timeupdate
    // before loadedmetadata. That is transport noise, not a user seek or real
    // playback progress, so keep both the UI and recovery intent unchanged.
    if (recoveryLoading.current?.audio === audio || resumeTrackId.current === useStore.getState().currentTrack?.id) return

    // Liveness signal for the stall detector. Compared for *any* change, not
    // just forward motion, so a seek backwards doesn't look like a frozen
    // clock. Sustained healthy playback also clears the recovery counters —
    // after a settle window, so a stream that plays half a second and dies on
    // every reload still runs out of attempts instead of retrying forever.
    if (audio.currentTime !== lastProgressTime.current) {
      lastProgressTime.current = audio.currentTime
      recoveryResumeAt.current = audio.currentTime
      lastProgressAt.current = Date.now()
      if (Date.now() - lastRecoveryAt.current > RECOVERY_SETTLE_MS) {
        recoveryAttempts.current = 0
        unexpectedPauses.current = 0
        consecutiveSkips.current = 0
      }
    }

    setCurrentTime(audio.currentTime)
    // audio.duration reads as Infinity for streamed audio until the server's
    // sent enough to know the real length (no Content-Length / chunked
    // response) — dividing by that kept progress pinned at 0 the whole song,
    // so fall back to the track's own known duration when audio.duration
    // isn't a finite number yet.
    const dur = isFinite(audio.duration) ? audio.duration : (currentTrack?.duration || 0)
    if (dur > 0) setProgress(audio.currentTime / dur)

    if (!audio.paused) creditPlayIfListened(audio.currentTime, dur)

    // A-B loop: keep playback pinned inside the marked region. Checked before
    // (and — via the guard below — instead of) the crossfade logic, so a
    // looped section can never bleed into the next track.
    const abLooping = abLoopStart != null && abLoopEnd != null
    if (abLooping && audio.currentTime >= abLoopEnd!) {
      recoveryResumeAt.current = abLoopStart!
      try {
        audio.currentTime = abLoopStart!
        setCurrentTime(abLoopStart!)
        if (dur > 0) setProgress(abLoopStart! / dur)
      } catch { /* recovery will restore the requested loop position */ }
      return
    }

    // Start crossfade when approaching end. A queued timeupdate event can
    // still fire right after the user pauses (it was already in flight),
    // so without this guard a crossfade — and the next song's playback —
    // could kick off even though playback was just paused.
    if (!abLooping && crossfadeEnabled && crossfadeDuration > 0 && !cfActive.current && useStore.getState().isPlaying && dur > 0 && !useStore.getState().sleepAfterSong) {
      const remaining = dur - audio.currentTime

      if (remaining > 0 && remaining <= crossfadeDuration) {
        // In radio mode use radioNext; otherwise compute from queue. Compute
        // the index ONCE and reuse it for both the track data (what actually
        // gets loaded into the next audio slot) and nextIdx (what queueIndex
        // becomes once the crossfade completes). With shuffle on, calling
        // computeNextIdx() twice re-rolls a new random pick each time, so the
        // audio that plays and the metadata/queue position that gets set
        // could end up referring to two different tracks.
        const isRadio = useStore.getState().radioMode
        const nextIdx = isRadio ? -1 : computeNextIdx()
        // Radio's nextTrack() replays forward through history first when the
        // user has stepped back, so crossfade into that same track.
        const radioStore = useStore.getState()
        const nextTrackData = isRadio
          ? (radioStore.queueIndex < radioStore.queue.length - 1
              ? radioStore.queue[radioStore.queueIndex + 1]
              : radioStore.radioNext)
          : (nextIdx >= 0 && nextIdx < queue.length) ? queue[nextIdx] : null
        const na = getNext()

        // A donor file that hasn't finished downloading can't be faded into;
        // skipping the crossfade falls back to a normal advance at track end.
        const nextReady = !isDonorStreamUrl(nextTrackData?.streamUrl) || !!cachedDonorUrl(nextTrackData.streamUrl)
        if (na && nextTrackData && nextReady) {
          const url = resolvePlaybackUrl(nextTrackData)
          // Never manufacture silence while a remote target is still cold.
          // Keep the outgoing song at full volume and retry on the next native
          // timeupdate; if readiness never arrives, normal ended handling owns
          // the handoff and recovery path.
          if (!sameMediaSrc(na.src, url)) { na.src = url; na.load(); return }
          if (na.ended) {
            try { na.currentTime = 0 } catch { /* wait for a seekable frame */ }
            return
          }
          if (na.error || na.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return

          // Entering a healthy crossfade supersedes any delayed reload of the
          // outgoing slot. Invalidate both its timer and metadata callback.
          recoveryGeneration.current++
          recoveryLoading.current = null
          clearRecoveryTimer()
          cfActive.current = true
          cfIsRadio.current = isRadio
          cfSourceIdx.current = useStore.getState().queueIndex
          cfSourceUrl.current = currentTrack ? resolvePlaybackUrl(currentTrack) : null
          cfTargetIdx.current = nextIdx
          cfTargetUrl.current = url
          const attempt = ++cfAttempt.current
          na.volume = 0
          applyRate(na)
          na.play().catch((error) => {
            console.error(error)
            if (cfAttempt.current === attempt && cfActive.current && getNext() === na) cancelCF()
          })

          // Fade OUT active audio
          const startTime = performance.now()
          const fadeDur   = remaining * 1000

          const tickOut = (): void => {
            const a = getActive()
            if (!a) return
            const t = Math.min((performance.now() - startTime) / fadeDur, 1)
            a.volume = volumeRef.current * (1 - t)
            if (t < 1) cfOutRaf.current = requestAnimationFrame(tickOut)
            else { a.volume = 0; cfOutRaf.current = null }
          }
          cfOutRaf.current = requestAnimationFrame(tickOut)

          // Fade IN next audio
          const tickIn = (): void => {
            const n = getNext()
            if (!n) return
            const t = Math.min((performance.now() - startTime) / fadeDur, 1)
            n.volume = volumeRef.current * t
            if (t < 1) cfInRaf.current = requestAnimationFrame(tickIn)
            else { n.volume = volumeRef.current; cfInRaf.current = null }
          }
          cfInRaf.current = requestAnimationFrame(tickIn)
        }
      }
    }
  }


  // Split out from the React event handler so the background watchdog below
  // can invoke the exact same advance-to-next-track logic directly on the
  // audio element, for when the real 'ended' event never reaches JS at all.
  const advanceAfterEnd = (audio: HTMLAudioElement): void => {
    // Read playback state fresh from the store: the background watchdog calls
    // this from an effect keyed only on isPlaying, so the closure's
    // repeat/queue/currentTrack can be stale (e.g. repeat toggled mid-song)
    // by the time a missed locked-screen 'ended' is handled here.
    const { repeat, queue, queueIndex, currentTrack } = useStore.getState()
    if (audio !== getActive()) {
      // Pre-loading slot ended (very short next track, or error)
      if (cfActive.current) cancelCF()
      return
    }

    if (cfActive.current) {
      // Crossfade complete — next audio is already playing at full volume
      if (cfOutRaf.current != null) { cancelAnimationFrame(cfOutRaf.current); cfOutRaf.current = null }
      if (cfInRaf.current  != null) { cancelAnimationFrame(cfInRaf.current);  cfInRaf.current  = null }
      cfActive.current = false
      // A loop comes round already seconds in, past the check for a restart in creditPlayIfListened.
      creditedTrackId.current = null

      const targetIdx = cfTargetIdx.current
      const targetUrl = cfTargetUrl.current
      const wasRadio  = cfIsRadio.current
      cfSourceIdx.current = -1
      cfSourceUrl.current = null
      cfTargetIdx.current = -1
      cfTargetUrl.current = null
      cfIsRadio.current   = false

      // Ensure incoming track is at full volume
      const na = getNext()
      if (na) na.volume = volumeRef.current

      // Swap which slot is "active"
      activeSlot.current = activeSlot.current === 'A' ? 'B' : 'A'
      recoveryResumeAt.current = na?.currentTime ?? 0

      // Tell the load effect exactly which already-playing URL it may skip.
      skipNextLoadUrl.current = targetUrl

      // Preserve a pause that raced in right at the crossfade boundary —
      // don't let the queue-advance forcibly resume playback. Since the
      // active slot just swapped, the [isPlaying] effect won't re-fire if
      // the value doesn't change (false -> false), so pause explicitly here.
      const wasPlaying = useStore.getState().isPlaying
      if (!wasPlaying) na?.pause()

      if (wasRadio) {
        // Radio: delegate to nextTrack() which handles queue history + prefetch
        nextTrack()
        if (!wasPlaying) useStore.setState({ isPlaying: false })
      } else if (targetIdx >= 0 && targetIdx < queue.length) {
        // Normal queue: advance store to the crossfaded-into track
        const track = queue[targetIdx]
        const isSameTrack = targetIdx === queueIndex
        useStore.setState({
          queueIndex: targetIdx,
          currentTrack: track,
          currentTrackFull: isSameTrack ? useStore.getState().currentTrackFull : null,
          isPlaying: wasPlaying,
          currentTime: na?.currentTime ?? 0,
          progress: na && Number.isFinite(na.duration) && na.duration > 0 ? na.currentTime / na.duration : 0,
        })
        // This setState bypasses nextTrack(), which is what normally tops up a
        // lazily-loaded queue and applies the preferred-version swap — without
        // these, crossfaded advances never fetch the next page and playback
        // stops dead at the end of the initially loaded songs.
        useStore.getState()._loadMore()
        useStore.getState()._maybeSwapToPreferredVersion(track)
      }
      return
    }

    // Normal (no crossfade) track end.
    // Guard against a paused crossfade boundary race: if the user pauses mid-
    // crossfade, the [isPlaying] effect runs cancelCF() which clears cfActive
    // BEFORE the outgoing element's already-queued `ended` event is handled.
    // That `ended` then lands here instead of the crossfade branch above — and
    // a paused player must never auto-advance into playback.
    if (!useStore.getState().isPlaying) return

    if (repeat === 'one') {
      const a = getActive()
      recoveryResumeAt.current = 0
      if (a) { try { a.currentTime = 0 } catch {}; a.volume = volumeRef.current; playSlot(a) }
      notePlayerSeek()
      return
    }
    const prevId = currentTrack?.id
    const next = nextTrack()
    if (!next) {
      setIsPlaying(false)
      return
    }
    if (next.id === prevId) {
      // Same track (single song in queue with repeat-all, or only one option)
      const a = getActive()
      recoveryResumeAt.current = 0
      if (a) { try { a.currentTime = 0 } catch {}; a.volume = volumeRef.current; playSlot(a) }
      notePlayerSeek()
    }
  }
  const onAudioEnded = (audio: HTMLAudioElement): void => {
    // Asked to stop after this song. Like the timer running out, it counts as the listener's own pause.
    const s = useStore.getState()
    if (s.sleepAfterSong && s.isPlaying && !cfActive.current && audio === getActive()) {
      s.setSleepAfterSong(false)
      s.setIsPlaying(false)
      return
    }
    automatically('ended', () => advanceAfterEnd(audio))
  }
  const handleEnded = (e: React.SyntheticEvent<HTMLAudioElement>): void => onAudioEnded(e.currentTarget)

  const restartCurrentTrack = (shouldPlay = isPlaying): void => {
    if (remotePlayer()) { seekAudio(0); return }
    const audio = getActive()
    cancelCF()
    recoveryResumeAt.current = 0
    if (audio) {
      try { audio.currentTime = 0 } catch { /* recovery will restart at zero */ }
      audio.volume = volumeRef.current
      if (shouldPlay) playSlot(audio)
    }
    setCurrentTime(0)
    setProgress(0)
    notePlayerSeek()
  }

  // The song that is on was picked again (playTrack counts it in `replays`). A
  // second click of a double-click lands within a moment of the start: that one
  // changes nothing. Another device hears of it from the store (deviceSync).
  const playAgainRef = useRef<() => void>(() => {})
  playAgainRef.current = () => {
    if (!remotePlayer() && loadedTrackId.current === useStore.getState().currentTrack?.id && (getActive()?.currentTime ?? 0) > 1.5) restartCurrentTrack(true)
  }
  useEffect(() => useStore.subscribe((s, prev) => { if (s.replays !== prev.replays) playAgainRef.current() }), [])

  const handlePrev = (): void => {
    const remote = remotePlayer()
    if (remote) { remote.skip('previous'); return }
    const audio = getActive()
    // Restart if more than 3s in, otherwise go back a song, looped or not.
    // Restarting lands back under 3s, so a second press (or one just after a
    // loop comes round) is what reaches the song before.
    if (audio && getAudioCurrentTime() > 3) {
      restartCurrentTrack()
      return
    }
    // At the top of the queue prevTrack() only moves when repeat-all wrapped
    // round (back to the last song of the previous pass). Otherwise restart in
    // place and preserve pause state.
    if (queueIndex <= 0) {
      cancelCF()
      if (!prevTrack()) restartCurrentTrack()
      return
    }
    // The loop belonged to the song being left, as in handleNext.
    if (repeat === 'one' && !radioMode) setRepeat('all')
    cancelCF()
    const previousId = currentTrack?.id
    const previous = prevTrack()
    // At the start of the queue (or beside a duplicate entry) the queue can
    // move without changing the track id. The id-keyed load effect will not
    // run in that case, so restart the physical audio element explicitly.
    if (!previous || previous.id === previousId) restartCurrentTrack(useStore.getState().isPlaying)
  }

  const handleNext = (): void => {
    const remote = remotePlayer()
    if (remote) { remote.skip('next'); return }
    cancelCF()
    // Skipping off a looped song moves on to the next one, like Spotify: the
    // loop belonged to that song, so repeat-one drops to repeat-all (nextTrack
    // would otherwise pick the same index again). Radio owns its own
    // generated-next-track flow, even if repeat-one was persisted from a
    // normal queue session.
    if (repeat === 'one' && !radioMode) setRepeat('all')
    const previousId = currentTrack?.id
    const next = nextTrack()
    // Nothing left to skip to (radio returns null too, but only while its
    // next song is still loading - it plays that once it lands).
    if (!next && !useStore.getState().radioMode) showQueueEndedToast()
    // A single-item repeat-all queue (or a duplicate id) also bypasses the
    // id-keyed load effect and therefore needs an explicit physical restart.
    if (next?.id === previousId) restartCurrentTrack(useStore.getState().isPlaying)
  }

  // Tray — mirror playback state so the tray menu shows now-playing info and
  // the right Play/Pause + Like labels. `hasTrack` gates the tray controls,
  // matching the disabled state of the on-screen buttons during FM radio.
  useEffect(() => {
    const el = (window as any).electron
    if (!el?.setTrayPlayback) return
    const title  = radioFmActive ? (radioFmNowPlaying?.title  ?? '') : (currentTrack?.title  ?? '')
    const artist = radioFmActive ? (radioFmNowPlaying?.artist ?? '') : (currentTrack?.artist ?? '')
    el.setTrayPlayback({
      hasTrack: !!currentTrack && !radioFmActive,
      isPlaying,
      title,
      artist,
      liked: !!currentTrack && likedTrackIds.includes(currentTrack.id),
    })
  }, [
    isPlaying,
    currentTrack?.id,
    currentTrack?.title,
    currentTrack?.artist,
    radioFmActive,
    radioFmNowPlaying?.title,
    radioFmNowPlaying?.artist,
    likedTrackIds,
  ])

  // Remote media commands — the tray menu and the mini-player pop-out both
  // route through the same handlers as the on-screen controls (handleNext/
  // handlePrev carry the repeat-one and radio-mode special cases). Handlers
  // are recreated every render, so a ref keeps the subscriptions themselves
  // stable while always dispatching to fresh closures.
  const remoteCommandsRef = useRef<Record<string, (arg?: unknown) => void>>({})
  remoteCommandsRef.current = {
    'play-pause':  () => { if (currentTrack && !radioFmActive) setIsPlaying(!isPlaying) },
    'next':        () => { if (currentTrack && !radioFmActive) handleNext() },
    'previous':    () => { if (currentTrack && !radioFmActive) handlePrev() },
    'toggle-like': () => { if (currentTrack && !radioFmActive) toggleLike(currentTrack.id) },
    'quick-open':  () => useQuickOpen.getState().show(),
    'toggle-shuffle': () => { if (!radioFmActive) toggleShuffle() },
    'toggle-repeat':  () => { if (!radioFmActive) toggleRepeat() },
    'seek': (arg) => { if (typeof arg === 'number' && currentTrack && !radioFmActive) seekAudio(arg) },
    'jump': (arg) => {
      if (typeof arg !== 'number' || radioFmActive) return
      const { queue: q } = useStore.getState()
      if (q[arg]) useStore.getState().jumpToTrack(q[arg], arg)
    },
    'remove-queue': (arg) => { if (typeof arg === 'number') useStore.getState().removeFromQueue(arg) },
    'clear-queue': clearQueueWithUndo,
    // A song's Play, Play next and Add to queue in a pop-out window.
    'play-track': (arg) => {
      const a = arg as { track?: Track; context?: Track[]; filter?: QueueFilter | null; source?: 'tracker' | 'playlist' | null; opts?: PlayTrackOpts } | undefined
      if (a?.track?.id) useStore.getState().playTrack(a.track, a.context, a.filter, a.source, a.opts)
    },
    'queue-track': (arg) => {
      const a = arg as { track?: Track; next?: boolean } | undefined
      if (!a?.track?.id) return
      if (a.next) useStore.getState().playNext(a.track)
      else useStore.getState().addToQueue(a.track)
    },
    // "Start a mix" in a pop-out's song menu.
    'start-mix': (arg) => {
      const track = arg as Track | undefined
      if (track?.id) void import('../lib/mixes').then((m) => m.startMix(track))
    },
    // Song info's "Show in Files" from its pop-out window.
    'open-in-files': (arg) => {
      const at = arg as { folder?: unknown; channel?: unknown } | undefined
      if (typeof at?.folder === 'string') openInFiles({ folder: at.folder, channel: typeof at.channel === 'string' ? at.channel : null })
    },
    // Song info's beat / loop / kit links from its pop-out window.
    'tracker-search': (arg) => { if (typeof arg === 'string') openTrackerSearch(arg) },
    // "Song page" from a pop-out (Song info, the mini player's song menu).
    'open-song-page': (arg) => { if (typeof arg === 'number' && arg > 0) useStore.getState().openSongPage(arg) },
    // A submitter's name in the popped-out admin console.
    'open-user-page': (arg) => { if (typeof arg === 'number' && arg > 0) useStore.getState().openPublicProfile(arg) },
    // "Log in" from a pop-out (Settings): the dialog is in this window.
    'log-in': () => useStore.getState().setShowUserAuth(true),
    // Credit links (a producer's page) from a pop-out window.
    'open-person': (arg) => { if (typeof arg === 'string') openPerson(arg) },
  }
  useEffect(() => {
    const el = (window as any).electron
    if (!el?.onTrayCommand) return
    return el.onTrayCommand((cmd: string) => remoteCommandsRef.current[cmd]?.())
  }, [])
  // Same dispatch table, fed by pop-out windows over the window-sync channel.
  useEffect(() => registerPlayerCommandHandler((cmd, arg) => remoteCommandsRef.current[cmd]?.(arg)), [])

  // ── Keyboard shortcuts ─────────────────────────────────────────────────────
  // What each hotkey action *does*. Keyed by the ids in lib/hotkeys.ts (which
  // owns the id → key-combo mapping). Recreated every render so the closures
  // see fresh state, like remoteCommandsRef above; a stable listener reads the
  // ref. Store reads/writes go through getState() so they never need the pick.
  const clampSpeed = (v: number): number => Math.min(2, Math.max(0.5, Math.round(v * 100) / 100))
  const seekToPercent = (pct: number): void => {
    if (!currentTrack || radioFmActive) return
    const dur = getAudioDuration() || currentTrack.duration || 0
    if (dur > 0) seekAudio(dur * pct)
  }
  const hotkeyActionsRef = useRef<Record<string, () => void>>({})
  // Last action the in-app keydown listener ran, so the OS-global listener can
  // tell "the user pressed a combo bound in both columns while focused" (skip,
  // already handled) from "a global-only binding fired" (run it).
  const lastInAppFire = useRef<{ id: string; at: number } | null>(null)
  hotkeyActionsRef.current = {
    'play-pause': () => { if (currentTrack && !radioFmActive) setIsPlaying(!isPlaying) },
    'play':       () => { if (currentTrack && !radioFmActive) setIsPlaying(true) },
    'pause':      () => { if (currentTrack && !radioFmActive) setIsPlaying(false) },
    'next':       () => { if (currentTrack && !radioFmActive) handleNext() },
    'previous':   () => { if (currentTrack && !radioFmActive) handlePrev() },
    'seek-forward': () => {
      if (!currentTrack || radioFmActive) return
      const step = useStore.getState().hotkeySeekSeconds
      const dur = getAudioDuration() || currentTrack.duration || 0
      const target = getAudioCurrentTime() + step
      seekAudio(dur > 0 ? Math.min(target, dur) : target)
    },
    'seek-backward': () => {
      if (!currentTrack || radioFmActive) return
      const step = useStore.getState().hotkeySeekSeconds
      seekAudio(Math.max(0, getAudioCurrentTime() - step))
    },
    'volume-up':   () => { const v = useStore.getState().volume; setVolume(Math.min(1, Math.round((v + 0.05) * 100) / 100)) },
    'volume-down': () => { const v = useStore.getState().volume; setVolume(Math.max(0, Math.round((v - 0.05) * 100) / 100)) },
    'mute':        () => toggleMute(),
    'shuffle':     () => { if (!radioFmActive) toggleShuffle() },
    'loop':        () => { if (!radioFmActive) toggleRepeat() },
    'clear-queue': clearQueueWithUndo,
    'like':        () => { if (currentTrack && !radioFmActive) toggleLike(currentTrack.id) },
    'toggle-lyrics': () => { const s = useStore.getState(); s.setLyricsOverride(!s.lyricsOverride) },
    'song-info':   () => { if (currentTrack || radioFmActive) openSongInfo() },
    'edit-song': () => {
      if (radioFmActive) return
      if (currentSongId != null) { useStore.getState().openSongEditor(currentSongId); return }
      // Local file — open the local-metadata editor instead of the API editor.
      if (currentTrack?.id.startsWith('local-')) {
        const lt = useStore.getState().libraryTracks.find((t) => t.id === currentTrack.id)
        if (lt) useStore.getState().openLocalEditor(lt)
      }
    },
    'speed-up':    () => setPlaybackSpeed(clampSpeed(playbackSpeed + 0.25)),
    'speed-down':  () => setPlaybackSpeed(clampSpeed(playbackSpeed - 0.25)),
    'equalizer':   () => useStore.getState().toggleEqPanel(),
    'ab-loop':     () => { if (currentTrack && !radioFmActive) setAbLoopPoint() },
    'crossfade':   () => { const s = useStore.getState(); s.setCrossfade(!s.crossfadeEnabled, s.crossfadeDuration) },
    'smooth-playback': () => { const s = useStore.getState(); s.setPauseFade(!s.pauseFadeEnabled) },
    'prefer-og':   () => { const s = useStore.getState(); s.setPreferOgVersion(!s.preferOgVersion) },
    'sleep-timer': () => {
      const s = useStore.getState()
      const off = !!s.sleepTimerEnd || s.sleepAfterSong
      s.setSleepTimer(off ? null : Date.now() + 30 * 60 * 1000)
      showAppToast(off ? 'Sleep timer off' : 'Playback stops in 30 minutes', { tone: 'info' })
    },
    'stop-after-song': () => {
      const s = useStore.getState()
      s.setSleepAfterSong(!s.sleepAfterSong)
      showAppToast(s.sleepAfterSong ? 'Playback carries on after this song' : 'Playback stops after this song', { tone: 'info' })
    },
    'seek-0':  () => seekToPercent(0),
    'seek-10': () => seekToPercent(0.1),
    'seek-20': () => seekToPercent(0.2),
    'seek-30': () => seekToPercent(0.3),
    'seek-40': () => seekToPercent(0.4),
    'seek-50': () => seekToPercent(0.5),
    'seek-60': () => seekToPercent(0.6),
    'seek-70': () => seekToPercent(0.7),
    'seek-80': () => seekToPercent(0.8),
    'seek-90': () => seekToPercent(0.9),
    'nav-back':       pressBack,
    'nav-forward':    () => useStore.getState().navigateHistory('forward'),
    'view-tracker':   () => setActiveView('api-tracker'),
    'view-playlists': () => setActiveView('playlists'),
    'view-library':   () => setActiveView('library'),
    'view-wrld':      expandToWrld,
    'view-admin':     () => {
      // Admin tools live in the editor profile page's Admin tab now.
      if (showStaffProfile(account) && isTrusted(account)) useStore.getState().openProfile()
    },
    'open-settings':    () => useStore.getState().setShowSettings(true),
    'open-diagnostics': () => useStore.getState().setShowDiagnostics(true),
    'toggle-queue':     () => { const s = useStore.getState(); s.setShowQueue(!s.showQueue) },
    'open-terminal':    () => { const s = useStore.getState(); if (s.activeView === 'terminal') s.goBack(); else s.setActiveView('terminal') },
    'quick-open':       () => useQuickOpen.getState().toggle(),
    'shortcuts':        () => useShortcutsSheet.getState().toggle(),
    'focus-search':     () => {
      // The open view gets first claim (e.g. a playlist's collapsed track search).
      if (!window.dispatchEvent(new Event('app:focus-search', { cancelable: true }))) return
      // Home has no song search of its own: Ctrl+F goes to the Tracker's,
      // which focuses its search box on mount.
      if (useStore.getState().activeView === 'home') {
        useStore.getState().setActiveView('api-tracker')
        return
      }
      const input = document.querySelector<HTMLInputElement>('input[placeholder*="Search" i]')
      input?.focus()
      input?.select()
    },
    'mini-player':         () => (window as any).electron?.openFloatWindow?.('mini-player'),
    'close-float-windows': () => (window as any).electron?.closeFloatWindows?.(),
    'restart-app':         () => (window as any).electron?.relaunchApp?.(),
    'rescan-library':      () => useStore.getState().scanLibrary(),
    'desktop-light':       () => desktopActions.setLight(),
    'desktop-widgets':     () => desktopActions.setWidgets(),
    'clear-desk':          () => desktopActions.clearDesk(),
    'next-light':          () => desktopActions.stepLight(1),
    'next-lyric-style':    () => desktopActions.stepLyricStyle(1),
    'wrld-widgets':        () => { const v = useVizStore.getState(); v.setWrldWidgets(!v.wrldWidgets) },
    'discord-status': async () => {
      const el = (window as any).electron
      if (!el?.getAppSettings) return
      try {
        const s = await el.getAppSettings()
        await el.setAppSetting('discordRpcEnabled', !s.discordRpcEnabled)
      } catch { /* ignore */ }
    },
    'toggle-devtools': () => (window as any).electron?.toggleDevTools?.(),
  }
  // Same table, exposed to UI that triggers actions by id (the app menu) — a
  // stable subscription dispatching into the ref's fresh closures.
  useEffect(() => registerHotkeyDispatch((id) => hotkeyActionsRef.current[id]?.()), [])
  useEffect(() => {
    const handler = (e: KeyboardEvent): void => {
      const combo = eventToCombo(e)
      if (!combo) return
      // Never hijack typing (search boxes, the metadata editor, etc.) — media
      // keys are one exception (meaningless while typing), and so are bare
      // function keys (F1-F24): conventionally global in every browser/OS,
      // never part of typed text, so a focused input shouldn't swallow them.
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      // A slider keeps the focus after a click; only the keys that move it are its own.
      const slider = tag === 'INPUT' && (target as HTMLInputElement).type === 'range'
      if (slider && /^(Arrow(Up|Down|Left|Right)|Home|End|PageUp|PageDown)$/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) return
      const typing = (tag === 'INPUT' && !slider) || tag === 'TEXTAREA' || !!target?.isContentEditable
      const isFKey = /^F([1-9]|1[0-9]|2[0-4])$/.test(combo.split('+').pop() ?? '')
      // The terminal's own input has focus while it is open, so its hotkey has
      // to get through typing too or it could never close the terminal. Quick
      // open works from any text box, unless the box has a use for the key itself.
      const bound = typing ? resolveAction(combo, useStore.getState().hotkeyBindings) : null
      if (typing && !combo.startsWith('Media') && !isFKey && bound !== 'open-terminal' && (bound !== 'quick-open' || e.defaultPrevented)) return
      // Leave Space/Enter alone when a button/link/select is focused so they
      // still activate it (native keyboard behavior) instead of toggling play.
      const clickable = tag === 'BUTTON' || tag === 'A' || tag === 'SELECT' || target?.getAttribute('role') === 'button'
      if (clickable && (combo === 'Space' || combo === 'Enter')) return
      const id = resolveAction(combo, useStore.getState().hotkeyBindings)
      if (!id) return
      // Desktop-only actions are unbindable-in-practice on web — ignore them so
      // e.g. Alt+3 doesn't half-switch to a Library view web builds don't have.
      if (getAction(id)?.electronOnly && !(window as any).electron) return
      const fn = hotkeyActionsRef.current[id]
      if (!fn) return
      e.preventDefault()
      // A held key repeats. That's wanted for stepping (seek, volume, speed),
      // but a held Space or L flipped play/pause or the like on and off.
      if (e.repeat && !REPEATABLE_HOTKEYS.has(id)) return
      lastInAppFire.current = { id, at: Date.now() }
      fn()
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [])

  // Global (OS-wide) shortcuts — a fired accelerator arrives here as an action
  // id and runs through the same dispatch table as the in-app keys. Electron
  // delivers these regardless of focus, so while our window IS focused a combo
  // bound in both columns would otherwise run twice (once via the keydown
  // listener above, once here). Guard on "did the in-app listener just run
  // this same action" rather than on focus alone — gating on focus would break
  // an action bound ONLY in the Global column, since the keydown listener
  // resolves against the in-app map and would never fire it.
  useEffect(() => {
    const el = (window as any).electron
    if (!el?.onGlobalShortcut) return
    return el.onGlobalShortcut((id: string) => {
      const last = lastInAppFire.current
      if (last && last.id === id && Date.now() - last.at < 300) return
      hotkeyActionsRef.current[id]?.()
    })
  }, [])

  // (Re)register the OS-global set whenever it's toggled or a binding changes.
  // Only the main window runs this (Player is main-only); pop-outs just flip the
  // synced `globalHotkeysEnabled` and let this window own the registration.
  //
  // Deliberately NO cleanup that clears the set. Each register call is
  // authoritative (main unregisterAll's first, then registers what it's given),
  // so re-running this effect already replaces the previous set. A cleanup that
  // sent [] would tear every shortcut down on any Player remount — and under
  // <React.StrictMode> (see main.tsx) effects run mount→cleanup→mount, so a
  // late-arriving clear could land after the re-register and leave nothing
  // registered while still reporting success. Quitting unregisters everything
  // anyway (main.js 'before-quit'), so there's nothing to leak.
  useEffect(() => {
    const el = (window as any).electron
    if (!el?.registerGlobalShortcuts) return
    const entries: { accelerator: string; id: string }[] = []
    if (globalHotkeysEnabled) {
      for (const action of HOTKEY_ACTIONS) {
        const accelerator = comboToAccelerator(effectiveGlobalBinding(action.id, globalHotkeyBindings))
        if (accelerator) entries.push({ accelerator, id: action.id })
      }
    }
    // Surfaced so a registration failure (Electron's globalShortcut.register
    // returns false when the OS or another app already owns that accelerator)
    // is visible in DevTools instead of silently doing nothing.
    Promise.resolve(el.registerGlobalShortcuts(entries))
      .then((result: { failed?: string[] } | undefined) => {
        if (result?.failed?.length) console.warn('[global-shortcuts] OS refused to register:', result.failed)
      })
      .catch((err: unknown) => console.error('[global-shortcuts] registerGlobalShortcuts threw:', err))
  }, [globalHotkeysEnabled, globalHotkeyBindings])

  // Seek: buffer visually while dragging, only commit on mouse release
  const handleSeekMouseDown = (): void => {
    setSeekDrag(useStore.getState().progress)
  }

  const handleSeekChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const val = parseFloat(e.target.value)
    setSeekDrag(val)
    // Update display time without touching audio
    const audio = getActive()
    // `audio.duration` can be Infinity (streamed audio with no known length
    // yet) — that's still truthy, so a bare `if (audio?.duration)` let it
    // through and multiplied it into the seek target below.
    const dur = audio && isFinite(audio.duration) ? audio.duration : (currentTrack?.duration || 0)
    if (dur > 0 && !remotePlayer()) setCurrentTime(val * dur)
  }

  // Commits on mouse-up, touch-end, AND key-up: keyboard seeking (arrow keys
  // on the focused slider) fires change events with no mouse/touch pair, so
  // without the key-up commit `seekDrag` was set by handleSeekChange and never
  // cleared — the bar froze at the phantom position while audio played on.
  const handleSeekCommit = (): void => {
    if (seekDrag === null) return
    const remote = remotePlayer()
    if (remote) {
      remote.seek(seekDrag * (remote.duration() || currentTrack?.duration || 0))
      setSeekDrag(null)
      return
    }
    const audio = getActive()
    const dur = audio && isFinite(audio.duration) ? audio.duration : (currentTrack?.duration || 0)
    if (audio && dur > 0) {
      cancelCF()
      const time = seekDrag * dur
      recoveryResumeAt.current = time
      try { audio.currentTime = time } catch { /* recovery will apply it once seekable */ }
      audio.volume = volumeRef.current
      applyRate(audio)
      setCurrentTime(time)
      setProgress(seekDrag)
      notePlayerSeek()
    }
    setSeekDrag(null)
  }

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const val = parseFloat(e.target.value)
    setVolume(val)
  }

  const toggleMute = useStore((s) => s.toggleMute)

  const isMuted = volume === 0
  const activeDuration = getActive()?.duration
  const duration = (activeDuration && isFinite(activeDuration) ? activeDuration : 0) || currentTrack?.duration || 0

  // Equalizer popover (also hosts balance/mono/skip-silence + playback speed).
  // Visibility lives in the store so the 'equalizer' hotkey and the WRLD tab's
  // button can open it too — this always-mounted component owns the portal.
  const { showEqPanel, setShowEqPanel, toggleEqPanel, openFloatViews } = useStorePick('showEqPanel', 'setShowEqPanel', 'toggleEqPanel', 'openFloatViews')
  // Track which pop-outs are open so the EQ button can route to an existing
  // equalizer window instead of opening a duplicate panel in-app.
  useEffect(() => {
    const el = (window as any).electron
    if (!el?.onFloatWindows) return
    el.getFloatWindows?.().then((views: string[]) => useStore.getState().setOpenFloatViews(views)).catch(() => {})
    return el.onFloatWindows((views: string[]) => useStore.getState().setOpenFloatViews(views))
  }, [])
  const eqPoppedOut = openFloatViews.includes('equalizer')
  const eqBtnRef = useRef<HTMLButtonElement>(null)
  const [eqPos, setEqPos] = useState<{ bottom?: number; top?: number; right: number }>({ bottom: 0, right: 0 })
  // Anchor to the button that opened it (bar or WRLD tab); openers without an
  // anchor (hotkey, collapsed bar) get a fixed bottom-right spot.
  useEffect(() => {
    if (!showEqPanel) return
    const taken = takeEqAnchor()
    const btn = taken?.isConnected ? taken : eqBtnRef.current
    if (btn?.isConnected) {
      const r = btn.getBoundingClientRect()
      // Panel is 380px wide, centred on the button, clamped inside the window.
      const right = Math.min(Math.max(8, window.innerWidth - r.right - 190), Math.max(8, window.innerWidth - 388))
      if (r.top > window.innerHeight / 2) setEqPos({ bottom: window.innerHeight - r.top + 8, right })
      else setEqPos({ top: r.bottom + 8, right })
    } else {
      setEqPos({ bottom: 104, right: 16 })
    }
  }, [showEqPanel])
  // Accent the button when anything in the panel deviates from neutral.
  const eqActive = eqEnabled || playbackSpeed !== 1 || eqBalance !== 0 || eqMono || eqBoost !== 1 || skipSilence || reverbEnabled || fxInUse(audioFx, eqEnabled)


  // (Play/pause on Space is handled by the unified hotkey system above — the
  // 'play-pause' action defaults to Space and is rebindable in Settings.)

  // Cover art error state — reset when the track or its cover changes (an
  // offline copy can give way to the API's, or the other way round)
  const offlineTracks = useStore((s) => s.offlineTracks)
  const coverArt = playingCover(currentTrackFull, currentTrack, offlineTracks)
  const [coverArtError, setCoverArtError] = useState(false)
  useEffect(() => { setCoverArtError(false) }, [currentTrack?.id, coverArt])
  // Warm the next and previous songs' covers (the small copy CoverFade tries
  // first), so skipping either way finds the art in the cache.
  const coverWarm = useRef<HTMLImageElement[]>([])
  const nextCover = playingCover(null, queue[queueIndex + 1], offlineTracks)
  const prevCover = playingCover(null, queueIndex > 0 ? queue[queueIndex - 1] : null, offlineTracks)
  useEffect(() => {
    coverWarm.current = [nextCover, prevCover].flatMap((u) => {
      const url = smallCoverUrl(u)
      if (!url) return []
      const img = new Image()
      img.decoding = 'async'
      img.crossOrigin = coverCrossOrigin(url) ?? null
      img.src = url
      return [img]
    })
  }, [nextCover, prevCover])
  // What the title/artist blocks animate on: the song (or the 999FM now-
  // playing line), with its queue position telling next from previous.
  const swapKey = radioFmActive ? `fm:${radioFmNowPlaying?.title ?? ''}:${radioFmNowPlaying?.artist ?? ''}` : (currentTrack?.id ?? '')
  const swapOrder = radioFmActive ? undefined : queueIndex

  // Output device picker
  const audioOutputs = useStore((s) => s.audioOutputs)
  const outputs = outputChoices(audioOutputs, audioOutput)
  const [showOutputPicker, setShowOutputPicker] = useState(false)
  const outputBtnRef = useRef<HTMLButtonElement>(null)
  const [outputRect, setOutputRect] = useState<{ left: number; top: number; bottom: number } | null>(null)

  useEffect(() => {
    // Absent in some iOS Safari contexts; addEventListener on it would throw
    // and take the whole player down with it.
    if (!navigator.mediaDevices) return
    const enumerate = async (): Promise<void> => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices()
        const found = namedOutputs(devices)
        if (JSON.stringify(found) !== JSON.stringify(useStore.getState().audioOutputs)) useStore.setState({ audioOutputs: found })
      } catch { /* ignore */ }
    }
    enumerate()
    // Mount-once: 'devicechange' already covers plug/unplug, so re-enumerating
    // (and re-registering the listener) on every play/pause was pure churn.
    navigator.mediaDevices.addEventListener('devicechange', enumerate)
    return () => navigator.mediaDevices.removeEventListener('devicechange', enumerate)
  }, [])

  const openOutputPicker = (): void => {
    if (!outputBtnRef.current) return
    const r = outputBtnRef.current.getBoundingClientRect()
    setOutputRect({ left: r.left, top: r.top, bottom: r.bottom })
    setShowOutputPicker((v) => !v)
  }

  // The desktop bar floats over the bottom of the main area. Publish the room
  // it takes there (its height plus the gap below and above it) as
  // --player-dock, for views that scroll under it and the panes that end
  // above it. 0 while it's hidden: WRLD, and narrow windows (display: none
  // reads as height 0).
  const dockRef = useRef<HTMLDivElement>(null)
  const barShown = activeView !== 'wrld' && activeView !== 'studio'
  // Rows scroll under the bar in most views, so its rim bends them.
  useLiquidLens(dockRef, 'lens-player', PLAYER_LENS)
  useLayoutEffect(() => {
    const root = document.documentElement
    const el = dockRef.current
    const publish = (h: number): void => {
      // The page left under WRLD keeps the bar's room while WRLD slides up
      // over it, or it would grow and reflow mid-slide; lib/wrldExpand.ts
      // clears it when the slide ends.
      if (h === 0 && isExpandingToWrld()) return
      root.style.setProperty('--player-dock', h > 0 ? `${h + PLAYER_DOCK_GAP * 2}px` : '0px')
    }
    // A small window with the side menu docked leaves the bar this little.
    const fit = (): void => { el?.toggleAttribute('data-tight', el.offsetWidth < 780) }
    if (!el) { publish(0); return }
    publish(el.offsetHeight)
    fit()
    const ro = new ResizeObserver(() => { publish(el.offsetHeight); fit() })
    ro.observe(el)
    return () => { ro.disconnect(); publish(0) }
  }, [barShown])

  return (
    <>
      <MediaSessionPosition active={mediaSessionActive} playbackSpeed={playbackSpeed} />
      <PlaybackNotice />
      {/* crossOrigin: required for the Web Audio effects chain — without CORS
          clearance createMediaElementSource outputs pure silence. The API and
          the local-media:// protocol both send Access-Control-Allow-Origin. */}
      <audio
        ref={slotA}
        preload={crossfadeEnabled ? 'auto' : 'none'}
        crossOrigin="anonymous"
        onLoadedMetadata={handleLoadedMetadata}
        onTimeUpdate={handleTimeUpdate}
        onEnded={handleEnded}
        onPause={(e) => { handleAudioPause(e.currentTarget); onSlotLoadingEvent(e) }}
        onPlaying={(e) => { handleAudioPlaying(e.currentTarget); onSlotLoadingEvent(e) }}
        onProgress={(e) => handleAudioProgress(e.currentTarget)}
        onError={(e) => { handleAudioError(e.currentTarget, 'slotA'); onSlotLoadingEvent(e) }}
        onPlay={onSlotLoadingEvent}
        onWaiting={onSlotLoadingEvent}
        onSeeking={onSlotLoadingEvent}
        onSeeked={onSlotLoadingEvent}
        onCanPlay={onSlotLoadingEvent}
        onEmptied={onSlotLoadingEvent}
      />
      <audio
        ref={slotB}
        preload={crossfadeEnabled ? 'auto' : 'none'}
        crossOrigin="anonymous"
        onLoadedMetadata={handleLoadedMetadata}
        onTimeUpdate={handleTimeUpdate}
        onEnded={handleEnded}
        onPause={(e) => { handleAudioPause(e.currentTarget); onSlotLoadingEvent(e) }}
        onPlaying={(e) => { handleAudioPlaying(e.currentTarget); onSlotLoadingEvent(e) }}
        onProgress={(e) => handleAudioProgress(e.currentTarget)}
        onError={(e) => { handleAudioError(e.currentTarget, 'slotB'); onSlotLoadingEvent(e) }}
        onPlay={onSlotLoadingEvent}
        onWaiting={onSlotLoadingEvent}
        onSeeking={onSlotLoadingEvent}
        onSeeked={onSlotLoadingEvent}
        onCanPlay={onSlotLoadingEvent}
        onEmptied={onSlotLoadingEvent}
      />

      {/* Equalizer popover — outside the WRLD-page conditional below so the
          hotkey and the WRLD tab's own button can open it on any view. */}
      {showEqPanel && !eqPoppedOut && createPortal(
        <>
          <div className="fixed inset-0 z-40" onClick={() => setShowEqPanel(false)} />
          <PopLayer
            onMouseDown={(e) => e.stopPropagation()}
            className="fixed z-50 flex flex-col menu-glass is-panel overflow-hidden animate-menu-pop"
            // Cap below the title bar; the panel keeps its header and tabs
            // and scrolls its body instead of growing under the window controls. Grows out of the
            // corner nearest the EQ button.
            style={{
              bottom: eqPos.bottom, top: eqPos.top, right: eqPos.right,
              maxHeight: `calc(100vh - ${(eqPos.bottom ?? eqPos.top ?? 0) + 48}px)`,
              transformOrigin: eqPos.bottom != null ? 'bottom right' : 'top right',
            }}
          >
            <EqualizerPanel />
          </PopLayer>
        </>,
        document.body
      )}

      {/* Bottom bar hidden on the WRLD page — it has its own full playback controls.
          Audio elements above stay mounted regardless so playback is unaffected. */}
      {activeView !== 'wrld' && activeView !== 'studio' && (
      <>
      {/* ── Mobile player ── */}
      {/* No safe-area-inset-bottom padding here: the BottomNav sits directly
          below this bar and already reserves the home-indicator space for the
          whole stack. Adding it here too (it reads ~0 in Safari, where the URL
          bar occupies the inset, but the real ~34px once installed as a
          standalone PWA) injected a dead gap between the player and the nav. */}
      <div className="app-player md:hidden bg-surface border-t border-[var(--border)] shrink-0" onContextMenu={(e) => { e.preventDefault(); if (currentTrack) setShowContextMenu(v => !v) }}>
        {/* Thin progress bar */}
        {radioFmActive ? (
          <div className="h-[2px] bg-red-900/40 relative">
            <FmProgressFill className="h-full bg-red-400 absolute left-0 top-0 transition-none" />
          </div>
        ) : (
        // Seekable. The visible line is 2px but the hit area is padded taller
        // (py-2 -my-2) so it's grabbable on touch, and touch-none stops the
        // browser from treating a horizontal drag as a scroll. Commits on
        // release via seekToPercent(last) rather than the seekDrag state, so a
        // stale closure in the document listeners can't seek to the wrong spot.
        <div
          className="relative py-2 -my-2 cursor-pointer touch-none"
          onMouseDown={e => {
            const rect = e.currentTarget.getBoundingClientRect()
            const pctAt = (x: number): number => Math.max(0, Math.min(1, (x - rect.left) / rect.width))
            let last = pctAt(e.clientX)
            setSeekDrag(last)
            const onMove = (ev: MouseEvent): void => { last = pctAt(ev.clientX); setSeekDrag(last) }
            const onUp = (): void => {
              document.removeEventListener('mousemove', onMove)
              document.removeEventListener('mouseup', onUp)
              seekToPercent(last); setSeekDrag(null)
            }
            document.addEventListener('mousemove', onMove)
            document.addEventListener('mouseup', onUp)
          }}
          onTouchStart={e => {
            const rect = e.currentTarget.getBoundingClientRect()
            const pctAt = (x: number): number => Math.max(0, Math.min(1, (x - rect.left) / rect.width))
            let last = pctAt(e.touches[0].clientX)
            setSeekDrag(last)
            const onMove = (ev: TouchEvent): void => { last = pctAt(ev.touches[0].clientX); setSeekDrag(last) }
            const detach = (): void => {
              document.removeEventListener('touchmove', onMove)
              document.removeEventListener('touchend', onEnd)
              document.removeEventListener('touchcancel', onCancel)
            }
            const onEnd = (): void => { detach(); seekToPercent(last); setSeekDrag(null) }
            // A cancelled touch (system gesture, incoming call) never sends
            // touchend - without this the bar stayed frozen on the drag.
            const onCancel = (): void => { detach(); setSeekDrag(null) }
            document.addEventListener('touchmove', onMove, { passive: true })
            document.addEventListener('touchend', onEnd)
            document.addEventListener('touchcancel', onCancel)
          }}
        >
          <div className="h-[2px] bg-surface-overlay relative">
            <ProgressFill seekDrag={seekDrag} className="h-full bg-accent absolute left-0 top-0 transition-none" />
            <span className={`player-loading ${audioLoading ? 'on' : ''}`} />
          </div>
        </div>
        )}
        {/* Track row */}
        <div className="flex items-center px-3 py-2 gap-3 h-14">
          <button
            aria-label="Open WRLD"
            className="w-10 h-10 rounded bg-surface-overlay shrink-0 overflow-hidden"
            onClick={expandToWrld}
          >
            {radioFmActive ? (
              radioFmMatchedSong?.imageUrl
                ? <CoverFade src={radioFmMatchedSong.imageUrl} />
                : <div className="w-full h-full bg-gradient-to-br from-red-900/70 to-black flex items-center justify-center"><Radio size={16} className="text-red-400 opacity-80" /></div>
            ) : (!coverArtError && coverArt) ? (
              // Crossfades per cover - the old art holds briefly while the new
              // one loads (see CoverFade), so a skip doesn't flash an empty box.
              <CoverFade src={coverArt ?? ''} onError={() => setCoverArtError(true)} />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-text-muted">
                <svg viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
                  <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                </svg>
              </div>
            )}
          </button>
          <TrackSwap swapKey={swapKey} order={swapOrder} className="flex-1 min-w-0">
            <p
              className="text-sm font-medium text-text-primary truncate"
              title={radioFmActive && radioFmNowPlaying ? radioFmNowPlaying.title : (currentTrack?.title || undefined)}
            >
              {radioFmActive && radioFmNowPlaying
                ? radioFmNowPlaying.title
                : currentSongId != null && currentTrack
                  ? <button onClick={() => openSongPage(currentSongId)} className="block max-w-full truncate text-left hover:underline" title="Open song page">{currentTrack.title}</button>
                  : (currentTrack?.title || 'Not playing')}
            </p>
            <p className="text-xs text-text-muted truncate">
              {radioFmActive && radioFmNowPlaying
                ? radioFmNowPlaying.artist
                : (waitingFor ?? (currentTrack?.artist || ''))}
            </p>
          </TrackSwap>
          <div className="flex items-center gap-0.5 shrink-0">
            {!radioFmActive && (
              <button title={shuffle ? 'Shuffle on' : 'Shuffle'} aria-pressed={shuffle} onClick={toggleShuffle} className={`p-1.5 transition-colors ${shuffle ? 'text-accent' : 'text-text-secondary hover:text-text-primary'}`}>
                <Shuffle size={15} />
              </button>
            )}
            <button title="Previous" onClick={handlePrev} disabled={radioFmActive} className="p-2 text-text-secondary hover:text-text-primary transition-colors disabled:opacity-30 disabled:cursor-not-allowed">
              <SkipBack size={18} fill="currentColor" />
            </button>
            <button
              onClick={() => setIsPlaying(!isPlaying)}
              disabled={!currentTrack || radioFmActive}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              title={isPlaying ? 'Pause' : 'Play'}
              className="w-9 h-9 rounded-full bg-white flex items-center justify-center hover:scale-105 active:scale-95 transition-transform disabled:opacity-30"
            >
              <SwapIcon swapKey={isPlaying}>
                {isPlaying
                  ? <Pause size={16} fill="#000" className="text-black" />
                  : <Play  size={16} fill="#000" className="text-black ml-0.5" />}
              </SwapIcon>
            </button>
            <button title="Next" onClick={handleNext} disabled={radioFmActive} className="p-2 text-text-secondary hover:text-text-primary transition-colors disabled:opacity-30 disabled:cursor-not-allowed">
              <SkipForward size={18} fill="currentColor" />
            </button>
            {!radioFmActive && (
              <button title={repeat === 'one' ? 'Repeat one' : repeat === 'all' ? 'Repeat all' : 'Repeat'} aria-pressed={repeat !== 'none'} onClick={toggleRepeat} className={`p-1.5 transition-colors ${repeat !== 'none' ? 'text-accent' : 'text-text-secondary hover:text-text-primary'}`}>
                {repeat === 'one' ? <Repeat1 size={15} /> : <Repeat size={15} />}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── Desktop player ── */}
      {/* A frosted bar floating over the bottom of the main area (App.tsx
          renders Player inside <main>), with views scrolling under it. The
          glass is a ::before layer: SongContextMenu's panels can be fixed
          without a portal, and backdrop-filter on the bar itself would pin
          them to it. Expanding (the chevron) grows the bar into WRLD, see
          expandToWrld; the cover opens the Now Playing panel (999 FM has none,
          so there it still opens WRLD). */}
      <div ref={dockRef} className={`app-player player-dock hidden md:grid grid-cols-[minmax(13rem,1fr)_minmax(14rem,1.4fr)_minmax(max-content,1fr)] data-[tight]:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_max-content] data-[tight]:gap-2.5 data-[tight]:px-3 glass-backdrop glass-specular glass-lift absolute z-30 left-2 right-2 bottom-2 mx-auto max-w-[1080px] items-center h-[88px] rounded-[22px] px-4 gap-4`} data-wrld-expand="bar" onContextMenu={(e) => { e.preventDefault(); if (currentTrack) { setCtxMenuPos({ x: e.clientX, y: e.clientY }); setShowContextMenu(true) } }}>
        {/* Track info */}
        <div className="bar-song flex items-center gap-3 min-w-0">
          <button
            className="w-14 h-14 rounded-[10px] bg-surface-overlay shrink-0 overflow-hidden hover:ring-2 ring-accent transition-all"
            onClick={radioFmActive ? expandToWrld : () => setShowNowPlaying(!showNowPlaying)}
            title={radioFmActive ? '999FM' : 'Now Playing'}
          >
            {radioFmActive ? (
              radioFmMatchedSong?.imageUrl
                ? <CoverFade src={radioFmMatchedSong.imageUrl} />
                : <div className="w-full h-full bg-gradient-to-br from-red-900/70 to-black flex items-center justify-center"><Radio size={22} className="text-red-400 opacity-80" /></div>
            ) : (!coverArtError && coverArt) ? (
              <CoverFade src={coverArt ?? ''} alt="Album art" onError={() => setCoverArtError(true)} />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-text-muted">
                <svg viewBox="0 0 24 24" fill="currentColor" className="w-6 h-6">
                  <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                </svg>
              </div>
            )}
          </button>

          <TrackSwap swapKey={swapKey} order={swapOrder} className="min-w-0 flex-1">
            {/* Title + heart + 3-dot inline */}
            <div className="flex items-center gap-1 min-w-0">
              <p
                className="text-text-primary text-sm font-medium truncate min-w-0"
                title={radioFmActive && radioFmNowPlaying ? radioFmNowPlaying.title : (currentTrack?.title || undefined)}
              >
                {radioFmActive && radioFmNowPlaying
                  ? radioFmNowPlaying.title
                  : currentSongId != null && currentTrack
                    ? <button onClick={() => openSongPage(currentSongId)} className="block max-w-full truncate text-left hover:underline" title="Open song page">{currentTrack.title}</button>
                    : (currentTrack?.title || 'Not playing')}
              </p>
              <div className="flex items-center gap-0 shrink-0">
                {currentSongId != null && (
                  <button
                    className={`bar-song-action p-1 rounded ${currentTrack && likedTrackIds.includes(currentTrack.id) ? 'is-held text-accent' : 'text-text-muted hover:text-accent'}`}
                    onClick={() => currentTrack && toggleLike(currentTrack.id)}
                    title="Like"
                  >
                    <LikePop liked={!!currentTrack && likedTrackIds.includes(currentTrack.id)} trackKey={currentTrack?.id ?? ''}>
                      <Heart size={13} fill={currentTrack && likedTrackIds.includes(currentTrack.id) ? 'currentColor' : 'none'} />
                    </LikePop>
                  </button>
                )}

                <div className="relative">
                  <button
                    ref={contextMenuBtnRef}
                    className={`bar-song-action p-1 rounded text-text-muted hover:text-text-primary ${showContextMenu ? 'is-held' : ''}`}
                    onClick={() => { setCtxMenuPos(null); setShowContextMenu((v) => !v) }}
                    title="More options"
                    disabled={!currentTrack && !radioFmActive}
                  >
                    <MoreHorizontal size={13} />
                  </button>

                  {showContextMenu && radioFmActive && radioFmNowPlaying && (() => {
                    const r = contextMenuBtnRef.current?.getBoundingClientRect()
                    return (
                      <ContextMenu
                        x={r?.left ?? 0}
                        y={(r?.bottom ?? 0) + 2}
                        anchor={r ? { top: r.top, bottom: r.bottom } : undefined}
                        ignoreRef={contextMenuBtnRef}
                        title={radioFmNowPlaying.title}
                        subtitle={radioFmNowPlaying.artist}
                        onClose={() => setShowContextMenu(false)}
                        className="w-48"
                        items={[radioFmNowPlaying.song_id != null && { icon: Info, label: 'Song info', onSelect: openSongInfo }]}
                      />
                    )
                  })()}

                  {showContextMenu && !radioFmActive && currentTrack && (
                    <SongContextMenu
                      state={{
                        track: currentTrack,
                        songId: currentSongId,
                        x: ctxMenuPos?.x ?? contextMenuBtnRef.current?.getBoundingClientRect().left ?? 0,
                        y: ctxMenuPos?.y ?? contextMenuBtnRef.current?.getBoundingClientRect().top ?? 0,
                      }}
                      onClose={() => { setShowContextMenu(false); setCtxMenuPos(null) }}
                      canEdit={canEditSong}
                      onInfo={openSongInfo}
                      onPlayNext={() => playNext(currentTrack)}
                      liked={likedTrackIds.includes(currentTrack.id)}
                      onToggleLike={() => toggleLike(currentTrack.id)}
                      onEditLocalMetadata={currentSongId == null && currentTrack.id.startsWith('local-') ? () => {
                        const lt = useStore.getState().libraryTracks.find(t => t.id === currentTrack.id)
                        if (lt) useStore.getState().openLocalEditor(lt)
                      } : undefined}
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Artist + radio badge */}
            <div className="flex items-center gap-1.5">
              <p className="text-text-muted text-xs truncate">{radioFmActive && radioFmNowPlaying ? radioFmNowPlaying.artist : (waitingFor ?? (currentTrack?.artist || ''))}</p>
              {(radioMode || radioFmActive) && (
                <span className={`flex items-center gap-0.5 text-[9px] font-semibold uppercase tracking-widest shrink-0 ${radioFmActive ? 'text-red-400' : 'text-accent'}`}>
                  <Radio size={9} /> {radioFmActive ? '999 FM' : 'Random'}
                </span>
              )}
            </div>
          </TrackSwap>
        </div>

        {/* Center: controls + progress */}
        {/* The seek row is 20px tall for grabbing but its line is 4px, so
            -mb-2 drops the dead space under it: the buttons' top and the
            line's bottom then sit the same distance from the bar's edges.
            The waveform's bars fill the whole 20px, so it keeps its bottom;
            its comment lane (empty space above the bars) takes the gap under
            the buttons instead. */}
        <div className="min-w-0 flex flex-col items-center gap-1.5">
          <div className="flex items-center gap-3">
            {!radioFmActive && <button onClick={toggleShuffle}
              className={`bar-tool ${shuffle ? 'is-on' : ''}`}
              title={shuffle ? 'Shuffle on' : 'Shuffle'} aria-pressed={shuffle}>
              <Shuffle size={17} />
            </button>}

            <button onClick={handlePrev} disabled={radioFmActive} className="bar-tool is-strong" title="Previous">
              <SkipBack size={19} fill="currentColor" />
            </button>

            <button
              onClick={() => setIsPlaying(!isPlaying)}
              disabled={!currentTrack || radioFmActive}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              title={isPlaying ? 'Pause' : 'Play'}
              className="w-9 h-9 rounded-full bg-white flex items-center justify-center hover:scale-105 active:scale-95 transition-transform disabled:opacity-30"
            >
              <SwapIcon swapKey={isPlaying}>
                {isPlaying
                  ? <Pause size={18} fill="#000" className="text-black" />
                  : <Play  size={18} fill="#000" className="text-black ml-0.5" />}
              </SwapIcon>
            </button>

            <button onClick={handleNext} disabled={radioFmActive} className="bar-tool is-strong" title="Next">
              <SkipForward size={19} fill="currentColor" />
            </button>

            {!radioFmActive && <button onClick={toggleRepeat}
              className={`bar-tool ${repeat !== 'none' ? 'is-on' : ''}`}
              title={repeat === 'one' ? 'Repeat one' : repeat !== 'none' ? 'Repeat on' : 'Repeat'} aria-pressed={repeat !== 'none'}>
              {repeat === 'one' ? <Repeat1 size={17} /> : <Repeat size={17} />}
            </button>}
          </div>

          {/* Progress bar */}
          <div className={`flex items-center gap-2 w-full max-w-xl ${waveformSeekOn && !radioFmActive ? (seekCommentsOn ? '-mt-1.5' : '') : '-mb-2'}`}>
            <span className="text-text-muted text-xs w-10 text-right tabular-nums">
              {radioFmActive
                ? <FmElapsedTime />
                : <ElapsedTime />}
            </span>
            {/* A waveform with the song's timed comments when that's on;
                the plain range otherwise (and for FM, local and donor files). */}
            <WaveformSeek seekDrag={seekDrag} radioFmActive={radioFmActive}>
              <SeekRange
                seekDrag={seekDrag} radioFmActive={radioFmActive}
                onMouseDown={radioFmActive ? undefined : handleSeekMouseDown}
                onTouchStart={radioFmActive ? undefined : handleSeekMouseDown}
                onChange={handleSeekChange}
                onMouseUp={radioFmActive ? undefined : handleSeekCommit}
                onTouchEnd={radioFmActive ? undefined : handleSeekCommit}
                onKeyUp={radioFmActive ? undefined : handleSeekCommit}
                disabled={!currentTrack}
              />
              <span className={`player-loading player-loading--range ${audioLoading ? 'on' : ''}`} />
            </WaveformSeek>
            <span className="text-text-muted text-xs w-10 tabular-nums">
              {radioFmActive ? formatDuration(Math.floor(fmDurationMs / 1000)) : formatDuration(duration)}
            </span>
          </div>
        </div>

        {/* Right: equalizer + queue + NP + volume */}
        {/* Grouped as WRLD's dock is, by thin rules: the party and comments;
            the equalizer and queue; Now Playing and the mini player; volume.
            A group with nothing in it for this song takes its rule with it
            (.bar-rule in index.css). */}
        <div className="bar-tools flex items-center justify-end">
          <DevicesBarButton />

          <PartyBarButton />

          <CommentsBarButton />

          <span className="bar-rule" aria-hidden />

          {/* Equalizer (EQ, balance, mono, skip silence, playback speed).
              Stays visible during FM — the effects chain applies to the live
              stream too; only the speed row hides inside the panel. */}
          <button
            ref={eqBtnRef}
            onClick={toggleEqPanel}
            title={eqPoppedOut ? 'Equalizer (open in its own window)' : 'Equalizer'}
            className={`bar-tool ${eqActive ? 'is-on' : ''}`}
          >
            <SlidersHorizontal size={16} />
          </button>

          {!radioFmActive && <button onClick={() => setShowQueue(!showQueue)}
            className={`bar-tool ${showQueue ? 'is-on' : ''}`}
            title="Queue">
            <ListOrdered size={16} />
            {queue.length > queueIndex + 1 && (
              <span className="bar-badge">
                {Math.min(queue.length - queueIndex - 1, 99)}
              </span>
            )}
          </button>}

          <span className="bar-rule" aria-hidden />

          {!radioFmActive && <button onClick={() => setShowNowPlaying(!showNowPlaying)}
            className={`bar-tool ${showNowPlaying ? 'is-on' : ''}`}
            title="Now Playing">
            <Maximize2 size={16} />
          </button>}

          {/* Desktop only: pop the compact always-on-top mini player window. */}
          {(window as any).electron?.openFloatWindow && (
            <button
              onClick={() => (window as any).electron.openFloatWindow('mini-player')}
              className="bar-tool"
              title="Pop out mini player"
            >
              <PictureInPicture2 size={16} />
            </button>
          )}

          <span className="bar-rule" aria-hidden />

          {/* Volume: mute + slider. Right-clicking mute picks the output
              device (only offered when there's more than one). */}
          <div className="flex items-center gap-1" data-volume-wheel>
            <button
              ref={outputBtnRef}
              onClick={() => { setShowOutputPicker(false); toggleMute() }}
              onContextMenu={outputs.length > 2 ? (e) => { e.preventDefault(); openOutputPicker() } : undefined}
              className="bar-tool"
              title={outputs.length > 2 ? `${isMuted ? 'Unmute' : 'Mute'} · right-click for audio output` : isMuted ? 'Unmute' : 'Mute'}
            >
              {isMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
            </button>

            <div className="bar-volume relative w-20 progress-track flex items-center group/vol">
              <span
                className="absolute -top-8 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-lg bg-surface-highest border border-[var(--border)] text-text-primary text-sm font-semibold tabular-nums opacity-0 group-hover/vol:opacity-100 transition-opacity pointer-events-none"
              >
                {Math.round(volume * 100)}%
              </span>
              <input type="range" min={0} max={1} step={0.01} value={volume} aria-label="Volume"
                onChange={handleVolumeChange} className="w-full block"
                style={{ '--val': `${volume * 100}%` } as React.CSSProperties} />
            </div>
          </div>

          <button
            onClick={expandToWrld}
            title="Open WRLD"
            aria-label="Open WRLD"
            className="bar-tool"
          >
            <ChevronUp size={18} />
          </button>
        </div>

        {/* Output device popover */}
        {showOutputPicker && outputRect && (
          <ContextMenu
            x={outputRect.left}
            y={outputRect.bottom + 2}
            anchor={outputRect}
            ignoreRef={outputBtnRef}
            title="Audio output"
            onClose={() => setShowOutputPicker(false)}
            className="min-w-[220px]"
            checkColumn="auto"
            items={[
              ...outputs.map((o) => ({
                label: o.label,
                checked: outputInUse(audioOutput) === o.value,
                onSelect: () => setAudioOutput(o.value),
              })),
            ]}
          />
        )}
      </div>
      </>
      )}
    </>
  )
}
