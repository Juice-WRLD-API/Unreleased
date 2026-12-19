# Plan: cover art gallery

Read `md/plans/README.md` (shared rules) and `AGENTS.md` first.
Backend doc: `docs/38-cover-gallery.md`.

## Goal

A browsable gallery of every fan-made and official cover in Files, grouped by
song and by artist, with full-size downloads and "Use as my cover" (sets the
song's personal cover). Song pages show a "Covers" strip.

## What exists

- **Files:** `Cover Arts/<artist>/<song title>[ variant].jpg|png`, 7,434
  files on 2026-12-02 (Rashy 1,697, Raiden 1,031, AGreatIstone 514, …).
  File names are song titles plus variants like `No Text`, `alt`, `v2`.
- **Submissions:** `CoverArtSubmission` (`docs/22-cover-art.md`,
  `lib/coverArtApi.ts`) files approved covers at
  `Cover Arts/Community-Made/<era>/<song>/<song>.png` in the community
  channel (`<uuid>/` folders until 2026-12-16). **Artist folders** (`lib/artistCoversApi.ts`, `ArtistCovers.tsx`,
  `ArtistApply.tsx`) let approved artists upload to
  `Cover Arts/<artist_folder>/`.
- **Matching covers to songs already exists client-side:**
  `searchCoverImages` in `lib/coverSuggestions.ts` (for "rotate suggested
  covers"). Reuse its matching rules on the server.
- **Personal covers:** `songPrefs.cover_url` (`lib/songPrefs.ts`) and
  `resolvePrefCoverUrl` / `buildImageUrl` in `lib/juicewrldApi.ts`.
- **Thumbnails:** `/files/image-thumbnail/` 404s for real images; use
  `/files/download/?…&small=1` as the fallback (AGENTS.md §3). Some covers
  are 30 MB PNGs.

## Backend

1. **Index:** management command `index_covers` over `Cover Arts/` in every
   channel: artist (folder), song match (title rules from
   `coverSuggestions.ts`, plus `track_titles`), variant label (`no text`,
   `alt`, `v2`…), width/height (read the image header only), size.
   Model `CoverImage` (path, channel, artist, song nullable, variant, w, h,
   bytes, mtime). Re-run after uploads (hook the artist upload and
   submission approval paths too).
2. **Endpoints:**
   - `GET /covers/?song=&artist=&q=&sort=az|new&page=` (paginated, with a
     thumbnail URL that is known to work).
   - `GET /covers/artists/` (artist, count, sample).
   - `GET /songs/{id}/covers/` (official era/album cover first, then fan
     covers).
   - `PATCH /covers/{id}/` for trusted accounts to fix the song match;
     anyone signed in can suggest a fix.
3. **Thumbnails:** pre-generate small WebP thumbnails (e.g. 320 px) into the
   existing thumbnails folder during indexing so the gallery never asks for
   full-size images.

## Client

1. **`lib/coverGalleryApi.ts`.**
2. **Covers page** (`covers`, `/covers`): grid (virtualized with
   `useGridMetrics`), filters (artist, song search), sort; artist chips with
   counts. Phone uses `.glass-card` tiles.
3. **Cover viewer:** large view in `MediaLightbox`, artist, song, size,
   buttons: Download full size, Use as my cover (sets `songPrefs.cover_url`
   optimistically, rolls back on failure), Open song.
4. **Song page:** "Covers (N)" strip with the same actions.
5. **Artist page:** if `DISCOVERY_PLAN.md` lands, cover artists become
   people with a covers tab; until then the artist filter is enough.
6. **Terminal:** `covers [--song] [--artist]`, `cover use <song> <coverId>`,
   `cover link <coverId> <song>`, `open covers`.

## Done when

Every indexed cover is browsable and downloadable, song pages show theirs,
and "Use as my cover" works on `app` and `web`.

## Watch out

- Never let a full-size cover be the only URL tried; use `FallbackImg` with
  `stallMs` (AGENTS.md 2026-11-14).
- Credit the artist on every cover.
