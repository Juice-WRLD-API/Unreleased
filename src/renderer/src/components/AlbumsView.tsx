import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, Play, Shuffle, MoreHorizontal, Music, ListEnd, ListPlus, ListMusic, Plus, Loader2, CheckSquare2, Square, X, Layers, Star, Copy, Pencil } from 'lucide-react'
import { addSongsInBackground } from '../lib/optimisticPlaylist'
import { useStore, useStorePick } from '../store/useStore'
import * as albumsApi from '../lib/albumsApi'
import type { Album, AlbumSongEntry, Artist } from '../lib/albumsApi'
import { loadAllSongs, songToTrack, parseDuration, type JWApiSong } from '../lib/juicewrldApi'
import { errorMessage, formatDuration } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { useCanEdit } from '../hooks/useChannelRoles'
import { useContentMotion } from '../hooks/useContentMotion'
import { useMultiSelect } from '../hooks/useMultiSelect'
import { useLongPress } from '../hooks/useLongPress'
import SongContextMenu, { type SongContextMenuState } from './SongContextMenu'
import ContextMenu, { type ContextMenuEntry } from './ContextMenu'
import AlbumEditor, { CreatePanel } from './AlbumEditor'
import type { Track } from '../types'

// Albums laid out like Apple Music: a cover grid, and an album page with the
// artwork beside its title, Play / Shuffle, a numbered tracklist and the
// release details underneath.

const year = (a: Album): string => a.release_date?.slice(0, 4) ?? ''

/** Newest first, the grid's order. */
const byDate = (a: Album, b: Album): number => (b.release_date ?? '').localeCompare(a.release_date ?? '')

/** "Album · 2018", or just the year for plain albums, as Apple's shelves do. */
const cardSubtitle = (a: Album): string =>
  [a.type && a.type !== 'Album' ? a.type : '', year(a)].filter(Boolean).join(' · ')

function longDate(iso: string | undefined): string {
  if (!iso) return ''
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`)
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
}

/** Clamped to three lines, with MORE only when the text is actually cut off. */
function Description({ text, className }: { text: string; className: string }): JSX.Element {
  const ref = useRef<HTMLParagraphElement>(null)
  const [open, setOpen] = useState(false)
  const [clamped, setClamped] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || open) return
    const measure = (): void => setClamped(el.scrollHeight > el.clientHeight + 1)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [text, open])
  return (
    <div className={className}>
      <p ref={ref} className={`text-text-secondary text-[13px] leading-relaxed whitespace-pre-line ${open ? '' : 'line-clamp-3'}`}>{text}</p>
      {(clamped || open) && (
        <button onClick={() => setOpen((o) => !o)} className="text-text-primary text-[11px] font-bold tracking-wide mt-1 hover:text-accent transition-colors">
          {open ? 'LESS' : 'MORE'}
        </button>
      )}
    </div>
  )
}

interface Row {
  entry: AlbumSongEntry
  /** The full catalogue song, needed to play it (null until the catalogue loads, or with no match). */
  song: JWApiSong | null
  songId: number | null
  name: string
  seconds: number
}

function AlbumCover({ url, title, className = '' }: { url?: string; title: string; className?: string }): JSX.Element {
  const [failed, setFailed] = useState(false)
  return (
    <div className={`relative aspect-square overflow-hidden bg-surface-raised flex items-center justify-center ${className}`}>
      {url && !failed
        ? <img src={url} alt={title} loading="lazy" decoding="async" onError={() => setFailed(true)} className="w-full h-full object-cover" />
        : <Music size={28} className="text-text-muted" />}
    </div>
  )
}

function AlbumCard({ album, cover, onOpen, onPlay, onMenu }: {
  album: Album; cover?: string; onOpen: () => void; onPlay: () => void; onMenu: (x: number, y: number) => void
}): JSX.Element {
  return (
    <div className="group min-w-0" onContextMenu={(e) => { e.preventDefault(); onMenu(e.clientX, e.clientY) }}>
      <div className="relative">
        <button onClick={onOpen} className="block w-full text-left" aria-label={album.title}>
          <AlbumCover url={cover} title={album.title} className="rounded-lg shadow-sm ring-1 ring-[var(--border)]" />
        </button>
        <span className="pointer-events-none absolute inset-0 rounded-lg bg-gradient-to-t from-black/45 via-black/0 to-black/0 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
        <button
          onClick={onPlay}
          aria-label={`Play ${album.title}`}
          className="absolute bottom-2.5 left-2.5 w-9 h-9 rounded-full bg-black/45 backdrop-blur-md text-white flex items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-accent transition-[opacity,background-color] duration-300"
        >
          <Play size={15} className="ml-0.5" fill="currentColor" />
        </button>
      </div>
      <button onClick={onOpen} className="block w-full text-left mt-2 min-w-0">
        <p className="text-text-primary text-[13px] leading-snug font-medium truncate" title={album.title}>{album.title}</p>
        <p className="text-text-muted text-[13px] leading-snug truncate">{cardSubtitle(album) || album.artist?.name}</p>
      </button>
    </div>
  )
}

/** A titled horizontal row of covers ("More by Juice WRLD", "Other Versions"). */
function Shelf({ title, albums, coverOf, onOpen, onPlay, onMenu }: {
  title: string; albums: Album[]; coverOf: (a: Album) => string | undefined; onOpen: (a: Album) => void; onPlay: (a: Album) => void
  onMenu: (a: Album, x: number, y: number) => void
}): JSX.Element | null {
  if (albums.length === 0) return null
  return (
    <section className="mt-10">
      <h2 className="text-text-primary text-xl font-bold mb-3">{title}</h2>
      <div className="flex gap-5 overflow-x-auto no-scrollbar -mx-1 px-1 pb-1 snap-x">
        {albums.map((a) => (
          <div key={a.id} className="w-[160px] md:w-[180px] shrink-0 snap-start">
            <AlbumCard album={a} cover={coverOf(a)} onOpen={() => onOpen(a)} onPlay={() => onPlay(a)} onMenu={(x, y) => onMenu(a, x, y)} />
          </div>
        ))}
      </div>
    </section>
  )
}

export default function AlbumsView(): JSX.Element {
  const { albumsSelectedId: selectedId, setAlbumsSelectedId: setSelectedId, songPrefs, currentTrack, isPlaying, playTrack, shufflePlay, playNext, addToQueue, setActiveView, previousView, playlists, account, refreshPlaylists, setShowUserAuth } =
    useStorePick('albumsSelectedId', 'setAlbumsSelectedId', 'songPrefs', 'currentTrack', 'isPlaying', 'playTrack', 'shufflePlay', 'playNext', 'addToQueue', 'setActiveView', 'previousView', 'playlists', 'account', 'refreshPlaylists', 'setShowUserAuth')
  const canEdit = useCanEdit()
  const [albums, setAlbums] = useState<Album[] | null>(null)
  const [error, setError] = useState(false)
  const [songIndex, setSongIndex] = useState<Map<string, JWApiSong>>(new Map())
  const [catalogReady, setCatalogReady] = useState(false)
  const [type, setType] = useState<string>('All')
  const [ctxMenu, setCtxMenu] = useState<SongContextMenuState | null>(null)
  // The "…" actions menu, for the whole album or for the selected tracks.
  const [albumMenu, setAlbumMenu] = useState<{ x: number; y: number; anchor?: { top: number; bottom: number }; scope: 'album' | 'selection' } | null>(null)
  // Right-click on an album card (grid or shelf).
  const [cardMenu, setCardMenu] = useState<{ x: number; y: number; id: number } | null>(null)
  const isAdmin = !!account?.is_administrator
  // Administrators edit an album in place of its page, and add albums from
  // the grid (there is no separate admin page any more).
  const [editingId, setEditingId] = useState<number | null>(null)
  const [creating, setCreating] = useState(false)
  const [artists, setArtists] = useState<Artist[]>([])
  // The admin list's copy of the album being edited: the public list is
  // cached for 15 minutes, so the editor opens on that copy and takes this
  // one when it comes.
  const [adminRow, setAdminRow] = useState<Album | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    albumsApi.fetchAlbums()
      .then((list) => setAlbums([...list].sort(byDate)))
      .catch(() => setError(true))
    // Album rows only carry paths (and, on newer servers, a name and length);
    // playing needs the full song, so resolve paths against the catalogue.
    loadAllSongs()
      .then((all) => setSongIndex(albumsApi.indexSongsByPath(all)))
      .catch(() => undefined)
      .finally(() => setCatalogReady(true))
  }, [])

  // /albums?id=<id> opens that album, and back/forward moves between them.
  useEffect(() => {
    const fromUrl = (): void => {
      if (window.location.pathname !== '/albums') return
      const id = Number(new URLSearchParams(window.location.search).get('id'))
      setSelectedId(Number.isFinite(id) && id > 0 ? id : null)
    }
    if (window.location.protocol !== 'file:' && new URLSearchParams(window.location.search).has('id')) fromUrl()
    window.addEventListener('popstate', fromUrl)
    return () => window.removeEventListener('popstate', fromUrl)
  }, [setSelectedId])

  const album = albums?.find((a) => a.id === selectedId) ?? null

  // Leaving the album (Back, another album, browser history) ends editing.
  useEffect(() => { setEditingId((id) => (id === selectedId ? id : null)) }, [selectedId])

  const wantArtists = isAdmin && (editingId != null || creating) && artists.length === 0
  useEffect(() => {
    if (wantArtists) albumsApi.fetchArtists().then(setArtists).catch(() => undefined)
  }, [wantArtists])

  useEffect(() => {
    setAdminRow(null)
    if (editingId == null) return
    let live = true
    albumsApi.adminFetchAlbums()
      .then((list) => { if (live) setAdminRow(list.find((a) => a.id === editingId) ?? null) })
      .catch(() => undefined)
    return () => { live = false }
  }, [editingId])

  useContentMotion(contentRef, album ? `a${album.id}` : 'grid', albums !== null)
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 })
  }, [selectedId])

  const coverOf = (a: Album): string | undefined => albumsApi.albumCoverUrl(a, songIndex, songPrefs)

  const rowOf = (entry: AlbumSongEntry): Row => {
    const song = songIndex.get(entry.path) ?? null
    const songId = song?.id ?? entry.song?.id ?? null
    const apiName = song?.name ?? entry.song?.name ?? entry.path.split('/').pop()?.replace(/\.[^.]+$/, '') ?? entry.path
    return {
      entry, song, songId,
      name: (songId != null && songPrefs[songId]?.name) || apiName,
      seconds: parseDuration(song?.length ?? entry.song?.length),
    }
  }
  const rowsOf = (a: Album): Row[] => albumsApi.albumTracks(a).map(rowOf)

  const tracksOf = (a: Album): Track[] => rowsOf(a).flatMap((r) => (r.song ? [songToTrack(r.song)] : []))

  const songIdsOf = (a: Album): number[] => rowsOf(a).flatMap((r) => (r.songId != null ? [r.songId] : []))

  const playAlbum = (a: Album, startAt = 0): void => {
    const queue = tracksOf(a)
    if (queue.length > 0) playTrack(queue[Math.min(startAt, queue.length - 1)], queue)
  }

  // Tracks only the album's other versions have. They get a section of their
  // own, so Play, Shuffle and the album menu keep to the album itself.
  const bonus = useMemo(() => (album ? albumsApi.bonusTracks(album, albums ?? []) : []), [album, albums])
  const bonusRows = bonus.map((b) => rowOf(b.entry))
  const bonusQueue = bonusRows.flatMap((r) => (r.song ? [songToTrack(r.song)] : []))

  // ── multi-select ───────────────────────────────────────────────────────────
  // Keyed by row index, since an album can list the same path twice. Only
  // rows with a catalogue song can be selected. Bonus tracks follow the
  // album's own rows.
  const albumRows = album ? [...rowsOf(album), ...bonusRows] : []
  const longPress = useLongPress()
  const selectAnchor = useRef<number | null>(null)
  const {
    selectMode, selected, toggle, selectMany, exitSelectMode, selectAll, clear,
  } = useMultiSelect<number>({
    onExit: () => { selectAnchor.current = null },
    ctrlA: {
      enabled: album !== null && editingId !== album.id,
      getAll: () => new Map(albumRows.flatMap((r, i): [number, number][] => (r.song ? [[i, i]] : []))),
    },
  })
  useEffect(() => { exitSelectMode() }, [selectedId, exitSelectMode])

  const toggleRow = (i: number): void => { toggle(i, i); selectAnchor.current = i }
  /** Shift+click: add every playable row between the last clicked one and this one. */
  const selectRange = (i: number): void => {
    const from = selectAnchor.current
    if (from == null) { toggleRow(i); return }
    const next = new Map(selected)
    for (let k = Math.min(from, i); k <= Math.max(from, i); k++) if (albumRows[k]?.song) next.set(k, k)
    selectMany(next)
  }
  const selectedRows = [...selected.keys()].sort((x, y) => x - y).map((i) => albumRows[i]).filter((r): r is Row => !!r?.song)
  const selectedTracks = selectedRows.map((r) => songToTrack(r.song!))
  const selectedSongIds = selectedRows.flatMap((r) => (r.songId != null ? [r.songId] : []))

  const menuItems = (tracks: Track[], songIds: number[], done: () => void): ContextMenuEntry[] => [
    { label: 'Play Next', icon: ListPlus, onSelect: () => { [...tracks].reverse().forEach((t) => playNext(t)); done() } },
    { label: 'Add to Queue', icon: ListEnd, onSelect: () => { tracks.forEach((t) => addToQueue(t)); done() } },
    {
      label: 'Add to Playlist',
      icon: Plus,
      onOpen: () => { if (account) void refreshPlaylists() },
      children: account
        ? playlists.map((p) => ({ label: p.name, icon: ListMusic, onSelect: () => { void addSongsInBackground(p.id, songIds); done() } }))
        : [],
      childrenEmpty: account ? 'No playlists yet.' : undefined,
      childrenFooter: !account ? (
        <div className="p-1">
          <p className="text-xs text-text-muted mb-2">Log in to save to playlists.</p>
          <button onClick={() => { setShowUserAuth(true); setAlbumMenu(null) }} className="w-full py-1.5 rounded-lg bg-accent/15 text-accent text-xs font-semibold">
            Log in
          </button>
        </div>
      ) : undefined,
    },
  ]

  // Versions an administrator filed under another album are reached from its
  // page ("Other Versions"), not listed here.
  const listed = useMemo(() => albumsApi.defaultAlbums(albums ?? []), [albums])
  const types = useMemo(() => {
    const seen = new Set(listed.map((a) => a.type).filter((t): t is string => !!t))
    return seen.size > 1 ? ['All', ...['Album', 'EP', 'Mixtape'].filter((t) => seen.has(t)), ...[...seen].filter((t) => !['Album', 'EP', 'Mixtape'].includes(t))] : []
  }, [listed])
  const shown = listed.filter((a) => type === 'All' || a.type === type)

  // ── version groups (administrators) ────────────────────────────────────────
  // Optimistic: the grid and shelves regroup at once, and roll back with a
  // toast if the server refuses.
  const rolledBack = (previous: Album[], e: unknown): void => {
    setAlbums(previous)
    showAppToast(errorMessage(e, "Couldn't change the album's versions"))
  }
  const regroup = (id: number, target: number | null): void => {
    if (albums) setAlbums(albumsApi.setAlbumEditionOf(albums, id, target, rolledBack).albums)
  }
  const makeDefault = (id: number): void => {
    if (albums) setAlbums(albumsApi.makeAlbumDefault(albums, id, rolledBack).albums)
  }
  // The copy is filed as a version of the original's group, so it shows under
  // "Other Versions" rather than twice on the grid. Its page opens once made.
  const duplicate = (o: Album): void => {
    if (!albums) return
    albumsApi.duplicateAlbum(o, albums).then((copy) => {
      addAlbum(copy)
      setSelectedId(copy.id)
      showAppToast(`Duplicated as "${copy.title}"`)
    }, (e) => showAppToast(errorMessage(e, "Couldn't duplicate the album")))
  }
  const addAlbum = (a: Album): void =>
    setAlbums((prev) => [...(prev ?? []).filter((x) => x.id !== a.id), a].sort(byDate))
  // The album admin endpoints need two-factor sign-in on the account.
  const canEditAlbums = (): boolean => {
    if (account?.otp_enabled) return true
    showAppToast('Editing albums needs two-factor sign-in. Turn it on from Admin first.', { tone: 'error' })
    return false
  }
  // Shows the editor in place of the album's page; its Back returns there.
  const editAlbum = (o: Album): void => {
    if (!canEditAlbums()) return
    setCreating(false)
    setSelectedId(o.id)
    setEditingId(o.id)
  }
  const versionItems = (o: Album): ContextMenuEntry[] => (!isAdmin || !albums ? [] : [
    'divider',
    { label: 'Edit album', icon: Pencil, onSelect: () => editAlbum(o) },
    {
      label: 'Version of',
      icon: Layers,
      children: [
        { label: 'None (default version)', checked: o.edition_of == null, onSelect: () => regroup(o.id, null) },
        'divider',
        ...albums
          .filter((x) => x.id !== o.id && x.edition_of == null)
          .sort((x, y) => x.title.localeCompare(y.title))
          .map((x): ContextMenuEntry => ({ label: x.title, hint: year(x), checked: o.edition_of === x.id, onSelect: () => regroup(o.id, x.id) })),
      ],
    },
    o.edition_of != null && { label: 'Make default version', icon: Star, onSelect: () => makeDefault(o.id) },
    { label: 'Duplicate', icon: Copy, onSelect: () => duplicate(o) },
  ])

  const cardMenuAlbum = cardMenu ? albums?.find((x) => x.id === cardMenu.id) ?? null : null
  const openCardMenu = (o: Album, x: number, y: number): void => { setAlbumMenu(null); setCardMenu({ x, y, id: o.id }) }

  const back = (): void => {
    if (album) setSelectedId(null)
    else setActiveView(previousView && previousView !== 'albums' ? previousView : 'home')
  }

  // ── editor (administrators) ──────────────────────────────────────────────────
  if (album && editingId === album.id && albums) {
    const base = adminRow?.id === album.id ? adminRow : album
    return (
      <AlbumEditor
        key={album.id}
        album={base}
        artists={artists}
        pathIndex={songIndex}
        groupSize={albums.filter((x) => albumsApi.albumGroupId(x) === albumsApi.albumGroupId(album)).length}
        onBack={() => setEditingId(null)}
        onSaved={(updated) => {
          setAdminRow(updated)
          // Versions share one play count, so the others follow the saved one.
          setAlbums((prev) => (prev ?? []).map((x) => (x.id === updated.id
            ? { ...updated, edition_of: x.edition_of }
            : albumsApi.albumGroupId(x) === albumsApi.albumGroupId(album) ? { ...x, play_count: updated.play_count } : x)).sort(byDate))
        }}
        onDeleted={() => {
          // Its versions become defaults of their own.
          setAlbums((prev) => (prev ?? []).filter((x) => x.id !== album.id).map((x) => (x.edition_of === album.id ? { ...x, edition_of: null } : x)))
          setEditingId(null)
          setSelectedId(null)
        }}
        onDuplicate={async () => {
          const copy = await albumsApi.duplicateAlbum(base, albums)
          addAlbum(copy)
          setSelectedId(copy.id)
          setEditingId(copy.id)
        }}
      />
    )
  }

  // ── grid ───────────────────────────────────────────────────────────────────
  const grid = (
    <>
      <div className="flex items-center gap-3">
        <h1 className="flex-1 min-w-0 text-text-primary text-[28px] md:text-[32px] font-bold leading-tight">Albums</h1>
        {isAdmin && albums !== null && (
          <button
            onClick={() => { if (creating || canEditAlbums()) setCreating((c) => !c) }}
            className="flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-surface-raised text-accent text-[13px] font-semibold hover:bg-surface-overlay transition-colors"
          >
            {creating ? <><X size={14} /> Cancel</> : <><Plus size={14} /> New album</>}
          </button>
        )}
      </div>
      {types.length > 0 && (
        <div className="flex gap-1.5 mt-4 overflow-x-auto no-scrollbar">
          {types.map((t) => (
            <button
              key={t}
              onClick={() => setType(t)}
              className={`px-3.5 py-1 rounded-full text-[13px] font-medium whitespace-nowrap transition-colors ${type === t ? 'bg-text-primary text-surface' : 'bg-surface-raised text-text-secondary hover:text-text-primary'}`}
            >
              {t === 'All' ? 'All' : t === 'EP' ? 'EPs' : `${t}s`}
            </button>
          ))}
        </div>
      )}
      {albums === null && !error && (
        <div className="flex justify-center py-24"><Loader2 size={22} className="animate-spin text-text-muted" /></div>
      )}
      {error && <p className="text-text-muted text-sm py-24 text-center">Couldn't load albums. Check your connection and try again.</p>}
      {albums !== null && (
        <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-x-5 gap-y-7 mt-6">
          {creating && (
            <div className="col-span-2 sm:col-span-1">
              <CreatePanel
                artists={artists}
                onCreated={(created) => {
                  addAlbum(created)
                  setCreating(false)
                  setSelectedId(created.id)
                  setEditingId(created.id)
                }}
              />
            </div>
          )}
          {shown.map((a) => (
            <AlbumCard key={a.id} album={a} cover={coverOf(a)} onOpen={() => setSelectedId(a.id)} onPlay={() => playAlbum(a)} onMenu={(x, y) => openCardMenu(a, x, y)} />
          ))}
        </div>
      )}
    </>
  )

  // ── album page ─────────────────────────────────────────────────────────────
  const detail = (a: Album): JSX.Element => {
    const rows = rowsOf(a)
    const playable = rows.filter((r) => r.song).length
    const total = rows.reduce((n, r) => n + r.seconds, 0)
    const minutes = Math.round(total / 60)
    const cover = coverOf(a)
    const meta = [(a.type || 'Album').toUpperCase(), year(a)].filter(Boolean).join(' · ')
    const versions = albumsApi.albumVersions(a, albums ?? [])
    const more = listed.filter((o) => o.id !== a.id && !versions.includes(o))
    const waiting = !catalogReady && playable === 0 && rows.length > 0

    const playButton = 'flex items-center justify-center gap-2 h-9 px-6 rounded-lg text-[13px] font-semibold transition-[opacity,background-color] disabled:opacity-40'

    // `i` is the row's place in albumRows (selection), `at` its place in its
    // own list. Bonus rows name the edition they come from.
    const trackRow = (r: Row, i: number, at: number, play: () => void, edition?: Album): JSX.Element => {
      const active = r.songId != null && currentTrack?.id === `jw-${r.songId}`
      const isSelected = selected.has(i)
      const openMenu = (x: number, y: number): void => {
        if (!r.song) return
        // Right-clicking one of several selected rows acts on all of them.
        if (isSelected && selected.size > 1) { setCtxMenu(null); setAlbumMenu({ x, y, scope: 'selection' }); return }
        const track = songToTrack(r.song)
        setCtxMenu((prev) => (prev?.track.id === track.id ? null : { track, songId: r.song!.id, x, y }))
      }
      const activate = (e: React.MouseEvent | React.KeyboardEvent): void => {
        if (!r.song) return
        if (e.shiftKey && (selectMode || selectAnchor.current != null)) { selectRange(i); return }
        if (e.ctrlKey || e.metaKey || selectMode) { toggleRow(i); return }
        play()
      }
      return (
        <li key={`${r.entry.path}-${i}`}>
          <div
            role="button"
            tabIndex={r.song ? 0 : -1}
            aria-disabled={!r.song}
            aria-pressed={selectMode ? isSelected : undefined}
            {...(r.song ? longPress.bind(() => toggleRow(i)) : {})}
            onClick={(e) => { if (longPress.consumeFired()) return; activate(e) }}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(e) } }}
            onContextMenu={(e) => { e.preventDefault(); openMenu(e.clientX, e.clientY) }}
            className={`group flex items-center gap-3 h-11 px-2 md:px-3 md:rounded-md select-none ${isSelected ? 'bg-accent/10 md:bg-accent/10' : at % 2 === 0 ? 'md:bg-[color-mix(in_srgb,var(--text-primary)_4%,transparent)]' : ''} ${r.song ? `cursor-default ${isSelected ? '' : 'hover:bg-[var(--fill)] md:hover:bg-[var(--fill)]'}` : 'opacity-45'} transition-colors`}
          >
            <span className="w-6 shrink-0 flex items-center justify-center text-[13px] tabular-nums">
              {selectMode && r.song ? (
                isSelected ? <CheckSquare2 size={16} className="text-accent" /> : <Square size={16} className="text-text-muted opacity-50" />
              ) : active ? (
                <span className={`flex items-end gap-[2px] h-3 text-accent ${isPlaying ? 'album-eq-playing' : ''}`} aria-label="Now playing">
                  <span className="album-eq-bar" /><span className="album-eq-bar" /><span className="album-eq-bar" />
                </span>
              ) : (
                <>
                  <span className={`text-text-muted ${r.song ? 'group-hover:hidden' : ''}`}>{edition ? at + 1 : r.entry.order || at + 1}</span>
                  {r.song && <Play size={12} className="hidden group-hover:block text-text-primary" fill="currentColor" />}
                </>
              )}
            </span>
            <span className={`flex-1 min-w-0 truncate text-[13px] border-b border-[var(--border)] md:border-0 h-full flex items-center ${active ? 'text-accent font-medium' : 'text-text-primary'}`} title={r.name}>
              <span className="truncate">{r.name}</span>
            </span>
            {edition && (
              <button
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => { if (selectMode) return; e.stopPropagation(); setSelectedId(edition.id) }}
                onKeyDown={(e) => e.stopPropagation()}
                title={edition.title}
                className="shrink-0 max-w-[40%] truncate text-text-muted text-[12px] hover:text-text-primary hover:underline transition-colors"
              >
                {albumsApi.editionName(edition)}
              </button>
            )}
            {r.song && !selectMode && (
              <button
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); openMenu(e.clientX, e.clientY) }}
                aria-label="More options"
                className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-accent opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 hover:bg-surface-highest transition-opacity"
              >
                <MoreHorizontal size={16} />
              </button>
            )}
            <span className="w-12 shrink-0 text-right text-text-muted text-[13px] tabular-nums">{r.seconds ? formatDuration(r.seconds) : ''}</span>
          </div>
        </li>
      )
    }

    return (
      <>
        <div className="relative">
          <header className="flex flex-col items-center text-center md:flex-row md:items-end md:text-left gap-5 md:gap-8">
            <AlbumCover url={cover} title={a.title} className="w-[min(68vw,280px)] md:w-[270px] shrink-0 rounded-xl shadow-[0_12px_40px_rgba(0,0,0,0.28)] ring-1 ring-[var(--border)]" />
            <div className="min-w-0 flex-1 md:pb-1">
              <h1 className="text-text-primary text-[22px] md:text-[28px] font-bold leading-tight">{a.title}</h1>
              <p className="text-accent text-[19px] md:text-[22px] font-medium leading-tight mt-0.5">{a.artist?.name || 'Juice WRLD'}</p>
              <p className="text-text-muted text-[11px] font-semibold tracking-wide mt-2">{meta}</p>
              {a.description && <Description key={a.id} text={a.description} className="mt-3 max-w-2xl hidden md:block" />}
              <div className="flex items-center gap-2.5 mt-5 justify-center md:justify-start">
                <button onClick={() => playAlbum(a)} disabled={playable === 0} className={`${playButton} flex-1 md:flex-none bg-surface-raised text-accent md:bg-accent md:text-white hover:opacity-90`}>
                  {waiting ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} fill="currentColor" />} Play
                </button>
                <button onClick={() => void shufflePlay(tracksOf(a))} disabled={playable === 0} className={`${playButton} flex-1 md:flex-none bg-surface-raised text-accent md:bg-accent md:text-white hover:opacity-90`}>
                  <Shuffle size={14} /> Shuffle
                </button>
                <button
                  onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setCardMenu(null); setAlbumMenu({ x: r.left, y: r.bottom + 6, scope: 'album' }) }}
                  disabled={playable === 0 && !isAdmin}
                  aria-label="More"
                  className="hidden md:flex ml-auto w-9 h-9 rounded-full bg-surface-raised text-accent items-center justify-center hover:bg-surface-overlay transition-colors disabled:opacity-40"
                >
                  <MoreHorizontal size={18} />
                </button>
              </div>
            </div>
          </header>

          {a.description && <Description key={a.id} text={a.description} className="mt-5 md:hidden" />}

          {/* Tracklist: zebra rows on desktop, hairlines on narrow windows. */}
          <ol className="mt-7 md:mt-8 -mx-2 md:mx-0">
            {rows.map((r, i) => trackRow(r, i, i, () => playAlbum(a, rows.slice(0, i).filter((x) => x.song).length)))}
          </ol>
          {rows.length === 0 && <p className="text-text-muted text-sm mt-8">No tracks listed for this album yet.</p>}

          <footer className="mt-5 text-text-muted text-[13px] leading-relaxed">
            {a.release_date && <p>{longDate(a.release_date)}</p>}
            <p>
              {rows.length} {rows.length === 1 ? 'song' : 'songs'}
              {minutes > 0 && `, ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`}
            </p>
            {a.release_date && <p>℗ {year(a)} {a.artist?.name || 'Juice WRLD'}</p>}
          </footer>

          {bonusRows.length > 0 && (
            <section className="mt-10">
              <h2 className="text-text-primary text-xl font-bold mb-3">Bonus tracks</h2>
              <ol className="-mx-2 md:mx-0">
                {bonusRows.map((r, n) => trackRow(
                  r, rows.length + n, n,
                  () => { const at = bonusRows.slice(0, n).filter((x) => x.song).length; playTrack(bonusQueue[at], bonusQueue) },
                  bonus[n].edition,
                ))}
              </ol>
            </section>
          )}

          <Shelf title="Other Versions" albums={versions} coverOf={coverOf} onOpen={(o) => setSelectedId(o.id)} onPlay={(o) => playAlbum(o)} onMenu={openCardMenu} />
          <Shelf title={`More by ${a.artist?.name || 'Juice WRLD'}`} albums={more} coverOf={coverOf} onOpen={(o) => setSelectedId(o.id)} onPlay={(o) => playAlbum(o)} onMenu={openCardMenu} />
        </div>

        {albumMenu && (
          <ContextMenu
            x={albumMenu.x}
            y={albumMenu.y}
            anchor={albumMenu.anchor}
            onClose={() => setAlbumMenu(null)}
            title={albumMenu.scope === 'selection' ? `${selectedTracks.length} ${selectedTracks.length === 1 ? 'song' : 'songs'}` : a.title}
            items={albumMenu.scope === 'selection'
              ? menuItems(selectedTracks, selectedSongIds, exitSelectMode)
              : [...menuItems(tracksOf(a), songIdsOf(a), () => undefined), ...versionItems(a)]}
          />
        )}
      </>
    )
  }

  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col">
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain relative isolate pb-dock pb-player">
        {/* Artwork tint behind the header, the way Apple Music washes the
            page top in the cover's colors. */}
        {album && coverOf(album) && (
          <div className="cover-wash pointer-events-none absolute inset-x-0 top-0 h-[460px] overflow-hidden" aria-hidden>
            <img src={coverOf(album)} alt="" className="w-full h-full object-cover scale-125 blur-[80px] opacity-25" />
          </div>
        )}
        <div ref={contentRef} className="relative px-5 md:px-8 pt-5 pb-12 max-w-[1400px] mx-auto">
          <button
            onClick={back}
            aria-label="Back"
            title="Back"
            className="relative z-10 flex items-center gap-0.5 -ml-1.5 mb-3 px-1 py-1 rounded-lg text-accent text-[15px] hover:opacity-80 transition-opacity"
          >
            <ChevronLeft size={20} />
            {album && <span>Albums</span>}
          </button>
          {album ? detail(album) : grid}
        </div>
      </div>

      {album && selectMode && (
        <div className="shrink-0 border-t border-[var(--border)] bg-surface px-4 py-2.5 flex items-center gap-2 relative z-30">
          <span className="text-sm text-text-primary font-medium flex-1 min-w-0 truncate">
            {selected.size} {selected.size === 1 ? 'song' : 'songs'} selected
          </span>
          <button onClick={selectAll} className="text-xs text-text-muted hover:text-text-primary px-2 py-1 rounded transition-colors">
            Select all
          </button>
          <button onClick={clear} className="text-xs text-text-muted hover:text-text-primary px-2 py-1 rounded transition-colors">
            Clear
          </button>
          <button
            onClick={() => { if (selectedTracks.length) { playTrack(selectedTracks[0], selectedTracks); exitSelectMode() } }}
            disabled={selectedTracks.length === 0}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-accent text-white hover:opacity-90 rounded-lg text-xs font-medium disabled:opacity-50 transition-opacity"
          >
            <Play size={12} fill="currentColor" /> Play
          </button>
          <button
            onClick={() => { selectedTracks.forEach((t) => addToQueue(t)); exitSelectMode() }}
            disabled={selectedTracks.length === 0}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-surface-overlay hover:bg-surface-raised text-text-primary rounded-lg text-xs font-medium disabled:opacity-50 transition-colors"
          >
            <ListEnd size={13} /> Add to queue
          </button>
          <button
            onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAlbumMenu({ x: r.left, y: r.bottom + 2, anchor: { top: r.top, bottom: r.bottom }, scope: 'selection' }) }}
            disabled={selectedTracks.length === 0}
            aria-label="More actions"
            title="More actions"
            className="p-1.5 rounded-lg bg-surface-overlay hover:bg-surface-raised text-text-primary disabled:opacity-50 transition-colors"
          >
            <MoreHorizontal size={15} />
          </button>
          <button onClick={exitSelectMode} className="p-1.5 rounded-lg hover:bg-surface-overlay transition-colors" title="Exit selection" aria-label="Exit selection">
            <X size={15} className="text-text-muted" />
          </button>
        </div>
      )}

      {cardMenu && cardMenuAlbum && (
        <ContextMenu
          x={cardMenu.x}
          y={cardMenu.y}
          onClose={() => setCardMenu(null)}
          title={cardMenuAlbum.title}
          items={[
            { label: 'Play', icon: Play, disabled: tracksOf(cardMenuAlbum).length === 0, onSelect: () => playAlbum(cardMenuAlbum) },
            { label: 'Shuffle', icon: Shuffle, disabled: tracksOf(cardMenuAlbum).length === 0, onSelect: () => void shufflePlay(tracksOf(cardMenuAlbum)) },
            ...menuItems(tracksOf(cardMenuAlbum), songIdsOf(cardMenuAlbum), () => undefined),
            ...versionItems(cardMenuAlbum),
          ]}
        />
      )}

      {ctxMenu && (
        <SongContextMenu
          state={ctxMenu}
          onClose={() => setCtxMenu(null)}
          canEdit={canEdit}
          onInfo={() => ctxMenu.songId != null && useStore.getState().setInfoSongId(ctxMenu.songId)}
          onPlay={() => {
            if (!album) return
            const id = ctxMenu.track.id
            const own = tracksOf(album)
            const tracks = own.some((t) => t.id === id) ? own : bonusQueue
            const at = tracks.findIndex((t) => t.id === id)
            if (at >= 0) playTrack(tracks[at], tracks)
          }}
        />
      )}
    </div>
  )
}
