// Listening leaderboard: who logged the most plays (backend
// accounts/listening_leaderboard.py, docs/08-accounts.md). Shown on Wrapped.
// Only accounts with a public play history are listed; `me` comes back for
// anyone signed in, with `listed: false` when they're hidden.
import { authedRequest } from './apiClient'
import { routeUrl } from './apiServers'
import { getToken } from './userApi'

export type ListenBoardRange = 'week' | 'month' | 'all'

export interface ListenBoardEntry {
  rank: number
  user_id: number
  display_name: string
  /** A URL or a site-relative `/juicewrld/accounts/avatar/…` path ('' for none). */
  avatar: string
  plays: number
  songs: number
}

export interface ListenBoardMe {
  /** null with no plays in the range. */
  rank: number | null
  user_id: number
  display_name?: string
  avatar?: string
  plays: number
  songs: number
  /** False while the account's play history is private: not on the board. */
  listed: boolean
}

export interface ListenBoard {
  range: ListenBoardRange
  /** Listed accounts with a play in the range. */
  total: number
  entries: ListenBoardEntry[]
  me: ListenBoardMe | null
}

export const LISTEN_BOARD_RANGES: { id: ListenBoardRange; label: string }[] = [
  { id: 'week', label: 'This week' },
  { id: 'month', label: '30 days' },
  { id: 'all', label: 'All time' },
]

export function fetchListenBoard(range: ListenBoardRange = 'week', limit = 50): Promise<ListenBoard> {
  return authedRequest<ListenBoard>(
    routeUrl(`/accounts/listening/leaderboard/?range=${range}&limit=${limit}`),
    { method: 'GET' },
    getToken(),
  )
}
