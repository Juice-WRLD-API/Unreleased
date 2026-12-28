// A playlist's sessions are looked up a few at a time, and wait when the server says so: all at once got people's
// networks blocked and left songs out of the export.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const compile = (name) => ts.transpileModule(
  fs.readFileSync(path.join(__dirname, `../src/renderer/src/lib/${name}.ts`), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } },
).outputText

class RateLimitedError extends Error {
  constructor(retryAfterMs) { super('slow down'); this.retryAfterMs = retryAfterMs }
}

function load() {
  const clock = { now: 0 }
  const toasts = []
  const run = (code, modules) => {
    const mod = { exports: {} }
    vm.runInNewContext(code, {
      module: mod, exports: mod.exports, require: (n) => modules[n], DOMException,
      Date: { now: () => clock.now },
      // Time passes only by waiting, and at once.
      setTimeout: (f, ms) => setImmediate(() => { clock.now = Math.max(clock.now, clock.now + ms); f() }),
    })
    return mod.exports
  }
  const { lookupInBulk } = run(compile('bulkLookups'), {
    './requestLimiter': run(compile('requestLimiter'), {}),
    './apiClient': { isRateLimited: (e) => e instanceof RateLimitedError },
    './appToast': { showAppToast: (t) => toasts.push(t) },
  })
  return { lookupInBulk, clock, toasts }
}

const tick = () => new Promise((resolve) => setImmediate(resolve))

test('a long list goes a few at a time and keeps its order', async () => {
  const { lookupInBulk, toasts } = load()
  let active = 0
  let most = 0
  const out = await Promise.all(Array.from({ length: 40 }, (_, i) => lookupInBulk(async () => {
    most = Math.max(most, ++active)
    await tick()
    active--
    return i
  })))
  assert.equal(most, 3)
  assert.deepEqual(out, Array.from({ length: 40 }, (_, i) => i))
  assert.equal(toasts.length, 0)
})

test('told to wait, the whole list waits and no song is lost', async () => {
  const { lookupInBulk, clock, toasts } = load()
  // 10 a minute, as the server counts: refused ones are told how long is left.
  let windowStart = 0
  let used = 0
  let refused = 0
  const ask = async () => {
    await tick()
    if (clock.now - windowStart >= 60_000) { windowStart = clock.now; used = 0 }
    if (++used > 10) { refused++; throw new RateLimitedError(60_000 - (clock.now - windowStart)) }
  }
  const out = await Promise.all(Array.from({ length: 45 }, (_, i) => lookupInBulk(async () => { await ask(); return i })))
  assert.equal(out.length, 45)
  assert.ok(refused <= 3 * 4, `${refused} refusals`)
  assert.ok(toasts.length > 0)
})

test('other errors go straight through, and a server that never lets up is given up on', async () => {
  const { lookupInBulk } = load()
  let asked = 0
  await assert.rejects(lookupInBulk(async () => { asked++; throw new Error('none') }), /none/)
  assert.equal(asked, 1)
  asked = 0
  await assert.rejects(lookupInBulk(async () => { asked++; throw new RateLimitedError(null) }), /slow down/)
  assert.equal(asked, 5)
  assert.equal(await lookupInBulk(async () => 'free again'), 'free again')
})
