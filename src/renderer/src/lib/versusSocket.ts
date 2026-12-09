// The 1v1 match socket for Wordle and HiLo (backend docs/34-games.md). It's
// the same socket Heardle versus uses (lib/heardleMatchApi.ts); this client
// speaks the newer frames, which carry the game name. Only one of the two is
// open at a time: the versus picker mounts one panel.
import { getToken } from './userApi'
import { baseFor } from './apiServers'
import type { HiloVersusState, VersusGame, WordleVersusRow, WordleVersusState } from './gamesApi'

export interface VersusMatched {
  game: VersusGame
  match_id: string
  opponent_id?: number
  wordle?: WordleVersusState
  hilo?: HiloVersusState
}

export interface VersusMove {
  game: VersusGame
  user_id: number
  guess_count: number
  status: 'playing' | 'won' | 'lost'
  /** Yours only: the Wordle row or the HiLo pick with its answer. */
  move?: WordleVersusRow | { round: number; pick: 0 | 1; correct: boolean; answer: 0 | 1; reveal: { a: number; b: number } }
  wordle?: WordleVersusState
  hilo?: HiloVersusState
  /** The opponent's: Wordle colours without letters, or HiLo's score. */
  opponent?: { rows?: WordleVersusRow['states'][]; total?: number; score?: number; status?: string }
}

export interface VersusEnd {
  game?: VersusGame
  winner_id?: number | null
  drawn?: boolean
  reason?: string
  user_id?: number
  scores?: Record<string, number>
  reveal?: { id: number; name: string; era?: string | null; imageUrl?: string } | null
}

export interface VersusCallbacks {
  onWaiting: () => void
  onMatched: (m: VersusMatched) => void
  onMove: (m: VersusMove) => void
  onEnd: (e: VersusEnd) => void
  onError: (message: string) => void
  onConnection: (open: boolean) => void
}

const RETRY_MS = [1000, 2000, 4000, 8000, 10000]

function wsUrl(): string {
  const env = import.meta.env.VITE_JWAPI_WS as string | undefined
  const origin = env ? env.replace(/\/$/, '') : baseFor('/heardle').replace(/\/juicewrld\/?$/, '').replace(/^http/, 'ws')
  const token = getToken()
  return `${origin}/juicewrld/ws/heardle/match/${token ? `?token=${encodeURIComponent(token)}` : ''}`
}

let socket: WebSocket | null = null
let pending: Record<string, unknown>[] = []
let matchId: string | null = null

function send(frame: Record<string, unknown>): boolean {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(frame))
    return true
  }
  pending.push(frame)
  return false
}

export function connectVersus(cb: VersusCallbacks): () => void {
  try { socket?.close() } catch {}
  socket = null
  pending = []
  matchId = null
  let disposed = false
  let attempt = 0
  let timer: number | undefined

  const open = (): void => {
    if (disposed) return
    const ws = new WebSocket(wsUrl())
    socket = ws
    ws.onopen = () => {
      if (disposed) { try { ws.close() } catch {} ; return }
      attempt = 0
      cb.onConnection(true)
      if (matchId) ws.send(JSON.stringify({ type: 'match_ack', match_id: matchId }))
      const queued = pending
      pending = []
      queued.forEach((f) => ws.send(JSON.stringify(f)))
    }
    ws.onmessage = (ev) => {
      let data: Record<string, unknown>
      try { data = JSON.parse(String(ev.data)) } catch { return }
      switch (data.type) {
        case 'queue_waiting': cb.onWaiting(); break
        case 'queue_error':
        case 'guess_error': cb.onError(String(data.message ?? 'Something went wrong')); break
        case 'matched':
          // A Heardle match (no game, or heardle) belongs to the Heardle page.
          if (!data.game || data.game === 'heardle') {
            cb.onError('You have a Heardle match going. Finish it on the Heardle page first.')
            break
          }
          matchId = String(data.match_id)
          cb.onMatched(data as unknown as VersusMatched)
          break
        case 'guess_update':
          if (!data.game || data.game === 'heardle') break
          cb.onMove(data as unknown as VersusMove)
          break
        case 'match_end':
          // Only for the match this socket joined (not a Heardle one it was bound to).
          if (!matchId) break
          matchId = null
          cb.onEnd(data as unknown as VersusEnd)
          break
        default:
      }
    }
    ws.onclose = () => {
      if (socket === ws) socket = null
      if (disposed) return
      cb.onConnection(false)
      timer = window.setTimeout(open, RETRY_MS[Math.min(attempt++, RETRY_MS.length - 1)])
    }
  }
  open()

  return () => {
    disposed = true
    window.clearTimeout(timer)
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'queue_leave' }))
    try { socket?.close() } catch {}
    socket = null
    pending = []
    matchId = null
  }
}

export const versusJoin = (game: VersusGame): boolean => send({ type: 'queue_join', game })
export const versusLeaveQueue = (): boolean => send({ type: 'queue_leave' })
export function versusForfeit(): void {
  send({ type: 'leave_match' })
  matchId = null
}
export const versusMove = (frame: { song_id: number } | { round: number; pick: 0 | 1 }): boolean => send({ type: 'guess', ...frame })
export const versusOpen = (): boolean => socket?.readyState === WebSocket.OPEN
export function versusRebind(id: string): void { matchId = id }
