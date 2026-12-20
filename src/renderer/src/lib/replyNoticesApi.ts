// Replies to your song comments and reviews: pushed on the notifications
// socket while connected, and stored on the server so one that came while the
// app was closed shows at the next launch. Backend: library/reply_notices.py,
// docs/26-song-comments.md ("Reply notices").
import { authedRequest } from './apiClient'
import { routeUrl } from './apiServers'
import { getToken } from './userApi'

const NOTICES_URL = `${routeUrl('/library')}/reply-notices/`

interface ReplyNoticeBase {
  action: 'reply'
  song_id: number
  song_name: string
  by: string
  /** The first 140 characters of the reply. */
  text: string
  /** Servers that don't store notices leave these two out. */
  notice_id?: number
  /** False when the reply answers someone else in a thread you started. */
  direct?: boolean
  /** Only in the list, not on the socket. */
  created_at?: string
}

export type ReplyNotice =
  | (ReplyNoticeBase & { type: 'song_comment'; comment_id: number; parent_id: number })
  | (ReplyNoticeBase & { type: 'song_rating'; rating_id: number; reply_id: number })

/** A reply frame from the notifications socket, or null for any other frame. */
export function asReplyNotice(frame: { type: string; action?: string }): ReplyNotice | null {
  if (frame.action !== 'reply') return null
  const f = frame as Partial<Record<string, unknown>> & { type: string }
  if (typeof f.song_id !== 'number') return null
  const ok = (f.type === 'song_comment' && typeof f.comment_id === 'number')
    || (f.type === 'song_rating' && typeof f.rating_id === 'number' && typeof f.reply_id === 'number')
  return ok ? (f as unknown as ReplyNotice) : null
}

export function replyNoticeTitle(n: ReplyNotice): string {
  const what = n.type === 'song_rating' ? 'replied to your review' : n.direct === false ? 'replied in your thread' : 'replied to your comment'
  return `${n.by || 'Someone'} ${what}${n.song_name ? ` on ${n.song_name}` : ''}`
}

/** Replies you haven't been shown on any device, oldest first. */
export async function getReplyNotices(signal?: AbortSignal): Promise<ReplyNotice[]> {
  const { results } = await authedRequest<{ results: ReplyNotice[] }>(NOTICES_URL, { signal }, getToken())
  return results
}

export function markReplyNoticesSeen(ids: number[]): Promise<{ seen: number }> {
  return authedRequest(`${NOTICES_URL}seen/`, { method: 'POST', body: JSON.stringify({ ids }) }, getToken())
}
