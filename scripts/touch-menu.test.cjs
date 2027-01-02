const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const compiled = ts.transpileModule(fs.readFileSync(path.join(__dirname,
  '../src/renderer/src/lib/touchMenu.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText

// Just enough of a page: one window, elements straight under it, timers run by hand.
function page({ ios = true, skip } = {}) {
  const listeners = []
  const timers = new Map()
  const classes = new Set()
  const pressed = []
  let now = 1000, nextTimer = 1
  class Event {
    constructor(type, init = {}) { Object.assign(this, { cancelable: false, isTrusted: false }, init, { type, defaultPrevented: false }) }
    preventDefault() { if (this.cancelable) this.defaultPrevented = true }
  }
  class Element {
    constructor({ matches = [], select = 'none', onMenu } = {}) { Object.assign(this, { matches, select, onMenu, isConnected: true }) }
    closest(selector) { return selector.split(', ').some((s) => this.matches.includes(s)) ? this : null }
    dispatchEvent(e) { e.target = this; if (e.type === 'contextmenu') this.onMenu?.(e); fire(e) }
  }
  const window = {
    addEventListener: (type, fn, opts) => listeners.push({ type, fn, capture: opts === true || !!opts?.capture }),
  }
  const fire = (e) => {
    for (const capture of [true, false]) for (const l of listeners) if (l.type === e.type && l.capture === capture) l.fn(e)
    return e
  }
  const body = { dispatchEvent: (e) => pressed.push(e.type) }
  const module = { exports: {} }
  vm.runInNewContext(compiled, {
    module, exports: module.exports, window, Element, MouseEvent: Event, Math,
    require: () => ({ IS_IOS: ios }),
    document: { documentElement: { classList: { add: (c) => classes.add(c) } }, body, elementFromPoint: () => null },
    performance: { now: () => now },
    getComputedStyle: (el) => ({ userSelect: el.select }),
    setTimeout: (fn, ms) => { timers.set(nextTimer, { fn, at: now + ms }); return nextTimer++ },
    clearTimeout: (id) => timers.delete(id),
  })
  module.exports.installTouchMenu(skip)
  const touch = (type, target, x = 0, y = 0, fingers = 1) => fire(new Event(type, {
    target, cancelable: true, touches: Array.from({ length: fingers }, () => ({ clientX: x, clientY: y })),
  }))
  return {
    Element, Event, fire, touch, classes, pressed, touchedLately: module.exports.touchedLately,
    wait(ms) {
      now += ms
      for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn() }
    },
  }
}

// A row whose onContextMenu opens a menu, as the app's do.
const row = (p, more) => {
  const opened = []
  return { opened, el: new p.Element({ ...more, onMenu: (e) => { e.preventDefault(); opened.push([e.clientX, e.clientY]) } }) }
}

test('holding a row opens its menu at the finger, and lifting it is no click', () => {
  const p = page(), r = row(p)
  p.touch('touchstart', r.el, 40, 60)
  p.wait(400)
  assert.deepEqual(r.opened, [])
  p.wait(50)
  assert.deepEqual(r.opened, [[40, 60]])
  assert.equal(p.touch('touchend', r.el).defaultPrevented, true)
  // The next tap is an ordinary one.
  p.touch('touchstart', r.el)
  assert.equal(p.touch('touchend', r.el).defaultPrevented, false)
})

test('a tap, a scroll and a second finger open nothing', () => {
  const p = page(), r = row(p)
  p.touch('touchstart', r.el); p.touch('touchend', r.el); p.wait(1000)
  p.touch('touchstart', r.el); p.touch('touchmove', r.el, 0, 30); p.wait(1000)
  p.touch('touchstart', r.el); p.touch('touchstart', r.el, 0, 0, 2); p.wait(1000)
  assert.deepEqual(r.opened, [])
})

test('a finger that only trembles still counts as held', () => {
  const p = page(), r = row(p)
  p.touch('touchstart', r.el, 10, 10); p.touch('touchmove', r.el, 14, 12); p.wait(500)
  assert.equal(r.opened.length, 1)
})

test('holding something without a menu leaves its tap alone', () => {
  const p = page(), el = new p.Element()
  p.touch('touchstart', el); p.wait(500)
  assert.equal(p.touch('touchend', el).defaultPrevented, false)
})

test('fields, selectable text and things with their own hold are left alone', () => {
  const p = page()
  for (const more of [{ matches: ['input'] }, { matches: ['a[href]'] }, { matches: ['[data-own-hold]'] }, { select: 'text' }]) {
    const r = row(p, more)
    p.touch('touchstart', r.el); p.wait(500); p.touch('touchend', r.el)
    assert.deepEqual(r.opened, [])
  }
})

test('phone layouts and browsers that send their own event are left alone', () => {
  for (const options of [{ skip: () => true }, { ios: false }]) {
    const p = page(options), r = row(p)
    p.touch('touchstart', r.el); p.wait(500)
    assert.deepEqual(r.opened, [])
  }
  assert.equal(page({ ios: false }).classes.has('touch-hold'), false)
  assert.equal(page().classes.has('touch-hold'), true)
})

test('a held draggable row keeps its menu until it is moved, and its cover is not lifted', () => {
  const p = page(), r = row(p, { matches: ['[draggable="true"]'] })
  p.touch('touchstart', r.el, 50, 50); p.wait(450)
  assert.equal(p.fire(new p.Event('dragstart', { target: r.el, cancelable: true })).defaultPrevented, false)
  p.touch('touchcancel', r.el)
  p.fire(new p.Event('dragover', { clientX: 52, clientY: 51 }))
  assert.deepEqual(p.pressed, [])
  p.fire(new p.Event('dragover', { clientX: 50, clientY: 90 }))
  assert.deepEqual(p.pressed, ['mousedown'])

  const cover = row(p)
  p.touch('touchstart', cover.el); p.wait(450)
  assert.equal(p.fire(new p.Event('dragstart', { target: cover.el, cancelable: true })).defaultPrevented, true)
})

test('mouse events right after a touch are known for made up', () => {
  const p = page(), el = new p.Element()
  assert.equal(p.touchedLately(), false)
  p.touch('touchstart', el); p.touch('touchend', el)
  assert.equal(p.touchedLately(), true)
  p.wait(1000)
  assert.equal(p.touchedLately(), false)
})
