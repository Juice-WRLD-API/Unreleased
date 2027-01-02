import { Loader2, CheckCircle, RotateCcw, Hash, Calendar, MessageSquare, Music2, ChevronLeft } from 'lucide-react'
import * as reportsApi from '../lib/reportsApi'
import type { SongReportRow, SongReportStatus } from '../lib/reportsApi'
import { buildImageUrl, CATEGORY_LABELS } from '../lib/juicewrldApi'
import { useMemo, useState } from 'react'
import { StatusChip, Empty, AppSection, matchesQuery, relativeTime, shortDate } from './adminShared'
import {
  CardThumb, NoteQuote, QueueCard, QueueEmpty, QueueFilter, QueueList, QueuePage, QueueSearchField, RefreshButton,
  ReverseButton, ReviewBar, ReviewedLine, useQueueOpen,
} from './adminQueue'
import { SongRef } from './queueMenus'
import { useReportsTabState, REPORT_FILTERS, REPORTS_QUEUE } from '../hooks/useReportsTabState'
import { useReviewQueue } from '../hooks/useReviewQueue'

// User-submitted song issue reports (wrong/missing info or lyrics). The app's
// own submit path folds the issue checkboxes into the message text, so the
// message is rendered verbatim; resolving PATCHes status + review_notes and
// the server records who reviewed and when. Used both as an AdminPage tab
// and standalone in EditorProfileView for editor-only accounts.

export default function ReportsTab({ reports: loaded, status, setStatus, onChanged, onReviewed, compact = false, loading = false, onRefresh }: {
  reports: SongReportRow[]
  status: SongReportStatus | ''
  setStatus: (s: SongReportStatus | '') => void
  onChanged: () => void
  /** A report was resolved: lets the full page update that row without loading the list again. */
  onReviewed?: (id: number, next: Pick<SongReportRow, 'status' | 'review_notes'>) => void
  /** Single-pane list↔detail (same shape as ReportsTab.mobile) instead of the
   *  fixed-320px-sidebar master-detail split below. The split assumes a full
   *  page's worth of width; squeezed into a bento tile it left the detail
   *  pane a sliver or clipped outright. Pass this wherever the tab renders
   *  inside a tile rather than a full AdminPage panel. */
  compact?: boolean
  loading?: boolean
  onRefresh?: () => void
}): JSX.Element {
  const { rows: reports, isSending, review: sendReview } = useReviewQueue(REPORTS_QUEUE, loaded, status === 'pending')
  // The full page opens cards itself (useQueueOpen); only the compact tile
  // uses the hook's selection.
  const { actionId, notes, setNotes, setSelected, songLabel, songOf, doReview, r, rSong } = useReportsTabState(reports, onChanged, false)
  const [query, setQuery] = useState('')
  const visible = useMemo(() => reports.filter(x => matchesQuery(query, songLabel(x), x.message, x.contact, `#${x.id}`)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- songLabel reads the catalogue map, which only fills in names
    [reports, query])
  const [openId, setOpen] = useQueueOpen(visible, x => x.id)
  const resolve = (x: SongReportRow): Promise<void> => sendReview(x.id, async () => {
    const review_notes = notes[x.id] ?? x.review_notes ?? ''
    await reportsApi.reviewSongReport(x.id, { status: 'resolved', review_notes })
    if (onReviewed) onReviewed(x.id, { status: 'resolved', review_notes })
    else onChanged()
  }, { failed: `Couldn't resolve the report on “${songLabel(x)}”`, reopen: () => setOpen(x.id) })

  if (compact) {
    if (r) return (
      <div className="flex flex-col h-full overflow-hidden">
        <div className="shrink-0 flex items-center gap-1.5 pb-2">
          <button aria-label="Back" onClick={() => setSelected(null)}
            className="p-1 -ml-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-raised transition-colors">
            <ChevronLeft size={16} />
          </button>
          <h2 className="flex-1 min-w-0 truncate text-text-primary text-sm font-bold">{songLabel(r)}</h2>
          <StatusChip status={r.status} />
        </div>
        <div className="flex-1 overflow-y-auto pr-1 space-y-3">
          <div className="flex items-center gap-3 text-xs text-text-muted flex-wrap">
            {reportsApi.reportSongId(r) != null && <span className="flex items-center gap-1"><Hash size={10} />{reportsApi.reportSongId(r)}</span>}
            {rSong?.era?.name && <span>{rSong.era.name}</span>}
            <span className="flex items-center gap-1"><Calendar size={10} />{shortDate(r.created_at ?? null)}</span>
          </div>
          <AppSection label="Report" value={r.message} />
          {r.status !== 'pending' && r.review_notes && (
            <AppSection label="Review notes" value={r.review_notes} />
          )}
          {r.status === 'pending' && (
            <textarea
              value={notes[r.id] || ''}
              onChange={e => setNotes(n => ({ ...n, [r.id]: e.target.value }))}
              placeholder="Optional note recorded with the resolution…"
              rows={2}
              className="w-full bg-surface-overlay border border-[var(--border)] rounded-lg px-2.5 py-2 text-text-primary text-xs resize-none focus:outline-none focus:border-accent/40"
            />
          )}
          {actionId === r.id ? (
            <div className="flex justify-center py-1"><Loader2 size={14} className="animate-spin text-text-muted" /></div>
          ) : r.status === 'pending' ? (
            <button onClick={() => doReview(r, 'resolved')}
              className="w-full py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 text-xs font-semibold transition-colors flex items-center justify-center gap-1.5">
              <CheckCircle size={12} /> Resolve
            </button>
          ) : (
            <button onClick={() => doReview(r, 'pending')}
              className="w-full py-1.5 rounded-lg bg-surface-overlay hover:bg-surface-raised text-text-secondary text-xs font-semibold transition-colors flex items-center justify-center gap-1.5">
              <RotateCcw size={12} /> Reopen
            </button>
          )}
        </div>
      </div>
    )

    return (
      <div className="flex flex-col h-full overflow-hidden">
        <div className="shrink-0 flex gap-1 flex-wrap mb-2">
          {REPORT_FILTERS.map(f => (
            <button key={f.id || 'all'} onClick={() => setStatus(f.id)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                status === f.id ? 'bg-accent/15 text-accent' : 'text-text-muted hover:text-text-primary hover:bg-surface-overlay'
              }`}>
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex-1 overflow-y-auto pr-1 space-y-1.5">
          {reports.length === 0 && <Empty label="No reports" />}
          {reports.map(item => (
            <button key={item.id} onClick={() => setSelected(item)}
              className={`w-full text-left rounded-xl border border-[var(--border)] px-3 py-2.5 transition-colors hover:bg-[var(--fill)] ${
                item.status !== 'pending' ? 'opacity-60' : ''
              }`}>
              <div className="flex items-center gap-2 mb-1">
                <StatusChip status={item.status} />
                <p className="text-text-primary text-xs font-semibold truncate flex-1 min-w-0">{songLabel(item)}</p>
              </div>
              <p className="text-text-muted text-[11px] truncate">{item.message}</p>
            </button>
          ))}
        </div>
      </div>
    )
  }

  return (
    <QueuePage
      title="Reports"
      description="Problems people flagged with a song's info or lyrics. Resolve one once the song is fixed."
      actions={onRefresh ? <RefreshButton onClick={onRefresh} loading={loading} /> : undefined}
      toolbar={<>
        <QueueFilter options={REPORT_FILTERS.map(f => ({ ...f, count: f.id === status ? reports.length : undefined }))} value={status} onChange={setStatus} />
        <QueueSearchField value={query} onChange={setQuery} placeholder="Search song, message, contact"
          matches={visible.length} total={reports.length} />
      </>}
    >
      {reports.length === 0 && (
        <QueueEmpty loading={loading} title={status === 'pending' ? 'No open reports' : 'No reports here'}
          hint={status === 'pending' ? "Reports people file from a song's menu show up here." : undefined} />
      )}
      {reports.length > 0 && visible.length === 0 && <QueueEmpty title="No matches" hint="Nothing loaded matches that search." />}

      <QueueList loading={loading && reports.length > 0}>
        {visible.map(item => {
          const open = openId === item.id
          const song = songOf(item)
          return (
            <QueueCard
              key={item.id}
              id={item.id}
              open={open}
              onToggle={() => setOpen(open ? null : item.id)}
              status={item.status}
              songId={reportsApi.reportSongId(item)}
              showStatus={status === ''}
              muted={item.status !== 'pending'}
              leading={
                <CardThumb>
                  {song?.image_url
                    ? <img src={buildImageUrl(song.image_url)} alt="" className="w-full h-full object-cover" />
                    : <Music2 size={18} />}
                </CardThumb>
              }
              eyebrow={<>
                {reportsApi.reportSongId(item) != null && <span className="flex items-center gap-0.5"><Hash size={9} />{reportsApi.reportSongId(item)}</span>}
                {song?.era?.name && <span>{song.era.name}</span>}
                {song?.category && <span>{CATEGORY_LABELS[song.category] ?? song.category}</span>}
                <span>{item.status === 'pending' ? relativeTime(item.created_at ?? null) : `resolved ${shortDate(item.reviewed_at ?? null)}`}</span>
              </>}
              title={songLabel(item)}
              summary={<p className="text-xs text-text-secondary line-clamp-2 whitespace-pre-line">{item.message}</p>}
            >
              <AppSection label="Report" value={item.message} />
              {item.contact && (
                <p className="flex items-center gap-1.5 text-xs text-text-muted"><MessageSquare size={11} />{item.contact}</p>
              )}
              {item.status !== 'pending' && item.review_notes && (
                <NoteQuote who={`Review note${item.reviewer_username ? ` from ${item.reviewer_username}` : ''}`}>{item.review_notes}</NoteQuote>
              )}
              {item.status === 'pending' ? (
                <ReviewBar
                  multiline
                  note={notes[item.id] || ''}
                  onNote={v => setNotes(n => ({ ...n, [item.id]: v }))}
                  notePlaceholder="Note recorded with the resolution (optional)"
                  busy={isSending(item.id)}
                  onApprove={() => void resolve(item)}
                  approveLabel="Resolve"
                  extra={reportsApi.reportSongId(item) != null && (
                    <SongRef id={reportsApi.reportSongId(item)!} name="Song page" className="h-8 px-3 rounded-full text-xs font-semibold bg-[var(--fill)] text-text-secondary hover:bg-[var(--fill-strong)]" />
                  )}
                />
              ) : (
                <div className="flex items-center gap-3">
                  <div className="flex-1"><ReviewedLine reviewer={item.reviewer_username} /></div>
                  <ReverseButton onClick={() => doReview(item, 'pending')} busy={actionId === item.id} label="Reopen" />
                </div>
              )}
            </QueueCard>
          )
        })}
      </QueueList>
    </QueuePage>
  )
}
