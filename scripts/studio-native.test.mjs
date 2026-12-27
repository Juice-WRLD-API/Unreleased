// Studio's mixer exists twice: TypeScript (lib/studio/dsp) for the web player and exports
// without the Windows host, C++ (native/vsthost) for the desktop app. This renders the same
// project through both and fails when they drift apart. Never opens an audio device.
//   node scripts/build-vsthost.mjs, then: node --test scripts/studio-native.test.mjs
// VSTHOST=<path> checks another build.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { studioModule } from './studio-load.mjs'

const exe = process.env.VSTHOST ? resolve(process.env.VSTHOST) : resolve('build/vsthost/vsthost.exe')
const skip = process.platform !== 'win32' || !existsSync(exe) ? 'needs the Windows host (node scripts/build-vsthost.mjs)' : false
const sr = 48000
const { EFFECTS, fxNumbers } = await studioModule('lib/studio/effects.ts')
const { OfflineMix } = await studioModule('lib/studio/dsp/offline.ts')

/** Two seconds of something voice-like on the left and its echo with noise on the right, with a gap to hear tails in. */
const voice = [new Float32Array(sr * 2), new Float32Array(sr * 2)]
{
  let phase = 0, seed = 7
  const rand = () => { seed = (seed * 48271) % 2147483647; return seed / 1073741823.5 - 1 }
  for (let i = 0; i < sr * 2; i++) {
    const t = i / sr, hz = 180 + 60 * Math.sin(t * 5) + 4 * Math.sin(t * 34)
    phase += hz / sr
    let v = 0
    for (let k = 1; k < 14; k++) v += Math.sin(2 * Math.PI * phase * k) / k ** 1.2
    const on = t % 0.7 < 0.45 ? Math.min(1, (t % 0.7) * 60, (0.45 - (t % 0.7)) * 40) : 0
    voice[0][i] = v * 0.2 * on
    voice[1][i] = voice[0][Math.max(0, i - 400)] * 0.7 + rand() * 0.02 * on
  }
}
const at44 = [voice[0].filter((_, i) => i % 12 !== 0)]
const assets = { v: { ch: voice, sr }, m: { ch: [voice[0]], sr }, o: { ch: at44, sr: 44000 } }

function native(spec, clips, duration, sampleRate = sr) {
  const parts = []
  for (const [id, a] of Object.entries(assets)) {
    parts.push(Buffer.from(JSON.stringify({ op: 'asset', id, channels: a.ch.length, frames: a.ch[0].length, sampleRate: a.sr }) + '\n'))
    for (const c of a.ch) parts.push(Buffer.from(c.buffer, c.byteOffset, c.byteLength))
  }
  const { lanes, ...rest } = spec
  const project = { ...rest, tracks: lanes.map((l) => ({ ...l, clips: clips[l.id] ?? [] })) }
  parts.push(Buffer.from(JSON.stringify({ op: 'render', sampleRate, duration, project }) + '\n'))
  const r = spawnSync(exe, ['session-render'], { input: Buffer.concat(parts), maxBuffer: 64 * 1024 * 1024, timeout: 60000, windowsHide: true })
  if (r.error) throw r.error
  const split = r.stdout.indexOf(10), head = JSON.parse(r.stdout.subarray(0, split).toString())
  assert.equal(head.ok, true, head.error)
  const pcm = r.stdout.subarray(split + 1)
  return [0, 1].map((c) => Float32Array.from({ length: head.frames }, (_, i) => pcm.readFloatLE((c * head.frames + i) * 4)))
}
function web(spec, clips, duration, sampleRate = sr) {
  const own = Object.fromEntries(Object.entries(clips).map(([id, list]) => [id, list.map(({ asset, ...c }) => ({ ...c, ch: assets[asset].ch, sr: assets[asset].sr }))]))
  const m = new OfflineMix({ spec, clips: own, from: 0, duration, sampleRate })
  while (!m.run(1000)) { /* keep going */ }
  return [m.L, m.R]
}
const db = (x) => 20 * Math.log10(Math.max(x, 1e-12))
function compare(spec, clips, duration, rate) {
  const a = web(spec, clips, duration, rate), b = native(spec, clips, duration, rate)
  assert.equal(a[0].length, b[0].length)
  let err = 0, sum = 0, peak = 0
  for (let c = 0; c < 2; c++) for (let i = 0; i < a[c].length; i++) {
    assert.ok(Number.isFinite(a[c][i]), `web engine gave ${a[c][i]} at ${i}`)
    err = Math.max(err, Math.abs(a[c][i] - b[c][i])); sum += a[c][i] ** 2; peak = Math.max(peak, Math.abs(a[c][i]))
  }
  return { diff: db(err), level: db(Math.sqrt(sum / a[0].length / 2)), peak: db(peak) }
}
const clip = (patch = {}) => ({ asset: 'v', start: 0, offset: 0, rate: 1, length: 2, gain: 1, fadeIn: 0, fadeOut: 0, ...patch })
const spec = (patch = {}) => ({ bpm: 140, masterGain: 1, echoSeconds: 0.32, reverbSeconds: 1.7, preDelay: 0.02, lanes: [{ id: 'one', gain: 1, pan: 0 }], ...patch })
const fx = (type, p = {}, mix = 1, id = type) => ({ id, type, on: true, mix, p: fxNumbers({ id, type, p }) })

for (const def of EFFECTS) {
  test(`${def.name} sounds the same in both engines`, { skip }, () => {
    for (const preset of [{ name: 'default', p: {} }, ...def.presets]) {
      const r = compare(spec({ lanes: [{ id: 'one', gain: 1, pan: 0, rack: [fx(def.type, preset.p, preset.mix ?? def.mix ?? 1)] }] }), { one: [clip()] }, 2.5)
      if (process.env.SHOW) console.log(def.name.padEnd(16), preset.name.padEnd(26), `apart ${r.diff.toFixed(0)} dB, level ${r.level.toFixed(1)}`)
      assert.ok(r.level > -60, `${preset.name}: silent (${r.level.toFixed(1)} dB)`)
      assert.ok(r.diff < -80, `${preset.name}: ${r.diff.toFixed(1)} dB apart`)
    }
  })
}

const busy = spec({
  lanes: [
    { id: 'lead', gain: 0.9, pan: -0.3, width: 0.8, chain: [0.3, 0.5, 0.4, 0.4, 0.3, 0.5, 0, 1, 4], shared: [0.3, 0.2, 0.15], rack: [fx('tune', { speed: 5, key: 2 }), fx('comp')], sends: [{ to: 'verb', level: 0.4 }, { to: 'echo', level: 0.2, pre: true }],
      auto: [{ to: 'gain', pts: [0, 0.2, 0.5, 1, 1.5, 0.5] }, { to: 'pan', pts: [0, -1, 2, 1] }, { to: 'send:verb', pts: [0, 0, 1, 0.8] }, { to: 'fx:comp:0', pts: [0, -10, 2, -40] }, { to: 'shared:1', pts: [0, 0, 1, 0.6] }] },
    { id: 'adlib', gain: 1.2, pan: 0.6, out: 'vox', chain: [0, 0, 0, 0, 0, 0, 0.4, 0, 2] },
    { id: 'beat', gain: 0.7, pan: 0, out: 'loop-a' },
    { id: 'off', gain: 1, pan: 0, muted: true },
  ],
  buses: [
    { id: 'vox', gain: 0.8, pan: 0, rack: [fx('eq', { lowCut: 1, c: 4 }, 1, 'e2'), fx('limiter', { gain: 3 }, 1, 'l2')], sends: [{ to: 'verb', level: 0.3 }], auto: [{ to: 'mix:e2', pts: [0, 1, 2, 0] }] },
    { id: 'verb', gain: 1, pan: 0, rack: [fx('reverb', {}, 1, 'r1')] },
    { id: 'echo', gain: 0.8, pan: 0, rack: [fx('delay', { ping: 1 }, 1, 'd1')], out: 'verb' },
    // A circle: the way back is dropped, in the same place on both sides.
    { id: 'loop-a', gain: 1, pan: 0, out: 'loop-b' }, { id: 'loop-b', gain: 1, pan: 0, out: 'loop-a' },
  ],
  rack: [fx('eq', { high: 2 }, 1, 'me'), fx('limiter', { gain: 4, ceiling: -1 }, 1, 'ml')], auto: [{ to: 'gain', pts: [0, 1, 2, 1, 2.4, 0] }], safety: false,
})
const busyClips = {
  lead: [clip({ fadeIn: 0.1, fadeInCurve: 0.5, fadeOut: 0.3, fadeOutCurve: -0.4, silence: [[0.5, 0.7]] }), clip({ start: 1.5, offset: 0.2, rate: 1.31, length: 0.8, pan: 0.7 })],
  adlib: [clip({ asset: 'o', start: 0.2, length: 1.6 })], beat: [clip({ asset: 'm', start: 0.013, gain: 0.5 })], off: [clip()],
}
test('a whole mix (buses, sends, automation, latency, limiter) nulls', { skip }, () => {
  const r = compare(busy, busyClips, 3)
  if (process.env.SHOW) console.log(r)
  assert.ok(r.diff < -80, `${r.diff.toFixed(1)} dB apart`)
  assert.ok(r.peak < -0.9, `over the ceiling: ${r.peak.toFixed(2)} dB`)
})
test('so does an older project at 44.1 kHz', { skip }, () => {
  const r = compare(spec({ lanes: [{ id: 'one', gain: 1.4, pan: 0.2, chain: [0.4, 0.8, 0.5, 0.3, 0.6, 0.7, 0.3, 2, 2], shared: [0.5, 0.4, 0.3] }] }), { one: [clip()] }, 4, 44100)
  if (process.env.SHOW) console.log(r)
  assert.ok(r.diff < -80, `${r.diff.toFixed(1)} dB apart`)
})
test('lanes with and without a slow effect stay in time', { skip }, () => {
  const p = (rack) => spec({ safety: false, lanes: [{ id: 'one', gain: 1, pan: 0 }, { id: 'two', gain: -1, pan: 0, rack }] })
  const [l] = web(p([fx('pitch', {})]), { one: [clip()], two: [clip()] }, 2)
  let worst = 0
  for (const v of l) worst = Math.max(worst, Math.abs(v))
  assert.ok(db(worst) < -80, `${db(worst).toFixed(1)} dB left over`)
})

// A setting between two others, or an echo as long as a whole number of samples, once read past the end of a
// buffer: one bad number, and an echo repeats it for good. So: both ends of every setting, odd ones between, and
// one of them on the move, its points off the 64-sample steps: the host adds its clock up, so a tie there may fall
// one step apart.
test('no setting of any effect breaks the sound', { skip }, () => {
  let seed = 11
  const rand = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647 }
  const worst = []
  for (const def of EFFECTS) for (let round = 0; round < 6; round++) {
    const p = {}
    for (const q of def.params) p[q.id] = round === 0 ? q.min : round === 1 ? q.max : q.options || q.toggle || q.hidden ? Math.round(q.min + (q.max - q.min) * rand()) : q.min + (q.max - q.min) * rand() ** 2
    const k = round % def.params.length, moved = def.params[k], one = fx(def.type, p)
    const auto = round > 2 ? [{ to: `fx:${def.type}:${k}`, pts: [0.0003, moved.min, 0.6007, moved.max, 0.9013, moved.min] }] : undefined
    const a = web(spec({ safety: false, lanes: [{ id: 'one', gain: 1, pan: 0, rack: [one], auto }] }), { one: [clip({ length: 1 })] }, 1.2)
    const b = native(spec({ safety: false, lanes: [{ id: 'one', gain: 1, pan: 0, rack: [one], auto }] }), { one: [clip({ length: 1 })] }, 1.2)
    let bad = 0, apart = 0, peak = 1e-9
    for (let c = 0; c < 2; c++) for (let i = 0; i < a[c].length; i++) { if (!Number.isFinite(a[c][i]) || !Number.isFinite(b[c][i])) bad++; else { apart = Math.max(apart, Math.abs(a[c][i] - b[c][i])); peak = Math.max(peak, Math.abs(a[c][i])) } }
    if (process.env.SHOW) console.log(def.name.padEnd(16), round, `bad ${bad}, peak ${db(peak).toFixed(1)}, apart ${db(apart / Math.max(1, peak)).toFixed(0)}`)
    if (bad || db(apart / Math.max(1, peak)) > -60) worst.push(`${def.name} ${JSON.stringify(p)}${auto ? ` moving ${moved.id}` : ''}: ${bad} bad, ${db(apart / Math.max(1, peak)).toFixed(0)} dB apart`)
  }
  assert.deepEqual(worst, [])
})
test('an echo of a whole number of samples keeps sounding', { skip }, () => {
  for (const time of [340, 125, 1000]) for (const run of [web, native]) {
    const [l] = run(spec({ lanes: [{ id: 'one', gain: 1, pan: 0, rack: [fx('delay', { note: 0, time })] }] }), { one: [clip()] }, 3)
    assert.ok(l.every(Number.isFinite), `${time} ms broke`)
  }
})
