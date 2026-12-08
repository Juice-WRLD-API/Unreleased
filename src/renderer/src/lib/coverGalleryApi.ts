// The cover gallery: every image under Cover Arts/ in Files (every channel),
// indexed by the backend and matched to catalogue songs by file name. Reading
// is public; trusted accounts fix a cover's song, anyone else signed in
// suggests the fix. Songs use the internal id.
// Backend: juicewrld/cover_views.py, docs/38-cover-gallery.md.
import { apiRequest, authedRequest } from './apiClient'
import { routeUrl } from './apiServers'
import { buildStreamUrl } from './juicewrldApi'
import { getToken } from './userApi'

const COVERS_BASE = routeUrl('/covers')

export type CoverSort = 'az' | 'new' | 'artist'
export type CoverConfidence = 'exact' | 'alt-title' | 'fuzzy' | 'submission' | 'editor' | ''

export const COVER_SORTS: CoverSort[] = ['az', 'new', 'artist']
export const COVER_SORT_LABELS: Record<CoverSort, string> = { az: 'A-Z', new: 'Newest', artist: 'By artist' }

export interface CoverSong {
  id: number
  public_id: number | null
  name: string
  category: string
  image_url: string | null
  era: string | null
}

export interface GalleryCover {
  id: number
  path: string
  /** '' for the primary channel. */
  channel: string
  /** The folder under Cover Arts/, or the submitter for community covers. */
  artist: string
  /** The file name with its variant words cut off. */
  title: string
  /** "v2 · no text"; '' for the plain cover. */
  variant: string
  width: number | null
  height: number | null
  size: number
  modified: string | null
  match_confidence: CoverConfidence
  edited: boolean
  /** Relative to the API base. */
  thumb_url: string
  song: CoverSong | null
}

export interface CoverPage {
  count: number
  next: string | null
  previous: string | null
  results: GalleryCover[]
}

export interface CoverArtist {
  artist: string
  count: number
  sample: GalleryCover | null
}

export interface CoverArtists {
  artists: CoverArtist[]
  total: number
  unmatched: number
}

export interface SongCovers {
  /** The song's own art (site-relative), when it has one. */
  official: { image_url: string } | null
  count: number
  results: GalleryCover[]
}

export interface CoverQuery {
  song?: number
  artist?: string
  q?: string
  sort?: CoverSort
  /** false: only covers with no song; true: only linked ones. */
  matched?: boolean
  page?: number
  pageSize?: number
  signal?: AbortSignal
}

function listUrl(q: CoverQuery): string {
  const p = new URLSearchParams()
  if (q.song != null) p.set('song', String(q.song))
  if (q.artist) p.set('artist', q.artist)
  if (q.q?.trim()) p.set('q', q.q.trim())
  if (q.sort && q.sort !== 'az') p.set('sort', q.sort)
  if (q.matched != null) p.set('matched', q.matched ? '1' : '0')
  if (q.page && q.page > 1) p.set('page', String(q.page))
  if (q.pageSize) p.set('page_size', String(q.pageSize))
  const qs = p.toString()
  return `${COVERS_BASE}/${qs ? `?${qs}` : ''}`
}

/** One page of the gallery (60 by default, A-Z). */
export function getCovers(q: CoverQuery = {}): Promise<CoverPage> {
  const url = listUrl(q)
  return apiRequest<CoverPage>(url, { signal: q.signal, cacheKey: url })
}

/** Every artist with their cover count, most covers first. */
export function getCoverArtists(signal?: AbortSignal): Promise<CoverArtists> {
  const url = `${COVERS_BASE}/artists/`
  return apiRequest<CoverArtists>(url, { signal, cacheKey: url })
}

export function getCover(id: number, signal?: AbortSignal): Promise<GalleryCover> {
  return apiRequest<GalleryCover>(`${COVERS_BASE}/${id}/`, { signal })
}

// Song info, the song page and the terminal often ask for the same song's
// covers within a minute, so they're kept briefly.
const SONG_TTL_MS = 5 * 60 * 1000
const songCovers = new Map<number, { at: number; value: Promise<SongCovers> }>()

/** The song's own art plus every gallery cover linked to it. */
export function getSongCovers(songId: number): Promise<SongCovers> {
  const held = songCovers.get(songId)
  if (held && Date.now() - held.at < SONG_TTL_MS) return held.value
  const value = apiRequest<SongCovers>(routeUrl(`/songs/${songId}/covers/`))
  value.catch(() => songCovers.delete(songId))
  songCovers.set(songId, { at: Date.now(), value })
  return value
}

export function forgetSongCovers(songId?: number): void {
  if (songId == null) songCovers.clear()
  else songCovers.delete(songId)
}

/** Trusted accounts: link a cover to another song (null unlinks it). */
export async function updateCover(id: number, song: number | null): Promise<GalleryCover> {
  const updated = await authedRequest<GalleryCover>(`${COVERS_BASE}/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify({ song }),
  }, getToken())
  forgetSongCovers()
  return updated
}

// ─── Suggestions (open editing) ──────────────────────────────────────────────

export type CoverSuggestionStatus = 'pending' | 'approved' | 'rejected'
type SuggestedSong = { song?: number | null; song_name?: string | null }

export interface CoverSuggestion {
  id: number
  cover: GalleryCover
  username: string | null
  user_id: number
  proposed_data: SuggestedSong
  original_snapshot: SuggestedSong
  notes: string
  status: CoverSuggestionStatus
  reviewer_username: string | null
  review_notes: string
  created_at: string | null
  reviewed_at: string | null
}

export interface CoverSuggestionPage {
  count: number
  limit: number
  offset: number
  results: CoverSuggestion[]
}

/** Sends a song fix for review. A second one for the same cover replaces your
 *  pending one; a trusted account's comes back already `approved`. */
export async function suggestCoverSong(id: number, song: number | null, notes = ''): Promise<CoverSuggestion> {
  const sent = await authedRequest<CoverSuggestion>(`${COVERS_BASE}/${id}/suggest/`, {
    method: 'POST',
    body: JSON.stringify({ song, notes }),
  }, getToken())
  if (sent.status === 'approved') forgetSongCovers()
  return sent
}

/** Your own suggestions, or with `queue` (trusted accounts) everyone's. */
export function getCoverSuggestions(opts: {
  queue?: boolean; status?: CoverSuggestionStatus | ''; cover?: number; limit?: number; offset?: number
} = {}, signal?: AbortSignal): Promise<CoverSuggestionPage> {
  const q = new URLSearchParams()
  if (opts.queue) q.set('queue', '1')
  if (opts.status !== undefined) q.set('status', opts.status)
  if (opts.cover) q.set('cover', String(opts.cover))
  if (opts.limit) q.set('limit', String(opts.limit))
  if (opts.offset) q.set('offset', String(opts.offset))
  const qs = q.toString()
  return authedRequest<CoverSuggestionPage>(`${COVERS_BASE}/suggestions/${qs ? `?${qs}` : ''}`, { signal }, getToken())
}

/** Takes back your own pending suggestion. */
export async function withdrawCoverSuggestion(id: number): Promise<void> {
  await authedRequest<unknown>(`${COVERS_BASE}/suggestions/${id}/`, { method: 'DELETE' }, getToken())
}

/** Trusted accounts: approve (applies the song) or reject a suggestion. */
export async function reviewCoverSuggestion(id: number, action: 'approve' | 'reject', reviewNotes = ''): Promise<CoverSuggestion> {
  const done = await authedRequest<CoverSuggestion>(`${COVERS_BASE}/suggestions/${id}/review/`, {
    method: 'POST',
    body: JSON.stringify({ action, review_notes: reviewNotes }),
  }, getToken())
  if (action === 'approve') forgetSongCovers()
  return done
}

// ─── Media URLs (no requests) ────────────────────────────────────────────────

const channelOf = (c: Pick<GalleryCover, 'channel'>): string | undefined => c.channel || undefined

/** The full-size file. */
export function coverFullUrl(c: Pick<GalleryCover, 'path' | 'channel'>): string {
  return buildStreamUrl(c.path, channelOf(c))
}

/** The server's small copy of the file, the fallback when the thumbnail fails. */
export function coverSmallUrl(c: Pick<GalleryCover, 'path' | 'channel'>): string {
  return `${coverFullUrl(c)}&small=1`
}

/** Thumbnail first, then the small copy. Never the full file: some are 40 MB. */
export function coverThumbSources(c: Pick<GalleryCover, 'path' | 'channel' | 'thumb_url'>): string[] {
  return [routeUrl(c.thumb_url), coverSmallUrl(c)]
}

/** What a song's personal cover (songPrefs.cover_url) stores for this cover:
 *  the bare path for the primary channel (resolvePrefCoverUrl loads it), the
 *  full stream URL for any other channel, since a bare path has no channel. */
export function coverPrefValue(c: Pick<GalleryCover, 'path' | 'channel'>): string {
  return c.channel ? coverFullUrl(c) : c.path
}

/** True when `prefCover` (a song's cover_url) points at this cover. */
export function isPrefCover(c: Pick<GalleryCover, 'path' | 'channel'>, prefCover: string | null | undefined): boolean {
  return !!prefCover && (prefCover === c.path || prefCover === coverFullUrl(c))
}

/** The file name to save it under. */
export function coverFileName(c: Pick<GalleryCover, 'path'>): string {
  return c.path.split('/').pop() || 'cover'
}

// ─── Labels ──────────────────────────────────────────────────────────────────

/** What a card calls the cover: its song, else its file title. */
export function coverLabel(c: GalleryCover): string {
  return c.song?.name ?? c.title
}

/** "3000 × 3000 · 8.1 MB". */
export function coverSizeText(c: Pick<GalleryCover, 'width' | 'height' | 'size'>): string {
  const dims = c.width && c.height ? `${c.width} × ${c.height}` : ''
  const mb = c.size >= 1024 * 1024 ? `${(c.size / 1024 / 1024).toFixed(1)} MB` : c.size ? `${Math.max(1, Math.round(c.size / 1024))} KB` : ''
  return [dims, mb].filter(Boolean).join(' · ')
}

/** "Community-Made" reads better as "Community". */
export function coverArtistLabel(artist: string): string {
  return artist === 'Community-Made' ? 'Community' : artist || 'Unknown artist'
}
