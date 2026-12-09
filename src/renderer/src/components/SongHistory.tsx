import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown, History, Loader2 } from 'lucide-react'
import {
  fieldLabel, getPublicProposals, getSongHistory, getSongHistoryField, historyValueText,
  type HistoryChange, type HistoryEntry, type PublicProposal,
} from '../lib/communityApi'
import { relativeTime } from './adminShared'
import { SuggestionVote } from './SuggestionVote'

// A song's page history (backend docs/45-community-editing.md): who changed
// what and when, before → after per field, plus the edits to it still waiting
// for review, with votes. Shown on the song page and in Song info. Nothing
// loads until it's opened.

const ACTION_WORD: Record<HistoryEntry['action'], string> = { create: 'Added the song', update: 'Edited', delete: 'Removed the song' }

function fullDate(iso: string): string {
  const d = new Date(iso)
  return isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

type DiffLine = { kind: 'same' | 'add' | 'del'; text: string }

/** Line diff by longest common subsequence; past ~600 lines a side it just
 *  shows everything removed then everything added. */
function diffLines(before: string, after: string): DiffLine[] {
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

function LongChange({ songId, entryId, change }: {
  songId: number
  entryId: number
  change: Extract<HistoryChange, { long: true }>
}): JSX.Element {
  const [lines, setLines] = useState<DiffLine[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const show = async (): Promise<void> => {
    if (lines) { setLines(null); return }
    setBusy(true); setError(null)
    try {
      const res = await getSongHistoryField(songId, entryId, change.field)
      setLines(diffLines(historyValueText(res.before), historyValueText(res.after)))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  const added = !change.before_length
  const removed = !change.after_length
  return (
    <div>
      <div className="flex items-center gap-2 text-xs">
        <span className="font-medium text-text-primary">{fieldLabel(change.field)}</span>
        <span className="text-text-muted">{added ? 'added' : removed ? 'cleared' : 'changed'}</span>
        <button onClick={() => { void show() }} className="ml-auto text-[11px] font-medium text-accent hover:underline">
          {busy ? <Loader2 size={11} className="animate-spin" /> : lines ? 'Hide' : 'Show changes'}
        </button>
      </div>
      {error && <p className="mt-1 text-[11px] text-red-400">{error}</p>}
      {lines && (
        <pre className="mt-1.5 max-h-72 overflow-auto rounded-lg bg-[var(--fill)] p-2 text-[11px] leading-relaxed whitespace-pre-wrap font-sans">
          {lines.map((l, i) => (
            <div
              key={i}
              className={l.kind === 'add' ? 'bg-emerald-500/15 text-emerald-300' : l.kind === 'del' ? 'bg-red-500/15 text-red-300 line-through decoration-red-400/50' : 'text-text-muted'}
            >
              {l.kind === 'add' ? '+ ' : l.kind === 'del' ? '− ' : '  '}{l.text || ' '}
            </div>
          ))}
        </pre>
      )}
    </div>
  )
}

function ChangeRow({ songId, entryId, change }: { songId: number; entryId: number; change: HistoryChange }): JSX.Element {
  if (change.long) return <LongChange songId={songId} entryId={entryId} change={change} />
  const before = historyValueText(change.before)
  const after = historyValueText(change.after)
  return (
    <div className="text-xs">
      <span className="font-medium text-text-primary">{fieldLabel(change.field)}</span>
      <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 break-words">
        {before
          ? <span className="text-red-300/90 line-through decoration-red-400/50">{before}</span>
          : <span className="text-text-muted italic">empty</span>}
        <span className="text-text-muted">→</span>
        {after
          ? <span className="text-emerald-300">{after}</span>
          : <span className="text-text-muted italic">empty</span>}
      </div>
    </div>
  )
}

function EntryRow({ songId, entry }: { songId: number; entry: HistoryEntry }): JSX.Element {
  const [open, setOpen] = useState(false)
  const fields = entry.changes.map((c) => fieldLabel(c.field))
  return (
    <li className="rounded-xl hover:bg-[var(--fill)] transition-colors">
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-start gap-2 px-2.5 py-2 text-left">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-1.5 text-xs">
            <span className="font-semibold text-text-primary">{entry.author?.name ?? 'Someone'}</span>
            <span className="text-text-muted">{ACTION_WORD[entry.action].toLowerCase()}</span>
            {entry.status === 'reversed' && <span className="rounded bg-amber-500/15 px-1 text-[10px] font-semibold text-amber-400">undone</span>}
            {entry.revised && <span className="text-[10px] text-text-muted" title="A reviewer adjusted it before applying">· adjusted in review</span>}
          </div>
          {entry.action === 'update' && fields.length > 0 && (
            <p className="mt-0.5 truncate text-[11px] text-text-muted">{fields.join(', ')}</p>
          )}
        </div>
        <span title={fullDate(entry.at)} className="shrink-0 text-[11px] text-text-muted">{relativeTime(entry.at)}</span>
        {entry.changes.length > 0 && (
          <ChevronDown size={13} className={`mt-0.5 shrink-0 text-text-muted transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
        )}
      </button>
      {open && (
        <div className="space-y-2 px-2.5 pb-2.5">
          {entry.summary && <p className="text-[11px] italic text-text-muted">“{entry.summary}”</p>}
          {entry.changes.length
            ? entry.changes.map((c) => <ChangeRow key={c.field} songId={songId} entryId={entry.id} change={c} />)
            : <p className="text-[11px] text-text-muted">No field details.</p>}
        </div>
      )}
    </li>
  )
}

function PendingRow({ p }: { p: PublicProposal }): JSX.Element {
  return (
    <li className="flex items-center gap-2 px-2.5 py-1.5 text-xs">
      <div className="min-w-0 flex-1">
        <span className="font-semibold text-text-primary">{p.author?.name ?? 'Someone'}</span>
        <span className="text-text-muted"> · {p.changed_fields.length ? p.changed_fields.map(fieldLabel).join(', ') : p.change_type}</span>
        {p.summary && <p className="truncate text-[11px] italic text-text-muted">“{p.summary}”</p>}
      </div>
      <SuggestionVote proposal={p} size="sm" />
    </li>
  )
}

export function SongHistory({ songId, className = '' }: { songId: number; className?: string }): JSX.Element {
  const [open, setOpen] = useState(false)
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null)
  const [pending, setPending] = useState<PublicProposal[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const gen = useRef(0)

  useEffect(() => {
    gen.current++
    setOpen(false); setEntries(null); setPending([]); setTotal(0); setPage(1); setHasMore(false); setError(null)
  }, [songId])

  const load = useCallback(async (nextPage: number) => {
    const g = gen.current
    setBusy(true); setError(null)
    try {
      const [hist, waiting] = await Promise.all([
        getSongHistory(songId, nextPage),
        nextPage === 1 ? getPublicProposals({ song: songId, sort: 'votes' }).catch(() => null) : Promise.resolve(null),
      ])
      if (g !== gen.current) return
      setEntries((prev) => (nextPage === 1 ? hist.results : [...(prev ?? []), ...hist.results]))
      setTotal(hist.count)
      setPage(nextPage)
      setHasMore(!!hist.next)
      if (waiting) setPending(waiting.results)
    } catch (err) {
      if (g === gen.current) setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (g === gen.current) setBusy(false)
    }
  }, [songId])

  const toggle = (): void => {
    setOpen((v) => !v)
    if (!entries && !busy) void load(1)
  }

  return (
    <div className={className}>
      <button onClick={toggle} aria-expanded={open} className="flex w-full items-center gap-2 text-left">
        <History size={14} className="shrink-0 text-text-muted" />
        <span className="flex-1 text-[10px] font-semibold uppercase tracking-widest text-text-muted">
          Page history{entries ? ` · ${total.toLocaleString()} ${total === 1 ? 'change' : 'changes'}` : ''}
        </span>
        <ChevronDown size={14} className={`shrink-0 text-text-muted transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="mt-2">
          {pending.length > 0 && (
            <div className="mb-2">
              <p className="px-2.5 pb-1 text-[11px] font-semibold text-text-secondary">Waiting for review</p>
              <ul className="rounded-xl bg-[var(--fill)]">{pending.map((p) => <PendingRow key={p.id} p={p} />)}</ul>
            </div>
          )}
          {error ? (
            <div className="flex items-center gap-2 px-2.5 py-2 text-xs text-red-400">
              {error}
              <button onClick={() => { void load(page > 1 && entries ? page + 1 : 1) }} className="text-accent hover:underline">Try again</button>
            </div>
          ) : !entries ? (
            <div className="flex justify-center py-4"><Loader2 size={16} className="animate-spin text-text-muted" /></div>
          ) : entries.length === 0 ? (
            <p className="px-2.5 py-2 text-xs text-text-muted">No changes through the edit queue yet.</p>
          ) : (
            <ul className="flex flex-col">
              {entries.map((e) => <EntryRow key={e.id} songId={songId} entry={e} />)}
            </ul>
          )}
          {hasMore && !error && (
            <button
              onClick={() => { void load(page + 1) }}
              disabled={busy}
              className="mt-1 w-full rounded-lg py-1.5 text-xs font-medium text-accent hover:bg-[var(--fill)] disabled:opacity-50"
            >
              {busy ? 'Loading…' : 'Older changes'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
