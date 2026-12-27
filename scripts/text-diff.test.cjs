// The word diff review screens use (lib/textDiff.ts), run on its own.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

const file = path.join(__dirname, '../src/renderer/src/lib/textDiff.ts')
const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: 'commonjs', target: 'es2022' } }).outputText
const box = { exports: {}, Uint32Array }
vm.runInNewContext(code, box)
/** [-gone-] and {+new+}, the rest as it is. */
const show = (a, b) => Array.from(box.exports.diffWords(a, b), (p) => (p.kind === 'same' ? p.text : p.kind === 'add' ? `{+${p.text}+}` : `[-${p.text}-]`)).join('')
const sides = (a, b) => { const d = Array.from(box.exports.diffWords(a, b)); return [d.filter((p) => p.kind !== 'add').map((p) => p.text).join(''), d.filter((p) => p.kind !== 'remove').map((p) => p.text).join('')] }

test('a name added after a comma leaves the one before it alone', () => {
  assert.equal(show('Nick Mira', 'Nick Mira, DT'), 'Nick Mira{+, DT+}')
  assert.equal(show('Hide (v1)', 'Hide (v2)'), 'Hide ([-v1-]{+v2+})')
})

test('a changed word is marked by itself', () => {
  assert.equal(show('Late nights, city lights', 'Late night, city lights'), 'Late [-nights-]{+night+}, city lights')
})

test('both sides can be put back together from the parts', () => {
  for (const [a, b] of [['', 'x'], ['a, b', ''], ['one  two\nthree.', 'one two, three!'], ['"q" (r) [s]; t', '"q", r [s] t'], ['same', 'same']]) assert.deepEqual(sides(a, b), [a, b])
})
