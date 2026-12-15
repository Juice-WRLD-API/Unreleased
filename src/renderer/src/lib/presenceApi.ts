// Listening now: how many people are on the app, and how many are on each
// song. Counts only; the server never says who. Backend:
// juicewrld/presence.py, docs/33-song-page-extras.md. Songs use the internal id.
//
// The main window sends a heartbeat every 30 s while it is visible
// (startPresence, called by App). Pop-outs never send one, or they would count
// twice; they only read counts for the songs they show. Components ask for a
// song's count with useListeningCount, which keeps that id on the watch list
// while mounted, so a Tracker only asks about the rows on screen.
//
// In the main window, heartbeats and count reads go over the devices socket
// (devicesSocket.ts, backend playback_devices.py) whenever it is up, so an
// open app costs no HTTP request every 30 s. HTTP is the fallback: before the
// socket is up, on a server without socket presence, and in pop-outs.
import { useEffect, useSyncExternalStore } from 'react'
import { authedRequest } from './apiClient'
import { routeUrl } from './apiServers'
import { onPresenceSocket, presenceSocketReady, sendPresenceFrame } from './devicesSocket'
import { getToken } from './userApi'
import type { JWApiSong } from './juicewrldApi'

const PRESENCE_BASE = `${routeUrl('/presence')}/`
const CLIENT_KEY = 'unreleased:presenceId'
const BEAT_MS = 30_000
const MAX_WATCH = 200

export interface PresenceCounts {
  online: number
  /** Song id (as a string) -> listeners. Every id asked for, zeros included. */
  songs: Record<string, number>
  ttl: number
}

export interface PresenceTopSong extends JWApiSong {
  listening: number
}

export interface PresenceBeat {
  songId: number | null
  view?: string
}

function presenceClientId(): string {
  try {
    const saved = localStorage.getItem(CLIENT_KEY)
    if (saved && /^[A-Za-z0-9_-]{16,128}$/.test(saved)) return saved
  } catch {}
  const bytes = new Uint8Array(18)
  crypto.getRandomValues(bytes)
  const id = Array.from(bytes, (b) => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_'[b & 63]).join('')
  try { localStorage.setItem(CLIENT_KEY, id) } catch {}
  return id
}

/** Send one heartbeat. The reply carries the counts for `watch` too. */
export function sendPresenceBeat(beat: PresenceBeat, watch: number[] = []): Promise<PresenceCounts> {
  return authedRequest<PresenceCounts>(PRESENCE_BASE, {
    method: 'POST',
    body: JSON.stringify({
      // Ignored when signed in; kept so a stale token still counts once.
      client_id: presenceClientId(),
      song_id: beat.songId,
      view: beat.view ?? '',
      watch: watch.slice(0, MAX_WATCH),
    }),
  }, getToken())
}

/** The online count and listeners for each id (up to 200). */
export function getPresence(songIds: number[] = [], signal?: AbortSignal): Promise<PresenceCounts> {
  const ids = songIds.slice(0, MAX_WATCH).join(',')
  return authedRequest<PresenceCounts>(`${PRESENCE_BASE}${ids ? `?songs=${ids}` : ''}`, { signal }, null)
}

/** Songs with the most listeners right now. */
export function getPresenceTop(limit = 10, signal?: AbortSignal): Promise<{ online: number; results: PresenceTopSong[] }> {
  return authedRequest(`${PRESENCE_BASE}top/?limit=${limit}`, { signal }, null)
}

// --- Shared counts --------------------------------------------------------

const counts = new Map<number, number>()
const watched = new Map<number, number>() // id -> how many mounted watchers
const listeners = new Set<() => void>()
let isMain = false
let pollTimer: ReturnType<typeof setTimeout> | null = null
let missingTimer: ReturnType<typeof setTimeout> | null = null

function notifyPresence(): void {
  for (const l of listeners) l()
}

function absorbCounts(res: PresenceCounts): void {
  for (const [id, n] of Object.entries(res.songs ?? {})) counts.set(Number(id), n)
  notifyPresence()
}

const watchList = (): number[] => [...watched.keys()].slice(0, MAX_WATCH)

// A newly watched id with no count yet gets one shortly, in one batch,
// rather than waiting up to 30 s for the next heartbeat or poll.
function askForMissingSoon(): void {
  if (missingTimer) return
  missingTimer = setTimeout(() => {
    missingTimer = null
    const unknown = watchList().filter((id) => !counts.has(id))
    if (!unknown.length || document.visibilityState !== 'visible') return
    // The reply comes back as a socket event (startPresence takes it).
    if (sendPresenceFrame({ type: 'presence.read', songs: unknown })) return
    getPresence(unknown).then(absorbCounts, () => {})
  }, 600)
}

// Pop-outs read counts for what they show, on the same 30 s beat.
function schedulePopoutPoll(): void {
  if (isMain || pollTimer || !watched.size) return
  pollTimer = setTimeout(() => {
    pollTimer = null
    if (document.visibilityState === 'visible' && watched.size) {
      getPresence(watchList()).then(absorbCounts, () => {}).finally(schedulePopoutPoll)
    } else schedulePopoutPoll()
  }, BEAT_MS)
}

function watchSong(id: number): () => void {
  watched.set(id, (watched.get(id) ?? 0) + 1)
  if (!counts.has(id)) askForMissingSoon()
  schedulePopoutPoll()
  return () => {
    const n = (watched.get(id) ?? 1) - 1
    if (n <= 0) watched.delete(id)
    else watched.set(id, n)
  }
}

function subscribePresence(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Listeners on a song right now; null until known. */
export function useListeningCount(songId: number | null | undefined): number | null {
  useEffect(() => (songId ? watchSong(songId) : undefined), [songId])
  return useSyncExternalStore(subscribePresence, () => (songId ? counts.get(songId) ?? null : null))
}

/** "3 listening" / "1 listening". */
export const listeningLabel = (n: number): string => `${n.toLocaleString()} listening`

/**
 * Main window only. `current` says what to report: the song playing (or null)
 * and the view. Beats every 30 s while the window is visible, at once when it
 * comes back, and when the song changes (call the returned `nudge`).
 */
export function startPresence(current: () => PresenceBeat): { stop: () => void; nudge: () => void } {
  isMain = true
  let timer: ReturnType<typeof setTimeout> | null = null
  let stopped = false
  let lastSent = 0

  const beatNow = (): void => {
    if (stopped || document.visibilityState !== 'visible') return
    if (timer) { clearTimeout(timer); timer = null }
    lastSent = Date.now()
    const beat = current()
    // Over the socket the reply arrives as a `counts` event below.
    if (sendPresenceFrame({ type: 'presence', client_id: presenceClientId(), song_id: beat.songId, watch: watchList() })) {
      timer = setTimeout(beatNow, BEAT_MS)
      return
    }
    sendPresenceBeat(beat, watchList()).then(absorbCounts, () => {}).finally(() => {
      if (!stopped && !timer) timer = setTimeout(beatNow, BEAT_MS)
    })
  }

  const onVisibility = (): void => {
    if (document.visibilityState === 'visible') beatNow()
    else if (timer) { clearTimeout(timer); timer = null }
  }

  // A song change: report it soon, but never more than every 5 s.
  const nudge = (): void => {
    if (stopped) return
    const wait = Math.max(0, 5000 - (Date.now() - lastSent))
    if (timer) clearTimeout(timer)
    timer = setTimeout(beatNow, wait)
  }

  const offSocket = onPresenceSocket((event) => {
    if (stopped) return
    if (event.type === 'counts') absorbCounts(event)
    // The socket is (back) up: move the next beat onto it.
    else nudge()
  })

  document.addEventListener('visibilitychange', onVisibility)
  // The socket usually comes up within a second or two of launch; give it a
  // moment so the first beat doesn't go over HTTP.
  if (presenceSocketReady()) beatNow()
  else timer = setTimeout(beatNow, 3000)
  return {
    stop: () => {
      stopped = true
      isMain = false
      if (timer) clearTimeout(timer)
      offSocket()
      document.removeEventListener('visibilitychange', onVisibility)
    },
    nudge,
  }
}
