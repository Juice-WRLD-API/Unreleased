// Reordering a playlist kept on this device, and putting back what was taken out.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const file = path.join(__dirname, '../src/renderer/src/lib/listOrder.ts')
const mod = { exports: {} }
vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { module: mod, exports: mod.exports })
const { moveIds, putBack } = mod.exports
const L = (s) => s.split('')
const S = (s) => new Set(L(s))

test('one or several go before or after the row they are dropped on', () => {
  assert.equal(moveIds(L('abcde'), S('a'), 'c', true).join(''), 'bcade')
  assert.equal(moveIds(L('abcde'), S('e'), 'b', false).join(''), 'aebcd')
  assert.equal(moveIds(L('abcde'), S('bd'), 'e', true).join(''), 'acebd')
})

test('dropped where it already is, on itself or on nothing, the list is the same one', () => {
  const list = L('abc')
  assert.equal(moveIds(list, S('a'), 'b', false), list)
  assert.equal(moveIds(list, S('a'), 'a', true), list)
  assert.equal(moveIds(list, S('a'), 'z', true), list)
})

test('undo puts songs back where they were', () => {
  assert.equal(putBack(L('ace'), L('abcde'), S('bd')).join(''), 'abcde')
  assert.equal(putBack(L('bc'), L('abc'), S('a')).join(''), 'abc')
})

test('and next to what is left when the list changed meanwhile', () => {
  assert.equal(putBack(L('eax'), L('abcde'), S('b')).join(''), 'eabx')
  assert.equal(putBack(L('ab'), L('ab'), S('b')).join(''), 'ab')
})
