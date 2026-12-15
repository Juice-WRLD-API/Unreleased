import { loadAllSongs, type JWApiSong } from './juicewrldApi'
import { songBeatCredits } from './trackerSearch'
import { beatDisplayName, beatKey } from './beatCredits'

// Beat name → the songs made on it, for the Tracker's Beats strip and the
// terminal's `beats` (docs/41-search.md). Built once per catalogue load
// (loadAllSongs returns the same array until its TTL runs out); matching a
// query is a plain scan of ~1,000 keys, no regex.

export interface BeatEntry {
  /** Grouping key (beatKey): lowercase, no tempo, no punctuation. */
  key: string
  /** The most common way the name is written, without the tempo. */
  name: string
  songIds: number[]
}

const built = new WeakMap<JWApiSong[], BeatEntry[]>()

export function buildBeatIndex(songs: JWApiSong[]): BeatEntry[] {
  const hit = built.get(songs)
  if (hit) return hit
  const groups = new Map<string, { ids: number[]; names: Map<string, number> }>()
  for (const s of songs) {
    const seen = new Set<string>()
    for (const raw of songBeatCredits(s).instrumental) {
      const key = beatKey(raw)
      if (key.length < 2 || seen.has(key)) continue
      seen.add(key)
      let g = groups.get(key)
      if (!g) { g = { ids: [], names: new Map() }; groups.set(key, g) }
      g.ids.push(s.id)
      const name = beatDisplayName(raw)
      g.names.set(name, (g.names.get(name) ?? 0) + 1)
    }
  }
  const out: BeatEntry[] = []
  for (const [key, g] of groups) {
    let name = ''
    let best = 0
    for (const [n, c] of g.names) if (c > best) { name = n; best = c }
    out.push({ key, name, songIds: g.ids })
  }
  out.sort((a, b) => b.songIds.length - a.songIds.length || a.name.localeCompare(b.name))
  built.set(songs, out)
  return out
}

/** Beats whose name holds every word of `query`, names that start with it
 *  first, then by how many songs use them. Empty for under two letters. */
export function matchBeats(index: BeatEntry[], query: string, limit = 8): BeatEntry[] {
  const q = beatKey(query)
  if (q.length < 2) return []
  const words = q.split(' ')
  const starts: BeatEntry[] = []
  const rest: BeatEntry[] = []
  for (const e of index) {
    if (!words.every((w) => e.key.includes(w))) continue
    ;(e.key.startsWith(q) || e.key.includes(` ${q}`) ? starts : rest).push(e)
    if (starts.length >= limit) break
  }
  return [...starts, ...rest].slice(0, limit)
}

/** The index over the whole catalogue. */
export async function loadBeatIndex(): Promise<BeatEntry[]> {
  return buildBeatIndex(await loadAllSongs())
}
