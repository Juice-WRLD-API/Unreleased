import { Loader2, CheckCircle, RotateCcw, Hash, Calendar, MessageSquare, Music2, ChevronLeft } from 'lucide-react'
import * as reportsApi from '../lib/reportsApi'
import type { SongReportRow, SongReportStatus } from '../lib/reportsApi'
import { buildImageUrl, CATEGORY_LABELS } from '../lib/juicewrldApi'
import { StatusChip, Empty, shortDate, relativeTime, AppSection, STATUS_STYLE } from './adminShared'
import { useBackToClose } from '../hooks/useBackToClose'
import { useReportsTabState, REPORT_FILTERS, REPORTS_QUEUE } from '../hooks/useReportsTabState'
import { useReviewQueue } from '../hooks/useReviewQueue'

// User-submitted song issue reports (wrong/missing info or lyrics). The app's
// own submit path folds the issue checkboxes into the message text, so the
// message is rendered verbatim; resolving PATCHes status + review_notes and
// the server records who reviewed and when. Used both as an AdminPage tab
// and standalone in EditorProfileView for editor-only accounts.

export default function ReportsTab({ reports: loaded, status, setStatus, onChanged, onReviewed }: {
  reports: SongReportRow[]
  status: SongReportStatus | ''
  setStatus: (s: SongReportStatus | '') => void
  onChanged: () => void
  /** A report was resolved: lets the admin page update that row without loading the list again. */
  onReviewed?: (id: number, next: Pick<SongReportRow, 'status' | 'review_notes'>) => void
}): JSX.Element {
  const { rows: reports, isSending, review: sendReview } = useReviewQueue(REPORTS_QUEUE, loaded, status === 'pending')
  const { actionId, notes, setNotes, setSelected, songLabel, songOf, doReview, r, rSong } = useReportsTabState(reports, onChanged, false)

  const resolve = (x: SongReportRow): Promise<void> => sendReview(x.id, async () => {
    const review_notes = notes[x.id] ?? x.review_notes ?? ''
    await reportsApi.reviewSongReport(x.id, { status: 'resolved', review_notes })
    if (onReviewed) onReviewed(x.id, { status: 'resolved', review_notes })
    else onChanged()
  }, { failed: `Couldn't resolve the report on “${songLabel(x)}”`, reopen: () => setSelected(x) })

  useBackToClose(() => setSelected(null), r != null)

  if (r) return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      <div className="shrink-0 flex items-center gap-2 px-2 py-1.5 border-b border-[var(--separator)]">
        <button onClick={() => setSelected(null)}
          className="glass-button w-11 h-11 shrink-0 flex items-center justify-center rounded-full text-text-primary active:opacity-60 transition-opacity">
          <ChevronLeft size={24} strokeWidth={2.25} className="-ml-0.5" />
        </button>
        <h2 className="flex-1 min-w-0 truncate text-text-primary text-headline">{songLabel(r)}</h2>
        <StatusChip status={r.status} />
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-14 h-14 rounded-xl bg-surface-overlay flex items-center justify-center shrink-0 overflow-hidden">
            {rSong?.image_url
              ? <img src={buildImageUrl(rSong.image_url)} alt="" className="w-full h-full object-cover" />
              : <Music2 size={22} className="text-text-muted opacity-40" />}
          </div>
          <div className="flex-1 min-w-0 flex flex-col gap-1 text-xs text-text-muted">
            {reportsApi.reportSongId(r) != null && <span className="flex items-center gap-1"><Hash size={10} />{reportsApi.reportSongId(r)}</span>}
            {rSong?.era?.name && <span>{rSong.era.name}</span>}
            {rSong?.category && <span>{CATEGORY_LABELS[rSong.category] ?? rSong.category}</span>}
            <span className="flex items-center gap-1"><Calendar size={10} />{shortDate(r.created_at ?? null)}</span>
            {r.contact && <span className="flex items-center gap-1"><MessageSquare size={10} />{r.contact}</span>}
            {r.reviewer_username && <span>Reviewed by {r.reviewer_username}</span>}
          </div>
        </div>

        <AppSection label="Report" value={r.message} />

        {r.status !== 'pending' && r.review_notes && (
          <AppSection label="Review notes" value={r.review_notes} />
        )}

        {r.status === 'pending' && (
          <label className="space-y-2 block">
            <span className="text-footnote font-semibold text-text-secondary">Review note</span>
            <textarea
              value={notes[r.id] || ''}
              onChange={e => setNotes(n => ({ ...n, [r.id]: e.target.value }))}
              placeholder="Optional note recorded with the resolution…"
              rows={3}
              className="w-full bg-[var(--fill)] border border-transparent rounded-xl px-3.5 py-2.5 text-text-primary text-sm resize-none focus:outline-none focus:border-accent/40"
            />
          </label>
        )}
      </div>

      <div className="shrink-0 p-3 border-t border-[var(--separator)]">
        {actionId === r.id || isSending(r.id) ? (
          <div className="flex justify-center py-2.5"><Loader2 size={16} className="animate-spin text-text-muted" /></div>
        ) : r.status === 'pending' ? (
          <button onClick={() => void resolve(r)}
            className="w-full h-11 rounded-full bg-emerald-500/15 active:bg-emerald-500/25 text-emerald-500 text-headline transition-colors flex items-center justify-center gap-1.5">
            <CheckCircle size={15} /> Resolve
          </button>
        ) : (
          <button onClick={() => doReview(r, 'pending')}
            className="w-full h-11 rounded-xl bg-surface-overlay active:bg-[var(--fill)] text-text-secondary text-sm font-semibold transition-colors flex items-center justify-center gap-1.5">
            <RotateCcw size={15} /> Reopen
          </button>
        )}
      </div>
    </div>
  )

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      <div className="shrink-0 flex gap-2 overflow-x-auto scrollbar-none px-3 py-2.5 border-b border-[var(--separator)]">
        {REPORT_FILTERS.map(f => (
          <button key={f.id || 'all'} onClick={() => setStatus(f.id)}
            className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
              status === f.id ? 'bg-accent/15 text-accent' : 'text-text-muted bg-surface-overlay active:text-text-primary'
            }`}>
            {f.label}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto">
        {reports.length === 0 && <Empty label="No reports" />}
        {reports.map(item => (
          <button key={item.id} onClick={() => setSelected(item)}
            className={`w-full text-left px-3 py-3 border-b border-[var(--separator)] border-l-2 ${STATUS_STYLE[item.status]?.border ?? 'border-l-transparent'} transition-colors active:bg-[var(--fill)] ${
              item.status !== 'pending' ? 'opacity-60' : ''
            }`}>
            <p className="text-text-primary text-body font-semibold truncate">{songLabel(item)}</p>
            <p className="text-text-muted text-footnote truncate mt-0.5">{item.message}</p>
            <p className="text-text-muted text-[11px] mt-1">
              {(c => c && `${CATEGORY_LABELS[c] ?? c} · `)(songOf(item)?.category)}
              {item.status === 'pending'
                ? relativeTime(item.created_at ?? null)
                : `resolved · ${shortDate(item.reviewed_at ?? null)}`}
            </p>
          </button>
        ))}
      </div>
    </div>
  )
}
