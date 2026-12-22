// Lyric annotations: community notes on one to four lyric lines, with text,
// colored words, or both. Anyone signed in writes one; untrusted authors' notes wait for review by trusted accounts,
// whose own go live at once. Backend: library/annotations.py,
// docs/32-lyric-annotations.md. Songs are addressed by the internal id.
import { authedRequest, defaultParseError } from './apiClient'
import { routeUrl } from './apiServers'
import { getToken } from './userApi'

const LIBRARY_BASE = routeUrl('/library')

// Server limits (library/annotations.py).
export const ANNOTATION_MAX_CHARS = 2000
export const ANNOTATION_MAX_SPAN = 4
export const ANNOTATION_MAX_COLORS = 32

export type AnnotationStatus = 'pending' | 'approved' | 'rejected'

/** Characters `from` up to `to` of the note's line `line` (an index into anchor_text's lines, offsets in that line as
 *  stored) drawn in `color` (#rgb or #rrggbb). */
export interface AnnotationColor { line: number; from: number; to: number; color: string }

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
  /** '' for a note that only colors words. */
  body: string
  /** Missing from servers older than note colors. */
  colors?: AnnotationColor[]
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
  /** Set on a note shown on another song's line (placeWithBorrowed): that line, and what the two share. */
  borrowed?: { line: string; match: SimilarMatch }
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

/** Approved notes, plus the caller's own in any status; notes that only color words too. */
export function getSongAnnotations(songId: number, signal?: AbortSignal): Promise<SongAnnotations> {
  return authedRequest<SongAnnotations>(`${songAnnotationsUrl(songId)}?colors=1`, { signal }, getToken())
}

export function getAnnotation(id: number, signal?: AbortSignal): Promise<LyricAnnotation> {
  return authedRequest<LyricAnnotation>(annotationUrl(id), { signal }, getToken())
}

/** `lines` are the annotated lines as shown; `anchorIndex` is the first one's index. `colors` index `lines`, with
 *  offsets in each line as cleanLyricLine gives it. A note needs text, colors or both. */
export function postAnnotation(songId: number, lines: string[], anchorIndex: number, body: string, colors: AnnotationColor[] = []): Promise<LyricAnnotation> {
  return authedRequest<LyricAnnotation>(songAnnotationsUrl(songId), {
    method: 'POST',
    body: JSON.stringify({ anchor_text: lines, anchor_index: Math.max(0, anchorIndex), body, ...(colors.length ? { colors } : {}) }),
    parseError: parseAnnotationError,
  }, getToken())
}

/** An untrusted author's edit sends the note back to review. Leave a key out to keep it. */
export function editAnnotation(id: number, change: { body?: string; colors?: AnnotationColor[] }): Promise<LyricAnnotation> {
  return authedRequest<LyricAnnotation>(annotationUrl(id), {
    method: 'PATCH',
    body: JSON.stringify(change),
  }, getToken())
}

export function deleteAnnotation(id: number): Promise<void> {
  return authedRequest<void>(annotationUrl(id), { method: 'DELETE' }, getToken())
}

export function setAnnotationVoted(id: number, voted: boolean): Promise<AnnotationVoteState> {
  return authedRequest<AnnotationVoteState>(`${annotationUrl(id)}vote/`, { method: voted ? 'PUT' : 'DELETE' }, getToken())
}

/** Where a similar note or line shares a phrase with the lines asked about: `span` is [from, to) of the phrase in
 *  `line` (null if the server couldn't place it). */
export interface SimilarMatch { phrase: string; line: string; span: [number, number] | null }

/** An approved note on another song's line that shares a telling phrase ("R Kelly") with the lines asked about. */
export type SimilarNote = LyricAnnotation & { match: SimilarMatch }

/** Another song's line with that phrase and no note of its own. `also` counts the same line in other songs (versions). */
export interface SimilarLine extends SimilarMatch { song: { id: number; name: string }; also: number }

export interface SimilarAnnotations {
  /** The phrases the server matched on, most telling first. */
  phrases: string[]
  notes: SimilarNote[]
  /** Only when asked for with `withLines`. */
  lines?: SimilarLine[]
}

/** Notes on other songs' lines that share a rare phrase with `lines` (one to four lyric lines), and with `withLines`
 *  other songs' lines with that phrase. `songId` (the song the lines are from) and `exclude` (a note) are left out. */
export function getSimilarAnnotations(
  lines: string[],
  opts: { songId?: number; exclude?: number; withLines?: boolean; limit?: number } = {},
  signal?: AbortSignal,
): Promise<SimilarAnnotations> {
  const q = new URLSearchParams({ text: lines.join('\n') })
  if (opts.songId) q.set('song_id', String(opts.songId))
  if (opts.exclude) q.set('exclude', String(opts.exclude))
  if (opts.withLines) q.set('lines', '1')
  if (opts.limit) q.set('limit', String(opts.limit))
  return authedRequest<SimilarAnnotations>(`${LIBRARY_BASE}/annotations/similar/?${q}`, { signal }, getToken())
}

/** A line of a song that notes on other songs explain. `text` is the line as the server stores it (timing tags out,
 *  spaces collapsed), so it stands for every line that reads the same. */
export interface BorrowedLine { text: string; notes: SimilarNote[] }

/** The lines of a song that share what another song's note is about ("R Kelly"), with those notes. */
export function getSongSimilarAnnotations(songId: number, signal?: AbortSignal): Promise<{ song_id: number; lines: BorrowedLine[] }> {
  return authedRequest<{ song_id: number; lines: BorrowedLine[] }>(`${songAnnotationsUrl(songId)}similar/`, { signal }, getToken())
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
