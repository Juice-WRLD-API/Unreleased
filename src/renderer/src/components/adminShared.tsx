// Small UI pieces shared between AdminPage's tabs and ReportsTab (the latter
// is also embedded standalone in EditorProfileView for editor-only accounts).
import { useState, useMemo, memo } from 'react'
import { Search, X as XIcon, Copy, Check, Minus, Plus } from 'lucide-react'
import type { SongEditProposal } from '../lib/userApi'
import { copyText } from '../lib/clipboard'
import { diffWords } from '../lib/textDiff'
import { diffLines } from './ChangeDiff'
import { dayText } from '../lib/dateText'

// A field's raw value, not the JSX rendering of it (which may drop blank
// lines, truncate, or otherwise reformat for display) - copying is for
// pasting the real value somewhere else, so callers should always pass the
// untruncated string regardless of what's currently visible on screen.
export function CopyButton({ text, label }: { text: string; label: string }): JSX.Element {
  const [copied, setCopied] = useState(false)
  return (
    <button
      onClick={(e) => {
        e.stopPropagation()
        copyText(text).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1200)
        }).catch((err: unknown) => console.error('[copy] failed:', err))
      }}
      title={`Copy ${label}`}
      className="p-0.5 rounded text-inherit opacity-60 hover:opacity-100 transition-opacity"
    >
      {copied ? <Check size={10} /> : <Copy size={10} />}
    </button>
  )
}

export function relativeTime(iso: string | null): string {
  if (!iso) return '—'
  const d = Date.now() - new Date(iso).getTime()
  const m = Math.floor(d / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

export function shortDate(iso: string | null): string {
  if (!iso) return '—'
  return dayText(iso, 'en-US')
}

export const STATUS_STYLE: Record<string, { bg: string; text: string; dot: string; border: string }> = {
  pending:  { bg: 'bg-amber-500/10',   text: 'text-amber-400',   dot: 'bg-amber-400',   border: 'border-l-amber-500/60' },
  approved: { bg: 'bg-emerald-500/10', text: 'text-emerald-400', dot: 'bg-emerald-400', border: 'border-l-emerald-500/60' },
  resolved: { bg: 'bg-emerald-500/10', text: 'text-emerald-400', dot: 'bg-emerald-400', border: 'border-l-emerald-500/60' },
  rejected: { bg: 'bg-red-500/10',     text: 'text-red-400',     dot: 'bg-red-400',     border: 'border-l-red-500/50' },
  reversed: { bg: 'bg-zinc-500/10',    text: 'text-zinc-400',    dot: 'bg-zinc-500',    border: 'border-l-zinc-500/40' },
}

export function StatusChip({ status }: { status: string }): JSX.Element {
  const s = STATUS_STYLE[status] ?? { bg: 'bg-surface-raised', text: 'text-text-muted', dot: 'bg-text-muted', border: '' }
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold ${s.bg} ${s.text}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
      {status}
    </span>
  )
}

export function Avatar({ src, name, size = 8 }: { src?: string; name: string; size?: number }): JSX.Element {
  const cls = `w-${size} h-${size} rounded-full shrink-0`
  // A Discord avatar that's gone (changed or deleted) shows the initial, not
  // the browser's broken-image glyph.
  const [failed, setFailed] = useState<string | null>(null)
  return src && failed !== src
    ? <img src={src} alt="" onError={() => setFailed(src)} className={`${cls} object-cover`} />
    : <div className={`${cls} bg-accent/20 text-accent flex items-center justify-center text-xs font-bold`}>
        {(name || '?')[0].toUpperCase()}
      </div>
}

/** Width cap for the content of an admin detail pane. The pane itself (and a
 *  header band's background) still fills the window; only what's inside is
 *  held to this, so the action buttons sit beside the content instead of at
 *  the far edge of a wide screen. WIDE is for panes with side-by-side diffs
 *  or file previews. */
export const DETAIL_COLUMN = 'w-full max-w-3xl'
export const DETAIL_COLUMN_WIDE = 'w-full max-w-5xl'

export function Empty({ label }: { label: string }): JSX.Element {
  return <div className="flex items-center justify-center h-full text-text-muted text-sm">{label}</div>
}

/** Flattens a row's searchable fields into one lowercase string.
 *
 *  Kept separate from the matching so callers can build it once per row when
 *  the data changes, instead of re-lowercasing every field of every row on
 *  every keystroke - on the unfiltered "All" proposals list that was thousands
 *  of string allocations per character typed. */
export function buildHaystack(...fields: (string | number | null | undefined)[]): string {
  let out = ''
  for (const f of fields) {
    if (f == null || f === '') continue
    out += (out ? ' ' : '') + String(f).toLowerCase()
  }
  return out
}

/** Case-insensitive match of every whitespace-separated term in `query`
 *  against a haystack from buildHaystack. Terms are AND-ed, not OR-ed, so
 *  "jane move" narrows to jane's move proposals instead of returning both
 *  sets. An empty query matches everything. */
export function matchesHaystack(query: string, hay: string | undefined): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  if (!hay) return false
  // Single-term is the overwhelmingly common case - skip the split/allocation.
  if (!/\s/.test(q)) return hay.includes(q)
  return q.split(/\s+/).every(term => hay.includes(term))
}

/** buildHaystack + matchesHaystack in one call, for lists small enough that
 *  caching the haystack isn't worth the bookkeeping. */
export function matchesQuery(query: string, ...fields: (string | number | null | undefined)[]): boolean {
  if (!query.trim()) return true
  return matchesHaystack(query, buildHaystack(...fields))
}

/** Search box for the review queues' left column. Filtering is client-side
 *  over the rows already loaded - neither the song-edit nor the comp-file list
 *  endpoint takes a query param, and the status filter beside it is what
 *  decides which rows get fetched in the first place. So this searches the
 *  current status bucket, not the whole archive. */
export function QueueSearch({ value, onChange, placeholder, matches, total }: {
  value: string
  onChange: (v: string) => void
  placeholder: string
  matches: number
  total: number
}): JSX.Element {
  return (
    <div className="flex flex-col gap-1 min-w-0">
      <div className="relative flex items-center">
      <Search size={12} className="absolute left-2.5 text-text-muted pointer-events-none" />
      <input
        value={value}
        onChange={e => onChange(e.target.value)}
        // Escape clears rather than blurs - the list is the thing being
        // filtered, so getting back to "everything" shouldn't cost a mouse trip.
        onKeyDown={e => { if (e.key === 'Escape' && value) { e.stopPropagation(); onChange('') } }}
        placeholder={placeholder}
        spellCheck={false}
        className="w-full bg-surface-overlay rounded-md pl-7 pr-7 py-1.5 text-[11px] text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-accent/40 transition-shadow"
      />
      {value && (
        <button onClick={() => onChange('')} title="Clear search"
          className="absolute right-1.5 p-0.5 rounded text-text-muted hover:text-text-primary transition-colors">
          <XIcon size={11} />
        </button>
      )}
      </div>
      {value.trim() !== '' && (
        <span className="px-1 text-[9px] text-text-muted">{matches} of {total}</span>
      )}
    </div>
  )
}

/** `copyText` adds a copy button beside the label; pass the raw text when it
 *  differs from the displayed `value` (e.g. feedback with its version line). */
export function AppSection({ label, value, copyText }: { label: string; value: string; copyText?: string }): JSX.Element {
  return (
    <div>
      <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-text-muted mb-1.5">
        {label}
        {copyText !== undefined && <CopyButton text={copyText} label={label.toLowerCase()} />}
      </p>
      <p className="text-text-primary text-sm leading-relaxed whitespace-pre-wrap">{value}</p>
    </div>
  )
}

// ── Proposal diff ────────────────────────────────────────────────────────────
// Renders a proposal's proposed_data against its original_snapshot, field by
// field. Used by AdminPage's review queue and by EditorProfileView's "view
// proposal" panel (the same diff a reviewer sees, for the editor who filed it).

const EMPTY = '(empty)'

function renderValue(v: unknown): string {
  if (v == null || v === '') return EMPTY
  if (typeof v === 'string') return v
  if (Array.isArray(v)) return v.length ? v.join('\n') : EMPTY
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  return JSON.stringify(v, null, 2)
}

const LONG_KEYS = new Set(['lyrics', 'synced_lyrics', 'description', 'notes', 'additional_information'])
const LONG_THRESHOLD = 200
// Upper bound on what one side of one field puts on screen, collapsed or not.
const HARD_CAP_CHARS = 20_000
const HARD_CAP_LINES = 400

/** The visible slice of a field value as one string, plus how many lines were
 *  left off. Walks newlines with indexOf instead of split('\n') so a multi-MB
 *  value is never exploded into an array just to show its first few lines. */
function clipText(s: string, expanded: boolean, collapsedLines: number): { text: string; hidden: number } {
  const maxLines = expanded ? HARD_CAP_LINES : collapsedLines
  let end = 0
  let lines = 0
  while (lines < maxLines) {
    const nl = s.indexOf('\n', end)
    lines++
    if (nl === -1) { end = s.length; break }
    end = nl + 1
  }
  if (end > HARD_CAP_CHARS) end = HARD_CAP_CHARS
  if (end >= s.length) return { text: s, hidden: 0 }
  let hidden = 1
  for (let i = s.indexOf('\n', end); i !== -1; i = s.indexOf('\n', i + 1)) hidden++
  return { text: s.slice(0, end).replace(/\n$/, ''), hidden }
}

// Past this many characters a side, the diff falls back to the clipped plain
// columns: a line and word diff of a multi-MB value isn't worth the wait.
const DIFF_MAX_CHARS = 150_000
// Unchanged lines kept around each change while folded.
const CONTEXT_LINES = 2

type DiffRow =
  | { kind: 'same'; text: string }
  | { kind: 'gap'; lines: number }
  | { kind: 'change'; del: string; add: string }

/** Lines as one text block. A trailing empty line needs a second newline, or
 *  the block loses it. */
function block(lines: string[]): string {
  return lines.join('\n') + (lines.length && lines[lines.length - 1] === '' ? '\n' : '')
}

/** The rows of a before/after diff: unchanged runs, and changes with the
 *  removed and added lines side by side. Folded, an unchanged run keeps only
 *  CONTEXT_LINES next to each change. One row is one element a side, never
 *  one per line (see FieldDiff). */
function diffRows(before: string, after: string, folded: boolean): { rows: DiffRow[]; added: number; removed: number; folds: number } {
  const lines = diffLines(before, after)
  const rows: DiffRow[] = []
  let added = 0, removed = 0, folds = 0
  let k = 0
  while (k < lines.length) {
    if (lines[k].kind === 'same') {
      const start = k
      while (k < lines.length && lines[k].kind === 'same') k++
      const run = lines.slice(start, k).map((l) => l.text)
      const first = start === 0
      const last = k === lines.length
      const keepHead = first ? 0 : CONTEXT_LINES
      const keepTail = last ? 0 : CONTEXT_LINES
      if (!folded || run.length <= keepHead + keepTail + 1) {
        rows.push({ kind: 'same', text: block(run) })
      } else {
        if (keepHead) rows.push({ kind: 'same', text: block(run.slice(0, keepHead)) })
        rows.push({ kind: 'gap', lines: run.length - keepHead - keepTail })
        folds++
        if (keepTail) rows.push({ kind: 'same', text: block(run.slice(run.length - keepTail)) })
      }
    } else {
      const del: string[] = [], add: string[] = []
      while (k < lines.length && lines[k].kind !== 'same') {
        if (lines[k].kind === 'del') del.push(lines[k].text)
        else add.push(lines[k].text)
        k++
      }
      if (before !== EMPTY) removed += del.length
      if (after !== EMPTY) added += add.length
      rows.push({ kind: 'change', del: block(del), add: block(add) })
    }
  }
  return { rows, added, removed, folds }
}

/** One side of a changed row: the words that differ are marked, the rest of
 *  the line stays plain. */
function ChangeCell({ del, add, side }: { del: string; add: string; side: 'del' | 'add' }): JSX.Element {
  const parts = useMemo(() => (del && add && del !== EMPTY && add !== EMPTY ? diffWords(del, add) : null), [del, add])
  const text = side === 'del' ? del : add
  const isDel = side === 'del'
  if (text === EMPTY) return <div className="min-w-0 px-3 py-0.5 text-text-muted">{EMPTY}</div>
  return (
    <div className={`min-w-0 px-3 py-0.5 whitespace-pre-wrap break-words ${isDel ? 'bg-red-500/10' : 'bg-emerald-500/10'} ${text ? 'text-text-primary' : ''}`}>
      {!text ? null : !parts
        ? <span className={isDel ? 'text-red-400' : 'text-emerald-400'}>{text}</span>
        : parts.map((p, i) => (
          p.kind === 'same' ? <span key={i}>{p.text}</span>
            : (p.kind === 'remove') !== isDel ? null
              : <span key={i} className={`rounded-sm ${isDel ? 'bg-red-500/30 text-red-400 line-through decoration-red-500/60' : 'bg-emerald-500/30 text-emerald-400'}`}>{p.text}</span>
        ))}
    </div>
  )
}

function DiffBody({ rows, stacked, onUnfold }: { rows: DiffRow[]; stacked: boolean; onUnfold: () => void }): JSX.Element {
  const sameCls = 'min-w-0 px-3 py-0.5 whitespace-pre-wrap break-words text-text-muted'
  const gap = (n: number, key: number) => (
    <button
      key={key}
      onClick={onUnfold}
      className={`${stacked ? '' : 'col-span-2'} px-3 py-0.5 text-left text-[10px] text-text-muted bg-[var(--fill)] hover:text-text-secondary`}
    >
      ⋯ {n} unchanged line{n === 1 ? '' : 's'}
    </button>
  )
  if (stacked) {
    return (
      <div className="font-mono leading-relaxed py-1">
        {rows.map((r, i) => r.kind === 'gap' ? gap(r.lines, i)
          : r.kind === 'same' ? <div key={i} className={sameCls}>{r.text}</div>
            : (
              <div key={i}>
                {r.del && <ChangeCell del={r.del} add={r.add} side="del" />}
                {r.add && <ChangeCell del={r.del} add={r.add} side="add" />}
              </div>
            ))}
      </div>
    )
  }
  return (
    <div className="grid grid-cols-2 font-mono leading-relaxed py-1">
      {rows.map((r, i) => r.kind === 'gap' ? gap(r.lines, i)
        : r.kind === 'same' ? [
          <div key={`${i}b`} className={`${sameCls} border-r border-[var(--border)]`}>{r.text}</div>,
          <div key={`${i}a`} className={sameCls}>{r.text}</div>,
        ] : [
          <div key={`${i}b`} className="border-r border-[var(--border)] min-w-0 grid"><ChangeCell del={r.del} add={r.add} side="del" /></div>,
          <div key={`${i}a`} className="min-w-0 grid"><ChangeCell del={r.del} add={r.add} side="add" /></div>,
        ])}
    </div>
  )
}

export function FieldDiff({ fieldKey, before, after, stacked = false }: {
  fieldKey: string; before: unknown; after: unknown
  /** Stacked before/after instead of side-by-side - phone width can't fit two columns. */
  stacked?: boolean
}): JSX.Element {
  const beforeStr = renderValue(before)
  const afterStr  = renderValue(after)
  const unchanged = beforeStr === afterStr
  const isLong    = LONG_KEYS.has(fieldKey) || beforeStr.length > LONG_THRESHOLD || afterStr.length > LONG_THRESHOLD
  // Long fields open folded: only the changed lines and a little context.
  const [exp, setExp] = useState(!isLong)
  const MAX = fieldKey === 'synced_lyrics' ? 60 : 8

  // Each side is ONE <pre> text node (or one per diff row), never one element
  // per line: a lyrics or LRC proposal runs to thousands of lines, and two
  // columns of per-line elements mounted in a single synchronous render can
  // lock the machine up. The copy buttons always carry the full untruncated value.
  const hasBefore = before !== undefined && !unchanged
  const sideBySide = hasBefore && !unchanged
  const diffable = sideBySide && beforeStr.length <= DIFF_MAX_CHARS && afterStr.length <= DIFF_MAX_CHARS
  const diff = useMemo(() => (diffable ? diffRows(beforeStr, afterStr, !exp) : null), [diffable, beforeStr, afterStr, exp])
  const b = useMemo(() => clipText(beforeStr, exp, MAX), [beforeStr, exp, MAX])
  const a = useMemo(() => clipText(afterStr, exp, MAX), [afterStr, exp, MAX])
  // A diff with nothing folded has nothing to expand; once expanded, still
  // offer folding back if folding would hide something.
  const canFold = useMemo(() => (diff && exp ? diffRows(beforeStr, afterStr, true).folds > 0 : false), [diff, exp, beforeStr, afterStr])
  const showToggle = isLong && (!diff || (exp ? canFold : diff.folds > 0))

  if (diff) {
    return (
      <div className="rounded-lg overflow-hidden border border-[var(--border)] text-[11px]">
        <div className="flex items-center justify-between px-3 py-1.5 bg-surface-raised border-b border-[var(--border)]">
          <span className="font-mono text-[10px] text-text-muted tracking-tight">{fieldKey.replace(/_/g, ' ')}</span>
          <div className="flex items-center gap-2">
            {diff.added + diff.removed > 0 && (
              <span className="font-mono text-[10px] tabular-nums">
                <span className="text-emerald-400">+{diff.added}</span>{' '}
                <span className="text-red-400">−{diff.removed}</span>
              </span>
            )}
            {showToggle && (
              <button onClick={() => setExp(e => !e)} className="text-[10px] text-accent/70 hover:text-accent">
                {exp ? 'changes only' : 'show all'}
              </button>
            )}
          </div>
        </div>
        <div className={stacked ? 'flex border-b border-[var(--border)]' : 'grid grid-cols-2 border-b border-[var(--border)]'}>
          <div className={`flex items-center gap-1.5 px-3 py-1 ${stacked ? 'flex-1' : 'border-r border-[var(--border)]'}`}>
            <Minus size={9} className="text-red-400 shrink-0" />
            <span className="text-[9px] font-bold uppercase tracking-wide text-red-400 flex-1">Before</span>
            <CopyButton text={beforeStr} label={`${fieldKey} (before)`} />
          </div>
          <div className={`flex items-center gap-1.5 px-3 py-1 ${stacked ? 'flex-1' : ''}`}>
            <Plus size={9} className="text-emerald-400 shrink-0" />
            <span className="text-[9px] font-bold uppercase tracking-wide text-emerald-400 flex-1">After</span>
            <CopyButton text={afterStr} label={`${fieldKey} (after)`} />
          </div>
        </div>
        <DiffBody rows={diff.rows} stacked={stacked} onUnfold={() => setExp(true)} />
      </div>
    )
  }

  return (
    <div className="rounded-lg overflow-hidden border border-[var(--border)] text-[11px]">
      {/* Field header */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-surface-raised border-b border-[var(--border)]">
        <span className="font-mono text-[10px] text-text-muted tracking-tight">{fieldKey.replace(/_/g, ' ')}</span>
        <div className="flex items-center gap-2">
          {unchanged && (
            <>
              <span className="text-[9px] italic text-text-muted">unchanged</span>
              <CopyButton text={afterStr} label={fieldKey} />
            </>
          )}
          {isLong && (
            <button onClick={() => setExp(e => !e)} className="text-[10px] text-accent/70 hover:text-accent">
              {exp ? 'collapse' : 'expand'}
            </button>
          )}
        </div>
      </div>

      {/* Before / after */}
      {sideBySide && (
        <div className={stacked ? 'grid grid-cols-1 divide-y divide-[var(--border)]' : 'grid grid-cols-2 divide-x divide-[var(--border)]'}>
          {/* Before */}
          <div className="bg-red-500/8 min-w-0">
            <div className="flex items-center gap-1.5 px-3 py-1 border-b border-red-500/15">
              <Minus size={9} className="text-red-400 shrink-0" />
              <span className="text-[9px] font-bold uppercase tracking-wide text-red-400 flex-1">Before</span>
              <CopyButton text={beforeStr} label={`${fieldKey} (before)`} />
            </div>
            <div className="px-3 py-2">
              <pre className="font-mono text-red-400 whitespace-pre-wrap break-words leading-relaxed">{b.text}</pre>
              {b.hidden > 0 && (
                <p className="text-[9px] text-red-400 italic mt-1">+{b.hidden} more lines (copy for the full value)</p>
              )}
            </div>
          </div>

          {/* After */}
          <div className="bg-emerald-500/8 min-w-0">
            <div className="flex items-center gap-1.5 px-3 py-1 border-b border-emerald-500/15">
              <Plus size={9} className="text-emerald-400 shrink-0" />
              <span className="text-[9px] font-bold uppercase tracking-wide text-emerald-400 flex-1">After</span>
              <CopyButton text={afterStr} label={`${fieldKey} (after)`} />
            </div>
            <div className="px-3 py-2">
              <pre className="font-mono text-emerald-400 whitespace-pre-wrap break-words leading-relaxed">{a.text}</pre>
              {a.hidden > 0 && (
                <p className="text-[9px] text-emerald-400 italic mt-1">+{a.hidden} more lines (copy for the full value)</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* New value only (no snapshot) */}
      {!unchanged && !hasBefore && (
        <div className="bg-emerald-500/8">
          <div className="flex items-center gap-1.5 px-3 py-1 border-b border-emerald-500/15">
            <Plus size={9} className="text-emerald-400 shrink-0" />
            <span className="text-[9px] font-bold uppercase tracking-wide text-emerald-400 flex-1">Value</span>
            <CopyButton text={afterStr} label={fieldKey} />
          </div>
          <div className="px-3 py-2">
            <pre className="font-mono text-emerald-400 whitespace-pre-wrap break-words leading-relaxed">{a.text}</pre>
            {a.hidden > 0 && (
              <p className="text-[9px] text-emerald-400 italic mt-1">+{a.hidden} more lines (copy for the full value)</p>
            )}
          </div>
        </div>
      )}

      {/* Unchanged */}
      {unchanged && (
        <div className="px-3 py-2">
          <pre className="font-mono text-text-muted whitespace-pre-wrap break-words leading-relaxed">
            {exp ? a.text : afterStr.slice(0, 120) + (afterStr.length > 120 ? '…' : '')}
          </pre>
        </div>
      )}
    </div>
  )
}

// Memoized: a proposal touching lyrics renders two full lyric bodies side by
// side, and this can sit alongside a live search box - so without it every
// keystroke re-rendered the entire diff of whatever was selected.
export const ProposalDiff = memo(function ProposalDiff({ proposal, stacked = false, className = 'space-y-2 p-4' }: { proposal: SongEditProposal; stacked?: boolean; className?: string }): JSX.Element {
  const entries = Object.entries(proposal.proposed_data || {})
  if (!entries.length) return <p className="text-text-muted text-xs italic p-4">No field data.</p>
  const snap = proposal.original_snapshot || {}
  // Linked versions are song ids: show them by name.
  const names = proposal.version_songs ?? {}
  const shown = (k: string, v: unknown): unknown => (k === 'version_link_songs' && Array.isArray(v)
    ? v.map((id) => (names[String(id)] ? `${names[String(id)]} (#${id})` : `#${id}`))
    : v)
  return (
    <div className={className}>
      <p className="text-[10px] font-bold uppercase tracking-widest text-text-muted mb-3">
        Changes · {entries.length} field{entries.length !== 1 ? 's' : ''}
      </p>
      {entries.map(([k, v]) => <FieldDiff key={k} fieldKey={k} before={shown(k, snap[k])} after={shown(k, v)} stacked={stacked} />)}
    </div>
  )
})
