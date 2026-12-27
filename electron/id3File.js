const fs = require('fs')
const { replaceFile } = require('./replaceFile')

/**
 * Write tags into an MP3, keeping every frame that isn't among them.
 *
 * node-id3's own update() can only add frames. A frame it reads under another
 * name than it writes (TDRC, an ID3v2.4 year) or can hold several of (SYLT,
 * synced lyrics) stayed in front of the new one, so `drop` names the ones to
 * take out first.
 *
 * @param {any} NodeID3
 * @param {string} filePath
 * @param {Record<string, any>} tags
 * @param {{ syncedLyrics?: boolean, image?: boolean }} drop
 */
function writeId3(NodeID3, filePath, tags, drop) {
  const source = fs.readFileSync(filePath)
  const raw = /** @type {Record<string, any>} */ (NodeID3.read(source)?.raw || {})
  if (drop.syncedLyrics) delete raw.SYLT
  // An unchanged year keeps the full date the file may have.
  if (tags.year !== undefined && String(raw.TDRC || '').slice(0, 4) !== tags.year) delete raw.TDRC
  // APIC is the v2.3/v2.4 name, PIC the v2.2 one.
  if (drop.image) { delete raw.APIC; delete raw.PIC }
  const next = NodeID3.update(tags, NodeID3.write(raw, source))
  if (!Buffer.isBuffer(next)) throw new Error('Failed to write tags')
  replaceFile(filePath, next)
}

module.exports = { writeId3 }
