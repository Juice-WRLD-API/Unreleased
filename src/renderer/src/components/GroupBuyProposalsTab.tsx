import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react'
import { HandCoins } from 'lucide-react'
import {
  formatBuyDate, formatUsd, getGroupBuyProposals, groupBuysChanged, OG_LABEL, OUTCOME_LABEL, reviewGroupBuyProposal,
  type GroupBuyInput, type GroupBuyProposal, type GroupBuyProposalStatus,
} from '../lib/groupBuysApi'
import { showAppToast } from '../lib/appToast'
import { errorMessage } from '../lib/format'
import { relativeTime } from './adminShared'
import {
  CardLabel, CardThumb, NoteQuote, QueueCard, QueueEmpty, QueueError, QueueFilter, QueueList, QueuePage, RefreshButton,
  ReviewBar, ReviewedLine, useQueueOpen,
} from './adminQueue'
import { SongRef, UserName } from './queueMenus'
import { SubmitterBadge, SubmitterPanel } from './SubmitterStats'
import { refreshSubmitterStats } from '../lib/submitterStatsApi'

// Group buy proposals from anyone signed in (docs/28-group-buys.md). Trusted
// accounts (managers of the primary channel, administrators) approve or
// reject; their own changes never land here, they apply at once.

const FIELD_LABEL: Record<keyof GroupBuyInput, string> = {
  title: 'Title',
  songs: 'Songs',
  goal_usd: 'Listed goal',
  raised_usd: 'Listed raised',
  started_on: 'Started',
  ended_on: 'Ended',
  outcome: 'Outcome',
  blind: 'Blind buy',
  is_fake: 'Fake',
  og_surfaced: 'OG surfaced',
  host: 'Host',
  notes: 'Notes',
}

function show(key: keyof GroupBuyInput, value: unknown): ReactNode {
  if (value == null || value === '') return '—'
  if (key === 'goal_usd' || key === 'raised_usd') return formatUsd(Number(value))
  if (key === 'started_on' || key === 'ended_on') return formatBuyDate(String(value))
  if (key === 'outcome') return OUTCOME_LABEL[value as keyof typeof OUTCOME_LABEL] ?? String(value)
  if (key === 'og_surfaced') return OG_LABEL[value as keyof typeof OG_LABEL] ?? String(value)
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (Array.isArray(value)) {
    if (!value.length) return '—'
    return (value as number[]).map((id, i) => <Fragment key={id}>{i > 0 && ', '}<SongRef id={id} /></Fragment>)
  }
  return String(value)
}

/** The song, when the buy is for a single one. */
function onlySong(p: GroupBuyProposal): number | null {
  const songs = p.proposed_data.songs ?? p.original_snapshot?.songs
  return songs?.length === 1 ? songs[0] : null
}

function Changes({ p }: { p: GroupBuyProposal }): JSX.Element {
  const keys = Object.keys(p.proposed_data) as (keyof GroupBuyInput)[]
  if (p.change_type === 'delete') {
    return <p className="text-xs text-red-400">Removes this group buy.</p>
  }
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs">
      <span />
      <span className="text-[11px] text-text-muted">{p.change_type === 'create' ? '' : 'Now'}</span>
      <span className="text-[11px] text-text-muted">{p.change_type === 'create' ? 'New' : 'Proposed'}</span>
      {keys.map((k) => (
        <div key={k} className="contents">
          <span className="text-text-muted">{FIELD_LABEL[k] ?? k}</span>
          <span className="text-text-secondary whitespace-pre-wrap break-words">{p.change_type === 'create' ? '' : show(k, p.original_snapshot[k])}</span>
          <span className="text-text-primary whitespace-pre-wrap break-words">{show(k, p.proposed_data[k])}</span>
        </div>
      ))}
    </div>
  )
}

export default function GroupBuyProposalsTab(): JSX.Element {
  const [status, setStatus] = useState<GroupBuyProposalStatus>('pending')
  const [items, setItems] = useState<GroupBuyProposal[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notes, setNotes] = useState<Record<number, string>>({})
  const [busy, setBusy] = useState<number | null>(null)
  const [openId, setOpenId] = useQueueOpen(items, (p) => p.id)

  const load = useCallback(async (signal?: AbortSignal): Promise<void> => {
    setLoading(true)
    try {
      const page = await getGroupBuyProposals({ queue: true, status, limit: 200 }, signal)
      setItems(page.results)
      setError('')
    } catch (e) {
      if (!signal?.aborted) setError(errorMessage(e, "Couldn't load group buy proposals"))
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [status])

  useEffect(() => {
    const ctrl = new AbortController()
    void load(ctrl.signal)
    return () => ctrl.abort()
  }, [load])

  const review = async (p: GroupBuyProposal, action: 'approve' | 'reject'): Promise<void> => {
    setBusy(p.id)
    try {
      await reviewGroupBuyProposal(p.id, action, notes[p.id] ?? '')
      refreshSubmitterStats(p.editor_id)
      if (action === 'approve') groupBuysChanged()
      setItems((list) => list.filter((x) => x.id !== p.id))
      showAppToast(action === 'approve' ? 'Group buy change applied' : 'Proposal rejected', { tone: 'info' })
    } catch (e) {
      showAppToast(errorMessage(e, "Couldn't review it"), { tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <QueuePage
      title="Group buys"
      description="Adds, edits and removals of group buys people have proposed. Amounts are what fans listed."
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
        <QueueEmpty loading={loading} failed={!!error} title={status === 'pending' ? 'Nothing waiting' : 'Nothing here'} hint={status === 'pending' ? 'New group buy proposals show up here.' : undefined} />
      ) : (
        <QueueList loading={loading}>
          {items.map((p) => (
            <QueueCard
              key={p.id}
              id={p.id}
              open={openId === p.id}
              onToggle={() => setOpenId(openId === p.id ? null : p.id)}
              status={p.status}
              songId={onlySong(p)}
              showStatus={status !== 'pending'}
              muted={p.status !== 'pending'}
              leading={<CardThumb><HandCoins size={18} /></CardThumb>}
              eyebrow={<span className="capitalize">{p.change_type === 'create' ? 'New buy' : p.change_type === 'update' ? 'Edit' : 'Removal'}</span>}
              title={p.group_buy_title || p.proposed_data.title || (p.proposed_data.songs?.length ? `${p.proposed_data.songs.length} song(s)` : 'Group buy')}
              meta={<><span>by <UserName id={p.editor_id} name={p.editor_username} /></span>{p.status === 'pending' && <SubmitterBadge userId={p.editor_id} />}<span>{relativeTime(p.created_at)}</span></>}
            >
              <div>
                <CardLabel>Changes</CardLabel>
                <Changes p={p} />
              </div>
              <SubmitterPanel userId={p.editor_id} name={p.editor_username} />
              {p.editor_notes && <NoteQuote who={p.editor_username ?? 'Editor'}>{p.editor_notes}</NoteQuote>}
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
