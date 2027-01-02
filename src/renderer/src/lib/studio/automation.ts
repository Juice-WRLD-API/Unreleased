// Automation: a control's value drawn along the timeline. Points hold the control's own
// value (Hz, dB, percent); between them the control moves the way its knob does, so a
// filter sweeps evenly by ear, and a bend makes the line start late or early.
import type { AutoSpec } from './dsp/mixer'
import { CHAIN } from './dsp/legacy'
import { fromKnob, fxDef, paramOf, toKnob, type FxParam, type SmEffect } from './effects'

export interface AutoPoint {
  /** Timeline seconds. */
  t: number
  v: number
  /** How the line to the next point curves, -1 (sooner) to 1 (later). Missing is straight. */
  bend?: number
}

/** What a lane of automation moves: `gain`, `pan`, `width`, `send:<bus>`, `shared:<reverb|echo|chorus>`,
 *  `chain:<knob>`, `fx:<effect id>:<setting>` or `mix:<effect id>`. */
export interface SmAutomation {
  id: string
  to: string
  pts: AutoPoint[]
  /** Switched off: drawn, not heard. */
  off?: boolean
  /** Its lane is shown under the track. */
  open?: boolean
}

/** What automation can reach on a strip. */
export interface AutoHost { rack?: SmEffect[]; auto?: SmAutomation[] }

export const GAIN_MAX = 2
/** A fader's travel: 0 dB at 71%, and even steps by ear below it. */
export const faderToGain = (x: number): number => GAIN_MAX * Math.min(1, Math.max(0, x)) ** 2
export const gainToFader = (g: number): number => Math.sqrt(Math.min(GAIN_MAX, Math.max(0, g)) / GAIN_MAX)

const SHARED = ['reverb', 'echo', 'chorus'] as const
/** How hard a full send drives each of the shared effects. */
export const SHARED_DRIVE = [0.9, 0.7, 0.7]
const SHARED_NAMES: Record<string, string> = { reverb: 'Reverb', echo: 'Echo', chorus: 'Chorus' }
const CHAIN_NAMES: Record<string, string> = { lowCut: 'Low cut', comp: 'Comp', presence: 'Presence', air: 'Air', drive: 'Drive', doubler: 'Doubler', lofi: 'Lo-fi' }

/** A control automation can move: how its values run, and what to call it. */
export interface AutoTarget { to: string; name: string; toUnit: (v: number) => number; fromUnit: (x: number) => number; show: (v: number) => string; def: number; /** Straight in its own value, so two points draw it exactly. */ straight: boolean; steps?: boolean }

const share = (to: string, name: string, def: number, max = 1): AutoTarget => ({ to, name, def, straight: true, toUnit: (v) => v / max, fromUnit: (x) => x * max, show: (v) => `${Math.round(v * 100)}%` })

export const showGain = (g: number): string => (g < 0.0005 ? '-∞ dB' : `${g > 1.005 ? '+' : ''}${(20 * Math.log10(g)).toFixed(1).replace('-0.0', '0.0')} dB`)
export const showPan = (p: number): string => (Math.abs(p) < 0.005 ? 'Center' : `${Math.round(Math.abs(p) * 100)}% ${p < 0 ? 'left' : 'right'}`)

/** The control `to` names on this strip, or null when it's gone. */
export function autoTarget(host: AutoHost, to: string, busName: (id: string) => string | undefined, show: (q: FxParam, v: number) => string): AutoTarget | null {
  if (to === 'gain') return { to, name: 'Volume', def: 1, straight: false, toUnit: gainToFader, fromUnit: faderToGain, show: showGain }
  if (to === 'pan') return { to, name: 'Pan', def: 0, straight: true, toUnit: (v) => (v + 1) / 2, fromUnit: (x) => x * 2 - 1, show: showPan }
  if (to === 'width') return share(to, 'Width', 1, 2)
  const [kind, a, b] = to.split(':')
  if (kind === 'send') { const name = busName(a); return name ? share(to, `Send to ${name}`, 0) : null }
  if (kind === 'shared') return SHARED_NAMES[a] ? share(to, SHARED_NAMES[a], 0) : null
  if (kind === 'chain') return CHAIN_NAMES[a] ? share(to, CHAIN_NAMES[a], 0) : null
  const fx = host.rack?.find((f) => f.id === a), def = fx && fxDef(fx.type)
  if (!fx || !def) return null
  if (kind === 'mix') return share(to, `${def.name}: mix`, fx.mix ?? def.mix ?? 1)
  const q = kind === 'fx' ? paramOf(def, b) : undefined
  if (!q || q.hidden) return null
  return { to, name: `${def.name}: ${q.label}`, def: fx.p?.[q.id] ?? q.def, straight: !q.log, steps: !!q.options || !!q.toggle, toUnit: (v) => toKnob(q, v), fromUnit: (x) => fromKnob(q, x), show: (v) => show(q, v) }
}

/** Everything on a strip that can be automated, by group. */
export function autoChoices(host: AutoHost, buses: { id: string; name: string }[], lane: boolean): { group: string; items: { to: string; name: string }[] }[] {
  const out: { group: string; items: { to: string; name: string }[] }[] = [{ group: 'Mixer', items: [{ to: 'gain', name: 'Volume' }, ...(lane ? [{ to: 'pan', name: 'Pan' }, { to: 'width', name: 'Width' }] : [])] }]
  if (lane) {
    if (buses.length) out.push({ group: 'Sends', items: buses.map((b) => ({ to: `send:${b.id}`, name: b.name })) })
    out.push({ group: 'Quick effects', items: [...Object.entries(CHAIN_NAMES).map(([k, name]) => ({ to: `chain:${k}`, name })), ...SHARED.map((k) => ({ to: `shared:${k}`, name: `${SHARED_NAMES[k]} send` }))] })
  }
  for (const fx of host.rack ?? []) {
    const def = fxDef(fx.type)
    if (def) out.push({ group: def.name, items: [...def.params.filter((q) => !q.hidden).map((q) => ({ to: `fx:${fx.id}:${q.id}`, name: q.label })), { to: `mix:${fx.id}`, name: 'Mix' }] })
  }
  return out
}

/** 0 to 1 along a bent line. */
export const bendAt = (x: number, bend = 0): number => (bend === 0 ? x : x ** 6 ** bend)

/** The value at time `t`. */
export function autoValue(pts: AutoPoint[], t: number, target: AutoTarget): number {
  if (!pts.length) return target.def
  if (t <= pts[0].t) return pts[0].v
  let i = 0
  while (i + 1 < pts.length && pts[i + 1].t <= t) i++
  const a = pts[i], b = pts[i + 1]
  if (!b) return a.v
  if (target.steps) return a.v
  const x = bendAt((t - a.t) / Math.max(1e-9, b.t - a.t), a.bend), u = target.toUnit(a.v), w = target.toUnit(b.v)
  return target.fromUnit(u + (w - u) * x)
}

/** Points sorted, with at most two at one time (a jump). */
export function tidyPoints(pts: AutoPoint[]): AutoPoint[] {
  const out: AutoPoint[] = []
  for (const p of [...pts].map((q) => ({ ...q, t: Math.max(0, q.t) })).sort((a, b) => a.t - b.t)) {
    if (out.length > 1 && Math.abs(out[out.length - 1].t - p.t) < 1e-6 && Math.abs(out[out.length - 2].t - p.t) < 1e-6) out.pop()
    out.push(p)
  }
  return out
}

/** Puts a drawn stroke in place of whatever was there between its ends. */
export function drawPoints(pts: AutoPoint[], stroke: AutoPoint[], target: AutoTarget): AutoPoint[] {
  if (!stroke.length) return pts
  const s = tidyPoints(stroke), a = s[0].t, b = s[s.length - 1].t
  const before = pts.filter((p) => p.t < a - 1e-6), after = pts.filter((p) => p.t > b + 1e-6)
  // Hold the line outside the stroke where it was.
  const edges: AutoPoint[] = pts.length && after.length ? [{ t: b, v: autoValue(pts, b, target) }] : []
  return tidyPoints([...before, ...(before.length ? [{ t: a, v: autoValue(pts, a, target) }] : []), ...thin(s, target), ...edges, ...after])
}

/** Drops points a straight line through their neighbours already passes near. */
export function thin(pts: AutoPoint[], target: AutoTarget, slack = 0.012): AutoPoint[] {
  if (pts.length < 3) return pts
  const a = pts[0], b = pts[pts.length - 1], ua = target.toUnit(a.v), ub = target.toUnit(b.v)
  let worst = 0, at = 0
  for (let i = 1; i < pts.length - 1; i++) {
    const line = ua + (ub - ua) * (pts[i].t - a.t) / Math.max(1e-9, b.t - a.t), d = Math.abs(target.toUnit(pts[i].v) - line)
    if (d > worst) { worst = d; at = i }
  }
  if (worst <= slack) return [a, b]
  return [...thin(pts.slice(0, at + 1), target, slack), ...thin(pts.slice(at), target, slack).slice(1)]
}

/** The line as the mixer takes it: straight pieces of raw values. */
export function autoSpec(a: SmAutomation, target: AutoTarget, rack: SmEffect[] | undefined): AutoSpec | null {
  if (a.off || !a.pts.length) return null
  const pts: number[] = []
  const drive = target.to.startsWith('shared:') ? SHARED_DRIVE[SHARED.indexOf(target.to.slice(7) as typeof SHARED[number])] : 1
  const add = (t: number, v: number): void => { pts.push(t, v * drive) }
  a.pts.forEach((p, i) => {
    add(p.t, p.v)
    const next = a.pts[i + 1]
    if (!next) return
    if (target.steps) { add(next.t, p.v); return }
    if (target.straight && !p.bend) return
    const span = next.t - p.t, n = Math.min(48, Math.max(1, Math.ceil(span / 0.01)))
    for (let k = 1; k < n; k++) add(p.t + span * k / n, autoValue([p, next], p.t + span * k / n, target))
  })
  // Where the engines keep the control.
  let to = target.to
  const [kind, x, y] = to.split(':')
  if (kind === 'shared') to = `shared:${SHARED.indexOf(x as typeof SHARED[number])}`
  else if (kind === 'chain') to = `chain:${CHAIN[x as keyof typeof CHAIN]}`
  else if (kind === 'fx') {
    const fx = rack?.find((f) => f.id === x), at = fx ? fxDef(fx.type)?.params.findIndex((q) => q.id === y) ?? -1 : -1
    if (at < 0) return null
    to = `fx:${x}:${at}`
  }
  return { to, pts }
}

/** Moves the points between `from` and `to` by `by` seconds, taking the place of what's there. */
export function shiftPoints(pts: AutoPoint[], from: number, to: number, by: number): AutoPoint[] {
  const inside = pts.filter((p) => p.t >= from - 1e-6 && p.t <= to + 1e-6)
  if (!inside.length) return pts
  const kept = pts.filter((p) => !inside.includes(p) && !(p.t >= from + by - 1e-6 && p.t <= to + by + 1e-6))
  return tidyPoints([...kept, ...inside.map((p) => ({ ...p, t: p.t + by }))])
}

// ─── Shapes ──────────────────────────────────────────────────────────────────

export const AUTO_SHAPES = ['Ramp up', 'Ramp down', 'Swell', 'Dip', 'Wave', 'Pulse', 'Chop'] as const
export type AutoShape = (typeof AUTO_SHAPES)[number]

/** A ready-made line between two times, around the control's usual value. `every` is how long a wave or pulse lasts. */
export function shapePoints(kind: AutoShape, from: number, to: number, every: number, base: number, target: AutoTarget): AutoPoint[] {
  const u = Math.min(1, Math.max(0, target.toUnit(base))), span = to - from
  // A control that goes both ways, or one sitting at nothing, uses its whole travel.
  const both = Math.abs(target.toUnit(target.def) - 0.5) < 0.01 && u > 0.4 && u < 0.6, top = both || u < 0.05 ? 1 : u, low = 0
  const at = (t: number, x: number, bend?: number): AutoPoint => ({ t, v: target.fromUnit(Math.min(1, Math.max(0, x))), ...(bend ? { bend } : {}) })
  if (span <= 0) return []
  if (kind === 'Ramp up') return [at(from, low), at(to, top)]
  if (kind === 'Ramp down') return [at(from, top), at(to, low)]
  if (kind === 'Swell') return [at(from, u, 0.4), at(from + span / 2, both || u < 0.05 ? 1 : Math.min(1, u + 0.25), -0.4), at(to, u)]
  if (kind === 'Dip') return [at(from, u, -0.4), at(from + span / 2, u * 0.45, 0.4), at(to, u)]
  const n = Math.max(1, Math.round(span / every)), each = span / n, out: AutoPoint[] = []
  if (kind === 'Wave') {
    const mid = both ? 0.5 : u < 0.05 ? 0.5 : u, swing = Math.min(0.35, 1 - mid || 0.35, mid)
    for (let i = 0; i <= n * 8; i++) out.push(at(from + each * i / 8, mid + swing * Math.sin(i / 4 * Math.PI)))
  } else if (kind === 'Pulse') for (let i = 0; i < n; i++) out.push(at(from + i * each, top * 0.25, -0.5), at(from + (i + 0.75) * each, top), at(from + (i + 1) * each, top))
  else for (let i = 0; i < n; i++) out.push(at(from + i * each, top), at(from + (i + 0.5) * each, top), at(from + (i + 0.5) * each, low), at(from + (i + 1) * each, low))
  return tidyPoints(out)
}
