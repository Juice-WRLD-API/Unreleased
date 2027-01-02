// Sessions opened from this device: loose files read like a zip, and projects whose session was picked again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { studioModule, HEADLESS } from './studio-load.mjs'

const D = await studioModule('lib/studio/deviceSession.ts', HEADLESS), Z = await studioModule('lib/remoteZip.ts', HEADLESS)
const bytes = (n, k) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + k) & 255)
const files = [['Audio Files/HK LD_01.wav', 90000, 1], ['Audio Files/ä 02.wav', 3, 2], ['empty.wav', 0, 3], ['Song.ptx', 40000, 4]].map(([path, n, k]) => ({ path, data: bytes(n, k), file: new Blob([bytes(n, k)]) }))

test('files in a folder read back exactly, whole and by their first bytes', async () => {
  const zip = D.filesAsZip(files)
  assert.deepEqual(zip.entries.map((e) => [e.name, e.size]), files.map((f) => [f.path, f.data.length]))
  for (const [i, f] of files.entries()) assert.deepEqual(new Uint8Array(await Z.readEntry(zip, zip.entries[i])), f.data, f.path)
  const heads = await Z.readEntryHeads(zip, zip.entries, 1000)
  for (const [i, f] of files.entries()) if (f.data.length) assert.deepEqual(heads.get(zip.entries[i]), f.data.slice(0, 1000), f.path)
})

test('any stretch of the made-up zip is what the whole of it says', async () => {
  const zip = D.filesAsZip(files), all = new Uint8Array(await zip.local.slice(0, zip.size).arrayBuffer())
  for (const [a, b] of [[0, 10], [50, 200], [89990, 90200], [zip.size - 5, zip.size + 50], [90020, 90021]]) assert.deepEqual(new Uint8Array(await zip.local.slice(a, b).arrayBuffer()), all.slice(a, b), `${a}-${b}`)
})

test('a project finds its takes again under another folder, and leaves the rest alone', () => {
  const clip = (takeId) => ({ id: takeId, takeId, start: 0, offset: 0, length: 1 }), t = (id) => ({ id, name: id })
  const p = { imports: [{ id: 'mine' }], takeNames: { 'Song/Audio Files/a.wav': 'Hook' }, reference: { takeId: 'Song/Bounced Files/mix.wav', offset: 1 }, tracks: [{ clips: [clip('Song/Audio Files/a.wav'), clip('mine'), clip('Song/Audio Files/lost.wav'), clip('Song/x/same.wav')] }] }
  const q = D.matchTakes(p, [t('Audio Files/a.wav'), t('Bounced Files/mix.wav'), t('1/same.wav'), t('2/same.wav')])
  assert.deepEqual(q.tracks[0].clips.map((c) => c.takeId), ['Audio Files/a.wav', 'mine', 'Song/Audio Files/lost.wav', 'Song/x/same.wav'])
  assert.deepEqual(q.takeNames, { 'Audio Files/a.wav': 'Hook' }); assert.deepEqual(q.reference, { takeId: 'Bounced Files/mix.wav', offset: 1 })
  assert.equal(D.matchTakes(p, [t('Song/Audio Files/a.wav'), t('Song/Bounced Files/mix.wav')]), p, 'nothing to change')
  assert.equal(D.isDeviceSession('device:abc/Song.zip'), true); assert.equal(D.isDeviceSession('Studio Sessions/Song.zip'), false)
})
