import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { SkeletonCards } from './Skeletons'
import { ChevronRight, Film, Loader2, Search, X } from 'lucide-react'
import { useStorePick } from '../store/useStore'
import { PageHeader } from './PageHeader'
import SnippetCard, { useCanFixSnippets, useSnippetMenu } from './SnippetCard'
import { GlassSegmented } from './GlassSegmented'
import { GLASS_SEARCH, GLASS_SEARCH_WRAP, glassPillButton } from './glassControls'
import ThemedSelect from './ThemedSelect'
import { useGridMetrics } from '../hooks/useGridMetrics'
import { useVirtualWindowEl } from '../hooks/useVirtualWindow'
import { isAbortError, lastThenFresh } from '../lib/apiClient'
import { useIsMobile } from '../hooks/useIsMobile'
import {
  getSnippetFolders, getSnippets, SNIPPET_KIND_LABELS, snippetFolderLabel,
  type Snippet, type SnippetFolders, type SnippetKind, type SnippetQuery, type SnippetSort,
  type SnippetPage,
} from '../lib/snippetsApi'
import { onSnippetChange, openSnippet, withSnippet } from '../lib/snippetViewer'
import { useKept, useOnChange } from '../hooks/useKept'

// Snippets (/snippets) and Footage (/snippets/footage): the videos under
// Snippets/ and Footage/ in Files, indexed and matched to songs by the
// backend (docs/47-snippets.md). Cards show a poster frame the server cuts;
// a <video> only exists once the viewer opens one. The grid is windowed by
// row, and pages of 48 load as it nears the end.

const PAGE_SIZE = 48
const GRID_COLUMNS = 'repeat(auto-fill, minmax(10.5rem, 1fr))'
// Phones: two a row, whatever the width.
const GRID_COLUMNS_PHONE = 'repeat(2, minmax(0, 1fr))'

// Footage sections, in the order the page shows them.
const FOOTAGE_KINDS: SnippetKind[] = ['freestyle', 'instagram_live', 'studio', 'interview', 'concert', 'music_video', 'other']
const FOOTAGE_SECTION: Partial<Record<SnippetKind, string>> = {
  freestyle: 'Freestyles',
  instagram_live: 'Instagram lives',
  studio: 'Studio sessions',
  interview: 'Interviews',
  concert: 'Shows',
  music_video: 'Official videos',
  other: 'Other clips',
}

/** Pages of one query, loaded on demand, with fixes applied live. */
function useSnippetPages(query: Omit<SnippetQuery, 'page' | 'pageSize' | 'signal'>, enabled = true): {
  list: Snippet[]
  count: number
  loading: boolean
  error: string
  loadMore: () => void
  retry: () => void
} {
  const key = JSON.stringify(query)
  const [list, setList] = useKept<Snippet[]>('snippets.list', [])
  // What the list on hand is for, so coming back to it doesn't load it again.
  const [loaded, setLoaded] = useKept('snippets.loaded', '')
  const [count, setCount] = useKept('snippets.count', 0)
  const [page, setPage] = useKept('snippets.page', 0)
  const [hasMore, setHasMore] = useKept('snippets.hasMore', true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const ctrl = useRef<AbortController | null>(null)

  const load = useCallback((nextPage: number) => {
    ctrl.current?.abort()
    const c = new AbortController()
    ctrl.current = c
    setLoading(true)
    setError('')
    const fetchPage = (signal?: AbortSignal): Promise<SnippetPage> => getSnippets({ ...JSON.parse(key), page: nextPage, pageSize: PAGE_SIZE, signal })
    const show = (res: SnippetPage): void => {
      if (c.signal.aborted) return
      setList((prev) => (nextPage === 1 ? res.results : [...prev, ...res.results.filter((s) => !prev.some((p) => p.id === s.id))]))
      setCount(res.count)
      setPage(nextPage)
      setHasMore(!!res.next)
      setLoaded(key)
    }
    ;(nextPage === 1 ? lastThenFresh(fetchPage, c.signal, show, !!JSON.parse(key).q) : fetchPage(c.signal).then(show))
      .catch((err) => {
        if (isAbortError(err) || c.signal.aborted) return
        setError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => { if (!c.signal.aborted) setLoading(false) })
  }, [key, setCount, setHasMore, setList, setLoaded, setPage])

  useEffect(() => {
    if (enabled && loaded === key) return
    setList([])
    setCount(0)
    setPage(0)
    setHasMore(true)
    if (enabled) load(1)
    else ctrl.current?.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, enabled])
  useEffect(() => () => ctrl.current?.abort(), [])

  useEffect(() => onSnippetChange((s) => setList((prev) => withSnippet(prev, s))), [])

  const loadMore = useCallback(() => {
    if (!loading && hasMore && !error && page > 0) load(page + 1)
  }, [loading, hasMore, error, page, load])

  return { list, count, loading, error, loadMore, retry: () => load(Math.max(1, page + (list.length ? 1 : 0))) }
}

function SnippetGrid({ scrollEl, query, empty }: {
  scrollEl: HTMLElement | null
  query: Omit<SnippetQuery, 'page' | 'pageSize' | 'signal'>
  empty: string
}): JSX.Element {
  const { list, count, loading, error, loadMore, retry } = useSnippetPages(query)
  const menu = useSnippetMenu()
  const columns = useIsMobile() ? GRID_COLUMNS_PHONE : GRID_COLUMNS
  // The cards skip rendering while the grid scrolls, so what they get must stay the same.
  const listRef = useRef(list)
  listRef.current = list
  const view = useCallback((it: Snippet): void => openSnippet(listRef.current, listRef.current.indexOf(it)), [])
  const [wrapEl, setWrapEl] = useState<HTMLDivElement | null>(null)
  const [gridEl, setGridEl] = useState<HTMLDivElement | null>(null)
  const { cols, stride } = useGridMetrics(gridEl, 180)
  const rows = Math.ceil(list.length / cols)
  const { start, end, totalHeight } = useVirtualWindowEl(scrollEl, wrapEl, rows, stride, 2, 2)

  // Near the last loaded row: fetch the next page.
  useEffect(() => {
    if (rows > 0 && end >= rows - 2) loadMore()
  }, [end, rows, loadMore])

  if (error && list.length === 0) {
    return (
      <div className="text-center py-16">
        <p className="text-text-muted text-sm mb-3">Couldn't load snippets: {error}</p>
        <button onClick={retry} className={glassPillButton(false)}>Try again</button>
      </div>
    )
  }
  if (loading && list.length === 0) {
    return <SkeletonCards min="240px" height={190} />
  }
  if (list.length === 0) return <p className="text-text-muted text-sm py-10 text-center">{empty}</p>

  return (
    <>
      <p className="text-text-muted text-xs mb-2">{count.toLocaleString()} {count === 1 ? 'video' : 'videos'}</p>
      <div ref={setWrapEl} className="relative" style={{ height: totalHeight }}>
        <div
          ref={setGridEl}
          className="grid gap-x-3 gap-y-4 absolute left-0 right-0"
          style={{ gridTemplateColumns: columns, top: start * stride }}
        >
          {list.slice(start * cols, end * cols).map((s) => <SnippetCard key={s.id} snippet={s} onWatch={view} onMenu={menu.open} />)}
        </div>
      </div>
      {loading && <div className="flex justify-center py-4"><Loader2 size={16} className="animate-spin text-text-muted" /></div>}
      {error && <div className="flex justify-center py-4"><button onClick={retry} className={glassPillButton(false)}>Couldn't load more. Try again</button></div>}
      {menu.element}
    </>
  )
}

function FootageSection({ kind, count, onAll }: { kind: SnippetKind; count: number; onAll: () => void }): JSX.Element | null {
  const [list, setList] = useState<Snippet[] | null>(null)
  const menu = useSnippetMenu()
  const columns = useIsMobile() ? GRID_COLUMNS_PHONE : GRID_COLUMNS
  useEffect(() => {
    const c = new AbortController()
    getSnippets({ source: 'footage', kind, pageSize: 8, signal: c.signal })
      .then((res) => setList(res.results))
      .catch((err) => { if (!isAbortError(err)) setList([]) })
    return () => c.abort()
  }, [kind])
  useEffect(() => onSnippetChange((s) => setList((prev) => (prev ? withSnippet(prev, s) : prev))), [])
  if (list && list.length === 0) return null
  return (
    <section className="mb-7">
      <div className="flex items-center justify-between mb-2.5">
        <h2 className="text-text-primary text-base font-semibold">{FOOTAGE_SECTION[kind] ?? SNIPPET_KIND_LABELS[kind]} <span className="text-text-muted font-normal text-sm">{count.toLocaleString()}</span></h2>
        {count > 8 && (
          <button onClick={onAll} className="flex items-center gap-0.5 text-xs text-text-muted hover:text-text-primary transition-colors">
            See all <ChevronRight size={13} />
          </button>
        )}
      </div>
      {!list ? (
        <div className="h-28 flex items-center"><Loader2 size={16} className="animate-spin text-text-muted" /></div>
      ) : (
        <div className="grid gap-x-3 gap-y-4" style={{ gridTemplateColumns: columns }}>
          {list.map((s, i) => <SnippetCard key={s.id} snippet={s} onWatch={() => openSnippet(list, i)} onMenu={menu.open} />)}
        </div>
      )}
      {menu.element}
    </section>
  )
}

export default function SnippetsView({ mode }: { mode: 'snippets' | 'footage' }): JSX.Element {
  const { setActiveView, goBack } = useStorePick('setActiveView', 'goBack')
  const mobile = useIsMobile()
  const canFix = useCanFixSnippets()
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null)
  const [folders, setFolders] = useState<SnippetFolders | null>(null)
  const [query, setQuery] = useKept('snippets.query', '')
  const [q, setQ] = useKept('snippets.q', '')
  const [era, setEra] = useKept('snippets.era', '')
  const [kind, setKind] = useKept<SnippetKind | ''>('snippets.kind', '')
  const [sort, setSort] = useKept<SnippetSort>('snippets.sort', 'new')
  const [unmatched, setUnmatched] = useKept('snippets.unmatched', false)
  const source = mode === 'footage' ? 'footage' : 'snippets'

  useOnChange(() => { setKind(''); setEra(''); setUnmatched(false) }, [source])
  useEffect(() => {
    setFolders(null)
    const c = new AbortController()
    getSnippetFolders(source, c.signal).then(setFolders).catch(() => {})
    return () => c.abort()
  }, [source])
  useEffect(() => {
    const t = setTimeout(() => setQ(query), 250)
    return () => clearTimeout(t)
  }, [query])
  useOnChange(() => { scrollEl?.scrollTo({ top: 0 }) }, [mode])

  const eraOptions = useMemo(() => [
    { value: '', label: mode === 'footage' ? 'All folders' : 'All eras' },
    ...(folders?.folders ?? []).map((f) => ({ value: f.folder, label: `${snippetFolderLabel(f.folder)} (${f.count.toLocaleString()})` })),
  ], [folders, mode])
  const kindCounts = useMemo(() => new Map((folders?.kinds ?? []).map((k) => [k.kind, k.count])), [folders])
  const kindOptions = useMemo(() => [
    { value: '', label: 'All kinds' },
    ...(folders?.kinds ?? []).map((k) => ({ value: k.kind, label: `${SNIPPET_KIND_LABELS[k.kind] ?? k.kind} (${k.count.toLocaleString()})` })),
  ], [folders])

  // Footage with no filter: a few of each kind, with "See all".
  const overview = mode === 'footage' && !kind && !era && !q && sort === 'new'
  const gridQuery = useMemo(() => ({
    source, q, sort,
    era: era || undefined,
    kind: kind || undefined,
    matched: unmatched ? false : undefined,
  } as const), [source, q, sort, era, kind, unmatched])

  return (
    <div ref={setScrollEl} className="flex-1 min-h-0 overflow-y-auto pb-player">
      <div className="w-full max-w-[1560px] mx-auto px-4 md:px-6 pt-6 pb-12">
        <PageHeader
          view="snippets"
          title={mode === 'footage' ? 'Footage' : 'Snippets'}
          icon={mode === 'footage' ? <Film size={20} /> : undefined}
          subtitle={mode === 'footage'
            ? 'Freestyles, lives, studio sessions, interviews and official uploads from the archive.'
            : 'Short previews of songs, from Instagram, lives and the studio. Each one links to its song.'}
          onBack={() => goBack('home', ['snippets', 'footage'])}
        />
        <GlassSegmented<'snippets' | 'footage'>
          className={mobile ? 'mb-4 w-full' : 'mb-4'}
          ariaLabel="Snippets or footage"
          value={mode}
          onChange={(v) => setActiveView(v)}
          options={[
            { value: 'snippets', label: 'Snippets' },
            { value: 'footage', label: 'Footage' },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2 mb-4">
          <div className={`${GLASS_SEARCH_WRAP} flex-1 min-w-[12rem]`}>
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={mode === 'footage' ? 'Search footage' : 'Search snippets or songs'}
              aria-label="Search"
              className={`${GLASS_SEARCH} pl-9 pr-9`}
            />
            {query && (
              <button onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-text-muted hover:text-text-primary">
                <X size={14} />
              </button>
            )}
          </div>
          <ThemedSelect value={era} onChange={setEra} options={eraOptions} className={`${glassPillButton(!!era)} min-w-[8rem] justify-between`} title={mode === 'footage' ? 'Folder' : 'Era'} />
          <ThemedSelect value={kind} onChange={(v) => setKind(v as SnippetKind | '')} options={kindOptions} className={`${glassPillButton(!!kind)} min-w-[8rem] justify-between`} title="Kind" />
          <GlassSegmented<SnippetSort>
            ariaLabel="Sort"
            value={sort}
            onChange={setSort}
            options={[{ value: 'new', label: 'Newest' }, { value: 'views', label: 'Most viewed' }]}
          />
          {canFix && mode === 'snippets' && (folders?.unmatched ?? 0) > 0 && (
            <button onClick={() => setUnmatched((v) => !v)} className={glassPillButton(unmatched)} title="Snippets the index couldn't match to a song">
              No song ({folders!.unmatched.toLocaleString()})
            </button>
          )}
        </div>

        {overview ? (
          FOOTAGE_KINDS.filter((k) => (kindCounts.get(k) ?? 0) > 0).map((k) => (
            <FootageSection key={k} kind={k} count={kindCounts.get(k) ?? 0} onAll={() => setKind(k)} />
          ))
        ) : (
          <SnippetGrid
            key={JSON.stringify(gridQuery)}
            scrollEl={scrollEl}
            query={gridQuery}
            empty={q ? 'Nothing matches that search.' : unmatched ? 'Every snippet has a song.' : 'No videos here yet.'}
          />
        )}
        {overview && !folders && (
          <SkeletonCards min="15rem" height={64} className="gap-2" />
        )}
      </div>
    </div>
  )
}
