// Studio's mixer: lanes into buses into the master, each with its rack of effects, its
// fader, pan and sends, and automation over all of it. It knows nothing of Web Audio:
// the player runs it in a worklet, an export runs it straight through, and the Windows
// host runs its twin (SessionMixer in native/vsthost/session_engine.h) for both.
//
// Effects that need to look ahead hold the audio back. The mixer works out how far
// behind each strip ends up and starts every lane early by that much, so they all meet
// at the output in time.
import { Delay, unit, clamp, Biquad, HP, HISHELF, type Fx } from './core'
import { makeFx } from './effects'
import { LaneDsp, SendDsp, Squash } from './legacy'

/** Frames worked on at a time: automation moves in steps this long. */
export const BLOCK = 64

/** Points along the timeline, `[t, value, t, value…]`, joined by straight lines. */
export interface AutoSpec { to: string; pts: number[] }
export interface FxSpec { id: string; type: string; on: boolean; mix: number; p: number[] }
/** `to` is a bus id; `pre` takes the signal ahead of the fader. */
export interface SendSpec { to: string; level: number; pre?: boolean }
export interface StripSpec {
  id: string
  gain: number
  pan: number
  width?: number
  muted?: boolean
  solo?: boolean
  /** The one-knob chain, in CHAIN order. */
  chain?: number[]
  /** The shared reverb, echo and chorus. */
  shared?: number[]
  rack?: FxSpec[]
  sends?: SendSpec[]
  /** The bus it goes to; the master when missing. */
  out?: string
  /** 0 keeps it out of there while its sends still run: a bus soloed on its own. */
  outLevel?: number
  auto?: AutoSpec[]
}
export interface MixSpec {
  bpm: number
  masterGain: number
  echoSeconds: number
  reverbSeconds: number
  preDelay: number
  lanes: StripSpec[]
  buses?: StripSpec[]
  /** The master's own rack and automation. */
  rack?: FxSpec[]
  auto?: AutoSpec[]
  /** Catch overs on the mix. Off when the master has a limiter of its own. */
  safety?: boolean
  click?: { on: boolean; offset: number; gain: number; beats: number }
  /** The effect whose sound the editor is drawing. */
  scope?: string | null
}

export interface Meters {
  /** Peaks since last asked, by strip: left, right. */
  peaks: Record<string, [number, number]>
  /** What each effect's meter reads. */
  fx: Record<string, [number, number]>
  /** Loudness of each finished 100 ms of the mix (K-weighted mean square, both sides added). */
  loud: number[]
}

const EMPTY = new Float64Array(9)

/** A line through automation points, read forwards mostly. */
class Curve {
  private at = 0
  constructor(readonly to: string, private pts: number[]) {}
  value(t: number): number {
    const p = this.pts, n = p.length
    if (t <= p[0]) return p[1]
    if (t >= p[n - 2]) return p[n - 1]
    if (this.at >= n - 2 || p[this.at] > t) this.at = 0
    while (p[this.at + 2] <= t) this.at += 2
    const a = this.at, span = p[a + 2] - p[a]
    return span > 0 ? p[a + 1] + (p[a + 3] - p[a + 1]) * (t - p[a]) / span : p[a + 3]
  }
}

const SCOPE = 2048

class Slot {
  id = ''; type = ''; on = true; mix = 1
  p = new Float64Array(24)
  used = 0
  now = 0 // the mix as heard, easing to where it should be
  private fresh = true
  private asleep = false
  private dl = new Delay(); private dr = new Delay()
  private a = new Float32Array(BLOCK); private b = new Float32Array(BLOCK)
  curves: { i: number; c: Curve }[] = []
  constructor(readonly fx: Fx, private sr: number) { this.dl.init(fx.latency + 2); this.dr.init(fx.latency + 2) }
  get latency(): number { return this.fx.latency }
  set(s: FxSpec, auto: Curve[], bpm: number): void {
    this.id = s.id; this.type = s.type; this.on = s.on; this.mix = s.mix; this.used = Math.min(24, s.p.length)
    for (let i = 0; i < this.used; i++) this.p[i] = s.p[i]
    this.curves = []
    for (const c of auto) {
      if (c.to.startsWith(`fx:${s.id}:`)) this.curves.push({ i: Number(c.to.slice(4 + s.id.length)), c })
      else if (c.to === `mix:${s.id}`) this.curves.push({ i: -1, c })
    }
    this.fx.set(this.p, bpm)
    if (this.fresh) { this.now = this.on ? this.mix : 0; this.fresh = false }
  }
  process(L: Float32Array, R: Float32Array, n: number, t: number, bpm: number): void {
    let mix = this.mix
    if (this.curves.length) {
      let moved = false
      for (const { i, c } of this.curves) {
        const v = c.value(t)
        if (i < 0) mix = v
        else if (i < 24 && this.p[i] !== v) { this.p[i] = v; moved = true }
      }
      if (moved) this.fx.set(this.p, bpm)
    }
    const to = this.on ? unit(mix) : 0, from = this.now, late = this.fx.latency
    this.now = Math.abs(to - from) < 0.002 ? to : from + (to - from) * (1 - Math.exp(-n / (0.006 * this.sr)))
    if (from === 0 && this.now === 0) {
      // Off: only its delay is kept, so switching it never moves the lane.
      if (late) for (let i = 0; i < n; i++) { this.dl.push(L[i]); this.dr.push(R[i]); L[i] = this.dl.read(1 + late); R[i] = this.dr.read(1 + late) }
      if (!this.asleep) { this.fx.clear(); this.asleep = true }
      return
    }
    this.asleep = false
    if (from === 1 && this.now === 1) {
      // Keep the dry side's delay filled, so turning the mix down later doesn't drop out.
      if (late) for (let i = 0; i < n; i++) { this.dl.push(L[i]); this.dr.push(R[i]) }
      this.fx.process(L, R, n, t)
      return
    }
    for (let i = 0; i < n; i++) {
      if (late) { this.dl.push(L[i]); this.dr.push(R[i]); this.a[i] = this.dl.read(1 + late); this.b[i] = this.dr.read(1 + late) }
      else { this.a[i] = L[i]; this.b[i] = R[i] }
    }
    this.fx.process(L, R, n, t)
    for (let i = 0; i < n; i++) {
      const k = from + (this.now - from) * (i + 1) / n
      L[i] = this.a[i] + (L[i] - this.a[i]) * k; R[i] = this.b[i] + (R[i] - this.b[i]) * k
    }
  }
  clear(): void { this.fx.clear(); this.dl.clear(); this.dr.clear(); this.now = this.on ? unit(this.mix) : 0 }
}

/** One way out of a strip: which bus, how loud, and how long to wait for the others. */
interface Edge { bus: Strip | null; level: number; now: number; pre: boolean; wait: number; dl: Delay; dr: Delay; key: string; curve: Curve | null }

class Strip {
  id = ''; gain = 1; pan = 0; width = 1; audible = true
  slots: Slot[] = []
  edges: Edge[] = []
  chain: LaneDsp
  chainVals = new Float64Array(9)
  chainCurves: { i: number; c: Curve }[] = []
  shared = new Float64Array(3)
  sharedNow = new Float64Array(3)
  sharedCurves: (Curve | null)[] = [null, null, null]
  gCurve: Curve | null = null; pCurve: Curve | null = null; wCurve: Curve | null = null
  gNow = 1; pNow = 0; wNow = 1; aNow = 1
  fresh = true
  /** Frames from its input to the mix's output, and through its own rack. */
  depth = 0
  own = 0
  L = new Float32Array(BLOCK); R = new Float32Array(BLOCK)
  pl = 0; pr = 0
  quiet = 0
  /** Frames since it was muted. */
  hushed = 0
  constructor(private sr: number) { this.chain = new LaneDsp(sr) }

  set(s: StripSpec, audible: boolean, bpm: number): void {
    this.id = s.id; this.gain = s.gain; this.pan = clamp(s.pan, -1, 1); this.width = s.width ?? 1; this.audible = audible
    const curves = (s.auto ?? []).filter((a) => a.pts.length >= 2).map((a) => new Curve(a.to, a.pts))
    const find = (to: string): Curve | null => curves.find((c) => c.to === to) ?? null
    this.gCurve = find('gain'); this.pCurve = find('pan'); this.wCurve = find('width')
    this.chainVals.set(s.chain ?? EMPTY); this.chain.set(this.chainVals)
    this.chainCurves = curves.filter((c) => c.to.startsWith('chain:')).map((c) => ({ i: Number(c.to.slice(6)), c }))
    for (let i = 0; i < 3; i++) { this.shared[i] = s.shared?.[i] ?? 0; this.sharedCurves[i] = find(`shared:${i}`) }
    this.setRack(s.rack ?? [], curves, bpm)
    if (this.fresh) {
      this.gNow = this.gain; this.pNow = this.pan; this.wNow = this.width; this.aNow = audible ? 1 : 0; this.sharedNow.set(this.shared)
      this.fresh = false
    }
  }
  setRack(rack: FxSpec[], curves: Curve[], bpm: number): void {
    const old = this.slots
    this.slots = []
    this.own = 0
    for (const s of rack) {
      let slot = old.find((o) => o.id === s.id && o.type === s.type)
      if (!slot) { const fx = makeFx(s.type, this.sr); if (!fx) continue; slot = new Slot(fx, this.sr) }
      slot.set(s, curves, bpm)
      this.slots.push(slot)
      this.own += slot.latency
    }
  }
  clear(): void {
    for (const s of this.slots) s.clear()
    this.chain.clear()
    for (const e of this.edges) { e.dl.clear(); e.dr.clear(); e.now = e.level }
    this.gNow = this.gain; this.pNow = this.pan; this.wNow = this.width; this.aNow = this.audible ? 1 : 0; this.sharedNow.set(this.shared)
    this.quiet = 0; this.hushed = 0; this.pl = this.pr = 0
  }
}

export class MixEngine {
  lanes: Strip[] = []
  buses: Strip[] = []
  private master: Strip
  private sends: SendDsp
  /** Anything has gone to the shared reverb, echo or chorus yet. */
  private fed = false
  private limiter = new Squash()
  private spec: MixSpec | null = null
  bpm = 120
  private vol = 1; private volNow = 1
  private safety = true
  private rev = [new Float32Array(BLOCK), new Float32Array(BLOCK)]
  private ech = [new Float32Array(BLOCK), new Float32Array(BLOCK)]
  private cho = [new Float32Array(BLOCK), new Float32Array(BLOCK)]
  private tl = new Float32Array(BLOCK); private tr = new Float32Array(BLOCK)
  /** Frames the whole mix is behind its input. */
  latency = 0
  // Loudness: the K-weighting's two filters, and the 100 ms being added up.
  private k1 = new Biquad(); private k2 = new Biquad(); private kSum = 0; private kN = 0
  private loud: number[] = []
  /** The original bounce to compare with, in time with the output: its next block, and how far towards it the sound is (0 mix, 1 original). */
  refL = new Float32Array(BLOCK); refR = new Float32Array(BLOCK)
  ab = 0; abTo = 0
  scopeIn = new Float32Array(SCOPE); scopeOut = new Float32Array(SCOPE); scopeAt = 0
  private scope: string | null = null

  constructor(private sr: number) {
    this.master = new Strip(sr); this.master.id = 'master'; this.master.fresh = false
    this.sends = new SendDsp(sr)
    this.limiter.set(-1.5, 20, 0.001, 0.12, 0, 1, sr)
    this.k1.set(HISHELF, 1500, 0.7071, 4, sr); this.k2.set(HP, 38, 0.5, 0, sr)
  }

  configure(p: MixSpec): void {
    const first = !this.spec
    this.spec = p; this.bpm = p.bpm; this.vol = p.masterGain; this.safety = p.safety !== false; this.scope = p.scope ?? null
    if (first) this.volNow = this.vol
    this.sends.set(p.echoSeconds, p.reverbSeconds, p.preDelay)
    const solo = p.lanes.some((t) => t.solo)
    const soloBus = (p.buses ?? []).some((t) => t.solo)
    const take = (list: StripSpec[], old: Strip[], bus: boolean): Strip[] => list.map((s) => {
      const strip = old.find((o) => o.id === s.id) ?? new Strip(this.sr)
      strip.set(s, !s.muted && (bus ? !soloBus || !!s.solo : !solo || !!s.solo), p.bpm)
      return strip
    })
    this.lanes = take(p.lanes, this.lanes, false)
    this.buses = this.inOrder(take(p.buses ?? [], this.buses, true), p.buses ?? [])
    this.master.setRack(p.rack ?? [], (p.auto ?? []).filter((a) => a.pts.length >= 2).map((a) => new Curve(a.to, a.pts)), p.bpm)
    this.master.gCurve = null
    for (const a of p.auto ?? []) if (a.to === 'gain' && a.pts.length >= 2) this.master.gCurve = new Curve(a.to, a.pts)
    this.wire([...(p.buses ?? []), ...p.lanes])
  }

  /** Buses sorted so each comes before the ones it feeds. */
  private inOrder(buses: Strip[], specs: StripSpec[]): Strip[] {
    const out: Strip[] = [], state = new Map<string, number>()
    const visit = (b: Strip): void => {
      if (state.has(b.id)) return
      state.set(b.id, 1)
      const s = specs.find((x) => x.id === b.id)
      for (const to of [s?.out, ...(s?.sends ?? []).map((x) => x.to)]) { const next = buses.find((x) => x.id === to); if (next) visit(next) }
      out.unshift(b)
    }
    for (const b of buses) visit(b)
    return out
  }

  /** Connects the strips and works out how early each has to run. A way round in a circle is left out. */
  private wire(specs: StripSpec[]): void {
    const rank = new Map(this.buses.map((b, i) => [b.id, i]))
    const all = [...this.buses].reverse().concat(this.lanes)
    for (const strip of all) {
      const s = specs.find((x) => x.id === strip.id)
      if (!s) continue
      const mine = rank.get(strip.id) ?? -1
      const to = (id: string | undefined): Strip | null => { const r = id === undefined ? undefined : rank.get(id); return r !== undefined && r > mine ? this.buses[r] : null }
      const want: [string, Strip | null, number, boolean][] = [['out', to(s.out), s.outLevel ?? 1, false]]
      for (const x of s.sends ?? []) { const b = to(x.to); if (b) want.push([x.to, b, x.level, !!x.pre]) }
      const old = strip.edges
      strip.edges = want.map(([key, bus, level, pre]) => {
        const have = old.find((e) => e.key === key)
        const e: Edge = have ?? { key, bus, level, now: level, pre, wait: 0, dl: new Delay(), dr: new Delay(), curve: null }
        const pts = s.auto?.find((a) => a.to === `send:${key}` && a.pts.length >= 2)
        e.bus = bus; e.level = level; e.pre = pre; e.curve = pts ? new Curve(pts.to, pts.pts) : null
        return e
      })
      let far = 0
      for (const e of strip.edges) far = Math.max(far, e.bus ? e.bus.depth : this.master.own)
      for (const e of strip.edges) {
        const wait = far - (e.bus ? e.bus.depth : this.master.own)
        if (wait !== e.wait) { e.wait = wait; e.dl.init(wait + 2); e.dr.init(wait + 2) }
      }
      strip.depth = strip.own + far
    }
    this.latency = this.master.own
    for (const l of this.lanes) this.latency = Math.max(this.latency, l.depth)
  }

  /** The looped stretch, seconds; no loop when they're equal. */
  loopStart = 0; loopEnd = 0
  wrap(t: number): number {
    const span = this.loopEnd - this.loopStart
    return span > 0 && t >= this.loopEnd ? this.loopStart + (t - this.loopStart) % span : t
  }

  private look(slot: Slot, L: Float32Array, R: Float32Array, n: number, t: number): void {
    if (slot.id !== this.scope) { slot.process(L, R, n, t, this.bpm); return }
    let at = this.scopeAt
    for (let i = 0; i < n; i++) this.scopeIn[(at + i) & (SCOPE - 1)] = (L[i] + R[i]) * 0.5
    slot.process(L, R, n, t, this.bpm)
    for (let i = 0; i < n; i++) { this.scopeOut[at & (SCOPE - 1)] = (L[i] + R[i]) * 0.5; at++ }
    this.scopeAt = at & (SCOPE - 1)
  }

  /** A strip's rack, fader, chain and pan, then its share into each bus and the mix. */
  private strip(s: Strip, mixL: Float32Array, mixR: Float32Array, n: number, t: number): void {
    const L = s.L, R = s.R, sr = this.sr
    // Muted long enough for the last of it to have gone out: nothing to work out.
    if (s.audible) { if (s.hushed > sr * 0.4) { for (const x of s.slots) x.clear(); s.chain.clear(); for (const e of s.edges) { e.dl.clear(); e.dr.clear() } } s.hushed = 0 }
    else if ((s.hushed += n) > sr * 0.4) { s.pl = s.pr = 0; return }
    let loudest = 0
    for (let i = 0; i < n; i++) { const a = Math.abs(L[i]), b = Math.abs(R[i]); if (a > loudest) loudest = a; if (b > loudest) loudest = b }
    // Nothing in and nothing left ringing for a while: leave it asleep.
    if (loudest > 1e-7) s.quiet = 0
    else if (s.quiet > sr * 4.5) return
    let at = t + (s.depth) / sr
    for (const slot of s.slots) { this.look(slot, L, R, n, this.wrap(at)); at -= slot.latency / sr }
    at = this.wrap(at)
    const pre = s.edges.some((e) => e.pre)
    if (pre) { this.tl.set(L.subarray(0, n)); this.tr.set(R.subarray(0, n)) }
    const g0 = s.gNow, g1 = s.gCurve ? s.gCurve.value(at) : s.gain
    const ease = 1 - Math.exp(-n / (0.005 * sr))
    s.gNow = s.gCurve ? g1 : Math.abs(g1 - g0) < 1e-5 ? g1 : g0 + (g1 - g0) * ease
    if (g0 !== 1 || s.gNow !== 1) for (let i = 0; i < n; i++) { const g = g0 + (s.gNow - g0) * (i + 1) / n; L[i] *= g; R[i] *= g }
    if (s.chainCurves.length) { for (const { i, c } of s.chainCurves) if (i < 9) s.chainVals[i] = c.value(at); s.chain.set(s.chainVals) }
    s.chain.process(L, R, n)
    const w1 = s.wCurve ? s.wCurve.value(at) : s.width
    if (s.wNow !== 1 || w1 !== 1) {
      const w0 = s.wNow
      s.wNow = Math.abs(w1 - w0) < 1e-4 ? w1 : w0 + (w1 - w0) * ease
      for (let i = 0; i < n; i++) { const w = w0 + (s.wNow - w0) * (i + 1) / n, m = (L[i] + R[i]) * 0.5, d = (L[i] - R[i]) * 0.5 * w; L[i] = m + d; R[i] = m - d }
    }
    const p1 = s.pCurve ? clamp(s.pCurve.value(at), -1, 1) : s.pan, p0 = s.pNow
    s.pNow = Math.abs(p1 - p0) < 1e-4 ? p1 : p0 + (p1 - p0) * ease
    if (p0 !== 0 || s.pNow !== 0) {
      for (let i = 0; i < n; i++) {
        const p = p0 + (s.pNow - p0) * (i + 1) / n
        if (p <= 0) { const a = (p + 1) * Math.PI / 2; L[i] += R[i] * Math.cos(a); R[i] *= Math.sin(a) }
        else { const a = p * Math.PI / 2; R[i] += L[i] * Math.sin(a); L[i] *= Math.cos(a) }
      }
    }
    const a0 = s.aNow, a1 = s.audible ? 1 : 0
    s.aNow = Math.abs(a1 - a0) < 0.001 ? a1 : a0 + (a1 - a0) * ease
    let out = 0
    for (let i = 0; i < n; i++) {
      const k = a0 === 1 && s.aNow === 1 ? 1 : a0 + (s.aNow - a0) * (i + 1) / n
      L[i] *= k; R[i] *= k
      if (pre) { this.tl[i] *= k; this.tr[i] *= k }
      const a = Math.abs(L[i]), b = Math.abs(R[i])
      if (a > s.pl) s.pl = a
      if (b > s.pr) s.pr = b
      if (a > out) out = a
      if (b > out) out = b
    }
    if (loudest <= 1e-7) s.quiet = out > 1e-7 ? 0 : s.quiet + n
    for (const e of s.edges) {
      const l1 = e.curve ? e.curve.value(at) : e.level, l0 = e.now
      e.now = Math.abs(l1 - l0) < 1e-5 ? l1 : l0 + (l1 - l0) * ease
      if (!e.wait && l0 === 0 && e.now === 0) continue
      const srcL = e.pre ? this.tl : L, srcR = e.pre ? this.tr : R, toL = e.bus ? e.bus.L : mixL, toR = e.bus ? e.bus.R : mixR
      for (let i = 0; i < n; i++) {
        const k = l0 + (e.now - l0) * (i + 1) / n
        if (e.wait) { e.dl.push(srcL[i] * k); e.dr.push(srcR[i] * k); toL[i] += e.dl.read(1 + e.wait); toR[i] += e.dr.read(1 + e.wait) }
        else { toL[i] += srcL[i] * k; toR[i] += srcR[i] * k }
      }
    }
    for (let k = 0; k < 3; k++) {
      const c = s.sharedCurves[k], v1 = c ? c.value(at) : s.shared[k], v0 = s.sharedNow[k]
      const v = (s.sharedNow[k] = Math.abs(v1 - v0) < 1e-5 ? v1 : v0 + (v1 - v0) * ease)
      if (v0 === 0 && v === 0) continue
      this.fed = true
      const to = k === 0 ? this.rev : k === 1 ? this.ech : this.cho
      for (let i = 0; i < n; i++) { const g = v0 + (v - v0) * (i + 1) / n; to[0][i] += L[i] * g; to[1][i] += R[i] * g }
    }
  }

  /** Mixes the next `n` (at most BLOCK) frames. Each lane's `L`/`R` holds its input already,
   *  read `depth` frames ahead of `t`, the timeline time the output is for. */
  block(outL: Float32Array, outR: Float32Array, n: number, t: number): void {
    const sr = this.sr
    outL.fill(0, 0, n); outR.fill(0, 0, n)
    for (const b of this.buses) { b.L.fill(0, 0, n); b.R.fill(0, 0, n) }
    for (const x of [this.rev, this.ech, this.cho]) { x[0].fill(0, 0, n); x[1].fill(0, 0, n) }
    for (const s of this.lanes) this.strip(s, outL, outR, n, t)
    for (const s of this.buses) this.strip(s, outL, outR, n, t)
    if (this.fed) this.sends.process(this.rev, this.ech, this.cho, outL, outR, n)
    else this.sends.idle(n)
    let at = t + this.master.own / sr
    for (const slot of this.master.slots) { this.look(slot, outL, outR, n, this.wrap(at)); at -= slot.latency / sr }
    const v0 = this.volNow, v1 = this.master.gCurve ? this.master.gCurve.value(t) : this.vol
    this.volNow = Math.abs(v1 - v0) < 1e-5 ? v1 : v0 + (v1 - v0) * (1 - Math.exp(-n / (0.005 * sr)))
    const m = this.master, c = this.spec?.click, beat = 60 / this.bpm
    for (let i = 0; i < n; i++) {
      let l: number = outL[i], r: number = outR[i]
      if (this.safety) { const g = this.limiter.tick(l, r); l *= g; r *= g }
      this.ab += (this.abTo - this.ab) / (sr * 0.01)
      if (this.ab > 1e-6) { l = l * (1 - this.ab) + this.refL[i] * this.ab; r = r * (1 - this.ab) + this.refR[i] * this.ab }
      const v = v0 + (this.volNow - v0) * (i + 1) / n
      l *= v; r *= v
      outL[i] = l; outR[i] = r
      const a = Math.abs(l), b = Math.abs(r)
      if (a > m.pl) m.pl = a
      if (b > m.pr) m.pr = b
      const x = this.k2.l(this.k1.l(l)), y = this.k2.r(this.k1.r(r))
      this.kSum += x * x + y * y
      if (++this.kN >= sr * 0.1) { this.loud.push(this.kSum / this.kN); this.kSum = 0; this.kN = 0; if (this.loud.length > 64) this.loud.shift() }
      if (c?.on) {
        const s = (this.wrap(t + i / sr) - c.offset) / beat, k = Math.floor(s + 1e-9), into = (s - k) * beat
        if (into >= 0 && into < 0.05) {
          const hz = ((k % c.beats) + c.beats) % c.beats === 0 ? 1568 : 1046.5
          const tick = Math.sin(2 * Math.PI * hz * into) * Math.exp(-into * 90) * Math.min(1, into * 4000) * c.gain
          outL[i] += tick; outR[i] += tick
        }
      }
    }
  }

  clear(): void {
    for (const s of [...this.lanes, ...this.buses, this.master]) s.clear()
    this.sends.clear(); this.fed = false; this.limiter.envelope = 0; this.volNow = this.vol
    this.k1.clear(); this.k2.clear(); this.kSum = 0; this.kN = 0; this.loud = []
  }

  /** The effect being looked at: its newest samples before and after, oldest first. */
  scoped(): { id: string; in: Float32Array; out: Float32Array } | null {
    if (!this.scope) return null
    const turn = (x: Float32Array): Float32Array => { const y = new Float32Array(SCOPE); y.set(x.subarray(this.scopeAt)); y.set(x.subarray(0, this.scopeAt), SCOPE - this.scopeAt); return y }
    return { id: this.scope, in: turn(this.scopeIn), out: turn(this.scopeOut) }
  }

  /** What the meters read since last time. */
  meters(): Meters {
    const peaks: Meters['peaks'] = {}, fx: Meters['fx'] = {}
    for (const s of [...this.lanes, ...this.buses, this.master]) {
      peaks[s.id] = [s.pl, s.pr]
      s.pl = s.pr = 0
      for (const f of s.slots) fx[f.id] = [f.fx.m0, f.fx.m1]
    }
    const loud = this.loud
    this.loud = []
    return { peaks, fx, loud }
  }
}
