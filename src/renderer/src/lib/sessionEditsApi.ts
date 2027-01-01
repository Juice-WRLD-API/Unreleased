import { apiFetch, apiUrl, titleVariants, resolveSessionEditSource, OMIT_BULK, parseBrowseEntries, normalizeSongTitle, loadAllSongs, getSongById, searchFiles, buildStreamUrl, JWApiSong, JWApiBrowseResponse, JWApiFileEntry } from './juicewrldApi'
import { apiRequest } from './apiClient'
import { createTtlCache } from './ttlCache'
import { peekActiveChannel } from './activeChannelState'
import { peekSessionEditLink, setSessionEditLink, setSessionEditLinksCache, sessionEditSongId, sessionEditPlaceholder, isSessionEditPlaceholder, sessionEditLinkSongForPath } from './sessionEditLinksMirror'
import { peekSessionEditOverride, setSessionEditOverride, sessionEditOverrideSongForPath } from './sessionEditOverrides'

export interface SessionEditFile {
  name: string
  path: string
  era: string
  duration: string | null
  size: number | null
}

const SESSION_EDITS_ROOT = 'Session Edits'

async function browse(path: string, channel: string): Promise<JWApiFileEntry[]> {
  const params: Record<string, string> = { path }
  if (channel) params.channel = channel
  const data = await apiFetch<JWApiBrowseResponse>('/files/browse/', params)
  return parseBrowseEntries(data)
}

async function fetchAll(channel: string): Promise<SessionEditFile[]> {
  const folders = (await browse(SESSION_EDITS_ROOT, channel)).filter((e) => e.type === 'directory')
  const perFolder = await Promise.all(
    folders.map(async (folder) => {
      const files = (await browse(folder.path, channel)).filter((e) => e.type === 'file')
      return files.map((f): SessionEditFile => ({
        name: f.name.replace(/\.[^.]+$/, ''),
        path: f.path,
        era: folder.name,
        duration: f.duration ?? null,
        size: f.size ?? null,
      }))
    })
  )
  return perFolder.flat()
}

const filesCaches = new Map<string, () => Promise<SessionEditFile[]>>()
export function loadSessionEditFiles(channel = ''): Promise<SessionEditFile[]> {
  let cache = filesCaches.get(channel)
  if (!cache) {
    cache = createTtlCache(5 * 60_000, () => fetchAll(channel))
    filesCaches.set(channel, cache)
  }
  return cache()
}

function stripSessionEditSuffix(title: string): string {
  let stripped = title
  let prev: string
  do {
    prev = stripped
    stripped = stripped.replace(/\s*\[Session Edit\]\s*$/i, '').replace(/\s*\(Sessions?\)\s*$/i, '')
  } while (stripped !== prev)
  return stripped
}

/** "Cheat Code (v1)" → "Cheat Code". An edit's file often leaves the session's
 *  version tag off ("Cheat Code [Session Edit].mp3"), so the bare name is
 *  tried too - but only while no other session claims it, since
 *  "Fenty [Session Edit]" is plain Fenty's, not Fenty (v3)'s. */
function withoutVersionTag(title: string): string {
  return title.replace(/\s*[[(]v\d+(?:\.\d+)?[)\]]\s*$/i, '')
}

export interface SessionEditMatches {
  primary: Map<string, JWApiSong>
  alt: Map<string, JWApiSong>
}

// Only recording_session songs can have a session-edit link, and the API
// applies ?category= even with ?all=true: ~500 lyrics-less songs instead of
// the whole catalogue this used to pull (and JSON.parse) on every app start.
// Deliberately not apiFetch - that would also persist the response to the
// localStorage offline cache, a large synchronous write for data that's useless offline, since session edits only ever stream.
const loadSessionSongs = createTtlCache(5 * 60_000, () =>
  apiRequest<JWApiSong[]>(apiUrl('/songs/', { category: 'recording_session', all: 'true', omit: OMIT_BULK }), { cache: 'no-cache' }))

/** Ids of every recording_session song - lets the versions table tell which
 *  group members are sessions without fetching each one. */
export const loadSessionSongIds = createTtlCache(5 * 60_000, async (): Promise<Set<number>> => {
  const songs = await (loadAllSongs.peek() ?? loadSessionSongs())
  return new Set(songs.filter((s) => s.category === 'recording_session').map((s) => s.id))
})

async function fetchSessionEditMatches(): Promise<SessionEditMatches> {
  // Reuse the whole catalogue if someone else already paid for it.
  const allSongs = await (loadAllSongs.peek() ?? loadSessionSongs())
  const songById = new Map<number, JWApiSong>()
  const primaryBySongId = new Map<string, Set<number>>()
  const altBySongId = new Map<string, Set<number>>()
  for (const song of allSongs) {
    if (song.category !== 'recording_session') continue
    songById.set(song.id, song)
    const primaryNorm = normalizeSongTitle(song.name)
    if (primaryNorm) {
      if (!primaryBySongId.has(primaryNorm)) primaryBySongId.set(primaryNorm, new Set())
      primaryBySongId.get(primaryNorm)!.add(song.id)
    }
    const names = [song.name, ...(song.track_titles ?? [])].flatMap(titleVariants)
    const altKeys = [...names, ...names.map(withoutVersionTag)]
    for (const key of altKeys) {
      const norm = normalizeSongTitle(key)
      if (norm === primaryNorm) continue
      if (!norm) continue
      if (!altBySongId.has(norm)) altBySongId.set(norm, new Set())
      altBySongId.get(norm)!.add(song.id)
    }
  }
  const primary = new Map<string, JWApiSong>()
  for (const [norm, ids] of primaryBySongId) {
    if (ids.size === 1) primary.set(norm, songById.get([...ids][0])!)
  }
  const alt = new Map<string, JWApiSong>()
  for (const [norm, ids] of altBySongId) {
    // Any session named this keeps it from the others, even when it shares
    // the name with another session and so isn't in `primary` itself.
    if (primaryBySongId.has(norm)) continue
    if (ids.size === 1) alt.set(norm, songById.get([...ids][0])!)
  }
  return { primary, alt }
}

export const loadSessionEditMatches = createTtlCache(5 * 60_000, fetchSessionEditMatches)

export interface SessionEditLink {
  path: string
  duration: string | null
  /** The comp the file is in, when it isn't the one asked for. */
  channel?: string
}

async function buildLinkMap(channel: string): Promise<Map<number, SessionEditLink>> {
  const [files, matches] = await Promise.all([loadSessionEditFiles(channel), loadSessionEditMatches()])
  const fileNorms = files.map((file) => ({ file, norm: normalizeSongTitle(stripSessionEditSuffix(file.name)) }))
  const map = new Map<number, SessionEditLink>()
  for (const { file, norm } of fileNorms) {
    const song = matches.primary.get(norm)
    if (song && !map.has(song.id)) map.set(song.id, { path: file.path, duration: file.duration })
  }
  for (const { file, norm } of fileNorms) {
    const song = matches.alt.get(norm)
    if (song && !map.has(song.id)) map.set(song.id, { path: file.path, duration: file.duration })
  }
  return map
}

// ─── Lookup on play ───────────────────────────────────────────────────────────
//
// The walk above lists every Session Edits folder; that's far more than playing
// one song needs, so playback instead searches the file tree for just that
// song's name (and its alternate titles) and keeps the result.

const AUDIO_FILE = /\.(mp3|wav|flac|m4a|aac|ogg|opus|aiff?|wma|mp4)$/i
const SESSION_EDITS_PREFIX = `${SESSION_EDITS_ROOT.toLowerCase()}/`

export class SessionEditNotFoundError extends Error {
  constructor(songId: number) {
    super(`No session edit found for song ${songId}`)
    this.name = 'SessionEditNotFoundError'
  }
}

const lookups = new Map<string, Promise<SessionEditLink | null>>()

async function findSessionEditFile(term: string, extra: Record<string, string>): Promise<SessionEditLink | null> {
  const wanted = normalizeSongTitle(term)
  if (!wanted) return null
  const entries = await searchFiles(term, extra)
  const hit = entries.find((e) =>
    e.type === 'file' &&
    e.path.toLowerCase().startsWith(SESSION_EDITS_PREFIX) &&
    AUDIO_FILE.test(e.name) &&
    normalizeSongTitle(stripSessionEditSuffix(e.name.replace(/\.[^.]+$/, ''))) === wanted)
  return hit ? { path: hit.path, duration: hit.duration ?? null } : null
}

/** In the comp that's on, else in the main one, which has session edits for most songs. */
async function lookupSessionEdit(songId: number, channel: string): Promise<SessionEditLink | null> {
  const here = await lookupSessionEditIn(songId, channel)
  if (here || !channel) return here
  const main = await lookupSessionEditIn(songId, '')
  return main && { ...main, channel: '' }
}

async function lookupSessionEditIn(songId: number, channel: string): Promise<SessionEditLink | null> {
  const song = await getSongById(songId)
  const terms = [song.name, ...(song.track_titles ?? [])]
    .flatMap(titleVariants)
    .map((t) => stripSessionEditSuffix(t))
    .filter((t, i, a) => t && a.indexOf(t) === i)
  const extra: Record<string, string> = channel ? { channel } : {}
  // Primary name first; alternate titles only if it finds nothing.
  for (const term of terms) {
    const link = await findSessionEditFile(term, extra)
    if (link) return link
  }
  // Then the names without a version tag, where that bare name is this song's alone.
  const bare = terms.map(withoutVersionTag).filter((t, i, a) => t && !terms.includes(t) && a.indexOf(t) === i)
  if (!bare.length) return null
  const { alt } = await loadSessionEditMatches()
  for (const term of bare) {
    if (alt.get(normalizeSongTitle(term))?.id !== songId) continue
    const link = await findSessionEditFile(term, extra)
    if (link) return link
  }
  return null
}

/** The session song a session edit file stands for, so playing the file
 *  from Files, Community works or a playlist counts as a play of that song
 *  (Wrapped, play counts). The user's own link wins, then a link this
 *  session already looked up, then the file's name matched the way
 *  buildLinkMap matches it. Null for anything else. */
export async function sessionEditSongForFile(path: string, channel = ''): Promise<number | null> {
  const linked = sessionEditOverrideSongForPath(path) ?? sessionEditLinkSongForPath(path, channel)
  if (linked != null) return linked
  if (!path.toLowerCase().startsWith(SESSION_EDITS_PREFIX) || !AUDIO_FILE.test(path)) return null
  const stem = path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '')
  const norm = normalizeSongTitle(stripSessionEditSuffix(stem))
  if (!norm) return null
  const { primary, alt } = await loadSessionEditMatches()
  return (primary.get(norm) ?? alt.get(norm))?.id ?? null
}

/** The stream URL for a `sessionedit://<id>` marker, or null if it hasn't been looked up yet. */
export function cachedSessionEditUrl(placeholder: string): string | null {
  const channel = peekActiveChannel()
  // A file the user linked by hand wins over the search, like resolveSessionEditSource.
  const override = peekSessionEditOverride(sessionEditSongId(placeholder), channel)
  if (override) return buildStreamUrl(override.path, (override.channel ?? channel) || undefined)
  const link = peekSessionEditLink(sessionEditSongId(placeholder), channel)
  return link ? buildStreamUrl(link.path, (link.channel ?? channel) || undefined) : null
}

/** Looks up (once per song and channel) the session edit file a song plays, rejecting when there isn't one. */
export function ensureSessionEditUrl(placeholder: string): Promise<string> {
  const hit = cachedSessionEditUrl(placeholder)
  if (hit) return Promise.resolve(hit)
  const songId = sessionEditSongId(placeholder)
  const channel = peekActiveChannel()
  const key = `${channel}:${songId}`
  let p = lookups.get(key)
  if (!p) {
    p = lookupSessionEdit(songId, channel).finally(() => {
      // A miss isn't remembered, so a retry searches again.
      if (!peekSessionEditLink(songId, channel)) lookups.delete(key)
    })
    lookups.set(key, p)
  }
  return p.then((link) => {
    if (!link) throw new SessionEditNotFoundError(songId)
    setSessionEditLink(songId, channel, link)
    return buildStreamUrl(link.path, (link.channel ?? channel) || undefined)
  })
}

const stemOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '').toLowerCase()

/** A file that was moved to another folder in Files, or converted: the one audio file left with its name. */
async function findMovedFile(path: string, channel: string): Promise<SessionEditLink | null> {
  const stem = stemOf(path)
  const found = (await searchFiles(path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, ''), channel ? { channel } : {}))
    .filter((e) => e.type === 'file' && e.path !== path && AUDIO_FILE.test(e.name) && stemOf(e.path) === stem)
  const edits = found.filter((e) => e.path.toLowerCase().startsWith(SESSION_EDITS_PREFIX))
  const hit = edits.length === 1 ? edits[0] : found.length === 1 ? found[0] : null
  return hit && { path: hit.path, duration: hit.duration ?? null, channel }
}

/** What a session plays now that `gonePath` isn't in Files any more: where the linked file was
 *  moved to (the link follows it), else the file a fresh search finds. Null when there's nothing. */
export async function replaceGoneSessionFile(songId: number, gonePath: string): Promise<{ path: string; url: string; relinked: boolean } | null> {
  const channel = peekActiveChannel()
  const at = (link: SessionEditLink, relinked = false) =>
    ({ path: link.path, url: buildStreamUrl(link.path, (link.channel ?? channel) || undefined), relinked })
  const linked = peekSessionEditOverride(songId, channel)
  if (linked) {
    // A queue from before the link was changed still holds the old file.
    if (linked.path !== gonePath) return at(linked)
    const moved = await findMovedFile(linked.path, linked.channel ?? channel)
    if (moved) {
      setSessionEditOverride(songId, channel, moved)
      return at(moved, true)
    }
  }
  const link = await lookupSessionEdit(songId, channel)
  if (!link || link.path === gonePath) return null
  setSessionEditLink(songId, channel, link)
  return at(link)
}

/** The file a `sessionedit://<id>` marker plays, once known - the user's
 *  linked file first, then the looked-up one. */
export function peekSessionEditFile(placeholder: string): { path: string; channel?: string } | undefined {
  const songId = sessionEditSongId(placeholder)
  const channel = peekActiveChannel()
  return peekSessionEditOverride(songId, channel) ?? peekSessionEditLink(songId, channel)
}

/** A track's real file for downloading/exporting. A session still carrying
 *  its `sessionedit://` marker is looked up first, as a play would, since the
 *  marker itself isn't a URL anything can fetch. Rejects when it has none. */
export async function resolveTrackFile(track: { path: string; streamUrl?: string }): Promise<{ path: string; url: string }> {
  const marker = isSessionEditPlaceholder(track.streamUrl) ? track.streamUrl : isSessionEditPlaceholder(track.path) ? track.path : null
  if (!marker) return { path: track.path, url: track.streamUrl ?? buildStreamUrl(track.path) }
  const url = await ensureSessionEditUrl(marker)
  return { path: peekSessionEditFile(marker)?.path ?? track.path, url }
}

/** A song's real file and the comp it lives in - for a session, its linked
 *  file, or the looked-up one (searched now if it hasn't been). Rejects when
 *  a session has none. */
export async function resolveSongFile(song: { id: number; category: string; path: string; length: string }): Promise<{ path: string; url: string; channel: string | undefined }> {
  const src = resolveSessionEditSource(song)
  if (!isSessionEditPlaceholder(src.path)) return { path: src.path, url: buildStreamUrl(src.path, src.channel), channel: src.channel }
  const url = await ensureSessionEditUrl(src.path)
  const file = peekSessionEditFile(src.path)
  return { path: file?.path ?? src.path, url, channel: (file?.channel ?? peekActiveChannel()) || undefined }
}

/** Whether a session song has a session edit to play - a user override, an
 *  already-known link, or one the file search finds (looked up once, like a play). */
export function hasPlayableSessionEdit(songId: number): Promise<boolean> {
  if (peekSessionEditOverride(songId, peekActiveChannel())) return Promise.resolve(true)
  return ensureSessionEditUrl(sessionEditPlaceholder(songId)).then(() => true, () => false)
}

const linkCaches = new Map<string, () => Promise<Map<number, SessionEditLink>>>()
export function loadSessionEditLinks(channel = ''): Promise<Map<number, SessionEditLink>> {
  let cache = linkCaches.get(channel)
  if (!cache) {
    cache = createTtlCache(5 * 60_000, async () => {
      const map = await buildLinkMap(channel)
      setSessionEditLinksCache(channel, map)
      return map
    })
    linkCaches.set(channel, cache)
  }
  return cache()
}
