const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const path = require('node:path')
const test = require('node:test')
const { createHash } = require('node:crypto')
const { createLite, litePath, asksForFull } = require('./liteVersion')

/** A lite whose process does what `act` says. Keeps how it was started and what it was sent. */
function fakeLite(act = (_child) => {}, options = {}) {
  /** @type {{ args: string[], options: any, sent: string }[]} */
  const runs = []
  const spawn = /** @type {any} */ ((_exe, args, spawnOptions) => {
    const run = { args, options: spawnOptions, sent: '' }
    runs.push(run)
    const child = /** @type {any} */ (new EventEmitter())
    child.unref = () => {}
    if (spawnOptions.stdio[0] === 'pipe') {
      child.stdin = Object.assign(new EventEmitter(), { end: (text, done) => { run.sent = text; setImmediate(done) } })
    }
    setImmediate(() => act(child))
    return child
  })
  const lite = createLite({ exe: 'C:\\app\\r-released.exe', appPath: 'C:\\app\\Unreleased.exe', spawn, exists: () => true, staysUpMs: 20, answerMs: 40, ...options })
  return { lite, runs }
}

test('starts Lite with the way back, and no sign-in when there is none', async () => {
  const { lite, runs } = fakeLite()
  await lite.start()
  assert.deepEqual(runs[0].args, ['--unreleased=C:\\app\\Unreleased.exe'])
  assert.equal(runs[0].options.detached, true)
})

test('hands the sign-in over on stdin and never as an argument', async () => {
  const { lite, runs } = fakeLite()
  const challenge = lite.challenge()
  await lite.start('one-time-code')
  const { code, verifier } = JSON.parse(runs[0].sent)
  assert.equal(code, 'one-time-code')
  assert.equal(createHash('sha256').update(verifier).digest('base64url'), challenge)
  assert.deepEqual(runs[0].args, ['--unreleased=C:\\app\\Unreleased.exe', '--handoff'])
  // A verifier is good for one start.
  await lite.start('one-time-code')
  assert.equal(runs[1].sent, '')
})

test('waits until the code has been read, but not for good', async () => {
  const never = fakeLite((child) => { child.stdin.end = () => {} })
  never.lite.challenge()
  await never.lite.start('code')
})

test('a Lite that closes at once has not started', async () => {
  await assert.rejects(fakeLite((child) => child.emit('exit', 1)).lite.start(), /closed right away/)
  await assert.rejects(fakeLite((child) => child.emit('error', new Error('blocked'))).lite.start(), /blocked/)
  await assert.rejects(fakeLite(undefined, { exists: () => false }).lite.start(), /missing/)
  // It found a running copy and brought that forward.
  await fakeLite((child) => child.emit('exit', 0)).lite.start()
})

test('knows whether a running copy came forward', async () => {
  assert.equal(await fakeLite((child) => child.emit('exit', 0)).lite.bringForward(), true)
  assert.equal(await fakeLite((child) => child.emit('exit', 1)).lite.bringForward(), false)
  assert.equal(await fakeLite((child) => child.emit('error', new Error('no'))).lite.bringForward(), false)
  assert.equal(await fakeLite().lite.bringForward(), false)
})

test('is looked for on Windows only', () => {
  const where = { resources: path.join('app', 'resources'), root: 'repo' }
  assert.equal(litePath({ platform: 'darwin', packaged: true, ...where }), null)
  assert.equal(litePath({ platform: 'win32', packaged: true, ...where }), path.join('app', 'resources', 'r-released.exe'))
  assert.equal(litePath({ platform: 'win32', packaged: false, ...where }), path.join('repo', 'build', 'lite', 'r-released.exe'))
  assert.equal(createLite({ exe: null }).available(), false)
})

test('only the exact argument asks for the full app', () => {
  assert.equal(asksForFull(['Unreleased.exe', '--full-version']), true)
  assert.equal(asksForFull(['Unreleased.exe', '--task=next']), false)
  assert.equal(asksForFull(undefined), false)
})
