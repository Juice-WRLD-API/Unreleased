// Turns a project into what the mixer reads (dsp/mixer.ts, and the Windows host): names
// become numbers, scales become notes, solo becomes who is heard. Both engines get the
// same thing, so there's one place that decides what a project sounds like.
import type { SmProject, SmTrack } from '../sessionMaker'
import type { AutoSpec, FxSpec, MixSpec, SendSpec, StripSpec } from './dsp/mixer'
import { CHAIN } from './dsp/legacy'
import { NOTE_BEATS } from './dsp/core'
import { fxDef, fxNumbers, fxTailSeconds, fxValue, paramOf, showValue, type SmEffect } from './effects'
import { autoSpec, autoTarget, SHARED_DRIVE, type SmAutomation } from './automation'

export interface SmSend { to: string; level: number; /** Taken ahead of the fader. */ pre?: boolean }

/** What a lane and a bus have in common. */
export interface SmStrip {
  id: string
  name: string
  /** One of the lane colours, or any CSS colour. */
  color?: string
  gain: number
  pan?: number
  /** Stereo width: 0 mono, 1 as it is, 2 wide. */
  width?: number
  muted: boolean
  solo: boolean
  /** Studio's own effects, in order. */
  rack?: SmEffect[]
  sends?: SmSend[]
  /** The bus it plays into; the master when missing. */
  out?: string
  auto?: SmAutomation[]
}
export type SmBus = SmStrip

const DRIVE = ['soft', 'tube', 'tape', 'hard']
const unit = (x: number | undefined): number => Math.min(1, Math.max(0, x ?? 0))

/** The one-knob chain as numbers, or nothing when it's all off. */
export function chainNumbers(t: Pick<SmTrack, 'chain'>, force = false): number[] | undefined {
  const c = t.chain
  if (!c && !force) return undefined
  const out = new Array<number>(9).fill(0)
  for (const k of ['lowCut', 'comp', 'presence', 'air', 'drive', 'doubler', 'lofi'] as const) out[CHAIN[k]] = unit(c?.[k])
  out[CHAIN.driveMode] = Math.max(0, DRIVE.indexOf(c?.driveMode ?? 'soft'))
  out[CHAIN.voices] = c?.doublerVoices === 4 ? 4 : 2
  return force || out.slice(0, 7).some((v) => v > 0) ? out : undefined
}

export const effectSpec = (fx: SmEffect): FxSpec => ({ id: fx.id, type: fx.type, on: !fx.off, mix: fx.mix ?? fxDef(fx.type)?.mix ?? 1, p: fxNumbers(fx) })
export const rackSpec = (rack: SmEffect[] | undefined): FxSpec[] => (rack ?? []).filter((f) => fxDef(f.type)).map(effectSpec)

/** Where every strip's sound goes, following outputs only, then sends too. */
function feeds(strips: SmStrip[], from: SmStrip, sends: boolean): Set<string> {
  const seen = new Set<string>(), todo = [from]
  while (todo.length) {
    const s = todo.pop()!
    for (const id of [s.out, ...(sends ? (s.sends ?? []).filter((x) => x.level > 0).map((x) => x.to) : [])]) {
      const next = id ? strips.find((b) => b.id === id) : undefined
      if (next && !seen.has(next.id)) { seen.add(next.id); todo.push(next) }
    }
  }
  return seen
}

/** Who is heard: soloing a lane keeps the buses it plays through, soloing a bus keeps
 *  what plays into it, and a lane that only sends there is heard through the bus alone. */
export function heardStrips(p: Pick<SmProject, 'tracks' | 'buses'>): Map<string, 'full' | 'sends' | 'off'> {
  const buses = p.buses ?? [], all: SmStrip[] = [...p.tracks, ...buses], out = new Map<string, 'full' | 'sends' | 'off'>()
  const solo = all.filter((s) => s.solo)
  const under = new Set(solo.flatMap((s) => [...feeds(buses, s, true)]))
  for (const s of all) {
    if (s.muted) { out.set(s.id, 'off'); continue }
    if (!solo.length || s.solo || under.has(s.id)) { out.set(s.id, 'full'); continue }
    const wanted = (ids: Set<string>): boolean => solo.some((x) => ids.has(x.id))
    out.set(s.id, wanted(feeds(buses, s, false)) ? 'full' : wanted(feeds(buses, s, true)) ? 'sends' : 'off')
  }
  return out
}

function autoOf(p: SmProject, s: { rack?: SmEffect[]; auto?: SmAutomation[] }): AutoSpec[] {
  const out: AutoSpec[] = []
  for (const a of s.auto ?? []) {
    const target = autoTarget(s, a.to, (id) => p.buses?.find((b) => b.id === id)?.name, showValue)
    const spec = target && autoSpec(a, target, s.rack)
    if (spec) out.push(spec)
  }
  return out
}

function stripSpec(p: SmProject, s: SmStrip & Partial<Pick<SmTrack, 'chain' | 'fx'>>, heard: 'full' | 'sends' | 'off'): StripSpec {
  const auto = autoOf(p, s), rack = rackSpec(s.rack)
  // A send that's automated has to be there even while it's at nothing.
  const sends: SendSpec[] = (s.sends ?? []).map((x) => ({ to: x.to, level: x.level, ...(x.pre ? { pre: true } : {}) }))
  for (const a of auto) if (a.to.startsWith('send:') && !sends.some((x) => `send:${x.to}` === a.to)) sends.push({ to: a.to.slice(5), level: 0 })
  const shared = [s.fx?.reverb, s.fx?.echo, s.fx?.chorus].map((v, i) => unit(v) * SHARED_DRIVE[i])
  const chain = chainNumbers(s, auto.some((a) => a.to.startsWith('chain:')))
  return {
    id: s.id, gain: s.gain, pan: s.pan ?? 0,
    ...(s.width != null && s.width !== 1 ? { width: s.width } : {}),
    ...(heard === 'off' ? { muted: true } : {}),
    ...(heard === 'sends' ? { outLevel: 0 } : {}),
    ...(chain ? { chain } : {}),
    ...(heard !== 'sends' && shared.some((v) => v > 0) ? { shared } : {}),
    ...(rack.length ? { rack } : {}),
    ...(sends.length ? { sends } : {}),
    ...(s.out && p.buses?.some((b) => b.id === s.out) ? { out: s.out } : {}),
    ...(auto.length ? { auto } : {}),
  }
}

export interface MixExtras { click?: MixSpec['click']; scope?: string | null; /** Leaves out the limiter that catches overs. */ safety?: false }

/** The whole project as the mixer reads it. */
export function mixSpec(p: SmProject, times: { echo: number; reverb: number; preDelay: number }, extras: MixExtras = {}): MixSpec {
  const heard = heardStrips(p), rack = rackSpec(p.masterRack), auto = autoOf(p, { rack: p.masterRack, auto: p.masterAuto })
  return {
    bpm: p.bpm ?? 120, masterGain: p.masterGain, echoSeconds: times.echo, reverbSeconds: times.reverb, preDelay: times.preDelay,
    lanes: p.tracks.map((t) => stripSpec(p, t, heard.get(t.id) ?? 'full')),
    ...(p.buses?.length ? { buses: p.buses.map((b) => stripSpec(p, b, heard.get(b.id) ?? 'full')) } : {}),
    ...(rack.length ? { rack } : {}),
    ...(auto.length ? { auto } : {}),
    safety: extras.safety !== false && !rack.some((f) => f.type === 'limiter' && f.on && f.mix >= 1),
    ...(extras.click ? { click: extras.click } : {}),
    ...(extras.scope ? { scope: extras.scope } : {}),
  }
}

/** How long the mix rings on after its last clip, seconds. */
export function mixTail(p: SmProject): number {
  let most = 0.25
  const bpm = p.bpm ?? 120
  const of = (rack: SmEffect[] | undefined): number => (rack ?? []).reduce((s, f) => s + fxTailSeconds(f, bpm), 0)
  const bus = new Map((p.buses ?? []).map((b) => [b.id, b]))
  const along = (s: SmStrip, seen: string[]): number => {
    if (seen.includes(s.id)) return 0
    const next = [s.out, ...(s.sends ?? []).map((x) => x.to)].flatMap((id) => { const b = id ? bus.get(id) : undefined; return b ? [along(b, [...seen, s.id])] : [] })
    return of(s.rack) + Math.max(0, ...next)
  }
  for (const t of p.tracks) most = Math.max(most, along(t, []))
  return Math.min(30, most + of(p.masterRack))
}

/** The echo length an effect ends up with, for showing next to its note. */
export const noteSeconds = (note: number, bpm: number | null): number => NOTE_BEATS[Math.round(note)] * 60 / (bpm ?? 120)

/** The key a new Tune or Harmony starts in: one already on the project, else the project's own. */
export function projectKey(p: SmProject): { key: number; scale: number } | null {
  if (p.key) return { key: p.key.root, scale: p.key.scale }
  for (const s of [...p.tracks, ...(p.buses ?? [])]) for (const f of s.rack ?? []) {
    const def = fxDef(f.type), key = def && paramOf(def, 'key'), scale = def && paramOf(def, 'scale')
    if (key && scale && f.p?.key != null) return { key: fxValue(f, key), scale: fxValue(f, scale) }
  }
  return null
}
