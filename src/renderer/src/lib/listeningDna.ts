// Listening DNA: a personal profile built from your own plays (the Your DNA
// part of Wrapped, /wrapped, and the terminal's `dna`). Pure: lib/statsCatalog resolves ids to
// songs, the caller passes them in. Nothing here leaves the device; DNA is
// only shared when the person presses Share on the card.
//
// Every tag carries the sentence that earned it ("62% of your plays were
// DRFL"), so a label never shows without its reason.

import { CATEGORY_LABELS, parseDuration } from './juicewrldApi'
import { allTimePrefs, splitCredits } from './listeningStats'
import { playcountsFromEvents, listeningPlaysCoverageStart, type ListeningPlayEvent } from './listeningPlays'
import type { SongPreference } from './songPrefs'
import type { StatsSong } from './statsCatalog'

export type DnaPeriod = '7' | '30' | 'month' | 'year' | 'all'

export const DNA_PERIODS: { value: DnaPeriod; label: string }[] = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: 'month', label: 'This month' },
  { value: 'year', label: 'This year' },
  { value: 'all', label: 'All time' },
]

export function dnaPeriodLabel(period: DnaPeriod, now = new Date()): string {
  if (period === 'month') return now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  if (period === 'year') return String(now.getFullYear())
  return period === 'all' ? 'All time' : `Last ${period} days`
}

/** Epoch ms the period starts at; 0 for all time. */
export function dnaPeriodStart(period: DnaPeriod, now = new Date()): number {
  if (period === 'month') return new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  if (period === 'year') return new Date(now.getFullYear(), 0, 1).getTime()
  if (period === '30' || period === '7') return now.getTime() - Number(period) * 86400000
  return 0
}

export function dnaEvents(events: ListeningPlayEvent[], period: DnaPeriod, now = new Date()): ListeningPlayEvent[] {
  const start = dnaPeriodStart(period, now)
  if (!start) return events
  return events.filter((e) => {
    const t = Date.parse(e.played_at)
    return Number.isFinite(t) && t >= start
  })
}

/** Per-song counts for the period. All time also takes the uncapped running
 *  totals from songPrefs (the log keeps only the newest plays). */
export function dnaCounts(events: ListeningPlayEvent[], period: DnaPeriod, songPrefs: Record<number, SongPreference>, now = new Date()): Map<number, number> {
  if (period === 'all') return new Map(allTimePrefs(events, songPrefs).map((p) => [p.song, p.playcount]))
  return playcountsFromEvents(dnaEvents(events, period, now))
}

export interface DnaShare {
  key: string
  label: string
  plays: number
  songs: number
  /** 0-1 of the period's plays. */
  share: number
}

export interface DnaTag {
  id: string
  label: string
  /** The rule as it applied to you, in one sentence. */
  why: string
}

export interface DnaHabits {
  /** Plays per hour of the day, local time (24 entries). */
  hours: number[]
  /** Plays per weekday, Sunday first (7 entries). */
  weekdays: number[]
  /** Most days in a row with a play, inside the period. */
  longestStreak: number
  /** Days in a row up to today (0 if nothing today or yesterday). */
  currentStreak: number
  /** Days with at least one play. */
  activeDays: number
  /** Plays the habits were read from (the timestamped log only). */
  timedPlays: number
}

export interface ListeningDna {
  period: DnaPeriod
  plays: number
  songs: number
  seconds: number
  eras: DnaShare[]
  /** Released / leaks / sessions / unsurfaced, in that order. */
  depth: DnaShare[]
  producers: DnaShare[]
  top: { song: StatsSong; plays: number }[]
  habits: DnaHabits
  tags: DnaTag[]
  /** When the play log starts, if it starts inside the period: habits (and,
   *  except for all time, every number) only cover plays since then. */
  partialSince: number | null
}

const DEPTH_ORDER = ['released', 'unreleased', 'recording_session', 'unsurfaced'] as const
const DEPTH_LABELS: Record<string, string> = {
  released: 'Released',
  unreleased: 'Leaks',
  recording_session: 'Sessions',
  unsurfaced: 'Unsurfaced',
}

function shares(counts: Map<number, number>, songs: Map<number, StatsSong>, keysOf: (s: StatsSong) => { key: string; label: string }[]): DnaShare[] {
  const acc = new Map<string, DnaShare>()
  let total = 0
  for (const [id, n] of counts) {
    const song = songs.get(id)
    if (!song) continue
    total += n
    for (const { key, label } of keysOf(song)) {
      const cur = acc.get(key) ?? { key, label, plays: 0, songs: 0, share: 0 }
      cur.plays += n
      cur.songs += 1
      acc.set(key, cur)
    }
  }
  return [...acc.values()]
    .map((e) => ({ ...e, share: total ? e.plays / total : 0 }))
    .sort((a, b) => b.plays - a.plays || a.label.localeCompare(b.label))
}

const dayKey = (t: number): number => {
  const d = new Date(t)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

export function dnaHabits(events: ListeningPlayEvent[], now = new Date()): DnaHabits {
  const hours = new Array(24).fill(0)
  const weekdays = new Array(7).fill(0)
  const days = new Set<number>()
  let timed = 0
  for (const e of events) {
    const t = Date.parse(e.played_at)
    if (!Number.isFinite(t)) continue
    const d = new Date(t)
    hours[d.getHours()]++
    weekdays[d.getDay()]++
    days.add(dayKey(t))
    timed++
  }
  const sorted = [...days].sort((a, b) => a - b)
  let longest = 0
  let run = 0
  let prev: number | null = null
  for (const day of sorted) {
    // Day keys are local midnights; DST makes a day 23 or 25 hours.
    run = prev !== null && Math.round((day - prev) / 86400000) === 1 ? run + 1 : 1
    longest = Math.max(longest, run)
    prev = day
  }
  let current = 0
  let cursor = dayKey(now.getTime())
  if (!days.has(cursor)) cursor = dayKey(cursor - 12 * 3600000)
  while (days.has(cursor)) {
    current++
    cursor = dayKey(cursor - 12 * 3600000)
  }
  return { hours, weekdays, longestStreak: longest, currentStreak: current, activeDays: days.size, timedPlays: timed }
}

const pct = (x: number): string => `${Math.round(x * 100)}%`
const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString()} ${n === 1 ? one : many}`

/** Tags, each with the rule that earned it. A period with fewer than
 *  MIN_PLAYS plays earns none: too little to say anything about. */
export const MIN_PLAYS_FOR_TAGS = 15

export function dnaTags(dna: Omit<ListeningDna, 'tags'>, grailCount: number | null): DnaTag[] {
  const out: DnaTag[] = []
  if (dna.plays < MIN_PLAYS_FOR_TAGS) return out
  const depth = (k: string): DnaShare | undefined => dna.depth.find((d) => d.key === k)
  const top = dna.eras[0]
  if (top && top.share >= 0.4) {
    out.push({ id: 'loyalist', label: `${top.label} Loyalist`, why: `${pct(top.share)} of your plays were ${top.label}.` })
  }
  const eraCount = dna.eras.filter((e) => e.plays > 0).length
  if (eraCount >= 8 && (top?.share ?? 1) < 0.25) {
    out.push({ id: 'era-hopper', label: 'Era Hopper', why: `You played songs from ${eraCount} eras and none took more than a quarter of your plays.` })
  }
  const leaks = depth('unreleased')
  const sessions = depth('recording_session')
  const unsurfaced = depth('unsurfaced')
  const deep = (leaks?.plays ?? 0) + (sessions?.plays ?? 0) + (unsurfaced?.plays ?? 0)
  if (deep / dna.plays >= 0.6) {
    out.push({ id: 'deep-cut', label: 'Deep Cut Specialist', why: `${pct(deep / dna.plays)} of your plays were songs that were never released.` })
  }
  if (sessions && sessions.plays >= 10 && sessions.share >= 0.15) {
    out.push({ id: 'session-digger', label: 'Session Digger', why: `${plural(sessions.plays, 'play')} of recording sessions, ${pct(sessions.share)} of your listening.` })
  }
  if (unsurfaced && unsurfaced.plays >= 10) {
    out.push({ id: 'remasters', label: 'Unsurfaced Seeker', why: `You played ${plural(unsurfaced.plays, 'unsurfaced remaster or snippet', 'unsurfaced remasters and snippets')}.` })
  }
  const released = depth('released')
  if (released && released.share >= 0.8) {
    out.push({ id: 'purist', label: 'Released Purist', why: `${pct(released.share)} of your plays were officially released songs.` })
  }
  const first = dna.top[0]
  if (first && first.plays >= 10 && first.plays / dna.plays >= 0.15) {
    out.push({ id: 'on-repeat', label: 'On Repeat', why: `${first.song.name} was ${pct(first.plays / dna.plays)} of your plays (${plural(first.plays, 'play')}).` })
  }
  if (dna.plays >= 50 && dna.songs / dna.plays >= 0.6) {
    out.push({ id: 'explorer', label: 'Explorer', why: `${plural(dna.songs, 'different song')} in ${plural(dna.plays, 'play')}.` })
  }
  const producer = dna.producers[0]
  if (producer && producer.share >= 0.3 && producer.plays >= 10) {
    out.push({ id: 'producer', label: `${producer.label} Devotee`, why: `${pct(producer.share)} of your plays were produced by ${producer.label}.` })
  }
  const h = dna.habits
  if (h.timedPlays >= MIN_PLAYS_FOR_TAGS) {
    const night = [22, 23, 0, 1, 2, 3].reduce((n, i) => n + h.hours[i], 0)
    const morning = [5, 6, 7, 8].reduce((n, i) => n + h.hours[i], 0)
    if (night / h.timedPlays >= 0.4) out.push({ id: 'night-owl', label: 'Night Owl', why: `${pct(night / h.timedPlays)} of your plays were between 10 pm and 4 am.` })
    if (morning / h.timedPlays >= 0.3) out.push({ id: 'early-bird', label: 'Early Bird', why: `${pct(morning / h.timedPlays)} of your plays were between 5 and 9 am.` })
  }
  if (h.longestStreak >= 7) {
    out.push({ id: 'streak', label: 'Every Day', why: `You listened ${plural(h.longestStreak, 'day')} in a row.` })
  }
  if (grailCount != null && grailCount >= 5) {
    out.push({ id: 'grail-hunter', label: 'Grail Hunter', why: `You've grailed ${plural(grailCount, 'unsurfaced song')}.` })
  }
  return out
}

export function buildListeningDna(input: {
  period: DnaPeriod
  events: ListeningPlayEvent[]
  songPrefs: Record<number, SongPreference>
  songs: Map<number, StatsSong>
  /** Your grail count, or null when grails aren't loaded. */
  grailCount: number | null
  now?: Date
}): ListeningDna {
  const now = input.now ?? new Date()
  const counts = dnaCounts(input.events, input.period, input.songPrefs, now)
  let plays = 0
  let seconds = 0
  let songsPlayed = 0
  const top: { song: StatsSong; plays: number }[] = []
  for (const [id, n] of counts) {
    const song = input.songs.get(id)
    if (!song) continue
    plays += n
    songsPlayed++
    seconds += parseDuration(song.length) * n
    top.push({ song, plays: n })
  }
  top.sort((a, b) => b.plays - a.plays || a.song.name.localeCompare(b.song.name))

  const eras = shares(counts, input.songs, (s) => (s.era?.name ? [{ key: s.era.name, label: s.era.name }] : []))
  const depthAll = shares(counts, input.songs, (s) => (s.category ? [{ key: s.category, label: DEPTH_LABELS[s.category] ?? CATEGORY_LABELS[s.category] ?? s.category }] : []))
  const depth = DEPTH_ORDER.map((k) => depthAll.find((d) => d.key === k) ?? { key: k, label: DEPTH_LABELS[k], plays: 0, songs: 0, share: 0 })
  const producers = shares(counts, input.songs, (s) => splitCredits(s.producers).map((n) => ({ key: n.toLowerCase(), label: n })))

  const periodEvents = dnaEvents(input.events, input.period, now)
  const start = dnaPeriodStart(input.period, now)
  const logStart = listeningPlaysCoverageStart(input.events)
  // The log is newer than the period (or got capped): habits only see part of it.
  const partialSince = logStart !== null && logStart > (start || 0) + 86400000 ? logStart : null

  const base = {
    period: input.period,
    plays, songs: songsPlayed, seconds,
    eras, depth, producers,
    top: top.slice(0, 10),
    habits: dnaHabits(periodEvents, now),
    partialSince,
  }
  return { ...base, tags: dnaTags(base, input.grailCount) }
}

export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** "late night" / "morning"... for the busiest hour. */
export function partOfDay(hour: number): string {
  if (hour < 5) return 'late night'
  if (hour < 12) return 'morning'
  if (hour < 17) return 'afternoon'
  if (hour < 22) return 'evening'
  return 'late night'
}

export function busiest(values: number[]): number {
  let best = 0
  for (let i = 1; i < values.length; i++) if (values[i] > values[best]) best = i
  return best
}
