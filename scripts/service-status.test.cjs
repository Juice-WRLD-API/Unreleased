const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

// The outage monitor must tell "the site is down" from "this network is on the
// API's IP blocklist", and leave the caller's response readable.
const compiled = ts.transpileModule(
  fs.readFileSync(path.join(__dirname, '../src/renderer/src/lib/serviceStatus.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } },
).outputText

const SONGS = 'https://api.test/juicewrld/songs/'
// From a server that doesn't say which block it is, and from one that does.
const blockedRes = () => new Response('{"detail":"Access from your network has been blocked.","code":"ip_blocked"}', { status: 403 })
const namedRes = (ip, id) => new Response(JSON.stringify({ detail: 'Access from your network has been blocked.', code: 'ip_blocked', ip, block_id: id }), { status: 403 })
const UNNAMED = { ip: null, id: null }

function load(health) {
  const toasts = []
  const mod = { exports: {} }
  const modules = {
    react: {},
    './apiServers': { API_HOST: 'api.test', JWAPI_BASE: 'https://api.test/juicewrld', routeUrl: (p) => `https://api.test/juicewrld${p}` },
    './appToast': { showAppToast: (m) => toasts.push(m) },
  }
  vm.runInNewContext(compiled, {
    module: mod, exports: mod.exports, require: (n) => modules[n], URL, AbortController, navigator: { onLine: true },
    window: { addEventListener() {}, removeEventListener() {} }, fetch: async () => health.next(),
    setTimeout: () => 1, clearTimeout() {},
  })
  mod.exports.startOutageMonitor()
  return { ...mod.exports, toasts }
}

test('a blocked network is not an outage, and clears once an answer gets through', async () => {
  const health = { next: blockedRes }
  const s = load(health)
  s.noteApiResult(SONGS, 403)
  s.noteIpBlocked(SONGS, UNNAMED)
  assert.equal(s.getStatus().state, 'blocked')
  assert.equal(s.ipBlockText(s.getStatus().block), '')
  assert.equal(await s.recheck(), false)
  s.noteApiResult(SONGS, 403)
  assert.equal(s.getStatus().state, 'blocked')
  health.next = () => new Response('{"status":"ok"}')
  s.noteApiResult(SONGS, 200)
  await s.recheck()
  assert.equal(s.getStatus().state, 'up')
  assert.equal(s.toasts.length, 1)
  assert.match(s.toasts[0], /can reach/)
})

test('it says which address and block it is, follows a change, and forgets them once back', async () => {
  const health = { next: () => namedRes('198.51.100.4', 75) }
  const s = load(health)
  s.noteIpBlocked(SONGS, await s.ipBlockOf(namedRes('203.0.113.7', 74)))
  assert.equal(s.ipBlockText(s.getStatus().block), 'IP 203.0.113.7 · Block #74')
  await s.recheck()
  assert.equal(s.getStatus().state, 'blocked')
  assert.equal(s.ipBlockText(s.getStatus().block), 'IP 198.51.100.4 · Block #75')
  health.next = () => new Response('{"status":"ok"}')
  await s.recheck()
  assert.equal(s.getStatus().state, 'up')
  assert.equal(s.getStatus().block, null)
})

test('an ordinary 403 or failure is not a block', async () => {
  const s = load({ next: () => new Response('', { status: 502 }) })
  assert.equal(await s.ipBlockOf(new Response('{"detail":"No."}', { status: 403 })), null)
  assert.equal(await s.ipBlockOf(new Response('<html>', { status: 403 })), null)
  const res = blockedRes()
  assert.deepEqual({ ...await s.ipBlockOf(res) }, UNNAMED)
  assert.equal((await res.json()).code, 'ip_blocked')
  await s.recheck()
  assert.equal(s.getStatus().state, 'down')
  s.noteIpBlocked('https://elsewhere.test/', UNNAMED)
  assert.equal(s.getStatus().state, 'down')
})
