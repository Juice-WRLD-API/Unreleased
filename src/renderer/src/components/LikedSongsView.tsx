import { useCascade } from '../hooks/useCascade'
import { useEffect, useState, useCallback, useMemo } from 'react'
import { Heart, Play, Loader2, MoreHorizontal, ChevronLeft, Search, X, CheckSquare2, Square, Download, ListChecks } from 'lucide-react'
import { GLASS_SEARCH, GLASS_SEARCH_WRAP, glassPillButton } from './glassControls'
import { usePlaylistZipDownload } from '../hooks/usePlaylistZipDownload'
import { isServerFileTrack } from '../lib/playlistItems'
import { useStore, useStorePick } from '../store/useStore'
import * as userApi from '../lib/userApi'
import { useCanEdit } from '../hooks/useChannelRoles'
import { Track, LibraryTrack } from '../types'
import { libraryTrackToTrack } from '../lib/fileTypes'
import { startTrackDrag, useDragSelection } from '../lib/trackDrag'
import { AlbumArtThumbnail } from './AlbumArtThumbnail'
import { apiFileIdToRef, apiFileRefToTrack } from '../lib/juicewrldApi'
import SongContextMenu, { SongContextMenuState } from './SongContextMenu'
import { formatDuration } from '../lib/format'
import { clickable } from '../lib/a11y'
import { useKept } from '../hooks/useKept'

// Selection bar buttons, as in PlaylistsView: plain fills on the glass bar.
const BAR_BTN = 'flex items-center gap-1.5 h-8 px-3 rounded-full bg-[var(--fill)] hover:bg-[var(--fill-strong)] text-text-primary text-xs font-medium disabled:opacity-50 transition-colors'
const BAR_LINK = 'text-xs text-text-secondary hover:text-text-primary px-2 h-8 rounded-full disabled:opacity-50 transition-colors'

/** `ownBack` is off inside Playlists, which has its own way back above this. `onBack` replaces what the back button
 *  does, for a host that shows this inside one of its own screens, like mobile Library. */
export default function LikedSongsView({ ownBack = true, onBack }: { ownBack?: boolean; onBack?: () => void } = {}): JSX.Element {
  const { account, playTrack, playCollection, toggleLike, setShowUserAuth, goBack, libraryTracks, likedTrackIds } = useStorePick('account', 'playTrack', 'playCollection', 'toggleLike', 'setShowUserAuth', 'goBack', 'libraryTracks', 'likedTrackIds')
  const canEdit = useCanEdit()
  const [apiTracks, setApiTracks] = useState<Track[]>([])
  const [loading, setLoading] = useState(true)
  const [ctxMenu, setCtxMenu] = useState<SongContextMenuState | null>(null)

  const load = useCallback(async () => {
    if (!account) { setLoading(false); return }
    setLoading(true)
    try {
      const favorites = await userApi.getFavorites()
      setApiTracks(favorites.map((f) => userApi.liteSongToTrack(f.song)))
    } catch {
      setApiTracks([])
    } finally {
      setLoading(false)
    }
  }, [account])

  useEffect(() => { load() }, [load])

  // Global infoSongId (not local state) so the info panel survives switching
  // to another tab, which unmounts this view.
  const openSongInfo = (songId: number): void => {
    useStore.getState().setInfoSongId(songId)
  }

  // Local-file likes live in the store (libraryTracks/likedTrackIds), so
  // unliking one just needs toggleLike - the `visible` list above recomputes
  // from the store automatically. API favorites were snapshotted into
  // apiTracks at load time, though, so those need an explicit local removal
  // too or they'd linger until the next full reload.
  const removeLiked = (track: Track): void => {
    if (userApi.trackIdToSongId(track.id) != null) {
      setApiTracks(prev => prev.filter(t => t.id !== track.id))
    }
    toggleLike(track.id)
  }

  // Liked local files never go through the API (toggleLike stores them purely
  // in localStorage for ids that don't resolve to a numeric song id), so they
  // have to be pulled in from the scanned library here rather than getFavorites().
  const localLikedTracks = useMemo(() => {
    const liked = new Set(likedTrackIds)
    return libraryTracks.filter((t) => liked.has(t.id)).map(libraryTrackToTrack)
  }, [libraryTracks, likedTrackIds])

  // Liked files from the API file browser (ApiFilesView) also skip the
  // favorites API - same as local files, their id just encodes the path
  // instead of pointing at a scanned library entry, so rebuild the track
  // straight from the id rather than needing the folder they came from.
  const likedApiFileTracks = useMemo(() => likedTrackIds
    .map((id) => { const ref = apiFileIdToRef(id); return ref ? apiFileRefToTrack(ref) : null })
    .filter((t): t is Track => t != null), [likedTrackIds])

  const visible = useMemo(() => [...apiTracks, ...localLikedTracks, ...likedApiFileTracks], [apiTracks, localLikedTracks, likedApiFileTracks])
  const cascade = useCascade(!loading && visible.length > 0)

  // Every word has to appear somewhere in the title, artist or album.
  const [search, setSearch] = useKept('liked.search', '')
  const shown = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return visible
    return visible.filter((t) => {
      const hay = `${t.title} ${t.artist ?? ''} ${t.album ?? ''}`.toLowerCase()
      return words.every((w) => hay.includes(w))
    })
  }, [visible, search])

  // Selection survives a search, so picks from several searches can be
  // downloaded together. Ids of unliked tracks simply stop matching anything.
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const selectedTracks = useMemo(() => visible.filter((t) => selected.has(t.id)), [visible, selected])
  useDragSelection(() => selectedTracks)
  const downloadable = selectedTracks.filter(isServerFileTrack)
  const allShownSelected = shown.length > 0 && shown.every((t) => selected.has(t.id))
  const { zipState, handleZipDownload } = usePlaylistZipDownload()

  const toggleSelect = (id: string): void => {
    setSelectMode(true)
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }
  const selectAllShown = (): void => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (allShownSelected) shown.forEach((t) => next.delete(t.id))
      else shown.forEach((t) => next.add(t.id))
      return next
    })
  }
  const exitSelectMode = (): void => { setSelectMode(false); setSelected(new Set()) }

  useEffect(() => {
    if (!selectMode) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) exitSelectMode()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectMode])

  if (!account && localLikedTracks.length === 0 && likedApiFileTracks.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-center px-6">
        <Heart size={40} className="text-text-muted mb-4" />
        <h2 className="text-text-primary text-lg font-semibold mb-1">Liked Songs</h2>
        <p className="text-text-muted text-sm mb-5 max-w-xs">Log in to save your favorite tracks and access them on any device.</p>
        <button
          onClick={() => setShowUserAuth(true)}
          className="px-5 py-2.5 rounded-xl bg-accent/15 hover:bg-accent/25 text-accent text-sm font-semibold transition-colors"
        >
          Log in
        </button>
      </div>
    )
  }

  return (
    <>
    <div className="flex-1 flex flex-col min-h-0 overflow-y-auto pb-dock pb-player">
      <div className="px-5 pt-5 pb-8">
        {ownBack && <button
          onClick={onBack ?? (() => goBack())}
          title="Back"
          aria-label="Back"
          className="p-1 -ml-1 mb-3 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-overlay transition-colors"
        >
          <ChevronLeft size={18} />
        </button>}
        <div className="flex items-center gap-4 mb-5">
          <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-accent/40 to-accent/10 flex items-center justify-center shrink-0">
            <Heart size={32} className="text-accent" fill="currentColor" />
          </div>
          <div className="min-w-0">
            <h1 className="text-text-primary text-2xl font-bold">Liked Songs</h1>
            <p className="text-text-muted text-sm mt-1">{visible.length} {visible.length === 1 ? 'track' : 'tracks'}</p>
          </div>
          {shown.length > 0 && (
            <button
              onClick={() => playCollection(shown)}
              className="ml-auto flex items-center gap-2 px-5 py-2.5 rounded-full bg-accent text-black text-sm font-semibold hover:scale-105 transition-transform"
            >
              <Play size={16} fill="currentColor" /> Play
            </button>
          )}
        </div>

        {!loading && visible.length > 0 && (
          <div className="flex items-center gap-2 mb-3">
            <div className={`${GLASS_SEARCH_WRAP} flex-1 max-w-sm`}>
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                onKeyDown={e => { if (e.key === 'Escape') { setSearch(''); (e.target as HTMLInputElement).blur() } }}
                placeholder={`Search ${visible.length} liked ${visible.length === 1 ? 'track' : 'tracks'}…`}
                aria-label="Search liked songs"
                className={`${GLASS_SEARCH} pl-9 ${search ? 'pr-9' : 'pr-4'}`}
              />
              {search && (
                <button
                  onClick={() => setSearch('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary"
                  title="Clear search"
                  aria-label="Clear search"
                >
                  <X size={13} />
                </button>
              )}
            </div>
            <button
              onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))}
              className={glassPillButton(selectMode)}
              title={selectMode ? 'Stop selecting' : 'Select songs (or Ctrl-click a row)'}
            >
              <ListChecks size={15} /> {selectMode ? 'Done' : 'Select'}
            </button>
            {search && (
              <span className="text-text-secondary text-xs tabular-nums ml-1">
                {shown.length} of {visible.length}
              </span>
            )}
          </div>
        )}

        {loading ? (
          <div className="flex items-center gap-2 text-text-muted h-40 justify-center">
            <Loader2 size={18} className="animate-spin" /><span className="text-sm">Loading…</span>
          </div>
        ) : visible.length === 0 ? (
          <p className="text-text-muted text-sm">No liked songs yet. Tap the heart on any track to save it here.</p>
        ) : shown.length === 0 ? (
          <p className="text-text-muted text-sm">No liked songs match “{search.trim()}”.</p>
        ) : (
          <div className={`space-y-0.5 ${cascade ? 'rows-cascade' : ''}`}>
            {selectMode && (
              <button
                onClick={selectAllShown}
                className="flex items-center gap-3 px-2 py-1.5 text-xs text-text-secondary hover:text-text-primary transition-colors"
              >
                <span className="w-6 flex items-center justify-center">
                  {allShownSelected ? <CheckSquare2 size={15} className="text-accent" /> : <Square size={15} className="opacity-60" />}
                </span>
                {allShownSelected ? 'Deselect all' : search ? `Select all ${shown.length} results` : 'Select all'}
              </button>
            )}
            {shown.map((track, i) => {
              const songId = userApi.trackIdToSongId(track.id)
              const isSelected = selected.has(track.id)
              return (
                <div
                  key={track.id}
                  className={`group flex items-center gap-3 px-2 py-2 rounded-lg transition-colors select-none ${isSelected ? 'bg-accent/10' : 'hover:bg-[var(--fill)]'} ${selectMode ? 'cursor-pointer' : ''}`}
                  onContextMenu={e => { e.preventDefault(); setCtxMenu({ track, songId, x: e.clientX, y: e.clientY }) }}
                  draggable data-track-drag onDragStart={(e) => startTrackDrag(e, track)}
                  onClickCapture={e => {
                    // In select mode (or with Ctrl/Cmd held) a click anywhere
                    // on the row picks it instead of playing it.
                    if (selectMode || e.ctrlKey || e.metaKey) {
                      e.preventDefault(); e.stopPropagation()
                      toggleSelect(track.id)
                    }
                  }}
                >
                  {selectMode ? (
                    <span className="w-6 flex items-center justify-center shrink-0" role="checkbox" aria-checked={isSelected} aria-label={`Select ${track.title}`}>
                      {isSelected ? <CheckSquare2 size={16} className="text-accent" /> : <Square size={16} className="text-text-muted opacity-60" />}
                    </span>
                  ) : (
                    <span className="w-6 text-center text-xs text-text-muted tabular-nums shrink-0 hidden md:block">{i + 1}</span>
                  )}
                  <button onClick={() => playTrack(track, shown)} className="relative shrink-0" aria-label={`Play ${track.title}`}>
                    <AlbumArtThumbnail track={track} size={40} className="rounded-md" />
                    <span className={`absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 ${selectMode ? '' : 'md:group-hover:opacity-100'} rounded-md transition-opacity`}>
                      <Play size={16} className="text-white" fill="currentColor" />
                    </span>
                  </button>
                  <div className="min-w-0 flex-1 cursor-pointer" {...clickable(() => playTrack(track, shown))}>
                    <p className="text-text-primary text-sm font-medium truncate" title={track.title}>{track.title}</p>
                    <p className="text-text-muted text-xs truncate">{track.artist}{track.album ? ` · ${track.album}` : ''}</p>
                  </div>
                  <span className="text-text-muted text-xs tabular-nums shrink-0 hidden sm:block">{formatDuration(track.duration, '')}</span>
                  {/* Was opacity-0 group-hover:opacity-100 with no touch
                      equivalent - invisible and undiscoverable on mobile.
                      Hidden while selecting: a click there picks the row. */}
                  {!selectMode && <>
                  <button
                    onClick={e => { e.stopPropagation(); setCtxMenu(prev => prev?.track.id === track.id ? null : { track, songId, x: e.clientX, y: e.clientY }) }}
                    className="text-text-muted hover:text-text-primary opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-all shrink-0 w-11 h-11 md:w-auto md:h-auto flex items-center justify-center md:p-1.5"
                    aria-label="More options"
                  >
                    <MoreHorizontal size={18} className="md:w-4 md:h-4" />
                  </button>
                  <button
                    onClick={() => removeLiked(track)}
                    className="text-accent shrink-0 w-11 h-11 md:w-auto md:h-auto flex items-center justify-center md:p-1.5"
                    aria-label="Remove from Liked Songs"
                  >
                    <Heart size={18} className="md:w-4 md:h-4" fill="currentColor" />
                  </button>
                  </>}
                </div>
              )
            })}
          </div>
        )}

      </div>

      {selectMode && (
        <div className="sticky bottom-0 sticky-dock shrink-0 z-30 px-4 pb-3 pt-1 pointer-events-none">
          <div className="pointer-events-auto glass-thick glass-specular relative rounded-full pl-5 pr-2 py-2 flex items-center gap-1.5">
            <span className="text-sm text-text-primary font-medium flex-1">
              {selected.size} {selected.size === 1 ? 'track' : 'tracks'} selected
            </span>
            <button onClick={selectAllShown} className={BAR_LINK}>
              {allShownSelected ? 'Deselect all' : 'Select all'}
            </button>
            <button onClick={() => setSelected(new Set())} disabled={selected.size === 0} className={BAR_LINK}>
              Clear
            </button>
            <button
              onClick={() => { void handleZipDownload(downloadable, 'Liked Songs') }}
              disabled={downloadable.length === 0 || zipState === 'loading'}
              title={selectedTracks.length > downloadable.length
                ? `Local files are already on this computer, so ${selectedTracks.length - downloadable.length} of them ${selectedTracks.length - downloadable.length === 1 ? 'is' : 'are'} left out`
                : 'Save the selected songs to a folder'}
              className={BAR_BTN}
            >
              {zipState === 'loading' ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
              {zipState === 'loading' ? 'Downloading…' : zipState === 'done' ? 'Downloaded' : zipState === 'error' ? 'Download failed' : `Download${downloadable.length ? ` ${downloadable.length}` : ''}`}
            </button>
            <button
              onClick={exitSelectMode}
              className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-[var(--fill)] transition-colors"
              title="Exit selection"
              aria-label="Exit selection"
            >
              <X size={15} className="text-text-muted" />
            </button>
          </div>
        </div>
      )}
    </div>

    {ctxMenu && (
      <SongContextMenu
        state={ctxMenu}
        onClose={() => setCtxMenu(null)}
        canEdit={canEdit}
        onInfo={() => ctxMenu.songId != null && openSongInfo(ctxMenu.songId)}
        onPlay={() => playTrack(ctxMenu.track, shown)}
        // Unliking here also takes the row out of the list at once.
        liked
        onToggleLike={() => removeLiked(ctxMenu.track)}
      />
    )}
    </>
  )
}
