// Picks songs that go well after others: the heart of "Start a mix" and of
// Autoplay (lib/mixes.ts feeds it the catalogue). Imports nothing, so
// scripts/song-mix.test.cjs can run it on its own.

export interface MixSong {
  id: number
  /** The title without its version, feature or tag: one song of each goes in. */
  title: string
  era: string | null
  category: string
  /** Spelling-proof names, "Unknown" left out. */
  producers: string[]
  tempo: number | null
  /** "C minor", "F♯ major". */
  key: string | null
  /** Days since 1970 of its first recording date. */
  day: number | null
  /** The day it surfaced, the same way. */
  surfaced: number | null
  /** The average rating and how many gave one. */
  rating: number | null
  ratings: number
}

export interface MixHints {
  /** What listeners of the first seed also played, best first. */
  alsoPlayed?: readonly number[]
  liked?: ReadonlySet<number>
  /** Heard lately or queued already: picked only when nothing else is left. */
  recent?: ReadonlySet<number>
  /** Never picked. */
  skip?: ReadonlySet<number>
  random?: () => number
}

/** "All On My Own (v2) [feat. X]" -> "all on my own". */
export function mixTitle(name: string): string {
  const bare = name.replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}/g, ' ').replace(/\b(?:ft|feat)\.?\s.*$/i, ' ')
  const words = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/\p{M}+/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  // A title that is all brackets keeps them.
  return words(bare) || words(name)
}

// --- What two songs share -------------------------------------------------------

/** How far apart two tempos feel, as a share: 150 and 75 are the same pulse. */
export function tempoGap(a: number | null, b: number | null): number | null {
  if (!a || !b) return null
  return Math.min(...[1, 2, 0.5].map((m) => Math.abs((b * m) / a - 1)))
}

const NOTES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/** A key's place on the circle of fifths, minor keys at their relative major's. */
function wheel(key: string | null): { at: number; minor: boolean } | null {
  const m = /^([A-G])\s*([#♯b♭]?)\s*(major|minor)$/i.exec(key?.trim() ?? '')
  if (!m) return null
  const minor = m[3].toLowerCase() === 'minor'
  const pitch = NOTES[m[1].toUpperCase()] + (/[#♯]/.test(m[2]) ? 1 : m[2] ? -1 : 0) + (minor ? 3 : 0)
  return { at: (((pitch % 12) + 12) * 7) % 12, minor }
}

/** 1 for the same key, a little less for its relative and its neighbors, 0 for keys that clash or aren't known. */
export function keyFit(a: string | null, b: string | null): number {
  const x = wheel(a), y = wheel(b)
  if (!x || !y) return 0
  const d = Math.abs(x.at - y.at)
  const steps = Math.min(d, 12 - d)
  if (steps === 0) return x.minor === y.minor ? 1 : 0.8
  return steps === 1 && x.minor === y.minor ? 0.7 : 0
}

const tempoFit = (gap: number | null): number =>
  gap == null ? 0 : gap <= 0.03 ? 1 : gap <= 0.06 ? 0.7 : gap <= 0.1 ? 0.25 : 0

/** How well one song leads into the next, 0 to 1. */
const flow = (a: MixSong, b: MixSong): number => (tempoFit(tempoGap(a.tempo, b.tempo)) + keyFit(a.key, b.key)) / 2

const shares = (a: MixSong, b: MixSong): boolean => a.producers.some((p) => b.producers.includes(p))

// --- The picks ------------------------------------------------------------------

/** How far down the list of likely songs the next one may come from. */
const REACH = 4

/**
 * `count` songs from the pool that sit well with the seeds, in the order to
 * play them: each leads into the next in tempo and key, no song comes twice in
 * another version, and one producer doesn't take over.
 */
export function pickMix(seeds: readonly MixSong[], pool: readonly MixSong[], count: number, hints: MixHints = {}): MixSong[] {
  if (!seeds.length || count <= 0) return []
  const random = hints.random ?? Math.random
  const also = new Map((hints.alsoPlayed ?? []).map((id, i) => [id, i]))
  const used = new Set(seeds.map((s) => s.title))
  // A producer of a handful of songs says more about a song than one of hundreds.
  const songsBy = new Map<string, number>()
  for (const s of pool) for (const p of s.producers) songsBy.set(p, (songsBy.get(p) ?? 0) + 1)
  const telling = (p: string): number => {
    const all = Math.log(Math.max(2, pool.length))
    return 0.35 + 0.65 * Math.max(0, Math.min(1, 1 - Math.log(songsBy.get(p) ?? 1) / all))
  }

  const fit = (s: MixSong): number => {
    let score = 0
    for (const seed of seeds) {
      if (s.era && s.era === seed.era) score += 1.2
      if (s.category === seed.category) score += 0.3
      const shared = s.producers.filter((p) => seed.producers.includes(p)).map(telling)
      if (shared.length) score += 2 * Math.max(...shared)
      if (s.day != null && seed.day != null) score += 1.4 * Math.exp(-Math.abs(s.day - seed.day) / 40)
      score += 1.1 * tempoFit(tempoGap(seed.tempo, s.tempo)) + 0.6 * keyFit(seed.key, s.key)
    }
    score /= seeds.length
    const rank = also.get(s.id)
    if (rank != null) score += 3 - 0.12 * rank
    if (hints.liked?.has(s.id)) score += 0.8
    // An average over a few ratings leans toward the middle.
    if (s.rating && s.ratings > 0) score += 0.7 * (((s.rating * s.ratings + 3.4 * 4) / (s.ratings + 4)) - 3.4)
    if (hints.recent?.has(s.id)) score -= 20
    return score + random() * 1.3
  }

  // The best version of each song, then the best songs.
  const best = new Map<string, { song: MixSong; score: number }>()
  for (const song of pool) {
    if (hints.skip?.has(song.id) || used.has(song.title)) continue
    const score = fit(song), had = best.get(song.title)
    if (!had || score > had.score) best.set(song.title, { song, score })
  }
  const likely = [...best.values()].sort((a, b) => b.score - a.score).slice(0, count * REACH)

  const mix: MixSong[] = []
  let last = seeds[seeds.length - 1]
  while (mix.length < count && likely.length) {
    let at = 0, top = -Infinity
    likely.forEach(({ song, score }, i) => {
      const near = [last, ...mix.slice(-3, -1)].filter((m) => shares(m, song)).length
      const value = score + 1.2 * flow(last, song) - 0.6 * near
      if (value > top) { top = value; at = i }
    })
    last = likely.splice(at, 1)[0].song
    mix.push(last)
  }
  return mix
}
