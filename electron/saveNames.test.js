const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { uniqueDestPath, placeInLibrary } = require('./saveNames')

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unreleased-save-names-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const download = (contents) => {
    const tmp = path.join(dir, `${Math.random().toString(36).slice(2)}.download`)
    fs.writeFileSync(tmp, contents)
    return tmp
  }
  return { dir, download, names: () => fs.readdirSync(dir).sort(), read: (name) => fs.readFileSync(path.join(dir, name), 'utf8') }
}

test('a taken name gets a number', (t) => {
  const { dir } = setup(t)
  assert.equal(path.basename(uniqueDestPath(dir, 'song.mp3')), 'song.mp3')
  fs.writeFileSync(path.join(dir, 'song.mp3'), 'a')
  assert.equal(path.basename(uniqueDestPath(dir, 'song.mp3')), 'song (1).mp3')
})

test('downloads started together do not share a name', (t) => {
  const { dir } = setup(t)
  const inUse = new Set()
  const pick = () => { const p = uniqueDestPath(dir, 'stems.zip', inUse); inUse.add(p); return path.basename(p) }
  assert.deepEqual([pick(), pick(), pick()], ['stems.zip', 'stems (1).zip', 'stems (2).zip'])
})

test('a different song with the same title gets its own file', async (t) => {
  const { dir, download, names, read } = setup(t)
  await placeInLibrary(download('released version'), dir, 'Lucid Dreams', '.mp3')
  const second = await placeInLibrary(download('session version'), dir, 'Lucid Dreams', '.mp3')
  assert.equal(path.basename(second), 'Lucid Dreams (2).mp3')
  assert.deepEqual(names(), ['Lucid Dreams (2).mp3', 'Lucid Dreams.mp3'])
  assert.equal(read('Lucid Dreams.mp3'), 'released version')
  assert.equal(read('Lucid Dreams (2).mp3'), 'session version')
})

test('adding the same audio again reuses its file', async (t) => {
  const { dir, download, names } = setup(t)
  await placeInLibrary(download('one'), dir, 'Song', '.mp3')
  await placeInLibrary(download('two'), dir, 'Song', '.mp3')
  assert.equal(path.basename(await placeInLibrary(download('one'), dir, 'Song', '.mp3')), 'Song.mp3')
  assert.equal(path.basename(await placeInLibrary(download('two'), dir, 'Song', '.mp3')), 'Song (2).mp3')
  assert.deepEqual(names(), ['Song (2).mp3', 'Song.mp3'])
})

test('a copy whose tags were edited is not replaced', async (t) => {
  const { dir, download, read } = setup(t)
  const first = await placeInLibrary(download('one'), dir, 'Song', '.mp3')
  fs.writeFileSync(first, 'one with my tags')
  await placeInLibrary(download('one'), dir, 'Song', '.mp3')
  assert.equal(read('Song.mp3'), 'one with my tags')
})
