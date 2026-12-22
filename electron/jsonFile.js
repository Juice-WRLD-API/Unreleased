const fs = require('fs')
const path = require('path')

/** `name.unreadable-<time>.json`, next to the file it's a copy of. */
function setAsidePath(filePath) {
  const ext = path.extname(filePath)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  return `${filePath.slice(0, filePath.length - ext.length)}.unreadable-${stamp}${ext}`
}

/**
 * One JSON file the app keeps its own data in (settings, the local library,
 * local playlists).
 *
 * A file that can't be read used to count as an empty one, and the next save
 * then replaced it. Here a damaged file is moved aside before anything takes its
 * place, and a file that couldn't be opened at all (locked, no permission) isn't
 * saved over until a read has worked.
 *
 * @template T
 * @param {string} filePath
 * @param {{
 *   empty: () => T,
 *   isValid: (data: any) => boolean,
 *   space?: number,
 *   onError?: (error: any, setAside?: string) => void,
 * }} options
 */
function createJsonFile(filePath, { empty, isValid, space, onError = () => {} }) {
  let blocked = false

  /** The saved data, or `empty()` when there is none. Throws when the file is there but can't be opened. */
  function read() {
    let text
    try {
      text = fs.readFileSync(filePath, 'utf-8')
    } catch (error) {
      if (error.code === 'ENOENT') {
        blocked = false
        return empty()
      }
      blocked = true
      onError(error)
      throw error
    }
    blocked = false
    text = text.replace(/^\uFEFF/, '')
    if (!text.trim()) return empty()
    try {
      const data = JSON.parse(text)
      if (!isValid(data)) throw new Error('Not the data this file should hold')
      return /** @type {T} */ (data)
    } catch (error) {
      const aside = setAsidePath(filePath)
      try {
        fs.renameSync(filePath, aside)
      } catch (moveError) {
        blocked = true
        onError(moveError)
        throw moveError
      }
      onError(error, aside)
      return empty()
    }
  }

  /** `read()` for callers that can do without: `empty()` when the file can't be opened. */
  function readOrEmpty() {
    try { return read() } catch { return empty() }
  }

  /**
   * Replace the file. False when it wasn't saved.
   * @param {T} data
   */
  function save(data) {
    if (blocked) {
      onError(new Error('Not saved: the file on disk could not be read'))
      return false
    }
    // Written in full next to the file and then swapped in, so a crash or a
    // full disk partway leaves the previous version.
    const tmp = `${filePath}.${process.pid}.tmp`
    try {
      fs.writeFileSync(tmp, JSON.stringify(data, null, space), { flush: true })
      try {
        fs.renameSync(tmp, filePath)
      } catch {
        // Windows refuses the swap while another program has the file open.
        fs.copyFileSync(tmp, filePath)
        try { fs.unlinkSync(tmp) } catch {}
      }
      return true
    } catch (error) {
      try { fs.unlinkSync(tmp) } catch {}
      onError(error)
      return false
    }
  }

  return { read, readOrEmpty, save }
}

module.exports = { createJsonFile }
