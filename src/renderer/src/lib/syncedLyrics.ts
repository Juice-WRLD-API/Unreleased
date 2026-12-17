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
import type { LyricsSegment } from './lyricsGenApi'
import { bracketedWords, isBackgroundText, leadLineEnd, sungPastNext } from './lyricBackground'

export interface SyncWord { text: string; start: number | null; estimated?: boolean }

export interface SyncLine {
  text: string
  start: number | null
  /** Word LRC's closing stamp: when the last word ends. */
  end: number | null
  /** Per-word timing; null on a line without any. Its words joined by spaces are `text`. */
  words: SyncWord[] | null
  /** Lyrics generation couldn't place this line, so its time is a guess. */
  estimated?: boolean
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
    const ws = owner?.words
    const last = ws ? ws.map((w) => w.start !== null).lastIndexOf(true) : -1
    const from = owner ? lineStart(owner) : null
    if (owner?.text && ws && last >= 0 && from !== null && isBackgroundText(l.text)
      && s >= from && s < leadLineEnd(ws[last].start!, ws.length - last, owner.end)) {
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
    const last = l.words?.map((w) => w.start !== null).lastIndexOf(true) ?? -1
    if (next !== null && last >= 0 && s <= t) {
      const end = sungPastNext(l.words![last].start!, l.words!.length - last, l.end, next)
      if (end !== null && end > t) out.unshift(i)
    }
    next = s
  }
  return out
}

/** Until when a background line counts as sung: the same rule as its lead's
 *  (closing stamp, else last timed word plus pace and a held note). */
function backgroundEnd(l: SyncLine): number | null {
  const ws = wordsOf(l)
  const last = ws.map((w) => w.start !== null).lastIndexOf(true)
  const from = last >= 0 ? ws[last].start : lineStart(l)
  return from === null ? null : leadLineEnd(from, ws.length - Math.max(last, 0), l.end)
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

/** The word of a line sung at `t`. An untimed word lights with the one before
 *  it, and the first with the line. */
export function wordAt(l: SyncLine, t: number): number {
  let lit = -1
  let at = l.start
  wordsOf(l).forEach((w, j) => {
    if (w.start !== null) at = w.start
    if (at !== null && at <= t) lit = j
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

/** Stamps that start before one above them: their keys (see targetKey).
 *  Background lines keep an order of their own: they start before the end of
 *  the line they're sung over, and that's no mistake. */
export function outOfOrder(lines: SyncLine[]): Set<string> {
  const out = new Set<string>()
  const background = backgroundLines(lines)
  const latest = { lead: -Infinity, bg: -Infinity }
  lines.forEach((l, i) => {
    if (!visible(l)) return
    const kind = background.has(i) ? 'bg' : 'lead'
    const s = lineStart(l)
    if (s !== null) {
      if (s < latest[kind] - 0.005) out.add(`${i}`)
      latest[kind] = Math.max(latest[kind], s)
    }
    l.words?.forEach((w, j) => {
      if (w.start === null) return
      if (w.start < latest[kind] - 0.005) out.add(`${i}.${j}`)
      latest[kind] = Math.max(latest[kind], w.start)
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
    return put(lines, t.line, { ...moved, start: at })
  }
  const ws = wordsOf(l)
  const w = ws[t.word]
  if (!w) return lines
  const words = ws.map((x, k) => (k === t.word ? { ...x, start: at, estimated: false } : x))
  const leads = ws.slice(0, t.word).every((x) => x.start === null)
  const tied = l.start !== null && w.start !== null && Math.abs(l.start - w.start) < 0.005
  const start = leads && (l.start === null || tied || at < l.start) ? at : l.start
  const last = Math.max(...words.map((x) => x.start ?? -Infinity), start ?? -Infinity)
  return put(lines, t.line, touch(l, { words, start, end: l.end !== null && l.end <= last ? null : l.end }))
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
      else words![s.word] = { ...words![s.word], start: at, estimated: false }
    }
    const lastBefore = lastStart(line)
    const lastAfter = Math.max(start ?? -Infinity, ...(words ?? []).map((w) => w.start ?? -Infinity))
    const end = line.end === null || lastBefore === null ? line.end : Math.max(cs(line.end + lastAfter - lastBefore), lastAfter)
    out[i] = touch(line, { start, words, end, estimated: false })
  }
  return { lines: out, stopped }
}

/** Takes a target's time away: a line loses its own and its words'. */
export function clearTarget(lines: SyncLine[], t: SyncTarget): SyncLine[] {
  const l = lines[t.line]
  if (!l) return lines
  if (t.word === null) return put(lines, t.line, touch(l, { start: null, end: null, words: null, estimated: false }))
  const ws = wordsOf(l)
  const w = ws[t.word]
  const tied = l.start !== null && w?.start !== null && Math.abs(l.start - (w?.start ?? 0)) < 0.005
  const words = ws.map((x, k) => (k === t.word ? { ...x, start: null } : x))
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

/** New text for a line. In a line with word times, the words that stayed at
 *  its start and end keep theirs. */
export function setLineText(lines: SyncLine[], i: number, text: string): SyncLine[] {
  const l = lines[i]
  const next = splitWords(text)
  if (!l || next.join(' ') === l.text) return lines
  if (!l.words) return put(lines, i, touch(l, { text: next.join(' '), hidden: false }))
  const old = l.words
  let head = 0
  while (head < old.length && head < next.length && old[head].text === next[head]) head++
  let tail = 0
  while (tail < old.length - head && tail < next.length - head && old[old.length - 1 - tail].text === next[next.length - 1 - tail]) tail++
  const words = next.map((w, k) => (k < head ? old[k] : k >= next.length - tail ? old[old.length - (next.length - k)] : { text: w, start: null }))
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
