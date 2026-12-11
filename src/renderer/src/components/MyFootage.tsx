import { useCallback, useEffect, useState } from 'react'
import { Check, FolderOpen, Loader2, MessageSquare } from 'lucide-react'
import { footageKindLabel, listMyFootage, withdrawFootage, type FootageSubmission } from '../lib/footageSubmissionsApi'
import { errorMessage } from '../lib/format'
import { relativeTime, StatusChip } from './adminShared'
import { formatLength, openCommunityEditMatch } from './communityEditShared'
import { FootageVideo } from './FootageSubmissionsTab'

const PAGE = 20

// Settings > Account: the footage this account sent in. A pending one can be
// withdrawn (the server deletes the video); an approved one opens in Files.
export default function MyFootage(): JSX.Element {
  const [rows, setRows] = useState<FootageSubmission[] | null>(null)
  const [count, setCount] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [confirming, setConfirming] = useState<number | null>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const [watching, setWatching] = useState<number | null>(null)

  const load = useCallback(async () => {
    try {
      const page = await listMyFootage({ limit: PAGE })
      setRows(page.results)
      setCount(page.count)
      setError(null)
    } catch (err) {
      setError(errorMessage(err, 'Could not load your footage'))
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const loadMore = async (): Promise<void> => {
    if (!rows) return
    setLoadingMore(true)
    try {
      const page = await listMyFootage({ limit: PAGE, offset: rows.length })
      const have = new Set(rows.map((r) => r.id))
      setRows([...rows, ...page.results.filter((r) => !have.has(r.id))])
      setCount(page.count)
    } catch (err) {
      setError(errorMessage(err, 'Could not load more'))
    } finally {
      setLoadingMore(false)
    }
  }

  const withdraw = async (s: FootageSubmission): Promise<void> => {
    setBusy(s.id)
    try {
      await withdrawFootage(s.id)
      setConfirming(null)
      setRows((prev) => prev?.filter((r) => r.id !== s.id) ?? prev)
      setCount((c) => Math.max(0, c - 1))
      setError(null)
    } catch (err) {
      setError(errorMessage(err, 'Could not withdraw it'))
    } finally {
      setBusy(null)
    }
  }

  if (!rows) {
    return error
      ? <p className="text-red-400 text-[11px] py-2">{error}</p>
      : <div className="flex items-center gap-2 py-3 text-text-muted text-xs"><Loader2 size={13} className="animate-spin" />Loading your footage…</div>
  }

  return (
    <div>
      {rows.length === 0 && (
        <p className="text-text-muted text-xs py-3">
          Nothing sent in yet. Use Home → Tools → Submit footage.
        </p>
      )}
      {rows.map((s) => (
        <div key={s.id} className="py-3 border-b border-[var(--border)] last:border-b-0">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-text-primary text-sm truncate flex items-center gap-2">
                <span className="truncate">{s.title}</span>
                <StatusChip status={s.status} />
              </p>
              <p className="text-text-muted text-[11px] truncate">
                {footageKindLabel(s.kind)}{s.song_name ? ` · ${s.song_name}` : ''} · {formatLength(s.duration)} · sent {relativeTime(s.created_at)}
                {s.reviewer_username && ` · ${s.status === 'reversed' ? 'taken back' : s.status} by ${s.reviewer_username}`}
              </p>
              {s.notes && (
                <p className="flex items-start gap-1 text-text-muted text-[11px] italic mt-0.5">
                  <MessageSquare size={10} className="shrink-0 mt-0.5" /><span className="line-clamp-2">{s.notes}</span>
                </p>
              )}
              {s.review_notes && (
                <p className="flex items-start gap-1 text-text-secondary text-[11px] mt-0.5">
                  <Check size={10} className="shrink-0 mt-0.5" /><span className="line-clamp-3">{s.review_notes}</span>
                </p>
              )}
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {s.video_url && (
                <button onClick={() => setWatching(watching === s.id ? null : s.id)}
                  className="text-xs text-text-muted hover:text-text-primary transition-colors">
                  {watching === s.id ? 'Hide' : 'Watch'}
                </button>
              )}
              {s.status === 'approved' && s.comp_path && (
                <button
                  onClick={() => openCommunityEditMatch({ source: 'footage_submission', score: 100, verdict: 'duplicate', target: 'file', path: s.comp_path!, channel: s.comp_channel })}
                  title={s.comp_path}
                  className="inline-flex items-center gap-1 text-xs text-accent hover:underline">
                  <FolderOpen size={11} /> Files
                </button>
              )}
              {s.status === 'pending' && (confirming === s.id ? (
                <span className="flex items-center gap-2">
                  <span className="text-[11px] text-text-muted">Withdraw?</span>
                  <button onClick={() => setConfirming(null)} className="text-xs text-text-muted hover:text-text-primary">Cancel</button>
                  <button
                    onClick={() => void withdraw(s)}
                    disabled={busy === s.id}
                    className="inline-flex items-center gap-1 rounded-lg bg-red-500/15 px-2.5 py-1 text-xs font-semibold text-red-400 hover:bg-red-500/25 disabled:opacity-60"
                  >
                    {busy === s.id && <Loader2 size={11} className="animate-spin" />} Withdraw
                  </button>
                </span>
              ) : (
                <button onClick={() => setConfirming(s.id)}
                  className="text-xs text-text-muted hover:text-red-400 transition-colors">
                  Withdraw
                </button>
              ))}
            </div>
          </div>
          {watching === s.id && <div className="mt-2"><FootageVideo submission={s} /></div>}
        </div>
      ))}
      {error && <p className="text-red-400 text-[11px] py-2">{error}</p>}
      {rows.length < count && (
        <button onClick={() => void loadMore()} disabled={loadingMore}
          className="w-full py-2 text-[11px] font-semibold text-accent hover:bg-surface-raised rounded-lg transition-colors disabled:opacity-60">
          {loadingMore ? 'Loading…' : `Show more · ${count - rows.length} left`}
        </button>
      )}
    </div>
  )
}
