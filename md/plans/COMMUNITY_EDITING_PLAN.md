# Plan: community editing (history, missing-info board, suggestion votes)

Read `md/plans/README.md` (shared rules) and `AGENTS.md` first.
Backend doc: `docs/45-community-editing.md`.

## Goal

Make fixing the archive a visible community activity:

1. **Page history:** every song page shows who changed what and when, with
   before → after per field.
2. **Community page:** recent changes, edits waiting for review, open
   suggestions with votes, top contributors this week, and how to help.
3. **Missing-info board:** songs with gaps (no producer, no recording date…),
   playable songs first, each opening the right edit form.
4. **Suggestion votes:** members vote on open suggestions (new songs,
   corrections) so trusted reviewers see what matters most.

This builds on `OPEN_EDITING_PLAN.md` (anyone signed in proposes, trusted
accounts approve, no applications). Do that plan first.

## What exists

- **Proposals:** `SongEditProposal` and `CompFileProposal`
  (`docs/10-editor-workflow.md`), My proposals (`useMyProposals`), admin
  review queues (`components/adminQueue.tsx`).
- **Changes feed:** `lib/changesApi.ts` (`fetchTrackerChangesPage`,
  `fetchCompChangesPage`) and `ChangesFeedPanel.tsx`.
- **Leaderboard of approved edits** (`/accounts/editor/leaderboard/`) and
  contributor profiles (`EditorProfileView.tsx`). After
  `OPEN_EDITING_PLAN.md` these cover everyone who proposes, not just former
  editors. Editor applications are gone.
- Missing facts per song come from `SONG_PAGE_EXTRAS_PLAN.md`
  (`GET /songs/missing/`). If it hasn't landed, build that endpoint here.

## Backend

1. **Per-song history:** `GET /songs/{id}/history/?page=` from approved
   proposals (and direct admin edits if they're logged), each entry with
   author, time, and per-field `{field, before, after}` (diff the stored
   `original_snapshot` with `proposed_data`). Keep long fields (lyrics)
   as "changed" with a link to a diff, not inline.
2. **Votes:** `ProposalVote` (proposal, user, value +1) for pending song
   proposals marked as suggestions from members;
   `PUT/DELETE /accounts/proposals/{id}/vote/`; pending lists gain
   `vote_count` and `voted`, and admins can sort by votes.
3. **Public pending list:** `GET /accounts/proposals/public/?status=pending`
   exposes everyone's pending proposals with only safe fields (song, changed
   fields, short summary, author display name). Opt-out for authors if
   needed.
4. **Weekly contributors:** `GET /accounts/editor/leaderboard/?range=week`.

## Client

1. **History** on the song page: a "History" link → list of changes,
   newest first; each expandable to field diffs.
2. **Community page** (`community`, `/community`): sections for waiting for
   review, recent changes (reuse `ChangesFeedPanel` rows), open suggestions
   with vote buttons (optimistic), top contributors this week, missing-info
   board, and "Want to approve edits? Contact us on the Discord server" (no
   in-app application).
3. **Missing-info board:** filters by era and field; each row's Edit opens
   `EditorPage` on that field, which sends a proposal (signed out: "Sign in
   to suggest an edit").
4. **Terminal:** `history <song>`, `suggestions [--sort votes]`,
   `suggestion vote <id>`, `missing list [--era] [--field]`,
   `contributors [--week]`, `open community`.

## Done when

History, the community page, votes and the missing-info board work on `app`
and `web`, and trusted reviewers can sort their queue by votes.

## Watch out

- `/accounts/editor/proposals/` returns summaries without data (AGENTS.md
  2026-10-24); read full data through `getProposal`/`withProposalData`.
- Don't expose reviewer-only notes or rejected content publicly.
