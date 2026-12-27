const fs = require('fs')
const { replaceFile } = require('./replaceFile')
const { setAsidePath } = require('./jsonFile')

/** @typedef {{ tracks: Record<string, any>, playlists: Record<string, any> }} OfflineLibrary */

// The parsed index as of its last read or write, keyed by path, with the
// file's mtime and size at that moment. Sync keeps the whole catalogue
// offline, which takes the index (lyrics included) to megabytes, and every
// finished download used to parse all of it again. A change on disk that this
// module didn't make changes the stamp and is read fresh.
/** @type {Map<string, { stamp: string, library: OfflineLibrary }>} */
const cache = new Map()

/** @param {string} dataPath */
const backupPath = (dataPath) => dataPath.replace(/\.json$/, '') + '.backup.json'

// The index is all that says which downloaded file is which song, so the
// first good read of a run leaves a copy of it to go back to.
/** @type {Map<string, Promise<void>>} */
const backups = new Map()

/** @param {string} dataPath @param {string} text */
function keepBackup(dataPath, text) {
  if (backups.has(dataPath)) return
  const tmp = `${backupPath(dataPath)}.${process.pid}.tmp`
  backups.set(dataPath, fs.promises.writeFile(tmp, text, { flush: true })
    .then(() => fs.promises.rename(tmp, backupPath(dataPath)))
    .catch(() => fs.promises.unlink(tmp).catch(() => {})))
}

/** Settles once this run's copy of the index is on disk. @param {string} dataPath */
const backupKept = (dataPath) => backups.get(dataPath) ?? Promise.resolve()

/** @type {(aside: string) => void} */
let onRestored = () => {}
/** `fn` hears where a damaged index was put when the copy took its place. @param {(aside: string) => void} fn */
function setOnRestored(fn) { onRestored = fn }

/** @param {string} text @returns {OfflineLibrary} */
function parseLibrary(text) {
  const data = JSON.parse(text)
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Offline library index is not an object')
  }
  return { tracks: data.tracks || {}, playlists: data.playlists || {} }
}

/** Puts the last good copy in a damaged index's place. Null when there is no copy to use. @param {string} dataPath */
function restoreBackup(dataPath) {
  try {
    const text = fs.readFileSync(backupPath(dataPath), 'utf-8')
    const library = parseLibrary(text)
    const aside = setAsidePath(dataPath)
    fs.copyFileSync(dataPath, aside)
    replaceFile(dataPath, text)
    onRestored(aside)
    return library
  } catch {
    return null
  }
}

/** @param {string} dataPath */
function stampOf(dataPath) {
  try {
    const stat = fs.statSync(dataPath)
    return `${stat.mtimeMs}:${stat.size}`
  } catch {
    return null
  }
}

/**
 * @param {string} dataPath
 * @returns {OfflineLibrary}
 */
function loadOfflineLibraryFile(dataPath) {
  const stamp = stampOf(dataPath)
  const hit = cache.get(dataPath)
  if (stamp && hit?.stamp === stamp) return hit.library
  // No file yet. This is the only empty index that may be saved: a missing
  // file is a new library, a locked or half-written one is not.
  if (!stamp) {
    cache.delete(dataPath)
    return { tracks: {}, playlists: {} }
  }
  let library
  let text = null
  try {
    text = fs.readFileSync(dataPath, 'utf-8')
    library = parseLibrary(text)
  } catch (error) {
    // Read in full and still no good: it won't get better by itself. A file
    // that couldn't be opened may be fine a moment later, so that one is left.
    const restored = text === null ? null : restoreBackup(dataPath)
    if (restored) {
      const now = stampOf(dataPath)
      if (now) cache.set(dataPath, { stamp: now, library: restored })
      return restored
    }
    // A failed read used to be cached as an empty library under this stamp.
    // The next download or playlist sync then saved that over the real index.
    cache.delete(dataPath)
    throw error
  }
  cache.set(dataPath, { stamp, library })
  if (Object.keys(library.tracks).length > 0) keepBackup(dataPath, text)
  return library
}

// Swapped in whole. Writing straight to `dataPath` could leave it truncated,
// and the next launch then had nothing it could read.
function writeOfflineLibraryFile(dataPath, library) {
  replaceFile(dataPath, JSON.stringify(library))
}

/**
 * Reload and mutate the offline index without yielding to the event loop.
 * Async work must finish before calling this function so every writer starts
 * from the latest version on disk instead of saving a stale pre-await copy.
 *
 * @param {string} dataPath
 * @param {(library: OfflineLibrary) => void} mutate
 * @param {(error: unknown) => void} [onSaveError]
 * @returns {OfflineLibrary}
 */
function updateOfflineLibraryFile(dataPath, mutate, onSaveError) {
  const library = loadOfflineLibraryFile(dataPath)
  try {
    mutate(library)
  } catch (error) {
    // The cached copy may be half changed; the next read goes back to disk.
    cache.delete(dataPath)
    throw error
  }
  try {
    writeOfflineLibraryFile(dataPath, library)
    const stamp = stampOf(dataPath)
    if (stamp) cache.set(dataPath, { stamp, library })
    else cache.delete(dataPath)
  } catch (error) {
    cache.delete(dataPath)
    onSaveError?.(error)
  }
  return library
}

/** Songs that must survive a prune although no saved playlist lists them yet. */
function createTrackHolds() {
  /** @type {Map<number, { ids: Set<string>, owner: number | undefined }>} */
  const holds = new Map()
  let next = 1
  return {
    /**
     * @param {string[]} ids
     * @param {number} [owner] whoever asked, for releaseOwner
     * @returns {number} the token to release them with
     */
    hold(ids, owner) {
      const token = next++
      holds.set(token, { ids: new Set(Array.isArray(ids) ? ids : []), owner })
      return token
    },
    /** @param {number} token */
    release(token) { holds.delete(token) },
    /** @param {number} owner */
    releaseOwner(owner) {
      for (const [token, held] of holds) if (held.owner === owner) holds.delete(token)
    },
    /** @param {string} id */
    has(id) {
      for (const { ids } of holds.values()) if (ids.has(id)) return true
      return false
    },
  }
}

/**
 * Drop every track no playlist lists, except held ones.
 *
 * @param {OfflineLibrary} library
 * @param {{ has: (id: string) => boolean }} holds
 * @param {(track: any) => void} deleteFiles
 */
function pruneUnreferencedTracks(library, holds, deleteFiles) {
  const wanted = new Set(Object.values(library.playlists).flatMap((p) => p.songIds))
  for (const id of Object.keys(library.tracks)) {
    if (wanted.has(id) || holds.has(id)) continue
    deleteFiles(library.tracks[id])
    delete library.tracks[id]
  }
}

module.exports = { backupKept, setOnRestored, loadOfflineLibraryFile, updateOfflineLibraryFile, createTrackHolds, pruneUnreferencedTracks }
