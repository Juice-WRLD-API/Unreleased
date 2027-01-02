import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FolderOpen, Hash, Search } from 'lucide-react'
import { openInFiles } from './SongContextMenu'
import { SongRef, UserName } from './queueMenus'
import {
  adminListCoverArt, adminReverseCoverArt, adminReviewCoverArt, type CoverArtStatus, type CoverArtSubmission,
} from '../lib/coverArtApi'
import { errorMessage, formatBytes } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { matchesQuery, relativeTime } from './adminShared'
import { CoverArtImage, SongImage } from './coverArtShared'
import {
  CardChip, CardLabel, LoadMore, NoteQuote, QueueCard, QueueEmpty, QueueError, QueueFilter, QueueList, QueuePage,
  QueueSearchField, RefreshButton, ReverseButton, ReviewBar, ReviewedLine, useQueueKeys, useQueueOpen,
} from './adminQueue'
import { SubmitterBadge, SubmitterPanel } from './SubmitterStats'
import { refreshSubmitterStats } from '../lib/submitterStatsApi'
import { useReviewQueue } from '../hooks/useReviewQueue'
import { askFirst } from '../lib/askFirst'

const PAGE = 50
const FILTERS: { id: CoverArtStatus | ''; label: string }[] = [
  { id: 'pending', label: 'Pending' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'reversed', label: 'Reversed' },
  { id: '', label: 'All' },
]

// Admin → Cover art: covers people sent in for songs (GET admin/cover-art/).
// Reviewers are managers of the primary channel and administrators - songs
// aren't per channel, so the active channel doesn't matter here. Approving
// never changes the song: it adds the image to the community channel in Files
// under Cover Arts/Community-Made/, and Reverse takes that upload back. Loads its own rows, like CompProposalsTab; `onCountsChanged` refreshes
// the nav badge after a review.
export default function CoverArtTab({ onCountsChanged }: { onCountsChanged: () => void }): JSX.Element {
  const [status, setStatus] = useState<CoverArtStatus | ''>('pending')
  const [loaded, setRows] = useState<CoverArtSubmission[]>([])
  const [count, setCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [notes, setNotes] = useState<Record<number, string>>({})
  const [actionId, setActionId] = useState<number | null>(null)
  const pageRef = useRef<HTMLDivElement>(null)
  const { rows, isSending, review: sendReview } = useReviewQueue('cover-art', loaded, status === 'pending')
  // Without the ones just decided, which the server may still count.
  const left = count - (loaded.length - rows.length)
  // The filter showing now: an answer can come after the reviewer switched.
  const statusRef = useRef(status)
  statusRef.current = status

  // Bumped by every first-page load, so a slow answer for the filter you just
  // left (or a "Show more" started before the switch) can't land on this one.
  const loadSeq = useRef(0)

  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    setLoading(true)
    setError(null)
    try {
      const page = await adminListCoverArt({ status: status || undefined, limit: PAGE })
      if (seq !== loadSeq.current) return
      setRows(page.results)
      setCount(page.count)
    } catch (e) {
      if (seq !== loadSeq.current) return
      setRows([])
      setCount(0)
      setError(errorMessage(e, 'Could not load cover art'))
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
  }, [status])

  useEffect(() => { void load() }, [load])

  const loadMore = async (): Promise<void> => {
    const seq = loadSeq.current
    setLoadingMore(true)
    try {
      const page = await adminListCoverArt({ status: status || undefined, limit: PAGE, offset: rows.length })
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
    () => rows.filter((r) => matchesQuery(query, r.song_name, r.submitter_username, `#${r.id}`, r.song_public_id)),
    [rows, query],
  )
  const [openId, setOpen] = useQueueOpen(visible, (r) => r.id)
  useQueueKeys(useMemo(() => visible.map((r) => r.id), [visible]), openId, setOpen, pageRef)

  const applyUpdate = (updated: CoverArtSubmission): void => {
    const now = statusRef.current
    const leaves = now !== '' && updated.status !== now
    setRows((prev) => leaves ? prev.filter((r) => r.id !== updated.id) : prev.map((r) => (r.id === updated.id ? updated : r)))
    if (leaves && now === status) setCount((c) => Math.max(0, c - 1))
    onCountsChanged()
  }

  const review = async (sub: CoverArtSubmission, action: 'approve' | 'reject'): Promise<void> => {
    await sendReview(sub.id, async () => {
      applyUpdate(await adminReviewCoverArt(sub.id, action, notes[sub.id]))
      refreshSubmitterStats(sub.submitter_id)
    }, { failed: `Couldn't ${action} the cover for “${sub.song_name || 'a deleted song'}”`, reopen: () => setOpen(sub.id) })
  }

  const reverse = async (sub: CoverArtSubmission): Promise<void> => {
    if (!(await askFirst({ title: 'Take back this approval?', text: 'The cover is taken out of Files (Cover Arts/Community-Made).', action: 'Take back', danger: true }))) return
    setActionId(sub.id)
    try {
      applyUpdate(await adminReverseCoverArt(sub.id))
      refreshSubmitterStats(sub.submitter_id)
    } catch (e) {
      showAppToast(errorMessage(e, "Couldn't reverse the approval"))
    } finally {
      setActionId(null)
    }
  }

  return (
    <QueuePage
      scrollRef={pageRef}
      title="Cover art"
      userMenuItems={(name) => [{ label: 'Their covers here', icon: Search, onSelect: () => setQuery(name) }]}
      description="Covers people made for songs. Approving files the image in the Community channel under Cover Arts/Community-Made; the song's own cover stays as it is."
      actions={<RefreshButton onClick={() => void load()} loading={loading} />}
      toolbar={<>
        <QueueFilter options={FILTERS.map((f) => ({ ...f, count: f.id === status ? left : undefined }))} value={status} onChange={setStatus} />
        <QueueSearchField value={query} onChange={setQuery} placeholder="Search song, submitter, #id"
          matches={visible.length} total={rows.length} />
      </>}
    >
      {error && <QueueError message={error} />}
      {!error && rows.length === 0 && (
        <QueueEmpty loading={loading} title={status === 'pending' ? 'Nothing to review' : 'No cover art here'}
          hint={status === 'pending' ? 'New covers show up here when people send them in.' : undefined} />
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
              showStatus={status === ''}
              muted={s.status !== 'pending'}
              songId={s.song}
              leading={<CoverArtImage sub={s} className="w-12 h-12 rounded-xl shrink-0" iconSize={14} />}
              eyebrow={<>
                <span className={`font-medium ${s.submitter_is_trusted ? 'text-accent' : 'text-text-secondary'}`}
                  title={s.submitter_is_trusted ? 'Sent in by a trusted account' : 'Sent in by a regular user'}>
                  {s.submitter_is_trusted ? 'Trusted' : 'User'}
                </span>
                <UserName id={s.submitter_id} name={s.submitter_username} fallback="Deleted account" />
                {s.status === 'pending' && <SubmitterBadge userId={s.submitter_id} />}
                <span>{relativeTime(s.created_at)}</span>
              </>}
              title={s.song_name || 'Deleted song'}
              meta={<>
                {s.song_public_id != null && <span className="flex items-center gap-0.5"><Hash size={10} />{s.song_public_id}</span>}
                <span>{s.width}×{s.height} · {formatBytes(s.size)} · {s.mime.replace('image/', '').toUpperCase()}</span>
              </>}
              summary={s.notes ? <p className="text-xs text-text-secondary line-clamp-1">&ldquo;{s.notes}&rdquo;</p> : undefined}
            >
              {/* What the song shows against what was sent in. */}
              <div className="grid grid-cols-2 gap-4 max-w-xl">
                <div className="min-w-0">
                  <CardLabel>On the song</CardLabel>
                  {s.song != null ? (
                    <SongRef id={s.song} className="block w-full rounded-xl"
                      name={<SongImage imageUrl={s.song_image_url} className="w-full aspect-square rounded-xl" iconSize={22} />} />
                  ) : <SongImage imageUrl={s.song_image_url} className="w-full aspect-square rounded-xl" iconSize={22} />}
                  {s.song == null && <p className="text-[11px] text-amber-400 mt-1.5">The song was deleted.</p>}
                </div>
                <div className="min-w-0">
                  <CardLabel>Submitted</CardLabel>
                  <CoverArtImage sub={s} className="w-full aspect-square rounded-xl" iconSize={22} />
                </div>
              </div>

              {s.status === 'approved' && s.comp_path && (
                <CardChip title={`Show in Files${s.comp_channel ? ` (${s.comp_channel})` : ''}`}
                  onClick={() => openInFiles({ folder: s.comp_path!.split('/').slice(0, -1).join('/'), channel: s.comp_channel })}>
                  <FolderOpen size={12} className="shrink-0" /><span className="truncate">{s.comp_path}</span>
                </CardChip>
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
                  approveTitle="Adds it to the Community channel in Files, under Cover Arts/Community-Made. The song's cover stays as it is."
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
    </QueuePage>
  )
}
