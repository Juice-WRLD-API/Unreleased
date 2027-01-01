const { app, BrowserWindow, shell, dialog, Menu, Tray, ipcMain, nativeImage, protocol, net, globalShortcut, screen, clipboard, session, powerMonitor, desktopCapturer } = require('electron')
const { autoUpdater } = require('electron-updater')
const { loadOfflineLibraryFile, setOnRestored, updateOfflineLibraryFile, createTrackHolds, pruneUnreferencedTracks } = require('./offlineLibrary')
const { createJsonFile } = require('./jsonFile')
const { findAudioFiles, unreachableTracks } = require('./libraryScan')
const { runsCode } = require('./runsCode')
const { writeId3 } = require('./id3File')
const { GLOBAL_SHORTCUT_IDS, isAccelerator } = require('./globalShortcuts')
const { nameTaken, uniqueDestPath, placeInLibrary } = require('./saveNames')
const miniPlayer = require('./miniPlayer')
const { spawn } = require('child_process')
const path = require('path')
const fs = require('fs')
const https = require('https')
const { pathToFileURL, fileURLToPath } = require('url')
const { Readable } = require('stream')
const discordRpc = require('./discordRpc')
const { configureRuntime, steadyFullscreen } = require('./platform')
const vstHost = require('./vstHost')
const { registerPasskeyIpc } = require('./passkey')
const { createDiscordBrowserLogin } = require('./discordLogin')
const { createWebsiteLogin } = require('./websiteLogin')
const { canRequestMicrophone, canCaptureSystemAudio, canUseFileSystem } = require('./microphonePermission')
const { createLaunchGate } = require('./launchUpdate')
const { createLite, litePath, asksForFull } = require('./liteVersion')
const { resolveTypedPath } = require('./localPaths')
const { isAlacContainerExt } = require('./alac')
const { createAlacPlayback, liveBody } = require('./alacPlayback')

// One playback cache for the process. A plain play uses ffmpeg if it is
// already installed; prepare-playback downloads it the first time a file
// actually needs ALAC and the binary is missing.
let alacPlaybackInstance
function alacPlayback() {
  if (!alacPlaybackInstance) {
    alacPlaybackInstance = createAlacPlayback({
      cacheDir: () => path.join(app.getPath('userData'), 'playback-cache'),
      ffmpegPath: () => resolveFfmpegPath(),
      downloadFfmpeg: async () => {
        await downloadTool('ffmpeg', () => {})
        return resolveFfmpegPath()
      },
    })
  }
  return alacPlaybackInstance
}

// Response() only accepts web ReadableStreams, not Node streams
const webStreamFromNode = (stream) => Readable.toWeb(stream)

const isSmokeTest = process.argv.includes('--smoke-test')
const isDev = (!app.isPackaged || process.env.NODE_ENV === 'development') && !isSmokeTest

// Must run before ready: Chromium reads Ozone/GPU switches while booting.
// Explicit --ozone-platform flags are preserved; see platform.js.
const runtimePlatform = configureRuntime(app)

// Dev runs (unpackaged, launched via `electron .`) must NOT share the
// packaged app's AppUserModelID — Windows uses this id to decide whether two
// processes/shortcuts are "the same app" for taskbar grouping, jump lists,
// and pinning. Sharing it let a stray dev run poison the shell's cached icon
// for the real installed app (dev's raw node_modules/electron/dist/electron.exe
// showing up in place of the installed Unreleased.exe).
if (process.platform === 'win32') app.setAppUserModelId(app.isPackaged ? 'Unreleased' : 'Unreleased.Dev')
Menu.setApplicationMenu(null)

// Only one instance may run at a time — launching a second copy (e.g. double-
// clicking the exe again, or a shortcut) just focuses the existing window
// instead of spinning up a competing process against the same userData files.
const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  // Not quit(): that lets the rest of this file run first, whenReady included,
  // and this copy then clears the running one's half-finished downloads and
  // takes over its log.
  app.exit(0)
}

// Dev mode loads the renderer from http://localhost:3018 (see electron:dev
// script), and Chromium blocks <audio>/<img>/<video> loading a `file://`
// resource from a non-file-origin page ("Not allowed to load local resource").
// A custom scheme sidesteps that restriction in both dev and the packaged
// (file://) build, and — with `stream: true` below — still supports Range
// requests so audio/video seeking works.
protocol.registerSchemesAsPrivileged([
  // bypassCSP dropped: the app's CSP (src/renderer/index.html) explicitly
  // allowlists local-media: in img-src/media-src, so nothing needs to bypass
  // it — and everything else loaded by the page stays governed by the policy.
  { scheme: 'local-media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
])

// ── Settings persistence ──────────────────────────────────────────────────────
const settingsPath = path.join(app.getPath('userData'), 'app-settings.json')
let appSettings = {
  downloadPath: app.getPath('downloads'),
  autoDownload: true,
  minimizeToTray: false,
  // 'taskbar' | 'tray' — where minimizing sends the window. 'tray' hides it to
  // the tray icon (Windows itself decides whether that icon sits in the
  // visible strip or the overflow — the user pins it via Taskbar settings).
  minimizeTo: 'taskbar',
  startupView: 'api-tracker',
  discordRpcEnabled: true,
  // What the "Listening to X" header in Discord's Rich Presence shows —
  // 'app' leaves it unset (falls back to the app's own registered name,
  // "Unreleased"), 'artist' shows the track's artist (or "Juice WRLD" when
  // none is known — radio/unmatched local files), 'song' shows the title.
  discordRpcLabel: 'artist',
  offlineLibraryPath: path.join(app.getPath('userData'), 'offline-audio'),
  // When on, opening the mini player hides every other window (main + other
  // pop-outs); they're restored when the mini player closes.
  miniPlayerHidesWindows: false,
  // Prompt "a song is still playing — quit?" when a close would fully exit the
  // app (not a minimize-to-tray) while audio is playing. Guards only the direct
  // window close (X button / Alt+F4); deliberate quits skip it (see
  // skipCloseConfirm + the before-quit handler).
  confirmCloseWhilePlaying: true,
  // When on, the main window's title (taskbar / alt-tab label) follows the
  // current track instead of staying "Unreleased".
  windowTitleNowPlaying: true,
  // Remember how big the user left each window (main + every pop-out) and
  // reopen it at that size. See the window-size persistence block below.
  rememberWindowSizes: true,
  // { [key]: { width, height, maximized? } } — key is 'main' or a pop-out view
  // name. Written by rememberSize(); wiped when rememberWindowSizes is turned
  // off so re-enabling starts from the built-in defaults again.
  windowSizes: {},
  // Set once the user allows microphone access for song recognition, so the
  // confirmation dialog isn't repeated on every Listen. Cancel is never stored.
  recognitionMicGranted: false,
  // Whether the mini player was left with its lyrics or queue open, so its
  // window is made the right size, and whether it has ever been opened (only
  // then is it got ready ahead of time, see prepareMiniPlayer).
  miniPlayerExpanded: true,
  miniPlayerUsed: false,
  // Settings > App > Fix black flashing (Windows, see steadyFullscreen in platform.js). Read at launch.
  steadyFullscreen: false,
  // Open the Lite version in place of this app (Windows, see liteVersion.js).
  liteVersion: false,
}
const isPlainObject = (data) => !!data && typeof data === 'object' && !Array.isArray(data)

// app-settings.json exists but is unreadable or damaged, so this run starts from
// the defaults: worth a trail once runLog exists (defined further down).
/** @type {Error | null} */
let settingsLoadError = null
let settingsLoaded = false
const settingsFile = createJsonFile(settingsPath, {
  empty: () => ({}),
  isValid: isPlainObject,
  space: 2,
  onError: (e, setAside) => {
    if (settingsLoaded) log('saveSettings error:', e.message)
    else settingsLoadError = setAside ? new Error(`${e.message} (kept as ${path.basename(setAside)})`) : e
  },
})
appSettings = { ...appSettings, ...settingsFile.readOrEmpty() }
settingsLoaded = true
// Migrate the removed 'notification' minimize mode (an always-pin-the-tray-icon
// experiment that Windows wouldn't reliably honor) down to plain 'tray'.
if (appSettings.minimizeTo === 'notification') appSettings.minimizeTo = 'tray'
// Must run before ready, like the switches above.
steadyFullscreen(app, appSettings.steadyFullscreen)

function saveSettings() {
  settingsFile.save(appSettings)
}

// ── Logging ───────────────────────────────────────────────────────────────────
const logFile = path.join(app.getPath('userData'), 'updater.log')
const MAX_LOG_BYTES = 2 * 1024 * 1024
function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.join(' ')}\n`
  try {
    const stat = fs.statSync(logFile, { throwIfNoEntry: false })
    if (stat && stat.size > MAX_LOG_BYTES) fs.writeFileSync(logFile, '')
    fs.appendFileSync(logFile, line)
  } catch {}
  if (isDev) console.log(...args)
}

// ── Launched mid-update ───────────────────────────────────────────────────────
// Quitting with an update pending hands off to the installer (silently for
// install-on-quit), which takes several seconds. Launching again inside that
// window started the OLD exe: it found the same cached update and prompted
// again, its quit spawned a second installer, and the next launch was killed a
// few seconds in by that installer's "close the running app" step. So the quit
// leaves this marker (see the 'quit' handler by the auto-updater events), and
// a launch that finds it while the installer is still running steps aside: it
// exits before showing anything and leaves a watcher that starts the app once
// the installer process is gone, i.e. on the new build.
const updateInstallingMarkerPath = path.join(app.getPath('userData'), 'update-installing')
// The version an update install just tried and failed to move us to, if the
// marker says so. Installs then show the installer's own window this session,
// and the launch doesn't install by itself (see updateBeforeLaunch).
let updateInstallDidNotTake = null

function handOffToRunningUpdateInstall() {
  let marker
  try { marker = JSON.parse(fs.readFileSync(updateInstallingMarkerPath, 'utf-8')) } catch { return false }
  const clear = () => { try { fs.rmSync(updateInstallingMarkerPath, { force: true }) } catch {} }
  // Already on the target build (install done), or a marker too old to be a
  // live install. Equality rather than "newer": leaving the beta installs a
  // lower version.
  if (!marker || !marker.installer || marker.version === app.getVersion() || !(Date.now() - marker.at < 10 * 60 * 1000)) {
    clear()
    return false
  }
  let pids = []
  try {
    const out = require('child_process').execFileSync('tasklist',
      ['/FI', `IMAGENAME eq ${path.basename(marker.installer)}`, '/FO', 'CSV', '/NH'],
      { encoding: 'utf8', windowsHide: true, timeout: 5000 })
    pids = out.split(/\r?\n/).map(l => l.match(/^"[^"]*","(\d+)"/)).filter(Boolean).map(m => m[1])
  } catch {}
  // No installer running: it finished without updating us or never started.
  // Carry on as a normal launch (which will offer the update again).
  if (!pids.length) {
    updateInstallDidNotTake = marker.version
    clear()
    return false
  }
  log(`Launched while the ${marker.version} installer is running (pid ${pids.join(',')}); relaunching when it finishes`)
  const exe = process.execPath.replace(/'/g, "''")
  try {
    spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command',
      `Wait-Process -Id ${pids.join(',')} -ErrorAction SilentlyContinue; Start-Process -FilePath '${exe}'`],
      { detached: true, stdio: 'ignore', windowsHide: true }).unref()
  } catch (e) {
    log('Relaunch watcher failed:', e.message)
  }
  return true
}

if (gotSingleInstanceLock && app.isPackaged && process.platform === 'win32' && handOffToRunningUpdateInstall()) {
  process.exit(0)
}

// ── Run / crash logging ─────────────────────────────────────────────────────
// A rolling log of the current run. At startup the previous run's log is kept
// as `previous-run.log` so that after a hang/crash (or a plain restart) we can
// still read what the app was doing right before it died — even when the app
// never showed an error. Renderer-side breadcrumbs are forwarded here over IPC
// (see 'run-log' handler + preload logRun), so a browser-side freeze like the
// tracker's "sort by name" full-library load leaves a trail too.
const runLogPath = path.join(app.getPath('userData'), 'current-run.log')
const prevRunLogPath = path.join(app.getPath('userData'), 'previous-run.log')
try {
  if (fs.existsSync(runLogPath)) fs.renameSync(runLogPath, prevRunLogPath)
} catch {}

function runLog(scope, ...args) {
  const msg = args
    .map((a) => (typeof a === 'string' ? a : (() => { try { return JSON.stringify(a) } catch { return String(a) } })()))
    .join(' ')
  const line = `[${new Date().toISOString()}] [${scope}] ${msg}\n`
  try { fs.appendFileSync(runLogPath, line) } catch {}
  if (isDev) console.log(`[${scope}]`, ...args)
}

if (settingsLoadError) {
  runLog('settings', 'app-settings.json unreadable, reverted to defaults:', settingsLoadError.message)
}

function memSnapshot() {
  try {
    const m = process.memoryUsage()
    const mb = (n) => Math.round(n / 1024 / 1024)
    return `rss=${mb(m.rss)}MB heapUsed=${mb(m.heapUsed)}MB`
  } catch { return '' }
}

runLog('main', `=== app start === v${app.getVersion?.() || '?'} pid=${process.pid} platform=${runtimePlatform.platform} display=${runtimePlatform.displayServer} ${memSnapshot()}`)

// Main-process crashes: log them (and to updater.log) before the app dies.
process.on('uncaughtException', (err) => {
  runLog('main', 'UNCAUGHT EXCEPTION:', err?.stack || String(err))
  log('Uncaught exception:', err?.stack || String(err))
})
process.on('unhandledRejection', (reason) => {
  runLog('main', 'UNHANDLED REJECTION:', (reason instanceof Error && reason.stack) || String(reason))
})

// ── Shared file download helper (used by force-update + offline library) ──────
// Writes to a `.part` temp file and renames into place only after the byte
// count checks out against Content-Length. Writing straight to `dest` meant a
// dropped connection could leave a truncated file that later passed the
// offline library's "already downloaded" existence check — or, on a
// re-download of a changed track, destroy the old good copy with partial data.
// `headers` go on the first request only: a redirect may leave the host, and
// the one caller that passes any (the beta build download) sends a secret.
// Aborting `signal` (Sync's pause) drops the request and its `.part` file.
function downloadFile(url, dest, onProgress, headers, signal) {
  const tmp = dest + '.part'
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Cancelled'))
    let req = null
    const onAbort = () => req?.destroy(new Error('Cancelled'))
    signal?.addEventListener('abort', onAbort, { once: true })
    const settle = (fn) => (value) => {
      signal?.removeEventListener('abort', onAbort)
      fn(value)
    }
    const ok = settle(resolve)
    const ko = settle(reject)
    function doGet(u, extra) {
      const opts = new URL(u)
      req = https.get({ hostname: opts.hostname, path: opts.pathname + opts.search, headers: { 'User-Agent': 'Unreleased-App', ...extra } }, (res) => {
        // Location may be relative.
        if (res.statusCode === 302 || res.statusCode === 301) { res.resume(); return doGet(new URL(res.headers.location || '', u).href, null) }
        if (res.statusCode !== 200) { res.resume(); return ko(new Error(`HTTP ${res.statusCode}`)) }
        const total = parseInt(res.headers['content-length'] || '0', 10)
        let received = 0
        const out = fs.createWriteStream(tmp)
        const fail = (err) => {
          out.destroy()
          try { fs.unlinkSync(tmp) } catch {}
          ko(err)
        }
        res.on('data', chunk => {
          received += chunk.length
          if (onProgress) onProgress(total > 0 ? Math.round(received / total * 100) : 0, received, total)
        })
        res.pipe(out)
        out.on('finish', () => {
          if (total > 0 && received !== total) return fail(new Error(`Truncated download: got ${received} of ${total} bytes`))
          try { fs.renameSync(tmp, dest) } catch (e) { return fail(e) }
          ok()
        })
        out.on('error', fail)
        res.on('error', fail)
        // An abort mid-body may surface on the request alone.
        req.on('error', fail)
      })
      req.on('error', ko)
      // Time with no data at all, not for the whole file.
      req.setTimeout(60000, () => req.destroy(new Error('Timed out')))
    }
    doGet(url, headers)
  })
}

// ── Auto-updater setup ────────────────────────────────────────────────────────
autoUpdater.logger = { info: log, warn: log, error: log, debug: () => {} }
autoUpdater.autoDownload = appSettings.autoDownload
autoUpdater.autoInstallOnAppQuit = true

// Startup-only checking meant a user who left the app running (or asleep on a
// laptop) for days never saw an update until their next full relaunch. These
// two flags let the periodic/resume checks below skip themselves when a check
// is already in flight or a downloaded update is already sitting there
// waiting on "Restart now" — re-checking in either case just wastes a request.
let updateCheckInProgress = false
let updateDownloadedPending = false
// { version, installer } of the downloaded update, for the update-installing
// marker written on quit (see handOffToRunningUpdateInstall).
let pendingUpdate = null
const UPDATE_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000

async function runUpdateCheck(reason) {
  if (isDev || updateCheckInProgress || updateDownloadedPending) return
  log(`Checking for updates (${reason})...`)
  updateCheckInProgress = true
  try {
    // A beta user checks the gated beta list first; only when it has nothing
    // newer does the normal stable check run.
    if (await checkBetaUpdate()) return
    if (process.platform === 'darwin') await checkMacUpdate()
    else await autoUpdater.checkForUpdatesAndNotify()
  } catch (err) {
    log('checkForUpdates error:', err.message)
  } finally {
    updateCheckInProgress = false
  }
}
// Beta channel — gated server-side by juicewrldapi.com, not by anything
// baked into this app (see build/fetch-releases.ps1 for the full endpoint
// contract). The marker file holds the *validated code itself*, used as a
// bearer credential on every update check, not just a yes/no flag. It's
// dropped by the Windows installer's options page (build/installer.nsh) on
// a valid code, or by the beta-join handler below when joined from Settings.
const BETA_API_BASE = 'https://juicewrldapi.com/beta'
const betaMarkerPath = path.join(app.getPath('userData'), 'beta-access')

function readBetaCode() {
  try { return fs.readFileSync(betaMarkerPath, 'utf-8').trim() || null } catch { return null }
}

// Stable feed's GitHub repo — see scripts/python/release.py, which publishes
// every stable release here.
const UPDATE_REPO = { owner: 'Juice-WRLD-API', repo: 'Unreleased' }

// electron-updater always follows the stable (GitHub) feed. Betas are not a
// feed at all: with a code on disk, a check lists /beta/versions, and if the
// newest build there is higher than this one the installer is downloaded and
// run ourselves (checkBetaUpdate). Join/leave just changes which code, if any,
// that check uses, so it takes effect immediately.
let activeBetaCode = null
function applyUpdateFeed(code) {
  activeBetaCode = code || null
  const { owner, repo } = UPDATE_REPO
  autoUpdater.setFeedURL({ provider: 'github', owner, repo })
  autoUpdater.requestHeaders = null
  autoUpdater.allowPrerelease = false
}

// Semver precedence (what the beta versions use): major.minor.patch first, then
// a version with no pre-release part outranks one with it, then the dot-
// separated pre-release identifiers compare numerically when both are numbers.
function compareVersions(a, b) {
  const parse = (v) => {
    const s = String(v).replace(/^v/i, '')
    const dash = s.indexOf('-')
    const core = dash < 0 ? s : s.slice(0, dash)
    const pre = dash < 0 ? '' : s.slice(dash + 1)
    return { nums: core.split('.').map(n => parseInt(n, 10) || 0), pre: pre ? pre.split('.') : [] }
  }
  const x = parse(a), y = parse(b)
  for (let i = 0; i < 3; i++) {
    const d = (x.nums[i] || 0) - (y.nums[i] || 0)
    if (d) return d < 0 ? -1 : 1
  }
  if (!x.pre.length || !y.pre.length) return x.pre.length === y.pre.length ? 0 : x.pre.length ? -1 : 1
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i]
    if (p === undefined) return -1
    if (q === undefined) return 1
    const pn = /^\d+$/.test(p), qn = /^\d+$/.test(q)
    if (pn && qn) { const d = Number(p) - Number(q); if (d) return d < 0 ? -1 : 1 }
    else if (pn !== qn) return pn ? -1 : 1
    else if (p !== q) return p < q ? -1 : 1
  }
  return 0
}

function fetchBetaVersions(code) {
  return new Promise((resolve, reject) => {
    const req = https.get(`${BETA_API_BASE}/versions`, {
      headers: { 'User-Agent': 'Unreleased-App', 'X-Beta-Code': code }, timeout: 15000,
    }, (res) => {
      let data = ''
      res.on('data', d => { data += d })
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`))
        // The site's SPA answers unknown paths with an HTML page at 200, so a
        // missing endpoint shows up here as a parse failure, not a status.
        try {
          const list = JSON.parse(data)
          if (!Array.isArray(list)) throw new Error('not a list')
          resolve(list)
        } catch { reject(new Error('unexpected response')) }
      })
      res.on('error', reject)
    })
    req.on('timeout', () => req.destroy(new Error('timed out')))
    req.on('error', reject)
  })
}

// The installer a beta check downloaded, waiting to be run (see
// installUpdateAndRestart). Null when the pending update came from the stable feed.
let betaInstallerPath = null

// Looks for a build newer than this one in the beta list and, if there is one,
// downloads and installs it. Returns true when it took over the update (so the
// stable check is skipped), false when there is nothing newer, no code, or the
// list couldn't be had — a revoked code or an unreachable backend just means
// "no beta update" and the stable check carries on. Windows only: the beta
// builds are NSIS installers. `force` ignores the auto-download setting.
async function checkBetaUpdate({ force = false } = {}) {
  const code = activeBetaCode
  if (!code || process.platform !== 'win32') return false
  let list
  try {
    list = await fetchBetaVersions(code)
  } catch (err) {
    log('Beta version check failed:', err.message)
    return false
  }
  const newest = list.map(v => v && v.version).filter(Boolean).sort(compareVersions).pop()
  if (!newest || compareVersions(newest, app.getVersion()) <= 0) return false

  log('Newer beta available:', newest)
  launchGate?.progress()
  broadcastToWindows('update-status', { type: 'available', version: newest })
  if (!appSettings.autoDownload && !force) return true

  const dest = path.join(app.getPath('temp'), `Unreleased-Setup-${newest}.exe`)
  try {
    broadcastToWindows('update-status', { type: 'downloading', percent: 0, version: newest })
    await downloadFile(
      `${BETA_API_BASE}/download?version=${encodeURIComponent(newest)}`, dest,
      (percent) => {
        launchGate?.progress()
        broadcastToWindows('update-status', { type: 'downloading', percent, version: newest })
      },
      { 'X-Beta-Code': code },
    )
  } catch (err) {
    log('Beta download failed:', err.message)
    broadcastToWindows('update-status', { type: 'error', message: `Beta download failed: ${err.message}` })
    return true
  }

  betaInstallerPath = dest
  updateDownloadedPending = true
  pendingUpdate = { version: newest, installer: dest }
  log('Beta installer ready:', dest)
  broadcastToWindows('update-status', { type: 'downloaded', version: newest })

  // Same rules as a stable download: at launch, before the app is open,
  // install straight away (see updateBeforeLaunch). Once it is open, never
  // restart without asking: a background download can finish well after the
  // user has started listening.
  if (launchGate?.active) {
    launchGate.install()
    return true
  }
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: 'Update ready',
    message: `Unreleased ${newest} (beta) has been downloaded.`,
    detail: 'Restart the app to apply the update.',
    buttons: ['Restart now', 'Later'],
    defaultId: 0,
  })
  if (response === 0) installUpdateAndRestart()
  return true
}

// macOS: electron-updater can't update this app. Its MacUpdater only installs
// from a .zip (the release has DMGs only), and Squirrel.Mac refuses any update
// for an unsigned app, which this is until there's a Developer ID. So on Mac
// the check is ours: compare the latest GitHub release, download the DMG for
// this Mac's chip, and open it for the user to drag into Applications.
// The DMG the last check downloaded, for installUpdateAndRestart.
let macDmgPath = null

function fetchLatestRelease() {
  const { owner, repo } = UPDATE_REPO
  return new Promise((resolve, reject) => {
    const get = (url, redirects) => {
      const req = https.get(url, {
        headers: { 'User-Agent': 'Unreleased-App', 'Accept': 'application/vnd.github+json' }, timeout: 15000,
      }, (res) => {
        // A renamed repo answers with its new address, which may be relative.
        if (res.statusCode === 301 || res.statusCode === 302) {
          res.resume()
          if (!redirects) return reject(new Error('Too many redirects'))
          try { return get(new URL(res.headers.location || '', url).href, redirects - 1) } catch (e) { return reject(e) }
        }
        // A 403 (rate limit) still returns parseable JSON, with no `assets` in it.
        if (res.statusCode !== 200) { res.resume(); return reject(new Error(`GitHub API HTTP ${res.statusCode}`)) }
        let data = ''
        res.on('data', d => { data += d })
        res.on('end', () => { try { resolve(JSON.parse(data)) } catch (e) { reject(e) } })
        // A connection dropped halfway gives an error here and no 'end'.
        res.on('error', reject)
      })
      req.on('error', reject)
      req.on('timeout', () => req.destroy(new Error('GitHub API timed out')))
    }
    get(`https://api.github.com/repos/${owner}/${repo}/releases/latest`, 3)
  })
}

// The release names them Unreleased-<v>-arm64.dmg and Unreleased-<v>.dmg (x64).
// An Intel build running under Rosetta on Apple silicon gets the arm64 one.
function macDmgAsset(assets) {
  const arm = process.arch === 'arm64' || app.runningUnderARM64Translation
  const dmgs = (assets || []).filter(a => a.name.endsWith('.dmg'))
  return dmgs.find(a => /-arm64\.dmg$/.test(a.name) === arm) || null
}

// `force` ignores the auto-download setting.
async function checkMacUpdate({ force = false } = {}) {
  broadcastToWindows('update-status', { type: 'checking' })
  const release = await fetchLatestRelease()
  const version = String(release.tag_name).replace(/^v/, '')
  if (compareVersions(version, app.getVersion()) <= 0) {
    log('Up to date:', app.getVersion())
    broadcastToWindows('update-status', { type: 'not-available', version })
    return
  }
  log('Update available:', version)
  broadcastToWindows('update-status', { type: 'available', version })
  if (!appSettings.autoDownload && !force) return

  const asset = macDmgAsset(release.assets)
  if (!asset) throw new Error(`No ${process.arch} DMG in release ${release.tag_name}`)
  const dest = path.join(app.getPath('temp'), asset.name)
  log('Downloading update:', asset.name)
  broadcastToWindows('update-status', { type: 'downloading', percent: 0, version })
  await downloadFile(asset.browser_download_url, dest,
    (percent) => broadcastToWindows('update-status', { type: 'downloading', percent, version }))

  macDmgPath = dest
  updateDownloadedPending = true
  pendingUpdate = { version, installer: dest }
  log('Update downloaded:', dest)
  broadcastToWindows('update-status', { type: 'downloaded', version })

  /** @type {Electron.MessageBoxOptions} */
  const opts = {
    type: 'info',
    title: 'Update ready',
    message: `Unreleased ${version} has been downloaded.`,
    detail: 'Install opens the download and closes the app. Drag Unreleased into Applications to replace this version, then open it again.',
    buttons: ['Install', 'Later'],
    defaultId: 0,
  }
  const { response } = mainWindow && !mainWindow.isDestroyed()
    ? await dialog.showMessageBox(mainWindow, opts)
    : await dialog.showMessageBox(opts)
  if (response === 0) installUpdateAndRestart()
}

const initialBetaCode = readBetaCode()
applyUpdateFeed(initialBetaCode)
if (initialBetaCode) log('Beta access marker present — checking the gated beta list for updates')

// On Windows, BrowserWindow/Tray icons are loaded by native code that can't
// read files packed inside app.asar — it silently falls back to Electron's
// default icon (only the taskbar/alt-tab icon is affected; the .exe's own
// PE resource icon, used by File Explorer and shortcuts, is unaffected).
// So when packaged, load icon.ico from the extraResources copy sitting next
// to app.asar instead of the one bundled inside it.
const iconPath = process.platform === 'linux'
  ? path.join(__dirname, '..', 'resources', 'icon-512.png')
  : app.isPackaged
    ? path.join(process.resourcesPath, 'icon.ico')
    : path.join(__dirname, 'icon.ico')
const preloadPath = path.join(__dirname, 'preload.js')

let mainWindow = null
/** Shown for the first time, so it may be brought forward. */
let mainWindowReady = false
// URL of the document the main window actually loaded. The router's pushState
// rewrites getURL() (file:///C:/tracker in a packaged build), and did-navigate
// does not fire for in-page changes, so this still names the real document.
let mainDocumentUrl = ''
// Desktop (electron/desktop): the light round the screens and the desktop widgets, Windows only.
let desktop = null
let tray = null
let isQuitting = false
// When the main window's page last crashed and was loaded again.
let lastRendererCrash = 0
// Deliberate/programmatic quits (tray "Quit", restart, update install, OS
// shutdown) all route through app.quit() → 'before-quit', which sets this
// before any window 'close' fires. A direct window close (X button, Alt+F4)
// does not, so that's the only path the "song still playing" prompt guards.
let skipCloseConfirm = false

// ── Floating pop-out windows ──────────────────────────────────────────────────
// Each entry is a second frameless BrowserWindow booting the same renderer
// bundle with ?float=<view> (+ any params, e.g. songId) — the renderer sees
// that param and mounts just that one view (see src/renderer/src/FloatApp.tsx)
// instead of the full app. One window per view: reopening focuses the existing
// one and hands it the new params over 'float-params' (so "Info" on a second
// song swaps the open info window's content rather than stacking windows).
// Store state is mirrored between windows by the 'window-sync' relay below.
const FLOAT_SIZES = {
  settings:      { width: 1080, height: 800, minWidth: 600, minHeight: 480 },
  'song-info':   { width: 540,  height: 760, minWidth: 420, minHeight: 480 },
  editor:        { width: 1000, height: 760, minWidth: 700, minHeight: 520 },
  // Wider than the API editor: the local tag editor carries more field cards
  // (credits/numbers/details/lyrics). 1200 clears Tailwind's lg breakpoint
  // (1024px) so the art rail sits beside the fields instead of stacking above
  // them, and fits the body's max-w-6xl (1152px) plus its px-6 padding.
  'local-editor': { width: 1200, height: 860, minWidth: 700, minHeight: 520 },
  // The control bar alone; with the lyrics or the queue above it the window is
  // taller (miniSize, and 'mini-player-set-expanded' below).
  'mini-player': { width: 480,  height: miniPlayer.COMPACT_HEIGHT, minWidth: 420, minHeight: miniPlayer.COMPACT_HEIGHT },
  // The panel fills the window (tabs on top, body scrolls), so it only
  // needs room for the tab row across and one tab's worth down.
  equalizer:     { width: 420,  height: 560, minWidth: 380, minHeight: 400 },
  // Fits the convert dialog's max-w-md body (format grid + bitrate + options)
  // without scrolling; content scrolls if the user shrinks it.
  convert:       { width: 460,  height: 660, minWidth: 380, minHeight: 440 },
  // The staff profile: proposals, comp files, reports, admin. Every one of
  // those tabs is a master-detail split (a ~18rem list column plus a detail
  // pane), so it needs real width — below ~760 the detail pane stops being
  // usable and the tab strip starts scrolling.
  profile:       { width: 1180, height: 820, minWidth: 760, minHeight: 560 },
  // A VST3 plug-in's parameters as sliders (vstHost.js). One window per plug-in.
  'plugin-controls': { width: 400, height: 640, minWidth: 320, minHeight: 280 },
  // The admin console's queues are the same master-detail splits as the
  // profile's, so the same sizing applies.
  admin:         { width: 1180, height: 820, minWidth: 760, minHeight: 560 },
}
// Window titles for the pop-outs. Every window boots the same renderer bundle,
// whose <title> is "unreleased", so without these each pop-out would be an
// indistinguishable "unreleased" entry in the taskbar / alt-tab list. The
// windows are frameless, so this is the only place the name shows.
const FLOAT_TITLES = {
  settings:       'Settings',
  'song-info':    'Song Info',
  editor:         'Song Editor',
  'local-editor': 'Tag Editor',
  'mini-player':  'Mini Player',
  equalizer:      'Equalizer',
  convert:        'Convert Format',
  profile:        'Profile',
  'plugin-controls': 'Plug-in Controls',
  admin:          'Admin',
}
function floatTitle(view, params) {
  const name = typeof params?.title === 'string' && params.title ? params.title : FLOAT_TITLES[view]
  return `${name || 'Unreleased'} — Unreleased`
}

// Extra per-view BrowserWindow options on top of FLOAT_SIZES. The mini
// player floats above other apps by default (its pin button toggles this).
// `alwaysOnTop` here only gets it topmost from the first paint — the level is
// upgraded to 'screen-saver' on ready-to-show (see applyAlwaysOnTop).
const FLOAT_OPTIONS = {
  'mini-player': { alwaysOnTop: true, maximizable: false, fullscreenable: false },
}
const floatWindows = new Map()

// ── Always-on-top (mini player pin) ──────────────────────────────────────────
// A bare setAlwaysOnTop(true) uses the 'floating' level, which loses to plenty
// of other windows — most visibly apps running borderless fullscreen, i.e.
// games. 'screen-saver' is the highest level Electron exposes and is what
// actually keeps the mini player visible over one.
function applyAlwaysOnTop(win, on) {
  if (!win || win.isDestroyed()) return
  // Electron's named z-order levels are implemented on Windows/macOS only.
  // Linux window managers/compositors own the exact stacking policy.
  if (process.platform === 'linux') win.setAlwaysOnTop(on)
  else win.setAlwaysOnTop(on, 'screen-saver')
  // macOS: ride along onto other apps' fullscreen Spaces instead of staying
  // stuck to the desktop the mini player was opened on. skipTransformProcessType
  // avoids the dock-icon flicker the call otherwise causes.
  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(on, { visibleOnFullScreen: true, skipTransformProcessType: true })
  }
}

// Windows keeps topmost windows in their own z-order band, ordered by when
// each was last raised — so a game going fullscreen (or any other topmost
// app activating) can land ABOVE an already-topmost mini player. That's the
// "pin randomly stops working" case: the flag is still set, the window just
// isn't at the front of the band anymore. Re-asserting it puts it back.
//
// Only runs while pinned, visible and unfocused — a focused window is already
// on top, and re-asserting then would be pure churn.
const TOP_REASSERT_MS = 10000
let miniTopKeeper = null

function startTopKeeper(win) {
  stopTopKeeper()
  // Re-adding a window to the topmost z-order band is a Windows workaround.
  // Repeating it on Linux can cause focus/flicker issues and cannot override a
  // Wayland compositor's security policy anyway.
  if (process.platform !== 'win32') return
  miniTopKeeper = setInterval(() => {
    if (!win || win.isDestroyed()) { stopTopKeeper(); return }
    if (!win.isAlwaysOnTop() || !win.isVisible() || win.isMinimized() || win.isFocused()) return
    // Toggle off→on rather than re-applying 'screen-saver': setting the level
    // it already has is a no-op internally, and it's the re-add that actually
    // moves the window to the front of the topmost band.
    win.setAlwaysOnTop(false)
    applyAlwaysOnTop(win, true)
  }, TOP_REASSERT_MS)
}

function stopTopKeeper() {
  if (miniTopKeeper) { clearInterval(miniTopKeeper); miniTopKeeper = null }
}

// Renderer-supplied params ride the URL / float-params events — keep them to
// plain string/number/boolean values.
function sanitizeFloatParams(params) {
  const out = {}
  if (params && typeof params === 'object') {
    for (const [k, v] of Object.entries(params)) {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[k] = String(v)
    }
  }
  return out
}

// ── Window size persistence (setting: rememberWindowSizes) ────────────────────
// Only the SIZE is remembered, not the position: pop-outs still get centered
// on the active display (below), so a window can't reopen off-screen or on a
// monitor that has since been unplugged. The mini player is the exception
// (rememberMiniPlace): it is put somewhere out of the way and belongs there.
function clamp(n, min, max) { return Math.max(min, Math.min(max, n)) }

// Saved size for `key`, clamped to the window's own minimums and to the work
// area it's about to open on. Returns null when the feature is off or nothing
// has been recorded yet, in which case callers fall back to the defaults.
function savedWindowSize(key, base, workArea) {
  if (!appSettings.rememberWindowSizes) return null
  const s = appSettings.windowSizes?.[key]
  if (!s || typeof s !== 'object') return null
  const size = {}
  if (Number.isFinite(s.width)) size.width = clamp(Math.round(s.width), base.minWidth || 0, workArea.width)
  if (Number.isFinite(s.height)) size.height = clamp(Math.round(s.height), base.minHeight || 0, workArea.height)
  return Object.keys(size).length ? size : null
}

// Record `win`'s size under `key` as the user resizes it. Debounced so a drag
// doesn't write the settings file on every frame, and flushed on close so the
// final size always lands.
function rememberSize(win, key) {
  let timer = null
  const record = () => {
    if (win.isDestroyed() || !appSettings.rememberWindowSizes) return
    // A minimized window reports junk bounds on some platforms, and
    // getNormalBounds() ignores the maximized/fullscreen frame so un-maximizing
    // returns to the size the user actually picked.
    if (win.isMinimized()) return
    const { width, height } = win.getNormalBounds()
    if (!appSettings.windowSizes || typeof appSettings.windowSizes !== 'object') appSettings.windowSizes = {}
    appSettings.windowSizes[key] = { width, height, ...(key === 'main' ? { maximized: win.isMaximized() } : {}) }
    saveSettings()
  }
  const schedule = () => { clearTimeout(timer); timer = setTimeout(record, 400) }
  win.on('resize', schedule)
  win.on('maximize', schedule)
  win.on('unmaximize', schedule)
  win.on('close', () => { clearTimeout(timer); record() })
}

// The mini player's place: its width, its height with something open above the
// bar, and where the bar stands. The bar's bottom edge is kept, not the
// window's top, as that is what stays put when the lyrics open and close.
function rememberMiniPlace(win) {
  let timer = null
  const record = () => {
    if (win.isDestroyed() || !miniWanted || win.isMinimized() || !appSettings.rememberWindowSizes) return
    const { x, y, width, height } = win.getNormalBounds()
    if (!appSettings.windowSizes || typeof appSettings.windowSizes !== 'object') appSettings.windowSizes = {}
    const before = appSettings.windowSizes['mini-player']
    const open = height >= miniPlayer.EXPANDED_MIN_HEIGHT
    appSettings.windowSizes['mini-player'] = {
      width, expandedHeight: open ? height : before?.expandedHeight,
      // Wayland doesn't say where a window is.
      ...(runtimePlatform.nativeWayland ? {} : { x, bottom: y + height }),
    }
    saveSettings()
  }
  const schedule = () => { clearTimeout(timer); timer = setTimeout(record, 400) }
  win.on('resize', schedule)
  win.on('move', schedule)
  win.on('close', () => { clearTimeout(timer); record() })
}

/** What the mini player was last left at, or null when sizes aren't remembered. */
function miniSaved() {
  return appSettings.rememberWindowSizes ? appSettings.windowSizes?.['mini-player'] ?? null : null
}

/** The size its window is made at. */
function miniSize() {
  // Native Wayland does not permit reliable app-driven resizing after a
  // surface is mapped, so there it always has the taller size and the
  // renderer keeps something open in it.
  const open = runtimePlatform.nativeWayland || appSettings.miniPlayerExpanded !== false
  return open
    ? { height: miniPlayer.expandedHeight(miniSaved()), minHeight: miniPlayer.EXPANDED_MIN_HEIGHT }
    : { height: miniPlayer.COMPACT_HEIGHT, minHeight: miniPlayer.COMPACT_HEIGHT, maxHeight: miniPlayer.COMPACT_HEIGHT }
}

// A new BrowserWindow with no x/y lands centered on the PRIMARY display, so a
// pop-out opened while the app sits on a second monitor would jump to the main
// screen. Center it on whichever display currently holds the app instead —
// preferring the focused window (the pop-out could be opened from another
// pop-out), falling back to the main window. Also resolves the window's size,
// since centering depends on it.
function floatBounds(view) {
  const isMini = view === 'mini-player'
  const base = isMini ? { ...FLOAT_SIZES[view], ...miniSize() } : FLOAT_SIZES[view]
  if (runtimePlatform.nativeWayland) {
    // Wayland deliberately hides global coordinates and lets the compositor
    // place new surfaces. Supplying X/Y would be ignored and can trigger GTK
    // warnings, so only restore a size that fits the primary work area.
    const { workArea } = screen.getPrimaryDisplay()
    const { width, height } = { ...base, ...savedWindowSize(view, base, workArea) }
    return { width, height }
  }
  const saved = isMini ? miniSaved() : null
  if (Number.isFinite(saved?.x) && Number.isFinite(saved?.bottom)) {
    const width = Math.max(Number.isFinite(saved.width) ? Math.round(saved.width) : base.width, base.minWidth)
    const bounds = { x: Math.round(saved.x), y: Math.round(saved.bottom) - base.height, width, height: base.height }
    return miniPlayer.keepOn(bounds, screen.getDisplayMatching(bounds).workArea)
  }
  const ref = BrowserWindow.getFocusedWindow() || mainWindow
  const { workArea } = ref && !ref.isDestroyed()
    ? screen.getDisplayMatching(ref.getBounds())
    : screen.getPrimaryDisplay()
  const { width, height } = { ...base, ...savedWindowSize(view, base, workArea) }
  return {
    width, height,
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: Math.round(workArea.y + (workArea.height - height) / 2),
  }
}

// ── The mini player's window is kept ──────────────────────────────────────────
// Making a window means starting a process and loading the whole app in it: a
// quarter of a second on a quiet machine, seconds on a busy one. So closing the
// mini player only hides its window, and someone who uses it has one made ahead
// of time, a little after launch. `miniWanted` is whether it is open as far as
// anyone else can tell, `miniReady` whether its page has loaded.
let miniWanted = false
let miniReady = false
const MINI_PREPARE_AFTER_MS = 12000

function revealMiniPlayer(win) {
  if (win.isMinimized()) win.restore()
  // The display it was on may be gone since.
  if (!runtimePlatform.nativeWayland && !win.isVisible()) {
    const bounds = win.getBounds()
    const kept = miniPlayer.keepOn(bounds, screen.getDisplayMatching(bounds).workArea)
    if (kept.x !== bounds.x || kept.y !== bounds.y || kept.height !== bounds.height || kept.width !== bounds.width) win.setBounds(kept)
  }
  win.webContents.send('mini-player-shown', true)
  win.show()
  // Upgrade from the constructor's default 'floating' level to the one that
  // actually clears fullscreen games, and start holding it there. Unpinned, it
  // stays so for as long as the window is kept.
  if (win.isAlwaysOnTop()) {
    applyAlwaysOnTop(win, true)
    startTopKeeper(win)
  }
  // Hide the other windows only once the mini player is actually on screen,
  // so there's never a moment with no visible window.
  if (appSettings.miniPlayerHidesWindows) hideWindowsForMiniPlayer()
  if (!appSettings.miniPlayerUsed) { appSettings.miniPlayerUsed = true; saveSettings() }
}

// On hiding, and when its window really goes.
function miniPlayerPutAway() {
  miniWanted = false
  stopTopKeeper()
  broadcastFloatWindows()
  // Always restore on close (even if the setting was turned off meanwhile) so
  // hidden windows can never be stranded.
  restoreWindowsAfterMiniPlayer()
}

function prepareMiniPlayer() {
  setTimeout(() => {
    if (isQuitting || !mainWindow || mainWindow.isDestroyed() || floatWindows.has('mini-player')) return
    if (!appSettings.miniPlayerUsed && !appSettings.windowSizes?.['mini-player']) return
    // It takes 130 to 180 MB, which a small machine has better uses for.
    if (require('os').totalmem() < 7.5 * 1024 ** 3) return
    createFloatWindow('mini-player', undefined, undefined, { hidden: true })
  }, MINI_PREPARE_AFTER_MS)
}

// `id` lets a view have several windows (one per plug-in); returns the window.
// `hidden` makes the mini player's without showing it.
function createFloatWindow(view, params, id, { hidden = false } = {}) {
  const slot = id ? `${view}:${id}` : view
  const isMini = view === 'mini-player'
  if (isMini && !hidden) miniWanted = true
  const query = {
    float: view,
    ...sanitizeFloatParams(params),
    ...(hidden ? { hidden: 'true' } : {}),
    ...(runtimePlatform.nativeWayland && view === 'mini-player' ? { fixedHeight: 'true' } : {}),
  }
  const existing = floatWindows.get(slot)
  if (existing && !existing.isDestroyed()) {
    if (isMini) {
      // Still loading, it shows itself once it's ready.
      if (miniReady) revealMiniPlayer(existing)
      broadcastFloatWindows()
      return existing
    }
    if (existing.isMinimized()) existing.restore()
    existing.show()
    existing.focus()
    existing.webContents.send('float-params', query)
    return existing
  }
  const win = new BrowserWindow({
    ...FLOAT_SIZES[view],
    ...(isMini ? miniSize() : {}),
    ...floatBounds(view),
    ...(FLOAT_OPTIONS[view] || {}),
    title: floatTitle(view, params),
    backgroundColor: '#0a0a0a', icon: iconPath, frame: false,
    webPreferences: {
      nodeIntegration: false, contextIsolation: true, webSecurity: true, preload: preloadPath,
    },
    show: false,
  })
  // The shared bundle's <title> would otherwise overwrite the title above the
  // moment the page loads.
  win.on('page-title-updated', (e) => e.preventDefault())
  if (isMini) rememberMiniPlace(win)
  else rememberSize(win, view)
  floatWindows.set(slot, win)
  broadcastFloatWindows()
  win.once('ready-to-show', () => {
    if (isMini) {
      miniReady = true
      if (miniWanted) revealMiniPlayer(win)
      return
    }
    win.show()
    win.focus()
  })
  if (isMini) {
    win.on('close', (e) => {
      // With the main window gone or the app on its way out it really closes.
      if (isQuitting || !mainWindow || mainWindow.isDestroyed()) return
      e.preventDefault()
      win.webContents.send('mini-player-shown', false)
      win.hide()
      miniPlayerPutAway()
    })
    // A window whose page died would be kept, and shown blank, for good.
    win.webContents.on('render-process-gone', () => { if (!win.isDestroyed()) win.destroy() })
  }
  win.on('closed', () => {
    if (floatWindows.get(slot) === win) floatWindows.delete(slot)
    if (isMini) {
      miniReady = false
      miniPlayerPutAway()
    } else {
      broadcastFloatWindows()
    }
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    safeOpenExternal(url)
    return { action: 'deny' }
  })
  guardNavigation(win)
  if (isDev) {
    win.loadURL(`http://localhost:3018/?${new URLSearchParams(query)}`)
  } else {
    win.loadFile(path.join(__dirname, '../dist/index.html'), { query })
  }
  return win
}

// Each takes itself off the list as it closes; the mini player's stays on it, hidden.
function closeAllFloatWindows() {
  for (const win of [...floatWindows.values()]) {
    if (!win.isDestroyed()) win.close()
  }
}

// Which pop-outs are currently open, pushed to every window. Lets a renderer
// avoid rendering an in-app copy of a view that's already popped out (the
// equalizer panel) and route its button to the existing window instead.
function openFloatViews() {
  return [...floatWindows.entries()].filter(([view, w]) => !w.isDestroyed() && (view !== 'mini-player' || miniWanted)).map(([view]) => view)
}

function broadcastFloatWindows() {
  broadcastToWindows('float-windows', openFloatViews())
}

// ── Mini-player "solo" mode (setting: miniPlayerHidesWindows) ─────────────────
// When enabled, opening the mini player hides every other currently-visible
// window (the main window + any other pop-outs), leaving just the compact bar;
// closing the mini player brings them back. Only windows that were actually
// visible are remembered, so a window the user had already hidden (e.g. to the
// tray) isn't force-revealed on restore.
let miniPlayerHiddenWindows = []

// The main window and the pop-outs: the windows running the app's own renderer.
// Desktop's lights and widgets, the updating window and the passkey/login
// windows are not among them.
function appWindows() {
  return [mainWindow, ...floatWindows.values()].filter((w) => !!w && !w.isDestroyed())
}

// Adds to the list rather than starting it afresh: reopening the mini player
// while it's open would otherwise forget the windows it already hid.
function hideWindowsForMiniPlayer() {
  const mini = floatWindows.get('mini-player')
  for (const win of appWindows()) {
    if (win === mini || !win.isVisible()) continue
    if (!miniPlayerHiddenWindows.includes(win)) miniPlayerHiddenWindows.push(win)
    win.hide()
  }
}

function restoreWindowsAfterMiniPlayer() {
  for (const win of miniPlayerHiddenWindows) {
    if (win && !win.isDestroyed()) win.show()
  }
  miniPlayerHiddenWindows = []
}

// Send to every window (main + floats). Used for events any window might be
// showing UI for — e.g. update-status feeds the Settings header, which can
// live in a pop-out.
function broadcastToWindows(channel, payload) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload)
  }
}

// ── Tray ──────────────────────────────────────────────────────────────────────
// Playback state mirrored from the renderer (via 'tray-playback-state') so the
// tray menu can show now-playing info and offer media controls. The renderer
// owns the actual audio element; tray buttons just send commands back to it.
let trayPlayback = { hasTrack: false, isPlaying: false, title: '', artist: '', liked: false }

function sendTrayCommand(cmd) {
  mainWindow?.webContents.send('tray-command', cmd)
}

// Like / previous / play-pause / next under the taskbar preview (Windows).
const thumbar = require('./thumbar').createThumbar({ getWindow: () => mainWindow, send: sendTrayCommand, log })

// The taskbar icon's right-click entries (Windows).
const jumpList = require('./jumpList')
/** Asked for by the launch itself: waits until the player is there to answer. */
let launchTask = jumpList.taskFrom(process.argv)

function setJumpList() {
  // A dev copy would offer entries that start a bare electron.exe.
  if (process.platform !== 'win32' || !app.isPackaged) return
  try { app.setUserTasks(jumpList.userTasks(process.execPath)) } catch (e) { log('Jump list failed:', e.message) }
}

function runTask(name) {
  if (name === 'mini-player') { createFloatWindow('mini-player'); return }
  if (name === 'quick-open') showMainWindow()
  sendTrayCommand(name)
}

function buildTrayMenu() {
  // `hasTrack` gates the controls (false during FM radio, matching the in-app
  // buttons), but the now-playing label follows `title` so FM still shows
  // what's on air.
  const { hasTrack, isPlaying, title, artist, liked } = trayPlayback
  const nowPlaying = title
    ? `${title}${artist ? ` — ${artist}` : ''}`
    : 'Nothing playing'
  return Menu.buildFromTemplate([
    { label: nowPlaying.length > 60 ? nowPlaying.slice(0, 57) + '…' : nowPlaying, enabled: false },
    { type: 'separator' },
    { label: isPlaying ? 'Pause' : 'Play', enabled: hasTrack, click: () => sendTrayCommand('play-pause') },
    { label: 'Next track', enabled: hasTrack, click: () => sendTrayCommand('next') },
    { label: 'Previous track', enabled: hasTrack, click: () => sendTrayCommand('previous') },
    { label: liked ? 'Unlike song' : 'Like song', enabled: hasTrack, click: () => sendTrayCommand('toggle-like') },
    { type: 'separator' },
    { label: 'Open Unreleased', click: () => showMainWindow() },
    { label: 'Search…', click: () => runTask('quick-open') },
    { label: 'Open mini player', click: () => createFloatWindow('mini-player') },
    ...desktopTrayItems(),
    { label: 'Quit', click: () => { isQuitting = true; app.quit() } },
  ])
}

// The tray's Desktop menu: the light, how it moves, each widget, and the desk cleared - as Settings > Desktop has them.
/** @returns {Electron.MenuItemConstructorOptions[]} */
function desktopTrayItems() {
  const d = desktop?.settings
  if (!desktop || !d) return []
  /** @returns {Electron.MenuItemConstructorOptions} */
  const motion = (value, label) => ({ label, type: 'radio', checked: d.light.motion === value, click: () => desktop.set({ light: { motion: value } }) })
  return [{
    label: 'Desktop',
    submenu: [
      { label: 'Screen-edge light', type: 'checkbox', checked: !!d.light.isOn, click: (item) => desktop.set({ light: { isOn: item.checked } }) },
      { label: 'Motion', submenu: [motion('flow', 'Flow'), motion('music', 'Music Sync'), motion('still', 'Still')] },
      { type: 'separator' },
      { label: 'Desktop player', type: 'checkbox', checked: !!d.player.isOn, click: (item) => desktop.set({ player: { isOn: item.checked } }) },
      { label: 'Desktop playlist', type: 'checkbox', checked: !!d.playlist.isOn, click: (item) => desktop.set({ playlist: { isOn: item.checked } }) },
      { label: 'Desktop clock', type: 'checkbox', checked: !!d.clock.isOn, click: (item) => desktop.set({ clock: { isOn: item.checked } }) },
      { type: 'separator' },
      { label: desktop.isClear ? 'Bring everything back' : 'Clear the desk', click: () => desktop.toggleClear() },
      { label: 'Visualizer on the cleared desk', type: 'checkbox', checked: d.clear?.visualizer !== false, click: (item) => desktop.set({ clear: { visualizer: item.checked } }) },
    ],
  }]
}

function startDesktop() {
  if (desktop || process.platform !== 'win32' || !mainWindow) return
  try {
    desktop = require('./desktop').createDesktop({
      isDev,
      devUrl: 'http://localhost:3018',
      distDir: path.join(__dirname, '../dist'),
      getMainWindow: () => mainWindow,
      showMainWindow,
      log,
      onChange: () => updateTray(),
    })
  } catch (e) {
    log('Desktop failed to start:', e.message)
    desktop = null
  }
}

function showMainWindow() {
  if (!mainWindow) {
    // On macOS the app outlives its window: open a new one.
    if (process.platform === 'darwin' && !isQuitting && !launchGate) createWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function hideWindowToTray() {
  mainWindow?.hide()
}

function updateTray() {
  if (!tray) return
  const { isPlaying, title, artist } = trayPlayback
  tray.setToolTip(title
    ? `Unreleased — ${isPlaying ? 'Playing' : 'Paused'}: ${title}${artist ? ` — ${artist}` : ''}`
    : 'Unreleased')
  tray.setContextMenu(buildTrayMenu())
}

function createTray() {
  try {
    tray = new Tray(iconPath)
    updateTray()
    tray.on('click', () => showMainWindow())
    // Windows only, but harmless elsewhere: double-click also restores.
    tray.on('double-click', () => showMainWindow())
  } catch (e) {
    log('Tray creation failed:', e.message)
  }
}

ipcMain.on('tray-playback-state', (_, state) => {
  if (!state || typeof state !== 'object') return
  trayPlayback = {
    hasTrack: !!state.hasTrack,
    isPlaying: !!state.isPlaying,
    title: typeof state.title === 'string' ? state.title : '',
    artist: typeof state.artist === 'string' ? state.artist : '',
    liked: !!state.liked,
  }
  updateTray()
  if (launchTask) {
    const task = launchTask
    launchTask = null
    runTask(task)
  }
  thumbar.update(trayPlayback)
  updateMainWindowTitle()
})

// The main window's taskbar / alt-tab label. With `windowTitleNowPlaying` on
// (the default) it follows the current track; otherwise — and whenever nothing
// is loaded — it falls back to the plain app name.
function updateMainWindowTitle() {
  if (!mainWindow || mainWindow.isDestroyed()) return
  // Follows `title` rather than `hasTrack` for the same reason the tray's
  // now-playing label does: during FM radio `hasTrack` is false (it gates the
  // transport controls) but there is still a track name worth showing.
  const { title, artist } = trayPlayback
  mainWindow.setTitle(appSettings.windowTitleNowPlaying !== false && title
    ? `${title}${artist ? ` — ${artist}` : ''} • Unreleased`
    : 'Unreleased')
}

// Only these schemes make sense to hand off to the OS's default handler —
// blocks a compromised renderer (or a malicious link in fetched content) from
// using shell.openExternal to launch e.g. a file:// path or a custom
// protocol some other installed app registered.
function isSafeExternalUrl(url) {
  try {
    const scheme = new URL(url).protocol
    return scheme === 'https:' || scheme === 'http:' || scheme === 'mailto:'
  } catch {
    return false
  }
}
function safeOpenExternal(url) {
  if (isSafeExternalUrl(url)) shell.openExternal(url)
}

// Blocks in-place navigation away from the app's own bundle (index.html /
// the Vite dev server) on every window — without this, a compromised
// renderer (or content it loads) could navigate the whole window to an
// attacker origin, which then inherits this window's preload bridge.
// Opening a *new* window for an external link is setWindowOpenHandler's job,
// not this one's.
// Compared parsed, not by prefix: "file://" also matched file://host/share
// paths, and "http://localhost:3018" matched http://localhost:3018.evil.test.
function isAppNavigation(url) {
  try {
    const u = new URL(url)
    return isDev ? u.origin === 'http://localhost:3018' : u.protocol === 'file:' && u.host === ''
  } catch {
    return false
  }
}
function guardNavigation(win) {
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAppNavigation(url)) event.preventDefault()
  })
  // Electron shows no "Leave?" question of its own: a page that asks to stay
  // simply never closed, and quitting did nothing. The one page that asks is a
  // new API key's (ApiKeys.tsx).
  win.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: ['Close anyway', 'Stay'],
      defaultId: 1,
      cancelId: 1,
      message: 'Your new API key is still on screen.',
      detail: "It can't be shown again after this closes.",
    })
    if (choice === 0) { event.preventDefault(); return }
    isQuitting = false
    skipCloseConfirm = false
  })
}

// electron:dev serves the renderer from http://localhost:3018, so its
// localStorage (login token, prefs) is a different origin bucket from the
// installed app's file:// one, even though both share this userData folder.
// On each dev launch, read the installed app's file:// localStorage through a
// hidden scriptless window and hand it to the first dev window's preload
// ('dev-storage-seed'), which mirrors it in before the app boots. One-way:
// the installed app's storage is never written. UNRELEASED_DEV_SEED=0 opts out.
let devStorageSeed = null
let devStorageSeedReady = Promise.resolve()

function readInstalledLocalStorage() {
  const probePath = path.join(app.getPath('temp'), 'unreleased-dev-storage-probe.html')
  const probe = new BrowserWindow({
    show: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
  })
  let late = false
  const read = (async () => {
    fs.writeFileSync(probePath, '<!doctype html><title>probe</title>')
    await probe.loadFile(probePath)
    const entries = await probe.webContents.executeJavaScript('Object.entries(localStorage)')
    // Too late for the first window: handing it to whichever page loads next
    // (a reload after Save, a pop-out) would wipe what was set since.
    if (late) { runLog('dev-seed', 'skipped: the installed app took over 5 s to read'); return }
    if (entries.length) devStorageSeed = entries
    runLog('dev-seed', `copied ${entries.length} localStorage keys from the installed app`)
  })()
  // Never hold the dev window hostage to the probe.
  const timeout = new Promise((resolve) => setTimeout(() => { late = true; resolve() }, 5000))
  return Promise.race([read, timeout])
    .catch((err) => runLog('dev-seed', `skipped: ${err.message}`))
    .finally(() => { if (!probe.isDestroyed()) probe.destroy() })
}

ipcMain.on('dev-storage-seed', (event) => {
  event.returnValue = devStorageSeed
  devStorageSeed = null
})

// ── Window creation ───────────────────────────────────────────────────────────
function createWindow() {
  const mainDefaults = { width: 1280, height: 800, minWidth: 960, minHeight: 600 }
  const { workArea } = screen.getPrimaryDisplay()
  mainWindow = new BrowserWindow({
    ...mainDefaults,
    ...savedWindowSize('main', mainDefaults, workArea),
    title: 'Unreleased',
    backgroundColor: '#0a0a0a', icon: iconPath, frame: false,
    webPreferences: {
      nodeIntegration: false, contextIsolation: true, webSecurity: true, preload: preloadPath,
      // Read by preload.js: the page to open on.
      additionalArguments: [`--start-view=${appSettings.startupView}`],
    },
    show: false,
  })

  if (isSmokeTest) {
    const timeout = setTimeout(() => {
      console.error(`[smoke] timed out on ${runtimePlatform.displayServer}`)
      app.exit(1)
    }, 20000)
    mainWindow.webContents.once('did-fail-load', (_event, code, description, _url, isMainFrame) => {
      if (!isMainFrame) return
      clearTimeout(timeout)
      console.error(`[smoke] renderer failed on ${runtimePlatform.displayServer}: ${code} ${description}`)
      app.exit(1)
    })
    mainWindow.webContents.once('did-finish-load', async () => {
      try {
        // A loaded HTML file is not enough: wait for React to mount a child in
        // #root so CI also catches renderer bootstrap failures.
        await new Promise((resolve) => setTimeout(resolve, 250))
        const mounted = await mainWindow.webContents.executeJavaScript(
          "Boolean(document.querySelector('#root')?.firstElementChild)",
          true,
        )
        if (!mounted) throw new Error('React did not mount into #root')
        clearTimeout(timeout)
        console.log(`[smoke] renderer mounted on ${runtimePlatform.platform}/${runtimePlatform.displayServer}`)
        app.exit(0)
      } catch (error) {
        clearTimeout(timeout)
        console.error(`[smoke] renderer bootstrap failed on ${runtimePlatform.displayServer}: ${error.message}`)
        app.exit(1)
      }
    })
  }

  // The renderer's <title> would otherwise clobber the now-playing title.
  mainWindow.on('page-title-updated', (e) => e.preventDefault())

  rememberSize(mainWindow, 'main')
  thumbar.attach(mainWindow)

  mainWindow.once('ready-to-show', () => {
    // Maximize before showing so the window doesn't visibly snap open at its
    // restored size first.
    if (appSettings.rememberWindowSizes && appSettings.windowSizes?.main?.maximized) mainWindow.maximize()
    mainWindow.show()
    mainWindowReady = true
    updateMainWindowTitle()
  })

  // Renderer crash / freeze diagnostics. `render-process-gone` fires when the
  // renderer dies (crash, OOM-kill) even though the main process — and thus the
  // app window frame — may survive; `unresponsive` fires when the renderer is
  // frozen (e.g. a synchronous blowup like sorting/rendering a huge list), which
  // is the classic "nearly crashed my PC" hang. Both land in the run log.
  mainWindow.webContents.on('render-process-gone', (_, details) => {
    runLog('renderer', `PROCESS GONE reason=${details.reason} exitCode=${details.exitCode}`)
    if (isQuitting || details.reason === 'clean-exit') return
    // The window would stay up, dead. A page that dies again at once is left
    // alone rather than reloaded in a loop.
    if (Date.now() - lastRendererCrash < 30000) return
    lastRendererCrash = Date.now()
    mainWindow?.webContents.reload()
  })
  mainWindow.webContents.on('unresponsive', () => {
    runLog('renderer', `UNRESPONSIVE (renderer frozen) ${memSnapshot()}`)
  })
  mainWindow.webContents.on('responsive', () => {
    runLog('renderer', 'responsive again')
  })

  mainWindow.on('close', (e) => {
    // Minimize-to-tray close: hide instead of quitting. The app (and playback)
    // keeps running, so there's nothing to confirm.
    if (!isQuitting && appSettings.minimizeToTray && tray) {
      e.preventDefault()
      mainWindow.hide()
      return
    }
    // Otherwise the window is really closing and the app will exit — which stops
    // playback. If a song is playing, confirm first. macOS keeps running after a
    // window close (window-all-closed doesn't quit there), so nothing is
    // interrupted and there's no prompt; deliberate quits skip it too.
    if (
      !skipCloseConfirm &&
      process.platform !== 'darwin' &&
      appSettings.confirmCloseWhilePlaying &&
      trayPlayback.isPlaying
    ) {
      e.preventDefault()
      dialog.showMessageBox(mainWindow, {
        type: 'question',
        buttons: ['Quit', 'Cancel'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
        title: 'Quit Unreleased?',
        message: 'A song is still playing.',
        detail: 'Quit anyway? Playback will stop.',
        checkboxLabel: "Don't ask me again",
        checkboxChecked: false,
      }).then(({ response, checkboxChecked }) => {
        if (checkboxChecked) {
          appSettings.confirmCloseWhilePlaying = false
          saveSettings()
        }
        if (response === 0) {
          // Confirmed — re-issue the close, this time past the guard.
          skipCloseConfirm = true
          mainWindow?.close()
        } else {
          // Cancelled — drop back to the normal state so a later close still
          // honors the minimize-to-tray setting instead of force-quitting.
          isQuitting = false
        }
      })
    }
  })

  // The titlebar button goes through the 'minimize-window' IPC handler, but
  // the window can also be minimized natively (Win+Down, clicking the taskbar
  // preview, shake gestures) — catch those too so "minimize to tray" holds no
  // matter how the minimize happened. preventDefault stops the native
  // minimize where supported; where it doesn't, hiding a minimized window
  // still works, and showMainWindow() restores from either state.
  mainWindow.on('minimize', (e) => {
    if (appSettings.minimizeTo === 'tray' && tray) {
      e.preventDefault()
      hideWindowToTray()
    }
  })

  // Pop-outs can't outlive the main window — leaving one open would keep the
  // app running headless (window-all-closed never fires) with handlers still
  // pointed at a destroyed mainWindow.
  mainWindow.on('closed', () => {
    // The desktop's windows can't outlive the main window either: they'd keep the app running with nothing to drive them.
    desktop?.dispose()
    desktop = null
    mainWindow = null
    mainWindowReady = false
    closeAllFloatWindows()
  })

  if (isDev) {
    const win = mainWindow
    devStorageSeedReady.then(() => { if (!win.isDestroyed()) win.loadURL('http://localhost:3018') })
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    safeOpenExternal(url)
    return { action: 'deny' }
  })
  guardNavigation(mainWindow)
  mainDocumentUrl = ''
  mainWindow.webContents.on('did-navigate', (_event, url) => { mainDocumentUrl = url })

  // Frameless windows don't get the browser's native F11-toggles-fullscreen
  // behavior for free — wire it up so it behaves like users expect.
  mainWindow.webContents.on('before-input-event', (_, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      mainWindow.setFullScreen(!mainWindow.isFullScreen())
    }
  })

  // Let the renderer react when fullscreen is entered/exited by any means
  // (F11 above, OS window-manager gestures, etc.) so UI like the WRLD tab's
  // fullscreen toggle button can stay in sync instead of just tracking its
  // own click state.
  mainWindow.on('enter-full-screen', () => mainWindow.webContents.send('fullscreen-changed', true))
  mainWindow.on('leave-full-screen', () => mainWindow.webContents.send('fullscreen-changed', false))

  // The session outlives the window, and macOS makes a new main window on
  // activate: listen once.
  const downloads = mainWindow.webContents.session
  if (!downloads.listeners('will-download').includes(trackDownload)) downloads.on('will-download', trackDownload)
}

// Where the running downloads are going. A file only appears once its first
// bytes arrive, so two started together would otherwise pick the same name.
const downloadPathsInUse = new Set()

// Track file downloads via session
/** @param {Electron.Event} _event @param {Electron.DownloadItem} item */
function trackDownload(_event, item) {
  const savePath = uniqueDestPath(appSettings.downloadPath, item.getFilename(), downloadPathsInUse)
  // The name it's saved under, which is also what tells two rows apart in the
  // Download Manager.
  const filename = path.basename(savePath)
  downloadPathsInUse.add(savePath)
  item.setSavePath(savePath)

  // The window can be destroyed while a download is still running (quit
  // during a transfer) — sending on destroyed webContents throws in main.
  const send = (channel, payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload)
  }

  send('download-started', {
    filename,
    savePath,
    total: item.getTotalBytes(),
  })

  let resumes = 0
  item.on('updated', (_, state) => {
    if (state === 'interrupted') {
      // No 'done' comes for a download that could still be resumed, so without
      // this it sat at its last percentage for good.
      if (item.canResume() && resumes < 3) {
        setTimeout(() => { if (item.getState() === 'interrupted') item.resume() }, 2000 * ++resumes)
      } else item.cancel()
    } else if (state === 'progressing') {
      const total = item.getTotalBytes()
      send('download-progress', {
        filename,
        received: item.getReceivedBytes(),
        total,
        percent: total > 0 ? Math.round((item.getReceivedBytes() / total) * 100) : 0,
      })
    }
  })

  item.once('done', (_, state) => {
    downloadPathsInUse.delete(savePath)
    send('download-done', {
      filename,
      state,
      savePath: item.getSavePath(),
    })
  })
}

// ── IPC: window controls ──────────────────────────────────────────────────────

ipcMain.handle('force-update', async () => {
  const https = require('https')
  log('Force update requested')

  // A beta user's newest build can be a beta the stable GitHub lookup below
  // would never see.
  if (await checkBetaUpdate({ force: true })) return

  // Linux: hand off to electron-updater. Its AppImageUpdater replaces the
  // installed AppImage in place on quitAndInstall — the manual flow below
  // would just run the freshly downloaded AppImage once from temp and leave
  // the installed copy outdated (unlike Windows, where the downloaded .exe
  // is an installer). Status updates and the restart dialog come from the
  // shared autoUpdater event handlers at the bottom of this file.
  if (process.platform === 'darwin') {
    try {
      return await checkMacUpdate({ force: true })
    } catch (err) {
      log('Force update error:', err.message)
      broadcastToWindows('update-status', { type: 'error', message: err.message })
      throw err
    }
  }
  if (process.platform === 'linux') {
    try {
      const result = await autoUpdater.checkForUpdates()
      if (result?.downloadPromise) await result.downloadPromise
      else if (result?.updateInfo && result.updateInfo.version !== app.getVersion()) await autoUpdater.downloadUpdate()
      return
    } catch (err) {
      log('Force update error:', err.message)
      broadcastToWindows('update-status', { type: 'error', message: err.message })
      throw err
    }
  }


  try {
    broadcastToWindows('update-status', { type: 'checking' })
    const release = await fetchLatestRelease()
    // Mac and Linux returned above, so this is the Windows installer.
    const asset = release.assets.find(a => a.name.endsWith('.exe'))
    if (!asset) throw new Error('No installer found in latest release')

    const tmpPath = path.join(app.getPath('temp'), asset.name)
    log('Force-downloading installer:', asset.name, 'to', tmpPath)
    broadcastToWindows('update-status', { type: 'downloading', percent: 0, version: release.tag_name.replace(/^v/, '') })

    await downloadFile(asset.browser_download_url, tmpPath, (percent) => {
      broadcastToWindows('update-status', { type: 'downloading', percent, version: release.tag_name.replace(/^v/, '') })
    })

    log('Force update installer ready:', tmpPath)
    broadcastToWindows('update-status', { type: 'downloaded', version: release.tag_name.replace(/^v/, '') })

    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'info',
      buttons: ['Restart & Install', 'Later'],
      defaultId: 0,
      title: 'Update ready',
      message: `Version ${release.tag_name} is ready to install.`,
      detail: 'The app will restart and reinstall.',
    })
    if (response === 0) {
      shell.openPath(tmpPath)
      app.quit()
    }
  } catch (err) {
    log('Force update error:', err.message)
    broadcastToWindows('update-status', { type: 'error', message: err.message })
    throw err
  }
})

ipcMain.handle('check-for-updates', async () => {
  log('Manual update check triggered')
  if (await checkBetaUpdate()) return
  if (process.platform === 'darwin') {
    try {
      return await checkMacUpdate()
    } catch (err) {
      broadcastToWindows('update-status', { type: 'error', message: err.message })
      throw err
    }
  }
  // Not returned: its result holds a promise, which can't cross IPC, and the
  // caller then never hears back.
  await autoUpdater.checkForUpdatesAndNotify()
})
ipcMain.handle('install-update', () => {
  log('Manual install-update triggered')
  installUpdateAndRestart()
})
ipcMain.handle('minimize-window', () => {
  if (appSettings.minimizeTo === 'tray' && tray) {
    hideWindowToTray()
  } else {
    mainWindow?.minimize()
  }
})
ipcMain.handle('maximize-window', () => {
  if (mainWindow?.isMaximized()) mainWindow.unmaximize()
  else mainWindow?.maximize()
})
ipcMain.handle('close-window', () => {
  if (!appSettings.minimizeToTray || !tray) isQuitting = true
  mainWindow?.close()
})
// Full app restart (backs the "restart app" shortcut). relaunch() queues a
// fresh instance to spawn once this one exits; isQuitting bypasses the
// minimize-to-tray-on-close guard so exit() actually terminates.
ipcMain.handle('relaunch-app', () => {
  isQuitting = true
  app.relaunch()
  app.exit(0)
})
ipcMain.handle('is-maximized', () => mainWindow?.isMaximized() ?? false)
ipcMain.handle('set-fullscreen', (_, value) => mainWindow?.setFullScreen(!!value))
ipcMain.handle('is-fullscreen', () => mainWindow?.isFullScreen() ?? false)
ipcMain.handle('get-runtime-platform', () => runtimePlatform)
// Toggles DevTools on whichever window asked (main or a pop-out), not always
// mainWindow — lets a float window's own Diagnostics/hotkey inspect itself.
ipcMain.handle('toggle-devtools', (event) => event.sender.toggleDevTools())

// ── IPC: floating pop-out windows ─────────────────────────────────────────────
ipcMain.handle('open-float-window', (_, view, params) => {
  if (Object.prototype.hasOwnProperty.call(FLOAT_SIZES, view)) createFloatWindow(view, params)
})

// Closes every pop-out (mini player, settings, editor, …) but leaves the main
// window alone — backs the "close all pop-out windows" shortcut.
ipcMain.handle('close-float-windows', () => closeAllFloatWindows())

// Boot-time read of what's already open (the broadcast only covers changes).
ipcMain.handle('get-float-windows', () => openFloatViews())

// Open/focus-vs-close toggle for a single-content pop-out (currently just
// Settings) — clicking its launcher icon again should close the window
// instead of just refocusing it. Distinct from open-float-window, which
// always focuses/retargets an existing window (the right behavior for
// e.g. the song editor, where reclicking "Edit" on another song should
// swap its content rather than close it).
ipcMain.handle('toggle-float-window', (_, view, params) => {
  if (openFloatViews().includes(view)) { floatWindows.get(view)?.close(); return { open: false } }
  if (Object.prototype.hasOwnProperty.call(FLOAT_SIZES, view)) createFloatWindow(view, params)
  return { open: true }
})

// ── OS-global shortcuts ──────────────────────────────────────────────────────
// The renderer owns which accelerators map to which action; main just registers
// them and relays a fire back to the main window's hotkey dispatcher. Each
// register call replaces the whole set (unregisterAll first), so toggling the
// feature off is just registerGlobalShortcuts([]).
// `id` is checked against the app's known hotkey actions (globalShortcuts.js)
// so a compromised renderer can't have main grab arbitrary OS-global combos
// under a made-up id. `accelerator` is still user-customizable, so it's only
// sanity-checked against Electron's modifier+key grammar, not an exact allowlist.
ipcMain.handle('register-global-shortcuts', (_, entries) => {
  globalShortcut.unregisterAll()
  const failed = []
  for (const { accelerator, id } of entries || []) {
    if (!accelerator || !id) continue
    if (!GLOBAL_SHORTCUT_IDS.has(id) || !isAccelerator(accelerator)) { failed.push(accelerator); continue }
    try {
      // register returns false when the OS/another app already owns the combo.
      const ok = globalShortcut.register(accelerator, () => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('global-shortcut', id)
      })
      if (!ok) failed.push(accelerator)
    } catch {
      failed.push(accelerator)
    }
  }
  return { failed }
})

// Pop-outs are frameless and render their own window buttons; the
// 'close/minimize/maximize-window' handlers target the MAIN window
// specifically, so they need sender-scoped variants.
ipcMain.handle('close-self', (event) => {
  BrowserWindow.fromWebContents(event.sender)?.close()
})
ipcMain.handle('minimize-self', (event) => {
  BrowserWindow.fromWebContents(event.sender)?.minimize()
})
// Toggles and returns the new state so the caller's restore/maximize icon
// can track it without a second round-trip.
ipcMain.handle('maximize-self', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win) return false
  if (win.isMaximized()) win.unmaximize()
  else win.maximize()
  return win.isMaximized()
})

ipcMain.handle('focus-main-window', () => showMainWindow())

// The mini player's lyrics or queue opening and closing above its bar. The bar
// alone has a fixed height (only the width resizes); with something open the
// window can be made any height. 100000 stands in for "unbounded" — Electron
// has no documented way to clear a maximum once set.
ipcMain.handle('mini-player-set-expanded', (event, expanded) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win || win.isDestroyed() || win !== floatWindows.get('mini-player')) return
  if (appSettings.miniPlayerExpanded !== !!expanded) {
    appSettings.miniPlayerExpanded = !!expanded
    saveSettings()
  }
  // Programmatic resize APIs are intentionally unavailable on native
  // Wayland. The fixed-height renderer mode never calls this handler, but
  // keep the boundary safe if a stale renderer or IPC replay does.
  if (runtimePlatform.nativeWayland) return
  const { minWidth, height: compactHeight } = FLOAT_SIZES['mini-player']
  const bounds = win.getBounds()
  const area = screen.getDisplayMatching(bounds).workArea
  if (expanded) {
    win.setMaximumSize(100000, 100000)
    if (bounds.height < miniPlayer.EXPANDED_MIN_HEIGHT) win.setBounds(miniPlayer.resized(bounds, miniPlayer.expandedHeight(miniSaved()), area))
    win.setMinimumSize(minWidth, miniPlayer.EXPANDED_MIN_HEIGHT)
  } else {
    win.setMinimumSize(minWidth, compactHeight)
    if (bounds.height !== compactHeight) win.setBounds(miniPlayer.resized(bounds, compactHeight, area))
    win.setMaximumSize(100000, compactHeight)
  }
})

// For a page that loads after the window was shown, or is loaded again.
ipcMain.handle('mini-player-state', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  return { shown: miniWanted, pinned: !!win && win.isAlwaysOnTop() }
})

// Pin toggle for the mini player — returns the new state so the button's
// icon can track it without a second round-trip.
ipcMain.handle('toggle-always-on-top-self', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win) return false
  const next = !win.isAlwaysOnTop()
  applyAlwaysOnTop(win, next)
  // The keeper only makes sense while pinned, and only for the mini player —
  // it's the one window that's meant to survive a fullscreen app taking over.
  if (win === floatWindows.get('mini-player')) {
    if (next) startTopKeeper(win)
    else stopTopKeeper()
  }
  return win.isAlwaysOnTop()
})

// "Solo" button on the mini player — get every other window off the screen
// AND out of the taskbar. Other pop-outs are closed for real. The main
// window can't be: it owns the audio, and its 'closed' handler tears down
// every pop-out (mini included) and quits the app — so it's hidden instead,
// which drops its taskbar entry while playback keeps running. It's recorded
// in miniPlayerHiddenWindows so closing the mini player restores it (see
// restoreWindowsAfterMiniPlayer); the "Show full app" button brings it back
// sooner. A main window already hidden (e.g. to the tray) is left as-is so
// restore semantics match the solo-mode setting.
ipcMain.handle('hide-other-windows', (event) => {
  const sender = BrowserWindow.fromWebContents(event.sender)
  // Only the app's own windows: closing every window also took Desktop's
  // light and widgets down, and they don't come back by themselves.
  for (const win of appWindows()) {
    if (win === sender) continue
    if (win === mainWindow) {
      if (win.isVisible() || win.isMinimized()) {
        if (!miniPlayerHiddenWindows.includes(win)) miniPlayerHiddenWindows.push(win)
        win.hide()
      }
    } else {
      win.close()
    }
  }
})

// Store-sync relay: a renderer broadcasts a state patch and every OTHER
// window receives it (each window runs its own store instance — see
// src/renderer/src/lib/windowSync.ts for what gets mirrored and why).
// Shape-checked against windowSync.ts's SyncMessage union before relaying —
// this only rejects structurally-wrong messages (a compromised renderer
// injecting garbage), it doesn't validate the SYNC_KEYS payload contents,
// which every receiving window still owns via useStore.setState.
const WINDOW_SYNC_TYPES = new Set(['patch', 'snapshot', 'request', 'navigate', 'attach', 'command', 'library-patch', 'library-add', 'debug-toggle', 'debug-state', 'listen', 'clock', 'meter'])
function isValidWindowSyncMessage(msg) {
  return !!msg && typeof msg === 'object' && typeof msg.type === 'string' && WINDOW_SYNC_TYPES.has(msg.type)
}
ipcMain.on('window-sync', (event, msg) => {
  if (!isValidWindowSyncMessage(msg)) return
  if (!BrowserWindow.fromWebContents(event.sender)) return
  // Only windows with this preload hear 'window-sync'. The song's position and
  // sound go out many times a second, to the one window that asks for them.
  const mini = msg.type === 'clock' || msg.type === 'meter' ? floatWindows.get('mini-player') : null
  if ((msg.type === 'clock' || msg.type === 'meter') && !mini) return
  for (const win of mini ? [mini] : appWindows()) {
    if (win.isDestroyed()) continue
    if (win.webContents.id !== event.sender.id) win.webContents.send('window-sync', msg)
  }
})

// ── IPC: local file browsing ──────────────────────────────────────────────────
// opts.typed: dirPath is what someone typed or pasted into the path box, so
// resolve it (quotes, ~, variables, relative to opts.from) and open a file's
// folder rather than refusing it.
ipcMain.handle('browse-local', async (_, dirPath, opts) => {
  const home = app.getPath('home')
  let target = dirPath || home
  try {
    if (opts && opts.typed && typeof dirPath === 'string') {
      target = resolveTypedPath(dirPath, { home, from: typeof opts.from === 'string' ? opts.from : '' }) || home
    }
    // Async: a big folder, or one on a slow network drive, held every window up.
    let st = await fs.promises.stat(target)
    if (!st.isDirectory() && opts && opts.typed) {
      target = path.dirname(target)
      st = await fs.promises.stat(target)
    }
    if (!st.isDirectory()) return { error: 'Not a directory', path: target, entries: [] }
    const names = (await fs.promises.readdir(target)).filter((name) => !name.startsWith('.'))
    const entries = (await Promise.all(names.map(async (name) => {
      try {
        const fullPath = path.join(target, name)
        const s = await fs.promises.stat(fullPath)
        return {
          name,
          path: fullPath,
          type: s.isDirectory() ? 'directory' : 'file',
          size: s.isFile() ? s.size : null,
        }
      } catch { return null }
    }))).filter((e) => e !== null)
    entries.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'directory' ? -1 : 1
      return a.name.localeCompare(b.name)
    })
    return { path: target, entries }
  } catch (err) {
    const code = err && err.code
    const error = code === 'ENOENT' || code === 'ENOTDIR' ? `Can't find ${target}`
      : code === 'EACCES' || code === 'EPERM' ? `No permission to open ${target}`
      : err.message
    return { error, path: dirPath || '', entries: [] }
  }
})

// Reads a local file as UTF-8 for the in-app text viewer. Capped so a huge or
// mis-identified file can't be pulled wholesale into the renderer, and the cap
// is applied by reading a prefix rather than rejecting outright — a 2 MB log
// is still worth showing the head of. `truncated` lets the viewer say so.
const TEXT_VIEW_MAX = 2 * 1024 * 1024
ipcMain.handle('read-text-file', async (_, filePath) => {
  if (typeof filePath !== 'string' || !filePath) return { error: 'No path' }
  try {
    const st = fs.statSync(filePath)
    if (!st.isFile()) return { error: 'Not a file' }
    const size = st.size
    const length = Math.min(size, TEXT_VIEW_MAX)
    const buf = Buffer.alloc(length)
    const fd = fs.openSync(filePath, 'r')
    try { fs.readSync(fd, buf, 0, length, 0) } finally { fs.closeSync(fd) }
    // A NUL in the first chunk means this isn't text, whatever the extension
    // said — report it instead of rendering mojibake.
    if (buf.subarray(0, 8000).includes(0)) return { error: 'This looks like a binary file' }
    return { ok: true, text: buf.toString('utf8'), truncated: size > length, size }
  } catch (e) {
    if (e.code === 'ENOENT') return { error: 'File not found' }
    if (e.code === 'EACCES' || e.code === 'EPERM') return { error: 'No permission to read this file' }
    return { error: e.message }
  }
})

// ── IPC: local file management (create / rename / delete) ───────────────────
// These act on the user's own filesystem from the Files > Local browser, so
// they share the same rules as the copy/move handlers further down: a name is
// only ever a single path segment (never a path, never traversal), nothing
// silently overwrites an existing entry, and the one destructive op goes
// through the OS trash behind a modal confirm.

// Windows rejects <>:"/\|?* and trailing dots/spaces in file names, and
// reserves a handful of device names; the separator/traversal checks matter on
// every platform, since a name is a single segment by construction here.
const WIN_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i
function validateEntryName(name) {
  if (typeof name !== 'string') return 'No name given'
  const trimmed = name.trim()
  if (!trimmed) return 'Name can\'t be empty'
  if (trimmed === '.' || trimmed === '..') return 'Invalid name'
  if (/[/\\]/.test(trimmed)) return 'Name can\'t contain slashes'
  if (/[<>:"|?*]/.test(trimmed)) return 'Name contains invalid characters'
  // Control characters, checked by code point rather than a regex class so no
  // literal control bytes end up in this source file.
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed.charCodeAt(i) < 32) return 'Name contains invalid characters'
  }
  if (process.platform === 'win32') {
    if (WIN_RESERVED.test(trimmed)) return 'That name is reserved by Windows'
    if (trimmed.endsWith('.')) return 'Name can\'t end with a dot'
  }
  if (trimmed.length > 255) return 'Name is too long'
  return null
}

// Guards every handler below: resolves the final path and confirms it stays
// inside the parent directory, so a name that slipped past validation still
// can't write outside the folder the user is looking at.
function resolveChildPath(dirPath, name) {
  const parent = path.resolve(dirPath)
  const target = path.resolve(parent, name.trim())
  const rel = path.relative(parent, target)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null
  return target
}

ipcMain.handle('local-create', async (event, dirPath, name, kind) => {
  if (typeof dirPath !== 'string' || !dirPath) return { error: 'No folder' }
  const invalid = validateEntryName(name)
  if (invalid) return { error: invalid }
  const target = resolveChildPath(dirPath, name)
  if (!target) return { error: 'Invalid name' }
  if (fs.existsSync(target)) return { error: 'Something with that name already exists' }
  try {
    if (kind === 'directory') fs.mkdirSync(target)
    // 'wx' fails rather than truncating if the file appeared in between.
    else fs.closeSync(fs.openSync(target, 'wx'))
    return { ok: true, path: target }
  } catch (e) {
    fileOpError(event, 'Create', name, e.message)
    return { error: e.message }
  }
})

ipcMain.handle('local-rename', async (event, filePath, name) => {
  if (typeof filePath !== 'string' || !filePath) return { error: 'No path' }
  const invalid = validateEntryName(name)
  if (invalid) return { error: invalid }
  const target = resolveChildPath(path.dirname(filePath), name)
  if (!target) return { error: 'Invalid name' }
  if (target === path.resolve(filePath)) return { ok: true, path: filePath }
  if (nameTaken(path.resolve(filePath), target)) {
    return { error: 'Something with that name already exists' }
  }
  try {
    fs.renameSync(filePath, target)
    return { ok: true, path: target }
  } catch (e) {
    fileOpError(event, 'Rename', path.basename(filePath), e.message)
    return { error: e.message }
  }
})

// Same treatment as delete-library-file: OS trash (recoverable), never without
// a modal confirm, and Cancel is both the default and the escape action.
// Takes one path or a list (a selection), with one confirm for all of them.
ipcMain.handle('local-delete', async (event, target) => {
  const paths = (Array.isArray(target) ? target : [target]).filter((p) => typeof p === 'string' && p)
  if (paths.length === 0) return { error: 'No path' }
  const one = paths.length === 1
  const name = path.basename(paths[0])
  const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
  let isDir = false
  if (one) try { isDir = fs.statSync(paths[0]).isDirectory() } catch {}
  const binName = process.platform === 'darwin' ? 'Trash'
    : process.platform === 'win32' ? 'Recycle Bin' : 'trash'
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    buttons: ['Delete', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    title: !one ? 'Delete items' : isDir ? 'Delete folder' : 'Delete file',
    message: one ? `Delete "${name}"?` : `Delete ${paths.length} items?`,
    detail: !one ? `They're moved to the ${binName}, folders with everything inside them.`
      : isDir ? `The folder and everything inside it is moved to the ${binName}.`
      : `The file is moved to the ${binName}.`,
  })
  if (response !== 0) return { canceled: true }
  const failed = []
  let lastError = ''
  for (const p of paths) {
    try { await shell.trashItem(p) } catch (e) { failed.push(p); lastError = e.message }
  }
  if (failed.length === 0) return { ok: true }
  fileOpError(event, 'Delete', path.basename(failed[0]),
    failed.length > 1 ? `${lastError}\n\n${failed.length - 1} more couldn't be deleted either.` : lastError)
  return failed.length === paths.length ? { error: lastError } : { ok: true, failed: failed.length }
})

// Copies one or more OS-picked files into a Local Files folder. Reuses the
// same collision-safe naming as copy/move-library-file rather than failing
// like local-create does — picking several files at once shouldn't abort on
// the first name clash.
ipcMain.handle('local-upload', async (event, dirPath) => {
  if (typeof dirPath !== 'string' || !dirPath) return { error: 'No folder' }
  const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
  const result = await dialog.showOpenDialog(win, {
    title: 'Upload files',
    properties: ['openFile', 'multiSelections'],
  })
  if (result.canceled || result.filePaths.length === 0) return { canceled: true }
  const paths = []
  for (const src of result.filePaths) {
    const target = uniqueDestPath(dirPath, path.basename(src))
    try {
      await fs.promises.copyFile(src, target, fs.constants.COPYFILE_EXCL)
      paths.push(target)
    } catch (e) {
      fileOpError(event, 'Upload', path.basename(src), e.message)
    }
  }
  return { ok: true, paths }
})

// Parent the dialog to whichever window asked (Settings can live in a
// pop-out) — falling back to the main window for safety.
ipcMain.handle('pick-folder', async (event) => {
  const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender) ?? mainWindow, {
    properties: ['openDirectory'],
    title: 'Select folder',
  })
  return result.canceled ? null : result.filePaths[0]
})

// Extensions capable of running code on their own if double-clicked — blocked
// here so a compromised renderer can't turn "open this file with its default
// app" (the Local Files browser's legitimate use of this) into launching an
// arbitrary executable it just wrote via save-image-file/download-to-library.
// Media/document files (what the browser actually opens) are unaffected.
ipcMain.handle('open-path', (_, p) => {
  if (runsCode(p)) {
    return 'Refused: this file type is not opened directly'
  }
  return shell.openPath(p)
})
// The safe alternative above's callers actually want: reveals the item in
// the OS file manager without ever executing it.
ipcMain.handle('show-item-in-folder', (_, p) => {
  shell.showItemInFolder(p)
})

// The small web-installer stub ships inside the app (see package.json
// win.extraResources) as an emergency repair/reinstall tool — it works even
// if the app itself is broken, since it's a standalone .exe next to the
// install, not something the app has to run. Prefer that local copy (no
// download needed); fall back to the GitHub download link when it's missing
// (dev builds or an old install predating this).
// macOS/Linux have no bundled repair stub (nothing analogous to the NSIS
// installer), so they always fall back to the releases page.
ipcMain.handle('open-online-installer', async () => {
  const { owner, repo } = UPDATE_REPO
  if (process.platform === 'win32') {
    const bundled = app.isPackaged ? path.join(process.resourcesPath, 'Unreleased-Setup.exe') : null
    if (bundled && fs.existsSync(bundled)) {
      const err = await shell.openPath(bundled)
      if (!err) return { source: 'bundled' }
      log('Bundled installer failed to launch, falling back to web:', err)
    }
    shell.openExternal(`https://github.com/${owner}/${repo}/releases/latest/download/Unreleased-Setup.exe`)
    return { source: 'web' }
  }
  // Unlike the Windows .exe, mac/Linux asset filenames are versioned (and mac
  // also varies by arch), so there's no fixed "latest/download/<name>" URL to
  // link straight to — send the user to the releases page instead.
  shell.openExternal(`https://github.com/${owner}/${repo}/releases/latest`)
  return { source: 'web' }
})

// ── IPC: run logging ──────────────────────────────────────────────────────────
// Renderer breadcrumbs (window errors, unhandled rejections, and explicit
// diagnostic logs like the tracker sort loop) funnel here into the run log.
ipcMain.on('run-log', (_, scope, message) => runLog(scope || 'renderer', message))
ipcMain.handle('open-logs-folder', () => shell.showItemInFolder(runLogPath))
ipcMain.handle('get-log-paths', () => ({ current: runLogPath, previous: prevRunLogPath }))

// Cover images live in Chromium's own disk cache (see the onHeadersReceived
// max-age injection in whenReady), not apiCache, so Settings' "Clear cache"
// has to reach them separately. Reports the bytes freed so the button can say
// something useful. clearCache() drops all cached HTTP responses, which for
// this app is essentially just images — every JSON response is cached in
// localStorage by apiCache instead.
ipcMain.handle('clear-image-cache', async () => {
  try {
    const before = await session.defaultSession.getCacheSize()
    await session.defaultSession.clearCache()
    return { ok: true, bytes: before }
  } catch (e) {
    return { ok: false, error: e.message }
  }
})

// ── IPC: app settings ─────────────────────────────────────────────────────────
ipcMain.handle('get-app-settings', () => appSettings)

ipcMain.handle('set-app-setting', (_, key, value) => {
  appSettings[key] = value
  // Turning the option off drops what was recorded, so windows go straight back
  // to their built-in default sizes instead of silently keeping the old ones.
  if (key === 'rememberWindowSizes' && !value) appSettings.windowSizes = {}
  saveSettings()
  if (key === 'autoDownload') autoUpdater.autoDownload = value
  if (key === 'discordRpcEnabled') discordRpc.setEnabled(value)
  if (key === 'discordRpcLabel') discordRpc.refreshLabel(value)
  if (key === 'windowTitleNowPlaying') updateMainWindowTitle()
  return true
})

// ── IPC: beta channel ─────────────────────────────────────────────────────────
// Validates against the backend itself (GET {BETA_API_BASE}/unlock?code=...
// -> {"valid": true|false}) — see build/fetch-releases.ps1 for the full
// contract shared with the installer. No code/hash is ever baked into the app.
function checkBetaCode(code) {
  return new Promise((resolve, reject) => {
    const url = `${BETA_API_BASE}/unlock?code=${encodeURIComponent(code)}`
    const req = https.get(url, { headers: { 'User-Agent': 'Unreleased-App' } }, (res) => {
      let data = ''
      res.on('data', (c) => { data += c })
      res.on('error', reject)
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`))
        // The site's SPA serves index.html at 200 for paths it doesn't route,
        // so a missing endpoint arrives looking like success. Without this the
        // JSON.parse below fails and every code reads as "invalid", hiding the
        // fact that the backend is simply gone.
        const type = String(res.headers['content-type'] || '')
        if (!type.includes('json')) return reject(new Error(`beta endpoint returned ${type || 'unknown content-type'}, not JSON`))
        try { resolve(!!JSON.parse(data).valid) } catch (e) { reject(e) }
      })
    })
    req.on('error', reject)
    req.setTimeout(15000, () => req.destroy(new Error('Timed out')))
  })
}

ipcMain.handle('beta-get-status', () => !!readBetaCode())

ipcMain.handle('beta-join', async (_, code) => {
  const trimmed = String(code ?? '').trim()
  if (!trimmed) return false
  try {
    if (!(await checkBetaCode(trimmed))) return false
  } catch (err) {
    // Distinct from a rejected code: the backend is unreachable or not
    // answering the documented contract. Saying "invalid code" here sends
    // people hunting for a typo in a code that's perfectly fine.
    log('beta-join: code check failed:', err.message)
    return 'unavailable'
  }
  try {
    fs.writeFileSync(betaMarkerPath, trimmed)
  } catch (err) {
    log('beta-join: marker write failed:', err.message)
    return false
  }
  applyUpdateFeed(trimmed)
  log('Beta access unlocked via Settings')
  return true
})

// Leaving the channel while running a beta build would otherwise strand the
// user on it: the stable check only moves forward, and a beta outranks the
// latest stable. So fetch the newest stable installer and run it over the top
// (the same silent install a beta update uses). Windows only, like beta builds.
async function installLatestStable() {
  try {
    const release = await fetchLatestRelease()
    const asset = release.assets.find(a => a.name.endsWith('.exe'))
    if (!asset) throw new Error('No installer found in latest release')
    const version = String(release.tag_name).replace(/^v/, '')
    const dest = path.join(app.getPath('temp'), asset.name)
    log('Leaving beta — installing stable', version)
    broadcastToWindows('update-status', { type: 'downloading', percent: 0, version })
    await downloadFile(asset.browser_download_url, dest,
      (percent) => broadcastToWindows('update-status', { type: 'downloading', percent, version }))
    betaInstallerPath = dest
    updateDownloadedPending = true
    pendingUpdate = { version, installer: dest }
    broadcastToWindows('update-status', { type: 'downloaded', version })
    installUpdateAndRestart()
  } catch (err) {
    log('Return to stable failed:', err.message)
    broadcastToWindows('update-status', { type: 'error', message: `Couldn't switch back to stable: ${err.message}` })
  }
}

ipcMain.handle('beta-leave', () => {
  try { fs.rmSync(betaMarkerPath, { force: true }) } catch {}
  applyUpdateFeed(null)
  log('Left beta channel')
  if (!isDev && process.platform === 'win32' && app.getVersion().includes('-')) installLatestStable()
  return true
})

// ── IPC: Discord Rich Presence ────────────────────────────────────────────────
ipcMain.handle('discord-rpc-set-activity', (_, nowPlaying) => {
  discordRpc.setNowPlaying({ ...nowPlaying, labelMode: appSettings.discordRpcLabel })
  return true
})

ipcMain.handle('discord-rpc-clear-activity', () => {
  discordRpc.clearActivity()
  return true
})


// ── IPC: library management ───────────────────────────────────────────────────

const AUDIO_EXTS = new Set(['.mp3', '.flac', '.aac', '.m4a', '.ogg', '.opus', '.wav', '.wma', '.aiff', '.ape', '.wv', '.alac'])

const libraryDataPath = path.join(app.getPath('userData'), 'library-data.json')
const localPlaylistsPath = path.join(app.getPath('userData'), 'local-playlists.json')

const logFileError = (filePath) => (e, setAside) => {
  log(`${path.basename(filePath)}:`, e.message, setAside ? `(kept as ${path.basename(setAside)})` : '')
}
const libraryDataFile = createJsonFile(libraryDataPath, {
  empty: () => ({ tracks: [], folders: [], lastScanned: null }),
  isValid: (data) => isPlainObject(data) && Array.isArray(data.tracks),
  onError: logFileError(libraryDataPath),
})
const localPlaylistsFile = createJsonFile(localPlaylistsPath, {
  empty: () => [],
  isValid: Array.isArray,
  onError: logFileError(localPlaylistsPath),
})

function loadLibraryData() {
  return libraryDataFile.readOrEmpty()
}
function saveLibraryData(data) {
  return libraryDataFile.save(data)
}

// The loads fail, rather than answer "empty", when the file is there but can't be
// opened, so the renderer knows to try again instead of carrying on with nothing.
ipcMain.handle('load-library-data', () => libraryDataFile.read())
ipcMain.handle('save-library-data', (_, data) => saveLibraryData(data))
ipcMain.handle('load-local-playlists', () => localPlaylistsFile.read())
ipcMain.handle('save-local-playlists', (_, playlists) => localPlaylistsFile.save(playlists))

// ── IPC: M3U import / export ────────────────────────────────────────────────
// M3U is a plain text playlist: one file path per line, optional `#EXTINF`
// header lines carrying duration + display title. We only parse/serialize the
// text here — matching paths to the user's scanned library happens in the
// renderer, which is where the library list lives.

// Parse .m3u/.m3u8 text into ordered entries. `baseDir` resolves relative
// paths (they're relative to the playlist file's own folder).
function parseM3u(text, baseDir) {
  const entries = []
  let pendingTitle = null
  let pendingDuration = null
  // Strip a UTF-8 BOM so the first path doesn't get a stray ﻿ prefix.
  const lines = text.replace(/^﻿/, '').split(/\r?\n/)
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith('#')) {
      // #EXTINF:<seconds>,<Artist - Title>
      const m = /^#EXTINF:\s*(-?\d+(?:\.\d+)?)\s*,\s*(.*)$/i.exec(line)
      if (m) {
        const secs = parseFloat(m[1])
        pendingDuration = Number.isFinite(secs) && secs > 0 ? secs : null
        pendingTitle = m[2].trim() || null
      }
      continue // every other #directive (#EXTM3U, #PLAYLIST, …) is ignored
    }
    // Skip remote URLs — they can't map to a local library track.
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(line) && !/^file:/i.test(line)) {
      pendingTitle = null; pendingDuration = null
      continue
    }
    let p = line
    if (/^file:/i.test(p)) {
      try { p = fileURLToPath(p) } catch { /* fall through with raw value */ }
    }
    if (!path.isAbsolute(p)) p = path.resolve(baseDir, p)
    entries.push({ path: path.normalize(p), title: pendingTitle, duration: pendingDuration })
    pendingTitle = null; pendingDuration = null
  }
  return entries
}

ipcMain.handle('import-m3u', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
  const result = await dialog.showOpenDialog(win, {
    title: 'Import M3U playlist',
    properties: ['openFile'],
    filters: [{ name: 'M3U Playlists', extensions: ['m3u', 'm3u8'] }],
  })
  if (result.canceled || !result.filePaths.length) return { canceled: true }
  const file = result.filePaths[0]
  try {
    const text = fs.readFileSync(file, 'utf-8')
    const entries = parseM3u(text, path.dirname(file))
    // Suggested playlist name = the file's basename without extension.
    const name = path.basename(file, path.extname(file)) || 'Imported Playlist'
    return { ok: true, name, entries }
  } catch (e) {
    log('import-m3u error:', e.message)
    return { error: e.message }
  }
})

// tracks: [{ path, title, artist, duration }] in playlist order. We write
// absolute paths so the file survives being opened from anywhere; #EXTINF
// lines carry duration + "Artist - Title" for players that show metadata.
ipcMain.handle('export-m3u', async (event, { name, tracks }) => {
  const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
  const safeName = String(name || 'playlist').replace(/[\\/:*?"<>|]/g, '_').trim() || 'playlist'
  const result = await dialog.showSaveDialog(win, {
    title: 'Export playlist as M3U',
    defaultPath: `${safeName}.m3u8`,
    filters: [{ name: 'M3U Playlist', extensions: ['m3u8', 'm3u'] }],
  })
  if (result.canceled || !result.filePath) return { canceled: true }
  try {
    const lines = ['#EXTM3U']
    for (const t of tracks || []) {
      if (!t || !t.path) continue
      const dur = Number.isFinite(t.duration) && t.duration > 0 ? Math.round(t.duration) : -1
      const label = [t.artist, t.title].filter(Boolean).join(' - ') || path.basename(t.path)
      lines.push(`#EXTINF:${dur},${label}`)
      lines.push(t.path)
    }
    // BOM so non-ASCII paths/titles round-trip on players that assume Latin-1
    // for a bare .m3u; .m3u8 is UTF-8 by definition either way.
    fs.writeFileSync(result.filePath, '﻿' + lines.join('\r\n') + '\r\n', 'utf-8')
    return { ok: true, path: result.filePath }
  } catch (e) {
    log('export-m3u error:', e.message)
    return { error: e.message }
  }
})

// Parse an .m3u/.m3u8 at a known path (a file dropped onto the window), no
// dialog. Same shape as import-m3u so the renderer can share matching logic.
ipcMain.handle('read-m3u-path', async (_, filePath) => {
  if (typeof filePath !== 'string' || !filePath) return { error: 'No file path' }
  if (!/\.m3u8?$/i.test(filePath)) return { error: 'Not an M3U file' }
  try {
    const text = fs.readFileSync(filePath, 'utf-8')
    const entries = parseM3u(text, path.dirname(filePath))
    const name = path.basename(filePath, path.extname(filePath)) || 'Imported Playlist'
    return { ok: true, name, entries }
  } catch (e) {
    log('read-m3u-path error:', e.message)
    return { error: e.message }
  }
})

// Import a plain text file where each non-empty line is a song title to look
// up in the API. Blank lines and #comments are skipped here; the actual
// title→song resolution happens in the renderer (it owns the API client).
ipcMain.handle('import-text-lines', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
  const result = await dialog.showOpenDialog(win, {
    title: 'Import song titles',
    properties: ['openFile'],
    filters: [{ name: 'Text files', extensions: ['txt', 'csv', 'text'] }, { name: 'All files', extensions: ['*'] }],
  })
  if (result.canceled || !result.filePaths.length) return { canceled: true }
  return readTextLines(result.filePaths[0])
})

// Same as import-text-lines but for a file dropped onto the window (no dialog).
ipcMain.handle('read-text-lines-path', async (_, filePath) => {
  if (typeof filePath !== 'string' || !filePath) return { error: 'No file path' }
  return readTextLines(filePath)
})

function readTextLines(file) {
  try {
    const text = fs.readFileSync(file, 'utf-8').replace(/^﻿/, '')
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    const name = path.basename(file, path.extname(file)) || 'Imported Playlist'
    return { ok: true, name, lines }
  } catch (e) {
    log('readTextLines error:', e.message)
    return { error: e.message }
  }
}

// Deleting a song is the only thing the library does to a user's *own* files
// that can't be undone from inside the app, so it goes through the OS trash
// (recoverable) rather than a hard unlink, and never happens without a modal
// confirm. The renderer purges its own state only after this returns { ok }.
ipcMain.handle('delete-library-file', async (event, filePath) => {
  if (typeof filePath !== 'string' || !filePath) return { error: 'No file path' }
  const name = path.basename(filePath)
  const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
  const binName = process.platform === 'darwin' ? 'Trash'
    : process.platform === 'win32' ? 'Recycle Bin' : 'trash'
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    buttons: ['Delete', 'Cancel'],
    // Cancel is both the default and the escape action — a stray Enter/Esc on
    // a destructive prompt must never be the one that deletes the file.
    defaultId: 1,
    cancelId: 1,
    title: 'Delete song',
    message: `Delete "${name}"?`,
    detail: `The file is moved to the ${binName} and removed from your library. Any local playlists that reference it are updated.`,
  })
  if (response !== 0) return { canceled: true }
  try {
    await shell.trashItem(filePath)
    return { ok: true }
  } catch (e) {
    // Usually the file is still open (playing) or sits on a volume with no
    // trash folder. Report it here so the failure can't pass silently.
    dialog.showMessageBox(win, {
      type: 'error', buttons: ['OK'], title: 'Delete failed',
      message: `Couldn't delete "${name}".`, detail: e.message,
    })
    return { error: e.message }
  }
})

// ── IPC: local file operations (copy / move / clipboard) ────────────────────
// These all act on the user's own files, so they share two rules: never
// overwrite something that's already there (collisions get a " (n)" suffix),
// and never touch anything before the user has picked a destination.

async function pickDestFolder(event, filePath, title) {
  const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
  const result = await dialog.showOpenDialog(win, {
    title,
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: path.dirname(filePath),
  })
  return result.canceled ? null : result.filePaths[0]
}

function fileOpError(event, action, name, message) {
  const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
  dialog.showMessageBox(win, {
    type: 'error', buttons: ['OK'], title: `${action} failed`,
    message: `Couldn't ${action.toLowerCase()} "${name}".`, detail: message,
  })
}

// Copies run async (a sync copy to another drive froze every window) and with
// COPYFILE_EXCL, so a name taken while one runs fails instead of being overwritten.
ipcMain.handle('copy-library-file', async (event, filePath) => {
  if (typeof filePath !== 'string' || !filePath) return { error: 'No file path' }
  const destDir = await pickDestFolder(event, filePath, 'Copy song to folder')
  if (!destDir) return { canceled: true }
  const target = uniqueDestPath(destDir, path.basename(filePath))
  try {
    await fs.promises.copyFile(filePath, target, fs.constants.COPYFILE_EXCL)
    return { ok: true, path: target }
  } catch (e) {
    fileOpError(event, 'Copy', path.basename(filePath), e.message)
    return { error: e.message }
  }
})

ipcMain.handle('move-library-file', async (event, filePath) => {
  if (typeof filePath !== 'string' || !filePath) return { error: 'No file path' }
  const destDir = await pickDestFolder(event, filePath, 'Move song to folder')
  if (!destDir) return { canceled: true }
  // Moving into the folder it already lives in would otherwise "succeed" by
  // leaving a " (1)" duplicate behind — nothing to do.
  if (path.resolve(destDir) === path.resolve(path.dirname(filePath))) return { canceled: true }
  const target = uniqueDestPath(destDir, path.basename(filePath))
  try {
    try {
      fs.renameSync(filePath, target)
    } catch (e) {
      // rename() can't cross volumes — fall back to copy-then-remove so moving
      // to another drive still works.
      if (e.code !== 'EXDEV') throw e
      await fs.promises.copyFile(filePath, target, fs.constants.COPYFILE_EXCL)
      await fs.promises.unlink(filePath)
    }
    return { ok: true, path: target }
  } catch (e) {
    fileOpError(event, 'Move', path.basename(filePath), e.message)
    return { error: e.message }
  }
})

ipcMain.handle('copy-text-to-clipboard', (_, text) => {
  // Electron writes line breaks as bare \n; plenty of Windows apps then paste only the first line.
  const s = String(text ?? '')
  clipboard.writeText(process.platform === 'win32' ? s.replace(/\r?\n/g, '\r\n') : s)
  return { ok: true }
})

// Putting a real *file* on the clipboard (so Explorer/Finder pastes the file,
// not its name) needs the platform's native file-list format. Electron can't
// write it: clipboard.writeBuffer('CF_HDROP', …) registers a new *custom*
// format under that name, which Explorer ignores. So shell out to the OS.
async function copyFileToClipboard(filePath) {
  if (typeof filePath !== 'string' || !filePath) return { error: 'No file path' }
  if (!fs.existsSync(filePath)) return { error: 'File not found' }
  const { execFile } = require('child_process')
  const run = (cmd, args) => new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true }, (err) => resolve(err ? { error: err.message } : { ok: true }))
  })
  if (process.platform === 'win32') {
    // Single-quoted PowerShell literal — the only escape needed is doubling '.
    return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `Set-Clipboard -LiteralPath '${filePath.replace(/'/g, "''")}'`])
  }
  if (process.platform === 'darwin') {
    const esc = filePath.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    return run('osascript', ['-e', `set the clipboard to POSIX file "${esc}"`])
  }
  // No portable file-clipboard on Linux — fall back to the path as text and
  // say so, rather than silently doing something different than advertised.
  clipboard.writeText(filePath)
  return { ok: true, fallback: 'path' }
}
ipcMain.handle('copy-file-to-clipboard', (_, filePath) => copyFileToClipboard(filePath))

// A remote (API) file → clipboard as a real file. Downloads it to a scratch
// folder under the OS temp dir under its own name, then hands that to the same
// native file-list copy as above. Only http(s) URLs are accepted.
ipcMain.handle('copy-remote-file-to-clipboard', async (_, url, name) => {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return { error: 'Invalid URL' }
  const safe = String(name || 'file').replace(/[/\\:*?"<>|]/g, '_').trim().slice(0, 150) || 'file'
  try {
    const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'unreleased-copy-'))
    const dest = path.join(dir, safe)
    // Only the wait for an answer has a limit: a big file may take its time.
    const wait = new AbortController()
    const limit = setTimeout(() => wait.abort(new Error('Timed out')), 30000)
    const res = await net.fetch(url, { signal: wait.signal }).finally(() => clearTimeout(limit))
    if (!res.ok || !res.body) return { error: `Download failed (${res.status})` }
    const { Readable } = require('stream')
    const { pipeline } = require('stream/promises')
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(dest))
    return await copyFileToClipboard(dest)
  } catch (e) {
    return { error: e.message }
  }
})

// Cover art → clipboard as an actual image (pasteable into Discord, Photoshop,
// a message box), not a URL. The renderer fetches the bytes and re-encodes to
// PNG first (see lib/coverImage.ts) since nativeImage only decodes PNG/JPEG.
ipcMain.handle('copy-image-to-clipboard', (_, dataUrl) => {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return { error: 'Invalid image data' }
  const image = nativeImage.createFromDataURL(dataUrl)
  if (image.isEmpty()) return { error: 'Could not decode image' }
  clipboard.writeImage(image)
  return { ok: true }
})

// Cover art → disk, through a native Save-as dialog. Writes the bytes verbatim
// (no image decode) so the saved file is the original JPEG/WebP/PNG the API
// served, with the extension the renderer derived from its mime type.
ipcMain.handle('save-image-file', async (event, payload) => {
  const { defaultName, dataUrl } = payload || {}
  const base64 = typeof dataUrl === 'string' ? /^data:[^;,]*;base64,([\s\S]*)$/.exec(dataUrl)?.[1] : null
  if (!base64) return { error: 'Invalid image data' }
  const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
  const safeName = String(defaultName || 'cover.jpg').replace(/[/\\:*?"<>|]/g, '_').trim() || 'cover.jpg'
  const ext = path.extname(safeName).slice(1).toLowerCase() || 'jpg'
  const result = await dialog.showSaveDialog(win, {
    title: 'Save cover art',
    defaultPath: path.join(appSettings.downloadPath, safeName),
    filters: [{ name: 'Image', extensions: [ext] }, { name: 'All files', extensions: ['*'] }],
  })
  if (result.canceled || !result.filePath) return { canceled: true }
  try {
    fs.writeFileSync(result.filePath, Buffer.from(base64, 'base64'))
    return { ok: true, path: result.filePath }
  } catch (e) {
    return { error: e.message }
  }
})

// ── IPC: offline playlist sync (download API songs for offline playback) ─────
//
// tracks: keyed by track id ("jw-{songId}") — the audio file plus enough of
// the song's own metadata (title, lyrics, art...) to play fully offline.
// playlists: keyed by "api-{playlistId}" — just the list of track ids that
// playlist wants kept offline, so removing a playlist can tell whether a
// track is still needed by some other synced playlist before deleting it.
const offlineLibraryDataPath = path.join(app.getPath('userData'), 'offline-library.json')
function getOfflineAudioDir() { return appSettings.offlineLibraryPath }

setOnRestored((aside) => log('Offline library index was damaged, went back to the last good copy. Kept as', path.basename(aside)))

function loadOfflineLibrary() {
  return loadOfflineLibraryFile(offlineLibraryDataPath)
}
function updateOfflineLibrary(mutate) {
  return updateOfflineLibraryFile(offlineLibraryDataPath, mutate, (e) => {
    log('updateOfflineLibrary error:', e instanceof Error ? e.message : String(e))
  })
}

// Image fetch for covers: follows redirects (incl. 307/308, which a pasted
// custom-cover URL may well use) and caps the body so a non-image response
// can't balloon in memory. Shared by fetch-image-as-data-url and the offline
// cover snapshot below.
function fetchImageBuffer(url) {
  return new Promise((resolve, reject) => {
    const MAX_BYTES = 20 * 1024 * 1024 // guard against a non-image response
    function doGet(u, redirects) {
      const opts = new URL(u)
      const req = https.get({ hostname: opts.hostname, path: opts.pathname + opts.search, headers: { 'User-Agent': 'Unreleased-App' } }, (res) => {
        if ((res.statusCode === 301 || res.statusCode === 302 || res.statusCode === 307 || res.statusCode === 308) && res.headers.location) {
          res.resume()
          if (redirects <= 0) return reject(new Error('Too many redirects'))
          return doGet(new URL(res.headers.location, u).toString(), redirects - 1)
        }
        if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode}`)) }
        const chunks = []
        let received = 0
        res.on('data', (c) => {
          received += c.length
          if (received > MAX_BYTES) { res.destroy(); return reject(new Error('Image too large')) }
          chunks.push(c)
        })
        res.on('end', () => resolve(Buffer.concat(chunks)))
        res.on('error', reject)
      })
      req.on('error', reject)
      req.setTimeout(30000, () => req.destroy(new Error('Timed out')))
    }
    doGet(url, 5)
  })
}

// Covers under the site's /assets/ send no CORS header, so the renderer can't
// read their bytes with fetch(); the main process can. Returns the original
// bytes (not a thumbnail) with the mime sniffed from the file header.
function sniffImageMime(buf) {
  if (buf.length >= 8 && buf.readUInt32BE(0) === 0x89504e47) return 'image/png'
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg'
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  if (buf.length >= 6 && buf.toString('ascii', 0, 3) === 'GIF') return 'image/gif'
  if (buf.length >= 12 && buf.toString('ascii', 4, 8) === 'ftyp' && /avif|avis/.test(buf.toString('ascii', 8, 12))) return 'image/avif'
  if (buf.length >= 2 && buf.toString('ascii', 0, 2) === 'BM') return 'image/bmp'
  return null
}
ipcMain.handle('fetch-image-bytes', async (_, url) => {
  if (typeof url !== 'string' || !/^https:\/\//i.test(url)) return { error: 'Invalid image URL' }
  try {
    const buf = await fetchImageBuffer(url)
    const mime = sniffImageMime(buf)
    if (!mime) return { error: 'Not an image' }
    return { dataUrl: `data:${mime};base64,${buf.toString('base64')}` }
  } catch (e) {
    return { error: e.message || 'Failed to fetch image' }
  }
})

// Offline covers live under userData rather than the (user-movable) audio
// folder, so offline-set-library-path never has to carry them along. One JPEG
// per track id, capped at 640px like every other stored cover.
const offlineCoversDir = path.join(app.getPath('userData'), 'offline-covers')

// Snapshots the track's cover — the user's personalized one when they've set
// it, else the song's own — to disk so it renders with no network at all.
// `imageUrl` is the already-resolved URL the renderer displays. Skips the
// fetch when the same source is already on disk. Best-effort: a failed cover
// never fails the audio download; the entry just keeps its remote imageUrl.
async function snapshotOfflineCover(id, imageUrl, existing) {
  if (!imageUrl) {
    if (existing?.localImagePath) { try { fs.unlinkSync(existing.localImagePath) } catch {} }
    return { localImagePath: null, coverSourceUrl: null }
  }
  if (existing?.coverSourceUrl === imageUrl && existing.localImagePath && fs.existsSync(existing.localImagePath)) {
    return { localImagePath: existing.localImagePath, coverSourceUrl: imageUrl }
  }
  try {
    let buf
    const dataMatch = /^data:[^;,]*;base64,(.*)$/i.exec(imageUrl)
    if (dataMatch) buf = Buffer.from(dataMatch[1], 'base64')
    else if (/^https:\/\//i.test(imageUrl)) buf = await fetchImageBuffer(imageUrl)
    else return { localImagePath: existing?.localImagePath ?? null, coverSourceUrl: existing?.coverSourceUrl ?? null }
    const dataUri = coverToThumbDataUri(buf, 'image/jpeg', 640)
    const b64 = dataUri.slice(dataUri.indexOf(',') + 1)
    fs.mkdirSync(offlineCoversDir, { recursive: true })
    const localImagePath = path.join(offlineCoversDir, `${id}.jpg`)
    fs.writeFileSync(localImagePath, Buffer.from(b64, 'base64'))
    return { localImagePath, coverSourceUrl: imageUrl }
  } catch (e) {
    log('offline cover snapshot failed for', id, e instanceof Error ? e.message : String(e))
    return { localImagePath: existing?.localImagePath ?? null, coverSourceUrl: existing?.coverSourceUrl ?? null }
  }
}

function deleteOfflineTrackFiles(entry) {
  try { fs.unlinkSync(entry.localPath) } catch {}
  if (entry.localImagePath) { try { fs.unlinkSync(entry.localImagePath) } catch {} }
}

ipcMain.handle('offline-get-library', () => loadOfflineLibrary())

// Reads actual file sizes off disk (rather than trusting cached metadata)
// so the Settings display stays accurate even for tracks downloaded before
// size tracking existed, or if a file was moved/edited outside the app.
// Async: with Sync on that's thousands of files, too many to stat on the main thread.
ipcMain.handle('offline-get-stats', async () => {
  const lib = loadOfflineLibrary()
  let totalSize = 0
  let count = 0
  await Promise.all(Object.values(lib.tracks).map(async (track) => {
    try {
      totalSize += (await fs.promises.stat(track.localPath)).size
      count++
    } catch {}
  }))
  return { count, totalSize }
})

// Songs are always served from the API's own domain (and its CDN subdomains,
// if it grows one) — a renderer-supplied url pointing anywhere else has no
// legitimate use in these two handlers and shouldn't be fetched onto disk.
function isAllowedLibraryDownloadHost(url) {
  try {
    const { hostname, protocol } = new URL(url)
    return protocol === 'https:' && (hostname === 'juicewrldapi.com' || hostname.endsWith('.juicewrldapi.com'))
  } catch {
    return false
  }
}

// Track downloads in flight, by id. A second request for a track that is
// already downloading (a playlist sync and Sync both wanting it) waits for
// the first rather than writing the same `.part` file, and Sync's pause
// aborts its downloads through the controllers here.
const offlineDownloadsInFlight = new Map()

function downloadOfflineTrackOnce(payload) {
  const running = offlineDownloadsInFlight.get(payload?.id)
  if (running) {
    // A cancelled run belonged to whoever paused it; this caller still wants the track.
    return running.promise.then((r) => (r?.cancelled ? downloadOfflineTrackOnce(payload) : r?.error ? r : { ...r, skipped: true }))
  }
  const controller = new AbortController()
  const promise = downloadOfflineTrack(payload, controller.signal)
    .finally(() => { if (offlineDownloadsInFlight.get(payload?.id)?.promise === promise) offlineDownloadsInFlight.delete(payload?.id) })
  offlineDownloadsInFlight.set(payload?.id, { promise, controller })
  return promise
}

ipcMain.handle('offline-download-track', (event, payload) => downloadOfflineTrackOnce(payload))

// Stops the given tracks' downloads (all of them with no list). Each one's
// offline-download-track call resolves { cancelled: true }.
ipcMain.handle('offline-cancel-downloads', (_, ids) => {
  for (const [id, { controller }] of offlineDownloadsInFlight) {
    if (!Array.isArray(ids) || ids.includes(id)) controller.abort()
  }
  return true
})

async function downloadOfflineTrack({ id, url, ext: rawExt, path: songPath, meta }, signal) {
  if (!isAllowedLibraryDownloadHost(url)) return { error: 'Download blocked: untrusted host' }
  // Both name a file in the offline folder. The renderer takes ext from the
  // song's path, which for a path with no extension is the path itself.
  if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) return { error: 'Invalid track id' }
  const ext = typeof rawExt === 'string' && /^[a-z0-9]{1,8}$/i.test(rawExt) ? rawExt.toLowerCase() : 'mp3'
  const existing = loadOfflineLibrary().tracks[id]
  const localPath = path.join(getOfflineAudioDir(), `${id}.${ext}`)

  // Audio unchanged and still on disk — just refresh the display metadata
  // (title/lyrics/art may have been edited without the file itself moving).
  if (existing && existing.path === songPath && fs.existsSync(existing.localPath)) {
    const cover = await snapshotOfflineCover(id, meta?.imageUrl, existing)
    updateOfflineLibrary((library) => {
      const prev = library.tracks[id] || existing
      // meta can't move localPath: removing the track deletes that file.
      library.tracks[id] = { ...prev, ...meta, ...cover, path: songPath, localPath: prev.localPath }
    })
    let size = 0
    try { size = fs.statSync(existing.localPath).size } catch {}
    return { localPath: existing.localPath, skipped: true, size, ...cover }
  }

  try { fs.mkdirSync(getOfflineAudioDir(), { recursive: true }) } catch {}
  try {
    await downloadFile(url, localPath, (percent, received, total) => {
      mainWindow?.webContents.send('offline-download-progress', { id, percent, received, total })
    }, undefined, signal)
  } catch (e) {
    if (signal?.aborted) return { error: 'Cancelled', cancelled: true }
    return { error: 'Download failed: ' + e.message }
  }

  const cover = await snapshotOfflineCover(id, meta?.imageUrl, existing)
  updateOfflineLibrary((library) => {
    library.tracks[id] = { ...meta, ...cover, path: songPath, localPath, ext, downloadedAt: Date.now() }
  })
  // The song's audio moved to a file of another type: the old copy is no
  // longer anyone's.
  if (existing?.localPath && existing.localPath !== localPath) { try { fs.unlinkSync(existing.localPath) } catch {} }
  let size = 0
  try { size = fs.statSync(localPath).size } catch {}
  return { localPath, size, ...cover }
}

// On-disk size of every offline track, by id, so Sync can say how much of
// the library is its own. Missing files are left out.
ipcMain.handle('offline-get-track-sizes', async () => {
  const entries = Object.entries(loadOfflineLibrary().tracks)
  const sizes = {}
  await Promise.all(entries.map(async ([id, track]) => {
    try { sizes[id] = (await fs.promises.stat(track.localPath)).size } catch {}
  }))
  return sizes
})

// Free and total space on the drive holding the offline songs folder. The
// folder itself may not exist before the first download, so this measures
// its nearest existing parent.
ipcMain.handle('offline-get-disk-space', async () => {
  const folder = getOfflineAudioDir()
  let dir = folder
  while (!fs.existsSync(dir) && path.dirname(dir) !== dir) dir = path.dirname(dir)
  try {
    const s = await fs.promises.statfs(dir)
    return { path: folder, free: s.bavail * s.bsize, total: s.blocks * s.bsize }
  } catch (e) {
    return { path: folder, error: e instanceof Error ? e.message : String(e) }
  }
})

// Personalization changed (custom name/cover set or cleared) on a track that's
// already downloaded — patch the stored snapshot and re-save the cover file
// without touching the audio. No-op for tracks that aren't offline.
ipcMain.handle('offline-update-track-meta', async (_, id, patch) => {
  const existing = loadOfflineLibrary().tracks[id]
  if (!existing || !patch || typeof patch !== 'object') return null
  const { title, imageUrl } = patch
  const cover = imageUrl !== undefined ? await snapshotOfflineCover(id, imageUrl, existing) : {}
  const library = updateOfflineLibrary((lib) => {
    if (!lib.tracks[id]) return
    lib.tracks[id] = {
      ...lib.tracks[id],
      ...(typeof title === 'string' ? { title } : {}),
      ...(imageUrl !== undefined ? { imageUrl } : {}),
      ...cover,
    }
  })
  return library.tracks[id] ?? null
})

// ── Studio: whole-session zips saved to a user-chosen folder ─────────────────
// The renderer reads them back through local-media:// (range requests), so a
// multi-hundred-MB zip never has to sit in memory.
const sessionZipJobs = new Map()
function sessionZipTarget(dir, filename) {
  if (typeof dir !== 'string' || !dir || typeof filename !== 'string') return null
  const name = path.basename(filename)
  if (!name || !name.toLowerCase().endsWith('.zip')) return null
  return path.join(dir, name)
}
ipcMain.handle('session-zip-download', async (event, { url, dir, filename }) => {
  if (!isAllowedLibraryDownloadHost(url)) return { error: 'Download blocked: untrusted host' }
  const dest = sessionZipTarget(dir, filename)
  if (!dest) return { error: 'Bad destination' }
  if (sessionZipJobs.has(dest)) return { error: 'Already downloading' }
  try { fs.mkdirSync(dir, { recursive: true }) } catch (e) { return { error: e.message } }
  sessionZipJobs.set(dest, true)
  try {
    await downloadFile(url, dest, (percent, received, total) => {
      if (!event.sender.isDestroyed()) event.sender.send('session-zip-progress', { filename: path.basename(dest), received, total })
    })
    return { path: dest, size: fs.statSync(dest).size }
  } catch (e) {
    return { error: e.message }
  } finally {
    sessionZipJobs.delete(dest)
  }
})
ipcMain.handle('session-zip-default-dir', () => {
  let musicDir
  try { musicDir = app.getPath('music') } catch { musicDir = path.join(app.getPath('home'), 'Music') }
  return path.join(musicDir, 'Unreleased', 'Sessions', 'Downloaded')
})
ipcMain.handle('session-zip-list', (_, dir) => {
  try {
    return fs.readdirSync(dir)
      .filter((f) => f.toLowerCase().endsWith('.zip'))
      .map((f) => ({ filename: f, path: path.join(dir, f), size: fs.statSync(path.join(dir, f)).size }))
  } catch { return [] }
})
ipcMain.handle('session-zip-remove', (_, dir, filename) => {
  const dest = sessionZipTarget(dir, filename)
  if (!dest) return false
  try { fs.unlinkSync(dest); return true } catch { return false }
})

// Lyric clips (Share lyrics → Video): drawn in a hidden window, put together by the on-demand ffmpeg.
const lyricClips = require('./lyricClip').createLyricClips({
  pageUrl: () => (isDev ? 'http://localhost:3018/desktop/clip.html' : require('url').pathToFileURL(path.join(__dirname, '../dist/desktop/clip.html')).href),
  tempDir: () => app.getPath('temp'),
  videosDir: () => app.getPath('videos'),
  ffmpeg: async (onProgress) => {
    if (!resolveFfmpegPath()) {
      try { await downloadTool('ffmpeg', onProgress) } catch (e) { throw new Error(`Could not download the video encoder: ${e.message}`) }
    }
    const found = resolveFfmpegPath()
    if (!found) throw new Error('The video encoder is not installed.')
    return found
  },
  log,
})

// Studio's MP3 export: the rendered mix comes in as WAV bytes and goes through
// the on-demand ffmpeg (downloaded here on first use), never touching disk.
ipcMain.handle('studio-encode-mp3', async (_, { wav, bitrate }) => {
  if (!(wav instanceof Uint8Array) || !wav.length) return { error: 'Nothing to encode' }
  let ffmpegPath = resolveFfmpegPath()
  if (!ffmpegPath) {
    try { await downloadTool('ffmpeg', () => {}) } catch (e) { return { error: `Could not download the MP3 encoder: ${e.message}` } }
    ffmpegPath = resolveFfmpegPath()
    if (!ffmpegPath) return { error: 'The MP3 encoder is not installed.' }
  }
  const rate = /^(128|192|256|320)k$/.test(bitrate) ? bitrate : '320k'
  return new Promise((resolve) => {
    const child = spawn(ffmpegPath, ['-hide_banner', '-nostdin', '-loglevel', 'error', '-f', 'wav', '-i', 'pipe:0', '-codec:a', 'libmp3lame', '-b:a', rate, '-f', 'mp3', 'pipe:1'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    const out = []
    let err = ''
    child.stdout.on('data', (d) => out.push(d))
    child.stderr.on('data', (d) => { err += d.toString() })
    child.on('error', (e) => resolve({ error: e.message }))
    child.on('close', (code) => {
      if (code === 0) resolve({ data: new Uint8Array(Buffer.concat(out)) })
      else resolve({ error: err.trim().split('\n').pop() || `ffmpeg exited with ${code}` })
    })
    child.stdin.on('error', () => {})
    child.stdin.end(Buffer.from(wav.buffer, wav.byteOffset, wav.byteLength))
  })
})

// Studio VST3 plug-ins (see vstHost.js)
vstHost.register({ app, ipcMain, dialog, shell, BrowserWindow, openControls: (key, title) => createFloatWindow('plugin-controls', { key, title }, key) })

ipcMain.handle('offline-remove-track', (_, id) => {
  updateOfflineLibrary((library) => {
    const entry = library.tracks[id]
    if (!entry) return
    deleteOfflineTrackFiles(entry)
    delete library.tracks[id]
  })
  return true
})

// Songs a download is still collecting. Its playlist is saved only once every
// song is in, so until then nothing in the index says they're wanted, and
// another playlist's prune would delete the ones already here.
const offlineTrackHolds = createTrackHolds()
const offlineHoldWindows = new WeakSet()

ipcMain.handle('offline-hold-tracks', (event, songIds) => {
  const { sender } = event
  const owner = sender.id
  if (!offlineHoldWindows.has(sender)) {
    offlineHoldWindows.add(sender)
    // A window that closes or reloads partway never releases its own.
    sender.on('did-navigate', () => offlineTrackHolds.releaseOwner(owner))
    sender.once('destroyed', () => offlineTrackHolds.releaseOwner(owner))
  }
  return offlineTrackHolds.hold(songIds, owner)
})
ipcMain.handle('offline-release-tracks', (_, token) => { offlineTrackHolds.release(token) })

ipcMain.handle('offline-set-playlist', (_, key, songIds, name) => {
  updateOfflineLibrary((library) => {
    library.playlists[key] = { songIds, name, updatedAt: Date.now() }
    // Prune any previously-offline track that's no longer referenced by ANY
    // synced playlist (song was removed from the playlist, or the playlist's
    // song list shrank on resync).
    pruneUnreferencedTracks(library, offlineTrackHolds, deleteOfflineTrackFiles)
  })
  return true
})

ipcMain.handle('offline-remove-playlist', (_, key) => {
  updateOfflineLibrary((library) => {
    delete library.playlists[key]
    pruneUnreferencedTracks(library, offlineTrackHolds, deleteOfflineTrackFiles)
  })
  return true
})

// Moves every downloaded offline audio file from the old folder into the new
// one and repoints the library's localPath entries, so switching folders
// doesn't orphan (or silently re-download) what's already been saved.
ipcMain.handle('offline-set-library-path', async (_, newPath) => {
  const oldPath = getOfflineAudioDir()
  if (!newPath || newPath === oldPath) return { path: oldPath }

  try { fs.mkdirSync(newPath, { recursive: true }) } catch (e) {
    return { error: 'Could not create folder: ' + e.message }
  }

  // One file at a time without blocking the main process: with Sync keeping
  // the whole catalogue, a move to another drive copies gigabytes. The index
  // follows along the way, a few files at a time, so quitting halfway doesn't
  // lose the ones already moved.
  const failed = []
  /** @type {Record<string, string>} */
  let moved = {}
  const saveMoved = () => {
    const batch = moved
    moved = {}
    updateOfflineLibrary((library) => {
      for (const [trackId, newFile] of Object.entries(batch)) {
        if (library.tracks[trackId]) library.tracks[trackId].localPath = newFile
      }
    })
  }
  for (const [trackId, track] of Object.entries(loadOfflineLibrary().tracks)) {
    const oldFile = track.localPath
    if (!oldFile || !fs.existsSync(oldFile)) continue
    const newFile = path.join(newPath, path.basename(oldFile))
    try {
      await fs.promises.rename(oldFile, newFile)
      moved[trackId] = newFile
    } catch (e) {
      // Cross-device moves can fail with EXDEV — fall back to copy + delete.
      try {
        await fs.promises.copyFile(oldFile, newFile)
        await fs.promises.unlink(oldFile)
        moved[trackId] = newFile
      } catch (e2) {
        failed.push(trackId)
      }
    }
    if (Object.keys(moved).length >= 25) saveMoved()
  }
  saveMoved()

  appSettings.offlineLibraryPath = newPath
  saveSettings()

  return failed.length ? { path: newPath, failedCount: failed.length } : { path: newPath }
})

// Where "Add to library" and "Import from a link" put songs: Music/JuiceWRLD
// Library. On Linux without xdg-user-dirs set up, getPath('music') throws.
function libraryImportFolder() {
  let musicDir
  try { musicDir = app.getPath('music') } catch { musicDir = path.join(app.getPath('home'), 'Music') }
  return path.join(musicDir, 'JuiceWRLD Library')
}

ipcMain.handle('scan-library', async (_, folders, previousTracks) => {
  let mm
  try { mm = require('music-metadata') } catch(e) { return { error: 'music-metadata not installed: ' + e.message, tracks: [] } }

  // Keyed by file path so an unchanged file (same size + mtime as last scan)
  // can be reused as-is instead of re-parsing its tags — makes it cheap
  // enough to re-run automatically (see "Auto-refresh changed files" setting)
  // without reparsing an entire library just to pick up a couple of edits.
  const prevByPath = new Map((previousTracks || []).map((t) => [t.filePath, t]))

  // Walk first (cheap directory listing), parse after with a small worker
  // pool — tag parsing is the expensive part, and strictly one-file-at-a-time
  // left the disk and CPU idling in turns. Results land in indexed slots so
  // the track order still matches the walk order exactly.
  const { files, unreadable } = await findAudioFiles(folders, libraryImportFolder(), AUDIO_EXTS)

  const tracks = new Array(files.length)
  const errors = []
  let nextIdx = 0
  const SCAN_CONCURRENCY = 4

  async function scanWorker() {
    while (true) {
      const i = nextIdx++
      if (i >= files.length) return
      const fullPath = files[i]
      const ext = path.extname(fullPath).toLowerCase()
      const prev = prevByPath.get(fullPath)
      if (prev) {
        try {
          const stat = await fs.promises.stat(fullPath)
          if (prev.fileSize === stat.size && prev.lastModified === stat.mtimeMs) {
            tracks[i] = prev
            continue
          }
        } catch {}
      }
      try {
        const metadata = await mm.parseFile(fullPath, { duration: true, skipCovers: true })
        const common = metadata.common
        const format = metadata.format
        const stat = await fs.promises.stat(fullPath)
        tracks[i] = {
          id: 'local-' + fullPath,
          filePath: fullPath,
          ext: ext.slice(1),
          title: common.title || path.basename(fullPath).replace(/\.[^.]+$/, ''),
          artist: (common.artists || []).join(', ') || common.artist || '',
          album: common.album || '',
          albumArtist: common.albumartist || '',
          year: common.year || null,
          trackNumber: common.track?.no || null,
          discNumber: common.disk?.no || null,
          composer: (common.composer || []).join(', '),
          genre: (common.genre || []).join(', '),
          duration: format.duration || 0,
          bitrate: format.bitrate ? Math.round(format.bitrate / 1000) : null,
          sampleRate: format.sampleRate || null,
          fileSize: stat.size,
          lastModified: stat.mtimeMs,
          hasAlbumArt: (common.picture && common.picture.length > 0) ? true : false,
          // A re-parsed file is an *edited* file, not a new one — keep its
          // original added date so "recently added" sorting doesn't reshuffle
          // whenever tags change.
          addedAt: prev?.addedAt ?? Date.now(),
          // Not included: albumArt base64 (loaded on-demand), lyrics
        }
      } catch(e) {
        errors.push({ path: fullPath, error: e.message })
        // Often a file still being written: it's read again next time.
        if (prev) tracks[i] = prev
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(SCAN_CONCURRENCY, files.length) }, scanWorker))

  return { tracks: [...tracks.filter(Boolean), ...unreachableTracks(previousTracks || [], files, unreadable)], errors }
})

// Embedded album art is often full-resolution (1400px+). Returning it raw meant
// the renderer decoded a multi-MB bitmap PER track row and kept it in memory for
// every track — opening the Library tab could pull gigabytes of RAM. Downscale to
// a JPEG thumbnail (longest edge <= maxSize) before handing it to the renderer.
function coverToThumbDataUri(rawBuffer, fallbackFormat, maxSize) {
  try {
    const img = nativeImage.createFromBuffer(rawBuffer)
    if (img.isEmpty()) throw new Error('decode failed')
    const { width, height } = img.getSize()
    const longest = Math.max(width, height)
    const sized = (maxSize && longest > maxSize)
      ? img.resize(width >= height ? { width: maxSize, quality: 'good' } : { height: maxSize, quality: 'good' })
      : img
    return `data:image/jpeg;base64,${sized.toJPEG(82).toString('base64')}`
  } catch {
    // Unsupported format (rare, e.g. webp on some platforms) — fall back to raw.
    return `data:${fallbackFormat};base64,${Buffer.from(rawBuffer).toString('base64')}`
  }
}

// ── Album-art thumbnail cache ────────────────────────────────────────────────
// Extracting a cover means parsing the whole audio file's metadata — far too
// expensive to redo per row per session. Thumbs are cached by
// (path, mtime, size, maxSize): in memory for repeat asks this session, and on
// disk (the finished data-URI string) so covers survive app restarts. An empty
// cache file means "parsed before, no embedded art" so artless files aren't
// re-parsed either. File edits change mtime/size → new key → stale entries are
// simply never read again.
const crypto = require('crypto')
const artCacheDir = path.join(app.getPath('userData'), 'art-thumbs')
const artMemCache = new Map() // key → data URI ('' = known artless); LRU capped
const ART_MEM_MAX = 500

function artMemPut(key, dataUri) {
  artMemCache.delete(key)
  artMemCache.set(key, dataUri)
  if (artMemCache.size > ART_MEM_MAX) artMemCache.delete(artMemCache.keys().next().value)
}

// Async: every Library row asks for its cover, so a sync read here stalled
// every window while a list scrolled.
async function artCacheGet(key) {
  if (artMemCache.has(key)) {
    const hit = artMemCache.get(key)
    artMemPut(key, hit) // refresh LRU position
    return hit
  }
  try {
    const data = await fs.promises.readFile(path.join(artCacheDir, key), 'utf-8')
    artMemPut(key, data)
    return data
  } catch { return undefined }
}

function artCachePut(key, dataUri) {
  artMemPut(key, dataUri)
  try {
    fs.mkdirSync(artCacheDir, { recursive: true })
    fs.writeFileSync(path.join(artCacheDir, key), dataUri)
  } catch {}
}

ipcMain.handle('read-album-art', async (_, filePath, maxSize = 256) => {
  let st
  try { st = await fs.promises.stat(filePath) } catch { return null }
  const key = crypto.createHash('sha1').update(`${filePath}|${st.mtimeMs}|${st.size}|${maxSize}`).digest('hex')
  const cached = await artCacheGet(key)
  if (cached !== undefined) return cached || null

  let mm
  try { mm = require('music-metadata') } catch { return null }
  try {
    const metadata = await mm.parseFile(filePath, { skipCovers: false, duration: false })
    const pic = metadata.common.picture?.[0]
    const uri = pic ? coverToThumbDataUri(Buffer.from(pic.data), pic.format, maxSize) : null
    artCachePut(key, uri || '')
    return uri
  } catch { return null } // transient read/parse error — don't cache the failure
})

ipcMain.handle('read-track-metadata', async (_, filePath) => {
  let mm
  try { mm = require('music-metadata') } catch { return null }
  try {
    const metadata = await mm.parseFile(filePath, { skipCovers: false, duration: true })
    const common = metadata.common
    const format = metadata.format
    const pic = common.picture?.[0]
    // Larger cap here — this feeds the full Now Playing art, not a list thumbnail.
    const albumArt = pic ? coverToThumbDataUri(Buffer.from(pic.data), pic.format, 512) : null
    let fileSize = null
    try { fileSize = fs.statSync(filePath).size } catch {}
    return {
      title: common.title || '',
      artist: (common.artists || []).join(', ') || common.artist || '',
      album: common.album || '',
      albumArtist: common.albumartist || '',
      year: common.year || null,
      trackNumber: common.track?.no || null,
      discNumber: common.disk?.no || null,
      composer: (common.composer || []).join(', '),
      genre: (common.genre || []).join(', '),
      // Additional ID3 text frames the local editor lets the user edit. Most
      // map to string[] in music-metadata (join them); comment is an IComment.
      comment: common.comment?.[0]?.text || (typeof common.comment?.[0] === 'string' ? common.comment[0] : '') || '',
      conductor: (common.conductor || []).join(', '),
      publisher: (common.publisher || []).join(', '),
      copyright: common.copyright || '',
      bpm: common.bpm != null ? String(common.bpm) : '',
      originalArtist: common.originalartist || '',
      remixArtist: (common.remixer || []).join(', '),
      mood: common.mood || '',
      initialKey: common.key || '',
      isrc: (common.isrc || []).join(', '),
      grouping: common.grouping || '',
      subtitle: (common.subtitle || []).join(', '),
      encodedBy: common.encodedby || '',
      // A synced frame has no plain text, and can come first.
      lyrics: common.lyrics?.find((l) => l.text)?.text || '',
      syncedLyrics: common.lyrics?.find(l => l.syncText)?.syncText?.map(s => `[${formatTime(s.timestamp)}]${s.text}`).join('\n') || '',
      albumArt,
      bitrate: format.bitrate ? Math.round(format.bitrate / 1000) : null,
      sampleRate: format.sampleRate || null,
      bitsPerSample: format.bitsPerSample || null,
      channels: format.numberOfChannels || null,
      fileSize,
      duration: format.duration || 0,
    }
  } catch(e) { return { error: e.message } }
})

function formatTime(ms) {
  const total = Math.floor(ms / 1000)
  const min = Math.floor(total / 60).toString().padStart(2, '0')
  const sec = (total % 60).toString().padStart(2, '0')
  const msRem = (ms % 1000).toString().padStart(3, '0')
  return `${min}:${sec}.${msRem}`
}

// Reverse of the [mm:ss.mmm]text reading above — parses LRC-style text back
// into the {text, timeStamp} list a SYLT (synchronised lyrics) ID3 frame
// needs. Mirrors the renderer's parseLrc() regex (lib/lyrics.ts) so anything
// the app considers valid synced lyrics round-trips through writing too.
function parseLrcToSylt(lrc) {
  const timeRegex = /\[(\d{1,2}):(\d{2})[.:](\d{2,3})\]/g
  const lines = []
  for (const rawLine of lrc.split(/\r?\n/)) {
    const matches = [...rawLine.matchAll(timeRegex)]
    if (matches.length === 0) continue
    const text = rawLine.replace(timeRegex, '').trim()
    for (const match of matches) {
      const min = parseInt(match[1], 10)
      const sec = parseInt(match[2], 10)
      const ms = parseInt(match[3].padEnd(3, '0'), 10)
      lines.push({ text, timeStamp: (min * 60 + sec) * 1000 + ms })
    }
  }
  return lines.sort((a, b) => a.timeStamp - b.timeStamp)
}

ipcMain.handle('write-track-metadata', async (_, filePath, metadata) => {
  const ext = path.extname(filePath).toLowerCase()
  if (ext !== '.mp3') return { error: 'Only MP3 metadata writing is supported currently' }
  let NodeID3
  try { NodeID3 = require('node-id3') } catch { return { error: 'node-id3 not installed' } }
  try {
    const tags = {}
    if (metadata.title !== undefined) tags.title = metadata.title
    if (metadata.artist !== undefined) tags.artist = metadata.artist
    if (metadata.album !== undefined) tags.album = metadata.album
    if (metadata.albumArtist !== undefined) tags.performerInfo = metadata.albumArtist
    if (metadata.year !== undefined) tags.year = metadata.year != null ? String(metadata.year) : ''
    if (metadata.trackNumber !== undefined) tags.trackNumber = metadata.trackNumber != null ? String(metadata.trackNumber) : ''
    if (metadata.discNumber !== undefined) tags.partOfSet = metadata.discNumber != null ? String(metadata.discNumber) : ''
    if (metadata.composer !== undefined) tags.composer = metadata.composer
    if (metadata.genre !== undefined) tags.genre = metadata.genre
    // Additional editable text frames. Empty strings clear the frame; comment
    // (COMM) needs the {language,text} object shape, the rest are plain strings.
    if (metadata.comment !== undefined) tags.comment = { language: 'eng', text: metadata.comment || '' }
    if (metadata.conductor !== undefined) tags.conductor = metadata.conductor
    if (metadata.publisher !== undefined) tags.publisher = metadata.publisher
    if (metadata.copyright !== undefined) tags.copyright = metadata.copyright
    if (metadata.bpm !== undefined) tags.bpm = metadata.bpm != null && metadata.bpm !== '' ? String(metadata.bpm) : ''
    if (metadata.originalArtist !== undefined) tags.originalArtist = metadata.originalArtist
    if (metadata.remixArtist !== undefined) tags.remixArtist = metadata.remixArtist
    if (metadata.mood !== undefined) tags.mood = metadata.mood
    if (metadata.initialKey !== undefined) tags.initialKey = metadata.initialKey
    if (metadata.isrc !== undefined) tags.ISRC = metadata.isrc
    if (metadata.grouping !== undefined) tags.contentGroup = metadata.grouping
    if (metadata.subtitle !== undefined) tags.subtitle = metadata.subtitle
    if (metadata.encodedBy !== undefined) tags.encodedBy = metadata.encodedBy
    if (metadata.lyrics !== undefined) tags.unsynchronisedLyrics = { language: 'eng', text: metadata.lyrics }
    if (metadata.syncedLyrics !== undefined) {
      const synced = parseLrcToSylt(metadata.syncedLyrics || '')
      tags.synchronisedLyrics = synced.length ? [{
        language: 'eng',
        timeStampFormat: NodeID3.TagConstants.TimeStampFormat.MILLISECONDS,
        contentType: NodeID3.TagConstants.SynchronisedLyrics.ContentType.LYRICS,
        shortText: 'Synced lyrics',
        synchronisedText: synced,
      }] : []
    }
    if (metadata.albumArtBase64) {
      // albumArtBase64 is a data URL: "data:<mime>;base64,<data>"
      const match = metadata.albumArtBase64.match(/^data:([^;]+);base64,(.+)$/)
      if (match) {
        tags.image = {
          mime: match[1],
          type: { id: 3, name: 'front cover' },
          description: 'Cover',
          imageBuffer: Buffer.from(match[2], 'base64'),
        }
      }
    }
    // Present-but-empty means "this file should end up with no cover", which
    // is distinct from the key being absent ("leave the cover alone").
    const clearImage = metadata.albumArtBase64 !== undefined && !metadata.albumArtBase64

    if (tags.synchronisedLyrics && !tags.synchronisedLyrics.length) delete tags.synchronisedLyrics
    writeId3(NodeID3, filePath, tags, { syncedLyrics: metadata.syncedLyrics !== undefined, image: clearImage })
    return { success: true }
  } catch(e) { return { error: e.message } }
})

ipcMain.handle('load-wrlddata', async () => {
  const filePath = path.join(app.getAppPath(), 'src', 'renderer', 'public', 'wrlddata.json')
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')) } catch { return null }
})

ipcMain.handle('save-wrlddata', async (_, data) => {
  if (app.isPackaged) return { error: 'Read-only in production' }
  const filePath = path.join(app.getAppPath(), 'src', 'renderer', 'public', 'wrlddata.json')
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8')
  return { ok: true }
})
ipcMain.handle('download-to-library', async (_, { url, songName, artist, songPath }) => {
  if (!isAllowedLibraryDownloadHost(url)) return { error: 'Download blocked: untrusted host' }
  const libraryFolder = libraryImportFolder()
  try { fs.mkdirSync(libraryFolder, { recursive: true }) } catch {}

  // Build filename from songPath (keeps original extension)
  const ext = path.extname(songPath || '').toLowerCase() || '.mp3'
  const baseName = (songName || 'track').replace(/[/\\:*?"<>|]/g, '_').trim()

  // Downloaded under a name of its own first: whether the song's name is free
  // depends on what's in the file that has it.
  const tmpPath = path.join(libraryFolder, `${crypto.randomUUID()}.download`)
  let savePath
  try {
    await downloadFile(url, tmpPath)
    savePath = await placeInLibrary(tmpPath, libraryFolder, baseName, ext)
  } catch (e) {
    try { fs.unlinkSync(tmpPath) } catch {}
    return { error: 'Download failed: ' + e.message }
  }

  // Parse metadata
  let mm
  try { mm = require('music-metadata') } catch { return { error: 'music-metadata not installed' } }
  let trackMeta = {}
  try {
    const meta = await mm.parseFile(savePath, { duration: true, skipCovers: true })
    const c = meta.common
    const f = meta.format
    const stat = fs.statSync(savePath)
    trackMeta = {
      id: 'local-' + savePath,
      filePath: savePath,
      ext: ext.slice(1),
      title: c.title || songName || baseName,
      artist: (c.artists || []).join(', ') || c.artist || artist || '',
      album: c.album || '',
      albumArtist: c.albumartist || '',
      year: c.year || null,
      trackNumber: c.track?.no || null,
      discNumber: c.disk?.no || null,
      composer: (c.composer || []).join(', '),
      genre: (c.genre || []).join(', '),
      duration: f.duration || 0,
      bitrate: f.bitrate ? Math.round(f.bitrate / 1000) : null,
      sampleRate: f.sampleRate || null,
      fileSize: stat.size,
      lastModified: stat.mtimeMs,
      hasAlbumArt: (c.picture && c.picture.length > 0) ? true : false,
      addedAt: Date.now(),
    }
  } catch (e) {
    return { error: 'Metadata read failed: ' + e.message }
  }

  // Add to library-data.json
  const libData = loadLibraryData()
  const existingIdx = libData.tracks.findIndex(t => t.id === trackMeta.id)
  if (existingIdx >= 0) {
    libData.tracks[existingIdx] = trackMeta
  } else {
    libData.tracks.push(trackMeta)
  }
  saveLibraryData(libData)

  return { track: trackMeta }
})

// ── Audio format conversion (ffmpeg) ─────────────────────────────────────────
// Local library files can be transcoded to another format via the on-demand
// ffmpeg binary (see the tools section above). The output lands next to the
// source (never overwriting it), inherits tags + embedded cover where the
// target container supports one, and is registered into library-data.json so
// it shows up in the library.

// ── On-demand tool binaries (ffmpeg / yt-dlp) ────────────────────────────────
// Neither binary ships with the app — together they'd add ~100 MB to every
// install for features many users never touch. Instead each is downloaded on
// first use into userData/bin (progress streamed to the requesting window via
// 'tools-download-progress') and reused forever after. In dev the copies inside
// node_modules (ffmpeg-static / youtube-dl-exec, both devDependencies now, so
// absent from packaged builds) serve as a fallback, keeping `electron:dev`
// working without any download.

// SHA256 of each platform/arch .gz asset from the pinned ffmpeg-static release
// (b6.1.1) — computed once against the real GitHub release and hardcoded here,
// so a hijacked redirect or a compromised release asset can't swap in a
// different binary without the checksum catching it before it's ever chmod'd
// or executed.
const FFMPEG_SHA256 = {
  'win32-x64': '8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77',
  'darwin-x64': '929b375c1182d956c51f7ac25e0b2b0411fb01f6f407aa15c9758efeb4242106',
  'darwin-arm64': '8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa',
  'linux-x64': 'bfe8a8fc511530457b528c48d77b5737527b504a3797a9bc4866aeca69c2dffa',
  'linux-arm64': '754a678672298bc68156adff58aa7385a592c2b30b1d0ae8750c45c915c4bac0',
}

const TOOL_SPECS = {
  ffmpeg: {
    // The exact build ffmpeg-static would have bundled, from its own releases.
    // Served gzipped (~40 MB down, ~80 MB on disk).
    url: () => `https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-${process.platform}-${process.arch}.gz`,
    gunzip: true,
    file: process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg',
    sha256: () => FFMPEG_SHA256[`${process.platform}-${process.arch}`] || null,
  },
  ytdlp: {
    // Always the latest release: yt-dlp's site extractors rot quickly, so a
    // fresh copy beats anything pinned. Re-downloading (force:true) is also the
    // fix when a site link fails with an "outdated downloader" error. Since the
    // binary itself can't be pinned, its checksum is instead fetched fresh from
    // the same release's own SHA2-256SUMS asset and verified after download.
    url: () => {
      const name = process.platform === 'win32' ? 'yt-dlp.exe'
        : process.platform === 'darwin' ? 'yt-dlp_macos' : 'yt-dlp'
      return `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${name}`
    },
    checksumFileName: () => (process.platform === 'win32' ? 'yt-dlp.exe' : process.platform === 'darwin' ? 'yt-dlp_macos' : 'yt-dlp'),
    checksumsUrl: () => 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/SHA2-256SUMS',
    gunzip: false,
    file: process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp',
  },
}

function sha256File(filePath) {
  const crypto = require('crypto')
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    const stream = fs.createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('hex')))
    stream.on('error', reject)
  })
}

// Fetches yt-dlp's own SHA2-256SUMS text asset (small, plain HTTPS GET — not
// worth downloadAnyUrl's redirect/gunzip machinery) and returns the hex digest
// for `fileName`, or null if the sums file doesn't mention it.
function fetchYtDlpChecksum(fileName) {
  // GitHub sends "latest" through more than one redirect.
  /** @returns {Promise<string>} */
  const get = (url, hops) => new Promise((resolve) => {
    if (hops > 5 || !url.startsWith('https:')) return resolve('')
    const req = https.get(url, { headers: { 'User-Agent': 'Unreleased-App' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume()
        return resolve(get(new URL(res.headers.location, url).href, hops + 1))
      }
      let body = ''
      res.on('data', (c) => { body += c })
      res.on('end', () => resolve(res.statusCode === 200 ? body : ''))
      res.on('error', () => resolve(''))
    })
    req.setTimeout(30000, () => req.destroy(new Error('Timed out')))
    req.on('error', () => resolve(''))
  })
  return get(TOOL_SPECS.ytdlp.checksumsUrl(), 0).then((body) => {
    const line = body.split('\n').find((l) => l.trim().split(/\s+/)[1] === fileName)
    const match = line && /^([0-9a-f]{64})\s/.exec(line.trim())
    return match ? match[1] : null
  })
}

function toolsDir() {
  return path.join(app.getPath('userData'), 'bin')
}

function downloadedToolPath(tool) {
  const p = path.join(toolsDir(), TOOL_SPECS[tool].file)
  return fs.existsSync(p) ? p : null
}

function devFfmpegPath() {
  let p
  try { p = /** @type {string | null} */ (/** @type {unknown} */ (require('ffmpeg-static'))) } catch { return null }
  if (!p) return null
  if (app.isPackaged) p = p.replace('app.asar', 'app.asar.unpacked')
  return fs.existsSync(p) ? p : null
}

function devYtDlpPath() {
  let dir
  try { dir = path.dirname(require.resolve('youtube-dl-exec/package.json')) } catch { return null }
  if (app.isPackaged) dir = dir.replace('app.asar', 'app.asar.unpacked')
  const p = path.join(dir, 'bin', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp')
  return fs.existsSync(p) ? p : null
}

// Downloaded copy first: it's the one the "update downloader" path refreshes,
// so it must win over a stale dev copy when both exist.
function resolveFfmpegPath() {
  return downloadedToolPath('ffmpeg') || devFfmpegPath()
}

function resolveYtDlpPath() {
  return downloadedToolPath('ytdlp') || devYtDlpPath()
}

// One download per tool at a time; concurrent requests (e.g. the convert dialog
// and the URL-import dialog both open at once) latch onto the same promise —
// only the first caller's progress callback is wired, which is fine because a
// second dialog re-checks tools-status when the handler resolves.
const toolDownloadsInFlight = {}

function downloadTool(tool, onProgress) {
  if (toolDownloadsInFlight[tool]) return toolDownloadsInFlight[tool]
  const spec = TOOL_SPECS[tool]
  const dest = path.join(toolsDir(), spec.file)
  const run = (async () => {
    fs.mkdirSync(toolsDir(), { recursive: true })
    if (spec.gunzip) {
      // Checksums are pinned against the .gz release asset, so it has to be
      // hashed before decompression — download it raw (gunzip:false here),
      // verify, then decompress to `dest` ourselves.
      const gzPath = dest + '.gz'
      await downloadAnyUrl(spec.url(), gzPath, onProgress, 0, false, true)
      const expected = spec.sha256()
      if (!expected) { try { fs.unlinkSync(gzPath) } catch {}; throw new Error(`No pinned checksum for this platform/arch (${process.platform}-${process.arch})`) }
      const actual = await sha256File(gzPath)
      if (actual !== expected) {
        try { fs.unlinkSync(gzPath) } catch {}
        throw new Error(`Checksum mismatch for ${tool} — downloaded file discarded`)
      }
      // pipeline() fails on an error in any stage (a bare pipe() chain only
      // heard the last one, and hung), and the temp name keeps a half-written
      // binary from passing as installed.
      const part = dest + '.part'
      try {
        await require('stream/promises').pipeline(fs.createReadStream(gzPath), require('zlib').createGunzip(), fs.createWriteStream(part))
        fs.renameSync(part, dest)
      } catch (e) {
        try { fs.unlinkSync(part) } catch {}
        throw e
      } finally {
        try { fs.unlinkSync(gzPath) } catch {}
      }
    } else {
      // Checked before it takes the installed copy's place, so an update that
      // fails leaves the downloader that worked.
      const fresh = dest + '.new'
      await downloadAnyUrl(spec.url(), fresh, onProgress, 0, false, true)
      const expected = await fetchYtDlpChecksum(spec.checksumFileName())
      if (!expected) { try { fs.unlinkSync(fresh) } catch {}; throw new Error('Could not fetch yt-dlp release checksum — refusing to trust an unverified binary') }
      const actual = await sha256File(fresh)
      if (actual !== expected) {
        try { fs.unlinkSync(fresh) } catch {}
        throw new Error(`Checksum mismatch for ${tool} — downloaded file discarded`)
      }
      fs.renameSync(fresh, dest)
    }
    if (process.platform !== 'win32') { try { fs.chmodSync(dest, 0o755) } catch {} }
  })()
  toolDownloadsInFlight[tool] = run.finally(() => { delete toolDownloadsInFlight[tool] })
  return toolDownloadsInFlight[tool]
}

// { ffmpeg: bool, ytdlp: bool } — whether each binary is currently runnable
// (downloaded copy or dev fallback).
ipcMain.handle('tools-status', () => ({
  ffmpeg: !!resolveFfmpegPath(),
  ytdlp: !!resolveYtDlpPath(),
}))

// Download the given tools (default: both), skipping any that already resolve
// unless force:true — which re-fetches even a present copy, the "update the
// downloader" path when yt-dlp reports its extractors are stale. Progress
// arrives on 'tools-download-progress' as { tool, percent, received, total,
// done }. Resolves { ok: true } | { error }.
ipcMain.handle('tools-download', async (event, opts) => {
  const { tools, force } = opts || {}
  const wanted = (Array.isArray(tools) && tools.length ? tools : ['ytdlp', 'ffmpeg'])
    .filter(t => TOOL_SPECS[t])
  for (const tool of wanted) {
    const present = tool === 'ffmpeg' ? resolveFfmpegPath() : resolveYtDlpPath()
    if (present && !force) continue
    let lastPct = -1
    const emit = (percent, received, total) => {
      if (percent === lastPct) return
      lastPct = percent
      if (!event.sender.isDestroyed()) {
        event.sender.send('tools-download-progress', { tool, percent, received, total, done: false })
      }
    }
    try {
      await downloadTool(tool, emit)
    } catch (e) {
      const label = tool === 'ytdlp' ? 'the downloader' : 'the audio converter'
      return { error: `Could not download ${label}: ${e.message}` }
    }
    if (!event.sender.isDestroyed()) {
      event.sender.send('tools-download-progress', { tool, percent: 100, done: true })
    }
  }
  return { ok: true }
})

// Target format → { file extension, codec-arg builder, whether the container
// can carry an embedded cover }. `bitrate` is only consulted for lossy codecs.
// libvorbis rejects CBR (`-b:a`) on some inputs (e.g. mono) with "encoder setup
// failed" — it wants VBR quality instead, so map the requested bitrate onto a
// vorbis quality level (-q:a 0..10).
const VORBIS_QUALITY = { '320k': 9, '256k': 8, '192k': 6, '128k': 4 }

const CONVERT_FORMATS = {
  mp3:  { ext: 'mp3',  cover: true,  codec: (br) => ['-c:a', 'libmp3lame', '-b:a', br] },
  m4a:  { ext: 'm4a',  cover: true,  codec: (br) => ['-c:a', 'aac', '-b:a', br] },
  alac: { ext: 'm4a',  cover: true,  codec: ()   => ['-c:a', 'alac'] },
  flac: { ext: 'flac', cover: true,  codec: ()   => ['-c:a', 'flac'] },
  wav:  { ext: 'wav',  cover: false, codec: ()   => ['-c:a', 'pcm_s16le'] },
  ogg:  { ext: 'ogg',  cover: false, codec: (br) => ['-c:a', 'libvorbis', '-q:a', String(VORBIS_QUALITY[br] ?? 6)] },
  opus: { ext: 'opus', cover: false, codec: (br) => ['-c:a', 'libopus', '-b:a', br] },
}

// Pick an output path next to the source that clobbers neither an existing file
// nor the source itself (matters most for same-format re-encodes, where the
// natural name collides with the input).
function uniqueConvertPath(dir, base, ext, srcPath) {
  const src = path.resolve(srcPath)
  let candidate = path.join(dir, `${base}.${ext}`)
  if (path.resolve(candidate) !== src && !fs.existsSync(candidate)) return candidate
  candidate = path.join(dir, `${base} (converted).${ext}`)
  let n = 1
  while (path.resolve(candidate) === src || fs.existsSync(candidate)) {
    candidate = path.join(dir, `${base} (converted ${++n}).${ext}`)
  }
  return candidate
}

// Remote ALAC (and a local file played before ffmpeg was installed) is
// transcoded to a cached FLAC. The renderer then points the audio element at
// that file. Not ALAC resolves {}.
ipcMain.handle('prepare-playback', async (_event, { url } = {}) => {
  if (!url || typeof url !== 'string') return {}
  try {
    return await alacPlayback().prepare(url)
  } catch (e) {
    return { error: e.message || 'Could not prepare this file' }
  }
})

ipcMain.handle('convert-audio', async (event, { id, filePath, format, bitrate, stripMetadata }) => {
  const spec = CONVERT_FORMATS[format]
  if (!spec) return { error: `Unsupported target format: ${format}` }
  if (!filePath || !fs.existsSync(filePath)) return { error: 'Source file not found' }

  const ffmpegPath = resolveFfmpegPath()
  if (!ffmpegPath) return { error: 'The audio converter is not installed — reopen this dialog to download it.' }

  let mm
  try { mm = require('music-metadata') } catch { return { error: 'music-metadata not installed' } }

  // Total duration drives the progress percentage.
  let durationSec = 0
  try {
    const probe = await mm.parseFile(filePath, { duration: true, skipCovers: true })
    durationSec = probe.format.duration || 0
  } catch {}

  const dir = path.dirname(filePath)
  const base = path.basename(filePath, path.extname(filePath))
  const outPath = uniqueConvertPath(dir, base, spec.ext, filePath)

  const br = bitrate || '256k'
  const args = ['-hide_banner', '-nostdin', '-y', '-i', filePath]
  // When stripping, drop the cover (and everything else) — keep only audio.
  const keepCover = spec.cover && !stripMetadata
  if (keepCover) {
    // Keep audio + carry the cover (an "attached_pic" video stream) if present;
    // `?` makes the video mapping optional so cover-less files don't fail.
    args.push('-map', '0:a', '-map', '0:v?', '-c:v', 'copy')
  } else {
    args.push('-map', '0:a')
  }
  // -map_metadata -1 wipes tags; also drop chapters so nothing identifying
  // survives. Otherwise inherit the source's tags (-map_metadata 0).
  args.push('-map_metadata', stripMetadata ? '-1' : '0')
  if (stripMetadata) args.push('-map_chapters', '-1')
  args.push(...spec.codec(br))
  // Machine-readable progress on stdout; keep stderr for the failure message.
  args.push('-progress', 'pipe:1', '-nostats', outPath)

  const { spawn } = require('child_process')

  try {
    await new Promise((resolve, reject) => {
      const ff = spawn(ffmpegPath, args, { windowsHide: true })
      let stderr = ''
      ff.on('error', reject)
      ff.stderr.on('data', (d) => {
        stderr += d.toString()
        if (stderr.length > 8000) stderr = stderr.slice(-8000)
      })
      ff.stdout.on('data', (d) => {
        if (durationSec <= 0) return
        const matches = [...d.toString().matchAll(/out_time_us=(\d+)/g)]
        if (!matches.length) return
        const us = parseInt(matches[matches.length - 1][1], 10)
        const percent = Math.max(1, Math.min(99, Math.round((us / 1e6 / durationSec) * 100)))
        if (!event.sender.isDestroyed()) event.sender.send('convert-progress', { id, percent })
      })
      ff.on('close', (code) => {
        if (code === 0) return resolve()
        const tail = stderr.split('\n').map(l => l.trim()).filter(Boolean).slice(-3).join(' ')
        reject(new Error(tail || `ffmpeg exited with code ${code}`))
      })
    })
  } catch (e) {
    try { fs.unlinkSync(outPath) } catch {} // clean up any partial output
    return { error: 'Conversion failed: ' + e.message }
  }

  // Build a library entry for the new file (mirrors scan-library's shape).
  let trackMeta
  try {
    const meta = await mm.parseFile(outPath, { duration: true, skipCovers: true })
    const c = meta.common
    const f = meta.format
    const stat = fs.statSync(outPath)
    trackMeta = {
      id: 'local-' + outPath,
      filePath: outPath,
      ext: spec.ext,
      title: c.title || base,
      artist: (c.artists || []).join(', ') || c.artist || '',
      album: c.album || '',
      albumArtist: c.albumartist || '',
      year: c.year || null,
      trackNumber: c.track?.no || null,
      discNumber: c.disk?.no || null,
      composer: (c.composer || []).join(', '),
      genre: (c.genre || []).join(', '),
      duration: f.duration || 0,
      bitrate: f.bitrate ? Math.round(f.bitrate / 1000) : null,
      sampleRate: f.sampleRate || null,
      fileSize: stat.size,
      lastModified: stat.mtimeMs,
      hasAlbumArt: !!(c.picture && c.picture.length > 0),
      addedAt: Date.now(),
    }
  } catch (e) {
    // The file converted fine; only the re-read failed. Report success with the
    // path so the UI can still point the user at it.
    return { outPath, warning: 'Converted, but metadata could not be read: ' + e.message }
  }

  const libData = loadLibraryData()
  const existingIdx = libData.tracks.findIndex(t => t.id === trackMeta.id)
  if (existingIdx >= 0) libData.tracks[existingIdx] = trackMeta
  else libData.tracks.push(trackMeta)
  saveLibraryData(libData)

  if (!event.sender.isDestroyed()) event.sender.send('convert-progress', { id, percent: 100 })
  return { track: trackMeta, outPath }
})


// ── URL import (direct audio files + yt-dlp for everything else) ─────────────
// Takes any http(s) URL and gets audio from it into the library. Two modes,
// picked automatically:
//   • direct file  — the URL serves an audio file (by extension, or by
//     Content-Type when the path has no useful extension). Downloaded byte-for
//     -byte, no re-encode, keeping whatever format it already is.
//   • site link    — anything else goes to yt-dlp, which covers YouTube plus
//     ~1800 other sites; audio is extracted to the requested format with the
//     thumbnail embedded as cover art.
// Either way the file lands in the same Music/JuiceWRLD Library folder as
// download-to-library and is registered in library-data.json, so it shows up
// like any other local track.

// yt-dlp resolution lives with the other on-demand tools — see the
// "On-demand tool binaries" section above resolveFfmpegPath.

// format id → { yt-dlp --audio-format value, final file extension, is it lossy
// (so a target bitrate applies) }.
const YT_AUDIO_FORMATS = {
  mp3:  { fmt: 'mp3',    ext: 'mp3',  lossy: true },
  m4a:  { fmt: 'm4a',    ext: 'm4a',  lossy: true },
  alac: { fmt: 'alac',   ext: 'm4a',  lossy: false },
  opus: { fmt: 'opus',   ext: 'opus', lossy: true },
  ogg:  { fmt: 'vorbis', ext: 'ogg',  lossy: true },
  flac: { fmt: 'flac',   ext: 'flac', lossy: false },
  wav:  { fmt: 'wav',    ext: 'wav',  lossy: false },
}

// Pick a name inside `dir` that doesn't clobber an existing file.
function uniqueLibraryPath(dir, base, ext) {
  let candidate = path.join(dir, `${base}.${ext}`)
  let n = 1
  while (fs.existsSync(candidate)) candidate = path.join(dir, `${base} (${++n}).${ext}`)
  return candidate
}

// Extensions that mean "this URL IS the audio file" — fetch it directly rather
// than paying yt-dlp's page-scrape cost for a plain file link.
const DIRECT_AUDIO_EXTS = ['mp3', 'm4a', 'aac', 'flac', 'wav', 'ogg', 'oga', 'opus', 'wma', 'aiff', 'aif', 'alac']

// Content-Type → extension, for direct links whose path carries no usable
// extension (CDN/query-string downloads). Only audio/* types belong here — a
// text/html response means it's a page, which is yt-dlp's job.
const AUDIO_MIME_EXT = {
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3',
  'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/flac': 'flac', 'audio/x-flac': 'flac',
  'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav',
  'audio/ogg': 'ogg', 'application/ogg': 'ogg',
  'audio/opus': 'opus',
}

function directExtFromUrl(u) {
  try {
    const ext = (new URL(u).pathname.split('.').pop() || '').toLowerCase()
    return DIRECT_AUDIO_EXTS.includes(ext) ? ext : null
  } catch { return null }
}

// HEAD the URL to see whether it serves audio. Resolves an extension when it
// does, else null (→ hand the URL to yt-dlp). Never rejects: any failure here
// just means "not provably a direct file", and the yt-dlp path is the correct
// fallback anyway.
function probeAudioUrl(u, depth = 0) {
  return new Promise((resolve) => {
    if (depth > 4) return resolve(null)
    let parsed
    try { parsed = new URL(u) } catch { return resolve(null) }
    const mod = parsed.protocol === 'http:' ? require('http') : require('https')
    const req = mod.request({
      method: 'HEAD',
      hostname: parsed.hostname,
      port: parsed.port || undefined,
      path: parsed.pathname + parsed.search,
      headers: { 'User-Agent': 'Unreleased-App' },
    }, (res) => {
      res.resume()
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        return resolve(probeAudioUrl(new URL(res.headers.location, u).href, depth + 1))
      }
      if (res.statusCode !== 200) return resolve(null)
      const type = String(res.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
      resolve(AUDIO_MIME_EXT[type] || null)
    })
    req.on('error', () => resolve(null))
    req.setTimeout(8000, () => { req.destroy(); resolve(null) })
    req.end()
  })
}

// Like downloadFile above, but for arbitrary user-supplied URLs: handles http
// as well as https, preserves a non-default port, and follows the full set of
// redirect codes. Kept separate so the updater/offline paths keep using the
// helper they were written against. gunzip:true decompresses on the way to
// disk (the ffmpeg release assets are served as .gz); progress still tracks
// the compressed byte count, which is what content-length describes.
function downloadAnyUrl(url, dest, onProgress, depth = 0, gunzip = false, httpsOnly = false) {
  const tmp = dest + '.part'
  return new Promise((resolve, reject) => {
    if (depth > 5) return reject(new Error('Too many redirects'))
    let parsed
    try { parsed = new URL(url) } catch { return reject(new Error('Invalid URL')) }
    if (httpsOnly && parsed.protocol !== 'https:') return reject(new Error('Refused non-HTTPS URL/redirect: ' + url))
    const mod = parsed.protocol === 'http:' ? require('http') : require('https')
    const req = mod.get({
      hostname: parsed.hostname,
      port: parsed.port || undefined,
      path: parsed.pathname + parsed.search,
      headers: { 'User-Agent': 'Unreleased-App' },
    }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume()
        return resolve(downloadAnyUrl(new URL(res.headers.location, url).href, dest, onProgress, depth + 1, gunzip, httpsOnly))
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode}`)) }
      const total = parseInt(res.headers['content-length'] || '0', 10)
      let received = 0
      const out = fs.createWriteStream(tmp)
      const sink = gunzip ? require('zlib').createGunzip() : out
      if (gunzip) sink.pipe(out)
      const fail = (err) => {
        sink.destroy()
        out.destroy()
        try { fs.unlinkSync(tmp) } catch {}
        reject(err)
      }
      res.on('data', (chunk) => {
        received += chunk.length
        if (onProgress) onProgress(total > 0 ? Math.round(received / total * 100) : 0, received, total)
      })
      res.pipe(sink)
      out.on('finish', () => {
        if (total > 0 && received !== total) return fail(new Error(`Truncated download: got ${received} of ${total} bytes`))
        try { fs.renameSync(tmp, dest) } catch (e) { return fail(e) }
        resolve()
      })
      sink.on('error', fail)
      out.on('error', fail)
      res.on('error', fail)
      // An abort mid-body may surface on the request alone.
      req.on('error', fail)
    })
    req.on('error', reject)
    req.setTimeout(60000, () => req.destroy(new Error('Timed out')))
  })
}

// Lets the renderer show the one-time download page the moment the dialog
// opens, instead of a bare error after a failed attempt. Direct file downloads
// don't actually need either binary, but gating up front keeps the flow simple
// and the binaries are needed for every site link anyway. Freshness (whether
// yt-dlp's extractors still work) can't be known without a real request, so
// that's surfaced reactively via `needsUpdate` below.
ipcMain.handle('url-import-status', () => {
  const missing = []
  if (!resolveYtDlpPath()) missing.push('ytdlp')
  if (!resolveFfmpegPath()) missing.push('ffmpeg')
  if (missing.length) return { available: false, reason: 'needs-download', missing }
  return { available: true }
})

// yt-dlp prints this family of phrases when a failure is likely caused by a
// site-side change its extractor doesn't understand yet — as opposed to a
// bad URL, a private/deleted video, or a network hiccup. When it matches, the
// renderer shows a distinct "needs an update" page whose button re-downloads
// the latest yt-dlp (tools-download with force:true) rather than a plain
// error the user might retry forever.
function looksOutdated(stderr) {
  return /yt-dlp(?:\.exe)? -U\b|update-to\b|on the latest version|yt-dlp is outdated|please update yt-dlp/i.test(stderr)
}

ipcMain.handle('url-import', async (event, { id, url, format, bitrate }) => {
  const spec = YT_AUDIO_FORMATS[format] || YT_AUDIO_FORMATS.mp3
  const target = String(url || '').trim()
  if (!/^https?:\/\//i.test(target)) {
    return { error: 'Enter a valid URL starting with http:// or https://' }
  }

  let mm
  try { mm = require('music-metadata') } catch { return { error: 'music-metadata not installed' } }

  const libraryFolder = libraryImportFolder()
  try { fs.mkdirSync(libraryFolder, { recursive: true }) } catch {}

  const emit = (percent, stage) => {
    if (!event.sender.isDestroyed()) event.sender.send('url-import-progress', { id, percent, stage })
  }

  // Direct file link, or a page for yt-dlp to extract from? Extension first
  // (free); only pay for a HEAD request when the path doesn't say.
  let directExt = directExtFromUrl(target)
  if (!directExt) {
    emit(1, 'probe')
    directExt = await probeAudioUrl(target)
  }

  let savePath, finalExt, base

  if (directExt) {
    // ── Direct file: fetch the bytes as-is, no re-encode ──────────────────
    finalExt = directExt
    let rawName = 'audio'
    try {
      rawName = decodeURIComponent(path.basename(new URL(target).pathname)) || 'audio'
    } catch {}
    base = path.basename(rawName, path.extname(rawName)).replace(/[/\\:*?"<>|]/g, '_').trim() || 'audio'
    savePath = uniqueLibraryPath(libraryFolder, base, finalExt)

    try {
      await downloadAnyUrl(target, savePath, (percent) => {
        emit(Math.max(1, Math.min(99, percent)), 'download')
      })
    } catch (e) {
      return { error: 'Download failed: ' + e.message }
    }
  } else {
    // ── Site link: hand off to yt-dlp ─────────────────────────────────────
    const ytDlpPath = resolveYtDlpPath()
    if (!ytDlpPath) return { error: 'The downloader component is not installed — reopen this dialog to download it.' }
    const ffmpegPath = resolveFfmpegPath()
    if (!ffmpegPath) return { error: 'The audio converter is not installed — reopen this dialog to download it.' }

    // Download into a throwaway dir so exactly one produced file is easy to
    // find, regardless of how yt-dlp renders the title into the filename.
    const os = require('os')
    let tmpDir
    try { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'urlimport-')) } catch (e) {
      return { error: 'Could not create a temp folder: ' + e.message }
    }

    const args = [
      target,
      '-f', 'bestaudio/best',
      '-x',
      '--audio-format', spec.fmt,
      '--embed-thumbnail',
      '--embed-metadata',
      '--no-playlist',
      '--newline',
      '--no-color',
      '--ffmpeg-location', path.dirname(ffmpegPath),
      '-o', path.join(tmpDir, '%(title).150B.%(ext)s'),
    ]
    // Target bitrate only meaningfully applies to lossy encoders.
    if (spec.lossy && bitrate) args.push('--audio-quality', String(bitrate).replace('k', 'K'))

    const { spawn } = require('child_process')

    try {
      await new Promise((resolve, reject) => {
        const yt = spawn(ytDlpPath, args, { windowsHide: true })
        let stderr = ''
        yt.on('error', reject)
        const onData = (buf) => {
          const text = buf.toString()
          // Download lines: "[download]  42.7% of 3.20MiB at ...". Map the raw
          // download progress into 0–90%, leaving headroom for post-processing.
          const m = [...text.matchAll(/\[download\]\s+([\d.]+)%/g)]
          if (m.length) {
            const pct = parseFloat(m[m.length - 1][1])
            if (!Number.isNaN(pct)) emit(Math.max(1, Math.min(90, Math.round(pct * 0.9))), 'download')
          }
          if (/\[ExtractAudio\]/.test(text)) emit(93, 'extract')
          if (/\[EmbedThumbnail\]|\[Metadata\]/.test(text)) emit(96, 'finalize')
        }
        yt.stdout.on('data', onData)
        yt.stderr.on('data', (d) => {
          stderr += d.toString()
          if (stderr.length > 8000) stderr = stderr.slice(-8000)
          onData(d)
        })
        yt.on('close', (code) => {
          if (code === 0) return resolve()
          const tail = stderr.split('\n').map(l => l.trim())
            .filter(l => l && !l.startsWith('[download]')).slice(-3).join(' ')
          const err = new Error(tail || `yt-dlp exited with code ${code}`)
          if (looksOutdated(stderr)) /** @type {Error & { needsUpdate?: boolean }} */ (err).needsUpdate = true
          reject(err)
        })
      })
    } catch (e) {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
      if (e.needsUpdate) {
        return {
          error: 'This link needs a newer downloader — update it below and try again.',
          needsUpdate: true,
        }
      }
      return { error: 'Download failed: ' + e.message }
    }

    // Locate the produced audio file (prefer the target extension; fall back
    // to whatever single file landed in the temp dir).
    let produced
    try {
      const files = fs.readdirSync(tmpDir).filter(f => !f.endsWith('.part'))
      produced = files.find(f => f.toLowerCase().endsWith('.' + spec.ext)) || files[0]
    } catch {}
    if (!produced) {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
      return { error: 'Download finished but no audio file was produced.' }
    }
    const producedPath = path.join(tmpDir, produced)
    finalExt = (path.extname(produced).slice(1) || spec.ext).toLowerCase()
    base = path.basename(produced, path.extname(produced)).replace(/[/\\:*?"<>|]/g, '_').trim() || 'audio'
    savePath = uniqueLibraryPath(libraryFolder, base, finalExt)

    // Move out of the temp dir; rename can fail across volumes, so copy+unlink.
    try { fs.renameSync(producedPath, savePath) }
    catch { try { fs.copyFileSync(producedPath, savePath); fs.unlinkSync(producedPath) } catch (e) {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
      return { error: 'Could not save the file into the library: ' + e.message }
    } }
    try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
  }

  // Build a library entry (mirrors scan-library / convert-audio shape).
  let trackMeta
  try {
    const meta = await mm.parseFile(savePath, { duration: true, skipCovers: true })
    const c = meta.common
    const f = meta.format
    const stat = fs.statSync(savePath)
    trackMeta = {
      id: 'local-' + savePath,
      filePath: savePath,
      ext: finalExt,
      title: c.title || base,
      artist: (c.artists || []).join(', ') || c.artist || '',
      album: c.album || '',
      albumArtist: c.albumartist || '',
      year: c.year || null,
      trackNumber: c.track?.no || null,
      discNumber: c.disk?.no || null,
      composer: (c.composer || []).join(', '),
      genre: (c.genre || []).join(', '),
      duration: f.duration || 0,
      bitrate: f.bitrate ? Math.round(f.bitrate / 1000) : null,
      sampleRate: f.sampleRate || null,
      fileSize: stat.size,
      lastModified: stat.mtimeMs,
      hasAlbumArt: !!(c.picture && c.picture.length > 0),
      addedAt: Date.now(),
    }
  } catch (e) {
    return { outPath: savePath, warning: 'Downloaded, but metadata could not be read: ' + e.message }
  }

  const libData = loadLibraryData()
  const existingIdx = libData.tracks.findIndex(t => t.id === trackMeta.id)
  if (existingIdx >= 0) libData.tracks[existingIdx] = trackMeta
  else libData.tracks.push(trackMeta)
  saveLibraryData(libData)

  emit(100, 'done')
  return { track: trackMeta, outPath: savePath }
})


ipcMain.handle('open-discord-login', (_, authorizeUrl) => {
  // Guard against a compromised renderer handing this an arbitrary URL — this
  // window has no preload script, but it's still an in-app popup a user would
  // trust, so it's worth pinning to Discord's real OAuth origin.
  try {
    if (new URL(authorizeUrl).origin !== 'https://discord.com') return Promise.resolve(null)
  } catch {
    return Promise.resolve(null)
  }
  return new Promise((resolve) => {
    const loginWin = new BrowserWindow({
      width: 520, height: 720,
      parent: mainWindow || undefined,
      modal: false,
      title: 'Log in with Discord',
      webPreferences: { nodeIntegration: false, contextIsolation: true },
    })
    loginWin.setMenu(null)
    loginWin.loadURL(authorizeUrl)

    const CALLBACK_HOST = 'player.juicewrldapi.com'
    const CALLBACK_PATH = '/auth/discord/callback'

    const intercept = (event, url) => {
      try {
        const parsed = new URL(url)
        if (parsed.hostname === CALLBACK_HOST && parsed.pathname === CALLBACK_PATH) {
          // The app exchanges the code itself; don't let the web player's
          // callback page load and spend it first.
          event.preventDefault()
          const code = parsed.searchParams.get('code')
          const state = parsed.searchParams.get('state')
          loginWin.close()
          resolve(code && state ? { code, state } : null)
        }
      } catch {}
    }

    loginWin.webContents.on('will-navigate', intercept)
    loginWin.webContents.on('will-redirect', intercept)
    loginWin.on('closed', () => resolve(null))
  })
})

// Discord sign-in in the default browser, where the user is usually already
// signed in to Discord or has a password manager (see discordLogin.js). The
// window above stays as the fallback.
const discordBrowserLogin = createDiscordBrowserLogin({
  openExternal: (url) => shell.openExternal(url),
  onDone: () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  },
})
ipcMain.handle('discord-browser-login-start', () => discordBrowserLogin.start())
ipcMain.handle('discord-browser-login-wait', (_, authorizeUrl) => discordBrowserLogin.wait(String(authorizeUrl || '')))
ipcMain.handle('discord-browser-login-cancel', () => { discordBrowserLogin.cancel() })

const websiteLogin = createWebsiteLogin({
  openExternal: (url) => shell.openExternal(url),
  onDone: () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  },
})
ipcMain.handle('website-login-start', () => websiteLogin.start())
ipcMain.handle('website-login-wait', (_, targetUrl) => websiteLogin.wait(String(targetUrl || '')))
ipcMain.handle('website-login-cancel', () => { websiteLogin.cancel() })

// The Lite version (see liteVersion.js).
const lite = createLite({
  exe: litePath({ packaged: app.isPackaged, resources: process.resourcesPath, root: path.join(__dirname, '..') }),
  // A dev run's exe is a bare electron.exe, which can't be gone back to.
  appPath: app.isPackaged ? process.execPath : null,
})
/** Lite asked for the full app while this launch was still starting it. */
let fullVersionAsked = false

function setLiteVersion(on) {
  // A dev run shares its settings with the installed app.
  if (!app.isPackaged || appSettings.liteVersion === on) return
  appSettings.liteVersion = on
  saveSettings()
}

// Leaves Lite as the only one running. An update installed on the way out would
// close it again, so a downloaded one waits for the next launch.
function quitForLite() {
  autoUpdater.autoInstallOnAppQuit = false
  betaInstallerPath = null
  updateDownloadedPending = false
  // Its entries (Next song, Search…) only work in this app.
  try { app.setUserTasks([]) } catch {}
  app.quit()
}

// Before the update check: installing one closes a Lite that is open.
async function liteIsOpen() {
  if (!app.isPackaged || isSmokeTest) return false
  if (asksForFull(process.argv)) setLiteVersion(false)
  return appSettings.liteVersion && lite.available() && lite.bringForward()
}

// Resolves true when Lite took this launch over. Any trouble opens the app.
async function openLite() {
  if (!app.isPackaged || isSmokeTest || isQuitting || !appSettings.liteVersion || !lite.available()) return false
  try {
    await lite.start()
    return !fullVersionAsked
  } catch (e) {
    log('Lite version failed to start:', e.message)
    return false
  }
}

ipcMain.handle('lite-available', () => lite.available())
ipcMain.handle('lite-challenge', () => lite.challenge())
ipcMain.handle('lite-switch', async (_, code) => {
  try {
    await lite.start(typeof code === 'string' && code ? code : null)
  } catch (e) {
    log('Lite version failed to start:', e.message)
    return { ok: false, error: e.message }
  }
  setLiteVersion(true)
  // After the page has its answer.
  setImmediate(quitForLite)
  return { ok: true }
})

// Passkey sign-in and setup run in a window of their own that Chromium treats
// as https://player.juicewrldapi.com (see passkey.js for why and how).
registerPasskeyIpc({ ipcMain, BrowserWindow, session, getMainWindow: () => mainWindow, iconPath, isDev })

ipcMain.handle('select-image-file', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
    title: 'Select album art',
  })
  if (result.canceled || !result.filePaths[0]) return null
  try {
    const buf = fs.readFileSync(result.filePaths[0])
    const ext = path.extname(result.filePaths[0]).toLowerCase()
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg'
    return `data:${mime};base64,${buf.toString('base64')}`
  } catch { return null }
})

// Fetches a remote image (e.g. an API cover URL the CoverPickerModal hands
// back) and returns it as a resized JPEG data URL ready to embed as album art.
// Done in the main process so it isn't subject to the renderer's CORS rules,
// and normalised through coverToThumbDataUri so a huge source image doesn't
// bloat the MP3 tag — the same 640px cap the editor's own art uses. Returns
// { error } on failure so the renderer can surface it.
ipcMain.handle('fetch-image-as-data-url', async (_, url) => {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return { error: 'Invalid image URL' }
  try {
    const buf = await fetchImageBuffer(url)
    return { dataUrl: coverToThumbDataUri(buf, 'image/jpeg', 640) }
  } catch (e) {
    return { error: e.message || 'Failed to fetch image' }
  }
})

// ── Update before launch ──────────────────────────────────────────────────────
// The app the user sees is always the latest build. A packaged launch shows a
// small updating window (electron/updating/) instead of the app, checks the
// feed, and when there is a newer build downloads it and runs its installer
// right there; the installer reopens the app on the new version (see
// installUpdateAndRestart). The main window is only created once there is
// nothing to install. With auto-download off none of this runs: the app opens
// at once and offers the update the old way. A check that takes too long, a
// stalled download or an installer that never takes over opens the app
// anyway (launchUpdate.js), and the work finishes in the background with the
// usual "Update ready" prompt.
const LAUNCH_CHECK_TIMEOUT_MS = 10 * 1000
const LAUNCH_STALL_TIMEOUT_MS = 30 * 1000
const LAUNCH_INSTALL_TIMEOUT_MS = 20 * 1000
let updatingWindow = null
// The gate while a launch waits on the update check (createLaunchGate), else null.
let launchGate = null

// Resolves once the window has painted, so the user sees every step, or after
// 2 s so a page that never paints can't hold the launch. `status` opens it in
// that update-status state instead of "Checking for updates".
function showUpdatingWindow({ status = '' } = {}) {
  const win = updatingWindow = new BrowserWindow({
    width: 300, height: 360,
    resizable: false, maximizable: false, fullscreenable: false,
    title: 'Unreleased',
    backgroundColor: '#0a0a0a', icon: iconPath, frame: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'updatingPreload.js'),
      nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true,
      spellcheck: false, devTools: false,
      // Keeps painting when covered, for the stand-in's capture of it.
      backgroundThrottling: false,
    },
  })
  win.on('closed', () => { if (updatingWindow === win) updatingWindow = null })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.once('ready-to-show', () => { if (!win.isDestroyed()) win.show() })
  win.loadFile(path.join(__dirname, 'updating', 'index.html'), { query: { version: app.getVersion(), ...(status ? { status } : {}) } })
  return new Promise((resolve) => {
    win.once('ready-to-show', () => resolve())
    setTimeout(() => resolve(), 2000)
  })
}

function closeUpdatingWindow() {
  if (updatingWindow && !updatingWindow.isDestroyed()) updatingWindow.close()
}

// Resolves when the main window may open: true when this launch checked for
// updates itself, false when it skipped the check.
async function updateBeforeLaunch() {
  if (isDev || isSmokeTest || !appSettings.autoDownload) return false
  // A Mac update is installed by hand from its DMG (checkMacUpdate), so don't
  // hold the launch for it: the startup check runs once the app is open.
  if (process.platform === 'darwin') return false
  // The last update install didn't take (it failed, or its UAC prompt was
  // turned down). Open the app and leave the update to its prompt this time,
  // instead of failing out of sight at every launch.
  if (updateInstallDidNotTake) {
    log(`Update to ${updateInstallDidNotTake} didn't install last time; opening the app first`)
    return false
  }
  await showUpdatingWindow()
  // This is the new version on screen, if an update just installed.
  releaseInstallStandIn()
  const gate = launchGate = createLaunchGate({
    check: async () => {
      log('Checking for updates (launch)...')
      updateCheckInProgress = true
      try {
        // Same order as runUpdateCheck: a beta user's gated list comes first.
        if (await checkBetaUpdate()) return
        const result = await autoUpdater.checkForUpdates()
        // update-downloaded fires before this resolves and hands off to the
        // installer through launchGate.install().
        if (result?.downloadPromise) await result.downloadPromise
      } finally {
        updateCheckInProgress = false
      }
    },
    install: installUpdateAndRestart,
    log,
    checkTimeoutMs: LAUNCH_CHECK_TIMEOUT_MS,
    stallTimeoutMs: LAUNCH_STALL_TIMEOUT_MS,
    installTimeoutMs: LAUNCH_INSTALL_TIMEOUT_MS,
  })
  await gate.opened
  if (launchGate === gate) launchGate = null
  // It stays up as a splash until the app is on screen (launchApp).
  if (updatingWindow && !updatingWindow.isDestroyed()) updatingWindow.webContents.send('update-status', { type: 'starting' })
  return true
}

// The app itself: main window, Desktop, tray, Discord and the background update
// checks.
function launchApp(checkedForUpdates) {
  // Closing the updating window while it waited quits the app.
  if (isQuitting) return
  createWindow()
  mainWindow.once('ready-to-show', () => {
    closeUpdatingWindow()
    releaseInstallStandIn()
  })
  if (isSmokeTest) return
  mainWindow.once('ready-to-show', prepareMiniPlayer)
  startDesktop()
  createTray()
  setJumpList()
  discordRpc.setOnConnected(() => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('discord-rpc-connected')
  })
  discordRpc.setEnabled(appSettings.discordRpcEnabled !== false)

  if (!isDev) {
    if (!checkedForUpdates) mainWindow.once('ready-to-show', () => runUpdateCheck('startup'))
    // Covers the app being left open for a long session (periodic) and a
    // laptop waking from sleep after the interval would've otherwise elapsed
    // unnoticed in the background — resume fires even if the OS suspended
    // the interval timer along with everything else while asleep.
    setInterval(() => runUpdateCheck('periodic'), UPDATE_CHECK_INTERVAL_MS)
    powerMonitor.on('resume', () => runUpdateCheck('resume from sleep'))
  }
}

// ── App lifecycle ─────────────────────────────────────────────────────────────
app.whenReady().then(() => {
  // Deny every permission request by default. Nothing in this app needs
  // notifications/geolocation/etc. granted to loaded web content, and
  // Electron's built-in default handler grants most of them — this closes
  // that gap explicitly rather than relying on the default.
  // The exceptions are audio-only access from the main app frame:
  // recognition requests a microphone only on Listen, and on Windows can
  // record device audio (loopback) instead. And writing to a file the user
  // picked in a save dialog (ZIP downloads), from the app's own pages.
  const appDocumentUrl = pathToFileURL(path.join(__dirname, '../dist/index.html')).href
  const microphoneAllowed = (webContents, url, isMainFrame, mediaTypes) => canRequestMicrophone({
    url, mainUrl: mainDocumentUrl, appUrl: appDocumentUrl, isDev,
    isMainWindow: !!mainWindow && webContents === mainWindow.webContents,
    isMainFrame, mediaTypes,
  })
  const systemAudioAllowed = (webContents, url, isMainFrame) => canCaptureSystemAudio({
    url, mainUrl: mainDocumentUrl, appUrl: appDocumentUrl, isDev,
    isMainWindow: !!mainWindow && webContents === mainWindow.webContents,
    isMainFrame, audioRequested: true, platform: process.platform,
  })
  session.defaultSession.setPermissionCheckHandler((webContents, permission, origin, details) => {
    // A denied check marks the picked file read-only, and createWritable then
    // fails without ever reaching the request handler.
    if (permission === 'fileSystem') {
      const ok = canUseFileSystem({ origin, isDev })
      if (!ok) runLog('permissions', 'fileSystem check denied', JSON.stringify({ origin, access: details.fileAccessType }))
      return ok
    }
    // Same gate as the request handler below; the user prompt still decides.
    // getDisplayMedia also checks 'media'/video for its throwaway screen track; the request
    // handler still refuses real camera requests, so this only unblocks device-audio capture.
    // Not logged: every enumerateDevices() call runs these checks. Electron's typings
    // leave 'display-capture' out of check permissions, hence the widened type.
    if (/** @type {string} */ (permission) === 'display-capture' || (permission === 'media' && details.mediaType === 'video')) {
      return systemAudioAllowed(webContents, details.requestingUrl || '', details.isMainFrame)
    }
    return permission === 'media' && details.mediaType === 'audio'
      && microphoneAllowed(webContents, details.requestingUrl || '', details.isMainFrame, ['audio'])
  })
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    if (permission === 'fileSystem' && canUseFileSystem({ origin: details.requestingUrl, isDev })) {
      callback(true)
      return
    }
    // The display-media handler below asks the user and picks the streams.
    if (permission === 'display-capture') {
      const ok = systemAudioAllowed(webContents, details.requestingUrl, details.isMainFrame)
      if (!ok) runLog('recognition', 'display-capture permission denied', JSON.stringify({ url: details.requestingUrl, isMainFrame: details.isMainFrame, mainUrl: webContents?.getURL() }))
      callback(ok)
      return
    }
    // getDisplayMedia arrives as 'media' with no device types (no camera or mic);
    // the display-media handler below then asks the user and picks the streams.
    if (permission === 'media' && 'mediaTypes' in details && (details.mediaTypes || []).length === 0) {
      callback(systemAudioAllowed(webContents, details.requestingUrl, details.isMainFrame))
      return
    }
    if (permission === 'media' && 'mediaTypes' in details
      && microphoneAllowed(webContents, details.requestingUrl, details.isMainFrame, details.mediaTypes)) {
      if (appSettings.recognitionMicGranted) { callback(true); return }
      const requestingWindow = mainWindow
      void dialog.showMessageBox(requestingWindow, {
        type: 'question', title: 'Allow microphone access?',
        message: 'Allow Unreleased to use your microphone?',
        detail: 'Song recognition records a short clip when you choose Listen. You can cancel recording at any time.',
        buttons: ['Cancel', 'Allow microphone'], defaultId: 0, cancelId: 0,
      }).then(({ response }) => {
        const granted = response === 1 && !webContents.isDestroyed()
          && microphoneAllowed(webContents, details.requestingUrl, details.isMainFrame, details.mediaTypes)
        if (granted) { appSettings.recognitionMicGranted = true; saveSettings() }
        callback(granted)
      }).catch(() => callback(false))
      return
    }
    runLog('permissions', 'request denied', JSON.stringify({
      permission, mediaTypes: 'mediaTypes' in details ? details.mediaTypes : undefined, url: details.requestingUrl, isMainFrame: details.isMainFrame, documentUrl: mainDocumentUrl,
    }))
    callback(false)
  })
  // Grants system audio plus a throwaway screen track (getDisplayMedia cannot
  // be audio-only); the renderer stops the video as soon as it arrives.
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    runLog('recognition', 'display media requested', JSON.stringify({ audio: request.audioRequested, video: request.videoRequested, gesture: request.userGesture }))
    const deny = () => { try { callback({}) } catch {} }
    const allowed = () => {
      const webContents = mainWindow?.webContents
      const frame = request.frame
      if (!webContents || webContents.isDestroyed() || !frame) return false
      const main = webContents.mainFrame
      const isMainFrame = frame.processId === main.processId && frame.routingId === main.routingId
      return canCaptureSystemAudio({
        url: frame.url, mainUrl: mainDocumentUrl, appUrl: appDocumentUrl, isDev,
        isMainWindow: isMainFrame, isMainFrame, audioRequested: request.audioRequested, platform: process.platform,
      })
    }
    if (!allowed()) {
      const frame = request.frame
      runLog('recognition', 'device audio denied before prompt', JSON.stringify({
        hasFrame: !!frame, frameUrl: frame?.url, mainUrl: mainWindow?.webContents?.getURL(),
        audioRequested: request.audioRequested, platform: process.platform, isDev,
      }))
      deny(); return
    }
    void dialog.showMessageBox(mainWindow, {
      type: 'question', title: 'Record device audio?',
      message: 'Let Unreleased listen to what your computer is playing?',
      detail: 'Song recognition records 10 seconds of your device audio when you choose Listen. Nothing else on your screen is recorded.',
      buttons: ['Cancel', 'Allow'], defaultId: 1, cancelId: 0,
    }).then(async ({ response }) => {
      if (response !== 1 || !allowed()) { deny(); return }
      const [screenSource] = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
      if (!screenSource || !allowed()) { deny(); return }
      callback({ video: screenSource, audio: 'loopback' })
    }).catch(deny)
  })

  // Sweep partial downloads left by a crash mid-transfer: downloadFile writes
  // to "<file>.part" and renames into place on completion, so any .part still
  // present at startup is abandoned. Runs before the renderer loads, so no
  // download can be mid-write yet.
  try {
    for (const name of fs.readdirSync(getOfflineAudioDir())) {
      if (name.endsWith('.part')) {
        try { fs.unlinkSync(path.join(getOfflineAudioDir(), name)) } catch {}
      }
    }
  } catch {}

  // A page loaded over file:// sends `Origin: null` on a crossOrigin fetch;
  // the dev server sends its real localhost origin. Reflecting only one of
  // those two expected values (instead of a blanket '*') means the response
  // is still readable by the app itself but not by some other page that
  // happened to end up with local-media: reachable in a stray window.
  function mediaCorsOrigin(request) {
    const origin = request.headers.get('origin')
    if (isDev) return origin === 'http://localhost:3018' ? origin : null
    return origin === 'null' || origin === null ? 'null' : null
  }
  protocol.handle('local-media', async (request) => {
    try {
      const requestedPath = new URL(request.url).searchParams.get('p')
      if (!requestedPath) return new Response('Missing path', { status: 400 })

      // CORS header on every response, including the ALAC transcode below:
      // <audio> loads with crossOrigin="anonymous". Scoped to the app origin.
      const corsOrigin = mediaCorsOrigin(request)
      const corsHeaders = corsOrigin ? { 'Access-Control-Allow-Origin': corsOrigin } : {}
      const withCors = (headers) => ({ ...headers, ...corsHeaders })

      // ALAC (often inside .m4a, same container as AAC) does not decode in
      // Chromium. Serve a cached FLAC instead, tailing it while ffmpeg is
      // still writing so the song starts before the transcode finishes.
      const playback = alacPlayback()
      let filePath = requestedPath
      let forcedMime = null
      if (playback.inCache(filePath) && !fs.existsSync(filePath + '.ok')) {
        const job = playback.jobs.get(filePath)
        if (!job) return new Response('Not ready', { status: 404, headers: corsHeaders })
        const body = await liveBody(filePath, job, request.headers.get('range'))
        // Same cast as the range responses below: tsc's DOM BodyInit and Node's
        // web stream type disagree, and the handler already returns those streams.
        const stream = /** @type {any} */ (webStreamFromNode(body.stream))
        return new Response(stream, { status: body.status, headers: withCors(body.headers) })
      }
      if (isAlacContainerExt(path.extname(filePath))) {
        const started = await playback.startLocal(filePath)
        if (started?.live) {
          const body = await liveBody(started.live, started.job, request.headers.get('range'))
          const stream = /** @type {any} */ (webStreamFromNode(body.stream))
          return new Response(stream, { status: body.status, headers: withCors(body.headers) })
        }
        if (started?.ready) {
          filePath = started.path
          forcedMime = 'audio/flac'
        }
      }

      // Serve Range requests ourselves: net.fetch on a file:// URL ignores the
      // Range header entirely, so every seek got the whole file back as a 200
      // and Chromium restarted playback from 0. A real 206 + Content-Range is
      // what makes the <audio> element treat the track as seekable.
      const stat = fs.statSync(filePath)
      const size = stat.size
      const mimeByExt = {
        '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.wav': 'audio/wav',
        '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.aac': 'audio/aac',
        '.opus': 'audio/ogg', '.wma': 'audio/x-ms-wma', '.aiff': 'audio/aiff',
        '.aif': 'audio/aiff', '.caf': 'audio/x-caf', '.alac': 'audio/mp4',
        '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
        '.m4v': 'video/mp4', '.mkv': 'video/x-matroska',
        '.jpg': 'image/jpeg', // offline cover snapshots (offline-covers/)
      }
      const mime = forcedMime || mimeByExt[path.extname(filePath).toLowerCase()] || 'application/octet-stream'

      // corsHeaders is set above: <audio> loads with crossOrigin="anonymous",
      // and without this header those loads fail.
      const rangeHeader = request.headers.get('range')
      const match = rangeHeader && /bytes=(\d*)-(\d*)/.exec(rangeHeader)
      if (match && (match[1] || match[2])) {
        const start = match[1] ? parseInt(match[1], 10) : size - parseInt(match[2], 10)
        const end = match[1] && match[2] ? Math.min(parseInt(match[2], 10), size - 1) : size - 1
        if (start >= size || start < 0 || start > end) {
          return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}`, ...corsHeaders } })
        }
        const stream = fs.createReadStream(filePath, { start, end })
        return new Response(/** @type {BodyInit} */ (/** @type {unknown} */ (webStreamFromNode(stream))), {
          status: 206,
          headers: {
            'Content-Type': mime,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(end - start + 1),
            'Content-Range': `bytes ${start}-${end}/${size}`,
            ...corsHeaders,
          },
        })
      }

      // A saved cover's URL names the cover it was made from (`v`, see
      // lib/playingCover.ts), so the picture behind one never changes.
      const keep = mime.startsWith('image/') && new URL(request.url).searchParams.has('v')
      const stream = fs.createReadStream(filePath)
      return new Response(/** @type {BodyInit} */ (/** @type {unknown} */ (webStreamFromNode(stream))), {
        status: 200,
        headers: {
          'Content-Type': mime,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(size),
          ...(keep ? { 'Cache-Control': 'max-age=31536000, immutable' } : {}),
          ...corsHeaders,
        },
      })
    } catch (e) {
      return new Response('Error: ' + e.message, { status: 500 })
    }
  })

  // ── Remote cover-art caching ────────────────────────────────────────────────
  // Cover images (a song's own art, the cover picker's thumbnails, and custom
  // covers pointing at /files/download/) load straight into <img> elements, so
  // they never pass through apiFetch and get none of apiCache's persistence.
  // Whether they're refetched on every render therefore comes down entirely to
  // what Cache-Control juicewrldapi.com sends — which for /files/download/ is
  // nothing, so scrolling a list re-downloaded full-size images every time.
  //
  // Rewriting those URLs to a custom protocol (the local-media:// approach
  // above) was the other option and was rejected: a cover URL isn't purely a
  // render-time value. It's persisted in songPrefs — synced to the server
  // profile and read by the web build, where a custom scheme means nothing —
  // and it's handed to the Media Session API, which drops any artwork src that
  // isn't http (see Player.tsx's artSrc). Injecting a max-age instead leaves
  // every URL canonical and lets Chromium's own disk cache, which already
  // survives restarts, do the work.
  //
  // Scoped to image/* 200s so audio streaming (same /files/download/ endpoint,
  // needs its Range/revalidation behaviour left alone) is never touched.
  const IMAGE_CACHE_MAX_AGE = 60 * 60 * 24 * 30 // 30 days
  session.defaultSession.webRequest.onHeadersReceived(
    { urls: ['https://juicewrldapi.com/*'] },
    (details, callback) => {
      const headers = details.responseHeaders
      if (!headers || details.statusCode !== 200) return callback({ cancel: false })
      const typeKey = Object.keys(headers).find((k) => k.toLowerCase() === 'content-type')
      const contentType = typeKey ? String(headers[typeKey]) : ''
      if (!contentType.toLowerCase().includes('image/')) return callback({ cancel: false })

      // Drop the server's own directives rather than appending to them — a
      // lingering `no-store`/`Pragma: no-cache` wins over anything we add.
      for (const k of Object.keys(headers)) {
        const lk = k.toLowerCase()
        if (lk === 'cache-control' || lk === 'pragma' || lk === 'expires') delete headers[k]
      }
      headers['Cache-Control'] = [`public, max-age=${IMAGE_CACHE_MAX_AGE}`]
      callback({ responseHeaders: headers })
    }
  )

  // Covers are loaded two ways: plain <img>s, and crossOrigin ones whose
  // pixels get sampled for palettes. Only the second kind sends Origin, and the
  // API answers `Vary: Origin`, so each kind missed the other's cached copy and
  // went back to the server (a 304 per cover, several per skip). Without the
  // header both use one copy; the API answers `Access-Control-Allow-Origin: *`
  // then, which is what the sampling needs. This has to change the request: by
  // the time onHeadersReceived could drop Vary, the cache has its own copy.
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['https://juicewrldapi.com/*'], types: ['image'] },
    (details, callback) => {
      const headers = details.requestHeaders
      for (const k of Object.keys(headers)) if (k.toLowerCase() === 'origin') delete headers[k]
      callback({ requestHeaders: headers })
    }
  )

  if (isDev && process.env.UNRELEASED_DEV_SEED !== '0') devStorageSeedReady = readInstalledLocalStorage()
  // A bug in the update gate must never keep the app from opening.
  void liteIsOpen().catch(() => false).then(async (open) => {
    if (open) return quitForLite()
    const checked = await updateBeforeLaunch().catch((err) => { log('Launch update failed:', err.message); return false })
    if (await openLite()) quitForLite()
    else launchApp(checked)
  })

  app.on('activate', () => {
    // Clicking the Dock icon. A window hidden to the tray, or widgets still open
    // without it, count as windows, so ask for the main one. While it is still
    // starting it shows itself.
    if (!launchGate && (!mainWindow || mainWindowReady)) showMainWindow()
  })
})

// Every window goes black for a moment when the graphics process dies and comes back, so leave a trail of it.
app.on('child-process-gone', (_, details) => {
  if (details.reason !== 'clean-exit') runLog('child', `${details.type} gone reason=${details.reason} exitCode=${details.exitCode}`)
})
app.on('second-instance', (_, argv) => {
  if (asksForFull(argv)) {
    setLiteVersion(false)
    fullVersionAsked = true
  }
  const task = jumpList.taskFrom(argv)
  if (task && mainWindow && mainWindowReady) {
    // Playing and skipping leave the window where it is.
    runTask(task)
  } else if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  } else if (updatingWindow && !updatingWindow.isDestroyed()) {
    // Still updating: bring that window forward instead.
    if (updatingWindow.isMinimized()) updatingWindow.restore()
    updatingWindow.focus()
  }
})

app.on('before-quit', () => { isQuitting = true; skipCloseConfirm = true })

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

// autoInstallOnAppQuit only covers electron-updater's own download; a beta
// installer we fetched ourselves would otherwise sit in temp forever. Run it
// silently on a plain quit, same as a stable install-on-quit: no relaunch
// marker, so the app stays closed and the next launch is the new build.
app.on('will-quit', () => {
  // Not in before-quit: a window can still refuse to close after that.
  discordRpc.setEnabled(false)
  globalShortcut.unregisterAll()
  desktop?.dispose()
  desktop = null
  lyricClips.end()
  if (!betaInstallerPath || installingUpdate) return
  log('Installing pending beta on quit:', betaInstallerPath)
  try {
    spawn(betaInstallerPath, ['--updated', '/S'], { detached: true, stdio: 'ignore' }).unref()
  } catch (e) {
    log('Beta install-on-quit failed:', e.message)
  }
})

// Every quit with an update pending hands off to its installer: "Restart now",
// electron-updater's install-on-quit, or the beta install-on-quit above. Mark
// it so a launch during the install steps aside (handOffToRunningUpdateInstall).
// A quit that ends up not installing (non-zero exit code) leaves a marker
// with no installer running, which the next launch just clears.
app.on('quit', () => {
  if (process.platform !== 'win32' || !updateDownloadedPending || !pendingUpdate?.installer) return
  try {
    fs.writeFileSync(updateInstallingMarkerPath, JSON.stringify({ ...pendingUpdate, at: Date.now() }))
  } catch (e) {
    log('Failed to write update-installing marker:', e.message)
  }
})

// ── Auto-updater events ───────────────────────────────────────────────────────
autoUpdater.on('checking-for-update', () => {
  log('Checking for update...')
  broadcastToWindows('update-status', { type: 'checking' })
})

autoUpdater.on('update-available', (info) => {
  log('Update available:', info.version)
  launchGate?.progress()
  broadcastToWindows('update-status', { type: 'available', version: info.version })
})

autoUpdater.on('update-not-available', (info) => {
  log('Up to date:', info.version)
  broadcastToWindows('update-status', { type: 'not-available', version: info.version })
})

autoUpdater.on('download-progress', (p) => {
  log(`Downloading update: ${Math.round(p.percent)}%`)
  launchGate?.progress()
  broadcastToWindows('update-status', {
    type: 'downloading',
    percent: Math.round(p.percent),
    bytesPerSecond: Math.round(p.bytesPerSecond),
  })
})

// Restarting into an update on Windows is the installer's job, not ours. The
// old approach relaunched from outside it (a detached PowerShell watcher
// guessing from process lists and exe file locks when the install was done)
// and kept getting the timing wrong: it started the OLD exe mid-install, which
// found the same update again and re-ran the installer. Only the installer
// knows when the new files are in place, so it relaunches the app itself
// (customInstall in build/installer.nsh, which runs after extraction). This
// marker asks it to: we write it right before handing off, it deletes it and
// starts the new exe. A plain quit with an update pending
// (autoInstallOnAppQuit) writes no marker, so that install stays quiet and the
// app stays closed. electron-updater's --force-run isn't used: the template
// only honours it through a shell launch of the Start-menu shortcut, and it
// would double-launch alongside ours.
const relaunchMarkerPath = path.join(app.getPath('userData'), 'relaunch-after-update')
let installingUpdate = false

// The installer deletes the marker before starting us, so one still here means
// a handoff whose install never ran or failed. Clear it, or the next quiet
// install-on-quit would reopen the app. Not in a second instance: the first
// may be mid-handoff with its marker freshly written.
if (gotSingleInstanceLock) {
  try { fs.rmSync(relaunchMarkerPath, { force: true }) } catch {}
}

// ── Install stand-in ──────────────────────────────────────────────────────────
// The installer replaces the app's own files, so the app has to quit before it
// runs, and the updating window goes with it. So the update still reads as one
// window, a small PowerShell/WPF window (updating/standin.ps1) takes its place
// first: a capture of the updating window at the same spot, with the sweep
// drawn live over the captured bar. The installer then runs silently, and the
// new version deletes the hold file once its own updating window is up
// (releaseInstallStandIn), which closes the stand-in. Windows only.
const standInHoldPath = path.join(app.getPath('userData'), 'update-standin')
// From asking for the stand-in to it being on screen, updating window included.
const STANDIN_TIMEOUT_MS = 8000
// How long the app may still be here after handing off to the installer.
const INSTALL_HANDOFF_TIMEOUT_MS = 15000
// Windows hidden for an install started from inside the app, to bring back if
// the handoff never happens.
let hiddenForInstall = []

function releaseInstallStandIn() {
  try { fs.rmSync(standInHoldPath, { force: true }) } catch {}
}

// Resolves true once the stand-in is on screen. False when it couldn't come up
// in time; the caller then lets the installer show its own window.
async function showInstallStandIn() {
  let cancelled = false
  const giveUp = new Promise((resolve) => setTimeout(() => resolve(false), STANDIN_TIMEOUT_MS))
  const shown = await Promise.race([startInstallStandIn(() => cancelled), giveUp])
    .catch((err) => { log('Install stand-in failed:', err.message); return false })
  if (!shown) {
    cancelled = true
    // A stand-in that comes up late sees this and leaves at once.
    releaseInstallStandIn()
    log('Install stand-in did not come up; showing the installer instead')
  }
  return shown
}

/** @param {() => boolean} isCancelled */
async function startInstallStandIn(isCancelled) {
  if (!updatingWindow || updatingWindow.isDestroyed()) {
    // Started from inside the app ("Restart now"): put the updating window up
    // in its installing state, with the rest of the app out of the way.
    hiddenForInstall = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && w.isVisible())
    for (const w of hiddenForInstall) w.hide()
    await showUpdatingWindow({ status: 'downloaded' })
  }
  const win = updatingWindow
  if (!win || win.isDestroyed()) return false
  const page = await win.webContents.executeJavaScript('describeForStandIn()')
  const capture = await win.webContents.capturePage()
  if (capture.isEmpty() || isCancelled()) return false

  // The page measures in CSS pixels (DIPs); the stand-in places itself in
  // physical ones.
  const bounds = win.getBounds()
  const rect = screen.dipToScreenRect(win, bounds)
  const px = (n) => Math.round(n * (rect.width / bounds.width))
  const dir = path.join(app.getPath('temp'), `unreleased-update-standin-${Date.now()}`)
  fs.mkdirSync(dir, { recursive: true })
  const script = path.join(dir, 'standin.ps1')
  const config = path.join(dir, 'standin.json')
  const ready = path.join(dir, 'ready')
  // PowerShell can't read inside app.asar, so the script runs from the copy.
  fs.writeFileSync(script, fs.readFileSync(path.join(__dirname, 'updating', 'standin.ps1')))
  fs.writeFileSync(path.join(dir, 'capture.png'), capture.toPNG())
  fs.writeFileSync(config, JSON.stringify({
    image: path.join(dir, 'capture.png'),
    ready,
    hold: standInHoldPath,
    appPid: process.pid,
    // The installer's process name, to tell when it's done.
    installer: pendingUpdate?.installer ? path.basename(pendingUpdate.installer, '.exe') : null,
    x: rect.x, y: rect.y, width: rect.width, height: rect.height,
    bar: { x: px(page.bar.x), y: px(page.bar.y), width: px(page.bar.width), height: px(page.bar.height), radius: px(page.bar.radius) },
    sweep: { ...page.sweep, width: px(page.sweep.width) },
    colors: page.colors,
    // The new version usually opens within seconds of the installer finishing;
    // five minutes is the most it stands in for anything.
    limits: { reopenSeconds: 30, maxSeconds: 300 },
  }))
  if (isCancelled()) return false
  fs.writeFileSync(standInHoldPath, String(Date.now()))

  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const child = spawn(powershell, [
    '-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
    '-File', script, '-Config', config,
  ], { cwd: dir, detached: true, stdio: 'ignore', windowsHide: true })
  child.on('error', (err) => log('Install stand-in did not start:', err.message))
  child.unref()

  while (!isCancelled()) {
    if (fs.existsSync(ready)) return true
    if (child.exitCode !== null) return false
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return false
}

// The handoff didn't quit the app (the installer failed to start): don't leave
// it hidden behind the updating window and the stand-in.
function recoverFromStuckInstall() {
  log('The app is still running after handing off to the installer')
  releaseInstallStandIn()
  // At launch the gate opens the app itself (launchUpdate.js).
  if (launchGate?.active) return
  closeUpdatingWindow()
  for (const w of hiddenForInstall) if (!w.isDestroyed()) w.show()
  hiddenForInstall = []
}

async function installUpdateAndRestart() {
  // Startup install, the "Restart now" prompt and the renderer's install
  // button can race; a second handoff would start a second installer.
  if (installingUpdate) return
  installingUpdate = true
  if (process.platform === 'darwin') {
    // The user drags the new copy over this one, so get out of its way.
    if (!macDmgPath) { installingUpdate = false; return }
    log('Opening update:', macDmgPath)
    const err = await shell.openPath(macDmgPath)
    if (err) {
      installingUpdate = false
      log('Opening the update failed:', err)
      broadcastToWindows('update-status', { type: 'error', message: `Couldn't open the update: ${err}` })
      return
    }
    isQuitting = true
    app.quit()
    return
  }
  if (process.platform !== 'win32') {
    // The AppImage updater relaunches on its own.
    autoUpdater.quitAndInstall(true, true)
    return
  }
  try {
    fs.writeFileSync(relaunchMarkerPath, String(Date.now()))
  } catch (e) {
    log('Failed to write relaunch marker:', e.message)
  }
  // Silent behind the stand-in. Without it, or when the last install didn't
  // take, the installer shows its own window: with --updated it skips every
  // page but its progress bar (customFinishPage / SetAutoClose in
  // build/installer.nsh), so the user sees the install happening, and any
  // error it hits, instead of the app just vanishing. A plain quit with an
  // update pending (autoInstallOnAppQuit) is always silent.
  const silent = !updateInstallDidNotTake && await showInstallStandIn()
  setTimeout(recoverFromStuckInstall, INSTALL_HANDOFF_TIMEOUT_MS)
  if (betaInstallerPath) {
    // Run it the way electron-updater would: --updated marks it as an update
    // (so the installer skips its first-run pages).
    log('Running installer:', betaInstallerPath)
    try {
      spawn(betaInstallerPath, silent ? ['--updated', '/S'] : ['--updated'], { detached: true, stdio: 'ignore' }).unref()
    } catch (e) {
      log('Installer spawn failed, opening it instead:', e.message)
      shell.openPath(betaInstallerPath)
    }
    app.quit()
    return
  }
  autoUpdater.quitAndInstall(silent, false)
}

autoUpdater.on('update-downloaded', (info) => {
  log('Update downloaded:', info.version)
  updateDownloadedPending = true
  pendingUpdate = { version: info.version, installer: info.downloadedFile }
  betaInstallerPath = null
  broadcastToWindows('update-status', { type: 'downloaded', version: info.version })

  // At launch the app isn't open yet and nothing is playing: install straight
  // away (see updateBeforeLaunch).
  if (launchGate?.active) {
    launchGate.install()
    return
  }
  // Once it's open, always ask: a background download can finish minutes in,
  // mid-playback, and restarting then looked like the app updating on its
  // own. "Later" leaves it to autoInstallOnAppQuit, which installs quietly on
  // the next quit without reopening the app.
  dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: 'Update ready',
    message: `Unreleased ${info.version} has been downloaded.`,
    detail: 'Restart the app to apply the update.',
    buttons: ['Restart now', 'Later'],
    defaultId: 0,
  }).then(({ response }) => {
    // The installer runs behind the stand-in window and relaunches the app
    // itself — see installUpdateAndRestart.
    if (response === 0) installUpdateAndRestart()
  })
})

// electron-updater caches update artifacts under a dir keyed by package.json
// "name", not productName (see appInfo.js's updaterCacheDirName): the in-flight
// download in "pending", plus current.blockmap / installer.exe / package.7z at
// the root for differential downloads. If a check/download races a release
// that's still mid-upload, truncated files land here and every future check
// re-validates their hashes against the (by-then-correct) latest.yml and fails
// forever, since electron-updater never purges a bad cache on its own.
//
// We nuke the whole dir rather than just "pending" — a half-written blockmap or
// package.7z wedges the differential path the same way. Everything in here is
// re-fetchable, and this only runs after an error, so no live download is lost.
function clearUpdaterCache() {
  const base = process.platform === 'win32' ? (process.env.LOCALAPPDATA || path.join(require('os').homedir(), 'AppData', 'Local'))
    : process.platform === 'darwin' ? path.join(require('os').homedir(), 'Library', 'Caches')
    : (process.env.XDG_CACHE_HOME || path.join(require('os').homedir(), '.cache'))
  const cacheDir = path.join(base, 'unreleased-updater')
  try {
    fs.rmSync(cacheDir, { recursive: true, force: true })
    log('Cleared stale updater cache:', cacheDir)
  } catch (e) {
    log('Failed to clear updater cache:', e.message)
  }
}

// Only integrity failures mean the cache is the problem. Purging on *every*
// error threw away a perfectly good staged update whenever an unrelated check
// failed — e.g. a feed that answered with HTML, which has nothing to do with
// what's on disk but still wiped the pending installer and left
// autoInstallOnAppQuit with nothing to install.
function isCorruptCacheError(msg) {
  return /sha512|checksum|mismatch|corrupt|Unexpected end|unexpected end of/i.test(msg)
}

autoUpdater.on('error', (err) => {
  const msg = err.message || String(err)
  log('Auto-updater error:', msg)
  if (isCorruptCacheError(msg)) {
    clearUpdaterCache()
    updateDownloadedPending = false
    pendingUpdate = null
  }

  broadcastToWindows('update-status', { type: 'error', message: msg })
})
