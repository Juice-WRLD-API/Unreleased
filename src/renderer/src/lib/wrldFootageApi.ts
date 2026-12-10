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

// Proposals: anyone signed in suggests clips, a trusted account approves them (backend docs/11-admin.md,
// "WRLD footage proposals"). The video is already in Files, or the proposer's own comp upload of it.
const PROPOSALS_URL = routeUrl('/accounts/wrld-footage/proposals/')

export type FootageProposalStatus = 'pending' | 'approved' | 'rejected'

export interface FootageProposalClip {
  start: number | null
  end: number | null
  label: string
}

export interface WrldFootageProposal {
  id: number
  path: string
  /** Set when the video comes with the proposer's own comp upload. */
  comp_proposal: { id: number; status: string } | null
  /** False while the video isn't in Files yet (its upload is waiting): approving it fails until it is. */
  file_ready: boolean
  clips: FootageProposalClip[]
  /** The video's clips already showing, for the reviewer. */
  existing_clips: WrldFootageClip[]
  notes: string
  status: FootageProposalStatus
  username: string | null
  user_id: number
  reviewer_username: string | null
  review_notes: string
  applied_clip_ids: number[]
  created_at: string | null
  reviewed_at: string | null
}

export interface FootageProposalPage {
  count: number
  limit: number
  offset: number
  results: WrldFootageProposal[]
}

export type FootageProposalInput =
  ({ path: string; comp_proposal?: never } | { comp_proposal: number; path?: never })
  & { clips: FootageProposalClip[]; notes?: string }

/** Suggests clips. A trusted account's proposal on a video already in Files comes back approved. */
export async function proposeWrldFootage(input: FootageProposalInput): Promise<WrldFootageProposal> {
  const made = await authedRequest<WrldFootageProposal>(PROPOSALS_URL, { method: 'POST', body: JSON.stringify(input) }, getToken())
  if (made.status === 'approved') bump()
  return made
}

/** Your own proposals; `queue` (trusted) everyone's, pending unless `status` says otherwise. */
export function getFootageProposals(opts: { queue?: boolean; status?: FootageProposalStatus | ''; path?: string; limit?: number; offset?: number } = {}, signal?: AbortSignal): Promise<FootageProposalPage> {
  const q = new URLSearchParams()
  if (opts.queue) q.set('queue', '1')
  if (opts.status) q.set('status', opts.status)
  if (opts.path) q.set('path', opts.path)
  if (opts.limit) q.set('limit', String(opts.limit))
  if (opts.offset) q.set('offset', String(opts.offset))
  const qs = q.toString()
  return authedRequest(`${PROPOSALS_URL}${qs ? `?${qs}` : ''}`, { signal }, getToken())
}

export function getFootageProposal(id: number): Promise<WrldFootageProposal> {
  return authedRequest(`${PROPOSALS_URL}${id}/`, {}, getToken())
}

/** Takes back your own pending proposal. */
export async function withdrawFootageProposal(id: number): Promise<void> {
  await authedRequest(`${PROPOSALS_URL}${id}/`, { method: 'DELETE' }, getToken())
}

/** Trusted accounts. `clips` on approve replaces the proposed list (a trimmed range, a dropped clip). */
export async function reviewFootageProposal(
  id: number, action: 'approve' | 'reject', opts: { notes?: string; clips?: FootageProposalClip[] } = {},
): Promise<WrldFootageProposal> {
  const body: Record<string, unknown> = { action, review_notes: opts.notes ?? '' }
  if (opts.clips) body.clips = opts.clips
  const done = await authedRequest<WrldFootageProposal>(`${PROPOSALS_URL}${id}/review/`, { method: 'POST', body: JSON.stringify(body) }, getToken())
  if (done.status === 'approved') bump()
  return done
}
