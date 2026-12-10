# Plan: discovery pages (people, collaborations, catalogue stats, song web)

Read `md/plans/README.md` (shared rules) and `AGENTS.md` first.
Backend doc: `docs/36-discovery.md`.

## Goal

Four ways to explore the catalogue beyond the Tracker:

1. **People:** everyone credited on Juice's songs (producers, engineers,
   featured artists, leakers, cover artists), each with a page listing their
   songs, eras active and counts.
2. **Collaborations:** every artist billed with Juice, ranked by songs, with
   released counts and best-known songs.
3. **Catalogue stats:** versions by status, leaks per year, versions per
   song, most-credited producers and engineers, tempo and key spread, group
   buy history.
4. **Song web:** an interactive map where each song is a dot, grouped by era,
   linked to songs sharing a producer, album, key or tempo.

## What exists

- Credits are free text: `producers`, `engineers`, `credited_artists`;
  `splitCredits` in `lib/listeningStats.ts` splits them. Leak info lives in
  `leak_type`, `date_leaked`, `additional_information`.
- `GET /stats/` (`docs/02-songs-and-search.md`) has some catalogue counts.
- Tracker has a Statistics tab (`StatisticsPanel.tsx`: categories, eras,
  top played eras) and Wrapped (`StatsView.tsx`) for personal stats.
- `/artists/` endpoint exists (`fetchArtists`, paginated) for album artists.
- BPM and key are empty on every song today; `BPM_KEY_PLAN.md` fills them.
  Ship tempo/key charts and web links only after that, behind a
  "data coming" empty state until then.

## Backend

1. **People index:** a management command `build_people` that splits credits
   on every song into normalized people (case, `&`, `x`, commas, "feat.",
   known aliases table), with roles per song. Model `Person` (slug, name,
   aliases JSON, roles, bio, image path) and `PersonCredit` (person, song,
   role). Rebuild after catalogue syncs.
   - Leakers come from parsing "Leaked by …"/"Surfaced by …" text where
     present; otherwise editors add them.
   - Cover artists come from `Cover Arts/<artist>/` folders
     (`COVERS_GALLERY_PLAN.md`).
2. **Endpoints:**
   - `GET /people/?role=&era=&q=&sort=songs|az&page=`
   - `GET /people/{slug}/` (bio, counts by role, eras, songs grouped by era)
   - `PATCH /people/{slug}/` for trusted accounts (bio, aliases, merge two
     people); anyone signed in can suggest a change for them to approve.
   - `GET /collaborations/` (artists from `credited_artists`, songs, released
     count, top 3 songs by plays).
   - `GET /stats/catalogue/` (one cached payload: status counts, versions
     roles, leaks per year, sessions per year, top producers/engineers,
     tempo histogram, key counts, group buy stats if present).
   - `GET /web/graph/` → nodes `{id, name, era, plays}` and edges
     `{a, b, kind: producer|album|key|tempo}`, capped per node (top 6 by
     weight). Cache for a day.

## Client

1. **People page** (`people` view): table with role and era filters, sort;
   phone: cards. **Person page** (`/people/<slug>`): header, role counts,
   eras, songs grouped by era with play buttons, bio (trusted accounts
   edit; others suggest).
   Producer names on song pages become links here.
2. **Collaborations page:** ranked list; each opens the artist's person
   page.
3. **Catalogue stats page** (`catalogue-stats`, `/stats/catalogue`): charts
   built with plain SVG and CSS bars (no new chart library), each with a
   "show as table" toggle for accessibility. Keep personal Wrapped separate.
4. **Song web** (`song-web`, `/web`): canvas rendering (WebGL only if canvas
   is too slow at ~2,800 nodes); layout computed once in a Web Worker
   (force layout seeded by era clusters) and cached per catalogue hash in
   IndexedDB. Hover shows the song, click focuses it and highlights links,
   double-click plays. Filters for link kind and era. Respect reduced
   motion (no drifting).
5. **Terminal:** `people [--role] [--era]`, `person <name>`,
   `person edit <slug> …`, `collabs`, `catstats`, `open people|collabs|catalogue-stats|song-web`.

## Done when

All four pages work on `app` and `web` (song web may be desktop-only on
phones; say so in the UI).

## Watch out

- Credit text is messy; keep the alias table editable instead of growing
  regexes.
- The song web must not run its layout on the main thread.
