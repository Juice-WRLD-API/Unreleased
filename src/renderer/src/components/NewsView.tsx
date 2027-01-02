import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useIsMobile } from '../hooks/useIsMobile'
import { BackButton } from './mobile/NavBar'
import {
  ChevronLeft, Newspaper, RefreshCw, AlertCircle, Plus, Settings2,
  Pencil, Trash2, Star, Paperclip, Download, Bell, BellOff, ArrowDownWideNarrow, ArrowUpWideNarrow,
  Share2,
  Link2,
  Check,
} from 'lucide-react'
import { useStorePick } from '../store/useStore'
import { newsShareUrl } from '../lib/platform'
import { showAppToast } from '../lib/appToast'
import {
  fetchNews, peekNews, fetchChannels, fetchNewsItem, deleteNewsItem, isImageAttachment, isAudioAttachment,
  buildNewsAttachmentStreamUrl, ensureHttpsMediaUrl,
  ALL_CHANNEL, DEFAULT_NEWS_CHANNEL, NEWS_CHANNELS,
  type NewsItem, type NewsChannel, type NewsAttachment, type NewsSort,
} from '../lib/newsApi'
import { isSubscribed, setSubscribed, ensureNotifyPermission } from '../lib/newsNotifications'
import { errorMessage } from '../lib/format'
import { hasChatAccess } from '../lib/chatAccess'
import { PageHeader } from './PageHeader'
import NewsComposeModal from './NewsComposeModal'
import NewsChannelsModal from './NewsChannelsModal'
import NewsContextMenu, { type NewsMenuState } from './NewsContextMenu'
import { lazyOverlay } from '../lib/lazyView'
import ChangesFeedPanel from './ChangesFeedPanel'
import Markdown from './Markdown'
import { LazyImg } from './LazyImg'
import { GlassSegmented } from './GlassSegmented'
import { glassPillButton, glassToolButton } from './glassControls'
import { dayText } from '../lib/dateText'
import { askFirst } from '../lib/askFirst'
import { useKept } from '../hooks/useKept'
import { usePageBack } from '../hooks/usePageBack'

// Staff-only (it pulls in the chat store) - fetched when opened.
const ShareNewsModal = lazyOverlay(() => import('./chat/ShareNewsModal'))

type NewsMode = 'news' | 'feed'

// Post URLs are /news/<id> so an open article can be shared/refreshed/bookmarked.
function postIdFromPath(pathname: string): number | null {
  const m = pathname.match(/^\/news\/(\d+)$/)
  return m ? Number(m[1]) : null
}

function formatDate(iso: string): string {
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  return dayText(d)
}

// Crude markdown -> plain text for the summary fallback below: strips the
// syntax that would otherwise show up as literal symbols (headings,
// emphasis, links, code, bullets) and collapses all whitespace to single
// spaces so it reads as one flowing blurb regardless of the source's line
// breaks. Dashes and underscores inside words ("two-factor") stay.
function stripMarkdown(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:#+|>|[-+*])\s+/gm, ' ')
    .replace(/[*`]|~~|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// A changelog post opens by repeating its own title ("## [2.6.0] — 2026-10-27",
// "Changes since 2.5.46:"), which says nothing on a card that already shows both.
const isPreamble = (line: string): boolean =>
  !line.trim() || /^#+\s*\[?v?\.?\d+(\.\d+)+/i.test(line) || /^changes since\b.*:?$/i.test(line.trim())

function bodyLines(item: NewsItem): string[] {
  const lines = (item.body || '').replace(/```[\s\S]*?```/g, ' ').split(/\r?\n/)
  while (lines.length && isPreamble(lines[0])) lines.shift()
  return lines
}

// Falls back to a snippet of the body when no summary was written - the
// composer no longer requires one.
function displaySummary(item: NewsItem): string {
  const trimmed = item.summary?.trim()
  return trimmed || stripMarkdown(bodyLines(item).join('\n'))
}

type ExcerptLine = { kind: 'heading' | 'item' | 'text'; tag?: string; text: string }
const CHANGE_TAG = /^\*\*(New|Improve|Improved|Fix|Fixed|Change|Changed|Remove|Removed|Add|Added)\*\*\s*/i

/** The first lines of a post, kept as lines: a card without a picture has the
 *  room, and a changelog run together into one sentence is unreadable. */
function excerptLines(item: NewsItem, max: number): ExcerptLine[] {
  const out: ExcerptLine[] = []
  for (const raw of bodyLines(item)) {
    if (out.length >= max) break
    const heading = /^\s*#+\s/.test(raw)
    const bullet = /^\s*[-*+]\s+/.exec(raw)
    const rest = bullet ? raw.slice(bullet[0].length) : raw
    const tag = bullet ? CHANGE_TAG.exec(rest)?.[1] : undefined
    const text = stripMarkdown(tag ? rest.replace(CHANGE_TAG, '') : rest)
    if (text) out.push({ kind: heading ? 'heading' : bullet ? 'item' : 'text', tag, text })
  }
  return out
}

function humanSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

// ─── Cards ────────────────────────────────────────────────────────────────────

function CategoryTag({ label }: { label: string }) {
  return (
    <span className="inline-block text-[10px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded bg-accent/15 text-accent border border-accent/25">
      {label}
    </span>
  )
}

// Edit/delete cluster, shown on hover for editors on desktop; always visible on
// mobile since touch has no hover state. Rendered as a sibling of the card's
// clickable button (never nested - a button can't contain buttons).
function ManageActions({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) {
  const isMobile = useIsMobile()
  return (
    <div className={`absolute top-2 right-2 flex items-center gap-1 transition-opacity ${isMobile ? '' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'}`}>
      <button onClick={onEdit} title="Edit" aria-label="Edit post" className="p-1.5 rounded-lg bg-black/60 text-white hover:bg-black/80 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"><Pencil size={13} /></button>
      <button onClick={onDelete} title="Delete" aria-label="Delete post" className="p-1.5 rounded-lg bg-black/60 text-white hover:bg-red-600 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"><Trash2 size={13} /></button>
    </div>
  )
}

interface CardProps {
  item: NewsItem
  onOpen: (item: NewsItem) => void
  canManage: boolean
  onEdit: (item: NewsItem) => void
  onDelete: (item: NewsItem) => void
  onContextMenu: (item: NewsItem, e: React.MouseEvent) => void
}

function FeaturedCard({ item, onOpen, canManage, onEdit, onDelete, onContextMenu }: CardProps) {
  return (
    <div className="relative group">
      <button
        onClick={() => onOpen(item)}
        onContextMenu={(e) => { e.preventDefault(); onContextMenu(item, e) }}
        className="glass-pane glass-press w-full text-left rounded-2xl overflow-hidden block cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
      >
        {item.image_url ? (
          <div className="relative aspect-[16/7] w-full overflow-hidden bg-[var(--fill)]">
            <LazyImg
              src={ensureHttpsMediaUrl(item.image_url) ?? undefined}
              alt=""
              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 p-5">
              <div className="flex items-center gap-2 mb-2 flex-wrap">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-white drop-shadow"><Star size={11} className="fill-current text-accent" /> Featured</span>
                {item.category && <CategoryTag label={item.category} />}
                <span className="text-xs text-white/80 drop-shadow">{formatDate(item.published_at)}</span>
              </div>
              <h2 className="text-white text-xl font-bold leading-snug mb-1.5 drop-shadow-sm">{item.title}</h2>
              <p className="text-sm text-white/85 leading-relaxed line-clamp-2 drop-shadow-sm">{displaySummary(item)}</p>
            </div>
          </div>
        ) : (
          <div className="p-5">
            <div className="flex items-center gap-2 mb-2 flex-wrap">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-accent"><Star size={11} className="fill-current" /> Featured</span>
              {item.category && <CategoryTag label={item.category} />}
              <span className="text-xs text-text-muted">{formatDate(item.published_at)}</span>
            </div>
            <h2 className="text-text-primary text-lg font-bold leading-snug mb-1.5">{item.title}</h2>
            <p className="text-sm text-text-secondary leading-relaxed line-clamp-3">{displaySummary(item)}</p>
          </div>
        )}
      </button>
      {canManage && <ManageActions onEdit={() => onEdit(item)} onDelete={() => onDelete(item)} />}
    </div>
  )
}

function CardExcerpt({ lines }: { lines: ExcerptLine[] }) {
  return (
    // As tall as a picture and its text beside it in the row, then it fades.
    <div className="news-excerpt mt-1 max-h-[244px] overflow-hidden space-y-1.5 text-xs text-text-secondary leading-relaxed">
      {lines.map((l, i) => l.kind === 'heading' ? (
        <p key={i} className="pt-1 text-[11px] font-semibold text-text-muted">{l.text}</p>
      ) : l.kind === 'item' ? (
        <div key={i} className="flex gap-2">
          {l.tag
            ? <span className="shrink-0 min-w-[46px] text-[11px] leading-[19.5px] font-semibold text-accent">{l.tag}</span>
            : <span aria-hidden="true" className="shrink-0 mt-[7px] w-1 h-1 rounded-full bg-[var(--text-muted)]" />}
          <span className={`min-w-0 ${lines.length > 4 ? 'line-clamp-2' : 'line-clamp-4'}`}>{l.text}</span>
        </div>
      ) : <p key={i} className="line-clamp-4">{l.text}</p>)}
    </div>
  )
}

function NewsCard({ item, onOpen, canManage, onEdit, onDelete, onContextMenu }: CardProps) {
  const lines = item.image_url ? [] : excerptLines(item, 9)
  return (
    <div className="relative group h-full">
      <button
        onClick={() => onOpen(item)}
        onContextMenu={(e) => { e.preventDefault(); onContextMenu(item, e) }}
        className="glass-pane glass-press w-full h-full text-left flex flex-col rounded-2xl overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
      >
        {item.image_url && (
          <div className="w-full aspect-[16/9] shrink-0 overflow-hidden bg-[var(--fill)]">
            <LazyImg
              src={ensureHttpsMediaUrl(item.image_url) ?? undefined}
              alt=""
              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
            />
          </div>
        )}
        <div className={`min-w-0 flex-1 p-3.5 ${item.image_url ? 'pr-12' : ''}`}>
          <div className="flex items-center gap-2 mb-1.5 flex-wrap">
            {item.category && <CategoryTag label={item.category} />}
            <span className="text-xs text-text-muted">{formatDate(item.published_at)}</span>
            {item.attachments.length > 0 && (
              <span className="inline-flex items-center gap-0.5 text-xs text-text-muted"><Paperclip size={11} />{item.attachments.length}</span>
            )}
          </div>
          <h3 className="text-text-primary text-sm font-semibold leading-snug mb-1 line-clamp-2">{item.title}</h3>
          {lines.length > 1
            ? <CardExcerpt lines={lines} />
            : <p className={`text-xs text-text-secondary leading-relaxed ${item.image_url ? 'line-clamp-2' : 'line-clamp-6'}`}>{displaySummary(item)}</p>}
        </div>
      </button>
      {canManage && <ManageActions onEdit={() => onEdit(item)} onDelete={() => onDelete(item)} />}
    </div>
  )
}

// ─── States ───────────────────────────────────────────────────────────────────

function SkeletonCard() {
  return (
    <div className="glass-pane rounded-2xl overflow-hidden animate-pulse">
      <div className="w-full aspect-[16/9] bg-[var(--fill)]" />
      <div className="space-y-2 p-3.5">
        <div className="h-3 w-20 rounded bg-[var(--fill)]" />
        <div className="h-4 w-3/4 rounded bg-[var(--fill)]" />
        <div className="h-3 w-full rounded bg-[var(--fill)]" />
        <div className="h-3 w-2/3 rounded bg-[var(--fill)]" />
      </div>
    </div>
  )
}

function EmptyState({ canManage, onCompose }: { canManage: boolean; onCompose: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-24 px-6">
      <div className="glass-pane w-16 h-16 rounded-2xl flex items-center justify-center mb-4">
        <Newspaper size={28} className="text-text-muted" />
      </div>
      <h2 className="text-text-primary font-semibold mb-1">No news here yet</h2>
      <p className="text-sm text-text-muted max-w-sm">
        Announcements, releases and leaks will show up here. Check back soon.
      </p>
      {canManage && (
        <button
          onClick={onCompose}
          className="mt-4 inline-flex items-center gap-1.5 h-10 md:h-9 px-4 rounded-full text-sm font-semibold bg-accent text-white hover:opacity-90 transition-opacity cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          <Plus size={15} /> Write the first post
        </button>
      )}
    </div>
  )
}

// ─── Attachments ──────────────────────────────────────────────────────────────

function AudioAttachment({ attachment }: { attachment: NewsAttachment }) {
  const [broken, setBroken] = useState(false)
  return (
    <div className="glass-pane rounded-xl overflow-hidden">
      <div className="flex items-center gap-3 px-3 py-2.5">
        <Paperclip size={15} className="text-text-muted shrink-0" />
        <span className="text-sm text-text-primary truncate flex-1">{attachment.name}</span>
        <span className="text-xs text-text-muted shrink-0">{humanSize(attachment.size)}</span>
        <a
          href={buildNewsAttachmentStreamUrl(attachment, true)}
          download={attachment.name}
          className="text-text-muted hover:text-accent transition-colors shrink-0"
          aria-label={`Download ${attachment.name}`}
        >
          <Download size={15} />
        </a>
      </div>
      <div className="px-3 pb-3">
        {broken ? (
          <div className="h-9 rounded-md bg-[var(--fill)] flex items-center justify-center text-[11px] text-text-muted">
            Preview unavailable
          </div>
        ) : (
          <audio
            controls
            src={buildNewsAttachmentStreamUrl(attachment)}
            preload="metadata"
            onError={() => setBroken(true)}
            className="w-full h-9"
          />
        )}
      </div>
    </div>
  )
}

function AttachmentList({ attachments }: { attachments: NewsAttachment[] }) {
  const images = attachments.filter(isImageAttachment)
  const audio = attachments.filter((a) => !isImageAttachment(a) && isAudioAttachment(a))
  const files = attachments.filter((a) => !isImageAttachment(a) && !isAudioAttachment(a))
  return (
    <div className="mt-6 space-y-4">
      {images.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {images.map((a, i) => (
            <a key={i} href={ensureHttpsMediaUrl(a.url) ?? a.url} target="_blank" rel="noopener noreferrer" className="block rounded-xl overflow-hidden bg-[var(--fill)] hover:opacity-90 transition-opacity cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50">
              <LazyImg src={ensureHttpsMediaUrl(a.url) ?? undefined} alt={a.name} className="w-full aspect-square object-cover" />
            </a>
          ))}
        </div>
      )}
      {audio.length > 0 && (
        <div className="space-y-2">
          {audio.map((a, i) => (
            <AudioAttachment key={i} attachment={a} />
          ))}
        </div>
      )}
      {files.length > 0 && (
        <div className="space-y-1.5">
          {files.map((a, i) => (
            <a
              key={i}
              href={buildNewsAttachmentStreamUrl(a, true)}
              download={a.name}
              target="_blank"
              rel="noopener noreferrer"
              className="glass-pane glass-press flex items-center gap-3 rounded-xl px-3 py-2.5 group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <Paperclip size={15} className="text-text-muted shrink-0" />
              <span className="text-sm text-text-primary truncate flex-1">{a.name}</span>
              <span className="text-xs text-text-muted shrink-0">{humanSize(a.size)}</span>
              <Download size={15} className="text-text-muted group-hover:text-accent transition-colors shrink-0" />
            </a>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Article detail ───────────────────────────────────────────────────────────

function ArticleDetail({ item, channelLabel, onBack, canManage, onEdit, onDelete, canShareToChat, onShare }: {
  item: NewsItem
  channelLabel: string | null
  onBack: () => void
  canManage: boolean
  onEdit: (item: NewsItem) => void
  onDelete: (item: NewsItem) => void
  canShareToChat: boolean
  onShare: (item: NewsItem) => void
}) {
  const isMobile = useIsMobile()
  const [linkCopied, setLinkCopied] = useState(false)
  const copyLink = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(newsShareUrl(item.id))
      setLinkCopied(true)
      setTimeout(() => setLinkCopied(false), 2500)
    } catch {}
  }
  return (
    <div className="max-w-3xl mx-auto">
      <div className="flex items-center gap-2 mb-4">
        <button
          onClick={onBack}
          className={isMobile ? "inline-flex items-center gap-1 text-body md:text-sm md:tracking-normal text-accent md:text-text-muted hover:text-text-primary max-md:active:opacity-60 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 rounded-lg" : glassPillButton(false)}
        >
          <ChevronLeft size={14} /> Back to news
        </button>
        <div className="ml-auto flex items-center gap-2 flex-wrap justify-end">
          <button onClick={() => void copyLink()} className={glassPillButton(linkCopied)}>{linkCopied ? <Check size={13} /> : <Link2 size={13} />} {linkCopied ? 'Link copied' : 'Copy link'}</button>
          {canShareToChat && (
            <button onClick={() => onShare(item)} className={glassPillButton(false)}><Share2 size={13} /> Share to chat</button>
          )}
          {canManage && (
            <>
              <button onClick={() => onEdit(item)} className={glassPillButton(false)}><Pencil size={13} /> Edit</button>
              <button onClick={() => onDelete(item)} className={`${glassPillButton(false)} hover:!text-red-400`}><Trash2 size={13} /> Delete</button>
            </>
          )}
        </div>
      </div>
      <article data-own-hold className="glass-pane rounded-2xl overflow-hidden">
      {item.image_url && (
        <div className="aspect-[16/7] w-full overflow-hidden bg-[var(--fill)]">
          <img src={ensureHttpsMediaUrl(item.image_url) ?? undefined} alt="" className="w-full h-full object-cover" />
        </div>
      )}
      <div className="p-5 md:p-7">
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        {item.featured && <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-accent"><Star size={11} className="fill-current" /> Featured</span>}
        {channelLabel && <CategoryTag label={channelLabel} />}
        {item.category && <span className="text-xs text-text-muted">{item.category}</span>}
        <span className="text-xs text-text-muted">{formatDate(item.published_at)}</span>
        {item.author && <span className="text-xs text-text-muted">· {item.author}</span>}
      </div>
      <h1 className="text-text-primary text-2xl font-bold leading-tight mb-4">{item.title}</h1>
      <Markdown>{item.body}</Markdown>
      {item.attachments.length > 0 && <AttachmentList attachments={item.attachments} />}
      </div>
      </article>
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function NewsView(): JSX.Element {
  const { goBack, account } = useStorePick('goBack', 'account')
  // News write access is its own role (is_news), separate from is_editor -
  // admins can post regardless. Only admins manage channels.
  const canPost = !!(account?.is_news || account?.is_administrator)
  const canManageChannels = !!account?.is_administrator
  // Who can edit/delete a given post: admins can touch anything; is_news
  // holders only their own. Matches the backend's authorization, so the
  // buttons don't offer an action the API would reject.
  const canManageItem = (item: NewsItem): boolean =>
    !!account && (account.is_administrator || (!!account.is_news && item.author_id != null && item.author_id === account.id))
  const canShareToChat = hasChatAccess(account)

  const [mode, setMode] = useKept<NewsMode>('news.mode', 'news')
  const [channel, setChannel] = useKept<string>('news.channel', DEFAULT_NEWS_CHANNEL)
  const [sort, setSort] = useKept<NewsSort>('news.sort', 'newest')
  const [channels, setChannels] = useState<NewsChannel[]>(NEWS_CHANNELS)
  const [items, setItems] = useState<NewsItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useKept<NewsItem | null>('news.selected', null)

  // Whether the user follows the active channel (drives the bell toggle). "All"
  // isn't subscribable - you follow specific channels.
  const [subscribed, setSubscribedState] = useState(false)

  // Modals
  const [composeOpen, setComposeOpen] = useState(false)
  const [editing, setEditing] = useState<NewsItem | null>(null)
  const [channelsOpen, setChannelsOpen] = useState(false)
  const [sharing, setSharing] = useState<NewsItem | null>(null)
  const [menu, setMenu] = useState<NewsMenuState | null>(null)
  const openMenu = (item: NewsItem, e: React.MouseEvent): void => setMenu({ item, x: e.clientX, y: e.clientY })
  const closeMenu = useCallback(() => setMenu(null), [])

  const loadChannels = useCallback(async () => {
    try {
      const list = await fetchChannels()
      setChannels(list)
    } catch {
      // Keep whatever we have (the static fallback) - a channels fetch failure
      // shouldn't blank out the tab bar.
    }
  }, [])

  // Switching channels quickly can leave an older request landing last; only
  // the newest one may write the list.
  const loadSeq = useRef(0)
  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    // Stale-while-revalidate: show the last cached page for this exact
    // channel+sort instantly (no spinner flash on every channel switch),
    // then let the network response below replace it once it lands.
    const cached = peekNews({ channel, sort })
    if (cached) {
      setItems(cached.results)
      setLoading(false)
    } else {
      setLoading(true)
    }
    setError(null)
    try {
      const res = await fetchNews({ channel, sort })
      if (seq === loadSeq.current) setItems(res.results)
    } catch (err) {
      if (seq === loadSeq.current && !cached) setError(errorMessage(err, 'Failed to load news'))
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
  }, [channel, sort])

  useEffect(() => { loadChannels() }, [loadChannels])

  // Reload whenever the channel changes (and on mount). Close any open article
  // so we don't strand the reader on a story from the previous channel - but
  // not on the very first run, which needs to leave a URL-deep-linked post
  // (see the effect below) alone.
  const didMount = useRef(false)
  useEffect(() => {
    if (didMount.current) closeArticle()
    else didMount.current = true
    load()
  }, [load])

  // Reflect the follow state of whatever channel is active.
  useEffect(() => { setSubscribedState(channel !== ALL_CHANNEL && isSubscribed(channel)) }, [channel])

  // Open a specific post when a notification is clicked (NewsNotifier routes
  // here then dispatches the id). Also honor an id left in sessionStorage if the
  // view mounts after the event fired, or one baked into the URL (deep link /
  // page refresh / shared /news/<id> link).
  useEffect(() => {
    const openById = (id: number): void => {
      fetchNewsItem(id).then((it) => {
        setSelected(it)
        if (postIdFromPath(window.location.pathname) !== it.id) {
          window.history.pushState({}, '', `/news/${it.id}`)
        }
      }).catch(() => undefined)
    }
    const onOpen = (e: Event): void => {
      const id = (e as CustomEvent<number>).detail
      // Already-mounted path: consume the id so a later remount doesn't reopen it.
      try { sessionStorage.removeItem('news:openPostId') } catch {}
      if (typeof id === 'number') openById(id)
    }
    window.addEventListener('news:open', onOpen)
    try {
      const pending = sessionStorage.getItem('news:openPostId')
      if (pending) { sessionStorage.removeItem('news:openPostId'); openById(Number(pending)) }
      else {
        const fromUrl = postIdFromPath(window.location.pathname)
        if (fromUrl != null) openById(fromUrl)
      }
    } catch {}
    return () => window.removeEventListener('news:open', onOpen)
  }, [])

  // Keep the URL and the open article in sync with browser back/forward.
  useEffect(() => {
    const onPopState = (): void => {
      const id = postIdFromPath(window.location.pathname)
      if (id == null) { setSelected(null); return }
      fetchNewsItem(id).then(setSelected).catch(() => undefined)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  // An article opens at its top, and closing it goes back to where the list was.
  const scrollerRef = useRef<HTMLDivElement>(null)
  const listTop = useRef(0)
  const [fromList, setFromList] = useKept('news.fromList', false)
  const shownId = useRef(selected?.id)
  useLayoutEffect(() => {
    if (shownId.current === selected?.id) return
    shownId.current = selected?.id
    if (scrollerRef.current) scrollerRef.current.scrollTop = selected ? 0 : listTop.current
  }, [selected])

  // Push/pop /news/<id> as an article opens and closes, so the URL always
  // reflects what's on screen and a post can be shared or reloaded directly.
  const openItem = (item: NewsItem): void => {
    if (!selected) listTop.current = scrollerRef.current?.scrollTop ?? 0
    setFromList(true)
    setSelected(item)
    if (postIdFromPath(window.location.pathname) !== item.id) {
      window.history.pushState({}, '', `/news/${item.id}`)
    }
  }
  const closeArticle = (): void => {
    setSelected(null)
    setFromList(false)
    if (postIdFromPath(window.location.pathname) != null) {
      window.history.pushState({}, '', '/news')
    }
  }

  // An article opened from elsewhere (Home, a notice) goes straight back there.
  usePageBack('news', closeArticle, !!selected && fromList)
  const mobile = useIsMobile()

  const toggleSubscribe = async (): Promise<void> => {
    if (channel === ALL_CHANNEL) return
    const next = !subscribed
    if (next) await ensureNotifyPermission() // ask on the first follow; harmless if already granted/denied
    setSubscribed(channel, next)
    setSubscribedState(next)
  }

  const channelLabel = (id: string): string | null => channels.find((c) => c.id === id)?.label ?? null

  const openEdit = (item: NewsItem): void => { setEditing(item); setComposeOpen(true) }
  const openNew = (): void => { setEditing(null); setComposeOpen(true) }

  const handleDelete = async (item: NewsItem): Promise<void> => {
    if (!(await askFirst({ title: `Delete “${item.title}”?`, text: 'This can’t be undone.', action: 'Delete', danger: true }))) return
    try {
      await deleteNewsItem(item.id)
      setItems((prev) => prev.filter((i) => i.id !== item.id))
      if (selected?.id === item.id) closeArticle()
    } catch (err) {
      // A toast: setError swaps the whole list for an error screen.
      showAppToast(errorMessage(err, 'Failed to delete'), { tone: 'error' })
    }
  }

  const handleSaved = (saved: NewsItem): void => {
    setComposeOpen(false)
    setEditing(null)
    // Merge the saved item in place (edit) or drop it on top (new). A full
    // reload also picks up server-side fields (author, hosted attachment urls).
    setSelected((s) => (s?.id === saved.id ? saved : s))
    load()
  }

  const featured = items.find((i) => i.featured) ?? null
  const rest = items.filter((i) => i !== featured)

  const tabs: NewsChannel[] = [{ id: ALL_CHANNEL, label: 'All' }, ...channels]

  const actions = mode === 'news' && (
    <>
      {channel !== ALL_CHANNEL && (
        <button
          onClick={toggleSubscribe}
          title={subscribed ? `Following - notify me of new ${channelLabel(channel) ?? ''} posts` : 'Follow for notifications'}
          aria-label={subscribed ? 'Unfollow channel' : 'Follow channel for notifications'}
          aria-pressed={subscribed}
          className={glassToolButton(subscribed)}
        >
          {subscribed ? <Bell size={16} /> : <BellOff size={16} />}
        </button>
      )}
      {canManageChannels && (
        <button
          onClick={() => setChannelsOpen(true)}
          title="Manage channels"
          aria-label="Manage channels"
          className={glassToolButton(false)}
        >
          <Settings2 size={16} />
        </button>
      )}
      <button
        onClick={() => setSort((s) => (s === 'newest' ? 'oldest' : 'newest'))}
        title={sort === 'newest' ? 'Newest first - switch to oldest' : 'Oldest first - switch to newest'}
        aria-label={sort === 'newest' ? 'Sort: newest first, switch to oldest' : 'Sort: oldest first, switch to newest'}
        className={glassPillButton(false)}
      >
        {sort === 'newest' ? <ArrowDownWideNarrow size={15} /> : <ArrowUpWideNarrow size={15} />}
        <span className="text-xs hidden sm:inline">{sort === 'newest' ? 'Newest' : 'Oldest'}</span>
      </button>
      <button
        onClick={load}
        disabled={loading}
        title="Refresh"
        aria-label="Refresh news"
        className={glassToolButton(false)}
      >
        <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
      </button>
      {canPost && (
        <button
          onClick={openNew}
          className="ml-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-semibold bg-accent text-white hover:opacity-90 max-md:active:opacity-80 transition-opacity cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          <Plus size={15} /> New post
        </button>
      )}
    </>
  )

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex-shrink-0 px-4 md:px-6 pt-1 md:pt-6 pb-0 md:pb-3 border-b border-[var(--separator)] md:border-b-0">
        {/* As wide as the stories, so the two line up on a wide window. */}
        <div className="max-w-6xl mx-auto">
        {/* Phones: the round glass back button every pushed mobile page uses. */}
        {mobile ? (
          <div className="flex items-center gap-2 mb-3">
            <BackButton onClick={() => goBack()} />
            <h1 className="text-title2 text-text-primary">News</h1>
            {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
          </div>
        ) : (
          <PageHeader
            view="news"
            title="News"
            className="mb-4"
            onBack={() => goBack()}
            actions={actions}
          />
        )}
        {/* Phones keep the segmented control and channel chips; desktop
            uses the glass pill tabs. */}
        <div className="md:hidden">
        {/* Primary tabs */}
        {/* Phones: an iOS segmented control; desktop keeps its tab buttons. */}
        <div className="flex gap-1 mb-3 md:mb-1 p-0.5 md:p-0 rounded-full md:rounded-none bg-[var(--fill)] md:bg-transparent">
          {(['news', 'feed'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              aria-pressed={mode === m}
              className={`flex-1 md:flex-none h-8 md:h-auto px-3 md:py-1.5 text-footnote md:text-sm md:tracking-normal font-semibold rounded-full md:rounded-lg border-0 md:border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                mode === m
                  ? 'bg-[var(--control-thumb)] text-text-primary shadow-[0_3px_8px_rgb(0_0_0/0.12)] md:shadow-none md:bg-[var(--surface-raised)] md:text-accent md:border-[var(--border)]'
                  : 'border-transparent text-text-secondary md:text-text-muted hover:text-text-primary'
              }`}
            >
              {m === 'news' ? 'News' : 'Feed'}
            </button>
          ))}
        </div>
        {/* Channels - phones get chips, the selected one inverted (as in the
            Tracker); desktop keeps its underline tabs. */}
        {mode === 'news' && (
        <div className="flex gap-2 md:gap-1 overflow-x-auto scrollbar-none pb-3 md:pb-0 -mx-4 px-4 md:mx-0 md:px-0">
          {tabs.map((ch) => (
            <button
              key={ch.id}
              onClick={() => setChannel(ch.id)}
              aria-pressed={channel === ch.id}
              className={`flex-shrink-0 h-8 md:h-auto px-3.5 md:px-4 md:py-2 rounded-full md:rounded-none text-subhead md:text-sm md:tracking-normal font-medium transition-colors md:border-b-2 md:-mb-px cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                channel === ch.id
                  ? 'bg-text-primary text-surface md:bg-transparent md:text-accent md:border-accent'
                  : 'bg-[var(--fill)] text-text-primary md:bg-transparent md:text-text-muted md:border-transparent hover:text-text-primary'
              }`}
            >
              {ch.label}
            </button>
          ))}
        </div>
        )}
        </div>
        <div className="hidden md:flex items-center gap-2 min-w-0">
          <GlassSegmented
            ariaLabel="News or feed"
            className="shrink-0"
            value={mode}
            onChange={setMode}
            options={[{ value: 'news', label: 'News' }, { value: 'feed', label: 'Feed' }]}
          />
          {mode === 'news' && (
            <GlassSegmented
              ariaLabel="Channel"
              className="min-w-0"
              value={channel}
              onChange={setChannel}
              options={tabs.map((ch) => ({ value: ch.id, label: ch.label }))}
            />
          )}
        </div>
        </div>
      </div>

      {/* Content */}
      <div ref={scrollerRef} className="flex-1 overflow-y-auto p-4 md:px-6 md:pt-3 pb-player">
        {mode === 'feed' ? (
          <ChangesFeedPanel />
        ) : selected ? (
          <ArticleDetail
            item={selected}
            channelLabel={channelLabel(selected.channel)}
            onBack={closeArticle}
            canManage={canManageItem(selected)}
            onEdit={openEdit}
            onDelete={handleDelete}
            canShareToChat={canShareToChat}
            onShare={setSharing}
          />
        ) : (
          <div className="max-w-6xl mx-auto">
            {loading ? (
              <div className="space-y-4">
                <div className="glass-pane rounded-2xl aspect-[16/7] w-full animate-pulse" />
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                  {Array.from({ length: 6 }).map((_, i) => <SkeletonCard key={i} />)}
                </div>
              </div>
            ) : error ? (
              <div className="flex flex-col items-center justify-center text-center py-24 px-6">
                <AlertCircle size={28} className="text-red-400 mb-3" />
                <p className="text-sm text-text-secondary mb-4">{error}</p>
                <button
                  onClick={load}
                  className={glassPillButton(false)}
                >
                  Try again
                </button>
              </div>
            ) : items.length === 0 ? (
              <EmptyState canManage={canPost} onCompose={openNew} />
            ) : (
              <div className="space-y-5">
                {featured && <FeaturedCard item={featured} onOpen={openItem} canManage={canManageItem(featured)} onEdit={openEdit} onDelete={handleDelete} onContextMenu={openMenu} />}
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                  {rest.map((item) => (
                    <NewsCard key={item.id} item={item} onOpen={openItem} canManage={canManageItem(item)} onEdit={openEdit} onDelete={handleDelete} onContextMenu={openMenu} />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {composeOpen && (
        <NewsComposeModal
          channels={channels}
          initialChannel={channel === ALL_CHANNEL ? undefined : channel}
          editing={editing}
          onClose={() => { setComposeOpen(false); setEditing(null) }}
          onSaved={handleSaved}
        />
      )}
      {channelsOpen && (
        <NewsChannelsModal
          channels={channels}
          onClose={() => setChannelsOpen(false)}
          onChanged={loadChannels}
        />
      )}
      {menu && (
        <NewsContextMenu
          state={menu}
          onClose={closeMenu}
          onOpen={() => openItem(menu.item)}
          onShare={canShareToChat ? () => setSharing(menu.item) : undefined}
          onEdit={canManageItem(menu.item) ? () => openEdit(menu.item) : undefined}
          onDelete={canManageItem(menu.item) ? () => { void handleDelete(menu.item) } : undefined}
        />
      )}
      {sharing && <ShareNewsModal item={sharing} onClose={() => setSharing(null)} />}
    </div>
  )
}
