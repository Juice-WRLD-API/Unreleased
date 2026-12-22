import { IS_NATIVE_APP } from './platform'
import { saveFile } from './fileSave'
// Builds ZIP archives in the browser now that backend ZIP jobs are disabled
// (see ZIP_OPERATIONS_ENABLED in juicewrldApi.ts). Every file is fetched from
// its stream URL (the API sends Access-Control-Allow-Origin) and fed into
// client-zip, which stores entries uncompressed - audio is already
// compressed, so deflating it again would burn CPU for nothing.
//
// Where the File System Access API exists (Chromium desktop, Electron) the
// archive streams straight to disk, so memory stays flat however big it
// gets. Elsewhere (Firefox, Safari, mobile) it streams through the service
// worker (public/sw.js) as a normal browser download, which is just as flat.
// Only if neither is available is it assembled in memory, cut into parts of at
// most MEMORY_ZIP_LIMIT ("Name (part 2).zip"), each saved as soon as it fills.
// On iPhone/iPad (Chrome there has neither) the files go to the share sheet
// instead, a batch at a time, so "Save to Files" takes them all in one go
// rather than one download bar per ZIP part.
//
// Two-step API because showSaveFilePicker needs transient user activation:
// call openZipTarget() first thing in the click handler, before any await
// (listing a folder, fetching a playlist), then writeZip() once the file
// list is known.
import { retryAfterMs } from './apiClient'
import { downloadZip } from 'client-zip'
import cdnService from './cdn'
import { embedForDownload, embedSafe } from './downloadEmbed'
import { triggerDownload } from './apiFilesShared'
import { errorMessage } from './format'
import { dismissAppToast, showAppToast } from './appToast'
import { IS_IOS } from './platform'
import { runLog } from './runLog'
import { useStore } from '../store/useStore'
import { isMobileViewport } from '../hooks/useIsMobile'

export interface ZipItem {
  /** Path inside the archive - may contain '/' for subfolders. */
  name: string
  url: string
  /** Library path to try the distributed CDN with first (primary channel only). */
  cdnPath?: string
  size?: number | null
  /** The song this file is, for the "Add song info to downloads" setting. */
  songId?: number | null
  /** Contents made on the device (an info .txt): written as is, `url` unused. */
  blob?: Blob
}

/** `bytes`/`totalBytes` are set by saveItems so views can show a real
 *  progress bar - a folder of a few big files sits on one file count for ages. */
export interface ZipProgress { done: number; total: number; bytes?: number; totalBytes?: number }
export interface ZipResult { saved: number; failed: number; cancelled?: boolean; /** ZIPs saved, when split into parts. */ parts?: number }

export type ZipTarget =
  | { kind: 'disk'; handle: FileSystemFileHandle; filename: string }
  | { kind: 'stream'; filename: string }
  | { kind: 'memory'; filename: string }

// Largest in-memory ZIP part - well under what a desktop tab can hold, and
// mobile Safari tends to kill tabs not far past it.
const MEMORY_ZIP_LIMIT = (IS_NATIVE_APP ? 64 : 1024) * 1024 * 1024
// Largest share-sheet batch. Sharing hands over the fetched files as they are,
// with no ZIP copy next to them, so twice a ZIP part peaks at the same memory.
const SHARE_BATCH_LIMIT = 2 * MEMORY_ZIP_LIMIT
// Files fetched ahead of the one being written. Keeps the pipe full without
// hammering the API with a whole folder's worth of requests at once.
const PREFETCH = 3

type SavePicker = (opts: {
  suggestedName?: string
  types?: { description: string; accept: Record<string, string[]> }[]
}) => Promise<FileSystemFileHandle>

/** Resolves to where the ZIP should go, or null if the user cancelled the
 *  save dialog. Must be called before the handler's first await. */
export async function openZipTarget(baseName: string): Promise<ZipTarget | null> {
  const filename = `${sanitizeName(baseName) || 'download'}.zip`
  if (IS_NATIVE_APP) return { kind: 'memory', filename }
  const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker
  if (!picker) return fallbackTarget(filename)
  try {
    const handle = await picker({
      suggestedName: filename,
      types: [{ description: 'ZIP archive', accept: { 'application/zip': ['.zip'] } }],
    })
    return { kind: 'disk', handle, filename: handle.name }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null
    // SecurityError (activation lapsed) or anything else - use the fallback.
    return fallbackTarget(filename)
  }
}

function fallbackTarget(filename: string): ZipTarget {
  const controlled = typeof navigator !== 'undefined' && !!navigator.serviceWorker?.controller
  return { kind: controlled ? 'stream' : 'memory', filename }
}

/** Opens a download served by the service worker and returns a sink that
 *  feeds it. Rejects if the worker doesn't pick the request up (not
 *  controlling the page yet, or an older worker without the handler). */
async function openStreamSink(filename: string): Promise<WritableStream<Uint8Array>> {
  const sw = navigator.serviceWorker?.controller
  if (!sw) throw new Error('No service worker')
  const id = crypto.randomUUID()
  const { port1, port2 } = new MessageChannel()
  let waiter: { resolve: () => void; reject: (e: unknown) => void } | null = null
  let cancelled = false
  let onStarted: () => void = () => {}
  const started = new Promise<void>((resolve) => { onStarted = resolve })
  port1.onmessage = ({ data }) => {
    if (data.type === 'started') onStarted()
    else if (data.type === 'ack') { waiter?.resolve(); waiter = null }
    else if (data.type === 'cancel') {
      // The user cancelled in the browser's download UI.
      cancelled = true
      waiter?.reject(new DOMException('Cancelled', 'AbortError'))
      waiter = null
    }
  }
  sw.postMessage({ type: 'zip-open', id, filename }, [port2])

  const frame = document.createElement('iframe')
  frame.hidden = true
  frame.src = `/__zip-download/${id}`
  document.body.appendChild(frame)
  const dispose = (): void => { port1.close(); setTimeout(() => frame.remove(), 5000) }

  const ok = await Promise.race([started.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 5000))])
  if (!ok) { dispose(); throw new Error('Service worker did not respond') }

  return new WritableStream<Uint8Array>({
    write(chunk) {
      if (cancelled) throw new DOMException('Cancelled', 'AbortError')
      // Copy: the transfer detaches the buffer, and chunks can be views into
      // a larger one the zipper still uses.
      const copy = chunk.slice().buffer
      return new Promise<void>((resolve, reject) => {
        waiter = { resolve, reject }
        port1.postMessage({ type: 'chunk', chunk: copy }, [copy])
      })
    },
    close() { port1.postMessage({ type: 'end' }); dispose() },
    abort() { port1.postMessage({ type: 'abort' }); dispose() },
  })
}

interface WriteZipOpts {
  signal?: AbortSignal
  onProgress?: (p: ZipProgress) => void
  onBytes?: (bytes: number) => void
  /** A memory target filled one part and started part `part` (2, 3...). */
  onPart?: (part: number) => void
}

/** Fetches every item into one ZIP (several, for a big memory target) and
 *  saves it to `target`. Items that fail to fetch are left out and counted
 *  in `failed`. Throws AbortError if `signal` fires. */
export async function writeZip(target: ZipTarget, items: ZipItem[], opts: WriteZipOpts = {}): Promise<ZipResult> {
  const { signal, onProgress, onBytes } = opts
  let sink: WritableStream<Uint8Array> | null = null
  if (target.kind === 'stream') {
    try { sink = await openStreamSink(target.filename) } catch { target = { kind: 'memory', filename: target.filename } }
  }

  const result: ZipResult = { saved: 0, failed: 0 }
  const total = items.length
  onProgress?.({ done: 0, total })
  const entries = zipEntries(dedupeNames(items), result, (done) => onProgress?.({ done, total }), signal)
  if (target.kind === 'memory') {
    return canShareFiles()
      ? writeShareBatches(target.filename, entries, result, opts)
      : writeMemoryParts(target.filename, entries, result, opts)
  }
  const zip = downloadZip(entries).body
  if (!zip) throw new Error('ZIP stream unavailable')

  let bytes = 0
  const body = zip.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytes += chunk.byteLength
      onBytes?.(bytes)
      controller.enqueue(chunk)
    },
  }))

  // On failure or abort pipeTo aborts the writable, which discards the
  // partial file.
  const dest = sink ?? await (target as Extract<ZipTarget, { kind: 'disk' }>).handle.createWritable()
  await body.pipeTo(dest, { signal })
  return result
}

/** The in-memory target: files are collected as Blobs and zipped a part at a
 *  time, each part saved once the next file wouldn't fit. A lone file over
 *  the limit is saved by itself, unzipped. One part keeps the plain name. */
async function writeMemoryParts(
  filename: string,
  entries: AsyncGenerator<{ name: string; input: Response | Blob; url: string }>,
  result: ZipResult,
  opts: WriteZipOpts
): Promise<ZipResult> {
  const { onBytes, onPart } = opts
  const stem = filename.replace(/\.zip$/i, '')
  let part: { name: string; input: Blob }[] = []
  let partBytes = 0
  let parts = 0
  let bytes = 0

  const flush = async (last: boolean): Promise<void> => {
    if (part.length === 0) return
    parts++
    const zip = await downloadZip(part).blob()
    part = []
    partBytes = 0
    await saveBlob(zip, last && parts === 1 ? filename : `${stem} (part ${parts}).zip`)
    if (!last) onPart?.(parts + 1)
  }

  for await (const { name, input, url } of entries) {
    const baseName = name.split('/').pop() || name
    const length = input instanceof Blob ? input.size : Number(input.headers.get('content-length')) || 0
    if (length > MEMORY_ZIP_LIMIT) {
      // Too big for any part: let the browser download it straight from the
      // server rather than pulling it into memory first.
      if (input instanceof Blob) await saveBlob(input, baseName)
      else { void input.body?.cancel(); await triggerDownload(url, baseName) }
      bytes += length
      onBytes?.(bytes)
      continue
    }
    const blob = input instanceof Blob ? input : await input.blob()
    bytes += blob.size
    onBytes?.(bytes)
    if (partBytes + blob.size > MEMORY_ZIP_LIMIT) await flush(false)
    part.push({ name, input: blob })
    partBytes += blob.size
  }
  await flush(true)
  return parts > 1 ? { ...result, parts } : result
}

/** iOS only: every browser there is WebKit, whose share sheet offers
 *  "Save to Files" for any number of files. Elsewhere a ZIP is still the
 *  better result, and Chrome's share only takes some file types. */
function canShareFiles(): boolean {
  // The native apps save through fileSave (Documents / Downloads) instead.
  if (IS_NATIVE_APP || !IS_IOS || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return false
  try {
    return navigator.canShare({ files: [new File([''], 'test.mp4', { type: 'video/mp4' })] })
  } catch {
    return false
  }
}

const SHARE_TYPES: Record<string, string> = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
  txt: 'text/plain', lrc: 'text/plain', pdf: 'application/pdf', zip: 'application/zip',
}

/** The memory target on iOS: files are fetched into a batch of at most
 *  SHARE_BATCH_LIMIT, and each full batch waits for a tap on a toast that
 *  opens the share sheet (the click that started the download lost its user
 *  activation long ago). Fetching stops while it waits, so memory never holds
 *  more than one batch. A file too big for any batch gets its own tap that
 *  downloads it straight from the server. */
async function writeShareBatches(
  filename: string,
  entries: AsyncGenerator<{ name: string; input: Response | Blob; url: string }>,
  result: ZipResult,
  opts: WriteZipOpts
): Promise<ZipResult> {
  const { onBytes, signal } = opts
  const stem = filename.replace(/\.zip$/i, '')
  let batch: File[] = []
  let batchBytes = 0
  let batches = 0
  let bytes = 0
  const names = new Set<string>()

  const flush = async (last: boolean): Promise<void> => {
    if (batch.length === 0) return
    batches++
    const files = batch
    batch = []
    batchBytes = 0
    names.clear()
    const count = `${files.length} file${files.length === 1 ? '' : 's'}`
    const text = last && batches === 1 ? `${count} ready to save` : `${count} ready to save (set ${batches})`
    await waitForTap(text, 'Save', signal, async () => {
      try {
        await navigator.share({ files })
        return true
      } catch (err) {
        // Closed the share sheet: keep the toast up so it can be tried again.
        if (err instanceof DOMException && err.name === 'AbortError') return false
        // The share sheet refused them (type, size): save a ZIP instead.
        logZip(`share failed (${errorMessage(err, 'unknown error')}), saving a ZIP`)
        await saveBlob(await downloadZip(files).blob(), batches === 1 && last ? filename : `${stem} (part ${batches}).zip`)
        return true
      }
    })
  }

  for await (const { name, input, url } of entries) {
    const baseName = name.split('/').pop() || name
    const length = input instanceof Blob ? input.size : Number(input.headers.get('content-length')) || 0
    if (length > SHARE_BATCH_LIMIT) {
      if (!(input instanceof Blob)) void input.body?.cancel()
      await flush(false)
      await waitForTap(`${baseName} is too big to save with the others`, 'Download', signal, async () => {
        if (input instanceof Blob) await saveBlob(input, baseName)
        else triggerDownload(url, baseName)
        return true
      })
      bytes += length
      onBytes?.(bytes)
      continue
    }
    const blob = input instanceof Blob ? input : await input.blob()
    bytes += blob.size
    onBytes?.(bytes)
    if (batchBytes + blob.size > SHARE_BATCH_LIMIT) await flush(false)
    // Folder paths are flattened, so two "Untitled.mp3"s need telling apart.
    let shareName = baseName
    const dot = baseName.lastIndexOf('.')
    const base = dot > 0 ? baseName.slice(0, dot) : baseName
    const ext = dot > 0 ? baseName.slice(dot) : ''
    for (let n = 2; names.has(shareName.toLowerCase()); n++) shareName = `${base} (${n})${ext}`
    names.add(shareName.toLowerCase())
    const type = blob.type && blob.type !== 'application/octet-stream'
      ? blob.type
      : SHARE_TYPES[ext.slice(1).toLowerCase()] ?? 'application/octet-stream'
    batch.push(new File([blob], shareName, { type }))
    batchBytes += blob.size
  }
  await flush(true)
  return result
}

/** Shows a toast that stays until tapped and runs `action` inside the tap,
 *  where share sheets and downloads are allowed again. `action` resolving
 *  false brings the toast back. Resolves false if the toast is dismissed,
 *  and rejects with the abort reason if `signal` fires first. */
function waitForTap(text: string, label: string, signal: AbortSignal | undefined, action: () => Promise<boolean>): Promise<boolean> {
  return new Promise((resolve, reject) => {
    let id = 0
    let settled = false
    const settle = (fn: () => void): void => {
      if (settled) return
      settled = true
      signal?.removeEventListener('abort', onAbort)
      fn()
    }
    const onAbort = (): void => settle(() => { dismissAppToast(id); reject(signal?.reason ?? new DOMException('Aborted', 'AbortError')) })
    const show = (): void => {
      id = showAppToast(text, {
        tone: 'info',
        sticky: true,
        action: {
          label,
          onClick: () => {
            action().then(
              (done) => { if (settled) return; if (done) settle(() => resolve(true)); else show() },
              (err) => settle(() => reject(err)),
            )
          },
        },
        onDismiss: () => settle(() => resolve(false)),
      })
    }
    if (signal?.aborted) { onAbort(); return }
    signal?.addEventListener('abort', onAbort, { once: true })
    show()
  })
}

async function saveBlob(blob: Blob, filename: string): Promise<void> {
  await saveFile(filename, blob)
}

const zipAborts = new Map<string, AbortController>()

export function isZipTaskId(id: string): boolean {
  return id.startsWith('zip-')
}

export function cancelZipTask(id: string): void {
  zipAborts.get(id)?.abort()
}

/** The usual entry point for a bulk "Download": writeZip, tracked as a task
 *  in the Uploads panel (progress, size, speed, cancel). A cancelled ZIP
 *  resolves with `cancelled: true` rather than throwing. */
export async function saveItems(
  target: ZipTarget,
  items: ZipItem[],
  onProgress?: (p: ZipProgress) => void
): Promise<ZipResult> {
  const id = `zip-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const ctrl = new AbortController()
  zipAborts.set(id, ctrl)
  const { addUpload, updateUpload, setShowUploadManager } = useStore.getState()

  // The archive is barely bigger than its files (stored, not deflated), so
  // their summed size is a good enough total when every size is known.
  const knownTotal = items.every((i) => i.size != null)
    ? items.reduce((sum, i) => sum + (i.size ?? 0), 0) || undefined
    : undefined
  const fileCount = items.length
  let done = 0
  let bytes = 0
  let part = 1
  let sample = { bytes: 0, time: Date.now() }
  let lastPush = 0
  let lastView = 0
  const push = (force = false): void => {
    const now = Date.now()
    if (!force && now - lastPush < 250) return
    lastPush = now
    let speedBps: number | undefined
    const dt = (now - sample.time) / 1000
    if (dt >= 0.4) {
      speedBps = Math.max(0, (bytes - sample.bytes) / dt)
      sample = { bytes, time: now }
    }
    const fraction = knownTotal ? bytes / knownTotal : done / fileCount
    updateUpload(id, {
      percent: Math.min(99, Math.round(fraction * 100)),
      received: bytes,
      bytesReceived: bytes,
      detail: `${done} / ${fileCount} file${fileCount === 1 ? '' : 's'}${part > 1 ? ` Â· part ${part}` : ''}`,
      ...(speedBps !== undefined ? { speedBps } : {}),
    })
  }

  addUpload({
    id, filename: target.filename, type: 'zip', state: 'downloading',
    percent: 0, received: 0, total: knownTotal, detail: `0 / ${fileCount} file${fileCount === 1 ? '' : 's'}`,
  })
  // The panel is anchored to the desktop sidebar; mobile views show their
  // own inline progress instead.
  if (!isMobileViewport()) setShowUploadManager(true)

  try {
    const result = await writeZip(target, items, {
      signal: ctrl.signal,
      onProgress: (p) => { done = p.done; onProgress?.({ ...p, bytes, totalBytes: knownTotal }); push() },
      onBytes: (b) => {
        bytes = b
        const now = Date.now()
        if (now - lastView >= 250) {
          lastView = now
          onProgress?.({ done, total: fileCount, bytes, totalBytes: knownTotal })
        }
        push()
      },
      onPart: (n) => {
        // The panel is easy to miss, and mobile never opens it.
        if (n === 2) showAppToast('This ZIP is over 1 GB, so it will download in parts', { tone: 'info' })
        part = n
        push(true)
      },
    })
    updateUpload(id, {
      state: result.saved > 0 ? 'done' : 'error',
      percent: 100,
      speedBps: undefined,
      detail: `${result.saved} file${result.saved === 1 ? '' : 's'}${result.parts ? ` in ${result.parts} ZIPs` : ''}${result.failed ? ` Â· ${result.failed} failed` : ''}`,
      error: result.saved > 0 ? undefined : 'No files could be downloaded',
    })
    return result
  } catch (err) {
    if (ctrl.signal.aborted) {
      updateUpload(id, { state: 'cancelled', speedBps: undefined, error: 'Cancelled' })
      return { saved: 0, failed: 0, cancelled: true }
    }
    updateUpload(id, { state: 'error', speedBps: undefined, error: errorMessage(err, 'ZIP failed') })
    throw err
  } finally {
    zipAborts.delete(id)
  }
}

async function* zipEntries(
  items: ZipItem[],
  result: ZipResult,
  onDone: (done: number) => void,
  signal?: AbortSignal
): AsyncGenerator<{ name: string; input: Response | Blob; url: string; lastModified?: Date }> {
  const pending = items.map(() => null as Promise<Response | Blob | null> | null)
  const start = (i: number): void => {
    if (i < items.length && !pending[i]) pending[i] = fetchItem(items[i], signal)
  }
  for (let i = 0; i < Math.min(PREFETCH, items.length); i++) start(i)

  for (let i = 0; i < items.length; i++) {
    signal?.throwIfAborted()
    start(i)
    const input = await pending[i]
    pending[i] = null
    start(i + PREFETCH)
    if (input) {
      result.saved++
      yield { name: items[i].name, input, url: items[i].url }
    } else {
      result.failed++
    }
    onDone(i + 1)
  }
}

async function fetchItem(item: ZipItem, signal?: AbortSignal): Promise<Response | Blob | null> {
  const embedPromise = embedForDownload(item.songId, item.name)
  const input = await fetchItemRaw(item, signal)
  const embed = await embedPromise
  if (!input || !embed) return input
  try {
    const blob = input instanceof Blob ? input : await input.blob()
    return await embedSafe(blob, embed)
  } catch {
    return null
  }
}

async function fetchItemRaw(item: ZipItem, signal?: AbortSignal): Promise<Response | Blob | null> {
  if (item.blob) return item.blob
  if (item.cdnPath) {
    const cdn = await cdnService.tryDownload(item.cdnPath).catch(() => null)
    if (cdn) return cdn.blob
  }
  const opened = await openZipItem(item, signal)
  return opened ? resumableZipBody(item, opened, signal) : null
}

// A connection can stop sending partway through a file without ever failing:
// no error, no close. Nothing timed that out, so one stalled file left a
// many-GB ZIP sitting at the same percent for good, and one that did fail
// threw the whole archive away. Now a file whose bytes stop for STALL_MS while
// the ZIP waits on it, or whose connection drops, picks up where it stopped.
const STALL_MS = 30_000
// No response headers by now counts as a failed request.
const HEADERS_TIMEOUT_MS = 60_000
// Tries for a file's first request (network errors, 5xx, 429)...
const OPEN_ATTEMPTS = 3
// ...and times one file may resume before the ZIP gives up on it.
const MAX_RESUMES = 5

interface OpenedItem { res: Response; request: AbortController }

function logZip(message: string): void {
  console.warn(`[zip] ${message}`)
  runLog('zip', message)
}

/** An AbortController of its own that also follows `signal` (the user's
 *  cancel), so one stalled request can be dropped without the rest. */
function linkedAbort(signal?: AbortSignal): AbortController {
  const ctrl = new AbortController()
  if (signal?.aborted) ctrl.abort(signal.reason)
  else signal?.addEventListener('abort', () => ctrl.abort(signal.reason), { once: true })
  return ctrl
}

/** Waits before another try: longer each time, and for as long as the
 *  device is offline. Rejects if `signal` fires. */
async function zipRetryPause(attempt: number, signal?: AbortSignal, atLeastMs = 0): Promise<void> {
  const wait = (ms: number | null): Promise<void> => new Promise((resolve, reject) => {
    const done = (): void => { clearTimeout(timer); window.removeEventListener('online', done); signal?.removeEventListener('abort', stop); resolve() }
    const stop = (): void => { clearTimeout(timer); window.removeEventListener('online', done); reject(signal?.reason ?? new DOMException('Aborted', 'AbortError')) }
    const timer = ms == null ? undefined : setTimeout(done, ms)
    if (ms == null) window.addEventListener('online', done)
    signal?.addEventListener('abort', stop, { once: true })
    if (signal?.aborted) stop()
  })
  if (navigator.onLine === false) await wait(null)
  await wait(Math.max(atLeastMs, Math.min(2000 * 2 ** (attempt - 1), 20_000)))
}

/** The item's request, retried a few times on a network error, 5xx or 429.
 *  Null when the server says no (4xx) or every try failed. */
async function openZipItem(item: ZipItem, signal?: AbortSignal, headers?: Record<string, string>): Promise<OpenedItem | null> {
  for (let attempt = 1; ; attempt++) {
    const request = linkedAbort(signal)
    const timer = setTimeout(() => request.abort(new DOMException('No response', 'TimeoutError')), HEADERS_TIMEOUT_MS)
    let failure: string
    let serverWait = 0
    try {
      const res = await fetch(item.url, { credentials: 'omit', signal: request.signal, headers })
      if (res.ok) return { res, request }
      void res.body?.cancel().catch(() => {})
      failure = `HTTP ${res.status}`
      serverWait = Math.min(retryAfterMs(res) ?? 0, 60_000)
      if (res.status < 500 && res.status !== 429) { logZip(`"${item.name}": ${failure}, left out`); return null }
    } catch (e) {
      if (signal?.aborted) return null
      failure = e instanceof Error ? `${e.name}: ${e.message}` : String(e)
    } finally {
      clearTimeout(timer)
    }
    if (attempt >= OPEN_ATTEMPTS) { logZip(`"${item.name}": ${failure} after ${attempt} tries, left out`); return null }
    logZip(`"${item.name}": ${failure}, trying again (${attempt}/${OPEN_ATTEMPTS})`)
    try { await zipRetryPause(attempt, signal, serverWait) } catch { return null }
  }
}

/** The response with a body that resumes after a stall or a dropped
 *  connection: a Range request for the rest, checked to be the same file
 *  (size and ETag) so the bytes join up. client-zip reads the body, size and
 *  date off the Response, so the stand-in carries the same headers. */
function resumableZipBody(item: ZipItem, opened: OpenedItem, signal?: AbortSignal): Response {
  const first = opened.res
  if (!first.body) return first
  const total = Number(first.headers.get('content-length')) || 0
  const etag = first.headers.get('etag')
  let request = opened.request
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = first.body.getReader()
  let received = 0
  let resumes = 0
  let failure = ''
  let waiting = false
  let lastByteAt = Date.now()
  // Started on the first read, and judged only while the ZIP is waiting on
  // this file: a prefetched file sits unread until its turn, which isn't a stall.
  let watchdog: ReturnType<typeof setInterval> | null = null
  const finish = (): void => { if (watchdog) clearInterval(watchdog) }

  const giveUp = (why: string): Error => {
    finish()
    logZip(`"${item.name}": giving up at ${received} of ${total || '?'} bytes, ${why}`)
    return new Error(`Couldn't download "${item.name.split('/').pop()}": ${why}`)
  }

  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      watchdog ??= setInterval(() => {
        if (waiting && Date.now() - lastByteAt > STALL_MS) request.abort(new DOMException(`no data for ${STALL_MS / 1000}s`, 'TimeoutError'))
      }, 5000)
      for (;;) {
        if (reader) {
          try {
            waiting = true
            lastByteAt = Date.now()
            const { done, value } = await reader.read()
            waiting = false
            if (done) {
              if (total && received < total) throw new Error(`the connection closed at ${received} of ${total} bytes`)
              finish()
              controller.close()
              return
            }
            received += value.byteLength
            controller.enqueue(value)
            return
          } catch (e) {
            waiting = false
            if (signal?.aborted) { finish(); throw signal.reason ?? e }
            const reason = request.signal.reason
            failure = reason instanceof DOMException && reason.name === 'TimeoutError' ? reason.message
              : e instanceof Error ? e.message : String(e)
          }
          reader.cancel().catch(() => {})
          reader = null
        }
        if (!total || ++resumes > MAX_RESUMES) throw giveUp(total ? `the connection kept dropping (${failure})` : failure)
        logZip(`"${item.name}": ${failure} at ${received} of ${total} bytes, resuming (${resumes}/${MAX_RESUMES})`)
        try { await zipRetryPause(resumes, signal) } catch (e) { finish(); throw e }
        const next = await openZipItem(item, signal, { Range: `bytes=${received}-` })
        if (signal?.aborted) { finish(); throw signal.reason }
        if (!next) { failure = 'the server would not resume'; continue }
        const range = /^bytes (\d+)-\d+\/(\d+)$/.exec(next.res.headers.get('content-range') ?? '')
        const sameFile = next.res.status === 206 && range && Number(range[1]) === received && Number(range[2]) === total
          && (!etag || !next.res.headers.get('etag') || next.res.headers.get('etag') === etag)
        if (!sameFile || !next.res.body) {
          next.request.abort()
          throw giveUp(`the server sent the file again from another point or as another version (HTTP ${next.res.status})`)
        }
        request = next.request
        reader = next.res.body.getReader()
      }
    },
    cancel(reason) {
      finish()
      void reader?.cancel(reason).catch(() => {})
    },
  })
  return new Response(body, { status: first.status, headers: first.headers })
}

/** Two selected folders can both hold "Untitled.mp3" - suffix repeats the
 *  way a file manager would ("Untitled (2).mp3") instead of letting the
 *  later entry shadow the earlier one inside the archive. */
function dedupeNames(items: ZipItem[]): ZipItem[] {
  const seen = new Set<string>()
  return items.map((item) => {
    let name = item.name
    const dot = name.lastIndexOf('.')
    const stem = dot > name.lastIndexOf('/') ? name.slice(0, dot) : name
    const ext = name.slice(stem.length)
    for (let n = 2; seen.has(name.toLowerCase()); n++) name = `${stem} (${n})${ext}`
    seen.add(name.toLowerCase())
    return name === item.name ? item : { ...item, name }
  })
}

function sanitizeName(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()
}
