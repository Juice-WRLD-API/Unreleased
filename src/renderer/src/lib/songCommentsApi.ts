// Song comments, Spotify-style: anyone reads, signed-in users post, reply
// (one level), like, edit and delete their own; managers and administrators
// delete anyone's. Backend: library/comments.py, docs/26-song-comments.md.
// Songs are addressed by the internal id.
import { authedRequest, defaultParseError } from './apiClient'
import { routeUrl } from './apiServers'
import { getToken } from './userApi'

const LIBRARY_BASE = routeUrl('/library')

// Server limits (library/comments.py).
export const COMMENT_MAX_CHARS = 1000
export const THREAD_REPLY_PREVIEW = 50

export type CommentSort = 'top' | 'new'

export interface CommentAuthor {
  id: number
  display_name: string
  /** An image URL or ''. Custom avatars come as the site-relative
   *  `/juicewrld/accounts/avatar/<id>/?v=` (PersonAvatar resolves it). */
  avatar: string
}

export interface SongComment {
  id: number
  song_id: number
  parent_id: number | null
  body: string
  /** A top-level comment removed while it still has replies. */
  deleted: boolean
  author: CommentAuthor | null
  created_at: string
  edited_at: string | null
  like_count: number
  liked: boolean
  is_mine: boolean
  /** The author, inside the edit window. Older servers leave it out. */
  can_edit?: boolean
  /** When editing closes (ISO). Older servers leave it out. */
  editable_until?: string | null
  can_delete: boolean
  /** Top-level comments only: the moment in the song it's about, or null. */
  position_ms?: number | null
  /** Top-level comments only. */
  reply_count?: number
  replies?: SongComment[]
}

/** Authors can edit a comment this long after posting (the server's EDIT_WINDOW). */
export const COMMENT_EDIT_WINDOW_MS = 5 * 60_000

/** Epoch ms when the comment stops being editable. */
export function commentEditableUntil(c: Pick<SongComment, 'created_at' | 'editable_until'>): number {
  const until = c.editable_until ? Date.parse(c.editable_until) : NaN
  return Number.isFinite(until) ? until : Date.parse(c.created_at) + COMMENT_EDIT_WINDOW_MS
}

export interface SongCommentsPage {
  count: number
  total: number
  page: number
  page_size: number
  has_more: boolean
  sort: CommentSort
  can_moderate: boolean
  results: SongComment[]
}

export interface CommentLikeState {
  id: number
  liked: boolean
  like_count: number
}

/** A timed comment as the summary carries it: enough for a seek-bar marker. */
export interface TimedComment {
  id: number
  position_ms: number
  /** Cut to 280 characters. */
  body: string
  author: CommentAuthor
  like_count: number
}

/** One small call per track change: the count and the seek bar's markers. */
export interface CommentSummary {
  total: number
  /** The 300 most-liked timed comments, sorted by time. */
  timed: TimedComment[]
}

/** The `song_comment.reply` frame on the notifications socket. */
export interface CommentReplyFrame {
  song_id: number
  song_name: string
  comment_id: number
  parent_id: number
  by: string
  text: string
}

const songCommentsUrl = (songId: number): string => `${LIBRARY_BASE}/songs/${songId}/comments/`
const commentUrl = (id: number): string => `${LIBRARY_BASE}/comments/${id}/`

// Posting is limited (30 an hour by default). Say when it opens up again
// rather than DRF's "Expected available in 1234 seconds."
async function parseCommentError(res: Response): Promise<string> {
  if (res.status === 429) {
    const wait = Number(res.headers.get('Retry-After'))
    if (wait > 0) {
      const mins = Math.ceil(wait / 60)
      return `You're commenting a lot. You can post again in ${wait < 90 ? `${Math.ceil(wait)} seconds` : `${mins} minutes`}.`
    }
    return "You're commenting a lot. Try again in a bit."
  }
  return defaultParseError(res)
}

export function getSongComments(
  songId: number,
  opts: { sort?: CommentSort; page?: number; pageSize?: number; signal?: AbortSignal } = {},
): Promise<SongCommentsPage> {
  const q = new URLSearchParams({ sort: opts.sort ?? 'top', page: String(opts.page ?? 1) })
  if (opts.pageSize) q.set('page_size', String(opts.pageSize))
  return authedRequest<SongCommentsPage>(`${songCommentsUrl(songId)}?${q}`, { signal: opts.signal }, getToken())
}

export function getCommentReplies(commentId: number): Promise<{ parent_id: number; results: SongComment[] }> {
  return authedRequest(`${commentUrl(commentId)}replies/`, {}, getToken())
}

/** The thread a comment is in (a reply's id gives its whole thread). */
export function getCommentThread(commentId: number, signal?: AbortSignal): Promise<SongComment> {
  return authedRequest<SongComment>(commentUrl(commentId), { signal }, getToken())
}

export function getCommentSummary(songId: number, signal?: AbortSignal): Promise<CommentSummary> {
  return authedRequest<CommentSummary>(`${songCommentsUrl(songId)}summary/`, { signal }, null)
}

/** `positionMs` pins a top-level comment to a moment in the song. */
export function postSongComment(songId: number, body: string, parentId?: number | null, positionMs?: number | null): Promise<SongComment> {
  const payload: Record<string, unknown> = { body }
  if (parentId) payload.parent_id = parentId
  else if (positionMs != null) payload.position_ms = Math.max(0, Math.round(positionMs))
  return authedRequest<SongComment>(songCommentsUrl(songId), {
    method: 'POST',
    body: JSON.stringify(payload),
    parseError: parseCommentError,
  }, getToken())
}

/** A reply by the comment's id alone; a reply's id joins its thread. */
export function replyToComment(commentId: number, body: string): Promise<SongComment> {
  return authedRequest<SongComment>(`${commentUrl(commentId)}replies/`, {
    method: 'POST',
    body: JSON.stringify({ body }),
    parseError: parseCommentError,
  }, getToken())
}

export function editSongComment(commentId: number, body: string): Promise<SongComment> {
  return authedRequest<SongComment>(commentUrl(commentId), {
    method: 'PATCH',
    body: JSON.stringify({ body }),
  }, getToken())
}

export function deleteSongComment(commentId: number): Promise<void> {
  return authedRequest<void>(commentUrl(commentId), { method: 'DELETE' }, getToken())
}

export function setCommentLiked(commentId: number, liked: boolean): Promise<CommentLikeState> {
  return authedRequest<CommentLikeState>(`${commentUrl(commentId)}like/`, { method: liked ? 'PUT' : 'DELETE' }, getToken())
}

/** "3m", "2h", "5d", then a date, like Spotify's comment stamps. */
export function commentAge(iso: string, now = Date.now()): string {
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: s > 300 * 86400 ? 'numeric' : undefined })
}

/** 83000 -> "1:23", 3723000 -> "1:02:03". */
export function formatCommentTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const sec = String(total % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** "1:23", "1:02:03" or plain seconds ("83") to ms; null when it doesn't read. */
export function parseCommentTime(text: string): number | null {
  const t = text.trim()
  if (!/^\d+(:\d{1,2}){0,2}$/.test(t)) return null
  const parts = t.split(':').map(Number)
  if (parts.slice(1).some((p) => p > 59)) return null
  return parts.reduce((acc, p) => acc * 60 + p, 0) * 1000
}
