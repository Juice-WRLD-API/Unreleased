import { useEffect, useState } from 'react'
import { ChevronDown, Image as ImageIcon, Loader2 } from 'lucide-react'
import CoverCard, { useCoverMenu } from './CoverCard'
import { getSongCovers, type GalleryCover } from '../lib/coverGalleryApi'
import { onCoverChange, openCover, withCover } from '../lib/coverViewer'

// "Covers (N)" on a song: the gallery covers under Cover Arts/ linked to it,
// as square cards that open in the cover viewer, with Use as my cover and
// Download on each. Shown in Song info and on the song page. The song's own
// art is already the page's hero, so only fan and official files show here.

const FIRST = 8

export default function SongCovers({ songId, className = '' }: { songId: number; className?: string }): JSX.Element | null {
  const [list, setList] = useState<GalleryCover[] | null>(null)
  const [error, setError] = useState(false)
  const [all, setAll] = useState(false)
  const menu = useCoverMenu()

  useEffect(() => {
    setList(null)
    setError(false)
    setAll(false)
    let live = true
    getSongCovers(songId)
      .then((res) => { if (live) setList(res.results) })
      .catch(() => { if (live) setError(true) })
    return () => { live = false }
  }, [songId])

  // A song fix elsewhere: a cover moved to another song leaves this list.
  useEffect(() => onCoverChange((c) => setList((prev) => {
    if (!prev) return prev
    if (c.song?.id !== songId) return prev.some((x) => x.id === c.id) ? prev.filter((x) => x.id !== c.id) : prev
    return prev.some((x) => x.id === c.id) ? withCover(prev, c) : [...prev, c]
  })), [songId])

  if (error || (list && list.length === 0)) return null
  const shown = list ? (all ? list : list.slice(0, FIRST)) : []

  return (
    <section className={className}>
      <div className="flex items-center gap-2 mb-2.5">
        <ImageIcon size={14} className="text-text-muted" />
        <h3 className="text-[10px] font-semibold uppercase tracking-widest text-text-muted">
          Covers{list ? ` (${list.length})` : ''}
        </h3>
      </div>
      {!list ? (
        <div className="flex items-center gap-2 text-text-muted text-xs py-3"><Loader2 size={13} className="animate-spin" /> Loading covers…</div>
      ) : (
        <>
          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(7rem, 1fr))' }}>
            {shown.map((c, i) => (
              <CoverCard key={c.id} cover={c} inSong onView={() => openCover(list, i)} onMenu={menu.open} />
            ))}
          </div>
          {list.length > FIRST && (
            <button
              onClick={() => setAll((v) => !v)}
              className="mt-2.5 flex items-center gap-1 text-xs text-text-muted hover:text-text-primary transition-colors"
            >
              <ChevronDown size={13} className={`transition-transform duration-300 ${all ? 'rotate-180' : ''}`} />
              {all ? 'Show fewer' : `Show all ${list.length}`}
            </button>
          )}
        </>
      )}
      {menu.element}
    </section>
  )
}
