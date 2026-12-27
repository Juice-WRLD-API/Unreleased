// What a recording sounds like, in numbers a mix can be built on: how loud it is while it
// sounds, its tone, how even it is, what's left in the pauses, and the key it's in.
import { Biquad, HISHELF, HP, LOSHELF, PEAK, dbToLin, linToDb } from './dsp/core'
import { makeFx } from './dsp/effects'
import type { Sound } from './exporters'
import { fxNumbers, type SmEffect } from './effects'
import { integrated } from './loudness'
import { fft, filterDb } from './spectrum'

/** Middle of each band, Hz: thirds of an octave from 40 Hz to 16 kHz. */
export const TONES = Array.from({ length: 27 }, (_, i) => 1000 * 2 ** ((i - 14) / 3))
const N = 4096

/** Power in each band, one row for every `N` frames. */
export function bandFrames(x: Float32Array, sr: number, hop = N): Float64Array[] {
  const win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)), re = new Float64Array(N), im = new Float64Array(N)
  const edge = TONES.map((f) => [Math.max(1, Math.round(f * 2 ** (-1 / 6) * N / sr)), Math.min(N / 2, Math.max(2, Math.round(f * 2 ** (1 / 6) * N / sr)))])
  const out: Float64Array[] = []
  for (let at = 0; at + N <= x.length; at += hop) {
    for (let i = 0; i < N; i++) { re[i] = x[at + i] * win[i]; im[i] = 0 }
    fft(re, im)
    out.push(Float64Array.from(edge, ([a, b]) => { let p = 0; for (let k = a; k < b; k++) p += re[k] * re[k] + im[k] * im[k]; return p * 8 / 3 / (N * N) * 2 }))
  }
  return out
}

export const mono = (s: Sound): Float32Array => (s.ch.length < 2 ? s.ch[0] : s.ch[0].map((v, i) => (v + s.ch[1][i]) / 2))
const db = (p: number): number => 10 * Math.log10(p + 1e-14)
export const at = (sorted: ArrayLike<number>, q: number): number => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))] : -120)

/** Loudness, LUFS, the way the mixer measures it. */
export function lufsOf(s: Sound): number {
  const shelf = new Biquad(), cut = new Biquad(), step = Math.round(s.sr / 10), out = new Float64Array(Math.ceil(s.ch[0].length / step))
  shelf.set(HISHELF, 1500, 0.7071, 4, s.sr); cut.set(HP, 38, 0.5, 0, s.sr)
  const L = s.ch[0], R = s.ch[1] ?? L
  for (let i = 0; i < L.length; i++) { const l = cut.l(shelf.l(L[i])), r = cut.r(shelf.r(R[i])); out[(i / step) | 0] += l * l + r * r }
  return integrated(out.map((e) => e / step))
}

export interface Heard {
  /** Usual peaks while it sounds, dBFS. */
  top: number
  /** What's left in the pauses, dBFS; null when the pauses are silent already. */
  floor: number | null
  /** dB between the soft words and the loud ones. */
  spread: number
  /** Its tone, dB in each of TONES. */
  curve: number[]
  /** Where its lowest notes begin, Hz. */
  low: number
}

export function listenTo(s: Sound): Heard | null {
  const x = mono(s), step = Math.round(s.sr * 0.05), rms: number[] = [], peaks: number[] = []
  for (let i = 0; i + step <= x.length; i += step) {
    let e = 0, top = 0
    for (let k = i; k < i + step; k++) { const v = Math.abs(x[k]); e += v * v; if (v > top) top = v }
    rms.push(db(e / step)); peaks.push(linToDb(top))
  }
  const loud = at([...rms].sort((a, b) => a - b), 0.97)
  if (loud < -70) return null
  const on = rms.map((v) => v > loud - 22), words = rms.filter((_, i) => on[i]).sort((a, b) => a - b)
  // Pauses with something in them: room, headphones, hiss. A step beside a word is its own tail.
  const quiet = rms.filter((v, i) => !on[i] && !on[i - 1] && !on[i + 1] && !on[i - 2] && !on[i + 2] && v > -95).sort((a, b) => a - b)
  const sum = new Float64Array(TONES.length)
  for (const f of bandFrames(x, s.sr)) { let e = 0; for (const p of f) e += p; if (db(e) > loud - 22) for (let b = 0; b < f.length; b++) sum[b] += f[b] }
  const curve = Array.from(sum, db), most = Math.max(...curve.slice(0, 14))
  return {
    top: at(peaks.filter((_, i) => on[i]).sort((a, b) => a - b), 0.6),
    floor: quiet.length > rms.length * 0.06 ? at(quiet, 0.6) : null,
    spread: at(words, 0.9) - at(words, 0.25), curve,
    low: TONES[Math.max(0, curve.findIndex((v) => v > most - 14))],
  }
}

/** The sound with effects on it, worked out here and now. */
export function through(s: Sound, rack: readonly SmEffect[], bpm = 120): Sound {
  const L = s.ch[0].slice(), R = (s.ch[1] ?? s.ch[0]).slice()
  for (const e of rack) {
    const fx = makeFx(e.type, s.sr)
    if (!fx || e.off) continue
    fx.set(fxNumbers(e), bpm)
    for (let i = 0; i < L.length; i += 128) fx.process(L.subarray(i, i + 128), R.subarray(i, i + 128), Math.min(128, L.length - i), i / s.sr)
  }
  return { ch: [L, R], sr: s.sr }
}

// ─── Tone ────────────────────────────────────────────────────────────────────

const BASE = { lowHz: 130, aHz: 300, aQ: 0.9, bHz: 1000, bQ: 0.8, cHz: 3500, cQ: 0.8, highHz: 9500 }
const SHAPES: [string, number, number, number][] = [['low', LOSHELF, BASE.lowHz, 0.7071], ['a', PEAK, BASE.aHz, BASE.aQ], ['b', PEAK, BASE.bHz, BASE.bQ], ['c', PEAK, BASE.cHz, BASE.cQ], ['high', HISHELF, BASE.highHz, 0.7071]]

/** EQ settings that come closest to `want`, dB in each of TONES; `weight` is how much each band counts. */
export function fitEq(want: readonly number[], weight: readonly number[], most = 9): Record<string, number> {
  const n = SHAPES.length, gains = new Array<number>(n).fill(0)
  const shape = (k: number, g: number): number[] => { const f = new Biquad(); f.set(SHAPES[k][1], SHAPES[k][2], SHAPES[k][3], g, 48000); return TONES.map((hz) => filterDb(f, hz, 48000)) }
  // A band's curve isn't quite in step with its gain, so it's worked out again around each answer.
  for (let round = 0; round < 3; round++) {
    const base = SHAPES.map((_, k) => { const g = Math.abs(gains[k]) < 1 ? 1 : gains[k]; return shape(k, g).map((v) => v / g) })
    const A = SHAPES.map((_, i) => SHAPES.map((__, j) => TONES.reduce((s, ___, b) => s + weight[b] * base[i][b] * base[j][b], i === j ? 0.15 : 0)))
    const y = SHAPES.map((_, i) => TONES.reduce((s, __, b) => s + weight[b] * base[i][b] * want[b], 0))
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const f = A[j][i] / A[i][i]; for (let k = i; k < n; k++) A[j][k] -= f * A[i][k]; y[j] -= f * y[i] }
    for (let i = n - 1; i >= 0; i--) { let v = y[i]; for (let k = i + 1; k < n; k++) v -= A[i][k] * gains[k]; gains[i] = Math.max(-most, Math.min(most, v / A[i][i])) }
  }
  const out: Record<string, number> = { ...BASE }
  SHAPES.forEach(([id], k) => { out[id] = Math.round(gains[k] * 10) / 10 })
  return out
}
/** What those settings do to each of TONES, dB. */
export const eqCurve = (p: Record<string, number>): number[] => SHAPES.reduce((sum, [id, type, hz, q]) => { const f = new Biquad(); f.set(type, hz, q, p[id] ?? 0, 48000); return sum.map((v, b) => v + ((p[id] ?? 0) ? filterDb(f, TONES[b], 48000) : 0)) }, TONES.map(() => 0))
export const level = (s: Sound, gainDb: number): Sound => { const k = dbToLin(gainDb); return { sr: s.sr, ch: s.ch.map((c) => c.map((v) => v * k)) } }

// ─── Key ─────────────────────────────────────────────────────────────────────

// How much each step of a key is heard (Temperley's version of Krumhansl's listening tests).
const MAJOR = [5, 2, 3.5, 2, 4.5, 4, 2, 4.5, 2, 3.5, 1.5, 4], MINOR = [5, 2, 3.5, 4.5, 2, 4, 2, 4.5, 3.5, 2, 1.5, 4]

/** The key of a piece, and how sure that is: 0 a guess, 1 clear. */
export function findKey(s: Sound): { root: number; minor: boolean; sure: number } | null {
  // Down to about 11 kHz first: notes live below that, and the bins get narrow enough to tell them apart.
  const x = mono(s), every = Math.max(1, Math.floor(s.sr / 11025)), sr = s.sr / every, low = new Float32Array(Math.floor(x.length / every))
  for (let i = 0; i < low.length; i++) { let v = 0; for (let k = 0; k < every; k++) v += x[i * every + k]; low[i] = v / every }
  const size = 8192, re = new Float64Array(size), im = new Float64Array(size), notes = new Float64Array(12), hop = Math.max(size >> 1, Math.floor(low.length / 400))
  for (let from = 0; from + size <= low.length; from += hop) {
    for (let i = 0; i < size; i++) { re[i] = low[from + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / size)); im[i] = 0 }
    fft(re, im)
    const mag = (k: number): number => Math.hypot(re[k], im[k]), here = new Float64Array(12)
    for (let k = Math.ceil(55 * size / sr); k < 2000 * size / sr; k++) {
      const m = mag(k), a = mag(k - 1), b = mag(k + 1)
      if (m <= a || m < b) continue
      const hz = (k + 0.5 * (b - a) / (2 * m - a - b + 1e-12)) * sr / size, note = 69 + 12 * Math.log2(hz / 440), off = Math.abs(note - Math.round(note))
      if (off < 0.4) here[((Math.round(note) % 12) + 12) % 12] += Math.sqrt(m) * (1 - off * 2)
    }
    const all = here.reduce((p, v) => p + v, 0)
    if (all > 1e-3) for (let i = 0; i < 12; i++) notes[i] += here[i] / all
  }
  if (!notes.some((v) => v > 0)) return null
  const fit = (shape: number[], root: number): number => {
    const mx = notes.reduce((p, v) => p + v, 0) / 12, my = shape.reduce((p, v) => p + v, 0) / 12
    let xy = 0, xx = 0, yy = 0
    for (let i = 0; i < 12; i++) { const a = notes[(i + root) % 12] - mx, b = shape[i] - my; xy += a * b; xx += a * a; yy += b * b }
    return xy / Math.sqrt(xx * yy + 1e-20)
  }
  // A key and its relative share every note; between two that close, his beats are in the minor.
  const all = Array.from({ length: 24 }, (_, i) => ({ root: i % 12, minor: i >= 12, r: fit(i >= 12 ? MINOR : MAJOR, i % 12) + (i >= 12 ? 0.08 : 0) })).sort((a, b) => b.r - a.r)
  return { root: all[0].root, minor: all[0].minor, sure: Math.max(0, Math.min(1, (all[0].r - all[1].r) * 8)) * Math.max(0, all[0].r) }
}
