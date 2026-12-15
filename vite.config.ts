import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'path'
import { readFileSync, existsSync } from 'fs'

// package.json's own "version" isn't kept current on this branch —
// scripts/python/release_android.py only bumps android/app/build.gradle's
// versionName, so reading pkg.version here would show a stale desktop-era
// number in things like feedback reports. build.gradle's versionName is the
// one source of truth the release script actually updates.
const gradle = readFileSync(resolve(__dirname, 'android/app/build.gradle'), 'utf-8')
const gradleVersionMatch = gradle.match(/versionName\s+"([^"]+)"/)
if (!gradleVersionMatch) throw new Error('Could not find versionName in android/app/build.gradle')
const appVersion = gradleVersionMatch[1]

function resolveGitDir(repoRoot: string): string | undefined {
  const dotGit = resolve(repoRoot, '.git')
  if (existsSync(resolve(dotGit, 'HEAD'))) return dotGit
  try {
    const contents = readFileSync(dotGit, 'utf-8').trim()
    if (contents.startsWith('gitdir:')) return resolve(repoRoot, contents.slice(7).trim())
  } catch {
    return undefined
  }
  return undefined
}

function commitHash() {
  const envSha =
    process.env.COMMIT_HASH ||
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.CF_PAGES_COMMIT_SHA ||
    process.env.GITHUB_SHA
  if (envSha) return envSha.slice(0, 7)

  try {
    const gitDir = resolveGitDir(__dirname)
    if (!gitDir) return 'unknown'

    const readRef = (dir: string, ref: string) => {
      const refPath = resolve(dir, ref)
      if (existsSync(refPath)) return readFileSync(refPath, 'utf-8').trim()
      const packed = resolve(dir, 'packed-refs')
      if (!existsSync(packed)) return undefined
      return readFileSync(packed, 'utf-8')
        .split('\n')
        .find((line) => line.endsWith(ref))
        ?.split(' ')[0]
    }

    let head = readFileSync(resolve(gitDir, 'HEAD'), 'utf-8').trim()
    if (head.startsWith('ref:')) {
      const ref = head.slice(4).trim()
      // Refs live in the shared/common gitdir, not the per-worktree one.
      const commondirPath = resolve(gitDir, 'commondir')
      const commonDir = existsSync(commondirPath)
        ? resolve(gitDir, readFileSync(commondirPath, 'utf-8').trim())
        : gitDir
      head = readRef(gitDir, ref) ?? readRef(commonDir, ref) ?? 'unknown'
    }
    return head.slice(0, 7)
  } catch {
    return 'unknown'
  }
}

// The branch this build was made from, so the running app can check its own
// COMMIT_HASH against *that* branch's tip on GitHub instead of a hardcoded
// guess - a build made from `web-dev` has no reason to ever match `web`'s
// latest commit, and comparing against the wrong branch makes the About
// page's freshness indicator permanently wrong for anyone not on the one
// branch that was hardcoded.
function branchName() {
  const envBranch =
    process.env.BRANCH_NAME ||
    process.env.CF_PAGES_BRANCH ||
    process.env.VERCEL_GIT_COMMIT_REF ||
    process.env.GITHUB_REF_NAME
  if (envBranch) return envBranch

  try {
    const gitDir = resolveGitDir(__dirname)
    if (!gitDir) return 'unknown'
    const head = readFileSync(resolve(gitDir, 'HEAD'), 'utf-8').trim()
    if (head.startsWith('ref:')) return head.slice(4).trim().replace(/^refs\/heads\//, '')
    return 'unknown' // detached HEAD - no branch to compare against
  } catch {
    return 'unknown'
  }
}

// Emits `version.json` next to index.html with the commit this build was made
// from. The running app fetches it (uncached) to learn what the *site* is
// serving right now, which GitHub's branch tip can't tell it: a commit can land
// on GitHub before its deploy finishes, and a deploy can finish while a tab is
// still running the previous build.
function emitVersionFile() {
  return {
    name: 'emit-version-file',
    apply: 'build' as const,
    generateBundle(this: { emitFile: (f: { type: 'asset'; fileName: string; source: string }) => void }) {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ commit: commitHash() }) })
    },
  }
}

// Emits `precache.json`: every file this build put under assets/. The service
// worker downloads the lot when the app has offline downloads (see sw.js), so
// the installed app can open any view with no network - lazily loaded views
// are otherwise only cached once they've been visited.
function emitPrecacheList() {
  return {
    name: 'emit-precache-list',
    apply: 'build' as const,
    // After Vite's own HTML plugin, which drops empty entry chunks (the WRLD
    // host page has no script of its own) from the bundle.
    enforce: 'post' as const,
    generateBundle(
      this: { emitFile: (f: { type: 'asset'; fileName: string; source: string }) => void },
      _options: unknown,
      bundle: Record<string, unknown>,
    ) {
      const files = Object.keys(bundle).filter((f) => f.startsWith('assets/')).sort()
      this.emitFile({ type: 'asset', fileName: 'precache.json', source: JSON.stringify({ commit: commitHash(), files }) })
    },
  }
}

// index.html carries web's production CSP (script-src pinned to hashes).
// Capacitor's Android WebView injects its native bridge into index.html as an
// inline <script>, which that policy blocks - every plugin call would then fail
// silently. Strip the policy in every mode on this branch; index.html itself
// stays identical to web's so later web -> android ports apply cleanly. Web
// writes the policy from an inline script (so it can add the API servers set
// in Settings -> Developer); that script does nothing else, so it goes whole.
function stripCsp() {
  return {
    name: 'strip-csp',
    transformIndexHtml(html: string) {
      return html
        .replace(/<script>\(function\(\)\{var c='',h='',f='',seen=\{\};[\s\S]*?Content-Security-Policy[\s\S]*?<\/script>\s*/, '')
        .replace(/<meta http-equiv="Content-Security-Policy"[\s\S]*?"\s*\/>\s*/, '')
    },
  }
}

// lucide-react ships one module per icon (~0.4 KB each), and every lazy view
// uses its own mix of them - so Rollup's default splitting gave each distinct
// "set of views that use this icon" a chunk of its own: ~60 sub-KB files, and
// opening the mobile Tracker alone pulled ~30 of them. All icons go into one
// chunk instead (~20 KB gzipped). It's modulepreloaded alongside the entry, so
// it costs no extra round-trip, and every view after the first finds all its
// icons already cached. (It can't be limited to the icons the entry doesn't
// use: they're all re-exported through lucide's barrel module, so the module
// graph can't tell which view actually uses which icon.)
function iconChunk(id: string): string | undefined {
  return id.includes('/node_modules/lucide-react/') ? 'icons' : undefined
}

export default defineConfig({
  plugins: [react(), stripCsp(), emitVersionFile(), emitPrecacheList()],
  root: resolve(__dirname, 'src/renderer'),
  envDir: resolve(__dirname, '.'),
  base: './',
  // The visualizer's worker (lib/viz/worker.ts) is a module, like the pages.
  worker: { format: 'es' },
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __COMMIT_HASH__: JSON.stringify(commitHash()),
    __BRANCH_NAME__: JSON.stringify(branchName()),
  },
  build: {
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'src/renderer/index.html'),
        ...Object.fromEntries(['host', 'light', 'player', 'playlist', 'clock', 'curtain']
          .map((name) => [`desktop-${name}`, resolve(__dirname, `src/renderer/desktop/${name}.html`)])),
      },
      output: {
        manualChunks: iconChunk,
      },
    },
  },
  server: {
    port: 3018,
    strictPort: true,
    host: true,
    allowedHosts: ['.juicewrldapi.com', 'player.juicewrldapi.com', 'localhost', '127.0.0.1'],
  },
  preview: {
    port: 3018,
    strictPort: true,
    host: true,
    allowedHosts: ['.juicewrldapi.com', 'player.juicewrldapi.com', 'localhost', '127.0.0.1'],
  },
})
