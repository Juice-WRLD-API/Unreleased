// Footage submissions (backend docs/48-footage-submissions.md). Anyone signed
// in sends in a video of Juice; trusted accounts approve it into the primary
// channel's Files under Footage/ (Footage/Freestyles/ for a freestyle).
//
// Videos are big, so the bytes go up first as a staged comp upload on the
// primary channel (compChunkedUpload.stageCompFiles) and the submission names
// that upload. The server turns away footage it already has (409) and says
// where it is, like community edits.
import { routeUrl } from './apiServers'
import { getToken } from './userApi'
import { authedRequest, defaultParseError } from './apiClient'
import { stageCompFiles } from './compChunkedUpload'
import { sha256OfBlob } from './sha256Stream'

const BASE = routeUrl('/accounts/footage-submissions')
const ADMIN_BASE = routeUrl('/accounts/admin/footage-submissions')

export type FootageStatus = 'pending' | 'approved' | 'rejected' | 'reversed'
export const FOOTAGE_STATUSES: FootageStatus[] = ['pending', 'approved', 'rejected', 'reversed']
export type FootageKind = 'freestyle' | 'instagram_live' | 'studio' | 'concert' | 'interview' | 'music_video' | 'other'
export const FOOTAGE_KINDS: { id: FootageKind; label: string }[] = [
  { id: 'freestyle', label: 'Freestyle' },
  { id: 'instagram_live', label: 'Instagram live' },
  { id: 'studio', label: 'Studio' },
  { id: 'concert', label: 'Concert' },
  { id: 'interview', label: 'Interview' },
  { id: 'music_video', label: 'Music video' },
  { id: 'other', label: 'Other' },
]

export interface FootageSubmission {
  id: number
  title: string
  kind: FootageKind
  /** Internal id of the song it shows, if one was picked. */
  song: number | null
  song_public_id: number | null
  song_name: string | null
  /** Where it is from, as the submitter wrote it. */
  source: string
  submitter_id: number | null
  submitter_username: string | null
  /** Site-relative. Public once approved; pending ones carry a signed `?t=`
   *  token (given only to the submitter and reviewers); null once rejected. */
  video_url: string | null
  extension: string
  size: number
  duration: number
  sha256: string
  notes: string
  status: FootageStatus
  reviewer_username: string | null
  review_notes: string
  comp_proposal_id: number | null
  comp_channel: string | null
  /** Where it sits in Files once approved. */
  comp_path: string | null
  created_at: string
  reviewed_at: string | null
}

/** What an upload matched, and where to send the user. */
export type FootageMatch = {
  source: string
  /** Percent. */
  score: number
  verdict: string
} & (
  | { target: 'file'; path: string; channel: string | null; title?: string }
  /** Waiting for review. `submission` and `title` only when it is yours. */
  | { target: 'pending'; mine?: boolean; submission?: number; title?: string }
)

export interface FootagePage {
  count: number
  limit: number
  offset: number
  results: FootageSubmission[]
}

export interface FootageCounts { total: number; pending: number; approved: number; rejected: number; reversed: number }

export interface FootageListParams {
  status?: FootageStatus
  limit?: number
  offset?: number
}

export const FOOTAGE_EXTENSIONS = ['mp4', 'mov', 'mkv']
export const FOOTAGE_ACCEPT = FOOTAGE_EXTENSIONS.map((e) => `.${e}`).join(',')
export const FOOTAGE_MAX_BYTES = 5 * 1024 * 1024 * 1024
export const FOOTAGE_MAX_TITLE = 200
export const FOOTAGE_MAX_SOURCE = 300
export const FOOTAGE_MAX_NOTES = 1000

/** Thrown when the server already has this footage (409); `match` says where. */
export class DuplicateFootageError extends Error {
  constructor(message: string, readonly match: FootageMatch) {
    super(message)
    this.name = 'DuplicateFootageError'
  }
}

function listUrl(base: string, params: FootageListParams = {}): string {
  const url = new URL(`${base}/`)
  if (params.status) url.searchParams.set('status', params.status)
  if (params.limit != null) url.searchParams.set('limit', String(params.limit))
  if (params.offset) url.searchParams.set('offset', String(params.offset))
  return url.toString()
}

/** The picked file's problem before anything is sent, or null when it looks fine. */
export function checkFootageFile(file: File): string | null {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (!FOOTAGE_EXTENSIONS.includes(ext)) return 'Pick an MP4, MOV or MKV video.'
  if (file.size > FOOTAGE_MAX_BYTES) return 'Videos can be at most 5 GB.'
  return null
}

/** Hex SHA-256 of the video, read in slices (videos are too big for one buffer). */
export function sha256OfVideo(file: Blob, onProgress?: (fraction: number) => void, signal?: AbortSignal): Promise<string> {
  return sha256OfBlob(file, onProgress ? (read, total) => onProgress(total ? read / total : 1) : undefined, signal)
}

/** Footage with exactly these bytes that the server already has, or null.
 *  Only the hash is sent. The full check (by sound) runs on submit. */
export async function checkFootageHash(sha256: string, signal?: AbortSignal): Promise<FootageMatch | null> {
  const url = new URL(`${BASE}/check/`)
  url.searchParams.set('sha256', sha256)
  const res = await authedRequest<{ match: FootageMatch | null }>(url.toString(), { method: 'GET', signal }, getToken())
  return res.match
}

export interface FootageFields {
  title: string
  kind: FootageKind
  /** Internal song id. */
  songId?: number | null
  source?: string
  notes?: string
}

/** Uploads the video (staged in chunks on the primary channel), then sends it
 *  in. `onProgress` covers the upload; once it reaches 1 the server is
 *  checking the video. Rejects with DuplicateFootageError when we have it. */
export async function submitFootage(
  file: File,
  fields: FootageFields,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<FootageSubmission> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  const staging = stageCompFiles([file], undefined, {
    onProgress: (sent, total) => onProgress?.(total ? Math.min(1, sent / total) : 1),
  })
  const onAbort = (): void => staging.abort()
  signal?.addEventListener('abort', onAbort, { once: true })
  let uploadId: string
  try {
    [uploadId] = await staging.promise
  } catch (e) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    throw e
  } finally {
    signal?.removeEventListener('abort', onAbort)
  }
  onProgress?.(1)
  // A 409 names what it matched; keep it while the shared parser makes the message.
  let match: FootageMatch | null = null
  const parseError = async (res: Response): Promise<string> => {
    let body: { detail?: string; match?: FootageMatch } | null = null
    try { body = await res.clone().json() } catch { body = null }
    if (res.status === 409 && body?.match) match = body.match
    if (res.status === 429) return body?.detail ?? 'You have sent in a lot of footage today. Try again tomorrow.'
    return defaultParseError(res)
  }
  try {
    return await authedRequest<FootageSubmission>(`${BASE}/`, {
      method: 'POST',
      signal,
      parseError,
      body: JSON.stringify({
        upload_id: uploadId,
        title: fields.title.trim(),
        kind: fields.kind,
        ...(fields.songId != null ? { song: fields.songId } : {}),
        source: fields.source?.trim() ?? '',
        notes: fields.notes?.trim() ?? '',
      }),
    }, getToken())
  } catch (e) {
    if (match) throw new DuplicateFootageError(e instanceof Error ? e.message : 'We already have this footage.', match)
    throw e
  }
}

/** Your own submissions, newest first. */
export async function listMyFootage(params: FootageListParams = {}): Promise<FootagePage> {
  return authedRequest<FootagePage>(listUrl(BASE, params), { method: 'GET' }, getToken())
}

export async function getMyFootage(id: number): Promise<FootageSubmission> {
  return authedRequest<FootageSubmission>(`${BASE}/${id}/`, { method: 'GET' }, getToken())
}

/** Withdraws a pending submission; the server deletes the video. */
export async function withdrawFootage(id: number): Promise<void> {
  await authedRequest<unknown>(`${BASE}/${id}/`, { method: 'DELETE' }, getToken())
}

// ── Review (trusted accounts of the primary channel, and administrators) ─────

export async function adminListFootage(params: FootageListParams = {}): Promise<FootagePage> {
  return authedRequest<FootagePage>(listUrl(ADMIN_BASE, params), { method: 'GET' }, getToken())
}

export async function adminFootageCounts(): Promise<FootageCounts> {
  return authedRequest<FootageCounts>(`${ADMIN_BASE}/?counts=1`, { method: 'GET' }, getToken())
}

/** `title` renames the file on approval. */
export async function adminReviewFootage(
  id: number, action: 'approve' | 'reject', reviewNotes?: string, title?: string,
): Promise<FootageSubmission> {
  return authedRequest<FootageSubmission>(`${ADMIN_BASE}/${id}/review/`, {
    method: 'POST',
    body: JSON.stringify({ action, review_notes: reviewNotes?.trim() ?? '', ...(title?.trim() ? { title: title.trim() } : {}) }),
  }, getToken())
}

/** Takes back an approval; the video is taken out of Files. */
export async function adminReverseFootage(id: number): Promise<FootageSubmission> {
  return authedRequest<FootageSubmission>(`${ADMIN_BASE}/${id}/reverse/`, { method: 'POST' }, getToken())
}

/** Where a <video> plays the submission, through the configured API server. Null once deleted. */
export function footageVideoUrl(s: Pick<FootageSubmission, 'video_url'>): string | null {
  return s.video_url ? routeUrl(s.video_url.replace(/^\/juicewrld(?=\/)/, '')) : null
}

export const footageKindLabel = (kind: string): string =>
  FOOTAGE_KINDS.find((k) => k.id === kind)?.label ?? 'Footage'
