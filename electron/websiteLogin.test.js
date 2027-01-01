const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const net = require('node:net')
const test = require('node:test')
const { createWebsiteLogin, CALLBACK_PATH } = require('./websiteLogin')

const freePort = () => new Promise((resolve) => {
  const server = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = /** @type {import('node:net').AddressInfo} */ (server.address())
    server.close(() => resolve(port))
  })
})

async function begin(t) {
  const port = await freePort()
  const login = createWebsiteLogin({ openExternal: async () => {}, port })
  t.after(() => login.cancel())
  const started = await login.start()
  const visit = (params) => fetch(`http://127.0.0.1:${port}${CALLBACK_PATH}?${new URLSearchParams(params)}`)
  return { login, started, visit, waiting: login.wait('https://player.example/') }
}

test('the app gets the code and the verifier behind its challenge', async (t) => {
  const { started, visit, waiting } = await begin(t)
  assert.equal((await visit({ nonce: started.nonce, code: 'one-time' })).status, 200)
  const result = await waiting
  assert.equal(result.code, 'one-time')
  assert.equal(crypto.createHash('sha256').update(result.verifier).digest('base64url'), started.challenge)
  // The verifier stays in the app.
  assert.ok(!JSON.stringify(started).includes(result.verifier))
})

test('a token in the address is not accepted', async (t) => {
  const { started, visit, waiting, login } = await begin(t)
  assert.equal((await visit({ nonce: started.nonce, token: 'abc' })).status, 400)
  login.cancel()
  assert.equal(await waiting, null)
})

test('a wrong nonce is refused and saying no ends the wait', async (t) => {
  const { started, visit, waiting } = await begin(t)
  assert.equal((await visit({ nonce: 'nope', code: 'x' })).status, 400)
  assert.equal((await visit({ nonce: started.nonce, cancelled: '1' })).status, 200)
  assert.deepEqual(await waiting, { cancelled: true })
})

test('a sign-in that ends by itself says why, without pulling the app forward', async (t) => {
  for (const [options, why] of /** @type {[any, any][]} */ ([
    [{ openExternal: async () => { throw new Error('no browser') } }, { failed: true }],
    [{ openExternal: async () => {}, waitMs: 20 }, { expired: true }],
  ])) {
    let done = 0
    const login = createWebsiteLogin({ ...options, onDone: () => { done++ }, port: await freePort() })
    t.after(() => login.cancel())
    await login.start()
    assert.deepEqual(await login.wait('https://player.example/'), why)
    assert.equal(done, 0)
  }
})

test('every sign-in has its own challenge', async (t) => {
  const first = await begin(t)
  const second = await begin(t)
  assert.notEqual(first.started.challenge, second.started.challenge)
})
