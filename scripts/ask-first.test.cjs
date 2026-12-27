// "Are you sure?" in the app's own dialog (lib/askFirst.ts) and the terminal's
// questions on top of it: who gets which answer, and how a question is split.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { join } = require('node:path')
const { readFileSync, readdirSync } = require('node:fs')
const { buildSync } = require('esbuild')

const src = join(__dirname, '../src/renderer/src')
function load() {
  const out = buildSync({
    stdin: { contents: "export * from './lib/askFirst'; export { confirmAction } from './lib/terminal/types'", resolveDir: src, loader: 'ts' },
    bundle: true, format: 'cjs', write: false, platform: 'neutral',
  }).outputFiles[0].text
  const mod = { exports: {} }
  const window = { asked: [], confirm(m) { this.asked.push(m); return true } }
  new Function('module', 'exports', 'window', out)(mod, mod.exports, window)
  return { ...mod.exports, window }
}

test('questions are answered one at a time, in order', async () => {
  const a = load()
  a.subscribeQuestions(() => {})
  const one = a.askFirst({ title: 'One?', action: 'Yes' })
  const two = a.askFirst({ title: 'Two?', action: 'Yes' })
  assert.equal(a.currentQuestion().title, 'One?')
  a.currentQuestion().answer(false)
  assert.equal(a.currentQuestion().title, 'Two?')
  a.currentQuestion().answer(true)
  assert.equal(a.currentQuestion(), null)
  assert.deepEqual([await one, await two], [false, true])
})

test('the same question asked twice goes ahead once', async () => {
  const a = load()
  a.subscribeQuestions(() => {})
  const first = a.askFirst({ title: 'Delete it?', action: 'Delete' })
  assert.equal(await a.askFirst({ title: 'Delete it?', action: 'Delete' }), false)
  const q = a.currentQuestion()
  q.answer(true)
  q.answer(false)
  assert.equal(await first, true)
  assert.equal(a.currentQuestion(), null)
})

test('a window with no dialog falls back to the plain one', async () => {
  const a = load()
  assert.equal(await a.askFirst({ title: 'Go?', text: 'Far.', action: 'Go' }), true)
  assert.deepEqual(a.window.asked, ['Go?\n\nFar.'])
})

test("the terminal's question splits after the question, not inside a name", async () => {
  const a = load()
  a.subscribeQuestions(() => {})
  const lines = []
  const ctx = { scripted: false, print: (t) => lines.push(t) }
  for (const [message, title, text, action] of [
    ['Delete role #4? It can\'t be undone.', 'Delete role #4?', 'It can\'t be undone.', 'Delete'],
    ['Leave "Who? Me"? You need a new invite.', 'Leave "Who? Me"?', 'You need a new invite.', 'Leave'],
    ['End the party for everyone?', 'End the party for everyone?', undefined, 'Go ahead'],
  ]) {
    const going = a.confirmAction(ctx, message, false)
    const q = a.currentQuestion()
    assert.deepEqual([q.title, q.text, q.action], [title, text, action])
    q.answer(false)
    assert.equal(await going, false)
  }
  assert.deepEqual(lines, ['cancelled', 'cancelled', 'cancelled'])
  assert.equal(await a.confirmAction(ctx, 'Delete it?', true), true)
  await assert.rejects(a.confirmAction({ scripted: true, print() {} }, 'Delete it?', false), /-y/)
})

test('every terminal command waits for its answer', () => {
  const dir = join(src, 'lib/terminal')
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.ts') && n !== 'types.ts')) {
    const text = readFileSync(join(dir, f), 'utf8')
    const all = text.match(/confirmAction\(/g)?.length ?? 0
    const awaited = text.match(/await confirmAction\(/g)?.length ?? 0
    assert.equal(awaited, all, `${f}: a confirmAction without await reads as a yes`)
  }
})
