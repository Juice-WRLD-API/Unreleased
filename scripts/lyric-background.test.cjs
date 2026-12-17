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
const colors = load('src/renderer/src/lib/lyricColors.ts')
const lyrics = load('src/renderer/src/lib/lyrics.ts', { './lyricBackground': background, './lyricColors': colors })
const sync = load('src/renderer/src/lib/syncedLyrics.ts', { './lyricBackground': background })
const timing = load('src/renderer/src/desktop/lyrics/timing.ts', { '../../lib/lyricColors': colors })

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

test('sync model: an adlib still being sung stays lit after the next line comes in', () => {
  // The adlib's words run to 10.9, past the next line's start at 10.0.
  const lines = sync.parseSyncedLyrics([
    "[0:06.88] <0:06.88>I'm <0:07.20>still <0:07.60>here<0:09.40>",
    '[0:09.00] <0:09.00>(still <0:09.80>here, <0:10.40>yeah)<0:10.90>',
    '[0:10.00] <0:10.00>Next <0:10.50>line',
  ].join('\n'))
  const under = sync.backgroundLines(lines)
  assert.deepEqual(plain([...under]), [[1, 0]])
  assert.equal(sync.lineAt(lines, 10.45, under), 2)
  assert.equal(sync.backgroundAt(lines, 10.45, under, 2), 1)
  // Both lines light a word of their own: the adlib's and the next line's.
  assert.equal(sync.wordAt(lines[1], 10.45), 2)
  assert.equal(sync.wordAt(lines[2], 10.45), 0)
  // Its closing stamp ends it.
  assert.equal(sync.backgroundAt(lines, 11.0, under, 2), -1)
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

test("bracketedWords: words inside balanced brackets, the players' rule", () => {
  assert.deepEqual(plain(background.bracketedWords(["I'm", 'still', 'here', '(yeah)'])), [false, false, false, true])
  assert.deepEqual(plain(background.bracketedWords(['(oh', 'yeah)', 'I', 'know'])), [true, true, false, false])
  assert.deepEqual(plain(background.bracketedWords(['a', '(stray', 'bracket'])), [false, false, false])
})

test('sync model: words in brackets inside a line are tapped with the adlibs', () => {
  const lines = sync.linesFromPlain(["I'm still here (yeah)", '(adlib line)', 'Next (uh) one'].join('\n'))
  assert.equal(sync.adlibCount(lines), 3)
  assert.deepEqual(plain(sync.stepTarget(lines, { line: 0, word: 2 }, 1, 'words', 'lead')), { line: 2, word: 0 })
  assert.deepEqual(plain(sync.stepTarget(lines, { line: 2, word: 0 }, 1, 'words', 'lead')), { line: 2, word: 2 })
  assert.deepEqual(plain(sync.firstTarget(lines, 'words', true, 'adlibs')), { line: 0, word: 3 })
  assert.deepEqual(plain(sync.stepTarget(lines, { line: 0, word: 3 }, 1, 'words', 'adlibs')), { line: 1, word: 0 })
  assert.deepEqual(plain(sync.stepTarget(lines, { line: 1, word: 1 }, 1, 'words', 'adlibs')), { line: 2, word: 1 })
  assert.deepEqual(plain(sync.stepTarget(lines, { line: 2, word: 1 }, -1, 'words', 'adlibs')), { line: 1, word: 1 })
  assert.deepEqual(plain(sync.syncProgress(lines, 'words', 'adlibs')), { done: 0, total: 4 })
  assert.deepEqual(plain(sync.syncProgress(lines, 'words', 'lead')), { done: 0, total: 5 })
})

test('setWordAdlib brackets one word and takes the brackets back, keeping times', () => {
  const lines = sync.parseSyncedLyrics('[0:01.00] <0:01.00>still <0:01.40>here <0:01.80>yeah<0:02.00>')
  const on = sync.setWordAdlib(lines, 0, 2, true)
  assert.equal(on[0].text, 'still here (yeah)')
  assert.deepEqual(plain(on[0].words.map(w => w.start)), [1, 1.4, 1.8])
  assert.equal(sync.setWordAdlib(on, 0, 2, true), on)
  assert.equal(sync.setWordAdlib(on, 0, 2, false)[0].text, 'still here yeah')
  // Off on any word of a run takes the run's brackets away.
  const run = sync.linesFromPlain('I know (oh yeah) (uh)')
  assert.equal(sync.setWordAdlib(run, 0, 3, false)[0].text, 'I know oh yeah (uh)')
  // Bracketing every word one by one leaves a whole adlib line.
  const all = sync.setWordAdlib(sync.linesFromPlain('yeah'), 0, 0, true)
  assert.equal(sync.isAdlibLine(all[0]), true)
  // A bracket standing on its own goes, its time to the word after it.
  const loose = sync.parseSyncedLyrics('[0:01.00] <0:01.00>go <0:01.20>( <0:01.30>yeah )<0:02.00>')
  const off = sync.setWordAdlib(loose, 0, 2, false)
  assert.deepEqual(plain(off[0].words.map(w => [w.text, w.start])), [['go', 1], ['yeah', 1.3]])
})

test('placeAdlib moves an adlib written above its lyric under it, once stamped there', () => {
  // The screenshot's case: each adlib written above the lyric it is sung over.
  const lines = sync.parseSyncedLyrics([
    '[0:01.00] <0:01.00>And <0:01.50>I<0:03.00>',
    '(I take no interest)',
    "[0:09.67] <0:09.67>Oh, <0:10.00>why'd <0:10.30>you <0:10.40>lie?<0:12.00>",
    '(Excuse my language)',
    '(Sorry)',
    '[0:13.23] <0:13.23>Realize <0:13.60>this<0:16.00>',
  ].join('\n'))
  // Stamped over "Oh, why'd you lie?": it moves under it and stops counting as out of order.
  const stamped = sync.stampTarget(lines, { line: 1, word: 0 }, 10.56)
  assert.equal(sync.outOfOrder(stamped).size, 5)
  const placed = sync.placeAdlib(stamped, 1)
  assert.deepEqual(plain(placed.lines.map(l => l.text.split(' ')[0])), ['And', 'Oh,', '(I', '(Excuse', '(Sorry)', 'Realize'])
  assert.deepEqual(plain([...sync.backgroundLines(placed.lines)]), [[2, 1]])
  assert.equal(sync.outOfOrder(placed.lines).size, 0)
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(placed.move), [0, 2, 1, 3, 4, 5])
  // Two adlibs above one lyric: the second passes over the first and lands after it.
  let two = sync.placeAdlib(sync.stampTarget(lines, { line: 3, word: 0 }, 13.5), 3).lines
  assert.deepEqual(plain(two.map(l => l.text.split(' ')[0])), ['And', '(I', 'Oh,', '(Sorry)', 'Realize', '(Excuse'])
  const sorry = sync.placeAdlib(sync.stampTarget(two, { line: 3, word: 0 }, 14.0), 3)
  assert.deepEqual(plain(sorry.lines.map(l => l.text.split(' ')[0])), ['And', '(I', 'Oh,', 'Realize', '(Excuse', '(Sorry)'])
  assert.deepEqual(plain([...sync.backgroundLines(sorry.lines)]), [[4, 3], [5, 3]])
})

test('placeAdlib leaves an adlib alone when it is not sung over the lyric below', () => {
  const lines = sync.parseSyncedLyrics([
    '[0:01.00] <0:01.00>And <0:01.50>I<0:03.00>',
    '(alone)',
    '[0:09.67] <0:09.67>Oh <0:10.00>why<0:12.00>',
  ].join('\n'))
  // Before the lyric below starts, or after it ends: stays where it is.
  for (const at of [5, 12.5]) {
    const r = sync.placeAdlib(sync.stampTarget(lines, { line: 1, word: 0 }, at), 1)
    assert.equal(r.lines[1].text, '(alone)')
    assert.equal(r.move(1), 1)
  }
  // Already sung over the line above: stays a background line there.
  const over = sync.stampTarget(lines, { line: 1, word: 0 }, 2)
  assert.equal(sync.placeAdlib(over, 1).lines, over)
  // A lyric, not an adlib: never moves.
  const lyric = sync.stampTarget(sync.parseSyncedLyrics('Words\n[0:01.00] <0:01.00>Oh <0:02.00>why<0:03.00>'), { line: 0, word: null }, 1.5)
  assert.equal(sync.placeAdlib(lyric, 0).lines, lyric)
})
