// Snippets and footage: the videos under Snippets/ and Footage/ in Files,
// indexed by the backend and matched to catalogue songs by folder title.
// Reading is public; editors fix a snippet's song or kind. Songs use the
// internal id. Backend: juicewrld/snippet_views.py, docs/47-snippets.md.
import type { Track } from '../types'
import { apiRequest, authedRequest } from './apiClient'
import { routeUrl } from './apiServers'
import { apiFileTrackId, buildStreamUrl } from './juicewrldApi'
import type { LightboxItem } from '../components/MediaLightbox'
import { getToken } from './userApi'
import { dayText } from './dateText'

const SNIPPETS_BASE = routeUrl('/snippets')

export type SnippetKind = 'snippet' | 'instagram_live' | 'studio' | 'concert' | 'interview' | 'freestyle' | 'music_video' | 'other'
export type SnippetSource = 'snippets' | 'footage' | 'all'
export type SnippetSort = 'new' | 'old' | 'views' | 'title'
export type SnippetConfidence = 'exact' | 'alt-title' | 'fuzzy' | 'editor' | ''

export const SNIPPET_KINDS: SnippetKind[] = ['snippet', 'instagram_live', 'studio', 'concert', 'interview', 'freestyle', 'music_video', 'other']
export const SNIPPET_SORTS: SnippetSort[] = ['new', 'views', 'old', 'title']

export const SNIPPET_KIND_LABELS: Record<SnippetKind, string> = {
  snippet: 'Snippet',
  instagram_live: 'Instagram live',
  studio: 'Studio',
  concert: 'Concert',
  interview: 'Interview',
  freestyle: 'Freestyle',
  music_video: 'Official video',
  other: 'Other',
}

export const SNIPPET_SORT_LABELS: Record<SnippetSort, string> = {
  new: 'Newest',
  views: 'Most viewed',
  old: 'Oldest',
  title: 'A-Z',
}

export interface SnippetSong {
  id: number
  public_id: number | null
  name: string
  category: string
  image_url: string | null
  era: string | null
}

export interface Snippet {
  id: number
  path: string
  /** '' for the primary channel. */
  channel: string
  source: 'snippets' | 'footage'
  /** Snippets: the era folder ("8. WRLD ON DRUGS"). Footage: the folder under
   *  Footage/ ("Freestyles"), '' for loose files. */
  era_folder: string
  /** Snippets: the song folder's name. Footage: a title read from the file name. */
  folder_title: string
  /** The file name without its extension. */
  title: string
  duration_s: number | null
  size: number
  kind: SnippetKind
  match_confidence: SnippetConfidence
  edited: boolean
  /** The file's modification time. */
  created_at: string | null
  view_count: number
  song: SnippetSong | null
}

export interface SnippetPage {
  count: number
  next: string | null
  previous: string | null
  results: Snippet[]
}

export interface SnippetFolders {
  folders: { folder: string; count: number }[]
  kinds: { kind: SnippetKind; count: number }[]
  total: number
  unmatched: number
}

export interface SnippetQuery {
  source?: SnippetSource
  song?: number
  era?: string
  kind?: SnippetKind | SnippetKind[]
  q?: string
  sort?: SnippetSort
  /** false: only unlinked rows; true: only linked ones. */
  matched?: boolean
  page?: number
  pageSize?: number
  signal?: AbortSignal
}

function listUrl(q: SnippetQuery): string {
  const p = new URLSearchParams()
  if (q.source && q.source !== 'snippets') p.set('source', q.source)
  if (q.song != null) p.set('song', String(q.song))
  if (q.era) p.set('era', q.era)
  const kinds = Array.isArray(q.kind) ? q.kind : q.kind ? [q.kind] : []
  if (kinds.length) p.set('kind', kinds.join(','))
  if (q.q?.trim()) p.set('q', q.q.trim())
  if (q.sort && q.sort !== 'new') p.set('sort', q.sort)
  if (q.matched != null) p.set('matched', q.matched ? '1' : '0')
  if (q.page && q.page > 1) p.set('page', String(q.page))
  if (q.pageSize) p.set('page_size', String(q.pageSize))
  const qs = p.toString()
  return `${SNIPPETS_BASE}/${qs ? `?${qs}` : ''}`
}

/** One page of snippets (48 by default, newest first). */
export function getSnippets(q: SnippetQuery = {}): Promise<SnippetPage> {
  const url = listUrl(q)
  return apiRequest<SnippetPage>(url, { signal: q.signal, cacheKey: url })
}

// A song's snippets are read from Song info, the song page and the terminal,
// often for the same song within a minute, so they're kept briefly.
const SONG_TTL_MS = 5 * 60 * 1000
const songSnippets = new Map<number, { at: number; value: Promise<Snippet[]> }>()

/** Every snippet linked to a song, newest first (walks the pages by number). */
export function getSongSnippets(songId: number): Promise<Snippet[]> {
  const held = songSnippets.get(songId)
  if (held && Date.now() - held.at < SONG_TTL_MS) return held.value
  const value = (async () => {
    const out: Snippet[] = []
    for (let page = 1; page <= 20; page++) {
      const data = await getSnippets({ song: songId, page, pageSize: 200 })
      out.push(...data.results)
      if (!data.next || out.length >= data.count) break
    }
    return out
  })()
  value.catch(() => songSnippets.delete(songId))
  songSnippets.set(songId, { at: Date.now(), value })
  return value
}

export function forgetSongSnippets(songId?: number): void {
  if (songId == null) songSnippets.clear()
  else songSnippets.delete(songId)
}

/** Folder and kind counts for the filter chips. */
export function getSnippetFolders(source: SnippetSource = 'snippets', signal?: AbortSignal): Promise<SnippetFolders> {
  const url = `${SNIPPETS_BASE}/folders/${source !== 'snippets' ? `?source=${source}` : ''}`
  return apiRequest<SnippetFolders>(url, { signal, cacheKey: url })
}

export function getSnippet(id: number, signal?: AbortSignal): Promise<Snippet> {
  return apiRequest<Snippet>(`${SNIPPETS_BASE}/${id}/`, { signal })
}

/** Counts a view (once per address per hour on the server). Never throws. */
export function countSnippetView(id: number): Promise<{ counted: boolean; view_count: number } | null> {
  return apiRequest<{ counted: boolean; view_count: number }>(`${SNIPPETS_BASE}/${id}/view/`, { method: 'POST' })
    .catch(() => null)
}

export type SnippetFix = { song?: number | null; kind?: SnippetKind }

/** Trusted accounts: link a snippet to another song (null unlinks it) and/or change its kind. */
export async function updateSnippet(id: number, change: SnippetFix): Promise<Snippet> {
  const updated = await authedRequest<Snippet>(`${SNIPPETS_BASE}/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(change),
  }, getToken())
  forgetSongSnippets()
  return updated
}

// ─── Suggestions (open editing) ──────────────────────────────────────────────
// Anyone signed in suggests a fix; a trusted account approves it. A trusted
// account's own suggestion comes back already `approved`.

export type SnippetSuggestionStatus = 'pending' | 'approved' | 'rejected'
type SuggestedFix = { song?: number | null; song_name?: string | null; kind?: SnippetKind }

export interface SnippetSuggestion {
  id: number
  snippet: Snippet
  username: string | null
  user_id: number
  proposed_data: SuggestedFix
  original_snapshot: SuggestedFix
  notes: string
  status: SnippetSuggestionStatus
  reviewer_username: string | null
  review_notes: string
  created_at: string | null
  reviewed_at: string | null
}

export interface SnippetSuggestionPage {
  count: number
  limit: number
  offset: number
  results: SnippetSuggestion[]
}

/** Sends a fix for review. A second one for the same snippet replaces your pending one. */
export async function suggestSnippetFix(id: number, change: SnippetFix, notes = ''): Promise<SnippetSuggestion> {
  const sent = await authedRequest<SnippetSuggestion>(`${SNIPPETS_BASE}/${id}/suggest/`, {
    method: 'POST',
    body: JSON.stringify({ ...change, notes }),
  }, getToken())
  if (sent.status === 'approved') forgetSongSnippets()
  return sent
}

/** Your own suggestions, or with `queue` (trusted accounts) everyone's. */
export function getSnippetSuggestions(opts: {
  queue?: boolean; status?: SnippetSuggestionStatus | ''; snippet?: number; limit?: number; offset?: number
} = {}, signal?: AbortSignal): Promise<SnippetSuggestionPage> {
  const q = new URLSearchParams()
  if (opts.queue) q.set('queue', '1')
  if (opts.status !== undefined) q.set('status', opts.status)
  if (opts.snippet) q.set('snippet', String(opts.snippet))
  if (opts.limit) q.set('limit', String(opts.limit))
  if (opts.offset) q.set('offset', String(opts.offset))
  const qs = q.toString()
  return authedRequest<SnippetSuggestionPage>(`${SNIPPETS_BASE}/suggestions/${qs ? `?${qs}` : ''}`, { signal }, getToken())
}

/** Takes back your own pending suggestion. */
export async function withdrawSnippetSuggestion(id: number): Promise<void> {
  await authedRequest<unknown>(`${SNIPPETS_BASE}/suggestions/${id}/`, { method: 'DELETE' }, getToken())
}

/** Trusted accounts: approve (applies the fix) or reject a suggestion. */
export async function reviewSnippetSuggestion(id: number, action: 'approve' | 'reject', reviewNotes = ''): Promise<SnippetSuggestion> {
  const done = await authedRequest<SnippetSuggestion>(`${SNIPPETS_BASE}/suggestions/${id}/review/`, {
    method: 'POST',
    body: JSON.stringify({ action, review_notes: reviewNotes }),
  }, getToken())
  if (action === 'approve') forgetSongSnippets()
  return done
}

// ─── Media URLs (no requests) ────────────────────────────────────────────────

const channelOf = (s: Snippet): string | undefined => s.channel || undefined

export function snippetStreamUrl(s: Snippet): string {
  return buildStreamUrl(s.path, channelOf(s))
}

/** A poster frame the server cuts from the video. /files/image-thumbnail/
 *  doesn't take videos. */
export function snippetPosterUrl(s: Pick<Snippet, 'path' | 'channel'>): string {
  const c = s.channel ? `&channel=${encodeURIComponent(s.channel)}` : ''
  return `${routeUrl('/files/thumbnail/')}?path=${encodeURIComponent(s.path)}${c}`
}

/** The video's sound alone, as an MP3 the server cuts from it. */
export function snippetAudioUrl(s: Snippet): string {
  const c = s.channel ? `&channel=${encodeURIComponent(s.channel)}` : ''
  return `${routeUrl('/files/download-compressed/')}?path=${encodeURIComponent(s.path)}&bitrate=128k${c}`
}

export function snippetLightboxItem(s: Snippet): LightboxItem {
  return { url: snippetStreamUrl(s), type: 'video', name: snippetLabel(s) }
}

/** A snippet's sound as a queueable track, the way comp files play. */
export function snippetToTrack(s: Snippet): Track {
  return {
    id: apiFileTrackId(s.path, channelOf(s)),
    path: s.path,
    streamUrl: snippetAudioUrl(s),
    imageUrl: snippetPosterUrl(s),
    title: s.song ? `${s.song.name} (${SNIPPET_KIND_LABELS[s.kind].toLowerCase()})` : snippetLabel(s),
    artist: 'Juice WRLD',
    album: s.source === 'snippets' ? 'Snippets' : 'Footage',
    albumArtist: 'Juice WRLD',
    year: s.created_at ? new Date(s.created_at).getFullYear() : null,
    trackNumber: null,
    duration: s.duration_s ?? 0,
    genre: '',
    hasAlbumArt: true,
  }
}

// ─── Labels ──────────────────────────────────────────────────────────────────

/** "8. WRLD ON DRUGS" -> "WRLD ON DRUGS". */
export function snippetFolderLabel(folder: string): string {
  return folder.replace(/^\s*\d+\.\s*/, '') || 'Loose files'
}

/** What a card calls the clip: the file name, or the footage title. */
export function snippetLabel(s: Snippet): string {
  return s.source === 'footage' ? (s.folder_title || s.title) : s.title
}

/** The clip's file name when it says something its song's name doesn't: not the
 *  same words again, and not what a phone or a download called the file. */
export function clipName(s: Pick<Snippet, 'title' | 'song' | 'source' | 'folder_title'>): string {
  const label = (s.source === 'footage' ? (s.folder_title || s.title) : s.title).replace(/_+/g, ' ').trim()
  const words = (x: string): string => x.toLowerCase().normalize('NFKD').replace(/\([^)]*\)/g, '').replace(/[^a-z]+/g, '')
  const own = words(label)
  if (own.length < 3 || (s.song && words(s.song.name).startsWith(own))) return ''
  if (/^(?:copy )?[0-9a-f]{8}(?:-[0-9a-f]{4}){3}/i.test(label)) return ''
  if (/^(?:screen ?recording|img|vid|mov|video|clip|snapinsta|ssstik|download|rpreplay|lv)[\s\d().-]*/i.test(label) && !/[a-z]{4,}/i.test(label.replace(/screen ?recording|video|snapinsta(?:\.app)?|ssstik(?:\.io)?|download|rpreplay|final/gi, ''))) return ''
  return label
}

/** 14.8 -> "0:15". */
export function formatSnippetDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return ''
  const t = Math.max(0, Math.round(seconds))
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  const s = String(t % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

export function formatSnippetDate(iso: string | null): string {
  return iso ? dayText(iso) : ''
}
