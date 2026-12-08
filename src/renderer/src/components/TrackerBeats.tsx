import { useEffect, useMemo, useState } from 'react'
import { Piano } from 'lucide-react'
import { loadBeatIndex, matchBeats, type BeatEntry } from '../lib/beatIndex'

// The Tracker's Beats strip: when the typed words match beat names, each
// one with how many songs use it. Picking one runs `beat:"<name>"`.
// The index loads the first time there's something to match.

export default function TrackerBeats({ query, onPick, className = '', scroll = false }: {
  /** The query's plain words (field tokens already taken out). */
  query: string
  onPick: (name: string) => void
  className?: string
  /** One row that scrolls sideways (phones) instead of wrapping. */
  scroll?: boolean
}): JSX.Element | null {
  const [index, setIndex] = useState<BeatEntry[] | null>(null)
  const wanted = query.trim().length >= 2
  useEffect(() => {
    if (!wanted || index) return
    let cancelled = false
    loadBeatIndex().then((i) => { if (!cancelled) setIndex(i) }).catch(() => {})
    return () => { cancelled = true }
  }, [wanted, index])

  const hits = useMemo(() => (index && wanted ? matchBeats(index, query, 8) : []), [index, query, wanted])
  if (!hits.length) return null
  return (
    <div className={`flex items-center gap-1.5 ${scroll ? 'overflow-x-auto no-scrollbar' : 'flex-wrap'} ${className}`} aria-label="Beats">
      <span className="shrink-0 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-text-muted mr-0.5">
        <Piano size={12} /> Beats
      </span>
      {hits.map((b) => (
        <button
          key={b.key}
          type="button"
          onClick={() => onPick(b.name)}
          title={`Songs made on ${b.name}`}
          className="glass-field glass-specular relative shrink-0 max-w-[16rem] flex items-center gap-1.5 h-7 pl-3 pr-1.5 rounded-full text-xs text-text-secondary hover:text-text-primary focus-visible:outline-none"
        >
          <span className="truncate">{b.name}</span>
          <span className="shrink-0 min-w-[1.25rem] px-1 rounded-full bg-[var(--fill)] text-[10px] text-text-muted tabular-nums">{b.songIds.length}</span>
        </button>
      ))}
    </div>
  )
}
