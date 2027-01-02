// The catalogue kept on the device for when the server is down or slow (lib/keptLists.ts, lib/ttlCache.ts).
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const LIB = path.join(__dirname, '../src/renderer/src/lib')
function load(file, globals = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(LIB, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exports = {}
  vm.runInNewContext(outputText, { exports, setTimeout, clearTimeout, Promise, Date, ...globals })
  return exports
}

/** Just enough of IndexedDB: one store, answering on a later turn. */
function fakeDb(rows = new Map(), broken = false) {
  const later = (result) => { const ask = { result }; setTimeout(() => ask.onsuccess?.()); return ask }
  const store = {
    get: (k) => later(rows.get(k)),
    put: (v, k) => { rows.set(k, v); return later() },
    clear: () => { rows.clear(); return later() },
  }
  const db = { transaction: () => ({ objectStore: () => store }) }
  const open = () => {
    if (!broken) return later(db)
    const ask = { error: new Error('no database') }
    setTimeout(() => ask.onerror?.())
    return ask
  }
  return { rows, indexedDB: { open }, requestIdleCallback: (run) => setTimeout(run) }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
/** Waits for something to come true, however busy the machine is. */
const until = async (done) => { for (let i = 0; i < 400 && !done(); i++) await wait(5) }
const held = () => ({ got: [], retry: null, replace(d) { this.got.push(d) }, retryIn(ms) { this.retry = ms } })

test('a good answer is handed out and kept', async () => {
  const db = fakeDb()
  const { orKept } = load('keptLists.ts', db)
  assert.equal(await orKept('songs', async () => 'new', held()), 'new')
  await until(() => db.rows.has('songs'))
  assert.equal(db.rows.get('songs'), 'new')
})

test('a failed one gives the copy, and is tried again soon', async () => {
  const { orKept } = load('keptLists.ts', fakeDb(new Map([['songs', 'old']])))
  const h = held()
  assert.equal(await orKept('songs', async () => { throw new Error('down') }, h), 'old')
  assert.equal(h.retry, 30_000)
})

test('with no copy, or no database, the error stands', async () => {
  for (const db of [fakeDb(), fakeDb(new Map([['songs', 'old']]), true)]) {
    const { orKept } = load('keptLists.ts', db)
    await assert.rejects(orKept('songs', async () => { throw new Error('down') }, held()), { message: 'down' })
  }
})

test('a slow one gives the copy, then takes its place', async () => {
  const { orKept } = load('keptLists.ts', fakeDb(new Map([['songs', 'old']])))
  const h = held()
  let answer
  assert.equal(await orKept('songs', () => new Promise((r) => { answer = r }), h, 10), 'old')
  assert.deepEqual(h.got, [])
  answer('new')
  await until(() => h.got.length > 0)
  assert.deepEqual(h.got, ['new'])
})

test('a slow one is waited for when there is no copy', async () => {
  const { orKept } = load('keptLists.ts', fakeDb())
  assert.equal(await orKept('songs', () => wait(40).then(() => 'new'), held(), 5), 'new')
})

test('the TTL cache hands out the late answer, and asks again soon after a stand-in', async () => {
  let now = 0
  class Clock extends Date { static now() { return now } }
  const { createTtlCache } = load('ttlCache.ts', { Date: Clock })
  let asked = 0
  let last
  const cache = createTtlCache(1000, async (h) => { last = h; return `copy ${++asked}` })
  assert.equal(await cache(), 'copy 1')
  last.replace('real')
  assert.equal(await cache(), 'real')
  assert.equal(asked, 1)
  last.retryIn(100)
  now = 90
  assert.equal(await cache(), 'real')
  now = 120
  assert.equal(await cache(), 'copy 2')
})
