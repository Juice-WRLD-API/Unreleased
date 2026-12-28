const { test, mock } = require('node:test')
const assert = require('node:assert')
const Module = /** @type {any} */ (require('node:module'))

// electron itself isn't here under node; what's tested doesn't use it.
const load = Module._load
Module._load = function (name, ...rest) { return name === 'electron' ? { BrowserWindow: class {}, dialog: {}, ipcMain: { handle: mock.fn(), on: mock.fn() } } : load.call(this, name, ...rest) }
const { encoderArgs, clipFileName, badJob, markOf } = require('./lyricClip')
Module._load = load

const job = { from: 10, to: 22.5, width: 1080, height: 1920, fps: 60 }
const wav = new Uint8Array([1])

test('a job is checked before anything is drawn', () => {
  assert.equal(badJob(job, wav), null)
  assert.ok(badJob(null, wav))
  assert.ok(badJob(job, null))
  assert.ok(badJob(job, new Uint8Array()))
  assert.ok(badJob({ ...job, to: 10 }, wav))
  assert.ok(badJob({ ...job, to: 200 }, wav))
  assert.ok(badJob({ ...job, width: 1081 }, wav), 'x264 takes even sizes only')
  assert.ok(badJob({ ...job, height: 99999 }, wav))
  assert.ok(badJob({ ...job, fps: '60; rm' }, wav))
})

test('ffmpeg is told the frames, the sound and where it fades', () => {
  const args = encoderArgs({ width: 1080, height: 1920, fps: 60, seconds: 12.5, wav: 'in.wav', out: 'out.mp4' })
  assert.equal(args[args.indexOf('-s') + 1], '1080x1920')
  assert.equal(args[args.indexOf('-r') + 1], '60')
  assert.equal(args[args.indexOf('-af') + 1], 'afade=t=in:d=0.12,afade=t=out:st=11.900:d=0.600')
  assert.equal(args.at(-1), 'out.mp4')
  // A clip of one short word doesn't fade all through.
  assert.match(encoderArgs({ width: 2, height: 2, fps: 30, seconds: 1, wav: 'a', out: 'b' }).join(' '), /st=0\.750:d=0\.250/)
})

test('a file name the disk takes', () => {
  assert.equal(clipFileName('Lucid Dreams lyric clip'), 'Lucid Dreams lyric clip.mp4')
  assert.equal(clipFileName('AC/DC: "What?" ...'), 'ACDC What.mp4')
  assert.equal(clipFileName('  \u0000 '), 'Lyric clip.mp4')
  assert.equal(clipFileName(undefined), 'Lyric clip.mp4')
})

test('the mark under a picture tells which frame it is', () => {
  const width = 4, height = 3, raw = Buffer.alloc(width * (height + 2) * 4)
  const paint = (b, g, r) => { for (let i = width * height; i < width * (height + 2); i++) raw.set([b, g, r, 255], i * 4) }
  paint(0, 0, 255); assert.equal(markOf(raw, width, height), 0)
  paint(0, 255, 0); assert.equal(markOf(raw, width, height), 1)
  // Resized or drawn in another color space, it's still the brightest that counts.
  paint(240, 30, 20); assert.equal(markOf(raw, width, height), 2)
})
