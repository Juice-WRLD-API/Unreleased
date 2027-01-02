// What leaves Studio: stems that add up to the mix, loudness that lands on its target, files other programs read.
//   node --test scripts/studio-export.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { studioModule, HEADLESS } from './studio-load.mjs'

const X = await studioModule('lib/studio/exporters.ts', HEADLESS), { mixSpec } = await studioModule('lib/studio/mixSpec.ts', HEADLESS), { mixOffline } = await studioModule('lib/studio/dsp/offline.ts')
const sr = 48000, sine = (hz, sec, a = 0.3) => Float32Array.from({ length: Math.round(sec * sr) }, (_, i) => a * Math.sin(2 * Math.PI * hz * i / sr))
const track = (id, o = {}) => ({ id, name: id, gain: 1, muted: false, solo: false, clips: [{ id: `c${id}`, takeId: id, start: 0, offset: 0, length: 3, gain: 1, fadeIn: 0, fadeOut: 0 }], ...o })
const project = { v: 1, id: 'p', name: 'Song', zipPath: '', bpm: 120, gridOffset: 0, masterGain: 0.8, tracks: [track('Beat'), track('Lead', { folder: 'f', pan: -0.3, sends: [{ to: 'b', level: 0.4 }] }), track('Double', { folder: 'f', gain: 0.6, out: 'b' }), track('Off', { muted: true })], folders: [{ id: 'f', name: 'Vocals/1' }], buses: [{ id: 'b', name: 'Verb', gain: 0.7, muted: false, solo: false, rack: [{ id: 'r', type: 'reverb' }] }], masterRack: [{ id: 'l', type: 'comp' }] }
const audio = { Beat: sine(110, 3), Lead: sine(440, 3), Double: sine(660, 3), Off: sine(900, 3) }
const render = async (p) => { const m = await mixOffline({ spec: { ...mixSpec(p, { echo: 0.3, reverb: 1, preDelay: 0 }), safety: false }, clips: Object.fromEntries(p.tracks.map((t) => [t.id, t.clips.map((c) => ({ ch: [audio[t.id]], sr, start: 0, offset: 0, rate: 1, length: 3, gain: 1, fadeIn: 0, fadeOut: 0 }))])), from: 0, duration: 4, sampleRate: sr }); return [m.L, m.R] }

test('a project comes apart by lane, by folder, and into vocals and beat', () => {
  const beat = (t) => t.name === 'Beat', names = (how) => X.stemsOf(project, how, beat).map((s) => `${s.name}:${s.ids}`)
  assert.deepEqual(names('mix'), [':Beat,Lead,Double'])
  assert.deepEqual(names('tracks'), ['Beat:Beat', 'Lead:Lead', 'Double:Double'])
  assert.deepEqual(names('folders'), ['Beat:Beat', 'Vocals/1:Lead,Double'])
  assert.deepEqual(names('two'), ['Vocals:Lead,Double', 'Beat:Beat'])
  assert.deepEqual(X.fileNames('My: song', X.stemsOf(project, 'folders', beat), 'wav'), ['My song - 1 Beat.wav', 'My song - 2 Vocals 1.wav'])
  assert.deepEqual(X.fileNames('', [{ name: '', ids: [] }], 'mp3'), ['Session.mp3'])
})

test('stems add up to the mix, sends and buses included', async () => {
  const whole = await render(X.stemProject(project, ['Beat', 'Lead', 'Double'], false)), parts = []
  for (const s of X.stemsOf(project, 'tracks', () => false)) parts.push(await render(X.stemProject(project, s.ids, false)))
  let worst = 0
  for (const c of [0, 1]) for (let i = 0; i < whole[c].length; i++) worst = Math.max(worst, Math.abs(whole[c][i] - parts.reduce((a, p) => a + p[c][i], 0)))
  assert.ok(worst < 1e-5, `off by ${worst}`)
})

test('a mix lands on its loudness with its peaks under the ceiling', async () => {
  const beat = Float32Array.from({ length: sr * 8 }, (_, i) => { const t = i / sr % 0.5; return 0.7 * Math.exp(-t * 18) * Math.sin(2 * Math.PI * 70 * t) + 0.05 * Math.sin(2 * Math.PI * 440 * i / sr) }), s = { ch: [beat, beat], sr }
  for (const target of [-18, -14, -9]) {
    const r = await X.finish(s, target), level = await X.levelOf(r.sound)
    assert.ok(Math.abs(level.lufs - target) < 0.2, `${target}: ${level.lufs}`)
    assert.ok(level.peakDb <= -0.99, `${target}: peaks at ${level.peakDb}`)
  }
  // Hiss goes higher between its samples than on them.
  let last = 0, seed = 3
  const bright = beat.map((x) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; const n = seed / 0x3fffffff - 1, d = n - last; last = n; return x + d * 0.25 }), b = await X.finish({ ch: [bright, bright], sr }, -8), after = await X.levelOf(b.sound)
  assert.ok(after.peakDb <= -0.99, `bright peaks at ${after.peakDb}`); assert.ok(Math.abs(after.lufs + 8) < 0.3, `bright: ${after.lufs}`)
  const hot = { ch: s.ch.map((c) => c.map((x) => x * 2)), sr }, fit = await X.finish(hot, null)
  assert.ok(Math.abs((await X.levelOf(fit.sound)).peakDb + 0.3) < 0.05); assert.equal((await X.finish(s, null)).sound, s)
})

test('the files hold what was mixed', () => {
  const x = { ch: [sine(440, 0.1), sine(880, 0.1)], sr: 44100 }, n = x.ch[0].length, tag = (v, o) => String.fromCharCode(...new Uint8Array(v.buffer, o, 4))
  const read = { wav24: (v, i) => (v.getInt8(44 + i * 3 + 2) * 65536 + v.getUint16(44 + i * 3, true)) / 8388607, wav16: (v, i) => v.getInt16(44 + i * 2, true) / 32767, wav32: (v, i) => v.getFloat32(58 + i * 4, true), aiff24: (v, i) => (v.getInt8(54 + i * 3) * 65536 + v.getUint16(54 + i * 3 + 1)) / 8388607 }
  for (const [type, at] of Object.entries(read)) {
    const v = new DataView(X.encodeSound(x, type)), off = { wav24: 1e-6, wav16: 1e-4, wav32: 1e-8, aiff24: 1e-6 }[type]
    for (const i of [0, 1, 777, n * 2 - 1]) assert.ok(Math.abs(at(v, i) - x.ch[i % 2][i >> 1]) < off, `${type} sample ${i}`)
    assert.equal(tag(v, 0), type === 'aiff24' ? 'FORM' : 'RIFF'); assert.equal(v.getUint32(4, type !== 'aiff24'), v.byteLength - 8)
  }
  const aiff = new DataView(X.encodeSound(x, 'aiff24')); assert.equal(aiff.getUint16(28), 16398); assert.equal(aiff.getUint32(30), 44100 * 2 ** 16)
  const cued = new DataView(X.encodeSound(x, 'wav24', [{ at: 0.05, name: 'Hook' }])), after = 44 + n * 6
  assert.equal(tag(cued, after), 'cue '); assert.equal(cued.getUint32(after + 16, true), 2205); assert.equal(cued.getUint32(4, true), cued.byteLength - 8)
  assert.equal(new Float32Array(X.encodeSound({ ch: [new Float32Array([2, -2])], sr }, 'wav32').slice(58))[0], 2)
})
