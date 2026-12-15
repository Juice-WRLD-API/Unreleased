import { useEffect } from 'react'
import { subscribeNotifications } from '../lib/notificationSocket'
import { showNotificationBanner } from '../lib/chatNotifications'
import { openNotificationTarget } from '../lib/openNotification'
import type { CommentReplyFrame } from '../lib/songCommentsApi'
import { refreshCommentSummary } from '../lib/commentsPanel'
import { forgetSongComments } from './SongComments'

// Someone replied to one of your song comments (notifications socket,
// `song_comment.reply`): a banner that plays the song and opens Now Playing's
// comments on the reply, plus an entry in the notification area. Main window only, or pop-outs would raise
// it twice.
export default function SongCommentNotifier(): null {
  useEffect(() => subscribeNotifications((frame) => {
    if (frame.type !== 'song_comment' || frame.action !== 'reply') return
    const f = frame as unknown as CommentReplyFrame
    if (typeof f.song_id !== 'number' || typeof f.comment_id !== 'number') return
    refreshCommentSummary(f.song_id)
    forgetSongComments(f.song_id)
    const target = { view: 'song' as const, songId: f.song_id, commentId: f.comment_id }
    showNotificationBanner({
      id: f.comment_id,
      tag: `song-comment-${f.comment_id}`,
      kind: 'app',
      title: `${f.by || 'Someone'} replied to your comment${f.song_name ? ` on ${f.song_name}` : ''}`,
      body: f.text ?? '',
      target,
      onOpen: () => openNotificationTarget(target),
    })
  }), [])
  return null
}
