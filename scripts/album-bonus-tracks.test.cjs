// The album page's Bonus tracks: what only the other versions have.
const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const esbuild = require('esbuild')

const bundle = esbuild.buildSync({
  entryPoints: [path.join(__dirname, '../src/renderer/src/lib/albumsApi.ts')],
  bundle: true, write: false, format: 'cjs', platform: 'browser', logLevel: 'silent',
  define: { 'import.meta.env': '{}' },
  // The native builds' save path pulls in the store, and images with it.
  loader: { '.png': 'empty', '.css': 'empty' },
}).outputFiles[0].text

const module_ = { exports: {} }
const sandbox = {
  module: module_, exports: module_.exports, console, URL, URLSearchParams, Headers, Response, DOMException,
  AbortController, setTimeout, clearTimeout,
  localStorage: { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 },
  navigator: { userAgent: 'test' }, location: new URL('http://localhost:3018/'),
  addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
}
sandbox.window = sandbox.self = sandbox.globalThis = sandbox
vm.runInNewContext(bundle, sandbox)
const { bonusTracks, editionName } = module_.exports

const album = (id, title, release_date, songs, edition_of = null) =>
  ({ id, title, release_date, edition_of, songs: songs.map((p, i) => ({ order: i + 1, path: p })) })
const names = (a, list) => Array.from(bonusTracks(a, list), (b) => `${b.entry.path}@${b.edition.id}`)

const groups = (link) => [
  album(17, 'GBGR (5 Year Anniversary Edition)', '2023-05-18', ['a', 'no good', '734', 'glo'], link),
  album(1, 'GBGR', '2018-05-23', ['a', 'armed']),
  album(18, 'GBGR (Anniversary Edition)', '2021-05-28', ['a', '734', 'remix'], link),
  album(9, 'Other', '2020-01-01', ['z']),
]

test('each extra song is listed once, under the earliest edition', () => {
  for (const link of [1, null]) {
    const list = groups(link)
    assert.deepEqual(names(list[1], list), ['734@18', 'remix@18', 'no good@17', 'glo@17'])
  }
})

test('editions and unrelated albums have none', () => {
  for (const link of [1, null]) {
    const list = groups(link)
    for (const i of [0, 2, 3]) assert.deepEqual(names(list[i], list), [])
  }
})

test('a linked default released after its version still has them', () => {
  const list = [album(6, 'TPNE', '2024-11-29', ['a', 'b'], 24), album(24, 'TPNE 2.0', '2024-11-30', ['a'])]
  assert.deepEqual(names(list[1], list), ['b@6'])
})

test('an edition is named by the end of its title', () => {
  assert.equal(editionName(album(1, 'FD (Digital Deluxe Edition)', '', [])), 'Digital Deluxe Edition')
  assert.equal(editionName(album(1, 'TPNE', '', [])), 'TPNE')
})
