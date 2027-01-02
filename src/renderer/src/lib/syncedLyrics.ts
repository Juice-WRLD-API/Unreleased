// The Synced lyrics tool's model of an LRC: lines with an optional start, and
// in word mode the words of each line with optional starts of their own. The
// Synced lyrics dialog's Sync tab (which the song editor's Sync opens) edits
// through it, and a Whisper result's preview plays along with it.
//
// Reading keeps each line as it was, so a line nothing touched is written back
// exactly as read; a stamped or moved one is rewritten as `[m:ss.xx] text`, or
// with word times as `[m:ss.xx] <m:ss.xx>word <m:ss.xx>word<m:ss.xx>` (enhanced
// LRC, the format a generated word sync downloads as). The last stamp is when
// the line ends.
//
// Stamping sets a time wherever the audio is, even out of order (the tool
// marks those). Nudging keeps the order by pushing: a word moved into the
// next one pushes it along, and that one the next, on into the lines below
// (or back up, moving earlier).
//
// Adlibs: a line wholly in brackets sung over the line above is a background
// line (lyricBackground.ts). It keeps its own place in the order (nudges push
// only along their own kind of line), never becomes the lit line while it
// plays over another, and in word mode it is timed in a pass of its own
// (SyncPass), since it's sung while the line above is still being tapped.
// One written above the lyric it's sung over moves under it once stamped
// there (placeAdlib).
// Words in brackets inside a line ("I'm still here (yeah)") are adlibs too:
// that pass taps them, the lyrics pass skips them, but they keep the line's
// order, since the players light a line's words one after another.
//
// Repeats: a chorus is sung with the same spacing each time, so stamping the
// start of a line or section that repeats an earlier, timed one fills in the rest
// (stampAndFill), and one line's spacing can be pasted on another
// (pasteTiming). Times that came that way are marked `copied` until stamped
// or nudged; stamping the start of a copied line moves what was copied after
// it too. Times stamped or nudged in this session are marked `hand`. Once an
// earlier section has been timed this session, stamping the start of its
// repeat also replaces times that were only read in (a model's guesses),
// never ones made this session. A repeat that has rough times doesn't need
// that stamp: it follows the section as it's timed (followRepeats), and what it
// got that way is marked `auto`. Adlibs, tapped in a pass of their own once the
// lyrics have times, are timed in the later repeats as they're tapped
// (followAdlibs), each measured from where its lyric starts. The LRC can't hold the marks, so whoever
// keeps the lines as LRC carries them over with copiedKeys and withCopied.
import type { LyricsSegment } from './lyricsGenApi'
import { bracketedWords, isBackgroundText, leadLineEnd, lyricsEnd, sungPastNext, WORD_PACE } from './lyricBackground'

export interface SyncWord {
  text: string
  start: number | null
  estimated?: boolean
  /** Timed from a repeat, not by hand. */
  copied?: boolean
  /** Stamped or nudged in this session, not read in. */
  hand?: boolean
  /** Timed from a repeat that has no stamp of its own (followRepeats). Counts as read in. */
  auto?: boolean
}

export interface SyncLine {
  text: string
  start: number | null
  /** Word LRC's closing stamp: when the last word ends. */
  end: number | null
  /** Per-word timing; null on a line without any. Its words joined by spaces are `text`. */
  words: SyncWord[] | null
  /** Lyrics generation couldn't place this line, so its time is a guess. */
  estimated?: boolean
  /** Its start came from a repeat. */
  copied?: boolean
  /** Its start was stamped or nudged in this session. */
  hand?: boolean
  /** Its start came from a repeat that has no stamp of its own. */
  auto?: boolean
  /** The line as read, written back while nothing changes it. */
  raw?: string
  /** Not a lyric: a tag like [ar: Juice WRLD], or an empty line with no time. Kept, never shown. */
  hidden?: boolean
}

/** A word of a line, or (`word` null) the whole line. Indexes from 0 into the full list. */
export interface SyncTarget { line: number; word: number | null }
export type SyncMode = 'lines' | 'words'
/** Which lines tapping goes through in word mode: the lyrics, skipping lines
 *  wholly in brackets, or only those (the adlibs). Absent: every line. */
export type SyncPass = 'lead' | 'adlibs'

const TIME = String.raw`(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)`
const LINE_RE = new RegExp(String.raw`^\s*\[${TIME}\][ \t]?(.*)$`)
const WORD_TAG = new RegExp(String.raw`<${TIME}>`, 'g')
const HAS_WORD_TAG = new RegExp(String.raw`<${TIME}>`)
const META_RE = /^\s*\[[a-z#]+\s*:[^\]]*\]\s*$/i
/** The smallest gap a nudge keeps between two starts: one LRC centisecond. */
const GAP = 0.01

const seconds = (m: string, s: string): number => Number(m) * 60 + Number(s.replace(':', '.'))
const cs = (t: number): number => Math.round(Math.max(0, t) * 100) / 100

/** 83.4 -> "1:23.40", the way the catalogue writes LRC. */
export function lrcStamp(sec: number): string {
  const c = Math.round(Math.max(0, sec) * 100)
  return `${Math.floor(c / 6000)}:${((c % 6000) / 100).toFixed(2).padStart(5, '0')}`
}

/** A typed time: "1:23.40", "1:23", "0:01:26" (h:mm:ss), "83.4" -> seconds;
 *  null when it isn't a time. Two colons are hours, not LRC's old m:ss:cc. */
export function parseStamp(raw: string): number | null {
  const v = raw.trim()
  const m = /^(?:(\d+):)?(\d+):(\d{1,2})(?:\.(\d{1,3}))?$/.exec(v)
  if (m) {
    const [, h, min, sec, frac] = m
    if (Number(sec) >= 60 || (h !== undefined && Number(min) >= 60)) return null
    return (Number(h ?? 0) * 60 + Number(min)) * 60 + Number(sec) + (frac ? Number(`0.${frac}`) : 0)
  }
  return /^\d+(?:\.\d+)?$/.test(v) ? Number(v) : null
}

const splitWords = (text: string): string[] => text.trim().split(/\s+/).filter(Boolean)

function readLine(raw: string): SyncLine {
  const m = LINE_RE.exec(raw)
  if (!m) {
    const text = raw.trim()
    return { text, start: null, end: null, words: null, raw, hidden: !text || META_RE.test(raw) }
  }
  const start = seconds(m[1], m[2])
  const body = m[3]
  if (!HAS_WORD_TAG.test(body)) return { text: body.trim(), start, end: null, words: null, raw }
  const words: SyncWord[] = []
  const add = (text: string, at: number | null): void => {
    splitWords(text).forEach((w, i) => words.push({ text: w, start: i === 0 ? at : null }))
  }
  let at: number | null = null
  let from = 0
  for (const t of body.matchAll(WORD_TAG)) {
    add(body.slice(from, t.index), at)
    at = seconds(t[1], t[2])
    from = (t.index ?? 0) + t[0].length
  }
  const tail = body.slice(from)
  let end: number | null = null
  if (tail.trim()) add(tail, at)
  else end = at
  return { text: words.map((w) => w.text).join(' '), start, end, words, raw }
}

export function parseSyncedLyrics(lrc: string): SyncLine[] {
  return lrc ? lrc.split(/\r?\n/).map(readLine) : []
}

function writeLine(l: SyncLine): string {
  if (l.raw !== undefined) return l.raw
  const start = lineStart(l)
  if (start === null) return l.text
  if (!l.words?.some((w) => w.start !== null)) return `[${lrcStamp(start)}] ${l.text}`.trimEnd()
  const body = l.words.map((w) => (w.start !== null ? `<${lrcStamp(w.start)}>` : '') + w.text).join(' ')
  return `[${lrcStamp(start)}] ${body}${l.end !== null ? `<${lrcStamp(l.end)}>` : ''}`
}

export const serializeSyncedLyrics = (lines: SyncLine[]): string => lines.map(writeLine).join('\n')

/** Plain lyrics as untimed lines, one per non-empty line. */
export const linesFromPlain = (text: string): SyncLine[] =>
  text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((t) => ({ text: t, start: null, end: null, words: null }))

/** The words of an LRC with every time taken out. */
export const plainOf = (lines: SyncLine[]): string => lines.filter((l) => !l.hidden && l.text).map((l) => l.text).join('\n')

// ── Reading the timing ──

/** When a line starts: its own stamp, else its first stamped word's. */
export function lineStart(l: SyncLine): number | null {
  if (l.start !== null) return l.start
  return l.words?.find((w) => w.start !== null)?.start ?? null
}

/** The latest stamp in a line. */
function lastStart(l: SyncLine): number | null {
  let t = lineStart(l)
  for (const w of l.words ?? []) if (w.start !== null && (t === null || w.start > t)) t = w.start
  return t
}

/** The last word of a line to be sung, and how many words go from it on one
 *  stamp. Not always the last one written: "(Let's go)" at the end of a line
 *  can come in over the words before it. */
function lastSung(l: SyncLine): { start: number; count: number } | null {
  let out: { start: number; count: number } | null = null
  let latest = false
  for (const w of l.words ?? []) {
    if (w.start !== null) {
      latest = !out || w.start >= out.start
      if (latest) out = { start: w.start, count: 1 }
    } else if (latest) out!.count++
  }
  return out
}

/** A line's words, timed or not. */
export const wordsOf = (l: SyncLine): SyncWord[] => l.words ?? splitWords(l.text).map((text) => ({ text, start: null }))

export function targetStart(lines: SyncLine[], t: SyncTarget): number | null {
  const l = lines[t.line]
  if (!l) return null
  return t.word === null ? lineStart(l) : wordsOf(l)[t.word]?.start ?? null
}

/** Does any line carry word times? */
export const hasWordTiming = (lines: SyncLine[]): boolean => lines.some((l) => l.words?.some((w) => w.start !== null))

const visible = (l: SyncLine | undefined): boolean => !!l && !l.hidden
/** Lines that have words to time in word mode. */
const wordy = (l: SyncLine | undefined): boolean => visible(l) && !!l!.text

/** A shown line wholly in brackets. */
export const isAdlibLine = (l: SyncLine | undefined): boolean => wordy(l) && isBackgroundText(l!.text)

/** Which words of a line are adlibs: the ones in brackets. */
export const adlibWords = (l: SyncLine | undefined): boolean[] => (wordy(l) ? bracketedWords(wordsOf(l!).map((w) => w.text)) : [])

/** Adlibs in the lyrics: runs of bracketed words, a whole bracketed line being one. */
export function adlibCount(lines: SyncLine[]): number {
  let n = 0
  for (const l of lines) adlibWords(l).forEach((a, j, all) => { if (a && !all[j - 1]) n++ })
  return n
}

/** The words of line `i` a pass taps (all of them with no pass), in order. */
function passWords(lines: SyncLine[], i: number, pass?: SyncPass): number[] {
  const l = lines[i]
  if (!wordy(l)) return []
  const ws = wordsOf(l)
  if (!pass) return ws.map((_, j) => j)
  return adlibWords(l).flatMap((a, j) => (a === (pass === 'adlibs') ? [j] : []))
}

/**
 * The background lines, each with the line it's sung over: bracketed lines
 * starting while the word-timed line above is still sung. The players' rule
 * (parseLrc), on the tool's lines: an untimed line counts for nothing, since
 * it's written out without a time.
 */
export function backgroundLines(lines: SyncLine[]): Map<number, number> {
  const out = new Map<number, number>()
  let lead = -1
  lines.forEach((l, i) => {
    const s = visible(l) ? lineStart(l) : null
    if (s === null) return
    const owner = lines[lead]
    const last = owner ? lastSung(owner) : null
    const from = owner ? lineStart(owner) : null
    if (owner?.text && last && from !== null && isBackgroundText(l.text)
      && s >= from && s < leadLineEnd(last.start, last.count, owner.end)) {
      out.set(i, lead)
      return
    }
    lead = i
  })
  return out
}

/** The line sung at `t`: the one with the latest start at or before it.
 *  Background lines (`skip`) never are: the line they're sung over stays lit. */
export function lineAt(lines: SyncLine[], t: number, skip?: { has: (line: number) => boolean }): number {
  let lit = -1
  let best = -Infinity
  lines.forEach((l, i) => {
    const s = visible(l) && !skip?.has(i) ? lineStart(l) : null
    if (s !== null && s <= t && s >= best) { best = s; lit = i }
  })
  return lit
}

/** Lines still being sung at `t` though `lead`, a later one, has come in over
 *  them: the players keep these lit too, by the same rule (sungPastNext).
 *  Background lines have backgroundAt. */
export function heldAt(lines: SyncLine[], t: number, background: { has: (line: number) => boolean }, lead: number): number[] {
  const out: number[] = []
  let next: number | null = null
  for (let i = lead; i >= 0; i--) {
    const l = lines[i]
    const s = visible(l) && !background.has(i) ? lineStart(l) : null
    if (s === null) continue
    const last = lastSung(l)
    if (next !== null && last && s <= t) {
      const end = sungPastNext(last.start, last.count, l.end, next)
      if (end !== null && end > t) out.unshift(i)
    }
    next = s
  }
  return out
}

/** Whether a held line's own lyrics are still sung at `t`, not just an adlib
 *  in it: the players' rule (lyricsEnd). */
export function lyricsHeldAt(lines: SyncLine[], i: number, t: number, background: { has: (line: number) => boolean }): boolean {
  for (let n = i + 1; n < lines.length; n++) {
    const next = visible(lines[n]) && !background.has(n) ? lineStart(lines[n]) : null
    if (next !== null) return t < lyricsEnd(wordsOf(lines[i]), lines[i].end, next)
  }
  return true
}

/** Until when a background line counts as sung: the same rule as its lead's
 *  (closing stamp, else last timed word plus pace and a held note). */
function backgroundEnd(l: SyncLine): number | null {
  const last = lastSung(l)
  const from = last?.start ?? lineStart(l)
  return from === null ? null : leadLineEnd(from, last?.count ?? wordsOf(l).length, l.end)
}

/** The background line sung at `t`, or -1: the latest one of `lead`, or one
 *  of an earlier line whose own words are still being sung after the next
 *  line came in. */
export function backgroundAt(lines: SyncLine[], t: number, background: Map<number, number>, lead: number): number {
  let lit = -1
  let best = -Infinity
  for (const [i, owner] of background) {
    const l = lines[i]
    if (!visible(l)) continue
    const s = lineStart(l)
    if (s === null || s > t || s < best) continue
    if (owner !== lead && !(t < (backgroundEnd(l) ?? -Infinity))) continue
    best = s
    lit = i
  }
  return lit
}

/** When each word of a line lights: an untimed word with the one before it,
 *  and the first with the line. */
export function wordTimes(l: SyncLine): (number | null)[] {
  let at = l.start
  return wordsOf(l).map((w) => (at = w.start ?? at))
}

/**
 * The word of a line sung at `t`: the latest to start, not the furthest
 * along, since an adlib at the end can come in over the words before it.
 * `only` keeps to the lyrics or to the adlibs in brackets inside the line, so
 * each can have a box of its own (a line wholly in brackets is all lyrics).
 * An adlib is lit only while it's sung: up to the next word of its brackets,
 * the line's closing stamp when it ends the line, else an easy pace.
 */
export function wordAt(l: SyncLine, t: number, only?: 'lead' | 'adlibs'): number {
  if (!only) {
    let lit = -1
    let best = -Infinity
    wordTimes(l).forEach((at, j) => {
      if (at !== null && at <= t && at >= best) { best = at; lit = j }
    })
    return lit
  }
  const ws = wordsOf(l)
  const voice = new Set(voiceOf(l))
  const mine = (j: number): boolean => voice.has(j) === (only === 'lead')
  let lit = -1
  let best = -Infinity
  // An untimed word lights with the one before it of its own kind.
  let at = only === 'lead' ? l.start : null
  ws.forEach((w, j) => {
    if (!mine(j)) return
    if (w.start !== null) at = w.start
    else if (only === 'adlibs' && !mine(j - 1)) at = null
    if (at === null || at > t || at < best) return
    if (only === 'adlibs') {
      let k = j + 1
      while (k < ws.length && mine(k) && ws[k].start === null) k++
      const next = k < ws.length && mine(k) ? ws[k].start : null
      const until = next ?? (k >= ws.length && l.end !== null && l.end > at ? l.end : at + WORD_PACE * (k - j))
      if (t >= until) return
    }
    best = at
    lit = j
  })
  return lit
}

/** The next or previous line (lines mode) or word, words running on across
 *  lines; in word mode, only into lines of `pass`. */
export function stepTarget(lines: SyncLine[], t: SyncTarget, by: 1 | -1, mode: SyncMode, pass?: SyncPass): SyncTarget {
  if (mode === 'lines') {
    for (let i = t.line + by; i >= 0 && i < lines.length; i += by) if (visible(lines[i])) return { line: i, word: null }
    return t
  }
  // From a whole line, down is its first word and up the last word above.
  const here = passWords(lines, t.line, pass)
  const j = t.word === null
    ? (by > 0 ? here[0] : undefined)
    : by > 0 ? here.find((k) => k > t.word!) : here.filter((k) => k < t.word!).pop()
  if (j !== undefined) return { line: t.line, word: j }
  for (let i = t.line + by; i >= 0 && i < lines.length; i += by) {
    const ws = passWords(lines, i, pass)
    if (ws.length) return { line: i, word: by > 0 ? ws[0] : ws[ws.length - 1] }
  }
  return t
}

/** Where tapping starts: the first line or word without a time, else the
 *  first; in word mode, in a line of `pass`. */
export function firstTarget(lines: SyncLine[], mode: SyncMode, untimed = true, pass?: SyncPass): SyncTarget | null {
  let first: SyncTarget | null = null
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (mode === 'lines') {
      if (!visible(l)) continue
      first ??= { line: i, word: null }
      if (untimed && lineStart(l) === null) return { line: i, word: null }
    } else {
      const js = passWords(lines, i, pass)
      if (!js.length) continue
      first ??= { line: i, word: js[0] }
      const ws = wordsOf(l)
      const j = js.find((k) => ws[k].start === null)
      if (untimed && j !== undefined) return { line: i, word: j }
    }
  }
  return untimed ? null : first
}

/** How much is timed: lines in lines mode, words in word mode (in lines of `pass`). */
export function syncProgress(lines: SyncLine[], mode: SyncMode, pass?: SyncPass): { done: number; total: number } {
  let done = 0
  let total = 0
  lines.forEach((l, i) => {
    if (mode === 'lines') {
      if (!visible(l)) return
      total++
      if (lineStart(l) !== null) done++
      return
    }
    const ws = wordsOf(l)
    for (const j of passWords(lines, i, pass)) {
      total++
      if (ws[j].start !== null) done++
    }
  })
  return { done, total }
}

export const targetKey = (t: SyncTarget): string => (t.word === null ? `${t.line}` : `${t.line}.${t.word}`)

/** Lyric stamps that start before a lyric above them: their keys (see
 *  targetKey). Adlibs, lines wholly in brackets or words in brackets inside a
 *  line, are left out: they're sung over the lyrics, so coming in before the
 *  end of a line is no mistake, and they don't count against the lyrics. */
export function outOfOrder(lines: SyncLine[]): Set<string> {
  const out = new Set<string>()
  let latest = -Infinity
  lines.forEach((l, i) => {
    if (!visible(l) || isAdlibLine(l)) return
    const voice = new Set(voiceOf(l))
    // The line's own start counts when it's its first lyric's.
    const s = l.start ?? lineStart(l)
    if (s !== null && voice.has(0)) {
      if (s < latest - 0.005) out.add(`${i}`)
      latest = Math.max(latest, s)
    }
    l.words?.forEach((w, j) => {
      if (w.start === null || !voice.has(j)) return
      if (w.start < latest - 0.005) out.add(`${i}.${j}`)
      latest = Math.max(latest, w.start)
    })
  })
  return out
}

// ── Changing the timing ──

/** A changed line: no longer written back as read. */
function touch(l: SyncLine, patch: Partial<SyncLine>): SyncLine {
  const { raw: _raw, ...rest } = l
  return { ...rest, ...patch }
}

const put = (lines: SyncLine[], i: number, l: SyncLine): SyncLine[] => lines.map((x, k) => (k === i ? l : x))

/** A line and everything timed in it `d` seconds later. */
function moveLine(l: SyncLine, d: number): SyncLine {
  return touch(l, {
    start: l.start === null ? null : cs(l.start + d),
    end: l.end === null ? null : cs(l.end + d),
    words: l.words?.map((w) => (w.start === null ? w : { ...w, start: cs(w.start + d), estimated: false })) ?? null,
    estimated: false,
  })
}

/** Sets a line or word to start at `time`. A line moves with its words; a
 *  line's start follows its first timed word when it had none, when the two
 *  started together, or when the word moves ahead of it. */
export function stampTarget(lines: SyncLine[], t: SyncTarget, time: number): SyncLine[] {
  const l = lines[t.line]
  if (!l) return lines
  const at = cs(time)
  if (t.word === null) {
    const from = lineStart(l)
    const moved = from === null ? touch(l, { start: at, estimated: false }) : moveLine(l, at - from)
    return put(lines, t.line, { ...moved, start: at, hand: true, auto: false })
  }
  const ws = wordsOf(l)
  const w = ws[t.word]
  if (!w) return lines
  const words = ws.map((x, k) => (k === t.word ? { ...x, start: at, estimated: false, hand: true, auto: false } : x))
  const leads = ws.slice(0, t.word).every((x) => x.start === null)
  const tied = l.start !== null && w.start !== null && Math.abs(l.start - w.start) < 0.005
  const start = leads && (l.start === null || tied || at < l.start) ? at : l.start
  const last = Math.max(...words.map((x) => x.start ?? -Infinity), start ?? -Infinity)
  return put(lines, t.line, touch(l, { words, start, end: l.end !== null && l.end <= last ? null : l.end, hand: start === at || l.hand, auto: start !== at && l.auto }))
}

// ── Repeats ──

/** A section this many lines long is looked for first when there are times to
 *  fill over. One line alone is enough too, but only from a line timed this
 *  session: it can be sung another way, and its old times may be right. */
const REPEAT_LINES = 2

/** Seconds a time can be off from where a repeat puts it and still be taken
 *  for the real one. Times made by a model can lose their place and put a
 *  whole chorus minutes away. */
const STRAY = 2

/** A line's own words, leaving out adlibs; all of them on an adlib line. */
function voiceOf(l: SyncLine): number[] {
  const marks = isAdlibLine(l) ? [] : adlibWords(l)
  return wordsOf(l).flatMap((_, j) => (marks[j] ? [] : [j]))
}

/** Words as compared between repeats: no capitals or punctuation. */
const sameText = (l: SyncLine, js: number[]): string => {
  const ws = wordsOf(l)
  return js.map((j) => ws[j].text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') || ws[j].text).join(' ')
}
const allWords = (l: SyncLine): number[] => wordsOf(l).map((_, j) => j)
const sameLine = (a: SyncLine, b: SyncLine): boolean => sameText(a, allWords(a)) === sameText(b, allWords(b))

/** The same entries of two lists, in order: the most that pair up, each `b` index with its `a` one. */
function pairUp(a: string[], b: string[]): Map<number, number> {
  const len = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let x = a.length - 1; x >= 0; x--) {
    for (let y = b.length - 1; y >= 0; y--) len[x][y] = a[x] === b[y] ? len[x + 1][y + 1] + 1 : Math.max(len[x + 1][y], len[x][y + 1])
  }
  const out = new Map<number, number>()
  for (let x = 0, y = 0; x < a.length && y < b.length;) {
    if (a[x] === b[y]) out.set(y++, x++)
    else if (len[x + 1][y] >= len[x][y + 1]) x++
    else y++
  }
  return out
}

/** The adlibs in brackets inside a line, one for each pair of brackets: their
 *  words, and a key that is the same for the same adlib at the same spot in the lyrics. */
function adlibsIn(l: SyncLine): { key: string; js: number[] }[] {
  if (isAdlibLine(l)) return []
  const ws = wordsOf(l)
  const out: { spot: number; js: number[] }[] = []
  let spot = 0
  adlibWords(l).forEach((a, j, all) => {
    if (!a) spot++
    else if (all[j - 1] && !(ws[j].text.startsWith('(') && ws[j - 1].text.includes(')'))) out[out.length - 1].js.push(j)
    else out.push({ spot, js: [j] })
  })
  return out.map((x) => ({ key: `${x.spot} ${sameText(l, x.js)}`, js: x.js }))
}

/** The adlib lines right under line `i`. */
function adlibLinesUnder(lines: SyncLine[], i: number): number[] {
  const out: number[] = []
  for (let k = i + 1; isAdlibLine(lines[k]); k++) out.push(k)
  return out
}

/** The adlib lines under `s` and `i` that are the same, as [under s, under i]. */
function sameUnder(lines: SyncLine[], s: number, i: number): [number, number][] {
  const from = adlibLinesUnder(lines, s)
  const to = adlibLinesUnder(lines, i)
  const text = (k: number): string => sameText(lines[k], allWords(lines[k]))
  return [...pairUp(from.map(text), to.map(text))].map(([y, x]) => [from[x], to[y]])
}

/** The word of `src` each word of `dst` takes its time from, or -1. An adlib
 *  pairs up with the same one at the same spot, whatever the line's other
 *  adlibs are. Null: the two don't fit. */
function pairWords(src: SyncLine, dst: SyncLine, anyWords: boolean): number[] | null {
  if (sameLine(src, dst)) return allWords(dst)
  const a = voiceOf(src)
  const b = voiceOf(dst)
  if (a.length !== b.length || !b.length || (!anyWords && sameText(src, a) !== sameText(dst, b))) return null
  const out = allWords(dst).map((j) => a[b.indexOf(j)] ?? -1)
  const [from, to] = [adlibsIn(src), adlibsIn(dst)]
  for (const [y, x] of pairUp(from.map((u) => u.key), to.map((u) => u.key))) to[y].js.forEach((j, n) => { out[j] = from[x].js[n] })
  return out
}

/** `dst` with the word times of `src`, `d` seconds later. */
function respace(src: SyncLine, dst: SyncLine, pairs: number[], d: number, overwrite: boolean): SyncLine {
  const from = wordsOf(src)
  const words = wordsOf(dst).map((w, j) => {
    const at = from[pairs[j]]?.start ?? null
    return at === null || (w.start !== null && !overwrite) ? w : { text: w.text, start: cs(at + d), copied: true }
  })
  const whole = pairs[pairs.length - 1] === from.length - 1
  const first = words.find((w) => w.start !== null)?.start ?? null
  return touch(dst, {
    words,
    start: dst.start ?? (pairs[0] === 0 && src.start !== null ? cs(src.start + d) : first),
    end: whole && src.end !== null ? cs(src.end + d) : overwrite ? null : dst.end,
    copied: dst.start === null || dst.copied,
  })
}

/** The time a line's own words start from. */
const voiceStart = (l: SyncLine): number | null => wordsOf(l)[voiceOf(l)[0]]?.start ?? null

const uncopied = (lines: SyncLine[], t: SyncTarget): SyncLine[] => {
  const l = lines[t.line]
  const first = t.word === null || t.word === voiceOf(l)[0]
  return put(lines, t.line, {
    ...l,
    copied: first ? false : l.copied,
    words: l.words?.map((w, j) => (j === (t.word ?? voiceOf(l)[0]) ? { ...w, copied: false } : w)) ?? null,
  })
}

/** Copied times of a line `d` seconds later; words timed by hand stay. */
function moveCopied(l: SyncLine, d: number): SyncLine {
  const last = l.words?.[l.words.length - 1]
  return touch(l, {
    start: l.copied && l.start !== null ? cs(l.start + d) : l.start,
    end: l.end !== null && (last ? last.copied : l.copied) ? cs(l.end + d) : l.end,
    words: l.words?.map((w) => (w.copied && w.start !== null ? { ...w, start: cs(w.start + d) } : w)) ?? null,
  })
}

/**
 * Stamps a target (stampTarget). When it starts a section that repeats an
 * earlier, fully timed one, the rest of the section is filled in with the
 * same spacing: only what has no time, up to the first line that has some.
 * `filled` is how many lines that was. Stamping the start of a line again
 * takes the times copied into it, and into the copied lines after it, along.
 * One that was timed somewhere else altogether (STRAY) fills its section in
 * too, over the lines that are as far off; `to` is then the last line filled.
 * One whose time was only read in, repeating a section timed this session
 * (stamped, nudged, pasted or filled), fills over every read-in time up to
 * the first time made this session; `to` is the last line filled there too.
 * Words left alone in a line that was gone over count as timed as well: they
 * were right as they were.
 * One line that repeats on its own is filled the same way, words only.
 */
export function stampAndFill(lines: SyncLine[], t: SyncTarget, time: number, mode: SyncMode, fill = true): { lines: SyncLine[]; filled: number; to?: number } {
  const l = lines[t.line]
  if (!l) return { lines, filled: 0 }
  const before = targetStart(lines, t)
  const out = uncopied(stampTarget(lines, t, time), t)
  const starts = t.word === null || t.word === voiceOf(l)[0]
  if (!starts) return { lines: out, filled: 0 }
  if (before === null) return fill && !isAdlibLine(l) ? fillRepeat(out, t, mode, 1) : { lines: out, filled: 0 }

  const d = cs(time) - before
  const was = t.word === null ? l : l.words?.[t.word]
  const wasCopied = was?.copied
  if (fill && !wasCopied && !isAdlibLine(l)) {
    // A time that was only read in (a model's guess): the repeat of a section
    // timed this session replaces the rest of the read-in times too. Also when
    // only this start was stamped before, with nothing to fill in from yet.
    const r = [
      fillRepeat(out, t, mode, REPEAT_LINES, false, true),
      Math.abs(d) > STRAY && fillRepeat(out, t, mode, REPEAT_LINES, true),
      fillRepeat(out, t, mode, 1, false, true),
    ].find((x) => x && x.filled)
    if (r) return r
  }
  if (t.word !== null) {
    const rest = moveCopied(l, d)
    const at = out[t.line]
    const tied = l.start !== null && Math.abs(l.start - before) < 0.005
    out[t.line] = {
      ...at,
      start: l.copied && !tied ? rest.start : at.start,
      end: rest.end !== null && rest.end > (lastStart(rest) ?? Infinity) ? rest.end : at.end,
      words: at.words!.map((w, j) => (j === t.word ? w : rest.words?.[j] ?? w)),
    }
  }
  if (!isAdlibLine(l)) {
    for (let i = t.line + 1; i < out.length; i++) {
      if (!wordy(out[i])) continue
      if (out[i].copied) out[i] = moveCopied(out[i], d)
      else if (!isAdlibLine(out[i])) break
    }
  }
  return { lines: out, filled: 0 }
}

/** `least`: how many lines have to repeat. `replace`: also over times that
 *  are nowhere near where the repeat puts them. `fresh`: only from a section timed this session, over every time
 *  that was only read in (one made this session ends the fill). */
function fillRepeat(lines: SyncLine[], t: SyncTarget, mode: SyncMode, least: number, replace = false, fresh = false): { lines: SyncLine[]; filled: number; to?: number } {
  const none = { lines, filled: 0 }
  const words = mode === 'words'
  const shown = lines.flatMap((l, i) => (wordy(l) && !isAdlibLine(l) ? [i] : []))
  const keys = shown.map((i) => sameText(lines[i], voiceOf(lines[i])))
  const voiced = (i: number): (number | null)[] => voiceOf(lines[i]).map((j) => wordsOf(lines[i])[j].start)
  /** Made this session; with `fresh` off every time counts. */
  const ours = (x: { hand?: boolean; copied?: boolean }): boolean => !fresh || !!(x.hand || x.copied)
  /** The voiced times that count: with `fresh`, only those made this session. */
  const own = (i: number): (number | null)[] => voiceOf(lines[i]).map((j) => { const w = wordsOf(lines[i])[j]; return ours(w) ? w.start : null })
  const ownStart = (i: number): number | null => (ours(lines[i]) ? lineStart(lines[i]) : null)
  // Nothing is replaced by times that are out of order themselves.
  const wrong = replace ? new Set([...outOfOrder(lines)].map((k) => parseInt(k))) : null
  const timed = (i: number): boolean => !wrong?.has(i) && (words ? voiced(i).every((s) => s !== null) : lineStart(lines[i]) !== null)
  /** Worked on past its first word. A start alone may be all that was stamped so far. */
  const begun = (i: number): boolean => own(i).slice(1).some((s) => s !== null)
  /** Gone over this session: words that were right as read in are left alone, so not every one has to be stamped. */
  const done = (i: number): boolean => !fresh || (!words ? ownStart(i) !== null : voiceOf(lines[i]).length > 1 ? begun(i) : own(i)[0] !== null)
  const here = shown.indexOf(t.line)
  if (here < 0 || (!replace && words && begun(t.line))) return none

  // The longest earlier section that reads the same; the first of those. It
  // ends on a line gone over; ones before that left alone were right too, as
  // long as they're in order with the times around them.
  let from = -1
  let count = least - 1
  for (let a = 0; a < here; a++) {
    let n = 0
    let last = { start: -Infinity, ours: true }
    const follows = (i: number): boolean => !fresh || (words ? voiceOf(lines[i]).map((j) => wordsOf(lines[i])[j]) : [lines[i]]).every((x) => {
      const next = { start: words ? x.start! : lineStart(lines[i])!, ours: ours(x) }
      if (next.start < last.start - 0.005) return next.ours && last.ours
      last = next
      return true
    })
    for (let k = 0; here + k < shown.length && a + k < here && keys[a + k] === keys[here + k] && timed(shown[a + k]) && follows(shown[a + k]); k++) {
      if (done(shown[a + k])) n = k + 1
    }
    if (n > count) { from = a; count = n }
  }
  if (from < 0) return none

  const source = lines[shown[from]]
  const by = targetStart(lines, t)! - (words && t.word !== null ? voiceStart(source)! : lineStart(source)!)
  const out = lines.slice()
  /** Line `i` without the times `fresh` fills over from `src`: its own words,
   *  and adlibs `src` has a time from this session for. The stamped word stays. */
  const unread = (src: SyncLine, i: number): SyncLine => {
    const l = lines[i]
    if (!fresh || !words || !l.words) return l
    const voice = new Set(voiceOf(l))
    const pairs = pairWords(src, l, false)
    const given = (j: number): boolean => { const w = wordsOf(src)[pairs?.[j] ?? -1]; return !!w && w.start !== null && ours(w) }
    const drop = l.words.map((w, j) => (voice.has(j) || given(j)) && w.start !== null && !ours(w) && !(i === t.line && j === t.word))
    if (!drop.some(Boolean)) return l
    return touch(l, {
      start: i === t.line || ours(l) ? l.start : null,
      end: null,
      words: l.words.map((w, j) => (drop[j] ? { text: w.text, start: null } : w)),
    })
  }
  const give = (src: SyncLine, i: number, d: number, dst = unread(src, i)): void => {
    if (!words) {
      const at = cs(lineStart(src)! + d)
      const from = lineStart(dst)
      if (from === null) out[i] = touch(dst, { start: at, copied: true })
      else if (fresh && i !== t.line && !ours(dst)) out[i] = { ...moveLine(dst, at - from), start: at, copied: true }
      return
    }
    const pairs = pairWords(src, dst, false)
    if (pairs) out[i] = respace(src, dst, pairs, d, false)
  }
  const off = (a: number | null, b: number | null, d: number): boolean => a !== null && b !== null && Math.abs(a - b - d) > STRAY
  const strayed = (s: number, i: number, d: number): boolean => off(lineStart(lines[i]), lineStart(lines[s]), d)
    || (words && voiced(i).some((x, j) => off(x, voiced(s)[j], d)))
  /** Line `i` timed over from `s`. An adlib `s` doesn't have keeps its time only where it's near the line. */
  const retime = (s: number, i: number, d: number): void => {
    const l = lines[i]
    if (!words) { out[i] = { ...moveLine(l, lineStart(lines[s])! + d - lineStart(l)!), copied: i !== t.line }; return }
    const times = wordsOf(lines[s]).flatMap((w) => (w.start === null ? [] : [w.start + d]))
    const voice = new Set(voiceOf(l))
    const near = (x: number | null): boolean => x !== null && x >= Math.min(...times) - STRAY && x <= Math.max(...times) + STRAY
    give(lines[s], i, d, touch(l, {
      start: i === t.line ? targetStart(lines, t) : null,
      end: null,
      words: wordsOf(l).map((w, j) => ((i === t.line && j === t.word) || (!voice.has(j) && near(w.start)) ? w : { text: w.text, start: null })),
    }))
  }
  let filled = 0
  let to = t.line
  let changed = 0
  for (let n = 0; n < count; n++) {
    const s = shown[from + n]
    const i = shown[here + n]
    if (replace && strayed(s, i, by)) {
      retime(s, i, by)
      filled++
      changed++
      to = i
      for (const [x, y] of sameUnder(lines, s, i)) {
        if (lineStart(lines[x]) === null) continue
        if (lineStart(lines[y]) === null) give(lines[x], y, by)
        else if (strayed(x, y, by)) retime(x, y, by)
      }
      continue
    }
    if (n > 0 && (words ? own(i).some((x) => x !== null) : ownStart(i) !== null)) break
    // A line that already has a time of its own keeps it; its words go from there.
    const kept = n > 0 && (!fresh || ours(lines[i])) ? lineStart(lines[i]) : null
    const d = kept === null ? by : kept - lineStart(lines[s])!
    give(lines[s], i, d)
    filled++
    to = i
    // The adlib lines under it that are the same.
    const has = (x: number): boolean => (fresh ? own(x).some((v) => v !== null) || ownStart(x) !== null : lineStart(lines[x]) !== null)
    for (const [x, y] of sameUnder(lines, s, i)) if (has(x) && !has(y)) give(lines[x], y, d)
  }
  if (replace) return changed ? { lines: out, filled, to } : none
  const any = filled > 1 || (words && voiceOf(source).length > 1)
  return any ? { lines: out, filled, ...(fresh ? { to } : {}) } : none
}

/** Timed from a repeat without a stamp of its own (followRepeats), and not gone over since. */
export const isFollowed = (l: SyncLine | undefined): boolean => !!l?.auto && !l.hand && !l.copied

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Made here: by hand, or filled in from a stamp. */
const madeHere = (x: { hand?: boolean; copied?: boolean }): boolean => !!(x.hand || x.copied)
/** A line's own words, leaving out adlibs. */
const voicedWords = (l: SyncLine): SyncWord[] => { const ws = wordsOf(l); return voiceOf(l).map((j) => ws[j]) }

/** The parts of the lyrics that read the same. Places are indexes into `shown`, the lines that aren't adlibs. */
function repeatsOf(lines: SyncLine[], mode: SyncMode) {
  const words = mode === 'words'
  const shown = lines.flatMap((l, i) => (wordy(l) && !isAdlibLine(l) ? [i] : []))
  const keys = shown.map((i) => sameText(lines[i], voiceOf(lines[i])))
  /** Gone over here, at least in part. */
  const worked = (l: SyncLine): boolean => (words ? voicedWords(l).some(madeHere) : madeHere(l))
  /** Timed all through and in order, so it can be followed. A line half gone over may not be yet. */
  const ready = (l: SyncLine): boolean => (words
    ? voicedWords(l).every((w, j, ws) => w.start !== null && (!j || w.start >= ws[j - 1].start! - 0.005))
    : lineStart(l) !== null)
  /** How far the lines around `a` and `b` read the same, without the two parts running into each other. */
  const matchAround = (a: number, b: number): { back: number; ahead: number } => {
    let back = 0
    while (a - back > 0 && b - back - 1 > a && keys[a - back - 1] === keys[b - back - 1]) back++
    let ahead = 1
    while (b + ahead < shown.length && a + ahead < b - back && keys[a + ahead] === keys[b + ahead]) ahead++
    return { back, ahead }
  }
  /** Timed itself, not filled in from another: a copy of a copy adds up what's off in both. */
  const original = (l: SyncLine): boolean => ready(l) && !(words ? voicedWords(l).some((w) => w.copied) : l.copied)
  /** The earlier lines gone over here that `b` repeats: only originals, while there are any. */
  const sourcesOf = (b: number): number[] => {
    const all = keys.flatMap((k, a) => (a < b && k === keys[b] && worked(lines[shown[a]]) && ready(lines[shown[a]]) ? [a] : []))
    const own = all.filter((a) => original(lines[shown[a]]))
    return own.length ? own : all
  }
  /** The one of those whose part matches the longest, the first when several do; -1 when there's none. */
  const sourceOf = (b: number): number => {
    let best = -1
    let most = 0
    for (const a of sourcesOf(b)) {
      const { back, ahead } = matchAround(a, b)
      if (back + ahead > most) { most = back + ahead; best = a }
    }
    return best
  }
  return { shown, keys, worked, ready, original, matchAround, sourceOf }
}

/** Seconds a filled part has to be off from the times made by hand on both sides of it to be moved, and how far
 *  apart those two may be: a part sung again drifts a little from the first over its length. */
const FILL_OFF = 0.25
const FILL_AGREE = 0.3

/**
 * Puts right a filled part that was stamped too early or late, when some of it
 * was timed by hand since: words filled in between words timed by hand that
 * agree on where the part is, but not with the fill, move to where those say.
 * `line`: the one just changed; only its own part is looked at.
 */
export function settleRepeat(lines: SyncLine[], line: number, mode: SyncMode): SyncLine[] {
  if (mode !== 'words' || !wordy(lines[line]) || isAdlibLine(lines[line])) return lines
  const { shown, keys, original, matchAround } = repeatsOf(lines, mode)
  const b = shown.indexOf(line)
  // Measured against the part that has an original for the most of what was filled in.
  let a = -1
  let most = 0
  for (let x = 0; x < b; x++) {
    if (keys[x] !== keys[b]) continue
    const m = matchAround(x, b)
    let n = 0
    for (let k = -m.back; k < m.ahead; k++) if (original(lines[shown[x + k]]) && voicedWords(lines[shown[b + k]]).some((w) => w.copied)) n++
    if (n > most) { most = n; a = x }
  }
  if (a < 0) return lines
  const { back, ahead } = matchAround(a, b)
  const all: { i: number; j: number; from: number; to: number; w: SyncWord }[] = []
  for (let k = -back; k < ahead; k++) {
    const src = lines[shown[a + k]]
    if (!original(src)) continue
    const from = voicedWords(src)
    const i = shown[b + k]
    const ws = wordsOf(lines[i])
    voiceOf(lines[i]).forEach((j, n) => { if (ws[j].start !== null) all.push({ i, j, from: from[n].start!, to: ws[j].start!, w: ws[j] }) })
  }
  const byHand = all.flatMap((x, n) => (x.w.hand && !x.w.copied ? [{ n, at: x.from, d: x.to - x.from }] : []))
  const moves = new Map<number, Map<number, number>>()
  all.forEach((x, n) => {
    if (!x.w.copied) return
    const above = byHand.filter((h) => h.n < n).slice(-3)
    const below = byHand.filter((h) => h.n > n).slice(0, 3)
    if (!above.length || !below.length || above.length + below.length < 3) return
    const [p, q] = [median(above.map((h) => h.d)), median(below.map((h) => h.d))]
    const is = x.to - x.from
    if (Math.abs(p - q) > FILL_AGREE || Math.min(Math.abs(is - p), Math.abs(is - q)) < FILL_OFF || is > p !== is > q) return
    // From what the one side says to what the other does, over the time between them.
    const [a0, b0] = [above[above.length - 1].at, below[0].at]
    const by = p + (q - p) * Math.min(Math.max((x.from - a0) / Math.max(b0 - a0, 0.01), 0), 1) - is
    moves.set(x.i, (moves.get(x.i) ?? new Map<number, number>()).set(x.j, by))
  })
  if (!moves.size) return lines
  const out = lines.slice()
  for (const [i, by] of moves) {
    const l = lines[i]
    const own = [...by.values()]
    const voice = new Set(voiceOf(l))
    // What was filled in along with the words goes with them: adlibs, the line's start and end, adlib lines under it.
    const words = l.words!.map((w, j) => {
      const d = by.get(j) ?? (!voice.has(j) && w.copied ? own[own.length - 1] : 0)
      return d && w.start !== null ? { ...w, start: cs(w.start + d) } : w
    })
    out[i] = touch(l, {
      words,
      start: l.copied && l.start !== null ? cs(l.start + own[0]) : l.start,
      end: l.end !== null && l.words![l.words!.length - 1].copied ? cs(l.end + own[own.length - 1]) : l.end,
    })
    for (let n = i + 1; isAdlibLine(lines[n]); n++) if (lines[n].copied) out[n] = moveCopied(lines[n], own[own.length - 1])
  }
  return out
}

/**
 * Nudges a target (nudgeTarget). When it's the start of a line, what was
 * filled in after it goes along, like when it's stamped again: moving the
 * start of a repeat says where the whole of it is.
 */
export function nudgeAndFill(lines: SyncLine[], t: SyncTarget, delta: number): { lines: SyncLine[]; stopped: boolean } {
  const r = nudgeTarget(lines, t, delta)
  const l = lines[t.line]
  if (r.lines === lines || isAdlibLine(l) || (t.word !== null && t.word !== voiceOf(l)[0])) return r
  const d = targetStart(r.lines, t)! - targetStart(lines, t)!
  const out = r.lines.slice()
  if (t.word !== null && l.words) {
    // Over what the nudge pushed: these keep their spacing instead.
    const rest = moveCopied(l, d)
    out[t.line] = {
      ...out[t.line],
      end: l.words[l.words.length - 1].copied ? rest.end : out[t.line].end,
      words: out[t.line].words!.map((w, j) => (j !== t.word && l.words![j].copied ? rest.words![j] : w)),
    }
  }
  for (let i = t.line + 1; i < lines.length; i++) {
    if (!wordy(lines[i])) continue
    if (lines[i].copied) out[i] = moveCopied(lines[i], d)
    else if (!isAdlibLine(lines[i])) break
  }
  return { lines: out, stopped: r.stopped }
}

/** How close (seconds) the old times of a line that repeats on its own must be to
 *  the repeat's for it to be timed over unasked: it can be sung another way. */
const ALIKE = 0.35

/**
 * Times the later repeats of line `line`, which was just stamped or nudged,
 * without a stamp of their own. They already have rough times, and those say
 * where the repeat is: the middle one of the distances between its words and
 * the same words here. `before` is the lines before the change, so both sides
 * are rough and a guess that's always early is early on both.
 *
 * Only times that were read in (or came this way before) are replaced, marked
 * `auto`. They count as read in, so stamping the repeat's start still fills it
 * in from there. A repeat follows the longest earlier part it matches, like a
 * stamped one (fillRepeat). One with no times at all, or whose times don't
 * agree on a place, is left for a stamp. `followed`: lines timed this way for
 * the first time.
 */
export function followRepeats(before: SyncLine[], lines: SyncLine[], line: number, mode: SyncMode): { lines: SyncLine[]; followed: number } {
  const none = { lines, followed: 0 }
  if (!wordy(lines[line]) || isAdlibLine(lines[line]) || before.length !== lines.length) return none
  const words = mode === 'words'
  const { shown, keys, worked, ready, matchAround, sourceOf } = repeatsOf(lines, mode)
  const ours = madeHere
  const voiced = voicedWords

  /** How much later than the part around `a` the one around `b` is sung. */
  const distance = (a: number, b: number, back: number, ahead: number): number | null => {
    // From times made here if it has any, else from the last time it was followed, else from the rough ones.
    const by: number[][] = [[], [], []]
    const add = (from: number | null, to: number | null, x: SyncWord | SyncLine): void => {
      if (from !== null && to !== null) by[ours(x) ? 0 : x.auto ? 1 : 2].push(to - from)
    }
    for (let k = -back; k < ahead; k++) {
      const src = shown[a + k]
      const dst = before[shown[b + k]]
      const to = voiced(dst)
      if (!words || to.every((w) => w.start === null)) add(lineStart(before[src]), lineStart(dst), dst)
      else to.forEach((w, j) => add(voiced((ours(w) ? lines : before)[src])[j]?.start ?? null, w.start, w))
    }
    const tier = by.findIndex((xs) => xs.length)
    if (tier < 0) return null
    const d = median(by[tier])
    const near = (most: number): number => by[tier].filter((x) => Math.abs(x - d) <= most).length / by[tier].length
    if (d <= 0) return null
    if (tier < 2) return d
    if (back + ahead >= REPEAT_LINES) return near(STRAY) >= 0.5 ? d : null
    return by[tier].length > 2 && near(ALIKE) >= 0.75 ? d : null
  }

  const out = lines.slice()
  let followed = 0
  /** Line `i` timed like `s`, `d` seconds later. */
  const follow = (s: number, i: number, d: number): void => {
    const src = lines[s]
    const dst = out[i]
    let next: SyncLine
    if (!words) {
      if (ours(dst)) return
      const at = cs(lineStart(src)! + d)
      const from = lineStart(dst)
      next = { ...(from === null ? touch(dst, {}) : moveLine(dst, at - from)), start: at, auto: true }
    } else {
      const pairs = pairWords(src, dst, false)
      if (!pairs) return
      const from = wordsOf(src)
      const voice = new Set(voiceOf(dst))
      // An adlib in the line only when it was timed here: the lyrics are what was gone over.
      const ws = wordsOf(dst).map((w, j) => {
        const x = from[pairs[j]]
        return !x || x.start === null || ours(w) || (!voice.has(j) && !ours(x)) ? w : { text: w.text, start: cs(x.start + d), auto: true }
      })
      const keep = dst.start !== null && (ours(dst) || ours(ws[voiceOf(dst)[0]]))
      const last = Math.max(...ws.map((w) => w.start ?? -Infinity))
      const end = src.end !== null && pairs[pairs.length - 1] === from.length - 1 ? cs(src.end + d) : dst.end
      next = touch(dst, {
        words: ws,
        start: keep ? dst.start : pairs[0] === 0 && src.start !== null ? cs(src.start + d) : ws.find((w) => w.start !== null)?.start ?? null,
        end: end !== null && end > last ? end : null,
        estimated: false,
        auto: !keep,
      })
    }
    const times = (l: SyncLine): string => [l.start, l.end, ...wordsOf(l).map((w) => w.start)].join()
    if (times(next) === times(dst)) return
    if (!dst.auto) followed++
    out[i] = next
  }

  const p = shown.indexOf(line)
  if (!worked(lines[line]) || !ready(lines[line])) return none
  for (let q = p + 1; q < shown.length; q++) {
    if (keys[q] !== keys[p]) continue
    if (sourceOf(q) !== p) continue
    const { back, ahead } = matchAround(p, q)
    const by = distance(p, q, back, ahead)
    // The lines above it in the part too: one left alone was right as it was.
    for (let k = -back; k <= 0; k++) {
      const s = shown[p + k]
      const i = shown[q + k]
      const src = lines[s]
      const dst = lines[i]
      if (!ready(src)) continue
      let d = by
      if (words) {
        const to = voiced(dst)
        if (to.slice(1).some(ours)) continue
        // Only its start is set: the words go from there.
        if (ours(to[0])) d = to.length > 1 && to[0].start !== null ? to[0].start - voiced(src)[0].start! : null
        else if (lineStart(dst) !== null && (ours(dst) || to.every((w) => w.start === null))) d = lineStart(dst)! - lineStart(src)!
      } else if (back + ahead < REPEAT_LINES) d = null
      if (d === null || d <= 0) continue
      follow(s, i, d)
      // The same adlib lines under it that were timed here.
      for (const [x, y] of sameUnder(lines, s, i)) if (worked(lines[x]) && ready(lines[x]) && !worked(lines[y])) follow(x, y, d)
    }
  }
  return followed || out.some((l, i) => l !== lines[i]) ? { lines: out, followed } : none
}

/** An adlib sung over a lyric: words in brackets in its line, or an adlib line (`own`) under it. */
interface Adlib { line: number; key: string; js: number[]; own: boolean }

/**
 * Times the same adlibs in the other places a lyric is sung. `line` was just
 * stamped or nudged: an adlib line, or a lyric. Each adlib changed there is
 * timed the same way in every later repeat of its lyric, as long after that
 * repeat's lyrics start as it is here. Adlibs are tapped once the lyrics have
 * their times, so stamping the start of a repeat (stampAndFill) had nothing to
 * copy yet. One with only its first word timed by hand gets the rest from
 * there; one timed further by hand is left alone, and so is one whose lyric
 * has no time. A repeat goes by the earlier part it matches the longest, like
 * its lyrics do. What's filled is marked the way its lyric's start is
 * (`copied` or `auto`), so it goes along when that is stamped. `filled`: the
 * lines with an adlib timed this way for the first time.
 */
export function followAdlibs(before: SyncLine[], lines: SyncLine[], line: number, mode: SyncMode): { lines: SyncLine[]; filled: number[] } {
  const none = { lines, filled: [] }
  if (!wordy(lines[line]) || before.length !== lines.length) return none
  const words = mode === 'words'
  const { shown, keys, matchAround } = repeatsOf(lines, mode)
  let p = shown.length - 1
  while (p >= 0 && shown[p] > line) p--
  if (p < 0 || (shown[p] !== line && !adlibLinesUnder(lines, shown[p]).includes(line))) return none

  const adlibsOf = (i: number): Adlib[] => [
    ...(words ? adlibsIn(lines[i]).map((u) => ({ ...u, line: i, own: false })) : []),
    ...adlibLinesUnder(lines, i).map((k) => ({ line: k, key: `under ${sameText(lines[k], allWords(lines[k]))}`, js: allWords(lines[k]), own: true })),
  ]
  const wordsIn = (ls: SyncLine[], u: Adlib): SyncWord[] => { const ws = wordsOf(ls[u.line]); return u.js.map((j) => ws[j]) }
  const byHand = (x: SyncWord | SyncLine): boolean => !!x.hand && !x.copied
  const worked = (u: Adlib): boolean => (u.own && byHand(lines[u.line])) || (words && wordsIn(lines, u).some(byHand))
  const inOrder = (u: Adlib): boolean => {
    const at = wordsIn(lines, u).flatMap((w) => (w.start === null ? [] : [w.start]))
    return at.every((x, n) => !n || x >= at[n - 1] - 0.005)
  }
  /** How much later the lyric at `b` starts than the one at `a`. */
  const later = (a: SyncLine, b: SyncLine): number | null => {
    const [x, y] = [words ? voiceStart(a) : null, words ? voiceStart(b) : null]
    const [from, to] = x !== null && y !== null ? [x, y] : [lineStart(a), lineStart(b)]
    return from === null || to === null || to <= from ? null : to - from
  }

  const starts = (l: SyncLine): string => `${words ? voiceStart(l) : null} ${lineStart(l)}`
  const leadMoved = starts(before[shown[p]]) !== starts(lines[shown[p]])
  const times = (ls: SyncLine[], u: Adlib): string => [u.own ? ls[u.line].start : null, ...wordsIn(ls, u).map((w) => w.start)].join()
  const changed = (u: Adlib): boolean => leadMoved || times(before, u) !== times(lines, u)
  const here = adlibsOf(shown[p])
  if (!here.some(changed)) return none

  /** The adlibs of each earlier part that go with those of `b`, the best part first. */
  const partsOf = (b: number, mine: Adlib[]): { a: number; pairs: Map<number, Adlib> }[] => keys
    .flatMap((k, a) => {
      if (a >= b || k !== keys[b]) return []
      const { back, ahead } = matchAround(a, b)
      const theirs = adlibsOf(shown[a])
      const pairs = new Map([...pairUp(theirs.map((u) => u.key), mine.map((u) => u.key))].map(([y, x]) => [y, theirs[x]]))
      return [{ a, pairs, size: back + ahead }]
    })
    .sort((x, y) => y.size - x.size || x.a - y.a)

  const out = lines.slice()
  const filled = new Set<number>()
  /** Adlib `to` timed like `from`, `d` seconds later. */
  const time = (from: Adlib, to: Adlib, d: number, mark: { copied?: boolean; auto?: boolean }): void => {
    const src = lines[from.line]
    const l = out[to.line]
    const had = lineStart(l)
    if (!words) {
      if (byHand(l) || lineStart(src) === null) return
      const at = cs(lineStart(src)! + d)
      if (had === at) return
      out[to.line] = { ...(had === null ? touch(l, {}) : moveLine(l, at - had)), start: at, copied: false, auto: false, ...mark }
      if (had === null) filled.add(to.line)
      return
    }
    const given = wordsIn(lines, from)
    const mine = wordsIn(out, to)
    if (mine.slice(1).some(byHand)) return
    const begun = byHand(mine[0])
    // The line itself was put here by hand, with whatever it holds.
    if (!begun && to.own && byHand(l)) return
    if (begun) {
      if (given[0].start === null) return
      d = mine[0].start! - given[0].start
    }
    const ws = wordsOf(l).slice()
    let any = false
    to.js.forEach((j, n) => {
      if ((begun && !n) || given[n].start === null) return
      const at = cs(given[n].start! + d)
      if (ws[j].start === at) return
      if (ws[j].start === null) filled.add(to.line)
      ws[j] = { text: ws[j].text, start: at, ...mark }
      any = true
    })
    // A line stamped whole, with no words timed.
    const whole = to.own && !begun && src.start !== null ? cs(src.start + d) : null
    if (!any && (whole === null || whole === l.start)) return
    if (whole !== null && had === null) filled.add(to.line)
    const first = ws[0].start
    // A lyric's line starts with an adlib that comes first in it.
    const leads = !to.own && to.js[0] === 0 && first !== null && (l.start === null || first < l.start || l.start === wordsOf(l)[0].start)
    const last = Math.max(...ws.map((w) => w.start ?? -Infinity))
    const closes = src.end !== null && from.js[from.js.length - 1] === wordsOf(src).length - 1 && to.js[to.js.length - 1] === ws.length - 1
    const end = closes ? cs(src.end! + d) : l.end
    out[to.line] = touch(l, {
      words: ws.some((w) => w.start !== null) ? ws : l.words,
      start: whole ?? (leads ? first : l.start),
      end: end !== null && end > last ? end : null,
      ...(whole !== null ? { estimated: false, copied: false, auto: false, ...mark } : {}),
    })
  }

  for (let q = p; q < shown.length; q++) {
    if (keys[q] !== keys[p]) continue
    const lead = lines[shown[q]]
    const mine = q === p ? here : adlibsOf(shown[q])
    if (!mine.length) continue
    const parts = partsOf(q, mine)
    const start = (words && wordsOf(lead)[voiceOf(lead)[0]]) || lead
    const mark = madeHere(start) || madeHere(lead) ? { copied: true } : { auto: true }
    mine.forEach((u, y) => {
      if (q === p && !changed(u)) return
      const part = parts.find(({ pairs }) => { const from = pairs.get(y); return !!from && worked(from) && inOrder(from) })
      const from = part?.pairs.get(y)
      if (!part || !from || (q !== p && (part.a !== p || !changed(from)))) return
      const d = later(lines[shown[part.a]], lead)
      if (d !== null) time(from, u, d, mark)
    })
  }
  return out.some((l, i) => l !== lines[i]) ? { lines: out, filled: [...filled] } : none
}

/** Timed from a repeat, not gone over by hand since. */
export const isFilled = (w: SyncWord | undefined): boolean => !!w && w.start !== null && !w.hand && !!(w.copied || w.auto)

/**
 * Gives line `i` the word spacing of `src` (a line copied earlier), replacing
 * any it had. It starts where it already starts, or at `now` when it has no
 * time. The words can differ as long as there are as many. `error`: 'words'
 * when there aren't, 'start' when there's nowhere to start it.
 */
export function pasteTiming(lines: SyncLine[], i: number, src: SyncLine, now: number | null):
  { lines: SyncLine[]; error?: undefined } | { lines?: undefined; error: 'words' | 'start' } {
  const dst = lines[i]
  const pairs = dst && wordy(dst) ? pairWords(src, dst, true) : null
  if (!pairs) return { error: 'words' }
  const a = voiceStart(src) ?? lineStart(src)!
  const b = voiceStart(dst)
  const own = lineStart(dst)
  if (b === null && own === null && now === null) return { error: 'start' }
  const d = b !== null ? b - a : own !== null ? own - lineStart(src)! : now! - a
  // Its start stays only when the line has one; the words all come over.
  const next = uncopied(put(lines, i, respace(src, dst, pairs, d, true)), { line: i, word: null })
  // Pasted on purpose, so its start counts as timed this session, like the
  // `copied` rest: a repeat of this line can be filled in from it.
  const first = voiceOf(dst)[0]
  return { lines: put(next, i, { ...next[i], hand: true, words: next[i].words?.map((w, j) => (j === first ? { ...w, hand: true } : w)) ?? null }) }
}

/** Can a line's spacing be copied? */
export const hasSpacing = (l: SyncLine | undefined): boolean => !!l?.words?.some((w) => w.start !== null)

/** The targets (targetKey) whose times came from a repeat (and, prefixed
 *  `h`, those timed by hand this session, or `r`, those that followed a
 *  repeat), and those marks put back on the same lines read from their LRC. */
export const copiedKeys = (lines: SyncLine[]): Set<string> => new Set(lines.flatMap((l, i) => [
  ...(l.copied ? [`${i}`] : []), ...(l.hand ? [`h${i}`] : []), ...(l.auto ? [`r${i}`] : []),
  ...(l.words ?? []).flatMap((w, j) => [...(w.copied ? [`${i}.${j}`] : []), ...(w.hand ? [`h${i}.${j}`] : []), ...(w.auto ? [`r${i}.${j}`] : [])]),
]))
export const withCopied = (lines: SyncLine[], keys: Set<string>): SyncLine[] => (!keys.size ? lines : lines.map((l, i) => {
  const marked = (k: string): boolean => keys.has(k) || keys.has(`h${k}`) || keys.has(`r${k}`)
  const words = l.words?.some((_, j) => marked(`${i}.${j}`))
    ? l.words.map((w, j) => (marked(`${i}.${j}`) ? { ...w, copied: keys.has(`${i}.${j}`), hand: keys.has(`h${i}.${j}`), auto: keys.has(`r${i}.${j}`) } : w)) : l.words
  return words !== l.words || marked(`${i}`) ? { ...l, words, copied: keys.has(`${i}`), hand: keys.has(`h${i}`), auto: keys.has(`r${i}`) } : l
}))

/**
 * The marks (as copiedKeys) of lyrics that come without any. Lines this tool
 * changed are written its own way, and untouched ones as they were read, so in
 * lyrics with both the first kind were timed here. None when every line is
 * written this way: that says nothing (moving everything does it too). The
 * last such line is left out, as it may be only half done.
 */
export function handTimed(lines: SyncLine[]): Set<string> {
  const timed = lines.flatMap((l, i) => (l.raw !== undefined && wordy(l) && lineStart(l) !== null ? [i] : []))
  const here = timed.filter((i) => lines[i].raw === writeLine({ ...lines[i], raw: undefined }))
  if (here.length === timed.length) return new Set()
  return new Set(here.slice(0, -1).flatMap((i) => [`h${i}`, ...(lines[i].words ?? []).flatMap((w, j) => (w.start !== null ? [`h${i}.${j}`] : []))]))
}

/** One time in the lyrics: a line's own start, or a word's. */
interface Slot { line: number; word: number | null }

/** Every time, in order: each shown line's own start, then its timed words.
 *  Only lines `keep` takes, when given. */
function slotsOf(lines: SyncLine[], keep?: (line: number) => boolean): { slots: Slot[]; times: number[] } {
  const slots: Slot[] = []
  const times: number[] = []
  lines.forEach((l, i) => {
    if (!visible(l) || (keep && !keep(i))) return
    if (l.start !== null) { slots.push({ line: i, word: null }); times.push(l.start) }
    l.words?.forEach((w, j) => { if (w.start !== null) { slots.push({ line: i, word: j }); times.push(w.start) } })
  })
  return { slots, times }
}

/** The gap kept between two times in a row: none between a line's start and its own words. */
const gapAfter = (a: Slot, b: Slot): number => (a.word === null && b.line === a.line ? 0 : GAP)

/** Moves a timed target by `delta` seconds. Whatever it runs into is pushed
 *  along to keep the order (the next word, then the one after that, on into
 *  the lines below; or the same way back when it moves earlier), a
 *  centisecond apart. A neighbour that was already out of order is left
 *  where it is. `stopped` says it was held short so nothing goes before the
 *  start of the song. */
export function nudgeTarget(lines: SyncLine[], t: SyncTarget, delta: number): { lines: SyncLine[]; stopped: boolean } {
  const l = lines[t.line]
  if (!l || targetStart(lines, t) === null || !delta) return { lines, stopped: false }
  // A background line pushes only background lines, and a lyric only lyrics:
  // the two overlap on purpose.
  const background = backgroundLines(lines)
  const mine = background.has(t.line)
  const { slots, times } = slotsOf(lines, (i) => background.has(i) === mine)
  // What moves by `delta`: the word (with the line's start when the two are
  // tied and it's the line's first timed word), or the whole line.
  const firstTimed = l.words?.findIndex((w) => w.start !== null) ?? -1
  const tied = t.word !== null && t.word === firstTimed && l.start !== null && Math.abs(l.start - l.words![t.word].start!) < 0.005
  const moving = slots.flatMap((s, k) =>
    s.line === t.line && (t.word === null || s.word === t.word || (tied && s.word === null)) ? [k] : [])
  if (!moving.length) return { lines, stopped: false }
  const first = moving[0]
  const last = moving[moving.length - 1]

  // Rounded but not held at 0 yet: a line moved too early would squash its
  // words together. The shortfall below holds everything back at once.
  const r2 = (x: number): number => Math.round(x * 100) / 100
  const timesAfter = (d: number): number[] => {
    const next = times.slice()
    for (const k of moving) next[k] = r2(times[k] + d)
    if (d > 0) {
      for (let k = last + 1; k < slots.length; k++) {
        if (times[k] < times[k - 1] - 0.005) break
        const need = next[k - 1] + gapAfter(slots[k - 1], slots[k])
        if (next[k] >= need - 0.0005) break
        next[k] = r2(need)
      }
    } else {
      for (let k = first - 1; k >= 0; k--) {
        if (times[k] > times[k + 1] + 0.005) break
        const need = next[k + 1] - gapAfter(slots[k], slots[k + 1])
        if (next[k] <= need + 0.0005) break
        next[k] = r2(need)
      }
    }
    return next
  }

  let next = timesAfter(delta)
  const low = Math.min(...next)
  const stopped = low < -0.0005
  if (stopped) next = timesAfter(r2(delta - low))
  if (next.every((x, k) => Math.abs(x - times[k]) < 0.005)) return { lines, stopped }

  // Write the new times back, line by line. A line's closing stamp moves
  // with its last word.
  const out = lines.slice()
  const changed = new Map<number, number[]>()
  next.forEach((x, k) => {
    if (Math.abs(x - times[k]) >= 0.005) changed.set(slots[k].line, [...(changed.get(slots[k].line) ?? []), k])
  })
  for (const [i, ks] of changed) {
    const line = lines[i]
    let start = line.start
    const words = line.words?.slice() ?? null
    for (const k of ks) {
      const s = slots[k]
      const at = Math.max(0, next[k])
      if (s.word === null) start = at
      else words![s.word] = { ...words![s.word], start: at, estimated: false, copied: false, hand: true, auto: false }
    }
    const lastBefore = lastStart(line)
    const lastAfter = Math.max(start ?? -Infinity, ...(words ?? []).map((w) => w.start ?? -Infinity))
    const end = line.end === null || lastBefore === null ? line.end : Math.max(cs(line.end + lastAfter - lastBefore), lastAfter)
    out[i] = touch(line, { start, words, end, estimated: false, copied: line.copied && start === line.start, hand: line.hand || start !== line.start, auto: line.auto && start === line.start })
  }
  return { lines: out, stopped }
}

/** Takes a target's time away: a line loses its own and its words'. */
export function clearTarget(lines: SyncLine[], t: SyncTarget): SyncLine[] {
  const l = lines[t.line]
  if (!l) return lines
  if (t.word === null) return put(lines, t.line, touch(l, { start: null, end: null, words: null, estimated: false, copied: false }))
  const ws = wordsOf(l)
  const w = ws[t.word]
  const tied = l.start !== null && w?.start !== null && Math.abs(l.start - (w?.start ?? 0)) < 0.005
  const words = ws.map((x, k) => (k === t.word ? { ...x, start: null, copied: false } : x))
  const anyTimed = words.some((x) => x.start !== null)
  return put(lines, t.line, touch(l, {
    words: anyTimed ? words : null,
    start: t.word === 0 && tied && anyTimed ? null : l.start,
    end: anyTimed ? l.end : null,
  }))
}

/** Every stamp `delta` seconds later, held so the earliest stays at 0 or after. */
export function shiftAll(lines: SyncLine[], delta: number): { lines: SyncLine[]; by: number } {
  let earliest = Infinity
  for (const l of lines) {
    const s = visible(l) ? lineStart(l) : null
    if (s !== null) earliest = Math.min(earliest, s)
  }
  if (earliest === Infinity) return { lines, by: 0 }
  const by = Math.max(delta, -earliest)
  if (Math.abs(by) < 0.005) return { lines, by: 0 }
  return { lines: lines.map((l) => (visible(l) && lineStart(l) !== null ? moveLine(l, by) : l)), by }
}

/** Puts a target back where `original` had it. Only when that line's text is the same. */
export function resetTarget(lines: SyncLine[], original: SyncLine[], t: SyncTarget): SyncLine[] {
  const o = original[t.line]
  const l = lines[t.line]
  if (!o || !l || o.text !== l.text) return lines
  if (t.word === null) return put(lines, t.line, o)
  const s = wordsOf(o)[t.word]?.start ?? null
  return s === null ? clearTarget(lines, t) : stampTarget(lines, t, s)
}

/** Has this target moved from where `original` had it? */
export function isMoved(lines: SyncLine[], original: SyncLine[] | null | undefined, t: SyncTarget): boolean {
  const o = original?.[t.line]
  const l = lines[t.line]
  if (!o || !l || o.text !== l.text) return false
  if (t.word !== null) return (wordsOf(l)[t.word]?.start ?? null) !== (wordsOf(o)[t.word]?.start ?? null)
  return lineStart(l) !== lineStart(o) || wordsOf(l).some((w, j) => w.start !== (wordsOf(o)[j]?.start ?? null))
}

// ── Changing the lines ──

/** A word as compared when a line is edited: no capitals or punctuation. */
const wordKey = (w: string): string => w.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') || w

/**
 * Which old word each new word of an edited line is: the words still there
 * (in order, ignoring capitals and punctuation), and between two of those, a
 * changed word takes the place of the old word it stands in for, one for one.
 * -1 for a word put in.
 */
function matchWords(old: string[], next: string[]): number[] {
  const a = old.map(wordKey)
  const b = next.map(wordKey)
  // Longest common run of words, by dynamic programming: lines are short.
  const len = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let x = a.length - 1; x >= 0; x--) {
    for (let y = b.length - 1; y >= 0; y--) len[x][y] = a[x] === b[y] ? len[x + 1][y + 1] + 1 : Math.max(len[x + 1][y], len[x][y + 1])
  }
  const out = new Array<number>(b.length).fill(-1)
  let x = 0
  let y = 0
  const pairGap = (toX: number, toY: number): void => {
    for (let k = 0; x + k < toX && y + k < toY; k++) out[y + k] = x + k
    x = toX
    y = toY
  }
  let gx = 0
  let gy = 0
  while (gx < a.length && gy < b.length) {
    if (a[gx] === b[gy] && len[gx][gy] === len[gx + 1][gy + 1] + 1) {
      pairGap(gx, gy)
      out[gy] = gx
      x = ++gx
      y = ++gy
    } else if (len[gx + 1][gy] >= len[gx][gy + 1]) gx++
    else gy++
  }
  pairGap(a.length, b.length)
  return out
}

/** New text for a line. In a line with word times, every word keeps its time:
 *  one still there, and one changed in place of another. A word put in has
 *  none yet. */
export function setLineText(lines: SyncLine[], i: number, text: string): SyncLine[] {
  const l = lines[i]
  const next = splitWords(text)
  if (!l || next.join(' ') === l.text) return lines
  if (!l.words) return put(lines, i, touch(l, { text: next.join(' '), hidden: false }))
  const old = l.words
  const from = matchWords(old.map((w) => w.text), next)
  const words = next.map((w, k) => (from[k] >= 0 ? { ...old[from[k]], text: w } : { text: w, start: null }))
  return put(lines, i, touch(l, { text: next.join(' '), words: words.some((w) => w.start !== null) ? words : null }))
}

/** Makes a line an adlib (wholly in brackets) or a lyric again (brackets
 *  taken out). Its words keep their times. */
export function setAdlib(lines: SyncLine[], i: number, on: boolean): SyncLine[] {
  const l = lines[i]
  if (!l || !l.text || on === isBackgroundText(l.text)) return lines
  const ws = wordsOf(l)
  let next: SyncWord[]
  if (on) {
    next = ws.map((w, k) => ({ ...w, text: `${k === 0 ? '(' : ''}${w.text}${k === ws.length - 1 ? ')' : ''}` }))
  } else {
    next = []
    let carry: number | null = null
    for (const w of ws) {
      const text = w.text.replace(/[()]/g, '')
      // A bracket on its own goes; its time goes to the word after it.
      if (!text) { carry ??= w.start; continue }
      next.push({ ...w, text, start: w.start ?? carry })
      carry = null
    }
    if (!next.length) return lines
  }
  const text = next.map((w) => w.text).join(' ')
  return put(lines, i, touch(l, { text, words: l.words ? next : null }))
}

/** Makes one word of a line an adlib (puts it in brackets), or takes away
 *  the brackets around it, from the whole run it's in. Times stay. A line
 *  left wholly in brackets is an adlib line, the same as setAdlib makes. */
export function setWordAdlib(lines: SyncLine[], i: number, j: number, on: boolean): SyncLine[] {
  const l = lines[i]
  const ws = l ? wordsOf(l) : []
  const marks = adlibWords(l)
  if (!ws[j] || on === marks[j]) return lines
  const next = ws.slice()
  if (on) {
    next[j] = { ...ws[j], text: `(${ws[j].text})` }
  } else {
    let a = j
    while (a > 0 && marks[a - 1] && !ws[a].text.startsWith('(')) a--
    let b = j
    while (b < ws.length - 1 && marks[b + 1] && !ws[b].text.includes(')')) b++
    next[a] = { ...next[a], text: next[a].text.replace('(', '') }
    next[b] = { ...next[b], text: next[b].text.replace(/\)(?!.*\))/, '') }
    // A bracket that stood on its own goes; its time goes to the word after it.
    for (const k of a === b ? [a] : [b, a]) {
      if (next[k].text || next.length < 2) continue
      const carry = next[k].start
      next.splice(k, 1)
      if (next[k] && next[k].start === null) next[k] = { ...next[k], start: carry }
    }
    if (next.some((w) => !w.text)) return lines
  }
  const text = next.map((w) => w.text).join(' ')
  return put(lines, i, touch(l, { text, words: l.words ? next : null }))
}

export const insertLine = (lines: SyncLine[], at: number, text = ''): SyncLine[] =>
  [...lines.slice(0, at), { text: text.trim(), start: null, end: null, words: null }, ...lines.slice(at)]

export const removeLine = (lines: SyncLine[], i: number): SyncLine[] => lines.filter((_, k) => k !== i)

/**
 * An adlib line written above the line it's sung over: once its start falls
 * while the lyric below it is being sung, it moves under that lyric (after
 * the lyric's own adlibs that start no later), where it reads as a background
 * line. Adlib lines in between are passed over, so several written above one
 * lyric each find it. Nothing moves unless the line ends up a background
 * line. `move` maps an index in `lines` to its index in the result.
 */
export function placeAdlib(lines: SyncLine[], i: number): { lines: SyncLine[]; move: (k: number) => number } {
  const same = { lines, move: (k: number) => k }
  const l = lines[i]
  const s = l ? lineStart(l) : null
  if (!isAdlibLine(l) || s === null || backgroundLines(lines).has(i)) return same
  let lead = i + 1
  while (lead < lines.length && (!visible(lines[lead]) || isAdlibLine(lines[lead]))) lead++
  if (lead >= lines.length) return same
  const rest = removeLine(lines, i)
  const owner = lead - 1
  const bg = backgroundLines(rest)
  let at = owner + 1
  while (at < rest.length && bg.get(at) === owner && (lineStart(rest[at]) ?? Infinity) <= s) at++
  const next = [...rest.slice(0, at), l!, ...rest.slice(at)]
  if (backgroundLines(next).get(at) !== owner) return same
  return { lines: next, move: (k) => (k === i ? at : (k < i ? k : k - 1) + ((k < i ? k : k - 1) >= at ? 1 : 0)) }
}

// ── A generated sync's segments ──

export function linesFromSegments(segs: LyricsSegment[], words: boolean): SyncLine[] {
  return segs.map((s) => ({
    text: s.text,
    start: s.start,
    end: words && s.words?.length ? s.end : null,
    words: words && s.words?.length ? s.words.map((w) => ({ text: w.word.trim(), start: w.start, estimated: w.estimated })) : null,
    estimated: s.estimated,
  }))
}

/** `base` with the tool's times, for a sync's timing draft. Every word keeps
 *  its length, cut short where the next one starts. */
export function segmentsFromLines(lines: SyncLine[], base: LyricsSegment[]): LyricsSegment[] {
  const starts = base.map((b, i) => lineStart(lines[i]) ?? b.start)
  return base.map((b, i) => {
    const l = lines[i]
    const start = starts[i]
    const next = starts[i + 1] ?? Infinity
    const d = start - b.start
    const ws = b.words?.map((w, j) => {
      const s = l?.words ? l.words[j]?.start ?? w.start : w.start + d
      return { ...w, start: s, estimated: l?.words ? l.words[j]?.estimated : w.estimated }
    })
    const words = ws?.map((w, j) => {
      const cut = ws[j + 1]?.start ?? next
      const end = Math.max(w.start, Math.min(w.start + (b.words![j].end - b.words![j].start), cut))
      return { ...w, end: Math.round(end * 1000) / 1000 }
    })
    const last = words?.length ? words[words.length - 1].start : start
    const end = Math.max(last, Math.min(l?.end ?? b.end + d, next))
    return { ...b, start, end, words, estimated: l?.estimated ?? b.estimated }
  })
}
