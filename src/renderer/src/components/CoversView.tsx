import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, Image as ImageIcon, Loader2, Search, X } from 'lucide-react'
import { useStorePick } from '../store/useStore'
import CoverCard, { useCanFixCovers, useCoverMenu } from './CoverCard'
import { GlassSegmented } from './GlassSegmented'
import { GLASS_SEARCH, GLASS_SEARCH_WRAP, glassPillButton } from './glassControls'
import { FallbackImg } from './ProgressiveCover'
import { useGridMetrics } from '../hooks/useGridMetrics'
import { useVirtualWindowEl } from '../hooks/useVirtualWindow'
import { isAbortError } from '../lib/apiClient'
import { ELECTRON_TITLEBAR_CLEARANCE_Y, IS_ELECTRON } from '../lib/platform'
import {
  coverArtistLabel, coverThumbSources, getCoverArtists, getCovers,
  type CoverArtists, type CoverQuery, type CoverSort, type GalleryCover,
} from '../lib/coverGalleryApi'
import { onCoverChange, openCover, withCover } from '../lib/coverViewer'

// Covers (/covers): every image under Cover Arts/ in Files, fan-made and
// official, indexed and matched to songs by the backend
// (docs/38-cover-gallery.md). Filter by artist (the chips) or search by song;
// each card opens the cover viewer, where it can be downloaded full size or
// used as the song's own cover. Cards load the server's thumbnail only. The
// grid is windowed by row, and pages of 60 load as it nears the end.

const PAGE_SIZE = 60
const GRID_COLUMNS = 'repeat(auto-fill, minmax(9.5rem, 1fr))'

type GridQuery = Omit<CoverQuery, 'page' | 'pageSize' | 'signal'>

/** Pages of one query, loaded on demand, with song fixes applied live. */
function useCoverPages(query: GridQuery): {
  list: GalleryCover[]
  count: number
  loading: boolean
  error: string
  loadMore: () => void
  retry: () => void
} {
  const key = JSON.stringify(query)
  const [list, setList] = useState<GalleryCover[]>([])
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(0)
  const [hasMore, setHasMore] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const ctrl = useRef<AbortController | null>(null)

  const load = useCallback((nextPage: number) => {
    ctrl.current?.abort()
    const c = new AbortController()
    ctrl.current = c
    setLoading(true)
    setError('')
    getCovers({ ...JSON.parse(key), page: nextPage, pageSize: PAGE_SIZE, signal: c.signal })
      .then((res) => {
        if (c.signal.aborted) return
        setList((prev) => (nextPage === 1 ? res.results : [...prev, ...res.results.filter((x) => !prev.some((p) => p.id === x.id))]))
        setCount(res.count)
        setPage(nextPage)
        setHasMore(!!res.next)
      })
      .catch((err) => {
        if (isAbortError(err) || c.signal.aborted) return
        setError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => { if (!c.signal.aborted) setLoading(false) })
  }, [key])

  useEffect(() => {
    setList([])
    setCount(0)
    setPage(0)
    setHasMore(true)
    load(1)
    return () => ctrl.current?.abort()
  }, [load])

  useEffect(() => onCoverChange((c) => setList((prev) => withCover(prev, c))), [])

  const loadMore = useCallback(() => {
    if (!loading && hasMore && !error && page > 0) load(page + 1)
  }, [loading, hasMore, error, page, load])

  return { list, count, loading, error, loadMore, retry: () => load(Math.max(1, page + (list.length ? 1 : 0))) }
}

function CoverGrid({ scrollEl, query, empty }: { scrollEl: HTMLElement | null; query: GridQuery; empty: string }): JSX.Element {
  const { list, count, loading, error, loadMore, retry } = useCoverPages(query)
  const menu = useCoverMenu()
  const [wrapEl, setWrapEl] = useState<HTMLDivElement | null>(null)
  const [gridEl, setGridEl] = useState<HTMLDivElement | null>(null)
  const { cols, stride } = useGridMetrics(gridEl, 200)
  const rows = Math.ceil(list.length / cols)
  const { start, end, totalHeight } = useVirtualWindowEl(scrollEl, wrapEl, rows, stride, 2, 2)

  useEffect(() => {
    if (rows > 0 && end >= rows - 2) loadMore()
  }, [end, rows, loadMore])

  if (error && list.length === 0) {
    return (
      <div className="text-center py-16">
        <p className="text-text-muted text-sm mb-3">Couldn't load covers: {error}</p>
        <button onClick={retry} className={glassPillButton(false)}>Try again</button>
      </div>
    )
  }
  if (loading && list.length === 0) {
    return <div className="flex items-center gap-2 text-text-muted h-40 justify-center"><Loader2 size={18} className="animate-spin" /><span className="text-sm">Loading…</span></div>
  }
  if (list.length === 0) return <p className="text-text-muted text-sm py-10 text-center">{empty}</p>

  return (
    <>
      <p className="text-text-muted text-xs mb-2">{count.toLocaleString()} {count === 1 ? 'cover' : 'covers'}</p>
      <div ref={setWrapEl} className="relative" style={{ height: totalHeight }}>
        <div
          ref={setGridEl}
          className="grid gap-x-3 gap-y-4 absolute left-0 right-0"
          style={{ gridTemplateColumns: GRID_COLUMNS, top: start * stride }}
        >
          {list.slice(start * cols, end * cols).map((c, i) => {
            const idx = start * cols + i
            return <CoverCard key={c.id} cover={c} onView={() => openCover(list, idx)} onMenu={menu.open} />
          })}
        </div>
      </div>
      {loading && <div className="flex justify-center py-4"><Loader2 size={16} className="animate-spin text-text-muted" /></div>}
      {error && <div className="flex justify-center py-4"><button onClick={retry} className={glassPillButton(false)}>Couldn't load more. Try again</button></div>}
      {menu.element}
    </>
  )
}

/** The artist chips: a sideways-scrolling row, each with its count and one
 *  of its covers. */
function ArtistChips({ artists, value, onChange }: { artists: CoverArtists | null; value: string; onChange: (artist: string) => void }): JSX.Element {
  const chip = (on: boolean): string =>
    `shrink-0 inline-flex items-center gap-1.5 h-8 pl-1 pr-3 rounded-full text-xs transition-colors ${
      on ? 'bg-[var(--accent)] text-white' : 'bg-[var(--fill)] text-text-secondary hover:text-text-primary hover:bg-[var(--fill-strong)]'
    }`
  return (
    <div className="flex gap-1.5 overflow-x-auto pb-1 mb-4 -mx-1 px-1" data-native-wheel>
      <button onClick={() => onChange('')} className={`${chip(!value)} pl-3`}>
        All{artists ? <span className="opacity-70 tabular-nums">{artists.total.toLocaleString()}</span> : null}
      </button>
      {(artists?.artists ?? []).map((a) => (
        <button key={a.artist} onClick={() => onChange(value === a.artist ? '' : a.artist)} className={chip(value === a.artist)} title={`Covers by ${coverArtistLabel(a.artist)}`}>
          <span className="w-6 h-6 rounded-full overflow-hidden bg-[var(--fill-strong)] shrink-0">
            {a.sample && <FallbackImg sources={coverThumbSources(a.sample)} lazy className="w-full h-full object-cover" />}
          </span>
          {coverArtistLabel(a.artist)}
          <span className="opacity-70 tabular-nums">{a.count.toLocaleString()}</span>
        </button>
      ))}
      {!artists && <span className="h-8 flex items-center text-text-muted"><Loader2 size={14} className="animate-spin" /></span>}
    </div>
  )
}

export default function CoversView(): JSX.Element {
  const { setActiveView, previousView, appMenuPosition } = useStorePick('setActiveView', 'previousView', 'appMenuPosition')
  const canFix = useCanFixCovers()
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null)
  const [artists, setArtists] = useState<CoverArtists | null>(null)
  const [query, setQuery] = useState('')
  const [q, setQ] = useState('')
  const [artist, setArtist] = useState('')
  const [sort, setSort] = useState<CoverSort>('az')
  const [unmatched, setUnmatched] = useState(false)
  const backView = previousView && previousView !== 'covers' ? previousView : 'home'

  useEffect(() => {
    const c = new AbortController()
    getCoverArtists(c.signal).then(setArtists).catch(() => {})
    return () => c.abort()
  }, [])
  useEffect(() => {
    const t = setTimeout(() => setQ(query), 250)
    return () => clearTimeout(t)
  }, [query])
  useEffect(() => { scrollEl?.scrollTo({ top: 0 }) }, [artist, scrollEl])

  const gridQuery: GridQuery = { q, sort, artist: artist || undefined, matched: unmatched ? false : undefined }

  return (
    <div ref={setScrollEl} className="flex-1 min-h-0 overflow-y-auto pb-player">
      <div
        className="w-full max-w-6xl mx-auto px-4 md:px-6 pb-12"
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
          <ImageIcon size={20} className="text-text-secondary shrink-0" />
          <h1 className="text-text-primary text-xl font-bold">Covers</h1>
        </div>
        <p className="text-text-muted text-sm mb-4">
          Cover art from the archive, fan-made and official. Open one to download it or use it as the song's cover.
        </p>

        <ArtistChips artists={artists} value={artist} onChange={setArtist} />

        <div className="flex flex-wrap items-center gap-2 mb-4">
          <div className={`${GLASS_SEARCH_WRAP} flex-1 min-w-[12rem]`}>
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={artist ? `Search covers by ${coverArtistLabel(artist)}` : 'Search songs or artists'}
              aria-label="Search covers"
              className={`${GLASS_SEARCH} pl-9 pr-9`}
            />
            {query && (
              <button onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-text-muted hover:text-text-primary">
                <X size={14} />
              </button>
            )}
          </div>
          <GlassSegmented<CoverSort>
            ariaLabel="Sort"
            value={sort}
            onChange={setSort}
            options={[{ value: 'az', label: 'A-Z' }, { value: 'new', label: 'Newest' }, { value: 'artist', label: 'By artist' }]}
          />
          {canFix && (artists?.unmatched ?? 0) > 0 && (
            <button onClick={() => setUnmatched((v) => !v)} className={glassPillButton(unmatched)} title="Covers the index couldn't match to a song">
              No song ({artists!.unmatched.toLocaleString()})
            </button>
          )}
        </div>

        <CoverGrid
          key={JSON.stringify(gridQuery)}
          scrollEl={scrollEl}
          query={gridQuery}
          empty={q ? 'Nothing matches that search.' : unmatched ? 'Every cover has a song.' : 'No covers here yet.'}
        />
      </div>
    </div>
  )
}
