import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { Loader2, LogIn, Star } from 'lucide-react'
import { useStore } from '../store/useStore'
import { formatStars } from '../lib/ratingsApi'
import { forgetMyRatings, loadMyRating, rateSong, unrateSong, useLiveRating } from '../lib/songRatings'

// Star controls for song ratings (docs/31-ratings-and-reviews.md): the picker
// you set your stars with, the small average shown on rows and cards, and the
// panel the song menu's "Rate" opens.

// Your own stars belong to the account: drop them when it changes.
let lastAccountId = useStore.getState().account?.id
useStore.subscribe((s) => {
  const id = s.account?.id
  if (id === lastAccountId) return
  lastAccountId = id
  forgetMyRatings()
})

const STAR_LABELS = ['', 'Awful', 'Not for me', 'Decent', 'Great', 'A classic']

/** Pick 1-5 stars. A radio group: arrow keys move, Home/End jump, and
 *  choosing the current value again does nothing (Remove lives elsewhere). */
export function StarPicker({ value, onChange, size = 22, disabled = false, label = 'Your rating' }: {
  value: number | null
  onChange: (stars: number) => void
  size?: number
  disabled?: boolean
  label?: string
}): JSX.Element {
  const [hover, setHover] = useState<number | null>(null)
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const shown = hover ?? value ?? 0

  const move = (e: KeyboardEvent<HTMLButtonElement>, from: number): void => {
    let next: number | null = null
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = Math.min(5, from + 1)
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = Math.max(1, from - 1)
    else if (e.key === 'Home') next = 1
    else if (e.key === 'End') next = 5
    if (next == null) return
    e.preventDefault()
    refs.current[next - 1]?.focus()
    onChange(next)
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex items-center gap-0.5"
      onMouseLeave={() => setHover(null)}
    >
      {[1, 2, 3, 4, 5].map((n) => {
        const on = n <= shown
        const checked = value === n
        return (
          <button
            key={n}
            ref={(el) => { refs.current[n - 1] = el }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={`${n} star${n === 1 ? '' : 's'}: ${STAR_LABELS[n]}`}
            title={`${n} · ${STAR_LABELS[n]}`}
            // Only one star is in the tab order: the chosen one, or the first.
            tabIndex={checked || (value == null && n === 1) ? 0 : -1}
            disabled={disabled}
            onMouseEnter={() => setHover(n)}
            onFocus={() => setHover(null)}
            onKeyDown={(e) => move(e, n)}
            onClick={(e) => { e.stopPropagation(); if (n !== value) onChange(n) }}
            className={`p-0.5 rounded transition-transform duration-150 hover:scale-110 disabled:hover:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${on ? 'text-amber-400' : 'text-text-muted/50'}`}
          >
            <Star size={size} fill={on ? 'currentColor' : 'none'} strokeWidth={1.75} />
          </button>
        )
      })}
    </div>
  )
}

/** "★ 4.3 (12)" - nothing when nobody has rated. */
export function StarAverage({ avg, count, size = 11, showCount = true, className = '' }: {
  avg: number | null
  count: number
  size?: number
  showCount?: boolean
  className?: string
}): JSX.Element | null {
  if (!count || avg == null) return null
  return (
    <span
      className={`inline-flex items-center gap-0.5 tabular-nums ${className}`}
      title={`Rated ${formatStars(avg)} out of 5 by ${count} ${count === 1 ? 'person' : 'people'}`}
      aria-label={`Rated ${formatStars(avg)} out of 5 by ${count} ${count === 1 ? 'person' : 'people'}`}
    >
      <Star size={size} fill="currentColor" className="text-amber-400 shrink-0" />
      {formatStars(avg)}
      {showCount && <span className="text-text-muted/70">({count})</span>}
    </span>
  )
}

/** The average on Tracker rows and song cards, behind Settings → General →
 *  Ratings on song rows. */
export function RowRating({ song, className = '', showCount = false }: {
  song: { id: number; rating_avg?: number | null; rating_count?: number }
  className?: string
  showCount?: boolean
}): JSX.Element | null {
  const on = useStore((s) => s.showRowRatings)
  const live = useLiveRating(song.id, song)
  if (!on) return null
  return <StarAverage avg={live.avg} count={live.count} showCount={showCount} className={`text-text-muted text-xs ${className}`} />
}

/** The song menu's "Rate" flyout: your stars, set at once. */
export function RatePanel({ songId, base, onDone }: {
  songId: number
  base?: { rating_avg?: number | null; rating_count?: number }
  onDone?: () => void
}): JSX.Element {
  const signedIn = useStore((s) => !!s.account)
  const live = useLiveRating(songId, base)
  const [loading, setLoading] = useState(signedIn && live.mine === undefined)

  useEffect(() => {
    if (!signedIn || live.mine !== undefined) { setLoading(false); return }
    const ctrl = new AbortController()
    setLoading(true)
    loadMyRating(songId, ctrl.signal)
      .catch(() => {})
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false) })
    return () => ctrl.abort()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [songId, signedIn])

  if (!signedIn) {
    return (
      <div className="p-2 flex flex-col gap-2 items-center">
        <StarAverage avg={live.avg} count={live.count} className="text-text-secondary text-xs" />
        <button
          type="button"
          onClick={() => { useStore.getState().setShowUserAuth(true); onDone?.() }}
          className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-accent/15 text-accent text-xs font-semibold"
        >
          <LogIn size={12} /> Sign in to rate
        </button>
      </div>
    )
  }

  return (
    <div className="p-2 flex flex-col items-center gap-1.5">
      {loading ? (
        <Loader2 size={16} className="animate-spin text-text-muted my-1.5" />
      ) : (
        <StarPicker value={live.mine ?? null} onChange={(n) => { void rateSong(songId, n, undefined, base) }} />
      )}
      <div className="flex items-center justify-between w-full text-[11px] text-text-muted min-h-[18px]">
        <StarAverage avg={live.avg} count={live.count} />
        {live.mine != null && (
          <button type="button" onClick={() => { void unrateSong(songId) }} className="ml-auto hover:text-red-400 transition-colors">
            Remove
          </button>
        )}
      </div>
    </div>
  )
}
