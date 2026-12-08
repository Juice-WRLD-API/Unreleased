# Plan: radio stations (file type, era, mood)

Read `md/plans/README.md` (shared rules) and `AGENTS.md` first.
Backend doc: `docs/35-radio-stations.md`.

## Goal

A Stations page: pick a station and the player keeps queueing random songs
that fit it, skipping ones you heard lately. Stations by **file type** (all,
released only, full leaks, OG files, CDQ, instrumentals, studio sessions,
session edits, remasters), by **era**, and by **mood** (heartbroken, in love,
hype, in my head, reflective), with moods picked from the lyrics.

## What exists

- **Song radio:** `startRadio(track, filter)` in `store/queueSlice.ts`
  already keeps queueing songs that match a filter
  (`{category, era, search, total}`). Read it fully before adding anything:
  stations should be new filters on this, not a second radio engine.
- **999 FM** is the live radio (`RadioFmPlayer`); stations are personal and
  on-demand, a different thing. Don't mix them.
- `GET /radio/random/` returns a random playable song.
- Files folders for types: `Original Files/`, `Instrumentals/`,
  `Session Edits/`, `Studio Sessions/` (zips; not playable as tracks),
  `Remixes & Edits/` in the primary channel.

## Backend

1. **Station catalogue** `GET /radio/stations/` → groups of stations
   `{id, name, description, count}`. Counts from cached queries.
2. **Station queue** `GET /radio/stations/{id}/next/?exclude=<ids>&n=10`
   returns playable tracks: catalogue songs with a path, or comp files
   (path + channel) for file-type stations like instrumentals and session
   edits.
3. **Moods:** a management command `tag_moods` that tags songs with lyrics
   into 0–2 moods. Use the local model server the support bot already uses
   (`support-bot/`, `.env` settings) or a keyword baseline if it's not
   reachable. Store in a `SongMood` table (song, mood, score, source).
   Trusted accounts can correct a mood (`PATCH`); anyone signed in can
   suggest one.
4. Cache station membership lists; recompute after catalogue syncs.

## Client

1. **`lib/stationsApi.ts`.**
2. Extend `startRadio` with a station source: the queue asks the station
   endpoint for the next batch, excludes the last ~100 played
   (`recentTracks`/`listeningPlays`), and keeps the existing radio UI
   (radio mode badge, stop radio).
3. **Stations page** (`stations` view, `/radio`): sections for type, era,
   mood; each a tile with era/mood art and count; tap starts it.
4. Home → Tools or Home row: "Start a station".
5. **Terminal:** `stations`, `station <id>`, `mood <song> [set <mood>]`,
   `open stations`.

## Done when

Every station starts and keeps playing without repeats on `app` and `web`,
moods are tagged for songs with lyrics, and trusted accounts can fix them.

## Watch out

- Comp files from non-primary channels need `&channel=`; go through
  `buildStreamUrl`.
- Don't let station batches trigger the Remember queue save on every
  append (see AGENTS.md 2026-10-23).
