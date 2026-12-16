import { useEffect, useState, useRef, useCallback, useMemo } from 'react'
import {
  Plus, Trash2, Save, Check, X, Search, Loader2, ChevronLeft, ChevronUp, ChevronDown,
  Music, Shield, AlertCircle, FolderSearch, Play, Copy, Shuffle,
} from 'lucide-react'
import { apiFetch, buildImageUrl, loadAllSongs, parseDuration, songToTrack, toSiteRelativeImageUrl } from '../lib/juicewrldApi'
import type { JWApiSong } from '../lib/juicewrldApi'
import * as albumsApi from '../lib/albumsApi'
import type { Album, Artist, AlbumSongEntry } from '../lib/albumsApi'
import { useStorePick } from '../store/useStore'
import { errorMessage, formatDuration } from '../lib/format'
import ThemedSelect from './ThemedSelect'
import ThemedDatePicker from './ThemedDatePicker'
import FilePickerModal from './FilePickerModal'

// Admin UI for the real Album catalog (GET/POST/PATCH/DELETE
// /accounts/admin/albums/), replacing the old client-side wrlddata.json
// editor. That JSON let one album carry several "editions" (Standard/Deluxe),
// each with its own cover and tracklist - the backend album object has no
// such concept, just one release_date and one flat songs[] tracklist. This
// view (and the public Wrld page reading /albums/) both work against that
// simpler flat shape now.

// ── Song path → metadata lookup ─────────────────────────────────────────────

/** Resolves a track's display name/art from its stored file path, using the
 *  same whole-catalog fetch (?all=true) the versions table uses - the album
 *  API only stores {order, path}, not full song metadata. */
function usePathIndex(): Map<string, JWApiSong> {
  const [songs, setSongs] = useState<JWApiSong[]>([])
  useEffect(() => { loadAllSongs().then(setSongs).catch(() => {}) }, [])
  return useMemo(() => new Map(songs.filter(s => s.path).map(s => [s.path as string, s])), [songs])
}

function trackLabel(path: string, song: JWApiSong | undefined): string {
  if (song) return song.name
  const base = path.split('/').pop() ?? path
  return base.replace(/\.[^.]+$/, '')
}

/** The album's own cover when it has one, else the lead track's art. */
function adminCoverUrl(coverUrl: string | undefined, songs: AlbumSongEntry[], pathIndex: Map<string, JWApiSong>): string | undefined {
  const lead = [...songs].sort((a, b) => a.order - b.order)[0]?.path
  return buildImageUrl(coverUrl) ?? buildImageUrl(lead ? pathIndex.get(lead)?.image_url : undefined)
}

/** An album page text turned into a field: no box until hover or focus. */
const FIELD = 'rounded-md -mx-1.5 px-1.5 bg-transparent outline-none border-0 transition-colors hover:bg-[var(--fill)] focus:bg-[var(--fill)] focus-visible:ring-1 focus-visible:ring-accent/40'

function longDate(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`)
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
}

// ── Song search autocomplete ───────────────────────────────────────────────

function SongSearch({ onPick, onClose }: { onPick: (s: JWApiSong) => void; onClose: () => void }): JSX.Element {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<JWApiSong[]>([])
  const [loading, setLoading] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => { inputRef.current?.focus() }, [])

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current)
    if (!q.trim()) { setResults([]); return }
    setLoading(true)
    timer.current = setTimeout(async () => {
      try {
        const d = await apiFetch<{ results: JWApiSong[] }>('/songs/', { search: q, page_size: 8 })
        setResults((d.results ?? []).filter(s => s.path))
      } catch { setResults([]) }
      setLoading(false)
    }, 320)
    return () => { if (timer.current) clearTimeout(timer.current) }
  }, [q])

  return (
    <div className="flex flex-col gap-2 animate-fade-in">
      <div className="flex items-center gap-2 bg-[var(--fill)] rounded-xl px-3.5 py-2">
        <Search size={13} className="text-[var(--text-muted)] shrink-0" />
        <input
          ref={inputRef}
          value={q}
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => { if (e.key === 'Escape') onClose() }}
          placeholder="Search songs by name…"
          className="flex-1 bg-transparent text-sm text-[var(--text-primary)] focus:outline-none placeholder:text-[var(--text-muted)]"
        />
        {loading
          ? <Loader2 size={13} className="animate-spin text-[var(--text-muted)] shrink-0" />
          : <button onClick={onClose} title="Close" className="text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"><X size={13} /></button>
        }
      </div>

      {results.length > 0 && (
        <div className="rounded-xl overflow-hidden bg-[var(--fill)] p-1">
          {results.map((s) => (
            <button
              key={s.id}
              onClick={() => { onPick(s); onClose() }}
              className="w-full text-left px-3 py-2 rounded-lg hover:bg-[var(--fill-strong)] transition-colors flex items-center gap-3"
            >
              <div className="w-7 h-7 rounded-md bg-[var(--fill)] flex items-center justify-center shrink-0 overflow-hidden">
                {buildImageUrl(s.image_url)
                  ? <img src={buildImageUrl(s.image_url)} alt="" className="w-full h-full object-cover" onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
                  : <Music size={12} className="text-[var(--text-muted)]" />
                }
              </div>
              <div className="min-w-0">
                <p className="text-sm text-[var(--text-primary)] truncate font-medium">{s.name}</p>
                <p className="text-xs text-[var(--text-muted)] truncate">{s.credited_artists} · ID {s.id}</p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Album grid card ───────────────────────────────────────────────────────────

function AlbumCard({ album, coverUrl, versionOf, onClick, onDelete }: {
  album: Album
  coverUrl: string | undefined
  /** The default version's title when this album is listed under another. */
  versionOf?: string
  onClick: () => void
  onDelete: () => void
}): JSX.Element {
  const [imgError, setImgError] = useState(false)

  return (
    <div className="group/card flex flex-col gap-2 animate-fade-in">
      <button
        onClick={onClick}
        className="relative w-full aspect-square rounded-2xl overflow-hidden bg-[var(--fill)] shadow-sm hover:shadow-xl transition-all duration-300 ring-1 ring-black/5 dark:ring-white/5 hover:scale-[1.02]"
      >
        {coverUrl && !imgError ? (
          <img src={coverUrl} alt={album.title} className="w-full h-full object-cover" onError={() => setImgError(true)} />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <Music size={32} className="text-[var(--text-muted)] opacity-30" />
          </div>
        )}
        <div className="absolute inset-0 bg-black/0 group-hover/card:bg-black/30 transition-colors duration-200 flex items-end p-3">
          <div className="opacity-0 group-hover/card:opacity-100 transition-opacity duration-200 translate-y-1 group-hover/card:translate-y-0 transition-transform">
            <ChevronLeft size={14} className="text-white rotate-180" />
          </div>
        </div>
        <button
          onClick={e => { e.stopPropagation(); onDelete() }}
          className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/60 backdrop-blur-sm text-white/70 hover:text-white hover:bg-red-500/80 flex items-center justify-center opacity-0 group-hover/card:opacity-100 transition-all duration-150"
        >
          <X size={11} />
        </button>
      </button>

      <div className="px-0.5">
        <p className="text-sm font-semibold text-[var(--text-primary)] leading-snug line-clamp-2">{album.title}</p>
        <p className="text-xs text-[var(--text-muted)] mt-0.5">
          {album.artist?.name ?? 'Unknown artist'} · {album.release_date?.slice(0, 4) ?? '—'}
        </p>
        {versionOf && <p className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">Version of {versionOf}</p>}
      </div>
    </div>
  )
}

// ── Create panel ──────────────────────────────────────────────────────────────

function CreatePanel({ artists, onCreated }: { artists: Artist[]; onCreated: (a: Album) => void }): JSX.Element {
  const [title, setTitle] = useState('')
  const [artistId, setArtistId] = useState<string>(artists[0] ? String(artists[0].id) : '')
  const [releaseDate, setReleaseDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { if (!artistId && artists[0]) setArtistId(String(artists[0].id)) }, [artists, artistId])

  const submit = async (): Promise<void> => {
    if (!title.trim() || !artistId || !releaseDate || busy) return
    setBusy(true)
    setError(null)
    try {
      const album = await albumsApi.adminCreateAlbum({
        title: title.trim(),
        artist_id: Number(artistId),
        release_date: releaseDate,
      })
      setTitle('')
      setReleaseDate('')
      onCreated(album)
    } catch (e) {
      setError(errorMessage(e, 'Could not create the album'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="glass-pane rounded-2xl p-4 space-y-3 flex flex-col justify-center">
      <p className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2"><Plus size={14} /> New album</p>
      <input
        value={title}
        onChange={e => setTitle(e.target.value)}
        placeholder="Title"
        className="w-full rounded-xl bg-[var(--fill)] px-3.5 py-2 text-sm text-[var(--text-primary)] outline-none focus:ring-1 focus:ring-accent/40"
      />
      <ThemedSelect
        value={String(artistId)}
        onChange={setArtistId}
        placeholder="Artist…"
        options={artists.map(a => ({ value: String(a.id), label: a.name }))}
        className="w-full rounded-xl bg-[var(--fill)] px-3.5 py-2 text-sm text-[var(--text-primary)] outline-none focus:ring-1 focus:ring-accent/40"
      />
      <ThemedDatePicker
        value={releaseDate}
        onChange={setReleaseDate}
        placeholder="Release date"
        className="w-full rounded-xl bg-[var(--fill)] px-3.5 py-2 text-sm text-[var(--text-primary)] outline-none focus:ring-1 focus:ring-accent/40"
      />
      {error && <p className="text-xs text-red-400 flex items-center gap-1.5"><AlertCircle size={12} />{error}</p>}
      <button
        onClick={submit}
        disabled={busy || !title.trim() || !artistId || !releaseDate}
        className="h-9 px-4 rounded-full bg-[var(--accent)] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-40 flex items-center gap-1.5 justify-center"
      >
        {busy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
        Create album
      </button>
    </div>
  )
}

// ── Album detail / edit view ───────────────────────────────────────────────────

function AlbumDetail({ album, artists, pathIndex, groupSize, onBack, backLabel = 'Albums', onSaved, onDeleted, onDuplicate }: {
  album: Album
  /** Albums in this one's version group, itself included. They share plays. */
  groupSize: number
  artists: Artist[]
  pathIndex: Map<string, JWApiSong>
  onBack: () => void
  backLabel?: string
  onSaved: (a: Album) => void
  onDeleted: () => void
  /** Makes a copy of the saved album and opens it. */
  onDuplicate: () => Promise<void>
}): JSX.Element {
  const [title, setTitle] = useState(album.title)
  const [type, setType] = useState(album.type ?? '')
  const [artistId, setArtistId] = useState(String(album.artist?.id ?? ''))
  const [releaseDate, setReleaseDate] = useState(album.release_date ?? '')
  const [description, setDescription] = useState(album.description ?? '')
  const [playCount, setPlayCount] = useState(String(album.play_count ?? 0))
  const [cover, setCover] = useState(album.cover_url ?? '')
  const [pickingCover, setPickingCover] = useState(false)
  const [songs, setSongs] = useState<AlbumSongEntry[]>([...album.songs].sort((a, b) => a.order - b.order))
  const [addingSong, setAddingSong] = useState(false)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [duplicating, setDuplicating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [imgError, setImgError] = useState(false)

  useEffect(() => {
    setTitle(album.title)
    setType(album.type ?? '')
    setArtistId(String(album.artist?.id ?? ''))
    setReleaseDate(album.release_date ?? '')
    setDescription(album.description ?? '')
    setPlayCount(String(album.play_count ?? 0))
    setCover(album.cover_url ?? '')
    setSongs([...album.songs].sort((a, b) => a.order - b.order))
    setError(null)
  }, [album])

  const initialSongsKey = useMemo(() => [...album.songs].sort((a, b) => a.order - b.order).map(s => s.path).join('|'), [album])
  const dirty = title !== album.title || type !== (album.type ?? '') || artistId !== String(album.artist?.id ?? '')
    || releaseDate !== (album.release_date ?? '') || description !== (album.description ?? '')
    || playCount !== String(album.play_count ?? 0) || cover.trim() !== (album.cover_url ?? '')
    || songs.map(s => s.path).join('|') !== initialSongsKey

  const coverUrl = adminCoverUrl(cover.trim(), songs, pathIndex)
  useEffect(() => { setImgError(false) }, [coverUrl])

  // Plays the tracklist as it stands on screen, unsaved edits included. Tracks
  // whose path no catalogue song has are skipped.
  const { playTrack, playCollection, shufflePlay, currentTrack, isPlaying } = useStorePick('playTrack', 'playCollection', 'shufflePlay', 'currentTrack', 'isPlaying')
  const rowTracks = useMemo(() => songs.map(s => {
    const song = pathIndex.get(s.path)
    return song ? songToTrack(song) : null
  }), [songs, pathIndex])
  const playable = useMemo(() => rowTracks.filter((t): t is NonNullable<typeof t> => t !== null), [rowTracks])
  const playFrom = (i: number): void => {
    const track = rowTracks[i]
    if (track) playTrack(track, playable)
  }

  const moveSong = (i: number, dir: -1 | 1): void => {
    const j = i + dir
    if (j < 0 || j >= songs.length) return
    const next = [...songs]
    ;[next[i], next[j]] = [next[j], next[i]]
    setSongs(next)
  }

  const removeSong = (i: number): void => setSongs(songs.filter((_, j) => j !== i))
  const addSong = (s: JWApiSong): void => {
    if (!s.path) return
    setSongs(prev => [...prev, { order: prev.length + 1, path: s.path as string }])
  }

  const save = async (): Promise<void> => {
    if (!title.trim() || !artistId || !releaseDate || busy) return
    setBusy(true)
    setError(null)
    try {
      const updated = await albumsApi.adminUpdateAlbum(album.id, {
        title: title.trim(),
        type: type.trim(),
        artist_id: Number(artistId),
        release_date: releaseDate,
        description,
        // The group's count (every version reads the same one). Sent only when
        // edited, so plays that came in while the editor was open aren't undone.
        ...(playCount !== String(album.play_count ?? 0) ? { play_count: Number(playCount) || 0 } : {}),
        cover_url: cover.trim(),
        songs: songs.map((s, i) => ({ order: i + 1, path: s.path })),
      })
      onSaved(updated)
    } catch (e) {
      setError(errorMessage(e, 'Could not save changes'))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (): Promise<void> => {
    if (!confirm(`Delete "${album.title}"? This can't be undone.`)) return
    setDeleting(true)
    setError(null)
    try {
      await albumsApi.adminDeleteAlbum(album.id)
      onDeleted()
    } catch (e) {
      setError(errorMessage(e, 'Could not delete this album'))
      setDeleting(false)
    }
  }

  const duplicate = async (): Promise<void> => {
    setDuplicating(true)
    setError(null)
    try {
      await onDuplicate()
    } catch (e) {
      setError(errorMessage(e, 'Could not duplicate this album'))
      setDuplicating(false)
    }
  }

  const totalSeconds = songs.reduce((n, s) => n + parseDuration(pathIndex.get(s.path)?.length), 0)
  const minutes = Math.round(totalSeconds / 60)
  const missing = pathIndex.size > 0 ? songs.length - playable.length : 0
  const canSave = dirty && !busy && !!title.trim() && !!artistId && !!releaseDate
  const playButton = 'flex items-center justify-center gap-2 h-9 px-6 rounded-lg text-[13px] font-semibold transition-[opacity,background-color] disabled:opacity-40'
  const roundButton = 'w-9 h-9 rounded-full bg-surface-raised flex items-center justify-center hover:bg-surface-overlay transition-colors disabled:opacity-40'

  // Laid out like the album page (AlbumsView), with its text turned into
  // fields that only show a fill on hover or focus.
  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col animate-fade-in">
      <div className="flex-1 min-h-0 overflow-y-auto relative isolate pb-player">
        {coverUrl && !imgError && (
          <div className="cover-wash pointer-events-none absolute inset-x-0 top-0 h-[460px] overflow-hidden" aria-hidden>
            <img src={coverUrl} alt="" className="w-full h-full object-cover scale-125 blur-[80px] opacity-25" />
          </div>
        )}
        <div className="relative px-5 md:px-8 pt-5 pb-12 max-w-[1400px] mx-auto">
          <div className="flex items-center gap-3 mb-3">
            <button
              onClick={onBack}
              className="relative z-10 flex items-center gap-0.5 -ml-1.5 px-1 py-1 rounded-lg text-accent text-[15px] hover:opacity-80 transition-opacity"
            >
              <ChevronLeft size={20} />
              <span>{backLabel}</span>
            </button>
            <span className="flex-1" />
            {dirty && <span className="text-text-muted text-[12px]">Unsaved changes</span>}
          </div>

          <header className="flex flex-col items-center text-center md:flex-row md:items-end md:text-left gap-5 md:gap-8">
            <div className="group relative w-[min(68vw,280px)] md:w-[270px] shrink-0">
              <div className="relative aspect-square overflow-hidden bg-surface-raised flex items-center justify-center rounded-xl shadow-[0_12px_40px_rgba(0,0,0,0.28)] ring-1 ring-[var(--border)]">
                {coverUrl && !imgError
                  ? <img src={coverUrl} alt={title} className="w-full h-full object-cover" onError={() => setImgError(true)} />
                  : <Music size={28} className="text-text-muted" />}
              </div>
              <span className="pointer-events-none absolute inset-0 rounded-xl bg-gradient-to-t from-black/55 via-black/0 to-black/0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-300" />
              <div className="absolute inset-x-0 bottom-3 flex items-center justify-center gap-2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-300">
                <button
                  onClick={() => setPickingCover(true)}
                  className="h-8 px-3.5 rounded-full bg-black/45 backdrop-blur-md text-white text-[12px] font-semibold flex items-center gap-1.5 hover:bg-accent transition-colors"
                >
                  <FolderSearch size={13} /> Change cover
                </button>
                {cover && (
                  <button
                    onClick={() => setCover('')}
                    title="Use the first track's art"
                    aria-label="Use the first track's art"
                    className="w-8 h-8 rounded-full bg-black/45 backdrop-blur-md text-white flex items-center justify-center hover:bg-red-500/80 transition-colors"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>

            <div className="min-w-0 flex-1 w-full md:pb-1">
              <input
                value={title}
                onChange={e => setTitle(e.target.value)}
                placeholder="Album title"
                aria-label="Title"
                className={`${FIELD} block w-full text-center md:text-left text-text-primary text-[22px] md:text-[28px] font-bold leading-tight placeholder:text-text-muted`}
              />
              <div className="flex justify-center md:justify-start mt-0.5">
                <ThemedSelect
                  value={String(artistId)}
                  onChange={setArtistId}
                  placeholder="Artist"
                  title="Artist"
                  options={artists.map(a => ({ value: String(a.id), label: a.name }))}
                  className={`${FIELD} max-w-full text-accent text-[19px] md:text-[22px] font-medium leading-tight`}
                />
              </div>
              <div className="flex items-center justify-center md:justify-start gap-1 mt-2 text-text-muted text-[11px] font-semibold tracking-wide">
                <input
                  value={type}
                  onChange={e => setType(e.target.value)}
                  placeholder="TYPE"
                  aria-label="Type"
                  title="Album, EP, Mixtape…"
                  size={Math.max(type.length, 4)}
                  className={`${FIELD} uppercase placeholder:text-text-muted`}
                />
                <span aria-hidden>·</span>
                <ThemedDatePicker
                  value={releaseDate}
                  onChange={setReleaseDate}
                  placeholder="Release date"
                  title="Release date"
                  clearable={false}
                  className={`${FIELD} uppercase`}
                />
              </div>
              <textarea
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder="Add a description"
                aria-label="Description"
                rows={1}
                className={`${FIELD} block w-full max-w-2xl mt-3 text-center md:text-left text-text-secondary text-[13px] leading-relaxed resize-none [field-sizing:content] placeholder:text-text-muted`}
              />
              <div className="flex flex-wrap items-center gap-2.5 mt-5 justify-center md:justify-start">
                <button onClick={() => playCollection(playable)} disabled={playable.length === 0} className={`${playButton} bg-accent text-white hover:opacity-90`}>
                  <Play size={14} fill="currentColor" /> Play
                </button>
                <button onClick={() => void shufflePlay(playable)} disabled={playable.length === 0} className={`${playButton} bg-accent text-white hover:opacity-90`}>
                  <Shuffle size={14} /> Shuffle
                </button>
                <span className="hidden md:block flex-1" />
                <button onClick={remove} disabled={deleting} title="Delete album" aria-label="Delete album" className={`${roundButton} text-red-400`}>
                  {deleting ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
                </button>
                <button
                  onClick={duplicate}
                  disabled={duplicating || dirty}
                  title={dirty ? 'Save or undo your changes first' : 'Make a copy, filed as a version of this album'}
                  aria-label="Duplicate album"
                  className={`${roundButton} text-accent`}
                >
                  {duplicating ? <Loader2 size={15} className="animate-spin" /> : <Copy size={15} />}
                </button>
                <button
                  onClick={save}
                  disabled={!canSave}
                  className={`${playButton} ${dirty ? 'bg-accent text-white hover:opacity-90' : 'bg-surface-raised text-text-muted'}`}
                >
                  {busy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save
                </button>
              </div>
              {error && <p className="mt-3 text-[13px] text-red-400 flex items-center justify-center md:justify-start gap-1.5"><AlertCircle size={13} />{error}</p>}
            </div>
          </header>

          <ol className="mt-7 md:mt-8 -mx-2 md:mx-0">
            {songs.map((s, i) => {
              const song = pathIndex.get(s.path)
              const track = rowTracks[i]
              const active = !!track && currentTrack?.id === track.id
              const seconds = parseDuration(song?.length)
              return (
                <li key={`${s.path}-${i}`}>
                  <div
                    role="button"
                    tabIndex={track ? 0 : -1}
                    aria-disabled={!track}
                    onClick={() => playFrom(i)}
                    onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); playFrom(i) } }}
                    title={track ? undefined : s.path}
                    className={`group flex items-center gap-3 h-11 px-2 md:px-3 md:rounded-md select-none cursor-default ${i % 2 === 0 ? 'md:bg-[color-mix(in_srgb,var(--text-primary)_4%,transparent)]' : ''} hover:bg-[var(--fill)] transition-colors`}
                  >
                    <span className="w-6 shrink-0 flex items-center justify-center text-[13px] tabular-nums">
                      {active ? (
                        <span className={`flex items-end gap-[2px] h-3 text-accent ${isPlaying ? 'album-eq-playing' : ''}`} aria-label="Now playing">
                          <span className="album-eq-bar" /><span className="album-eq-bar" /><span className="album-eq-bar" />
                        </span>
                      ) : (
                        <>
                          <span className={`text-text-muted ${track ? 'group-hover:hidden' : ''}`}>{i + 1}</span>
                          {track && <Play size={12} className="hidden group-hover:block text-text-primary" fill="currentColor" />}
                        </>
                      )}
                    </span>
                    <span className={`flex-1 min-w-0 h-full flex flex-col justify-center border-b border-[var(--border)] md:border-0 ${track ? '' : 'opacity-45'}`}>
                      <span className={`truncate text-[13px] ${active ? 'text-accent font-medium' : 'text-text-primary'}`}>{trackLabel(s.path, song)}</span>
                      {!song && pathIndex.size > 0 && <span className="truncate text-[10px] text-text-muted font-mono">{s.path}</span>}
                    </span>
                    <span className="flex items-center shrink-0 opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-within:opacity-100 transition-opacity" onClick={e => e.stopPropagation()}>
                      <button onClick={() => moveSong(i, -1)} disabled={i === 0} aria-label="Move up" className="w-7 h-7 rounded-full text-accent flex items-center justify-center hover:bg-surface-highest disabled:opacity-30"><ChevronUp size={15} /></button>
                      <button onClick={() => moveSong(i, 1)} disabled={i === songs.length - 1} aria-label="Move down" className="w-7 h-7 rounded-full text-accent flex items-center justify-center hover:bg-surface-highest disabled:opacity-30"><ChevronDown size={15} /></button>
                      <button onClick={() => removeSong(i)} aria-label="Remove from album" className="w-7 h-7 rounded-full text-text-muted flex items-center justify-center hover:text-red-400 hover:bg-red-400/10"><X size={14} /></button>
                    </span>
                    <span className="w-12 shrink-0 text-right text-text-muted text-[13px] tabular-nums">{seconds ? formatDuration(seconds) : ''}</span>
                  </div>
                </li>
              )
            })}
            <li>
              {addingSong ? (
                <div className="px-2 md:px-0 pt-2">
                  <SongSearch onPick={addSong} onClose={() => setAddingSong(false)} />
                </div>
              ) : (
                <button
                  onClick={() => setAddingSong(true)}
                  className="w-full flex items-center gap-3 h-11 px-2 md:px-3 md:rounded-md text-accent text-[13px] hover:bg-[var(--fill)] transition-colors"
                >
                  <span className="w-6 shrink-0 flex items-center justify-center"><Plus size={15} /></span>
                  Add song
                </button>
              )}
            </li>
          </ol>

          <footer className="mt-5 text-text-muted text-[13px] leading-relaxed">
            {releaseDate && <p>{longDate(releaseDate)}</p>}
            <p>
              {songs.length} {songs.length === 1 ? 'song' : 'songs'}
              {minutes > 0 && `, ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`}
              {missing > 0 && ` · ${missing} not in the catalogue`}
            </p>
            <div className="flex items-center gap-1 mt-3">
              <span className="w-16 shrink-0">Plays</span>
              <input
                type="number"
                value={playCount}
                onChange={e => setPlayCount(e.target.value)}
                aria-label="Play count"
                className={`${FIELD} w-32 text-text-primary tabular-nums`}
              />
              {groupSize > 1 && <span className="ml-2">Shared by all {groupSize} versions</span>}
            </div>
            <div className="flex items-center gap-1 mt-1">
              <span className="w-16 shrink-0">Cover</span>
              <input
                value={cover}
                onChange={e => setCover(e.target.value)}
                placeholder="First track's art · https://… or Compilation/…/cover.png"
                aria-label="Cover"
                className={`${FIELD} flex-1 min-w-0 max-w-xl text-text-primary placeholder:text-text-muted`}
              />
            </div>
          </footer>
        </div>
      </div>

      {pickingCover && (
        <FilePickerModal
          songTitle={title}
          onClose={() => setPickingCover(false)}
          onSelect={p => { setCover(toSiteRelativeImageUrl(p)); setPickingCover(false) }}
        />
      )}
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export default function AlbumsAdminView(): JSX.Element {
  const { account, setActiveView, setActiveAdminTab, setAlbumsSelectedId } = useStorePick('account', 'setActiveView', 'setActiveAdminTab', 'setAlbumsSelectedId')
  const isAdmin = !!account?.is_administrator
  const otpEnabled = !!account?.otp_enabled
  const pathIndex = usePathIndex()

  const [albums, setAlbums] = useState<Album[]>([])
  const [artists, setArtists] = useState<Artist[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Opened from an album's Edit on the Albums page: start on that album, and
  // Back goes to its page rather than this grid.
  const [fromAlbumsPage] = useState(() => albumsApi.takeAlbumEdit())
  const [selectedId, setSelectedId] = useState<number | null>(fromAlbumsPage)
  const backToAlbumsPage = (id: number | null): void => {
    // Selected id first, then the view, so /albums?id= lands in history (see AGENTS.md, Albums).
    setAlbumsSelectedId(id)
    setActiveView('albums')
  }

  const reload = useCallback(() => {
    if (!isAdmin || !otpEnabled) return
    setLoading(true)
    setError(null)
    Promise.all([albumsApi.adminFetchAlbums(), albumsApi.fetchArtists()])
      .then(([al, ar]) => {
        setAlbums(al)
        setArtists(ar)
        setSelectedId(prev => (prev != null && al.some(a => a.id === prev) ? prev : null))
      })
      .catch(e => setError(errorMessage(e, 'Failed to load albums')))
      .finally(() => setLoading(false))
  }, [isAdmin, otpEnabled])

  useEffect(() => { reload() }, [reload])

  if (!isAdmin) return (
    <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center">
      <Shield size={28} className="text-text-muted" />
      <p className="text-text-primary font-semibold text-sm">Administrator access required</p>
      <button onClick={() => setActiveView('api-tracker')} className="text-xs text-accent hover:underline">Go back</button>
    </div>
  )

  if (!otpEnabled) return (
    <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center">
      <Shield size={28} className="text-text-muted" />
      <p className="text-text-primary font-semibold text-sm">Two-factor authentication required</p>
      <p className="text-xs text-text-muted max-w-xs">Album management needs 2FA enabled on your account. Opening Admin walks you through setting it up.</p>
      <button
        onClick={() => { setActiveAdminTab('proposals'); setActiveView('admin') }}
        className="text-xs text-accent hover:underline"
      >Set up 2FA</button>
    </div>
  )

  const selectedAlbum = selectedId !== null ? albums.find(a => a.id === selectedId) ?? null : null

  if (selectedAlbum) {
    return (
      <AlbumDetail
        key={selectedAlbum.id}
        album={selectedAlbum}
        artists={artists}
        pathIndex={pathIndex}
        onBack={() => (fromAlbumsPage != null ? backToAlbumsPage(selectedAlbum.id) : setSelectedId(null))}
        groupSize={albums.filter(a => albumsApi.albumGroupId(a) === albumsApi.albumGroupId(selectedAlbum)).length}
        backLabel={fromAlbumsPage != null ? 'Back' : undefined}
        onSaved={updated => setAlbums(prev => prev.map(a => a.id === updated.id
          ? updated
          // Versions share one play count, so the others follow the saved one.
          : albumsApi.albumGroupId(a) === albumsApi.albumGroupId(updated) ? { ...a, play_count: updated.play_count } : a))}
        onDeleted={() => { if (fromAlbumsPage != null) { backToAlbumsPage(null); return } reload(); setSelectedId(null) }}
        onDuplicate={async () => {
          const copy = await albumsApi.duplicateAlbum(selectedAlbum, albums)
          setAlbums(prev => [...prev, copy])
          setSelectedId(copy.id)
        }}
      />
    )
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="flex items-center justify-between px-5 md:px-8 pt-6 pb-3 shrink-0">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight leading-tight text-[var(--text-primary)]">Albums</h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">{albums.length} albums</p>
        </div>
        {loading && <Loader2 size={16} className="animate-spin text-[var(--text-muted)]" />}
      </div>

      {error && (
        <div className="mx-5 md:mx-8 mt-3 flex items-start gap-2 px-4 py-3 rounded-2xl bg-red-500/10 text-red-400 text-xs shrink-0">
          <AlertCircle size={13} className="shrink-0 mt-0.5" /> {error}
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-5 md:px-8 pt-3 pb-player">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5 md:gap-6">
          {albums.map(album => (
              <AlbumCard
                key={album.id}
                album={album}
                coverUrl={adminCoverUrl(album.cover_url, album.songs, pathIndex)}
                versionOf={album.edition_of != null ? albums.find(a => a.id === album.edition_of)?.title : undefined}
                onClick={() => setSelectedId(album.id)}
                onDelete={async () => {
                  if (!confirm(`Delete "${album.title}"? This can't be undone.`)) return
                  try {
                    await albumsApi.adminDeleteAlbum(album.id)
                    // Its versions become defaults of their own.
                    setAlbums(prev => prev.filter(a => a.id !== album.id).map(a => a.edition_of === album.id ? { ...a, edition_of: null } : a))
                  } catch (e) {
                    setError(errorMessage(e, 'Could not delete this album'))
                  }
                }}
              />
          ))}

          <CreatePanel artists={artists} onCreated={album => { setAlbums(prev => [...prev, album]); setSelectedId(album.id) }} />
        </div>
      </div>
    </div>
  )
}
