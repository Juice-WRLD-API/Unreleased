// Juice Lore: the sourced life story and its chronology (backend
// docs/37-lore-and-socials.md). Reading is public; administrators edit the
// article and the chronology from the Lore page.
import { routeUrl } from './apiServers'
import { cacheGet } from './apiCache'
import { apiRequest, authedRequest, defaultParseError } from './apiClient'
import { getToken } from './userApi'

export interface LoreSource {
  n: number
  title: string
  publisher: string
  /** YYYY, YYYY-MM, YYYY-MM-DD or ''. */
  date: string
  url: string
}

export interface LoreChapter {
  /** Anchor id, in the order the headings appear in the body. */
  id: string
  title: string
  /** 2 for a chapter (##), 3 for a section inside one (###). */
  level: 2 | 3
}

export interface LorePage {
  slug: string
  title: string
  /** Markdown; `[n]` cites source n. */
  body: string
  sources: LoreSource[]
  chapters: LoreChapter[]
  word_count: number
  updated_at: string | null
  updated_by: string | null
}

export type LorePrecision = 'day' | 'month' | 'year'

export interface LoreEvent {
  id: number
  /** At its precision: YYYY-MM-DD, YYYY-MM or YYYY. */
  date: string
  precision: LorePrecision
  text: string
  sources: number[]
}

const LORE_URL = routeUrl('/lore/')
const EVENTS_URL = routeUrl('/lore/events/')

// The article barely changes, and Home and the terminal both read it, so one
// copy per window is plenty.
let pageCache: Promise<LorePage> | null = null
let eventsCache: Promise<LoreEvent[]> | null = null

export function getLore(force = false): Promise<LorePage> {
  if (!pageCache || force) {
    pageCache = apiRequest<LorePage>(LORE_URL, { cacheKey: LORE_URL })
    pageCache.catch(() => { pageCache = null })
  }
  return pageCache
}

export function getLoreEvents(force = false): Promise<LoreEvent[]> {
  if (!eventsCache || force) {
    eventsCache = apiRequest<{ count: number; results: LoreEvent[] }>(EVENTS_URL, { cacheKey: EVENTS_URL }).then((d) => d.results)
    eventsCache.catch(() => { eventsCache = null })
  }
  return eventsCache
}

/** What the server said last time, from this device. */
export function keptLore(): { page: LorePage | null; events: LoreEvent[] | null } {
  return { page: cacheGet<LorePage>(LORE_URL) ?? null, events: cacheGet<{ results: LoreEvent[] }>(EVENTS_URL)?.results ?? null }
}

/** Administrators: save the article. The server refuses a body that cites a
 *  number the source list doesn't have (`missing_sources`). */
export async function updateLore(patch: Partial<Pick<LorePage, 'title' | 'body' | 'sources'>>): Promise<LorePage> {
  const page = await authedRequest<LorePage>(LORE_URL, { method: 'PUT', body: JSON.stringify(patch) }, getToken())
  pageCache = Promise.resolve(page)
  return page
}

/** Administrators: replace the whole chronology. */
export async function updateLoreEvents(events: Array<Pick<LoreEvent, 'date' | 'text' | 'sources'>>): Promise<LoreEvent[]> {
  const d = await authedRequest<{ count: number; results: LoreEvent[] }>(EVENTS_URL, { method: 'PUT', body: JSON.stringify({ events }) }, getToken())
  eventsCache = Promise.resolve(d.results)
  return d.results
}

export interface LoreReseedCounts { title: string | null; word_count: number; sources: number; events: number }
export interface LoreReseedStatus {
  /** What juicewrld/lore_data/ in the deployed backend holds. */
  files: LoreReseedCounts
  /** What the page serves now; `updated_by` set means an administrator edited it since the last load. */
  stored: LoreReseedCounts & { updated_at: string | null; updated_by: string | null }
  /** True when the stored copy already matches the files. */
  same: boolean
}

const RESEED_URL = routeUrl('/lore/reseed/')

/** Administrators: compare the stored Lore with the repo's files. */
export function getLoreReseedStatus(): Promise<LoreReseedStatus> {
  return authedRequest<LoreReseedStatus>(RESEED_URL, {}, getToken())
}

/** Administrators: replace the stored article, sources and chronology with
 *  the repo's files (the server's `seed_lore --force`). Overwrites edits. */
export async function reseedLore(): Promise<LoreReseedStatus> {
  const status = await authedRequest<LoreReseedStatus>(RESEED_URL, { method: 'POST' }, getToken())
  pageCache = null
  eventsCache = null
  return status
}

// ── Suggestions ──────────────────────────────────────────────────────────
// Anyone signed in can suggest a change; administrators approve or reject
// it. The server stores the changes against the copy the listener edited,
// so send that copy (`base`) along with the new version.

export type LoreSuggestionKind = 'article' | 'events'
export type LoreSuggestionStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn'
export type LoreEventInput = Pick<LoreEvent, 'date' | 'text' | 'sources'>

export type LoreBlockChange =
  | { op: 'change'; key: [string, number]; heading_before: string; heading_after: string; before: string; after: string }
  | { op: 'add'; after: [string, number] | null; after_heading: string | null; blocks: Array<{ heading: string; text: string }> }
  | { op: 'remove'; key: [string, number]; heading: string; before: string }

export interface LoreSourceChanges {
  add: LoreSource[]
  change: Array<{ n: number; before: LoreSource; after: LoreSource }>
  remove: LoreSource[]
}

export interface LoreSuggestionChanges {
  title?: { before: string; after: string }
  blocks?: LoreBlockChange[]
  sources?: LoreSourceChanges
  /** Chronology suggestions: lines taken out and put in (an edit is one of each). */
  remove?: LoreEventInput[]
  add?: LoreEventInput[]
}

export interface LoreSuggestion {
  id: number
  kind: LoreSuggestionKind
  status: LoreSuggestionStatus
  note: string
  changes: LoreSuggestionChanges
  /** The suggester's account id. Missing from older servers. */
  user_id?: number
  username: string | null
  reviewer_username: string | null
  review_note: string
  /** Once approved: what was applied and what no longer applied. */
  applied: { applied?: string[]; skipped?: string[] }
  created_at: string
  reviewed_at: string | null
  /** Administrators, pending only: what approving would do right now. */
  check?: { applies: string[]; conflicts: string[]; error: string | null }
}

export type LoreSuggestionCounts = Record<LoreSuggestionStatus, number>

export interface LoreSuggestionPage {
  count: number
  limit: number
  offset: number
  counts: LoreSuggestionCounts
  results: LoreSuggestion[]
}

const SUGGESTIONS_URL = routeUrl('/lore/suggestions/')

/** Suggest a change to the article (title, text and/or sources). */
export function suggestLoreArticle(base: Pick<LorePage, 'title' | 'body' | 'sources'>, next: Pick<LorePage, 'title' | 'body' | 'sources'>, note: string): Promise<LoreSuggestion> {
  return authedRequest<LoreSuggestion>(SUGGESTIONS_URL, {
    method: 'POST',
    body: JSON.stringify({ kind: 'article', note, base: { title: base.title, body: base.body, sources: base.sources }, ...next }),
  }, getToken())
}

/** Suggest a change to the chronology. `sources` may add new sources (next numbers after the highest). */
export function suggestLoreEvents(baseEvents: LoreEventInput[], events: LoreEventInput[], baseSources: LoreSource[], sources: LoreSource[], note: string): Promise<LoreSuggestion> {
  return authedRequest<LoreSuggestion>(SUGGESTIONS_URL, {
    method: 'POST',
    body: JSON.stringify({ kind: 'events', note, base_events: baseEvents, events, base_sources: baseSources, sources }),
  }, getToken())
}

/** Administrators get every suggestion (`mine` for their own); everyone else their own. */
export function getLoreSuggestions(opts: { status?: LoreSuggestionStatus | ''; mine?: boolean; limit?: number; offset?: number } = {}): Promise<LoreSuggestionPage> {
  const q = new URLSearchParams()
  if (opts.status) q.set('status', opts.status)
  if (opts.mine) q.set('mine', '1')
  if (opts.limit) q.set('limit', String(opts.limit))
  if (opts.offset) q.set('offset', String(opts.offset))
  const qs = q.toString()
  return authedRequest<LoreSuggestionPage>(`${SUGGESTIONS_URL}${qs ? `?${qs}` : ''}`, {}, getToken())
}

/** Counts per status, for the admin badge. */
export async function getLoreSuggestionCounts(): Promise<LoreSuggestionCounts> {
  const d = await authedRequest<{ counts: LoreSuggestionCounts }>(`${SUGGESTIONS_URL}?counts=1`, {}, getToken())
  return d.counts
}

export function getLoreSuggestion(id: number): Promise<LoreSuggestion> {
  return authedRequest<LoreSuggestion>(`${SUGGESTIONS_URL}${id}/`, {}, getToken())
}

export function withdrawLoreSuggestion(id: number): Promise<LoreSuggestion> {
  return authedRequest<LoreSuggestion>(`${SUGGESTIONS_URL}${id}/withdraw/`, { method: 'POST' }, getToken())
}

/** A review the server refused because parts of the suggestion no longer apply. */
export class LoreConflictError extends Error {
  constructor(message: string, readonly conflicts: string[], readonly applies: string[]) {
    super(message)
    this.name = 'LoreConflictError'
  }
}

/** Administrators. A 409 with `conflicts` means some parts no longer apply;
 *  send again with `skipConflicts` to apply the rest. The cached article and
 *  chronology are dropped after an approval. */
export async function reviewLoreSuggestion(id: number, action: 'approve' | 'reject', note = '', skipConflicts = false): Promise<LoreSuggestion> {
  const s = await authedRequest<LoreSuggestion>(`${SUGGESTIONS_URL}${id}/review/`, {
    method: 'POST',
    body: JSON.stringify({ action, note, skip_conflicts: skipConflicts }),
    parseError: async (res) => {
      const body = await res.clone().json().catch(() => null) as { error?: string; conflicts?: string[]; applies?: string[] } | null
      if (res.status === 409 && body && Array.isArray(body.conflicts)) {
        throw new LoreConflictError(body.error || 'Some parts no longer apply.', body.conflicts, body.applies ?? [])
      }
      return defaultParseError(res)
    },
  }, getToken())
  if (s.status === 'approved') { pageCache = null; eventsCache = null }
  return s
}

/** "2 parts of the story, 1 new source" / "1 event added, 1 removed". */
export function loreSuggestionSummary(s: Pick<LoreSuggestion, 'kind' | 'changes'>): string {
  const c = s.changes
  const parts: string[] = []
  const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`
  if (s.kind === 'article') {
    if (c.title) parts.push('the title')
    const blocks = c.blocks ?? []
    const changed = blocks.filter((b) => b.op === 'change').length
    const added = blocks.reduce((n, b) => n + (b.op === 'add' ? b.blocks.length : 0), 0)
    const removed = blocks.filter((b) => b.op === 'remove').length
    if (changed) parts.push(`${plural(changed, 'part')} edited`)
    if (added) parts.push(`${plural(added, 'part')} added`)
    if (removed) parts.push(`${plural(removed, 'part')} removed`)
  } else {
    if (c.add?.length) parts.push(`${plural(c.add.length, 'event')} added or edited`)
    if (c.remove?.length) parts.push(`${plural(c.remove.length, 'event')} taken out or edited`)
  }
  const src = c.sources
  if (src?.add.length) parts.push(plural(src.add.length, 'new source'))
  if (src?.change.length) parts.push(`${plural(src.change.length, 'source')} fixed`)
  if (src?.remove.length) parts.push(`${plural(src.remove.length, 'source')} removed`)
  return parts.join(', ') || 'No changes'
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** "December 8, 2019", "June 2017" or "2015", as precise as the event is. */
export function loreDateLabel(date: string, precision: LorePrecision = 'day'): string {
  const [y, m, d] = date.split('-').map((p) => parseInt(p, 10))
  if (!y) return date
  if (precision === 'year' || !m) return String(y)
  if (precision === 'month' || !d) return `${MONTHS[m - 1]} ${y}`
  return `${MONTHS[m - 1]} ${d}, ${y}`
}

/** The chapter whose title or id best matches `query`, for `lore <chapter>`. */
export function findLoreChapter(page: LorePage, query: string): LoreChapter | null {
  const q = query.trim().toLowerCase()
  if (!q) return null
  const n = parseInt(q, 10)
  const top = page.chapters.filter((c) => c.level === 2)
  if (String(n) === q && n >= 1 && n <= top.length) return top[n - 1]
  return page.chapters.find((c) => c.id === q || c.title.toLowerCase() === q)
    ?? page.chapters.find((c) => c.title.toLowerCase().startsWith(q))
    ?? page.chapters.find((c) => c.title.toLowerCase().includes(q))
    ?? null
}

/** The Markdown of one chapter (its ### sections included), or of one ### section. */
export function loreChapterText(page: LorePage, chapter: LoreChapter): string {
  const lines = page.body.split('\n')
  let index = -1
  let start = -1
  let fence = false
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trimStart().startsWith('```')) { fence = !fence; continue }
    if (fence) continue
    const m = /^(#{2,3})\s/.exec(lines[i])
    if (!m) continue
    if (start >= 0 && m[1].length <= chapter.level) return lines.slice(start, i).join('\n').trim()
    index++
    if (page.chapters[index]?.id === chapter.id) start = i
  }
  return start >= 0 ? lines.slice(start).join('\n').trim() : ''
}
