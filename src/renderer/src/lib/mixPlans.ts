// Home's mixes for the day, from what was played and liked on this device. Only
// decides which mixes there are and what goes in them; lib/homeMixes.ts names
// them and turns them into tracks. Imports nothing but the picking, so
// scripts/song-mix.test.cjs can run it.
import { pickMix, type MixSong } from './songMix'

export type MixKind = 'song' | 'likes' | 'era' | 'producer' | 'again' | 'new' | 'surfaced'

export interface MixPlan {
  kind: MixKind
  /** The song's id, the era or the producer it goes by. */
  about: string | null
  songs: MixSong[]
}

export interface MixFacts {
  /** Every play kept on this device: the song and when, in milliseconds. */
  plays: readonly { song: number; at: number }[]
  liked: ReadonlySet<number>
  now: number
}

const DAY = 86_400_000
/** A mix with fewer songs than this isn't worth a card. */
const FEWEST = 8

/** Numbers that come out the same all day, so a mix isn't another one at every visit. */
export function dayRandom(text: string): () => number {
  let h = 1779033703 ^ text.length
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 3432918353)
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function most<K>(counts: ReadonlyMap<K, number>, fewest = 1): K | null {
  let best: K | null = null, top = fewest - 1
  for (const [key, n] of counts) if (n > top) { best = key; top = n }
  return best
}

const add = <K>(counts: Map<K, number>, key: K): void => { counts.set(key, (counts.get(key) ?? 0) + 1) }

export function planMixes(pool: readonly MixSong[], facts: MixFacts, day: string, size: number): MixPlan[] {
  const byId = new Map(pool.map((s) => [s.id, s]))
  const lately = facts.plays.filter((p) => facts.now - p.at < 60 * DAY && byId.has(p.song))
  const played = new Set(facts.plays.map((p) => p.song))
  // An older or newer version of a song counts as the song.
  const playedTitles = new Set([...played].map((id) => byId.get(id)?.title).filter(Boolean))
  const lastPlay = new Map<number, number>()
  const plays = new Map<number, number>()
  for (const p of facts.plays) {
    lastPlay.set(p.song, Math.max(lastPlay.get(p.song) ?? 0, p.at))
    add(plays, p.song)
  }
  const random = (what: string): (() => number) => dayRandom(`${day}/${what}`)
  const shuffled = <T>(list: readonly T[], what: string): T[] => {
    const next = random(what)
    return list.map((item) => ({ item, at: next() })).sort((a, b) => a.at - b.at).map((x) => x.item)
  }
  const plans: MixPlan[] = []
  const put = (kind: MixKind, about: string | null, songs: MixSong[]): void => {
    if (songs.length >= FEWEST) plans.push({ kind, about, songs: songs.slice(0, size) })
  }
  /** Songs from `from` in an order that flows, starting at one of them. */
  const ordered = (from: readonly MixSong[], what: string): MixSong[] => {
    const [first, ...rest] = shuffled(from, what)
    return first ? [first, ...pickMix([first], rest, size - 1, { random: random(what), liked: facts.liked })] : []
  }

  // The song that was on the most this week.
  const week = new Map<number, number>()
  for (const p of lately) if (facts.now - p.at < 7 * DAY) add(week, p.song)
  const fan = most(week, 2)
  const seed = fan != null ? byId.get(fan) : undefined
  if (seed) put('song', String(seed.id), [seed, ...pickMix([seed], pool, size - 1, { random: random('song'), liked: facts.liked })])

  const liked = pool.filter((s) => facts.liked.has(s.id))
  if (liked.length >= 3) {
    put('likes', null, pickMix(shuffled(liked, 'likes').slice(0, 4), pool, size, { random: random('likes'), liked: facts.liked }))
  }

  const eras = new Map<string, number>(), producers = new Map<string, number>()
  for (const p of lately) {
    const song = byId.get(p.song)!
    if (song.era) add(eras, song.era)
    for (const name of song.producers) add(producers, name)
  }
  const era = most(eras, 3)
  if (era) put('era', era, ordered(pool.filter((s) => s.era === era), 'era'))
  const producer = most(producers, 3)
  if (producer) put('producer', producer, ordered(pool.filter((s) => s.producers.includes(producer)), 'producer'))

  const old = pool.filter((s) => {
    const last = lastPlay.get(s.id)
    return last != null && facts.now - last > 30 * DAY && ((plays.get(s.id) ?? 0) >= 2 || facts.liked.has(s.id))
  })
  put('again', null, ordered(old, 'again'))

  const loved = pool.filter((s) => (s.rating ?? 0) >= 4.4 && s.ratings >= 4 && !playedTitles.has(s.title))
  put('new', null, ordered(loved, 'new'))

  const today = facts.now / DAY
  const fresh = pool.filter((s) => s.surfaced != null && s.surfaced <= today && today - s.surfaced < 365).sort((a, b) => b.surfaced! - a.surfaced!)
  put('surfaced', null, ordered(fresh.slice(0, Math.max(FEWEST * 2, size * 2)), 'surfaced'))
  return plans
}
