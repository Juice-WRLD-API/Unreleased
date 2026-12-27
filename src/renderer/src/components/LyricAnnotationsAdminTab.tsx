import { useCallback, useEffect, useRef, useState } from 'react'
import { MessageSquareQuote } from 'lucide-react'
import { getPendingAnnotations, reviewAnnotation, type LyricAnnotation } from '../lib/annotationsApi'
import { loadSongAnnotations } from '../hooks/useSongAnnotations'
import { showAppToast } from '../lib/appToast'
import { errorMessage } from '../lib/format'
import { relativeTime } from './adminShared'
import {
  CardLabel, CardThumb, LoadMore, QueueCard, QueueEmpty, QueueError, QueueList, QueuePage, RefreshButton,
  ReviewBar, useQueueKeys, useQueueOpen,
} from './adminQueue'
import Markdown from './Markdown'
import { NoteColorPreview } from './LyricAnnotations'
import { SongRef, UserName } from './queueMenus'
import { SubmitterBadge, SubmitterPanel } from './SubmitterStats'
import { refreshSubmitterStats } from '../lib/submitterStatsApi'

// Lyric annotations waiting for review (docs/32-lyric-annotations.md). Anyone
// signed in writes them; trusted accounts' own go live without landing here.

const PAGE_SIZE = 30

export default function LyricAnnotationsAdminTab(): JSX.Element {
  const [items, setItems] = useState<LyricAnnotation[]>([])
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notes, setNotes] = useState<Record<number, string>>({})
  const [busy, setBusy] = useState<number | null>(null)
  const [openId, setOpenId] = useQueueOpen(items, (a) => a.id)
  const rootRef = useRef<HTMLDivElement>(null)
  useQueueKeys(items.map((a) => a.id), openId, setOpenId, rootRef)

  const load = useCallback(async (more = false, signal?: AbortSignal): Promise<void> => {
    setLoading(true)
    try {
      const next = more ? page + 1 : 1
      const res = await getPendingAnnotations(next, PAGE_SIZE, signal)
      setItems((list) => {
        if (!more) return res.results
        const seen = new Set(list.map((a) => a.id))
        return [...list, ...res.results.filter((a) => !seen.has(a.id))]
      })
      setCount(res.count)
      setPage(next)
      setError('')
    } catch (e) {
      if (!signal?.aborted) setError(errorMessage(e, "Couldn't load annotations"))
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [page])

  useEffect(() => {
    const ctrl = new AbortController()
    void load(false, ctrl.signal)
    return () => ctrl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- first page once on mount
  }, [])

  const review = async (a: LyricAnnotation, action: 'approve' | 'reject'): Promise<void> => {
    setBusy(a.id)
    try {
      await reviewAnnotation(a.id, action, notes[a.id] ?? '')
      void loadSongAnnotations(a.song_id, true)
      setItems((list) => list.filter((x) => x.id !== a.id))
      setCount((c) => Math.max(0, c - 1))
      refreshSubmitterStats(a.author?.id)
      showAppToast(action === 'approve' ? 'Annotation approved' : 'Annotation rejected', { tone: 'info' })
    } catch (e) {
      showAppToast(errorMessage(e, "Couldn't review it"), { tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div ref={rootRef} className="h-full">
      <QueuePage
        title="Lyric annotations"
        description="Notes people wrote on lyric lines. Approved ones show on the lines for everyone."
        actions={<RefreshButton onClick={() => { void load() }} loading={loading} />}
      >
        {error && <QueueError message={error} />}
        {items.length === 0 ? (
          <QueueEmpty loading={loading} failed={!!error} title="Nothing waiting" hint="New annotations from people who aren't trusted show up here." />
        ) : (
          <>
            <QueueList loading={loading && items.length === 0}>
              {items.map((a) => (
                <QueueCard
                  key={a.id}
                  id={a.id}
                  open={openId === a.id}
                  onToggle={() => setOpenId(openId === a.id ? null : a.id)}
                  status={a.status}
                  songId={a.song_id}
                  leading={<CardThumb><MessageSquareQuote size={18} /></CardThumb>}
                  eyebrow={<span>{a.song?.name ?? `Song ${a.song_id}`}</span>}
                  title={a.anchor_text.split('\n')[0]}
                  meta={<>
                    <span>by <UserName id={a.author?.id} name={a.author?.display_name} /></span>
                    {a.status === 'pending' && <SubmitterBadge userId={a.author?.id} />}
                    {a.span > 1 && <span>{a.span} lines</span>}
                    <span>{relativeTime(a.created_at)}</span>
                    {a.edited_at && <span>edited</span>}
                  </>}
                >
                  <SubmitterPanel userId={a.author?.id} name={a.author?.display_name} />
                  <div>
                    <CardLabel>Lines</CardLabel>
                    <p className="text-xs text-text-secondary italic whitespace-pre-line border-l-2 border-accent/50 pl-2.5">{a.anchor_text}</p>
                  </div>
                  {!!a.colors?.length && (
                    <div>
                      <CardLabel>Colored words</CardLabel>
                      <NoteColorPreview note={a} />
                    </div>
                  )}
                  {a.body && (
                    <div>
                      <CardLabel>Note</CardLabel>
                      <div className="text-sm"><Markdown>{a.body}</Markdown></div>
                    </div>
                  )}
                  <ReviewBar
                    note={notes[a.id] ?? ''}
                    onNote={(v) => setNotes((n) => ({ ...n, [a.id]: v }))}
                    notePlaceholder="Note to the author (optional, shown if rejected)"
                    busy={busy === a.id}
                    onApprove={() => { void review(a, 'approve') }}
                    onReject={() => { void review(a, 'reject') }}
                    extra={
                      <SongRef id={a.song_id} name="Song page" className="h-8 px-3 rounded-full text-xs font-semibold bg-[var(--fill)] text-text-secondary hover:bg-[var(--fill-strong)]" />
                    }
                  />
                </QueueCard>
              ))}
            </QueueList>
            <LoadMore left={count - items.length} step={PAGE_SIZE} loading={loading} onClick={() => { void load(true) }} />
          </>
        )}
      </QueuePage>
    </div>
  )
}
