# Plan: snippets and footage

Read `md/plans/README.md` (shared rules) and `AGENTS.md` first.
Backend doc: `docs/27-snippets.md`.

## Goal

Make Juice's snippets (short previews of songs, mostly from Instagram, lives,
studio clips) first-class: a Snippets page, a snippets section on every song
that has them, and a Footage page for lives, shows, interviews and
freestyles. Snippets are one of the most visited parts of fan archives.

## What exists

- **The files are already there.** The primary channel's Files has
  `Snippets/<era folder>/<song folder>/<clip>.mp4|.mov`: 3,406 videos
  (2,609 mp4, 797 mov) on 2026-12-02. Era folders are numbered
  (`1. Juiced Up The EP` … `11. Posthumous`, `12. Unknown`, `13. Session`).
  Song folder names are the song title plus alternate titles in brackets,
  e.g. `2MININHELL (Pt. 1) (2 Minutes In Hell) (Lose Me)`.
- **`Footage/`** has 1,210 files: `Footage/Youtube/<year>/<date>/` (the
  official uploads, already used by `lib/musicVideos.ts`),
  `Footage/Freestyles/` (192), `Footage/vaultofjuice lives/`, and loose
  files like `Bad Boy behind the scenes.mp4`.
- **`Song.snippets`** (JSONField) exists but is empty on every song.
- `lib/musicVideos.ts` already matches files to songs by title;
  `lib/wrldFootage.ts` plays clips; `MediaLightbox.tsx` shows media.
- `/files/download-compressed/` can extract a video's sound (AGENTS.md,
  music videos).

## Backend

1. **Snippet index.** A management command `index_snippets` walks
   `Snippets/` in the primary channel and matches each song folder to a
   catalogue song:
   - Normalize like `normalizeSongTitle` in the app (case, punctuation,
     `feat.`, apostrophes), compare the folder's main title and each
     bracketed alternate against `name` and `track_titles`.
   - Prefer songs in the same era as the folder.
   - Record confidence (`exact`, `alt-title`, `fuzzy`) and leave unmatched
     folders unlinked rather than guessing.
2. **Model** `SongSnippet` (in `juicewrld`): `song` (nullable FK), `path`,
   `channel`, `era_folder`, `folder_title`, `duration_s`, `kind`
   (`snippet`, `instagram_live`, `studio`, `concert`, `interview`,
   `freestyle`, `other`; default `snippet`), `match_confidence`,
   `created_at` (file mtime), `view_count`. Duration comes from `ffprobe`.
   Re-running the command updates rows by path and removes rows for deleted
   files.
3. **Endpoints:**
   - `GET /snippets/?song=<id>&era=&kind=&q=&sort=new|views&page=` paginated.
   - `GET /snippets/{id}/` with the song summary.
   - `POST /snippets/{id}/view/` (counted once per IP per hour).
   - Song detail and list responses gain `snippet_count` (annotate it; don't
     add a query per row).
   - Trusted accounts: `PATCH /snippets/{id}/` to set `song` and `kind`
     (`IsCatalogManagerOrAdmin`). Anyone signed in can suggest a fix,
     which a trusted account approves (a small suggestion model, or the
     proposal flow if it fits). This fixes bad matches.
4. Keep `Song.snippets` as is; don't repurpose it.
5. Run `index_snippets` from the same place other periodic jobs run (see
   `run.sh`), or after Files uploads to `Snippets/`.

## Client

1. **`lib/snippetsApi.ts`** for the endpoints above.
2. **Song page section** (`TrackView.tsx` and `SongInfoModal.tsx`): "Snippets
   (N)", newest first, each a thumbnail card (`/files/image-thumbnail/`
   won't work for video; use a poster frame from `<video preload="metadata">`
   or a backend thumbnail if one exists) that plays in `MediaLightbox`.
   Show kind and date.
3. **Snippets page** (`snippets` view, `/snippets`): grid with filters (era,
   kind), search, sort (newest, most viewed), virtualized (`useGridMetrics`,
   AGENTS.md 2026-11-14 entry). Each card links to its song.
4. **Footage page** (`footage` view, `/snippets/footage`): sections for
   freestyles, lives, interviews and studio clips from `Footage/`, by the
   folder they're in. Official YouTube uploads link to the song's music video
   where `lib/musicVideos.ts` already matched it.
5. **Tracker:** a "has snippets" filter and `has:snippets` in
   `lib/trackerSearch.ts` (coordinate with `SEARCH_PLAN.md`).
6. **Play as audio:** a snippet's menu can queue its sound
   (`/files/download-compressed/` on the video path) as a track, the way
   comp files play.
7. **Fixes:** on a snippet card, "Wrong song?" opens a song picker. Trusted
   accounts' changes apply at once; everyone else's go in as a suggestion.
   Change the kind the same way.
8. **Terminal:** `snippets [song] [--era] [--kind] [--sort]`,
   `snippet <id>`, `snippet link <id> <song>`, `snippet kind <id> <kind>`,
   `open snippets`, `open footage`.
9. Home: a "Newest snippets" row (optional section in `homeSections.tsx`).

## Done when

- Every matched song shows its snippets, and unmatched folders are listed for
  trusted accounts (an admin tab or `snippet unmatched` in the terminal).
- Snippets and Footage pages work on desktop and phone, on `app` and `web`.

## Watch out

- `.mov` files may not play in Chromium (codec). Check a sample; if they
  don't, transcode on upload or serve the compressed audio only for those.
- Don't load 3,400 `<video>` elements: virtualize and only create a video on
  open.
- Read media through `buildStreamUrl` with the channel, never a hard-coded
  base URL.
