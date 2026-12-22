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
  // Stamped over "Oh, why'd you lie?": it moves under it. Adlibs are never out of order.
  const stamped = sync.stampTarget(lines, { line: 1, word: 0 }, 10.56)
  assert.equal(sync.outOfOrder(stamped).size, 0)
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

// Lead lines that overlap: the second starts before the first's closing stamp.
const OVERLAP = [
  '[1:32.69] <1:32.69>Stars <1:35.17>witchcraft<1:35.85>',
  '[1:35.33] <1:35.33>Yeah, <1:36.24>that<1:36.66>',
  '[1:38.00] <1:38.00>Third',
].join('\n')

test('a line still sung when the next one starts is held until its own end', () => {
  const lines = lyrics.parseLrc(OVERLAP)
  const held = t => plain(lyrics.getHeldLines(lines, lyrics.getCurrentLineIndex(lines, t), t))
  assert.deepEqual(held(95), [])
  assert.equal(lyrics.getCurrentLineIndex(lines, 95.5), 1)
  assert.deepEqual(held(95.5), [0])
  assert.deepEqual(held(95.9), [])
  // The second ends before the third starts: nothing to hold.
  assert.equal(lines[1].heldUntil, undefined)
  assert.deepEqual(held(98.5), [])
})

test('words that run past the next line overlap it without a closing stamp', () => {
  // Tapped by hand: "now" starts after the next line has begun, and nothing says when it ends.
  const lrc = '[0:10.00] <0:10.00>Right <0:11.00>here <0:13.00>now\n[0:12.50] <0:12.50>Next <0:13.20>line\n[0:20.00] <0:20.00>Last'
  const lines = lyrics.parseLrc(lrc)
  const tool = sync.parseSyncedLyrics(lrc)
  const under = sync.backgroundLines(tool)
  for (const [t, held] of [[12, []], [12.6, [0]], [13.3, [0]], [13.5, []], [20.1, []]]) {
    assert.deepEqual(plain(lyrics.getHeldLines(lines, lyrics.getCurrentLineIndex(lines, t), t)), held, `players at ${t}`)
    assert.deepEqual(plain(sync.heldAt(tool, t, under, sync.lineAt(tool, t, under))), held, `sync tab at ${t}`)
  }
  // Both boxes move: line 1 goes from "here" to "now" while line 2 runs.
  assert.deepEqual([12.6, 13.3].map(t => [sync.wordAt(tool[0], t), sync.wordAt(tool[1], t)]), [[1, 0], [2, 1]])
  assert.equal(lines[0].words.at(-1).end, 13.45)
  // Starting at the same moment is no overlap.
  assert.equal(lyrics.parseLrc('[0:01.00] <0:01.00>A <0:02.00>b\n[0:02.00] <0:02.00>C')[0].heldUntil, undefined)
})

test('lines that show no overlap are never held', () => {
  const lines = lyrics.parseLrc('[0:01.00] <0:01.00>No <0:01.90>stamp\n[0:02.00] Line timed\n[0:03.00] Last')
  assert.ok(lines.every(l => l.heldUntil === undefined))
})

test('a line is held while its background line is still sung', () => {
  const lines = lyrics.parseLrc([
    '[0:01.00] <0:01.00>Lead <0:01.50>line<0:02.50>',
    '[0:02.00] <0:02.00>(still <0:02.40>here)<0:03.60>',
    '[0:03.00] <0:03.00>Next<0:04.00>',
  ].join('\n'))
  assert.equal(lines[0].heldUntil, 3.6)
  assert.deepEqual(plain(lyrics.getHeldLines(lines, 2, 3.2)), [0])
})

test('a closing stamp far past the last word is a mistake, not a held note', () => {
  // "Wait 4 Me": 25 s on one word, over the verse after it.
  const lines = lyrics.parseLrc('[2:46.26] <2:46.26>my <2:47.44>brains<3:12.05>\n[2:59.05] <2:59.05>GDK <2:59.46>it')
  assert.equal(lines[0].heldUntil, undefined)
  assert.ok(lines[0].words.at(-1).end < 170)
  // Eight seconds on "Oh-oh-oh" is real.
  assert.equal(lyrics.parseLrc('[2:28.11] <2:28.11>Oh-oh-oh<2:36.14>\n[2:34.62] <2:34.62>Oh-oh')[0].heldUntil, 156.14)
})

test('sync model: a line still sung when the next one starts stays lit beside it', () => {
  const lines = sync.parseSyncedLyrics(OVERLAP)
  const held = t => plain(sync.heldAt(lines, t, sync.backgroundLines(lines), sync.lineAt(lines, t)))
  assert.deepEqual(held(95), [])
  assert.deepEqual(held(95.5), [0])
  assert.equal(sync.wordAt(lines[0], 95.5), 1)
  assert.deepEqual(held(95.9), [])
  // The same mistake the players ignore.
  const wrong = sync.parseSyncedLyrics('[2:46.26] <2:46.26>my <2:47.44>brains<3:12.05>\n[2:59.05] <2:59.05>GDK')
  assert.deepEqual(plain(sync.heldAt(wrong, 180, sync.backgroundLines(wrong), 1)), [])
})

test('an adlib at the end of a line, timed over its words, leaves the line lit until those are sung', () => {
  // "K Like A Russian": "(Let's go)" comes in before the "left"s written ahead of it, which run past the next line.
  const lrc = '[0:04.82] <0:04.82>like, <0:06.00>left, <0:07.00>right, <0:08.00>left <0:05.20>(Let\'s <0:05.40>go)<0:05.60>\n'
    + '[0:05.54] <0:05.54>If <0:06.50>we <0:09.50>get\n[0:20.00] <0:20.00>Last'
  const tool = sync.parseSyncedLyrics(lrc)
  const lines = lyrics.parseLrc(lrc)
  const under = sync.backgroundLines(tool)
  for (const [t, held, word] of [[5.3, [], 4], [5.6, [0], 5], [6.1, [0], 1], [7.1, [0], 2], [8.1, [0], 3], [8.5, [], 3]]) {
    assert.deepEqual(plain(sync.heldAt(tool, t, under, sync.lineAt(tool, t, under))), held, `sync tab at ${t}`)
    assert.deepEqual(plain(lyrics.getHeldLines(lines, lyrics.getCurrentLineIndex(lines, t), t)), held, `players at ${t}`)
    assert.equal(sync.wordAt(tool[0], t), word, `word at ${t}`)
  }
  // The last "left" ends at its own pace, not at the adlib's earlier stamp.
  assert.deepEqual(plain(lines[0].words.map(w => w.end)), [6, 7, 8, 8.45, 5.4, 5.6])
})

test('an adlib running over the next line keeps only itself lit, not the last lyric', () => {
  for (const close of ['', '<0:21.90>']) {
    const lrc = `[0:18.45] <0:18.45>a <0:19.50>Russian <0:21.50>(Okay)${close}\n[0:20.67] <0:20.67>bitch, <0:21.66>I'm\n[0:30.00] <0:30.00>Last`
    const [line] = lyrics.parseLrc(lrc)
    assert.equal(line.lyricsUntil, 20.67)
    assert.ok(line.heldUntil > 21.8)
    const tool = sync.parseSyncedLyrics(lrc)
    const under = sync.backgroundLines(tool)
    assert.deepEqual(plain(sync.heldAt(tool, 21.7, under, 1)), [0])
    assert.equal(sync.lyricsHeldAt(tool, 0, 21.7, under), false)
    assert.equal(sync.wordAt(tool[0], 21.7, 'adlibs'), 2)
  }
  // A lyric that itself runs on stays lit, up to its closing stamp.
  const own = '[0:01.00] <0:01.00>Hold <0:01.50>(yeah) <0:02.00>on<0:04.00>\n[0:03.00] <0:03.00>Next'
  assert.equal(lyrics.parseLrc(own)[0].heldUntil, 4)
  assert.equal(lyrics.parseLrc(own)[0].lyricsUntil, undefined)
  const tool = sync.parseSyncedLyrics(own)
  assert.equal(sync.lyricsHeldAt(tool, 0, 3.5, sync.backgroundLines(tool)), true)
})

test('Fisheye: a word-timed adlib keeps its words\' times; a list of short ones comes apart', () => {
  const [line] = timing.timedFromLines(lyrics.parseLrc(
    '[0:01.00] <0:01.00>Go <0:01.50>(yeah, <0:02.00>yeah, <0:02.50>uh <0:02.70>huh, <0:03.20>yeah)<0:03.60>')).lines
  assert.deepEqual(plain(line.adlibs[0].parts.map(p => [p.text, p.start])), [['yeah,', 1.5], ['yeah,', 2], ['uh', 2.5], ['huh,', 2.7], ['yeah', 3.2]])
  assert.deepEqual(plain(timing.adlibPieces(line.adlibs[0]).map(p => [p.text, p.start, p.end])),
    [['yeah', 1.5, 2], ['yeah', 2, 2.5], ['uh huh', 2.5, 3.2], ['yeah', 3.2, 3.6]])
  // A phrase stays whole, with its words to fill in one by one.
  const [phrase] = timing.timedFromLines(lyrics.parseLrc(
    '[0:01.00] <0:01.00>Go <0:01.50>(What <0:01.80>are <0:02.10>we? <0:02.60>Please, <0:03.00>tell <0:03.30>me)<0:03.80>')).lines
  const whole = timing.adlibPieces(phrase.adlibs[0])
  assert.equal(whole.length, 1)
  assert.equal(whole[0].text, 'What are we? Please, tell me')
  assert.deepEqual(plain(whole[0].parts.map(p => p.start)), [1.5, 1.8, 2.1, 2.6, 3, 3.3])
  // Lyrics timed by the line have no word times of their own to follow.
  const [spread] = timing.timedFromLines(lyrics.parseLrc('[0:01.00] Go (yeah, yeah, yeah)\n[0:05.00] Next')).lines
  assert.equal(spread.adlibs[0].parts, undefined)
  assert.equal(timing.adlibPieces(spread.adlibs[0]).length, 1)
})
