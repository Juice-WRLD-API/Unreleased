import { useCallback, useEffect, useRef, useState } from 'react'
import { isAbortError } from '../lib/apiClient'

// A list that comes back at once when its tab or page is opened again. The
// last result of each query (pages loaded on scroll included) stays in memory
// for the session and is shown straight away; once it is over a minute old it
// is refetched in the background, with no spinner. Only a query never seen
// before shows the loading state. One cache per list, made at module level:
//   const cache: FeedCache<Row> = new Map()

/** One page from the server. `next` is the cursor for the page after it
 *  (a page number or an offset), null at the end. */
export interface FeedPage<T> { results: T[]; count?: number; next: number | null }
export interface FeedSnapshot<T> { rows: T[]; count: number; next: number | null; at: number }
export type FeedCache<T> = Map<string, FeedSnapshot<T>>

const FRESH_MS = 60_000
const KEEP = 16

function remember<T>(cache: FeedCache<T>, key: string, snap: FeedSnapshot<T>): void {
  cache.delete(key)
  cache.set(key, snap)
  while (cache.size > KEEP) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
}

const rowId = (row: unknown): unknown => (row as { id?: unknown }).id

export interface CachedFeed<T> {
  rows: T[]
  count: number
  hasMore: boolean
  /** Nothing to show yet: first load of this query. */
  loading: boolean
  /** Fetching page 1 again over rows already shown. */
  refreshing: boolean
  more: boolean
  error: string | null
  reload: () => void
  loadMore: () => void
  /** Change rows in every cached query (a vote, say), keeping their age. */
  patch: (fn: (row: T) => T) => void
}

export function useCachedFeed<T>(
  cache: FeedCache<T>,
  key: string,
  fetchPage: (cursor: number | null, signal: AbortSignal) => Promise<FeedPage<T>>,
  idOf: (row: T) => unknown = rowId,
): CachedFeed<T> {
  const [state, setState] = useState(() => ({ key, snap: cache.get(key) ?? null }))
  const snap = state.key === key ? state.snap : cache.get(key) ?? null
  const [error, setError] = useState<{ key: string; message: string } | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [more, setMore] = useState(false)
  const ctrl = useRef<AbortController | null>(null)
  const fetchRef = useRef(fetchPage)
  fetchRef.current = fetchPage
  const idRef = useRef(idOf)
  idRef.current = idOf

  const load = useCallback(async (cursor: number | null) => {
    const first = cursor == null
    if (first) ctrl.current?.abort()
    const c = first || !ctrl.current ? new AbortController() : ctrl.current
    ctrl.current = c
    if (first) { setError(null); setRefreshing(true) } else setMore(true)
    try {
      const data = await fetchRef.current(cursor, c.signal)
      if (c.signal.aborted) return
      const before = first ? undefined : cache.get(key)
      let rows = data.results
      if (before) {
        // Rows shift between pages when new ones land; skip ones already shown.
        const seen = new Set(before.rows.map(idRef.current))
        rows = [...before.rows, ...data.results.filter((r) => !seen.has(idRef.current(r)))]
      }
      const next: FeedSnapshot<T> = {
        rows,
        count: data.count ?? rows.length,
        next: data.results.length ? data.next : null,
        at: before?.at ?? Date.now(),
      }
      remember(cache, key, next)
      setState({ key, snap: next })
    } catch (err) {
      if (isAbortError(err) || c.signal.aborted) return
      const shown = cache.get(key)
      if (first) {
        // A failed background refresh leaves the rows already shown.
        if (!shown) setError({ key, message: err instanceof Error ? err.message : String(err) })
      } else if (shown) {
        // Stop paging so the sentinel doesn't retry in a loop.
        const stopped = { ...shown, next: null }
        remember(cache, key, stopped)
        setState({ key, snap: stopped })
      }
    } finally {
      if (!c.signal.aborted) { setRefreshing(false); setMore(false) }
    }
  }, [cache, key])

  useEffect(() => {
    const cached = cache.get(key)
    if (!cached || Date.now() - cached.at > FRESH_MS) void load(null)
  }, [cache, key, load])

  const reload = useCallback(() => { void load(null) }, [load])
  const loadMore = useCallback(() => {
    if (snap?.next == null || more || refreshing) return
    void load(snap.next)
  }, [load, snap, more, refreshing])
  const patch = useCallback((fn: (row: T) => T) => {
    for (const [k, s] of cache) cache.set(k, { ...s, rows: s.rows.map(fn) })
    const cur = cache.get(key)
    if (cur) setState({ key, snap: cur })
  }, [cache, key])

  const shownError = error && error.key === key ? error.message : null
  return {
    rows: snap?.rows ?? [],
    count: snap?.count ?? 0,
    hasMore: snap?.next != null,
    loading: !snap && !shownError,
    refreshing,
    more,
    error: shownError,
    reload,
    loadMore,
    patch,
  }
}
