// Color tags written into lyrics (src/renderer/src/lib/lyricColors.ts): `<yellow>R Kelly</yellow>` colors those
// words in every lyric view and style, and the tags never show as text.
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
const plain = x => JSON.parse(JSON.stringify(x))
const background = load('src/renderer/src/lib/lyricBackground.ts')
const colors = load('src/renderer/src/lib/lyricColors.ts')
const lyrics = load('src/renderer/src/lib/lyrics.ts', { './lyricBackground': background, './lyricColors': colors })
const timing = load('src/renderer/src/desktop/lyrics/timing.ts', { '../../lib/lyricColors': colors })
const YELLOW = colors.LYRIC_COLORS.yellow

test('tags come out of the text; names, hex, </>, and the same tag again all work', () => {
  assert.equal(colors.stripColorTags('Like <yellow>R Kelly</yellow> yeah'), 'Like R Kelly yeah')
  assert.equal(colors.stripColorTags('<yellow>R Kelly<yellow> again'), 'R Kelly again')
  assert.equal(colors.stripColorTags('<#ff4fa3>pink</> text'), 'pink text')
  // Not a color: left as lyrics.
  assert.equal(colors.stripColorTags('<intro> and <3'), '<intro> and <3')
  const r = colors.readColorTags('a <red>b c</red> d')
  assert.deepEqual(plain(colors.colorSpans(r.colors)), [{ from: 2, to: 5, color: colors.LYRIC_COLORS.red }])
})

test('an open tag stops at the end of its line', () => {
  const r = colors.readColorTags('<blue>one\ntwo')
  assert.equal(r.text, 'one\ntwo')
  assert.equal(r.colors[0], colors.LYRIC_COLORS.blue)
  assert.equal(r.colors[4], undefined)
})

test('parseLrc: line-timed lines keep colors as spans, without the tags', () => {
  const [line] = lyrics.parseLrc('[0:01.00] Like <yellow>R Kelly</yellow>, yeah')
  assert.equal(line.text, 'Like R Kelly, yeah')
  assert.deepEqual(plain(line.colors), [{ from: 5, to: 12, color: YELLOW }])
  const runs = lyrics.lyricRuns(line.text, line.colors)
  assert.deepEqual(plain(runs.map(r => [r.text, r.color ?? null])), [['Like ', null], ['R Kelly', YELLOW], [', yeah', null]])
})

test('parseLrc: word-timed lines give each word its color, word tags and color tags mixed', () => {
  const [line] = lyrics.parseLrc('[0:01.00] <0:01.00>Like <0:01.40><yellow>R <0:01.70>Kelly</yellow><0:02.10>')
  assert.equal(line.text, 'Like R Kelly')
  assert.deepEqual(plain(line.words.map(w => [w.text, w.color ?? null])), [['Like', null], ['R', YELLOW], ['Kelly', YELLOW]])
  assert.deepEqual(plain(lyrics.wordRuns(line.words).map(w => w.color ?? null)), [null, YELLOW, YELLOW])
})

test('lines without tags parse as before', () => {
  const [line] = lyrics.parseLrc('[0:01.00]   Plain   line  ')
  assert.equal(line.text, 'Plain line')
  assert.equal(line.colors, undefined)
})

test('the lyric styles get each word\'s color, spread or word-timed, and from plain lyrics', () => {
  const spread = timing.timedFromLines(lyrics.parseLrc('[0:01.00] Like <yellow>R Kelly</yellow>\n[0:05.00] Next'))
  assert.deepEqual(plain(spread.lines[0].words.map(w => w.color ?? null)), [null, YELLOW, YELLOW])
  const paced = timing.pacedFromText('Like <green>me</green>\nNext', 10)
  assert.equal(paced.lines[0].text, 'Like me')
  assert.deepEqual(plain(paced.lines[0].words.map(w => w.color ?? null)), [null, colors.LYRIC_COLORS.green])
})

test('plain lyrics lines draw in runs, ad-libs and colors together', () => {
  const runs = lyrics.plainLineRuns('Hey <red>you (you)</red>')
  assert.deepEqual(plain(runs), [
    { text: 'Hey ', adLib: false },
    { text: 'you ', adLib: false, color: colors.LYRIC_COLORS.red },
    { text: '(you)', adLib: true, color: colors.LYRIC_COLORS.red },
  ])
})
