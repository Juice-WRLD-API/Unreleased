// Back and Forward over pages and what was open on them (lib/navHistory.ts).
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const { outputText } = ts.transpileModule(
  fs.readFileSync(path.join(__dirname, '../src/renderer/src/lib/navHistory.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
)
const mod = {}
vm.runInNewContext(outputText, { exports: mod, queueMicrotask, setTimeout })

const p = (view, id = null) => ({ view, id })
const turn = () => new Promise((r) => setTimeout(r, 1))
/** Goes somewhere, one place a turn, as clicks do. */
async function go(nav, ...places) { for (const to of places) { nav.moved(to); await turn() } }
async function step(nav, way) {
  const to = nav.next(way)
  if (to) nav.during(way, () => nav.moved(to))
  await turn()
  return to && mod.placeKey(to)
}

test('back goes through what was open, not only the pages', async () => {
  const nav = mod.createNavHistory(p('home'))
  await go(nav, p('albums'), p('albums', 7), p('track', 1), p('track', 2))
  assert.deepEqual([await step(nav, 'back'), await step(nav, 'back'), await step(nav, 'back'), await step(nav, 'back'), await step(nav, 'back')],
    ['track:1', 'albums:7', 'albums:', 'home:', null])
  assert.deepEqual([await step(nav, 'forward'), await step(nav, 'forward')], ['albums:', 'albums:7'])
})

test('going somewhere new drops the way forward', async () => {
  const nav = mod.createNavHistory(p('home'))
  await go(nav, p('charts'), p('track', 1))
  await step(nav, 'back')
  await go(nav, p('news'))
  assert.equal(nav.next('forward'), null)
  assert.equal(await step(nav, 'back'), 'charts:')
})

test('several changes in one turn are one step', async () => {
  const nav = mod.createNavHistory(p('playlists', 5))
  // Opening a device playlist from a site one: the id goes first, then the other comes.
  nav.moved(p('playlists'))
  assert.equal(nav.midTurn(), true)
  nav.moved(p('playlists', 'mine'))
  await turn()
  assert.equal(nav.midTurn(), false)
  assert.equal(await step(nav, 'back'), 'playlists:5')
  assert.equal(nav.next('back'), null)
})

test('there and back within one turn is no step', async () => {
  const nav = mod.createNavHistory(p('home'))
  nav.moved(p('news'))
  nav.moved(p('home'))
  await turn()
  assert.equal(nav.next('back'), null)
  assert.equal(nav.cameBack(), false)
})

test('a page counts as come back to on Back, Forward and straight back', async () => {
  const nav = mod.createNavHistory(p('home'))
  await go(nav, p('charts'), p('track', 1))
  assert.equal(nav.cameBack(), false)
  await go(nav, p('charts'))
  assert.equal(nav.cameBack(), true)
  await go(nav, p('news'))
  assert.equal(nav.cameBack(), false)
  await step(nav, 'back')
  assert.equal(nav.cameBack(), true)
  await step(nav, 'forward')
  assert.equal(nav.cameBack(), true)
})

test("the browser's own Back keeps the steps in line", async () => {
  const nav = mod.createNavHistory(p('home'))
  await go(nav, p('charts'), p('track', 1))
  nav.browserStep()
  nav.moved(p('charts'))
  await turn(); await turn()
  assert.equal(nav.cameBack(), true)
  assert.equal(nav.how(), 'new')
  assert.equal(mod.placeKey(nav.next('back')), 'home:')
  assert.equal(mod.placeKey(nav.next('forward')), 'track:1')
})

test('siblings are not stopped at', async () => {
  const nav = mod.createNavHistory(p('home'))
  await go(nav, p('snippets'), p('footage'), p('snippets'))
  nav.skipBack(['snippets', 'footage'])
  assert.equal(mod.placeKey(nav.next('back')), 'home:')
})

test('it starts where the app settles, and stays short', async () => {
  const nav = mod.createNavHistory(p('home'))
  await go(nav, p('wrld'))
  nav.startAt(p('wrld'))
  assert.equal(nav.next('back'), null)
  await go(nav, ...Array.from({ length: 120 }, (_, i) => p('track', i)))
  let steps = 0
  while (await step(nav, 'back')) steps++
  assert.equal(steps, 50)
})
