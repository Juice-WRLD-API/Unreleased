import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AudioLines, FolderOpen, Music2, PencilLine } from 'lucide-react'
import {
  adminListCommunityEdits, adminReverseCommunityEdit, adminReviewCommunityEdit, communityEditKindLabel,
  type CommunityEdit, type CommunityEditStatus,
} from '../lib/communityEditsApi'
import { errorMessage, formatBytes } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { matchesQuery, relativeTime } from './adminShared'
import { CommunityEditPlayer, formatLength, openCommunityEditMatch } from './communityEditShared'
import {
  CardChip, CardThumb, LoadMore, NoteQuote, QueueCard, QueueEmpty, QueueError, QueueFilter, QueueList, QueuePage,
  QueueSearchField, RefreshButton, ReverseButton, ReviewBar, ReviewedLine, useQueueKeys, useQueueOpen,
} from './adminQueue'
import { UserName } from './queueMenus'
import { SubmitterBadge, SubmitterPanel } from './SubmitterStats'
import { refreshSubmitterStats } from '../lib/submitterStatsApi'
import { useReviewQueue } from '../hooks/useReviewQueue'
import CommunityEditEditDialog from './CommunityEditEditDialog'
import { askFirst } from '../lib/askFirst'

const PAGE = 50
const FILTERS: { id: CommunityEditStatus | ''; label: string }[] = [
  { id: 'pending', label: 'Pending' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'reversed', label: 'Reversed' },
  { id: '', label: 'All' },
]

// Admin → Remixes & edits: what people sent in (GET admin/community-edits/).
// Reviewers are managers of the primary channel and administrators. Approving
// adds the file to the community channel in Files at
// <Type>/<Era>/<title> by <name>.<ext>, and Reverse
// takes that upload back. Duplicates never get here: the server turns them
// away on submit. `onCountsChanged` refreshes the nav badge after a review.
export default function CommunityEditsTab({ onCountsChanged }: { onCountsChanged: () => void }): JSX.Element {
  const [status, setStatus] = useState<CommunityEditStatus | ''>('pending')
  const [loaded, setRows] = useState<CommunityEdit[]>([])
  const [count, setCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [notes, setNotes] = useState<Record<number, string>>({})
  const [actionId, setActionId] = useState<number | null>(null)
  const [editing, setEditing] = useState<CommunityEdit | null>(null)
  const pageRef = useRef<HTMLDivElement>(null)
  const { rows, isSending, review: sendReview } = useReviewQueue('community-edits', loaded, status === 'pending')
  // Without the ones just decided, which the server may still count.
  const left = count - (loaded.length - rows.length)
  // The filter showing now: an answer can come after the reviewer switched.
  const statusRef = useRef(status)
  statusRef.current = status

  // Bumped by every first-page load, so a slow answer for a filter you just
  // left can't land on this one.
  const loadSeq = useRef(0)

  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    setLoading(true)
    setError(null)
    try {
      const page = await adminListCommunityEdits({ status: status || undefined, limit: PAGE })
      if (seq !== loadSeq.current) return
      setRows(page.results)
      setCount(page.count)
    } catch (e) {
      if (seq !== loadSeq.current) return
      setRows([])
      setCount(0)
      setError(errorMessage(e, 'Could not load edits'))
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
  }, [status])

  useEffect(() => { void load() }, [load])

  const loadMore = async (): Promise<void> => {
    const seq = loadSeq.current
    setLoadingMore(true)
    try {
      const page = await adminListCommunityEdits({ status: status || undefined, limit: PAGE, offset: rows.length })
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
    () => rows.filter((r) => matchesQuery(query, r.title, r.song_name, r.submitter_username, `#${r.id}`)),
    [rows, query],
  )
  const [openId, setOpen] = useQueueOpen(visible, (r) => r.id)
  useQueueKeys(useMemo(() => visible.map((r) => r.id), [visible]), openId, setOpen, pageRef)

  const applyUpdate = (updated: CommunityEdit): void => {
    const now = statusRef.current
    const leaves = now !== '' && updated.status !== now
    setRows((prev) => leaves ? prev.filter((r) => r.id !== updated.id) : prev.map((r) => (r.id === updated.id ? updated : r)))
    if (leaves && now === status) setCount((c) => Math.max(0, c - 1))
    onCountsChanged()
  }

  const review = async (edit: CommunityEdit, action: 'approve' | 'reject'): Promise<void> => {
    await sendReview(edit.id, async () => {
      applyUpdate(await adminReviewCommunityEdit(edit.id, action, notes[edit.id]))
      refreshSubmitterStats(edit.submitter_id)
    }, { failed: `Couldn't ${action} “${edit.title}”`, reopen: () => setOpen(edit.id) })
  }

  const reverse = async (edit: CommunityEdit): Promise<void> => {
    if (!(await askFirst({ title: 'Take back this approval?', text: 'The file is taken out of Files (Community channel).', action: 'Take back', danger: true }))) return
    setActionId(edit.id)
    try {
      applyUpdate(await adminReverseCommunityEdit(edit.id))
      refreshSubmitterStats(edit.submitter_id)
    } catch (e) {
      showAppToast(errorMessage(e, "Couldn't reverse the approval"))
    } finally {
      setActionId(null)
    }
  }

  return (
    <QueuePage
      scrollRef={pageRef}
      title="Remixes & edits"
      description="Remixes, stems and edits people sent in. Approving files them in the Community channel by type and era, as “title by name”."
      actions={<RefreshButton onClick={() => void load()} loading={loading} />}
      toolbar={<>
        <QueueFilter options={FILTERS.map((f) => ({ ...f, count: f.id === status ? left : undefined }))} value={status} onChange={setStatus} />
        <QueueSearchField value={query} onChange={setQuery} placeholder="Search title, song, submitter, #id"
          matches={visible.length} total={rows.length} />
      </>}
    >
      {error && <QueueError message={error} />}
      {!error && rows.length === 0 && (
        <QueueEmpty loading={loading} title={status === 'pending' ? 'Nothing to review' : 'No edits here'}
          hint={status === 'pending' ? 'New remixes and edits show up here when people send them in.' : undefined} />
      )}
      {rows.length > 0 && visible.length === 0 && <QueueEmpty title="No matches" hint="Nothing loaded matches that search." />}

      <QueueList loading={loading && rows.length > 0}>
        {visible.map((s) => {
          const open = openId === s.id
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
              leading={<CardThumb><AudioLines size={18} /></CardThumb>}
              eyebrow={<>
                <span className="font-medium text-text-secondary">{communityEditKindLabel(s.kind)}</span>
                <UserName id={s.submitter_id} name={s.submitter_username} fallback="Deleted account" />
                {s.status === 'pending' && <SubmitterBadge userId={s.submitter_id} />}
                <span>{relativeTime(s.created_at)}</span>
              </>}
              title={s.title}
              meta={<>
                {s.song_name && <span className="flex items-center gap-1"><Music2 size={10} />{s.song_name}</span>}
                <span>{formatLength(s.duration)} · {formatBytes(s.size)} · {s.extension.toUpperCase()}</span>
              </>}
              summary={s.notes ? <p className="text-xs text-text-secondary line-clamp-1">&ldquo;{s.notes}&rdquo;</p> : undefined}
            >
              <CommunityEditPlayer edit={s} />

              {(s.song != null || s.status === 'pending' || s.status === 'approved') && (
                <div className="flex flex-wrap gap-2">
                  {(s.status === 'pending' || s.status === 'approved') && (
                    <CardChip title="Change the title, type, song or notes" onClick={() => setEditing(s)}>
                      <PencilLine size={12} /> Edit details
                    </CardChip>
                  )}
                  {s.song != null && (
                    <CardChip songId={s.song} onClick={() => openCommunityEditMatch({ source: 'song', score: 100, verdict: 'similar', target: 'song', song: { id: s.song!, public_id: s.song_public_id ?? 0, name: s.song_name ?? '' }, path: '' })}>
                      <Music2 size={12} /> Made from {s.song_name ?? 'a deleted song'}
                    </CardChip>
                  )}
                  {s.status === 'approved' && s.comp_path && (
                    <CardChip title={`Show in Files${s.comp_channel ? ` (${s.comp_channel})` : ''}`}
                      onClick={() => openCommunityEditMatch({ source: 'community_edit', score: 100, verdict: 'duplicate', target: 'file', path: s.comp_path!, channel: s.comp_channel })}>
                      <FolderOpen size={12} className="shrink-0" /><span className="truncate">{s.comp_path}</span>
                    </CardChip>
                  )}
                </div>
              )}

              <SubmitterPanel userId={s.submitter_id} name={s.submitter_username} />

              {s.notes && <NoteQuote who={`${s.submitter_username || 'The submitter'} wrote`}>{s.notes}</NoteQuote>}
              {s.review_notes && <NoteQuote who={`Review note${s.reviewer_username ? ` from ${s.reviewer_username}` : ''}`}>{s.review_notes}</NoteQuote>}

              {s.status === 'pending' ? (
                <ReviewBar
                  note={notes[s.id] || ''}
                  onNote={(v) => setNotes((n) => ({ ...n, [s.id]: v }))}
                  busy={isSending(s.id)}
                  onReject={() => void review(s, 'reject')}
                  onApprove={() => void review(s, 'approve')}
                  approveTitle="Adds it to the Community channel in Files, under its type and era."
                />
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
      {editing && (
        <CommunityEditEditDialog
          edit={editing}
          onClose={() => setEditing(null)}
          onSaved={(updated) => { applyUpdate(updated); showAppToast(`Saved “${updated.title}”`, { tone: 'info' }) }}
        />
      )}
    </QueuePage>
  )
}
