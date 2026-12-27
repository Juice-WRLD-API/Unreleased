// A Discography search kept under a name: the words, the filters picked beside
// them and the order. Imports nothing, so scripts/saved-searches.test.cjs can
// run it; where they are kept is store/savedSearchesStore.

export interface SearchSetup {
  /** The search box, field:"value" tokens included. */
  query: string
  categories: string[]
  eras: string[]
  offline: 'all' | 'have' | 'missing'
  snippets: boolean
  sort: { field: string; dir: 'asc' | 'desc' } | null
}
export interface SavedSearch extends SearchSetup { id: string; name: string }

export const MAX_SAVED = 60
export const NAME_MAX = 60

const CATEGORY_WORDS: Record<string, string> = {
  released: 'Released', unreleased: 'Unreleased', unsurfaced: 'Unsurfaced', recording_session: 'Sessions',
}

export const emptySetup = (query = ''): SearchSetup => ({ query, categories: [], eras: [], offline: 'all', snippets: false, sort: null })

/** Anything worth keeping. The order alone isn't a search. */
export const isSearch = (s: SearchSetup): boolean =>
  !!s.query.trim() || s.categories.length > 0 || s.eras.length > 0 || s.offline !== 'all' || s.snippets

/** The filters in words, for the line under a name. */
export function filterWords(s: SearchSetup): string[] {
  return [
    ...s.categories.map((c) => CATEGORY_WORDS[c] ?? c),
    ...s.eras,
    ...(s.snippets ? ['Has snippets'] : []),
    ...(s.offline === 'have' ? ['Downloaded'] : s.offline === 'missing' ? ['Not downloaded'] : []),
  ]
}

/** A name to start from: beat:"Take A Daytrip" is:liked, Unreleased → "Take A Daytrip, liked, Unreleased". */
export function suggestName(s: SearchSetup): string {
  const parts: string[] = []
  const words = s.query
    .replace(/(^|\s)-?([a-z_]+):(?:"([^"]*)"|'([^']*)'|(\S+))/gi, (_m, sp: string, field: string, a?: string, b?: string, c?: string) => {
      const value = (a ?? b ?? c ?? '').trim()
      const f = field.toLowerCase()
      if (value && f !== 'sort') parts.push(f === 'has' ? `has ${value}` : f === 'bpm' ? `${value} BPM` : value)
      return sp
    })
    .replace(/\s+/g, ' ').trim()
  return [...(words ? [words] : []), ...parts, ...filterWords(s)].join(', ').slice(0, NAME_MAX)
}

const key = (s: SearchSetup): string => JSON.stringify([
  s.query.trim().replace(/\s+/g, ' ').toLowerCase(), [...s.categories].sort(), [...s.eras].sort(), s.offline, s.snippets,
])

/** Whether two find the same songs. The order they are shown in doesn't count. */
export const sameSearch = (a: SearchSetup, b: SearchSetup): boolean => key(a) === key(b)

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/** What was stored, with anything that isn't a saved search left out. */
export function cleanSaved(raw: unknown): SavedSearch[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: SavedSearch[] = []
  for (const r of raw as Record<string, unknown>[]) {
    if (!r || typeof r !== 'object' || typeof r.id !== 'string' || typeof r.name !== 'string' || seen.has(r.id)) continue
    const sort = r.sort as { field?: unknown; dir?: unknown } | null | undefined
    const setup: SearchSetup = {
      query: typeof r.query === 'string' ? r.query : '',
      categories: strings(r.categories),
      eras: strings(r.eras),
      offline: r.offline === 'have' || r.offline === 'missing' ? r.offline : 'all',
      snippets: r.snippets === true,
      sort: sort && typeof sort.field === 'string' ? { field: sort.field, dir: sort.dir === 'asc' ? 'asc' : 'desc' } : null,
    }
    if (!isSearch(setup)) continue
    seen.add(r.id)
    out.push({ id: r.id, name: r.name.trim().slice(0, NAME_MAX) || suggestName(setup), ...setup })
  }
  return out.slice(0, MAX_SAVED)
}
