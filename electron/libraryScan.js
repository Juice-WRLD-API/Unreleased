const fs = require('fs')
const path = require('path')

/**
 * Every audio file under the library folders and the app's own import folder,
 * once each (folders can sit inside one another), plus the folders that
 * couldn't be listed. A missing import folder isn't one of those: it only
 * exists once something was imported.
 *
 * One folder at a time and async, so a big library or a slow network drive
 * doesn't freeze every window while it's listed.
 *
 * @param {unknown} folders
 * @param {string} importFolder
 * @param {Set<string>} extensions with the dot, lower case
 */
async function findAudioFiles(folders, importFolder, extensions) {
  /** @type {Set<string>} */
  const files = new Set()
  /** @type {string[]} */
  const unreadable = []
  /** @param {string} dir */
  async function walk(dir) {
    let entries
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }) } catch {
      if (dir !== importFolder) unreadable.push(dir)
      return
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) await walk(full)
      else if (entry.isFile() && extensions.has(path.extname(entry.name).toLowerCase())) files.add(full)
    }
  }
  for (const folder of [...(Array.isArray(folders) ? folders : []), importFolder]) await walk(folder)
  return { files: [...files], unreadable }
}

/** @param {string} dir @param {string} file */
function isInside(dir, file) {
  const rel = path.relative(dir, file)
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel)
}

/**
 * The tracks of the last scan to keep although this one didn't see them: the
 * ones in a folder that couldn't be listed. An unplugged drive or a sleeping
 * NAS isn't an empty one.
 *
 * @template {{ filePath: string }} T
 * @param {T[]} previous
 * @param {string[]} files
 * @param {string[]} unreadable
 * @returns {T[]}
 */
function unreachableTracks(previous, files, unreadable) {
  if (!unreadable.length) return []
  const seen = new Set(files)
  return previous.filter((t) => !seen.has(t.filePath) && unreadable.some((dir) => isInside(dir, t.filePath)))
}

module.exports = { findAudioFiles, unreachableTracks }
