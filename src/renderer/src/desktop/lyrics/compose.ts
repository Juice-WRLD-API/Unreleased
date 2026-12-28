// What JWA Lyrics (wordblock.ts) does with a song's words once they're set: which of those that act something out really
// do (`subdue`), and how each block is laid out (`compose`) - a centered stack every time looked like a list of blocks.
// Both work the whole song out before it plays, so it comes out the same each time, and a hook the same each time in it.
import type { Act } from './wordActs'
import type { Cue } from './wordblock'

/** The blocks of a song, each its words in the order they're sung. */
export function blocksOf(cues: readonly Cue[]): Cue[][] {
  const blocks = new Map<number, Cue[]>()
  for (const cue of cues) {
    const block = blocks.get(cue.page)
    if (block) block.push(cue); else blocks.set(cue.page, [cue])
  }
  return [...blocks.values()]
}

// ---- fewer words acting ----

/** The least, in s, from one word acting something out to the next, and to the next acting out the same. */
const APART = 5
const SAME = 18
/** Those that always do: a 999, a globe that stays up over a list of countries, falling asleep and waking, which is how
 *  the whole lens is until the other comes, and the words with a letter or two drawn as what they say, which look like
 *  any other word without. */
const ALWAYS = new Set<Act>(['nines', 'nation', 'dream', 'wake', 'stiff', 'jiggle'])
/** The ways in that make no sense without the act they're part of. */
const ACTED = new Set<Cue['style']['entrance']>(['drive', 'skid', 'streak'])

/** Leaves one thing acted out in a block, and lets the song breathe before another is. In every song that's sung now,
 *  about one block in four acts something out, often one right after another. The rest of those words keep the color or
 *  the cloth they're written in, and stand still. */
export function subdue(cues: readonly Cue[]): void {
  let last = -Infinity
  const seen = new Map<Act, number>()
  for (const block of blocksOf(cues)) {
    const acting = block.filter((cue) => cue.act), start = block[0].start
    if (!acting.length) continue
    let kept = new Set(acting.map((cue) => cue.act!).filter((act) => ALWAYS.has(act)))
    if (!kept.size && start - last >= APART) {
      const fresh = acting.filter((cue) => start - (seen.get(cue.act!) ?? -Infinity) >= SAME)
      // The one at its fullest, or with something behind it, first; then the one held longest; then the last.
      const worth = (cue: Cue): number => (cue.full ? 4 : 0) + (cue.backdrop ? 3 : 0) + Math.min(cue.held, 2)
      const best = fresh.reduce<Cue | null>((best, cue) => (best && worth(best) > worth(cue) ? best : cue), null)
      if (best) kept = new Set([best.act!])
    }
    for (const act of kept) seen.set(act, start)
    if (kept.size) last = start
    for (const cue of acting) if (!kept.has(cue.act!)) still(cue)
  }
}

/** The word acts nothing out any more. */
function still(cue: Cue): void {
  cue.act = undefined
  delete cue.full
  delete cue.backdrop
  delete cue.cash
  delete cue.eyes
  if (ACTED.has(cue.style.entrance)) cue.style = { ...cue.style, entrance: 'rise' }
}

// ---- layouts ----

/** The box a block is set in, and what's known of its type. */
export interface Box {
  width: number; height: number
  /** From one row to the next, and how tall a capital is, at the usual size. */
  pitch: number; cap: number
  /** How wide `text` is at the usual size. */
  wide: (text: string) => number
  /** Whether a word is too slight to be made much of. */
  slight: (text: string) => boolean
  random: (seed: number) => () => number
}

/** `stack`: rows of one size, centered; `left` and `right`: lined up on that side; `solo`: a word or two filling the box;
 *  `hero`: one word large, the rest small over and under it; `fit`: every row as wide as the others, so a short one is large. */
export type Layout = 'stack' | 'left' | 'right' | 'solo' | 'hero' | 'fit'

/** How often each is taken, beside the others a block could have. */
const SHARES: Record<Layout, number> = { stack: 2.4, left: 1.6, right: 1, solo: 6, hero: 3, fit: 2 }
/** How large, beside the usual size, a word may be made, and how large one must be to be a hero at all. */
const MOST = 2
const LEAST = 1.25
/** How large the small rows round a hero are, and how many there may be on each side of it. */
const SMALL = 0.62
const SIDE = 2
/** How much of the box a row made to fill it takes. */
const FILL = 0.92
/** The smallest a row that's fitted may come out, and how much larger than the smallest the largest must be to be worth it. */
const TINY = 0.62
const UNLIKE = 1.3
/** Letters, and Georgia's numbers, that hang under the line. */
const HANGS = /[gjpqyQç,;345790]/

interface Row { words: Cue[]; share: number }

const sum = (all: readonly number[]): number => all.reduce((a, b) => a + b, 0)
/** How wide a row is at the usual size. */
const lengthOf = (words: readonly Cue[], box: Box): number => sum(words.map((cue) => box.wide(cue.text))) + box.wide(' ') * (words.length - 1)

/** Lays out every block of the song. One in a list, one built like the last, one saying a word over and over, and one
 *  knocked back by the next stay as they were set: they're told by where their rows are. */
export function compose(cues: readonly Cue[], box: Box): Layout[] {
  const blocks = blocksOf(cues), out: Layout[] = []
  blocks.forEach((block, n) => {
    const set = block.some((cue) => cue.item || cue.alike || cue.over) || block[0].knocks || blocks[n + 1]?.[0].knocks
    out.push(set ? 'stack' : layOut(block, box, out[n - 1]))
  })
  return out
}

function layOut(block: Cue[], box: Box, before?: Layout): Layout {
  const hook = block[0].hook, random = box.random(hook ? hook.seed : Math.round(block[0].start * 1000) + 5)
  // What a word acts out is as large as the type it's in, so those stay the usual size.
  const free = !block.some((cue) => cue.act || cue.eyes || cue.backdrop)
  const solo = free ? soloOf(block, box) : null, hero = free ? heroOf(block, box) : null, fit = free ? fitOf(block, box) : null
  const several = block.some((cue) => cue.row !== block[0].row)
  // Never the same twice running, but for the plain stack - and a hook, which always looks as it did.
  const ways = ([['stack', true], ['left', several], ['right', several], ['solo', solo], ['hero', hero], ['fit', fit]] as const)
    .filter(([way, can]) => can && (way === 'stack' || hook || way !== before)).map(([way]) => way)
  let roll = random() * sum(ways.map((way) => SHARES[way])), layout: Layout = 'stack'
  for (const way of ways) { roll -= SHARES[way]; if (roll <= 0) { layout = way; break } }

  if (layout === 'left' || layout === 'right') lineUp(block, layout, box)
  else if (layout === 'solo') place(solo!, 'center', box)
  else if (layout === 'fit') place(fit!, 'center', box)
  else if (layout === 'hero') {
    const side = random(), lit = random() < 0.5, { rows, word } = hero!
    place(rows, side < 0.4 ? 'center' : side < 0.75 ? 'left' : 'right', box)
    // One hit to a phrase, and its two sizes in the cover's two colors.
    for (const cue of block) {
      const own = cue.style.entrance
      cue.style = cue === word ? { accent: lit, outline: false, entrance: 'slam' } : { accent: !lit, outline: false, entrance: own === 'slam' ? 'rise' : own }
    }
  }
  return layout
}

/** A word or two with room to spare, filling the box. */
function soloOf(block: Cue[], box: Box): Row[] | null {
  if (block.length > 2 || block.every((cue) => box.slight(cue.text))) return null
  const share = Math.min(FILL * box.width / lengthOf(block, box), MOST)
  return share >= LEAST ? [{ words: block, share }] : null
}

/** The word to make much of - the one he holds longest or, if none is, a long one, best of all the last - with the rest in
 *  small rows over and under it; null if there's none with room to be larger. */
function heroOf(block: Cue[], box: Box): { rows: Row[]; word: Cue } | null {
  if (block.length < 3) return null
  let best: { rows: Row[]; word: Cue; worth: number } | null = null
  block.forEach((word, i) => {
    if (box.slight(word.text) || word.text.length < 3) return
    const share = Math.min(FILL * box.width / box.wide(word.text), MOST)
    if (share < LEAST) return
    const over = wrap(block.slice(0, i), SMALL, box), under = wrap(block.slice(i + 1), SMALL, box)
    const rows = [...over, { words: [word], share }, ...under]
    if (over.length > SIDE || under.length > SIDE || tallOf(rows, box) > box.height || rows.some((row) => row.share * lengthOf(row.words, box) > box.width)) return
    const worth = 2 * word.held + (i === block.length - 1 ? 0.6 : 0) + 0.08 * word.text.length
    if (!best || worth > best.worth) best = { rows, word, worth }
  })
  return best
}

/** The rows as they are, each made as wide as the others; null if that hardly changes them, or if words of no weight would
 *  come out the largest. */
function fitOf(block: Cue[], box: Box): Row[] | null {
  const rows: Row[] = [...new Set(block.map((cue) => cue.row))].map((row) => {
    const words = block.filter((cue) => cue.row === row)
    return { words, share: Math.min(FILL * box.width / lengthOf(words, box), MOST) }
  })
  if (rows.length < 2) return null
  const over = Math.max(tallOf(rows, box) / box.height, 1)
  for (const row of rows) row.share /= over
  const shares = rows.map(({ share }) => share), least = Math.min(...shares), most = Math.max(...shares)
  if (least < TINY || most < UNLIKE * least) return null
  return rows.some(({ words, share }) => share > 0.8 * most && words.every((cue) => box.slight(cue.text))) ? null : rows
}

/** Words in rows as wide as the box, `share` times the usual size. */
function wrap(words: Cue[], share: number, box: Box): Row[] {
  const rows: Row[] = [], space = box.wide(' ')
  let used = 0
  for (const cue of words) {
    const length = box.wide(cue.text), row = rows[rows.length - 1]
    if (row && (used + space + length) * share <= FILL * box.width) { row.words.push(cue); used += space + length }
    else { rows.push({ words: [cue], share }); used = length }
  }
  return rows
}

/** The room under each row before the next: less than the type asks for where nothing hangs into it. */
function under(rows: readonly Row[], box: Box): number[] {
  const usual = box.pitch - 1.08 * box.cap
  return rows.map(({ words, share }, i) => usual * (words.some((cue) => HANGS.test(cue.text)) ? share : Math.min(share, rows[i + 1]?.share ?? share)))
}
const tallOf = (rows: readonly Row[], box: Box): number => sum(rows.map(({ share }) => 1.08 * box.cap * share)) + sum(under(rows, box))

/** Puts the rows one under another in the middle of the box, lined up on `side` of the widest of them. */
function place(rows: readonly Row[], side: 'left' | 'center' | 'right', box: Box): void {
  const space = box.wide(' '), gaps = under(rows, box), widths = rows.map(({ words, share }) => share * lengthOf(words, box)), widest = Math.max(...widths)
  let y = (box.height - tallOf(rows, box)) / 2
  rows.forEach(({ words, share }, row) => {
    let x = (box.width - widest) / 2 + (side === 'left' ? 0 : side === 'right' ? widest - widths[row] : (widest - widths[row]) / 2)
    y += 1.08 * box.cap * share
    for (const cue of words) {
      Object.assign(cue, { row, rows: rows.length, x, shrink: share, foot: box.height - y })
      x += (box.wide(cue.text) + space) * share
    }
    y += gaps[row]
  })
}

/** Moves a block's rows, as they are, to line up on one side of the widest. */
function lineUp(block: readonly Cue[], side: 'left' | 'right', box: Box): void {
  const rows = [...new Set(block.map((cue) => cue.row))].map((row) => block.filter((cue) => cue.row === row))
  const ends = rows.map((words) => { const last = words[words.length - 1]; return [words[0].x, last.x + box.wide(last.text) * last.shrink] })
  const widest = Math.max(...ends.map(([from, to]) => to - from)), left = (box.width - widest) / 2
  rows.forEach((words, i) => {
    const [from, to] = ends[i], by = side === 'left' ? left - from : left + widest - to
    for (const cue of words) cue.x += by
  })
}
