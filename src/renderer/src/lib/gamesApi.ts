// Catalogue games: HiLo, Leaked First, Beat Credit and Buy-In, plus the REST
// side of 1v1 for Wordle and HiLo (backend docs/34-games.md). The rules and
// round building live in lib/catalogueGames.ts; this is only the requests.
//
// The server scores every result from the picks: send picks, never a score.
import { apiRequest, authedRequest } from './apiClient'
import { routeUrl } from './apiServers'
import { getToken } from './userApi'

const BASE = routeUrl('/games/')
const MATCH_QUEUE = routeUrl('/heardle/match/queue/')

/** Server ids. The views have longer names (see catalogueGames.GAME_DEFS). */
export type GameApiId = 'hilo' | 'leaks' | 'beats' | 'buyin'
export type GameMode = 'daily' | 'unlimited'
export type LeaderboardRange = 'day' | 'week' | 'all'
export type VersusGame = 'heardle' | 'wordle' | 'hilo'

export const GAME_API_IDS: GameApiId[] = ['hilo', 'leaks', 'beats', 'buyin']

/** A song as the games show it. `id` is the internal id; `image_url` is
 *  site-relative (go through buildImageUrl); `path` is '' with no audio. */
export interface GameSongCard {
  id: number
  public_id: number | null
  name: string
  era: string | null
  category: string
  image_url: string
  path: string
  has_audio: boolean
}

export interface GameBuyCard {
  id: number
  title: string
  started_on: string | null
  ended_on: string | null
  blind: boolean
  songs: GameSongCard[]
}

export interface PairRound { a: GameSongCard; b: GameSongCard }
export interface BeatRound { song: GameSongCard; options: string[] }
export interface BuyRound { buy: GameBuyCard }
export type GameRound = PairRound | BeatRound | BuyRound

export interface HiloPool { game: 'hilo'; songs: (GameSongCard & { plays: number })[] }
export interface LeaksPool { game: 'leaks'; songs: (GameSongCard & { leaked: string })[] }
export interface BeatsPool { game: 'beats'; songs: (GameSongCard & { producer: string })[]; eras: Record<string, string[]>; producers: string[] }
export interface BuyinPool { game: 'buyin'; buys: (GameBuyCard & { goal: number })[] }
export type GamePool = HiloPool | LeaksPool | BeatsPool | BuyinPool

export interface PickReveal {
  answer: number
  /** {a, b} play counts or surfaced days; {producer}; {goal}. */
  reveal: Record<string, number | string>
}

export interface GameResult {
  id: number
  game: GameApiId
  mode: GameMode
  day: string
  score: number
  streak: number
  details: { picks?: (number | string)[]; points?: number[]; rounds?: number; cleared?: boolean }
  created_at: string | null
}

export interface GameDaily {
  game: GameApiId
  day: string
  number: number
  total: number
  rounds: GameRound[]
  /** Signed in, once today's result is in: the result plus every answer played. */
  me: (GameResult & { answers: PickReveal[] }) | null
}

export interface PickCheck extends PickReveal {
  round: number
  correct: boolean
  /** Buy-In only. */
  points?: number
}

export interface GameResultResponse extends GameResult {
  duplicate: boolean
  rank: number | null
}

export interface GameBoardEntry {
  rank: number
  user_id: number
  display_name: string
  discord_avatar: string
  score: number
  played: number
  streak: number
}

export interface GameLeaderboard {
  game: GameApiId
  range: LeaderboardRange
  mode: GameMode
  day: string
  entries: GameBoardEntry[]
  me: GameBoardEntry | null
}

export interface GameSummaryEntry {
  id: GameApiId
  label: string
  number: number
  plays_today: number
  daily_plays_today: number
  best_today: number | null
  top_streaks: { user_id: number; display_name: string; discord_avatar: string; streak: number }[]
  available: boolean
}

export interface GamesSummary { day: string; games: GameSummaryEntry[] }

/** Unlimited runs are sent as the rounds the client built. */
export type UnlimitedRound =
  | { a: number; b: number; pick: 0 | 1 }
  | { song: number; pick: string }
  | { buy: number; guess: number }

export type GameResultBody =
  | { game: GameApiId; mode: 'daily'; day: string; picks: (number | string)[] }
  | { game: GameApiId; mode: 'unlimited'; rounds: UnlimitedRound[] }

const auth = (): Record<string, string> => {
  const token = getToken()
  return token ? { Authorization: `Token ${token}` } : {}
}

export function fetchGamesSummary(): Promise<GamesSummary> {
  return apiRequest<GamesSummary>(BASE, { headers: auth() })
}

// Pools are big (the leak pool is ~0.5 MB) and change hourly at most, so one
// copy per session is plenty.
const pools = new Map<GameApiId, Promise<GamePool>>()

export function fetchGamePool(game: GameApiId): Promise<GamePool> {
  let hit = pools.get(game)
  if (!hit) {
    hit = apiRequest<GamePool>(`${BASE}${game}/pool/`)
    hit.catch(() => pools.delete(game))
    pools.set(game, hit)
  }
  return hit
}

export function fetchGameDaily(game: GameApiId, day?: string): Promise<GameDaily> {
  const q = new URLSearchParams({ game })
  if (day) q.set('day', day)
  return apiRequest<GameDaily>(`${BASE}daily/?${q}`, { headers: auth() })
}

export function checkGamePick(game: GameApiId, day: string, round: number, pick: number): Promise<PickCheck> {
  return authedRequest<PickCheck>(`${BASE}daily/check/`, {
    method: 'POST',
    body: JSON.stringify({ game, day, round, pick }),
  }, getToken())
}

export function submitGameResult(body: GameResultBody): Promise<GameResultResponse> {
  return authedRequest<GameResultResponse>(`${BASE}results/`, { method: 'POST', body: JSON.stringify(body) }, getToken())
}

export function fetchMyGameResults(game?: GameApiId): Promise<{ results: GameResult[] }> {
  return authedRequest<{ results: GameResult[] }>(`${BASE}results/${game ? `?game=${game}` : ''}`, {}, getToken())
}

export function fetchGameLeaderboard(game: GameApiId, range: LeaderboardRange = 'day', mode: GameMode = 'daily', limit = 50): Promise<GameLeaderboard> {
  const q = new URLSearchParams({ game, range, mode, limit: String(limit) })
  return apiRequest<GameLeaderboard>(`${BASE}leaderboard/?${q}`, { headers: auth() })
}

// ─── 1v1 over REST ───────────────────────────────────────────────────────────
// The socket (lib/versusSocket.ts) is the real path; these are the fallback
// for when it's down, like Heardle's pollMatchQueue.

export interface VersusQueueResult {
  queued: boolean
  game?: VersusGame
  match_id?: string
  wordle?: WordleVersusState
  hilo?: HiloVersusState
}

export interface WordleVersusRow { song_id: number; name: string; key: string; states: ('correct' | 'present' | 'absent')[] }
export interface WordleVersusState {
  length: number
  tries: number
  status: 'playing' | 'won' | 'lost'
  guesses?: WordleVersusRow[]
  rows?: WordleVersusRow['states'][]
  reveal?: { id: number; name: string; era?: string | null; imageUrl?: string }
}
export interface HiloVersusPick { pick: 0 | 1; answer: 0 | 1; reveal: { a: number; b: number } }
export interface HiloVersusState {
  total: number
  score: number
  status: 'playing' | 'won' | 'lost'
  rounds?: PairRound[]
  picks?: HiloVersusPick[]
}

export function joinVersusQueue(game: VersusGame): Promise<VersusQueueResult> {
  return authedRequest<VersusQueueResult>(MATCH_QUEUE, { method: 'POST', body: JSON.stringify({ game }) }, getToken())
}

export async function leaveVersusQueue(): Promise<void> {
  try {
    await authedRequest(MATCH_QUEUE, { method: 'DELETE' }, getToken())
  } catch {
    // Nothing queued: fine.
  }
}

export interface VersusBoardEntry {
  rank: number
  user_id: number
  display_name: string
  discord_avatar: string
  played: number
  won: number
  lost: number
  drawn: number
  win_rate: number
}

export function fetchVersusLeaderboard(game: VersusGame): Promise<{ game: VersusGame; entries: VersusBoardEntry[]; me: VersusBoardEntry | null }> {
  return apiRequest(routeUrl(`/heardle/leaderboard/?board=versus&game=${game}`), { headers: auth() })
}
