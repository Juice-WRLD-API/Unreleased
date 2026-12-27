const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
// Its types leave out the raw frames.
const NodeID3 = /** @type {any} */ (require('node-id3'))
const { writeId3 } = require('./id3File')

const sylt = (text) => [{ language: 'eng', timeStampFormat: 2, contentType: 1, shortText: '', synchronisedText: [{ text, timeStamp: 1000 }] }]

function song(t, tags = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unreleased-id3-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'song.mp3')
  const audio = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(413)])
  fs.writeFileSync(file, NodeID3.write(tags, audio))
  return { dir, file, audio }
}

test('editing synced lyrics twice leaves one copy, the newest', (t) => {
  const { file } = song(t, { title: 'Old' })
  writeId3(NodeID3, file, { synchronisedLyrics: sylt('first') }, { syncedLyrics: true })
  writeId3(NodeID3, file, { synchronisedLyrics: sylt('second') }, { syncedLyrics: true })
  const read = NodeID3.read(file).synchronisedLyrics
  assert.equal(read.length, 1)
  assert.equal(read[0].synchronisedText[0].text, 'second')
})

test('cleared synced lyrics are gone, and everything else stays', (t) => {
  const { dir, file, audio } = song(t, { title: 'T', synchronisedLyrics: sylt('timed'), unsynchronisedLyrics: { language: 'eng', text: 'plain' } })
  writeId3(NodeID3, file, { title: 'T2' }, { syncedLyrics: true })
  const tags = NodeID3.read(file)
  assert.equal(tags.raw.SYLT, undefined)
  assert.equal(tags.title, 'T2')
  assert.equal(tags.unsynchronisedLyrics.text, 'plain')
  assert.deepEqual(fs.readFileSync(file).subarray(-audio.length), audio)
  assert.deepEqual(fs.readdirSync(dir), ['song.mp3'], 'no temp file left behind')
})

test('a v2.4 year can be changed and cleared, and an unchanged one keeps its full date', (t) => {
  const { file } = song(t, { title: 'T' })
  fs.writeFileSync(file, NodeID3.write({ TDRC: '2018-12-07' }, fs.readFileSync(file)))
  assert.equal(NodeID3.read(file).raw.TDRC, '2018-12-07')
  writeId3(NodeID3, file, { year: '2018' }, {})
  assert.equal(NodeID3.read(file).raw.TDRC, '2018-12-07')
  writeId3(NodeID3, file, { year: '' }, {})
  assert.equal(NodeID3.read(file).raw.TDRC, undefined)
})

test('the cover goes only when asked', (t) => {
  const image = { mime: 'image/png', type: { id: 3, name: 'front cover' }, description: 'Cover', imageBuffer: Buffer.from('png') }
  const { file } = song(t, { title: 'T', image })
  writeId3(NodeID3, file, { title: 'T2' }, {})
  assert.ok(NodeID3.read(file).raw.APIC)
  writeId3(NodeID3, file, {}, { image: true })
  assert.equal(NodeID3.read(file).raw.APIC, undefined)
})
