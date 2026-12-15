// Discovery: people credited on the catalogue, collaborations, catalogue stats
// and the song web. Reading is public; trusted accounts change a person
// directly, anyone else signed in suggests the change. Songs use the internal id.
// Backend: juicewrld/discovery_views.py, juicewrld/people.py, docs/36-discovery.md.
import { apiRequest, authedRequest } from './apiClient'
import { routeUrl } from './apiServers'
import { buildImageUrl, buildStreamUrl } from './juicewrldApi'
import { getToken } from './userApi'

const PEOPLE = routeUrl('/people')
const COLLABS = routeUrl('/collaborations')
const STATS = routeUrl('/stats')
const WEB = routeUrl('/web')

export type PersonRole = 'producer' | 'engineer' | 'artist' | 'leaker' | 'cover_artist'
export type PeopleSort = 'songs' | 'az' | 'plays' | 'released'

export const PERSON_ROLES: PersonRole[] = ['producer', 'engineer', 'artist', 'leaker', 'cover_artist']
export const ROLE_LABELS: Record<PersonRole, string> = {
  producer: 'Producer',
  engineer: 'Engineer',
  artist: 'Featured artist',
  leaker: 'Leaker',
  cover_artist: 'Cover artist',
}
export const ROLE_PLURALS: Record<PersonRole, string> = {
  producer: 'Producers',
  engineer: 'Engineers',
  artist: 'Featured artists',
  leaker: 'Leakers',
  cover_artist: 'Cover artists',
}
export const PEOPLE_SORTS: PeopleSort[] = ['songs', 'az', 'plays', 'released']
export const PEOPLE_SORT_LABELS: Record<PeopleSort, string> = { songs: 'Most songs', az: 'A-Z', plays: 'Most played', released: 'Most released' }

export interface PersonSummary {
  slug: string
  name: string
  aliases: string[]
  /** Most credited first. */
  roles: PersonRole[]
  /** Songs per role. */
  role_counts: Partial<Record<PersonRole, number>>
  song_count: number
  released_count: number
  play_count: number
  /** Era names in catalogue order. */
  eras: string[]
  /** A site asset, a Files path or an https URL; '' for none. */
  image_path: string
  has_bio: boolean
  edited: boolean
}

export interface PersonSong {
  id: number
  public_id: number | null
  name: string
  category: string
  image_url: string | null
  length: string
  has_audio: boolean
  play_count: number
  roles: PersonRole[]
  /** Roles a trusted account added by hand (only these can be removed). */
  editor_roles: PersonRole[]
}

export interface PersonEra {
  id: number
  name: string
  time_frame: string
  songs: PersonSong[]
}

export interface PersonDetail extends PersonSummary {
  bio: string
  eras_detail: PersonEra[]
  often_with: { slug: string; name: string; shared: number; roles: PersonRole[] }[]
  updated_at: string | null
}

export interface PeoplePage {
  count: number
  next: string | null
  previous: string | null
  results: PersonSummary[]
}

export interface PeopleQuery {
  role?: PersonRole | ''
  era?: string
  q?: string
  sort?: PeopleSort
  page?: number
  pageSize?: number
  signal?: AbortSignal
}

export interface CreditChange { song: number; role: PersonRole }

/** What PATCH, POST and suggestions take; only the keys that change. */
export interface PersonChanges {
  name?: string
  bio?: string
  aliases?: string[]
  image_path?: string
  merge_into?: string
  add_credits?: CreditChange[]
  remove_credits?: CreditChange[]
}

function peopleUrl(q: PeopleQuery): string {
  const p = new URLSearchParams()
  if (q.role) p.set('role', q.role)
  if (q.era) p.set('era', q.era)
  if (q.q?.trim()) p.set('q', q.q.trim())
  if (q.sort && q.sort !== 'songs') p.set('sort', q.sort)
  if (q.page && q.page > 1) p.set('page', String(q.page))
  if (q.pageSize) p.set('page_size', String(q.pageSize))
  const qs = p.toString()
  return `${PEOPLE}/${qs ? `?${qs}` : ''}`
}

/** One page of people (60 by default, most songs first). */
export function getPeople(q: PeopleQuery = {}): Promise<PeoplePage> {
  const url = peopleUrl(q)
  return apiRequest<PeoplePage>(url, { signal: q.signal, cacheKey: url })
}

export function getPerson(slug: string, signal?: AbortSignal): Promise<PersonDetail> {
  const url = `${PEOPLE}/${encodeURIComponent(slug)}/`
  return apiRequest<PersonDetail>(url, { signal, cacheKey: url })
}

/** Trusted accounts: make a person the credits don't name (a leaker, say). */
export function createPerson(name: string, changes: PersonChanges = {}): Promise<PersonDetail> {
  return authedRequest<PersonDetail>(`${PEOPLE}/`, {
    method: 'POST',
    body: JSON.stringify({ ...changes, name }),
  }, getToken()).then((p) => { forgetPersonNames(); return p })
}

/** Trusted accounts: change a person at once. Returns the person it ends on
 *  (the merge target after a merge). */
export function updatePerson(slug: string, changes: PersonChanges): Promise<PersonDetail> {
  return authedRequest<PersonDetail>(`${PEOPLE}/${encodeURIComponent(slug)}/`, {
    method: 'PATCH',
    body: JSON.stringify(changes),
  }, getToken()).then((p) => { forgetPersonNames(); return p })
}

// ─── Linking names in credit strings ─────────────────────────────────────────

const INVISIBLE = /[​‌‍⁠﻿]/g
const CREDIT_PREFIX = /^(?:feat\.?|ft\.?|featuring|prod\.?(?:\s+by)?|with)\s+/i

/** The display form of one credit name (people.py clean_name). */
export function cleanCreditName(part: string): string {
  let s = part.normalize('NFKC').replace(INVISIBLE, '').replace(/�/g, "'").trim()
  s = s.replace(CREDIT_PREFIX, '').trim()
  if (s.endsWith('.') && (s.match(/\./g) ?? []).length === 1) s = s.slice(0, -1).trimEnd()
  return s.replace(/\s+/g, ' ')
}

/** The key two spellings of one name share (people.py person_key):
 *  "Nick MIra" -> "nickmira". */
export function personKey(name: string): string {
  return cleanCreditName(name).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

export interface PersonNames {
  /** person key -> slug, for every name and alias. */
  names: Record<string, string>
  /** slug -> display name. */
  people: Record<string, string>
}

const NAMES_TTL_MS = 10 * 60 * 1000
let names: { at: number; value: Promise<PersonNames> } | null = null
let namesReady: PersonNames | null = null

/** Every person's name and aliases, held for ten minutes. */
export function getPersonNames(): Promise<PersonNames> {
  if (names && Date.now() - names.at < NAMES_TTL_MS) return names.value
  const value = apiRequest<PersonNames>(`${PEOPLE}/names/`, { cacheKey: `${PEOPLE}/names/` })
  value.then((v) => { namesReady = v }, () => { if (names?.value === value) names = null })
  names = { at: Date.now(), value }
  return value
}

/** The names once loaded (synchronous; null before the first load). */
export function peekPersonNames(): PersonNames | null {
  return namesReady
}

export function forgetPersonNames(): void {
  names = null
}

export type CreditPiece = { text: string; slug?: string }

/** A credit string cut into its names and the separators between them, each
 *  name carrying the slug of the person it belongs to when known. Joining the
 *  pieces' text gives the string back. */
export function creditPieces(raw: string, lookup: PersonNames | null): CreditPiece[] {
  const out: CreditPiece[] = []
  const re = /(\s*(?:,|&|\/|;|\r?\n)\s*)/
  for (const part of raw.split(re)) {
    if (!part) continue
    if (re.test(part) && /^\s*(?:,|&|\/|;|\r?\n)\s*$/.test(part)) { out.push({ text: part }); continue }
    const slug = lookup?.names[personKey(part)]
    out.push(slug ? { text: part, slug } : { text: part })
  }
  return out
}

/** A person's picture, or undefined. Files paths go through the stream URL. */
export function personImageUrl(path: string | null | undefined): string | undefined {
  const p = (path ?? '').trim()
  if (!p) return undefined
  if (/^https:\/\//i.test(p) || p.startsWith('/')) return buildImageUrl(p)
  return buildStreamUrl(p)
}

// ─── Suggestions (open editing) ──────────────────────────────────────────────

export type PersonSuggestionStatus = 'pending' | 'approved' | 'rejected'

export interface PersonSuggestion {
  id: number
  person: { slug: string; name: string }
  username: string | null
  user_id: number
  proposed_data: Omit<PersonChanges, 'add_credits' | 'remove_credits'> & {
    merge_into_name?: string | null
    add_credits?: (CreditChange & { song_name?: string | null })[]
    remove_credits?: (CreditChange & { song_name?: string | null })[]
  }
  original_snapshot: Pick<PersonChanges, 'name' | 'bio' | 'aliases' | 'image_path'>
  notes: string
  status: PersonSuggestionStatus
  reviewer_username: string | null
  review_notes: string
  created_at: string | null
  reviewed_at: string | null
}

/** What sending a suggestion gives back: the suggestion, or, when a trusted
 *  account's merge applied at once, where the person went. */
export type SuggestResult = PersonSuggestion | { id: number; status: 'approved'; merged: true; slug: string | null }

export function isMergeResult(r: SuggestResult | { merged?: boolean }): r is { id: number; status: 'approved'; merged: true; slug: string | null } {
  return 'merged' in r && !!r.merged
}

/** Anyone signed in: suggest a change. A trusted account's applies at once. */
export function suggestPersonChange(slug: string, changes: PersonChanges, notes = ''): Promise<SuggestResult> {
  return authedRequest<SuggestResult>(`${PEOPLE}/${encodeURIComponent(slug)}/suggest/`, {
    method: 'POST',
    body: JSON.stringify({ ...changes, notes }),
  }, getToken()).then((r) => { forgetPersonNames(); return r })
}

export interface PersonSuggestionPage {
  count: number
  limit: number
  offset: number
  results: PersonSuggestion[]
}

export function getPersonSuggestions(
  opts: { queue?: boolean; status?: PersonSuggestionStatus | ''; person?: string; limit?: number; offset?: number } = {},
  signal?: AbortSignal,
): Promise<PersonSuggestionPage> {
  const p = new URLSearchParams()
  if (opts.queue) p.set('queue', '1')
  if (opts.status) p.set('status', opts.status)
  if (opts.person) p.set('person', opts.person)
  if (opts.limit) p.set('limit', String(opts.limit))
  if (opts.offset) p.set('offset', String(opts.offset))
  const qs = p.toString()
  return authedRequest<PersonSuggestionPage>(`${PEOPLE}/suggestions/${qs ? `?${qs}` : ''}`, { signal }, getToken())
}

export function withdrawPersonSuggestion(id: number): Promise<void> {
  return authedRequest<void>(`${PEOPLE}/suggestions/${id}/`, { method: 'DELETE' }, getToken())
}

/** Trusted accounts: approve or reject. Approving a merge answers with
 *  `{merged: true, slug}` since the suggestion went with the person. */
export function reviewPersonSuggestion(
  id: number, action: 'approve' | 'reject', reviewNotes = '',
): Promise<PersonSuggestion | { id: number; status: 'approved'; merged: true; slug: string | null }> {
  return authedRequest<PersonSuggestion | { id: number; status: 'approved'; merged: true; slug: string | null }>(
    `${PEOPLE}/suggestions/${id}/review/`,
    { method: 'POST', body: JSON.stringify({ action, review_notes: reviewNotes }) },
    getToken(),
  ).then((r) => { forgetPersonNames(); return r })
}

// ─── Collaborations ──────────────────────────────────────────────────────────

export interface CollabSong { id: number; name: string; category: string; play_count: number }

export interface Collaboration {
  rank: number
  slug: string
  name: string
  image_path: string
  songs: number
  released: number
  unreleased: number
  plays: number
  eras: string[]
  /** Their three most played songs. */
  top_songs: CollabSong[]
}

export interface Collaborations {
  generated_at: string
  count: number
  results: Collaboration[]
}

/** Every artist billed with Juice, most songs first. */
export function getCollaborations(signal?: AbortSignal): Promise<Collaborations> {
  const url = `${COLLABS}/`
  return apiRequest<Collaborations>(url, { signal, cacheKey: url })
}

// ─── Catalogue stats ─────────────────────────────────────────────────────────

export interface CatalogueStats {
  generated_at: string
  total_songs: number
  categories: Record<'released' | 'unreleased' | 'unsurfaced' | 'recording_session', number>
  eras: ({ name: string; total: number } & Record<string, number | string>)[]
  leak_types: { type: string; count: number }[]
  leaks_per_year: { year: number; count: number }[]
  recorded_per_year: { year: number; count: number; sessions: number }[]
  versions: { groups: number; songs_in_groups: number; sizes: { versions: number; groups: number }[] }
  people: {
    total: number
    top_producers: { slug: string; name: string; songs: number }[]
    top_engineers: { slug: string; name: string; songs: number }[]
    top_artists: { slug: string; name: string; songs: number }[]
  }
  tempo: { known: number; histogram: { from: number; to: number; count: number }[] }
  keys: { known: number; counts: { key: string; note: string; mode: string; count: number }[] }
  group_buys: { total: number; finished: number; not_finished: number; ongoing: number; unknown: number } | null
}

export function getCatalogueStats(signal?: AbortSignal): Promise<CatalogueStats> {
  const url = `${STATS}/catalogue/`
  return apiRequest<CatalogueStats>(url, { signal, cacheKey: url })
}

// ─── Song web ────────────────────────────────────────────────────────────────

export type EdgeKind = 'producer' | 'album' | 'key' | 'tempo'

export interface SongGraph {
  hash: string
  generated_at: string
  eras: string[]
  kinds: EdgeKind[]
  categories: string[]
  /** [song id, name, era index, plays, category index] */
  nodes: [number, string, number, number, number][]
  /** [node index, node index, kind index, weight] */
  edges: [number, number, number, number][]
  edge_counts: Record<EdgeKind, number>
}

/** Every song and its links (compact arrays; docs/36-discovery.md). */
export function getSongGraph(signal?: AbortSignal): Promise<SongGraph> {
  const url = `${WEB}/graph/`
  return apiRequest<SongGraph>(url, { signal, cacheKey: url })
}
