// What a page shows the first time it loads, before there's a copy of its last
// answer to show (lastThenFresh in lib/apiClient.ts): the shapes of what's
// coming, so nothing jumps when it does. They fade out down the page.

const fade = (i: number, count: number): React.CSSProperties => ({ opacity: 1 - (i / count) * 0.75 })

/** Rows of a list, `height` px each. */
export function SkeletonRows({ count = 8, height = 56, className = 'space-y-2' }: { count?: number; height?: number; className?: string }): JSX.Element {
  return (
    <div className={className} role="status" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} style={fade(i, count)}>
          <div className="glass-card rounded-xl motion-safe:animate-pulse" style={{ height }} />
        </div>
      ))}
    </div>
  )
}

/** Cards in a grid, `min` wide at least and `height` px high (or square). */
export function SkeletonCards({ count = 12, min = '12rem', height, className = 'gap-3' }: { count?: number; min?: string; height?: number; className?: string }): JSX.Element {
  return (
    <div className={`grid ${className}`} style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${min}), 1fr))` }} role="status" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} style={fade(i, count)}>
          <div className={`glass-card rounded-2xl motion-safe:animate-pulse ${height ? '' : 'aspect-square'}`} style={{ height }} />
        </div>
      ))}
    </div>
  )
}

const LINES = [96, 100, 92, 98, 64, 0, 100, 94, 97, 88, 40, 0, 95, 100, 90, 72]

/** Paragraphs of an article. */
export function SkeletonText({ className = '' }: { className?: string }): JSX.Element {
  return (
    <div className={`motion-safe:animate-pulse ${className}`} role="status" aria-label="Loading">
      <div className="h-6 w-2/5 rounded-lg bg-[var(--fill-strong)] mb-6" />
      {LINES.map((wide, i) => (
        <div key={i} className={`h-3 rounded-full bg-[var(--fill)] ${wide ? 'mb-3' : 'mb-5 opacity-0'}`} style={{ width: `${wide}%` }} />
      ))}
    </div>
  )
}
