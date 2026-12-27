// Reads clips off their takes. The native twin is SessionClip in session_engine.h.
import { unit } from './core'

export interface ClipSpec {
  /** One or two channels of samples. */
  ch: Float32Array[]
  sr: number
  start: number
  /** Where in the audio it begins, seconds, and how many of its seconds pass in one. */
  offset: number
  rate: number
  length: number
  gain: number
  pan?: number
  fadeIn: number
  fadeOut: number
  fadeInCurve?: number
  fadeOutCurve?: number
  silence?: [number, number][]
}

/** A fade's level at `x` (0 to 1): a straight line at 0, rising sooner above and later below. 0.5 is equal power. */
export const fadeShape = (x: number, curve: number): number => (curve === 0 ? x : x ** 4 ** -curve)

/** Width of the crossfade over a comp edge, seconds. */
const EDGE = 0.01

const TAPS = 16, PHASES = 512
let table: Float32Array | null = null
/** A windowed sinc cut at PHASES places between two samples, read with a straight line between them. */
function sinc(): Float32Array {
  if (table) return table
  const t = new Float32Array(TAPS * (PHASES + 1))
  for (let p = 0; p <= PHASES; p++) {
    const f = p / PHASES
    let sum = 0
    const row = new Float64Array(TAPS)
    for (let k = 0; k < TAPS; k++) {
      const x = k - (TAPS / 2 - 1) - f, y = x / (TAPS / 2)
      const w = Math.abs(y) >= 1 ? 0 : 0.42 + 0.5 * Math.cos(Math.PI * y) + 0.08 * Math.cos(2 * Math.PI * y)
      row[k] = (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * w
      sum += row[k]
    }
    for (let k = 0; k < TAPS; k++) t[p * TAPS + k] = row[k] / sum
  }
  return (table = t)
}

/** Adds `n` frames of the clip, from timeline time `t` on, into `L`/`R` from index `at`. */
export function readClip(c: ClipSpec, t: number, n: number, sr: number, L: Float32Array, R: Float32Array, at = 0): void {
  const u0 = t - c.start
  // The frames it covers, with room for rounding: a clip never gains or loses one at its edges.
  const first = Math.max(0, Math.ceil(-u0 * sr - 1e-3)), last = Math.min(n, Math.ceil((c.length - u0) * sr - 1e-3))
  if (first >= last) return
  const a = c.ch[0], b = c.ch[1] ?? a, len = a.length, step = c.rate * c.sr / sr
  // Unstretched audio at the mix's own rate is copied sample for sample.
  const plain = Math.abs(step - 1) < 1e-9, base = plain ? Math.round((c.offset + u0) * sr) : 0
  const tab = plain ? null : sinc()
  const pan = c.pan ?? 0, pa = (pan <= 0 ? pan + 1 : pan) * Math.PI / 2, ps = Math.sin(pa), pc = Math.cos(pa)
  const ci = c.fadeInCurve ?? 0, co = c.fadeOutCurve ?? 0
  for (let i = first; i < last; i++) {
    const u = u0 + i / sr
    let l: number, r: number
    if (plain) {
      const k = base + i
      if (k < 0 || k >= len) continue
      l = a[k]; r = b[k]
    } else {
      const pos = (c.offset + u * c.rate) * c.sr
      const k = Math.floor(pos)
      if (k < -1 || k >= len) continue
      const at512 = (pos - k) * PHASES, cell = Math.floor(at512), f = at512 - cell, row = cell * TAPS, from = k - (TAPS / 2 - 1)
      l = 0; r = 0
      for (let j = 0; j < TAPS; j++) {
        const x = from + j
        if (x < 0 || x >= len) continue
        const w = tab![row + j] * (1 - f) + tab![row + TAPS + j] * f
        l += a[x] * w; r += b[x] * w
      }
    }
    let g = c.gain
    if (c.fadeIn > 0 && u < c.fadeIn) g *= fadeShape(unit(u / c.fadeIn), ci)
    if (c.fadeOut > 0 && u > c.length - c.fadeOut) g *= fadeShape(unit((c.length - u) / c.fadeOut), co)
    if (c.silence) {
      let k = 1
      for (const [x, y] of c.silence) {
        const down = x <= 0 ? 0 : unit((x + EDGE / 2 - u) / EDGE), up = y >= c.length ? 0 : unit((u - (y - EDGE / 2)) / EDGE)
        k = Math.min(k, Math.max(down, up))
      }
      g *= k
    }
    l *= g; r *= g
    if (pan < 0) { l += r * pc; r *= ps } else if (pan > 0) { r += l * ps; l *= pc }
    L[at + i] += l; R[at + i] += r
  }
}
