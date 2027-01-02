import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FolderOpen, Music2, Video } from 'lucide-react'
import {
  adminListFootage, adminReverseFootage, adminReviewFootage, footageKindLabel, footageVideoUrl,
  type FootageStatus, type FootageSubmission,
} from '../lib/footageSubmissionsApi'
import { errorMessage, formatBytes } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { openSongPage } from '../lib/songPage'
import { matchesQuery, relativeTime } from './adminShared'
import { formatLength, openCommunityEditMatch } from './communityEditShared'
import {
  CardChip, CardThumb, LoadMore, NoteQuote, QueueCard, QueueEmpty, QueueError, QueueFilter, QueueList, QueuePage,
  QueueSearchField, RefreshButton, ReverseButton, ReviewBar, ReviewedLine, useQueueKeys, useQueueOpen,
} from './adminQueue'
import { UserName } from './queueMenus'
import { SubmitterBadge, SubmitterPanel } from './SubmitterStats'
import { refreshSubmitterStats } from '../lib/submitterStatsApi'
import { useReviewQueue } from '../hooks/useReviewQueue'
import { askFirst } from '../lib/askFirst'

const PAGE = 50
const FILTERS: { id: FootageStatus | ''; label: string }[] = [
  { id: 'pending', label: 'Pending' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'reversed', label: 'Reversed' },
  { id: '', label: 'All' },
]

const folderFor = (kind: string): string => (kind === 'freestyle' ? 'Footage/Freestyles' : 'Footage')

/** The submitted video. Pending ones carry a signed link, so a plain <video> plays them. */
export function FootageVideo({ submission }: { submission: Pick<FootageSubmission, 'video_url'> }): JSX.Element | null {
  const src = footageVideoUrl(submission)
  if (!src) return <p className="text-[11px] text-text-muted">The video was deleted.</p>
  return <video key={src} src={src} controls preload="metadata" className="w-full max-h-[360px] rounded-lg bg-black" />
}

// Admin → New footage: videos people sent in (GET admin/footage-submissions/).
// Reviewers are trusted accounts of the primary channel and administrators.
// Approving files the video in Files under Footage/ (Footage/Freestyles/ for a
// freestyle), named after the title, which the reviewer can tidy first.
// Reverse takes that upload back. Footage we already have never gets here:
// the server turns it away on submit. `onCountsChanged` refreshes the badge.
export default function FootageSubmissionsTab({ onCountsChanged }: { onCountsChanged: () => void }): JSX.Element {
  const [status, setStatus] = useState<FootageStatus | ''>('pending')
  const [loaded, setRows] = useState<FootageSubmission[]>([])
  const [count, setCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [notes, setNotes] = useState<Record<number, string>>({})
  const [titles, setTitles] = useState<Record<number, string>>({})
  const [actionId, setActionId] = useState<number | null>(null)
  const pageRef = useRef<HTMLDivElement>(null)
  const { rows, isSending, review: sendReview } = useReviewQueue('footage-submissions', loaded, status === 'pending')
  // Without the ones just decided, which the server may still count.
  const left = count - (loaded.length - rows.length)
  // The filter showing now: an answer can come after the reviewer switched.
  const statusRef = useRef(status)
  statusRef.current = status
  const loadSeq = useRef(0)

  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    setLoading(true)
    setError(null)
    try {
      const page = await adminListFootage({ status: status || undefined, limit: PAGE })
      if (seq !== loadSeq.current) return
      setRows(page.results)
      setCount(page.count)
    } catch (e) {
      if (seq !== loadSeq.current) return
      setRows([])
      setCount(0)
      setError(errorMessage(e, 'Could not load footage'))
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
  }, [status])

  useEffect(() => { void load() }, [load])

  const loadMore = async (): Promise<void> => {
    const seq = loadSeq.current
    setLoadingMore(true)
    try {
      const page = await adminListFootage({ status: status || undefined, limit: PAGE, offset: rows.length })
      if (seq !== loadSeq.current) return
      setRows((prev) => {
        const have = new Set(prev.map((r) => r.id))
        return [...prev, ...page.results.filter((r) => !have.has(r.id))]
      })
      setCount(page.count)
    } catch (e) {
      showAppToast(errorMessage(e, 'Could not load more'))
    } finally {
      setLoadingMore(false)
    }
  }

  const visible = useMemo(
    () => rows.filter((r) => matchesQuery(query, r.title, r.song_name, r.source, r.submitter_username, `#${r.id}`)),
    [rows, query],
  )
  const [openId, setOpen] = useQueueOpen(visible, (r) => r.id)
  useQueueKeys(useMemo(() => visible.map((r) => r.id), [visible]), openId, setOpen, pageRef)

  const applyUpdate = (updated: FootageSubmission): void => {
    const now = statusRef.current
    const leaves = now !== '' && updated.status !== now
    setRows((prev) => leaves ? prev.filter((r) => r.id !== updated.id) : prev.map((r) => (r.id === updated.id ? updated : r)))
    if (leaves && now === status) setCount((c) => Math.max(0, c - 1))
    onCountsChanged()
  }

  const review = async (s: FootageSubmission, action: 'approve' | 'reject'): Promise<void> => {
    const title = titles[s.id]?.trim()
    await sendReview(s.id, async () => {
      applyUpdate(await adminReviewFootage(s.id, action, notes[s.id], action === 'approve' && title && title !== s.title ? title : undefined))
      refreshSubmitterStats(s.submitter_id)
    }, { failed: `Couldn't ${action} “${s.title}”`, reopen: () => setOpen(s.id) })
  }

  const reverse = async (s: FootageSubmission): Promise<void> => {
    if (!(await askFirst({ title: 'Take back this approval?', text: `The video is taken out of Files${s.comp_path ? ` (${s.comp_path})` : ''}.`, action: 'Take back', danger: true }))) return
    setActionId(s.id)
    try {
      applyUpdate(await adminReverseFootage(s.id))
      refreshSubmitterStats(s.submitter_id)
    } catch (e) {
      showAppToast(errorMessage(e, "Couldn't reverse the approval"))
    } finally {
      setActionId(null)
    }
  }

  return (
    <QueuePage
      scrollRef={pageRef}
      title="New footage"
      description="Videos of Juice people sent in. Approving files them in Files under Footage (freestyles under Footage/Freestyles)."
      actions={<RefreshButton onClick={() => void load()} loading={loading} />}
      toolbar={<>
        <QueueFilter options={FILTERS.map((f) => ({ ...f, count: f.id === status ? left : undefined }))} value={status} onChange={setStatus} />
        <QueueSearchField value={query} onChange={setQuery} placeholder="Search title, song, source, submitter, #id"
          matches={visible.length} total={rows.length} />
      </>}
    >
      {error && <QueueError message={error} />}
      {!error && rows.length === 0 && (
        <QueueEmpty loading={loading} title={status === 'pending' ? 'Nothing to review' : 'No footage here'}
          hint={status === 'pending' ? 'New footage shows up here when people send it in.' : undefined} />
      )}
      {rows.length > 0 && visible.length === 0 && <QueueEmpty title="No matches" hint="Nothing loaded matches that search." />}

      <QueueList loading={loading && rows.length > 0}>
        {visible.map((s) => {
          const open = openId === s.id
          const fileTitle = titles[s.id] ?? s.title
          return (
            <QueueCard
              key={s.id}
              id={s.id}
              open={open}
              onToggle={() => setOpen(open ? null : s.id)}
              status={s.status}
              songId={s.song}
              showStatus={status === ''}
              muted={s.status !== 'pending'}
              leading={<CardThumb><Video size={18} /></CardThumb>}
              eyebrow={<>
                <span className="font-medium text-text-secondary">{footageKindLabel(s.kind)}</span>
                <UserName id={s.submitter_id} name={s.submitter_username} fallback="Deleted account" />
                {s.status === 'pending' && <SubmitterBadge userId={s.submitter_id} />}
                <span>{relativeTime(s.created_at)}</span>
              </>}
              title={s.title}
              meta={<>
                {s.song_name && <span className="flex items-center gap-1"><Music2 size={10} />{s.song_name}</span>}
                <span>{formatLength(s.duration)} · {formatBytes(s.size)} · {s.extension.toUpperCase()}</span>
              </>}
              summary={s.source ? <p className="text-xs text-text-secondary line-clamp-1">From {s.source}</p> : undefined}
            >
              {open && <FootageVideo submission={s} />}

              {(s.song != null || (s.status === 'approved' && s.comp_path)) && (
                <div className="flex flex-wrap gap-2">
                  {s.song != null && (
                    <CardChip songId={s.song} onClick={() => openSongPage(s.song!)}>
                      <Music2 size={12} /> {s.song_name ?? 'A deleted song'}
                    </CardChip>
                  )}
                  {s.status === 'approved' && s.comp_path && (
                    <CardChip title={`Show in Files${s.comp_channel ? ` (${s.comp_channel})` : ''}`}
                      onClick={() => openCommunityEditMatch({ source: 'footage_submission', score: 100, verdict: 'duplicate', target: 'file', path: s.comp_path!, channel: s.comp_channel })}>
                      <FolderOpen size={12} className="shrink-0" /><span className="truncate">{s.comp_path}</span>
                    </CardChip>
                  )}
                </div>
              )}

              <SubmitterPanel userId={s.submitter_id} name={s.submitter_username} />

              {s.source && <NoteQuote who="Where it is from">{s.source}</NoteQuote>}
              {s.notes && <NoteQuote who={`${s.submitter_username || 'The submitter'} wrote`}>{s.notes}</NoteQuote>}
              {s.review_notes && <NoteQuote who={`Review note${s.reviewer_username ? ` from ${s.reviewer_username}` : ''}`}>{s.review_notes}</NoteQuote>}

              {s.status === 'pending' ? (
                <>
                  <label className="block">
                    <span className="block text-[11px] text-text-muted mb-1">File name in {folderFor(s.kind)}/</span>
                    <span className="flex items-center gap-1">
                      <input value={fileTitle} onChange={(e) => setTitles((t) => ({ ...t, [s.id]: e.target.value }))} maxLength={200}
                        className="flex-1 min-w-0 bg-[var(--fill)] rounded-lg px-3 py-1.5 text-xs text-text-primary focus:outline-none focus:ring-1 focus:ring-accent/50" />
                      <span className="text-[11px] text-text-muted">.{s.extension}</span>
                    </span>
                  </label>
                  <ReviewBar
                    note={notes[s.id] || ''}
                    onNote={(v) => setNotes((n) => ({ ...n, [s.id]: v }))}
                    busy={isSending(s.id)}
                    onReject={() => void review(s, 'reject')}
                    onApprove={() => void review(s, 'approve')}
                    approveTitle={`Adds it to Files at ${folderFor(s.kind)}/${fileTitle.trim() || s.title}.${s.extension}. Rejecting deletes the video.`}
                  />
                </>
              ) : (
                <div className="flex items-center gap-3">
                  <div className="flex-1"><ReviewedLine reviewer={s.reviewer_username} when={s.reviewed_at ? relativeTime(s.reviewed_at) : null} /></div>
                  {s.status === 'approved' && <ReverseButton onClick={() => void reverse(s)} busy={actionId === s.id} />}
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
