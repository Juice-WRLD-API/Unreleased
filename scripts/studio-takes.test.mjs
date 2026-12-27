// What Studio says about the takes of a session: how much is sung, false starts, copies, and the
// list's filters, orders and groups.
import test from 'node:test'
import assert from 'node:assert/strict'
import { studioModule, HEADLESS } from './studio-load.mjs'

const T = await studioModule('lib/studio/takeInfo.ts', HEADLESS)
const PPS = 200
/** Peaks of a take that is sung in the given stretches, with a little room noise under them. */
const peaks = (secs, sung, level = 0.4, seed = 1) => Float32Array.from({ length: secs * PPS }, (_, i) => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff
  const t = i / PPS, r = seed / 0x7fffffff
  return sung.some(([a, b]) => t >= a && t < b) ? level * (0.45 + 0.55 * Math.abs(Math.sin(t * 5 + r))) : 0.0015 * r
})
const take = (id, o = {}) => ({ id, name: id, kind: 'take', entries: [], channels: 1, sampleRate: 48000, duration: 30, position: null, rawTimeRef: null, ...o })

test('what is sung is counted, breaths included and pauses not', () => {
  const f = T.factsOf(peaks(30, [[2, 6], [6.2, 9], [15, 20]]))
  assert.ok(Math.abs(f.sung - 12) < 0.3, `${f.sung} s`)
  assert.ok(Math.abs(f.from - 2) < 0.05 && Math.abs(f.to - 20) < 0.05); assert.ok(Math.abs(f.peak + 8) < 0.5, `${f.peak} dB`)
  assert.equal(f.wave.length, T.WAVE)
  assert.equal(T.factsOf(peaks(10, [])).sung, 0); assert.equal(T.factsOf(new Float32Array(0)).sung, 0)
  // Headphones bleeding into the microphone, 30 dB under the voice.
  const bleed = peaks(30, [[5, 10]]).map((x, i) => Math.max(x, 0.4 * 0.03 * Math.abs(Math.sin(i / 9)))); assert.ok(Math.abs(T.factsOf(bleed).sung - 5) < 0.3, `${T.factsOf(bleed).sung} s with bleed`)
})

test('false starts, empty takes, copies and clipped ones are told apart', () => {
  const full = peaks(30, [[1, 14], [15, 28]]), other = peaks(30, [[1, 13], [15.5, 28]], 0.4, 9)
  const facts = { 'HK LD_01': T.factsOf(peaks(4, [[1, 3]])), 'HK LD_02': T.factsOf(full), 'HK LD_03': T.factsOf(other), 'Copy of hook': T.factsOf(Float32Array.from([...new Float32Array(500), ...full])), 'V1 LD_01': T.factsOf(peaks(9, [])), 'ADLIB_01': T.factsOf(peaks(20, [[2, 18]])), 'ADLIB_02': T.factsOf(peaks(4, [[1, 2]])), 'V2 LD_01': T.factsOf(peaks(20, [[1, 18]], 1.0)) }
  facts['V2 LD_01'].peak = 0
  const notes = T.takeNotes(Object.keys(facts).map((id) => take(id)), facts), said = (id) => (notes.get(id) ?? []).map((n) => n.badge)
  assert.deepEqual(said('HK LD_01'), ['start']); assert.deepEqual(said('HK LD_02'), []); assert.deepEqual(said('HK LD_03'), [])
  assert.deepEqual(notes.get('Copy of hook'), [{ badge: 'copy', of: 'HK LD_02' }]); assert.deepEqual(said('V1 LD_01'), ['empty'])
  assert.deepEqual(said('ADLIB_02'), [], 'an ad-lib is short anyway'); assert.deepEqual(said('V2 LD_01'), ['hot'])
})

test('a short punch-in is no false start unless a longer take begins at the same place', () => {
  const facts = { 'RECORD.02_241': T.factsOf(peaks(30, [[1, 28]])), 'RECORD.02_242': T.factsOf(peaks(4, [[1, 3]])), 'RECORD.02_243': T.factsOf(peaks(4, [[1, 3]], 0.3, 5)) }
  const notes = T.takeNotes([take('RECORD.02_241', { position: 0 }), take('RECORD.02_242', { position: 0.4 }), take('RECORD.02_243', { position: 40 })], facts)
  assert.deepEqual([...notes.keys()], ['RECORD.02_242'])
})

test('a part is its name without the take numbers', () => {
  assert.equal(T.partName('HK LD_03'), 'hk ld'); assert.equal(T.partName('HK LD_01-02.wav'), 'hk ld'); assert.equal(T.partName('Audio 4_12'), 'audio'); assert.equal(T.partName('Verse'), 'verse')
})

test('the list filters, sorts and groups', () => {
  const takes = [
    take('HK LD_02', { recordedAt: '2018-05-05T22:14:03', position: 10, duration: 20 }), take('HK LD_10', { recordedAt: '2018-05-06T01:00:00', position: 10.4, duration: 25 }),
    take('ADLIB_01', { recordedAt: '2018-05-05T23:00:00', position: 40, duration: 5 }), take('Loose', { duration: 8 }),
  ], facts = { 'HK LD_02': { sung: 4, peak: -6 }, 'HK LD_10': { sung: 18, peak: -3 } }
  const see = (o, notes = new Map()) => T.arrangeTakes(takes, { ...T.PLAIN_VIEW, ...o }, facts, notes, (id) => id === 'HK LD_02').map((g) => [g.title, g.takes.map((t) => t.id)])
  assert.deepEqual(see({}), [[null, ['HK LD_02', 'HK LD_10', 'ADLIB_01', 'Loose']]])
  assert.deepEqual(see({ sort: 'newest' })[0][1], ['HK LD_10', 'ADLIB_01', 'HK LD_02', 'Loose']); assert.deepEqual(see({ sort: 'oldest' })[0][1], ['HK LD_02', 'ADLIB_01', 'HK LD_10', 'Loose'])
  assert.deepEqual(see({ sort: 'sung' })[0][1].slice(0, 2), ['HK LD_10', 'HK LD_02']); assert.deepEqual(see({ sort: 'name' })[0][1], ['ADLIB_01', 'HK LD_02', 'HK LD_10', 'Loose'])
  assert.deepEqual(see({ unused: true })[0][1], ['HK LD_10', 'ADLIB_01', 'Loose']); assert.deepEqual(see({ parts: ['adlib'] })[0][1], ['ADLIB_01']); assert.deepEqual(see({ parts: ['harmony'] }), [])
  assert.deepEqual(see({ tidy: true }, new Map([['HK LD_10', [{ badge: 'hot' }]], ['Loose', [{ badge: 'empty' }]]]))[0][1], ['HK LD_02', 'HK LD_10', 'ADLIB_01'])
  assert.deepEqual(see({ group: 'part' }), [['Leads', ['HK LD_02', 'HK LD_10', 'Loose']], ['Ad-libs', ['ADLIB_01']]])
  assert.deepEqual(see({ group: 'spot', sort: 'long' }), [['From 0:10', ['HK LD_10', 'HK LD_02']], ['From 0:40', ['ADLIB_01']], ['No place saved', ['Loose']]])
  const days = see({ group: 'day', sort: 'newest' }); assert.equal(days.length, 3); assert.deepEqual(days.map((d) => d[1].length), [1, 2, 1]); assert.equal(days[2][0], 'No date')
})
