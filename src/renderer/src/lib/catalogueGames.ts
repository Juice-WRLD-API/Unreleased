// Rules for the catalogue games beside Heardle and Wordle: HiLo, Leaked First,
// Beat Credit and Buy-In (backend docs/34-games.md, requests in gamesApi.ts).
//
// Daily rounds come from the server without answers and each pick is checked
// there. Unlimited rounds are built here from the game's pool, which does
// carry the answers, and the finished run is replayed by the server.
import type {
  BeatsPool, BuyinPool, GameApiId, GamePool, GameRound, GameSongCard, HiloPool, LeaksPool,
  PickReveal, UnlimitedRound,
} from './gamesApi'
import type { ViewType } from '../types'

export type CatalogueGameView = Extract<ViewType, 'hilo' | 'leakedfirst' | 'beatcredit' | 'buyin'>

export interface GameDef {
  id: GameApiId
  view: CatalogueGameView
  label: string
  /** One line for the games home and the intro. */
  blurb: string
  how: string[]
  /** Streak games end at the first miss; Buy-In plays a fixed set. */
  streak: boolean
  path: string
}

export const GAME_DEFS: Record<GameApiId, GameDef> = {
  hilo: {
    id: 'hilo', view: 'hilo', label: 'HiLo', path: '/hilo', streak: true,
    blurb: 'Two songs. Which one has more plays?',
    how: [
      'Each round shows two songs. Pick the one with more plays on Unreleased, all time.',
      'Keep going until you get one wrong. Your score is your streak.',
      'Hover a song (or tap its play button) to hear a few seconds of it.',
    ],
  },
  leaks: {
    id: 'leaks', view: 'leakedfirst', label: 'Leaked First', path: '/leaked-first', streak: true,
    blurb: 'Two leaks. Which one surfaced first?',
    how: [
      'Each round shows two leaked songs. Pick the one that surfaced earlier.',
      'The longer your streak, the closer the dates get: a month or more apart at first, then within a month, then within a week.',
      'One wrong answer ends the run.',
    ],
  },
  beats: {
    id: 'beats', view: 'beatcredit', label: 'Beat Credit', path: '/beat-credit', streak: true,
    blurb: 'A song and four producers. Who made the beat?',
    how: [
      'Each round shows a song and four producers. Pick who produced it.',
      'The wrong answers are producers Juice worked with in the same era.',
      'One wrong answer ends the run.',
    ],
  },
  buyin: {
    id: 'buyin', view: 'buyin', label: 'Buy-In', path: '/buy-in', streak: false,
    blurb: 'Guess what a group buy set out to raise.',
    how: [
      'Each round shows a finished group buy. Guess its listed goal in US dollars.',
      'Spot on scores 100. Half or double scores 50. A quarter or four times scores nothing.',
      'Five rounds, up to 500 points. Goals are what fans listed, not verified amounts.',
    ],
  },
}

export const GAME_ORDER: GameApiId[] = ['hilo', 'leaks', 'beats', 'buyin']

export const gameForView = (view: ViewType): GameDef | null =>
  GAME_ORDER.map((id) => GAME_DEFS[id]).find((d) => d.view === view) ?? null

export const BUYIN_ROUNDS = 5

// ─── Scoring ──────────────────────────────────────────────────────────────────

/** 100 × (1 − |ln(guess/goal)| / ln 4), floored at 0. Same as the server. */
export function buyinPoints(guess: number, goal: number): number {
  if (!(guess > 0) || !(goal > 0) || !Number.isFinite(guess)) return 0
  return Math.max(0, Math.round(100 * (1 - Math.abs(Math.log(guess / goal)) / Math.log(4))))
}

/** Leaked First's date gap for a round, by streak: 30+ days, 7-29, then 1-6. */
export function leakGap(index: number): { low: number; high: number | null; label: string } {
  if (index >= 10) return { low: 1, high: 7, label: 'Within a week of each other' }
  if (index >= 5) return { low: 7, high: 30, label: 'Within a month of each other' }
  return { low: 30, high: null, label: 'A month or more apart' }
}

// ─── Unlimited rounds ─────────────────────────────────────────────────────────

/** A built round: what's shown, plus the answer we already know. */
export interface LocalRound {
  round: GameRound
  answer: PickReveal
  /** What the server replays for this round, minus the pick. */
  ref: { a: number; b: number } | { song: number } | { buy: number }
}

const DAY_MS = 86_400_000
const pickOne = <T,>(list: T[]): T => list[Math.floor(Math.random() * list.length)]
const strip = <T extends object, K extends string>(card: T, ...keys: K[]): Omit<T, K> => {
  const out = { ...card } as Record<string, unknown>
  for (const k of keys) delete out[k]
  return out as Omit<T, K>
}

function shuffle<T>(list: T[]): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** The next unlimited round, or null when the pool can't make one. `used`
 *  holds ids already shown this run, so nothing repeats while the pool lasts. */
export function nextLocalRound(pool: GamePool, index: number, used: Set<number>): LocalRound | null {
  if (pool.game === 'hilo' || pool.game === 'leaks') {
    const songs = (pool as HiloPool | LeaksPool).songs as (GameSongCard & { plays?: number; leaked?: string })[]
    const value = (s: typeof songs[number]): number => (pool.game === 'hilo' ? s.plays ?? 0 : Date.parse(s.leaked ?? ''))
    const gap = pool.game === 'leaks' ? leakGap(index) : null
    for (let tries = 0; tries < 4000; tries++) {
      const a = pickOne(songs)
      const b = pickOne(songs)
      if (a.id === b.id || value(a) === value(b)) continue
      // Late in a long run the pool can run dry; allow repeats then.
      if (tries < 2000 && (used.has(a.id) || used.has(b.id))) continue
      if (gap) {
        const days = Math.abs(value(a) - value(b)) / DAY_MS
        if (days < gap.low || (gap.high !== null && days >= gap.high)) continue
      }
      used.add(a.id); used.add(b.id)
      const answer = pool.game === 'hilo' ? (value(a) > value(b) ? 0 : 1) : (value(a) < value(b) ? 0 : 1)
      const shown = pool.game === 'hilo' ? 'plays' : 'leaked'
      return {
        round: { a: strip(a, shown) as GameSongCard, b: strip(b, shown) as GameSongCard },
        answer: { answer, reveal: pool.game === 'hilo' ? { a: a.plays ?? 0, b: b.plays ?? 0 } : { a: a.leaked ?? '', b: b.leaked ?? '' } },
        ref: { a: a.id, b: b.id },
      }
    }
    return null
  }
  if (pool.game === 'beats') {
    const p = pool as BeatsPool
    const fresh = p.songs.filter((s) => !used.has(s.id))
    const song = pickOne(fresh.length ? fresh : p.songs)
    if (!song) return null
    const taken = new Set([song.producer.toLowerCase()])
    const decoys = shuffle((p.eras[song.era ?? ''] ?? []).filter((n) => !taken.has(n.toLowerCase()))).slice(0, 3)
    decoys.forEach((n) => taken.add(n.toLowerCase()))
    if (decoys.length < 3) decoys.push(...shuffle(p.producers.filter((n) => !taken.has(n.toLowerCase()))).slice(0, 3 - decoys.length))
    if (decoys.length < 3) return null
    const options = shuffle([song.producer, ...decoys])
    used.add(song.id)
    return {
      round: { song: strip(song, 'producer') as GameSongCard, options },
      answer: { answer: options.indexOf(song.producer), reveal: { producer: song.producer } },
      ref: { song: song.id },
    }
  }
  const p = pool as BuyinPool
  const fresh = p.buys.filter((b) => !used.has(b.id))
  const buy = pickOne(fresh.length ? fresh : p.buys)
  if (!buy) return null
  used.add(buy.id)
  return { round: { buy: strip(buy, 'goal') }, answer: { answer: buy.goal, reveal: { goal: buy.goal } }, ref: { buy: buy.id } }
}

/** One played round, daily or unlimited. */
export interface PlayedRound {
  pick: number
  correct: boolean
  answer: PickReveal
  points?: number
}

export function isRight(game: GameApiId, pick: number, answer: PickReveal): boolean {
  return game === 'buyin' ? buyinPoints(pick, Number(answer.answer)) > 0 : pick === answer.answer
}

/** A finished unlimited run as the server replays it. */
export function unlimitedRounds(game: GameApiId, rounds: LocalRound[], played: PlayedRound[]): UnlimitedRound[] {
  return played.map((p, i) => {
    const ref = rounds[i].ref
    if ('a' in ref) return { a: ref.a, b: ref.b, pick: p.pick as 0 | 1 }
    if ('song' in ref) return { song: ref.song, pick: (rounds[i].round as { options: string[] }).options[p.pick] }
    return { buy: ref.buy, guess: p.pick }
  })
}

export function runScore(game: GameApiId, played: PlayedRound[]): number {
  if (game === 'buyin') return played.reduce((n, p) => n + (p.points ?? 0), 0)
  let n = 0
  for (const p of played) { if (!p.correct) break; n++ }
  return n
}

export function runOver(game: GameApiId, played: PlayedRound[], total: number): boolean {
  if (played.length >= total) return true
  return GAME_DEFS[game].streak && played.some((p) => !p.correct)
}

// ─── Saved progress and stats (per device) ────────────────────────────────────
// A daily run survives a reload: the picks and their answers are kept until
// the day changes. Signed in, a finished day also comes back from the server.

const PREFIX = 'unreleased:games:'

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw ? JSON.parse(raw) as T : null
  } catch {
    return null
  }
}

function writeJson(key: string, value: unknown): void {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)) } catch {}
}

export interface SavedDaily { day: string; played: PlayedRound[]; submitted?: boolean }

export function loadDailyProgress(game: GameApiId, day: string): SavedDaily | null {
  const saved = readJson<SavedDaily>(`daily:${game}`)
  return saved && saved.day === day ? saved : null
}

export function saveDailyProgress(game: GameApiId, saved: SavedDaily): void {
  writeJson(`daily:${game}`, saved)
}

export interface LocalGameStats {
  played: number
  bestDaily: number
  bestUnlimited: number
  streak: number
  lastDay: string | null
}

const EMPTY_STATS: LocalGameStats = { played: 0, bestDaily: 0, bestUnlimited: 0, streak: 0, lastDay: null }

export function loadGameStats(game: GameApiId): LocalGameStats {
  return { ...EMPTY_STATS, ...readJson<LocalGameStats>(`stats:${game}`) }
}

function previousDay(day: string): string {
  const d = new Date(`${day}T12:00:00`)
  d.setDate(d.getDate() - 1)
  return d.toISOString().slice(0, 10)
}

export function recordLocalResult(game: GameApiId, mode: 'daily' | 'unlimited', score: number, day: string): LocalGameStats {
  const s = loadGameStats(game)
  if (mode === 'daily') {
    if (s.lastDay === day) return s
    s.streak = s.lastDay === previousDay(day) ? s.streak + 1 : 1
    s.lastDay = day
    s.bestDaily = Math.max(s.bestDaily, score)
  } else {
    s.bestUnlimited = Math.max(s.bestUnlimited, score)
  }
  s.played += 1
  writeJson(`stats:${game}`, s)
  return s
}

// ─── Sharing ──────────────────────────────────────────────────────────────────

/** Spoiler-free: one square per round. Buy-In's colour is how close you were. */
export function gameShareText(game: GameApiId, number: number | null, played: PlayedRound[], mode: 'daily' | 'unlimited', link: string): string {
  const def = GAME_DEFS[game]
  const squares = played.map((p) => {
    if (game !== 'buyin') return p.correct ? '🟩' : '🟥'
    const pts = p.points ?? 0
    return pts >= 80 ? '🟩' : pts >= 40 ? '🟨' : pts > 0 ? '🟧' : '🟥'
  })
  const rows: string[] = []
  for (let i = 0; i < squares.length; i += 10) rows.push(squares.slice(i, i + 10).join(''))
  const score = game === 'buyin' ? `${runScore(game, played)}/${BUYIN_ROUNDS * 100}` : `streak ${runScore(game, played)}`
  const title = mode === 'daily' && number ? `${def.label} #${number}` : `${def.label} (unlimited)`
  return `Unreleased ${title} · ${score}\n\n${rows.join('\n')}\n\n${link}`
}

// ─── Formatting ───────────────────────────────────────────────────────────────

export function formatDay(iso: string): string {
  const d = new Date(`${iso}T12:00:00`)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export function formatUsd(n: number): string {
  return `$${Math.round(n).toLocaleString('en-US')}`
}

export function formatPlays(n: number): string {
  return n.toLocaleString('en-US')
}
