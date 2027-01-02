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
  TextEncoder, performance, requestAnimationFrame: () => 0,
  // The big pictures are left unpainted: each waits for a turn of its own (noise.ts).
  setTimeout: () => 0,
  window: { matchMedia: () => ({ matches: calm }), setTimeout: fn => later.push(fn) },
  document: { documentElement: { classList: { contains: () => light } }, createElement: tag => (tag === 'canvas' ? canvas() : actor()) },
  clearTimeout() {},
  getComputedStyle: el => ({ transform: el.at ?? 'none', scale: 'none', opacity: '1', translate: el.hung ?? 'none', filter: el.filter ?? 'none' }),
}
/** A canvas that takes whatever is drawn on it. */
const canvas = () => {
  const el = actor({ toDataURL: () => 'drawn', toBlob() {} })
  el.getContext = () => new Proxy({ canvas: el, getImageData: () => ({ data: [] }) }, { get: (g, name) => (name in g ? g[name] : () => ({ addColorStop() {} })) })
  el.cloneNode = canvas
  return el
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
const nations = load(`${L}nations.ts`)
const jewels = load(`${L}jewels.ts`)
const brands = load(`${L}brands.ts`, { './jewels': jewels, './nations': nations })
const acts = load(`${L}wordActs.ts`, { '../../lib/lyricColors': colors, './brands': brands })
const voice = load(`${L}voice.ts`)
const lists = load(`${L}lists.ts`)
const noise = load(`${L}noise.ts`)
const globe = load(`${L}globe.ts`, { './noise': noise })
const night = load(`${L}nightSky.ts`, { './noise': noise })
const scene = load(`${L}scene.ts`)
const backdrops = load(`${L}backdrops.ts`, { './nightSky': night, './noise': noise })
const type = {
  measure: text => text.length * 20,
  metricsOf: () => ({ ascent: 30, descent: 10, cap: 20 }),
  rgbOf: hex => [0, 2, 4].map(i => parseInt(hex.slice(1 + i, 3 + i), 16) / 255),
  cssColor: (rgb, a = 1) => `rgba(${rgb.map(v => Math.round(v * 255)).join(', ')}, ${a})`,
}
const compose = load(`${L}compose.ts`)
const wordblock = load(`${L}wordblock.ts`, {
  '../light/engine': engine, '../../lib/lyricColors': colors, './timing': timing, './wordActs': acts, './brands': brands, './jewels': jewels, './voice': voice, './lists': lists, './compose': compose, './backdrops': backdrops, './noise': noise, './globe': globe, './nations': nations,
  './looks': { STANDARD_FACE: 'Georgia', faceCSS: () => 'Georgia' }, './type': type,
})
const { WordBlock } = wordblock

/** Something that can be animated, keeping what it was told. */
const actor = (extra = {}) => ({
  style: Object.create({ setProperty(name, value) { this[name] = value }, removeProperty(name) { delete this[name] } }), moves: [], children: [], gone: false, ...extra,
  append(...els) { this.children.push(...els) },
  appendChild(el) { this.children.push(el) },
  insertBefore(el) { this.children.push(el) },
  cloneNode: () => actor(),
  getAnimations: () => [],
  remove() { this.gone = true },
  animate(frames, options) {
    const move = { frames: plain(frames), options, playState: 'running', pause() { this.playState = 'paused' }, play() { this.playState = 'running' }, cancel() { this.playState = 'idle' }, persist() { this.kept = true } }
    this.moves.push(move)
    return move
  },
})
/** A block set with `lrc`, its clock standing at `now`. */
const blockOf = (lrc, now = 0, rate = 1) => {
  const block = Object.create(WordBlock.prototype)
  Object.assign(block, { roundness: 'full', effects: 'all', s: 1, room: null, spare: { x: 0, y: 0 }, face: 'Georgia', fontSize: 64, page: 0, shown: -1, swells: [], pageLayers: [], past: null, trail: [], night: null, dimming: null, sung: null, voice: new voice.VoiceFollower(), loudness: null, mood: 'even', tell: null, blockHeight: 256, pitch: 64, cap: 40, palette: { main: [1, 1, 1], second: [1, 0.8, 0.4] }, host: actor(), camera: null, isSeen: true, clock: { running: true, rate }, blockEl: actor() })
  Object.defineProperty(block, 'now', { get: () => now, configurable: true })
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
    block.arts = new Map([[0, { size: { width: 100, height: 60 }, baseline: { x: 10, y: 20 } }], [1, { size: { width: 100, height: 60 }, baseline: { x: 10, y: 20 } }]])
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
  const run = seconds => { for (let t = 0; t < seconds; t += 0.02) { core.clock += 0.02; core.stepPalette(0.02) } }
  run(0.9)
  assert.ok(Math.abs(core.pal[0].r - 169) < 3 && Math.abs(core.pal[0].b - 255) < 3, JSON.stringify(core.pal[0]))
  run(4)
  assert.ok(core.pal.every((c, i) => Math.abs(c.r - own[i].r) < 1 && Math.abs(c.b - own[i].b) < 1))
  // The song dropping: a flash and three ripples, nothing while it's stopped.
  const drops = core.drops.length
  core.surge()
  assert.equal(core.flash, 1)
  assert.equal(core.drops.length, drops + 3)
  core.running = false
  core.flash = 0
  core.surge()
  assert.equal(core.flash, 0)
  // The colors words glow in are bright enough to, whatever the cover's.
  const glows = palette.glowColors([{ r: 20, g: 4, b: 30 }, { r: 200, g: 40, b: 40 }, { r: 250, g: 250, b: 250 }, { r: 1, g: 1, b: 1 }])
  assert.equal(glows.length, 3)
  assert.ok(glows.every(c => /^#[0-9a-f]{6}$/.test(c) && Math.max(...type.rgbOf(c)) > 0.55), glows.join())
})

test('only a real moment reaches the visualizer WRLD shows', () => {
  const cues = load('src/renderer/src/lib/wrldCues.ts', { '../desktop/lyrics/scene': scene })
  const got = []
  let paint
  const viz = { hit: s => got.push(['hit', s]), tint: c => got.push(['tint', c]), surge: () => got.push(['surge']), dim: s => got.push(['dim', s]), pace: (...told) => got.push(['pace', ...told]), onGlow: fn => { fn(['#111111']); paint = fn; return () => { paint = null } } }
  const behind = []
  cues.onLyricBackdrop((...told) => behind.push(told))
  let changes = 0
  cues.onSceneGlow(() => changes++)
  assert.equal(cues.sceneGlow(), null)
  cues.sendLyricCue({ kind: 'slam', strength: 1 })
  // The background changes with the visualizer off too.
  cues.sendLyricCue({ kind: 'backdrop', backdrop: 'night', seconds: 2 })
  assert.deepEqual(behind, [['night', 2, undefined]])
  const stop = cues.setCueTarget(viz)
  for (const cue of [null, 'slam', {}, { kind: 'slam', strength: '1' }, { kind: 'color', color: 'red' }, { kind: 'backdrop', backdrop: 'rain' }, { kind: 'backdrop', backdrop: 'rain', seconds: -1 }, { kind: 'backdrop', backdrop: 'snow', seconds: 2 }, { kind: 'backdrop', seconds: 2 }, { kind: 'pace', rate: -1, seconds: 1 }, { kind: 'pace', rate: 2 }]) cues.sendLyricCue(cue)
  assert.equal(got.length + behind.length, 1)
  cues.sendLyricCue({ kind: 'slam', strength: 5 })
  cues.sendLyricCue({ kind: 'color', color: '#a970ff' })
  cues.sendLyricCue({ kind: 'drop' })
  cues.sendLyricCue({ kind: 'backdrop', backdrop: 'rain', seconds: 99, color: '#a970ff' })
  cues.sendLyricCue({ kind: 'backdrop', backdrop: 'fire', seconds: 0, color: 'url(x)' })
  assert.deepEqual(got, [['hit', 1], ['tint', '#a970ff'], ['surge'], ['dim', 6], ['dim', 0]])
  assert.deepEqual(behind.slice(1), [['rain', 6, '#a970ff'], ['fire', 0, undefined]])
  // A dream goes on for longer, and the scene shows through it; how fast it all goes is told both, within reason.
  const heard = got.length, paces = []
  cues.onLyricPace((...told) => paces.push(told))
  cues.sendLyricCue({ kind: 'backdrop', backdrop: 'dream', seconds: 25 })
  cues.sendLyricCue({ kind: 'pace', rate: 0.01, seconds: 2 })
  assert.deepEqual(behind.at(-1), ['dream', 25, undefined])
  assert.deepEqual([got.splice(heard), paces], [[['pace', 0.1, 2]], [[0.1, 2]]])
  // Stopped dead, it's only for a beat.
  cues.sendLyricCue({ kind: 'pace', rate: 0, seconds: 9 })
  assert.deepEqual([got.splice(heard), paces.at(-1)], [[['pace', 0, 1.5]], [0, 1.5]])
  // Its colors come back the other way, told only as they change, and go with it.
  const first = cues.sceneGlow()
  assert.deepEqual(first, ['#111111'])
  paint(['#111111'])
  assert.equal(cues.sceneGlow(), first)
  assert.equal(changes, 1)
  paint(['#222222'])
  assert.deepEqual([cues.sceneGlow(), changes], [['#222222'], 2])
  stop()
  assert.deepEqual([cues.sceneGlow(), changes, paint], [null, 3, null])
  cues.sendLyricCue({ kind: 'slam', strength: 1 })
  assert.equal(got.length, 5)
})

test('purple, lean and drinks are liquid; other colors are only written in theirs; others act out what they say', () => {
  const said = ['Purple,', 'lean', 'GOLD', "Rollin'", 'fire!', "heart's", 'high', 'rain', 'the', 'page']
  assert.deepEqual(said.map(w => acts.actOf(w) ?? null), ['liquid', 'liquid', null, 'spin', 'flame', 'pulse', 'float', 'drip', null, null])
  assert.equal(acts.liquidColorOf('lean'), colors.LYRIC_COLORS.purple)
  assert.equal(acts.liquidColorOf('Potion,'), colors.LYRIC_COLORS.purple)
  assert.equal(acts.liquidColorOf('Red'), undefined)
  const pages = blockOf('[0:01.00] <0:01.00>Yellow <0:01.20>purple <0:01.60>pages<0:02.00>').cues
  assert.deepEqual(plain(pages.map(c => [c.look, c.color ?? null])), [['plain', colors.LYRIC_COLORS.yellow], ['liquid', colors.LYRIC_COLORS.purple], ['plain', null]])
  assert.equal(acts.liquidColorOf('fire'), undefined)
  assert.deepEqual(['smoker', 'Blunt,', 'weed', 'vape', 'puff', 'diamonds', 'blood', 'stars', "slippin'", 'swerve', 'afraid', 'demons', 'heartbroken', 'heat', 'mud'].map(w => acts.actOf(w)),
    ['smoke', 'smoke', 'smoke', 'smoke', 'smoke', 'jewel', 'liquid', 'float', 'fall', 'spin', 'shiver', 'flame', 'crack', 'flame', 'liquid'])
  // Water is poured blue, drugs are capsules by color, and being hooked on them, or dying of them, is nothing to play with.
  assert.deepEqual(['wet', "Soakin'", 'soaking', 'ocean', 'Sweat'].map(w => acts.liquidColorOf(w)), Array(5).fill('#4fc3f7'))
  assert.deepEqual(['Drugs,', 'perc', 'Percocet', 'dope', 'xanax', 'Molly', 'devil', 'Satan'].map(w => acts.actOf(w)), ['pill', 'pill', 'pill', 'pill', 'pill', 'pill', 'flame', 'flame'])
  assert.deepEqual(['crystals', 'diamond', 'Diamonds', 'jewelry', 'VVS', 'Rollie'].map(w => acts.actOf(w)), ['frost', ...Array(5).fill('jewel')])
  assert.notEqual(acts.pillColorOf('perc'), acts.pillColorOf('molly'))
  assert.deepEqual(plain(['overdose', 'addict', 'addiction', 'numbing'].map(w => acts.actOf(w) ?? null)), [null, null, null, null])
  assert.deepEqual(['hell', 'gone', 'Goodbye,', 'alone', 'lonely', 'broken', 'chains', 'numb'].map(w => acts.actOf(w)), ['flame', 'dust', 'dust', 'alone', 'alone', 'crack', 'chain', 'frost'])
  assert.deepEqual(["Gucci's", 'Louis', 'vitton', 'Off-White', 'Rollie,', '(AP'].map(w => acts.brandOf(w)), ['gucci', 'louis', 'louis', 'offwhite', 'watch', 'watch'])
  assert.equal(acts.brandOf('A$AP'), undefined)
  assert.equal(acts.actOf('Versace'), 'brand')
  assert.deepEqual(plain([...acts.actsTogether(['Louis', 'V', 'and', 'v'])]), [[0, 'brand'], [1, 'brand']])
  assert.deepEqual(plain([...acts.actsTogether(['Double', 'V,', 'yeah'])]), [[0, 'jewel'], [1, 'jewel']])
  assert.deepEqual(['cake', 'Cookies', 'Bentley', "'Rari", 'coupe'].map(w => acts.actOf(w)), ['treat', 'treat', 'car', 'car', 'car'])
  assert.deepEqual(plain([...acts.brandsIn(['Rolls', 'Royce,', 'Range', 'Rover', 'Aston', "Martin's", 'rolls', 'range'])]), [[0, 'royce'], [1, 'royce'], [2, 'rover'], [3, 'rover'], [4, 'aston'], [5, 'aston']])
  assert.ok(['cola', 'Fanta', 'sprite', 'soda'].every(w => acts.actOf(w) === 'liquid' && acts.isFizzy(w)) && !acts.isFizzy('henny'))
  assert.equal(new Set(['cola', 'fanta', 'sprite', 'henny', 'wine', 'lean'].map(w => acts.liquidColorOf(w))).size, 6)
  // He sings of the other kind.
  assert.equal(acts.actOf('coke'), undefined)
  assert.deepEqual(['money', 'Cash,', 'racks', 'Millions', 'sub-zero'].map(w => acts.actOf(w)), ['cash', 'cash', 'cash', 'cash', 'frost'])
  for (const line of ['Million-dollar', 'million dollar', 'million dollars,', 'multi-million-dollar', 'hundred-thousand-dollar']) assert.ok(line.split(' ').every(w => acts.actOf(w) === 'cash'), line)
  assert.deepEqual(plain(['band', 'check', 'paper', 'zero'].map(w => acts.actOf(w) ?? null)), [null, null, null, null])
  assert.deepEqual(plain([...acts.actsTogether(['Sub', 'zero,', 'zero', 'sub'])]), [[0, 'frost'], [1, 'frost']])
  assert.equal(acts.liquidColorOf('Bleed'), acts.liquidColorOf('blood'))
  assert.ok(acts.liquidColorOf('blood') !== acts.liquidColorOf('red') && acts.isRunny('blood') && !acts.isRunny('purple'))
  // As often a side, or out of money, as what they'd act out.
  assert.deepEqual(plain(['left', 'broke'].map(w => acts.actOf(w) ?? null)), [null, null])
})

test('999 is known however it is spelled, and a nine on its own is not', () => {
  const said = line => [...acts.actsTogether(line.split(' '))]
  assert.deepEqual(plain(said('(999, 9-9-9 triple-9, 999s')), [[0, 'nines'], [1, 'nines'], [2, 'nines'], [3, 'nines']])
  assert.deepEqual(plain(said('Triple 9 or triple nine,')), [[1, 'nines'], [4, 'spin']])
  assert.deepEqual(plain(said('nine, nine, nine')), [[0, 'spin'], [1, 'spin'], [2, 'spin']])
  assert.deepEqual(plain(said('nine-nine-nine triple-nine')), [[0, 'spin'], [1, 'spin']])
  assert.deepEqual(plain(said('9 times, nine lives, $999 triple six 99 1999 9 9')), [])
})

test('999 comes in as 666 and each digit turns over; set afresh, or for less motion, it is 999 already', () => {
  const lrc = '[0:01.00] <0:01.00>Yeah <0:01.20>999? <0:01.80>forever<0:02.40>'
  const art = { picture: 'p', size: { width: 120, height: 90 }, baseline: { x: 20, y: 30 }, top: 20, foot: 60 }
  const built = animated => {
    const block = blockOf(lrc, 0.9)
    block.arts = new Map(block.cues.map((_, i) => [i, art]))
    block.words = new Map()
    block.film = () => {}
    block.release = () => {}
    block.interlude = { hide() {} }
    block.cut(0, false)
    block.reveal(1, animated, animated ? 0.9 : null)
    return block.words.get(1)
  }
  const strips = built(true)
  // Four characters, a strip each, side by side across the whole picture; only the 9s turn.
  assert.deepEqual(plain(strips.map(s => s.style.backgroundPosition)), ['0px 0px', '-40px 0px', '-60px 0px', '-80px 0px'])
  assert.deepEqual(plain(strips.map(s => Boolean(s._nine))), [true, true, true, false])
  assert.equal(strips[0]._nine.style.transformOrigin, '30px 40px')
  assert.equal(strips[1]._nine.style.transformOrigin, '10px 40px')
  const turns = strips.slice(0, 3).map(s => s._nine.moves[0])
  assert.ok(turns.every(m => m.frames[0].rotate === '180deg' && m.frames[1].rotate === '360deg' && m.options.fill === 'backwards'))
  assert.ok(turns[0].options.delay < turns[1].options.delay && turns[1].options.delay < turns[2].options.delay)
  // Their shadow stays put, and comes in once the last one stands.
  const shades = strips.slice(0, 3).map(s => s._shade.moves[0])
  const last = turns[2].options.delay + turns[2].options.duration
  assert.ok(shades.every(m => m.frames[0].opacity === 0 && Math.abs(m.options.delay - last) < 0.01), JSON.stringify(shades.map(m => m.options)))
  assert.ok(built(false).slice(0, 3).every(s => s._nine.moves.length === 0 && s._shade.moves.length === 0))
  calm = true
  try { assert.ok(built(true).every(s => !s._nine)) } finally { calm = false }
})

test('each word is set with its act and its look, and a note color comes first', () => {
  const words = [['Sippin', 1], ['lean', 1.5], ['fire', 2], ['in', 2.3], ['the', 2.5], ['rain', 2.7], ['purple', 3], ['tonight', 3.4]]
    .map(([text, start]) => ({ text, start, end: start + 0.3 }))
  words[6].color = '#123456'
  const block = blockOf(LRC)
  const cues = block.typeset({ isSynced: true, lines: [{ time: 1, text: '', words, adlibs: [], wordTimed: true }] })
  const seen = Object.fromEntries(cues.map(c => [c.text, [c.act ?? null, c.look, c.color ?? null]]))
  assert.deepEqual(plain(seen.lean), ['liquid', 'liquid', colors.LYRIC_COLORS.purple])
  assert.deepEqual(plain(seen.Sippin), ['liquid', 'liquid', colors.LYRIC_COLORS.purple])
  assert.deepEqual(plain(seen.fire), ['flame', 'flame', null])
  assert.deepEqual(plain(seen.rain), ['drip', 'plain', null])
  // A note colored this one: it keeps the note's color and is drawn plainly.
  assert.deepEqual(plain(seen.purple), [null, 'plain', '#123456'])
  assert.deepEqual(plain(seen.tonight), [null, 'plain', null])
  assert.ok(cues.filter(c => c.look === 'liquid').every(c => c.style.entrance === 'pour' || c.style.entrance === 'slam'))
})

/** A block whose only line is `lrc`, with the word at `index` laid out in two strips of a drawn word. */
const actorBlock = (lrc, index, art, now = 0.9) => {
  const block = blockOf(lrc, now)
  const strips = [strip(), strip()]
  strips.forEach(s => { s._flow = actor() })
  block.words = new Map([[index, strips]])
  block.arts = new Map([[index, { size: { width: 120, height: 90 }, baseline: { x: 20, y: 30 }, top: 25, ...art }]])
  return { block, strips }
}
/** A block saying `word`, with nothing drawn yet. */
const blockWith = word => Object.assign(blockOf(`[0:01.00] <0:01.00>${word} <0:01.50>me<0:02.00>`), { arts: new Map() })
const forever = moves => moves.filter(m => m.options.iterations === Infinity)

test('a liquid word fills up as it lands, sloshes for as long as it is up, and drips', () => {
  const lrc = '[0:01.00] <0:01.00>Feeling <0:01.20>purple<0:01.60>'
  const { block, strips } = actorBlock(lrc, 1, { feet: [30, 60, 90], flow: { kind: 'wave', period: 80, tile: 'liquid' } })
  block.reveal(1, true, 0.9)
  // The last word slams, so it lands as it's sung: 0.3 s from now.
  for (const s of strips) {
    assert.equal(forever(s._flow.moves).length, 2)
    const fill = s._flow.moves.find(m => m.options.iterations !== Infinity)
    assert.ok(Math.abs(fill.options.delay - 300) < 0.001, `${fill.options.delay}`)
    assert.equal(fill.frames[1].translate, '0px 0px')
  }
  const drops = block.pageLayers.filter(l => l.className === 'wb-drop')
  assert.equal(drops.length, 2)
  assert.ok(drops.every(d => d.style.backgroundColor === 'rgba(169, 112, 255, 1)' && forever(d.moves).length === 1 && d.moves[0].options.delay >= 299.99))
  // Set afresh, it is already full and still sloshing.
  const again = actorBlock(lrc, 1, { feet: [30], flow: { kind: 'wave', period: 80, tile: 'liquid' } })
  again.block.reveal(1, false)
  assert.ok(again.strips.every(s => s._flow.moves.length === 2 && forever(s._flow.moves).length === 2))
})

test('a word that floats rises and bobs, one that falls is left lower, and set afresh each is already there', () => {
  const lrc = '[0:01.00] <0:01.00>So <0:01.20>high <0:01.50>we <0:01.70>fall<0:02.20>'
  const { block, strips } = actorBlock(lrc, 1, {})
  block.reveal(1, true, 0.9)
  for (const s of strips) {
    const rise = s.moves.find(m => m.frames[1]?.translate === '0px -10.24px')
    assert.ok(rise && rise.options.fill === 'forwards', JSON.stringify(s.moves.map(m => m.frames)))
    assert.equal(forever(s.moves)[0].options.composite, 'add')
  }
  const fresh = actorBlock(lrc, 3, {})
  fresh.block.reveal(3, false)
  assert.ok(fresh.strips.every(s => s.style.translate === '0px 15.36px' && s.moves.length === 0))
})

test('no word acts anything out for someone who asked for less motion or lighter effects', () => {
  for (const flag of ['calm', 'light']) {
    if (flag === 'calm') calm = true; else light = true
    try {
      const { block, strips } = actorBlock('[0:01.00] <0:01.00>Feeling <0:01.20>purple<0:01.60>', 1, { feet: [30], flow: { kind: 'wave', period: 80, tile: 'liquid' } })
      block.reveal(1, true, 0.9)
      assert.ok(strips.every(s => s._flow.moves.length === 0 && forever(s.moves).length === 0))
      assert.equal(block.pageLayers.filter(l => l.className === 'wb-drop').length, 0)
    } finally { calm = false; light = false }
  }
})

/** Where a CSS transform (the functions `bulge` uses) puts the point (x, y) of a strip. */
const placed = (css, x, y) => {
  let p = [x, y, 0, 1]
  for (const [, fn, list] of [...css.matchAll(/(\w+)\(([^)]*)\)/g)].reverse()) {
    const [a, b, c] = list.split(',').map(parseFloat), n = list.split(',').map(parseFloat)
    const [px, py, pz, pw] = p
    if (fn === 'translate3d') p = [px + a * pw, py + b * pw, pz + c * pw, pw]
    else if (fn === 'rotateY') p = [px * Math.cos(a) + pz * Math.sin(a), py, pz * Math.cos(a) - px * Math.sin(a), pw]
    else if (fn === 'rotateX') p = [px, py * Math.cos(a) - pz * Math.sin(a), py * Math.sin(a) + pz * Math.cos(a), pw]
    else if (fn === 'scale') p = [px * a, py * a, pz, pw]
    else if (fn === 'matrix3d') p = [0, 1, 2, 3].map(r => n[r] * px + n[4 + r] * py + n[8 + r] * pz + n[12 + r] * pw)
    else assert.fail(fn)
  }
  return p.slice(0, 3).map(v => v / p[3])
}

test('the strips of a word meet along their whole edge, so no letter is cut in a straight line', () => {
  const block = blockOf(LRC)
  const wide = 0.45 * 64
  for (const y of [-100, -40, 0, 60, 100]) {
    for (const x of [-120, 0, 90]) {
      for (const tall of [-35, 0, 35]) {
        const left = placed(block.bulge({ x, y }), wide / 2, tall), right = placed(block.bulge({ x: x + wide, y }), -wide / 2, tall)
        const gap = Math.hypot(...left.map((v, i) => v - right[i]))
        assert.ok(gap < 1.5, `at ${x}, ${y}, ${tall}: ${gap}`)
      }
    }
  }
})

test('the song drops where it is all at once louder than it has been, and not on a steady beat', () => {
  const heard = parts => {
    const block = blockOf(LRC)
    let time = 0
    const drops = []
    for (const [seconds, level] of parts) {
      for (let i = 0; i < seconds * 60; i++) {
        time += 1 / 60
        // A beat: twice a second, falling 6 dB before the next.
        const decibels = level - 6 * ((time * 2) % 1)
        if (block.hearsDrop(decibels, 1 / 60)) drops.push(Math.round(time * 10) / 10)
        block.gauge(decibels, 1 / 60)
      }
    }
    return drops
  }
  assert.deepEqual(heard([[20, -8]]), [])
  assert.deepEqual(heard([[10, -14], [10, -12]]), [])
  assert.deepEqual(heard([[1, -20], [4, -6]]), [], 'too soon to say')
  const [first, ...rest] = heard([[10, -14], [10, -5]])
  assert.ok(first >= 10 && first < 10.4 && !rest.length, `${first} ${rest}`)
  assert.equal(heard([[10, -14], [2, -5], [3, -14], [5, -5]]).length, 1, 'not twice in a few seconds')
  assert.equal(heard([[10, -14], [8, -5], [5, -14], [5, -5]]).length, 2)
})

test('a drop lunges the lens and tells the scene; between phrases only the scene is told', () => {
  const run = (over = {}) => {
    const block = Object.assign(blockOf(LRC), { lens: actor(), hearing: { level: -5 }, loudness: { now: -14, usual: -12 }, ...over })
    const told = []
    block.tell = cue => told.push(cue)
    later.length = 0
    block.drop()
    later.splice(0).forEach(fn => fn())
    return { block, told: plain(told) }
  }
  const { block, told } = run()
  assert.deepEqual(told, [{ kind: 'drop' }])
  assert.ok(block.lens.moves[0].frames.some(f => Number(f.scale) > 1.1))
  assert.equal(block.loudness.now, -5)
  const between = run({ resting: true })
  assert.deepEqual([between.told.length, between.block.lens.moves.length], [1, 0])
  calm = true
  try { const still = run(); assert.deepEqual([still.told.length, still.block.lens.moves.length], [0, 0]) } finally { calm = false }
})

test('a phrase done with goes on a beat, if one comes just before the next', () => {
  const turned = now => {
    const block = blockOf(LRC, now)
    block.shown = 2
    let cut = null
    block.cut = page => { cut = page }
    block.schedule = () => {}
    return [block.turn(), cut]
  }
  assert.deepEqual(turned(3.7), [true, 1])
  assert.deepEqual(turned(3.4), [false, null], 'still being sung')
  const far = blockOf('[0:01.00] <0:01.00>All <0:01.20>night<0:01.60>\n[0:04.00] <0:04.00>Next <0:04.50>phrase<0:05.00>', 2)
  far.shown = 1
  far.cut = () => assert.fail('too early')
  assert.equal(far.turn(), false)
  const last = blockOf(LRC, 5.2)
  last.shown = 4
  assert.equal(last.turn(), false)
})

test('a hook comes in the same way each time, and is otherwise like any other line', () => {
  const line = (at, text) => `[0:${String(at).padStart(2, '0')}.00] ` + text.split(' ').map((w, i) => `<0:${String(at).padStart(2, '0')}.${i * 2}0>${w} `).join('') + `<0:${String(at + 1).padStart(2, '0')}.50>`
  const block = blockOf([line(1, 'All my nights are dark'), line(5, 'Something else is sung'), line(9, 'all my nights are DARK!'), line(13, 'All my nights are dark'), line(17, 'oh no'), line(21, 'oh no')].join('\n'))
  const pages = {}
  for (const cue of block.cues) (pages[cue.page] ??= []).push(cue)
  const starting = at => Object.values(pages).find(cues => cues[0].start === at)
  const [one, two, three] = [1, 9, 13].map(starting)
  assert.ok(one && two && three && one.every(c => c.hook))
  assert.deepEqual(plain(two.map(c => [c.style, c.hook.seed])), plain(one.map(c => [c.style, c.hook.seed])))
  assert.deepEqual(plain(three.map(c => c.style)), plain(one.map(c => c.style)))
  assert.ok(two.every(c => !c.knocks && !c.over), 'back later is not said again at once')
  assert.ok(three.every(c => c.knocks), 'right after itself it is')
  assert.ok([5, 17, 21].every(at => starting(at).every(c => !c.hook)), 'sung once, or too short')
  const side = cues => { block.page = cues[0].page; return block.side }
  assert.equal(side(one), side(two))
  const size = cues => { side(cues); return block.pose(0, 0) }
  assert.equal(size(one), size(three))
})

test("through a break the last phrase hangs and floats; the song's last words rise away one by one", () => {
  const LONG = '[0:01.00] <0:01.00>All <0:01.20>night<0:01.60>\n[0:14.00] <0:14.00>Next <0:14.50>phrase<0:15.00>'
  const rested = (shown, now) => {
    const block = blockOf(LONG, now)
    let note = null
    Object.assign(block, { lens: actor(), shown, interlude: { show: o => { note = o }, at() {} } })
    const words = [strip(), strip()].map((s, i) => Object.assign(s, { _seed: i }))
    block.pageLayers = words
    block.words = new Map(words.map((w, i) => [i, [w]]))
    block.rest(true)
    later.length = 0
    return { block, words, note }
  }
  const mid = rested(1, 3.2)
  assert.ok(mid.block.past)
  const float = mid.block.swells[0]
  assert.ok(Math.abs(float.options.duration - 10800) < 1 && float.frames[1].translate === '0px -70px')
  assert.deepEqual([mid.note.count, mid.note.next, mid.note.after], [true, 14, 0])
  const end = rested(3, 16.7)
  assert.equal(end.block.past, null)
  const delays = end.words.map(w => w.moves[0].options.delay)
  assert.ok(delays[1] > delays[0] && end.words.every(w => w.style.opacity === '0'))
  assert.ok(end.note.next === null && end.note.after > 0)
  calm = true
  try { const still = rested(1, 3.2); assert.ok(!still.block.past && still.block.swells.length === 0) } finally { calm = false }
})

test('the dots count the singing back in, a second apart; in a short break they are spread over it', () => {
  const { InterludeMark } = load(`${L}interlude.ts`)
  const lit = (next, count) => {
    const mark = new InterludeMark(actor())
    mark.draw = () => {}
    mark.cancel = () => {}
    mark.show({ now: 10, next, size: 40, color: '', glow: '', animated: true, began: 10, count })
    return mark.dots.map(d => 10 + d.moves[0].options.delay / 1000)
  }
  assert.deepEqual(plain(lit(22, true)), [19, 20, 21])
  assert.ok(lit(22, false)[0] < 14 && lit(13, true)[0] < 11)
})

test("Juice's own name always slams, even where it's quiet", () => {
  const block = blockOf('[0:01.00] <0:01.00>Juice <0:01.20>WRLD <0:01.60>forever<0:02.40>')
  block.mood = 'quiet'
  assert.deepEqual(plain(block.cues.map(c => block.entrance(c))).slice(0, 2), ['slam', 'slam'])
  assert.ok(block.cues.slice(0, 2).every(c => c.style.accent && !c.style.outline))
  assert.equal(block.entrance(block.cues[2]), 'rise')
})

test('words glow in the colors of the scene behind; the ones up keep theirs', () => {
  const song = { id: 'x', lyrics: {} }, colors = {}
  const block = Object.assign(blockOf(LRC), { glow: null, song, colors, ears: 0, interlude: { hold() {} }, holdMoves() {}, schedule() {}, rebuild: () => assert.fail('set afresh') })
  block.arts = new Map([[0, 'up'], [3, 'next']])
  block.words = new Map([[0, []]])
  const look = glow => ({ clock: block.clock, isSeen: true, colors, face: 'Georgia', scale: 1, glow, lens: 'full', effects: 'all' })
  block.show(song, look(['#ff0000']))
  assert.deepEqual([plain(block.glow), [...block.arts.keys()]], [['#ff0000'], [0]])
  block.arts.set(3, 'next')
  block.show(song, look(['#ff0000']))
  assert.equal(block.arts.size, 2)
})

test('an adlib acts out what it says too: its 9s turn over, one by one', () => {
  const built = (text, act, painted = false) => {
    const block = blockOf(LRC)
    const word = actor({ textContent: text })
    block.actOut(word, text, act, 100, painted)
    return word
  }
  const nines = built('999', 'nines').children
  assert.equal(nines.length, 3)
  assert.ok(nines[0].moves[0].options.delay < nines[1].moves[0].options.delay && nines[2].moves[0].frames[0].rotate === '180deg')
  const wet = built('wet', 'liquid')
  assert.equal(wet.style.color, '#4fc3f7')
  assert.equal(wet.moves.length, 1)
  assert.equal(built('wet', 'liquid', true).style.color, undefined, 'a note colored it')
  calm = true
  try { const still = built('wet', 'liquid'); assert.ok(still.style.color && !still.moves.length) } finally { calm = false }
})

const depthOf = el => parseFloat(/^translate3d\([^,]+, [^,]+, (-?[\d.e-]+)px/.exec(el._final)[1])
const drawnArt = { picture: 'p', size: { width: 160, height: 90 }, baseline: { x: 20, y: 30 }, top: 20, foot: 60, feet: [30, 80, 130] }
/** `lrc`'s first block set up, its words not in yet. */
const cutBlock = (lrc, now = 0.9, art = {}) => {
  const block = blockOf(lrc, now)
  Object.assign(block, { arts: new Map(block.cues.map((_, i) => [i, { ...drawnArt, ...art }])), words: new Map(), film() {}, release() {}, interlude: { hide() {} } })
  block.cut(0, false)
  return block
}

test('a word that says gone crumbles from its far end, and a trace of it is left', () => {
  const lrc = '[0:01.00] <0:01.00>You <0:01.20>are <0:01.50>gone<0:02.00>'
  const block = cutBlock(lrc)
  block.reveal(2, true, 0.9)
  const strips = block.words.get(2)
  assert.ok(strips.length > 2 && strips.every(s => s._bits.length === 6 && s._bits.every(b => b.style.opacity === '0' && b.style.maskImage)))
  const goes = strips.map(s => s._solid.moves[0])
  // Not before it's been sung for a while, the last strip first.
  assert.ok(goes.every((m, i) => m.options.delay > 1000 && (!i || m.options.delay < goes[i - 1].options.delay)), goes.map(m => m.options.delay).join())
  assert.ok(goes.every(m => m.frames[1].opacity > 0 && m.frames[1].opacity < 0.2))
  assert.ok(strips.every(s => s._bits.every(b => b.moves.length === 1 && b.moves[0].frames.at(-1).opacity === 0)))
  // Set afresh it is gone already; for less motion it is never taken apart.
  const fresh = cutBlock(lrc)
  fresh.reveal(2, false)
  assert.ok(fresh.words.get(2).every(s => Number(s._solid.style.opacity) < 0.2 && s._bits.every(b => !b.moves.length)))
  calm = true
  try { const still = cutBlock(lrc); still.reveal(2, true, 0.9); assert.ok(still.words.get(2).every(s => !s._bits && s.children.length === 0)) } finally { calm = false }
})

test('a broken word cracks and slips, and stays so; heartbreak parts at the heart', () => {
  assert.deepEqual(plain(['broken', 'Shattered', 'heartbreak', '(Heartbroken', 'brokenhearted'].map(acts.crackOf)),
    [{ pieces: 2 }, { pieces: 4 }, { after: 5, pieces: 2 }, { after: 6, pieces: 2 }, { after: 6, pieces: 2 }])
  const lrc = '[0:01.00] <0:01.00>So <0:01.20>broken<0:02.00>'
  const block = cutBlock(lrc)
  block.reveal(1, true, 0.9)
  const bits = block.words.get(1).flatMap(s => s._bits)
  const slips = [...new Set(bits.map(b => JSON.stringify(b._to)))]
  assert.equal(slips.length, 2)
  // Each strip shows only the pieces that reach into it, the crack's own strip both.
  const shown = block.words.get(1).map(s => s._bits.length)
  assert.ok(shown.includes(1) && shown.includes(2), shown.join())
  assert.ok(bits.every(b => b.style.clipPath.startsWith('polygon(') && b.moves[0].options.fill === 'forwards'))
  assert.equal(block.pageLayers.filter(l => l.className === 'wb-chip').length, 3)
  assert.ok(block.pageLayers.filter(l => l.className === 'wb-chip').every(l => l.moves[0].options.iterations === 1))
  const fresh = cutBlock(lrc)
  fresh.reveal(1, false)
  assert.ok(fresh.words.get(1).every(s => s._solid.style.opacity === '0' && s._bits.every(b => b.style.opacity === '1' && b.style.rotate && !b.moves.length)))
  assert.equal(fresh.pageLayers.filter(l => l.className === 'wb-chip').length, 0)
})

test('round a word alone the others back away: those before as it lands, those after once read', () => {
  const lrc = '[0:01.00] <0:01.00>So <0:01.20>alone <0:01.60>tonight<0:02.00>'
  const back = s => s.moves.find(m => m.options.composite === 'add' && / -\d+\.\dpx$/.test(m.frames[1].translate))
  const faint = s => s.moves.find(m => m.frames.length === 1 && m.frames[0].opacity < 0.5)
  const block = cutBlock(lrc)
  for (const i of [0, 1, 2]) block.reveal(i, true, 0.9)
  const [before, lone, after] = [0, 1, 2].map(i => block.words.get(i))
  assert.ok([...before, ...after].every(s => back(s) && faint(s)))
  assert.ok(lone.every(s => !back(s) && !faint(s) && s.moves.some(m => /^0px 0px \d/.test(m.frames[1].translate ?? ''))))
  assert.ok(back(after[0]).options.delay > 700 + 400, `${back(after[0]).options.delay}`)
  const fresh = cutBlock(lrc)
  fresh.reveal(2, false)
  assert.ok([0, 2].every(i => fresh.words.get(i).every(s => back(s).options.duration === 0)))
  const other = cutBlock('[0:01.00] <0:01.00>Not <0:01.20>this <0:01.60>time<0:02.00>')
  other.reveal(2, true, 0.9)
  assert.ok([0, 1, 2].every(i => other.words.get(i).every(s => !back(s))))
  calm = true
  try { const still = cutBlock(lrc); still.reveal(2, true, 0.9); assert.ok(still.words.get(0).every(s => !back(s) && !faint(s))) } finally { calm = false }
})

test('a chain hangs from its word and swings; for less motion it hangs still', () => {
  const lrc = '[0:01.00] <0:01.00>My <0:01.20>chains<0:02.00>'
  const block = cutBlock(lrc)
  block.reveal(1, true, 0.9)
  const strips = block.words.get(1)
  assert.ok(strips.every(s => s._chain && forever(s._chain.moves).length === 1))
  // Its strips swing as one.
  assert.equal(new Set(strips.map(s => JSON.stringify(s._chain.moves.map(m => m.frames)))).size, 1)
  calm = true
  try { const still = cutBlock(lrc); still.reveal(1, true, 0.9); assert.ok(still.words.get(1).every(s => s._chain && !s._chain.moves.length)) } finally { calm = false }
})

test('the lens leans toward the pointer, and is level for a touch, or for less motion', () => {
  const block = blockOf(LRC)
  Object.assign(block, { level: () => { block.blockEl.style.rotate = '' } })
  block.host.getBoundingClientRect = () => ({ left: 100, top: 0, width: 400, height: 200 })
  const leaned = (x, y) => { block.pointer = { x, y }; block.lean(); return (block.blockEl.style.rotate || '0 0 0 0deg').split(' ').map(parseFloat) }
  const [, right, , far] = leaned(500, 90)
  assert.ok(right > 0 && far > 0 && far <= 8)
  assert.ok(leaned(100, 90)[1] < 0)
  assert.ok(leaned(300, 200)[0] < 0 && leaned(300, 0)[0] > 0)
  assert.equal(leaned(300, 90)[3], 0)
  assert.ok(leaned(9000, 9000)[3] <= 8)
  // Never so far, with the camera's own turn (2.4), that the end of a full row goes behind the lens's edge.
  for (const mood of ['loud', 'even', 'quiet']) {
    block.mood = mood
    const r = block.radius, near = block.eye / 1.15 / (mood === 'loud' ? 1.08 : 1), end = (block.width / 2 + 0.1 * block.size) / r
    const turn = (leaned(9000, 90)[3] + 2.4) * Math.PI / 180
    assert.ok(near * Math.cos(end + turn) - r + r * Math.cos(end) > 0, mood)
  }
  calm = true
  try { leaned(500, 90); assert.equal(block.blockEl.style.rotate, '') } finally { calm = false }
})

test('a word leaves from where its act left it', () => {
  const block = blockOf(LRC)
  const hung = Object.assign(strip(), { _seed: 1, hung: '0px 0px -100px' })
  block.pageLayers = [hung]
  block.release('shatter')
  assert.equal(hung.style.translate, '0px 0px -100px')
  later.length = 0
})

test('the meter hears a voice in the middle of the mix, not the bass or the sides, and the worklet hears the same', () => {
  const { MeterMath } = load('src/renderer/src/desktop/meter.ts', { '../lib/audioEffects': {} })
  const heard = []
  let Processor
  vm.runInNewContext(fs.readFileSync('src/renderer/public/desktop/meter-worklet.js', 'utf8'), {
    sampleRate: 48000, registerProcessor: (_, c) => { Processor = c },
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage: v => heard.push(v) } } },
  })
  const hears = (hz, side = 1) => {
    const page = new MeterMath(), worklet = new Processor()
    let last
    for (let block = 0; block < 600; block++) {
      const left = Float32Array.from({ length: 128 }, (_, i) => 0.3 * Math.sin(2 * Math.PI * hz * (block * 128 + i) / 48000))
      const right = left.map(v => v * side)
      last = page.feed(left.map((v, i) => (v + right[i]) / 2), 0, 128, 48000)
      worklet.process([[left, right]])
    }
    assert.ok(Math.abs(heard.at(-1).voice - last.voice) < 0.01, `${hz} Hz: ${heard.at(-1).voice} and ${last.voice}`)
    return last.voice
  }
  const voiced = hears(2000)
  assert.ok(voiced > -16 && voiced < -12, `${voiced}`)
  assert.ok(hears(80) < voiced - 35 && hears(12000) < voiced - 15 && hears(2000, -1) < -100)
})

test('letters are as heavy as he is loud beside his usual, and left as heavy as the word was sung', () => {
  const v = new voice.VoiceFollower()
  const hear = (decibels, seconds, singing = true) => { let w; for (let t = 0; t < seconds; t += 0.033) w = v.hear(decibels + 2 * Math.sin(t * 9), singing, 0.033); return w }
  hear(-20, 6)
  const usual = v.usual
  hear(-60, 6, false)
  assert.equal(v.usual, usual, 'a break in the singing is not him singing quietly')
  hear(-20, 1)
  assert.ok(hear(-10, 0.3) > 0.85)
  assert.ok(hear(-32, 0.4) < 0.1)
  assert.equal(v.hear(-120, true, 0.033), voice.EVEN)

  const block = blockOf(LRC, 1.1)
  const heavy = () => [actor(), actor(), actor()]
  const [a, b] = [strip(), strip()]
  a._heavy = heavy()
  b._heavy = heavy()
  block.words = new Map([[0, [a]], [1, [b]]])
  const steps = s => s._heavy.filter(l => l.style.opacity === '1').length
  let weight = 1
  block.voice = { hear: () => weight }
  for (let i = 0; i < 5; i++) block.sing(-10, 0.033)
  assert.equal(steps(a), 3)
  // Between two steps it stays where it is, rather than flickering.
  weight = 0.8
  block.sing(-10, 0.033)
  assert.equal(steps(a), 3)
  for (let i = 0; i < 5; i++) { weight = 0; block.sing(-40, 0.033) }
  assert.equal(steps(a), 0)
  Object.defineProperty(block, 'now', { get: () => 1.3 })
  weight = 0
  block.sing(-40, 0.033)
  assert.equal(steps(a), 2, 'half of it loud')
  assert.equal(steps(b), 0)
})

test('a word weighs only where the song is heard, and a picture is drawn at a time', () => {
  const block = blockOf('[0:01.00] <0:01.00>Never <0:01.20>gone <0:01.60>lights<0:02.00>')
  assert.ok(!block.weighs(block.cues[0]))
  block.meter = () => ({ decibels: -20, punch: 0, voice: -30 })
  assert.deepEqual(plain(block.cues.map(c => block.weighs(c))), [true, false, false])
  light = true
  try { assert.ok(!block.weighs(block.cues[0])) } finally { light = false }
  block.arts = new Map()
  const art = block.art(0)
  assert.equal(art.heavy, undefined)
  later.length = 0
  block.words = new Map([[0, block.strips(art, 0, 40, 0)]])
  block.drawAhead(0)
  for (let i = 0; i < 3; i++) { assert.equal(later.length, 1); later.shift()() }
  assert.equal(art.heavy.length, 3)
  assert.equal(art.thicken, undefined)
  assert.ok(block.words.get(0).every(s => s._heavy.length === 3 && s._heavy.every(l => l.style.backgroundImage === 'url("drawn")')))
  later.length = 0
})

test('a car drives in from the side behind its headlights, which sweep on and are gone', () => {
  const lrc = '[0:01.00] <0:01.00>In <0:01.20>the <0:01.60>Bentley<0:02.00>'
  const block = cutBlock(lrc)
  block.lens = actor()
  assert.deepEqual([block.cues[2].act, block.cues[2].look, block.cues[2].style.entrance], ['car', 'bentley', 'drive'])
  block.reveal(2, true, 0.9)
  const [first] = block.words.get(2), beams = block.pageLayers.filter(l => l.className === 'wb-beam')
  assert.match(first.moves[0].frames[0].transform, /^translate3d\(-?384px, 0px, 0px\)/)
  assert.equal(first.moves[0].frames[1].transform, first._final)
  assert.equal(beams.length, 1)
  assert.equal(beams[0].moves[0].frames.at(-1).opacity, 0)
  // From the side the car comes from, on to the other.
  const at = f => parseFloat(/translateX\((-?[\d.]+)px/.exec(f.transform)[1])
  const { frames } = beams[0].moves[0]
  assert.ok(at(frames[0]) * at(frames.at(-1)) < 0 && Math.sign(at(frames[0])) === Math.sign(parseFloat(first.moves[0].frames[0].transform.slice(12))))
  const fresh = cutBlock(lrc)
  fresh.reveal(2, false)
  assert.ok(!fresh.pageLayers.some(l => l.className === 'wb-beam'))
  // The lens fades out toward the edge of its box while they're there, so the box doesn't cut their glare off.
  assert.ok(block.lens.moves.some(m => /^linear-gradient\(90deg, transparent/.test(m.frames[0].maskImage)))
})

test('a light catches like neon; "lights out" goes out as "out" is sung, and the scene goes dark', () => {
  const on = cutBlock('[0:01.00] <0:01.00>Lights <0:01.20>on <0:01.60>me<0:02.00>', 0.9, { lit: 'lit' })
  assert.equal(on.cues[0].look, 'neon')
  on.reveal(0, true, 0.9)
  assert.ok(on.words.get(0).every(s => s._lit.moves[0].frames.at(-1).opacity === 1 && forever(s._lit.moves).length === 1))
  const told = []
  const out = cutBlock('[0:01.00] <0:01.00>Lights <0:01.50>out <0:02.00>now<0:02.40>', 0.9, { lit: 'lit' })
  out.lens = actor()
  later.length = 0
  assert.deepEqual(plain(out.cues.map(c => [c.act ?? null, c.look])), [['out', 'neon'], ['dark', 'plain'], [null, 'plain']])
  out.reveal(1, true, 0.9)
  const last = out.words.get(0)[0]._lit.moves.at(-1)
  assert.equal(last.frames.at(-1).opacity, 0)
  // 0.1 s until it's sung, 0.5 s more until "out" is.
  assert.ok(last.options.delay >= 600 && last.options.delay < 1100, `${last.options.delay}`)
  // With no scene to go dark, it's dark behind the words.
  assert.ok(out.dimming.playState === 'running')
  later[0]()
  assert.equal(out.night.up.kind, 'dark')
  assert.equal(out.lens.moves[0].frames[0].filter, 'brightness(1)')
  assert.equal(out.lens.moves[0].frames.at(-1).filter, 'brightness(1)')
  later.forEach(fn => fn())
  assert.equal(out.night, null, 'the lights are back')
  // Dark again while it still is: it stays dark, for as long as the longer of the two.
  later.length = 0
  out.dim('dark', 100, 3000)
  out.lens.filter = 'brightness(0.62)'
  later[0]()
  const shade = out.night, up = shade.up.el, first = out.dimming, until = out.darkUntil
  out.dim('dark', 100, 500)
  later[2]()
  assert.equal(out.night, shade)
  assert.equal(shade.up.el, up)
  assert.equal(first.playState, 'idle')
  assert.equal(out.dimming.options.delay, 0)
  assert.equal(up.moves.at(-1).frames[0].opacity, '1')
  assert.equal(out.dimming.frames[0].filter, 'brightness(0.62)')
  assert.ok(Math.abs(out.darkUntil - until) < 20, `${out.darkUntil - until}`)
  out.brighten()
  assert.ok(shade.host.gone && out.night === null)
  // With one, all of it goes dark instead of the lyrics' box, and is light again if the song jumps.
  out.tell = cue => told.push(cue)
  later.length = 0
  out.dim('dark', 100, 2000)
  assert.equal(out.night, null)
  later[0]()
  assert.deepEqual(plain(told), [{ kind: 'backdrop', backdrop: 'dark', seconds: 2.45 }])
  out.brighten()
  assert.deepEqual(plain(told[1]), { kind: 'backdrop', backdrop: 'dark', seconds: 0 })
  later.forEach(fn => fn())
  assert.equal(told.length, 2)
  // Set afresh: out already, and nothing dims.
  const fresh = cutBlock('[0:01.00] <0:01.00>Lights <0:01.50>out <0:02.00>now<0:02.40>', 0.9, { lit: 'lit' })
  fresh.reveal(1, false)
  assert.ok(fresh.words.get(0).every(s => s._lit.style.opacity === '0'))
  assert.equal(fresh.night, null)
  later.length = 0
})

test('a night has a sky with a moon and stars, darkness has not', () => {
  const lrc = '[0:01.00] <0:01.00>All <0:01.20>night <0:01.60>dark<0:02.00>'
  const block = cutBlock(lrc)
  Object.assign(block, { lens: actor(), host: actor({ clientWidth: 600, clientHeight: 400 }) })
  later.length = 0
  block.reveal(1, true, 0.9)
  later.forEach(fn => fn.toString().includes('behind') && fn())
  const sky = block.night.up.el
  assert.equal(sky.children.length, 8)
  assert.equal(sky.children.filter(c => forever(c.moves).length === 1).length, 2, 'only the brightest stars shimmer')
  assert.ok(sky.children.some(c => c.children.some(d => forever(d.moves).length === 1)), 'cloud drifts past the moon')
  assert.equal(block.dimming.frames[1].filter, 'brightness(0.82)')
  assert.equal(night.nightSky(0, 0).children.length, 8)
  const dark = cutBlock(lrc)
  Object.assign(dark, { lens: actor(), shown: 1 })
  later.length = 0
  dark.reveal(2, true, 0.9)
  later.forEach(fn => fn.toString().includes('behind') && fn())
  assert.equal(dark.night.up.kind, 'dark')
  assert.equal(dark.night.up.el.children.length, 0)
  const told = []
  const scene = cutBlock(lrc)
  Object.assign(scene, { lens: actor(), tell: cue => told.push(cue) })
  later.length = 0
  scene.reveal(1, true, 0.9)
  later.forEach(fn => fn())
  assert.ok(told.some(c => c.backdrop === 'night' && c.seconds > 3))
  later.length = 0
})

test('the visualizer takes its lights down for a while, and not while it is stopped', () => {
  const V = 'src/renderer/src/lib/viz/', none = class { clear() {} reset() {} }
  const { VizCore, VIZ_CORE_CALLS } = load(`${V}core.ts`, {
    './audio': { AudioEngine: none }, './canvas2d': { Canvas2DRenderer: none }, './gl': { GLRenderer: none },
    './modes': load(`${V}modes.ts`), './palette': load(`${V}palette.ts`), './types': load(`${V}types.ts`),
  })
  assert.ok(VIZ_CORE_CALLS.includes('dim'))
  const core = new VizCore({}, {}, { showEngine() {}, freshGlCanvas() {} })
  core.dim(2)
  assert.equal(core.gloomUntil, 0)
  core.running = true
  core.clock = 5
  core.dim(2)
  assert.equal(core.gloomUntil, 7)
  core.dim(0)
  assert.equal(core.gloomUntil, 0)
  // Slowed down, for real seconds: its own run slower meanwhile.
  assert.ok(VIZ_CORE_CALLS.includes('pace'))
  core.pace(0.2, 1.5)
  assert.deepEqual([core.speedTo, core.speedUntil], [0.2, 6.5])
  // Stopped dead, what's drawn stays up: nothing more is, though the clock goes on.
  let drawing = 0
  Object.assign(core, { hidden: false, mode: 'nebula', box: {}, audio: { analyze: () => ({ beat: 0, energy: 0 }) }, gl: { status: () => { drawing++; return 'building' } }, trackRipples() {}, stepPalette() {}, easeLayout() { this.eased = { intensity: 1 } } })
  let when = 1000
  const run = seconds => { const before = drawing; for (let i = 0; i < seconds * 50; i++) core.loop(when += 20); return drawing - before }
  assert.ok(run(0.5) > 20)
  core.pace(0, 0.5)
  const time = (run(0.12), core.time)
  assert.ok(run(0.3) === 0 && core.time - time < 0.01)
  assert.ok(run(0.5) > 15 && core.speed > 0.9, 'and on again')
  core.pace(0.2, 1.5)
  core.running = false
  core.pace(3, 9)
  assert.equal(core.speedTo, 0.2)
})

test('a list is told from a sentence with commas in it', () => {
  const found = line => lists.listsIn(line.split(' ')).map(({ from, to, items }) => [from, to, [...items]])
  assert.deepEqual(plain(found('Percs, Xans, lean')), [[0, 3, [0, 1, 2]]])
  assert.deepEqual(plain(found('Trials, tribulations, and suffering')), [[0, 4, [0, 1, 2]]])
  assert.deepEqual(plain(found('Givenchy, Louis V, Double V, icy')), [[0, 6, [0, 1, 3, 5]]])
  // Only the last of the words leading up to it is of it, and what follows it isn't.
  assert.deepEqual(plain(found('Ridin it like a Kawasaki, rockstar, Ozzy, I know that you like it')), [[4, 7, [4, 5, 6]]])
  for (const line of ['If I could end the withdrawals, I would, but sadly, I can’t', 'Yeah, yeah, yeah', 'Doom, doom, doom', 'Percs, Xans', 'No, baby, please', 'All my friends are gone']) assert.deepEqual(plain(found(line)), [], line)
})

test('a list builds up: a row for each thing, each larger and landing harder, those before stepping back', () => {
  const lrc = '[0:01.00] <0:01.00>Two <0:01.20>Percs, <0:01.60>Xans, <0:02.00>and <0:02.10>lean, <0:02.60>then <0:02.80>I <0:03.00>sleep<0:03.40>'
  const block = cutBlock(lrc)
  const listed = block.cues.filter(c => c.item)
  assert.deepEqual(plain(listed.map(c => [c.text, c.row, c.item.number, c.item.ends])), [['Two', 0, 0, false], ['Percs', 0, 0, true], ['Xans', 1, 1, true], ['and', 2, 2, false], ['lean', 2, 2, true]])
  assert.ok(listed.every(c => c.page === listed[0].page) && block.cues[5].page !== listed[0].page)
  assert.ok(listed[1].shrink < listed[2].shrink && listed[2].shrink < listed[4].shrink)
  assert.ok(listed.every(c => (c.style.entrance === 'slam') === c.item.ends))
  const hits = []
  block.shake = (_, strength) => hits.push(strength)
  for (let i = 0; i <= 4; i++) block.reveal(i, true, 0.9)
  assert.equal(hits.length, 3)
  assert.ok(hits[0] < hits[1] && hits[1] < hits[2])
  const back = i => block.words.get(i)[0].moves.filter(m => m.options.composite === 'add' && /^0px 0px -/.test(m.frames[1].translate ?? '')).length
  assert.deepEqual([0, 1, 2, 3, 4].map(back), [2, 2, 1, 0, 0])
  calm = true
  try { const still = cutBlock(lrc); still.reveal(4, true, 0.9); assert.ok(still.words.get(0).every(s => !s.moves.some(m => m.options.composite === 'add'))) } finally { calm = false }
  later.length = 0
})

test('ice, rings, stones, shine and a watch are jewelry only where that is what he means', () => {
  for (const [line, i, want] of [
    ['Ice on my wrist', 0, 'jewel'], ['My ice be cold like December', 1, 'jewel'], ['My ice be cold like December', 3, 'frost'], ["I'll take my champagne over ice", 5, 'frost'], ['This heart was once cold as the ice', 7, 'frost'],
    ['Coke in my ice', 3, 'frost'], ['Iced out my pinky', 0, 'jewel'], ['Heart cold, frozen', 2, 'frost'], ['All of my diamonds froze', 4, 'jewel'], ['Codeine got my mind froze', 4, 'frost'],
    ['Buy you a wedding ring', 4, 'jewel'], ['Ring, ring on my line', 0, 'phone'], ['Lost my ring', 2, 'jewel'], ["Her name rings bells", 2, undefined], ['Sticks and stones may break my bones', 2, undefined], ['All these stones on my body', 2, 'jewel'],
    ["Diamonds shinin' midnight too", 1, 'jewel'], ['When the sun shine', 3, 'light'], ['Flooded out baguettes', 0, 'jewel'], ['Spent it on my watch, yeah', 4, 'jewel'], ['Watch me fishtail', 0, undefined], ['Make a nigga watch', 3, undefined], ['Not on my watch', 3, undefined],
    ['Richard Mille', 0, 'jewel'], ['Richard Ramirez', 0, undefined], ['Gold grills, rose gold', 1, 'jewel'], ['Grill a nigga like barbecue', 0, undefined], ['Slit my wrist, ice cold', 3, 'frost'],
  ]) assert.equal(actIn(line, i), want, `${line}: ${i}`)
})

test('a diamond is cut in facets that take turns in the light, and flares; a watch is gold set with them', () => {
  const lrc = '[0:01.00] <0:01.00>My <0:01.20>diamonds<0:02.00>'
  const block = Object.assign(blockOf(lrc), { arts: new Map() }), art = block.art(1)
  assert.deepEqual(plain([block.cues[1].look, block.cues[1].act, block.cues[1].full, art.flow.kind, art.flow.gems.length]), ['diamond', 'jewel', true, 'glint', jewels.SHEETS])
  assert.equal(blockWith('Rollie').cues[0].look, 'watch')
  assert.equal(blockWith('Rollie').art(0).flow.gems.length, jewels.SHEETS)
  const cut = cutBlock(lrc, 0.9, { flow: { kind: 'glint', period: 58, gems: ['one', 'two'], round: 100 } })
  cut.reveal(1, true, 0.9)
  const off = kind => cut.pageLayers.filter(l => l.className === kind)
  assert.ok(off('wb-flare').length === 5 && off('wb-flare').every(l => forever(l.moves).length === 1))
  assert.equal(off('wb-prism').length, 1)
  // Its sheets keep time across the strips, or a facet cut in two would light in halves; no two sheets do with each other.
  const strips = cut.words.get(1), timed = n => new Set(strips.map(s => JSON.stringify(forever(s._gems[n].moves).map(m => [m.options.duration, m.options.delay]))))
  assert.ok(timed(0).size === 1 && timed(1).size === 1 && [...timed(0)][0] !== [...timed(1)][0])
  // Slow enough never to flicker.
  assert.ok(strips.every(s => s._gems.every(g => forever(g.moves)[0].options.duration > 1000)))
  calm = true
  try { const still = cutBlock(lrc); still.reveal(1, true, 0.9); assert.equal(still.pageLayers.filter(l => l.className === 'wb-flare').length, 0) } finally { calm = false }
})

test('sprinkles come off a cake and crumbs off a cookie, and neither glints like metal', () => {
  const block = cutBlock('[0:01.00] <0:01.00>Cake <0:01.20>and <0:01.60>cookies<0:02.00>', 0.9, { feet: [30, 60] })
  assert.deepEqual(plain(block.cues.map(c => c.look)), ['cake', 'plain', 'cookie'])
  block.reveal(2, true, 0.9)
  const off = kind => block.pageLayers.filter(l => l.className === kind)
  assert.ok(off('wb-sprinkle').length === 2 && off('wb-sprinkle').every(l => brands.SPRINKLES.includes(l.style.backgroundColor) && forever(l.moves).length === 1))
  assert.ok(off('wb-chip').length === 2 && off('wb-chip').every(l => forever(l.moves).length === 0))
  // Drawn for real, a cookie has nothing sweeping over it, where a car's paint has.
  block.arts = new Map()
  assert.deepEqual([block.art(2).flow, block.art(0).flow], [undefined, undefined])
  assert.equal(blockWith('Bentley').art(0).flow.kind, 'glint')
})

test('only the real thing changes what is behind the lyrics', () => {
  const kinds = line => plain([...acts.backdropsIn(line.split(' ')).entries()].map(([i, b]) => [i, b.kind, ...(b.color ? [b.color] : [])]))
  assert.deepEqual(kinds('Set it on fire'), [[3, 'fire']])
  assert.deepEqual(kinds('All in the purple rain,'), [[4, 'rain', colors.LYRIC_COLORS.purple]])
  assert.deepEqual(kinds('Thunder and lightning'), [[0, 'storm'], [2, 'storm']])
  assert.deepEqual(kinds("I'm drownin' in the deep ocean"), [[1, 'ocean'], [5, 'ocean']])
  // Hell where it's the place, and not where it's only said.
  assert.deepEqual(kinds('Go to hell'), [[2, 'fire']])
  assert.deepEqual(kinds('Been through hell and back'), [[2, 'fire']])
  for (const line of ['What the hell', 'Hell yeah', 'Cute as hell', 'Hell no', 'I went in, hell yeah', 'OKC Thunder', 'Diamonds like a rainbow', 'Hit me with the wave', 'Got the burner', "I'm lit", 'Demons in my head']) assert.deepEqual(kinds(line), [], line)
})

test('fire behind the lyrics comes once, not each time a hook says it, and another scene waits its turn', () => {
  const said = (at, text) => `[0:${String(at).padStart(2, '0')}.00] ${text}`
  const block = blockOf([said(1, 'Fire'), said(3, 'Rain'), said(5, 'Ocean'), said(9, 'Fire'), said(14, 'Rain'), said(18, 'Storm'), said(23, 'Fire'), said(50, 'Fire')].join('\n'))
  assert.deepEqual(plain(block.cues.filter(c => c.backdrop).map(c => [Math.round(c.start), c.backdrop.kind])), [[1, 'fire'], [5, 'ocean'], [14, 'rain'], [23, 'fire'], [50, 'fire']])
})

test('the sea rocks the words; nothing comes behind them set afresh or for less motion', () => {
  const lrc = '[0:01.00] <0:01.00>In <0:01.20>the <0:01.60>ocean<0:02.00>'
  const told = []
  const block = cutBlock(lrc)
  Object.assign(block, { lens: actor(), tell: cue => told.push(cue) })
  later.length = 0
  block.reveal(2, true, 1.5)
  later[0]()
  assert.deepEqual(plain(told.filter(c => c.kind === 'backdrop').map(c => c.backdrop)), ['ocean'])
  const sway = block.sway
  assert.ok(sway.frames.some(f => parseFloat(f.rotate) > 1) && sway.frames.at(-1).rotate === '0deg')
  // Rain over the sea: the words are still again, and what's behind changes over.
  block.dim('rain', 0, 1000, '#a970ff')
  assert.equal(sway.playState, 'idle')
  // Dark in the rain is only more rain.
  block.dim('dark', 0, 1000)
  assert.deepEqual(plain(block.backdrop), { kind: 'rain', color: '#a970ff' })
  block.brighten()
  assert.equal(told.at(-1).seconds, 0)
  const fresh = cutBlock(lrc)
  fresh.reveal(2, false)
  assert.equal(fresh.backdrop ?? null, null)
  calm = true
  const still = cutBlock(lrc)
  still.reveal(2, true, 1.5)
  calm = false
  assert.equal(still.backdrop ?? null, null)
  later.length = 0
})

test('a backdrop holds for longer while it is up, crosses over to another, and is taken away', () => {
  const host = actor({ clientWidth: 600, clientHeight: 400 }), place = new backdrops.Backdrops(host)
  for (const kind of plain(scene.BACKDROPS)) {
    const where = kind === 'dream' ? 'haze' : 'up'
    place.show(kind, 2)
    const el = host.children.at(-1)
    assert.equal(place[where].el, el)
    const count = host.children.length
    place.show(kind, 3)
    assert.equal(host.children.length, count, 'the same one, for longer')
    el.moves.at(-1).onfinish()
    assert.ok(el.gone && place[where] === null)
  }
  place.show('rain', 2)
  const grey = place.up.el
  place.show('rain', 2, '#a970ff')
  assert.notEqual(place.up.el, grey)
  assert.equal(grey.moves.at(-1).frames.at(-1).opacity, 0)
  const purple = place.up.el
  grey.moves.at(-1).onfinish()
  assert.equal(place.up.el, purple, 'the old one going takes nothing with it')
  place.show('rain', 0)
  assert.equal(place.up, null)
  // It rains in a dream: the haze is under it, and there still after.
  place.show('dream', 20)
  const haze = place.haze.el
  place.show('rain', 2)
  place.show('rain', 0)
  assert.equal(place.haze.el, haze)
  place.show('dream', 0)
  assert.equal(place.haze, null)
  // A box folded away has no size: it's still painted, and doesn't hang.
  new backdrops.Backdrops(actor({ clientWidth: 0, clientHeight: 0 })).show('storm', 2)
})

test('"skrrt" skids in sideways with its marks and smoke, and an adlib of it does too', () => {
  for (const word of ['skrrt', 'Skrt,', 'skrr', 'skrrrtt', 'skrrt-skrrt']) assert.equal(acts.actOf(word), 'skid', word)
  for (const word of ['skirt', 'skirts', 'skrill', 'script']) assert.notEqual(acts.actOf(word), 'skid', word)
  const lrc = '[0:01.00] <0:01.00>Then <0:01.20>I <0:01.60>skrrt<0:02.00>'
  const block = cutBlock(lrc)
  block.lens = actor()
  assert.equal(block.cues[2].style.entrance, 'skid')
  block.reveal(2, true, 1.5)
  const has = kind => block.pageLayers.filter(l => l.className === kind)
  assert.equal(has('wb-skid').length, 1)
  assert.ok(has('wb-puff').length > 8 && has('wb-puff').every(p => p.moves[0].frames.at(-1).opacity === 0))
  const [strip] = block.words.get(2), turns = strip.moves[0].frames.map(f => parseFloat(/rotateZ\((-?[\d.]+)deg/.exec(f.transform)[1]))
  assert.ok(turns[0] * turns[1] < 0 && turns.at(-1) === 0, 'its tail swings round, then it stands straight')
  const fresh = cutBlock(lrc)
  fresh.reveal(2, false)
  assert.ok(!fresh.pageLayers.some(l => /wb-skid|wb-puff/.test(l.className)))
  const word = actor()
  block.actOut(word, 'Skrrt', 'skid', 190, false)
  assert.equal(word.moves[0].options.delay, 190)
  assert.ok(word.children.length > 3 && word.children.every(p => p.className === 'wb-puff' && p.moves[0].options.delay > 190))
})

test('an adlib in brackets ends at its bracket, a comma after it or not', () => {
  const { lines: [line] } = timing.timedFromLines(lyrics.parseLrc('[0:01.00] (Skrrt), I got cash flow (Woah), yeah'))
  assert.deepEqual(plain(line.words.map(w => w.text)).join(' ').replace(/,/g, ''), 'I got cash flow yeah')
  assert.deepEqual(plain(line.adlibs.map(a => a.text)), ['Skrrt', 'Woah'])
})

test('Rick Owens, Ricks and Rick Owen are cut from his leather; another Rick is not', () => {
  const at = line => plain([...acts.brandsIn(line.split(' ')).entries()])
  assert.deepEqual(at('Rick Owens on my coat'), [[0, 'rick'], [1, 'rick']])
  assert.deepEqual(at("Rockin' my Ricks,"), [[2, 'rick']])
  assert.deepEqual(at('Raf Simons, Rick Owen, Adidas'), [[2, 'rick'], [3, 'rick']])
  for (const line of ['Rick Ross', 'My friend Rick', 'Rick and Morty', 'Ricky Bobby']) assert.deepEqual(at(line), [], line)
})

test('a gun goes off by name or by its sound, and only when it is one', () => {
  const shots = line => { const words = line.split(' '), found = acts.actsTogether(words); return plain(words.map((w, i) => (found.has(i) ? found.get(i) : acts.actOf(w)) === 'shot' ? i : -1).filter(i => i >= 0)) }
  for (const word of ['Grrah,', 'grra', 'Brrt', 'brr', 'Pew-pew', 'baow', 'bang', 'boom', 'Fah,', 'Brrt-pew', 'Glock', 'choppa', 'AK-47', 'gunshots', 'spray']) assert.deepEqual(shots(word), [0], word)
  assert.deepEqual(shots('Thirty shots, he got shot'), [1, 4])
  for (const line of ['Two shots of Henny', 'Twenty-eight bands for her ass shots', 'Watch her block my shot', 'Shoot for love', "I'm 'bout to shoot a free throw", 'Shoot a video', 'Lil Uzi Vert', 'Hey, brr-beep', 'Had a blast', 'Bruh', 'My brother', 'Gang bang']) assert.deepEqual(shots(line), [], line)
  assert.equal(acts.brandsIn(['Lil', 'Uzi']).size, 0)
  assert.equal(acts.brandsIn(['an', 'Uzi']).get(1), 'steel')
  // Not where someone turns it on himself, nor beside a line about that.
  assert.deepEqual(plain(acts.quietLines(['Got a Glock', 'Cupid got a gun at my head', 'Let it bang', 'Grrah', 'So suicidal', 'He shoots his rifle'])), [true, true, true, true, true, true])
  assert.deepEqual(plain(acts.quietLines(['Got a Glock', 'Only need myself', 'Let it bang'])), [false, true, false])
  const quiet = blockOf('[0:01.00] <0:01.00>Glock <0:01.20>at <0:01.40>my <0:01.60>head<0:02.00>')
  assert.ok(quiet.cues[0].act === undefined && quiet.cues[0].look === 'plain')
})

test('a gun flashes, kicks and throws its brass out; named again soon after it stays quiet, but its sound does not', () => {
  const lrc = '[0:01.00] <0:01.00>Let <0:01.20>the <0:01.60>choppa<0:02.00>'
  const block = cutBlock(lrc)
  let kicks = 0
  Object.assign(block, { lens: actor(), kick: () => kicks++ })
  Object.defineProperty(block, 'isRunning', { value: true })
  later.length = 0
  block.reveal(2, true, 1.5)
  const has = kind => block.pageLayers.filter(l => l.className === kind)
  assert.deepEqual([has('wb-flash').length, has('wb-shell').length], [1, 3], 'one flash, however often it fires')
  assert.ok([...has('wb-flash'), ...has('wb-shell'), ...has('wb-puff')].every(l => l.moves[0].frames.at(-1).opacity === 0))
  later.forEach(fn => fn())
  assert.equal(kicks, 1)
  assert.equal(block.mayFlash(0), false, 'not twice at once')
  assert.equal(block.mayFlash(2000), true)
  const fresh = cutBlock(lrc)
  fresh.reveal(2, false)
  assert.ok(!fresh.pageLayers.some(l => /wb-flash|wb-shell/.test(l.className)))
  const said = blockOf(['[0:01.00] Glock', '[0:03.00] Glock', '[0:05.00] Grrah', '[0:20.00] Glock'].join('\n')).cues
  assert.deepEqual(plain(said.map(c => c.act ?? null)), ['shot', null, 'shot', 'shot'])
  later.length = 0
})

test('an adlib of a gun goes off too, small, and not in a quiet line', () => {
  const block = blockOf(LRC)
  block.kick = () => {}
  const word = actor()
  block.actOut(word, 'Grrah', 'shot', 190, false)
  assert.ok(word.moves.length === 3 && word.moves[0].options.delay > 190)
  assert.deepEqual(word.children.map(c => c.className), ['wb-flash', 'wb-shell', 'wb-shell'])
  const next = actor()
  block.actOut(next, 'pew', 'shot', 200, false)
  assert.deepEqual(next.children.map(c => c.className), ['wb-shell'], 'too soon for another flash')
  calm = true
  try { const still = actor(); block.actOut(still, 'pew', 'shot', 0, false); assert.ok(!still.moves.length && !still.children.length) } finally { calm = false }
  later.length = 0
})

test('voices whisper round "crazy", none in step with another; one voice only when it is in his head', () => {
  const act = (line, i) => { const found = acts.actsTogether(line.split(' ')); return found.has(i) ? found.get(i) : acts.actOf(line.split(' ')[i]) }
  assert.equal(act('I hear voices', 2), 'voices')
  assert.equal(act('Her voice in my head', 1), 'voices')
  assert.equal(act('Turn up my voice', 3), undefined)
  const block = cutBlock('[0:01.00] <0:01.00>I <0:01.20>go <0:01.60>crazy,<0:02.00>')
  block.lens = actor()
  block.reveal(2, true, 1.5)
  const voices = block.pageLayers.filter(l => l.className === 'wb-voice')
  assert.ok(voices.length > 3 && voices.every(v => v.textContent === 'crazy' && v.moves[0].options.iterations === Infinity))
  assert.equal(new Set(voices.map(v => v.moves[0].options.duration)).size, voices.length)
  assert.ok(voices.every(v => / -[\d.]+px\)$/.test(v._final)), 'behind the words')
})

test('a scream is drawn out tall and shakes the lens as long as it is held; at a whisper the others go dim', () => {
  for (const [line, i, want] of [['Shout your name', 0, 'scream'], ['Shout out Herbo', 0, undefined], ['Smoking on that loud', 3, undefined]]) {
    const found = acts.actsTogether(line.split(' '))
    assert.equal(found.has(i) ? found.get(i) : acts.actOf(line.split(' ')[i]), want, line)
  }
  const loud = cutBlock('[0:01.00] <0:01.00>Hear <0:01.20>me <0:01.60>scream<0:03.60>')
  loud.lens = actor()
  loud.reveal(2, true, 1.5)
  assert.ok(loud.words.get(2).every(s => s.moves.some(m => /scale\(1, 1\.62\)/.test(m.frames[1]?.transform ?? ''))))
  const shake = loud.lens.moves[0].options
  assert.ok(shake.duration * shake.iterations >= 2000 && shake.duration * shake.iterations < 2200)
  const lrc = '[0:01.00] <0:01.00>Keep <0:01.20>it <0:01.60>quiet<0:02.00>', hushed = cutBlock(lrc)
  hushed.lens = actor()
  for (const i of [0, 1, 2]) hushed.reveal(i, true, 1.5)
  const dims = s => s.moves.some(m => m.frames.length === 4 && m.frames[1].opacity === 0.2)
  assert.ok([0, 1].every(i => hushed.words.get(i).every(dims)) && !hushed.words.get(2).some(dims))
  assert.ok(hushed.words.get(2).every(s => /scale\(0\.66\)/.test(s._final) && s.style.transform === s._final), 'and it leaves from there')
})

test('space is behind only what is out there', () => {
  const kinds = line => plain([...acts.backdropsIn(line.split(' ')).values()].map(b => b.kind))
  for (const line of ["I'm in outer space", 'Takin’ off like a rocket', 'I be on Mars, yeah', "We so high, we on the moon", 'Not from this planet', 'Off the lean on Pluto']) assert.deepEqual(kinds(line), ['space'], line)
  for (const line of ['I need my space', 'Runnin’ out of space', 'Personal space', 'Pocket rocket', 'Dunk like a rocket', 'Bruno Mars', 'Moncler on the moon boots', 'When the moon shines']) assert.deepEqual(kinds(line), [], line)
  const block = cutBlock('[0:01.00] <0:01.00>In <0:01.20>outer <0:01.60>space<0:02.00>')
  block.lens = actor()
  later.length = 0
  block.reveal(2, true, 1.5)
  later[0]()
  assert.ok(block.sway.frames.some(f => parseFloat(f.rotate) > 1), 'it drifts, weightless')
  later.length = 0
})

/** What the word at `i` of a line acts out. */
const actIn = (line, i) => { const words = line.split(' '), found = acts.actsTogether(words); return found.has(i) ? found.get(i) : acts.actOf(words[i]) }

test('sleep, speed, phones and pain are heard where they are meant, and not where they are not', () => {
  for (const [line, i, want] of [
    ['I see you in my dreams', 5, 'dream'], ['Now I fall asleep', 3, 'dream'], ["I can't sleep at night", 2, undefined], ['They slept on me', 1, undefined], ['Me and the dream team', 3, undefined],
    ['Smokin on blue dream', 3, undefined], ['Put him to sleep forever', 3, undefined], ['Wake up, wake up', 0, 'wake'], ['Wake me up inside', 0, 'wake'], ["A dream I won't wake up from", 4, undefined], ["I'm woke", 1, undefined],
    ['I wake and bake', 1, undefined], ['I drive too fast', 3, 'fast'], ['Keep your seatbelt fastened', 3, undefined], ['Take it slow', 2, 'slow'], ["I can't slow down", 2, undefined], ["I can't lie, slow down", 3, 'slow'], ['In slow motion', 2, 'slow'],
    ['Goin through the motions', 3, undefined], ['She callin my phone', 3, 'phone'], ['Ring, ring, who that', 1, 'phone'], ['Put a ring on her finger', 2, 'jewel'], ['Hit my cell', 2, 'phone'], ['Sittin in my cell', 3, undefined],
    ['Numb the pain', 2, 'pain'], ['It hurts me', 1, 'pain'], ['Pop a painkiller', 2, 'pill'], ["Don't be scared", 2, 'shiver'], ['I might hurt myself', 2, undefined], ['Scars on my wrists', 0, undefined],
  ]) assert.equal(actIn(line, i), want, `${line} [${i}]`)
})

const DREAM = '[0:01.00] <0:01.00>In <0:01.20>my <0:01.60>dreams<0:02.00>\n[0:04.00] <0:04.00>Then <0:04.50>I <0:05.00>wake <0:05.40>up<0:06.00>'
test('a dream lasts until something soon wakes him, or a few seconds after the last word of it', () => {
  const sleeps = lrc => { const block = cutBlock(lrc); return plain(block.sleeps ?? wordblock.sleepsIn(block.cues)) }
  assert.deepEqual(sleeps(DREAM), [{ from: 1.6, to: 5, woken: true, dark: false }])
  assert.deepEqual(sleeps('[0:01.00] <0:01.00>I <0:01.20>sleep<0:02.00>\n[0:30.00] <0:30.00>Wake <0:30.50>up<0:31.00>'), [{ from: 1.2, to: 8, woken: false, dark: false }])
  const [on] = sleeps('[0:01.00] <0:01.00>Nightmares<0:02.00>\n[0:06.00] <0:06.00>Asleep<0:07.00>')
  assert.ok(on.dark && !on.woken && on.to === 13, JSON.stringify(on))
  assert.equal(sleeps('[0:01.00] <0:01.00>Asleep<0:02.00>\n[0:40.00] <0:40.00>Asleep<0:41.00>').length, 2)
  assert.deepEqual(sleeps('[0:01.00] <0:01.00>Wake <0:01.20>up<0:02.00>'), [])
})

test('asleep, the lens is soft and drifts, words float in and kicks are far off; waking, it is sharp at once', () => {
  const told = [], block = cutBlock(DREAM, 1.5)
  Object.assign(block, { lens: actor(), tell: cue => told.push(cue), sleeps: wordblock.sleepsIn(block.cues) })
  later.length = 0
  block.reveal(2, true, 1.5)
  const [veil, drift] = block.dream.moves
  assert.ok(/^blur\([\d.]+px\) drop-shadow/.test(veil.frames[1].filter) && veil.frames.at(-1).filter.startsWith('blur(0px)') && veil.options.composite === 'add')
  // Sharp again within a blink of being woken, from what is left of 3.4 s.
  assert.ok(Math.abs(veil.options.duration - 3400) < 1 && (1 - veil.frames[2].offset) * 3400 < 100)
  assert.ok(drift.frames.length > 2 && drift.options.composite === 'add')
  const inside = { ...block.cues[2], act: undefined, start: 3, style: { entrance: 'slam' } }
  assert.equal(block.entrance(inside), 'drift')
  for (let i = 0; i < 2; i++) later.splice(0).forEach(fn => fn())
  assert.deepEqual(plain(told.filter(c => c.backdrop === 'dream' || c.kind === 'pace').map(c => c.kind)), ['backdrop', 'pace'])
  // Something else puts the lights down: the lens keeps its softness.
  block.lens.filter = 'brightness(0.7) blur(1px) drop-shadow(red 0px 0px 8px)'
  block.dimming = null
  block.dim('dark', 0, 500)
  assert.equal(block.lens.moves.at(-1).options.composite, 'add')
  block.rouse(true)
  assert.equal(veil.playState, 'idle')
  assert.equal(block.dream, null)
  assert.ok(told.some(c => c.backdrop === 'dream' && c.seconds === 0) && /brightness/.test(block.lens.moves.at(-1).frames[1].filter))
  calm = true
  const still = cutBlock(DREAM, 2)
  Object.assign(still, { lens: actor(), sleeps: wordblock.sleepsIn(still.cues) })
  still.doze(null)
  calm = false
  assert.equal(still.dream ?? null, null)
  later.length = 0
})

test('"slow" drags what is going and hurries it after; "fast" streaks by, leaning', () => {
  const told = [], slow = cutBlock('[0:01.00] <0:01.00>Take <0:01.20>it <0:01.60>slow<0:02.00>')
  const rain = { effect: { getTiming: () => ({ iterations: Infinity }) }, rates: [], updatePlaybackRate(r) { this.rates.push(r) } }
  const landing = { effect: { getTiming: () => ({ iterations: 1 }) }, updatePlaybackRate() { assert.fail('what ends is left to end in time') } }
  Object.assign(slow, { lens: Object.assign(actor(), { getAnimations: () => [rain, landing] }), tell: cue => told.push(cue), draggedUntil: 0 })
  later.length = 0
  slow.reveal(2, true, 1.5)
  assert.equal(slow.cues[2].style.entrance, 'rise')
  for (let i = 0; i < 3; i++) later.splice(0).forEach(fn => fn())
  assert.ok(rain.rates.length === 3 && rain.rates[0] < 0.3 && rain.rates[1] > 1.5 && rain.rates[2] === 1, rain.rates.join())
  const paces = told.filter(c => c.kind === 'pace').map(c => c.rate)
  assert.ok(paces.length === 2 && paces[0] < 0.3 && paces[1] > 1.5, paces.join())
  const fast = cutBlock('[0:01.00] <0:01.00>Drive <0:01.20>so <0:01.60>fast<0:02.00>')
  fast.lens = actor()
  fast.reveal(2, true, 1.5)
  assert.equal(fast.cues[2].style.entrance, 'streak')
  assert.ok(fast.words.get(2).every(s => s._final.endsWith('skewX(-13deg)') && s.style.transform === s._final))
  assert.ok(['wb-smear', 'wb-wind'].every(kind => fast.pageLayers.some(l => l.className === kind)))
  later.length = 0
})

test('a phone lights up and buzzes twice, over and over; pain flinches and bruises', () => {
  const phone = cutBlock('[0:01.00] <0:01.00>On <0:01.20>my <0:01.60>phone<0:02.00>', 0.9, { lit: 'lit' })
  phone.lens = actor()
  assert.equal(phone.cues[2].look, 'screen')
  phone.reveal(2, true, 1.5)
  assert.ok(phone.words.get(2).every(s => forever(s.moves).length === 1 && forever(s._lit.moves).length === 1))
  const badge = phone.pageLayers.filter(l => l.className === 'wb-badge')
  assert.ok(badge.length === 1 && badge[0].textContent === '999' && badge[0].style.opacity === '1')
  assert.equal(phone.pageLayers.filter(l => l.className === 'wb-buzz').length, 4)
  const pain = cutBlock('[0:01.00] <0:01.00>All <0:01.20>my <0:01.60>pain<0:02.00>', 0.9, { flow: { kind: 'stain', period: 0, tile: 'bruise', from: { x: 60, y: 40 } }, mask: 'm' })
  pain.lens = actor()
  assert.equal(pain.cues[2].look, 'bruise')
  pain.reveal(2, true, 1.5)
  assert.ok(pain.words.get(2).every(s => s._flow.moves.some(m => m.options.fill === 'both' && m.frames[0].opacity === 0)))
  assert.ok(pain.words.get(2).every(s => s.moves.some(m => m.options.duration === 900)))
  later.length = 0
})

test('a word said over and over is told from one said twice by the way', () => {
  for (const [line, want] of [
    ['I been living fast, fast, fast', [[3, 6]]], ['Go go go', [[0, 3]]], ['I been wasted, wasted', [[2, 4]]], ['I know that that hurt', []], ['Money, money on my mind', [[0, 2]]],
    ['Triple nine, nine, nine', []], ['9, 9, 9', []], ['Yeah, yeah, I said no no no', [[0, 2], [4, 7]]], ['In the morning, the morning', []], ['Stop— stop', [[0, 2]]], ['', []],
  ]) assert.deepEqual(plain(lists.oversIn(line.split(' ')).map(r => [r.from, r.to])), want, line)
})

const wordsAt = (at, text, each = 0.3) => { const t = n => `0:${(at + n * each).toFixed(2).padStart(5, '0')}`, words = text.split(' '); return `[${t(0)}] ${words.map((w, i) => `<${t(i)}>${w} `).join('')}<${t(words.length)}>` }

test('each time a word is said again it knocks those before it back, smaller, fainter and clear of one another', () => {
  const block = cutBlock(wordsAt(1, 'Living fast, fast, fast, fast')), cues = block.cues
  block.lens = actor()
  assert.deepEqual(plain(cues.map(c => c.over ?? null)), [null, ...[0, 1, 2, 3].map(number => ({ number, count: 4, way: 1 }))])
  // All in the one place, with a row left under them, and landing as hard as they come.
  assert.equal(new Set(cues.slice(1).map(c => `${c.x} ${c.row} ${c.page}`)).size, 1)
  assert.ok(cues[1].rows > cues[1].row + 1)
  assert.ok(cues.every(c => !c.over || !c.style.outline))
  // Alone, they go up instead, and into a row that's there for it.
  const alone = blockOf(wordsAt(1, 'Go, go, go')).cues
  assert.ok(alone.every(c => c.over.way === -1 && c.row === 1 && c.rows === 2))
  const first = block.words.get(1)[0]
  for (const i of [1, 2, 3, 4]) block.reveal(i, true, cues[i].start - 0.05)
  const pushes = first.moves.filter(m => m.options.composite === 'add' && m.frames.length === 3 && m.frames[1].offset === 0.45)
  assert.equal(pushes.length, 3)
  assert.ok(pushes.every(m => m.kept), 'a browser drops the earlier ones otherwise, and they slide back together')
  const at = pushes.map(m => m.frames[2].translate.split(' ').map(parseFloat))
  assert.ok(at.every(([, y, z]) => y > 0 && z < 0), JSON.stringify(at))
  const faint = first.moves.filter(m => m.frames.length === 1 && 'opacity' in m.frames[0]).map(m => m.frames[0].opacity)
  assert.ok(faint.length === 3 && faint[0] > faint[1] && faint[1] > faint[2])
  calm = true
  try {
    const still = cutBlock(wordsAt(1, 'Go, go, go'))
    still.reveal(1, true, 1.25)
    assert.ok(still.words.get(0)[0].moves.filter(m => m.options.composite === 'add').every(m => m.options.duration === 0), 'there, without the way there')
  } finally { calm = false }
})

test('a line said again at once, or one broken off, is knocked back by the next', () => {
  const knocked = lines => { const block = blockOf(lines.join('\n')); return lines.map((_, i) => { const at = 1 + 3 * i, on = block.cues.filter(c => c.start >= at && c.start < at + 3); return on.length > 0 && on.filter(c => c.knocks).every(c => c.page === on[0].page) && !!on[0].knocks }) }
  const said = (...texts) => knocked(texts.map((text, i) => wordsAt(1 + 3 * i, text)))
  assert.deepEqual(said('Never let me go', 'Never let me go', 'never let me go!', 'Something else'), [false, true, true, false])
  assert.deepEqual(said('Never let me go', 'Something else', 'Never let me go'), [false, false, false])
  assert.deepEqual(said('She asked what are we', 'What are we?'), [false, true], 'the end of it is enough')
  for (const dash of ['-', '–', '—', '—"']) assert.deepEqual(said(`We should take this up${dash}`, 'In the morning again', 'Turn off the news'), [false, true, false], dash)
  assert.deepEqual(said('A co-dependent night', 'In the morning'), [false, false])
  // One that comes long after isn't what cut it off, nor is it said again at once.
  for (const text of ['Never let me go', 'Take this up—']) assert.ok(blockOf(`${wordsAt(1, text)}\n${wordsAt(9, text)}`).cues.every(c => !c.knocks))
  // One too long for a block knocks only as it comes in, not with every block of it.
  const long = blockOf(`${wordsAt(1, 'Take this up—')}\n${wordsAt(3, Array(9).fill('conversational').map((w, i) => w + i).join(' '))}`).cues.filter(c => c.start >= 3)
  assert.ok(new Set(long.map(c => c.page)).size > 1 && long.every(c => !!c.knocks === (c.page === long[0].page)))
})

test('the lines knocked back hang one behind another, clear of the newest, and go together', () => {
  const block = blockOf([1, 3, 5, 7, 9, 11].map(at => wordsAt(at, 'Never let me go')).join('\n'), 2.9)
  block.lens = actor()
  const knock = page => { block.pageLayers = [Object.assign(strip(), { _seed: block.cues.findIndex(c => c.page === page - 1) })]; block.release('knock', 'none', block.cues.find(c => c.page === page)) }
  knock(1); knock(2); knock(3)
  assert.equal(block.trail.length, 3)
  const up = block.trail.map(({ block: b }) => { const [, y, scale] = /translate3d\(0px, (-?[\d.]+)px, 0px\) scale\(([\d.]+)\)/.exec(b.moves.at(-1).frames.at(-1).transform); return { y: -y, scale: Number(scale) } })
  const rows = block.cues[0].rows, tall = scale => scale * block.pitch * rows
  assert.ok(up[0].y - tall(up[0].scale) / 2 >= 1.15 * block.pitch * rows / 2 - 1, JSON.stringify(up))
  for (const n of [1, 2]) assert.ok(up[n].scale < up[n - 1].scale && up[n].y - tall(up[n].scale) / 2 >= up[n - 1].y + tall(up[n - 1].scale) / 2 - 1)
  const hung = block.trail.map(t => t.layer)
  // It waits for the new one's first word.
  assert.ok(Math.abs(block.trail[2].layer.moves[0].options.delay - 100) < 1)
  knock(4)
  assert.equal(block.trail.length, 3)
  block.forget(true)
  assert.equal(block.trail.length, 0)
  assert.ok(hung.every(l => l.gone || l.moves.at(-1).frames.at(-1).opacity === 0 || l.style.opacity === '0'))
  later.length = 0
})

test('love flushes and gathers the words round it, not every time in full; not what he has not got, nor a drug', () => {
  for (const [line, i, want] of [
    ['I love you', 1, 'love'], ['Fell in love again', 2, 'love'], ['My lover left', 1, 'love'], ['You look lovely', 2, undefined], ["I don't love you", 2, undefined], ['Fake love', 1, undefined],
    ['She love cocaine', 1, undefined], ['I love codeine', 1, undefined], ["I'm in love with the Percocets", 2, 'love'],
  ]) assert.equal(actIn(line, i), want, line)
  const block = blockOf([1, 5, 9, 25].map(at => wordsAt(at, 'All my love for you')).join('\n'))
  assert.deepEqual(plain(block.cues.filter(c => c.act === 'love').map(c => !!c.full)), [true, false, false, true])
  const lit = cutBlock(wordsAt(1, 'All my love for you'), 0.9, { lit: 'lit' })
  for (const i of [0, 1, 2, 3, 4]) lit.reveal(i, true, lit.cues[i].start - 0.05)
  const leans = i => lit.words.get(i)[0].moves.filter(m => m.kept && 'rotate' in m.frames[1])
  assert.deepEqual([0, 1, 2, 3, 4].map(i => leans(i).length), [1, 1, 0, 1, 1])
  assert.ok(lit.pageLayers.some(l => l.className === 'wb-heart'))
  light = true
  try {
    const plainly = cutBlock(wordsAt(1, 'All my love for you'), 0.9, { lit: 'lit' })
    for (const i of [0, 1, 2]) plainly.reveal(i, true, plainly.cues[i].start - 0.05)
    assert.ok(!plainly.pageLayers.some(l => l.className === 'wb-heart') && plainly.words.get(0)[0].moves.every(m => !m.kept))
  } finally { light = false }
})

test('eyes open, blink, look at the pointer, and are shut where he says so', () => {
  const eyes = (line, i) => { const e = acts.eyesOf(line.split(' '), i); return [e.lids, e.red, e.color ? 1 : 0].join(' ') }
  for (const [line, i, want] of [
    ['Look in my eyes', 3, 'open false 0'], ['With my eyes closed', 2, 'closed false 0'], ['Close your eyes', 2, 'closed false 0'], ["I can't close my eyes", 4, 'open false 0'], ['My eyes low', 1, 'low false 0'],
    ['Red eyes in the morning', 1, 'open true 0'], ['Look at her blue eyes', 4, 'open false 1'], ['Door closed, eyes wide', 2, 'open false 0'],
  ]) assert.equal(eyes(line, i), want, line)
  const look = line => { const block = cutBlock(wordsAt(1, line)), i = block.cues.findIndex(c => c.act === 'eyes'); block.reveal(i, true, block.cues[i].start - 0.05); return { block, cue: block.cues[i], laid: block.pageLayers.filter(l => /^wb-eye/.test(l.className)) } }
  const open = look('My Eyes wide')
  assert.equal(open.cue.text, 'eyes', 'two of the letter, so no capital')
  assert.equal(open.laid.length, 2)
  assert.equal(look('My eye wide').laid.length, 2)
  const lids = eye => eye.children.slice(1)
  assert.ok(open.laid.every(eye => lids(eye).every(l => forever(l.moves).length === 1)), 'they blink')
  assert.equal(new Set(open.laid.flatMap(eye => forever(lids(eye)[0].moves).map(m => m.options.duration))).size, 1, 'together')
  const shut = look('With my eyes closed')
  assert.ok(shut.laid.every(eye => lids(eye).every(l => forever(l.moves).length === 0 && l.moves.at(-1).options.delay > 0)))
  assert.equal(look('Red eyes').laid[0].className, 'wb-eye wb-red')
  for (const line of ['Stop and stare', 'She staring at me', "Hoes starin' again"]) {
    const { laid, cue, block } = look(line)
    assert.ok(laid.length === 2 && laid[0]._spot.x < laid[1]._spot.x, line)
    assert.ok(laid.every(eye => [eye._iris, ...lids(eye)].every(l => !forever(l.moves).length)), 'a stare never blinks nor glances away')
    assert.ok([...block.words.get(block.cues.indexOf(cue)), ...laid].every(l => l.moves.some(m => m.frames.at(-1).translate?.endsWith(' 35.2px'))), 'and comes closer, all of it together')
  }
  // Both look toward it, wherever it is; and straight ahead with none.
  open.block.pointer = { x: 900, y: 100 }
  open.block.gaze({ left: 0, top: 0, width: 400, height: 400 })
  const to = open.laid.map(eye => eye._iris.style.translate.split(' ').map(parseFloat))
  assert.ok(to.every(([x, y]) => x > 0 && y < 0), JSON.stringify(to))
  open.block.gaze(null)
  assert.ok(open.laid.every(eye => eye._iris.style.translate === ''))
})

test('chrome is polished metal the world goes by in; Google Chrome is not', () => {
  const brands = (line) => plain([...acts.brandsIn(line.split(' '))])
  assert.deepEqual(brands('They with my chrome'), [[3, 'chrome']])
  assert.deepEqual(brands('Chrome Hearts on my jeans'), [[0, 'chrome'], [1, 'chrome']])
  assert.deepEqual(brands('Hearts on my sleeve'), [])
  assert.deepEqual(brands('Look it up on Google Chrome'), [])
  const block = cutBlock('[0:01.00] <0:01.00>With <0:01.20>my <0:01.60>chrome<0:02.00>', 0.9, { flow: { kind: 'mirror', period: 190, tile: 'world' }, mask: 'm' })
  block.lens = actor()
  assert.equal(block.cues[2].look, 'chrome')
  block.reveal(2, true, 1.5)
  assert.ok(block.words.get(2).every(s => forever(s._flow.moves)[0].frames[1].transform === 'translateX(-190px)'), 'round once and it is where it began')
  later.length = 0
})

test('tears run down their word; they are not poured into it', () => {
  for (const word of ['tears', 'Teardrops,', "cryin'", 'cry-cry', 'cried', 'sobbing']) assert.deepEqual([acts.actOf(word), acts.liquidColorOf(word)], ['tears', undefined], word)
  assert.equal(actIn('This love tears me apart', 2), 'crack')
  assert.equal(actIn('She tears it up', 1), undefined)
  const block = cutBlock('[0:01.00] <0:01.00>All <0:01.20>my <0:01.60>tears<0:02.00>')
  block.lens = actor()
  assert.equal(block.cues[2].look, 'plain')
  block.reveal(2, true, 1.5)
  const of = kind => block.pageLayers.filter(l => l.className === kind), tears = of('wb-tear')
  assert.ok(tears.length >= 2 && of('wb-wet').length === tears.length)
  for (const tear of tears) {
    const frames = forever(tear.moves)[0].frames
    assert.ok(frames[0].opacity === 0 && frames.at(-1).opacity === 0 && frames.every((f, i) => !i || f.offset === undefined || f.offset > (frames[i - 1].offset ?? 0)))
    const down = frames.map(f => -parseFloat(/^translate3d\([^,]+, (-?[\d.]+)px/.exec(f.transform)[1]))
    assert.ok(down.every((y, i) => !i || y <= down[i - 1] + 1e-6) && down[0] - down.at(-1) > 2 * block.fontSize, 'only ever down, and well past its word')
  }
  for (const wet of of('wb-wet')) assert.ok(block.words.get(2).some(s => wet._final.startsWith(s._final)), 'on a piece of its letters')
  assert.ok(block.words.get(2).every(s => s.moves.some(m => m.options.duration === 760)), 'it heaves')
  later.length = 0
})

test('a joined-up word acts as the part that says what it is', () => {
  for (const [act, words] of Object.entries({
    frost: 'stone-cold cold-hearted', jewel: "diamond-watchin' Diamond-studded iced-out", cash: 'money-making twenty-dollar multi-million cash-cash', liquid: 'l-l-lean lean-time wa-wa-water',
    fast: 'high-speed fast-forward vroom-vroom', car: 'Rolls-Royce', crack: 'heart-broke break-up', night: 'late-night', smoke: 'chain-smoking', shot: 'semi-automatic mini-AK pew-pew', skid: 'sk-sk-skrrt', tears: 'cry-y-y',
  })) for (const word of words.split(' ')) assert.equal(acts.actsTogether([word]).get(0) ?? acts.actOf(word), act, word)
  for (const word of ['G-Money', 'hi-tec', 'one-night', 'semi-addict', 'drug-abusers', 'chain-reaction', 'low-key', 'rock-solid']) assert.equal(acts.actOf(word), undefined, word)
  assert.equal(acts.liquidColorOf('lean-time'), colors.LYRIC_COLORS.purple)
  assert.equal(actIn("She diamond watchin' me", 2), 'jewel')
  assert.ok(acts.isRapid('pew-pew') && !acts.isRapid('pew'))
  assert.deepEqual(plain(acts.crackOf('Heart-broken')), { after: 5, pieces: 2 })
})

test('stop, music, time, heaven, cameras and mirrors are told from the same words saying something else', () => {
  for (const [line, i, want] of [
    ['Stop it', 0, 'halt'], ["I can't stop", 2, undefined], ["Don't ever let it stop", 4, undefined], ["Don't cry, stop", 2, 'halt'], ['Ran the stop sign', 2, undefined], ['Til my heart stop', 3, undefined],
    ['Wait, what', 0, 'halt'], ["I can't wait", 2, undefined], ['She gon wait for me', 2, undefined], ['Hold up, hold on', 1, 'halt'], ['Hold up, hold on', 3, 'halt'], ['What is the hold up', 4, undefined], ['Hold on to me', 1, undefined],
    ['808 Mafia', 0, 'bass'], ['808s hit', 0, 'bass'], ['On the beat', 2, 'bass'], ['I beat it up', 1, undefined], ['Turn the bass up', 2, 'bass'], ['Play my guitar', 2, 'pluck'], ['No strings attached', 1, undefined],
    ['Hear me singing', 2, 'sing'], ["I can't sing", 2, undefined], ['My favorite song', 2, 'sing'], ['This my tune', 2, 'sing'], ["It'll tune you up", 1, undefined],
    ['Time will tell', 0, 'tick'], ['Every time I', 1, undefined], ['The last time', 2, undefined], ['All the time', 2, undefined], ['So many times', 2, undefined], ['Tick-tock', 0, 'tick'], ['Minute Maid', 0, undefined], ['Second chance', 0, undefined], ['Wait a second', 2, 'tick'],
    ['Pray to God', 2, 'holy'], ['On God', 1, undefined], ['Oh my God', 2, undefined], ['I swear to God', 3, undefined], ['God damn', 0, undefined], ['My angel', 1, 'holy'], ['Angel dust', 0, undefined], ['Spread my wings', 2, 'holy'], ['Lemon pepper wings', 2, undefined],
    ['Take a pic', 2, 'photo'], ['No photos', 1, undefined], ["Picture me rollin'", 0, undefined], ['In the mirror', 2, 'mirror'],
  ]) assert.equal(actIn(line, i), want, line + ' ' + i)
  const behind = line => [...acts.backdropsIn(line.split(' '))].map(([i, { kind }]) => [i, kind])
  assert.deepEqual(plain(behind('Angels in heaven')), [[0, 'heaven'], [2, 'heaven']])
  assert.deepEqual(plain([behind('Oh my God'), behind('Spread my wings')]), [[], []])
  assert.ok(scene.BACKDROPS.includes('heaven') && scene.BACKDROPS.at(-1) === 'dream')
})

test('"stop" stops everything dead until the next word, and it snaps back; not again at once', () => {
  assert.deepEqual(plain(blockOf([1, 4, 9].map(at => wordsAt(at, 'Now stop it')).join('\n')).cues.filter(c => c.act).map(c => !!c.full)), [true, false, true])
  const told = [], block = cutBlock(wordsAt(1, 'Now stop right there', 0.5))
  const rain = { effect: { getTiming: () => ({ iterations: Infinity }) }, rates: [], updatePlaybackRate(r) { this.rates.push(r) } }
  Object.assign(block, { lens: Object.assign(actor(), { getAnimations: () => [rain] }), tell: cue => told.push(cue), draggedUntil: 0, clock: { running: true }, isSeen: true, host: { clientWidth: 900, clientHeight: 500 } })
  Object.defineProperty(block, 'isRunning', { value: true })
  later.length = 0
  block.reveal(1, true, 1.45)
  assert.equal(block.cues[1].style.entrance, 'slam')
  for (let i = 0; i < 4; i++) later.splice(0).forEach(fn => fn())
  assert.ok(rain.rates.length === 3 && rain.rates[0] < 0.01 && rain.rates[1] > 1.5 && rain.rates[2] === 1, rain.rates.join())
  const paces = told.filter(c => c.kind === 'pace')
  assert.ok(paces[0].rate === 0 && Math.abs(paces[0].seconds - 0.44) < 0.01 && paces[1].rate > 1.5, JSON.stringify(paces))
  assert.ok(block.lens.moves.some(m => m.options.composite === 'add' && m.frames.some(f => f.filter === 'grayscale(1)')))
  assert.ok(told.at(-1).kind === 'slam' || told.some(c => c.kind === 'slam' && c.strength === 0.8))
})

test('bass goes with the low end, all of it as one; singing waves as high as he is loud', () => {
  const block = cutBlock(wordsAt(1, 'Hear the bass sing'), 2.5)
  Object.assign(block, { lens: actor(), shown: 3, lifted: 0, beat: { kick: 0 } })
  const at = i => block.words.get(i).map(s => s.style.translate ?? s.style.transform)
  block.sound(0, 0.03)
  assert.ok(at(2).every(t => /^-?0\.0px -?0\.0px 0\.0px$/.test(t)), at(2).join())
  block.beat.kick = 1
  block.sound(0, 0.03)
  assert.ok(new Set(at(2)).size === 1 && !/ 0\.0px$/.test(at(2)[0]), 'its strips together')
  const high = loud => { block.lifted = loud; return Math.max(...[...Array(40)].flatMap((_, i) => block.words.get(3).map(s => Math.abs(parseFloat(/translateY\((.+?)px/.exec(block.waved(s, 0.02 + 0.15 * loud, i / 6).transform)[1]))))) }
  assert.ok(high(1) > 5 * high(0))
  block.sound(1, 0.5)
  assert.ok(block.lifted > 0.9 && block.words.get(3).every(s => /^translateY\(.+ skewY\(.+rad\)$/.test(s.style.transform)))
  assert.ok(at(1).every(t => !/translateY/.test(t)), 'the others are left alone')
  // Unheard, they go as they might.
  const deaf = cutBlock(wordsAt(1, 'Hear the bass sing'))
  Object.assign(deaf, { lens: actor(), meter: null })
  for (const i of [0, 1, 2, 3]) deaf.reveal(i, true, deaf.cues[i].start - 0.05)
  assert.ok([2, 3].every(i => deaf.words.get(i).every(s => forever(s.moves).length === 1)))
  later.length = 0
})

test('a guitar is plucked over and over, its strings behind it; time ticks, once in a while all the way round', () => {
  const guitar = cutBlock(wordsAt(1, 'Play my guitar'))
  guitar.lens = actor()
  for (const i of [0, 1, 2]) guitar.reveal(i, true, guitar.cues[i].start - 0.05)
  assert.equal(guitar.pageLayers.filter(l => l.className === 'wb-string').length, 3)
  const swing = forever(guitar.words.get(2)[1].moves)[0].frames.map(f => parseFloat(/translateY\((.+?)px/.exec(f.transform)[1]))
  assert.ok(Math.abs(swing[1]) > 4 * Math.abs(swing[24]) && swing[1] * swing[2] < 0 && swing.at(-1) === 0, 'from side to side, dying away')

  assert.deepEqual(plain(blockOf([1, 9, 25].map(at => wordsAt(at, 'Time will tell')).join('\n')).cues.filter(c => c.act).map(c => !!c.full)), [true, false, true])
  const time = cutBlock(wordsAt(1, 'Time will tell'))
  time.lens = actor()
  const letters = time.words.get(0)
  assert.equal(letters.length, 4)
  time.reveal(0, true, 0.95)
  assert.ok(letters.every(s => s._nine.moves.length === 1 && s._nine.moves[0].frames.at(-1).rotate === '360deg'))
  const offsets = letters[0]._nine.moves[0].frames.map(f => f.offset)
  assert.ok(offsets.every((o, i) => !i || o >= offsets[i - 1]) && offsets.at(-1) === 1)
  const clock = time.pageLayers.find(l => l.className === 'wb-clock')
  assert.equal(forever(clock.children[0].moves)[0].options.easing, 'steps(60)')
  const again = cutBlock(`${wordsAt(1, 'Time will tell')}\n${wordsAt(9, 'Time will tell')}`)
  again.lens = actor()
  again.cut(again.cues[3].page, false)
  again.shown = 2
  again.reveal(3, true, 8.95)
  assert.ok(!again.pageLayers.some(l => l.className === 'wb-clock') && again.words.get(3).every(s => !s._nine && forever(s.moves).length === 1), 'only rocking')
  later.length = 0
})

test('a word is cut on whole pixels, and what is see-through is drawn thinner where its strips lie over each other', () => {
  // The browser rounds a strip's box, and its half: an even one is left as it is.
  for (const one of [1, 1.25, 1.5, 2]) {
    context.window.devicePixelRatio = one
    for (const [wide, piece] of [[300, 29], [97, 28.8], [512, 40], [60, 90]]) {
      const cuts = [...wordblock.cutsIn(wide, piece)], pixels = cuts.map((cut, i) => (cut - (cuts[i - 1] ?? 0)) * one)
      assert.equal(cuts.length, Math.ceil(wide / piece) - 1)
      assert.ok(pixels.every(p => Math.abs(p - Math.round(p)) < 1e-6 && Math.round(p) % 2 === 1), `${wide}/${piece} at ${one}: ${pixels}`)
      assert.ok(cuts.every((cut, i) => Math.abs(cut - (i + 1) * wide / (cuts.length + 1)) <= 1.01 / one), 'about even')
    }
  }
  context.window.devicePixelRatio = undefined
  // Half see-through, twice over: together what was drawn.
  const put = [], sheet = { canvas: { height: 2 }, getImageData: (x, y, w, h) => ({ data: Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => (i < 4 ? 255 : 128)) }), putImageData: (column, x) => put.push([x, ...column.data]) }
  wordblock.lap(sheet, [21], 1)
  assert.equal(put[0][0], 21)
  assert.equal(put[0][4], 255, 'solid stays solid')
  const thin = put[0][8] / 255
  assert.ok(Math.abs(1 - (1 - thin) ** 2 - 128 / 255) < 0.01)
})

test('a held word grows without its strips coming apart', () => {
  const block = blockOf(LRC, 1.4), s = strip()
  block.swell(s, 0, 2000)
  const out = s.moves[0].frames[1].transform, grown = Number(/ scale\(([\d.]+)\)/.exec(out)[1]), off = parseFloat(/translateZ\(([\d.]+)px\)$/.exec(out)[1])
  assert.ok(Math.abs(grown - 1.12 * (1 + off / block.radius)) < 1e-6)
})

test('with room round it the fisheye reaches out of its box, and nothing is faded at its sides', () => {
  const moves = room => { const block = blockOf(LRC); block.lens = actor(); block.room = room; block.soften(0, 100); return block.lens.moves.length }
  assert.deepEqual([moves(null), moves('frame'), moves('open')], [1, 1, 0])
  const block = blockOf(LRC), css = actor(), size = [1000, 700]
  Object.assign(block, { host: { style: css.style, getBoundingClientRect: () => ({ left: 300, right: 800, top: 120, bottom: 500, width: 500, height: 380 }) } })
  const spare = room => { context.window.innerWidth = size[0]; context.window.innerHeight = size[1]; block.room = room; block.stretch(); return plain(block.spare) }
  // As far each way, or its middle would move.
  assert.deepEqual(spare('frame'), { x: 200, y: 120 })
  assert.deepEqual([css.style['--wb-room-x'], css.style['--wb-room-y']], ['200px', '120px'])
  assert.deepEqual([spare('open'), spare(null)], [{ x: 0, y: 0 }, { x: 0, y: 0 }])
})

test('blades, magic, vampires and bites are told from the same words saying something else', () => {
  for (const [line, i, want] of [
    ['My razor blade', 1, 'blade'], ['My razor-blade', 1, 'blade'], ['Sharper than a dagger', 0, 'blade'], ['Sharper than a dagger', 3, 'blade'], ['Bring a knife', 2, 'blade'], ['Swing my machete', 2, 'blade'],
    ['Put a spell on me', 2, 'magic'], ['Did enough spells', 2, 'magic'], ['Spell it out', 0, undefined], ['I can spell', 2, undefined], ['How she spells that', 2, 'magic'], ['Abracadabra', 0, 'magic'], ['Hocus-pocus', 0, 'magic'],
    ['Magic trick', 0, 'magic'], ['Money like magic', 2, 'magic'], ["I ain't talking magic", 3, undefined], ['Ballin like Magic', 2, undefined], ['Magic City', 0, undefined], ['The Wizard of Oz', 1, 'magic'],
    ['I am a vampire', 3, 'fangs'], ['Dracula', 0, 'fangs'], ['Bites in her neck', 0, 'bite'], ['Got bit by one', 1, 'bite'], ['A little bit', 2, undefined], ['All bark no bite', 3, undefined], ["They don't bite", 2, undefined],
    ['Bite the dust', 0, undefined], ['Bite down', 0, undefined], ['Another bite of my style', 1, undefined], ['Grab a bite to eat', 2, undefined], ['Pointers bitin', 1, undefined],
    ['Sip that purp', 2, 'liquid'], ['Smoking purp with her', 1, 'smoke'], ['Purps on the beat', 0, undefined],
    ['Double R truck', 0, 'car'], ['Double R truck', 1, 'car'], ['Double-R, skrrt', 0, 'car'], ['That RR truck', 1, 'car'], ['Crash the Murciélago', 2, 'car'], ["In the Murciela'", 2, 'car'], ['Wrecked the GT-R', 2, 'car'], ['Matchin the Jag', 2, 'car'], ['In my G-Wagon', 2, 'car'], ['Make it purr', 2, 'purr'], ['Prr, prr', 0, undefined], ['Purr, prr', 1, 'purr'], ['Double cup', 0, undefined], ['Cha-ching', 0, 'till'], ['Ka-ching, yeah', 0, 'till'], ['Hong Kong ching', 2, undefined], ['She gon snort lines', 2, 'snort'], ["She be snortin' that white", 2, 'snort'], ["I don't sniff Sally", 2, undefined], ['Snort it, then I overdose', 0, undefined], ["I can't help but to stop and stare", 5, 'halt'], ["I can't help but to stop and stare", 7, 'eyes'], ["I can't stop", 2, undefined], ["Can't nobody stop me", 2, undefined], ['Swervin in a Masi', 3, 'car'], ["Swervin' in a Mazi'", 3, 'car'], ['He fake and he phony', 4, 'phony'], ['Sorrows symphonies', 1, undefined], ['Pick up the phone', 3, 'phone'], ["I'm a rockstar", 2, 'rock'], ["That's a rock star", 2, 'rock'], ["That's a rock star", 3, 'rock'], ['You wear Rockstar denim', 2, undefined], ['Rock my chain', 0, undefined], ['R and B', 0, undefined],
    ['My Motorola', 1, 'phone'], ['Got an iPhone', 2, 'phone'], ['A Moto phone', 1, 'phone'], ['Super moto wheels', 1, undefined],
  ]) assert.equal(actIn(line, i), want, line + ' ' + i)
})

test('purp is poured as purple is, and only smokes where he smokes it, purple still', () => {
  const of = line => { const c = blockOf(wordsAt(1, line)).cues.find(c => /purp/i.test(c.text)); return [c.act, c.look, c.color] }
  assert.deepEqual(of('Pour that purp'), ['liquid', 'liquid', colors.LYRIC_COLORS.purple])
  assert.deepEqual(of('Used to smoke purp'), ['smoke', 'plain', colors.LYRIC_COLORS.purple])
  assert.deepEqual(of('Purps on the beat').slice(0, 2), [undefined, 'plain'])
})

test('no blade cuts a line about someone hurting themselves, nor one beside it', () => {
  assert.deepEqual(plain(acts.quietLines(['Got a razor blade', 'He cut himself', 'My knife', 'On the road', 'My knife', 'Nice day'])), [true, true, true, false, false, false])
  assert.deepEqual(plain(acts.quietLines(['A blade to my wrist', 'Ice on my wrist'])), [true, false])
  const cue = lines => blockOf(lines.map((line, i) => wordsAt(1 + 4 * i, line)).join('\n')).cues.find(c => c.text === 'blade')
  assert.deepEqual([cue(['My blade']).act, cue(['My blade']).look], ['blade', 'blade'])
  const plainly = cue(['My blade', 'Slit it'])
  assert.deepEqual([plainly.act, plainly.look], [undefined, 'plain'])
})

test('a blade cuts its word in two; a spell has sparks round it; fangs hang from a vampire, and a bite bleeds', () => {
  const show = (line, animated = true) => { const b = cutBlock(wordsAt(1, line)); Object.assign(b, { lens: actor(), flashed: 0, host: { clientWidth: 900, clientHeight: 500 } }); b.cues.forEach((c, i) => b.reveal(i, animated, animated ? c.start - 0.05 : null)); return b }
  const count = (b, kind) => b.pageLayers.filter(l => l.className === kind).length, pinned = (b, kind) => b.words.get(1).flatMap(s => s.children.filter(c => c.className === kind))
  const cut = show('My blade'), strips = cut.words.get(1)
  assert.equal(count(cut, 'wb-slash'), 1)
  for (const { _solid: solid, _bits: [over, under] } of strips) {
    assert.equal(solid.moves.at(-1).frames.at(-1).opacity, 0)
    assert.ok(over._to.x === -under._to.x && over._to.y === -under._to.y && over._to.y < 0, 'apart along the cut')
    assert.ok(over.moves[0].options.delay >= solid.moves.at(-1).options.delay, 'no sooner than it is cut')
  }
  const still = show('My blade', false)
  assert.ok(still.words.get(1).every(s => s._solid.style.opacity === '0' && s._bits.every(b => b.style.opacity === '1' && b.style.translate)) && !count(still, 'wb-slash'))

  const spell = show('My magic'), motes = spell.pageLayers.filter(l => l.className === 'wb-mote')
  assert.ok(motes.length >= 4 && spell.cues[1].look === 'magic')
  const deep = forever(motes[0].moves)[0].frames.map(f => parseFloat(f.transform.split(',')[2])), face = deep.reduce((a, b) => a + b) / deep.length
  assert.ok(Math.min(...deep) < face - 5 && Math.max(...deep) > face + 5, 'behind it and before it')

  const fangs = show('My vampire')
  assert.equal(pinned(fangs, 'wb-fang').length, 2)
  assert.equal(count(fangs, 'wb-tear'), 1)
  const bite = show('She bites')
  assert.deepEqual([pinned(bite, 'wb-hole').length, pinned(bite, 'wb-gore').length, count(bite, 'wb-bites'), count(bite, 'wb-tear')], [2, 2, 2, 2])
  assert.equal(count(show('She bites', false), 'wb-bites'), 0)
  later.length = 0
})

test('noise goes on across its edges and stays within 0 and 1', () => {
  const field = noise.clouds(32, 4, 3), step = (a, b) => Math.abs(field[a] - field[b])
  assert.ok(field.every(v => v >= 0 && v <= 1) && Math.max(...field) - Math.min(...field) > 0.2)
  let inside = 0, over = 0
  for (let i = 0; i < 32; i++) for (let j = 0; j < 31; j++) inside = Math.max(inside, step(i * 32 + j, i * 32 + j + 1), step(j * 32 + i, (j + 1) * 32 + i))
  for (let i = 0; i < 32; i++) over = Math.max(over, step(i * 32 + 31, i * 32), step(31 * 32 + i, i))
  assert.ok(over < 1.5 * inside, `${over} at the edge, ${inside} within`)
})

test('boobs bounce: the two o\'s more than the rest, the second a beat behind, each with a nipple, and never a booby trap', () => {
  assert.deepEqual([actIn('Look at them boobs', 3), actIn('Nice boobies', 1), actIn('Set a booby trap', 2)], ['jiggle', 'jiggle', undefined])
  assert.deepEqual([actIn('Big titty', 1), actIn('Titties out', 0), actIn('Show your tits', 2), actIn('Tit for tat', 0), actIn('Titanic', 0)], ['jiggle', 'jiggle', 'jiggle', undefined, undefined])
  assert.deepEqual(plain(['boobs', 'Titty', 'titties', 'tits'].map(w => acts.bouncersOf(w))), [[1, 2], [2, 3], [2, 3], [0, 2]])
  const block = cutBlock(wordsAt(1, 'Look at them boobs')), i = block.cues.findIndex(c => c.act === 'jiggle')
  block.reveal(i, true, block.cues[i].start - 0.05)
  const strips = block.words.get(i), moves = strips.map(s => forever(s.moves)[0])
  assert.ok(moves.every(m => m && m.frames[0].transform === m.frames.at(-1).transform), 'it starts over without a jump')
  const downs = m => m.frames.map(f => Number(/^translateY\((-?[\d.]+)px\)/.exec(f.transform)[1]))
  const most = m => Math.max(...downs(m).map(Math.abs)), peak = m => downs(m).findIndex(d => Math.abs(d) === most(m))
  const nipples = strips.map(s => s.children.filter(c => c.className === 'wb-nipple'))
  assert.equal(nipples.flat().length, 2, 'one on each o')
  const on = nipples.flatMap((n, j) => (n.length ? [j] : []))
  assert.ok(on.every(j => most(moves[j]) > 2 * most(moves.at(-1))), 'the o\'s bounce more than the s')
  if (on.length === 2) assert.ok(peak(moves[on[1]]) >= peak(moves[on[0]]), 'the second o a beat behind')
})

test('the i of dick and penis is drawn as one, and the k of cock, but not a gun\'s', () => {
  const drawn = line => { const b = cutBlock(wordsAt(1, line)), i = b.cues.findIndex(c => c.act === 'stiff'); if (i < 0) return []; b.reveal(i, true, b.cues[i].start - 0.05); return b.words.get(i).flatMap(s => s.children.filter(c => c.className === 'wb-member')) }
  const [member, ...more] = drawn('Suck my dick')
  assert.ok(member && !more.length, 'one, over the i')
  assert.deepEqual(member.children.map(c => c.className), ['wb-ball', 'wb-ball', 'wb-shaft', 'wb-tip'])
  assert.deepEqual([drawn('My penis').length, drawn('My cock').length, drawn('Cock it').length], [1, 1, 0])
})

test('a purr goes on for as long as the word is up', () => {
  const block = cutBlock(wordsAt(1, 'Make it purr'))
  block.reveal(2, true, 1.5)
  const moves = block.words.get(2).map(s => forever(s.moves))
  assert.ok(moves.every(m => m.length && m.every(({ frames }) => frames[0].translate === frames.at(-1).translate)), 'it starts over without a jump')
  const late = moves.map(m => Math.max(...m.map(({ options }) => options.delay ?? 0)))
  assert.ok(late[1] > late[0], 'it runs through the word')
})

test('phrases built the same way are told from ordinary sentences, whether by the line or by the comma', () => {
  const runs = phrases => plain(lists.patternsIn(phrases.map(p => p.split(' '))))
  assert.deepEqual(runs(["Money, I'ma make", "Hearts, I'ma break", "And attention, I'ma take"]),
    [{ from: 0, to: 3, frames: [[false, true, false], [false, true, false], [false, false, true, false]], leads: [0, 0, 1] }])
  assert.deepEqual(runs(['Something else entirely', 'Talking that lean talk', "Talkin' that perc talk", "Talkin' that bean talk", 'And then I left her']).map(r => [r.from, r.to, r.frames[0]]), [[1, 4, [true, true, false, true]]])
  for (const [why, phrases] of [
    ['only two', ["Money I'ma make", "Hearts I'ma break"]], ['the same thing again', ['I need it', 'I need it', 'I need it']], ['the same but for a sound', ['She a rebel, yeah', 'She a rebel, uh', 'She a rebel, huh']],
    ['nothing in common', ['I was all alone', 'You came to me', 'Now we fly away']], ['only a little word', ['I went back home', 'I called her phone', 'I feel so gone']], ['nothing but sounds', ['Oh, oh, yeah', 'Woah, oh, yeah', 'Ayy, oh, yeah']],
  ]) assert.deepEqual(runs(phrases), [], why)
  assert.equal(lists.patternsIn([['new', 'clothes'], ['new', 'shoes'], ['new', 'cars']], at => at === 2).length, 0, 'not across a break')
})

test('phrases built the same way share a block, a row each, what stays the same right under itself', () => {
  const block = blockOf([[1, "Money, I'ma make"], [2.5, "Hearts, I'ma break"], [4, "And attention, I'ma take"], [8, 'Something else now']].map(([at, line]) => wordsAt(at, line)).join('\n')), cues = block.cues, ten = cues.slice(0, 10)
  assert.deepEqual(plain(ten.map(c => [c.page, c.row])), [0, 0, 0, 1, 1, 1, 2, 2, 2, 2].map(row => [ten[0].page, row]))
  assert.ok(cues.slice(10).every(c => c.page > ten[0].page && !c.alike), 'what comes after has a block of its own')
  const same = ten.filter(c => c.alike.same)
  assert.deepEqual(plain(same.map(c => c.row)), [0, 1, 2])
  assert.ok(same.every(c => Math.abs(c.x - same[0].x) < 0.01), 'in one column')
  assert.deepEqual(plain(same.map(c => c.style.entrance)), ['rise', 'carry', 'carry'])
  assert.deepEqual([2, 5, 9].map(i => ten[i].style.entrance), ['slam', 'slam', 'slam'])
  assert.ok(ten[6].shrink < ten[7].shrink, '"and" is small')
  assert.ok(ten.every(c => c.x > -1 && c.x < block.width + 1), 'none starts out of the block')
  const apart = blockOf([[1, "Money, I'ma make"], [12, "Hearts, I'ma break"], [24, "And attention, I'ma take"]].map(([at, line]) => wordsAt(at, line)).join('\n'))
  assert.ok(apart.cues.every(c => !c.alike), 'said far apart, they are lines like any others')
})

test('a till rings: its drawer springs out, coins fly and fall; an adlib rings small', () => {
  const block = cutBlock(wordsAt(1, 'Cha-ching baby'))
  block.reveal(0, true, 0.95)
  assert.equal(block.cues[0].act, 'till')
  const coins = block.pageLayers.filter(l => l.className === 'wb-coin')
  assert.equal(coins.length, 9)
  for (const coin of coins) {
    const [move] = coin.moves, high = move.frames.map(f => parseFloat(f.transform.split(',')[1]))
    assert.ok(Math.min(...high) < -30 && high.at(-1) > 60, 'up, and down past where it began')
    assert.equal(move.frames.at(-1).opacity, 0)
  }
  const late = cutBlock(wordsAt(1, 'Cha-ching baby'), 1.2)
  late.reveal(0, false, 1.2)
  assert.ok(late.pageLayers.every(l => l.className !== 'wb-coin'), 'one gone to in the middle has rung already')
  const word = actor()
  WordBlock.prototype.actOut.call(block, word, 'Cha-ching', 'till', 0, false)
  assert.equal(word.children.filter(c => c.className === 'wb-coin').length, 5)
})

test('letters that only look like ours are read as ours, and marks that do not show are dropped', () => {
  assert.deepEqual(['P\u0435rcs,', 'ho\u200bes', '\u0410lone', '\u0430', 'Percs', 'na\u00efve'].map(timing.mended), ['Percs,', 'hoes', 'Alone', 'a', 'Percs', 'na\u00efve'])
  assert.equal(timing.mended('\u043b\u044e\u0431\u043e\u0432\u044c'), '\u043b\u044e\u0431\u043e\u0432\u044c', 'another alphabet is left alone')
  const cues = blockOf("[0:01.00] Xan' with the P\u0435rcs").cues
  assert.deepEqual([cues[0].act, cues[3].act, cues[3].text], ['pill', 'pill', 'Percs'])
})

test('a line of powder goes up from the first letter to the last, once', () => {
  const show = animated => { const b = cutBlock(wordsAt(1, 'She snorted lines'), animated ? 0.9 : 4); b.reveal(1, animated, animated ? 1.2 : 4); return { b, strips: b.words.get(1) } }
  const { b, strips } = show(true), gone = strips.map(s => s._powder.moves[0])
  assert.ok(gone.every(m => m.frames[0].opacity === 1 && m.frames.at(-1).opacity === 0))
  assert.ok(gone.every((m, i) => !i || m.options.delay > gone[i - 1].options.delay), 'along the line')
  const grains = b.pageLayers.filter(l => l.className === 'wb-grain')
  assert.ok(grains.length === 3 * strips.length && grains.every(g => g.moves.length === 1 && g.moves[0].frames.at(-1).opacity === 0))
  const late = show(false)
  assert.ok(late.strips.every(s => s._powder.style.opacity === '0') && !late.b.pageLayers.some(l => l.className === 'wb-grain'), 'gone to later, it is gone')
})

test('a country is told from the same word saying something else', () => {
  const lands = line => plain(line.split(' ').map((_, i, words) => (acts.actsTogether(words).get(i) === 'nation' ? acts.brandsIn(words).get(i) : null)))
  assert.deepEqual(lands('American, English, Spanish, Chinese and Russian'), ['usa', 'britain', 'spain', 'china', null, 'russia'])
  assert.deepEqual(lands('From Puerto Rico to London'), [null, 'puertorico', 'puertorico', null, 'britain'])
  for (const line of ['She love to French kiss', 'Like American Idol', 'Shoot like American Sniper', 'We look Chinese', 'Fine China', 'Russian roulette, okay', 'Playing roulette like a Russian', 'Cuban link']) assert.ok(lands(line).every(land => land === null), line)
  assert.deepEqual(['Spanish,', 'chinese', 'Russian', 'English'].map(word => nations.calledThere(word)), ['Español', '中文', 'Русский', undefined])
})

const upTo = (line, now = null, at = 1) => { const b = cutBlock(wordsAt(at, line)); Object.assign(b, { lens: actor(), flashed: 0, host: { clientWidth: 900, clientHeight: 500 } }); b.cues.forEach((c, i) => b.reveal(i, now == null, now ?? c.start - 0.05)); return b }
const laid = (b, kind) => b.pageLayers.filter(l => l.className === kind)

test('languages turn a globe behind the block, one for all of them, and are put up as they are called there first', () => {
  const turned = [], real = globe.Globe.prototype.turn
  globe.Globe.prototype.turn = function (lon, ms) { turned.push([lon, ms > 0]) }
  try {
    const b = upTo('Spanish, Chinese, Russian cash'), [spain, china, russia] = ['spain', 'china', 'russia'].map(land => nations.FLAGS[land].nation.at[1])
    assert.equal(laid(b, 'wb-globe').length, 1)
    assert.deepEqual(turned, [[spain, true], [china, true], [russia, true]])
    assert.equal(b.facing, russia)
    // It stands behind every strip there is.
    const deep = l => Number(/translate3d\([^,]+, [^,]+, ([^,p]+)px/.exec(l._final)[1])
    assert.ok(b.pageLayers.filter(l => l.className === 'wb-strip').every(l => deep(l) > deep(laid(b, 'wb-globe')[0])))
    const boards = laid(b, 'wb-strip wb-there')
    assert.ok(boards.length >= 3 && boards.every(s => s.style.opacity === '0'), 'gone once it has turned over')
    for (const strip of b.words.get(0)) assert.ok(strip.moves.some(m => /rotateX\(88deg\)/.test(m.frames[0].transform ?? '') && m.frames[0].opacity === 0 && m.options.fill === 'backwards'), 'unseen until then')
    assert.deepEqual(laid(b, 'wb-sign').map(s => s.textContent).filter((sign, i, all) => all.indexOf(sign) === i), ['€', '¥', '₽'])
    assert.equal(laid(upTo('Speaking Spanish'), 'wb-sign').length, 0, 'only where it is about money')
    turned.length = 0
    const late = upTo('Spanish, Chinese, Russian cash', 9)
    assert.deepEqual(turned.map(([, moves]) => moves), [false, false, false], 'gone to later, it is just there')
    assert.ok(laid(late, 'wb-globe').length === 1 && !laid(late, 'wb-strip wb-there').length)
  } finally { globe.Globe.prototype.turn = real }
  const b = blockOf(`${wordsAt(1, 'Like a Russian')}\n${wordsAt(4, 'Like a Russian')}\n${wordsAt(30, 'Like a Russian')}`)
  assert.deepEqual(plain(b.cues.filter(c => c.act === 'nation').map(c => !!c.full)), [true, false, true], 'not again at once')
  calm = true
  try { const still = upTo('In Spanish'); assert.ok(!laid(still, 'wb-globe').length && still.cues[1].look === 'spain') } finally { calm = false }
})

test('a cigarette burns down to ash from its far end, and smokes', () => {
  const b = upTo('Smoking cigarettes'), strips = b.words.get(1)
  assert.deepEqual([b.cues[1].act, b.cues[1].look], ['cig', 'cig'])
  assert.deepEqual([laid(b, 'wb-wisps').length, laid(b, 'wb-coalglow').length], [1, 1])
  assert.ok(laid(b, 'wb-ashes').length > 3)
  const right = shape => Math.max(...[...shape.matchAll(/(-?[\d.]+)px /g)].map(m => Number(m[1])))
  for (const [n, strip] of strips.entries()) {
    const [paper, , coal] = strip._bits, burning = paper.moves.find(m => m.options.duration === coal.moves.find(c => c.frames[0].clipPath).options.duration)
    const reach = burning.frames.map(f => right(f.clipPath))
    reach.forEach((x, i) => assert.ok(!i || x <= reach[i - 1], 'it never grows back'))
    if (n === strips.length - 1) assert.equal(reach.at(-1), 0, 'the far end is ash')
    if (n === 0) assert.ok(reach.at(-1) > 0, 'where it is held is not')
  }
  const late = upTo('Smoking cigarettes', 9)
  assert.equal(right(late.words.get(1).at(-1)._bits[0].style.clipPath), 0)
  assert.equal(laid(late, 'wb-ashes').length, 0)
  assert.deepEqual(plain(['cig', "cig'", 'cigs', 'Loosie'].map(word => acts.actsTogether([word]).get(0))), ['cig', 'cig', 'cig', 'cig'])
  assert.equal(acts.actsTogether(['loosely']).get(0), undefined)
})

test('Cupid shoots an arrow, and where he is said to it is that word it hits; not in a line about suicide', () => {
  const arrows = line => laid(upTo(line), 'wb-arrow').map(l => l._seed)
  assert.deepEqual(arrows('Waiting on Cupid'), [2, 2], 'one arrow, in front and behind')
  assert.deepEqual(arrows('Cupid shot me'), [1, 1])
  const does = line => plain(line.split(' ').map((_, i, words) => acts.actsTogether(words).get(i) ?? null))
  assert.deepEqual(does('Cupid likes to shoot'), ['cupid', null, null, 'cupid'])
  assert.deepEqual(does('Cupid shot me with a Kel-Tec'), ['cupid', 'cupid', null, null, null, 'shot'])
  assert.equal(does('He shot him')[1], 'shot')
  assert.ok(blockOf(wordsAt(1, 'Tell Cupid shoot himself, suicide')).cues.every(c => !c.act))
})

test('a phony word lands as gold, which comes off it in flakes; gone to later, it has come off', () => {
  const show = animated => { const b = cutBlock(wordsAt(1, 'He phony'), animated ? 0.9 : 4); b.reveal(1, animated, animated ? 1.2 : 4); return b.words.get(1) }
  const flakes = show(true).flatMap(s => s._bits), off = flakes.filter(f => f._to.y)
  assert.ok(flakes.length >= 4 && off.length > flakes.length / 2)
  for (const flake of flakes) assert.equal(flake.moves.length, flake._to.y ? 1 : 0, 'a few hold on')
  for (const flake of off) {
    const [{ frames, options }] = flake.moves
    assert.ok(frames[0].opacity === 1 && frames.at(-1).opacity === 0)
    assert.ok(options.delay >= 380, 'it is gold for a moment first')
  }
  const late = show(false).flatMap(s => s._bits)
  assert.ok(late.every(f => (f._to.y ? f.style.opacity === '0' : f.style.opacity !== '0') && !f.moves.length))
})

test('a rock star has a guitar and the lights of a stage behind, once in a while; written in two it is behind both', () => {
  const show = (line, i, from) => { const b = cutBlock(wordsAt(1, line)); if (from != null) b.cues.forEach(c => { c.full = from }); b.reveal(i, true, b.cues[i].start - 0.05); return b }
  const kinds = b => b.pageLayers.map(l => l.className).filter(c => /spot|guitar/.test(c))
  const one = show("I'm a rockstar", 2)
  assert.equal(one.cues[2].act, 'rock')
  assert.deepEqual(kinds(one), ['wb-spot', 'wb-spot', 'wb-spot', 'wb-guitar'])
  assert.deepEqual(kinds(show("I'm a rockstar", 2, false)), [], 'the next time soon after, only the chord')
  const two = show('Rock star life', 0), guitar = two.pageLayers.find(l => l.className === 'wb-guitar'), alone = show('Rockstar life', 0).pageLayers.find(l => l.className === 'wb-guitar')
  assert.ok(two.cues[1].act === 'rock' && !two.cues[1].full, 'one guitar for the two words')
  assert.ok(guitar._spot.x > two.cues[0].x - two.width / 2 && alone)
  for (const strip of one.words.get(2)) {
    const jolt = strip.moves.filter(m => m.options.duration === 760)
    assert.equal(jolt.length, 1)
    assert.equal(jolt[0].frames.at(-1).translate, '0px 0.00px', 'and it settles')
  }
})

test('heaven has a halo, feathers and its light; a camera flashes and prints the word; a mirror shows the block again', () => {
  const kinds = b => [...new Set(b.pageLayers.map(l => l.className).filter(c => c !== 'wb-strip'))]
  const show = (line, at = 1) => { const b = cutBlock(wordsAt(at, line)); Object.assign(b, { lens: actor(), flashed: 0, host: { clientWidth: 900, clientHeight: 500 } }); b.cues.forEach((c, i) => b.reveal(i, true, c.start - 0.05)); return b }
  const angel = show('My angel')
  assert.deepEqual(kinds(angel).sort(), ['wb-feather', 'wb-halo'])
  assert.equal(angel.cues[1].backdrop.kind, 'heaven')
  assert.ok(angel.pageLayers.find(l => l.className === 'wb-halo').moves.some(m => m.frames.some(f => /^0px -/.test(f.translate ?? ''))), 'it floats with the word')
  assert.deepEqual(kinds(show('My wings')), ['wb-feather'])

  const photo = show('My picture')
  assert.deepEqual(kinds(photo).sort(), ['wb-glare', 'wb-photo'])
  const card = photo.pageLayers.find(l => l.className === 'wb-photo')
  const turn = card.moves.find(m => m.frames.at(-1).rotate).frames.at(-1)
  assert.ok(photo.words.get(1).every(s => s.moves.some(m => m.frames.at(-1).rotate === turn.rotate && m.frames.at(-1).translate === turn.translate)), 'the word askew with its paper')
  assert.ok(photo.words.get(1).every(s => depthOf(s) > depthOf(card)), 'and in front of it')
  // Never two flashes in a row.
  assert.deepEqual(plain(blockOf([1, 3, 8].map(at => wordsAt(at, 'My picture')).join('\n')).cues.filter(c => c.act).map(c => !!c.full)), [true, false, true])
  const afresh = cutBlock(wordsAt(1, 'My picture'))
  Object.assign(afresh, { lens: actor(), flashed: 0 })
  afresh.reveal(1, false)
  assert.ok(!kinds(afresh).includes('wb-glare') && afresh.words.get(1)[0].style.rotate)
  // What's laid in the block is unseen until it's shown, also when nothing brings it in.
  assert.equal(afresh.pageLayers.find(l => l.className === 'wb-photo').style.opacity, '1')
  const above = cutBlock(wordsAt(1, 'My angel'))
  above.lens = actor()
  above.reveal(1, false)
  assert.ok(parseFloat(above.pageLayers.find(l => l.className === 'wb-halo').style.opacity) > 0)
  const strung = cutBlock(wordsAt(1, 'My guitar'))
  strung.lens = actor()
  strung.reveal(1, false)
  assert.ok(strung.pageLayers.filter(l => l.className === 'wb-string').every(l => parseFloat(l.style.opacity) > 0))

  const mirror = show('My mirror')
  assert.equal(mirror.cues[1].look, 'chrome')
  assert.match(mirror.lens.style['-webkit-box-reflect'], /^below -\d/)
  const glass = mirror.glass
  WordBlock.prototype.release.call(mirror, null)
  assert.ok(mirror.glass === null && glass.playState === 'idle' && !('-webkit-box-reflect' in mirror.lens.style), 'gone with its block')
  light = true
  try { assert.deepEqual([show('My angel'), show('My picture'), show('My mirror')].map(b => [kinds(b), b.glass ?? null]), [[[], null], [[], null], [[], null]]) } finally { light = false }
  later.length = 0
})

// ---- the lens the song chooses, the layouts, and fewer words acting (compose.ts) ----

/** `lrc` set as it's shown: composed in the box the test's type has. */
const composed = (lrc, more = {}) => {
  const block = Object.assign(blockOf(lrc), { cap: 40, pitch: 64, blockHeight: 256, ...more })
  const box = { width: block.width, height: 256, pitch: 64, cap: 40, wide: type.measure, slight: text => ['a', 'the', 'i', 'my', 'to'].includes(text.toLowerCase()), random: seed => { let n = seed + 1; const next = () => (n = (n * 48271) % 2147483647) / 2147483647; next(); next(); return next } }
  return { block, box, layouts: compose.compose(block.cues, box) }
}

test('on Auto the lens is flat where the song is quiet and round where it is loud; Off never bulges, Full always does', () => {
  const block = blockOf(LRC)
  // How much of its width the last letter of a full row keeps, as it's seen.
  const kept = (roundness, mood) => {
    Object.assign(block, { roundness, mood })
    const r = block.radius, seen = x => { const a = x / r; return r * Math.sin(a) * block.eye / (block.eye + r * (1 - Math.cos(a))) }, end = block.width / 2
    return (seen(end) - seen(end - 0.01)) / 0.01
  }
  assert.ok(kept('auto', 'quiet') > 0.95)
  assert.ok(kept('auto', 'even') > 0.65 && kept('auto', 'even') < 0.95)
  assert.ok(kept('auto', 'loud') < 0.35)
  for (const mood of ['loud', 'even', 'quiet']) {
    assert.ok(kept('off', mood) > 0.95, `off ${mood}`)
    assert.ok(kept('full', mood) < 0.5, `full ${mood}`)
  }
  // A row's as wide as the box leaves room for, whatever the lens: 440 is what the stage is made for, adlibs and all.
  for (const roundness of ['auto', 'off', 'full']) for (const mood of ['loud', 'even', 'quiet']) {
    Object.assign(block, { roundness, mood })
    const r = block.radius, a = block.width / 2 / r
    assert.ok(2 * 1.15 * block.shape.size * r * Math.sin(a) * block.eye / (block.eye + r * (1 - Math.cos(a))) < 350, `${roundness} ${mood}`)
  }
})

test('a drop swells a flat block out into the lens: every word is carried there, and those to come wait there', () => {
  const swollen = (more = {}, lrc = '[0:01.00] <0:01.00>All <0:01.20>of <0:01.60>us<0:03.60>') => {
    const block = Object.assign(blockOf(lrc, 1.3), { roundness: 'auto', mood: 'quiet', page: 0, shown: 1, ...more })
    block.pageLayers = [0, 1, 2].map(seed => actor({ _seed: seed, _spot: { x: 60 * seed + 40, y: 0 }, _word: { x: 0, y: 0 } }))
    const flat = block.pageLayers.map(s => (s._final = block.bulge(s._spot)))
    block.swellOut()
    return { block, flat, strips: block.pageLayers }
  }
  const { block, flat, strips } = swollen()
  assert.equal(block.mood, 'loud')
  strips.forEach((s, i) => {
    assert.equal(s._final, block.bulge(s._spot))
    assert.notEqual(s._final, flat[i])
    assert.equal(s.style.transform, s._final)
  })
  assert.deepEqual(strips.map(s => s.moves.length), [1, 1, 0])
  assert.deepEqual([strips[0].moves[0].frames[0].transform, strips[0].moves[0].frames[1].transform], [flat[0], strips[0]._final])
  // A word still coming in as it drops mustn't fall back to where it was going.
  assert.equal(strips[0].moves[0].options.fill, 'both')
  // Asked to stay as it is, round already, or with a word acting something out, it isn't touched.
  for (const more of [{ roundness: 'off' }, { roundness: 'full' }, { mood: 'loud' }]) assert.ok(swollen(more).strips.every((s, i, all) => !s.moves.length), JSON.stringify(more))
  assert.ok(swollen({}, '[0:01.00] <0:01.00>The <0:01.20>fire <0:01.60>burns<0:03.60>').strips.every(s => !s.moves.length))
})

test('the blocks of a song are laid out differently, and a hook the same each time', () => {
  const lines = ['Baby please forgive', 'Nobody told me about tomorrow', 'Waiting by the window', 'Stay with me', 'Remember every summer morning', 'Leaving on a Sunday']
  const lrc = [...lines, ...lines, ...lines].map((line, i) => `[${Math.floor(i * 6 / 60)}:${String(i * 6 % 60).padStart(2, '0')}.00] ${line}`).join('\n')
  const { block, layouts } = composed(lrc)
  assert.ok(new Set(layouts).size >= 3, layouts.join())
  const pages = [...new Set(block.cues.map(c => c.page))], third = pages.length / 3
  assert.equal(third % 1, 0)
  assert.deepEqual(plain(layouts.slice(0, third)), plain(layouts.slice(third, 2 * third)))
  assert.deepEqual(plain(composed(lrc).layouts), plain(layouts))
})

test('however a block is laid out its rows stay in the box, clear of each other and in the order they are sung', () => {
  const words = ['love', 'the', 'forever', 'I', 'tomorrow', 'gone', 'my', 'something', 'stay', 'go', 'yesterday', 'a']
  const seen = new Set()
  for (let n = 0; n < 240; n++) {
    const line = Array.from({ length: 1 + n % 7 }, (_, i) => words[(n * 5 + i * (1 + n % 11)) % words.length]).join(' ')
    const { block, layouts } = composed(`[0:0${1 + n % 8}.${String(n % 100).padStart(2, '0')}] ${line}`, {})
    layouts.forEach(way => seen.add(way))
    for (const page of new Set(block.cues.map(c => c.page))) {
      const own = block.cues.filter(c => c.page === page)
      for (const c of own) assert.ok(c.x >= -0.01 && c.x + type.measure(c.text) * c.shrink <= block.width + 0.01, `${line}: ${c.text}`)
      own.slice(1).forEach((c, i) => {
        const was = own[i]
        if (c.row === was.row) assert.ok(c.x >= was.x + type.measure(was.text) * was.shrink, line)
        else assert.ok(c.row === was.row + 1 && block.footOf(c) + block.cap * c.shrink <= block.footOf(was) + 0.01, line)
      })
      assert.ok(own.every(c => block.footOf(c) >= 0 && block.footOf(c) + block.cap * c.shrink <= 256), line)
    }
  }
  assert.deepEqual([...seen].sort(), ['fit', 'hero', 'left', 'right', 'solo', 'stack'])
})

test('a hero is the word he holds, or a long last one: it alone slams, in the other of the two colors', () => {
  const heroes = (lrc, times = 60) => Array.from({ length: times }, (_, i) => composed(lrc(i))).filter(({ layouts }) => layouts[0] === 'hero').map(({ block }) => block.cues.filter(c => c.page === block.cues[0].page))
  const at = i => `0:${String(1 + i % 50).padStart(2, '0')}`
  const last = heroes(i => `[${at(i)}.${String(i).padStart(2, '0')}] Baby you are mine`)
  assert.ok(last.length > 3)
  for (const own of last) {
    const [hero, ...more] = [...own].sort((a, b) => b.shrink - a.shrink)
    assert.equal(hero.text, 'mine')
    assert.ok(hero.shrink >= 1.25 && more.every(c => c.shrink < 0.7))
    assert.deepEqual(plain(own.filter(c => c.style.entrance === 'slam').map(c => c.text)), ['mine'])
    assert.ok(more.every(c => c.style.accent !== hero.style.accent))
  }
  const held = heroes(i => { const s = 1 + i % 50, t = (d) => `0:${String(s + Math.floor(d)).padStart(2, '0')}.${String(Math.round(d % 1 * 100)).padStart(2, '0')}`; return `[${t(0)}] <${t(0)}>I <${t(0.2)}>need <${t(2.4)}>you <${t(2.6)}>here<${t(2.9)}>` })
  assert.ok(held.length > 3)
  assert.ok(held.every(own => own.reduce((a, b) => (b.shrink > a.shrink ? b : a)).text === 'need'))
})

test('lists, words said over and over, and lines said again at once keep the layout they were set in', () => {
  for (const lrc of ['[0:01.00] Percs, Xans, lean', '[0:01.00] Fast, fast, fast', '[0:01.00] Take me home\n[0:02.00] Take me home\n[0:03.00] Take me home']) {
    const { block, layouts } = composed(lrc)
    assert.ok(layouts.every(way => way === 'stack'), `${lrc}: ${layouts}`)
    assert.ok(block.cues.every(c => c.foot === undefined))
  }
})

test('Subtle leaves time before a word acts the same way again; those left out keep their color, and sleep and a 999 always act', () => {
  const acts = (lrc, effects = 'subtle') => { const block = blockOf(lrc); if (effects === 'subtle') compose.subdue(block.cues); return block.cues }
  const lrc = '[0:01.00] Fire tonight\n[0:03.00] Crying again\n[0:09.00] Money again\n[0:15.00] Fire tonight\n[0:24.00] Fire tonight'
  const acting = cues => cues.filter(c => c.act).map(c => Math.round(c.start))
  assert.deepEqual(plain(acting(acts(lrc, 'all'))), [1, 3, 9, 15, 24])
  // The fourth is the same as the first too soon; another act may come right after one.
  assert.deepEqual(plain(acting(acts(lrc))), [1, 3, 9, 24])
  // One to a block.
  assert.equal(acts('[0:01.00] Fire and money').filter(c => c.act).length, 1)
  const [all, some] = ['all', 'subtle'].map(effects => plain(acts(lrc, effects).map(c => [c.text, c.look, c.color ?? null])))
  assert.deepEqual(some, all)
  const always = '[0:01.00] Fire tonight\n[0:03.00] 999 forever\n[0:05.00] Dreaming again'
  assert.deepEqual(plain(acting(acts(always))), plain(acting(acts(always, 'all'))))
  assert.deepEqual(plain(wordblock.sleepsIn(acts(always))), plain(wordblock.sleepsIn(acts(always, 'all'))))
  // A word whose letters are drawn as what it says is always so, however soon it comes again.
  const drawn = acts('[0:01.00] Feeling on your love\n[0:01.90] If you feel on my dick\n[0:03.50] Look at her titties\n[0:05.00] Them beady-ass eyes\n[0:07.00] Feel on my dick\n[0:09.00] Look at them titties\n[0:11.00] Look in my eyes').filter(c => c.act)
  assert.deepEqual(plain(drawn.map(c => c.act)), ['love', 'stiff', 'jiggle', 'eyes', 'stiff', 'jiggle', 'eyes'])
  // A car that only stands there doesn't drive in.
  const car = acts('[0:01.00] Lamborghini outside\n[0:03.00] Lamborghini tonight').filter(c => c.text === 'Lamborghini')[1]
  assert.ok(!car.act && car.style.entrance !== 'drive')
})

test('with word effects off every word is plain, but for a color a lyric note gave it', () => {
  const block = blockOf(LRC)
  block.effects = 'off'
  const cues = block.typeset(timing.timedFromLines(lyrics.parseLrc('[0:01.00] Purple lean and fire\n[0:05.00] Gucci diamonds in the dark')))
  assert.ok(cues.length > 6 && cues.every(c => !c.act && !c.backdrop && !c.color && c.look === 'plain'))
  assert.deepEqual(plain(block.actsIn(['fire', 'skrrt'])), [null, null])
  const [line] = lyrics.parseLrc('[0:01.00] Purple sky')
  const noted = block.typeset(timing.timedFromLines([colors.paintLine(line, [{ from: 0, to: 6, color: colors.LYRIC_COLORS.yellow }])]))
  assert.equal(noted[0].color, colors.LYRIC_COLORS.yellow)
})
