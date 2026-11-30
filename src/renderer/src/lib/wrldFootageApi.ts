// Footage of Juice that WRLD shows while the song has no video of its own, picked by administrators
// (/accounts/admin/wrld-footage/). Players read /accounts/wrld-footage/; the reel itself is
// lib/wrldFootage.ts. See backend docs/11-admin.md, "Admin: WRLD footage".
import { routeUrl } from './apiServers'
import { apiRequest, authedRequest } from './apiClient'
import { getToken } from './userApi'
import { ls } from './persist'

const PUBLIC_URL = routeUrl('/accounts/wrld-footage/')
const ADMIN_URL = routeUrl('/accounts/admin/wrld-footage/')

export interface WrldFootageClip {
  id: number
  /** A video in the primary channel. */
  path: string
  /** Seconds into the file the players stay within; null for the file's own start or end. */
  start: number | null
  end: number | null
  label: string
  /** Admin list only. */
  added_by?: string | null
  created_at?: string
  updated_at?: string
}

export type WrldFootageInput = Partial<Pick<WrldFootageClip, 'path' | 'start' | 'end' | 'label'>>

const TTL_MS = 5 * 60 * 1000
let cache: { at: number; clips: Promise<WrldFootageClip[]> } | null = null
const listeners = new Set<() => void>()

function changed(): void {
  cache = null
  listeners.forEach((cb) => cb())
}

/** Called when an administrator changes the footage, here or in another window. */
export function onWrldFootageChange(cb: () => void): () => void {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

// The admin tab often runs in a pop-out window: a change there reaches WRLD in the main window this way.
const BUMP_KEY = 'wrldFootageAt'
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => { if (e.key === `unreleased:${BUMP_KEY}`) changed() })
}

function bump(): void {
  ls.set(BUMP_KEY, Date.now())
  changed()
}

/** Every clip, for the reel. Kept five minutes; offline, the last copy. */
export function getWrldFootage(force = false): Promise<WrldFootageClip[]> {
  if (!force && cache && Date.now() - cache.at < TTL_MS) return cache.clips
  const clips = apiRequest<{ clips?: WrldFootageClip[] }>(PUBLIC_URL, { cacheKey: 'wrld-footage' })
    .then((data) => (data.clips ?? []).filter((c) => c.path))
  // A failed read isn't kept: no footage this time, and the next song asks again.
  clips.catch(() => { if (cache?.clips === clips) cache = null })
  cache = { at: Date.now(), clips }
  return clips
}

export function getWrldFootageAdmin(signal?: AbortSignal): Promise<{ clips: WrldFootageClip[] }> {
  return authedRequest(ADMIN_URL, { signal }, getToken())
}

/** Adds a clip for every player. Administrators with two-factor only. */
export async function addWrldFootage(input: WrldFootageInput & { path: string }): Promise<WrldFootageClip> {
  const clip = await authedRequest<WrldFootageClip>(ADMIN_URL, { method: 'POST', body: JSON.stringify(input) }, getToken())
  bump()
  return clip
}

export async function updateWrldFootage(id: number, input: WrldFootageInput): Promise<WrldFootageClip> {
  const clip = await authedRequest<WrldFootageClip>(`${ADMIN_URL}${id}/`, { method: 'PATCH', body: JSON.stringify(input) }, getToken())
  bump()
  return clip
}

export async function removeWrldFootage(id: number): Promise<void> {
  await authedRequest(`${ADMIN_URL}${id}/`, { method: 'DELETE' }, getToken())
  bump()
}

/** One clip cut from a file, for `saveWrldFootageFile`: with an id it's an existing clip, without one a new one. */
export interface WrldFootageCut {
  id?: number
  start: number | null
  end: number | null
  label: string
}

/** Every clip cut from one video. */
export function getWrldFootageFile(path: string, signal?: AbortSignal): Promise<{ path: string; clips: WrldFootageClip[] }> {
  return authedRequest(`${ADMIN_URL}file/?path=${encodeURIComponent(path)}`, { signal }, getToken())
}

/** Makes the file's clips exactly `clips`, in one go: listed ids are updated, rows with no id added, the file's other
 *  clips removed. An empty list takes the file out of the footage. */
export async function saveWrldFootageFile(path: string, clips: WrldFootageCut[]): Promise<{ path: string; clips: WrldFootageClip[] }> {
  const saved = await authedRequest<{ path: string; clips: WrldFootageClip[] }>(
    `${ADMIN_URL}file/`, { method: 'PUT', body: JSON.stringify({ path, clips }) }, getToken(),
  )
  bump()
  return saved
}
