import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  getPersonSuggestions, isMergeResult, reviewPersonSuggestion, ROLE_LABELS,
  type PersonSuggestion, type PersonSuggestionStatus,
} from '../lib/discoveryApi'
import { openPerson } from '../lib/peopleNav'
import { showAppToast } from '../lib/appToast'
import { errorMessage } from '../lib/format'
import { relativeTime } from './adminShared'
import { PersonAvatar } from './discoveryShared'
import { SongRef, UserName } from './queueMenus'
import { SubmitterBadge, SubmitterPanel } from './SubmitterStats'
import { refreshSubmitterStats } from '../lib/submitterStatsApi'
import {
  CardLabel, CardThumb, NoteQuote, QueueCard, QueueEmpty, QueueError, QueueFilter, QueueList, QueuePage, RefreshButton,
  ReviewBar, ReviewedLine, useQueueOpen,
} from './adminQueue'

// People fixes from accounts that aren't trusted (docs/36-discovery.md):
// bios, names, aliases, pictures, merges and credits. Trusted accounts' own
// fixes save at once and never land here.

type Data = PersonSuggestion['proposed_data']

function changedKeys(d: Data): string[] {
  const out: string[] = []
  if (d.name != null) out.push('Name')
  if (d.bio != null) out.push('Bio')
  if (d.aliases != null) out.push('Aliases')
  if (d.image_path != null) out.push('Picture')
  if (d.merge_into) out.push('Merge')
  if (d.add_credits?.length || d.remove_credits?.length) out.push('Credits')
  return out
}

function Compare({ label, before, after }: { label: string; before: ReactNode; after: ReactNode }): JSX.Element {
  return (
    <div>
      <CardLabel>{label}</CardLabel>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
        <span className="text-[11px] text-text-muted">When sent</span>
        <span className="text-[11px] text-text-muted">Suggested</span>
        <span className="text-text-secondary break-words whitespace-pre-wrap">{before || <span className="text-text-muted">Empty</span>}</span>
        <span className="text-text-primary break-words whitespace-pre-wrap">{after || <span className="text-text-muted">Empty</span>}</span>
      </div>
    </div>
  )
}

function Credits({ label, list }: { label: string; list: NonNullable<Data['add_credits']> }): JSX.Element {
  return (
    <div>
      <CardLabel>{label}</CardLabel>
      <ul className="text-xs space-y-0.5">
        {list.map((c) => (
          <li key={`${c.song}-${c.role}`} className="text-text-primary">
            <SongRef id={c.song} name={c.song_name} /> <span className="text-text-muted">· {ROLE_LABELS[c.role] ?? c.role}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function PersonSuggestionsTab(): JSX.Element {
  const [status, setStatus] = useState<PersonSuggestionStatus>('pending')
  const [items, setItems] = useState<PersonSuggestion[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notes, setNotes] = useState<Record<number, string>>({})
  const [busy, setBusy] = useState<number | null>(null)
  const [openId, setOpenId] = useQueueOpen(items, (p) => p.id)

  const load = useCallback(async (signal?: AbortSignal): Promise<void> => {
    setLoading(true)
    try {
      const page = await getPersonSuggestions({ queue: true, status, limit: 200 }, signal)
      setItems(page.results)
      setError('')
    } catch (e) {
      if (!signal?.aborted) setError(errorMessage(e, "Couldn't load people fixes"))
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [status])

  useEffect(() => {
    const ctrl = new AbortController()
    void load(ctrl.signal)
    return () => ctrl.abort()
  }, [load])

  const review = async (p: PersonSuggestion, action: 'approve' | 'reject'): Promise<void> => {
    setBusy(p.id)
    try {
      const done = await reviewPersonSuggestion(p.id, action, notes[p.id] ?? '')
      setItems((list) => list.filter((x) => x.id !== p.id))
      refreshSubmitterStats(p.user_id)
      showAppToast(action === 'reject' ? 'Suggestion rejected' : isMergeResult(done) ? 'People merged' : 'Person updated')
    } catch (e) {
      showAppToast(errorMessage(e, "Couldn't review it"), { tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <QueuePage
      title="People fixes"
      description="Changes people suggested for the people index: names, bios, pictures, merges and credits."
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
        <QueueEmpty loading={loading} failed={!!error} title={status === 'pending' ? 'Nothing waiting' : 'Nothing here'} hint={status === 'pending' ? 'Suggested fixes to people show up here.' : undefined} />
      ) : (
        <QueueList loading={loading}>
          {items.map((p) => {
            const d = p.proposed_data
            const was = p.original_snapshot
            return (
              <QueueCard
                key={p.id}
                id={p.id}
                open={openId === p.id}
                onToggle={() => setOpenId(openId === p.id ? null : p.id)}
                status={p.status}
                showStatus={status !== 'pending'}
                muted={p.status !== 'pending'}
                leading={<CardThumb><PersonAvatar name={p.person.name} image={was.image_path} size={44} /></CardThumb>}
                eyebrow={<span>{changedKeys(d).join(', ') || 'Change'}</span>}
                title={p.person.name}
                meta={<>
                  <span>by <UserName id={p.user_id} name={p.username} /></span>
                  {p.status === 'pending' && <SubmitterBadge userId={p.user_id} />}
                  <span>{p.created_at ? relativeTime(p.created_at) : ''}</span>
                </>}
              >
                <SubmitterPanel userId={p.user_id} name={p.username} />
                {d.name != null && <Compare label="Name" before={was.name} after={d.name} />}
                {d.bio != null && <Compare label="Bio" before={was.bio} after={d.bio} />}
                {d.aliases != null && <Compare label="Aliases" before={(was.aliases ?? []).join('\n')} after={d.aliases.join('\n')} />}
                {d.image_path != null && <Compare label="Picture" before={was.image_path} after={d.image_path} />}
                {d.merge_into && (
                  <div>
                    <CardLabel>Merge</CardLabel>
                    <p className="text-xs text-text-primary">
                      Fold {p.person.name} into {d.merge_into_name ?? d.merge_into}. Every credit and alias moves over, and this person is removed.
                    </p>
                  </div>
                )}
                {!!d.add_credits?.length && <Credits label="Add credits" list={d.add_credits} />}
                {!!d.remove_credits?.length && <Credits label="Remove credits" list={d.remove_credits} />}
                <div className="text-xs">
                  <button onClick={() => openPerson(p.person.slug)} className="text-[var(--accent)] hover:underline">Open {p.person.name}</button>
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
            )
          })}
        </QueueList>
      )}
    </QueuePage>
  )
}
