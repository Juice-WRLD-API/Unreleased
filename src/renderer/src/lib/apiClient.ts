// Shared HTTP layer for both juicewrldApi.ts and userApi.ts — one place that
// does the fetch, the offline-cache fallback, and error parsing, so neither
// caller has to reimplement any of it.
import { cacheGet, cacheSet } from './apiCache'
// Feeds the outage monitor (Status page, the "down" and "blocked" banners).
import { ipBlockOf, isGatewayError, noteApiResult, noteIpBlocked } from './serviceStatus'

const hostOf = (url: string): string => { try { return new URL(url).host } catch { return 'the server' } }

export async function defaultParseError(res: Response): Promise<string> {
  try {
    const body = await res.json()
    if (typeof body === 'string') return body
    if (body.detail) return String(body.detail)
    const firstKey = Object.keys(body)[0]
    if (firstKey) {
      const val = body[firstKey]
      return Array.isArray(val) ? String(val[0]) : String(val)
    }
  } catch {}
  return isGatewayError(res.status) ? `${hostOf(res.url)} isn’t answering right now` : `Request failed (${res.status})`
}

// A refused request keeps its status and, when the server says how long to
// wait (Retry-After, or DRF's "Expected available in N seconds."), that wait.
// The message is the same one a plain Error carried before.
export class ApiError extends Error {
  readonly status: number
  readonly retryAfterMs: number | null

  constructor(message: string, status: number, retryAfterMs: number | null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.retryAfterMs = retryAfterMs
  }
}

export class RateLimitedError extends ApiError {
  constructor(message: string, status: number, retryAfterMs: number | null) {
    super(message, status, retryAfterMs)
    this.name = 'RateLimitedError'
  }
}

export const isRateLimited = (err: unknown): err is RateLimitedError => err instanceof RateLimitedError

export function retryAfterMs(res: Response, message?: string): number | null {
  const header = res.headers.get('retry-after')
  if (header) {
    const seconds = Number(header)
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
    const at = Date.parse(header)
    if (Number.isFinite(at)) return Math.max(0, at - Date.now())
  }
  const match = message?.match(/available in (\d+) seconds?/i)
  return match ? Number(match[1]) * 1000 : null
}

async function errorFor(res: Response, parseError: (res: Response) => Promise<string>): Promise<ApiError> {
  const message = await parseError(res)
  const wait = retryAfterMs(res, message)
  if (res.status === 429 || (res.status === 503 && wait !== null)) return new RateLimitedError(message, res.status, wait)
  return new ApiError(message, res.status, wait)
}

const BUSY_RETRY_MAX_MS = 5000
const sleep = (ms: number, signal?: AbortSignal | null): Promise<void> => new Promise((resolve, reject) => {
  const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve() }, ms)
  const onAbort = (): void => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')) }
  if (signal?.aborted) { onAbort(); return }
  signal?.addEventListener('abort', onAbort, { once: true })
})

export interface ApiRequestOptions<T = unknown> extends RequestInit {
  // Opts a GET into the offline fallback cache — pass only for idempotent
  // reads whose staleness is acceptable (playlists, favorites, profile,
  // song/browse data). On a network-level failure (offline, DNS, etc.) the
  // last successful response for this key is returned instead of throwing, and
  // so it is when only the proxy in front of the server answers (502, 530…).
  // The server's own errors (4xx, 500, 503) always throw.
  cacheKey?: string
  parseError?: (res: Response) => Promise<string>
  // Reshapes a successful response before it's cached and returned, e.g. to
  // drop fields nobody reads so the cached copy stays small. An offline
  // fallback returns the reshaped copy.
  transform?(data: T): T
}

// Identical GETs that overlap in time share a single network round-trip.
// Mount storms are the normal case here, not the exception: the tracker view,
// the startup prefetch and the era-name loader all reach for /stats/, /eras/
// and the first /songs/ page in the same React commit, so a cold load used to
// send each of those two or three times. Keyed on the cache key (the full URL
// including params) plus the auth header, since the same URL answers
// differently signed-in and signed-out.
//
// Deliberately only *in-flight* — nothing is remembered once a request
// settles. A time-based memo would also swallow the deliberate refetch that
// follows a mutation (create playlist → refreshPlaylists), which is a
// correctness problem the duplicate requests never were.
const inFlight = new Map<string, Promise<unknown>>()

function dedupeKey(cacheKey: string, init: RequestInit): string {
  let auth = ''
  try { auth = new Headers(init.headers).get('authorization') ?? '' } catch {}
  return `${auth}\u0000${cacheKey}`
}

// Builds the `Authorization: Token …` header object callers merge into their
// request headers - a no-op object when signed out. Takes the token as a
// param (rather than reading it itself) so this file never has to import
// userApi.ts, which already imports apiRequest from here.
export function authHeaders(token: string | null): Record<string, string> {
  return token ? { Authorization: `Token ${token}` } : {}
}

// Shared "JSON body + bearer token" wrapper for lib/*Api.ts files that all
// re-implemented the same `Content-Type: application/json` + auth-header
// construction. Callers that need a different content type (file uploads) or
// raw fetch error handling keep doing that themselves - this only covers the
// common JSON case.
export async function authedRequest<T>(
  url: string,
  options: ApiRequestOptions<T> = {},
  token: string | null,
): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...authHeaders(token) }
  return apiRequest<T>(url, {
    ...options,
    headers: { ...headers, ...(options.headers as Record<string, string>) },
  })
}

// ─── The last answer first ──────────────────────────────────────────────────
// The server can take seconds over a page. Requests made with one of these
// signals are answered from the copies kept on this device (cacheKey) and
// nothing else, so the same loading code can run on them first.
const keptOnly = new WeakSet<AbortSignal>()

/**
 * Shows what `load` gives from the copies kept of its last answers, if there
 * are any, then what the server says now. `load` has to pass its signal on to
 * every request, and those need a `cacheKey`. Rejects when the real one fails;
 * `show` is never called after `signal` is aborted.
 *
 * Leaving the page doesn't stop the real one: it can take the server seconds,
 * so it is seen through and kept, and coming back joins it. `cancel` stops it,
 * for a search that asks again at every few letters.
 */
export async function lastThenFresh<T>(
  load: (signal?: AbortSignal) => Promise<T>,
  signal: AbortSignal,
  show: (data: T) => void,
  cancel = false,
): Promise<void> {
  let fresh = false
  const kept = new AbortController().signal
  keptOnly.add(kept)
  load(kept).then((data) => { if (!fresh && !signal.aborted) show(data) }, () => { /* nothing kept */ })
  const data = await load(cancel ? signal : undefined)
  fresh = true
  if (!signal.aborted) show(data)
}

export async function apiRequest<T>(url: string, options: ApiRequestOptions<T> = {}): Promise<T> {
  const { cacheKey, parseError = defaultParseError, transform, ...init } = options

  if (init.signal && keptOnly.has(init.signal)) {
    const kept = cacheKey ? cacheGet<T>(cacheKey) : undefined
    if (kept === undefined) throw new Error('No copy kept')
    return kept
  }

  const method = (init.method ?? 'GET').toUpperCase()
  // A request with its own abort signal never joins (or leads) a shared
  // in-flight fetch: aborting it would otherwise kill the same round-trip for
  // everyone else waiting on it.
  if (method === 'GET' && cacheKey && !init.signal) {
    const key = dedupeKey(cacheKey, init)
    const existing = inFlight.get(key) as Promise<T> | undefined
    if (existing) return existing
    const pending = sendRequest<T>(url, init, cacheKey, parseError, transform)
      .finally(() => { inFlight.delete(key) })
    inFlight.set(key, pending)
    return pending
  }

  return sendRequest<T>(url, init, cacheKey, parseError, transform)
}

async function sendRequest<T>(
  url: string,
  init: RequestInit,
  cacheKey: string | undefined,
  parseError: (res: Response) => Promise<string>,
  transform?: (data: T) => T,
): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, init)
    if (res.status === 503 && (init.method ?? 'GET').toUpperCase() === 'GET') {
      const wait = retryAfterMs(res)
      if (wait !== null && wait <= BUSY_RETRY_MAX_MS) {
        await sleep(wait + Math.random() * 500, init.signal)
        res = await fetch(url, init)
      }
    }
  } catch (err) {
    // A cancel is not an outage - never answer it with a stale cached copy.
    if (init.signal?.aborted) throw err
    noteApiResult(url, null)
    const cached = cacheKey ? cacheGet<T>(cacheKey) : undefined
    if (cached !== undefined) return cached
    // "Failed to fetch" says nothing to the person reading it.
    if (err instanceof TypeError) throw new TypeError(navigator.onLine === false ? 'You’re offline' : `Couldn’t reach ${hostOf(url)}`)
    throw err
  }

  noteApiResult(url, res.status)
  const block = await ipBlockOf(res)
  if (block) noteIpBlocked(url, block)
  if (cacheKey && isGatewayError(res.status)) {
    const cached = cacheGet<T>(cacheKey)
    if (cached !== undefined) return cached
  }
  if (!res.ok) throw await errorFor(res, parseError)
  if (res.status === 204) return undefined as T

  const text = await res.text()
  const parsed = (text ? JSON.parse(text) : undefined) as T
  const data = transform && parsed !== undefined ? transform(parsed) : parsed
  if (cacheKey) cacheSet(cacheKey, data)
  return data
}

export const isAbortError = (err: unknown): boolean => err instanceof DOMException && err.name === 'AbortError'

// For waiting on a request somebody else owns (a shared cache's in-flight
// fetch): stops *waiting* when the signal fires, but leaves that fetch running
// for its other callers. Requests this caller starts itself take the signal
// directly instead, so the network call is genuinely aborted.
export function untilAborted<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(new DOMException('Aborted', 'AbortError'))
    if (signal.aborted) { onAbort(); return }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

export { cacheDelete } from './apiCache'
