# Plan: open editing (anyone proposes, trusted people approve)

Read `md/plans/README.md` (shared rules) and `AGENTS.md` first.
Backend doc: update `docs/10-editor-workflow.md` and `docs/08-accounts.md`
(no new doc number).

**Do this plan before the other plans that mention proposals or review.**
They assume the model below.

## Goal

Drop editor and contributor applications. The new model:

- **Anyone signed in can propose an edit**: song data proposals (today
  editor-only) and comp file proposals (today contributor-only).
- **Only trusted people approve** proposals.
- **Nobody applies in the app.** To become trusted, people contact the team
  on the Discord server, and an administrator grants it by hand.

## Decisions (the user's call, 2026-12-02; defaults where marked)

- **"Trusted" is the existing `manager` role**, per channel through
  `account.memberships`, global through `is_manager`. No new role or
  migration. The UI calls it **Trusted**; the code keeps `manager`.
- **Signed-out people can't propose.** A signed-in account is required
  (default).
- **Existing editors and contributors are not made trusted automatically**
  (default). They keep their history, badges and profiles. Before switching,
  list them (`manage.py list_proposers`, see below) so the user can decide who
  to promote.
- **`auto_approve_proposals` / `auto_approve_comp_proposals` stay** as a
  per-account perk an administrator can grant (`accounts/auto_approve.py`).
- **Artist cover folder applications stay as they are** (default):
  `ArtistApply.tsx`, `application_type: 'artist'`. They give someone a
  personal upload folder, not review rights. Ask the user before removing
  them too.
- `is_administrator` keeps every power it has. `is_news` is unrelated.

## What exists

- **Role checks** (`accounts/permissions.py`, `accounts/channel_access.py`
  `has_channel_role`): proposing song data uses `IsChannelEditorOrAdmin`
  (`accounts/views.py:108`), comp proposals `IsChannelContributorOrAdmin`
  (`comp_proposal_views.py:103`), chunked comp uploads
  `IsChannelContributorOrManager` (`comp_chunked_upload_views.py:84`).
  Review uses `IsChannelManagerOrAdmin` / `IsCatalogManagerOrAdmin` (already
  "trusted"). Song report review uses `IsEditorOrAdmin`
  (`juicewrld/feedback_views.py:97`).
- Further `is_editor`/`is_contributor` reads: `accounts/views.py`,
  `serializers.py`, `public_auth.py`, `cover_art_serializers.py`,
  `models.py`, `channel_access.py` (`sync_primary_profile_flags`).
- **Applications:** `EditorApplication` model,
  `/accounts/application/`, `/accounts/admin/applications/`,
  `…/<pk>/review/`; app side in `lib/userApi.ts` (`EditorApplication`,
  `applicationType`…), the apply flow in `EditorPage.tsx` and
  `ContributorPage.tsx`, the Applications queue in `AdminPage.tsx`, terminal
  commands in `lib/terminal/editing.ts` (and `approve app <id>`).
- **Gating in the app** on `is_editor`/`is_contributor` in ~40 files
  (`hooks/useStaffRoles.ts`, `SongContextMenu.tsx`, `SongInfoModal.tsx`,
  `ApiTrackerView.tsx`, `ApiFilesBrowser.tsx`, `BulkEditModal.tsx`,
  `RoleBadges.tsx`, `Settings.tsx`, …). Grep for both names.
- **Staff chat** is already managers and admins only (`chat/access.py`),
  so it's unaffected.

## Backend

1. **Proposing:**
   - Song proposals: replace `IsChannelEditorOrAdmin` with a new
     `CanPropose` permission: any authenticated account whose profile isn't
     blocked from proposing (see 3).
   - Comp proposals and chunked uploads: same, per channel. Non-primary
     channels: anyone signed in can propose to a channel they can read;
     private channels keep their membership rule.
   - Proposal batches (`proposal_batch_views.py`), comp retag and comp
     replace follow the same rule; check each view, don't assume.
2. **Review stays trusted-only:** every approve/reject path keeps
   `IsChannelManagerOrAdmin` / `IsCatalogManagerOrAdmin` /
   `can_manage_proposal`. Move song report review from `IsEditorOrAdmin` to
   trusted. Grep for any other `IsEditorOrAdmin` use.
3. **Abuse controls**, now that anyone can propose:
   - `UserProfile.proposals_blocked` (boolean, migration written by hand),
     set by administrators, with a reason.
   - Throttles in `accounts/throttles.py`: e.g. 30 proposals an hour and
     at most 50 pending per account (429/400 with a clear message).
   - Comp uploads: size and count caps per account per day; keep the
     existing chunked-upload limits.
   - Optional (default on): accounts younger than 24 hours can't propose
     comp files.
4. **Applications:** `GET/POST /accounts/application/` for editor and
   contributor types return `410 Gone` with
   `{detail: "Applications are closed. To become trusted, contact us on the Discord server.", discord_url}`
   (from a setting). Keep artist applications working. Keep the
   `EditorApplication` table and its rows (no data deletion);
   the admin list filters to artist applications.
5. **Roles in payloads:** keep `is_editor` and `is_contributor` in `/me`
   payloads for older clients, but set both to true for any signed-in
   account that can propose, so old app versions show their edit buttons.
   Add `can_propose` and `is_trusted` (true for manager on the primary
   channel or any channel membership with manager). Document both.
6. **`list_proposers` command:** prints current editors and contributors
   with approved counts, for the user to choose who becomes trusted. Don't
   change anyone's roles automatically.
7. **Badges and leaderboard:** `accounts/badges.py` counts approved
   proposals for anyone; check that nothing filters on the editor flag.
8. Update `docs/10-editor-workflow.md` and `docs/08-accounts.md`.

## App (`app`, then `web`)

1. **Gate on `can_propose`** (falling back to signed-in when the field is
   missing) instead of `is_editor`/`is_contributor` for every propose
   action: edit song, add song, bulk edit, comp upload/retag/replace, cover
   suggestions, lyric edits. Review actions gate on `is_trusted` (falling
   back to `is_manager || is_administrator`).
2. **Signed out:** edit buttons read "Sign in to suggest an edit".
3. **Remove the apply flow** from `EditorPage.tsx` and `ContributorPage.tsx`,
   the editor/contributor types from the admin Applications queue (keep
   artist), and the related `lib/userApi.ts` functions (or keep them for
   artist only). Where "Apply" used to be, show: "Want to approve edits?
   Trusted reviewers are picked by the team. Contact us on the Discord
   server." with the invite link from config.
4. **Words:** "Editor" and "Contributor" pages become one **My proposals**
   area for everyone; "Manager" shows as **Trusted** in `RoleBadges`,
   profiles and Settings. Keep view ids and URLs working (redirect old ones).
5. **Proposal status** is visible to the proposer as now (My proposals),
   with the reason on rejection.
6. **Admin:** user role editor in the admin console gains "Trusted"
   (manager) toggle per channel and "Block from proposing" with reason.
7. **Terminal:** remove `apply` for editor/contributor (keep artist), add
   `trust <user> [--channel]`, `untrust <user>`,
   `block-proposals <user> -- reason`, `unblock-proposals <user>`; update
   `scripts/check-terminal-coverage.mjs` for removed functions.
8. Update `components/docs/content.tsx` and Help text that mention
   applying.

## Other clients

- `unreleased-cli`: after `npm run sync`, its editing commands follow the
  app; port the terminal changes into the CLI's `src/` (AGENTS.md §5).
- `jwa-mcp`: check its write tools' descriptions and role checks.
- `support-bot`: its help articles (`help/`) and any "how to become an
  editor" answers must say "contact us on the Discord server".
- `AGENTS.md` §3 "Auth and roles": rewrite the roles bullet for the new
  model and bump the version.

## Done when

- A plain signed-in account can propose song and comp edits; only trusted
  accounts can approve; applications for editor/contributor are gone from
  every client; old app versions still work.
- Abuse limits are in place and documented.
- The user has the `list_proposers` output to pick the first trusted people.

## Watch out

- Deploy the backend first. Old clients read `is_editor` to show edit
  buttons; that's why the payload sets it for everyone who can propose.
- Don't widen review: grep every `can_manage_proposal`, `manager` and
  `RequiresAdministratorOtp` use and leave them as they are.
- Auto-approve must never apply to untrusted accounts unless an admin set
  the flag on that account.
