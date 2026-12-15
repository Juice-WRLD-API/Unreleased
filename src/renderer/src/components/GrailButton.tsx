import { useEffect } from 'react'
import { Trophy } from 'lucide-react'
import { useGrailsStore } from '../store/grailsStore'
import { getGrailState } from '../lib/grailsApi'

// The trophy on unsurfaced songs: grail it (mark it as one you want most).
// Optimistic through the grails store. Renders nothing for other categories.

const fetched = new Set<number>()

/** Loads your grails once per window, and with `withCount` the song's live
 *  count too, so every trophy shows the right state. */
export function useGrail(songId: number | null | undefined, opts: { withCount?: boolean } = {}): {
  grailed: boolean
  count: number | undefined
  toggle: () => void
} {
  const grailed = useGrailsStore((s) => (songId != null ? !!s.grailed[songId] : false))
  const count = useGrailsStore((s) => (songId != null ? s.counts[songId] : undefined))
  useEffect(() => { void useGrailsStore.getState().loadMine() }, [])
  useEffect(() => {
    if (songId == null || !opts.withCount || fetched.has(songId)) return
    fetched.add(songId)
    const ctrl = new AbortController()
    getGrailState(songId, ctrl.signal)
      .then((st) => useGrailsStore.getState().note([{ id: songId, grail_count: st.grail_count, grailed: st.grailed }]))
      .catch(() => { fetched.delete(songId) })
    return () => ctrl.abort()
  }, [songId, opts.withCount])
  return {
    grailed,
    count,
    toggle: () => { if (songId != null) void useGrailsStore.getState().toggle(songId) },
  }
}

export const isGrailable = (category: string | null | undefined): boolean => category === 'unsurfaced'

interface Props {
  songId: number
  category: string | null | undefined
  /** 'icon' for rows, 'pill' for song pages and 'chip' for a cover hero
   *  (both show the count). */
  variant?: 'icon' | 'pill' | 'chip'
  className?: string
  size?: number
}

export default function GrailButton({ songId, category, variant = 'icon', className = '', size = 15 }: Props): JSX.Element | null {
  const { grailed, count, toggle } = useGrail(isGrailable(category) ? songId : null, { withCount: variant !== 'icon' })
  if (!isGrailable(category)) return null
  const label = grailed ? 'Remove from your grails' : 'Grail it: mark as one you want most'
  const onClick = (e: React.MouseEvent): void => { e.stopPropagation(); toggle() }

  if (variant === 'pill') {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={grailed}
        title={label}
        className={`flex items-center justify-center gap-2 px-4 py-2.5 rounded-full text-sm font-semibold transition-colors ${
          grailed ? 'bg-amber-400/20 text-amber-300 hover:bg-amber-400/30' : 'bg-[var(--fill)] text-text-primary hover:bg-[var(--fill-strong)]'
        } ${className}`}
      >
        <Trophy size={size} fill={grailed ? 'currentColor' : 'none'} />
        {grailed ? 'Grailed' : 'Grail'}
        {typeof count === 'number' && <span className="tabular-nums text-text-muted font-medium">{count.toLocaleString()}</span>}
      </button>
    )
  }

  if (variant === 'chip') {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={grailed}
        title={label}
        className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border transition-colors ${
          grailed ? 'bg-amber-400/25 text-amber-200 border-amber-300/40' : 'bg-black/30 text-white/70 border-white/15 hover:text-white'
        } ${className}`}
      >
        <Trophy size={10} fill={grailed ? 'currentColor' : 'none'} />
        {grailed ? 'Grailed' : 'Grail'}
        {typeof count === 'number' && <span className="tabular-nums opacity-80">· {count.toLocaleString()}</span>}
      </button>
    )
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={grailed}
      aria-label={label}
      title={label}
      className={`p-1.5 rounded-full transition-colors ${grailed ? 'text-amber-300' : 'text-text-muted hover:text-text-primary'} ${className}`}
    >
      <Trophy size={size} fill={grailed ? 'currentColor' : 'none'} />
    </button>
  )
}
