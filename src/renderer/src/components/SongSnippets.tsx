import { useEffect, useState } from 'react'
import { ChevronDown, Clapperboard, Loader2 } from 'lucide-react'
import SnippetCard, { useSnippetMenu } from './SnippetCard'
import { getSongSnippets, type Snippet } from '../lib/snippetsApi'
import { onSnippetChange, openSnippet, withSnippet } from '../lib/snippetViewer'

// "Snippets (N)" on a song: the videos under Snippets/ linked to it, newest
// first, as poster cards that play in the snippet viewer. Shown in Song info
// and on the song page. Skips the request when the song says it has none.

const FIRST = 6

export default function SongSnippets({ songId, count, className = '' }: {
  songId: number
  /** The song payload's snippet_count; undefined when the server didn't send one. */
  count?: number
  className?: string
}): JSX.Element | null {
  const [list, setList] = useState<Snippet[] | null>(null)
  const [error, setError] = useState(false)
  const [all, setAll] = useState(false)
  const menu = useSnippetMenu()

  useEffect(() => {
    setList(null)
    setError(false)
    setAll(false)
    if (count === 0) return
    let live = true
    getSongSnippets(songId)
      .then((l) => { if (live) setList(l) })
      .catch(() => { if (live) setError(true) })
    return () => { live = false }
  }, [songId, count])

  // An editor's fix elsewhere: a clip moved to another song leaves this list.
  useEffect(() => onSnippetChange((s) => setList((prev) => {
    if (!prev) return prev
    if (s.song?.id !== songId) return prev.some((x) => x.id === s.id) ? prev.filter((x) => x.id !== s.id) : prev
    return prev.some((x) => x.id === s.id) ? withSnippet(prev, s) : [s, ...prev]
  })), [songId])

  if (count === 0 || error || (list && list.length === 0)) return null

  const shown = list ? (all ? list : list.slice(0, FIRST)) : []
  const watch = (i: number): void => {
    if (list) openSnippet(list, i)
  }

  return (
    <section className={className}>
      <div className="flex items-center gap-2 mb-2.5">
        <Clapperboard size={14} className="text-text-muted" />
        <h3 className="text-[10px] font-semibold uppercase tracking-widest text-text-muted">
          Snippets{list ? ` (${list.length})` : count ? ` (${count})` : ''}
        </h3>
      </div>
      {!list ? (
        <div className="flex items-center gap-2 text-text-muted text-xs py-3"><Loader2 size={13} className="animate-spin" /> Loading snippets…</div>
      ) : (
        <>
          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(8.5rem, 1fr))' }}>
            {shown.map((s, i) => (
              <SnippetCard key={s.id} snippet={s} inSong onWatch={() => watch(i)} onMenu={menu.open} />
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
