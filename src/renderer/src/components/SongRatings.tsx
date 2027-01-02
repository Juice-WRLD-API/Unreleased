import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import { Loader2, LogIn, MessageSquare, Pencil, Star, ThumbsUp, Trash2 } from 'lucide-react'
import { useStore, IS_FLOAT_WINDOW } from '../store/useStore'
import {
  REVIEW_MAX_CHARS, RATING_REPLY_MAX_CHARS, deleteReviewReply, deleteSongReview, formatStars, getReviewReplies,
  getSongReview, getSongReviews, putReviewReply, setReviewHelpful,
  type RatingHistogram, type RatingReply, type RatingSort, type SongReview,
} from '../lib/ratingsApi'
import { noteRatingSummary, rateSong, unrateSong, useLiveRating } from '../lib/songRatings'
import { commentAge } from '../lib/songCommentsApi'
import { clearReviewFocus, reviewFocusFor, subscribeReviewFocus } from '../lib/reviewFocus'
import { showAppToast } from '../lib/appToast'
import { PersonAvatar } from './PlaylistCollaborators'
import { GlassSegmented } from './GlassSegmented'
import { LoadMoreSentinel } from './LoadMoreSentinel'
import { StarPicker } from './StarRating'
import { askFirst } from '../lib/askFirst'

// A song's ratings on the track page and in Song info: the average and
// histogram, your stars (set at once, rolled back on failure), your review,
// and the most helpful reviews with "All reviews" for the rest. Helpful votes
// are optimistic; deleting waits for the server. docs/31-ratings-and-reviews.md.

const PREVIEW = 3
const PAGE_SIZE = 20
const SORTS: { value: RatingSort; label: string }[] = [
  { value: 'helpful', label: 'Most helpful' },
  { value: 'new', label: 'Newest' },
]

function TextBox({ initial, placeholder, max, saveLabel, onSave, onCancel }: {
  initial: string
  placeholder: string
  max: number
  saveLabel: string
  onSave: (text: string) => Promise<boolean>
  onCancel: () => void
}): JSX.Element {
  const [text, setText] = useState(initial)
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  const over = text.length > max

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`
  }, [text])

  const submit = async (e?: FormEvent): Promise<void> => {
    e?.preventDefault()
    if (over || busy) return
    setBusy(true)
    const ok = await onSave(text.trim())
    setBusy(false)
    if (ok) onCancel()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void submit() }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel() }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5">
      <textarea
        ref={ref}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        rows={2}
        maxLength={max + 200}
        placeholder={placeholder}
        className="w-full resize-none rounded-xl bg-[var(--fill)] focus:bg-[var(--fill-strong)] outline-none px-3 py-2 text-xs text-text-primary placeholder:text-text-muted leading-relaxed"
      />
      <div className="flex items-center justify-end gap-2">
        {text.length > max - 150 && (
          <span className={`mr-auto text-[10px] tabular-nums ${over ? 'text-red-400' : 'text-text-muted'}`}>{text.length}/{max}</span>
        )}
        <button type="button" onClick={onCancel} className="h-7 px-3 rounded-full text-text-muted hover:text-text-primary text-xs transition-colors">
          Cancel
        </button>
        <button
          type="submit"
          disabled={over || busy}
          className="h-7 px-3.5 rounded-full bg-accent text-white text-xs font-semibold disabled:opacity-40 transition-opacity flex items-center gap-1.5"
        >
          {busy && <Loader2 size={11} className="animate-spin" />}{saveLabel}
        </button>
      </div>
    </form>
  )
}

function Stars({ n, size = 11 }: { n: number; size?: number }): JSX.Element {
  return (
    <span className="inline-flex items-center gap-px text-[#fbbf24]" aria-label={`${n} out of 5 stars`} title={`${n} out of 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} size={size} fill={i <= n ? 'currentColor' : 'none'} className={i <= n ? '' : 'text-text-muted/40'} strokeWidth={1.75} />
      ))}
    </span>
  )
}

function Histogram({ histogram, count }: { histogram: RatingHistogram; count: number }): JSX.Element {
  return (
    <div className="flex-1 min-w-0 flex flex-col gap-0.5" aria-label="How people rated it">
      {(['5', '4', '3', '2', '1'] as const).map((k) => {
        const n = histogram[k] ?? 0
        const pct = count ? (n / count) * 100 : 0
        return (
          <div key={k} className="flex items-center gap-1.5 text-[10px] text-text-muted" title={`${n} × ${k} star${k === '1' ? '' : 's'}`}>
            <span className="w-2 tabular-nums text-right">{k}</span>
            <div className="flex-1 h-1.5 rounded-full bg-[var(--fill)] overflow-hidden">
              <div className="h-full w-full rounded-full bg-amber-400 origin-left transition-transform duration-500" style={{ transform: `scaleX(${pct / 100})` }} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

function ReplyRow({ reply, onDelete, onOpenProfile }: {
  reply: RatingReply
  onDelete: (r: RatingReply) => void
  onOpenProfile?: (userId: number) => void
}): JSX.Element {
  return (
    <div className="group flex gap-2 py-1.5">
      <button aria-label={`Open ${reply.author.display_name}'s profile`} type="button" onClick={() => onOpenProfile?.(reply.author.id)} disabled={!onOpenProfile} className="shrink-0 rounded-full self-start">
        <PersonAvatar person={reply.author} size={20} />
      </button>
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline gap-1.5">
          <span className="text-text-primary text-[11px] font-semibold truncate">{reply.author.display_name}</span>
          <span className="text-text-muted text-[10px] shrink-0">{commentAge(reply.created_at)}{reply.edited_at && ' · edited'}</span>
          {reply.can_delete && (
            <button
              type="button"
              onClick={() => onDelete(reply)}
              className="ml-auto opacity-0 group-hover:opacity-100 focus:opacity-100 text-text-muted hover:text-red-400 transition-opacity"
              title={reply.is_mine ? 'Delete your reply' : 'Remove (moderator)'}
              aria-label={reply.is_mine ? 'Delete your reply' : 'Remove reply'}
            >
              <Trash2 size={11} />
            </button>
          )}
        </div>
        <p className="text-text-primary text-xs leading-relaxed whitespace-pre-wrap break-words select-text">{reply.body}</p>
      </div>
    </div>
  )
}

function ReviewRow({ review, highlight, signedIn, myId, onHelpful, onDelete, onReplied, onDeleteReply, onOpenProfile }: {
  review: SongReview
  highlight: boolean
  signedIn: boolean
  myId: number | undefined
  onHelpful: (r: SongReview) => void
  onDelete: (r: SongReview) => void
  onReplied: (r: SongReview, reply: RatingReply, replies?: RatingReply[]) => void
  onDeleteReply: (r: SongReview, reply: RatingReply) => void
  onOpenProfile?: (userId: number) => void
}): JSX.Element {
  const [replying, setReplying] = useState(false)
  const [allLoaded, setAllLoaded] = useState(false)
  const myReply = review.replies.find((r) => r.author.id === myId)

  const showAll = async (): Promise<void> => {
    try {
      const { results } = await getReviewReplies(review.id)
      setAllLoaded(true)
      onReplied(review, results[0], results)
    } catch (err) {
      showAppToast(err instanceof Error ? err.message : 'Could not load the replies.', { tone: 'error' })
    }
  }

  return (
    <div id={`song-review-${review.id}`} className={`group/review py-2.5 -mx-2 px-2 rounded-lg transition-colors duration-700 ${highlight ? 'bg-[var(--fill-strong)]' : ''}`}>
      <div className="flex gap-2.5">
        <button
          type="button"
          onClick={() => onOpenProfile?.(review.author.id)}
          disabled={!onOpenProfile}
          className="shrink-0 rounded-full self-start"
          title={review.author.display_name}
        >
          <PersonAvatar person={review.author} size={28} />
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline gap-1.5 min-w-0">
            <span className="text-text-primary text-xs font-semibold truncate">{review.author.display_name}</span>
            <Stars n={review.stars} size={10} />
            <span className="shrink-0 text-text-muted text-[10px]" title={new Date(review.created_at).toLocaleString()}>
              {commentAge(review.created_at)}{review.edited_at && ' · edited'}
            </span>
          </div>
          <p className="text-text-primary text-xs leading-relaxed whitespace-pre-wrap break-words select-text mt-0.5">{review.review}</p>
          <div className="flex items-center gap-3 mt-1 text-[11px] text-text-muted">
            <button
              type="button"
              onClick={() => onHelpful(review)}
              disabled={!signedIn || review.is_mine}
              title={!signedIn ? 'Sign in to vote' : review.is_mine ? 'Your review' : review.helpful ? 'Not helpful after all' : 'Helpful'}
              aria-pressed={review.helpful}
              className={`flex items-center gap-1 transition-colors ${review.helpful ? 'text-accent' : 'hover:text-text-primary'} disabled:hover:text-text-muted`}
            >
              <ThumbsUp size={12} fill={review.helpful ? 'currentColor' : 'none'} />
              Helpful{review.helpful_count > 0 && <span className="tabular-nums">· {review.helpful_count}</span>}
            </button>
            {signedIn && !replying && (
              <button type="button" onClick={() => setReplying(true)} className="hover:text-text-primary transition-colors">
                {myReply ? 'Edit reply' : 'Reply'}
              </button>
            )}
            {review.can_delete && (
              <button
                type="button"
                onClick={() => onDelete(review)}
                className="opacity-0 group-hover/review:opacity-100 focus:opacity-100 hover:text-red-400 transition-opacity"
                title={review.is_mine ? 'Delete your rating and review' : 'Remove (moderator)'}
                aria-label={review.is_mine ? 'Delete your review' : 'Remove review'}
              >
                <Trash2 size={11} />
              </button>
            )}
          </div>

          {(review.replies.length > 0 || replying) && (
            <div className="mt-1 pl-1 border-l-2 border-[var(--border)] ml-0.5 pl-2.5">
              {review.replies.map((r) => (
                <ReplyRow key={r.id} reply={r} onDelete={(x) => onDeleteReply(review, x)} onOpenProfile={onOpenProfile} />
              ))}
              {!allLoaded && review.reply_count > review.replies.length && (
                <button type="button" onClick={() => void showAll()} className="text-[11px] font-medium text-text-secondary hover:text-text-primary py-1 transition-colors">
                  View {review.reply_count - review.replies.length} more
                </button>
              )}
              {replying && (
                <div className="py-1.5">
                  <TextBox
                    initial={myReply?.body ?? ''}
                    placeholder={`Reply to ${review.author.display_name}…`}
                    max={RATING_REPLY_MAX_CHARS}
                    saveLabel={myReply ? 'Save' : 'Reply'}
                    onCancel={() => setReplying(false)}
                    onSave={async (text) => {
                      if (!text) return false
                      try {
                        const saved = await putReviewReply(review.id, text)
                        onReplied(review, saved)
                        return true
                      } catch (err) {
                        showAppToast(err instanceof Error ? err.message : 'Could not save the reply.', { tone: 'error' })
                        return false
                      }
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default function SongRatings({ songId, base, onLeave, className = '' }: {
  songId: number
  /** The song payload's rating_avg / rating_count, shown before the list loads. */
  base?: { rating_avg?: number | null; rating_count?: number }
  /** Called before leaving for another view (a profile), so a modal can close. */
  onLeave?: () => void
  className?: string
}): JSX.Element {
  const account = useStore((s) => s.account)
  const signedIn = !!account
  const live = useLiveRating(songId, base)
  const [histogram, setHistogram] = useState<RatingHistogram | null>(null)
  const [myReview, setMyReview] = useState('')
  const [reviews, setReviews] = useState<SongReview[]>([])
  const [count, setCount] = useState(0)
  const [sort, setSort] = useState<RatingSort>('helpful')
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [all, setAll] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [writing, setWriting] = useState(false)
  const focus = useSyncExternalStore(subscribeReviewFocus, () => reviewFocusFor(songId))
  const [highlight, setHighlight] = useState<number | null>(null)

  const load = useCallback(async (nextPage: number, signal?: AbortSignal): Promise<void> => {
    try {
      const data = await getSongReviews(songId, { sort, page: nextPage, pageSize: PAGE_SIZE, signal })
      if (signal?.aborted) return
      noteRatingSummary(data)
      setHistogram(data.histogram)
      setMyReview(data.mine?.review ?? '')
      setReviews((prev) => {
        if (nextPage === 1) return data.results
        const seen = new Set(prev.map((r) => r.id))
        return [...prev, ...data.results.filter((r) => !seen.has(r.id))]
      })
      setCount(data.count)
      setPage(nextPage)
      setHasMore(data.has_more)
      setError('')
    } catch (err) {
      if (signal?.aborted) return
      setError(err instanceof Error ? err.message : 'Could not load ratings.')
    }
  }, [songId, sort])

  useEffect(() => {
    const ctrl = new AbortController()
    setLoading(true)
    void load(1, ctrl.signal).finally(() => { if (!ctrl.signal.aborted) setLoading(false) })
    return () => ctrl.abort()
  }, [load, account?.id])

  // Open on a review (a reply notice). Always fetched, since the list on
  // screen can predate the reply; put first, so the preview can't hide it.
  useEffect(() => {
    if (!focus || loading) return
    let cancelled = false
    getSongReview(focus.reviewId)
      .then((review) => {
        if (cancelled) return
        setReviews((prev) => [review, ...prev.filter((r) => r.id !== review.id)])
        setHighlight(review.id)
        // Two frames: the row renders before the scroll.
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
          document.getElementById(`song-review-${review.id}`)?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
        }))
        clearReviewFocus(focus)
      })
      .catch(() => {
        if (cancelled) return
        showAppToast('That review is gone.', { tone: 'error' })
        clearReviewFocus(focus)
      })
    return () => { cancelled = true }
  }, [focus, loading])

  // The flash fades on its own, after the focus is cleared.
  useEffect(() => {
    if (highlight == null) return
    const t = window.setTimeout(() => setHighlight(null), 2200)
    return () => window.clearTimeout(t)
  }, [highlight])

  // Keep the histogram in step with your own stars as they change.
  const lastMine = useRef(live.mine)
  useEffect(() => {
    const prev = lastMine.current
    lastMine.current = live.mine
    if (prev === undefined || live.mine === undefined || prev === live.mine) return
    setHistogram((h) => {
      if (!h) return h
      const next = { ...h }
      if (prev != null) next[String(prev) as keyof RatingHistogram] = Math.max(0, next[String(prev) as keyof RatingHistogram] - 1)
      if (live.mine != null) next[String(live.mine) as keyof RatingHistogram] += 1
      return next
    })
    // Your own review row shows your new stars.
    setReviews((list) => list.map((r) => (r.is_mine && live.mine != null ? { ...r, stars: live.mine } : r)))
  }, [live.mine])

  const loadMore = async (): Promise<void> => {
    if (loadingMore) return
    setLoadingMore(true)
    await load(page + 1)
    setLoadingMore(false)
  }

  const pickStars = (n: number): void => { void rateSong(songId, n, undefined, base) }

  const saveReview = async (text: string): Promise<boolean> => {
    const stars = live.mine
    if (stars == null) { showAppToast('Pick your stars first.', { tone: 'error' }); return false }
    const saved = await rateSong(songId, stars, text, base)
    if (!saved) return false
    setMyReview(saved.mine?.review ?? '')
    // Reload page 1 so your review lands where the sort puts it.
    void load(1)
    return true
  }

  const removeRating = async (): Promise<void> => {
    if (myReview && !(await askFirst({ title: 'Remove your rating and review?', action: 'Remove', danger: true }))) return
    const saved = await unrateSong(songId)
    if (!saved) return
    setMyReview('')
    setReviews((list) => list.filter((r) => !r.is_mine))
    setCount((n) => (myReview ? Math.max(0, n - 1) : n))
  }

  const helpful = (r: SongReview): void => {
    const on = !r.helpful
    const before = { helpful: r.helpful, helpful_count: r.helpful_count }
    const patch = (fn: (x: SongReview) => SongReview): void => setReviews((list) => list.map((x) => (x.id === r.id ? fn(x) : x)))
    patch((x) => ({ ...x, helpful: on, helpful_count: Math.max(0, x.helpful_count + (on ? 1 : -1)) }))
    setReviewHelpful(r.id, on)
      .then((s) => patch((x) => ({ ...x, helpful: s.helpful, helpful_count: s.helpful_count })))
      .catch((err) => {
        patch((x) => ({ ...x, ...before }))
        showAppToast(err instanceof Error ? err.message : 'Could not save your vote.', { tone: 'error' })
      })
  }

  const removeReview = async (r: SongReview): Promise<void> => {
    if (r.is_mine) { await removeRating(); return }
    if (!(await askFirst({ title: `Remove ${r.author.display_name}’s rating and review?`, action: 'Remove', danger: true }))) return
    try {
      await deleteSongReview(r.id)
      setReviews((list) => list.filter((x) => x.id !== r.id))
      setCount((n) => Math.max(0, n - 1))
      // The average moved on the server; read it back.
      void load(1)
    } catch (err) {
      showAppToast(err instanceof Error ? err.message : 'Could not remove the review.', { tone: 'error' })
    }
  }

  const replied = (r: SongReview, reply: RatingReply, replaced?: RatingReply[]): void => {
    setReviews((list) => list.map((x) => {
      if (x.id !== r.id) return x
      if (replaced) return { ...x, replies: replaced, reply_count: replaced.length }
      const had = x.replies.some((y) => y.id === reply.id)
      return had
        ? { ...x, replies: x.replies.map((y) => (y.id === reply.id ? reply : y)) }
        : { ...x, replies: [...x.replies, reply], reply_count: x.reply_count + 1 }
    }))
  }

  const removeReply = async (r: SongReview, reply: RatingReply): Promise<void> => {
    if (!(await askFirst({ title: reply.is_mine ? 'Delete your reply?' : `Remove ${reply.author.display_name}’s reply?`, action: reply.is_mine ? 'Delete' : 'Remove', danger: true }))) return
    try {
      await deleteReviewReply(reply.id)
      setReviews((list) => list.map((x) => (x.id === r.id
        ? { ...x, replies: x.replies.filter((y) => y.id !== reply.id), reply_count: Math.max(0, x.reply_count - 1) }
        : x)))
    } catch (err) {
      showAppToast(err instanceof Error ? err.message : 'Could not delete the reply.', { tone: 'error' })
    }
  }

  const openProfile = IS_FLOAT_WINDOW ? undefined : (userId: number): void => {
    onLeave?.()
    useStore.getState().openPublicProfile(userId)
  }

  const shown = all ? reviews : reviews.slice(0, PREVIEW)
  const hist = histogram ?? { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 }

  return (
    <section className={className} aria-label="Ratings and reviews">
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest text-text-muted select-none">
          <Star size={11} /> Ratings{live.count > 0 && <span className="tabular-nums normal-case tracking-normal">· {live.count}</span>}
        </p>
        {all && count > 1 && <GlassSegmented ariaLabel="Sort reviews" value={sort} onChange={setSort} options={SORTS} />}
      </div>

      <div className="flex items-center gap-4">
        <div className="shrink-0 text-center w-16">
          <p className="text-text-primary text-3xl font-bold tabular-nums leading-none">{live.count ? formatStars(live.avg) : '–'}</p>
          <p className="text-text-muted text-[10px] mt-1">
            {live.count ? `${live.count} ${live.count === 1 ? 'rating' : 'ratings'}` : 'No ratings'}
          </p>
        </div>
        <Histogram histogram={hist} count={Math.max(live.count, Object.values(hist).reduce((a, b) => a + b, 0))} />
      </div>

      <div className="mt-3 rounded-xl bg-[var(--fill)] px-3 py-2.5">
        {signedIn ? (
          <>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-text-secondary text-xs font-medium">{live.mine != null ? 'Your rating' : 'Rate this song'}</span>
              <StarPicker value={live.mine ?? null} onChange={pickStars} size={20} />
              {live.mine != null && (
                <button type="button" onClick={() => void removeRating()} className="ml-auto text-[11px] text-text-muted hover:text-red-400 transition-colors">
                  Remove
                </button>
              )}
            </div>
            {writing ? (
              <div className="mt-2">
                <TextBox
                  initial={myReview}
                  placeholder="What do you think of it?"
                  max={REVIEW_MAX_CHARS}
                  saveLabel="Save"
                  onCancel={() => setWriting(false)}
                  onSave={saveReview}
                />
              </div>
            ) : live.mine != null && (
              <div className="mt-1.5">
                {myReview && <p className="text-text-primary text-xs leading-relaxed whitespace-pre-wrap break-words mb-1">{myReview}</p>}
                <button type="button" onClick={() => setWriting(true)} className="flex items-center gap-1 text-[11px] text-accent hover:underline">
                  <Pencil size={11} /> {myReview ? 'Edit your review' : 'Write a review'}
                </button>
              </div>
            )}
          </>
        ) : (
          <button
            type="button"
            onClick={() => useStore.getState().setShowUserAuth(true)}
            className="w-full flex items-center justify-center gap-2 h-8 rounded-full hover:bg-[var(--fill-strong)] text-text-primary text-xs font-semibold transition-colors"
          >
            <LogIn size={13} /> Sign in to rate
          </button>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-4 text-text-muted"><Loader2 size={16} className="animate-spin" /></div>
      ) : error && reviews.length === 0 ? (
        <p className="text-text-muted text-xs py-2">{error}</p>
      ) : reviews.length > 0 && (
        <>
          <div className="mt-2 divide-y divide-[var(--border)]">
            {shown.map((r) => (
              <ReviewRow
                key={r.id}
                review={r}
                highlight={highlight === r.id}
                signedIn={signedIn}
                myId={account?.id}
                onHelpful={helpful}
                onDelete={(x) => void removeReview(x)}
                onReplied={replied}
                onDeleteReply={(x, y) => void removeReply(x, y)}
                onOpenProfile={openProfile}
              />
            ))}
          </div>
          {!all && count > PREVIEW && (
            <button
              type="button"
              onClick={() => setAll(true)}
              className="mt-1 w-full flex items-center justify-center gap-1.5 h-8 rounded-full bg-[var(--fill)] hover:bg-[var(--fill-strong)] text-text-primary text-xs font-semibold transition-colors"
            >
              <MessageSquare size={12} /> All {count} reviews
            </button>
          )}
          {all && <LoadMoreSentinel hasMore={hasMore} loading={loadingMore} onVisible={() => void loadMore()} margin={200} />}
        </>
      )}
    </section>
  )
}
