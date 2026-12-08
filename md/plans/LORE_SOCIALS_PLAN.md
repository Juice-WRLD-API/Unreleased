# Plan: Juice Lore and official socials

Read `md/plans/README.md` (shared rules) and `AGENTS.md` first.
Backend doc: `docs/37-lore-and-socials.md`.

## Goal

1. **Juice Lore:** Juice WRLD's life story as a long, sourced article in
   chapters (early life, SoundCloud, breakthrough, each album, the last
   year, death, posthumous releases, legacy, leaks), plus a dated
   chronology. Every fact has a numbered source.
2. **Socials:** his official accounts (run by his estate) in one place, with
   follower counts and their newest posts, plus his mother's Live Free 999
   foundation.

## Content rules

- **Write the article yourself** from public reporting and interviews, with
  each claim cited (publication, title, date, URL). Do not copy text from
  Wikipedia, Genius, juicewrld.io or any other site; summarize in your own
  words. Quote sparingly, short, attributed.
- Treat his death and addiction plainly and respectfully. Include the Live
  Free 999 foundation and a help line for addiction or crisis at the end.
- No rumors, no unsourced leak lore, nothing about private people beyond
  what reputable reporting covered.

## What exists

- News (`news` app, `NewsView.tsx`, Markdown rendering in `Markdown.tsx`)
  can render long formatted text and attachments.
- Nothing for socials.

## Backend

1. **Lore** as editable content: `LorePage` model (slug, title, body
   markdown, sources JSON `[{n, title, publisher, date, url}]`,
   chapters derived from headings, updated_at, updated_by) and
   `LoreEvent` (date, text, source refs) for the chronology.
   `GET /lore/`, `GET /lore/events/`, `PUT` for administrators. Seed with
   the article you write (a data migration or a management command reading
   a markdown file kept in the repo).
2. **Socials:** `SocialAccount` (platform, handle, url, label, followers,
   followers_at, sort) and `SocialPost` (account, url, title, posted_at,
   thumbnail). A job every few hours refreshes followers and newest posts
   where a public source exists without credentials (YouTube RSS feeds per
   channel, SoundCloud RSS); platforms without one show the profile link
   only. Keys, if any, from env vars.
   `GET /socials/` → accounts + latest 40 posts.

## Client

1. **Lore page** (`lore`, `/lore`): table of contents (sticky on desktop),
   chapters, superscript citation links to a references list, a
   "Chronology" tab listing events by date. Readable width, good typography,
   works on phones.
2. **Socials page** (`socials`, `/socials`): a card per account (platform,
   handle, followers), a "Latest posts" feed filterable by platform, each
   opening on its platform (external link).
3. Links from Home or Help.
4. **Terminal:** `lore [chapter]`, `lore sources`, `socials`,
   `open lore|socials`; admin `lore edit` can stay UI-only if it's just a
   markdown editor, with a not-applicable entry in
   `scripts/check-terminal-coverage.mjs`.

## Done when

The article (aim for 4,000–6,000 words, 100+ sources) and chronology are
live, socials refresh on their own, both pages work on `app` and `web`.

## Watch out

- Verify every handle is the official, estate-run account before listing it.
- Follower counts are "as the platform shows them, updated X ago"; never
  invent them.
