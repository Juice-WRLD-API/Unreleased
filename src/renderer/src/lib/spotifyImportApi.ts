// Spotify import requests. The server reads a public playlist with its own
// Spotify app key (client credentials), so no Spotify login ever leaves the
// device. Matching is in lib/spotifyImport.ts; the flow (match, review,
// create) in lib/libraryImport.ts. Backend: library/spotify_import.py,
// docs/42-library-import.md.
import { authedRequest, defaultParseError } from './apiClient'
import { routeUrl } from './apiServers'
import { getToken } from './userApi'
import type { SpotifyPlaylist } from './spotifyImport'

const SPOTIFY_URL = `${routeUrl('/library')}/import/spotify/`

/** The server has no Spotify key (501): only the CSV route works. */
export class SpotifyNotConfiguredError extends Error {
  constructor(message = 'Spotify links are not set up on this server. Import a CSV export instead.') {
    super(message)
    this.name = 'SpotifyNotConfiguredError'
  }
}

/** Whether the server can read Spotify links. False on servers without the
 *  endpoint or without a key. */
export async function spotifyLinksAvailable(): Promise<boolean> {
  try {
    const r = await authedRequest<{ available: boolean }>(SPOTIFY_URL, { method: 'GET' }, getToken())
    return !!r?.available
  } catch {
    return false
  }
}

/** A public playlist's tracks. Throws SpotifyNotConfiguredError on 501. */
export async function fetchSpotifyPlaylist(url: string, signal?: AbortSignal): Promise<SpotifyPlaylist> {
  let notConfigured = false
  try {
    return await authedRequest<SpotifyPlaylist>(SPOTIFY_URL, {
      method: 'POST',
      body: JSON.stringify({ url }),
      signal,
      parseError: async (res) => {
        if (res.status === 501) notConfigured = true
        if (res.status === 404 && !notConfigured) {
          const msg = await defaultParseError(res)
          // An older server without the endpoint answers Django's own 404.
          return msg.startsWith('Request failed') ? 'This server has no Spotify import yet. Import a CSV export instead.' : msg
        }
        return defaultParseError(res)
      },
    }, getToken())
  } catch (err) {
    if (notConfigured) throw new SpotifyNotConfiguredError(err instanceof Error ? err.message : undefined)
    throw err
  }
}
