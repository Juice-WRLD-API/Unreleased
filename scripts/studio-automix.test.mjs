// Auto mix: who's who, tone and key by ear, what a finished mix did to its parts, and a mix that ends up where it should.
//   node --test scripts/studio-automix.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { studioModule, HEADLESS } from './studio-load.mjs'

globalThis.AudioBuffer = class { constructor({ numberOfChannels, length, sampleRate }) { this.ch = Array.from({ length: numberOfChannels }, () => new Float32Array(length)); this.numberOfChannels = numberOfChannels; this.length = length; this.sampleRate = sampleRate; this.duration = length / sampleRate } getChannelData(i) { return this.ch[i] } copyToChannel(x, i) { this.ch[i].set(x) } }
const M = await studioModule('lib/studio/automix.ts', HEADLESS), E = await studioModule('lib/studio/listen.ts', HEADLESS), X = await studioModule('lib/studio/exporters.ts', HEADLESS)
const sr = 44100
let seed = 7
const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x3fffffff - 1 }
/** A voice-like buzz: phrases of 1.6 s, breath in the highs, 0.7 s of rest. */
const voice = (sec, hz = 165, amp = 0.1) => { let lp = 0, last = 0; return Float32Array.from({ length: Math.round(sec * sr) }, (_, i) => { const t = i / sr, p = t % 2.3, on = p < 1.6 ? Math.min(1, p * 30, (1.6 - p) * 60) : 0, f = hz * 2 ** (Math.round(3 * Math.sin(t * 1.7)) / 12), saw = 2 * ((t * f) % 1) - 1, n = noise(), h = n - last; last = n; lp += 0.12 * (saw - lp); return amp * on * (0.6 + 0.4 * Math.sin(t * 9)) * (lp * 2.2 + saw * 0.25 + h * 0.06) }) }
const chord = [174.6, 207.65, 261.6]
const beat = (sec, amp = 0.35) => { let last = 0; return Float32Array.from({ length: Math.round(sec * sr) }, (_, i) => { const t = i / sr, k = t % 0.5, h = t % 0.25, n = noise(), d = n - last; last = n; return amp * (Math.exp(-k * 14) * Math.sin(2 * Math.PI * (48 + 60 * Math.exp(-k * 40)) * k) + chord.reduce((s, f) => s + 0.22 * (2 * ((t * f) % 1) - 1), 0) + 0.12 * Math.exp(-h * 40) * d) }) }
const buffer = (...ch) => { const b = new AudioBuffer({ numberOfChannels: ch.length, length: ch[0].length, sampleRate: sr }); ch.forEach((c, i) => b.copyToChannel(c, i)); return b }
const track = (id, name, length, o = {}) => ({ id, name, gain: 1, muted: false, solo: false, clips: [{ id: `c${id}`, takeId: id, start: 0, offset: 0, length, gain: 1, fadeIn: 0, fadeOut: 0 }], ...o })
const project = (tracks, o = {}) => ({ v: 1, id: 'p', name: 'Song', zipPath: '', bpm: 120, gridOffset: 0, masterGain: 0.7, tracks, createdAt: 0, updatedAt: 0, ...o })

test('tracks are told apart by name, by takes, and by who sings over whom', () => {
  const t = (id, name, start = 0, o = {}) => ({ ...track(id, name, 10, o), clips: [{ ...track(id, name, 10).clips[0], start }] })
  const p = project([t('b', 'Beat'), t('l', 'HK LD_01'), t('d', 'VS DBL 2'), t('a', 'AD LIBS'), t('h', 'Low Oct'), t('s', '808'), t('x', 'Audio 7', 2), t('y', 'Audio 8', 30), t('m', 'Lead 3', 0, { muted: true })])
  assert.deepEqual(M.guessParts(p, () => undefined), { b: 'beat', l: 'lead', d: 'double', a: 'adlib', h: 'harmony', s: 'sound', x: 'double', y: 'lead', m: 'skip' })
  assert.equal(M.guessParts(project([t('q', 'Track 1')]), () => 'ADL_03.wav').q, 'adlib')
})

test('an EQ is found for a curve it can draw', () => {
  const p = { low: 4, a: -5, b: 2, c: 3, high: -4 }, want = E.eqCurve({ lowHz: 130, aHz: 300, aQ: 0.9, bHz: 1000, bQ: 0.8, cHz: 3500, cQ: 0.8, highHz: 9500, ...p }), got = E.fitEq(want, E.TONES.map(() => 1))
  const off = Math.max(...E.eqCurve(got).map((v, i) => Math.abs(v - want[i])))
  assert.ok(off < 0.4, `off by ${off} dB`)
})

test('the key is heard in chords', () => {
  const play = (chords) => ({ sr, ch: [Float32Array.from({ length: sr * 12 }, (_, i) => { const t = i / sr, c = chords[Math.floor(t / 1.5) % chords.length]; return c.reduce((s, n) => { const f = 440 * 2 ** ((n - 69) / 12); return s + 0.1 * Math.sin(2 * Math.PI * f * t) + 0.05 * Math.sin(4 * Math.PI * f * t) + 0.025 * Math.sin(6 * Math.PI * f * t) }, 0) })] })
  const fMinor = E.findKey(play([[53, 56, 60], [49, 53, 56], [58, 61, 65], [48, 55, 60]])), aMajor = E.findKey(play([[57, 61, 64], [62, 66, 69], [64, 68, 71], [57, 61, 64]]))
  assert.deepEqual([fMinor.root, fMinor.minor], [5, true]); assert.deepEqual([aMajor.root, aMajor.minor], [9, false])
})

test('a finished mix gives away what it did to the beat and the voice', () => {
  const b = beat(30), v = voice(30), did = { beat: { low: 3, b: -3, bHz: 1000, bQ: 0.8 }, voice: { a: -4, aHz: 300, aQ: 0.9, high: 5, highHz: 9500 } }
  const fx = (p) => [{ id: 'e', type: 'eq', p }], B = E.through({ ch: [b], sr }, fx(did.beat)).ch[0], V = E.through({ ch: [v], sr }, fx(did.voice)).ch[0], mix = B.map((x, i) => x * 0.8 + V[i] * 2)
  const got = M.unmix(mix, b, v, sr), wantB = E.eqCurve(did.beat).map((g) => g - 1.94), wantV = E.eqCurve(did.voice).map((g) => g + 6.02)
  const err = (g, w, sure) => { let s = 0, n = 0; g.forEach((x, i) => { s += Math.abs(x - w[i]) * sure[i]; n += sure[i] }); return s / n }
  assert.ok(err(got.beat, wantB, got.sureBeat) < 0.6, `beat off by ${err(got.beat, wantB, got.sureBeat)}`)
  assert.ok(err(got.voice, wantV, got.sureVoice) < 1.2, `voice off by ${err(got.voice, wantV, got.sureVoice)}`)
  assert.equal(M.unmix(beat(30).map((x, i) => Math.sin(i / 7) * ((i / sr) % 3 < 1.1 ? 0.3 : 0.001)), b, v, sr), null)
})

test('and how much room the voice was given', () => {
  const v = voice(30), drums = beat(30, 0.35).map((x, i) => x * Math.exp(-((i / sr) % 0.5) * 30)), verb = E.through({ ch: [v], sr }, [{ id: 'r', type: 'reverb', mix: 1, p: { decay: 2.5 } }]).ch[0]
  const read = (k) => { const sung = v.map((x, i) => x * 2 + verb[i] * 2 * k); return [M.unmix(drums.map((x, i) => x + sung[i]), drums, v, sr).wetness, M.wetness(sung, null, v, 1, sr)] }
  const wet = [0, 0.3, 0.9].map(read)
  assert.ok(wet[0][0] < wet[1][0] * 0.05, `dry reads as ${wet[0][0]}`)
  for (const [heard, alone] of wet.slice(1)) assert.ok(Math.abs(10 * Math.log10(heard / alone)) < 1.5, `${heard} over the beat, ${alone} without it`)
})

const { renderProject } = await studioModule('lib/sessionMaker.ts', HEADLESS)
const take = { beat: buffer(beat(14)), lead: buffer(voice(14, 165, 0.03)), dbl: buffer(voice(14, 166, 0.05)), dbr: buffer(voice(14, 164, 0.05)), adl: buffer(voice(14, 330, 0.2)) }
const song = project([track('beat', 'Beat', 14), track('lead', 'Lead', 14), track('dbl', 'Double 1', 14), track('dbr', 'Double 2', 14), track('adl', 'Ad-libs', 14)])
const plan = (o = {}) => ({ vibe: 'radio', parts: M.guessParts(song, () => undefined), voice: 0, space: 1, tune: false, even: true, ...o })
const load = (id) => take[id], alone = async (p, ids, o = {}) => { const b = await renderProject({ ...X.stemProject(p, ids, !!o.master), masterGain: 1 }, load, { sampleRate: 48000, tail: false, ...(o.master ? {} : { safety: false }) }); return { sr: 48000, ch: [b.getChannelData(0), b.getChannelData(1)] } }

test('a mix puts the lead over the beat, the doubles under it, and lands on its loudness', async () => {
  const { project: p, notes } = await M.autoMix(song, load, plan({ vibe: 'clean' }), null, () => {})
  if (process.env.SHOW) { console.log(notes.map((n) => `${n.name}: ${n.text}`).join('\n')); for (const id of ['beat', 'lead', 'dbl', 'dbr', 'adl']) { const dry = { ...p, tracks: p.tracks.map((t) => ({ ...t, sends: undefined })) }; console.log(id, (await X.levelOf(await alone(dry, [id]))).lufs.toFixed(2), 'with space', (await X.levelOf(await alone(p, [id]))).lufs.toFixed(2)) } }
  assert.ok(Math.abs(E.lufsOf(await alone(p, ['lead'])) - (await X.levelOf(await alone(p, ['lead']))).lufs) < 0.05)
  const lufs = async (ids) => (await X.levelOf(await alone(p, ids))).lufs, beatAt = await lufs(['beat']), leadAt = await lufs(['lead']), dblAt = await lufs(['dbl'])
  assert.ok(Math.abs(leadAt - beatAt - 0.5) < 0.6, `lead ${leadAt}, beat ${beatAt}`); assert.ok(Math.abs(leadAt - dblAt - 7) < 0.8, `double ${dblAt}`)
  const whole = await X.levelOf(await alone(p, p.tracks.map((t) => t.id), { master: true }))
  assert.ok(Math.abs(whole.lufs + 12) < 0.5, `${whole.lufs} LUFS`); assert.ok(whole.peakDb < -0.5, `peaks at ${whole.peakDb}`)
  assert.deepEqual(p.tracks.map((t) => t.pan ?? 0), [0, 0, -0.75, 0.75, -0.35]); assert.equal(p.buses.length, 2); assert.equal(notes.length, 6)
  const again = (await M.autoMix(p, load, plan({ vibe: 'dreamy' }), null, () => {})).project
  assert.equal(again.buses.length, 2); assert.equal(again.mixed.vibe, 'dreamy'); assert.ok(again.tracks[1].sends[0].level > p.tracks[1].sends[0].level * 2)
})

test('a song with no tempo mixes just as well', async () => {
  const { project: p } = await M.autoMix({ ...song, bpm: null }, load, plan({ vibe: 'clean' }), null, () => {})
  const { lufs } = await X.levelOf(await alone(p, p.tracks.map((t) => t.id), { master: true }))
  assert.ok(Math.abs(lufs + 12) < 0.5, `${lufs} LUFS`)
})

test('mixing like the original comes close to it', async () => {
  // An "original" made with other faders, EQs and a lot of reverb.
  const eq = (id, p) => ({ id, type: 'eq', p }), first = { ...song, buses: [{ id: 'r', name: 'R', gain: 1, muted: false, solo: false, rack: [{ id: 'rv', type: 'reverb', mix: 1, p: { decay: 2 } }] }], masterRack: [{ id: 'l', type: 'limiter', p: { gain: 3 } }], tracks: song.tracks.map((t) => ({ beat: { ...t, gain: 0.5, rack: [eq('e', { low: 3, lowHz: 130, high: -3 })] }, lead: { ...t, gain: 2, rack: [{ id: 'c', type: 'comp', p: { threshold: -40, ratio: 4, makeup: 9, auto: 0 } }, eq('f', { lowCut: 1, c: 4 })], sends: [{ to: 'r', level: 0.5 }] } }[t.id] ?? { ...t, muted: true })) }
  const sound = await alone(first, ['beat', 'lead'], { master: true }), parts = { ...plan().parts, dbl: 'skip', dbr: 'skip', adl: 'skip' }
  const now = { ...song, tracks: song.tracks.map((t) => (parts[t.id] === 'skip' ? { ...t, muted: true } : t)) }
  const { project: p, notes } = await M.autoMix(now, load, plan({ vibe: 'original', parts, even: false }), { sound, offset: 0 }, () => {})
  const mine = await alone(p, ['beat', 'lead'], { master: true }), curve = (s) => { const f = E.bandFrames(E.mono(s), s.sr); return E.TONES.map((_, b) => 10 * Math.log10(f.reduce((a, x) => a + x[b], 1e-14))) }
  const a = curve(sound), b = curve(mine), diffs = a.map((v, i) => Math.abs(v - b[i])).slice(2, 25), mean = diffs.reduce((s, v) => s + v, 0) / diffs.length
  if (process.env.SHOW) console.log(notes.map((n) => `${n.name}: ${n.text}`).join('\n'), '\nmean tone difference', mean.toFixed(2), 'dB', a.map((v, i) => `${Math.round(E.TONES[i])}:${(b[i] - v).toFixed(1)}`).join(' '))
  assert.ok(mean < 1.5, `tone off by ${mean} dB`); assert.ok(Math.abs((await X.levelOf(mine)).lufs - (await X.levelOf(sound)).lufs) < 0.8)
})
