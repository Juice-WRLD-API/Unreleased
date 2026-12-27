// lib/quickSearch.ts: the matching behind quick open (Ctrl+K).
// Run: node --test scripts/quick-search.test.cjs
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const source = fs.readFileSync(path.join(__dirname, '../src/renderer/src/lib/quickSearch.ts'), 'utf8')
const mod = { exports: {} }
vm.runInNewContext(ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { module: mod, exports: mod.exports })
const { fold, scoreText, scoreTypo, oneTypoApart } = mod.exports
// Copied out: an array made inside the vm is never deep-equal to one from here.
const rank = (...args) => [...mod.exports.rank(...args)]

const songs = ['Lucid Dreams', 'Lucid Dreams (Remix)', 'All Girls Are the Same', 'Ran$om', 'Come & Go', 'Wishing Well', "Wouldn't Leave", 'Lean Wit Me', 'Robbery']
const find = (q, slips = false) => rank(songs, q, (s) => [fold(s)], 5, { slips }).map((r) => r.item)

test('names are folded the way people type them', () => {
  assert.equal(fold('Ran$om'), 'ransom')
  assert.equal(fold('Come & Go'), 'come and go')
  assert.equal(fold("Wouldn't  Leave!"), 'wouldnt leave')
  assert.equal(fold('Café (V2) [Demo]'), 'cafe v2 demo')
  assert.equal(fold('   '), '')
})

test('the closest name comes first', () => {
  assert.deepEqual(find('lucid dreams'), ['Lucid Dreams', 'Lucid Dreams (Remix)'])
  assert.deepEqual(find('ransom'), ['Ran$om'])
  assert.deepEqual(find('come and'), ['Come & Go'])
  assert.deepEqual(find('girls same'), ['All Girls Are the Same'])
  // A word it starts with beats one further in: Lean Wit Me, then Wouldn't Leave.
  assert.deepEqual(find('lea'), ['Lean Wit Me', "Wouldn't Leave"])
})

test('exact, start, word start, scattered words and middle rank in that order', () => {
  const scores = [
    scoreText('robbery', 'robbery'), scoreText('robbery live', 'robbery'), scoreText('the robbery', 'robbery'),
    scoreText('rich and blind', 'blind rich'), scoreText('strawberry', 'berry'),
  ]
  assert.deepEqual([...scores].sort((a, b) => b - a), scores)
  assert.equal(scoreText('robbery', 'zzz'), 0)
  assert.equal(scoreText('', 'a'), 0)
  assert.equal(scoreText('robbery', ''), 0)
})

test('one slip is forgiven, but only when asked to', () => {
  assert.deepEqual(find('robery'), [])
  assert.deepEqual(find('robery', true), ['Robbery'])
  assert.deepEqual(find('lucid draems', true), ['Lucid Dreams', 'Lucid Dreams (Remix)'])
  assert.deepEqual(find('wishng', true), ['Wishing Well'])
  assert.deepEqual(find('xyz', true), [])
  // Short words have to be right.
  assert.equal(scoreTypo('go', 'ga'), 0)
})

test('oneTypoApart knows a wrong, missing, extra and swapped letter', () => {
  for (const w of ['dreoms', 'drems', 'dreaams', 'dreame', 'draems']) assert.equal(oneTypoApart(w, 'dreams'), true, w)
  for (const w of ['dreamers', 'drms', 'smaerd', 'droomy']) assert.equal(oneTypoApart(w, 'dreams'), false, w)
})

test('ties go to what the caller prefers, and other names count a little less', () => {
  const list = [{ id: 1, names: ['bad boy'], cat: 1 }, { id: 2, names: ['bad boy'], cat: 0 }, { id: 3, names: ['other', 'bad boy'], cat: 0 }]
  assert.deepEqual(rank(list, 'bad boy', (s) => s.names, 5, { prefer: (s) => s.cat }).map((r) => r.item.id), [2, 1, 3])
  assert.equal(rank(list, 'bad boy', (s) => s.names, 1).length, 1)
  assert.equal(rank(list, '  ', (s) => s.names, 5).length, 0)
})
