// Lyric clips: which stretch of the song the lines take (desktop/clip/job.ts), and the page's clock, which moves everything on by a frame
// at a time (desktop/clip/clock.ts). Run: node --test scripts/lyric-clip.test.cjs
const { test } = require('node:test')
const assert = require('node:assert')
const path = require('path')
const vm = require('vm')
const esbuild = require('esbuild')

const clip = path.join(__dirname, '../src/renderer/src/desktop/clip')
const bundle = (file, format) => esbuild.buildSync({ entryPoints: [path.join(clip, file)], bundle: true, write: false, format, globalName: 'out', platform: 'browser', loader: { '.png': 'dataurl' } }).outputFiles[0].text
const job = (() => {
  const module = { exports: {} }
  vm.runInNewContext(bundle('job.ts', 'cjs'), { module, exports: module.exports, console, Math, setTimeout })
  return module.exports
})()

const line = (text, start, end, adlibs = []) => ({ time: start, text, words: text ? [{ text, start, end }] : [], adlibs })
const plain = (v) => JSON.parse(JSON.stringify(v))
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} should be ${b}`)

test('a clip has a breath before the first word and a moment after the last', () => {
  const lines = [line('one', 10, 11), line('two', 20, 21), line('three', 30, 31)]
  const { from, to } = job.clipSpan(lines, 1, 1)
  near(from, 19.55); near(to, 22.2)
})

test('it cuts into neither the line before nor the one after', () => {
  const lines = [line('one', 10, 19.8), line('two', 20, 21), line('three', 21.4, 22)]
  const { from, to } = job.clipSpan(lines, 1, 1)
  near(from, 19.8); near(to, 21.35)
  // Sung right up to each other: only a little of both.
  const tight = job.clipSpan([line('one', 10, 20), line('two', 20, 21), line('three', 21, 22)], 1, 1)
  near(tight.from, 19.85); near(tight.to, 21.15)
})

test('it stays inside the song, and an adlib after the line is in it', () => {
  const lines = [line('one', 0.1, 1, [{ text: 'yeah', start: 1.5, end: 2 }])]
  const { from, to } = job.clipSpan(lines, 0, 0, 2.6)
  near(from, 0); near(to, 2.6)
})

test('lines are picked by their ends', () => {
  const any = () => true
  assert.deepEqual(plain(job.pickLines([3, 5], 8, any)), [3, 8])
  assert.deepEqual(plain(job.pickLines([3, 5], 1, any)), [1, 5])
  assert.deepEqual(plain(job.pickLines([3, 5], 3, any)), [4, 5])
  assert.deepEqual(plain(job.pickLines([3, 5], 5, any)), [3, 4])
  assert.deepEqual(plain(job.pickLines([3, 5], 4, any)), [4, 4])
  assert.deepEqual(plain(job.pickLines([4, 4], 4, any)), [4, 4])
  // Too long with it: it starts again from there.
  assert.deepEqual(plain(job.pickLines([3, 5], 40, ([a, b]) => b - a < 10)), [40, 40])
})

test('it starts with four lines, or fewer when they take long', () => {
  const quick = Array.from({ length: 9 }, (_, i) => line(`l${i}`, i * 2, i * 2 + 1))
  assert.deepEqual(plain(job.startLines(quick, 3)), [3, 6])
  assert.deepEqual(plain(job.startLines(quick, 8)), [8, 8])
  assert.deepEqual(plain(job.startLines(quick, -1)), [0, 3])
  const slow = Array.from({ length: 9 }, (_, i) => line(`l${i}`, i * 7, i * 7 + 5))
  assert.deepEqual(plain(job.startLines(slow, 0)), [0, 1])
})

test('what the song says round the clip goes with it', () => {
  // A gun beside a line about suicide doesn't go off, though that line isn't in the clip.
  const lines = [line('I think about suicide', 0, 2), line('got my gun with me', 3, 5), line('riding all night', 6, 8), line('in the car', 9, 10)]
  const [gun, ride] = job.clipLines(lines, 1, 2)
  assert.equal(gun.quiet, true)
  assert.equal(ride.quiet, undefined)
  assert.equal(lines[1].quiet, undefined)
})

/** The clock in a page of our own making. */
function page() {
  const animations = []
  class Element { animate(_frames, options = {}) { const a = { playState: 'running', playbackRate: 1, currentTime: 0, ...options }; animations.push(a); return a } }
  const window = { requestAnimationFrame: (run) => setImmediate(run) }
  const at = { now: 100 }
  const context = { window, document: { getAnimations: () => animations }, Element, performance: { now: () => at.now }, Date: { now: () => 5000 }, console, Math, Object, Number }
  vm.createContext(context)
  vm.runInContext(`${bundle('clock.ts', 'iife')}; this.ClipClock = out.ClipClock`, context)
  return { context, window, Element, clock: new context.ClipClock() }
}

test('time stands still between frames', async () => {
  const { context, clock } = page()
  assert.equal(context.performance.now(), 100)
  await clock.step(40)
  assert.equal(context.performance.now(), 140)
  assert.equal(context.Date.now(), 5040)
})

test('timers run in order, each at its own time', async () => {
  const { context, window, clock } = page()
  const ran = []
  const say = (name) => ran.push([name, context.performance.now()])
  window.setTimeout(say, 25, 'late')
  const every = window.setInterval(() => { say('tick'); if (ran.filter((r) => r[0] === 'tick').length === 3) window.clearInterval(every) }, 10)
  window.setTimeout(() => { say('first'); window.setTimeout(say, 2, 'then') }, 5)
  window.clearTimeout(window.setTimeout(say, 1, 'never'))
  await clock.step(100)
  assert.deepEqual(ran, [['first', 105], ['then', 107], ['tick', 110], ['tick', 120], ['late', 125], ['tick', 130]])
})

test('animations go on by the frame, from when they began, at their own speed', async () => {
  const { window, Element, clock } = page()
  const el = new Element()
  const plainMove = el.animate(), slow = el.animate(null, { playbackRate: 0.5 }), still = el.animate(null, { playState: 'paused' })
  let born = null
  window.setTimeout(() => { born = el.animate() }, 30)
  await clock.step(40)
  assert.equal(plainMove.currentTime, 40)
  assert.equal(slow.currentTime, 20)
  assert.equal(still.currentTime, 0)
  assert.equal(born.currentTime, 10)
  // One that was paused goes on from where it was, not from when it was.
  still.playState = 'running'
  await clock.step(10)
  assert.equal(still.currentTime, 10)
})

test('frames asked for come once a step', async () => {
  const { window, clock } = page()
  let count = 0
  const again = () => { count++; window.requestAnimationFrame(again) }
  window.requestAnimationFrame(again)
  window.cancelAnimationFrame(window.requestAnimationFrame(() => { count += 100 }))
  await clock.step(16)
  await clock.step(16)
  assert.equal(count, 2)
})
