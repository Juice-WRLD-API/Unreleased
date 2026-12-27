import { SwapIcon } from './PlayerMotion'
import { useCallback, useEffect, useMemo, useRef, useState, CSSProperties, ReactNode } from 'react'
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Heart,
  Pin,
  ExternalLink,
  EyeOff,
  Minus,
  X,
  Music,
  Mic2,
  ListMusic,
  Radio,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import { sendPlayerCommand } from '../lib/windowSync'
import { formatDuration } from '../lib/format'
import { parseLrc, getCurrentLineIndex, isLrcFormat, splitAdLibs, ADLIB_OPACITY } from '../lib/lyrics'
import { AlbumArtThumbnail } from './AlbumArtThumbnail'
import { ProgressiveCover } from './ProgressiveCover'
import { playingCover } from '../lib/playingCover'
import AmbientBackdrop from './AmbientBackdrop'
import ErrorBoundary from './ErrorBoundary'
import WaveformSeek from './WaveformSeek'
import LyricsDisplay from './LyricsDisplay'
import type { Track } from '../types'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const el = (window as any).electron

const noDrag = { WebkitAppRegion: 'no-drag' } as CSSProperties

type PanelKind = 'lyrics' | 'queue'
type LyricsOverride = { lyrics: string | null; syncedLyrics: string | null } | null
const PANEL_LS_KEY = 'unreleased:miniPlayerPanel'
const MAX_QUEUE_SHOWN = 50

// A window button in the glass pill at the top right (pin / solo / open app /
// minimize / close).
function WinBtn({ onClick, title, active, danger, children }: {
  onClick: () => void
  title: string
  active?: boolean
  danger?: boolean
  children: ReactNode
}): JSX.Element {
  return (
    <button
      onClick={onClick}
      title={title}
      aria-label={title}
      className={`w-6 h-6 flex items-center justify-center rounded-full transition-colors ${
        danger
          ? 'text-text-secondary hover:text-white hover:bg-red-600'
          : active
            ? 'text-text-primary bg-[var(--fill-strong)] hover:bg-[var(--fill-strong)]'
            : 'text-text-secondary hover:text-text-primary hover:bg-[var(--fill)]'
      }`}
    >
      {children}
    </button>
  )
}

// Compact queue row. A single click jumps (unlike the main QueuePanel's
// double-click; the mini window is built for quick one-click interactions).
function MiniQueueRow({ track, isActive, isPlaying, onPlay, onRemove }: {
  track: Track
  isActive?: boolean
  isPlaying?: boolean
  onPlay?: () => void
  onRemove?: () => void
}): JSX.Element {
  return (
    <div
      className={`flex items-center gap-2.5 px-2 py-1.5 rounded-xl group transition-colors ${
        isActive ? 'bg-[var(--fill)]' : 'hover:bg-[var(--fill)]'
      } ${onPlay && !isActive ? 'cursor-pointer' : ''}`}
      onClick={onPlay}
    >
      <div className="w-8 h-8 rounded-md shrink-0 overflow-hidden bg-[var(--fill)]">
        <AlbumArtThumbnail track={track} size={32} fill className="w-full h-full" />
      </div>
      <div className="flex-1 min-w-0">
        <p className={`text-[12px] font-medium truncate leading-tight ${isActive ? 'text-accent' : 'text-text-primary'}`} title={track.title}>
          {track.title}
        </p>
        <p className="text-[10px] text-text-muted truncate">{track.artist}</p>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        {isPlaying ? (
          <span className="flex gap-0.5 items-end h-2.5">
            {[0.4, 0.7, 1, 0.6].map((h, i) => (
              <span
                key={i}
                className="w-0.5 bg-accent rounded-full animate-pulse"
                style={{ height: `${h * 100}%`, animationDelay: `${i * 0.15}s` }}
              />
            ))}
          </span>
        ) : (
          <span className="text-text-muted text-[10px] tabular-nums opacity-60">
            {track.duration ? formatDuration(track.duration) : ''}
          </span>
        )}
        {onRemove && (
          <button
            onClick={(e) => { e.stopPropagation(); onRemove() }}
            title="Remove from queue"
            className="opacity-0 group-hover:opacity-100 text-text-muted hover:text-red-400 transition-all p-0.5"
          >
            <X size={11} />
          </button>
        )}
      </div>
    </div>
  )
}

function SectionLabel({ children }: { children: ReactNode }): JSX.Element {
  return (
    <p className="text-text-muted text-[10px] uppercase tracking-widest px-2 mb-1.5 font-semibold flex items-center gap-1.5">
      {children}
    </p>
  )
}

// Queue panel content, a trimmed-down QueuePanel. All mutations go through
// sendPlayerCommand: the main window owns the queue, this is just a viewport.
function MiniQueue(): JSX.Element {
  const {
    queue, queueIndex, currentTrack, isPlaying, radioMode, radioNext, queueLoadingMore,
    radioFmActive, radioFmNowPlaying, radioFmUpNext, radioFmQueuePreview,
  } = useStorePick('queue', 'queueIndex', 'currentTrack', 'isPlaying', 'radioMode', 'radioNext', 'queueLoadingMore', 'radioFmActive', 'radioFmNowPlaying', 'radioFmUpNext', 'radioFmQueuePreview')
  const [visibleCount, setVisibleCount] = useState(MAX_QUEUE_SHOWN)

  if (radioFmActive) {
    return (
      <div className="h-full overflow-y-auto px-2 py-3" style={{ scrollbarWidth: 'thin' }}>
        <SectionLabel>
          <Radio size={10} className="text-red-400" />
          <span className="text-red-400">999 FM</span>
          <span className="opacity-60">· On air</span>
        </SectionLabel>
        {radioFmNowPlaying && (
          <div className="px-2 py-1">
            <p className="text-[12px] font-medium text-red-400 truncate">{radioFmNowPlaying.title}</p>
            <p className="text-[10px] text-text-muted truncate">{radioFmNowPlaying.artist}</p>
          </div>
        )}
        {(radioFmUpNext || radioFmQueuePreview.length > 0) && (
          <div className="mt-3">
            <SectionLabel>Up next</SectionLabel>
            {radioFmUpNext && (
              <div className="px-2 py-1">
                <p className="text-[12px] font-medium text-text-primary truncate">{radioFmUpNext.title}</p>
                <p className="text-[10px] text-text-muted truncate">{radioFmUpNext.artist}</p>
              </div>
            )}
            {radioFmQueuePreview.map((title, i) => (
              <p key={`${title}-${i}`} className="px-2 py-1 text-[12px] text-text-secondary truncate">{title}</p>
            ))}
          </div>
        )}
      </div>
    )
  }

  const upcoming = queue.slice(queueIndex + 1)

  return (
    <div className="h-full overflow-y-auto px-2 py-3" style={{ scrollbarWidth: 'thin' }}>
      {currentTrack ? (
        <>
          <SectionLabel>Now playing</SectionLabel>
          <MiniQueueRow track={currentTrack} isActive isPlaying={isPlaying} />
        </>
      ) : (
        <div className="flex flex-col items-center justify-center h-full gap-2 text-center px-6">
          <ListMusic className="text-text-muted w-6 h-6 opacity-30" />
          <p className="text-text-muted text-xs">Queue is empty</p>
        </div>
      )}

      {radioMode ? (
        <div className="mt-3">
          <SectionLabel>
            <Radio size={10} className="text-accent" />
            <span className="text-accent">Random</span>
            <span className="opacity-60">· Up next</span>
          </SectionLabel>
          {radioNext ? (
            <MiniQueueRow track={radioNext} />
          ) : (
            <div className="flex items-center gap-2 px-2 py-1.5 text-text-muted text-[12px] opacity-60">
              <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
              Finding next song…
            </div>
          )}
        </div>
      ) : upcoming.length > 0 ? (
        <div className="mt-3">
          <SectionLabel>
            Up next
            <span className="opacity-60">· {upcoming.length}</span>
            {queueLoadingMore && <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse ml-auto" />}
          </SectionLabel>
          {upcoming.slice(0, visibleCount).map((track, i) => (
            <MiniQueueRow
              key={`up-${track.id}-${queueIndex + 1 + i}`}
              track={track}
              onPlay={() => sendPlayerCommand('jump', queueIndex + 1 + i)}
              onRemove={() => sendPlayerCommand('remove-queue', queueIndex + 1 + i)}
            />
          ))}
          {upcoming.length > visibleCount && (
            <button
              onClick={() => setVisibleCount((c) => c + MAX_QUEUE_SHOWN)}
              className="w-full text-text-muted hover:text-text-primary text-[12px] text-center py-1.5 rounded-xl hover:bg-[var(--fill)] transition-colors"
            >
              +{upcoming.length - visibleCount} more
            </button>
          )}
        </div>
      ) : currentTrack ? (
        <p className="text-text-muted text-[12px] text-center py-3 opacity-60">Nothing up next</p>
      ) : null}
    </div>
  )
}

// The line being sung, under the artist. It checks the clock ten times a
// second rather than every frame (the window is always on screen, so a frame
// loop would never rest) and re-renders only when the line changes; the new
// line fades in by remounting on its index. Its row keeps its height whether
// or not the song has synced lyrics, so the controls below never move.
function MiniLyricLine({ getTime, override, hidden }: {
  getTime: () => number
  override: LyricsOverride
  /** The lyrics panel is open and already shows the line. */
  hidden: boolean
}): JSX.Element {
  const full = useStore((s) => s.currentTrackFull)
  const offset = useStore((s) => s.lyricsOffset)
  const color = useStore((s) => s.lyricsColorActive)
  const raw = override ? (override.syncedLyrics || override.lyrics) : (full?.syncedLyrics || full?.lyrics)
  const lines = useMemo(() => (raw && isLrcFormat(raw) ? parseLrc(raw) : []), [raw])
  const [idx, setIdx] = useState(-1)

  useEffect(() => {
    if (!lines.length || hidden) { setIdx(-1); return }
    let last = -2
    const check = (): void => {
      const i = getCurrentLineIndex(lines, getTime() - offset)
      if (i !== last) { last = i; setIdx(i) }
    }
    check()
    const t = window.setInterval(check, 100)
    return () => window.clearInterval(t)
  }, [lines, offset, getTime, hidden])

  const text = idx >= 0 ? (lines[idx]?.text ?? '') : ''
  return (
    <div className="h-[18px] mt-1 overflow-hidden">
      {lines.length > 0 && !hidden && (
        <p
          key={idx}
          className="mini-lyric truncate text-[12px] font-semibold leading-[18px]"
          style={{ fontFamily: 'var(--font-lyrics)', color: color ?? 'var(--text-secondary)' }}
          title={text || undefined}
        >
          {text
            ? splitAdLibs(text).map((seg, i) => (
              <span key={i} style={seg.adLib ? { opacity: ADLIB_OPACITY } : undefined}>{seg.text}</span>
            ))
            : <span className="text-text-muted">♪</span>}
        </p>
      )}
    </div>
  )
}

// The audio's own length, from the synced position: many songs (sessions especially) list none in the catalogue,
// and without it the bar showed 0:00 and couldn't seek. `listed` covers the moment before playback starts.
function playedDuration(progress: number, currentTime: number, listed: number): number {
  return progress > 0 && currentTime > 0 ? currentTime / progress : listed
}

// The seek bar and its times: the waveform when that's on (Settings →
// Playback → Seek bar), the plain bar otherwise and for 999 FM, local and
// donor files. Playback position syncs over IPC ~4x/sec; reading it in
// MiniPlayer re-rendered the open lyrics or queue panel on every tick, so only
// this row subscribes to it.
function MiniProgress({ fm, fmElapsedMs, fmDurationMs, fmProgress, duration, seekDrag, setSeekDrag, commitSeek, disabled }: {
  fm: boolean
  fmElapsedMs: number
  fmDurationMs: number
  fmProgress: number
  duration: number
  seekDrag: number | null
  setSeekDrag: (v: number | null) => void
  commitSeek: () => void
  disabled: boolean
}): JSX.Element {
  const { progress, currentTime } = useStorePick('progress', 'currentTime')
  const total = playedDuration(progress, currentTime, duration)
  const shownProgress = fm ? fmProgress : (seekDrag !== null ? seekDrag : progress)
  return (
    <div className="flex items-center gap-2" style={noDrag}>
      <span className="text-text-muted text-[10px] w-8 text-right tabular-nums shrink-0">
        {fm
          ? formatDuration(Math.floor(fmElapsedMs / 1000))
          : formatDuration(seekDrag !== null ? seekDrag * total : currentTime)}
      </span>
      {/* Comment markers and pop-ups stay on the main player: they open the
          comments panel, which lives in the main window. */}
      <WaveformSeek seekDrag={seekDrag} radioFmActive={fm} comments={false}>
        <input
          type="range" min={0} max={1} step={0.001}
          value={shownProgress}
          onMouseDown={fm ? undefined : () => setSeekDrag(progress)}
          onTouchStart={fm ? undefined : () => setSeekDrag(progress)}
          onChange={(e) => { if (!fm) setSeekDrag(parseFloat(e.target.value)) }}
          onMouseUp={fm ? undefined : commitSeek}
          onTouchEnd={fm ? undefined : commitSeek}
          onKeyUp={fm ? undefined : commitSeek}
          disabled={disabled}
          aria-label="Seek"
          className="w-full"
          style={{ '--val': `${shownProgress * 100}%`, ...(fm ? { pointerEvents: 'none' as const } : {}) } as CSSProperties}
        />
      </WaveformSeek>
      <span className="text-text-muted text-[10px] w-8 tabular-nums shrink-0">
        {fm ? formatDuration(Math.floor(fmDurationMs / 1000)) : formatDuration(total)}
      </span>
    </div>
  )
}

// Compact always-on-top pop-out player. Renders inside a small frameless
// float window (see main.js FLOAT_SIZES['mini-player']); playback state is
// mirrored from the main window over window-sync, and every control sends a
// command back. No audio element lives here.
//
// Glass chrome, like the main window: the playing cover, blurred, fills the
// window (AmbientBackdrop; FloatApp leaves this view's background clear), the
// controls are the player bar's round buttons, and the lyrics and queue
// panels open in a glass pane below.
export default function MiniPlayer(): JSX.Element {
  const {
    currentTrack, currentTrackFull, isPlaying,
    shuffle, repeat, likedTrackIds, volume, playbackSpeed,
    radioFmActive, radioFmNowPlaying, radioFmMatchedSong, miniLyricLine,
    toggleLike, setVolume,
  } = useStorePick('currentTrack', 'currentTrackFull', 'isPlaying', 'shuffle', 'repeat', 'likedTrackIds', 'volume', 'playbackSpeed', 'radioFmActive', 'radioFmNowPlaying', 'radioFmMatchedSong', 'miniLyricLine', 'toggleLike', 'setVolume')

  const fm = radioFmActive
  // Wayland compositors intentionally reject application-driven window
  // resizing. main.js opens the mini player at a stable panel height there
  // and marks the URL so this view always keeps useful content below the bar.
  const fixedHeight = new URLSearchParams(window.location.search).get('fixedHeight') === 'true'

  // ── Panel (lyrics / queue) ────────────────────────────────────────────────
  const [panel, setPanel] = useState<PanelKind | null>(() => {
    const saved = localStorage.getItem(PANEL_LS_KEY)
    if (saved === 'lyrics' || saved === 'queue') return saved
    return fixedHeight ? 'lyrics' : null
  })
  useEffect(() => {
    if (panel) localStorage.setItem(PANEL_LS_KEY, panel)
    else localStorage.removeItem(PANEL_LS_KEY)
    // X11/Windows can grow and shrink the OS window. Native Wayland starts at
    // the panel height and stays there because the compositor owns resizing.
    if (!fixedHeight) el?.miniPlayerSetExpanded?.(panel !== null)
  }, [fixedHeight, panel])
  const togglePanel = (kind: PanelKind): void => setPanel((p) => (p === kind ? (fixedHeight ? p : null) : kind))

  // ── Always-on-top pin (window is created pinned) ──────────────────────────
  const [pinned, setPinned] = useState(true)
  const togglePin = async (): Promise<void> => {
    const next = await el?.toggleAlwaysOnTopSelf?.()
    setPinned(!!next)
  }

  // ── Interpolated playback clock ───────────────────────────────────────────
  // currentTime only syncs over IPC ~4x/sec; synced lyrics need a smooth
  // clock, so interpolate between patches using the synced playback speed.
  const baseRef = useRef<{ t: number; at: number } | null>(null)
  if (!baseRef.current) baseRef.current = { t: useStore.getState().currentTime, at: performance.now() }
  const playingRef = useRef(isPlaying)
  playingRef.current = isPlaying
  const speedRef = useRef(playbackSpeed)
  speedRef.current = playbackSpeed
  const getTime = useCallback((): number => {
    const { t, at } = baseRef.current!
    if (!playingRef.current) return t
    return t + ((performance.now() - at) / 1000) * speedRef.current
  }, [])

  // ── FM elapsed time: ticks locally between WS updates (mirrors Player).
  // elapsed_ms is already the heard position (RadioFmPlayer corrects it for
  // the stream's lag), so it only runs on from when it last changed. ─────────
  const [fmElapsedMs, setFmElapsedMs] = useState(0)
  const fmBaseRef = useRef<{ elapsed: number; at: number }>({ elapsed: 0, at: 0 })
  const fmTickRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const fmElapsed = radioFmNowPlaying?.elapsed_ms
  useEffect(() => {
    if (!radioFmActive || !fmElapsed) {
      if (fmTickRef.current) { clearInterval(fmTickRef.current); fmTickRef.current = null }
      fmBaseRef.current = { elapsed: 0, at: 0 }
      setFmElapsedMs(0)
      return
    }
    fmBaseRef.current = { elapsed: fmElapsed, at: Date.now() }
    setFmElapsedMs(fmElapsed)
    if (!fmTickRef.current) {
      fmTickRef.current = setInterval(() => {
        const { elapsed, at } = fmBaseRef.current
        setFmElapsedMs(elapsed + (Date.now() - at))
      }, 500)
    }
  }, [radioFmActive, fmElapsed])
  useEffect(() => () => { if (fmTickRef.current) clearInterval(fmTickRef.current) }, [])
  const fmDurationMs = radioFmNowPlaying?.duration_ms ?? 0
  const fmProgress = fmDurationMs > 0 ? Math.min(fmElapsedMs / fmDurationMs, 1) : 0
  const getFmTime = useCallback((): number => {
    const { elapsed, at } = fmBaseRef.current
    if (!at) return 0
    return (elapsed + (Date.now() - at)) / 1000
  }, [])

  // ── Seek: buffer while dragging, commit as a command on release. The bar
  // holds the drag position until the post-seek progress patch lands (with a
  // timeout fallback), so it doesn't flick back to the stale position. ──────
  const duration = currentTrack?.duration || 0
  const [seekDrag, setSeekDrag] = useState<number | null>(null)
  const seekCommittedRef = useRef(false)
  const commitSeek = (): void => {
    if (seekDrag === null) return
    const { progress, currentTime } = useStore.getState()
    const total = playedDuration(progress, currentTime, duration)
    if (total > 0 && currentTrack && !fm) {
      sendPlayerCommand('seek', seekDrag * total)
      seekCommittedRef.current = true
      window.setTimeout(() => {
        if (seekCommittedRef.current) { seekCommittedRef.current = false; setSeekDrag(null) }
      }, 800)
    } else {
      setSeekDrag(null)
    }
  }
  // Follows the clock without re-rendering on it: rebases the lyrics clock,
  // and lets go of a committed drag once the post-seek position arrives.
  useEffect(() => useStore.subscribe((s, prev) => {
    // Resuming too: the time spent paused isn't time played.
    if (s.currentTime === prev.currentTime && s.isPlaying === prev.isPlaying) return
    baseRef.current = { t: s.currentTime, at: performance.now() }
    if (s.currentTime === prev.currentTime) return
    if (seekCommittedRef.current) { seekCommittedRef.current = false; setSeekDrag(null) }
  }), [])

  // ── Volume / mute (volume is a synced store key: the main window's
  // Player applies it to the audio element) ─────────────────────────────────
  const isMuted = volume === 0
  const toggleMute = useStore((s) => s.toggleMute)

  // Spacebar play/pause, same guard as the main window's shortcut.
  useEffect(() => {
    const handler = (e: KeyboardEvent): void => {
      if (e.code !== 'Space' && e.key !== ' ') return
      const tag = (e.target as HTMLElement).tagName
      if ((tag === 'INPUT' && (e.target as HTMLInputElement).type !== 'range') || tag === 'TEXTAREA' || (e.target as HTMLElement).isContentEditable) return
      e.preventDefault()
      sendPlayerCommand('play-pause')
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [])

  // ── Display values ────────────────────────────────────────────────────────
  const title = fm ? (radioFmNowPlaying?.title || '999 FM') : (currentTrack?.title || 'Nothing playing')
  const artist = fm ? (radioFmNowPlaying?.artist ?? '') : (currentTrack?.artist ?? '')
  const offlineTracks = useStore((s) => s.offlineTracks)
  const artSrc = fm
    ? (radioFmMatchedSong?.imageUrl ?? null)
    : playingCover(currentTrackFull, currentTrack, offlineTracks)
  const [artError, setArtError] = useState(false)
  useEffect(() => { setArtError(false) }, [artSrc])

  const canLike = !!currentTrack && !fm && /^jw-\d+$/.test(currentTrack.id)
  const liked = !!currentTrack && likedTrackIds.includes(currentTrack.id)
  const controlsDisabled = !currentTrack || fm

  // Stable props, so the memoized LyricsDisplay skips this window's other re-renders (FM's clock ticks twice a second).
  const fmLyrics = radioFmMatchedSong?.lyrics ?? null
  const fmSyncedLyrics = radioFmMatchedSong?.syncedLyrics ?? null
  const lyricsOverride = useMemo(
    () => (fm ? { lyrics: fmLyrics, syncedLyrics: fmSyncedLyrics } : null),
    [fm, fmLyrics, fmSyncedLyrics],
  )
  const seekLyrics = useCallback((t: number) => { if (!fm) sendPlayerCommand('seek', t) }, [fm])

  const chipCls = (on: boolean): string =>
    `glass-field glass-specular relative flex items-center gap-1 h-6 px-2.5 rounded-full text-[10px] font-semibold ${
      on ? 'is-on' : 'text-text-secondary hover:text-text-primary'
    }`

  return (
    <div className="mini-player relative flex-1 min-h-0 flex flex-col">
      <ErrorBoundary fallback={null}><AmbientBackdrop /></ErrorBoundary>

      {/* ── Compact bar: fills the whole window until a panel expands it.
          Height must match FLOAT_SIZES['mini-player'].height in main.js.
          The bar is the drag region; interactive elements opt out. ── */}
      <div
        className="relative shrink-0 select-none h-[192px]"
        style={{ WebkitAppRegion: 'drag' } as CSSProperties}
      >
        {/* Window buttons, in a glass pill that shows while the pointer is
            over the controls or the pill itself (see .mini-winbar). */}
        <div
          className="mini-winbar absolute top-2 right-2 z-10 flex items-center gap-0.5 p-0.5 rounded-full glass-field glass-specular"
          style={noDrag}
        >
          <WinBtn onClick={togglePin} title={pinned ? 'Unpin from top' : 'Pin on top'} active={pinned}>
            <Pin size={12} style={pinned ? undefined : { transform: 'rotate(45deg)' }} />
          </WinBtn>
          <WinBtn onClick={() => el?.hideOtherWindows?.()} title="Close all other windows">
            <EyeOff size={12} />
          </WinBtn>
          <WinBtn onClick={() => el?.focusMainWindow?.()} title="Show full app">
            <ExternalLink size={12} />
          </WinBtn>
          <WinBtn onClick={() => el?.minimizeSelf?.()} title="Minimize">
            <Minus size={12} />
          </WinBtn>
          <WinBtn onClick={() => el?.closeSelf?.()} title="Close" danger>
            <X size={12} />
          </WinBtn>
        </div>

        <div className="flex items-center gap-4 h-full px-4 py-3.5">
          {/* Art */}
          <div className="relative w-[120px] h-[120px] rounded-2xl overflow-hidden bg-[var(--fill)] shrink-0 glass-specular mini-cover">
            {fm && !artSrc ? (
              <div className="w-full h-full bg-gradient-to-br from-red-900/70 to-black flex items-center justify-center">
                <Radio size={30} className="text-red-400 opacity-80" />
              </div>
            ) : artSrc && !artError ? (
              <ProgressiveCover src={artSrc} className="w-full h-full object-cover" onError={() => setArtError(true)} />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-text-muted">
                <Music size={30} className="opacity-40" />
              </div>
            )}
          </div>

          {/* Info + controls */}
          <div className="flex-1 min-w-0 flex flex-col justify-center gap-1.5">
            <div className="min-w-0">
              <p className="text-text-primary text-[15px] font-bold leading-5 truncate" title={title}>{title}</p>
              <div className="flex items-center gap-1.5 min-w-0">
                <p className="text-text-secondary text-xs truncate">{artist}</p>
                {fm && (
                  <span className="flex items-center gap-0.5 text-[8px] font-semibold uppercase tracking-widest shrink-0 text-red-400">
                    <Radio size={8} /> 999 FM
                  </span>
                )}
              </div>
              {miniLyricLine && (
                <MiniLyricLine getTime={fm ? getFmTime : getTime} override={lyricsOverride} hidden={panel === 'lyrics'} />
              )}
            </div>

            {/* Transport: the player bar's round buttons. */}
            <div className="flex items-center justify-center gap-1" style={noDrag}>
              {!fm && (
                <button
                  onClick={() => sendPlayerCommand('toggle-shuffle')}
                  className={`bar-tool ${shuffle ? 'is-on' : ''}`}
                  title="Shuffle"
                  aria-pressed={shuffle}
                >
                  <Shuffle size={14} />
                </button>
              )}
              <button
                onClick={() => sendPlayerCommand('previous')}
                disabled={controlsDisabled}
                className="bar-tool is-strong"
                title="Previous"
              >
                <SkipBack size={16} fill="currentColor" />
              </button>
              <button
                onClick={() => sendPlayerCommand('play-pause')}
                disabled={controlsDisabled}
                title={isPlaying ? 'Pause' : 'Play'}
                className="mx-1 w-9 h-9 rounded-full bg-white flex items-center justify-center shadow-md hover:scale-105 active:scale-95 transition-transform disabled:opacity-30"
              >
                <SwapIcon swapKey={isPlaying}>
                  {isPlaying
                    ? <Pause size={15} fill="#000" className="text-black" />
                    : <Play size={15} fill="#000" className="text-black ml-0.5" />}
                </SwapIcon>
              </button>
              <button
                onClick={() => sendPlayerCommand('next')}
                disabled={controlsDisabled}
                className="bar-tool is-strong"
                title="Next"
              >
                <SkipForward size={16} fill="currentColor" />
              </button>
              {!fm && (
                <button
                  onClick={() => sendPlayerCommand('toggle-repeat')}
                  className={`bar-tool ${repeat !== 'none' ? 'is-on' : ''}`}
                  title="Repeat"
                  aria-pressed={repeat !== 'none'}
                >
                  {repeat === 'one' ? <Repeat1 size={14} /> : <Repeat size={14} />}
                </button>
              )}
              {canLike && (
                <button
                  onClick={() => currentTrack && toggleLike(currentTrack.id)}
                  className={`bar-tool ${liked ? 'text-accent hover:text-accent' : ''}`}
                  title={liked ? 'Unlike' : 'Like'}
                  aria-pressed={liked}
                >
                  <Heart size={14} fill={liked ? 'currentColor' : 'none'} />
                </button>
              )}
            </div>

            {/* Progress */}
            <MiniProgress
              fm={fm} fmElapsedMs={fmElapsedMs} fmDurationMs={fmDurationMs} fmProgress={fmProgress}
              duration={duration} seekDrag={seekDrag} setSeekDrag={setSeekDrag} commitSeek={commitSeek}
              disabled={!currentTrack && !fm}
            />

            {/* Bottom row: panel toggles + volume */}
            <div className="flex items-center justify-between" style={noDrag}>
              <div className="flex items-center gap-1.5">
                <button onClick={() => togglePanel('lyrics')} className={chipCls(panel === 'lyrics')} title="Lyrics" aria-pressed={panel === 'lyrics'}>
                  <Mic2 size={11} /> Lyrics
                </button>
                <button onClick={() => togglePanel('queue')} className={chipCls(panel === 'queue')} title="Queue" aria-pressed={panel === 'queue'}>
                  <ListMusic size={11} /> Queue
                </button>
              </div>
              <div className="flex items-center gap-1" data-volume-wheel>
                <button onClick={toggleMute} className="bar-tool !w-6 !h-6" title={isMuted ? 'Unmute' : 'Mute'}>
                  {isMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                </button>
                <div className="w-16 progress-track">
                  <input
                    type="range" min={0} max={1} step={0.01} value={volume}
                    onChange={(e) => setVolume(parseFloat(e.target.value))}
                    aria-label="Volume"
                    className="w-full block"
                    style={{ '--val': `${volume * 100}%` } as CSSProperties}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Expanded panel, in a glass pane over the backdrop ── */}
      {panel && (
        <div className="flex-1 min-h-0 px-2.5 pb-2.5" style={noDrag}>
          <div className="glass-pane h-full rounded-2xl overflow-hidden">
            {panel === 'lyrics' ? (
              <LyricsDisplay
                compact
                getTime={fm ? getFmTime : getTime}
                onSeek={seekLyrics}
                override={lyricsOverride}
              />
            ) : (
              <MiniQueue />
            )}
          </div>
        </div>
      )}
    </div>
  )
}
