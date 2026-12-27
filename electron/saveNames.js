const crypto = require('crypto')
const fs = require('fs')
const path = require('path')

/**
 * A path in destDir that doesn't exist yet, so a copy, move or download can
 * never replace an unrelated file that happens to share a name. `taken` holds
 * paths promised to files that aren't on disk yet.
 *
 * @param {string} destDir
 * @param {string} baseName
 * @param {{ has: (path: string) => boolean }} [taken]
 */
function uniqueDestPath(destDir, baseName, taken) {
  const ext = path.extname(baseName)
  const stem = baseName.slice(0, baseName.length - ext.length)
  let candidate = path.join(destDir, baseName)
  for (let n = 1; fs.existsSync(candidate) || taken?.has(candidate); n++) {
    candidate = path.join(destDir, `${stem} (${n})${ext}`)
  }
  return candidate
}

/**
 * Whether renaming `from` to `to` would run over something else. A change of
 * case only finds the file itself there, except on a disk that tells the two
 * apart (Linux), where it can be another file.
 *
 * @param {string} from @param {string} to
 */
function nameTaken(from, to) {
  let there
  try { there = fs.statSync(to, { bigint: true }) } catch { return false }
  try {
    const own = fs.statSync(from, { bigint: true })
    return !(own.ino === there.ino && own.dev === there.dev && from.toLowerCase() === to.toLowerCase())
  } catch {
    return true
  }
}

/** @param {string} filePath @returns {Promise<string>} */
function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    fs.createReadStream(filePath).on('error', reject).on('data', (chunk) => hash.update(chunk)).on('end', () => resolve(hash.digest('hex')))
  })
}

/** @param {string} a @param {string} b */
async function sameContents(a, b) {
  try {
    const [x, y] = await Promise.all([fs.promises.stat(a), fs.promises.stat(b)])
    if (!y.isFile() || x.size !== y.size) return false
    const [hx, hy] = await Promise.all([hashFile(a), hashFile(b)])
    return hx === hy
  } catch {
    return false
  }
}

/**
 * Move a finished download into the library as `base + ext`. A name that's taken
 * by the very same audio is reused, so adding a song twice doesn't make a second
 * copy; one taken by anything else is left alone and the song gets "base (2)".
 *
 * @param {string} tmpPath
 * @param {string} dir
 * @param {string} base
 * @param {string} ext with its dot
 * @returns {Promise<string>} where the song is now
 */
async function placeInLibrary(tmpPath, dir, base, ext) {
  let candidate = path.join(dir, base + ext)
  for (let n = 2; fs.existsSync(candidate); n++) {
    if (await sameContents(tmpPath, candidate)) {
      await fs.promises.unlink(tmpPath)
      return candidate
    }
    candidate = path.join(dir, `${base} (${n})${ext}`)
  }
  // Nothing runs between the last existsSync and this, so the name is still free.
  fs.renameSync(tmpPath, candidate)
  return candidate
}

module.exports = { nameTaken, uniqueDestPath, placeInLibrary }
