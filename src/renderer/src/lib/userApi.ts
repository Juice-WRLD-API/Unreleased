import { coverTiles } from './coverTiles'
import { Track, ViewType, DonorPlaylist } from '../types'
import { routeUrl, buildStreamUrl, buildImageUrl, buildCoverArtUrl, parseDuration, overrideCoverUrl, resolveSessionEditSource, fileStem } from './juicewrldApi'
import { isSessionEditPlaceholder } from './sessionEditLinksMirror'
import type { SessionLinkRow } from './sessionEditOverrides'
import type { JWApiSong } from './juicewrldApi'
import { peekSongPref } from './songPrefs'
import type { WireSongPreference } from './songPrefs'
import type { ListeningPlayEvent } from './listeningPlays'
import type { ServerPlaylistFolder } from './playlistFolders'
import { ApiError, apiRequest, authedRequest, authHeaders, cacheDelete, defaultParseError } from './apiClient'
import { IS_NATIVE_APP, shareOrigin } from './platform'
import type { ApiRequestOptions } from './apiClient'
import { cacheGet, cacheHas, cacheSet } from './apiCache'
import { getPlaylistRecord as getOfflinePlaylistRecord, getPlaylistRecords as getOfflinePlaylistRecords } from './offlineStore'
import type { Skin } from './skins'
import type { GifResult } from './gifApi'
import type { TierlistSummary } from './tierlistApi'
import type { AudioFx, EqPreset } from './audioEffects'

const ACCOUNT_BASE = routeUrl('/accounts')
const LIBRARY_BASE = routeUrl('/library')
const ME_URL = `${ACCOUNT_BASE}/account/me/`
const PLAYLISTS_URL = `${LIBRARY_BASE}/playlists/?omit_cover_image=true&include_items=true`
// What getPlaylists actually asks for: collaborative=1 adds the playlists the
// account collaborates on. The cache stays under PLAYLISTS_URL so copies saved
// before collaborators existed still paint the first launch.
const PLAYLISTS_FETCH_URL = `${PLAYLISTS_URL}&collaborative=1`
const FAVORITES_URL = `${LIBRARY_BASE}/favorites/`
const TOKEN_KEY = 'unreleased:authToken'

export interface AccountUser {
  id: number
  display_name: string
  discord_id: string
  discord_username: string
  // The account's actual login handle, set on every account (auto-generated
  // for Discord signups, chosen at signup for username/password accounts -
  // see Username + Password Auth docs). discord_username is empty for the
  // latter, so this is the fallback wherever a handle must never be blank.
  username?: string
  // false while `username` is still the `discord_<id>` placeholder. Optional:
  // older servers and cached profiles omit these sign-in fields.
  username_chosen?: boolean
  has_password?: boolean
  username_changed_at?: string | null
  // When the next rename is allowed; null when it is allowed now.
  username_next_change_at?: string | null
  discord_avatar: string
  avatar?: string
  bio?: string
  public_play_history?: boolean
  public_playlists?: boolean
  public_now_playing?: boolean
  // Trusted accounts only: kept off the Community page's contributors board
  // and pending-edit author lines. Older servers omit it.
  hidden_from_community?: boolean
  now_playing?: NowPlayingState | Record<string, never>
  // Retired roles. The server reports both true for anyone who can propose
  // (for older app versions); gate on canPropose()/isTrusted() instead.
  is_editor: boolean
  is_contributor: boolean
  // Anyone signed in and not blocked can propose edits; only trusted accounts
  // (managers anywhere, administrators) review them. Older servers and cached
  // profiles omit these, so read them through canPropose()/isTrusted().
  can_propose?: boolean
  is_trusted?: boolean
  proposals_blocked?: boolean
  proposals_blocked_reason?: string
  // Optional: the API only started returning this with the manager role, so
  // older responses and anything replayed from cache simply omit it.
  // The UI calls it "Trusted".
  is_manager?: boolean
  // Grants News write access (create/edit-own/delete-own posts) - separate
  // from is_editor. Admins can write News regardless of this flag.
  is_news?: boolean
  // Artist: uploads cover art straight into `Cover Arts/<artist_folder>/` in
  // the community channel (lib/artistCoversApi). Admin-granted; not implied by
  // administrator. Older servers omit both.
  is_artist?: boolean
  artist_folder?: string
  // Donor priority (see docs/content.tsx "Donor Priority API") - admin-granted
  // only, never PATCHable. donor_since is null while is_donor is false.
  is_donor?: boolean
  donor_since?: string | null
  is_administrator: boolean
  otp_enabled: boolean
  // JSON blobs stored on the profile and PATCHable through this same route -
  // per-song preferences and playlist folders (see lib/preferencesApi and
  // lib/foldersApi). Optional so cached/older responses stay assignable.
  // Rows arrive as stored: fields a row carries no value for are absent
  // rather than null (see songPrefs' WireSongPreference/normalizeSongPref).
  user_preferences?: WireSongPreference[]
  // Most rows a `user_preferences` PATCH may carry; older servers omit it.
  preferences_limit?: number
  listening_plays?: ListeningPlayEvent[]
  playlist_folders?: ServerPlaylistFolder[]
  // Channel ids the user follows for news notifications (see lib/newsNotifications).
  news_subscriptions?: string[]
  memberships?: ChannelMembership[]
  // Free-form JSON settings blob, PATCHable whole-object through this same
  // route (see updateUserSettings). Distinct from `user_preferences` above,
  // which is the per-song overrides array - this one holds account-level
  // settings that should follow the user across devices.
  user_settings?: UserSettings
}

/** Account-level settings synced through the `user_settings` blob. Extend
 *  this as more settings need to follow the user across devices - it's
 *  stored whole-object (see updateUserSettings), so every push has to carry
 *  every field the caller knows about, not just the one that changed, or an
 *  omitted field reads to the account as "cleared" on the next device. */
export interface UserSettings {
  /** Account ids of users whose messages this user has muted in chat. */
  muted_user_ids?: number[]
  /** Active theme/skin id. */
  theme?: string
  /** Set once this account has been moved to the WRLD skin (the one-time
   *  switch in useStore's `initialTheme`), so another device doesn't move it
   *  again over a skin picked since. */
  wrld_skin_applied?: boolean

  // ── Appearance ──────────────────────────────────────────────────────────
  custom_skins?: Skin[]
  /** Donor cloud-file playlists (see types DonorPlaylist). */
  donor_playlists?: DonorPlaylist[]
  accent_color?: string
  app_text_scale?: number
  app_font?: string
  lyrics_font?: string
  lyrics_scale?: number
  lyrics_align?: 'left' | 'center'
  lyrics_blur?: boolean
  lyrics_blur_amount?: number
  lyrics_color_active?: string | null
  lyrics_color_inactive?: string | null
  lyrics_override?: boolean
  full_era_names?: boolean
  gradients_enabled?: boolean
  surface_gradients_enabled?: boolean
  wrld_theme_background?: boolean
  playlist_hero_enabled_dark?: boolean
  playlist_hero_enabled_light?: boolean
  sidebar_position?: string
  nav_style?: string
  auto_hide_nav?: boolean
  auto_hide_nav_zone?: number

  // ── Navigation/layout ───────────────────────────────────────────────────
  nav_order?: ViewType[]
  nav_visibility?: Record<string, boolean>
  side_nav_hidden?: Record<string, boolean>
  nav_control_order?: string[]
  nav_control_visibility?: Record<string, boolean>
  home_section_visibility?: Record<string, boolean>

  // ── Playback preferences ───────────────────────────────────────────────
  playback_speed?: number
  crossfade_enabled?: boolean
  crossfade_duration?: number
  pause_fade_enabled?: boolean
  prefer_og_version?: boolean
  rotate_suggested_covers?: boolean
  rate_prompts?: boolean
  /** Era name → cover pointer (URL or storage path) replacing that era's
   *  shared placeholder on its unreleased songs. */
  era_covers?: Record<string, string>
  media_overlay_enabled?: boolean
  lastfm_enabled?: boolean
  auto_report_errors?: boolean
  eq_enabled?: boolean
  eq_gains?: number[]
  eq_preset?: string
  eq_balance?: number
  eq_mono?: boolean
  eq_boost?: number
  // Width, saturation, compressor, cut filter, echo, 8D and the EQ preamp
  // (see AudioFx); partial blobs from other builds are filled from defaults.
  audio_fx?: Partial<AudioFx>
  eq_user_presets?: EqPreset[]
  skip_silence?: boolean
  reverb_enabled?: boolean
  reverb_mix?: number
  reverb_decay?: number
  pitch_shift?: boolean

  // ── Hotkeys ─────────────────────────────────────────────────────────────
  hotkey_bindings?: Record<string, string>
  hotkey_seek_seconds?: number
  global_hotkeys_enabled?: boolean

  // ── Chat mutes (servers/conversations - distinct from muted_user_ids) ──
  muted_servers?: number[]
  muted_conversations?: number[]

  // GIFs favorited from the chat GIF picker (see components/chat/GifPicker
  // and lib/gifApi) - stored whole so the picker's Favorites tab never has
  // to re-hit Tenor/Giphy just to redisplay them.
  favorite_gifs?: GifResult[]

  // The files picked by hand for session songs (lib/sessionEditOverrides).
  session_links?: SessionLinkRow[]
}

export interface NowPlayingState {
  song: number
  path: string
  position: number
  updated_at: string
}

export interface ChannelMembership {
  channel_slug: string
  channel_name: string
  is_primary?: boolean
  is_editor: boolean
  is_contributor: boolean
  is_manager: boolean
  auto_approve_proposals?: boolean
  auto_approve_comp_proposals?: boolean
}

export function channelMembership(
  account: AccountUser | null,
  slug: string | null | undefined,
): ChannelMembership | null {
  if (!account || !slug) return null
  const found = account.memberships?.find((m) => m.channel_slug === slug)
  if (found) return found
  if (account.is_administrator) {
    return {
      channel_slug: slug,
      channel_name: slug,
      is_editor: true,
      is_contributor: true,
      is_manager: true,
    }
  }
  return null
}

/** Discord server people contact to become trusted. A 410 from the old
 *  application endpoint carries the server's own `discord_url`. */
export const DISCORD_INVITE_URL = 'https://discord.gg/jwa'

/** Anyone signed in proposes edits (song data and comp files) unless an
 *  administrator blocked them. Older servers omit `can_propose`: treat a
 *  signed-in account as able to propose. */
export function canPropose(account: AccountUser | null | undefined): boolean {
  if (!account) return false
  if (account.is_administrator) return true
  if (account.proposals_blocked) return false
  return account.can_propose ?? true
}

/** Trusted accounts approve proposals and change catalogue data directly.
 *  Trusted is the manager role, on any channel, or administrator. */
export function isTrusted(account: AccountUser | null | undefined): boolean {
  if (!account) return false
  if (account.is_trusted !== undefined) return account.is_trusted
  return !!(account.is_administrator || account.is_manager || account.memberships?.some((m) => m.is_manager))
}

// The editor and contributor roles are retired: proposing is open to anyone
// who canPropose. These keep their old names and channel parameters because
// so many views gate their propose actions on them; review rights are
// isChannelManager/isTrusted, never these.
export function isChannelEditor(account: AccountUser | null, _slug?: string | null, _isPrimary = true): boolean {
  return canPropose(account)
}

export function isChannelContributor(account: AccountUser | null, _slug?: string | null, _isPrimary = true): boolean {
  if (!CONTRIBUTOR_ENABLED) return false
  return canPropose(account)
}

// The global is_manager boolean is an unscoped grant that predates per-channel
// memberships - but the backend only ever honours it on the *primary* channel.
// On any other channel the account needs a membership row with is_manager, or
// admin. `isPrimary` defaults true so call sites that can't yet determine it
// (e.g. before the channel list has loaded) keep the old, safe behavior.
export function isChannelManager(account: AccountUser | null, slug: string | null | undefined, isPrimary = true): boolean {
  if (account?.is_administrator) return true
  if (account?.is_manager && isPrimary) return true
  return !!channelMembership(account, slug)?.is_manager
}

export interface ApiSongLite {
  id: number
  public_id: number | null
  name: string
  track_titles: string[]
  path: string
  length: string
  credited_artists: string
  category: string
  image_url: string | null
  era: { id: number; name: string } | null
  album?: string | null
}

export interface FavoriteEntry {
  id: number
  song: ApiSongLite
  created_at: string
}

/** The owner or a collaborator of a playlist. `avatar` is a URL or "" in list
 *  and detail payloads; the collaborators endpoint also sends data-URI avatars. */
export interface PlaylistPerson {
  id: number
  display_name: string
  avatar: string
}

/** Fields collaborative playlists add to list and detail payloads. Absent on
 *  older servers, where every playlist is the caller's own. */
export interface PlaylistCollaboration {
  owner?: PlaylistPerson
  /** False on a playlist the account collaborates on rather than owns. */
  is_owner?: boolean
  /** The invite link is on, or someone has joined. */
  collaborative?: boolean
  collaborators?: PlaylistPerson[]
}

export interface PlaylistSummary extends PlaylistCollaboration {
  id: number
  name: string
  description: string | null
  track_count: number
  is_public: boolean
  /** False while the playlist holds donor or local files, which can't be
   *  public. Absent on older servers, where every playlist could be. */
  can_be_public?: boolean
  cover_image_url?: string | null
  cover_image?: string | null
  created_at: string
  updated_at: string
}

/** What a playlist entry points at: a catalogue song, a file in one of the
 *  comp channels, one of the user's donor uploads, or a file on the device
 *  that added it. See lib/playlistItems for turning each into a Track. */
export type PlaylistItemSource = 'song' | 'comp' | 'donor' | 'local'

export interface PlaylistItemEntry {
  id: number
  /** Absent on servers from before mixed-source playlists: read as 'song'. */
  source?: PlaylistItemSource
  /** Set only for 'song' entries. */
  song: ApiSongLite | null
  /** 'comp': channel slug and path inside that channel's tree. */
  channel?: string | null
  filepath?: string
  /** 'donor': the upload, owned by the playlist's owner. */
  donor_file?: { file_id: string; filename: string; mime_type: string; size: number } | null
  /** 'local': the LibraryTrack id on the device that added it. */
  local_id?: string
  /** Display name for non-song entries (the server fills in the file name). */
  title?: string
  position: number
  added_at: string
  /** Who added it. Null for entries from before collaborative playlists. */
  added_by?: { id: number; display_name: string } | null
}

/** Body for POST /library/playlists/{id}/items/ - one of the four sources. */
export type PlaylistEntryInput =
  | { source?: 'song'; song_id: number }
  | { source: 'comp'; path: string; channel?: string; title?: string }
  | { source: 'donor'; file_id: string; title?: string }
  | { source: 'local'; local_id: string; title?: string }

export interface PlaylistDetail extends PlaylistCollaboration {
  id: number
  name: string
  description: string | null
  is_public: boolean
  can_be_public?: boolean
  cover_image_url?: string | null
  cover_image?: string | null
  items: PlaylistItemEntry[]
  created_at: string
  updated_at: string
}

export interface PublicProfile {
  id: number
  username: string
  display_name: string
  avatar: string
  bio: string
  // The retired roles, kept for profiles that held them.
  is_editor: boolean
  is_contributor: boolean
  /** Approves proposals (manager anywhere, or administrator). Older servers omit it. */
  is_trusted?: boolean
  is_artist?: boolean
  is_donor: boolean
  donor_since: string | null
  public_play_history: boolean
  public_playlists: boolean
  public_now_playing: boolean
  play_history?: ListeningPlayEvent[]
  playlists?: PlaylistSummary[]
  /** The user's tier lists with is_public === true (absent on servers
   *  without /library/tierlists/). */
  tierlists?: TierlistSummary[]
}

export interface NowPlayingResponse {
  now_playing: NowPlayingState | null
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token)
  } catch {}
}

export function clearToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY)
  } catch {}
  // The cached profile, playlists, favorites and own proposals belong to that
  // token: drop them so the next account can't be shown them (see
  // peekCachedAccount, peekFavorites).
  cacheDelete(ME_URL)
  cacheDelete(PLAYLISTS_URL)
  cacheDelete(FAVORITES_URL)
  cacheDelete(myProposalsUrl())
  cacheDelete(myCompProposalsUrl())
  playlistDetailCache.clear()
  playlistCoverCache.clear()
}

// `cacheKey` opts a GET call into the offline fallback cache - pass it only
// for idempotent reads whose staleness is acceptable (playlists, favorites,
// profile). Mutations don't pass one, so they always hit the network and
// fail loudly if offline rather than silently no-op against stale data.
function request<T>(url: string, options: ApiRequestOptions<T> = {}, auth = true, cacheKey?: string): Promise<T> {
  return authedRequest<T>(url, { ...options, cacheKey }, auth ? getToken() : null)
}

// Playlist entries and favorites only need what ApiSongLite declares, but the
// server's song objects also carry full lyrics: about nine tenths of the
// payload (7.1M characters for one 1,235-track library, 0.8M without), which
// kept the playlist list out of the offline cache entirely. Nothing reads them
// from these rows; playback fetches lyrics per song. omit= asks the server to
// leave them out. It goes on the request URL only, never the cache key, so a
// copy cached with lyrics is replaced in place instead of left behind.
function withoutLyricsParam(url: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}omit=lyrics,synced_lyrics`
}

// The same fields dropped on this side, for servers that ignore omit=.
function songWithoutLyrics<S extends object>(song: S): S {
  if (!('lyrics' in song) && !('synced_lyrics' in song)) return song
  const copy: Record<string, unknown> = { ...song }
  delete copy.lyrics
  delete copy.synced_lyrics
  return copy as S
}

function itemsWithoutLyrics(items: PlaylistItemEntry[]): PlaylistItemEntry[] {
  return items.map((it) => {
    const song = it.song && songWithoutLyrics(it.song)
    return song === it.song ? it : { ...it, song }
  })
}

function detailWithoutLyrics<D extends { items?: PlaylistItemEntry[] }>(detail: D): D {
  return Array.isArray(detail.items) ? { ...detail, items: itemsWithoutLyrics(detail.items) } : detail
}

// Applies per-song overrides for the same reason songToTrack does - a track
// reached through a playlist or the favorites list has to show the user's
// custom name and cover just like one reached through the Tracker.
export function liteSongToTrack(song: ApiSongLite): Track {
  const apiTitle = song.name
  const apiImageUrl = buildImageUrl(song.image_url)
  const pref = peekSongPref(song.id)
  // Same precedence as songToTrack (overrideCoverUrl).
  const coverUrl = overrideCoverUrl(song.id, pref?.cover_url, song.category, song.era?.name)
  // Sessions play their linked/looked-up session edit file, as in songToTrack.
  const { path: resolvedPath, length: resolvedLength, channel: streamChannel } = resolveSessionEditSource(song)
  return {
    id: `jw-${song.id}`,
    path: resolvedPath,
    streamUrl: isSessionEditPlaceholder(resolvedPath) ? resolvedPath : buildStreamUrl(resolvedPath, streamChannel),
    imageUrl: coverUrl ?? apiImageUrl,
    title: pref?.name || apiTitle,
    apiTitle,
    apiImageUrl,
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

export function trackIdToSongId(trackId: string): number | null {
  const match = trackId.match(/^jw-(\d+)$/)
  return match ? Number(match[1]) : null
}


export function discordRedirectUri(): string {
  // Electron (file://) and the Android WebView (https://localhost) have no
  // origin of their own Discord knows about, so both use the production
  // callback URL - the registered Discord redirect URI.
  if (IS_NATIVE_APP || window.location.protocol === 'file:') {
    return 'https://player.juicewrldapi.com/auth/discord/callback'
  }
  return `${shareOrigin()}/auth/discord/callback`
}

export async function getDiscordAuthUrl(redirectUri: string): Promise<{ authorize_url: string; state: string }> {
  const url = new URL(`${ACCOUNT_BASE}/auth/discord/url/`)
  url.searchParams.set('redirect_uri', redirectUri)
  return request(url.toString(), { method: 'GET' }, false)
}

export async function exchangeDiscord(
  code: string,
  state: string,
  redirectUri: string,
): Promise<{ token: string; user: AccountUser }> {
  return request(`${ACCOUNT_BASE}/auth/discord/exchange/`, {
    method: 'POST',
    body: JSON.stringify({ code, state, redirect_uri: redirectUri }),
  }, false)
}

const DISCORD_CALLBACK_HOST = 'player.juicewrldapi.com'
const DISCORD_CALLBACK_PATH = '/auth/discord/callback'

// Android has no way to hand an OAuth redirect back into the app (see
// discordRedirectUri above), so this opens the Discord authorize page in an
// in-app WebView and watches its navigations, grabbing `code`/`state` off
// the query string the instant it tries to hit the callback URL - mirroring
// what Electron's popup BrowserWindow does with will-navigate/will-redirect.
// Resolves null if the user closes the browser without completing login.
export async function loginWithDiscordInAppBrowser(
  authorizeUrl: string,
): Promise<{ code: string; state: string } | null> {
  const { InAppBrowser, DefaultWebViewOptions } = await import('@capacitor/inappbrowser')

  return new Promise<{ code: string; state: string } | null>((resolve) => {
    let settled = false
    const finish = (r: { code: string; state: string } | null) => {
      if (settled) return
      settled = true
      navListenerPromise.then((h) => h.remove())
      closeListenerPromise.then((h) => h.remove())
      resolve(r)
    }

    const navListenerPromise = InAppBrowser.addListener('browserPageNavigationCompleted', ({ url }) => {
      if (!url) return
      let parsed: URL
      try { parsed = new URL(url) } catch { return }
      if (parsed.hostname !== DISCORD_CALLBACK_HOST || parsed.pathname !== DISCORD_CALLBACK_PATH) return
      const code = parsed.searchParams.get('code')
      const state = parsed.searchParams.get('state')
      InAppBrowser.close()
      finish(code && state ? { code, state } : null)
    })
    const closeListenerPromise = InAppBrowser.addListener('browserClosed', () => finish(null))

    // Listeners are registered before the browser opens (both calls fire
    // synchronously over the native bridge), so no navigation can slip
    // through unobserved.
    Promise.all([navListenerPromise, closeListenerPromise]).then(() => {
      InAppBrowser.openInWebView({ url: authorizeUrl, options: DefaultWebViewOptions })
    })
  })
}

export async function registerAccount(payload: {
  username: string
  password: string
  display_name?: string
  turnstile_token?: string
}): Promise<{ token: string; user: AccountUser }> {
  return request(`${ACCOUNT_BASE}/auth/register/`, {
    method: 'POST',
    body: JSON.stringify(payload),
  }, false)
}

export interface SignupChallenge {
  required: boolean
  site_key: string
}

/** Whether sign-up asks for the Cloudflare check. An older server has no
 *  such endpoint; that counts as not required. */
export async function getSignupChallenge(): Promise<SignupChallenge> {
  try {
    return await request<SignupChallenge>(`${ACCOUNT_BASE}/auth/challenge/config/`, {}, false)
  } catch {
    return { required: false, site_key: '' }
  }
}

/** The page the sign-up form frames for the check; it posts its token back. */
export function signupChallengeUrl(): string {
  return `${ACCOUNT_BASE}/auth/challenge/`
}

export interface UsernameCheck {
  username: string
  available: boolean
  reason: string | null
}

/** Live availability check for the sign-up and rename forms (no auth). */
export async function checkUsername(username: string): Promise<UsernameCheck> {
  const url = new URL(`${ACCOUNT_BASE}/auth/username-available/`)
  url.searchParams.set('username', username)
  return request(url.toString(), { method: 'GET' }, false)
}

/** Pick a username (Discord accounts start without one) or change it; once every 14 days. */
export async function changeUsername(username: string): Promise<AccountUser> {
  const result = await request<AccountUser>(`${ACCOUNT_BASE}/account/username/`, {
    method: 'POST',
    body: JSON.stringify({ username }),
  })
  cacheSet(ME_URL, result)
  return result
}

/** Add a first password (no current one needed) or change it. A change signs other devices out. */
export async function changePassword(payload: {
  new_password: string
  current_password?: string
}): Promise<{ user: AccountUser; signed_out: number }> {
  const result = await request<{ user: AccountUser; signed_out: number }>(`${ACCOUNT_BASE}/account/password/`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  cacheSet(ME_URL, result.user)
  return result
}

/** The phrase `deleteAccount` must send; the server checks it too. */
export const DELETE_ACCOUNT_PHRASE = 'delete my account'

/**
 * Delete the signed-in account for good (backend docs/08-accounts.md, "Delete
 * your account"). `password` when the account has one, `otp` when 2FA is on.
 * The caller signs out afterwards (`logoutAccount`): every token is gone.
 */
export async function deleteAccount(payload: { password?: string; otp?: string }): Promise<void> {
  await request(`${ACCOUNT_BASE}/account/delete/`, {
    method: 'POST',
    body: JSON.stringify({ confirm: DELETE_ACCOUNT_PHRASE, ...payload }),
  })
}

export async function passwordLogin(payload: {
  username: string
  password: string
  // Required by the server once the account has 2FA enabled (staff).
  otp_token?: string
}): Promise<{ token: string; user: AccountUser }> {
  return request(`${ACCOUNT_BASE}/auth/login/`, {
    method: 'POST',
    body: JSON.stringify(payload),
  }, false)
}

// Signing the desktop app in from the website (lib/appLogin): the signed-in
// website gets a one-time code for the app's challenge, and the app trades it,
// with the verifier behind that challenge, for a session of its own.
export async function createAppLoginCode(challenge: string): Promise<{ code: string; expires_in: number }> {
  return request(`${ACCOUNT_BASE}/account/app-login/`, {
    method: 'POST',
    body: JSON.stringify({ challenge }),
  })
}

export async function exchangeAppLogin(code: string, verifier: string): Promise<{ token: string; user: AccountUser }> {
  return request(`${ACCOUNT_BASE}/auth/app-login/`, {
    method: 'POST',
    body: JSON.stringify({ code, verifier }),
  }, false)
}

export interface LoginApprovalRequest {
  id: string
  secret: string
  code: string
  expires_in: number
}

export type LoginApprovalPoll =
  | { status: 'pending' | 'denied' | 'expired' }
  | { status: 'approved'; token: string; user: AccountUser }

export interface PendingLoginApproval {
  id: string
  /** Null when the server wants the approving device to type the code in
   *  (code_required) instead of comparing it on screen. */
  code: string | null
  code_required?: boolean
  ip: string | null
  user_agent: string
  created_at: string
}

/** Second-factor option 2: after a valid password, ask the user's signed-in devices to approve. */
export async function requestLoginApproval(username: string, password: string): Promise<LoginApprovalRequest> {
  return request(`${ACCOUNT_BASE}/auth/login/approval/`, {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  }, false)
}

export async function pollLoginApproval(id: string, secret: string): Promise<LoginApprovalPoll> {
  return request(`${ACCOUNT_BASE}/auth/login/approval/${id}/poll/`, {
    method: 'POST',
    body: JSON.stringify({ secret }),
  }, false)
}

export async function listLoginApprovals(): Promise<PendingLoginApproval[]> {
  return request(`${ACCOUNT_BASE}/account/login-approvals/`, { method: 'GET' })
}

export async function decideLoginApproval(id: string, decision: 'approve' | 'deny', code?: string): Promise<void> {
  await request(`${ACCOUNT_BASE}/account/login-approvals/${id}/${decision}/`, {
    method: 'POST',
    ...(code ? { body: JSON.stringify({ code }) } : {}),
  })
}

export async function logout(): Promise<void> {
  try {
    await request(`${ACCOUNT_BASE}/logout/`, { method: 'POST' })
  } catch {}
  clearToken()
}

export async function getMe(): Promise<AccountUser> {
  return request(ME_URL, { method: 'GET' }, true, ME_URL)
}

// The last profile and playlists getMe()/getPlaylists() saw, read from the
// offline cache so a cold boot can show the signed-in state at once.
// loadAccount() then confirms the token and replaces them (or signs out on a
// 401). Nothing without a token.
export function peekCachedAccount(): AccountUser | null {
  if (!getToken()) return null
  return cacheGet<AccountUser>(ME_URL) ?? null
}

export function peekCachedPlaylists(): PlaylistSummary[] {
  if (!getToken()) return []
  const rows = cacheGet<PlaylistRow[]>(PLAYLISTS_URL)
  return Array.isArray(rows) ? seedPlaylistRows(rows) : []
}

export async function updateDisplayName(displayName: string): Promise<AccountUser> {
  const url = `${ACCOUNT_BASE}/account/me/`
  const result = await request<AccountUser>(url, {
    method: 'PATCH',
    body: JSON.stringify({ display_name: displayName }),
  })
  cacheSet(url, result)
  return result
}

export async function updateAvatar(base64: string): Promise<AccountUser> {
  const url = `${ACCOUNT_BASE}/account/me/`
  const result = await request<AccountUser>(url, {
    method: 'PATCH',
    body: JSON.stringify({ avatar: base64 }),
  })
  cacheSet(url, result)
  return result
}

export async function removeAvatar(): Promise<AccountUser> {
  const url = `${ACCOUNT_BASE}/account/me/`
  const result = await request<AccountUser>(url, {
    method: 'PATCH',
    body: JSON.stringify({ avatar: '' }),
  })
  cacheSet(url, result)
  return result
}

export async function updateBio(bio: string): Promise<AccountUser> {
  const url = `${ACCOUNT_BASE}/account/me/`
  const result = await request<AccountUser>(url, {
    method: 'PATCH',
    body: JSON.stringify({ bio }),
  })
  cacheSet(url, result)
  return result
}

export async function updatePrivacySettings(payload: {
  public_play_history?: boolean
  public_playlists?: boolean
  public_now_playing?: boolean
  hidden_from_community?: boolean
}): Promise<AccountUser> {
  const url = `${ACCOUNT_BASE}/account/me/`
  const result = await request<AccountUser>(url, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
  cacheSet(url, result)
  return result
}

// Whole-object PATCH, same mechanics as user_preferences/playlist_folders -
// callers merge their change into the current blob (see useStore's
// muteUser/unmuteUser/setTheme) before calling this, since a partial payload
// here would overwrite the rest of the blob rather than merge server-side.
export async function updateUserSettings(settings: UserSettings): Promise<AccountUser> {
  const url = `${ACCOUNT_BASE}/account/me/`
  const result = await request<AccountUser>(url, {
    method: 'PATCH',
    body: JSON.stringify({ user_settings: settings }),
  })
  cacheSet(url, result)
  return result
}

/** Resolves to what the server stored. Goes out every 20 seconds while a song
 *  plays, so it asks for the short reply instead of the whole account with its
 *  10,000 plays (an older server still sends that). Either way the reply isn't
 *  the account, so it's never cached as one. */
export async function updateNowPlaying(
  nowPlaying: { song: number; path?: string; position?: number } | null,
): Promise<AccountUser['now_playing']> {
  const result = await request<Pick<AccountUser, 'now_playing'>>(`${ACCOUNT_BASE}/account/me/?brief=1`, {
    method: 'PATCH',
    body: JSON.stringify({ now_playing: nowPlaying ?? {} }),
  })
  return result.now_playing
}

export async function getPublicProfile(userId: number): Promise<PublicProfile> {
  const url = `${ACCOUNT_BASE}/profile/${userId}/`
  return request(url, { method: 'GET' }, false, url)
}

// Last-seen copy of a profile, for painting instantly while getPublicProfile
// revalidates. Same key getPublicProfile writes under.
export function peekPublicProfile(userId: number): PublicProfile | undefined {
  return cacheGet<PublicProfile>(`${ACCOUNT_BASE}/profile/${userId}/`)
}

export async function getNowPlaying(userId: number): Promise<NowPlayingResponse> {
  const url = `${ACCOUNT_BASE}/profile/${userId}/np/`
  return request(url, { method: 'GET' }, false)
}

// useNowPlayingByIds lives in store/chatStore.ts now - it needs the chat
// socket's now_playing.updated push to stay current, and this file can't
// import that store without creating a cycle (chatStore already imports
// getNowPlaying/NowPlayingState from here).

export async function getFavorites(): Promise<FavoriteEntry[]> {
  return request<FavoriteEntry[]>(withoutLyricsParam(FAVORITES_URL), {
    method: 'GET',
    transform: (rows) => rows.map((f) => (f.song ? { ...f, song: songWithoutLyrics(f.song) } : f)),
  }, true, FAVORITES_URL)
}

/** The last favorites response getFavorites cached, for an instant first paint. */
export function peekFavorites(): FavoriteEntry[] | undefined {
  if (!getToken()) return undefined
  return cacheGet<FavoriteEntry[]>(FAVORITES_URL)
}

export async function addFavorite(songId: number): Promise<FavoriteEntry> {
  return request(`${LIBRARY_BASE}/favorites/`, {
    method: 'POST',
    body: JSON.stringify({ song_id: songId }),
  })
}

const FAVORITES_BATCH = 500

/** Likes many songs at once (library backup restores): `POST favorites/`
 *  with `song_ids`, 500 per call. A server without the batch form answers 404
 *  "Song not found." (it reads only `song_id`); then each song is liked on its
 *  own, four at a time. Resolves to the ids that are liked now. */
export async function addFavorites(songIds: number[], onProgress?: (done: number) => void): Promise<number[]> {
  const ids = [...new Set(songIds)]
  const liked: number[] = []
  let done = 0
  for (let i = 0; i < ids.length; i += FAVORITES_BATCH) {
    const chunk = ids.slice(i, i + FAVORITES_BATCH)
    let res: { song_ids?: number[] } | null = null
    try {
      res = await request<{ song_ids?: number[] }>(FAVORITES_URL, {
        method: 'POST',
        body: JSON.stringify({ song_ids: chunk }),
      })
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 404)) throw err
    }
    if (res && Array.isArray(res.song_ids)) {
      liked.push(...res.song_ids)
      done += chunk.length
      onProgress?.(done)
      continue
    }
    // Older server: one at a time.
    let next = 0
    const worker = async (): Promise<void> => {
      while (next < chunk.length) {
        const id = chunk[next++]
        if (await addFavorite(id).then(() => true, () => false)) liked.push(id)
        onProgress?.(++done)
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, chunk.length) }, worker))
  }
  return liked
}

export async function removeFavorite(songId: number): Promise<void> {
  return request(`${LIBRARY_BASE}/favorites/${songId}/`, { method: 'DELETE' })
}

// One request for the whole library: include_items=true makes the list endpoint
// return each playlist's tracks too (omit_cover_image keeps the base64 covers
// out). The per-playlist detail and cover caches are seeded from that response,
// so opening a playlist or the startup prefetch needs no further requests.
// Servers without include_items just return plain summaries (no items), in
// which case nothing is seeded and callers fall back to per-playlist fetches.
// Without lyrics the whole response fits the offline cache, items included, so
// the next launch paints the playlists and their tracks from it at once (see
// peekCachedPlaylists).
export async function getPlaylists(): Promise<PlaylistSummary[]> {
  let rows: PlaylistRow[]
  try {
    rows = await request<PlaylistRow[]>(withoutLyricsParam(PLAYLISTS_FETCH_URL), {
      method: 'GET',
      transform: (r) => r.map(detailWithoutLyrics),
    }, true, PLAYLISTS_URL)
  } catch (err) {
    // No network and no cached list: the downloaded playlists still open.
    const saved = await offlinePlaylistRows().catch(() => [])
    if (!saved.length) throw err
    rows = saved
  }
  slimCachedDetailsOnce(rows)
  return seedPlaylistRows(rows)
}

// Playlists downloaded for offline use (lib/offlineDownloads), as the rows
// the list endpoint returns - the last line of defence when both the network
// and the localStorage cache come up empty.
async function offlinePlaylistRows(): Promise<PlaylistRow[]> {
  const records = await getOfflinePlaylistRecords()
  return records
    .filter((r) => r.detail != null)
    .map((r) => {
      const d = r.detail as PlaylistDetail
      return { ...d, track_count: d.items?.length ?? 0 } as PlaylistRow
    })
}

type PlaylistRow = PlaylistSummary & { items?: PlaylistItemEntry[] }

// Per-playlist copies cached before lyrics were dropped run up to 2M
// characters each and crowd the rest of the offline cache out of
// localStorage. getPlaylist only rewrites one when it's opened, so the first
// list load after the change rewrites every one that exists from its own
// lyric-free rows, once per device.
const DETAILS_SLIMMED_KEY = 'unreleased:playlistDetailsSlimmed'

function slimCachedDetailsOnce(rows: PlaylistRow[]): void {
  try {
    if (localStorage.getItem(DETAILS_SLIMMED_KEY)) return
    if (!rows.some((row) => Array.isArray(row.items))) return
    for (const row of rows) {
      const key = playlistDetailUrl(row.id)
      if (Array.isArray(row.items) && cacheHas(key)) cacheSet(key, row)
    }
    localStorage.setItem(DETAILS_SLIMMED_KEY, '1')
  } catch {}
}

function seedPlaylistRows(rows: PlaylistRow[]): PlaylistSummary[] {
  return rows.map((row) => {
    const { items, ...summary } = row
    if (Array.isArray(items)) {
      const detail = { ...summary, items } as unknown as PlaylistDetail
      playlistDetailCache.set(row.id, detail)
      const trackImages = playlistTrackImages(items)
      if (coverFieldsKnown(row)) {
        playlistCoverCache.set(row.id, {
          cover_image_url: buildImageUrl(row.cover_image_url) ?? null,
          cover_image: buildImageUrl(row.cover_image) ?? null,
          trackImages,
        })
      } else {
        // The row may have a custom cover we can't see - keep whatever cover
        // is already cached (e.g. one just uploaded) rather than blanking it,
        // and leave an uncached one for getPlaylistCover's full fetch.
        const prev = playlistCoverCache.get(row.id)
        if (prev) playlistCoverCache.set(row.id, { ...prev, trackImages })
      }
    }
    return summary
  })
}

type PlaylistCoverEntry = { cover_image_url?: string | null; cover_image?: string | null; trackImages: string[] }

// The covers for the grid's mosaic. Donor and local entries have none the
// server can point at, so they're skipped.
function* itemCovers(items: PlaylistItemEntry[]): Generator<string | null | undefined> {
  for (const it of items) {
    yield it.song
      ? buildImageUrl(it.song.image_url)
      : it.source === 'comp' && it.filepath ? buildCoverArtUrl(it.filepath, true, it.channel ?? undefined) : null
  }
}
const playlistTrackImages = (items: PlaylistItemEntry[]): string[] => coverTiles(itemCovers(items))

// omit_cover_image drops cover_image from the response, and the server reports
// cover_image_url as null whenever a custom cover exists. So an omitted
// response with a null cover_image_url can't tell "custom cover" from "no
// cover" - only a present cover_image or a non-null cover_image_url is
// trustworthy. Seeding the cache from the ambiguous case is what made a
// freshly added cover vanish after a reload.
function coverFieldsKnown(d: { cover_image?: string | null; cover_image_url?: string | null }): boolean {
  return 'cover_image' in d || !!d.cover_image_url
}

// In-memory cache so re-opening a playlist (or re-rendering the playlists
// grid after switching tabs) shows its cover instantly instead of re-hitting
// the API every time - covers rarely change, so a session-lifetime cache is
// safe as long as uploads/removals below keep it in sync.
const playlistCoverCache = new Map<number, PlaylistCoverEntry>()

/** Synchronous cache read, so callers can render a cached cover immediately
 *  (no loading flash) before deciding whether to also call getPlaylistCover. */
export function peekPlaylistCover(id: number): PlaylistCoverEntry | undefined {
  return playlistCoverCache.get(id)
}

/** Fetch just the cover fields (+ first 4 track image URLs) for a single playlist. */
export async function getPlaylistCover(id: number): Promise<PlaylistCoverEntry> {
  const cached = playlistCoverCache.get(id)
  if (cached) return cached
  // getPlaylist's cached detail carries the same cover fields this needs -
  // reuse it instead of firing a second near-duplicate /playlists/{id}/
  // request for the same playlist. With nothing cached it goes through
  // getPlaylist too, so the Playlists grid's cover loader and the startup
  // prefetch share one fetch instead of racing a full + an omit_cover_image
  // request for every playlist. Only falls back to the full fetch if that
  // response can't settle the cover (see coverFieldsKnown).
  const detail = peekPlaylistDetail(id) ?? await getPlaylist(id)
  const d = coverFieldsKnown(detail)
    ? detail
    : await request<PlaylistDetail>(`${LIBRARY_BASE}/playlists/${id}/`)
  const trackImages = playlistTrackImages(d.items ?? [])
  // cover_image_url/cover_image can be a site-relative pointer (the same
  // "/assets/x.jpg" shape a song's image_url uses, e.g. for era-linked
  // covers) rather than an absolute URL - resolve it here so every caller
  // gets a directly loadable src instead of each having to know the shape.
  const entry: PlaylistCoverEntry = {
    cover_image_url: buildImageUrl(d.cover_image_url) ?? null,
    cover_image: buildImageUrl(d.cover_image) ?? null,
    trackImages,
  }
  playlistCoverCache.set(id, entry)
  return entry
}

export async function createPlaylist(
  name: string,
  opts?: { description?: string | null; song_ids?: number[]; cover_image?: string | null; is_public?: boolean }
): Promise<PlaylistDetail> {
  const songIds = opts?.song_ids ? [...new Set(opts.song_ids)] : undefined
  const created = await request<PlaylistDetail>(`${LIBRARY_BASE}/playlists/`, {
    method: 'POST',
    body: JSON.stringify({ name, ...opts, ...(songIds ? { song_ids: songIds.slice(0, PLAYLIST_ADD_CHUNK) } : {}) }),
  })
  if (!songIds || songIds.length <= PLAYLIST_ADD_CHUNK) return created
  return addSongsToPlaylist(created.id, songIds.slice(PLAYLIST_ADD_CHUNK))
}

// ── Image compression (canvas → JPEG, max 400px / ~200 KB) ─────────────────
export async function compressImageFile(file: File, maxDim = 400, maxKB = 200): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      URL.revokeObjectURL(url)
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height))
      const w = Math.round(img.width * scale)
      const h = Math.round(img.height * scale)
      const canvas = document.createElement('canvas')
      canvas.width = w; canvas.height = h
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      canvas.getContext('2d')!.drawImage(img, 0, 0, w, h)
      let q = 0.85
      let result = canvas.toDataURL('image/jpeg', q)
      while (result.length > maxKB * 1024 * 1.37 && q > 0.3) {
        q = Math.round((q - 0.1) * 10) / 10
        result = canvas.toDataURL('image/jpeg', q)
      }
      resolve(result)
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image load failed')) }
    img.src = url
  })
}

// In-memory cache of full playlist detail (tracks + metadata), keyed by id.
// Session-lifetime, same rationale as playlistCoverCache: reopening a
// playlist you've already viewed shows tracks instantly instead of a fresh
// network round trip every time. Callers do stale-while-revalidate (render
// cached, then quietly refetch) so a peek is never stale for long; mutations
// below also update/clear the entry so edits aren't lost behind the cache.
const playlistDetailCache = new Map<number, PlaylistDetail>()

/** Synchronous cache read for instant render before/instead of a network fetch. */
export function peekPlaylistDetail(id: number): PlaylistDetail | undefined {
  return playlistDetailCache.get(id)
}

// Cache key for a playlist's persisted detail response - kept in sync with
// mutations below so offline reads never show a stale-past-the-last-edit copy.
const playlistDetailUrl = (id: number): string => `${LIBRARY_BASE}/playlists/${id}/?omit_cover_image=true`

const playlistDetailInFlight = new Map<number, Promise<PlaylistDetail>>()

/** Playlist PATCH responses often omit `items`; keep the cached track list. */
function storePlaylistDetail(id: number, patch: PlaylistDetail): PlaylistDetail {
  const prev = playlistDetailCache.get(id)
  const detail: PlaylistDetail = {
    ...(prev ?? patch),
    ...patch,
    id,
    items: Array.isArray(patch.items) ? itemsWithoutLyrics(patch.items) : (prev?.items ?? []),
  }
  playlistDetailCache.set(id, detail)
  cacheSet(playlistDetailUrl(id), detail)
  return detail
}

// The detail endpoint only answers for the account's own playlists, so a 404
// means the playlist is gone (deleted on another device, or still in a list
// cached before that). The menus and the prefetch fetch every listed playlist,
// so one left in the list was asked for again on every open. It's dropped from
// the caches and the store is told to drop it too.
const playlistGoneListeners = new Set<(id: number) => void>()

export function onPlaylistGone(fn: (id: number) => void): () => void {
  playlistGoneListeners.add(fn)
  return () => { playlistGoneListeners.delete(fn) }
}

function forgetPlaylist(id: number): void {
  playlistDetailCache.delete(id)
  playlistCoverCache.delete(id)
  cacheDelete(playlistDetailUrl(id))
  const rows = cacheGet<PlaylistRow[]>(PLAYLISTS_URL)
  if (Array.isArray(rows) && rows.some((row) => row.id === id)) {
    cacheSet(PLAYLISTS_URL, rows.filter((row) => row.id !== id))
  }
}

// Single request - tracks + cover in one response. Concurrent callers for the
// same id share the in-flight request.
export function getPlaylist(id: number): Promise<PlaylistDetail> {
  const pending = playlistDetailInFlight.get(id)
  if (pending) return pending
  const url = playlistDetailUrl(id)
  let notFound = false
  const parseError = (res: Response): Promise<string> => {
    notFound = res.status === 404
    return defaultParseError(res)
  }
  const p = request<PlaylistDetail>(withoutLyricsParam(url), { transform: detailWithoutLyrics, parseError }, true, url)
    .then((result) => storePlaylistDetail(id, result))
    .catch(async (err) => {
      if (notFound) {
        forgetPlaylist(id)
        playlistGoneListeners.forEach((fn) => fn(id))
        throw err
      }
      // No network and no cached copy: a downloaded playlist still opens.
      const saved = await getOfflinePlaylistRecord(id).catch(() => null)
      if (saved?.detail) return storePlaylistDetail(id, saved.detail as PlaylistDetail)
      throw err
    })
    .finally(() => playlistDetailInFlight.delete(id))
  playlistDetailInFlight.set(id, p)
  return p
}

export async function renamePlaylist(id: number, name: string): Promise<PlaylistDetail> {
  const result = await request<PlaylistDetail>(`${LIBRARY_BASE}/playlists/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  })
  return storePlaylistDetail(id, result)
}

export async function updatePlaylist(id: number, data: { name?: string; description?: string; is_public?: boolean }): Promise<PlaylistDetail> {
  const result = await request<PlaylistDetail>(`${LIBRARY_BASE}/playlists/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
  return storePlaylistDetail(id, result)
}

/** Fetch a public playlist without authentication. */
export async function getPublicPlaylist(id: number): Promise<PlaylistDetail> {
  const url = `${LIBRARY_BASE}/playlists/public/${id}/`
  const result = await request<PlaylistDetail>(withoutLyricsParam(url), { transform: detailWithoutLyrics }, false, url)
  return storePlaylistDetail(id, result)
}

/** Fetch cover of a public playlist without authentication. */
export async function getPublicPlaylistCover(id: number): Promise<PlaylistCoverEntry> {
  const cached = playlistCoverCache.get(id)
  if (cached) return cached
  const d = await request<PlaylistDetail>(withoutLyricsParam(`${LIBRARY_BASE}/playlists/public/${id}/`))
  const trackImages = playlistTrackImages(d.items ?? [])
  // Site-relative covers resolved like getPlaylistCover's.
  const entry: PlaylistCoverEntry = {
    cover_image_url: buildImageUrl(d.cover_image_url) ?? null,
    cover_image: buildImageUrl(d.cover_image) ?? null,
    trackImages,
  }
  playlistCoverCache.set(id, entry)
  return entry
}

export async function uploadPlaylistCover(id: number, file: File): Promise<PlaylistDetail> {
  // Compress to max 400px / 200 KB before encoding - prevents large covers in future
  const base64 = await compressImageFile(file).catch(() =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = reject
      reader.readAsDataURL(file)
    })
  )
  const result = await request<PlaylistDetail>(`${LIBRARY_BASE}/playlists/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify({ cover_image: base64 }),
  })
  playlistCoverCache.set(id, {
    cover_image_url: buildImageUrl(result.cover_image_url) ?? null,
    cover_image: buildImageUrl(result.cover_image) ?? null,
    trackImages: playlistCoverCache.get(id)?.trackImages ?? [],
  })
  const cachedDetail = playlistDetailCache.get(id)
  if (cachedDetail) playlistDetailCache.set(id, { ...cachedDetail, cover_image_url: result.cover_image_url, cover_image: result.cover_image })
  return result
}

export async function removePlaylistCover(id: number): Promise<void> {
  await request(`${LIBRARY_BASE}/playlists/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify({ cover_image: '', cover_image_url: '' }),
  })
  playlistCoverCache.set(id, { cover_image_url: null, cover_image: null, trackImages: playlistCoverCache.get(id)?.trackImages ?? [] })
  const cachedDetail = playlistDetailCache.get(id)
  if (cachedDetail) playlistDetailCache.set(id, { ...cachedDetail, cover_image_url: null, cover_image: null })
}

export async function setPlaylistCoverBase64(id: number, b64: string): Promise<void> {
  await request(`${LIBRARY_BASE}/playlists/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify({ cover_image: b64 }),
  })
}

export async function deletePlaylist(id: number): Promise<void> {
  await request(`${LIBRARY_BASE}/playlists/${id}/`, { method: 'DELETE' })
  forgetPlaylist(id)
  // Same as finding it gone on the server: the list drops it, and so does
  // its offline download.
  playlistGoneListeners.forEach((fn) => fn(id))
}

type PlaylistItemsAddCreated = {
  item?: PlaylistItemEntry
  items?: PlaylistItemEntry[]
  updated_at: string
}
type PlaylistItemsAddResponse = { detail: string } | PlaylistItemsAddCreated

function playlistItemsAddCreated(result: PlaylistItemsAddResponse): result is PlaylistItemsAddCreated {
  return typeof (result as PlaylistItemsAddCreated).updated_at === 'string'
}

function mergePlaylistAfterItemsAdd(id: number, added: PlaylistItemEntry[], updatedAt: string): PlaylistDetail | null {
  const cached = playlistDetailCache.get(id)
  if (!cached) return null
  const seen = new Set(cached.items.map(it => it.id))
  const items = [...cached.items]
  for (const it of added) {
    if (!seen.has(it.id)) {
      seen.add(it.id)
      items.push(it)
    }
  }
  items.sort((a, b) => a.position - b.position || a.id - b.id)
  return storePlaylistDetail(id, { ...cached, items, updated_at: updatedAt })
}

async function applyPlaylistItemsAddResponse(id: number, result: PlaylistItemsAddResponse): Promise<PlaylistDetail> {
  if (!playlistItemsAddCreated(result)) {
    return playlistDetailCache.get(id) ?? getPlaylist(id)
  }
  const added = result.item ? [result.item] : (result.items ?? [])
  if (!added.length) {
    const cached = playlistDetailCache.get(id)
    if (cached) {
      return storePlaylistDetail(id, { ...cached, updated_at: result.updated_at })
    }
    return getPlaylist(id)
  }
  return mergePlaylistAfterItemsAdd(id, added, result.updated_at) ?? getPlaylist(id)
}

export async function addSongsToPlaylist(id: number, songIds: number[]): Promise<PlaylistDetail> {
  if (!songIds.length) return playlistDetailCache.get(id) ?? getPlaylist(id)
  const unique = [...new Set(songIds)]
  let detail: PlaylistDetail | undefined
  for (let i = 0; i < unique.length; i += PLAYLIST_ADD_CHUNK) {
    const result = await request<PlaylistItemsAddResponse>(`${LIBRARY_BASE}/playlists/${id}/items/`, {
      method: 'POST',
      body: JSON.stringify({ song_ids: unique.slice(i, i + PLAYLIST_ADD_CHUNK) }),
    })
    detail = await applyPlaylistItemsAddResponse(id, result)
  }
  if (IS_NATIVE_APP) void import('../store/useStore').then(({ useStore }) => useStore.getState().autoDownloadIfOffline(id, unique)).catch(console.error)
  return detail as PlaylistDetail
}

/** The server takes at most this many song ids per add (backend library/views.py). */
const PLAYLIST_ADD_CHUNK = 500

export async function addToPlaylist(id: number, songId: number): Promise<PlaylistDetail> {
  return addSongsToPlaylist(id, [songId])
}

export async function addPlaylistEntry(id: number, entry: PlaylistEntryInput): Promise<PlaylistDetail> {
  const result = await request<PlaylistItemsAddResponse>(`${LIBRARY_BASE}/playlists/${id}/items/`, {
    method: 'POST',
    body: JSON.stringify(entry),
  })
  return applyPlaylistItemsAddResponse(id, result)
}

/** Remove one entry by its own id - the only way to remove a non-song entry. */
export async function removePlaylistEntry(id: number, itemId: number): Promise<void> {
  await request(`${LIBRARY_BASE}/playlists/${id}/entries/${itemId}/`, { method: 'DELETE' })
  const cached = playlistDetailCache.get(id)
  if (cached) {
    const updated = { ...cached, items: (cached.items ?? []).filter(it => it.id !== itemId) }
    storePlaylistDetail(id, updated)
  }
}

/** Reorder by entry id, which places every source (`order` only knows song
 *  ids). Entries left out keep their relative order at the end. */
export async function reorderPlaylistItems(id: number, itemIds: number[]): Promise<PlaylistDetail> {
  const result = await request<PlaylistDetail>(`${LIBRARY_BASE}/playlists/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify({ item_order: itemIds }),
  })
  // An answer without the entries would leave the cached ones, in the old order.
  const cached = playlistDetailCache.get(id)
  if (!Array.isArray(result.items) && cached) {
    const at = new Map(itemIds.map((itemId, i) => [itemId, i]))
    const items = [...cached.items]
      .sort((a, b) => (at.get(a.id) ?? itemIds.length) - (at.get(b.id) ?? itemIds.length))
      .map((it, position) => ({ ...it, position }))
    return storePlaylistDetail(id, { ...result, items })
  }
  return storePlaylistDetail(id, result)
}

export async function removeFromPlaylist(id: number, songId: number): Promise<void> {
  await request(`${LIBRARY_BASE}/playlists/${id}/items/${songId}/`, { method: 'DELETE' })
  const cached = playlistDetailCache.get(id)
  if (cached) {
    const updated = { ...cached, items: (cached.items ?? []).filter(it => it.song?.id !== songId) }
    storePlaylistDetail(id, updated)
  }
}

// ── Collaborative playlists ─────────────────────────────────────────────────
// The owner shares an invite link; whoever opens it while signed in joins as a
// collaborator and can add, remove and reorder entries. Name, description,
// cover, visibility and deleting stay with the owner. Backend:
// docs/05-playlists.md, "Collaborative playlists".

export interface PlaylistCollaborators {
  owner: PlaylistPerson
  collaborators: (PlaylistPerson & { added_at: string })[]
  is_owner: boolean
  /** Only in the owner's copy; null while invites are off. */
  invite_token: string | null
}

export interface PlaylistInvitePreview {
  id: number
  name: string
  description: string
  cover_image?: string | null
  cover_image_url?: string | null
  track_count: number
  owner: PlaylistPerson
  collaborator_count: number
  is_owner: boolean
  is_member: boolean
}

/** Whether the account owns this playlist. Older servers send no is_owner and
 *  only ever list the caller's own playlists. */
export function ownsPlaylist(p: PlaylistCollaboration | null | undefined): boolean {
  return p?.is_owner !== false
}

export function playlistInviteUrl(token: string): string {
  return `${shareOrigin()}/playlists/join/${token}`
}

/** The token from an invite link (or a bare token), or '' when there is none. */
export function playlistInviteTokenFrom(text: string): string {
  const trimmed = text.trim()
  const match = /\/playlists\/join\/([A-Za-z0-9_-]{8,64})/.exec(trimmed)
  if (match) return match[1]
  return /^[A-Za-z0-9_-]{8,64}$/.test(trimmed) ? trimmed : ''
}

// Data-URI avatars run up to 500 KB, too big for the cached playlist copies.
const urlAvatar = (person: PlaylistPerson): PlaylistPerson => ({
  id: person.id,
  display_name: person.display_name,
  avatar: /^https?:/i.test(person.avatar || '') ? person.avatar : '',
})

/** Keeps the cached detail's people in step after a change to them. */
function applyCollaborators(id: number, data: PlaylistCollaborators): PlaylistCollaborators {
  const cached = playlistDetailCache.get(id)
  if (cached) {
    const collaborators = data.collaborators.map(urlAvatar)
    const collaborative = data.is_owner ? (!!data.invite_token || collaborators.length > 0) : true
    storePlaylistDetail(id, { ...cached, owner: urlAvatar(data.owner), collaborators, collaborative })
  }
  return data
}

export async function getPlaylistCollaborators(id: number): Promise<PlaylistCollaborators> {
  const data = await request<PlaylistCollaborators>(`${LIBRARY_BASE}/playlists/${id}/collaborators/`)
  return applyCollaborators(id, data)
}

/** Turns the invite link on (owner only). `rotate` replaces it, so the old
 *  link stops working. */
export async function enablePlaylistInvite(id: number, rotate = false): Promise<PlaylistCollaborators> {
  const data = await request<PlaylistCollaborators>(`${LIBRARY_BASE}/playlists/${id}/invite/`, {
    method: 'POST',
    body: JSON.stringify(rotate ? { rotate: true } : {}),
  })
  return applyCollaborators(id, data)
}

/** Turns the invite link off. People who already joined stay. */
export async function disablePlaylistInvite(id: number): Promise<PlaylistCollaborators> {
  const data = await request<PlaylistCollaborators>(`${LIBRARY_BASE}/playlists/${id}/invite/`, { method: 'DELETE' })
  return applyCollaborators(id, data)
}

/** The owner removes a collaborator. To leave, use leavePlaylist. */
export async function removePlaylistCollaborator(id: number, userId: number): Promise<PlaylistCollaborators> {
  const data = await request<PlaylistCollaborators>(`${LIBRARY_BASE}/playlists/${id}/collaborators/${userId}/`, { method: 'DELETE' })
  return applyCollaborators(id, data)
}

/** Stop collaborating on someone else's playlist. It drops out of the caches. */
export async function leavePlaylist(id: number, myUserId: number): Promise<void> {
  await request(`${LIBRARY_BASE}/playlists/${id}/collaborators/${myUserId}/`, { method: 'DELETE' })
  forgetPlaylist(id)
}

/** Deletes an owned playlist, or leaves one the account collaborates on
 *  (bulk "Delete" over a selection that holds both). */
export async function deleteOrLeavePlaylist(id: number, myUserId: number | null | undefined): Promise<void> {
  if (!ownsPlaylist(playlistDetailCache.get(id)) && myUserId != null) return leavePlaylist(id, myUserId)
  return deletePlaylist(id)
}

/** What an invite link points at, before joining. */
export async function getPlaylistInvite(token: string): Promise<PlaylistInvitePreview> {
  return request<PlaylistInvitePreview>(`${LIBRARY_BASE}/playlists/join/${encodeURIComponent(token)}/`)
}

/** Join from an invite link. Joining your own playlist, or one you're already
 *  in, changes nothing and still returns it. */
export async function joinPlaylist(token: string): Promise<PlaylistDetail> {
  const url = withoutLyricsParam(`${LIBRARY_BASE}/playlists/join/${encodeURIComponent(token)}/?omit_cover_image=true`)
  const result = await request<PlaylistDetail>(url, { method: 'POST', body: '{}', transform: detailWithoutLyrics })
  return storePlaylistDetail(result.id, result)
}

export type ProposalStatus = 'pending' | 'approved' | 'rejected' | 'reversed'
export type CompProposalChangeType =
  | 'upload' | 'replace' | 'move' | 'delete' | 'create_folder'
  | 'rename_folder' | 'move_folder' | 'delete_folder' | 'retag'

/** The tags a retag proposal can change; the same names POST /files/tags/ reads. */
export const COMP_TAG_KEYS = ['title', 'artist', 'album', 'album_artist', 'genre', 'year', 'track', 'composer', 'comment'] as const
export type CompTagKey = typeof COMP_TAG_KEYS[number]
/** A retag's edits. Tags left out stay as they are, '' removes one, and
 *  `cover: ''` removes the embedded cover (a new cover goes up as a file). */
export type CompTagChanges = Partial<Record<CompTagKey | 'cover', string>>

// Only the underscored ones need spelling out; everything else reads fine as
// the raw enum. Lives here rather than in one of the review components because
// four separate places render this badge.
const COMP_CHANGE_LABELS: Record<string, string> = {
  create_folder: 'new folder',
  rename_folder: 'rename folder',
  move_folder: 'move folder',
  delete_folder: 'delete folder',
  retag: 'edit tags',
}

export function compChangeTypeLabel(type: string): string {
  return COMP_CHANGE_LABELS[type] ?? type
}

export interface CompFileProposal {
  id: number
  contributor_username: string
  contributor_id: number
  file_path: string
  destination_path: string
  change_type: CompProposalChangeType
  staging_filename: string
  original_snapshot: Record<string, unknown>
  /** retag only: the tags it writes ('' removes one). Absent on older servers. */
  tag_changes?: CompTagChanges
  contributor_notes: string
  // Optional on the way in: rows cached before the field shipped lack it.
  is_new_leak?: boolean
  status: ProposalStatus
  reviewer_username: string | null
  review_notes: string
  applied_commit_id: string
  edit_count: number
  last_edited_at: string | null
  created_at: string
  reviewed_at: string | null
}

export interface CompFileRevision {
  id: number
  filepath: string
  hash: string
  size: number
  archive_path: string
  proposal_id: number | null
  commit_id: string
  is_current: boolean
  created_at: string
}
export type ProposalChangeType = 'create' | 'update' | 'delete'

export interface EditorBadgeAward {
  slug: string
  name: string
  description: string
  icon: string
  category: string
  note: string
  awarded_at: string
  awarded_by_username: string | null
}

export interface SongEditProposal {
  id: number
  editor_username: string
  editor_id: number
  /** The comp channel it was filed for; null on the primary one. */
  channel_slug?: string | null
  song: number | null
  song_public_id: number | null
  change_type: ProposalChangeType
  title: string
  // The four data fields are missing from the "my proposals" list, which
  // returns summaries with changed_fields instead. getProposal has them all.
  proposed_data?: Record<string, unknown>
  original_proposed_data?: Record<string, unknown>
  applied_data?: Record<string, unknown>
  revised_by_admin: boolean
  original_snapshot?: Record<string, unknown>
  /** Names of the songs in `version_link_songs`, by id (full payloads only). */
  version_songs?: Record<string, string>
  changed_fields?: string[]
  /** Members backing it (docs/45-community-editing.md); older servers omit it. */
  vote_count?: number
  editor_notes: string
  status: ProposalStatus
  reviewer_username: string | null
  review_notes: string
  edit_count: number
  last_edited_at: string | null
  created_at: string
  reviewed_at: string | null
}

export type ApplicationStatus = 'pending' | 'approved' | 'rejected'
export type ApplicationType = 'editor' | 'contributor' | 'artist'

export interface EditorApplication {
  id: number
  username: string
  discord_id: string
  discord_username: string
  discord_avatar: string
  display_name: string
  contact: string
  experience: string
  motivation: string
  areas: string
  // Artist applications only: links to their work, and the folder they asked
  // for under Cover Arts/ (once approved, the folder they were given).
  portfolio?: string
  artist_folder?: string
  // Optional on the way in: applications created before contributor
  // applications existed have no type, and neither do cached rows. Read it
  // through applicationType() rather than directly.
  application_type?: ApplicationType
  status: ApplicationStatus
  reviewer_username: string | null
  review_notes: string
  created_at: string
  reviewed_at: string | null
}

export interface AdminUser {
  user_id: number
  username: string
  is_active: boolean
  role: string
  contributor_enabled: boolean
  manager_enabled?: boolean
  news_enabled?: boolean
  artist_enabled?: boolean
  artist_folder?: string
  discord_id: string
  discord_username: string
  discord_avatar: string
  otp_enabled: boolean
  auto_approve_proposals: boolean
  auto_approve_comp_proposals: boolean
  // Blocked from proposing, with the reason shown to them. Older servers omit these.
  proposals_blocked?: boolean
  proposals_blocked_reason?: string
  proposals_blocked_at?: string | null
  is_trusted?: boolean
  // False while the username is the discord_<id> placeholder. Older servers omit both.
  username_chosen?: boolean
  has_password?: boolean
  date_joined: string
  last_login: string | null
  proposal_count: number
  approved_count: number
  comp_proposal_count: number
  comp_approved_count: number
  badges: EditorBadgeAward[]
}

export interface OtpSetupPayload {
  otp_enabled: boolean
  account_label?: string
  otp_secret?: string
  provisioning_uri?: string
  qr_code?: string
}

/** Editor was the only kind of application until contributor applications
 *  shipped, so an untyped row is an editor row. */
export function applicationType(app: Pick<EditorApplication, 'application_type'> | null | undefined): ApplicationType {
  const type = app?.application_type
  return type === 'contributor' || type === 'artist' ? type : 'editor'
}

/** The caller's latest artist cover-folder application. Editor and contributor
 *  applications are closed (the server answers 410): anyone signed in
 *  proposes, and trusted reviewers are picked by the team on Discord. */
export async function getMyApplication(): Promise<{ application: EditorApplication | null }> {
  const url = new URL(`${ACCOUNT_BASE}/application/`)
  url.searchParams.set('type', 'artist')
  const res = await request<{ application: EditorApplication | null }>(url.toString(), { method: 'GET' })
  if (res.application && applicationType(res.application) !== 'artist') return { application: null }
  return res
}

/** Apply for an artist cover folder (the only application left). */
export async function submitApplication(payload: {
  display_name?: string
  contact?: string
  experience?: string
  motivation: string
  areas?: string
  portfolio?: string
  artist_folder?: string
}): Promise<EditorApplication> {
  return request(`${ACCOUNT_BASE}/application/`, {
    method: 'POST',
    body: JSON.stringify({ ...payload, application_type: 'artist' }),
  })
}

function myProposalsUrl(channel?: string, offset = 0): string {
  const url = new URL(`${ACCOUNT_BASE}/editor/proposals/`)
  if (channel) url.searchParams.set('channel', channel)
  if (offset) url.searchParams.set('offset', String(offset))
  return url.toString()
}

const MY_PROPOSALS_PAGE = 200

// Cached (offline-fallback) like the other "list my stuff" reads - this is
// the tab a signed-in editor lands on, and it shouldn't go blank just because
// the request raced a flaky connection. The server pages this list (50 by
// default, 200 at most) and returns summaries without proposed_data, so walk
// every page and fetch one with getProposal before reading its data. The
// first page gives the total, so the rest go out together; `onFirstPage` lets
// a list show those rows while the others are still loading.
export async function getMyProposals(
  channel?: string,
  onFirstPage?: (page: SongEditProposal[]) => void,
): Promise<SongEditProposal[]> {
  const fetchPage = async (offset: number): Promise<{ page: SongEditProposal[]; count: number } | SongEditProposal[]> => {
    // The cache key leaves out limit so withdrawProposal's cacheDelete still matches.
    const key = myProposalsUrl(channel, offset)
    const url = new URL(key)
    url.searchParams.set('limit', String(MY_PROPOSALS_PAGE))
    const data = await request<SongEditProposal[] | { count?: number; results?: SongEditProposal[] }>(url.toString(), { method: 'GET' }, true, key)
    if (Array.isArray(data)) return data
    return { page: Array.isArray(data?.results) ? data.results : [], count: data?.count ?? 0 }
  }

  const first = await fetchPage(0)
  if (Array.isArray(first)) return first
  if (first.page.length === 0 || first.page.length >= first.count) return first.page
  onFirstPage?.(first.page)

  // Step by what the server actually handed back, in case it clamps lower.
  const step = first.page.length
  const offsets: number[] = []
  for (let o = step; o < first.count; o += step) offsets.push(o)
  const rest = await Promise.all(offsets.map(async (o) => {
    const r = await fetchPage(o)
    return Array.isArray(r) ? r : r.page
  }))
  // A proposal made mid-walk shifts every page down by one, so the same row
  // can turn up at the end of one page and the start of the next.
  const seen = new Set<number>()
  return [first.page, ...rest].flat().filter((p) => !seen.has(p.id) && !!seen.add(p.id))
}

export interface ProposalStatusCounts {
  total: number
  pending: number
  approved: number
  rejected: number
  reversed: number
}

export interface MyProposalsPage {
  results: SongEditProposal[]
  /** Rows matching the status/search filter, across every page. */
  count: number
  /** The whole list per status, whatever the filter. Null from a server that predates it. */
  counts: ProposalStatusCounts | null
}

export const MY_PROPOSALS_PAGE_SIZE = 50

// One page of your proposals, optionally narrowed by status or a search, for
// lists that load more as the user scrolls instead of walking every page.
export async function getMyProposalsPage(
  channel: string | undefined,
  opts: { offset?: number; status?: ProposalStatus; q?: string } = {},
): Promise<MyProposalsPage> {
  const url = new URL(myProposalsUrl(channel, opts.offset ?? 0))
  url.searchParams.set('limit', String(MY_PROPOSALS_PAGE_SIZE))
  if (opts.status) url.searchParams.set('status', opts.status)
  if (opts.q) url.searchParams.set('q', opts.q)
  const data = await request<SongEditProposal[] | { count?: number; counts?: ProposalStatusCounts; results?: SongEditProposal[] }>(
    url.toString(), { method: 'GET' }, true, url.toString(),
  )
  if (Array.isArray(data)) return { results: data, count: data.length, counts: null }
  const results = Array.isArray(data?.results) ? data.results : []
  return { results, count: data?.count ?? results.length, counts: data?.counts ?? null }
}

/** One of your proposals in full, with proposed_data and original_snapshot. */
export async function getProposal(id: number): Promise<SongEditProposal> {
  return request(`${ACCOUNT_BASE}/editor/proposals/${id}/`, { method: 'GET' })
}

/** `p` itself when it already carries proposed_data, otherwise the full proposal. */
export async function withProposalData(p: SongEditProposal): Promise<SongEditProposal & { proposed_data: Record<string, unknown> }> {
  const full = p.proposed_data ? p : await getProposal(p.id)
  return { ...full, proposed_data: full.proposed_data ?? {} }
}

export async function createProposal(payload: {
  song: number | null
  change_type: ProposalChangeType
  title?: string
  proposed_data: Record<string, unknown>
  editor_notes?: string
  channel?: string
}): Promise<SongEditProposal> {
  return request(`${ACCOUNT_BASE}/editor/proposals/`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function updateProposal(id: number, payload: {
  title?: string
  proposed_data?: Record<string, unknown>
  editor_notes?: string
}): Promise<SongEditProposal> {
  return request(`${ACCOUNT_BASE}/editor/proposals/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export async function withdrawProposal(id: number): Promise<void> {
  await request(`${ACCOUNT_BASE}/editor/proposals/${id}/`, { method: 'DELETE' })
  // Otherwise a withdrawn proposal reappears if the list is next read while
  // offline (the cache still holds the pre-withdrawal response).
  cacheDelete(myProposalsUrl())
}

// Withdraws a proposal and immediately re-creates it with the same data -
// useful when a pending proposal is stuck/stale and needs a fresh review cycle.
// Reads the full proposal first: a list row is a summary, and resubmitting it
// as-is would send an empty proposed_data. The copy is made before the
// withdrawal (the other way round, a failed create lost the proposal), and
// filed for the same channel.
export async function resubmitProposal(p: SongEditProposal): Promise<SongEditProposal> {
  const full = await withProposalData(p)
  const made = await createProposal({
    song: full.song,
    change_type: full.change_type,
    title: full.title,
    proposed_data: full.proposed_data,
    editor_notes: full.editor_notes,
    channel: full.channel_slug ?? undefined,
  })
  try {
    await withdrawProposal(p.id)
  } catch (e) {
    // Not two copies under review: take the new one back too.
    await withdrawProposal(made.id).catch(() => undefined)
    throw e
  }
  return made
}

export interface LeaderboardRow {
  rank: number
  user_id: number
  username: string
  discord_username: string
  discord_avatar: string
  approved_count: number
  badges: EditorBadgeAward[]
}

/** Approved-edit leaderboard. `week` counts only the last seven days
 *  (backend docs/45-community-editing.md). */
export async function getLeaderboard(range?: 'week'): Promise<LeaderboardRow[]> {
  return request(`${ACCOUNT_BASE}/editor/leaderboard/${range ? `?range=${range}` : ''}`, { method: 'GET' })
}


// Cached per status filter (each filter value is its own URL, so its own
// cache entry) - offline fallback only. Not actively invalidated by
// adminReviewProposal/adminReverseProposal: those change which filtered list
// an item belongs to, and a review queue is re-fetched right after acting on
// it anyway (see AdminPage), so the tiny staleness window only ever shows up
// if the connection drops between an action and that refetch.
export async function adminListProposals(statusFilter?: ProposalStatus, channel?: string): Promise<SongEditProposal[]> {
  const url = new URL(`${ACCOUNT_BASE}/admin/proposals/`)
  if (statusFilter) url.searchParams.set('status', statusFilter)
  if (channel) url.searchParams.set('channel', channel)
  return request(url.toString(), { method: 'GET' }, true, url.toString())
}

export interface ProposalCounts { total: number; pending: number; approved: number; rejected: number; reversed: number }

export async function adminProposalCounts(channel?: string): Promise<ProposalCounts> {
  const url = new URL(`${ACCOUNT_BASE}/admin/proposals/`)
  url.searchParams.set('counts', '1')
  if (channel) url.searchParams.set('channel', channel)
  return request(url.toString(), { method: 'GET' }, true, url.toString())
}

export async function adminReviewProposal(id: number, payload: {
  action: 'approve' | 'reject' | 'revise'
  review_notes?: string
  revised_data?: Record<string, unknown>
  channel?: string
}): Promise<SongEditProposal> {
  return request(`${ACCOUNT_BASE}/admin/proposals/${id}/review/`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export interface ProposalBatchReview<T> {
  batch_id: string | null
  action: 'approve' | 'reject'
  summary: Partial<Record<'approved' | 'rejected' | 'skipped' | 'failed' | 'not_run', number>>
  results: { id: number; result: 'approved' | 'rejected' | 'skipped' | 'failed' | 'not_run'; proposal?: T; detail?: string; status_code?: number }[]
}

// Song batch responses omit revision details; merge them into existing rows.
export async function adminReviewProposalsBatch(
  ids: number[],
  action: 'approve' | 'reject',
  channel?: string,
): Promise<ProposalBatchReview<Omit<SongEditProposal, 'original_proposed_data' | 'applied_data'>>> {
  return request(`${ACCOUNT_BASE}/admin/proposals/batch/review/`, {
    method: 'POST',
    body: JSON.stringify({ ids, action, channel, stop_on_error: false }),
  })
}

export async function adminReverseProposal(id: number, channel?: string): Promise<SongEditProposal> {
  const url = new URL(`${ACCOUNT_BASE}/admin/proposals/${id}/reverse/`)
  if (channel) url.searchParams.set('channel', channel)
  return request(url.toString(), { method: 'POST' })
}

export async function adminListApplications(statusFilter?: ApplicationStatus): Promise<EditorApplication[]> {
  const url = new URL(`${ACCOUNT_BASE}/admin/applications/`)
  if (statusFilter) url.searchParams.set('status', statusFilter)
  return request(url.toString(), { method: 'GET' })
}

export async function adminReviewApplication(id: number, payload: {
  action: 'approve' | 'reject'
  review_notes?: string
  /** Artist applications: the folder to give, instead of the one they asked for. */
  artist_folder?: string
}): Promise<EditorApplication> {
  return request(`${ACCOUNT_BASE}/admin/applications/${id}/review/`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function adminUserCounts(): Promise<{ total: number; editors: number; managers: number; applicants: number; blocked?: number }> {
  const data = await request<{ total: number; editors: number; managers: number; applicants: number; blocked?: number }>(`${ACCOUNT_BASE}/admin/users/?counts=1`, { method: 'GET' })
  // Older servers ignore counts and return the full list. Don't treat that as totals.
  if (Array.isArray(data)) throw new Error('User counts require an updated server')
  return data
}

export async function adminListUsers(roleFilter?: string): Promise<AdminUser[]> {
  const url = new URL(`${ACCOUNT_BASE}/admin/users/`)
  if (roleFilter) url.searchParams.set('role', roleFilter)
  return request(url.toString(), { method: 'GET' })
}

export async function adminGetUser(userId: number): Promise<AdminUser> {
  return request(`${ACCOUNT_BASE}/admin/users/${userId}/`, { method: 'GET' })
}

export async function adminUpdateUser(userId: number, payload: {
  role?: 'editor' | 'contributor' | 'manager' | 'applicant'
  contributor_enabled?: boolean
  manager_enabled?: boolean
  news_enabled?: boolean
  artist_enabled?: boolean
  /** Folder name under Cover Arts/. Renaming one that holds covers moves them. */
  artist_folder?: string
  is_active?: boolean
  auto_approve_proposals?: boolean
  auto_approve_comp_proposals?: boolean
  /** Stop (or allow again) this account proposing edits. */
  proposals_blocked?: boolean
  /** Shown to the user while blocked. */
  proposals_blocked_reason?: string
}): Promise<AdminUser> {
  return request(`${ACCOUNT_BASE}/admin/users/${userId}/`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export interface AdminPasswordReset {
  user: AdminUser
  /** Sessions of theirs that were ended. */
  signed_out: number
  /** The generated password, returned only this once; null when one was given. */
  temporary_password: string | null
}

/** Set a new password on someone else's account and sign them out
 *  everywhere (backend docs/11-admin.md, "Reset a password"). Leave
 *  `newPassword` out to have the server generate one. Administrators only,
 *  signed in with a session (API keys are refused), never on administrators
 *  or your own account. */
export async function adminResetUserPassword(userId: number, newPassword?: string): Promise<AdminPasswordReset> {
  return request(`${ACCOUNT_BASE}/admin/users/${userId}/password/`, {
    method: 'POST',
    body: JSON.stringify(newPassword ? { new_password: newPassword } : {}),
  })
}

export async function getOtpSetup(): Promise<OtpSetupPayload> {
  return request(`${ACCOUNT_BASE}/otp/setup/`, { method: 'GET' })
}

export async function confirmOtpSetup(otpToken: string): Promise<{ otp_enabled: boolean }> {
  return request(`${ACCOUNT_BASE}/otp/setup/`, {
    method: 'POST',
    body: JSON.stringify({ otp_token: otpToken }),
  })
}

// Named API keys for scripts and integrations (docs/api-docs/20-api-keys.md).
// A key acts as its owner, limited by scope: read = safe methods only, write =
// mutations outside admin routes, admin = admin routes too (role still
// applies). Managing keys is session-token only - a key can't mint more keys.
export type ApiKeyScope = 'read' | 'write' | 'admin'
export const API_KEY_SCOPES: ApiKeyScope[] = ['read', 'write', 'admin']
export const API_KEY_LIMIT = 25

export interface UserApiKey {
  id: string
  name: string
  key_prefix: string
  scopes: ApiKeyScope[]
  is_active: boolean
  /** Set by an administrator for bots: the key skips most rate limits. Missing on older servers. */
  unthrottled?: boolean
  last_used_at: string | null
  created_at: string | null
}

/** Create response: the only time the full secret (`key`) is ever returned. */
export interface UserApiKeyCreated extends UserApiKey {
  key: string
  message: string
}

export async function listApiKeys(): Promise<UserApiKey[]> {
  const res = await request<{ keys: UserApiKey[] }>(`${ACCOUNT_BASE}/account/api-keys/`, { method: 'GET' })
  return res.keys ?? []
}

export async function createApiKey(name: string, scopes: ApiKeyScope[]): Promise<UserApiKeyCreated> {
  return request(`${ACCOUNT_BASE}/account/api-keys/`, {
    method: 'POST',
    body: JSON.stringify({ name, scopes }),
  })
}

export async function updateApiKey(
  id: string,
  patch: { name?: string; scopes?: ApiKeyScope[]; is_active?: boolean },
): Promise<UserApiKey> {
  return request(`${ACCOUNT_BASE}/account/api-keys/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  })
}

export async function deleteApiKey(id: string): Promise<void> {
  await request(`${ACCOUNT_BASE}/account/api-keys/${id}/`, { method: 'DELETE' })
}

// Comp-file contributions (proposals, the admin review queue, file history)
// hang off routes that are newer than the rest of this module. Everything the
// feature touches is gated on this one flag the way lib/newsApi gates `/news/`
// - flip it to false and the contributor role disappears from the UI instead
// of leading users to forms that fail on submit.
export const CONTRIBUTOR_ENABLED = true

/** Anyone who can propose: the editor role is retired (see canPropose). */
export function isEditorAnywhere(account: AccountUser | null): boolean {
  return canPropose(account)
}

export function isManagerAnywhere(account: AccountUser | null): boolean {
  if (!account) return false
  return !!account.is_manager || !!account.memberships?.some((m) => m.is_manager)
}

/** Anyone who can propose: the contributor role is retired (see canPropose). */
export function isContributorAnywhere(account: AccountUser | null): boolean {
  if (!CONTRIBUTOR_ENABLED) return false
  return canPropose(account)
}

/** Everyone signed in has the My proposals page; trusted accounts get the
 *  review queues on it too. */
export function showStaffProfile(account: AccountUser | null): boolean {
  return !!account
}

export function staffProfileView(account: AccountUser | null): ViewType {
  if (!account) return 'api-tracker'
  // One page for everyone: your own song edits and comp files, plus the review
  // queue as a tab for trusted accounts. 'contributor-profile' only survives
  // as an old link that setActiveView sends here.
  return 'editor-profile'
}

export function staffProfileLabel(account: AccountUser | null): string {
  if (!account) return 'Profile'
  if (account.is_administrator) return 'Admin'
  if (isTrusted(account)) return 'Trusted'
  return 'My proposals'
}

function assertContributorApi(): void {
  if (!CONTRIBUTOR_ENABLED) throw new Error('Comp file contributions are not available yet')
}

// Same path as request(), minus the JSON Content-Type - the browser has to set
// its own multipart boundary. Everything else (error parsing, offline cache
// fallback) comes from apiClient like every other call in this module.
async function multipartRequest<T>(url: string, form: FormData, method = 'POST'): Promise<T> {
  const headers: Record<string, string> = {}
  const token = getToken()
  if (token) headers['Authorization'] = `Token ${token}`
  return apiRequest<T>(url, { method, headers, body: form })
}

function myCompProposalsUrl(channel?: string): string {
  const url = new URL(`${ACCOUNT_BASE}/contributor/proposals/`)
  if (channel) url.searchParams.set('channel', channel)
  return url.toString()
}

export async function getMyCompProposals(channel?: string): Promise<CompFileProposal[]> {
  assertContributorApi()
  const url = myCompProposalsUrl(channel)
  return request(url, { method: 'GET' }, true, url)
}

/** One item of a contributor batch. Files go up first (stageCompFiles) and
 *  are referenced by upload_id; retag items may share one cover upload. */
export interface CompBatchItem {
  change_type: CompProposalChangeType
  file_path: string
  destination_path?: string
  upload_id?: string
  /** retag only. */
  tags?: CompTagChanges
  contributor_notes?: string
  is_new_leak?: boolean
}

export interface CompBatchSubmitted {
  batch_id: string
  count: number
  auto_approved: number
  pending: number
  proposals: CompFileProposal[]
  auto_approve_error?: { id: number; detail: string }
}

/** Submits many comp changes as one ordered batch. Validated as a whole: a 400
 *  means nothing was submitted, and its `errors` name the bad items by index. */
export async function submitCompProposalBatch(
  items: CompBatchItem[],
  opts: { channel?: string; contributorNotes?: string } = {},
): Promise<CompBatchSubmitted> {
  assertContributorApi()
  const res = await request<CompBatchSubmitted>(`${ACCOUNT_BASE}/contributor/proposals/batch/`, {
    method: 'POST',
    body: JSON.stringify({ items, channel: opts.channel, contributor_notes: opts.contributorNotes ?? '' }),
    // The 400 names bad items by index; say which file and why rather than
    // just "3 of 40 items are invalid".
    parseError: async (res) => {
      try {
        const body = await res.clone().json() as { errors?: { index: number; errors: Record<string, unknown> }[] }
        const first = body.errors?.[0]
        if (first) {
          const value = first.errors.detail ?? Object.values(first.errors)[0]
          const why = Array.isArray(value) ? String(value[0]) : String(value)
          const more = body.errors!.length > 1 ? ` (and ${body.errors!.length - 1} more)` : ''
          return `${items[first.index]?.file_path ?? `Item ${first.index + 1}`}: ${why}${more}`
        }
      } catch {}
      return defaultParseError(res)
    },
  })
  cacheDelete(myCompProposalsUrl(opts.channel))
  return res
}

export async function createCompProposal(form: FormData): Promise<CompFileProposal> {
  assertContributorApi()
  return multipartRequest(`${ACCOUNT_BASE}/contributor/proposals/`, form)
}

/** Same call as createCompProposal, but over XHR so the upload body's progress
 *  is observable - fetch() reports nothing until the whole request has been
 *  sent, which is useless for the multi-hundred-megabyte zips this endpoint
 *  takes. Returns an abort handle so a queued upload can be cancelled. */
export function createCompProposalUpload(form: FormData, opts: {
  onProgress?: (sent: number, total: number) => void
} = {}): { promise: Promise<CompFileProposal>; abort: () => void } {
  assertContributorApi()
  const xhr = new XMLHttpRequest()
  const promise = new Promise<CompFileProposal>((resolve, reject) => {
    xhr.open('POST', `${ACCOUNT_BASE}/contributor/proposals/`)
    const token = getToken()
    if (token) xhr.setRequestHeader('Authorization', `Token ${token}`)
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) opts.onProgress?.(e.loaded, e.total)
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try { resolve(JSON.parse(xhr.responseText) as CompFileProposal) }
        catch { reject(new Error('Upload succeeded but the response was unreadable')) }
        return
      }
      // DRF answers with {"detail": …} or {"field": ["…"]} - surface whichever
      // is there rather than a bare status code.
      let msg = `Upload failed (HTTP ${xhr.status})`
      try {
        const body = JSON.parse(xhr.responseText)
        const first = body?.detail ?? Object.values(body ?? {})[0]
        if (first) msg = Array.isArray(first) ? String(first[0]) : String(first)
      } catch { /* keep the status-code message */ }
      reject(new Error(msg))
    }
    xhr.onerror = () => reject(new Error('Network error during upload'))
    xhr.onabort  = () => reject(new Error('cancelled'))
    xhr.send(form)
  })
  return { promise, abort: () => xhr.abort() }
}

export async function updateCompProposal(id: number, form: FormData): Promise<CompFileProposal> {
  assertContributorApi()
  return multipartRequest(`${ACCOUNT_BASE}/contributor/proposals/${id}/`, form, 'PATCH')
}

export async function withdrawCompProposal(id: number): Promise<void> {
  assertContributorApi()
  await request(`${ACCOUNT_BASE}/contributor/proposals/${id}/`, { method: 'DELETE' })
  cacheDelete(myCompProposalsUrl())
}

// Same offline-fallback-only caching as adminListProposals above.
export async function adminListCompProposals(statusFilter?: ProposalStatus, channel?: string): Promise<CompFileProposal[]> {
  if (!CONTRIBUTOR_ENABLED) return []
  const url = new URL(`${ACCOUNT_BASE}/admin/comp-proposals/`)
  if (statusFilter) url.searchParams.set('status', statusFilter)
  if (channel) url.searchParams.set('channel', channel)
  return request(url.toString(), { method: 'GET' }, true, url.toString())
}

export async function adminCompProposalCounts(channel?: string): Promise<ProposalCounts> {
  if (!CONTRIBUTOR_ENABLED) return { total: 0, pending: 0, approved: 0, rejected: 0, reversed: 0 }
  const url = new URL(`${ACCOUNT_BASE}/admin/comp-proposals/`)
  url.searchParams.set('counts', '1')
  if (channel) url.searchParams.set('channel', channel)
  return request(url.toString(), { method: 'GET' }, true, url.toString())
}

export async function adminReviewCompProposal(id: number, payload: {
  action: 'approve' | 'reject'
  review_notes?: string
  channel?: string
}): Promise<CompFileProposal> {
  assertContributorApi()
  return request(`${ACCOUNT_BASE}/admin/comp-proposals/${id}/review/`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function adminReviewCompProposalsBatch(
  ids: number[],
  action: 'approve' | 'reject',
  channel?: string,
): Promise<ProposalBatchReview<CompFileProposal>> {
  assertContributorApi()
  return request(`${ACCOUNT_BASE}/admin/comp-proposals/batch/review/`, {
    method: 'POST',
    body: JSON.stringify({ ids, action, channel, stop_on_error: false }),
  })
}

export async function adminReverseCompProposal(id: number, channel?: string): Promise<CompFileProposal> {
  assertContributorApi()
  const url = new URL(`${ACCOUNT_BASE}/admin/comp-proposals/${id}/reverse/`)
  if (channel) url.searchParams.set('channel', channel)
  return request(url.toString(), { method: 'POST' })
}

export function adminCompProposalStagingUrl(id: number, channel?: string): string {
  const url = new URL(`${ACCOUNT_BASE}/admin/comp-proposals/${id}/staging/`)
  if (channel) url.searchParams.set('channel', channel)
  return url.toString()
}

/** A route's bytes behind the sign-in token (a staged comp file isn't public, so
 *  a bare link can't fetch it). Throws on an HTTP error rather than handing
 *  back the error page as if it were the file. */
export async function fetchAuthedBlob(url: string, signal?: AbortSignal): Promise<Blob> {
  const res = await fetch(url, { headers: authHeaders(getToken()), signal })
  if (!res.ok) throw new Error(`Request failed (${res.status})`)
  return res.blob()
}

export function adminFetchCompProposalStaging(id: number, channel?: string, signal?: AbortSignal): Promise<Blob> {
  return fetchAuthedBlob(adminCompProposalStagingUrl(id, channel), signal)
}

export async function adminCompFileHistory(filepath: string, channel?: string): Promise<{ filepath: string; revisions: CompFileRevision[] }> {
  assertContributorApi()
  const encoded = filepath.split('/').map(encodeURIComponent).join('/')
  const url = new URL(`${ACCOUNT_BASE}/admin/comp-files/${encoded}/history/`)
  if (channel) url.searchParams.set('channel', channel)
  return request(url.toString(), { method: 'GET' })
}

/** One file of a replacement comp: new bytes (`upload_id`) or a file the comp
 *  already has (`from_path`, at the same or a new path). */
export type CompReplaceFile = { file_path: string; upload_id: string } | { file_path: string; from_path: string }

export interface CompReplaceRequest {
  channel?: string
  files: CompReplaceFile[]
  /** Only needed for folders that hold no files. */
  folders?: string[]
  notes?: string
}

export interface CompReplaceResult {
  commit_id: string
  files: number
  folders: number
  added: number
  changed: number
  removed: number
  unchanged: number
}

// A 400 lists every bad entry by index; name them by path instead, a few at most.
function compReplaceErrorParser(body: CompReplaceRequest) {
  return async (res: Response): Promise<string> => {
    try {
      const data = await res.clone().json() as { detail?: string; errors?: { field: string; index: number; detail: string }[] }
      if (Array.isArray(data.errors) && data.errors.length) {
        const lines = data.errors.slice(0, 5).map((e) => {
          const name = e.field === 'files' ? body.files[e.index]?.file_path : body.folders?.[e.index]
          return `${name ?? `${e.field}[${e.index}]`}: ${e.detail}`
        })
        if (data.errors.length > 5) lines.push(`…and ${data.errors.length - 5} more`)
        return `${data.detail ?? 'Some entries are invalid.'}\n${lines.join('\n')}`
      }
    } catch { /* fall through */ }
    return defaultParseError(res)
  }
}

/** Swaps a channel's whole comp for the given layout in one step (manager or
 *  admin of the channel). Anything in the current comp that isn't listed is
 *  removed. Resolves once the new comp is live, which can take a while. */
export async function adminReplaceComp(body: CompReplaceRequest): Promise<CompReplaceResult> {
  assertContributorApi()
  return authedRequest(`${ACCOUNT_BASE}/admin/comp-replace/`, {
    method: 'POST',
    body: JSON.stringify(body),
    parseError: compReplaceErrorParser(body),
  }, getToken())
}
