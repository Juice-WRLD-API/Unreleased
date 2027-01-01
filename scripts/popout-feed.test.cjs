// The mini player's lyrics follow the main window's song: it asks for the position and the sound (lib/mainFeed.ts),
// and the main window gives them for as long as it keeps asking (lib/popoutFeed.ts).
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const test = require('node:test')

const LIB = 'src/renderer/src/lib/'
const plain = (x) => JSON.parse(JSON.stringify(x))

/** Both windows, joined, on a clock the test moves. The pop-out's own clock reads `apart` seconds ahead. */
function windows({ apart = 5 } = {}) {
  let ms = 1_000_000, id = 0
  const timers = new Map()
  const win = {
    setTimeout: (fn, wait) => { timers.set(++id, { fn, at: ms + wait }); return id },
    setInterval: (fn, every) => { timers.set(++id, { fn, at: ms + every, every }); return id },
    clearTimeout: (t) => timers.delete(t), clearInterval: (t) => timers.delete(t),
  }
  const forward = (by) => {
    const end = ms + by
    for (;;) {
      const [key, next] = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0] ?? []
      if (!next) break
      ms = next.at
      if (next.every) next.at += next.every
      else timers.delete(key)
      next.fn()
    }
    ms = end
  }
  const heard = {}, seen = []
  const link = (from, to) => ({ onFeedMessage: (fn) => { heard[from] = fn }, sendFeedMessage: (m) => { seen.push(m.type); heard[to]?.(plain(m)) } })
  const visibility = []
  const page = { visibilityState: 'visible', addEventListener: (_, fn) => visibility.push(fn) }
  const load = (file, deps) => {
    const mod = { exports: {} }
    const code = ts.transpileModule(fs.readFileSync(LIB + file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
    vm.runInNewContext(code, { module: mod, exports: mod.exports, require: (p) => deps[p] ?? {}, window: win, document: page, performance: { now: () => ms }, Date: { now: () => ms } })
    return mod.exports
  }
  const sceneOf = (ahead) => {
    const epochNow = () => ms / 1000 + ahead
    return { epochNow, clockTime: (c) => (c.running ? c.seconds + (epochNow() - c.at) * (c.rate ?? 1) : c.seconds) }
  }
  const popout = load('mainFeed.ts', { '../desktop/lyrics/scene': sceneOf(apart), './windowSync': link('popout', 'main') })
  const player = { clock: null, meter: null }
  const main = load('popoutFeed.ts', {
    '../desktop/playClock': { watchPlayClock: (fn) => { player.clock = fn; fn({ seconds: 30, running: true, rate: 1 }); return () => { player.clock = null } } },
    '../desktop/meter': { listenToMeter: (fn) => { player.meter = fn; return () => { player.meter = null } } },
    './mainFeed': popout, './windowSync': link('main', 'popout'),
  })
  main.initPopoutFeed()
  return { popout, player, forward, seen, page, show: () => visibility.forEach((fn) => fn()), quiet: () => timers.clear() }
}

test('a pop-out knows where the song is, whatever its own clock says', () => {
  const { popout, player, forward } = windows({ apart: 5 })
  assert.equal(popout.mainSeconds(), null)
  const told = []
  const stop = popout.watchMainClock((c) => told.push(c))
  forward(2000)
  assert.ok(Math.abs(popout.mainSeconds() - 32) < 1e-6)
  player.clock({ seconds: 90, running: false, rate: 1 })
  forward(3000)
  assert.equal(popout.mainSeconds(), 90)
  assert.equal(told.length, 2)
  stop()
  assert.equal(player.clock, null)
  assert.equal(popout.mainSeconds(), null)
})

test('it keeps asking, and hearing the same again changes nothing', () => {
  const { popout, player, forward, seen } = windows()
  const told = []
  popout.watchMainClock((c) => told.push(c))
  forward(60_000)
  assert.ok(player.clock)
  assert.ok(seen.filter((t) => t === 'listen').length > 10)
  assert.equal(told.length, 1)
})

test('the sound comes at most sixty times a second, and only while something listens', () => {
  const { popout, player, forward } = windows()
  const heard = []
  const stop = popout.hearMainMeter((m) => heard.push(m.decibels))
  assert.equal(player.clock, null)
  for (let i = 0; i < 100; i++) { forward(4); player.meter({ decibels: -i, punch: 0, voice: 0 }) }
  assert.ok(heard.length >= 20 && heard.length <= 26, `${heard.length}`)
  stop()
  assert.equal(player.meter, null)
})

test('a pop-out that goes quiet is given nothing more, and one that comes back is', () => {
  const { popout, player, forward, page, show, quiet } = windows()
  popout.watchMainClock(() => {})
  // As when it's minimized: none of its timers run (the main window's lease is renewed first, by the last ask).
  quiet()
  page.visibilityState = 'visible'
  show()
  assert.ok(player.clock)
  forward(11_000)
  assert.equal(player.clock, null)
  show()
  assert.ok(player.clock)
})
