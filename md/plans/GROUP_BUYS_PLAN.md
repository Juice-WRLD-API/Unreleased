# Plan: group buys

Read `md/plans/README.md` (shared rules) and `AGENTS.md` first.
Backend doc: `docs/28-group-buys.md`.

## Goal

A record of fan group buys: when fans pooled money to buy an unreleased song
from a seller, what the goal was, how it ended, and whether the original file
surfaced. A history page, per-song buy info, and the data later games and
stats use (`GAMES_PLAN.md` Buy-In, `DISCOVERY_PLAN.md` stats). History only:
**no seller links and no payment links, ever.**

## What exists

- `Song.groupbuy_info` (JSONField), one buy per song:
  `{additional_info, price, start_date, end_date, blind, finished,
  surfaced_with_og}`. Dates are labelled free text
  (`"Start Date\nJanuary 2, 2026."`), price is text (`"$2,000"`).
- Only 114 of 2,785 songs had any group buy data on 2026-12-02. Fan archives
  list 500+ buys, many songs had several, and a buy can cover several songs.
- The app requests songs with `omit=…groupbuy_info` for bulk loads and never
  shows the field.
- Catalogue data comes partly from the Google Sheet sync
  (`google_spreadsheet_manager.py`, `manage.py sync_sheets`). Check whether
  the sheet has more group buy data before building an import.

## Backend

1. **Model** `GroupBuy` (in `juicewrld`): `title`, `songs` (M2M to `Song`,
   since one buy can cover several), `goal_usd` (decimal, nullable),
   `raised_usd` (nullable), `started_on`, `ended_on` (dates, nullable),
   `outcome` (`finished`, `not_finished`, `ongoing`, `unknown`), `blind`
   (song unknown in advance), `is_fake`, `og_surfaced` (`yes`, `no`,
   `unknown`), `host` (free text name, nullable; no links), `notes`,
   `created_by`, timestamps.
2. **Migration** that converts every non-empty `groupbuy_info` into a
   `GroupBuy`: parse price (`$2,000` → 2000) and the labelled dates with the
   same rules as `songDates` in the app (`lib/onThisDay.ts`); `finished` →
   outcome; keep the raw text in `notes` when parsing fails. Leave
   `groupbuy_info` in place for older clients.
3. **Endpoints:**
   - `GET /groupbuys/?outcome=&era=&year=&song=&q=&fakes=0|1&page=`
     paginated, newest first.
   - `GET /groupbuys/{id}/`.
   - `GET /groupbuys/stats/`: totals, finished/not finished counts, raised per
     year, buys per year by outcome.
   - Song payloads gain `group_buys` (id, goal, outcome, dates) on detail only.
   - Anyone signed in proposes new buys and changes through the proposal
     flow (`docs/10-editor-workflow.md`); trusted accounts approve them.
     Direct `POST/PATCH/DELETE` only for trusted accounts
     (`IsCatalogManagerOrAdmin`).
4. Optional: extend `sync_sheets` if the sheet has a group buy tab.

## Client

1. **`lib/groupBuysApi.ts`.**
2. **Group buys page** (`groupbuys` view, `/groupbuys`): headline numbers, a
   table (song, era, goal, started, ended, outcome, OG surfaced) with
   filters, and a "show fakes" toggle. Virtualize if long. Phone: cards.
3. **Song page:** a "Group buys" block on songs with buys (goal, dates,
   outcome, OG surfaced, notes).
4. **Adding buys:** anyone signed in can add and edit buys from the song page
   and the page (a form in the style of `EditorPage.tsx`, sent as a
   proposal for a trusted account to approve).
5. **Terminal:** `groupbuys [--outcome] [--era] [--year] [--fakes]`,
   `groupbuy <id>`, `groupbuy stats`, `groupbuy add|edit|rm` (proposals),
   `open groupbuys`.
6. Stop omitting `groupbuy_info` only where the UI needs it; bulk loads
   keep the omit.

## Done when

- Every migrated buy shows on its song and on the page, the stats endpoint
  feeds the headline numbers, and anyone signed in can propose new buys.

## Watch out

- Money values are what fans listed, not verified. Label them "listed goal".
- Never add seller contact, Discord invites or payment links, even if
  someone types one into notes; strip URLs from `notes` server-side.
