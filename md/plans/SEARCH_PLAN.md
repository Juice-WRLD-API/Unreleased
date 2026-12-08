# Plan: smarter search (beats, loops, kits, OG files, BPM, has/is filters)

Read `md/plans/README.md` (shared rules) and `AGENTS.md` first.
Backend doc: `docs/41-search.md` (only if the backend changes).

## Goal

Find songs by what they were made from and by facts, from the Tracker box
and the global search:

- `beat:"Score"` (the instrumental's name), `loop:"Skies"`, `midi:"Fleet"`,
  `kit:"Bolt"`, `pack:"late december"`.
- `og:"remember me"` (an OG file's name, from `file_names`).
- `bpm:140-160`, `bpm:>150`, `key:"A minor"`, `mode:minor` (data from
  `BPM_KEY_PLAN.md`).
- `has:snippets|lyrics|synced|instrumental|session|audio|groupbuy`,
  `is:grailed|liked|leaked|unsurfaced|released`.
- Global search gets a **Beats** group: each beat name with how many songs
  use it; opening it lists them all.

## What exists

- `lib/trackerSearch.ts`: field-qualified search (`FIELD_DEFS`, aliases,
  `SEARCH_FIELD_HELP`, `sort:`), applied client-side over the catalogue in
  `ApiTrackerView`'s fetch-all mode. Fields include `instrumental`, `files`,
  `session`, `key` (which today reads another field; check before reusing
  the name).
- `SearchHelpPopover.tsx` shows the syntax.
- `song.instrumentals` holds labelled lines, e.g.
  `Instrumental: NM - Cite 150BPM\nMIDI: Fleet\nLoop Stems: Nick Mira - Skies\nLoop Kit: Nick Mira - Bolt\nBeat Pack: juice december: late december`
  (or `N/A`). `song.file_names` holds lines like
  `Session Title: NM cite juerce.ptx`.

## Work

1. **Parser:** `lib/beatCredits.ts` (pure, unit-tested with real examples
   from the catalogue): parse `instrumentals` into
   `{instrumental, midi, loopStems, loopKit, beatPack}` and `file_names`
   into labelled entries. Handle missing labels, `N/A`, several lines per
   label.
2. **Fields:** add `beat`, `loop`, `midi`, `kit`, `pack`, `og` to
   `FIELD_DEFS` with help examples. Numeric ranges for `bpm` (`a-b`, `>`,
   `<`). `has:`/`is:` as boolean filters (`is:liked` reads favorites,
   `is:grailed` reads grails if that plan landed; skip unknown ones
   quietly).
3. **Beats index:** build a map beat name → songs from the parser over
   `loadAllSongs()` (memoized per catalogue load). Global search shows a
   Beats group when the query matches a beat name; selecting it runs
   `beat:"<name>"` in the Tracker.
4. **Song page:** beat, MIDI, loop and kit names become links that run that
   search.
5. **Help:** update `SEARCH_FIELD_HELP` and the popover.
6. **Terminal:** the existing tracker search command accepts the new fields
   (check `lib/terminal/catalog.ts`); add `beats [query]` listing beats with
   counts.
7. **CLI:** note in the final report that `unreleased-cli` picks this up on
   its next `npm run sync` only if it compiles `trackerSearch.ts`.

## Done when

All the fields work in the Tracker and terminal on `app` and `web`, the
Beats group appears in global search, and the parser has tests.

## Watch out

- No new big regex alternations over the catalogue (AGENTS.md 2026-11-21);
  use maps.
- Keep the search fast on phones: build the indexes once per catalogue
  load, not per keystroke.
