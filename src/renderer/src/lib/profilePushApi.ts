// Combined network layer for the profile-blob PATCH. Song prefs, listening
// plays, and playlist folders each live as their own JSON field on
// /accounts/account/me/ (see preferencesApi.ts and foldersApi.ts for the
// per-field shapes), but they used to be pushed by three independently
// debounced timers - a burst of edits across more than one field (e.g. a
// song skip, which bumps both playcount and listening plays) fired one PATCH
// per field instead of one PATCH total. This is the single combined pusher
// the store's one shared debounce timer calls into instead.
import { routeUrl } from './juicewrldApi'
import { getToken } from './userApi'
import { apiRequest, authHeaders, defaultParseError } from './apiClient'
import { capSongPrefs, serializeSongPref } from './songPrefs'
import type { SongPreference } from './songPrefs'
import { capListeningPlays, LISTENING_PLAYS_PUSH_LIMIT } from './listeningPlays'
import type { ListeningPlayEvent } from './listeningPlays'
import { toServerFolders } from './playlistFolders'
import type { PlaylistFolder } from './playlistFolders'
import type { UserSettings } from './userApi'

// `brief`: nothing here reads the account back, so the server needn't send it.
const ME_URL = routeUrl('/accounts/account/me/?brief=1')
const PLAYS_URL = routeUrl('/accounts/account/me/listening-plays/')

export interface ProfilePushPatch {
  songPrefs?: SongPreference[]
  listeningPlays?: ListeningPlayEvent[]
  folders?: PlaylistFolder[]
  // Whole-object, same as the other three - the caller (useStore's
  // buildUserSettings) is responsible for assembling every known field, not
  // just the one that changed, since a partial object here would read as
  // "cleared" for whichever fields are missing.
  userSettings?: UserSettings
}

/** What the server did with an appended play. `refused`: it answered 4xx
 *  (429 when the play limits are hit). `skipped`: the same song counted too
 *  recently, so it wasn't stored. Neither should be re-sent in the PATCH. */
export type AppendPlayResult = 'added' | 'skipped' | 'refused'

/** Appends one play via the dedicated route, so a credited play costs a
 *  ~50-byte POST instead of re-sending the whole log. Throws only when the
 *  server couldn't be reached or failed (5xx) - the caller then falls back to
 *  the whole-array PATCH, which also carries the row. No-op when signed out. */
export async function appendPlay(event: ListeningPlayEvent): Promise<AppendPlayResult> {
  const token = getToken()
  if (!token) return 'added'
  let status = 0
  try {
    const res = await apiRequest<{ added?: boolean } | undefined>(PLAYS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
      body: JSON.stringify({ song: event.song, played_at: event.played_at }),
      parseError: (r) => { status = r.status; return defaultParseError(r) },
    })
    return res?.added === false ? 'skipped' : 'added'
  } catch (err) {
    if (status >= 400 && status < 500) return 'refused'
    throw err
  }
}

/** Single PATCH carrying whichever of the four profile-blob fields are
 *  dirty. No-op when signed out or when nothing is actually dirty. */
export async function pushProfile(patch: ProfilePushPatch): Promise<void> {
  const token = getToken()
  if (!token) return
  const body: Record<string, unknown> = {}
  // Serialized per row: the blob is replaced wholesale, so trimming fields a
  // row has no value for is a straight cut to a body that's otherwise mostly
  // explicit nulls for playcount-only rows.
  if (patch.songPrefs) body.user_preferences = capSongPrefs(patch.songPrefs).map(serializeSongPref)
  if (patch.listeningPlays) body.listening_plays = capListeningPlays(patch.listeningPlays, LISTENING_PLAYS_PUSH_LIMIT)
  if (patch.folders) body.playlist_folders = toServerFolders(patch.folders)
  if (patch.userSettings) body.user_settings = patch.userSettings
  if (Object.keys(body).length === 0) return
  await apiRequest<unknown>(ME_URL, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify(body),
  })
}
