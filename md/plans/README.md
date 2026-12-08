# Feature plans (from the juicewrld.io comparison, 2026-12-02)

Each file here is one self-contained job for one agent. They came out of a
comparison with juicewrld.io, a fan archive with features we don't have. Build
our own version of each feature, in our own design and words. Don't copy their
text, layout, artwork or data.

Song comments, timed comments and the waveform seek bar are in
`md/SONG_COMMENTS_PLAN.md`, which an agent already has. Several plans below
build on it.

## Rules for every plan

Read these before starting, and follow them over anything in a plan that
disagrees.

1. **Read `unreleased-app/AGENTS.md` first** (and `Chicken-Dinner/AGENTS.md`
   if you touch the backend). It has the API gotchas, the UX rules and the
   list of past mistakes.
2. **Backend** is the `Chicken-Dinner/` checkout (AGENTS.md calls it
   `backend/`).
   - It has no `juicewrldapi/settings.py` and no venv on this machine, so
     `manage.py test` and `makemigrations` can't run. Write migrations by hand
     from the newest one in that app, `py_compile` every changed file, and say
     the tests weren't run.
   - New models go in an existing app (`accounts`, `juicewrld`, `library`).
     A new Django app would need `INSTALLED_APPS` changed on the server,
     which isn't in git.
   - **Migrations collide when agents run in parallel.** Right before you
     write one, look at the newest migration in that app. If another plan's
     agent added one since you started, depend on theirs and renumber yours.
   - Document every endpoint in the backend doc number this index gives your
     plan (table below) and add it to `docs/README.md`.
   - `Chicken-Dinner` has unrelated uncommitted work (WRLD footage, song
     comments). Never stage files or hunks that aren't yours.
   - The backend ships before any renderer change that needs it.
3. **App first, then web.** Build on `app` (`unreleased-app/`), then port to
   `web` (`music-player-web/`), including the phone layouts (`IS_MOBILE`).
   Record the port in `unreleased-app/md/RELAY_LOG.md`. Electron-only parts
   stay on `app`; say so.
4. **Every request function in `lib/` needs a terminal command** (AGENTS.md
   §5). Run `npm run terminal:check-coverage`. Command names must not reuse
   a chat slash command.
5. **Checks before calling a phase done:** `npm run build` on each branch
   you touched, `terminal:check-coverage` if you touched `lib/`,
   `typecheck:electron` and `test:electron` if you touched `electron/`.
   Report failures with their output.
6. **UX:** glass chrome and grouped Settings cards (AGENTS.md §8), optimistic
   updates for quick low-risk actions, transform/opacity animation only,
   respect reduced motion. A new setting that another window reads goes in
   `SYNC_KEYS` (`lib/windowSync.ts`) and in `SETTINGS_SEARCH_INDEX`.
7. **New pages:** add the view to `lib/navItems.tsx` (usually
   `defaultHidden: true`), the phone nav (`MoreNavSheet`), routing in
   `App.tsx`, and `open <view>` in the terminal.
8. **Git:** never commit unless the user asks. "Commit" means commit and push.
   Every push to `app` is a release. Author as the user, with no AI
   attribution lines. Never commit `HANDOFF*.md`.
9. Don't open a dev server or browser preview to check your work unless the
   user asks.
10. Add anything a future agent would get wrong to AGENTS.md §10 and bump its
    version.
11. **Roles (from `OPEN_EDITING_PLAN.md`):** anyone signed in can propose,
    and only **trusted** accounts approve. Trusted is the existing `manager`
    role, per channel through memberships. There are no editor or
    contributor applications any more; people become trusted by contacting
    the team on the Discord server. So wherever a plan says "editors":
    - **suggesting or proposing** a change = any signed-in account
      (`can_propose`), through the proposal flow;
    - **approving, or changing data directly** without review = trusted
      (`is_trusted`, `IsChannelManagerOrAdmin` / `IsCatalogManagerOrAdmin`
      on the backend).
    Never gate anything new on `is_editor` or `is_contributor`.

## The plans

| Plan | What it adds | Backend doc | Depends on |
|---|---|---|---|
| `OPEN_EDITING_PLAN.md` | Anyone proposes, trusted people approve, no applications | 08 and 10 (updates) | **do first** |
| `SNIPPETS_PLAN.md` | Snippets and footage pages, snippets on song pages | 47 (27 went to waveforms) | — |
| `GROUP_BUYS_PLAN.md` | Group buy history, per-song buy info | 28 | — |
| `GRAILS_PLAN.md` | Most-wanted unsurfaced songs, votes | 29 | — |
| `XP_LEVELS_PLAN.md` | XP, levels, badges, collectible cards, events, referrals | 30 | best after comments, ratings, games |
| `SONG_RATINGS_PLAN.md` | Star ratings and written reviews | 31 | — |
| `LYRIC_ANNOTATIONS_PLAN.md` | Community notes on lyric lines | 32 | — |
| `SONG_PAGE_EXTRAS_PLAN.md` | Listening now, also played, same day, missing facts, video links | 33 | — |
| `GAMES_PLAN.md` | HiLo, Leaked First, Beat Credit, Buy-In, more 1v1 modes | 34 | Buy-In needs group buys |
| `RADIO_STATIONS_PLAN.md` | Stations by file type, era and mood | 35 | — |
| `DISCOVERY_PLAN.md` | People, collaborations, catalogue stats, song web | 36 | BPM/key for parts of stats and the web |
| `LORE_SOCIALS_PLAN.md` | Sourced life story, official socials page | 37 | — |
| `COVERS_GALLERY_PLAN.md` | Browsable cover art gallery, "use as my cover" | 38 | — |
| `CHARTS_DNA_PLAN.md` | Richer charts, a shareable listening profile | 39 | ratings for "best rated" |
| `BPM_KEY_PLAN.md` | Fill in BPM and key for the catalogue | 40 | — |
| `SEARCH_PLAN.md` | Search by beat, loop, kit, OG file, BPM range | 41 | BPM/key for `bpm:` |
| `LIBRARY_EXTRAS_PLAN.md` | Spotify import, library backup, download everything | 42 | — |
| `STUDIO_PLAN.md` | Session Maker to stable, vocal separation, remasters | 44 | — |
| `COMMUNITY_EDITING_PLAN.md` | Public edit history, missing-info board, suggestion votes | 45 | — |

Note that `docs/` already has two files numbered 21; don't add a third
duplicate.

## Running agents in parallel

These touch the same files, so give them to agents one after another, not
at once:

- **Song page** (`TrackView.tsx`, `SongInfoModal.tsx`): snippets, ratings,
  annotations, song page extras, group buys, grails, song comments. Agree an
  order, e.g. comments → ratings → snippets → extras → annotations → the rest.
- **Tracker** (`ApiTrackerView.tsx`, `lib/trackerSearch.ts`): search, BPM/key,
  grails filter, snippets filter.
- **Player bar** (`Player.tsx`): song comments (waveform), XP pop-ups.
- **Games tab** (`gameShell.tsx`, App routing): games, XP.

Safe to run beside anything: lore and socials, covers gallery, library
extras, studio (lives on `beta` first).
