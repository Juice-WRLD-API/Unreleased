// Templates, and one project's mix put on another.
import test from 'node:test'
import assert from 'node:assert/strict'
import { studioModule, HEADLESS } from './studio-load.mjs'

const T = await studioModule('lib/studio/templates.ts', HEADLESS)
const lane = (id, name, more = {}) => ({ id, name, gain: 1, muted: false, solo: false, clips: [], ...more })
const clip = (id) => ({ id, takeId: id, start: 1, offset: 0, length: 2, gain: 1, fadeIn: 0, fadeOut: 0 })
const song = (more) => ({ v: 1, id: 'p', name: 'Song', zipPath: 'a.zip', bpm: 90, gridOffset: 0.3, masterGain: 0.9, tracks: [], createdAt: 1, updatedAt: 1, ...more })
const ids = (s) => [...s.tracks, ...(s.buses ?? [])].flatMap((x) => [x.id, ...(x.rack ?? []).map((f) => f.id)]).concat((s.folders ?? []).map((f) => f.id), (s.masterRack ?? []).map((f) => f.id))
/** Every bus, folder and effect a strip names is there. */
const sound = (p) => {
  const buses = new Set((p.buses ?? []).map((b) => b.id)), folders = new Set((p.folders ?? []).map((f) => f.id))
  for (const s of [...p.tracks, ...(p.buses ?? [])]) {
    if (s.out) assert.ok(buses.has(s.out), `${s.name} plays into a bus that isn't there`)
    for (const d of s.sends ?? []) assert.ok(buses.has(d.to), `${s.name} sends to a bus that isn't there`)
    if (s.folder) assert.ok(folders.has(s.folder))
    for (const a of s.auto ?? []) { const [kind, id] = a.to.split(':'); if (kind === 'fx') assert.ok(s.rack?.some((f) => f.id === id)); if (kind === 'send') assert.ok(s.sends?.some((d) => d.to === id)) }
  }
  const all = ids(p); assert.equal(new Set(all).size, all.length, 'an id is used twice')
}
const mixed = song({
  key: { root: 2, scale: 1 }, echoNote: '1/4', markers: [{ id: 'm', at: 1, name: 'Hook' }], folders: [{ id: 'f', name: 'Vocals' }], masterRack: [{ id: 'ml', type: 'limiter' }], masterAuto: [{ id: 'ma', to: 'gain', pts: [] }],
  buses: [{ id: 'rv', name: 'Reverb', gain: 1, muted: false, solo: false, rack: [{ id: 're', type: 'reverb' }] }, { id: 'vx', name: 'Voices', gain: 0.8, muted: false, solo: false, sends: [{ to: 'rv', level: 0.1 }] }],
  tracks: [
    lane('b', 'Beat', { clips: [clip('c1')], muted: true }),
    lane('l', 'Lead', { folder: 'f', gain: 0.7, pan: 0.1, out: 'vx', rack: [{ id: 'eq', type: 'eq', p: { a: -3 } }, { id: 'tn', type: 'tune', p: { key: 2, scale: 1 } }], sends: [{ to: 'rv', level: 0.4 }], auto: [{ id: 'a1', to: 'fx:eq:a', pts: [{ t: 0, v: 1 }] }], clips: [clip('c2')], solo: true, plugins: [{ id: 'pl', path: 'x', cid: 'y', name: 'z', state: 'QQ' }] }),
    lane('d', 'Double 1', { folder: 'f', gain: 0.5, out: 'vx', rack: [{ id: 'eq2', type: 'eq' }] }),
  ],
})

test('a template keeps the tracks and the mix, and nothing of the song', () => {
  const s = T.setupOf(mixed)
  assert.ok(s.tracks.every((t) => !t.clips.length && !t.auto && !t.muted && !t.solo)); assert.equal(s.tracks[0].role, 'beat')
  for (const k of ['markers', 'key', 'bpm', 'gridOffset', 'zipPath', 'masterAuto', 'name']) assert.ok(!(k in s), k)
  const blank = song({ id: 'n', name: 'New', zipPath: '', bpm: null, tracks: [lane('q', 'Vocals 1')], folders: [{ id: 'g', name: 'Vocals' }] })
  const a = T.startFrom(blank, s), b = T.startFrom(blank, s)
  sound(a); assert.equal(a.name, 'New'); assert.deepEqual(a.tracks.map((t) => t.name), ['Beat', 'Lead', 'Double 1']); assert.equal(a.tracks[1].plugins[0].state, 'QQ')
  assert.ok(!ids(a).some((x) => ids(b).includes(x) || ids(mixed).includes(x)), 'no id is shared')
  assert.equal(a.buses.find((x) => x.id === a.tracks[1].out).name, 'Voices')
})

test('every ready-made one holds together', () => {
  for (const r of T.READY_TEMPLATES) {
    const p = T.startFrom(song({ zipPath: '' }), r.make())
    sound(p); assert.ok(p.tracks.length >= 4, r.name); assert.equal(p.masterRack.at(-1).type, 'limiter')
  }
})

test('tracks find their match by name, then by part', () => {
  const p = song({ tracks: [lane('1', 'BEAT'), lane('2', 'Hook ld'), lane('3', 'dbl L'), lane('4', 'dbl R'), lane('5', 'Adlibs')] })
  assert.deepEqual(T.pairLanes(p, T.setupOf(mixed)), { 1: 'b', 2: 'l', 3: 'd', 4: 'd', 5: '' })
})

test('a mix goes on another song without touching its clips or the tracks left alone', () => {
  const own = { id: 'o1', name: 'Reverb', gain: 1, muted: false, solo: false, rack: [{ id: 'oe', type: 'reverb' }] }, gone = { ...own, id: 'o2', name: 'Old', rack: [] }
  const p = song({
    id: 't', key: { root: 9, scale: 1 }, buses: [own, gone],
    tracks: [lane('1', 'Beat', { clips: [clip('k')] }), lane('2', 'Lead', { clips: [clip('v')], rack: [{ id: 'x', type: 'comp' }], sends: [{ to: 'o2', level: 1 }], auto: [{ id: 'g', to: 'gain', pts: [{ t: 0, v: 1 }] }, { id: 'h', to: 'fx:x:ratio', pts: [] }, { id: 'i', to: 'send:o2', pts: [] }] }), lane('5', 'Adlibs', { sends: [{ to: 'o1', level: 0.3 }], gain: 0.2 })],
  })
  const before = structuredClone(p), q = T.mixFrom(p, T.setupOf(mixed), { 1: 'b', 2: 'l', 5: '' })
  sound(q); assert.deepEqual(p, before, 'the project handed in is untouched')
  assert.deepEqual(q.tracks.map((t) => [t.id, t.name, t.clips.length]), [['1', 'Beat', 1], ['2', 'Lead', 1], ['5', 'Adlibs', 0]])
  const lead = q.tracks[1]
  assert.deepEqual([lead.gain, lead.pan, lead.rack.map((f) => f.type), lead.auto.map((a) => a.to)], [0.7, 0.1, ['eq', 'tune'], ['gain']])
  assert.equal(lead.rack[1].p.key, 9, 'tuned to this song'); assert.deepEqual(q.tracks[2], before.tracks[2])
  assert.deepEqual(q.buses.map((b) => b.name), ['Reverb', 'Reverb 2', 'Voices']); assert.equal(q.masterRack[0].type, 'limiter')
  assert.equal(T.mixFrom(p, T.setupOf(mixed), {}, false).masterRack, undefined)
})
