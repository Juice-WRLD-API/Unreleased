// Library backup: liked songs, playlists (with their folders), device
// playlists and song prefs in one JSON file, and importing one back as a
// merge. Nothing here is a new endpoint: export reads what the store and
// the playlist endpoints already hold, import goes through the usual
// favorites / playlist / prefs writes.
//
// Import rules (merge, never replace):
// - likes are added; nothing is unliked;
// - a playlist whose name is taken is skipped when it already holds every
//   entry of the backed-up one, otherwise created as "<name> (imported)";
// - donor and local entries never go into a public playlist (they'd only
//   play for you), and a donor file someone else uploaded is refused by the
//   server, so both count as skipped;
// - folders are matched by name; only playlists the import created, or ones
//   in no folder yet, are moved into them;
// - prefs fill only fields that are empty here (play counts take the larger).
//
// Signed out, likes, prefs, folders and device playlists still work (they
// live in local storage); synced playlists need an account.
import * as userApi from './userApi'
import type { PlaylistEntryInput, PlaylistDetail, PlaylistSummary } from './userApi'
import { playlistItemToEntry, isPrivateEntry } from './playlistItems'
import { folderOfPlaylist, playlistKey } from './playlistFolders'
import { emptySongPref, isEmptySongPref } from './songPrefs'
import type { SongPreference, SongPrefMap } from './songPrefs'
import { ls } from './persist'
import { useStore } from '../store/useStore'

export const BACKUP_FORMAT = 'unreleased-library'
export const BACKUP_VERSION = 1

/** A playlist entry exactly as the playlist items endpoint takes it. */
export type BackupEntry = PlaylistEntryInput

export interface BackupPlaylist {
  /** Its key in this backup's `folders` ("api:<id>" at export time). */
  key: string
  name: string
  description: string | null
  is_public: boolean
  folder: string | null
  items: BackupEntry[]
}

/** A device playlist: Library track ids, meaningful only on the device that
 *  scanned those files. */
export interface BackupDevicePlaylist {
  key: string
  name: string
  folder: string | null
  track_ids: string[]
}

export interface LibraryBackup {
  format: typeof BACKUP_FORMAT
  version: number
  exported_at: string
  /** Liked catalogue songs, by internal song id. */
  liked: number[]
  playlists: BackupPlaylist[]
  device_playlists: BackupDevicePlaylist[]
  folders: { name: string; playlists: string[] }[]
  prefs: SongPreference[]
}

export interface ImportSummary {
  likesAdded: number
  likesFailed: number
  playlistsCreated: number
  playlistsAlreadyHere: number
  /** Synced playlists left out because nobody is signed in. */
  playlistsNeedAccount: number
  entriesSkipped: number
  devicePlaylistsCreated: number
  foldersCreated: number
  prefsFilled: number
}

export type BackupProgress = (message: string) => void

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

function playlistDetail(id: number): Promise<PlaylistDetail> {
  const cached = userApi.peekPlaylistDetail(id)
  return cached ? Promise.resolve(cached) : userApi.getPlaylist(id)
}

/** The synced playlists the account owns (collaborations on someone else's
 *  playlist stay theirs and aren't backed up). */
async function ownedPlaylists(): Promise<PlaylistSummary[]> {
  if (!userApi.getToken()) return []
  const list = await userApi.getPlaylists()
  return list.filter((p) => userApi.ownsPlaylist(p))
}

function entryKey(e: BackupEntry): string {
  switch (e.source) {
    case 'comp': return `comp:${e.channel ?? ''}:${e.path}`
    case 'donor': return `donor:${e.file_id}`
    case 'local': return `local:${e.local_id}`
    default: return `song:${e.song_id}`
  }
}

export async function exportLibrary(onProgress?: BackupProgress): Promise<LibraryBackup> {
  const state = useStore.getState()
  const liked = state.likedTrackIds
    .map((id) => userApi.trackIdToSongId(id))
    .filter((n): n is number => n != null)
  const folders = state.playlistFolders

  onProgress?.('Reading playlists…')
  const owned = await ownedPlaylists()
  let read = 0
  const details = await mapLimit(owned, 4, async (p) => {
    const d = await playlistDetail(p.id)
    read++
    onProgress?.(`Reading playlists… ${read} / ${owned.length}`)
    return d
  })
  const playlists: BackupPlaylist[] = details.map((d) => {
    const key = playlistKey('api', d.id)
    return {
      key,
      name: d.name,
      description: d.description ?? null,
      is_public: !!d.is_public,
      folder: folderOfPlaylist(folders, key)?.name ?? null,
      items: d.items.map(playlistItemToEntry).filter((e): e is BackupEntry => e != null)
        .map((e) => ('song_id' in e ? { source: 'song' as const, song_id: e.song_id } : e)),
    }
  })
  const devicePlaylists: BackupDevicePlaylist[] = (state.localPlaylists ?? []).map((p) => {
    const key = playlistKey('local', p.id)
    return { key, name: p.name, folder: folderOfPlaylist(folders, key)?.name ?? null, track_ids: [...p.trackIds] }
  })
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exported_at: new Date().toISOString(),
    liked: [...new Set(liked)],
    playlists,
    device_playlists: devicePlaylists,
    folders: folders.map((f) => ({ name: f.name, playlists: [...f.playlistKeys] })),
    prefs: Object.values(state.songPrefs).filter((p) => !isEmptySongPref(p)),
  }
}

export function backupFilename(date = new Date()): string {
  return `unreleased-library-${date.toISOString().slice(0, 10)}.json`
}

export function backupCounts(b: LibraryBackup): string {
  const n = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`
  const parts = [n(b.liked.length, 'liked song'), n(b.playlists.length, 'playlist')]
  if (b.device_playlists.length) parts.push(n(b.device_playlists.length, 'device playlist'))
  if (b.folders.length) parts.push(n(b.folders.length, 'folder'))
  if (b.prefs.length) parts.push(n(b.prefs.length, 'song pref'))
  return parts.join(', ')
}

const asArray = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

/** Reads a backup file's text. Throws with a plain message when it isn't one. */
export function parseLibraryBackup(text: string): LibraryBackup {
  let raw: Record<string, unknown>
  try { raw = JSON.parse(text) } catch { throw new Error('That file is not a library backup (not JSON).') }
  if (!raw || typeof raw !== 'object' || raw.format !== BACKUP_FORMAT) {
    throw new Error('That file is not an Unreleased library backup.')
  }
  if (typeof raw.version !== 'number' || raw.version > BACKUP_VERSION) {
    throw new Error('That backup was made by a newer version of the app. Update first.')
  }
  const str = (v: unknown): string => (typeof v === 'string' ? v : '')
  return {
    format: BACKUP_FORMAT,
    version: raw.version,
    exported_at: str(raw.exported_at),
    liked: asArray<unknown>(raw.liked).filter((n): n is number => Number.isInteger(n) && (n as number) > 0),
    playlists: asArray<Record<string, unknown>>(raw.playlists)
      .filter((p) => p && typeof p.name === 'string' && p.name.trim())
      .map((p, i) => ({
        key: str(p.key) || `api:import-${i}`,
        name: str(p.name).trim(),
        description: typeof p.description === 'string' ? p.description : null,
        is_public: p.is_public === true,
        folder: typeof p.folder === 'string' && p.folder.trim() ? p.folder.trim() : null,
        items: asArray<BackupEntry>(p.items).filter(validEntry),
      })),
    device_playlists: asArray<Record<string, unknown>>(raw.device_playlists)
      .filter((p) => p && typeof p.name === 'string' && p.name.trim())
      .map((p, i) => ({
        key: str(p.key) || `local:import-${i}`,
        name: str(p.name).trim(),
        folder: typeof p.folder === 'string' && p.folder.trim() ? p.folder.trim() : null,
        track_ids: asArray<unknown>(p.track_ids).filter((t): t is string => typeof t === 'string'),
      })),
    folders: asArray<Record<string, unknown>>(raw.folders)
      .filter((f) => f && typeof f.name === 'string' && f.name.trim())
      .map((f) => ({ name: str(f.name).trim(), playlists: asArray<unknown>(f.playlists).filter((k): k is string => typeof k === 'string') })),
    prefs: asArray<Record<string, unknown>>(raw.prefs)
      .filter((p) => p && Number.isInteger(p.song) && (p.song as number) > 0)
      .map((p) => ({
        ...emptySongPref(p.song as number),
        name: typeof p.name === 'string' && p.name ? p.name : null,
        cover_url: typeof p.cover_url === 'string' && p.cover_url ? p.cover_url : null,
        default_version: typeof p.default_version === 'string' && p.default_version ? p.default_version : null,
        excluded_versions: asArray<unknown>(p.excluded_versions).filter((v): v is string => typeof v === 'string'),
        playcount: Number.isFinite(p.playcount) ? Math.max(0, Math.floor(p.playcount as number)) : 0,
      })),
  }
}

function validEntry(e: BackupEntry): boolean {
  if (!e || typeof e !== 'object') return false
  switch (e.source) {
    case 'comp': return typeof e.path === 'string' && !!e.path
    case 'donor': return typeof e.file_id === 'string' && !!e.file_id
    case 'local': return typeof e.local_id === 'string' && !!e.local_id
    default: return Number.isInteger((e as { song_id?: unknown }).song_id)
  }
}

function freeName(full: string, taken: Set<string>): string {
  // Playlist names stop at 120 characters on the server.
  const name = full.slice(0, 100).trim()
  let candidate = `${name} (imported)`
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${name} (imported ${n})`
  return candidate
}

/** Adds entries in their order: runs of songs go up as one batch each,
 *  files one at a time. Resolves to how many were refused. */
async function addEntriesInOrder(playlistId: number, entries: BackupEntry[]): Promise<number> {
  let failed = 0
  let run: number[] = []
  const flush = async (): Promise<void> => {
    if (!run.length) return
    const ids = run
    run = []
    try { await userApi.addSongsToPlaylist(playlistId, ids) } catch { failed += ids.length }
  }
  for (const e of entries) {
    if (e.source === undefined || e.source === 'song') { run.push((e as { song_id: number }).song_id); continue }
    await flush()
    try { await userApi.addPlaylistEntry(playlistId, e) } catch { failed++ }
  }
  await flush()
  return failed
}

export async function importLibrary(backup: LibraryBackup, onProgress?: BackupProgress): Promise<ImportSummary> {
  const store = useStore.getState
  const signedIn = !!userApi.getToken() && !!store().account
  const summary: ImportSummary = {
    likesAdded: 0, likesFailed: 0, playlistsCreated: 0, playlistsAlreadyHere: 0, playlistsNeedAccount: 0,
    entriesSkipped: 0, devicePlaylistsCreated: 0, foldersCreated: 0, prefsFilled: 0,
  }

  // ── Likes ──
  const liked = new Set(store().likedTrackIds)
  const newLikes = backup.liked.filter((id) => !liked.has(`jw-${id}`))
  if (newLikes.length) {
    let ok = new Set(newLikes)
    if (signedIn) {
      onProgress?.(`Adding liked songs… 0 / ${newLikes.length}`)
      const liked = await userApi.addFavorites(newLikes, (done) => onProgress?.(`Adding liked songs… ${done} / ${newLikes.length}`))
        .catch(() => [] as number[])
      ok = new Set(liked)
    }
    const added = newLikes.filter((id) => ok.has(id)).map((id) => `jw-${id}`)
    summary.likesAdded = added.length
    summary.likesFailed = newLikes.length - added.length
    if (added.length) {
      const next = [...store().likedTrackIds.filter((id) => !added.includes(id)), ...added]
      useStore.setState({ likedTrackIds: next })
      ls.set('likedTrackIds', next)
    }
  }

  // Backup key -> key here, for folders.
  const keyMap = new Map<string, { key: string; created: boolean }>()

  // ── Synced playlists ──
  if (backup.playlists.length && !signedIn) summary.playlistsNeedAccount = backup.playlists.length
  if (backup.playlists.length && signedIn) {
    onProgress?.('Creating playlists…')
    const existing = await userApi.getPlaylists()
    const taken = new Set(existing.map((p) => p.name.toLowerCase()))
    let i = 0
    for (const p of backup.playlists) {
      i++
      onProgress?.(`Creating playlists… ${i} / ${backup.playlists.length}`)
      const entries = p.is_public ? p.items.filter((e) => !isPrivateEntry(e)) : p.items
      summary.entriesSkipped += p.items.length - entries.length
      let name = p.name
      const same = existing.find((x) => x.name.toLowerCase() === p.name.toLowerCase() && userApi.ownsPlaylist(x))
      if (same) {
        const detail = await playlistDetail(same.id).catch(() => null)
        const have = new Set((detail?.items ?? []).map(playlistItemToEntry).filter((e): e is BackupEntry => e != null)
          .map((e) => entryKey('song_id' in e ? { source: 'song', song_id: e.song_id } : e)))
        if (detail && entries.every((e) => have.has(entryKey(e)))) {
          summary.playlistsAlreadyHere++
          keyMap.set(p.key, { key: playlistKey('api', same.id), created: false })
          continue
        }
      }
      if (taken.has(name.toLowerCase())) name = freeName(p.name, taken)
      try {
        const made = await userApi.createPlaylist(name, { description: p.description, is_public: p.is_public })
        taken.add(name.toLowerCase())
        summary.playlistsCreated++
        summary.entriesSkipped += await addEntriesInOrder(made.id, entries)
        keyMap.set(p.key, { key: playlistKey('api', made.id), created: true })
      } catch {
        summary.entriesSkipped += entries.length
      }
    }
    await store().refreshPlaylists()
  }

  // ── Device playlists ──
  if (backup.device_playlists.length) {
    // The comparison below needs the playlists already saved on this device.
    await store().loadLibrary()
    const activeBefore = store().activeLocalPlaylistId
    for (const p of backup.device_playlists) {
      const locals = store().localPlaylists
      const same = locals.find((x) => x.name.toLowerCase() === p.name.toLowerCase())
      if (same && p.track_ids.every((t) => same.trackIds.includes(t))) {
        keyMap.set(p.key, { key: playlistKey('local', same.id), created: false })
        continue
      }
      const name = same ? freeName(p.name, new Set(locals.map((x) => x.name.toLowerCase()))) : p.name
      store().createLocalPlaylist(name)
      const id = store().activeLocalPlaylistId
      if (!id) continue
      store().reorderLocalPlaylist(id, p.track_ids)
      summary.devicePlaylistsCreated++
      keyMap.set(p.key, { key: playlistKey('local', id), created: true })
    }
    useStore.setState({ activeLocalPlaylistId: activeBefore })
  }

  // ── Folders ──
  const folderNames = new Map<string, string[]>()
  for (const f of backup.folders) folderNames.set(f.name, [...f.playlists])
  // A playlist may name its folder without the folder list carrying it.
  for (const p of [...backup.playlists, ...backup.device_playlists]) {
    if (!p.folder) continue
    const list = folderNames.get(p.folder) ?? []
    if (!list.includes(p.key)) list.push(p.key)
    folderNames.set(p.folder, list)
  }
  for (const [name, keys] of folderNames) {
    const folders = store().playlistFolders
    const inAFolder = new Set(folders.flatMap((f) => f.playlistKeys))
    const moving = keys
      .map((k) => keyMap.get(k))
      .filter((m): m is { key: string; created: boolean } => !!m && (m.created || !inAFolder.has(m.key)))
      .map((m) => m.key)
    const folder = folders.find((f) => f.name.toLowerCase() === name.toLowerCase())
    if (folder) {
      if (moving.length) store().movePlaylistsToFolder(moving, folder.id)
    } else if (moving.length || !keys.length) {
      // A folder whose playlists all stayed elsewhere isn't recreated empty.
      if (store().createFolder(name, moving)) summary.foldersCreated++
    }
  }

  // ── Song prefs ──
  if (backup.prefs.length) {
    const current = store().songPrefs
    const next: SongPrefMap = { ...current }
    for (const b of backup.prefs) {
      const cur = current[b.song] ?? emptySongPref(b.song)
      const row: SongPreference = {
        ...cur,
        name: cur.name || b.name,
        cover_url: cur.cover_url || b.cover_url,
        default_version: cur.default_version || b.default_version,
        excluded_versions: cur.excluded_versions.length ? cur.excluded_versions : b.excluded_versions,
        playcount: Math.max(cur.playcount, b.playcount),
      }
      if (JSON.stringify(row) !== JSON.stringify(cur)) {
        next[b.song] = row
        summary.prefsFilled++
      }
    }
    if (summary.prefsFilled) {
      store()._setSongPrefs(next)
      store()._scheduleProfilePush(['songPrefs'])
    }
  }

  return summary
}

export function importSummaryText(s: ImportSummary): string {
  const parts: string[] = []
  const n = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`
  if (s.likesAdded) parts.push(`${n(s.likesAdded, 'like')} added`)
  if (s.playlistsCreated) parts.push(`${n(s.playlistsCreated, 'playlist')} created`)
  if (s.devicePlaylistsCreated) parts.push(`${n(s.devicePlaylistsCreated, 'device playlist')} created`)
  if (s.foldersCreated) parts.push(`${n(s.foldersCreated, 'folder')} created`)
  if (s.prefsFilled) parts.push(`${n(s.prefsFilled, 'song pref')} filled in`)
  if (s.playlistsAlreadyHere) parts.push(`${n(s.playlistsAlreadyHere, 'playlist')} already here`)
  if (s.entriesSkipped) parts.push(`${n(s.entriesSkipped, 'entry', 'entries')} skipped`)
  if (s.likesFailed) parts.push(`${n(s.likesFailed, 'like')} failed`)
  if (s.playlistsNeedAccount) parts.push(`sign in to restore ${n(s.playlistsNeedAccount, 'playlist')}`)
  return parts.length ? parts.join(', ') : 'Everything in the backup is already here'
}
