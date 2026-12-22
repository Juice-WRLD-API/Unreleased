// Spotify import flow shared by the Library tools dialog and the terminal:
// read tracks (a link through the server, or a CSV on the device), match them
// against the catalogue (lib/spotifyImport), then create one playlist of the
// chosen songs with a single batch add.
import { loadAllSongs, type JWApiSong } from './juicewrldApi'
import * as userApi from './userApi'
import type { PlaylistDetail } from './userApi'
import { matchSpotifyTracks, parseSpotifyCsv, playlistNameFromFile, type MatchResult, type SpotifyPlaylist } from './spotifyImport'
import { useStore } from '../store/useStore'

export async function matchSpotifyPlaylist(playlist: SpotifyPlaylist): Promise<MatchResult<JWApiSong>> {
  const songs = await loadAllSongs()
  return matchSpotifyTracks(playlist.tracks, songs)
}

export function spotifyPlaylistFromCsv(filename: string, text: string): SpotifyPlaylist {
  return { name: playlistNameFromFile(filename), tracks: parseSpotifyCsv(text) }
}

/** Creates the playlist and adds the songs in one batch. */
export async function createImportedPlaylist(name: string, songIds: number[], description?: string): Promise<PlaylistDetail> {
  const clean = name.trim().slice(0, 120) || 'Spotify playlist'
  const made = await userApi.createPlaylist(clean, description ? { description: description.slice(0, 500) } : undefined)
  const detail = songIds.length ? await userApi.addSongsToPlaylist(made.id, songIds) : made
  void useStore.getState().refreshPlaylists()
  return detail
}
