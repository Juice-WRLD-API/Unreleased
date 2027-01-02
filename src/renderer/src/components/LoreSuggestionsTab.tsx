import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { BookOpenText, CalendarClock, TriangleAlert } from 'lucide-react'
import {
  getLoreSuggestions, loreDateLabel, loreSuggestionSummary, reviewLoreSuggestion, LoreConflictError,
  type LoreBlockChange, type LoreEventInput, type LorePrecision, type LoreSource, type LoreSuggestion, type LoreSuggestionStatus,
} from '../lib/loreApi'
import { diffWords } from '../lib/textDiff'
import { errorMessage } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { matchesQuery, relativeTime } from './adminShared'
import {
  CardLabel, CardThumb, LoadMore, NoteQuote, QueueCard, QueueEmpty, QueueError, QueueFilter, QueueList, QueuePage,
  QueueSearchField, RefreshButton, ReviewBar, ReviewedLine, useQueueKeys, useQueueOpen,
} from './adminQueue'
import { UserName } from './queueMenus'
import { SubmitterBadge, SubmitterPanel } from './SubmitterStats'
import { refreshSubmitterStats } from '../lib/submitterStatsApi'
import { useReviewQueue } from '../hooks/useReviewQueue'

// Admin → Lore suggestions (backend docs/37-lore-and-socials.md,
// "Suggestions"): changes listeners suggested to Juice Lore's story and
// chronology, shown as a diff. Approving applies only the changed parts to
// the page as it is now; `check` says up front which parts no longer apply.
// `onCountsChanged` refreshes the nav badge after a review.

const PAGE = 50
const FILTERS: { id: LoreSuggestionStatus | ''; label: string }[] = [
  { id: 'pending', label: 'Pending' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'withdrawn', label: 'Withdrawn' },
  { id: '', label: 'All' },
]

function headingTitle(heading: string | null | undefined): string {
  const m = /^#{2,3}\s+(.+?)\s*#*\s*$/.exec(heading ?? '')
  return m ? m[1] : 'Opening text'
}

function headingKind(heading: string | null | undefined): string {
  if (!heading) return ''
  return heading.startsWith('###') ? 'Section' : 'Chapter'
}

function WordDiff({ before, after }: { before: string; after: string }): JSX.Element {
  const parts = useMemo(() => diffWords(before.trim(), after.trim()), [before, after])
  return (
    <p className="text-[13px] leading-6 text-text-secondary whitespace-pre-wrap break-words">
      {parts.map((p, i) => (
        p.kind === 'same' ? <span key={i}>{p.text}</span>
          : p.kind === 'add' ? <ins key={i} className="no-underline bg-emerald-500/20 text-emerald-200 rounded-sm">{p.text}</ins>
            : <del key={i} className="bg-red-500/20 text-red-300 rounded-sm">{p.text}</del>
      ))}
    </p>
  )
}

function Plain({ text, tone }: { text: string; tone: 'add' | 'remove' }): JSX.Element {
  return (
    <p className={`text-[13px] leading-6 whitespace-pre-wrap break-words rounded-lg px-2 py-1 ${tone === 'add' ? 'bg-emerald-500/10 text-emerald-100' : 'bg-red-500/10 text-red-200 line-through decoration-red-400/60'}`}>
      {text.trim() || '(empty)'}
    </p>
  )
}

function DiffBox({ label, children }: { label: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <div className="rounded-xl bg-[var(--fill)] px-3.5 py-3 space-y-1.5">
      <p className="text-xs font-semibold text-text-primary">{label}</p>
      {children}
    </div>
  )
}

function BlockDiff({ op }: { op: LoreBlockChange }): JSX.Element {
  if (op.op === 'change') {
    const renamed = op.heading_before.trim() !== op.heading_after.trim()
    return (
      <DiffBox label={<>{headingKind(op.heading_after) || 'Opening text'}{op.heading_after ? <> “{headingTitle(op.heading_after)}”</> : null} <span className="text-text-muted font-normal">edited</span></>}>
        {renamed && <p className="text-xs text-text-muted">Title: <WordDiffInline before={headingTitle(op.heading_before)} after={headingTitle(op.heading_after)} /></p>}
        <WordDiff before={op.before} after={op.after} />
      </DiffBox>
    )
  }
  if (op.op === 'remove') {
    return (
      <DiffBox label={<>{headingKind(op.heading) || 'Opening text'} “{headingTitle(op.heading)}” <span className="text-red-400 font-normal">removed</span></>}>
        <Plain text={op.before} tone="remove" />
      </DiffBox>
    )
  }
  return (
    <>
      {op.blocks.map((b, i) => (
        <DiffBox key={i} label={<>New {headingKind(b.heading).toLowerCase() || 'text'} “{headingTitle(b.heading)}” <span className="text-text-muted font-normal">after “{headingTitle(op.after_heading)}”</span></>}>
          <Plain text={b.text} tone="add" />
        </DiffBox>
      ))}
    </>
  )
}

function WordDiffInline({ before, after }: { before: string; after: string }): JSX.Element {
  const parts = useMemo(() => diffWords(before, after), [before, after])
  return (
    <span>
      {parts.map((p, i) => (
        p.kind === 'same' ? <span key={i}>{p.text}</span>
          : p.kind === 'add' ? <ins key={i} className="no-underline bg-emerald-500/20 text-emerald-200 rounded-sm">{p.text}</ins>
            : <del key={i} className="bg-red-500/20 text-red-300 rounded-sm">{p.text}</del>
      ))}
    </span>
  )
}

function SourceLine({ s }: { s: LoreSource }): JSX.Element {
  return (
    <span className="min-w-0 break-words">
      <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-text-primary hover:text-accent hover:underline">{s.title}</a>
      {s.publisher && <span className="text-text-muted"> · {s.publisher}</span>}
      {s.date && <span className="text-text-muted"> · {s.date}</span>}
      <span className="block text-[11px] text-text-muted break-all">{s.url}</span>
    </span>
  )
}

const precisionOf = (d: string): LorePrecision => (d.length === 4 ? 'year' : d.length === 7 ? 'month' : 'day')
const eventDate = (e: LoreEventInput): string => loreDateLabel(e.date, precisionOf(e.date))
const cites = (e: LoreEventInput): string => (e.sources.length ? ` [${e.sources.join(', ')}]` : '')

/** Removed and added lines on the same date read as one edit. */
function pairEvents(removed: LoreEventInput[], added: LoreEventInput[]): Array<{ before?: LoreEventInput; after?: LoreEventInput }> {
  const left = added.slice()
  const out: Array<{ before?: LoreEventInput; after?: LoreEventInput }> = []
  for (const r of removed) {
    const i = left.findIndex((a) => a.date === r.date)
    if (i >= 0) out.push({ before: r, after: left.splice(i, 1)[0] })
    else out.push({ before: r })
  }
  for (const a of left) out.push({ after: a })
  return out.sort((x, y) => (x.after ?? x.before)!.date.localeCompare((y.after ?? y.before)!.date))
}

function ChangesView({ s }: { s: LoreSuggestion }): JSX.Element {
  const c = s.changes
  const src = c.sources
  return (
    <div className="space-y-2.5">
      {c.title && (
        <DiffBox label="Title">
          <p className="text-[13px] text-text-secondary"><WordDiffInline before={c.title.before} after={c.title.after} /></p>
        </DiffBox>
      )}
      {(c.blocks ?? []).map((op, i) => <BlockDiff key={i} op={op} />)}
      {s.kind === 'events' && pairEvents(c.remove ?? [], c.add ?? []).map((p, i) => (
        <DiffBox
          key={i}
          label={<>
            {p.before && p.after ? 'Edited event' : p.after ? 'New event' : 'Removed event'}
            <span className="text-text-muted font-normal"> · {p.before && p.after && p.before.date !== p.after.date ? `${eventDate(p.before)} → ${eventDate(p.after)}` : eventDate((p.after ?? p.before)!)}</span>
          </>}
        >
          {p.before && p.after
            ? <WordDiff before={p.before.text + cites(p.before)} after={p.after.text + cites(p.after)} />
            : <Plain text={(p.after ?? p.before)!.text + cites((p.after ?? p.before)!)} tone={p.after ? 'add' : 'remove'} />}
        </DiffBox>
      ))}
      {src && src.add.length > 0 && (
        <DiffBox label={`New source${src.add.length === 1 ? '' : 's'}`}>
          <p className="text-[11px] text-text-muted">Numbered for real when approved; their citations follow.</p>
          <ul className="space-y-1.5 text-[13px]">
            {src.add.map((x) => <li key={x.n} className="flex gap-2"><span className="w-10 shrink-0 text-emerald-300 tabular-nums">[{x.n}]</span><SourceLine s={x} /></li>)}
          </ul>
        </DiffBox>
      )}
      {src && src.change.length > 0 && (
        <DiffBox label="Sources fixed">
          <ul className="space-y-2 text-[13px]">
            {src.change.map((x) => (
              <li key={x.n} className="flex gap-2">
                <span className="w-10 shrink-0 text-text-muted tabular-nums">[{x.n}]</span>
                <span className="min-w-0 space-y-0.5 text-text-secondary">
                  {(['title', 'publisher', 'date', 'url'] as const).filter((k) => x.before[k] !== x.after[k]).map((k) => (
                    <span key={k} className="block break-all"><span className="text-text-muted">{k}: </span><WordDiffInline before={x.before[k] || ''} after={x.after[k] || ''} /></span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </DiffBox>
      )}
      {src && src.remove.length > 0 && (
        <DiffBox label="Sources removed">
          <ul className="space-y-1.5 text-[13px]">
            {src.remove.map((x) => <li key={x.n} className="flex gap-2 opacity-80"><span className="w-10 shrink-0 text-red-300 tabular-nums">[{x.n}]</span><SourceLine s={x} /></li>)}
          </ul>
        </DiffBox>
      )}
    </div>
  )
}

function Lines({ items, tone }: { items: string[]; tone: 'warn' | 'muted' }): JSX.Element {
  return (
    <ul className={`text-xs space-y-0.5 ${tone === 'warn' ? 'text-amber-300' : 'text-text-muted'}`}>
      {items.map((t, i) => <li key={i}>• {t}</li>)}
    </ul>
  )
}

export default function LoreSuggestionsTab({ onCountsChanged }: { onCountsChanged: () => void }): JSX.Element {
  const [status, setStatus] = useState<LoreSuggestionStatus | ''>('pending')
  const [loaded, setRows] = useState<LoreSuggestion[]>([])
  const [count, setCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [notes, setNotes] = useState<Record<number, string>>({})
  const [conflicts, setConflicts] = useState<Record<number, string[]>>({})
  const pageRef = useRef<HTMLDivElement>(null)
  const { rows, isSending, review: sendReview } = useReviewQueue('lore-suggestions', loaded, status === 'pending')
  // Without the ones just decided, which the server may still count.
  const left = count - (loaded.length - rows.length)
  // The filter showing now: an answer can come after the reviewer switched.
  const statusRef = useRef(status)
  statusRef.current = status

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    setError(null)
    try {
      const d = await getLoreSuggestions({ status, limit: PAGE })
      setRows(d.results)
      setCount(d.count)
      setConflicts({})
    } catch (e) {
      setError(errorMessage(e, "Couldn't load suggestions"))
    } finally {
      setLoading(false)
    }
  }, [status])
  useEffect(() => { void load() }, [load])

  const loadMore = async (): Promise<void> => {
    setLoadingMore(true)
    try {
      const d = await getLoreSuggestions({ status, limit: PAGE, offset: rows.length })
      setRows((prev) => [...prev, ...d.results.filter((r) => !prev.some((p) => p.id === r.id))])
      setCount(d.count)
    } catch (e) {
      showAppToast(errorMessage(e, "Couldn't load more"), { tone: 'error' })
    } finally {
      setLoadingMore(false)
    }
  }

  const visible = useMemo(
    () => rows.filter((r) => matchesQuery(query, r.username, r.note, `#${r.id}`, r.kind === 'article' ? 'story' : 'chronology')),
    [rows, query],
  )
  const [openId, setOpen] = useQueueOpen(visible, (r) => r.id)
  useQueueKeys(useMemo(() => visible.map((r) => r.id), [visible]), openId, setOpen, pageRef)

  const review = async (s: LoreSuggestion, action: 'approve' | 'reject', skip = false): Promise<void> => {
    await sendReview(s.id, async () => {
      const updated = await reviewLoreSuggestion(s.id, action, (notes[s.id] || '').trim(), skip).catch((e: unknown) => {
        // The card comes back saying which parts, and offers to approve the rest.
        if (e instanceof LoreConflictError) setConflicts((c) => ({ ...c, [s.id]: e.conflicts }))
        throw e
      })
      refreshSubmitterStats(s.user_id)
      const now = statusRef.current
      const leaves = now !== '' && updated.status !== now
      setRows((prev) => (leaves ? prev.filter((r) => r.id !== s.id) : prev.map((r) => (r.id === s.id ? updated : r))))
      if (leaves && now === status) setCount((c) => Math.max(0, c - 1))
      onCountsChanged()
    }, { failed: `Couldn't ${action} suggestion #${s.id}`, reopen: () => setOpen(s.id) })
  }

  return (
    <QueuePage
      scrollRef={pageRef}
      title="Lore suggestions"
      description="Changes listeners suggested to Juice Lore. Approving applies only the parts they changed, so edits made since stay."
      actions={<RefreshButton onClick={() => void load()} loading={loading} />}
      toolbar={<>
        <QueueFilter options={FILTERS.map((f) => ({ ...f, count: f.id === status ? left : undefined }))} value={status} onChange={setStatus} />
        <QueueSearchField value={query} onChange={setQuery} placeholder="Search name, note, #id" matches={visible.length} total={rows.length} />
      </>}
    >
      {error && <QueueError message={error} />}
      {!error && rows.length === 0 && (
        <QueueEmpty loading={loading} title={status === 'pending' ? 'Nothing to review' : 'No suggestions here'}
          hint={status === 'pending' ? 'Suggestions show up here when listeners send them from the Lore page.' : undefined} />
      )}
      {rows.length > 0 && visible.length === 0 && <QueueEmpty title="No matches" hint="Nothing loaded matches that search." />}

      <QueueList loading={loading && rows.length > 0}>
        {visible.map((s) => {
          const open = openId === s.id
          const known = conflicts[s.id] ?? s.check?.conflicts ?? []
          const blocked = s.check?.error ?? null
          const nothingLeft = s.check ? s.check.applies.length === 0 && known.length > 0 : false
          return (
            <QueueCard
              key={s.id}
              id={s.id}
              open={open}
              onToggle={() => setOpen(open ? null : s.id)}
              status={s.status}
              showStatus={status === ''}
              leading={<CardThumb>{s.kind === 'article' ? <BookOpenText size={20} /> : <CalendarClock size={20} />}</CardThumb>}
              eyebrow={<><span>{s.kind === 'article' ? 'Story' : 'Chronology'}</span><span>#{s.id}</span></>}
              title={loreSuggestionSummary(s)}
              meta={<><span>by <UserName id={s.user_id} name={s.username} /></span>{s.status === 'pending' && <SubmitterBadge userId={s.user_id} />}<span>{relativeTime(s.created_at)}</span>{s.status === 'pending' && known.length > 0 && <span className="text-amber-400">{known.length} part{known.length === 1 ? '' : 's'} no longer apply</span>}</>}
              summary={s.note ? <p className="text-xs text-text-muted line-clamp-2">“{s.note}”</p> : undefined}
              muted={s.status !== 'pending'}
            >
              <SubmitterPanel userId={s.user_id} name={s.username} />
              {s.note && <NoteQuote who={`${s.username || 'The listener'} wrote`}>{s.note}</NoteQuote>}
              <div>
                <CardLabel>Changes</CardLabel>
                <ChangesView s={s} />
              </div>
              {s.review_note && <NoteQuote who={`Review note${s.reviewer_username ? ` from ${s.reviewer_username}` : ''}`}>{s.review_note}</NoteQuote>}

              {s.status === 'pending' ? (
                <>
                  {known.length > 0 && (
                    <div className="rounded-xl bg-amber-500/10 px-3.5 py-2.5 space-y-1.5">
                      <p className="text-xs font-semibold text-amber-300 flex items-center gap-1.5"><TriangleAlert size={13} /> The page changed since this was suggested. These parts no longer apply:</p>
                      <Lines items={known} tone="warn" />
                      <p className="text-[11px] text-text-muted">{nothingLeft ? 'Nothing else is left to apply.' : 'Approving applies the rest and leaves these out.'}</p>
                    </div>
                  )}
                  <ReviewBar
                    note={notes[s.id] || ''}
                    onNote={(v) => setNotes((n) => ({ ...n, [s.id]: v }))}
                    notePlaceholder="Note for the listener (optional)"
                    busy={isSending(s.id)}
                    blocked={blocked ?? (nothingLeft ? 'Nothing in this suggestion still applies.' : null)}
                    onReject={() => void review(s, 'reject')}
                    onApprove={blocked || nothingLeft ? undefined : () => void review(s, 'approve', known.length > 0)}
                    approveLabel={known.length > 0 ? 'Approve the rest' : 'Approve'}
                    approveTitle="Applies these changes to Juice Lore now."
                  />
                </>
              ) : (
                <div className="space-y-2">
                  {s.status === 'approved' && !!s.applied.applied?.length && <><CardLabel>Applied</CardLabel><Lines items={s.applied.applied} tone="muted" /></>}
                  {s.status === 'approved' && !!s.applied.skipped?.length && <><CardLabel>Left out</CardLabel><Lines items={s.applied.skipped} tone="warn" /></>}
                  <ReviewedLine reviewer={s.reviewer_username} when={s.reviewed_at ? relativeTime(s.reviewed_at) : null} />
                </div>
              )}
            </QueueCard>
          )
        })}
      </QueueList>
      <LoadMore left={left - rows.length} step={PAGE} loading={loadingMore} onClick={() => void loadMore()} />
    </QueuePage>
  )
}
