// Layout for the admin review queues: a centered feed of cards on the
// ambient backdrop. Each card carries its whole submission (player, diff,
// previews, notes) and its own Approve / Reject, so a queue reads the same
// with two items as with two hundred, with no half-empty detail pane.
//
// One card is open at a time (useQueueOpen). It opens on the first card,
// moves to the next one when the open card is reviewed out of the list, and
// stays shut once the reviewer closes it. j / k step through the cards.
// Reviews go through useReviewQueue, so that happens on the click and not when
// the server answers.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { AlertCircle, CheckCircle, ChevronDown, Inbox, Loader2, RefreshCw, RotateCcw, Search, X as XIcon, XCircle } from 'lucide-react'
import { GlassSegmented, SegCount } from './GlassSegmented'
import { GLASS_SEARCH, GLASS_SEARCH_WRAP, glassToolButton } from './glassControls'
import { useListMotion } from '../hooks/useListMotion'
import { STATUS_STYLE } from './adminShared'
import { QueueMenusProvider, useQueueMenus, type UserMenuItems } from './queueMenus'
import { SkeletonRows } from './Skeletons'

// ── Open card ────────────────────────────────────────────────────────────────

/** Which card of `items` is open. Returns the id and a setter; null closes. */
export function useQueueOpen<T>(items: T[], idOf: (t: T) => number): [number | null, (id: number | null) => void] {
  const [openId, setOpenId] = useState<number | null>(null)
  const closedByUser = useRef(false)
  const lastIndex = useRef(0)
  const lastLength = useRef(items.length)
  const itemsRef = useRef(items)
  itemsRef.current = items

  useEffect(() => {
    const shrank = items.length < lastLength.current
    lastLength.current = items.length
    setOpenId(prev => {
      if (prev != null) {
        const i = items.findIndex(t => idOf(t) === prev)
        if (i !== -1) { lastIndex.current = i; return prev }
        // Reviewed out of the list: open the card that took its place. Any
        // other change (a new filter, a refresh) starts from the top.
        const next = shrank ? items[Math.min(lastIndex.current, items.length - 1)] : items[0]
        return next ? idOf(next) : null
      }
      if (closedByUser.current) return null
      lastIndex.current = 0
      return items[0] ? idOf(items[0]) : null
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- idOf is a field accessor, stable in meaning
  }, [items])

  const set = useCallback((id: number | null) => {
    closedByUser.current = id == null
    if (id != null) lastIndex.current = Math.max(0, itemsRef.current.findIndex(t => idOf(t) === id))
    setOpenId(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return [openId, set]
}

/** j / k move the open card through `ids` and bring it into view. Ignored
 *  while typing, and while the queue is hidden (a kept-mounted tab). */
export function useQueueKeys(ids: number[], openId: number | null, setOpen: (id: number | null) => void, rootRef: React.RefObject<HTMLElement>): void {
  const state = useRef({ ids, openId })
  state.current = { ids, openId }
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'j' && e.key !== 'k') return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      const root = rootRef.current
      if (!root || !root.getClientRects().length) return
      const { ids: list, openId: cur } = state.current
      if (!list.length) return
      const i = cur == null ? -1 : list.indexOf(cur)
      const next = list[Math.min(list.length - 1, Math.max(0, i + (e.key === 'j' ? 1 : -1)))]
      if (next == null || next === cur) return
      e.preventDefault()
      setOpen(next)
      requestAnimationFrame(() => {
        root.querySelector(`[data-queue-card="${next}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setOpen, rootRef])
}

// ── Page ─────────────────────────────────────────────────────────────────────

/** A queue's page: title row, toolbar, then the feed, in a centered column.
 *  Also holds the song and user menus its cards open (queueMenus.tsx). */
export function QueuePage({ title, description, actions, toolbar, wide = false, children, scrollRef, userMenuItems }: {
  title: string
  description?: ReactNode
  actions?: ReactNode
  toolbar?: ReactNode
  /** Room for side-by-side diffs and previews. */
  wide?: boolean
  children: ReactNode
  scrollRef?: React.Ref<HTMLDivElement>
  /** Extra rows for the menu on a person's name. */
  userMenuItems?: UserMenuItems
}): JSX.Element {
  return (
    <QueueMenusProvider userMenuItems={userMenuItems}>
    <div ref={scrollRef} data-queue-page className="h-full overflow-y-auto">
      <div className={`mx-auto w-full ${wide ? 'max-w-4xl' : 'max-w-3xl'} px-5 md:px-8 pt-6 pb-12`}>
        <header className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-[22px] font-bold tracking-tight text-text-primary leading-tight">{title}</h1>
            {description && <p className="mt-1 text-xs text-text-muted leading-relaxed">{description}</p>}
          </div>
          {actions && <div className="shrink-0 flex items-center gap-2">{actions}</div>}
        </header>
        {toolbar && <div className="mt-4 flex flex-wrap items-center gap-2">{toolbar}</div>}
        <div className="mt-5">{children}</div>
      </div>
    </div>
    </QueueMenusProvider>
  )
}

export function RefreshButton({ onClick, loading }: { onClick: () => void; loading?: boolean }): JSX.Element {
  return (
    <button onClick={onClick} disabled={loading} title="Refresh" aria-label="Refresh" className={glassToolButton(false)}>
      <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
    </button>
  )
}

/** Status filter for a queue: Pending / Approved / … with optional counts. */
export function QueueFilter<T extends string>({ options, value, onChange }: {
  options: { id: T; label: string; count?: number }[]
  value: T
  onChange: (v: T) => void
}): JSX.Element {
  return (
    <GlassSegmented
      ariaLabel="Filter"
      value={value}
      onChange={onChange}
      // GlassSegmented keys by value; '' (All) is a valid value.
      options={options.map(o => ({ value: o.id, label: <SegCount label={o.label} count={o.count} /> }))}
    />
  )
}

/** Search over the rows already loaded (the status filter decides what loads). */
export function QueueSearchField({ value, onChange, placeholder, matches, total }: {
  value: string
  onChange: (v: string) => void
  placeholder: string
  matches: number
  total: number
}): JSX.Element {
  return (
    <div className={`${GLASS_SEARCH_WRAP} flex-1 min-w-[12rem]`}>
      <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
      <input
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => { if (e.key === 'Escape' && value) { e.stopPropagation(); onChange('') } }}
        placeholder={placeholder}
        spellCheck={false}
        className={`${GLASS_SEARCH} pl-9 ${value ? 'pr-20' : 'pr-4'}`}
      />
      {value && (
        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
          <span className="text-[10px] tabular-nums text-text-muted">{matches}/{total}</span>
          <button onClick={() => onChange('')} title="Clear search" className="p-1 rounded-full text-text-muted hover:text-text-primary">
            <XIcon size={12} />
          </button>
        </div>
      )}
    </div>
  )
}

// ── Feed ─────────────────────────────────────────────────────────────────────

/** The card list. Cards slide into the gap a reviewed card leaves. */
export function QueueList({ children, loading, listRef }: { children: ReactNode; loading?: boolean; listRef?: React.RefObject<HTMLDivElement> }): JSX.Element {
  const own = useRef<HTMLDivElement>(null)
  const ref = listRef ?? own
  useListMotion(ref, {
    enter: [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
    exit: [{ opacity: 0, transform: 'scale(0.98)' }],
  })
  return (
    <div ref={ref} className={`relative flex flex-col gap-3 transition-opacity duration-300 ${loading ? 'opacity-50 pointer-events-none' : ''}`}>
      {children}
    </div>
  )
}

/** On while the console's own error is up: its queues can't tell "empty" from "didn't load". */
export const QueueFailed = createContext(false)

export function QueueEmpty({ title, hint, loading, failed }: { title: string; hint?: string; loading?: boolean; failed?: boolean }): JSX.Element | null {
  const consoleFailed = useContext(QueueFailed)
  if (loading !== undefined && !loading && (failed || consoleFailed)) return null
  if (loading) return <SkeletonRows count={6} height={84} className="space-y-3" />
  return (
    <div className="glass-pane rounded-2xl flex flex-col items-center justify-center gap-2 py-14 px-6 text-center">
      <span className="w-11 h-11 rounded-full bg-[var(--fill)] flex items-center justify-center text-text-muted"><Inbox size={20} /></span>
      <p className="text-sm font-semibold text-text-primary">{title}</p>
      {hint && <p className="text-xs text-text-muted max-w-xs">{hint}</p>}
    </div>
  )
}

export function QueueError({ message }: { message: string }): JSX.Element {
  return (
    <div className="mb-3 flex items-start gap-2 px-4 py-3 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 text-xs">
      <AlertCircle size={13} className="shrink-0 mt-0.5" /> {message}
    </div>
  )
}

export function LoadMore({ left, step, loading, onClick }: { left: number; step: number; loading?: boolean; onClick: () => void }): JSX.Element | null {
  if (left <= 0) return null
  return (
    <button onClick={onClick} disabled={loading}
      className="mt-3 w-full h-10 rounded-2xl glass-pane glass-press text-xs font-semibold text-accent disabled:opacity-60">
      {loading ? 'Loading…' : `Show ${Math.min(left, step)} more · ${left} left`}
    </button>
  )
}

/** A heading between groups of cards (the song-edit queue's "by user" sort). */
export function QueueGroupHeader({ flipKey, label, children }: { flipKey: string; label: ReactNode; children?: ReactNode }): JSX.Element {
  return (
    <div data-flip-key={flipKey} className="flex items-center gap-2 pt-3 first:pt-0 px-1">
      <span className="flex-1 min-w-0 truncate text-[11px] font-bold uppercase tracking-widest text-text-muted">{label}</span>
      {children}
    </div>
  )
}

// ── Card ─────────────────────────────────────────────────────────────────────

export function StatusDot({ status, label = false }: { status: string; label?: boolean }): JSX.Element {
  const s = STATUS_STYLE[status]
  return (
    <span className={`inline-flex items-center gap-1 ${label ? `${s?.text ?? 'text-text-muted'} font-semibold capitalize` : ''}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${s?.dot ?? 'bg-text-muted'}`} />
      {label && status}
    </span>
  )
}

/** One submission. The header is the toggle; `children` render only when open.
 *  Keep buttons out of `eyebrow`, `title` and `meta` (they sit inside the
 *  header button); put them in the open body. UserName is the exception. */
export function QueueCard({ id, open, onToggle, status, showStatus, leading, eyebrow, title, mono = false, meta, summary, muted = false, songId, onContextMenu, children }: {
  id: number | string
  open: boolean
  onToggle: () => void
  status?: string
  /** Spell the status out (mixed-status lists); otherwise only its dot shows. */
  showStatus?: boolean
  leading?: ReactNode
  eyebrow?: ReactNode
  title: ReactNode
  /** File paths: monospace, wrapped to two lines instead of truncated. */
  mono?: boolean
  meta?: ReactNode
  /** Shown under the title while the card is closed. */
  summary?: ReactNode
  /** Already handled: drawn a little quieter. */
  muted?: boolean
  /** The song the card is about: right-click on the header opens its menu. */
  songId?: number | null
  /** Right-click on the header, when it isn't simply a song's menu. */
  onContextMenu?: (e: ReactMouseEvent) => void
  children?: ReactNode
}): JSX.Element {
  const menus = useQueueMenus()
  const onMenu = onContextMenu ?? (menus && songId ? (e: ReactMouseEvent) => menus.openSong(songId, e) : undefined)
  return (
    <article data-flip-key={id} data-queue-card={id} data-open={open || undefined}
      className={`glass-pane rounded-2xl transition-opacity duration-300 ${muted && !open ? 'opacity-70 hover:opacity-100' : ''}`}>
      <button type="button" onClick={onToggle} aria-expanded={open}
        onContextMenu={onMenu ? e => { e.preventDefault(); onMenu(e) } : undefined}
        className="w-full flex items-start gap-3.5 p-4 text-left rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50">
        {leading}
        <div className="min-w-0 flex-1">
          {(status || eyebrow) && (
            <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap text-[11px] text-text-muted">
              {status && <StatusDot status={status} label={showStatus} />}
              {eyebrow}
            </div>
          )}
          <h3 className={`mt-0.5 text-text-primary font-semibold leading-snug ${mono ? 'font-mono text-[13px] break-all line-clamp-2' : 'text-[15px] truncate'}`}>
            {title}
          </h3>
          {meta && <div className="mt-1 flex items-center gap-x-3 gap-y-0.5 flex-wrap text-[11px] text-text-muted">{meta}</div>}
          {summary && !open && <div className="mt-2">{summary}</div>}
        </div>
        <ChevronDown size={16} className={`shrink-0 mt-1 text-text-muted control-motion ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-4 pb-4 animate-disclosure-in">
          <div className="border-t border-[var(--border)] pt-4 space-y-4">{children}</div>
        </div>
      )}
    </article>
  )
}

/** Square art or icon at the start of a card. */
export function CardThumb({ children, size = 'md' }: { children: ReactNode; size?: 'sm' | 'md' }): JSX.Element {
  return (
    <div className={`shrink-0 ${size === 'sm' ? 'w-10 h-10' : 'w-12 h-12'} rounded-xl overflow-hidden bg-[var(--fill)] flex items-center justify-center text-text-muted`}>
      {children}
    </div>
  )
}

/** Small uppercase label above a block in an open card. */
export function CardLabel({ children }: { children: ReactNode }): JSX.Element {
  return <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-text-muted mb-1.5">{children}</p>
}

/** A note someone left: the submitter's, or the reviewer's. */
export function NoteQuote({ who, children }: { who: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <div className="rounded-xl bg-[var(--fill)] px-3.5 py-2.5">
      <p className="text-[10px] font-semibold text-text-muted mb-0.5">{who}</p>
      <p className="text-xs text-text-secondary leading-relaxed whitespace-pre-wrap break-words">{children}</p>
    </div>
  )
}

/** Chips for the side actions of an open card (Play, History, Show in Files…). */
export function CardChip({ onClick, songId, title, active, disabled, children }: {
  onClick: () => void
  /** A chip that stands for a song: right-click opens its menu. */
  songId?: number | null
  title?: string
  active?: boolean
  disabled?: boolean
  children: ReactNode
}): JSX.Element {
  const menus = useQueueMenus()
  return (
    <button onClick={onClick} title={title} disabled={disabled}
      onContextMenu={menus && songId ? e => menus.openSong(songId, e) : undefined}
      className={`inline-flex items-center gap-1.5 max-w-full h-8 px-3 rounded-full text-[11px] font-medium transition-colors disabled:opacity-40 ${
        active ? 'bg-accent/15 text-accent' : 'bg-[var(--fill)] text-text-secondary hover:bg-[var(--fill-strong)] hover:text-text-primary'
      }`}>
      {children}
    </button>
  )
}

const FIELD = 'w-full rounded-xl bg-[var(--fill)] px-3.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-accent/40'

/** Note box plus Reject / Approve at the foot of a pending card. */
export function ReviewBar({ note, onNote, notePlaceholder = 'Review note (optional)', multiline = false, busy, onApprove, onReject, approveLabel = 'Approve', rejectLabel = 'Reject', approveTitle, extra, blocked }: {
  note: string
  onNote: (v: string) => void
  notePlaceholder?: string
  multiline?: boolean
  busy: boolean
  /** Omit to leave out the button (a reviewer who may only deny). */
  onApprove?: () => void
  onReject?: () => void
  approveLabel?: string
  rejectLabel?: string
  approveTitle?: string
  /** More buttons before Reject (bulk actions). */
  extra?: ReactNode
  /** Why Approve is unavailable, shown above the bar. */
  blocked?: string | null
}): JSX.Element {
  return (
    <div className="space-y-2.5">
      {blocked && <p className="text-xs text-amber-400 flex items-center gap-1.5"><AlertCircle size={12} />{blocked}</p>}
      {multiline ? (
        <textarea value={note} onChange={e => onNote(e.target.value)} rows={2} placeholder={notePlaceholder}
          className={`${FIELD} py-2.5 resize-none`} />
      ) : (
        <input value={note} onChange={e => onNote(e.target.value)} placeholder={notePlaceholder}
          className={`${FIELD} h-9`} />
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {busy ? <Loader2 size={16} className="animate-spin text-text-muted mr-2" /> : (
          <>
            {extra}
            {onReject && (
              <button onClick={onReject}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs font-semibold transition-colors">
                <XCircle size={14} /> {rejectLabel}
              </button>
            )}
            {onApprove && (
              <button onClick={onApprove} title={approveTitle}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-semibold transition-colors">
                <CheckCircle size={14} /> {approveLabel}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/** Secondary pill in a ReviewBar's `extra` (Accept all, Deny all…). */
export function BulkButton({ tone, onClick, children }: { tone: 'approve' | 'reject'; onClick: () => void; children: ReactNode }): JSX.Element {
  return (
    <button onClick={onClick}
      className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-xs font-medium transition-colors ${
        tone === 'approve' ? 'text-emerald-400 hover:bg-emerald-500/10' : 'text-red-400 hover:bg-red-500/10'
      }`}>
      {children}
    </button>
  )
}

/** Take back an approval (or reopen a resolved report). */
export function ReverseButton({ onClick, busy, label = 'Reverse', title }: { onClick: () => void; busy: boolean; label?: string; title?: string }): JSX.Element {
  return (
    <div className="flex justify-end">
      <button onClick={onClick} disabled={busy} title={title}
        className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[var(--fill)] hover:bg-[var(--fill-strong)] text-text-secondary hover:text-amber-400 text-xs font-semibold transition-colors disabled:opacity-40">
        {busy ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />} {label}
      </button>
    </div>
  )
}

/** "by X · reviewed by Y 2h ago" for the foot of a handled card. */
export function ReviewedLine({ reviewer, when }: { reviewer?: string | null; when?: string | null }): JSX.Element | null {
  if (!reviewer) return null
  return <p className="text-[11px] text-text-muted">Reviewed by <span className="text-text-secondary font-medium">{reviewer}</span>{when ? ` · ${when}` : ''}</p>
}

// ── Tool pages ───────────────────────────────────────────────────────────────
// The non-queue sections (Stats, Channels, Eras, Beta…) use the same page and
// glass panes, with these fields and pill buttons inside the panes.

/** Text input inside a glass pane. */
export const ADMIN_FIELD = 'w-full h-9 rounded-xl bg-[var(--fill)] px-3.5 text-xs text-text-primary placeholder:text-text-muted outline-none focus:ring-1 focus:ring-accent/40'
/** Textarea inside a glass pane. */
export const ADMIN_AREA = 'w-full rounded-xl bg-[var(--fill)] px-3.5 py-2.5 text-xs text-text-primary placeholder:text-text-muted outline-none focus:ring-1 focus:ring-accent/40 resize-y'
const PILL = 'inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-full text-xs font-semibold transition-colors disabled:opacity-40 disabled:pointer-events-none shrink-0'
export const ADMIN_BTN = {
  primary: `${PILL} bg-accent text-white hover:opacity-90`,
  quiet: `${PILL} bg-[var(--fill)] text-text-secondary hover:bg-[var(--fill-strong)] hover:text-text-primary`,
  danger: `${PILL} bg-red-500/10 text-red-400 hover:bg-red-500/20`,
  good: `${PILL} bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20`,
}
/** Small round icon button inside a pane (move, delete…). */
export const ADMIN_ICON_BTN = 'shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-[var(--fill)] transition-colors disabled:opacity-30 disabled:pointer-events-none'

/** A heading over a group of panes on a tool page. */
export function PageSection({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <section className="space-y-2.5">
      <div className="flex items-center gap-2 px-1 min-h-[24px]">
        <h2 className="flex-1 min-w-0 truncate text-[11px] font-bold uppercase tracking-widest text-text-muted">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  )
}

/** A glass pane holding a form or a list on a tool page. */
export function Pane({ children, className = '', list = false }: { children: ReactNode; className?: string; list?: boolean }): JSX.Element {
  return (
    <div className={`glass-pane rounded-2xl ${list ? 'divide-y divide-[var(--border)] overflow-hidden' : 'p-4 space-y-3'} ${className}`}>
      {children}
    </div>
  )
}

/** A labelled field in a pane. */
export function PaneField({ label, children }: { label: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <label className="block">
      <span className="block text-[11px] font-semibold text-text-muted mb-1.5">{label}</span>
      {children}
    </label>
  )
}
