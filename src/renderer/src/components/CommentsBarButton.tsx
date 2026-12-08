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
      className={`relative transition-colors ${active ? 'text-accent' : 'text-text-secondary hover:text-text-primary'}`}
      title={total ? `${total} comment${total === 1 ? '' : 's'}` : 'Comments'}
      aria-pressed={active}
    >
      <MessageCircle size={16} />
      {total > 0 && (
        <span className="absolute -top-1.5 -right-2 min-w-3.5 h-3.5 px-0.5 text-[9px] font-bold bg-accent text-black rounded-full flex items-center justify-center leading-none tabular-nums">
          {total > 99 ? '99+' : total}
        </span>
      )}
    </button>
  )
}
