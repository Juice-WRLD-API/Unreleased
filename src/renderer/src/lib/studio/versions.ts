// Earlier copies of a project, kept on this device: ones you name, and ones Studio takes by
// itself while you work, thinned out as they get old.
import { projectEnd, type SmProject } from '../sessionMaker'
import { uid } from './id'

export interface Version {
  id: string
  project: string
  at: number
  /** The ones you named are kept until you delete them. */
  name?: string
  data: SmProject
}

const DB = 'session-maker-versions', STORE = 'versions'
/** Time between the copies taken by themselves. */
export const VERSION_EVERY = 10 * 60_000
const HOUR = 3_600_000, DAY = 24 * HOUR

let db: Promise<IDBDatabase> | null = null
const database = (): Promise<IDBDatabase> => (db ??= new Promise((resolve, reject) => {
  const ask = indexedDB.open(DB, 1)
  ask.onupgradeneeded = () => { ask.result.createObjectStore(STORE, { keyPath: 'id' }).createIndex('project', 'project') }
  ask.onsuccess = () => resolve(ask.result)
  ask.onerror = () => { db = null; reject(ask.error) }
}))
async function store<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const s = (await database()).transaction(STORE, mode).objectStore(STORE)
  return new Promise<T>((resolve, reject) => { const r = act(s); r.onsuccess = () => resolve(r.result as T); r.onerror = () => reject(r.error) })
}

/** What makes two copies different: everything but when they were saved and where. */
const contents = (p: SmProject): string => JSON.stringify({ ...p, updatedAt: 0, cloudId: undefined, loop: undefined })
export const sameProject = (a: SmProject, b: SmProject): boolean => contents(a) === contents(b)

/** The unnamed copies to let go: all of the last hour stay, then one an hour, one a day, and none past a month. */
export function outdated(list: readonly Pick<Version, 'id' | 'at' | 'name'>[], now: number): string[] {
  const seen = new Set<string>(), out: string[] = []
  for (const v of [...list].sort((a, b) => b.at - a.at)) {
    const age = now - v.at
    if (v.name != null || age < HOUR) continue
    const slot = age < DAY ? `h${Math.floor(v.at / HOUR)}` : `d${Math.floor(v.at / DAY)}`
    if (age > 30 * DAY || seen.has(slot)) out.push(v.id); else seen.add(slot)
  }
  return out
}

/** A project's versions, newest first. */
export const versionsOf = async (project: string): Promise<Version[]> => (await store<Version[]>('readonly', (s) => s.index('project').getAll(project))).sort((a, b) => b.at - a.at)

/** Keeps a copy. Without a name it's skipped when nothing changed since the last one. */
export function keepVersion(p: SmProject, name?: string): Promise<Version | null> {
  // One at a time, so two asked for together don't both find nothing kept yet.
  const next = queue.then(() => keep(p, name))
  queue = next.catch(() => null)
  return next
}
let queue: Promise<unknown> = Promise.resolve()
async function keep(p: SmProject, name?: string): Promise<Version | null> {
  const list = await versionsOf(p.id)
  if (name == null && (projectEnd(p) <= 0 || (list[0] && sameProject(list[0].data, p)))) return null
  const v: Version = { id: uid(), project: p.id, at: Date.now(), ...(name != null ? { name } : {}), data: p }
  await store('readwrite', (s) => s.put(v))
  for (const id of outdated([v, ...list], v.at)) await dropVersion(id)
  return v
}
export const renameVersion = (v: Version, name: string): Promise<void> => store('readwrite', (s) => s.put({ ...v, name }))
export const dropVersion = (id: string): Promise<void> => store('readwrite', (s) => s.delete(id))
export async function dropVersionsOf(project: string): Promise<void> { for (const v of await versionsOf(project)) await dropVersion(v.id) }

/** Imported files the versions still use, so clearing out unused ones leaves them alone. */
export async function versionImports(): Promise<string[]> {
  return (await store<Version[]>('readonly', (s) => s.getAll())).flatMap((v) => (v.data.imports ?? []).map((t) => t.id))
}

/** Going back to a version keeps who the project is and where its account copy lives. */
export const restored = (now: SmProject, v: Version): SmProject => ({ ...v.data, id: now.id, name: now.name, createdAt: now.createdAt, updatedAt: Date.now(), cloudId: now.cloudId })

/** What differs between a version and now, in short: tracks, clips and length. */
export function versionFacts(p: SmProject): string {
  const clips = p.tracks.reduce((n, t) => n + t.clips.length, 0), fx = p.tracks.reduce((n, t) => n + (t.rack?.length ?? 0), 0) + (p.masterRack?.length ?? 0)
  return [`${p.tracks.length} track${p.tracks.length === 1 ? '' : 's'}`, `${clips} clip${clips === 1 ? '' : 's'}`, ...(fx ? [`${fx} effect${fx === 1 ? '' : 's'}`] : [])].join(' · ')
}
