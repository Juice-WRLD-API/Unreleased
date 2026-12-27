const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { backupKept, setOnRestored, loadOfflineLibraryFile, updateOfflineLibraryFile, createTrackHolds, pruneUnreferencedTracks } = require('./offlineLibrary')

test('download completions merge into the latest offline library index', async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unreleased-offline-library-'))
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }))
  const dataPath = path.join(tempDir, 'offline-library.json')

  updateOfflineLibraryFile(dataPath, (library) => {
    library.playlists.favorites = { songIds: ['jw-existing'], name: 'Favorites' }
  })

  const finishDownload = async (id, delay) => {
    await new Promise((resolve) => setTimeout(resolve, delay))
    updateOfflineLibraryFile(dataPath, (library) => {
      library.tracks[id] = { localPath: path.join(tempDir, `${id}.mp3`) }
    })
  }

  await Promise.all([
    finishDownload('jw-first', 20),
    finishDownload('jw-second', 0),
  ])

  const library = loadOfflineLibraryFile(dataPath)
  assert.deepEqual(Object.keys(library.tracks).sort(), ['jw-first', 'jw-second'])
  assert.deepEqual(library.playlists.favorites.songIds, ['jw-existing'])
})

test('an unchanged index is parsed once, and a change on disk is read fresh', (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unreleased-offline-library-'))
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }))
  const dataPath = path.join(tempDir, 'offline-library.json')

  updateOfflineLibraryFile(dataPath, (library) => {
    library.tracks['jw-1'] = { localPath: 'a.mp3' }
  })
  assert.equal(loadOfflineLibraryFile(dataPath), loadOfflineLibraryFile(dataPath))

  fs.writeFileSync(dataPath, JSON.stringify({ tracks: { 'jw-2': { localPath: 'bb.mp3' } }, playlists: {} }))
  assert.deepEqual(Object.keys(loadOfflineLibraryFile(dataPath).tracks), ['jw-2'])
})

test('an unreadable index is left untouched and is not cached as empty', async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unreleased-offline-library-'))
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }))
  const dataPath = path.join(tempDir, 'offline-library.json')
  const broken = '{"tracks":{"jw-1":{"localPath":"a.mp3"}},"playlists":'
  fs.writeFileSync(dataPath, broken)

  assert.throws(() => loadOfflineLibraryFile(dataPath))
  assert.throws(() => updateOfflineLibraryFile(dataPath, (library) => {
    library.tracks['jw-2'] = { localPath: 'b.mp3' }
  }))
  assert.equal(fs.readFileSync(dataPath, 'utf8'), broken)

  fs.writeFileSync(dataPath, JSON.stringify({ tracks: { 'jw-1': { localPath: 'a.mp3' } }, playlists: {} }))
  assert.deepEqual(Object.keys(loadOfflineLibraryFile(dataPath).tracks), ['jw-1'])
  await backupKept(dataPath)
})

test('a damaged index goes back to the last good copy, and is kept beside it', async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unreleased-offline-library-'))
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }))
  const dataPath = path.join(tempDir, 'offline-library.json')
  const good = JSON.stringify({ tracks: { 'jw-1': { localPath: 'a.mp3' } }, playlists: { p: { songIds: ['jw-1'] } } })
  fs.writeFileSync(dataPath, good)
  loadOfflineLibraryFile(dataPath)
  await backupKept(dataPath)

  const broken = good.slice(0, 40)
  fs.writeFileSync(dataPath, broken)
  let aside = null
  setOnRestored((p) => { aside = p })
  t.after(() => setOnRestored(() => {}))
  assert.deepEqual(Object.keys(loadOfflineLibraryFile(dataPath).tracks), ['jw-1'])
  assert.equal(fs.readFileSync(dataPath, 'utf8'), good)
  assert.equal(fs.readFileSync(aside, 'utf8'), broken)

  updateOfflineLibraryFile(dataPath, (library) => { library.tracks['jw-2'] = { localPath: 'b.mp3' } })
  assert.deepEqual(Object.keys(loadOfflineLibraryFile(dataPath).tracks).sort(), ['jw-1', 'jw-2'])
})

test('an empty index never takes the place of a copy with songs in it', async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unreleased-offline-library-'))
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }))
  const dataPath = path.join(tempDir, 'offline-library.json')
  fs.writeFileSync(dataPath, JSON.stringify({ tracks: {}, playlists: {} }))
  loadOfflineLibraryFile(dataPath)
  await backupKept(dataPath)
  assert.deepEqual(fs.readdirSync(tempDir), ['offline-library.json'])
})

test('a mutation that throws leaves the index as it is on disk', (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unreleased-offline-library-'))
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }))
  const dataPath = path.join(tempDir, 'offline-library.json')

  updateOfflineLibraryFile(dataPath, (library) => {
    library.tracks['jw-1'] = { localPath: 'a.mp3' }
  })
  assert.throws(() => updateOfflineLibraryFile(dataPath, (library) => {
    library.tracks['jw-2'] = { localPath: 'b.mp3' }
    throw new Error('stop')
  }))
  assert.deepEqual(Object.keys(loadOfflineLibraryFile(dataPath).tracks), ['jw-1'])
})

test('a prune spares the songs a download is still collecting', () => {
  const library = {
    tracks: { 'jw-1': { localPath: '1' }, 'jw-2': { localPath: '2' }, 'jw-3': { localPath: '3' }, 'jw-9': { localPath: '9' } },
    playlists: { individual: { songIds: ['jw-9'] } },
  }
  const holds = createTrackHolds()
  const deleted = []
  const prune = () => pruneUnreferencedTracks(library, holds, (track) => deleted.push(track.localPath))

  const token = holds.hold(['jw-1', 'jw-2'], 1)
  prune()
  assert.deepEqual(deleted, ['3'])
  assert.deepEqual(Object.keys(library.tracks), ['jw-1', 'jw-2', 'jw-9'])

  // Its list is saved before the hold ends, and that keeps them from then on.
  library.playlists['api-5'] = { songIds: ['jw-1'] }
  holds.release(token)
  prune()
  assert.deepEqual(deleted, ['3', '2'])
})

test('a song held twice stays until both let go, and a closed window lets go of its own', () => {
  const holds = createTrackHolds()
  const first = holds.hold(['jw-1'], 1)
  holds.hold(['jw-1', 'jw-2'], 2)
  holds.release(first)
  assert.equal(holds.has('jw-1'), true)
  holds.releaseOwner(2)
  assert.equal(holds.has('jw-1'), false)
  assert.equal(holds.has('jw-2'), false)
})
