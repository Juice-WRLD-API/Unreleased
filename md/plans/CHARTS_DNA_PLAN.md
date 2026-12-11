# Plan: richer charts and a listening DNA card

Read `md/plans/README.md` (shared rules) and `AGENTS.md` first.
Backend doc: `docs/39-charts.md`.

## Goal

1. **Charts:** a full Top 100 page with ranges (7 days, 30 days, all time),
   lists (most played, most liked, best rated, plays everywhere, Last.fm),
   filters (status, era), minutes listened and listener counts, rank
   movement, and top albums and producers.
2. **DNA:** a personal "listening fingerprint": the eras you live in, how
   deep you dig (released vs leaks vs sessions), top songs and habits, earned
   tags (e.g. "Grail Hunter", "Deep Cut Specialist", "<Era> Loyalist"), for
   this month, 30 days, this year or all time, with an image card to share.

## What exists

- `/plays/top-songs/?range=7d|30d|all&sort=plays|likes`
  (`lib/songChartsApi.ts`, `SongChartCard.tsx`, `rankMovement`).
- Personal stats: Wrapped (`StatsView.tsx`, `lib/listeningStats.ts`,
  `lib/listeningPlays.ts`), Tracker's Statistics tab.
- Last.fm scrobbling (`lib/lastfm.ts`), which means a Last.fm API key exists
  in config (never print it).
- Sharing images: `NowPlayingSharer.tsx`, `ShareLyricsModal.tsx` already
  render share cards; reuse their approach.
- Best rated needs `SONG_RATINGS_PLAN.md`; grails tags need
  `GRAILS_PLAN.md`. Hide those parts until they exist.

## Backend

1. Extend `/plays/top-songs/` with `limit` (up to 100), `category`, `era`,
   and per row `minutes` and `listeners` (distinct users or client ids).
   Keep the old response fields so current clients still work.
2. `GET /plays/top-albums/` and `/plays/top-producers/` for the same
   ranges.
3. **Everywhere:** a daily job storing per-song external counts:
   Spotify streams (only if an official source is usable; otherwise skip),
   YouTube views for official uploads (YouTube Data API key from env), and
   Last.fm `track.getInfo` playcount and listeners. `SongExternalStats`
   (song, source, count, listeners, fetched_at).
   `GET /charts/everywhere/` and `/charts/lastfm/`.
4. **DNA:** computed client-side from `listeningPlays` where possible (it
   already has every credited play). Add a server endpoint only if the
   client can't get the catalogue facts cheaply.

## Client

1. **Charts page** (`charts`, `/charts`): range and list switches
   (`GlassSegmented`), status and era filters, Play / Shuffle the chart,
   rows with rank, movement, plays, minutes, listeners; "Top albums" and
   "Top producers" sections. A "How the chart counts" note (plays count
   after the app's credit rule).
2. **DNA page** (`dna`, `/dna`): period switch; era breakdown (era colors
   from `lib/eraPalettes.ts`); depth (share of released/leaked/sessions/
   unsurfaced remasters); top songs; habits (time of day, weekday, longest
   streak); tags with the rule that earned each. Make Home's "Wrapped" link
   open DNA, and keep `/stats` working.
3. **Share card:** render a 1080×1350 image (canvas) with the top era,
   tags and top 5; save or share (`navigator.share` where available,
   clipboard bridge on Electron).
4. **Terminal:** `charts [--range] [--list] [--era] [--status]`,
   `charts albums|producers`, `dna [--period]`, `dna card` (saves the
   image), `open charts|dna`.

## Done when

Charts and DNA work on `app` and `web`; external counts refresh daily and
are labelled with when they were fetched.

## Watch out

- Tags must be explainable ("You played 40 unsurfaced remasters"); no vague
  labels.
- DNA is private; never post it anywhere without the user pressing Share.
