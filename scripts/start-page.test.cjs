// The page the desktop app opens on (lib/startPage.ts).
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const code = ts.transpileModule(
  fs.readFileSync(path.join(__dirname, '../src/renderer/src/lib/startPage.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText

/** One launch: what main hands over and what the last run left behind. */
function launch(startView, kept = {}) {
  const saved = []
  const exports = {}
  const electron = startView === undefined ? undefined
    : { startView, getAppSettings: async () => ({ startupView: startView }), setAppSetting: async (k, v) => { saved.push([k, v]) } }
  const ls = { get: (k) => kept[k] ?? null, set: (k, v) => { kept[k] = v } }
  vm.runInNewContext(code, { exports, window: { electron }, require: () => ({ ls }) })
  return { ...exports, saved, kept }
}

test('opens on the page that was picked', () => {
  assert.equal(launch('home').startPage(), 'home')
  assert.equal(launch('playlists').startPage(), 'playlists')
})

test('opens on Discography when nothing was picked, or something it does not know', () => {
  assert.equal(launch('api-tracker').startPage(), 'api-tracker')
  assert.equal(launch('undefined').startPage(), 'api-tracker')
  assert.equal(launch('nonsense').startPage(), 'api-tracker')
  assert.equal(launch(undefined).startPage(), 'api-tracker')
})

test('left off: the page the app closed on, not the one this run shows meanwhile', () => {
  const kept = { lastView: 'charts' }
  const run = launch('last', kept)
  run.rememberPage('home')
  assert.equal(run.startPage(), 'charts')
  run.rememberPage('news')
  assert.equal(launch('last', kept).startPage(), 'news')
})

test('left off: a page that needs what was open on it is not kept', () => {
  const kept = {}
  const run = launch('last', kept)
  run.rememberPage('albums')
  run.rememberPage('track')
  assert.equal(launch('last', kept).startPage(), 'albums')
  assert.equal(launch('last', { lastView: 'track' }).startPage(), 'api-tracker')
  assert.equal(launch('last').startPage(), 'api-tracker')
})

test('changing it goes to the app settings', () => {
  const run = launch('home')
  run.setStartPage('wrld')
  assert.deepEqual(run.saved, [['startupView', 'wrld']])
  assert.equal(run.startPageSetting(), 'wrld')
})
