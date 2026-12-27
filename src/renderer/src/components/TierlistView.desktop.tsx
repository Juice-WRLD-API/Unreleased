// Tier List - rank songs into S/A/B/C/D (or whatever tiers the user builds)
// by dragging them into rows, or by tap-to-select then tap-a-row on touch.
// Unlike Heardle/Wordle there's no daily puzzle or score: it's a personal
// ranking, persisted locally (see lib/tierlist) with no server round-trip.
import { MotionOverlay } from './MotionOverlay'
import { memo, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronUp, ChevronDown, Settings2, Music2, Pause, Play, Plus, RotateCcw, Search, X, Disc3, Library } from 'lucide-react'
import type { HeardleSong } from '../lib/heardle'
import { getSongById, smallCoverUrl, songToTrack } from '../lib/juicewrldApi'
import { useStore } from '../store/useStore'
import { TIER_COLOR_PRESETS } from '../lib/tierlist'
import type { Tier, DropPosition } from '../lib/tierlist'
import { GameSwitcher, GameBackdrop, GameCorners } from './gameShell'
import { useTierlistData, MAX_TIERS } from '../hooks/useTierlistData'
import { ListsPanelBody, FiltersPanelBody, TierlistViewer } from './TierlistPanels'
import { SearchHelpButton } from './SearchHelpPopover'
import { GLASS_SEARCH_WRAP, glassToolButton } from './glassControls'
import { clickable } from '../lib/a11y'
import { showAppToast } from '../lib/appToast'

// ─── Pieces ───────────────────────────────────────────────────────────────────

interface ChipHandlers {
  click: (id: number, tierId: string | null) => void
  dragStart: (id: number, e: React.DragEvent) => void
  dragEnd: () => void
  /** For chips inside a tier: dropping on one inserts next to it. */
  dragOver: (id: number, e: React.DragEvent) => void
  drop: (id: number, tierId: string, e: React.DragEvent) => void
}

// Memoized, with handlers that never change: the pool can be the whole
// catalogue, and a pick would otherwise redraw every cover in it.
const SongChip = memo(function SongChip({ song, tierId, selected, dropSide, on }: {
  song: HeardleSong
  /** null among the unranked songs. */
  tierId: string | null
  selected: boolean
  /** Where a drop on this chip would land, for the insertion marker. */
  dropSide?: DropPosition['side'] | null
  on: ChipHandlers
}) {
  return (
    <div
      draggable
      onDragStart={(e) => on.dragStart(song.id, e)}
      onDragEnd={on.dragEnd}
      onDragOver={tierId === null ? undefined : (e) => on.dragOver(song.id, e)}
      onDrop={tierId === null ? undefined : (e) => on.drop(song.id, tierId, e)}
      {...clickable(() => on.click(song.id, tierId))}
      // The arrow keys walk the covers (lib/rowKeys).
      data-track-drag
      onClick={(e) => { e.stopPropagation(); on.click(song.id, tierId) }}
      title={song.name}
      aria-pressed={selected}
      className="relative shrink-0 w-14 sm:w-16 cursor-pointer rounded-lg scroll-mb-60"
    >
      {dropSide && (
        <span
          className={`absolute top-0 h-14 sm:h-16 w-1 rounded-full bg-accent pointer-events-none ${
            dropSide === 'before' ? '-left-[5px]' : '-right-[5px]'
          }`}
        />
      )}
      <div
        className={`relative w-14 h-14 sm:w-16 sm:h-16 rounded-lg overflow-hidden border-2 transition-all ${
          selected ? 'border-accent ring-2 ring-accent/50 scale-95' : 'border-[var(--border)] hover:border-accent/50'
        }`}
      >
        {song.imageUrl ? (
          <img src={smallCoverUrl(song.imageUrl)} alt="" draggable={false} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full bg-[var(--surface-overlay)] flex items-center justify-center">
            <Music2 size={18} className="text-text-muted" />
          </div>
        )}
      </div>
      <div className="mt-1 text-[9px] leading-tight text-text-muted text-center line-clamp-2 break-words">
        {song.name}
      </div>
    </div>
  )
})

function TierRow({ tier, digit, isFirst, isLast, selectedSongId, onDragOverRow, onDrop, onClickRow, onMoveUp, onMoveDown, onEdit, children }: {
  tier: Tier
  /** The key that puts the picked song here, while one is picked. */
  digit?: number
  isFirst: boolean
  isLast: boolean
  selectedSongId: number | null
  onDragOverRow: (e: React.DragEvent) => void
  onDrop: (e: React.DragEvent) => void
  onClickRow: () => void
  onMoveUp: () => void
  onMoveDown: () => void
  onEdit: () => void
  children: ReactNode
}) {
  return (
    <div className="flex rounded-xl overflow-hidden border border-[var(--border)]">
      <button
        onClick={onEdit}
        title="Edit tier"
        className="relative w-16 sm:w-20 shrink-0 flex items-center justify-center text-center px-1.5 py-3 font-black text-sm leading-tight"
        style={{ background: tier.color, color: 'rgba(0,0,0,0.75)' }}
      >
        {tier.label}
        {digit !== undefined && (
          <kbd className="absolute top-1 left-1 min-w-[1.1rem] h-[1.1rem] rounded-[5px] bg-black/75 text-white text-[10px] font-semibold flex items-center justify-center">{digit}</kbd>
        )}
      </button>
      <div
        onDragOver={onDragOverRow}
        onDrop={onDrop}
        onClick={onClickRow}
        className={`flex-1 min-h-[6.5rem] bg-[var(--surface-overlay)]/30 p-1.5 flex flex-wrap gap-1.5 content-start ${
          selectedSongId !== null ? 'cursor-copy' : ''
        }`}
      >
        {children}
      </div>
      <div className="w-8 shrink-0 flex flex-col border-l border-[var(--border)]">
        <button
          onClick={onMoveUp}
          disabled={isFirst}
          title="Move tier up"
          className="flex-1 flex items-center justify-center text-text-muted hover:text-text-primary disabled:opacity-20 disabled:hover:text-text-muted transition-colors"
        >
          <ChevronUp size={14} />
        </button>
        <button
          onClick={onMoveDown}
          disabled={isLast}
          title="Move tier down"
          className="flex-1 flex items-center justify-center text-text-muted hover:text-text-primary disabled:opacity-20 disabled:hover:text-text-muted transition-colors border-t border-[var(--border)]"
        >
          <ChevronDown size={14} />
        </button>
      </div>
    </div>
  )
}

/** The tiers at hand while a song is picked or dragged: with a long pool their rows are off the screen. */
function TierDock({ tiers, song, ranked, onPlace, onDropOn, onCancel }: {
  tiers: Tier[]
  song: HeardleSong | undefined
  /** It already has a tier, so it can also go back. */
  ranked: boolean
  onPlace: (tierId: string | null) => void
  onDropOn: (tierId: string | null) => (e: React.DragEvent) => void
  onCancel: () => void
}) {
  const playing = useStore((s) => s.isPlaying && s.currentTrack?.id === `jw-${song?.id}`)
  // Hear it before deciding.
  const hear = async (): Promise<void> => {
    if (!song) return
    const s = useStore.getState()
    if (s.currentTrack?.id === `jw-${song.id}`) { s.setIsPlaying(!s.isPlaying); return }
    try { useStore.getState().playTrack(songToTrack(await getSongById(song.id))) } catch { showAppToast("Couldn't load that song.") }
  }
  const spot = 'relative min-w-[2.25rem] max-w-[7rem] h-9 px-2.5 rounded-xl text-xs font-bold truncate transition-[filter] hover:brightness-110'
  const drop = (tierId: string | null) => ({ onDragOver: (e: React.DragEvent) => e.preventDefault(), onDrop: onDropOn(tierId) })
  return (
    <div className="absolute inset-x-0 above-dock z-30 px-4 flex justify-center pointer-events-none">
      <div role="toolbar" aria-label="Put the song in a tier" className="tier-dock pointer-events-auto glass-thick glass-specular relative rounded-[22px] pl-2 pr-1.5 py-1.5 flex items-center gap-2 max-w-full">
        {song && (
          <button onClick={() => void hear()} title={playing ? 'Pause' : 'Hear it'} aria-label={playing ? 'Pause' : 'Hear it'} className="on-dark group relative w-9 h-9 rounded-lg overflow-hidden shrink-0 bg-[var(--fill)]">
            {song.imageUrl && <img src={smallCoverUrl(song.imageUrl)} alt="" className="w-full h-full object-cover" />}
            <span className="absolute inset-0 flex items-center justify-center bg-black/45 group-hover:bg-black/60 text-white transition-colors">
              {playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" className="ml-0.5" />}
            </span>
          </button>
        )}
        {song && <span className="text-sm text-text-primary font-medium truncate max-w-[12rem]">{song.name}</span>}
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {tiers.map((t, i) => (
            <button key={t.id} onClick={() => onPlace(t.id)} {...drop(t.id)} title={i < 9 ? `${t.label} (${i + 1})` : t.label} className={spot} style={{ background: t.color, color: 'rgba(0,0,0,0.75)' }}>
              {t.label}{i < 9 && <span className="ml-1.5 text-[10px] font-medium opacity-60">{i + 1}</span>}
            </button>
          ))}
          {ranked && <button onClick={() => onPlace(null)} {...drop(null)} className={`${spot} bg-[var(--fill-strong)] text-text-primary font-medium`}>Unranked</button>}
        </div>
        <button onClick={onCancel} title="Put the song back (Esc)" aria-label="Put the song back" className="w-8 h-8 shrink-0 flex items-center justify-center rounded-full text-text-muted hover:text-text-primary hover:bg-[var(--fill)] transition-colors">
          <X size={15} />
        </button>
      </div>
    </div>
  )
}

function TierEditPopover({ tier, canDelete, onChange, onDelete, onClose }: {
  tier: Tier
  canDelete: boolean
  onChange: (t: Tier) => void
  onDelete: () => void
  onClose: () => void
}) {
  const colorLabelId = useId()
  return (
    <MotionOverlay className="fixed inset-0 z-[210] flex items-center justify-center glass-scrim p-4" onClick={onClose}>
      <div
        className="relative modal-glass w-full max-w-xs rounded-2xl border border-[var(--border)] bg-[var(--surface-raised)] p-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-text-primary font-bold text-sm">Edit tier</h3>
          <button onClick={onClose} title="Close" className="p-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-overlay transition-colors">
            <X size={16} />
          </button>
        </div>
        <label className="block"><span className="text-xs text-text-muted mb-1 block">Label</span>
        <input
          value={tier.label}
          maxLength={20}
          onChange={(e) => onChange({ ...tier, label: e.target.value })}
          className="w-full mb-3 px-2.5 py-1.5 rounded-lg bg-[var(--surface-overlay)] border border-[var(--border)] text-sm text-text-primary focus:outline-none focus:border-accent/50"
        />
        </label>
        <span className="text-xs text-text-muted mb-1 block" id={colorLabelId}>Color</span>
        <div role="group" aria-labelledby={colorLabelId} className="flex flex-wrap gap-2 mb-4">
          {TIER_COLOR_PRESETS.map((c) => (
            <button
              key={c}
              onClick={() => onChange({ ...tier, color: c })}
              title={c}
              className={`w-7 h-7 rounded-full border-2 transition-colors ${tier.color === c ? 'border-text-primary' : 'border-transparent'}`}
              style={{ background: c }}
            />
          ))}
        </div>
        {canDelete && (
          <button
            onClick={onDelete}
            className="w-full py-2 rounded-lg border border-red-500/30 text-red-400 text-sm font-semibold hover:bg-red-500/10 transition-colors"
          >
            Delete tier
          </button>
        )}
      </div>
    </MotionOverlay>
  )
}

// ─── View ───────────────────────────────────────────────────────────────────

function Modal({ title, onClose, children, wide }: {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
}) {
  return (
    <MotionOverlay className="fixed inset-0 z-[200] flex items-center justify-center glass-scrim p-4" onClick={onClose}>
      <div
        className={`modal-frost w-full ${wide ? 'max-w-md' : 'max-w-sm'} max-h-[85vh] overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface-raised)] p-4`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-text-primary font-bold text-sm">{title}</h3>
          <button onClick={onClose} title="Close" className="p-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-overlay transition-colors">
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </MotionOverlay>
  )
}

export default function TierlistView(): JSX.Element {
  const data = useTierlistData()
  const {
    list, tiers, album, filters, poolLoading, poolError, search, setSearch,
    selectedSongId, setSelectedSongId, editingTier, setEditingTier, showFilters, setShowFilters,
    showLists, setShowLists, visiblePool, songsInTier, placeSong, clickRow, moveTier, addTier,
    updateTier, deleteTier, handleReset, filteredCount, rankedInFilter,
  } = data

  // Insertion marker while dragging over a ranked chip.
  const [dropHint, setDropHint] = useState<DropPosition | null>(null)
  const [dragging, setDragging] = useState<number | null>(null)

  const draggedId = (e: React.DragEvent): number | null => {
    const id = Number(e.dataTransfer.getData('text/plain'))
    return e.dataTransfer.getData('text/plain') && Number.isFinite(id) ? id : null
  }

  const handleDrop = (tierId: string | null) => (e: React.DragEvent): void => {
    e.preventDefault()
    setDropHint(null)
    const id = draggedId(e)
    if (id !== null) placeSong(id, tierId)
  }

  const handleRowDragOver = (e: React.DragEvent): void => {
    e.preventDefault()
    if (dropHint) setDropHint(null)
  }

  const sideOf = (e: React.DragEvent): DropPosition['side'] => {
    const rect = e.currentTarget.getBoundingClientRect()
    return e.clientX < rect.left + rect.width / 2 ? 'before' : 'after'
  }

  const chipDragOver = (targetId: number, e: React.DragEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    const side = sideOf(e)
    if (dropHint?.targetId !== targetId || dropHint.side !== side) setDropHint({ targetId, side })
  }

  const chipDrop = (targetId: number, tierId: string, e: React.DragEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    setDropHint(null)
    const id = draggedId(e)
    if (id !== null) placeSong(id, tierId, { targetId, side: sideOf(e) })
  }

  const dragStart = (id: number, e: React.DragEvent): void => {
    e.dataTransfer.setData('text/plain', String(id))
    e.dataTransfer.effectAllowed = 'move'
    // Changing the page inside dragstart itself can end the drag at once.
    setTimeout(() => setDragging(id), 0)
  }

  const clickChip = (id: number, tierId: string | null): void => {
    // With another song picked up, clicking a ranked song drops the picked
    // one in right before it.
    if (tierId !== null && selectedSongId !== null && selectedSongId !== id) placeSong(selectedSongId, tierId, { targetId: id, side: 'before' })
    else setSelectedSongId((cur) => (cur === id ? null : id))
  }

  const chipNow = useRef<ChipHandlers>()
  chipNow.current = { click: clickChip, dragStart, dragEnd: () => { setDropHint(null); setDragging(null) }, dragOver: chipDragOver, drop: chipDrop }
  const chip = useMemo<ChipHandlers>(() => ({
    click: (...a) => chipNow.current?.click(...a),
    dragStart: (...a) => chipNow.current?.dragStart(...a),
    dragEnd: () => chipNow.current?.dragEnd(),
    dragOver: (...a) => chipNow.current?.dragOver(...a),
    drop: (...a) => chipNow.current?.drop(...a),
  }), [])

  // One from the unranked songs picks the next up after it, so a whole pool
  // goes one by one.
  const placePicked = (tierId: string | null): void => {
    if (selectedSongId === null) return
    const at = visiblePool.findIndex((s) => s.id === selectedSongId)
    placeSong(selectedSongId, tierId)
    if (at < 0) return
    setSelectedSongId((visiblePool[at + 1] ?? visiblePool[at - 1])?.id ?? null)
    // Clear of the bar with the tiers (scroll-mb on the covers).
    requestAnimationFrame(() => document.querySelector('[data-track-drag][aria-pressed=true]')?.scrollIntoView({ block: 'nearest' }))
  }

  // With a song picked, 1 to 9 put it in that tier.
  const onKey = useRef<(e: KeyboardEvent) => void>(() => undefined)
  onKey.current = (e) => {
    if (selectedSongId === null || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]')) return
    if (document.querySelector('[role=dialog]')) return
    const tier = /^[1-9]$/.test(e.key) ? tiers[Number(e.key) - 1] : undefined
    if (!tier && e.key !== 'Escape') return
    e.preventDefault()
    e.stopPropagation()
    if (!tier) { setSelectedSongId(null); return }
    placePicked(tier.id)
  }
  useEffect(() => {
    const listen = (e: KeyboardEvent): void => onKey.current(e)
    window.addEventListener('keydown', listen, true)
    return () => window.removeEventListener('keydown', listen, true)
  }, [])

  const poolLabel = album
    ? album.title
    : filters.eras.length ? filters.eras.join(', ') : null

  return (
    <div className="relative flex-1 flex flex-col h-full overflow-hidden">
      <GameBackdrop />

      <GameCorners current="tierlist">
        <button
          onClick={() => setShowLists(true)}
          title="Your tier lists"
          className={glassToolButton(false)}
        >
          <Library size={20} />
        </button>
        <button
          onClick={() => setShowFilters(true)}
          title="Song pool"
          className={glassToolButton(false)}
        >
          <Settings2 size={20} />
        </button>
        <button
          onClick={handleReset}
          title="Clear this tier list's rankings"
          className={glassToolButton(false)}
        >
          <RotateCcw size={20} />
        </button>
      </GameCorners>

      <div className="relative z-10 flex-1 overflow-y-auto px-4 sm:px-6 pt-6 pb-player">
        <GameSwitcher current="tierlist" />
        <div className="mx-auto w-full max-w-3xl">
          {data.viewing ? (
            <TierlistViewer data={data} touch={false} />
          ) : (
          <>
          <div className="text-center mb-6">
            <h1 className="text-text-primary text-4xl sm:text-5xl font-black tracking-tight">Tier List</h1>
            <button
              onClick={() => setShowLists(true)}
              title="Switch tier list"
              className="glass-field glass-specular relative mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full"
            >
              <span className="text-sm font-semibold text-text-primary max-w-[18rem] truncate">{list.name}</span>
              {!poolLoading && (
                <span className="text-xs text-text-muted">{rankedInFilter}/{filteredCount}</span>
              )}
              <ChevronDown size={14} className="text-text-muted" />
            </button>
            <p className="text-text-muted text-sm mt-2">
              {selectedSongId !== null
                ? 'Click a row or press its number to place it. Esc puts the song back.'
                : 'Drag a song into a row, or pick one and press a number.'}
            </p>
          </div>

          {poolError && (
            <div className="mb-4 px-4 py-3 rounded-xl border border-red-500/30 bg-red-500/10 text-red-400 text-sm text-center">
              {poolError}
            </div>
          )}

          <div className="space-y-1.5 mb-2">
            {tiers.map((tier, i) => (
              <TierRow
                key={tier.id}
                tier={tier}
                digit={selectedSongId !== null && i < 9 ? i + 1 : undefined}
                isFirst={i === 0}
                isLast={i === tiers.length - 1}
                selectedSongId={selectedSongId}
                onDragOverRow={handleRowDragOver}
                onDrop={handleDrop(tier.id)}
                onClickRow={clickRow(tier.id)}
                onMoveUp={() => moveTier(i, -1)}
                onMoveDown={() => moveTier(i, 1)}
                onEdit={() => setEditingTier(tier)}
              >
                {songsInTier(tier.id).map((s) => (
                  <SongChip
                    key={s.id}
                    song={s}
                    tierId={tier.id}
                    selected={selectedSongId === s.id}
                    dropSide={dropHint?.targetId === s.id ? dropHint.side : null}
                    on={chip}
                  />
                ))}
              </TierRow>
            ))}
          </div>

          <button
            onClick={addTier}
            disabled={tiers.length >= MAX_TIERS}
            title={tiers.length >= MAX_TIERS ? `A tier list can have at most ${MAX_TIERS} tiers` : undefined}
            className="w-full mb-8 py-2.5 rounded-xl disabled:opacity-40 border border-dashed border-[var(--border)] text-text-muted hover:text-text-primary hover:border-accent/40 transition-colors text-xs font-bold uppercase tracking-widest flex items-center justify-center gap-1.5"
          >
            <Plus size={14} /> Add tier
          </button>

          <div className={`glass-pane rounded-2xl p-3 ${selectedSongId !== null ? 'mb-16' : ''}`}>
            <div className="flex items-center gap-2 mb-3">
              <Music2 size={14} className="text-text-muted shrink-0" />
              <span className="text-xs font-bold uppercase tracking-widest text-text-muted">Unranked</span>
              <span className="text-xs text-text-muted">({visiblePool.length})</span>
              {poolLabel && (
                <button
                  onClick={() => setShowFilters(true)}
                  title="Change song pool"
                  className="flex items-center gap-1 px-2 py-0.5 rounded-full border border-accent/30 bg-accent/10 text-[11px] text-text-primary max-w-[12rem] truncate"
                >
                  {album && <Disc3 size={11} className="shrink-0" />}
                  <span className="truncate">{poolLabel}</span>
                </button>
              )}
              <div className="ml-auto flex items-center gap-1.5">
                <div className={`${GLASS_SEARCH_WRAP} w-40 sm:w-56`}>
                  <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search songs or eras"
                    className="glass-field w-full h-8 rounded-full pl-8 pr-7 text-xs text-text-primary placeholder:text-text-muted"
                  />
                  {search && (
                    <button
                      onClick={() => setSearch('')}
                      title="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-text-muted hover:text-text-primary"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
                <SearchHelpButton
                  size={13}
                  className={(open) => `p-1.5 rounded-lg border border-[var(--border)] transition-colors ${open ? 'bg-accent/15 text-accent' : 'bg-[var(--surface-overlay)] text-text-muted hover:text-text-primary'}`}
                />
              </div>
            </div>
            <div
              onDragOver={handleRowDragOver}
              onDrop={handleDrop(null)}
              onClick={clickRow(null)}
              className={`min-h-[7.5rem] flex flex-wrap gap-1.5 content-start ${selectedSongId !== null ? 'cursor-copy' : ''}`}
            >
              {poolLoading ? (
                <span className="text-xs text-text-muted py-4">Loading songs…</span>
              ) : visiblePool.length === 0 ? (
                <span className="text-xs text-text-muted py-4">
                  {search
                    ? 'No songs match that search.'
                    : filters.albumId !== null && !album
                      ? 'Loading album…'
                      : filteredCount === 0 ? 'No songs match this pool - check the filters.' : 'Every song has been ranked.'}
                </span>
              ) : (
                visiblePool.map((s) => (
                  <SongChip
                    key={s.id}
                    song={s}
                    tierId={null}
                    selected={selectedSongId === s.id}
                    on={chip}
                  />
                ))
              )}
            </div>
          </div>
          </>
          )}
        </div>
      </div>

      {!data.viewing && (dragging ?? selectedSongId) !== null && (() => {
        const held = (dragging ?? selectedSongId) as number
        const tierOf = tiers.find((t) => songsInTier(t.id).some((s) => s.id === held))
        return (
          <TierDock
            tiers={tiers}
            song={visiblePool.find((s) => s.id === held) ?? (tierOf && songsInTier(tierOf.id).find((s) => s.id === held))}
            ranked={!!tierOf}
            onPlace={placePicked}
            onDropOn={(tierId) => (e) => { handleDrop(tierId)(e); setDragging(null) }}
            onCancel={() => setSelectedSongId(null)}
          />
        )
      })()}

      {showLists && (
        <Modal title="Your tier lists" onClose={() => setShowLists(false)} wide>
          <ListsPanelBody data={data} touch={false} onDone={() => setShowLists(false)} />
        </Modal>
      )}

      {showFilters && (
        <Modal title="Song pool" onClose={() => setShowFilters(false)}>
          <FiltersPanelBody data={data} touch={false} />
        </Modal>
      )}

      {editingTier && (
        <TierEditPopover
          tier={editingTier}
          canDelete={tiers.length > 1}
          onChange={updateTier}
          onDelete={() => deleteTier(editingTier.id)}
          onClose={() => setEditingTier(null)}
        />
      )}
    </div>
  )
}
