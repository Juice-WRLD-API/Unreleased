// Colored words come from lyric notes (docs/32-lyric-annotations.md): a note stores color stretches of its own lines,
// lib/annotationAnchors.ts (noteColorSpans) puts them on the lines a view shows, and lib/lyricColors.ts (paintLine)
// colors timed lines and their words. Nothing is ever written into the lyrics text.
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
  vm.runInNewContext(compile(fs.readFileSync(file, 'utf8')), { module: mod, exports: mod.exports, require: req, TextEncoder })
  return mod.exports
}
const plain = x => JSON.parse(JSON.stringify(x))
const background = load('src/renderer/src/lib/lyricBackground.ts')
const colors = load('src/renderer/src/lib/lyricColors.ts')
const lyrics = load('src/renderer/src/lib/lyrics.ts', { './lyricBackground': background, './lyricColors': colors })
const anchors = load('src/renderer/src/lib/annotationAnchors.ts', { './lyrics': lyrics, './lyricColors': colors })
const timing = load('src/renderer/src/desktop/lyrics/timing.ts', { '../../lib/lyricColors': colors })
const nations = load('src/renderer/src/desktop/lyrics/nations.ts')
const jewels = load('src/renderer/src/desktop/lyrics/jewels.ts')
const brands = load('src/renderer/src/desktop/lyrics/brands.ts', { './jewels': jewels, './nations': nations })
const acts = load('src/renderer/src/desktop/lyrics/wordActs.ts', { '../../lib/lyricColors': colors, './brands': brands })
const fisheye = load('src/renderer/src/desktop/lyrics/wordblock.ts', {
  '../../lib/lyricColors': colors, './timing': timing, './wordActs': acts, './brands': brands, './nations': nations, './voice': load('src/renderer/src/desktop/lyrics/voice.ts'), './lists': load('src/renderer/src/desktop/lyrics/lists.ts'), './backdrops': load('src/renderer/src/desktop/lyrics/backdrops.ts'), './looks': { STANDARD_FACE: 'Georgia' }, './type': { measure: text => text.length * 20 },
})
const YELLOW = colors.LYRIC_COLORS.yellow
const RED = colors.LYRIC_COLORS.red

const note = (id, anchor, noteColors, extra = {}) => ({ id, anchor_text: anchor, anchor_index: 0, span: anchor.split('\n').length, colors: noteColors, ...extra })

test('note colors land on the line they were written on, past changed spacing', () => {
  const lines = ['Intro', '  Like   R Kelly, yeah ', 'Outro']
  const map = anchors.noteColorSpans(lines, [note(1, 'Like R Kelly, yeah', [{ line: 0, from: 5, to: 12, color: YELLOW }])])
  // "R Kelly" sits at 9..16 in the line as shown, with its doubled spaces.
  assert.deepEqual(plain([...map.entries()]), [[1, [{ from: 9, to: 16, color: YELLOW }]]])
  const runs = lyrics.lyricRuns(lines[1], map.get(1))
  assert.deepEqual(plain(runs.map(r => [r.text, r.color ?? null])), [['  Like   ', null], ['R Kelly', YELLOW], [', yeah ', null]])
})

test('a note over several lines colors each of them; detached and rejected notes color nothing', () => {
  const lines = ['One two', '', 'Three four']
  const map = anchors.noteColorSpans(lines, [
    note(1, 'One two\nThree four', [{ line: 0, from: 0, to: 3, color: RED }, { line: 1, from: 6, to: 10, color: YELLOW }]),
    note(2, 'Not in the song', [{ line: 0, from: 0, to: 3, color: RED }]),
    note(3, 'One two', [{ line: 0, from: 4, to: 7, color: RED }], { status: 'rejected' }),
  ])
  assert.deepEqual(plain([...map.entries()]), [[0, [{ from: 0, to: 3, color: RED }]], [2, [{ from: 6, to: 10, color: YELLOW }]]])
  assert.equal(anchors.noteColorSpans(lines, [note(4, 'One two', [])]), null)
})

test('where notes overlap, more upvotes win, then the newer note', () => {
  const lines = ['Like R Kelly']
  const low = note(1, 'Like R Kelly', [{ line: 0, from: 5, to: 12, color: RED }], { upvotes: 0 })
  const high = note(2, 'Like R Kelly', [{ line: 0, from: 5, to: 12, color: YELLOW }], { upvotes: 3 })
  assert.equal(anchors.noteColorSpans(lines, [high, low]).get(0)[0].color, YELLOW)
  const newer = note(3, 'Like R Kelly', [{ line: 0, from: 5, to: 12, color: RED }], { upvotes: 3 })
  assert.equal(anchors.noteColorSpans(lines, [newer, high]).get(0)[0].color, RED)
})

test('paintLine colors a word-timed line and its words, and clears colors it no longer has', () => {
  const [line] = lyrics.parseLrc('[0:01.00] <0:01.00>Like <0:01.40>R <0:01.70>Kelly<0:02.10>')
  assert.equal(line.colors, undefined)
  const painted = colors.paintLine(line, [{ from: 5, to: 12, color: YELLOW }])
  assert.deepEqual(plain(painted.words.map(w => [w.text, w.color ?? null])), [['Like', null], ['R', YELLOW], ['Kelly', YELLOW]])
  assert.deepEqual(plain(lyrics.wordRuns(painted.words).map(w => w.color ?? null)), [null, YELLOW, YELLOW])
  const cleared = colors.paintLine(painted, undefined)
  assert.equal(cleared.colors, undefined)
  assert.ok(cleared.words.every(w => w.color === undefined))
  assert.equal(colors.paintLine(line, undefined), line)
})

test('a tag-looking word in the lyrics is just lyrics now', () => {
  const [line] = lyrics.parseLrc('[0:01.00] Like <yellow>R Kelly</yellow>')
  assert.equal(line.text, 'Like <yellow>R Kelly</yellow>')
  assert.equal(line.colors, undefined)
})

test('the lyric styles get word colors from painted lines and from plain lyrics', () => {
  const lines = lyrics.parseLrc('[0:01.00] Like R Kelly\n[0:04.00] Next').map((l, i) => colors.paintLine(l, i === 0 ? [{ from: 5, to: 12, color: YELLOW }] : undefined))
  const timed = timing.timedFromLines(lines)
  assert.deepEqual(plain(timed.lines[0].words.map(w => w.color ?? null)), [null, YELLOW, YELLOW])
  const paced = timing.pacedFromText('Like R Kelly\n\nNext', 60, new Map([[0, [{ from: 5, to: 12, color: YELLOW }]]]))
  assert.deepEqual(plain(paced.lines[0].words.map(w => w.color ?? null)), [null, YELLOW, YELLOW])
  assert.equal(paced.lines.length, 2)
})

test('plain lyrics run line by line, colored by line index', () => {
  const runs = lyrics.plainLineRuns('a b\nc (d)', new Map([[1, [{ from: 0, to: 1, color: RED }]]]))
  assert.deepEqual(plain(runs.map(r => [r.text, r.color ?? null, r.adLib])), [['a b', null, false], ['\n', null, false], ['c', RED, false], [' ', null, false], ['(d)', null, true]])
  assert.deepEqual(plain(lyrics.plainLineRuns('a (b)')), plain(lyrics.splitAdLibs ? lyrics.splitAdLibs('a (b)') : lyrics.plainLineRuns('a (b)')))
})

test('colorNamedBy: a word that names a color, whatever its case and punctuation', () => {
  const { purple, red, gray, gold } = colors.LYRIC_COLORS
  assert.deepEqual(['purple', 'Purple,', '(RED)', "red's", 'grey', 'golden'].map(colors.colorNamedBy), [purple, purple, red, red, gray, gold])
  // Words that only hold a color's name, black (unseen over a dark picture) and no word at all name none.
  assert.ok(['bored', 'greenhouse', 'black', '...', '', 'constructor'].every(w => colors.colorNamedBy(w) === undefined))
})

test('Fisheye: a word that names a color is in it, unless a note colors it', () => {
  const block = Object.create(fisheye.WordBlock.prototype)
  Object.assign(block, { s: 1, face: 'Georgia', fontSize: 64 })
  const cuesOf = spans => {
    const [line] = lyrics.parseLrc('[0:01.00] Purple sky tonight')
    return plain(block.typeset(timing.timedFromLines([colors.paintLine(line, spans)])).map(c => [c.text, c.color ?? null]))
  }
  assert.deepEqual(cuesOf(undefined), [['Purple', colors.LYRIC_COLORS.purple], ['sky', null], ['tonight', null]])
  assert.deepEqual(cuesOf([{ from: 0, to: 6, color: YELLOW }]), [['Purple', YELLOW], ['sky', null], ['tonight', null]])
})
