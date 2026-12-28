// The app's lyrics, timed word by word for the lyric styles. Most of Unreleased's lyrics are timed line by line (LRC),
// so a line without word times of its own (enhanced LRC) has its words spread over the time it's sung, by syllables,
// never slower than an easy pace; lyrics with no
// timing at all are given an even pace over the song. "(yeah)" and "[uh]" are adlibs, kept apart from the words -
// though a style may sing every word as written instead (Karaoke).
// Pure logic, so it can be checked on its own.

import { wordColors, type ColorSpan } from '../../lib/lyricColors'

/** `color`: from a lyric note's colors (lib/lyricColors.ts); a style draws the word in it. `parts`: on an adlib
 *  from word-timed lyrics, its words with their own times (brackets taken off), so a style can follow them. */
/** `quiet`: an adlib of a line no gun goes off in (quietLines). */
export interface TimedWord { text: string; start: number; end: number; color?: string; parts?: TimedWord[]; quiet?: boolean }
export interface TimedLine {
  time: number
  text: string
  words: TimedWord[]
  adlibs: TimedWord[]
  /** Every word as written, the adlibs in their place: for a style that sings them in the line. */
  all?: TimedWord[]
  /** The words' times are the lyrics' own (enhanced LRC), not spread over the line. */
  wordTimed?: boolean
  /** No gun goes off in it, for a reason that isn't among the lines with it (a clip's, which are only a few of a song's). */
  quiet?: boolean
}
export interface TimedLyrics { lines: TimedLine[]; isSynced: boolean }

function syllables(word: string): number {
  const text = word.toLowerCase().replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '')
  let count = 0, inVowel = false
  for (const ch of text) {
    const vowel = 'aeiouy'.includes(ch)
    if (vowel && !inVowel) count++
    inVowel = vowel
  }
  return Math.max(count, 1)
}

/** A line's words spread over the time it is sung, by syllables, never slower than an easy pace. Each word takes its
 *  color from the line's color stretches. */
export function spread(text: string, start: number, until: number | null, colors?: readonly ColorSpan[]): TimedWord[] {
  const tinted = wordColors(text, colors)
  const parts = tinted.map((w) => w.text)
  if (!parts.length) return []
  const weights = parts.map(syllables)
  const total = weights.reduce((a, b) => a + b, 0)
  const easy = total * 0.26 + 0.25
  const span = Math.max(Math.min(until != null ? until - start - 0.05 : easy, easy), 0.3)
  let time = start
  return parts.map((word, i) => {
    const length = (span * weights[i]) / total
    const color = tinted[i].color
    const w: TimedWord = { text: word, start: time, end: time + length, ...(color ? { color } : {}) }
    time += length
    return w
  })
}

/** Where a bracket closes at the end of a word, with what may come after it: "(yeah)," is over as much as "(yeah)" is. */
const CLOSES = /[)\]][)\]\s,.;:!?…"'’”-]*$/

/** "(yeah)" and "[uh]" are adlibs: kept apart from the line's own words. A comma after one goes to the word before it.
 *  With `timed` (the words' times are the lyrics' own), each adlib keeps its words as `parts`. */
export function separate(words: TimedWord[], timed = false): { words: TimedWord[]; adlibs: TimedWord[] } {
  const kept: TimedWord[] = [], adlibs: TimedWord[] = []
  let open: TimedWord | null = null
  let group: TimedWord[] = []
  for (const word of words) {
    const opens = word.text.startsWith('(') || word.text.startsWith('[')
    if (!open && !opens) { kept.push(word); continue }
    const held: TimedWord = open
      ? { text: (open as TimedWord).text + ' ' + word.text, start: (open as TimedWord).start, end: word.end, ...((open as TimedWord).color ? { color: (open as TimedWord).color } : {}) }
      : word
    if (!open) group = []
    group.push(word)
    open = held
    if (CLOSES.test(held.text)) {
      const inside = held.text.replace(CLOSES, '').replace(/^[()[\] ]+/, '')
      const last = kept[kept.length - 1]
      if (last && /[)\]],$/.test(held.text) && /[\p{L}\p{N}'’]$/u.test(last.text)) kept[kept.length - 1] = { ...last, text: `${last.text},` }
      const parts = group.map((w) => ({ ...w, text: w.text.replace(/^[([]+/, '').replace(CLOSES, '') })).filter((w) => w.text)
      if (inside) adlibs.push({ text: inside, start: held.start, end: held.end, ...(held.color ? { color: held.color } : {}), ...(timed && parts.length ? { parts } : {}) })
      open = null
    }
  }
  // An adlib never closed: its words were the line's own after all.
  if (open) { const from = open.start; kept.push(...words.filter((w) => w.start >= from)) }
  return { words: kept, adlibs }
}

/** Most words a piece of a list adlib may have: "uh huh" is one piece, "what are we" a phrase. */
const PIECE_WORDS = 2

/**
 * An adlib as it comes in: a list of short ones sung one after another, "(yeah, yeah, uh huh, yeah)", comes apart
 * into its pieces, each at its own time; anything else (a phrase, or one with no word times of its own) stays whole.
 * A list is pieces split by commas or semicolons, none over PIECE_WORDS words, each starting after the one before.
 */
export function adlibPieces(adlib: TimedWord): TimedWord[] {
  const parts = adlib.parts
  if (!parts || parts.length < 2) return [adlib]
  const pieces: TimedWord[][] = [[]]
  parts.forEach((p, i) => {
    pieces[pieces.length - 1].push(p)
    if (/[,;]$/.test(p.text) && i < parts.length - 1) pieces.push([])
  })
  const list = pieces.length > 1 && pieces.every((piece, i) => piece.length <= PIECE_WORDS && (i === 0 || piece[0].start > pieces[i - 1][0].start))
  if (!list) return [adlib]
  return pieces.map((piece, i) => ({
    text: piece.map((p) => p.text).join(' ').replace(/[,;]$/, ''),
    start: piece[0].start,
    end: pieces[i + 1]?.[0].start ?? adlib.end,
    ...(adlib.color ? { color: adlib.color } : {}),
    parts: piece,
  }))
}

/** Line-timed lyrics (the app's SyncedLyricLine), shifted by the lyrics offset, timed word by word. A line with word
 *  times of its own (enhanced LRC) keeps them; the rest are spread. A background line (sung over the line before it,
 *  see lib/lyricBackground.ts) is no line of its own here: its words join that line's adlibs, which the styles leave
 *  out, so it never takes the line's place. */
/** Letters that only look like ours. Lyrics copied off some sites have them put in here and there ("P\u0435rcs"), and marks
 *  that don't show at all, so that a word is none he ever said. */
const ALIKE: Record<string, string> = Object.fromEntries([...'\u0430\u0435\u043e\u0440\u0441\u0443\u0445\u0456\u0455\u0458\u0410\u0412\u0415\u041a\u041c\u041d\u041e\u0420\u0421\u0422\u0425\u0406'].map((letter, i) => [letter, 'aeopcyxisjABEKMHOPCTXI'[i]]))
const ODD = /[\u0400-\u04ff\u200b-\u200f\u2060\ufeff\u00ad]/
/** A word with every letter what it looks like; one that's all in other letters stays as it is. */
export function mended(text: string): string {
  if (!ODD.test(text)) return text
  const clean = text.replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, '')
  return /[a-z]/i.test(clean) || clean.replace(/[^\p{L}]/gu, '').length === 1 ? clean.replace(/[\u0400-\u04ff]/g, (letter) => ALIKE[letter] ?? letter) : clean
}
const mend = (words: readonly TimedWord[]): TimedWord[] => words.map((w) => (ODD.test(w.text) ? { ...w, text: mended(w.text) } : w)).filter((w) => w.text)

export function timedFromLines(
  lines: readonly { time: number; text: string; words?: readonly TimedWord[]; background?: boolean; colors?: readonly ColorSpan[] }[],
  offset = 0,
): TimedLyrics {
  const sorted = lines
    .map((l) => ({
      time: l.time + offset,
      text: l.text,
      words: l.words?.length ? l.words.map((w) => ({ ...w, start: w.start + offset, end: w.end + offset })) : null,
      background: !!l.background,
      colors: l.colors,
    }))
    .sort((a, b) => a.time - b.time)
  const leads = sorted.filter((l) => !l.background)
  const out: TimedLine[] = leads.map((line, i) => {
    const next = leads[i + 1] ? leads[i + 1].time : null
    const all = mend(line.words ?? spread(line.text, line.time, next, line.colors))
    return { time: line.time, text: line.text, all, ...separate(all, !!line.words), ...(line.words ? { wordTimed: true } : {}) }
  })
  let lead = -1
  for (const line of sorted) {
    if (!line.background) { lead++; continue }
    const owner = out[lead]
    if (!owner) continue
    const { words, adlibs } = separate(mend(line.words ?? spread(line.text, line.time, null, line.colors)), !!line.words)
    owner.adlibs = [...owner.adlibs, ...adlibs, ...words].sort((a, b) => a.start - b.start)
  }
  return { isSynced: true, lines: out }
}

/** Lyrics with no timing, given an even pace over a song this long, so they can be shown word by word all the same.
 *  `byLine`: note colors by line index (noteColorSpans in lib/annotationAnchors.ts). */
export function pacedFromText(text: string, duration: number, byLine?: ReadonlyMap<number, readonly ColorSpan[]> | null): TimedLyrics {
  const sung = text.split(/\r?\n/).flatMap((line, i) => (line.trim() ? [{ line, spans: byLine?.get(i) }] : []))
  const length = duration > 0 ? duration : sung.length * 3
  const step = length / Math.max(sung.length, 1)
  return {
    isSynced: true,
    lines: sung.map(({ line, spans }, index) => {
      const start = index * step
      const all = mend(spread(line, start, start + step, spans))
      const { words, adlibs } = separate(all)
      return { time: start, text: words.map((w) => w.text).join(' '), words, adlibs, all }
    }),
  }
}
