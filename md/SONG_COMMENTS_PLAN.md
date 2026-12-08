# Plan: song comments, timed comments and a waveform seek bar

Written 2026-12-02, after comparing the app with juicewrld.io. Their song pages
have comments, comments pinned to a moment in the song, and a waveform seek bar
where those comments pop up as the song plays. This plan brings the same to
Unreleased in six phases. Phases 1–2 can ship on their own, and so can 3–5.

## Where things stand

- **Backend is written but not committed.** It's in `Chicken-Dinner`:
  `library/comments.py`, the `SongComment` and `SongCommentLike` models,
  migration `0010_song_comments.py`, `library/tests/test_song_comments.py` and
  `docs/26-song-comments.md`. It covers threads one level deep, likes, edit and
  delete, moderator delete, a 30-per-hour post limit, and a `song_comment`
  reply notice on the notifications socket.
- **It shares the checkout with other uncommitted work.** The WRLD footage
  changes are uncommitted in the same `Chicken-Dinner` checkout.
  `library/urls.py`, `library/admin.py` and the docs both touch have to be
  split when committing.
- **The client API is done, nothing else is.**
  `src/renderer/src/lib/songCommentsApi.ts` is untracked. There's no UI, no
  terminal command and no handling of the notice.
- **The seek bar is a plain range input** (`SeekRange` in
  `src/renderer/src/components/Player.tsx`). Nothing on the server produces
  waveform data.

## Phase 1: Land the backend

1. Commit only the comments files in `Chicken-Dinner` and leave the WRLD
   footage changes alone. For the files both touch, stage just the comments
   hunks.
2. `py_compile` the new files. Per AGENTS.md, `manage.py test` can't run on
   this machine, so say the tests weren't run.
3. Deploy the backend before any renderer change ships.

## Phase 2: Comments UI (`app`)

- **One `SongComments` component, used in two places:**
  - A **third side panel**, next to Now Playing and Queue in `SidePanels.tsx`.
    It follows the current track, and only catalogue songs get it (song id
    from `trackIdToSongId`).
  - A **Comments section on the track page** (`TrackView`, `/track/<id>`).
- **Player bar button** with the comment count; it opens the panel.
- **List:**
  - Top / New toggle (`GlassSegmented`), with more loading on scroll
    (`LoadMoreSentinel`).
  - Replies stay collapsed behind "View N replies" and fetch `/replies/` past
    50.
  - A thread whose top comment was deleted shows a placeholder.
- **Actions:**
  - Like is optimistic and rolls back if it fails.
  - Post and reply show a pending row.
  - Edit your own comments.
  - Delete your own, or anyone's if you can moderate (`can_moderate`). It asks
    first and is not optimistic.
  - Errors cover a 429 that says when you can post again (`Retry-After`), and
    the 1,000-character limit.
- **Signed out:** you can read, and the composer is a "Sign in to comment"
  button.
- **Cache per song at module level,** so the panel survives remounts (the WRLD
  lesson in AGENTS.md).
- **Reply notice:** a `song_comment` listener on `notificationSocket` puts an
  entry in the Notification Center plus a toast. Clicking it plays the song and
  opens the panel on that thread.
- **Terminal:** a `comments` command (list, post, reply, edit, rm, like,
  unlike) covering every `songCommentsApi` function. It must not reuse a chat
  slash command name. Then run `npm run terminal:check-coverage`.
- **Styling:** glass chrome per AGENTS.md §8 (`glassControls.ts`, panel as a
  `.glass-pane`).

## Phase 3: Timed comments (backend + client)

**Backend:**

- Add a nullable `position_ms` field to `SongComment`, for top-level comments
  only, in migration `0011`, written by hand from `0010`.
- `POST` accepts `position_ms`, and the server rejects values past the song's
  length.
- New endpoint `GET /library/songs/{id}/comments/summary/`, returning
  `{ total, timed: [...] }`. `timed` is capped, e.g. the 300 most-liked timed
  comments, and each entry carries `id`, `position_ms`, `body`, `author` and
  `like_count`.
- That one call per track change gives the button its count and the seek bar
  its markers, so no full comment page loads until the panel opens.
- Update `docs/26-song-comments.md`.

**Client:**

- When you write a comment while the song plays, the composer shows an
  "at 1:23" chip. It takes the playhead time when the box gets focus, and you
  can turn it off.
- The time on a comment seeks if that song is playing, otherwise it plays the
  song from that point.
- Terminal: `comments post --at 1:23`.

## Phase 4: Waveform seek bar

**Backend:**

- `GET /files/waveform/?path=&channel=` decodes the file with ffmpeg to 8 kHz
  mono and returns about 600 loudness bars (one byte each, base64) plus the
  duration.
- Results are cached on disk by path and modification time.
- A `manage.py build_waveforms` command pre-builds the catalogue.
- Requests on the spot are rate-limited, like `download-compressed`.

**Client:**

- `lib/waveformApi.ts`, plus a `WaveformSeek` component drawn on two stacked
  canvases: the unplayed bars, and the played bars in the accent colour.
- The played layer is revealed by changing its clip on its own layer, so the
  Player body never re-renders (same pattern as `ProgressFill`).
- The existing range input stays on top, invisible, so seeking, the keyboard
  and the current handlers keep working.
- The bar keeps one fixed height before and after its data loads, so nothing
  shifts.
- Hovering shows a line and the time at that point.
- If the waveform is missing or times out, it falls back to the plain bar.
  That covers local and donor files and 999 FM.
- Setting: Settings → Playback → Waveform seek bar, plus `set waveform-seek`,
  with a `SETTINGS_SEARCH_INDEX` entry, and it goes in `SYNC_KEYS`
  (`lib/windowSync.ts`).

## Phase 5: Comments on the waveform

- Small avatars just above the bar at each comment's time. Ones that overlap
  merge into a "+3" bubble.
- Hovering one shows the comment.
- While the song plays, a comment pops up as a speech bubble when the playhead
  reaches it. Only one shows at a time.
- It reads `currentTime` in its own small subscriber, the same pattern as
  `ElapsedTime`.
- Animation uses only transform and opacity, and respects reduced motion.
- Clicking a comment opens the panel on it.
- Settings: "Comments on the seek bar" and "Comment pop-ups", both with `set`
  commands, both in `SYNC_KEYS`.

## Phase 6: Port and checks

- Port to `web`: the same desktop components, with the comments panel as a
  full-screen sheet on phones and markers only (no pop-ups) on the phone seek
  bar. Log it in `md/RELAY_LOG.md`.
- Checks for each phase: `npm run build` and `npm run terminal:check-coverage`
  on `app` and `web`, and `py_compile` on the backend.

## Decisions

- **Timed comments are optional.** A comment from the player gets a time by
  default and you can turn it off. A comment from the track page has none.
  SoundCloud forces a time on every comment, which makes general comments
  awkward.
- **Waveforms are built on the server.** Building them in the app would mean
  downloading the whole file before showing anything, and some session WAVs
  are around 190 MB.
