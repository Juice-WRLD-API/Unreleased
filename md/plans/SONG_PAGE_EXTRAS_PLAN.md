# Plan: song page extras (listening now, also played, same day, missing facts, video links)

Read `md/plans/README.md` (shared rules) and `AGENTS.md` first.
Backend doc: `docs/33-song-page-extras.md`.

## Goal

Make each song page feel alive and connected:

1. **Listening now:** "3 listening now" on songs, plus how many people are
   on the app.
2. **Listeners also played:** songs most often played by the same people.
3. **Recorded the same day:** other songs with the same recording date.
4. **Missing facts:** what the page still lacks (producers, dates, leaker…),
   each linking to the editor.
5. **Video links:** YouTube and SoundCloud uploads of the song with view
   counts.

## What exists

- Song page: `TrackView.tsx` (`/track/<id>`) and `SongInfoModal.tsx`.
- Plays: `ListeningPlay` (per user, `song` = internal id) and `SongPlay`
  (anonymous). Top songs: `/plays/top-songs/` (`lib/songChartsApi.ts`).
- Dates: `songDates` in `lib/onThisDay.ts` parses `record_dates` etc.
- Editor proposals: `lib/userApi.ts`, `EditorPage.tsx`,
  `docs/10-editor-workflow.md`.
- No presence system. Redis runs with the backend (`run.sh`).

## Backend

1. **Presence:**
   - `POST /presence/ {song_id|null, view}` from the main window every 30 s
     while the app is visible (anonymous allowed, keyed by a random client
     id; signed-in users by account). Store in Redis with a 75 s TTL:
     a hash of client → song and a sorted set per song.
   - `GET /presence/?songs=1,2,3` → `{online, songs: {id: count}}`.
   - `GET /presence/top/?limit=10` → most-listened songs right now.
   - Never expose who is listening, only counts (unless
     `XP_LEVELS_PLAN.md` adds an opt-in online list later).
2. **Also played:** nightly job computing, per song, the top 12 co-played
   songs (users who played both within 30 days, Jaccard-weighted) from
   `ListeningPlay`; store in a `SongRelated` table.
   `GET /songs/{id}/related/` → `{also_played: [...], same_day: [...]}`.
3. **Same day:** computed from parsed recording dates (port the label rules
   of `songDates`, only `Recorded` lines, exact days only) into a
   `recorded_on` date column filled by a management command and on save.
4. **Missing facts:** a pure function listing empty or `N/A` fields among
   `producers`, `engineers`, `record_dates`, `date_leaked`, `leak_type`,
   `recording_locations`, `lyrics`, `bpm`, `key`. Return it in song detail
   as `missing: [...]`, and `GET /songs/missing/?era=&field=&page=` for a
   browse list (used by `COMMUNITY_EDITING_PLAN.md`).
5. **Video links:**
   - `SongLink` (song, url, platform `youtube|soundcloud`, title, status
     `pending|approved|rejected`, submitted_by, stats JSON, stats_at).
   - Anyone signed in submits, trusted accounts approve (admin queue tab
     with `adminQueue.tsx`).
   - A daily job refreshes views/likes/comments: YouTube Data API key from
     settings (env var, never committed); SoundCloud from its public
     widget/oEmbed data, or skip stats if unavailable.
   - `GET /songs/{id}/links/`, `POST /songs/{id}/links/`, admin review.

## Client

1. **Presence:** `lib/presenceApi.ts`, a heartbeat in the main window only
   (like `startOutageMonitor`), paused when hidden. Badges: a small
   "N listening" pill on song pages and Tracker rows that are on screen
   (batch the ids of visible rows, refresh every 30 s). "N online" in the
   sidebar footer or Home.
2. **Related:** two rows on the song page, "Listeners also played" and
   "Recorded the same day", as playable song cards.
3. **Missing facts:** under the song's buttons, "3 facts missing" opens a
   list; each item opens the song editor on that field, which sends a
   proposal for a trusted account to approve (signed out: "Sign in to
   suggest an edit").
4. **Links:** a Links card listing uploads with platform icon, views, likes;
   "Add a link" form.
5. **Terminal:** `listening [song]`, `online`, `related <song>`,
   `missing <song>`, `missing list [--era] [--field]`, `links <song>`,
   `link add <song> <url>`, `link review <id> approve|reject`.

## Done when

All five blocks show on the song page on `app` and `web`, with presence
counts updating while the page is open.

## Watch out

- Presence heartbeats from pop-out windows would double-count: main window
  only.
- Keep the presence endpoint cheap and cached; it's polled by every client.
