# Plan: library extras (Spotify import, backup, download everything)

Read `md/plans/README.md` (shared rules) and `AGENTS.md` first.
Backend doc: `docs/42-library-import.md` (only for the Spotify part).

## Goal

1. **Import from Spotify:** paste a Spotify playlist link (or upload an
   export file) and get a playlist of the matching Juice songs here.
2. **Library backup:** export liked songs, playlists (with folders) and
   song prefs to one file, and import it back (merge, no duplicates).
3. **Download everything:** one ZIP of all liked songs and your playlists,
   in folders, with unsurfaced songs as small `.txt` info files.

## What exists

- Playlists ZIP: `usePlaylistZipDownload` in `PlaylistsView.tsx` builds ZIPs
  client-side (`lib/clientZip.ts`; backend ZIP jobs are off).
- Playlist export (M3U etc.): `lib/playlistExport.ts`.
- Liked songs: `LikedSongsView.tsx`, favorites in `lib/userApi.ts`.
- Playlist folders: `lib/playlistFolders.ts`; song prefs: `lib/songPrefs.ts`.
- Batch adds: `addSongsToPlaylist` (AGENTS.md 2026-11-03: keep offline sync
  in the batch function).

## Spotify import

1. **Backend** `POST /library/import/spotify/ {url}`: fetch the playlist's
   tracks server-side with Spotify's Web API client-credentials flow
   (`SPOTIFY_CLIENT_ID`/`SECRET` env vars; never commit them). Return
   `{name, tracks: [{title, artists, album, duration_ms}]}`. Rate limit per
   user. If no credentials are configured, return 501 and the client offers
   the file route only.
2. **File route:** accept a CSV from common Spotify export tools (columns
   like Track Name, Artist Name(s), Album Name, Duration), parsed
   client-side.
3. **Matching** (client, `lib/spotifyImport.ts`, pure + tests): keep tracks
   whose artists include Juice WRLD (or aliases); match to catalogue songs
   by normalized title (`normalizeSongTitle`), `track_titles`, and duration
   within ±3 s when lengths are known; released songs first. Show a review
   list: matched, ambiguous (pick one), not found.
4. Create the playlist with `addSongsToPlaylist` in one batch.

## Backup

1. `lib/libraryBackup.ts`: `exportLibrary()` → JSON
   `{version: 1, exported_at, liked: [ids], playlists: [{name, description,
   folder, items: [{kind, song_id|path+channel}]}], folders, prefs}`;
   `importLibrary(file)` merges: likes added, playlists created (suffix
   "(imported)" on name clashes), prefs only where empty here.
2. Signed out: the same against local storage.
3. Settings → Library or the Library view: Export / Import buttons.

## Download everything

1. Extend the ZIP builder: `Liked songs/` and one folder per playlist,
   files named `Artist - Title.ext`; songs without audio become `.txt` with
   the song's facts (era, producers, dates). Show progress and allow cancel.
2. Warn with the estimated size first; respect the browser's memory limits
   (stream with `client-zip` as now).

## Terminal

`import spotify <url|file>`, `library export [file]`,
`library import <file>`, `library zip` (desktop: save dialog via the
existing bridge; web: browser download).

## Done when

All three work on `app` and `web` (phones: export/import and Spotify; the
full ZIP may be desktop-only, say so).

## Watch out

- Donor and local entries can't go in shared playlists (AGENTS.md
  collaborative playlists); the importer must skip them for public ones.
- Never send the user's Spotify login anywhere: only public playlist links
  or files.
