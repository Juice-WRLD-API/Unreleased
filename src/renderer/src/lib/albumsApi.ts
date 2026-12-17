import { routeUrl, apiFetch, apiPeek, buildImageUrl, resolvePrefCoverUrl, type JWApiSong } from './juicewrldApi'
import type { SongPrefMap } from './songPrefs'
import { apiRequest } from './apiClient'
import { getToken } from './userApi'

const ACCOUNT_BASE = routeUrl('/accounts')

export interface Artist {
  id: number
  name: string
  bio?: string
}

/** The catalogue song at a track's path, as album reads return it (null when
 *  no song has that path; absent on servers older than this field). */
export interface AlbumTrackSong {
  id: number
  public_id: number | null
  name: string
  category: string
  length: string
  image_url: string | null
}

export interface AlbumSongEntry {
  order: number
  path: string
  /** Read-only: writes only take {order, path}. */
  song?: AlbumTrackSong | null
}

export interface Album {
  id: number
  title: string
  type?: string
  artist: Artist
  release_date: string
  description?: string
  cover_url: string
  play_count: number
  songs: AlbumSongEntry[]
  /** The album that stands for this one in lists, or null when this is the
   *  default version. Absent on servers older than the field. */
  edition_of?: number | null
}

/** An album's entries in play order. */
export const albumTracks = (album: Album): AlbumSongEntry[] => [...album.songs].sort((a, b) => a.order - b.order)

/** Editions repeat the base album's title with a "(Deluxe)"-style suffix. */
const baseTitle = (title: string): string => title.replace(/\s*[([].*$/, '').trim().toLowerCase()

/** The album a version group is listed under: what this one is an edition of,
 *  or itself. */
export const albumGroupId = (album: Album): number => album.edition_of ?? album.id

/** The albums to list (Home, the Albums grid, WRLD): every default version.
 *  An edition whose default is missing from the list still shows. */
export function defaultAlbums(list: Album[]): Album[] {
  const ids = new Set(list.map((a) => a.id))
  return list.filter((a) => a.edition_of == null || !ids.has(a.edition_of))
}

/** The other albums in this one's version group. Groups an administrator
 *  linked come from `edition_of`; an album in no linked group falls back to
 *  matching titles with the bracketed suffix cut off. */
export function albumVersions(album: Album, list: Album[]): Album[] {
  const group = albumGroupId(album)
  const linked = album.edition_of != null || list.some((o) => o.edition_of === album.id)
  if (linked) return list.filter((o) => o.id !== album.id && albumGroupId(o) === group)
  const key = baseTitle(album.title)
  return list.filter((o) => o.id !== album.id && o.edition_of == null && !list.some((x) => x.edition_of === o.id) && baseTitle(o.title) === key)
}

export interface BonusTrack {
  entry: AlbumSongEntry
  /** The edition the track is on (the earliest one, when several have it). */
  edition: Album
}

/** The tracks only an album's other versions have, oldest version first. Only
 *  the album a group is listed under has any. In a group nobody linked, where
 *  titles alone decide, that is the one released first. */
export function bonusTracks(album: Album, list: Album[]): BonusTrack[] {
  if (album.edition_of != null) return []
  const released = (a: Album): string => a.release_date ?? ''
  const versions = albumVersions(album, list).sort((a, b) => released(a).localeCompare(released(b)))
  const linked = versions.some((v) => v.edition_of === album.id)
  if (!linked && versions.some((v) => released(v) < released(album))) return []
  const known = new Set(album.songs.map((s) => s.path))
  const bonus: BonusTrack[] = []
  for (const edition of versions) {
    for (const entry of albumTracks(edition)) {
      if (known.has(entry.path)) continue
      known.add(entry.path)
      bonus.push({ entry, edition })
    }
  }
  return bonus
}

/** What sets a version apart: the bracketed end of its title ("Digital Deluxe
 *  Edition"), or the whole title when it has none. */
export const editionName = (album: Album): string => /[([]([^()[\]]+)[)\]]\s*$/.exec(album.title)?.[1] ?? album.title

/** Album entries carry track paths, not full song metadata - this path→song
 *  lookup, built from the whole catalogue (loadAllSongs), resolves them. */
// Kept per catalogue array: loadAllSongs hands every caller the same array
// until its TTL runs out, so Home, WRLD and Albums share one index, and a view
// that remounts gets the very Map it already holds (its setState bails out
// instead of re-rendering the whole page).
const songIndexByList = new WeakMap<JWApiSong[], Map<string, JWApiSong>>()
export const indexSongsByPath = (songs: JWApiSong[]): Map<string, JWApiSong> => {
  let index = songIndexByList.get(songs)
  if (!index) {
    index = new Map(songs.filter(s => s.path).map(s => [s.path as string, s]))
    songIndexByList.set(songs, index)
  }
  return index
}

/** The lead track's personalized cover wins, then the album's own cover, then
 *  the lead track's API art. The raw `image_url` alone skipped both of the
 *  first two - and comes back "null" for most unreleased songs. */
export function albumCoverUrl(album: Album, songIndex: Map<string, JWApiSong>, songPrefs: SongPrefMap): string | undefined {
  const lead = songIndex.get(albumTracks(album)[0]?.path ?? '')
  return (lead ? resolvePrefCoverUrl(songPrefs[lead.id]?.cover_url) : undefined)
    ?? buildImageUrl(album.cover_url)
    ?? buildImageUrl(lead?.image_url)
}

function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const token = getToken()
  if (token) headers['Authorization'] = `Token ${token}`
  return apiRequest<T>(url, { ...options, headers: { ...headers, ...(options.headers as Record<string, string>) } })
}

// The docs for these list endpoints promise a bare array, but the live API
// paginates /artists/ and /albums/ ({count, next, previous, results}, 20 per
// page). `next` is http://, so walk the page number on our own base instead
// of following that URL. A bare array (older servers) is the whole list.
const MAX_LIST_PAGES = 10

type Paged<T> = T[] | { results?: T[]; next?: string | null }

async function collectPages<T>(load: (page: number) => Promise<Paged<T>>): Promise<T[]> {
  const all: T[] = []
  for (let page = 1; page <= MAX_LIST_PAGES; page++) {
    let data: Paged<T>
    try {
      data = await load(page)
    } catch (error) {
      if (page === 1) throw error
      return all
    }
    if (Array.isArray(data)) return data
    all.push(...(data?.results ?? []))
    if (!data?.next) return all
  }
  return all
}

// ── Public (no auth) ─────────────────────────────────────────────────────────

export async function fetchArtists(): Promise<Artist[]> {
  return collectPages((page) => apiFetch<Paged<Artist>>('/artists/', page === 1 ? {} : { page }))
}

// The last list fetchAlbums returned. An unchanged list comes back as this very
// array, so a view refreshing on mount (Home, WRLD) doesn't re-render for it.
let lastAlbums: { list: Album[]; json: string } | null = null

export async function fetchAlbums(): Promise<Album[]> {
  const list = withGroupEdits(await collectPages((page) => apiFetch<Paged<Album>>('/albums/', page === 1 ? {} : { page })), true)
  const json = JSON.stringify(list)
  if (lastAlbums?.json === json) return lastAlbums.list
  lastAlbums = { list, json }
  return list
}

/** The list fetchAlbums last returned this session, with no request. */
export function lastFetchedAlbums(): Album[] | undefined {
  return lastAlbums?.list
}

/** The album list as `fetchAlbums` last cached it, page by page, with no
 *  request. Undefined when page 1 was never cached. */
export function peekAlbums(): Album[] | undefined {
  const all: Album[] = []
  for (let page = 1; page <= MAX_LIST_PAGES; page++) {
    const data = apiPeek<Paged<Album> | Album[]>('/albums/', page === 1 ? {} : { page })
    if (!data) return page === 1 ? undefined : withGroupEdits(all)
    if (Array.isArray(data)) return withGroupEdits(data)
    all.push(...(data.results ?? []))
    if (!data.next) return withGroupEdits(all)
  }
  return withGroupEdits(all)
}

// ── Version groups (admin) ───────────────────────────────────────────────────

// `edition_of` values this session set, laid over every album list: the
// public /albums/ is cached for 15 minutes, so a fresh fetch still shows the
// old groups for a while. An entry goes once the server's list agrees.
const groupEdits = new Map<number, number | null>()

// Albums this session created (duplicates), added to every album list for the
// same reason. An entry goes once the server's list has the album.
const createdAlbums = new Map<number, Album>()

// Albums this session saved from the editor, and ones it deleted, laid over
// every album list the same way. A saved entry goes once the server's row
// reads the same; a deleted one once the row is gone.
const savedAlbums = new Map<number, Album>()
const deletedAlbums = new Set<number>()

/** The fields the editor writes, to tell when the cached list has caught up. */
const editedFields = (a: Album): string => JSON.stringify([
  a.title, a.type ?? '', a.artist?.id ?? null, a.release_date ?? '', a.description ?? '', a.cover_url ?? '', a.play_count ?? 0,
  albumTracks(a).map((s) => s.path),
])

function withGroupEdits(list: Album[], prune = false): Album[] {
  if (groupEdits.size === 0 && createdAlbums.size === 0 && savedAlbums.size === 0 && deletedAlbums.size === 0) return list
  if (prune) {
    for (const a of list) if (groupEdits.get(a.id) === (a.edition_of ?? null)) groupEdits.delete(a.id)
    for (const a of list) createdAlbums.delete(a.id)
    for (const a of list) if (savedAlbums.has(a.id) && editedFields(savedAlbums.get(a.id)!) === editedFields(a)) savedAlbums.delete(a.id)
    const present = new Set(list.map((a) => a.id))
    for (const id of deletedAlbums) if (!present.has(id)) deletedAlbums.delete(id)
  }
  const ids = new Set(list.map((a) => a.id))
  let all = createdAlbums.size === 0 ? list : [...list, ...[...createdAlbums.values()].filter((a) => !ids.has(a.id))]
  if (deletedAlbums.size > 0) {
    all = all
      .filter((a) => !deletedAlbums.has(a.id))
      .map((a) => (a.edition_of != null && deletedAlbums.has(a.edition_of) ? { ...a, edition_of: null } : a))
  }
  if (savedAlbums.size > 0) {
    // The edited fields only: group changes stay with groupEdits.
    all = all.map((a) => {
      const s = savedAlbums.get(a.id)
      return s ? { ...a, title: s.title, type: s.type, artist: s.artist, release_date: s.release_date, description: s.description, cover_url: s.cover_url, play_count: s.play_count, songs: s.songs } : a
    })
  }
  if (groupEdits.size === 0) return all
  return all.map((a) => (groupEdits.has(a.id) && groupEdits.get(a.id) !== (a.edition_of ?? null) ? { ...a, edition_of: groupEdits.get(a.id) } : a))
}

/** Lays the session's own edits over `lastAlbums`, so the next view to ask
 *  for the list (or get it back unchanged) sees them. */
function refreshLastAlbums(): void {
  if (!lastAlbums) return
  const updated = withGroupEdits(lastAlbums.list)
  lastAlbums = { list: updated, json: JSON.stringify(updated) }
}

/** Every row a PATCH of `edition_of` changes, the way the server works it out:
 *  a target that is a version stands for its default, the album's own
 *  versions move along, and a default pointed at its own version swaps with it. */
function planEditionOf(list: Album[], albumId: number, targetId: number | null): Map<number, number | null> {
  const changes = new Map<number, number | null>()
  if (targetId == null) { changes.set(albumId, null); return changes }
  const target = list.find((a) => a.id === targetId)
  let root = target?.edition_of != null ? target.edition_of : targetId
  if (root === albumId) { root = targetId; changes.set(targetId, null) }
  for (const a of list) if (a.edition_of === albumId && a.id !== root) changes.set(a.id, root)
  changes.set(albumId, root)
  return changes
}

export interface GroupChange {
  /** The list as it is once the change lands, for the UI to show at once. */
  albums: Album[]
  /** False once the server refused it and the change was rolled back. */
  saved: Promise<boolean>
}

/** Files `albumId` under `targetId` (null: makes it a default again), or with a
 *  default and one of its versions, swaps them. Optimistic: the new list comes
 *  back at once; `failed` runs with the old one if the server refuses. */
export function setAlbumEditionOf(list: Album[], albumId: number, targetId: number | null, failed?: (previous: Album[], error: unknown) => void): GroupChange {
  const before = new Map(groupEdits)
  const changes = planEditionOf(list, albumId, targetId)
  changes.forEach((v, id) => groupEdits.set(id, v))
  const next = list.map((a) => (changes.has(a.id) ? { ...a, edition_of: changes.get(a.id) } : a))
  const lastBefore = lastAlbums
  refreshLastAlbums()
  const saved = adminUpdateAlbum(albumId, { edition_of: targetId }).then(() => true, (error) => {
    groupEdits.clear()
    before.forEach((v, id) => groupEdits.set(id, v))
    lastAlbums = lastBefore
    failed?.(list, error)
    return false
  })
  return { albums: next, saved }
}

/** Makes a version the default of its group (swaps it with the current one). */
export function makeAlbumDefault(list: Album[], albumId: number, failed?: (previous: Album[], error: unknown) => void): GroupChange {
  const album = list.find((a) => a.id === albumId)
  if (album?.edition_of == null) return { albums: list, saved: Promise.resolve(true) }
  return setAlbumEditionOf(list, album.edition_of, albumId, failed)
}

// ── Admin (Token + is_administrator + OTP) ───────────────────────────────────

export async function adminFetchAlbums(): Promise<Album[]> {
  return collectPages((page) => request<Paged<Album>>(
    page === 1 ? `${ACCOUNT_BASE}/admin/albums/` : `${ACCOUNT_BASE}/admin/albums/?page=${page}`,
    { method: 'GET' },
  ))
}

export interface AlbumWritePayload {
  title: string
  artist_id: number
  release_date: string
  type?: string
  description?: string
  cover_url?: string
  play_count?: number
  songs?: AlbumSongEntry[]
  /** Another album's id to list this one under it, or null for a default.
   *  The server keeps groups one level deep: pointing at a version uses its
   *  default, this album's own versions move along, and pointing a default
   *  at one of its versions makes that version the default. */
  edition_of?: number | null
}

/** Creates an album. It joins every album list this session at once, though
 *  the public list is cached for 15 minutes. */
export async function adminCreateAlbum(payload: AlbumWritePayload): Promise<Album> {
  const created = await request<Album>(`${ACCOUNT_BASE}/admin/albums/`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  createdAlbums.set(created.id, created)
  refreshLastAlbums()
  return created
}

export async function adminUpdateAlbum(id: number, payload: Partial<AlbumWritePayload>): Promise<Album> {
  const album = await request<Album>(`${ACCOUNT_BASE}/admin/albums/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
  if (createdAlbums.has(id)) createdAlbums.set(id, album)
  // A version-only PATCH (the Albums page's menu) leaves the other fields as
  // the server already had them, so only full saves are laid over the lists.
  else if (payload.title !== undefined || payload.songs !== undefined) savedAlbums.set(id, album)
  refreshLastAlbums()
  return album
}

export async function adminDeleteAlbum(id: number): Promise<void> {
  await request(`${ACCOUNT_BASE}/admin/albums/${id}/`, { method: 'DELETE' })
  createdAlbums.delete(id)
  savedAlbums.delete(id)
  deletedAlbums.add(id)
  refreshLastAlbums()
}

/** A title no album in `list` has yet: "Title (Copy)", then "(Copy 2)"… */
export function copyTitle(title: string, list: Album[]): string {
  const taken = new Set(list.map((a) => a.title.trim().toLowerCase()))
  const base = title.replace(/\s*\(Copy(?: \d+)?\)$/i, '').trim()
  for (let n = 1; ; n++) {
    const next = n === 1 ? `${base} (Copy)` : `${base} (Copy ${n})`
    if (!taken.has(next.toLowerCase())) return next
  }
}

/** Creates a copy of `album`: same artist, date, type, description, cover and
 *  tracklist, under a "(Copy)" title and filed as a version in the original's
 *  group (so the public grid doesn't list it twice). Play count starts at 0.
 *  `overrides` replace any of those. The copy joins every album list this
 *  session at once, though the public list is cached for 15 minutes. */
export async function duplicateAlbum(album: Album, list: Album[], overrides: Partial<AlbumWritePayload> = {}): Promise<Album> {
  const artistId = album.artist?.id
  if (artistId == null) throw new Error('This album has no artist to copy.')
  const created = await adminCreateAlbum({
    title: copyTitle(album.title, list),
    artist_id: artistId,
    release_date: album.release_date,
    type: album.type ?? '',
    description: album.description ?? '',
    cover_url: album.cover_url ?? '',
    songs: albumTracks(album).map(({ order, path }) => ({ order, path })),
    edition_of: albumGroupId(album),
    ...overrides,
  })
  return created
}
