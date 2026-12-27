// Showing the last answer while the server works on the new one (lastThenFresh in lib/apiClient.ts).
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const LIB = path.join(__dirname, '../src/renderer/src/lib')
function load(file, globals) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(LIB, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exports = {}
  vm.runInNewContext(outputText, { exports, ...globals })
  return exports
}

/** The real client and cache over a server whose answers the test hands out. */
function setup() {
  const kept = new Map()
  const localStorage = {
    get length() { return kept.size },
    key: (i) => [...kept.keys()][i] ?? null,
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => { kept.set(k, v) },
    removeItem: (k) => { kept.delete(k) },
  }
  const asked = []
  const fetch = (url, init = {}) => new Promise((resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
    asked.push({ url, answer: (body, status = 200) => resolve(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })), fail: () => reject(new TypeError('offline')) })
  })
  const cache = load('apiCache.ts', { localStorage, Date, JSON })
  const client = load('apiClient.ts', {
    require: (name) => (name === './apiCache' ? cache : new Proxy({}, { get: (_, key) => (key === 'isIpBlocked' ? async () => false : key === 'isGatewayError' ? (s) => s === 530 : () => {}) })),
    fetch, navigator: { onLine: true }, TypeError, AbortController, AbortSignal, DOMException, Headers, Response, URL, setTimeout, clearTimeout,
  })
  const page = (signal) => client.apiRequest('https://x/people/', { signal, cacheKey: 'https://x/people/' })
  return { asked, cache, page, ...client }
}
const settle = () => new Promise((r) => setTimeout(r, 5))

test('the first time there is only the real one', async () => {
  const { asked, page, lastThenFresh, cache } = setup()
  const shown = []
  const done = lastThenFresh(page, new AbortController().signal, (d) => shown.push(d.n))
  await settle()
  assert.deepEqual(shown, [])
  assert.equal(asked.length, 1)
  asked[0].answer({ n: 1 })
  await done
  assert.deepEqual(shown, [1])
  assert.equal(cache.cacheGet('https://x/people/').n, 1)
})

test('after that the last answer shows at once and the new one takes its place', async () => {
  const { asked, page, lastThenFresh, cache } = setup()
  cache.cacheSet('https://x/people/', { n: 1 })
  const shown = []
  const done = lastThenFresh(page, new AbortController().signal, (d) => shown.push(d.n))
  await settle()
  assert.deepEqual(shown, [1])
  asked[0].answer({ n: 2 })
  await done
  assert.deepEqual(shown, [1, 2])
})

test('a list read page by page runs on its copies, or not at all', async () => {
  const { asked, apiRequest, lastThenFresh, cache } = setup()
  const all = async (signal) => {
    const rows = []
    for (let p = 1; p <= 2; p++) rows.push(...(await apiRequest('u' + p, { signal, cacheKey: 'u' + p })))
    return rows
  }
  cache.cacheSet('u1', ['a'])
  let shown = []
  void lastThenFresh(all, new AbortController().signal, (d) => shown.push(d))
  await settle()
  assert.deepEqual(shown, [], 'half a list is not shown')
  cache.cacheSet('u2', ['b'])
  void lastThenFresh(all, new AbortController().signal, (d) => shown.push(d))
  await settle()
  assert.deepEqual(JSON.stringify(shown), JSON.stringify([['a', 'b']]))
  assert.ok(asked.every((a) => a.url === 'u1'))
})

test('leaving the page keeps the answer without showing it, and coming back joins the request', async () => {
  const { asked, page, lastThenFresh, cache } = setup()
  const left = new AbortController()
  const shown = []
  const first = lastThenFresh(page, left.signal, (d) => shown.push(['left', d.n]))
  await settle()
  left.abort()
  const again = lastThenFresh(page, new AbortController().signal, (d) => shown.push(['back', d.n]))
  await settle()
  assert.equal(asked.length, 1)
  asked[0].answer({ n: 3 })
  await Promise.all([first, again])
  assert.deepEqual(shown, [['back', 3]])
  assert.equal(cache.cacheGet('https://x/people/').n, 3)
})

test('a search is stopped when the next one starts', async () => {
  const { page, lastThenFresh } = setup()
  const c = new AbortController()
  const run = lastThenFresh(page, c.signal, () => assert.fail('nothing to show'), true)
  await settle()
  c.abort()
  await assert.rejects(run, { name: 'AbortError' })
})

test('no answer at all, or only the proxy’s, gives the kept copy', async () => {
  const { asked, page, cache } = setup()
  cache.cacheSet('https://x/people/', { n: 1 })
  const cut = page()
  await settle()
  asked[0].fail()
  assert.equal((await cut).n, 1)
  const gateway = page()
  await settle()
  asked[1].answer('<html>', 530)
  assert.equal((await gateway).n, 1)
})

test('with no copy, the error says so in plain words', async () => {
  const { asked, page } = setup()
  const cut = page()
  await settle()
  asked[0].fail()
  await assert.rejects(cut, { name: 'TypeError', message: 'Couldn’t reach x' })
  const gateway = page()
  await settle()
  asked[1].answer('<html>', 530)
  await assert.rejects(gateway, { name: 'ApiError', message: 'the server isn’t answering right now' })
})

test('a server error is still an error with the last answer up', async () => {
  const { asked, page, lastThenFresh, cache } = setup()
  cache.cacheSet('https://x/people/', { n: 1 })
  const shown = []
  const run = lastThenFresh(page, new AbortController().signal, (d) => shown.push(d.n))
  await settle()
  asked[0].answer({ detail: 'down' }, 500)
  await assert.rejects(run)
  assert.deepEqual(shown, [1])
})
