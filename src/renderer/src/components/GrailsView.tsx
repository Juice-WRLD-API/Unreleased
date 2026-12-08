import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, Loader2, Music2, Play, Search, Trophy, X } from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import { useGrailsStore, type GrailsTab } from '../store/grailsStore'
import {
  fetchGrails, grailRowSongIds, isGrailGroup,
  type GrailGroupMode, type GrailRow, type GrailSong, type GrailSort,
} from '../lib/grailsApi'
import { buildImageUrl, CATEGORY_LABELS, getSongById, songToTrack } from '../lib/juicewrldApi'
import { listEras, loadEraFullNames } from '../lib/eras'
import { isAbortError } from '../lib/apiClient'
import { ELECTRON_TITLEBAR_CLEARANCE_Y, IS_ELECTRON } from '../lib/platform'
import { showAppToast } from '../lib/appToast'
import { GlassSegmented } from './GlassSegmented'
import { GLASS_SEARCH, GLASS_SEARCH_WRAP, glassPillButton } from './glassControls'
import { FallbackImg } from './ProgressiveCover'
import ThemedSelect from './ThemedSelect'
import GrailButton from './GrailButton'

// Grails (/grails): the unsurfaced songs fans want most, ranked by how many
// people grail them, plus your own list. Backend docs/29-grails.md.

const PAGE_SIZE = 50

const openInfo = (songId: number): void => useStore.getState().setInfoSongId(songId)

async function playGrail(song: GrailSong): Promise<void> {
  try {
    const track = songToTrack(await getSongById(song.id))
    useStore.getState().playTrack(track, [track])
  } catch (err) {
    showAppToast(`Couldn't play ${song.name}: ${err instanceof Error ? err.message : String(err)}`)
  }
}

function Cover({ url, size = 44 }: { url: string; size?: number }): JSX.Element {
  const src = buildImageUrl(url)
  return (
    <div className="shrink-0 rounded-lg overflow-hidden bg-[var(--fill)] flex items-center justify-center" style={{ width: size, height: size }}>
      {src ? <FallbackImg sources={[src]} lazy className="w-full h-full object-cover" /> : <Music2 size={size * 0.4} className="text-text-muted opacity-40" />}
    </div>
  )
}

/** The count with your own toggle laid over it: the ranking is cached for
 *  ~90 s, so a fresh grail moves the number here straight away. */
function useLiveCount(row: GrailRow): { count: number; mine: boolean } {
  const ids = grailRowSongIds(row)
  const mine = useGrailsStore((s) => ids.some((id) => !!s.grailed[id]))
  const loaded = useGrailsStore((s) => s.mineLoaded)
  const was = !!row.grailed
  if (!loaded || mine === was) return { count: row.grail_count, mine: loaded ? mine : was }
  return { count: Math.max(0, row.grail_count + (mine ? 1 : -1)), mine }
}

function VersionLine({ v }: { v: GrailSong }): JSX.Element {
  const { count } = useLiveCount(v)
  return (
    <div className="flex items-center gap-3 pl-[3.75rem] pr-2 py-1.5 rounded-lg hover:bg-[var(--fill)] transition-colors">
      <button onClick={() => openInfo(v.id)} className="min-w-0 flex-1 text-left">
        <p className="text-text-primary text-xs font-medium truncate">{v.name}{v.version_title ? <span className="text-text-muted"> · {v.version_title}</span> : null}</p>
      </button>
      <span className="text-text-muted text-xs tabular-nums shrink-0">{count.toLocaleString()}</span>
      <GrailButton songId={v.id} category={v.category} size={14} />
    </div>
  )
}

function RankRow({ row, showRank }: { row: GrailRow; showRank: boolean }): JSX.Element {
  const [open, setOpen] = useState(false)
  const { count } = useLiveCount(row)
  const group = isGrailGroup(row) ? row : null
  const lead = group ? group.song : (row as GrailSong)
  const versions = group?.versions ?? []
  return (
    <div className="glass-card relative rounded-xl">
      <div className="group flex items-center gap-3 px-2 py-2">
        <span className="w-7 text-center text-xs font-semibold text-text-muted tabular-nums shrink-0">
          {showRank && row.rank ? row.rank : ''}
        </span>
        <button onClick={() => openInfo(lead.id)} className="flex items-center gap-3 min-w-0 flex-1 text-left" title="Song info">
          <Cover url={row.image_url} />
          <div className="min-w-0">
            <p className="text-text-primary text-sm font-medium truncate">
              {row.name}
              {!group && lead.version_title ? <span className="text-text-muted font-normal"> · {lead.version_title}</span> : null}
            </p>
            <p className="text-text-muted text-xs truncate">
              {row.era?.name || 'Unknown era'}
              {versions.length > 1 ? ` · ${versions.length} versions` : ''}
            </p>
          </div>
        </button>
        {versions.length > 1 && (
          <button
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            title={open ? 'Hide versions' : 'Show versions'}
            className="p-1.5 rounded-full text-text-muted hover:text-text-primary transition-colors shrink-0"
          >
            <ChevronDown size={15} className={`transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
          </button>
        )}
        <div className="flex flex-col items-end shrink-0 w-14">
          <span className="text-text-primary text-sm font-semibold tabular-nums">{count.toLocaleString()}</span>
          <span className="text-text-muted text-[10px]">{count === 1 ? 'grail' : 'grails'}</span>
        </div>
        {/* A folded row's trophy grails the leading version; the others are
            in the version list. */}
        <GrailButton songId={lead.id} category={lead.category} size={16} />
      </div>
      {open && versions.length > 1 && (
        <div className="pb-2">
          {versions.map((v) => <VersionLine key={v.id} v={v} />)}
        </div>
      )}
    </div>
  )
}

function MineRow({ song }: { song: GrailSong }): JSX.Element {
  const count = useGrailsStore((s) => s.counts[song.id] ?? song.grail_count)
  const surfaced = song.category !== 'unsurfaced'
  const canPlay = surfaced && !!song.path
  return (
    <div className="glass-card relative rounded-xl">
      <div className="flex items-center gap-3 px-2 py-2">
        <button onClick={() => openInfo(song.id)} className="flex items-center gap-3 min-w-0 flex-1 text-left" title="Song info">
          <Cover url={song.image_url} />
          <div className="min-w-0">
            <p className="text-text-primary text-sm font-medium truncate">
              {song.name}{song.version_title ? <span className="text-text-muted font-normal"> · {song.version_title}</span> : null}
            </p>
            <p className="text-text-muted text-xs truncate">
              {song.era?.name || 'Unknown era'}
              {surfaced ? ` · Surfaced (${CATEGORY_LABELS[song.category] ?? song.category})` : ''}
            </p>
          </div>
        </button>
        {canPlay && (
          <button onClick={() => void playGrail(song)} title={`Play ${song.name}`} className="p-1.5 rounded-full text-text-muted hover:text-text-primary transition-colors shrink-0">
            <Play size={15} fill="currentColor" />
          </button>
        )}
        <span className="text-text-muted text-xs tabular-nums shrink-0 w-10 text-right">{count.toLocaleString()}</span>
        {surfaced ? (
          // Leaked songs can't be grailed again, only cleared from the list.
          <button
            onClick={() => void useGrailsStore.getState().toggle(song.id, false)}
            title="Remove from your grails"
            aria-label="Remove from your grails"
            className="p-1.5 rounded-full text-text-muted hover:text-text-primary transition-colors shrink-0"
          >
            <X size={15} />
          </button>
        ) : (
          <GrailButton songId={song.id} category={song.category} size={16} />
        )}
      </div>
    </div>
  )
}

function MostWanted(): JSX.Element {
  const [sort, setSort] = useState<GrailSort>('top')
  const [group, setGroup] = useState<GrailGroupMode>('song')
  const [era, setEra] = useState('')
  const [query, setQuery] = useState('')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<GrailRow[]>([])
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)
  const [count, setCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [eras, setEras] = useState(() => listEras())
  const ctrl = useRef<AbortController | null>(null)

  useEffect(() => { loadEraFullNames().then(() => setEras(listEras()), () => setEras(listEras())) }, [])
  useEffect(() => {
    const t = setTimeout(() => setQ(query), 250)
    return () => clearTimeout(t)
  }, [query])

  const load = (nextPage: number): void => {
    ctrl.current?.abort()
    const c = new AbortController()
    ctrl.current = c
    setLoading(true)
    setError('')
    fetchGrails({ sort, group, era, q, page: nextPage, pageSize: PAGE_SIZE, signal: c.signal })
      .then((res) => {
        if (c.signal.aborted) return
        setRows((prev) => (nextPage === 1 ? res.results : [...prev, ...res.results]))
        setPage(res.page)
        setPages(res.pages)
        setCount(res.count)
      })
      .catch((err) => {
        if (isAbortError(err) || c.signal.aborted) return
        setError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => { if (!c.signal.aborted) setLoading(false) })
  }

  useEffect(() => {
    load(1)
    return () => ctrl.current?.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort, group, era, q])

  const eraOptions = useMemo(
    () => [{ value: '', label: 'All eras' }, ...eras.map((e) => ({ value: e.name, label: e.name }))],
    [eras],
  )

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className={`${GLASS_SEARCH_WRAP} flex-1 min-w-[12rem]`}>
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search unsurfaced songs"
            aria-label="Search unsurfaced songs"
            className={`${GLASS_SEARCH} pl-9 pr-9`}
          />
          {query && (
            <button onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-text-muted hover:text-text-primary">
              <X size={14} />
            </button>
          )}
        </div>
        <ThemedSelect value={era} onChange={setEra} options={eraOptions} className={`${glassPillButton(!!era)} min-w-[8rem] justify-between`} title="Era" />
        <GlassSegmented<GrailSort>
          ariaLabel="Sort"
          value={sort}
          onChange={setSort}
          options={[{ value: 'top', label: 'Most wanted' }, { value: 'az', label: 'A–Z' }]}
        />
        <GlassSegmented<GrailGroupMode>
          ariaLabel="Group versions"
          value={group}
          onChange={setGroup}
          options={[
            { value: 'song', label: 'Songs', title: 'Versions of one song count as one row' },
            { value: 'version', label: 'Versions', title: 'Every version on its own' },
          ]}
        />
      </div>

      {error && rows.length === 0 ? (
        <div className="text-center py-16">
          <p className="text-text-muted text-sm mb-3">Couldn't load the ranking: {error}</p>
          <button onClick={() => load(1)} className={glassPillButton(false)}>Try again</button>
        </div>
      ) : loading && rows.length === 0 ? (
        <div className="flex items-center gap-2 text-text-muted h-40 justify-center">
          <Loader2 size={18} className="animate-spin" /><span className="text-sm">Loading…</span>
        </div>
      ) : rows.length === 0 ? (
        <p className="text-text-muted text-sm py-10 text-center">No unsurfaced songs match.</p>
      ) : (
        <>
          <p className="text-text-muted text-xs mb-2">{count.toLocaleString()} {count === 1 ? 'song' : 'songs'}</p>
          <div className="space-y-1.5">
            {rows.map((r) => <RankRow key={`${group}-${r.id}`} row={r} showRank={sort === 'top'} />)}
          </div>
          {page < pages && (
            <div className="flex justify-center mt-4">
              <button onClick={() => load(page + 1)} disabled={loading} className={glassPillButton(false)}>
                {loading ? <Loader2 size={14} className="animate-spin" /> : null} Load more
              </button>
            </div>
          )}
        </>
      )}
    </>
  )
}

function Yours(): JSX.Element {
  const mine = useGrailsStore((s) => s.mine)
  const loaded = useGrailsStore((s) => s.mineLoaded)
  const loading = useGrailsStore((s) => s.mineLoading)
  const account = useStore((s) => s.account)
  useEffect(() => { void useGrailsStore.getState().loadMine(true) }, [])

  if (!loaded && loading) {
    return (
      <div className="flex items-center gap-2 text-text-muted h-40 justify-center">
        <Loader2 size={18} className="animate-spin" /><span className="text-sm">Loading…</span>
      </div>
    )
  }
  if (mine.length === 0) {
    return (
      <div className="text-center py-14 px-6">
        <Trophy size={36} className="text-text-muted mx-auto mb-3 opacity-60" />
        <p className="text-text-primary text-sm font-medium mb-1">No grails yet</p>
        <p className="text-text-muted text-sm max-w-sm mx-auto">
          Tap the trophy on an unsurfaced song to mark it as one you want most.
          {!account && ' Grails you make signed out move to your account when you sign in.'}
        </p>
      </div>
    )
  }
  return (
    <>
      <p className="text-text-muted text-xs mb-2">
        {mine.length.toLocaleString()} {mine.length === 1 ? 'grail' : 'grails'}
        {!account && ' · on this device until you sign in'}
      </p>
      <div className="space-y-1.5">
        {mine.map((s) => <MineRow key={s.id} song={s} />)}
      </div>
    </>
  )
}

export default function GrailsView(): JSX.Element {
  const { setActiveView, previousView, appMenuPosition } = useStorePick('setActiveView', 'previousView', 'appMenuPosition')
  const tab = useGrailsStore((s) => s.tab)
  const setTab = useGrailsStore((s) => s.setTab)
  const backView = previousView && previousView !== 'grails' ? previousView : 'home'

  return (
    <div className="flex-1 min-h-0 overflow-y-auto pb-player">
      <div
        className="w-full max-w-3xl mx-auto px-4 md:px-6 pb-12"
        style={{ paddingTop: IS_ELECTRON && appMenuPosition !== 'title-bar' ? ELECTRON_TITLEBAR_CLEARANCE_Y : 24 }}
      >
        <div className="flex items-center gap-3 mb-1">
          <button
            onClick={() => setActiveView(backView)}
            title="Back"
            aria-label="Back"
            className="p-1 -ml-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-overlay transition-colors shrink-0"
          >
            <ChevronLeft size={18} />
          </button>
          <Trophy size={20} className="text-amber-300 shrink-0" />
          <h1 className="text-text-primary text-xl font-bold">Grails</h1>
        </div>
        <p className="text-text-muted text-sm mb-4">The unsurfaced songs fans want most. Grail the ones you're waiting on.</p>
        <GlassSegmented<GrailsTab>
          className="mb-4"
          ariaLabel="Grails"
          value={tab}
          onChange={setTab}
          options={[{ value: 'top', label: 'Most wanted' }, { value: 'mine', label: 'Yours' }]}
        />
        {tab === 'mine' ? <Yours /> : <MostWanted />}
      </div>
    </div>
  )
}
