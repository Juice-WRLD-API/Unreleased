import PlaylistOfflineAction from './PlaylistOfflineAction'
import { reportSaveError } from '../lib/fileSave'
import React, { useEffect, useState, useCallback, useRef, useMemo, memo } from 'react'
import {
  ListMusic, Play, Loader2, Plus, Trash2, Pencil, ChevronLeft, X, Check, Heart, Shuffle,
  Music2, ListPlus, Archive, FolderInput, MoreHorizontal, Search, ChevronUp, ChevronDown, ChevronRight,
  ImageOff, Globe, Lock, Link, ListEnd, HardDrive, Layers, LayoutGrid, Rows3, Download,
  Image as ImageIcon, ArrowUpDown, AlignLeft, GripVertical, Rss, ArrowDownCircle, RotateCw, UserPlus, Users, LogOut,
} from 'lucide-react'
import { PlaylistCollaboratorsModal, PlaylistJoinModal } from './PlaylistCollaborators'
import { rememberPlaylistInvite, takePlaylistInvite } from '../lib/playlistInvitePending'
import { useOfflineStore, type OfflinePlaylistState } from '../store/useOfflineStore'
import { downloadPlaylist, offlineNeedsInstall, offlineSupported, removeOfflinePlaylist } from '../lib/offlineDownloads'
import { useStore, useStorePick } from '../store/useStore'
import { useLibraryTools } from '../store/libraryToolsStore'
import * as userApi from '../lib/userApi'
import { addTracksInBackground, addEntriesInBackground, setPlaylistPublic } from '../lib/optimisticPlaylist'
import { playlistItemsToTracks, playlistSongIds, playlistItemToEntry } from '../lib/playlistItems'
import type { PlaylistEntryInput } from '../lib/userApi'
import { showAppToast } from '../lib/appToast'
import { fetchImageBlob } from '../lib/coverImage'
import { rememberRecentPlaylist } from '../lib/recentPlaylists'
import type { PlaylistDetail, PlaylistSummary } from '../lib/userApi'
import { useCanEdit } from '../hooks/useChannelRoles'
import { Track, LocalPlaylist, LibraryTrack, FollowedPlaylist } from '../types'
import { AlbumArtThumbnail } from './AlbumArtThumbnail'
import { ProgressiveCover } from './ProgressiveCover'
import { apiFetch, JWApiSong, playlistCoverUrl, smallCoverUrl } from '../lib/juicewrldApi'
import { getSkin } from '../lib/skins'
import { libraryTrackToTrack as libTrackToTrack } from '../lib/fileTypes'
import { formatDuration, formatTotalDuration } from '../lib/format'
import LikedSongsView from './LikedSongsView'
import { AlbumArtThumb } from './LibraryTab'
import SongInfoModal from './SongInfoModal'
import SongContextMenu, { SongContextMenuState } from './SongContextMenu'
import { useExpandedGroups } from './CompactGroupRow'
import CompactVersionRows from './CompactVersionRows'
import { groupPlaylistBySong, subscribeCompactGroupsInvalidation } from '../lib/compactGroups'
import type { SongUnit } from '../lib/compactGroups'
import { versionsEnabled } from '../lib/versionsApi'
import { shareOrigin } from '../lib/platform'
import { useVirtualWindowEl } from '../hooks/useVirtualWindow'
import PlaylistCard, { FolderRow } from './PlaylistCard.mobile'
import { Sheet, SheetItem, SheetDivider } from './mobile/Sheet'
import { useLongPress } from './mobile/useLongPress'
import { useDragReorder } from './mobile/useDragReorder'
import { registerBackHandler } from '../lib/backHandlers'
import { allFolderedKeys, folderOfPlaylist, parsePlaylistKey } from '../lib/playlistFolders'
import type { PlaylistFolder } from '../lib/playlistFolders'
import { Folder, FolderPlus, FolderOpen, FolderMinus, Trophy } from 'lucide-react'
import { useGrailsStore } from '../store/grailsStore'
import { usePlaylistDetailData, usePlaylistCoverEditing } from '../hooks/usePlaylistDetailData'
import { usePlaylistSharing } from '../hooks/usePlaylistSharing'
import { usePlaylistZipDownload } from '../hooks/usePlaylistZipDownload'
import { downloadBlob, playlistJsonPayload, playlistM3uContent } from '../lib/playlistExport'
import { usePlaylistBulkDeletePlaylists, usePlaylistBulkAddPlaylistsTo } from '../hooks/usePlaylistBulkOps'
import { HeroBackdrop, PlayShuffleRow, appBarButton } from './mobile/DetailChrome'
import { CompactBar, LARGE_TITLE_COLLAPSE, LargeTitle, useScrolledPast } from './mobile/NavBar'
import { ListRow, RowDuration, RowMenuButton } from './mobile/ListRow'
import { SearchField } from './mobile/SearchField'

// Row strides for the windowed lists, scaled by the app text-size setting
// (absolute px offsets have to grow with the rem-sized covers inside them).
const TRACK_ROW_H = 64
// Scroll distance at which a detail screen's 240px cover and the title under
// it have passed beneath the app bar.
const DETAIL_TITLE_SCROLL = 280

// ── Covers ────────────────────────────────────────────────────────────────────

function PlaylistMosaic({ tracks, className = '' }: { tracks: Track[]; className?: string }): JSX.Element {
  const artUrls = tracks.slice(0, 4).map(t => t.imageUrl).filter(Boolean) as string[]
  if (artUrls.length === 0) {
    return (
      <div className={`bg-gradient-to-br from-accent/40 to-accent/10 flex items-center justify-center ${className}`}>
        <Music2 className="text-accent/50 w-1/3 h-1/3" />
      </div>
    )
  }
  if (artUrls.length < 4) return <ProgressiveCover src={artUrls[0]} className={`object-cover ${className}`} />
  return (
    <div className={`grid grid-cols-2 ${className}`} style={{ overflow: 'hidden', transform: 'translateZ(0)' }}>
      {/* Each quadrant is half the box, so the degraded covers are enough - and
          four full-size ones per playlist is exactly the load worth avoiding. */}
      {artUrls.map((url, i) => (
        <img key={i} src={smallCoverUrl(url)} alt="" className="w-full h-full object-cover" style={{ aspectRatio: '1' }} />
      ))}
    </div>
  )
}

function LocalPlaylistMosaic({ trackIds, className = '' }: { trackIds: string[]; className?: string }): JSX.Element {
  // Covers live in the store's libraryArt map (keyed by track id), populated as
  // tracks are viewed in the Library tab - read them straight from there.
  const libraryArt = useStore(s => s.libraryArt)
  const covers = trackIds.map(id => libraryArt[id]).filter((a): a is string => !!a).slice(0, 4)
  if (covers.length === 0) {
    return (
      <div className={`bg-gradient-to-br from-accent/40 to-accent/10 flex items-center justify-center ${className}`}>
        <HardDrive className="text-accent/50 w-1/3 h-1/3" />
      </div>
    )
  }
  if (covers.length < 4) return <img src={covers[0]} alt="" className={`object-cover ${className}`} />
  return (
    <div className={`grid grid-cols-2 ${className}`} style={{ overflow: 'hidden', transform: 'translateZ(0)' }}>
      {covers.map((src, i) => <img key={i} src={src} alt="" className="w-full h-full object-cover" style={{ aspectRatio: '1' }} />)}
    </div>
  )
}

// Guest playlists carry full Track snapshots (see GuestPlaylist), so their art
// comes straight off the tracks - no id lookup into another store slice.
function GuestPlaylistMosaic({ tracks, className = '' }: { tracks: Track[]; className?: string }): JSX.Element {
  const artUrls = tracks.map(t => t.imageUrl).filter((u): u is string => !!u).slice(0, 4)
  if (artUrls.length === 0) {
    return (
      <div className={`bg-gradient-to-br from-accent/40 to-accent/10 flex items-center justify-center ${className}`}>
        <Music2 className="text-accent/50 w-1/3 h-1/3" />
      </div>
    )
  }
  if (artUrls.length < 4) return <img src={artUrls[0]} alt="" className={`object-cover ${className}`} />
  return (
    <div className={`grid grid-cols-2 ${className}`} style={{ overflow: 'hidden', transform: 'translateZ(0)' }}>
      {artUrls.map((url, i) => <img key={i} src={url} alt="" className="w-full h-full object-cover" style={{ aspectRatio: '1' }} />)}
    </div>
  )
}

/** Full-bleed blurred cover behind the detail header, fading into the page.
 *  Only rendered when there IS art - the header switches to a light-on-dark
 *  (or light-on-light, on a light skin) palette to match it, which would be
 *  unreadable over a bare theme surface otherwise. `isDarkSkin` mirrors the
 *  darkening toward white on a light skin instead of always going black -
 *  a black banner slapped over an otherwise light page read as a straight-up
 *  bug rather than a design choice. Callers must flip their own text colors
 *  (see the `backdropSrc && isDarkSkin` checks below) to match. */
function totalDurationLabel(tracks: Track[]): string {
  const secs = tracks.reduce((acc, t) => acc + (t.duration ?? 0), 0)
  return secs === 0 ? '' : formatTotalDuration(secs)
}

// ── Small shared pieces ───────────────────────────────────────────────────────

function SectionLabel({ children }: { children: React.ReactNode }): JSX.Element {
  return <h2 className="px-4 pt-6 pb-2 text-title2 text-text-primary">{children}</h2>
}

function TrackSkeleton(): JSX.Element {
  return (
    <div className="px-4 pt-1">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 py-2" style={{ height: TRACK_ROW_H }}>
          <div className="w-12 h-12 rounded-lg bg-surface-overlay animate-pulse shrink-0" />
          <div className="flex-1 space-y-2">
            <div className="h-3 rounded bg-surface-overlay animate-pulse" style={{ width: `${55 + (i * 17) % 35}%` }} />
            <div className="h-2.5 rounded bg-surface-overlay animate-pulse w-1/3" />
          </div>
        </div>
      ))}
    </div>
  )
}

/** Selection drawn ON the artwork - see PlaylistCard for why. */
function SelectOverlay({ selected }: { selected: boolean }): JSX.Element {
  return (
    <div className={`absolute inset-0 flex items-center justify-center transition-colors ${selected ? 'bg-accent/75' : 'bg-black/45'}`}>
      {selected ? <Check size={20} className="text-white" strokeWidth={3} /> : <span className="w-5 h-5 rounded-full border-2 border-white/85" />}
    </div>
  )
}

// ── Track row ─────────────────────────────────────────────────────────────────

interface TrackRowProps {
  track: Track
  /** Set for device-local playlists: art is read off the file, not a URL. */
  libTrack?: LibraryTrack
  current?: boolean
  selectMode: boolean
  selected: boolean
  onTap: () => void
  onLongPress: () => void
  onMenu: (e: React.MouseEvent) => void
  /** Compact view only - an arrow that opens the song's versions below it. */
  expander?: { expanded: boolean; count: number; onToggle: () => void }
  /** Saved on this device for offline play. */
  saved?: boolean
  /** Offline and not saved: it can't play right now. */
  unavailable?: boolean
}

const TrackRow = memo(function TrackRow({
  track, libTrack, current, selectMode, selected, onTap, onLongPress, onMenu, expander, saved, unavailable,
}: TrackRowProps): JSX.Element {
  const press = useLongPress({
    onTap: () => (selectMode ? onLongPress() : onTap()),
    onLongPress,
  })
  return (
    <ListRow
      {...press}
      className={unavailable && !selectMode ? 'opacity-40' : ''}
      art={libTrack
        ? <AlbumArtThumb track={libTrack} size={48} />
        : <AlbumArtThumbnail track={track} size={48} shimmer={false} eager />}
      artOverlay={selectMode ? <SelectOverlay selected={selected} /> : undefined}
      title={track.title}
      subtitle={[track.artist || 'Unknown Artist', track.album].filter(Boolean).join(' · ')}
      current={current}
      selected={selected}
      trailing={<>
        {saved && <ArrowDownCircle size={14} className="shrink-0 text-accent" aria-label="Downloaded" />}
        <RowDuration>{formatDuration(track.duration, '--:--')}</RowDuration>
        {expander && !selectMode && (
          <button
            onClick={(e) => { e.stopPropagation(); expander.onToggle() }}
            className={`shrink-0 w-9 h-11 flex items-center justify-center ${expander.expanded ? 'text-text-primary' : 'text-text-muted'} active:text-accent`}
            aria-label={`${expander.expanded ? 'Hide' : 'Show'} ${expander.count} versions`}
            aria-expanded={expander.expanded}
          >
            <ChevronDown size={18} className={`transition-transform ${expander.expanded ? 'rotate-180' : ''}`} />
          </button>
        )}
        {!selectMode ? <RowMenuButton onClick={onMenu} /> : <span className="w-2 shrink-0" />}
      </>}
    />
  )
})

/** The reorder-mode row: no artwork, no menu - just the title and a grip
 *  handle you drag it by. Used to be a pair of up/down buttons: real
 *  drag-to-reorder is an HTML5 dragstart/drop pair, which touch never fires,
 *  so this is the touch equivalent instead (see mobile/useDragReorder). */
function ReorderRow({ title, dragging, style, handleProps }: {
  title: string
  dragging: boolean
  style: React.CSSProperties
  handleProps: { onTouchStart: (e: React.TouchEvent<HTMLElement>) => void }
}): JSX.Element {
  return (
    <div
      data-drag-row
      style={style}
      className={`flex items-center gap-2 px-2 h-full bg-surface rounded-xl transition-shadow ${dragging ? 'shadow-xl' : ''}`}
    >
      <span className="flex-1 min-w-0 text-text-primary text-body truncate pl-2">{title}</span>
      <button
        {...handleProps}
        aria-label={`Drag to reorder ${title}`}
        className="w-11 h-11 shrink-0 flex items-center justify-center rounded-full text-text-muted touch-none active:text-text-primary active:bg-surface-overlay"
      ><GripVertical size={20} /></button>
    </div>
  )
}

// ── Prompt sheet ──────────────────────────────────────────────────────────────
// Every name/description entry point (create, rename, describe) is one of
// these. The desktop grew a different inline input for each - a row that turned
// into a text field, a menu that turned into a text field - which on a phone
// meant the keyboard opening over whatever you were editing.

interface PromptConfig {
  title: string
  initial: string
  placeholder?: string
  submitLabel: string
  multiline?: boolean
  /** Allowed to submit empty - used by the description editor to clear it. */
  allowEmpty?: boolean
  onSubmit: (value: string) => void
}

function PromptSheet({ config, onClose }: { config: PromptConfig; onClose: () => void }): JSX.Element {
  const [value, setValue] = useState(config.initial)
  const submit = (): void => {
    const v = value.trim()
    if (!v && !config.allowEmpty) return
    config.onSubmit(v)
    onClose()
  }
  return (
    <Sheet onClose={onClose} title={config.title}>
      <div className="px-5 pt-2 pb-2 space-y-3">
        {config.multiline ? (
          <textarea
            autoFocus
            rows={3}
            value={value}
            onChange={e => setValue(e.target.value)}
            placeholder={config.placeholder}
            className="w-full bg-[var(--fill)] rounded-2xl px-4 py-3 text-body text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-accent/50 resize-none"
          />
        ) : (
          <input
            autoFocus
            value={value}
            onChange={e => setValue(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') submit() }}
            placeholder={config.placeholder}
            enterKeyHint="done"
            className="w-full h-12 bg-[var(--fill)] rounded-2xl px-4 text-body text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-accent/50"
          />
        )}
        <button
          onClick={submit}
          disabled={!value.trim() && !config.allowEmpty}
          className="w-full h-12 rounded-full bg-accent text-white text-headline disabled:opacity-40 active:opacity-80"
        >
          {config.submitLabel}
        </button>
      </div>
    </Sheet>
  )
}

// ── State shapes ──────────────────────────────────────────────────────────────

type SortField = 'default' | 'title' | 'artist' | 'duration'
interface SortState { field: SortField; dir: 'asc' | 'desc' }

/** Which playlist a card sheet is about. No coordinates: sheets come up from
 *  the bottom edge, so there is nothing to anchor to a pointer. */
type CardTarget =
  | { kind: 'api'; playlist: PlaylistSummary }
  | { kind: 'local'; playlist: LocalPlaylist }

type SheetState =
  | { kind: 'create' }
  | { kind: 'card'; target: CardTarget }
  | { kind: 'folder'; folder: PlaylistFolder }
  | { kind: 'detail' }
  | { kind: 'export' }
  | { kind: 'guest'; id: string }
  | { kind: 'sort' }
  | { kind: 'bulkTracks' }
  /** Playlist picker. `for` decides what gets added to the chosen target. */
  | { kind: 'pick'; for: 'selectedTracks' | 'allTracks' | 'selectedPlaylists'; source?: CardTarget }
  | { kind: 'moveToFolder'; keys: string[] }

const LS_LAYOUT = 'playlists:layout'

// Entries worth copying into another playlist: songs that can play (not a
// session or unsurfaced) and every file entry.
function copyableEntries(detail: PlaylistDetail): PlaylistEntryInput[] {
  return detail.items
    .filter(item => !item.song || !['recording_session', 'unsurfaced'].includes(item.song.category))
    .map(playlistItemToEntry)
    .filter((e): e is PlaylistEntryInput => e != null)
}

const trackIsPlayable = (t: Track): boolean => !!t.path

/** One line on where a playlist's offline download stands. */
function offlineStatusText(st: OfflinePlaylistState): string {
  const cant = st.skipped ? ` · ${st.skipped} can't be downloaded` : ''
  switch (st.status) {
    case 'queued': return st.done > 0 ? `Download paused · ${st.done} of ${st.total}` : 'Waiting to download'
    case 'downloading': return `Downloading ${st.done} of ${st.total}`
    case 'done': return `Downloaded${cant}`
    case 'partial': return `${st.done} of ${st.total} downloaded${st.failed ? ` · ${st.failed} failed` : ''}`
    case 'error': return st.error ?? 'Download failed'
  }
}

const offlineActive = (st: OfflinePlaylistState | undefined): boolean =>
  st?.status === 'queued' || st?.status === 'downloading'

export default function PlaylistsView(): JSX.Element {
  // Your grails (docs/29-grails.md) get an entry beside Liked Songs once you have any.
  const grailCount = useGrailsStore((s) => s.mine.length)
  useEffect(() => { void useGrailsStore.getState().loadMine() }, [])
  // Offline downloads (installed iOS app). Read once up here so the cards,
  // rows and sheets below can all show it.
  const offlineOn = offlineSupported()
  const offlinePlaylists = useOfflineStore(s => s.playlists)
  const offlineTrackIds = useOfflineStore(s => s.trackIds)
  const isOnline = useOfflineStore(s => s.online)
  // Dim what can't play: only worth it when there are downloads to play instead.
  const dimUnsaved = offlineOn && !isOnline && offlineTrackIds.size > 0
  const rowOffline = (t: Track): { saved: boolean; unavailable: boolean } => {
    const saved = offlineOn && offlineTrackIds.has(t.id)
    return { saved, unavailable: dimUnsaved && !saved && !t.id.startsWith('local-') }
  }
  const { account, playlists, refreshPlaylists, playTrack, playCollection, addToQueue, setShowUserAuth, likedTrackIds, toggleLike, setActiveView, setPendingEditorSongId,
    localPlaylists, libraryTracks, libraryArt, loadLibrary, deleteLocalPlaylist, renameLocalPlaylist, updateLocalPlaylist, addToLocalPlaylist, removeFromLocalPlaylist, reorderLocalPlaylist, createLocalPlaylist,
    guestPlaylists, createGuestPlaylist, deleteGuestPlaylist, renameGuestPlaylist, removeFromGuestPlaylist,
    followedPlaylists, followPlaylist, unfollowPlaylist, updateFollowedPlaylistMeta,
    pendingPlaylistId, setPendingPlaylistId,
    playlistsSelectedId: selectedId, setPlaylistsSelectedId: setSelectedId,
    playlistsSelectedLocalId: localSelectedId, setPlaylistsSelectedLocalId: setLocalSelectedId,
    playlistsSort: sortRaw, setPlaylistsSort: setSortRaw,
    playlistFolders, createFolder, renameFolder, deleteFolder, movePlaylistsToFolder,
    appTextScale, currentTrack, setHeroBleedTop, shufflePlay, playNext, theme, playlistHeroEnabledDark, playlistHeroEnabledLight } = useStorePick('account', 'playlists', 'refreshPlaylists', 'playTrack', 'shufflePlay', 'playCollection', 'addToQueue', 'setShowUserAuth', 'likedTrackIds', 'toggleLike', 'setActiveView', 'setPendingEditorSongId', 'localPlaylists', 'libraryTracks', 'libraryArt', 'loadLibrary', 'deleteLocalPlaylist', 'renameLocalPlaylist', 'updateLocalPlaylist', 'addToLocalPlaylist', 'removeFromLocalPlaylist', 'reorderLocalPlaylist', 'createLocalPlaylist', 'guestPlaylists', 'createGuestPlaylist', 'deleteGuestPlaylist', 'renameGuestPlaylist', 'removeFromGuestPlaylist', 'followedPlaylists', 'followPlaylist', 'unfollowPlaylist', 'updateFollowedPlaylistMeta', 'pendingPlaylistId', 'setPendingPlaylistId', 'playlistsSelectedId', 'setPlaylistsSelectedId', 'playlistsSelectedLocalId', 'setPlaylistsSelectedLocalId', 'playlistsSort', 'setPlaylistsSort', 'playlistFolders', 'createFolder', 'renameFolder', 'deleteFolder', 'movePlaylistsToFolder', 'appTextScale', 'currentTrack', 'setHeroBleedTop', 'playNext', 'theme', 'playlistHeroEnabledDark', 'playlistHeroEnabledLight')
  // Cast back to the component's own SortField union - the store keeps the
  // field as a plain string so it doesn't have to import this component's type.
  const sort = sortRaw as SortState
  const setSort = setSortRaw as (s: SortState) => void
  const canEdit = useCanEdit()
  // Skins beyond the classic pair mean `theme === 'dark'` no longer covers
  // "is this a dark look" - Ocean, Mocha, etc. need the dark treatment too.
  // HeroBackdrop only darkens toward black on a dark skin; a light skin
  // lightens toward white instead, so the header text below stays paired
  // with whichever tint is actually under it.
  const isDarkSkin = getSkin(theme).dark
  // The setting is tracked per skin darkness, not as one flag - see
  // playlistHeroEnabledDark/Light in useStore.ts.
  const playlistHeroEnabled = isDarkSkin ? playlistHeroEnabledDark : playlistHeroEnabledLight

  const [showLiked, setShowLiked] = useState(false)

  // One sheet at a time, plus one prompt (create/rename/describe) - a prompt can
  // be raised *from* a sheet, so they're separate slots.
  const [sheet, setSheet] = useState<SheetState | null>(null)
  const [prompt, setPrompt] = useState<PromptConfig | null>(null)
  const closeSheet = useCallback(() => setSheet(null), [])
  // Collaborators dialog for a playlist, and the "join from an invite link"
  // dialog ('' = ask for the link).
  const [collabFor, setCollabFor] = useState<number | null>(null)
  const [joinToken, setJoinToken] = useState<string | null>(null)

  // Grid or list for the library. Covers are the point of a playlist, but a
  // long library is far quicker to scan as rows - so both, remembered.
  const [layout, setLayout] = useState<'grid' | 'list'>(
    () => (localStorage.getItem(LS_LAYOUT) === 'list' ? 'list' : 'grid')
  )
  useEffect(() => { localStorage.setItem(LS_LAYOUT, layout) }, [layout])

  // Guest playlists (signed-out, streamed-song playlists - see GuestPlaylist)
  // stay entirely separate from the api/local machinery: no folders, no
  // multi-select, no bulk actions. Just enough to create, open, rename, and
  // delete one, which is all that's needed while signed out.
  const [guestSelectedId, setGuestSelectedId] = useState<string | null>(null)

  // Context menu for a track row (shared with the Tracker's implementation).
  const [trackMenu, setTrackMenu] = useState<SongContextMenuState | null>(null)

  // Multi-select of playlists in the library - long-press a card to start.
  // Keyed as "api:<id>" / "local:<id>" since both id spaces are numeric and
  // could otherwise collide.
  const [plSelectMode, setPlSelectMode] = useState(false)
  const [selectedPlaylistKeys, setSelectedPlaylistKeys] = useState<Set<string>>(new Set())

  // ── Playlist folders ──────────────────────────────────────────────────────
  // Which folders are expanded in the library (UI-only, not persisted).
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set())
  const toggleFolderExpanded = (id: string): void => setExpandedFolders(prev => {
    const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next
  })

  // Multi-select of tracks within an open playlist - mirrors the Tracker's.
  // Keyed by track.id (Track has a string id; the numeric songId is derived
  // when needed for playlist/remove ops).
  const [selectMode, setSelectMode] = useState(false)
  const [selectedTracks, setSelectedTracks] = useState<Map<string, Track>>(new Map())
  const [bulkCreating, setBulkCreating] = useState(false)
  const [bulkRemoving, setBulkRemoving] = useState(false)

  // Reorder mode - the touch replacement for drag-and-drop (see ReorderRow).
  const [reorderMode, setReorderMode] = useState(false)

  // Sort + search inside an open playlist - sort itself comes from the store
  // (see playlistsSort)
  const [search, setSearch] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const searchInputRef = useRef<HTMLInputElement>(null)
  // Search across the library itself (playlist names).
  const [libSearch, setLibSearch] = useState('')

  // Compact view - the normal list, but one row per SONG (see the desktop's
  // twin for the full story): a song's versions collapse into its first
  // entry, an arrow opens all of them with prefer/exclude toggles, and
  // shuffle picks songs rather than tracks.
  const [compactView, setCompactView] = useState(false)
  const [songUnits, setSongUnits] = useState<SongUnit<Track>[]>([])
  const [loadingCompact, setLoadingCompact] = useState(false)
  const { expanded: expandedGroups, toggle: toggleGroupExpanded, clear: clearExpandedGroups } = useExpandedGroups()

  // Zip / share / bulk-add
  const [isSharedView, setIsSharedView] = useState(false)
  const [importState, setImportState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle')

  const { detail, setDetail, loadingDetail, coverData, setCoverData, coverLoading, coverImgError, setCoverImgError, loadDetail } =
    usePlaylistDetailData(selectedId, isSharedView)
  const { shareCopied, togglingPublic, handleTogglePublic, handleShare } = usePlaylistSharing(selectedId, detail, setDetail)
  const { zipState, zipProgress, handleZipDownload } = usePlaylistZipDownload()

  // Song info modal
  const [infoSong, setInfoSong] = useState<JWApiSong | null>(null)

  // Cover upload
  const coverInputRef = useRef<HTMLInputElement>(null)

  // Async cover thumbnails for the library (keyed by playlist id)
  const [covers, setCovers] = useState<Record<number, string | null>>({})
  const [mosaicImages, setMosaicImages] = useState<Record<number, string[]>>({})
  const coversLoadedRef = useRef<Set<number>>(new Set())

  const { coverUploading, handleCoverUpload, handleRemoveCover } =
    usePlaylistCoverEditing(selectedId, refreshPlaylists, setCoverData, setCoverImgError, setCovers)

  // Playlist membership cache: playlistId → Set<songId>
  const membershipCache = useRef<Map<number, Set<number>>>(new Map())

  // ── Async cover loading for the library ──────────────────────────────────
  useEffect(() => {
    const unloaded = playlists.filter(p => !coversLoadedRef.current.has(p.id))
    if (!unloaded.length) return
    unloaded.forEach(p => coversLoadedRef.current.add(p.id))

    const CONCURRENCY = 4
    let idx = 0
    const run = async (): Promise<void> => {
      while (idx < unloaded.length) {
        const p = unloaded[idx++]
        await userApi.getPlaylistCover(p.id)
          .then(c => {
            const url = c.cover_image_url ?? c.cover_image ?? null
            setCovers(prev => ({ ...prev, [p.id]: url }))
            if (c.trackImages.length) setMosaicImages(prev => ({ ...prev, [p.id]: c.trackImages }))
          })
          .catch(() => setCovers(prev => ({ ...prev, [p.id]: null })))
      }
    }
    const workers = Array.from({ length: Math.min(CONCURRENCY, unloaded.length) }, run)
    Promise.all(workers).catch(() => undefined)
  }, [playlists])

  // ── Derived data - ALL hooks at top level, no conditionals ────────────────

  const summary = useMemo(() => playlists.find(p => p.id === selectedId), [playlists, selectedId])

  // ── Open-playlist mode ────────────────────────────────────────────────────
  // The detail view below is a single tree rendered for both kinds; `isLocal`
  // is the flag that swaps the storage-specific bits (cover, rename, reorder,
  // remove, bulk targets). Everything derived from `tracks` - search, sort,
  // virtualization, multi-select - is therefore shared.
  const isLocal = selectedId == null && localSelectedId !== null
  const localPl = useMemo(
    () => (localSelectedId !== null ? localPlaylists.find(p => p.id === localSelectedId) ?? null : null),
    [localPlaylists, localSelectedId]
  )
  // Local playlists store library track ids; resolve them against the scanned
  // library (dropping ids whose file is no longer there).
  const localLibTracks = useMemo(
    () => {
      if (!localPl) return []
      // A map, not a find() per track: a big playlist against a big library stalled.
      const byId = new Map(libraryTracks.map(t => [t.id, t]))
      return localPl.trackIds.map(id => byId.get(id)).filter((t): t is LibraryTrack => !!t)
    },
    [localPl, libraryTracks]
  )
  // Rows need the LibraryTrack back (AlbumArtThumb reads art off disk by
  // filePath - AlbumArtThumbnail can only show art the API already gave us).
  const localTrackById = useMemo(() => new Map(localLibTracks.map(t => [t.id, t])), [localLibTracks])

  const tracks: Track[] = useMemo(() => {
    if (isLocal) return localLibTracks.map(libTrackToTrack)
    return detail ? playlistItemsToTracks(detail.items) : []
  }, [isLocal, localLibTracks, detail])
  // Track id -> the entry it came from, for removing and reordering by entry.
  const itemByTrackId = useMemo(
    () => new Map(detail && !isLocal ? tracks.map((t, i) => [t.id, detail.items[i]] as const) : []),
    [detail, isLocal, tracks],
  )

  const otherPlaylists = useMemo(() => playlists.filter(p => p.id !== selectedId), [playlists, selectedId])
  const otherLocalPlaylists = useMemo(() => localPlaylists.filter(p => p.id !== localSelectedId), [localPlaylists, localSelectedId])
  // Reordering only makes sense against the stored order - not a sorted or
  // filtered view of it.
  const canReorder = !isSharedView && sort.field === 'default' && !search.trim()
  // Collaborators add, remove and reorder; the name, description, cover,
  // visibility and deleting stay with the owner. Local playlists are always yours.
  const isOwner = isLocal || userApi.ownsPlaylist(detail ?? summary)
  const canEditDetails = !isSharedView && isOwner

  const displayTracks = useMemo(() => {
    let result = tracks
    if (search.trim()) {
      const q = search.toLowerCase()
      result = result.filter(t => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q))
    }
    if (sort.field !== 'default') {
      result = [...result].sort((a, b) => {
        let cmp = 0
        if (sort.field === 'title') cmp = a.title.localeCompare(b.title)
        else if (sort.field === 'artist') cmp = a.artist.localeCompare(b.artist)
        else if (sort.field === 'duration') cmp = (a.duration || 0) - (b.duration || 0)
        return sort.dir === 'asc' ? cmp : -cmp
      })
    }
    return result
  }, [tracks, search, sort])

  // ── Detail track-list virtualization ───────────────────────────────────────
  // Element-state refs (not RefObjects) because the detail view mounts long
  // after this component does - see useVirtualWindowEl.
  const [listScrollEl, setListScrollEl] = useState<HTMLDivElement | null>(null)
  // The library root's scroller, for its collapsing large title; and how far
  // a detail screen's list has to scroll before its hero title is under the
  // app bar and the bar should show the name instead.
  const [libraryScrollEl, setLibraryScrollEl] = useState<HTMLDivElement | null>(null)
  const libraryCollapsed = useScrolledPast(libraryScrollEl, LARGE_TITLE_COLLAPSE)
  const detailTitleUnder = useScrolledPast(listScrollEl, DETAIL_TITLE_SCROLL)
  const [guestScrollEl, setGuestScrollEl] = useState<HTMLDivElement | null>(null)
  const guestTitleUnder = useScrolledPast(guestScrollEl, DETAIL_TITLE_SCROLL)
  const [listContentEl, setListContentEl] = useState<HTMLDivElement | null>(null)
  const trackRowH = Math.round(TRACK_ROW_H * appTextScale)
  const { start: rowStart, end: rowEnd, totalHeight: rowsTotalHeight } =
    useVirtualWindowEl(listScrollEl, listContentEl, displayTracks.length, trackRowH)

  // Compact view's rows: one per song, in displayTracks' (search + sort)
  // order, led by the song's first visible entry. A track the grouping hasn't
  // caught up with yet (just added) shows as its own row.
  const compactRows = useMemo(() => {
    const unitOf = new Map<Track, SongUnit<Track>>()
    for (const u of songUnits) for (const { item } of u.items) unitOf.set(item, u)
    const seen = new Set<SongUnit<Track>>()
    const rows: { lead: Track; unit: SongUnit<Track> }[] = []
    for (const t of displayTracks) {
      const unit = unitOf.get(t)
      if (!unit) { rows.push({ lead: t, unit: { groupId: null, items: [{ item: t, meta: null }], versions: [] } }); continue }
      if (seen.has(unit)) continue
      seen.add(unit)
      rows.push({ lead: t, unit })
    }
    return rows
  }, [songUnits, displayTracks])
  const compactLeads = useMemo(() => compactRows.map(r => r.lead), [compactRows])
  const playlistTrackBySong = useMemo(
    () => new Map(tracks.map(t => [userApi.trackIdToSongId(t.id) ?? -1, t])),
    [tracks]
  )

  // ── Effects ────────────────────────────────────────────────────────────────

  // Populate membership cache when a detail loads
  useEffect(() => {
    if (detail) membershipCache.current.set(detail.id, new Set(playlistSongIds(detail.items)))
  }, [detail])

  // Bumped by the invalidation subscriber below so an edit made elsewhere
  // (e.g. Editor → Versions) shows up here immediately even while this view
  // stays mounted and neither compactView nor tracks changes.
  const [compactReloadToken, setCompactReloadToken] = useState(0)
  const compactViewRef = useRef(compactView)
  useEffect(() => { compactViewRef.current = compactView }, [compactView])
  useEffect(() => subscribeCompactGroupsInvalidation(() => {
    if (compactViewRef.current) setCompactReloadToken(t => t + 1)
  }), [])

  useEffect(() => {
    if (!compactView || isLocal) { setSongUnits([]); return }
    let cancelled = false
    setLoadingCompact(true)
    groupPlaylistBySong(tracks, t => userApi.trackIdToSongId(t.id) ?? -1).then(units => {
      if (cancelled) return
      setSongUnits(units)
      setLoadingCompact(false)
    }, () => {
      // Rows fall back to one per track rather than "Loading…" for good.
      if (cancelled) return
      setSongUnits([])
      setLoadingCompact(false)
    })
    return () => { cancelled = true }
  }, [compactView, isLocal, tracks, compactReloadToken])

  // Load local library so playlist tracks resolve
  useEffect(() => { loadLibrary() }, [])

  // Listen for nav "Playlists" re-click → go back to the library
  useEffect(() => {
    const h = (): void => {
      setSelectedId(null); setLocalSelectedId(null); setGuestSelectedId(null); setShowLiked(false)
      setSearch(''); setSearchOpen(false); setSort({ field: 'default', dir: 'asc' }); setIsSharedView(false)
    }
    window.addEventListener('playlists:back', h)
    return () => window.removeEventListener('playlists:back', h)
  }, [])

  // Autofocus the search input when it expands from the icon
  useEffect(() => { if (searchOpen) searchInputRef.current?.focus() }, [searchOpen])

  // Auto-open playlist from URL params (e.g. /playlists?id=123&view=shared)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const id = params.get('id')
    if (id) setSelectedId(Number(id))
    if (params.get('view') === 'shared') setIsSharedView(true)
  }, [])

  // Open a playlist requested from elsewhere in the app. A store field (not the
  // URL-param effect above) is needed because it has to work even when this
  // component is already mounted - the URL effect only runs once, on mount.
  useEffect(() => {
    if (pendingPlaylistId == null) return
    setSelectedId(pendingPlaylistId)
    setIsSharedView(false)
    setPendingPlaylistId(null)
  }, [pendingPlaylistId, setPendingPlaylistId])

  useEffect(() => { if (selectedId != null) rememberRecentPlaylist(selectedId) }, [selectedId])

  const isFollowingCurrent = useMemo(
    () => isSharedView && selectedId != null && followedPlaylists.some(f => f.id === selectedId),
    [isSharedView, selectedId, followedPlaylists]
  )

  // Keep a followed playlist's cached display fields (the grid card's name/
  // track count/cover) fresh whenever it's reopened, so "Following" doesn't
  // show stale info from the moment it was followed.
  useEffect(() => {
    if (!isSharedView || selectedId == null || !detail) return
    if (!followedPlaylists.some(f => f.id === selectedId)) return
    updateFollowedPlaylistMeta(selectedId, {
      name: detail.name,
      trackCount: detail.items?.length ?? 0,
      coverUrl: playlistCoverUrl(coverData ?? {}) ?? null,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSharedView, selectedId, detail, coverData])

  // Reset per-playlist view state when switching playlists. The sort reset
  // is skipped on the component's own first mount - this effect's dependency
  // array fires then too, and since sort lives in the store (so it survives
  // switching tabs and back - see playlistsSort), resetting it unconditionally
  // here would wipe that persistence on every tab switch.
  const sortMountedRef = useRef(false)
  useEffect(() => {
    if (sortMountedRef.current) setSort({ field: 'default', dir: 'asc' })
    sortMountedRef.current = true
    setSearch('')
    setSearchOpen(false)
    setInfoSong(null)
    setCoverImgError(false)
    setSelectMode(false)
    setSelectedTracks(new Map())
    setReorderMode(false)
    setCompactView(false)
  }, [selectedId, localSelectedId])

  // Deselecting the last item drops out of select mode on its own, so there's
  // no separate "Cancel" needed.
  useEffect(() => { if (selectMode && selectedTracks.size === 0) setSelectMode(false) }, [selectMode, selectedTracks])
  useEffect(() => { if (plSelectMode && selectedPlaylistKeys.size === 0) setPlSelectMode(false) }, [plSelectMode, selectedPlaylistKeys])

  // ── Handlers ───────────────────────────────────────────────────────────────

  const createPlaylist = async (name: string): Promise<void> => {
    if (!name) return
    try { await userApi.createPlaylist(name); await refreshPlaylists() } catch {}
  }

  // Delete / rename / remove-track act on whichever playlist is open - the
  // local kind goes through the store, the synced kind through the API.
  const deleteSelected = async (): Promise<void> => {
    if (isLocal) {
      if (!localPl) return
      deleteLocalPlaylist(localPl.id)
      setLocalSelectedId(null)
      return
    }
    if (selectedId == null) return
    try { await userApi.deletePlaylist(selectedId); setSelectedId(null); setLocalSelectedId(null); await refreshPlaylists() } catch {}
  }

  const leaveSelected = async (): Promise<void> => {
    if (selectedId == null || !account) return
    try { await userApi.leavePlaylist(selectedId, account.id); setSelectedId(null); await refreshPlaylists() } catch { showAppToast("Couldn't leave the playlist") }
  }

  // Opened from an invite link (/playlists/join/<token>): ask to join.
  useEffect(() => {
    const token = userApi.playlistInviteTokenFrom(window.location.pathname.startsWith('/playlists/join/') ? window.location.pathname : '')
    if (!token) return
    setJoinToken(token)
    // Signing in with Discord leaves the page; App brings the link back after.
    if (!useStore.getState().account) rememberPlaylistInvite(token)
    window.history.replaceState(window.history.state, '', '/playlists')
  }, [])

  const renameSelected = async (name: string): Promise<void> => {
    if (!name) return
    if (isLocal) {
      if (localPl) renameLocalPlaylist(localPl.id, name)
      return
    }
    if (selectedId == null) return
    try {
      const u = await userApi.renamePlaylist(selectedId, name)
      setDetail(u)
      await refreshPlaylists()
    } catch {}
  }

  // Optimistic remove - no loading flash
  const removeTrack = useCallback(async (track: Track) => {
    if (isLocal) {
      if (localPl) removeFromLocalPlaylist(localPl.id, track.id)
      return
    }
    const item = itemByTrackId.get(track.id)
    if (selectedId == null || !item) return
    setDetail(prev => prev ? { ...prev, items: prev.items.filter(i => i.id !== item.id) } : null)
    if (item.song) membershipCache.current.get(selectedId)?.delete(item.song.id)
    try { await userApi.removePlaylistEntry(selectedId, item.id); await refreshPlaylists() }
    catch { showAppToast("Couldn't remove the track"); await loadDetail(selectedId) }
  }, [isLocal, localPl, removeFromLocalPlaylist, selectedId, itemByTrackId, loadDetail, refreshPlaylists])

  // ── Multi-select bulk actions (tracks) ────────────────────────────────────
  const toggleTrackSelect = useCallback((track: Track) => {
    setSelectMode(true)
    setSelectedTracks(prev => {
      const next = new Map(prev)
      if (next.has(track.id)) next.delete(track.id)
      else next.set(track.id, track)
      return next
    })
  }, [])

  const exitSelectMode = useCallback(() => {
    setSelectMode(false)
    setSelectedTracks(new Map())
  }, [])

  const selectedTrackList = useMemo(() => [...selectedTracks.values()], [selectedTracks])

  const bulkAddToQueue = useCallback(() => {
    selectedTrackList.filter(t => t.path).forEach(t => addToQueue(t))
    exitSelectMode()
  }, [selectedTrackList, addToQueue, exitSelectMode])

  const bulkAddToPlaylist = useCallback(async (targetId: number) => {
    if (!selectedTrackList.length) return
    const ids = selectedTrackList
      .map(t => (t.id ? userApi.trackIdToSongId(t.id) : null))
      .filter((id): id is number => id != null && id > 0)
    // Optimistic: mark membership and leave select mode now, add in the
    // background, and drop whatever failed back out of the cache.
    const targetSet = membershipCache.current.get(targetId) ?? new Set<number>()
    ids.forEach(id => targetSet.add(id))
    membershipCache.current.set(targetId, targetSet)
    exitSelectMode()
    const failed = await addTracksInBackground(targetId, selectedTrackList)
    failed.forEach(t => { const id = userApi.trackIdToSongId(t.id); if (id != null) membershipCache.current.get(targetId)?.delete(id) })
  }, [selectedTrackList, exitSelectMode])

  // Local counterpart - device-only playlists hold library track ids, so the
  // selection goes in verbatim with no id translation.
  const bulkAddToLocalPlaylist = useCallback((targetId: string) => {
    selectedTrackList.forEach(t => addToLocalPlaylist(targetId, t.id))
    exitSelectMode()
  }, [selectedTrackList, addToLocalPlaylist, exitSelectMode])

  // Same as the two above, but into a playlist created on the spot - otherwise
  // the bulk bar is a dead end for anyone whose only playlist is the open one.
  const bulkCreateAndAddToPlaylist = useCallback(async (name: string) => {
    if (!name) return
    if (isLocal) {
      createLocalPlaylist(name)
      // createLocalPlaylist applies synchronously and parks the new id in
      // activeLocalPlaylistId (same trick SongContextMenu uses).
      const newId = useStore.getState().activeLocalPlaylistId
      if (newId) selectedTrackList.forEach(t => addToLocalPlaylist(newId, t.id))
      exitSelectMode()
      return
    }
    const ids = selectedTrackList
      .map(t => (t.id ? userApi.trackIdToSongId(t.id) : null))
      .filter((id): id is number => id != null && id > 0)
    if (!ids.length) return
    setBulkCreating(true)
    try {
      const playlist = await userApi.createPlaylist(name)
      await userApi.addSongsToPlaylist(playlist.id, ids).catch(() => undefined)
      membershipCache.current.set(playlist.id, new Set(ids))
      await refreshPlaylists()
      exitSelectMode()
    } catch {} finally { setBulkCreating(false) }
  }, [isLocal, createLocalPlaylist, addToLocalPlaylist, selectedTrackList, refreshPlaylists, exitSelectMode])

  // Remove every selected track in one pass, then refresh once (rather than
  // per-track like removeTrack) - otherwise a large selection fires a refresh
  // storm. Optimistically drops them from the open detail first.
  const bulkRemove = useCallback(async () => {
    if (isLocal) {
      if (!localPl) return
      selectedTrackList.forEach(t => removeFromLocalPlaylist(localPl.id, t.id))
      exitSelectMode()
      return
    }
    if (selectedId == null) return
    const items = selectedTrackList
      .map(t => itemByTrackId.get(t.id))
      .filter((it): it is NonNullable<typeof it> => it != null)
    if (!items.length) return
    setBulkRemoving(true)
    const idSet = new Set(items.map(it => it.id))
    setDetail(prev => prev ? { ...prev, items: prev.items.filter(i => !idSet.has(i.id)) } : null)
    items.forEach(it => { if (it.song) membershipCache.current.get(selectedId)?.delete(it.song.id) })
    try {
      await Promise.all(items.map(it => userApi.removePlaylistEntry(selectedId, it.id)))
      await refreshPlaylists()
    } catch { showAppToast("Couldn't remove every track"); await loadDetail(selectedId) }
    setBulkRemoving(false)
    exitSelectMode()
  }, [isLocal, localPl, removeFromLocalPlaylist, selectedId, selectedTrackList, refreshPlaylists, loadDetail, exitSelectMode])

  // ── Multi-select of playlists ─────────────────────────────────────────────
  const togglePlaylistSelect = useCallback((key: string) => {
    setPlSelectMode(true)
    setSelectedPlaylistKeys(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  const exitPlaylistSelectMode = useCallback(() => {
    setPlSelectMode(false)
    setSelectedPlaylistKeys(new Set())
  }, [])

  const { busy: bulkDeletingPlaylists, run: runBulkDeletePlaylists } = usePlaylistBulkDeletePlaylists(
    refreshPlaylists, deleteLocalPlaylist, selectedId, setSelectedId, localSelectedId, setLocalSelectedId, exitPlaylistSelectMode,
  )
  const bulkDeletePlaylists = useCallback(() => runBulkDeletePlaylists([...selectedPlaylistKeys]), [runBulkDeletePlaylists, selectedPlaylistKeys])

  // "Add to playlist" only makes sense when every selected playlist is the same
  // kind, since a synced (api) target can't hold local-only tracks and vice
  // versa. Mixed selections simply don't offer the action.
  const selectedPlaylistKind = useMemo(() => {
    const kinds = new Set([...selectedPlaylistKeys].map(k => k.split(':')[0]))
    return kinds.size === 1 ? ([...kinds][0] as 'api' | 'local') : null
  }, [selectedPlaylistKeys])

  const { busy: bulkAddingPlaylists, run: runBulkAddPlaylistsTo } = usePlaylistBulkAddPlaylistsTo(
    refreshPlaylists, localPlaylists, addToLocalPlaylist, exitPlaylistSelectMode,
  )
  const bulkAddPlaylistsTo = useCallback(
    (target: { kind: 'api'; id: number } | { kind: 'local'; id: string }) => runBulkAddPlaylistsTo([...selectedPlaylistKeys], target),
    [runBulkAddPlaylistsTo, selectedPlaylistKeys],
  )

  /** Move one track within the stored order (reorder mode). */
  const moveTrack = useCallback(async (from: number, to: number) => {
    if (from === to || to < 0 || to >= tracks.length) return
    if (isLocal) {
      if (!localPl) return
      const ids = localLibTracks.map(t => t.id)
      const [moved] = ids.splice(from, 1)
      ids.splice(to, 0, moved)
      reorderLocalPlaylist(localPl.id, ids)
      return
    }
    if (!detail || selectedId == null) return
    const newItems = [...detail.items]
    const [removed] = newItems.splice(from, 1)
    newItems.splice(to, 0, removed)
    setDetail({ ...detail, items: newItems })
    try {
      const updated = await userApi.reorderPlaylistItems(selectedId, newItems.map(it => it.id))
      setDetail(updated)
    } catch { showAppToast("Couldn't reorder the playlist"); await loadDetail(selectedId) }
  }, [tracks.length, isLocal, localPl, localLibTracks, reorderLocalPlaylist, detail, selectedId, loadDetail])

  const trackDrag = useDragReorder(tracks.length, moveTrack)

  const openSongInfo = useCallback(async (songId: number) => {
    try { setInfoSong(await apiFetch<JWApiSong>(`/songs/${songId}/`)) } catch {}
  }, [])

  const saveDescription = useCallback(async (value: string) => {
    if (!selectedId) return
    try {
      const updated = await userApi.updatePlaylist(selectedId, { description: value })
      setDetail(updated)
      await refreshPlaylists()
    } catch {}
  }, [selectedId, refreshPlaylists])

  const handleExportJson = useCallback((name: string) => {
    if (!detail) return
    downloadBlob(JSON.stringify(playlistJsonPayload(detail), null, 2), 'application/json', `${name || 'playlist'}.json`)
  }, [detail])

  const handleExportM3u = useCallback((trackList: Track[], name: string) => {
    downloadBlob(playlistM3uContent(trackList), 'audio/x-mpegurl', `${name || 'playlist'}.m3u`)
  }, [])

  // Optimistic like bulkAddToPlaylist: membership is marked up front and
  // whatever fails comes back out once the background adds settle.
  const handleAddAllTo = useCallback(async (targetId: number, srcDetail: PlaylistDetail) => {
    const entries = copyableEntries(srcDetail)
    const ids = entries.flatMap(e => ('song_id' in e ? [e.song_id] : []))
    const targetSet = membershipCache.current.get(targetId) ?? new Set<number>()
    ids.forEach(id => targetSet.add(id))
    membershipCache.current.set(targetId, targetSet)
    const failed = await addEntriesInBackground(targetId, entries)
    failed.forEach(e => { if ('song_id' in e) membershipCache.current.get(targetId)?.delete(e.song_id) })
  }, [])

  const handleImportPlaylist = useCallback(async () => {
    if (!detail) return
    setImportState('loading')
    try {
      const entries = copyableEntries(detail)
      const allowedIds = entries.flatMap(e => ('song_id' in e ? [e.song_id] : []))

      // Request 1: create playlist with name + description + song_ids in one shot
      const newPl = await userApi.createPlaylist(detail.name, {
        description: detail.description,
        song_ids: allowedIds,
      })
      // Files can't go through song_ids, so they follow one by one, after
      // the songs.
      for (const e of entries) {
        if (!('song_id' in e)) await userApi.addPlaylistEntry(newPl.id, e).catch(() => undefined)
      }

      // Request 2 (optional): cover - use existing base64 directly, or fetch from URL
      const b64 = coverData?.cover_image
      const url = coverData?.cover_image_url
      if (b64) {
        await userApi.setPlaylistCoverBase64(newPl.id, b64)
      } else if (url) {
        try {
          // Checks the status too, so an error page never becomes the cover.
          const blob = await fetchImageBlob(url)
          const file = new File([blob], 'cover.jpg', { type: blob.type || 'image/jpeg' })
          await userApi.uploadPlaylistCover(newPl.id, file)
        } catch { /* skip cover on CORS/network failure */ }
      }

      await refreshPlaylists()
      setImportState('done')
      setTimeout(() => setImportState('idle'), 2500)
    } catch {
      setImportState('error')
      setTimeout(() => setImportState('idle'), 2500)
    }
  }, [detail, coverData, refreshPlaylists])

  // A default name for a folder made straight from "Move to folder → New
  // folder", where there's no name field - unique so two quick creates don't
  // collide. The user can rename via the folder's own sheet.
  const uniqueFolderName = (): string => {
    const taken = new Set(playlistFolders.map(f => f.name.toLowerCase()))
    if (!taken.has('new folder')) return 'New Folder'
    let n = 2
    while (taken.has(`new folder ${n}`)) n++
    return `New Folder ${n}`
  }

  const goBackToLibrary = useCallback((): void => {
    // Clear both ids: a stale local id left over from an earlier visit would
    // otherwise reopen that local playlist the moment the synced one closes.
    setLocalSelectedId(null)
    if (isLocal) return
    setSelectedId(null)
    if (isSharedView) { setIsSharedView(false); window.history.pushState({}, '', '/playlists') }
  }, [isLocal, isSharedView, setLocalSelectedId, setSelectedId])

  // Hardware back, innermost first. Registered once through a ref: handlers run
  // last-registered-first, so re-registering on every state change would let
  // this steal presses from a sheet that opened earlier.
  const backRef = useRef<() => boolean>(() => false)
  backRef.current = (): boolean => {
    if (selectMode) { exitSelectMode(); return true }
    if (plSelectMode) { exitPlaylistSelectMode(); return true }
    if (reorderMode) { setReorderMode(false); return true }
    if (search) { setSearch(''); setSearchOpen(false); return true }
    if (showLiked) { setShowLiked(false); return true }
    if (guestSelectedId !== null) { setGuestSelectedId(null); return true }
    if (selectedId != null || localSelectedId !== null) { goBackToLibrary(); return true }
    if (libSearch) { setLibSearch(''); return true }
    return false
  }
  useEffect(() => registerBackHandler(() => backRef.current()), [])

  // ── Library pieces ────────────────────────────────────────────────────────

  const apiById = new Map(playlists.map(p => [p.id, p]))
  const localById = new Map(localPlaylists.map(lp => [lp.id, lp]))
  const foldered = allFolderedKeys(playlistFolders)
  const ungroupedApi = playlists.filter(p => !foldered.has(`api:${p.id}`))
  const ungroupedLocal = localPlaylists.filter(lp => !foldered.has(`local:${lp.id}`))

  const apiCoverNode = (p: PlaylistSummary): React.ReactNode => (
    covers[p.id] === undefined ? <div className="w-full h-full bg-surface-raised animate-pulse" />
      : covers[p.id] ? <img src={covers[p.id]!} alt="" className="w-full h-full object-cover" onError={() => setCovers(prev => ({ ...prev, [p.id]: null }))} />
        : (() => {
          const imgs = mosaicImages[p.id] ?? []
          if (imgs.length >= 4) return (
            <div className="w-full h-full grid grid-cols-2" style={{ overflow: 'hidden', transform: 'translateZ(0)' }}>
              {imgs.map((url, i) => <img key={i} src={smallCoverUrl(url)} alt="" className="w-full h-full object-cover" style={{ aspectRatio: '1' }} />)}
            </div>
          )
          if (imgs.length > 0) return <img src={smallCoverUrl(imgs[0])} alt="" className="w-full h-full object-cover" />
          return (
            <div className="w-full h-full bg-gradient-to-br from-accent/40 to-accent/10 flex items-center justify-center">
              <Music2 className="text-accent/50 w-1/3 h-1/3" />
            </div>
          )
        })()
  )

  const openApiPlaylist = (id: number): void => { setLocalSelectedId(null); setSelectedId(id) }
  const openLocalPlaylist = (id: string): void => { setSelectedId(null); setLocalSelectedId(id) }

  const renderApiCard = (p: PlaylistSummary): JSX.Element => {
    const key = `api:${p.id}`
    const offline = offlinePlaylists[p.id]
    return (
      <PlaylistCard
        key={key}
        layout={layout}
        name={p.name}
        subtitle={`${p.track_count} ${p.track_count === 1 ? 'track' : 'tracks'}${
          userApi.ownsPlaylist(p) || !p.owner ? '' : ` · by ${p.owner.display_name}`}${
          offline ? ` · ${offlineActive(offline) ? `Downloading ${offline.done}/${offline.total}` : 'Downloaded'}` : ''}`}
        cover={apiCoverNode(p)}
        badge={offline ? (
          <span className="flex items-center gap-1 bg-black/60 text-white text-caption2 px-1.5 py-0.5 rounded-md">
            <ArrowDownCircle size={9} /> {offlineActive(offline) ? `${offline.done}/${offline.total}` : 'Downloaded'}
          </span>
        ) : undefined}
        selected={selectedPlaylistKeys.has(key)}
        selectMode={plSelectMode}
        onOpen={() => openApiPlaylist(p.id)}
        onLongPress={() => togglePlaylistSelect(key)}
        onMenu={() => setSheet({ kind: 'card', target: { kind: 'api', playlist: p } })}
      />
    )
  }

  const renderLocalCard = (lp: LocalPlaylist): JSX.Element => {
    const key = `local:${lp.id}`
    return (
      <PlaylistCard
        key={key}
        layout={layout}
        name={lp.name}
        subtitle={`${lp.trackIds.length} ${lp.trackIds.length === 1 ? 'track' : 'tracks'} · this device`}
        cover={lp.coverImage
          ? <img src={lp.coverImage} alt="" className="w-full h-full object-cover" />
          : <LocalPlaylistMosaic trackIds={lp.trackIds} className="w-full h-full" />}
        badge={<span className="flex items-center gap-1 bg-black/60 text-white text-caption2 px-1.5 py-0.5 rounded-md"><HardDrive size={9} /> Local</span>}
        selected={selectedPlaylistKeys.has(key)}
        selectMode={plSelectMode}
        onOpen={() => openLocalPlaylist(lp.id)}
        onLongPress={() => togglePlaylistSelect(key)}
        onMenu={() => setSheet({ kind: 'card', target: { kind: 'local', playlist: lp } })}
      />
    )
  }

  const openFollowedPlaylist = (id: number): void => { setLocalSelectedId(null); setSelectedId(id); setIsSharedView(true) }

  const renderFollowedCard = (f: FollowedPlaylist): JSX.Element => (
    <PlaylistCard
      key={`followed-${f.id}`}
      layout={layout}
      name={f.name}
      subtitle={`${f.trackCount} ${f.trackCount === 1 ? 'track' : 'tracks'} · Following`}
      cover={f.coverUrl
        ? <img src={f.coverUrl} alt="" className="w-full h-full object-cover" />
        : <div className="w-full h-full bg-gradient-to-br from-accent/40 to-accent/10 flex items-center justify-center"><Rss className="text-accent/50 w-1/3 h-1/3" /></div>}
      badge={<span className="flex items-center gap-1 bg-black/60 text-accent text-caption2 px-1.5 py-0.5 rounded-md"><Rss size={9} /> Following</span>}
      selected={false}
      selectMode={false}
      onOpen={() => openFollowedPlaylist(f.id)}
      onLongPress={() => unfollowPlaylist(f.id)}
      onMenu={() => unfollowPlaylist(f.id)}
    />
  )

  /** Wraps a run of cards in whichever container the current layout wants.
   *  A plain function, not a component: declared inside the view, a component
   *  gets a new identity every render and React would unmount and remount every
   *  card under it - losing any long-press in flight. */
  const cardContainer = (children: React.ReactNode): JSX.Element =>
    layout === 'grid'
      ? <div className="grid grid-cols-2 gap-x-3 gap-y-4 px-4">{children}</div>
      : <div>{children}</div>

  // Folders group both kinds of playlist by their composite key. Resolve each
  // folder's members against the currently-loaded playlists (a member whose
  // playlist was deleted since simply drops out - see the prune-on-read note in
  // lib/playlistFolders). Logged out, `playlists` is empty, so api: members drop
  // out naturally and a folder shows just its device-local playlists.
  const folderMemberCards = (f: PlaylistFolder): JSX.Element[] => {
    const out: JSX.Element[] = []
    for (const key of f.playlistKeys) {
      const parsed = parsePlaylistKey(key)
      if (!parsed) continue
      if (parsed.kind === 'api') { const p = apiById.get(Number(parsed.id)); if (p) out.push(renderApiCard(p)) }
      else { const lp = localById.get(parsed.id); if (lp) out.push(renderLocalCard(lp)) }
    }
    return out
  }

  /** `onlyWithMembers` hides folders whose members can't be resolved in the
   *  current view - the logged-out library passes true so folders holding only
   *  synced playlists don't render as misleadingly empty. */
  const renderFolders = (onlyWithMembers: boolean): React.ReactNode => {
    const entries = playlistFolders
      .map(f => ({ f, memberCards: folderMemberCards(f) }))
      .filter(({ memberCards }) => !onlyWithMembers || memberCards.length > 0)
    if (entries.length === 0) return null
    return (
      <>
        <SectionLabel>Folders</SectionLabel>
        {entries.map(({ f, memberCards }) => {
          const expanded = expandedFolders.has(f.id)
          return (
            <div key={f.id}>
              <FolderRow
                name={f.name}
                count={memberCards.length}
                expanded={expanded}
                icon={expanded ? <FolderOpen size={24} /> : <Folder size={24} />}
                onToggle={() => toggleFolderExpanded(f.id)}
                onMenu={() => setSheet({ kind: 'folder', folder: f })}
              />
              {expanded && (
                memberCards.length === 0 ? (
                  <p className="px-4 pb-3 text-text-muted text-xs">
                    Empty. Long-press a playlist and choose “Move to folder”.
                  </p>
                ) : (
                  // Indented so a folder's contents read as nested rather than
                  // as another top-level section.
                  <div className="pl-4 pb-2 border-l border-[var(--border)] ml-6">
                    {cardContainer(memberCards)}
                  </div>
                )
              )}
            </div>
          )
        })}
      </>
    )
  }

  // Library-wide search flattens everything into one list: folders, sections and
  // two storage kinds are structure you don't want to navigate while looking for
  // a name you already know.
  const libQuery = libSearch.trim().toLowerCase()
  const searchHits = libQuery
    ? [
      ...playlists.filter(p => p.name.toLowerCase().includes(libQuery)).map(renderApiCard),
      ...localPlaylists.filter(p => p.name.toLowerCase().includes(libQuery)).map(renderLocalCard),
    ]
    : []

  // ── Screens ───────────────────────────────────────────────────────────────

  const librarySubtitle = (): string => {
    const parts: string[] = []
    if (account) parts.push(`${playlists.length} playlist${playlists.length === 1 ? '' : 's'}`)
    if (guestPlaylists.length) parts.push(`${guestPlaylists.length} offline-only`)
    if (localPlaylists.length) parts.push(`${localPlaylists.length} on this device`)
    return parts.join(' · ') || 'Nothing here yet'
  }

  // The root screen's large title collapses into a glass bar as it scrolls
  // under (see mobile/NavBar). Library is in App's MOBILE_BLEED_TOP, so the
  // title pads itself below the status bar.
  const renderLibrary = (): JSX.Element => (
    <div className="relative flex-1 flex flex-col min-h-0">
      <CompactBar title="Your Library" shown={libraryCollapsed} />
      <div
        ref={setLibraryScrollEl}
        className="flex-1 overflow-y-auto overscroll-contain pb-dock"
        // Room to scroll past the floating selection bar in select mode.
        style={plSelectMode ? { paddingBottom: 'calc(var(--dock-h, 0px) + 8rem)' } : undefined}
      >
        <LargeTitle
          title="Your Library"
          subtitle={librarySubtitle()}
          trailing={<>
            {appBarButton(
              layout === 'grid' ? 'Show as list' : 'Show as grid',
              layout === 'grid' ? <Rows3 size={20} /> : <LayoutGrid size={20} />,
              () => setLayout(l => (l === 'grid' ? 'list' : 'grid')),
            )}
            {appBarButton('New playlist', <Plus size={22} />, () => setSheet({ kind: 'create' }))}
          </>}
        />

        {/* Scrolls away with the title, as iOS's search fields do. */}
        <div className="px-4 pt-1 pb-1">
          <SearchField value={libSearch} onChange={setLibSearch} placeholder="Find in Library" />
        </div>

        {libQuery ? (
          searchHits.length === 0
            ? <p className="text-text-muted text-subhead text-center py-16">No playlist matches “{libSearch}”</p>
            : <div className="pt-3">{cardContainer(searchHits)}</div>
        ) : (
          <>
            {/* Liked Songs is a playlist you never created and can't delete, so
                it sits above the library proper rather than inside the grid
                where it used to be indistinguishable from the rest. */}
            <div className="h-[68px] mt-2">
              <ListRow
                onClick={() => setShowLiked(true)}
                role="button"
                tabIndex={0}
                art={
                  <div className="w-full h-full bg-gradient-to-br from-accent/70 to-accent/20 flex items-center justify-center">
                    <Heart size={22} className="text-white" fill="currentColor" />
                  </div>
                }
                title="Liked Songs"
                subtitle={`${likedTrackIds.length} ${likedTrackIds.length === 1 ? 'track' : 'tracks'}`}
                trailing={<ChevronRight size={18} strokeWidth={2.5} className="shrink-0 mr-2 text-text-muted opacity-60" />}
              />
            </div>
            {grailCount > 0 && (
              <div className="h-[68px]">
                <ListRow
                  onClick={() => { useGrailsStore.getState().setTab('mine'); setActiveView('grails') }}
                  role="button"
                  tabIndex={0}
                  art={
                    <div className="w-full h-full bg-gradient-to-br from-amber-400/70 to-amber-400/20 flex items-center justify-center">
                      <Trophy size={22} className="text-white" fill="currentColor" />
                    </div>
                  }
                  title="Your Grails"
                  subtitle={`${grailCount} ${grailCount === 1 ? 'song' : 'songs'}`}
                  trailing={<ChevronRight size={18} strokeWidth={2.5} className="shrink-0 mr-2 text-text-muted opacity-60" />}
                />
              </div>
            )}

            {renderFolders(!account)}

            {guestPlaylists.length > 0 && (
              <>
                {/* These outlive signing in - they hold streamed songs rather
                    than account rows, and nothing migrates them. */}
                <SectionLabel>Made while signed out</SectionLabel>
                {cardContainer(guestPlaylists.map(gp => (
                    <PlaylistCard
                      key={gp.id}
                      layout={layout}
                      name={gp.name}
                      subtitle={`${gp.tracks.length} ${gp.tracks.length === 1 ? 'track' : 'tracks'}`}
                      cover={<GuestPlaylistMosaic tracks={gp.tracks} className="w-full h-full" />}
                      selected={false}
                      selectMode={false}
                      onOpen={() => setGuestSelectedId(gp.id)}
                      onLongPress={() => setSheet({ kind: 'guest', id: gp.id })}
                      onMenu={() => setSheet({ kind: 'guest', id: gp.id })}
                    />
                )))}
              </>
            )}

            {account && (
              <>
                <SectionLabel>Playlists</SectionLabel>
                {ungroupedApi.length === 0 && playlists.length === 0 ? (
                  <p className="px-4 text-text-muted text-sm py-2">
                    No synced playlists yet - tap + to make one.
                  </p>
                ) : cardContainer(ungroupedApi.map(renderApiCard))}
              </>
            )}

            {ungroupedLocal.length > 0 && (
              <>
                {/* Separated from synced playlists, mirroring Apple Music's
                    split between the cloud library and local files. */}
                <SectionLabel>On this device</SectionLabel>
                {cardContainer(ungroupedLocal.map(renderLocalCard))}
              </>
            )}

            {/* Other people's playlists followed from a share link. Live
                pointers, not copies (see FollowedPlaylist); long-press or the
                "⋯" button unfollows since there's nothing else to configure. */}
            {followedPlaylists.length > 0 && (
              <>
                <SectionLabel>Following</SectionLabel>
                {cardContainer(followedPlaylists.map(renderFollowedCard))}
              </>
            )}

            {!account && (
              <div className="flex flex-col items-center text-center gap-3 px-8 py-8 mt-4">
                <p className="text-text-secondary text-subhead max-w-xs">
                  Log in to create synced playlists that follow you to every device.
                </p>
                <button
                  onClick={() => setShowUserAuth(true)}
                  className="h-11 px-6 rounded-full bg-[var(--fill)] text-accent text-headline active:bg-[var(--fill-strong)] transition-colors"
                >Log In</button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )

  // ── Open playlist ─────────────────────────────────────────────────────────

  const renderDetail = (): JSX.Element => {
    if (isLocal && !localPl) { setLocalSelectedId(null); return <div /> }
    const durLabel = totalDurationLabel(tracks)
    const name = isLocal ? (localPl?.name ?? '') : (detail?.name ?? summary?.name ?? null)
    const loading = !isLocal && loadingDetail
    const localCover = localPl?.coverImage ?? null
    const apiCover = playlistCoverUrl(coverData ?? {})
    const hasApiCover = !!apiCover && !coverImgError
    const backdropSrc = isLocal
      ? (localCover ?? localLibTracks.map(t => libraryArt[t.id]).find(a => !!a) ?? null)
      : (apiCover ?? tracks[0]?.imageUrl ?? null)
    // Only actually dark (and so worth white text) when there's a backdrop
    // AND the active skin is a dark one - a light skin's backdrop lightens
    // toward white instead (see HeroBackdrop), which wants the normal
    // dark-on-light text.
    const heroLight = !!backdropSrc && isDarkSkin && playlistHeroEnabled

    // Compact view shuffles by song - each song one slot, its version picked
    // by preference (see the store's shufflePlay / pickGroupVersion).
    const playShuffle = (): void => {
      void shufflePlay(tracks, { bySong: compactView && !isLocal && versionsEnabled, source: 'playlist' })
    }

    return (
      // Hero, app bar and the scrollable list are siblings in one relative
      // root, not the app bar sitting outside the scroller with the hero
      // nested deep inside it (the old shape) - the hero has to be a sibling
      // to bleed *behind* the app bar and up under the status bar, and it
      // can't do that from inside the scroller's own clipped box. App.tsx
      // pulled its usual safe-area padding for this render (see heroActive
      // above), so the app bar pads itself back down to compensate.
      <div className="relative flex-1 flex flex-col min-h-0 overflow-hidden">
        {backdropSrc && playlistHeroEnabled && <HeroBackdrop src={backdropSrc} isDarkSkin={isDarkSkin} />}
        {/* App bar. It deliberately does not collapse in select mode - swapping
            it out mid-long-press moves the list under the finger; the selection
            controls live in the bottom bar instead. */}
        <div
          className="relative shrink-0 flex items-center gap-2 px-3"
          style={{ paddingTop: ownsTopInset ? 'max(0.25rem, var(--top-inset))' : '0.25rem' }}
        >
          {appBarButton('Back', <ChevronLeft size={24} strokeWidth={2.25} className="-ml-0.5" />, () => (reorderMode ? setReorderMode(false) : goBackToLibrary()), false, heroLight)}
          {/* The name joins the bar only once the hero's own title has
              scrolled under it, as an iOS detail screen's does. */}
          <span
            className={`flex-1 min-w-0 px-1 text-headline text-center truncate transition-opacity duration-200 ${heroLight ? 'text-white' : 'text-text-primary'}`}
            style={{ opacity: reorderMode || detailTitleUnder ? 1 : 0 }}
          >
            {reorderMode ? 'Reorder' : (name ?? '')}
          </span>
          {reorderMode ? (
            <button
              onClick={() => setReorderMode(false)}
              className="glass-button px-4 h-11 rounded-full text-accent text-headline active:opacity-60 transition-opacity"
            >Done</button>
          ) : (
            <>
              {tracks.length > 0 && appBarButton('Search tracks', <Search size={20} />, () => setSearchOpen(v => !v), searchOpen, heroLight)}
              {appBarButton('Playlist options', <MoreHorizontal size={20} />, () => setSheet({ kind: 'detail' }), false, heroLight)}
            </>
          )}
        </div>

        <div
          ref={setListScrollEl}
          className="relative flex-1 overflow-y-auto overscroll-contain pb-dock"
          // The selection bar floats over the end of the list in select mode
          // (see the track selection bar below); leave room to scroll past it.
          style={selectMode ? { paddingBottom: 'calc(var(--dock-h, 0px) + 8rem)' } : undefined}
        >
          {/* Hidden file input (API cover upload) */}
          <input
            ref={coverInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={e => { const f = e.target.files?.[0]; if (f) handleCoverUpload(f); e.target.value = '' }}
          />

          {/* ── Hero. Centred, the way a phone shows an album: the desktop's
              side-by-side 180px cover and text block left ~40% of a phone's
              width for a title that then wrapped anyway. Light-on-dark text
              only when there's art to sit on. ── */}
          <div className="relative px-4 pb-4 overflow-hidden">
            <div className="relative flex flex-col items-center text-center pt-2 pb-5">
              <div className="relative w-60 h-60 rounded-xl overflow-hidden shadow-2xl bg-surface-overlay">
                {isLocal ? (
                  localCover
                    ? <img src={localCover} alt="" className="w-full h-full object-cover" />
                    : <LocalPlaylistMosaic trackIds={localPl?.trackIds ?? []} className="w-full h-full" />
                ) : loading && tracks.length === 0 ? (
                  <div className="w-full h-full bg-surface-overlay animate-pulse" />
                ) : coverLoading ? (
                  <div className="w-full h-full flex items-center justify-center">
                    <Loader2 size={26} className="text-text-muted opacity-50 animate-spin" />
                  </div>
                ) : hasApiCover ? (
                  <img src={apiCover!} alt="" className="w-full h-full object-cover" onError={() => setCoverImgError(true)} />
                ) : (
                  <PlaylistMosaic tracks={tracks} className="w-full h-full" />
                )}
                {coverUploading && (
                  <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                    <Loader2 size={24} className="text-white animate-spin" />
                  </div>
                )}
              </div>

              <h1 className={`text-title2 mt-4 line-clamp-2 ${heroLight ? 'text-white' : 'text-text-primary'}`}>
                {name || <span className="bg-white/10 rounded animate-pulse text-transparent select-none">Loading…</span>}
              </h1>
              <p className={`text-subhead mt-0.5 ${heroLight ? 'text-white/70' : 'text-text-secondary'}`}>
                {isLocal ? 'This device' : (isSharedView ? 'Shared playlist' : account?.discord_username ?? 'Playlist')}
                {!loading && <> · {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'}{durLabel ? ` · ${durLabel}` : ''}</>}
                {loading && ' · loading…'}
              </p>
              {!isLocal && !isSharedView && selectedId != null && offlinePlaylists[selectedId] && (() => {
                const st = offlinePlaylists[selectedId]
                const active = offlineActive(st)
                return (
                  <p className={`flex items-center gap-1.5 text-footnote mt-1 ${
                    st.status === 'error' ? 'text-red-400' : heroLight ? 'text-white/80' : 'text-accent'}`}
                  >
                    {active ? <Loader2 size={13} className="animate-spin" /> : <ArrowDownCircle size={13} />}
                    {offlineStatusText(st)}
                  </p>
                )
              })()}

              {/* Description - synced playlists only; local ones have no such
                  field to store it in. Tapping it opens the editor sheet. */}
              {!isLocal && (detail?.description ? (
                <button
                  onClick={() => canEditDetails && setPrompt({
                    title: 'Description', initial: detail.description ?? '', multiline: true, allowEmpty: true,
                    placeholder: 'Add a description…', submitLabel: 'Save', onSubmit: saveDescription,
                  })}
                  className={`text-footnote mt-2 line-clamp-3 px-2 ${heroLight ? 'text-white/70' : 'text-text-secondary'}`}
                >{detail.description}</button>
              ) : canEditDetails && detail ? (
                <button
                  onClick={() => setPrompt({
                    title: 'Description', initial: '', multiline: true, allowEmpty: true,
                    placeholder: 'Add a description…', submitLabel: 'Save', onSubmit: saveDescription,
                  })}
                  className={`text-footnote mt-2 ${heroLight ? 'text-white/60' : 'text-accent'}`}
                >Add Description</button>
              ) : null)}
            </div>

            {/* `relative` is load-bearing: HeroBackdrop is absolutely
                positioned, so it paints above any *static* sibling no matter
                the DOM order - and the bottom of its gradient is opaque
                --surface, which is exactly where these buttons sit. */}
            <div className="relative">
            <PlayShuffleRow
              onPlay={() => playCollection(tracks, null, 'playlist')}
              onShuffle={playShuffle}
              disabled={tracks.length === 0}
            />

            {/* Track search - under Play/Shuffle rather than pinned below the
                app bar, so it reads as part of this playlist's controls
                instead of a page-level search. */}
            {searchOpen && !reorderMode && (
              <div className="flex items-center gap-3 mt-4">
                <SearchField
                  className="flex-1 min-w-0"
                  inputRef={searchInputRef}
                  value={search}
                  onChange={setSearch}
                  placeholder={`Search ${tracks.length} tracks`}
                />
                <button
                  onClick={() => { setSearch(''); setSearchOpen(false) }}
                  className={`shrink-0 text-body active:opacity-60 transition-opacity ${heroLight ? 'text-white' : 'text-accent'}`}
                >Cancel</button>
              </div>
            )}

            {/* Someone else's playlist: nothing here can be edited, only kept
                around two ways - Follow (a live pointer, always shows the
                owner's current tracks, kept on this device only, no account
                needed) or a one-time copy into your own library below. */}
            {isSharedView && detail && tracks.length > 0 && (
              <button
                onClick={() => {
                  if (isFollowingCurrent) { unfollowPlaylist(detail.id); return }
                  followPlaylist({
                    id: detail.id,
                    name: detail.name,
                    trackCount: detail.items?.length ?? 0,
                    coverUrl: playlistCoverUrl(coverData ?? {}) ?? null,
                  })
                }}
                title={isFollowingCurrent ? 'Unfollow - stop showing this in your Playlists' : 'Follow - always shows the owner\'s current tracks, kept on this device only'}
                className={`w-full h-12 mt-3 flex items-center justify-center gap-2 rounded-full text-headline transition-colors ${
                  isFollowingCurrent ? 'bg-accent/15 text-accent' : 'bg-[var(--fill)] text-text-primary active:bg-[var(--fill-strong)]'
                }`}
              >
                {isFollowingCurrent ? <Check size={17} /> : <Rss size={17} />}
                {isFollowingCurrent ? 'Following' : 'Follow'}
              </button>
            )}
            {isSharedView && account && detail && tracks.length > 0 && (
              <button
                onClick={handleImportPlaylist}
                disabled={importState === 'loading' || importState === 'done'}
                className={`w-full h-12 mt-3 flex items-center justify-center gap-2 rounded-full text-headline transition-colors disabled:opacity-70 ${
                  importState === 'done' ? 'bg-accent/15 text-accent'
                    : importState === 'error' ? 'bg-red-500/15 text-red-400'
                      : 'bg-accent text-white'
                }`}
              >
                {importState === 'loading' ? <Loader2 size={17} className="animate-spin" />
                  : importState === 'done' ? <Check size={17} />
                    : <FolderInput size={17} />}
                {importState === 'loading' ? 'Saving…' : importState === 'done' ? 'Saved to your library' : importState === 'error' ? 'Couldn’t save' : 'Save to my library'}
              </button>
            )}
            </div>
          </div>

          {/* ── Tracks ── */}
          {loading && tracks.length === 0 ? (
            <TrackSkeleton />
          ) : tracks.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 text-center px-8 py-12">
              <Music2 className="text-text-muted opacity-25" size={38} />
              <p className="text-text-muted text-sm">This playlist is empty.</p>
              <p className="text-text-muted text-xs">
                {isLocal ? 'Add tracks from the Library tab.' : 'Add tracks from the Discography or Liked Songs.'}
              </p>
            </div>
          ) : reorderMode ? (
            // Not windowed: reordering is a deliberate, short-lived mode, and
            // mounting the rows outright keeps the moved row's position stable
            // under the finger.
            <div className="px-2">
              {tracks.map((t, i) => (
                <ReorderRow
                  key={t.id}
                  title={t.title}
                  dragging={trackDrag.dragIndex === i}
                  style={{ height: trackRowH, ...trackDrag.rowStyle(i) }}
                  handleProps={trackDrag.handleProps(i)}
                />
              ))}
            </div>
          ) : compactView && !isLocal ? (
            loadingCompact && songUnits.length === 0 ? (
              <div className="flex items-center justify-center h-40 gap-2 text-text-muted">
                <Loader2 size={18} className="animate-spin" />
                <span className="text-sm">Loading versions…</span>
              </div>
            ) : compactRows.length === 0 ? (
              <p className="text-text-muted text-sm text-center py-10">No tracks match “{search}”</p>
            ) : (
              <div>
                {compactRows.map(({ lead, unit }) => {
                  const hasVersions = unit.versions.length > 1
                  const open = hasVersions && expandedGroups.has(unit.groupId!)
                  return (
                    <div key={unit.groupId ?? lead.id}>
                      <div style={{ height: trackRowH }}>
                        <TrackRow
                          track={lead}
                          {...rowOffline(lead)}
                          current={currentTrack?.id === lead.id}
                          selectMode={selectMode}
                          selected={selectedTracks.has(lead.id)}
                          onTap={() => playTrack(lead, compactLeads, null, 'playlist', { songPool: tracks })}
                          onLongPress={() => toggleTrackSelect(lead)}
                          onMenu={e => setTrackMenu({ track: lead, songId: userApi.trackIdToSongId(lead.id) ?? -1, x: e.clientX, y: e.clientY })}
                          expander={hasVersions ? { expanded: open, count: unit.versions.length, onToggle: () => toggleGroupExpanded(unit.groupId!) } : undefined}
                        />
                      </div>
                      {open && (
                        <CompactVersionRows
                          versions={unit.versions}
                          playlistTracks={playlistTrackBySong}
                          layout="mobile"
                          rowHeight={trackRowH}
                          onPlay={track => playTrack(track, compactLeads.map(t => (t === lead ? track : t)), null, 'playlist', { songPool: tracks })}
                          onMenu={(track, songId, e) => setTrackMenu({ track, songId, x: e.clientX, y: e.clientY })}
                        />
                      )}
                    </div>
                  )
                })}
              </div>
            )
          ) : displayTracks.length === 0 ? (
            <p className="text-text-muted text-sm text-center py-10">No tracks match “{search}”</p>
          ) : (
            // Windowed rows - absolutely positioned at index * trackRowH inside
            // a container sized to the full list, so only the visible slice is
            // mounted (see useVirtualWindowEl).
            <div ref={setListContentEl} style={{ height: rowsTotalHeight, position: 'relative' }}>
              {displayTracks.slice(rowStart, rowEnd).map((track, sliceIdx) => {
                const idx = rowStart + sliceIdx
                return (
                  <div
                    key={track.id}
                    style={{ position: 'absolute', top: idx * trackRowH, left: 0, right: 0, height: trackRowH }}
                  >
                    <TrackRow
                      track={track}
                      {...rowOffline(track)}
                      libTrack={isLocal ? localTrackById.get(track.id) : undefined}
                      current={currentTrack?.id === track.id}
                      selectMode={selectMode}
                      selected={selectedTracks.has(track.id)}
                      onTap={() => playTrack(track, displayTracks, null, 'playlist')}
                      onLongPress={() => toggleTrackSelect(track)}
                      onMenu={e => setTrackMenu({ track, songId: track.id ? (userApi.trackIdToSongId(track.id) ?? -1) : -1, x: e.clientX, y: e.clientY })}
                    />
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    )
  }

  // ── Guest playlist (signed out) ───────────────────────────────────────────

  const renderGuestDetail = (): JSX.Element => {
    const gp = guestPlaylists.find(p => p.id === guestSelectedId)
    if (!gp) { setGuestSelectedId(null); return <div /> }
    const art = gp.tracks.map(t => t.imageUrl).find(a => !!a) ?? null
    // See heroLight in renderDetail - only actually dark (white text) on a
    // dark skin; a light skin's backdrop lightens instead.
    const heroLight = !!art && isDarkSkin && playlistHeroEnabled
    return (
      <div className="relative flex-1 flex flex-col min-h-0 overflow-hidden">
        {art && playlistHeroEnabled && <HeroBackdrop src={art} isDarkSkin={isDarkSkin} />}
        <div
          className="relative shrink-0 flex items-center gap-2 px-3"
          style={{ paddingTop: ownsTopInset ? 'max(0.25rem, var(--top-inset))' : '0.25rem' }}
        >
          {appBarButton('Back', <ChevronLeft size={24} strokeWidth={2.25} className="-ml-0.5" />, () => setGuestSelectedId(null), false, heroLight)}
          <span
            className={`flex-1 min-w-0 px-1 text-headline text-center truncate transition-opacity duration-200 ${heroLight ? 'text-white' : 'text-text-primary'}`}
            style={{ opacity: guestTitleUnder ? 1 : 0 }}
          >{gp.name}</span>
          {appBarButton('Playlist options', <MoreHorizontal size={20} />, () => setSheet({ kind: 'guest', id: gp.id }), false, heroLight)}
        </div>

        <div ref={setGuestScrollEl} className="relative flex-1 overflow-y-auto overscroll-contain pb-dock">
          <div className="relative px-4 pb-4 overflow-hidden">
            <div className="relative flex flex-col items-center text-center pt-2 pb-5">
              <div className="w-60 h-60 rounded-xl overflow-hidden shadow-2xl bg-surface-overlay">
                <GuestPlaylistMosaic tracks={gp.tracks} className="w-full h-full" />
              </div>
              <h1 className={`text-title2 mt-4 line-clamp-2 ${heroLight ? 'text-white' : 'text-text-primary'}`}>{gp.name}</h1>
              <p className={`text-subhead mt-0.5 ${heroLight ? 'text-white/70' : 'text-text-secondary'}`}>
                Not signed in · {gp.tracks.length} {gp.tracks.length === 1 ? 'track' : 'tracks'}
              </p>
            </div>
            {/* relative for the same reason as the synced hero above. */}
            <div className="relative">
              <PlayShuffleRow
                onPlay={() => playCollection(gp.tracks, null, 'playlist')}
                onShuffle={() => { void shufflePlay(gp.tracks, { source: 'playlist' }) }}
                disabled={gp.tracks.length === 0}
              />
            </div>
          </div>

          {gp.tracks.length === 0 ? (
            <p className="text-text-muted text-sm px-8 py-10 text-center">
              No songs yet - use a song’s “Add to playlist” menu to add one here.
            </p>
          ) : (
            <div>
              {gp.tracks.map(t => (
                <div key={t.id} style={{ height: trackRowH }}>
                  <TrackRow
                    track={t}
                    {...rowOffline(t)}
                    current={currentTrack?.id === t.id}
                    selectMode={false}
                    selected={false}
                    onTap={() => playTrack(t, gp.tracks, null, 'playlist')}
                    onLongPress={() => removeFromGuestPlaylist(gp.id, t.id)}
                    onMenu={e => setTrackMenu({ track: t, songId: userApi.trackIdToSongId(t.id), x: e.clientX, y: e.clientY })}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    )
  }

  // ── Sheets ────────────────────────────────────────────────────────────────

  /** Playlist picker used by every "add these somewhere else" action. */
  const renderPickSheet = (state: Extract<SheetState, { kind: 'pick' }>): JSX.Element => {
    const forSelectedTracks = state.for === 'selectedTracks'
    const forAllTracks = state.for === 'allTracks'
    const source = state.source
    // Targets always match the kind of what's being moved: a local file can't
    // join a synced playlist, and vice versa.
    const kind: 'api' | 'local' = state.for === 'selectedPlaylists'
      ? (selectedPlaylistKind ?? 'api')
      : source
        ? source.kind
        : isLocal ? 'local' : 'api'

    const excludeApi = state.for === 'selectedPlaylists'
      ? (p: PlaylistSummary) => selectedPlaylistKeys.has(`api:${p.id}`)
      : (p: PlaylistSummary) => (source?.kind === 'api' ? p.id === source.playlist.id : p.id === selectedId)
    const excludeLocal = state.for === 'selectedPlaylists'
      ? (p: LocalPlaylist) => selectedPlaylistKeys.has(`local:${p.id}`)
      : (p: LocalPlaylist) => (source?.kind === 'local' ? p.id === source.playlist.id : p.id === localSelectedId)

    const apiTargets = kind === 'api' ? playlists.filter(p => !excludeApi(p)) : []
    const localTargets = kind === 'local' ? localPlaylists.filter(p => !excludeLocal(p)) : []

    const addToApi = async (targetId: number): Promise<void> => {
      if (forSelectedTracks) { void bulkAddToPlaylist(targetId); return }
      if (forAllTracks) {
        if (source?.kind === 'api') {
          const srcDetail = await userApi.getPlaylist(source.playlist.id)
          await handleAddAllTo(targetId, srcDetail)
        } else if (detail) {
          await handleAddAllTo(targetId, detail)
        }
        return
      }
      await bulkAddPlaylistsTo({ kind: 'api', id: targetId })
    }
    const addToLocal = (targetId: string): void => {
      if (forSelectedTracks) { bulkAddToLocalPlaylist(targetId); return }
      if (forAllTracks) {
        const src = source?.kind === 'local' ? source.playlist.trackIds : localLibTracks.map(t => t.id)
        src.forEach(id => addToLocalPlaylist(targetId, id))
        return
      }
      bulkAddPlaylistsTo({ kind: 'local', id: targetId })
    }

    return (
      <Sheet onClose={closeSheet} title="Add to playlist">
        {apiTargets.length === 0 && localTargets.length === 0 && (
          <p className="px-5 py-3 text-text-muted text-sm">No other playlist to add to.</p>
        )}
        {apiTargets.map(p => (
          <SheetItem
            key={p.id}
            icon={ListMusic}
            label={p.name}
            sub={`${p.track_count} ${p.track_count === 1 ? 'track' : 'tracks'}`}
            onClick={() => { addToApi(p.id); closeSheet() }}
          />
        ))}
        {localTargets.map(p => (
          <SheetItem
            key={p.id}
            icon={HardDrive}
            label={p.name}
            sub={`${p.trackIds.length} ${p.trackIds.length === 1 ? 'track' : 'tracks'}`}
            onClick={() => { addToLocal(p.id); closeSheet() }}
          />
        ))}
        {forSelectedTracks && (
          <>
            <SheetDivider />
            <SheetItem
              icon={bulkCreating ? Loader2 : Plus}
              label="New playlist…"
              onClick={() => {
                closeSheet()
                setPrompt({
                  title: 'New playlist', initial: '', placeholder: 'Playlist name', submitLabel: 'Create and add',
                  onSubmit: v => { bulkCreateAndAddToPlaylist(v) },
                })
              }}
            />
          </>
        )}
      </Sheet>
    )
  }

  const renderFolderPickSheet = (keys: string[]): JSX.Element => {
    const currentFolderId = keys.length === 1 ? (folderOfPlaylist(playlistFolders, keys[0])?.id ?? null) : null
    return (
      <Sheet onClose={closeSheet} title="Move to folder">
        {playlistFolders.map(f => (
          <SheetItem
            key={f.id}
            icon={Folder}
            label={f.name}
            active={currentFolderId === f.id}
            trailing={currentFolderId === f.id ? <Check size={17} className="text-accent shrink-0" /> : undefined}
            onClick={() => { movePlaylistsToFolder(keys, f.id); exitPlaylistSelectMode(); closeSheet() }}
          />
        ))}
        {currentFolderId && (
          <SheetItem
            icon={FolderMinus}
            label="Remove from folder"
            danger
            onClick={() => { movePlaylistsToFolder(keys, null); exitPlaylistSelectMode(); closeSheet() }}
          />
        )}
        <SheetDivider />
        <SheetItem
          icon={FolderPlus}
          label="New folder…"
          onClick={() => {
            closeSheet()
            setPrompt({
              title: 'New folder', initial: uniqueFolderName(), placeholder: 'Folder name', submitLabel: 'Create',
              onSubmit: v => {
                const id = createFolder(v, keys)
                if (id) setExpandedFolders(prev => new Set(prev).add(id))
                exitPlaylistSelectMode()
              },
            })
          }}
        />
      </Sheet>
    )
  }

  /** Download / cancel / retry / remove for a synced playlist's offline copy.
   *  In a Safari tab on iOS, a pointer to installing the app instead. */
  const renderOfflineSheetItems = (id: number, plName: string, empty: boolean): JSX.Element | null => {
    if (!offlineOn) {
      return offlineNeedsInstall()
        ? <SheetItem icon={ArrowDownCircle} label="Download" sub="Add this app to your Home Screen to download playlists" disabled />
        : null
    }
    const st = offlinePlaylists[id]
    if (!st) {
      return (
        <SheetItem
          icon={ArrowDownCircle}
          label="Download"
          sub="Keep it on this device to play offline"
          disabled={empty}
          onClick={() => { closeSheet(); void downloadPlaylist(id, plName) }}
        />
      )
    }
    const remove = (label: string, toast: string): JSX.Element => (
      <SheetItem
        icon={label === 'Cancel download' ? X : Trash2}
        label={label}
        sub={offlineStatusText(st)}
        danger={label !== 'Cancel download'}
        onClick={() => { closeSheet(); void removeOfflinePlaylist(id).then(() => showAppToast(toast)) }}
      />
    )
    if (offlineActive(st)) return remove('Cancel download', 'Download cancelled')
    return (
      <>
        {(st.status === 'partial' || st.status === 'error') && (
          <SheetItem icon={RotateCw} label="Retry download" onClick={() => { closeSheet(); void downloadPlaylist(id, plName) }} />
        )}
        {remove('Remove download', 'Download removed')}
      </>
    )
  }

  const renderCardSheet = (target: CardTarget): JSX.Element => {
    const isApi = target.kind === 'api'
    const pl = target.playlist
    const key = isApi ? `api:${pl.id}` : `local:${pl.id}`
    // Someone else's collaborative playlist: no rename, visibility or delete (leave instead).
    const owned = !isApi || userApi.ownsPlaylist(target.playlist as PlaylistSummary)
    const localTracksOf = (lp: LocalPlaylist): Track[] => {
      const byId = new Map(libraryTracks.map(t => [t.id, t]))
      return lp.trackIds.map(id => byId.get(id)).filter((t): t is LibraryTrack => !!t).map(libTrackToTrack)
    }

    return (
      <Sheet onClose={closeSheet} title={pl.name}>
        <SheetItem
          icon={Play}
          label="Play"
          onClick={async () => {
            closeSheet()
            if (target.kind === 'local') { const q = localTracksOf(target.playlist); if (q.length) playCollection(q, null, 'playlist'); return }
            const d = await userApi.getPlaylist(target.playlist.id).catch(() => null)
            const trks = d ? playlistItemsToTracks(d.items).filter(t => t.path) : []
            if (trks.length) playCollection(trks, null, 'playlist')
          }}
        />
        <SheetItem
          icon={Shuffle}
          label="Shuffle"
          onClick={async () => {
            closeSheet()
            const q = target.kind === 'local'
              ? localTracksOf(target.playlist)
              : playlistItemsToTracks((await userApi.getPlaylist(target.playlist.id).catch(() => null))?.items ?? []).filter(trackIsPlayable)
            void shufflePlay(q, { source: 'playlist' })
          }}
        />
        <SheetItem
          icon={ListEnd}
          label="Add all to queue"
          onClick={async () => {
            closeSheet()
            const q = target.kind === 'local'
              ? localTracksOf(target.playlist)
              : playlistItemsToTracks((await userApi.getPlaylist(target.playlist.id).catch(() => null))?.items ?? []).filter(trackIsPlayable)
            q.forEach(t => addToQueue(t))
          }}
        />
        <SheetItem
          icon={FolderInput}
          label="Add all to another playlist"
          onClick={() => setSheet({ kind: 'pick', for: 'allTracks', source: target })}
        />
        <SheetDivider />
        {owned && <SheetItem
          icon={Pencil}
          label="Rename"
          onClick={() => {
            closeSheet()
            setPrompt({
              title: 'Rename playlist', initial: pl.name, submitLabel: 'Save',
              onSubmit: async v => {
                if (target.kind === 'local') { renameLocalPlaylist(target.playlist.id, v); return }
                try {
                  await userApi.renamePlaylist(target.playlist.id, v)
                  await refreshPlaylists()
                } catch { showAppToast("Couldn't rename the playlist") }
              },
            })
          }}
        />}
        <SheetItem icon={Folder} label="Move to folder" onClick={() => setSheet({ kind: 'moveToFolder', keys: [key] })} />
        {isApi && <PlaylistOfflineAction id={Number(pl.id)} name={pl.name} />}
        {isApi && (
          <>
            {(owned || (target.playlist as PlaylistSummary).is_public) && <SheetItem
              icon={Link}
              label="Copy share link"
              onClick={async () => {
                closeSheet()
                try {
                  const p = target.playlist as PlaylistSummary
                  if (!p.is_public) { await userApi.updatePlaylist(p.id, { is_public: true }); await refreshPlaylists() }
                  await navigator.clipboard.writeText(`${shareOrigin()}/playlists?id=${p.id}&view=shared`)
                } catch {}
              }}
            />}
            {owned && <SheetItem
              icon={(target.playlist as PlaylistSummary).is_public ? Globe : Lock}
              label={(target.playlist as PlaylistSummary).is_public ? 'Make private' : 'Make public'}
              onClick={() => {
                closeSheet()
                const p = target.playlist as PlaylistSummary
                void setPlaylistPublic(p.id, !p.is_public)
              }}
            />}
            <SheetItem
              icon={owned ? UserPlus : Users}
              label={owned ? 'Invite collaborators' : 'Collaborators'}
              onClick={() => { closeSheet(); setCollabFor(pl.id as number) }}
            />
            {renderOfflineSheetItems((target.playlist as PlaylistSummary).id, pl.name, (target.playlist as PlaylistSummary).track_count === 0)}
            <SheetItem
              icon={Archive}
              label="Save as ZIP"
              onClick={() => {
                closeSheet()
                const id = (target.playlist as PlaylistSummary).id
                handleZipDownload(async () => playlistItemsToTracks((await userApi.getPlaylist(id)).items), pl.name)
              }}
            />
          </>
        )}
        <SheetDivider />
        {!owned ? (
          <SheetItem
            icon={LogOut}
            label="Leave playlist"
            danger
            onClick={async () => {
              closeSheet()
              const id = target.playlist.id as number
              if (!account) return
              try { await userApi.leavePlaylist(id, account.id) } catch { showAppToast("Couldn't leave the playlist"); return }
              if (selectedId === id) setSelectedId(null)
              await refreshPlaylists()
            }}
          />
        ) : <SheetItem
          icon={Trash2}
          label="Delete playlist"
          danger
          onClick={async () => {
            closeSheet()
            if (target.kind === 'local') {
              deleteLocalPlaylist(target.playlist.id)
              if (localSelectedId === target.playlist.id) setLocalSelectedId(null)
              return
            }
            const id = target.playlist.id
            await userApi.deletePlaylist(id).catch(() => {})
            if (selectedId === id) setSelectedId(null)
            await refreshPlaylists()
          }}
        />}
      </Sheet>
    )
  }

  const renderDetailSheet = (): JSX.Element => {
    const name = isLocal ? (localPl?.name ?? '') : (detail?.name ?? summary?.name ?? '')
    const hasApiCover = !!playlistCoverUrl(coverData ?? {}) && !coverImgError
    return (
      <Sheet onClose={closeSheet} title={name}>
        <SheetItem
          icon={ArrowUpDown}
          label="Sort"
          sub={sort.field === 'default' ? 'Playlist order' : `${sort.field} · ${sort.dir === 'asc' ? 'A–Z' : 'Z–A'}`}
          onClick={() => setSheet({ kind: 'sort' })}
        />
        {!isSharedView && (
          <SheetItem
            icon={ListMusic}
            label="Reorder tracks"
            sub={canReorder ? undefined : 'Clear the search and sort first'}
            disabled={!canReorder || tracks.length < 2}
            onClick={() => { setReorderMode(true); closeSheet() }}
          />
        )}
        {versionsEnabled && !isLocal && (
          <SheetItem
            icon={Layers}
            label="Group versions"
            active={compactView}
            trailing={compactView ? <Check size={17} className="text-accent shrink-0" /> : undefined}
            onClick={() => { setCompactView(v => !v); clearExpandedGroups(); closeSheet() }}
          />
        )}
        <SheetItem
          icon={FolderInput}
          label="Add all to another playlist"
          disabled={tracks.length === 0}
          onClick={() => setSheet({ kind: 'pick', for: 'allTracks' })}
        />
        {canEditDetails && (
          <>
            <SheetDivider />
            <SheetItem
              icon={Pencil}
              label="Rename"
              onClick={() => {
                closeSheet()
                setPrompt({ title: 'Rename playlist', initial: name, submitLabel: 'Save', onSubmit: renameSelected })
              }}
            />
            {!isLocal && (
              <>
                <SheetItem
                  icon={AlignLeft}
                  label="Edit description"
                  onClick={() => {
                    closeSheet()
                    setPrompt({
                      title: 'Description', initial: detail?.description ?? '', multiline: true, allowEmpty: true,
                      placeholder: 'Add a description…', submitLabel: 'Save', onSubmit: saveDescription,
                    })
                  }}
                />
                <SheetItem icon={ImageIcon} label="Change cover" onClick={() => { closeSheet(); coverInputRef.current?.click() }} />
                {hasApiCover && (
                  <SheetItem icon={ImageOff} label="Remove cover" onClick={() => { closeSheet(); handleRemoveCover() }} />
                )}
              </>
            )}
            {isLocal && localPl?.coverImage && (
              <SheetItem
                icon={ImageOff}
                label="Remove cover"
                onClick={() => { closeSheet(); if (localPl) updateLocalPlaylist(localPl.id, { coverImage: null }) }}
              />
            )}
          </>
        )}
        {isLocal && localPl && <SheetItem icon={Download} label="Export M3U" onClick={async () => {
          const result = await useStore.getState().exportLocalPlaylistM3u(localPl.id)
          if (!result.ok && !result.canceled) reportSaveError(new Error(result.error))
        }} />}
        {!isLocal && selectedId != null && <PlaylistOfflineAction id={selectedId} name={name || 'playlist'} />}
        {!isLocal && (
          <>
            <SheetDivider />
            {!isSharedView && selectedId != null && renderOfflineSheetItems(selectedId, name, tracks.length === 0)}
            <SheetItem
              icon={zipState === 'loading' ? Loader2 : Archive}
              label={zipState === 'error' ? 'Saving failed' : zipState === 'done' ? 'Saving started' : 'Save as ZIP'}
              disabled={zipState === 'loading' || tracks.length === 0}
              onClick={() => { handleZipDownload(tracks, name || 'playlist'); closeSheet() }}
            />
            <SheetItem
              icon={Download}
              label="Export playlist"
              disabled={tracks.length === 0}
              trailing={<ChevronRight size={17} className="text-text-muted shrink-0" />}
              onClick={() => setSheet({ kind: 'export' })}
            />
            {!isSharedView && (
              <>
                {(isOwner || detail?.is_public) && (
                  <SheetItem
                    icon={shareCopied ? Check : Link}
                    label={shareCopied ? 'Link copied' : 'Copy share link'}
                    disabled={tracks.length === 0}
                    onClick={() => { handleShare(); closeSheet() }}
                  />
                )}
                {isOwner && (
                  <SheetItem
                    icon={detail?.is_public ? Globe : Lock}
                    label={detail?.is_public ? 'Make private' : 'Make public'}
                    disabled={togglingPublic}
                    onClick={() => { handleTogglePublic(); closeSheet() }}
                  />
                )}
                {detail && selectedId != null && (
                  <SheetItem
                    icon={isOwner ? UserPlus : Users}
                    label={isOwner ? 'Invite collaborators' : 'Collaborators'}
                    onClick={() => { closeSheet(); setCollabFor(selectedId) }}
                  />
                )}
              </>
            )}
          </>
        )}
        {!isSharedView && (
          <>
            <SheetDivider />
            {isOwner
              ? <SheetItem icon={Trash2} label="Delete playlist" danger onClick={() => { closeSheet(); deleteSelected() }} />
              : <SheetItem icon={LogOut} label="Leave playlist" danger onClick={() => { closeSheet(); void leaveSelected() }} />}
          </>
        )}
      </Sheet>
    )
  }

  const SORT_OPTIONS: { field: SortField; label: string }[] = [
    { field: 'default', label: 'Playlist order' },
    { field: 'title', label: 'Title' },
    { field: 'artist', label: 'Artist' },
    { field: 'duration', label: 'Duration' },
  ]

  // ── One tree ──────────────────────────────────────────────────────────────

  const inDetail = selectedId != null || localSelectedId !== null

  // A playlist's own cover is worth bleeding under the status bar for (see
  // renderDetail/renderGuestDetail's HeroBackdrop) - the plain library browse
  // list isn't, so this only raises the shell's shared heroBleedTop flag
  // while an actual detail screen is open, and always drops it again on the
  // way out (unmount included, via the effect cleanup) so the flag can't get
  // stuck on after navigating elsewhere.
  const heroActive = inDetail || guestSelectedId !== null
  useEffect(() => {
    setHeroBleedTop(heroActive)
    return () => setHeroBleedTop(false)
  }, [heroActive, setHeroBleedTop])
  // Matches WRLD's own ownsTopInset. Always true: mobile's nav bar is
  // bottom-only now (see BottomNav), so the shell always reserves this inset
  // itself and the hero always has something to compensate for.
  const ownsTopInset = true

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {zipState !== 'idle' && (
        <div
          role="status"
          className="fixed left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-2.5 rounded-full glass glass-specular text-footnote font-medium text-text-primary"
          style={{ bottom: 'calc(var(--dock-h, 0px) + 0.5rem)' }}
        >
          {zipState === 'loading' ? <Loader2 size={15} className="animate-spin" />
            : zipState === 'done' ? <Check size={15} /> : <X size={15} />}
          <span>
            {zipState === 'loading'
              ? (zipProgress ? `Zipping ${zipProgress.done}/${zipProgress.total}…` : 'Preparing download…')
              : zipState === 'done' ? 'Download started' : 'Download failed'}
          </span>
        </div>
      )}
      {showLiked ? (
        // LikedSongsView brings its own back button and title; it only needs
        // pointing back here, and the status-bar strip this view draws under
        // (App's MOBILE_BLEED_TOP) kept clear.
        <div className="flex-1 flex flex-col min-h-0" style={{ paddingTop: 'var(--top-inset, 0px)' }}>
          <LikedSongsView onBack={() => setShowLiked(false)} />
        </div>
      ) : guestSelectedId !== null ? renderGuestDetail()
        : inDetail ? renderDetail()
          : renderLibrary()}

      {/* ── Track selection bar ── */}
      {selectMode && inDetail && (
        <div className="fixed left-3 right-3 z-20 glass glass-specular rounded-[28px] overflow-hidden" style={{ bottom: 'var(--dock-h, 0px)' }}>
          <div className="flex items-center gap-1 pl-1 pr-2 pt-1">
            <button
              onClick={exitSelectMode}
              className="w-10 h-10 flex items-center justify-center rounded-full text-text-primary active:bg-[var(--fill)]"
              aria-label="Cancel selection"
            ><X size={19} /></button>
            <span className="flex-1 min-w-0 text-text-primary text-headline truncate">{selectedTracks.size} selected</span>
            <button
              onClick={() => setSelectedTracks(new Map(displayTracks.map(t => [t.id, t])))}
              className="px-3 h-10 rounded-full text-accent text-subhead font-semibold active:opacity-60"
            >Select all</button>
          </div>
          <div className="flex items-stretch px-2 py-1.5">
            {([
              { key: 'queue', icon: ListPlus, label: 'Queue', onClick: bulkAddToQueue },
              { key: 'add', icon: Plus, label: 'Add to', onClick: () => setSheet({ kind: 'pick', for: 'selectedTracks' }) },
              { key: 'remove', icon: Trash2, label: 'Remove', hidden: isSharedView, onClick: bulkRemove },
              { key: 'more', icon: MoreHorizontal, label: 'More', onClick: () => setSheet({ kind: 'bulkTracks' }) },
            ] as const).filter(a => !('hidden' in a && a.hidden)).map(action => (
              <button
                key={action.key}
                onClick={action.onClick}
                disabled={selectedTracks.size === 0 || (action.key === 'remove' && bulkRemoving)}
                className="flex-1 flex flex-col items-center justify-center gap-1 py-2 rounded-2xl text-text-primary disabled:opacity-35 active:bg-[var(--fill)]"
              >
                {action.key === 'remove' && bulkRemoving
                  ? <Loader2 size={20} className="animate-spin" />
                  : <action.icon size={20} />}
                <span className="text-caption2 font-medium">{action.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── Playlist selection bar ── */}
      {plSelectMode && !inDetail && !showLiked && (
        <div className="fixed left-3 right-3 z-20 glass glass-specular rounded-[28px] overflow-hidden" style={{ bottom: 'var(--dock-h, 0px)' }}>
          <div className="flex items-center gap-1 pl-1 pr-2 pt-1">
            <button
              onClick={exitPlaylistSelectMode}
              className="w-10 h-10 flex items-center justify-center rounded-full text-text-primary active:bg-[var(--fill)]"
              aria-label="Cancel selection"
            ><X size={19} /></button>
            <span className="flex-1 min-w-0 text-text-primary text-headline truncate">{selectedPlaylistKeys.size} selected</span>
            <button
              onClick={() => setSelectedPlaylistKeys(new Set([
                ...playlists.map(p => `api:${p.id}`),
                ...localPlaylists.map(lp => `local:${lp.id}`),
              ]))}
              className="px-3 h-10 rounded-full text-accent text-subhead font-semibold active:opacity-60"
            >Select all</button>
          </div>
          <div className="flex items-stretch px-2 py-1.5">
            <button
              onClick={() => setSheet({ kind: 'pick', for: 'selectedPlaylists' })}
              disabled={!selectedPlaylistKind || bulkAddingPlaylists}
              className="flex-1 flex flex-col items-center justify-center gap-1 py-2 rounded-2xl text-text-primary disabled:opacity-35 active:bg-[var(--fill)]"
            >
              {bulkAddingPlaylists ? <Loader2 size={20} className="animate-spin" /> : <FolderInput size={20} />}
              <span className="text-caption2 font-medium">Merge into</span>
            </button>
            <button
              onClick={() => setSheet({ kind: 'moveToFolder', keys: [...selectedPlaylistKeys] })}
              className="flex-1 flex flex-col items-center justify-center gap-1 py-2 rounded-2xl text-text-primary active:bg-[var(--fill)]"
            >
              <Folder size={20} />
              <span className="text-caption2 font-medium">Folder</span>
            </button>
            <button
              onClick={bulkDeletePlaylists}
              disabled={bulkDeletingPlaylists}
              className="flex-1 flex flex-col items-center justify-center gap-1 py-2 rounded-2xl text-red-500 disabled:opacity-35 active:bg-[var(--fill)]"
            >
              {bulkDeletingPlaylists ? <Loader2 size={20} className="animate-spin" /> : <Trash2 size={20} />}
              <span className="text-caption2 font-medium">Delete</span>
            </button>
          </div>
        </div>
      )}

      {/* ── Sheets ── */}
      {sheet?.kind === 'create' && (
        <Sheet onClose={closeSheet} title="Create">
          {/* Signed out this makes a guest playlist instead of a synced one -
              same button, same prompt. The old UI put those behind a separate
              "New Playlist" control that only existed on the logged-out
              screen, so the action moved when you signed in. */}
          <SheetItem
            icon={ListMusic}
            label="New playlist"
            sub={account ? 'Synced to your account' : 'Kept on this device - sign in to sync it'}
            onClick={() => {
              closeSheet()
              setPrompt({
                title: 'New playlist', initial: '', placeholder: 'Playlist name', submitLabel: 'Create',
                onSubmit: v => { if (account) createPlaylist(v); else createGuestPlaylist(v) },
              })
            }}
          />
          <SheetItem
            icon={FolderPlus}
            label="New folder"
            sub="Group playlists together on this device"
            onClick={() => {
              closeSheet()
              setPrompt({
                title: 'New folder', initial: '', placeholder: 'Folder name', submitLabel: 'Create',
                onSubmit: v => { const id = createFolder(v); if (id) setExpandedFolders(prev => new Set(prev).add(id)) },
              })
            }}
          />
          {account && (
            <SheetItem
              icon={UserPlus}
              label="Join with a link"
              sub="Someone's collaborative playlist, from their invite link"
              onClick={() => { closeSheet(); setJoinToken('') }}
            />
          )}
          <SheetItem
            icon={Music2}
            label="From Spotify"
            sub="A Spotify playlist's Juice WRLD songs, as a playlist here"
            onClick={() => { closeSheet(); useLibraryTools.getState().openTools('spotify') }}
          />
          <SheetItem
            icon={Archive}
            label="Library backup"
            sub="Save your library to a file, or merge one back in"
            onClick={() => { closeSheet(); useLibraryTools.getState().openTools('backup') }}
          />
        </Sheet>
      )}

      {sheet?.kind === 'card' && renderCardSheet(sheet.target)}
      {sheet?.kind === 'pick' && renderPickSheet(sheet)}
      {sheet?.kind === 'moveToFolder' && renderFolderPickSheet(sheet.keys)}
      {sheet?.kind === 'detail' && renderDetailSheet()}

      {sheet?.kind === 'export' && (
        <Sheet onClose={closeSheet} title="Export playlist">
          <SheetItem
            label="As JSON"
            onClick={() => { handleExportJson(isLocal ? (localPl?.name ?? '') : (detail?.name ?? summary?.name ?? '')); closeSheet() }}
          />
          <SheetItem
            label="As M3U"
            onClick={() => { handleExportM3u(tracks, isLocal ? (localPl?.name ?? '') : (detail?.name ?? summary?.name ?? '')); closeSheet() }}
          />
        </Sheet>
      )}

      {sheet?.kind === 'folder' && (
        <Sheet onClose={closeSheet} title={sheet.folder.name}>
          <SheetItem
            icon={Pencil}
            label="Rename folder"
            onClick={() => {
              const f = sheet.folder
              closeSheet()
              setPrompt({ title: 'Rename folder', initial: f.name, submitLabel: 'Save', onSubmit: v => renameFolder(f.id, v) })
            }}
          />
          {/* Deleting a folder only ungroups its playlists - they return to the
              sections above, nothing is removed. */}
          <SheetItem
            icon={Trash2}
            label="Delete folder"
            sub="The playlists inside are kept"
            danger
            onClick={() => { deleteFolder(sheet.folder.id); closeSheet() }}
          />
        </Sheet>
      )}

      {sheet?.kind === 'guest' && (() => {
        const gp = guestPlaylists.find(p => p.id === sheet.id)
        if (!gp) return null
        return (
          <Sheet onClose={closeSheet} title={gp.name}>
            <SheetItem icon={Play} label="Play" disabled={!gp.tracks.length} onClick={() => { playCollection(gp.tracks, null, 'playlist'); closeSheet() }} />
            <SheetItem
              icon={Shuffle}
              label="Shuffle"
              disabled={gp.tracks.length < 2}
              onClick={() => { void shufflePlay(gp.tracks, { source: 'playlist' }); closeSheet() }}
            />
            <SheetDivider />
            <SheetItem
              icon={Pencil}
              label="Rename"
              onClick={() => {
                closeSheet()
                setPrompt({ title: 'Rename playlist', initial: gp.name, submitLabel: 'Save', onSubmit: v => renameGuestPlaylist(gp.id, v) })
              }}
            />
            <SheetItem
              icon={Trash2}
              label="Delete playlist"
              danger
              onClick={() => { deleteGuestPlaylist(gp.id); setGuestSelectedId(null); closeSheet() }}
            />
          </Sheet>
        )
      })()}

      {sheet?.kind === 'sort' && (
        <Sheet onClose={closeSheet} title="Sort tracks by">
          {SORT_OPTIONS.map(o => (
            <SheetItem
              key={o.field}
              label={o.label}
              active={sort.field === o.field}
              trailing={sort.field === o.field ? <Check size={17} className="text-accent shrink-0" /> : undefined}
              onClick={() => setSort({ field: o.field, dir: sort.dir })}
            />
          ))}
          <SheetDivider />
          <SheetItem
            icon={ChevronUp}
            label="Ascending"
            active={sort.dir === 'asc'}
            disabled={sort.field === 'default'}
            trailing={sort.dir === 'asc' ? <Check size={17} className="text-accent shrink-0" /> : undefined}
            onClick={() => setSort({ ...sort, dir: 'asc' })}
          />
          <SheetItem
            icon={ChevronDown}
            label="Descending"
            active={sort.dir === 'desc'}
            disabled={sort.field === 'default'}
            trailing={sort.dir === 'desc' ? <Check size={17} className="text-accent shrink-0" /> : undefined}
            onClick={() => setSort({ ...sort, dir: 'desc' })}
          />
        </Sheet>
      )}

      {sheet?.kind === 'bulkTracks' && (
        <Sheet onClose={closeSheet} title={`${selectedTracks.size} ${selectedTracks.size === 1 ? 'track' : 'tracks'} selected`}>
          <SheetItem icon={Play} label="Play these tracks" onClick={() => { playCollection(selectedTrackList, null, 'playlist'); exitSelectMode(); closeSheet() }} />
          <SheetItem
            icon={Shuffle}
            label="Shuffle these tracks"
            onClick={() => { void shufflePlay(selectedTrackList, { source: 'playlist' }); exitSelectMode(); closeSheet() }}
          />
          <SheetItem icon={ListPlus} label="Add to queue" onClick={() => { bulkAddToQueue(); closeSheet() }} />
          <SheetItem icon={Plus} label="Add to playlist" onClick={() => setSheet({ kind: 'pick', for: 'selectedTracks' })} />
          {!isSharedView && (
            <>
              <SheetDivider />
              <SheetItem icon={Trash2} label="Remove from this playlist" danger onClick={() => { bulkRemove(); closeSheet() }} />
            </>
          )}
          <SheetDivider />
          <SheetItem icon={X} label="Clear selection" onClick={() => { exitSelectMode(); closeSheet() }} />
        </Sheet>
      )}

      {prompt && <PromptSheet config={prompt} onClose={() => setPrompt(null)} />}

      {collabFor != null && (
        <PlaylistCollaboratorsModal
          playlistId={collabFor}
          playlistName={(collabFor === selectedId ? detail?.name : undefined) ?? playlists.find(p => p.id === collabFor)?.name ?? 'Playlist'}
          onClose={() => setCollabFor(null)}
          onChanged={() => { void refreshPlaylists() }}
          onLeft={() => { if (selectedId === collabFor) setSelectedId(null); void refreshPlaylists() }}
        />
      )}
      {joinToken !== null && (
        <PlaylistJoinModal
          initialToken={joinToken}
          onClose={() => { takePlaylistInvite(); setJoinToken(null) }}
          onJoined={(id) => { setLocalSelectedId(null); setSelectedId(id) }}
        />
      )}

      {trackMenu && (
        <SongContextMenu
          state={trackMenu}
          onClose={() => setTrackMenu(null)}
          canEdit={canEdit}
          onInfo={() => { const sid = trackMenu.songId ?? userApi.trackIdToSongId(trackMenu.track.id); if (sid && sid > 0) openSongInfo(sid) }}
          onPlay={() => playTrack(trackMenu.track, displayTracks.length ? displayTracks : [trackMenu.track], null, 'playlist')}
          onPlayNext={() => playNext(trackMenu.track)}
          onAddToQueue={() => addToQueue(trackMenu.track)}
          onSelect={inDetail ? () => toggleTrackSelect(trackMenu.track) : undefined}
          liked={likedTrackIds.includes(trackMenu.track.id)}
          onToggleLike={() => toggleLike(trackMenu.track.id)}
          removeAction={
            guestSelectedId !== null
              ? { label: 'Remove from playlist', onClick: () => removeFromGuestPlaylist(guestSelectedId, trackMenu.track.id) }
              : (inDetail && !isSharedView)
                ? { label: 'Remove from playlist', onClick: () => removeTrack(trackMenu.track) }
                : undefined
          }
        />
      )}

      <SongInfoModal
        song={infoSong}
        onClose={() => setInfoSong(null)}
        onEdit={canEdit ? (songId) => { setInfoSong(null); setPendingEditorSongId(songId); setActiveView('editor') } : undefined}
      />
    </div>
  )
}
