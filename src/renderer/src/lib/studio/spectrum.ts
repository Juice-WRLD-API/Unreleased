// The numbers behind Studio's pictures: a spectrum of the sound going through an effect,
// and how loud a filter leaves each frequency.
import type { Biquad } from './dsp/core'

/** In-place FFT, power-of-two length. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]] }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a), half = len >> 1
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0
      for (let k = i; k < i + half; k++) {
        const xr = re[k + half] * cr - im[k + half] * ci, xi = re[k + half] * ci + im[k + half] * cr
        re[k + half] = re[k] - xr; im[k + half] = im[k] - xi; re[k] += xr; im[k] += xi
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t
      }
    }
  }
}

/** A spectrum that settles between frames, in dB, `bins` steps from 20 Hz to 20 kHz. */
export class Spectrum {
  readonly db: Float32Array
  private re: Float64Array; private im: Float64Array; private win: Float64Array
  constructor(readonly bins: number, private size = 2048) {
    this.db = new Float32Array(bins).fill(-120)
    this.re = new Float64Array(size); this.im = new Float64Array(size)
    this.win = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size))
  }
  feed(x: Float32Array | null, sr: number, seconds: number): void {
    const fall = 60 * seconds
    if (!x) { for (let i = 0; i < this.bins; i++) this.db[i] = Math.max(-120, this.db[i] - fall); return }
    for (let i = 0; i < this.size; i++) { this.re[i] = (x[i] ?? 0) * this.win[i]; this.im[i] = 0 }
    fft(this.re, this.im)
    const top = this.size / 2 - 1
    for (let i = 0; i < this.bins; i++) {
      const a = 20 * 1000 ** (i / this.bins) * this.size / sr, b = 20 * 1000 ** ((i + 1) / this.bins) * this.size / sr
      let p = 0
      if (b - a < 1) {
        const k = Math.min(top - 1, Math.floor(a)), f = Math.min(1, a - k), at = (j: number): number => this.re[j] ** 2 + this.im[j] ** 2
        p = at(k) * (1 - f) + at(k + 1) * f
      } else for (let k = Math.floor(a); k < b && k < top; k++) p = Math.max(p, this.re[k] ** 2 + this.im[k] ** 2)
      // Tilted 4.5 dB an octave around 1 kHz, the way voices and beats look level.
      const v = 10 * Math.log10(p + 1e-20) - 20 * Math.log10(this.size / 4) + 4.5 * Math.log2(20 * 1000 ** ((i + 0.5) / this.bins) / 1000)
      const was = this.db[i]
      this.db[i] = v > was ? was + (v - was) * Math.min(1, seconds * 30) : Math.max(v, was - fall)
    }
  }
}

/** A filter's gain at `hz`, dB. */
export function filterDb(f: Biquad, hz: number, sr: number): number {
  const w = 2 * Math.PI * hz / sr, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w)
  const nr = f.b0 + f.b1 * c1 + f.b2 * c2, ni = -(f.b1 * s1 + f.b2 * s2), dr = 1 + f.a1 * c1 + f.a2 * c2, di = -(f.a1 * s1 + f.a2 * s2)
  return 10 * Math.log10(Math.max(1e-20, (nr * nr + ni * ni) / (dr * dr + di * di)))
}
