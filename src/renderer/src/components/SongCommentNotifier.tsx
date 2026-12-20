import { useEffect } from 'react'
import { subscribeNotifications } from '../lib/notificationSocket'
import { showNotificationBanner } from '../lib/chatNotifications'
import { recordNotification, type NotificationTarget } from '../lib/notificationHistory'
import { openNotificationTarget } from '../lib/openNotification'
import { asReplyNotice, getReplyNotices, markReplyNoticesSeen, replyNoticeTitle, type ReplyNotice } from '../lib/replyNoticesApi'
import { refreshCommentSummary } from '../lib/commentsPanel'
import { forgetSongComments } from './SongComments'

// Replies missed while away: banners for the newest few, the rest only go to
// the notification area.
const CATCHUP_BANNERS = 3

// Shown this session: a live push can also be in a list fetched meanwhile.
const shown = new Set<number>()

function present(n: ReplyNotice, banner: boolean): void {
  if (n.notice_id != null) {
    if (shown.has(n.notice_id)) return
    shown.add(n.notice_id)
  }
  if (n.type === 'song_comment') {
    refreshCommentSummary(n.song_id)
    forgetSongComments(n.song_id)
  }
  const isComment = n.type === 'song_comment'
  const id = isComment ? n.comment_id : n.reply_id
  const tag = isComment ? `song-comment-${id}` : `song-review-reply-${id}`
  const target: NotificationTarget = isComment
    ? { view: 'song', songId: n.song_id, commentId: n.comment_id }
    : { view: 'song', songId: n.song_id, reviewId: n.rating_id }
  const sent = n.created_at ? Date.parse(n.created_at) : NaN
  const at = Number.isFinite(sent) ? sent : undefined
  const entry = { kind: 'app' as const, title: replyNoticeTitle(n), body: n.text ?? '', target, at }
  if (banner) showNotificationBanner({ ...entry, id, tag, onOpen: () => openNotificationTarget(target) })
  else recordNotification({ ...entry, id: tag })
}

function markSeen(notices: ReplyNotice[]): void {
  const ids = notices.flatMap((n) => (n.notice_id != null ? [n.notice_id] : []))
  // A failed call only means the reply is shown once more next time.
  if (ids.length) void markReplyNoticesSeen(ids).catch(() => {})
}

async function catchUp(): Promise<void> {
  let missed: ReplyNotice[]
  try {
    missed = await getReplyNotices()
  } catch {
    return // offline, or a server without stored notices
  }
  missed.forEach((n, i) => present(n, i >= missed.length - CATCHUP_BANNERS))
  markSeen(missed)
}

// Someone replied to one of your song comments or reviews (notifications
// socket): a banner that opens the reply, plus an entry in the notification
// area. Each time the socket signs in, it also fetches the replies that came
// while it wasn't connected. Main window only, or pop-outs would raise it twice.
export default function SongCommentNotifier(): null {
  useEffect(() => subscribeNotifications((frame) => {
    if (frame.type === 'authenticated') { void catchUp(); return }
    const notice = asReplyNotice(frame)
    if (!notice) return
    present(notice, true)
    markSeen([notice])
  }), [])
  return null
}
