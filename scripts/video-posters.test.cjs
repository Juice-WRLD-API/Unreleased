// lib/letterbox.ts: finding the picture inside a padded video frame, and
// lib/snippetsApi.ts clipName: which file names are worth showing.
// Run: node --test scripts/video-posters.test.cjs
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const read = (file) => fs.readFileSync(path.join(__dirname, '../src/renderer/src/lib', file), 'utf8')
function load(source) {
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  const mod = { exports: {} }
  vm.runInNewContext(compiled, { module: mod, exports: mod.exports, Uint8Array })
  return mod.exports
}
const { pictureIn } = load(read('letterbox.ts'))
// clipName alone: the module around it imports the API client.
const api = read('snippetsApi.ts')
const at = api.indexOf('export function clipName')
const { clipName } = load(api.slice(at, api.indexOf('\n}', at) + 2).replace('Pick<Snippet, ', 'Pick<any, '))

const W = 80, H = 60
/** A frame lit only where `on(x, y)` says. */
function frame(on, level = 120, black = 6) {
  const a = new Uint8ClampedArray(W * H * 4)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = on(x, y) ? level : black
    a.set([v, v, v, 255], (y * W + x) * 4)
  }
  return a
}

test('bars beside an upright video are cut off', () => {
  const p = pictureIn(frame((x) => x >= 23 && x < 57), W, H)
  assert.ok(Math.abs(p.x - 24 / 80) < 0.001 && Math.abs(p.w - 32 / 80) < 0.001)
  assert.equal(p.y, 0)
  assert.equal(p.h, 1)
})

test('bars above and below a wide video are cut off', () => {
  const p = pictureIn(frame((_x, y) => y >= 8 && y < 52), W, H)
  assert.ok(Math.abs(p.y - 9 / 60) < 0.001 && Math.abs(p.h - 42 / 60) < 0.001)
  assert.equal(p.w, 1)
})

test('a dark side of the picture itself stays', () => {
  const p = pictureIn(frame((x) => x > 40), W, H)
  assert.deepEqual([p.x, p.w], [0, 1])
})

test('a black frame has no picture', () => {
  assert.equal(pictureIn(frame(() => false), W, H), null)
  // Neither does one with a stray speck in it.
  assert.equal(pictureIn(frame((x, y) => x === 5 && y === 5), W, H), null)
})

const clip = (title, song) => clipName({ title, song: song ? { name: song } : null, source: 'snippets', folder_title: '' })

test('a file name that repeats the song is left out', () => {
  assert.equal(clip('Aint_Nothing_To_It', "Ain't Nothing To It"), '')
  assert.equal(clip('Burner 2', 'Burner'), '')
  assert.equal(clip('Wish-Me-Well', 'Wish Me Well'), '')
})

test('names phones and downloads make up are left out', () => {
  for (const t of ['1785696147', 'ScreenRecording_07-10-2026_17-25-43_1', '2026-07-06_02-10-00', 'IMG_4021', 'copy 775DCA39-EA6E-4C51-9B1E-0A8BDE1F4A11', 'video (2)', 'Snapinsta.app_video_1']) {
    assert.equal(clip(t, 'Burner'), '', t)
  }
})

test('a name that says something stays, readable', () => {
  assert.equal(clip('wraithfullfootage 30mb', 'NLMB What I Claim'), 'wraithfullfootage 30mb')
  assert.equal(clip('You_Wouldnt_Understand_CDQ_Snip', "You Wouldn't Understand"), 'You Wouldnt Understand CDQ Snip')
})
