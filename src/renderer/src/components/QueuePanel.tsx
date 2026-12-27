import { Fragment, ReactNode, useRef, useState } from 'react'
import { Blend, X, GripVertical, ListMusic, ListPlus, Loader2, Trash2, History, ChevronDown, Radio, Search, RefreshCw } from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import { AlbumArtThumbnail } from './AlbumArtThumbnail'
import { formatDuration } from '../lib/format'
import { Track } from '../types'
import { useResizablePanel } from '../hooks/useResizablePanel'
import { useListMotion } from '../hooks/useListMotion'
import { useIsMobile } from '../hooks/useIsMobile'
import { useSongFieldSearch } from '../hooks/useSongFieldSearch'
import { trackIdToSongId } from '../lib/userApi'
import { SearchHelpButton } from './SearchHelpPopover'
import { MotionDisclosure } from './MotionDisclosure'
import { canSaveQueue, clearQueueWithUndo, queuePlaylistName, saveQueueAsPlaylist } from '../lib/queueTools'
import { showAppToast } from '../lib/appToast'
import { draggedTracks, isTrackDrag, useTrackDrag } from '../lib/trackDrag'
import { endOfOwnSongs } from '../lib/autoQueued'
import { Toggle } from './SettingsRow'

const MAX_HISTORY_SHOWN = 10
const MAX_UPCOMING_SHOWN = 60

export default function QueuePanel({ openKey }: {
  /** Changes on every open, to replace the card's element (see SidePanels). */
  openKey: number
}): JSX.Element {
  const {
    queue, queueIndex, currentTrack, isPlaying, shuffle, queueFilter, queueLoadingMore,
    radioMode, radioNext, playHistory, repeat, autoplaySimilar, setAutoplaySimilar,
    setShowQueue, removeFromQueue, reorderQueue, insertInQueue, jumpToTrack, playFromHistory, _loadMore, reshuffleQueue,
  } = useStorePick('queue', 'queueIndex', 'currentTrack', 'isPlaying', 'shuffle', 'queueFilter', 'queueLoadingMore', 'radioMode', 'radioNext', 'playHistory', 'repeat', 'autoplaySimilar', 'setAutoplaySimilar', 'setShowQueue', 'removeFromQueue', 'insertInQueue', 'reorderQueue', 'jumpToTrack', 'playFromHistory', '_loadMore', 'reshuffleQueue')

  const [panelWidth, dragHandle] = useResizablePanel(300, 240, 480)
  const isMobile = useIsMobile()
  const [historyOpen, setHistoryOpen] = useState(false)
  // How many upcoming rows to render - grows when the user clicks "+N more".
  const [visibleCount, setVisibleCount] = useState(MAX_UPCOMING_SHOWN)
  const [search, setSearch] = useState('')
  // Saving the queue as a playlist: null while its row is shut.
  const [saveName, setSaveName] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const upcomingListRef = useRef<HTMLDivElement>(null)
  useListMotion(upcomingListRef)

  // Derived sections
  // What was actually played before this song, newest first - not the queue's
  // own played slice, which a new queue (e.g. playing from the Tracker) wipes.
  const history = playHistory
  const upcoming = queue.slice(queueIndex + 1)          // unplayed tracks
  // Where Autoplay's songs start, after the ones the listener put there.
  const autoFrom = endOfOwnSongs(queue, queueIndex + 1)
  const ownCount = autoFrom - queueIndex - 1

  const query = search.trim().toLowerCase()
  // Plain words match title/artist; field:"value" tokens (Tracker syntax) are
  // checked against the catalogue by song id - see useSongFieldSearch.
  const fieldSearch = useSongFieldSearch(search)
  const matchesQuery = (track: Track): boolean => {
    const q = fieldSearch.freeText
    return (!q || track.title.toLowerCase().includes(q) || track.artist.toLowerCase().includes(q))
      && fieldSearch.matchesFields(trackIdToSongId(track.id))
  }
  // Pair each track with its original absolute index so onPlay/onRemove keep
  // working correctly after filtering shrinks the array - and with a key that
  // survives edits: the song plus which of its copies this is, not its
  // position, so removing, reordering or advancing moves the rows below
  // (useListMotion) instead of remounting every one of them.
  const copies = new Map<string, number>()
  const upcomingIndexed = upcoming.map((track, i) => {
    const n = copies.get(track.id) ?? 0
    copies.set(track.id, n + 1)
    return { track, i, key: `${track.id}#${n}` }
  })
  const filteredUpcoming = query ? upcomingIndexed.filter(({ track }) => matchesQuery(track)) : upcomingIndexed

  // Drag state (upcoming indices only)
  const [dragIdx, setDragIdx] = useState<number | null>(null)
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null)

  const handleDragStart = (e: React.DragEvent, idx: number): void => {
    setDragIdx(idx)
    e.dataTransfer.effectAllowed = 'move'
  }
  const handleDragOver = (e: React.DragEvent, idx: number): void => {
    e.preventDefault()
    e.dataTransfer.dropEffect = isTrackDrag(e) ? 'copy' : 'move'
    setDragOverIdx(idx)
  }
  // A song dragged here from a list, rather than one of these rows.
  const songsComing = useTrackDrag((s) => s.tracks.length > 0)
  const [overPanel, setOverPanel] = useState(false)
  const dropSongs = (e: React.DragEvent, at: number | null): void => {
    e.preventDefault()
    e.stopPropagation()
    insertInQueue(draggedTracks(), at)
    setDragOverIdx(null); setOverPanel(false)
  }
  const handleDrop = (idx: number): void => {
    if (dragIdx !== null && dragIdx !== idx) reorderQueue(dragIdx, idx)
    setDragIdx(null); setDragOverIdx(null)
  }
  const handleDragEnd = (): void => { setDragIdx(null); setDragOverIdx(null) }

  const upcomingLabel = shuffle ? 'Shuffle' : 'Up Next'
  const hasMore = queueFilter?.hasMore

  // Reveal another batch of already-loaded upcoming rows, and (when the queue
  // is lazily loaded from the server) pull the next page in too so there's
  // more to reveal on the following click.
  const showMoreUpcoming = (): void => {
    setVisibleCount(c => c + MAX_UPCOMING_SHOWN)
    if (hasMore) _loadMore()
  }

  const toggleSave = (): void => {
    if (saveName !== null) { setSaveName(null); return }
    // Songs from the catalogue need an account to keep them in a playlist.
    if (!canSaveQueue(queue)) { useStore.getState().setShowUserAuth(true); return }
    setSaveName(queuePlaylistName())
  }
  const save = async (): Promise<void> => {
    if (saveName === null || saving) return
    setSaving(true)
    try {
      await saveQueueAsPlaylist(saveName, queue)
      setSaveName(null)
    } catch { showAppToast("Couldn't save the queue as a playlist") } finally { setSaving(false) }
  }

  return (
    <div
      key={openKey}
      // bg-surface on mobile, not bg-surface-raised: this is `position: fixed;
      // inset: 0` there, so Safari's Liquid Glass toolbar tinting samples this
      // element's background directly - bg-surface-raised made the status bar
      // read visibly darker than the rest of the app while this panel is open.
      // Desktop: a glass card beside the view, ending above the floating
      // player (--player-dock) like the sidebar ends above the window edge.
      className={`${isMobile ? 'bg-surface' : 'bg-surface-raised glass-pane backdrop-blur-[28px] backdrop-saturate-[1.8] relative rounded-2xl mt-2 ml-2'} flex shrink-0 overflow-hidden`}
      style={isMobile
        // Full-screen on a phone, so it sits outside the app shell's
        // safe-area padding and owns the gesture-bar inset itself.
        ? { position: 'fixed', inset: 0, zIndex: 50, paddingBottom: 'env(safe-area-inset-bottom, 0px)' }
        : { width: panelWidth, marginBottom: 'max(0.5rem, var(--player-dock, 0px))' }
      }
    >
      {/* Resize handle - desktop only */}
      {!isMobile && (
        <div className="w-1 shrink-0 relative group/handle" {...dragHandle}>
          <div className="absolute inset-y-0 -left-1 -right-1 group-hover/handle:bg-accent/30 transition-colors rounded-full" />
        </div>
      )}

      {/* Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 pb-3 shrink-0 border-b border-[var(--border)]"
          style={{
            // Clears the status bar when running edge-to-edge on mobile -
            // this panel is fixed, so the shell's inset doesn't reach it.
            paddingTop: isMobile ? 'max(20px, var(--top-inset))' : 20,
          }}
        >
          <div className="flex items-center gap-2">
            <ListMusic size={15} className="text-text-muted" />
            <h2 className="text-text-primary font-semibold text-sm uppercase tracking-widest">Queue</h2>
          </div>
          <div className="flex items-center gap-3">
            {queue.length > 1 && (
              <button
                onClick={toggleSave}
                aria-expanded={saveName !== null}
                className={`transition-colors text-xs flex items-center gap-1 ${saveName !== null ? 'text-accent' : 'text-text-muted hover:text-text-primary'}`}
                title="Save the queue as a playlist"
              >
                <ListPlus size={13} /> Save
              </button>
            )}
            {upcoming.length > 0 && (
              <button
                onClick={clearQueueWithUndo}
                className="text-text-muted hover:text-red-400 transition-colors text-xs flex items-center gap-1"
                title="Clear upcoming"
              >
                <Trash2 size={12} /> Clear
              </button>
            )}
            <button aria-label="Close" onClick={() => setShowQueue(false)} className="text-text-muted hover:text-text-primary transition-colors">
              <X size={17} />
            </button>
          </div>
        </div>

        {/* Save as a playlist */}
        <MotionDisclosure open={saveName !== null} className="shrink-0">
          <form
            onSubmit={(e) => { e.preventDefault(); void save() }}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setSaveName(null) } }}
            className="px-4 pt-3 flex items-center gap-2"
          >
            <input
              value={saveName ?? ''}
              onChange={(e) => setSaveName(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              autoFocus
              maxLength={120}
              aria-label="Playlist name"
              placeholder="Playlist name"
              className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-surface-overlay text-xs text-text-primary placeholder:text-text-muted outline-none focus:ring-1 focus:ring-accent/50"
            />
            <button
              type="submit"
              disabled={saving}
              className="h-8 px-3 rounded-lg bg-accent text-black text-xs font-semibold shrink-0 flex items-center gap-1.5 hover:brightness-105 transition-[filter] disabled:opacity-60"
            >
              {saving && <Loader2 size={12} className="animate-spin" />} Save
            </button>
          </form>
        </MotionDisclosure>

        {/* Search */}
        {queue.length > 0 && (
          <div className="px-4 pt-3 shrink-0">
            <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-surface-overlay focus-within:ring-1 focus-within:ring-accent/50 transition-shadow">
              <Search size={13} className="text-text-muted shrink-0" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search queue"
                className="flex-1 min-w-0 bg-transparent text-xs text-text-primary placeholder:text-text-muted outline-none"
              />
              {search && (
                <button
                  aria-label="Clear search"
                  onClick={() => setSearch('')}
                  className="text-text-muted hover:text-text-primary transition-colors shrink-0"
                >
                  <X size={12} />
                </button>
              )}
              <SearchHelpButton
                size={12}
                className={(open) => `flex transition-colors ${open ? 'text-accent' : 'text-text-muted hover:text-text-primary'}`}
              />
            </div>
          </div>
        )}

        {/* Scrollable body */}
        <div
          className={`flex-1 overflow-y-auto glass-scroll transition-shadow ${songsComing ? overPanel ? 'ring-2 ring-inset ring-accent rounded-xl' : 'ring-1 ring-inset ring-accent/40 rounded-xl' : ''}`}
          style={{ '--scroll-top-inset': '0px' } as React.CSSProperties}
          onDragOver={(e) => { if (!isTrackDrag(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOverPanel(true); if (e.target === e.currentTarget) setDragOverIdx(null) }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) { setOverPanel(false); if (dragIdx === null) setDragOverIdx(null) } }}
          onDrop={(e) => { if (isTrackDrag(e)) dropSongs(e, null) }}
        >

          {/* ── History ── (collapsible, above now playing) */}
          {history.length > 0 && (
            <div className="px-4 pt-4 pb-2">
              <button
                onClick={() => setHistoryOpen((o) => !o)}
                aria-expanded={historyOpen}
                className="flex items-center gap-1.5 px-1 mb-2 text-text-muted hover:text-text-secondary transition-colors w-full text-left"
              >
                <History size={11} />
                <span className="text-xs uppercase tracking-widest flex-1">
                  History · {history.length}
                </span>
                <ChevronDown
                  size={12}
                  className={`control-motion ${historyOpen ? 'rotate-180' : ''}`}
                />
              </button>
              <MotionDisclosure open={historyOpen}>
              {(() => {
                const filtered = query ? history.filter(matchesQuery) : history
                const shown = query ? filtered : filtered.slice(0, MAX_HISTORY_SHOWN)
                return (
                  <div className="opacity-50 space-y-0.5">
                    {shown.map((track) => (
                      <QueueRow
                        key={`hist-${track.id}`}
                        track={track}
                        isActive={false}
                        isPlaying={false}
                        onPlay={() => playFromHistory(track)}
                      />
                    ))}
                    {!query && filtered.length > MAX_HISTORY_SHOWN && (
                      <p className="text-text-muted text-[10px] text-center py-1 opacity-60">
                        +{filtered.length - MAX_HISTORY_SHOWN} older
                      </p>
                    )}
                    {query && shown.length === 0 && (
                      <p className="text-text-muted text-[10px] text-center py-1 opacity-60">
                        No matches
                      </p>
                    )}
                  </div>
                )
              })()}
              </MotionDisclosure>
            </div>
          )}

          {/* ── Now Playing ── */}
          {currentTrack ? (
            !query && (
              <div className="px-4 py-3">
                <p className="text-text-muted text-[10px] uppercase tracking-widest px-1 mb-2 font-semibold">
                  Now Playing
                </p>
                <QueueRow track={currentTrack} isActive isPlaying={isPlaying} />
              </div>
            )
          ) : (
            <div className="flex flex-col items-center justify-center h-44 gap-2 text-center px-8">
              <ListMusic className="text-text-muted w-8 h-8 opacity-20" />
              <p className="text-text-muted text-sm">Queue is empty</p>
              <p className="text-text-muted text-xs">Play a song to get started</p>
            </div>
          )}

          {/* Divider */}
          {!query && currentTrack && <div className="mx-4 border-t border-[var(--border)] opacity-40" />}

          {/* ── Radio: show pre-fetched next track or loading indicator ── */}
          {!query && radioMode && (
            <div className="px-4 pt-3 pb-4">
              <p className="text-text-muted text-[10px] uppercase tracking-widest px-1 mb-2 font-semibold flex items-center gap-1.5">
                <Radio size={10} className="text-accent" />
                <span className="text-accent">Random</span>
                <span className="opacity-60">· Up Next</span>
                <button
                  onClick={reshuffleQueue}
                  title="Reshuffle"
                  className="ml-auto p-1 -m-1 rounded text-text-muted hover:text-text-primary transition-colors"
                >
                  <RefreshCw size={11} />
                </button>
              </p>
              {(upcoming[0] ?? radioNext) ? (
                // After stepping back, the actual next song is the one in history.
                <QueueRow track={(upcoming[0] ?? radioNext)!} isActive={false} isPlaying={false} />
              ) : (
                <div className="flex items-center gap-2 px-1 py-2 text-text-muted text-xs opacity-50">
                  <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
                  Finding next song…
                </div>
              )}
            </div>
          )}

          {/* ── Upcoming (non-radio) ── */}
          {!radioMode && filteredUpcoming.length > 0 ? (
            <div ref={upcomingListRef} className="relative px-4 pt-3 pb-6">
              {(query || ownCount > 0) && (
              <p className="text-text-muted text-[10px] uppercase tracking-widest px-1 mb-2 font-semibold flex items-center gap-1.5">
                {query ? 'Results' : upcomingLabel}
                <span className="opacity-60">
                  · {query ? filteredUpcoming.length : ownCount}{!query && hasMore ? '+' : ''}
                </span>
                <span className="ml-auto flex items-center gap-2">
                  {queueLoadingMore && (
                    <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
                  )}
                  {!query && shuffle && (
                    <button
                      onClick={reshuffleQueue}
                      title="Reshuffle"
                      className="p-1 -m-1 rounded text-text-muted hover:text-text-primary transition-colors"
                    >
                      <RefreshCw size={11} />
                    </button>
                  )}
                </span>
              </p>
              )}

              {(query ? filteredUpcoming : filteredUpcoming.slice(0, visibleCount)).map(({ track, i, key }) => (
                <Fragment key={`up-${key}`}>
                {!query && queueIndex + 1 + i === autoFrom && (
                  <label className="text-text-muted text-[10px] uppercase tracking-widest px-1 pt-4 mb-2 font-semibold flex items-center gap-1.5 cursor-pointer">
                    <Blend size={11} className="text-accent" />
                    <span className="flex-1 truncate">Autoplay <span className="opacity-60">· similar songs</span></span>
                    <Toggle on={autoplaySimilar} onClick={() => setAutoplaySimilar(!autoplaySimilar)} />
                  </label>
                )}
                <SwipeableUpcomingRow
                  flipKey={key}
                  query={!!query}
                  // Moved down, a row lands below the one it is dropped on.
                  landing={dragOverIdx !== i || dragIdx === i || query ? null : dragIdx !== null && dragIdx < i ? 'below' : 'above'}
                  isDragging={dragIdx === i}
                  onDragStart={(e) => handleDragStart(e, i)}
                  onDragOver={(e) => handleDragOver(e, i)}
                  onDrop={(e) => { if (isTrackDrag(e)) dropSongs(e, query ? null : i); else handleDrop(i) }}
                  onDragEnd={handleDragEnd}
                  onRemove={() => removeFromQueue(queueIndex + 1 + i)}
                >
                  <QueueRow
                    track={track}
                    isActive={false}
                    isPlaying={false}
                    showDrag={!query}
                    // jumpToTrack, not playTrack: rebuilding the queue from a
                    // slice here dropped history AND reset queueFilter, which
                    // permanently killed lazy loading for the session.
                    onPlay={() => jumpToTrack(track, queueIndex + 1 + i)}
                    onRemove={() => removeFromQueue(queueIndex + 1 + i)}
                  />
                </SwipeableUpcomingRow>
                </Fragment>
              ))}

              {!query && filteredUpcoming.length > visibleCount && (
                <button
                  onClick={showMoreUpcoming}
                  className="w-full text-text-muted hover:text-text-primary text-xs text-center py-2 rounded-lg hover:bg-surface-overlay transition-colors"
                >
                  +{filteredUpcoming.length - visibleCount}{hasMore ? '+' : ''} more
                </button>
              )}
            </div>
          ) : !radioMode && query ? (
            <p className="text-text-muted text-xs text-center py-4 opacity-50">
              No matches
            </p>
          ) : !radioMode && currentTrack ? (
            <p className="text-text-muted text-xs text-center py-4 opacity-50">
              Nothing up next
            </p>
          ) : null}

          {/* The Tracker's shuffle never runs out, so there's nothing to go on after. */}
          {!radioMode && !query && currentTrack && autoFrom === queue.length && (
            <label className="mx-4 mb-6 flex items-center gap-3 rounded-xl bg-[var(--fill)] px-3 py-2.5 cursor-pointer">
              <Blend size={16} className={autoplaySimilar ? 'text-accent shrink-0' : 'text-text-muted shrink-0'} />
              <span className="flex-1 min-w-0">
                <span className="block text-xs font-semibold text-text-primary">Autoplay</span>
                <span className="block text-[11px] leading-snug text-text-muted">
                  {repeat !== 'none' && autoplaySimilar ? 'Waits while repeat is on' : 'Similar songs once the queue runs out'}
                </span>
              </span>
              <Toggle on={autoplaySimilar} onClick={() => setAutoplaySimilar(!autoplaySimilar)} />
            </label>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Swipe-to-remove wrapper (mobile) + drag-to-reorder wrapper (desktop) ────
// Same row, two removal gestures: HTML5 drag events (desktop mouse) never
// fire from touch, so a phone gets nothing from the reorder wiring above - a
// leftward swipe uncovers a red delete backdrop instead, mirroring the
// swipe-to-delete pattern most mail/message apps already teach.
function SwipeableUpcomingRow({
  children, flipKey, query, landing, isDragging, onDragStart, onDragOver, onDrop, onDragEnd, onRemove,
}: {
  children: ReactNode
  flipKey: string
  query: boolean
  /** Which side of this row the dragged one would land on. */
  landing: 'above' | 'below' | null
  isDragging: boolean
  onDragStart: (e: React.DragEvent) => void
  onDragOver: (e: React.DragEvent) => void
  onDrop: (e: React.DragEvent) => void
  onDragEnd: () => void
  onRemove: () => void
}): JSX.Element {
  // How far left fully reveals the backdrop, and how far past that triggers
  // removal on release - rubber-banded past REVEAL so the row doesn't just
  // vanish off-screen as you keep dragging.
  const REVEAL = 72
  const THRESHOLD = 56
  const startRef = useRef<{ x: number; y: number } | null>(null)
  // Undecided until the touch moves enough to tell a horizontal swipe from a
  // vertical scroll - committing too early would swallow a scroll attempt
  // that happens to start with a slightly diagonal touch.
  const axisRef = useRef<'x' | 'y' | null>(null)
  const [dragX, setDragX] = useState(0)
  const [swiping, setSwiping] = useState(false)
  const [removing, setRemoving] = useState(false)

  const onTouchStart = (e: React.TouchEvent): void => {
    if (e.touches.length !== 1) return
    if ((e.target as HTMLElement).closest('button')) return
    startRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
    axisRef.current = null
  }
  const onTouchMove = (e: React.TouchEvent): void => {
    if (!startRef.current) return
    const dx = e.touches[0].clientX - startRef.current.x
    const dy = e.touches[0].clientY - startRef.current.y
    if (!axisRef.current) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return
      axisRef.current = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
      if (axisRef.current === 'x') setSwiping(true)
    }
    if (axisRef.current !== 'x') return
    // preventDefault here (not just on the horizontal axis check above) is
    // what stops the synthetic click iOS/Android fire after touchend - without
    // it, releasing mid-swipe on the row also triggered its tap-to-play.
    e.preventDefault()
    const raw = Math.min(dx, 0)
    setDragX(raw < -REVEAL ? -REVEAL + (raw + REVEAL) / 4 : raw)
  }
  const onTouchEnd = (): void => {
    if (axisRef.current === 'x' && dragX < -THRESHOLD) {
      setRemoving(true)
      setDragX(-window.innerWidth)
      window.setTimeout(onRemove, 180)
    } else {
      setDragX(0)
    }
    setSwiping(false)
    startRef.current = null
    axisRef.current = null
  }

  return (
    <div
      data-flip-key={flipKey}
      draggable={!query}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
      className={`relative overflow-hidden ${isDragging ? 'opacity-30' : ''}`}
    >
      {landing && <span className={`absolute inset-x-1 h-0.5 rounded-full bg-accent z-10 pointer-events-none ${landing === 'below' ? 'bottom-0' : 'top-0'}`} aria-hidden />}
      <div
        className="absolute inset-0 rounded-lg bg-red-500 flex items-center justify-end pr-5 pointer-events-none"
        style={{ opacity: dragX < 0 ? Math.min(1, -dragX / THRESHOLD) : 0 }}
      >
        <Trash2 size={15} className="text-white" />
      </div>
      <div
        style={{
          transform: dragX ? `translateX(${dragX}px)` : undefined,
          transition: swiping ? 'none' : 'transform 0.2s ease-out, opacity 0.2s ease-out',
          opacity: removing ? 0 : 1,
        }}
      >
        {children}
      </div>
    </div>
  )
}

// ─── Row component ────────────────────────────────────────────────────────────

function QueueRow({
  track, isActive, isPlaying, showDrag, onPlay, onRemove,
}: {
  track: Track
  isActive: boolean
  isPlaying: boolean
  showDrag?: boolean
  onPlay?: () => void
  onRemove?: () => void
}): JSX.Element {
  return (
    <div
      className={`flex items-center gap-2 px-1 py-1.5 rounded-lg group transition-colors ${
        isActive ? 'bg-surface-overlay' : 'hover:bg-surface-overlay'
      } ${onPlay && !isActive ? 'cursor-pointer' : ''}`}
      onDoubleClick={onPlay}
      // Double-click has no touch equivalent worth relying on - same
      // tap-to-play treatment as the Tracker/Playlists rows.
      onClick={() => { if (window.matchMedia('(max-width: 767px)').matches && onPlay && !isActive) onPlay() }}
    >
      {/* Drag handle or spacer */}
      {showDrag ? (
        <div className="text-text-muted opacity-0 group-hover:opacity-100 cursor-grab active:cursor-grabbing shrink-0 transition-opacity">
          <GripVertical size={13} />
        </div>
      ) : (
        <div className="w-3.5 shrink-0" />
      )}

      {/* Art */}
      <div className="w-9 h-9 rounded shrink-0 overflow-hidden bg-surface-overlay">
        <AlbumArtThumbnail track={track} size={36} fill className="w-full h-full" shimmer={false} eager />
      </div>

      {/* Info */}
      <div className="flex-1 min-w-0">
        <p className={`text-xs font-medium truncate leading-tight ${isActive ? 'text-accent' : 'text-text-primary'}`} title={track.title}>
          {track.title}
        </p>
        <p className="text-[10px] text-text-muted truncate mt-0.5">{track.artist}</p>
      </div>

      {/* Duration + remove */}
      <div className="flex items-center gap-1 shrink-0">
        {!isPlaying && (
          <span className="text-text-muted text-[10px] tabular-nums opacity-50">
            {track.duration ? formatDuration(track.duration) : ''}
          </span>
        )}
        {isPlaying && (
          <span className="flex gap-0.5 items-end h-3">
            {[0.4, 0.7, 1, 0.6].map((h, i) => (
              <span
                key={i}
                className="w-0.5 bg-accent rounded-full animate-pulse"
                style={{ height: `${h * 100}%`, animationDelay: `${i * 0.15}s` }}
              />
            ))}
          </span>
        )}
        {onRemove && (
          // Was opacity-0 group-hover:opacity-100 with no touch equivalent -
          // invisible and undiscoverable on mobile.
          <button
            onClick={(e) => { e.stopPropagation(); onRemove() }}
            aria-label="Remove from queue"
            className="opacity-100 md:opacity-0 md:group-hover:opacity-100 text-text-muted hover:text-red-400 transition-all ml-1 w-8 h-8 md:w-auto md:h-auto flex items-center justify-center md:p-0.5"
          >
            <X size={14} className="md:w-[11px] md:h-[11px]" />
          </button>
        )}
      </div>
    </div>
  )
}
