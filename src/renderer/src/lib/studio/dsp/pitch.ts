// Pitch work on a single voice: hearing the note, and moving it. Tune pulls a voice onto
// a scale, Pitch moves it by a set amount and Harmony sings along with it in key.
//
// The note is found by comparing the voice with itself a little later (a normalised
// autocorrelation, on a filtered copy at about 12 kHz, then once more at full rate). It
// is moved by overlapping two-period grains, cut one period apart, closer together or
// further apart (TD-PSOLA). The grains themselves aren't stretched, so the vowels keep
// their colour unless formants are asked to move. The native twin is in session_fx.h.
import { Biquad, LP, TAU, clamp, poleFor, unit, type Fx } from './core'

const RING = 16384
const MASK = RING - 1
const HOP = 128
/** Estimates and cut points remembered: plenty for the delay the shifter works with. */
const KEEP = 256

/** Highest and lowest note listened for, Hz: any voice, high, middle, low. */
const RANGES = [[70, 1000], [150, 1100], [90, 700], [55, 420]]

export class VoiceShifter {
  readonly delay: number
  private x = [new Float32Array(RING), new Float32Array(RING)]
  private out = Array.from({ length: 6 }, () => new Float32Array(RING))
  private sum = Array.from({ length: 3 }, () => new Float32Array(RING))
  private low1 = new Biquad(); private low2 = new Biquad()
  private d = new Float32Array(1024)
  private dAt = 0
  private m: number
  private pos = 0
  private corr = new Float64Array(260)
  // What was heard, one entry each HOP: the middle of the stretch it was heard in, the period (0 = no note).
  private eTime = new Float64Array(KEEP); private ePer = new Float64Array(KEEP); private eN = 0
  private period = 0
  // Cut points in the recording: one a period, always at the same place in it.
  private mark = new Float64Array(KEEP); private mPer = new Float64Array(KEEP); private mVoiced = new Uint8Array(KEEP); private mN = 0
  /** Where each voice's next grain lands. */
  private next = new Float64Array(3)
  private minHz = 70; private maxHz = 1000; private clear_ = 0.6
  private wide = 0
  /** The period being sung at the moment that is leaving, and whether there's a note. */
  now = 0
  // Set by the owner for every hop: how many voices, and each one's pitch and formant ratio.
  voices = 1
  ratio = new Float64Array([1, 1, 1])
  formant = new Float64Array([1, 1, 1])
  /** Called as the output reaches each new estimate, with the period (0 = no note). */
  onHop: (period: number) => void = () => {}

  constructor(private sr: number) {
    this.delay = Math.round(sr * 0.045)
    this.m = Math.max(1, Math.round(sr / 12000))
    this.low1.set(LP, 1100, 0.5412, 0, sr); this.low2.set(LP, 1100, 1.3066, 0, sr)
    this.clear()
  }

  setVoice(range: number, tracking: number): void {
    const [a, b] = RANGES[clamp(Math.round(range), 0, 3)]
    this.minHz = a; this.maxHz = b
    this.clear_ = 0.88 - 0.5 * unit(tracking)
  }

  clear(): void {
    for (const b of [...this.x, ...this.out, ...this.sum]) b.fill(0)
    this.d.fill(0); this.dAt = 0; this.pos = 0; this.eN = 0; this.period = 0; this.mN = 0; this.now = 0; this.wide = 0
    this.next.fill(0); this.low1.clear(); this.low2.clear()
  }

  /** The best period at the newest end of the filtered copy, in full-rate samples, or 0. */
  private listen(): number {
    const sr = this.sr, m = this.m, dsr = sr / m
    const lo = Math.max(3, Math.floor(dsr / this.maxHz)), hi = Math.min(254, Math.ceil(dsr / this.minHz))
    const w = hi, d = this.d, end = this.dAt
    // Compares the last `w` samples with the `w` before, shifted by each lag.
    const s0 = end - w
    let e0 = 0
    for (let j = 0; j < w; j++) { const v = d[(s0 + j) & 1023]; e0 += v * v }
    if (e0 / w < 1e-7) return 0
    let best = 0
    for (let lag = lo - 1; lag <= hi + 1; lag++) {
      let ac = 0, e1 = 0
      for (let j = 0; j < w; j++) { const a = d[(s0 + j) & 1023], b = d[(s0 + j - lag) & 1023]; ac += a * b; e1 += b * b }
      const v = 2 * ac / (e0 + e1 + 1e-12)
      this.corr[lag] = v
      if (lag >= lo && lag <= hi && v > best) best = v
    }
    if (best < this.clear_) return 0
    // The first peak nearly as good as the best: later ones are the same note an octave down.
    let pick = 0
    const c = this.corr, was = this.period / m
    for (let lag = lo; lag <= hi; lag++) {
      if (c[lag] < c[lag - 1] || c[lag] < c[lag + 1]) continue
      const near = was > 0 && Math.abs(lag - was) < was * 0.12
      if (c[lag] >= best * (near ? 0.82 : 0.93)) { pick = lag; break }
    }
    if (!pick) return 0
    const den = c[pick - 1] - 2 * c[pick] + c[pick + 1]
    const at = (pick + (den < 0 ? 0.5 * (c[pick - 1] - c[pick + 1]) / den : 0)) * m
    // Again at full rate, close by.
    const from = Math.max(4, Math.floor(at) - m), to = Math.ceil(at) + m, len = Math.min(2048, Math.ceil(at * 1.5)), x = this.x[0]
    const p0 = Math.min(this.pos - len, Math.round(this.pos - hi * m * 0.5 - len * 0.5))
    let top = -2, topLag = 0, before = 0, after = 0, prev = 0, wantAfter = false
    for (let lag = from; lag <= to; lag++) {
      let ac = 0, a2 = 0, b2 = 0
      for (let j = 0; j < len; j++) { const a = x[(p0 + j) & MASK], b = x[(p0 + j - lag) & MASK]; ac += a * b; a2 += a * a; b2 += b * b }
      const v = 2 * ac / (a2 + b2 + 1e-12)
      if (wantAfter) { after = v; wantAfter = false }
      if (v > top) { top = v; topLag = lag; before = prev; wantAfter = true }
      prev = v
    }
    if (topLag === from || topLag === to) return at
    const dd = before - 2 * top + after
    return topLag + (dd < 0 ? 0.5 * (before - after) / dd : 0)
  }

  /** What was heard at recording time `t`. */
  private heard(t: number): number {
    const n = this.eN
    let i = n - 1
    while (i > 0 && i > n - KEEP + 1 && this.eTime[(i - 1) & 255] >= t) i--
    return n ? this.ePer[i & 255] : 0
  }

  /** Lays cut points up to recording time `until`. */
  private cut(until: number): void {
    const x = this.x[0]
    for (;;) {
      const last = this.mN - 1
      const at = last >= 0 ? this.mark[last & 255] : 0, was = last >= 0 ? this.mPer[last & 255] : HOP
      const per = this.heard(at + was)
      const step = per > 0 ? per : this.sr * 0.005
      let to = at + step
      if (to > until) return
      if (per > 0) {
        if (last >= 0 && this.mVoiced[last & 255]) {
          // Slide to where this period looks most like the last one.
          const room = Math.floor(per * 0.1), len = Math.floor(per * 0.8), a0 = Math.round(at) - (len >> 1), b0 = Math.round(to) - (len >> 1)
          let best = -1e9, by = 0
          for (let k = -room; k <= room; k++) {
            let ac = 0, e = 0
            for (let j = 0; j < len; j += 2) { const b = x[(b0 + k + j) & MASK]; ac += x[(a0 + j) & MASK] * b; e += b * b }
            const v = ac / Math.sqrt(e + 1e-9) - Math.abs(k) * 1e-6
            if (v > best) { best = v; by = k }
          }
          to += by
        } else {
          // A new note: start on its loudest point.
          let best = -1, by = 0
          const n = Math.floor(per)
          for (let k = 0; k < n; k++) { const v = Math.abs(x[(Math.round(at) + 1 + k) & MASK]); if (v > best) { best = v; by = k } }
          to = at + 1 + by
        }
      }
      this.mark[this.mN & 255] = to; this.mPer[this.mN & 255] = step; this.mVoiced[this.mN & 255] = per > 0 ? 1 : 0
      this.mN++
    }
  }

  private static hermite(b: Float32Array, i: number, f: number): number {
    const a = b[(i - 1) & MASK], c = b[i & MASK], d = b[(i + 1) & MASK], e = b[(i + 2) & MASK]
    return ((((0.5 * (e - a) + 1.5 * (c - d)) * f + (a - 2.5 * c + 2 * d - 0.5 * e)) * f + 0.5 * (d - a)) * f) + c
  }

  /** One grain for voice `v`: the recording around `from`, laid down around `to`. */
  /** Lays one period down. `level` makes up for grains closer together adding up in power, not in level. */
  private grain(v: number, from: number, to: number, half: number, form: number, level: number): void {
    const a = Math.max(Math.ceil(to - half), this.pos - 1 - this.delay), b = Math.floor(to + half), two = this.wide > 0
    const l = this.out[v * 2], r = this.out[v * 2 + 1], s = this.sum[v]
    for (let i = a; i <= b; i++) {
      const u = i - to, w = 0.5 + 0.5 * Math.cos(Math.PI * u / half)
      const p = from + u * form, k = Math.floor(p), f = p - k, o = i & MASK
      const y = VoiceShifter.hermite(this.x[0], k, f) * level
      l[o] += y * w
      r[o] += (two ? VoiceShifter.hermite(this.x[1], k, f) * level : y) * w
      s[o] += w
    }
  }

  /** Takes in `n` frames and gives back each voice's output, `delay` frames late, as pairs in `L`/`R` slots. */
  process(l: Float32Array, r: Float32Array, n: number, outL: Float32Array[], outR: Float32Array[]): void {
    for (let i = 0; i < n; i++) {
      const p = this.pos & MASK
      this.x[0][p] = l[i]; this.x[1][p] = r[i]
      if (l[i] !== r[i]) this.wide = RING; else if (this.wide > 0) this.wide--
      const y = this.low2.l(this.low1.l(l[i]))
      if (this.pos % this.m === 0) { this.d[this.dAt & 1023] = y; this.dAt++ }
      this.pos++
      if (this.pos % HOP === 0) {
        const per = this.listen()
        const span = Math.min(254, Math.ceil(this.sr / this.m / this.minHz)) * this.m
        // The two stretches compared are centred this far back.
        const mid = this.pos - (span + per) * 0.5
        this.eTime[this.eN & 255] = this.eN ? Math.max(mid, this.eTime[(this.eN - 1) & 255] + 1) : mid; this.ePer[this.eN & 255] = per; this.eN++
        this.period = per
        this.cut(this.pos - this.delay * 0.45)
      }
      // The frame that leaves now was sung `delay` frames ago.
      const o = this.pos - 1 - this.delay
      if (o < 0) { for (let v = 0; v < this.voices; v++) outL[v][i] = outR[v][i] = 0; continue }
      if (o % HOP === 0) { this.now = this.heard(o); this.onHop(this.now) }
      // Grains reach half their length ahead of where they land.
      const reach = o + this.delay * 0.33
      for (let v = 0; v < this.voices; v++) {
        while (this.next[v] < reach) {
          const s = this.next[v], per = this.heard(s)
          if (per > 0) {
            let best = -1, gap = 1e9
            for (let k = this.mN - 1; k >= 0 && k > this.mN - KEEP; k--) {
              const g = Math.abs(this.mark[k & 255] - s)
              if (g < gap) { gap = g; best = k } else if (this.mark[k & 255] < s) break
            }
            const still = this.ratio[v] === 1 && this.formant[v] === 1
            const from = !still && best >= 0 && this.mVoiced[best & 255] && gap < per * 2.5 ? this.mark[best & 255] : s
            this.grain(v, from, s, Math.min(per, this.delay * 0.33), this.formant[v], Math.sqrt(Math.max(1, this.ratio[v])))
            this.next[v] = s + per / this.ratio[v]
          } else {
            const half = this.sr * 0.005
            this.grain(v, s, s, half, 1, 1)
            this.next[v] = s + half
          }
        }
        const k = o & MASK, w = this.sum[v][k]
        const g = w > 0.25 ? 1 / w : w > 0 ? 4 : 0
        outL[v][i] = this.out[v * 2][k] * g; outR[v][i] = this.out[v * 2 + 1][k] * g
        this.out[v * 2][k] = this.out[v * 2 + 1][k] = this.sum[v][k] = 0
      }
    }
  }
}

const BLOCK = 512
const scratch = (n: number): Float32Array[] => Array.from({ length: n }, () => new Float32Array(BLOCK))

/** The note a period sounds, in semitones as MIDI counts them. */
const noteOf = (period: number, sr: number): number => 69 + 12 * Math.log2(sr / period / 440)

/** The allowed note nearest `note`; the one held already wins a near tie. */
function snap(note: number, mask: number, held: number): number {
  let best = Math.round(note), gap = 1e9
  const c = Math.round(note)
  for (let k = c - 7; k <= c + 7; k++) {
    if (!((mask >> (((k % 12) + 12) % 12)) & 1)) continue
    const g = Math.abs(k - note) - (k === held ? 0.15 : 0)
    if (g < gap) { gap = g; best = k }
  }
  return gap < 1e8 ? best : note
}

// 0 notes allowed (bits, C first), 1 retune ms, 2 flex %, 3 humanise %, 4 vibrato % (-100 flattens it, 100 doubles it),
// 5 transpose st, 6 detune ct, 7 formant st, 8 amount %, 9 voice (index into RANGES), 10 tracking %, 11 classic (the colour follows the note)
export class Tune implements Fx {
  latency: number
  /** The note sung and the note it's pulled to; 0 when there's none. */
  m0 = 0
  m1 = 0
  private v: VoiceShifter
  private p = new Float64Array(12)
  private L = scratch(1); private R = scratch(1)
  private corr = 0; private held = -1; private since = 0; private slow = 0; private voiced = false
  constructor(private sr: number) {
    this.v = new VoiceShifter(sr)
    this.latency = this.v.delay
    this.v.onHop = (per) => this.hop(per)
  }
  set(p: ArrayLike<number>): void { for (let i = 0; i < 12; i++) this.p[i] = p[i]; this.v.setVoice(p[9], p[10] / 100) }
  private hop(per: number): void {
    const p = this.p
    if (per <= 0) { this.voiced = false; this.m0 = this.m1 = 0; return }
    const note = noteOf(per, this.sr), dt = HOP / this.sr
    if (!this.voiced) { this.slow = note; this.held = -1; this.since = 0 }
    this.slow += (note - this.slow) * (1 - Math.exp(-dt / 0.12))
    const to = snap(this.slow + (note - this.slow) * 0.6, p[0], this.held)
    if (to !== this.held) { this.held = to; this.since = 0 } else this.since += dt
    let want = to - note
    // Flex leaves notes sung well off the scale's alone: slides and falls stay as they were.
    if (p[2] > 0) { const room = 1 - unit(p[2] / 100) * 0.85; want *= clamp(1 - (Math.abs(want) - room * 0.5) / 0.3, 1 - unit(p[2] / 100), 1) }
    const ms = p[1] + p[3] * 2.5 * unit(this.since / 0.35)
    const k = ms <= 0 ? 1 : 1 - Math.exp(-dt * 1000 / ms)
    this.corr = this.voiced || ms <= 0 ? this.corr + (want - this.corr) * k : want * (ms < 60 ? 1 : 0)
    this.voiced = true
    const moved = this.corr * p[8] / 100 + p[4] / 100 * (note - this.slow) + p[5] + p[6] / 100
    const ratio = 2 ** (clamp(moved, -36, 36) / 12)
    this.v.ratio[0] = ratio
    this.v.formant[0] = 2 ** (p[7] / 12) * (p[11] > 0 ? ratio : 1)
    this.m0 = note; this.m1 = note + moved
  }
  process(l: Float32Array, r: Float32Array, n: number): void {
    this.v.process(l, r, n, this.L, this.R)
    for (let i = 0; i < n; i++) { l[i] = this.L[0][i]; r[i] = this.R[0][i] }
  }
  clear(): void { this.v.clear(); this.corr = 0; this.held = -1; this.since = 0; this.voiced = false; this.m0 = this.m1 = 0 }
}

// 0 semitones, 1 cents, 2 formant st, 3 kind (0 = one voice, 1 = anything)
export class PitchFx implements Fx {
  latency: number
  m0 = 0
  m1 = 0
  private v: VoiceShifter
  private any = 0; private ratio = 1; private ph = 0; private at = 0; private ring = [new Float32Array(RING), new Float32Array(RING)]
  private L = scratch(1); private R = scratch(1); private win: number
  constructor(sr: number) { this.v = new VoiceShifter(sr); this.latency = this.v.delay; this.win = Math.round(sr * 0.06) }
  set(p: ArrayLike<number>): void {
    this.ratio = 2 ** ((p[0] + p[1] / 100) / 12); this.any = p[3]
    this.v.ratio[0] = this.ratio; this.v.formant[0] = 2 ** (p[2] / 12); this.v.setVoice(0, 0.6)
  }
  process(l: Float32Array, r: Float32Array, n: number): void {
    if (this.any <= 0) {
      this.v.process(l, r, n, this.L, this.R)
      for (let i = 0; i < n; i++) { l[i] = this.L[0][i]; r[i] = this.R[0][i] }
      return
    }
    // Two read points half a window apart, each faded out as it jumps back. They average `latency` behind.
    const w = this.win, behind = this.latency - w / 2
    for (let i = 0; i < n; i++) {
      this.ring[0][this.at & MASK] = l[i]; this.ring[1][this.at & MASK] = r[i]
      let a = 0, b = 0
      for (let k = 0; k < 2; k++) {
        const ph = this.ph + k * 0.5, x = ph - Math.floor(ph)
        const p = this.at - behind - x * w, j = Math.floor(p), f = p - j, g = 0.5 - 0.5 * Math.cos(TAU * x)
        a += (this.ring[0][j & MASK] * (1 - f) + this.ring[0][(j + 1) & MASK] * f) * g
        b += (this.ring[1][j & MASK] * (1 - f) + this.ring[1][(j + 1) & MASK] * f) * g
      }
      l[i] = a; r[i] = b
      this.at++
      this.ph += (1 - this.ratio) / w
      this.ph -= Math.floor(this.ph)
    }
  }
  clear(): void { this.v.clear(); for (const b of this.ring) b.fill(0); this.ph = 0; this.at = 0 }
}

/** `steps` places up or down the allowed notes from `note`. */
function climb(note: number, steps: number, mask: number): number {
  if (!(mask & 4095)) return note + steps
  let k = note, left = Math.abs(steps)
  const dir = steps < 0 ? -1 : 1
  for (let g = 0; left > 0 && g < 60; g++) { k += dir; if ((mask >> (((k % 12) + 12) % 12)) & 1) left-- }
  return k
}

// 0 notes allowed (bits), 1-3 voice A: scale steps, level %, pan %, 4-6 voice B, 7-9 voice C, 10 formant st, 11 lead level %, 12 loosen ms
export class Harmony implements Fx {
  latency: number
  m0 = 0
  m1 = 0
  private v: VoiceShifter
  private p = new Float64Array(13)
  private L = scratch(3); private R = scratch(3)
  private dry = [new Float32Array(4096), new Float32Array(4096)]; private at = 0; private held = -1
  private k: number
  constructor(private sr: number) {
    this.v = new VoiceShifter(sr); this.v.voices = 3; this.latency = this.v.delay; this.k = poleFor(0.02, sr / HOP)
    this.v.onHop = (per) => this.hop(per)
  }
  set(p: ArrayLike<number>): void { for (let i = 0; i < 13; i++) this.p[i] = p[i]; this.v.setVoice(0, 0.6) }
  private hop(per: number): void {
    if (per <= 0) { this.held = -1; this.m0 = 0; return }
    const note = noteOf(per, this.sr), root = snap(note, this.p[0], this.held)
    const fresh = root !== this.held
    this.held = root
    for (let v = 0; v < 3; v++) {
      const ratio = 2 ** ((climb(root, this.p[1 + v * 3], this.p[0]) - note) / 12)
      this.v.ratio[v] = fresh ? ratio : ratio + (this.v.ratio[v] - ratio) * this.k
      this.v.formant[v] = 2 ** (this.p[10] / 12)
    }
    this.m0 = note
  }
  process(l: Float32Array, r: Float32Array, n: number): void {
    this.v.process(l, r, n, this.L, this.R)
    const p = this.p, lead = p[11] / 100
    for (let i = 0; i < n; i++) {
      this.dry[0][this.at & 4095] = l[i]; this.dry[1][this.at & 4095] = r[i]
      const d = (this.at - this.latency) & 4095
      let a = this.at >= this.latency ? this.dry[0][d] * lead : 0, b = this.at >= this.latency ? this.dry[1][d] * lead : 0
      for (let v = 0; v < 3; v++) {
        const g = p[2 + v * 3] / 100
        if (g <= 0) continue
        const x = (p[3 + v * 3] / 100 + 1) * 0.25 * Math.PI
        a += this.L[v][i] * g * Math.cos(x) * 1.2; b += this.R[v][i] * g * Math.sin(x) * 1.2
      }
      l[i] = a; r[i] = b
      this.at++
    }
  }
  clear(): void { this.v.clear(); this.dry[0].fill(0); this.dry[1].fill(0); this.at = 0; this.held = -1 }
}
