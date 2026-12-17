// Repeats in the sync tool's model (src/renderer/src/lib/syncedLyrics.ts):
// a section that repeats an earlier one is filled in from its first stamp, and
// one line's word spacing can be pasted on another.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const test = require('node:test')

const load = (file, deps = {}) => {
  const mod = { exports: {} }
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: p => deps[p] ?? {} })
  return mod.exports
}
const sync = load('src/renderer/src/lib/syncedLyrics.ts', { './lyricBackground': load('src/renderer/src/lib/lyricBackground.ts') })
const starts = l => JSON.parse(JSON.stringify(sync.wordsOf(l).map(w => w.start)))
const parse = (...l) => sync.parseSyncedLyrics(l.join('\n'))

const CHORUS = ['[0:10.00] <0:10.00>All <0:10.50>girls', '[0:12.00] <0:12.00>are <0:12.40>the <0:12.90>same<0:13.50>']
const VERSE = '[0:20.00] <0:20.00>Verse'

test('stamping the first word of a repeated section fills the rest with the same spacing', () => {
  const lines = parse(...CHORUS, VERSE, 'all girls,', 'Are the same', 'Something else')
  const r = sync.stampAndFill(lines, { line: 3, word: 0 }, 30.2, 'words')
  assert.equal(r.filled, 2)
  assert.deepEqual(starts(r.lines[3]), [30.2, 30.7])
  assert.deepEqual(starts(r.lines[4]), [32.2, 32.6, 33.1])
  assert.equal(r.lines[4].start, 32.2)
  assert.equal(r.lines[4].end, 33.7)
  assert.equal(r.lines[4].text, 'Are the same')
  assert.deepEqual(starts(r.lines[5]), [null, null])
  // Nothing happens on any other word, or with filling off.
  assert.equal(sync.stampAndFill(lines, { line: 3, word: 1 }, 30.2, 'words').filled, 0)
  assert.equal(sync.stampAndFill(lines, { line: 3, word: 0 }, 30.2, 'words', false).filled, 0)
})

test('one matching line alone is not a repeat, and an untimed section has nothing to give', () => {
  assert.equal(sync.stampAndFill(parse(...CHORUS, VERSE, 'All girls', 'Nope'), { line: 3, word: 0 }, 30, 'words').filled, 0)
  assert.equal(sync.stampAndFill(parse('All girls', 'are the same', VERSE, 'All girls', 'are the same'), { line: 3, word: 0 }, 30, 'words').filled, 0)
})

test('filling never replaces a time, and stops where the section already has some', () => {
  const lines = parse(...CHORUS, '[0:14.00] <0:14.00>End', VERSE, 'All girls', '[0:33.00] <0:33.00>are the same', 'End')
  const r = sync.stampAndFill(lines, { line: 4, word: 0 }, 30, 'words')
  assert.equal(r.filled, 1)
  assert.deepEqual(starts(r.lines[5]), [33, null, null])
  assert.deepEqual(starts(r.lines[6]), [null])
  // A line that only has a line time keeps it, and its words follow from there.
  const timed = sync.stampAndFill(parse(...CHORUS, VERSE, 'All girls', '[0:32.30] are the same'), { line: 3, word: 0 }, 30, 'words')
  assert.equal(timed.lines[4].start, 32.3)
  assert.deepEqual(starts(timed.lines[4]), [32.3, 32.7, 33.2])
})

test('adlibs do not affect the match, and are only filled where they are the same', () => {
  const lines = parse(
    '[0:10.00] <0:10.00>All <0:10.50>girls <0:10.80>(yeah)', '[0:11.00] <0:11.00>(ooh)', CHORUS[1], VERSE,
    'All girls (what)', '(ooh)', 'are the same', VERSE.replaceAll('20', '40'),
    'All girls (yeah)', 'are the same')
  const a = sync.stampAndFill(lines, { line: 4, word: 0 }, 30, 'words')
  assert.deepEqual(starts(a.lines[4]), [30, 30.5, null])
  assert.deepEqual(starts(a.lines[5]), [31])
  assert.deepEqual(starts(a.lines[6]), [32, 32.4, 32.9])
  const b = sync.stampAndFill(lines, { line: 8, word: 0 }, 50, 'words')
  assert.deepEqual(starts(b.lines[8]), [50, 50.5, 50.8])
  assert.deepEqual(starts(b.lines[9]), [52, 52.4, 52.9])
})

test('lines mode fills line times', () => {
  const r = sync.stampAndFill(parse('[0:10.00] A', '[0:12.00] B', '[0:20.00] C', 'A', 'B'), { line: 3, word: null }, 30, 'lines')
  assert.equal(r.filled, 2)
  assert.deepEqual([r.lines[3].start, r.lines[4].start], [30, 32])
  assert.equal(r.lines[4].words, null)
})

test('stamping a filled line again moves the rest of the fill with it, and nothing timed by hand', () => {
  const lines = parse(...CHORUS, '[0:14.00] <0:14.00>End <0:14.50>it', VERSE, 'All girls', 'are the same', 'End it', '[0:50.00] <0:50.00>After')
  const filled = sync.stampAndFill(lines, { line: 4, word: 0 }, 30, 'words').lines
  // The tool reads its lines back from the LRC and puts the marks back on.
  const back = sync.withCopied(sync.parseSyncedLyrics(sync.serializeSyncedLyrics(filled)), sync.copiedKeys(filled))
  const r = sync.stampAndFill(back, { line: 5, word: 0 }, 32.2, 'words').lines
  assert.deepEqual(starts(r[4]), [30, 30.5])
  assert.deepEqual(starts(r[5]), [32.2, 32.6, 33.1])
  assert.equal(r[5].start, 32.2)
  assert.equal(r[5].end, 33.7)
  assert.deepEqual(starts(r[6]), [34.2, 34.7])
  assert.deepEqual(starts(r[7]), [50])
  // A word put right by hand stays where it was put.
  const fixed = sync.stampAndFill(back, { line: 6, word: 1 }, 35, 'words').lines
  assert.deepEqual(starts(sync.stampAndFill(fixed, { line: 5, word: 0 }, 32.2, 'words').lines[6]), [34.2, 35])
  // Without the marks, stamping moves only the word.
  assert.deepEqual(starts(sync.stampAndFill(lines, { line: 0, word: 0 }, 10.1, 'words').lines[0]), [10.1, 10.5])
})

test('pasting gives a line another one\'s spacing, from its own start or the playhead', () => {
  const lines = parse(...CHORUS, 'Are the same', '[0:40.00] are the same', '[0:45.00] <0:45.00>are <0:46.00>the <0:47.00>same', 'too short', 'not those words')
  const src = lines[1]
  const at = sync.pasteTiming(lines, 2, src, 30)
  assert.deepEqual(starts(at.lines[2]), [30, 30.4, 30.9])
  assert.equal(at.lines[2].end, 31.5)
  assert.equal(at.lines[2].text, 'Are the same')
  assert.deepEqual(starts(sync.pasteTiming(lines, 3, src, 30).lines[3]), [40, 40.4, 40.9])
  assert.deepEqual(starts(sync.pasteTiming(lines, 4, src, 30).lines[4]), [45, 45.4, 45.9])
  // Other words are fine when there are as many of them.
  assert.equal(sync.pasteTiming(lines, 5, src, 30).error, 'words')
  assert.deepEqual(starts(sync.pasteTiming(lines, 6, src, 30).lines[6]), [30, 30.4, 30.9])
  assert.equal(sync.pasteTiming(lines, 2, src, null).error, 'start')
})

test('pasting skips adlibs that differ', () => {
  const lines = parse('[0:10.00] <0:10.00>I <0:10.30>know <0:10.60>(yeah)', 'I know (what the)', 'I know')
  assert.deepEqual(starts(sync.pasteTiming(lines, 1, lines[0], 20).lines[1]), [20, 20.3, null, null])
  assert.deepEqual(starts(sync.pasteTiming(lines, 2, lines[0], 20).lines[2]), [20, 20.3])
})
