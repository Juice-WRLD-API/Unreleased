#!/usr/bin/env node
// Proves every request the UI can make is reachable from the terminal.
//
// 1. Finds the exported functions in src/renderer/src/lib/*.ts that send a
//    request - directly (fetch, apiRequest, ...) or by calling another
//    function that does, followed to a fixpoint.
// 2. Reads which of them the terminal commands claim: each TermCommand lists
//    the functions it calls in `covers: ['module.function', ...]`
//    (src/renderer/src/lib/terminal/*.ts).
// 3. Anything neither covered nor listed in NOT_APPLICABLE below is reported.
//    The same goes for a bare fetch() in a component/hook/store, which the
//    terminal can't see until it is moved into a lib API function.
//
// Run with `npm run terminal:check-coverage`. Exits 1 on any gap.
// Flags: --list   print the covered functions too.

import { readdirSync, readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join, relative } from 'path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = join(root, 'src/renderer/src')
const LIB = join(SRC, 'lib')

// "module.function": why the terminal has no command for it. Keep this list
// short and honest - a reason should say what is reachable instead.
const NOT_APPLICABLE = {
  'androidUpdate.*': 'GitHub APK releases and native installer, not the site API',
  'fileSave.*': 'native download destination and blob transport; terminal get covers file requests',
  'mediaControl.readLocalArtworkBase64': 'local artwork bytes for Android media notifications',
  'carLibrary.startCarLibrarySync': 'background scheduler that keeps the Android Auto copy current; `androidauto sync` runs the same sync on demand',
  'apiFilesShared.triggerDownload': 'native save wrapper; terminal get covers the download request',
  'lazyViews.LibraryTab': 'lazy import of the on-device library, not an API operation',
  'requestLimiter.createRequestLimiter': 'no request: a queue that caps how many lookups run at once (its run helper shares a name with the upload modules\' run); callers make the requests',
  'bulkLookups.lookupInBulk': 'no request of its own: runs a list\'s session lookups a few at a time and waits when rate limited',
  'goneCovers.watchGoneCovers': 'runs by itself when a picked cover no longer loads; cover picks another one',
  'sessionEditsApi.replaceGoneSessionFile': 'runs by itself when the file a session plays was moved in Files; session-edits lists them',
  'requestLimiter.songLookups': 'no request: the shared six-at-a-time queue for song lookups; getSongsByIds makes the requests',
  'lazyViews.*': 'no request: the code-split page components (web only), matched by name; `open <view>` opens each one',
  'annotationAnchors.lyricLinesOf': 'no request: splits lyrics into lines (lyrics.parseLrc is counted as one by a false name match); annotations --lines prints them',
  'songWeb.songWebLayout': 'no request: lays the song web out in a worker and caches it in IndexedDB (indexedDB.open matches the open helper of the socket modules by a false name match); songweb reads the graph itself',
  // Studio's editor (docs/44-studio.md): its audio work happens in the view. The server calls are `studio`.
  'sessionMaker.*': "Studio's mixer and session browser: it reads session zips by byte range, decodes takes, renders the mix and keeps downloads on the device. Its listings are Files listings (ls, find), and `studio open` / `studio remaster` open the view",
  'remoteZip.*': 'byte-range reads of a session zip behind Studio; `get` downloads a whole zip',
  'vstPlugins.*': "the desktop app's installed VST3 plug-ins: IPC to the local plug-in host in main, never an API request (none on the web)",
  'nativeSession.*': "the desktop app's native mixer; the website never has it",
  'presenceApi.startPresence': "the tab's 30 s heartbeat loop; one heartbeat is `listening ping`",
  'presenceApi.useListeningCount': 'React hook over the same counts read as `listening <song>`',
  'wrldExpand.expandToWrld': 'animates navigation to WRLD from the player bar and makes no API request (open wrld)',
  'queueTools.clearQueueWithUndo': 'no request: the Clear button with its Undo note; queue clear empties the queue',
  'autoplay.startAutoplay': 'keeps the queue going with similar songs while the player runs; set autoplay switches it, and mix makes the same picks',
  'openMix.openMix': 'no request of its own: hands Start a mix to the main window or to startMix, which is the mix command',
  'deletePlaylists.*': 'the page side of deleting: asks first or offers an Undo around calls the terminal has as playlist rm, remove, add and move',
  'quickOpen.openQuickRef': 'no request: opens what was picked in quick open; pages, songs, albums and settings each have their own command',
  // Live sockets: the terminal can't hold a streaming screen open as a command.
  'heardleMatchApi.connectMatchSocket': 'live websocket; the REST queue calls are covered',
  // Same request as another function that is covered.
  'userApi.setPlaylistCoverBase64': 'same PATCH as uploadPlaylistCover (drag-drop path)',
  // Signing the desktop app in from the browser: one step of a sign-in, not something to run by itself.
  'userApi.createAppLoginCode': 'the website\'s half of the desktop app\'s browser sign-in, after AppLoginPrompt asked',
  'userApi.exchangeAppLogin': 'the app\'s half of the same sign-in',
  'appLogin.approveAppLogin': 'AppLoginPrompt\'s Continue button; only means anything while the app is waiting',
  'submitterStatsApi.useSubmitterStats': 'review cards pool their ids into getSubmitterStats (covered by submitter)',
  'submitterStatsApi.refreshSubmitterStats': 'refetches through getSubmitterStats after a review (covered by submitter)',
  'juicewrldApi.fetchFileText': 'the terminal file tools (ignored module terminalFiles) read with it: nano',
  'eraCoverFiles.findEraCoverFile': 'looks up an era cover with the same /files/list-all/ walk the terminal file tools make (ls, find); the path goes into a proposal as image_url',
  // Whole modules (`module.*`).
  'lastfm.*': 'Last.fm is a third-party service, not the site API',
  'gifApi.*': 'Tenor/Giphy are third-party services, not the site API',
  'coverImage.*': 'client-side image helpers over public cover URLs and third-party proxies',
  'cdnTunnel.*': 'peer/tunnel download transport used by file downloads (get)',
  'cdnWebrtc.*': 'peer download transport used by file downloads (get)',
  'donorUploads.*': 'upload queue wrapper around donorFilesApi.uploadDonorFile (donor up)',
  'compUploads.*': 'upload queue wrapper around the comp proposal upload (comp new)',
  'donorPlayback.*': 'caches donorFilesApi.fetchDonorFileBlob for the player (donor get)',
  'offlinePlayback.*': 'reads downloaded files back from IndexedDB for the player (offline add saves them)',
  'offlineStore.*': 'IndexedDB/Cache Storage behind offline downloads; its one request saves a cover image during offline add',
  'offlineDownloads.startOfflineDownloads': 'startup: reads the saved downloads back, then runs syncOfflinePlaylists (offline sync)',
  'desktopBridge.*': 'answers the desktop widgets with searchSongs, userApi.getFavorites/getPlaylist and /songs/?era=, all reachable (search, liked, playlist, find)',
  'donorImageCache.*': 'caches donorFilesApi.fetchDonorFileBlob (donor get)',
  'donorCoverArt.*': 'caches donorFilesApi.fetchDonorFileBlob (donor get)',
  'coverArtImages.*': 'caches coverArtApi.fetchCoverArtImage (coverart image)',
  'heardleMatchApi.*': 'live versus match runs over a websocket; the REST queue calls are covered by daily versus',
  'notificationSocket.*': 'live notification websocket, not a request/response call',
  'radioChatSocket.*': 'live 999 FM chat websocket; `fmchat say` posts through it',
  'versusSocket.*': 'live 1v1 match websocket for Wordle and HiLo; the queue is covered by `games versus` and the match plays on the Games page',
  'partySocket.startPartySocket': 'app startup: rejoins the party this device was in',
  'partySync.startPartySync': 'app startup: follows the party and sends what this player does; `party` covers the rest',
  'partySocket.sendPartyState': 'sent by partySync whenever a controller plays, pauses or seeks; `party` drives the player, not the socket',
  'partySocket.sendPartyQueue': 'sent by partySync whenever a controller’s up next changes; the queue commands drive the player, not the socket',
  'devicesSocket.startDevicesSocket': 'opened by deviceSync in the main window (signed in as the device only when connect-devices is on); `devices` shows what it connects',
  'devicesSocket.sendPresenceFrame': 'the main window\'s listening-now heartbeats over the devices socket; `listening` reads the same counts over HTTP',
  'devicesSocket.sendDeviceFrame': 'sent by deviceSync whenever the player changes; the player commands drive the player, not the socket',
  'deviceSync.startDeviceSync': 'app startup: connects this player with the account’s other devices',
  // Loaders and wrappers over endpoints that have their own command.
  'juicewrldApi.listFilesRecursive': 'wrapper over /files/browse (ls, tree, find)',
  'juicewrldApi.listSubtree': 'wrapper over /files/browse (ls, tree, find)',
  'juicewrldApi.searchFiles': 'wrapper over /files/browse (ls, tree, find)',
  'juicewrldApi.findSessionZips': 'wrapper over /files/browse (ls, tree, find)',
  'fileSearch.loadFileIndex': '/files/list-all index behind the Files search (shell `search`)',
  'fileSearch.runFileSearch': 'the Files search itself (shell `search`)',
  'juicewrldApi.loadAllSongs': 'bulk /songs/ load behind song, find and lookup',
  'juicewrldApi.matchLocalSongCover': 'client-side cover matching',
  'appVersion.useCommitStatus': 'React hook over the /changelog data',
  'commentsPanel.useCommentSummary': 'React hook over loadCommentSummary; comments post refreshes the same summary',
  'serviceStatus.startOutageMonitor': 'starts the background monitor in the main window; its /health/ check is `downtime retry`',
  'serviceStatus.noteApiResult': 'apiClient reports each request to the outage monitor; its /health/ check is `downtime retry`',
  'serviceStatus.noteIpBlocked': 'apiClient reports an IP-blocklist refusal to the outage monitor; `downtime retry` asks again',
  'clientZip.*': 'client-side zipping behind get',
  'exactSeekAudio.*': 're-reads a stream URL the Synced lyrics tool already plays, to decode it for exact seeking (get downloads the same file)',
  'compactGroups.*': 'tracker compact-view loaders over /songs and /versions (versions all, find)',
  'newsNotifications.checkForNewPosts': 'background poll; the request is fetchNews (news)',
  'lyricsJobWatch.*': 'background poll that notifies when a started job finishes; the request is getLyricsJob (lyricsgen show, lyricsgen wait)',
  'newsNotifications.mergeSubscriptionsFromProfile': 'applies the profile’s subscriptions locally (me, news subscribe)',
  'apiFilesShared.findSongByFilename': 'Files-tab lookup over /songs (find)',
  'donorPlaylistEntries.*': 'one-off move of old donor playlists, and keeping a re-tagged file’s playlist slots; the calls are getPlaylist/createPlaylist/addPlaylistEntry/reorderPlaylistItems (playlist)',
  'optimisticPlaylist.*':'optimistic UI wrappers over userApi.addToPlaylist/addPlaylistEntry/updatePlaylist (playlist add, playlist public)',
  'compFileChanges.proposeFileChanges': 'batch wrapper over createCompProposal (comp new)',
  'coverSuggestions.advanceRotatedCover': 'cover search over third-party catalogs, client-side rotation',
  'eras.loadEraFullNames': 'era name loader (era ls)',
  'fieldSuggestions.suggestFieldValues': 'autocomplete data derived from /songs (find)',
  'statsCatalog.*': 'catalog loaders behind stats',
  'heardle.*': 'pool loaders behind the practice game (heardle)',
  'tierlistSync.fullSync': 'syncs the tier list page’s local copy through a React hook; the same endpoints are reached by the tierlist command',
  'tierlistSync.pushChanges': 'as fullSync',
  'keptLists.orKept': 'keeps the song list in IndexedDB for outages, no request of its own',
  'keptLists.readKept': 'reads that copy',
  'keptLists.clearKeptLists': 'empties it (Settings, Clear cache)',
}

// Bare fetch() calls outside lib/ that are not calls to the app's API.
// "file substring": reason.
const STRAY_OK = {
  'components/DownloadAppView.tsx': 'GitHub releases, not the app API',
  'components/chat/AttachmentView.tsx': 'fetches an already-resolved media URL',
  'components/MediaLightbox.tsx': 'fetches an already-resolved media URL',
  'components/Player.tsx': '2-byte Range probe of the source already playing, not an endpoint',
  'components/ShareLyricsModal.tsx': 'comment only',
  'components/ApiFilesView.desktop.tsx': 'file download; terminal `get` covers it',
  'components/PlaylistsView.desktop.tsx': 'cover/image blob fetch, not an endpoint of its own',
  'components/PlaylistsView.mobile.tsx': 'cover/image blob fetch, not an endpoint of its own',
  'hooks/useEditorPageState.ts': 'cover proxy fetch for the editor',
  'components/chat/ForwardMessageModal.tsx': 'attachment bytes; chat attachment commands cover them',
  'components/chat/MessageItem.tsx': 'attachment bytes; chat attachment commands cover them',
}

// Modules that are the plumbing or are the terminal itself, not UI requests:
// the HTTP primitives, the chat key store (IndexedDB) and the terminal's own file tools.
const IGNORE_MODULES = new Set(['apiClient', 'chatKeyStore', 'terminalFiles', 'terminalFileTools'])

const PRIMITIVES = /\b(fetch|apiRequest|authedRequest|apiFetch|multipartRequest|sendXhr|writeVersions)\s*[(<]|new XMLHttpRequest|\bnew WebSocket\b|\brequest\s*[(<]/

const read = (p) => readFileSync(p, 'utf-8')
const libFiles = readdirSync(LIB).filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts') && !IGNORE_MODULES.has(f.replace(/\.ts$/, '')))

// ── 1. Request-making functions ─────────────────────────────────────────────
// Splits a file into { name, exported, body } for each top-level function or
// `const name = ...`. A declaration starts at column 0 and runs until the next
// one, which is robust to default params ({}), generics and return types that
// a brace-matching parser trips over.
function functionsOf(src) {
  const starts = []
  const decl = /^(export\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?\s+([A-Za-z0-9_]+)|(?:const|let)\s+([A-Za-z0-9_]+)\b)|^(?:export\s+)?(?:interface|type|class|enum|declare|import)\b/gm
  for (let m = decl.exec(src); m; m = decl.exec(src)) starts.push({ index: m.index, exported: !!m[1], name: m[2] ?? m[3] ?? null })
  const out = []
  starts.forEach((d, i) => {
    if (d.name) out.push({ name: d.name, exported: d.exported, body: src.slice(d.index, starts[i + 1]?.index ?? src.length) })
  })
  return out
}

const fns = new Map() // "file.name" -> { file, name, exported, body }
for (const f of libFiles) {
  const mod = f.replace(/\.ts$/, '')
  for (const fn of functionsOf(read(join(LIB, f)))) fns.set(`${mod}.${fn.name}`, { mod, ...fn })
}

// Array / Map / Set / string / Promise method names. A lib function that
// happens to share one is matched only where it's called bare.
const BUILTIN_METHODS = new Set([
  'push', 'pop', 'shift', 'unshift', 'get', 'set', 'has', 'add', 'delete', 'clear', 'map', 'filter', 'find',
  'some', 'every', 'forEach', 'includes', 'join', 'slice', 'splice', 'sort', 'keys', 'values', 'entries',
  'reduce', 'flat', 'flatMap', 'concat', 'indexOf', 'replace', 'split', 'trim', 'test', 'exec', 'then',
  'catch', 'finally', 'at', 'fill', 'reverse',
])
const requests = new Set()
for (const [key, fn] of fns) if (PRIMITIVES.test(fn.body.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''))) requests.add(key)
// Follow calls to functions already known to request, within the same file or
// by name across files, until nothing new turns up.
for (let grew = true; grew;) {
  grew = false
  for (const [key, fn] of fns) {
    if (requests.has(key)) continue
    const calls = [...requests].some((r) => {
      const [, name] = r.split('.')
      // A request function named like a built-in method (debugRecorder.push)
      // only counts as a bare call, or every \`list.push(\` would match it.
      const re = BUILTIN_METHODS.has(name) ? `(?<![.\\w])${name}\\s*[(<]` : `\\b${name}\\s*[(<]`
      return name !== fn.name && new RegExp(re).test(fn.body)
    })
    if (calls) { requests.add(key); grew = true }
  }
}
const exportedRequests = [...requests].filter((k) => fns.get(k).exported).sort()

// ── 2. What the terminal claims ─────────────────────────────────────────────
const termDir = join(LIB, 'terminal')
const covered = new Set()
const mods = new Set(libFiles.map((f) => f.replace(/\.ts$/, '')))
for (const f of readdirSync(termDir).filter((x) => x.endsWith('.ts'))) {
  for (const m of read(join(termDir, f)).matchAll(/'([A-Za-z0-9]+)\.([A-Za-z0-9_]+)'/g)) if (mods.has(m[1])) covered.add(`${m[1]}.${m[2]}`)
}

// ── 3. Report ────────────────────────────────────────────────────────────────
const gaps = exportedRequests.filter((k) => !covered.has(k) && !(k in NOT_APPLICABLE || `${k.split('.')[0]}.*` in NOT_APPLICABLE))
const stale = [...covered].filter((k) => !fns.has(k))

const strays = []
function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) { if (p !== LIB) walk(p); continue }
    if (!/\.(ts|tsx)$/.test(e.name) || p.startsWith(LIB + '\\') || p.startsWith(LIB + '/')) continue
    const rel = relative(SRC, p).replace(/\\/g, '/')
    if (rel.startsWith('components/docs/')) continue
    read(p).split('\n').forEach((line, n) => {
      if (/^\s*\/\//.test(line)) return
      if (/\bfetch\(|\bapiRequest\(|\bauthedRequest\(/.test(line) && !Object.keys(STRAY_OK).some((k) => rel.includes(k))) strays.push(`${rel}:${n + 1}  ${line.trim().slice(0, 100)}`)
    })
  }
}
walk(SRC)

const byMod = new Map()
for (const k of gaps) { const [m, n] = k.split('.'); byMod.set(m, [...(byMod.get(m) ?? []), n]) }

if (process.argv.includes('--list')) console.log(`covered:\n${[...covered].sort().map((k) => `  ${k}`).join('\n')}\n`)
console.log(`${exportedRequests.length - gaps.length} of ${exportedRequests.length} request functions are reachable from the terminal (${Object.keys(NOT_APPLICABLE).length} marked not applicable).`)
if (byMod.size) {
  console.log('\nNot yet reachable:')
  for (const [m, names] of [...byMod].sort((a, b) => b[1].length - a[1].length)) console.log(`  ${m} (${names.length}): ${names.join(', ')}`)
}
if (stale.length) console.log(`\ncovers: names that match no function (typo or renamed):\n${stale.map((k) => `  ${k}`).join('\n')}`)
if (strays.length) console.log(`\nRequests made outside lib/ (move them into a lib API function, or list them in STRAY_OK):\n${strays.map((s) => `  ${s}`).join('\n')}`)
process.exit(gaps.length || stale.length || strays.length ? 1 : 0)
