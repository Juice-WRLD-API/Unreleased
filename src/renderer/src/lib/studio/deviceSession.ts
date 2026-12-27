// Sessions from this device: a zip or a session's own folder, read in place. Only a handle to
// it is kept, so opening the project again later asks nothing, or just whether it may be read.
import type { LocalZip, RemoteZip, ZipEntry } from '../remoteZip'
import { openRemoteZip } from '../remoteZip'
import type { SmProject, Take } from '../sessionMaker'

const PREFIX = 'device:'
export const isDeviceSession = (zipPath: string): boolean => zipPath.startsWith(PREFIX)

type Handle = FileSystemFileHandle | FileSystemDirectoryHandle
type Asking = { queryPermission?(o: { mode: 'read' }): Promise<PermissionState>; requestPermission?(o: { mode: 'read' }): Promise<PermissionState> }
type Pickers = { showOpenFilePicker?(o: unknown): Promise<FileSystemFileHandle[]>; showDirectoryPicker?(o?: unknown): Promise<FileSystemDirectoryHandle> }
/** What was picked: a handle where there are such things, else the files themselves, for as long as the app is open. */
export type Picked = { handle: Handle } | { files: { path: string; file: File }[]; name: string; zip: boolean }

/** The session isn't where it was, or this device never had it. The editor offers to pick it again. */
export class SessionGone extends Error { constructor(readonly zipPath: string) { super(`Studio can't find “${zipPath.split('/').pop()}” on this device`) } }

const KEEP = /\.(wav|aiff?|mp3|m4a|aac|flac|ogg|ptx|ptf|pts)$/i
/** Files in a folder worth looking at; a wrong folder picked by mistake stops here. */
const MOST = 6000

/** Loose files made to read like a zip that packs nothing: each gets the header it would have, worked out when asked for. */
export function filesAsZip(files: readonly { path: string; file: Blob }[]): RemoteZip {
  const parts: { at: number; head: Uint8Array; file: Blob }[] = [], entries: ZipEntry[] = []
  let at = 0
  for (const { path, file } of files) {
    const name = new TextEncoder().encode(path), head = new Uint8Array(30 + name.length), v = new DataView(head.buffer)
    v.setUint32(0, 0x04034b50, true); v.setUint16(26, name.length, true); head.set(name, 30)
    entries.push({ name: path, method: 0, compressedSize: file.size, size: file.size, localHeaderOffset: at, isDir: false })
    parts.push({ at, head, file }); at += head.length + file.size
  }
  const size = at
  const read = async (from: number, to: number): Promise<ArrayBuffer> => {
    const end = Math.min(to, size), out = new Uint8Array(Math.max(0, end - from))
    let lo = 0, hi = parts.length - 1
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (parts[m].at <= from) lo = m; else hi = m - 1 }
    for (let i = lo; i < parts.length && parts[i].at < end; i++) {
      const p = parts[i], body = p.at + p.head.length
      if (from < body) { const a = Math.max(from, p.at); out.set(p.head.subarray(a - p.at, Math.min(end, body) - p.at), a - from) }
      const a = Math.max(from, body), b = Math.min(end, body + p.file.size)
      if (b > a) out.set(new Uint8Array(await p.file.slice(a - body, b - body).arrayBuffer()), a - from)
    }
    return out.buffer
  }
  const local: LocalZip = { size, slice: (from, to) => ({ arrayBuffer: () => read(from, to) }) }
  return { url: '', size, entries, local }
}

async function filesIn(dir: FileSystemDirectoryHandle, path = '', out: { path: string; file: File }[] = []): Promise<{ path: string; file: File }[]> {
  for await (const h of (dir as unknown as { values(): AsyncIterable<Handle> }).values()) {
    if (out.length >= MOST) break
    if (h.name.startsWith('.') || h.name === '__MACOSX') continue
    if (h.kind === 'directory') await filesIn(h, `${path}${h.name}/`, out)
    else if (KEEP.test(h.name)) out.push({ path: path + h.name, file: await h.getFile() })
  }
  return out
}

// ─── Picking and keeping ─────────────────────────────────────────────────────

const DB = 'session-maker-device', STORE = 'sessions'
const memory = new Map<string, Picked>()
async function store<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const ask = indexedDB.open(DB, 1)
    ask.onupgradeneeded = () => { ask.result.createObjectStore(STORE) }
    ask.onsuccess = () => resolve(ask.result); ask.onerror = () => reject(ask.error)
  })
  try {
    return await new Promise<T>((resolve, reject) => { const r = act(db.transaction(STORE, mode).objectStore(STORE)); r.onsuccess = () => resolve(r.result as T); r.onerror = () => reject(r.error) })
  } finally { db.close() }
}

const nameOf = (p: Picked): string => ('handle' in p ? p.handle.name : p.name)

/** Remembers what was picked and gives it the path a project keeps. Picked again for a project that lost it, it takes that project's path. */
export async function keepPicked(p: Picked, as?: string): Promise<string> {
  let zipPath = as
  if (!zipPath && 'handle' in p) {
    // The same file twice is the same session.
    try {
      const [keys, kept] = await Promise.all([store<string[]>('readonly', (s) => s.getAllKeys()), store<Handle[]>('readonly', (s) => s.getAll())])
      for (let i = 0; i < kept.length && !zipPath; i++) if (kept[i].kind === p.handle.kind && await kept[i].isSameEntry(p.handle)) zipPath = keys[i]
    } catch { /* storage off */ }
  }
  zipPath ??= `${PREFIX}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}/${nameOf(p)}`
  memory.set(zipPath, p)
  if ('handle' in p) { const h = p.handle; try { await store('readwrite', (s) => s.put(h, zipPath)) } catch { /* only for as long as the app is open */ } }
  return zipPath
}

const cancelled = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError'

/** Asks for a session zip or folder; null when nothing was picked. */
export async function pickSession(kind: 'zip' | 'folder'): Promise<Picked | null> {
  const w = window as unknown as Pickers
  try {
    if (kind === 'zip' && w.showOpenFilePicker) return { handle: (await w.showOpenFilePicker({ types: [{ description: 'Session', accept: { 'application/zip': ['.zip'] } }] }))[0] }
    if (kind === 'folder' && w.showDirectoryPicker) return { handle: await w.showDirectoryPicker({ id: 'studio-session', mode: 'read' }) }
  } catch (e) { if (cancelled(e)) return null; throw e }
  // Browsers without the pickers: an ordinary file field.
  return new Promise((resolve) => {
    const el = document.createElement('input')
    el.type = 'file'
    if (kind === 'zip') el.accept = '.zip'; else el.webkitdirectory = true
    el.onchange = () => {
      const files = [...(el.files ?? [])]
      if (!files.length) return resolve(null)
      if (kind === 'zip') return resolve({ files: [{ path: files[0].name, file: files[0] }], name: files[0].name, zip: true })
      resolve({ files: files.map((f) => ({ path: f.webkitRelativePath.split('/').slice(1).join('/'), file: f })).filter((f) => KEEP.test(f.path)), name: files[0].webkitRelativePath.split('/')[0], zip: false })
    }
    el.oncancel = () => resolve(null)
    el.click()
  })
}

/** The files of a folder that came without a handle. */
async function filesUnder(dir: FileSystemDirectoryEntry, path = '', out: { path: string; file: File }[] = []): Promise<{ path: string; file: File }[]> {
  const reader = dir.createReader()
  for (;;) {
    const some = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
    if (!some.length || out.length >= MOST) return out
    for (const e of some) {
      if (e.name.startsWith('.') || e.name === '__MACOSX') continue
      if (e.isDirectory) await filesUnder(e as FileSystemDirectoryEntry, `${path}${e.name}/`, out)
      else if (KEEP.test(e.name)) out.push({ path: path + e.name, file: await new Promise<File>((resolve, reject) => (e as FileSystemFileEntry).file(resolve, reject)) })
    }
  }
}

/** A zip or folder dropped on the page. Call it in the drop itself: the browser forgets what was dropped right after. */
export async function droppedSession(d: DataTransfer): Promise<Picked | null> {
  const item = [...d.items].find((i) => i.kind === 'file'), file = item?.getAsFile() ?? null, entry = item?.webkitGetAsEntry?.() ?? null
  const ask = (item as unknown as { getAsFileSystemHandle?(): Promise<Handle | null> } | undefined)?.getAsFileSystemHandle?.()
  if (!entry?.isDirectory && !(file && /\.zip$/i.test(file.name))) return null
  // Some folders never get an answer (Chromium keeps a few places to itself), so it isn't waited for long.
  const handle = await Promise.race([Promise.resolve(ask).catch(() => null), new Promise<null>((resolve) => { setTimeout(() => resolve(null), 1500) })])
  if (handle) return { handle }
  if (entry?.isDirectory) return { files: await filesUnder(entry as FileSystemDirectoryEntry), name: entry.name, zip: false }
  return { files: [{ path: file!.name, file: file! }], name: file!.name, zip: true }
}

/** Reads a session picked before. Asking whether it may be read needs a click behind it, which opening a project is. */
export async function openDeviceSession(zipPath: string, signal?: AbortSignal): Promise<RemoteZip> {
  let p = memory.get(zipPath)
  if (!p) { const handle = await store<Handle | undefined>('readonly', (s) => s.get(zipPath)).catch(() => undefined); if (handle) p = { handle } }
  if (!p) throw new SessionGone(zipPath)
  try {
    if ('handle' in p) {
      const may = p.handle as Asking
      if (may.queryPermission && (await may.queryPermission({ mode: 'read' })) !== 'granted' && (await may.requestPermission?.({ mode: 'read' })) !== 'granted') throw new Error('Studio needs to be allowed to read that session')
      if (p.handle.kind === 'directory') return filesAsZip(await filesIn(p.handle))
      return await openRemoteZip('', signal, await p.handle.getFile())
    }
    return p.zip ? await openRemoteZip('', signal, p.files[0].file) : filesAsZip(p.files)
  } catch (e) {
    if (e instanceof DOMException && e.name === 'NotFoundError') throw new SessionGone(zipPath)
    throw e
  }
}

/** A project whose session was picked again: the same recordings can sit under another folder now, so each take is found by its place, then by its file name. */
export function matchTakes(p: SmProject, takes: readonly Take[]): SmProject {
  const have = new Set(takes.map((t) => t.id)), used = new Set([...p.tracks.flatMap((t) => t.clips.map((c) => c.takeId)), ...(p.reference ? [p.reference.takeId] : []), ...Object.keys(p.takeNames ?? {}), ...Object.keys(p.takeCategory ?? {})])
  const own = new Set([...(p.imports ?? []), ...(p.remotes ?? [])].map((t) => t.id)), to = new Map<string, string>(), file = (id: string): string => id.split('/').pop()!
  for (const id of used) {
    if (have.has(id) || own.has(id)) continue
    const tail = takes.filter((t) => t.id.endsWith(`/${id}`) || id.endsWith(`/${t.id}`)), same = tail.length ? tail : takes.filter((t) => file(t.id) === file(id))
    if (same.length === 1) to.set(id, same[0].id)
  }
  if (!to.size) return p
  const now = (id: string): string => to.get(id) ?? id, keys = <T,>(o?: Record<string, T>): Record<string, T> | undefined => o && Object.fromEntries(Object.entries(o).map(([k, v]) => [now(k), v]))
  return {
    ...p, takeNames: keys(p.takeNames), takeCategory: keys(p.takeCategory), reference: p.reference && { ...p.reference, takeId: now(p.reference.takeId) },
    tracks: p.tracks.map((t) => ({ ...t, clips: t.clips.map((c) => (to.has(c.takeId) ? { ...c, takeId: now(c.takeId) } : c)) })),
  }
}
