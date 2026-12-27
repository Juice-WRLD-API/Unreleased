const test = require('node:test')
const assert = require('node:assert')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const ts = require('typescript')

const src = readFileSync(join(__dirname, '../src/renderer/src/lib/savedSearches.ts'), 'utf8')
const mod = { exports: {} }
new Function('module', 'exports', ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(mod, mod.exports)
const { cleanSaved, emptySetup, isSearch, sameSearch, suggestName, MAX_SAVED } = mod.exports

test('a name says what the search finds', () => {
  const name = (query, more = {}) => suggestName({ ...emptySetup(query), ...more })
  assert.equal(name('lucid dreams'), 'lucid dreams')
  assert.equal(name('beat:"Take A Daytrip" is:liked', { categories: ['unreleased'] }), 'Take A Daytrip, liked, Unreleased')
  assert.equal(name('love bpm:140-160 has:snippets sort:date'), 'love, 140-160 BPM, has snippets')
  assert.equal(name('', { eras: ['DRFL'], offline: 'have' }), 'DRFL, Downloaded')
  assert.equal(name('x'.repeat(200)).length, 60)
})

test('only a search is worth keeping', () => {
  assert.equal(isSearch(emptySetup('  ')), false)
  assert.equal(isSearch({ ...emptySetup(), sort: { field: 'name', dir: 'asc' } }), false)
  assert.equal(isSearch({ ...emptySetup(), snippets: true }), true)
})

test('the same songs in another order are the same search', () => {
  const a = { ...emptySetup('Cite  Me'), categories: ['released', 'unreleased'], sort: { field: 'name', dir: 'asc' } }
  assert.equal(sameSearch(a, { ...emptySetup(' cite me '), categories: ['unreleased', 'released'] }), true)
  assert.equal(sameSearch(a, { ...emptySetup('cite me'), categories: ['released'] }), false)
  assert.equal(sameSearch(emptySetup('a'), { ...emptySetup('a'), offline: 'have' }), false)
})

test('a damaged list keeps what can be read', () => {
  assert.deepEqual(cleanSaved(null), [])
  assert.deepEqual(cleanSaved({ id: 'x' }), [])
  const list = cleanSaved([
    null, 3, { id: 'a' }, { id: 'b', name: 'Nothing in it' },
    { id: 'c', name: ' Mine ', query: 'love', categories: ['released', 4], offline: 'no', sort: { field: 'name' } },
    { id: 'c', name: 'Twice', query: 'love' },
    { id: 'd', name: '', query: 'hate' },
  ])
  assert.deepEqual(list, [
    { id: 'c', name: 'Mine', query: 'love', categories: ['released'], eras: [], offline: 'all', snippets: false, sort: { field: 'name', dir: 'desc' } },
    { id: 'd', name: 'hate', query: 'hate', categories: [], eras: [], offline: 'all', snippets: false, sort: null },
  ])
  assert.equal(cleanSaved(Array.from({ length: 200 }, (_, i) => ({ id: `n${i}`, name: 'x', query: 'y' }))).length, MAX_SAVED)
})
