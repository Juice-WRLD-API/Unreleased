// Edits to a project's mix, all pure: effects on lanes, buses and the master, sends,
// outputs and automation. A strip is named by its lane or bus id, or 'master'.
import type { SmProject, SmTrack } from '../sessionMaker'
import { projectKey, type SmBus, type SmSend, type SmStrip } from './mixSpec'
import type { AutoHost, AutoPoint, SmAutomation } from './automation'
import { fxDef, paramOf, type FxPreset, type FxType, type SmEffect } from './effects'
import { uid } from './id'

export const MASTER = 'master'

export const stripOf = (p: SmProject, id: string): SmStrip | undefined => p.tracks.find((t) => t.id === id) ?? p.buses?.find((b) => b.id === id)
export const isBus = (p: SmProject, id: string): boolean => !!p.buses?.some((b) => b.id === id)
export const stripName = (p: SmProject, id: string): string => (id === MASTER ? 'Master' : stripOf(p, id)?.name || 'Track')
export const rackOf = (p: SmProject, id: string): SmEffect[] => (id === MASTER ? p.masterRack : stripOf(p, id)?.rack) ?? []
export const autoOfHost = (p: SmProject, id: string): SmAutomation[] => (id === MASTER ? p.masterAuto : stripOf(p, id)?.auto) ?? []
export const hostOf = (p: SmProject, id: string): AutoHost => ({ rack: rackOf(p, id), auto: autoOfHost(p, id) })
export const findEffect = (p: SmProject, fxId: string): { host: string; fx: SmEffect } | null => {
  for (const id of [...p.tracks.map((t) => t.id), ...(p.buses ?? []).map((b) => b.id), MASTER]) {
    const fx = rackOf(p, id).find((f) => f.id === fxId)
    if (fx) return { host: id, fx }
  }
  return null
}

/** Changes a lane or a bus; missing keys in `patch` stay, undefined ones go. */
export function patchStrip(p: SmProject, id: string, patch: Partial<SmStrip>): SmProject {
  const edit = <T extends SmStrip>(s: T): T => {
    const next = { ...s, ...patch }
    for (const k of Object.keys(patch) as (keyof SmStrip)[]) if (patch[k] === undefined) delete next[k]
    return next
  }
  if (p.tracks.some((t) => t.id === id)) return { ...p, tracks: p.tracks.map((t) => (t.id === id ? edit(t) : t)) }
  return p.buses ? { ...p, buses: p.buses.map((b) => (b.id === id ? edit(b) : b)) } : p
}

/** Automation of effects that are no longer on the strip goes with them. */
const stillThere = (auto: SmAutomation[] | undefined, rack: SmEffect[]): SmAutomation[] | undefined => {
  const kept = auto?.filter((a) => { const [kind, id] = a.to.split(':'); return (kind !== 'fx' && kind !== 'mix') || rack.some((f) => f.id === id) })
  return kept?.length ? kept : undefined
}

/** The automation a lane is left with once its effects are cleared. */
export const withoutFxAuto = (auto: SmAutomation[] | undefined): SmAutomation[] | undefined => {
  const kept = auto?.filter((a) => !/^(chain|shared|fx|mix):/.test(a.to))
  return kept?.length ? kept : undefined
}

export function withRack(p: SmProject, id: string, rack: SmEffect[]): SmProject {
  const auto = stillThere(autoOfHost(p, id), rack)
  if (id === MASTER) {
    const { masterRack: _, masterAuto: __, ...rest } = p
    return { ...rest, ...(rack.length ? { masterRack: rack } : {}), ...(auto ? { masterAuto: auto } : {}) }
  }
  return patchStrip(p, id, { rack: rack.length ? rack : undefined, auto })
}

export function withAuto(p: SmProject, id: string, auto: SmAutomation[]): SmProject {
  if (id === MASTER) { const { masterAuto: _, ...rest } = p; return auto.length ? { ...rest, masterAuto: auto } : rest }
  return patchStrip(p, id, { auto: auto.length ? auto : undefined })
}

// ─── Effects ─────────────────────────────────────────────────────────────────

/** A new effect as it's added: in the song's key when it has one. */
export function makeEffect(p: SmProject, type: FxType, preset?: FxPreset): SmEffect {
  const def = fxDef(type)!, key = projectKey(p)
  const values: Record<string, number> = { ...(key && paramOf(def, 'key') ? key : {}), ...preset?.p }
  return { id: uid(), type, ...(preset?.mix != null ? { mix: preset.mix } : {}), ...(Object.keys(values).length ? { p: values } : {}) }
}

export function addEffect(p: SmProject, id: string, fx: SmEffect, at?: number): SmProject {
  const rack = [...rackOf(p, id)]
  // A limiter on the master belongs at the end; anything added after it goes in front.
  const last = rack[rack.length - 1]
  const end = id === MASTER && last?.type === 'limiter' && fx.type !== 'limiter' ? rack.length - 1 : rack.length
  rack.splice(at ?? end, 0, fx)
  return withRack(p, id, rack)
}

export const removeEffect = (p: SmProject, id: string, fxId: string): SmProject => withRack(p, id, rackOf(p, id).filter((f) => f.id !== fxId))

export function patchEffect(p: SmProject, id: string, fxId: string, patch: Partial<Omit<SmEffect, 'id' | 'type'>>): SmProject {
  return withRack(p, id, rackOf(p, id).map((f) => {
    if (f.id !== fxId) return f
    const next = { ...f, ...patch }
    if (!next.off) delete next.off
    if (next.mix == null) delete next.mix
    if (!next.p || !Object.keys(next.p).length) delete next.p
    return next
  }))
}

/** One setting; put back at its default, it isn't kept. */
export function setParam(fx: SmEffect, param: string, v: number): Record<string, number> {
  const q = paramOf(fxDef(fx.type)!, param), p = { ...fx.p, [param]: v }
  if (q && Math.abs(q.def - v) < 1e-9) delete p[param]
  return p
}

/** A preset's settings on an effect. The song's key isn't part of a preset. */
export function presetParams(fx: SmEffect, preset: FxPreset): Pick<SmEffect, 'mix' | 'p'> {
  const keep: Record<string, number> = {}
  for (const k of ['key', 'scale', 'skip']) if (fx.p?.[k] != null && preset.p[k] == null) keep[k] = fx.p[k]
  return { mix: preset.mix, p: { ...keep, ...preset.p } }
}

/** Moves an effect along its rack, or onto another strip, with its automation. */
export function moveEffect(p: SmProject, from: string, fxId: string, to: string, at: number): SmProject {
  const rack = rackOf(p, from), i = rack.findIndex((f) => f.id === fxId)
  if (i < 0) return p
  if (from === to) {
    const next = rack.filter((f) => f.id !== fxId)
    next.splice(at > i ? at - 1 : at, 0, rack[i])
    return next.every((f, k) => f === rack[k]) ? p : withRack(p, from, next)
  }
  const mine = autoOfHost(p, from).filter((a) => a.to.split(':')[1] === fxId)
  const moved = addEffect(removeEffect(p, from, fxId), to, rack[i], at)
  return mine.length ? withAuto(moved, to, [...autoOfHost(moved, to), ...mine]) : moved
}

/** Copies of effects, with ids of their own. */
export const cloneRack = (rack: readonly SmEffect[]): SmEffect[] => rack.map((f) => ({ ...f, id: uid(), ...(f.p ? { p: { ...f.p } } : {}) }))

/** A copy of a lane or bus with its own ids, its automation following the copied effects. */
export function copyStrip<T extends SmStrip>(s: T): T {
  const rack = s.rack && cloneRack(s.rack), ids = new Map(s.rack?.map((f, i) => [f.id, rack![i].id]))
  const auto = s.auto?.map((a) => { const [kind, id, ...rest] = a.to.split(':'); return { ...a, id: uid(), to: kind === 'fx' && ids.has(id) ? [kind, ids.get(id), ...rest].join(':') : a.to } })
  return { ...s, id: uid(), ...(rack ? { rack } : {}), ...(auto ? { auto } : {}) }
}

// ─── Buses, sends and outputs ────────────────────────────────────────────────

const newBus = (p: SmProject, name: string, extra: Partial<SmBus> = {}): SmBus => {
  const taken = new Set((p.buses ?? []).map((b) => b.name))
  let n = name
  for (let i = 2; taken.has(n); i++) n = `${name} ${i}`
  return { id: uid(), name: n, gain: 1, muted: false, solo: false, ...extra }
}

export function addBus(p: SmProject, name: string, extra: Partial<SmBus> = {}): { project: SmProject; id: string } {
  const bus = newBus(p, name, extra)
  return { project: { ...p, buses: [...(p.buses ?? []), bus] }, id: bus.id }
}

/** Plays the strips through a bus of their own, which goes where they went. */
export function groupStrips(p: SmProject, ids: readonly string[], name: string): { project: SmProject; id: string } {
  const went = new Set(ids.map((x) => stripOf(p, x)?.out)), out = went.size === 1 ? [...went][0] : undefined
  const { project, id } = addBus(p, name, out ? { out } : {})
  return { project: ids.reduce((q, x) => patchStrip(q, x, { out: id }), project), id }
}

/** A bus with one effect on it, all wet, for lanes to send to. */
export function addReturn(p: SmProject, type: FxType, preset?: FxPreset): { project: SmProject; id: string } {
  const fx: SmEffect = { ...makeEffect(p, type, preset), mix: 1 }
  return addBus(p, fxDef(type)!.name, { rack: [fx] })
}

const outs = (s: SmStrip): string[] => [...(s.out ? [s.out] : []), ...(s.sends ?? []).map((x) => x.to)]

/** Whether sound from one strip may go to a bus: never round in a circle. */
export function canFeed(p: SmProject, from: string, to: string): boolean {
  if (from === to || !isBus(p, to)) return false
  const seen = new Set<string>(), todo = [to]
  while (todo.length) {
    const id = todo.pop()!
    if (id === from) return false
    if (seen.has(id)) continue
    seen.add(id)
    const b = p.buses!.find((x) => x.id === id)
    if (b) todo.push(...outs(b))
  }
  return true
}

export const setOut = (p: SmProject, id: string, to: string | undefined): SmProject => (to && !canFeed(p, id, to) ? p : patchStrip(p, id, { out: to }))

export function setSend(p: SmProject, id: string, to: string, patch: { level?: number; pre?: boolean }): SmProject {
  const s = stripOf(p, id)
  if (!s || !canFeed(p, id, to)) return p
  const sends = [...(s.sends ?? [])], i = sends.findIndex((x) => x.to === to)
  const next: SmSend = { ...(sends[i] ?? { to, level: 0.5 }), ...patch }
  if (!next.pre) delete next.pre
  if (i < 0) sends.push(next); else sends[i] = next
  return patchStrip(p, id, { sends })
}

export function dropSend(p: SmProject, id: string, to: string): SmProject {
  const s = stripOf(p, id)
  if (!s) return p
  const sends = (s.sends ?? []).filter((x) => x.to !== to), auto = s.auto?.filter((a) => a.to !== `send:${to}`)
  return patchStrip(p, id, { sends: sends.length ? sends : undefined, auto: auto?.length ? auto : undefined })
}

/** Takes a bus away. What played into it goes where it went. */
export function removeBus(p: SmProject, id: string): SmProject {
  const bus = p.buses?.find((b) => b.id === id)
  if (!bus) return p
  const clean = <T extends SmStrip>(s: T): T => {
    if (!outs(s).includes(id) && !s.auto?.some((a) => a.to === `send:${id}`)) return s
    const next = { ...s }
    if (s.out === id) { if (bus.out) next.out = bus.out; else delete next.out }
    const sends = s.sends?.filter((x) => x.to !== id), auto = s.auto?.filter((a) => a.to !== `send:${id}`)
    if (sends?.length) next.sends = sends; else delete next.sends
    if (auto?.length) next.auto = auto; else delete next.auto
    return next
  }
  const buses = p.buses!.filter((b) => b.id !== id).map(clean)
  const { buses: _, ...rest } = p
  return { ...rest, tracks: p.tracks.map(clean), ...(buses.length ? { buses } : {}) }
}

export function moveBus(p: SmProject, id: string, by: number): SmProject {
  const buses = [...(p.buses ?? [])], i = buses.findIndex((b) => b.id === id), to = Math.min(buses.length - 1, Math.max(0, i + by))
  if (i < 0 || to === i) return p
  buses.splice(to, 0, ...buses.splice(i, 1))
  return { ...p, buses }
}

// ─── Automation ──────────────────────────────────────────────────────────────

/** The lane of automation for a control, made if there is none, and shown. */
export function openAuto(p: SmProject, host: string, to: string): SmProject {
  const all = autoOfHost(p, host), have = all.find((a) => a.to === to)
  if (have) return have.open ? p : withAuto(p, host, all.map((a) => (a === have ? { ...a, open: true } : a)))
  return withAuto(p, host, [...all, { id: uid(), to, pts: [], open: true }])
}
export const patchAuto = (p: SmProject, host: string, autoId: string, patch: Partial<Omit<SmAutomation, 'id' | 'to'>>): SmProject =>
  withAuto(p, host, autoOfHost(p, host).map((a) => {
    if (a.id !== autoId) return a
    const next = { ...a, ...patch }
    if (!next.off) delete next.off
    if (!next.open) delete next.open
    return next
  }))
export const removeAuto = (p: SmProject, host: string, autoId: string): SmProject => withAuto(p, host, autoOfHost(p, host).filter((a) => a.id !== autoId))
export const setAutoPoints = (p: SmProject, host: string, autoId: string, pts: AutoPoint[]): SmProject => patchAuto(p, host, autoId, { pts })

/** Whether a strip has anything of its own set in the mixer. */
export const hasMix = (t: SmTrack | SmBus): boolean => !!(t.rack?.length || t.sends?.length || t.out || t.auto?.length)

/** Sets the song's key. Effects that were in the old one, or in none, move along. */
export function setKey(p: SmProject, key: SmProject['key'] | undefined): SmProject {
  const { key: was, ...rest } = p, next: SmProject = key ? { ...rest, key } : rest
  if (!key) return next
  const move = (f: SmEffect): SmEffect => {
    const def = fxDef(f.type)
    if (!def || !paramOf(def, 'key') || !paramOf(def, 'scale')) return f
    const mine = f.p?.key == null && f.p?.scale == null, same = was && (f.p?.key ?? 0) === was.root && (f.p?.scale ?? 0) === was.scale
    return mine || same ? { ...f, p: { ...f.p, key: key.root, scale: key.scale } } : f
  }
  const strip = <T extends SmStrip>(s: T): T => (s.rack?.length ? { ...s, rack: s.rack.map(move) } : s)
  return { ...next, tracks: p.tracks.map(strip), ...(p.buses ? { buses: p.buses.map(strip) } : {}), ...(p.masterRack ? { masterRack: p.masterRack.map(move) } : {}) }
}
