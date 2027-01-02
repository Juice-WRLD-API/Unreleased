# Agent guide: Juice WRLD API and Unreleased

**Version 1.280** · updated 2027-01-02. Bump the version and date whenever you
change this file (minor for fixes and additions, major for rewrites).

**Keep this file current.** If you find something in the docs or this file that
doesn't match the real behaviour, or you make a mistake a future agent could
make too, add it here as you go: fix the wrong line, or add a short entry to
section 10 (what went wrong, what to do instead). Then bump the version.
Don't write down what the code or a quick look already shows; entries are for
things a future agent would get wrong.

Read this before working on the Juice WRLD API (juicewrldapi.com), the Unreleased
player on any platform, or one of the tools around them. It covers how the
projects fit together, the rules for working in them, and API gotchas.

Paths below are relative to the shared `Unreleased/` folder that holds every
checkout as a sibling.

---

## 1. The projects

| Folder | What it is | Branch / repo |
|---|---|---|
| `backend/` | Django backend that serves juicewrldapi.com. Its `docs/*.md` is the API reference. On the main machine the checkout is named `Chicken-Dinner/` (the user calls it that too) | separate repo |
| `unreleased-app/` | Unreleased desktop app (Electron + React). Holds the real `.git` for the player repo; the other player folders are worktrees of it | `app` on `Juice-WRLD-API/Unreleased` |
| `music-player-web/` | Same player as a website, player.juicewrldapi.com. Has the mobile layouts and the social-preview server | `web` |
| `music-player-android/` | Android build (Capacitor around the web bundle) | `android` |
| `music-player-android-dev/` | Rebase of android onto web's renderer, in progress | `android-dev` |
| `music-player-ios/` | iOS build (Capacitor, needs macOS + Xcode to build) | `ios` |
| `music-player-beta/` | Beta-only features held back from stable (Session Maker) | `beta` line; check `git branch --show-current` |
| `unreleased-cli/` | The site terminal as a command-line shell (npm + Ubuntu PPA) | `Juice-WRLD-API/unreleased-cli` |
| `jwa-mcp/` | MCP server exposing the API as 38 tools (21 read-only; write and admin off by default) (stdio + HTTP) | `Juice-WRLD-API/jwa-mcp` |
| `jwa-cdn-node/` | Desktop node for the distributed P2P CDN (Python, WebRTC). Has its own `AGENTS.md`, read it | `Juice-WRLD-API/jwa-cdn-node` |
| `jwa-whisper/` | "WRLD Sync": generates synced lyrics with local Whisper | `Juice-WRLD-API/juicewrldapi-whisper` |
| `support-bot/` | The Discord support bot (`run_bot.py`) plus the Django service that answers for it on a local model server, with help search and bug/suggestion tickets. Reaches the API only over HTTP, never the backend's database. Has its own `AGENTS.md` | `saint/support-bot` on git.tiddiebar.org |
| `iJWA/` | Retired. Its features now live in the app as **Desktop** (see section 6) | `Juice-WRLD-API/iJWA` |

Branches in the player repo **do not sync automatically**. Each one has its own
version number (desktop 2.5.x, web 2.3.x, Android/iOS 3.2.x, beta 3.0.x-beta as of
2026-10-25) and its own history. Work moves between them by hand ("porting" or
"relaying"), see section 2.

---

## 2. Rules for working here

### Git

- **Never commit unless the user asks.** Leave changes in the working tree and
  say what is ready.
- "Commit" means **commit and push** the branch to `origin`.
- **Every push to `app` is a release.** `.github/workflows/auto-release.yml` bumps
  the patch version, tags it, creates the GitHub release and starts the three
  platform builds (only a commit titled `vX.Y.Z` is skipped). For a minor or major
  version, set it in `package.json` in the pushed commit: a version with no tag yet is
  released as it is. So a pushed
  change is never "unreleased": the next version number is its release, and
  the changelog entry for it takes that number.
- Author every commit as the user. **No
  `Co-Authored-By` lines, no "Generated with" footers**, in commits or PRs.
- Never commit `HANDOFF*.md` files. Exclude them when staging.
- Don't create worktrees or switch branches on your own. Work in the checkout
  you were started in.
- If a worktree reports `fatal: not a git repository`, repair it from
  `unreleased-app` with `git worktree move` / `git worktree add`, never by re-cloning.
  If the whole `Unreleased/` folder moved (the `.git` files still point at
  the old path), `git worktree repair <path>…` from `unreleased-app` fixes
  both directions in one go.

### Porting between platforms

- Before porting, read both sides. Files that share a name often differ.
- Electron-only work (windows, tray, installer, clipboard bridge, offline
  library, `electron/`) has no web counterpart. Say so instead of porting it.
- Record every port in `unreleased-app/md/RELAY_LOG.md` (lives only on `app`).
  The file has the recipe for the version columns.
- The shorthand **port-c**: on `web`, port the change to `app`; on `app`, port it
  to `web`. Then commit and push both.
- The shorthand **port-b**: commit and push the current branch only, with no
  porting, authored as the user and with no AI attribution lines. If the push
  is rejected because `origin` moved ahead, `git pull --rebase` and push again
  (no force, no merge commit); stop and report if the rebase conflicts.

### Finishing the job

- Finish the obvious related work in the same pass instead of listing it as a
  gap: other code paths that should carry a new field, the edit flow for a new
  create flow, and above all the **terminal command** for a UI change (see
  section 5).
- Don't launch a dev server or browser preview to check your work unless you really need to (Like for profiling peformence)

---

## 3. Juice WRLD API

**Base URL:** `https://juicewrldapi.com/juicewrld`
**Reference:** `backend/docs/` (01 to 19, one file per area). Use these, not
juicewrldapi.com/api-docs or the in-app docs page
(`src/renderer/src/components/docs/content.tsx`), which are not accurate. If the
docs and the server disagree, the backend code in `backend/` wins.

### Facts checked against the live API (2026-10-21)

- **Send a browser-like User-Agent.** The default Python `urllib` UA gets
  `403 Forbidden` on plain reads such as `/songs/{id}/`. curl and browsers are fine.
- **`next`/`previous` links come back as `http://`**, not https. Rebuild them
  from your own base, or follow only the `page` number.
- **`/eras/` is paginated** (`{count, next, previous, results}`, 22 eras on 2026-12-16, 20 per
  page).
- **`/songs/?ids=` filters by `public_id`** and returns the normal JSON page. It
  is not CSV, takes no internal ids and has no 250 cap. There is no way to
  batch-fetch songs by internal `id`.
- **`/songs/?all=true` returns a flat array** of every match (around 10 MB with
  lyrics). It composes with filters: `?category=recording_session&all=true`
  filters server-side. The app passes `omit=lyrics,synced_lyrics,groupbuy_info`
  for bulk loads.
- **`/versions/?all=true`** returns every version row as a flat array.
  `/versions/` ignores filter params; filter on the client. `/versions/{song_id}/`
  is paginated and empty (`count: 0`) for songs with no version group.
- **`/albums/` is paginated** (`{count, next, previous, results}`, 20 per
  page). Checked 2026-11-03: `count` is 24 and page 2 is the four edition rows
  (Death Race for Love bonus, both Fighting Demons editions, The Party Never
  Ends 2.0). `next` is `http://`. Each row has `type` (Album, EP, Mixtape),
  `cover_url` (a site asset or a storage path, so go through `buildImageUrl`)
  and an ordered `songs` list of catalogue song `path`s. Reads add a read-only
  `song` summary to each track (`id`, `public_id`, `name`, `category`,
  `length`, `image_url`, or null); writes still take `{order, path}` only.
  Editions are rows of their own that repeat the base album's paths. The
  public list is cached for 15 minutes (`Cache-Control: max-age=900`), so
  admin edits show there late. `fetchAlbums`, `adminFetchAlbums` and
  `fetchArtists` walk every page by number (not the `http://` link) and still
  accept a bare array from an older server.
- **`POST /files/tags/`** reads comp-file tags. Body is `{paths, channel}`,
  at most 500 paths per call (`getCompFileTags` loops). The response is
  `{tags: {path: CompFileTags}}`. Missing files and anything that is not audio
  are left out of `tags`. Every tag value is a string, `""` when the tag is
  absent, plus `has_cover`. There is no GET.
- **`/files/download/?path=` supports Range** (206 with `Content-Range`, CORS
  exposes the range headers). An `<audio>` element handles seeking by itself.
- **`/files/image-thumbnail/` 404s for real images** (nginx's HTML 404 page,
  every personal cover tried on 2026-10-21; a missing path still gets Django's
  JSON 404). `/files/download/?…&small=1` works for the same files. Never let a
  sized cover be the only URL tried: keep `small=1` as the fallback, as
  `ProgressiveCover` and the Desktop bridge's `coverAt` do.
- **`/files/channels/`** lists the comp channels: `comp` (primary,
  "Compilation"), `redemptionz`, `legacy`. Non-primary files need
  `&channel=<slug>` on file URLs.
- **`/health/`** returns `{"status":"ok"}`, useful as a liveness check.
- **Busy and rate-limited answers** (backend `docs/50-limits-and-overload.md`,
  from 2026-12-14): `429` is a rate limit, `503` with `Retry-After` is "busy
  right now" (thumbnails, browse, admission). `apiClient` throws
  `RateLimitedError` for both, with `retryAfterMs`; check `isRateLimited(err)`
  and wait that long rather than retrying at once. The server no longer builds
  ZIPs (every zip route is gone); ZIPs are built on the device
  (`lib/clientZip.ts`). `/songs/?ids=` takes 200 ids, playlist calls 500
  `song_ids`, and `/files/browse/?search=` pages at 500 (`has_more`).
- **Song date fields are free text with labels**, not dates: `record_dates`,
  `preview_date`, `date_leaked`, `release_date` and `dates` hold lines like
  `"Recorded\nAugust 1-2, 2016."`, `"Juice's Vocals\nMay 5, 2018."` or
  `"Surfaced January 25th 2026"`, sometimes several per field, and `[?]` for an
  unknown day. The label decides the event (a `File Exported` line in
  `record_dates` is not a recording). `songDates` in `lib/onThisDay.ts` reads
  them; reuse it. 2,690 of 2,751 songs had an exact date on 2026-10-24.

### Ids

Every song has two ids. `id` is internal (e.g. 94316): use it for
`/songs/{id}/`, `/versions/{song_id}/`, favorites, playlists, plays, edit
proposals and player links (`/track/<id>`, built by `trackShareUrl`).
`public_id` (e.g. 2354) is the public number used by `?ids=`. Mixing them up
fails silently.

### Auth and roles

- Header: `Authorization: Token <token>`. API keys (`jwapi_…`, with read/write/admin
  scopes) go in `X-API-Key: <key>` or `Authorization: ApiKey <key>` instead;
  admin endpoints need the `admin` scope. Discord OAuth is the main login
  (`/accounts/auth/discord/url/` then `/accounts/auth/discord/exchange/`); there
  are also username/password, access-code, admin login, 2FA (OTP), login
  approval from another device and passkeys (`/accounts/auth/passkey/…`). Passkeys
  are tied to the `juicewrldapi.com` origins: the website runs the browser prompt
  in the page, the Windows desktop app uses a helper window, and the mobile builds
  and the CLI can only list, rename and remove them. See `lib/passkeyApi.ts` and
  `docs/08-accounts.md`.
- `/account/me/` returns `username`, which is the `discord_<id>` placeholder
  until a Discord account picks one (`username_chosen: false`). Never show it
  as a handle in that state. Any account can pick a username and add a
  password (`/account/username/`, `/account/password/`; Settings → Account →
  Sign-in, terminal `username` / `password`). Renames are allowed once every
  14 days (`username_next_change_at`).
- Two "who am I" endpoints: `/accounts/account/me/` (any user; also holds
  preferences, settings, playlist folders) and `/accounts/me/` (staff
  dashboards; any signed-in user can call it).
- **Open editing** (since 2026-12-02, backend `docs/10-editor-workflow.md`):
  anyone signed in proposes song data and comp file changes, and only
  **trusted** accounts approve them. Trusted is the `manager` role (UI name
  "Trusted"), globally (`is_manager`, honoured on the primary channel) or per
  comp channel through `account.memberships`, plus administrators. Nobody
  applies: people ask on the Discord server and an administrator grants it
  (admin Users → Trusted, terminal `trust`).
  Version groups follow the same rule since 2026-12-18: trusted accounts
  write `/versions/` directly, everyone else sends `version_label`,
  `version_group_title` and `version_link_songs` in a song proposal (backend
  `juicewrld/version_groups.py`, docs/10 "Versions in a proposal"; client
  `proposeVersionChange` in `lib/versionsApi.ts`). The editor's Versions card,
  Link versions, the bulk editor and the `versions` command all choose by
  `isTrusted`. Gate propose actions on
  `canPropose(account)` and review or direct catalogue writes (version links,
  version titles, report review) on `isTrusted` / `isChannelManager`, all in
  `lib/userApi.ts`. `is_editor` and `is_contributor` are retired: the server
  reports both true for anyone who can propose (for old app versions), so
  they never mean staff. `isChannelEditor` / `isChannelContributor` now just
  return `canPropose`. An administrator can block an account from proposing
  (`proposals_blocked` + reason); untrusted accounts have a pending cap,
  a submit rate and a daily upload cap (backend `accounts/proposal_limits.py`).
  Only artist folder applications remain (`/accounts/application/` answers
  410 for the others). `is_administrator` and `is_news` are unchanged. Read
  `can_propose` / `is_trusted` defensively; older payloads omit them.
- The server enforces roles with 403.
- An API key an administrator marks `unthrottled` (for bots) skips most rate
  limits on every view, public ones included; sign-in, game answers, play
  counts, review submissions and heavy jobs still hold. Admin → API keys
  (`ApiKeysAdminTab`, `lib/apiKeysAdminApi.ts`), terminal `keyadmin`; backend
  `accounts/throttle_bypass.py`, docs/11 "Admin: API keys".
- Beta builds use their own `X-Beta-Code` header, outside the token system.

### Files, streams and images

- Stream: `/files/download/?path=<encodeURIComponent(song.path)>[&channel=]`.
  Some songs have no `path` (metadata only); check before showing play.
- Lower bitrate: `/files/download-compressed/`. Cover art from an audio file:
  `/files/cover-art/` (audio only; image paths 404 there). Image files:
  `/files/image-thumbnail/` or the stream URL.
- `song.image_url` is site-relative (`/assets/jute.png`). Prepend
  `https://juicewrldapi.com`.
- A personal cover can be stored as a bare storage path
  (`Compilation/4. Cover Art/…png`); load it through the stream URL. Treat the
  literal string `"null"` as no cover. In the app, `resolvePrefCoverUrl` and
  `buildImageUrl` in `lib/juicewrldApi.ts` already do this. Reuse them.

### Realtime

Websockets live under `wss://juicewrldapi.com/juicewrld/ws/…`: notifications,
staff chat, 999 FM radio, the 999 FM chat and Heardle versus. Auth and events are in
`docs/19-websockets.md`; radio in `docs/06-999-fm.md`. The 999 FM chat has
its own socket (`/ws/radio/chat/`, client `lib/radioChatSocket.ts`): never add
frame types to `/ws/radio/`, whose text frames older players read as station
state.

999 FM chat's `slow_down` reply means the line was refused before storage.
Retry the same nonce after `retry_after` (rounded seconds), keeping later
lines behind it. The burst limit can require a longer wait than the gap
between two lines. A lost reply can still mean the line was stored.

999 FM chat is English only: the server refuses a line (`not_english`) with
any letter, digit or combining mark outside ASCII, which also catches styled
fonts (𝓗𝓲, ｈｉ, ⓗⓘ). Emoji and punctuation pass. The composer checks the same
rule first (`isPlainEnglish` in `lib/radioChatApi.ts`); keep the two in step.

### Staff chat encryption

Every client must use this wire format: libsodium `crypto_aead_xchacha20poly1305_ietf` with no additional
data, a 24-byte random nonce, standard padded base64; room keys wrapped with
`crypto_box_seal` to the device X25519 key; `encrypted_name` is the filename alone,
with its own nonce, packed as base64(nonce || ciphertext); encrypted uploads go
up as `attachment.bin` / `application/octet-stream` with the plaintext `size`;
reactions are shortcode names (`fire`), not emoji glyphs. Code:
`lib/chatCrypto.ts`, `lib/chatE2E.ts`, `lib/chatV2Crypto.ts`. If you change the
format, change every client.

Who gets a room key is decided by the **signed member list**
(`lib/chatMembers.ts`, `/dms/{id}/members/signed/`), not by the server's
participant list: each version is signed with a member's master key, and a
participant nobody signed in gets no keys and can't hand any out. After any
change to a conversation's members, call `confirmMembers` (UI:
`confirmMemberChange` in `ChatTrust.tsx`) so the change is signed. Adding a
member rotates the key on the server. Rollout flags from `/keys/features/`
are latched per browser (`getFeatures`): once seen on they stay on, so turning
one off on the server doesn't reach clients that already saw it. `strict`
(the last flag) stops keys going to members with no v2 identity.

Room keys go to every active device of each participant, not just their oldest
(that rule left newer devices waiting forever). A device missing a key asks by
re-registering (`askForRoomKeys`, which re-sends `device.added`), and **Reset
key** in a DM starts a new key version for everyone (`resetRoomKey`).

---

## 4. Unreleased app layout (`app` branch; web is close)

```
electron/                 main process: main.js, preload.js (window.electron),
                          offlineLibrary.js, discordRpc.js, platform.js,
                          desktop/ + desktopPreload.js (window.desktopPage)
src/renderer/src/
  App.tsx, FloatApp.tsx   main window; pop-out and mini-player windows
  components/             views, modals, panels (docs/ = in-app API docs)
  desktop/                Desktop feature pages (widgets, edge light, lyric scenes)
  lib/                    API clients and helpers, one module per area
  lib/terminal/           in-app terminal commands, one module per area
  store/                  Zustand stores (useStore, queueSlice, chatStore, desktopSlice…)
  hooks/
scripts/                  release.bat, beta.bat, run.bat, check-terminal-coverage.mjs, python/
.github/workflows/        build-windows/mac/linux on release; test-desktop smoke test
```

### API access in the renderer

- Don't call `fetch` from components. Go through `lib/`:
  - `lib/apiClient.ts`: `apiRequest` / `authedRequest` / `authHeaders`. It shares
    one round-trip between identical in-flight GETs, falls back to the offline
    cache when a `cacheKey` is given and the site can't be reached: a network error, or a gateway's answer
    in its place (`isGatewayError`: 502, 504, 520-527, 530; a 503 is "busy"). Any other 4xx/5xx throws. It parses error bodies.
  - `lib/juicewrldApi.ts`: catalogue, files, streams, covers, channels.
    `buildStreamUrl`, `buildCoverArtUrl`, `buildImageUrl`, `getSongById`,
    `loadAllSongs` (5-minute TTL).
  - `lib/userApi.ts` plus one `lib/<area>Api.ts` per area (chat, news, cdn,
    heardle, tierlist, versions, albums…).
- **Never hard-code the base URL.** Build it with `routeUrl` / `baseFor` from
  `lib/apiServers.ts`. Users can point the whole app, or a path prefix such as
  `/chat` or `/cdn`, at another server from Settings → Developer → API servers
  (desktop; the Developer tab appears once "Developer options" is on). Bases are
  read at import time, so changes need a reload.
- Platform checks come from `lib/platform.ts` (`IS_ELECTRON`, `IS_IOS`,
  `IS_ANDROID`, `IS_MOBILE`). Share links go through `shareOrigin()`, which is
  player.juicewrldapi.com on desktop.

### Local config

`.env.local` (copy `.env.local.example`): `VITE_AUTH_TOKEN` skips Discord login in
dev, `VITE_JWAPI_WS` points the sockets elsewhere, plus Last.fm and release
tokens. Never print or commit these values.

### Albums, Tracker Files, and comp tag edits

Names here collide with older screens.

**Albums.** One page, the `albums` view (`AlbumsView.tsx`), for listeners
and administrators alike (the user's call, 2026-12-17). Edit album (an
album's right-click and "…" menus) shows `AlbumEditor` in place of that
album's page, with no view change; the grid's New album button shows the
create form. The separate `albums-admin` page is gone: the view id stays
in `ViewType` only as an alias that `setActiveView`, `/albums-admin` and
`open albums-admin` turn into `albums`. Don't build a second album grid
again. The editor opens at once on the public list's row and takes the
admin list's fresher row when it comes, keeping any field already changed;
the admin endpoints need 2FA, so check `otp_enabled` before opening it.
The `album` command is admin CRUD and does not open the page.
Home opens an album with `setAlbumsSelectedId` and then `setActiveView('albums')`.
Keep that order: the setter rewrites `/albums?id=` only while the path is
already `/albums`, and `setActiveView` copies the stored id into the one
history entry it pushes. Setting the view first pushes `/albums` with no id,
and Back from the album stops on the grid. On `file:` the page does not read
`?id=` on mount, only on `popstate`. Playback does not use a track's `song`
summary. `tracksOf` keeps catalogue songs found by path; a path with no match
is dimmed and left out of Play, Shuffle and the queue. Version groups:
an album's `edition_of` files it under a default album. Administrators set
it from an album's right-click menu on the Albums page (Version of, Make
default version; also the album page's "…" menu) or `album edit <id>
--version-of <id>` / `album default <id>`, not from the album editor. Home, the Albums
grid and WRLD list only defaults (`defaultAlbums`), and "Other Versions" is
the rest of the group (`albumVersions`), falling back to title matching
(trailing parenthetical cut off) for albums in no linked group. The default's
page also lists "Bonus tracks" (`bonusTracks`): songs only its versions have,
compared by path, each under the earliest edition. They stay out of the
album's own Play, Shuffle and menu. Go through
those helpers in `lib/albumsApi.ts` for any new album list. A PATCH of
`edition_of` can rewrite other rows (versions move with their default,
pointing a default at its version swaps them), and the public list is cached
15 minutes, so change groups only through `setAlbumEditionOf` /
`makeAlbumDefault`: they work the result out locally, update at once, and lay
it over every album list this session until the server's list agrees.
Duplicating (album menu Duplicate, the editor's Duplicate, `album dup`)
goes through `duplicateAlbum`: the copy is filed as a version of the
original's group and laid over every album list the same way until the
public list has it, and so is any album `adminCreateAlbum` makes. Saves
and deletes from the editor are laid over the public lists too, until the
cache catches up.
An album group shares one `play_count`: each row keeps its own share and
every read adds up the group (backend `juicewrld/album_plays.py`), a PATCH of
`play_count` sets the group total, and `/plays/stats/` lists defaults only.
Send `play_count` only when the editor changed it.

**Files inside Tracker.** The Tracker `files` tab embeds `ApiFilesView`.
Folder changes there must not call `history.pushState`; `useApiFilesBrowse`'s
`embedded` flag is what leaves `/tracker` alone. "Show in Files" on a Tracker
song stays in Tracker (`setApiFilesPath` plus `setTrackerTab('files')`). The
song menu and the desktop player call `openInFiles`, which switches to the
standalone `api-files` view. `apiFilesPath` is consumed once, when the browser
mounts, then cleared. Setting it while that browser is already mounted does
not move the folder.

**Comp tag edits.** Files → Edit tags and `comp retag` propose a `retag` batch
through `proposeTagEdits` / `submitCompProposalBatch`. That path is not the
Library's on-disk ID3 write. Send only the keys that change. A missing key
stays, `""` clears one, and `cover: ""` removes the embedded cover. A new
cover is a data URL, staged once and shared by `upload_id`. The bulk editor
only tags `mp3`, `m4a`, `flac`, `opus`, `wav`, `aiff` and `aif`.

**Community edits.** Home → Tools → Submit a remix or edit
(`CommunityEditSubmitModal`, `lib/communityEditsApi.ts`, terminal `remix`,
backend `docs/23-community-edits.md`). Approving files it in the `community` channel
(never primary) at `<Type>/<Era>/<title> by <name>.<ext>` (`KIND_FOLDERS` in the backend's
`community_edits.py`: Remixes, Session Edits, Stem Edits, Other Edits; the era of the picked song,
else `Unknown Era`; ` (2)` when the name is taken). Edits approved before 2026-12-16 stay under
`Remixes & Edits/Community-Made/<uuid>/`. Kinds: `remix`, `session_edit` (the song made longer from
its own session), `stem_edit` (a new song from the stems of one or more sessions), `other`. The dialog sends the
file's SHA-256 to `check/` before uploading, and the server fingerprints the
upload and answers 409 with a `match` (`target` file, song or pending) when
it is too similar. Against other edits and every audio file in Files except
`Compilation/` (`COMP_EDIT_EXCLUDED_FOLDERS` in the backend's
`similarity/sources.py`; the songs live there; widening it needs a `fingerprint`
backfill) "too similar" is 75%; against catalogue songs it is 95%, because a remix is meant
to sound like its song. Don't lower that one. A pending match from someone
else is never named.

**Community covers.** Approved cover art is filed in the `community` channel at
`Cover Arts/Community-Made/<era>/<song>/<song>.png` (` (2)` for a later one; backend
`accounts/cover_art.py`, `docs/22-cover-art.md`). `/files/browse/` and `/files/info/` add
`submitted_by` to those files, which Files and the terminal's `ls` show. It is looked up by path from the
submission (`filed_path`, else the upload's path), so a cover moved by hand in Files loses it.
`manage.py refile_community_covers` moves covers from the old `<uuid>/` folders, and ones whose
song or era was renamed.

**Footage submissions.** Home → Tools → Submit footage (and the Tools menu)
sends in a video of Juice for Files (`FootageSubmitModal`,
`lib/footageSubmissionsApi.ts`, admin tab `footage-submissions` "New
footage", Settings → Account → Footage, terminal `newfootage`; backend
`accounts/footage_submissions.py`, `docs/48-footage-submissions.md`). Not
the `footage` command or the `footage-proposals` tab, which are WRLD's
background clips. Videos run past the proxy's 100 MB, so the bytes go up as
a staged comp upload on the primary channel (`stageCompFiles`) and the
submission names its `upload_id`; never post the file to the submission
itself. The app hashes the video in slices (`lib/sha256Stream.ts`;
`crypto.subtle` needs the whole file in memory) and asks `check/` first.
The server turns away an exact copy of any Files file (its MD5) and anything
whose soundtrack is 75% like a video in Files (similarity source
`comp_footage`, backfilled once with `manage.py fingerprint --source
comp_footage`) or another pending/approved submission. Approving files it at
`Footage/<title>.<ext>` (freestyles under `Footage/Freestyles/`) and writes
its `SongSnippet` row as edited, so `index_snippets` keeps the submitter's
kind and song. Pending videos play from a signed `?t=` link in `video_url`
(a `<video>` can't send the token); rejecting deletes the video.

**Community works** (`community-works`, `/community-works`, Discography group;
`CommunityWorksView`, `lib/communityWorks.ts`, terminal `works`) lists three sources
together: `Session Edits/` (linked to songs as playback links them), seven of the
primary channel's `Remixes & Edits/` folders (`ARCHIVE_EDIT_FOLDERS`; the rest there,
Features, Live, OG, Tracks…, are not edits), and approved fan uploads from
`GET /accounts/community-edits/public/` (backend docs/23, "Public list"). Archive files
are matched to songs by title with brackets dropped; a tie between two songs of the
same category is left unmatched, not guessed. The submit button opens the existing
`CommunityEditSubmitModal`. Trusted accounts get Edit… and Take down on fan uploads
(the menu, and Edit details in the admin queue): `CommunityEditEditDialog` sends
`PATCH /accounts/admin/community-edits/{id}/` (backend docs/23, "Editing"), which
moves an approved file in Files when its title, kind or song changes, so the track id
(built from `comp_path`) changes too; swap the row with `replaceCachedWork`, never
by id alone. The public list leaves `notes` out, so the dialog shows notes only when
the payload has them. Terminal: `remix edit`, `remix takedown`. Archive and session
files are plain Files entries: rename and retag them in Files.

**Music videos in WRLD.** The official YouTube uploads live in the primary
channel under `Footage/Youtube/<year>/<date>/`, tagged in the file name
("(Official Music Video)", "(Official Visualizer)", "(Official Lyric Video)";
older Vevo music videos have no tag, and "(Official Audio)" is a still picture).
`lib/musicVideos.ts` matches them to released songs by title and
`lib/videoSync.ts` lines each video's sound up with the song, span by span,
since videos cut in intros and skits (Lean Wit Me jumps 33 s mid-song). The
video's sound comes from `/files/download-compressed/` on the video path,
which needs the backend that accepts video extensions there; reading the
audio out of the MP4 with Range requests costs most of the file, because the
picture sits between ~40 ms audio chunks. Results are kept per device
(`mvSync1:` keys). UI: `WrldMusicVideo` inside `WrldVisualizer`, which stops
the engine once the video is up (`wrldVideoShown`). Terminal: `musicvideo`,
`set wrld-videos`. Order of choice: the listener's pick on the device, then
an administrator's default for everyone (`/accounts/music-videos/`, set from
Song info's star or `musicvideo default`; `''` means no video), then the
automatic pick.

**Footage in WRLD.** With `wrldFootage` on (WRLD settings → Footage, `set wrld-footage`, off by default),
a song with no video shows clips administrators picked (`/accounts/wrld-footage/`, admin tab `wrld-footage`,
terminal `footage`; backend docs/11-admin.md). Clips are cut in `WrldFootageEditor` (Files → right-click a
video → WRLD footage…, or the admin tab): one video can give several clips, and the editor saves a video's
whole list in one PUT (`saveWrldFootageFile`), so edit through that, not clip by clip. The reel
(`lib/wrldFootage.ts`) lives at module level for the same remount reason as the music video: two `<video>`
elements cross-fade between random 14-24 s stretches inside each clip's `start`/`end`. `WrldMusicVideo` puts
it under the video layer and keeps it up until the song's own video has shown once, then leaves the
visualizer for the video's gaps. A listener's `none` pick means no footage either. The cleared desk's
curtain doesn't show footage.
Anyone signed in can propose clips (backend docs/11-admin.md, "WRLD footage proposals";
`proposeWrldFootage` and friends in `lib/wrldFootageApi.ts`): the same editor opens with `mode="propose"`
(Files → Suggest WRLD footage…), the clips already showing are drawn fixed, and trusted accounts review
them in the admin tab `footage-proposals` ("Footage clips"), ticking which clips go in. New footage goes up
as a comp upload: the upload form picks clips from the local file (`onPick`), and `compUploads` proposes
them against the upload's proposal id once it exists. Such a proposal can't be approved (409 `not_ready`)
until the upload is approved. Terminal: `footage propose|proposals|proposal|withdraw|review`.

**Status / downtime.** The `status` view (`/status`, `StatusView.tsx`,
terminal `downtime`, Help → Service status, Settings → About) is a
GitHub-style status page. History is the server's: the backend's
`manage.py status_monitor` (started by `run.sh`/`run.ps1`/`run.bat`) checks
API, catalogue, files, streaming and 999 FM once a minute and `/status/`
serves 90 days of per-day seconds up/slow/down plus incidents (backend
`docs/24-status-page.md`; client `lib/statusApi.ts`). `fetchStatusPage`
saves each copy and returns it `cached` when the server doesn't answer, so
the bars still show during an outage. What's true right now comes from
`lib/serviceStatus.ts`, main window only (`startOutageMonitor` in `App`):
`apiClient` reports every request to the API origin, two network failures
or gateway errors (502/503/504, 52x) within a minute are confirmed with
`/health/`, and while that fails `ServiceDownBanner` shows and `/health/` is
polled (15 s, 30 s, then every 60 s). A raw `fetch` outside `apiClient`
doesn't feed it. A 403 `ip_blocked` (the API's IP blocklist) sets the state
`blocked` instead: the banner and the Status page say the network is blocked, not
that the site is down, and `/health/` is polled the same way. Never treat a failed
`recheck` as an outage without reading the state. The refusal carries the client's `ip` and the blocklist entry's
`block_id` (backend from 2026-12-28; older ones leave them out), shown as "IP … · Block #…" (`ipBlockText`) in the
banner, on the Status page and by `downtime`, so whoever asks to be let back in can say which block it is
(`ipblock show <id>`). Blocked requests are in no request log.

**Looking up a list's sessions** (`app` and `web`). Finding the file a session plays takes several
`/files/browse/?search=` calls, and the server allows 120 a minute; all of a playlist's at once got refused, dropped
songs from the export and may have got listeners blocked (`ignoring_limits`). Anything that resolves a whole list goes
through `lookupInBulk` (`lib/bulkLookups.ts`: three at a time, and all wait when told to); playing one song doesn't.

**Listening parties.** A pop-up, not a page (the user's call, 2026-12-09):
`PartyDialog.tsx`, mounted by App while `usePartyStore`'s `dialogOpen` is
on. Open it only through `openPartyDialog` (Tools menu, Home → Tools, the
player-bar button while in one, terminal `party open` / `open party`);
there is no `party` view. `/party` and `/party/<code>` load Home with the
dialog open, the code handed over as `invite` and taken out of the address
at once. Closing the dialog leaves the party running. WRLD has a party card
too (`WrldPartyWidget`, in every desktop WRLD layout, not just Widgets): up
while in a party, opened from WRLD's toolbar to start or join one, off with
`set wrld-party`. It is dragged, resized and folded through
`hooks/useWrldCard.ts`; its chat on screen counts as read. Backend
`docs/25-listening-parties.md`.
Members stream on their own; the server only relays who is in, chat and the
controller's `{track, playing, position}` stamped with server time. Socket and
state: `lib/partySocket.ts` + `store/partyStore.ts`; the player follow and
broadcast: `lib/partySync.ts`, main window only. A follower who plays or
pauses on their own stops following until Sync, instead of being snapped
back; store changes the sync makes itself are marked with `ours()` so they
don't read as the listener's. The host's EQ is the party's sound: state
frames carry `eq` (bands, boost, `fx`; backend `clean_eq`), other
controllers pass on the last one, and members hear it through `useHostSound`
(`lib/partyEq.ts`), which Player lays over their own settings without
writing them (party dialog toggle, `party eq`). Balance, mono and reverb stay
each listener's. Only songs and comp files can be shared
(`partyTrackOf`); local and donor files go out as `track: null`. Parties
live in Daphne's memory, so they need realtime to stay one process; the host
recreates the party under its code after a restart.
One member at a time is the **driver**: whoever sent the last state, or the
host. Only the driver moves the party on when a song ends; everyone else waits
for it, and another controller takes over if it goes silent. So Player wraps
every change it makes by itself (song ended, song failed) in `automatically`
(`lib/playerIntent.ts`), and a seek calls `notePlayerSeek`; a new path that
changes the song without the listener asking must do the same, or it is sent
to everyone as their choice. The queue is shared: `queue` frames (up to 200
songs) go into every member's own queue through `followTrack` /
`followUpcoming` (`queueSlice`), never `playTrack`, which replaces it. Frames
are ordered by the server's `at` (`lib/partyLane.ts`). A server without
`queue` frames ignores them. `scripts/party-sync.test.cjs` runs the real sync
code for several members against a fake server; run it after any change here.
`web` differs because it
is a browser: a follower on a page nobody has tapped waits for the first tap
(`soundBlocked`, or the player's recovery would skip songs), an invite code
opened signed out is kept in `sessionStorage` across Discord sign-in (the
callback reopens the dialog with it), and a new tab doesn't take the party
from the tab that is in it. Phones get in from Home → Tools only.

**Your devices** (`app` and `web`). Spotify Connect: one account's open
players find each other, one of them makes the sound and the rest show and
control it (backend `juicewrld/playback_devices.py`,
`docs/49-playback-devices.md`; client `lib/devicesSocket.ts`,
`lib/deviceSync.ts`, `lib/devicesApi.ts`, `store/devicesStore.ts`, panel
`DevicesPanel`, opened with `toggleDevicesPanel`; terminal `devices`,
`set connect-devices`). On a device that shows another one
(`useRemotePlayback.on`, "remote"), the store holds the other device's song,
queue and position, so views need nothing special, and Player loads no audio:
`deviceSync` reads store changes as what the listener asked for and sends
them as commands. So in Player, anything that touches the audio elements, or
changes the store because of them, must first check `remotePlayer()`, and a
store change that isn't the listener's goes through `quietly` in
`deviceSync`. Seeks and skips go through `seekAudio` and
`runPlayerCommand`, never an element. A device in a listening party or on 999 FM
never goes remote. Local files go out under a made-up name
(`elsewhere-<ref>` on the other side), never their path; they can be
controlled but not moved, and `queuePersistence` doesn't save a queue that
holds one. Only the stretch of the queue around the song is sent (300), so
edits splice into the active device's own queue (`upcomingAsked`,
`placeOfList`) instead of replacing it. Sessions live in Daphne's memory, so
realtime must stay one process. `scripts/device-sync.test.cjs` runs the real
code for several devices against a fake server; run it after any change
here (`DEVICE_SRC` for the `web` checkout). `web` differs in three places: no
pop-outs, `runPlayerCommand` comes from `Player`, and phones get the panel as
a sheet (mini player, WRLD's row of buttons, Home → Tools). The native mobile
builds got it with the 2026-12-15 relay, untested on a device.

**Collaborative playlists.** Spotify-style: the owner turns on an invite
link (`/playlists/join/<token>` on `shareOrigin()`), whoever opens it while
signed in joins, and collaborators add, remove and reorder entries. Name,
description, cover, visibility, deleting and the link stay with the owner
(backend `docs/05-playlists.md`, "Collaborative playlists"; UI
`components/PlaylistCollaborators.tsx`; terminal `playlist invite|collab|join|leave`).
Gate owner-only actions on `ownsPlaylist(p)` from `lib/userApi.ts`, which
treats a missing `is_owner` (older server) as owned. The list only includes
playlists you collaborate on with `?collaborative=1`; `getPlaylists` sends it
but caches under the old `PLAYLISTS_URL` key. Donor and local entries can't
go in a playlist you don't own (they'd only play for you), the same way they
can't go in a public one: every add-to-playlist picker checks both. List and
detail payloads carry URL avatars only (custom avatars are 500 KB data URIs);
the collaborators endpoint has the full ones.


**Reply notices** (backend `library/reply_notices.py`, docs/26 "Reply
notices"; client `lib/replyNoticesApi.ts`, `SongCommentNotifier`, terminal
`comments inbox`). A reply to a comment or a review is stored for 30 days and
pushed. The notifier fetches the unseen ones on the socket's `authenticated`
frame (not `onOpen`, which fires before sign-in) and marks everything it shows
seen, which counts for every device. To answer a reply, post with that
reply's id as `parent_id`, not the thread's: the server moves it into the
thread itself, and that id is how it knows who to notify. A review opens
through `openReview` (`lib/reviewFocus.ts`).

A top-level comment can carry `position_ms`. Only Now Playing's composer
offers one (`allowTime`: the playhead when the box gets focus, removable);
the track page and Song info post without. The count and the timed comments
come from one call per track change, `GET .../comments/summary/`, held by
`useCommentSummary`; call `refreshCommentSummary` after anything that changes
a song's comments. `playSongAt` seeks if the song is on, or plays it and seeks
once the new audio has loaded (it waits for the loading state, so the old
song's length is never used).

**Waveform seek bar.** `components/WaveformSeek.tsx` wraps the player bar's
`SeekRange` (Settings → Playback → Seek bar; `set waveform-seek`,
`seek-comments`, `comment-popups`; all in `SYNC_KEYS`). Bars come from the
server (`GET /files/waveform/`, backend `juicewrld/waveforms.py`,
`docs/27-waveforms.md`, prebuilt by `manage.py build_waveforms`), never from
the audio in the app. They are drawn once per width into a mask
(`--wf-mask`) under two color layers; the played layer's clip is written from
a store subscription, and pop-ups watch the playhead in their own subscriber,
so playback re-renders neither the bar nor the Player. The range input stays
on top, invisible once the bars are in. The row's height depends only on the
settings, not on whether bars loaded. Anything with no `/files/download/`
stream URL (local and donor files, 999 FM) keeps the plain bar
(`waveformSource`).

**Grails.** Fans mark the unsurfaced songs they want most (backend
`library/grails.py`, `docs/29-grails.md`; client `lib/grailsApi.ts`, state
`store/grailsStore.ts`; page `grails` at `/grails`, `GrailsView.tsx`; trophy
`GrailButton.tsx`; terminal `grails`, `grail`, `ungrail`). Only
`category: "unsurfaced"` songs can be grailed; `GrailButton` renders nothing
for others. Signed out works: the device keeps a random key in
`unreleased:grailKey` and sends it as `Authorization: Grail <key>` (not a
custom header, so no CORS change on the server), and `loadAccount` calls
`claimGrails` to move those grails to the account and forget the key. Toggles
go through `useGrailsStore.toggle` (optimistic, rollback with a toast, synced
across windows by a BroadcastChannel); don't call `setSongGrailed` from UI.
The ranking is cached ~90 s server-side, so the page lays your own toggle
over the cached count (`useLiveCount`). `group=song` folds a version group
into one row counted by distinct people. The Tracker's `sort:grails` reads
the store's counts; `trackerSearch` must not import the store. `is:grailed`
goes through `isSongGrailed` (see Search fields); phones' Tracker ignores
`sort:` tokens.

**Admin console layout.** `AdminPage` is a grouped glass sidebar
(`AdminSidebar.tsx`: Review / Manage / System, with pending badges) beside
the open section. The review queues (Song edits, Cover art, Remixes &
edits, Comp files, Applications, Reports, Feedback) are a centered feed of
cards from `components/adminQueue.tsx`: `QueuePage`, `QueueCard` (the
header is a button, so no buttons in its eyebrow/title/meta), `ReviewBar`,
`useQueueOpen` (one card open; the next one opens when the open card is
reviewed out of the list) and `useQueueKeys` (j / k). `QueueEmpty` takes `loading` and
`failed`, or a queue that didn't load says there is nothing to review. Reviews go
through `useReviewQueue` (`lib/reviewSends.ts`): the card leaves on the click and the next one opens, the queue's requests
go out one at a time in the background, and a refused one comes back with a notice. So don't wait for the answer or load
the list again after a review, and read the filter from a ref when the answer comes, as it may have been switched. Build a new queue
from those, not a list-plus-detail split. `QueuePage` also holds the song
and user menus (`queueMenus.tsx`): pass `songId` to `QueueCard` (and to a
`CardChip` that names a song), and write people with `UserName` and songs in
the body with `SongRef`, never as plain text or a menu of the tab's own. A new admin tab goes into
`GROUPS` and `ICONS` in `AdminSidebar.tsx` (otherwise it lands in System
with a generic icon), and into `OWN_HEADER_TABS` in `AdminPage.tsx` only if
it draws its own `QueuePage` header. Every submission queue shows the
submitter's record: `SubmitterBadge` (acceptance rate and trust level,
pending cards only) in the header and `SubmitterPanel` in the open card
(`components/SubmitterStats.tsx`). Both read `useSubmitterStats`, which pools
every card's id into one `GET /accounts/admin/submitters/?ids=` per tick
(backend `accounts/submitter_stats.py`, docs/10 "Submitter stats"); call
`refreshSubmitterStats(id)` after a review. A new proposal type goes into
`_sources()` there, or it won't count. Terminal: `submitter`.

**Ratings and reviews.** 1-5 stars plus an optional review per (song, user) (backend `library/ratings.py`, `docs/31-ratings-and-reviews.md`; client `lib/ratingsApi.ts`, `lib/songRatings.ts`, UI `SongRatings`, `StarRating`; terminal `rate`, `unrate`, `ratings`, `rating`). `Song.rating_avg` / `rating_count` ride on every song payload, but `/songs/` is cached 5 minutes, so read a song's numbers through `useLiveRating` (it lays what this device learned over the payload), and set stars only through `rateSong` / `unrateSong` (optimistic, rollback, shared across views and tabs by a BroadcastChannel). `mine` is `undefined` until fetched (`loadMyRating`), `null` for not rated. Only ratings with text are listed as reviews; stars alone still count. Anything that changes ratings outside `ratings.py` (admin, scripts) must call `refresh_song_rating`, or the song's average goes stale. `ratings/top/` ranks by a Bayesian average; don't sort by `rating_avg` alone. The "rate this song" card (`RatePrompt`, main window only; gating in `lib/ratePrompt.ts`, its own `unreleased:ratePrompt:*` localStorage keys; setting `ratePrompts`, `set rate-prompts`) shows at 60% of an unrated catalogue song: never in a session's first 3 songs, during WRLD or 999 FM, more than once per 30 minutes, or for the rest of a day after 3 dismissals in a row; it rates through `rateSong`.

**Juice Lore and official socials.** Two public pages (backend `juicewrld/lore.py`, `socials.py`, `lore_views.py`, `docs/37-lore-and-socials.md`; client `lib/loreApi.ts`, `lib/socialsApi.ts`, `LoreView`, `SocialsView`, frame `LoreShell`; terminal `lore`, `socials`; desktop Help menu, web phones' Home). The article, its numbered sources and the chronology are seeded from `juicewrld/lore_data/` on the first read and then edited by administrators on the page (`seed_lore --force` reloads the files over edits; administrators can do the same from the page's From repo button or `lore reseed`, backed by `/lore/reseed/`, once the backend with the new files is deployed). The server refuses a save whose body or events cite a number the source list lacks; keep it that way, every fact carries a source. Heading anchors are the server's `chapters` ids, matched to headings by title; don't slugify on the client. Follower counts are only what a platform shows publicly (YouTube's page count is rounded: `followers_approx`), always shown with `followers_at`, and a failed refresh never clears the last count; Instagram, X and Facebook have no public count or feed, so administrators may enter a count by hand (`manual`). Posts come only from the YouTube and SoundCloud RSS feeds (`manage.py refresh_socials --every 10800`). Handles were checked against the YouTube channel's own links and livefree999.org on 2026-12-03; TikTok and Apple Music were left out for want of an official link. Write about his death and addiction plainly and kindly, and keep the help lines (988, findahelpline.com, Live Free 999) on both pages.

**Community editing.** Page history, the Contribute page and votes on pending song proposals (backend `accounts/community_editing.py`, model `ProposalVote`, `docs/45-community-editing.md`; client `lib/communityApi.ts`, `SongHistory` on the track page and Song info, `CommunityView`, `SuggestionVote`; terminal `songhistory`, `suggestions`, `suggestion show|vote|unvote`, `leaderboard --week`, `proposals --votes`). History is built from approved and reversed proposals only: `before` is the snapshot taken when the proposal was sent, `after` is `applied_data` or `proposed_data`, so direct Django-admin edits never show. Long fields come as lengths only; fetch the text per change (`getSongHistoryField`). The public pending list carries no proposed values and refuses any status but `pending`; keep it that way (rejected content and reviewer notes stay private). What a pending edit would change comes from `GET /accounts/proposals/public/{id}/`, signed in only (the same people who can vote) and pending only (404 after review): `SuggestionChanges` shows it when a Community row or a page-history pending row is opened (diffs in `components/ChangeDiff.tsx`). Its `before` is the submit-time snapshot and `now` appears only when the song has changed since. Votes are optimistic and not allowed on your own proposal. Its Missing info tab (`MissingBoard`) lists songs from `GET /juicewrld/songs/missing/` (song page extras) and opens the editor on the missing field. The page was called Community until 2026-12-11 (the user's call): it shows as Contribute at `/contribute`, but its view id, `sideNavHidden` key and `nav` name stay `community`, and `/community` and `open community` still open it. Its tabs (and the Recent changes feed, which News shares) keep each query's last result in memory through `hooks/useCachedFeed.ts`: shown at once on a tab switch, refetched quietly once over a minute old. Votes go into every cached copy (`patch`). Give a new tab or list there the same hook rather than its own fetch on mount.

**Song page.** The `track` view (`TrackView.tsx`, `/track/<id>`) is a whole
page per song, not just the share-link card it started as. Open it only
through `openSongPage` (`lib/songPage.ts`): the store's `songPageId` carries
the id, because `file://` has no path to read and the path moves to `/wrld`
while the page stays mounted under WRLD; from a pop-out it asks the main
window (`open-song-page` player command). Ways in: the song menu's Song page,
the player bar and Now Playing titles, Song info's arrow button, the app
menu's Edit → Song page, terminal `open track <title|id>`. Song info and the
page share their facts (`SongDetails.tsx`: `SongFacts`, `SongLyrics`,
`SongReportButtons`); a new song field goes there once, never into
`SongInfoModal` or `TrackView` alone. Song info is off for now (the user's
call, 2026-12-10): `SONG_INFO_ENABLED` in `lib/songPage.ts` is false, so
`SongInfoModal` sends every opening to the page and the menus drop Song
info; keep new entry points on `openSongPage`. Double-clicking a song in
Discography opens its page (other lists still play on double-click).

**Menu layouts.** The docked side menu (left or right, not the pill) shows
every page in fixed sections (Archive, Listen, Social, More; the menu
itself shows them as one list with no headings or gaps, only Settings and
the collapsed menu's rules mark them), some folded
into an expandable group (Community holds Contribute, Grails, Group buys,
News and Statistics; Me holds Wrapped, My proposals, Terminal, Games and Chat). A group can hang off a page (`NavGroupDef.page`): Discography's
row opens the Discography page and its chevron folds out Juice Lore and
Official socials. Hiding that page leaves the rest as a plain group, and its
group id is not a hide key. A group's id shares `sideNavHidden` and the `nav`
command's names with the views, so it must not equal a view id (hence
`community-group`). The layout lives in
`NAV_SECTIONS` / `GROUP_PAGES` in `lib/navItems.tsx`; a new page goes into a
section or group there, or it lands in More. Its order is fixed and only
hides are stored, in `sideNavHidden` (separate from `navVisibility`, which
still drives the top/bottom bar, the pill and the phone tab bar). A group
down to one visible page shows as that page alone. The bar and the pill keep
their user-ordered list plus an Explore button listing every other page in
the same sections. Settings → Menu items and the `nav` command follow
whichever layout is active (`isSideNavLayout`). This replaced day 18's
Explore page plan; pages from later days just join a section. The avatar
(the `profile` control, side menu and bar) opens an account menu: Your
profile, My proposals and Log out; right-click still copies the sign-in token.

**Juice Lore suggestions** (`app` and `web`). Anyone
signed in can suggest edits from the Lore page with the same form editors
administrators use (`LoreEditors.tsx`, `suggest` prop); admins review them in
the admin tab `lore-suggestions` (`LoreSuggestionsTab.tsx`, word diffs from
`lib/textDiff.ts`); terminal `lore suggest|suggestions|suggestion|withdraw|review`.
The backend stores the *changes* against the copy the listener edited, not a
whole copy, and approval applies only parts that still read as they saw
them (`juicewrld/lore_suggestions.py`, backend docs/37). Always send the
loaded copy as `base`; never build a suggestion from a refetched page, or
edits made in between show up as the listener's.

**IP traffic** (admin tab `ip-blocklist`, Traffic view: `IpTrafficPanel.tsx`; terminal `ipblock top`,
`ipblock traffic <ip>`; backend `accounts/ip_traffic.py`, docs/11-admin.md "Admin: IP traffic").
Counted per address and hour in `ClientIPMiddleware.process_response`, not read from the request log:
the log is quiet about file downloads (`should_quiet_request`), which are most of the bytes. Each process
batches in memory and writes Redis every 5 s. `blocked_by` is added after the 15 s answer cache, so a
block shows on the next load; keep blocklist state out of anything cached there. Opening a row on the Blocklist
view (`IpBlockDetail`, `ipblock show`, `GET ip-blocklist/<id>/`) lists the requests from the 24 hours *before* the
block: the log scan starts at `blocked_at`, not now, because 64 MB of log is only hours of traffic. The flag behind
a block is found by the `(flag #N)` that ends its reason, so keep that wording in `block_places`.
Administrators and trusted accounts are never blocked (backend `accounts/staff_access.py`): their token or API key
passes, and so does any address they used in the last 24 hours, since audio, covers and websockets carry no token.

**Security flags** (`app` and `web`; same tab, Flags view: `SecurityFlagsPanel.tsx`, badge `openSecurityFlags` in
`useAdminQueue`; terminal `ipblock flags|flag|auto`; backend `accounts/ip_flags.py`, docs/11-admin.md "Admin: Security
flags"). Per-minute counts from `ClientIPMiddleware`, compared with `RULES` every 30 s over 10 minutes. Two things are
deliberate: a rule is `blockable` only if every address it lists took part (an endpoint's or a shared account's
addresses include ordinary listeners, so those are picked by hand), and no rule blocks by itself until an administrator
turns it on. A new sign-in path must call `mark_login` (`login_guard.py`) and be in `LOGIN_ROUTES`, or guessing there
raises no flag. One that checks a 2FA code must also call `note_failure` (feeds `password_stolen`), and a new token or key
authentication class `mark_bad_key`. `options` (`OPTIONS`: instant, escalate, neighbours, end_sessions) widen automatic
blocking and are off at first too. An endpoint whose 404 is normal and takes an id (avatars) goes in `PICTURE_ROUTES`,
or pages full of them look like `id_walking`; never name a real endpoint like a trap page (`_TRAP_PATHS`, tested).

**WRLD skin** (`app` and `web`, the default since 2026-12-09). Skin `wrld` (`backdrop: 'wrld'` in `lib/skins.ts`) puts WRLD's background behind every page: `html.skin-wrld` restyles `AmbientBackdrop` to WRLD's blurred, dimmed cover, and `WrldSkinBackdrop` runs WRLD's visualizer over it with WRLD's settings. One engine serves both that backdrop and the WRLD tab (`lib/wrldSkinEngine.ts`), because building a second engine on the switch stuttered; don't give WRLD its own engine while the skin is on. In the tab WRLD only takes over the layout: its background is left out (`data-wrld-clear`) and the canvases stay in the backdrop, so the scene runs on unbroken. Fullscreen WRLD keeps its own background and moves the canvases into its portal. Every way into WRLD now has an entrance: the player bar's slide, or from anything else a cross-fade set up in `setActiveView` (`fadeIntoWrld` in `lib/wrldExpand.ts`), which keeps the page being left mounted under WRLD and, under the skin, fades it out. The cross-fade also leaves a fading copy of the player bar (`ghostPlayerBar`), and the visualizer eases its focus, intensity and protected areas toward each new layout (`easeLayout` in `lib/viz`), so the handover from the backdrop to WRLD doesn't snap. Opened from the player bar, WRLD gets a down arrow (`minimizeWrld`; Back does the same) that slides it back into the bar (`collapseWrld`): `activeView` is already the page underneath while WRLD is still mounted over it, so don't take "WRLD is mounted" to mean it's the active view. Feed layouts through `setLayoutProvider`; don't bypass the easing. WRLD's engine draws in a worker (`new Visualizer(…, { offThread: true })`; `lib/viz/core.ts` is the drawing, `worker.ts` hosts it, `index.ts` stays on the page with the audio taps, layout reads and artwork sampling, and posts them over), because a view mounting on the main thread (~70 ms for Home in a dev build) froze the always-moving scene into a hitch on every page switch. Profiled 2026-12-10 at 144 Hz over 8 switches: the page missed 21-26 frames, the worker 0-3. A 30 fps cap or a pause on switches helped nothing and 30 fps judders at 144 Hz; don't bring them back. The canvases are placeholders once transferred: never touch their size or context on the page, and move them in the DOM freely (fullscreen does). A worker that fails to load or throws drops back to drawing on the page with new canvases and the last state replayed (`dropWorker`). The Desktop curtain still draws on its page. Every device was moved to this skin once (`initialTheme` in `useStore`, localStorage `wrldSkinApplied`); the first account sync after that keeps it over the server's older theme unless `user_settings.wrld_skin_applied` says another device already did the switch. `web` differs: the page left for WRLD stays mounted under it (App's `bgView`), so WRLD keeps its own background there (`seeThrough` is false in `WrldView.desktop`) and `WrldVisualizer` moves the borrowed engine's canvases into WRLD, as fullscreen does on `app`; the browser's own Back slides WRLD down too (`syncFromPath` in App), and WRLD only counts as opened from the bar when a bar is on screen, since phones' WRLD closes its own way; phones get the skin's backdrop colors but no backdrop visualizer, and `fadeIntoWrld` does nothing without the desktop player bar. Desktop Discography has no Lyrics tab any more (lyrics are searched from its search box), but the web phones keep theirs (`PHONE_TRACKER_TABS`, `isTrackerTab(v, true)`).

**BPM and key.** `bpm`/`key` carry `bpm_source`/`key_source` (`editor`, `analysis`, `filename`, or `''` for old values) and confidences (backend `juicewrld/bpm_key.py`, `manage.py analyze_bpm_key`, `docs/40-bpm-and-key.md`; client `lib/bpmKey.ts`, `BpmKeyDetails`, terminal `bpm` / `key`). `bpm` is text on the server even though old forms send a number. The estimator never overwrites an `editor` value or a filled value with no source. Confirming an estimate is a song proposal with the same value plus `bpm_source: 'editor'` (the only value a proposal may send there); any approved change to `bpm`/`key` makes it `editor`. Without the beat's named tempo the audio estimate lands on the half or 2/3 pulse about one time in eight.

**Charts and Wrapped.** Charts (`charts`, `/charts`, `ChartsView`,
`hooks/useChartsPage.ts`; backend `docs/39-charts.md`) reads
`/plays/top-songs|top-albums|top-producers/` (shared `range`, `era`,
`category`), best rated from `/library/ratings/top/`, and
`/charts/everywhere|lastfm/`, whose Last.fm and official-YouTube counts come
from `SongExternalStats`, filled daily by `build_song_extras` from server env
keys (`LASTFM_API_KEY`, `YOUTUBE_API_KEY`, `YOUTUBE_OFFICIAL_CHANNEL_ID`);
Spotify has no stream counts and is skipped. Always show those counts with
their `fetched_at`. Wrapped (`stats`, `/wrapped`; `/dna` opens it too) is
one page with Your DNA folded in since 2026-12-11 (the user's call): there
is no `dna` view any more. `StatsView` (web: `.desktop` / `.mobile`) reads
everything from `hooks/useWrapped.ts`, which resolves every song ever played
once and slices by `DnaPeriod` (7 / 30 days, this month, this year, all
time); the DNA parts are in `WrappedDna.tsx`. The terminal keeps `stats`
and `dna` as separate commands. DNA (`lib/listeningDna.ts`) is built on
the device from `listeningPlays` + `songPrefs` and never sent anywhere; the
share card (`lib/dnaCard.ts`) is a plain canvas, so don't draw cover images
on it (they'd taint the export). Every DNA tag must carry its `why`
sentence. The listener board only ranks 7 days, 30 days and all time:
`ListenLeaderboard` shows 30 days for this month and all time for this
year, and says so in its header.

**News channels.** Admin tab id `news-channels` is `NewsChannelsEditor`, not
the Files-tab Channels tab (`channels`). `all` is a client-only tab and is
never a channel id. Terminal: `news channels`.

**Group buys.** `GroupBuy` rows (backend `juicewrld/group_buys.py`,
`group_buy_views.py`, `docs/28-group-buys.md`; client `lib/groupBuysApi.ts`,
page `groupbuys`, song block `SongGroupBuys`, terminal `groupbuys` / `groupbuy`)
replace `Song.groupbuy_info`, which stays on song payloads for old clients and
is no longer read or written by the app; don't build on it. One buy can cover
several songs. Anyone signed in changes buys only through group buy proposals
(their own queue, `groupbuys/proposals/`, admin tab `group-buys`, not the song
edit proposals; they count toward the open-editing pending cap); a trusted
account's proposal applies at once. Money is what fans listed: label it
"listed goal". Never show seller or payment links; the server strips links
from every text field, so don't add a URL field. New songs from a sheet sync
get buys from `manage.py import_group_buys`; the sheet has no group buy tab.
The server refuses a buy that repeats another (409 with `duplicate_of`: it
shares a song and runs over the same days); edit that buy instead. Most rows
come from juicewrld.io's group buy log, read 2026-12-11 (backend
`juicewrld/group_buy_data/`, loaded once by a data migration that also folds
repeated buys together).

**Library tools** (`app` and `web`). One dialog (`LibraryToolsModal`, opened through `useLibraryTools` in `store/libraryToolsStore.ts` from Tools → Library tools…, Home → Tools and the Library's Import menu; on `web` the Playlists New menu and the phones' Playlists sheet), with three tabs. **Spotify import**: `POST /library/import/spotify/` (backend `library/spotify_import.py`, `docs/42-library-import.md`) lists a public playlist's tracks with the server's own Spotify key (`SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` in the server env; 501 without them), or a CSV export is parsed on the device. The server reads Spotify's `/playlists/{id}/items` (the `/tracks` route went in 2026) and takes each entry's `item`, falling back to `track`; a playlist Spotify won't show the key is a 404 that points at the CSV, and Spotify's own rate limit comes back as 503 with `Retry-After`. Matching is `lib/spotifyImport.ts`, which imports nothing so `scripts/spotify-import.test.cjs` can run it; keep it that way. Never ask for or send a Spotify login. **Backup**: `lib/libraryBackup.ts`, a JSON file (`format: "unreleased-library"`, `version`) of likes, owned playlists as playlist item inputs, device playlists, folders and song prefs. Import only merges: a same-named playlist that already holds every entry is skipped, otherwise it becomes "(imported)"; donor and local entries never go into a public one; prefs fill empty fields only. Likes go up through `addFavorites` (`POST /library/favorites/` with `song_ids`, 500 a call; one at a time against a server that answers 404), never a request per like. **Download everything**: `lib/libraryZip.ts` plans the files first (count and a size guess from length and file type) and saves through `clientZip`, so call `openLibraryZipTarget` before any await. Songs with no audio go in as `.txt` facts: a `ZipItem` with a `blob` is written as is. The ZIP tab is hidden when `IS_MOBILE`. Terminal: `import spotify`, `library export|import|zip|tools`.

**Studio.** The multitrack editor for studio sessions and fan remasters (`studio` view, `/studio`, `SessionMakerView.tsx`,
parts in `components/studio/`; engine `lib/sessionMaker.ts` and `lib/studio/`; server `lib/studioApi.ts`, backend
`accounts/studio*.py`, `docs/44-studio.md`; terminal `studio`; Tools → Studio and the side menu's Listen section). It started
as beta's Session Maker, so storage keys still say `sessionMaker`/`session-maker`; don't rename them (saved projects live
there), and fill in defaults for new fields on load.
- **The mixer exists twice** and must sound the same: `lib/studio/dsp/` (web, and exports without the host) and
  `native/vsthost/session_fx.h`, `session_mixer.h`, `session_dsp.h` (Windows). Both follow `lib/studio/mixSpec.ts`. Change
  both, run `node scripts/build-vsthost.mjs`, then `node --test scripts/studio-native.test.mjs`, which renders through both
  and fails when they part. A new effect goes in `EFFECTS` (`lib/studio/effects.ts`) and is then tested by itself. Projects
  from before the mixer keep their old lane effects (`dsp/legacy.ts`).
- One bad number (NaN) in an effect with feedback silences the lane for good. A read from a ring buffer must allow for
  `p + n` rounding to `n`.
- Clips, bar numbers and the grid are drawn only inside `Shown` (`components/studio/shown.ts`). The scroller keeps its class
  `timeline-scroll`, and every zoom goes through `setZoom`, or clips blink or go missing. Waveform and meter canvases use
  `KEPT`, or they go blank when the graphics card resets.
- Fields that save while typing use `leaveField`, or the next shortcut types into them. New keys go in `KEYS` in
  `GuideDialog.tsx`. Alt+Left and Alt+Right are the app's Back and Forward.
- Opening a project or session from elsewhere goes through `lib/sessionMakerOpen.ts`. Keep Studio behind `import()`
  (`scripts/startup-bundle.test.cjs`).
- Takes come from the session zip (byte ranges, `remoteZip`), a zip or folder on this device
  (`lib/studio/deviceSession.ts`), imports (IndexedDB) and server audio (`SmProject.remotes`). An import whose audio is gone
  gets its id back when a file with the same name and size or length is imported (`importAudioFiles`). Pro Tools sessions
  (`lib/studio/ptx.ts`) carry the engineer's clip positions; Logic's files carry none, so a take's `position` can be null
  for a whole session. A file's own header can name a length far past its end (a recording cut short): cap it by the size.
- Vocal separation runs on the server; the editor polls the jobs in `separations` (drops a 404, waits a round when rate
  limited), and `applySeparation` swaps the stem in as one undo step.

Fan remasters
(`requestRemaster`, song menu on unsurfaced songs) start from
`/studio/remasters/{id}/`. On Windows the desktop app mixes in the native
`vsthost.exe` (`native/vsthost`, VST3; built by `scripts/build-vsthost.mjs` in `build-windows.yml` and
`release.py`). Settings → Plug-ins shows only where the
host runs (`useVstPlugins().available`). Post to
the community renders the mix (MP3 through main's ffmpeg on desktop, WAV on
the web) and opens `CommunityEditSubmitModal` prefilled (`communityEditPrefill`)
as kind `studio_edit`, or `remaster` for a remaster project; the server adds
"(Fan Remaster)" to such titles and files them under `Studio Edits/` and `Fan Remasters/`. The dialog offers those
two kinds only when Studio hands one over (`STUDIO_EDIT_KINDS`); review, the admin edit dialog and `remix edit` take
every kind (`ALL_COMMUNITY_EDIT_KINDS`). A profile's "Made in Studio" card reads the public list with `?user=`
(`listUserEdits`), never a per-user route with the full serializer (notes, review notes and hashes stay private).
On `app`, App keeps Studio mounted once visited and only hides it on other pages (`keepStudio`), so an open
arrangement and its loaded audio survive a page switch; `web` mounts it as an ordinary page, and phones don't
list it. Account copies are `cloudId` on the local
project; the copy changed last wins when opening.

**Catalogue games.** HiLo, Leaked First, Beat Credit and Buy-In (backend
`accounts/games.py`, `games_views.py`, `docs/34-games.md`; client
`lib/gamesApi.ts`, `lib/catalogueGames.ts`, one page `CatalogueGameView`
per game at `/hilo`, `/leaked-first`, `/beat-credit`, `/buy-in`, the hub
`GamesHomeView` at `/games`; terminal `hilo`, `leakedfirst`, `beatcredit`,
`buyin`, `games`). The daily set is built once per day (`GameDaily`,
`manage.py build_game_dailies`, also lazily on the first request) and its
payload never holds answers: each pick goes to `games/daily/check/` and the
result is scored again on the server from the picks. Unlimited play builds
rounds on the client from the hour-cached pools, which do carry answers, so
the server replays unlimited runs against the pool and never trusts a sent
score. Streak games end at the first miss; Buy-In is five rounds of 0-100.
Buy-In reads finished, non-fake `GroupBuy` rows only and shows "not enough
data yet" (`available: false`) without them. There is no XP: it waits for
XP_LEVELS_PLAN.

1v1 for Wordle and HiLo shares Heardle's socket (`/ws/heardle/match/`) and
tables: `HeardleMatch`, `HeardleQueueEntry` and `HeardleVersusStats` carry a
`game` (default `heardle`, so older Heardle clients are unchanged), and
`HeardleVersusStats` is one row per user per game, not one per user. The
Wordle and HiLo client is `lib/versusSocket.ts` + `GameVersusPanel`, chosen
through `VersusPicker` (Heardle's Versus tab and the hub). Mount one versus
panel at a time: each opens the socket, and two would both take the pairing.

**Search fields** (backend `docs/41-search.md`). The Tracker's
`field:"value"` syntax (`lib/trackerSearch.ts`) also reads what a song was
made from: `beat:`, `loop:`, `midi:`, `kit:`, `pack:` come from
`instrumentals` through `lib/beatCredits.ts` (labels are often glued onto the
previous word or run together on one line; test changes against
`scripts/beat-credits.test.cjs` and the live `/songs/?all=true`), `og:` from
`file_names`. `bpm:` takes ranges and falls back to the tempo in the beat's
name, since `bpm` is empty until the BPM/key analysis runs. `key:` is the
musical key (`song.key`); the tracker key `original_key` is `trackerkey:`.
`has:` / `is:` are flags; `is:liked` reads `lib/searchLookups.ts`, which the
store fills, and `is:grailed` reads `isSongGrailed`, so the search never
imports a store. `has:groupbuy` also reads `lib/searchLookups.ts`, filled by
`groupBuySongIds`. `has:snippets` reads the list rows' `snippet_count`. Parsed credits
are cached per song object (`songBeatCredits`), so typing never reparses.
The app-wide search is quick open (below). The Beats group lives in the Tracker under
its search (`TrackerBeats`, `lib/beatIndex.ts`). To run a search from
anywhere, call `openTrackerSearch` (`lib/trackerNav.ts`), which also works
from Song info's pop-out. Terminal: `tracker <query>` (not `search`, a chat
slash command), `beats [query]`.

**Quick open** (`app` and `web`; Ctrl+K, Home's search button, Edit menu, terminal `open quick [words]`): `QuickOpen.tsx`,
matching in `lib/quickSearch.ts` (imports nothing, so `scripts/quick-search.test.cjs` can run it), what it lists
besides songs and people in `lib/quickOpen.ts`. Settings rows come from `lib/settingsIndex.ts`, which Settings'
own search uses too; a new page, dialog or setting row is found only once it is in one of those two files.
Picks are kept as references (`song:123`, `view:charts`), so changing a kind's prefix empties people's recent list.
The shortcut sheet (`?`, `ShortcutsSheet.tsx`) reads `HOTKEY_ACTIONS`; what the mouse does goes in its `MORE` list.

**Playing, queueing and dragging** (`app` and `web`).
- `playTrack` or `jumpToTrack` on the song that is already on bumps `replays`, which makes Player start it over;
  nothing else in the store changes, so an effect that waits for a new `currentTrack` won't see it.
- A pop-out has its own copy of the store. `playTrack`, `playNext` and `addToQueue` there send a player command to
  the main window (`leaveToMainWindow` in `queueSlice`); a new queue action a pop-out can reach must do the same.
- Clear and Save go through `lib/queueTools.ts` (Undo puts the whole queue back, shuffle order included).
- "Stop after this song" is `sleepAfterSong`. It and `sleepTimerEnd` switch each other off, crossfade is skipped
  while it is on, and a device being controlled is paused from `deviceSync` just before the end.
- Songs are dragged with `startTrackDrag` (`lib/trackDrag.ts`), with `data-track-drag` on the row, and a list with
  a multi-select calls `useDragSelection`. `TrackDropDock` shows where they can go. In a list that can also be
  reordered pass `copyMove`: the dock then waits until the pointer is at the player bar, or it would cover rows.
  Rows moved down land *below* the row under the pointer (`.drop-below`), moved up above it.
- Arrow keys walk any list whose rows have `data-track-drag` (`lib/rowKeys.ts`): Down from the list's search box goes
  in, Enter clicks the row's button titled "Play", Ctrl+Space selects. A new list gets it from the attribute alone.
- What can be done with a selection goes in `SelectionBar`, which floats over the list; end the list with
  `SelectionBarRoom`. A bar in the page's flow ends up behind the player.
- Testing a drag over CDP: a move onto a new element only fires `dragenter`. Send the last `mouseMoved` a few
  times on the same spot, or no `dragover` comes and the drop is refused.

**Saved searches** (`app` and `web`; the bookmark button beside Discography's search, quick open, terminal `searches`).
`lib/savedSearches.ts` (imports nothing, tested) and `store/savedSearchesStore.ts`, kept on the device. One holds the
query, the filters and the order; a new Discography filter has to go into `SearchSetup`, or saving drops it. Open one
through `openSavedSearch`. The strip above the search counts and plays what's listed (`listed` in `ApiTrackerView`).

**Going back** (`app` and `web`). `lib/navHistory.ts` keeps the *places* visited, a page plus what was open on it, for the
mouse's Back and Forward, Alt+Left / Alt+Right and every page's own arrow.
- A page's arrow calls `goBack(fallback)` from the store, never `setActiveView(previousView)`: that forgot what was
  open and made two pages bounce off each other.
- A page with an id of its own (song, album, person, playlist, profile) needs that id in both `placeOf` and
  `navigateHistory` in `useStore`, or Back skips it. `playlists` holds a number for a site playlist, a string for a device one.
- Changes of place in one turn count as one step, so `setAlbumsSelectedId` and `setActiveView` may follow each other.
- What a page opens inside itself (an article, a folder, an album in Library) closes on Back through `usePageBack`;
  dialogs and menus through `useEscapeToClose`. `pressBack` tries those before it leaves the page.
- Scroll is put back by itself (`lib/pageScroll.ts`: the largest scroller under the page's `data-view`), and waits
  while `SkeletonRows` / `SkeletonCards` stand in it. A page that shows one thing after another in one scroller uses
  `swapScroll`, or the new thing opens as far down as the old one was.
- Search, filters, order and loaded rows use `useKept(name, initial)` instead of `useState`: kept when the page is
  come back to, fresh when it's opened anew. An effect that resets something when a filter changes must be
  `useOnChange`, as an effect also runs on mount and would undo what was kept.

On `web` the browser's own Back and Forward still work: `nav.browserStep` runs first on `popstate`, so what the pages
change then counts as that step. A folder in Files is in the address, so there `usePageBack` only takes a search. `web`
has no `queueOriginal` in the queue and no pop-outs, so leave those branches out when porting.

**Last answer first** (`app` and `web`). Pages show the last answer at once and the fresh one when it comes:
`lastThenFresh(load, signal, show, typed)` in `apiClient`. `load` must pass the signal on and its request needs a
`cacheKey`, or nothing is kept; `typed` leaves the kept copy out for searches. Don't let anyone edit from a kept copy
(the Lore page waits for the live one). The catalogue itself is kept in IndexedDB (`lib/keptLists.ts`, `orKept`), so
`loadAllSongs` can hand out an older copy while the site is slow or down, then the fresh one.
First visits with nothing kept show `SkeletonRows` / `SkeletonCards`, not a spinner.

**Playlists on this device and local albums** (`app`). A device playlist is one page signed in or out
(`LocalPlaylistSongs`); reordering works on ids through `lib/listOrder.ts`, as songs whose drive is unplugged are in the
list but not on screen. Deleting goes through `lib/deletePlaylists.ts`: a synced playlist asks first, one on the device
goes at once with an Undo. The Library's albums come from `lib/localAlbums.ts` (tags, and the folder where no album
artist is given); don't group by album and artist by hand, or an album with guests falls apart.

**Mixes and Autoplay** (`app` and `web`). "Start a mix" (the song menu, quick open, terminal) goes through
`openMix`; Home's Mixes row through `lib/homeMixes.ts`. What goes in is picked on the device: `lib/songMix.ts` and
`lib/mixPlans.ts` import nothing, so `scripts/song-mix.test.cjs` can run them; keep it that way. Autoplay
(`lib/autoplay.ts`, the switch at the end of the queue, off by default) adds similar songs once two are left. It runs in
the main window only, and in a party only for the host. Which songs it added is kept in
`lib/autoQueued.ts` for as long as the window is open: anything that adds the listener's own songs to the queue goes
through `withOwnSongs`, which puts them ahead of Autoplay's.

**Session links** (`app` and `web`). The file someone picks for a session song (`lib/sessionEditOverrides.ts`) is kept per comp
on the device and goes up with the account's settings as `session_links`, newest first and capped, since settings over 50,000
characters aren't saved at all. A link taken off stays as an empty path, or another device would bring it back. Write only through
`setSessionEditOverride` and then `_scheduleProfilePush(['userSettings'])`. Read with `peekSessionEditOverride`, which answers
with a link made in another comp when this one has none, and use the `channel` it gives, not the one that's on. A file that's
gone (404) is looked for by name once (`replaceGoneSessionFile`); picked covers do the same in `lib/goneCovers.ts`.

**Song prefs.** A pref changed or reset on this device goes through `markSongPrefUnsent`, or the next account sync
brings the server's old value back.

**Lyric annotations.** Notes on one to four lyric lines (backend
`library/annotations.py`, `docs/32-lyric-annotations.md`; client
`lib/annotationsApi.ts`, `lib/annotationAnchors.ts`, state
`hooks/useSongAnnotations.ts`, UI `components/LyricAnnotations.tsx`, admin tab
`annotations` "Lyric notes"; terminal `annotations`, `annotate`,
`annotation`). A note is tied to its lines' text, not their index:
`placeAnnotations` finds `anchor_text` in the lines `lyricLinesOf` gives
(synced line texts, else the plain lines), nearest `anchor_index` when it
repeats, and a note whose text is gone is "detached" (listed, not marked).
Index lines with `lyricLinesOf` everywhere, including when writing a note, or
`anchor_index` drifts. Marks show in `LyricsDisplay` (not compact, not over
999 FM) and in `AnnotatedLyrics`, which is what `SongLyrics` in
`SongDetails.tsx` draws, so the song page shows the synced lines when there
are any. WRLD's classic lyric lists (app, web desktop and web phones) show no
marks, only a note button on the line being sung (`SungLineNote` with
`usePlacedAnnotations` / `notesOnLine`); the iJWA lyric styles draw no marks
either, but `LyricStageView` floats the same button beside Karaoke's sung row
(the stage's corner in the styles without rows). The Widgets layout's player
widget draws its own lyrics in a frame, so the bridge sends it `lyricNotes`
(play-clock stretches of lines with notes, `nowLyricNotes`) and its button
sends `lyric-notes`, which opens `LyricNotesDialog` in `LyricLineMenuHost`.
`AnnotationPopover` takes
the anchor element, not a rect, and follows it, since synced lists scroll the
line on after the click. In `LyricsDisplay` the
underline goes on a span around the words, never on the line's box, or it
runs on under the background lines inside it; a note on a background line
gets its mark through `BackingLyricLines`' `extra`. Untrusted authors' notes,
and their edits to reviewed notes, wait for review and count toward the
open-editing pending cap and submitter stats. Votes are optimistic.
Similar notes: `GET /library/annotations/similar/` (backend
`library/annotation_similar.py`, docs/32 "Similar notes") finds approved notes on
other songs' lines sharing a phrase that is rare across the catalogue's lyrics
("R Kelly", not "I got high"). `AnnotationForm` suggests them when given `songId`
(Use text copies one in), and `AnnotationPopover` lists them plus other songs'
un-noted lines under the notes; terminal `annotation similar`. Rarity comes from
an in-memory index of every song's lines, so test thresholds against the live
`/songs/?all=true`, not a handful of songs.
A line with no note of its own also gets marked when a note on another song is about
something in it: `GET /library/songs/{id}/annotations/similar/` (whole song at once,
`getSongSimilarAnnotations`), placed by `placeWithBorrowed` in `useSongAnnotations.ts`.
Those notes carry `borrowed` and aren't the song's: never look them up in its `notes`,
edit them or count them (`currentNotes` handles open popovers). A new lyrics view uses
`placeWithBorrowed` / `usePlacedAnnotations`, not `placeAnnotations` alone. The match is
stricter than the suggestions (`note_subjects`: names, colored or repeated words, the
whole line), because sharing just any rare phrase marked "love to flirt" lines with a
note on R. Kelly.
Right-clicking a lyric line opens one menu everywhere (Add a note, Share
lyrics from that line, plus a view's own entries such as Download synced
lyrics): a view calls `openLyricLineMenu` (`lib/lyricLineMenu.ts`) and the
one `LyricLineMenuHost` in App shows the menu, the note dialog and
`ShareLyricsModal` (`startLine`). Views tag lines with `data-lyric-line`
(the index in `lyricLinesOf(raw, null)`); plain `<pre>` lyrics find the
line from the click point (`plainLineAtPoint`); the iJWA styles give
Karaoke's row (`data-lyric-time`) or else the sung line. A new lyrics view
joins through the same call. 999 FM and pop-outs keep the download alone.
The player widget (WRLD's Widgets layout, and the desktop window) is the
exception: it is a frame with its own right-click menu (`desktop/widgetMenu.ts`,
part `lyrics`), so it lists Add a note and Share lyrics itself and opens the
same dialogs through `openLyricLineDialog`. An entry for "right-click the
lyrics" goes in both menus.
On `web` phones, WRLD opens it by press and hold on a synced line.
A note can also color words of its lines (`colors`: `{line, from, to,
color}`, offsets in the stored, whitespace-collapsed line), with or without
text; colors go through review like text. The list call sends `?colors=1`,
without which the server leaves out text-less notes (older players would
show them empty). Color-only notes get no mark or note button on
playing lyrics and no entry in the line's note dialog, your own included
(`hasNoteText`); only the song page still lists your own (`showsAsNote`),
to edit or delete.
Karaoke's note button is placed by `noteSpotOnRow`, from where the words end:
a row's box is as wide as the column, not its text.
The form's Color words painter (`WordPainter` in `LyricAnnotations.tsx`)
colors whole words; the terminal colors any phrase (`annotate --color c
--words "…"`, `annotation color <id> <c>|none ["words"]`).

**Song page extras.** Five blocks on the track page and Song info (backend
`juicewrld/song_extras_views.py`, `docs/33-song-page-extras.md`; client
`lib/presenceApi.ts`, `lib/songExtrasApi.ts`, UI `components/SongExtras.tsx`;
terminal `listening`, `related`, `missing`, `links`, `link`). **Listening
now**: presence lives in Redis (`juicewrld/presence.py`, 75 s TTL, memory
fallback), fed by one heartbeat from the main window only (`startPresence`
in `App`: every 30 s while visible, plus on song change); pop-outs and
other surfaces read through `useListeningCount`, which shares one store
and batches the ids it watches. The heartbeats and count reads go over the
playback devices socket (`presence` / `presence.read` frames, backend
docs/49 "Presence") whenever it is up, with `POST /presence/` only as the
fallback, so the main window keeps that socket open signed out too:
`devicesSocket.ts` signs it in as a device only when `wanted()`, and
`presenceSocketReady` holds beats back until it has (or won't), so nobody
counts twice. Deploy the backend before the app: a server without it
closes the signed-out socket after 10 s. The app shows no online-now count (taken
off Home on 2026-12-10, the user's call); only the terminal's `listening`
prints it. Never beat from a second
window or a component, or a person counts twice. **Also played** comes from
`SongRelated` rows that `manage.py build_song_extras` fills daily (started by
`run.sh` / `run-status.ps1`); **recorded the same day** reads
`Song.recorded_on`, which `Song.save` keeps in step with `record_dates`
(the first exact single day, `songDates`' label rules; ranges and `[?]`
days give none). **Missing facts** come from the song detail's `missing`
(or `songMissingFacts` on list rows) and open the editor on that field:
`openSongEditor(id, field)` hands the field to `lib/editorFocus.ts`, and the
editor takes it once the song loads and focuses the row tagged
`data-edit-field`. Give a new fact row that attribute. **Video links**
(`SongLink`, YouTube and SoundCloud only) are proposed by anyone who can
propose, reviewed in admin tab `song-links`, and their view counts are
refreshed daily from server-side API keys (`YOUTUBE_API_KEY`,
`SOUNDCLOUD_CLIENT_ID`), never from the client.

**Discovery.** People, Collaborations, Catalogue stats and the Song web
(backend `juicewrld/people.py`, `discovery_views.py`, `docs/36-discovery.md`;
client `lib/discoveryApi.ts`; pages `people` at `/people` and `/people/<slug>`,
`collabs` at `/collaborations`, `catalogue-stats` at `/stats/catalogue`,
`song-web` at `/web`, all in the side menu's Discography group with
`charts` (`statistics`, `/statistics`, moved to the Community group on
2026-12-12); admin tab `person-fixes`; terminal `people`, `person`, `collabs`, `catstats`,
`songweb`). `manage.py build_people` (hourly from `run.sh` /
`run-status.ps1`) rebuilds the people index from the songs' credit fields
(and gallery covers' artists, on a server with the cover gallery): names
split on `, & / ;` and newlines and fold by `person_key` (NFKC, invisible
characters dropped, casefold, every non-word character removed), so
spelling twins become one person. Fix a wrong fold with an alias or a merge
(trusted edit, or an approved suggestion), never a special case in the
splitter; an alias change reruns the build. The build also reads the
backend's `juicewrld/people_data/extra_credits.json`: credits the songs' text
lacks and lists of spellings that are one person, both read from
juicewrld.io's song pages on 2026-12-10 (its README says how). A list there
renames a person nobody edited (the slug stays, old spellings become
aliases); trusted edits still win. Credits a trusted account adds
(`source='editor'`) survive rebuilds, the rest are rebuilt, and leakers come
only from those (songs carry no "leaked by" text). The song page's credits
(`CreditSection` in `SongDetails.tsx`) link names through `CreditNames`,
which looks them up in `/people/names/` with `personKey` from
`discoveryApi.ts`; keep that in step with the backend's `person_key`, or
names quietly stop linking. Open a person with `openPerson`
(`lib/peopleNav.ts`): it sets `peopleSlug` before `setActiveView`, for the
same reason as Albums, and from a pop-out asks the main window
(`open-person`). On `file:` the slug lives only in the store. Collaborations,
stats and the graph are cached on the server (`DISCOVERY_CACHE_KEYS`, cleared
by the build). The song web is laid out only in
`lib/songWebLayout.worker.ts` and cached in IndexedDB by the graph's `hash`
(bump `LAYOUT_VERSION` when the layout changes); a worker failure shows
Retry, never a main-thread layout. Songs the BPM/key analysis hasn't reached
have no tempo or key, so those links and charts say "data coming".
Discography's own tabs are Songs, Overview and Files (web phones add
Lyrics). Statistics left them for its own page and the Producers tab was
dropped, since People and Collaborations cover it (the user's call,
2026-12-10); a stale stored tab falls back to Songs (`isTrackerTab`).

**Support bot** (`app` and `web`; admin tab `support-bot` "Support bot", administrators only;
`SupportBotAdminTab` plus `SupportBotRecords` / `SupportBotKnowledge`; client
`lib/supportBotApi.ts`; terminal `supportbot`). Runs the Discord bot in `support-bot/`
from the app: on/off, settings and tuning, prompts, help articles and drafts, tickets,
every conversation and message, the notes it keeps about people, gaps, indexed files
and the threads it follows. The service is not the backend: it runs on the same
server and nginx forwards `/juicewrld/support/` to it (block in `support-bot/docs/API.md`),
so its base is `routeUrl('/support')` and it can be pointed elsewhere like any prefix.
The service checks the JWA token against `/accounts/me/`: trusted accounts reach
tickets, articles, gaps and status, administrators the rest. Thread state and
settings live in the service's database, and the bot picks changes up within 30 s
(`POST /bot/sync/`), so nothing in the app talks to Discord. Bot state and
conversations are only ever changed through the service, never by the bot's memory.

**Snippets and footage.** `SongSnippet` rows (backend
`juicewrld/snippet_index.py`, `snippet_views.py`, `docs/47-snippets.md`;
client `lib/snippetsApi.ts`, pages `snippets` and `footage`, song section
`SongSnippets`, terminal `snippets` / `snippet`) index every video under
`Snippets/` and `Footage/` in the primary channel; `Song.snippets` is unused,
don't build on it. `manage.py index_snippets` (hourly from `run.sh` and
`run-status.ps1`) matches a snippet's song folder to a song by title and
leaves a folder it can't match unlinked. Trusted accounts (primary-channel
managers, administrators) fix the song or kind with PATCH; anyone else signed
in sends a suggestion (`/snippets/{id}/suggest/`, admin tab `snippet-fixes`,
`snippet suggestions` / `snippet review` in the terminal). The index never
undoes an edited row. `snippet_count` is on
`/songs/` rows and the song detail only. Every surface opens videos through
`openSnippet` (`lib/snippetViewer.ts`), shown by the one `SnippetViewerHost`
(main window and the Song info pop-out), which also counts the view; cards
never create a `<video>`, they show `/files/thumbnail/` frames (not
`/files/image-thumbnail/`, which doesn't take videos). The viewer sits at
`z-[175]`, over Song info. Every fix goes through `editSnippet`: optimistic
plus `publishSnippetChange` (which every list follows) for trusted accounts,
a suggestion with a "sent for review" note for everyone else. The page sits in
the side menu's Discography group (moved from Archive on 2026-12-12, the
user's call); Footage is its second tab, not a menu row.

**Cover gallery.** `CoverImage` rows (backend `juicewrld/cover_index.py`,
`cover_views.py`, `docs/38-cover-gallery.md`; client `lib/coverGalleryApi.ts`,
page `covers` at `/covers` in the Discography group, song section
`SongCovers`, admin tab `cover-fixes`, terminal `cover` / alias `gallery`)
index every image under `Cover Arts/` in every channel, keyed by
`(channel, path)`; `channel` is `''` for the primary one.
`manage.py index_covers` (hourly) cuts variant words (`No Text`, `Alt 2`,
`v2`, `[Parental Advisory]`) off the file name and matches the rest with the
snippet index's `SongMatcher`. Approved community covers take their song and
artist from the submission, found by `filed_path(submission)`: never work the
path out again with `community_path`, which returns the next *free* path.
Anything new that adds, moves or removes covers calls `reindex_soon`.
`covers <song>` is the older Files search behind the Personalize panel, and
`coverart` is submissions; neither is the gallery. Cards load `thumb_url` (a
WebP the indexer builds) then `small=1` through `coverThumbSources`, never
the full file (some are 40 MB). "Use as my cover" writes
`songPrefs.cover_url` with `coverPrefValue`: a bare path for the primary
channel, the full stream URL for any other (a bare path carries no channel).
Viewer and song fixes mirror snippets (`openCover`, `CoverViewerHost`,
`publishCoverChange`, `linkCover`).

---

## 5. The in-app terminal must keep up with the UI

Goal: every API request the UI can make can also be made from the terminal.

- Commands live in `lib/terminal/*.ts` and declare `covers: ['module.fn']` for
  the `lib/` functions they reach. Older ones are listed in
  `lib/terminal/coversExisting.ts`.
- `npm run terminal:check-coverage` lists any request function no command
  reaches. When you add an API function to `lib/`, add a command, or add an
  explicit not-applicable entry with a reason in
  `scripts/check-terminal-coverage.mjs`.
- New commands must not reuse a chat slash command name (`role`, `feedback`, `broadcast`, `np`…).
- `unreleased-cli/` compiles in some app modules through `npm run sync` (copied
  from `../unreleased-app`, recorded in `site/SYNCED_FROM.json`; pass another
  checkout explicitly to sync from it). New app
  terminal commands are separate ports into the CLI's `src/`.

---

## 6. Platform notes

**Desktop (`app`)**: Electron. Renderer talks to main only through
`window.electron` (`electron/preload.js`). The **Desktop** feature (the former
iJWA) is on `app` only and off by default, with settings in Settings → Desktop.
Edge light, widgets, clear desk and the display picker are Windows-only; lyric
styles and Edge-light visualizers run on every desktop OS. Desktop pages run
under the app CSP: no inline `style` attributes or `<style>` tags. Don't bring
back WRLD's Cover Flow layout or iJWA's live wallpaper, artwork tray icon or
energy rules.

**Mini player** (`app`, `MiniPlayer.tsx`, the `mini-player` float window): the lyrics (or the queue, or nothing) over a
bar with the controls, which stays where it is on the screen as they open and close, so the window grows upward.
- Its window is kept: closing it only hides it, and one is made ahead of time 12 s after launch for anyone who has used
  it (`prepareMiniPlayer`; not under 7.5 GB of memory, as it takes 130 to 180 MB). So "there is a window" doesn't mean it's open:
  ask `openFloatViews()` in main, and `shown` on the page, and do nothing that moves, polls or listens while it isn't.
- It has no audio. `watchPlayClock`, `playingSeconds`, `listenToMeter` and `latestMeter` work in any pop-out all the same: there they
  ask the main window (`lib/mainFeed.ts`, answered by `lib/popoutFeed.ts` for as long as it's asked again every 4 s). Main passes
  those messages to the mini player's window alone, so another pop-out that wants them needs adding in the `window-sync` relay.
- The lyrics are WRLD's `LyricStageView` in the style picked there, with `WrldBackdrop` over the whole window; Classic and plain
  lyrics go to `LyricsDisplay`. The styles are written in light, so a light skin gets a dark page behind them (`.mini-scene`).
- Sizes and placing are in `electron/miniPlayer.js`; the bar's height is there and in `.mini-dock` (a test compares them).
- On Windows a `-webkit-app-region: drag` area gets no mouse events, so `:hover` on the whole window drops while the
  pointer is over the cover or title; anything that reveals on hover must be no-drag itself (`.mini-winbar`).
- Seek bar: `WaveformSeek` with `comments={false}` (markers and pop-ups open the main window's comments panel). The sung line
  under the title (`miniLyricLine`, `set mini-lyrics`) shows only while the lyrics are closed.

**Unreleased Lite** (`app`, Windows, beta; `r-released/`, a native Rust player by juiceweird; `electron/liteVersion.js`, `lib/liteVersion.ts`,
Settings → App → Use the Lite version, terminal `lite`). Ships as `resources/r-released.exe`, built by `npm run build:lite`.
- With `appSettings.liteVersion` on, every launch of Unreleased starts Lite instead of its own window and quits. So the shortcuts and the
  update check at launch stay Unreleased's: don't give Lite an updater. With auto-download off, nothing looks for updates in Lite mode.
- A running Lite is brought forward (`--activate`) *before* the update check: the installer closes everything that runs from the install folder.
  `quitForLite` keeps a downloaded update from installing on the way out for the same reason.
- Lite goes back with `Unreleased.exe --full-version`, which turns the setting off. If it can't start, or didn't close properly last time, it
  offers that by itself. Keep a way back like that, as the setting can't be reached from a Lite that doesn't open.
- Signing in goes by one-time code (backend `accounts/app_login.py`): Lite gets a session of its own, and the code goes over stdin, never
  as an argument. Lite keeps its session, playlists and downloads in `%LOCALAPPDATA%\r-released`; nothing else is shared yet.
- People see "Unreleased Lite" (`NAME` in `main.rs`); the exe, the crate and the data folder stay `r-released`, or saved data is lost.
- A dev run finds it in `build/lite/` and switches, but never turns the setting on: it shares its settings with the installed app.

**Black flashing** (`app`, Windows; Settings → App → Fix black flashing, terminal `flashfix`, `steadyFullscreen` in
`electron/platform.js`): turns DirectComposition off at launch, for screens that flash black in full screen. One person reported
it and it's not confirmed that this stops it, so it stays off by default. A dying graphics process goes in the run log (`child`).

**Updates at launch** (`app`): a packaged launch shows the updating window
(`electron/updating/`) first and only creates the main window once there is
nothing to install. A newer build is downloaded and installed right there,
with no prompt, and the installer reopens the app. Timeouts that open the app
anyway live in `electron/launchUpdate.js`. Once the app is open, a background
download still asks with "Restart now / Later". Auto-download off skips the
launch check. On Windows every install from the app runs the NSIS installer
silently behind a stand-in (`electron/updating/standin.ps1`, PowerShell + WPF):
a capture of the updating window with a live sweep, kept up until the new
version deletes `update-standin` in userData. If the stand-in can't start, or
the last install didn't take, the installer shows its own progress window.
On macOS electron-updater is not used: it only installs from a `.zip` and
Squirrel.Mac rejects updates for an unsigned app. `checkMacUpdate` in
`main.js` compares the latest GitHub release, downloads the DMG for the
Mac's chip (`-arm64.dmg` or the plain x64 one), and opens it for the user to
drag over the old copy; the launch doesn't wait for it. Linux uses
electron-updater's AppImage updater. Once the app is signed, a `zip` mac
target plus uploading it in `build-mac.yml` would bring Mac back to
electron-updater.

**Discord sign-in** (`app`) opens in the default browser, where Discord is
usually signed in already. `electron/discordLogin.js` listens on
`http://127.0.0.1:47613/auth/discord/callback` for the redirect, and that exact
URI must be listed under Redirects in the Discord developer portal (the
backend already allows any loopback port). A busy port falls back to the
in-app window, and so does "Use a window in the app" in the dialog or
`login discord --window`.

**Sync** (Home → Tools, `app` only, off by default) keeps every released and
unreleased song with audio offline. It is one more entry in the offline
library (`catalog-sync`), registered with the whole chosen catalogue before
anything downloads, so playlist syncs' prune can't delete synced songs and
re-registering drops what left the catalogue. Engine: `lib/catalogSync.ts`;
state: `store/catalogSyncStore.ts`; terminal: `offline`. Main dedupes
concurrent downloads of one track and aborts them on pause
(`offline-cancel-downloads`).

**Synced lyrics** (Tools menu, Home → Tools, a song's or comp file's menu) is
one tool for timing lyrics by the line or the word. Model:
`lib/syncedLyrics.ts` (untouched lines are written back byte for byte); UI:
`components/SyncedLyricsTool.tsx`, edited in one place only: the dialog's
Sync tab (`LyricsGenModal`, on its own `<audio>`, for anyone; it opens big).
The song editor's Sync opens that dialog on the song and the editor's lyrics
(`LyricsGenTarget.sync`), and "Use in the song editor" hands the result back;
don't embed the tool in the editor again. A Whisper job's result shows it
`readOnly` as a play-along preview, and Edit in Sync opens the result in the
Sync tab; don't add timing controls back to the preview. Whisper stays
donor-only, under Generate. Word timing
is written as enhanced LRC (`[0:06.88] <0:06.88>No, <0:07.20>no<0:08.10>`)
into the song's `synced_lyrics`. `parseLrc` (`lib/lyrics.ts`) reads the word
tags into the line's `words` and leaves them out of `text`, so every view
built on it is clean; Now Playing and WRLD's list light words up through
`WordLyricLine`, and the Desktop lyric styles use the real times instead of
the syllable spread. Karaoke lights a line whole unless it is `wordTimed`;
then its `sing` lights each word, so a style that ignores `sing` (Karaoke
did) never shows word timing. Outside players that don't read word tags show them as
text.

Repeats in the sync tool (Fill repeats, on by default; Ctrl+C / Ctrl+V):
stamping the first word (or line) of a section that repeats an earlier,
fully timed one fills in the rest with the same
spacing (`stampAndFill`), and a line's spacing pastes onto another
(`pasteTiming`). One matching line is enough to fill its words (it took two
until 2026-12-24), but over old times two or more are tried first, and one line
alone only counts when it was timed in the dialog. Filling happens on the
repeat's own stamp, never when the first copy is finished. Filled times are marked `copied`, and stamping the start of
a copied line moves the copies after it. Existing times are kept, except when
the stamp moves the section's start over 2 s (`STRAY`): then lines as far from
where the repeat puts them are timed over (Whisper can put a chorus minutes
away). Times stamped or nudged in the dialog, and a pasted line's start, are marked `hand`; once the
earlier section is timed that way (or filled), stamping the start of its
repeat replaces every time that was only read in (Whisper's guesses) up to
the first `hand` or `copied` one, so a chorus is tapped once even when the
whole song already has rough times. A line counts as timed that way once any word past its first is `hand` or
`copied` (until 2026-12-28 every word had to be): people stamp only the words that are off, so the rest were right
as read in. A repeat whose start alone was stamped earlier still fills in when it's stamped again.
A later repeat that has rough times needs no stamp at all (`followRepeats`, run by the tool after every stamp and nudge, also under Fill repeats): it takes the
spacing of the line just changed, placed by the median distance between its rough times and the first part's from *before* the change. What it gets is marked `auto`,
which counts as read in, so a stamp on its start still fills it in the old way; never treat `auto` like `copied`. Lines with no times at all have no place to go and wait for
a stamp. A line that repeats on its own (no neighbors that match) only follows when its old times are close. Check a change there against the catalogue's word-timed songs
(34 on 2026-12-28): typical error of the followed words was 0.05 s against 0.12 s for the rough ones. A late first stamp puts a whole fill off, and
people then put right only the words they notice. So the tool nudges through `nudgeAndFill` (a nudged line start takes what was filled in after it along, as a new stamp does), and
`settleRepeat` moves filled words that disagree with the hand-timed ones on both sides of them. Repeats are measured against an original, never a filled in copy while an original
exists (`repeatsOf`): copies of copies add up what's off in each. Adlibs are
tapped in a pass of their own after the lyrics, when a repeat's start has already been stamped, so `followAdlibs` times the same adlibs
in the later repeats as they're tapped, each as long after its lyric's *start* as in the first part (checked on the 35 word-timed songs:
they land about 0.14 s from the real times, 0.3 s at worst for nine in ten). Adlibs match one by one, by their words and their spot in the
lyrics (`adlibsIn`, `sameUnder`), so one that differs doesn't stop the others. What it fills is marked the way its lyric's start is
(`copied` or `auto`), or it would be left behind when that start is stamped again. The dialog keeps the lines as LRC,
which drops those marks, so the tool keeps them itself (`kept`, `copiedKeys` /
`withCopied`); a new flag on `SyncLine` that must outlive a change needs the
same.

The dialog's draft (`syncedLyrics:draft`) keeps its song beside it
(`syncedLyrics:draftSong`), so opening the dialog on no song loads both again.
Change the lyrics there through `changeSync(lrc, song)`, not the setter: the
song is the audio they were last *changed* on, so audio only opened beside them
doesn't take them over. The `hand` / `copied` marks are saved with the LRC
they belong to (`syncedLyrics:marks`), or a chorus timed before the dialog was closed stops filling in its repeats.
Lyrics without saved marks get them from how each line is written (`handTimed`): the tool writes a line it changed as
`[0:21.49] <0:21.49>It's`, Whisper as `[00:21.49]<00:21.49>It's`. So don't normalize the stamps of lines nobody touched. `scripts/lyrics-draft-song.test.cjs`
runs the real dialog.

Background lines (adlibs sung over a line, `lib/lyricBackground.ts`): a
line wholly in brackets that starts while the word-timed line above is
still sung (closing stamp, else last word plus pace and a held-note grace)
belongs to that line. `parseLrc` marks it `background` and lists it in the
lead's `backing`; `getCurrentLineIndex` never returns it, and Now Playing
and WRLD draw it under its lead (`BackingLyricLines`). The Desktop styles
fold it into the lead's `adlibs` (only wordblock shows them). From word-timed lyrics an adlib keeps
its words' times (`parts`): wordblock fills a phrase in word by word and splits a
list of short ones ("yeah, yeah, uh huh") into pieces that drift up apart
(`adlibPieces` in `desktop/lyrics/timing.ts`). Never attach
bracketed lines after a line-timed line: about 1,000 such lines in the
catalogue (2026-12-08) are sung on their own. The sync tool shares the rule
(`backgroundLines`), keeps their order and nudges on a chain of their own,
and in word mode taps them in an Adlibs pass (`SyncPass`); `A` or the Adlib
button puts a line in brackets. An adlib written *above* the lyric it's
sung over is read as a lyric and flags that lyric out of order, so stamping
it (or typing its time) inside the lyric below moves it under that lyric
(`placeAdlib`; the tool remaps the pick and the next target through its
`move`). `syncedLyrics.ts` now imports
`lyricBackground.ts`, so a vm test that loads it must supply that module
(`scripts/lyric-background.test.cjs` shows how).

Overlapping lines (`app` and `web`): a lyric that starts before the one above has
finished becomes the current line at once, but `parseLrc` gives the line above
`heldUntil` (`sungPastNext`: its closing stamp, or without one a word of its
own starting after the next line; or its background line's closing stamp) and the list views
keep it lit until then (`getHeldLines`; Karaoke does it in `present`). A
closing stamp over 12 s past its last word is a
mistake and ignored. When only an adlib holds the line, its lyrics
go dark once the next line is in (`lyricsEnd`, the line's `lyricsUntil`) and the
adlib alone stays lit. The sync tool can't set a closing stamp. The sync tool has the same rule for its
own lines (`heldAt`). A line's last word is the last one *sung*, not written (`lastSung`,
`wordAt`): an adlib ending a line can be stamped before the words ahead of it, so
never read a line's end or lit word from its last index. The sync tool
boxes the lyric word and an adlib in brackets inside the line separately
(`wordAt(l, t, 'lead' | 'adlibs')`), or the one box jumps to the adlib and back. A new list view must light held lines too. Views with
room for one line (mini player, ticker, the other Desktop styles) don't.

Colored words come from lyric notes (see Lyric annotations), never from
the lyrics text: the `<yellow>…</yellow>` tags of 2026-12-17 were replaced
the same day (the user's call), so `parseLrc` reads no tags and nothing
strips them. `noteColorSpans` (`lib/annotationAnchors.ts`) turns a song's
note colors into color spans per shown line; `paintLine`
(`lib/lyricColors.ts`) puts them on a parsed line and its words, and
`desktop/lyrics/timing.ts` carries word colors to every style. Synced views
take painted lines from `usePaintedLines` (WRLD paints once, in
`useWrldLyricsSource`); plain lyrics pass `useNoteColors`' map to
`plainLineRuns` / `pacedFromText`; the desktop bridge reads notes through
`peekSongAnnotations` and re-sends on `subscribeSongAnnotations`. A new
lyrics view draws through `lyricRuns` / `LyricRunsText` with those colors.
Never over 999 FM (another song's lyrics). One exception, JWA Lyrics only (called Fisheye until 2026-12-27, the user's
call, as the lens isn't always the best look; its id stays `fisheye`, which saved settings and fonts go by, and the code and tests still say fisheye): a word that
names a color is written in that color (`colorNamedBy`), unless a note colors it; "purple" alone pours in as liquid, since it means lean (`liquidColorOf`).
`desktop/lyrics/wordActs.ts` lists the other words that act out what they say there ("purple", lean and potions are purple
liquid, wet words and sweat blue, blood dark red; tears well up on their letters and run down them (`weep`; not poured, the user's call); drugs are two-tone capsules, `pillColorOf`; fire, devils and hell burn; "gone" goes to dust, "broken" cracks,
round "alone" the other words back away, chains hang gold and iced out, diamonds and jewelry are cut in facets that twinkle and flare (`jewel`, a watch is gold set with stones), a brand's name is cut from its cloth (`brands.ts`),
drinks pour in their own color and soda fizzes, money drops bills, cake is frosted and cookies have chips (never money, the
user's call), cars are painted and drive in behind headlights, "lights" flickers on as neon, "dark" and "night" take all of WRLD's background down
with them, "night" under a starry sky; fire, rain, storms and the sea fill it too, and "skrrt" skids in (`skid`; mostly an adlib, `skidOut`); ice, rain, "high", "fall", "spin"…; 999 turns
over from 666, `actsTogether`); guns are steel and go off (`shoot`; their sounds, "grrah", "pew", mostly as adlibs, `shootOut`), voices whisper round "crazy",
"slow" drags whatever is going and WRLD's scene with it, then hurries to catch up (`drag`; the `pace` cue, which slows the visualizer's `time` but never what it hears),
"fast" streaks by, a phone lights up and buzzes, the two o's of "boobs" (the t's of "titty", `bouncersOf`) bounce one after the other, a nipple pinned in each (`jiggle`, through `bent` so the strips stay joined; not a "booby trap" or "tit for tat"), the i of "dick" and "penis" (the k's upright in "cock") is drawn as one in the word's ink (`member`; `stiff` words don't weigh or outline, so the letter stays hidden under it), pain flinches and bruises (never in a line about hurting oneself, `HARM`),
"scream" shakes the lens and "quiet" dims the other words; the moves are `perform` in `wordblock.ts` (adlibs: `actOut`), and none run
under reduced motion or Reduce effects. Left out on purpose: "overdose", "addict" and "addiction" (they are no toy), "numbing" (the user's call), "left" (often a side)
and "broke" (mostly no money); "band", "check", "paper" and "stack" aren't money for the same reason, and "coke" (hardly ever the soda). "Hell" burns even in "what the hell", also the user's call.
No gun goes off in a line where someone turns one on himself, nor beside one about suicide (`quietLines`, adlibs too): keep that when adding gun words. A muzzle
flashes at most once in `FLASHES` (350 ms), under the three a second that can set off a seizure. "Stick", "pole", "heat", "tool", "pop" and "loud" are left out, each mostly something else. The lens leans toward the pointer with the block's CSS `rotate`; its `transform`, `scale` and
`translate` are taken by the camera, the kick and the slam, so a new move of the whole lens needs an element of its own.
Its lens goes by the song (`SHAPES`, setting `desktop.lyrics.lens`: auto, off, full): flat where it's quiet, round where it's loud, and `drop` swells a flat block out (`swellOut`). Take a block's size and
roundness from `shape` / `radius`, never a number of your own, and look at a new move on a flat block too. Once the words are set, `lyrics/compose.ts` thins out what's acted (`subdue`, for `effects: 'subtle'`, the
default) and lays the blocks out (`compose`): a word may then be up to twice the usual size (`shrink` over 1) and stand at `foot`, so ask `footOf(cue)`, not `baseline(row, rows)`. A block with a word that acts, a list, or a
repeat keeps its even rows; one with a muted word (its `act` gone, its `look` kept) doesn't. A new act that changes more than its own moment (as sleep does) goes in `ALWAYS` there. The tests run with `full` and `all`.
JWA Lyrics also talks with WRLD's visualizer both ways through `lib/wrldCues.ts`: slams, color words and drops go out (`StageCue`), its palette comes back
for words to glow in (`sceneGlow`; the widget player gets it as the `sceneGlow` state). A drop is heard, not timed (`hearsDrop`): 4 dB over the loudest moment of the
last 2.3 s, because masters are so compressed that a real song's drops are only 5-7 dB. A word is cut into upright strips on a sphere; `bulge` narrows
each toward the top and bottom so neighbors meet, or a letter ends in a straight cut.
Every plain word there stands as heavy as he sings it: the meter's `voice` (the middle of the mix, 900 Hz to 4 kHz, worked out in both
`public/desktop/meter-worklet.js` and `MeterMath`; change the two together) beside his usual level (`VoiceFollower`, `lyrics/voice.ts`).
A word is drawn at its thinnest with three heavier pictures laid over it, shown whole or not at all: a half-seen one looks like an outline.
What a word puts behind the lyrics (`backdrops.ts`) goes out as a `backdrop` cue and is shown by `WrldBackdrop` over all of WRLD's background, or
by the block itself where there's no scene. `backdropsIn` picks the words (hell only as a place: "to hell", not "what the hell"), and `typeset` shows
fire, rain, space and the sea once in 20 s, or a hook would wear them out. Its moving pictures are tiles made with `toBlob` and kept: with `toDataURL` and a blur per
flame the first fire held the page up 220 ms. A canvas dithers its gradients, which shows as a grid once a coarse sheet is drawn up to size: `soften` it. The fisheye reaches out of the lyrics' box (`StageLook.room`): in WRLD to the page's edges (`open`; its panel and layout don't clip while it's up), in the player widget as far as its frame's clear room goes (`frame`; `PLAYER_ROOM` in the tab, `Widget.roomy` on the desktop, with `#player` in the middle of it), where what comes in from outside (headlights, a skid) calls `soften`, since the frame cuts it off hard. The player's own size and place don't include that room, so measure its menus from `#player`, not the window.
Two strips lie over each other by one screen pixel, where anything see-through (a glow, a shadow) would show twice as a bright line: `lap` thins it there. `cutsIn` keeps strips to whole pixels for it, as the browser rounds their boxes. Moving strips out along the sphere (`swell`) must widen them by as much, or gaps open.
Sleep and dreams are the one act that outlasts its word: `sleepsIn` works out from the cues when he's asleep (until "wake up" or "awake" if that comes within
18 s of the last such word, else 6 s after it), so a seek lands in the right state, and `doze` / `rouse` soften the lens for it. What's on the lens' `filter` must be added (`composite: 'add'`), as the
dimming and the dream share it. The dream's haze has a place of its own under the other backdrops (`Backdrops.haze`). Words that hang on those beside them ("can't
sleep", "slept on me", "wake and bake", a wedding "ring", a prison "cell") are told apart in `actBeside`.
A joined-up word acts as the part that says what it is ("diamond-watchin'", "million-dollar", "l-l-lean", "cash-cash"): `bare` picks it by `LED`, `ENDED` and `APART`.
Put a new one there, not in the word lists. "G-Money" is a person, "hi-tec" a cough syrup, and words for being hooked stay out.
A returning chorus shows like any other line, only with the same entrances each time; growing it and hanging outlined copies behind it was tried and taken out (the user's call).
What marks a repeat is saying a word or a line again *at once*: each knocks the one before it back, smaller and fainter. A word (`oversIn` in `lists.ts`: three times
or more, or twice with a comma between; `cue.over`, `pile`) stays in its block; a line (`cue.knocks`, exit `knock`) hangs behind the next in `trail`. A line that ends in a dash is
knocked back the same way by whatever follows within `SOON`, the same words or not. Moves of a word that add up go through `push`, which calls `persist()`: Chromium drops
an additive animation once a later one on the same property has finished too, so without it the words (and a list's rows) slide back together. It shows only in a picture taken well after they settle.
"Love" flushes rose; at its fullest (`cue.full`, once in 20 s, as he says it in half his songs) a heart beats behind it and the words round it lean in. Not after a "don't" or "fake", nor for a drug.
"Stop" (`halt`: also "wait" and "hold up" said to someone) is `drag` at a rate of 0, once in 6 s: everything that runs, WRLD's scene (`viz.pace(0)`, which leaves the last frame up)
and the backdrops stand still and go grey until the next word lands. `isHalt` keeps out "can't stop", "make me wait" and a heart that stops, which with him is an overdose.
Bass and singing move live, from what the meter hears (`sound`), not by an animation. A word that bends (singing, a plucked guitar) goes through `bent`, which slants each strip along the
curve: moved alone the strips cut its letters, and turned they leave gaps. What's only so now and then is at its fullest (`cue.full`) as often as `FULL` says; `gather` is for love alone.
"Time" at its fullest has a strip per letter, as a 999 has (`turns`). "Every time", "last time" and "times" don't tick (`ONCE`), and "on God", "oh my God" and "swear to God" aren't heaven (`isHoly`).
A mirror's reflection is `-webkit-box-reflect` on the lens, faded by the registered property `--wb-glass`, so words still to come are in it too; `release` takes it off.
Blades, knives and "sharp" are steel (`blade` in `brands.ts`) and cut in two (`slice`); not in or beside a line about a cut wrist or hurting oneself (`SLIT` and `HARM` in `quietLines`): keep that when adding any. "Stab", "cut" and "slit" are left out for the same reason. A "spell" is told from spelling by `isMagic`, a bite from "a bit" and "bite the dust" by `isBite`. What sits on a word's letters goes in through `pin`, as part of their strip: laid on its own, a held word grows over it.
Phrases built the same way three times or more ("money, I'ma make, hearts, I'ma break, and attention, I'ma take"), over lines or commas, share a block, a row each (`patternsIn` in `lists.ts`, `alike` in
`wordblock.ts`): what stays the same stands in one column and drops from row to row (`carry`), what changes is colored. Two alike are mostly an ordinary sentence, so it takes three; check a change there against every song's lyrics too.
The night and the sea are painted from noise (`noise.ts`): drawn from plain shapes they looked like a cartoon (the user's call). Each picture is painted once, in a turn of its own (`pictureOf`), which a vm test needs a `setTimeout` for; and each
tilted sheet of water is tilted by itself, or a line shows across it. "Purp" pours like lean, but smokes where he smokes it. "Double R" is the Rolls. A till ("cha-ching") rings and throws coins, mostly as an adlib (`ringOut`); "rockstar", also in two
words, has a guitar and stage lights behind at its fullest (not "Rockstar denim"); "phony" lands as gold that flakes off cheap plastic (`gild`).
Lyrics pasted from some lyrics sites carry Cyrillic letters that look like ours ("Pеrcs", in about 95 songs), so a word looked right and matched nothing: `mended` in `timing.ts` puts them right for every word on its
way to the styles. Match on words that went through it, never on the raw lyrics. "Can't help but" is no "no" (`isNot`), and "stare" has eyes of its own (`isStare`). "Snort" stays plain where he says he doesn't, and in a line with an overdose (`OVERDOSE`).
Countries and languages (`nations.ts`: flag, place, money, own name) wear their flag and turn a globe behind the block (`globe.ts`), one for as long as they're listed (`cue.full`, else once in 20 s), and flip over from what they're called there.
`isElsewhere` keeps out "French kiss", "fine china", how someone looks, and any line with a roulette (suicide): keep that when adding names. The earth is painted in turns (`readyEarth`) and stands behind the block's deepest corner, or it cuts the end off a row.
"Cig" burns down to ash (`roll`, `burn`). "Cupid" is an arrow (`strike`): on "shot" or "shoot" up to three words after his name, else on the name; a gun he's given still goes off, and neither in a quiet line.
The two e's of "eyes" are eyes (so it's written small): they blink, look at the pointer (`gaze`) and are shut, half shut or bloodshot where `eyesOf` finds he says so.
"Chrome" is a cloth like a brand's (`brands.ts`) whose `Flow` is a `mirror`: a reflected horizon that goes by in the letters. Not every effect has to follow the lens (the user's
call): tears run down the letters and then fall straight past the rows below.
Jewelry is drawn by `jewels.ts`: the facets, and `SHEETS` of only those with the light, which must stand in exactly the same places (`roundOf` is where they repeat), or a lit one shows beside its facet. The sheets fade
slowly (over a second each) so nothing flickers, and keep time across a word's strips, or a facet cut in two lights in halves. Which ice, rings, stones, shine and watches are jewelry is told by `isJewelry` and `isWatch`
("my ice", not "over ice"; "wedding ring", not a phone's); check a change there against every song's lyrics.
Things he lists ("Percs, Xans, lean") come a row each and build up; `lyrics/lists.ts` finds them by commas, so its `LOOSE` words
keep sentences out. Check a change there against every song's lyrics, not a few lines.

JWA Lyrics is the default style since 2026-12-27 (the user's call). `loadDesktop` moves a saved `karaoke` over once (`desktopJwaDefault`); don't move
anyone again. Words that are drawings of what they say (`stiff`, `jiggle`, `eyes`) are in `ALWAYS` too: `subtle` kept only half of them, and the user missed them. Put a new one there as well. `subtle` keeps one act to a block and the same act once in 18 s; a gap of 5 s between any two was taken out (the user's call), as it left a word plain because of another one a line before.

**Lyric clips** (`app` only; Share lyrics → Video, quick open, terminal `lyricclip`): a few lines as a 1080 by 1920 video in JWA Lyrics with the song.
`lib/lyricClip.ts` gathers the sound, words and look (state is kept there, so it goes on with the dialog closed), `electron/lyricClip.js` opens a hidden
offscreen window on `desktop/pages/clip.ts`, steps it a frame at a time, pictures each frame and pipes it to ffmpeg.
- The page's time is its own (`desktop/clip/clock.ts`): `performance.now`, `Date.now`, timers, frames and every animation (`animate`, and CSS
  transitions and `@keyframes` a frame late) move only by `step`, and the main process stops the document's timeline over CDP. Lyric code that keeps
  time by anything else (a video, a worker) runs at its own speed in a clip.
- `capturePage` can hand back the frame before (one in 20 did). The page colors two rows under the picture for each frame and main takes it again
  until the color fits; those rows are cut off before ffmpeg.
- A window is made no bigger than the screen: `setContentSize` again after making it gives the full 1920 rows.
- It hears the 20 s before the clip first (`RUN_UP`), for the lens and the voice to know how loud the song usually is, and goes through the clip once
  before it's recorded, for every big picture to be painted.
- The lines round a clip aren't in it, so what they'd say about a gun is put on the clip's own (`TimedLine.quiet`): keep that when cutting lyrics up.
- To test one without the app: a script that requires `electron/lyricClip.js`, with a `userData` of its own, and calls `lyric-clip-make`.

**Web (`web`)**: same renderer plus mobile layouts (`IS_MOBILE`), PWA install,
and `server/social-preview.mjs` for link previews (nginx setup in
`docs/17-nginx-social-preview.md`). Dev server on port 5173.

**Android / iOS**: Capacitor wrappers around the web build, sideloaded.
Android: `npm run android:sync`, `npm run android:apk`, `npm run android:deploy`;
native plugins in `android/app/src/main/java/com/juicewrldapi/player` (SAF
library, offline storage, Downloads, APK self-update). iOS: build in Xcode
(`ios/App/App.xcodeproj`). Releases use `android-v*` / `ios-v*` tags, always
marked pre-release.

Android Auto (`android` only; CarPlay is not built: its browse UI needs Apple's
`carplay-audio` entitlement, which the free-Apple-ID sideloads can't carry).
`PlaybackService` is a `MediaBrowserServiceCompat`; the car browses a snapshot
JS saves to `files/car-library.json` (`lib/carLibrary.ts` →
`MediaSessionPlugin.setCarLibrary` → `CarLibrary.java`, tree in
`CarBrowseTree.java`). A pick goes to the WebView (`carPlay` event, whole
Track objects) whenever the plugin's Listener is set; with no WebView (cold
start from the car, window closed) `NativePlayer` plays it with
`MediaPlayer`, and `takeNativePlayback` hands the queue and position to the
WebView when the app opens. Covers reach the car only as content:// URIs
(`CarArtProvider`, which serves only URLs the tree registered). Sideloaded
builds show in the car only after Android Auto's developer settings →
Unknown sources. Terminal: `androidauto`.

Bluetooth on Android: `PlaybackService` pauses on `AUDIO_BECOMING_NOISY` and,
when that pause cut off a playing song, plays again once a Bluetooth output
connects (Settings → Playback → Resume when Bluetooth connects, terminal
`set bluetooth-resume`; stored in native SharedPreferences too). It
works only because the foreground service keeps the process alive while
paused. iOS suspends a paused app and browsers can't see Bluetooth, so
neither can do this; there, resuming relies on the car sending Play to the
lock-screen controls (the Web MediaSession `play` handler). Desktop (`app`)
does its own version from `devicechange`: Settings → Playback → Pause when
headphones disconnect (`set pause-on-disconnect`), logic in
`lib/outputDisconnect.ts`. It needs real device ids, which Chromium only
gives a page with microphone permission (Electron's check handler allows the
main window), so it is a no-op on the website.

**CDN node**: read `jwa-cdn-node/AGENTS.md`. Server side is
`backend/cdn/` and `docs/16-distributed-cdn-api.md`.

**MCP server**: write and admin tools are off by default (`JWA_ENABLE_WRITES`,
`JWA_ENABLE_ADMIN`). Keep that default and suggest a low-privilege token.

**Backend**: `./run.sh` starts Redis, Daphne (websockets, 8001), Waitress media
(8002) and Waitress API (8000). See `docs/01-overview.md`.

---

## 7. Commands and checks

| Task | Command (in `unreleased-app/`) |
|---|---|
| Dev (Vite 3018 + Electron) | `npm run electron:dev` (Linux: `electron:dev:wayland` / `:x11`) |
| Dev app on a one-time build that edits do not change (stop `electron:dev` first, same port) | `npm run electron:frozen` |
| Renderer only | `npm run dev` |
| Typecheck + build renderer | `npm run build` |
| Typecheck main process | `npm run typecheck:electron` |
| Main-process tests | `npm run test:electron` |
| Smoke test | `npm run electron:smoke` |
| Terminal coverage | `npm run terminal:check-coverage` |
| Virtual list regression tests | `node --test scripts/renderer-virtual-window.test.cjs` |
| Unreleased Lite: build, tests | `npm run build:lite`, `cargo test --locked` in `r-released/` |
| Package installer | `npm run electron:build` (long, use a visible window) |
| Release | `scripts\release.bat` (stable: bump, push, GitHub release, CI builds; beta: local build to the gated beta channel) |

Before saying a change is done: `npm run build`, plus `typecheck:electron` and
`test:electron` if you touched `electron/`, plus `terminal:check-coverage` if you
touched `lib/`. Report failures with their output.

Node 22.

---

## 8. UX conventions

- **Optimistic updates** for quick, low-risk actions (like, follow, toggles, add
  to playlist, reorder): update the UI at once, send the request in the
  background, roll back with a short error if it fails. See
  `lib/optimisticPlaylist.ts`. Not for destructive actions.
- **Submenus need a safe triangle**: moving diagonally toward an open submenu
  must not close it or switch to a sibling's. Every menu gets this from `ContextMenu`, which nests to any depth.
- **Animation**: gentle-start curves (e.g. `cubic-bezier(0.4,0,0.2,1)`, about
  0.45–0.65 s), transform and opacity only, no animating width/height/left on
  heavy elements, no scaling text, no child entrance stacked inside a parent's,
  respect `prefers-reduced-motion`. No expo-out curves. Page changes are
  the exception and stay quick: the tab swipe (`lib/dashboardSwap.ts`) lands
  in about 0.36 s and ViewFade takes 0.2 s, since at 0.63 s tab switching felt
  slow (the user's call, 2026-11-13).
- **Wheel scrolling** glides, iOS-style, in every scroller of every window:
  `lib/smoothWheel.ts` (installed in `main.tsx`) takes mouse-wheel events at
  the window and eases the scroller under the pointer. Trackpads, ctrl+wheel
  and reduced motion stay native. A wheel handler of your own must call
  `preventDefault` to keep the wheel; a scroller that needs native wheel
  steps (snap points, custom wheel logic) takes `data-native-wheel`. Scroll
  snapping and `scroll-behavior: smooth` scrollers are skipped already.
- **Reduce effects** (`app` and `web`; Settings → Appearance → Effects, `set
  reduce-effects`, `lib/reduceEffects.ts`): `auto` (default) / `on` / `off`,
  per device. Auto turns it on for 4 threads or fewer, or `deviceMemory` under
  8 (Chromium caps it at 8, so 8 GB and 32 GB read the same). While on,
  `html.reduce-effects` drops every backdrop-filter and makes the glass fills
  denser (index.css), `useLiquidLens` stays off, and App doesn't mount
  `WrldSkinBackdrop`, so WRLD builds its own engine while open. A new
  per-frame GPU effect (a blur, a filter, a canvas behind pages) must check
  `effectsReduced(s.reduceEffects)` or the class. On `web`, auto never turns
  on for phones (`IS_MOBILE` in `LOW_END_DEVICE`): iPhones report few cores
  whatever they can do, and would all lose the glass. Keep that when copying
  the file.
- **Covers can't always be read** (`app` and `web`): the era images under the site's `/assets/`, the cover of 95% of songs, come
  without a CORS header, so a canvas or a `crossOrigin` load of one fails, quietly. What the app needs of them is baked in
  `lib/eraPalettes.ts` by `npx electron scripts/bake-era-palettes.cjs`: anything new that takes colors from a cover asks
  `eraAssetPath` / `eraTone` (`lib/eraArt.ts`) first. The Now Playing theme didn't, and stayed gray for most songs.
- **The startup bundle** (`app`): one plain import of a small helper pulls its whole module into launch (the download
  manager loaded all of Studio for a prefix check). `scripts/startup-bundle.test.cjs` names the big modules that must stay
  behind an `import()` and prints the chain when one gets in.
- **Palette changes**: never transition the skin variables on `<html>`
  (`--surface`, `--accent`…). Every element restyles on every frame and skin
  switches lag. Write them through `paintPalette` in `lib/themeEffects.ts`,
  which cross-fades with a view transition.
- **Glass chrome (`app` and `web`, phones included)**: the iOS-style glass look is the default on
  every skin, with no toggle (the user's call, 2026-11-12; phones followed on
  2026-11-13). On `web` the glass tokens, `.glass*` fills, `.app-ambient` and
  the see-through `body` / `#root` / `.app-shell` apply at every width, and
  `AmbientBackdrop` renders on phones too (lighter blur, stronger tint). Phone
  screens use `.glass-card` (inset-grouped lists, tiles, grid cards; add
  `relative` yourself, a positioning class would beat a card a virtualized grid
  places `absolute`) and `.glass-track` (search field, segmented track) in
  place of `bg-[var(--grouped)]` / `bg-[var(--fill)]`; both turn into plain
  fills inside a pane or card. Detail-page hero art fades with a mask, not into
  `var(--surface)`. The rest of this bullet is about the desktop shell. The desktop player
  bar floats over the bottom of `<main>` and publishes `--player-dock`. A view
  on `SCROLL_UNDER` in `App.tsx` runs under it and must pad every scroller it
  can show with `.pb-player` (a `sticky bottom-0` bar also takes
  `.sticky-dock`); any other view is padded for you and ends above the bar.
  Notices pinned to the window's bottom go above it (`.above-player`). The classic top nav bar floats over `<main>` the same way and
  publishes `--nav-dock`; views get padded below it unless they're on
  `UNDER_TOP_NAV`, which clear it themselves (`.nav-clear` on a hero or
  scroller, `--wrld-top` in WRLD) so their backdrop runs up behind it. On WRLD
  a docked left/right sidebar floats over the scene too (`--nav-side-l` /
  `--nav-side-r`, read in WRLD as `--wrld-left` / `--wrld-right`); anything
  new at WRLD's side edges must inset by them. Classes
  live in `index.css` under "Glass chrome". Behind everything is
  `AmbientBackdrop` (the playing cover, blurred and tinted), fixed at
  z-index -1, so `body`, `#root` and `.app-shell` stay transparent and a view
  must not paint an opaque full-size background. With App gradients off (no
  `html.gradients`) that backdrop is hidden on every skin, WRLD included (the mini player
  keeps its cover), and the WRLD skin's visualizer isn't mounted: ask `wrldBehindPages` (`lib/skins.ts`), not
  `backdrop === 'wrld'`. A new accent wash must check the class too. Sidebar,
  side panels and Home tiles are translucent `.glass-pane`s over it. Glass
  fills mix from `--glass-base` (the surface with a hint of the accent,
  lifted toward white on light skins); mix new ones from it too. Docked
  panes are a veil (`--glass-pane`: frosted white on light, smoked on dark),
  not a fill, and every glass surface takes the light-catching edge
  (`.glass-specular`, built into `.glass-pane`; the element must be
  positioned). View toolbars use the glass controls: `GlassSegmented` for
  tabs and view toggles, and `GLASS_SEARCH` / `glassToolButton` /
  `glassPillButton` from `components/glassControls.ts` for search fields and
  buttons. Inside a `.glass-pane` they turn into plain fills by themselves.
  Dialogs keep their own controls: the veil is see-through. Dialog panels
  are frosted too, the smoked glass of WRLD's party card: `ModalOverlay` gives
  every panel `.modal-frost` (its own 40 px blur under `bg-black/45`, white on
  light skins), and a hand-built dialog takes `relative modal-glass` inside a
  `MotionOverlay` whose className has `glass-scrim`. The scrim must be a layer
  beside the panel, never its parent, and the fade runs per layer
  (`useOverlayMotion`): a parent with a backdrop-filter or mid-fade cuts the
  panel's blur off from the page. Put a dialog's header above its scroller,
  not `sticky` inside it. Inside dialogs `bg-surface` layers clear and the
  surface-raised/-overlay/-highest grays become fills; a popover inside one
  must portal (the panel is the containing block for `fixed`), and one that
  doesn't needs a `shadow-*` class to stay solid.
  The player bar and pill nav also bend the backdrop along their rim
  (`useLiquidLens` + `lib/liquidLens.ts`, an SVG displacement filter used as
  the `.glass-backdrop::before` backdrop-filter; `set glass-refraction`).
  Chromium only, so it is offered only there. Give a new floating pane a lens
  through the hook, never a DOM-wide observer.
- **Settings pages** (`app`, and `web` desktop and phone, 2026-11-13) are iOS-style grouped glass cards:
  `SettingsTitle`, `SettingsGroup` and `SettingsLink` in
  `components/SettingsRow.tsx`. Put a new row inside the right group, not
  loose on the page, and give it a `SETTINGS_SEARCH_INDEX` entry with the
  page it is on. Controls inside a group use `--fill` / `--fill-strong`, not
  `--surface-overlay` with a border. Old tab ids still open the right page
  (`tabFromLink`: Preferences became General and Navigation).
- **Press and hold is a right-click on iPads** (`web`): iOS never sends `contextmenu` for a held finger, so
  `lib/touchMenu.ts` sends it, in desktop layouts and in the widget frames. A new menu needs only `onContextMenu`
  with `preventDefault`. Anything with a touch hold of its own takes `data-own-hold`, or both fire.
- **backdrop-filter pins fixed children**: it makes its element the containing
  block for `position: fixed` descendants, the way `transform` does. Put it
  straight on an element only if nothing inside is a fixed popover without a
  portal (ContextMenu, Modal and the Themed* pickers portal; NavPillGrip,
  ClampedMenu and many view popovers don't). Otherwise use `.glass-backdrop`,
  which blurs from a `::before` layer. That layer shows no blur while an
  ancestor is fading, so a popover that fades in takes the direct classes on
  the element that fades.
- **Shared page parts** (`app` and `web`): a page's title row is `PageHeader`; the games' corner buttons are
  `GameCorners` (`gameShell.tsx`). `--bottom-dock` is the player bar plus the menu pill when both sit at
  the bottom: notices in the middle take `.above-dock`. Rows that scroll sideways use `ScrollRow`. In
  Settings, a row's own switch goes in `Row`'s `labelExtra` or children and gets its name from the row.
  Anything marked `data-volume-wheel` changes the volume on the mouse wheel (`lib/volumeWheel.ts`).
  Video frames in a card go through `VideoPoster`, which cuts off the black bars the API pads them with.
  Dates read through `lib/dateText.ts`, games' icons through `lib/gameIcons.ts`.
- **Keyboard focus** (`app` and `web`): `ModalOverlay` and `MotionOverlay` take the focus, keep Tab inside and give it back on
  closing (`hooks/useDialogFocus.ts`), and name the dialog after its first heading. A dialog drawn any other way has
  to do that itself. The outline on buttons shows only under `html.tabbing` (`lib/tabbing.ts`): `:focus-visible`
  alone also lights a button clicked earlier as soon as a shortcut key is pressed.
- **The smallest window** is 960 by 600, and a docked side menu leaves a page about 700 px of it: look at a new
  page there. The player bar tightens itself under 780 px (`data-tight`).
- **Asking first** (`app` and `web`): `await askFirst({ title, text, action, danger })` (`lib/askFirst.ts`, drawn by `AskFirst.tsx`).
  Never `window.confirm` or `alert`: a Windows box stops the page, and in Electron text fields can stop taking keys after
  it. The terminal's `confirmAction` returns a promise, so await it. A vm test that loads `terminal/types.ts` must supply
  `lib/askFirst.ts`.
- **Sliders** (`app` and `web`) are `components/Slider.tsx`; a bare `<input type="range">` has no visible track on glass.
- **Plain song rows** (`app` and `web`; charts, statistics) spread `songRowProps(track)` from `lib/trackDrag.ts`: dragging, arrow keys
  and focus come with it.
- **Pop-out windows** (`app`) share the app's backdrop (`.window-glass`). A dialog opened in one goes through `ModalOverlay`,
  whose `floating` variant portals it; without the portal the pane it stands in cuts it off.
- **Wording**: labels in sentence case ("Release date"), American spelling except "catalogue".
- **Light skins** (`app` and `web`): the colored text classes (`text-red-400`, `text-amber-300` and so on) turn darker on
  light skins by themselves (`--tone-*` in index.css). Something that stays dark on every skin, such as a video
  or a cover's scrim, takes `.on-dark` so its text doesn't. Text on `bg-accent` picks black or white by the
  accent: write `text-white` or `text-black` and leave it to the rule. A panel made of `.menu-glass` takes
  `.is-panel`, and its padding needs `!p-3`, as the menu's own beats a plain utility.
- **Windowed grids** build their cards in one flat array (`flatMap`). An array per row is keyed by its place in the
  window, so every card is made anew each time the list scrolls a row.
- **Cards in long grids** (`SnippetCard`, `CoverCard`, `PersonRow`) are memoized, so pass them stable callbacks;
  an inline arrow redraws every card on each scroll step.
- Write copy plainly. Match the surrounding code's comment density and naming.

---

## 9. Vocabulary

- **comp / channel**: one of the Files-tab sources (`comp`, `redemptionz`,
  `legacy`), not a separate computer. Unrelated to news channels.
- **Discography** (called **Tracker** until 2026-12-09; code still says
  `api-tracker` / `Tracker*`): the song catalogue view (`/songs/`), at
  `/discography` (`/tracker` still opens it, and share links still use
  `/tracker` until `web` gets the route). Not the side menu's "Discography"
  group (`NAV_GROUPS`). Its Files tab embeds the
  archive and must not take over the address bar. **Files**: the standalone
  file archive (`/files/`, view `api-files`).
- **Albums**: the album page (`albums`), where administrators also edit
  albums (`AlbumEditor`). `albums-admin` is only an old alias for it. The
  `album` terminal command is the admin API, not the page.
- **Era**: a period of Juice WRLD's work (`/eras/`), e.g. "jute", "LND".
- **Proposal**: an edit waiting for review, either song data or a comp file,
  sent by anyone signed in and approved by a trusted account. A comp `retag`
  proposes tag changes; it does not write them until the batch is approved.
- **Trusted**: the UI name for the `manager` role, the accounts that approve
  proposals. "Editor" and "contributor" are retired roles; "My proposals"
  (`editor-profile`) is everyone's proposals page.
- **News channel**: a feed tab (`/news/channels/`). Not a comp channel. The
  admin tab id is `news-channels`.
- **999 FM**: the live radio. **WRLD**: the full-screen now-playing view.
- **Relay / port**: copying work from one platform branch to another.

---

## 10. Mistakes and doc mismatches

Newest first. One entry each: date, what went wrong, what to do instead. Delete
entries that stop being true.

- 2027-01-02: Three bugs had been in for months because the fix was tried on the wrong setup. App gradients off did nothing on
  the WRLD skin, the default. The player answered a phone call on iPhone by calling `pause()` on the song iOS had just
  paused; WebKit takes that as the listener's own pause and doesn't play on after the call, so never `pause()` an element
  that is paused already (`pauseSlot`). And `loadAccount` signed people out on any error with "403" in it, a blocked network
  included: go by `err.status === 401`, and only if the token is still the one that was checked.

- 2027-01-02: `wrld.pure0.lol`, where the Discord bot's `cover` command found its pictures, doesn't exist any more (no DNS
  entry), so covers people picked from it are gone for good. The bot needs to use `/covers/` instead (docs/38).

- 2027-01-01: "Log in or sign up" in Settings did nothing for anyone with Settings in its own window (the
  default): `showUserAuth` was set in the pop-out, and only App draws `UserAuthModal`. `setShowUserAuth(true)`
  now hands over to the main window (`log-in` player command). A store flag that opens a dialog App draws needs
  the same when a pop-out can set it.

- 2027-01-01: WRLD's party and comments cards took no clicks, not even on the X, in every layout but Widgets.
  Their layer was `z-10`, the same as the layout's own row, which comes later in the page and so lay over them
  (it has no background, so it can't be seen). Cards over WRLD take `z-[15]`, above the layout and below the
  side menu (`z-20`).

- 2026-12-27: Porting to `web`, `StatisticsPanel.tsx` and `ApiFilesBrowser.tsx` were easy to miss: they are
  `StatisticsPanel.desktop.tsx` and `ApiFilesView.desktop.tsx` there, so a port that goes by file name skips them.
  `lib/terminal/settings.ts` is stored with CRLF in git on `web`; a `sed -i` on it makes the whole file show as changed.
  `scripts/bake-era-palettes.mjs` on `web` doesn't write `ERA_TONES`: bake on `app` and copy `eraPalettes.ts` over.

- 2026-12-27: Three components wrote a `<style>` of their own. The dev server allows it, the released app's policy
  drops it, so the terminal's cursor never blinked there and 999 FM's vote pop-up had no entrance.
  `scripts/no-inline-style.test.cjs` catches the next one. To look at the released form without packaging it: `vite
  build`, then start Electron on a small script that sets `app.exit = () => {}` and requires `electron/main.js`, with
  `--smoke-test` and a `--user-data-dir` of its own. That loads `dist/` from disk and skips the updater.

- 2026-12-27: Settings runs in a window of its own by default, and three things in it never reached the main window:
  the audio output (a pop-out may not name devices, so its list was empty; the main window now shares `audioOutputs`,
  `lib/audioOutputs.ts`), covers per era, and the CDN switch (a value read once into a class field). A store field
  goes in `SYNC_KEYS` (`scripts/popout-sync.test.cjs` checks what Settings uses), a value in localStorage is read
  when it's needed, and a module's own copy of it is refreshed in `initWindowSync`. Don't give a pop-out the
  microphone permission to get at the device names.

- 2026-12-27: Settings → App → Start on was saved but read by nothing for as long as it existed. A setting isn't
  done until something other than Settings, the store and the terminal reads it. Now `lib/startPage.ts`; main hands
  the choice over as `--start-view`.

- 2026-12-26: A new page address went only into `setActiveView`'s list, so a reload of it opened Home. It goes in
  `getViewFromPath` too.

- 2026-12-26: A watching `tsc`, two test copies of the app and their live reloads took enough memory for Windows to grow its
  page file by 11 GB, on a drive with 16 GB left. Look at the free space now and then during long work, run `tsc` once
  instead of watching, and restart a test copy every hour or so: with hot reload its window grows past 1 GB, though the
  app itself doesn't leak (60 MB after 200 page switches).

- 2026-12-26: A test copy of the app sent a real crash report to the live feedback queue: "Auto-report
  app errors" is on by default, and a half-saved edit crashed a page under hot reload. Turn it off in a
  scratch profile first (`setAutoReportErrors(false)`), and block writes for as long as the copy runs,
  not only while a CDP script is connected.

- 2026-12-26: The dev server's relaxed CSP (`devCspPlugin`) never parsed in `index.html`, where the
  tag is written from a JS string: quotes must be escaped there, and only there. The desktop pages hold
  it as a plain tag, and escaped quotes leave every widget in WRLD blank.

- 2026-12-26: GitHub release checks in `electron/main.js` had three copies of one request and none gave up when the
  server went quiet. They share `fetchLatestRelease()` now. Any request made in main needs a time limit and a
  `res.on('error')`, or a dropped connection leaves its promise open for good.

- 2026-12-26: Main-process helpers with tests: `electron/jumpList.js` (the taskbar icon's right-click entries; each
  starts the exe with `--task=<name>`, and only names on its list do anything), `replaceFile.js` (save by renaming a temp file),
  `saveNames.js` (`nameTaken`: a rename that only changes case is fine, one onto another file isn't),
  `libraryScan.js` (a scan keeps the songs of a drive it can't reach), `id3File.js` and
  `globalShortcuts.js`, `runsCode.js` (file types never opened from the app). A new hotkey id goes into `GLOBAL_SHORTCUT_IDS` in
  `globalShortcuts.js`, or its test fails.

- 2026-12-22: Device playlists are saved as one whole list, so an edit made before the saved list was
  read replaced it. `app` and the native mobile branches now read it first (`saveLocalPlaylists` in
  `useStore`, `_localPlaylistsRead`); save through that, never through the bridge or `localLibrary`
  directly, and make ids with `newLocalPlaylistId`. `web` has no device playlists, so its
  `libraryBackup.ts` leaves out the `loadLibrary()` call: keep that line when porting to `android` or
  `ios`. A dialog ported there also needs a way to close on Android's Back (`useAndroidBackButton` for
  store-backed ones, `useBackToClose` otherwise), and downloads must go through `lib/fileSave.ts`.

- 2026-12-21: Day 16's Spotify import read `/playlists/{id}/tracks`, which Spotify removed in its
  February 2026 Web API changes (the route is `/playlists/{id}/items`, and each entry's track is
  under `item`), and keys in Development Mode (now "Personal") get 403 for playlists they may not
  read. Check Spotify's changelog before trusting an older plan's endpoint.

- 2026-12-21: `terminal:check-coverage` counts `showAppToast` as a request function (it is in the
  gap list), so any `lib/` helper that calls it shows up as an unreached request, and so does a
  local helper named `start`, `set` or `subscribe` (request functions elsewhere share those names).
  `vstPlugins.ts` had both; its helpers are renamed and the module is `NOT_APPLICABLE` (IPC only).
  Diff the report against the committed tip (`git archive HEAD src/renderer/src/lib
  scripts/check-terminal-coverage.mjs package.json` into a scratch folder and run it there) to see
  which gaps are new.

- 2026-12-21: To run the native session tests from `unreleased-app`, compile its
  `native/vsthost/session_tests.cpp` with VS 2022's `vcvars64.bat` and
  `/I ../music-player-beta/build/vst3sdk`, and link the objects in
  `music-player-beta/build/vsthost/obj` that beta's `build/vsthost/test-session.bat` lists (its paths
  point at an older folder; leave out `vsthost.obj` and `connectionproxy.obj`). `vcvars64.bat` prints
  a "vswhere.exe is not recognized" line that does no harm. Beta's own `session_dsp.h` is older than
  `app`'s, so don't copy it back.

- 2026-12-19: Long listening histories kept dropping to exactly 2,000 plays: the
  players PATCH only their newest 2,000 and the server deleted whatever the list left
  out. A `listening_plays` PATCH now only adds (an empty list clears), and a
  `user_preferences` PATCH never lowers or drops a `playcount`. Never treat a device's
  list as the whole truth. The row cap for `user_preferences` is the payload's
  `preferences_limit` (500 when absent); sending more than the server takes fails the
  whole profile PATCH. Also, `setInfoSongId` goes straight to the song page while
  `SONG_INFO_ENABLED` is false; through the modal host it reopened the sandbox.

- 2026-12-19: A signed-out `curl` loop over `/library/annotations/1..60/` got the
  user's own address blocked (`id_walking`: 40 different ids answered 404/403 within
  10 minutes), which took the app down with it. Never walk ids against the live API;
  use a list endpoint (`/library/songs/{id}/annotations/`, `/songs/?all=true`).

- 2026-12-18: Linking or labelling a song with no version row failed with
  `Method "POST" not allowed`: `versionsApi` posted to `/versions/`, which only
  lists. Create with `POST /versions/{song_id}/` (`group_id`, `version`,
  `title`; the song comes from the path). `title` and `version` are never null:
  send `''`, and servers without this day's serializer change refuse `''` too.

- 2026-12-16: A backend test made its Community channel with `root_dirname='community'`,
  but channel folders must match `^comp[A-Za-z0-9_]*$` (`juicewrld/channels.py`), so
  `channel_root` quietly fell back to the primary channel's folder and the test checked
  nothing about where the file went (it failed once paths stopped being unique). Give
  test channels a `comp…` folder name (`comp_community`).

- 2026-12-16: Days of rollout shipped with "Django tests not run" because the
  backend checkout has no settings or venv. They do run on this machine: copy
  the tracked and new files to a scratch folder, make a venv there (Python 3.14
  works; leave out psycopg2, whisper and stable-ts), and write a small
  `juicewrldapi/settings.py` in the copy: in-memory SQLite, locmem cache,
  in-memory channel layer, `ADMIN_ENABLED`, every app including `similarity`
  and `expansion`, and `accounts.auth_tokens.TokenAuthentication` as the
  default (check `accounts.E001` refuses DRF's own). Then `check`,
  `makemigrations <app> --check --dry-run` and `test` all work. Never copy a
  server's settings file for this: it holds secrets.

- 2026-12-16: One skip sent about ten cover requests. The API answers images
  with `Vary: Origin`, and only `crossOrigin` loads (palette and contrast
  sampling) send an Origin, so each kind of load missed the other's cached
  copy and cost a 304. Covers now take `crossOrigin={coverCrossOrigin(src)}`,
  and `main.js` drops Origin from image requests; editing response headers in
  `onHeadersReceived` doesn't work for this, the disk cache keeps the original
  ones. Get the playing song's cover from `playingCover`
  (`lib/playingCover.ts`), never `currentTrackFull?.albumArt ??
  currentTrack?.imageUrl`: the first is empty for a moment on every song
  change, which loaded the API's cover before a downloaded song's own copy.
  `web` still pays the 304s: the Origin part there needs the backend.

- 2026-12-15: Web's `index.html` now writes its CSP from an inline script
  (so it can add the Developer API servers) instead of a `<meta>` tag. The
  android/ios `stripCsp` in `vite.config.ts` only removed the meta tag, so
  after a port the policy would come back at runtime and block Capacitor's
  injected bridge (every plugin call fails silently). `stripCsp` now drops
  that script too. After porting `index.html` to a native branch, build and
  check `dist/index.html` has no `Content-Security-Policy`. Also: web's
  IndexedDB offline downloads turn themselves on in any installed iOS app,
  so `offlineSupported` returns false under `IS_NATIVE_APP` on those
  branches; keep that gate when porting `lib/offlineDownloads.ts`.

- 2026-12-14: `UserProfile.verify_otp` took the time from `datetime.now()`
  while pyotp's `now()` (and the login-guard tests, which patch
  `time.time`) use `time.time()`, so every 2FA sign-in in those tests failed.
  Take TOTP times from `time.time()` and pass integers to `totp.at`. The
  backend tests run on Windows with a shim over a copied `settings.py`; that
  copy lacks the `similarity` and `expansion` apps, and tests that move files
  between temp folders fail there for reasons unrelated to the change.

- 2026-12-14: A scripted port replaced everything between two comments in
  `partySync.ts`. On `web` the tap-to-listen helpers sit between those same
  comments, so they went too, uncommitted edits included. Before cutting a
  block out of a forked file by its start and end markers, diff that block
  against the other branch, and run `tsc` right after.

- 2026-12-14: With "everyone can control" on, a listening party fell back to
  the last song, paused, and the host's queue was gone. Each guest's queue held
  one song, so when it ended their player stopped, and that stop was broadcast
  as if they had pressed pause. Never broadcast a player change without knowing
  who made it (see Listening parties, `playerIntent`). The server also dropped
  states under 0.2 s apart without a word, which lost quick skips: limit a
  socket with a burst budget, not a fixed gap.

- 2026-12-13: My proposals' leaderboard showed another person as "you". It
  matched rows on `discord_username`, which is Discord's display name: two
  people can share one, and it is empty on password accounts. Match people by
  id (`account.id` is the same id as `user_id` in API rows), never by a name.

- 2026-12-13: A backend security plan said four fixes were done, but none
  were in `Chicken-Dinner/`: that checkout sits on `testing-work` with ~80
  uncommitted files from an abandoned rebase, and the fixes were on
  `origin/testing`. `git fetch` and read `origin/testing` before trusting a
  plan's "done" list; backend work goes on `testing` (the worktree
  `Chicken-Dinner-testing/`), never on `testing-work`. Check
  `git merge-base --is-ancestor` before `git branch -f`: a `;` instead of
  `&&` moved `testing` anyway (the old tip is kept as `testing-before-reset`).
  Since then `/juicewrld/media/` serves `news/` only, chat attachment URLs
  are the stream view, and Heardle clips come back silent before `clip_start`.

- 2026-12-10: A Python edit script piped into `python -` from a Git Bash
  heredoc is read in the Windows code page, so a non-ASCII anchor (`·`, `’`)
  never matched, and a `'\\n'` meant for a TypeScript string came out as a
  real line break. Put scripts with non-ASCII or escapes in a `.py` file (or
  use the Edit tool), and run `npm run build` after scripted edits.

- 2026-12-09: Some backend files are CRLF in git (`juicewrld/models.py`,
  `juicewrld/views/catalog.py`) while their neighbours are LF, and Git
  Bash's `grep -c $'\r'` reports 0 on them, so an edit script that
  assumed LF missed its anchors. Check a blob's bytes in Python
  (`b'\r\n' in data`) or with `od -c`, and write it back the same way.

- 2026-12-09: `terminal:check-coverage` flagged a pure word-diff helper as a
  request because it read `while (start < a.length)` as a call: the call
  pattern is `name\s*[(<]`, and partySocket has a request function `start`.
  The 2026-10-24 rule covers variables and `<` comparisons too: if a pure
  function shows up as a gap, look for a local name shared with a request
  function anywhere in `lib/`.

- 2026-12-08: The terminal's window dots never worked on desktop: App's
  fixed drag strip (z-20) paints over the whole view, and Chromium takes
  `-webkit-app-region` rects in paint order, so the header button's `no-drag`
  lost to it (an older comment said it wins "whatever the stacking"; it
  doesn't). A control under a drag strip needs to paint above it, or the
  strip must step aside: App leaves its strip out on the terminal page, whose
  header is the drag strip, and Sidebar drops its strips under a fullscreen
  terminal.

- 2026-12-04: On `web`, `IS_MOBILE` goes by the device (user agent, so phone
  and tablet browsers too), not by the window's width, and the first
  Discovery port got the wrong layout from it. Phone layouts on `web` branch on
  `useIsMobile()`. A page that draws its own phone frame (compact bar,
  `LargeTitle inset="bar"`, a `pb-dock` scroller) must be on
  `MOBILE_SCROLL_UNDER` and `MOBILE_BLEED_TOP` in `App.tsx`, or `main` reserves
  the status strip and the dock height a second time. Also,
  `terminal:check-coverage` reads `indexedDB.open(` as a call to the socket
  modules' `open()`, so a `lib/` function that uses IndexedDB shows up as an
  unreached request; give it a `NOT_APPLICABLE` entry, as
  `songWeb.songWebLayout` has.

- 2026-12-02: Open editing made the API report `is_editor` true for every
  signed-in account (so old app versions keep their edit buttons). Anything
  that treats `is_editor` as "staff" now lets in anyone with a token: the
  support bot's staff check (`support/catalogue.py` `staff_identity`) read
  it from `/accounts/me/`, and its fix reads `is_trusted` instead (check
  that it has shipped). Grep any other tool for it. A new review flow
  outside `accounts/` (group buy proposals are one) must count its pending
  rows in `proposal_limits.pending_count`, or it escapes the cap.

- 2026-12-02: `lib/terminal/admin.ts` is cp1252 in git on `app` and `web`
  (its `·` is byte `0xb7`), so an edit script opening it as UTF-8 dies with
  `UnicodeDecodeError`. Open it with `encoding='latin-1', newline=''` to keep
  the bytes. The community editing plan asked for a `history <song>` command,
  but `history` is the terminal's own command history and a chat command;
  a song's page history is `songhistory`.

- 2026-12-02: The web phones' `Segmented` (`components/mobile/Segmented.tsx`)
  is built for two to four choices (equal-width segments); the port first
  put the eight-game switcher in it, where every label truncates. A row that can grow past four
  goes in a sideways-scrolling chip row (`gameShell`'s phone `GameSwitcher`).
  `HeardleVersusStats` became one row per user and game: a lookup by user
  alone (`.get(user=…)`, the old OneToOne `user.heardle_versus_stats`
  accessor) now returns several rows or a manager; filter on `game` too.

- 2026-12-02: `terminal:check-coverage` matched a comment in `lib/userApi.ts`
  ("keep their names (and …") against `eras.names`, so `isTrusted` and
  everything calling it showed up as unreached request functions. The bare
  name rule (2026-10-24) applies to comments too: in `lib/`, don't write a
  word followed by `(` in a comment when that word is a function name
  anywhere in `lib/`. Many unrelated helpers already showed as gaps before
  this (likely false matches too); to find which name a function matched,
  rerun the script's fixpoint loop printing the request names whose
  `\bname\s*[(<]` hits that function's body.

- 2026-12-02: Files folder names under `Snippets/` lost characters on disk:
  `&` and `$` are gone ("You I" for "You & I", "Ran om" for "Ran$om"), and a
  credit's `&` takes its bracket with it ("Feline (with Polo G ) Trippie
  Redd"). Matching folder names to songs on exact titles alone left 90 of
  1,384 folders unlinked; comparing titles with and without `&`, taking the
  text before the first bracket as an alternate, and a whole-title prefix
  brought it to 30. Match Files names to songs the way `snippet_index.py`
  does, and test against the live `/files/list-all/` and `/songs/?all=true`
  before trusting a matcher. Plan docs numbers can be taken already: the
  snippets plan's doc 27 went to waveforms, so it is `47-snippets.md`.

- 2026-12-02: A Python edit script opened files with no `encoding`, and on
  Windows that is cp1252, so a replacement holding `·` or `…` failed to match
  (and would have been written back as cp1252). Pass `encoding='utf-8'` (and
  `newline=''` to keep CRLF) to every `open` in an edit script. Bash heredocs
  that hold quotes and backticks also broke; write the script to the
  scratchpad and run it.

- 2026-11-30: The song dropped out for about half a second on the first visit
  to WRLD. The Edge light/widgets meter added the first AudioWorklet module
  to the live playback context, and Chromium restarts a context's output
  when its first worklet module loads (rendering moves to a worklet thread).
  `ensureGraph` now loads the meter module as the graph is built on the first
  play. Load any new worklet through `loadGraphWorklet` in `audioEffects.ts`
  (one load per file per context), never with a bare `addModule` mid-song. To
  see such gaps, sample `ctx.currentTime` against `performance.now()`: an
  analyser keeps its last buffer while rendering stops, so RMS won't show
  them. A scratch Electron hidden behind other windows draws no frames;
  launch it with `--disable-features=CalculateNativeWinOcclusion`.

- 2026-11-30: Changing the nav style did nothing when Settings was a pop-out
  (the default). `navStyle` and eight other settings were missing from
  `SYNC_KEYS` in `lib/windowSync.ts`, so only the pop-out's store changed
  (saving to localStorage doesn't update a window that's already open). A new
  store setting that Settings changes and another window reads goes in
  `SYNC_KEYS`.

- 2026-11-29: `git apply` run from a subdirectory skips every file outside it
  and still exits 0, so `--check` said a forked file applied cleanly when it
  wasn't looked at. When relaying a patch, run it as
  `git -C <other checkout root> apply`.

- 2026-11-22: The main machine's `Chicken-Dinner/` checkout has no
  `juicewrldapi/settings.py` (per server, not in git) and no venv, so
  `manage.py test` and `makemigrations` can't run there. Write migrations by
  hand from the last one in `accounts/migrations/`, `py_compile` the files,
  and check them on the staging server (2026-12-04 entry). `UserProfile.role` choices already differ
  from the migrations (`news` was never migrated), so a new flag-style role
  belongs in a boolean field, not in `ROLE_CHOICES`.

- 2026-11-21: WRLD took ~230 ms to switch to (775 ms the first time) because
  999 FM chat linked song titles with one regex alternating all ~5,000
  titles, rebuilt and re-run over the whole backlog on every mount.
  `lib/radioChatSongs.ts` now walks a title trie (checked identical to the
  regex on 32,000 lines, ~70x faster) and caches the matcher and each line.
  Never match the catalogue with a big alternation regex. Home and WRLD remount on
  every visit, so anything they fetch on mount must come back as the same
  object when unchanged (`fetchAlbums`, `indexSongsByPath`), or the page
  renders twice. To profile switches: `vite build --sourcemap --outDir
  <scratch>` served with `vite preview --port 3018`, then the scratch Electron
  from the 2026-10-21 entry. Copy `Local Storage/leveldb` without its `LOCK`
  file (it is held open while the app runs). Click the nav buttons through
  `Runtime.evaluate` with `Profiler.start/stop` around each click.

- 2026-11-16: WRLD's music video took a couple of seconds to come back after
  every fullscreen toggle or visit to another view. Fullscreen returns WRLD
  through `createPortal` to `<body>` instead of inline (`WrldView.tsx`), so
  React remounts all of WRLD, and leaving WRLD unmounts it; each mount built
  a new `<video>` that loaded and seeked from nothing. `WrldMusicVideo` now
  keeps the target, the match and the `<video>` element itself at module
  level and moves the element into each new mount. Anything inside WRLD that
  is slow to start must survive a remount the same way.

- 2026-11-16: A PowerShell find/replace over several files used
  `@{ file = @(@('old', 'new')) }`. PowerShell flattens a nested array of
  one pair, so `$pair[0]` was the first character of `'old'`, and every
  `s` in `serve.py` became `a`. For multi-file text edits use the Edit
  tool or Python; in PowerShell, build pairs with the unary comma
  (`,@('old', 'new')`) and check each file's diff before moving on.

- 2026-11-14: Git Bash's `sed -i` on Windows rewrote CRLF files as LF
  (`WrldView.tsx`, `radioSocketService.ts`), so a follow-up edit matching
  `\r$` silently did nothing. `git diff` hides it (the index is LF). For
  scripted edits use Python with `newline=''`, and check `file <path>` still
  says CRLF afterwards.

- 2026-11-14: 999 FM lyrics ran ahead, worst after the DJ talked. `elapsed_ms` is the
  song's position at the live edge, posted every 5 s, while listeners hear the stream up
  to ~6 s behind it (more right after tuning in: the server sends a 128 KB prebuffer), and
  during `state: "dj_talking"` `now_playing` already names the next song but `elapsed_ms`
  keeps counting the previous one, then resets to ~0 when the song starts. `RadioFmPlayer`
  now stores the heard position (plus `stale_seconds`, minus `listenLagMs()`), stores no
  `elapsed_ms` during talk, and applies song/talk changes after the buffer lag. Read FM's
  position through `radioFmSeconds` / `playingSeconds` (`desktop/playClock.ts`), never
  `getAudioCurrentTime` (the paused main player) or raw `elapsed_ms` plus wall time.

- 2026-11-14: Switching to Playlists froze for up to 2 s with a big playlist
  open. Only the list layout was windowed; compact and grid mounted every row
  (7,900 DOM nodes for 303 tracks), and the view remounts on every visit.
  All three layouts are windowed now: compact through
  `useVariableVirtualWindow` (an open version group's height is measured by
  `MeasuredBlock`), grid by row through `useGridMetrics`. A new layout or
  long list in that view needs a window too. To profile: port 3018 is often
  the user's own `vite` dev server already (leave it running and point the
  scratch Electron at it), and `window.__store` exists only in dev builds.
  `TaskStop` on the launch command leaves Electron running; stop the
  processes whose command line holds the scratch `--user-data-dir` before
  deleting it.

- 2026-11-14: The player bar's cover (and the ambient backdrop) stayed blank
  for a whole song while Now Playing showed the art. Both loaded only the
  `small=1` copy, and a request the API never answers fires neither `load`
  nor `error`. Now Playing survived because ProgressiveCover also preloads
  the sized copy. A cover must have a fallback copy and a stall timeout:
  `FallbackImg` with `stallMs` (CoverFade passes the raw cover and builds
  `[small, sized]` itself; don't hand it `smallCoverUrl(...)`).

- 2026-11-13: Fuzzy patching (`patch -F3`, `git apply --3way`) put the grouped
  Settings hunks on the wrong rows of `web`, whose `Settings.desktop.tsx` is a
  fork 800 lines shorter than `Settings.tsx`. Merge a forked file with
  `git merge-file <web copy> <app HEAD copy> <app working copy>`, then take the
  app side, drop the Electron-only pages (Library, App, pop-outs, updater) and
  restore what only web has: Sandbox and Developer options live under General →
  Advanced there, Smooth fade is hidden on iOS. `npx tsc --noEmit` on web lists
  every reference the merge left dangling. Web files are CRLF in the working
  tree and LF in git; strip the CRs (`sed -i 's/
$//'`) before scripted edits.

- 2026-11-13: Every pinned ffmpeg checksum in `FFMPEG_SHA256` (`main.js`)
  was one or two characters short since v2.0.0, so the on-demand ffmpeg
  download always failed with "Checksum mismatch" and ALAC files could not
  play. Take pinned hashes from the release itself
  (`gh api repos/<owner>/<repo>/releases/tags/<tag> --jq '.assets[] | "\(.name) \(.digest)"'`),
  never retype them; `electron/toolChecksums.test.js` checks the length.

- 2026-11-12: The first glass relay treated the renderer work as Electron-only
  and missed the web desktop shell, Home and staff dashboards, WRLD entrance
  and album cache. Port those through the web desktop components and keep the
  web app shell's mobile safe-area and WRLD curtain behavior. Native window
  controls, pop-outs and catalogue sync stay on app.

- 2026-11-12: Expanding staff Quick actions into descriptive cards also
  stretched the neighboring identity tile into an empty panel. Keep these
  shortcuts compact and the identity tile content-sized; explanations belong
  in tooltips rather than another line in each action.

- 2026-11-12: The playlist hero's blurred cover faded into `var(--surface)`,
  which under glass chrome drew a solid band across the top of the track
  list (the page below is the see-through ambient backdrop). Fade a backdrop
  out with `mask-image` to transparent, never into a surface color.
- 2026-11-12: Home's On this day dropped from three columns to two while
  WRLD slid up over it. The page left under WRLD stays mounted, but App's
  view box took `scroll-under` and its bottom padding from `activeView`
  (already `wrld`), so the page got shorter mid-slide and the tile grew a
  scrollbar. Anything that shapes the view box during the slide must follow
  `wrldUnder ?? activeView`, the way Player holds `--player-dock`. A grid at
  `auto-fill, minmax(…)` sits within a few pixels of losing a column, so
  look for a 6 px or 14 px scrollbar first when one flips.

- 2026-12-26: Tailwind opacity modifiers on the theme colors (`bg-surface/85`) used to compile to
  nothing. `themed()` in `tailwind.config.js` now makes them work through `color-mix`. A new theme
  color there goes through `themed()` too.

- 2026-11-08: iOS v3.2.7 and v3.2.8 failed to archive with "cannot find
  'LocalLibraryPlugin' in scope". Its file reference in `project.pbxproj`
  reused the hand-picked ID `A1B2C3D42FF000070072D4E8` of the `Frameworks`
  group, so Xcode resolved the Sources entry to the group and never compiled
  the file (the log also warns that Compile Sources holds `ios/App`). When
  hand-editing a pbxproj, check that every new ID is unused
  (`grep -c <id>` must be 0 before adding it).
- 2026-11-05: Chromium plays AAC inside `.m4a` and does not decode ALAC, so an
  ALAC `.m4a` failed like a broken file (`audio/mp4` still looks playable).
  The desktop app sniffs the codec (`electron/alac.js`) and plays a FLAC
  transcode through the on-demand ffmpeg. The website and the mobile builds
  still can't play ALAC. Don't treat `audio/mp4` as proof the file will play.
  Don't port `Player.tsx`'s ALAC path either: the error handler returns as
  soon as it calls `requestAlac`, and without `preparePlayback` that call
  does nothing, so a file that won't decode never skips.
- 2026-11-03: A failed read of `offline-library.json` (truncated write, or the
  file locked for a moment) was treated as an empty library and cached under
  that file's stamp, so the next download or playlist sync saved the empty
  index over the real one. Only a missing file is an empty library. An
  unreadable index must throw and must not be written. (Since 2026-12-26 one that opens but is damaged is put aside and
  `offline-library.backup.json`, kept from the last good start, takes its place.) Save it by renaming a
  temp file over the previous one.
- 2026-11-03: Discord Rich Presence counted from when Discord reconnected, and
  a playing update sent before `duration` was known omitted timestamps, so
  Discord showed a frozen `⏸ position · artist` line plus its own elapsed
  timer. A playing activity always sends `startTimestamp` from the live
  playhead. On `ready` (including reconnect) main tells the renderer
  (`discord-rpc-connected`) to send again. The dedupe key includes duration,
  or a late length never replaces the first payload.
- 2026-11-03: macOS release builds were ad-hoc signed on the GitHub runner.
  That signature is only valid on the machine that made it, so other Macs
  report "Unreleased.app is damaged" and `xattr -cr` does not help. Keep
  `mac.identity` null until there is an Apple Developer certificate. A copy
  that is already damaged can be opened with `xattr -cr` on the real path
  (`/Applications` or `~/Applications`) and then
  `codesign --force --deep --sign -` on that same path.
- 2026-11-03: `fetchAlbums` unwrapped page 1 of `/albums/` and dropped the
  edition rows on page 2. `fetchAlbums`, `adminFetchAlbums` and `fetchArtists`
  walk pages by number. Do not follow the `http://` `next` link.
- 2026-11-03: Bulk playlist additions use `addSongsToPlaylist`, bypassing native
  offline sync when it lives only in `addToPlaylist`. Keep sync in the batch
  function and delegate single additions to it, so adding an album or selected
  songs also updates downloaded playlists.

- 2026-10-30: WRLD's Artwork colors toggle only changed the visualizer palette,
  leaving the blurred cover visible when off. Background and text/queue contrast
  must use the theme when artwork colors are off, even if Theme background in
  WRLD is disabled. The theme-background preference still overrides artwork on.

- 2026-10-30: Q_scal's v2.6.14 React #185 stack maps to `CoverFade`'s cached-image
  layout effect (`Hh` in the published Windows bundle). Check cached images on
  source changes, not on the layer state the effect itself writes, and keep
  duplicate load/transition events idempotent. Map minified names using the actual
  release asset: a local rebuild of the same tag can assign different names.

- 2026-10-30: My proposals walked every page of `/accounts/editor/proposals/` (11+ requests at 2,000 proposals) so the tab counts and search could run on the client. The endpoint now takes `status` and `q` and returns `counts` (whole list per status), and `useMyProposals` loads one page and the next on scroll (`getMyProposalsPage`, `LoadMoreSentinel`). `getMyProposals` still walks everything, for the terminal; don't use it for UI lists. The comp list (`/contributor/proposals/`) is still one unpaginated call.

- 2026-10-30: WRLD's visualizer settings and the new "Old WRLD style" toggle
  did nothing until a restart. Settings opens as a pop-out window by default,
  and `store/vizStore.ts` is per window with no sync, so only the pop-out's copy
  changed. vizStore now follows `storage` events. A per-window store whose
  settings live in Settings needs the same, or window-sync.
- 2026-10-30: The mini player showed 0:00 for the length and couldn't seek on
  songs with no listed duration (most sessions): it used `track.duration`. A
  window without the audio element should take the length from the synced
  position (`currentTime / progress`), with the listed one only as a fallback.
  The Desktop player widget had the same bug for files (0:00, no seeking); the
  bridge now sends the audio's length when none is listed (`playingLength` in
  `lib/desktopBridge.ts`).
- 2026-10-30: Testing the app over CDP. `electron . --smoke-test` and plain
  `electron .` exit 0 without a word while the installed app runs (the
  single-instance lock), so always pass `--user-data-dir=<scratch>`; signed out
  is enough for the public views, so nothing needs copying. Settings, Song info
  and the mini player open as `?float=` pages: pick the CDP target by URL.
  Synthetic `KeyboardEvent`s don't reach the hotkeys; use `Input.dispatchKeyEvent`.
- 2026-10-30: `resubmitProposal` withdrew the proposal before creating its
  copy, so a failed create lost it, and it dropped the comp channel. It now
  creates first (with `channel_slug`) and withdraws the copy if the withdrawal
  fails. Replace server objects create-then-delete.

- 2026-10-30: The player bar's cover sometimes stayed blank for a whole song.
  `CoverFade` (`components/PlayerMotion.tsx`) showed a layer only from its
  `onLoad`; when the URL flipped offline copy -> API -> offline copy as a song
  started, React kept the already-loaded `<img>` by key and no load event came.
  It now also marks layers ready when their image is already `complete`. An
  `<img>` reused by key never fires `load` again; check `complete` too.
  Promo videos are made with the `unreleased-promo-video` skill in
  `../.claude/skills/`.

- 2026-10-29: Desktop ZIP downloads failed at 0 files with "createWritable …
  not allowed by the user agent". The save picker worked, but `main.js`'s
  permission check handler refuses everything it doesn't name, and Electron
  checks `fileSystem` (with no frame, origin only) before writing to a picked
  file. A denied check never reaches the request handler, so nothing was
  logged. `canUseFileSystem` in `electron/microphonePermission.js` now allows
  the app's own origin. A web API that works in Chrome but fails in the app
  probably needs its permission named in both handlers.

- 2026-10-28: The pop-out "Edit metadata" window crashed with React #185
  (maximum update depth). `LocalEditorPage` bounced to `backView` while it had
  no track, which flipped `previousView`, which flipped `backView` and re-ran the
  effect. The pop-out shows its page whatever `activeView` says, and its track
  arrives only once the library loads. A "nothing here, go back" effect must
  skip `IS_FLOAT_WINDOW` and read the back view from a ref, not its deps.

- 2026-10-27: Desktop settings kept displays by Electron's `display.label`, which
  is the monitor model, so two monitors of one model shared a name: hiding one
  hid both, and a widget left on the second came back on the first. Name
  displays only through `displayName(d, all)` in `electron/desktop/widgets.js`,
  passing every display (hidden ones too); it adds left/right or top/bottom for
  twins. Don't key displays by `id` either: twins can share it.

- 2026-10-27: Playlists showed up seconds after launch. Every song in playlist
  and favorites responses carried full `lyrics`/`synced_lyrics` (7.1M of a
  1,235-track library's characters; 0.8M without), so the `include_items`
  list went over `apiCache`'s 2M-character cap, was never cached, and launch
  waited behind getMe and favorites for it. `userApi` now sends
  `omit=lyrics,synced_lyrics` (backend support in `library/views.py`) and strips
  them again before caching; `loadAccount` starts the playlist fetch alongside
  getMe. Keep lyrics out of list payloads you cache, and check an entry's size
  against `MAX_ENTRY_CHARS`: `cacheSet` drops anything bigger without saying so.

- 2026-10-27: `/plays/stats/` `recent_plays` rows have `song_id: null` and
  `public_id: null` for radio plays of files with no catalog song, and
  Statistics asked for `/songs/null/`. Both are typed nullable now; skip null
  ids before resolving songs.

- 2026-10-27: To profile the renderer, serve a `vite build --sourcemap` copy on
  port 3018 and launch `electron . --user-data-dir=<scratch> --remote-debugging-port=9223`
  (see the 2026-10-21 entry for the profile copy). The dev window navigates
  before CDP setup lands even with `waitForDebuggerOnStart`, so expect to
  reload it once, and synthetic wheel input stalls while the window is hidden
  behind others. The API slows sharply under parallel load (one request
  ~0.1 s, 20 at once a median of 2 s), so count startup requests before
  blaming the renderer.

- 2026-10-26: Synced lyrics stamps were off after any jump on a VBR MP3: Chromium
  seeks those by estimate and reports the time it was asked for (11 of 12 jumps
  landed 0.1 to 1.7 s off on a test file; CBR and playing from 0 are exact). The
  dialog's `useAudioClock` now plays VBR MP3s as a decoded WAV
  (`lib/exactSeekAudio.ts`), and the song editor's Sync opens that dialog
  rather than stamping on the app's player. To measure seek accuracy, correlate against seeded
  noise from ffmpeg, never music: repeated bars give false matches whole bars off.
  The typed-time box also read `0:01:26` as m:ss:cc (1.26 s); it is h:mm:ss now.

- 2026-10-26: Playlist PATCH responses (rename, public toggle, reorder,
  description) omit `items`, but `updatePlaylist`/`renamePlaylist`/`reorderPlaylistItems`
  replaced the detail cache and React state with the bare PATCH body. Playlists
  then crashed in `playlistItemsToTracks` (`undefined.some`). Merge PATCH bodies
  into cached detail via `storePlaylistDetail` in `userApi.ts`; treat missing
  `items` as “keep previous”.

- 2026-10-26: A bidirectional `port-c` left relevant uncommitted source changes
  behind because they appeared during the relay. Include source changes from
  both working trees in the review and relay; do not assume they are out of
  scope. Keep machine-local settings, locks and generated reports out of commits.

- 2026-10-26: The profile admin preview fetched every user with proposal counts
  and badges just for totals, and waited for all sections together. Use
  `adminUserCounts` (`admin/users/?counts=1`) and publish sections independently;
  unavailable counts stay unknown. Deploy backend support before the renderer.

- 2026-10-25: Remote iOS Siri changes referenced `SiriRadioDonation` and
  `PlayMediaIntentHandler` without their definitions, breaking the Xcode archive.
  Both live in the already-compiled `SiriIntents.swift`; the media handler returns
  `continueInApp` with the activity handled by the app/scene delegates. JS bridge
  tests do not compile Swift; only a macOS Xcode archive confirms native builds.

- 2026-10-25: The iOS release script fast-forwards `origin/ios` before building.
  A web port left local URL-shortcut edits overlapping a remote Siri fix, so
  release stopped at that first step. Reconcile incoming commits before handing
  off a port: preserve local edits, fast-forward, and merge both the URL-context
  and Siri user-activity handlers in `SceneDelegate.swift`.

- 2026-10-25: Android offline playlist downloads take catalogue song ids, but
  mixed playlists include entries with `song: null`. Use `playlistSongIds`
  from `lib/playlistItems.ts` for both manual download and background sync.
  When porting web ZIP/download helpers, await Android's `saveFile` or
  `triggerDownload` so completion reflects the native write and failures surface.

- 2026-10-24: `GET /accounts/editor/proposals/` (My proposals) now returns
  paginated summaries (`count`, 50 per page by default, 200 max) without
  `proposed_data`/`original_snapshot`, only `changed_fields`. Editing a
  proposal from the list crashed the editor (`'name' in undefined`), and
  resubmit would have sent an empty proposal. Read data from
  `getProposal`/`withProposalData` in `lib/userApi.ts`; the admin queue
  still returns full rows.

- 2026-10-24: `terminal:check-coverage` follows calls by bare name across all
  of `lib/`, so a local helper called `run` inside `syncedLyrics.nudgeTarget`
  made it (and everything calling it) look like a request, because
  `compUploads`/`donorUploads` have a request-making `run`. Name local helpers
  in `lib/` so they don't share a name with a request function elsewhere.

- 2026-10-24: shared CLI uploads used the app's browser token lookup, so their
  XHR requests could be sent unsigned even after CLI login. Its file-backed
  localStorage now delegates `unreleased:authToken` to the CLI config/environment;
  keep that bridge when adding shared API clients. `npm test` checks uploads,
  comp replacement, lyrics, mixed playlists and live logs with isolated data.

- 2026-10-24: Library artist details silently stopped at 60 songs, and Play
  ignored the visible album/artist search results. Use the shared virtual song
  list for details and build collection playback from the active view's filtered,
  ordered results. Scale virtual card geometry with `appTextScale`, like song rows.

- 2026-10-23: Deployed lyrics job endpoints can reject JSON with HTTP 415 even
  though the local backend accepts it. Send server audio references as FormData
  through `apiRequest` with auth headers; let fetch set the multipart boundary.
  Keep the song/path reference so existing audio is not uploaded again.

- 2026-10-23: WRLD and terminal unmount cleanup must hand fullscreen to each
  other instead of exiting the native window. WRLD reads the current native
  fullscreen state on mount; terminal uses Electron's bridge, not just the
  browser Fullscreen API. Other destinations still exit fullscreen.
- 2026-10-23: Publishing raw scroll pixels rerendered virtual lists even when
  their rows stayed the same, and Tracker cards scanned every row on scroll.
  Use the shared range hooks in `useVirtualWindow`, including the binary-search
  variant for expanded cards. Keep ranges clamped when filtering shrinks a
  list. Playlist quick views use natural height, card transforms and one fade;
  don't restore per-frame height animation or nested row entrances.
- 2026-10-23: Remember queue is device-local and restores paused. Only the main
  renderer may save it; pop-outs hold incomplete queue mirrors. Keep embedded
  art/lyrics out of snapshots and save position separately. Audio loading emits
  zero-time events before metadata: preserve the restored position until the
  active slot can seek, including donor/session-edit files that resolve later.
- 2026-10-23: Tracker card row offsets include only the open detail sections.
  Keeping a closed section mounted for an exit would overflow the computed
  row height. Fade detail changes with `useContentMotion`; use
  `MotionDisclosure` for ordinary flow layouts. A sliding nav highlight must
  observe the natural-height content, not only its fixed-height scroller, to
  follow disclosures that finish closing after the parent render.
- 2026-10-22: internal tab changes need their own motion, but a mount animation
  on the tab body also plays inside the dialog/view's entrance. Use
  `useContentMotion` for changes after the first render; it fades without
  remounting content or shifting nested fixed menus. Keep notification/list
  containers mounted while empty so `useListMotion` can animate the first
  arrival and the last dismissal.
- 2026-10-21: `npm run electron:dev` quits at once while the installed app is
  running: both use the same userData folder and single-instance lock. To run or
  profile dev beside it, launch `electron . --user-data-dir=<scratch folder>
  --remote-debugging-port=9223` with a copy of `%APPDATA%\unreleased\Local Storage`
  in that folder (the dev seed then brings settings and sign-in over), and drive
  it over CDP. Delete the copy afterwards: it holds the auth token.
- 2026-10-21: WRLD's widgets are same-origin iframes, so they share the app
  window's main thread and compositor, and WRLD's own layout stays mounted under
  them with `display: none`. A per-frame paint in a widget (an opacity or
  gradient change without its own layer) re-rastered the card and its cover on
  every frame, and the hidden layout's lyric stages kept drawing. Keep per-frame
  changes on layers of their own, and stop work in boxes with no size.

- 2026-10-21: on the Linux VM, `unreleased-app/node_modules` is the Windows
  install, so `vite build` fails on missing `@rollup/rollup-linux-x64-gnu` and
  esbuild's Linux binary. Don't reinstall the shared folder: install both
  (matching versions) into a scratch folder and run the build with
  `NODE_PATH=<scratch>/node_modules ESBUILD_BINARY_PATH=<scratch>/node_modules/@esbuild/linux-x64/bin/esbuild`.
  Linux-side git also reports every CRLF file as changed; use
  `git -c core.autocrlf=true diff` to see real changes.
- 2026-10-21: WebAuthn can't run in the app's own window (file:// origin), and
  passkeys belong to `juicewrldapi.com`. `electron/passkey.js` runs the prompt in
  a separate window whose session serves `https://player.juicewrldapi.com/desktop-passkey/`
  locally. Electron 42 only does this safely on Windows (webauthn.dll); on
  macOS/Linux a PIN-protected security key crashes the main process
  (electron#54317, fixed from 43.x), so ceremonies are Windows-only there.
- 2026-10-21: the backend's "Mixed-source playlists" commit changed the playlist
  API without touching `docs/05-playlists.md`. When the backend docs and code
  disagree, read `library/views.py`, `serializers.py` and its tests, then
  update the doc. Playlist entries can now be songs, comp files, donor files or
  local files (`song` is null for files); go through `lib/playlistItems.ts`
  rather than reading `item.song` directly.
- 2026-10-21: a new backend module `accounts/comp_replace_views.py` was silently
  left out of `git status`: the backend `.gitignore` rule `comp_*` (meant for comp
  data folders) matches any file whose name starts with `comp_`. Name new backend
  source files so they don't start with `comp_`, or check `git check-ignore -v`.
- 2026-10-21: a Python script got `403` from `/songs/{id}/` because of the
  default `urllib` User-Agent. Send a browser-like User-Agent.
