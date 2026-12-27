// How the Library makes albums out of files on this computer.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const file = path.join(__dirname, '../src/renderer/src/lib/localAlbums.ts')
const mod = { exports: {} }
vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 } }).outputText, { module: mod, exports: mod.exports })
const { localAlbums, albumsWith, byTrackNumber } = mod.exports

let n = 0
const song = (title, artist, album, more = {}) => ({
  id: `local-${++n}`, title, artist, album, albumArtist: '', year: null, trackNumber: null, discNumber: null,
  filePath: `C:\\Music\\${album || 'Loose'}\\${title}.mp3`, addedAt: 0, hasAlbumArt: false, ...more,
})
const list = (tracks) => Array.from(localAlbums(tracks), (a) => `${a.name} / ${a.artist} / ${a.tracks.length}`)

test('guests on some songs do not split an album', () => {
  assert.deepEqual(list([
    song('One', 'Juice WRLD', 'Legends'), song('Two', 'Juice WRLD & Marshmello', 'Legends'),
    song('Three', 'Juice WRLD, Halsey', 'Legends'), song('Four', 'Juice WRLD feat. Trippie Redd', 'Legends'),
  ]), ['Legends / Juice WRLD / 4'])
})

test('a compilation is by various artists', () => {
  assert.deepEqual(list([song('a', 'X', 'Hits'), song('b', 'Y', 'Hits'), song('c', 'Z', 'Hits')]), ['Hits / Various artists / 3'])
})

test('an artist with a comma or an ampersand keeps the whole name', () => {
  assert.deepEqual(list([song('a', 'Earth, Wind & Fire', 'All'), song('b', 'Earth, Wind & Fire', 'All')]), ['All / Earth, Wind & Fire / 2'])
})

test('albums that share a name stay apart', () => {
  const a = song('a', 'X', 'Greatest Hits', { filePath: 'C:\\Music\\X\\a.mp3' })
  const b = song('b', 'Y', 'Greatest Hits', { filePath: 'C:\\Music\\Y\\b.mp3' })
  assert.deepEqual(list([a, b]), ['Greatest Hits / X / 1', 'Greatest Hits / Y / 1'])
  // In one folder too, when the files say whose they are.
  assert.deepEqual(list([song('a', 'X', 'Hits', { albumArtist: 'X' }), song('b', 'Y', 'Hits', { albumArtist: 'Y' })]), ['Hits / X / 1', 'Hits / Y / 1'])
})

test('one tagged song names the album for the rest of its folder', () => {
  assert.deepEqual(list([song('a', 'X', 'Tape', { albumArtist: 'X' }), song('b', 'X & Y', 'Tape')]), ['Tape / X / 2'])
})

test('discs in folders of their own are one album, played disc by disc', () => {
  const disc = (d, t) => song(`${d}-${t}`, 'X', 'Double', { discNumber: d, trackNumber: t, filePath: `/m/Double/CD${d}/${t}.mp3` })
  const [album, more] = localAlbums([disc(2, 1), disc(1, 2), disc(1, 1), disc(2, 2)])
  assert.equal(more, undefined)
  assert.deepEqual(Array.from(album.tracks).sort(byTrackNumber).map((t) => t.title), ['1-1', '1-2', '2-1', '2-2'])
})

test('a song without an album goes by its own name, several together', () => {
  assert.deepEqual(list([song('Alone', 'X', '')]), ['Alone / X / 1'])
  assert.deepEqual(list([song('a', 'X', ''), song('b', 'X', ''), song('c', 'Y', '')]), ['Other songs / X / 2', 'c / Y / 1'])
})

test("an artist's page has the albums they are only a guest on", () => {
  const albums = localAlbums([song('a', 'X', 'Tape'), song('b', 'X', 'Tape'), song('c', 'X & Y', 'Tape')])
  assert.equal(albumsWith(albums, 'X & Y').length, 1)
})
