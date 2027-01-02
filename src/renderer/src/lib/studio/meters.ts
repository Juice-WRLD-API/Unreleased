// What the mixer is doing, for the screen: levels that fall slowly, clip lights, what each
// effect's meter reads, loudness and the spectrum of the effect that's open.
import type { Meters } from './dsp/mixer'
import { Loudness } from './loudness'

export interface Scope { id: string; in: Float32Array; out: Float32Array }

/** How fast a level falls once the sound has gone, dB a second. */
const FALL = 26
/** How long a peak's mark stays before it falls too, seconds. */
const HOLD = 1.2

interface Level { l: number; r: number; hold: number; heldAt: number; at: number; over: boolean }
const db = (x: number): number => (x > 1e-5 ? 20 * Math.log10(x) : -100)

export class MeterHub {
  private levels = new Map<string, Level>()
  private fx = new Map<string, [number, number]>()
  private listeners = new Set<() => void>()
  readonly loudness = new Loudness()
  scope: Scope | null = null

  push(m: Meters, scope?: Scope | null): void {
    const now = performance.now() / 1000
    for (const [id, [a, b]] of Object.entries(m.peaks)) {
      const l = db(a), r = db(b), was = this.levels.get(id)
      if (!was) { this.levels.set(id, { l, r, hold: Math.max(l, r), heldAt: now, at: now, over: Math.max(l, r) > 0 }); continue }
      const fall = (now - was.at) * FALL
      was.l = Math.max(l, was.l - fall); was.r = Math.max(r, was.r - fall); was.at = now
      const top = Math.max(l, r)
      if (top >= was.hold) { was.hold = top; was.heldAt = now }
      else if (now - was.heldAt > HOLD) was.hold = Math.max(top, was.hold - fall)
      if (top > 0) was.over = true
    }
    for (const [id, v] of Object.entries(m.fx)) this.fx.set(id, v)
    this.loudness.add(m.loud)
    if (scope !== undefined) this.scope = scope
    for (const fn of this.listeners) fn()
  }
  /** A strip's level in dB: left, right, and the held peak. Keeps falling by itself once nothing plays. */
  level(id: string): { l: number; r: number; hold: number; over: boolean } {
    const v = this.levels.get(id)
    if (!v) return { l: -100, r: -100, hold: -100, over: false }
    const idle = Math.max(0, performance.now() / 1000 - v.at - 0.15) * FALL
    return { l: v.l - idle, r: v.r - idle, hold: v.hold - idle, over: v.over }
  }
  effect(id: string): [number, number] { return this.fx.get(id) ?? [0, 0] }
  clearOver(id?: string): void { for (const [k, v] of this.levels) if (!id || k === id) v.over = false }
  /** The transport moved: loudness starts over. */
  restart(): void { this.loudness.reset(); this.scope = null; this.fx.clear() }
  subscribe(fn: () => void): () => void { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
}
