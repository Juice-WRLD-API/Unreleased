// The parts Studio's effects are built from. Everything in this folder exists twice:
// here, for the web player and for exports without the Windows host, and line for line
// in native/vsthost/session_fx.h and session_dsp.h. Change both together;
// scripts/studio-native.test.mjs renders the same project through each and compares.
// Audio is kept in 32-bit buffers and worked on in doubles on both sides.

export const TAU = Math.PI * 2
export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x)
export const unit = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x)
export const dbToLin = (db: number): number => 10 ** (db / 20)
export const linToDb = (x: number): number => 20 * Math.log10(x > 1e-9 ? x : 1e-9)
/** One-pole smoothing towards a value, `seconds` to get 63% of the way. */
export const poleFor = (seconds: number, sr: number): number => (seconds > 0 ? Math.exp(-1 / (seconds * sr)) : 0)

export const LP = 0, HP = 1, PEAK = 2, HISHELF = 3, LOSHELF = 4, BP = 5

/** A stereo biquad (RBJ), transposed direct form II. */
export class Biquad {
  b0 = 1; b1 = 0; b2 = 0; a1 = 0; a2 = 0
  private z1l = 0; private z2l = 0; private z1r = 0; private z2r = 0
  set(type: number, hz: number, q: number, db: number, sr: number): void {
    const w = TAU * clamp(hz, 1, sr * 0.49) / sr
    const c = Math.cos(w), s = Math.sin(w), alpha = s / (2 * q), A = 10 ** (db / 40)
    let b0, b1, b2, a0, a1, a2
    if (type === LP) { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + alpha; a1 = -2 * c; a2 = 1 - alpha }
    else if (type === HP) { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + alpha; a1 = -2 * c; a2 = 1 - alpha }
    else if (type === PEAK) { b0 = 1 + alpha * A; b1 = -2 * c; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * c; a2 = 1 - alpha / A }
    else if (type === BP) { b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * c; a2 = 1 - alpha }
    else {
      const t = s * Math.sqrt(2 * A)
      if (type === HISHELF) {
        b0 = A * ((A + 1) + (A - 1) * c + t); b1 = -2 * A * ((A - 1) + (A + 1) * c); b2 = A * ((A + 1) + (A - 1) * c - t)
        a0 = (A + 1) - (A - 1) * c + t; a1 = 2 * ((A - 1) - (A + 1) * c); a2 = (A + 1) - (A - 1) * c - t
      } else {
        b0 = A * ((A + 1) - (A - 1) * c + t); b1 = 2 * A * ((A - 1) - (A + 1) * c); b2 = A * ((A + 1) - (A - 1) * c - t)
        a0 = (A + 1) + (A - 1) * c + t; a1 = -2 * ((A - 1) + (A + 1) * c); a2 = (A + 1) + (A - 1) * c - t
      }
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0
  }
  l(x: number): number {
    const y = this.b0 * x + this.z1l
    this.z1l = this.b1 * x - this.a1 * y + this.z2l
    this.z2l = this.b2 * x - this.a2 * y
    return y
  }
  r(x: number): number {
    const y = this.b0 * x + this.z1r
    this.z1r = this.b1 * x - this.a1 * y + this.z2r
    this.z2r = this.b2 * x - this.a2 * y
    return y
  }
  clear(): void { this.z1l = this.z2l = this.z1r = this.z2r = 0 }
}

/** A ring of samples read any distance behind the newest one, between samples too. */
export class Delay {
  buf = new Float32Array(4)
  at = 0
  init(n: number): void { this.buf = new Float32Array(Math.max(4, Math.floor(n) + 4)); this.at = 0 }
  push(v: number): void { this.buf[this.at] = v; if (++this.at === this.buf.length) this.at = 0 }
  /** 1 is the sample pushed last. */
  read(delay: number): number {
    const n = this.buf.length
    let p = this.at - clamp(delay, 1, n - 2)
    // A hair under 0 plus n rounds to n, one past the end: that read NaN, which an echo then repeats for good.
    if (p < 0) p += n
    if (p >= n) p = 0
    const i = Math.floor(p), f = p - i
    const j = i + 1 === n ? 0 : i + 1
    return this.buf[i] * (1 - f) + this.buf[j] * f
  }
  clear(): void { this.buf.fill(0); this.at = 0 }
}

/** An allpass diffuser. */
export class Allpass {
  private d = new Delay()
  private n = 1
  init(n: number): void { this.n = Math.max(1, Math.floor(n)); this.d.init(this.n + 1) }
  tick(x: number, g: number): number {
    const y = this.d.read(this.n)
    const v = x - g * y
    this.d.push(v)
    return y + g * v
  }
  clear(): void { this.d.clear() }
}

/** Beats in each note length a synced effect offers; 0 is free-running. */
export const NOTE_BEATS = [0, 4, 2, 3, 1, 1.5, 0.5, 0.75, 1 / 3, 0.25, 1 / 6, 0.125]

/** What every effect does. `p` is the effect's settings in the catalogue's order (lib/studio/effects.ts). */
export interface Fx {
  /** Frames it holds the audio back by. */
  latency: number
  /** What its meter shows; what that is depends on the effect. */
  m0: number
  m1: number
  set(p: ArrayLike<number>, bpm: number): void
  /** Works on `l` and `r` in place; `t` is the first frame's timeline time. */
  process(l: Float32Array, r: Float32Array, n: number, t: number): void
  clear(): void
}
