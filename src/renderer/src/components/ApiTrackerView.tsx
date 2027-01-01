import { useCascade } from '../hooks/useCascade'
import { openSongPage } from '../lib/songPage'
import { useContentMotion } from '../hooks/useContentMotion'
import { MotionOverlay } from './MotionOverlay'
import { useState, useEffect, useCallback, useRef, useMemo, memo } from 'react'
import {
  Search, Play, Loader2, Music2, X, Check, AudioLines,
  LayoutList, Rows3, Info, ListPlus, ListFilter,
  ChevronUp, ChevronDown, MoreHorizontal, Plus, ListMusic, PackageOpen,
  CheckSquare2, Square, Link2, Layers, LayoutGrid, Mic2, CalendarDays, ChevronLeft, ChevronRight, Users,
  AlertTriangle, Pencil, Clock, Timer, User, MapPin, Folder, SlidersHorizontal, Download, Type, HardDrive, Shuffle,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { useShallow } from 'zustand/react/shallow'
import { AlbumArtThumbnail } from './AlbumArtThumbnail'
import SongContextMenu from './SongContextMenu'
import FilePickerModal from './FilePickerModal'
import { CompactGroupRow, useExpandedGroups } from './CompactGroupRow'
import {
  apiFetch, apiPeek, loadAllSongs, OMIT_BULK, peekTrackerCatalog, fetchTrackerCatalog, songToTrack, parseDuration, buildStreamUrl, CATEGORY_LABELS, CATEGORY_COLORS,
  JWApiSong, JWApiStats, JWApiEra,
  parseBrowseEntries, JWApiBrowseResponse, resolveSessionEditSource,
} from '../lib/juicewrldApi'
import { openZipTarget, saveItems } from '../lib/clientZip'
import { preloadView } from '../lib/lazyViews'
import { startCdnFileDownload } from '../hooks/useCdnFileDownload'
import { CdnDownloadToast } from './CdnDownloadToast'
import { Track } from '../types'
import * as userApi from '../lib/userApi'
import { playlistSongIds } from '../lib/playlistItems'
import { addSongsInBackground } from '../lib/optimisticPlaylist'
import { useCanEdit, useCanManage, isPrimaryChannelSlug } from '../hooks/useChannelRoles'
import { loadRecentlyAddedMap } from '../lib/changesApi'
import { peekSessionEditOverride, setSessionEditOverride } from '../lib/sessionEditOverrides'
import { resolveSongFile } from '../lib/sessionEditsApi'
import { lookupInBulk } from '../lib/bulkLookups'
import { triggerDownload } from '../lib/apiFilesShared'
import { versionsEnabled, linkSongVersion, getOwnVersionMeta, setGroupVersionTitle, proposeVersionChange } from '../lib/versionsApi'
import type { SongVersionMeta } from '../lib/versionsApi'
import { fetchAllCompactGroups, filterCompactGroups, invalidateCompactGroupsCache, subscribeCompactGroupsInvalidation } from '../lib/compactGroups'
import type { CompactGroup } from '../lib/compactGroups'
import { useVirtualWindow, useVariableVirtualWindow } from '../hooks/useVirtualWindow'
import { runLog } from '../lib/runLog'
import { showAppToast } from '../lib/appToast'
import { formatDuration, formatTotalDuration, displayDate, dateSortValue, compareDates } from '../lib/format'
import { parseSearchQuery, matchesFieldFilters, filterApiFields, filterWants, searchSongs, textMatches } from '../lib/trackerSearch'
import { groupBuySongIds } from '../lib/groupBuysApi'
import { SAVED_SEARCH_EVENT, TRACKER_SEARCH_EVENT, fieldToken, takeSavedSearch } from '../lib/trackerNav'
import { isSearch, type SearchSetup } from '../lib/savedSearches'
import SavedSearches from './SavedSearches'
import TrackerBeats from './TrackerBeats'
import { displaySongName } from '../lib/songPrefs'
import { SearchHelpButton } from './SearchHelpPopover'
import { loadEraFullNames, eraLabel, listEras } from '../lib/eras'
import { useMultiSelect } from '../hooks/useMultiSelect'
import { useLongPress } from '../hooks/useLongPress'
import { startTrackDrag, useDragSelection } from '../lib/trackDrag'
import {
  Category, ViewMode, TrackerTab, TRACKER_TABS, isTrackerTab,
  EraColor, ERA_COLOR_PALETTE, DEFAULT_ERA_COLOR, GROUP_CATEGORY_PRIORITY, groupCategory,
  saveTrackerSearch, MIN_PLAUSIBLE_RECORD_YEAR, getInitialSearch,
  SNIPPET_CONTEXT_CHARS, getLyricSnippet, MONTH_LABELS, buildMonthGrid,
  extractDateKeys, dateKey, isValidYMD,
} from '../lib/apiTrackerShared'
import { useLyricSearch } from '../lib/useLyricSearch'
import { songDates, DAY_EVENT_KINDS, DAY_EVENT_LABELS, type DayEventKind } from '../lib/onThisDay'
import TrackerFieldMenu from './TrackerFieldMenu'
import type { TrackerFieldMenuState } from './TrackerFieldMenu'
import {
  TRACKER_FIELD_MAP, DEFAULT_DETAIL_FIELDS, DEFAULT_LIST_COLUMNS, MAX_DETAIL_FIELDS, MAX_LIST_COLUMNS,
} from '../lib/trackerFields'
import type { TrackerFieldKey } from '../lib/trackerFields'
import { reorderField, apiFieldsFor, useTrackerOmit, OPTIONAL_SONG_FIELDS } from '../lib/trackerFields'
import { useFieldDrag } from '../hooks/useFieldDrag'
import ContextMenu, { AnchoredContextMenu } from './ContextMenu'
import ThemedSelect from './ThemedSelect'
import SelectionBar, { SELECT_BTN, SELECT_BTN_MAIN, SELECT_LINK, SelectionBarRoom } from './SelectionBar'
import { GlassSegmented } from './GlassSegmented'
import { GLASS_SEARCH, GLASS_SEARCH_WRAP, glassToolButton, glassPillButton } from './glassControls'
import ApiFilesView from './ApiFilesView'
import GrailButton, { isGrailable } from './GrailButton'
import { RowRating } from './StarRating'
import { useGrailsStore } from '../store/grailsStore'
import { ListeningDot } from './SongExtras'
import { SkeletonCards, SkeletonRows } from './Skeletons'


const LS_TRACKER_VIEW = 'api-tracker:viewMode'
const LS_TRACKER_COMPACT = 'api-tracker:compactView'
const LS_TRACKER_CALENDAR_MONTH = 'api-tracker:calendarMonth'
const LS_TRACKER_CATEGORY_FILTER = 'api-tracker:categoryFilter'
const LS_TRACKER_ERA_FILTER = 'api-tracker:eraFilter'
const LS_TRACKER_ORDER_FIELD = 'api-tracker:orderField'
const LS_TRACKER_ORDER_DIR = 'api-tracker:orderDir'

let savedTrackerScrollTop = 0

function getInitialSetFilter(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? new Set(parsed) : new Set()
  } catch { return new Set() }
}

function safeSetLS(key: string, value: string): void {
  try { localStorage.setItem(key, value) } catch (e) { console.warn(`[ApiTrackerView] failed to save "${key}":`, e) }
}

type OrderField = 'name' | 'credited_artists' | 'era__name' | 'category' | 'length' | 'date_added' | 'date_leaked' | 'grails'
const ORDER_FIELDS: ReadonlySet<string> = new Set<OrderField>(['name', 'credited_artists', 'era__name', 'category', 'length', 'date_added', 'date_leaked'])

// Defined at module scope (not inline in render) so React keeps a stable
// component identity across re-renders - an inline definition gets recreated
// every render, which makes React unmount/remount the buttons on every
// state update (e.g. every page loaded while sorting), causing a visible
// flicker instead of a smooth active/inactive toggle.
const SortBtn = ({ field, label, className, orderField, orderDir, onClick, onContextMenu, title }: {
  field: OrderField
  label: string
  className?: string
  orderField: OrderField | null
  orderDir: 'asc' | 'desc'
  onClick: (field: OrderField) => void
  onContextMenu?: (e: React.MouseEvent) => void
  title?: string
}): JSX.Element => {
  const active = orderField === field
  return (
    <button
      onClick={() => onClick(field)}
      onContextMenu={onContextMenu}
      title={title}
      className={`flex items-center gap-0.5 text-xs font-medium uppercase tracking-wider transition-colors ${active ? 'text-accent' : 'text-text-muted hover:text-text-secondary'} ${className ?? ''}`}
    >
      {label}
      {active
        ? orderDir === 'asc' ? <ChevronUp size={10} /> : <ChevronDown size={10} />
        : <span className="w-2.5" />}
    </button>
  )
}

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// ─── Stats bar ────────────────────────────────────────────────────────────────
function StatsBar({ stats, waiting, found, onPlay, onShuffle, onQueue }: {
  stats: JWApiStats | null
  /** The numbers are still on their way. */
  waiting: boolean
  /** The songs a search or filter left, or null while the whole catalogue is listed. */
  found: JWApiSong[] | null
  onPlay: () => void
  onShuffle: () => void
  onQueue: () => void
}): JSX.Element {
  const summary = useMemo(() => found && {
    seconds: found.reduce((sum, song) => sum + (song.path ? parseDuration(song.length) : 0), 0),
    playable: found.filter((song) => !!song.path).length,
  }, [found])
  if (found && summary) {
    const btn = 'flex items-center gap-1.5 h-7 px-3 rounded-full text-xs font-medium bg-[var(--fill)] text-text-secondary hover:text-text-primary hover:bg-[var(--fill-strong)] transition-colors disabled:opacity-40 disabled:pointer-events-none'
    const none = summary.playable === 0
    return (
      <div className="flex items-center gap-1.5 h-8 mb-3 px-1 overflow-x-auto no-scrollbar">
        <span className="text-text-primary font-bold text-base shrink-0">{found.length.toLocaleString()}</span>
        <span className="text-text-muted text-xs shrink-0 mr-2">
          {found.length === 1 ? 'song' : 'songs'}{summary.seconds >= 60 && ` · ${formatTotalDuration(summary.seconds)}`}
          {summary.playable < found.length && ` · ${(found.length - summary.playable).toLocaleString()} without audio`}
        </span>
        <button onClick={onPlay} disabled={none} className={btn} title="Play what's listed"><Play size={12} fill="currentColor" />Play</button>
        <button onClick={onShuffle} disabled={none} className={btn} title="Shuffle what's listed"><Shuffle size={12} />Shuffle</button>
        <button onClick={onQueue} disabled={none} className={btn} title="Add what's listed to the queue"><ListPlus size={13} />Queue</button>
      </div>
    )
  }
  if (!stats) return <div className="flex items-center h-8 mb-3 px-1">{waiting && <div className="h-3.5 w-72 rounded-full bg-[var(--fill)] animate-pulse" />}</div>
  const cats: [string, number][] = [
    ['Released', stats.category_stats.released],
    ['Unreleased', stats.category_stats.unreleased],
    ['Unsurfaced', stats.category_stats.unsurfaced],
    ['Sessions', stats.category_stats.recording_session],
  ]
  return (
    <div className="flex items-center gap-3 h-8 mb-3 px-1 overflow-x-auto no-scrollbar">
      <div className="flex items-center gap-1.5 shrink-0">
        <span className="text-text-primary font-bold text-base">{stats.total_songs.toLocaleString()}</span>
        <span className="text-text-muted text-xs">songs</span>
      </div>
      <div className="w-px h-4 bg-[var(--border)] shrink-0" />
      {cats.map(([label, count]) => (
        <div key={label} className="flex items-center gap-1 shrink-0">
          <span className="text-text-muted text-xs">{label}</span>
          <span className="text-text-secondary text-xs font-medium">{count.toLocaleString()}</span>
        </div>
      ))}
    </div>
  )
}

// ─── Category sidebar ─────────────────────────────────────────────────────────
// Category/era are checkbox multi-selects (OR'd within each group) rather
// than the old radio-style single pick - "All" / "All eras" just clears the
// respective set instead of being one more option inside it.
const CAT_SIDEBAR: { key: Exclude<Category, ''>; label: string }[] = [
  { key: 'released',          label: 'Released' },
  { key: 'unreleased',        label: 'Unreleased' },
  { key: 'unsurfaced',        label: 'Unsurfaced' },
  { key: 'recording_session', label: 'Sessions' },
]

function SidebarCheckRow({ label, count, checked, onClick }: {
  label: string
  count?: number
  checked: boolean
  onClick: () => void
}): JSX.Element {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-sm transition-colors text-left ${
        checked ? 'bg-accent/12 text-accent font-medium' : 'text-text-secondary hover:text-text-primary hover:bg-surface-raised'
      }`}
    >
      {checked
        ? <CheckSquare2 size={14} className="text-accent shrink-0" />
        : <Square size={14} className="text-text-muted opacity-40 shrink-0" />}
      <span className="flex-1 truncate">{label}</span>
      {count !== undefined && (
        <span className={`text-[0.625rem] tabular-nums ml-1 ${checked ? 'text-accent/70' : 'text-text-muted'}`}>
          {count.toLocaleString()}
        </span>
      )}
    </button>
  )
}

// Popover version of the old always-on sidebar - opens from the filter
// button next to the search box, closes on outside click/Escape like
// SearchHelpPopover, and only takes up space while actually in use.
function FilterPopover({
  stats, eras, selectedCategories, selectedEras, onCategory, onEra, onClearCategories, onClearEras, onClearAll, onClose,
  libraryFilter, onLibraryFilter, hasLibrary, snippetFilter, onSnippetFilter,
}: {
  stats: JWApiStats | null
  eras: JWApiEra[]
  selectedCategories: Set<Category>
  selectedEras: Set<string>
  onCategory: (c: Category) => void
  onEra: (e: string) => void
  onClearCategories: () => void
  onClearEras: () => void
  onClearAll: () => void
  onClose: () => void
  libraryFilter: 'all' | 'have' | 'missing'
  onLibraryFilter: (f: 'all' | 'have' | 'missing') => void
  hasLibrary: boolean
  /** Only songs with linked snippets (docs/47-snippets.md). */
  snippetFilter: boolean
  onSnippetFilter: (on: boolean) => void
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const fullEraNames = useStore((s) => s.fullEraNames)

  useEffect(() => {
    const handle = (e: MouseEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const handleKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') onClose() }
    document.addEventListener('mousedown', handle)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handle)
      document.removeEventListener('keydown', handleKey)
    }
  }, [onClose])

  const counts: Record<string, number | undefined> = {
    released:          stats?.category_stats.released,
    unreleased:        stats?.category_stats.unreleased,
    unsurfaced:        stats?.category_stats.unsurfaced,
    recording_session: stats?.category_stats.recording_session,
  }
  const hasFilters = selectedCategories.size > 0 || selectedEras.size > 0 || libraryFilter !== 'all' || snippetFilter

  return (
    <div
      ref={ref}
      className="absolute right-0 top-full mt-2 w-64 max-h-96 overflow-y-auto menu-glass is-panel z-50 !p-3"
    >
      <div className="flex items-center justify-between mb-1">
        <p className="text-text-primary text-xs font-semibold">Filters</p>
        {hasFilters && (
          <button onClick={onClearAll} className="text-accent text-[0.6875rem] font-medium hover:underline">
            Clear all
          </button>
        )}
      </div>

      <p className="text-[0.625rem] font-bold uppercase tracking-widest text-text-muted pt-2 pb-1">Category</p>
      <div className="flex flex-col gap-0.5">
        <SidebarCheckRow
          label="All"
          count={stats?.total_songs}
          checked={selectedCategories.size === 0}
          onClick={onClearCategories}
        />
        {CAT_SIDEBAR.map((cat) => (
          <SidebarCheckRow
            key={cat.key}
            label={cat.label}
            count={counts[cat.key]}
            checked={selectedCategories.has(cat.key)}
            onClick={() => onCategory(cat.key)}
          />
        ))}
      </div>

      {eras.length > 0 && (
        <>
          <p className="text-[0.625rem] font-bold uppercase tracking-widest text-text-muted pt-3 pb-1">Era</p>
          <div className="flex flex-col gap-0.5">
            <SidebarCheckRow label="All eras" checked={selectedEras.size === 0} onClick={onClearEras} />
            {eras.map((era) => (
              <SidebarCheckRow
                key={era.id}
                label={eraLabel(era.name, fullEraNames)}
                checked={selectedEras.has(era.name)}
                onClick={() => onEra(era.name)}
              />
            ))}
          </div>
        </>
      )}

      <p className="text-[0.625rem] font-bold uppercase tracking-widest text-text-muted pt-3 pb-1">Media</p>
      <div className="flex flex-col gap-0.5">
        <SidebarCheckRow label="Has snippets" checked={snippetFilter} onClick={() => onSnippetFilter(!snippetFilter)} />
      </div>

      <p className="text-[0.625rem] font-bold uppercase tracking-widest text-text-muted pt-3 pb-1">Offline downloads</p>
      <div className="flex flex-col gap-0.5">
        <SidebarCheckRow label="All songs" checked={libraryFilter === 'all'} onClick={() => onLibraryFilter('all')} />
        <SidebarCheckRow label="Downloaded offline" checked={libraryFilter === 'have'} onClick={() => onLibraryFilter('have')} />
        <SidebarCheckRow label="Not downloaded" checked={libraryFilter === 'missing'} onClick={() => onLibraryFilter('missing')} />
      </div>
      {!hasLibrary && libraryFilter === 'have' && (
        <p className="text-[0.6875rem] text-text-muted pt-1.5">Nothing downloaded offline yet - right-click a song and choose "Download offline" first.</p>
      )}
    </div>
  )
}

// ─── Context menu ─────────────────────────────────────────────────────────────
// Per-song right-click menu lives in SongContextMenu.tsx (shared across every
// place a song can be right-clicked - Tracker, Liked Songs, Playlists, the
// Player bar, WRLD). Only the bulk multi-select menu below is local to the
// Tracker, since bulk actions don't apply anywhere else.
interface BulkContextMenuState {
  x: number
  y: number
  /** The playlists flyout has been opened - only then is each playlist
   *  fetched to see which already hold the whole selection. */
  showPlaylists: boolean
}

function BulkContextMenu({
  state,
  onClose,
  count,
  onAddToQueue,
  onDownloadZip,
  onPlaylistsOpen,
  playlists,
  account,
  onAddToPlaylist,
  onLogin,
  canLinkVersions,
  onLinkVersions,
  canBulkEdit,
  onBulkEdit,
  canAddToPlaylist,
  canAddToQueue,
  contained,
}: {
  state: BulkContextMenuState
  onClose: () => void
  count: number
  onAddToQueue: () => void
  onDownloadZip: () => void
  onPlaylistsOpen: () => void
  playlists: userApi.PlaylistSummary[]
  account: userApi.AccountUser | null
  onAddToPlaylist: (id: number) => void
  onLogin: () => void
  canLinkVersions: boolean
  onLinkVersions: () => void
  /** Editors/admins only - opens the bulk editor for the whole selection. */
  canBulkEdit: boolean
  onBulkEdit: () => void
  /** False when any selected song is a session/unsurfaced (playlists don't
   *  support those) - hides "Add to playlist" entirely rather than silently
   *  adding only the eligible ones. */
  canAddToPlaylist: boolean
  /** False unless every selected song is both eligible and has a path. */
  canAddToQueue: boolean
  /** Playlist ids that already contain every eligible selected song. */
  contained: Set<number>
}): JSX.Element {
  return (
    <ContextMenu
      x={state.x}
      y={state.y}
      onClose={onClose}
      zIndex={9999}
      title={`${count} ${count === 1 ? 'song' : 'songs'} selected`}
      className="w-52"
      flyoutClassName="w-56"
      items={[
        {
          label: 'Add to queue',
          icon: ListPlus,
          disabled: !canAddToQueue,
          hint: !canAddToQueue ? "Sessions/unsurfaced songs can't be queued" : undefined,
          onSelect: onAddToQueue,
        },
        canAddToPlaylist && {
          label: 'Add to playlist',
          icon: Plus,
          onOpen: onPlaylistsOpen,
          children: account
            ? playlists.map(p => ({ label: p.name, icon: ListMusic, checked: contained.has(p.id), onSelect: () => onAddToPlaylist(p.id) }))
            : [],
          childrenEmpty: account ? 'No playlists yet.' : undefined,
          childrenFooter: !account ? (
            <div className="p-1">
              <p className="text-xs text-text-muted mb-2">Log in to save to playlists.</p>
              <button onClick={onLogin} className="w-full py-1.5 rounded-lg bg-accent/15 text-accent text-xs font-semibold">
                Log in
              </button>
            </div>
          ) : undefined,
        },
        canLinkVersions && { label: 'Link versions', icon: Link2, onSelect: onLinkVersions },
        canBulkEdit && { label: 'Edit', icon: Pencil, onSelect: onBulkEdit },
        'divider',
        { label: 'Download', icon: PackageOpen, onSelect: onDownloadZip },
      ]}
    />
  )
}

// ─── Action buttons (shared) ──────────────────────────────────────────────────
function SongActions({
  song, onInfo, onContextMenu, size = 14,
}: {
  /** Unsurfaced songs get the grail trophy. */
  song?: { id: number; category: string }
  /** Left out where the row has no room for it (the menu opens the page too). */
  onInfo?: () => void
  onContextMenu: (e: React.MouseEvent) => void
  size?: number
}): JSX.Element {
  return (
    <>
      {song && isGrailable(song.category) && (
        <span onMouseDown={(e) => e.stopPropagation()} className="shrink-0">
          <GrailButton songId={song.id} category={song.category} size={size} />
        </span>
      )}
      {onInfo && (
        <button
          className="opacity-0 group-hover:opacity-100 p-1.5 rounded-lg hover:bg-surface-raised text-text-muted hover:text-text-primary transition-all shrink-0"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); onInfo() }}
          title="Song page"
        >
          <Info size={size} />
        </button>
      )}
      <button
        className="opacity-0 group-hover:opacity-100 p-1.5 rounded-lg hover:bg-surface-raised text-text-muted hover:text-text-primary transition-all shrink-0"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); onContextMenu(e) }}
        title="More options"
      >
        <MoreHorizontal size={size} />
      </button>
    </>
  )
}

// ─── List columns ─────────────────────────────────────────────────────────────
// The List view's columns after Title are user-chosen (see lib/trackerFields).
// Each column has a fixed width so header cells and row cells line up; the
// four original columns keep their original widths/alignment and interactive
// cells (Era / Category filter on click), everything else is plain text.
const LIST_COLUMN_WIDTH: Partial<Record<TrackerFieldKey, string>> = {
  artist: 'w-32', era: 'w-36', category: 'w-24', length: 'w-12',
}
const listColumnWidth = (key: TrackerFieldKey): string => LIST_COLUMN_WIDTH[key] ?? 'w-36'
const LIST_COLUMN_SORT: Partial<Record<TrackerFieldKey, OrderField>> = {
  artist: 'credited_artists', era: 'era__name', category: 'category', length: 'length',
  date_leaked: 'date_leaked',
}
// Compact-view member rows only line up under the compact header's Category
// column, so they ignore the user's column choice.
const COMPACT_MEMBER_COLUMNS: TrackerFieldKey[] = ['category', 'length']

function ListCell({ field, song, selectMode, fullEraNames, onEraClick, onCategoryClick }: {
  field: TrackerFieldKey
  song: JWApiSong
  selectMode: boolean
  fullEraNames: boolean
  onEraClick: (era: string) => void
  onCategoryClick: (cat: Category) => void
}): JSX.Element {
  const w = listColumnWidth(field)
  if (field === 'era' && song.era?.name && !selectMode) {
    const label = eraLabel(song.era.name, fullEraNames)
    return (
      <button
        onClick={() => onEraClick(song.era!.name)}
        className={`hidden md:block text-text-muted text-xs truncate ${w} shrink-0 text-left hover:text-accent transition-colors`}
        title={`Filter by era: ${label}`}
      >
        {label}
      </button>
    )
  }
  if (field === 'category') {
    const cls = `hidden md:block text-xs px-1.5 py-0.5 rounded border shrink-0 ${w} text-center ${CATEGORY_COLORS[song.category] ?? 'text-text-muted bg-surface border-[var(--border)]'}`
    const label = CATEGORY_LABELS[song.category] ?? song.category
    return selectMode
      ? <span className={cls}>{label}</span>
      : (
        <button onClick={() => onCategoryClick(song.category as Category)} className={`${cls} transition-colors hover:opacity-80`} title="Filter by category">
          {label}
        </button>
      )
  }
  if (field === 'length') {
    return <span className={`hidden md:block text-text-muted text-xs ${w} shrink-0 tabular-nums`}>{formatDuration(parseDuration(song.length), '--:--')}</span>
  }
  const v = TRACKER_FIELD_MAP.get(field)!.get(song, fullEraNames)
  return (
    <span className={`hidden md:block text-xs truncate ${w} shrink-0 ${v ? 'text-text-muted' : 'text-text-muted/50'}`} title={v || undefined}>
      {v || '—'}
    </span>
  )
}

// Drag-reorder for the in-place drop targets (column headers, field labels).
// Read the layout fresh from the store so memoized rows needn't re-render
// just to carry the current order in a callback.
function reorderDetailFields(from: number, to: number): void {
  const s = useStore.getState()
  s.setTrackerDetailFields(reorderField(s.trackerDetailFields, from, to))
}
function reorderListColumns(from: number, to: number): void {
  const s = useStore.getState()
  s.setTrackerListColumns(reorderField(s.trackerListColumns, from, to))
}

// One user-chosen List column header: drag it onto another header to reorder
// (like the nav tabs), click to sort (or, for unsortable columns, open the
// column picker), right-click to swap/hide it.
function ListColumnHeader({ field, index, orderField, orderDir, onSort, onMenu }: {
  field: TrackerFieldKey
  index: number
  orderField: OrderField | null
  orderDir: 'asc' | 'desc'
  onSort: (field: OrderField) => void
  onMenu: (index: number, e: React.MouseEvent) => void
}): JSX.Element {
  const drag = useFieldDrag('list', index, reorderListColumns)
  const label = TRACKER_FIELD_MAP.get(field)!.label
  const align = field === 'category' ? 'justify-center' : ''
  const sortField = LIST_COLUMN_SORT[field]
  const menu = (e: React.MouseEvent): void => { e.preventDefault(); onMenu(index, e) }
  return (
    <div
      {...drag.props}
      className={`${listColumnWidth(field)} shrink-0 flex min-w-0 rounded cursor-grab active:cursor-grabbing ${drag.over ? 'ring-1 ring-accent' : ''}`}
    >
      {sortField ? (
        <SortBtn
          field={sortField} label={label} className={`w-full min-w-0 ${align}`}
          orderField={orderField} orderDir={orderDir} onClick={onSort}
          onContextMenu={menu} title="Click to sort · drag to reorder · right-click to change column"
        />
      ) : (
        <button
          onClick={menu}
          onContextMenu={menu}
          className={`w-full min-w-0 flex items-center ${align} text-xs font-medium uppercase tracking-wider text-text-muted hover:text-text-secondary transition-colors`}
          title="Click to change column · drag to reorder"
        >
          <span className="truncate">{label}</span>
        </button>
      )}
    </div>
  )
}

/** Anchors a field menu just under the clicked element. */
function fieldMenuAnchor(e: React.MouseEvent, index: number): TrackerFieldMenuState {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  return { x: r.left, y: r.bottom + 4, index }
}

// ─── Song row (list mode) ─────────────────────────────────────────────────────
const SongRow = memo(function SongRow({
  song, onPlay, onCategoryClick, onEraClick, onInfo, onContextMenu,
  selectMode, selected, onToggleSelect, versionLabel, compact, lazyCover,
}: {
  song: JWApiSong
  onPlay: (song: JWApiSong) => void
  onCategoryClick: (cat: Category) => void
  onEraClick: (era: string) => void
  onInfo: (song: JWApiSong) => void
  onContextMenu: (song: JWApiSong, e: React.MouseEvent) => void
  selectMode: boolean
  selected: boolean
  onToggleSelect: (song: JWApiSong) => void
  /** Shown next to the title when this row is a member of a compact-view
   *  group (e.g. "v1", "TV Mix") - this song's own label within the group. */
  versionLabel?: string | null
  /** Compact-view member row: shows only Category/Time (the compact header
   *  has no columns for the rest) so the Category badge lines up under the
   *  same header cell whether the row above it is a collapsed group or an
   *  expanded version. */
  compact?: boolean
  /** Rows outside a virtual window (the Overview lists) load their
   *  covers lazily, so a long list doesn't request every cover at once. */
  lazyCover?: boolean
}): JSX.Element {
  // This song's personal override, if any. Selecting just this song's row keeps
  // the map's other churn from re-rendering the row, and songToTrack picks up
  // the custom cover from the same source on the render this triggers.
  const pref = useStore((s) => s.songPrefs[song.id])
  const fullEraNames = useStore((s) => s.fullEraNames)
  const listColumns = useStore((s) => s.trackerListColumns)
  const showRowRatings = useStore((s) => s.showRowRatings)
  const track = songToTrack(song)
  const title = pref?.name || song.name
  const altTitles = song.track_titles ?? []
  const canPlay = !!song.path
  const longPress = useLongPress()

  return (
    <div
      className={`group flex items-center gap-3 px-3 py-2.5 md:py-2 hover:bg-[var(--fill)] active:bg-[var(--fill)] rounded-lg transition-colors cursor-default ${selected ? 'bg-accent/10' : ''}`}
      onClick={(e) => { if (longPress.consumeFired()) return; if (e.ctrlKey || e.metaKey || selectMode) onToggleSelect(song) }}
      onDoubleClick={() => { if (!selectMode) openSongPage(song.id) }}
      onContextMenu={(e) => { e.preventDefault(); onContextMenu(song, e) }}
      draggable={canPlay} data-track-drag
      onDragStart={(e) => { longPress.cancel(); startTrackDrag(e, songToTrack(song)) }}
      {...longPress.bind(() => onToggleSelect(song))}
    >
      {selectMode && (
        <div className="shrink-0">
          {selected
            ? <CheckSquare2 size={17} className="text-accent" />
            : <Square size={17} className="text-text-muted opacity-50" />}
        </div>
      )}

      {/* Cover art */}
      <div className="relative shrink-0 w-10 h-10 md:w-9 md:h-9 rounded overflow-hidden bg-surface-overlay">
        <AlbumArtThumbnail track={track} size={36} shimmer={false} eager={!lazyCover} />
        {canPlay && !selectMode && (
          <button
            className="absolute inset-0 items-center justify-center bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity hidden md:flex"
            onClick={(e) => { e.stopPropagation(); onPlay(song) }}
            title="Play"
          >
            <Play size={14} fill="white" className="text-white ml-0.5" />
          </button>
        )}
      </div>

      {/* Title */}
      <div className="flex-1 min-w-[100px]">
        <div className="flex items-center gap-2 min-w-0">
          <p className="text-text-primary text-sm font-medium truncate">
            {title}
            {versionLabel && <span className="text-text-muted font-normal"> ({versionLabel})</span>}
          </p>
          <ListeningDot songId={song.id} />
        </div>
        <p className="md:hidden text-text-muted text-xs truncate mt-0.5">
          {song.credited_artists || 'Juice WRLD'}
          {song.era?.name ? ` · ${eraLabel(song.era.name, fullEraNames)}` : ''}
        </p>
        {altTitles.length > 0 && (
          <p className="hidden md:block text-text-muted text-xs truncate">{altTitles.join(' · ')}</p>
        )}
      </div>

      {/* Desktop-only columns - the user's chosen set (compact member rows
          use a fixed pair that lines up under the compact header). */}
      {(compact ? COMPACT_MEMBER_COLUMNS : listColumns).map((key) => (
        <ListCell
          key={key}
          field={key}
          song={song}
          selectMode={selectMode}
          fullEraNames={fullEraNames}
          onEraClick={onEraClick}
          onCategoryClick={onCategoryClick}
        />
      ))}

      {/* A fixed slot whether or not the song has ratings, so the columns
          before it line up under the header (an unsized star shifted them).
          Compact member rows skip it to stay level with the group rows. */}
      {!compact && showRowRatings && (
        <div className="hidden md:flex items-center shrink-0 w-10">
          <RowRating song={song} />
        </div>
      )}

      {/* Desktop action buttons. Room for three (an unsurfaced song has the
          trophy too), or they spill over the rating. The room stays while
          selecting, or the columns move off their headers. */}
      <div className={`hidden md:flex items-center justify-end gap-0.5 shrink-0 ${compact ? 'w-14' : 'w-[84px]'}`}>
        {!selectMode && <SongActions song={song} onInfo={compact ? undefined : () => onInfo(song)} onContextMenu={(e) => onContextMenu(song, e)} />}
      </div>

      {/* Mobile: more + play */}
      {!selectMode && (
        <div className="md:hidden flex items-center shrink-0">
          <button
            className="p-2 text-text-muted active:text-accent transition-colors"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); onContextMenu(song, e) }}
            title="More options"
          >
            <MoreHorizontal size={16} />
          </button>
          {canPlay && (
            <button
              className="p-2 text-text-muted active:text-accent transition-colors"
              onClick={() => onPlay(song)}
              title="Play"
            >
              <Play size={17} />
            </button>
          )}
        </div>
      )}
    </div>
  )
})
// Memoized so toggling one selection only re-renders that row, not every
// rendered row. This depends on all the callbacks passed in (onPlay, onInfo,
// onContextMenu, onCategoryClick, onEraClick, onToggleSelect) being stable
// (useCallback) - otherwise the default shallow prop compare never matches and
// the memo is a no-op. Without it, compact view froze when selecting songs
// across many expanded groups.

// ─── Song row (detailed mode) ─────────────────────────────────────────────────
// One labeled metadata cell in the detailed-row field grid. Values are
// single-line truncated (full text on hover via title) so every row keeps
// the fixed height the virtual window depends on.
function DetailField({ label, value, className, index, onLabelClick }: {
  label: string
  value: string | null | undefined
  className?: string
  /** Slot index - the label's drag-to-reorder position. */
  index: number
  /** Makes the label a button that opens the field picker for this slot
   *  (and a drag handle for reordering it). */
  onLabelClick?: (e: React.MouseEvent) => void
}): JSX.Element {
  const drag = useFieldDrag('detail', index, reorderDetailFields)
  const v = value?.trim() || ''
  // rem-valued rather than `text-[9px]` so the label tracks app text size
  // like the value below it does - see useScaledRowH.
  const labelCls = 'text-[0.5625rem] uppercase tracking-wider text-text-muted/70 leading-tight truncate'
  return (
    <div className={`min-w-0 ${className ?? ''}`}>
      {onLabelClick ? (
        <button
          {...drag.props}
          className={`${labelCls} block max-w-full text-left rounded-sm hover:text-accent transition-colors cursor-grab active:cursor-grabbing ${drag.over ? 'ring-1 ring-accent text-accent' : ''}`}
          onClick={(e) => { e.stopPropagation(); onLabelClick(e) }}
          onDoubleClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          title={`Click to change or hide ${label} · drag to reorder`}
        >
          {label}
        </button>
      ) : (
        <p className={labelCls}>{label}</p>
      )}
      <p className={`text-xs truncate ${v ? 'text-text-secondary' : 'text-text-muted/50'}`} title={v || undefined}>
        {v || '—'}
      </p>
    </div>
  )
}

// Detailed view trades row density for inline metadata: the fields that
// otherwise only show up in SongInfoModal (producers, engineers, recording
// dates/locations, leak info, file names…) are laid out in a fixed grid on
// every row. The grid is a *fixed* set of cells (empty ones render "—")
// so all rows share one height - required by the virtual window's fixed
// stride. Mobile shows a 2-column subset; md: widens to 4 columns and adds
// the rarer fields.
const DetailedSongRow = memo(function DetailedSongRow({
  song, onPlay, onCategoryClick, onEraClick, onInfo, onContextMenu,
  selectMode, selected, onToggleSelect, onFieldMenu,
}: {
  song: JWApiSong
  onPlay: (song: JWApiSong) => void
  onCategoryClick: (cat: Category) => void
  onEraClick: (era: string) => void
  onInfo: (song: JWApiSong) => void
  onContextMenu: (song: JWApiSong, e: React.MouseEvent) => void
  selectMode: boolean
  selected: boolean
  onToggleSelect: (song: JWApiSong) => void
  onFieldMenu?: (index: number, e: React.MouseEvent) => void
}): JSX.Element {
  const pref = useStore((s) => s.songPrefs[song.id])
  const fullEraNames = useStore((s) => s.fullEraNames)
  const detailFields = useStore((s) => s.trackerDetailFields)
  const track = songToTrack(song)
  const title = pref?.name || song.name
  const canPlay = !!song.path
  const longPress = useLongPress()

  return (
    <div
      className={`group flex gap-3 px-3 py-2 h-full overflow-hidden rounded-lg border border-[var(--border)] hover:bg-[var(--fill)] active:bg-[var(--fill)] transition-colors cursor-default ${selected ? 'bg-accent/10' : ''}`}
      onClick={(e) => { if (longPress.consumeFired()) return; if (e.ctrlKey || e.metaKey || selectMode) onToggleSelect(song) }}
      onDoubleClick={() => { if (!selectMode) openSongPage(song.id) }}
      onContextMenu={(e) => { e.preventDefault(); onContextMenu(song, e) }}
      draggable={canPlay} data-track-drag
      onDragStart={(e) => { longPress.cancel(); startTrackDrag(e, songToTrack(song)) }}
      {...longPress.bind(() => onToggleSelect(song))}
    >
      {selectMode && (
        <div className="shrink-0 pt-1">
          {selected
            ? <CheckSquare2 size={17} className="text-accent" />
            : <Square size={17} className="text-text-muted opacity-50" />}
        </div>
      )}

      {/* Cover art */}
      <div className="relative shrink-0 w-12 h-12 md:w-14 md:h-14 rounded overflow-hidden bg-surface-overlay">
        <AlbumArtThumbnail track={track} size={56} shimmer={false} eager />
        {canPlay && !selectMode && (
          <button
            className="absolute inset-0 items-center justify-center bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity hidden md:flex"
            onClick={(e) => { e.stopPropagation(); onPlay(song) }}
            title="Play"
          >
            <Play size={16} fill="white" className="text-white ml-0.5" />
          </button>
        )}
      </div>

      <div className="flex-1 min-w-0">
        {/* Title row: name + artist + era/category badges + duration + actions */}
        <div className="flex items-center gap-1.5 min-w-0">
          <p className="text-text-primary text-sm font-medium truncate">{title}</p>
          <ListeningDot songId={song.id} />
          <span className="hidden md:block text-text-muted text-xs truncate shrink-0 max-w-[160px]">
            {song.credited_artists || 'Juice WRLD'}
          </span>
          {song.era?.name && (
            <button
              onClick={(e) => { e.stopPropagation(); if (!selectMode) onEraClick(song.era!.name) }}
              className="hidden md:block text-text-muted text-[0.5625rem] uppercase tracking-wide bg-surface px-1.5 py-0.5 rounded border border-[var(--border)] truncate max-w-[140px] shrink-0 hover:text-accent hover:border-accent/40 transition-colors"
              title={`Filter by era: ${eraLabel(song.era.name, fullEraNames)}`}
            >
              {eraLabel(song.era.name, fullEraNames)}
            </button>
          )}
          <button
            onClick={(e) => { e.stopPropagation(); if (!selectMode) onCategoryClick(song.category as Category) }}
            className={`hidden md:block text-[0.5625rem] uppercase tracking-wide px-1.5 py-0.5 rounded border shrink-0 transition-colors hover:opacity-80 ${CATEGORY_COLORS[song.category] ?? 'text-text-muted bg-surface border-[var(--border)]'}`}
            title="Filter by category"
          >
            {CATEGORY_LABELS[song.category] ?? song.category}
          </button>
          <span className="ml-auto flex items-center gap-2 shrink-0">
            <RowRating song={song} showCount />
            <span className="text-text-muted text-xs tabular-nums">{formatDuration(parseDuration(song.length), '--:--')}</span>
          </span>
          {!selectMode && (
            <div className="hidden md:flex items-center gap-0.5 shrink-0">
              <SongActions song={song} onInfo={() => onInfo(song)} onContextMenu={(e) => onContextMenu(song, e)} />
            </div>
          )}
          {!selectMode && (
            <div className="md:hidden flex items-center shrink-0">
              <button
                className="p-1 text-text-muted active:text-accent transition-colors"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); onContextMenu(song, e) }}
                title="More options"
              >
                <MoreHorizontal size={16} />
              </button>
              {canPlay && (
                <button
                  className="p-1 text-text-muted active:text-accent transition-colors"
                  onClick={(e) => { e.stopPropagation(); onPlay(song) }}
                  title="Play"
                >
                  <Play size={16} />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Mobile subtitle - artist/era/category live here instead of badges */}
        <p className="md:hidden text-text-muted text-xs truncate mt-0.5">
          {song.credited_artists || 'Juice WRLD'}
          {song.era?.name ? ` · ${eraLabel(song.era.name, fullEraNames)}` : ''}
          {` · ${CATEGORY_LABELS[song.category] ?? song.category}`}
        </p>

        {/* Metadata field grid - the user's chosen fields (lib/trackerFields).
            Every row renders the same cell set (empty ones show "—") so all
            rows share one height; click a label to swap/hide that field,
            drag it onto another label to reorder. */}
        {detailFields.length > 0 && (
          <div className="mt-1.5 grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-1">
            {detailFields.map((key, i) => {
              const f = TRACKER_FIELD_MAP.get(key)!
              return (
                <DetailField
                  key={key}
                  index={i}
                  label={f.label}
                  value={f.get(song, fullEraNames)}
                  className={i >= DETAIL_FIELDS_BELOW_MD ? 'hidden md:block' : undefined}
                  onLabelClick={onFieldMenu && !selectMode ? (e) => onFieldMenu(i, e) : undefined}
                />
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
})

// ─── Virtualized lists ────────────────────────────────────────────────────────
// Row heights in this view are responsive (40px thumb + py-2.5 on mobile,
// 36px + py-2 at md:), so the virtual-window strides below need to know
// which side of the md: breakpoint we're on.
function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia('(min-width: 768px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)')
    const onChange = (e: MediaQueryListEvent): void => setIsDesktop(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return isDesktop
}

// Rows are absolutely positioned at a fixed pixel stride so the virtual window
// can place them without measuring the DOM - but their contents are rem-sized,
// so Settings → App text size grows the text inside a box that would otherwise
// stay put. The row clips its overflow and the page scroller only knows about
// the (unchanged) total height, so the spilled text isn't merely ugly, it's
// unreachable. Scaling the stride by the same factor keeps the box and its
// contents in step.
function useScaledRowH(desktopH: number, mobileH: number): number {
  const isDesktop = useIsDesktop()
  const appTextScale = useStore((s) => s.appTextScale)
  return Math.round((isDesktop ? desktopH : mobileH) * appTextScale)
}

// ─── Compact-view group list (virtualized) ────────────────────────────────────
// Compact view renders every titled version group app-wide (1200+ rows, each
// with cover art). Mounted all at once, that's enough DOM that a single
// expand/collapse (one relayout + style recalc across all of it) could hang
// the renderer outright - the same many-rows failure mode useVirtualWindow
// already solves for the local library. Groups and the expanded groups'
// member rows are flattened into one fixed-stride row list so only the
// visible slice is ever mounted.
type CompactListRow =
  | { key: string; kind: 'group'; group: CompactGroup<JWApiSong> }
  | { key: string; kind: 'member'; item: JWApiSong; meta: SongVersionMeta; isLast: boolean }
  // A group holding one song: nothing to collapse, so it shows as the song
  // itself (as Playlists' compact view does).
  | { key: string; kind: 'single'; item: JWApiSong }

function CompactGroupList({
  scrollRef, groups, expanded, onToggleGroup, onGroupContextMenu,
  onPlay, onCategoryClick, onEraClick, onInfo, onContextMenu,
  selectMode, selected, onToggleSelect,
}: {
  scrollRef: React.RefObject<HTMLDivElement>
  groups: CompactGroup<JWApiSong>[]
  expanded: Set<number>
  onToggleGroup: (group: CompactGroup<JWApiSong>) => void
  onGroupContextMenu: (group: CompactGroup<JWApiSong>, e: React.MouseEvent) => void
  onPlay: (song: JWApiSong) => void
  onCategoryClick: (cat: Category) => void
  onEraClick: (era: string) => void
  onInfo: (song: JWApiSong) => void
  onContextMenu: (song: JWApiSong, e: React.MouseEvent) => void
  selectMode: boolean
  selected: Map<number, JWApiSong>
  onToggleSelect: (song: JWApiSong) => void
}): JSX.Element {
  const contentRef = useRef<HTMLDivElement>(null)
  const cascade = useCascade(groups.length > 0)

  // Row stride mirrors CompactGroupRow/SongRow's natural height plus the 2px
  // gap the old space-y-0.5 flow layout provided - absolutely positioned rows
  // have to encode that spacing themselves.
  const rowH = useScaledRowH(52, 60)
  const stride = rowH + 2

  const rows = useMemo(() => {
    const out: CompactListRow[] = []
    for (const group of groups) {
      if (group.members.length === 1) {
        out.push({ key: `g${group.groupId}`, kind: 'single', item: group.members[0].item })
        continue
      }
      out.push({ key: `g${group.groupId}`, kind: 'group', group })
      if (expanded.has(group.groupId)) {
        group.members.forEach((m, i) => out.push({
          key: `g${group.groupId}-s${m.item.id}`, kind: 'member',
          item: m.item, meta: m.meta, isLast: i === group.members.length - 1,
        }))
      }
    }
    return out
  }, [groups, expanded])

  const { start, end, totalHeight } = useVirtualWindow(scrollRef, contentRef, rows.length, stride)

  return (
    <div ref={contentRef} className={cascade ? 'rows-cascade' : undefined} style={{ height: totalHeight, position: 'relative' }}>
      {rows.slice(start, end).map((row, i) => {
        const top = (start + i) * stride
        if (row.kind === 'group') {
          const cat = groupCategory(row.group.members)
          return (
            <div key={row.key} style={{ position: 'absolute', top, left: 0, right: 0, height: rowH }}>
              <CompactGroupRow
                coverTrack={songToTrack(row.group.members[0].item)}
                title={row.group.title}
                count={row.group.members.length}
                expanded={expanded.has(row.group.groupId)}
                onToggle={() => onToggleGroup(row.group)}
                onContextMenu={(e) => onGroupContextMenu(row.group, e)}
                categoryLabel={CATEGORY_LABELS[cat] ?? cat}
                categoryClassName={CATEGORY_COLORS[cat]}
              />
            </div>
          )
        }
        if (row.kind === 'single') {
          return (
            <div key={row.key} style={{ position: 'absolute', top, left: 0, right: 0, height: rowH }}>
              <SongRow
                song={row.item}
                onPlay={onPlay}
                onCategoryClick={onCategoryClick}
                onEraClick={onEraClick}
                onInfo={onInfo}
                onContextMenu={onContextMenu}
                selectMode={selectMode}
                selected={selected.has(row.item.id)}
                onToggleSelect={onToggleSelect}
                compact
              />
            </div>
          )
        }
        return (
          <div
            key={row.key}
            className="ml-4 pl-4 border-l border-[var(--border)]"
            // Non-last member wrappers span the full stride so the indent
            // rail stays continuous across the 2px row gap.
            style={{ position: 'absolute', top, left: 0, right: 0, height: row.isLast ? rowH : stride }}
          >
            <SongRow
              song={row.item}
              onPlay={onPlay}
              onCategoryClick={onCategoryClick}
              onEraClick={onEraClick}
              onInfo={onInfo}
              onContextMenu={onContextMenu}
              selectMode={selectMode}
              selected={selected.has(row.item.id)}
              onToggleSelect={onToggleSelect}
              versionLabel={row.meta.version}
              compact
            />
          </div>
        )
      })}
    </div>
  )
}

// ─── Flat song list / grid (virtualized) ──────────────────────────────────────
// The flat views accumulate without bound - infinite scroll appends pages
// forever, and sort mode outright loads the whole ~2500-song catalog (that
// load is what originally hung the renderer hard enough to look like a PC
// freeze; see the tracker-sort runLog breadcrumbs). Windowing caps the
// mounted rows/cards at what's visible regardless of how many songs are
// loaded.
interface VirtualSongsProps {
  scrollRef: React.RefObject<HTMLDivElement>
  songs: JWApiSong[]
  onPlay: (song: JWApiSong) => void
  onCategoryClick: (cat: Category) => void
  onEraClick: (era: string) => void
  onInfo: (song: JWApiSong) => void
  onContextMenu: (song: JWApiSong, e: React.MouseEvent) => void
  selectMode: boolean
  selected: Map<number, JWApiSong>
  onToggleSelect: (song: JWApiSong) => void
}

function VirtualSongList({
  scrollRef, songs, onPlay, onCategoryClick, onEraClick, onInfo, onContextMenu,
  selectMode, selected, onToggleSelect,
}: VirtualSongsProps): JSX.Element {
  const contentRef = useRef<HTMLDivElement>(null)
  const cascade = useCascade(songs.length > 0)
  const rowH = useScaledRowH(52, 60)
  const stride = rowH + 2 // + the old space-y-0.5 gap
  const { start, end, totalHeight } = useVirtualWindow(scrollRef, contentRef, songs.length, stride)
  return (
    <div ref={contentRef} className={cascade ? 'rows-cascade' : undefined} style={{ height: totalHeight, position: 'relative' }}>
      {songs.slice(start, end).map((song, i) => (
        <div key={song.id} style={{ position: 'absolute', top: (start + i) * stride, left: 0, right: 0, height: rowH }}>
          <SongRow
            song={song}
            onPlay={onPlay}
            onCategoryClick={onCategoryClick}
            onEraClick={onEraClick}
            onInfo={onInfo}
            onContextMenu={onContextMenu}
            selectMode={selectMode}
            selected={selected.has(song.id)}
            onToggleSelect={onToggleSelect}
          />
        </div>
      ))}
    </div>
  )
}

// Detailed rows are taller than list rows (title line + the metadata grid -
// 4 columns at md:, 2 below), but still fixed-height - DetailedSongRow clips
// overflow, so the stride below just has to match its natural height with a
// little headroom. The grid's row count follows the user's field count, so
// height = chrome + grid rows, floored at the cover art's height. (The
// defaults - 12 fields, 3 rows - come out at the original 136/152.)
const DETAIL_ROW_BASE_DESKTOP = 43
const DETAIL_ROW_BASE_MOBILE = 59
const DETAIL_GRID_ROW_H = 31
const DETAIL_ROW_MIN_DESKTOP = 74
const DETAIL_ROW_MIN_MOBILE = 66
/** Below md: only the first few fields fit the 2-column grid. */
const DETAIL_FIELDS_BELOW_MD = 6
function detailRowHeights(fieldCount: number): [desktop: number, mobile: number] {
  return [
    Math.max(DETAIL_ROW_MIN_DESKTOP, DETAIL_ROW_BASE_DESKTOP + Math.ceil(fieldCount / 4) * DETAIL_GRID_ROW_H),
    Math.max(DETAIL_ROW_MIN_MOBILE, DETAIL_ROW_BASE_MOBILE + Math.ceil(Math.min(fieldCount, DETAIL_FIELDS_BELOW_MD) / 2) * DETAIL_GRID_ROW_H),
  ]
}
const DETAIL_ROW_GAP = 6 // bordered card-style rows want more breathing room than the flat list's 2px

function VirtualSongDetailList({
  scrollRef, songs, onPlay, onCategoryClick, onEraClick, onInfo, onContextMenu,
  selectMode, selected, onToggleSelect, onFieldMenu,
}: VirtualSongsProps & { onFieldMenu: (index: number, e: React.MouseEvent) => void }): JSX.Element {
  const contentRef = useRef<HTMLDivElement>(null)
  const cascade = useCascade(songs.length > 0)
  const fieldCount = useStore((s) => s.trackerDetailFields.length)
  const rowH = useScaledRowH(...detailRowHeights(fieldCount))
  const stride = rowH + DETAIL_ROW_GAP
  const { start, end, totalHeight } = useVirtualWindow(scrollRef, contentRef, songs.length, stride)
  return (
    <div ref={contentRef} className={cascade ? 'rows-cascade' : undefined} style={{ height: totalHeight, position: 'relative' }}>
      {songs.slice(start, end).map((song, i) => (
        <div key={song.id} style={{ position: 'absolute', top: (start + i) * stride, left: 0, right: 0, height: rowH }}>
          <DetailedSongRow
            song={song}
            onPlay={onPlay}
            onCategoryClick={onCategoryClick}
            onEraClick={onEraClick}
            onInfo={onInfo}
            onContextMenu={onContextMenu}
            selectMode={selectMode}
            selected={selected.has(song.id)}
            onToggleSelect={onToggleSelect}
            onFieldMenu={onFieldMenu}
          />
        </div>
      ))}
    </div>
  )
}

// ─── Song card (grid mode) ────────────────────────────────────────────────────
// Mirrors juicewrldapi.com's own grid card: a wide cover with the category
// badge pinned to it, then the title, a fixed stack of primary metadata lines,
// the collapsible detail sections (Engineers / Recording Details / File Names /
// Instrumentals / Additional Info / Important Dates), and a queue · play ·
// download footer.
//
// Every fixed part of the card is given an explicit height below so the grid
// can compute row offsets without measuring the DOM - see GRID_* constants and
// VirtualSongGrid. That's also why the primary metadata lines and the section
// headers always render (empty values fall back to "—") instead of being
// dropped when a song lacks them.

interface CardSection {
  key: string
  label: string
  icon: JSX.Element
  /** Label/value pairs shown when the section is expanded. */
  fields: (song: JWApiSong) => [string, string | null | undefined][]
}

const CARD_SECTIONS: CardSection[] = [
  {
    key: 'engineers', label: 'Engineers', icon: <Users size={13} />,
    fields: (s) => [['Engineers', s.engineers]],
  },
  {
    key: 'recording', label: 'Recording details', icon: <MapPin size={13} />,
    fields: (s) => [
      ['Locations', s.recording_locations],
      ['Record dates', s.record_dates],
      ['Bitrate', s.bitrate],
    ],
  },
  // `original_key` is the song's key in the API's source JSON (the docs call it
  // "Original JSON Key"), not a musical key - findSessionZips searches on it as
  // a stand-in for the name. It reads as a title, so it belongs with the other
  // title fields rather than next to Bitrate under Recording Details, where the
  // label invited exactly the wrong reading.
  {
    key: 'titles', label: 'Titles', icon: <Type size={13} />,
    fields: (s) => [
      ['Original name', s.original_key],
      ['Session titles', s.session_titles],
      ['Alt titles', (s.track_titles ?? []).join(' · ')],
    ],
  },
  {
    key: 'files', label: 'File names', icon: <Folder size={13} />,
    fields: (s) => [['File names', s.file_names]],
  },
  {
    key: 'instrumentals', label: 'Instrumentals', icon: <SlidersHorizontal size={13} />,
    fields: (s) => [
      ['Instrumentals', s.instrumentals],
      ['Instrumental names', s.instrumental_names],
    ],
  },
  {
    key: 'additional', label: 'Additional info', icon: <Info size={13} />,
    fields: (s) => [
      ['Additional information', s.additional_information],
      ['Notes', s.notes],
    ],
  },
  {
    key: 'dates', label: 'Important dates', icon: <CalendarDays size={13} />,
    fields: (s) => [
      ['Date leaked', displayDate(s.date_leaked)],
      ['Preview date', displayDate(s.preview_date)],
      ['Release date', displayDate(s.release_date)],
      ['Dates', s.dates],
    ],
  },
]

// Grid cards show every optional field between the expandable sections, the
// status line (leak type + dates) and "Produced by" - nearly every optional
// field - so a grid-view bulk fetch keeps the lot.
const GRID_API_FIELDS: string[] = [...OPTIONAL_SONG_FIELDS]

// One primary metadata line (icon + text), fixed height (scaled by app text size).
function CardMetaLine({ icon, height, children }: { icon: JSX.Element; height: number; children: React.ReactNode }): JSX.Element {
  return (
    <div className="flex items-center gap-2 text-text-secondary text-[0.6875rem]" style={{ height }}>
      <span className="shrink-0 text-text-muted">{icon}</span>
      <span className="truncate min-w-0">{children}</span>
    </div>
  )
}

const SongCard = memo(function SongCard({
  song, coverH, m, onPlay, onQueue, onCategoryClick, onEraClick, onInfo, onContextMenu,
  selectMode, selected, onToggleSelect, expandedSections, onToggleSection,
}: {
  song: JWApiSong
  /** Cover height in px (3:2 of the card width). */
  coverH: number
  /** Box heights for the card's fixed sections, scaled by app text size. */
  m: GridMetrics
  onPlay: (song: JWApiSong) => void
  onQueue: (track: Track) => void
  onCategoryClick: (cat: Category) => void
  onEraClick: (era: string) => void
  onInfo: (song: JWApiSong) => void
  onContextMenu: (song: JWApiSong, e: React.MouseEvent) => void
  selectMode: boolean
  selected: boolean
  onToggleSelect: (song: JWApiSong) => void
  /** Section keys currently open on this card. Owned by the grid, since row
   *  heights depend on how many sections are expanded. */
  expandedSections: ReadonlySet<string>
  onToggleSection: (songId: number, sectionKey: string) => void
}): JSX.Element {
  const pref = useStore((s) => s.songPrefs[song.id])
  const fullEraNames = useStore((s) => s.fullEraNames)
  const track = songToTrack(song)
  const title = pref?.name || song.name
  const canPlay = !!song.path
  const longPress = useLongPress()

  const detailsRef = useRef<HTMLDivElement>(null)
  useContentMotion(detailsRef, [...expandedSections].sort().join(','))

  // The site's status line: leak type, then the release/leak date after it.
  const statusDate = song.release_date
    ? `Released ${displayDate(song.release_date)}`
    : song.date_leaked ? `Leaked ${displayDate(song.date_leaked)}` : ''

  return (
    // Hover highlights the border only. Tinting the card body would land on the
    // same color as the section header boxes below, which reads as those boxes
    // disappearing under the cursor.
    <div
      className={`group flex flex-col h-full overflow-hidden rounded-2xl border transition-colors ${selected ? 'border-accent bg-accent/10' : 'bg-[var(--glass-pane)] border-[var(--border)] hover:border-accent/40'}`}
      onClick={(e) => { if (longPress.consumeFired()) return; if (e.ctrlKey || e.metaKey || selectMode) onToggleSelect(song) }}
      onDoubleClick={() => { if (!selectMode) openSongPage(song.id) }}
      onContextMenu={(e) => { e.preventDefault(); onContextMenu(song, e) }}
      draggable={canPlay} data-track-drag
      onDragStart={(e) => { longPress.cancel(); startTrackDrag(e, songToTrack(song)) }}
      {...longPress.bind(() => onToggleSelect(song))}
    >
      {/* Cover */}
      <div className="relative shrink-0 w-full bg-surface-overlay" style={{ height: coverH }}>
        {/* fill mode: the art covers the 3:2 box rather than taking a square
            px size, so covers crop the way the site's grid does. */}
        <AlbumArtThumbnail track={track} fill res={512} className="w-full h-full" shimmer={false} eager />

        {selectMode ? (
          <div className="absolute top-2 left-2">
            {selected
              ? <CheckSquare2 size={18} className="text-accent drop-shadow" />
              : <Square size={18} className="text-white/80 drop-shadow" />}
          </div>
        ) : (
          canPlay && (
            <button
              className="absolute inset-0 hidden md:flex items-center justify-center bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity"
              onClick={(e) => { e.stopPropagation(); onPlay(song) }}
              title="Play"
            >
              <span className="w-10 h-10 rounded-full bg-white/90 flex items-center justify-center">
                <Play size={18} fill="black" className="text-black ml-0.5" />
              </span>
            </button>
          )
        )}

        {/* Category badge - the site pins it to the cover's top-right corner */}
        {selectMode ? (
          <span className={`absolute top-2 right-2 text-[0.625rem] font-medium px-2 py-0.5 rounded-full border backdrop-blur-sm ${CATEGORY_COLORS[song.category] ?? 'text-text-muted bg-surface border-[var(--border)]'}`}>
            {CATEGORY_LABELS[song.category] ?? song.category}
          </span>
        ) : (
          <button
            onClick={(e) => { e.stopPropagation(); onCategoryClick(song.category as Category) }}
            className={`absolute top-2 right-2 text-[0.625rem] font-medium px-2 py-0.5 rounded-full border backdrop-blur-sm transition-opacity hover:opacity-80 ${CATEGORY_COLORS[song.category] ?? 'text-text-muted bg-surface border-[var(--border)]'}`}
            title="Filter by category"
          >
            {CATEGORY_LABELS[song.category] ?? song.category}
          </button>
        )}
      </div>

      {/* Body */}
      <div className="flex flex-col px-3 py-3 min-w-0" style={{ height: m.bodyH }}>
        <p
          className="text-text-primary text-sm font-semibold leading-tight overflow-hidden shrink-0"
          style={{ height: m.titleH, display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2 }}
          title={title}
        >
          {title}
        </p>

        <div className="mt-1.5 shrink-0">
          <CardMetaLine icon={<Clock size={m.iconSize} />} height={m.metaRowH}>
            {song.era?.name ? (
              <button
                onClick={(e) => { e.stopPropagation(); if (!selectMode) onEraClick(song.era!.name) }}
                className="hover:text-accent transition-colors"
                title={`Filter by era: ${eraLabel(song.era.name, fullEraNames)}`}
              >
                Era: {eraLabel(song.era.name, fullEraNames)}
              </button>
            ) : <span className="text-text-muted">Era: —</span>}
          </CardMetaLine>
          <CardMetaLine icon={<User size={m.iconSize} />} height={m.metaRowH}>{song.credited_artists || 'Juice WRLD'}</CardMetaLine>
          <CardMetaLine icon={<Music2 size={m.iconSize} />} height={m.metaRowH}>
            {song.producers ? `Produced by: ${song.producers}` : <span className="text-text-muted">Produced by: —</span>}
          </CardMetaLine>
          <CardMetaLine icon={<Timer size={m.iconSize} />} height={m.metaRowH}>
            <span className="tabular-nums">{formatDuration(parseDuration(song.length), '--:--')}</span>
            <RowRating song={song} className="ml-2" showCount />
          </CardMetaLine>
          <CardMetaLine icon={<Info size={m.iconSize} />} height={m.metaRowH}>
            {song.leak_type || <span className="text-text-muted">—</span>}
            {statusDate && <span className="text-accent"> ({statusDate})</span>}
          </CardMetaLine>
        </div>

        {/* Collapsible detail sections */}
        <div ref={detailsRef} className="mt-2 flex flex-col gap-1 shrink-0">
          {CARD_SECTIONS.map((section) => {
            const open = expandedSections.has(section.key)
            return (
              <div key={section.key}>
                <button
                  onClick={(e) => { e.stopPropagation(); onToggleSection(song.id, section.key) }}
                  aria-expanded={open}
                  className={`w-full flex items-center gap-2 px-2 rounded-md border text-text-secondary text-[0.6875rem] transition-colors outline-none focus-visible:border-accent ${
                    open
                      ? 'bg-[var(--fill-strong)] border-accent/40 text-text-primary'
                      : 'bg-[var(--fill)] border-transparent hover:bg-[var(--fill-strong)]'
                  }`}
                  style={{ height: m.sectionH }}
                >
                  <span className="shrink-0 text-text-muted">{section.icon}</span>
                  <span className="truncate min-w-0 text-left flex-1">{section.label}</span>
                  <ChevronDown size={m.iconSize} className={`shrink-0 text-text-muted control-motion ${open ? 'rotate-180' : ''}`} />
                </button>
                {open && (
                  // Fixed-height scroller: keeps the card's height a pure
                  // function of how many sections are open, which is what lets
                  // the grid position rows without measuring.
                  <div
                    className="mt-1 px-2 py-1.5 rounded-md bg-[var(--fill)] overflow-y-auto"
                    style={{ height: m.sectionBodyH }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {section.fields(song).map(([label, value]) => (
                      <div key={label} className="mb-1 last:mb-0">
                        <p className="text-[0.5625rem] uppercase tracking-wider text-text-muted/70 leading-tight">{label}</p>
                        <p className={`text-[0.6875rem] break-words ${value?.trim() ? 'text-text-secondary' : 'text-text-muted/50'}`}>
                          {value?.trim() || '—'}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>

        {/* Footer: add to queue · play · download */}
        <div className="mt-auto pt-2 flex items-center gap-1.5 shrink-0" style={{ height: m.footerBoxH }}>
          <button
            onClick={(e) => { e.stopPropagation(); onQueue(track) }}
            disabled={!canPlay}
            className="shrink-0 h-full px-3 rounded-full bg-[var(--fill)] hover:bg-[var(--fill-strong)] text-text-secondary disabled:opacity-40 transition-colors"
            title="Add to queue"
          >
            <ListPlus size={15} />
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); onPlay(song) }}
            disabled={!canPlay}
            className="flex-1 min-w-0 h-full flex items-center justify-center gap-1.5 rounded-full bg-[var(--fill)] hover:bg-[var(--fill-strong)] text-text-primary text-xs font-medium disabled:opacity-40 transition-colors"
            title={canPlay ? 'Play' : 'No file available'}
          >
            <Play size={14} fill="currentColor" /> PLAY
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation()
              // The primary channel unless it's a session whose file lives
              // in another comp - only the primary one is safe for the P2P CDN.
              void resolveSongFile(song).then((f) => {
                if (isPrimaryChannelSlug(useStore.getState().channels, f.channel)) void startCdnFileDownload(f.path, `${title}.mp3`, f.url, undefined, song.id)
                else triggerDownload(f.url, `${title}.mp3`)
              }, (err) => showAppToast(`Couldn't download: ${(err as Error).message}`, { tone: 'error' }))
            }}
            disabled={!canPlay}
            className="shrink-0 h-full px-3 rounded-full bg-[var(--fill)] hover:bg-[var(--fill-strong)] text-text-secondary disabled:opacity-40 transition-colors"
            title="Download"
          >
            <Download size={15} />
          </button>
        </div>
      </div>
    </div>
  )
})

// ─── Song grid (virtualized) ──────────────────────────────────────────────────
// Cards are laid out on a row grid using the same windowing as the list views -
// a grid of 2500 of these cards is exactly the mount cost virtualization exists
// to avoid. Column count comes from the measured container width rather than
// Tailwind breakpoints, because the row offsets have to be computable in JS.
//
// Card height is deterministic: a fixed body (title clamped to two lines, five
// always-rendered metadata lines, six section headers, footer) plus a fixed
// block per *expanded* section. So a row's height only depends on the largest
// number of sections open on any card in it - no DOM measurement, and rows
// below an expanded card shift by a known amount.
const GRID_MIN_CARD_W = 260
const GRID_GAP = 12
const GRID_COVER_RATIO = 1.5      // cover is 3:2 of the card width

// Every box on a card is an explicit pixel height (see above), which is what
// makes row offsets computable - but it also means the card can't respond to
// Settings → App text size on its own. That setting scales the root font-size,
// so rem-based type grows while these constants don't, and the taller text just
// gets clipped by a box that stayed the same size. So the metrics are derived
// from the scale instead of being fixed: the card's own padding/gaps are rem
// (Tailwind spacing) and already scale, and multiplying the heights through
// keeps them in step. Card text uses rem-valued arbitrary sizes for the same
// reason - `text-[11px]` would ignore the setting entirely.
interface GridMetrics {
  titleH: number
  metaRowH: number
  sectionH: number
  sectionBodyH: number
  sectionGap: number
  footerH: number
  /** Footer row including its pt-2, which is what the card actually reserves. */
  footerBoxH: number
  bodyH: number
  sectionOpenH: number
  /** Icon px size for the glyphs sitting inline with card text. */
  iconSize: number
}

function gridMetrics(scale: number): GridMetrics {
  const px = (base: number): number => Math.round(base * scale)
  const titleH = px(38)             // two lines at leading-tight
  const metaRowH = px(20)
  const sectionH = px(28)
  const sectionBodyH = px(88)       // fixed-height scroller per expanded section
  const sectionGap = px(4)
  const footerH = px(34)
  return {
    titleH, metaRowH, sectionH, sectionBodyH, sectionGap, footerH,
    footerBoxH: footerH + px(8),
    // px-3 py-3 body + title + (mt-1.5 + 5 meta lines) + (mt-2 + headers + gaps) + footer
    bodyH:
      px(24) + titleH
      + px(6) + metaRowH * 5
      + px(8) + sectionH * CARD_SECTIONS.length + sectionGap * (CARD_SECTIONS.length - 1)
      + px(8) + footerH,
    // An expanded section adds its scroller plus the mt-1 above it.
    sectionOpenH: sectionBodyH + px(4),
    iconSize: px(13),
  }
}

function useElementWidth(ref: React.RefObject<HTMLElement>): number {
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = (): void => setWidth(el.clientWidth)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return width
}

function VirtualSongGrid({
  scrollRef, songs, onPlay, onQueue, onCategoryClick, onEraClick, onInfo, onContextMenu,
  selectMode, selected, onToggleSelect,
}: VirtualSongsProps & { onQueue: (track: Track) => void }): JSX.Element {
  const contentRef = useRef<HTMLDivElement>(null)
  const cascade = useCascade(songs.length > 0)
  const width = useElementWidth(contentRef)

  // Card box heights follow Settings → App text size (see gridMetrics). Memoized
  // so the SongCard memo isn't defeated by a fresh object every render.
  const appTextScale = useStore((s) => s.appTextScale)
  const m = useMemo(() => gridMetrics(appTextScale), [appTextScale])

  const cols = Math.max(1, Math.floor((width + GRID_GAP) / (GRID_MIN_CARD_W + GRID_GAP)))
  const cellW = width > 0 ? Math.floor((width - GRID_GAP * (cols - 1)) / cols) : 0
  const coverH = Math.round(cellW / GRID_COVER_RATIO)
  const baseCardH = coverH + m.bodyH
  const rowCount = Math.ceil(songs.length / cols)

  // songId → open section keys. Held here (not in the card) because the card
  // unmounts when it scrolls out of the window, and because row offsets below
  // depend on how many sections each row has open.
  const [openSections, setOpenSections] = useState<Map<number, Set<string>>>(new Map())
  const toggleSection = useCallback((songId: number, key: string): void => {
    setOpenSections((prev) => {
      const next = new Map(prev)
      const cur = new Set(next.get(songId) ?? [])
      if (cur.has(key)) cur.delete(key); else cur.add(key)
      if (cur.size === 0) next.delete(songId); else next.set(songId, cur)
      return next
    })
  }, [])

  // Row offsets. Rows are uniform unless a card in them has sections open, so
  // this is a cheap prefix sum that only differs from `i * stride` for the
  // handful of rows the user has expanded something in.
  const { offsets, totalHeight } = useMemo(() => {
    const out = new Array<number>(rowCount + 1)
    let y = 0
    for (let r = 0; r < rowCount; r++) {
      out[r] = y
      let extra = 0
      if (openSections.size > 0) {
        for (const song of songs.slice(r * cols, r * cols + cols)) {
          const n = openSections.get(song.id)?.size ?? 0
          if (n > extra) extra = n
        }
      }
      y += baseCardH + extra * m.sectionOpenH + GRID_GAP
    }
    out[rowCount] = y
    return { offsets: out, totalHeight: Math.max(0, y - GRID_GAP) }
  }, [rowCount, cols, songs, openSections, baseCardH, m])

  const { start, end } = useVariableVirtualWindow(scrollRef, contentRef, offsets, totalHeight)

  return (
    <div ref={contentRef} className={cascade ? 'rows-cascade' : undefined} style={{ height: totalHeight, position: 'relative' }}>
      {/* flatMap: a nested array per row is keyed by its place in the window,
          so every card was built anew each time the window moved on a row. */}
      {width > 0 && Array.from({ length: end - start }, (_, r) => start + r)
        .flatMap((r) => songs.slice(r * cols, r * cols + cols).map((song, c) => {
          const open = openSections.get(song.id)
          return (
            <div
              key={song.id}
              style={{
                position: 'absolute',
                top: offsets[r],
                left: c * (cellW + GRID_GAP),
                width: cellW,
                height: baseCardH + (open?.size ?? 0) * m.sectionOpenH,
              }}
            >
              <SongCard
                song={song}
                coverH={coverH}
                m={m}
                onPlay={onPlay}
                onQueue={onQueue}
                onCategoryClick={onCategoryClick}
                onEraClick={onEraClick}
                onInfo={onInfo}
                onContextMenu={onContextMenu}
                selectMode={selectMode}
                selected={selected.has(song.id)}
                onToggleSelect={onToggleSelect}
                expandedSections={open ?? EMPTY_SECTIONS}
                onToggleSection={toggleSection}
              />
            </div>
          )
        }))}
    </div>
  )
}
const EMPTY_SECTIONS: ReadonlySet<string> = new Set()

// ─── Lyric search result row ──────────────────────────────────────────────────
// Deliberately its own row type rather than reusing SongRow - the whole point
// of lyric search is surfacing *why* a song matched, so this trades the flat
// list's fixed artist/era/category columns for a quoted lyric snippet with
// the matched text highlighted.
const LyricResultRow = memo(function LyricResultRow({
  song, query, onPlay, onCategoryClick, onEraClick, onInfo, onContextMenu,
  selectMode, selected, onToggleSelect,
}: {
  song: JWApiSong
  query: string
  onPlay: (song: JWApiSong) => void
  onCategoryClick: (cat: Category) => void
  onEraClick: (era: string) => void
  onInfo: (song: JWApiSong) => void
  onContextMenu: (song: JWApiSong, e: React.MouseEvent) => void
  selectMode: boolean
  selected: boolean
  onToggleSelect: (song: JWApiSong) => void
}): JSX.Element {
  const pref = useStore((s) => s.songPrefs[song.id])
  const fullEraNames = useStore((s) => s.fullEraNames)
  const track = songToTrack(song)
  const title = pref?.name || song.name
  const canPlay = !!song.path
  const snippet = useMemo(() => getLyricSnippet(song.lyrics, query), [song.lyrics, query])
  const longPress = useLongPress()

  return (
    <div
      className={`group flex items-start gap-3 px-3 py-3 hover:bg-[var(--fill)] active:bg-[var(--fill)] rounded-lg transition-colors cursor-default ${selected ? 'bg-accent/10' : ''}`}
      onClick={(e) => { if (longPress.consumeFired()) return; if (e.ctrlKey || e.metaKey || selectMode) onToggleSelect(song) }}
      onDoubleClick={() => { if (!selectMode) openSongPage(song.id) }}
      onContextMenu={(e) => { e.preventDefault(); onContextMenu(song, e) }}
      draggable={canPlay} data-track-drag
      onDragStart={(e) => { longPress.cancel(); startTrackDrag(e, songToTrack(song)) }}
      {...longPress.bind(() => onToggleSelect(song))}
    >
      {selectMode && (
        <div className="shrink-0 pt-1.5">
          {selected
            ? <CheckSquare2 size={17} className="text-accent" />
            : <Square size={17} className="text-text-muted opacity-50" />}
        </div>
      )}

      {/* Cover art */}
      <div className="relative shrink-0 w-11 h-11 rounded overflow-hidden bg-surface-overlay">
        {/* Lyric results aren't windowed - Load more appends to one list. */}
        <AlbumArtThumbnail track={track} size={44} shimmer={false} />
        {canPlay && !selectMode && (
          <button
            className="absolute inset-0 items-center justify-center bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity hidden md:flex"
            onClick={(e) => { e.stopPropagation(); onPlay(song) }}
            title="Play"
          >
            <Play size={14} fill="white" className="text-white ml-0.5" />
          </button>
        )}
      </div>

      <div className="flex-1 min-w-0">
        <div className="hidden md:flex items-center gap-1.5 flex-wrap">
          <p className="text-text-primary text-sm font-medium truncate">{title}</p>
          <ListeningDot songId={song.id} />
          <span className="text-text-muted text-xs truncate">{song.credited_artists || 'Juice WRLD'}</span>
          {song.era?.name && (
            <button
              onClick={(e) => { e.stopPropagation(); if (!selectMode) onEraClick(song.era!.name) }}
              className="text-text-muted text-[0.5625rem] uppercase tracking-wide bg-surface px-1.5 py-0.5 rounded border border-[var(--border)] truncate hover:text-accent hover:border-accent/40 transition-colors"
              title={`Filter by era: ${eraLabel(song.era.name, fullEraNames)}`}
            >
              {eraLabel(song.era.name, fullEraNames)}
            </button>
          )}
          <button
            onClick={(e) => { e.stopPropagation(); if (!selectMode) onCategoryClick(song.category as Category) }}
            className={`text-[0.5625rem] uppercase tracking-wide px-1.5 py-0.5 rounded border shrink-0 transition-colors hover:opacity-80 ${CATEGORY_COLORS[song.category] ?? 'text-text-muted bg-surface border-[var(--border)]'}`}
          >
            {CATEGORY_LABELS[song.category] ?? song.category}
          </button>
        </div>

        {/* Mobile: title + a single compact subtitle line instead of the
            wrapping badge row above, matching SongRow's mobile layout. */}
        <p className="md:hidden text-text-primary text-sm font-medium truncate">{title}</p>
        <p className="md:hidden text-text-muted text-xs truncate mt-0.5">
          {song.credited_artists || 'Juice WRLD'}
          {song.era?.name ? ` · ${eraLabel(song.era.name, fullEraNames)}` : ''}
          {` · ${CATEGORY_LABELS[song.category] ?? song.category}`}
        </p>

        {/* Lyric snippet - the reason this song matched */}
        {snippet ? (
          <p className="mt-1 text-xs text-text-secondary italic leading-relaxed line-clamp-2">
            {snippet.before}
            <mark className="bg-accent/20 text-accent not-italic rounded px-0.5">{snippet.match}</mark>
            {snippet.after}
          </p>
        ) : (
          <p className="mt-1 text-xs text-text-muted italic">Lyric preview unavailable</p>
        )}
      </div>

      <span className="hidden md:block text-text-muted text-xs w-12 text-right shrink-0 tabular-nums pt-1.5">{formatDuration(parseDuration(song.length), '--:--')}</span>

      {/* Desktop action buttons */}
      {!selectMode && (
        <div className="hidden md:flex items-center gap-0.5 shrink-0 pt-1">
          <SongActions song={song} onInfo={() => onInfo(song)} onContextMenu={(e) => onContextMenu(song, e)} />
        </div>
      )}

      {/* Mobile: more + play */}
      {!selectMode && (
        <div className="md:hidden flex items-center shrink-0">
          <button
            className="p-2 text-text-muted active:text-accent transition-colors"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); onContextMenu(song, e) }}
            title="More options"
          >
            <MoreHorizontal size={16} />
          </button>
          {canPlay && (
            <button
              className="p-2 text-text-muted active:text-accent transition-colors"
              onClick={() => onPlay(song)}
              title="Play"
            >
              <Play size={17} />
            </button>
          )}
        </div>
      )}
    </div>
  )
})

const LYRIC_PAGE = 50

// Lyric matches from the search box, a page at a time (not windowed: Load more
// appends). Under the song list it is the "Found in the lyrics" section; with a
// `lyrics:` token it is the whole result list.
function LyricMatches({
  songs, query, loading, error, heading, onPlay, onCategoryClick, onEraClick, onInfo, onContextMenu,
  selectMode, selected, onToggleSelect,
}: {
  songs: JWApiSong[]
  query: string
  loading: boolean
  error: string | null
  heading: boolean
  onPlay: (song: JWApiSong) => void
  onCategoryClick: (cat: Category) => void
  onEraClick: (era: string) => void
  onInfo: (song: JWApiSong) => void
  onContextMenu: (song: JWApiSong, e: React.MouseEvent) => void
  selectMode: boolean
  selected: Map<number, JWApiSong>
  onToggleSelect: (song: JWApiSong) => void
}): JSX.Element | null {
  const [shown, setShown] = useState(LYRIC_PAGE)
  const [shownFor, setShownFor] = useState(query)
  if (shownFor !== query) { setShownFor(query); setShown(LYRIC_PAGE) }

  if (songs.length === 0) {
    // Under the song list, stay quiet unless there is something to say.
    if (heading && !loading && !error) return null
    return (
      <div className={`flex items-center justify-center gap-2 text-text-muted ${heading ? 'py-4' : 'h-40'}`}>
        {loading ? (
          <><Loader2 size={heading ? 14 : 18} className="animate-spin" /><span className={heading ? 'text-xs' : 'text-sm'}>Searching lyrics…</span></>
        ) : error ? (
          <span className={heading ? 'text-xs' : 'text-sm'}>Couldn't search lyrics: {error}</span>
        ) : (
          <span className="text-sm">No songs found with lyrics matching "{query}"</span>
        )}
      </div>
    )
  }

  return (
    <div className={heading ? 'mt-2' : ''}>
      {heading && (
        <div className="flex items-center gap-1.5 px-3 pt-2 pb-1 text-text-muted">
          <Mic2 size={13} />
          <span className="text-xs font-semibold uppercase tracking-wide">Found in the lyrics</span>
          <span className="text-xs tabular-nums">· {songs.length.toLocaleString()}</span>
        </div>
      )}
      <div className="space-y-0.5">
        {songs.slice(0, shown).map((song) => (
          <LyricResultRow
            key={song.id}
            song={song}
            query={query}
            onPlay={onPlay}
            onCategoryClick={onCategoryClick}
            onEraClick={onEraClick}
            onInfo={onInfo}
            onContextMenu={onContextMenu}
            selectMode={selectMode}
            selected={selected.has(song.id)}
            onToggleSelect={onToggleSelect}
          />
        ))}
      </div>
      {shown < songs.length ? (
        <div className="flex items-center justify-center py-4">
          <button
            onClick={() => setShown((n) => n + LYRIC_PAGE)}
            className="px-3 py-1.5 bg-[var(--fill)] hover:bg-[var(--fill-strong)] text-text-primary rounded-lg text-xs font-medium transition-colors"
          >
            Show more
          </button>
        </div>
      ) : !heading && (
        <p className="text-center text-text-muted text-xs py-4">{songs.length.toLocaleString()} songs with matching lyrics</p>
      )}
    </div>
  )
}

// ─── Version title prompt (shown after linking, if the group has no title yet) ─
function VersionTitlePromptModal({
  saving, onSave, onSkip, onCancel, propose = false,
}: {
  saving: boolean
  onSave: (title: string) => void
  onSkip: () => void
  /** Backdrop click; Skip when not given. */
  onCancel?: () => void
  /** The link is a proposal still to send, not one already made. */
  propose?: boolean
}): JSX.Element {
  const [value, setValue] = useState('')
  return (
    <MotionOverlay
      className="fixed inset-0 z-[9999] flex items-center justify-center glass-scrim p-4"
      onClick={(e) => { if (e.target === e.currentTarget) (onCancel ?? onSkip)() }}
    >
      <div className="relative bg-surface border border-[var(--border)] modal-glass rounded-2xl shadow-2xl w-full max-w-sm p-5">
        <h3 className="text-text-primary text-sm font-semibold mb-1">{propose ? 'Propose linking these versions' : 'Name this version group'}</h3>
        <p className="text-text-muted text-xs mb-3">
          {propose
            ? 'A trusted account reviews the link before it shows. Give the group a title if it needs one (e.g. "She\'s The One"), or leave the title as it is.'
            : 'These songs are now linked as versions of each other, but the group has no title yet (e.g. "TV Mix", "Alternate").'}
        </p>
        <input
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && value.trim() && !saving) onSave(value.trim()) }}
          placeholder="Version title"
          className="w-full bg-surface-overlay border border-[var(--border)] rounded-lg px-3 py-2 text-sm text-text-primary focus:outline-none mb-3"
        />
        <div className="flex justify-end gap-2">
          <button onClick={onSkip} disabled={saving} className="px-3 py-1.5 text-xs text-text-muted hover:text-text-primary transition-colors disabled:opacity-50">
            {propose ? 'Send without a title' : 'Skip'}
          </button>
          <button
            onClick={() => value.trim() && onSave(value.trim())}
            disabled={!value.trim() || saving}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-medium disabled:opacity-50"
          >
            {saving && <Loader2 size={12} className="animate-spin" />} {propose ? 'Send' : 'Save'}
          </button>
        </div>
      </div>
    </MotionOverlay>
  )
}

// ─── Main view ────────────────────────────────────────────────────────────────
export default function ApiTrackerView(): JSX.Element {
  const {
    playTrack, playNext, addToQueue, account,
    apiTrackerCategory, setApiTrackerCategory,
    apiTrackerEra, setApiTrackerEra,
    apiTrackerTab, setApiTrackerTab,
    setApiFilesPath,
    playlists, refreshPlaylists, setShowUserAuth, likedTrackIds, toggleLike,
    openBulkEditor, fullEraNames, activeChannel, channels, setActiveChannel, offlineTracks,
  } = useStore(useShallow(s => ({
    playTrack: s.playTrack, playNext: s.playNext, addToQueue: s.addToQueue,
    account: s.account,
    apiTrackerCategory: s.apiTrackerCategory, setApiTrackerCategory: s.setApiTrackerCategory,
    apiTrackerEra: s.apiTrackerEra, setApiTrackerEra: s.setApiTrackerEra,
    apiTrackerTab: s.apiTrackerTab, setApiTrackerTab: s.setApiTrackerTab,
    setApiFilesPath: s.setApiFilesPath,
    playlists: s.playlists, refreshPlaylists: s.refreshPlaylists, setShowUserAuth: s.setShowUserAuth,
    likedTrackIds: s.likedTrackIds, toggleLike: s.toggleLike,
    openBulkEditor: s.openBulkEditor,
    fullEraNames: s.fullEraNames,
    activeChannel: s.activeChannel, channels: s.channels, setActiveChannel: s.setActiveChannel,
    offlineTracks: s.offlineTracks,
  })))

  const canEdit = useCanEdit()
  // Trusted accounts link versions straight away; anyone else who can propose
  // sends the link for review (linkProposalIds).
  const canLinkVersions = useCanManage()
  const canProposeLinks = canEdit || canLinkVersions
  const [linkProposalIds, setLinkProposalIds] = useState<number[] | null>(null)
  const [sessionEditOverrideVersion, setSessionEditOverrideVersion] = useState(0)
  const [linkingSessionSong, setLinkingSessionSong] = useState<JWApiSong | null>(null)

  // Full era names aren't in the offline cache seed for every session - fetch
  // once so eraLabel() has something to show once the user opts in.
  useEffect(() => { loadEraFullNames().catch(() => {}) }, [])

  const [trackerTab, setTrackerTab] = useState<TrackerTab>(
    () => (isTrackerTab(apiTrackerTab) ? apiTrackerTab : 'songs'),
  )
  // Deep link is one-shot - consumed into the initial state above, so it must
  // not linger and re-apply on a later render (e.g. after switching tabs by
  // hand and coming back to this view).
  useEffect(() => { if (apiTrackerTab) setApiTrackerTab('') }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const [contextMenu, setContextMenu] = useState<{ song: JWApiSong; x: number; y: number } | null>(null)
  // Field picker for the Detailed grid / List columns (TrackerFieldMenu).
  const [fieldMenu, setFieldMenu] = useState<(TrackerFieldMenuState & { target: 'detail' | 'list' }) | null>(null)
  const closeFieldMenu = useCallback(() => setFieldMenu(null), [])
  const openDetailFieldMenu = useCallback((index: number, e: React.MouseEvent) => {
    setFieldMenu({ target: 'detail', ...fieldMenuAnchor(e, index) })
  }, [])
  const openListFieldMenu = useCallback((index: number, e: React.MouseEvent) => {
    setFieldMenu({ target: 'list', ...fieldMenuAnchor(e, index) })
  }, [])
  const { detailFields, listColumns, showRowRatings, setTrackerDetailFields, setTrackerListColumns } = useStore(useShallow((s) => ({
    detailFields: s.trackerDetailFields,
    listColumns: s.trackerListColumns,
    showRowRatings: s.showRowRatings,
    setTrackerDetailFields: s.setTrackerDetailFields,
    setTrackerListColumns: s.setTrackerListColumns,
  })))
  // Title sort goes by the name the row shows - a personal rename included -
  // so a renamed song moves to where its new name belongs.
  const songPrefs = useStore((s) => s.songPrefs)
  const [bulkContextMenu, setBulkContextMenu] = useState<BulkContextMenuState | null>(null)

  // Multi-select - see the useMultiSelect() call further down (needs
  // compactView/sortedSongs, which aren't defined yet here) for
  // selectMode/selected/toggleSelect/exitSelectMode.
  const [bulkZipStatus, setBulkZipStatus] = useState<'idle' | 'zipping' | 'done' | 'partial' | 'none' | 'error'>('idle')
  const [bulkZipSkipped, setBulkZipSkipped] = useState(0)
  const [showBulkPlaylists, setShowBulkPlaylists] = useState(false)
  const bulkPlBtnRef = useRef<HTMLButtonElement>(null)
  const [bulkLinkStatus, setBulkLinkStatus] = useState<'idle' | 'linking' | 'done' | 'error'>('idle')
  // Shown after a link completes if the resulting group still has no
  // version_title - untitled groups are functionally useless in compact
  // view (see getAllVersionGroups, which only surfaces titled groups).
  const [titlePromptGroupId, setTitlePromptGroupId] = useState<number | null>(null)
  const [savingTitlePrompt, setSavingTitlePrompt] = useState(false)

  // Compact view - shows only songs grouped into a titled version group,
  // collapsed to one row per group; expanding it reveals the individual
  // songs ("versions") nested underneath. Deliberately fetched independently
  // of the Tracker's own paginated `songs` list (see fetchAllCompactGroups)
  // - tying it to sortedSongs previously meant a group's members could be
  // missed if they hadn't scrolled into view yet, and re-querying on every
  // page load compounded into serious lag as more pages loaded.
  const [compactView, setCompactViewState] = useState(() => localStorage.getItem(LS_TRACKER_COMPACT) === 'true')
  const setCompactView = (v: boolean | ((prev: boolean) => boolean)): void => {
    setCompactViewState(prev => {
      const next = typeof v === 'function' ? v(prev) : v
      localStorage.setItem(LS_TRACKER_COMPACT, String(next))
      return next
    })
  }
  const [compactGroups, setCompactGroups] = useState<CompactGroup<JWApiSong>[]>([])
  const [loadingCompact, setLoadingCompact] = useState(false)
  // How compact-view groups are ordered - driven by clicking the "Name" /
  // "Versions" column headers (like the normal list's sortable headers), not
  // a separate control. field null keeps the fetch order (group_id asc).
  type CompactSortField = 'name' | 'versions'
  const [compactSort, setCompactSort] = useState<{ field: CompactSortField | null; dir: 'asc' | 'desc' }>({ field: null, dir: 'asc' })

  // Click cycles: first click sorts by that field (Versions starts most-first,
  // Name starts A–Z), second click flips direction, third click clears back
  // to default order - mirroring the flat list's SortBtn.
  const handleCompactSort = (field: CompactSortField): void => {
    const firstDir: 'asc' | 'desc' = field === 'versions' ? 'desc' : 'asc'
    setCompactSort(prev => {
      if (prev.field !== field) return { field, dir: firstDir }
      if (prev.dir === firstDir) return { field, dir: firstDir === 'asc' ? 'desc' : 'asc' }
      return { field: null, dir: 'asc' }
    })
  }
  const { expanded: expandedGroups, toggle: toggleGroupExpanded, clear: clearExpandedGroups } = useExpandedGroups()

  // Breadcrumb the toggle (same spirit as the tracker-sort breadcrumbs): if a
  // freeze ever lands here again, previous-run.log will name the exact group.
  const handleToggleGroup = (group: CompactGroup<JWApiSong>): void => {
    runLog('compact', `toggle group=${group.groupId} "${group.title}" members=${group.members.length}`)
    toggleGroupExpanded(group.groupId)
  }

  // Read by the compact-groups invalidation subscriber below, which is set up
  // once and so can't close over compactView itself.
  const compactViewRef = useRef(false)
  useEffect(() => { compactViewRef.current = compactView }, [compactView])

  // Bumped by the invalidation subscriber below so an edit made elsewhere
  // (e.g. Editor → Versions) shows up here immediately even while this view
  // stays mounted and compactView never changes.
  const [compactReloadToken, setCompactReloadToken] = useState(0)

  useEffect(() => {
    if (!compactView || !versionsEnabled) { setCompactGroups([]); return }
    let cancelled = false
    setLoadingCompact(true)
    fetchAllCompactGroups().then(groups => {
      if (cancelled) return
      runLog('compact', `loaded ${groups.length} groups (${groups.reduce((n, g) => n + g.members.length, 0)} members)`)
      setCompactGroups(groups)
      setLoadingCompact(false)
    }).catch(e => {
      // Without this, a failed catalog fetch left the "Loading version
      // groups…" spinner up forever (and the rejection unhandled).
      if (cancelled) return
      runLog('compact', 'ERROR loading groups', e as Error)
      setCompactGroups([])
      setLoadingCompact(false)
    })
    return () => { cancelled = true }
  }, [compactView, compactReloadToken])

  useEffect(() => {
    return subscribeCompactGroupsInvalidation(() => {
      if (compactViewRef.current) setCompactReloadToken(t => t + 1)
    })
  }, [])

  // Stale-while-revalidate: seed from the offline cache synchronously so the
  // list renders instantly on open, then the fetch effect below replaces it.
  // The cache is keyed by search text only (see peekTrackerCatalog) - category,
  // era, sort and field filters all apply client-side, so any saved
  // combination of those can use it.
  const [catalog, setCatalog] = useState<JWApiSong[]>(() =>
    peekTrackerCatalog(parseSearchQuery(getInitialSearch()).freeText) ?? [])
  const [siteStats, setStats] = useState<JWApiStats | null>(() => apiPeek<JWApiStats>('/stats/') ?? null)
  const [statsFailed, setStatsFailed] = useState(false)
  const [eras, setEras] = useState<JWApiEra[]>(() => {
    return listEras()
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Bumped by the error state's Retry button to rerun the catalogue fetch.
  const [reloadToken, setReloadToken] = useState(0)

  // The song-list scroll container - CompactGroupList windows against it.
  const listScrollRef = useRef<HTMLDivElement>(null)

  const [viewMode, setViewModeState] = useState<ViewMode>(() => {
    const stored = localStorage.getItem(LS_TRACKER_VIEW)
    return stored === 'detail' || stored === 'grid' ? stored : 'list'
  })
  const [showFilterMenu, setShowFilterMenu] = useState(false)

  const setViewMode = (v: ViewMode): void => { setViewModeState(v); localStorage.setItem(LS_TRACKER_VIEW, v) }

  // No sort picked (or the old 'none' a cleared sort used to store) means the
  // default: Date Leaked, newest first. Clearing a sort goes back to it, so the
  // list is never left in the server's alphabetical order.
  const [orderField, setOrderField] = useState<OrderField | null>(() => {
    const stored = localStorage.getItem(LS_TRACKER_ORDER_FIELD)
    return ORDER_FIELDS.has(stored ?? '') ? (stored as OrderField) : 'date_leaked'
  })
  const [orderDir, setOrderDir] = useState<'asc' | 'desc'>(() => {
    const stored = localStorage.getItem(LS_TRACKER_ORDER_FIELD)
    const picked = stored !== null && stored !== 'none'
    return !picked || localStorage.getItem(LS_TRACKER_ORDER_DIR) === 'desc' ? 'desc' : 'asc'
  })
  useEffect(() => {
    safeSetLS(LS_TRACKER_ORDER_FIELD, orderField ?? 'none')
  }, [orderField])
  useEffect(() => { safeSetLS(LS_TRACKER_ORDER_DIR, orderDir) }, [orderDir])

  const [recentlyAddedMap, setRecentlyAddedMap] = useState<Map<string, string> | null>(null)

  const linkSessionEdit = useCallback((s: JWApiSong): JWApiSong => {
    if (s.category !== 'recording_session') return s
    const { path, length } = resolveSessionEditSource(s)
    return path === s.path && length === s.length ? s : { ...s, path, length }
  }, [sessionEditOverrideVersion])

  // A new search/filter starts the list back at the top. The list itself
  // re-derives (filters) or refetches (search) on its own.
  const resetSongs = useCallback((): void => {
    savedTrackerScrollTop = 0
    listScrollRef.current?.scrollTo({ top: 0 })
  }, [])

  const handleSort = (field: OrderField): void => {
    // Dates start newest-first; everything else starts ascending. Third click goes back to the default.
    const first = field === 'date_leaked' ? 'desc' : 'asc'
    if (orderField === field) {
      if (orderDir !== first) {
        setOrderField('date_leaked'); setOrderDir('desc'); resetSongs()
      } else {
        setOrderDir(first === 'asc' ? 'desc' : 'asc')
      }
    } else {
      setOrderField(field); setOrderDir(first)
    }
  }

  const [search, setSearch] = useState(getInitialSearch)
  const [debouncedSearch, setDebouncedSearch] = useState(getInitialSearch)
  const searchInputRef = useRef<HTMLInputElement>(null)
  // Focus the search box on mount so arriving here (e.g. from the home
  // page's search icon) lands the cursor ready to type instead of just
  // opening the view.
  useEffect(() => { searchInputRef.current?.focus() }, [])
  // Field-qualified tokens (e.g. `artists:"Juice WRLD"`) are stripped out of
  // the query the server sees (searchall has no per-field concept) and
  // applied client-side instead - see the song-list fetch effect below.
  const parsedSearch = useMemo(() => parseSearchQuery(debouncedSearch, { lyrics: true }), [debouncedSearch])
  // A `sort:` token in the search wins over the header sort while it's there
  // (the saved header choice is left alone).
  const activeOrderField: OrderField | null = parsedSearch.sort?.field ?? orderField
  const activeOrderDir = parsedSearch.sort?.dir ?? orderDir
  useEffect(() => {
    if (activeOrderField !== 'date_added') return
    let cancelled = false
    loadRecentlyAddedMap().then((m) => { if (!cancelled) setRecentlyAddedMap(m) }).catch(console.error)
    return () => { cancelled = true }
  }, [activeOrderField])
  // ?omit= for the song-list fetch below: drop whatever display fields the
  // current view/layout and field filters don't read.
  const bulkOmit = useTrackerOmit([
    ...(viewMode === 'grid' ? GRID_API_FIELDS : apiFieldsFor(viewMode === 'list' ? listColumns : detailFields)),
    ...filterApiFields(parsedSearch.filters),
    ...(activeOrderField === 'date_leaked' ? ['date_leaked'] : []),
  ])
  // Sets rather than single values so "Search Settings" can filter by more
  // than one category/era at once (OR'd within each dimension, AND'd across
  // dimensions). Applied client-side over the loaded catalogue - see the
  // song-list fetch effect below.
  const [categoryFilter, setCategoryFilter] = useState<Set<Category>>(() => {
    const valid = new Set(CAT_SIDEBAR.map((c) => c.key as string))
    return new Set([...getInitialSetFilter(LS_TRACKER_CATEGORY_FILTER)].filter((c) => valid.has(c))) as Set<Category>
  })
  const [eraFilter, setEraFilter] = useState<Set<string>>(() => getInitialSetFilter(LS_TRACKER_ERA_FILTER))
  const multiFilterActive = categoryFilter.size > 1 || eraFilter.size > 1
  useEffect(() => {
    safeSetLS(LS_TRACKER_CATEGORY_FILTER, JSON.stringify([...categoryFilter]))
  }, [categoryFilter])
  useEffect(() => {
    safeSetLS(LS_TRACKER_ERA_FILTER, JSON.stringify([...eraFilter]))
  }, [eraFilter])
  // Single-value form for the category <select> - only meaningful when the
  // set has at most one member.
  const categoryParam: Category = categoryFilter.size === 1 ? [...categoryFilter][0] : ''

  const toggleCategoryFilter = useCallback((cat: Category) => {
    setCategoryFilter(prev => {
      const next = new Set(prev)
      if (next.has(cat)) next.delete(cat)
      else next.add(cat)
      return next
    })
  }, [])
  const toggleEraFilter = useCallback((eraName: string) => {
    setEraFilter(prev => {
      const next = new Set(prev)
      if (next.has(eraName)) next.delete(eraName)
      else next.add(eraName)
      return next
    })
  }, [])
  // Electron: narrow to songs that are / aren't downloaded for offline playback.
  const [libraryFilter, setLibraryFilter] = useState<'all' | 'have' | 'missing'>('all')
  // Only songs with linked snippets (the list rows' snippet_count).
  const [snippetFilter, setSnippetFilter] = useState(false)
  const songInLibrary = useCallback((song: JWApiSong): boolean => !!offlineTracks[`jw-${song.id}`], [offlineTracks])
  const matchesFilters = useCallback((song: JWApiSong): boolean => {
    if (categoryFilter.size > 0 && !categoryFilter.has(song.category as Category)) return false
    if (eraFilter.size > 0 && !(song.era && eraFilter.has(song.era.name))) return false
    if (libraryFilter !== 'all') {
      const has = songInLibrary(song)
      if (libraryFilter === 'have' && !has) return false
      if (libraryFilter === 'missing' && has) return false
    }
    if (snippetFilter && !song.snippet_count) return false
    return true
  }, [categoryFilter, eraFilter, libraryFilter, songInLibrary, snippetFilter])

  useEffect(() => {
    if (apiTrackerCategory) { setCategoryFilter(new Set([apiTrackerCategory as Category])); setApiTrackerCategory('') }
    if (apiTrackerEra) { setEraFilter(new Set([apiTrackerEra])); setApiTrackerEra('') }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Lyric search, part of the search box. `lyrics:"..."` lists only songs
  // whose lyrics match; otherwise plain words (3+ characters, shorter ones
  // match half the catalogue) also search lyrics, and the matches the list
  // doesn't already show go under it. Matched against a cached copy of the
  // catalogue that keeps lyrics (the song list's copy omits them).
  const lyricOnly = parsedSearch.lyrics
  const lyricQuery = lyricOnly ?? (parsedSearch.freeText.length >= 3 ? parsedSearch.freeText : '')
  const { all: lyricMatches, loading: lyricsLoading, error: lyricsError } = useLyricSearch(trackerTab === 'songs' ? lyricQuery : '')

  // ── Calendar (separate tab) - songs grouped by the days of their dates ────
  // Fetches the whole catalog once (lazily, on first visiting the tab) since
  // there's no server-side way to filter/group by record_dates - it's parsed
  // out of free text client-side (see extractDateKeys above).
  const [calendarSongs, setCalendarSongs] = useState<JWApiSong[]>([])
  const [calendarLoading, setCalendarLoading] = useState(false)
  const [calendarError, setCalendarError] = useState<string | null>(null)
  const calendarFetchedRef = useRef(false)

  useEffect(() => {
    if (trackerTab !== 'calendar' || calendarFetchedRef.current) return
    calendarFetchedRef.current = true
    setCalendarLoading(true)
    setCalendarError(null)
    apiFetch<JWApiSong[]>('/songs/', { all: 'true', omit: OMIT_BULK })
      .then(setCalendarSongs)
      // Leave the ref unset so coming back to the tab tries again.
      .catch((err) => { calendarFetchedRef.current = false; setCalendarError(err.message) })
      .finally(() => setCalendarLoading(false))
  }, [trackerTab])

  const linkedCalendarSongs = useMemo(() => calendarSongs.map(linkSessionEdit), [calendarSongs, linkSessionEdit])

  // Every dated event on the calendar, not just recordings: a song that
  // surfaced, was first previewed or came out on a day is marked there too.
  // Recordings still come from `extractDateKeys` (it reads numeric dates
  // too); the rest from `songDates`, which sorts each date by its label.
  // `calendarDayGroups` lists a day's songs per event; `calendarByDate` is the
  // same songs flattened in that order, each once (the day's count and queue).
  const { calendarByDate, calendarDayGroups } = useMemo(() => {
    const byDay = new Map<string, Map<DayEventKind, JWApiSong[]>>()
    const add = (key: string, kind: DayEventKind, song: JWApiSong): void => {
      let kinds = byDay.get(key)
      if (!kinds) byDay.set(key, kinds = new Map())
      const list = kinds.get(kind)
      if (!list) kinds.set(kind, [song])
      else if (!list.includes(song)) list.push(song)
    }
    for (const song of linkedCalendarSongs) {
      for (const key of extractDateKeys(song.record_dates)) add(key, 'recorded', song)
      for (const d of songDates(song)) {
        if (isValidYMD(d.year, d.month - 1, d.day)) add(dateKey(d.year, d.month - 1, d.day), d.kind, song)
      }
    }
    const groups = new Map<string, { kind: DayEventKind; songs: JWApiSong[] }[]>()
    const flat = new Map<string, JWApiSong[]>()
    for (const [key, kinds] of byDay) {
      const dayGroups = DAY_EVENT_KINDS.filter((k) => kinds.has(k)).map((kind) => ({ kind, songs: kinds.get(kind)! }))
      groups.set(key, dayGroups)
      flat.set(key, [...new Set(dayGroups.flatMap((g) => g.songs))])
    }
    return { calendarByDate: flat, calendarDayGroups: groups }
  }, [linkedCalendarSongs])

  // `recording_locations` is also free text (e.g. "Record One Studios, Los
  // Angeles") - grouped by the exact trimmed string rather than parsed into
  // parts, since there's no reliable delimiter between studio name and city.
  const calendarByStudio = useMemo(() => {
    const map = new Map<string, JWApiSong[]>()
    for (const song of linkedCalendarSongs) {
      const loc = song.recording_locations?.trim()
      if (!loc) continue
      if (!map.has(loc)) map.set(loc, [])
      map.get(loc)!.push(song)
    }
    return [...map.entries()].sort((a, b) => b[1].length - a[1].length)
  }, [linkedCalendarSongs])


  // Assigns each era a stable color by its position in `eras` (already
  // fetched for the category sidebar) - same era always maps to the same
  // color as long as the API keeps returning eras in the same order.
  const eraColorMap = useMemo(() => {
    const map = new Map<string, EraColor>()
    eras.forEach((era, i) => map.set(era.name, ERA_COLOR_PALETTE[i % ERA_COLOR_PALETTE.length]))
    return map
  }, [eras])

  // Restores the last-viewed month from localStorage (this view unmounts
  // whenever the user switches tabs, so component state alone doesn't
  // survive a round trip). Falls back to May 2018 for first-time visitors.
  const [calendarMonth, setCalendarMonth] = useState<{ year: number; month: number }>(() => {
    const saved = localStorage.getItem(LS_TRACKER_CALENDAR_MONTH)
    if (saved) {
      const [y, m] = saved.split('-').map(Number)
      if (Number.isFinite(y) && Number.isFinite(m)) return { year: y, month: m }
    }
    return { year: 2018, month: 4 }
  })

  useEffect(() => {
    localStorage.setItem(LS_TRACKER_CALENDAR_MONTH, `${calendarMonth.year}-${calendarMonth.month}`)
  }, [calendarMonth])

  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null)
  const [selectedStudio, setSelectedStudio] = useState<string | null>(null)

  const shiftCalendarMonth = (delta: number): void => {
    setCalendarMonth((prev) => {
      const base = prev ?? { year: new Date().getFullYear(), month: new Date().getMonth() }
      let month = base.month + delta
      let year = base.year
      if (month < 0) { month = 11; year -= 1 }
      if (month > 11) { month = 0; year += 1 }
      return { year, month }
    })
  }

  // Clicking a badge on a song row jumps to "just this one" rather than
  // adding to the current multi-select, matching the old single-filter UX.
  // The filters only apply to the Songs tab, so badges on the Overview
  // rows switch to it.
  const handleCategoryClick = useCallback((cat: Category) => { setCategoryFilter(new Set(cat ? [cat] : [])); setTrackerTab('songs'); resetSongs() }, [resetSongs])
  const handleEraClick = useCallback((eraName: string) => { setEraFilter(new Set(eraName ? [eraName] : [])); setTrackerTab('songs'); resetSongs() }, [resetSongs])
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isFirstDebounce = useRef(true)

  useEffect(() => { saveTrackerSearch(search) }, [search])

  // Reflect each settled search in the URL (?q=...) via pushState, one history
  // entry per search, so the back button steps through previous searches
  // instead of just leaving the page. Skipped in Electron (see getInitialSearch)
  // and on the very first render, since that value already came from the URL.
  const isFirstUrlSync = useRef(true)
  useEffect(() => {
    if (window.location.protocol === 'file:') return
    if (isFirstUrlSync.current) { isFirstUrlSync.current = false; return }
    const url = new URL(window.location.href)
    if (debouncedSearch) url.searchParams.set('q', debouncedSearch)
    else url.searchParams.delete('q')
    window.history.pushState({}, '', url)
  }, [debouncedSearch])

  // Restore the search box when the user navigates back/forward through
  // those history entries.
  useEffect(() => {
    if (window.location.protocol === 'file:') return
    const onPopState = (): void => {
      const q = new URLSearchParams(window.location.search).get('q') || ''
      isFirstUrlSync.current = true // this sync came from the URL - don't push it again
      setSearch(q)
      setDebouncedSearch(q)
      resetSongs()
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [resetSongs])

  // openTrackerSearch (song page beat links, the Beats strip, the terminal)
  // while this view is already up.
  useEffect(() => {
    const onSearch = (e: Event): void => {
      const q = (e as CustomEvent<string>).detail ?? ''
      setTrackerTab('songs')
      setSearch(q)
      setDebouncedSearch(q)
      resetSongs()
    }
    window.addEventListener(TRACKER_SEARCH_EVENT, onSearch)
    return () => window.removeEventListener(TRACKER_SEARCH_EVENT, onSearch)
  }, [resetSongs])

  const openSetup = useCallback((s: SearchSetup): void => {
    setTrackerTab('songs')
    setSearch(s.query)
    setDebouncedSearch(s.query)
    setCategoryFilter(new Set(s.categories as Category[]))
    setEraFilter(new Set(s.eras))
    setLibraryFilter(s.offline)
    setSnippetFilter(s.snippets)
    if (s.sort && ORDER_FIELDS.has(s.sort.field)) { setOrderField(s.sort.field as OrderField); setOrderDir(s.sort.dir) }
    resetSongs()
  }, [resetSongs])
  // Quick open and the terminal open a saved one through openSavedSearch.
  useEffect(() => {
    const take = (): void => { const s = takeSavedSearch(); if (s) openSetup(s) }
    take()
    window.addEventListener(SAVED_SEARCH_EVENT, take)
    return () => window.removeEventListener(SAVED_SEARCH_EVENT, take)
  }, [openSetup])
  const setup = useMemo<SearchSetup>(() => ({
    query: search, categories: [...categoryFilter], eras: [...eraFilter], offline: libraryFilter, snippets: snippetFilter,
    sort: orderField ? { field: orderField, dir: orderDir } : null,
  }), [search, categoryFilter, eraFilter, libraryFilter, snippetFilter, orderField, orderDir])

  useEffect(() => {
    apiFetch<JWApiStats>('/stats/').then(setStats).catch(() => setStatsFailed(true))
    // /eras/ is paginated (34 across 2 pages) - going through the shared loader
    // rather than fetching page 1 directly is what makes the back half of the
    // list (SoundCloud, Vinyl, TTZ...) reachable in the era filter. `finally`,
    // not `then`: the loader rejects if any page fails but keeps the pages it
    // already ingested, so a page-2 outage still renders page 1's eras.
    loadEraFullNames().catch(console.error).finally(() => setEras(listEras()))
  }, [])

  useEffect(() => {
    if (eras.length === 0) return
    const valid = new Set(eras.map((e) => e.name))
    setEraFilter((prev) => {
      const next = new Set([...prev].filter((e) => valid.has(e)))
      return next.size === prev.size ? prev : next
    })
  }, [eras])

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      setDebouncedSearch(search)
      // Skip resetSongs on initial mount - only reset when user actually types
      if (isFirstDebounce.current) { isFirstDebounce.current = false; return }
      // Settled back to the query already showing (typed then deleted within
      // the debounce window): no dep changes, so nothing would refetch - a
      // reset here would just blank the list (and strand the loading flag
      // resetSongs now presets).
      if (search === debouncedSearch) return
      resetSongs()
    }, 400)
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current) }
  }, [search, debouncedSearch, resetSongs])

  // ── Song list: the whole (server-searched) catalogue in one request ────────
  // No paging: trimmed with ?omit= (see useTrackerOmit) the whole catalogue is
  // ~1.2 MB - less than paging through it, since paged requests ignore ?omit
  // and carry lyrics. The API also has no ordering param and takes only one
  // category/era per request, so category/era (any number of each), field
  // filters and sorting all apply client-side below; only the free-text
  // search and the omit list refetch.
  const lastSearchRef = useRef(parsedSearch.freeText)
  useEffect(() => {
    // A new search swaps in that search's cached copy (or nothing) rather
    // than leaving the previous query's results up while it loads.
    if (lastSearchRef.current !== parsedSearch.freeText) {
      lastSearchRef.current = parsedSearch.freeText
      setCatalog(peekTrackerCatalog(parsedSearch.freeText) ?? [])
    }
    const ctl = new AbortController()
    setLoading(true); setError(null)
    const t0 = performance.now()
    runLog('tracker-load', `start search=${JSON.stringify(parsedSearch.freeText)}`)
    // A server that's slow or down doesn't get to stop a search: the songs on
    // this device are searched instead, until its own answer is in.
    let answered = false
    const searchHere = async (): Promise<boolean> => {
      const here = searchSongs(await loadAllSongs(), parsedSearch.freeText)
      if (answered || ctl.signal.aborted) return true
      setCatalog((shown) => (shown.length ? shown : here))
      return true
    }
    const slow = parsedSearch.freeText ? setTimeout(() => { void searchHere().catch(() => {}) }, 900) : undefined
    fetchTrackerCatalog(parsedSearch.freeText, bulkOmit, ctl.signal)
      .then((all) => {
        answered = true
        setCatalog(all)
        runLog('tracker-load', `done ${all.length} songs in ${Math.round(performance.now() - t0)}ms`)
      })
      .catch(async (e) => {
        if (ctl.signal.aborted) return
        runLog('tracker-load', 'ERROR', e as Error)
        const found = await searchHere().catch(() => false)
        if (!found && !ctl.signal.aborted) setError((e as Error).message)
      })
      .finally(() => { clearTimeout(slow); if (!ctl.signal.aborted) setLoading(false) })
    return () => { clearTimeout(slow); ctl.abort() }
  }, [parsedSearch.freeText, bulkOmit, reloadToken])

  // The site's own counts, or the songs kept on this device counted when it can't be asked.
  const stats = useMemo<JWApiStats | null>(() => {
    const all = siteStats || !statsFailed ? null : peekTrackerCatalog('')
    if (!all?.length) return siteStats
    const of = (c: Category): number => all.filter((s) => s.category === c).length
    return {
      total_songs: all.length,
      category_stats: { released: of('released'), unreleased: of('unreleased'), unsurfaced: of('unsurfaced'), recording_session: of('recording_session') },
      era_stats: {},
    }
    // catalog: the kept list is read after the page is up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteStats, statsFailed, catalog])

  // Renames only change what a search matches, so the search memos re-run on
  // a rename only while there's a query - not on every playcount bump.
  const searchPrefs = parsedSearch.freeText || parsedSearch.filters.length ? songPrefs : null
  // The server searches the API's own names, so a song renamed to something
  // the query matches is pulled in from the unfiltered catalogue instead.
  const renamedHits = useMemo(() => {
    const q = parsedSearch.freeText
    if (!q || !searchPrefs) return []
    const have = new Set(catalog.map((s) => s.id))
    const ids = new Set(Object.values(searchPrefs)
      .filter((p) => p.name && !have.has(p.song) && textMatches(p.name, q))
      .map((p) => p.song))
    return ids.size ? (peekTrackerCatalog('') ?? []).filter((s) => ids.has(s.id)) : []
  }, [catalog, parsedSearch.freeText, searchPrefs])

  // `sort:grails` reads the grails store's counts (docs/29-grails.md): load
  // them and re-sort when they change.
  const grailCounts = useGrailsStore((s) => (activeOrderField === 'grails' ? s.counts : null))
  useEffect(() => { if (activeOrderField === 'grails') void useGrailsStore.getState().loadCounts() }, [activeOrderField])
  // `is:liked` and `has:groupbuy` read lib/searchLookups.ts, `is:grailed` the
  // grails store: load what they need and re-filter when it changes.
  const wantsLiked = filterWants(parsedSearch.filters, 'is', 'liked')
  const likedForSearch = useStore((s) => (wantsLiked ? s.likedTrackIds : null))
  const wantsGrailed = filterWants(parsedSearch.filters, 'is', 'grailed')
  const grailedMap = useGrailsStore((s) => (wantsGrailed ? s.grailed : null))
  useEffect(() => { if (wantsGrailed) void useGrailsStore.getState().loadMine() }, [wantsGrailed])
  const wantsGroupBuys = filterWants(parsedSearch.filters, 'has', 'groupbuy')
  const [groupBuysLoaded, setGroupBuysLoaded] = useState(0)
  useEffect(() => {
    if (!wantsGroupBuys) return
    let cancelled = false
    groupBuySongIds().then(() => { if (!cancelled) setGroupBuysLoaded((n) => n + 1) }).catch(() => {})
    return () => { cancelled = true }
  }, [wantsGroupBuys])

  const songs = useMemo(
    () => (renamedHits.length ? [...catalog, ...renamedHits] : catalog)
      .filter((s) => matchesFilters(s) && matchesFieldFilters(s, parsedSearch.filters)),
    // searchPrefs: a title:"..." filter matches renames too.
    // likedForSearch / grailedMap / groupBuysLoaded: is:liked, is:grailed, has:groupbuy.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalog, renamedHits, matchesFilters, parsedSearch.filters, searchPrefs, likedForSearch, grailedMap, groupBuysLoaded],
  )

  // Only the title sort reads the prefs, so other sorts don't re-run on every
  // playcount bump.
  const namePrefs = activeOrderField === 'name' ? songPrefs : null
  // Client-side sort applied over accumulated songs (sort mode only)
  const sortedSongs = useMemo(() => {
    const linked = songs.map(linkSessionEdit)
    if (!activeOrderField) return linked
    const orderDir = activeOrderDir
    const base = activeOrderField === 'date_added'
      ? (recentlyAddedMap ? linked.filter((s) => recentlyAddedMap.has(s.path)) : [])
      : linked
    if (activeOrderField === 'date_leaked') {
      const t = new Map(base.map((s) => [s.id, dateSortValue(s.date_leaked)]))
      return [...base].sort((a, b) => compareDates(t.get(a.id) ?? null, t.get(b.id) ?? null, orderDir))
    }
    return [...base].sort((a, b) => {
      let av: string | number, bv: string | number
      switch (activeOrderField) {
        case 'name':
          av = (namePrefs?.[a.id]?.name || a.name).toLowerCase()
          bv = (namePrefs?.[b.id]?.name || b.name).toLowerCase()
          break
        case 'credited_artists':
          av = (a.credited_artists || '').toLowerCase()
          bv = (b.credited_artists || '').toLowerCase()
          break
        case 'era__name':
          av = (a.era?.name || '').toLowerCase()
          bv = (b.era?.name || '').toLowerCase()
          break
        case 'category':
          av = a.category; bv = b.category
          break
        case 'length':
          av = parseDuration(a.length); bv = parseDuration(b.length)
          break
        case 'date_added':
          av = recentlyAddedMap?.get(a.path) ?? ''
          bv = recentlyAddedMap?.get(b.path) ?? ''
          break
        case 'grails':
          // Songs that can't be grailed sort after every unsurfaced one.
          av = grailCounts?.[a.id] ?? (a.category === 'unsurfaced' ? 0 : -1)
          bv = grailCounts?.[b.id] ?? (b.category === 'unsurfaced' ? 0 : -1)
          break
        default: return 0
      }
      const cmp = typeof av === 'number' ? av - (bv as number) : (av as string).localeCompare(bv as string)
      return orderDir === 'desc' ? -cmp : cmp
    })
  }, [songs, activeOrderField, activeOrderDir, recentlyAddedMap, linkSessionEdit, namePrefs, grailCounts])

  // With `lyrics:` the list is the lyric matches among the filtered songs, best
  // match first. Otherwise it's the lyric matches the list above doesn't show,
  // through the same category/era/field filters.
  const lyricResults = useMemo(() => {
    if (!lyricQuery || lyricMatches.length === 0) return []
    const listed = new Set(songs.map((s) => s.id))
    const keep = lyricOnly
      ? (s: JWApiSong) => listed.has(s.id)
      : (s: JWApiSong) => !listed.has(s.id) && matchesFilters(s) && matchesFieldFilters(s, parsedSearch.filters)
    return lyricMatches.filter(keep).map(linkSessionEdit)
  }, [lyricQuery, lyricOnly, lyricMatches, songs, matchesFilters, parsedSearch.filters, linkSessionEdit])

  // fetchAllCompactGroups is independent of the search box (it has to fetch
  // every group app-wide regardless), so the search query has to be applied
  // client-side afterward or typing while compact view is active would do
  // nothing.
  // Mirrors as much of the normal list's server-side `searchall` field
  // coverage as this client-side filter reasonably can - matching only
  // title/artist here made legitimate searches (e.g. by producer) come up
  // empty even though the normal (non-compact) list found them fine.
  const filteredCompactGroups = useMemo(() => {
    let filtered = filterCompactGroups(compactGroups, parsedSearch.freeText, s => [
      s.track_titles?.join(' '), displaySongName(s), s.name, s.credited_artists, s.producers, s.engineers,
      s.era?.name, s.notes, s.additional_information, s.session_titles, s.original_key,
    ].filter(Boolean).join(' '))
    filtered = filtered.map((g) => {
      if (!g.members.some((m) => m.item.category === 'recording_session')) return g
      return { ...g, members: g.members.map((m) => m.item.category === 'recording_session' ? { ...m, item: linkSessionEdit(m.item) } : m) }
    })
    // Field-qualified tokens (artists:"...", etc.) aren't handled by
    // filterCompactGroups' plain free-text match, so apply them here as an
    // extra member-level pass - a group survives only if at least one
    // version still matches after this.
    if (parsedSearch.filters.length > 0) {
      filtered = filtered
        .map(g => ({ ...g, members: g.members.filter(m => matchesFieldFilters(m.item, parsedSearch.filters)) }))
        .filter(g => g.members.length > 0)
    }
    // Category/era filters aren't sent server-side for compact view (the
    // whole catalog is always fetched - see fetchAllCompactGroups above), so
    // apply them here instead. A group counts as a match if any of its
    // versions does, same as clicking a member's own category/era badge.
    if (categoryFilter.size > 0 || eraFilter.size > 0 || libraryFilter !== 'all' || snippetFilter) {
      filtered = filtered.filter(g => g.members.some(m => matchesFilters(m.item)))
    }
    if (!compactSort.field) return filtered
    // Copy before sorting - filterCompactGroups may return the input array.
    const sorted = [...filtered]
    const dir = compactSort.dir === 'asc' ? 1 : -1
    if (compactSort.field === 'name') {
      sorted.sort((a, b) => a.title.localeCompare(b.title) * dir)
    } else {
      // Title tiebreak so equal-count groups keep a stable, readable order.
      sorted.sort((a, b) => (a.members.length - b.members.length) * dir || a.title.localeCompare(b.title))
    }
    return sorted
    // searchPrefs: the haystack's displaySongName reads renames.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compactGroups, parsedSearch, compactSort, categoryFilter, eraFilter, libraryFilter, snippetFilter, matchesFilters, linkSessionEdit, searchPrefs, likedForSearch, grailedMap, groupBuysLoaded])

  useEffect(() => {
    const el = listScrollRef.current
    if (!el) return
    if (savedTrackerScrollTop === 0 || el.scrollTop !== 0) return
    if (el.scrollHeight - el.clientHeight < savedTrackerScrollTop) return
    el.scrollTop = savedTrackerScrollTop
  }, [trackerTab, compactView, filteredCompactGroups.length, sortedSongs.length])
  // The scroller only exists on the Songs tab, so rebind when the tab changes.
  useEffect(() => {
    const el = listScrollRef.current
    if (!el) return
    const onScroll = (): void => { if (el.scrollHeight > el.clientHeight) savedTrackerScrollTop = el.scrollTop }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [trackerTab])

  // Multi-select - select mode, the selected-songs Map, Escape-to-exit, and
  // Ctrl/Cmd+A "select all" are all handled by the shared hook (see its docs
  // for why: a race between an async select-all fetch and the auto-exit-on-
  // empty-selection effect used to silently discard the whole selection).
  // `all=true` returns the whole (filtered) catalogue as a plain array in one
  // request - the server caps page_size well below what pagination here
  // would need to stay accurate, so this is used instead of paging through it.
  const {
    selectMode, setSelectMode, selected, setSelected, selectAllLoading,
    toggle: toggleSongSelect, exitSelectMode, selectAll: selectAllSongs,
  } = useMultiSelect<number, JWApiSong>({
    onExit: () => {
      setBulkZipStatus('idle')
      setBulkZipSkipped(0)
      setShowBulkPlaylists(false)
    },
    ctrlA: {
      enabled: trackerTab === 'songs',
      getAll: () => {
        if (compactView) {
          const all = new Map<number, JWApiSong>()
          for (const g of filteredCompactGroups) for (const m of g.members) all.set(m.item.id, m.item)
          return all
        }
        return new Map((lyricOnly ? lyricResults : sortedSongs).map((s) => [s.id, s]))
      },
    },
  })
  // useCallback so SongRow's memo isn't defeated - a fresh identity here would
  // re-render every row on each selection toggle.
  const toggleSelect = useCallback((song: JWApiSong): void => toggleSongSelect(song.id, song), [toggleSongSelect])

  // What the Songs tab lists, as the strip above the search counts and plays it.
  const listed = useMemo(() => {
    const all = lyricOnly ? lyricResults : compactView ? filteredCompactGroups.flatMap((g) => g.members.map((m) => m.item)) : sortedSongs
    return [...new Map(all.map((song) => [song.id, song])).values()]
  }, [lyricOnly, lyricResults, compactView, filteredCompactGroups, sortedSongs])
  const listedTracks = (): Track[] => listed.filter((song) => !!song.path).map(songToTrack)

  const handlePlay = useCallback((song: JWApiSong) => {
    const track = songToTrack(song)
    // Each surface queues what it lists, whole, so shuffle draws from all of
    // it and a lower row never drags unrelated rows into the history.
    let sourceSongs: JWApiSong[] = sortedSongs
    if (trackerTab === 'calendar') {
      sourceSongs = selectedStudio
        ? (calendarByStudio.find(([studio]) => studio === selectedStudio)?.[1] ?? [])
        : selectedDateKey
          ? (calendarByDate.get(selectedDateKey) ?? [])
          : linkedCalendarSongs
    } else if (lyricOnly || (lyricResults.length > 0 && !sortedSongs.some((s) => s.id === song.id))) {
      // A lyric match queues the lyric matches.
      sourceSongs = lyricResults
    } else if (compactView) {
      sourceSongs = filteredCompactGroups.flatMap((group) => group.members.map((member) => member.item))
    }
    const playable = [...new Map(
      sourceSongs.filter((candidate) => !!candidate.path).map((candidate) => [candidate.id, candidate]),
    ).values()]
    const context = playable.map(songToTrack)
    playTrack(track, context.length > 0 ? context : [track], null, 'tracker')
  }, [
    playTrack, trackerTab, sortedSongs, lyricOnly, lyricResults, selectedStudio, selectedDateKey, calendarByStudio,
    calendarByDate, linkedCalendarSongs, compactView, filteredCompactGroups,
  ])

  // Global infoSongId (not local state) so the info panel - and its place in
  // the sandbox - survives switching to another tab, which unmounts this view.
  const handleInfo = useCallback((song: JWApiSong) => { useStore.getState().setInfoSongId(song.id) }, [])
  const handleQueue = useCallback((track: Track) => { addToQueue(track) }, [addToQueue])

  const handleContextMenu = useCallback((song: JWApiSong, e: React.MouseEvent): void => {
    if (selectMode) {
      setSelected(prev => prev.has(song.id) ? prev : new Map(prev).set(song.id, song))
      setBulkContextMenu({ x: e.clientX, y: e.clientY, showPlaylists: false })
      return
    }
    setContextMenu({ song, x: e.clientX, y: e.clientY })
  }, [selectMode])

  // Right-clicking a compact-view group ("folder") acts on all its versions
  // at once - selects every member and opens the bulk menu (Add to queue /
  // playlist, Download ZIP, Link versions), the same menu you'd get from
  // multi-selecting those songs by hand.
  const handleGroupContextMenu = useCallback((group: CompactGroup<JWApiSong>, e: React.MouseEvent): void => {
    e.preventDefault()
    setSelected(new Map(group.members.map(m => [m.item.id, m.item])))
    setSelectMode(true)
    setBulkContextMenu({ x: e.clientX, y: e.clientY, showPlaylists: false })
  }, [])

  const selectedSongs = useMemo(() => [...selected.values()], [selected])
  useDragSelection(() => selectedSongs.filter((s) => s.path).map((s) => songToTrack(s)))
  // Sessions/unsurfaced songs can't go in playlists or the queue - same rule
  // the single-song menu already enforces (see canAddToPlaylist/canQueue in
  // SongContextMenu.tsx). If even one selected song is unplayable, both bulk
  // actions are disabled entirely rather than silently dropping it - a
  // partial add on a selection the user made as one unit is surprising.
  const bulkEligibleSongs = useMemo(
    () => selectedSongs.filter(s => s.category !== 'unsurfaced' && (s.category !== 'recording_session' || !!s.path)),
    [selectedSongs]
  )
  const canBulkAddToPlaylist = selectedSongs.length > 0 && bulkEligibleSongs.length === selectedSongs.length
  const canBulkAddToQueue = selectedSongs.length > 0
    && bulkEligibleSongs.length === selectedSongs.length
    && bulkEligibleSongs.every(s => s.path)

  // Which playlists already contain *every* eligible selected song - shown
  // as a checkmark so re-adding to a playlist the whole selection is
  // already in isn't a silent no-op.
  const [bulkContained, setBulkContained] = useState<Set<number>>(new Set())
  useEffect(() => {
    if (!account || !canBulkAddToPlaylist || playlists.length === 0 || !(showBulkPlaylists || bulkContextMenu?.showPlaylists)) {
      setBulkContained(new Set())
      return
    }
    const ids = selectedSongs.map(s => s.id)
    let cancelled = false
    Promise.all(
      playlists.map(p =>
        userApi.getPlaylist(p.id)
          .then(d => {
            const memberIds = new Set(playlistSongIds(d.items ?? []))
            return { id: p.id, allIn: ids.every(id => memberIds.has(id)) }
          })
          .catch(() => ({ id: p.id, allIn: false }))
      )
    ).then(results => { if (!cancelled) setBulkContained(new Set(results.filter(r => r.allIn).map(r => r.id))) })
    return () => { cancelled = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playlists, account, selectedSongs, showBulkPlaylists, bulkContextMenu?.showPlaylists])

  const bulkAddToQueue = (): void => {
    // Only reachable when canBulkAddToQueue is true, i.e. every selected
    // song is eligible and playable.
    selectedSongs.forEach(s => addToQueue(songToTrack(s)))
    exitSelectMode()
  }

  // Optimistic: select mode closes right away and the adds run in the
  // background (failures toast). Only reachable when canBulkAddToPlaylist is
  // true, i.e. every selected song is eligible.
  const bulkAddToPlaylist = (playlistId: number): void => {
    void addSongsInBackground(playlistId, selectedSongs.map(s => s.id))
    exitSelectMode()
  }

  // Backend ZIP jobs are disabled (see ZIP_OPERATIONS_ENABLED) - the ZIP is
  // built client-side instead (lib/clientZip). Songs whose file fails to
  // fetch are counted with the ones that have no file at all.
  const bulkDownloadZip = async (): Promise<void> => {
    // Sessions download the file they play, which may be in another comp.
    const files = (await Promise.all(selectedSongs.map(async s => {
      const f = s.category === 'recording_session'
        ? await lookupInBulk(() => resolveSongFile(s)).catch(() => null)
        : s.path ? { path: s.path, url: buildStreamUrl(s.path, activeChannel || undefined), channel: activeChannel || undefined } : null
      return f && { ...f, songId: s.id }
    })))
      .filter(<T,>(f: T | null): f is T => f != null)
    const paths = files.map(f => f.path)
    let skipped = selectedSongs.length - paths.length
    if (paths.length === 0) {
      setBulkZipSkipped(skipped)
      setBulkZipStatus('none')
      setTimeout(() => setBulkZipStatus('idle'), 4000)
      return
    }
    const target = await openZipTarget(paths.length === 1 ? (paths[0].split('/').pop() || 'Song').replace(/\.[^.]+$/, '') : `Songs (${paths.length})`)
    if (!target) return
    setBulkZipStatus('zipping')
    try {
      // CDN only for the primary channel - see handleDownload's comment above.
      const useCdn = isPrimaryChannelSlug(channels, activeChannel)
      const { failed, cancelled } = await saveItems(target, files.map(f => ({
        name: f.path.split('/').pop() || f.path,
        url: f.url,
        cdnPath: useCdn && (f.channel ?? '') === (activeChannel ?? '') ? f.path : undefined,
        songId: f.songId,
      })))
      if (cancelled) { setBulkZipStatus('idle'); return }
      skipped += failed
      setBulkZipSkipped(skipped)
      setBulkZipStatus(skipped > 0 ? 'partial' : 'done')
    } catch {
      setBulkZipStatus('error')
    }
    setTimeout(() => setBulkZipStatus('idle'), skipped > 0 ? 5000 : 3000)
  }

  // Links every selected song together as versions of one another - pairing
  // each against the first selected song merges all of their groups (see
  // linkSongVersion's group-merge logic in versionsApi.ts). If none of them
  // already had a version_title, the merged group ends up untitled - prompt
  // for one rather than leaving a silently untitled (and in compact view,
  // invisible) group.
  const bulkLinkVersions = async (): Promise<void> => {
    const ids = selectedSongs.map(s => s.id)
    if (ids.length < 2) return
    if (!canLinkVersions) { setLinkProposalIds(ids); return }
    setBulkLinkStatus('linking')
    try {
      const [first, ...rest] = ids
      for (const id of rest) await linkSongVersion(first, id)
      invalidateCompactGroupsCache()
      const meta = await getOwnVersionMeta(first)
      if (meta && !meta.versionTitle) setTitlePromptGroupId(meta.groupId)
      setBulkLinkStatus('done')
    } catch {
      setBulkLinkStatus('error')
    }
    setTimeout(() => setBulkLinkStatus('idle'), 3000)
  }

  // One proposal on the first song, linking the rest with it.
  const sendLinkProposal = async (title: string | null): Promise<void> => {
    if (!linkProposalIds) return
    const [first, ...rest] = linkProposalIds
    const name = selectedSongs.find(s => s.id === first)?.name ?? ''
    setSavingTitlePrompt(true)
    try {
      await proposeVersionChange({ id: first, name }, { links: rest, ...(title ? { title } : {}) })
      setLinkProposalIds(null)
      showAppToast(`Link of ${linkProposalIds.length} songs sent for review`)
    } catch (e) {
      showAppToast(`Couldn't send the link: ${(e as Error).message}`, { tone: 'error' })
    } finally {
      setSavingTitlePrompt(false)
    }
  }

  const handleShowInFiles = useCallback(async (song: JWApiSong): Promise<void> => {
    if (!song.path) return
    // A session's file may not be looked up yet, or may live in another comp.
    let path = song.path
    if (song.category === 'recording_session') {
      try {
        const f = await resolveSongFile(song)
        path = f.path
        if (f.channel && f.channel !== activeChannel) setActiveChannel(f.channel)
      } catch { return }
    }
    const parts = path.split('/')
    const folderPath = parts.slice(0, -1).join('/')
    setApiFilesPath(folderPath)
    setTrackerTab('files')
  }, [setApiFilesPath, activeChannel, setActiveChannel])

  const handleSessionFilePicked = useCallback(async (path: string, fileChannel: string): Promise<void> => {
    const song = linkingSessionSong
    setLinkingSessionSong(null)
    if (!song) return
    let duration: string | null = null
    try {
      const parts = path.split('/')
      const folder = parts.slice(0, -1).join('/')
      const params: Record<string, string> = folder ? { path: folder } : {}
      if (fileChannel) params.channel = fileChannel
      const data = apiPeek<JWApiBrowseResponse>('/files/browse/', params) ?? await apiFetch<JWApiBrowseResponse>('/files/browse/', params)
      const entry = parseBrowseEntries(data).find((e) => e.path === path)
      duration = entry?.duration ?? null
    } catch (err) { console.error(err) }
    setSessionEditOverride(song.id, activeChannel, { path, duration, channel: fileChannel })
    useStore.getState()._scheduleProfilePush(['userSettings'])
    setSessionEditOverrideVersion((v) => v + 1)
  }, [linkingSessionSong, activeChannel])

  const handleClearSessionLink = useCallback((song: JWApiSong): void => {
    setSessionEditOverride(song.id, activeChannel, null)
    useStore.getState()._scheduleProfilePush(['userSettings'])
    setSessionEditOverrideVersion((v) => v + 1)
  }, [activeChannel])

  return (
    <div className="relative flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Header */}
      <div className="px-4 md:px-5 pt-4 md:pt-5 pb-3 shrink-0">
        <h1 className="text-text-primary text-xl font-bold mb-1 md:mb-6">Discography</h1>

        <GlassSegmented
          ariaLabel="Discography sections"
          className="mb-3"
          value={trackerTab}
          onChange={setTrackerTab}
          options={[
            { value: 'songs', label: 'Songs', icon: <Music2 size={13} /> },
            { value: 'calendar', label: 'Overview', icon: <CalendarDays size={13} /> },
            { value: 'files', label: 'Files', icon: <HardDrive size={13} /> },
          ]}
        />

        {trackerTab === 'songs' && (
          <StatsBar
            stats={stats}
            waiting={!statsFailed}
            found={isSearch({ ...setup, query: debouncedSearch }) && !(loading && listed.length === 0) ? listed : null}
            onPlay={() => { const t = listedTracks(); if (t.length) playTrack(t[0], t, null, 'tracker') }}
            onShuffle={() => void useStore.getState().shufflePlay(listedTracks(), { source: 'tracker', bySong: compactView })}
            onQueue={() => {
              const t = listedTracks()
              useStore.getState().insertInQueue(t, null)
              showAppToast(`Added ${t.length.toLocaleString()} ${t.length === 1 ? 'song' : 'songs'} to the queue`, { tone: 'info' })
            }}
          />
        )}

        {trackerTab === 'songs' && <div className="flex flex-col gap-2">
          {/* Search - uses searchall to include producers; field:"value" tokens
              (see trackerSearch.ts) are parsed out and applied client-side. */}
          <div className="flex items-center gap-1.5 w-full">
            <div className={`${GLASS_SEARCH_WRAP} flex-1 min-w-0`}>
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                placeholder='Search songs and lyrics, or artists:"Juice WRLD"…'
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={`${GLASS_SEARCH} pl-9 pr-9`}
              />
              {search && (
                <button onClick={() => setSearch('')} aria-label="Clear search" className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary">
                  <X size={13} />
                </button>
              )}
            </div>
            <button onClick={() => useStore.getState().setShowRecognition(true)} title="Identify song" aria-label="Identify song" className={glassToolButton(false)}>
              <AudioLines size={16} />
            </button>
            <div className="relative shrink-0 hidden md:block">
              <button
                onClick={() => setShowFilterMenu((v) => !v)}
                onMouseDown={(e) => e.stopPropagation()}
                className={glassToolButton(showFilterMenu || multiFilterActive || categoryFilter.size > 0 || eraFilter.size > 0 || libraryFilter !== 'all' || snippetFilter)}
                title="Filters"
              >
                <ListFilter size={15} />
                {(categoryFilter.size + eraFilter.size + (libraryFilter !== 'all' ? 1 : 0) + (snippetFilter ? 1 : 0)) > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-[3px] rounded-full bg-accent text-[0.5625rem] leading-[15px] font-bold text-white text-center">
                    {categoryFilter.size + eraFilter.size + (libraryFilter !== 'all' ? 1 : 0) + (snippetFilter ? 1 : 0)}
                  </span>
                )}
              </button>
              {showFilterMenu && (
                <FilterPopover
                  stats={stats}
                  eras={eras}
                  selectedCategories={categoryFilter}
                  selectedEras={eraFilter}
                  onCategory={(c) => { toggleCategoryFilter(c); resetSongs() }}
                  onEra={(e) => { toggleEraFilter(e); resetSongs() }}
                  onClearCategories={() => { setCategoryFilter(new Set()); resetSongs() }}
                  onClearEras={() => { setEraFilter(new Set()); resetSongs() }}
                  onClearAll={() => { setCategoryFilter(new Set()); setEraFilter(new Set()); setLibraryFilter('all'); setSnippetFilter(false); resetSongs() }}
                  onClose={() => setShowFilterMenu(false)}
                  libraryFilter={libraryFilter}
                  onLibraryFilter={(f) => { setLibraryFilter(f); resetSongs() }}
                  hasLibrary={Object.keys(offlineTracks).length > 0}
                  snippetFilter={snippetFilter}
                  onSnippetFilter={(on) => { setSnippetFilter(on); resetSongs() }}
                />
              )}
            </div>
            <SavedSearches current={setup} onOpen={openSetup} />
            <SearchHelpButton
              size={15}
              className={glassToolButton}
            />

            <button
              onClick={() => {
                if (orderField === 'date_added') { setOrderField('date_leaked'); setOrderDir('desc'); resetSongs() }
                else { setOrderField('date_added'); setOrderDir('desc'); resetSongs() }
              }}
              title="Sort by recently added - only covers the last ~200 file changes, so older songs may not have a known date"
              className={`${glassPillButton(orderField === 'date_added')} !hidden md:!flex`}
            >
              <Clock size={14} />
              Recently added
            </button>

            <GlassSegmented
              ariaLabel="Layout"
              className="shrink-0"
              value={compactView ? 'compact' : viewMode}
              onChange={(v) => {
                if (v === 'compact') { setCompactView(true); clearExpandedGroups() }
                else { setViewMode(v); setCompactView(false) }
              }}
              options={[
                { value: 'list', icon: <LayoutList size={16} />, title: 'List view' },
                { value: 'detail', icon: <Rows3 size={16} />, title: 'Detailed view' },
                { value: 'grid', icon: <LayoutGrid size={16} />, title: 'Grid view' },
                ...(versionsEnabled ? [{ value: 'compact' as const, icon: <Layers size={16} />, title: 'Compact view - collapse songs into their version groups' }] : []),
              ]}
            />

            {viewMode === 'detail' && !compactView && (
              <button
                onClick={(e) => setFieldMenu({ target: 'detail', ...fieldMenuAnchor(e, -1) })}
                className={glassToolButton(fieldMenu?.target === 'detail')}
                title="Customize fields - or click any field label to swap/hide it"
              >
                <SlidersHorizontal size={15} />
              </button>
            )}
          </div>

          <TrackerBeats
            query={parsedSearch.freeText}
            onPick={(name) => { const q = fieldToken('beat', name); setSearch(q); setDebouncedSearch(q); resetSongs() }}
          />

          {/* Second row - mobile-only category select (desktop uses the filter popover above) */}
          <div className="md:hidden flex items-center gap-2 flex-wrap">
            <ThemedSelect
              value={categoryParam}
              onChange={(v) => { setCategoryFilter(new Set(v ? [v as Category] : [])); resetSongs() }}
              options={[
                { value: '', label: categoryFilter.size > 1 ? `${categoryFilter.size} categories` : 'All categories' },
                { value: 'released', label: 'Released' },
                { value: 'unreleased', label: 'Unreleased' },
                { value: 'unsurfaced', label: 'Unsurfaced' },
                { value: 'recording_session', label: 'Sessions' },
              ]}
              className="glass-field flex-1 min-w-0 text-text-primary text-sm px-4 h-10 rounded-full outline-none"
            />
          </div>

          {/* Active filter chips - one per selected category/era, each
              individually removable so multi-select filters can be trimmed
              down one at a time instead of all-or-nothing. */}
          {(categoryFilter.size > 0 || eraFilter.size > 0 || libraryFilter !== 'all' || snippetFilter) && (
            <div className="flex gap-1.5 flex-wrap">
              {[...categoryFilter].map((cat) => (
                <button
                  key={cat}
                  onClick={() => { toggleCategoryFilter(cat); resetSongs() }}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent/15 text-accent text-xs font-medium"
                >
                  {CATEGORY_LABELS[cat] ?? cat}
                  <X size={10} />
                </button>
              ))}
              {[...eraFilter].map((eraName) => (
                <button
                  key={eraName}
                  onClick={() => { toggleEraFilter(eraName); resetSongs() }}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent/15 text-accent text-xs font-medium"
                >
                  {eraName}
                  <X size={10} />
                </button>
              ))}
              {libraryFilter !== 'all' && (
                <button
                  onClick={() => { setLibraryFilter('all'); resetSongs() }}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent/15 text-accent text-xs font-medium"
                >
                  {libraryFilter === 'have' ? 'Downloaded offline' : 'Not downloaded'}
                  <X size={10} />
                </button>
              )}
              {snippetFilter && (
                <button
                  onClick={() => { setSnippetFilter(false); resetSongs() }}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent/15 text-accent text-xs font-medium"
                >
                  Has snippets
                  <X size={10} />
                </button>
              )}
            </div>
          )}
        </div>}
      </div>

      {/* Body */}
      {trackerTab === 'calendar' ? (
        <div className="flex-1 overflow-y-auto px-3 md:px-5 pb-4 pb-player">
          {calendarLoading ? (
            <div className="flex items-center justify-center h-40 gap-2 text-text-muted">
              <Loader2 size={18} className="animate-spin" />
              <span className="text-sm">Loading dates…</span>
            </div>
          ) : calendarError ? (
            <div className="flex flex-col items-center justify-center h-40 gap-2 text-center">
              <p className="text-text-muted text-sm">Failed to load: {calendarError}</p>
            </div>
          ) : calendarByDate.size === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 gap-2">
              <CalendarDays size={32} className="text-text-muted opacity-30" />
              <p className="text-text-muted text-sm">No dates found</p>
            </div>
          ) : (
            <div className="flex flex-col md:flex-row gap-5 md:gap-6 items-start">
              <div className="w-full md:w-80 shrink-0">
                <div className="flex items-center justify-between mb-3">
                  <button
                    aria-label="Previous month"
                    onClick={() => shiftCalendarMonth(-1)}
                    className="p-2 md:p-1.5 rounded-lg hover:bg-surface-overlay active:bg-surface-overlay text-text-muted hover:text-text-primary transition-colors"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <p className="text-text-primary text-sm font-semibold">
                    {calendarMonth ? `${MONTH_LABELS[calendarMonth.month]} ${calendarMonth.year}` : ''}
                  </p>
                  <button
                    aria-label="Next month"
                    onClick={() => shiftCalendarMonth(1)}
                    className="p-2 md:p-1.5 rounded-lg hover:bg-surface-overlay active:bg-surface-overlay text-text-muted hover:text-text-primary transition-colors"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>

                <div className="grid grid-cols-7 gap-1 mb-1">
                  {WEEKDAY_LABELS.map((label) => (
                    <div key={label} className="text-center text-text-muted text-[0.625rem] font-medium uppercase tracking-wide py-1">
                      {label}
                    </div>
                  ))}
                </div>

                <div className="flex flex-col gap-1">
                  {calendarMonth && buildMonthGrid(calendarMonth.year, calendarMonth.month).map((week, wi) => (
                    <div key={wi} className="grid grid-cols-7 gap-1">
                      {week.map((date, di) => {
                        if (!date) return <div key={di} />
                        const key = dateKey(date.getFullYear(), date.getMonth(), date.getDate())
                        const daySongs = calendarByDate.get(key)
                        const isSelected = selectedDateKey === key
                        const dayEraNames = daySongs
                          ? [...new Set(daySongs.map((s) => s.era?.name).filter((n): n is string => !!n))]
                          : []
                        const soleEraColor = dayEraNames.length === 1 ? eraColorMap.get(dayEraNames[0]) ?? DEFAULT_ERA_COLOR : null
                        return (
                          <button
                            key={di}
                            onClick={() => { if (daySongs) { setSelectedDateKey(key); setSelectedStudio(null) } }}
                            disabled={!daySongs}
                            title={dayEraNames.join(', ') || undefined}
                            className={`aspect-square rounded-lg flex flex-col items-center justify-center gap-0.5 transition-colors border ${
                              isSelected
                                ? 'bg-accent border-accent text-white font-semibold'
                                : !daySongs
                                  ? 'border-transparent text-text-muted opacity-40 cursor-default'
                                  : soleEraColor
                                    ? `${soleEraColor.bg} ${soleEraColor.border} ${soleEraColor.text} font-medium hover:opacity-80 cursor-pointer`
                                    : 'bg-accent/10 border-transparent text-accent font-medium hover:bg-accent/20 cursor-pointer'
                            }`}
                          >
                            <span className="text-xs leading-none">{date.getDate()}</span>
                            {daySongs && (
                              <span className={`text-[0.5625rem] leading-none tabular-nums ${isSelected ? 'text-white/80' : 'opacity-70'}`}>
                                {daySongs.length}
                              </span>
                            )}
                            {!isSelected && dayEraNames.length > 1 && (
                              <span className="flex items-center gap-0.5 mt-0.5">
                                {dayEraNames.slice(0, 4).map((name) => (
                                  <span key={name} className={`w-1 h-1 rounded-full ${(eraColorMap.get(name) ?? DEFAULT_ERA_COLOR).dot}`} />
                                ))}
                              </span>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  ))}
                </div>

                {eras.length > 0 && (
                  <div className="flex flex-wrap gap-x-2.5 gap-y-1 mt-3 pt-3 border-t border-[var(--border)]">
                    {eras.map((era) => (
                      <div key={era.id} className="flex items-center gap-1">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${(eraColorMap.get(era.name) ?? DEFAULT_ERA_COLOR).dot}`} />
                        <span className="text-text-muted text-[0.625rem] truncate">{eraLabel(era.name, fullEraNames)}</span>
                      </div>
                    ))}
                  </div>
                )}

                {calendarByStudio.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-[var(--border)]">
                    <p className="text-[0.5625rem] font-bold uppercase tracking-widest text-text-muted mb-1.5">Studios</p>
                    <div className="flex flex-col max-h-64 overflow-y-auto -mx-1">
                      {calendarByStudio.map(([studio, songs]) => (
                        <button
                          key={studio}
                          onClick={() => { setSelectedStudio(studio); setSelectedDateKey(null) }}
                          title={studio}
                          className={`flex items-center justify-between gap-2 px-1 py-1.5 md:py-1 rounded-lg text-left text-xs transition-colors ${
                            selectedStudio === studio
                              ? 'text-accent font-semibold bg-accent/5'
                              : 'text-text-secondary hover:text-text-primary active:bg-surface-overlay hover:bg-surface-overlay'
                          }`}
                        >
                          <span className="truncate">{studio}</span>
                          <span className="text-text-muted text-[0.625rem] tabular-nums shrink-0">{songs.length}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex-1 min-w-0 w-full">
                {selectedStudio ? (
                  <>
                    <p className="text-text-muted text-[0.6875rem] font-semibold uppercase tracking-wide mb-2 truncate" title={selectedStudio}>
                      Recorded at {selectedStudio}
                      {' '}· {(calendarByStudio.find(([s]) => s === selectedStudio)?.[1] ?? []).length}{' '}
                      {(calendarByStudio.find(([s]) => s === selectedStudio)?.[1] ?? []).length === 1 ? 'song' : 'songs'}
                    </p>
                    <div className="space-y-0.5">
                      {(calendarByStudio.find(([s]) => s === selectedStudio)?.[1] ?? []).map((song) => (
                        <SongRow
                          key={song.id}
                          song={song}
                          onPlay={handlePlay}
                          onCategoryClick={handleCategoryClick}
                          onEraClick={handleEraClick}
                          onInfo={handleInfo}
                          onContextMenu={handleContextMenu}
                          selectMode={selectMode}
                          selected={selected.has(song.id)}
                          onToggleSelect={toggleSelect}
                          lazyCover
                        />
                      ))}
                    </div>
                  </>
                ) : !selectedDateKey ? (
                  <p className="text-text-muted text-xs py-4">Select a highlighted day to see what was recorded, previewed, surfaced or released that day, or a studio to see songs recorded there.</p>
                ) : (
                  <>
                    <p className="text-text-primary text-sm font-semibold mb-2">
                      {new Date(selectedDateKey + 'T00:00:00').toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}
                    </p>
                    {(calendarDayGroups.get(selectedDateKey) ?? []).map(({ kind, songs }) => (
                      <div key={kind} className="mb-3">
                        <p className="text-text-muted text-[0.6875rem] font-semibold uppercase tracking-wide mb-1">
                          {DAY_EVENT_LABELS[kind]} · {songs.length} {songs.length === 1 ? 'song' : 'songs'}
                        </p>
                        <div className="space-y-0.5">
                          {songs.map((song) => (
                            <SongRow
                              key={song.id}
                              song={song}
                              onPlay={handlePlay}
                              onCategoryClick={handleCategoryClick}
                              onEraClick={handleEraClick}
                              onInfo={handleInfo}
                              onContextMenu={handleContextMenu}
                              selectMode={selectMode}
                              selected={selected.has(song.id)}
                              onToggleSelect={toggleSelect}
                              lazyCover
                            />
                          ))}
                        </div>
                      </div>
                    ))}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      ) : trackerTab === 'files' ? (
        <ApiFilesView embedded />
      ) : (
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
          {/* Column headers. Compact view swaps in its own pair (Title /
              Versions sorting the grouped rows) in the SAME outer slot as the
              flat headers - same wrapper + padding, so the list below starts
              at an identical y-offset and nothing jumps when toggling. */}
          {viewMode === 'list' && (
            <div className="hidden md:block px-5 pb-1 shrink-0">
              {/* 12px of row padding plus the list's 14px scrollbar. */}
              <div className="flex items-center gap-3 pl-3 pr-[26px] py-1">
                {/* Over the rows' tick boxes. */}
                {selectMode && <span className="w-[17px] shrink-0" />}
                <div className="w-9 shrink-0" />
                {compactView ? (
                  <>
                    <button
                      onClick={() => handleCompactSort('name')}
                      className={`flex-1 flex items-center gap-0.5 text-xs font-medium uppercase tracking-wider transition-colors ${compactSort.field === 'name' ? 'text-accent' : 'text-text-muted hover:text-text-secondary'}`}
                    >
                      Title
                      {compactSort.field === 'name'
                        ? compactSort.dir === 'asc' ? <ChevronUp size={10} /> : <ChevronDown size={10} />
                        : <span className="w-2.5" />}
                    </button>
                    {/* Static label - compact view has no category sort; sits
                        over CompactGroupRow's w-24 category badge column. */}
                    <span className="w-24 shrink-0 text-center text-xs font-medium uppercase tracking-wider text-text-muted">Category</span>
                    <button
                      onClick={() => handleCompactSort('versions')}
                      className={`w-20 shrink-0 justify-end flex items-center gap-0.5 text-xs font-medium uppercase tracking-wider transition-colors ${compactSort.field === 'versions' ? 'text-accent' : 'text-text-muted hover:text-text-secondary'}`}
                    >
                      Versions
                      {compactSort.field === 'versions'
                        ? compactSort.dir === 'asc' ? <ChevronUp size={10} /> : <ChevronDown size={10} />
                        : <span className="w-2.5" />}
                    </button>
                    {/* Trails the expand chevron CompactGroupRow renders at
                        the row's right edge, keeping "Versions" over the count. */}
                    <span className="shrink-0" style={{ width: 14 }} />
                  </>
                ) : (
                  <>
                    <SortBtn field="name" label="Title" className="flex-1" orderField={activeOrderField} orderDir={activeOrderDir} onClick={handleSort} />
                    {/* User-chosen columns - see ListColumnHeader. */}
                    {listColumns.map((key, i) => (
                      <ListColumnHeader
                        key={key}
                        field={key}
                        index={i}
                        orderField={activeOrderField}
                        orderDir={activeOrderDir}
                        onSort={handleSort}
                        onMenu={openListFieldMenu}
                      />
                    ))}
                    {/* Over SongRow's rating slot. */}
                    {showRowRatings && <span className="w-10 shrink-0" />}
                    <div className="w-[84px] shrink-0 flex justify-end">
                      <button
                        onClick={(e) => setFieldMenu({ target: 'list', ...fieldMenuAnchor(e, -1) })}
                        className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-surface-raised transition-colors"
                        title="Customize columns"
                      >
                        <SlidersHorizontal size={12} />
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Song list / grid */}
          {/* relative so CompactGroupList's offset math is measured against
              this scroller rather than some higher positioned ancestor. */}
          <div ref={listScrollRef} className="relative flex-1 overflow-y-auto px-3 md:px-5 pb-4 pb-player">
            {lyricOnly ? (
              <LyricMatches
                songs={lyricResults}
                query={lyricOnly}
                loading={lyricsLoading || (loading && songs.length === 0)}
                error={lyricsError}
                heading={false}
                onPlay={handlePlay}
                onCategoryClick={handleCategoryClick}
                onEraClick={handleEraClick}
                onInfo={handleInfo}
                onContextMenu={handleContextMenu}
                selectMode={selectMode}
                selected={selected}
                onToggleSelect={toggleSelect}
              />
            ) : compactView ? loadingCompact ? (
              <SkeletonRows count={10} height={52} className="p-4 space-y-2" />
            ) : filteredCompactGroups.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-40 gap-2">
                <Layers size={32} className="text-text-muted opacity-30" />
                <p className="text-text-muted text-sm">
                  {compactGroups.length === 0 ? 'No version groups yet' : `No version groups match "${debouncedSearch}"`}
                </p>
              </div>
            ) : (
              <CompactGroupList
                scrollRef={listScrollRef}
                groups={filteredCompactGroups}
                expanded={expandedGroups}
                onToggleGroup={handleToggleGroup}
                onGroupContextMenu={handleGroupContextMenu}
                onPlay={handlePlay}
                onCategoryClick={handleCategoryClick}
                onEraClick={handleEraClick}
                onInfo={handleInfo}
                onContextMenu={handleContextMenu}
                selectMode={selectMode}
                selected={selected}
                onToggleSelect={toggleSelect}
              />
            ) : (loading || (activeOrderField === 'date_added' && !recentlyAddedMap)) && sortedSongs.length === 0 ? (
              viewMode === 'grid'
                ? <SkeletonCards count={8} min="17rem" height={380} className="gap-3 p-4" />
                : <SkeletonRows count={10} height={viewMode === 'list' ? 44 : 132} className={`p-4 ${viewMode === 'list' ? 'space-y-1.5' : 'space-y-3'}`} />
            ) : error && sortedSongs.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-40 gap-2 text-center">
                <p className="text-text-muted text-sm">{error}</p>
                <button onClick={() => setReloadToken((t) => t + 1)} className="text-accent text-sm underline">Retry</button>
              </div>
            ) : sortedSongs.length === 0 ? (lyricResults.length > 0 || lyricsLoading ? null : (
              <div className="flex flex-col items-center justify-center h-40 gap-2">
                <Music2 size={32} className="text-text-muted opacity-30" />
                <p className="text-text-muted text-sm">No songs found</p>
              </div>
            )) : viewMode === 'list' ? (
              <VirtualSongList
                scrollRef={listScrollRef}
                songs={sortedSongs}
                onPlay={handlePlay}
                onCategoryClick={handleCategoryClick}
                onEraClick={handleEraClick}
                onInfo={handleInfo}
                onContextMenu={handleContextMenu}
                selectMode={selectMode}
                selected={selected}
                onToggleSelect={toggleSelect}
              />
            ) : viewMode === 'grid' ? (
              <VirtualSongGrid
                scrollRef={listScrollRef}
                songs={sortedSongs}
                onPlay={handlePlay}
                onQueue={handleQueue}
                onCategoryClick={handleCategoryClick}
                onEraClick={handleEraClick}
                onInfo={handleInfo}
                onContextMenu={handleContextMenu}
                selectMode={selectMode}
                selected={selected}
                onToggleSelect={toggleSelect}
              />
            ) : (
              <VirtualSongDetailList
                scrollRef={listScrollRef}
                songs={sortedSongs}
                onPlay={handlePlay}
                onCategoryClick={handleCategoryClick}
                onEraClick={handleEraClick}
                onInfo={handleInfo}
                onContextMenu={handleContextMenu}
                selectMode={selectMode}
                selected={selected}
                onToggleSelect={toggleSelect}
                onFieldMenu={openDetailFieldMenu}
              />
            )}
            {!lyricOnly && loading && sortedSongs.length > 0 && (
              <div className="flex items-center justify-center gap-2 py-4 text-text-muted">
                <Loader2 size={16} className="animate-spin" />
              </div>
            )}
            {!lyricOnly && !loading && sortedSongs.length > 0 && (
              <p className="text-center text-text-muted text-xs py-4">{sortedSongs.length.toLocaleString()} songs total</p>
            )}
            {selectMode && <SelectionBarRoom />}
            {!lyricOnly && lyricQuery && (
              <LyricMatches
                songs={lyricResults}
                query={lyricQuery}
                loading={lyricsLoading}
                error={lyricsError}
                heading
                onPlay={handlePlay}
                onCategoryClick={handleCategoryClick}
                onEraClick={handleEraClick}
                onInfo={handleInfo}
                onContextMenu={handleContextMenu}
                selectMode={selectMode}
                selected={selected}
                onToggleSelect={toggleSelect}
              />
            )}
          </div>
        </div>
      </div>
      )}

      {/* Bulk selection action bar */}
      {selectMode && (
        <SelectionBar
          onExit={exitSelectMode}
          label={selectAllLoading
            ? <><Loader2 size={13} className="animate-spin" /> Selecting all…</>
            : <>{selected.size} {selected.size === 1 ? 'song' : 'songs'} selected</>}
          notice={(bulkZipStatus === 'partial' || bulkZipStatus === 'none') && (
            <>
              <AlertTriangle size={14} className="shrink-0" />
              {bulkZipStatus === 'none'
                ? "Couldn't download - none of the selected songs have a file available yet."
                : `${bulkZipSkipped} of ${selected.size} selected song${selected.size === 1 ? '' : 's'} ${bulkZipSkipped === 1 ? "wasn't" : "weren't"} available and ${bulkZipSkipped === 1 ? 'was' : 'were'} left out of the download.`}
            </>
          )}
        >
          <button
            onClick={selectAllSongs}
            className={SELECT_LINK}
          >
            {selectAllLoading ? 'Cancel' : 'Select all'}
          </button>
          <button
            onClick={() => setSelected(new Map())}
            className={SELECT_LINK}
          >
            Clear
          </button>
          <button
            onClick={bulkAddToQueue}
            disabled={selected.size === 0 || !canBulkAddToQueue}
            title={!canBulkAddToQueue && selected.size > 0 ? "Can't queue while a session/unsurfaced song is selected" : undefined}
            className={SELECT_BTN}
          >
            <ListPlus size={13} /> Add to queue
          </button>
          <div className="relative">
            <button
              ref={bulkPlBtnRef}
              onClick={() => setShowBulkPlaylists(v => !v)}
              disabled={selected.size === 0 || !canBulkAddToPlaylist}
              title={!canBulkAddToPlaylist && selected.size > 0 ? "Can't add to playlist while a session/unsurfaced song is selected" : undefined}
              className={SELECT_BTN}
            >
              <Plus size={13} /> Add to playlist
            </button>
            {showBulkPlaylists && (
              <AnchoredContextMenu
                anchorRef={bulkPlBtnRef}
                title="Add to playlist"
                onClose={() => setShowBulkPlaylists(false)}
                className="w-56"
                items={!account ? [] : playlists.length === 0
                  ? [{ label: 'No playlists yet.', disabled: true }]
                  : playlists.map(p => ({
                    icon: ListMusic,
                    label: p.name,
                    checked: bulkContained.has(p.id),
                    onSelect: () => bulkAddToPlaylist(p.id),
                  }))}
                footer={!account ? (
                  <div className="p-1">
                    <p className="text-xs text-text-muted mb-2">Log in to save to playlists.</p>
                    <button
                      onClick={() => { setShowUserAuth(true); setShowBulkPlaylists(false) }}
                      className="w-full py-1.5 rounded-lg bg-accent/15 text-accent text-xs font-semibold"
                    >
                      Log in
                    </button>
                  </div>
                ) : undefined}
              />
            )}
          </div>
          {canEdit && (
            <button
              onClick={() => openBulkEditor(selectedSongs)}
              disabled={selected.size === 0}
              title="Edit fields across every selected song"
              className={SELECT_BTN}
            >
              <Pencil size={13} /> Edit
            </button>
          )}
          {versionsEnabled && canProposeLinks && (
            <button
              onClick={bulkLinkVersions}
              disabled={selected.size < 2 || bulkLinkStatus === 'linking'}
              title={selected.size < 2 ? 'Select 2 or more songs to link' : 'Link selected songs as versions of each other'}
              className={SELECT_BTN}
            >
              {bulkLinkStatus === 'linking' ? (
                <><Loader2 size={13} className="animate-spin" /> Linking…</>
              ) : bulkLinkStatus === 'done' ? (
                <><Check size={13} /> Linked</>
              ) : bulkLinkStatus === 'error' ? (
                <><X size={13} /> Error</>
              ) : (
                <><Link2 size={13} /> Link versions</>
              )}
            </button>
          )}
          <button
            onClick={bulkDownloadZip}
            disabled={selected.size === 0 || bulkZipStatus === 'zipping'}
            title={
              bulkZipStatus === 'partial'
                ? `${bulkZipSkipped} of ${selected.size} selected song${selected.size === 1 ? '' : 's'} couldn't be included (no file available)`
                : bulkZipStatus === 'none'
                ? 'None of the selected songs have a downloadable file'
                : undefined
            }
            className={`${SELECT_BTN_MAIN} ${bulkZipStatus === 'partial' || bulkZipStatus === 'none' ? '!bg-amber-500' : ''}`}
          >
            {bulkZipStatus === 'zipping' ? (
              <><Loader2 size={13} className="animate-spin" /> Downloading…</>
            ) : bulkZipStatus === 'done' ? (
              <><Check size={13} /> Done</>
            ) : bulkZipStatus === 'partial' ? (
              <><AlertTriangle size={13} /> {bulkZipSkipped} skipped</>
            ) : bulkZipStatus === 'none' ? (
              <><AlertTriangle size={13} /> No files available</>
            ) : bulkZipStatus === 'error' ? (
              <><X size={13} /> Error</>
            ) : (
              <><PackageOpen size={13} /> Download</>
            )}
          </button>
        </SelectionBar>
      )}

      {fieldMenu && (
        <TrackerFieldMenu
          key={`${fieldMenu.target}:${fieldMenu.index}:${fieldMenu.x}:${fieldMenu.y}`}
          state={fieldMenu}
          keys={fieldMenu.target === 'detail' ? detailFields : listColumns}
          defaults={fieldMenu.target === 'detail' ? DEFAULT_DETAIL_FIELDS : DEFAULT_LIST_COLUMNS}
          max={fieldMenu.target === 'detail' ? MAX_DETAIL_FIELDS : MAX_LIST_COLUMNS}
          noun={fieldMenu.target === 'detail' ? 'field' : 'column'}
          dragScope={fieldMenu.target}
          onChange={fieldMenu.target === 'detail' ? setTrackerDetailFields : setTrackerListColumns}
          onClose={closeFieldMenu}
        />
      )}

      {contextMenu && (
        <SongContextMenu
          state={{ track: songToTrack(contextMenu.song), songId: contextMenu.song.id, x: contextMenu.x, y: contextMenu.y }}
          song={contextMenu.song}
          onClose={() => setContextMenu(null)}
          onInfo={() => handleInfo(contextMenu.song)}
          onPlayNext={() => playNext(songToTrack(contextMenu.song))}
          onAddToQueue={() => handleQueue(songToTrack(contextMenu.song))}
          onShowInFiles={() => handleShowInFiles(contextMenu.song)}
          canEdit={canEdit}
          onSelect={() => toggleSelect(contextMenu.song)}
          liked={likedTrackIds.includes(`jw-${contextMenu.song.id}`)}
          onToggleLike={() => toggleLike(`jw-${contextMenu.song.id}`)}
          canLinkSessionFile
          hasSessionLinkOverride={!!peekSessionEditOverride(contextMenu.song.id, activeChannel)}
          onLinkSessionFile={() => setLinkingSessionSong(contextMenu.song)}
          onClearSessionLink={() => handleClearSessionLink(contextMenu.song)}
        />
      )}

      {linkingSessionSong && (
        <FilePickerModal
          kind="audio"
          songTitle={linkingSessionSong.name}
          title="Link Session Edit file"
          switchableChannel
          onSelect={handleSessionFilePicked}
          onClose={() => setLinkingSessionSong(null)}
        />
      )}

      {bulkContextMenu && (
        <BulkContextMenu
          state={bulkContextMenu}
          onClose={() => setBulkContextMenu(null)}
          count={selected.size}
          onAddToQueue={() => { bulkAddToQueue(); setBulkContextMenu(null) }}
          onDownloadZip={() => { bulkDownloadZip(); setBulkContextMenu(null) }}
          onPlaylistsOpen={() => setBulkContextMenu((prev) => prev && !prev.showPlaylists ? { ...prev, showPlaylists: true } : prev)}
          playlists={playlists}
          account={account}
          onAddToPlaylist={(id) => { bulkAddToPlaylist(id); setBulkContextMenu(null) }}
          onLogin={() => { setShowUserAuth(true); setBulkContextMenu(null) }}
          canLinkVersions={versionsEnabled && canProposeLinks && selected.size >= 2}
          onLinkVersions={() => { bulkLinkVersions(); setBulkContextMenu(null) }}
          canBulkEdit={canEdit && selected.size > 0}
          onBulkEdit={() => { openBulkEditor(selectedSongs); setBulkContextMenu(null) }}
          canAddToPlaylist={canBulkAddToPlaylist}
          canAddToQueue={canBulkAddToQueue}
          contained={bulkContained}
        />
      )}

      {linkProposalIds !== null && (
        <VersionTitlePromptModal
          propose
          saving={savingTitlePrompt}
          onCancel={() => setLinkProposalIds(null)}
          onSkip={() => sendLinkProposal(null)}
          onSave={(title) => sendLinkProposal(title)}
        />
      )}

      {titlePromptGroupId !== null && (
        <VersionTitlePromptModal
          saving={savingTitlePrompt}
          onSkip={() => setTitlePromptGroupId(null)}
          onSave={async (title) => {
            setSavingTitlePrompt(true)
            try {
              await setGroupVersionTitle(titlePromptGroupId, title)
              invalidateCompactGroupsCache()
              setTitlePromptGroupId(null)
            } catch (e) {
              // Stay open so the title can be retried (or skipped).
              showAppToast(`Couldn't save the title: ${(e as Error).message}`, { tone: 'error' })
            } finally {
              setSavingTitlePrompt(false)
            }
          }}
        />
      )}

      <CdnDownloadToast />
    </div>
  )
}
