import { useMemo, useRef, useState } from 'react'
import { Calendar, Hash, MessageSquare, Bot, CopyMinus } from 'lucide-react'
import { dedupeAutomatedFeedback, type FeedbackRow } from '../lib/reportsApi'
import type { FeedbackFilter } from '../hooks/useAdminQueue'
import { AppSection, CopyButton, matchesQuery, relativeTime, shortDate } from './adminShared'
import { glassPillButton } from './glassControls'
import {
  CardThumb, LoadMore, QueueCard, QueueEmpty, QueueFilter, QueueList, QueuePage, QueueSearchField, RefreshButton,
  useQueueKeys, useQueueOpen,
} from './adminQueue'

// Read-only view of GET /juicewrld/feedback/ - what people sent from Settings >
// Feedback, the chat /feedback command, `devfeedback send`, and the automated
// crash reports ErrorBoundary files on its own. The endpoint has no status or
// review fields, so unlike ReportsTab there's nothing to resolve here.

const FEEDBACK_FILTERS: { id: FeedbackFilter; label: string }[] = [
  { id: 'human', label: 'People' },
  { id: 'automated', label: 'Automated' },
  { id: '', label: 'All' },
]

// Cards per "Show more": crash reports pile up into the hundreds.
const PAGE = 60

interface ParsedFeedback {
  category: string | null
  body: string
  version: string | null
}

// submitFeedback folds the category into a "[Bug] " prefix and the app version
// into a trailing " - Unreleased vX" line (the API has no fields for either).
// Split them back out for display; anything that doesn't match (older rows,
// other clients) falls through as plain text.
function parseFeedback(message: string): ParsedFeedback {
  let body = message
  let category: string | null = null
  let version: string | null = null
  const cat = /^\[([^\]\n]{1,24})\]\s*/.exec(body)
  if (cat) { category = cat[1]; body = body.slice(cat[0].length) }
  const ver = /\n+\s*-\s*Unreleased v(\S+)\s*$/.exec(body)
  if (ver) { version = ver[1]; body = body.slice(0, ver.index) }
  return { category, body: body.trim() || message, version }
}

function CategoryChip({ label }: { label: string }): JSX.Element {
  return <span className="shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-accent/15 text-accent">{label}</span>
}

export default function FeedbackTab({ feedback: allFeedback, filter, setFilter, loading = false, onRefresh }: {
  feedback: FeedbackRow[]
  filter: FeedbackFilter
  setFilter: (f: FeedbackFilter) => void
  loading?: boolean
  onRefresh?: () => void
}): JSX.Element {
  // Collapses repeat crash reports (same error) into their newest row. Only
  // automated rows are affected, so the toggle is hidden on the People filter.
  const [hideDupes, setHideDupes] = useState(false)
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE)
  const pageRef = useRef<HTMLDivElement>(null)
  const canDedupe = filter !== 'human'
  const { rows: feedback, extra } = useMemo(
    () => (hideDupes && canDedupe ? dedupeAutomatedFeedback(allFeedback) : { rows: allFeedback, extra: new Map<number, number>() }),
    [allFeedback, hideDupes, canDedupe],
  )
  const parsed = useMemo(() => new Map(feedback.map(f => [f.id, parseFeedback(f.message)])), [feedback])
  const visible = useMemo(() => feedback.filter(f => matchesQuery(query, f.message, f.contact, `#${f.id}`)), [feedback, query])
  const cards = useMemo(() => visible.slice(0, shown), [visible, shown])
  // Nothing to approve here; opening a card shows the whole message, its
  // version and a copyable contact.
  const [openId, setOpen] = useQueueOpen(cards, f => f.id)
  useQueueKeys(useMemo(() => cards.map(f => f.id), [cards]), openId, setOpen, pageRef)

  return (
    <QueuePage
      scrollRef={pageRef}
      title="Feedback"
      description="What people sent from Settings → Feedback and the chat /feedback command, plus the app's own crash reports."
      actions={onRefresh ? <RefreshButton onClick={onRefresh} loading={loading} /> : undefined}
      toolbar={<>
        <QueueFilter
          options={FEEDBACK_FILTERS.map(o => ({ ...o, count: o.id === filter ? feedback.length : undefined }))}
          value={filter}
          onChange={(v) => { setFilter(v); setShown(PAGE) }} />
        {canDedupe && (
          <button onClick={() => setHideDupes(v => !v)} title="Show only the newest report of each repeated crash" className={glassPillButton(hideDupes)}>
            <CopyMinus size={13} /> Hide repeats
          </button>
        )}
        <QueueSearchField value={query} onChange={setQuery} placeholder="Search messages, contact, #id"
          matches={visible.length} total={feedback.length} />
      </>}
    >
      {feedback.length === 0 && <QueueEmpty loading={loading} title="No feedback here" />}
      {feedback.length > 0 && visible.length === 0 && <QueueEmpty title="No matches" hint="Nothing loaded matches that search." />}

      <QueueList loading={loading && feedback.length > 0}>
        {cards.map(f => {
          const p = parsed.get(f.id)!
          const open = openId === f.id
          const dupes = extra.get(f.id) ?? 0
          return (
            <QueueCard
              key={f.id}
              id={f.id}
              open={open}
              onToggle={() => setOpen(open ? null : f.id)}
              leading={<CardThumb size="sm">{f.automated ? <Bot size={16} /> : <MessageSquare size={16} />}</CardThumb>}
              eyebrow={<>
                {p.category && <CategoryChip label={p.category} />}
                <span className="flex items-center gap-0.5"><Hash size={9} />{f.id}</span>
                <span>{relativeTime(f.created_at ?? null)}</span>
                {p.version && <span>v{p.version}</span>}
                {dupes > 0 && <span className="flex items-center gap-0.5"><CopyMinus size={10} />×{dupes + 1}</span>}
              </>}
              title={<span className="font-medium">{p.body.split('\n')[0]}</span>}
              summary={p.body.includes('\n') ? <p className="text-xs text-text-secondary line-clamp-3 whitespace-pre-line">{p.body.slice(p.body.indexOf('\n') + 1)}</p> : undefined}
              meta={f.contact ? <span className="flex items-center gap-1"><MessageSquare size={10} />{f.contact}</span> : undefined}
            >
              <AppSection label="Message" value={p.body} copyText={f.message} />
              <div className="flex items-center gap-x-4 gap-y-1 flex-wrap text-[11px] text-text-muted">
                <span className="flex items-center gap-1"><Calendar size={10} />{shortDate(f.created_at ?? null)}</span>
                {f.automated && <span className="flex items-center gap-1"><Bot size={10} />Automated</span>}
                {dupes > 0 && <span>{dupes} older {dupes === 1 ? 'repeat' : 'repeats'} hidden</span>}
                {f.contact && <span className="flex items-center gap-1">Contact: {f.contact}<CopyButton text={f.contact} label="contact" /></span>}
              </div>
            </QueueCard>
          )
        })}
      </QueueList>

      <LoadMore left={visible.length - cards.length} step={PAGE} onClick={() => setShown(s => s + PAGE)} />
    </QueuePage>
  )
}
