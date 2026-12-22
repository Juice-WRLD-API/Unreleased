export interface Track {
  id: string
  path: string
  title: string
  artist: string
  album: string
  albumArtist: string
  year: number | null
  trackNumber: number | null
  duration: number
  genre: string
  hasAlbumArt: boolean
  // API-sourced tracks
  streamUrl?: string  // if set, Player streams this URL instead of the local `path` (via toFileUrl)
  imageUrl?: string   // if set, AlbumArtThumbnail uses this instead of getAlbumArt IPC
  era?: string        // API era abbreviation (e.g. "WOD") - shown on Discord RPC instead of album
  // The song's own title and cover as the API returns them. `title`/`imageUrl`
  // above may be a user's per-song override (see lib/songPrefs), and a Track
  // outlives the conversion that built it - it sits in the queue until the
  // user moves on - so the originals are kept here to let an override be
  // applied, changed, or removed in place without refetching the song. Only
  // set for API-sourced tracks; treat an absent value as "same as title".
  apiTitle?: string
  apiImageUrl?: string
}

export interface FullTrack extends Track {
  albumArt: string | null
  lyrics: string | null
  syncedLyrics: string | null
  // True for the brief window between a track change and the /songs/ fetch
  // resolving: lyrics are null but not yet confirmed absent, so WRLD's
  // layout should hold its current arrangement rather than read this as a
  // lyrics-less song. See Player's metadata-load effect.
  lyricsPending?: boolean
  producer: string | null
  notes: string | null
  ext: string
  error?: string
  // File technical info
  sampleRate?: number
  bitrate?: number
  bitsPerSample?: number
  channels?: number
  fileSize?: number
}


export interface LibraryTrack {
  id: string                  // 'local-' + filePath
  filePath: string
  ext: string                 // 'mp3', 'flac', etc.
  title: string
  artist: string
  album: string
  albumArtist: string
  year: number | null
  trackNumber: number | null
  discNumber: number | null
  composer: string
  genre: string
  duration: number
  bitrate: number | null
  sampleRate: number | null
  fileSize: number
  lastModified: number
  hasAlbumArt: boolean
  addedAt: number
  // Cover art is NOT stored here - it lives in the store's `libraryArt` map
  // (keyed by track id) so a streaming cover never mutates this list. This
  // optional field is only a transient seed some callers still read; treat the
  // map as the source of truth.
  albumArt?: string | null    // base64 data URL
}

// The local file a "Convert format" dialog is working on. Deliberately just the
// three fields the dialog needs (rather than a whole Track/LibraryTrack) so it
// round-trips through pop-out window URL params as plain strings.
export interface ConvertTarget {
  id: string        // LibraryTrack id ('local-' + filePath)
  path: string      // absolute filesystem path of the source file
  title: string
}

// What the "Synced lyrics" dialog opened on: a song to offer as the audio
// (its stream, or its local file), and the tab to show first. Both optional -
// opened from a menu with nothing playing, it starts empty.
export interface LyricsGenTarget {
  track?: Pick<Track, 'id' | 'title' | 'artist' | 'path' | 'streamUrl' | 'imageUrl'>
  /** The API song behind `track`, whose lyrics can seed a sync job. */
  songId?: number | null
  tab?: 'sync' | 'create' | 'jobs' | 'admin'
  /** Opens one of the user's generation jobs (a finished-job notification). */
  jobId?: string
  /** Opens Sync on these lyrics (an LRC, or plain lines to time) in place of
   *  the draft. `saved` is the song's synced lyrics as saved, for the tool's
   *  "moved" marks and Reset. */
  sync?: { text: string; saved?: string }
  /** Hands finished synced lyrics back to whoever opened the dialog (the song
   *  editor). `onApply` is false when it can't take them any more. */
  apply?: { label: string; onApply: (lrc: string) => boolean }
}

export interface LocalPlaylist {
  id: string
  name: string
  trackIds: string[]          // LibraryTrack ids
  createdAt: number
  coverImage?: string | null  // base64 data URL or null
}

// The old donor-only playlist, stored in `user_settings.donor_playlists`.
// Retired: donor files go in ordinary synced playlists now, and
// lib/donorPlaylistEntries moves any of these that are left into them.
export interface DonorPlaylist {
  id: string
  name: string
  fileIds: string[]
  createdAt: number
}

// A playlist for signed-out users - stored in localStorage, not tied to an
// account or to local-file scanning (unlike LocalPlaylist). Tracks are
// embedded directly rather than referenced by id, since a guest playlist can
// hold synced-catalog tracks a LibraryTrack lookup couldn't resolve.
export interface GuestPlaylist {
  id: string
  name: string
  tracks: Track[]
  createdAt: number
}

// A live pointer to someone else's synced playlist, saved from a share link
// without cloning its songs - opening it always re-fetches the owner's
// current playlist (see PlaylistsView's shared-view load path), so edits the
// owner makes later show up here too. Local-only: the account profile has no
// field for this yet, so unlike an owned playlist it doesn't sync across
// devices. name/trackCount/coverUrl are a display cache, refreshed
// opportunistically whenever this playlist is opened - never authoritative,
// just enough for the grid card to render before that fetch resolves.
export interface FollowedPlaylist {
  id: number
  name: string
  trackCount: number
  coverUrl: string | null
  followedAt: number
}

// ─── Offline playlist sync (Electron only) ─────────────────────────────────
// A downloaded API song, kept fully playable without network - the audio
// file plus a snapshot of the song's own metadata at download time.
export interface OfflineTrackMeta {
  path: string                // API song.path - changing this means the audio itself changed
  title: string               // the user's custom name when they've set one, else the song's
  artist: string
  album: string
  imageUrl: string | null     // the user's custom cover when they've set one, else the song's
  /** On-disk JPEG of imageUrl (userData/offline-covers), so the cover shows
   *  with no network. Null/absent when there's no cover or the save failed. */
  localImagePath?: string | null
  /** The imageUrl localImagePath was saved from - lets a resync skip
   *  re-fetching an unchanged cover. */
  coverSourceUrl?: string | null
  lyrics: string | null
  syncedLyrics: string | null
  duration: number
  localPath: string
  ext: string
  downloadedAt: number
}

export interface OfflinePlaylistEntry {
  songIds: string[]           // track ids, e.g. "jw-123"
  name: string
  updatedAt: number
}

export interface SyncedLyricWord {
  text: string
  start: number // seconds
  end: number
  /** From a lyric note's colors (paintLine in lib/lyricColors.ts). */
  color?: string
}

export interface SyncedLyricLine {
  time: number // seconds
  text: string
  /** Word times from enhanced LRC (`<0:06.88>No,`), when the line has them.
   *  Joined with single spaces, the words' text is `text`. A background line
   *  always has words, spread over it when the LRC only times the line. */
  words?: SyncedLyricWord[]
  /** Sung over the line before it (lib/lyricBackground.ts): never the current
   *  line, shown under the one it belongs to. */
  background?: true
  /** This line's background lines: indexes into the same list. */
  backing?: number[]
  /** Set when this line is still being sung as the next one starts: when it
   *  ends (seconds). Both are lit until then (lib/lyrics.ts getHeldLines). */
  heldUntil?: number
  /** Set when only an adlib (in the line, or a background line) keeps it lit
   *  that long: when its own lyrics are over (seconds). */
  lyricsUntil?: number
  /** Stretches of `text` drawn in a color, from lyric notes (paintLine in
   *  lib/lyricColors.ts). parseLrc never sets it. */
  colors?: { from: number; to: number; color: string }[]
}

export type ViewType = 'home' | 'api-tracker' | 'api-files' | 'editor' | 'local-editor' | 'admin' | 'contributor' | 'contributor-profile' | 'liked' | 'playlists' | 'shared-playlist' | 'editor-profile' | 'docs' | 'wrld' | 'library' | 'albums' | 'albums-admin' | 'news' | 'heardle' | 'wordle' | 'tierlist' | 'studio' | 'games' | 'hilo' | 'leakedfirst' | 'beatcredit' | 'buyin' | 'stats' | 'statistics' | 'public-profile' | 'chat' | 'terminal' | 'track' | 'download' | 'thanks' | 'status' | 'groupbuys' | 'grails' | 'community' | 'lore' | 'socials' | 'people' | 'collabs' | 'community-works' | 'catalogue-stats' | 'song-web' | 'charts' | 'snippets' | 'footage' | 'covers' | 'settings' | 'not-found'
