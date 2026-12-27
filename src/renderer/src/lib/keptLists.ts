// The song catalogue, kept on this device for when the server is down or slow:
// search, mixes and quick open all work from it. Megabytes, so it lives in
// IndexedDB; localStorage (lib/apiCache.ts) would have no room left.
import type { Held } from './ttlCache'

const DB = 'kept-lists'
const STORE = 'lists'
/** The server gets this long before the copy is used in its place. */
const PATIENCE_MS = 5000
/** With a copy in use, the server is asked again after this. */
const RETRY_MS = 30_000
/** Written at most this often: the catalogue hardly changes in between. */
const WRITE_MS = 30 * 60_000

let opening: Promise<IDBDatabase> | null = null
function openLists(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const ask = indexedDB.open(DB, 1)
    ask.onupgradeneeded = () => { ask.result.createObjectStore(STORE) }
    ask.onsuccess = () => {
      // Another window clearing or upgrading it must not wait for this one.
      ask.result.onversionchange = () => { ask.result.close(); opening = null }
      resolve(ask.result)
    }
    ask.onerror = () => { opening = null; reject(ask.error) }
  })
  return opening
}

function done<T>(ask: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    ask.onsuccess = () => resolve(ask.result)
    ask.onerror = () => reject(ask.error)
  })
}

export async function readKept<T>(key: string): Promise<T | null> {
  try {
    const db = await openLists()
    return (await done(db.transaction(STORE).objectStore(STORE).get(key)) as T | undefined) ?? null
  } catch {
    return null
  }
}

const written = new Map<string, number>()
function keep(key: string, data: unknown): void {
  if (Date.now() - (written.get(key) ?? -WRITE_MS) < WRITE_MS) return
  written.set(key, Date.now())
  // Copying it for the database takes a few frames' time: not while busy.
  requestIdleCallback(() => {
    openLists()
      .then((db) => done(db.transaction(STORE, 'readwrite').objectStore(STORE).put(data, key)))
      .catch(() => { written.delete(key) })
  }, { timeout: 20_000 })
}

/** Settings' Clear cache. */
export async function clearKeptLists(): Promise<void> {
  written.clear()
  const db = await openLists()
  await done(db.transaction(STORE, 'readwrite').objectStore(STORE).clear())
}

/**
 * What `load` gives, or the copy kept of it when it fails or is still going
 * after a few seconds. The late answer then takes the copy's place in `held`
 * (the TTL cache this loads for), so the next one to ask gets it.
 */
export async function orKept<T>(key: string, load: () => Promise<T>, held: Held<T>, patience = PATIENCE_MS): Promise<T> {
  const fresh = load().then((data) => { keep(key, data); return data })
  let timer: ReturnType<typeof setTimeout> | undefined
  const waited = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), patience) })
  try {
    const inTime = await Promise.race([fresh.then((data) => ({ data })), waited])
    if (inTime) return inTime.data
    const kept = await readKept<T>(key)
    if (kept === null) return await fresh
    fresh.then((data) => held.replace(data), () => held.retryIn(RETRY_MS))
    return kept
  } catch (err) {
    const kept = await readKept<T>(key)
    if (kept === null) throw err
    held.retryIn(RETRY_MS)
    return kept
  } finally {
    clearTimeout(timer)
  }
}
