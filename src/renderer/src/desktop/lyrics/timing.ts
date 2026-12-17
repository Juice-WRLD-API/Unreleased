// The app's lyrics, timed word by word for the lyric styles. Most of Unreleased's lyrics are timed line by line (LRC),
// so a line without word times of its own (enhanced LRC) has its words spread over the time it's sung, by syllables,
// never slower than an easy pace; lyrics with no
// timing at all are given an even pace over the song. "(yeah)" and "[uh]" are adlibs, kept apart from the words -
// though a style may sing every word as written instead (Karaoke).
// Pure logic, so it can be checked on its own.

import { wordColors, type ColorSpan } from '../../lib/lyricColors'

/** `color`: from a lyric note's colors (lib/lyricColors.ts); a style draws the word in it. */
export interface TimedWord { text: string; start: number; end: number; color?: string }
export interface TimedLine {
  time: number
  text: string
  words: TimedWord[]
  adlibs: TimedWord[]
  /** Every word as written, the adlibs in their place: for a style that sings them in the line. */
  all?: TimedWord[]
  /** The words' times are the lyrics' own (enhanced LRC), not spread over the line. */
  wordTimed?: boolean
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

/** "(yeah)" and "[uh]" are adlibs: kept apart from the line's own words. */
export function separate(words: TimedWord[]): { words: TimedWord[]; adlibs: TimedWord[] } {
  const kept: TimedWord[] = [], adlibs: TimedWord[] = []
  let open: TimedWord | null = null
  for (const word of words) {
    const opens = word.text.startsWith('(') || word.text.startsWith('[')
    if (!open && !opens) { kept.push(word); continue }
    const held: TimedWord = open
      ? { text: (open as TimedWord).text + ' ' + word.text, start: (open as TimedWord).start, end: word.end, ...((open as TimedWord).color ? { color: (open as TimedWord).color } : {}) }
      : word
    open = held
    if (held.text.endsWith(')') || held.text.endsWith(']')) {
      const inside = held.text.replace(/^[()[\] ]+|[()[\] ]+$/g, '')
      if (inside) adlibs.push({ text: inside, start: held.start, end: held.end, ...(held.color ? { color: held.color } : {}) })
      open = null
    }
  }
  // An adlib never closed: its words were the line's own after all.
  if (open) { const from = open.start; kept.push(...words.filter((w) => w.start >= from)) }
  return { words: kept, adlibs }
}

/** Line-timed lyrics (the app's SyncedLyricLine), shifted by the lyrics offset, timed word by word. A line with word
 *  times of its own (enhanced LRC) keeps them; the rest are spread. A background line (sung over the line before it,
 *  see lib/lyricBackground.ts) is no line of its own here: its words join that line's adlibs, which the styles leave
 *  out, so it never takes the line's place. */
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
    const all = line.words ?? spread(line.text, line.time, next, line.colors)
    return { time: line.time, text: line.text, all, ...separate(all), ...(line.words ? { wordTimed: true } : {}) }
  })
  let lead = -1
  for (const line of sorted) {
    if (!line.background) { lead++; continue }
    const owner = out[lead]
    if (!owner) continue
    const { words, adlibs } = separate(line.words ?? spread(line.text, line.time, null, line.colors))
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
      const all = spread(line, start, start + step, spans)
      const { words, adlibs } = separate(all)
      return { time: start, text: words.map((w) => w.text).join(' '), words, adlibs, all }
    }),
  }
}
