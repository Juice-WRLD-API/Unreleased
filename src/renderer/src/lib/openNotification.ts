// Follows a notification area entry's target (see lib/notificationHistory) -
// the same place its banner went when clicked. Separate from the history
// module because it needs both stores, and the chat store records into the
// history, so importing them there would be a cycle.
import { useChatStore } from '../store/chatStore'
import { useStore } from '../store/useStore'
import type { NotificationTarget } from './notificationHistory'
import { openComments } from './commentsPanel'
import { openReview } from './reviewFocus'
import { getSongById, songToTrack } from './juicewrldApi'

export function openNotificationTarget(target: NotificationTarget): void {
  if (target.view === 'lyrics') {
    // A finished lyrics job: the Synced lyrics dialog, open on that job.
    useStore.getState().openLyricsGen({ tab: 'jobs', jobId: target.jobId })
    return
  }
  if (target.view === 'song') {
    // A reply to a review: the song's page, at that review.
    if (target.reviewId != null) { openReview(target.songId, target.reviewId); return }
    // A reply to a song comment: play the song (unless it's on already) and
    // open Now Playing's comments on that thread. Older entries carry no
    // comment and open Song info, where the comments also are.
    if (target.commentId == null) {
      useStore.getState().setInfoSongId(target.songId)
      return
    }
    const st = useStore.getState()
    const playing = st.currentTrack?.id === `jw-${target.songId}` && !st.radioFmActive
    const open = (): void => openComments({ songId: target.songId, commentId: target.commentId as number })
    if (playing) { open(); return }
    getSongById(target.songId)
      .then((song) => { useStore.getState().playTrack(songToTrack(song)); open() })
      .catch(() => useStore.getState().setInfoSongId(target.songId))
    return
  }
  if (target.view === 'lore') {
    // A reviewed Lore suggestion: the Lore page, where "Your suggestions" lists it.
    useStore.getState().setActiveView('lore')
    return
  }
  if (target.view === 'news') {
    useStore.getState().setActiveView('news')
    // Same hand-off as NewsNotifier: NewsView reads this on mount, or the
    // event if it's already open.
    try {
      sessionStorage.setItem('news:openPostId', String(target.postId))
    } catch {}
    window.dispatchEvent(new CustomEvent('news:open', { detail: target.postId }))
    return
  }
  useStore.setState({ activeView: 'chat' })
  const chat = useChatStore.getState()
  const room = target.room
  if (room) {
    const path = room.kind === 'channel' ? `/chat/c/${room.id}` : `/chat/dm/${room.id}`
    if (window.location.pathname !== path) window.history.pushState({ view: 'chat' }, '', path)
    chat.openRoom(room)
  } else if (!chat.active) {
    // A device alert's approve prompt lives in the room pane, so make sure
    // one is open.
    const conv = chat.conversations[0]
    if (conv) chat.openRoom({ kind: 'conversation', id: conv.id })
  }
}
