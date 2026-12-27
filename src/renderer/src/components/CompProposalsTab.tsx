import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import {
  Loader2, CheckCircle, XCircle, Download, Hash, AlertCircle, ImageOff, Globe, FileCheck, ArrowRight, Sparkles,
} from 'lucide-react'
import * as userApi from '../lib/userApi'
import { relativeTime, shortDate, buildHaystack, matchesHaystack, CopyButton } from './adminShared'
import { buildStreamUrl } from '../lib/juicewrldApi'
import { useStore } from '../store/useStore'
import { getMediaType } from '../lib/fileTypes'
import { formatBytes, formatDuration } from '../lib/format'
import { useAuthedBlobUrl, useCompProposalsQueue } from '../hooks/useCompProposalsQueue'
import { FOLDER_LEVEL_TYPES, DESTINATION_TYPES, compApproveBlockedReason, compTagChangeRows } from '../lib/compProposalShared'
import ProposalPropagationModal from './ProposalPropagationModal'
import {
  BulkButton, CardChip, CardLabel, CardThumb, NoteQuote, QueueCard, QueueEmpty, QueueError, QueueFilter, QueueList, QueuePage,
  QueueSearchField, RefreshButton, ReverseButton, ReviewBar, ReviewedLine, useQueueKeys, useQueueOpen,
} from './adminQueue'
import { UserName } from './queueMenus'
import { SubmitterBadge, SubmitterPanel } from './SubmitterStats'
import { askFirst } from '../lib/askFirst'

/** One preview slot - a live comp/ path (plain <img>/<audio>/<video> against
 *  the public download URL, same as FilePickerModal's thumbnails) or an
 *  authed blob (the staged file, not yet part of comp/). Anything that isn't
 *  audio, video, or an image (a tracklist .txt, a folder) renders nothing -
 *  the JSON snapshot below already covers non-media proposals. */
function MediaPreview({ label, name, src, loading, error, bytes }: {
  label: string
  name: string
  src: string | null
  loading?: boolean
  error?: boolean
  bytes?: number | null
}): JSX.Element | null {
  const mediaType = getMediaType(name)
  const [meta, setMeta] = useState<string | null>(null)
  const [broken, setBroken] = useState(false)
  useEffect(() => { setMeta(null); setBroken(false) }, [src])

  if (mediaType !== 'image' && mediaType !== 'audio' && mediaType !== 'video') return null

  const failed = error || broken || (!loading && !src)
  const sizeLabel = bytes != null ? formatBytes(bytes) : null

  return (
    <div className="min-w-0">
      <CardLabel>{label}</CardLabel>
      {loading ? (
        <div className="h-20 rounded-xl bg-[var(--fill)] flex items-center justify-center">
          <Loader2 size={16} className="animate-spin text-text-muted" />
        </div>
      ) : failed ? (
        <div className="h-20 rounded-xl bg-[var(--fill)] flex flex-col items-center justify-center gap-1 text-text-muted">
          <ImageOff size={16} className="opacity-50" />
          <span className="text-[10px]">Preview unavailable</span>
        </div>
      ) : mediaType === 'image' ? (
        <img
          src={src ?? undefined}
          alt=""
          onLoad={(e) => setMeta(`${e.currentTarget.naturalWidth}×${e.currentTarget.naturalHeight}`)}
          onError={() => setBroken(true)}
          className="max-h-56 max-w-full rounded-xl object-contain bg-[var(--fill)]"
        />
      ) : mediaType === 'video' ? (
        <video
          controls
          src={src ?? undefined}
          preload="metadata"
          onLoadedMetadata={(e) => setMeta(formatDuration(e.currentTarget.duration))}
          onError={() => setBroken(true)}
          className="max-h-56 max-w-full rounded-xl bg-[var(--fill)]"
        />
      ) : (
        <audio
          controls
          src={src ?? undefined}
          preload="metadata"
          onLoadedMetadata={(e) => setMeta(formatDuration(e.currentTarget.duration))}
          onError={() => setBroken(true)}
          className="w-full h-9"
        />
      )}
      {(meta || sizeLabel) && !failed && !loading && (
        <p className="text-[10px] text-text-muted mt-1">{[meta, sizeLabel].filter(Boolean).join(' · ')}</p>
      )}
    </div>
  )
}

const FILTERS: { id: userApi.ProposalStatus | ''; label: string }[] = [
  { id: 'pending', label: 'Pending' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'reversed', label: 'Reversed' },
  { id: '', label: 'All' },
]

export default function CompProposalsTab({ onChanged }: { embedded?: boolean; onChanged?: () => void }): JSX.Element {
  const activeChannel = useStore((s) => s.activeChannel)
  const account = useStore((s) => s.account)
  const {
    status, setStatus, proposals, selected, setSelected, loading, actionId,
    reviewNotes, setReviewNotes, error, setError, loadError,
    doReview, doReverse, downloadStaging, bulkApproving, doReviewAll, reload,
  } = useCompProposalsQueue(activeChannel, onChanged, true)
  const [query, setQuery] = useState('')
  const [propagationId, setPropagationId] = useState<number | null>(null)
  const pageRef = useRef<HTMLDivElement>(null)

  // Searchable: both sides of a move, who filed it, the staged file's name,
  // the change type as it's labelled on screen ("New file", not "create"), and
  // the raw id so a proposal referenced by number elsewhere can be pulled up.
  // Flattened once per fetch and matched against a deferred query, so typing
  // never waits on the list - same treatment as the song-edit queue.
  const haystacks = useMemo(() => {
    const m = new Map<number, string>()
    for (const p of proposals) {
      m.set(p.id, buildHaystack(
        p.file_path, p.destination_path, p.contributor_username,
        p.staging_filename, userApi.compChangeTypeLabel(p.change_type), p.id,
      ))
    }
    return m
  }, [proposals])

  const deferredQuery = useDeferredValue(query)

  const visible = useMemo(() => (
    deferredQuery.trim()
      ? proposals.filter(p => matchesHaystack(deferredQuery, haystacks.get(p.id)))
      : proposals
  ), [proposals, haystacks, deferredQuery])

  // The open card is the queue hook's `selected` (the staged-file preview and
  // the review note follow it). Opening another card resets the note, so the
  // text typed for one proposal never rides along into the next Approve.
  const [openId, setOpen] = useQueueOpen(visible, p => p.id)
  useQueueKeys(useMemo(() => visible.map(p => p.id), [visible]), openId, setOpen, pageRef)
  useEffect(() => {
    const next = visible.find(p => p.id === openId) ?? null
    if (next?.id !== selected?.id) { setReviewNotes(''); setError(null) }
    setSelected(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follows the open card only
  }, [openId, visible])

  // The proposed file only exists in staging while the proposal is pending
  // (approval moves it into comp/, rejection discards it).
  const stagingUrl = selected && selected.staging_filename && selected.status === 'pending'
    ? userApi.adminCompProposalStagingUrl(selected.id, activeChannel)
    : null
  const staged = useAuthedBlobUrl(stagingUrl)

  const pendingCount = proposals.filter(x => x.status === 'pending').length

  return (
    <QueuePage
      scrollRef={pageRef}
      wide
      title="Comp files"
      description="Uploads, replacements, moves and tag edits contributors proposed for this channel's files."
      actions={<RefreshButton onClick={reload} loading={loading} />}
      toolbar={<>
        <QueueFilter options={FILTERS.map(f => ({ ...f, count: f.id === status ? (status === 'pending' ? pendingCount : proposals.length) : undefined }))}
          value={status} onChange={setStatus} />
        <QueueSearchField value={query} onChange={setQuery} placeholder="Search path, contributor, #id"
          matches={visible.length} total={proposals.length} />
      </>}
    >
      {loadError && <QueueError message={loadError} />}
      {!loadError && proposals.length === 0 && (
        <QueueEmpty loading={loading} title={status === 'pending' ? 'Nothing to review' : 'No comp proposals here'}
          hint={status === 'pending' ? 'File changes from contributors show up here.' : undefined} />
      )}
      {proposals.length > 0 && visible.length === 0 && <QueueEmpty title="No matches" hint="Nothing loaded matches that search." />}

      <QueueList loading={loading && proposals.length > 0}>
        {visible.map(item => {
          const open = openId === item.id
          const p = item
          const approveBlockedReason = open ? compApproveBlockedReason(p, account) : null
          // Denial stays available for proposals this reviewer can't approve.
          const pendingFromContributor = open ? proposals.filter(x => x.contributor_id === p.contributor_id && x.status === 'pending') : []
          const approvableFromContributor = pendingFromContributor.filter(x => !compApproveBlockedReason(x, account))
          const reviewAllForContributor = async (action: 'approve' | 'reject'): Promise<void> => {
            const ids = (action === 'approve' ? approvableFromContributor : pendingFromContributor).map(x => x.id)
            if (ids.length === 0) return
            if (!(await askFirst({ title: `${action === 'approve' ? 'Approve' : 'Deny'} ${ids.length === 1 ? 'the pending comp proposal' : `all ${ids.length} pending comp proposals`} from ${p.contributor_username}?`, action: action === 'approve' ? 'Approve' : 'Deny' }))) return
            void doReviewAll(ids, action)
          }
          return (
            <QueueCard
              key={item.id}
              id={item.id}
              open={open}
              onToggle={() => setOpen(open ? null : item.id)}
              status={item.status}
              showStatus={status === ''}
              muted={item.status !== 'pending'}
              leading={<CardThumb><FileCheck size={18} /></CardThumb>}
              eyebrow={<>
                <span className="font-medium text-text-secondary">{userApi.compChangeTypeLabel(item.change_type)}</span>
                {item.is_new_leak && <span className="flex items-center gap-0.5 text-accent font-semibold"><Sparkles size={10} />New leak</span>}
                <UserName id={item.contributor_id} name={item.contributor_username} />
                {item.status === 'pending' && <SubmitterBadge userId={item.contributor_id} />}
                <span>{relativeTime(item.created_at)}</span>
              </>}
              title={item.file_path}
              mono
              meta={DESTINATION_TYPES.has(item.change_type) && item.destination_path
                ? <span className="flex items-start gap-1 font-mono break-all"><ArrowRight size={10} className="shrink-0 mt-0.5" />{item.destination_path}</span>
                : undefined}
              summary={item.contributor_notes ? <p className="text-xs text-text-secondary line-clamp-1">&ldquo;{item.contributor_notes}&rdquo;</p> : undefined}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] text-text-muted">Path <CopyButton text={p.file_path} label="path" /></span>
                {DESTINATION_TYPES.has(p.change_type) && p.destination_path && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-text-muted">Destination <CopyButton text={p.destination_path} label="destination path" /></span>
                )}
                <span className="text-[11px] text-text-muted">{shortDate(p.created_at)}</span>
                {p.applied_commit_id && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-text-muted font-mono">
                    <Hash size={10} />{p.applied_commit_id}<CopyButton text={p.applied_commit_id} label="commit id" />
                  </span>
                )}
                <span className="flex-1" />
                {p.staging_filename && p.status === 'pending' && (
                  <CardChip onClick={() => downloadStaging(p)}><Download size={12} /> Staged file</CardChip>
                )}
                {p.status === 'approved' && (
                  <CardChip onClick={() => setPropagationId(p.id)}><Globe size={12} /> Propagation</CardChip>
                )}
              </div>

              {/* "Current" is the file already in comp/ - meaningful context for
                  a replace, move, or delete (what's about to change or vanish),
                  and for a plain upload it's simply not there yet, so the public
                  fetch 404s and the slot quietly shows "unavailable". */}
              {!FOLDER_LEVEL_TYPES.has(p.change_type) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <MediaPreview label="Current file" name={p.file_path} src={buildStreamUrl(p.file_path, activeChannel)} />
                  {p.staging_filename && (
                    <MediaPreview
                      label={p.change_type === 'retag' ? 'Proposed cover' : 'Proposed file'}
                      name={p.staging_filename}
                      src={staged.src}
                      loading={p.status === 'pending' && staged.loading}
                      error={p.status !== 'pending' || staged.error}
                      bytes={staged.bytes}
                    />
                  )}
                </div>
              )}

              {p.change_type === 'retag' && (
                <div>
                  <CardLabel>Tag changes</CardLabel>
                  <div className="rounded-xl bg-[var(--fill)] px-3.5 py-1">
                    <table className="w-full text-xs">
                      <tbody>
                        {compTagChangeRows(p).map(r => (
                          <tr key={r.key} className="border-b border-[var(--border)] last:border-0">
                            <td className="py-1.5 pr-3 text-text-muted whitespace-nowrap align-top">{r.label}</td>
                            <td className="py-1.5 pr-3 text-text-muted break-words align-top">{r.from || '—'}</td>
                            <td className="py-1.5 text-text-primary break-words align-top">→ {r.to || <span className="text-red-400">removed</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <SubmitterPanel userId={p.contributor_id} name={p.contributor_username} />

              {p.contributor_notes && <NoteQuote who={`${p.contributor_username} wrote`}>{p.contributor_notes}</NoteQuote>}

              {(p.change_type === 'move_folder' || p.change_type === 'delete_folder') && Array.isArray(p.original_snapshot?.files) && (
                <div>
                  <CardLabel>
                    Affected files ({(p.original_snapshot.files as string[]).length})
                    <CopyButton text={(p.original_snapshot.files as string[]).join('\n')} label="affected files" />
                  </CardLabel>
                  <ul className="text-xs font-mono text-text-muted bg-[var(--fill)] rounded-xl p-3 max-h-56 overflow-y-auto space-y-0.5">
                    {(p.original_snapshot.files as string[]).map((f) => <li key={f} className="truncate">{f}</li>)}
                  </ul>
                </div>
              )}

              {Object.keys(p.original_snapshot || {}).length > 0 && (
                <details className="group rounded-xl bg-[var(--fill)]">
                  <summary className="flex items-center gap-1.5 px-3.5 py-2 cursor-pointer text-[11px] font-semibold text-text-secondary">
                    Original snapshot <CopyButton text={JSON.stringify(p.original_snapshot, null, 2)} label="original snapshot" />
                  </summary>
                  <pre className="px-3.5 pb-3 text-xs font-mono text-text-muted overflow-x-auto">{JSON.stringify(p.original_snapshot, null, 2)}</pre>
                </details>
              )}

              {p.review_notes && <NoteQuote who="Review note">{p.review_notes}</NoteQuote>}

              {open && error && <p className="text-xs text-red-400 flex items-center gap-1.5"><AlertCircle size={12} />{error}</p>}

              {p.status === 'pending' ? (
                <ReviewBar
                  multiline
                  note={reviewNotes}
                  onNote={setReviewNotes}
                  busy={actionId !== null || bulkApproving}
                  blocked={approveBlockedReason}
                  onReject={() => doReview(p.id, 'reject')}
                  onApprove={approveBlockedReason ? undefined : () => doReview(p.id, 'approve')}
                  extra={<>
                    {approvableFromContributor.length > 1 && (
                      <BulkButton tone="approve" onClick={() => reviewAllForContributor('approve')}>
                        <CheckCircle size={12} /> Accept all ({approvableFromContributor.length})
                      </BulkButton>
                    )}
                    {pendingFromContributor.length > 1 && (
                      <BulkButton tone="reject" onClick={() => reviewAllForContributor('reject')}>
                        <XCircle size={12} /> Deny all ({pendingFromContributor.length})
                      </BulkButton>
                    )}
                  </>}
                />
              ) : (
                <div className="flex items-center gap-3">
                  <div className="flex-1"><ReviewedLine reviewer={p.reviewer_username} /></div>
                  {p.status === 'approved' && <ReverseButton onClick={() => doReverse(p.id)} busy={actionId === p.id} />}
                </div>
              )}
            </QueueCard>
          )
        })}
      </QueueList>

      {propagationId != null && (
        <ProposalPropagationModal proposalId={propagationId} onClose={() => setPropagationId(null)} />
      )}
    </QueuePage>
  )
}
