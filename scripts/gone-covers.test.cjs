// lib/goneCoverKeys.ts: telling which song's picked cover a failed picture was.
// Run: node --test scripts/gone-covers.test.cjs
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const source = fs.readFileSync(path.join(__dirname, '../src/renderer/src/lib/goneCoverKeys.ts'), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText
const mod = { exports: {} }
vm.runInNewContext(compiled, { module: mod, exports: mod.exports, URL })
const { coverKey, prefsByCover, movedCover, isCoverGone, markCoverGone } = mod.exports

const api = (route, p, more = '') => `https://juicewrldapi.com/juicewrld/files/${route}/?path=${encodeURIComponent(p)}${more}`

test('every size of a cover has one key, and another comp has its own', () => {
  const key = coverKey(api('download', 'Cover Arts/A/x y.png'))
  assert.equal(coverKey(api('download', 'Cover Arts/A/x y.png', '&small=1')), key)
  assert.equal(coverKey(api('image-thumbnail', 'Cover Arts/A/x y.png', '&size=512')), key)
  assert.notEqual(coverKey(api('download', 'Cover Arts/A/x y.png', '&channel=community')), key)
  assert.equal(coverKey('data:image/png;base64,AA'), null)
  assert.equal(coverKey(''), null)
})

test('a failed picture leads to the songs that use it', () => {
  const prefs = {
    1: { cover_url: 'Cover Arts/A/x.png' }, 2: { cover_url: null },
    3: { cover_url: 'Cover Arts/A/x.png' }, 4: { cover_url: 'https://gone.example/c.jpg' },
  }
  const by = prefsByCover(prefs, (c) => (c.startsWith('http') ? c : api('download', c)))
  assert.deepEqual([...by.get(coverKey(api('download', 'Cover Arts/A/x.png', '&small=1')))], [1, 3])
  assert.deepEqual([...by.get('https://gone.example/c.jpg')], [4])
  assert.equal(by.size, 2)
})

test('a moved cover is followed only when one file has its name', () => {
  const f = (p) => ({ name: p.split('/').pop(), path: p, type: 'file' })
  assert.equal(movedCover('Old/Lean.png', [f('New/lean.png'), f('New/Lean 2.png')]), 'New/lean.png')
  assert.equal(movedCover('Old/Lean.png', [f('A/Lean.png'), f('B/Lean.png')]), null)
  assert.equal(movedCover('Old/Lean.png', [f('Old/Lean.png'), { ...f('New/Lean.png'), type: 'directory' }]), null)
})

test('a cover counts as gone once marked', () => {
  assert.equal(isCoverGone('x.png'), false)
  markCoverGone('x.png')
  assert.equal(isCoverGone('x.png'), true)
})
