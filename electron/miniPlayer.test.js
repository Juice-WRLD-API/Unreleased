const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { COMPACT_HEIGHT, EXPANDED_HEIGHT, EXPANDED_MIN_HEIGHT, keepOn, expandedHeight, resized } = require('./miniPlayer')

const SCREEN = { x: 0, y: 0, width: 1920, height: 1040 }

test('the bar stays where it is as the lyrics open and close above it', () => {
  const bar = { x: 700, y: 800, width: 480, height: COMPACT_HEIGHT }
  const open = resized(bar, EXPANDED_HEIGHT, SCREEN)
  assert.equal(open.y + open.height, bar.y + bar.height)
  assert.deepEqual(resized(open, COMPACT_HEIGHT, SCREEN), bar)
})

test('at the top of the screen it opens downward instead of off it', () => {
  const open = resized({ x: 0, y: 10, width: 480, height: COMPACT_HEIGHT }, EXPANDED_HEIGHT, SCREEN)
  assert.equal(open.y, 0)
  assert.equal(open.height, EXPANDED_HEIGHT)
})

test('a place on a display that is gone comes back on the one there is', () => {
  const second = { x: 2500, y: -300, width: 480, height: 480 }
  assert.deepEqual(keepOn(second, SCREEN), { x: 1440, y: 0, width: 480, height: 480 })
  const left = { x: -1920, y: 0, width: 1920, height: 1040 }
  assert.deepEqual(keepOn({ x: -900, y: 200, width: 480, height: 160 }, left), { x: -900, y: 200, width: 480, height: 160 })
})

test('it never gets larger than the screen', () => {
  assert.equal(resized({ x: 0, y: 0, width: 480, height: 160 }, 900, { x: 0, y: 0, width: 1280, height: 700 }).height, 700)
})

test('the height it was left at comes back, within reason', () => {
  assert.equal(expandedHeight({ expandedHeight: 620 }), 620)
  assert.equal(expandedHeight({ expandedHeight: 20 }), EXPANDED_MIN_HEIGHT)
  for (const bad of [null, undefined, {}, { expandedHeight: 'x' }, { expandedHeight: NaN }]) assert.equal(expandedHeight(bad), EXPANDED_HEIGHT)
})

test("the bar's height is the same in the window and on the page", () => {
  const css = readFileSync(join(__dirname, '../src/renderer/src/index.css'), 'utf8')
  assert.equal(Number(/\.mini-dock \{[^}]*?height: (\d+)px/.exec(css)?.[1]), COMPACT_HEIGHT)
})
