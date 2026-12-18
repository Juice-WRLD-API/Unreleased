import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Clapperboard } from 'lucide-react'
import {
  getSnippetSuggestions, reviewSnippetSuggestion, SNIPPET_KIND_LABELS, snippetLabel, snippetPosterUrl,
  type SnippetSuggestion, type SnippetSuggestionStatus,
} from '../lib/snippetsApi'
import { openSnippet, publishSnippetChange } from '../lib/snippetViewer'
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

// Snippet fixes from accounts that aren't trusted (docs/47-snippets.md): a
// different song, no song, or another kind. Trusted accounts' own fixes never
// land here, they save at once.

type Fix = SnippetSuggestion['proposed_data']

function songText(f: Fix): ReactNode {
  if (f.song == null) return 'No song'
  return <SongRef id={f.song} name={f.song_name ? `${f.song_name} (#${f.song})` : null} />
}

function Changes({ p }: { p: SnippetSuggestion }): JSX.Element {
  const rows: { label: string; now: ReactNode; next: ReactNode }[] = []
  if ('song' in p.proposed_data) rows.push({ label: 'Song', now: songText(p.original_snapshot), next: songText(p.proposed_data) })
  if (p.proposed_data.kind) {
    const was = p.original_snapshot.kind
    rows.push({ label: 'Kind', now: was ? SNIPPET_KIND_LABELS[was] : '—', next: SNIPPET_KIND_LABELS[p.proposed_data.kind] })
  }
  return (
    <div className="grid grid-cols-[70px_minmax(0,1fr)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs">
      <span />
      <span className="text-[11px] text-text-muted">When sent</span>
      <span className="text-[11px] text-text-muted">Suggested</span>
      {rows.map((r) => (
        <div key={r.label} className="contents">
          <span className="text-text-muted">{r.label}</span>
          <span className="text-text-secondary break-words">{r.now}</span>
          <span className="text-text-primary break-words">{r.next}</span>
        </div>
      ))}
    </div>
  )
}

function title(p: SnippetSuggestion): string {
  const s = p.snippet
  return s.song ? `${s.song.name} · ${snippetLabel(s)}` : snippetLabel(s)
}

export default function SnippetSuggestionsTab(): JSX.Element {
  const [status, setStatus] = useState<SnippetSuggestionStatus>('pending')
  const [items, setItems] = useState<SnippetSuggestion[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notes, setNotes] = useState<Record<number, string>>({})
  const [busy, setBusy] = useState<number | null>(null)
  const [openId, setOpenId] = useQueueOpen(items, (p) => p.id)

  const load = useCallback(async (signal?: AbortSignal): Promise<void> => {
    setLoading(true)
    try {
      const page = await getSnippetSuggestions({ queue: true, status, limit: 200 }, signal)
      setItems(page.results)
      setError('')
    } catch (e) {
      if (!signal?.aborted) setError(errorMessage(e, "Couldn't load snippet fixes"))
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [status])

  useEffect(() => {
    const ctrl = new AbortController()
    void load(ctrl.signal)
    return () => ctrl.abort()
  }, [load])

  const review = async (p: SnippetSuggestion, action: 'approve' | 'reject'): Promise<void> => {
    setBusy(p.id)
    try {
      const done = await reviewSnippetSuggestion(p.id, action, notes[p.id] ?? '')
      if (action === 'approve') publishSnippetChange(done.snippet)
      setItems((list) => list.filter((x) => x.id !== p.id))
      refreshSubmitterStats(p.user_id)
      showAppToast(action === 'approve' ? 'Snippet fixed' : 'Suggestion rejected', { tone: 'info' })
    } catch (e) {
      showAppToast(errorMessage(e, "Couldn't review it"), { tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <QueuePage
      title="Snippet fixes"
      description="Songs and kinds people suggested for snippets and footage."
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
        <QueueEmpty loading={loading} title={status === 'pending' ? 'Nothing waiting' : 'Nothing here'} hint={status === 'pending' ? 'Suggested snippet fixes show up here.' : undefined} />
      ) : (
        <QueueList loading={loading}>
          {items.map((p) => (
            <QueueCard
              key={p.id}
              id={p.id}
              open={openId === p.id}
              onToggle={() => setOpenId(openId === p.id ? null : p.id)}
              status={p.status}
              songId={p.proposed_data.song ?? p.snippet.song?.id}
              showStatus={status !== 'pending'}
              muted={p.status !== 'pending'}
              leading={(
                <CardThumb>
                  <span className="relative w-full h-full flex items-center justify-center">
                    <Clapperboard size={18} />
                    <FallbackImg sources={[snippetPosterUrl(p.snippet)]} lazy className="absolute inset-0 w-full h-full object-cover" />
                  </span>
                </CardThumb>
              )}
              eyebrow={<span>{'song' in p.proposed_data ? (p.proposed_data.song == null ? 'Unlink' : 'Song') : 'Kind'}</span>}
              title={title(p)}
              meta={<>
                <span>by <UserName id={p.user_id} name={p.username} /></span>
                {p.status === 'pending' && <SubmitterBadge userId={p.user_id} />}
                <span>{p.created_at ? relativeTime(p.created_at) : ''}</span>
              </>}
            >
              <SubmitterPanel userId={p.user_id} name={p.username} />
              <div>
                <CardLabel>Changes</CardLabel>
                <Changes p={p} />
              </div>
              <div className="flex items-center gap-3 text-xs">
                <button onClick={() => openSnippet([p.snippet], 0)} className="text-[var(--accent)] hover:underline">Watch the clip</button>
                <span className="text-text-muted truncate" title={p.snippet.path}>folder “{p.snippet.folder_title}”</span>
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
