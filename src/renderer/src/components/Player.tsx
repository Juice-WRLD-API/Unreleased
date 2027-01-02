import { useEffect, useLayoutEffect, useRef, useState, useCallback, Suspense } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  FastForward,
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
  Radio,
  Info,
  SlidersHorizontal,
} from 'lucide-react'
import { pressBack } from '../lib/pressBack'
import { namedOutputs, outputChoices, outputInUse } from '../lib/audioOutputs'
import { useStore, useStorePick } from '../store/useStore'
import type { PlayTrackOpts, QueueFilter } from '../store/queueSlice'
import { useVizStore } from '../store/vizStore'
import * as desktopActions from '../desktop/actions'
import ContextMenu from './ContextMenu'
import { useQuickOpen } from '../store/quickOpenStore'
import { useShortcutsSheet } from '../store/shortcutsStore'
import { eventToCombo, resolveAction, registerHotkeyDispatch } from '../lib/hotkeys'
import { formatDuration } from '../lib/format'
import { takeEqAnchor } from '../lib/eqAnchor'
import { useHostSound } from '../lib/partyEq'
import { coverCrossOrigin, forgetSongById, getSongById, fullCoverUrl, smallCoverUrl, fileStem, apiFileIdToRef } from '../lib/juicewrldApi'
import { trackIdToSongId, showStaffProfile, staffProfileView, isTrusted } from '../lib/userApi'
import { rememberRecentTrack } from '../lib/recentTracks'
import { useCanEdit } from '../hooks/useChannelRoles'
import { toggleRadioFm } from '../hooks/useWrldCore'
import { toFileUrl } from '../lib/fileTypes'
import { IS_IOS, CAN_SET_VOLUME, IS_MOBILE } from '../lib/platform'
import { iosEqKey, iosEqSettings, renderIosEq, type IosEqSettings } from '../lib/iosEqRender'
import { FullTrack, Track } from '../types'
import { openSongPage } from '../lib/songPage'
import { lazyOverlay } from '../lib/lazyView'
import EqualizerPanel from './EqualizerPanel'
import { Sheet } from './mobile/Sheet'
import { useIsMobile } from '../hooks/useIsMobile'
import {
  attachAudioElement, applyAudioEffects, resumeEffectsContext,
  setEffectsOutputDevice, getCurrentPeak, setEffectsChainWanted, EFFECTS_SUPPORTED, fxInUse,
} from '../lib/audioEffects'
import { LibraryTrack } from '../types'
import { clickable } from '../lib/a11y'
import { cachedDonorUrl, donorFileIdFromTrackId, ensureDonorUrl, isDonorStreamUrl } from '../lib/donorPlayback'
import { cachedOfflineUrl, ensureOfflineUrl, getOfflineBlob, isOfflineTrack, markOfflineBroken } from '../lib/offlinePlayback'
import { isSessionEditPlaceholder } from '../lib/sessionEditLinksMirror'
import { automatically, notePlayerSeek } from '../lib/playerIntent'
import { remotePlayer, takeResumeHere, useRemotePlayback } from '../lib/remotePlayback'
import { SessionEditNotFoundError, replaceGoneSessionFile, peekSessionEditFile, sessionEditSongForFile } from '../lib/sessionEditsApi'
import { showPlaybackNotice } from '../lib/playbackNotice'
import { showQueueEndedToast } from '../lib/queueEndedToast'
import PartyBarButton from './PartyBarButton'
import DevicesBarButton, { ElsewhereButton, ElsewhereLine } from './DevicesBarButton'
import CommentsBarButton from './CommentsBarButton'
import WaveformSeek from './WaveformSeek'
import PlaybackNotice from './PlaybackNotice'
import { ensureDonorCover } from '../lib/donorCoverArt'
import { readArt } from '../lib/localLibrary'
import { showAppToast } from '../lib/appToast'
import { clearQueueWithUndo } from '../lib/queueTools'
import { expandToWrld as runWrldExpand, isExpandingToWrld } from '../lib/wrldExpand'
import { API_HOST } from '../lib/apiServers'
import { getStatus, recheck, subscribeStatus, useServiceState } from '../lib/serviceStatus'
import { runLog } from '../lib/runLog'
import { CoverFade, LikePop, SwapIcon, TrackSwap } from './PlayerMotion'
import { PopLayer } from './PopLayer'
import { useLiquidLens } from '../hooks/useLiquidLens'

const PLAYER_LENS = { bezel: 18, strength: 14, coreBlur: 16 }

// Only opened from the "more" button / right-click, so it loads on first use
// instead of riding in the startup bundle with the player itself.
const SongContextMenu = lazyOverlay(() => import('./SongContextMenu'))

type PlayableTrack = { id: string; streamUrl?: string; path: string }

// The song's own file, as it plays without the iOS EQ. A downloaded track
// (offlinePlayback) plays its saved copy, online or not. Donor cloud files
// can't be streamed by URL (the route needs the auth header), so their
// `donor://` marker resolves to a fetched blob URL. Both read as '' while
// that blob is still being read - callers that can wait use
// ensurePlaybackUrl first.
function plainPlaybackUrl(track: PlayableTrack): string {
  // Native downloads (OfflinePlugin) play from their file on the device.
  const offline = useStore.getState().offlineTracks[track.id]
  if (offline?.localPath) return toFileUrl(offline.localPath)
  if (isOfflineTrack(track.id)) return cachedOfflineUrl(track.id) ?? ''
  if (isDonorStreamUrl(track.streamUrl)) return cachedDonorUrl(track.streamUrl) ?? ''
  return track.streamUrl ?? toFileUrl(track.path)
}

function resolvePlaybackUrl(track: PlayableTrack): string {
  if (track.streamUrl && iosEqCurrent?.streamUrl === track.streamUrl) return iosEqCurrent.blobUrl ?? plainPlaybackUrl(track)
  if (iosPrefetch?.blobUrl && iosPrefetch.streamUrl === track.streamUrl) return iosPrefetch.blobUrl
  return plainPlaybackUrl(track)
}

/** True while the track's file still has to be read or fetched before it can
 *  load (resolvePlaybackUrl gives '' for it). */
function playbackPending(track: PlayableTrack): boolean {
  return resolvePlaybackUrl(track) === ''
    && (isOfflineTrack(track.id) || isDonorStreamUrl(track.streamUrl))
}

/** Reads or fetches what playbackPending is waiting on. A saved file that
 *  won't read back falls through to the track's usual source. */
function ensurePlaybackUrl(track: PlayableTrack): Promise<string> {
  const viaSource = (): Promise<string> => isDonorStreamUrl(track.streamUrl)
    ? ensureDonorUrl(track.streamUrl)
    : Promise.resolve(track.streamUrl ?? toFileUrl(track.path))
  if (!isOfflineTrack(track.id)) return viaSource()
  return ensureOfflineUrl(track.id).catch((err) => {
    runLog('playback', `saved copy of ${track.id} unreadable (${String(err)}) - using its usual source`)
    return viaSource()
  })
}

// ── iOS next-song prefetch ───────────────────────────────────────────────────
// iOS advances by swapping the source on the one element it has unlocked (see
// onAudioEnded). That swap silences the page while the new song loads, and a
// backgrounded PWA with nothing audible gets suspended before a network load
// can finish - playback stopped at the end of every song until the app was
// opened, except into songs already played, which load from cache at once.
// So the next song is downloaded whole during the tail of the current one,
// while the page is still alive, and the swap loads it from memory.
// How far from the end of a song that download starts.
const IOS_PREFETCH_S = 90
// Anything bigger than this streams as before rather than sitting in memory.
const IOS_PREFETCH_MAX_BYTES = 150 * 1024 * 1024
// One entry: the upcoming song, then the current one for as long as it plays.
// blobUrl stays null while the download runs and after one that failed (kept
// so the same URL isn't retried on every timeupdate).
// With the equalizer on, the download is also rendered with it (iosEqRender)
// and blobUrl is that render. `source` is the file as downloaded and `eqKey`
// names the settings blobUrl was made with ('' = the file as it is).
let iosPrefetch: { streamUrl: string; blobUrl: string | null; ctrl: AbortController; source: Blob | null; eqKey: string } | null = null

function dropIosPrefetch(): void {
  if (!iosPrefetch) return
  iosPrefetch.ctrl.abort()
  if (iosPrefetch.blobUrl) URL.revokeObjectURL(iosPrefetch.blobUrl)
  iosPrefetch = null
}

function currentIosEq(): IosEqSettings | null {
  return iosEqSettings(useStore.getState())
}

// `loadSource` reads the file from somewhere other than the network (a
// downloaded track's saved copy).
function startIosPrefetch(streamUrl: string, loadSource?: () => Promise<Blob | null>): void {
  if (iosPrefetch?.streamUrl === streamUrl) return
  // The entry being replaced is usually the song that's playing right now (it
  // was reached through this prefetch). Dropping it revokes the blob URL the
  // element is still reading from: Safari then runs out of data partway
  // through the tail and the native loop wraps early, which reads as the song
  // ending - a skip somewhere in its last 90 seconds. Hand that copy to
  // iosEqCurrent instead, which holds it until the song changes.
  const held = iosPrefetch
  if (held?.blobUrl && held.streamUrl === useStore.getState().currentTrack?.streamUrl
    && iosEqCurrent?.streamUrl !== held.streamUrl) {
    setIosEqCurrent({ streamUrl: held.streamUrl, source: held.source, blobUrl: held.blobUrl, eqKey: held.eqKey })
    iosPrefetch = null
  }
  dropIosPrefetch()
  const eq = currentIosEq()
  const entry: NonNullable<typeof iosPrefetch> = { streamUrl, blobUrl: null, ctrl: new AbortController(), source: null, eqKey: iosEqKey(eq) }
  iosPrefetch = entry
  void (async () => {
    try {
      let blob: Blob
      if (loadSource) {
        const saved = await loadSource()
        if (!saved || saved.size > IOS_PREFETCH_MAX_BYTES) return
        blob = saved
      } else {
        const res = await fetch(streamUrl, { signal: entry.ctrl.signal })
        if (!res.ok || Number(res.headers.get('Content-Length') ?? 0) > IOS_PREFETCH_MAX_BYTES) {
          entry.ctrl.abort()
          return
        }
        blob = await res.blob()
      }
      if (iosPrefetch !== entry) return
      entry.source = blob
      let playable: Blob | null = null
      if (eq) {
        try {
          playable = await renderIosEq(blob, eq, entry.ctrl.signal)
        } catch (err) {
          // Plays without the EQ; the sync effect retries once it's current.
          entry.eqKey = ''
          if (iosPrefetch === entry) runLog('playback', `iOS EQ render of the next song failed: ${String(err)}`)
        }
        if (iosPrefetch !== entry) return
      }
      if (!playable) {
        // A blob URL has no file extension to sniff, so Safari only plays it
        // when the server named a type it knows.
        const type = blob.type.split(';')[0].trim()
        if (!type || document.createElement('audio').canPlayType(type) === '') return
        playable = blob
      }
      entry.blobUrl = URL.createObjectURL(playable)
    } catch { /* the song streams from the network as before */ }
  })()
}

// ── iOS equalizer for the song that's playing ────────────────────────────────
// A song reached through the prefetch above arrives already rendered. This
// covers the rest: a song started by hand, and settings changed mid-song. It
// holds what the current song should play instead of its stream - a render,
// or null for the stream itself (EQ switched off, or a render that failed and
// isn't worth retrying until the settings change).
let iosEqCurrent: { streamUrl: string; source: Blob | null; blobUrl: string | null; eqKey: string } | null = null
// Bumped by every sync and drop, so an older render finishing late is ignored.
let iosEqJob = 0

function setIosEqCurrent(next: typeof iosEqCurrent): void {
  if (iosEqCurrent?.blobUrl && iosEqCurrent.blobUrl !== next?.blobUrl) URL.revokeObjectURL(iosEqCurrent.blobUrl)
  iosEqCurrent = next
}

function dropIosEqCurrent(): void {
  iosEqJob++
  setIosEqCurrent(null)
}

// Brings what `streamUrl` resolves to in line with the EQ settings. Resolves
// true when resolvePlaybackUrl now answers differently for it, i.e. the
// element playing it should be swapped over.
async function syncIosEq(track: PlayableTrack & { streamUrl: string }): Promise<boolean> {
  const { streamUrl } = track
  const job = ++iosEqJob
  const eq = currentIosEq()
  const key = iosEqKey(eq)
  // An upcoming song rendered under other settings: dropped, and the next
  // timeupdate in the tail fetches it again.
  if (iosPrefetch && iosPrefetch.streamUrl !== streamUrl && iosPrefetch.eqKey !== key) dropIosPrefetch()
  const pre = iosPrefetch?.streamUrl === streamUrl && iosPrefetch.blobUrl ? iosPrefetch : null
  const mine = iosEqCurrent?.streamUrl === streamUrl ? iosEqCurrent : null
  if ((mine ? mine.eqKey : pre ? pre.eqKey : '') === key) return false
  // The prefetched copy is already what's wanted - fall back to it.
  if (pre?.eqKey === key) { setIosEqCurrent(null); return true }
  let source = mine?.source ?? pre?.source ?? null
  if (!eq) { setIosEqCurrent({ streamUrl, source, blobUrl: null, eqKey: key }); return true }
  let blobUrl: string | null = null
  try {
    // A downloaded song renders from its saved copy - no network needed.
    if (!source && isOfflineTrack(track.id)) source = await getOfflineBlob(track.id).catch(() => null)
    if (source && source.size > IOS_PREFETCH_MAX_BYTES) throw new Error('file too large to render')
    if (!source) {
      const res = await fetch(streamUrl)
      if (!res.ok || Number(res.headers.get('Content-Length') ?? 0) > IOS_PREFETCH_MAX_BYTES) throw new Error(`HTTP ${res.status}`)
      source = await res.blob()
    }
    const rendered = await renderIosEq(source, eq)
    if (job !== iosEqJob) return false
    blobUrl = URL.createObjectURL(rendered)
  } catch (err) {
    if (job !== iosEqJob) return false
    runLog('playback', `iOS EQ render failed: ${String(err)}`)
  }
  const was = resolvePlaybackUrl(track)
  setIosEqCurrent({ streamUrl, source, blobUrl, eqKey: key })
  return resolvePlaybackUrl(track) !== was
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
// `reason` finishes the stop toast ("couldn't be played (reason)"); `detail`
// goes to the run log.
type SourceVerdict = 'down' | 'playable' | 'broken'
interface SourceProbe { verdict: SourceVerdict; reason: string; detail: string; gone?: boolean }
// A probe that hasn't answered by now counts as no answer: a request on a
// dropped connection can hang for minutes instead of failing.
const PROBE_TIMEOUT_MS = 10000
async function probeSource(url: string): Promise<SourceProbe> {
  if (!/^https?:/.test(url)) {
    return { verdict: 'broken', reason: "the player couldn't open them", detail: `no way to check a ${url.split(':')[0] || 'blank'} source` }
  }
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS)
  try {
    const res = await fetch(url, { headers: { Range: 'bytes=0-1' }, cache: 'no-store', signal: ctrl.signal })
    void res.body?.cancel().catch(() => {})
    if (res.status >= 500 || res.status === 429) return { verdict: 'down', reason: `the server is having trouble: HTTP ${res.status}`, detail: `HTTP ${res.status}` }
    if (!res.ok) return { verdict: 'broken', reason: `the server refused them: HTTP ${res.status}`, detail: `HTTP ${res.status}`, gone: res.status === 404 }
    const type = res.headers.get('Content-Type')?.split(';')[0].trim() ?? ''
    if (!type || document.createElement('audio').canPlayType(type) === '') {
      return {
        verdict: 'broken',
        reason: `the server didn't send audio: ${type || 'no type'}`,
        detail: `HTTP ${res.status} ${type || 'no Content-Type'}`,
      }
    }
    return { verdict: 'playable', reason: "they couldn't be decoded", detail: `HTTP ${res.status} ${type}` }
  } catch (e) {
    const detail = ctrl.signal.aborted ? `no answer in ${PROBE_TIMEOUT_MS / 1000}s` : String(e)
    return { verdict: 'down', reason: "the server couldn't be reached", detail }
  } finally {
    clearTimeout(timer)
  }
}

// For the run log: what a media element failed on, in words.
function describeMediaError(err: MediaError | null): string {
  if (!err) return 'no media error'
  const kind = ['', 'aborted', 'network', 'decode', 'unsupported source'][err.code] ?? 'unknown'
  return `MediaError ${err.code} (${kind})${err.message ? `: ${err.message}` : ''}`
}

function describeSource(url: string): string {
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
// attempt counter - otherwise a stream that plays half a second and dies each
// time would retry forever.
const RECOVERY_SETTLE_MS = 10000
// Ceiling on consecutively skipped unplayable tracks, so an API outage that
// 404s everything stops the queue instead of racing through it.
const MAX_CONSECUTIVE_SKIPS = 3
// How far from the end of a song the next one starts loading into the spare
// slot for the mobile handoff (see preloadHandoff). Long enough to buffer its
// start on a slow connection, short enough that a skip wastes little data.
const HANDOFF_PRELOAD_S = 30

let _seek: ((t: number) => void) | null = null
let _getAudioDuration: (() => number) | null = null
let _getAudioCurrentTime: (() => number) | null = null
let _getAudioTrackId: (() => string | null) | null = null
let _transport: { next: () => void; previous: () => void } | null = null
export function seekAudio(t: number): void { _seek?.(t); notePlayerSeek() }
// Views with their own transport buttons (WRLD) route through here so they share
// the Player's restart, crossfade and repeat-one handling instead of calling the
// queue directly.
export function runPlayerCommand(cmd: 'next' | 'previous'): void { _transport?.[cmd]() }
export function getAudioDuration(): number { return _getAudioDuration?.() ?? 0 }
// "Loading" = the app wants to play but the active slot isn't producing sound
// yet (fetching, buffering or seeking). Lives outside the Player so WRLD's
// scrubber can show the same sweep as the bars here.
export const usePlayerLoading = create<{ on: boolean }>(() => ({ on: false }))
// Live audio.currentTime, not the Zustand-stored value (which only updates on
// the native 'timeupdate' event, ~4x/sec) - used to drive smooth per-frame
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
// Module-level, not a ref: dedupes the /songs/{id}/ fetch below across a
// synchronous double-invoke of its effect (React StrictMode's dev-only
// mount→cleanup→mount), where both invocations' closures still see the same
// pre-update `currentTrackFull` state.
let lyricsFetchInFlight: number | null = null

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
  onTouchCancel?: () => void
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

// Media Session position state - for the lock screen / OS seek bar.
function MediaSessionPosition({ active, playbackSpeed }: { active: boolean; playbackSpeed: number }): null {
  const currentTime = useStore((s) => s.currentTime)
  const trackId = useStore((s) => s.currentTrack?.id)
  const loading = usePlayerLoading((s) => s.on)
  const fm = useStore((s) => s.radioFmActive)
  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    if (!active) return
    const duration = getAudioDuration()
    // The OS advances the bar on its own from the last reported position and
    // rate, with no way to report "stalled" (a zero rate throws). So while the
    // song is loading or rebuffering - or a new one has no duration yet and
    // the previous song's state would keep running - withdraw the state; the
    // bar then follows the element itself, which isn't moving.
    // Same for 999 FM: a live stream has no position, and the paused queue
    // song's last report would otherwise run on underneath it.
    if (fm || loading || !duration || isNaN(duration)) {
      try { navigator.mediaSession.setPositionState() } catch {/* ignore */}
      return
    }
    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: playbackSpeed,
        position:     Math.min(currentTime, duration),
      })
    } catch {/* ignore */}
  }, [currentTime, playbackSpeed, active, loading, trackId, fm])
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
    crossfadeEnabled: requestedCrossfade,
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
    playNext, account, setPendingEditorSongId } = useStorePick('currentTrack', 'currentTrackFull', 'isPlaying', 'volume', 'shuffle', 'repeat', 'setIsPlaying', 'setVolume', 'setProgress', 'setCurrentTime', 'setCurrentTrackFull', 'toggleShuffle', 'toggleRepeat', 'setRepeat', 'nextTrack', 'prevTrack', 'setShowNowPlaying', 'showNowPlaying', 'showQueue', 'setShowQueue', 'queue', 'queueIndex', 'crossfadeEnabled', 'crossfadeDuration', 'sleepTimerEnd', 'setSleepTimer', 'audioOutput', 'setAudioOutput', 'playbackSpeed', 'setPlaybackSpeed', 'likedTrackIds', 'toggleLike', 'setActiveView', 'activeView', 'playNext', 'account', 'setPendingEditorSongId')
  const canEditSong = useCanEdit()
  // iOS ignores element volume and suspends RAF while locked, so its two-slot
  // fade cannot provide a reliable background transition.
  const crossfadeEnabled = requestedCrossfade && !IS_IOS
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
  const { eqEnabled, eqGains, eqBalance, eqMono, eqBoost, skipSilence } = useStorePick('eqEnabled', 'eqGains', 'eqBalance', 'eqMono', 'eqBoost', 'skipSilence')
  const { reverbEnabled, reverbMix, reverbDecay, pitchShift, audioFx } = useStorePick('reverbEnabled', 'reverbMix', 'reverbDecay', 'pitchShift', 'audioFx')
  const { abLoopStart, abLoopEnd, setAbLoopPoint, clearAbLoop } = useStorePick('abLoopStart', 'abLoopEnd', 'setAbLoopPoint', 'clearAbLoop')

  // Tooltips for the two transport toggles. They state the mode the control is
  // currently in rather than the one clicking would switch to, matching how the
  // icons themselves read (accent-tinted = on), and they double as the
  // accessible name since these buttons are icon-only. The mobile and desktop
  // transports both render them, so they live here rather than inline twice.
  const shuffleTitle = shuffle ? 'Shuffle: on' : 'Shuffle: off'
  const repeatTitle = repeat === 'one' ? 'Repeat: this song' : repeat === 'all' ? 'Repeat: queue' : 'Repeat: off'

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
  // media - which is what made a slowed/pitched track silently revert to 1x
  // partway through a playlist until some setting was toggled.
  const handleLoadedMetadata = (e: React.SyntheticEvent<HTMLAudioElement>): void => {
    const audio = e.currentTarget
    loopPositions.delete(audio)
    applyRate(audio)
    if (audio === getActive() && resumeTrackId.current) {
      const state = useStore.getState()
      if (state.currentTrack?.id === resumeTrackId.current) {
        const duration = Number.isFinite(audio.duration) ? audio.duration : state.currentTrack.duration
        const time = duration > 0 ? Math.min(state.currentTime, Math.max(0, duration - 0.1)) : state.currentTime
        try { seekSlot(audio, time) } catch { return }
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

  // Two audio slots - ping-pong between them for crossfade
  const slotA = useRef<HTMLAudioElement>(null)
  const slotB = useRef<HTMLAudioElement>(null)
  const activeSlot = useRef<'A' | 'B'>('A')
  const loopPositions = useRef(new WeakMap<HTMLAudioElement, { src: string; time: number }>()).current
  const observeNativeLoop = (audio: HTMLAudioElement): boolean => {
    const previous = loopPositions.get(audio)
    loopPositions.set(audio, { src: audio.src, time: audio.currentTime })
    // A wrap lands near zero from near the end. Safari's clock can also step
    // back a few milliseconds after a rebuffer or an audio route change, and
    // that must not count as the song ending.
    return !!(audio.loop && previous?.src === audio.src && previous.time - audio.currentTime > 0.5)
  }
  // Explicit seeks must not look like the browser wrapping a native loop.
  const seekSlot = (audio: HTMLAudioElement, time: number): void => {
    loopPositions.delete(audio)
    audio.currentTime = time
  }

  // Seek drag buffering - only commit audio.currentTime on mouse release
  const [seekDrag, setSeekDrag] = useState<number | null>(null)

  // Whether the active slot has actually loaded the current track (metadata
  // received) - gates preloading the next queue track so it doesn't compete
  // with the current track's own fetch for bandwidth.
  const [currentTrackReady, setCurrentTrackReady] = useState(false)

  const canCrossfade = crossfadeEnabled && CAN_SET_VOLUME

  // Crossfade state (all refs - no re-renders needed)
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
  // The next song, put on the element as the last one ended. The load effect
  // that would say so can wait until a locked phone is opened.
  const handedTrackId = useRef<string | null>(null)

  // Pause-fade ramp ("smooth fade when pausing" setting)
  const pauseFadeRaf = useRef<number | null>(null)
  // Timer backstop for the pause-fade's final audio.pause(). requestAnimationFrame
  // is frozen while the window is hidden/occluded, so if the user pauses and
  // immediately switches tabs/apps the RAF ramp never reaches its end and the
  // audio would keep playing. A timer still fires in the background - use it to
  // guarantee the element actually pauses.
  const pauseFadeTimer = useRef<number | null>(null)
  // The current ramp's finalize(). Held in a ref so a visibilitychange handler
  // can snap the ramp to its end state the moment the window hides - RAF is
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
  // there too - picking a random index here (as this used to) could crossfade
  // into already-played history and desync from what nextTrack() would play.
  const computeNextIdx = (): number => {
    if (queue.length === 0) return -1
    if (repeat === 'one') return queueIndex
    const next = queueIndex + 1
    if (next >= queue.length) return repeat === 'all' ? 0 : -1
    return next
  }

  // Preload next track into inactive slot - only when crossfade is on: the
  // inactive slot is never played otherwise, so preloading just streamed data
  // that got thrown away on every track change. Shuffle queues are
  // pre-shuffled, so the next track is deterministic (queueIndex + 1) there
  // too. Radio's next track lives in radioNext, not the queue - nothing to
  // preload from here.
  // Gated on currentTrackReady: starting this fetch before the current track
  // has loaded would fight it for bandwidth, which is exactly backwards -
  // the song actually playing should never be starved for one that's just
  // getting a head start.
  useEffect(() => {
    if (!canCrossfade || radioMode || !isPlaying || queue.length === 0 || cfActive.current || !currentTrackReady || remotePlayer()) return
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
    if (playbackPending(nextTrackData)) {
      // Not fetched (or read from the device) yet: get it, then load it into
      // the spare slot if it's still the upcoming track.
      void ensurePlaybackUrl(nextTrackData).then((u) => {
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
    // Preloaded slots inherit the current rate too - the loadedmetadata
    // handler re-asserts it once this load settles.
    applyRate(na)
  }, [queue, queueIndex, isPlaying, repeat, canCrossfade, radioMode, currentTrackReady])

  // Crossfade is the only reason to keep a speculative second media request.
  // Turning it off aborts that one inactive target while leaving pauses alone,
  // so resuming playback does not download the same next song again.
  useEffect(() => {
    if (canCrossfade) return
    cancelCF()
    const na = getNext()
    if (!na) return
    na.pause()
    na.removeAttribute('src')
    na.load()
    na.volume = 0
  }, [canCrossfade])

  // ── Mobile handoff ─────────────────────────────────────────────────────────
  // Without crossfade, the next song normally starts by loading it into the
  // slot that just finished - from the network, after the music has already
  // stopped. A phone with its screen off doesn't wait for that download: once
  // nothing is audible the OS throttles or suspends the page, the load never
  // completes, and playback stops at the end of the song until the app is
  // opened again. So on mobile the next song loads into the spare slot during
  // the last stretch of this one, and playback hands over to it the moment
  // this one ends, from data that's already there.
  const handoffActive = (): boolean => IS_MOBILE && !IS_IOS && !useStore.getState().crossfadeEnabled

  // The song nextTrack() will move to, when that's knowable ahead of time.
  const upcomingTrack = (): Track | null => {
    const { queue, queueIndex, repeat, shuffle, radioMode, radioNext } = useStore.getState()
    if (radioMode) return queueIndex < queue.length - 1 ? queue[queueIndex + 1] : radioNext
    if (repeat === 'one') return null  // replays in the same slot
    if (queueIndex + 1 < queue.length) return queue[queueIndex + 1]
    // Wrapping round: shuffle reshuffles first, so only plain repeat-all knows.
    return repeat === 'all' && !shuffle ? queue[0] ?? null : null
  }

  const preloadHandoff = (): void => {
    const next = upcomingTrack()
    const spare = getNext()
    if (!next || !spare || next.id === useStore.getState().currentTrack?.id) return
    // Empty for a donor file not downloaded yet, or a saved file not read
    // yet: start reading it, and the next tick loads it.
    const url = resolvePlaybackUrl(next)
    if (!url && playbackPending(next)) { void ensurePlaybackUrl(next).catch(() => {}); return }
    if (!url || spare.getAttribute('src') === url) return
    // preload="none" would leave it waiting for play() like the active slot
    // (see pendingPlays); this one has to load while it waits.
    spare.preload = 'auto'
    spare.src = url
    applyRate(spare)
  }

  // iOS counterpart of the handoff: same timing, but into memory rather than
  // the spare slot (see iosPrefetch).
  const prefetchNextForIos = (): void => {
    const next = upcomingTrack()
    const { currentTrack: current, offlineTracks } = useStore.getState()
    const url = next?.streamUrl
    if (!next || !url || next.id === current?.id || url === current?.streamUrl) return
    if (offlineTracks[next.id]?.localPath) return
    if (isOfflineTrack(next.id)) {
      // Saved on the device: have its blob URL ready for the swap at the end
      // of this song (onAudioEnded can't wait for a read). With the EQ on,
      // render it from the saved copy too, as a streamed song would be.
      void ensureOfflineUrl(next.id).catch(() => {})
      if (currentIosEq() && /^https?:/.test(url)) startIosPrefetch(url, () => getOfflineBlob(next.id))
      return
    }
    if (isDonorStreamUrl(url)) { void ensureDonorUrl(url).catch(() => {}); return }
    if (/^https?:/.test(url)) startIosPrefetch(url)
  }

  // Moves playback onto the spare slot if it already holds `next`. Called
  // between nextTrack() and the render it causes, so the load effect finds
  // skipNextLoadUrl set and leaves the slots alone.
  const handOffToSpare = (next: Track): void => {
    const spare = getNext()
    const finished = getActive()
    const url = resolvePlaybackUrl(next)
    if (!spare || !finished || !url || !handoffActive() || spare.getAttribute('src') !== url
      || spare.error || spare.readyState < HTMLMediaElement.HAVE_METADATA) return
    activeSlot.current = activeSlot.current === 'A' ? 'B' : 'A'
    skipNextLoadUrl.current = url
    handedTrackId.current = next.id
    spare.volume = volumeRef.current
    applyRate(spare)
    playSlot(spare, (err) => {
      const name = (err as DOMException | null)?.name
      if (name !== 'NotAllowedError') { if (name !== 'AbortError') console.error(err); return }
      // An element-specific autoplay refusal: fall back to the active slot.
      if (getActive() !== spare || useStore.getState().currentTrack?.id !== next.id) return
      console.warn('Handoff to the preloaded slot was refused - loading the next song the usual way')
      activeSlot.current = activeSlot.current === 'A' ? 'B' : 'A'
      spare.removeAttribute('src')
      spare.load()
      finished.src = url
      finished.volume = volumeRef.current
      applyRate(finished)
      if (useStore.getState().isPlaying) playSlot(finished)
    })
  }

  // Route both slots through the shared Web Audio effects chain (EQ, balance,
  // mono, silence detection). Elements keep their own volume/rate handling.
  //
  // On mobile the chain only gets built once an effect is actually switched on
  // (see setEffectsChainWanted): routing a media element through Web Audio is
  // what makes background playback fragile there, and the overwhelming
  // majority of listeners never touch the EQ - no reason to make them pay for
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
      try { seekSlot(audio, target) } catch { /* recovery will apply it once seekable */ }
      setCurrentTime(target)
      const dur = isFinite(audio.duration) ? audio.duration : (useStore.getState().currentTrack?.duration || 0)
      if (dur > 0) setProgress(Math.min(target / dur, 1))
    }
    _getAudioDuration = () => remotePlayer()?.duration() ?? getActive()?.duration ?? 0
    _getAudioCurrentTime = () => remotePlayer()?.position() ?? (resumeTrackId.current ? useStore.getState().currentTime : getActive()?.currentTime ?? 0)
    _getAudioTrackId = () => remotePlayer() ? useStore.getState().currentTrack?.id ?? null : handedTrackId.current ?? loadedTrackId.current
    return () => { _seek = null; _getAudioDuration = null; _getAudioCurrentTime = null; _getAudioTrackId = null }
  }, []) // stable - only depends on refs

  // Load full metadata when track changes or currentTrackFull is cleared
  useEffect(() => {
    if (!currentTrack) return
    if (currentTrackFull) return  // already populated - skip
    // Guard against stale async responses: if the track changes again before
    // a fetch resolves, that response must not overwrite the new track's
    // metadata (this is what caused a finished song's metadata to bleed
    // into the next one).
    const trackId = currentTrack.id
    const offline = useStore.getState().offlineTracks[trackId]
    const isStale = (): boolean => useStore.getState().currentTrack?.id !== trackId
    // Build synthetic FullTrack immediately so cover art + artist show
    const synthetic: FullTrack = {
      ...currentTrack,
      albumArt: currentTrack.imageUrl ?? null,
      lyrics: offline?.lyrics ?? null,
      syncedLyrics: offline?.syncedLyrics ?? null,
      producer: null,
      notes: null,
      ext: '',
    }
    setCurrentTrackFull(synthetic)
    if (currentTrack.hasAlbumArt && !synthetic.albumArt) {
      void readArt(currentTrack.path).then((art) => {
        if (art && !isStale()) setCurrentTrackFull({ ...synthetic, albumArt: art })
      })
    }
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
    if (songId != null && !offline) {
      // Serve from session cache to avoid re-hitting /songs/ when replaying
      // or revisiting a song.
      const cached = lyricsCache.get(songId)
      if (cached && Date.now() - cached.ts < LYRICS_CACHE_TTL_MS) {
        setCurrentTrackFull({ ...synthetic, lyrics: cached.lyrics, syncedLyrics: cached.syncedLyrics })
      } else if (lyricsFetchInFlight !== songId) {
        // Flagged pending so WRLD's layout doesn't read the still-null
        // lyrics as "this song has none" and snap to the centered,
        // no-lyrics arrangement before the fetch below has a chance to say
        // otherwise.
        setCurrentTrackFull({ ...synthetic, lyricsPending: true })
        lyricsFetchInFlight = songId
        getSongById(songId)
          .then((song) => {
            const syncedLyrics = song.synced_lyrics || null
            const lyrics = song.lyrics || null
            lyricsCache.set(songId, { lyrics, syncedLyrics, ts: Date.now() })
            if (isStale()) return
            setCurrentTrackFull({ ...synthetic, lyrics, syncedLyrics })
          })
          .catch(() => { if (!isStale()) setCurrentTrackFull(synthetic) /* no network - treat as no lyrics */ })
      }
    }
  }, [currentTrack?.id, currentTrackFull])

  // Load audio into active slot when track changes
  useEffect(() => {
    const audio = getActive()
    if (resumeTrackId.current !== currentTrack?.id) resumeTrackId.current = null
    // A prefetched song is kept only while it's the one playing. One still
    // downloading when its song starts is dropped too, so the source this
    // track resolves to can't change under it mid-play.
    if (iosPrefetch && (iosPrefetch.streamUrl !== currentTrack?.streamUrl || !iosPrefetch.blobUrl)) dropIosPrefetch()
    if (iosEqCurrent && iosEqCurrent.streamUrl !== currentTrack?.streamUrl) dropIosEqCurrent()
    handedTrackId.current = null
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
      // Crossfade or the mobile handoff just swapped - audio already playing
      // on active slot, and it was the preload target this same track just
      // finished loading as.
      skipNextLoadUrl.current = null
      loadedTrackId.current = currentTrack.id
      audio.volume = volumeRef.current
      // This slot was loaded by the crossfade preload, which never ran the
      // rate setup below - apply it now or the faded-in track plays at 1x.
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
    // Offline, with downloads in the queue: a song that needs the network
    // can't play, so move on to the next one that's saved, the way a
    // downloads-only player would. (With nothing downloaded, the usual
    // offline handling stops playback instead.)
    if (isPlaying && navigator.onLine === false && !isOfflineTrack(currentTrack.id)
      && (isDonorStreamUrl(currentTrack.streamUrl) || /^https?:/.test(currentTrack.streamUrl ?? ''))
      && useStore.getState().queue.some((t) => isOfflineTrack(t.id))) {
      runLog('playback', `offline: skipping "${currentTrack.title}" (${currentTrack.id}), not downloaded`)
      loadedTrackId.current = null
      automatically('failed', () => { if (!nextTrack()) setIsPlaying(false) })
      return
    }
    loadedTrackId.current = currentTrack.id

    // Donor cloud files can't be streamed by URL (the route needs the auth
    // header), and a downloaded track's saved copy has to be read from the
    // device first - get the blob, then load it once it's ready.
    if (playbackPending(currentTrack)) {
      const trackId = currentTrack.id
      const { streamUrl, title } = currentTrack
      setCurrentTrackReady(false)
      cancelCF()
      cancelPauseFade()
      // Stop the previous track while the file downloads.
      audio.removeAttribute('src')
      audio.load()
      ensurePlaybackUrl(currentTrack).then((url) => {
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

    // Reassigning `.src` restarts the fetch even when the URL is unchanged -
    // guard against a redundant re-run of this effect (e.g. React StrictMode's
    // deliberate double-invoke in dev) firing a second network request for
    // the same track.
    // (sameMediaSrc: on iOS onAudioEnded has already loaded this URL, and
    // `.src` reads back normalized - a raw compare restarted that load.)
    if (sameMediaSrc(audio.src, fileUrl)) return

    setCurrentTrackReady(false)
    // A different track just started loading - any in-flight preload of an
    // upcoming queue track was fetched for the old "next", not this one.
    // Abort it now instead of leaving it to compete with this track's own
    // load for bandwidth; the preload effect below will kick off a fresh one
    // once this track is ready and the real next track is known.
    const na = getNext()
    if (na && na.src) { na.removeAttribute('src'); na.load() }

    cancelCF()
    cancelPauseFade()
    audio.src = fileUrl
    audio.volume = volumeRef.current
    applyRate(audio)
    if (isPlaying) playSlot(audio)
  }, [currentTrack?.id, versionHeld, remoteOn])

  // Rotate suggested covers (when the setting is on and the song has no cover
  // the user set). Keyed on the track id rather than the play-credit threshold
  // so the cover is picked as the song starts and then holds for the whole
  // play - advancing mid-song would swap the art out from under the user.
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
    // hidden (mini player, tray, another tab in front) can't animate - RAF is
    // frozen - so skip the fade and apply the end state instantly instead of
    // starting a ramp that would sit stuck at the wrong volume until a
    // throttled timer catches up.
    // iOS Safari also ignores HTMLMediaElement.volume entirely (it's pinned to
    // the hardware volume buttons), so a ramp there would just no-op every
    // frame and pause would still snap silent/loud instantly - skip it rather
    // than run a fade that can never be heard.
    const smoothFade = useStore.getState().pauseFadeEnabled && !cfActive.current
      && document.visibilityState === 'visible' && CAN_SET_VOLUME
    // Autoplay policy can leave the effects AudioContext suspended until a
    // gesture - kick it on every play so audio never routes into a dead graph.
    if (isPlaying) resumeEffectsContext()
    if (isPlaying) {
      if (smoothFade) {
        // Ramp back up - from 0 on a normal resume, or from wherever a
        // still-running fade-out left the volume when it got cancelled above.
        const from = audio.paused ? 0 : audio.volume
        audio.volume = from
        playSlot(audio)
        const startTime = performance.now()
        // Land the ramp at full volume - from the RAF ramp completing, or from
        // the timer backstop below. RAF is frozen while this window is hidden/
        // occluded, so a resume triggered remotely (mini player or tray with
        // the main window minimized) would otherwise start playback with the
        // volume stuck at the 0 set above - the song "plays" silently.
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
      // same tick) can clear cfActive before this effect runs - so relying on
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
        // Finalize the pause. Runs from whichever fires first - the RAF ramp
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
  // Mobile networks drop connections mid-song constantly - a wifi/cellular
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
  // When the current run of failed reloads began (RECOVERY_WINDOW_MS).
  const recoveryStartedAt  = useRef(0)
  // The server probe in flight once the quick reloads are spent; holds off
  // further recovery until it answers. Cleared on track change, which makes
  // the old probe's answer a no-op.
  const recoveryProbe      = useRef<object | null>(null)
  // Last observed playhead position and when it was observed - the pair that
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

  // Reloads `audio` with `url` after `delay` and resumes where it stopped,
  // unless playback has moved on by then.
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
          try { seekSlot(a, latestResumeAt) } catch { /* not seekable yet */ }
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
      // With preload="none", load() on its own fetches nothing -
      // not even the metadata onReady waits for (WebKit holds the load until
      // play()). Every reload then sat idle until the watchdog's next tick
      // happened to call play(), and a phone with its screen off may never
      // run that tick, so the music just stayed stopped. Ask for playback
      // now; onReady still restores the position once the metadata is in.
      playSlot(a, () => {})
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

  // Points the active slot at another copy of the song it's playing (its EQ
  // render, or back to the plain file) and carries on from the same position.
  // Same shape as a recovery reload, including the timeupdate quarantine that
  // keeps the progress bar from snapping to zero while the copy loads.
  const swapActiveSource = (url: string): void => {
    const a = getActive()
    const trackId = useStore.getState().currentTrack?.id
    if (!a || !trackId || cfActive.current || remotePlayer() || sameMediaSrc(a.src, url)) return
    recoveryResumeAt.current = a.currentTime
    clearRecoveryTimer()
    const generation = ++recoveryGeneration.current
    const onReady = (): void => {
      a.removeEventListener('loadedmetadata', onReady)
      if (recoveryLoading.current?.audio === a && recoveryLoading.current.generation === generation) recoveryLoading.current = null
      const latest = useStore.getState()
      if (latest.currentTrack?.id !== trackId || getActive() !== a || recoveryGeneration.current !== generation) return
      const resumeAt = recoveryResumeAt.current
      if (resumeAt > 0 && isFinite(a.duration) && resumeAt < a.duration) {
        try { seekSlot(a, resumeAt) } catch { /* not seekable yet */ }
      }
      applyRate(a)
      a.volume = volumeRef.current
      if (latest.isPlaying) playSlot(a, () => {})
    }
    a.addEventListener('loadedmetadata', onReady)
    recoveryLoading.current = { audio: a, generation }
    a.src = url
    a.load()
    if (useStore.getState().isPlaying) playSlot(a, () => {})
    lastProgressAt.current = Date.now()
  }

  // iOS equalizer: keep the playing song on a copy rendered with the current
  // settings (see iosEqRender). Runs when the song or the settings change,
  // after a pause so a fader drag renders once rather than on every step.
  // Only while the app is on screen - a source swap in the background is the
  // very thing that can end playback there - so one that comes due while
  // hidden waits for the app to be opened.
  const iosEqSig = IS_IOS ? iosEqKey(iosEqSettings({ eqEnabled, eqGains, audioFx })) : ''
  useEffect(() => {
    const trackId = currentTrack?.id
    const streamUrl = currentTrack?.streamUrl
    if (!IS_IOS || radioFmActive || !trackId || !streamUrl || !/^https?:/.test(streamUrl)) return
    if (useStore.getState().offlineTracks[trackId]?.localPath) return
    let timer: number | null = null
    const run = (): void => {
      timer = null
      if (document.visibilityState !== 'visible' || remotePlayer()) return
      void syncIosEq({ id: trackId, path: currentTrack?.path ?? '', streamUrl }).then((changed) => {
        const track = useStore.getState().currentTrack
        if (!changed || !track || track.id !== trackId) return
        const url = resolvePlaybackUrl(track)
        if (url) swapActiveSource(url)
      })
    }
    const schedule = (): void => {
      if (timer != null) clearTimeout(timer)
      timer = window.setTimeout(run, 400)
    }
    schedule()
    document.addEventListener('visibilitychange', schedule)
    return () => {
      if (timer != null) clearTimeout(timer)
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [currentTrack?.id, currentTrack?.streamUrl, iosEqSig, radioFmActive, remoteOn])

  // A source the browser can't play at all - a 404, a codec it doesn't
  // support - will never come back on retry, and stopping dead in the middle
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
    const { currentTrack: track, isPlaying: playing } = useStore.getState()
    runLog('playback', `error on "${track?.title}" (${track?.id}) in ${slot}: ${describeMediaError(err)}, ${describeSource(src)}`)
    // The prefetched copy wouldn't play - go back to streaming this song.
    // Likewise for an EQ render: keep its entry, minus the render, so the
    // same settings aren't rendered again for this song.
    const eqRenderFailed = !!iosEqCurrent?.blobUrl && src === iosEqCurrent.blobUrl && track?.streamUrl === iosEqCurrent.streamUrl
    if (track?.streamUrl && (eqRenderFailed
      || (iosPrefetch?.blobUrl && src === iosPrefetch.blobUrl && track.streamUrl === iosPrefetch.streamUrl))) {
      if (eqRenderFailed && iosEqCurrent) setIosEqCurrent({ ...iosEqCurrent, blobUrl: null })
      else dropIosPrefetch()
      audio.src = track.streamUrl
      audio.load()
      audio.volume = volumeRef.current
      applyRate(audio)
      if (playing) playSlot(audio)
      return
    }
    // A downloaded track's saved copy wouldn't play: fall back to its usual
    // source rather than judging the song by a bad file on this device.
    if (track && src.startsWith('blob:') && isOfflineTrack(track.id) && src === cachedOfflineUrl(track.id)) {
      runLog('playback', `saved copy of "${track.title}" (${track.id}) won't play: ${describeMediaError(err)} - using its usual source`)
      markOfflineBroken(track.id)
      void ensurePlaybackUrl(track).then((url) => {
        if (remotePlayer() || getActive() !== audio || useStore.getState().currentTrack?.id !== track.id) return
        audio.src = url
        audio.load()
        audio.volume = volumeRef.current
        applyRate(audio)
        if (useStore.getState().isPlaying) playSlot(audio)
      }).catch(() => {
        if (useStore.getState().isPlaying && useStore.getState().currentTrack?.id === track.id) skipUnplayableTrack("their files couldn't be loaded", `saved copy and source both failed for ${track.id}`)
      })
      return
    }
    if (!playing) return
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
        if (result.verdict !== 'broken') {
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
  // OS means it - stop fighting and let the UI say so.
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
    // iOS doesn't pause a bare element spuriously: a pause the app didn't ask
    // for is the system taking audio for a phone call, Siri, another app, or
    // unplugged headphones. Nudging it back played the song over the call, so
    // yield at once. When iOS hands audio back it resumes the element itself,
    // and handleAudioPlaying follows. (Still-paused check: a source swap's
    // own pause event arrives after play() has already been requested.)
    if (IS_IOS) {
      if (audio.paused) setIsPlaying(false)
      return
    }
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

  // Mobile background watchdog - browsers can silently pause an audio
  // element (or never finish a play() call) while the tab is hidden, with
  // no event firing to tell the app. Periodically nudge it back, and
  // recheck immediately when the tab regains focus.
  //
  // A locked screen can also suspend JS badly enough that the native
  // 'ended' event dispatch for a track that finished never actually reaches
  // our handler - audio.paused and audio.ended both end up true with
  // playback just stuck there forever ("next song doesn't play"). Calling
  // .play() on an already-ended element only replays it from 0, so that
  // case needs to go through the real advance-to-next-track logic instead.
  useEffect(() => {
    // The "last advanced" stamp goes stale while paused - a five-minute pause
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
      // A reload is already queued - let it land before judging anything.
      if (recoveryTimer.current != null) return
      // The audio graph can be suspended by the OS (screen off / Android doze)
      // while the element still reports as playing - that silences output since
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
      // Background WebViews throttle timeupdate even while audio is healthy.
      if (document.hidden) { lastProgressAt.current = Date.now(); return }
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
    // Connectivity came back - retry immediately with a clean slate instead of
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
    window.addEventListener('pageshow', check)
    window.addEventListener('focus', check)
    return () => {
      offStatus()
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('pageshow', check)
      window.removeEventListener('focus', check)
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

  // Volume - only change if not mid-crossfade or mid-pause-fade (the resume
  // ramp reads volumeRef per-frame, so slider moves still apply through it)
  useEffect(() => {
    const audio = getActive()
    if (!audio) return
    if (!cfActive.current && pauseFadeRaf.current == null) audio.volume = volume
    // iOS ignores element volume (the hardware buttons own it), which left
    // the mute button and hotkey doing nothing there. `muted` does work.
    if (IS_IOS) for (const ref of [slotA, slotB]) { if (ref.current) ref.current.muted = volume === 0 }
  }, [volume])

  // Sleep timer on a clock. The check in handleTimeUpdate only runs while a
  // queue song is advancing, so the timer never stopped 999 FM, and one that
  // ran out while paused stayed armed and paused the next song the instant
  // it was started. That check stays as the backstop for a hidden tab, whose
  // timers are throttled.
  useEffect(() => {
    if (!sleepTimerEnd) return
    const fire = (): void => {
      const s = useStore.getState()
      if (!s.sleepTimerEnd || Date.now() < s.sleepTimerEnd) return
      s.setSleepTimer(null)
      if (s.radioFmActive) s.setRadioFmActive(false)
      if (s.isPlaying) s.setIsPlaying(false)
    }
    const id = window.setTimeout(fire, Math.max(0, sleepTimerEnd - Date.now()))
    document.addEventListener('visibilitychange', fire)
    return () => {
      clearTimeout(id)
      document.removeEventListener('visibilitychange', fire)
    }
  }, [sleepTimerEnd])

  // Playback rate - apply to both audio slots (speed and the pitch-shift
  // option both funnel through applyRate)
  useEffect(() => {
    for (const ref of [slotA, slotB]) {
      if (ref.current) applyRate(ref.current)
    }
  }, [playbackSpeed, pitchShift])

  // ── Skip silence ───────────────────────────────────────────────────────────
  // Polls the effects chain's analyser; once silence is confirmed, playback
  // leaps forward in JUMP_S-second hops until sound is found, then steps back
  // one hop and plays the remainder normally - long gaps vanish near-instantly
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

  // A-B loop points are positions within one track - meaningless (and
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
      // Only ever touch normal, active playback - never mid-crossfade (the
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
      // mute is indistinguishable from real silence - bail instead of
      // fast-forwarding a muted song into oblivion.
      const vol = volumeRef.current
      if (vol <= 0.01) { reset(); return }
      // Leave the track's run-out alone: the ended/crossfade boundary logic
      // must play out normally, and no hop may land inside that window.
      const s = useStore.getState()
      const endGuard = Math.max(2, s.crossfadeEnabled && CAN_SET_VOLUME ? s.crossfadeDuration + 0.5 : 0)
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
          try { seekSlot(audio, nextPosition) } catch { reset(); return }
        }
      } else {
        if (silenceJumpStart.current != null) {
          // Sound found mid-hop - the onset lies somewhere inside the hop we
          // just crossed. Step back one hop (never before the run's start,
          // which also no-ops after a user seek reshuffled positions) so the
          // onset plays from the top.
          const back = audio.currentTime - JUMP_S
          if (back > silenceJumpStart.current) {
            recoveryResumeAt.current = back
            try {
              seekSlot(audio, back)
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

  // mediaOverlayEnabled only makes sense on desktop (Electron) - it exists to
  // stop Windows from popping up its System Media Transport Controls overlay
  // on media-key presses. The web build relies on Media Session staying alive
  // to keep the background/lock-screen session from being torn down, so it
  // always stays active here (the toggle is a no-op and hidden in Settings).
  const mediaSessionActive = true

  // Media Session API - lock screen / notification metadata
  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    if (!mediaSessionActive) { navigator.mediaSession.metadata = null; return }
    const title  = radioFmActive ? (radioFmNowPlaying?.title  ?? '') : (currentTrack?.title  ?? '')
    const artist = radioFmActive ? (radioFmNowPlaying?.artist ?? '') : (currentTrack?.artist ?? '')
    const rawArt = radioFmActive
      ? radioFmMatchedSong?.imageUrl
      : (currentTrackFull?.albumArt ?? currentTrack?.imageUrl)
    // Only pass HTTP URLs to MediaMetadata - data URIs crash Windows media transport
    // The browser fetches artwork itself, so a raw /files/download/ cover would
    // pull the whole original (often several MB) - cap it like every other cover.
    // A cover that isn't a web address (a local file's) shows the API's instead.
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

  // Media Session playback state - mobile browsers (Android Chrome in
  // particular) use this to decide whether the background media session is
  // still "active" and worth keeping alive. Never setting it meant the OS
  // could treat a locked-screen session as stale and tear it down mid-track,
  // which silently stopped playback with no 'ended' event ever firing - so
  // the queue never advanced to the next song.
  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    if (!mediaSessionActive) return
    // 999 FM plays with isPlaying off (it's a separate element), and reporting
    // that as paused put a play button on the lock screen while it streamed.
    navigator.mediaSession.playbackState = isPlaying || radioFmActive ? 'playing' : 'paused'
  }, [isPlaying, radioFmActive, mediaSessionActive])

  // Media Session action handlers - play/pause/skip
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
    // Without a seekto handler the lock screen / notification progress bar is
    // display-only (iOS won't let it be dragged). Deliberately no
    // seekforward/seekbackward: on iOS those replace the next/previous buttons.
    try {
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (details.seekTime == null || useStore.getState().radioFmActive) return
        seekAudio(details.seekTime)
      })
    } catch { /* action not supported by this browser */ }
    return () => {
      stopWatching()
      try { navigator.mediaSession.setActionHandler('seekto', null) } catch { /* unsupported */ }
      navigator.mediaSession.setActionHandler('play',          null)
      navigator.mediaSession.setActionHandler('pause',         null)
      navigator.mediaSession.setActionHandler('nexttrack',     null)
      navigator.mediaSession.setActionHandler('previoustrack', null)
    }
  }, [setIsPlaying, mediaSessionActive])

  // Media Session position state - for lock screen seek bar. Lives in its own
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
          // setSinkId is a Web Audio API - available in Electron's Chromium
          await (audio as HTMLAudioElement & { setSinkId(id: string): Promise<void> }).setSinkId(audioOutput || '')
        } catch (e) {
          console.warn('setSinkId failed:', e)
        }
      }
    }
    apply()
  }, [audioOutput])

  // Credits a play once the track has actually been listened to, rather than
  // the moment it starts - skipping through a queue or letting a crossfade
  // preload the next song shouldn't count. Whichever comes first: a fixed
  // number of seconds in, or halfway through anything shorter than that.
  const creditedTrackId = useRef<string | null>(null)
  const creditPlayIfListened = (position: number, dur: number): void => {
    const track = useStore.getState().currentTrack
    if (!track || dur <= 0) return
    // Back at the start of a track that already counted - repeat-one came
    // around, or the user seeked back - so let it count again as a new play.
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
    const looped = IS_IOS && observeNativeLoop(audio)

    // Liveness signal for the stall detector. Compared for *any* change, not
    // just forward motion, so a seek backwards doesn't look like a frozen
    // clock. Sustained healthy playback also clears the recovery counters -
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
    // response) - dividing by that kept progress pinned at 0 the whole song,
    // so fall back to the track's own known duration when audio.duration
    // isn't a finite number yet.
    const dur = isFinite(audio.duration) ? audio.duration : (currentTrack?.duration || 0)
    if (dur > 0) setProgress(audio.currentTime / dur)

    if (!audio.paused) creditPlayIfListened(audio.currentTime, dur)

    // A-B loop: keep playback pinned inside the marked region. Checked before
    // (and - via the guard below - instead of) the crossfade logic, so a
    // looped section can never bleed into the next track.
    const abLooping = abLoopStart != null && abLoopEnd != null
    if (abLooping && audio.currentTime >= abLoopEnd!) {
      recoveryResumeAt.current = abLoopStart!
      seekSlot(audio, abLoopStart!)
      setCurrentTime(abLoopStart!)
      if (dur > 0) setProgress(abLoopStart! / dur)
      return
    }

    // Native looping keeps iOS's media session alive at EOF, even if JS is
    // briefly suspended. Advance on the wrap using the same unlocked element;
    // never wait for React's next render to start the next source.
    // A delayed timeupdate can replay a little of the outgoing intro before
    // the switch. This is a background-continuity workaround, not gapless audio.
    if (looped && !abLooping) {
      if (useStore.getState().repeat === 'one') return // already restarted natively
      // Logged with the position it wrapped from: a wrap well short of the
      // length is a skip, and this is the only trace of where it happened.
      runLog('playback', `iOS loop wrap on "${currentTrack?.title}" from ${lastProgressTime.current.toFixed(1)}s of ${dur.toFixed(1)}s - advancing`)
      onAudioEnded(audio)
      return
    }

    // Mobile handoff: get the next song loading while this one still plays.
    if (!abLooping && dur > 0 && dur - audio.currentTime <= HANDOFF_PRELOAD_S
      && useStore.getState().isPlaying && handoffActive()) preloadHandoff()
    if (IS_IOS && !abLooping && dur > 0 && dur - audio.currentTime <= IOS_PREFETCH_S
      && useStore.getState().isPlaying) prefetchNextForIos()

    // Start crossfade when approaching end. A queued timeupdate event can
    // still fire right after the user pauses (it was already in flight),
    // so without this guard a crossfade - and the next song's playback -
    // could kick off even though playback was just paused.
    if (!abLooping && canCrossfade && crossfadeDuration > 0 && !cfActive.current && useStore.getState().isPlaying && dur > 0 && !useStore.getState().sleepAfterSong) {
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
        // Same for a saved file not read from the device yet.
        const nextReady = !!nextTrackData && !playbackPending(nextTrackData)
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
      // Crossfade complete - next audio is already playing at full volume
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

      // Preserve a pause that raced in right at the crossfade boundary -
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
        // lazily-loaded queue and applies the preferred-version swap - without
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
    // That `ended` then lands here instead of the crossfade branch above - and
    // a paused player must never auto-advance into playback.
    if (!useStore.getState().isPlaying) return

    if (repeat === 'one') {
      const a = getActive()
      recoveryResumeAt.current = 0
      if (a) { try { seekSlot(a, 0) } catch {}; a.volume = volumeRef.current; playSlot(a) }
      notePlayerSeek()
      return
    }
    const prevId = currentTrack?.id
    const next = nextTrack()
    if (!next) {
      if (IS_IOS) audio.pause()
      setIsPlaying(false)
      return
    }
    if (next.id === prevId) {
      // Same track (single song in queue with repeat-all, or only one option)
      const a = getActive()
      recoveryResumeAt.current = 0
      if (a) { try { seekSlot(a, 0) } catch {}; a.volume = volumeRef.current; playSlot(a) }
      notePlayerSeek()
      return
    }
    if (IS_IOS) {
      loopPositions.delete(audio)
      // A prefetch that didn't finish in time is abandoned here, before the
      // URL is chosen, so the load effect resolves the same one.
      if (iosPrefetch && !iosPrefetch.blobUrl) dropIosPrefetch()
      const url = resolvePlaybackUrl(next)
      if (!url) { audio.pause(); return } // donor download is handled by the load effect
      audio.src = url
      // Reset the old resource before requesting playback of the new one.
      // Keep load/play together in the native event: background React effects
      // and watchdog timers may not run until the phone is unlocked.
      audio.load()
      recoveryResumeAt.current = 0
      audio.volume = volumeRef.current
      applyRate(audio)
      playSlot(audio)
      handedTrackId.current = next.id
    } else {
      handOffToSpare(next)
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
      try { seekSlot(audio, 0) } catch { /* recovery will restart at zero */ }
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

  // Latest transport handlers for runPlayerCommand (see the export above).
  const transportRef = useRef({ next: handleNext, previous: handlePrev })
  transportRef.current = { next: handleNext, previous: handlePrev }
  useEffect(() => {
    _transport = { next: () => transportRef.current.next(), previous: () => transportRef.current.previous() }
    return () => { _transport = null }
  }, [])

  // ── Keyboard shortcuts ─────────────────────────────────────────────────────
  // What each hotkey action *does*. Keyed by the ids in lib/hotkeys.ts (which
  // owns the id → key-combo mapping). Recreated every render so the closures
  // see fresh state; a stable listener reads the ref. Store reads/writes go
  // through getState() so they never need the pick.
  const clampSpeed = (v: number): number => Math.min(2, Math.max(0.5, Math.round(v * 100) / 100))
  const seekToPercent = (pct: number): void => {
    if (!currentTrack || radioFmActive) return
    const dur = getAudioDuration() || currentTrack.duration || 0
    if (dur > 0) seekAudio(dur * pct)
  }
  const hotkeyActionsRef = useRef<Record<string, () => void>>({})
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
      if (currentSongId != null) useStore.getState().openSongEditor(currentSongId)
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
    'next-light':       () => desktopActions.stepLight(1),
    'next-lyric-style': () => desktopActions.stepLyricStyle(1),
    'wrld-widgets':     () => { const v = useVizStore.getState(); v.setWrldWidgets(!v.wrldWidgets) },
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
  }
  // Same table, exposed to UI that triggers actions by id (the app menu) - a
  // stable subscription dispatching into the ref's fresh closures.
  useEffect(() => registerHotkeyDispatch((id) => hotkeyActionsRef.current[id]?.()), [])
  useEffect(() => {
    const handler = (e: KeyboardEvent): void => {
      const combo = eventToCombo(e)
      if (!combo) return
      // Never hijack typing (search boxes, the metadata editor, etc.) - media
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
      const fn = hotkeyActionsRef.current[id]
      if (!fn) return
      e.preventDefault()
      // A held key repeats. That's wanted for stepping (seek, volume, speed),
      // but a held Space or L flipped play/pause or the like on and off.
      if (e.repeat && !REPEATABLE_HOTKEYS.has(id)) return
      fn()
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [])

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
    // yet) - that's still truthy, so a bare `if (audio?.duration)` let it
    // through and multiplied it into the seek target below.
    const dur = audio && isFinite(audio.duration) ? audio.duration : (currentTrack?.duration || 0)
    if (dur > 0 && !remotePlayer()) setCurrentTime(val * dur)
  }

  // Commits on mouse-up, touch-end, AND key-up: keyboard seeking (arrow keys
  // on the focused slider) fires change events with no mouse/touch pair, so
  // without the key-up commit `seekDrag` was set by handleSeekChange and never
  // cleared - the bar froze at the phantom position while audio played on.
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
      try { seekSlot(audio, time) } catch { /* recovery will apply it once seekable */ }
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
  // button can open it too - this always-mounted component owns the portal.
  const { showEqPanel, setShowEqPanel, toggleEqPanel } = useStorePick('showEqPanel', 'setShowEqPanel', 'toggleEqPanel')
  const isMobile = useIsMobile()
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
  const eqActive = playbackSpeed !== 1 || eqEnabled || (EFFECTS_SUPPORTED && (eqBalance !== 0 || eqMono || eqBoost !== 1 || skipSilence || reverbEnabled || fxInUse(audioFx, eqEnabled)))


  // (Play/pause on Space is handled by the unified hotkey system above - the
  // 'play-pause' action defaults to Space and is rebindable in Settings.)

  // Cover art error state - reset when the track or its cover changes (an
  // offline copy can give way to the API's, or the other way round)
  const coverArt = currentTrackFull?.albumArt ?? currentTrack?.imageUrl
  const [coverArtError, setCoverArtError] = useState(false)
  useEffect(() => { setCoverArtError(false) }, [currentTrack?.id, coverArt])
  // Warm the next and previous songs' covers (the small copy CoverFade tries
  // first), so skipping either way finds the art in the cache.
  const coverWarm = useRef<HTMLImageElement[]>([])
  const nextCover = queue[queueIndex + 1]?.imageUrl
  const prevCover = queueIndex > 0 ? queue[queueIndex - 1]?.imageUrl : undefined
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
    // Absent in some iOS Safari contexts - accessing it directly (rather
    // than optional-chaining) threw synchronously on mount there, crashing
    // the whole player on every load ("undefined is not an object
    // (evaluating 'navigator.mediaDevices.addEventListener')").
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
  // Studio has its own transport.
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
      {/* crossOrigin: required for the Web Audio effects chain - without CORS
          clearance createMediaElementSource outputs pure silence. The API and
          the local-media:// protocol both send Access-Control-Allow-Origin. */}
      {/* On iOS, retain native autoplay intent while the next source buffers.
          Only the active slot may autoplay; a paused/restored queue must not
          start fetching or playing on its own. Explicit play() still runs. */}
      <audio
        ref={slotA}
        loop={IS_IOS}
        autoPlay={IS_IOS && isPlaying && activeSlot.current === 'A'}
        preload={crossfadeEnabled || (IS_IOS && isPlaying) ? 'auto' : 'none'}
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
        loop={IS_IOS}
        autoPlay={IS_IOS && isPlaying && activeSlot.current === 'B'}
        preload={crossfadeEnabled || (IS_IOS && isPlaying) ? 'auto' : 'none'}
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

      {/* Equalizer - outside the WRLD-page conditional below so the hotkey and
          the WRLD tab's own button can open it on any view. Mobile has no
          anchor button to position a popover against (the bar this ref lives
          on is desktop-only, `hidden md:flex`), so it opens as a full bottom
          sheet there instead of the desktop anchored popover. */}
      {showEqPanel && (isMobile ? (
        <Sheet onClose={() => setShowEqPanel(false)} title="Equalizer">
          <Suspense fallback={null}><EqualizerPanel /></Suspense>
        </Sheet>
      ) : createPortal(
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
            <Suspense fallback={null}><EqualizerPanel /></Suspense>
          </PopLayer>
        </>,
        document.body
      ))}

      {/* ── Mobile player ── */}
      {/* Stays mounted on WRLD too: mobile WRLD is a sheet over the whole
          shell (see App.tsx), so this bar just sits underneath it, already in
          place when WRLD is dragged down - same as BottomNav. */}
      {/* A floating glass capsule parked just above the nav bar, out of the
          layout like the bar itself, so the page scrolls beneath both. Placed
          off --nav-h (the bar's real height, never zeroed while WRLD covers
          it), so it doesn't jump as WRLD's curtain drag reveals it. 56px in
          px rather than rem: BottomNav reserves exactly that much room for it
          (MINI_PLAYER_SLOT). Play/pause and next only, as plain glyphs -
          shuffle, repeat and previous live on Now Playing. */}
      <div
        className="app-player md:hidden fixed left-4 right-4 z-20 h-[56px] glass glass-specular rounded-full overflow-hidden"
        style={{ bottom: 'calc(var(--nav-h, 0px) + 8px)' }}
        onContextMenu={(e) => { e.preventDefault(); if (currentTrack) setShowContextMenu(v => !v) }}
      >
        {/* Track row - whole row opens WRLD, not just the cover; the
            transport buttons stopPropagation so tapping them doesn't also
            navigate. */}
        <div className="flex items-center h-full pl-2 pr-1.5 gap-3" {...clickable(() => setActiveView('wrld'))}>
          <div className="w-10 h-10 rounded-lg bg-[var(--fill)] shrink-0 overflow-hidden">
            {radioFmActive ? (
              radioFmMatchedSong?.imageUrl
                ? <CoverFade src={radioFmMatchedSong.imageUrl} />
                : <div className="w-full h-full bg-gradient-to-br from-red-900/70 to-black flex items-center justify-center"><Radio size={16} className="text-red-400 opacity-80" /></div>
            ) : (!coverArtError && coverArt) ? (
              // Crossfades per cover - the old art fades straight out, so it
              // never stays painted next to the new title while the new one
              // loads.
              <CoverFade src={coverArt ?? ''} onError={() => setCoverArtError(true)} />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-text-muted">
                <svg viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
                  <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                </svg>
              </div>
            )}
          </div>
          <TrackSwap swapKey={swapKey} order={swapOrder} className="flex-1 min-w-0">
            <p
              className="text-subhead font-semibold text-text-primary truncate"
              title={radioFmActive && radioFmNowPlaying ? radioFmNowPlaying.title : (currentTrack?.title || undefined)}
            >
              {radioFmActive && radioFmNowPlaying
                ? radioFmNowPlaying.title
                : (currentTrack?.title || 'Not Playing')}
            </p>
            <ElsewhereLine>
              {(radioFmActive ? radioFmNowPlaying?.artist : currentTrack?.artist) && (
                <p className="text-footnote text-text-secondary truncate">
                  {radioFmActive ? radioFmNowPlaying?.artist : currentTrack?.artist}
                </p>
              )}
            </ElsewhereLine>
          </TrackSwap>
          <div className="flex items-center shrink-0" onClick={(e) => e.stopPropagation()}>
            <ElsewhereButton />
            <button
              onClick={() => setIsPlaying(!isPlaying)}
              disabled={!currentTrack || radioFmActive}
              title={isPlaying ? 'Pause' : 'Play'}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-11 h-11 rounded-full flex items-center justify-center text-text-primary active:bg-[var(--fill)] transition-colors disabled:opacity-30"
            >
              <SwapIcon swapKey={isPlaying}>
                {isPlaying
                  ? <Pause size={24} fill="currentColor" strokeWidth={0} />
                  : <Play size={24} fill="currentColor" strokeWidth={0} className="ml-0.5" />}
              </SwapIcon>
            </button>
            <button
              onClick={handleNext}
              disabled={radioFmActive}
              title="Next"
              aria-label="Next"
              className="w-11 h-11 rounded-full flex items-center justify-center text-text-primary active:bg-[var(--fill)] transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <FastForward size={26} fill="currentColor" strokeWidth={0} />
            </button>
          </div>
        </div>
        {/* Progress, as a hairline along the bottom of the capsule, inset
            clear of its rounded ends. */}
        {radioFmActive ? (
          <div className="absolute left-6 right-6 bottom-[3px] h-[2px] rounded-full bg-red-900/40 overflow-hidden pointer-events-none">
            <FmProgressFill className="h-full bg-red-400 absolute left-0 top-0 transition-none" />
          </div>
        ) : (
        // Seekable. The visible line is 2px but the hit area is taller so
        // it's grabbable on touch, and touch-none stops the browser from
        // treating a horizontal drag as a scroll. Commits on release via
        // seekToPercent(last) rather than the seekDrag state, so a stale
        // closure in the document listeners can't seek to the wrong spot.
        <div
          className="absolute left-6 right-6 bottom-0 h-2.5 cursor-pointer touch-none"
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
          <div className="absolute inset-x-0 bottom-[3px] h-[2px] rounded-full bg-[var(--fill)] overflow-hidden">
            <ProgressFill seekDrag={seekDrag} className="h-full bg-text-primary absolute left-0 top-0 transition-none" />
            <span className={`player-loading player-loading--text ${audioLoading ? 'on' : ''}`} />
          </div>
        </div>
        )}
      </div>

      {/* A frosted bar floating over the bottom of the main area (App.tsx
          renders Player inside <main>), with views scrolling under it. The
          glass is a ::before layer: SongContextMenu's panels can be fixed
          without a portal, and backdrop-filter on the bar itself would pin
          them to it. Expanding (the chevron) grows the bar into WRLD, see
          expandToWrld; the cover opens the Now Playing panel (999 FM has none,
          so there it still opens WRLD). */}
      {barShown && (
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
              title={shuffleTitle} aria-pressed={shuffle}>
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
              title={repeatTitle} aria-pressed={repeat !== 'none'}>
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
                // A touch the system takes over (a swipe gesture, an alert)
                // ends in touchcancel, not touchend; without this the bar
                // stayed frozen at the drag position while the song played on.
                onTouchCancel={radioFmActive ? undefined : handleSeekCommit}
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
            the equalizer and queue; Now Playing; volume.
            A group with nothing in it for this song takes its rule with it
            (.bar-rule in index.css). */}
        <div className="bar-tools flex items-center justify-end">
          <DevicesBarButton />

          <PartyBarButton />

          <CommentsBarButton />

          <span className="bar-rule" aria-hidden />

          {/* Equalizer (EQ, balance, mono, skip silence, playback speed).
              Stays visible during FM - the effects chain applies to the live
              stream too; only the speed row hides inside the panel. */}
          <button
            ref={eqBtnRef}
            onClick={toggleEqPanel}
            title="Equalizer"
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

          <span className="bar-rule" aria-hidden />

          {/* Volume: mute + slider. Right-clicking mute picks the output
              device (only offered when there's more than one). Where the volume
              can't be set (iOS), only an output button shows. */}
          <div className="flex items-center gap-1" data-volume-wheel>
            {CAN_SET_VOLUME && (<>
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
            </>)}
            {!CAN_SET_VOLUME && outputs.length > 2 && (
              <button
                ref={outputBtnRef}
                onClick={openOutputPicker}
                title="Audio output"
                className={`bar-tool ${audioOutput ? 'is-on' : ''}`}
              >
                <Volume2 size={16} />
              </button>
            )}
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
      )}
    </>
  )
}
