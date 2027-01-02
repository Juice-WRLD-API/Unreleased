import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AlignLeft, ChevronLeft, ChevronRight, ChevronsDown, ClipboardCopy, ClipboardPaste, Clock, Crosshair, Ear, Eraser, Keyboard, LocateFixed, MicVocal, Parentheses, Pause, Play, Plus, Repeat, Repeat2, RotateCcw,
  WholeWord, X,
} from 'lucide-react'
import { formatDuration } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { ls } from '../lib/persist'
import { exactSeekAudio } from '../lib/exactSeekAudio'
import { useStore } from '../store/useStore'
import { ADLIB_OPACITY, splitAdLibs } from '../lib/lyrics'
import {
  adlibCount as countAdlibs, adlibWords, backgroundAt, backgroundLines, clearTarget, copiedKeys, followAdlibs, followRepeats, handTimed, hasSpacing, pasteTiming, stampAndFill, withCopied, firstTarget, hasWordTiming, heldAt, insertLine, isAdlibLine, isFilled, isFollowed, isMoved, lineAt, lineStart, linesFromPlain, lrcStamp, lyricsHeldAt, nudgeAndFill, settleRepeat,
  nudgeTarget, outOfOrder, parseStamp, parseSyncedLyrics, placeAdlib, removeLine, resetTarget, serializeSyncedLyrics, setAdlib, setLineText, setWordAdlib, shiftAll,
  stepTarget, syncProgress, targetKey, targetStart, wordAt, wordsOf, wordTimes, type SyncLine, type SyncMode, type SyncPass, type SyncTarget,
} from '../lib/syncedLyrics'

// The Synced lyrics tool: time lyrics to a song by hand, a line or a word at a
// time. Play the song and tap Space as each line (or word) is sung; the next
// one comes up on its own. Then pick anything that came in early or late and
// nudge it, set it to the playhead, or hear it again. It lives in the Synced
// lyrics dialog, on audio of its own, for a hand sync or to fine-tune a
// Whisper one; the song editor's Sync opens the dialog on the song.

/** What the tool stamps against: an <audio> of its own (see useAudioClock). */
export interface SyncClock {
  /** There is audio to stamp against. */
  ready: boolean
  playing: boolean
  now: () => number
  duration: () => number
  seek: (t: number) => void
  setPlaying: (on: boolean) => void
  rate: number
  setRate: (rate: number) => void
}

const MODE_KEY = 'syncedLyrics:mode'
const STEP_KEY = 'lyricsTimingStep'
const FILL_KEY = 'lyricsFillRepeats'
const EARLY_KEY = 'lyricsTapEarly'
/** Which times of the lyrics last changed here were made here (see `kept`). */
const MARKS_KEY = 'syncedLyrics:marks'
interface Marks { lrc: string; keys: Set<string> }
const saveMarks = (m: Marks): Marks => { ls.set(MARKS_KEY, { lrc: m.lrc, keys: [...m.keys] }); return m }
/** The marks kept for these lyrics, else what the way they're written tells. */
function loadMarks(lines: SyncLine[], lrc: string): Marks {
  const saved = ls.get<{ lrc: string; keys: string[] }>(MARKS_KEY)
  return { lrc, keys: saved?.lrc === lrc ? new Set(saved.keys) : handTimed(lines) }
}
/** The most a tap can be set back, in ms. */
const EARLY_MAX = 1000
/** Nudge sizes; Shift makes a nudge five times bigger. */
const STEPS = [0.01, 0.05, 0.25]
const RATES = [0.5, 0.75, 1]

/** The tool's mode: words once the lyrics have word times, else the last one used. */
export function useSyncMode(words: boolean): [SyncMode, (mode: SyncMode) => void] {
  const [mode, setMode] = useState<SyncMode>(() => (words ? 'words' : ls.get<SyncMode>(MODE_KEY) ?? 'lines'))
  // Lyrics with word times arriving (a song loaded, a file opened) open in word mode.
  useEffect(() => { if (words) setMode('words') }, [words])
  return [mode, (m) => { ls.set(MODE_KEY, m); setMode(m) }]
}

/** A clock on an <audio> of the tool's own. Render `element` anywhere. */
export function useAudioClock(src: string | null): { clock: SyncClock; element: JSX.Element | null } {
  const ref = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [rate, setRate] = useState(1)
  // A file that can't be sought exactly is swapped for a WAV of itself once
  // that's decoded (see exactSeekAudio), carrying on where it got to.
  const [exact, setExact] = useState<{ from: string; url: string } | null>(null)
  const resume = useRef<{ at: number; play: boolean } | null>(null)
  useEffect(() => {
    if (!src) return
    const ac = new AbortController()
    let url: string | null = null
    exactSeekAudio(src, ac.signal).then((wav) => {
      if (!wav || ac.signal.aborted) return
      url = URL.createObjectURL(wav)
      const a = ref.current
      resume.current = a ? { at: a.currentTime, play: !a.paused } : null
      setExact({ from: src, url })
    }, () => {})
    return () => {
      ac.abort()
      setExact(null)
      if (url) URL.revokeObjectURL(url)
    }
  }, [src])
  const played = src && exact?.from === src ? exact.url : src
  useEffect(() => { setPlaying(false) }, [src])
  useEffect(() => { if (ref.current) ref.current.playbackRate = rate }, [rate, played])
  // One song at a time: the app's player (or 999 FM) starting pauses this one.
  useEffect(() => useStore.subscribe((s, prev) => {
    if ((s.isPlaying && !prev.isPlaying) || (s.radioFmActive && !prev.radioFmActive)) ref.current?.pause()
  }), [])
  const clock: SyncClock = {
    ready: !!src,
    playing,
    now: () => ref.current?.currentTime ?? 0,
    duration: () => ref.current?.duration || 0,
    seek: (t) => { if (ref.current) ref.current.currentTime = Math.max(0, t) },
    setPlaying: (on) => {
      const a = ref.current
      if (!a) return
      if (on) a.play().catch(() => {}); else a.pause()
    },
    rate,
    setRate,
  }
  const element = played
    ? (
      <audio
        ref={ref}
        src={played}
        preload="auto"
        onPlay={() => {
          setPlaying(true)
          // ...and this one starting pauses whatever the app was playing.
          const store = useStore.getState()
          if (store.isPlaying) store.setIsPlaying(false)
          if (store.radioFmActive) store.setRadioFmActive(false)
        }}
        onPause={() => setPlaying(false)}
        onLoadedMetadata={(e) => {
          const a = e.currentTarget
          a.playbackRate = rate
          const r = resume.current
          if (!r) return
          resume.current = null
          a.currentTime = r.at
          if (r.play) a.play().catch(() => {})
        }}
      />
    )
    : null
  return { clock, element }
}

const isTyping = (el: EventTarget | null): boolean => {
  const t = el as HTMLElement | null
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)
}
/** Text picked out on the page: Ctrl+C copies that, not a line's timing. */
const selectingText = (): boolean => !!window.getSelection()?.toString()

// The keys go to the newest tool on screen, so one in a dialog over the song
// editor doesn't also stamp the editor's.
const keyOwners: symbol[] = []

const KEYS: Array<[string, string]> = [
  ['Space', 'Stamp the picked line or word where the song is, then pick the next'],
  ['Ctrl + Space', 'Play or pause'],
  ['↑ ↓', 'Pick the previous or next line (in word mode, word)'],
  ['← →', 'Move the picked one earlier or later (Shift for 5×)'],
  ['Enter', 'Start the picked one at the playhead, staying on it'],
  ['R', 'Replay the last stamp, or the line or word you picked'],
  ['Shift + R', 'Replay that whole line from its start'],
  ['C', 'Pick the line or word being sung now'],
  ['J  L', 'Back or forward 2 seconds'],
  ['Delete', 'Take the picked one\'s time away'],
  ['A', 'Make the picked line or word an adlib (in brackets), or a lyric again'],
  ['Ctrl + C', 'Copy the picked line\'s word spacing (word mode)'],
  ['Ctrl + V', 'Paste it on the picked line, or the next to stamp: from that line\'s own start, else from where the song is'],
  ['Ctrl + Z', 'Undo the last change'],
  ['Ctrl + Y', 'Redo it (or Ctrl + Shift + Z)'],
  ['Esc', 'Pick nothing (Space then goes to the first untimed one)'],
]

const SMALL_BTN = 'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold text-text-secondary bg-surface-overlay hover:bg-surface-raised hover:text-text-primary transition-colors disabled:opacity-40 disabled:pointer-events-none'
const MINI_BTN = 'shrink-0 inline-flex items-center gap-1 h-7 px-2 rounded-md text-[11px] font-semibold text-text-muted hover:text-text-primary hover:bg-surface-overlay transition-colors disabled:opacity-40 disabled:pointer-events-none'
const ESTIMATED_MARK = 'underline decoration-dotted decoration-text-muted underline-offset-[5px]'
const MOVED_MARK = 'underline decoration-accent/70 underline-offset-[5px]'
const ORDER_MARK = 'underline decoration-wavy decoration-amber-400/80 underline-offset-[5px]'
const LIST_MASK = 'linear-gradient(to bottom, transparent, black 8%, black 92%, transparent)'

export function Kbd({ children }: { children: ReactNode }): JSX.Element {
  return <kbd className="px-1 py-px rounded border border-[var(--border)] bg-surface-overlay font-mono text-[10px] text-text-secondary">{children}</kbd>
}

/** A small two- or three-way switch. */
function Segmented<T extends string | number>({ options, value, onChange, label }: {
  options: { value: T; label: ReactNode; disabled?: boolean; title?: string }[]
  value: T
  onChange: (value: T) => void
  label?: string
}): JSX.Element {
  return (
    <div role="group" aria-label={label} className="shrink-0 inline-flex p-0.5 rounded-lg bg-surface-overlay text-[11px] font-semibold">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          disabled={o.disabled}
          title={o.title}
          aria-pressed={o.value === value}
          className={`inline-flex items-center gap-1 px-2 h-6 rounded-md tabular-nums transition-colors disabled:opacity-40 ${o.value === value ? 'bg-surface-raised text-text-primary shadow-sm' : 'text-text-muted enabled:hover:text-text-primary'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** "+0.25s", "-1.10s". */
const offsetText = (sec: number): string => `${sec < 0 ? '-' : '+'}${Math.abs(sec).toFixed(2)}s`

export default function SyncedLyricsTool({
  lines: given, onChange, clock, mode, onModeChange, original = null, readOnly = false, plainLyrics = '', noAudio, footer, listClassName = 'h-[300px]', fill = false, className = '',
}: {
  lines: SyncLine[]
  onChange: (lines: SyncLine[]) => void
  clock: SyncClock
  mode: SyncMode
  /** Absent: the mode is fixed. */
  onModeChange?: (mode: SyncMode) => void
  /** The timing this started from: what "moved" and Reset compare against. */
  original?: SyncLine[] | null
  /** A preview: the lines play along and a click seeks there, but nothing
   *  can be stamped, moved or typed. Space plays and pauses. */
  readOnly?: boolean
  /** Fills an empty list. */
  plainLyrics?: string
  /** In place of the transport while there's no audio to sync against. */
  noAudio?: ReactNode
  /** Extra actions under the lines. */
  footer?: ReactNode
  /** The list's height, when it doesn't `fill`. */
  listClassName?: string
  /** The list takes whatever height the tool is given (by `className`, in a
   *  flex column), instead of `listClassName`'s. */
  fill?: boolean
  className?: string
}): JSX.Element {
  const editText = !readOnly
  // Which times came from a repeat or were made by hand (syncedLyrics.ts,
  // "Repeats"): the parent keeps the lines as LRC, which can't hold that, so
  // the marks are kept here and put back on the same LRC. They're saved too,
  // or a chorus timed before the dialog was closed would no longer fill in
  // its repeats.
  const kept = useRef<Marks | null>(null)
  const lines = useMemo(() => {
    if (readOnly) return given
    const lrc = serializeSyncedLyrics(given)
    if (kept.current?.lrc !== lrc) kept.current = loadMarks(given, lrc)
    return withCopied(given, kept.current.keys)
  }, [given, readOnly])
  const [fillOn, setFillOn] = useState(() => ls.get<boolean>(FILL_KEY) ?? true)
  // A line whose word spacing Ctrl+V gives another.
  const [clip, setClip] = useState<SyncLine | null>(null)
  const [rawSel, setRawSel] = useState<SyncTarget | null>(null)
  const [lastStamped, setLastStamped] = useState<SyncTarget | null>(null)
  const [stampFinished, setStampFinished] = useState(false)
  const setSel = (next: Parameters<typeof setRawSel>[0]): void => {
    setRawSel(next)
    setLastStamped(null)
    setStampFinished(false)
  }
  // `bg`: a background line sung over the lit line (or still over the next
  // one), lit beside it with a chip of its own. `held`: lines above still being
  // sung as the lit one came in, each "line.word", lit the same way.
  const [lit, setLit] = useState(NOTHING_LIT)
  const [follow, setFollow] = useState(true)
  const [step, setStep] = useState(() => {
    const saved = ls.get<number>(STEP_KEY)
    return saved && saved >= 0.001 && saved <= 10 ? saved : STEPS[1]
  })
  // How long before a tap its stamp goes, in ms: a tap follows the word it's for.
  const [early, setEarly] = useState(() => {
    const saved = ls.get<number>(EARLY_KEY)
    return saved && saved > 0 && saved <= EARLY_MAX ? saved : 0
  })
  const [editing, setEditing] = useState<{ line: number; kind: 'time' | 'text' } | null>(null)
  const [showKeys, setShowKeys] = useState(false)
  const [flash, setFlash] = useState<string | null>(null)
  const [shifted, setShifted] = useState(0)
  const [duration, setDuration] = useState(0)
  const [rawPass, setPass] = useState<SyncPass>('lead')
  // Undo: every change goes through `change`, which keeps what came before.
  // Nudges of one pick (and shifts of everything) in quick succession are one
  // step, so a held arrow key undoes in one go.
  const history = useRef<{ undo: Snapshot[]; redo: Snapshot[]; group: string | null; at: number }>({ undo: [], redo: [], group: null, at: 0 })
  const lrcNow = useMemo(() => serializeSyncedLyrics(lines), [lines])
  const expectedLrc = useRef(lrcNow)
  // Lyrics replaced from outside (the parent loaded others) start a new history.
  useEffect(() => {
    if (lrcNow === expectedLrc.current) return
    expectedLrc.current = lrcNow
    history.current = { undo: [], redo: [], group: null, at: 0 }
  }, [lrcNow])

  const listRef = useRef<HTMLDivElement>(null)
  const clockTextRef = useRef<HTMLSpanElement>(null)
  const fillRef = useRef<HTMLDivElement>(null)
  const clockRef = useRef(clock)
  clockRef.current = clock
  const linesRef = useRef(lines)
  linesRef.current = lines
  const modeRef = useRef(mode)
  modeRef.current = mode
  const background = useMemo(() => backgroundLines(lines), [lines])
  const backgroundRef = useRef(background)
  backgroundRef.current = background
  const adlibCount = useMemo(() => countAdlibs(lines), [lines])
  // Adlibs (lines or words in brackets) are tapped in a pass of their own, in
  // word mode: they're often sung over the lyrics being tapped word by word.
  const syncPass: SyncPass | undefined = mode === 'words' && adlibCount > 0 ? rawPass : undefined

  // A pick that no longer fits (lines removed, mode changed) falls back.
  const sel = useMemo<SyncTarget | null>(() => {
    if (!rawSel) return null
    const l = lines[rawSel.line]
    if (!l || l.hidden) return null
    if (rawSel.word === null || mode === 'lines') return { line: rawSel.line, word: null }
    return rawSel.word < wordsOf(l).length ? rawSel : null
  }, [rawSel, lines, mode])
  // What Space stamps: the pick, else the first line or word without a time.
  const cursor = readOnly || stampFinished ? null : sel ?? firstTarget(lines, mode, true, syncPass)
  const replayTarget = lastStamped ?? sel
  const replayStart = replayTarget ? targetStart(lines, replayTarget) : null
  const order = useMemo(() => outOfOrder(lines), [lines])
  const marks = useMemo(() => lines.map((_, i) => rowMarks(lines, i, order, original, mode)), [lines, order, original, mode])
  const progress = syncProgress(lines, mode, syncPass)
  const hasLines = lines.some((l) => !l.hidden)

  // Every frame the clock and the scrubber are written straight to the DOM;
  // a re-render only happens when the lit line or word changes.
  useEffect(() => {
    if (!clock.ready) { setLit(NOTHING_LIT); return }
    let raf = 0
    let lastDur = -1
    let lastText = ''
    const tick = (): void => {
      const c = clockRef.current
      const t = c.now()
      const d = c.duration()
      // Only when the second changes: writing the text lays the bar out again.
      const text = formatDuration(t)
      if (clockTextRef.current && text !== lastText) { lastText = text; clockTextRef.current.textContent = text }
      if (fillRef.current) fillRef.current.style.transform = `scaleX(${d ? Math.min(t / d, 1) : 0})`
      if (Math.round(d) !== lastDur) { lastDur = Math.round(d); setDuration(d) }
      const ls_ = linesRef.current
      const under = backgroundRef.current
      const words = modeRef.current === 'words'
      const line = lineAt(ls_, t, under)
      // The lyrics and the adlibs in brackets inside a line each have a box,
      // so an adlib sung over a word doesn't pull the lyrics' box away.
      const word = line >= 0 && words ? wordAt(ls_[line], t, 'lead') : -1
      const adlib = line >= 0 && words ? wordAt(ls_[line], t, 'adlibs') : -1
      const bg = line >= 0 ? backgroundAt(ls_, t, under, line) : -1
      const bgWord = bg >= 0 && words ? wordAt(ls_[bg], t, 'lead') : -1
      const held = heldAt(ls_, t, under, line)
        .map((i) => `${i}.${words && lyricsHeldAt(ls_, i, t, under) ? wordAt(ls_[i], t, 'lead') : -1}.${words ? wordAt(ls_[i], t, 'adlibs') : -1}`).join(' ')
      setLit((p) => (p.line === line && p.word === word && p.adlib === adlib && p.bg === bg && p.bgWord === bgWord && p.held === held
        ? p : { line, word, adlib, bg, bgWord, held }))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [clock.ready])

  // Centre a row by scrolling the list itself; scrollIntoView would drag the
  // whole page (or dialog) along.
  const centre = (line: number, onlyNearEdge: boolean): void => {
    const box = listRef.current
    const el = box?.querySelector<HTMLElement>(`[data-line="${line}"]`)
    if (!box || !el) return
    if (onlyNearEdge && el.offsetTop >= box.scrollTop + 40 && el.offsetTop + el.offsetHeight <= box.scrollTop + box.clientHeight - 40) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.offsetHeight / 2, behavior: reduce ? 'auto' : 'smooth' })
  }
  useEffect(() => { if (follow && clock.playing && lit.line >= 0) centre(lit.line, false) }, [lit.line, follow, clock.playing])
  useEffect(() => { if (cursor) centre(cursor.line, true) }, [cursor?.line])

  const flashOn = (t: SyncTarget): void => {
    const key = targetKey(t)
    setFlash(key)
    window.setTimeout(() => setFlash((f) => (f === key ? null : f)), 380)
  }

  const hear = (t: SyncTarget): void => {
    const s = targetStart(lines, t)
    if (!clock.ready || s === null) return
    clock.seek(s)
    clock.setPlaying(true)
  }
  // The whole line R's word is in, or the one being sung when R has nothing to play.
  const hearLine = (): void => {
    const line = replayTarget?.line ?? lit.line
    if (line >= 0) hear({ line, word: null })
  }
  // Picks what's being sung, without moving the song. On the adlibs pass, the adlib over the line if there is one.
  const pickPlaying = (): void => {
    const bg = syncPass === 'adlibs' && lit.bg >= 0
    const inLine = syncPass === 'adlibs' && !bg && lit.adlib >= 0
    const line = bg ? lit.bg : lit.line
    if (!clock.ready || line < 0 || !lines[line]) return
    setSel({ line, word: mode === 'words' ? Math.max(bg ? lit.bgWord : inLine ? lit.adlib : lit.word, 0) : null })
    setFollow(true)
    centre(line, false)
  }
  const pick = (t: SyncTarget, listen = true): void => {
    if (readOnly) {
      // A preview just plays from there.
      const s = targetStart(lines, t)
      if (clock.ready && s !== null) { clock.seek(s); clock.setPlaying(true) }
      return
    }
    setSel(t)
    if (listen) hear(t)
  }

  const change = (next: SyncLine[], group?: string): void => {
    const lrc = serializeSyncedLyrics(next)
    if (lrc === lrcNow) return
    const h = history.current
    const now = Date.now()
    if (!group || h.group !== group || now - h.at > GROUP_MS) {
      h.undo.push({ lines, shifted, sel: rawSel })
      if (h.undo.length > HISTORY_MAX) h.undo.shift()
    }
    h.group = group ?? null
    h.at = now
    h.redo = []
    expectedLrc.current = lrc
    kept.current = saveMarks({ lrc, keys: copiedKeys(next) })
    onChange(next)
  }
  const undo = (redo: boolean): void => {
    const h = history.current
    const s = (redo ? h.redo : h.undo).pop()
    if (!s) return
    ;(redo ? h.undo : h.redo).push({ lines, shifted, sel: rawSel })
    h.group = null
    expectedLrc.current = serializeSyncedLyrics(s.lines)
    kept.current = saveMarks({ lrc: expectedLrc.current, keys: copiedKeys(s.lines) })
    onChange(s.lines)
    setShifted(s.shifted)
    setEditing(null)
    // Back on what was picked then, so an undone stamp can be tapped again.
    setSel(s.sel)
  }

  // An adlib written above the lyric it's sung over moves under that lyric
  // once its time says so (placeAdlib). Said once, so rows jumping during a
  // pass aren't a mystery.
  const toldPlaced = useRef(false)
  // Later repeats that have rough times are timed along with the line just
  // changed. Said once too: it happens on nearly every tap of a chorus.
  const toldFollowed = useRef(false)
  const toldAdlibs = useRef(false)
  // The lyrics only from the lyrics pass; adlibs from either. `adlibs`: the lines with one newly timed.
  const followed = (next: SyncLine[], line: number): { lines: SyncLine[]; adlibs: number[] } => {
    if (!fillOn) return { lines: next, adlibs: [] }
    const r = syncPass === 'adlibs' ? { lines: next, followed: 0 } : followRepeats(lines, settleRepeat(next, line, mode), line, mode)
    const a = followAdlibs(lines, r.lines, line, mode)
    if (r.followed && !toldFollowed.current) {
      toldFollowed.current = true
      showAppToast('Where this is sung again is timed along with it, no stamp needed. Turn off Fill repeats to time each one yourself.', { tone: 'info' })
    } else if (a.filled.length && !toldAdlibs.current) {
      toldAdlibs.current = true
      showAppToast('The same adlib is timed along where this line is sung again. Turn off Fill repeats to time each one yourself.', { tone: 'info' })
    }
    return { lines: a.lines, adlibs: a.filled }
  }
  const stampAt = (t: SyncTarget, time: number): { lines: SyncLine[]; move: (k: number) => number; filled: number; to?: number } => {
    // A repeat of an earlier section fills in from its first stamp; not while tapping adlibs.
    const stamped = stampAndFill(lines, t, time, mode, fillOn && syncPass !== 'adlibs')
    if (stamped.filled) showAppToast(`Filled in ${stamped.filled} line${stamped.filled === 1 ? '' : 's'} timed the same as before. Ctrl+Z takes it back.`, { tone: 'info' })
    const along = followed(stamped.lines, t.line)
    // The adlibs timed along are placed too, or a repeat written the other way round stops matching.
    let at = along.lines
    let move = (k: number): number => k
    for (const i of [t.line, ...along.adlibs.filter((k) => k !== t.line)]) {
      const [p, before] = [placeAdlib(at, move(i)), move]
      at = p.lines
      move = (k) => p.move(before(k))
    }
    const placed = { lines: at, move, filled: stamped.filled, to: stamped.to }
    if (placed.move(t.line) !== t.line && !toldPlaced.current) {
      toldPlaced.current = true
      showAppToast('Moved the adlib under the line it\'s sung over.', { tone: 'info' })
    }
    return placed
  }
  // Where a tap made now stamps. Slowed down, less of the song goes by before
  // the tap; paused, the playhead was put there on purpose and is used as it is.
  const tapTime = (): number => (clock.playing ? Math.max(0, clock.now() - (early / 1000) * clock.rate) : clock.now())
  const stamp = (advance: boolean): void => {
    const t = advance ? cursor : sel
    if (!clock.ready || !t) return
    const placed = stampAt(t, tapTime())
    change(placed.lines)
    const here = { ...t, line: placed.move(t.line) }
    flashOn(here)
    setLastStamped(here)
    if (advance) {
      // Stepped in the old order, so adlibs written above the one that moved
      // aren't passed over. After a fill, on past what it filled.
      let next = placed.to !== undefined ? stepTarget(placed.lines, { line: placed.to, word: mode === 'words' ? Infinity : null }, 1, mode, syncPass)
        : placed.filled ? untimedAfter(placed.lines, t, mode, syncPass) : stepTarget(lines, t, 1, mode, syncPass)
      // Past the repeats that were timed along, unless one is being tapped over. Adlibs go word by word.
      const adlibs = syncPass === 'adlibs'
      const retapping = adlibs ? t.word !== null && isFilled(lines[t.line].words?.[t.word])
        : isFollowed(lines[t.line]) || lines[t.line].words?.some((w) => w.auto)
      const passed = (n: SyncTarget): boolean => {
        const l = placed.lines[placed.move(n.line)]
        return adlibs ? n.word !== null && isFilled(l.words?.[n.word]) : n.line !== t.line && isFollowed(l)
      }
      let passedAll = false
      while (!retapping && next.word !== Infinity && passed(next)) {
        const after = stepTarget(lines, adlibs ? next : { line: next.line, word: mode === 'words' ? Infinity : null }, 1, mode, syncPass)
        passedAll = adlibs ? targetKey(after) === targetKey(next) : after.line === next.line
        if (passedAll) break
        next = after
      }
      const finished = passedAll || targetKey(next) === targetKey(t) || next.word === Infinity || (mode === 'lines' && next.line === placed.to)
      setRawSel(finished ? null : { ...next, line: placed.move(next.line) })
      setStampFinished(finished)
    } else if (here.line !== t.line) {
      setRawSel(here)
    }
  }

  // A nudge pushes whatever it runs into along with it; it only stops at the
  // start of the song.
  const lastStopToast = useRef(0)
  const nudge = (by: number): void => {
    if (!sel) return
    const r = fillOn && syncPass !== 'adlibs' ? nudgeAndFill(lines, sel, by) : nudgeTarget(lines, sel, by)
    if (r.stopped && Date.now() - lastStopToast.current > 2500) {
      lastStopToast.current = Date.now()
      showAppToast('That\'s as early as it goes: everything before it is up against the start of the song.', { tone: 'info' })
    }
    if (r.lines !== lines) change(followed(r.lines, sel.line).lines, `nudge:${targetKey(sel)}`)
  }
  const clear = (): void => { if (sel && editText) change(clearTarget(lines, sel)) }
  // On a picked word, just that word (or the brackets it's in); on a line, the whole line.
  const toggleAdlib = (): void => {
    if (!sel || !editText || !lines[sel.line]?.text) return
    if (sel.word === null) change(setAdlib(lines, sel.line, !isAdlibLine(lines[sel.line])))
    else change(setWordAdlib(lines, sel.line, sel.word, !adlibWords(lines[sel.line])[sel.word]))
  }
  const copyLine = (): void => {
    const l = sel ? lines[sel.line] : undefined
    if (!l || mode !== 'words') return
    if (!hasSpacing(l)) { showAppToast('Time this line\'s words first, then copy their spacing.', { tone: 'info' }); return }
    setClip(l)
    showAppToast(`Copied the timing of "${l.text}". Pick a line and press Ctrl+V to use it there.`, { tone: 'info' })
  }
  // On the pick, else the next line to stamp. A line with no word times yet
  // counts as stamped, and the next one comes up, so a line sung ten times
  // is ten Ctrl+Vs.
  const pasteLine = (): void => {
    const t = sel ?? cursor
    if (!clip || !t || !editText || mode !== 'words') return
    const fresh = !hasSpacing(lines[t.line])
    const r = pasteTiming(lines, t.line, clip, clock.ready ? tapTime() : null)
    if (r.error) {
      showAppToast(r.error === 'words'
        ? 'That line has a different number of words than the copied one.'
        : 'Play the song to paste on a line with no time: it starts where the song is.', { tone: 'info' })
      return
    }
    const placed = placeAdlib(r.lines, t.line)
    change(placed.lines)
    const here = { line: placed.move(t.line), word: null }
    flashOn(here)
    if (!fresh) { if (sel) setRawSel({ ...sel, line: here.line }); return }
    const last = { line: here.line, word: wordsOf(placed.lines[here.line]).length - 1 }
    const next = untimedAfter(placed.lines, last, mode, syncPass)
    setLastStamped(here)
    setRawSel(targetKey(next) === targetKey(last) ? null : next)
    setStampFinished(targetKey(next) === targetKey(last))
  }
  const toggleFill = (): void => {
    setFillOn(!fillOn)
    ls.set(FILL_KEY, !fillOn)
  }
  const reset = (): void => { if (sel && original) change(resetTarget(lines, original, sel)) }
  const shiftEverything = (by: number): void => {
    const r = shiftAll(lines, by)
    if (!r.by) return
    change(r.lines, 'shift')
    setShifted((s) => Math.round((s + r.by) * 100) / 100)
  }
  const chooseEarly = (ms: number): void => { setEarly(ms); ls.set(EARLY_KEY, ms) }
  const chooseStep = (s: number): void => { setStep(s); ls.set(STEP_KEY, s) }

  /** Where the arrow keys start when nothing is picked: what's being sung. */
  const litTarget = (): SyncTarget | null => {
    if (lit.line < 0) return cursor ?? firstTarget(lines, mode, false, syncPass)
    if (mode === 'lines') return { line: lit.line, word: null }
    return { line: lit.line, word: Math.max(lit.word, 0) }
  }

  const commitTime = (line: number, draft: string): void => {
    setEditing(null)
    const t = { line, word: null }
    if (!draft.trim()) { if (editText) change(clearTarget(lines, t)); return }
    const at = parseStamp(draft)
    if (at === null) { showAppToast(`"${draft}" isn't a time. Type it like 1:23.45`, { tone: 'info' }); return }
    const placed = stampAt(t, at)
    change(placed.lines)
    if (rawSel) setRawSel({ ...rawSel, line: placed.move(rawSel.line) })
  }
  const commitText = (line: number, draft: string): void => {
    setEditing(null)
    change(setLineText(lines, line, draft))
  }
  const addLine = (): void => {
    const at = sel ? sel.line + 1 : lines.length
    change(insertLine(lines, at))
    setSel({ line: at, word: null })
    setEditing({ line: at, kind: 'text' })
  }
  const deleteLine = (i: number): void => {
    change(removeLine(lines, i))
    setSel((s) => (s && s.line > i ? { ...s, line: s.line - 1 } : s && s.line === i ? null : s))
  }

  // Keyboard: on `window` in the capture phase, so it runs before the app's
  // own hotkeys (Space = play/pause, arrows = seek), and only takes the keys
  // it handles. Typing in a field always wins. The handler is reassigned each
  // render, so the one listener sees fresh state.
  const me = useRef(Symbol('synced-lyrics'))
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {})
  keyHandler.current = (e: KeyboardEvent): void => {
    if (keyOwners[keyOwners.length - 1] !== me.current) return
    // Undo and redo work with or without audio. In a text field, the field's own undo wins.
    const k = e.key.toLowerCase()
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (k === 'z' || k === 'y') && !readOnly && !isTyping(e.target)) {
      e.preventDefault()
      e.stopImmediatePropagation()
      undo(k === 'y' || e.shiftKey)
      return
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !readOnly && !isTyping(e.target) && mode === 'words') {
      if (k === 'c' && sel && !selectingText()) { e.preventDefault(); e.stopImmediatePropagation(); copyLine(); return }
      if (k === 'v' && clip) { e.preventDefault(); e.stopImmediatePropagation(); pasteLine(); return }
    }
    if (!clock.ready || isTyping(e.target) || e.altKey || e.metaKey) return
    if (e.ctrlKey && e.key !== ' ') return
    if (readOnly && e.key !== ' ' && !/^[jl]$/i.test(e.key)) return
    const claim = (): void => { e.preventDefault(); e.stopImmediatePropagation() }
    switch (e.key) {
      case ' ':
        claim()
        if (e.repeat) break
        if (e.ctrlKey || readOnly) clock.setPlaying(!clock.playing)
        else stamp(true)
        break
      case 'ArrowUp':
      case 'ArrowDown': {
        if (!hasLines) return
        claim()
        const from = sel ?? litTarget()
        if (from) setSel(sel ? stepTarget(lines, sel, e.key === 'ArrowUp' ? -1 : 1, mode, syncPass) : from)
        break
      }
      case 'ArrowLeft':
      case 'ArrowRight':
        if (!hasLines) return
        claim()
        if (!sel) { const t = litTarget(); if (t) setSel(t); break }
        nudge((e.key === 'ArrowLeft' ? -step : step) * (e.shiftKey ? 5 : 1))
        break
      case 'Enter':
        if (!sel) return
        claim()
        stamp(false)
        break
      case 'r': case 'R': case 'x': case 'X':
        if (e.shiftKey) {
          if (!replayTarget && lit.line < 0) return
          claim()
          hearLine()
          break
        }
        if (!replayTarget) return
        claim()
        hear(replayTarget)
        break
      case 'c': case 'C':
        if (lit.line < 0) return
        claim()
        pickPlaying()
        break
      case 'j': case 'J': case 'l': case 'L':
        claim()
        clock.seek(clock.now() + (e.key.toLowerCase() === 'j' ? -2 : 2))
        break
      case 'Delete': case 'Backspace':
        if (!sel || !editText) return
        claim()
        clear()
        break
      case 'a': case 'A':
        if (!sel || !editText || !lines[sel.line]?.text) return
        claim()
        toggleAdlib()
        break
      case 'Escape':
        if (!sel && !lastStamped && !stampFinished) return
        claim()
        setSel(null)
        break
    }
  }
  useEffect(() => {
    const id = me.current
    keyOwners.push(id)
    const on = (e: KeyboardEvent): void => keyHandler.current(e)
    window.addEventListener('keydown', on, true)
    return () => {
      window.removeEventListener('keydown', on, true)
      const at = keyOwners.indexOf(id)
      if (at >= 0) keyOwners.splice(at, 1)
    }
  }, [])

  // The row callbacks stay the same object, so rows only re-render when
  // what they show changes.
  const actions = useRef({ pick, setEditing, commitTime, commitText, deleteLine })
  actions.current = { pick, setEditing, commitTime, commitText, deleteLine }
  const rowActions = useMemo<RowActions>(() => ({
    pick: (t) => actions.current.pick(t),
    editTime: (i) => actions.current.setEditing({ line: i, kind: 'time' }),
    editText: (i) => actions.current.setEditing({ line: i, kind: 'text' }),
    commitTime: (i, d) => actions.current.commitTime(i, d),
    commitText: (i, d) => actions.current.commitText(i, d),
    cancelEdit: () => actions.current.setEditing(null),
    remove: (i) => actions.current.deleteLine(i),
  }), [])

  // The lit line can be one that was just removed, until the next frame.
  const litLine = lines[lit.line] && !lines[lit.line].hidden ? lit.line : -1
  // A background line can stay lit past its own lead, while its words are sung.
  const litBg = litLine >= 0 && background.has(lit.bg) && lines[lit.bg] && !lines[lit.bg].hidden ? lit.bg : -1
  const heldWords = new Map(lit.held ? lit.held.split(' ').map((h) => {
    const [i, word, adlib] = h.split('.').map(Number)
    return [i, { word, adlib }] as const
  }) : [])
  const hearableLine = replayTarget?.line ?? litLine
  const litStart = litLine >= 0 ? lineStart(lines[litLine]) : null
  const started = litLine >= 0
  const selStart = sel ? targetStart(lines, sel) : null
  const selFrom = sel && original ? targetStart(original, sel) : null
  const selMoved = !!sel && !!original && isMoved(lines, original, sel)
  const selAdlib = !!sel && (sel.word === null ? isAdlibLine(lines[sel.line]) : !!adlibWords(lines[sel.line])[sel.word])
  const cursorLabel = cursor ? targetText(lines, cursor) : null
  const ticks = useMemo(() => {
    if (!duration) return []
    return lines.flatMap((l) => {
      const s = l.hidden ? null : lineStart(l)
      return s === null || s > duration ? [] : [s / duration]
    })
  }, [lines, duration])

  return (
    <div
      className={`rounded-2xl border border-[var(--border)] bg-surface-overlay/30 overflow-hidden ${fill ? 'flex flex-col' : ''} ${className}`}
      // Buttons never take focus, so Space after a click still stamps
      // instead of pressing the last button again.
      onMouseDown={(e) => { if ((e.target as HTMLElement).closest('button')) e.preventDefault() }}
    >
      {/* Mode, progress, shift all */}
      {!readOnly && (
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-[var(--border)] bg-surface/40">
        {onModeChange ? (
          <Segmented
            label="Sync by"
            options={[
              { value: 'lines', label: <><AlignLeft size={12} /> Lines</>, title: 'Time each line' },
              { value: 'words', label: <><WholeWord size={12} /> Words</>, title: 'Time every word, karaoke style' },
            ]}
            value={mode}
            onChange={(m) => { onModeChange(m); setSel(null) }}
          />
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-text-secondary">
            {mode === 'words' ? <WholeWord size={13} /> : <AlignLeft size={13} />} {mode === 'words' ? 'Word timing' : 'Line timing'}
          </span>
        )}
        {syncPass && (
          <Segmented
            label="Tap through"
            options={[
              { value: 'lead', label: <><AlignLeft size={12} /> Lyrics</>, title: 'Tap the lyrics, skipping everything in brackets' },
              {
                value: 'adlibs',
                label: <><MicVocal size={12} /> Adlibs · {adlibCount}</>,
                title: 'Tap only what\'s in brackets (adlib lines and words), as they come in',
              },
            ]}
            value={syncPass}
            onChange={(p) => { setPass(p); setSel(null) }}
          />
        )}
        {progress.total > 0 && (
          <span className="flex items-center gap-2 min-w-0" title={`${progress.done} of ${progress.total} ${mode === 'words' ? 'words' : 'lines'} have a time`}>
            <span className="w-16 h-1 rounded-full bg-surface-highest overflow-hidden">
              <span
                className="block h-full w-full origin-left bg-accent transition-transform duration-500 ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:transition-none"
                style={{ transform: `scaleX(${progress.done / progress.total})` }}
              />
            </span>
            <span className="text-[11px] tabular-nums text-text-muted whitespace-nowrap">
              {progress.done}/{progress.total} {mode === 'words' ? (syncPass === 'adlibs' ? 'adlib words' : 'words') : 'lines'}
            </span>
          </span>
        )}
        {order.size > 0 && (
          <span className="text-[11px] text-amber-300/90 whitespace-nowrap" title="Marked with a wavy line: they start before one above them">
            {order.size} out of order
          </span>
        )}
        <span className="flex-1" />
        <button
          onClick={toggleFill}
          aria-pressed={fillOn}
          title={fillOn
            ? 'Fill repeats is on: a line or part sung again later (a chorus) is timed the same way, and so are its adlibs. If it has no times yet, stamp its start and the rest is filled in'
            : 'Fill repeats is off: every line is stamped by hand'}
          className={`${MINI_BTN} ${fillOn ? '!text-accent bg-accent/10' : ''}`}
        >
          <Repeat2 size={12} /> Fill repeats
        </button>
        <label
          className="shrink-0 inline-flex items-center gap-1 h-7 px-2 rounded-md bg-surface-overlay text-[11px] font-semibold text-text-muted"
          title="Stamps land this long before you tap, to make up for reaction time or headphone delay. 100 ms turns a tap at 1:00.00 into 0:59.90. Used while the song plays."
        >
          Tap early
          <input
            type="number"
            min={0}
            max={EARLY_MAX}
            step={10}
            aria-label="Set stamps this many milliseconds before the tap"
            placeholder="0"
            value={early || ''}
            onChange={(e) => {
              const ms = Math.round(Number(e.target.value))
              if (ms >= 0 && ms <= EARLY_MAX) chooseEarly(ms)
            }}
            // Out of the field, so Space stamps again.
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
            className={`w-10 bg-transparent text-right tabular-nums outline-none ${early ? 'text-accent' : 'text-text-primary'}`}
          />
          ms
        </label>
        <div className="flex items-center gap-1" title="Move every time at once, when the whole sync is early or late">
          <button onClick={() => shiftEverything(-0.1)} disabled={!progress.done} className={MINI_BTN}>−0.1s</button>
          <span className={`w-11 text-center font-mono text-[11px] tabular-nums ${shifted ? 'text-accent' : 'text-text-muted/60'}`}>
            {shifted > 0 ? '+' : ''}{shifted.toFixed(1)}s
          </span>
          <button onClick={() => shiftEverything(0.1)} disabled={!progress.done} className={MINI_BTN}>+0.1s</button>
        </div>
        <button
          onClick={() => setShowKeys((s) => !s)}
          title="Keyboard shortcuts"
          aria-pressed={showKeys}
          className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors ${showKeys ? 'text-accent bg-accent/10' : 'text-text-muted hover:text-text-primary hover:bg-surface-overlay'}`}
        >
          <Keyboard size={14} />
        </button>
      </div>
      )}

      {showKeys && !readOnly && (
        <div className="animate-disclosure-in px-4 py-3 border-b border-[var(--border)] bg-surface/30 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
          {KEYS.map(([k, d]) => (
            <div key={k} className="contents text-[11px]">
              <span className="font-mono text-[10px] text-text-primary whitespace-nowrap">{k}</span>
              <span className="text-text-muted">{d}</span>
            </div>
          ))}
        </div>
      )}

      {/* The lines */}
      <div className={`relative ${fill ? 'flex-1 min-h-[160px]' : ''}`}>
        <div
          ref={listRef}
          onWheel={() => setFollow(false)}
          onTouchMove={() => setFollow(false)}
          className={`${fill ? 'absolute inset-0' : `relative ${listClassName}`} overflow-y-auto px-2 py-8`}
          style={{ maskImage: LIST_MASK, WebkitMaskImage: LIST_MASK }}
        >
          {!hasLines && (
            <div className="py-14 flex flex-col items-center gap-3 text-center">
              <p className="text-sm text-text-muted">No lines yet.</p>
              <div className="flex flex-wrap justify-center gap-2">
                {editText && plainLyrics.trim() && (
                  <button onClick={() => change(linesFromPlain(plainLyrics))} className={SMALL_BTN}>
                    <AlignLeft size={13} /> Start from the plain lyrics
                  </button>
                )}
                {editText && <button onClick={addLine} className={SMALL_BTN}><Plus size={13} /> Add a line</button>}
              </div>
            </div>
          )}
          {lines.map((l, i) => {
            if (l.hidden) return null
            const now = i === litLine || i === litBg || heldWords.has(i)
            const selCode = sel?.line === i ? sel.word ?? -1 : NONE
            const cursorCode = !sel && cursor?.line === i ? cursor.word ?? -1 : NONE
            return (
              <Row
                key={i}
                line={l}
                index={i}
                words={mode === 'words'}
                now={now}
                past={started && !now && (lineStart(l) ?? Infinity) < (litStart ?? -Infinity)}
                started={started}
                litWord={i === litLine ? lit.word : i === litBg ? lit.bgWord : heldWords.get(i)?.word ?? -1}
                litAdlib={i === litLine ? lit.adlib : i === litBg ? -1 : heldWords.get(i)?.adlib ?? -1}
                under={background.has(i)}
                pass={syncPass}
                sel={selCode}
                cursor={cursorCode}
                flash={flash?.split('.')[0] === String(i) ? (flash.includes('.') ? Number(flash.split('.')[1]) : -1) : NONE}
                marks={marks[i]}
                editing={editing?.line === i ? editing.kind : null}
                editText={editText}
                readOnly={readOnly}
                canSeek={clock.ready}
                actions={rowActions}
              />
            )
          })}
        </div>
        {!follow && clock.playing && lit.line >= 0 && (
          <button
            onClick={() => { setFollow(true); centre(lit.line, false) }}
            className="absolute left-1/2 -translate-x-1/2 bottom-2 flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/60 backdrop-blur-md border border-white/15 text-white/85 text-[11px] font-medium hover:bg-black/75 transition-colors"
          >
            <ChevronsDown size={12} /> Follow the song
          </button>
        )}
      </div>

      {/* The picked line or word, and what to do with it */}
      {hasLines && !readOnly && (
        <div className="flex flex-col gap-2 px-3 py-2.5 border-t border-[var(--border)] bg-surface/40">
          <div className="flex items-center gap-2 min-w-0 h-7">
            {sel ? (
              <>
                <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                  {sel.word === null ? `Line ${visibleNumber(lines, sel.line)}` : `Word ${sel.word + 1} · line ${visibleNumber(lines, sel.line)}`}
                </span>
                <span className="min-w-0 truncate text-sm font-semibold text-text-primary">{targetText(lines, sel)}</span>
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-text-secondary">{selStart === null ? 'no time yet' : lrcStamp(selStart)}</span>
                {selStart !== null && selFrom !== null && Math.abs(selStart - selFrom) >= 0.005 && (
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-accent">{offsetText(selStart - selFrom)}</span>
                )}
                <span className="flex-1" />
                {editText && !!lines[sel.line]?.text && (
                  <button
                    onClick={toggleAdlib}
                    aria-pressed={selAdlib}
                    title={selAdlib
                      ? `Make it a lyric again: takes ${sel.word === null ? 'its' : 'the'} brackets away (A)`
                      : sel.word === null
                        ? 'Make it an adlib (A): puts it in brackets. Timed by the word over the line above, it plays under that line instead of taking its place'
                        : 'Make this word an adlib (A): puts it in brackets, so it\'s tapped with the adlibs and shown dimmed'}
                    className={`${MINI_BTN} ${selAdlib ? '!text-accent bg-accent/10' : ''}`}
                  >
                    <Parentheses size={12} /> Adlib
                  </button>
                )}
                {editText && mode === 'words' && (
                  <button onClick={copyLine} disabled={!hasSpacing(lines[sel.line])} title="Copy this line's word spacing, to paste on a line sung the same way (Ctrl+C)" className={MINI_BTN}>
                    <ClipboardCopy size={12} /> Copy timing
                  </button>
                )}
                {editText && (
                  <button onClick={clear} disabled={selStart === null} title="Take its time away (Delete)" className={MINI_BTN}>
                    <Eraser size={12} /> Clear
                  </button>
                )}
                {original && (
                  <button onClick={reset} disabled={!selMoved} title="Put it back where it was" className={MINI_BTN}>
                    <RotateCcw size={12} /> Reset
                  </button>
                )}
                <button onClick={() => setSel(null)} title="Pick nothing (Esc)" className={`${MINI_BTN} w-7 justify-center px-0`}>
                  <X size={13} />
                </button>
              </>
            ) : (
              <p className="min-w-0 truncate text-[11px] text-text-muted">
                {!clock.ready
                  ? 'Play the song to start stamping.'
                  : cursorLabel
                    ? <>Press <Kbd>Space</Kbd> as <span className="text-text-secondary font-semibold">{cursorLabel}</span> is sung. Pick a {mode === 'words' ? 'word' : 'line'} to move it.</>
                    : <>Everything has a time. Pick a {mode === 'words' ? 'word' : 'line'} that comes in early or late to move it.</>}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => stamp(true)}
              disabled={!clock.ready || !cursor}
              title="Stamp it where the song is and pick the next (Space)"
              className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-accent text-white text-xs font-bold hover:bg-accent/90 transition-colors disabled:opacity-40"
            >
              <Clock size={13} /> Stamp
            </button>
            <button onClick={() => nudge(-step)} disabled={!sel || selStart === null} title="Earlier (←, Shift for 5×)" className={SMALL_BTN}>
              <ChevronLeft size={14} /> Earlier
            </button>
            <button onClick={() => nudge(step)} disabled={!sel || selStart === null} title="Later (→, Shift for 5×)" className={SMALL_BTN}>
              Later <ChevronRight size={14} />
            </button>
            <Segmented
              label="Nudge size"
              options={STEPS.map((s) => ({ value: s, label: `${Math.round(s * 1000)}ms`, title: 'How far one nudge moves it' }))}
              value={step}
              onChange={chooseStep}
            />
            <label className="inline-flex items-center gap-1 h-8 px-2 rounded-lg bg-surface-overlay text-xs text-text-muted" title="Custom nudge size in milliseconds">
              <input
                type="number"
                min={1}
                max={10000}
                step={10}
                aria-label="Custom nudge size in milliseconds"
                value={Math.round(step * 1000)}
                onChange={(e) => {
                  const ms = Number(e.target.value)
                  if (Number.isFinite(ms) && ms >= 1 && ms <= 10000) chooseStep(ms / 1000)
                }}
                className="w-12 bg-transparent text-right tabular-nums text-text-primary outline-none"
              />
              ms
            </label>
            <span className="flex-1" />
            <button onClick={pickPlaying} disabled={!clock.ready || litLine < 0} title={`Pick the ${mode === 'words' ? 'word' : 'line'} being sung now (C)`} className={SMALL_BTN}>
              <LocateFixed size={13} /> Playing now
            </button>
            {clip && mode === 'words' && (
              <button
                onClick={pasteLine}
                disabled={!(sel ?? cursor)}
                title={`Give the ${sel ? 'picked line' : 'next line to stamp'} the spacing of "${clip.text}", from its own start or else from where the song is (Ctrl+V)`}
                className={SMALL_BTN}
              >
                <ClipboardPaste size={13} /> Paste timing
              </button>
            )}
            <button onClick={() => stamp(false)} disabled={!clock.ready || !sel} title="Start it where the song is now (Enter)" className={SMALL_BTN}>
              <Crosshair size={13} /> To playhead
            </button>
            <button onClick={() => { if (replayTarget) hear(replayTarget) }} disabled={!clock.ready || replayStart === null} title="Replay the last stamp or your pick (R)" className={SMALL_BTN}>
              <Ear size={13} /> Hear it
            </button>
            {mode === 'words' && (
              <button
                onClick={hearLine}
                disabled={!clock.ready || !lines[hearableLine] || lineStart(lines[hearableLine]) === null}
                title="Replay the whole line from its start (Shift+R)"
                className={SMALL_BTN}
              >
                <Repeat size={13} /> Hear line
              </button>
            )}
          </div>
        </div>
      )}

      {/* Transport */}
      <div className="flex items-center gap-3 px-3 py-2.5 border-t border-[var(--border)] bg-surface/60">
        {clock.ready ? (
          <>
            <button
              onClick={() => clock.setPlaying(!clock.playing)}
              title={clock.playing ? 'Pause (Ctrl+Space)' : 'Play (Ctrl+Space)'}
              className="w-9 h-9 shrink-0 rounded-full bg-accent text-white flex items-center justify-center hover:bg-accent/90 transition-colors"
            >
              {clock.playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" className="translate-x-px" />}
            </button>
            <span ref={clockTextRef} className="w-10 text-right text-[11px] tabular-nums text-text-muted">0:00</span>
            <div className="relative flex-1 h-4 flex items-center">
              <div className="relative w-full h-1.5 rounded-full bg-surface-highest overflow-hidden">
                <div ref={fillRef} className="h-full w-full origin-left bg-accent/80" style={{ transform: 'scaleX(0)' }} />
                {ticks.map((x, k) => (
                  <span key={k} className="absolute top-0 bottom-0 w-px bg-text-primary/35" style={{ left: `${x * 100}%` }} />
                ))}
              </div>
              <input
                type="range"
                min={0}
                max={duration || 0}
                step={0.01}
                aria-label="Seek"
                onChange={(e) => clock.seek(Number(e.target.value))}
                onPointerUp={(e) => e.currentTarget.blur()}
                className="absolute inset-0 w-full opacity-0 cursor-pointer"
              />
            </div>
            <span className="w-10 text-[11px] tabular-nums text-text-muted">{formatDuration(duration)}</span>
            <Segmented
              label="Speed"
              options={RATES.map((r) => ({ value: r, label: `${r}×`, title: r < 1 ? 'Slower, for fast verses' : 'Normal speed' }))}
              value={clock.rate}
              onChange={clock.setRate}
            />
          </>
        ) : noAudio}
      </div>

      {((editText && hasLines) || footer) && (
        <div className="flex flex-wrap items-center gap-3 px-3 py-2 border-t border-[var(--border)]">
          {editText && hasLines && (
            <>
              <button onClick={addLine} className="inline-flex items-center gap-1 text-[11px] font-semibold text-text-muted hover:text-accent transition-colors">
                <Plus size={12} /> Add line{sel ? ' below' : ''}
              </button>
              <span className="text-[11px] text-text-muted/70">
                Double-click a line to change its words, or its time to type one.
                {mode === 'words' && <> Press <Kbd>A</Kbd> on a line sung over another, or on a word, to make it an adlib. <Kbd>Ctrl+C</Kbd> and <Kbd>Ctrl+V</Kbd> copy a line's timing onto another.</>}
              </span>
            </>
          )}
          <span className="flex-1" />
          {footer}
        </div>
      )}
    </div>
  )
}

const NONE = -2
const NOTHING_LIT = { line: -1, word: -1, adlib: -1, bg: -1, bgWord: -1, held: '' }

/** A step back: the lines as they were, with the shift-all counter and the pick. */
interface Snapshot { lines: SyncLine[]; shifted: number; sel: SyncTarget | null }
const HISTORY_MAX = 300
/** Changes of one kind (`change`'s group) this close together undo as one. */
const GROUP_MS = 1200

/** The first target after `t` with no time, or `t` when there's none. */
function untimedAfter(lines: SyncLine[], t: SyncTarget, mode: SyncMode, pass: SyncPass | undefined): SyncTarget {
  for (let at = t; ;) {
    const next = stepTarget(lines, at, 1, mode, pass)
    if (targetKey(next) === targetKey(at)) return t
    if (targetStart(lines, next) === null) return next
    at = next
  }
}

/** A line's number counting only the shown lines, from 1. */
function visibleNumber(lines: SyncLine[], i: number): number {
  let n = 0
  for (let k = 0; k <= i; k++) if (!lines[k].hidden) n++
  return n
}

/** A target's words, for the bar and the hint. */
function targetText(lines: SyncLine[], t: SyncTarget): string {
  const l = lines[t.line]
  if (!l) return ''
  if (t.word === null) return l.text || '♪'
  return `"${wordsOf(l)[t.word]?.text ?? ''}"`
}

interface RowMarks {
  /** The line's start: before one above it, moved from the original. */
  lineOut: boolean
  lineMoved: boolean
  /** Comma-joined word indexes, so the row can stay memoized. */
  wordsOut: string
  wordsMoved: string
}

function rowMarks(lines: SyncLine[], i: number, order: Set<string>, original: SyncLine[] | null, mode: SyncMode): RowMarks {
  const l = lines[i]
  const out: string[] = []
  const moved: string[] = []
  if (mode === 'words') {
    wordsOf(l).forEach((_, j) => {
      if (order.has(`${i}.${j}`)) out.push(String(j))
      if (original && isMoved(lines, original, { line: i, word: j })) moved.push(String(j))
    })
  }
  return {
    lineOut: order.has(`${i}`),
    lineMoved: !!original && original[i]?.text === l.text && lineStart(original[i]) !== lineStart(l),
    wordsOut: out.join(','),
    wordsMoved: moved.join(','),
  }
}

interface RowActions {
  pick: (t: SyncTarget) => void
  editTime: (line: number) => void
  editText: (line: number) => void
  commitTime: (line: number, draft: string) => void
  commitText: (line: number, draft: string) => void
  cancelEdit: () => void
  remove: (line: number) => void
}

const Row = memo(function Row({
  line: l, index: i, words, now, past, started, litWord, litAdlib, under, pass, sel, cursor, flash, marks, editing, editText, readOnly, canSeek, actions,
}: {
  line: SyncLine
  index: number
  words: boolean
  now: boolean
  past: boolean
  started: boolean
  litWord: number
  /** The adlib in brackets inside the line being sung, boxed beside the lyric word. */
  litAdlib: number
  /** A background line: sung over the line above, shown tucked under it. */
  under: boolean
  /** The word-mode pass being tapped: words outside it are faded. */
  pass: SyncPass | undefined
  /** NONE, -1 for the whole line, or a word index. Same for cursor and flash. */
  sel: number
  cursor: number
  flash: number
  marks: RowMarks
  editing: 'time' | 'text' | null
  editText: boolean
  /** A preview: clicks seek, nothing opens for typing. */
  readOnly: boolean
  canSeek: boolean
  actions: RowActions
}): JSX.Element {
  const start = lineStart(l)
  const tone = !started ? 'text-text-secondary' : now ? 'text-text-primary' : past ? 'text-text-muted' : 'text-text-muted/80'
  const wordsOut = marks.wordsOut ? new Set(marks.wordsOut.split(',').map(Number)) : null
  const wordsMoved = marks.wordsMoved ? new Set(marks.wordsMoved.split(',').map(Number)) : null
  const ws = words ? wordsOf(l) : []
  const adlib = words ? adlibWords(l) : []
  // Sung before the lit word: by time, since an adlib can come in over the words written before it.
  const times = words && now ? wordTimes(l) : []
  const litAt = times[litWord] ?? null
  const sungBefore = (j: number): boolean => litAt !== null && j !== litWord && (times[j] ?? -Infinity) <= litAt
  const outOfPass = (j: number): boolean => !!pass && adlib[j] !== (pass === 'adlibs')
  // Nothing in the row is in the pass: fade the row, not each word.
  const faded = !!pass && ws.length > 0 && ws.every((_, j) => outOfPass(j))
  return (
    <div
      data-line={i}
      onClick={() => actions.pick({ line: i, word: null })}
      onDoubleClick={(e) => { if (editText && !(e.target as HTMLElement).closest('[data-chip]')) actions.editText(i) }}
      title={under ? 'Adlib: sung over the line above, so it plays under that line' : undefined}
      className={`group relative flex items-baseline gap-3 px-3 py-1.5 rounded-lg cursor-pointer transition-[background-color,opacity] duration-300 ${
        sel === -1 ? 'bg-accent/10 ring-1 ring-inset ring-accent/40' : cursor === -1 ? 'ring-1 ring-inset ring-accent/25' : 'hover:bg-surface-overlay/70'
      } ${flash === -1 ? '!bg-accent/20' : ''} ${under ? '-mt-1' : ''} ${faded && sel === NONE ? 'opacity-45' : ''}`}
    >
      <span className={`absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-accent transition-opacity duration-300 ${now ? 'opacity-100' : 'opacity-0'}`} />
      {editing === 'time' ? (
        <EditField
          initial={start === null ? '' : lrcStamp(start)}
          placeholder="0:00.00"
          className="w-[62px] shrink-0 font-mono text-[11px] text-center"
          onCommit={(d) => actions.commitTime(i, d)}
          onCancel={actions.cancelEdit}
        />
      ) : (
        <span
          data-chip
          onDoubleClick={(e) => { e.stopPropagation(); if (!readOnly) actions.editTime(i) }}
          title={marks.lineOut ? 'Starts before a line above it' : readOnly ? (l.estimated ? 'Estimated timing' : undefined)
            : isFollowed(l) && start !== null ? 'Timed along with the part it repeats. Stamp its start if it comes in earlier or later'
              : l.copied && start !== null ? 'Timed the same as the part it repeats. Stamp it again to move it, and what was filled in after it'
              : l.estimated ? 'Estimated timing. Double-click to type a time' : 'Double-click to type a time'}
          className={`w-[62px] shrink-0 font-mono text-[11px] tabular-nums transition-colors ${l.estimated || ((l.copied || isFollowed(l)) && start !== null) ? 'italic' : ''} ${
            marks.lineOut ? `text-amber-300 ${ORDER_MARK}` : now ? 'text-accent' : start === null ? 'text-text-muted/50' : `text-text-muted ${canSeek ? 'group-hover:text-accent' : ''}`
          } ${marks.lineMoved && !marks.lineOut ? MOVED_MARK : ''}`}
        >
          {start === null ? '–:––.––' : `${l.estimated || l.copied || isFollowed(l) ? '~' : ''}${lrcStamp(start)}`}
        </span>
      )}
      {editing === 'text' ? (
        <EditField
          initial={l.text}
          placeholder="Lyric line"
          className="flex-1 min-w-0 text-[14px]"
          onCommit={(d) => actions.commitText(i, d)}
          onCancel={actions.cancelEdit}
        />
      ) : (
        <span className={`flex-1 min-w-0 ${under ? 'pl-5 text-[13px]' : 'text-[15px]'} font-medium leading-snug transition-colors duration-300 ${tone}`}>
          {words && ws.length
            ? ws.map((w, j) => {
              const picked = sel === j
              const next = cursor === j
              const out = wordsOut?.has(j)
              const moved = wordsMoved?.has(j)
              // The word being sung is a solid chip, so it's easy to follow;
              // the ones sung before it stay in the accent color.
              const current = now && (j === litWord || j === litAdlib)
              const sung = now && sungBefore(j)
              // Dimmed the way the players dim adlibs, and faded when out of the pass.
              const dim = current ? 1 : (w.start === null ? 0.55 : 1) * (adlib[j] ? ADLIB_OPACITY : 1) * (!faded && outOfPass(j) ? 0.45 : 1)
              return (
                <span key={j}>
                  <span
                    onClick={(e) => { e.stopPropagation(); actions.pick({ line: i, word: j }) }}
                    title={`${adlib[j] ? 'Adlib · ' : ''}${w.start === null ? 'No time yet' : `${lrcStamp(w.start)}${w.estimated ? ' · estimated' : ''}${w.copied ? ' · copied from a repeat' : ''}${out ? ' · before a word above it' : ''}`}`}
                    style={dim < 1 ? { opacity: dim } : undefined}
                    className={`rounded-sm px-px transition-colors duration-100 ${
                      current ? 'bg-accent text-white ring-2 ring-accent' : `hover:bg-surface-raised ${sung ? 'text-accent' : now ? 'text-text-secondary' : ''}`
                    } ${
                      out ? ORDER_MARK : moved ? MOVED_MARK : w.estimated || (w.copied && w.start !== null) ? ESTIMATED_MARK : ''
                    } ${picked && current ? '!ring-white/80' : picked ? 'bg-accent/20 ring-1 ring-accent/60 !text-text-primary !opacity-100' : next ? 'outline outline-1 outline-dashed outline-accent/50' : ''} ${
                      flash === j ? '!bg-accent/30' : ''
                    }`}
                  >
                    {w.text}
                  </span>
                  {j < ws.length - 1 ? ' ' : ''}
                </span>
              )
            })
            : <span className={l.estimated && l.text ? ESTIMATED_MARK : undefined}>
              {l.text ? splitAdLibs(l.text).map((seg, k) => (
                <span key={k} style={seg.adLib ? { opacity: ADLIB_OPACITY } : undefined}>{seg.text}</span>
              )) : '♪'}
            </span>}
        </span>
      )}
      {editText && editing === null && (
        <button
          onClick={(e) => { e.stopPropagation(); actions.remove(i) }}
          title="Remove this line"
          className="shrink-0 self-center p-1 rounded text-text-muted opacity-0 group-hover:opacity-60 hover:!opacity-100 hover:text-red-400 transition-opacity"
        >
          <X size={12} />
        </button>
      )}
    </div>
  )
})

/** An inline field that commits on Enter or blur and gives up on Escape. */
function EditField({ initial, placeholder, className, onCommit, onCancel }: {
  initial: string
  placeholder: string
  className: string
  onCommit: (draft: string) => void
  onCancel: () => void
}): JSX.Element {
  const [draft, setDraft] = useState(initial)
  const done = useRef(false)
  return (
    <input
      autoFocus
      value={draft}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={() => { if (!done.current) { done.current = true; onCommit(draft) } }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') { e.stopPropagation(); done.current = true; onCancel() }
      }}
      className={`rounded border border-accent/50 bg-surface-overlay px-1.5 py-0.5 text-text-primary focus:outline-none ${className}`}
    />
  )
}
