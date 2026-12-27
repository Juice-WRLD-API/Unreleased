// Studio: edits to the arrangement (lib/studio/arrange.ts).
import test from 'node:test'
import assert from 'node:assert/strict'
import { studioModule, HEADLESS } from './studio-load.mjs'

const A = await studioModule('lib/studio/arrange.ts', HEADLESS)

const clip = (id, start, length, o = {}) => ({ id, takeId: 't', start, offset: 0, length, gain: 1, fadeIn: 0, fadeOut: 0, ...o })
const track = (id, clips, o = {}) => ({ id, name: id, clips, gain: 1, muted: false, solo: false, ...o })
const project = (tracks, o = {}) => ({ id: 'p', name: 'P', zipPath: 'z', tracks, bpm: 100, gridOffset: 0, masterGain: 1, ...o })
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-6, `${m ?? ''} ${a} vs ${b}`)
const shape = (p) => p.tracks.map((t) => [...t.clips].sort((a, b) => a.start - b.start).map((c) => [c.start, c.offset, c.length].map((x) => Math.round(x * 1e4) / 1e4)))

test('cutting keeps the audio where it was, at any speed, and joining puts it back', () => {
  const p = project([track('a', [clip('x', 2, 4, { offset: 1, speed: 2, fadeIn: 0.5, fadeOut: 0.4 })])])
  const cut = A.cutAt(p, ['x'], 3)
  assert.deepEqual(shape(cut), [[[2, 1, 1], [3, 3, 3]]])
  assert.deepEqual(cut.tracks[0].clips.map((c) => [c.fadeIn, c.fadeOut]), [[0.5, 0], [0, 0.4]])
  const { project: back, joined } = A.joinClips(cut, cut.tracks[0].clips.map((c) => c.id))
  assert.equal(joined, 1); assert.deepEqual(shape(back), shape(p)); assert.equal(back.tracks[0].clips[0].fadeOut, 0.4)
  assert.equal(A.cutAt(p, null, 9), p, 'nothing there, nothing changed')
  const apart = project([track('a', [clip('x', 0, 2), clip('y', 2, 2, { offset: 5 })])])
  assert.equal(A.joinClips(apart, ['x', 'y']).joined, 0, 'different parts of the take stay apart')
})

test('time cut out closes up, with automation, markers and the loop', () => {
  const p = project([
    track('a', [clip('x', 0, 10), clip('y', 12, 4)], { auto: [{ id: 'v', to: 'pan', pts: [{ t: 0, v: -1 }, { t: 10, v: 1 }, { t: 14, v: 0 }] }] }),
    track('b', [clip('z', 5, 2)]),
  ], { markers: [{ id: 'm', at: 5, name: 'gone' }, { id: 'n', at: 12, name: 'kept' }], loop: { start: 8, end: 12, on: true } })
  const q = A.cutTime(p, 4, 8)
  assert.deepEqual(shape(q), [[[0, 0, 4], [4, 8, 2], [8, 0, 4]], []])
  assert.deepEqual(q.tracks[0].auto[0].pts.map((x) => [x.t, +x.v.toFixed(3)]), [[0, -1], [4, -0.2], [4, 0.6], [6, 1], [10, 0]])
  assert.deepEqual(q.markers.map((m) => [m.name, m.at]), [['kept', 8]])
  assert.deepEqual(q.loop, { start: 4, end: 8, on: true })
  const r = A.insertTime(q, 4, 4)
  assert.deepEqual(shape(r)[0].map((c) => c[0]), [0, 8, 12])
  near(r.tracks[0].auto[0].pts.at(-1).t, 14)
})

test('a section played again brings its clips, automation and markers', () => {
  const p = project([track('a', [clip('x', 0, 12)], { auto: [{ id: 'v', to: 'gain', pts: [{ t: 4, v: 1 }, { t: 6, v: 0.5 }, { t: 8, v: 1 }] }] })], { markers: [{ id: 'h', at: 4, name: 'Hook', section: true }, { id: 'v', at: 8, name: 'Verse', section: true }] })
  const q = A.repeatTime(p, 4, 8)
  assert.deepEqual(shape(q), [[[0, 0, 8], [8, 4, 4], [12, 8, 4]]])
  assert.deepEqual(q.markers.map((m) => [m.name, m.at]), [['Hook', 4], ['Hook', 8], ['Verse', 12]])
  assert.equal(new Set(q.markers.map((m) => m.id)).size, 3)
  assert.ok(q.tracks[0].auto[0].pts.some((x) => Math.abs(x.t - 10) < 1e-9 && x.v === 0.5))
})

test('ripple delete moves only what comes after, on its own lane', () => {
  const p = project([track('a', [clip('x', 0, 2), clip('y', 3, 2), clip('z', 6, 1)]), track('b', [clip('w', 6, 1)])])
  assert.deepEqual(shape(A.rippleDelete(p, ['y'])), [[[0, 0, 2], [4, 0, 1]], [[6, 0, 1]]])
})

test('crossfades overlap clips, or finds a little audio past their edges when they only touch', () => {
  const p = project([track('a', [clip('x', 0, 4, { offset: 1 }), clip('y', 3, 4, { offset: 2 })])])
  const { project: q, made } = A.crossfade(p, ['x', 'y'], () => 60)
  assert.equal(made, 1)
  assert.deepEqual(q.tracks[0].clips.map((c) => [c.fadeIn, c.fadeOut]), [[0, 1], [1, 0]])
  const touch = project([track('a', [clip('x', 0, 4), clip('y', 4, 4, { offset: 2 })])])
  const { project: r } = A.crossfade(touch, ['x', 'y'], () => 60)
  const [a, b] = r.tracks[0].clips
  near(a.start + a.length - b.start, 0.02); near(b.offset, 1.99)
  assert.equal(A.crossfade(project([track('a', [clip('x', 0, 1), clip('y', 4, 1)])]), ['x', 'y'], () => 60).made, 0)
})

test('silence comes out, the sung parts stay where they are', () => {
  const rate = 200, peaks = new Float32Array(20 * rate)
  for (let i = 2 * rate; i < 5 * rate; i++) peaks[i] = 0.5
  for (let i = 5.2 * rate; i < 7 * rate; i++) peaks[i] = 0.4
  for (let i = 12 * rate; i < 14 * rate; i++) peaks[i] = 0.3
  peaks[9 * rate] = 0.4
  const out = A.stripSilence(clip('x', 100, 18, { offset: 1 }), peaks, rate)
  assert.equal(out.length, 2)
  near(out[0].start, 100 + 1 - 0.06); near(out[0].offset, 2 - 0.06); assert.ok(Math.abs(out[0].length - 5.12) < 0.02)
  near(out[1].offset - out[1].start, 1 - 100)
  assert.equal(A.stripSilence(clip('x', 0, 2, { offset: 2.5 }), peaks, rate).length, 1)
})

test('automation goes with clips that move on their lane', () => {
  const p = project([track('a', [clip('x', 0, 4), clip('y', 10, 4)], { auto: [{ id: 'v', to: 'gain', pts: [{ t: 1, v: 1 }, { t: 3, v: 0.2 }, { t: 11, v: 0.9 }] }] })])
  const q = { ...p, tracks: [{ ...p.tracks[0], clips: [clip('x', 5, 4), p.tracks[0].clips[1]] }] }
  assert.deepEqual(A.carryAuto(p, q).tracks[0].auto[0].pts.map((x) => x.t), [6, 8, 11])
  const other = { ...p, tracks: [{ ...p.tracks[0], clips: [clip('x', 0, 3), p.tracks[0].clips[1]] }] }
  assert.equal(A.carryAuto(p, other), other, 'trimming leaves it alone')
})

test('clips copied into another project bring their files, or say what stays behind', () => {
  const from = project([track('a', [clip('x', 3, 2, { takeId: 'imp', group: 'g' })]), track('b', [clip('y', 4, 2, { takeId: 'zip/one', group: 'g' })])], { imports: [{ id: 'imp', name: 'mine.wav' }, { id: 'other' }], takeNames: { imp: 'Mine' } })
  const copy = A.copyClips(from, ['x', 'y'])
  const to = project([track('q', [])], { zipPath: 'other', name: 'Q' })
  const { project: q, ids, left } = A.pasteClips(to, copy, 20, 0, () => false)
  assert.deepEqual([ids.length, left], [1, 1])
  assert.deepEqual(q.imports.map((x) => x.id), ['imp']); assert.equal(q.takeNames.imp, 'Mine'); near(q.tracks[0].clips[0].start, 20)
  const tracksThere = (names) => (laneName) => A.laneFor(project(names.map((n, i) => ({ ...track(String(i), []), name: n }))), { ...copy, clips: [{ ...copy.clips[0], lane: 0, laneName }] })
  const at = tracksThere(['Beat', 'Vocals 1', 'Lead']); assert.deepEqual([at('Lead'), at('Hook dbl'), at('The beat')], [2, 1, 0])
  const same = A.pasteClips(from, copy, 20, 1, () => true)
  assert.equal(same.project.tracks.length, 3); assert.equal(same.project.tracks[2].name, 'b')
  const g = same.ids.map((id) => same.project.tracks.flatMap((t) => t.clips).find((c) => c.id === id).group)
  assert.ok(g[0] === g[1] && g[0] !== 'g')
})

test('sections run to the next one, and a second verse gets its number', () => {
  let p = project([])
  p = A.addMarker(p, 8, { name: 'Hook', section: true }).project
  p = A.addMarker(p, 0, { name: A.sectionName(p, 'Verse'), section: true }).project
  p = A.addMarker(p, 16, { name: A.sectionName(p, 'Verse'), section: true }).project
  p = A.addMarker(p, 3).project
  assert.deepEqual(A.sectionsOf(p, 30).map((s) => [s.m.name, s.from, s.to]), [['Verse', 0, 8], ['Hook', 8, 16], ['Verse 2', 16, 30]])
})

test('several clips trim together, each only as far as its take goes', () => {
  const p = project([track('a', [clip('x', 2, 4, { offset: 1 }), clip('y', 10, 1, { offset: 0.2, fadeOut: 0.8 })]), track('b', [clip('z', 3, 2, { offset: 2, speed: 2 }), clip('other', 8, 1)])])
  const ids = ['x', 'y', 'z'], long = () => 6
  assert.deepEqual(shape(A.trimClips(p, ids, 'start', -0.5, long)), [[[1.5, 0.5, 4.5], [9.8, 0, 1.2]], [[2.5, 1, 2.5], [8, 0, 1]]])
  const shut = A.trimClips(p, ids, 'end', -0.96, long)
  assert.deepEqual(shape(shut), [[[2, 1, 3.04], [10, 0.2, 0.05]], [[3, 2, 1.04], [8, 0, 1]]])
  near(shut.tracks[0].clips[1].fadeOut, 0.05, 'the fade fits the clip')
  assert.deepEqual(shape(A.trimClips(p, ids, 'end', 99, long)), [[[2, 1, 5], [10, 0.2, 5.8]], [[3, 2, 2], [8, 0, 1]]], 'the take of z is already used up')
  assert.equal(A.trimClips(p, ids, 'end', 0, long), p)
})

test('clips line up with the grid, a group as one', () => {
  const p = project([track('a', [clip('x', 1.1, 1), clip('g1', 3.3, 1, { group: 'g' })]), track('b', [clip('g2', 3.5, 1, { group: 'g' }), clip('far', 0.2, 1)])], { gridOffset: 0.05 })
  const snap = (t) => 0.05 + Math.round((t - 0.05) / 0.6) * 0.6
  assert.deepEqual(shape(A.lineUp(p, ['x', 'g2'], snap)), [[[1.25, 0, 1], [3.05, 0, 1]], [[0.2, 0, 1], [3.25, 0, 1]]])
  const on = A.lineUp(p, ['x'], snap); assert.equal(A.lineUp(on, ['x'], snap), on, 'already there')
})

test('a length is told in whole bars, or parts of one', () => {
  assert.deepEqual([9.4, 2.3, 1.9, 1.2, 0.5].map((s) => A.barsNear(s, 2.4)), [4, 1, 1, 0.5, 0.25])
})
