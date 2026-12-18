import { MotionOverlay } from './MotionOverlay'
import { PopLayer } from './PopLayer'
import { useContentMotion } from '../hooks/useContentMotion'
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  Folder, Music2, ChevronRight, ArrowLeft, Home, Play, Loader2,
  FolderOpen, HardDrive, LayoutList, LayoutGrid, ImageIcon, Video,
  Download, ArrowUpDown, ArrowUp, ArrowDown, Link, Check, Info, ListEnd, ListPlus, Heart,
  X, Pencil, PackageOpen, CheckSquare2, Square, MonitorSmartphone, Globe, Search,
  Filter, MoreHorizontal, Clipboard, Plus, ListMusic, Replace, Trash2, Tags,
  FolderPlus, FilePlus, ExternalLink, FileText, RefreshCw, Upload,
  FolderInput, CornerLeftUp, Sparkles, FolderSearch, Cloud, TextCursorInput,
} from 'lucide-react'
import { FolderJumpBox } from './FolderJumpBox'
import { LocalPathBox } from './LocalPathBox'
import { SearchHelpButton } from './SearchHelpPopover'
import { useStore, useStorePick } from '../store/useStore'
import {
  breadcrumbs, localCrumbs, localParent, parentFolder, fileToTrack, sortEntries, folderLinkUrl, fileEntryLinkUrl, findSongByFilename, triggerDownload,
  type ViewMode, type SortBy, type SortDir,
} from '../lib/apiFilesShared'
import { useApiFilesBrowse } from '../hooks/useApiFilesBrowse'
import { useTrackerMatches } from '../hooks/useTrackerMatches'
import { useAddFileToPlaylist } from '../hooks/useAddFileToPlaylist'
import { usePlayFileEntry } from '../hooks/usePlayFileEntry'
import { useFileLightbox } from '../hooks/useFileLightbox'
import { useTrackChannel } from '../hooks/useTrackChannel'
import { collectDroppedFiles, filesFromInput, isFileDrag, type LocalUpload } from '../lib/droppedFiles'
import * as userApi from '../lib/userApi'
import { isPrimaryChannelSlug } from '../hooks/useChannelRoles'
import {
  apiFetch,
  searchFiles,
  apiPeek,
  buildStreamUrl,
  fetchFileText,
  buildCoverArtUrl,
  smallCoverUrl,
  apiFileTrackId,
  apiFilePathToTrack,
  parseBrowseEntries as parseEntries,
  JWApiFileEntry,
  JWApiBrowseResponse,
  JWApiSong,
  JWApiPaginatedResponse,
  JWAPI_BASE,
} from '../lib/juicewrldApi'
import { getFileExt, getMediaType, toFileUrl } from '../lib/fileTypes'
import { basename, planDroppedUploads, proposeFileChanges, type CompFileChange } from '../lib/compFileChanges'
import { startCdnFileDownload } from '../hooks/useCdnFileDownload'
import { CdnDownloadToast } from './CdnDownloadToast'
import { useMultiSelect } from '../hooks/useMultiSelect'
import ContextMenu from './ContextMenu'
import { Track } from '../types'
import { ProgressiveCover } from './ProgressiveCover'
import MediaLightbox, { LightboxItem } from './MediaLightbox'
import TextFileViewer, { TextFileSource } from './TextFileViewer'

import { useApiFilesZip } from '../hooks/useApiFilesZip'
import { usePendingCompGhosts } from '../hooks/usePendingCompGhosts'
import { PendingGhostItem, PendingMarker } from './PendingCompGhost'
import { showAppToast } from '../lib/appToast'
import { lazyOverlay } from '../lib/lazyView'
import { GlassSegmented } from './GlassSegmented'
import { GLASS_SEARCH, GLASS_SEARCH_WRAP } from './glassControls'

// lucide's `fill` is a prop, not a class, so the filled heart needs to be a
// component of its own to fit a menu item's `icon` slot.
// Cuts WRLD footage out of a video (administrators), or suggests clips for review (anyone who can propose).
const WrldFootageEditor = lazyOverlay(() => import('./WrldFootageEditor'))

const HeartFilled = (p: React.ComponentProps<typeof Heart>): JSX.Element => <Heart {...p} fill="currentColor" />

type MediaFilter = 'all' | 'audio' | 'image' | 'video' | 'text'

interface LocalEntry { name: string; path: string; type: 'file' | 'directory'; size: number | null }

/** Inline name prompt — renaming an existing entry, or naming a new one. */
type NameEditor =
  | { mode: 'rename'; entry: { name: string; path: string } }
  | { mode: 'create'; kind: 'file' | 'directory' }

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

function localFileToTrack(entry: { name: string; path: string }): Track {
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

// Image entries are served whole by /files/download/ — a browse folder of
// cover art is hundreds of KB per row at full size, so API thumbnails take the
// degraded copy (smallCoverUrl). The lightbox still opens the original.
function ImageThumb({ src, size = 36 }: { src: string | undefined; size?: number }): JSX.Element {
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
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      className="rounded object-cover"
      style={{ width: size, height: size }}
      onError={() => setErrored(true)}
    />
  )
}

// A local audio file's embedded cover, read through main (which caches it)
// once the entry scrolls near view: the listing isn't windowed, and a big
// folder would otherwise parse every file's tags at once. `fill` covers a grid
// tile; otherwise it's a list row's square.
function LocalCoverThumb({ path, size = 36, fill = false }: { path: string; size?: number; fill?: boolean }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [art, setArt] = useState<string | null>(null)
  useEffect(() => {
    const node = ref.current
    const el = (window as any).electron
    if (!node || !el?.readAlbumArt) return
    let cancelled = false
    const io = new IntersectionObserver((seen) => {
      if (!seen.some((s) => s.isIntersecting)) return
      io.disconnect()
      el.readAlbumArt(path, fill ? 256 : 96)
        .then((a: string | null) => { if (!cancelled) setArt(a) })
        .catch(() => {})
    }, { rootMargin: '200px' })
    io.observe(node)
    return () => { cancelled = true; io.disconnect() }
  }, [path, fill])
  return (
    <div
      ref={ref}
      className={fill ? 'absolute inset-0 flex items-center justify-center' : 'flex items-center justify-center bg-surface-overlay rounded overflow-hidden'}
      style={fill ? undefined : { width: size, height: size }}
    >
      {art
        ? <img src={art} alt="" className="w-full h-full object-cover" />
        : <Music2 size={fill ? 36 : size * 0.5} className={`text-text-muted ${fill ? 'opacity-30' : 'opacity-40'}`} />}
    </div>
  )
}

export default function ApiFilesBrowser({ embedded = false, startLocal = false, onMine }: {
  embedded?: boolean
  /** Open on this computer's files (coming back from My files). */
  startLocal?: boolean
  /** Donors: adds "My files" to the source switch; the parent swaps the page. */
  onMine?: () => void
} = {}): JSX.Element {
  const { playTrack, playNext, addToQueue, apiFilesPath, setApiFilesPath, apiFilesLastPath, setApiFilesLastPath, account, setActiveView, setPendingEditorSongId, setPendingCompProposal, likedTrackIds, toggleLike, playlists, setShowUserAuth, channels, activeChannel, setActiveChannel, loadChannels, openBulkFileEditor } = useStorePick('playTrack', 'playNext', 'addToQueue', 'apiFilesPath', 'setApiFilesPath', 'apiFilesLastPath', 'setApiFilesLastPath', 'account', 'setActiveView', 'setPendingEditorSongId', 'setPendingCompProposal', 'likedTrackIds', 'toggleLike', 'playlists', 'setShowUserAuth', 'channels', 'activeChannel', 'setActiveChannel', 'loadChannels', 'openBulkFileEditor')
  const isPrimary = isPrimaryChannelSlug(channels, activeChannel)
  const canEdit = userApi.isChannelEditor(account, activeChannel, isPrimary)
  const canPropose = userApi.isChannelContributor(account, activeChannel, isPrimary)
  // Set lookup for the per-row liked check — .includes on the array made the
  // listing O(rows × likes).
  const likedSet = useMemo(() => new Set(likedTrackIds), [likedTrackIds])
  const { trackChannel, channelsReady, resolveTrackChannel } = useTrackChannel()
  const [boostToast, setBoostToast] = useState(false)
  // Bails rather than guessing: writing an id built from an unknown channel is
  // what orphans a like. The affordances below are disabled until the list is
  // known, so the id written here always matches the one just rendered.
  const toggleApiFileLike = async (path: string): Promise<void> => {
    const ch = await resolveTrackChannel()
    if (ch === null) return
    toggleLike(apiFileTrackId(path, ch))
  }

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
  const folderHoverProps = (entry: JWApiFileEntry): React.HTMLAttributes<HTMLDivElement> => entry.type !== 'directory' || localMode ? {} : {
    onPointerEnter: (e) => {
      if (e.pointerType !== 'mouse') return
      if (folderHoverTimer.current) clearTimeout(folderHoverTimer.current)
      folderHoverTimer.current = setTimeout(() => prefetchFolder(entry.path), 120)
    },
    onPointerLeave: () => { if (folderHoverTimer.current) clearTimeout(folderHoverTimer.current) },
  }
  useEffect(() => () => { if (folderHoverTimer.current) clearTimeout(folderHoverTimer.current) }, [])
  const [downloading, setDownloading] = useState<string | null>(null)
  const [textFile, setTextFile] = useState<TextFileSource | null>(null)
  const [footagePath, setFootagePath] = useState<string | null>(null)
  const { lightboxItems, setLightboxItems, lightboxIndex, setLightboxIndex, openLightbox } = useFileLightbox({ entries, searchResults, isSearching, activeChannel })
  const [copiedPath, setCopiedPath] = useState<string | null>(null)
  const [copiedKind, setCopiedKind] = useState<'link' | 'path' | 'paths'>('link')
  const { playlistDoneId, addToPlaylist, resetPlaylistDone } = useAddFileToPlaylist()
  const [ctxMenu, setCtxMenu] = useState<{ entry: JWApiFileEntry; x: number; y: number } | null>(null)
  // Whether a right-clicked audio file actually has a matching song in the
  // Tracker — resolved lazily per path on menu-open (not for every row up
  // front) so "Find in Tracker" can be hidden for files with no match instead
  // of opening the info modal on nothing. undefined = not looked up yet,
  // null = looked up, no match.
  const { trackerMatches, resolveTrackerMatch } = useTrackerMatches()
  // Closing/reopening the menu clears the "added" ticks so they never carry
  // over to a different entry.
  useEffect(() => {
    resetPlaylistDone()
  }, [ctxMenu])

  // Search — recursive across the whole file tree (useApiFilesBrowse +
  // fileSearch.ts), or the current folder with the folder toggle on. Results replace the browsed folder's entries while
  // active rather than living in a separate list, so sorting/select-mode/
  // context menus all keep working on it unchanged.

  // Multi-select state — see the useMultiSelect() call further down (needs
  // filteredEntries, which isn't defined yet here) for
  // selectMode/selectedPaths/enterSelectMode/toggleSelect/exitSelectMode.
  // Cleared when select mode exits; the zip hook below owns the real reset.
  const zipResetRef = useRef<() => void>(() => {})
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Local files mode (Electron only)
  const isElectron = navigator.userAgent.includes('Electron')
  const [localMode, setLocalMode] = useState(startLocal && navigator.userAgent.includes('Electron'))
  const [localPath, setLocalPath] = useState('')
  const [localEntries, setLocalEntries] = useState<LocalEntry[]>([])
  const [localLoading, setLocalLoading] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const [localHistory, setLocalHistory] = useState<string[]>([])
  // Local file management: the inline name editor that doubles as "rename
  // this entry" and "create a new file/folder here".
  // Right-clicking the empty space around the entries — the folder's own menu
  // (new / view / sort / refresh), the way Explorer and Finder behave.
  const [bgCtxMenu, setBgCtxMenu] = useState<{ x: number; y: number } | null>(null)
  const [bgSubmenu, setBgSubmenu] = useState<'view' | 'sort' | null>(null)
  const [nameEditor, setNameEditor] = useState<NameEditor | null>(null)
  const [nameDraft, setNameDraft] = useState('')
  const [nameError, setNameError] = useState<string | null>(null)
  const [nameBusy, setNameBusy] = useState(false)

  // Ctrl+L opens the jump box (the path box in local mode), as it focuses the
  // address bar in Explorer.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'l' || e.altKey || e.shiftKey) return
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
      e.preventDefault()
      if (!localMode) { setSearch(''); setDebouncedSearch('') }
      setJumpOpen(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [localMode, setSearch, setDebouncedSearch])
  useEffect(() => { if (isSearching) setJumpOpen(false) }, [isSearching])

  // `typed` is a path from the path box: main resolves it, and a failure
  // comes back for the box to show instead of replacing the listing. `back`
  // is a step back through the history, so it isn't recorded again.
  const browseLocal = async (dirPath: string, opts: { typed?: boolean; back?: boolean } = {}): Promise<string | null> => {
    const el = (window as any).electron
    if (!el) return null
    if (!opts.typed) { setLocalLoading(true); setLocalError(null) }
    try {
      const result = await el.browseLocal(dirPath, opts.typed ? { typed: true, from: localPath } : undefined)
      if (result.error) {
        if (!opts.typed) setLocalError(result.error)
        return result.error
      }
      if (!opts.back && localPath && result.path !== localPath) setLocalHistory((h) => [...h.slice(-49), localPath])
      setLocalPath(result.path)
      setLocalEntries(result.entries)
      setLocalError(null)
      return null
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to browse'
      if (!opts.typed) setLocalError(message)
      return message
    } finally {
      if (!opts.typed) setLocalLoading(false)
    }
  }

  // Back through the folders visited, or up a level once there are none.
  const goBackLocal = (): void => {
    const prev = localHistory[localHistory.length - 1]
    if (prev) {
      setLocalHistory((h) => h.slice(0, -1))
      browseLocal(prev, { back: true })
    } else if (localParent(localPath)) {
      browseLocal(localParent(localPath))
    }
  }

  const openLocalFile = async (filePath: string): Promise<void> => {
    const el = (window as any).electron
    if (!el) return
    await el.openPath(filePath)
  }

  // ── Local file management ──────────────────────────────────────────────────
  // Main owns validation, collision handling and the delete confirm; the
  // renderer just collects the name and re-reads the folder afterwards.

  const startRename = (entry: { name: string; path: string }): void => {
    setNameEditor({ mode: 'rename', entry })
    setNameDraft(entry.name)
    setNameError(null)
    setCtxMenu(null)
  }

  const startCreate = (kind: 'file' | 'directory'): void => {
    setNameEditor({ mode: 'create', kind })
    setNameDraft('')
    setNameError(null)
    // Reachable from the entry menu, the background menu and the nav bar —
    // close both menus regardless of which one opened it.
    setCtxMenu(null)
    setBgCtxMenu(null)
  }

  const cancelNameEditor = (): void => {
    setNameEditor(null)
    setNameDraft('')
    setNameError(null)
  }

  const submitNameEditor = async (): Promise<void> => {
    const el = (window as any).electron
    if (!el || !nameEditor || nameBusy) return
    const name = nameDraft.trim()
    if (!name) { setNameError('Name can\'t be empty'); return }
    setNameBusy(true)
    setNameError(null)
    try {
      const result = nameEditor.mode === 'rename'
        ? await el.localRename(nameEditor.entry.path, name)
        : await el.localCreate(localPath, name, nameEditor.kind)
      if (result?.error) { setNameError(result.error); return }
      cancelNameEditor()
      await browseLocal(localPath)
    } catch (err) {
      setNameError(err instanceof Error ? err.message : 'Failed')
    } finally {
      setNameBusy(false)
    }
  }

  const deleteLocal = async (paths: string[]): Promise<void> => {
    const el = (window as any).electron
    if (!el || paths.length === 0) return
    setCtxMenu(null)
    // Main shows one confirm and moves the items to the OS trash; a cancel
    // comes back as { canceled } and must leave the listing untouched.
    const result = await el.localDelete(paths)
    if (!result?.ok) return
    if (selectMode) exitSelectMode()
    await browseLocal(localPath)
  }

  const handleLocalPlay = (entry: { name: string; path: string }): void => {
    const track = localFileToTrack(entry)
    const queue = sortedEntries
      .filter(e => e.type === 'file' && getMediaType(e.name) === 'audio')
      .map(localFileToTrack)
    playTrack(track, queue.length > 0 ? queue : [track])
  }

  const openLocalLightbox = (entry: { path: string }): void => {
    const mediaEntries = localEntries.filter(e => {
      const mt = getMediaType(e.name)
      return e.type === 'file' && (mt === 'image' || mt === 'video')
    })
    const items: LightboxItem[] = mediaEntries.map(e => ({
      url: toFileUrl(e.path),
      type: getMediaType(e.name) as 'image' | 'video',
      name: e.name,
    }))
    const idx = mediaEntries.findIndex(e => e.path === entry.path)
    setLightboxItems(items)
    setLightboxIndex(idx >= 0 ? idx : 0)
  }

  const pickLocalFolder = async (): Promise<void> => {
    const el = (window as any).electron
    if (!el) return
    const picked = await el.pickFolder()
    if (picked) browseLocal(picked)
  }

  // Init local browse when switching to local mode
  useEffect(() => {
    if (localMode && localEntries.length === 0) {
      browseLocal('')
    }
  }, [localMode]) // eslint-disable-line react-hooks/exhaustive-deps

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
  const listingRef = useRef<HTMLDivElement>(null)
  useContentMotion(listingRef, JSON.stringify([
    localMode ? ['local', localPath] : ['channel', activeChannel, currentPath, isSearching],
    viewMode, typeFilter,
  ]), localMode ? !localLoading : !loading)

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
    if (!localMode) resolveTrackerMatch(entry)
  }

  // `marker` only drives the confirmation toast — any non-empty string will do.
  const copyTextToClipboard = (text: string, what: 'link' | 'path' | 'paths', marker = text): void => {
    const showConfirmed = (): void => {
      setCopiedPath(marker)
      setCopiedKind(what)
      setTimeout(() => setCopiedPath(null), 1800)
    }
    // Electron: use the native clipboard bridge (main.js's 'copy-text-to-clipboard'
    // handler) instead of navigator.clipboard — the app's permission handler
    // denies every web permission request by default, clipboard-write included,
    // so navigator.clipboard.writeText silently fails here (same pattern
    // SongContextMenu's "Copy path" already uses correctly).
    const el = (window as any).electron
    const write = el?.copyTextToClipboard
      ? el.copyTextToClipboard(text)
      : navigator.clipboard.writeText(text)
    write.then(showConfirmed).catch((e: unknown) => console.error('[copy] failed:', e))
  }

  const copyToClipboard = (entry: JWApiFileEntry, text: string, what: 'link' | 'path'): void =>
    copyTextToClipboard(text, what, entry.path)

  const copyLink = (entry: JWApiFileEntry): void => copyToClipboard(entry, fileEntryLinkUrl(entry, activeChannel), 'link')

  // The API-relative path ("Compilation/Folder/song.mp3") — what every
  // /files/* endpoint takes as its `path` param, unlike Copy link's full URL.
  const copyPath = (entry: JWApiFileEntry): void => copyToClipboard(entry, entry.path, 'path')

  // The file itself, pasteable into Explorer/Finder. Desktop only: the main
  // process downloads it to a scratch folder first.
  const copyFile = (entry: JWApiFileEntry): void => {
    const el = (window as any).electron
    if (!el?.copyRemoteFileToClipboard) return
    showAppToast(`Copying "${entry.name}"…`, { tone: 'info' })
    el.copyRemoteFileToClipboard(buildStreamUrl(entry.path, activeChannel), entry.name)
      .then((r: { error?: string } | undefined) => showAppToast(r?.error ? `Couldn't copy the file: ${r.error}` : 'File copied to clipboard'))
      .catch(() => showAppToast("Couldn't copy the file"))
  }

  // The embedded cover art as an image (pasteable into Discord, an editor…).
  const copyCover = (entry: JWApiFileEntry): void => {
    void import('../lib/coverImage')
      .then((m) => m.copyCoverImage(buildCoverArtUrl(entry.path, false, activeChannel)))
      .then(() => showAppToast('Cover copied to clipboard', { tone: 'info' }))
      .catch(() => showAppToast('No cover to copy'))
  }

  // ── Add to playlist ────────────────────────────────────────────────────────
  // Server playlists are keyed by numeric Tracker song id, so this only works
  // for audio files that resolved to a Tracker match (same lookup that gates
  // "Find in Tracker") — the item stays hidden otherwise.

  // Tries the P2P CDN first (primary channel only - /cdn/resolve/ has no
  // channel param, so a non-primary path could collide with a different
  // file of the same name) and falls back to the direct stream URL.
  const handleDownload = (entry: JWApiFileEntry): void => {
    const streamUrl = buildStreamUrl(entry.path, activeChannel)
    if (!isPrimary) { triggerDownload(streamUrl, entry.name); return }
    startCdnFileDownload(entry.path, entry.name, streamUrl).then((isDonor) => {
      if (!isDonor) return
      setBoostToast(true)
      setTimeout(() => setBoostToast(false), 1800)
    })
  }

  // Text viewer — API files come over HTTP from the same stream URL the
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

  const openLocalText = (entry: { name: string; path: string }): void => {
    setTextFile({
      name: entry.name,
      load: async () => {
        const el = (window as any).electron
        if (!el) throw new Error('Unavailable')
        const res = await el.readTextFile(entry.path)
        if (res?.error) throw new Error(res.error)
        return { text: res.text, truncated: res.truncated }
      },
    })
  }

  // ── Selection helpers ──────────────────────────────────────────────────────
  // enterSelectMode/toggleSelect/exitSelectMode are defined further down,
  // right after the useMultiSelect() call (needs filteredEntries) — this
  // closure only runs later, on an actual long-press, so referencing them
  // here before that point is fine.

  const handleLongPressStart = (entry: JWApiFileEntry): void => {
    longPressTimer.current = setTimeout(() => enterSelectMode(entry), 500)
  }

  const handleLongPressEnd = (): void => {
    if (longPressTimer.current) { clearTimeout(longPressTimer.current); longPressTimer.current = null }
  }

  // ── One listing, two sources ───────────────────────────────────────────────
  // API and local files share the listing, sorting, selection and menus below;
  // these pick the source's own way to open, play and read an entry. The API
  // search box is hidden in local mode, so its search must not leak in.

  const searching = !localMode && isSearching
  const openFolder = (entry: JWApiFileEntry): void => { if (localMode) browseLocal(entry.path); else navigate(entry.path) }
  const playEntry = (entry: JWApiFileEntry): void => { if (localMode) handleLocalPlay(entry); else handlePlay(entry) }
  const openMedia = (entry: JWApiFileEntry): void => { if (localMode) openLocalLightbox(entry); else openLightbox(entry) }
  const openText = (entry: JWApiFileEntry): void => { if (localMode) openLocalText(entry); else openApiText(entry) }
  const parentRowAction = localMode
    ? (localParent(localPath) ? () => { browseLocal(localParent(localPath)) } : null)
    : (currentPath && !isSearching ? goBack : null)

  const sortedEntries = useMemo(
    () => sortEntries(localMode ? localEntries : isSearching ? searchResults : entries, sortBy, sortDir),
    [localMode, localEntries, isSearching, searchResults, entries, sortBy, sortDir]
  )

  // The queue follows the order on screen, not the server's alphabetical one.
  const { playing, handlePlay } = usePlayFileEntry(sortedEntries, playTrack)

  // Type filter — folders stay visible regardless of filter so navigation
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
    () => localMode ? []
      : typeFilter === 'all' ? ghosts : ghosts.filter((g) => g.type === 'directory' || getMediaType(g.name) === typeFilter),
    [localMode, ghosts, typeFilter]
  )

  // Multi-select — select mode, the selected-paths Map, Escape-to-exit, and
  // Ctrl/Cmd+A "select all" are handled by the shared hook. Value === key
  // (path) here since there's nothing extra to carry per entry — `.has()`/
  // `.size` behave the same as the old Set<string>; only spreads need
  // `.keys()` now instead of spreading the Map itself.
  const {
    selectMode, selected: selectedPaths, selectMany: selectManyPaths, toggle,
    exitSelectMode, selectAll: selectAllEntries, clear: clearSelection,
  } = useMultiSelect<string>({
    onExit: () => zipResetRef.current(),
    ctrlA: {
      getAll: () => new Map(filteredEntries.map(e => [e.path, e.path])),
    },
  })

  // Backend ZIP jobs are disabled, so the archive is built client-side
  // (lib/clientZip) from the entries' stream URLs.
  const { zipStatus, zipProgress, resetZip, downloadZip, downloadFolder } = useApiFilesZip({
    activeChannel,
    useCdn: isPrimary,
    getSelectedEntries: () => filteredEntries.filter((e) => selectedPaths.has(e.path)),
  })
  zipResetRef.current = resetZip
  const enterSelectMode = (entry: JWApiFileEntry): void => {
    selectManyPaths(new Map([[entry.path, entry.path]]))
    setCtxMenu(null)
  }
  const toggleSelect = (path: string): void => toggle(path, path)

  // A selection belongs to one source; switching sources drops it.
  const selectionSource = useRef(localMode)
  useEffect(() => {
    if (selectionSource.current === localMode) return
    selectionSource.current = localMode
    exitSelectMode()
  }, [localMode, exitSelectMode])

  // The selected API audio files, for Edit tags.
  const selectedAudioFiles = (): { path: string; name: string }[] =>
    filteredEntries
      .filter((e) => selectedPaths.has(e.path) && e.type === 'file' && getMediaType(e.name) === 'audio')
      .map((e) => ({ path: e.path, name: e.name }))

  // Local selection actions. Folders are left out of Play.
  const selectedLocalAudio = (): JWApiFileEntry[] =>
    filteredEntries.filter((e) => selectedPaths.has(e.path) && e.type === 'file' && getMediaType(e.name) === 'audio')
  const playSelectedLocal = (): void => {
    const tracks = selectedLocalAudio().map(localFileToTrack)
    if (tracks.length > 0) playTrack(tracks[0], tracks)
  }

  // ── Drag-and-drop moves (API mode) ─────────────────────────────────────────
  // Contributors can drag entries onto a folder to move them in, or onto a
  // file to bundle both into a new folder. Each drop files its move proposals
  // straight away - see lib/compFileChanges.
  type DragItem = { path: string; isDir: boolean }
  const [draggedItems, setDraggedItems] = useState<DragItem[]>([])
  // Path of the row currently under the cursor, or '..' for the parent row.
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const [bundlePrompt, setBundlePrompt] = useState<{ target: DragItem; items: DragItem[]; name: string } | null>(null)
  const [newFolderPrompt, setNewFolderPrompt] = useState<string | null>(null)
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
    draggable: canPropose && !localMode,
    onDragStart: e => {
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
  // dropped folder keeps its nesting under the target folder, and
  // files whose path is already taken in the comp are skipped.
  const [fileDragOver, setFileDragOver] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement | null>(null)
  // Folder the next picker selection uploads into.
  const uploadTargetRef = useRef('')

  const uploadDroppedFiles = async (folder: string, files: LocalUpload[]): Promise<void> => {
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
    !localMode && canPropose && draggedItems.length === 0 && isFileDrag(e.dataTransfer)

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
        if (entry.type !== 'directory') return
        e.preventDefault(); e.stopPropagation()
        setDropTarget(null); setFileDragOver(false)
        collectDroppedFiles(e.dataTransfer).then(files => uploadDroppedFiles(entry.path, files)).catch(() => showAppToast("Couldn't read the dropped files"))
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

  const confirmNewApiFolder = (): void => {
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
        {/* Inside the Tracker, the Tracker's own title and tabs sit above. */}
        {/* A top nav pill floats over the page: start below its bottom edge. */}
        <div
          className={`px-5 pb-3 shrink-0 ${embedded ? '' : isElectron ? 'pt-9' : 'pt-5'}`}
          style={embedded ? undefined : { paddingTop: `max(${isElectron ? '2.25rem' : '1.25rem'}, calc(var(--nav-pill-top, 0px) + 0.75rem))` }}
        >
          <div className="flex items-center justify-between mb-3 gap-4">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {!embedded && <HardDrive size={18} className="text-text-muted shrink-0" />}
              {!embedded && <h1 className="text-text-primary text-xl font-bold shrink-0">API Files</h1>}
              {channelDescription && !localMode && (
                <p className="text-text-muted text-sm truncate">{channelDescription}</p>
              )}
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {/* Comps are API sources; local files don't belong to one. */}
              {channels.length > 0 && !localMode && (
                <GlassSegmented
                  ariaLabel="Channel"
                  value={activeChannel}
                  onChange={onChannelChange}
                  options={channels.map((ch) => ({ value: ch.slug, label: ch.name, title: ch.description || ch.name }))}
                />
              )}
              {/* Sort - clicking the chosen field again flips the direction. */}
              <GlassSegmented
                ariaLabel="Sort by"
                value={sortBy}
                onChange={toggleSort}
                options={(['name', 'type', 'size'] as SortBy[]).map((by) => ({
                  value: by,
                  title: `Sort by ${by}`,
                  label: <><span className="capitalize">{by}</span><SortIcon by={by} /></>,
                }))}
              />
              {/* Type filter */}
              <GlassSegmented
                ariaLabel="File type"
                value={typeFilter}
                onChange={setTypeFilter}
                options={MEDIA_FILTERS.map(({ key, label, icon: Icon }) => ({ value: key, icon: <Icon size={14} />, title: `Show ${label.toLowerCase()}` }))}
              />
              {/* View toggle */}
              <GlassSegmented
                ariaLabel="Layout"
                value={viewMode}
                onChange={setViewMode}
                options={[
                  { value: 'list', icon: <LayoutList size={15} />, title: 'List view' },
                  { value: 'grid', icon: <LayoutGrid size={15} />, title: 'Grid view' },
                ]}
              />
              {/* API / Local (Electron only) / My files (donors) */}
              {(isElectron || onMine) && (
                <GlassSegmented
                  ariaLabel="Source"
                  value={localMode ? 'local' : 'api'}
                  onChange={(v) => { if (v === 'mine') onMine?.(); else setLocalMode(v === 'local') }}
                  options={[
                    { value: 'api', label: 'API', icon: <Globe size={12} />, title: 'Browse API files' },
                    ...(isElectron ? [{ value: 'local', label: 'Local', icon: <MonitorSmartphone size={12} />, title: 'Browse local files' }] : []),
                    ...(onMine ? [{ value: 'mine', label: 'My files', icon: <Cloud size={12} />, title: 'Your own cloud storage' }] : []),
                  ]}
                />
              )}
            </div>
          </div>

          {/* Search — API mode. Across the whole file tree with the
              fileSearch.ts syntax (any-order words, filters, typo fallback),
              or with the folder toggle on, just the current folder and its
              subfolders. */}
          {!localMode && (
            <div className={`${GLASS_SEARCH_WRAP} mb-2`}>
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onFocus={prefetchSearchIndex}
                placeholder={searchInFolder && currentPath ? `Search in ${currentPath.slice(currentPath.lastIndexOf('/') + 1)}…` : 'Search files…'}
                className={`${GLASS_SEARCH} pl-9 ${currentPath ? (search ? 'pr-24' : 'pr-16') : (search ? 'pr-16' : 'pr-10')}`}
              />
              <div className="absolute right-3.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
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

          {/* Nav bar — API mode */}
          {!localMode && (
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

          {/* Nav bar — local mode, the same bar with this computer's path */}
          {localMode && (() => {
            const localTrail = localCrumbs(localPath)
            return (
              <div className="flex items-center gap-1.5">
                <button onClick={goBackLocal} disabled={localHistory.length === 0 && !localParent(localPath)}
                  className="p-1.5 rounded-lg hover:bg-surface-overlay disabled:opacity-30 disabled:pointer-events-none transition-colors" title="Back">
                  <ArrowLeft size={15} className="text-text-muted" />
                </button>
                <button onClick={() => browseLocal('')} className="p-1.5 rounded-lg hover:bg-surface-overlay transition-colors" title="Home folder">
                  <Home size={15} className="text-text-muted" />
                </button>
                {jumpOpen ? (
                  <LocalPathBox current={localPath} onGo={(p) => browseLocal(p, { typed: true })} onClose={() => setJumpOpen(false)} />
                ) : (
                <div
                  className="flex items-center gap-0.5 overflow-hidden ml-1 flex-1 min-w-0 self-stretch cursor-text"
                  onClick={(e) => { if (e.target === e.currentTarget) setJumpOpen(true) }}
                  title="Click to paste or type a path (Ctrl+L)"
                >
                  {localTrail.map((crumb, i) => {
                    const last = i === localTrail.length - 1
                    return (
                      // Earlier folders shrink to make room; the open one keeps its name.
                      <div key={crumb.path} className={`flex items-center gap-0.5 ${last ? 'shrink-0' : 'min-w-0'}`}>
                        {i > 0 && <ChevronRight size={12} className="text-text-muted shrink-0" />}
                        <button
                          onClick={() => browseLocal(crumb.path)}
                          className={`text-xs px-1.5 py-0.5 rounded transition-colors truncate ${last ? 'max-w-[220px]' : 'min-w-0'} ${
                            last ? 'text-text-primary font-medium' : 'text-text-muted hover:text-text-primary hover:bg-surface-overlay'
                          }`}
                          title={crumb.path}
                        >{crumb.label}</button>
                      </div>
                    )
                  })}
                </div>
                )}
                {!jumpOpen && (
                  <button onClick={() => setJumpOpen(true)} className="p-1.5 rounded-lg hover:bg-surface-overlay transition-colors shrink-0" title="Go to a path (Ctrl+L)">
                    <FolderSearch size={15} className="text-text-muted" />
                  </button>
                )}
              </div>
            )
          })()}
        </div>

        {/* Content */}
        <div
          ref={listingRef}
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
            collectDroppedFiles(e.dataTransfer).then(files => uploadDroppedFiles(folder, files)).catch(() => showAppToast("Couldn't read the dropped files"))
          }}
          // Entry rows stop propagation and open their own menu, so anything
          // reaching here is genuinely the background. Local needs a folder
          // open: "New file" has nowhere to go otherwise.
          onContextMenu={(e) => {
            if (localMode && !localPath) return
            e.preventDefault()
            setBgCtxMenu({ x: e.clientX, y: e.clientY })
          }}
        >
          {localMode && (
            <>
              {/* Local folder actions */}
              {/* Inline name prompt — used for both "new file/folder" and
                  rename, so there's one place that validates and reports. */}
              {nameEditor && (
                <div className="mb-3 flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-text-muted shrink-0">
                      {nameEditor.mode === 'rename'
                        ? 'Rename to'
                        : nameEditor.kind === 'directory' ? 'New folder' : 'New file'}
                    </span>
                    <input
                      autoFocus
                      value={nameDraft}
                      onChange={(e) => { setNameDraft(e.target.value); setNameError(null) }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') submitNameEditor()
                        else if (e.key === 'Escape') cancelNameEditor()
                      }}
                      placeholder="Name"
                      className="flex-1 min-w-0 bg-surface-overlay border border-[var(--border)] rounded-lg px-2.5 py-1.5 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent/40"
                    />
                    <button
                      onClick={submitNameEditor}
                      disabled={nameBusy || !nameDraft.trim()}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-accent text-white rounded-lg text-xs font-medium disabled:opacity-50 transition-opacity hover:opacity-90"
                    >
                      {nameBusy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                      {nameEditor.mode === 'rename' ? 'Rename' : 'Create'}
                    </button>
                    <button
                      onClick={cancelNameEditor}
                      className="p-1.5 rounded-lg hover:bg-surface-overlay transition-colors"
                      title="Cancel"
                    ><X size={15} className="text-text-muted" /></button>
                  </div>
                  {nameError && <p className="text-xs text-red-400 pl-1">{nameError}</p>}
                </div>
              )}
            </>
          )}
          {(localMode ? localLoading : isSearching ? searchLoading : loading) ? (
            <div className="flex items-center justify-center h-40 gap-2 text-text-muted">
              <Loader2 size={18} className="animate-spin" /><span className="text-sm">{searching ? 'Searching…' : 'Loading…'}</span>
            </div>
          ) : (localMode ? localError : error) ? (
            <div className="flex flex-col items-center justify-center h-40 gap-2">
              <p className="text-text-muted text-sm">{localMode ? localError : error}</p>
              <button onClick={() => { if (localMode) browseLocal(localPath); else navigate(currentPath, false) }} className="text-accent text-sm underline">Retry</button>
            </div>
          ) : sortedEntries.length === 0 && visibleGhosts.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 gap-2">
              <Music2 size={32} className="text-text-muted opacity-30" />
              <p className="text-text-muted text-sm">{searching ? `No files match "${debouncedSearch.trim()}"` : 'Nothing here'}</p>
            </div>
          ) : filteredEntries.length === 0 && visibleGhosts.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 gap-2">
              <Filter size={32} className="text-text-muted opacity-30" />
              <p className="text-text-muted text-sm">No {typeFilter} files here</p>
            </div>
          ) : viewMode === 'list' ? (
            /* ── List view ────────────────────────────────────────────────────── */
            <div className="space-y-0.5">
              {parentRowAction && (
                <button onClick={parentRowAction} {...(localMode ? {} : parentDropProps)} className={`flex items-center gap-3 w-full px-3 py-2 rounded-lg transition-colors text-left ${
                  dropTarget === '..' ? 'bg-accent/15 ring-2 ring-accent/50' : 'hover:bg-[var(--fill)]'
                }`}>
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
                const isLiked = !localMode && mt === 'audio' && likedSet.has(apiFileTrackId(entry.path, trackChannel))
                const isDropTarget = dropTarget === entry.path
                const pending = localMode ? undefined : pendingFor(entry.path)
                return (
                  <div key={entry.path}
                    {...dragSourceProps(entry)}
                    {...dropTargetProps(entry)}
                    {...folderHoverProps(entry)}
                    className={`group flex items-center gap-3 px-3 py-2 rounded-lg transition-colors cursor-default ${
                      isDropTarget ? 'bg-accent/15 ring-2 ring-accent/50'
                        : isSelected ? 'bg-accent/10 hover:bg-accent/15'
                        : 'hover:bg-[var(--fill)]'
                    }`}
                    onClick={(e) => {
                      if (e.ctrlKey || e.metaKey) {
                        toggleSelect(entry.path)
                        return
                      }
                      if (selectMode) { toggleSelect(entry.path); return }
                      if (isDir) openFolder(entry)
                      else if (isMedia) openMedia(entry)
                      else if (mt === 'text') openText(entry)
                    }}
                    onDoubleClick={() => { if (!selectMode && mt === 'audio') playEntry(entry) }}
                    onContextMenu={e => { e.preventDefault(); e.stopPropagation(); openContextMenu(entry, e.clientX, e.clientY) }}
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
                          onClick={(e) => { e.stopPropagation(); if (!selectMode) playEntry(entry) }}
                          title="Play"
                        >
                          {localMode ? <LocalCoverThumb path={entry.path} size={36} /> : <ApiCoverThumb path={entry.path} size={36} />}
                          {!selectMode && (
                            <div className="absolute inset-0 flex items-center justify-center bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity rounded">
                              {playing === entry.path ? <Loader2 size={14} className="text-white animate-spin" /> : <Play size={14} fill="white" className="text-white ml-0.5" />}
                            </div>
                          )}
                        </button>
                      ) : mt === 'image' ? (
                        <div className="w-9 h-9"><ImageThumb src={localMode ? toFileUrl(entry.path) : smallCoverUrl(buildStreamUrl(entry.path, activeChannel))} size={36} /></div>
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
                      {searching && parentFolder(entry.path) && (
                        <span className="block text-text-muted text-[10px] truncate">{parentFolder(entry.path)}</span>
                      )}
                    </span>
                    {entry.submitted_by && (
                      <span className="shrink-0 max-w-[45%] truncate text-[11px] text-text-muted bg-surface-overlay px-2 py-0.5 rounded" title={`Submitted by ${entry.submitted_by}`}>
                        Submitted by <span className="text-text-secondary">{entry.submitted_by}</span>
                      </span>
                    )}
                    {pending && <PendingMarker proposal={pending} />}
                    {isLiked && (
                      <button
                        className="shrink-0 p-1 text-accent"
                        onClick={(e) => { e.stopPropagation(); toggleApiFileLike(entry.path) }}
                        disabled={!channelsReady}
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
              {parentRowAction && (
                <button onClick={parentRowAction} {...(localMode ? {} : parentDropProps)} className={`flex flex-col items-center gap-2 p-3 rounded-xl transition-colors ${
                  dropTarget === '..' ? 'bg-accent/15 ring-2 ring-accent/50' : 'bg-[var(--fill)] hover:bg-[var(--fill-strong)]'
                }`}>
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
                const isLiked = !localMode && mt === 'audio' && likedSet.has(apiFileTrackId(entry.path, trackChannel))
                const isDropTarget = dropTarget === entry.path
                const pending = localMode ? undefined : pendingFor(entry.path)
                return (
                  <div key={entry.path}
                    {...dragSourceProps(entry)}
                    {...dropTargetProps(entry)}
                    {...folderHoverProps(entry)}
                    className={`group flex flex-col rounded-xl overflow-hidden transition-colors cursor-default ${
                      isDropTarget ? 'bg-accent/15 ring-2 ring-accent/60'
                        : isSelected ? 'bg-accent/10 ring-2 ring-accent/40'
                        : 'bg-[var(--fill)] hover:bg-[var(--fill-strong)]'
                    }`}
                    onClick={(e) => {
                      if (e.ctrlKey || e.metaKey) {
                        toggleSelect(entry.path)
                        return
                      }
                      if (selectMode) { toggleSelect(entry.path); return }
                      if (isDir) openFolder(entry)
                      else if (isMedia) openMedia(entry)
                      else if (mt === 'audio') playEntry(entry)
                      else if (mt === 'text') openText(entry)
                    }}
                    onContextMenu={e => { e.preventDefault(); e.stopPropagation(); openContextMenu(entry, e.clientX, e.clientY) }}
                    onTouchStart={() => handleLongPressStart(entry)}
                    onTouchEnd={handleLongPressEnd}
                  >
                    {/* Thumb */}
                    <div className="relative w-full aspect-square bg-surface-raised flex items-center justify-center overflow-hidden">
                      {isDir ? (
                        <Folder size={40} className={`transition-colors ${isSelected ? 'text-accent' : 'text-text-secondary group-hover:text-accent'}`} />
                      ) : mt === 'audio' ? (
                        <>
                          {localMode
                            ? <LocalCoverThumb path={entry.path} fill />
                            : <ProgressiveCover lazy src={buildCoverArtUrl(entry.path, false, activeChannel)} className="w-full h-full object-cover"
                                onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }} />}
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
                          {localMode
                            ? <img src={toFileUrl(entry.path)} alt={entry.name} loading="lazy" decoding="async" className="w-full h-full object-cover"
                                onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }} />
                            : <ProgressiveCover lazy src={buildStreamUrl(entry.path, activeChannel)} alt={entry.name} className="w-full h-full object-cover"
                                onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }} />}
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
                          className="absolute top-1.5 right-1.5 z-10 w-6 h-6 rounded-full bg-black/60 flex items-center justify-center"
                          onClick={(e) => { e.stopPropagation(); toggleApiFileLike(entry.path) }}
                        disabled={!channelsReady}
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
                      {pending && <PendingMarker proposal={pending} />}
                      {/* Same visible context-menu trigger as the list rows —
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
          <div className="shrink-0 border-t border-[var(--border)] bg-surface px-4 py-2.5 flex items-center gap-2">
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
            {localMode && (
              <>
                <button
                  onClick={playSelectedLocal}
                  disabled={selectedLocalAudio().length === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border)] text-text-secondary hover:text-text-primary hover:border-accent/40 disabled:opacity-50 transition-colors"
                >
                  <Play size={13} /> Play
                </button>
                <button
                  onClick={() => copyTextToClipboard(filteredEntries.filter((e) => selectedPaths.has(e.path)).map((e) => e.path).join('\n'), 'paths')}
                  disabled={selectedPaths.size === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border)] text-text-secondary hover:text-text-primary hover:border-accent/40 disabled:opacity-50 transition-colors"
                >
                  <Clipboard size={13} /> Copy paths
                </button>
                <button
                  onClick={() => void deleteLocal([...selectedPaths.keys()])}
                  disabled={selectedPaths.size === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-red-400/40 text-red-400 hover:bg-red-400/10 disabled:opacity-50 transition-colors"
                >
                  <Trash2 size={13} /> Delete
                </button>
              </>
            )}
            {/* Tag edits go up as one batch of retag proposals; only audio
                files carry tags, so folders and the rest are left out. */}
            {!localMode && canPropose && (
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
                dropped — proposals target files. */}
            {!localMode && canPropose && (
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
            {!localMode && <button
              onClick={downloadZip}
              disabled={selectedPaths.size === 0 || zipStatus === 'starting' || zipStatus === 'zipping'}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-accent text-white rounded-lg text-xs font-medium disabled:opacity-50 transition-opacity hover:opacity-90"
            >
              {zipStatus === 'starting' || zipStatus === 'zipping' ? (
                <><Loader2 size={13} className="animate-spin" /> {zipStatus === 'starting' ? 'Starting…' : zipProgress ? `Zipping ${zipProgress.done}/${zipProgress.total}…` : 'Zipping…'}</>
              ) : zipStatus === 'done' ? (
                <><Check size={13} /> Done</>
              ) : zipStatus === 'error' ? (
                <><X size={13} /> Error</>
              ) : (
                <><PackageOpen size={13} /> Download ZIP</>
              )}
            </button>}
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
        <PopLayer className="fixed bottom-5 above-player left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 bg-surface border border-[var(--border)] rounded-lg shadow-2xl px-3.5 py-2.5 text-xs text-text-primary animate-menu-pop">
          <Check size={13} className="text-accent" /> {copiedKind === 'paths' ? 'Paths copied' : copiedKind === 'path' ? 'Path copied' : 'Link copied'}
        </PopLayer>
      )}

      {/* Folder-download progress toast — the selection bar above already
          shows zip status while selectMode is active, so this only covers
          the single-folder "Download folder" context-menu action. */}
      {!selectMode && zipStatus !== 'idle' && (
        <PopLayer className="fixed bottom-5 above-player right-5 z-50 flex items-center gap-2 bg-surface border border-[var(--border)] rounded-lg shadow-2xl px-3.5 py-2.5 text-xs text-text-primary animate-menu-pop">
          {zipStatus === 'starting' || zipStatus === 'zipping' ? (
            <><Loader2 size={13} className="animate-spin text-accent" /> {zipStatus === 'starting' ? 'Starting ZIP…' : zipProgress ? `Zipping folder ${zipProgress.done}/${zipProgress.total}…` : 'Zipping folder…'}</>
          ) : zipStatus === 'done' ? (
            <><Check size={13} className="text-accent" /> Downloaded</>
          ) : (
            <><X size={13} className="text-red-400" /> ZIP failed</>
          )}
        </PopLayer>
      )}

      {boostToast && (
        <PopLayer className="fixed bottom-5 above-player left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 bg-surface border border-[var(--border)] rounded-lg shadow-2xl px-3.5 py-2.5 text-xs text-text-primary animate-menu-pop">
          <Heart size={13} className="text-pink-400" fill="currentColor" /> Priority routing active
        </PopLayer>
      )}

      {/* Single-file CDN download progress, above the folder toast when both show. */}
      <CdnDownloadToast raised={!selectMode && zipStatus !== 'idle'} />

      {/* Prompted when a drag lands on a file rather than a folder: both sides move
          into a folder that doesn't exist yet, and its name is the one thing
          the drag itself can't say. */}
      {bundlePrompt && (
        <MotionOverlay className="fixed inset-0 z-[60] flex items-center justify-center glass-scrim p-4" onClick={() => setBundlePrompt(null)}>
          <div className="relative modal-glass w-full max-w-sm rounded-2xl border border-[var(--border)] bg-surface p-4 shadow-2xl" onClick={e => e.stopPropagation()}>
            <h3 className="text-text-primary text-sm font-semibold mb-1">New folder</h3>
            <p className="text-text-muted text-xs mb-3">
              Proposes a new folder holding {bundlePrompt.items.filter(d => d.path !== bundlePrompt.target.path).length + 1} items, in {parentFolder(bundlePrompt.target.path) || 'the root folder'}.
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
              >Propose folder</button>
            </div>
          </div>
        </MotionOverlay>
      )}

      {newFolderPrompt !== null && (
        <MotionOverlay className="fixed inset-0 z-[60] flex items-center justify-center glass-scrim p-4" onClick={() => setNewFolderPrompt(null)}>
          <div className="relative modal-glass w-full max-w-sm rounded-2xl border border-[var(--border)] bg-surface p-4 shadow-2xl" onClick={e => e.stopPropagation()}>
            <h3 className="text-text-primary text-sm font-semibold mb-1">New folder</h3>
            <p className="text-text-muted text-xs mb-3">
              Proposes a new folder in {currentPath || 'the root folder'}.
            </p>
            <input
              autoFocus
              value={newFolderPrompt}
              onChange={e => setNewFolderPrompt(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') confirmNewApiFolder()
                if (e.key === 'Escape') setNewFolderPrompt(null)
              }}
              className="w-full bg-surface-overlay border border-[var(--border)] rounded-lg px-3 py-2 text-sm text-text-primary focus:outline-none focus:border-accent/50"
            />
            <div className="flex justify-end gap-2 mt-3">
              <button onClick={() => setNewFolderPrompt(null)} className="px-3 py-1.5 rounded-lg text-xs text-text-muted hover:text-text-primary transition-colors">Cancel</button>
              <button
                onClick={confirmNewApiFolder}
                disabled={!newFolderPrompt.trim()}
                className="px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-medium disabled:opacity-50 hover:opacity-90 transition-opacity"
              >Propose folder</button>
            </div>
          </div>
        </MotionOverlay>
      )}

      {renamePrompt && (
        <MotionOverlay className="fixed inset-0 z-[60] flex items-center justify-center glass-scrim p-4" onClick={() => setRenamePrompt(null)}>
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
        </MotionOverlay>
      )}

      {/* Hidden pickers behind the context menu's upload items. */}
      <input ref={fileInputRef} type="file" multiple className="hidden"
        onChange={e => void uploadDroppedFiles(uploadTargetRef.current, filesFromInput(e.target.files))} />
      <input
        ref={el => { folderInputRef.current = el; el?.setAttribute('webkitdirectory', '') }}
        type="file" multiple className="hidden"
        onChange={e => void uploadDroppedFiles(uploadTargetRef.current, filesFromInput(e.target.files))}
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

      {!localMode && ctxMenu && (() => {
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
              isAudio && { icon: ListEnd, label: 'Play next', onSelect: () => playNext(fileToTrack(entry, activeChannel)) },
              isAudio && { icon: ListPlus, label: 'Add to queue', onSelect: () => addToQueue(fileToTrack(entry, activeChannel)) },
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
              isAudio && matched && { icon: Info, label: 'Find in Discography', onSelect: () => { void openSongInfo(entry) } },
              isAudio && canEdit && {
                icon: Pencil,
                label: 'Edit',
                onSelect: async () => {
                  const title = entry.name.replace(/\.[^.]+$/, '')
                  try {
                    const data = await apiFetch<JWApiPaginatedResponse>('/songs/', { search: title, page_size: 1 })
                    const id = data.results[0]?.id
                    if (id) useStore.getState().openSongEditor(id)
                    else showAppToast(`No song found for "${title}"`)
                  } catch { showAppToast("Couldn't look up the song") }
                },
              },
              // Synced lyrics on this file: timed by hand, or for donors by
              // Whisper, where the server reads the file in place (file_path +
              // channel), so nothing is downloaded or uploaded. A Tracker match
              // lets the dialog offer that song's lyrics.
              isAudio && {
                icon: Sparkles,
                label: 'Synced lyrics',
                onSelect: () => useStore.getState().openLyricsGen({
                  track: fileToTrack(entry, activeChannel),
                  songId: trackerMatches.get(entry.path) ?? null,
                  tab: account?.is_donor ? 'create' : 'sync',
                }),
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
              {
                icon: Clipboard,
                label: 'Copy',
                children: [
                  { icon: Link, label: 'Link', onSelect: () => copyLink(entry) },
                  { icon: Clipboard, label: 'Path', onSelect: () => copyPath(entry) },
                  !isDir && (window as any).electron?.copyRemoteFileToClipboard && { icon: FileText, label: 'File', onSelect: () => copyFile(entry) },
                  isAudio && { icon: ImageIcon, label: 'Cover', onSelect: () => copyCover(entry) },
                ],
              },
              // Contributor actions — proposals target a file, so directories
              // are excluded. All land on the contributor page prefilled.
              canPropose && !isDir && {
                icon: Pencil,
                label: 'Editor',
                children: [
                  // On a selected row this edits the whole selection's audio.
                  isAudio && {
                    icon: Tags,
                    label: selectedPaths.has(entry.path) && selectedPaths.size > 1 ? 'Edit tags of selection…' : 'Edit tags…',
                    onSelect: () => {
                      const files = selectedPaths.has(entry.path) ? selectedAudioFiles() : [{ path: entry.path, name: entry.name }]
                      openBulkFileEditor(files, activeChannel)
                    },
                  },
                  {
                    icon: TextCursorInput,
                    label: 'Propose rename',
                    onSelect: () => setRenamePrompt({ target: { path: entry.path, isDir: false }, name: entry.name }),
                  },
                  {
                    icon: Replace,
                    label: 'Propose replacement',
                    onSelect: () => {
                      setPendingCompProposal({ paths: [entry.path], changeType: 'replace' })
                      setActiveView('contributor')
                    },
                  },
                  {
                    icon: Trash2,
                    label: 'Propose deletion',
                    onSelect: () => {
                      setPendingCompProposal({ paths: [entry.path], changeType: 'delete' })
                      setActiveView('contributor')
                    },
                  },
                ],
              },
              canPropose && isDir && 'divider',
              canPropose && isDir && { icon: Upload, label: 'Upload files here', onSelect: () => openUploadPicker(entry.path, 'files') },
              canPropose && isDir && { icon: FolderInput, label: 'Upload folder here', onSelect: () => openUploadPicker(entry.path, 'folder') },
              canPropose && isDir && { icon: TextCursorInput, label: 'Propose rename', onSelect: () => setRenamePrompt({ target: { path: entry.path, isDir: true }, name: entry.name }) },
              'divider',
              isDir
                ? { icon: PackageOpen, label: 'Download folder (ZIP)', disabled: zipStatus === 'starting' || zipStatus === 'zipping', onSelect: () => downloadFolder(entry) }
                : { icon: Download, label: 'Download', onSelect: () => handleDownload(entry) },
            ]}
          />
        )
      })()}

      {/* Local-mode entry menu. Deletion and renaming are handled in the main
          process (confirm + OS trash there), so nothing here touches the
          filesystem directly. */}
      {localMode && ctxMenu && (() => {
        const entry = ctxMenu.entry
        const media = getMediaType(entry.name)
        return (
          <ContextMenu
            x={ctxMenu.x}
            y={ctxMenu.y}
            onClose={() => setCtxMenu(null)}
            className="min-w-[190px]"
            items={[
              entry.type === 'directory' && { icon: FolderOpen, label: 'Open', onSelect: () => browseLocal(entry.path) },
              media === 'audio' && { icon: Play, label: 'Play', onSelect: () => handleLocalPlay(entry) },
              media === 'audio' && { icon: ListEnd, label: 'Play next', onSelect: () => playNext(localFileToTrack(entry)) },
              media === 'audio' && { icon: ListPlus, label: 'Add to queue', onSelect: () => addToQueue(localFileToTrack(entry)) },
              media === 'text' && { icon: FileText, label: 'View', onSelect: () => openLocalText(entry) },
              { icon: ExternalLink, label: 'Open with system app', onSelect: () => openLocalFile(entry.path) },
              { icon: CheckSquare2, label: 'Select', onSelect: () => enterSelectMode(entry) },
              {
                icon: Clipboard,
                label: 'Copy',
                children: [
                  entry.type === 'file' && { icon: FileText, label: 'File', onSelect: () => { void (window as any).electron?.copyFileToClipboard?.(entry.path) } },
                  { icon: Clipboard, label: 'Path', onSelect: () => copyPath(entry) },
                ],
              },
              { icon: Pencil, label: 'Rename', onSelect: () => startRename(entry) },
              'divider',
              {
                icon: FilePlus,
                label: 'New',
                children: [
                  { icon: FolderPlus, label: 'Folder', onSelect: () => startCreate('directory') },
                  { icon: FilePlus, label: 'File', onSelect: () => startCreate('file') },
                ],
              },
              'divider',
              { icon: Trash2, label: 'Delete', danger: true, onSelect: () => void deleteLocal([entry.path]) },
            ]}
          />
        )
      })()}

      {/* Background (empty-space) menu for the current folder — the Explorer /
          Finder equivalent: View, Sort by, Refresh, plus local-only New /
          Open in file manager, or API-only Copy link. */}
      {bgCtxMenu && (
        <ContextMenu
          x={bgCtxMenu.x}
          y={bgCtxMenu.y}
          onClose={() => setBgCtxMenu(null)}
          className="min-w-[190px]"
          flyoutClassName="w-44"
          items={[
            {
              icon: viewMode === 'grid' ? LayoutGrid : LayoutList,
              label: 'View',
              children: ([['list', 'List', LayoutList], ['grid', 'Grid', LayoutGrid]] as const).map(([key, label, icon]) => ({
                icon,
                label,
                checked: viewMode === key,
                onSelect: () => setViewMode(key),
              })),
            },
            {
              icon: ArrowUpDown,
              label: 'Sort by',
              children: [
                ...(['name', 'type', 'size'] as SortBy[]).map((by) => ({
                  label: by.charAt(0).toUpperCase() + by.slice(1),
                  trailing: sortBy === by
                    ? (sortDir === 'asc' ? <ArrowUp size={13} className="text-accent" /> : <ArrowDown size={13} className="text-accent" />)
                    : undefined,
                  onSelect: () => toggleSort(by),
                })),
                'divider' as const,
                { icon: ArrowUpDown, label: sortDir === 'asc' ? 'Descending' : 'Ascending', onSelect: () => setSortDir(sortDir === 'asc' ? 'desc' : 'asc') },
              ],
            },
            {
              icon: RefreshCw,
              label: 'Refresh',
              onSelect: () => {
                if (localMode) browseLocal(localPath)
                else navigate(currentPath, false)
              },
            },
            localMode && 'divider',
            localMode && {
              icon: FilePlus,
              label: 'New',
              children: [
                { icon: FolderPlus, label: 'Folder', onSelect: () => startCreate('directory') },
                { icon: FilePlus, label: 'File', onSelect: () => startCreate('file') },
                'divider' as const,
                { icon: FolderOpen, label: 'Change folder…', onSelect: pickLocalFolder },
              ],
            },
            !localMode && canPropose && 'divider',
            !localMode && canPropose && {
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
            'divider',
            {
              icon: Clipboard,
              label: 'Copy folder path',
              onSelect: () => copyTextToClipboard(localMode ? localPath : currentPath, 'path'),
            },
            localMode
              ? { icon: ExternalLink, label: 'Open in file manager', onSelect: () => openLocalFile(localPath) }
              : { icon: Link, label: 'Copy folder link', onSelect: () => copyTextToClipboard(folderLinkUrl(currentPath), 'link') },
          ]}
        />
      )}

    </>
  )
}
