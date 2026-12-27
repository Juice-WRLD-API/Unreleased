// Song page extras: listeners also played, recorded the same day, missing
// facts and YouTube/SoundCloud links. Backend: juicewrld/song_extras_views.py,
// docs/33-song-page-extras.md. Songs use the internal id. Listening-now counts
// live in presenceApi.ts.
import { authedRequest } from './apiClient'
import { routeUrl } from './apiServers'
import { getToken } from './userApi'
import type { JWApiSong } from './juicewrldApi'


const SONGS_BASE = routeUrl('/songs')

// --- Related ----------------------------------------------------------------

export interface SongRelated {
  /** Up to 12, best first. Empty until the nightly job has run. */
  also_played: JWApiSong[]
  /** Up to 24, other versions of the same song left out. */
  same_day: JWApiSong[]
  /** "2018-05-05", or null when the song has no exact recording day. */
  recorded_on: string | null
  computed_at: string | null
}

const relatedCache = new Map<number, Promise<SongRelated>>()

/** Cached for the session per song: the server rebuilds these nightly. */
export function getSongRelated(songId: number): Promise<SongRelated> {
  const hit = relatedCache.get(songId)
  if (hit) return hit
  const pending = authedRequest<SongRelated>(`${SONGS_BASE}/${songId}/related/`, {}, null)
  pending.catch(() => relatedCache.delete(songId))
  relatedCache.set(songId, pending)
  return pending
}

// --- Missing facts ----------------------------------------------------------

export const FACT_FIELDS = [
  'producers', 'engineers', 'record_dates', 'date_leaked', 'leak_type',
  'recording_locations', 'lyrics', 'bpm', 'key',
] as const

export type FactField = typeof FACT_FIELDS[number]

export const FACT_LABELS: Record<FactField, string> = {
  producers: 'Producers',
  engineers: 'Engineers',
  record_dates: 'Recording date',
  date_leaked: 'Leak date',
  leak_type: 'Leak type',
  recording_locations: 'Recording location',
  lyrics: 'Lyrics',
  bpm: 'BPM',
  key: 'Key',
}

export const isFactField = (v: string): v is FactField => (FACT_FIELDS as readonly string[]).includes(v)

/** A song's missing facts, from song detail; [] from an older server. */
export function songMissingFacts(song: { missing?: string[] | null }): FactField[] {
  return (song.missing ?? []).filter(isFactField)
}

export interface MissingSongRow {
  id: number
  public_id: number | null
  name: string
  category: JWApiSong['category']
  image_url: string | null
  era: { id: number; name: string } | null
  /** Has audio; these come first. Older servers omit it. */
  playable?: boolean
  missing: FactField[]
}

export interface MissingSongsPage {
  count: number
  next: string | null
  previous: string | null
  results: MissingSongRow[]
}

export interface MissingSongsQuery {
  field?: FactField
  /** Era id or name. */
  era?: string | number
  category?: string
  page?: number
  pageSize?: number
  signal?: AbortSignal
}

/** Songs with facts missing, 50 a page. `next` is http://; use `page`. */
export function getMissingSongs(q: MissingSongsQuery = {}): Promise<MissingSongsPage> {
  const params = new URLSearchParams()
  if (q.field) params.set('field', q.field)
  if (q.era != null && q.era !== '') params.set('era', String(q.era))
  if (q.category) params.set('category', q.category)
  if (q.page && q.page > 1) params.set('page', String(q.page))
  if (q.pageSize) params.set('page_size', String(q.pageSize))
  const qs = params.toString()
  return authedRequest<MissingSongsPage>(`${SONGS_BASE}/missing/${qs ? `?${qs}` : ''}`, { signal: q.signal }, null)
}

// --- Video links ------------------------------------------------------------

export type LinkPlatform = 'youtube' | 'soundcloud'
export type LinkStatus = 'pending' | 'approved' | 'rejected'

export interface SongLinkStats {
  views?: number | null
  likes?: number | null
  comments?: number | null
  unavailable?: boolean
}

export interface SongLink {
  id: number
  song_id: number
  platform: LinkPlatform
  url: string
  title: string
  status: LinkStatus
  stats: SongLinkStats
  stats_at: string | null
  created_at: string | null
  mine: boolean
  /** Trusted readers, and the submitter of a rejected link. */
  review_notes?: string
  /** Trusted readers only. */
  submitted_by?: { id: number; username: string | null } | null
  reviewed_at?: string | null
  /** Review queue rows only. */
  song?: { id: number; public_id: number | null; name: string; category: string; image_url: string | null; era: string | null }
}

export interface SongLinksResponse {
  results: SongLink[]
  can_review: boolean
}

export function getSongLinks(songId: number, signal?: AbortSignal): Promise<SongLinksResponse> {
  return authedRequest<SongLinksResponse>(`${SONGS_BASE}/${songId}/links/`, { signal }, getToken())
}

/** Add a link. A trusted account's is approved at once; anyone else's waits for review. */
export function addSongLink(songId: number, url: string): Promise<SongLink> {
  return authedRequest<SongLink>(`${SONGS_BASE}/${songId}/links/`, {
    method: 'POST',
    body: JSON.stringify({ url }),
  }, getToken())
}

/** Withdraw your own pending link; trusted accounts remove any. */
export function removeSongLink(linkId: number): Promise<void> {
  return authedRequest<void>(`${SONGS_BASE}/links/${linkId}/`, { method: 'DELETE' }, getToken())
}

export interface SongLinkQueuePage {
  count: number
  next: string | null
  previous: string | null
  results: SongLink[]
  /** Every link waiting for review. */
  pending: number
}

/** The review queue (trusted only). */
export function getSongLinkQueue(status: LinkStatus | 'all' = 'pending', page = 1, signal?: AbortSignal): Promise<SongLinkQueuePage> {
  const params = new URLSearchParams({ status })
  if (page > 1) params.set('page', String(page))
  return authedRequest<SongLinkQueuePage>(`${SONGS_BASE}/links/?${params}`, { signal }, getToken())
}

export function reviewSongLink(linkId: number, action: 'approve' | 'reject', notes = ''): Promise<SongLink> {
  return authedRequest<SongLink>(`${SONGS_BASE}/links/${linkId}/review/`, {
    method: 'POST',
    body: JSON.stringify({ action, notes }),
  }, getToken())
}

const compactNumber = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })

/** "1.2M" style, for view and like counts. */
export function compactCount(n: number | null | undefined): string {
  if (n == null) return ''
  return compactNumber.format(n)
}

export const PLATFORM_LABELS: Record<LinkPlatform, string> = { youtube: 'YouTube', soundcloud: 'SoundCloud' }
