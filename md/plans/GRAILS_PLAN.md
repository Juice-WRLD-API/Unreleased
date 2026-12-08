# Plan: grails (most-wanted unsurfaced songs)

Read `md/plans/README.md` (shared rules) and `AGENTS.md` first.
Backend doc: `docs/29-grails.md`.

## Goal

Fans mark the unsurfaced songs they want most ("grail" them). A ranked
Grails page shows the most wanted, each song shows how many people grail it,
and your own grails are a list in your Library.

## What exists

- `category: "unsurfaced"` marks songs that are known but never leaked (403
  rows on 2026-12-02, versions included). Versions of one song share a
  version group (`/versions/`).
- Favorites (`library` app, `FavoriteTrack`) are the model to copy for a
  per-user toggle, and `lib/optimisticPlaylist.ts` shows the optimistic
  pattern.

## Backend

1. **Model** `SongGrail` (in `library`): `song` FK, `user` FK (nullable),
   `anon_key` (nullable, hashed), `created_at`; unique per (song, user) and
   per (song, anon_key).
2. **Signed-out grails:** allow them, keyed by a random id the client keeps
   in `localStorage`, hashed server-side, rate-limited per IP. When that
   browser signs in, `POST /grails/claim/ {anon_key}` moves its grails to
   the account (skipping duplicates).
3. **Only unsurfaced songs** can be grailed (400 otherwise). A song that
   leaks keeps its grails for history but drops out of the ranking; add
   `surfaced_at` handling by reading `category` at query time.
4. **Endpoints:**
   - `GET /grails/?era=&q=&sort=top|az&group=song|version&page=`: ranked,
     with `grail_count` and `grailed` (by the caller).
   - `PUT /grails/{song_id}/` and `DELETE /grails/{song_id}/` (idempotent),
     returning `{grailed, grail_count}`.
   - `GET /grails/mine/`.
   - Song payloads gain `grail_count` on detail.
   - `group=song` folds versions of one version group into one row (sum of
     distinct users).

## Client

1. **`lib/grailsApi.ts`**, with the anon key in `localStorage`
   (`unreleased:grailKey`) and the claim call after sign-in
   (`loadAccount`).
2. **Trophy button** on unsurfaced songs: song rows in Tracker, the song page,
   the song context menu. Optimistic toggle with rollback (AGENTS.md §8).
3. **Grails page** (`grails` view, `/grails`): ranked list with counts, era
   filter, search, A–Z sort, songs/versions toggle (`GlassSegmented`).
4. **Library:** a Grails list next to Liked songs (`LikedSongsView` pattern).
5. **Home:** optional "Most-wanted" row (top 8).
6. **Tracker:** `is:grailed` / `sort:grails` filters (coordinate with
   `SEARCH_PLAN.md`).
7. **Terminal:** `grails [--era] [--sort] [--versions]`, `grail <song>`,
   `ungrail <song>`, `grails mine`, `open grails`.

## Done when

- Grailing works signed in and out on `app` and `web`, and signed-out
  grails move to the account on sign-in.

## Watch out

- Cache the ranking server-side for a minute or two; it's a hot public
  endpoint.
- Don't show playable buttons on unsurfaced songs that have no audio.
