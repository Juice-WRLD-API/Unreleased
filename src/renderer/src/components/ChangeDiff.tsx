import { useMemo } from 'react'
import { diffWords } from '../lib/textDiff'

// Diffs for edit review: lines for lyrics and other multi-line text (page
// history, pending suggestions), words for long single paragraphs.

export type DiffLine = { kind: 'same' | 'add' | 'del'; text: string }

/** Line diff by longest common subsequence; past ~600 lines a side it just
 *  shows everything removed then everything added. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before ? before.split(/\r?\n/) : []
  const b = after ? after.split(/\r?\n/) : []
  if (a.length > 600 || b.length > 600) {
    return [...a.map((text) => ({ kind: 'del' as const, text })), ...b.map((text) => ({ kind: 'add' as const, text }))]
  }
  const m = a.length, n = b.length
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1))
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  }
  const out: DiffLine[] = []
  let i = 0, j = 0
  while (i < m && j < n) {
    if (a[i] === b[j]) { out.push({ kind: 'same', text: a[i] }); i++; j++ }
    else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ kind: 'del', text: a[i++] })
    else out.push({ kind: 'add', text: b[j++] })
  }
  while (i < m) out.push({ kind: 'del', text: a[i++] })
  while (j < n) out.push({ kind: 'add', text: b[j++] })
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
