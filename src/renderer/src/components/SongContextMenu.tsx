import { copyText } from '../lib/clipboard'
import { useEffect, useState } from 'react'
import type { ComponentProps } from 'react'
import { ArrowUpRight, AudioWaveform, Blend, Check, CheckSquare2, CircleArrowDown, Clipboard, ClipboardCopy, Copy, Download, Ellipsis, FileAudio2, FileCog, Flag, Folder, FolderInput, HardDrive, Heart, ImagePlus, Info, Layers, Link2, ListEnd, ListMusic, ListPlus, Loader2, MicVocal, PackageOpen, Pencil, Play, Plus, Share2, Sparkles, Star, Trash2, Trophy, X } from 'lucide-react'
import { useStore, IS_FLOAT_WINDOW } from '../store/useStore'
import { useShallow } from 'zustand/react/shallow'
import * as userApi from '../lib/userApi'
import { ensureDonorUrl, isDonorStreamUrl } from '../lib/donorPlayback'
import { apiFileIdToRef, buildStreamUrl, findSessionZips, songToTrack, JWApiSong, JWApiFileEntry, ZIP_OPERATIONS_ENABLED } from '../lib/juicewrldApi'
import { trackShareUrl } from '../lib/platform'
import { Track } from '../types'
import ChangeVersionPanel from './ChangeVersionPanel'
import ContextMenu, { type ContextMenuEntry } from './ContextMenu'
import { versionsEnabled } from '../lib/versionsApi'
import { hasChatAccess } from '../lib/chatAccess'
import { lazyOverlay } from '../lib/lazyView'
import { addSongsInBackground, addTracksInBackground } from '../lib/optimisticPlaylist'
import { isPrivateEntry, playlistTrackIds, trackToPlaylistEntry } from '../lib/playlistItems'
import { downloadFileSmart } from '../lib/cdn'
import { requestOpenSession, requestRemaster } from '../lib/sessionMakerOpen'
import { isMobileViewport } from '../hooks/useIsMobile'
import { showAppToast } from '../lib/appToast'
import { isGrailable, useGrail } from './GrailButton'
import { RatePanel } from './StarRating'
import { openSongPage, SONG_INFO_ENABLED } from '../lib/songPage'
import { openMix } from '../lib/openMix'

// Staff-only (it pulls in the chat store) - fetched when opened.
const ShareSongModal = lazyOverlay(() => import('./chat/ShareSongModal'))

// lucide's `fill` is a prop, not a class, so the filled variants need to be
// components of their own to fit an item's `icon` slot.
const HeartFilled = (p: ComponentProps<typeof Heart>): JSX.Element => <Heart {...p} fill="currentColor" />
const TrophyFilled = (p: ComponentProps<typeof Trophy>): JSX.Element => <Trophy {...p} fill="currentColor" />
const CircleArrowDownFilled = (p: ComponentProps<typeof CircleArrowDown>): JSX.Element => <CircleArrowDown {...p} fill="currentColor" />

// The one context menu used everywhere a song can be right-clicked (Tracker,
// Liked Songs, Playlists, the bottom Player bar, WRLD). Built around `Track`
// + `songId` (the common denominator across those places - some only have a
// Track, not a full JWApiSong) so it works without every caller re-fetching a
// full song object first. Everything that doesn't depend on the view is done
// here, so a song gets the same rows wherever it's right-clicked: Play next,
// Add to queue, Like, Show in Files and Edit metadata fall back to the app's
// own actions when the caller passes none. Only what does depend on the view
// (Play from this list, Select, Remove from this list) has to be passed in.

export interface SongContextMenuState {
  track: Track
  /** null for local files with no backing API song record. */
  songId: number | null
  x: number
  y: number
}

interface Props {
  state: SongContextMenuState
  onClose: () => void
  canEdit: boolean
  /** Caller owns the info-modal state (it must survive this menu closing/
   *  unmounting), so this just signals "open info for this song". */
  onInfo: () => void

  onPlay?: () => void
  /** Play next, Add to queue, Show in Files, Edit metadata and Like default to
   *  the app's own actions; pass one only to do something else. */
  onPlayNext?: () => void
  onAddToQueue?: () => void
  onShowInFiles?: () => void
  /** Tracker / Library - enters multi-select mode with this song selected. */
  onSelect?: () => void
  /** Metadata edit for a local (non-API) file. */
  onEditLocalMetadata?: () => void

  liked?: boolean
  onToggleLike?: () => void

  /** Destructive, always-last action - "Unlike" (Liked Songs) or "Remove
   *  from playlist" (Playlists). */
  removeAction?: { label: string; onClick: () => void }

  /** Full song object, if the caller already has one - unlocks the
   *  recording-session ZIP download (needs fields Track doesn't carry). */
  song?: JWApiSong

  /** Hides "Change version" even when songId is valid - for playback
   *  contexts where switching doesn't make sense (e.g. WRLD's FM radio,
   *  which is server-driven and can't be manually redirected). */
  disableChangeVersion?: boolean

  /** WRLD only - opens the lyric share card for the playing song. */
  onShareLyrics?: () => void

  /** Session-edit file linking (Tracker only) - lets an editor/contributor
   *  manually point a recording-session song at its session-edit audio file
   *  when the automatic filename match got it wrong or found nothing. */
  canLinkSessionFile?: boolean
  hasSessionLinkOverride?: boolean
  onLinkSessionFile?: () => void
  onClearSessionLink?: () => void
}

/** Saves the song's file. Also the desktop player's song menu (lib/desktopBridge). */
export function downloadTrack(track: Track, songId: number | null, tagged?: boolean): void {
  // Donor files need the auth header, so hand them to the blob path instead.
  if (isDonorStreamUrl(track.streamUrl)) {
    void ensureDonorUrl(track.streamUrl).then((url) => {
      const link = document.createElement('a')
      link.href = url
      link.download = `${track.title}.mp3`
      document.body.appendChild(link)
      link.click()
      link.remove()
    })
    return
  }
  // P2P CDN first (if any node has the file), falling back to the normal
  // stream URL the instant no node answers - see lib/cdn's downloadFileSmart.
  // track.streamUrl is already channel-correct (songToTrack resolved it via
  // resolveSessionEditSource) - rebuilding from track.path alone would drop
  // that for a session-edit-linked recording_session song on a non-primary
  // channel.
  void downloadFileSmart(track.path, `${track.title}.mp3`, track.streamUrl ?? buildStreamUrl(track.path), undefined, songId, tagged)
}

/** Where the track's file sits in Files: a comp file's own folder and channel,
 *  or a catalogue song's path in the primary channel. Null for sessions (their
 *  file has to be looked up; the Tracker does that), donor and local files. */
export function filesLocation(track: Track, songId: number | null): { folder: string; channel: string | null } | null {
  const ref = apiFileIdToRef(track.id)
  const primary = (): string | null => useStore.getState().channels.find(c => c.is_primary)?.slug ?? null
  const folderOf = (path: string): string => path.split('/').slice(0, -1).join('/')
  if (ref) return { folder: folderOf(ref.path), channel: ref.channel ?? primary() }
  if (songId != null && songId > 0 && track.path && track.genre !== 'recording_session' && !isDonorStreamUrl(track.streamUrl)) {
    return { folder: folderOf(track.path), channel: primary() }
  }
  return null
}

/** Opens Files at that folder. Also the desktop player's song menu (lib/desktopBridge). */
export function openInFiles(at: { folder: string; channel: string | null }): void {
  const s = useStore.getState()
  if (at.channel && at.channel !== s.activeChannel) s.setActiveChannel(at.channel)
  s.setApiFilesPath(at.folder)
  s.setActiveView('api-files')
}

function downloadZipEntry(entry: JWApiFileEntry): void {
  const a = document.createElement('a')
  a.href = buildStreamUrl(entry.path)
  a.download = entry.name
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}

export default function SongContextMenu({
  state, onClose, canEdit, onInfo,
  onPlay, onPlayNext: playNextProp, onAddToQueue: addToQueueProp, onShowInFiles: showInFilesProp, onSelect, onEditLocalMetadata: editMetadataProp,
  liked: likedProp, onToggleLike: toggleLikeProp, removeAction, song, disableChangeVersion, onShareLyrics,
  canLinkSessionFile, hasSessionLinkOverride, onLinkSessionFile, onClearSessionLink,
}: Props): JSX.Element {
  const { playlists, account, refreshPlaylists, setShowUserAuth, changeVersion, localPlaylists, addToLocalPlaylist, createLocalPlaylist, offlineTracks, removeOfflineTrack, downloadTrackOffline, autoDownloadIfOffline, addLibraryTrack, likedTrackIds } = useStore(
    useShallow(s => ({
      likedTrackIds: s.likedTrackIds,
      playlists: s.playlists, account: s.account, refreshPlaylists: s.refreshPlaylists,
      setShowUserAuth: s.setShowUserAuth, changeVersion: s.changeVersion,
      localPlaylists: s.localPlaylists, addToLocalPlaylist: s.addToLocalPlaylist, createLocalPlaylist: s.createLocalPlaylist,
      offlineTracks: s.offlineTracks, removeOfflineTrack: s.removeOfflineTrack, downloadTrackOffline: s.downloadTrackOffline,
      autoDownloadIfOffline: s.autoDownloadIfOffline, addLibraryTrack: s.addLibraryTrack,
    }))
  )
  const { track, songId } = state
  // After "Download session (ZIP)" finds more than one candidate the menu swaps
  // to a pick-one page.
  const [zipCandidates, setZipCandidates] = useState<JWApiFileEntry[] | null>(null)
  const [zipPage, setZipPage] = useState(false)
  // The candidate page serves both "Download session" and "Open in Studio".
  const [zipMode, setZipMode] = useState<'download' | 'open'>('download')
  const [studioLoading, setStudioLoading] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [doneId, setDoneId] = useState<number | null>(null)
  const [localDoneId, setLocalDoneId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [addingToLib, setAddingToLib] = useState(false)
  const [addedToLib, setAddedToLib] = useState(false)
  const [contained, setContained] = useState<Set<number>>(new Set())
  const [zipLoading, setZipLoading] = useState(false)
  const [downloadingOffline, setDownloadingOffline] = useState(false)
  const el = (window as any).electron
  const [linkCopied, setLinkCopied] = useState(false)

  // What this track becomes in a synced playlist: a song, or a comp, donor or
  // local file entry. Null for anything a playlist can't point at.
  const entry = songId != null && songId > 0 ? { song_id: songId } : songId == null ? trackToPlaylistEntry(track) : null
  const entryIsPrivate = !!entry && isPrivateEntry(entry)

  // Which playlists already hold this track. Fetched once "Add to playlist"
  // opens rather than on every right-click: it's one request per playlist.
  const [membershipWanted, setMembershipWanted] = useState(false)
  useEffect(() => {
    if (!membershipWanted || !account || !entry || playlists.length === 0) return
    const holds = (d: userApi.PlaylistDetail): boolean => songId != null
      ? (d.items ?? []).some(it => it.song?.id === songId)
      : playlistTrackIds(d.items ?? []).has(track.id)
    // Merged rather than replaced, so a playlist ticked optimistically while
    // this was in flight doesn't get unticked by the older answer.
    const merge = (ids: number[]): void => { if (ids.length) setContained(prev => new Set([...prev, ...ids])) }
    // Details already cached tick at once; the fetch below confirms the rest.
    merge(playlists.flatMap(p => { const d = userApi.peekPlaylistDetail(p.id); return d && holds(d) ? [p.id] : [] }))
    let cancelled = false
    Promise.all(
      playlists.map(p =>
        userApi.getPlaylist(p.id)
          .then(d => ({ id: p.id, has: holds(d) }))
          .catch(() => ({ id: p.id, has: false }))
      )
    ).then(results => { if (!cancelled) merge(results.filter(r => r.has).map(r => r.id)) })
    return () => { cancelled = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [membershipWanted, playlists, songId, track.id, account])

  // Optimistic: tick the row now, send the request in the background, and
  // untick it (with a toast) if the server says no.
  const addTo = (id: number): void => {
    if (!entry || contained.has(id)) return
    setDoneId(id)
    setContained(prev => new Set([...prev, id]))
    const pending = songId != null
      ? addSongsInBackground(id, [songId])
      : addTracksInBackground(id, [track])
    void pending.then(failed => {
      if (!failed.length) return
      setDoneId(prev => (prev === id ? null : prev))
      setContained(prev => { const next = new Set(prev); next.delete(id); return next })
    })
  }

  const createAndAdd = async (): Promise<void> => {
    const name = newName.trim()
    if (!name) return
    if (isLocalOnly && !account) {
      createLocalPlaylist(name)
      // createLocalPlaylist sets activeLocalPlaylistId synchronously (zustand
      // set() applies immediately), so it's readable right after the call -
      // that's the newly-created playlist's id, needed to add this track to it.
      const newId = useStore.getState().activeLocalPlaylistId
      if (newId) addToLocalPlaylist(newId, track.id)
      onClose()
      return
    }
    if (!entry) return
    setBusyId(-1)
    try {
      const playlist = await userApi.createPlaylist(name)
      await userApi.addPlaylistEntry(playlist.id, entry)
      await refreshPlaylists()
      onClose()
    } catch { showAppToast("Couldn't create the playlist") } finally { setBusyId(null) }
  }

  const openInStudio = (zipPath: string): void => {
    requestOpenSession(zipPath)
    useStore.getState().setActiveView('studio')
    onClose()
  }

  const findForStudio = async (): Promise<void> => {
    if (studioLoading || !song) return
    setStudioLoading(true)
    try {
      const candidates = await findSessionZips(song)
      if (candidates.length === 1) { openInStudio(candidates[0].path); return }
      setZipCandidates(candidates)
    } catch {
      setZipCandidates([])
    } finally {
      setStudioLoading(false)
    }
    setZipMode('open')
    setZipPage(true)
  }

  const remasterInStudio = (): void => {
    if (!song) return
    requestRemaster(song.id, song.name)
    useStore.getState().setActiveView('studio')
    onClose()
  }

  const loadSessionZips = async (): Promise<void> => {
    if (zipLoading || !song) return
    setZipMode('download')
    setZipLoading(true)
    try {
      const candidates = await findSessionZips(song)
      if (candidates.length === 1) {
        downloadZipEntry(candidates[0])
        onClose()
      } else {
        setZipCandidates(candidates)
        setZipPage(true)
      }
    } catch {
      setZipCandidates([])
      setZipPage(true)
    } finally {
      setZipLoading(false)
    }
  }

  // A couple of callers use a -1 sentinel for "no real song" instead of null
  // (e.g. shared-playlist placeholder rows) - treat both as invalid.
  const hasValidSong = songId != null && songId > 0
  const isUnplayable = track.genre === 'unsurfaced' || (track.genre === 'recording_session' && !track.path)
  // Grails: unsurfaced catalogue songs only (lib/grailsApi.ts).
  const grail = useGrail(hasValidSong && isGrailable(track.genre) ? songId : null)
  // A local library file with no matching API song - it already lives on
  // disk (so "Download" is meaningless). It can join a synced playlist (as an
  // entry only this device can play) or one of the device-local playlists.
  const isLocalOnly = songId == null && track.id.startsWith('local-')

  // The rows every view gets, done the app's own way unless the caller passed
  // its own. 999 FM's track has an id of its own; its like is the song's.
  const likeId = track.id.startsWith('fm-') && songId != null ? `jw-${songId}` : track.id
  const liked = likedProp ?? likedTrackIds.includes(likeId)
  const onToggleLike = toggleLikeProp ?? (() => useStore.getState().toggleLike(likeId))
  const onPlayNext = playNextProp ?? (() => useStore.getState().playNext(track))
  const onAddToQueue = addToQueueProp ?? (() => useStore.getState().addToQueue(track))
  // Files opens in the main window, so a pop-out has no Show in Files of its own.
  const filesAt = showInFilesProp || IS_FLOAT_WINDOW ? null : filesLocation(track, songId)
  const onShowInFiles = showInFilesProp ?? (filesAt ? () => openInFiles(filesAt) : undefined)
  const libraryTrack = isLocalOnly && !editMetadataProp ? useStore.getState().libraryTracks.find(t => t.id === track.id) : undefined
  const onEditLocalMetadata = editMetadataProp ?? (libraryTrack ? () => useStore.getState().openLocalEditor(libraryTrack) : undefined)
  const canAddToPlaylist = !isUnplayable && (hasValidSong || isLocalOnly || !!entry)
  // Sharing rides the song's own stream URL, so it only makes sense for
  // real API songs (not local-only files, which nobody else can reach) and
  // only for staff, who are the only ones with a chat to share into.
  const canShareToChat = hasChatAccess(account) && hasValidSong && !!track.streamUrl && !isDonorStreamUrl(track.streamUrl)
  // Anyone can time a song's lyrics by hand in Synced lyrics, and donors can
  // have Whisper do it, for any song whose audio the app can load (stream,
  // local file or donor file). The dialog lives in the main window only.
  const canSyncLyrics = !IS_FLOAT_WINDOW && !isUnplayable && !!track.streamUrl
    && (!!track.path || isDonorStreamUrl(track.streamUrl))
  // Any signed-in account can send in cover art; a manager reviews it.
  const canSubmitCover = hasValidSong && !!account
  // A file with no catalogue song (a session file from Files) links the way
  // Files' Copy link does: its stream URL. Donor and local files aren't public.
  const fileLink = !hasValidSong && !isLocalOnly && !!track.path && !isDonorStreamUrl(track.streamUrl) ? track.streamUrl : undefined
  const canCopyLink = hasValidSong || !!fileLink
  const hasShareRows = !!(canShareToChat || onShareLyrics || canSyncLyrics)
  // Sharing, lyrics, cover art and reporting share one flyout, so the top
  // level stays short. A lone row is shown flat rather than as a submenu of one.
  const moreRows = ([
    canShareToChat && { icon: Share2, label: 'Share to chat', keepOpen: true, onSelect: () => setShareOpen(true) },
    onShareLyrics && { icon: MicVocal, label: 'Share lyrics', onSelect: onShareLyrics },
    canSyncLyrics && {
      icon: Sparkles,
      label: 'Synced lyrics',
      onSelect: () => useStore.getState().openLyricsGen({ track, songId, tab: account?.is_donor ? 'create' : 'sync' }),
    },
    canSubmitCover && {
      icon: ImagePlus,
      label: 'Submit cover art',
      separatorBefore: hasShareRows,
      onSelect: () => useStore.getState().openCoverArtSubmit({
        songId: songId as number,
        songName: track.apiTitle || track.title,
        currentCover: song?.image_url ?? track.apiImageUrl ?? track.imageUrl,
      }),
    },
    hasValidSong && {
      icon: Flag,
      label: 'Report issue',
      separatorBefore: hasShareRows && !canSubmitCover,
      onSelect: () => useStore.getState().openReport({ kind: 'song', songId: songId as number, songName: track.apiTitle || track.title }),
    },
  ] satisfies ContextMenuEntry[]).filter((r): r is Exclude<typeof r, false | undefined | null> => !!r)

  const handleCopyLink = async (): Promise<void> => {
    const url = hasValidSong ? trackShareUrl(songId) : fileLink
    if (!url) return
    try {
      await copyText(url)
      setLinkCopied(true)
      setTimeout(() => setLinkCopied(false), 2500)
    } catch {}
  }
  // Sessions/unsurfaced are treated as unplayable - don't offer Play / Play
  // next / Add to queue for them (they'd never actually play). Local files
  // (no category in genre) stay playable as long as they have a path.
  const canQueue = !!track.path && !isUnplayable

  if (shareOpen && canShareToChat) {
    return <ShareSongModal track={track} songId={songId as number} onClose={onClose} />
  }

  // "Add to playlist" second level: the account's playlists (any song or file
  // a playlist can point at), then the device-local ones for a local file.
  // Donor and local files can't go in a public playlist, so those rows are off.
  const syncedRows = account && entry
    ? playlists.map(p => ({
        label: p.name,
        icon: ListMusic,
        checked: contained.has(p.id) || doneId === p.id,
        // Someone else's collaborative playlist can't hold them either.
        disabled: entryIsPrivate && (p.is_public || p.is_owner === false) && !contained.has(p.id),
        keepOpen: true,
        onSelect: () => addTo(p.id),
      }))
    : []
  const localRows = isLocalOnly
    ? localPlaylists.map((p, i) => ({
        label: p.name,
        icon: HardDrive,
        separatorBefore: i === 0 && syncedRows.length > 0,
        checked: p.trackIds.includes(track.id) || localDoneId === p.id,
        keepOpen: true,
        onSelect: () => { addToLocalPlaylist(p.id, track.id); setLocalDoneId(p.id) },
      }))
    : []
  const playlistRows = [...syncedRows, ...localRows]

  const playlistFooter = !isLocalOnly && !account
    ? (
      <button
        onClick={() => { setShowUserAuth(true); onClose() }}
        className="w-full py-1.5 rounded-lg bg-accent/15 text-accent text-xs font-semibold"
      >
        Log in
      </button>
    )
    : creating
      ? (
        <div className="flex gap-1">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && createAndAdd()}
            placeholder="Playlist name"
            autoFocus
            className="flex-1 min-w-0 bg-surface-overlay border border-[var(--border)] rounded px-2 py-1 text-xs text-text-primary focus:outline-none"
          />
          <button title="Create and add" onClick={createAndAdd} disabled={busyId === -1} className="p-1.5 rounded bg-accent/15 text-accent">
            {busyId === -1 ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
          </button>
        </div>
      )
      : (
        <button
          onClick={() => setCreating(true)}
          className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-accent hover:bg-surface-overlay rounded transition-colors"
        >
          <Plus size={12} /> New playlist
        </button>
      )

  const showZip = ZIP_OPERATIONS_ENABLED && !!song && !track.path && track.genre === 'recording_session'
  // Studio needs a desktop-sized screen.
  const showStudio = !!song && track.genre === 'recording_session' && !isMobileViewport()
  const showRemaster = !!song && track.genre === 'unsurfaced' && !isMobileViewport()
  const showSessionLink = !!song && !!canLinkSessionFile && track.genre === 'recording_session' && !!onLinkSessionFile
  const canDownload = !!track.path && !isLocalOnly

  return (
    <ContextMenu
      x={state.x}
      y={state.y}
      title={track.title}
      subtitle={track.artist}
      onClose={onClose}
      // Above every view's own chrome - this menu opens from the Player bar and
      // fullscreen WRLD as well as ordinary pages.
      zIndex={9999}
      className="w-52"
      page={zipPage ? {
        title: zipMode === 'open' ? 'Open in Studio' : 'Download session',
        onBack: () => setZipPage(false),
        note: zipCandidates && zipCandidates.length > 0 ? 'Multiple matches found - pick one:' : undefined,
        empty: 'No matching ZIP found for this session.',
        items: (zipCandidates ?? []).map(c => zipMode === 'open'
          ? { label: c.name, icon: AudioWaveform, onSelect: () => openInStudio(c.path) }
          : { label: c.name, icon: PackageOpen, onSelect: () => downloadZipEntry(c) }),
      } : null}
      items={[
        onPlay && canQueue && { icon: Play, label: 'Play', onSelect: onPlay },
        onPlayNext && canQueue && { icon: ListEnd, label: 'Play next', onSelect: onPlayNext },
        hasValidSong && SONG_INFO_ENABLED && { icon: Info, label: 'Song info', onSelect: onInfo },
        hasValidSong && { icon: ArrowUpRight, label: 'Song page', onSelect: () => { if (songId != null) openSongPage(songId) } },
        onSelect && { icon: CheckSquare2, label: 'Select', onSelect },
        onAddToQueue && canQueue && { icon: ListPlus, label: 'Add to queue', onSelect: onAddToQueue },
        hasValidSong && canQueue && { icon: Blend, label: 'Start a mix', onSelect: () => openMix(track) },
        canAddToPlaylist && {
          icon: Plus,
          label: 'Add to playlist',
          onOpen: () => setMembershipWanted(true),
          children: playlistRows,
          childrenEmpty: !isLocalOnly && !account ? 'Log in to save to playlists.' : 'No playlists yet.',
          childrenFooter: playlistFooter,
        },
        moreRows.length > 1 && { icon: Ellipsis, label: 'More', children: moreRows },
        moreRows.length === 1 && moreRows[0],
        canCopyLink && { icon: linkCopied ? Check : Link2, label: linkCopied ? 'Link copied' : 'Copy link', keepOpen: true, onSelect: handleCopyLink },
        onShowInFiles && !!track.path && { icon: Folder, label: 'Show in Files', onSelect: onShowInFiles },
        canEdit && hasValidSong && { icon: Pencil, label: 'Edit', onSelect: () => useStore.getState().openSongEditor(songId as number) },
        !canEdit && !account && hasValidSong && { icon: Pencil, label: 'Suggest an edit', onSelect: () => setShowUserAuth(true) },
        onEditLocalMetadata && { icon: Pencil, label: 'Edit metadata', onSelect: onEditLocalMetadata },
        // Everything that touches the user's actual file lives in its own
        // flyout, so the destructive entries aren't one stray click away.
        isLocalOnly && !!track.path && !!el && {
          icon: FileCog,
          label: 'File actions',
          children: [
            { icon: FileAudio2, label: 'Convert format', onSelect: () => useStore.getState().openConvert(track) },
            { icon: ClipboardCopy, label: 'Copy file', onSelect: () => el.copyFileToClipboard(track.path) },
            { icon: Clipboard, label: 'Copy path', onSelect: () => el.copyTextToClipboard(track.path) },
            { icon: Copy, label: 'Copy to folder…', onSelect: () => el.copyLibraryFile(track.path) },
            { icon: FolderInput, label: 'Move to folder…', onSelect: () => useStore.getState().moveLibraryTrack(track.id) },
            // Deletes the user's actual file (to the OS trash) rather than just
            // un-listing it - confirmed in main before anything moves.
            { icon: Trash2, label: 'Delete from disk', danger: true, separatorBefore: true, onSelect: () => useStore.getState().deleteLibraryTrack(track.id) },
          ],
        },
        onToggleLike && { icon: liked ? HeartFilled : Heart, label: liked ? 'Unlike' : 'Like', active: liked, onSelect: onToggleLike },
        hasValidSong && isGrailable(track.genre) && {
          icon: grail.grailed ? TrophyFilled : Trophy,
          label: grail.grailed ? 'Remove grail' : 'Grail it',
          active: grail.grailed,
          onSelect: grail.toggle,
        },
        // Opens the stars in place (docs/31-ratings-and-reviews.md).
        hasValidSong && {
          icon: Star,
          label: 'Rate…',
          panel: ({ close }) => <RatePanel songId={songId as number} base={song} onDone={close} />,
        },
        versionsEnabled && !disableChangeVersion && hasValidSong && {
          icon: Layers,
          label: 'Change version',
          panel: ({ close, mobile }) => (
            <ChangeVersionPanel
              songId={songId as number}
              mobile={mobile}
              onChangeVersion={(s) => { changeVersion(track, songToTrack(s)); close() }}
            />
          ),
        },
        (showZip || showStudio || showRemaster) && 'divider',
        showStudio && {
          icon: AudioWaveform,
          label: studioLoading ? 'Finding session…' : 'Open in Studio',
          loading: studioLoading,
          disabled: studioLoading,
          keepOpen: true,
          onSelect: findForStudio,
        },
        showRemaster && { icon: AudioWaveform, label: 'Remaster in Studio', onSelect: remasterInStudio },
        showZip && {
          icon: PackageOpen,
          label: zipLoading ? 'Finding files…' : 'Download session (ZIP)',
          loading: zipLoading,
          disabled: zipLoading,
          keepOpen: true,
          onSelect: loadSessionZips,
        },
        showSessionLink && 'divider',
        showSessionLink && { icon: FileAudio2, label: 'Link session file…', onSelect: onLinkSessionFile },
        showSessionLink && !!hasSessionLinkOverride && !!onClearSessionLink && { icon: X, label: 'Clear manual link', onSelect: onClearSessionLink },
        canDownload && 'divider',
        // Clicking "Download" itself (its flyout is already open under the
        // pointer) saves the file as the "Add song info to downloads" setting says.
        canDownload && {
          icon: Download,
          label: 'Download',
          onSelect: () => downloadTrack(track, state.songId),
          children: [
            { icon: Download, label: 'Download tagged', onSelect: () => downloadTrack(track, state.songId, true) },
            { icon: Download, label: 'Download untagged', onSelect: () => downloadTrack(track, state.songId, false) },
            !!el && hasValidSong && {
              icon: addedToLib ? Check : HardDrive,
              label: addedToLib ? 'Added to library' : addingToLib ? 'Adding...' : 'Add to library',
              loading: addingToLib,
              keepOpen: true,
              onSelect: async () => {
                if (addingToLib || addedToLib) return
                setAddingToLib(true)
                try {
                  // The track's own stream URL carries the API server setting and
                  // the channel (a session edit can live in another comp).
                  const url = track.streamUrl?.startsWith('http') ? track.streamUrl : buildStreamUrl(track.path)
                  const result = await el.downloadToLibrary({
                    url, songName: track.title, artist: track.artist, songPath: track.path,
                  })
                  if (!result?.error) {
                    if (result?.track) addLibraryTrack(result.track)
                    setAddedToLib(true)
                  } else showAppToast(`Couldn't add to library: ${result.error}`)
                } catch (e) {
                  showAppToast(`Couldn't add to library: ${(e as Error).message}`)
                } finally { setAddingToLib(false) }
              },
            },
            !!el && hasValidSong && !offlineTracks[track.id] && {
              icon: CircleArrowDown,
              label: downloadingOffline ? 'Downloading…' : 'Download offline',
              loading: downloadingOffline,
              keepOpen: true,
              onSelect: async () => {
                if (downloadingOffline || songId == null) return
                setDownloadingOffline(true)
                try { await downloadTrackOffline(songId) } finally { setDownloadingOffline(false) }
              },
            },
            !!offlineTracks[track.id] && {
              icon: CircleArrowDownFilled,
              label: 'Remove download',
              danger: true,
              onSelect: () => removeOfflineTrack(track.id),
            },
          ],
        },
        removeAction && 'divider',
        removeAction && { icon: Trash2, label: removeAction.label, danger: true, onSelect: removeAction.onClick },
      ]}
    />
  )
}
