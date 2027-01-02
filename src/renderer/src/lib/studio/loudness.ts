// Loudness the way streaming services measure it (ITU-R BS.1770): the mixer adds up
// K-weighted energy in 100 ms pieces, this turns them into LUFS.

export const energyToLufs = (e: number): number => (e > 1e-12 ? -0.691 + 10 * Math.log10(e) : -Infinity)

/** Gated loudness of a run of 100 ms energies: 400 ms blocks every 100 ms, without the silent ones and the ones 10 LU under the rest. */
export function integrated(loud: ArrayLike<number>): number {
  const blocks: number[] = []
  for (let i = 3; i < loud.length; i++) {
    const e = (loud[i] + loud[i - 1] + loud[i - 2] + loud[i - 3]) / 4
    if (energyToLufs(e) > -70) blocks.push(e)
  }
  if (!blocks.length) return -Infinity
  const mean = (x: number[]): number => x.reduce((s, v) => s + v, 0) / x.length
  const gate = energyToLufs(mean(blocks)) - 10
  const kept = blocks.filter((e) => energyToLufs(e) > gate)
  return kept.length ? energyToLufs(mean(kept)) : -Infinity
}

/** Loudness while it plays. */
export class Loudness {
  private all: number[] = []
  private whole = { n: 0, v: -Infinity }
  add(loud: number[]): void { if (loud.length) { this.all.push(...loud); if (this.all.length > 36000) this.all.splice(0, this.all.length - 36000) } }
  reset(): void { this.all = []; this.whole = { n: 0, v: -Infinity } }
  private last(n: number): number { const x = this.all.slice(-n); return x.length ? energyToLufs(x.reduce((s, v) => s + v, 0) / x.length) : -Infinity }
  /** The last 0.4 s, the last 3 s, and everything since play. */
  read(): { momentary: number; short: number; whole: number } {
    // The gated sum goes over everything, so only now and then as it grows.
    if (this.all.length - this.whole.n >= 4 || this.all.length < this.whole.n) this.whole = { n: this.all.length, v: integrated(this.all) }
    return { momentary: this.last(4), short: this.last(30), whole: this.whole.v }
  }
}

/** Windowed-sinc weights for the three places between two samples. */
const BETWEEN = [1, 2, 3].map((p) => Float64Array.from({ length: 16 }, (_, k) => {
  const d = k - 7 - p / 4, y = d / 8
  return (Math.sin(Math.PI * d) / (Math.PI * d)) * (0.42 + 0.5 * Math.cos(Math.PI * y) + 0.08 * Math.cos(2 * Math.PI * y))
}))

/** The highest level between samples, four times oversampled: what a player's converter would reach. */
export function truePeak(channels: Float32Array[]): number {
  let peak = 0
  for (const x of channels) {
    for (let i = 0; i < x.length; i++) {
      const a = Math.abs(x[i])
      if (a > peak) peak = a
      // Only a loud neighbourhood can go over what's been found.
      if (a < peak * 0.6 || i < 8 || i > x.length - 9) continue
      for (let p = 0; p < 3; p++) {
        const w = BETWEEN[p]
        let v = 0
        for (let k = 0; k < 16; k++) v += x[i - 7 + k] * w[k]
        if (Math.abs(v) > peak) peak = Math.abs(v)
      }
    }
  }
  return peak
}

/** What to aim for, and where it's from. */
export const LOUDNESS_TARGETS = [{ name: 'Streaming', lufs: -14 }, { name: 'Loud', lufs: -9 }, { name: 'Quiet', lufs: -18 }]
export const showLufs = (v: number): string => (Number.isFinite(v) && v > -70 ? v.toFixed(1) : '-∞')
