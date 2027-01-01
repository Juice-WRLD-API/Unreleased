import { MessageCircle, X } from 'lucide-react'
import { useStore } from '../store/useStore'
import { useVizStore } from '../store/vizStore'
import { trackIdToSongId } from '../lib/userApi'
import { clearCommentFocus, useCommentsPanel } from '../lib/commentsPanel'
import { useWrldCard } from '../hooks/useWrldCard'
import SongComments from './SongComments'

// The playing song's comments as a card in WRLD, where Now Playing (the
// player's comments panel) isn't shown. Opened from WRLD's toolbar, and by
// anything that opens comments while WRLD is up (a reply notice, a seek bar
// marker): openComments in lib/commentsPanel.ts sends those here. The card
// follows the song; files and 999 FM have no comments. Settings > Lyrics &
// WRLD turns it off.

const HEADER = 48

const iconButton = 'p-1 rounded-lg text-white/40 hover:text-white/80 hover:bg-white/10 transition-colors'

export default function WrldCommentsWidget(): JSX.Element | null {
  const songId = useStore((s) => (s.currentTrack && !s.radioFmActive ? trackIdToSongId(s.currentTrack.id) : null))
  const title = useStore((s) => s.currentTrack?.title ?? '')
  const radioFmActive = useStore((s) => s.radioFmActive)
  const playlistRight = useStore((s) => s.desktop.playlist.inWrld && s.desktop.playlist.side === 'right')
  const focus = useCommentsPanel((s) => s.focus)
  const { wrldComments, wrldCommentsOpen, wrldCommentsPlace, wrldCommentsSize, setWrldCommentsOpen, setWrldCommentsPlace, setWrldCommentsSize } = useVizStore()
  const shown = wrldComments && wrldCommentsOpen
  const card = useWrldCard({
    width: 360, height: 520, minWidth: 290, minHeight: 280, header: HEADER,
    place: wrldCommentsPlace,
    // Right of center, clear of a playlist docked on the right.
    defaultPlace: { x: playlistRight ? 0.16 : 0.84, y: 0.5 },
    size: wrldCommentsSize,
    collapsed: false,
    onPlace: setWrldCommentsPlace,
    onSize: setWrldCommentsSize,
  })

  return (
    // z-[15]: over the layout (z-10, later in the page, so at z-10 it covered the card and took its clicks), under the side menu (z-20).
    <div ref={card.layerRef} className="absolute inset-0 z-[15] overflow-hidden pointer-events-none" style={{ left: 'var(--wrld-left, 0px)', right: 'var(--wrld-right, 0px)' }}>
      {shown && card.ready && (
        <section
          aria-label="Comments"
          className="wrld-ink absolute pointer-events-auto flex flex-col rounded-[22px] overflow-hidden border border-white/10 bg-black/45 backdrop-blur-2xl shadow-[0_24px_60px_rgba(0,0,0,0.45)] animate-wrld-view-in"
          style={{ left: card.left, top: card.top, width: card.width, height: card.height }}
        >
          <div
            className={`shrink-0 flex items-center gap-1.5 pl-4 pr-3 select-none touch-none ${card.moving ? 'cursor-grabbing' : 'cursor-grab'}`}
            style={{ height: HEADER }}
            {...card.header}
          >
            <MessageCircle size={14} className="text-[var(--accent)] shrink-0" />
            <span className="text-white/80 text-xs font-bold tracking-[0.1em] uppercase shrink-0">Comments</span>
            {songId != null && title && <span className="text-white/45 text-[11px] truncate min-w-0" title={title}>{title}</span>}
            <button onClick={() => setWrldCommentsOpen(false)} title="Close the comments card" aria-label="Close the comments card" className={`ml-auto shrink-0 ${iconButton}`}>
              <X size={15} />
            </button>
          </div>
          {songId != null ? (
            <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-4">
              <SongComments
                key={songId}
                songId={songId}
                allowTime
                focusCommentId={focus && focus.songId === songId ? focus.commentId : null}
                onFocused={clearCommentFocus}
              />
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-6 gap-2">
              <MessageCircle size={24} className="text-white/35" />
              <p className="text-white/55 text-sm">
                {radioFmActive ? 'Comments aren’t open on 999 FM.' : 'Play a song from the catalogue to see its comments.'}
              </p>
            </div>
          )}
          <div
            role="separator"
            aria-label="Resize the comments card (double-click for the default size)"
            title="Drag to resize; double-click for the default size"
            className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize touch-none group"
            {...card.corner}
            onDoubleClick={() => setWrldCommentsSize(null)}
          >
            <span className="absolute right-1 bottom-1 w-2 h-2 border-r-2 border-b-2 border-white/25 rounded-br-[3px] group-hover:border-white/60 transition-colors" />
          </div>
        </section>
      )}
    </div>
  )
}
