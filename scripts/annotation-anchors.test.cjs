const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const source = fs.readFileSync(path.join(__dirname, '../src/renderer/src/lib/annotationAnchors.ts'), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText
// lyrics.ts pulls in the store; a tiny LRC reader is enough here.
const lyricsStub = {
  isLrcFormat: (t) => /\[\d{1,2}:\d{2}[.:]\d{2}/.test(t),
  parseLrc: (t) => t.split('\n').filter((l) => /^\[\d/.test(l)).map((l) => ({ text: l.replace(/\[[^\]]*\]/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() })),
}
// The real color tag reader: plain lyrics' lines are compared without their tags.
const colorsMod = { exports: {} }
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/renderer/src/lib/lyricColors.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { module: colorsMod, exports: colorsMod.exports })
const mod = { exports: {} }
vm.runInNewContext(compiled, { module: mod, exports: mod.exports, require: (p) => (p === './lyrics' ? lyricsStub : p === './lyricColors' ? colorsMod.exports : require(p)) })
const { placeAnnotations, lyricLinesOf } = mod.exports

// The module runs in its own realm; compare its arrays by value.
const plain = (v) => JSON.parse(JSON.stringify(v))
const note = (id, anchor_text, anchor_index, span = anchor_text.split('\n').length) => ({ id, anchor_text, anchor_index, span })

test('places a note on its line, ignoring case and spacing', () => {
  const lines = ['Intro', 'I got the  robbery', 'Outro']
  const p = placeAnnotations(lines, [note(1, 'i got the robbery', 1)])
  assert.equal(p.startOf.get(1), 1)
  assert.deepEqual([...p.byLine.keys()], [1])
  assert.equal(p.detached.length, 0)
})

test('a repeated line goes to the copy nearest anchor_index', () => {
  const lines = ['Hook', 'a', 'Hook', 'b', 'Hook']
  assert.equal(placeAnnotations(lines, [note(1, 'Hook', 3)]).startOf.get(1), 2)
  assert.equal(placeAnnotations(lines, [note(1, 'Hook', 9)]).startOf.get(1), 4)
  assert.equal(placeAnnotations(lines, [note(1, 'Hook', 0)]).startOf.get(1), 0)
})

test('survives edits elsewhere, detaches when its line changes', () => {
  const before = ['one', 'two', 'three']
  const after = ['new first line', 'one', 'two', 'three']
  const n = note(1, 'two', 1)
  assert.equal(placeAnnotations(before, [n]).startOf.get(1), 1)
  assert.equal(placeAnnotations(after, [n]).startOf.get(1), 2)
  const changed = placeAnnotations(['one', 'TWO!', 'three'], [n])
  assert.equal(changed.detached.length, 1)
  assert.equal(changed.byLine.size, 0)
})

test('multi-line notes cover every line and skip blank lines between them', () => {
  const lines = ['a', 'b', '', 'c', 'd']
  const p = placeAnnotations(lines, [note(1, 'b\nc', 1)])
  assert.equal(p.startOf.get(1), 1)
  assert.deepEqual([...p.byLine.keys()], [1, 3])
  assert.equal(placeAnnotations(lines, [note(2, 'b\nd', 1)]).detached.length, 1)
})

test('lyricLinesOf prefers synced lyrics and strips word tags', () => {
  const synced = '[ti:x]\n[0:01.00] <0:01.00>No, <0:01.50>no\n[0:03.00] Next'
  assert.deepEqual(plain(lyricLinesOf('plain\nlines', synced)), ['No, no', 'Next'])
  assert.deepEqual(plain(lyricLinesOf('plain\nlines', null)), ['plain', 'lines'])
  assert.deepEqual(plain(lyricLinesOf(null, null)), [])
})
