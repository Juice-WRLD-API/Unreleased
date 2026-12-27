import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent, ReactNode } from 'react'
import { Clock, Heart, Loader2, LogIn, MessageCircle, Pencil, Trash2, X } from 'lucide-react'
import { useStore, IS_FLOAT_WINDOW } from '../store/useStore'
import {
  COMMENT_MAX_CHARS, commentAge, commentEditableUntil, deleteSongComment, editSongComment, formatCommentTime, getCommentReplies,
  getCommentThread, getSongComments, postSongComment, setCommentLiked, type CommentSort, type SongComment,
} from '../lib/songCommentsApi'
import { playSongAt, refreshCommentSummary } from '../lib/commentsPanel'
import { trackIdToSongId } from '../lib/userApi'
import { showAppToast } from '../lib/appToast'
import { getAudioCurrentTime } from './Player'
import { PersonAvatar } from './PlaylistCollaborators'
import { GlassSegmented } from './GlassSegmented'
import { LoadMoreSentinel } from './LoadMoreSentinel'
import { askFirst } from '../lib/askFirst'

// Comments on a catalogue song, Spotify-style: top or newest threads, one level
// of replies, likes. Likes and posting are optimistic; deleting waits for the
// server. A top-level comment can carry a time in the song (the composer
// offers the playhead while the song plays). Backend: docs/26-song-comments.md.

const PAGE_SIZE = 20
const SORTS: { value: CommentSort; label: string }[] = [
  { value: 'top', label: 'Top' },
  { value: 'new', label: 'Newest' },
]

let tempIds = -1

// Kept per song, sort and account at module level, so Now Playing (which
// remounts with the view, the WRLD lesson in AGENTS.md) and Song info reopen
// on what was loaded instead of a spinner.
interface CacheEntry {
  threads: SongComment[]
  count: number
  total: number
  page: number
  hasMore: boolean
  at: number
}
const CACHE_KEEP = 30
const CACHE_STALE_MS = 60 * 1000
const cache = new Map<string, CacheEntry>()

function cacheKey(songId: number, sort: CommentSort, accountId: number | undefined): string {
  return `${songId}:${sort}:${accountId ?? 0}`
}

function remember(key: string, entry: CacheEntry): void {
  cache.delete(key)
  cache.set(key, entry)
  while (cache.size > CACHE_KEEP) cache.delete(cache.keys().next().value as string)
}

/** Drops every cached page of a song, e.g. after the terminal changed it. */
export function forgetSongComments(songId: number): void {
  for (const key of [...cache.keys()]) if (key.startsWith(`${songId}:`)) cache.delete(key)
}

function mapComments(list: SongComment[], id: number, fn: (c: SongComment) => SongComment | null): SongComment[] {
  const out: SongComment[] = []
  for (const c of list) {
    if (c.id === id) {
      const next = fn(c)
      if (next) out.push(next)
      continue
    }
    if (c.replies?.some((r) => r.id === id)) {
      const replies = mapComments(c.replies, id, fn)
      const removed = c.replies.length - replies.length
      out.push({ ...c, replies, reply_count: Math.max(0, (c.reply_count ?? 0) - removed) })
      continue
    }
    out.push(c)
  }
  return out
}

function findComment(list: SongComment[], id: number): SongComment | undefined {
  for (const c of list) {
    if (c.id === id) return c
    const r = c.replies?.find((x) => x.id === id)
    if (r) return r
  }
  return undefined
}

function Composer({ placeholder, initial = '', autoFocus = false, busyLabel = 'Post', onSubmit, onCancel, onFocus, accessory, compact = false }: {
  placeholder: string
  initial?: string
  autoFocus?: boolean
  busyLabel?: string
  onSubmit: (text: string) => boolean | Promise<boolean>
  onCancel?: () => void
  onFocus?: (empty: boolean) => void
  /** Shown at the start of the button row (the time chip). */
  accessory?: ReactNode
  compact?: boolean
}): JSX.Element {
  const [text, setText] = useState(initial)
  const ref = useRef<HTMLTextAreaElement>(null)
  const trimmed = text.trim()
  const over = text.length > COMMENT_MAX_CHARS

  useEffect(() => {
    if (!autoFocus) return
    const el = ref.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [autoFocus])

  // Grow with the text up to a few lines, then scroll.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`
  }, [text])

  const submit = async (e?: FormEvent): Promise<void> => {
    e?.preventDefault()
    if (!trimmed || over) return
    const ok = await onSubmit(trimmed)
    if (ok) setText('')
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void submit() }
    if (e.key === 'Escape' && onCancel) { e.preventDefault(); e.stopPropagation(); onCancel() }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5">
      <textarea
        ref={ref}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        onFocus={() => onFocus?.(!text.trim())}
        rows={1}
        maxLength={COMMENT_MAX_CHARS + 200}
        placeholder={placeholder}
        className={`w-full resize-none rounded-xl bg-[var(--fill)] focus:bg-[var(--fill-strong)] outline-none px-3 ${compact ? 'py-1.5' : 'py-2'} text-xs text-text-primary placeholder:text-text-muted leading-relaxed`}
      />
      {(trimmed || onCancel || accessory) && (
        <div className="flex items-center justify-end gap-2">
          {accessory}
          {text.length > COMMENT_MAX_CHARS - 100 && (
            <span className={`${accessory ? '' : 'mr-auto'} text-[10px] tabular-nums ${over ? 'text-red-400' : 'text-text-muted'}`}>
              {text.length}/{COMMENT_MAX_CHARS}
            </span>
          )}
          {accessory && <span className="flex-1" />}
          {onCancel && (
            <button type="button" onClick={onCancel} className="h-7 px-3 rounded-full text-text-muted hover:text-text-primary text-xs transition-colors">
              Cancel
            </button>
          )}
          {(trimmed || onCancel) && (
            <button
              type="submit"
              disabled={!trimmed || over}
              className="h-7 px-3.5 rounded-full bg-accent text-white text-xs font-semibold disabled:opacity-40 transition-opacity"
            >
              {busyLabel}
            </button>
          )}
        </div>
      )}
    </form>
  )
}

function CommentRow({ comment, signedIn, isReply, highlight, onLike, onReply, onEdit, onDelete, onOpenProfile, onSeek }: {
  comment: SongComment
  signedIn: boolean
  isReply: boolean
  highlight: boolean
  onLike: (c: SongComment) => void
  onReply: (c: SongComment) => void
  onEdit: (c: SongComment, body: string) => Promise<boolean>
  onDelete: (c: SongComment) => void
  onOpenProfile?: (userId: number) => void
  onSeek: (ms: number) => void
}): JSX.Element {
  const [editing, setEditing] = useState(false)
  const pending = comment.id < 0
  const author = comment.author
  const editUntil = commentEditableUntil(comment)
  const [editOpen, setEditOpen] = useState(() => Date.now() < editUntil)
  // The edit window closes 5 minutes after posting: hide the pencil then. An
  // edit already open stays open; the server has the final say on save.
  useEffect(() => {
    const left = editUntil - Date.now()
    setEditOpen(left > 0)
    if (left <= 0) return
    const timer = window.setTimeout(() => setEditOpen(false), left)
    return () => window.clearTimeout(timer)
  }, [editUntil])
  const canEdit = comment.is_mine && comment.can_edit !== false && editOpen

  if (comment.deleted) {
    return <p id={`song-comment-${comment.id}`} className="text-text-muted text-xs italic py-1.5">This comment was deleted.</p>
  }

  return (
    <div
      id={`song-comment-${comment.id}`}
      className={`group flex gap-2.5 py-2 -mx-2 px-2 rounded-lg transition-colors duration-700 ${pending ? 'opacity-60' : ''} ${highlight ? 'bg-[var(--fill-strong)]' : ''}`}
    >
      {author && (
        <button
          type="button"
          onClick={() => onOpenProfile?.(author.id)}
          disabled={!onOpenProfile}
          className="shrink-0 rounded-full self-start"
          title={author.display_name}
        >
          <PersonAvatar person={author} size={isReply ? 22 : 28} />
        </button>
      )}
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => author && onOpenProfile?.(author.id)}
            disabled={!onOpenProfile}
            className="text-text-primary text-xs font-semibold truncate hover:underline disabled:hover:no-underline"
          >
            {author?.display_name ?? 'Someone'}
          </button>
          {comment.position_ms != null && (
            <button
              type="button"
              onClick={() => onSeek(comment.position_ms as number)}
              className="shrink-0 text-accent text-[10px] font-semibold tabular-nums hover:underline"
              title="Play from here"
            >
              {formatCommentTime(comment.position_ms)}
            </button>
          )}
          <span className="shrink-0 text-text-muted text-[10px]" title={new Date(comment.created_at).toLocaleString()}>
            {pending ? 'posting…' : commentAge(comment.created_at)}
            {comment.edited_at && ' · edited'}
          </span>
        </div>
        {editing ? (
          <div className="mt-1">
            <Composer
              compact
              autoFocus
              initial={comment.body}
              placeholder="Edit your comment"
              busyLabel="Save"
              onCancel={() => setEditing(false)}
              onSubmit={async (text) => {
                const ok = await onEdit(comment, text)
                if (ok) setEditing(false)
                return false
              }}
            />
          </div>
        ) : (
          <p className="text-text-primary text-xs leading-relaxed whitespace-pre-wrap break-words select-text mt-0.5">{comment.body}</p>
        )}
        {!editing && !pending && (
          <div className="flex items-center gap-3 mt-1 text-[11px] text-text-muted">
            <button
              type="button"
              onClick={() => onLike(comment)}
              disabled={!signedIn}
              title={signedIn ? (comment.liked ? 'Unlike' : 'Like') : 'Sign in to like comments'}
              className={`flex items-center gap-1 transition-colors ${comment.liked ? 'text-accent' : 'hover:text-text-primary'} disabled:hover:text-text-muted`}
            >
              <Heart size={12} fill={comment.liked ? 'currentColor' : 'none'} />
              {comment.like_count > 0 && <span className="tabular-nums">{comment.like_count}</span>}
            </button>
            {signedIn && (
              <button type="button" onClick={() => onReply(comment)} className="hover:text-text-primary transition-colors">
                Reply
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-text-primary transition-opacity"
                title="Edit"
              >
                <Pencil size={11} />
              </button>
            )}
            {comment.can_delete && (
              <button
                type="button"
                onClick={() => onDelete(comment)}
                className="opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-red-400 transition-opacity"
                title={comment.is_mine ? 'Delete' : 'Remove (moderator)'}
              >
                <Trash2 size={11} />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default function SongComments({ songId, onLeave, className = '', allowTime = false, focusCommentId = null, onFocused }: {
  songId: number
  /** Called before leaving for another view (a profile), so a modal can close. */
  onLeave?: () => void
  className?: string
  /** The composer offers the playhead time while this song plays (the player's
   *  panel). The track page and Song info post comments with no time. */
  allowTime?: boolean
  /** Open on this comment's thread and scroll to it. */
  focusCommentId?: number | null
  /** The focus has been shown (so the caller can clear it). */
  onFocused?: () => void
}): JSX.Element {
  const account = useStore((s) => s.account)
  const signedIn = !!account
  const isCurrent = useStore((s) => (s.currentTrack ? trackIdToSongId(s.currentTrack.id) === songId : false) && !s.radioFmActive)
  const [sort, setSort] = useState<CommentSort>('top')
  const key = cacheKey(songId, sort, account?.id)
  const initial = cache.get(key)
  const [threads, setThreads] = useState<SongComment[]>(initial?.threads ?? [])
  const [count, setCount] = useState(initial?.count ?? 0)
  const [total, setTotal] = useState(initial?.total ?? 0)
  const [page, setPage] = useState(initial?.page ?? 1)
  const [hasMore, setHasMore] = useState(initial?.hasMore ?? false)
  const [loading, setLoading] = useState(!initial)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<Set<number>>(new Set())
  const [replyTo, setReplyTo] = useState<{ threadId: number; answering: number; mention: string } | null>(null)
  const [highlight, setHighlight] = useState<number | null>(null)
  // The composer's time: taken from the playhead when the box gets focus.
  const [stampMs, setStampMs] = useState<number | null>(null)
  const [stampOff, setStampOff] = useState(false)
  const threadsRef = useRef(threads)
  threadsRef.current = threads
  const fetchedAt = useRef(initial?.at ?? 0)
  const rootRef = useRef<HTMLElement>(null)
  // The thread a focus opened, kept at the top when page 1 reloads.
  const highlightThread = useRef<number | null>(null)

  const load = useCallback(async (nextPage: number, signal?: AbortSignal): Promise<void> => {
    try {
      const data = await getSongComments(songId, { sort, page: nextPage, pageSize: PAGE_SIZE, signal })
      if (signal?.aborted) return
      setThreads((prev) => {
        if (nextPage === 1) {
          // Keep a focused thread that isn't on the first page.
          const pinned = prev.filter((c) => c.id > 0 && !data.results.some((r) => r.id === c.id) && c.id === highlightThread.current)
          return [...pinned, ...data.results]
        }
        const seen = new Set(prev.map((c) => c.id))
        return [...prev, ...data.results.filter((c) => !seen.has(c.id))]
      })
      setCount(data.count)
      setTotal(data.total)
      setPage(nextPage)
      setHasMore(data.has_more)
      setError('')
      if (nextPage === 1) fetchedAt.current = Date.now()
    } catch (err) {
      if (signal?.aborted) return
      setError(err instanceof Error ? err.message : 'Could not load comments.')
    }
  }, [songId, sort])

  // Show what's cached at once; fetch when there's nothing or it's old.
  useEffect(() => {
    const ctrl = new AbortController()
    const held = cache.get(key)
    setReplyTo(null)
    if (held) {
      setThreads(held.threads); setCount(held.count); setTotal(held.total)
      setPage(held.page); setHasMore(held.hasMore); setLoading(false)
      fetchedAt.current = held.at
      if (Date.now() - held.at < CACHE_STALE_MS) return () => ctrl.abort()
      void load(1, ctrl.signal)
    } else {
      setLoading(true)
      setOpen(new Set())
      void load(1, ctrl.signal).finally(() => { if (!ctrl.signal.aborted) setLoading(false) })
    }
    return () => ctrl.abort()
  }, [key, load])

  useEffect(() => {
    if (loading) return
    remember(key, { threads: threads.filter((t) => t.id > 0), count, total, page, hasMore, at: fetchedAt.current })
  }, [key, loading, threads, count, total, page, hasMore])

  // Open on a thread (a reply notice): expand it, fetching it when it isn't
  // among the loaded pages, then scroll to the comment and flash it.
  useEffect(() => {
    if (focusCommentId == null || loading) return
    let cancelled = false
    const show = (threadId: number): void => {
      highlightThread.current = threadId
      setOpen((prev) => new Set(prev).add(threadId))
      setHighlight(focusCommentId)
      // Two frames: a thread fetched just now renders before the scroll.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const el = rootRef.current?.querySelector(`#song-comment-${focusCommentId}`)
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        el?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
      }))
      onFocused?.()
    }
    const here = findComment(threadsRef.current, focusCommentId)
    if (here) { show(here.parent_id ?? here.id); return () => { cancelled = true } }
    getCommentThread(focusCommentId)
      .then((thread) => {
        if (cancelled) return
        if (thread.song_id !== songId) { onFocused?.(); return }
        setThreads((prev) => [thread, ...prev.filter((t) => t.id !== thread.id)])
        show(thread.id)
      })
      .catch(() => { if (!cancelled) { showAppToast('That comment is gone.', { tone: 'error' }); onFocused?.() } })
    return () => { cancelled = true }
  }, [focusCommentId, loading, songId, onFocused])

  // The focused comment's flash fades on its own, after the focus is cleared.
  useEffect(() => {
    if (highlight == null) return
    const t = window.setTimeout(() => setHighlight(null), 2200)
    return () => window.clearTimeout(t)
  }, [highlight])

  const loadMore = async (): Promise<void> => {
    if (loadingMore) return
    setLoadingMore(true)
    await load(page + 1)
    setLoadingMore(false)
  }

  const me = account
    ? { id: account.id, display_name: account.display_name || account.username || 'You', avatar: account.avatar || account.discord_avatar || '' }
    : null

  const timed = allowTime && isCurrent
  const stamp = timed && !stampOff ? stampMs : null

  // Optimistic post: the comment shows at once, greyed, and is swapped for the
  // server's copy. A failure takes it back out and returns the text.
  // `answering` is the comment replied to, which the server notifies; the reply
  // itself always lands in the thread (`parentId`).
  const post = async (text: string, parentId: number | null, answering = parentId): Promise<boolean> => {
    if (!me) return false
    const positionMs = parentId ? null : stamp
    const temp: SongComment = {
      id: tempIds--, song_id: songId, parent_id: parentId, body: text, deleted: false, author: me,
      created_at: new Date().toISOString(), edited_at: null, like_count: 0, liked: false,
      is_mine: true, can_delete: false, ...(parentId ? {} : { reply_count: 0, replies: [], position_ms: positionMs }),
    }
    if (parentId) {
      setThreads((prev) => prev.map((t) => (t.id === parentId
        ? { ...t, replies: [...(t.replies ?? []), temp], reply_count: (t.reply_count ?? 0) + 1 }
        : t)))
      setOpen((prev) => new Set(prev).add(parentId))
    } else {
      setThreads((prev) => [temp, ...prev])
      setCount((n) => n + 1)
    }
    setTotal((n) => n + 1)
    try {
      const saved = await postSongComment(songId, text, answering, positionMs)
      setThreads((prev) => mapComments(prev, temp.id, () => saved))
      if (!parentId) { setStampMs(null); setStampOff(false) }
      refreshCommentSummary(songId)
      return true
    } catch (err) {
      setThreads((prev) => mapComments(prev, temp.id, () => null))
      if (!parentId) setCount((n) => Math.max(0, n - 1))
      setTotal((n) => Math.max(0, n - 1))
      showAppToast(err instanceof Error ? err.message : 'Could not post the comment.', { tone: 'error' })
      return false
    }
  }

  const like = (c: SongComment): void => {
    const liked = !c.liked
    const before = { liked: c.liked, like_count: c.like_count }
    setThreads((prev) => mapComments(prev, c.id, (x) => ({ ...x, liked, like_count: Math.max(0, x.like_count + (liked ? 1 : -1)) })))
    setCommentLiked(c.id, liked)
      .then((s) => setThreads((prev) => mapComments(prev, c.id, (x) => ({ ...x, liked: s.liked, like_count: s.like_count }))))
      .catch((err) => {
        setThreads((prev) => mapComments(prev, c.id, (x) => ({ ...x, ...before })))
        showAppToast(err instanceof Error ? err.message : 'Could not update the like.', { tone: 'error' })
      })
  }

  const edit = async (c: SongComment, body: string): Promise<boolean> => {
    if (body === c.body) return true
    try {
      const saved = await editSongComment(c.id, body)
      setThreads((prev) => mapComments(prev, c.id, (x) => ({ ...x, body: saved.body, edited_at: saved.edited_at, can_edit: saved.can_edit, editable_until: saved.editable_until })))
      if (c.position_ms != null) refreshCommentSummary(songId)
      return true
    } catch (err) {
      showAppToast(err instanceof Error ? err.message : 'Could not save the comment.', { tone: 'error' })
      return false
    }
  }

  const remove = async (c: SongComment): Promise<void> => {
    const question = c.is_mine ? 'Delete your comment?' : `Remove ${c.author?.display_name ?? 'this'}'s comment?`
    if (!(await askFirst({ title: question, action: c.is_mine ? 'Delete' : 'Remove', danger: true }))) return
    try {
      await deleteSongComment(c.id)
      const current = findComment(threadsRef.current, c.id)
      const liveReplies = current?.replies?.filter((r) => !r.deleted).length ?? 0
      if (c.parent_id === null && liveReplies > 0) {
        setThreads((prev) => mapComments(prev, c.id, (x) => ({ ...x, deleted: true, body: '', author: null, liked: false, like_count: 0, can_delete: false, is_mine: false, position_ms: null })))
      } else if (c.parent_id === null) {
        setThreads((prev) => mapComments(prev, c.id, () => null))
        setCount((n) => Math.max(0, n - 1))
      } else {
        // The server drops a deleted placeholder with its last reply; do the same.
        setThreads((prev) => mapComments(prev, c.id, () => null).filter((t) => !(t.id === c.parent_id && t.deleted && !t.replies?.length)))
      }
      setTotal((n) => Math.max(0, n - 1))
      refreshCommentSummary(songId)
    } catch (err) {
      showAppToast(err instanceof Error ? err.message : 'Could not delete the comment.', { tone: 'error' })
    }
  }

  const showAllReplies = async (thread: SongComment): Promise<void> => {
    setOpen((prev) => new Set(prev).add(thread.id))
    if ((thread.replies?.length ?? 0) >= (thread.reply_count ?? 0)) return
    try {
      const { results } = await getCommentReplies(thread.id)
      setThreads((prev) => prev.map((t) => (t.id === thread.id ? { ...t, replies: results, reply_count: results.length } : t)))
    } catch (err) {
      showAppToast(err instanceof Error ? err.message : 'Could not load the replies.', { tone: 'error' })
    }
  }

  const startReply = (c: SongComment): void => {
    const threadId = c.parent_id ?? c.id
    // Replying to a reply starts with their name, since the thread is flat.
    const mention = c.parent_id && c.author && c.author.id !== account?.id ? `@${c.author.display_name} ` : ''
    setReplyTo({ threadId, answering: c.id, mention })
    setOpen((prev) => new Set(prev).add(threadId))
  }

  const seek = (ms: number): void => {
    void playSongAt(songId, ms).catch((err) => showAppToast(err instanceof Error ? err.message : 'Could not play the song.', { tone: 'error' }))
  }

  const openProfile = IS_FLOAT_WINDOW ? undefined : (userId: number): void => {
    onLeave?.()
    useStore.getState().openPublicProfile(userId)
  }

  const timeChip = !timed ? undefined : stamp != null ? (
    <span className="flex items-center gap-1 h-6 pl-2 pr-1 rounded-full bg-[var(--fill)] text-accent text-[11px] font-semibold tabular-nums">
      <Clock size={11} /> at {formatCommentTime(stamp)}
      <button
        type="button"
        onClick={() => setStampOff(true)}
        className="w-4 h-4 flex items-center justify-center rounded-full text-text-muted hover:text-text-primary"
        title="Post without a time"
        aria-label="Post without a time"
      >
        <X size={10} />
      </button>
    </span>
  ) : (
    <button
      type="button"
      onClick={() => { setStampOff(false); setStampMs(Math.round(getAudioCurrentTime() * 1000)) }}
      className="flex items-center gap-1 h-6 px-2 rounded-full text-text-muted hover:text-text-primary text-[11px] transition-colors"
      title="Pin the comment to this moment in the song"
    >
      <Clock size={11} /> Add time
    </button>
  )

  return (
    <section ref={rootRef} className={className} aria-label="Comments">
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest text-text-muted select-none">
          <MessageCircle size={11} /> Comments{total > 0 && <span className="tabular-nums normal-case tracking-normal">· {total}</span>}
        </p>
        {count > 1 && (
          <GlassSegmented ariaLabel="Sort comments" value={sort} onChange={setSort} options={SORTS} />
        )}
      </div>

      {signedIn ? (
        <div className="flex gap-2.5 mb-2">
          {me && <PersonAvatar person={me} size={28} className="mt-0.5" />}
          <div className="flex-1 min-w-0">
            <Composer
              placeholder={timed ? 'Comment on this moment…' : 'Add a comment…'}
              onSubmit={(text) => post(text, null)}
              onFocus={(empty) => {
                // A fresh comment takes the playhead; one being written keeps its time.
                if (timed && (empty || stampMs == null)) setStampMs(Math.round(getAudioCurrentTime() * 1000))
              }}
              accessory={timeChip}
            />
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => useStore.getState().setShowUserAuth(true)}
          className="mb-2 w-full flex items-center justify-center gap-2 h-9 rounded-full bg-[var(--fill)] hover:bg-[var(--fill-strong)] text-text-primary text-xs font-semibold transition-colors"
        >
          <LogIn size={13} /> Sign in to comment
        </button>
      )}

      {loading ? (
        <div className="flex justify-center py-4 text-text-muted"><Loader2 size={16} className="animate-spin" /></div>
      ) : error && threads.length === 0 ? (
        <p className="text-text-muted text-xs py-2">{error}</p>
      ) : threads.length === 0 ? (
        <p className="text-text-muted text-xs py-2">No comments yet. Be the first.</p>
      ) : (
        <div className="divide-y divide-[var(--border)]">
          {threads.map((t) => {
            const replies = t.replies ?? []
            const expanded = open.has(t.id)
            const replyCount = Math.max(t.reply_count ?? 0, replies.length)
            return (
              <div key={t.id} className="py-0.5">
                <CommentRow
                  comment={t} signedIn={signedIn} isReply={false} highlight={highlight === t.id}
                  onLike={like} onReply={startReply} onEdit={edit} onDelete={remove} onOpenProfile={openProfile} onSeek={seek}
                />
                {(replyCount > 0 || replyTo?.threadId === t.id) && (
                  <div className="pl-[38px]">
                    {replyCount > 0 && !expanded && (
                      <button
                        type="button"
                        onClick={() => void showAllReplies(t)}
                        className="text-[11px] font-medium text-text-secondary hover:text-text-primary pb-1.5 transition-colors"
                      >
                        View {replyCount} {replyCount === 1 ? 'reply' : 'replies'}
                      </button>
                    )}
                    {expanded && (
                      <>
                        {replies.map((r) => (
                          <CommentRow
                            key={r.id} comment={r} signedIn={signedIn} isReply highlight={highlight === r.id}
                            onLike={like} onReply={startReply} onEdit={edit} onDelete={remove} onOpenProfile={openProfile} onSeek={seek}
                          />
                        ))}
                        {replyCount > replies.length && (
                          <button
                            type="button"
                            onClick={() => void showAllReplies(t)}
                            className="text-[11px] font-medium text-text-secondary hover:text-text-primary pb-1.5 transition-colors"
                          >
                            View {replyCount - replies.length} more
                          </button>
                        )}
                        {replyCount > 0 && replyTo?.threadId !== t.id && (
                          <button
                            type="button"
                            onClick={() => setOpen((prev) => { const n = new Set(prev); n.delete(t.id); return n })}
                            className="block text-[11px] text-text-muted hover:text-text-primary pb-1.5 transition-colors"
                          >
                            Hide replies
                          </button>
                        )}
                      </>
                    )}
                    {replyTo?.threadId === t.id && signedIn && (
                      <div className="pb-2">
                        <Composer
                          key={`${replyTo.answering}:${replyTo.mention}`}
                          compact
                          autoFocus
                          initial={replyTo.mention}
                          placeholder={`Reply to ${t.author?.display_name ?? 'this thread'}…`}
                          busyLabel="Reply"
                          onCancel={() => setReplyTo(null)}
                          onSubmit={async (text) => {
                            const { answering } = replyTo
                            setReplyTo(null)
                            const ok = await post(text, t.id, answering)
                            // Bring the text back so a failed reply isn't lost.
                            if (!ok) setReplyTo({ threadId: t.id, answering, mention: text })
                            return ok
                          }}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {!loading && threads.length > 0 && (
        <LoadMoreSentinel hasMore={hasMore} loading={loadingMore} onVisible={() => void loadMore()} margin={200} />
      )}
    </section>
  )
}
