# Plan: XP, levels, badges, collectible cards, events and referrals

Read `md/plans/README.md` (shared rules) and `AGENTS.md` first.
Backend doc: `docs/30-xp-and-levels.md`.

## Goal

Give listeners a reason to come back: XP for listening, games, comments,
ratings and edits; levels; badges for milestones; collectible cards; limited
events (e.g. Juice's birthday, Dec 2, with boosted XP); referral codes; and
leaderboards. This is the biggest plan. Build it in the phases below and stop
after each for review.

## What exists

- **Editor badges:** `EditorBadge` and `EditorBadgeAward` in
  `accounts/models.py`, rules in `accounts/badges.py`, `GET /accounts/badges/`
  (catalogue), admin awards at `/accounts/admin/users/<pk>/badges/`,
  `manage.py backfill_badges`. Shown by `RoleBadges.tsx` and on profiles
  (`PublicProfileView.tsx`, `EditorProfileView.tsx`).
- **Leaderboards:** editor (`/accounts/editor/leaderboard/`), Heardle
  (`/accounts/heardle/leaderboard/`, `useHeardleLeaderboard`).
- **Play history:** `ListeningPlay` per user (`lib/listeningPlays.ts`; a play
  counts after the app's credit rule) and anonymous `SongPlay` rows.
- **Per-user push:** the notifications socket carries events for one user
  once authenticated (`docs/19-websockets.md`).
- **Online presence:** not built yet; `SONG_PAGE_EXTRAS_PLAN.md` adds it.

## Phase 1: XP core (backend + client)

Backend:
1. `XpEvent` model (in `accounts`): `user`, `source` (`listen`, `game`,
   `comment`, `rating`, `edit_approved`, `suggestion_approved`, `chat`,
   `referral`, `event_bonus`, `admin`), `amount`, `ref` (string, e.g.
   `song:94316`), `created_at`. `UserProfile` gains `xp_total` and `level`
   (denormalized, updated in the same transaction).
2. **One award function** `award_xp(user, source, ref, base)` in
   `accounts/xp.py`: applies per-source daily caps (e.g. listening max
   500/day, chat max 100/day), dedupes by (user, source, ref, day) where it
   matters, applies the active event multiplier, writes the event, updates
   totals, and pushes `{type: "xp", amount, total, level, reason}` to the
   user's notifications socket.
3. **Hook it in server-side**, never trusting the client for amounts:
   listening (on `ListeningPlay` add, at most once per song per hour),
   Heardle/Wordle results, approved edit proposals and comp proposals,
   community edits approved, song comments posted (once comments land), and
   later ratings, grails and games from the other plans (each of those plans
   calls `award_xp` if it exists).
4. **Level curve:** level n needs `round(50 * n^1.6)` total XP (tune so
   level 100 takes months). Put it in one function shared by the API
   responses; the client never computes levels itself.
5. Endpoints: `GET /accounts/xp/` (total, level, progress to next, today's
   caps used, recent events), `GET /accounts/xp/leaderboard/?range=week|all`.
6. Backfill command: grant XP for past approved edits and plays, without
   pushing notifications.

Client:
- `lib/xpApi.ts`; a level ring on the avatar in the sidebar and profiles;
  a quiet "+15 XP" toast on the push frame (setting to turn off, in
  `SYNC_KEYS`); an XP page in Settings → Account or the profile with
  recent events and caps; leaderboard page.
- Terminal: `xp`, `xp history`, `xp leaderboard [--week]`.

## Phase 2: badges for everyone

- Generalize `EditorBadge` (add `audience`: `editor`, `everyone`) rather than
  making a second badge system. Keep the existing badges working. After
  `OPEN_EDITING_PLAN.md`, anyone signed in can propose, so the approved-edit
  badges go to anyone whose proposals are approved, not only former editors.
- New listener badges with rules in `accounts/badges.py`: first play, plays
  100/1,000/10,000, every era played, Heardle streaks, first comment, first
  grail, event badges.
- Profile badge shelf; a badge detail modal (how to earn it, how many have
  it, when you got it).
- Terminal: `badges [user]`, `badge <slug>`.

## Phase 3: collectible cards

- `Card` (slug, name, kind: `song`, `era`, `event`, `milestone`; rarity:
  common, rare, epic, legendary; artwork path; rule) and `CardAward`.
- Earned by rules (play a song 10 times → its card; play every song in an
  era → era card; play during an event → event card). Rules run where XP is
  awarded.
- Collection page: collected / still to find (with progress) / all, filter
  by kind, rarity, era; sort by newest, rarest, closest to earning.
- Artwork: use existing era covers and song covers through
  `buildImageUrl`; frame by rarity in CSS. No new image assets required.

## Phase 4: events

- `XpEvent` multipliers come from an `Event` model (name, starts_at, ends_at,
  multiplier, card/badge slugs). Admin tab (`AdminSidebar` GROUPS + ICONS)
  and terminal `event` to create one.
- A banner under the title bar while one runs, with the end time in the
  user's timezone; a countdown on Home in the week before.
- Seed one: Juice's birthday, Dec 2, all timezones (from Dec 1 10:00 UTC to
  Dec 3 12:00 UTC), ×9.

## Phase 5: referrals

- `UserProfile.referral_code` (unique, user can pick it once, defaults to
  username), `referred_by`. Sign-up flows (Discord exchange and password)
  accept `ref`. The referrer earns a share of the referee's XP (e.g. 10%,
  as `referral` events, never recursive).
- Settings → Account → Invite friends: code, copy link
  (`shareOrigin()/?ref=CODE`), count of friends who joined.
- The web build reads `?ref=` and keeps it through Discord sign-in
  (`sessionStorage`, as party invites do).

## Done when

Each phase ships on its own on `app` and `web` with its terminal commands,
docs and backfill.

## Watch out

- Abuse: all awards server-side, daily caps, dedupe, and no XP for plays
  under the credit threshold. Leaderboards hide banned users.
- Don't push a socket frame for backfills or for every listen tick.
- Keep XP pop-ups small and rare; they must never cover the player controls.
