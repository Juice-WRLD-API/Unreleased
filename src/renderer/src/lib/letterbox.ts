// Finds the picture inside a frame that was padded with black bars. The API cuts
// video frames at 4:3 and pads what doesn't fit, so a phone video comes back as
// a thin strip between two black slabs (components/VideoPoster.tsx).
// Imports nothing, so scripts/letterbox.test.cjs can run it.

export interface Rect { x: number; y: number; w: number; h: number }

/** Brightest a padded (or never exposed) pixel gets once a JPEG has been at it. */
const BLACK = 18

/** `rgba` is a small copy of the frame, `w` by `h`. Returns the picture as
 *  fractions of the frame, or null when there is nothing but black. */
export function pictureIn(rgba: Uint8ClampedArray, w: number, h: number): Rect | null {
  const cols = new Uint8Array(w), rows = new Uint8Array(h)
  let lit = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const v = Math.max(rgba[i], rgba[i + 1], rgba[i + 2])
      if (v > cols[x]) cols[x] = v
      if (v > rows[y]) rows[y] = v
      if (v > BLACK) lit++
    }
  }
  if (lit < w * h * 0.01) return null
  const [l, r] = bars(cols), [t, b] = bars(rows)
  return { x: l / w, y: t / h, w: (w - l - r) / w, h: (h - t - b) / h }
}

// Padding is the same on both sides, so a dark edge on one side alone is part of
// the picture (a night video, someone in front of a wall).
function bars(peaks: Uint8Array): [number, number] {
  const n = peaks.length
  let a = 0, b = 0
  while (a < n && peaks[a] <= BLACK) a++
  while (b < n - a && peaks[n - 1 - b] <= BLACK) b++
  const both = Math.min(a, b)
  if (both < 2 || Math.abs(a - b) > Math.max(2, n * 0.05)) return [0, 0]
  // One pixel more each side: the edge of the bar bleeds into the picture.
  return [a + 1, b + 1]
}
