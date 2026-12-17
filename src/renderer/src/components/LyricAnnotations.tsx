import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Clock, Loader2, LogIn, MessageSquareQuote, Pencil, ThumbsUp, Trash2, X } from 'lucide-react'
import { useStore, IS_FLOAT_WINDOW } from '../store/useStore'
import { canPropose, isTrusted } from '../lib/userApi'
import { ANNOTATION_MAX_CHARS, ANNOTATION_MAX_SPAN, type LyricAnnotation } from '../lib/annotationsApi'
import { cleanLyricLine, lyricLinesOf, placeAnnotations } from '../lib/annotationAnchors'
import { commentAge } from '../lib/songCommentsApi'
import { showAppToast } from '../lib/appToast'
import { lyricLineOfTarget, openLyricLineMenu } from '../lib/lyricLineMenu'
import {
  removeAnnotation, saveAnnotation, toggleAnnotationVote, useSongAnnotations, writeAnnotation,
} from '../hooks/useSongAnnotations'
import { PersonAvatar } from './PlaylistCollaborators'
import Markdown from './Markdown'

// Lyric annotations (docs/32-lyric-annotations.md): community notes on lyric
// lines. Annotated lines carry a dotted underline in the lyrics views; tapping
// one opens its notes in a popover. Notes are written from the song page's
// lyrics. The popover portals to <body>: the lyrics views sit inside glass
// panes, whose backdrop-filter would pin a fixed child (AGENTS.md §8).

/** Dotted accent underline for an annotated line (dashed while it waits for review). */
export function annotatedLineStyle(notes: LyricAnnotation[] | undefined): React.CSSProperties | undefined {
  if (!notes?.length) return undefined
  const live = notes.some((n) => n.status === 'approved')
  return {
    textDecorationLine: 'underline',
    textDecorationStyle: live ? 'dotted' : 'dashed',
    textDecorationColor: 'color-mix(in srgb, var(--accent) 70%, transparent)',
    textDecorationThickness: '2px',
    textUnderlineOffset: '0.22em',
  }
}

/** The small button at the end of a note's first line. */
export function AnnotationMarker({ notes, onOpen, size = 13 }: {
  notes: LyricAnnotation[]
  onOpen: (rect: DOMRect) => void
  size?: number
}): JSX.Element {
  const pending = notes.every((n) => n.status !== 'approved')
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onOpen(e.currentTarget.getBoundingClientRect()) }}
      title={pending ? 'Your note (waiting for review)' : notes.length > 1 ? `${notes.length} notes` : 'Read the note'}
      aria-label="Show annotation"
      className={`inline-flex items-center justify-center align-middle ml-1.5 rounded-full transition-colors ${pending ? 'text-text-muted hover:text-text-primary' : 'text-accent hover:text-text-primary'}`}
      style={{ width: size + 10, height: size + 10, background: 'var(--fill)' }}
    >
      <MessageSquareQuote size={size} />
    </button>
  )
}

/** WRLD's note button, shown only on the line being sung. It is drawn on every
 *  annotated line and faded out on the rest, so it eases in with the line
 *  instead of popping; absolutely placed after the words, so it takes no room
 *  and never moves a line's wrapping or the list's centering. */
export function SungLineNote({ notes, active, size }: {
  notes: LyricAnnotation[]
  active: boolean
  size: number
}): JSX.Element | null {
  const [rect, setRect] = useState<DOMRect | null>(null)
  if (!notes.length) return null
  return (
    <>
      <span
        aria-hidden={!active}
        className="absolute transition-opacity duration-[400ms] ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:transition-none"
        style={{ opacity: active ? 1 : 0, pointerEvents: active ? 'auto' : 'none', textShadow: 'none' }}
      >
        <AnnotationMarker notes={notes} size={size} onOpen={setRect} />
      </span>
      {rect && <AnnotationPopover notes={notes} anchor={rect} onClose={() => setRect(null)} />}
    </>
  )
}

// ── Popover ──────────────────────────────────────────────────────────────────

const POP_WIDTH = 340
const GAP = 8

export function AnnotationPopover({ notes, anchor, onClose }: {
  notes: LyricAnnotation[]
  anchor: DOMRect
  onClose: () => void
}): JSX.Element | null {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const [shown, setShown] = useState(false)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const h = el.offsetHeight
    const vw = window.innerWidth
    const vh = window.innerHeight
    const w = el.offsetWidth
    const left = Math.max(GAP, Math.min(anchor.left + anchor.width / 2 - w / 2, vw - w - GAP))
    const below = anchor.bottom + GAP
    const top = below + h <= vh - GAP ? below : Math.max(GAP, anchor.top - GAP - h)
    setPos({ left, top })
  }, [anchor, notes.length])

  useEffect(() => {
    const raf = requestAnimationFrame(() => setShown(true))
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') closeRef.current() }
    const onDown = (e: PointerEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    // Next tick, so the click that opened it doesn't close it.
    const t = setTimeout(() => window.addEventListener('pointerdown', onDown), 0)
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(t)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [])

  if (!notes.length) return null
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label="Lyric annotation"
      className="fixed z-[180] rounded-2xl glass-thick glass-specular p-3 max-h-[60vh] overflow-y-auto motion-reduce:transition-none"
      style={{
        width: `min(${POP_WIDTH}px, calc(100vw - ${GAP * 2}px))`,
        left: pos?.left ?? -9999,
        top: pos?.top ?? -9999,
        opacity: shown && pos ? 1 : 0,
        transform: shown && pos ? 'none' : 'translateY(4px)',
        transition: 'opacity 0.2s cubic-bezier(0.4,0,0.2,1), transform 0.2s cubic-bezier(0.4,0,0.2,1)',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-start gap-2 mb-2">
        <p className="flex-1 min-w-0 text-[11px] text-text-muted italic whitespace-pre-line line-clamp-4">{notes[0].anchor_text}</p>
        <button onClick={onClose} aria-label="Close" className="shrink-0 p-1 -m-1 rounded-full text-text-muted hover:text-text-primary">
          <X size={14} />
        </button>
      </div>
      <div className="space-y-3">
        {notes.map((n) => <AnnotationCard key={n.id} note={n} onGone={notes.length === 1 ? onClose : undefined} />)}
      </div>
    </div>,
    document.body,
  )
}

function StatusLine({ note }: { note: LyricAnnotation }): JSX.Element | null {
  if (note.status === 'approved') return null
  if (note.status === 'pending') {
    return <p className="flex items-center gap-1 text-[11px] text-text-muted mb-1.5"><Clock size={11} /> Waiting for review. Only you can see it.</p>
  }
  return (
    <p className="text-[11px] text-red-400 mb-1.5">
      Not approved{note.review_note ? `: ${note.review_note}` : '.'} Edit it to send it again.
    </p>
  )
}

export function AnnotationCard({ note, onGone }: { note: LyricAnnotation; onGone?: () => void }): JSX.Element {
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const account = useStore((s) => s.account)

  const remove = async (): Promise<void> => {
    if (!window.confirm('Delete this note?')) return
    setBusy(true)
    try {
      await removeAnnotation(note)
      onGone?.()
    } catch (err) {
      showAppToast(err instanceof Error ? err.message : 'Could not delete the note.', { tone: 'error' })
      setBusy(false)
    }
  }

  if (editing) {
    return (
      <AnnotationForm
        initial={note.body}
        submitLabel={isTrusted(account) ? 'Save' : 'Save and send for review'}
        onCancel={() => setEditing(false)}
        onSubmit={async (body) => { await saveAnnotation(note, body); setEditing(false) }}
      />
    )
  }

  return (
    <div className={note.status === 'approved' ? '' : 'opacity-90'}>
      <StatusLine note={note} />
      <div className="text-sm"><Markdown>{note.body}</Markdown></div>
      <div className="flex items-center gap-2 mt-2">
        {note.author && <PersonAvatar person={note.author} size={18} />}
        <span className="text-[11px] text-text-muted truncate min-w-0 flex-1">
          {note.author?.display_name ?? 'Someone'} · {commentAge(note.created_at)}{note.edited_at ? ' · edited' : ''}
        </span>
        {note.status === 'approved' && (
          <button
            onClick={() => {
              if (!account) { useStore.getState().setShowUserAuth(true); return }
              if (note.can_vote) toggleAnnotationVote(note)
            }}
            disabled={!!account && !note.can_vote}
            title={note.is_mine ? 'Your note' : note.voted ? 'Take back your vote' : 'Helpful'}
            className={`flex items-center gap-1 h-6 px-2 rounded-full text-[11px] font-semibold transition-colors ${note.voted ? 'bg-accent/20 text-accent' : 'bg-[var(--fill)] text-text-secondary hover:bg-[var(--fill-strong)]'} disabled:opacity-60 disabled:cursor-default`}
          >
            <ThumbsUp size={11} fill={note.voted ? 'currentColor' : 'none'} /> {note.upvotes}
          </button>
        )}
        {note.can_edit && (
          <button onClick={() => setEditing(true)} title="Edit" className="p-1 rounded-full text-text-muted hover:text-text-primary"><Pencil size={12} /></button>
        )}
        {note.can_delete && (
          <button onClick={() => void remove()} disabled={busy} title="Delete" className="p-1 rounded-full text-text-muted hover:text-red-400">
            {busy ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
          </button>
        )}
      </div>
    </div>
  )
}

// ── Form ─────────────────────────────────────────────────────────────────────

export function AnnotationForm({ initial = '', quote, submitLabel, onSubmit, onCancel }: {
  initial?: string
  quote?: string
  submitLabel: string
  onSubmit: (body: string) => Promise<void>
  onCancel: () => void
}): JSX.Element {
  const [body, setBody] = useState(initial)
  const [busy, setBusy] = useState(false)
  const left = ANNOTATION_MAX_CHARS - body.length
  const ready = body.trim().length > 0 && left >= 0 && body.trim() !== initial.trim()

  const submit = async (): Promise<void> => {
    if (!ready || busy) return
    setBusy(true)
    try {
      await onSubmit(body.trim())
    } catch (err) {
      showAppToast(err instanceof Error ? err.message : 'Could not save the note.', { tone: 'error' })
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2">
      {quote && <p className="text-xs text-text-muted italic whitespace-pre-line border-l-2 border-accent/50 pl-2.5">{quote}</p>}
      <textarea
        autoFocus
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void submit() }
          if (e.key === 'Escape') { e.stopPropagation(); onCancel() }
        }}
        rows={4}
        placeholder="What does it mean, or what does it reference? **bold**, *italic* and links work."
        className="w-full resize-y rounded-xl bg-[var(--fill)] px-3 py-2 text-sm text-text-primary placeholder:text-text-muted outline-none focus:ring-1 focus:ring-accent/50"
      />
      <div className="flex items-center gap-2">
        <span className={`text-[11px] flex-1 ${left < 0 ? 'text-red-400' : 'text-text-muted'}`}>{left < 200 ? `${left} left` : ''}</span>
        <button onClick={onCancel} className="h-8 px-3 rounded-full text-xs font-semibold text-text-secondary hover:bg-[var(--fill)]">Cancel</button>
        <button
          onClick={() => void submit()}
          disabled={!ready || busy}
          className="h-8 px-3.5 rounded-full text-xs font-semibold bg-accent text-black disabled:opacity-50 flex items-center gap-1.5"
        >
          {busy && <Loader2 size={12} className="animate-spin" />} {submitLabel}
        </button>
      </div>
    </div>
  )
}

// ── Song page lyrics ─────────────────────────────────────────────────────────

const FOLDED_LINES = 12

/** The lyrics on the song page and Song info (SongLyrics in SongDetails):
 *  annotated lines are marked, and Annotate lets anyone signed in pick up to
 *  four lines and write a note on them. */
export function AnnotatedLyrics({ songId, lyrics, syncedLyrics, fold = false, song }: {
  songId: number
  lyrics: string | null | undefined
  syncedLyrics: string | null | undefined
  /** The song's title, artist and cover, for the right-click menu's Share lyrics. */
  song?: { title: string; artist: string; imageUrl: string | null | undefined }
  /** Show the first lines, with a button for the rest. */
  fold?: boolean
}): JSX.Element | null {
  const account = useStore((s) => s.account)
  const { notes } = useSongAnnotations(songId)
  const lines = useMemo(() => lyricLinesOf(lyrics, syncedLyrics), [lyrics, syncedLyrics])
  const placed = useMemo(() => placeAnnotations(lines, notes), [lines, notes])
  const [open, setOpen] = useState<{ notes: LyricAnnotation[]; rect: DOMRect } | null>(null)
  const [picking, setPicking] = useState(false)
  const [sel, setSel] = useState<{ from: number; to: number } | null>(null)
  const [writing, setWriting] = useState(false)
  const [expanded, setExpanded] = useState(false)

  // Keep an open popover's notes current (votes, edits) or close it when they're gone.
  const openNotes = open ? open.notes.map((o) => notes.find((n) => n.id === o.id)).filter((n): n is LyricAnnotation => !!n) : []
  useEffect(() => { if (open && !openNotes.length) setOpen(null) }, [open, openNotes.length])

  if (!lines.some((l) => l.trim())) return null
  const mayWrite = canPropose(account)
  const trusted = isTrusted(account)

  const pick = (i: number): void => {
    if (!lines[i]?.trim()) return
    if (!sel) { setSel({ from: i, to: i }); return }
    const from = Math.min(sel.from, i)
    const to = Math.max(sel.to, i)
    const count = lines.slice(from, to + 1).filter((l) => l.trim()).length
    if (count > ANNOTATION_MAX_SPAN || (i >= sel.from && i <= sel.to)) setSel({ from: i, to: i })
    else setSel({ from, to })
  }
  const selected = sel ? lines.slice(sel.from, sel.to + 1).map(cleanLyricLine).filter(Boolean) : []
  const stopPicking = (): void => { setPicking(false); setSel(null); setWriting(false) }

  const foldable = fold && lines.length > FOLDED_LINES + 3
  const shownLines = foldable && !expanded && !picking ? lines.slice(0, FOLDED_LINES) : lines
  const marked = placed.startOf.size
  const pill = 'shrink-0 flex items-center gap-1.5 h-7 px-3 rounded-full text-xs font-semibold bg-[var(--fill)] hover:bg-[var(--fill-strong)] transition-colors'

  return (
    <div className="cursor-auto">
      <div className="flex items-center gap-2 mb-2">
        <p className="flex-1 min-w-0 text-[11px] text-text-muted select-none">
          {picking
            ? !sel
              ? 'Tap the line you want to explain.'
              : writing ? '' : `${selected.length} of up to ${ANNOTATION_MAX_SPAN} lines picked. Tap another line to extend.`
            : marked > 0 ? `${marked} ${marked === 1 ? 'note' : 'notes'}. Tap an underlined line to read.` : ''}
        </p>
        {picking ? (
          <button onClick={stopPicking} className={`${pill} text-text-secondary`}>{sel ? 'Cancel' : 'Done'}</button>
        ) : account ? (
          mayWrite && (
            <button onClick={() => { setOpen(null); setPicking(true) }} className={`${pill} text-text-primary`}>
              <MessageSquareQuote size={12} /> Annotate
            </button>
          )
        ) : (
          <button onClick={() => useStore.getState().setShowUserAuth(true)} className={`${pill} text-text-secondary`}>
            <LogIn size={12} /> Sign in to annotate
          </button>
        )}
      </div>

      <div
        className={`text-xs leading-6 ${picking ? 'select-none' : ''}`}
        onContextMenu={(e) => {
          // While picking lines, a right-click is just a click elsewhere. A pop-out has no host for the menu's dialogs.
          if (picking || IS_FLOAT_WINDOW) return
          const hit = lyricLineOfTarget(e.target)
          if (!hit) return
          e.preventDefault()
          openLyricLineMenu({
            x: e.clientX,
            y: e.clientY,
            songId,
            title: song?.title ?? '',
            artist: song?.artist ?? '',
            imageUrl: song?.imageUrl,
            rawLyrics: syncedLyrics || lyrics || '',
            lineIndex: hit.index,
          })
        }}
      >
        {shownLines.map((text, i) => {
          if (!text.trim()) return <div key={i} className="h-3" />
          const covering = placed.byLine.get(i)
          const starting = placed.byStart.get(i)
          const isSel = !!sel && i >= sel.from && i <= sel.to
          return (
            <div
              key={i}
              data-lyric-line={i}
              onClick={(e) => {
                if (writing) return
                if (picking) { pick(i); return }
                // Selecting text to copy isn't a tap on the note.
                if (covering && !window.getSelection()?.toString()) setOpen({ notes: covering, rect: e.currentTarget.getBoundingClientRect() })
              }}
              className={`rounded-md px-1.5 -mx-1.5 transition-colors ${isSel ? 'bg-accent/20 text-text-primary' : covering ? 'text-text-primary cursor-pointer hover:bg-[var(--fill)]' : 'text-text-secondary'} ${picking && !writing ? 'cursor-pointer hover:bg-[var(--fill)]' : ''}`}
            >
              <span style={annotatedLineStyle(covering)}>{text}</span>
              {starting && !picking && (
                <AnnotationMarker notes={starting} onOpen={(rect) => setOpen({ notes: starting, rect })} size={11} />
              )}
            </div>
          )
        })}
      </div>
      {foldable && !picking && (
        <button
          onClick={() => setExpanded((v) => !v)}
          className="mt-2 text-accent text-xs font-medium hover:opacity-80 transition-opacity"
        >
          {expanded ? 'Show less' : `Show all lyrics (${lines.length} lines)`}
        </button>
      )}

      {picking && sel && (
        <div className="sticky bottom-0 sticky-dock mt-3 pt-3 pb-1 border-t border-[var(--border)] glass-bar">
          {writing ? (
            <AnnotationForm
              quote={selected.join('\n')}
              submitLabel={trusted ? 'Post' : 'Send for review'}
              onCancel={() => setWriting(false)}
              onSubmit={async (body) => {
                const made = await writeAnnotation(songId, selected, sel.from, body)
                showAppToast(made.status === 'approved' ? 'Note posted.' : 'Sent for review. Only you can see it until it\'s approved.', { tone: 'info' })
                stopPicking()
              }}
            />
          ) : (
            <button onClick={() => setWriting(true)} className="w-full h-9 rounded-full bg-accent text-black text-xs font-bold">
              Write a note on {selected.length === 1 ? 'this line' : `these ${selected.length} lines`}
            </button>
          )}
        </div>
      )}

      {placed.detached.length > 0 && !picking && (
        <DetachedNotes notes={placed.detached} />
      )}

      {open && openNotes.length > 0 && (
        <AnnotationPopover notes={openNotes} anchor={open.rect} onClose={() => setOpen(null)} />
      )}
    </div>
  )
}

function DetachedNotes({ notes }: { notes: LyricAnnotation[] }): JSX.Element {
  const [show, setShow] = useState(false)
  return (
    <div className="mt-3 pt-3 border-t border-[var(--border)]">
      <button onClick={() => setShow((v) => !v)} className="text-xs font-semibold text-text-muted hover:text-text-primary">
        {show ? 'Hide' : 'Show'} {notes.length} {notes.length === 1 ? 'note' : 'notes'} on lines that changed
      </button>
      {show && (
        <div className="mt-2 space-y-4">
          {notes.map((n) => (
            <div key={n.id}>
              <p className="text-[11px] text-text-muted italic whitespace-pre-line border-l-2 border-[var(--border)] pl-2.5 mb-1.5">{n.anchor_text}</p>
              <AnnotationCard note={n} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
