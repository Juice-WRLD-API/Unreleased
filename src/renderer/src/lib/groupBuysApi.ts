// Group buys: a record of fans pooling money to buy unreleased songs, the
// listed goal, how it ended and whether the original file came out. History
// only: the server strips links from every text field, and nothing here ever
// shows seller contact or payment links. Money is what fans listed, not
// verified, so label it "listed goal".
// Backend: juicewrld/group_buy_views.py, docs/28-group-buys.md. Songs use the internal id.
import { apiRequest, authedRequest } from './apiClient'
import { routeUrl } from './apiServers'
import { getToken } from './userApi'
import { setGroupBuySongIds } from './searchLookups'
import { dayText } from './dateText'

const BASE = routeUrl('/groupbuys/')
const PROPOSALS = `${BASE}proposals/`

export type GroupBuyOutcome = 'finished' | 'not_finished' | 'ongoing' | 'unknown'
export type GroupBuyOg = 'yes' | 'no' | 'unknown'

export const GROUP_BUY_OUTCOMES: GroupBuyOutcome[] = ['finished', 'not_finished', 'ongoing', 'unknown']
export const GROUP_BUY_OG: GroupBuyOg[] = ['yes', 'no', 'unknown']

export const OUTCOME_LABEL: Record<GroupBuyOutcome, string> = {
  finished: 'Finished',
  not_finished: 'Not finished',
  ongoing: 'Ongoing',
  unknown: 'Unknown',
}

export const OG_LABEL: Record<GroupBuyOg, string> = { yes: 'Yes', no: 'No', unknown: 'Unknown' }

export interface GroupBuySong {
  id: number
  public_id: number | null
  name: string
  category: string
  era: { id: number; name: string } | null
  image_url: string | null
  has_audio: boolean
}

export interface GroupBuy {
  id: number
  title: string
  goal_usd: number | null
  raised_usd: number | null
  started_on: string | null
  ended_on: string | null
  outcome: GroupBuyOutcome
  blind: boolean
  is_fake: boolean
  og_surfaced: GroupBuyOg
  host: string
  notes: string
  created_at: string | null
  updated_at: string | null
  /** Missing on a song's detail payload, which has `song_count` instead. */
  songs?: GroupBuySong[]
  song_count?: number
}

export interface GroupBuysPage {
  count: number
  page: number
  page_size: number
  num_pages: number
  results: GroupBuy[]
}

export interface GroupBuyYear {
  year: number
  total: number
  finished: number
  not_finished: number
  ongoing: number
  unknown: number
  goal_met_usd: number
  raised_usd: number
}

export interface GroupBuyStats {
  total: number
  finished: number
  not_finished: number
  ongoing: number
  unknown: number
  blind: number
  og_surfaced: number
  /** Listed goals of finished buys, summed. */
  goal_met_usd: number
  raised_usd: number
  songs: number
  fakes: number
  undated: number
  includes_fakes: boolean
  by_year: GroupBuyYear[]
}

export interface GroupBuyFilters {
  outcome?: GroupBuyOutcome | ''
  era?: string
  year?: number | null
  song?: number | null
  q?: string
  fakes?: boolean
  page?: number
  pageSize?: number
}

function filterQuery(f: GroupBuyFilters): URLSearchParams {
  const q = new URLSearchParams()
  if (f.outcome) q.set('outcome', f.outcome)
  if (f.era) q.set('era', f.era)
  if (f.year) q.set('year', String(f.year))
  if (f.song) q.set('song', String(f.song))
  if (f.q?.trim()) q.set('q', f.q.trim())
  if (f.fakes) q.set('fakes', '1')
  if (f.page && f.page > 1) q.set('page', String(f.page))
  if (f.pageSize) q.set('page_size', String(f.pageSize))
  return q
}

/** One page of buys, newest first. */
export function fetchGroupBuys(filters: GroupBuyFilters = {}, signal?: AbortSignal): Promise<GroupBuysPage> {
  const q = filterQuery(filters).toString()
  const url = `${BASE}${q ? `?${q}` : ''}`
  return apiRequest<GroupBuysPage>(url, { signal, cacheKey: url })
}

/** Every buy matching the filters, walking the pages by number (at most 200 a page). */
export async function fetchAllGroupBuys(filters: GroupBuyFilters = {}, signal?: AbortSignal): Promise<GroupBuy[]> {
  const fetchPage = (page: number): Promise<GroupBuysPage> => fetchGroupBuys({ ...filters, page, pageSize: 200 }, signal)
  const first = await fetchPage(1)
  // The rest together: there are only a few, and each can take the server seconds.
  const rest = await Promise.all(Array.from({ length: Math.min(50, first.num_pages) - 1 }, (_, i) => fetchPage(i + 2)))
  return [first, ...rest].flatMap((page) => page.results)
}

export function getGroupBuy(id: number, signal?: AbortSignal): Promise<GroupBuy> {
  return apiRequest<GroupBuy>(`${BASE}${id}/`, { signal })
}

export function fetchGroupBuyStats(fakes = false, signal?: AbortSignal): Promise<GroupBuyStats> {
  const url = `${BASE}stats/${fakes ? '?fakes=1' : ''}`
  return apiRequest<GroupBuyStats>(url, { signal, cacheKey: url })
}

// ─── Proposals ───────────────────────────────────────────────────────────────

/** The editable fields. Money may be a number or text like "$2,000"; dates are YYYY-MM-DD. */
export interface GroupBuyInput {
  title?: string
  songs?: number[]
  goal_usd?: number | string | null
  raised_usd?: number | string | null
  started_on?: string | null
  ended_on?: string | null
  outcome?: GroupBuyOutcome
  blind?: boolean
  is_fake?: boolean
  og_surfaced?: GroupBuyOg
  host?: string
  notes?: string
}

export type GroupBuyChange = 'create' | 'update' | 'delete'
export type GroupBuyProposalStatus = 'pending' | 'approved' | 'rejected'

export interface GroupBuyProposal {
  id: number
  editor_username: string | null
  editor_id: number
  change_type: GroupBuyChange
  group_buy: number | null
  group_buy_title: string | null
  proposed_data: GroupBuyInput
  original_snapshot: GroupBuyInput
  editor_notes: string
  status: GroupBuyProposalStatus
  reviewer_username: string | null
  review_notes: string
  created_at: string
  reviewed_at: string | null
}

export interface GroupBuyProposalsPage {
  count: number
  limit: number
  offset: number
  results: GroupBuyProposal[]
}

/** Anyone signed in proposes; a trusted account's proposal comes back already `approved`. */
export function proposeGroupBuy(change: GroupBuyChange, data: GroupBuyInput, groupBuy?: number | null, editorNotes = ''): Promise<GroupBuyProposal> {
  return authedRequest<GroupBuyProposal>(PROPOSALS, {
    method: 'POST',
    body: JSON.stringify({ change_type: change, group_buy: groupBuy ?? null, proposed_data: data, editor_notes: editorNotes }),
  }, getToken())
}

/** Your own proposals, or with `queue` (managers) everyone's, pending unless `status` says otherwise. */
export function getGroupBuyProposals(opts: { queue?: boolean; status?: GroupBuyProposalStatus | ''; limit?: number; offset?: number } = {}, signal?: AbortSignal): Promise<GroupBuyProposalsPage> {
  const q = new URLSearchParams()
  if (opts.queue) q.set('queue', '1')
  if (opts.status) q.set('status', opts.status)
  if (opts.limit) q.set('limit', String(opts.limit))
  if (opts.offset) q.set('offset', String(opts.offset))
  const qs = q.toString()
  return authedRequest<GroupBuyProposalsPage>(`${PROPOSALS}${qs ? `?${qs}` : ''}`, { signal }, getToken())
}

export function withdrawGroupBuyProposal(id: number): Promise<void> {
  return authedRequest<void>(`${PROPOSALS}${id}/`, { method: 'DELETE' }, getToken())
}

/** Trusted accounts. `data` replaces the proposer's fields before applying. */
export function reviewGroupBuyProposal(id: number, action: 'approve' | 'reject', reviewNotes = '', data?: GroupBuyInput): Promise<GroupBuyProposal> {
  return authedRequest<GroupBuyProposal>(`${PROPOSALS}${id}/review/`, {
    method: 'POST',
    body: JSON.stringify({ action, review_notes: reviewNotes, ...(data ? { proposed_data: data } : {}) }),
  }, getToken())
}

// ─── Telling open views a buy changed ────────────────────────────────────────

const changeListeners = new Set<() => void>()
const songCache = new Map<number, Promise<GroupBuy[]>>()

export function onGroupBuysChanged(listener: () => void): () => void {
  changeListeners.add(listener)
  return () => { changeListeners.delete(listener) }
}

/** Call after an edit lands: drops the per-song cache and tells open views to reload. */
export function groupBuysChanged(): void {
  songCache.clear()
  songIdsJob = null
  setGroupBuySongIds(null)
  changeListeners.forEach((l) => l())
}

let songIdsJob: Promise<Set<number>> | null = null

/** Every song id with a group buy (fakes left out), for the Tracker's
 *  `has:groupbuy`. Loaded once and kept until an edit lands; it also fills
 *  lib/searchLookups.ts. */
export function groupBuySongIds(): Promise<Set<number>> {
  if (!songIdsJob) {
    const job = fetchAllGroupBuys().then((buys) => {
      const ids = new Set(buys.flatMap((b) => (b.songs ?? []).map((s) => s.id)))
      if (songIdsJob === job) setGroupBuySongIds(ids)
      return ids
    })
    job.catch(() => { if (songIdsJob === job) songIdsJob = null })
    songIdsJob = job
  }
  return songIdsJob
}

/** A song's buys, fakes included (marked), cached until an edit lands. */
export function songGroupBuys(songId: number): Promise<GroupBuy[]> {
  let hit = songCache.get(songId)
  if (!hit) {
    const entry = fetchGroupBuys({ song: songId, fakes: true, pageSize: 50 }).then((p) => p.results)
    entry.catch(() => { if (songCache.get(songId) === entry) songCache.delete(songId) })
    songCache.set(songId, entry)
    hit = entry
  }
  return hit
}

// ─── Formatting ──────────────────────────────────────────────────────────────

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

export const formatUsd = (n: number | null | undefined): string => (n == null ? 'Unknown' : usd.format(n))

/** "Jun 13, 2025" from YYYY-MM-DD, read as a calendar day (no time zone shift). */
export function formatBuyDate(iso: string | null | undefined): string {
  if (!iso) return 'Unknown'
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return iso
  return dayText(new Date(y, m - 1, d))
}

/** The year a buy is filed under: its start, or its end when the start is unknown. */
export const buyYear = (b: Pick<GroupBuy, 'started_on' | 'ended_on'>): number | null => {
  const iso = b.started_on ?? b.ended_on
  return iso ? Number(iso.slice(0, 4)) : null
}

/** The fields of a buy as an edit form starts from. */
export function buyToInput(b: GroupBuy): GroupBuyInput {
  return {
    title: b.title,
    songs: (b.songs ?? []).map((s) => s.id),
    goal_usd: b.goal_usd,
    raised_usd: b.raised_usd,
    started_on: b.started_on,
    ended_on: b.ended_on,
    outcome: b.outcome,
    blind: b.blind,
    is_fake: b.is_fake,
    og_surfaced: b.og_surfaced,
    host: b.host,
    notes: b.notes,
  }
}
