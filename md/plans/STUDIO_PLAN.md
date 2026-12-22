# Plan: Studio (Session Maker to stable, vocal separation, remasters)

Read `md/plans/README.md` (shared rules) and `AGENTS.md` first.
Backend doc: `docs/44-studio.md`.

## Goal

Grow the beta's Session Maker into **Studio**: open Juice's real studio
sessions, mix takes over the beat, add effects, and post the edit for the
community. Add **vocal separation** (split a snippet or file into vocal and
instrumental) and a **remaster** mode (an unsurfaced song's instrumental on
the beat track, its snippets' vocals as takes). Then bring it from `beta` to
stable `app`.

## What exists

- **Session Maker on `beta`** (`music-player-beta/`):
  `components/SessionMakerView.tsx` (~3,900 lines: tracks, clips, mute,
  solo, pan, volume, loop, clip speed, undo, clipboard),
  `SessionFileExplorer.tsx`, `lib/sessionMaker.ts` (reads session zips by
  byte range from `Studio Sessions/`, places takes by their BWF `bext`
  TimeReference), `lib/nativeSession.ts` (a native audio host on Windows),
  `lib/sessionMakerOpen.ts`.
- **The beta worktree is broken**: `music-player-beta/.git` points at
  `C:/Users/latif/Claude/Projects/Unreleased/unreleased-app/.git/worktrees/…`
  (the old location). Repair it first from `unreleased-app` with
  `git worktree repair ../music-player-beta` (AGENTS.md §2), then check
  `git branch --show-current` (`git worktree list` shows `session-maker`).
- **Studio Sessions in Files:** 531 zips under `Studio Sessions/<era>/`.
- **Posting edits:** Community edits (`CommunityEditSubmitModal`,
  `lib/communityEditsApi.ts`, `docs/23-community-edits.md`) already accept
  remixes and edits with similarity checks. Studio posts go through it.
- **Snippets** in Files (`SNIPPETS_PLAN.md`) and instrumentals in
  `Instrumentals/` (836 files) supply remaster material.

## Phase 1: separation service (backend)

1. A job queue for separation: `POST /studio/separate/ {path, channel}` →
   job id; `GET /studio/separate/{id}/` → status, position in line,
   progress, and when done the vocal and instrumental as files (cached by
   source hash, so the same snippet is separated once).
2. Model: Mel-Band RoFormer (MIT-licensed weights; check the license of the
   exact checkpoint) via an existing open-source runner, on the server's
   GPU if present, CPU otherwise. Same queue pattern as lyrics generation
   (`docs/20-lyrics-generation.md`, `accounts/whisper_lyrics.py`) — reuse it.
3. Pre-separate snippets of unsurfaced songs that have instrumentals, in
   the background, so remasters open ready.
4. Limits: signed-in only, a few jobs per hour per user, max length 10 min.

## Phase 2: Studio features (on `beta`)

1. **Remaster mode:** "Remaster" on an unsurfaced song with an instrumental
   opens Studio with the instrumental on the beat track and each snippet as a
   take (separated vocal when ready, original otherwise). Right-click a take
   → Separate.
2. **Effects:** per-track EQ, compression, reverb, delay, a doubler (2 or 4
   detuned, delayed copies spread wide) and drive (soft/tube/tape/hard).
   Build with Web Audio nodes; on Windows the native host may already have
   its own chain, so check `nativeSession.ts` before duplicating.
3. **Export and post:** render to WAV/MP3 offline (`OfflineAudioContext`),
   then "Post to the community" opens `CommunityEditSubmitModal` prefilled
   (song, title, kind "studio edit").
4. **Projects:** save and reopen projects (JSON with take references, not
   audio) locally and, signed in, on the account
   (`/studio/projects/` CRUD).
5. **Profiles:** posted edits listed on the user's profile.

## Phase 3: to stable

Port Studio from `beta` to `app` (and `web` without the native host), record
it in `RELAY_LOG.md`, and add terminal commands: `studio open <song>`,
`studio separate <path>`, `studio jobs`, `studio projects`.

## Done when

Separation jobs run and cache, remasters open with vocals ready, edits can
be exported and posted, and Studio ships on `app` and `web`.

## Watch out

- Studio runs heavy audio work: keep decoding and analysis off the main
  thread (workers), as the native host does on Windows.
- Respect file sizes: session zips can be 250 MB+; keep reading by byte range.
- Posted remasters must be labelled as fan remasters wherever they play.
