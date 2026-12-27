// Settings opens as a window of its own, with a store of its own. A field it
// shows or changes has to be in SYNC_KEYS (lib/windowSync.ts), or the change
// stays in that window: covers per era and the audio output were like that.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const SRC = path.join(__dirname, '../src/renderer/src')
const read = (file) => fs.readFileSync(path.join(SRC, file), 'utf8')

// Handed over another way, or only of use in the main window.
const APART = new Set([
  'libraryTracks', // loaded from disk by each window, then library-patch / library-add
  'channels', 'activeChannel', // asked for from the server by each window
  'activeLocalPlaylistId', // the song menu on a playlist's page
])

function reachable(from) {
  const seen = new Set()
  const todo = [from]
  while (todo.length) {
    const file = todo.pop()
    if (seen.has(file)) continue
    seen.add(file)
    for (const [, to] of read(file).matchAll(/(?:from|import\()\s*'(\.[^']+)'/g)) {
      const base = path.posix.join(path.posix.dirname(file), to)
      const hit = ['.tsx', '.ts'].map((e) => base + e).find((f) => fs.existsSync(path.join(SRC, f)))
      if (hit && /^(components|hooks)\//.test(hit)) todo.push(hit)
    }
  }
  return seen
}

const store = ['useStore', 'queueSlice', 'desktopSlice'].map((f) => read(`store/${f}.ts`)).join('\n')
const isAction = (key) => new RegExp(`^\\s*${key}: \\(.*\\) => (?:void|Promise|boolean|Set)`, 'm').test(store) || new RegExp(`^\\s*${key}: (?:async )?\\(`, 'm').test(store)

test('every store field Settings uses is shared between the windows', () => {
  const sync = read('lib/windowSync.ts')
  const start = sync.indexOf('SYNC_KEYS')
  const keys = new Set([...sync.slice(start, sync.indexOf('] as const', start)).replace(/\/\/.*/g, '').matchAll(/'(\w+)'/g)].map((m) => m[1]))
  assert.ok(keys.size > 50)
  const missing = {}
  for (const file of reachable('components/Settings.tsx')) {
    const code = read(file)
    const used = [
      ...[...code.matchAll(/useStore\(\((?:s|state)\)\s*=>\s*!{0,2}(?:s|state)\.(\w+)/g)].map((m) => m[1]),
      ...[...code.matchAll(/useStorePick\(([^)]*)\)/g)].flatMap((m) => [...m[1].matchAll(/'(\w+)'/g)].map((k) => k[1])),
      ...[...code.matchAll(/useShallow\(\((?:s|state)\)\s*=>\s*([\s\S]*?)\)\)/g)].flatMap((m) => [...m[1].matchAll(/\bs\.(\w+)/g)].map((k) => k[1])),
    ]
    for (const key of used) if (!keys.has(key) && !APART.has(key) && !isAction(key)) (missing[key] ??= new Set()).add(file)
  }
  assert.deepEqual(Object.fromEntries(Object.entries(missing).map(([k, v]) => [k, [...v]])), {})
})
