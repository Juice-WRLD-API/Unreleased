import { MessageCircle } from 'lucide-react'
import { useStore } from '../store/useStore'
import { trackIdToSongId } from '../lib/userApi'
import { toggleComments, useCommentSummary, useCommentsPanel } from '../lib/commentsPanel'

// The player bar's comment button: the playing song's comment count, opening
// Now Playing on its comments. Catalogue songs only; files have no comments.
// Its own component so the count never re-renders the Player body.
export default function CommentsBarButton(): JSX.Element | null {
  const songId = useStore((s) => (s.currentTrack && !s.radioFmActive ? trackIdToSongId(s.currentTrack.id) : null))
  const npOpen = useStore((s) => s.showNowPlaying)
  const commentsOpen = useCommentsPanel((s) => s.open)
  const active = npOpen && commentsOpen
  const summary = useCommentSummary(songId)
  if (songId == null) return null
  const total = summary?.total ?? 0
  return (
    <button
      onClick={toggleComments}
      className={`bar-tool ${active ? 'is-on' : ''}`}
      title={total ? `${total} comment${total === 1 ? '' : 's'}` : 'Comments'}
      aria-pressed={active}
    >
      <MessageCircle size={16} />
      {total > 0 && (
        <span className="bar-badge">
          {total > 99 ? '99+' : total}
        </span>
      )}
    </button>
  )
}
