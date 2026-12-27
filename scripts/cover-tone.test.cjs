const test = require('node:test')
const assert = require('node:assert')
const { join } = require('node:path')
const { buildSync } = require('esbuild')

const LIB = join(__dirname, '../src/renderer/src/lib')
const mod = { exports: {} }
new Function('module', 'exports', buildSync({
  stdin: { contents: "export * from './coverTone'; export * from './eraPalettes'", resolveDir: LIB, loader: 'ts' }, bundle: true, write: false, format: 'cjs',
}).outputFiles[0].text)(mod, mod.exports)
const { dominantHue, ERA_PALETTES, ERA_TONES } = mod.exports

const pixels = (...colors) => colors.flatMap(([r, g, b, a = 255]) => [r, g, b, a])

test('the main hue is the colorful one, not the common one', () => {
  const art = pixels(...Array(8).fill([20, 20, 22]), [220, 40, 40], [210, 50, 30])
  const { h, s } = dominantHue(art)
  assert.ok(h < 15 || h > 345, `red, not ${h}`)
  assert.ok(s > 0.5)
})

test('grayscale and see-through art has no hue', () => {
  assert.equal(dominantHue(pixels([10, 10, 10], [200, 200, 200], [255, 255, 255])), null)
  assert.equal(dominantHue(pixels([255, 0, 0, 0])), null)
  assert.equal(dominantHue([]), null)
})

test('every baked era image has both kinds of color', () => {
  assert.deepEqual(Object.keys(ERA_TONES), Object.keys(ERA_PALETTES))
  for (const [path, t] of Object.entries(ERA_TONES)) {
    if (t) assert.ok(t.h >= 0 && t.h <= 360 && t.s > 0 && t.s <= 1, path)
  }
})
