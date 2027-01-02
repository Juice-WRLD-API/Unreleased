// Studio: edits to the mixer (lib/studio/mix.ts), effect copies and the names history gives steps.
import test from 'node:test'
import assert from 'node:assert/strict'
import { studioModule, HEADLESS } from './studio-load.mjs'

const M = await studioModule('lib/studio/mix.ts')
const S = await studioModule('lib/sessionMaker.ts', HEADLESS)
const H = await studioModule('lib/studio/history.ts')
const T = await studioModule('lib/studio/tempo.ts')

const track = (id, o = {}) => ({ id, name: id, clips: [], gain: 1, muted: false, solo: false, ...o })
const project = (o = {}) => ({ id: 'p', name: 'P', tracks: [track('a'), track('b'), track('c')], bpm: 100, gridOffset: 0, masterGain: 1, ...o })

test('an effect goes in, moves to another strip with its automation, and comes out', () => {
  let p = project({ key: { root: 9, scale: 'minor' } })
  const tune = M.makeEffect(p, 'tune')
  assert.equal(tune.p.key, 9)
  p = M.addEffect(p, 'a', tune)
  p = M.openAuto(p, 'a', `fx:${tune.id}:amount`)
  assert.equal(M.rackOf(p, 'a').length, 1)
  p = M.moveEffect(p, 'a', tune.id, 'b', 0)
  assert.equal(M.rackOf(p, 'a').length, 0)
  assert.equal(M.rackOf(p, 'b')[0].id, tune.id)
  assert.deepEqual([M.autoOfHost(p, 'a').length, M.autoOfHost(p, 'b').length], [0, 1])
  p = M.removeEffect(p, 'b', tune.id)
  assert.deepEqual([M.rackOf(p, 'b').length, M.autoOfHost(p, 'b').length], [0, 0])
})

test("the master's limiter stays last", () => {
  let p = M.addEffect(project(), M.MASTER, M.makeEffect(project(), 'limiter'))
  p = M.addEffect(p, M.MASTER, M.makeEffect(p, 'eq'))
  assert.deepEqual(M.rackOf(p, M.MASTER).map((f) => f.type), ['eq', 'limiter'])
})

test('buses: grouping, no loops, and nothing left pointing at one that goes', () => {
  let { project: p, id: vox } = M.groupStrips(project(), ['a', 'b'], 'Vocals')
  assert.deepEqual(p.tracks.map((t) => t.out), [vox, vox, undefined])
  let all; ({ project: p, id: all } = M.groupStrips(p, [vox], 'All'))
  assert.equal(M.stripOf(p, vox).out, all)
  assert.equal(M.canFeed(p, all, vox), false, 'the bus it feeds must not feed it back')
  assert.equal(M.canFeed(p, 'c', vox), true)
  let sub; ({ project: p, id: sub } = M.groupStrips(p, ['a', 'b'], 'Leads'))
  assert.equal(M.stripOf(p, sub).out, vox, 'a group within a group goes where its strips went')
  p = M.setSend(p, 'c', vox, { level: 0.3, pre: true })
  assert.deepEqual(p.tracks[2].sends, [{ to: vox, level: 0.3, pre: true }])
  p = M.removeBus(p, vox)
  assert.equal(p.tracks[2].sends, undefined)
  assert.ok(![...p.tracks, ...p.buses].some((s) => s.out === vox))
})

test('copying effects takes the rack along, with ids of its own', () => {
  let p = M.addEffect(project(), 'a', M.makeEffect(project(), 'comp'))
  p = M.openAuto(M.addEffect(p, 'b', M.makeEffect(p, 'eq')), 'b', `fx:${'x'}:low`)
  p = M.openAuto(p, 'b', 'gain')
  assert.ok(S.hasEffects(p.tracks[0]))
  const q = S.pasteEffects(p, ['b', 'c'], S.copyEffects(p.tracks[0]))
  const ids = q.tracks.map((t) => t.rack?.[0].id)
  assert.equal(new Set(ids).size, 3)
  assert.deepEqual(q.tracks[1].rack.map((f) => f.type), ['comp'])
  assert.deepEqual(q.tracks[1].auto.map((a) => a.to), ['gain'], 'automation of effects that went is gone, the volume stays')
})

test('history says what changed', () => {
  const clip = (id, o = {}) => ({ id, takeId: 'lead', start: 1, offset: 0, length: 4, gain: 1, fadeIn: 0, fadeOut: 0, ...o })
  const p = project({ tracks: [track('a', { clips: [clip('1'), clip('2', { start: 6 })] }), track('b')] })
  const with1 = (o) => ({ ...p, tracks: [{ ...p.tracks[0], clips: [{ ...p.tracks[0].clips[0], ...o }, p.tracks[0].clips[1]] }, p.tracks[1]] })
  const say = (q) => H.describeChange(p, q, (id) => ({ lead: 'HK LD_01' })[id])
  assert.equal(say(with1({ start: 2 })), 'Move HK LD_01')
  assert.equal(say(with1({ muted: true })), 'Mute HK LD_01')
  assert.equal(say(with1({ length: 3 })), 'Trim HK LD_01')
  assert.equal(say(with1({ gain: 0.5 })), 'Volume of HK LD_01')
  assert.equal(say(with1({ pitch: 2 })), 'Speed and pitch of HK LD_01')
  assert.equal(say({ ...p, tracks: [{ ...p.tracks[0], clips: [clip('1', { length: 2 }), clip('3', { start: 3, length: 2 }), p.tracks[0].clips[1]] }, p.tracks[1]] }), 'Split HK LD_01')
  assert.equal(say({ ...p, tracks: [{ ...p.tracks[0], clips: [] }, p.tracks[1]] }), 'Delete 2 clips')
  assert.equal(say({ ...p, tracks: [{ ...p.tracks[0], gain: 0.4 }, p.tracks[1]] }), 'Volume of a')
  assert.equal(say({ ...p, bpm: 152.5 }), 'Tempo to 152.5 BPM')
  assert.equal(say({ ...p, tracks: [p.tracks[1], p.tracks[0]] }), 'Move tracks')
})

test('tapping finds the tempo, one late tap or not, and starts over after a pause', () => {
  const t = new T.Tapper()
  let bpm = null
  for (let i = 0; i < 9; i++) bpm = t.tap(10 + i * 0.4 + (i === 4 ? 0.13 : 0))
  assert.ok(Math.abs(bpm - 150) < 1.5, String(bpm))
  assert.equal(t.tap(40), null)
  t.tap(40.6); assert.ok(Math.abs(t.tap(41.2) - 100) < 0.2)
})
