const test = require('node:test')
const assert = require('node:assert')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const ts = require('typescript')

const src = readFileSync(join(__dirname, '../src/renderer/src/lib/rowKeys.ts'), 'utf8')
const mod = { exports: {} }
new Function('module', 'exports', ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(mod, mod.exports)
const { nextBox } = mod.exports

const list = Array.from({ length: 5 }, (_, i) => ({ left: 10, top: i * 54, width: 900, height: 54 }))
// Four cards a line, the last line short.
const grid = Array.from({ length: 10 }, (_, i) => ({ left: (i % 4) * 210, top: Math.floor(i / 4) * 260, width: 200, height: 250 }))

test('a list goes one row at a time and stops at its ends', () => {
  assert.equal(nextBox(list, 0, 'down'), 1)
  assert.equal(nextBox(list, 3, 'up'), 2)
  assert.equal(nextBox(list, 4, 'down'), -1)
  assert.equal(nextBox(list, 0, 'up'), -1)
  assert.equal(nextBox(list, 2, 'left'), -1)
  assert.equal(nextBox(list, 2, 'right'), -1)
})

test('a grid keeps its column going up and down, and its line going sideways', () => {
  assert.equal(nextBox(grid, 1, 'down'), 5)
  assert.equal(nextBox(grid, 9, 'up'), 5)
  assert.equal(nextBox(grid, 5, 'right'), 6)
  assert.equal(nextBox(grid, 5, 'left'), 4)
  assert.equal(nextBox(grid, 3, 'right'), -1)
  assert.equal(nextBox(grid, 4, 'left'), -1)
})

test('down onto a short last line takes the closest card', () => {
  assert.equal(nextBox(grid, 7, 'down'), 9)
})

test('rows of different heights still go in order', () => {
  const mixed = [{ left: 0, top: 0, width: 500, height: 60 }, { left: 0, top: 60, width: 500, height: 200 }, { left: 0, top: 260, width: 500, height: 60 }]
  assert.equal(nextBox(mixed, 0, 'down'), 1)
  assert.equal(nextBox(mixed, 1, 'down'), 2)
  assert.equal(nextBox(mixed, 2, 'up'), 1)
})

test('a row that is gone goes nowhere', () => {
  assert.equal(nextBox(list, -1, 'down'), -1)
  assert.equal(nextBox([], 0, 'down'), -1)
})
