// The fisheye lyric style's moves (src/renderer/src/desktop/lyrics/wordblock.ts): a slammed word lands as it's sung,
// a held note swells until it's let go, the camera moves over each block and waits with the song, and the lens kicks.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const test = require('node:test')

let calm = false, light = false
const later = []
const context = {
  TextEncoder,
  window: { matchMedia: () => ({ matches: calm }), setTimeout: fn => later.push(fn) },
  document: { documentElement: { classList: { contains: () => light } }, createElement: () => actor() },
  getComputedStyle: el => ({ transform: el.at ?? 'none', scale: 'none', opacity: '1' }),
}
const load = (file, deps = {}) => {
  const mod = { exports: {} }
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  vm.runInNewContext(code, { ...context, module: mod, exports: mod.exports, require: p => deps[p] ?? {} })
  return mod.exports
}
const plain = x => JSON.parse(JSON.stringify(x))
const L = 'src/renderer/src/desktop/lyrics/'
const colors = load('src/renderer/src/lib/lyricColors.ts')
const background = load('src/renderer/src/lib/lyricBackground.ts')
const lyrics = load('src/renderer/src/lib/lyrics.ts', { './lyricBackground': background, './lyricColors': colors })
const timing = load(`${L}timing.ts`, { '../../lib/lyricColors': colors })
const engine = load('src/renderer/src/desktop/light/engine.ts')
const { WordBlock } = load(`${L}wordblock.ts`, {
  '../light/engine': engine, '../../lib/lyricColors': colors, './timing': timing,
  './looks': { STANDARD_FACE: 'Georgia' }, './type': { measure: text => text.length * 20 },
})

/** Something that can be animated, keeping what it was told. */
const actor = (extra = {}) => ({
  style: {}, moves: [], children: [], gone: false, ...extra,
  append(...els) { this.children.push(...els) },
  appendChild(el) { this.children.push(el) },
  insertBefore(el) { this.children.push(el) },
  cloneNode: () => actor(),
  getAnimations: () => [],
  remove() { this.gone = true },
  animate(frames, options) {
    const move = { frames: plain(frames), options, playState: 'running', pause() { this.playState = 'paused' }, play() { this.playState = 'running' }, cancel() { this.playState = 'idle' } }
    this.moves.push(move)
    return move
  },
})
/** A block set with `lrc`, its clock standing at `now`. */
const blockOf = (lrc, now = 0, rate = 1) => {
  const block = Object.create(WordBlock.prototype)
  Object.assign(block, { s: 1, face: 'Georgia', fontSize: 64, page: 0, shown: -1, swells: [], pageLayers: [], past: null, loudness: null, mood: 'even', tell: null, host: actor(), camera: null, isSeen: true, clock: { running: true, rate }, blockEl: actor() })
  Object.defineProperty(block, 'now', { get: () => now })
  block.cues = block.typeset(timing.timedFromLines(lyrics.parseLrc(lrc)))
  return block
}
const strip = () => actor({ _spot: { x: 10, y: 0 }, _word: { x: 0, y: 0 }, _final: 'translate3d(0px, 0px, 0px)' })
const LRC = '[0:01.00] <0:01.00>All <0:01.20>night <0:01.60>forever<0:03.60>\n[0:04.00] <0:04.00>Next <0:04.50>phrase<0:05.00>'

test('only a word the lyrics time long is a held note', () => {
  const held = lrc => blockOf(lrc).cues.map(c => [c.text, Math.round(c.held * 100) / 100])
  assert.deepEqual(plain(held(LRC)), [['All', 0], ['night', 0], ['forever', 2], ['Next', 0], ['phrase', 0]])
  assert.ok(held('[0:01.00] Responsibility\n[0:09.00] Next').every(([, h]) => h === 0))
})

test('a slammed word lands, and jolts the frame, as it is sung', () => {
  for (const [wait, begin, duration] of [[0.25, 50, 200], [0.15, 0, 150], [0, 0, 120]]) {
    const s = strip()
    blockOf(LRC).enter(s, { size: { width: 100 } }, 'slam', 0, wait)
    const { options } = s.moves[0]
    assert.ok(Math.abs(options.delay - begin) < 0.001 && Math.abs(options.duration - duration) < 0.001, `wait ${wait}: ${JSON.stringify(options)}`)
  }
  const block = blockOf(LRC)
  block.shake(0.25)
  const { options, frames } = block.blockEl.moves[0]
  assert.equal(options.delay + frames[1].offset * options.duration, 250)
})

test('a held word swells until it is let go, then settles; at another speed, sooner', () => {
  for (const rate of [1, 2]) {
    const block = blockOf(LRC, 1.4, rate)
    const s = strip()
    block.words = new Map([[2, [s]]])
    block.arts = new Map([[2, { size: { width: 100 } }]])
    block.shown = 1
    block.reveal(2, true, 1.4)
    assert.equal(block.swells.length, 1)
    const { options, frames } = block.swells[0]
    const peak = options.delay + frames[1].offset * options.duration
    assert.ok(Math.abs(peak - 2200 / rate) < 0.01, `peak ${peak}`)
    assert.equal(frames[0].transform, s._final)
    assert.equal(frames[2].transform, s._final)
  }
})

test('the camera moves from its place in the block to the next one, and waits with the song', () => {
  const block = blockOf(LRC, 1)
  assert.deepEqual(plain(block.pageSpan(0)), { start: 1, end: 4 })
  assert.deepEqual(plain(block.pageSpan(1)), { start: 4, end: 6.6 })
  block.film(null)
  const first = block.camera
  assert.equal(first.options.duration, 3000)
  assert.notEqual(first.frames[0].transform, first.frames[1].transform)
  block.clock = { running: false }
  block.holdMoves()
  assert.equal(first.playState, 'paused')
  block.clock = { running: true }
  block.holdMoves()
  assert.equal(first.playState, 'running')
  // The next block starts from where the last one left the camera.
  block.page = 1
  block.film('matrix(1, 0, 0, 1, 0, 0)')
  assert.equal(block.camera.frames[0].transform, 'matrix(1, 0, 0, 1, 0, 0)')
  assert.ok(block.camera.frames.every((f, i, all) => !i || f.offset == null || (f.offset > 0 && f.offset < 1)))
  assert.equal(first.playState, 'idle')
})

test('the lens kicks once per kick of the music, and not for someone who asked for less motion', () => {
  const block = blockOf(LRC, 1)
  block.kick(1)
  assert.equal(block.blockEl.moves[0].frames[0].scale, '1 1 1')
  assert.equal(block.blockEl.moves[0].frames[1].scale, '1.03 1.03 1.2')
  calm = true
  try {
    const still = blockOf(LRC, 1)
    still.film(null)
    assert.equal(still.camera, null)
    still.meter = () => ({ decibels: 0, punch: 3 })
    still.ears = 0
    still.listen()
    assert.equal(still.ears, 0)
  } finally { calm = false }
})

test('how a block goes follows how loud the song is, and is the same each time', () => {
  const ways = (now, usual) => {
    const block = blockOf(LRC)
    block.loudness = now == null ? null : { now, usual }
    const seen = new Set()
    for (let i = 0; i < 300; i++) {
      block.cues[0].start = i * 1.37
      const way = block.exit()
      assert.equal(block.exit(), way)
      seen.add(way)
    }
    return [...seen].sort()
  }
  assert.deepEqual(ways(-8, -12), ['linger', 'shatter'])
  assert.deepEqual(ways(-20, -12), ['dissolve', 'fall', 'linger'])
  assert.deepEqual(ways(null), ['dissolve', 'fall', 'linger', 'shatter'])
  light = true
  try { assert.deepEqual(ways(null), ['fall', 'shatter']) } finally { light = false }
  calm = true
  try { assert.deepEqual(ways(-8, -12), ['dissolve']) } finally { calm = false }
  // The song's name always shatters.
  const title = blockOf(LRC)
  title.page = -1
  assert.equal(title.exit(), 'shatter')
})

test('the usual loudness follows slowly, and silences do not count', () => {
  const block = blockOf(LRC)
  block.gauge(-12, 0.03)
  for (let i = 0; i < 100; i++) block.gauge(-6, 0.03)
  assert.ok(block.loudness.now > -7 && block.loudness.usual < -10.5, JSON.stringify(block.loudness))
  const before = plain(block.loudness)
  block.gauge(-90, 0.3)
  assert.deepEqual(plain(block.loudness), before)
})

test('a lingering block hangs behind the next one, and goes when that one does', () => {
  const block = blockOf(LRC)
  const strips = [strip(), strip()]
  block.pageLayers = strips
  block.release('linger', 'matrix(1, 0, 0, 1, 0, 0)')
  const past = block.past
  assert.ok(past && !past.gone)
  assert.deepEqual(past.children[0].children, strips)
  assert.equal(past.children[0].moves[0].frames[0].transform, 'matrix(1, 0, 0, 1, 0, 0)')
  assert.equal(past.moves[0].frames[1].opacity, 0.2)
  later.splice(0).forEach(fn => fn())
  assert.ok(!past.gone)
  block.pageLayers = [strip()]
  block.release('shatter')
  later.splice(0).forEach(fn => fn())
  assert.ok(past.gone && block.past === null)
  // Set afresh (a seek), nothing is left behind.
  block.pageLayers = [strip()]
  block.release('linger')
  const second = block.past
  block.release(null)
  assert.ok(second.gone && block.past === null)
})

test('a falling word drops whole', () => {
  const block = blockOf(LRC)
  block.pitch = 64
  const word = [strip(), strip()].map(s => Object.assign(s, { _seed: 7 }))
  const other = Object.assign(strip(), { _seed: 8 })
  block.pageLayers = [...word, other]
  block.release('fall')
  assert.equal(word[0].style.transform, word[1].style.transform)
  assert.equal(word[0].moves[0].options.delay, word[1].moves[0].options.delay)
  assert.notEqual(word[0].style.transform, other.style.transform)
  later.length = 0
})

test('adlibs float nearer and farther than the block; ones with words to follow keep close', () => {
  const block = blockOf(LRC)
  const depths = long => Array.from({ length: 500 }, () => block.depth(long))
  const short = depths(false), long = depths(true)
  assert.ok(short.some(d => d > 0) && short.some(d => d < 0) && short.every(d => d >= -0.5 && d <= 0.28))
  assert.ok(long.every(d => d >= -0.22 && d <= 0.14))
  calm = true
  try { assert.ok(depths(false).every(d => d === 0)) } finally { calm = false }
})

test('a loud block is bigger, bulges more and slams more; a quiet one is smaller, flatter and never slams', () => {
  const block = blockOf(LRC)
  const moods = [[-8, 'loud'], [-12, 'even'], [-20, 'quiet']].map(([now, mood]) => {
    block.loudness = { now, usual: -12 }
    assert.equal(block.moodNow(), mood)
    block.mood = mood
    const size = Number(/^scale\(([\d.]+)\)/.exec(block.pose(0, 0))[1])
    let slams = 0
    for (let i = 0; i < 400; i++) {
      const cue = { text: 'tonight', start: i * 0.37, style: { entrance: 'rise' } }
      if (block.entrance(cue) === 'slam') slams++
      assert.equal(block.entrance(cue), block.entrance(cue))
    }
    const last = block.entrance({ text: 'forever', start: 1, style: { entrance: 'slam' } })
    const little = block.entrance({ text: 'the', start: 1, style: { entrance: 'rise' } })
    return { size, radius: block.radius, slams, last, little }
  })
  const [loud, even, quiet] = moods
  assert.ok(loud.size > even.size && even.size > quiet.size)
  assert.ok(loud.radius < even.radius && even.radius < quiet.radius)
  assert.ok(loud.slams > 60 && loud.slams < 180, `${loud.slams}`)
  assert.equal(even.slams + quiet.slams, 0)
  assert.deepEqual([loud.last, even.last, quiet.last], ['slam', 'slam', 'rise'])
  assert.ok(moods.every(m => m.little === 'rise'))
})

test('slams and words that name a color are told to the scene behind, unless less motion is asked for', () => {
  const tell = () => {
    const told = []
    const block = blockOf('[0:01.00] <0:01.00>Feeling <0:01.20>purple<0:01.60>', 0.9)
    block.tell = cue => told.push(cue)
    block.words = new Map([[0, [strip()]], [1, [strip()]]])
    block.arts = new Map([[0, { size: { width: 100 } }], [1, { size: { width: 100 } }]])
    block.cues[1].style.entrance = 'slam'
    later.length = 0
    block.reveal(1, true, 0.9)
    later.splice(0).forEach(fn => fn())
    // Set afresh, words are simply there: nothing to tell of.
    block.shown = -1
    block.reveal(1, false)
    later.splice(0).forEach(fn => fn())
    return plain(told)
  }
  assert.deepEqual(tell(), [{ kind: 'slam', strength: 1 }, { kind: 'color', color: colors.LYRIC_COLORS.purple }])
  calm = true
  try { assert.deepEqual(tell(), []) } finally { calm = false }
})

test('the visualizer jumps at a hit, drops one ripple for it, and melts back from a tint', () => {
  const V = 'src/renderer/src/lib/viz/'
  const palette = load(`${V}palette.ts`)
  const none = class { clear() {} reset() {} }
  const { VizCore } = load(`${V}core.ts`, {
    './audio': { AudioEngine: none }, './canvas2d': { Canvas2DRenderer: none }, './gl': { GLRenderer: none },
    './modes': load(`${V}modes.ts`), './palette': palette, './types': load(`${V}types.ts`),
  })
  const core = new VizCore({}, {}, { showEngine() {}, freshGlCanvas() {} })
  core.hit(1)
  assert.equal(core.struck, 0, 'nothing is kept while it is stopped')
  core.running = true
  core.playing = false
  core.hit(0.6)
  for (let i = 0; i < 3; i++) core.trackRipples({ beat: 0, bass: 0, energy: 0 })
  assert.equal(core.drops.length, 1)
  const own = plain(core.pal)
  core.tint(palette.shadesOf({ r: 169, g: 112, b: 255 }), 1)
  const run = seconds => { for (let t = 0; t < seconds; t += 0.02) { core.time += 0.02; core.stepPalette(0.02) } }
  run(0.9)
  assert.ok(Math.abs(core.pal[0].r - 169) < 3 && Math.abs(core.pal[0].b - 255) < 3, JSON.stringify(core.pal[0]))
  run(4)
  assert.ok(core.pal.every((c, i) => Math.abs(c.r - own[i].r) < 1 && Math.abs(c.b - own[i].b) < 1))
})

test('only a real moment reaches the visualizer WRLD shows', () => {
  const cues = load('src/renderer/src/lib/wrldCues.ts')
  const got = []
  const viz = { hit: s => got.push(['hit', s]), tint: c => got.push(['tint', c]) }
  cues.sendLyricCue({ kind: 'slam', strength: 1 })
  const stop = cues.setCueTarget(viz)
  for (const cue of [null, 'slam', {}, { kind: 'slam', strength: '1' }, { kind: 'color', color: 'red' }]) cues.sendLyricCue(cue)
  assert.equal(got.length, 0)
  cues.sendLyricCue({ kind: 'slam', strength: 5 })
  cues.sendLyricCue({ kind: 'color', color: '#a970ff' })
  assert.deepEqual(got, [['hit', 1], ['tint', '#a970ff']])
  stop()
  cues.sendLyricCue({ kind: 'slam', strength: 1 })
  assert.equal(got.length, 2)
})
