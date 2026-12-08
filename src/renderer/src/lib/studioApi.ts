// Studio's server side (backend docs/44-studio.md): vocal separation jobs, the
// material for a fan remaster, and projects saved on the account. The mixing
// itself happens on the device (lib/sessionMaker.ts).
import { apiRequest, authedRequest } from './apiClient'
import { routeUrl } from './apiServers'
import { buildStreamUrl } from './juicewrldApi'
import type { CommunityEditPage } from './communityEditsApi'
import { getToken } from './userApi'

const STUDIO_BASE = routeUrl('/studio')
const EDITS_BASE = routeUrl('/accounts/community-edits')

export interface StudioOptions {
  separation_available: boolean
  unavailable_reason: string | null
  max_seconds: number
  active_limit: number
  rate: string
  model: string
  max_projects: number
}

export type SeparationStatus = 'queued' | 'processing' | 'completed' | 'failed'

export interface Separation {
  id: string
  status: SeparationStatus
  /** Place in line while queued (1 = next), else null. */
  position: number | null
  progress: number
  channel: string | null
  path: string
  /** A file inside the zip at `path`. */
  entry: string | null
  song_id: number | null
  duration: number | null
  /** Site-relative; absolute through stemUrl(). */
  vocal_url: string | null
  instrumental_url: string | null
  error: string | null
  created_at: string | null
  finished_at: string | null
}

export interface SeparationSource {
  path: string
  channel?: string | null
  entry?: string | null
  /** Internal song id. */
  song?: number | null
}

export interface RemasterSong {
  id: number
  public_id: number | null
  name: string
  image_url: string | null
  era: string | null
}

export interface RemasterMaterial {
  song: { id: number; public_id: number | null; name: string; category: string }
  channel: string | null
  instrumentals: { path: string; name: string; size: number }[]
  snippets: { id: number; path: string; kind: string; duration: number | null; separation: Separation | null }[]
}

export type StudioProjectKind = 'session' | 'remaster' | 'blank'

export interface StudioProjectSummary {
  id: string
  name: string
  kind: StudioProjectKind
  song_id: number | null
  song_name: string | null
  created_at: string
  updated_at: string
}

export interface StudioProjectRecord<T = unknown> extends StudioProjectSummary {
  data: T
}

export interface StudioProjectFields<T = unknown> {
  name?: string
  kind?: StudioProjectKind
  /** Internal song id, or null to clear it. */
  song?: number | null
  data?: T
}

/** A stem's site-relative URL (`/juicewrld/studio/...`) as an absolute one on the configured server. */
export function stemUrl(sep: Separation, which: 'vocal' | 'instrumental'): string | null {
  const rel = which === 'vocal' ? sep.vocal_url : sep.instrumental_url
  if (!rel) return null
  return `${STUDIO_BASE}/separate/${sep.id}/${which}/`
}

const VIDEO_EXT = /\.(mp4|mov|m4v|webm|mkv|avi)$/i

/** A Files path as audio Studio can decode: the file itself, or for a video the
 *  sound the server cuts out of it. */
export function sourceAudioUrl(path: string, channel?: string | null): string {
  if (!VIDEO_EXT.test(path)) return buildStreamUrl(path, channel ?? undefined)
  const c = channel ? `&channel=${encodeURIComponent(channel)}` : ''
  return `${routeUrl('/files/download-compressed/')}?path=${encodeURIComponent(path)}&bitrate=256k${c}`
}

export const separationDone = (s: Pick<Separation, 'status'>): boolean => s.status === 'completed' || s.status === 'failed'

export function getStudioOptions(): Promise<StudioOptions> {
  return apiRequest<StudioOptions>(`${STUDIO_BASE}/`)
}

/** Separates a Files path (or one entry of a session zip). An unchanged source
 *  that was already separated, or is waiting, comes back as that same job. */
export function requestSeparation(source: SeparationSource): Promise<Separation> {
  return authedRequest<Separation>(`${STUDIO_BASE}/separate/`, {
    method: 'POST',
    body: JSON.stringify({
      path: source.path,
      ...(source.channel ? { channel: source.channel } : {}),
      ...(source.entry ? { entry: source.entry } : {}),
      ...(source.song != null ? { song: source.song } : {}),
    }),
  }, getToken())
}

export function getSeparation(id: string, signal?: AbortSignal): Promise<Separation> {
  return apiRequest<Separation>(`${STUDIO_BASE}/separate/${id}/`, { signal })
}

/** The separations you asked for, newest first. */
export async function listSeparations(): Promise<Separation[]> {
  const res = await authedRequest<{ results: Separation[] }>(`${STUDIO_BASE}/separate/`, { method: 'GET' }, getToken())
  return res.results
}

/** Takes one off your list; its stems stay on the server for anyone else. */
export async function forgetSeparation(id: string): Promise<void> {
  await authedRequest<unknown>(`${STUDIO_BASE}/separate/${id}/`, { method: 'DELETE' }, getToken())
}

/** Unsurfaced songs that have an instrumental and snippets to remaster from. */
export async function listRemasterSongs(): Promise<RemasterSong[]> {
  const res = await apiRequest<{ results: RemasterSong[] }>(`${STUDIO_BASE}/remasters/`)
  return res.results
}

/** One song's instrumentals and snippets (with any separation), by internal id. */
export function getRemasterMaterial(songId: number): Promise<RemasterMaterial> {
  return apiRequest<RemasterMaterial>(`${STUDIO_BASE}/remasters/${songId}/`)
}

export async function listStudioProjects(): Promise<StudioProjectSummary[]> {
  const res = await authedRequest<{ results: StudioProjectSummary[] }>(`${STUDIO_BASE}/projects/`, { method: 'GET' }, getToken())
  return res.results
}

export function getStudioProject<T = unknown>(id: string): Promise<StudioProjectRecord<T>> {
  return authedRequest<StudioProjectRecord<T>>(`${STUDIO_BASE}/projects/${id}/`, { method: 'GET' }, getToken())
}

export function createStudioProject<T = unknown>(fields: StudioProjectFields<T> & { name: string; data: T }): Promise<StudioProjectRecord<T>> {
  return authedRequest<StudioProjectRecord<T>>(`${STUDIO_BASE}/projects/`, { method: 'POST', body: JSON.stringify(fields) }, getToken())
}

export function updateStudioProject<T = unknown>(id: string, fields: StudioProjectFields<T>): Promise<StudioProjectRecord<T>> {
  return authedRequest<StudioProjectRecord<T>>(`${STUDIO_BASE}/projects/${id}/`, { method: 'PATCH', body: JSON.stringify(fields) }, getToken())
}

export async function deleteStudioProject(id: string): Promise<void> {
  await authedRequest<unknown>(`${STUDIO_BASE}/projects/${id}/`, { method: 'DELETE' }, getToken())
}

/** Someone's approved community edits, for their profile. `kinds` filters, e.g.
 *  ['studio_edit', 'remaster'] for what they made in Studio. */
export function listUserEdits(userId: number, kinds?: string[], limit = 50, offset = 0): Promise<CommunityEditPage> {
  const url = new URL(`${EDITS_BASE}/by/${userId}/`)
  if (kinds?.length) url.searchParams.set('kind', kinds.join(','))
  url.searchParams.set('limit', String(limit))
  url.searchParams.set('offset', String(offset))
  return apiRequest<CommunityEditPage>(url.toString())
}
