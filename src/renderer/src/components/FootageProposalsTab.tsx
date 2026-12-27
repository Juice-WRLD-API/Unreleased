import { useCallback, useEffect, useRef, useState } from 'react'
import { Clapperboard, Play, Square } from 'lucide-react'
import {
  getFootageProposals, reviewFootageProposal,
  type FootageProposalClip, type FootageProposalStatus, type WrldFootageProposal,
} from '../lib/wrldFootageApi'
import { buildStreamUrl } from '../lib/juicewrldApi'
import { showAppToast } from '../lib/appToast'
import { errorMessage } from '../lib/format'
import { relativeTime } from './adminShared'
import ThemedCheckbox from './ThemedCheckbox'
import { UserName } from './queueMenus'
import { SubmitterBadge, SubmitterPanel } from './SubmitterStats'
import { refreshSubmitterStats } from '../lib/submitterStatsApi'
import {
  CardChip, CardLabel, CardThumb, NoteQuote, QueueCard, QueueEmpty, QueueError, QueueFilter, QueueList, QueuePage,
  RefreshButton, ReviewBar, ReviewedLine, useQueueOpen,
} from './adminQueue'

// WRLD footage clips proposed by anyone signed in (backend docs/11-admin.md, "WRLD footage proposals"). Trusted
// accounts approve them, all or only the ticked ones, and approval adds them to the video's clips. A proposal on a
// video that came with a comp upload can't be approved until that upload is approved and the file is in Files.

/** Seconds as m:ss (h:mm:ss past an hour). */
function time(s: number): string {
  const whole = Math.floor(s)
  const h = Math.floor(whole / 3600)
  const m = Math.floor((whole % 3600) / 60)
  const sec = String(whole % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

const range = (c: { start: number | null; end: number | null }): string =>
  c.start === null && c.end === null ? 'whole video' : `${c.start === null ? 'start' : time(c.start)}–${c.end === null ? 'end' : time(c.end)}`

/** The video with a Play chip per clip: each plays from its start and stops at its end. */
function ClipPreview({ path, clips, picked, onPick, canPick }: {
  path: string
  clips: FootageProposalClip[]
  picked: boolean[]
  onPick: (i: number, on: boolean) => void
  canPick: boolean
}): JSX.Element {
  const video = useRef<HTMLVideoElement>(null)
  const stopAt = useRef<number | null>(null)
  const [playing, setPlaying] = useState<number | null>(null)
  const play = (i: number): void => {
    const v = video.current
    if (!v) return
    if (playing === i) { v.pause(); return }
    const c = clips[i]
    v.currentTime = c.start ?? 0
    stopAt.current = c.end
    setPlaying(i)
    void v.play().catch(() => setPlaying(null))
  }
  return (
    <div className="space-y-2.5">
      <video
        ref={video}
        src={buildStreamUrl(path)}
        muted
        playsInline
        preload="metadata"
        onTimeUpdate={(e) => { if (stopAt.current !== null && e.currentTarget.currentTime >= stopAt.current) e.currentTarget.pause() }}
        onPause={() => { stopAt.current = null; setPlaying(null) }}
        className="w-full max-h-64 rounded-xl bg-black object-contain"
      />
      <div className="space-y-1.5">
        {clips.map((c, i) => (
          <div key={i} className="flex items-center gap-2.5">
            {canPick && <ThemedCheckbox checked={picked[i]} onChange={(on) => onPick(i, on)} />}
            <CardChip onClick={() => play(i)} active={playing === i} title="Play this clip">
              {playing === i ? <Square size={11} /> : <Play size={11} />} {range(c)}
            </CardChip>
            <span className={`text-xs truncate ${canPick && !picked[i] ? 'text-text-muted line-through' : 'text-text-secondary'}`}>{c.label || `Clip ${i + 1}`}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function FootageProposalsTab({ onCountsChanged }: { onCountsChanged?: () => void }): JSX.Element {
  const [status, setStatus] = useState<FootageProposalStatus>('pending')
  const [items, setItems] = useState<WrldFootageProposal[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notes, setNotes] = useState<Record<number, string>>({})
  /** Per proposal, which clips go in on approve (all by default). */
  const [picked, setPicked] = useState<Record<number, boolean[]>>({})
  const [busy, setBusy] = useState<number | null>(null)
  const [openId, setOpenId] = useQueueOpen(items, (p) => p.id)

  const load = useCallback(async (signal?: AbortSignal): Promise<void> => {
    setLoading(true)
    try {
      const page = await getFootageProposals({ queue: true, status, limit: 200 }, signal)
      setItems(page.results)
      setError('')
    } catch (e) {
      if (!signal?.aborted) setError(errorMessage(e, "Couldn't load footage proposals"))
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [status])

  useEffect(() => {
    const ctrl = new AbortController()
    void load(ctrl.signal)
    return () => ctrl.abort()
  }, [load])

  const pickedOf = (p: WrldFootageProposal): boolean[] => picked[p.id] ?? p.clips.map(() => true)

  const review = async (p: WrldFootageProposal, action: 'approve' | 'reject'): Promise<void> => {
    const keep = pickedOf(p)
    const clips = p.clips.filter((_, i) => keep[i])
    if (action === 'approve' && !clips.length) { showAppToast('Tick at least one clip, or reject it', { tone: 'error' }); return }
    setBusy(p.id)
    try {
      await reviewFootageProposal(p.id, action, { notes: notes[p.id] ?? '', clips: action === 'approve' && clips.length < p.clips.length ? clips : undefined })
      refreshSubmitterStats(p.user_id)
      setItems((list) => list.filter((x) => x.id !== p.id))
      onCountsChanged?.()
      showAppToast(action === 'approve' ? `${clips.length} clip${clips.length === 1 ? '' : 's'} added to WRLD footage` : 'Proposal rejected', { tone: 'info' })
    } catch (e) {
      showAppToast(errorMessage(e, "Couldn't review it"), { tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <QueuePage
      title="Footage clips"
      description="Parts of videos people suggested for WRLD to show while a song has no video of its own."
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
        <QueueEmpty loading={loading} failed={!!error} title={status === 'pending' ? 'Nothing waiting' : 'Nothing here'} hint={status === 'pending' ? 'Suggested footage clips show up here.' : undefined} />
      ) : (
        <QueueList loading={loading}>
          {items.map((p) => {
            const waiting = !p.file_ready
            return (
              <QueueCard
                key={p.id}
                id={p.id}
                open={openId === p.id}
                onToggle={() => setOpenId(openId === p.id ? null : p.id)}
                status={p.status}
                showStatus={status !== 'pending'}
                muted={p.status !== 'pending'}
                leading={<CardThumb><Clapperboard size={18} /></CardThumb>}
                eyebrow={<span>{p.clips.length} clip{p.clips.length === 1 ? '' : 's'}{p.comp_proposal ? ' · new upload' : ''}</span>}
                title={p.path}
                mono
                meta={<><span>by <UserName id={p.user_id} name={p.username} /></span>{p.status === 'pending' && <SubmitterBadge userId={p.user_id} />}<span>{relativeTime(p.created_at ?? '')}</span></>}
              >
                {waiting ? (
                  <div>
                    <CardLabel>Clips</CardLabel>
                    <ul className="space-y-1 text-xs text-text-secondary">
                      {p.clips.map((c, i) => <li key={i}>{range(c)}{c.label ? ` · ${c.label}` : ''}</li>)}
                    </ul>
                  </div>
                ) : (
                  <div>
                    <CardLabel>Clips</CardLabel>
                    <ClipPreview
                      path={p.path}
                      clips={p.clips}
                      picked={pickedOf(p)}
                      canPick={p.status === 'pending' && p.clips.length > 1}
                      onPick={(i, on) => setPicked((all) => ({ ...all, [p.id]: pickedOf(p).map((v, j) => (j === i ? on : v)) }))}
                    />
                  </div>
                )}
                {p.existing_clips.length > 0 && (
                  <p className="text-[11px] text-text-muted">Already showing from this video: {p.existing_clips.map(range).join(', ')}</p>
                )}
                <SubmitterPanel userId={p.user_id} name={p.username} />
                {p.notes && <NoteQuote who={p.username ?? 'Proposer'}>{p.notes}</NoteQuote>}
                {p.status === 'pending' ? (
                  <ReviewBar
                    note={notes[p.id] ?? ''}
                    onNote={(v) => setNotes((n) => ({ ...n, [p.id]: v }))}
                    busy={busy === p.id}
                    blocked={waiting
                      ? (p.comp_proposal?.status === 'pending'
                        ? `The video isn't in Files yet: approve its upload (comp proposal #${p.comp_proposal.id}) first.`
                        : "The video isn't in Files.")
                      : null}
                    onApprove={waiting ? undefined : () => { void review(p, 'approve') }}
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
