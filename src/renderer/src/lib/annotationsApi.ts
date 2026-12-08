// Lyric annotations: community notes on one to four lyric lines. Anyone signed
// in writes one; untrusted authors' notes wait for review by trusted accounts,
// whose own go live at once. Backend: library/annotations.py,
// docs/32-lyric-annotations.md. Songs are addressed by the internal id.
import { authedRequest, defaultParseError } from './apiClient'
import { routeUrl } from './apiServers'
import { getToken } from './userApi'

const LIBRARY_BASE = routeUrl('/library')

// Server limits (library/annotations.py).
export const ANNOTATION_MAX_CHARS = 2000
export const ANNOTATION_MAX_SPAN = 4

export type AnnotationStatus = 'pending' | 'approved' | 'rejected'

export interface AnnotationAuthor {
  id: number
  display_name: string
  /** URL avatars only; '' when the account has a custom (data URI) one. */
  avatar: string
}

export interface LyricAnnotation {
  id: number
  song_id: number
  /** The annotated lines, whitespace-collapsed, joined with "\n". */
  anchor_text: string
  /** Index of the first line in the lyrics the writer saw. */
  anchor_index: number
  span: number
  body: string
  status: AnnotationStatus
  author: AnnotationAuthor | null
  created_at: string
  edited_at: string | null
  upvotes: number
  voted: boolean
  is_mine: boolean
  can_edit: boolean
  can_delete: boolean
  can_vote: boolean
  /** Only to the author and reviewers. */
  review_note?: string
  reviewed_at?: string | null
  /** Detail, review queue and review responses only. */
  song?: { id: number; name: string } | null
}

export interface SongAnnotations {
  song_id: number
  can_review: boolean
  results: LyricAnnotation[]
}

export interface PendingAnnotationsPage {
  count: number
  page: number
  page_size: number
  has_more: boolean
  results: LyricAnnotation[]
}

export interface AnnotationVoteState {
  id: number
  voted: boolean
  upvotes: number
}

const songAnnotationsUrl = (songId: number): string => `${LIBRARY_BASE}/songs/${songId}/annotations/`
const annotationUrl = (id: number): string => `${LIBRARY_BASE}/annotations/${id}/`

// Writing is limited (30 an hour by default). Say when it opens up again.
async function parseAnnotationError(res: Response): Promise<string> {
  if (res.status === 429) {
    const wait = Number(res.headers.get('Retry-After'))
    if (wait > 0) {
      return `You're annotating a lot. You can write again in ${wait < 90 ? `${Math.ceil(wait)} seconds` : `${Math.ceil(wait / 60)} minutes`}.`
    }
    return "You're annotating a lot. Try again in a bit."
  }
  return defaultParseError(res)
}

/** Approved notes, plus the caller's own in any status. */
export function getSongAnnotations(songId: number, signal?: AbortSignal): Promise<SongAnnotations> {
  return authedRequest<SongAnnotations>(songAnnotationsUrl(songId), { signal }, getToken())
}

export function getAnnotation(id: number, signal?: AbortSignal): Promise<LyricAnnotation> {
  return authedRequest<LyricAnnotation>(annotationUrl(id), { signal }, getToken())
}

/** `lines` are the annotated lines as shown; `anchorIndex` is the first one's index. */
export function postAnnotation(songId: number, lines: string[], anchorIndex: number, body: string): Promise<LyricAnnotation> {
  return authedRequest<LyricAnnotation>(songAnnotationsUrl(songId), {
    method: 'POST',
    body: JSON.stringify({ anchor_text: lines, anchor_index: Math.max(0, anchorIndex), body }),
    parseError: parseAnnotationError,
  }, getToken())
}

/** An untrusted author's edit sends the note back to review. */
export function editAnnotation(id: number, body: string): Promise<LyricAnnotation> {
  return authedRequest<LyricAnnotation>(annotationUrl(id), {
    method: 'PATCH',
    body: JSON.stringify({ body }),
  }, getToken())
}

export function deleteAnnotation(id: number): Promise<void> {
  return authedRequest<void>(annotationUrl(id), { method: 'DELETE' }, getToken())
}

export function setAnnotationVoted(id: number, voted: boolean): Promise<AnnotationVoteState> {
  return authedRequest<AnnotationVoteState>(`${annotationUrl(id)}vote/`, { method: voted ? 'PUT' : 'DELETE' }, getToken())
}

/** The review queue, oldest first (trusted accounts only). */
export function getPendingAnnotations(page = 1, pageSize = 30, signal?: AbortSignal): Promise<PendingAnnotationsPage> {
  const q = new URLSearchParams({ page: String(page), page_size: String(pageSize) })
  return authedRequest<PendingAnnotationsPage>(`${LIBRARY_BASE}/annotations/pending/?${q}`, { signal }, getToken())
}

export function reviewAnnotation(id: number, action: 'approve' | 'reject', note = ''): Promise<LyricAnnotation> {
  return authedRequest<LyricAnnotation>(`${annotationUrl(id)}review/`, {
    method: 'POST',
    body: JSON.stringify({ action, note }),
  }, getToken())
}
