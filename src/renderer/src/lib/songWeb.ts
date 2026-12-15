// The song web's layout: computed once per graph in a Web Worker
// (songWebLayout.worker.ts) and kept in IndexedDB under the graph's hash, so
// later visits draw at once. Never lay it out on the main thread.
import type { SongGraph } from './discoveryApi'
import type { LayoutMessage, LayoutRequest } from './songWebLayout.worker'

const DB = 'song-web'
const STORE = 'layouts'
// Bump when the layout itself changes, so old cached positions are dropped.
const LAYOUT_VERSION = 1

function openLayoutDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE) }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function readLayout(key: string): Promise<Float32Array | null> {
  try {
    const db = await openLayoutDb()
    return await new Promise((resolve) => {
      const req = db.transaction(STORE).objectStore(STORE).get(key)
      req.onsuccess = () => resolve(req.result instanceof Float32Array ? req.result : null)
      req.onerror = () => resolve(null)
    })
  } catch {
    return null
  }
}

async function saveLayout(key: string, positions: Float32Array): Promise<void> {
  try {
    const db = await openLayoutDb()
    const tx = db.transaction(STORE, 'readwrite')
    const store = tx.objectStore(STORE)
    // One layout is enough: a new graph replaces the last.
    store.clear()
    store.put(positions, key)
  } catch { /* the next visit lays it out again */ }
}

/** Node positions as [x0, y0, x1, y1, ...] in layout units. */
export async function songWebLayout(
  graph: SongGraph,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<Float32Array> {
  const key = `${LAYOUT_VERSION}:${graph.hash}`
  const hit = await readLayout(key)
  if (hit && hit.length === graph.nodes.length * 2) return hit
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')

  const eras = new Int16Array(graph.nodes.length)
  graph.nodes.forEach((n, i) => { eras[i] = n[2] })
  const links = new Uint32Array(graph.edges.length * 2)
  const weights = new Float32Array(graph.edges.length)
  graph.edges.forEach((e, i) => { links[i * 2] = e[0]; links[i * 2 + 1] = e[1]; weights[i] = e[3] })
  const req: LayoutRequest = { eras, eraCount: graph.eras.length, links, weights }

  const positions = await new Promise<Float32Array>((resolve, reject) => {
    const worker = new Worker(new URL('./songWebLayout.worker.ts', import.meta.url), { type: 'module' })
    const onAbort = (): void => { worker.terminate(); reject(new DOMException('Aborted', 'AbortError')) }
    signal?.addEventListener('abort', onAbort, { once: true })
    worker.onmessage = (e: MessageEvent<LayoutMessage>) => {
      if (e.data.type === 'progress') { onProgress?.(e.data.done / e.data.total); return }
      signal?.removeEventListener('abort', onAbort)
      worker.terminate()
      resolve(e.data.positions)
    }
    worker.onerror = (e) => {
      signal?.removeEventListener('abort', onAbort)
      worker.terminate()
      reject(new Error(e.message || "Couldn't lay out the song web"))
    }
    worker.postMessage(req, [eras.buffer, links.buffer, weights.buffer])
  })
  void saveLayout(key, positions)
  return positions
}
