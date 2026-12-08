# Plan: star ratings and reviews

Read `md/plans/README.md` (shared rules) and `AGENTS.md` first.
Backend doc: `docs/31-ratings-and-reviews.md`.

## Goal

Listeners rate songs 1–5 stars and can add a short written review. Songs
show the average and count; reviews can be marked helpful and replied to
once. Charts later get a "best rated" list (`CHARTS_DNA_PLAN.md`).

## What exists

- Song comments (`md/SONG_COMMENTS_PLAN.md`, backend `library/comments.py`)
  are the closest pattern: same app, same auth, same moderation rules. Read
  that code and reuse its helpers (author payload, URL avatars only,
  moderator checks, rate limiting).
- Nothing for ratings in the app or backend.

## Backend

1. **Models** (in `library`):
   - `SongRating`: `song`, `user`, `stars` (1–5), `review` (text, optional,
     max 2,000), `created_at`, `edited_at`; unique per (song, user).
   - `SongRatingHelpful`: (rating, user) unique.
   - Optional: one reply per review from anyone, or reuse a `parent` FK
     with one level, like comments.
2. **Aggregates:** `Song` gets denormalized `rating_avg` and `rating_count`,
   updated on write. Detail and list payloads include them.
3. **Endpoints:**
   - `GET /library/songs/{id}/ratings/?sort=helpful|new&page=` (reviews only,
     plus a histogram `{1: n, …, 5: n}` and the caller's own rating).
   - `PUT /library/songs/{id}/rating/ {stars, review?}`, `DELETE` same path.
   - `PUT/DELETE /library/ratings/{id}/helpful/`.
   - `DELETE /library/ratings/{id}/` by a moderator (manager or admin).
   - `GET /library/ratings/top/?min_count=10&era=` for best-rated lists
     (Bayesian average so 1 five-star doesn't top the chart).
4. Rate limit writes per user; reviews go through the same word filter
   comments use, if any.
5. If `XP_LEVELS_PLAN.md` has landed, call `award_xp` once per song rated.

## Client

1. **`lib/ratingsApi.ts`.**
2. **Song page block:** average, count, histogram bars, your own stars
   (tap to set, optimistic with rollback), "Write a review" opening a small
   form, top reviews with helpful buttons, "All reviews" opening a list.
3. **Small stars** (average) on Tracker rows and song cards, behind a
   setting if it crowds the row.
4. **Song context menu:** "Rate…" opens the stars inline.
5. **Terminal:** `rate <song> <1-5> [-- review]`, `unrate <song>`,
   `ratings <song> [--sort]`, `rating helpful <id>`, `ratings top`.

## Done when

Rating, reviewing, helpful votes and moderator delete work on `app` and
`web`, and averages show on the song page and rows.

## Watch out

- Keep the stars control keyboard-accessible (arrow keys, labelled).
- Signed out: show the average, prompt to sign in on tap.
