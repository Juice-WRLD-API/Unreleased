import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Clock, Lightbulb, Link2, Loader2, LogIn, MessageSquareQuote, Palette, Pencil, ThumbsUp, Trash2, X } from 'lucide-react'
import { useStore, IS_FLOAT_WINDOW } from '../store/useStore'
import { canPropose, isTrusted } from '../lib/userApi'
import {
  ANNOTATION_MAX_CHARS, ANNOTATION_MAX_COLORS, ANNOTATION_MAX_SPAN, getSimilarAnnotations, type AnnotationColor,
  type LyricAnnotation, type SimilarAnnotations, type SimilarLine, type SimilarMatch, type SimilarNote,
} from '../lib/annotationsApi'
import { openSongPage } from '../lib/songPage'
import { cleanLyricLine, lyricLinesOf, noteColorSpans } from '../lib/annotationAnchors'
import { LYRIC_COLORS, colorOfWord, colorsFromSpans } from '../lib/lyricColors'
import { lyricRuns } from '../lib/lyrics'
import { LyricRunsText } from './WordLyricLine'
import { commentAge } from '../lib/songCommentsApi'
import { showAppToast } from '../lib/appToast'
import { lyricLineOfTarget, openLyricLineMenu } from '../lib/lyricLineMenu'
import {
  currentNotes, placeWithBorrowed, removeAnnotation, saveAnnotation, showsAsNote, toggleAnnotationVote, useSongAnnotations, writeAnnotation,
} from '../hooks/useSongAnnotations'
import { PersonAvatar } from './PlaylistCollaborators'
import { UserName } from './queueMenus'
import { lazyView } from '../lib/lazyView'
import { askFirst } from '../lib/askFirst'

// The markdown reader is big and most sessions never open a note, so it loads
// with the first one. The plain text holds its place meanwhile.
const Markdown = lazyView(() => import('./Markdown'))
const NoteText = ({ children }: { children: string }): JSX.Element => (
  <Suspense fallback={<p className="text-sm text-text-secondary leading-relaxed whitespace-pre-wrap">{children}</p>}><Markdown>{children}</Markdown></Suspense>
)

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
  onOpen: (anchor: Element) => void
  size?: number
}): JSX.Element {
  const pending = notes.every((n) => n.status !== 'approved')
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onOpen(e.currentTarget) }}
      title={notes[0]?.borrowed ? 'Read the note from another song' : pending ? 'Your note (waiting for review)' : notes.length > 1 ? `${notes.length} notes` : 'Read the note'}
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
  const [rect, setRect] = useState<Element | null>(null)
  if (!notes.length) return null
  return (
    <>
      <span
        aria-hidden={!active}
        className="absolute right-0 bottom-0 transition-opacity duration-[400ms] ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:transition-none"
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

/** The popover follows its anchor element (the line or its note button), so it
 *  stays beside the words while a synced list scrolls the line along. */
export function AnnotationPopover({ notes, anchor, onClose }: {
  notes: LyricAnnotation[]
  anchor: Element
  onClose: () => void
}): JSX.Element | null {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const [shown, setShown] = useState(false)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useLayoutEffect(() => {
    let last: { left: number; top: number } | null = null
    const place = (): void => {
      const el = ref.current
      // A line that left the DOM (the list re-rendered) keeps the last spot.
      if (!el || !anchor.isConnected) return
      const a = anchor.getBoundingClientRect()
      const h = el.offsetHeight
      const w = el.offsetWidth
      const vw = window.innerWidth
      const vh = window.innerHeight
      const left = Math.max(GAP, Math.min(a.left + a.width / 2 - w / 2, vw - w - GAP))
      const below = a.bottom + GAP
      const top = below + h <= vh - GAP ? below : Math.max(GAP, a.top - GAP - h)
      if (last && Math.abs(last.left - left) < 0.5 && Math.abs(last.top - top) < 0.5) return
      last = { left, top }
      setPos(last)
    }
    place()
    let raf = 0
    const tick = (): void => { place(); raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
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
  // A line with no note of its own shows the ones that explain it on other songs.
  const own = notes.filter((n) => !n.borrowed)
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
        <p className="flex-1 min-w-0 text-[11px] text-text-muted italic whitespace-pre-line line-clamp-4">{own[0]?.anchor_text ?? notes[0].borrowed?.line}</p>
        <button onClick={onClose} aria-label="Close" className="shrink-0 p-1 -m-1 rounded-full text-text-muted hover:text-text-primary">
          <X size={14} />
        </button>
      </div>
      {own.length ? (
        <>
          <div className="space-y-3">
            {own.map((n) => <AnnotationCard key={n.id} note={n} onGone={own.length === 1 ? onClose : undefined} onLeave={onClose} />)}
          </div>
          <SimilarInOtherSongs lines={own[0].anchor_text.split('\n')} songId={own[0].song_id} onOpenSong={onClose} />
        </>
      ) : <BorrowedNotes notes={notes} onOpenSong={onClose} />}
    </div>,
    document.body,
  )
}

// ── Similar notes ────────────────────────────────────────────────────────────
// Notes on other songs' lines that share a telling phrase with these lines ("R Kelly"), from
// GET /library/annotations/similar/ (docs/32, "Similar notes"). Shown while a note is written, as suggestions,
// and under the notes in the popover, with other songs' lines that have the phrase.

const similarCache = new Map<string, Promise<SimilarAnnotations | null>>()

function loadSimilar(lines: string[], songId: number | undefined, exclude: number | undefined, withLines: boolean): Promise<SimilarAnnotations | null> {
  const key = JSON.stringify([lines, songId ?? 0, exclude ?? 0, withLines])
  let p = similarCache.get(key)
  if (!p) {
    // A server without the endpoint, or any failure, just shows nothing.
    p = getSimilarAnnotations(lines, { songId, exclude, withLines }).catch(() => null)
    similarCache.set(key, p)
    if (similarCache.size > 60) similarCache.delete(similarCache.keys().next().value as string)
  }
  return p
}

/** undefined while loading, null when there is nothing to show. */
function useSimilarAnnotations(lines: string[], songId: number | undefined, exclude: number | undefined, withLines: boolean): SimilarAnnotations | null | undefined {
  const key = lines.map(cleanLyricLine).filter(Boolean).join('\n')
  const [state, setState] = useState<{ key: string; data: SimilarAnnotations | null } | null>(null)
  useEffect(() => {
    if (!key) return
    let live = true
    void loadSimilar(key.split('\n'), songId, exclude, withLines).then((data) => { if (live) setState({ key, data }) })
    return () => { live = false }
  }, [key, songId, exclude, withLines])
  if (!key) return null
  return state?.key === key ? state.data : undefined
}

/** A matched line with its shared phrase picked out. */
function MatchedLine({ match, className = '' }: { match: SimilarMatch; className?: string }): JSX.Element {
  const [a, b] = match.span ?? [0, 0]
  return (
    <p className={`text-[11px] italic text-text-muted ${className}`}>
      {match.span ? (
        <>{match.line.slice(0, a)}<span className="not-italic font-semibold text-accent">{match.line.slice(a, b)}</span>{match.line.slice(b)}</>
      ) : match.line}
    </p>
  )
}

function SongLink({ song, onOpen }: { song: { id: number; name: string } | null | undefined; onOpen?: () => void }): JSX.Element | null {
  if (!song) return null
  return (
    <button
      type="button"
      onClick={() => { openSongPage(song.id); onOpen?.() }}
      title="Open the song's page"
      className="text-[11px] font-semibold text-text-secondary hover:text-text-primary hover:underline truncate min-w-0 text-left"
    >
      {song.name}
    </button>
  )
}

function SimilarNoteRow({ note, onOpenSong, onUse }: { note: SimilarNote; onOpenSong?: () => void; onUse?: (text: string) => void }): JSX.Element {
  const [full, setFull] = useState(false)
  return (
    <div className="space-y-1">
      <div className="flex items-baseline gap-2 min-w-0">
        <SongLink song={note.song} onOpen={onOpenSong} />
        <span className="ml-auto shrink-0 flex items-center gap-1 text-[10px] text-text-muted">
          <ThumbsUp size={9} /> {note.upvotes}
        </span>
      </div>
      <MatchedLine match={note.match} className="line-clamp-2" />
      <button
        type="button"
        onClick={() => setFull((v) => !v)}
        title={full ? 'Show less' : 'Show all'}
        className={`block w-full text-left text-xs text-text-secondary ${full ? '' : 'line-clamp-3'}`}
      >
        <NoteText>{note.body}</NoteText>
      </button>
      <div className="flex items-center gap-2">
        <span className="text-[10px] text-text-muted truncate min-w-0 flex-1">{note.author?.display_name ?? 'Someone'} · {commentAge(note.created_at)}</span>
        {onUse && (
          <button
            type="button"
            onClick={() => onUse(note.body)}
            title="Put this note's text in yours, to build on"
            className="shrink-0 h-6 px-2 rounded-full text-[11px] font-semibold bg-[var(--fill)] hover:bg-[var(--fill-strong)] text-text-secondary"
          >
            Use text
          </button>
        )}
      </div>
    </div>
  )
}

function SimilarLineRow({ line, onOpenSong }: { line: SimilarLine; onOpenSong?: () => void }): JSX.Element {
  return (
    <div className="min-w-0">
      <div className="flex items-baseline gap-1.5 min-w-0">
        <SongLink song={line.song} onOpen={onOpenSong} />
        {line.also > 0 && <span className="shrink-0 text-[10px] text-text-muted">+{line.also} more</span>}
      </div>
      <MatchedLine match={line} className="line-clamp-2" />
    </div>
  )
}

/** Notes on other songs that explain a line with no note of its own. */
export function BorrowedNotes({ notes, onOpenSong }: { notes: LyricAnnotation[]; onOpenSong?: () => void }): JSX.Element {
  return (
    <div className="space-y-3">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold text-text-secondary">
        <Link2 size={11} className="text-accent" /> From {notes.length === 1 ? 'a note' : 'notes'} on {notes.length === 1 ? 'another song' : 'other songs'}
      </p>
      {notes.map((n) => n.borrowed && <SimilarNoteRow key={n.id} note={{ ...n, match: n.borrowed.match }} onOpenSong={onOpenSong} />)}
    </div>
  )
}

const SHOWN_AT_FIRST = 2

/** While writing a note: notes others wrote on lines in other songs with the same phrase. */
function SimilarNotesSuggest({ lines, songId, exclude, onUse }: {
  lines: string[]
  songId: number
  exclude?: number
  onUse: (text: string) => void
}): JSX.Element | null {
  const data = useSimilarAnnotations(lines, songId, exclude, false)
  const [all, setAll] = useState(false)
  if (!data?.notes.length) return null
  const shown = all ? data.notes : data.notes.slice(0, SHOWN_AT_FIRST)
  return (
    <div className="rounded-xl bg-[var(--fill)] px-3 py-2.5 space-y-2">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold text-text-secondary">
        <Lightbulb size={11} className="text-accent" />
        Notes on {data.phrases.length ? <>&ldquo;{data.phrases[0]}&rdquo;{data.phrases.length > 1 ? ' and more' : ''}</> : 'similar lines'} in other songs
      </p>
      <div className={`space-y-3 ${all ? 'max-h-60 overflow-y-auto pr-1' : ''}`}>
        {shown.map((n) => <SimilarNoteRow key={n.id} note={n} onUse={onUse} />)}
      </div>
      {data.notes.length > SHOWN_AT_FIRST && (
        <button type="button" onClick={() => setAll((v) => !v)} className="text-[11px] font-semibold text-accent hover:opacity-80">
          {all ? 'Show fewer' : `Show ${data.notes.length - SHOWN_AT_FIRST} more`}
        </button>
      )}
    </div>
  )
}

/** Under a note: notes and lines in other songs that share a telling phrase with its lines. */
export function SimilarInOtherSongs({ lines, songId, onOpenSong }: { lines: string[]; songId: number; onOpenSong?: () => void }): JSX.Element | null {
  const data = useSimilarAnnotations(lines, songId, undefined, true)
  const [all, setAll] = useState(false)
  if (!data || (!data.notes.length && !data.lines?.length)) return null
  const notes = all ? data.notes : data.notes.slice(0, SHOWN_AT_FIRST)
  const otherLines = data.lines ?? []
  const lineRoom = all ? otherLines.length : Math.max(0, SHOWN_AT_FIRST + 1 - notes.length)
  const shownLines = otherLines.slice(0, lineRoom)
  const hidden = data.notes.length - notes.length + otherLines.length - shownLines.length
  return (
    <div className="mt-3 pt-3 border-t border-[var(--border)] space-y-2.5">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold text-text-secondary">
        <Link2 size={11} className="text-accent" /> Similar in other songs
      </p>
      {notes.map((n) => <SimilarNoteRow key={n.id} note={n} onOpenSong={onOpenSong} />)}
      {shownLines.length > 0 && (
        <div className="space-y-1.5">
          {notes.length > 0 && <p className="text-[10px] uppercase tracking-wide text-text-muted">Lines with no note yet</p>}
          {shownLines.map((l, i) => <SimilarLineRow key={`${l.song.id}:${i}`} line={l} onOpenSong={onOpenSong} />)}
        </div>
      )}
      {(hidden > 0 || all) && (
        <button type="button" onClick={() => setAll((v) => !v)} className="text-[11px] font-semibold text-accent hover:opacity-80">
          {all ? 'Show fewer' : `Show ${hidden} more`}
        </button>
      )}
    </div>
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

export function AnnotationCard({ note, onGone, onLeave }: {
  note: LyricAnnotation
  onGone?: () => void
  /** Called when the author's name opens their profile. */
  onLeave?: () => void
}): JSX.Element {
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const account = useStore((s) => s.account)

  const remove = async (): Promise<void> => {
    if (!(await askFirst({ title: 'Delete this note?', text: 'This can’t be undone.', action: 'Delete', danger: true }))) return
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
        lines={note.anchor_text.split('\n')}
        initial={note.body}
        initialColors={note.colors}
        songId={note.song_id}
        excludeId={note.id}
        submitLabel={isTrusted(account) ? 'Save' : 'Save and send for review'}
        onCancel={() => setEditing(false)}
        onSubmit={async (body, colors) => { await saveAnnotation(note, { body, colors }); setEditing(false) }}
      />
    )
  }

  return (
    <div className={note.status === 'approved' ? '' : 'opacity-90'}>
      <StatusLine note={note} />
      {note.colors?.length ? (
        <div className="mb-1.5">
          <p className="text-[11px] text-text-muted mb-1">{note.body ? 'Colors words:' : 'Only colors words:'}</p>
          <NoteColorPreview note={note} />
        </div>
      ) : null}
      {note.body && <div className="text-sm"><NoteText>{note.body}</NoteText></div>}
      <div className="flex items-center gap-2 mt-2">
        {note.author && <PersonAvatar person={note.author} size={18} />}
        <span className="text-[11px] text-text-muted truncate min-w-0 flex-1">
          <UserName id={note.author?.id} name={note.author?.display_name} fallback="Someone" onOpen={onLeave} /> · {commentAge(note.created_at)}{note.edited_at ? ' · edited' : ''}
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

/** A note's colors by word: `${line}:${word}` (word = its index among the line's words) -> color. */
type WordPaint = Map<string, string>

const wordsOf = (line: string): { text: string; from: number; to: number }[] =>
  [...cleanLyricLine(line).matchAll(/\S+/g)].map((m) => ({ text: m[0], from: m.index ?? 0, to: (m.index ?? 0) + m[0].length }))

/** The word paint a note's stored colors give: a word takes the color on its first letter. */
function paintFromColors(lines: string[], colors: readonly AnnotationColor[] | undefined): WordPaint {
  const paint: WordPaint = new Map()
  lines.forEach((line, li) => {
    const text = cleanLyricLine(line)
    const own = (colors ?? []).filter((c) => c.line === li)
    if (!own.length) return
    const chars = colorsFromSpans(own, text.length)
    wordsOf(line).forEach((w, wi) => {
      const c = colorOfWord(w.text, chars, w.from)
      if (c) paint.set(`${li}:${wi}`, c)
    })
  })
  return paint
}

/** Word paint as the colors the server stores: neighbouring words of one color become one stretch, the space too. */
function colorsFromPaint(lines: string[], paint: WordPaint): AnnotationColor[] {
  const out: AnnotationColor[] = []
  lines.forEach((line, li) => {
    wordsOf(line).forEach((w, wi) => {
      const color = paint.get(`${li}:${wi}`)
      if (!color) return
      const last = out[out.length - 1]
      if (last && last.line === li && last.color === color && last.to === w.from - 1) last.to = w.to
      else out.push({ line: li, from: w.from, to: w.to, color })
    })
  })
  return out
}

const sameColors = (a: readonly AnnotationColor[], b: readonly AnnotationColor[]): boolean =>
  a.length === b.length && a.every((c, i) => c.line === b[i].line && c.from === b[i].from && c.to === b[i].to && c.color === b[i].color)

const SWATCHES = Object.entries(LYRIC_COLORS)

/** Pick a color, then tap words to paint them in it (tap again to clear). */
function WordPainter({ lines, paint, onPaint }: { lines: string[]; paint: WordPaint; onPaint: (next: WordPaint) => void }): JSX.Element {
  const [brush, setBrush] = useState(() => [...paint.values()][0] ?? LYRIC_COLORS.yellow)
  const tap = (key: string): void => {
    const next = new Map(paint)
    if (next.get(key) === brush) next.delete(key)
    else next.set(key, brush)
    onPaint(next)
  }
  const keys = lines.flatMap((line, li) => wordsOf(line).map((_, wi) => `${li}:${wi}`))
  const allBrush = keys.length > 0 && keys.every((k) => paint.get(k) === brush)
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 flex-wrap">
        {SWATCHES.map(([name, hex]) => (
          <button
            key={name}
            type="button"
            title={name}
            aria-label={`Color: ${name}`}
            onClick={() => setBrush(hex)}
            className={`w-5 h-5 rounded-full transition-transform ${brush === hex ? 'ring-2 ring-offset-2 ring-offset-transparent ring-text-primary scale-110' : 'hover:scale-110'}`}
            style={{ background: hex }}
          />
        ))}
        <button
          type="button"
          onClick={() => {
            const next = new Map(paint)
            for (const k of keys) { if (allBrush) next.delete(k); else next.set(k, brush) }
            onPaint(next)
          }}
          className="ml-auto h-6 px-2 rounded-full text-[11px] font-semibold bg-[var(--fill)] hover:bg-[var(--fill-strong)] text-text-secondary"
        >
          {allBrush ? 'Clear all' : 'Every word'}
        </button>
      </div>
      <div className="rounded-xl bg-[var(--fill)] px-3 py-2 space-y-1 text-sm leading-relaxed select-none">
        {lines.map((line, li) => (
          <p key={li}>
            {wordsOf(line).map((w, wi) => {
              const key = `${li}:${wi}`
              const color = paint.get(key)
              return (
                <span key={wi}>
                  {wi > 0 && ' '}
                  <button
                    type="button"
                    onClick={() => tap(key)}
                    className={`rounded px-0.5 -mx-0.5 font-semibold transition-colors ${color ? '' : 'text-text-secondary hover:text-text-primary'} hover:bg-[var(--fill-strong)]`}
                    style={color ? { color } : undefined}
                  >
                    {w.text}
                  </button>
                </span>
              )
            })}
          </p>
        ))}
      </div>
      <p className="text-[11px] text-text-muted">Pick a color, then tap words. Tap a word again to clear it.</p>
    </div>
  )
}

/** A note's colored words, as the lyrics will show them. */
export function NoteColorPreview({ note }: { note: Pick<LyricAnnotation, 'anchor_text' | 'colors'> }): JSX.Element | null {
  if (!note.colors?.length) return null
  const lines = note.anchor_text.split('\n')
  return (
    <div className="text-xs italic space-y-0.5 border-l-2 border-[var(--border)] pl-2.5">
      {lines.map((line, li) => {
        const own = note.colors!.filter((c) => c.line === li)
        if (!own.length) return null
        return <p key={li} className="text-text-muted"><LyricRunsText runs={lyricRuns(line, own)} /></p>
      })}
    </div>
  )
}

export function AnnotationForm({ lines, initial = '', initialColors, quote, songId, excludeId, submitLabel, onSubmit, onCancel }: {
  /** The note's lines, for coloring words. */
  lines: string[]
  initial?: string
  /** The song the lines are from: with it, notes on similar lines in other songs are suggested. */
  songId?: number
  /** A note being edited, left out of the suggestions. */
  excludeId?: number
  initialColors?: AnnotationColor[]
  quote?: string
  submitLabel: string
  onSubmit: (body: string, colors: AnnotationColor[]) => Promise<void>
  onCancel: () => void
}): JSX.Element {
  const [body, setBody] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [paint, setPaint] = useState<WordPaint>(() => paintFromColors(lines, initialColors))
  const [coloring, setColoring] = useState(() => !!initialColors?.length)
  const colors = useMemo(() => colorsFromPaint(lines, paint), [lines, paint])
  const left = ANNOTATION_MAX_CHARS - body.length
  const changed = body.trim() !== initial.trim() || !sameColors(colors, initialColors ?? [])
  const ready = (body.trim().length > 0 || colors.length > 0) && left >= 0 && colors.length <= ANNOTATION_MAX_COLORS && changed

  const submit = async (): Promise<void> => {
    if (!ready || busy) return
    setBusy(true)
    try {
      await onSubmit(body.trim(), colors)
    } catch (err) {
      showAppToast(err instanceof Error ? err.message : 'Could not save the note.', { tone: 'error' })
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2">
      {quote && !coloring && <p className="text-xs text-text-muted italic whitespace-pre-line border-l-2 border-accent/50 pl-2.5">{quote}</p>}
      {coloring && <WordPainter lines={lines} paint={paint} onPaint={setPaint} />}
      <textarea
        autoFocus={!coloring}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void submit() }
          if (e.key === 'Escape') { e.stopPropagation(); onCancel() }
        }}
        rows={coloring ? 2 : 4}
        placeholder={coloring
          ? 'Say why, if you like (optional when you color words).'
          : 'What does it mean, or what does it reference? **bold**, *italic* and links work.'}
        className="w-full resize-y rounded-xl bg-[var(--fill)] px-3 py-2 text-sm text-text-primary placeholder:text-text-muted outline-none focus:ring-1 focus:ring-accent/50"
      />
      <div className="flex items-center gap-2">
        {!coloring && (
          <button
            type="button"
            onClick={() => setColoring(true)}
            className="h-8 px-3 rounded-full text-xs font-semibold text-text-secondary hover:bg-[var(--fill)] flex items-center gap-1.5"
          >
            <Palette size={12} /> Color words
          </button>
        )}
        <span className={`text-[11px] flex-1 ${left < 0 || colors.length > ANNOTATION_MAX_COLORS ? 'text-red-400' : 'text-text-muted'}`}>
          {colors.length > ANNOTATION_MAX_COLORS ? `At most ${ANNOTATION_MAX_COLORS} colored stretches.` : left < 200 ? `${left} left` : ''}
        </span>
        <button onClick={onCancel} className="h-8 px-3 rounded-full text-xs font-semibold text-text-secondary hover:bg-[var(--fill)]">Cancel</button>
        <button
          onClick={() => void submit()}
          disabled={!ready || busy}
          className="h-8 px-3.5 rounded-full text-xs font-semibold bg-accent text-black disabled:opacity-50 flex items-center gap-1.5"
        >
          {busy && <Loader2 size={12} className="animate-spin" />} {submitLabel}
        </button>
      </div>
      {songId != null && (
        <SimilarNotesSuggest
          lines={lines}
          songId={songId}
          exclude={excludeId}
          onUse={(text) => setBody((b) => (b.trim() ? `${b.trimEnd()}\n\n${text}` : text))}
        />
      )}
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
  const { notes, borrowed } = useSongAnnotations(songId)
  const lines = useMemo(() => lyricLinesOf(lyrics, syncedLyrics), [lyrics, syncedLyrics])
  const placed = useMemo(() => placeWithBorrowed(lines, notes.filter(showsAsNote), borrowed), [lines, notes, borrowed])
  const colors = useMemo(() => noteColorSpans(lines, notes), [lines, notes])
  const [open, setOpen] = useState<{ notes: LyricAnnotation[]; rect: Element } | null>(null)
  const [picking, setPicking] = useState(false)
  const [sel, setSel] = useState<{ from: number; to: number } | null>(null)
  const [writing, setWriting] = useState(false)
  const [expanded, setExpanded] = useState(false)

  // Keep an open popover's notes current (votes, edits) or close it when they're gone.
  const openNotes = open ? currentNotes(open.notes, notes) : []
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
  const marked = placed?.startOf.size ?? 0
  const explained = !!placed && placed.byLine.size > 0
  const pill = 'shrink-0 flex items-center justify-center gap-1.5 h-9 px-4 rounded-full text-xs font-semibold transition-colors'

  return (
    <div className="cursor-auto">
      {explained && !picking && (
        <p className="mb-2 text-[11px] text-text-muted select-none">
          {marked > 0
            ? `${marked} ${marked === 1 ? 'note' : 'notes'}. Tap an underlined line to read.`
            : 'Notes on other songs explain the underlined lines. Tap one to read.'}
        </p>
      )}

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
          const covering = placed?.byLine.get(i)
          const starting = placed?.byStart.get(i)
          const isSel = !!sel && i >= sel.from && i <= sel.to
          return (
            <div
              key={i}
              data-lyric-line={i}
              onClick={(e) => {
                if (writing) return
                if (picking) { pick(i); return }
                // Selecting text to copy isn't a tap on the note.
                if (covering && !window.getSelection()?.toString()) setOpen({ notes: covering, rect: e.currentTarget })
              }}
              className={`rounded-md px-1.5 -mx-1.5 transition-colors ${isSel ? 'bg-accent/20 text-text-primary' : covering ? 'text-text-primary cursor-pointer hover:bg-[var(--fill)]' : 'text-text-secondary'} ${picking && !writing ? 'cursor-pointer hover:bg-[var(--fill)]' : ''}`}
            >
              <span style={annotatedLineStyle(covering)}><LyricRunsText runs={lyricRuns(text, colors?.get(i))} /></span>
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

      {/* One floating control for the whole flow, stuck to the bottom of the view while the lyrics run past it, so
          Annotate is in reach from any line. The row itself lets clicks through to the lyrics under it; folded, it
          shares its line with "Show all lyrics". */}
      {(!account || mayWrite) && (
        <div className={`sticky bottom-0 sticky-dock z-10 pb-3 flex justify-end pointer-events-none select-none ${foldable && !picking ? '-mt-[26px]' : 'mt-3'}`}>
          {picking && sel && writing ? (
            <div className="relative w-full rounded-[20px] glass-thick glass-specular pointer-events-auto">
              <div className="max-h-[60vh] overflow-y-auto p-3">
                <AnnotationForm
                  lines={selected}
                  quote={selected.join('\n')}
                  songId={songId}
                  submitLabel={trusted ? 'Post' : 'Send for review'}
                  onCancel={() => setWriting(false)}
                  onSubmit={async (body, colors) => {
                    const made = await writeAnnotation(songId, selected, sel.from, body, colors)
                    showAppToast(made.status === 'approved' ? 'Note posted.' : 'Sent for review. Only you can see it until it\'s approved.', { tone: 'info' })
                    stopPicking()
                  }}
                />
              </div>
            </div>
          ) : picking ? (
            <div className="relative max-w-full flex items-center gap-1 p-1 pl-4 rounded-full glass-thick glass-specular pointer-events-auto">
              <p className="min-w-0 truncate mr-2 text-xs text-text-secondary">
                {!sel
                  ? 'Pick a line to explain or color'
                  : selected.length < ANNOTATION_MAX_SPAN
                    ? `${selected.length} ${selected.length === 1 ? 'line' : 'lines'} picked, up to ${ANNOTATION_MAX_SPAN}`
                    : `${selected.length} lines picked`}
              </p>
              <button onClick={stopPicking} className={`${pill} text-text-secondary hover:text-text-primary hover:bg-[var(--fill)]`}>Cancel</button>
              {sel && (
                <button onClick={() => setWriting(true)} className={`${pill} bg-accent text-black hover:opacity-90`}>
                  <Pencil size={12} /> Write note
                </button>
              )}
            </div>
          ) : (
            <div className="relative rounded-full glass-thick glass-specular pointer-events-auto">
              {account ? (
                <button onClick={() => { setOpen(null); setPicking(true) }} className={`${pill} text-text-primary hover:bg-[var(--fill)]`}>
                  <MessageSquareQuote size={13} /> Annotate
                </button>
              ) : (
                <button onClick={() => useStore.getState().setShowUserAuth(true)} className={`${pill} text-text-secondary hover:text-text-primary hover:bg-[var(--fill)]`}>
                  <LogIn size={13} /> Sign in to annotate
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {!!placed?.detached.length && !picking && (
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
