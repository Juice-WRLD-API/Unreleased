import { SwapIcon } from './PlayerMotion'
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, CSSProperties, ReactNode } from 'react'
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
import { trackIdToSongId } from '../lib/userApi'
import { playingSeconds, watchPlayClock } from '../desktop/playClock'
import { usePaintedLines } from '../hooks/useSongAnnotations'
import { parseLrc, getCurrentLineIndex, isLrcFormat, splitAdLibs, ADLIB_OPACITY } from '../lib/lyrics'
import { AlbumArtThumbnail } from './AlbumArtThumbnail'
import { ProgressiveCover } from './ProgressiveCover'
import { playingCover } from '../lib/playingCover'
import AmbientBackdrop from './AmbientBackdrop'
import ErrorBoundary from './ErrorBoundary'
import WaveformSeek from './WaveformSeek'
import LyricsDisplay from './LyricsDisplay'
import type { SyncedLyricLine, Track } from '../types'

// Big, and only needed with the lyrics open.
const loadStage = () => import('./LyricStageView')
const loadBackdrop = () => import('./WrldBackdrop')
const LyricStageView = lazy(loadStage)
const WrldBackdrop = lazy(loadBackdrop)

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const el = (window as any).electron

const noDrag = { WebkitAppRegion: 'no-drag' } as CSSProperties

/** What's open above the bar. */
type MiniView = 'lyrics' | 'queue' | 'none'
const VIEW_LS_KEY = 'unreleased:miniPlayerView'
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

// The queue, a trimmed-down QueuePanel. All mutations go through
// sendPlayerCommand: the main window owns the queue, this is just a viewport.
function MiniQueue(): JSX.Element {
  const {
    queue, queueIndex, currentTrack, isPlaying, radioMode, radioNext, queueLoadingMore,
    radioFmActive, radioFmNowPlaying, radioFmUpNext, radioFmQueuePreview,
  } = useStorePick('queue', 'queueIndex', 'currentTrack', 'isPlaying', 'radioMode', 'radioNext', 'queueLoadingMore', 'radioFmActive', 'radioFmNowPlaying', 'radioFmUpNext', 'radioFmQueuePreview')
  const [visibleCount, setVisibleCount] = useState(MAX_QUEUE_SHOWN)

  if (radioFmActive) {
    return (
      <div className="mini-queue h-full overflow-y-auto px-2 pt-8 pb-4" style={{ scrollbarWidth: 'thin' }}>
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
    <div className="mini-queue h-full overflow-y-auto px-2 pt-8 pb-4" style={{ scrollbarWidth: 'thin' }}>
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

// The line being sung, under the artist while the lyrics themselves aren't
// open. It checks the clock ten times a second rather than every frame (the
// window is always on screen, so a frame loop would never rest) and re-renders
// only when the line changes; the new line fades in by remounting on its index.
function MiniLyricLine({ lines }: { lines: SyncedLyricLine[] }): JSX.Element {
  const offset = useStore((s) => s.lyricsOffset)
  const color = useStore((s) => s.lyricsColorActive)
  const [idx, setIdx] = useState(-1)

  useEffect(() => {
    let last = -2
    const check = (): void => {
      const i = getCurrentLineIndex(lines, playingSeconds() - offset)
      if (i !== last) { last = i; setIdx(i) }
    }
    check()
    const t = window.setInterval(check, 100)
    return () => window.clearInterval(t)
  }, [lines, offset])

  const text = idx >= 0 ? (lines[idx]?.text ?? '') : ''
  return (
    <div className="h-[18px] mt-0.5 overflow-hidden">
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
// MiniPlayer re-rendered the open lyrics or queue on every tick, so only this
// row subscribes to it.
function MiniProgress({ fm, shown }: { fm: boolean; shown: boolean }): JSX.Element {
  const { progress, currentTime, currentTrack, radioFmNowPlaying } = useStorePick('progress', 'currentTime', 'currentTrack', 'radioFmNowPlaying')

  // 999 FM's position comes every 5 s and runs on by itself in between.
  const [fmSeconds, setFmSeconds] = useState(0)
  useEffect(() => {
    if (!fm || !shown) return
    const tick = (): void => setFmSeconds(playingSeconds())
    tick()
    const t = window.setInterval(tick, 500)
    return () => window.clearInterval(t)
  }, [fm, shown, radioFmNowPlaying])

  const listed = fm ? (radioFmNowPlaying?.duration_ms ?? 0) / 1000 : currentTrack?.duration || 0
  const total = fm ? listed : playedDuration(progress, currentTime, listed)

  // Seek: buffered while dragging, sent as a command on release. The bar holds
  // the drag position until the position after the seek lands (with a timeout
  // in case it doesn't), so it doesn't flick back to the old one.
  const [seekDrag, setSeekDrag] = useState<number | null>(null)
  const committed = useRef(false)
  const letGo = (): void => {
    if (!committed.current) return
    committed.current = false
    setSeekDrag(null)
  }
  useEffect(letGo, [currentTime])
  const commitSeek = (): void => {
    if (seekDrag === null) return
    if (total <= 0 || !currentTrack || fm) { setSeekDrag(null); return }
    sendPlayerCommand('seek', seekDrag * total)
    committed.current = true
    window.setTimeout(letGo, 800)
  }

  const shownProgress = fm ? (total > 0 ? Math.min(fmSeconds / total, 1) : 0) : seekDrag ?? progress
  const position = fm ? fmSeconds : seekDrag !== null ? seekDrag * total : currentTime
  return (
    <div className="flex items-center gap-2" style={noDrag}>
      <span className="text-text-muted text-[10px] w-8 tabular-nums shrink-0">{formatDuration(Math.floor(position))}</span>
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
          disabled={!currentTrack && !fm}
          aria-label="Seek"
          className="w-full"
          style={{ '--val': `${shownProgress * 100}%`, ...(fm ? { pointerEvents: 'none' as const } : {}) } as CSSProperties}
        />
      </WaveformSeek>
      <span className="text-text-muted text-[10px] w-8 text-right tabular-nums shrink-0">{formatDuration(fm ? Math.floor(total) : total)}</span>
    </div>
  )
}

/** Whether the window is on screen. Closing it only hides it (main.js, "The mini player's window is kept"), and it
 *  may have been made before anyone opened it, so the page is told. */
function useMiniPlayerWindow(): { shown: boolean; pinned: boolean; togglePin: () => Promise<void> } {
  const [shown, setShown] = useState(() => new URLSearchParams(window.location.search).get('hidden') !== 'true')
  const [pinned, setPinned] = useState(true)
  useEffect(() => {
    let told = false
    const stop = el?.onMiniPlayerShown?.((now: boolean) => { told = true; setShown(now) })
    void el?.miniPlayerState?.().then((s: { shown: boolean; pinned: boolean }) => {
      if (!told) setShown(s.shown)
      setPinned(s.pinned)
    })
    return stop
  }, [])
  const togglePin = async (): Promise<void> => { setPinned(!!(await el?.toggleAlwaysOnTopSelf?.())) }
  return { shown, pinned, togglePin }
}

// The pop-out player: the lyrics, in the style picked for WRLD (JWA Lyrics
// unless changed), over a bar with the controls. Renders inside a small
// frameless float window (see main.js FLOAT_SIZES['mini-player']); playback
// state is mirrored from the main window over window-sync, and every control
// sends a command back. No audio element lives here: the lyrics follow the
// main window's clock and sound through lib/mainFeed.ts.
//
// Glass chrome, like the main window: the playing cover, blurred, fills the
// window (AmbientBackdrop; FloatApp leaves this view's background clear), and
// the lyrics reach over all of it, with the bar on top at the bottom.
export default function MiniPlayer(): JSX.Element {
  const {
    currentTrack, currentTrackFull, isPlaying,
    shuffle, repeat, likedTrackIds, volume,
    radioFmActive: fm, radioFmNowPlaying, radioFmMatchedSong, miniLyricLine,
    toggleLike, setVolume, toggleMute, offlineTracks,
  } = useStorePick('currentTrack', 'currentTrackFull', 'isPlaying', 'shuffle', 'repeat', 'likedTrackIds', 'volume', 'radioFmActive', 'radioFmNowPlaying', 'radioFmMatchedSong', 'miniLyricLine', 'toggleLike', 'setVolume', 'toggleMute', 'offlineTracks')
  const look = useStore((s) => s.desktop.lyrics.look)
  const { shown, pinned, togglePin } = useMiniPlayerWindow()

  // ── Above the bar: the lyrics, the queue or nothing ───────────────────────
  // Wayland compositors intentionally reject application-driven window
  // resizing. main.js opens the mini player at the taller size there and marks
  // the URL, so this view always keeps something above the bar.
  const fixedHeight = new URLSearchParams(window.location.search).get('fixedHeight') === 'true'
  const [view, setView] = useState<MiniView>(() => {
    const saved = localStorage.getItem(VIEW_LS_KEY)
    return saved === 'queue' || (saved === 'none' && !fixedHeight) ? saved : 'lyrics'
  })
  useEffect(() => {
    localStorage.setItem(VIEW_LS_KEY, view)
    if (!fixedHeight) el?.miniPlayerSetExpanded?.(view !== 'none')
  }, [fixedHeight, view])
  const toggleView = (kind: MiniView): void => setView((v) => (v !== kind ? kind : fixedHeight ? v : 'none'))

  // The main window's clock, for everything here that asks where the song is.
  useEffect(() => (shown ? watchPlayClock(() => {}) : undefined), [shown])
  // Read ahead while the window waits out of sight, so it opens with the lyrics up.
  useEffect(() => { if (view === 'lyrics' && look !== 'classic') { void loadStage(); void loadBackdrop() } }, [view, look])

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

  // ── What's playing ────────────────────────────────────────────────────────
  const title = fm ? (radioFmNowPlaying?.title || '999 FM') : (currentTrack?.title || 'Nothing playing')
  const artist = fm ? (radioFmNowPlaying?.artist ?? '') : (currentTrack?.artist ?? '')
  const artSrc = fm
    ? (radioFmMatchedSong?.imageUrl ?? null)
    : playingCover(currentTrackFull, currentTrack, offlineTracks)
  const [artError, setArtError] = useState(false)
  useEffect(() => { setArtError(false) }, [artSrc])
  const canLike = !!currentTrack && !fm && /^jw-\d+$/.test(currentTrack.id)
  const liked = !!currentTrack && likedTrackIds.includes(currentTrack.id)
  const controlsDisabled = !currentTrack || fm
  const isMuted = volume === 0

  // ── Its lyrics ────────────────────────────────────────────────────────────
  const fmLyrics = radioFmMatchedSong?.lyrics ?? null
  const fmSyncedLyrics = radioFmMatchedSong?.syncedLyrics ?? null
  // Stable props, so the memoized LyricsDisplay skips this window's other re-renders.
  const lyricsOverride = useMemo(() => (fm ? { lyrics: fmLyrics, syncedLyrics: fmSyncedLyrics } : null), [fm, fmLyrics, fmSyncedLyrics])
  const rawLyrics = (fm ? fmSyncedLyrics || fmLyrics : currentTrackFull?.syncedLyrics || currentTrackFull?.lyrics) || null
  const isSynced = !!rawLyrics && isLrcFormat(rawLyrics)
  const parsed = useMemo(() => (rawLyrics && isSynced ? parseLrc(rawLyrics) : []), [rawLyrics, isSynced])
  // Words colored by lyric notes. 999 FM's lyrics are another song's.
  const songId = !fm && currentTrack ? trackIdToSongId(currentTrack.id) : null
  const lines = usePaintedLines(songId, parsed)
  const seekLyrics = useCallback((t: number) => { if (!fm) sendPlayerCommand('seek', t) }, [fm])

  const open = shown && view !== 'none'
  const onStage = shown && view === 'lyrics' && look !== 'classic' && !!rawLyrics && (fm || !!currentTrack)
  const plainLyrics = <LyricsDisplay compact getTime={playingSeconds} onSeek={seekLyrics} override={lyricsOverride} />

  return (
    <div className="mini-player relative flex-1 min-h-0 flex flex-col">
      <ErrorBoundary fallback={null}><AmbientBackdrop /></ErrorBoundary>
      {/* What a word puts behind the lyrics: the night, rain, fire… */}
      {onStage && (
        <div className="mini-scene">
          <ErrorBoundary fallback={null}><Suspense fallback={null}><WrldBackdrop /></Suspense></ErrorBoundary>
        </div>
      )}

      {open && (
        <div key={view} className={`mini-stage relative flex-1 min-h-0 flex flex-col ${onStage ? 'is-stage' : ''}`} style={noDrag}>
          {view === 'queue' ? <MiniQueue /> : onStage ? (
            <ErrorBoundary fallback={plainLyrics}>
              <Suspense fallback={null}>
                <LyricStageView
                  look={look}
                  trackId={fm ? `fm:${title}` : currentTrack!.id}
                  title={title}
                  artist={artist}
                  duration={fm ? (radioFmNowPlaying?.duration_ms ?? 0) / 1000 : currentTrack!.duration}
                  rawLyrics={rawLyrics!}
                  isSynced={isSynced}
                  syncedLines={lines}
                  noteSongId={songId}
                  artUrl={artSrc && !artError ? artSrc : null}
                  marks={false}
                />
              </Suspense>
            </ErrorBoundary>
          ) : plainLyrics}
        </div>
      )}

      {/* The window is dragged by the bar, and by this strip along the top
          when there's something over the bar. After the lyrics in the page, and
          the buttons after it: the later one has the pointer. */}
      {view !== 'none' && <div className="absolute inset-x-0 top-0 h-8 z-[5]" style={{ WebkitAppRegion: 'drag' } as CSSProperties} />}

      {/* Window buttons, in a glass pill that shows while the pointer is over
          the window or the pill itself (see .mini-winbar). */}
      <div
        className="mini-winbar absolute top-2 right-2 z-20 flex items-center gap-0.5 p-0.5 rounded-full glass-field glass-specular"
        style={noDrag}
      >
        <WinBtn onClick={() => void togglePin()} title={pinned ? 'Unpin from top' : 'Pin on top'} active={pinned}>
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

      {/* ── The bar: the whole window while nothing is open above it. Its
          height (.mini-dock) is COMPACT_HEIGHT in electron/miniPlayer.js.
          It is the drag region; what can be clicked opts out. ── */}
      <div
        className={`mini-dock relative z-10 mt-auto shrink-0 select-none flex flex-col justify-between px-4 py-3 ${view !== 'none' ? 'is-docked' : ''}`}
        style={{ WebkitAppRegion: 'drag' } as CSSProperties}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative w-[60px] h-[60px] rounded-xl overflow-hidden bg-[var(--fill)] shrink-0 glass-specular mini-cover">
            {fm && !artSrc ? (
              <div className="w-full h-full bg-gradient-to-br from-red-900/70 to-black flex items-center justify-center">
                <Radio size={22} className="text-red-400 opacity-80" />
              </div>
            ) : artSrc && !artError ? (
              <ProgressiveCover src={artSrc} className="w-full h-full object-cover" onError={() => setArtError(true)} />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-text-muted">
                <Music size={22} className="opacity-40" />
              </div>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-text-primary text-[15px] font-bold leading-5 truncate" title={title}>{title}</p>
            <div className="flex items-center gap-1.5 min-w-0">
              <p className="text-text-secondary text-xs truncate">{artist}</p>
              {fm && (
                <span className="flex items-center gap-1 text-[10px] font-semibold shrink-0 text-red-400">
                  <Radio size={10} /> 999 FM
                </span>
              )}
            </div>
            {shown && miniLyricLine && view !== 'lyrics' && parsed.length > 0 && <MiniLyricLine lines={parsed} />}
          </div>
        </div>

        <MiniProgress fm={fm} shown={shown} />

        {/* The player bar's round buttons, play in the middle of the window
            whatever stands on either side. */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2" style={noDrag}>
          <div className="bar-tools flex items-center gap-0.5 min-w-0">
            {!fm && (
              <>
                <button
                  onClick={() => sendPlayerCommand('toggle-shuffle')}
                  className={`bar-tool ${shuffle ? 'is-on' : ''}`}
                  title="Shuffle" aria-label="Shuffle" aria-pressed={shuffle}
                >
                  <Shuffle size={14} />
                </button>
                <button
                  onClick={() => sendPlayerCommand('toggle-repeat')}
                  className={`bar-tool ${repeat !== 'none' ? 'is-on' : ''}`}
                  title="Repeat" aria-label="Repeat" aria-pressed={repeat !== 'none'}
                >
                  {repeat === 'one' ? <Repeat1 size={14} /> : <Repeat size={14} />}
                </button>
              </>
            )}
            {canLike && (
              <button
                onClick={() => currentTrack && toggleLike(currentTrack.id)}
                className={`bar-tool ${liked ? 'text-accent hover:text-accent' : ''}`}
                title={liked ? 'Unlike' : 'Like'} aria-label="Like" aria-pressed={liked}
              >
                <Heart size={14} fill={liked ? 'currentColor' : 'none'} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1">
            <button onClick={() => sendPlayerCommand('previous')} disabled={controlsDisabled} className="bar-tool is-strong" title="Previous" aria-label="Previous">
              <SkipBack size={16} fill="currentColor" />
            </button>
            <button
              onClick={() => sendPlayerCommand('play-pause')}
              disabled={controlsDisabled}
              title={isPlaying ? 'Pause' : 'Play'} aria-label={isPlaying ? 'Pause' : 'Play'}
              className="mx-1 w-10 h-10 rounded-full bg-white flex items-center justify-center shadow-md hover:scale-105 active:scale-95 transition-transform disabled:opacity-30"
            >
              <SwapIcon swapKey={isPlaying}>
                {isPlaying
                  ? <Pause size={17} fill="#000" className="text-black" />
                  : <Play size={17} fill="#000" className="text-black ml-0.5" />}
              </SwapIcon>
            </button>
            <button onClick={() => sendPlayerCommand('next')} disabled={controlsDisabled} className="bar-tool is-strong" title="Next" aria-label="Next">
              <SkipForward size={16} fill="currentColor" />
            </button>
          </div>

          <div className="bar-tools flex items-center justify-end gap-0.5 min-w-0">
            <button onClick={() => toggleView('lyrics')} className={`bar-tool ${view === 'lyrics' ? 'is-on' : ''}`} title="Lyrics" aria-label="Lyrics" aria-pressed={view === 'lyrics'}>
              <Mic2 size={14} />
            </button>
            <button onClick={() => toggleView('queue')} className={`bar-tool ${view === 'queue' ? 'is-on' : ''}`} title="Queue" aria-label="Queue" aria-pressed={view === 'queue'}>
              <ListMusic size={14} />
            </button>
            <div className="flex items-center gap-0.5 min-w-0" data-volume-wheel>
              <button onClick={toggleMute} className="bar-tool" title={isMuted ? 'Unmute' : 'Mute'} aria-label={isMuted ? 'Unmute' : 'Mute'}>
                {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>
              <div className="w-14 min-w-0 progress-track">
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
  )
}
