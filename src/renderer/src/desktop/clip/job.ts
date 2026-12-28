// A lyric clip: a few lines of a song as a vertical video in JWA Lyrics, with the song playing. The main window works
// out what goes in it (lib/lyricClip.ts), a hidden window draws it frame by frame (pages/clip.ts), and the main process
// has ffmpeg put the frames and the sound together (electron/lyricClip.js). This is what they hand each other, and
// which stretch of the song the lines take.
import type { AlbumColors } from '../light/engine'
import type { Lens, WordEffects } from '../lyrics/looks'
import type { TimedLine } from '../lyrics/timing'
import { quietLines } from '../lyrics/wordActs'
import type { Quality, RGB } from '../../lib/viz/types'

/** The longest clip, in seconds: what YouTube Shorts, Reels and TikTok all take without a second thought. */
export const CLIP_MOST = 60
/** How much of the song before the clip is heard first, so the lyrics and the visualizer know how loud it usually is. */
export const RUN_UP = 20
export const CLIP_SIZE = { width: 1080, height: 1920 }

/** WRLD's visualizer as it's set, behind the lyrics. */
export interface ClipScene { mode: string; quality: Quality; usePalette: boolean; palette: RGB[] | null; accent: string }

export interface ClipJob {
  title: string
  artist: string
  /** The cover, as a data URL. */
  cover: string | null
  /** The cover, title and artist under the lyrics. */
  info: boolean
  /** Null for the blurred cover alone. */
  scene: ClipScene | null
  lines: TimedLine[]
  colors: AlbumColors | null
  face: string
  lens: Lens
  effects: WordEffects
  /** Where the clip starts and ends in the song, in seconds, and how long before it the sound starts. */
  from: number
  to: number
  lead: number
  sound: { rate: number; left: Float32Array; right: Float32Array }
  width: number
  height: number
  fps: number
}

/** The lines that can go in a clip: those with words. */
export const singable = (lines: readonly TimedLine[]): TimedLine[] => lines.filter((l) => l.words.length || l.adlibs.length)

const startOf = (line: TimedLine): number => Math.min(...[...line.words, ...line.adlibs].map((w) => w.start))
const endOf = (line: TimedLine): number => Math.max(...[...line.words, ...line.adlibs].map((w) => w.end))

/** Where a clip of the lines from `first` to `last` starts and ends in the song: a breath before the first word, less
 *  where he's still singing the line before, and a moment after the last, but not into the line after. */
export function clipSpan(lines: readonly TimedLine[], first: number, last: number, duration = Infinity): { from: number; to: number } {
  const starts = startOf(lines[first]), ends = Math.max(...lines.slice(first, last + 1).map(endOf))
  const before = first > 0 ? endOf(lines[first - 1]) : -Infinity, after = lines[last + 1] ? startOf(lines[last + 1]) : Infinity
  const from = Math.max(starts - Math.min(Math.max(starts - before, 0.15), 0.45), 0)
  const to = Math.max(Math.min(ends + 1.2, after - 0.05), ends + 0.15)
  return { from, to: Math.min(to, Math.max(duration, from + 0.5)) }
}

/** The lines after a click on line `i`: out to it from the ones picked, when that's not too long; without it when it's the
 *  first or the last of them; else it alone. */
export function pickLines([first, last]: [number, number], i: number, fits: (range: [number, number]) => boolean): [number, number] {
  if (i < first || i > last) {
    const wider: [number, number] = [Math.min(first, i), Math.max(last, i)]
    return fits(wider) ? wider : [i, i]
  }
  if (first !== last && i === first) return [first + 1, last]
  if (first !== last && i === last) return [first, last - 1]
  return [i, i]
}

/** The lines a clip starts out with: from line `at`, four or as many as go in a quarter of a minute. */
export function startLines(lines: readonly TimedLine[], at: number): [number, number] {
  const first = Math.min(Math.max(at, 0), Math.max(lines.length - 1, 0))
  let last = first
  while (last + 1 < Math.min(lines.length, first + 4)) {
    const { from, to } = clipSpan(lines, first, last + 1)
    if (to - from > 15) break
    last++
  }
  return [first, last]
}

/** The clip's own lines. What the lines round them say goes with them: no gun goes off beside one about suicide, in the
 *  clip or not. */
export function clipLines(lines: readonly TimedLine[], first: number, last: number): TimedLine[] {
  const quiet = quietLines(lines.map((l) => [l.text, ...l.adlibs.map((a) => a.text)].join(' ')))
  return lines.slice(first, last + 1).map((l, i) => (quiet[first + i] ? { ...l, quiet: true } : l))
}
