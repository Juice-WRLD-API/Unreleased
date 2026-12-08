// lib/spotifyImport.ts: matching Spotify tracks to catalogue songs and reading
// export CSVs. Run: node --test scripts/spotify-import.test.cjs
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const source = fs.readFileSync(path.join(__dirname, '../src/renderer/src/lib/spotifyImport.ts'), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText
const mod = { exports: {} }
vm.runInNewContext(compiled, { module: mod, exports: mod.exports, require })
const {
  matchSpotifyTracks, chosenSongIds, parseSpotifyCsv, parseCsvRows, looseTitle, normTitle, parseDurationCell,
} = mod.exports

const plain = (v) => JSON.parse(JSON.stringify(v))

const songs = [
  { id: 1, name: 'Lucid Dreams', track_titles: ['Lucid Dreams (Forget Me)'], length: '3:59', category: 'released' },
  { id: 2, name: 'Lucid Dreams', track_titles: [], length: '4:10', category: 'unreleased' },
  { id: 3, name: 'Come & Go', track_titles: [], length: '3:25', category: 'released' },
  { id: 4, name: 'Rich and Blind', track_titles: [], length: '2:30', category: 'unreleased' },
  { id: 5, name: 'Rich and Blind', track_titles: [], length: '2:31', category: 'unreleased' },
  { id: 6, name: 'Hate Me', track_titles: [], length: '3:00', category: 'released' },
]
const juice = (title, ms, extra = []) => ({ title, artists: ['Juice WRLD', ...extra], duration_ms: ms })

test('titles normalize like normalizeSongTitle, loose cuts brackets and suffixes', () => {
  assert.equal(normTitle('Come & Go'), 'come go')
  assert.equal(looseTitle('Come & Go (with Marshmello)'), 'come go')
  assert.equal(looseTitle('Wishing Well - Remastered 2020'), 'wishing well')
})

test('released wins, brackets and features ignored', () => {
  const { matches, skipped } = matchSpotifyTracks([
    juice('Lucid Dreams', 239_000),
    juice('Come & Go (with Marshmello)', 205_000, ['Marshmello']),
    { title: 'Hate Me (with Juice WRLD)', artists: ['Ellie Goulding', 'Juice WRLD'], duration_ms: 180_000 },
    { title: 'Some Other Song', artists: ['Someone Else'], duration_ms: 200_000 },
  ], songs)
  assert.equal(skipped, 1)
  assert.deepEqual(plain(matches.map((m) => [m.status, m.candidates.map((c) => c.id)])), [
    ['matched', [1]], ['matched', [3]], ['matched', [6]],
  ])
})

test('duration picks within the same category, else ambiguous', () => {
  const near = matchSpotifyTracks([juice('Rich and Blind', 150_000)], songs).matches[0]
  assert.equal(near.status, 'ambiguous') // 2:30 and 2:31 both within 3 s
  const exact = matchSpotifyTracks([juice('Rich and Blind', null)], songs).matches[0]
  assert.equal(exact.status, 'ambiguous')
  assert.deepEqual(plain(exact.candidates.map((c) => c.id)), [4, 5])
  const lengthDecides = matchSpotifyTracks([juice('Lucid Dreams', 250_000)], songs).matches[0]
  // Only the unreleased one is within 3 s of 4:10.
  assert.deepEqual(plain([lengthDecides.status, lengthDecides.candidates.map((c) => c.id)]), ['matched', [2]])
})

test('missing and track_titles', () => {
  const [miss, alt] = matchSpotifyTracks([juice('Nope', 1000), juice('Lucid Dreams (Forget Me)', 239_000)], songs).matches
  assert.equal(miss.status, 'missing')
  assert.deepEqual(plain(alt.candidates.map((c) => c.id)), [1])
})

test('chosen ids follow picks and drop repeats', () => {
  const { matches } = matchSpotifyTracks([
    juice('Lucid Dreams', 239_000), juice('Rich and Blind', null), juice('Lucid Dreams', 239_000), juice('Nope', 1),
  ], songs)
  assert.deepEqual(plain(chosenSongIds(matches, {})), [1, 4])
  assert.deepEqual(plain(chosenSongIds(matches, { 1: 5 })), [1, 5])
  assert.deepEqual(plain(chosenSongIds(matches, { 1: null })), [1])
})

test('CSV: Exportify columns, quotes, BOM, CRLF', () => {
  const csv = '﻿"Track URI","Track Name","Artist Name(s)","Album Name","Duration (ms)"\r\n'
    + '"spotify:track:x","Come & Go (with Marshmello)","Juice WRLD,Marshmello","Legends Never Die","205000"\r\n'
    + '"spotify:track:y","A ""quoted"" title","Someone","Album","1000"\r\n'
  assert.equal(parseCsvRows(csv).length, 3)
  const tracks = parseSpotifyCsv(csv)
  assert.deepEqual(plain(tracks[0]), {
    title: 'Come & Go (with Marshmello)', artists: ['Juice WRLD', 'Marshmello'], album: 'Legends Never Die', duration_ms: 205000,
  })
  assert.equal(tracks[1].title, 'A "quoted" title')
})

test('CSV: other column names and durations', () => {
  const tracks = parseSpotifyCsv('Title,Artist,Duration\nRobbery,Juice WRLD,4:00\nEmpty,Juice WRLD,240\n')
  assert.deepEqual(plain(tracks.map((t) => t.duration_ms)), [240000, 240000])
  assert.throws(() => parseSpotifyCsv('foo,bar\n1,2\n'))
  assert.equal(parseDurationCell('240000', false), 240000)
})
