// Community editing: a song's change history, everyone's pending proposals
// in public, and members' votes on them. Backend docs/45-community-editing.md.
// The missing-info board reads songExtrasApi.getMissingSongs; the weekly
// contributors board is userApi.getLeaderboard with range 'week'.

import { authedRequest } from './apiClient'
import { routeUrl } from './apiServers'
import { getToken } from './userApi'

const SONGS_BASE = routeUrl('/songs')
const ACCOUNT_BASE = routeUrl('/accounts')

export interface HistoryPerson { id: number; name: string }

/** One field's change. Long ones (lyrics, anything over 280 characters) only
 *  carry lengths; fetch the text with getSongHistoryField. */
export type HistoryChange =
  | { field: string; long?: false; before: unknown; after: unknown }
  | { field: string; long: true; before_length: number; after_length: number }

export interface HistoryEntry {
  id: number
  action: 'create' | 'update' | 'delete'
  status: 'approved' | 'reversed'
  author: HistoryPerson | null
  at: string
  /** A reviewer changed it before applying. */
  revised: boolean
  summary: string
  changes: HistoryChange[]
}

export interface Paged<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

/** A song's approved changes, newest first, 20 a page. `next` is http://;
 *  page by number. */
export function getSongHistory(songId: number, page = 1, signal?: AbortSignal): Promise<Paged<HistoryEntry>> {
  const qs = page > 1 ? `?page=${page}` : ''
  return authedRequest<Paged<HistoryEntry>>(`${SONGS_BASE}/${songId}/history/${qs}`, { signal }, null)
}

export interface HistoryFieldText { id: number; field: string; before: unknown; after: unknown }

/** The full before and after of one field in one change (for long fields). */
export function getSongHistoryField(songId: number, proposalId: number, field: string, signal?: AbortSignal): Promise<HistoryFieldText> {
  return authedRequest<HistoryFieldText>(
    `${SONGS_BASE}/${songId}/history/${proposalId}/?field=${encodeURIComponent(field)}`, { signal }, null,
  )
}

export interface PublicProposal {
  id: number
  song: { id: number; public_id: number | null; name: string; image_url: string | null } | null
  change_type: 'create' | 'update' | 'delete'
  /** The song's name, or the new song's for a create. */
  title: string
  changed_fields: string[]
  summary: string
  author: HistoryPerson | null
  created_at: string
  vote_count: number
  voted: boolean
  mine: boolean
}

export type SuggestionSort = 'new' | 'votes'

export interface PublicProposalQuery {
  sort?: SuggestionSort
  /** Internal song id. */
  song?: number
  page?: number
  signal?: AbortSignal
}

/** Everyone's pending song proposals, safe fields only (no proposed values;
 *  getPublicProposalDetail has those). Signed in, rows say whether you voted. */
export function getPublicProposals(q: PublicProposalQuery = {}): Promise<Paged<PublicProposal>> {
  const params = new URLSearchParams({ status: 'pending' })
  if (q.sort === 'votes') params.set('sort', 'votes')
  if (q.song) params.set('song', String(q.song))
  if (q.page && q.page > 1) params.set('page', String(q.page))
  return authedRequest<Paged<PublicProposal>>(`${ACCOUNT_BASE}/proposals/public/?${params}`, { signal: q.signal }, getToken())
}

/** One field a pending proposal changes, in full (lyrics included).
 *  `before` is the song as the author saw it; `now` is there only when the
 *  song has changed since. `era` comes as the era's name. */
export interface PendingChange { field: string; before: unknown; after: unknown; now?: unknown }

export interface PublicProposalDetail extends PublicProposal { changes: PendingChange[] }

/** One pending proposal with its full change, so people can see what they
 *  vote on. Signed in only; 404 once it has been reviewed. */
export function getPublicProposalDetail(id: number, signal?: AbortSignal): Promise<PublicProposalDetail> {
  return authedRequest<PublicProposalDetail>(`${ACCOUNT_BASE}/proposals/public/${id}/`, { signal }, getToken())
}

export interface VoteState { id: number; vote_count: number; voted: boolean }

/** Vote for (or take back a vote on) a pending proposal. Not your own. */
export function setProposalVote(id: number, on: boolean): Promise<VoteState> {
  return authedRequest<VoteState>(`${ACCOUNT_BASE}/proposals/${id}/vote/`, { method: on ? 'PUT' : 'DELETE' }, getToken())
}

const LABELS: Record<string, string> = {
  era: 'Era', name: 'Title', original_key: 'Tracker key', category: 'Category', track_titles: 'Track titles',
  credited_artists: 'Credited artists', producers: 'Producers', engineers: 'Engineers',
  recording_locations: 'Recording locations', record_dates: 'Recording dates', length: 'Length',
  bpm: 'BPM', key: 'Key', bitrate: 'Bitrate', additional_information: 'Additional information',
  file_names: 'File names', instrumentals: 'Instrumentals', preview_date: 'Preview date',
  release_date: 'Release date', dates: 'Dates', session_titles: 'Session titles',
  session_tracking: 'Session tracking', instrumental_names: 'Instrumental names', notes: 'Notes',
  groupbuy_info: 'Group buy info', lyrics: 'Lyrics', synced_lyrics: 'Synced lyrics', album: 'Album',
  snippets: 'Snippets', date_leaked: 'Leak date', leak_type: 'Leak type', image_url: 'Cover',
  path: 'Audio file', version_label: 'Version label', version_group_title: 'Version title',
  version_link_songs: 'Linked versions',
}

/** A song field's name as people read it. */
export function fieldLabel(field: string): string {
  return LABELS[field] ?? field.replace(/_/g, ' ')
}

/** A history value as one line of text; '' for empty. */
export function historyValueText(v: unknown): string {
  if (v == null) return ''
  if (Array.isArray(v)) return v.map(historyValueText).filter(Boolean).join(', ')
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v).trim()
}
