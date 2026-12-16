# Plan: lyric annotations

Read `md/plans/README.md` (shared rules) and `AGENTS.md` first.
Backend doc: `docs/32-lyric-annotations.md`.

## Goal

Community notes on lyric lines, Genius-style: select a line (or a few) in a
song's lyrics and explain what it means or references. Annotated lines are
marked in every lyrics view; tapping one shows the note.

## What exists

- Lyrics: `song.lyrics` (plain) and `song.synced_lyrics` (LRC, maybe with
  word tags). `parseLrc` in `lib/lyrics.ts` turns them into lines; the views
  are `LyricsDisplay.tsx`, `LyricStageView.tsx`, Now Playing, WRLD and the
  Desktop lyric styles.
- Lyrics get edited, so line numbers move. Annotations must survive edits.

## Backend

1. **Model** `LyricAnnotation` (in `library`): `song`, `user`, `anchor_text`
   (the exact line text, normalized), `anchor_index` (line index when
   written), `span` (number of lines, 1–4), `body` (markdown-lite, max
   2,000), `status` (`pending`, `approved`, `rejected`), `reviewed_by`,
   `created_at`, `edited_at`, `upvotes` (denormalized).
2. **Review:** anyone signed in can write one; it starts `pending`, and
   trusted accounts (managers, admins) approve or reject it in a new admin
   queue tab built from `components/adminQueue.tsx` (`QueuePage`,
   `QueueCard`; add it to `GROUPS` and `ICONS` in `AdminSidebar.tsx`).
   Trusted accounts' own go live at once.
3. **Anchoring:** clients resolve an annotation by finding `anchor_text` in
   the current lyrics (nearest to `anchor_index` when it repeats). If it's
   gone, the annotation is "detached" and only shows in the list, not on a
   line.
4. **Endpoints:** `GET /library/songs/{id}/annotations/` (approved, plus the
   caller's pending), `POST` same, `PATCH/DELETE /library/annotations/{id}/`,
   `PUT/DELETE /library/annotations/{id}/vote/`, admin
   `GET /library/annotations/pending/` and
   `POST /library/annotations/{id}/review/ {approve|reject, note}`.

## Client

1. **`lib/annotationsApi.ts`** and `lib/annotationAnchors.ts` (pure:
   match annotations to parsed lines; unit-testable).
2. **Lyrics views:** a subtle underline or dot on annotated lines in
   `LyricsDisplay` and the song page's lyrics. Tap opens a popover with the
   note, author, votes. Don't add markers to WRLD or Desktop lyric styles in
   the first pass (keep them clean); add a setting later if wanted.
3. **Writing:** in the song page's lyrics, select lines → "Annotate" →
   form. Show "Waiting for review" on your pending ones.
4. **Admin queue tab** `annotations`.
5. **Terminal:** `annotations <song>`, `annotate <song> <line#> [--span n] -- text`,
   `annotation edit|rm|vote <id>`, `annotation review <id> approve|reject`.

## Done when

Annotations can be written, reviewed, shown on their lines and survive a
lyrics edit that doesn't change the annotated line.

## Watch out

- Word-timed LRC lines: match on `line.text` (word tags already stripped by
  `parseLrc`), not the raw LRC.
- Popovers inside glass panes: AGENTS.md "backdrop-filter pins fixed
  children" — portal the popover.
