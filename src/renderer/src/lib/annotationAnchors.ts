// Places lyric annotations on the lines of the lyrics being shown. Notes are
// tied to their lines' text, not their numbers (docs/32-lyric-annotations.md),
// so a lyrics edit elsewhere in the song leaves them in place. Pure: no store,
// no requests.
import { isLrcFormat, parseLrc } from './lyrics'
import { colorSpans, type ColorSpan } from './lyricColors'

export interface AnchoredNote {
  id: number
  anchor_text: string
  anchor_index: number
  span: number
}

export interface PlacedAnnotations<T extends AnchoredNote> {
  /** First line index -> the notes that start there. */
  byStart: Map<number, T[]>
  /** Every line index some note covers -> the notes covering it. */
  byLine: Map<number, T[]>
  /** Each placed note's first line. */
  startOf: Map<number, number>
  /** Each placed note's lines, in order (blank lines skipped). */
  linesOf: Map<number, number[]>
  /** Notes whose lines are no longer in the lyrics. */
  detached: T[]
}

/** Runs of whitespace collapsed and ends trimmed, as the server stores lines. */
export function cleanLyricLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** What lines are compared on: case and spacing don't count. */
export function lineKey(text: string): string {
  return cleanLyricLine(text).toLowerCase()
}

/** The lines a lyrics view shows: synced lyrics' line texts (word tags
 *  removed) when there are any, else the plain lyrics split on newlines. */
export function lyricLinesOf(lyrics: string | null | undefined, synced: string | null | undefined): string[] {
  const raw = synced || lyrics || ''
  if (!raw) return []
  if (isLrcFormat(raw)) return parseLrc(raw).map((l) => l.text)
  return raw.split(/\r?\n/)
}

/** Match each note to `lines`: the run of `span` lines whose text equals its
 *  anchor, nearest its anchor_index when the text repeats. */
export function placeAnnotations<T extends AnchoredNote>(lines: string[], notes: readonly T[]): PlacedAnnotations<T> {
  const keys = lines.map(lineKey)
  const byStart = new Map<number, T[]>()
  const byLine = new Map<number, T[]>()
  const startOf = new Map<number, number>()
  const linesOf = new Map<number, number[]>()
  const detached: T[] = []
  // First line key -> every index it appears at, so a note looks at a few
  // candidates rather than the whole song.
  const where = new Map<string, number[]>()
  keys.forEach((k, i) => {
    if (!k) return
    const list = where.get(k)
    if (list) list.push(i)
    else where.set(k, [i])
  })

  for (const note of notes) {
    const want = note.anchor_text.split('\n').map(lineKey).filter(Boolean)
    if (!want.length) { detached.push(note); continue }
    let best = -1
    for (const i of where.get(want[0]) ?? []) {
      if (!matchesAt(keys, i, want)) continue
      if (best === -1 || Math.abs(i - note.anchor_index) < Math.abs(best - note.anchor_index)) best = i
    }
    if (best === -1) { detached.push(note); continue }
    startOf.set(note.id, best)
    addNote(byStart, best, note)
    // Covered lines, skipping the blank lines matchesAt stepped over.
    let at = best
    const covered: number[] = []
    for (let n = 0; n < want.length; at++) {
      if (!keys[at]) continue
      addNote(byLine, at, note)
      covered.push(at)
      n++
    }
    linesOf.set(note.id, covered)
  }
  return { byStart, byLine, startOf, linesOf, detached }
}

/** A stretch of a note's line in a color: `line` indexes the note's own lines, from/to are offsets in that line as
 *  stored (cleanLyricLine). */
export interface NoteColor { line: number; from: number; to: number; color: string }

export interface ColoredNote extends AnchoredNote {
  colors?: NoteColor[]
  upvotes?: number
  status?: string
}

/** Where each character of cleanLyricLine(text) is in `text`. */
function cleanPositions(text: string): number[] {
  const pos: number[] = []
  let space = -1
  for (let i = 0; i < text.length; i++) {
    if (/\s/.test(text[i])) { if (pos.length && space < 0) space = i; continue }
    if (space >= 0) { pos.push(space); space = -1 }
    pos.push(i)
  }
  return pos
}

/** The note colors on each of `lines` (as lyricLinesOf gives them): line index -> color stretches of that line's
 *  text. Rejected notes don't count. Where notes overlap, the one with more upvotes wins, then the newer one. Null
 *  when no note colors anything. */
export function noteColorSpans(lines: readonly string[], notes: readonly ColoredNote[], placed?: PlacedAnnotations<ColoredNote>): Map<number, ColorSpan[]> | null {
  const colored = notes.filter((n) => n.colors?.length && n.status !== 'rejected')
  if (!colored.length) return null
  const where = placed ?? placeAnnotations([...lines], colored)
  const order = [...colored].sort((a, b) => (a.upvotes ?? 0) - (b.upvotes ?? 0) || a.id - b.id)
  const chars = new Map<number, (string | undefined)[]>()
  const positions = new Map<number, number[]>()
  for (const note of order) {
    const own = where.linesOf.get(note.id)
    if (!own) continue
    for (const c of note.colors ?? []) {
      const at = own[c.line]
      if (at == null) continue
      const text = lines[at] ?? ''
      let pos = positions.get(at)
      if (!pos) { pos = cleanPositions(text); positions.set(at, pos) }
      if (c.from < 0 || c.from >= c.to || c.to > pos.length) continue
      let row = chars.get(at)
      if (!row) { row = new Array<string | undefined>(text.length).fill(undefined); chars.set(at, row) }
      row.fill(c.color, pos[c.from], pos[c.to - 1] + 1)
    }
  }
  const out = new Map<number, ColorSpan[]>()
  for (const [at, row] of chars) {
    const spans = colorSpans(row)
    if (spans.length) out.set(at, spans)
  }
  return out.size ? out : null
}

/** Whether `want` starts at `keys[i]`. Blank lines between them don't count,
 *  so a stanza break added inside an annotated run keeps the note. */
function matchesAt(keys: string[], i: number, want: string[]): boolean {
  let at = i
  for (const w of want) {
    while (at < keys.length && !keys[at]) at++
    if (keys[at] !== w) return false
    at++
  }
  return true
}

function addNote<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}
