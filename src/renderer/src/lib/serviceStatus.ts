// Live outage detection: can this device reach juicewrldapi.com right now?
//
// Runs in the main window only (App calls startOutageMonitor). apiClient
// reports every request to the API origin here; a run of network failures or
// gateway errors is confirmed with /health/, and while that fails the app is
// "down" (ServiceDownBanner, the Status page's banner) and /health/ is polled
// with backoff until it answers again. "blocked" is the server answering, but
// refusing this network (403 `ip_blocked`, the API's IP blocklist).
//
// History lives on the server (lib/statusApi, the backend's status monitor).
// This only knows what is true now, which the server can't say while it's down.
import { useSyncExternalStore } from 'react'
import { API_HOST, JWAPI_BASE, routeUrl } from './apiServers'
import { showAppToast } from './appToast'

export type LiveState = 'unknown' | 'up' | 'down' | 'offline' | 'blocked'

/** Which block refused this network. Servers from before 2026-12-28 don't say. */
export interface IpBlock {
  ip: string | null
  /** The entry's id on the blocklist (`ipblock show <id>`). */
  id: number | null
}

export interface LiveStatus {
  state: LiveState
  /** When this device first found it down (or itself blocked), ms timestamp. */
  downSince: number | null
  checking: boolean
  /** Set while blocked. */
  block: IpBlock | null
  /** Next /health/ poll while down or blocked, ms timestamp. */
  nextCheckAt: number | null
}

const TIMEOUT_MS = 10_000
// Failures within this window, with no success between, before /health/ is asked.
const FAILURE_RUN = 2
const FAILURE_WINDOW_MS = 60_000
const POLL_STEPS_MS = [15_000, 30_000, 60_000]
/** Errors the proxy in front of the server answers with when the server itself
 *  doesn't (52x and 530 are Cloudflare's; 530 is its tunnel being down). */
export const isGatewayError = (status: number): boolean =>
  status === 502 || status === 504 || (status >= 520 && status <= 527) || status === 530

const apiOrigin = ((): string => {
  try { return new URL(JWAPI_BASE).origin } catch { return '' }
})()

// Pop-outs and the Desktop pages share apiClient but must not poll or raise
// the banner; only the window that called startOutageMonitor does.
let monitoring = false
let snap: LiveStatus = { state: 'unknown', downSince: null, checking: false, block: null, nextCheckAt: null }
const listeners = new Set<() => void>()

function publish(patch: Partial<LiveStatus>): void {
  snap = { ...snap, ...patch }
  listeners.forEach((l) => l())
}

export function getStatus(): LiveStatus { return snap }

export function subscribeStatus(l: () => void): () => void {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

export function useServiceStatus(): LiveStatus {
  return useSyncExternalStore(subscribeStatus, getStatus, getStatus)
}

/** Just the state, for something that needn't redraw with every check. */
export function useServiceState(): LiveStatus['state'] {
  return useSyncExternalStore(subscribeStatus, () => snap.state, () => snap.state)
}

/** The block behind a response that is the IP blocklist's refusal, else null. Reads a copy, so the caller can still
 *  use the body. */
export async function ipBlockOf(res: Response): Promise<IpBlock | null> {
  if (res.status !== 403) return null
  const body = await res.clone().json().catch(() => null)
  if (body?.code !== 'ip_blocked') return null
  return {
    ip: typeof body.ip === 'string' && body.ip ? body.ip : null,
    id: typeof body.block_id === 'number' ? body.block_id : null,
  }
}

/** What someone has to pass on to have a block lifted: "IP 203.0.113.7 · Block #74". Empty when the server didn't say. */
export function ipBlockText(block: IpBlock | null): string {
  return [block?.ip && `IP ${block.ip}`, block?.id != null && `Block #${block.id}`].filter(Boolean).join(' · ')
}

async function checkHealth(): Promise<'up' | 'down' | IpBlock> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(routeUrl('/health/'), { cache: 'no-store', signal: ctrl.signal })
    const block = await ipBlockOf(res)
    if (block) return block
    if (!res.ok) return 'down'
    return (await res.json().catch(() => null))?.status === 'ok' ? 'up' : 'down'
  } catch {
    return 'down'
  } finally {
    clearTimeout(timer)
  }
}

const deviceOffline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false

let failures: number[] = []
let pollTimer: ReturnType<typeof setTimeout> | null = null
let pollStep = 0
let rechecking: Promise<boolean> | null = null

function clearPoll(): void {
  if (pollTimer) clearTimeout(pollTimer)
  pollTimer = null
}

function schedulePoll(): void {
  clearPoll()
  if (!monitoring) return
  const delay = POLL_STEPS_MS[Math.min(pollStep, POLL_STEPS_MS.length - 1)]
  pollStep++
  publish({ nextCheckAt: Date.now() + delay })
  pollTimer = setTimeout(() => { void recheck() }, delay)
}

function goDown(): void {
  publish({ state: 'down', block: null, downSince: snap.state === 'blocked' ? Date.now() : snap.downSince ?? Date.now() })
  schedulePoll()
}

function goBlocked(block: IpBlock): void {
  if (snap.state !== 'blocked') {
    failures = []
    pollStep = 0
    publish({ state: 'blocked', block, downSince: Date.now() })
  } else if (snap.block?.ip !== block.ip || snap.block?.id !== block.id) {
    // Moved to another network that is blocked too, or blocked again under a new number.
    publish({ block })
  }
  schedulePoll()
}

function goOffline(): void {
  // The device lost its connection: not the server's outage.
  clearPoll()
  publish({ state: 'offline', block: null, nextCheckAt: null })
}

function goUp(): void {
  clearPoll()
  pollStep = 0
  failures = []
  const was = snap.state
  publish({ state: 'up', downSince: null, block: null, nextCheckAt: null })
  if (was === 'down' && monitoring) showAppToast(`${API_HOST} is back up`, { tone: 'info' })
  if (was === 'blocked' && monitoring) showAppToast(`Your network can reach ${API_HOST} again`, { tone: 'info' })
}

/** Asks /health/ now. Overlapping calls share one request. */
export function recheck(): Promise<boolean> {
  rechecking ??= (async () => {
    clearPoll()
    publish({ checking: true })
    const health = await checkHealth().finally(() => publish({ checking: false }))
    if (health === 'up') goUp()
    else if (health !== 'down') goBlocked(health)
    else if (deviceOffline()) goOffline()
    else goDown()
    return health === 'up'
  })().finally(() => { rechecking = null })
  return rechecking
}

/** Called by apiClient when a request was refused by the IP blocklist. */
export function noteIpBlocked(url: string, block: IpBlock): void {
  if (!monitoring || !apiOrigin || !url.startsWith(apiOrigin) || snap.state === 'blocked') return
  goBlocked(block)
}

/** Called by apiClient for every request it sends. `status` is null for a
 *  network failure (no response at all); aborted requests are not reported. */
export function noteApiResult(url: string, status: number | null): void {
  if (!monitoring || !apiOrigin || !url.startsWith(apiOrigin)) return
  if (snap.state === 'blocked') {
    // Only an answer that got through says the block is gone; /health/ confirms it.
    if (status !== null && status < 400) void recheck()
    return
  }
  const failed = status === null || status === 503 || isGatewayError(status)
  if (!failed) {
    failures = []
    if (snap.state === 'down' || snap.state === 'offline') void recheck()
    else if (snap.state === 'unknown') publish({ state: 'up' })
    return
  }
  if (snap.state === 'down') return
  const now = Date.now()
  failures = [...failures.filter((t) => now - t < FAILURE_WINDOW_MS), now]
  if (failures.length >= FAILURE_RUN) void recheck()
}

/** Starts the outage monitor. Main window only (App). Returns a stop. */
export function startOutageMonitor(): () => void {
  if (monitoring) return () => {}
  monitoring = true
  const onOnline = (): void => { if (snap.state === 'offline' || snap.state === 'down' || snap.state === 'blocked') void recheck() }
  const onOffline = (): void => { if (snap.state !== 'down') goOffline() }
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  return () => {
    monitoring = false
    window.removeEventListener('online', onOnline)
    window.removeEventListener('offline', onOffline)
    clearPoll()
  }
}

export function formatDuration(ms: number): string {
  const min = Math.round(ms / 60_000)
  if (min < 1) return 'under a minute'
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const m = min % 60
  if (h < 48) return m ? `${h} h ${m} min` : `${h} h`
  return `${Math.round(h / 24)} days`
}
