// Juice Lore: the sourced life story and its chronology (backend
// docs/37-lore-and-socials.md). Reading is public; administrators edit the
// article and the chronology from the Lore page.
import { routeUrl } from './apiServers'
import { apiRequest, authedRequest } from './apiClient'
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
