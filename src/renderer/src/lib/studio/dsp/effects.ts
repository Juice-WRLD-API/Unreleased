// Studio's built-in effects. The native twins are in native/vsthost/session_fx.h, in the
// same order with the same arithmetic. Settings arrive as plain numbers in the order the
// catalogue (lib/studio/effects.ts) lists them; choices are the option's index.
import { Allpass, Biquad, Delay, BP, HISHELF, HP, LOSHELF, LP, NOTE_BEATS, PEAK, TAU, clamp, dbToLin, linToDb, poleFor, unit, type Fx } from './core'
import { Harmony, PitchFx, Tune } from './pitch'

abstract class Base implements Fx {
  latency = 0
  m0 = 0
  m1 = 0
  constructor(protected sr: number) {}
  abstract set(p: ArrayLike<number>, bpm: number): void
  abstract process(l: Float32Array, r: Float32Array, n: number, t: number): void
  abstract clear(): void
}

// 0 low cut on, 1 its Hz, 2 slope (0 = 12, 1 = 24 dB), 3 low shelf Hz, 4 dB,
// 5-7 / 8-10 / 11-13 bell Hz, dB, Q, 14 high shelf Hz, 15 dB, 16 high cut on, 17 its Hz, 18 output dB
class Eq extends Base {
  private f = Array.from({ length: 9 }, () => new Biquad())
  private on = new Uint8Array(9)
  private out = 1
  set(p: ArrayLike<number>): void {
    const sr = this.sr, f = this.f, on = this.on
    on[0] = p[0] > 0 ? 1 : 0; on[1] = p[0] > 0 && p[2] > 0 ? 1 : 0
    if (on[1]) { f[0].set(HP, p[1], 0.5412, 0, sr); f[1].set(HP, p[1], 1.3066, 0, sr) } else f[0].set(HP, p[1], 0.7071, 0, sr)
    on[2] = p[4] !== 0 ? 1 : 0; f[2].set(LOSHELF, p[3], 0.7071, p[4], sr)
    for (let b = 0; b < 3; b++) { on[3 + b] = p[6 + b * 3] !== 0 ? 1 : 0; f[3 + b].set(PEAK, p[5 + b * 3], p[7 + b * 3], p[6 + b * 3], sr) }
    on[6] = p[15] !== 0 ? 1 : 0; f[6].set(HISHELF, p[14], 0.7071, p[15], sr)
    on[7] = on[8] = p[16] > 0 ? 1 : 0; f[7].set(LP, p[17], 0.5412, 0, sr); f[8].set(LP, p[17], 1.3066, 0, sr)
    this.out = dbToLin(p[18])
  }
  process(L: Float32Array, R: Float32Array, n: number): void {
    for (let k = 0; k < 9; k++) {
      if (!this.on[k]) continue
      const f = this.f[k]
      for (let i = 0; i < n; i++) { L[i] = f.l(L[i]); R[i] = f.r(R[i]) }
    }
    for (let i = 0; i < n; i++) { L[i] *= this.out; R[i] *= this.out }
  }
  clear(): void { for (const f of this.f) f.clear() }
}

/** How far over the threshold a level is turned down, in dB (0 or less). */
function squeeze(over: number, ratio: number, knee: number): number {
  const slope = 1 / ratio - 1
  if (knee > 0 && over > -knee / 2 && over < knee / 2) return slope * (over + knee / 2) * (over + knee / 2) / (2 * knee)
  return over > 0 ? slope * over : 0
}

// 0 threshold dB, 1 ratio, 2 knee dB, 3 attack ms, 4 release ms, 5 make-up dB, 6 automatic make-up
class Comp extends Base {
  private th = 0; private ratio = 1; private knee = 0; private att = 0; private rel = 0; private make = 1; private g = 0
  set(p: ArrayLike<number>): void {
    this.th = p[0]; this.ratio = Math.max(1, p[1]); this.knee = p[2]
    this.att = poleFor(p[3] / 1000, this.sr); this.rel = poleFor(p[4] / 1000, this.sr)
    this.make = dbToLin(p[5] + (p[6] > 0 ? -squeeze(-this.th, this.ratio, 0) * 0.5 : 0))
  }
  process(L: Float32Array, R: Float32Array, n: number): void {
    let low = 0
    for (let i = 0; i < n; i++) {
      const want = squeeze(linToDb(Math.max(Math.abs(L[i]), Math.abs(R[i]))) - this.th, this.ratio, this.knee)
      const c = want < this.g ? this.att : this.rel
      this.g = c * this.g + (1 - c) * want
      if (this.g < low) low = this.g
      const k = dbToLin(this.g) * this.make
      L[i] *= k; R[i] *= k
    }
    this.m0 = low
  }
  clear(): void { this.g = 0 }
}

// 0 gain dB, 1 ceiling dB, 2 release ms. Looks 2 ms ahead, so nothing gets over the ceiling.
class Limiter extends Base {
  private n: number
  private dl = new Delay(); private dr = new Delay()
  private req: Float64Array; private held: Float64Array
  private at = 0; private sum = 0; private env = 1; private gain = 1; private ceil = 1; private rel = 0
  private min = 1; private minAge = 0
  constructor(sr: number) {
    super(sr)
    this.n = Math.max(2, Math.round(sr * 0.002))
    this.latency = this.n - 1
    this.dl.init(this.n); this.dr.init(this.n)
    this.req = new Float64Array(this.n).fill(1); this.held = new Float64Array(this.n).fill(1); this.sum = this.n
  }
  set(p: ArrayLike<number>): void { this.gain = dbToLin(p[0]); this.ceil = dbToLin(p[1]); this.rel = 1 - poleFor(p[2] / 1000, this.sr) }
  process(L: Float32Array, R: Float32Array, n: number): void {
    let low = 1
    const N = this.n
    for (let i = 0; i < n; i++) {
      const l = L[i] * this.gain, r = R[i] * this.gain
      const peak = Math.max(Math.abs(l), Math.abs(r))
      const g = peak > this.ceil ? this.ceil / peak : 1
      this.dl.push(l); this.dr.push(r)
      // The lowest gain asked for in the last N frames, then its average over N more.
      this.req[this.at] = g
      if (g <= this.min) { this.min = g; this.minAge = 0 }
      else if (++this.minAge >= N) {
        this.min = 2
        for (let k = 1; k <= N; k++) { const j = (this.at + k) % N; if (this.req[j] <= this.min) { this.min = this.req[j]; this.minAge = N - k } }
      }
      this.env = this.min < this.env ? this.min : this.env + (this.min - this.env) * this.rel
      this.sum += this.env - this.held[this.at]
      this.held[this.at] = this.env
      if (++this.at === N) this.at = 0
      const k = this.sum / N
      if (k < low) low = k
      L[i] = this.dl.read(N) * k; R[i] = this.dr.read(N) * k
    }
    this.m0 = linToDb(low)
  }
  clear(): void { this.dl.clear(); this.dr.clear(); this.req.fill(1); this.held.fill(1); this.sum = this.n; this.env = 1; this.at = 0; this.min = 1; this.minAge = 0 }
}

// 0 frequency Hz, 1 threshold dB, 2 most it turns down dB, 3 whole signal (0 = only the top), 4 hear what it takes out
class DeEss extends Base {
  private side = new Biquad(); private side2 = new Biquad(); private split = new Biquad(); private split2 = new Biquad()
  private th = 0; private range = 0; private wide = 0; private listen = 0; private att: number; private rel: number; private g = 0
  constructor(sr: number) { super(sr); this.att = poleFor(0.0008, sr); this.rel = poleFor(0.06, sr) }
  set(p: ArrayLike<number>): void {
    this.side.set(HP, p[0], 0.5412, 0, this.sr); this.side2.set(HP, p[0], 1.3066, 0, this.sr)
    this.split.set(HP, p[0], 0.7071, 0, this.sr); this.split2.set(HP, p[0], 0.7071, 0, this.sr)
    this.th = p[1]; this.range = p[2]; this.wide = p[3]; this.listen = p[4]
  }
  process(L: Float32Array, R: Float32Array, n: number): void {
    let low = 0
    for (let i = 0; i < n; i++) {
      const l = L[i], r = R[i]
      const level = linToDb(Math.max(Math.abs(this.side2.l(this.side.l(l))), Math.abs(this.side2.r(this.side.r(r)))))
      const want = Math.max(-this.range, squeeze(level - this.th, 8, 6))
      const c = want < this.g ? this.att : this.rel
      this.g = c * this.g + (1 - c) * want
      if (this.g < low) low = this.g
      const k = dbToLin(this.g) - 1
      const hl = this.split.l(l), hr = this.split.r(r)
      const cl = this.wide > 0 ? l * k : hl * k, cr = this.wide > 0 ? r * k : hr * k
      L[i] = this.listen > 0 ? -cl : l + cl; R[i] = this.listen > 0 ? -cr : r + cr
    }
    this.m0 = low
  }
  clear(): void { this.side.clear(); this.side2.clear(); this.split.clear(); this.split2.clear(); this.g = 0 }
}

// 0 threshold dB, 1 how far it closes dB, 2 attack ms, 3 hold ms, 4 release ms
class Gate extends Base {
  private th = 0; private range = 0; private att = 0; private hold = 0; private rel = 0; private g = 0; private left = 0; private env = 0; private fall: number
  constructor(sr: number) { super(sr); this.fall = poleFor(0.012, sr) }
  set(p: ArrayLike<number>): void {
    this.th = dbToLin(p[0]); this.range = -p[1]; this.att = poleFor(p[2] / 1000, this.sr); this.hold = p[3] / 1000 * this.sr; this.rel = poleFor(p[4] / 1000, this.sr)
  }
  process(L: Float32Array, R: Float32Array, n: number): void {
    let low = 0
    for (let i = 0; i < n; i++) {
      const level = Math.max(Math.abs(L[i]), Math.abs(R[i]))
      this.env = level > this.env ? level : this.env * this.fall
      if (this.env > this.th) this.left = this.hold
      else if (this.left > 0) this.left--
      const want = this.env > this.th || this.left > 0 ? 0 : this.range
      const c = want > this.g ? this.att : this.rel
      this.g = c * this.g + (1 - c) * want
      if (this.g < low) low = this.g
      const k = dbToLin(this.g)
      L[i] *= k; R[i] *= k
    }
    this.m0 = low
  }
  clear(): void { this.g = 0; this.left = 0; this.env = 0 }
}

/** Voices of the doubler: detune direction, delay share, LFO rate, pan. */
const DOUBLES = [[1, 1, 0.31, -1], [-1, 1.27, 0.23, 1], [0.6, 1.62, 0.41, 0.55], [-0.6, 0.71, 0.37, -0.55], [0.35, 2.05, 0.19, -0.25], [-0.35, 1.9, 0.29, 0.25]]

// 0 voices (0, 1, 2 = 2, 4, 6), 1 detune ct, 2 delay ms, 3 width %, 4 level %
class Doubler extends Base {
  private line = new Delay()
  private voices = 2; private cents = 0; private time = 0; private width = 0; private level = 0; private clock = 0
  constructor(sr: number) { super(sr); this.line.init(sr * 0.2) }
  set(p: ArrayLike<number>): void { this.voices = 2 + 2 * Math.round(p[0]); this.cents = p[1]; this.time = p[2] / 1000; this.width = p[3] / 100; this.level = p[4] / 100 * (this.voices === 2 ? 0.75 : this.voices === 4 ? 0.55 : 0.45) }
  process(L: Float32Array, R: Float32Array, n: number): void {
    const sr = this.sr
    for (let i = 0; i < n; i++) {
      this.line.push((L[i] + R[i]) * 0.5)
      let al = 0, ar = 0
      for (let k = 0; k < this.voices; k++) {
        const v = DOUBLES[k]
        // A sine on the delay bends the pitch by up to 2π·rate·depth, so the depth follows the detune asked for.
        const depth = (2 ** (this.cents / 1200) - 1) / (TAU * v[2])
        const s = this.line.read(1 + sr * (this.time * v[1] + depth * (1 + v[0] * Math.sin(TAU * v[2] * this.clock + k))))
        const x = (v[3] * this.width + 1) * 0.25 * Math.PI
        al += s * Math.cos(x); ar += s * Math.sin(x)
      }
      this.clock += 1 / sr
      L[i] += al * this.level; R[i] += ar * this.level
    }
  }
  clear(): void { this.line.clear(); this.clock = 0 }
}

const ROOM_MS = [29.7, 37.1, 41.1, 43.7, 53.3, 59.9, 67.7, 73.1]
const DIFFUSE_MS = [4.77, 3.59, 12.73, 9.31]

// 0 size %, 1 decay s, 2 pre-delay ms, 3 low cut Hz, 4 high cut Hz, 5 damping %, 6 width %, 7 duck %
class Reverb extends Base {
  private pre = [new Delay(), new Delay()]
  private dif = [0, 1].map(() => DIFFUSE_MS.map(() => new Allpass()))
  private room = ROOM_MS.map(() => new Delay())
  private lo = new Biquad(); private hi = new Biquad()
  private len = new Float64Array(8); private g = new Float64Array(8); private damp = new Float64Array(8); private v = new Float64Array(8)
  private dampK = 0; private preT = 1; private width = 1; private duck = 0; private env = 0; private clock = 0; private fall: number
  constructor(sr: number) {
    super(sr)
    for (const d of this.pre) d.init(sr * 0.26)
    for (let c = 0; c < 2; c++) this.dif[c].forEach((a, i) => a.init(sr * DIFFUSE_MS[i] / 1000 * (c ? 1.07 : 1)))
    this.room.forEach((d, i) => d.init(sr * (ROOM_MS[i] * 2 / 1000) + 64))
    this.fall = poleFor(0.18, sr)
  }
  set(p: ArrayLike<number>): void {
    const scale = 0.35 + 1.6 * unit(p[0] / 100)
    for (let i = 0; i < 8; i++) {
      this.len[i] = Math.floor(this.sr * ROOM_MS[i] / 1000 * scale) + 1
      this.g[i] = 10 ** (-3 * this.len[i] / (this.sr * Math.max(0.05, p[1])))
    }
    this.preT = 1 + this.sr * p[2] / 1000
    this.lo.set(HP, p[3], 0.7071, 0, this.sr); this.hi.set(LP, p[4], 0.7071, 0, this.sr)
    this.dampK = unit(p[5] / 100) * 0.85; this.width = p[6] / 100; this.duck = unit(p[7] / 100)
  }
  process(L: Float32Array, R: Float32Array, n: number): void {
    const v = this.v, wob = this.sr * 0.0004
    for (let i = 0; i < n; i++) {
      const dry = Math.max(Math.abs(L[i]), Math.abs(R[i]))
      this.env = dry > this.env ? dry : this.env * this.fall
      let a = this.pre[0].read(this.preT), b = this.pre[1].read(this.preT)
      this.pre[0].push(L[i]); this.pre[1].push(R[i])
      a = this.hi.l(this.lo.l(a)); b = this.hi.r(this.lo.r(b))
      for (let k = 0; k < 4; k++) { a = this.dif[0][k].tick(a, 0.62); b = this.dif[1][k].tick(b, 0.62) }
      let sum = 0
      for (let k = 0; k < 8; k++) {
        const y = this.room[k].read(this.len[k] + (k & 1 ? 0 : wob * (1 + Math.sin(this.clock * (0.5 + k * 0.11)))))
        this.damp[k] = y * (1 - this.dampK) + this.damp[k] * this.dampK
        v[k] = this.damp[k]
        sum += v[k]
      }
      for (let k = 0; k < 8; k++) this.room[k].push((k & 1 ? b : a) * 0.5 + (v[k] - sum * 0.25) * this.g[k])
      const wl = (v[0] + v[2] - v[4] + v[6]) * 0.6, wr = (v[1] + v[3] - v[5] + v[7]) * 0.6
      const mid = (wl + wr) * 0.5, side = (wl - wr) * 0.5 * this.width
      const d = this.duck > 0 ? 1 - this.duck * unit(this.env * 4) : 1
      L[i] = (mid + side) * d; R[i] = (mid - side) * d
      this.clock += TAU / this.sr
      if (this.clock > 200 * TAU) this.clock -= 200 * TAU
    }
  }
  clear(): void {
    for (const d of [...this.pre, ...this.room]) d.clear()
    for (const c of this.dif) for (const a of c) a.clear()
    this.lo.clear(); this.hi.clear(); this.damp.fill(0); this.env = 0; this.clock = 0
  }
}

// 0 note (index into NOTE_BEATS, 0 = free), 1 time ms, 2 feedback %, 3 low cut Hz, 4 high cut Hz, 5 ping-pong, 6 width %, 7 duck %, 8 wobble %
class Echo extends Base {
  private d = [new Delay(), new Delay()]
  private lo = new Biquad(); private hi = new Biquad()
  private time = 0; private now = 0; private fb = 0; private ping = 0; private width = 1; private duck = 0; private wob = 0; private env = 0; private clock = 0; private fall: number
  constructor(sr: number) { super(sr); for (const d of this.d) d.init(sr * 4.2); this.fall = poleFor(0.15, sr) }
  set(p: ArrayLike<number>, bpm: number): void {
    const beats = NOTE_BEATS[Math.round(p[0])]
    this.time = clamp(beats > 0 ? beats * 60 / bpm : p[1] / 1000, 0.001, 4)
    if (this.now === 0) this.now = this.time
    this.fb = p[2] / 100; this.lo.set(HP, p[3], 0.7071, 0, this.sr); this.hi.set(LP, p[4], 0.7071, 0, this.sr)
    this.ping = p[5]; this.width = p[6] / 100; this.duck = unit(p[7] / 100); this.wob = p[8] / 100
  }
  process(L: Float32Array, R: Float32Array, n: number): void {
    const sr = this.sr
    for (let i = 0; i < n; i++) {
      this.now += (this.time - this.now) / (sr * 0.06)
      const l = L[i], r = R[i], dry = Math.max(Math.abs(l), Math.abs(r))
      this.env = dry > this.env ? dry : this.env * this.fall
      const w = this.wob > 0 ? sr * 0.0012 * this.wob * (1 + Math.sin(this.clock * 0.7)) : 0
      const a = this.hi.l(this.lo.l(this.d[0].read(this.now * sr + w))), b = this.hi.r(this.lo.r(this.d[1].read(this.now * sr + w)))
      if (this.ping > 0) { this.d[0].push((l + r) * 0.5 + b * this.fb); this.d[1].push(a * (this.fb > 0 ? 1 : 0)) }
      else { this.d[0].push(l + a * this.fb); this.d[1].push(r + b * this.fb) }
      const mid = (a + b) * 0.5, side = (a - b) * 0.5 * this.width
      const d = this.duck > 0 ? 1 - this.duck * unit(this.env * 4) : 1
      L[i] = (mid + side) * d; R[i] = (mid - side) * d
      this.clock += TAU / sr
      if (this.clock > 200 * TAU) this.clock -= 200 * TAU
    }
  }
  clear(): void { for (const d of this.d) d.clear(); this.lo.clear(); this.hi.clear(); this.env = 0; this.clock = 0; this.now = this.time }
}

// 0 width %, 1 mono below Hz, 2 spread one side by ms
class Widener extends Base {
  private width = 1; private low = new Biquad(); private mono = 0; private d = new Delay(); private haas = 0
  constructor(sr: number) { super(sr); this.d.init(sr * 0.04) }
  set(p: ArrayLike<number>): void { this.width = p[0] / 100; this.mono = p[1]; this.low.set(HP, Math.max(20, p[1]), 0.7071, 0, this.sr); this.haas = this.sr * p[2] / 1000 }
  process(L: Float32Array, R: Float32Array, n: number): void {
    for (let i = 0; i < n; i++) {
      let r: number = R[i]
      const l: number = L[i]
      this.d.push(r)
      if (this.haas >= 1) r = this.d.read(1 + this.haas)
      const mid = (l + r) * 0.5
      let side = (l - r) * 0.5 * this.width
      if (this.mono > 20) side = this.low.l(side)
      L[i] = mid + side; R[i] = mid - side
    }
  }
  clear(): void { this.low.clear(); this.d.clear() }
}

// 0 rate Hz, 1 depth %, 2 delay ms, 3 feedback %, 4 width %. The slot's mix blends it with the dry signal.
class Chorus extends Base {
  private d = [new Delay(), new Delay()]
  private rate = 0; private depth = 0; private time = 0; private fb = 0; private width = 0; private phase = 0; private yl = 0; private yr = 0
  constructor(sr: number) { super(sr); for (const d of this.d) d.init(sr * 0.12) }
  set(p: ArrayLike<number>): void { this.rate = p[0]; this.depth = p[1] / 100; this.time = p[2] / 1000; this.fb = p[3] / 100; this.width = p[4] / 100 }
  process(L: Float32Array, R: Float32Array, n: number): void {
    const sr = this.sr, dep = this.depth * Math.min(this.time * 0.9, 0.012)
    for (let i = 0; i < n; i++) {
      this.d[0].push(L[i] + this.yl * this.fb); this.d[1].push(R[i] + this.yr * this.fb)
      const off = this.width * Math.PI / 2
      this.yl = (this.d[0].read(1 + sr * (this.time + dep * Math.sin(this.phase))) + this.d[0].read(1 + sr * (this.time * 1.4 + dep * Math.sin(this.phase * 1.31 + 1)))) * 0.7
      this.yr = (this.d[1].read(1 + sr * (this.time + dep * Math.sin(this.phase + off))) + this.d[1].read(1 + sr * (this.time * 1.4 + dep * Math.sin(this.phase * 1.31 + 1 + off)))) * 0.7
      L[i] = this.yl; R[i] = this.yr
      this.phase += TAU * this.rate / sr
      if (this.phase > 200 * TAU) this.phase -= 200 * TAU
    }
  }
  clear(): void { for (const d of this.d) d.clear(); this.phase = 0; this.yl = this.yr = 0 }
}

// 0 rate Hz, 1 depth %, 2 delay ms, 3 feedback % (either sign), 4 width %
class Flanger extends Base {
  private d = [new Delay(), new Delay()]
  private rate = 0; private depth = 0; private time = 0; private fb = 0; private width = 0; private phase = 0; private yl = 0; private yr = 0
  constructor(sr: number) { super(sr); for (const d of this.d) d.init(sr * 0.03) }
  set(p: ArrayLike<number>): void { this.rate = p[0]; this.depth = p[1] / 100; this.time = p[2] / 1000; this.fb = p[3] / 100; this.width = p[4] / 100 }
  process(L: Float32Array, R: Float32Array, n: number): void {
    const sr = this.sr
    for (let i = 0; i < n; i++) {
      const l = L[i], r = R[i], off = this.width * Math.PI
      this.d[0].push(l + this.yl * this.fb); this.d[1].push(r + this.yr * this.fb)
      this.yl = this.d[0].read(1 + sr * this.time * (1 + this.depth * Math.sin(this.phase)))
      this.yr = this.d[1].read(1 + sr * this.time * (1 + this.depth * Math.sin(this.phase + off)))
      L[i] = (l + this.yl) * 0.7; R[i] = (r + this.yr) * 0.7
      this.phase += TAU * this.rate / sr
      if (this.phase > TAU) this.phase -= TAU
    }
  }
  clear(): void { for (const d of this.d) d.clear(); this.phase = 0; this.yl = this.yr = 0 }
}

const PHASER_STAGES = [4, 6, 8, 12]

// 0 rate Hz, 1 depth %, 2 centre Hz, 3 feedback %, 4 stages (index into PHASER_STAGES), 5 width %
class Phaser extends Base {
  private zl = new Float64Array(12); private zr = new Float64Array(12)
  private rate = 0; private depth = 0; private centre = 0; private fb = 0; private stages = 4; private width = 0; private phase = 0; private yl = 0; private yr = 0
  set(p: ArrayLike<number>): void { this.rate = p[0]; this.depth = p[1] / 100; this.centre = p[2]; this.fb = p[3] / 100; this.stages = PHASER_STAGES[Math.round(p[4])]; this.width = p[5] / 100 }
  private coef(ph: number): number {
    const hz = clamp(this.centre * 2 ** (this.depth * 2 * Math.sin(ph)), 30, this.sr * 0.45)
    const t = Math.tan(Math.PI * hz / this.sr)
    return (t - 1) / (t + 1)
  }
  process(L: Float32Array, R: Float32Array, n: number): void {
    for (let i = 0; i < n; i++) {
      const al = this.coef(this.phase), ar = this.coef(this.phase + this.width * Math.PI / 2)
      const l = L[i], r = R[i]
      let x = l + this.yl * this.fb, y = r + this.yr * this.fb
      for (let k = 0; k < this.stages; k++) {
        const a = al * x + this.zl[k]; this.zl[k] = x - al * a; x = a
        const b = ar * y + this.zr[k]; this.zr[k] = y - ar * b; y = b
      }
      this.yl = x; this.yr = y
      L[i] = (l + x) * 0.6; R[i] = (r + y) * 0.6
      this.phase += TAU * this.rate / this.sr
      if (this.phase > TAU) this.phase -= TAU
    }
  }
  clear(): void { this.zl.fill(0); this.zr.fill(0); this.phase = 0; this.yl = this.yr = 0 }
}

const lnCosh = (x: number): number => { const a = Math.abs(x); return a + Math.log1p(Math.exp(-2 * a)) - Math.LN2 }

/** The drive curves' antiderivatives: shaping through them instead of the curve keeps the harmonics from folding back down. */
function driveArea(mode: number, k: number, x: number): number {
  if (mode === 1) return x >= 0 ? lnCosh(k * x) / k : lnCosh(0.6 * k * x) / (0.6 * k) * 1.25
  if (mode === 2) return (x * Math.atan(k * x) - Math.log1p(k * k * x * x) / (2 * k)) * 0.8
  if (mode === 3) { const a = Math.abs(x); return a * k <= 1 ? k * x * x / 2 : a - 1 / (2 * k) }
  if (mode === 4) return -Math.cos(k * x) / k
  return lnCosh(k * x) / k
}
export function driveCurve(mode: number, k: number, x: number): number {
  if (mode === 1) return x >= 0 ? Math.tanh(k * x) : Math.tanh(0.6 * k * x) * 1.25
  if (mode === 2) return Math.atan(k * x) * 0.8
  if (mode === 3) return clamp(k * x, -1, 1)
  if (mode === 4) return Math.sin(k * x)
  return Math.tanh(k * x)
}

// 0 curve (soft, tube, tape, hard, fold), 1 drive dB, 2 tone (-100 dark to 100 bright), 3 output dB
class Drive extends Base {
  private mode = 0; private k = 1; private out = 1; private toneOn = 0
  private tl = new Biquad(); private th = new Biquad(); private dc = new Biquad()
  private xl = 0; private xr = 0
  constructor(sr: number) { super(sr); this.dc.set(HP, 12, 0.7071, 0, sr) }
  set(p: ArrayLike<number>): void {
    this.mode = Math.round(p[0]); this.k = dbToLin(p[1]); this.toneOn = p[2] !== 0 ? 1 : 0
    this.tl.set(LOSHELF, 300, 0.7071, -p[2] * 0.06, this.sr); this.th.set(HISHELF, 3000, 0.7071, p[2] * 0.09, this.sr)
    this.out = dbToLin(p[3]) / Math.sqrt(this.k)
  }
  private shape(x: number, was: number): number {
    const d = x - was
    return Math.abs(d) < 1e-5 ? driveCurve(this.mode, this.k, (x + was) * 0.5) : (driveArea(this.mode, this.k, x) - driveArea(this.mode, this.k, was)) / d
  }
  process(L: Float32Array, R: Float32Array, n: number): void {
    for (let i = 0; i < n; i++) {
      let l: number = L[i], r: number = R[i]
      const a = this.shape(l, this.xl), b = this.shape(r, this.xr)
      this.xl = l; this.xr = r
      l = this.dc.l(a); r = this.dc.r(b)
      if (this.toneOn) { l = this.th.l(this.tl.l(l)); r = this.th.r(this.tl.r(r)) }
      L[i] = l * this.out; R[i] = r * this.out
    }
  }
  clear(): void { this.tl.clear(); this.th.clear(); this.dc.clear(); this.xl = this.xr = 0 }
}

// 0 from Hz, 1 amount %, 2 warmth % (even harmonics)
class Exciter extends Base {
  private hp = new Biquad(); private hp2 = new Biquad(); private amt = 0; private warm = 0
  set(p: ArrayLike<number>): void { this.hp.set(HP, p[0], 0.7071, 0, this.sr); this.hp2.set(HP, p[0], 0.7071, 0, this.sr); this.amt = p[1] / 100; this.warm = p[2] / 100 }
  process(L: Float32Array, R: Float32Array, n: number): void {
    for (let i = 0; i < n; i++) {
      const a = this.hp.l(L[i]) * 6, b = this.hp.r(R[i]) * 6
      const x = Math.tanh(a) + this.warm * 0.5 * Math.tanh(a * a), y = Math.tanh(b) + this.warm * 0.5 * Math.tanh(b * b)
      L[i] += this.hp2.l(x) * this.amt * 0.35; R[i] += this.hp2.r(y) * this.amt * 0.35
    }
  }
  clear(): void { this.hp.clear(); this.hp2.clear() }
}

// 0 bits, 1 sample rate Hz
class Crush extends Base {
  private step = 1; private inc = 1; private ph = 1; private hl = 0; private hr = 0
  set(p: ArrayLike<number>): void { this.step = 2 ** (p[0] - 1); this.inc = Math.min(1, p[1] / this.sr) }
  process(L: Float32Array, R: Float32Array, n: number): void {
    for (let i = 0; i < n; i++) {
      this.ph += this.inc
      if (this.ph >= 1) { this.ph -= 1; this.hl = Math.floor(L[i] * this.step + 0.5) / this.step; this.hr = Math.floor(R[i] * this.step + 0.5) / this.step }
      L[i] = this.hl; R[i] = this.hr
    }
  }
  clear(): void { this.ph = 1; this.hl = this.hr = 0 }
}

// 0 position (-100 closes from the top, 100 from the bottom), 1 resonance %
class Filter extends Base {
  private a = new Biquad(); private b = new Biquad(); private pos = 0; private now = 0; private res = 0; private last = 9
  set(p: ArrayLike<number>): void { this.pos = p[0] / 100; this.res = p[1] / 100 }
  process(L: Float32Array, R: Float32Array, n: number): void {
    this.now += (this.pos - this.now) * 0.35
    if (Math.abs(this.now - this.pos) < 1e-4) this.now = this.pos
    const x = this.now
    if (Math.abs(x) < 0.01) { this.last = 9; this.a.clear(); this.b.clear(); return }
    if (x !== this.last) {
      const type = x < 0 ? LP : HP, hz = x < 0 ? 20000 * 0.004 ** -x : 20 * 400 ** x
      this.a.set(type, hz, 0.5412 + this.res * 1.2, 0, this.sr); this.b.set(type, hz, 1.3066 + this.res * 5, 0, this.sr)
      this.last = x
    }
    for (let i = 0; i < n; i++) { L[i] = this.b.l(this.a.l(L[i])); R[i] = this.b.r(this.a.r(R[i])) }
  }
  clear(): void { this.a.clear(); this.b.clear(); this.now = this.pos; this.last = 9 }
}

// 0 stopped (on/off, meant for automation), 1 time to stop s, 2 time to start again s
class TapeStop extends Base {
  private d = [new Delay(), new Delay()]
  private stop = 0; private down = 0; private up = 0; private speed = 1; private lag = 0; private gain = 1
  constructor(sr: number) { super(sr); for (const d of this.d) d.init(sr * 10) }
  set(p: ArrayLike<number>): void { this.stop = p[0] > 0.5 ? 1 : 0; this.down = 1 / (Math.max(0.02, p[1]) * this.sr); this.up = 1 / (Math.max(0.02, p[2]) * this.sr) }
  process(L: Float32Array, R: Float32Array, n: number): void {
    const most = this.sr * 9.9
    for (let i = 0; i < n; i++) {
      this.d[0].push(L[i]); this.d[1].push(R[i])
      if (this.stop) this.speed = Math.max(0, this.speed - this.down)
      else if (this.speed < 1) {
        // Starting again picks up at the playhead: the tape is wound on while it is still silent.
        if (this.speed === 0) this.lag = 0
        this.speed = Math.min(1, this.speed + this.up)
        if (this.speed === 1) this.gain = 0
      }
      if (this.speed < 1) {
        this.lag = Math.min(most, this.lag + 1 - this.speed)
        const g = Math.min(1, this.speed * 8)
        L[i] = this.d[0].read(1 + this.lag) * g; R[i] = this.d[1].read(1 + this.lag) * g
      } else if (this.lag > 0) {
        // Back at speed: a short crossfade from the late tape to the live sound.
        this.gain = Math.min(1, this.gain + 1 / (this.sr * 0.03))
        L[i] = L[i] * this.gain + this.d[0].read(1 + this.lag) * (1 - this.gain); R[i] = R[i] * this.gain + this.d[1].read(1 + this.lag) * (1 - this.gain)
        if (this.gain === 1) this.lag = 0
      }
    }
  }
  clear(): void { for (const d of this.d) d.clear(); this.speed = this.stop ? 0 : 1; this.lag = 0; this.gain = 1 }
}

/** Where in a synced cycle timeline time `t` is, 0 to 1. */
const cycle = (t: number, seconds: number): number => { const x = t / seconds; return x - Math.floor(x) }

// 0 note (0 = free), 1 rate Hz, 2 depth %, 3 side to side (0 = volume), 4 square %
class AutoPan extends Base {
  private len = 1; private depth = 0; private pan = 0; private edge = 0
  set(p: ArrayLike<number>, bpm: number): void {
    const beats = NOTE_BEATS[Math.round(p[0])]
    this.len = beats > 0 ? beats * 60 / bpm : 1 / Math.max(0.01, p[1])
    this.depth = p[2] / 100; this.pan = p[3]; this.edge = 1 + p[4] / 100 * 14
  }
  process(L: Float32Array, R: Float32Array, n: number, t: number): void {
    for (let i = 0; i < n; i++) {
      const s = Math.sin(TAU * cycle(t + i / this.sr, this.len))
      const v = this.edge > 1 ? Math.tanh(s * this.edge) / Math.tanh(this.edge) : s
      if (this.pan > 0) { L[i] *= 1 - this.depth * unit(v); R[i] *= 1 - this.depth * unit(-v) }
      else { const k = 1 - this.depth * (0.5 - 0.5 * v); L[i] *= k; R[i] *= k }
    }
  }
  clear(): void {}
}

// 0 note, 1 depth %, 2 shape (-100 quick, 100 slow), 3 offset %
class Pump extends Base {
  private len = 1; private depth = 0; private bend = 1; private off = 0
  set(p: ArrayLike<number>, bpm: number): void { this.len = (NOTE_BEATS[Math.round(p[0]) + 1] || 1) * 60 / bpm; this.depth = p[1] / 100; this.bend = 3 ** (p[2] / 100); this.off = p[3] / 100 }
  process(L: Float32Array, R: Float32Array, n: number, t: number): void {
    for (let i = 0; i < n; i++) {
      const x = cycle(t + i / this.sr - this.off * this.len, this.len)
      // Down in the first 3%, then back up along the bend.
      const v = x < 0.03 ? 1 - x / 0.03 : unit((x - 0.03) / 0.72) ** this.bend
      const k = 1 - this.depth * (1 - v)
      L[i] *= k; R[i] *= k
    }
  }
  clear(): void {}
}

// 0 attack (-100 to 100), 1 body (-100 to 100), 2 output dB
class Shaper extends Base {
  private fast = 0; private slow = 0; private long = 0; private a = 0; private s = 0; private out = 1; private g = 1
  private cf: number; private cs: number; private cl: number; private ca: number; private cg: number
  constructor(sr: number) { super(sr); this.cf = poleFor(0.012, sr); this.cs = poleFor(0.02, sr); this.ca = poleFor(0.0006, sr); this.cl = poleFor(0.35, sr); this.cg = poleFor(0.001, sr) }
  set(p: ArrayLike<number>): void { this.a = p[0] / 100; this.s = p[1] / 100; this.out = dbToLin(p[2]) }
  process(L: Float32Array, R: Float32Array, n: number): void {
    for (let i = 0; i < n; i++) {
      const x = Math.max(Math.abs(L[i]), Math.abs(R[i]))
      this.fast = x > this.fast ? this.ca * this.fast + (1 - this.ca) * x : this.cf * this.fast
      this.slow = this.cs * this.slow + (1 - this.cs) * this.fast
      this.long = x > this.long ? this.ca * this.long + (1 - this.ca) * x : this.cl * this.long
      const hit = clamp(linToDb(this.fast) - linToDb(this.slow), 0, 18), body = clamp(linToDb(this.long) - linToDb(this.fast), 0, 24)
      const want = this.fast < 1e-6 ? 1 : dbToLin(clamp(this.a * hit * 0.9 + this.s * body * 0.6, -24, 18))
      this.g = this.cg * this.g + (1 - this.cg) * want
      L[i] *= this.g * this.out; R[i] *= this.g * this.out
    }
  }
  clear(): void { this.fast = this.slow = this.long = 0; this.g = 1 }
}

// 0 wow %, 1 flutter %, 2 crackle %, 3 hiss %, 4 age % (narrows and wears the sound)
class Vinyl extends Base {
  private d = [new Delay(), new Delay()]
  private wow = 0; private flut = 0; private crack = 0; private hiss = 0; private age = 0; private phase = 0; private seed = 22222; private pop = 0; private popHeld = 0
  private hp = new Biquad(); private lp = new Biquad(); private nz = new Biquad()
  constructor(sr: number) { super(sr); for (const d of this.d) d.init(sr * 0.05); this.nz.set(BP, 3200, 0.4, 0, sr) }
  set(p: ArrayLike<number>): void {
    this.wow = p[0] / 100; this.flut = p[1] / 100; this.crack = p[2] / 100; this.hiss = p[3] / 100; this.age = p[4] / 100
    this.hp.set(HP, 20 * 14 ** this.age, 0.7071, 0, this.sr); this.lp.set(LP, 19000 / 6 ** this.age, 0.7071, 0, this.sr)
  }
  private noise(): number { this.seed = (this.seed * 48271) % 2147483647; return this.seed / 1073741823.5 - 1 }
  process(L: Float32Array, R: Float32Array, n: number): void {
    const sr = this.sr
    for (let i = 0; i < n; i++) {
      this.d[0].push(L[i]); this.d[1].push(R[i])
      const w = sr * (0.004 * this.wow * (1 + Math.sin(this.phase * 0.55)) + 0.0004 * this.flut * (1 + Math.sin(this.phase * 8.3)))
      let l = this.d[0].read(1 + w), r = this.d[1].read(1 + w)
      if (this.age > 0) { l = this.lp.l(this.hp.l(l)); r = this.lp.r(this.hp.r(r)) }
      const a = this.noise(), b = this.noise()
      if (this.crack > 0) {
        if (a > 1 - 0.0009 * this.crack) this.pop = b
        this.popHeld += (this.pop - this.popHeld) * 0.5; this.pop *= 0.55
        l += this.popHeld * 0.16 * this.crack; r += this.popHeld * 0.12 * this.crack
      }
      if (this.hiss > 0) { l += this.nz.l(a) * 0.03 * this.hiss; r += this.nz.r(b) * 0.03 * this.hiss }
      L[i] = l; R[i] = r
      this.phase += TAU / sr
      if (this.phase > 200 * TAU) this.phase -= 200 * TAU
    }
  }
  clear(): void { for (const d of this.d) d.clear(); this.hp.clear(); this.lp.clear(); this.nz.clear(); this.phase = 0; this.seed = 22222; this.pop = this.popHeld = 0 }
}

// 0 gain dB, 1 mono, 2 swap sides, 3 flip left, 4 flip right
class Utility extends Base {
  private p = new Float64Array(5)
  set(p: ArrayLike<number>): void { for (let i = 0; i < 5; i++) this.p[i] = p[i]; this.p[0] = dbToLin(p[0]) }
  process(L: Float32Array, R: Float32Array, n: number): void {
    const [g, mono, swap, fl, fr] = this.p
    for (let i = 0; i < n; i++) {
      let l = L[i] * (fl > 0 ? -g : g), r = R[i] * (fr > 0 ? -g : g)
      if (swap > 0) { const x = l; l = r; r = x }
      if (mono > 0) l = r = (l + r) * 0.5
      L[i] = l; R[i] = r
    }
  }
  clear(): void {}
}

const MAKE: Record<string, new (sr: number) => Fx> = {
  eq: Eq, comp: Comp, limiter: Limiter, deess: DeEss, gate: Gate, tune: Tune, pitch: PitchFx, harmony: Harmony, doubler: Doubler,
  reverb: Reverb, delay: Echo, widener: Widener, chorus: Chorus, flanger: Flanger, phaser: Phaser, drive: Drive, exciter: Exciter,
  crush: Crush, filter: Filter, tapestop: TapeStop, autopan: AutoPan, pump: Pump, shaper: Shaper, vinyl: Vinyl, utility: Utility,
}

export const makeFx = (type: string, sr: number): Fx | null => (MAKE[type] ? new MAKE[type](sr) : null)

/** Frames an effect holds the sound back. */
export const fxLatency = (type: string, sr: number): number =>
  type === 'tune' || type === 'pitch' || type === 'harmony' ? Math.round(sr * 0.045) : type === 'limiter' ? Math.max(2, Math.round(sr * 0.002)) - 1 : 0
