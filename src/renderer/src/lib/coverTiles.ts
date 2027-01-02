/**
 * What a playlist without a cover of its own shows: four different covers for
 * the 2 by 2 grid, or the first one by itself when there aren't four. Songs of
 * one era share a cover, and the same picture four times looks like a mistake.
 */
export function coverTiles(urls: Iterable<string | null | undefined>): string[] {
  const seen = new Set<string>()
  for (const url of urls) {
    if (!url) continue
    seen.add(url)
    if (seen.size === 4) return [...seen]
  }
  return [...seen].slice(0, 1)
}
