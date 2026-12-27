// The process the desktop widgets share (desktop/windows.js): what happens when it ends.
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const Module = /** @type {any} */ (require('node:module'))
const test = require('node:test')

const made = []
class BrowserWindow {
  constructor() {
    this.gone = false
    this.webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler() {}, executeJavaScript: async () => {} })
    made.push(this)
  }
  loadURL() { return Promise.resolve() }
  isDestroyed() { return this.gone }
  destroy() { this.gone = true }
}
const load = Module._load
Module._load = function (name, ...rest) { return name === 'electron' ? { BrowserWindow } : load.call(this, name, ...rest) }
const { openShared, whenLost, fewTimes } = require('./desktop/windows')
Module._load = load

test('a crash says so, and the next window gets a new process', () => {
  let said = 0
  whenLost(() => { said++ })
  const shared = { hostUrl: 'about:blank', preload: '' }
  openShared(shared, 'a', {}, () => {})
  openShared(shared, 'b', {}, () => {})
  assert.equal(made.length, 1)
  const error = console.error
  console.error = () => {}
  made[0].webContents.emit('render-process-gone', {}, { reason: 'crashed' })
  console.error = error
  assert.equal(said, 1)
  assert.equal(made[0].isDestroyed(), true)
  openShared(shared, 'a', {}, () => {})
  assert.equal(made.length, 2)
})

test('a page that keeps crashing is left closed', () => {
  let now = 0
  const again = fewTimes(3, 1000, () => now)
  assert.deepEqual([again(), again(), again(), again()], [true, true, true, false])
  now = 1001
  assert.equal(again(), true)
})
