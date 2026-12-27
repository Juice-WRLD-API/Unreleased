// The lane's one-knob chain, the shared echo, reverb and chorus, and the mix's safety
// limiter: what Studio had before the mixer, kept as it was so older projects sound the
// same. The native side is LaneDsp, SendDsp and Compressor in session_dsp.h.
import { Biquad, Delay, HP, LP, PEAK, HISHELF, TAU, dbToLin, unit } from './core'

export class Squash {
  envelope = 0
  private threshold = 0; private ratio = 1; private makeup = 1; private attack = 0; private release = 0; private knee = 0
  gain = 1
  set(t: number, r: number, a: number, rel: number, k: number, m: number, sr: number): void {
    this.threshold = t; this.ratio = r; this.attack = Math.exp(-1 / (a * sr)); this.release = Math.exp(-1 / (rel * sr)); this.knee = k; this.makeup = m
  }
  /** The gain for this frame, from both sides' level. */
  tick(l: number, r: number): number {
    const level = Math.max(Math.abs(l), Math.abs(r))
    const c = level > this.envelope ? this.attack : this.release
    this.envelope = c * this.envelope + (1 - c) * level
    const over = 20 * Math.log10(Math.max(this.envelope, 1e-12)) - this.threshold
    let reduction = 0
    if (this.knee > 0 && over > -this.knee / 2 && over < this.knee / 2) reduction = (1 / this.ratio - 1) * (over + this.knee / 2) ** 2 / (2 * this.knee)
    else if (over > 0) reduction = (1 / this.ratio - 1) * over
    return (this.gain = dbToLin(reduction) * this.makeup)
  }
}

/** Drive curves: 0 soft, 1 tube (asymmetric), 2 tape, 3 hard. */
export function driveShape(mode: number, k: number, x: number): number {
  const v = x < -1 ? -1 : x > 1 ? 1 : x
  let y: number
  if (mode === 1) y = v >= 0 ? Math.tanh(k * v) / Math.tanh(k) : Math.tanh(0.7 * k * v) / Math.tanh(0.7 * k)
  else if (mode === 2) y = Math.atan(k * v) / Math.atan(k)
  else if (mode === 3) y = Math.max(-1, Math.min(1, k * v))
  else y = Math.tanh(k * v) / Math.tanh(k)
  return y / Math.sqrt(k)
}

/** Doubler voices: delay (s), LFO rate (Hz), pan. */
const VOICES2 = [[0.012, 0.13, -0.9], [0.019, 0.17, 0.9]]
const VOICES4 = [[0.011, 0.11, -1], [0.017, 0.19, -0.45], [0.023, 0.15, 0.45], [0.029, 0.23, 1]]
const DOUBLER_DEPTH = 0.0025

/** Indexes into the numbers a lane's chain is set from. */
export const CHAIN = { lowCut: 0, comp: 1, presence: 2, air: 3, drive: 4, doubler: 5, lofi: 6, driveMode: 7, voices: 8 } as const

export class LaneDsp {
  private low = new Biquad(); private presence = new Biquad(); private air = new Biquad(); private hp = new Biquad(); private lp = new Biquad()
  private comp = new Squash()
  private lines = [new Delay(), new Delay(), new Delay(), new Delay()]
  private c = new Float64Array(9)
  private clock = 0
  active = false
  constructor(private sr: number) { for (const l of this.lines) l.init(sr * 0.1) }
  set(c: ArrayLike<number>): void {
    const sr = this.sr
    for (let i = 0; i < 9; i++) this.c[i] = c[i]
    this.active = false
    for (let i = 0; i < 7; i++) if (c[i] > 0) this.active = true
    const cut = unit(c[0]), v = unit(c[1]), lofi = unit(c[6])
    this.low.set(HP, 40 * 7.5 ** cut, 0.7071, 0, sr)
    const threshold = -10 - 20 * v, ratio = 1 + 5 * v, anchor = -14
    const out = anchor <= threshold ? anchor : threshold + (anchor - threshold) / ratio
    this.comp.set(threshold, ratio, 0.004, 0.18, 6, dbToLin(anchor - out), sr)
    this.presence.set(PEAK, 3500, 0.9, 8 * unit(c[2]), sr)
    this.air.set(HISHELF, 10000, 0.7071, 8 * unit(c[3]), sr)
    this.hp.set(HP, 20 * 25 ** lofi, 0.7071, 0, sr)
    this.lp.set(LP, 20000 / 7 ** lofi, 0.7071, 0, sr)
  }
  process(L: Float32Array, R: Float32Array, n: number): void {
    if (!this.active) return
    const c = this.c, sr = this.sr
    const sat = unit(c[4]), satK = 1 + 6 * sat, mode = c[7], dbl = unit(c[5]), lofi = unit(c[6])
    const four = c[8] >= 4, vs = four ? VOICES4 : VOICES2, level = dbl * (four ? 0.45 : 0.6)
    const lk = 1 + 3 * lofi, lnorm = Math.tanh(lk) * Math.sqrt(lk)
    for (let i = 0; i < n; i++) {
      let l: number = L[i], r: number = R[i]
      if (c[0] > 0) { l = this.low.l(l); r = this.low.r(r) }
      if (c[1] > 0) { const g = this.comp.tick(l, r); l *= g; r *= g }
      if (c[2] > 0) { l = this.presence.l(l); r = this.presence.r(r) }
      if (c[3] > 0) { l = this.air.l(l); r = this.air.r(r) }
      if (sat > 0) { l = driveShape(mode, satK, l); r = driveShape(mode, satK, r) }
      if (dbl > 0) {
        const m = (l + r) * 0.5
        let al = 0, ar = 0
        for (let k = 0; k < vs.length; k++) {
          const d = sr * (vs[k][0] + DOUBLER_DEPTH * Math.sin(TAU * vs[k][1] * this.clock))
          const s = this.lines[k].read(d)
          this.lines[k].push(m)
          const x = (vs[k][2] + 1) * 0.25 * Math.PI
          al += s * Math.cos(x); ar += s * Math.sin(x)
        }
        l += al * level; r += ar * level
        this.clock += 1 / sr
      }
      if (lofi > 0) {
        l = Math.tanh(lk * this.lp.l(this.hp.l(l))) / lnorm
        r = Math.tanh(lk * this.lp.r(this.hp.r(r))) / lnorm
      }
      L[i] = l; R[i] = r
    }
  }
  clear(): void {
    for (const f of [this.low, this.presence, this.air, this.hp, this.lp]) f.clear()
    this.comp.envelope = 0
    for (const d of this.lines) d.clear()
    this.clock = 0
  }
}

/** The shared sends' returns, added onto the mix. */
export class SendDsp {
  private echo = [new Delay(), new Delay()]; private chorus = [new Delay(), new Delay()]; private pre = [new Delay(), new Delay()]
  private room: Delay[][] = [[], []]
  private size: number[][] = [[], []]
  private tone = new Biquad()
  private echoTime = 0.375; private target = 0.375; private seconds = 1.7; private preTime = 0.02; private phase = 0
  private decay: number[][] = [[0, 0, 0, 0], [0, 0, 0, 0]]
  constructor(private sr: number) {
    for (let c = 0; c < 2; c++) {
      this.echo[c].init(sr * 2); this.chorus[c].init(sr * 0.1); this.pre[c].init(sr * 0.1)
      for (let j = 0; j < 4; j++) {
        const n = Math.floor(sr * (0.0297 + j * 0.0071 + c * 0.0017))
        const d = new Delay(); d.init(n)
        this.room[c].push(d); this.size[c].push(n)
      }
    }
    this.tone.set(LP, 4200, 0.7071, 0, sr)
  }
  set(echoSeconds: number, reverbSeconds: number, preDelay: number): void {
    this.target = Math.min(1.9, Math.max(0.01, echoSeconds)); this.seconds = reverbSeconds; this.preTime = preDelay
    for (let c = 0; c < 2; c++) for (let j = 0; j < 4; j++) this.decay[c][j] = 0.001 ** (this.size[c][j] / (this.sr * this.seconds))
  }
  process(rev: Float32Array[], ech: Float32Array[], cho: Float32Array[], outL: Float32Array, outR: Float32Array, n: number): void {
    const sr = this.sr
    for (let i = 0; i < n; i++) {
      this.echoTime += (this.target - this.echoTime) / (sr * 0.03)
      for (let c = 0; c < 2; c++) {
        let y = 0
        const e0 = this.echo[c].read(this.echoTime * sr)
        const e = c === 0 ? this.tone.l(e0) : this.tone.r(e0)
        this.echo[c].push(ech[c][i] + e * 0.42)
        y += e
        const pred = this.pre[c].read(this.preTime * sr)
        this.pre[c].push(rev[c][i])
        let sum = 0
        for (let j = 0; j < 4; j++) {
          const v = this.room[c][j].read(this.size[c][j])
          this.room[c][j].push(pred + v * this.decay[c][j])
          sum += v
        }
        y += sum * 0.225
        const a = this.chorus[c].read(sr * (0.022 + 0.004 * Math.sin(this.phase * 0.6)))
        const b = this.chorus[c].read(sr * (0.031 + 0.004 * Math.sin(this.phase * 0.9)))
        this.chorus[c].push(cho[c][i])
        y += (a + b) * 0.7
        if (c === 0) outL[i] += y; else outR[i] += y
      }
      this.phase += TAU / sr
      if (this.phase > 20 * Math.PI) this.phase -= 20 * Math.PI
    }
  }
  /** Moves on without making sound, for a mix that sends nothing here. */
  idle(n: number): void {
    const sr = this.sr
    for (let i = 0; i < n; i++) {
      this.echoTime += (this.target - this.echoTime) / (sr * 0.03)
      this.phase += TAU / sr
      if (this.phase > 20 * Math.PI) this.phase -= 20 * Math.PI
    }
  }
  clear(): void {
    for (let c = 0; c < 2; c++) for (const d of [this.echo[c], this.chorus[c], this.pre[c], ...this.room[c]]) d.clear()
    this.tone.clear()
    this.echoTime = this.target
    this.phase = 0
  }
}
