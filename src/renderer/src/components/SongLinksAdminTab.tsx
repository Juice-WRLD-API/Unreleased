import { useCallback, useEffect, useRef, useState } from 'react'
import { AudioLines, ExternalLink, Youtube } from 'lucide-react'
import { getSongLinkQueue, reviewSongLink, PLATFORM_LABELS, compactCount, type SongLink } from '../lib/songExtrasApi'
import { useStore } from '../store/useStore'
import { showAppToast } from '../lib/appToast'
import { errorMessage } from '../lib/format'
import { relativeTime } from './adminShared'
import {
  CardLabel, CardThumb, LoadMore, QueueCard, QueueEmpty, QueueError, QueueList, QueuePage, RefreshButton,
  ReviewBar, useQueueKeys, useQueueOpen,
} from './adminQueue'
import { SubmitterBadge, SubmitterPanel } from './SubmitterStats'
import { refreshSubmitterStats } from '../lib/submitterStatsApi'

// YouTube and SoundCloud links people added to songs, waiting for review
// (docs/33-song-page-extras.md). Trusted accounts' own links go live at once.

const PAGE_SIZE = 50

export default function SongLinksAdminTab(): JSX.Element {
  const [items, setItems] = useState<SongLink[]>([])
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notes, setNotes] = useState<Record<number, string>>({})
  const [busy, setBusy] = useState<number | null>(null)
  const [openId, setOpenId] = useQueueOpen(items, (l) => l.id)
  const rootRef = useRef<HTMLDivElement>(null)
  useQueueKeys(items.map((l) => l.id), openId, setOpenId, rootRef)

  const load = useCallback(async (more = false, signal?: AbortSignal): Promise<void> => {
    setLoading(true)
    try {
      const next = more ? page + 1 : 1
      const res = await getSongLinkQueue('pending', next, signal)
      setItems((list) => {
        if (!more) return res.results
        const seen = new Set(list.map((l) => l.id))
        return [...list, ...res.results.filter((l) => !seen.has(l.id))]
      })
      setCount(res.count)
      setPage(next)
      setError('')
    } catch (e) {
      if (!signal?.aborted) setError(errorMessage(e, "Couldn't load links"))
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

  const review = async (link: SongLink, action: 'approve' | 'reject'): Promise<void> => {
    setBusy(link.id)
    try {
      await reviewSongLink(link.id, action, notes[link.id] ?? '')
      setItems((list) => list.filter((x) => x.id !== link.id))
      setCount((c) => Math.max(0, c - 1))
      refreshSubmitterStats(link.submitted_by?.id)
      showAppToast(action === 'approve' ? 'Link approved' : 'Link rejected', { tone: 'info' })
    } catch (e) {
      showAppToast(errorMessage(e, "Couldn't review it"), { tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div ref={rootRef} className="h-full">
      <QueuePage
        title="Song links"
        description="YouTube and SoundCloud uploads people linked to songs. Approved ones show on the song page with their view counts."
        actions={<RefreshButton onClick={() => { void load() }} loading={loading} />}
      >
        {error && <QueueError message={error} />}
        {items.length === 0 ? (
          <QueueEmpty loading={loading} title="Nothing waiting" hint="New links from people who aren't trusted show up here." />
        ) : (
          <>
            <QueueList loading={loading && items.length === 0}>
              {items.map((l) => (
                <QueueCard
                  key={l.id}
                  id={l.id}
                  open={openId === l.id}
                  onToggle={() => setOpenId(openId === l.id ? null : l.id)}
                  status={l.status}
                  leading={<CardThumb>{l.platform === 'youtube' ? <Youtube size={18} className="text-red-500" /> : <AudioLines size={18} className="text-orange-500" />}</CardThumb>}
                  eyebrow={<span>{l.song?.name ?? `Song ${l.song_id}`}{l.song?.era ? ` · ${l.song.era}` : ''}</span>}
                  title={l.title || l.url}
                  meta={<>
                    <span>{PLATFORM_LABELS[l.platform]}</span>
                    <span>by {l.submitted_by?.username ?? 'someone'}</span>
                    {l.status === 'pending' && <SubmitterBadge userId={l.submitted_by?.id} />}
                    <span>{relativeTime(l.created_at)}</span>
                  </>}
                >
                  <SubmitterPanel userId={l.submitted_by?.id} name={l.submitted_by?.username} />
                  <div>
                    <CardLabel>Link</CardLabel>
                    <a href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-xs text-accent hover:underline break-all">
                      {l.url} <ExternalLink size={12} className="shrink-0" />
                    </a>
                    {l.stats?.views != null && (
                      <p className="mt-1 text-[11px] text-text-muted">{compactCount(l.stats.views)} views</p>
                    )}
                  </div>
                  <ReviewBar
                    note={notes[l.id] ?? ''}
                    onNote={(v) => setNotes((n) => ({ ...n, [l.id]: v }))}
                    notePlaceholder="Note to the person who added it (optional, shown if rejected)"
                    busy={busy === l.id}
                    onApprove={() => { void review(l, 'approve') }}
                    onReject={() => { void review(l, 'reject') }}
                    extra={
                      <button onClick={() => useStore.getState().setInfoSongId(l.song_id)} className="h-8 px-3 rounded-full text-xs font-semibold bg-[var(--fill)] text-text-secondary hover:bg-[var(--fill-strong)]">
                        Song info
                      </button>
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
