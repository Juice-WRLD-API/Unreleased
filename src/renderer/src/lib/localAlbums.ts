// Which albums the files on this computer make up, going by their tags and
// folders. Imports nothing but types, so scripts/local-albums.test.cjs can run it.
import type { LibraryTrack } from '../types'

export interface LocalAlbum {
  key: string
  name: string
  artist: string
  year: number | null
  addedAt: number
  tracks: LibraryTrack[]
  coverTrack: LibraryTrack
  /** Songs that name no album, kept together by artist so they aren't lost here. */
  loose: boolean
}

export const UNKNOWN_ARTIST = 'Unknown artist'
const VARIOUS = 'Various artists'

/** Whose page a song is on. */
export const artistOf = (t: LibraryTrack): string => t.albumArtist || t.artist || UNKNOWN_ARTIST

/** Disc by disc, then the way the tracks are numbered, then by name. */
export function byTrackNumber(a: LibraryTrack, b: LibraryTrack): number {
  return (a.discNumber ?? 1) - (b.discNumber ?? 1)
    || (a.trackNumber ?? 999) - (b.trackNumber ?? 999)
    || a.title.localeCompare(b.title, undefined, { numeric: true })
}

const folderOf = (t: LibraryTrack): string => t.filePath.slice(0, Math.max(t.filePath.lastIndexOf('/'), t.filePath.lastIndexOf('\\')))

/** "Juice WRLD feat. Someone" and "Juice WRLD, Someone" are both Juice WRLD's. */
const mainArtist = (artist: string): string => artist.split(/\s*(?:,|;|&|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b)\s+/i)[0].trim() || artist

/** The one an album's songs have in common, when no tag names the album's artist. */
function sharedArtist(tracks: LibraryTrack[]): string {
  const names = new Set(tracks.map((t) => t.artist))
  if (names.size === 1) return tracks[0].artist || UNKNOWN_ARTIST
  const count = new Map<string, number>()
  for (const t of tracks) if (t.artist) count.set(mainArtist(t.artist), (count.get(mainArtist(t.artist)) ?? 0) + 1)
  const [top, n] = [...count].sort((a, b) => b[1] - a[1])[0] ?? [UNKNOWN_ARTIST, 1]
  return n * 2 > tracks.length ? top : VARIOUS
}

/**
 * One album per name and album artist. Many files have no album artist, and
 * then an album with guests on it would fall apart into one per credit: files
 * of the same album in the same folder are held together instead, and named
 * after the artist most of them share.
 */
export function localAlbums(tracks: LibraryTrack[]): LocalAlbum[] {
  const folders = new Map<string, LibraryTrack[]>()
  for (const t of tracks) {
    if (!t.album) continue
    const key = `${t.album}\n${folderOf(t)}`
    const list = folders.get(key)
    if (list) list.push(t)
    else folders.set(key, [t])
  }
  const owner = new Map<LibraryTrack, string>()
  for (const list of folders.values()) {
    const named = new Set(list.filter((t) => t.albumArtist).map((t) => t.albumArtist))
    const rest = list.filter((t) => !t.albumArtist)
    const shared = named.size === 1 ? [...named][0] : rest.length ? sharedArtist(rest) : ''
    for (const t of list) owner.set(t, t.albumArtist || shared)
  }

  const albums = new Map<string, LocalAlbum>()
  for (const t of tracks) {
    const loose = !t.album
    const artist = owner.get(t) ?? artistOf(t)
    const key = loose ? `\n${artist}` : `${t.album}\n${artist}`
    let a = albums.get(key)
    if (!a) {
      a = { key, name: loose ? t.title : t.album, artist, year: t.year, addedAt: 0, tracks: [], coverTrack: t, loose }
      albums.set(key, a)
    } else if (loose) a.name = 'Other songs'
    a.tracks.push(t)
    a.addedAt = Math.max(a.addedAt, t.addedAt || 0)
    a.year ??= t.year
    if ((t.trackNumber === 1 && (t.hasAlbumArt || !a.coverTrack.hasAlbumArt)) || (!a.coverTrack.hasAlbumArt && t.hasAlbumArt)) a.coverTrack = t
  }
  return [...albums.values()]
}

/** The albums on an artist's page: theirs, and the ones they are on. */
export function albumsWith(albums: LocalAlbum[], artist: string): LocalAlbum[] {
  return albums.filter((a) => a.artist === artist || a.tracks.some((t) => artistOf(t) === artist))
}
