import { Track } from '../types'
import { apiRequest, isRateLimited, untilAborted } from './apiClient'
import { cacheGet } from './apiCache'
import { songLookups } from './requestLimiter'
import { peekSongPref } from './songPrefs'
import { peekRotatedCover } from './coverRotation'
import { peekEraCover } from './eraCovers'
import { orKept } from './keptLists'
import { createTtlCache } from './ttlCache'
import { peekSessionEditOverride } from './sessionEditOverrides'
import { isCoverGone } from './goneCoverKeys'
import { peekActiveChannel } from './activeChannelState'
import { peekSessionEditLink, sessionEditPlaceholder, isSessionEditPlaceholder } from './sessionEditLinksMirror'
import { JWAPI_BASE, baseFor, routeUrl } from './apiServers'
import { IS_IOS } from './platform'

export { JWAPI_BASE, baseFor, routeUrl }

/** The one host everything the API serves lives on - its endpoints under
 *  JWAPI_BASE, and the site's own static cover images under /assets/, which
 *  a song's `image_url` points at (see buildImageUrl). */
export const JWAPI_HOST = new URL(JWAPI_BASE).hostname

// The server no longer builds ZIPs (its zip routes were removed); every ZIP is
// built on the device (lib/clientZip.ts). This only hides the song menu's
// "Download session (ZIP)" item, which downloads archives already in Files.
export const ZIP_OPERATIONS_ENABLED = false

// ─── API Types ────────────────────────────────────────────────────────────────

export interface JWApiEra {
  id: number
  name: string
  description?: string
  time_frame?: string
}

export interface JWApiSong {
  id: number
  public_id?: number | null
  name: string
  /** Song detail only: facts the page still lacks (docs/33-song-page-extras.md). */
  missing?: string[]
  /** Videos under Snippets/ linked to the song (song list and detail reads
   *  only; absent elsewhere and from older servers). docs/47-snippets.md. */
  snippet_count?: number
  original_key?: string | null
  track_titles: string[]
  path: string
  length: string                     // "3:59"
  credited_artists: string
  producers: string
  engineers?: string | null
  recording_locations?: string | null
  record_dates?: string | null
  bitrate?: string | null
  /** Text on the server ("150", "142.5"); older payloads and forms used numbers. */
  bpm?: string | number | null
  key?: string | null
  /** Where bpm/key came from; see lib/bpmKey.ts (docs/40-bpm-and-key.md). */
  bpm_source?: BpmKeySource | null
  key_source?: BpmKeySource | null
  bpm_confidence?: number | null
  key_confidence?: number | null
  additional_information?: string | null
  file_names?: string | null
  instrumentals?: string | null
  instrumental_names?: string | null
  preview_date?: string | null
  release_date?: string | null
  dates?: string | null
  session_titles?: string | null
  session_tracking?: string | null
  notes?: string | null
  snippets?: unknown[]
  era: JWApiEra | null
  image_url: string | null           // relative, e.g. "/assets/youtube.webp"
  category: 'released' | 'unreleased' | 'unsurfaced' | 'recording_session'
  lyrics: string | null
  synced_lyrics: string | null
  /** On list rows, which leave the lyrics out (older servers omit them). */
  has_lyrics?: boolean
  has_synced_lyrics?: boolean
  leak_type: string | null
  date_leaked: string | null
  album?: string | null
  /** Star ratings (docs/31-ratings-and-reviews.md); null average when nobody rated it.
   *  Older servers leave both out. Read live values through lib/songRatings. */
  rating_avg?: number | null
  rating_count?: number
}

export interface JWApiPaginatedResponse {
  count: number
  next: string | null
  previous: string | null
  results: JWApiSong[]
}

export interface JWApiStats {
  total_songs: number
  category_stats: {
    released: number
    unreleased: number
    unsurfaced: number
    recording_session: number
  }
  era_stats: Record<string, number>
}

// ─── Site-wide play stats (GET /plays/stats/) ──────────────────────────────────
// Distinct from JWApiStats (GET /stats/) above: that one counts catalog rows,
// this one counts plays across every listener. top_albums is documented but
// comes back empty in practice - typed loosely since its shape is unverified.

export interface JWApiPlaysCategoryCount {
  category: JWApiSong['category']
  count: number
}

export interface JWApiTopSong {
  id: number
  public_id: number
  name: string
  era_name: string | null
  category: JWApiSong['category']
  play_count: number
}

export interface JWApiTopEra {
  id: number
  name: string
  play_count: number
}

export interface JWApiRecentPlay {
  id: number
  // Null for a radio play of a file with no catalog song.
  song_id: number | null
  public_id: number | null
  title: string
  era_name: string | null
  category: JWApiSong['category']
  album_name: string | null
  source: string
  played_at: string
}

export interface JWApiPlaysStats {
  total_plays: number
  total_songs_with_plays: number
  total_albums_with_plays: number
  total_eras_with_plays: number
  category_breakdown: JWApiPlaysCategoryCount[]
  top_songs: JWApiTopSong[]
  top_albums: unknown[]
  top_eras: JWApiTopEra[]
  recent_plays: JWApiRecentPlay[]
}

export interface JWApiRadioResponse {
  title: string
  path: string
  song: JWApiSong
  size: number
  hash: string
}

export interface JWApiFileEntry {
  name: string
  path: string
  type: 'file' | 'directory'
  size?: number | null
  modified?: string | null
  duration?: string | null
  /** Who sent in an approved community cover; other files don't have it. */
  submitted_by?: string
}

// /files/browse/ may return { items: [...] } or a flat array
export type JWApiBrowseResponse = JWApiFileEntry[] | { items: JWApiFileEntry[]; current_path?: string }

/** Normalizes a /files/browse/ response to a flat entry array - shared by
 *  every view that hits that endpoint (ApiFilesView, CoverPickerModal). */
export function parseBrowseEntries(data: JWApiBrowseResponse): JWApiFileEntry[] {
  if (Array.isArray(data)) return data
  if (data && typeof data === 'object' && 'items' in data && Array.isArray(data.items)) return data.items
  return []
}

/** Recursively walks a folder via repeated /files/browse/ calls and returns
 *  every file (not directory) entry underneath it, subfolders included. Used
 *  to expand a folder into an individual-file download list now that backend
 *  ZIP jobs are disabled (see ZIP_OPERATIONS_ENABLED) - the API has no
 *  recursive-listing endpoint of its own. */
export async function listFilesRecursive(path: string, channel?: string): Promise<JWApiFileEntry[]> {
  const params: Record<string, string> = {}
  if (path) params.path = path
  if (channel) params.channel = channel
  const data = await apiFetch<JWApiBrowseResponse>('/files/browse/', params)
  const entries = parseBrowseEntries(data)
  const files: JWApiFileEntry[] = []
  for (const entry of entries) {
    if (entry.type === 'file') files.push(entry)
    else files.push(...await listFilesRecursive(entry.path, channel))
  }
  return files
}

/** Everything under a folder (files and subfolders, any depth) in ONE request
 *  via /files/list-all/?path= - the server walks its cached index instead of
 *  the client listing folder by folder. Paths are relative to the channel root.
 *  Resolves null while the server is still building its index, so callers can
 *  fall back to per-folder listings. */
export async function listSubtree(path: string, channel?: string): Promise<JWApiFileEntry[] | null> {
  const data = await apiFetch<{ items?: JWApiFileEntry[]; building?: boolean }>('/files/list-all/', { path: path || undefined, channel })
  if (data.building && !data.items?.length) return null
  return data.items ?? []
}

/** Strips trailing qualifiers ("(feat. X)", "[Prod. Y]") from a song title so
 *  a /files/browse/ search hits the file tree's naming - folders/images are
 *  rarely filed under the full bracketed title. Same idea as
 *  findSessionZips' strip() below, shared with CoverPickerModal and
 *  SongPrefsSection's inline cover search. */
export function cleanTitleForSearch(title: string): string {
  return title.replace(/\s*[[(].*$/, '').trim()
}

/** A title as-is, then without "<3"/"</3" hearts - file names can't hold "<"
 *  or "/", so "My Fault </3" is filed as plain "My Fault". */
export function titleVariants(title: string): string[] {
  const noHearts = title.replace(/\s*<\/?3+/g, ' ').replace(/\s+/g, ' ').trim()
  return noHearts && noHearts !== title ? [title, noHearts] : [title]
}

/** The file searches that look for a song's cover: its title first, then its
 *  other names (versions, alt titles), cleaned and without hearts. A name
 *  that only repeats words of a longer one is left out - "Classic Trap"'s alt
 *  names "Classic" and "Trap" would otherwise pull in every unrelated
 *  "Trap House.png". Empty when there's no title to search. */
export function coverSearchQueries(title: string, otherNames: string[] = []): string[] {
  // Hearts dropped up front: file names can't hold them, and "X </3" would
  // otherwise count as the longer name and push plain "X" out.
  const all = [title, ...otherNames].map((t) => { const v = titleVariants(t); return cleanTitleForSearch(v[v.length - 1]) })
  const primary = all[0]
  const seen = new Set<string>()
  const unique = all.filter((q) => {
    const key = normalizeForSearch(q)
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
  const keys = unique.map((q) => ` ${normalizeForSearch(q)} `)
  return unique.filter((q, i) => q === primary || !keys.some((k, j) => j !== i && k.length > keys[i].length && k.includes(keys[i])))
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Filters /files/browse/ search results down to entries whose path contains
 *  the query as a whole word - the API's `search` param is a plain substring
 *  match, so a short title like "Rental" also turns up unrelated files like
 *  "Parental Advisory.png" (which literally contains "rental"). Shared by
 *  CoverPickerModal and SongPrefsSection's inline cover search. */
export function filterSearchResults(entries: JWApiFileEntry[], term: string): JWApiFileEntry[] {
  const t = normalizeForSearch(term)
  if (!t) return entries
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(t)}(?![\\p{L}\\p{N}])`, 'u')
  return entries.filter((e) => re.test(normalizeForSearch(e.path)))
}

/** Lowercases and drops punctuation (apostrophes vanish, everything else
 *  becomes a space) so "Wouldn't" / "Wouldnt" / "Would-nt" compare alike. */
export function normalizeForSearch(s: string): string {
  return s.toLowerCase().replace(/['’‘`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

/** Query variants to send to the server's plain-substring `search` param so a
 *  title with punctuation still finds files named without it (and vice
 *  versa): the raw term, apostrophes stripped, and punctuation as spaces. */
export function searchVariants(term: string): string[] {
  const t = term.trim()
  if (!t) return []
  const noApos = t.replace(/['’‘`]/g, '')
  const spaced = noApos.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  return [t, noApos, spaced].filter((v, i, a) => v && a.indexOf(v) === i)
}

/** Recursive /files/browse/ search that ignores punctuation: queries every
 *  variant of the term and merges the results by path. The variants go one
 *  after another: the server runs only two searches at once per process and
 *  turns the rest away with a 503, so sending them together refused our own. */
export async function searchFiles(term: string, extra: Record<string, string> = {}): Promise<JWApiFileEntry[]> {
  const lists: JWApiFileEntry[][] = []
  const variants = searchVariants(term)
  for (let i = 0; i < variants.length; i++) {
    try {
      lists.push(parseBrowseEntries(await apiFetch<JWApiBrowseResponse>('/files/browse/', { ...extra, search: variants[i] })))
    } catch (err) {
      // Nothing found because the rest was refused isn't "no such file".
      if (i === 0 || (isRateLimited(err) && !lists.some((l) => l.length))) throw err
    }
  }
  const seen = new Set<string>()
  return lists.flat().filter((e) => !seen.has(e.path) && !!seen.add(e.path))
}

// ─── Fetch util ───────────────────────────────────────────────────────────────

// Builds the same URL/cache key apiFetch uses, so apiPeek below can read the
// exact entry apiFetch wrote for a given path+params.
export function apiUrl(path: string, params: Record<string, string | number | null | undefined> = {}): string {
  const url = new URL(routeUrl(path))
  for (const [k, v] of Object.entries(params)) {
    if (v != null) url.searchParams.set(k, String(v))
  }
  return url.toString()
}

export async function apiFetch<T>(
  path: string,
  params: Record<string, string | number | null | undefined> = {},
  signal?: AbortSignal,
): Promise<T> {
  const cacheKey = apiUrl(path, params)
  return apiRequest<T>(cacheKey, {
    signal,
    // 'no-cache', not 'no-store': both guarantee the response is revalidated
    // with the server on every call (never a silently stale read), but
    // no-cache lets an unchanged response come back as a 304 against the HTTP
    // cache instead of re-downloading the body. Matters most for the song
    // pages, which are hundreds of KB each. If the API sends no validators
    // this degrades to exactly the old behaviour.
    cache: 'no-cache',
    cacheKey,
  })
}

// `?omit=` drops fields from every row of /songs/ (comma- or semicolon-
// separated). Only honoured with ?all=true - paged and search responses
// ignore it. The two lyrics fields are ~70% of the bulk catalogue (12.9 MB ->
// 3.5 MB without them) and nothing that fetches in bulk renders them - lyrics
// are read one song at a time from /songs/{id}/. groupbuy_info isn't read
// anywhere. Rows fetched with this have the fields *absent* (undefined), not
// null, which is how SongInfoModal tells a slimmed row from a song that
// really has no lyrics - so every bulk omit list must include `lyrics`.
export const OMIT_BULK = 'lyrics,synced_lyrics,groupbuy_info'

// No cacheKey: far too big for apiCache, which would only turn it into text to
// find that out. lib/keptLists keeps it instead.
const bulkSongs = (omit: string): Promise<JWApiSong[]> =>
  apiRequest<JWApiSong[]>(apiUrl('/songs/', { all: 'true', omit }), { cache: 'no-cache' })

export const loadAllSongs = createTtlCache<JWApiSong[]>(5 * 60_000, (held) => orKept('songs', () => bulkSongs(OMIT_BULK), held))

// The Tracker's song list: the whole (server-searched) catalogue in one
// request rather than paging - trimmed with ?omit= it's ~1.2 MB, against
// ~330 KB per 50-song page that ignores ?omit and still carries lyrics.
// Category/era filtering happens client-side over it. The offline cache entry
// is keyed without `omit`, so layout changes (which change `omit`) overwrite
// one ~1.2M-char entry per search instead of piling up variants, and
// peekTrackerCatalog can seed the list on open whatever the layout.
const trackerCatalogKey = (search: string): string =>
  apiUrl('/songs/', { searchall: search || undefined, all: 'true' })

export function peekTrackerCatalog(search: string): JWApiSong[] | undefined {
  return cacheGet<JWApiSong[]>(trackerCatalogKey(search))
}

// Always takes a signal: apiRequest dedupes in-flight GETs by cacheKey, which
// would hand one `omit` variant's rows to a caller asking for another.
export function fetchTrackerCatalog(search: string, omit: string, signal: AbortSignal): Promise<JWApiSong[]> {
  return apiRequest<JWApiSong[]>(apiUrl('/songs/', { searchall: search || undefined, all: 'true', omit }), {
    signal,
    cache: 'no-cache',
    cacheKey: trackerCatalogKey(search),
  })
}

// Lyric search reads plain `lyrics` across the whole catalogue, so it gets its
// own bulk copy that keeps them - only synced_lyrics (never searched) dropped.
const loadAllSongsWithLyrics = createTtlCache<JWApiSong[]>(5 * 60_000, (held) => orKept('songs-lyrics', () => bulkSongs('synced_lyrics'), held))

// The whole catalogue *with* plain lyrics, cancellable. Always goes through the
// shared copy: the Discography search box searches lyrics on every settled
// query, so a ~10 MB refetch per query is not an option. The signal stops the
// wait; the fetch itself runs on and stays cached for the next caller.
export function loadAllSongsWithLyricsAbortable(signal?: AbortSignal): Promise<JWApiSong[]> {
  return untilAborted(loadAllSongsWithLyrics(), signal)
}

// Shared TTL + in-flight cache for single-song lookups by id. Player's lyrics
// fetch and RadioFmPlayer's now-playing match both resolve the full song
// object for whatever's currently playing, and often for the same song at
// once (e.g. the FM-matched track happens to be the one already queued).
// apiFetch's own dedup only collapses requests that overlap in time - once
// the first settles, a second caller a moment later still hits the network.
// Routing both through this cache instead lets that second caller reuse the
// still-fresh result.
const SONG_BY_ID_TTL_MS = 60_000
const songByIdCache = new Map<number, { promise: Promise<JWApiSong>; ts: number }>()

export function getSongById(id: number, signal?: AbortSignal): Promise<JWApiSong> {
  // A cancelled caller stops waiting; the request itself runs on, since
  // another caller may be waiting on the same one.
  return untilAborted(sharedSongById(id), signal)
}

/** Drops the held copy after an edit, so the next lookup asks the server. */
export function forgetSongById(id: number): void { songByIdCache.delete(id) }

function sharedSongById(id: number): Promise<JWApiSong> {
  const now = Date.now()
  const cached = songByIdCache.get(id)
  if (cached && now - cached.ts < SONG_BY_ID_TTL_MS) return cached.promise
  // Expired entries hold whole songs (lyrics too); drop them now and then
  // rather than keeping every song played this session.
  if (songByIdCache.size >= 200) {
    for (const [k, v] of songByIdCache) if (now - v.ts >= SONG_BY_ID_TTL_MS) songByIdCache.delete(k)
  }
  const entry = { promise: apiFetch<JWApiSong>(`/songs/${id}/`), ts: now }
  songByIdCache.set(id, entry)
  entry.promise.catch(() => { if (songByIdCache.get(id) === entry) songByIdCache.delete(id) })
  return entry.promise
}

// Sync's reads (lib/catalogSync): full rows, lyrics included, for the songs it
// saves offline. Never written to the offline cache: hundreds of song pages
// would push everything else out of it (apiCache's MAX_ENTRIES), and a saved
// song carries its own copy of what's here. The bulk one is for a pass with
// many songs to get - one request instead of one per song.
export function fetchCatalogWithLyrics(signal?: AbortSignal): Promise<JWApiSong[]> {
  return apiRequest<JWApiSong[]>(apiUrl('/songs/', { all: 'true', omit: 'groupbuy_info' }), {
    signal,
    cache: 'no-cache',
  })
}

export function fetchSongUncached(id: number, signal?: AbortSignal): Promise<JWApiSong> {
  return apiRequest<JWApiSong>(apiUrl(`/songs/${id}/`), {
    signal,
    cache: 'no-cache',
  })
}

// ─── Batch fetch (GET /songs/?ids=...) ─────────────────────────────────────
// The docs page (and this comment, formerly) claimed `ids=` filters by
// internal `id` and replies with CSV. Neither is true any more: live probes
// against the API show `ids=` actually filters by `public_id`, replies with
// the normal JSON envelope, and caps `results` at a default page size - and
// most songs in this catalogue (anything unreleased) have no `public_id` at
// all, so the "batch" path silently resolved nothing for them. See
// project_jwa_api_docs_drift in memory: the docs page is hand-written and
// drifts from the live API.
//
// Until the API grows a real batch-by-id endpoint, this just fans out to the
// single-song endpoint (GET /songs/{id}/, confirmed still keyed by internal
// id) in parallel and drops ids that don't exist - same contract callers
// already relied on (no error, no null placeholder).
export async function getSongsByIds(ids: number[], signal?: AbortSignal): Promise<JWApiSong[]> {
  const unique = Array.from(new Set(ids))
  if (unique.length === 0) return []
  const results = await Promise.all(unique.map((id) => songLookups.run(() => getSongById(id, signal), signal).catch((err) => {
    // A missing id is dropped; a cancel is not a missing id.
    if (signal?.aborted) throw err
    return null
  })))
  return results.filter((s): s is JWApiSong => s !== null)
}

// Synchronous read of the offline cache for a path+params - returns the last
// successful apiFetch response for that exact key, or undefined. Lets views do
// stale-while-revalidate: render the cached copy instantly on mount, then let
// their normal apiFetch refresh it in the background.
export function apiPeek<T>(
  path: string,
  params: Record<string, string | number | null | undefined> = {}
): T | undefined {
  return cacheGet<T>(apiUrl(path, params))
}

// ─── URL helpers ──────────────────────────────────────────────────────────────

export function buildStreamUrl(path: string, channel?: string): string {
  const c = channel ? `&channel=${encodeURIComponent(channel)}` : ''
  return `${routeUrl('/files/download/')}?path=${encodeURIComponent(path)}${c}`
}

export type FileText =
  | { ok: false; status: number }
  | { ok: true; text: string; bytes: number; truncated: boolean; binary: boolean }

/** A comp file as text, for the Files tab's viewer and the terminal's editor:
 *  decoded up to `maxBytes` (`bytes` is the whole size), and `binary` when
 *  its start holds a NUL. */
export async function fetchFileText(path: string, channel: string | undefined, maxBytes: number): Promise<FileText> {
  const res = await fetch(buildStreamUrl(path, channel))
  if (!res.ok) return { ok: false, status: res.status }
  const buf = await res.arrayBuffer()
  const truncated = buf.byteLength > maxBytes
  const bytes = new Uint8Array(truncated ? buf.slice(0, maxBytes) : buf)
  const binary = bytes.subarray(0, 8000).includes(0)
  return { ok: true, text: binary ? '' : new TextDecoder('utf-8').decode(bytes), bytes: buf.byteLength, truncated, binary }
}

function triggerBlobDownload(url: string, filename: string, onBeforeNavigate?: () => void): void {
  onBeforeNavigate?.()
  if (IS_IOS) {
    window.location.href = url
  } else {
    const a = document.createElement('a'); a.href = url; a.download = filename; a.click()
    URL.revokeObjectURL(url)
  }
}

/** The tags a comp audio file carries, as POST /files/tags/ reports them.
 *  Every value is a string, '' when the tag is missing. */
export interface CompFileTags {
  title: string
  artist: string
  album: string
  album_artist: string
  genre: string
  year: string
  track: string
  composer: string
  comment: string
  has_cover: boolean
}

const FILE_TAGS_MAX_PATHS = 500

/** Current tags of comp audio files, keyed by path. Files whose tags can't be
 *  read (missing, not audio) are left out. Asks in groups of 500. */
export async function getCompFileTags(paths: string[], channel?: string): Promise<Map<string, CompFileTags>> {
  const out = new Map<string, CompFileTags>()
  for (let i = 0; i < paths.length; i += FILE_TAGS_MAX_PATHS) {
    const res = await apiRequest<{ tags: Record<string, CompFileTags> }>(routeUrl('/files/tags/'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paths: paths.slice(i, i + FILE_TAGS_MAX_PATHS), channel }),
    })
    for (const [path, tags] of Object.entries(res.tags ?? {})) out.set(path, tags)
  }
  return out
}

export interface JWApiChannel {
  slug: string
  name: string
  description?: string
  is_primary?: boolean
}

export async function fetchChannels(): Promise<JWApiChannel[]> {
  try {
    const data = await apiFetch<{ channels: JWApiChannel[] }>('/files/channels/')
    return data?.channels ?? []
  } catch {
    return []
  }
}

// The API serves cover art at full size - /files/cover-art/ hands back the art
// embedded in an audio file, and /files/download/ hands back a standalone
// image file whole. Most of these are a modest ~1MB 600x600 PNG, but some
// source files carry cover art at absurd resolutions (20MB+ isn't
// hypothetical) - either is overkill for a 36px list row, and it adds up fast
// when a virtualized list paints dozens at once. `small=1` asks for a
// degraded ~128px JPEG instead (a few KB, same image): plenty for anything
// drawn at thumbnail size, and a good first paint for anything bigger.
const SMALL_COVER_PARAM = 'small=1'

// Every "full" (non-thumbnail) cover-art request is still capped at this px
// size rather than asking for the raw embedded original - the API re-encodes
// down to a JPEG at this resolution, which keeps even a 20MB source well
// under a few hundred KB. Matches the documented max for the sibling
// /files/image-thumbnail/ endpoint (same underlying resize path).
const FULL_COVER_SIZE = 1024

// Endpoints that honour `small`. /files/download/ only degrades when the path is
// an image - for audio the API ignores the param - so it's matched by extension
// rather than blanket-applied, keeping stream URLs untouched.
const IMAGE_EXT = /\.(jpe?g|png|gif|webp|bmp|avif|heic|tiff?)(&|$)/i

function degradable(url: string): boolean {
  if (url.includes(SMALL_COVER_PARAM)) return false
  if (url.includes('/files/cover-art/')) return true
  return url.includes('/files/download/') && IMAGE_EXT.test(url)
}

export function buildCoverArtUrl(path: string, small = false, channel?: string): string {
  const url = new URL(routeUrl('/files/cover-art/'))
  url.searchParams.set('path', path)
  if (channel) url.searchParams.set('channel', channel)
  // size and small both degrade the same embedded original - size wins when
  // both are passed (per the API), so only ever send one of the two.
  if (small) url.searchParams.set('small', '1')
  else url.searchParams.set('size', String(FULL_COVER_SIZE))
  return url.toString()
}

/** Rewrites an already-built cover URL to the API's degraded variant.
 *
 *  Most cover URLs in the app arrive as opaque strings (a Track's imageUrl, a
 *  preference's resolved cover, a song's `image_url`) with no path to rebuild
 *  from, so degrading happens at the point of render rather than at the source.
 *  Anything the API can't degrade - a site asset, a data/blob URL, a local
 *  file's extracted art, an audio stream URL - passes through untouched. */
export function smallCoverUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined
  if (!degradable(url)) return url
  try {
    // buildCoverArtUrl's "full" variant already carries `size=1024` - size
    // wins over small on the API side, so that has to come out first or this
    // would silently stay at 1024px instead of actually degrading.
    const u = new URL(url)
    u.searchParams.delete('size')
    u.searchParams.set('small', '1')
    return u.toString()
  } catch {
    return `${url}&${SMALL_COVER_PARAM}`
  }
}

/** A cover at `px` - between smallCoverUrl's fixed 128px and fullCoverUrl's
 *  1024px, for art drawn as a card rather than a row thumbnail (128px
 *  stretched across a ~250px card is visibly soft). /files/cover-art/ takes
 *  `size` directly; /files/download/ ignores it and would serve the original
 *  whole (a 4000px PNG is ~14MB), so those go through /files/image-thumbnail/.
 *  GIFs and anything the API can't resize pass through untouched. */
export function sizedCoverUrl(url: string | null | undefined, px: number): string | undefined {
  if (!url) return undefined
  if (!degradable(url) || /\.gif(&|$)/i.test(url)) return url
  try {
    if (url.includes('/files/cover-art/')) {
      const u = new URL(url)
      u.searchParams.delete('small')
      u.searchParams.set('size', String(px))
      return u.toString()
    }
    const u = new URL(routeUrl('/files/image-thumbnail/'))
    new URL(url).searchParams.forEach((v, k) => u.searchParams.set(k, v))
    u.searchParams.set('size', String(px))
    return u.toString()
  } catch {
    return url
  }
}

/** Caps a full-size cover at FULL_COVER_SIZE.
 *
 *  /files/cover-art/ already carries `size` from buildCoverArtUrl, but
 *  /files/download/ ignores `size` and serves an image file whole - a custom
 *  cover under "Cover Arts/" can be a 30MB+ PNG. /files/image-thumbnail/ takes
 *  the same path + channel and re-encodes to a JPEG at up to 1024px. GIFs stay
 *  on /files/download/ so they keep their animation. */
export function fullCoverUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined
  if (!url.includes('/files/download/') || url.includes(SMALL_COVER_PARAM)) return url
  if (!IMAGE_EXT.test(url) || /\.gif(&|$)/i.test(url)) return url
  try {
    // Rebuilt on the image-thumbnail route rather than edited in place, so a
    // route rule for either endpoint picks the right host.
    const u = new URL(routeUrl('/files/image-thumbnail/'))
    new URL(url).searchParams.forEach((v, k) => u.searchParams.set(k, v))
    u.searchParams.set('size', String(FULL_COVER_SIZE))
    return u.toString()
  } catch {
    return url
  }
}

/** `crossOrigin` for an <img> showing a cover. The palette and contrast
 *  samplers have to load covers with it (or the canvas can't be read), and the
 *  browser holds the two kinds of load apart, so a cover drawn without it was
 *  fetched a second time for sampling. Only for URLs known to send CORS
 *  headers: the API's file routes and covers saved on disk. The site's own
 *  /assets/ images don't, and would fail to load. */
export function coverCrossOrigin(url: string | null | undefined): 'anonymous' | undefined {
  return url && (url.startsWith('local-media:') || /\/files\/(?:cover-art|download|image-thumbnail)\//.test(url)) ? 'anonymous' : undefined
}

/** True when `url` has a cheaper degraded variant worth loading first - the
 *  signal ProgressiveCover uses to decide whether a two-step load buys anything. */
export function hasSmallCoverVariant(url: string | null | undefined): boolean {
  return !!url && degradable(url)
}

// ─── API file → track (for liking raw file-browser entries) ───────────────────
//
// Files browsed in ApiFilesView don't correspond to a numeric song id, so they
// can't go through the favorites API - they're liked purely locally, the same
// way locally-scanned library tracks are. The path is encoded directly into the
// track id so a liked entry can be reconstructed (e.g. in LikedSongsView)
// without re-fetching the folder it came from.
const API_FILE_ID_PREFIX = 'jw-file-'

// Each non-primary channel has its own file tree and those trees reuse the same
// paths ("Session Edits/..." exists in several), so the id has to carry the
// channel too - rebuilt from the path alone, a Legacy file streams against the
// primary tree and 404s. "//" can't occur in a browse path (no empty segments,
// never a leading slash), so it can't be forged by a real path. An id with no
// channel predates this and means the primary tree, which /files/ serves by
// default - leaving those untouched keeps likes made before this fix working.
const API_FILE_CHANNEL_SEP = '//'

/** The file a `jw-file-` track id points at: a path, plus the channel whose
 *  tree to resolve it against (absent for the primary one). */
export interface ApiFileRef {
  path: string
  channel?: string
}

export function apiFileTrackId(path: string, channel?: string): string {
  const prefix = channel ? `${channel}${API_FILE_CHANNEL_SEP}` : ''
  return `${API_FILE_ID_PREFIX}${prefix}${path}`
}

export function apiFileIdToRef(trackId: string): ApiFileRef | null {
  if (!trackId.startsWith(API_FILE_ID_PREFIX)) return null
  const rest = trackId.slice(API_FILE_ID_PREFIX.length)
  const sep = rest.indexOf(API_FILE_CHANNEL_SEP)
  if (sep <= 0) return { path: rest }
  const channel = rest.slice(0, sep)
  if (!/^[A-Za-z0-9_-]+$/.test(channel)) return { path: rest }
  return { path: rest.slice(sep + API_FILE_CHANNEL_SEP.length), channel }
}

/** Path-only view of a `jw-file-` id, for callers that don't care which channel
 *  tree it belongs to. */
export function apiFileIdToPath(trackId: string): string | null {
  return apiFileIdToRef(trackId)?.path ?? null
}

export function apiFileRefToTrack(ref: ApiFileRef): Track {
  return apiFilePathToTrack(ref.path, undefined, ref.channel)
}

export function apiFilePathToTrack(path: string, name?: string, channel?: string): Track {
  const fileName = name ?? path.split('/').pop() ?? path
  const title = fileName.replace(/\.[^.]+$/, '')
  const slashIdx = path.lastIndexOf('/')
  const parent = slashIdx > 0 ? path.slice(0, slashIdx) : ''
  const album = parent.split('/').pop() ?? ''
  return {
    id: apiFileTrackId(path, channel),
    path,
    streamUrl: buildStreamUrl(path, channel),
    imageUrl: buildCoverArtUrl(path, false, channel),
    title,
    artist: 'Juice WRLD',
    album,
    albumArtist: 'Juice WRLD',
    year: null,
    trackNumber: null,
    duration: 0,
    genre: '',
    hasAlbumArt: true,
  }
}

// ─── Recording session ZIP lookup ──────────────────────────────────────────────
//
// "recording_session" songs have no `path` - the actual Pro Tools/Logic
// project is a pre-built .zip sitting elsewhere in the file tree (under
// "Studio Sessions/..."), not a single streamable audio file. There's no
// field on the song object that points at it directly, so this falls back to
// /files/browse/'s recursive `search` param (matched against the song's
// name/original_key) and picks out the .zip results.
export async function findSessionZips(song: JWApiSong): Promise<JWApiFileEntry[]> {
  // A Tracker row from a trimmed bulk fetch (?omit=) may not carry original_key.
  if (song.original_key === undefined) song = await getSongById(song.id).catch(() => song)
  const term = song.original_key || song.name
  if (!term) return []
  const entries = await searchFiles(term)
  const zips = entries.filter(e => e.type === 'file' && e.name.toLowerCase().endsWith('.zip'))
  if (zips.length <= 1) return zips

  // Same search term can turn up session zips for unrelated songs that
  // happen to share a prefix (e.g. "Money Hunt" vs "Money Hunt (with Dripface
  // Hottie)") - only auto-pick when exactly one candidate's name (stripped of
  // extension and any trailing parenthetical/bracket qualifier) matches the
  // song title exactly; otherwise let the caller show all candidates.
  const strip = (name: string): string => name.replace(/\.[^.]+$/, '').replace(/\s*[[(].*$/, '').trim().toLowerCase()
  const target = term.trim().toLowerCase()
  const exact = zips.filter(z => strip(z.name) === target)
  return exact.length === 1 ? exact : zips
}

export function buildImageUrl(imageUrl: string | null | undefined): string | undefined {
  // Songs with no cover set sometimes come back from the API with
  // `image_url` as the literal string "null" rather than JSON null (see
  // project_jwa_api_docs_drift) - falls through the falsy check below and
  // gets built into a real-looking but bogus "/null" URL otherwise, which the
  // API resolves to a placeholder that visibly reads "null".
  if (!imageUrl || imageUrl === 'null') return undefined
  // local-media:// is a downloaded song's on-disk cover (Player swaps it into
  // currentTrackFull.albumArt) - treating it as a storage path below built a
  // bogus download URL, so every offline song's WRLD art came up empty.
  if (/^(https?:|data:|blob:|local-media:)/.test(imageUrl)) return imageUrl
  // Leading slash - a site-relative asset ("/assets/wod.jpg")
  if (imageUrl.startsWith('/')) return `https://${JWAPI_HOST}${imageUrl}`
  // Anything else is a raw file-storage path ("Compilation/4. Cover Art/…png"),
  // the shape the editor's file picker stores
  return buildStreamUrl(imageUrl)
}

/** The inverse of buildImageUrl for a file-picker selection: a download URL
 *  for a primary-channel file collapses to its raw storage path
 *  ("Compilation/4. Cover Art/…png"), the same shape a song's `path` uses.
 *  Other URLs on the API host are stored site-relative ("/juicewrld/…") -
 *  a non-primary channel can't be expressed by a bare path. URLs on any other
 *  host (a custom server override included) stay absolute, since
 *  buildImageUrl would otherwise resolve them against the wrong host. */
export function toSiteRelativeImageUrl(url: string): string {
  try {
    const u = new URL(url)
    if (u.protocol === 'https:' && u.hostname === JWAPI_HOST) {
      const path = u.searchParams.get('path')
      const channel = u.searchParams.get('channel')
      if (u.pathname.endsWith('/files/download/') && path && (!channel || channel === 'comp')) return path
      return u.pathname + u.search
    }
  } catch {}
  return url
}

/** Resolves a preference's `cover_url` - a user's chosen cover, pointing into
 *  the API's own storage - to a loadable URL.
 *
 *  Three forms are accepted, because a cover can plausibly be picked from
 *  either place the app already shows images from: an absolute/data URL passes
 *  through; a leading-slash path is a site-relative asset, the same shape a
 *  song's own `image_url` uses ("/assets/youtube.webp"); anything else is
 *  treated as a path into the file storage ApiFilesView browses and goes
 *  through the cover-art endpoint. Worth re-checking against the real column
 *  once /library/preferences/ ships - this is the one place that has to know. */
export function resolvePrefCoverUrl(coverUrl: string | null | undefined): string | undefined {
  if (!coverUrl || coverUrl === 'null' || isCoverGone(coverUrl)) return undefined
  if (/^(https?:|data:|blob:)/.test(coverUrl)) return coverUrl
  if (coverUrl.startsWith('/')) return buildImageUrl(coverUrl)
  // A bare path to an image file is the cover itself - the shape the file
  // pickers now store ("Compilation/4. Cover Art/…png"). /files/cover-art/
  // only extracts art embedded in audio and 404s on a plain image.
  if (IMAGE_PATH_RE.test(coverUrl)) return buildStreamUrl(coverUrl)
  return buildCoverArtUrl(coverUrl)
}

// Local rather than lib/fileTypes' getMediaType - that module imports the
// store, which already imports this one.
const IMAGE_PATH_RE = /\.(png|jpe?g|webp|gif|avif|bmp)$/i

// Discord's classic (local IPC) Rich Presence only reliably applies a
// `large_url` up to roughly this many characters - longer ones get silently
// ignored, leaving the static fallback logo. There's no way to shorten the
// query path itself, since /files/cover-art/ needs the song's exact path to
// resolve the file, so this gates whether we send the per-track cover at all
// rather than sending a truncated (and broken) one.
const DISCORD_RPC_URL_LIMIT = 256

/** Cover art URL for Discord RPC: prefers the curated `image_url`, and falls
 *  back to the file's own cover art by path - but only when that URL fits
 *  under Discord's length limit. Returns undefined (static logo) otherwise.
 *
 *  `path` must be a path into the API's file storage. Callers holding a
 *  locally-scanned track must pass null for it: a filesystem path would build
 *  a /files/cover-art/ URL the API can't resolve, and Discord shows an empty
 *  image slot (not the fallback logo) when the URL it was handed 404s. Use
 *  matchLocalSongCover below for those instead. */
export function discordCoverUrl(
  imageUrl: string | null | undefined,
  path: string | null | undefined
): string | undefined {
  const curated = buildImageUrl(imageUrl)
  if (curated) return curated
  if (!path) return undefined
  const url = buildCoverArtUrl(path)
  return url.length <= DISCORD_RPC_URL_LIMIT ? url : undefined
}

// ─── Local file → API song cover match ────────────────────────────────────────
//
// Discord resolves an activity's image server-side, through its own media
// proxy, so it can only ever display a publicly-reachable URL - a local file's
// embedded art (a base64 data URI on this machine) can't be handed to it at
// all. Since this library is Juice WRLD material, the way to give local files
// real cover art is to recognise which song the file *is* and borrow that
// song's hosted cover.

/** Reduces a title to a comparable core so a local file's tag/filename lines
 *  up with the API's song name: drops a file extension (titles that fell back
 *  to the filename) and a leading track number, then flattens
 *  punctuation/spacing to single spaces between lowercase alphanumerics. */
export function normalizeSongTitle(title: string): string {
  return stripFileTitleCruft(title)
    .replace(/[^a-z0-9]+/gi, ' ')
    .trim()
    .toLowerCase()
}

/** As above, but also drops bracketed qualifiers ("(feat. X)", "[Prod. Y]",
 *  "(v1)"). Local tags and the API disagree constantly about these, so a loose
 *  comparison catches far more real matches - at the cost of collapsing a
 *  song's versions together, which is why it's only the fallback. */
function normalizeSongTitleLoose(title: string): string {
  return normalizeSongTitle(stripFileTitleCruft(title).replace(/[[(][^)\]]*[)\]]/g, ' '))
}

/** Drops the two things a local title picks up from being a file - a trailing
 *  extension (when the title fell back to the filename) and a leading track
 *  number ("01. ", "03 - ") - without touching the title itself. Applied
 *  before the API search too, so those artifacts don't end up in the query. */
function stripFileTitleCruft(title: string): string {
  return title
    .replace(/\.[a-z0-9]{2,4}$/i, '')
    .replace(/^\s*\d{1,3}\s*[-._)]\s+/, '')
}

// Matches are memoized by normalized title, misses included - a local track
// that isn't in the API would otherwise re-search every time it plays, and the
// answer doesn't change within a session.
const localCoverMatches = new Map<string, LocalSongCover | null>()

export interface LocalSongCover {
  imageUrl: string
  era: string | null
  /** The matched song's name as the API spells it - used for the Discord RPC
   *  link button, so it searches the canonical title rather than whatever the
   *  local file happened to be called. */
  name: string
  /** The matched song's internal id, for its /track/<id> player link. */
  songId: number
}

/** Finds the API song a locally-scanned file corresponds to and returns its
 *  hosted cover (plus era, which Discord shows as the image tooltip), or null
 *  when there's no confident match.
 *
 *  Deliberately strict: a wrong cover on someone's status is worse than the
 *  fallback logo, so a candidate only counts when its name - or one of its
 *  `track_titles` aliases - normalizes to exactly the same string as the local
 *  title. The API's `search` is a loose substring match, so its top hit alone
 *  is not evidence of anything. An exact match is preferred over a loose one
 *  so a plain "Lucid Dreams" doesn't take the cover of the first alternate
 *  version the search happens to return. Artist is intentionally not compared:
 *  local tags are inconsistent ("Juice WRLD", "juicewrld", empty) while the
 *  whole library is one artist, so it would only cost matches. */
export async function matchLocalSongCover(title: string | null | undefined): Promise<LocalSongCover | null> {
  const wanted = normalizeSongTitle(title ?? '')
  if (!wanted) return null
  const cached = localCoverMatches.get(wanted)
  if (cached !== undefined) return cached

  const search = cleanTitleForSearch(stripFileTitleCruft(title ?? ''))
  if (!search) return null

  let result: LocalSongCover | null = null
  try {
    const data = await apiFetch<JWApiPaginatedResponse>('/songs/', { search, page_size: 10 })
    const results = data.results ?? []
    const namesOf = (s: JWApiSong): string[] => [s.name, ...(s.track_titles ?? [])]
    const wantedLoose = normalizeSongTitleLoose(title ?? '')
    const song =
      results.find((s) => namesOf(s).some((n) => normalizeSongTitle(n) === wanted)) ??
      results.find((s) => namesOf(s).some((n) => normalizeSongTitleLoose(n) === wantedLoose))
    if (song) {
      // Same order of preference as discordCoverUrl: the curated image, then
      // the song file's own embedded art via the API's cover-art endpoint.
      const curated = buildImageUrl(song.image_url)
      const byPath = song.path ? buildCoverArtUrl(song.path) : undefined
      const url = curated ?? (byPath && byPath.length <= DISCORD_RPC_URL_LIMIT ? byPath : undefined)
      if (url) result = { imageUrl: url, era: song.era?.name ?? null, name: song.name, songId: song.id }
    }
  } catch {
    // Offline or API down - no cover this time. Not cached, so a later play
    // of the same track can still resolve it.
    return null
  }

  localCoverMatches.set(wanted, result)
  return result
}

/** Resolves a free-text song title (e.g. a line from an imported list) to the
 *  API song it names, or null when the API has nothing that matches. Uses the
 *  same strict exact→loose comparison as matchLocalSongCover: the API's
 *  `search` is a loose substring match, so its top hit is not proof of
 *  anything - a candidate only counts when its name or one of its
 *  `track_titles` aliases normalizes to the same string. Returning null (rather
 *  than a wrong guess) is what lets the importer report "not in the API".
 *
 *  'unsurfaced' and 'recording_session' songs are never returned - same
 *  exclusion as handleImportPlaylist/handleAddAllTo elsewhere in the app, since
 *  those categories aren't meant to be dropped into a normal playlist. A title
 *  that only matches one of those reports as "not found" rather than adding it. */
export async function resolveTitleToSong(title: string): Promise<JWApiSong | null> {
  const raw = (title ?? '').trim()
  const wanted = normalizeSongTitle(raw)
  if (!wanted) return null
  const search = cleanTitleForSearch(stripFileTitleCruft(raw))
  if (!search) return null
  try {
    const data = await apiFetch<JWApiPaginatedResponse>('/songs/', { search, page_size: 10 })
    const results = (data.results ?? []).filter((s) => !['unsurfaced', 'recording_session'].includes(s.category))
    const namesOf = (s: JWApiSong): string[] => [s.name, ...(s.track_titles ?? [])]
    const wantedLoose = normalizeSongTitleLoose(raw)
    // A song called that comes before one that only lists it as another title:
    // "lucid dreams (forget me)" has "Lucid Dreams" among its own.
    return (
      results.find((s) => normalizeSongTitle(s.name) === wanted) ??
      results.find((s) => namesOf(s).some((n) => normalizeSongTitle(n) === wanted)) ??
      results.find((s) => normalizeSongTitleLoose(s.name) === wantedLoose) ??
      results.find((s) => namesOf(s).some((n) => normalizeSongTitleLoose(n) === wantedLoose)) ??
      null
    )
  } catch {
    return null
  }
}

/** Free-text song search for the chat `/search` command: unlike
 *  resolveTitleToSong this doesn't require an exact (or loose-exact) name
 *  match - it returns the API's own loose-substring results as-is (same
 *  unsurfaced/recording_session exclusion), so the caller can present a
 *  handful of candidates for a person to pick from. */
export async function searchSongs(title: string, limit = 8): Promise<JWApiSong[]> {
  const raw = (title ?? '').trim()
  if (!raw) return []
  const search = cleanTitleForSearch(stripFileTitleCruft(raw)) || raw
  try {
    const data = await apiFetch<JWApiPaginatedResponse>('/songs/', { search, page_size: limit })
    return (data.results ?? []).filter((s) => !['unsurfaced', 'recording_session'].includes(s.category)).slice(0, limit)
  } catch {
    return []
  }
}

/** Picks the best cover URL from a playlist summary or detail object.
 *  cover_image may contain a base64 data URI; cover_image_url may be a relative path. */
export function playlistCoverUrl(p: { cover_image_url?: string | null; cover_image?: string | null }): string | undefined {
  // `||`: a removed cover comes back as "" rather than null.
  return buildImageUrl(p.cover_image_url || p.cover_image || undefined)
}

// ─── Duration parse ───────────────────────────────────────────────────────────

/** "3:59" → 239 seconds. Returns 0 on invalid input. */
export function parseDuration(length: string | null | undefined): number {
  if (!length) return 0
  const parts = length.split(':').map(Number)
  if (parts.length === 2) {
    const [m, s] = parts
    if (!isNaN(m) && !isNaN(s)) return m * 60 + s
  }
  if (parts.length === 3) {
    const [h, m, s] = parts
    if (!isNaN(h) && !isNaN(m) && !isNaN(s)) return h * 3600 + m * 60 + s
  }
  return 0
}

// ─── Convert API song to Track ────────────────────────────────────────────────

// A Track is what the app plays and displays, so this is where a user's
// per-song overrides get applied - every surface (queue, player, mini player,
// Discord RPC, lists built from Tracks) then picks them up for free. The
// canonical values stay on the Track as apiTitle/apiImageUrl.
//
// JWApiSong deliberately keeps the API's own data untouched: the editor views
// work from that shape, so an editor never sees another user's personal rename
// in a field they might propose upstream.
export function resolveSessionEditSource(song: { id: number; category: string; path: string; length: string }): { path: string; length: string; channel: string | undefined } {
  if (song.category !== 'recording_session') return { path: song.path, length: song.length, channel: undefined }
  const channel = peekActiveChannel()
  const override = peekSessionEditOverride(song.id, channel)
  if (override) return { path: override.path, length: override.duration ?? song.length, channel: override.channel ?? channel }
  if (song.path && !isSessionEditPlaceholder(song.path)) return { path: song.path, length: song.length, channel }
  const link = peekSessionEditLink(song.id, channel)
  if (link) return { path: link.path, length: link.duration ?? song.length, channel: link.channel ?? channel }
  // Not looked up yet: playable, resolved by the Player when it's actually played.
  return { path: sessionEditPlaceholder(song.id), length: song.length, channel: undefined }
}

/** "Session Edits/5. BDM (Sessions)/My Fault (Sessions).mp3" → "My Fault (Sessions)". */
export function fileStem(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '')
}

/** The cover a song shows instead of its own API art, if any. A user-set
 *  cover always wins; a rotated suggestion fills in next; an era cover
 *  override fills in after that - and only for songs that aren't released,
 *  since released songs have their own real art JWA already shows. Undefined
 *  = show the song's own art. Every song→display path (songToTrack,
 *  liteSongToTrack, the store's applyPrefToTrack, Tier List) goes through
 *  this so they can't drift. `songId` null (a non-library track) gets only
 *  its user cover; `eraCoverOf` lets a reactive caller pass its own map. */
export function overrideCoverUrl(
  songId: number | null,
  prefCover: string | null | undefined,
  category: string | null | undefined,
  era: string | null | undefined,
  eraCoverOf: (era: string | null | undefined) => string | undefined = peekEraCover,
): string | undefined {
  return resolvePrefCoverUrl(prefCover)
    ?? (songId != null ? peekRotatedCover(songId) : undefined)
    ?? (songId != null && category !== 'released' && era ? resolvePrefCoverUrl(eraCoverOf(era)) : undefined)
}

export function songToTrack(song: JWApiSong): Track {
  const apiTitle = song.name
  const apiImageUrl = buildImageUrl(song.image_url)
  const pref = peekSongPref(song.id)
  const coverUrl = overrideCoverUrl(song.id, pref?.cover_url, song.category, song.era?.name)
  const { path: resolvedPath, length: resolvedLength, channel: streamChannel } = resolveSessionEditSource(song)
  return {
    id: `jw-${song.id}`,
    path: resolvedPath,
    streamUrl: isSessionEditPlaceholder(resolvedPath) ? resolvedPath : buildStreamUrl(resolvedPath, streamChannel),
    imageUrl: coverUrl ?? apiImageUrl,
    title: pref?.name || apiTitle,
    apiTitle,
    apiImageUrl,
    // A session plays a file, so the file it plays stands in for the artist
    // line (filled in by the Player once a not-yet-looked-up one resolves).
    artist: song.category === 'recording_session' && resolvedPath && !isSessionEditPlaceholder(resolvedPath)
      ? fileStem(resolvedPath)
      : song.credited_artists || 'Juice WRLD',
    album: song.album || song.era?.name || '',
    era: song.era?.name || undefined,
    albumArtist: 'Juice WRLD',
    year: null,
    trackNumber: null,
    duration: parseDuration(resolvedLength),
    genre: song.category,
    hasAlbumArt: !!song.image_url || !!coverUrl,
  }
}

// ─── Category display ─────────────────────────────────────────────────────────

export const CATEGORY_LABELS: Record<string, string> = {
  released: 'Released',
  unreleased: 'Unreleased',
  unsurfaced: 'Unsurfaced',
  recording_session: 'Session',
}

export const CATEGORY_COLORS: Record<string, string> = {
  released:          'text-emerald-400 bg-emerald-400/10 border-emerald-400/25',
  unreleased:        'text-blue-400   bg-blue-400/10   border-blue-400/25',
  unsurfaced:        'text-amber-400  bg-amber-400/10  border-amber-400/25',
  recording_session: 'text-purple-400 bg-purple-400/10 border-purple-400/25',
}

// ─── Site deep links ──────────────────────────────────────────────────────────

export const JWAPI_SITE = 'https://juicewrldapi.com'
export const PLAYER_SITE = 'https://player.juicewrldapi.com'

/** Player link that opens the tracker with a song's title already searched.
 *  Fallback for the Discord RPC button when the song id isn't known (it has a
 *  /track/<id> page of its own otherwise). Titles are searched cleaned of
 *  bracketed qualifiers, matching how the tracker's own search behaves. */
export function songSearchPageUrl(title: string | null | undefined): string | undefined {
  const q = cleanTitleForSearch(stripFileTitleCruft((title ?? '').trim()))
  if (!q) return undefined
  return `${PLAYER_SITE}/tracker?q=${encodeURIComponent(q)}`
}

export type BpmKeySource = 'editor' | 'analysis' | 'filename' | ''
