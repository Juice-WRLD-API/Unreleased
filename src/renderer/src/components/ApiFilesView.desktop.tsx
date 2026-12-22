import { reportSaveError } from '../lib/fileSave'
import { useState, useEffect, useMemo, useRef } from 'react'
import {
  Folder, Music2, ChevronRight, ArrowLeft, Home, Play, Loader2,
  FolderOpen, HardDrive, LayoutList, LayoutGrid, ImageIcon, Video,
  Download, ArrowUpDown, ArrowUp, ArrowDown, Link, Check, Info, ListEnd, ListPlus, Heart,
  X, Pencil, PackageOpen, CheckSquare2, Square, Search,
  Filter, MoreHorizontal, Clipboard, Plus, ListMusic, Replace, Trash2, Tags,
  FileText, FolderInput, CornerLeftUp, RefreshCw, FolderPlus, FilePlus, Upload, Sparkles, FolderSearch, Cloud, Globe, TextCursorInput,
} from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import * as userApi from '../lib/userApi'
import { isPrimaryChannelSlug } from '../hooks/useChannelRoles'
import { useTrackChannel } from '../hooks/useTrackChannel'
import {
  apiFetch,
  buildStreamUrl,
  fetchFileText,
  buildCoverArtUrl,
  smallCoverUrl,
  apiFileTrackId,
  JWApiFileEntry,
  JWApiPaginatedResponse,
} from '../lib/juicewrldApi'
import { getFileExt, getMediaType, toFileUrl } from '../lib/fileTypes'
import {
  breadcrumbs, parentFolder, fileToTrack, sortEntries, fileEntryLinkUrl, findSongByFilename, triggerDownload,
  type ViewMode, type SortBy, type SortDir,
} from '../lib/apiFilesShared'
import { startCdnFileDownload } from '../hooks/useCdnFileDownload'
import { CdnDownloadToast } from './CdnDownloadToast'
import { useApiFilesBrowse } from '../hooks/useApiFilesBrowse'
import { FolderJumpBox } from './FolderJumpBox'
import { useApiFilesZip } from '../hooks/useApiFilesZip'
import { useTrackerMatches } from '../hooks/useTrackerMatches'
import { useAddFileToPlaylist } from '../hooks/useAddFileToPlaylist'
import { usePlayFileEntry } from '../hooks/usePlayFileEntry'
import { useFileLightbox } from '../hooks/useFileLightbox'
import { useMultiSelect } from '../hooks/useMultiSelect'
import { useLongPress } from '../hooks/useLongPress'
import { basename, planDroppedUploads, proposeFileChanges, type CompFileChange } from '../lib/compFileChanges'
import { showAppToast } from '../lib/appToast'
import { GlassSegmented } from './GlassSegmented'
import { SearchHelpButton } from './SearchHelpPopover'
import { usePendingCompGhosts } from '../hooks/usePendingCompGhosts'
import { PendingGhostItem, PendingMarker } from './PendingCompGhost'
import { collectDroppedFiles, filesFromInput, isFileDrag, type LocalUpload } from '../lib/droppedFiles'
import ContextMenu from './ContextMenu'
import { Track } from '../types'
import { ProgressiveCover } from './ProgressiveCover'
import MediaLightbox from './MediaLightbox'
import TextFileViewer, { TextFileSource } from './TextFileViewer'

import { lazyOverlay } from '../lib/lazyView'
// Cuts WRLD footage out of a video (administrators), or suggests clips for review (anyone who can propose).
const WrldFootageEditor = lazyOverlay(() => import('./WrldFootageEditor'))

// lucide's `fill` is a prop, not a class, so the filled heart needs to be a
// component of its own to fit a menu item's `icon` slot.
const HeartFilled = (p: React.ComponentProps<typeof Heart>): JSX.Element => <Heart {...p} fill="currentColor" />

type MediaFilter = 'all' | 'audio' | 'image' | 'video' | 'text'

// Mirrors the main process's read-text-file cap, so an API file and a local
// file of the same size behave the same in the viewer.
const TEXT_VIEW_MAX = 2 * 1024 * 1024

const LS_SORT_BY = 'api-files:sortBy'
const LS_SORT_DIR = 'api-files:sortDir'
const LS_VIEW_MODE = 'api-files:viewMode'
const LS_TYPE_FILTER = 'api-files:typeFilter'

const MEDIA_FILTERS: { key: MediaFilter; label: string; icon: typeof Filter }[] = [
  { key: 'all', label: 'All', icon: Filter },
  { key: 'audio', label: 'Audio', icon: Music2 },
  { key: 'image', label: 'Images', icon: ImageIcon },
  { key: 'video', label: 'Videos', icon: Video },
  { key: 'text', label: 'Text', icon: FileText },
]

function localFileToTrack(entry: { name: string; path: string; size: number | null }): Track {
  const title = entry.name.replace(/\.[^.]+$/, '')
  const fileUrl = toFileUrl(entry.path)
  return {
    id: `local-${entry.path}`,
    path: entry.path,
    streamUrl: fileUrl,
    imageUrl: '',
    title,
    artist: '',
    album: '',
    albumArtist: '',
    year: null,
    trackNumber: null,
    duration: 0,
    genre: '',
    hasAlbumArt: false,
  }
}

function ApiCoverThumb({ path, size = 36 }: { path: string; size?: number }): JSX.Element {
  const activeChannel = useStore((s) => s.activeChannel)
  const [errored, setErrored] = useState(false)
  if (errored) {
    return (
      <div className="flex items-center justify-center bg-surface-overlay rounded" style={{ width: size, height: size }}>
        <Music2 size={size * 0.5} className="text-text-muted opacity-40" />
      </div>
    )
  }
  return (
    <img
      src={buildCoverArtUrl(path, true, activeChannel)}
      alt=""
      // The listing isn't windowed, so a big folder would otherwise request
      // every row's cover at once.
      loading="lazy"
      decoding="async"
      className="rounded object-cover"
      style={{ width: size, height: size }}
      onError={() => setErrored(true)}
    />
  )
}

function ApiImageThumb({ path, size = 36 }: { path: string; size?: number }): JSX.Element {
  const activeChannel = useStore((s) => s.activeChannel)
  const [errored, setErrored] = useState(false)
  if (errored) {
    return (
      <div className="flex items-center justify-center" style={{ width: size, height: size }}>
        <ImageIcon size={size * 0.5} className="text-text-muted opacity-40" />
      </div>
    )
  }
  return (
    <img
      // Image entries are served whole by /files/download/ - a browse folder of
      // cover art is hundreds of KB per row at full size, so thumbnails take the
      // degraded copy. The lightbox still opens the original.
      src={smallCoverUrl(buildStreamUrl(path, activeChannel))}
      alt=""
      loading="lazy"
      decoding="async"
      className="rounded object-cover"
      style={{ width: size, height: size }}
      onError={() => setErrored(true)}
    />
  )
}

export default function ApiFilesView({ embedded = false, onMine }: {
  embedded?: boolean
  /** Donors: adds "My files" to the source switch; the parent swaps the page. */
  onMine?: () => void
}): JSX.Element {
  const { playTrack, playNext, addToQueue, apiFilesPath, setApiFilesPath, apiFilesLastPath, setApiFilesLastPath, account, setActiveView, setPendingCompProposal, likedTrackIds, toggleLike, playlists, refreshPlaylists, setShowUserAuth, channels, activeChannel, setActiveChannel, loadChannels, openBulkFileEditor } = useStorePick('playTrack', 'playNext', 'addToQueue', 'apiFilesPath', 'setApiFilesPath', 'apiFilesLastPath', 'setApiFilesLastPath', 'account', 'setActiveView', 'setPendingCompProposal', 'likedTrackIds', 'toggleLike', 'playlists', 'refreshPlaylists', 'setShowUserAuth', 'channels', 'activeChannel', 'setActiveChannel', 'loadChannels', 'openBulkFileEditor')
  const isPrimary = isPrimaryChannelSlug(channels, activeChannel)
  const { trackChannel, channelsReady, resolveTrackChannel } = useTrackChannel()
  // Bails rather than guessing: writing an id built from an unknown channel is
  // what orphans a like. The affordances below are disabled until the list is
  // known, so the id written here always matches the one just rendered.
  const toggleApiFileLike = async (path: string): Promise<void> => {
    const ch = await resolveTrackChannel()
    if (ch === null) return
    toggleLike(apiFileTrackId(path, ch))
  }
  const canEdit = userApi.isChannelEditor(account, activeChannel, isPrimary)
  const canPropose = userApi.isChannelContributor(account, activeChannel, isPrimary)
  // Set lookup for the per-row liked check - .includes on the array made the
  // listing O(rows × likes).
  const likedSet = useMemo(() => new Set(likedTrackIds), [likedTrackIds])

  const [textFile, setTextFile] = useState<TextFileSource | null>(null)
  const [footagePath, setFootagePath] = useState<string | null>(null)
  const [copiedPath, setCopiedPath] = useState<string | null>(null)
  const [copiedKind, setCopiedKind] = useState<'link' | 'path'>('link')
  const [boostToast, setBoostToast] = useState(false)
  const [ctxMenu, setCtxMenu] = useState<{ entry: JWApiFileEntry; x: number; y: number } | null>(null)
  // Right-click on empty listing space, rather than a specific entry.
  const [bgCtxMenu, setBgCtxMenu] = useState<{ x: number; y: number } | null>(null)
  const [newFolderPrompt, setNewFolderPrompt] = useState<string | null>(null)

  // Data layer (browse/history/search/channel-switch) - shared with the
  // mobile build, see useApiFilesBrowse.
  const {
    currentPath, entries, loading, error, history, setHistory, navigate, prefetchFolder, goBack, goHome, onChannelChange,
    search, setSearch, debouncedSearch, setDebouncedSearch, searchResults, searchTotal, searchFuzzy, prefetchSearchIndex,
    searchLoading, isSearching, searchInFolder, setSearchInFolder,
  } = useApiFilesBrowse({
    activeChannel, setActiveChannel, channels, loadChannels,
    apiFilesPath, setApiFilesPath, apiFilesLastPath, setApiFilesLastPath, embedded,
  })
  const [jumpOpen, setJumpOpen] = useState(false)
  // Resting the mouse on a folder for a moment fetches its listing ahead of
  // the click (prefetchFolder skips it once the file index has it anyway).
  const folderHoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const folderHoverProps = (entry: JWApiFileEntry): React.HTMLAttributes<HTMLDivElement> => entry.type !== 'directory' ? {} : {
    onPointerEnter: (e) => {
      if (e.pointerType !== 'mouse') return
      if (folderHoverTimer.current) clearTimeout(folderHoverTimer.current)
      folderHoverTimer.current = setTimeout(() => prefetchFolder(entry.path), 120)
    },
    onPointerLeave: () => { if (folderHoverTimer.current) clearTimeout(folderHoverTimer.current) },
  }
  useEffect(() => () => { if (folderHoverTimer.current) clearTimeout(folderHoverTimer.current) }, [])
  // Ctrl+L opens the jump box, as it focuses the address bar in Explorer.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'l' || e.altKey || e.shiftKey) return
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
      e.preventDefault()
      setSearch(''); setDebouncedSearch('')
      setJumpOpen(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setSearch, setDebouncedSearch])
  useEffect(() => { if (isSearching) setJumpOpen(false) }, [isSearching])

  // Whether a right-clicked audio file actually has a matching song in the
  // Tracker - resolved lazily per path on menu-open (not for every row up
  // front) so "Find in Tracker" can be hidden for files with no match instead
  // of opening the info modal on nothing. undefined = not looked up yet,
  // null = looked up, no match.
  const { trackerMatches, resolveTrackerMatch } = useTrackerMatches()
  const { playlistDoneId, addToPlaylist, resetPlaylistDone } = useAddFileToPlaylist()
  const { lightboxItems, lightboxIndex, setLightboxIndex, openLightbox } = useFileLightbox({ entries, searchResults, isSearching, activeChannel })

  // Closing/reopening the menu clears the "added" tick so it never shows
  // against a different entry than the one it was populated for.
  useEffect(() => {
    resetPlaylistDone()
  }, [ctxMenu]) // eslint-disable-line react-hooks/exhaustive-deps

  // Multi-select state - see the useMultiSelect() call further down (needs
  // filteredEntries, which isn't defined yet here) for
  // selectMode/selectedPaths/enterSelectMode/toggleSelect/exitSelectMode.
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Persisted view settings
  const [viewMode, setViewModeState] = useState<ViewMode>(
    () => (localStorage.getItem(LS_VIEW_MODE) as ViewMode) || 'list'
  )
  const [sortBy, setSortByState] = useState<SortBy>(
    () => (localStorage.getItem(LS_SORT_BY) as SortBy) || 'name'
  )
  const [sortDir, setSortDirState] = useState<SortDir>(
    () => (localStorage.getItem(LS_SORT_DIR) as SortDir) || 'asc'
  )
  const [typeFilter, setTypeFilterState] = useState<MediaFilter>(
    () => (localStorage.getItem(LS_TYPE_FILTER) as MediaFilter) || 'all'
  )

  const setViewMode = (v: ViewMode): void => { setViewModeState(v); localStorage.setItem(LS_VIEW_MODE, v) }
  const setSortBy = (v: SortBy): void => { setSortByState(v); localStorage.setItem(LS_SORT_BY, v) }
  const setSortDir = (v: SortDir): void => { setSortDirState(v); localStorage.setItem(LS_SORT_DIR, v) }
  const setTypeFilter = (v: MediaFilter): void => { setTypeFilterState(v); localStorage.setItem(LS_TYPE_FILTER, v) }

  const toggleSort = (by: SortBy): void => {
    if (sortBy === by) {
      setSortDir(sortDir === 'asc' ? 'desc' : 'asc')
    } else {
      setSortBy(by)
      setSortDir('asc')
    }
  }

  const openSongInfo = async (entry: JWApiFileEntry): Promise<void> => {
    // The menu only offers this once the match is resolved; same lookup.
    const id = trackerMatches.get(entry.path) ?? (await findSongByFilename(entry.name))?.id
    // Global infoSongId (not local state) so the info panel survives
    // switching to another tab, which unmounts this view.
    if (id != null) useStore.getState().setInfoSongId(id)
  }

  const openContextMenu = (entry: JWApiFileEntry, x: number, y: number): void => {
    setCtxMenu({ entry, x, y })
    resolveTrackerMatch(entry)
  }

  // `marker` only drives the confirmation toast - any non-empty string will do.
  const copyTextToClipboard = (text: string, what: 'link' | 'path', marker = text): void => {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedPath(marker)
      setCopiedKind(what)
      setTimeout(() => setCopiedPath(null), 1800)
    })
  }

  const copyToClipboard = (entry: JWApiFileEntry, text: string, what: 'link' | 'path'): void =>
    copyTextToClipboard(text, what, entry.path)

  const copyLink = (entry: JWApiFileEntry): void => copyToClipboard(entry, fileEntryLinkUrl(entry, activeChannel), 'link')

  // The API-relative path ("Compilation/Folder/song.mp3") - what every
  // /files/* endpoint takes as its `path` param, unlike Copy link's full URL.
  const copyPath = (entry: JWApiFileEntry): void => copyToClipboard(entry, entry.path, 'path')

  // Tries the P2P CDN first (primary channel only - /cdn/resolve/ has no
  // channel param, so a non-primary path could collide with a different
  // file of the same name) and falls back to the direct stream URL.
  const handleDownload = (entry: JWApiFileEntry): void => {
    const streamUrl = buildStreamUrl(entry.path, activeChannel)
    if (!isPrimary) { void triggerDownload(streamUrl, entry.name).catch(reportSaveError); return }
    startCdnFileDownload(entry.path, entry.name, streamUrl).then((isDonor) => {
      if (!isDonor) return
      setBoostToast(true)
      setTimeout(() => setBoostToast(false), 1800)
    })
  }

  // Text viewer - API files come over HTTP from the same stream URL the
  // player uses, capped client-side to match the local reader's 2 MB limit.
  const openApiText = (entry: JWApiFileEntry): void => {
    setTextFile({
      name: entry.name,
      onDownload: () => handleDownload(entry),
      load: async () => {
        const file = await fetchFileText(entry.path, activeChannel, TEXT_VIEW_MAX)
        if (!file.ok) throw new Error(`Couldn't load this file (HTTP ${file.status})`)
        if (file.binary) throw new Error('This looks like a binary file')
        return { text: file.text, truncated: file.truncated }
      },
    })
  }

  // ── Selection helpers ──────────────────────────────────────────────────────
  // enterSelectMode/toggleSelect/exitSelectMode are defined further down,
  // right after the useMultiSelect() call (needs filteredEntries) - this
  // closure only runs later, on an actual long-press, so referencing them
  // here before that point is fine.

  const handleLongPressStart = (entry: JWApiFileEntry): void => {
    longPressTimer.current = setTimeout(() => enterSelectMode(entry), 500)
  }

  const handleLongPressEnd = (): void => {
    if (longPressTimer.current) { clearTimeout(longPressTimer.current); longPressTimer.current = null }
  }

  // ── Sorted entries ─────────────────────────────────────────────────────────

  const sortedEntries = useMemo(
    () => sortEntries(isSearching ? searchResults : entries, sortBy, sortDir),
    [isSearching, searchResults, entries, sortBy, sortDir]
  )

  // The queue follows the order on screen, not the server's alphabetical one.
  const { playing, handlePlay } = usePlayFileEntry(sortedEntries, playTrack)

  // Type filter - folders stay visible regardless of filter so navigation
  // still works; only files are matched against the selected media type.
  const filteredEntries = useMemo(
    () => typeFilter === 'all'
      ? sortedEntries
      : sortedEntries.filter((e) => e.type === 'directory' || getMediaType(e.name) === typeFilter),
    [sortedEntries, typeFilter]
  )

  // The user's own pending comp proposals, as ghost rows in the folder they'd
  // land in - same type filter as the real entries.
  const { ghosts, pendingFor } = usePendingCompGhosts({ enabled: canPropose, activeChannel, currentPath, entries, isSearching })
  const visibleGhosts = useMemo(
    () => typeFilter === 'all' ? ghosts : ghosts.filter((g) => g.type === 'directory' || getMediaType(g.name) === typeFilter),
    [ghosts, typeFilter]
  )

  // Multi-select - select mode, the selected-paths Map, Escape-to-exit, and
  // Ctrl/Cmd+A "select all" are handled by the shared hook. Value === key
  // (path) here since there's nothing extra to carry per entry - `.has()`/
  // `.size` behave the same as the old Set<string>; only spreads need
  // `.keys()` now instead of spreading the Map itself.
  const {
    selectMode, selected: selectedPaths, selectMany: selectManyPaths, toggle,
    exitSelectMode, selectAll: selectAllEntries, clear: clearSelection,
  } = useMultiSelect<string>({
    onExit: () => resetZip(),
    ctrlA: {
      getAll: () => new Map(filteredEntries.map(e => [e.path, e.path])),
    },
  })
  const enterSelectMode = (entry: JWApiFileEntry): void => {
    selectManyPaths(new Map([[entry.path, entry.path]]))
    setCtxMenu(null)
  }
  const toggleSelect = (path: string): void => toggle(path, path)
  // The selected audio files, for Edit tags.
  const selectedAudioFiles = (): { path: string; name: string }[] =>
    filteredEntries
      .filter((e) => selectedPaths.has(e.path) && e.type === 'file' && getMediaType(e.name) === 'audio')
      .map((e) => ({ path: e.path, name: e.name }))
  // Mouse press-and-hold - the desktop equivalent of the touch long-press
  // above, as a second way into select mode alongside Ctrl/Cmd+click.
  const mouseLongPress = useLongPress()

  const { zipStatus, zipProgress, resetZip, downloadZip, downloadFolder } = useApiFilesZip({
    activeChannel,
    useCdn: isPrimary,
    getSelectedEntries: () => filteredEntries.filter((e) => selectedPaths.has(e.path)),
  })

  // ── Drag-and-drop moves ────────────────────────────────────────────────────
  // Contributors can drag entries onto a folder to move them in, or onto a
  // file to bundle both into a new folder. Each drop files its move proposals
  // straight away - see lib/compFileChanges.
  type DragItem = { path: string; isDir: boolean }
  const [draggedItems, setDraggedItems] = useState<DragItem[]>([])
  // Path of the row currently under the cursor, or '..' for the parent row.
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const [bundlePrompt, setBundlePrompt] = useState<{ target: DragItem; items: DragItem[]; name: string } | null>(null)
  const [renamePrompt, setRenamePrompt] = useState<{ target: DragItem; name: string } | null>(null)

  /** Proposes `changes` and says how it went. Uploads report through the
   *  Transfers panel instead, so they need no toast of their own here. */
  const submitChanges = async (changes: CompFileChange[]): Promise<void> => {
    const inline = changes.filter(c => c.changeType !== 'upload').length
    const { proposed, failed, error } = await proposeFileChanges(changes)
    const inlineProposed = proposed - (changes.length - inline)
    if (failed > 0) showAppToast(inlineProposed === 0 ? (error ?? 'Could not propose this change') : `Proposed ${inlineProposed}, ${failed} failed: ${error}`)
    else if (inline > 0) showAppToast(`Proposed ${inline} change${inline === 1 ? '' : 's'} for review`, { tone: 'info' })
  }

  /** A folderPath that doesn't exist yet is fine: the new folder is just part
   *  of each move's destination path, so no separate create_folder proposal. */
  const proposeMovesInto = (folderPath: string, items: DragItem[]): void => {
    const changes = items
      .filter(d => parentFolder(d.path) !== folderPath)
      .map(d => ({
        changeType: (d.isDir ? 'move_folder' : 'move') as 'move_folder' | 'move',
        path: d.path,
        destination: folderPath ? `${folderPath}/${basename(d.path)}` : basename(d.path),
        channel: activeChannel,
      }))
    if (changes.length === 0) return
    void submitChanges(changes)
    // A drag out of select mode consumed the whole selection, so drop out of
    // it rather than keeping rows checked that are now proposed to move away.
    if (selectMode) exitSelectMode()
  }

  const dragSourceProps = (entry: JWApiFileEntry): {
    draggable: boolean
    onDragStart: (e: React.DragEvent) => void
    onDragEnd: () => void
  } => ({
    draggable: canPropose,
    onDragStart: e => {
      // A hold long enough to start a drag would otherwise also trip
      // hold-to-select, leaving the row selected once the drag ends.
      mouseLongPress.cancel()
      e.dataTransfer.effectAllowed = 'move'
      const byPath = new Map(filteredEntries.map(x => [x.path, x]))
      // Dragging one of the selected rows takes the whole selection with it;
      // dragging an unselected row moves just that one.
      const paths = selectedPaths.has(entry.path) ? [...selectedPaths.keys()] : [entry.path]
      setDraggedItems(paths.map(p => ({ path: p, isDir: (byPath.get(p) ?? entry).type === 'directory' })))
    },
    onDragEnd: () => { setDraggedItems([]); setDropTarget(null) },
  })

  /** Whether the current drag can land on `entry`: not onto itself, not a
   *  folder into its own subtree, and not into the folder it already sits in. */
  const dropAllowed = (entry: JWApiFileEntry): boolean => {
    if (draggedItems.length === 0) return false
    if (draggedItems.some(d => d.path === entry.path)) return false
    if (entry.type !== 'directory') return true
    if (draggedItems.some(d => d.isDir && entry.path.startsWith(`${d.path}/`))) return false
    return draggedItems.some(d => parentFolder(d.path) !== entry.path)
  }

  // ── Uploading local files ──────────────────────────────────────────────────
  // Files or whole folders dragged in from the OS, or picked from the context
  // menu, go to the background upload queue as one proposal per file. A
  // dropped folder keeps its nesting under the target folder.
  const [fileDragOver, setFileDragOver] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement | null>(null)
  // Folder the next picker selection uploads into.
  const uploadTargetRef = useRef('')

  const uploadLocalFiles = async (folder: string, files: LocalUpload[]): Promise<void> => {
    if (files.length === 0) return
    const channel = activeChannel
    const fileCount = (n: number): string => `${n.toLocaleString()} file${n === 1 ? '' : 's'}`
    // Files already at their path in the comp are left out, so dropping a whole
    // comp only sends what's new instead of re-uploading everything for the
    // server to refuse. A comp's own top folder dropped in is merged rather
    // than nested under its name (see planDroppedUploads).
    if (files.length >= 50) showAppToast(`Checking ${fileCount(files.length)} against the comp…`, { tone: 'info' })
    const { paths, existing, mergedFolder } = await planDroppedUploads(folder, files.map(f => f.relPath), channel)
    const fresh = files
      .map(({ file }, i) => ({ file, path: paths[i] }))
      .filter(({ path }) => !existing.has(path))
    const skipped = files.length - fresh.length
    const where = folder ? `"${basename(folder)}"` : 'the comp root'
    if (fresh.length === 0) {
      showAppToast(
        mergedFolder ? `"${mergedFolder}" matches ${where} - all ${fileCount(skipped)} are already in the comp`
          : skipped === 1 ? 'That file is already in the comp' : `All ${fileCount(skipped)} are already in the comp`,
        { tone: 'info' },
      )
      return
    }
    void submitChanges(fresh.map(({ file, path }) => ({ changeType: 'upload' as const, path, file, channel })))
    if (mergedFolder) showAppToast(`Merged "${mergedFolder}" into ${where} - skipped ${fileCount(skipped)} already in the comp`, { tone: 'info' })
    else if (skipped > 0) showAppToast(`Skipped ${fileCount(skipped)} already in the comp`, { tone: 'info' })
  }

  const openUploadPicker = (folder: string, kind: 'files' | 'folder'): void => {
    uploadTargetRef.current = folder
    const input = kind === 'folder' ? folderInputRef.current : fileInputRef.current
    if (!input) return
    input.value = ''
    input.click()
  }

  /** An OS file drag, as opposed to dragging rows around inside the listing. */
  const isExternalDrag = (e: React.DragEvent): boolean =>
    canPropose && draggedItems.length === 0 && isFileDrag(e.dataTransfer)

  const dropTargetProps = (entry: JWApiFileEntry): {
    onDragOver: (e: React.DragEvent) => void
    onDragLeave: () => void
    onDrop: (e: React.DragEvent) => void
  } => ({
    onDragOver: e => {
      if (isExternalDrag(e) && entry.type === 'directory') {
        e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'
        setFileDragOver(false)
        setDropTarget(entry.path)
        return
      }
      if (!dropAllowed(entry)) return
      e.preventDefault(); e.dataTransfer.dropEffect = 'move'
      setDropTarget(entry.path)
    },
    onDragLeave: () => setDropTarget(prev => (prev === entry.path ? null : prev)),
    onDrop: e => {
      if (isExternalDrag(e)) {
        // A file row isn't a target of its own - its dragover already fell
        // through to the listing, so let the drop do the same and upload into
        // the folder being browsed.
        if (entry.type !== 'directory') return
        e.preventDefault(); e.stopPropagation()
        setDropTarget(null); setFileDragOver(false)
        collectDroppedFiles(e.dataTransfer).then(files => uploadLocalFiles(entry.path, files)).catch(() => {})
        return
      }
      e.preventDefault(); e.stopPropagation()
      if (!dropAllowed(entry)) { setDraggedItems([]); setDropTarget(null); return }
      if (entry.type === 'directory') proposeMovesInto(entry.path, draggedItems)
      // Onto a file: both sides move into a folder that doesn't exist yet, so
      // ask for its name before anything is proposed.
      else setBundlePrompt({ target: { path: entry.path, isDir: false }, items: draggedItems, name: 'New Folder' })
      setDraggedItems([]); setDropTarget(null)
    },
  })

  /** The ".." row doubles as a drop target for moving entries up a level. */
  const parentDropProps = {
    onDragOver: (e: React.DragEvent): void => {
      if (draggedItems.length === 0) return
      const parent = parentFolder(currentPath)
      if (!draggedItems.some(d => parentFolder(d.path) !== parent)) return
      e.preventDefault(); e.dataTransfer.dropEffect = 'move'
      setDropTarget('..')
    },
    onDragLeave: (): void => setDropTarget(prev => (prev === '..' ? null : prev)),
    onDrop: (e: React.DragEvent): void => {
      e.preventDefault(); e.stopPropagation()
      proposeMovesInto(parentFolder(currentPath), draggedItems)
      setDraggedItems([]); setDropTarget(null)
    },
  }

  const confirmBundle = (): void => {
    if (!bundlePrompt) return
    const name = bundlePrompt.name.trim().replace(/[/\\]/g, '')
    if (!name) return
    const parent = parentFolder(bundlePrompt.target.path)
    const folderPath = parent ? `${parent}/${name}` : name
    proposeMovesInto(folderPath, [bundlePrompt.target, ...bundlePrompt.items.filter(d => d.path !== bundlePrompt.target.path)])
    setBundlePrompt(null)
  }

  const confirmNewFolder = (): void => {
    if (newFolderPrompt === null) return
    const name = newFolderPrompt.trim().replace(/[/\\]/g, '')
    if (!name) return
    const folderPath = currentPath ? `${currentPath}/${name}` : name
    void submitChanges([{ changeType: 'create_folder', path: folderPath, channel: activeChannel }])
    setNewFolderPrompt(null)
  }

  // A file rename is a move to the same folder; a folder has its own
  // rename_folder change, which the server holds to the same parent.
  const confirmRename = (): void => {
    if (!renamePrompt) return
    const name = renamePrompt.name.trim().replace(/[/\\]/g, '')
    const { target } = renamePrompt
    if (!name || name === basename(target.path)) { setRenamePrompt(null); return }
    const parent = parentFolder(target.path)
    void submitChanges([{
      changeType: target.isDir ? 'rename_folder' : 'move',
      path: target.path,
      destination: parent ? `${parent}/${name}` : name,
      channel: activeChannel,
    }])
    setRenamePrompt(null)
  }

  const crumbs = breadcrumbs(currentPath)
  const channelDescription = channels.find((c) => c.slug === activeChannel)?.description?.trim() || ''

  const SortIcon = ({ by }: { by: SortBy }): JSX.Element => {
    if (sortBy !== by) return <ArrowUpDown size={11} className="opacity-40" />
    return sortDir === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />
  }

  return (
    <>
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
        {/* Header */}
        <div className={`px-5 pb-3 shrink-0 ${embedded ? 'pt-0' : 'pt-5'}`}>
          <div className="flex items-center flex-wrap gap-x-4 gap-y-2 mb-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {!embedded && <>
                <HardDrive size={18} className="text-text-muted shrink-0" />
                <h1 className="text-text-primary text-xl font-bold shrink-0">API Files</h1>
              </>}
              {channelDescription && (
                <p className="text-text-muted text-sm truncate max-w-xl">{channelDescription}</p>
              )}
            </div>
            <div className="flex items-center gap-3 ml-auto">
              {onMine && (
                <GlassSegmented
                  ariaLabel="Source"
                  value="api"
                  onChange={(v) => { if (v === 'mine') onMine() }}
                  options={[
                    { value: 'api', label: 'API', icon: <Globe size={12} />, title: 'Browse API files' },
                    { value: 'mine', label: 'My files', icon: <Cloud size={12} />, title: 'Your own cloud storage' },
                  ]}
                />
              )}
              {channels.length > 0 && (
                <GlassSegmented
                  ariaLabel="File channel"
                  value={activeChannel}
                  onChange={onChannelChange}
                  options={channels.map(ch => ({ value: ch.slug, label: ch.name, title: ch.description || ch.name }))}
                />
              )}
              {/* Sort controls */}
              <div className="flex items-center gap-1 text-text-muted">
                {(['name', 'type', 'size'] as SortBy[]).map((by) => (
                  <button
                    key={by}
                    onClick={() => toggleSort(by)}
                    className={`flex items-center gap-0.5 text-xs px-2 py-1 rounded-md transition-colors capitalize ${
                      sortBy === by
                        ? 'bg-surface-raised text-text-primary'
                        : 'hover:text-text-secondary hover:bg-surface-overlay'
                    }`}
                    title={`Sort by ${by}`}
                  >
                    {by}
                    <SortIcon by={by} />
                  </button>
                ))}
              </div>
              <GlassSegmented
                ariaLabel="File type"
                value={typeFilter}
                onChange={setTypeFilter}
                options={MEDIA_FILTERS.map(({ key, label, icon: Icon }) => ({
                  value: key, icon: <Icon size={14} />, title: 'Show ' + label.toLowerCase(),
                }))}
              />
              <GlassSegmented
                ariaLabel="File layout"
                value={viewMode}
                onChange={setViewMode}
                options={[
                  { value: 'list', icon: <LayoutList size={15} />, title: 'List view' },
                  { value: 'grid', icon: <LayoutGrid size={15} />, title: 'Grid view' },
                ]}
              />
            </div>
          </div>

          {/* Search - recursive across the whole file tree (same /files/browse/
              `search` param the session-ZIP lookup uses), or with the folder
              toggle on, just the current folder and its subfolders. */}
          {(
            <div className="relative mb-2">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onFocus={prefetchSearchIndex}
                placeholder={searchInFolder && currentPath ? `Search in ${currentPath.slice(currentPath.lastIndexOf('/') + 1)}…` : 'Search files…'}
                className={`w-full glass-field rounded-full pl-8 ${currentPath ? (search ? 'pr-20' : 'pr-14') : (search ? 'pr-14' : 'pr-8')} py-1.5 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent/40`}
              />
              <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                {search && (
                  <button
                    onClick={() => { setSearch(''); setDebouncedSearch('') }}
                    className="text-text-muted hover:text-text-primary transition-colors"
                    title="Clear search"
                  >
                    <X size={14} />
                  </button>
                )}
                {currentPath && (
                  <button
                    onClick={() => setSearchInFolder(!searchInFolder)}
                    className={`transition-colors ${searchInFolder ? 'text-accent' : 'text-text-muted hover:text-text-primary'}`}
                    title={searchInFolder ? 'Searching this folder only - click to search all files' : 'Search this folder only'}
                    aria-pressed={searchInFolder}
                  >
                    <Folder size={14} />
                  </button>
                )}
                <SearchHelpButton
                  kind="files"
                  className={(open) => `flex transition-colors ${open ? 'text-accent' : 'text-text-muted hover:text-text-primary'}`}
                />
              </div>
            </div>
          )}

          {/* Nav bar */}
          {(
            isSearching ? (
              <div className="flex items-center gap-1.5 text-xs text-text-muted">
                {searchLoading
                  ? <><Loader2 size={12} className="animate-spin" /> Searching…</>
                  : <>
                      {searchTotal > searchResults.length
                        ? `First ${searchResults.length.toLocaleString()} of ${searchTotal.toLocaleString()} results`
                        : `${searchTotal} ${searchFuzzy ? (searchTotal === 1 ? 'close match' : 'close matches') : (searchTotal === 1 ? 'result' : 'results')}`}
                      {' '}for "{debouncedSearch.trim()}"{searchFuzzy && ' - nothing matched exactly'}
                    </>}
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <button onClick={goBack} disabled={history.length === 0 && !currentPath}
                  className="p-1.5 rounded-lg hover:bg-surface-overlay disabled:opacity-30 disabled:pointer-events-none transition-colors" title="Back">
                  <ArrowLeft size={15} className="text-text-muted" />
                </button>
                <button onClick={goHome} className="p-1.5 rounded-lg hover:bg-surface-overlay transition-colors" title="Root">
                  <Home size={15} className="text-text-muted" />
                </button>
                {jumpOpen ? (
                  <FolderJumpBox channel={activeChannel} current={currentPath} onJump={(p) => navigate(p)} onClose={() => setJumpOpen(false)} />
                ) : (
                <div
                  className="flex items-center gap-0.5 overflow-hidden ml-1 flex-1 min-w-0 self-stretch cursor-text"
                  // The empty space after the crumbs turns the bar into the
                  // jump box, like clicking an address bar.
                  onClick={(e) => { if (e.target === e.currentTarget) setJumpOpen(true) }}
                  title="Click to go to a folder (Ctrl+L)"
                >
                  <button
                    onClick={goHome}
                    className={`text-xs px-1.5 py-0.5 rounded transition-colors shrink-0 ${
                      crumbs.length === 0 ? 'text-text-primary font-medium' : 'text-text-muted hover:text-text-primary hover:bg-surface-overlay'
                    }`}
                  >Root</button>
                  {crumbs.map((crumb, i) => (
                    <div key={crumb.path} className="flex items-center gap-0.5 min-w-0 shrink-0">
                      <ChevronRight size={12} className="text-text-muted shrink-0" />
                      <button
                        onClick={() => navigate(crumb.path)}
                        className={`text-xs px-1.5 py-0.5 rounded transition-colors truncate max-w-[140px] ${
                          i === crumbs.length - 1 ? 'text-text-primary font-medium' : 'text-text-muted hover:text-text-primary hover:bg-surface-overlay'
                        }`}
                        title={crumb.path}
                      >{crumb.label}</button>
                    </div>
                  ))}
                </div>
                )}
                {!jumpOpen && (
                  <button onClick={() => setJumpOpen(true)} className="p-1.5 rounded-lg hover:bg-surface-overlay transition-colors shrink-0" title="Go to folder (Ctrl+L)">
                    <FolderSearch size={15} className="text-text-muted" />
                  </button>
                )}
              </div>
            )
          )}
        </div>

        {/* Content */}
        <div
          className={`flex-1 overflow-y-auto px-5 pb-4 pb-player transition-colors ${fileDragOver ? 'bg-accent/[0.04] ring-2 ring-inset ring-accent/40' : ''}`}
          // Dropping OS files/folders on empty space uploads into the folder
          // being browsed; folder rows handle drops onto themselves.
          onDragOver={e => {
            if (isSearching || !isExternalDrag(e)) return
            e.preventDefault(); e.dataTransfer.dropEffect = 'copy'
            setFileDragOver(true)
          }}
          onDragLeave={e => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFileDragOver(false)
          }}
          onDrop={e => {
            if (isSearching || !isExternalDrag(e)) return
            e.preventDefault()
            setFileDragOver(false)
            const folder = currentPath
            collectDroppedFiles(e.dataTransfer).then(files => uploadLocalFiles(folder, files)).catch(() => {})
          }}
          onContextMenu={e => {
            // Entry rows stop propagation on their own context menu, so this
            // only fires for a right-click on actual empty space.
            if (isSearching) return
            e.preventDefault()
            setBgCtxMenu({ x: e.clientX, y: e.clientY })
          }}
        >
          {(isSearching ? searchLoading : loading) ? (
            <div className="flex items-center justify-center h-40 gap-2 text-text-muted">
              <Loader2 size={18} className="animate-spin" /><span className="text-sm">{isSearching ? 'Searching…' : 'Loading…'}</span>
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center h-40 gap-2">
              <p className="text-text-muted text-sm">{error}</p>
              <button onClick={() => navigate(currentPath, false)} className="text-accent text-sm underline">Retry</button>
            </div>
          ) : sortedEntries.length === 0 && visibleGhosts.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 gap-2">
              <Music2 size={32} className="text-text-muted opacity-30" />
              <p className="text-text-muted text-sm">{isSearching ? `No files match "${debouncedSearch.trim()}"` : 'Nothing here'}</p>
            </div>
          ) : filteredEntries.length === 0 && visibleGhosts.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 gap-2">
              <Filter size={32} className="text-text-muted opacity-30" />
              <p className="text-text-muted text-sm">No {typeFilter} files here</p>
            </div>
          ) : viewMode === 'list' ? (
            /* ── List view ────────────────────────────────────────────────────── */
            <div className="space-y-0.5">
              {currentPath && !isSearching && (
                <button
                  onClick={goBack}
                  {...parentDropProps}
                  className={`flex items-center gap-3 w-full px-3 py-2 rounded-lg transition-colors text-left ${
                    dropTarget === '..' ? 'bg-accent/15 ring-2 ring-accent/50' : 'hover:bg-surface-overlay'
                  }`}
                >
                  <div className="w-9 h-9 flex items-center justify-center shrink-0">
                    {dropTarget === '..'
                      ? <CornerLeftUp size={18} className="text-accent" />
                      : <FolderOpen size={18} className="text-text-muted" />}
                  </div>
                  <span className={`text-sm ${dropTarget === '..' ? 'text-accent' : 'text-text-muted'}`}>
                    {dropTarget === '..' ? 'Move up a level' : '..'}
                  </span>
                </button>
              )}
              {filteredEntries.map((entry) => {
                const isDir = entry.type === 'directory'
                const mt = isDir ? 'folder' : getMediaType(entry.name)
                const ext = getFileExt(entry.name).slice(1).toUpperCase()
                const isMedia = mt === 'image' || mt === 'video'
                const isSelected = selectedPaths.has(entry.path)
                const isLiked = mt === 'audio' && likedSet.has(apiFileTrackId(entry.path, trackChannel))
                const isDropTarget = dropTarget === entry.path
                return (
                  <div key={entry.path}
                    {...dragSourceProps(entry)}
                    {...dropTargetProps(entry)}
                    {...folderHoverProps(entry)}
                    className={`group flex items-center gap-3 px-3 py-2 rounded-lg transition-colors cursor-default ${
                      isDropTarget ? 'bg-accent/15 ring-2 ring-accent/50'
                        : isSelected ? 'bg-accent/10 hover:bg-accent/15'
                        : 'hover:bg-surface-overlay'
                    }`}
                    onClick={(e) => {
                      if (mouseLongPress.consumeFired()) return
                      if (e.ctrlKey || e.metaKey) {
                        toggleSelect(entry.path)
                        return
                      }
                      if (selectMode) { toggleSelect(entry.path); return }
                      if (isDir) navigate(entry.path)
                      else if (isMedia) openLightbox(entry)
                      else if (mt === 'text') openApiText(entry)
                    }}
                    onDoubleClick={() => { if (!selectMode && mt === 'audio') handlePlay(entry) }}
                    onContextMenu={e => { e.preventDefault(); e.stopPropagation(); openContextMenu(entry, e.clientX, e.clientY) }}
                    {...mouseLongPress.bind(() => enterSelectMode(entry))}
                    onTouchStart={() => handleLongPressStart(entry)}
                    onTouchEnd={handleLongPressEnd}
                  >
                    {/* Checkbox (select mode) */}
                    {selectMode && (
                      <div className="shrink-0 w-5 flex items-center justify-center">
                        {isSelected
                          ? <CheckSquare2 size={16} className="text-accent" />
                          : <Square size={16} className="text-text-muted opacity-50" />}
                      </div>
                    )}
                    {/* Icon / thumbnail */}
                    <div className="relative shrink-0 w-9 h-9">
                      {isDir ? (
                        <div className="w-9 h-9 flex items-center justify-center">
                          <Folder size={20} className={`transition-colors ${isSelected ? 'text-accent' : 'text-text-secondary group-hover:text-accent'}`} />
                        </div>
                      ) : mt === 'audio' ? (
                        <button
                          className="relative w-9 h-9 rounded overflow-hidden"
                          onClick={(e) => { e.stopPropagation(); if (!selectMode) handlePlay(entry) }}
                          title="Play"
                        >
                          <ApiCoverThumb path={entry.path} size={36} />
                          {!selectMode && (
                            <div className="absolute inset-0 flex items-center justify-center bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity rounded">
                              {playing === entry.path ? <Loader2 size={14} className="text-white animate-spin" /> : <Play size={14} fill="white" className="text-white ml-0.5" />}
                            </div>
                          )}
                        </button>
                      ) : mt === 'image' ? (
                        <div className="w-9 h-9"><ApiImageThumb path={entry.path} size={36} /></div>
                      ) : mt === 'video' ? (
                        <div className="w-9 h-9 flex items-center justify-center"><Video size={18} className="text-text-muted" /></div>
                      ) : mt === 'text' ? (
                        <div className="w-9 h-9 flex items-center justify-center"><FileText size={18} className="text-text-muted" /></div>
                      ) : (
                        <div className="w-9 h-9 flex items-center justify-center"><Music2 size={18} className="text-text-muted opacity-40" /></div>
                      )}
                    </div>
                    <span className="flex-1 min-w-0">
                      <span className={`block text-sm truncate ${isDir ? 'text-text-primary font-medium cursor-pointer' : 'text-text-secondary'}`}>{entry.name}</span>
                      {isSearching && parentFolder(entry.path) && (
                        <span className="block text-text-muted text-[10px] truncate">{parentFolder(entry.path)}</span>
                      )}
                    </span>
                    {entry.submitted_by && (
                      <span className="shrink-0 max-w-[45%] truncate text-[11px] text-text-muted bg-surface-overlay px-2 py-0.5 rounded" title={`Submitted by ${entry.submitted_by}`}>
                        Submitted by <span className="text-text-secondary">{entry.submitted_by}</span>
                      </span>
                    )}
                    {pendingFor(entry.path) && <PendingMarker proposal={pendingFor(entry.path)!} />}
                    {isLiked && (
                      <button
                        className="shrink-0 p-1 text-accent disabled:opacity-40"
                        disabled={!channelsReady}
                        onClick={(e) => { e.stopPropagation(); toggleApiFileLike(entry.path) }}
                        title="Unlike"
                      >
                        <Heart size={13} fill="currentColor" />
                      </button>
                    )}
                    {!isDir && entry.size != null && (
                      <span className="hidden md:inline-block text-text-muted text-xs shrink-0 w-14 text-right">{(entry.size / 1_048_576).toFixed(1)} MB</span>
                    )}
                    {!isDir && <span className="hidden md:inline-block text-center text-[10px] uppercase tracking-wide text-text-muted bg-surface-overlay px-1.5 py-0.5 rounded shrink-0 w-12">{ext}</span>}
                    {/* Touch devices can't right-click (long-press enters
                        select mode instead), so the context menu needs a
                        visible trigger: always shown on mobile, hover-reveal
                        on desktop where right-click already works. */}
                    {!selectMode && (
                      <button
                        className="shrink-0 p-2 -my-1.5 text-text-muted md:opacity-0 md:group-hover:opacity-100 hover:text-text-primary active:text-accent transition-all"
                        onClick={(e) => { e.stopPropagation(); openContextMenu(entry, e.clientX, e.clientY) }}
                        title="More options"
                      >
                        <MoreHorizontal size={16} />
                      </button>
                    )}
                  </div>
                )
              })}
              {visibleGhosts.map((g) => <PendingGhostItem key={`ghost:${g.path}`} ghost={g} variant="row" />)}
            </div>
          ) : (
            /* ── Grid view ────────────────────────────────────────────────────── */
            <div className="grid gap-3 pt-1" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))' }}>
              {currentPath && !isSearching && (
                <button
                  onClick={goBack}
                  {...parentDropProps}
                  className={`flex flex-col items-center gap-2 p-3 rounded-xl transition-colors ${
                    dropTarget === '..' ? 'bg-accent/15 ring-2 ring-accent/50' : 'bg-surface-overlay hover:bg-surface-raised'
                  }`}
                >
                  <div className="w-full aspect-square flex items-center justify-center">
                    {dropTarget === '..'
                      ? <CornerLeftUp size={40} className="text-accent" />
                      : <FolderOpen size={40} className="text-text-muted" />}
                  </div>
                  <span className={`text-xs ${dropTarget === '..' ? 'text-accent' : 'text-text-muted'}`}>
                    {dropTarget === '..' ? 'Move up' : '..'}
                  </span>
                </button>
              )}
              {filteredEntries.map((entry) => {
                const isDir = entry.type === 'directory'
                const mt = isDir ? 'folder' : getMediaType(entry.name)
                const ext = getFileExt(entry.name).slice(1).toUpperCase()
                const isMedia = mt === 'image' || mt === 'video'
                const isSelected = selectedPaths.has(entry.path)
                const isLiked = mt === 'audio' && likedSet.has(apiFileTrackId(entry.path, trackChannel))
                const isDropTarget = dropTarget === entry.path
                return (
                  <div key={entry.path}
                    {...dragSourceProps(entry)}
                    {...dropTargetProps(entry)}
                    {...folderHoverProps(entry)}
                    className={`group flex flex-col rounded-xl overflow-hidden transition-colors cursor-default ${
                      isDropTarget ? 'bg-accent/15 ring-2 ring-accent/60'
                        : isSelected ? 'bg-accent/10 ring-2 ring-accent/40'
                        : 'bg-surface-overlay hover:bg-surface-raised'
                    }`}
                    onClick={(e) => {
                      if (mouseLongPress.consumeFired()) return
                      if (e.ctrlKey || e.metaKey) {
                        toggleSelect(entry.path)
                        return
                      }
                      if (selectMode) { toggleSelect(entry.path); return }
                      if (isDir) navigate(entry.path)
                      else if (isMedia) openLightbox(entry)
                      else if (mt === 'audio') handlePlay(entry)
                      else if (mt === 'text') openApiText(entry)
                    }}
                    onContextMenu={e => { e.preventDefault(); e.stopPropagation(); openContextMenu(entry, e.clientX, e.clientY) }}
                    {...mouseLongPress.bind(() => enterSelectMode(entry))}
                    onTouchStart={() => handleLongPressStart(entry)}
                    onTouchEnd={handleLongPressEnd}
                  >
                    {/* Thumb */}
                    <div className="relative w-full aspect-square bg-surface-raised flex items-center justify-center overflow-hidden">
                      {isDir ? (
                        <Folder size={40} className={`transition-colors ${isSelected ? 'text-accent' : 'text-text-secondary group-hover:text-accent'}`} />
                      ) : mt === 'audio' ? (
                        <>
                          <ProgressiveCover lazy src={buildCoverArtUrl(entry.path, false, activeChannel)} className="w-full h-full object-cover"
                            onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }} />
                          {!selectMode && (
                            <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                              {playing === entry.path
                                ? <Loader2 size={24} className="text-white animate-spin" />
                                : <Play size={24} fill="white" className="text-white ml-0.5" />}
                            </div>
                          )}
                        </>
                      ) : mt === 'image' ? (
                        <>
                          <ProgressiveCover lazy src={buildStreamUrl(entry.path, activeChannel)} alt={entry.name} className="w-full h-full object-cover"
                            onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }} />
                          {!selectMode && (
                            <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                              <div className="w-9 h-9 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center">
                                <ImageIcon size={16} className="text-white" />
                              </div>
                            </div>
                          )}
                        </>
                      ) : mt === 'video' ? (
                        <>
                          <Video size={36} className="text-text-muted" />
                          {!selectMode && (
                            <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                              <div className="w-9 h-9 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center">
                                <Play size={16} fill="white" className="text-white ml-0.5" />
                              </div>
                            </div>
                          )}
                        </>
                      ) : mt === 'text' ? (
                        <>
                          <FileText size={36} className="text-text-muted" />
                          {!selectMode && (
                            <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                              <div className="w-9 h-9 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center">
                                <FileText size={16} className="text-white" />
                              </div>
                            </div>
                          )}
                        </>
                      ) : (
                        <span className="text-xs uppercase text-text-muted">{ext}</span>
                      )}
                      {/* Checkbox overlay (select mode) */}
                      {selectMode && (
                        <div className="absolute top-1.5 left-1.5 z-10">
                          {isSelected
                            ? <CheckSquare2 size={18} className="text-accent drop-shadow" />
                            : <Square size={18} className="text-white/70 drop-shadow" />}
                        </div>
                      )}
                      {/* Liked indicator */}
                      {isLiked && (
                        <button
                          className="absolute top-1.5 right-1.5 z-10 w-6 h-6 rounded-full bg-black/60 flex items-center justify-center disabled:opacity-40"
                          disabled={!channelsReady}
                          onClick={(e) => { e.stopPropagation(); toggleApiFileLike(entry.path) }}
                          title="Unlike"
                        >
                          <Heart size={12} fill="currentColor" className="text-accent" />
                        </button>
                      )}
                    </div>
                    {/* Label */}
                    <div className="px-2 py-2 flex items-center gap-1">
                      <div className="flex-1 min-w-0">
                        <p className="text-text-primary text-xs font-medium truncate">{entry.name}</p>
                        {!isDir && <p className="text-text-muted text-[10px] uppercase tracking-wide mt-0.5">{ext}</p>}
                        {entry.submitted_by && <p className="text-text-muted text-[10px] truncate mt-0.5" title={`Submitted by ${entry.submitted_by}`}>Submitted by {entry.submitted_by}</p>}
                      </div>
                      {pendingFor(entry.path) && <PendingMarker proposal={pendingFor(entry.path)!} />}
                      {/* Same visible context-menu trigger as the list rows -
                          right-click/long-press aren't discoverable on touch. */}
                      {!selectMode && (
                        <button
                          className="shrink-0 p-1.5 -m-1 text-text-muted md:opacity-0 md:group-hover:opacity-100 hover:text-text-primary active:text-accent transition-all"
                          onClick={(e) => { e.stopPropagation(); openContextMenu(entry, e.clientX, e.clientY) }}
                          title="More options"
                        >
                          <MoreHorizontal size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
              {visibleGhosts.map((g) => <PendingGhostItem key={`ghost:${g.path}`} ghost={g} variant="tile" />)}
            </div>
          )}
        </div>

        {/* Selection action bar */}
        {selectMode && (
          <div className="shrink-0 files-selection-bar glass-thick glass-specular relative rounded-full mx-4 mb-2 px-4 py-2.5 flex items-center gap-2">
            <span className="text-sm text-text-primary font-medium flex-1">
              {selectedPaths.size} {selectedPaths.size === 1 ? 'item' : 'items'} selected
            </span>
            <button
              onClick={selectAllEntries}
              className="text-xs text-text-muted hover:text-text-primary px-2 py-1 rounded transition-colors"
            >
              Select all
            </button>
            <button
              onClick={clearSelection}
              className="text-xs text-text-muted hover:text-text-primary px-2 py-1 rounded transition-colors"
            >
              Clear
            </button>
            {/* Tag edits go up as one batch of retag proposals; only audio
                files carry tags, so folders and the rest are left out. */}
            {canPropose && (
              <button
                onClick={() => openBulkFileEditor(selectedAudioFiles(), activeChannel)}
                disabled={selectedAudioFiles().length === 0}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border)] text-text-secondary hover:text-text-primary hover:border-accent/40 disabled:opacity-50 transition-colors"
              >
                <Tags size={13} /> Edit tags
              </button>
            )}
            {/* Deletion only: a replace swaps one file's body for another,
                which has no meaning across a selection. Directories are
                dropped - proposals target files. */}
            {canPropose && (
              <button
                onClick={() => {
                  const paths = filteredEntries
                    .filter(e => e.type !== 'directory' && selectedPaths.has(e.path))
                    .map(e => e.path)
                  if (paths.length === 0) return
                  setPendingCompProposal({ paths, changeType: 'delete' })
                  exitSelectMode()
                  setActiveView('contributor')
                }}
                disabled={selectedPaths.size === 0}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border)] text-text-secondary hover:text-text-primary hover:border-accent/40 disabled:opacity-50 transition-colors"
              >
                <Trash2 size={13} /> Propose deletion
              </button>
            )}
            <button
              onClick={downloadZip}
              disabled={selectedPaths.size === 0 || zipStatus === 'starting' || zipStatus === 'zipping'}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-accent text-white rounded-lg text-xs font-medium disabled:opacity-50 transition-opacity hover:opacity-90"
            >
              {zipStatus === 'starting' || zipStatus === 'zipping' ? (
                <><Loader2 size={13} className="animate-spin" /> {zipStatus === 'starting' ? 'Starting…' : zipProgress ? `Zipping ${zipProgress.done}/${zipProgress.total}…` : 'Downloading…'}</>
              ) : zipStatus === 'done' ? (
                <><Check size={13} /> Done</>
              ) : zipStatus === 'error' ? (
                <><X size={13} /> Error</>
              ) : (
                <><PackageOpen size={13} /> Download</>
              )}
            </button>
            <button
              onClick={exitSelectMode}
              className="p-1.5 rounded-lg hover:bg-surface-overlay transition-colors"
              title="Exit selection"
            >
              <X size={15} className="text-text-muted" />
            </button>
          </div>
        )}
      </div>

      {copiedPath && (
        <div className="fixed above-player left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 bg-surface border border-[var(--border)] rounded-lg shadow-2xl px-3.5 py-2.5 text-xs text-text-primary">
          <Check size={13} className="text-accent" /> {copiedKind === 'path' ? 'Path copied' : 'Link copied'}
        </div>
      )}

      {boostToast && (
        <div className="fixed above-player left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 bg-surface border border-[var(--border)] rounded-lg shadow-2xl px-3.5 py-2.5 text-xs text-text-primary">
          <Heart size={13} className="text-pink-400" fill="currentColor" /> Priority routing active
        </div>
      )}

      {/* Folder-download progress toast - the selection bar above already
          shows download status while selectMode is active, so this only
          covers the single-folder "Download folder" context-menu action. */}
      {!selectMode && zipStatus !== 'idle' && (
        <div className="fixed above-player right-5 z-50 flex items-center gap-2 bg-surface border border-[var(--border)] rounded-lg shadow-2xl px-3.5 py-2.5 text-xs text-text-primary">
          {zipStatus === 'starting' || zipStatus === 'zipping' ? (
            <><Loader2 size={13} className="animate-spin text-accent" /> {zipStatus === 'starting' ? 'Starting…' : zipProgress ? `Zipping folder ${zipProgress.done}/${zipProgress.total}…` : 'Downloading folder…'}</>
          ) : zipStatus === 'done' ? (
            <><Check size={13} className="text-accent" /> Downloaded</>
          ) : (
            <><X size={13} className="text-red-400" /> Download failed</>
          )}
        </div>
      )}

      {/* Single-file CDN download progress, above the folder toast when both show. */}
      <CdnDownloadToast raised={!selectMode && zipStatus !== 'idle'} />

      {/* Name prompt for the drop-a-file-onto-a-file gesture: both files move
          into a folder that doesn't exist yet, and its name is the one thing
          the drag itself can't say. */}
      {bundlePrompt && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onClick={() => setBundlePrompt(null)}>
          <div className="relative modal-glass w-full max-w-sm rounded-2xl border border-[var(--border)] bg-surface p-4 shadow-2xl" onClick={e => e.stopPropagation()}>
            <h3 className="text-text-primary text-sm font-semibold mb-1">New folder</h3>
            <p className="text-text-muted text-xs mb-3">
              Queues a new folder holding {bundlePrompt.items.filter(d => d.path !== bundlePrompt.target.path).length + 1} items, in {parentFolder(bundlePrompt.target.path) || 'the root folder'}.
            </p>
            <input
              autoFocus
              value={bundlePrompt.name}
              onChange={e => setBundlePrompt(prev => prev && { ...prev, name: e.target.value })}
              onKeyDown={e => {
                if (e.key === 'Enter') confirmBundle()
                if (e.key === 'Escape') setBundlePrompt(null)
              }}
              onFocus={e => e.target.select()}
              className="w-full bg-surface-overlay border border-[var(--border)] rounded-lg px-3 py-2 text-sm text-text-primary focus:outline-none focus:border-accent/50"
            />
            <div className="flex justify-end gap-2 mt-3">
              <button onClick={() => setBundlePrompt(null)} className="px-3 py-1.5 rounded-lg text-xs text-text-muted hover:text-text-primary transition-colors">Cancel</button>
              <button
                onClick={confirmBundle}
                disabled={!bundlePrompt.name.trim()}
                className="px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-medium disabled:opacity-50 hover:opacity-90 transition-opacity"
              >Queue folder</button>
            </div>
          </div>
        </div>
      )}

      {renamePrompt && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onClick={() => setRenamePrompt(null)}>
          <div className="relative modal-glass w-full max-w-sm rounded-2xl border border-[var(--border)] bg-surface p-4 shadow-2xl" onClick={e => e.stopPropagation()}>
            <h3 className="text-text-primary text-sm font-semibold mb-1">Rename {renamePrompt.target.isDir ? 'folder' : 'file'}</h3>
            <p className="text-text-muted text-xs mb-3">
              Proposes a new name for {basename(renamePrompt.target.path)}. It stays in {parentFolder(renamePrompt.target.path) || 'the root folder'}.
            </p>
            <input
              autoFocus
              value={renamePrompt.name}
              onChange={e => setRenamePrompt(prev => prev && { ...prev, name: e.target.value })}
              onKeyDown={e => {
                if (e.key === 'Enter') confirmRename()
                if (e.key === 'Escape') setRenamePrompt(null)
              }}
              onFocus={e => {
                // Select the name without its extension, as Explorer does.
                const dot = renamePrompt.target.isDir ? -1 : e.target.value.lastIndexOf('.')
                e.target.setSelectionRange(0, dot > 0 ? dot : e.target.value.length)
              }}
              className="w-full bg-surface-overlay border border-[var(--border)] rounded-lg px-3 py-2 text-sm text-text-primary focus:outline-none focus:border-accent/50"
            />
            <div className="flex justify-end gap-2 mt-3">
              <button onClick={() => setRenamePrompt(null)} className="px-3 py-1.5 rounded-lg text-xs text-text-muted hover:text-text-primary transition-colors">Cancel</button>
              <button
                onClick={confirmRename}
                disabled={!renamePrompt.name.trim() || renamePrompt.name.trim() === basename(renamePrompt.target.path)}
                className="px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-medium disabled:opacity-50 hover:opacity-90 transition-opacity"
              >Propose rename</button>
            </div>
          </div>
        </div>
      )}

      {/* Hidden pickers behind the context menu's upload items. */}
      <input ref={fileInputRef} type="file" multiple className="hidden"
        onChange={e => void uploadLocalFiles(uploadTargetRef.current, filesFromInput(e.target.files))} />
      <input
        ref={el => { folderInputRef.current = el; el?.setAttribute('webkitdirectory', '') }}
        type="file" multiple className="hidden"
        onChange={e => void uploadLocalFiles(uploadTargetRef.current, filesFromInput(e.target.files))}
      />

      {textFile && <TextFileViewer source={textFile} onClose={() => setTextFile(null)} />}
      {footagePath && (
        <WrldFootageEditor
          path={footagePath}
          mode={account?.is_administrator ? 'admin' : 'propose'}
          onClose={() => setFootagePath(null)}
        />
      )}

      {lightboxIndex >= 0 && lightboxItems.length > 0 && (
        <MediaLightbox
          items={lightboxItems}
          index={lightboxIndex}
          onClose={() => setLightboxIndex(-1)}
          onNav={setLightboxIndex}
        />
      )}

      {ctxMenu && (() => {
        const entry = ctxMenu.entry
        const matched = trackerMatches.get(entry.path) != null
        const liked = likedTrackIds.includes(apiFileTrackId(entry.path, trackChannel))
        const isDir = entry.type === 'directory'
        const isAudio = getMediaType(entry.name) === 'audio'
        return (
          <ContextMenu
            x={ctxMenu.x}
            y={ctxMenu.y}
            onClose={() => setCtxMenu(null)}
            className="min-w-[180px]"
            items={[
              isAudio && { icon: Play, label: 'Play', onSelect: () => handlePlay(entry) },
              isAudio && {
                icon: ListEnd,
                label: 'Play next',
                onSelect: async () => { playNext(fileToTrack(entry, (await resolveTrackChannel()) ?? activeChannel)) },
              },
              isAudio && {
                icon: ListPlus,
                label: 'Add to queue',
                onSelect: async () => { addToQueue(fileToTrack(entry, (await resolveTrackChannel()) ?? activeChannel)) },
              },
              isAudio && {
                icon: Plus,
                label: 'Add to playlist',
                childrenEmpty: account ? 'No playlists yet.' : 'Log in to save to playlists.',
                children: account ? playlists.map((p) => ({
                  label: p.name,
                  icon: ListMusic,
                  checked: playlistDoneId === p.id,
                  keepOpen: true,
                  onSelect: () => {
                    const songId = trackerMatches.get(entry.path)
                    addToPlaylist(p.id, songId != null ? { songId } : { path: entry.path, channel: activeChannel || undefined })
                  },
                })) : [],
                childrenFooter: !account ? (
                  <button
                    onClick={() => { setShowUserAuth(true); setCtxMenu(null) }}
                    className="w-full py-1.5 rounded-lg bg-accent/15 text-accent text-xs font-semibold"
                  >Log in</button>
                ) : undefined,
              },
              isAudio && {
                icon: liked ? HeartFilled : Heart,
                label: liked ? 'Unlike' : 'Like',
                active: liked,
                disabled: !channelsReady,
                onSelect: () => toggleApiFileLike(entry.path),
              },
              isAudio && matched && { icon: Info, label: 'Find in Discography', onSelect: () => openSongInfo(entry) },
              isAudio && canEdit && {
                icon: Pencil,
                label: 'Edit',
                onSelect: async () => {
                  const title = entry.name.replace(/\.[^.]+$/, '')
                  try {
                    const data = await apiFetch<JWApiPaginatedResponse>('/songs/', { search: title, page_size: 1 })
                    const id = data.results[0]?.id
                    if (id) useStore.getState().openSongEditor(id)
                  } catch {}
                },
              },
              isAudio && {
                icon: Sparkles,
                label: 'Synced lyrics',
                onSelect: async () => {
                  const channel = (await resolveTrackChannel()) ?? activeChannel
                  useStore.getState().openLyricsGen({ track: fileToTrack(entry, channel), songId: trackerMatches.get(entry.path) ?? null, tab: account?.is_donor ? 'create' : 'sync' })
                },
              },
              isAudio && 'divider',
              getMediaType(entry.name) === 'text' && { icon: FileText, label: 'View', onSelect: () => openApiText(entry) },
              // Footage WRLD shows while a song has no video: administrators edit it here or in the admin tab;
              // anyone else who can propose suggests clips for a trusted account to review.
              isPrimary && (account?.is_administrator || userApi.canPropose(account)) && getMediaType(entry.name) === 'video' && {
                icon: Video,
                label: account?.is_administrator ? 'WRLD footage…' : 'Suggest WRLD footage…',
                onSelect: () => setFootagePath(entry.path),
              },
              { icon: CheckSquare2, label: 'Select', onSelect: () => enterSelectMode(entry) },
              { icon: Link, label: 'Copy link', onSelect: () => copyLink(entry) },
              { icon: Clipboard, label: 'Copy path', onSelect: () => copyPath(entry) },
              // Contributor actions - proposals target a file, so directories
              // are excluded. Both land on the contributor page prefilled.
              canPropose && !isDir && 'divider',
              // On a selected row this edits the whole selection's audio.
              canPropose && isAudio && {
                icon: Tags,
                label: selectedPaths.has(entry.path) && selectedPaths.size > 1 ? 'Edit tags of selection…' : 'Edit tags…',
                onSelect: () => {
                  const files = selectedPaths.has(entry.path) ? selectedAudioFiles() : [{ path: entry.path, name: entry.name }]
                  openBulkFileEditor(files, activeChannel)
                },
              },
              canPropose && !isDir && {
                icon: TextCursorInput,
                label: 'Propose rename',
                onSelect: () => setRenamePrompt({ target: { path: entry.path, isDir: false }, name: entry.name }),
              },
              canPropose && !isDir && {
                icon: Replace,
                label: 'Propose replacement',
                onSelect: () => {
                  setPendingCompProposal({ paths: [entry.path], changeType: 'replace' })
                  setActiveView('contributor')
                },
              },
              canPropose && !isDir && {
                icon: Trash2,
                label: 'Propose deletion',
                onSelect: () => {
                  setPendingCompProposal({ paths: [entry.path], changeType: 'delete' })
                  setActiveView('contributor')
                },
              },
              canPropose && isDir && 'divider',
              canPropose && isDir && { icon: Upload, label: 'Upload files here', onSelect: () => openUploadPicker(entry.path, 'files') },
              canPropose && isDir && { icon: FolderInput, label: 'Upload folder here', onSelect: () => openUploadPicker(entry.path, 'folder') },
              canPropose && isDir && { icon: TextCursorInput, label: 'Propose rename', onSelect: () => setRenamePrompt({ target: { path: entry.path, isDir: true }, name: entry.name }) },
              'divider',
              isDir
                ? { icon: PackageOpen, label: 'Download folder', disabled: zipStatus === 'starting' || zipStatus === 'zipping', onSelect: () => downloadFolder(entry) }
                : { icon: Download, label: 'Download', onSelect: () => handleDownload(entry) },
            ]}
          />
        )
      })()}

      {bgCtxMenu && (
        <ContextMenu
          x={bgCtxMenu.x}
          y={bgCtxMenu.y}
          onClose={() => setBgCtxMenu(null)}
          className="min-w-[180px]"
          items={[
            { icon: RefreshCw, label: 'Refresh', onSelect: () => navigate(currentPath, false) },
            canPropose && 'divider',
            canPropose && {
              icon: FilePlus,
              label: 'New',
              children: [
                { icon: FolderPlus, label: 'Folder', onSelect: () => setNewFolderPrompt('') },
                'divider' as const,
                { icon: Upload, label: 'Upload files', onSelect: () => openUploadPicker(currentPath, 'files') },
                { icon: FolderInput, label: 'Upload folder', onSelect: () => openUploadPicker(currentPath, 'folder') },
                // The Contributor page is still where an upload gets notes or a
                // rename before it's proposed.
                {
                  icon: FileText,
                  label: 'Upload with notes…',
                  onSelect: () => {
                    setPendingCompProposal({ paths: [currentPath], changeType: 'upload' })
                    setActiveView('contributor')
                  },
                },
              ],
            },
          ]}
        />
      )}

      {newFolderPrompt !== null && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onClick={() => setNewFolderPrompt(null)}>
          <div className="relative modal-glass w-full max-w-sm rounded-2xl border border-[var(--border)] bg-surface p-4 shadow-2xl" onClick={e => e.stopPropagation()}>
            <h3 className="text-text-primary text-sm font-semibold mb-1">New folder</h3>
            <p className="text-text-muted text-xs mb-3">
              Queues a new folder in {currentPath || 'the root folder'}.
            </p>
            <input
              autoFocus
              value={newFolderPrompt}
              onChange={e => setNewFolderPrompt(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') confirmNewFolder()
                if (e.key === 'Escape') setNewFolderPrompt(null)
              }}
              className="w-full bg-surface-overlay border border-[var(--border)] rounded-lg px-3 py-2 text-sm text-text-primary focus:outline-none focus:border-accent/50"
            />
            <div className="flex justify-end gap-2 mt-3">
              <button onClick={() => setNewFolderPrompt(null)} className="px-3 py-1.5 rounded-lg text-xs text-text-muted hover:text-text-primary transition-colors">Cancel</button>
              <button
                onClick={confirmNewFolder}
                disabled={!newFolderPrompt.trim()}
                className="px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-medium disabled:opacity-50 hover:opacity-90 transition-opacity"
              >Queue folder</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
