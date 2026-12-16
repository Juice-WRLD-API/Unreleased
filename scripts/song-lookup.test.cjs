// One song asked for by several callers costs one request: Player's lyrics,
// the song page and WRLD's music video lookup all want the playing song.
const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const esbuild = require('esbuild')

const bundle = esbuild.buildSync({
  entryPoints: [path.join(__dirname, '../src/renderer/src/lib/juicewrldApi.ts')],
  bundle: true, write: false, format: 'cjs', platform: 'browser', logLevel: 'silent',
  define: { 'import.meta.env': '{}' },
}).outputFiles[0].text

function load() {
  const asked = []
  const answers = []
  const store = new Map()
  const localStorage = {
    getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size },
  }
  const module = { exports: {} }
  const sandbox = {
    module, exports: module.exports, console, URL, URLSearchParams, Headers, Response, DOMException,
    AbortController, setTimeout, clearTimeout, localStorage,
    navigator: { userAgent: 'test' }, location: new URL('http://localhost:3018/'),
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    fetch: (url, init) => {
      asked.push({ url: String(url), signal: init?.signal })
      return new Promise((resolve) => answers.push(() => resolve(new Response(JSON.stringify({ id: 7, name: `copy ${asked.length}` })))))
    },
  }
  sandbox.window = sandbox.self = sandbox.globalThis = sandbox
  vm.runInNewContext(bundle, sandbox)
  return { api: module.exports, asked, answer: () => answers.splice(0).forEach((f) => f()) }
}

test('a cancellable lookup shares the request of a plain one', async () => {
  const { api, asked, answer } = load()
  const plain = api.getSongById(7)
  const cancellable = api.getSongById(7, new AbortController().signal)
  answer()
  assert.equal((await plain).id, 7)
  assert.equal((await cancellable).id, 7)
  await api.getSongById(7, new AbortController().signal)
  assert.equal(asked.length, 1)
})

test('cancelling one caller leaves the others their song', async () => {
  const { api, asked, answer } = load()
  const ctrl = new AbortController()
  const cancelled = api.getSongById(7, ctrl.signal)
  const plain = api.getSongById(7)
  ctrl.abort()
  await assert.rejects(cancelled, { name: 'AbortError' })
  answer()
  assert.equal((await plain).id, 7)
  assert.equal(asked.length, 1)
})

test('an edited song is asked for again', async () => {
  const { api, asked, answer } = load()
  const first = api.getSongById(7)
  answer()
  await first
  api.forgetSongById(7)
  const second = api.getSongById(7)
  answer()
  await second
  assert.equal(asked.length, 2)
})
