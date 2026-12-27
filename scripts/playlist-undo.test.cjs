// Taking entries out of a synced playlist and putting them back, against a
// small stand-in for the server that gives re-added entries new ids.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const lib = path.join(__dirname, '../src/renderer/src/lib')
function load(name, given) {
  const mod = { exports: {} }
  const code = ts.transpileModule(fs.readFileSync(path.join(lib, `${name}.ts`), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 },
  }).outputText
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: (id) => given[id] ?? {}, console })
  return mod.exports
}

let nextId = 1
const song = (id) => ({ id: nextId++, position: 0, source: 'song', song: { id, name: `Song ${id}` } })
const comp = (p) => ({ id: nextId++, position: 0, source: 'comp', song: null, filepath: p, title: p })

function setup(start) {
  const server = { items: start.map((it, position) => ({ ...it, position })), calls: [], refuse: false }
  const toasts = []
  const answer = () => ({ items: server.items.map((it) => ({ ...it })) })
  const append = (it) => { server.items.push({ ...it, position: Math.max(-1, ...server.items.map((x) => x.position)) + 1 }) }
  const userApi = {
    removePlaylistEntry: async (_, itemId) => { server.calls.push(`remove ${itemId}`); server.items = server.items.filter((it) => it.id !== itemId) },
    addSongsToPlaylist: async (_, ids) => {
      if (server.refuse) throw new Error('no')
      server.calls.push(`songs ${ids.length}`); ids.forEach((id) => append(song(id))); return answer()
    },
    addPlaylistEntry: async (_, e) => { server.calls.push('entry'); append(comp(e.path)); return answer() },
    reorderPlaylistItems: async (_, ids) => {
      server.calls.push('reorder')
      server.items = Array.from(ids).map((id, position) => ({ ...server.items.find((it) => it.id === id), position }))
    },
  }
  const api = load('deletePlaylists', {
    './userApi': userApi,
    './listOrder': load('listOrder', {}),
    './playlistItems': load('playlistItems', {}),
    './appToast': { showAppToast: (text, opts) => toasts.push({ text, ...opts }) },
    '../store/useStore': { useStore: { getState: () => ({}) } },
    './askFirst': {},
  })
  const names = () => Array.from(server.items).map((it) => it.song?.id ?? it.filepath)
  return { server, api, toasts, names }
}

test('songs and files go back to where they stood', async () => {
  const { server, api, names } = setup([song(1), comp('a.mp3'), song(2), song(3), comp('b.mp3'), song(4)])
  const before = server.items.slice()
  const gone = [before[1], before[2], before[5]]
  await api.removeEntries(9, gone)
  assert.deepEqual(names(), [1, 3, 'b.mp3'])
  await api.putEntriesBack(9, before, gone)
  assert.deepEqual(names(), [1, 'a.mp3', 2, 3, 'b.mp3', 4])
})

test('what was added in the meantime stays where it is', async () => {
  const { server, api, names } = setup([song(1), song(2), song(3)])
  const before = server.items.slice()
  await api.removeEntries(9, [before[1]])
  server.items.push({ ...song(8), position: 5 })
  await api.putEntriesBack(9, before, [before[1]])
  assert.deepEqual(names(), [1, 2, 3, 8])
})

test('the last song needs no reordering', async () => {
  const { server, api, names } = setup([song(1), song(2)])
  const before = server.items.slice()
  await api.removeEntries(9, [before[1]])
  await api.putEntriesBack(9, before, [before[1]])
  assert.deepEqual(names(), [1, 2])
  assert.ok(!server.calls.includes('reorder'))
})

test('many are removed, and put back with one add', async () => {
  const { server, api, names } = setup(Array.from({ length: 60 }, (_, i) => song(i + 1)))
  const before = server.items.slice()
  const gone = before.filter((_, i) => i % 2)
  await api.removeEntries(9, gone)
  assert.equal(names().length, 30)
  server.calls.length = 0
  await api.putEntriesBack(9, before, gone)
  assert.deepEqual(names(), before.map((it) => it.song.id))
  assert.deepEqual(server.calls, ['songs 30', 'reorder'])
})

test('the note names the song, and says so when it could not go back', async () => {
  const { server, api, toasts } = setup([song(1), song(2)])
  const before = server.items.slice()
  let back = 0
  api.noteRemoved(9, 'Mix', before, [before[0]], () => { back++ })
  assert.equal(toasts[0].text, 'Removed “Song 1” from “Mix”')
  server.refuse = true
  toasts[0].action.onClick()
  await new Promise((r) => setImmediate(r))
  assert.equal(toasts[1].text, 'Couldn’t put the song back')
  assert.equal(back, 1)
})
