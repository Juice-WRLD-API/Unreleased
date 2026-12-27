// Star ratings and reviews: signed-in listeners rate a song 1-5 stars and can
// add a written review; reviews get helpful votes and one reply per person.
// Managers and administrators remove anyone's. Backend: library/ratings.py,
// docs/31-ratings-and-reviews.md. Songs are addressed by the internal id.
import { authedRequest, defaultParseError } from './apiClient'
import { routeUrl } from './apiServers'
import { getToken } from './userApi'
import type { CommentAuthor } from './songCommentsApi'

const LIBRARY_BASE = routeUrl('/library')

// Server limits (library/ratings.py).
export const REVIEW_MAX_CHARS = 2000
export const RATING_REPLY_MAX_CHARS = 1000

export type RatingSort = 'helpful' | 'new'

export interface RatingReply {
  id: number
  rating_id: number
  body: string
  author: CommentAuthor
  created_at: string
  edited_at: string | null
  is_mine: boolean
  can_delete: boolean
}

export interface SongReview {
  id: number
  song_id: number
  stars: number
  /** '' for a rating with no written review. */
  review: string
  author: CommentAuthor
  created_at: string
  edited_at: string | null
  helpful_count: number
  helpful: boolean
  is_mine: boolean
  can_delete: boolean
  reply_count: number
  replies: RatingReply[]
}

/** Star counts keyed "1" to "5". */
export type RatingHistogram = Record<'1' | '2' | '3' | '4' | '5', number>

/** What every rating write returns, and the head of the list. */
export interface RatingSummary {
  song_id: number
  rating_avg: number | null
  rating_count: number
  histogram: RatingHistogram
  /** The caller's own rating, or null (always null signed out). */
  mine: SongReview | null
}

export interface SongReviewsPage extends RatingSummary {
  /** Ratings with a written review. */
  count: number
  page: number
  page_size: number
  has_more: boolean
  sort: RatingSort
  can_moderate: boolean
  results: SongReview[]
}

export interface TopRatedRow {
  rank: number
  song: { id: number; public_id: number; name: string; category: string; image_url: string | null; era: string | null }
  rating_avg: number
  rating_count: number
  /** The Bayesian score the list is ordered by. */
  score: number
}

export interface TopRatedList {
  min_count: number
  mean: number
  results: TopRatedRow[]
}

const ratingsUrl = (songId: number): string => `${LIBRARY_BASE}/songs/${songId}/ratings/`
const myRatingUrl = (songId: number): string => `${LIBRARY_BASE}/songs/${songId}/rating/`
const reviewUrl = (id: number): string => `${LIBRARY_BASE}/ratings/${id}/`

async function parseRatingError(res: Response): Promise<string> {
  if (res.status === 429) {
    const wait = Number(res.headers.get('Retry-After'))
    if (wait > 0) {
      const mins = Math.ceil(wait / 60)
      return `You're rating a lot. Try again in ${wait < 90 ? `${Math.ceil(wait)} seconds` : `${mins} minutes`}.`
    }
    return "You're rating a lot. Try again in a bit."
  }
  return defaultParseError(res)
}

export function getSongReviews(
  songId: number,
  opts: { sort?: RatingSort; page?: number; pageSize?: number; signal?: AbortSignal } = {},
): Promise<SongReviewsPage> {
  const q = new URLSearchParams({ sort: opts.sort ?? 'helpful', page: String(opts.page ?? 1) })
  if (opts.pageSize) q.set('page_size', String(opts.pageSize))
  return authedRequest<SongReviewsPage>(`${ratingsUrl(songId)}?${q}`, { signal: opts.signal }, getToken())
}

/** Sets your stars. Leave `review` out to keep the one there; '' clears it. */
export function putSongRating(songId: number, stars: number, review?: string): Promise<RatingSummary> {
  const payload: Record<string, unknown> = { stars }
  if (review !== undefined) payload.review = review
  return authedRequest<RatingSummary>(myRatingUrl(songId), {
    method: 'PUT',
    body: JSON.stringify(payload),
    parseError: parseRatingError,
  }, getToken())
}

export function clearSongRating(songId: number): Promise<RatingSummary> {
  return authedRequest<RatingSummary>(myRatingUrl(songId), { method: 'DELETE' }, getToken())
}

export function getSongReview(id: number, signal?: AbortSignal): Promise<SongReview> {
  return authedRequest<SongReview>(reviewUrl(id), { signal }, getToken())
}

/** Deletes a review and its stars: your own, or anyone's as a moderator. */
export function deleteSongReview(id: number): Promise<void> {
  return authedRequest<void>(reviewUrl(id), { method: 'DELETE' }, getToken())
}

export function setReviewHelpful(id: number, helpful: boolean): Promise<{ id: number; helpful: boolean; helpful_count: number }> {
  return authedRequest(`${reviewUrl(id)}helpful/`, { method: helpful ? 'PUT' : 'DELETE' }, getToken())
}

export function getReviewReplies(id: number): Promise<{ rating_id: number; results: RatingReply[] }> {
  return authedRequest(`${reviewUrl(id)}reply/`, {}, getToken())
}

/** Writes your one reply to a review; writing again edits it. */
export function putReviewReply(id: number, body: string): Promise<RatingReply> {
  return authedRequest<RatingReply>(`${reviewUrl(id)}reply/`, {
    method: 'PUT',
    body: JSON.stringify({ body }),
    parseError: parseRatingError,
  }, getToken())
}

/** Deletes a reply by its id: your own, or anyone's as a moderator. */
export function deleteReviewReply(replyId: number): Promise<void> {
  return authedRequest<void>(`${LIBRARY_BASE}/ratings/replies/${replyId}/`, { method: 'DELETE' }, getToken())
}

export function getTopRated(
  opts: { minCount?: number; limit?: number; era?: string; category?: string; signal?: AbortSignal } = {},
): Promise<TopRatedList> {
  const q = new URLSearchParams()
  if (opts.minCount) q.set('min_count', String(opts.minCount))
  if (opts.limit) q.set('limit', String(opts.limit))
  if (opts.era) q.set('era', opts.era)
  if (opts.category) q.set('category', opts.category)
  const qs = q.toString()
  const url = `${LIBRARY_BASE}/ratings/top/${qs ? `?${qs}` : ''}`
  return authedRequest<TopRatedList>(url, { signal: opts.signal, cacheKey: url }, null)
}

/** 4.333 -> "4.3". */
export function formatStars(avg: number | null | undefined): string {
  return avg == null ? '' : avg.toFixed(1)
}
