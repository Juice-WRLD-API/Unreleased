// Which picked covers are gone, and how two addresses of one cover are told to be the same.
// Imports nothing: juicewrldApi reads it, and scripts/gone-covers.test.cjs runs it.

const gone = new Set<string>()

/** True for a picked cover (songPrefs.cover_url) that was found not to exist, until the app restarts. */
export function isCoverGone(coverUrl: string): boolean {
  return gone.has(coverUrl)
}

export function markCoverGone(coverUrl: string): void {
  gone.add(coverUrl)
}

/** One key for a cover however it's asked for (full, `small=1`, a thumbnail). Null for what can't go missing. */
export function coverKey(url: string): string | null {
  if (!/^https?:/.test(url)) return null
  try {
    const u = new URL(url)
    const path = u.searchParams.get('path')
    if (path && /\/files\/(download|image-thumbnail)\/$/.test(u.pathname)) {
      return `file:${JSON.stringify({ path, channel: u.searchParams.get('channel') ?? '' })}`
    }
    return u.href
  } catch {
    return null
  }
}

let indexedFrom: object | null = null
let index = new Map<string, number[]>()

/** The songs each picked cover belongs to. Worked out once per set of prefs, as covers fail by the dozen. */
export function prefsByCover(
  prefs: Record<number, { cover_url: string | null }>,
  resolve: (coverUrl: string | null) => string | undefined,
): Map<string, number[]> {
  if (indexedFrom === prefs) return index
  indexedFrom = prefs
  index = new Map()
  for (const id in prefs) {
    const url = prefs[id].cover_url && resolve(prefs[id].cover_url)
    const key = url && coverKey(url)
    if (!key) continue
    const songs = index.get(key)
    if (songs) songs.push(Number(id))
    else index.set(key, [Number(id)])
  }
  return index
}

/** Where a cover was moved to: the one file left with exactly its name. Two of them is a guess, so none. */
export function movedCover(path: string, found: { name: string; path: string; type: string }[]): string | null {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
  const same = found.filter((f) => f.type === 'file' && f.path !== path && f.path.slice(f.path.lastIndexOf('/') + 1).toLowerCase() === name)
  return same.length === 1 ? same[0].path : null
}
