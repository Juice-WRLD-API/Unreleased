// The matching behind quick open (components/QuickOpen). Imports nothing, so
// scripts/quick-search.test.cjs can run it as it is.

/** Lowercase, accents off, "$" read as "s" and "&" as "and", apostrophes gone
 *  and any other punctuation a space: "Ran$om" is found by "ransom", "You & I"
 *  by "you and i", "Wouldn't" by "wouldnt". */
export function fold(text: string): string {
  return text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/['’‘`]/g, '')
    .replace(/\$/g, 's').replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

/** How well a folded text answers a folded query: 0 is no match, 100 is the
 *  text itself. Every word of the query must start a word of the text, or the
 *  whole query must stand somewhere in it. */
export function scoreText(text: string, query: string): number {
  if (!text || !query) return 0
  if (text === query) return 100
  // A few points for a query that covers more of the text, so "lucid" puts
  // "Lucid Dreams" over "Lucid Dreams (Forget Me) [Demo]".
  const cover = Math.round(9 * Math.min(1, query.length / text.length))
  if (text.startsWith(query)) return (text[query.length] === ' ' ? 80 : 74) + cover
  const at = text.indexOf(` ${query}`)
  if (at >= 0) return 60 + cover
  const words = text.split(' ')
  const asked = query.split(' ')
  if (asked.length > 1 && asked.every((a) => words.some((w) => w.startsWith(a)))) return 45 + cover
  return query.length > 1 && text.includes(query) ? 30 + cover : 0
}

/** Whether two words are at most one typed letter apart: one wrong, missing,
 *  extra, or two swapped. */
export function oneTypoApart(a: string, b: string): boolean {
  if (a === b) return true
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1)
}

/** The same question for a query with a slip in it ("lucid draems"). Only words
 *  of four letters and up may be off, or everything short would match. */
export function scoreTypo(text: string, query: string): number {
  const words = text.split(' ')
  const asked = query.split(' ').filter(Boolean)
  if (!asked.some((a) => a.length >= 4)) return 0
  const ok = asked.every((a) => words.some((w) =>
    w.startsWith(a) || (a.length >= 4 && (oneTypoApart(a, w) || (w.length > a.length && oneTypoApart(a, w.slice(0, a.length)))))))
  return ok ? 20 + Math.round(9 * Math.min(1, query.length / text.length)) : 0
}

export interface Ranked<T> { item: T; score: number }

/** The best matches of a list, best first. `texts` gives an item's names, the
 *  first one the name it is shown by: a match on another counts a little less.
 *  `prefer` breaks ties (lower comes first). `slips` looks for misspellings
 *  instead of matches as typed: the caller asks for it once nothing it searches
 *  has any, or "theme" would bring up "There". */
export function rank<T>(
  items: readonly T[], query: string, texts: (item: T) => readonly string[], limit: number,
  { prefer, slips = false }: { prefer?: (item: T) => number; slips?: boolean } = {},
): Ranked<T>[] {
  const q = fold(query)
  if (!q) return []
  const score = slips ? scoreTypo : scoreText
  const found: Ranked<T>[] = []
  for (const item of items) {
    let best = 0
    const names = texts(item)
    for (let i = 0; i < names.length; i++) {
      const s = score(names[i], q) - (i ? 6 : 0)
      if (s > best) best = s
    }
    if (best > 0) found.push({ item, score: best })
  }
  return found
    .sort((a, b) => b.score - a.score || (prefer ? prefer(a.item) - prefer(b.item) : 0))
    .slice(0, limit)
}
