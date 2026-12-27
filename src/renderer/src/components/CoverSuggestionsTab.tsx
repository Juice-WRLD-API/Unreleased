import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Image as ImageIcon } from 'lucide-react'
import {
  coverArtistLabel, coverFileName, coverThumbSources, getCoverSuggestions, reviewCoverSuggestion,
  type CoverSuggestion, type CoverSuggestionStatus,
} from '../lib/coverGalleryApi'
import { openCover, publishCoverChange } from '../lib/coverViewer'
import { showAppToast } from '../lib/appToast'
import { errorMessage } from '../lib/format'
import { relativeTime } from './adminShared'
import { SongRef, UserName } from './queueMenus'
import { SubmitterBadge, SubmitterPanel } from './SubmitterStats'
import { refreshSubmitterStats } from '../lib/submitterStatsApi'
import { FallbackImg } from './ProgressiveCover'
import {
  CardLabel, CardThumb, NoteQuote, QueueCard, QueueEmpty, QueueError, QueueFilter, QueueList, QueuePage, RefreshButton,
  ReviewBar, ReviewedLine, useQueueOpen,
} from './adminQueue'

// Cover gallery song fixes from accounts that aren't trusted
// (docs/38-cover-gallery.md). Trusted accounts' own fixes save at once and
// never land here.

type Fix = CoverSuggestion['proposed_data']

function songText(f: Fix): ReactNode {
  if (f.song == null) return 'No song'
  return <SongRef id={f.song} name={f.song_name ? `${f.song_name} (#${f.song})` : null} />
}

export default function CoverSuggestionsTab(): JSX.Element {
  const [status, setStatus] = useState<CoverSuggestionStatus>('pending')
  const [items, setItems] = useState<CoverSuggestion[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notes, setNotes] = useState<Record<number, string>>({})
  const [busy, setBusy] = useState<number | null>(null)
  const [openId, setOpenId] = useQueueOpen(items, (p) => p.id)

  const load = useCallback(async (signal?: AbortSignal): Promise<void> => {
    setLoading(true)
    try {
      const page = await getCoverSuggestions({ queue: true, status, limit: 200 }, signal)
      setItems(page.results)
      setError('')
    } catch (e) {
      if (!signal?.aborted) setError(errorMessage(e, "Couldn't load cover fixes"))
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [status])

  useEffect(() => {
    const ctrl = new AbortController()
    void load(ctrl.signal)
    return () => ctrl.abort()
  }, [load])

  const review = async (p: CoverSuggestion, action: 'approve' | 'reject'): Promise<void> => {
    setBusy(p.id)
    try {
      const done = await reviewCoverSuggestion(p.id, action, notes[p.id] ?? '')
      if (action === 'approve') publishCoverChange(done.cover)
      setItems((list) => list.filter((x) => x.id !== p.id))
      refreshSubmitterStats(p.user_id)
      showAppToast(action === 'approve' ? 'Cover fixed' : 'Suggestion rejected', { tone: 'info' })
    } catch (e) {
      showAppToast(errorMessage(e, "Couldn't review it"), { tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <QueuePage
      title="Cover fixes"
      description="Songs people suggested for covers in the gallery."
      actions={<RefreshButton onClick={() => { void load() }} loading={loading} />}
      toolbar={
        <QueueFilter
          options={[{ id: 'pending', label: 'Pending' }, { id: 'approved', label: 'Approved' }, { id: 'rejected', label: 'Rejected' }]}
          value={status}
          onChange={setStatus}
        />
      }
    >
      {error && <QueueError message={error} />}
      {items.length === 0 ? (
        <QueueEmpty loading={loading} failed={!!error} title={status === 'pending' ? 'Nothing waiting' : 'Nothing here'} hint={status === 'pending' ? 'Suggested cover fixes show up here.' : undefined} />
      ) : (
        <QueueList loading={loading}>
          {items.map((p) => (
            <QueueCard
              key={p.id}
              id={p.id}
              open={openId === p.id}
              onToggle={() => setOpenId(openId === p.id ? null : p.id)}
              status={p.status}
              songId={p.proposed_data.song ?? p.cover.song?.id}
              showStatus={status !== 'pending'}
              muted={p.status !== 'pending'}
              leading={(
                <CardThumb>
                  <span className="relative w-full h-full flex items-center justify-center">
                    <ImageIcon size={18} />
                    <FallbackImg sources={coverThumbSources(p.cover)} lazy className="absolute inset-0 w-full h-full object-cover" />
                  </span>
                </CardThumb>
              )}
              eyebrow={<span>{p.proposed_data.song == null ? 'Unlink' : 'Song'}</span>}
              title={`${coverFileName(p.cover)} · ${coverArtistLabel(p.cover.artist)}`}
              meta={<>
                <span>by <UserName id={p.user_id} name={p.username} /></span>
                {p.status === 'pending' && <SubmitterBadge userId={p.user_id} />}
                <span>{p.created_at ? relativeTime(p.created_at) : ''}</span>
              </>}
            >
              <SubmitterPanel userId={p.user_id} name={p.username} />
              <div>
                <CardLabel>Song</CardLabel>
                <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
                  <span className="text-[11px] text-text-muted">When sent</span>
                  <span className="text-[11px] text-text-muted">Suggested</span>
                  <span className="text-text-secondary break-words">{songText(p.original_snapshot)}</span>
                  <span className="text-text-primary break-words">{songText(p.proposed_data)}</span>
                </div>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <button onClick={() => openCover([p.cover], 0)} className="text-[var(--accent)] hover:underline">View the cover</button>
                <span className="text-text-muted truncate" title={p.cover.path}>{p.cover.path}</span>
              </div>
              {p.notes && <NoteQuote who={p.username ?? 'Them'}>{p.notes}</NoteQuote>}
              {p.status === 'pending' ? (
                <ReviewBar
                  note={notes[p.id] ?? ''}
                  onNote={(v) => setNotes((n) => ({ ...n, [p.id]: v }))}
                  busy={busy === p.id}
                  onApprove={() => { void review(p, 'approve') }}
                  onReject={() => { void review(p, 'reject') }}
                />
              ) : (
                <>
                  {p.review_notes && <NoteQuote who={p.reviewer_username ?? 'Reviewer'}>{p.review_notes}</NoteQuote>}
                  <ReviewedLine reviewer={p.reviewer_username} when={p.reviewed_at ? relativeTime(p.reviewed_at) : null} />
                </>
              )}
            </QueueCard>
          ))}
        </QueueList>
      )}
    </QueuePage>
  )
}
