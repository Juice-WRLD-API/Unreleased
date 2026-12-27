// A cover's main color, for the Now Playing theme. Imports nothing, so
// scripts/bake-era-palettes.cjs can work it out ahead of time for covers the
// app can't read (eraPalettes.ts).

/** The main hue in degrees and its saturation; null for grayscale art. */
export type CoverTone = { h: number; s: number } | null

/** The side a cover is read at. */
export const TONE_SIDE = 40

// Dominant colorful hue via hue-bucket voting. Each pixel votes for its 30°
// bucket weighted by colorfulness (saturation × distance from black/white),
// so near-grayscale pixels barely count; returns null for effectively
// monochrome art so the fallback palette is used instead.
export function dominantHue(data: ArrayLike<number>): CoverTone {
  const BUCKETS = 12
  const score = new Float64Array(BUCKETS)
  const sumSin = new Float64Array(BUCKETS)
  const sumCos = new Float64Array(BUCKETS)
  const sumSat = new Float64Array(BUCKETS)
  let pixels = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 125) continue
    pixels++
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255
    const max = Math.max(r, g, b), min = Math.min(r, g, b)
    const d = max - min
    if (d === 0) continue
    const l = (max + min) / 2
    const s = d / (1 - Math.abs(2 * l - 1))
    let h: number
    if (max === r) h = ((g - b) / d + 6) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
    const weight = s * (1 - Math.abs(2 * l - 1))
    const bucket = Math.min(BUCKETS - 1, Math.floor(h / (360 / BUCKETS)))
    score[bucket] += weight
    const rad = (h * Math.PI) / 180
    sumSin[bucket] += Math.sin(rad) * weight
    sumCos[bucket] += Math.cos(rad) * weight
    sumSat[bucket] += s * weight
  }
  if (pixels === 0) return null
  let best = 0
  for (let i = 1; i < BUCKETS; i++) if (score[i] > score[best]) best = i
  // Under ~2% aggregate colorfulness the art is effectively grayscale.
  if (score[best] < pixels * 0.02) return null
  const h = ((Math.atan2(sumSin[best], sumCos[best]) * 180) / Math.PI + 360) % 360
  return { h, s: sumSat[best] / score[best] }
}
