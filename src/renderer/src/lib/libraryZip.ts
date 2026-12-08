// "Download everything": one ZIP of the liked songs and the playlists, one
// folder each ("Liked songs/", "<playlist>/"), files named "Artist - Title.ext".
// Songs with no audio (unsurfaced, metadata-only rows) go in as a small .txt
// with the song's facts instead. Built on lib/clientZip, which streams to disk
// (or through the service worker) and tracks progress and cancel in the
// Downloads panel.
//
// Two steps for the same reason as clientZip: buildLibraryZipPlan() first
// (so the UI can show the count and a size estimate), then, from the click,
// openZipTarget() before any await and saveLibraryZip().
import { loadAllSongs, buildStreamUrl, type JWApiSong } from './juicewrldApi'
import * as userApi from './userApi'
import type { PlaylistDetail, PlaylistItemEntry } from './userApi'
import { openZipTarget, saveItems, type ZipItem, type ZipProgress, type ZipResult, type ZipTarget } from './clientZip'
import { lengthSeconds } from './spotifyImport'
import { trackShareUrl } from './platform'
import { useStore } from '../store/useStore'

export const LIBRARY_ZIP_NAME = 'Unreleased library'

export interface LibraryZipFolder {
  name: string
  audio: number
  info: number
  /** Entries that can't go in a ZIP: donor files (need the owner's sign-in)
   *  and device files (already on that device). */
  skipped: number
}

export interface LibraryZipPlan {
  items: ZipItem[]
  folders: LibraryZipFolder[]
  audioCount: number
  infoCount: number
  skipped: number
  /** Rough, from each song's length and file type; null when nothing has a length. */
  estimatedBytes: number | null
}

// File names can't hold these on Windows; folders get the same treatment.
const cleanName = (s: string): string => s.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '')

const extOf = (path: string): string => {
  const m = /\.([a-z0-9]{1,5})$/i.exec(path)
  return m ? m[1].toLowerCase() : 'mp3'
}

// Typical bitrates in kbps per container, for the size estimate only.
const KBPS: Record<string, number> = { mp3: 320, m4a: 256, aac: 256, ogg: 256, opus: 160, flac: 1000, wav: 1411, aif: 1411, aiff: 1411 }

function estimateBytes(song: JWApiSong): number | null {
  const secs = lengthSeconds(song.length)
  if (!secs) return null
  const listed = /(\d{2,4})\s*kbps/i.exec(song.bitrate ?? '')
  const kbps = listed ? Number(listed[1]) : KBPS[extOf(song.path)] ?? 320
  return Math.round((secs * kbps * 1000) / 8)
}

function artistOf(song: JWApiSong): string {
  const credited = (song.credited_artists ?? '').trim()
  return cleanName(credited && credited.length <= 80 ? credited : 'Juice WRLD') || 'Juice WRLD'
}

/** "Artist - Title" for a catalogue song. */
export function songFileStem(song: JWApiSong): string {
  return `${artistOf(song)} - ${cleanName(song.name) || `Song ${song.id}`}`
}

/** The facts .txt for a song with no audio. */
export function songInfoText(song: JWApiSong): string {
  const lines: string[] = [song.name, '']
  const add = (label: string, value: string | null | undefined): void => {
    const v = (value ?? '').trim()
    if (!v) return
    if (v.includes('\n')) lines.push(`${label}:`, ...v.split('\n').map((l) => `  ${l.trim()}`).filter((l) => l.trim()))
    else lines.push(`${label}: ${v}`)
  }
  add('Era', song.era?.name)
  add('Category', song.category.replace('_', ' '))
  add('Also known as', (song.track_titles ?? []).filter((t) => t && t !== song.name).join(', '))
  add('Artists', song.credited_artists)
  add('Producers', song.producers)
  add('Engineers', song.engineers)
  add('Recorded', song.record_dates)
  add('Recording locations', song.recording_locations)
  add('Length', song.length)
  add('Preview date', song.preview_date)
  add('Leaked', song.date_leaked)
  add('Leak type', song.leak_type)
  add('Released', song.release_date)
  add('Dates', song.dates)
  add('File names', song.file_names)
  add('Notes', song.additional_information)
  lines.push('', 'No audio has surfaced for this song.', trackShareUrl(song.id), '')
  return lines.join('\r\n')
}

function songItem(folder: string, song: JWApiSong): { item: ZipItem; bytes: number | null; info: boolean } {
  const stem = songFileStem(song)
  if (!song.path) {
    return {
      item: { name: `${folder}/${stem}.txt`, url: '', blob: new Blob([songInfoText(song)], { type: 'text/plain' }) },
      bytes: 0,
      info: true,
    }
  }
  return {
    item: {
      name: `${folder}/${stem}.${extOf(song.path)}`,
      url: buildStreamUrl(song.path),
      // Catalogue songs live in the primary channel, which the CDN mirrors.
      cdnPath: song.path,
      songId: song.id,
    },
    bytes: estimateBytes(song),
    info: false,
  }
}

function compItem(folder: string, entry: PlaylistItemEntry): ZipItem | null {
  if (!entry.filepath) return null
  const base = entry.filepath.split('/').pop() || entry.filepath
  const ext = extOf(base)
  const title = cleanName((entry.title || base).replace(/\.[a-z0-9]{1,5}$/i, '')) || 'File'
  return { name: `${folder}/${title}.${ext}`, url: buildStreamUrl(entry.filepath, entry.channel ?? undefined) }
}

function uniqueFolder(name: string, taken: Set<string>): string {
  const base = cleanName(name) || 'Playlist'
  let out = base
  for (let n = 2; taken.has(out.toLowerCase()); n++) out = `${base} (${n})`
  taken.add(out.toLowerCase())
  return out
}

/** Everything that would go in the ZIP. Reads the catalogue (cached) and
 *  every playlist the account can see. */
export async function buildLibraryZipPlan(onProgress?: (message: string) => void): Promise<LibraryZipPlan> {
  onProgress?.('Reading the catalogue…')
  const songs = await loadAllSongs()
  const byId = new Map(songs.map((s) => [s.id, s]))
  const state = useStore.getState()
  const taken = new Set<string>()
  const items: ZipItem[] = []
  const folders: LibraryZipFolder[] = []
  let estimate = 0
  let anyLength = false

  const addSongs = (folder: LibraryZipFolder, list: JWApiSong[]): void => {
    const seen = new Set<number>()
    for (const song of list) {
      if (seen.has(song.id)) continue
      seen.add(song.id)
      const { item, bytes, info } = songItem(folder.name, song)
      items.push(item)
      if (info) folder.info++
      else folder.audio++
      if (bytes != null) { estimate += bytes; if (!info) anyLength = true }
    }
  }

  const liked = state.likedTrackIds
    .map((id) => userApi.trackIdToSongId(id))
    .map((id) => (id == null ? undefined : byId.get(id)))
    .filter((s): s is JWApiSong => !!s)
  if (liked.length) {
    const folder: LibraryZipFolder = { name: uniqueFolder('Liked songs', taken), audio: 0, info: 0, skipped: 0 }
    addSongs(folder, liked)
    folders.push(folder)
  }

  if (userApi.getToken()) {
    const playlists = await userApi.getPlaylists()
    let read = 0
    for (const p of playlists) {
      read++
      onProgress?.(`Reading playlists… ${read} / ${playlists.length}`)
      let detail: PlaylistDetail
      try {
        detail = userApi.peekPlaylistDetail(p.id) ?? await userApi.getPlaylist(p.id)
      } catch {
        continue
      }
      const folder: LibraryZipFolder = { name: uniqueFolder(detail.name, taken), audio: 0, info: 0, skipped: 0 }
      const inOrder: JWApiSong[] = []
      const flush = (): void => { addSongs(folder, inOrder.splice(0)) }
      for (const entry of detail.items) {
        const source = entry.source ?? 'song'
        if (source === 'song') {
          const song = entry.song ? byId.get(entry.song.id) : undefined
          if (song) inOrder.push(song)
          else folder.skipped++
        } else if (source === 'comp') {
          flush()
          const item = compItem(folder.name, entry)
          if (item) { items.push(item); folder.audio++ } else folder.skipped++
        } else {
          folder.skipped++
        }
      }
      flush()
      if (folder.audio || folder.info || folder.skipped) folders.push(folder)
    }
  }

  return {
    items,
    folders,
    audioCount: folders.reduce((n, f) => n + f.audio, 0),
    infoCount: folders.reduce((n, f) => n + f.info, 0),
    skipped: folders.reduce((n, f) => n + f.skipped, 0),
    estimatedBytes: anyLength ? estimate : null,
  }
}

/** Opens where the ZIP goes. Call first thing in the click handler, before
 *  any await (the save dialog needs the click's user activation). */
export function openLibraryZipTarget(): Promise<ZipTarget | null> {
  return openZipTarget(LIBRARY_ZIP_NAME)
}

export function saveLibraryZip(target: ZipTarget, plan: LibraryZipPlan, onProgress?: (p: ZipProgress) => void): Promise<ZipResult> {
  return saveItems(target, plan.items, onProgress)
}
