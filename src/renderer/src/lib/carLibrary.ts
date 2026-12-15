// What Android Auto can browse: Recently played, Favorites, every playlist,
// the catalogue by era and 999 FM, built here and saved natively
// (MediaSessionPlugin.setCarLibrary → CarLibrary.java). The car reads the
// saved copy, so it can browse and play even when the app was never opened
// since the phone started; see PlaybackService for who plays what.
//
// The snapshot holds whole Tracks (each once, lists point at them by id), so
// a car pick comes back as Tracks the queue can take as-is.

import { isAndroidApp } from './androidUpdate'
import { RADIO_API_BASE } from './apiServers'
import { eraFullName, listEras, loadEraFullNames } from './eras'
import { peekEraCover } from './eraCovers'
import { loadAllSongs, playlistCoverUrl, resolvePrefCoverUrl, songToTrack, type JWApiSong } from './juicewrldApi'
import { clearNativeCarLibrary, setNativeCarLibrary } from './mediaControl'
import { playlistItemsToTracks } from './playlistItems'
import { loadRecentTracks } from './recentTracks'
import * as userApi from './userApi'
import { useStore } from '../store/useStore'
import type { Track } from '../types'

// A car list longer than this is no use to scroll through while driving, and
// the whole catalogue in one list would only bloat the snapshot.
const MAX_LIST = 500
// The catalogue (~2,700 songs) is refetched for the car at most this often.
const CATALOGUE_TTL = 6 * 60 * 60_000

type CarListKind = 'favorites' | 'recent' | 'playlist' | 'era'

interface CarList {
  id: string
  kind: CarListKind
  title: string
  subtitle: string
  art: string
  ids: string[]
}

export interface CarSnapshot {
  v: 1
  radio: { url: string; title: string; art: string } | null
  tracks: Record<string, Track>
  lists: CarList[]
}

const TRACK_KEYS: (keyof Track)[] = [
  'id', 'path', 'title', 'artist', 'album', 'albumArtist', 'year', 'trackNumber', 'duration', 'genre',
  'hasAlbumArt', 'streamUrl', 'imageUrl', 'era', 'apiTitle', 'apiImageUrl',
]

/** Only the Track fields: queue entries can carry extra state that has no
 *  business in the car or in a file. */
function slim(t: Track): Track {
  const out: Record<string, unknown> = {}
  for (const k of TRACK_KEYS) if (t[k] !== undefined) out[k] = t[k]
  return out as unknown as Track
}

const httpArt = (url: string | null | undefined): string => (url && /^https?:\/\//.test(url) ? url : '')
const songsLabel = (n: number): string => (n === 1 ? '1 song' : `${n} songs`)

let eraCache: { at: number; songs: JWApiSong[] } | null = null

async function catalogue(): Promise<JWApiSong[]> {
  if (eraCache && Date.now() - eraCache.at < CATALOGUE_TTL) return eraCache.songs
  const songs = (await loadAllSongs()).filter((s) => !!s.path)
  eraCache = { at: Date.now(), songs }
  return songs
}

/** Builds the snapshot from what this device and account have. Parts that
 *  fail to load are left out rather than failing the whole thing. */
export async function buildCarLibrary(): Promise<CarSnapshot> {
  const tracks: Record<string, Track> = {}
  const lists: CarList[] = []
  const add = (list: Omit<CarList, 'ids'>, items: Track[]): void => {
    const ids: string[] = []
    const seen = new Set<string>()
    for (const t of items) {
      if (!t?.id || seen.has(t.id) || !(t.streamUrl || t.path)) continue
      seen.add(t.id)
      tracks[t.id] ??= slim(t)
      ids.push(t.id)
      if (ids.length >= MAX_LIST) break
    }
    if (ids.length) lists.push({ ...list, ids })
  }

  add({ id: 'recent', kind: 'recent', title: 'Recently played', subtitle: '', art: '' }, loadRecentTracks())

  if (userApi.getToken()) {
    const favorites = await userApi.getFavorites().catch(() => userApi.peekFavorites() ?? [])
    const favTracks = favorites.filter((f) => f.song).map((f) => userApi.liteSongToTrack(f.song))
    add({ id: 'favorites', kind: 'favorites', title: 'Favorites', subtitle: songsLabel(favTracks.length), art: '' }, favTracks)

    const state = useStore.getState()
    const playlists = state.playlists.length ? state.playlists : userApi.peekCachedPlaylists()
    for (const p of playlists) {
      // The playlists list comes with its items, which seed the detail cache;
      // only a server without include_items needs one request per playlist.
      const detail = userApi.peekPlaylistDetail(p.id) ?? await userApi.getPlaylist(p.id).catch(() => undefined)
      if (!detail || !Array.isArray(detail.items)) continue
      const items = playlistItemsToTracks(detail.items)
      add({
        id: `playlist:${p.id}`, kind: 'playlist', title: p.name || 'Playlist',
        subtitle: songsLabel(items.length), art: httpArt(playlistCoverUrl(p)) || httpArt(items[0]?.imageUrl),
      }, items)
    }
  }

  try {
    const [songs] = await Promise.all([catalogue(), loadEraFullNames().catch(() => {})])
    const byEra = new Map<string, JWApiSong[]>()
    for (const song of songs) {
      const era = song.era?.name
      if (!era) continue
      let bucket = byEra.get(era)
      if (!bucket) byEra.set(era, (bucket = []))
      bucket.push(song)
    }
    const order = listEras().map((e) => e.name).filter((name) => byEra.has(name))
    for (const name of byEra.keys()) if (!order.includes(name)) order.push(name)
    for (const name of order) {
      const eraTracks = (byEra.get(name) ?? []).map(songToTrack)
      const full = eraFullName(name)
      add({
        // '|' separates parts of the car's media ids; keep it out of list ids.
        id: `era:${encodeURIComponent(name)}`, kind: 'era', title: full ?? name,
        subtitle: full && full !== name ? `${name} · ${songsLabel(eraTracks.length)}` : songsLabel(eraTracks.length),
        art: httpArt(resolvePrefCoverUrl(peekEraCover(name))) || httpArt(eraTracks.find((t) => t.imageUrl)?.imageUrl),
      }, eraTracks)
    }
  } catch {
    // Offline with no cached catalogue: the car just has no Eras this time.
  }

  return {
    v: 1,
    radio: { url: `${RADIO_API_BASE.replace(/\/$/, '')}/radio/stream.mp3`, title: '999 FM', art: '' },
    tracks,
    lists,
  }
}

let lastSent = ''
let syncing: Promise<CarSyncResult> | null = null
let queued = false

export interface CarSyncResult { lists: number; tracks: number; bytes: number; changed: boolean }

/** Builds the snapshot and saves it for the car when it changed. Concurrent
 *  calls share one run, plus one more afterwards if any came in meanwhile. */
export function syncCarLibrary(): Promise<CarSyncResult> {
  if (syncing) {
    queued = true
    return syncing
  }
  syncing = (async () => {
    try {
      const snap = await buildCarLibrary()
      const json = JSON.stringify(snap)
      const changed = json !== lastSent
      if (changed) {
        await setNativeCarLibrary(json)
        lastSent = json
      }
      return { lists: snap.lists.length, tracks: Object.keys(snap.tracks).length, bytes: json.length, changed }
    } finally {
      syncing = null
      if (queued) {
        queued = false
        void syncCarLibrary().catch(() => {})
      }
    }
  })()
  return syncing
}

/** Signing out: nothing of the old account stays in the car. */
export async function resetCarLibrary(): Promise<void> {
  lastSent = ''
  await clearNativeCarLibrary()
}

let timer: ReturnType<typeof setTimeout> | null = null

/** Keeps the car's copy current: first a while after launch (startup
 *  requests come first), then shortly after the library changes. */
export function startCarLibrarySync(): () => void {
  if (!isAndroidApp()) return () => {}
  const schedule = (ms: number): void => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { timer = null; void syncCarLibrary().catch(() => {}) }, ms)
  }
  schedule(8000)
  let prev = useStore.getState()
  const unsubscribe = useStore.subscribe((s) => {
    const before = prev
    prev = s
    if ((before.account?.id ?? null) !== (s.account?.id ?? null)) {
      if (before.account && !s.account) void resetCarLibrary().finally(() => schedule(1000))
      else schedule(3000)
      return
    }
    if (s.playlists !== before.playlists || s.likedTrackIds !== before.likedTrackIds || s.recentTracksRev !== before.recentTracksRev) {
      schedule(5000)
    }
  })
  return () => {
    unsubscribe()
    if (timer) { clearTimeout(timer); timer = null }
  }
}
