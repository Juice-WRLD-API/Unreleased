// Grails: fans mark the unsurfaced songs they want most. A public ranking, a
// count on each song, and everyone's own list. Signed-out grails are keyed by
// a random id kept on this device (sent as `Authorization: Grail <key>`, so no
// extra CORS header is needed) and move to the account on sign-in.
// Backend: library/grails.py, docs/29-grails.md. Songs use the internal id.
import { authedRequest, type ApiRequestOptions } from './apiClient'
import { routeUrl } from './apiServers'
import { getToken } from './userApi'

const GRAILS_BASE = `${routeUrl('/library')}/grails/`
export const GRAIL_KEY_STORAGE = 'unreleased:grailKey'

export type GrailSort = 'top' | 'az'
export type GrailGroupMode = 'song' | 'version'

export interface GrailEra { id: number; name: string }

/** One song, as the ranking's version rows and `mine` carry it. */
export interface GrailSong {
  id: number
  public_id: number | null
  name: string
  version_title: string
  category: string
  era: GrailEra
  image_url: string
  length: string
  /** '' when there's no audio; never offer play for those. */
  path: string
  grail_count: number
  /** Competition rank over the whole ranking; null while nobody grails it. */
  rank?: number | null
  grailed?: boolean
  /** `mine` only. */
  grailed_at?: string
}

/** A version group folded into one row (`group=song`). */
export interface GrailGroup {
  /** The leading (most-grailed) version's song id. */
  id: number
  group_id: number | null
  name: string
  era: GrailEra
  image_url: string
  /** Distinct people who grail any version. */
  grail_count: number
  rank: number | null
  grailed: boolean
  song: GrailSong
  versions: GrailSong[]
}

export type GrailRow = GrailGroup | GrailSong

export interface GrailsPage {
  count: number
  page: number
  pages: number
  page_size: number
  /** Page numbers, not URLs. */
  next: number | null
  previous: number | null
  sort: GrailSort
  group: GrailGroupMode
  results: GrailRow[]
}

export interface GrailState {
  song_id: number
  grailed: boolean
  grail_count: number
  grailable: boolean
}

export const isGrailGroup = (row: GrailRow): row is GrailGroup => 'versions' in row

/** The song ids a row stands for: every version of a folded group. */
export function grailRowSongIds(row: GrailRow): number[] {
  return isGrailGroup(row) ? row.versions.map((v) => v.id) : [row.id]
}

// ─── Lookups for code outside React ──────────────────────────────────────────
// The grails store fills these in, so plain lib code (the Tracker's `is:grailed`
// and `sort:grails`) can ask without importing the store.

let lookups: { isGrailed: (songId: number) => boolean; countOf: (songId: number) => number | undefined } = {
  isGrailed: () => false,
  countOf: () => undefined,
}
export function setGrailLookups(next: typeof lookups): void { lookups = next }
export const isSongGrailed = (songId: number): boolean => lookups.isGrailed(songId)
export const songGrailCount = (songId: number): number | undefined => lookups.countOf(songId)

// ─── The device key ──────────────────────────────────────────────────────────

function readKey(): string | null {
  try {
    const key = localStorage.getItem(GRAIL_KEY_STORAGE)
    return key && /^[A-Za-z0-9_-]{16,128}$/.test(key) ? key : null
  } catch {
    return null
  }
}

function makeKey(): string | null {
  try {
    const bytes = new Uint8Array(24)
    crypto.getRandomValues(bytes)
    const key = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    localStorage.setItem(GRAIL_KEY_STORAGE, key)
    return key
  } catch {
    return null
  }
}

/** Signed in: the token. Signed out: the device key, made on the first write. */
function grailAuth(forWrite: boolean): Record<string, string> {
  if (getToken()) return {}
  const key = readKey() ?? (forWrite ? makeKey() : null)
  return key ? { Authorization: `Grail ${key}` } : {}
}

function request<T>(url: string, init: ApiRequestOptions<T> = {}, forWrite = false): Promise<T> {
  const token = getToken()
  return authedRequest<T>(url, { ...init, headers: { ...grailAuth(forWrite), ...(init.headers as Record<string, string>) } }, token)
}

// ─── Requests ────────────────────────────────────────────────────────────────

export interface FetchGrailsOptions {
  sort?: GrailSort
  group?: GrailGroupMode
  era?: string
  q?: string
  page?: number
  pageSize?: number
  signal?: AbortSignal
}

/** The ranking. Counts can lag a fresh grail by ~90 s; `grailed` is live. */
export function fetchGrails(opts: FetchGrailsOptions = {}): Promise<GrailsPage> {
  const q = new URLSearchParams({ sort: opts.sort ?? 'top', group: opts.group ?? 'song', page: String(opts.page ?? 1) })
  if (opts.era) q.set('era', opts.era)
  if (opts.q?.trim()) q.set('q', opts.q.trim())
  if (opts.pageSize) q.set('page_size', String(opts.pageSize))
  const url = `${GRAILS_BASE}?${q}`
  return request<GrailsPage>(url, { signal: opts.signal, cacheKey: url })
}

/** One song's live count and whether you grail it. */
export function getGrailState(songId: number, signal?: AbortSignal): Promise<GrailState> {
  return request<GrailState>(`${GRAILS_BASE}${songId}/`, { signal })
}

/** PUT or DELETE; both idempotent. Only unsurfaced songs can be grailed. */
export function setSongGrailed(songId: number, grailed: boolean): Promise<GrailState> {
  return request<GrailState>(`${GRAILS_BASE}${songId}/`, { method: grailed ? 'PUT' : 'DELETE' }, true)
}

/** Your grails, newest first, including songs that have since leaked. */
export function getMyGrails(signal?: AbortSignal): Promise<{ count: number; results: GrailSong[] }> {
  if (!getToken() && !readKey()) return Promise.resolve({ count: 0, results: [] })
  return request(`${GRAILS_BASE}mine/`, { signal })
}

type ClaimListener = (result: { claimed: number; merged: number }) => void
const claimListeners = new Set<ClaimListener>()

/** Told after a claim moved anything, so the grail state can reload. */
export function onGrailsClaimed(listener: ClaimListener): () => void {
  claimListeners.add(listener)
  return () => { claimListeners.delete(listener) }
}

/** After sign-in: move this device's signed-out grails to the account, then
 *  forget the key. No-op without a key or a token. */
export async function claimGrails(): Promise<{ claimed: number; merged: number } | null> {
  const key = readKey()
  const token = getToken()
  if (!key || !token) return null
  const result = await authedRequest<{ claimed: number; merged: number }>(`${GRAILS_BASE}claim/`, {
    method: 'POST',
    body: JSON.stringify({ anon_key: key }),
  }, token)
  try { localStorage.removeItem(GRAIL_KEY_STORAGE) } catch {}
  claimListeners.forEach((l) => l(result))
  return result
}
