const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

// lib/reviewSends.ts: reviews count from the click and go out one at a time.
function load() {
  const source = fs.readFileSync(path.join(__dirname, '../src/renderer/src/lib/reviewSends.ts'), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  const exports = {}
  const timers = []
  vm.runInNewContext(compiled, { exports, setTimeout: (fn) => { timers.push(fn) } })
  return { ...exports, timers }
}
const held = () => { let yes, no; const promise = new Promise((a, b) => { yes = a; no = b }); return { promise, yes, no } }
const ids = (set) => [...set].join(',')
const tick = () => new Promise((r) => setImmediate(r))

test('a row is decided on the click and stays so after the answer', async () => {
  const r = load()
  const answer = held()
  const done = r.sendReview('covers', [1], () => answer.promise)
  assert.equal(ids(r.reviewSendsOf('covers').decided), '1')
  assert.equal(ids(r.reviewSendsOf('covers').sending), '1')
  assert.equal(r.reviewSendsOf('edits').decided.size, 0)
  answer.yes()
  await done
  assert.equal(ids(r.reviewSendsOf('covers').decided), '1')
  assert.equal(r.reviewSendsOf('covers').sending.size, 0)
  r.timers.forEach((fn) => fn())
  assert.equal(r.reviewSendsOf('covers').decided.size, 0)
})

test('a refused row comes back, and the next review still goes out', async () => {
  const r = load()
  const first = held()
  const sent = []
  const a = r.sendReview('covers', [1], () => { sent.push(1); return first.promise })
  const b = r.sendReview('covers', [2], async () => { sent.push(2) })
  await tick()
  assert.deepEqual(sent, [1])
  first.no(new Error('name taken'))
  await assert.rejects(a, /name taken/)
  await b
  assert.deepEqual(sent, [1, 2])
  assert.equal(ids(r.reviewSendsOf('covers').decided), '2')
})

test('the same row is not sent twice, and a batch skips the ones on their way', async () => {
  const r = load()
  const first = held()
  let sends = 0
  const a = r.sendReview('covers', [1], () => { sends++; return first.promise })
  await r.sendReview('covers', [1], async () => { sends++ })
  const batch = r.sendReview('covers', [1, 2, 3], async () => { sends++; return [3] })
  assert.equal(ids(r.reviewSendsOf('covers').decided), '1,2,3')
  first.yes()
  await Promise.all([a, batch])
  assert.equal(sends, 2)
  assert.equal(ids(r.reviewSendsOf('covers').decided), '1,2')
})

test('watchers hear of every change until they stop', async () => {
  const r = load()
  let heard = 0
  const stop = r.watchReviewSends('covers', () => { heard++ })
  await r.sendReview('covers', [1], async () => {})
  assert.equal(heard, 2)
  stop()
  r.forgetReview('covers', [1])
  assert.equal(heard, 2)
  assert.equal(r.reviewSendsOf('covers').decided.size, 0)
})
