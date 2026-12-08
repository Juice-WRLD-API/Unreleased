// Background lines in word-synced lyrics (src/renderer/src/lib/lyricBackground.ts):
// a bracketed line sung over a word-timed line stays under it instead of
// taking its place, in the players, the Desktop styles and the sync tool.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const test = require('node:test')

const compile = source => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText
const load = (file, deps = {}) => {
  const mod = { exports: {} }
  const req = p => (p in deps ? deps[p] : p.startsWith('.') ? {} : require(p))
  vm.runInNewContext(compile(fs.readFileSync(file, 'utf8')), { module: mod, exports: mod.exports, require: req })
  return mod.exports
}
// Objects made inside the vm have other prototypes; compare plain copies.
const plain = x => JSON.parse(JSON.stringify(x))
const background = load('src/renderer/src/lib/lyricBackground.ts')
const lyrics = load('src/renderer/src/lib/lyrics.ts', { './lyricBackground': background })
const sync = load('src/renderer/src/lib/syncedLyrics.ts', { './lyricBackground': background })
const timing = load('src/renderer/src/desktop/lyrics/timing.ts')

const LRC = [
  '[0:06.88] <0:06.88>I\'m <0:07.20>still <0:07.60>here<0:09.40>',
  '[0:07.90] <0:07.90>(still <0:08.30>here)<0:08.90>',
  '[0:10.00] <0:10.00>Next <0:10.50>line',
].join('\n')

test('isBackgroundText: only lines wholly in brackets', () => {
  assert.equal(background.isBackgroundText('(still here)'), true)
  assert.equal(background.isBackgroundText(' (yeah) (yeah) '), true)
  assert.equal(background.isBackgroundText('I\'m still here (still here)'), false)
  assert.equal(background.isBackgroundText('(yeah) and (yeah'), false)
  assert.equal(background.isBackgroundText('yeah'), false)
})

test('parseLrc ties an overlapping bracketed line to the line it is sung over', () => {
  const lines = lyrics.parseLrc(LRC)
  assert.equal(lines.length, 3)
  assert.equal(lines[1].background, true)
  assert.deepEqual(plain([...lines[0].backing]), [1])
  assert.equal(lines[2].background, undefined)
  // The lead keeps its own end, not cut short where the adlib starts.
  assert.equal(lines[0].words.at(-1).end, 9.4)
  assert.deepEqual(plain(lines[1].words.map(w => w.text)), ['(still', 'here)'])
  // The lead stays current through the adlib.
  assert.equal(lyrics.getCurrentLineIndex(lines, 8.0), 0)
  assert.equal(lyrics.getCurrentLineIndex(lines, 9.9), 0)
  assert.equal(lyrics.getCurrentLineIndex(lines, 10.1), 2)
})

test('a line-timed bracketed line is its own line', () => {
  const lines = lyrics.parseLrc('[0:01.00] Lead line\n[0:02.00] (Bobby Made The Beat)\n[0:05.00] Next')
  assert.ok(lines.every(l => !l.background && !l.backing))
  assert.equal(lyrics.getCurrentLineIndex(lines, 2.5), 1)
})

test('a bracketed line after the word-timed line has ended is its own line', () => {
  const lines = lyrics.parseLrc('[0:01.00] <0:01.00>Short <0:01.20>one<0:01.60>\n[0:04.00] (yeah)\n[0:06.00] Next')
  assert.equal(lines[1].background, undefined)
  assert.equal(lyrics.getCurrentLineIndex(lines, 4.5), 1)
})

test('a background line with only a line time gets words of its own', () => {
  const lines = lyrics.parseLrc('[0:01.00] <0:01.00>Lead <0:01.50>line <0:02.00>here<0:04.00>\n[0:02.50] (ooh yeah)\n[0:06.00] Next')
  assert.equal(lines[1].background, true)
  assert.deepEqual(plain(lines[1].words.map(w => w.text)), ['(ooh', 'yeah)'])
  assert.equal(lines[1].words[0].start, 2.5)
})

test('timedFromLines folds a background line into its lead\'s adlibs', () => {
  const t = timing.timedFromLines(lyrics.parseLrc(LRC))
  assert.equal(t.lines.length, 2)
  assert.deepEqual(plain(t.lines[0].words.map(w => w.text)), ['I\'m', 'still', 'here'])
  assert.deepEqual(plain(t.lines[0].adlibs.map(w => w.text)), ['still here'])
  assert.equal(t.lines[1].text, 'Next line')
})

test('sync model: background lines keep their own order and push only each other', () => {
  const lines = sync.parseSyncedLyrics(LRC)
  assert.deepEqual(plain([...sync.backgroundLines(lines)]), [[1, 0]])
  assert.equal(sync.outOfOrder(lines).size, 0)
  assert.equal(sync.lineAt(lines, 8.0, sync.backgroundLines(lines)), 0)
  assert.equal(sync.backgroundAt(lines, 8.0, sync.backgroundLines(lines), 0), 1)
  // Nudging the adlib later doesn't push the lead's words, and the other way round.
  const moved = sync.nudgeTarget(lines, { line: 1, word: 0 }, 0.5).lines
  assert.deepEqual(plain(moved[0].words.map(w => w.start)), [6.88, 7.2, 7.6])
  const lead = sync.nudgeTarget(lines, { line: 0, word: 2 }, 0.5).lines
  assert.deepEqual(plain(lead[1].words.map(w => w.start)), [7.9, 8.3])
})

test('sync model: word-mode passes split the lyrics from the adlibs', () => {
  const lines = sync.linesFromPlain('One two\n(adlib here)\nThree four')
  assert.deepEqual(plain(sync.firstTarget(lines, 'words', true, 'lead')), { line: 0, word: 0 })
  assert.deepEqual(plain(sync.stepTarget(lines, { line: 0, word: 1 }, 1, 'words', 'lead')), { line: 2, word: 0 })
  assert.deepEqual(plain(sync.firstTarget(lines, 'words', true, 'adlibs')), { line: 1, word: 0 })
  assert.deepEqual(plain(sync.syncProgress(lines, 'words', 'adlibs')), { done: 0, total: 2 })
  assert.deepEqual(plain(sync.syncProgress(lines, 'words', 'lead')), { done: 0, total: 4 })
  // No pass: every line, as before.
  assert.deepEqual(plain(sync.stepTarget(lines, { line: 0, word: 1 }, 1, 'words')), { line: 1, word: 0 })
})

test('setAdlib puts a line in brackets and back, keeping word times', () => {
  const lines = sync.parseSyncedLyrics('[0:01.00] <0:01.00>still <0:01.40>here<0:02.00>')
  const on = sync.setAdlib(lines, 0, true)
  assert.equal(on[0].text, '(still here)')
  assert.deepEqual(plain(on[0].words.map(w => w.start)), [1, 1.4])
  assert.match(sync.serializeSyncedLyrics(on), /<0:01\.00>\(still <0:01\.40>here\)<0:02\.00>/)
  const off = sync.setAdlib(on, 0, false)
  assert.equal(off[0].text, 'still here')
  assert.deepEqual(plain(off[0].words.map(w => w.start)), [1, 1.4])
  assert.equal(sync.setAdlib(off, 0, false), off)
})
