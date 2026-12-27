const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { findAudioFiles, unreachableTracks } = require('./libraryScan')

const EXTS = new Set(['.mp3', '.flac'])

function makeTree(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'unreleased-scan-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const put = (...parts) => {
    const file = path.join(root, ...parts)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, '')
    return file
  }
  return { root, put }
}

test('the import folder is scanned though nobody added it', async (t) => {
  const { root, put } = makeTree(t)
  const mine = put('Music', 'a.mp3')
  put('Music', 'cover.jpg')
  put('Music', '.hidden.mp3')
  const imported = put('Imports', 'b.FLAC')
  const { files, unreadable } = await findAudioFiles([path.join(root, 'Music')], path.join(root, 'Imports'), EXTS)
  assert.deepEqual(files, [mine, imported])
  assert.deepEqual(unreadable, [])
})

test('a folder inside another one lists its songs once', async (t) => {
  const { root, put } = makeTree(t)
  const outer = put('Music', 'a.mp3')
  const inner = put('Music', 'Sessions', 'b.mp3')
  const { files } = await findAudioFiles(
    [path.join(root, 'Music'), path.join(root, 'Music', 'Sessions')], path.join(root, 'Music', 'Sessions'), EXTS)
  assert.deepEqual(files.sort(), [outer, inner].sort())
})

test('a drive that is gone keeps its songs, and a folder taken out does not', async (t) => {
  const { root, put } = makeTree(t)
  const here = put('Music', 'a.mp3')
  const usb = path.join(root, 'USB')
  const previous = [
    { filePath: here },
    { filePath: path.join(usb, 'Album', 'c.mp3') },
    { filePath: path.join(root, 'USB 2', 'd.mp3') },
    { filePath: path.join(root, 'Music', 'deleted.mp3') },
  ]
  const { files, unreadable } = await findAudioFiles([path.join(root, 'Music'), usb], path.join(root, 'Imports'), EXTS)
  assert.deepEqual(unreadable, [usb], 'a missing import folder is not an unreachable one')
  assert.deepEqual(unreachableTracks(previous, files, unreadable).map((x) => x.filePath), [path.join(usb, 'Album', 'c.mp3')])
})
