// Studio: opening on the engineer's Pro Tools session (lib/studio/engineer.ts).
// Real sessions to read, if there are any: STUDIO_PTX=<folder of folders with .ptx + files.json>.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { studioModule } from './studio-load.mjs'

const E = await studioModule('lib/studio/engineer.ts')
const { parsePtx } = await studioModule('lib/studio/ptx.ts')

const entry = (name, size = 1e6) => ({ name, method: 0, compressedSize: size, size, localHeaderOffset: 0, isDir: name.endsWith('/') })
const take = (id, o = {}) => ({ id, name: id.split('/').pop(), kind: 'take', entries: [entry(`${id}.wav`)], channels: 1, sampleRate: 48000, duration: 100, position: 0, rawTimeRef: null, ...o })
const clip = (file, start, length, offset = 0, name = '') => ({ name, file, start, offset, length })

test('finds the sessions in a zip, the newest real one first and backups last', () => {
  const found = E.engineerFiles([
    entry('S/song v1.ptx'), entry('S/song v10.ptx'), entry('S/song v9.ptx'), entry('S/Session File Backups/song v10.bak.003.ptx'),
    entry('__MACOSX/S/._song v1.ptx'), entry('S/._song.ptx'), entry('S/Audio Files/a.wav'), entry('S/empty.ptx', 0),
  ])
  assert.deepEqual(found.map((f) => [f.name, f.backup]), [['song v10', false], ['song v9', false], ['song v1', false], ['song v10.bak.003', true]])
})

test('a clip on top of another hides it, and what sticks out behind plays on', () => {
  const out = E.layered([clip(0, 0, 1000), clip(1, 400, 200)])
  assert.deepEqual(out.map((c) => [c.file, c.start, c.offset, c.length]), [[0, 0, 0, 400], [1, 400, 0, 200], [0, 600, 600, 400]])
  assert.equal(E.layered([clip(0, 0, 100), clip(1, 100, 100)]).length, 2)
  assert.deepEqual(E.layered([clip(0, 50, 100), clip(1, 0, 400)]).map((c) => c.file), [1, 0, 1])
})

const session = {
  version: 12, sampleRate: 48000, bpm: 120, markers: [{ name: 'Hook', at: 4 }],
  files: [{ name: 'LD_01.wav', length: 1 }, { name: 'BEAT 147BPM.L.wav', length: 1 }, { name: 'gone.wav', length: 1 }],
  tracks: [
    { name: 'LEAD', channels: 1, clips: [clip(0, 48000, 96000, 24000, 'LD_01-02'), clip(2, 200000, 100)] },
    { name: 'Audio 1', channels: 2, clips: [clip(1, 24000, 480000)] },
    { name: 'empty', channels: 1, clips: [] },
  ],
}
const takes = [
  take('S/Audio Files/LD_01'), take('Old/Audio Files/LD_01'),
  take('S/Audio Files/BEAT 147BPM', { kind: 'beat', entries: [entry('S/Audio Files/BEAT 147BPM.L.wav'), entry('S/Audio Files/BEAT 147BPM.R.wav')], channels: 2 }),
]

test('pairs recordings with takes, nearest folder first, and says what is missing', () => {
  const plan = E.planEngineer(session, takes, 'S/song.ptx', 147)
  assert.deepEqual(plan.takeOf.map((t) => t?.id), ['S/Audio Files/LD_01', 'S/Audio Files/BEAT 147BPM', undefined])
  assert.deepEqual(plan.missingFiles, ['gone.wav'])
  assert.deepEqual(plan.tracks.map((t) => [t.name, t.clips, t.missing]), [['LEAD', 2, 1], ['Audio 1', 1, 0]])
  assert.equal(plan.bpm, 147, 'Pro Tools’ default 120 gives way to the beat’s name')
  assert.equal(E.planEngineer({ ...session, bpm: 98.5 }, takes, 'S/song.ptx', 147).bpm, 98.5)
  assert.equal(E.engineerBytes(plan, new Set([1]), takes), 2e6)
})

test('becomes lanes: the beat on top, clips in seconds, grid on the beat', () => {
  const plan = E.planEngineer(session, takes, 'S/song.ptx', 147)
  const p = E.applyEngineer({ v: 1, id: 'p', tracks: [{ id: 'x', name: 'old', clips: [] }], folders: [{ id: 'f', name: 'F' }], bpm: null, gridOffset: 0 }, plan, new Set([0, 1]), false)
  assert.deepEqual(p.tracks.map((t) => [t.name, t.role]), [['Audio 1', 'beat'], ['LEAD', undefined]])
  const c = p.tracks[1].clips
  assert.equal(c.length, 1)
  assert.deepEqual([c[0].start, c[0].offset, c[0].length, c[0].name], [1, 0.5, 2, 'LD_01-02'])
  assert.equal(p.gridOffset, 0.5)
  assert.equal(p.bpm, 147)
  assert.equal(p.folders, undefined)
  assert.deepEqual(p.markers.map((m) => [m.name, m.at, m.section]), [['Hook', 4, true]])
})

test('can sit under what is already there', () => {
  const plan = E.planEngineer(session, takes, 'S/song.ptx', 147)
  const mine = { v: 1, id: 'p', bpm: 90, gridOffset: 0, tracks: [{ id: 'b', name: 'Beat', role: 'beat', clips: [{ id: 'c' }] }, { id: 'e', name: 'empty', clips: [] }] }
  const p = E.applyEngineer(mine, plan, new Set([0, 1]), true)
  assert.deepEqual(p.tracks.map((t) => [t.name, t.role]), [['Beat', 'beat'], ['Audio 1', undefined], ['LEAD', undefined]])
  assert.equal(p.bpm, 90)
})

const real = process.env.STUDIO_PTX
test('real sessions', { skip: !real || !existsSync(real) }, () => {
  for (const dir of readdirSync(real)) {
    const files = join(real, dir, 'files.json')
    if (!existsSync(files)) continue
    const entries = JSON.parse(readFileSync(files, 'utf8')).map((f) => entry(f.name, f.size))
    const all = new Map()
    for (const e of entries) if (/\.(wav|aif|aiff|mp3)$/i.test(e.name) && e.size && !/__MACOSX|\/\._/.test(e.name)) {
      const id = e.name.replace(/\.([LR])\.wav$/i, '')
      all.has(id) ? all.get(id).entries.push(e) : all.set(id, take(id, { entries: [e], name: id.split('/').pop(), duration: 1e5 }))
    }
    for (const n of readdirSync(join(real, dir)).filter((x) => x.endsWith('.ptx'))) {
      const s = parsePtx(new Uint8Array(readFileSync(join(real, dir, n))))
      const at = entries.find((e) => e.name.endsWith(`/${n}`))?.name ?? n
      const plan = E.planEngineer(s, [...all.values()], at, null), pick = new Set(plan.tracks.map((t) => t.index))
      const p = E.applyEngineer({ v: 1, id: 'p', tracks: [], bpm: null, gridOffset: 0 }, plan, pick, false)
      const clips = p.tracks.flatMap((t) => t.clips), was = s.tracks.reduce((a, t) => a + t.clips.length, 0)
      for (const t of p.tracks) for (let i = 1; i < t.clips.length; i++) assert.ok(t.clips[i].start >= t.clips[i - 1].start + t.clips[i - 1].length - 1e-6, `${n}: ${t.name} overlaps`)
      console.log(`${n}: ${p.tracks.length} lanes, ${clips.length} of ${was} clips, ${plan.missingFiles.length} files missing, bpm ${s.bpm} -> ${p.bpm}, grid ${p.gridOffset.toFixed(3)}, beat ${p.tracks[0]?.role ? p.tracks[0].name : '-'}, ${p.markers?.length ?? 0} markers`)
    }
  }
})
