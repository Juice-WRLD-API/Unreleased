// Tempo by tapping along: the middle of the gaps, so one late tap doesn't throw it off.

export class Tapper {
  private taps: number[] = []
  /** A tap at `now` seconds. The tempo so far, from the third tap on. */
  tap(now: number): number | null {
    const last = this.taps[this.taps.length - 1]
    if (last != null && now - last > 2.2) this.taps = []
    this.taps.push(now)
    if (this.taps.length > 24) this.taps.shift()
    if (this.taps.length < 3) return null
    // The slope through all of them, once the odd gaps are left out.
    const gaps = this.taps.slice(1).map((t, i) => t - this.taps[i]), mid = [...gaps].sort((a, b) => a - b)[gaps.length >> 1]
    const good = gaps.filter((g) => Math.abs(g - mid) < mid * 0.25)
    const bpm = 60 / (good.reduce((s, g) => s + g, 0) / good.length)
    return bpm >= 30 && bpm <= 300 ? Math.round(bpm * 10) / 10 : null
  }
  get count(): number { return this.taps.length }
}

/** Beats in each grid step; a bar is as long as the project says. */
export const GRIDS = { off: 0, bar: -1, beat: 1, half: 0.5, trip8: 1 / 3, quarter: 0.25, trip16: 1 / 6, eighth: 0.125 } as const
export type GridDiv = keyof typeof GRIDS
export const GRID_NAMES: Record<GridDiv, string> = { off: 'Off', bar: 'Bar', beat: 'Beat', half: '1/8', trip8: '1/8 triplet', quarter: '1/16', trip16: '1/16 triplet', eighth: '1/32' }
/** A beat in seconds; half a second while the song has no tempo. */
export const beatOf = (p: { bpm?: number | null }): number => (p.bpm ? 60 / p.bpm : 0.5)
export const gridBeats = (g: GridDiv, perBar = 4): number => (g === 'bar' ? perBar : GRIDS[g])
