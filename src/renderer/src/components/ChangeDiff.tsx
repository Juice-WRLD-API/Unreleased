import { useMemo } from 'react'
import { diffWords } from '../lib/textDiff'

// Diffs for edit review: lines for lyrics and other multi-line text (page
// history, pending suggestions), words for long single paragraphs.

export type DiffLine = { kind: 'same' | 'add' | 'del'; text: string }

/** Line diff by longest common subsequence. The shared first and last lines
 *  are taken off first; if what's left is still past ~600x600 lines it just
 *  shows that middle removed, then added. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before ? before.split(/\r?\n/) : []
  const b = after ? after.split(/\r?\n/) : []
  let lead = 0
  while (lead < a.length && lead < b.length && a[lead] === b[lead]) lead++
  let endA = a.length, endB = b.length
  while (endA > lead && endB > lead && a[endA - 1] === b[endB - 1]) { endA--; endB-- }
  const out: DiffLine[] = a.slice(0, lead).map((text) => ({ kind: 'same' as const, text }))
  const x = a.slice(lead, endA), y = b.slice(lead, endB)
  const m = x.length, n = y.length
  if (m * n > 360_000) {
    for (const text of x) out.push({ kind: 'del', text })
    for (const text of y) out.push({ kind: 'add', text })
  } else {
    // Values stay within min(m, n) <= 600, so 16 bits hold them.
    const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1))
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
    let i = 0, j = 0
    while (i < m && j < n) {
      if (x[i] === y[j]) { out.push({ kind: 'same', text: x[i] }); i++; j++ }
      else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ kind: 'del', text: x[i++] })
      else out.push({ kind: 'add', text: y[j++] })
    }
    while (i < m) out.push({ kind: 'del', text: x[i++] })
    while (j < n) out.push({ kind: 'add', text: y[j++] })
  }
  for (const text of a.slice(endA)) out.push({ kind: 'same', text })
  return out
}

/** A line diff as a scrolling box: added lines green, removed ones struck. */
export function LineDiff({ lines, className = '' }: { lines: DiffLine[]; className?: string }): JSX.Element {
  return (
    <pre className={`max-h-72 overflow-auto rounded-lg bg-[var(--fill)] p-2 text-[11px] leading-relaxed whitespace-pre-wrap font-sans ${className}`}>
      {lines.map((l, i) => (
        <div
          key={i}
          className={l.kind === 'add' ? 'bg-emerald-500/15 text-emerald-300' : l.kind === 'del' ? 'bg-red-500/15 text-red-300 line-through decoration-red-400/50' : 'text-text-muted'}
        >
          {l.kind === 'add' ? '+ ' : l.kind === 'del' ? '− ' : '  '}{l.text || ' '}
        </div>
      ))}
    </pre>
  )
}

/** Word diff of one paragraph: added words green, removed ones struck. */
export function WordDiff({ before, after, className = '' }: { before: string; after: string; className?: string }): JSX.Element {
  const parts = useMemo(() => diffWords(before, after), [before, after])
  return (
    <p className={`rounded-lg bg-[var(--fill)] px-2 py-1.5 text-xs leading-relaxed text-text-secondary whitespace-pre-wrap break-words ${className}`}>
      {parts.map((p, i) => (
        p.kind === 'same' ? <span key={i}>{p.text}</span>
          : p.kind === 'add' ? <ins key={i} className="no-underline rounded-sm bg-emerald-500/20 text-emerald-200">{p.text}</ins>
            : <del key={i} className="rounded-sm bg-red-500/20 text-red-300">{p.text}</del>
      ))}
    </p>
  )
}
