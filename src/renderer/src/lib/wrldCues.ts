import { BACKDROPS, type Backdrop, type StageCue } from '../desktop/lyrics/scene'
import type { Visualizer } from './viz'

// Moments in the lyrics (Fisheye's slams, the words that name a color, and the song dropping), passed on to the
// visualizer behind WRLD: from the lyric stage in the old layout, and from the player widget's frame in the Widgets one.
// A word that says it's dark, or night, or raining has all of WRLD's background be so (WrldBackdrop), a visualizer or not.

/** How long the scene holds a word's color before it melts back. */
const TINT_SECONDS = 1.4

let target: Visualizer | null = null

// The other way round: the scene's colors, for the words to glow in.
let glow: readonly string[] | null = null
const glowHeard = new Set<() => void>()
function setGlow(colors: readonly string[] | null): void {
  const next = colors?.length ? colors : null
  if (next?.join() === glow?.join()) return
  glow = next
  glowHeard.forEach((fn) => fn())
}

/** The colors of the visualizer WRLD shows; null without one. The same array until they change. */
export const sceneGlow = (): readonly string[] | null => glow
/** Calls `fn` as they change, until the returned function is called. */
export function onSceneGlow(fn: () => void): () => void {
  glowHeard.add(fn)
  return () => { glowHeard.delete(fn) }
}

type BackdropHeard = (backdrop: Backdrop, seconds: number, color?: string) => void
const backdropHeard = new Set<BackdropHeard>()
/** Calls `fn` when the lyrics want something behind them for so many seconds (0: it goes again), until the returned
 *  function is called. */
export function onLyricBackdrop(fn: BackdropHeard): () => void {
  backdropHeard.add(fn)
  return () => { backdropHeard.delete(fn) }
}

type PaceHeard = (rate: number, seconds: number) => void
const paceHeard = new Set<PaceHeard>()
/** Calls `fn` when the lyrics want what's behind them to go `rate` times as fast for so many seconds, until the returned
 *  function is called. */
export function onLyricPace(fn: PaceHeard): () => void {
  paceHeard.add(fn)
  return () => { paceHeard.delete(fn) }
}

/** The visualizer WRLD shows, until the returned function is called. */
export function setCueTarget(viz: Visualizer): () => void {
  target = viz
  const stopGlow = viz.onGlow((colors) => { if (target === viz) setGlow(colors) })
  return () => {
    stopGlow()
    if (target !== viz) return
    target = null
    setGlow(null)
  }
}

/** Passes a moment on; anything that isn't one is ignored (a frame's messages are read as they come). */
export function sendLyricCue(cue: unknown): void {
  const c = cue as Partial<{ kind: string; strength: number; color: string; seconds: number; backdrop: Backdrop; rate: number }> | null
  if (!c || typeof c !== 'object') return
  const colored = typeof c.color === 'string' && /^#[0-9a-f]{6}$/i.test(c.color)
  if (c.kind === 'backdrop' && BACKDROPS.includes(c.backdrop!) && typeof c.seconds === 'number' && c.seconds >= 0) {
    // He can dream on for a while, and the scene shows through that.
    const dreams = c.backdrop === 'dream', seconds = Math.min(c.seconds, dreams ? 40 : 6)
    backdropHeard.forEach((fn) => fn(c.backdrop!, seconds, colored ? c.color : undefined))
    if (!dreams) target?.dim(seconds)
  }
  if (c.kind === 'pace' && typeof c.rate === 'number' && c.rate >= 0 && typeof c.seconds === 'number' && c.seconds >= 0) {
    // At 0 it stops dead, which is only ever for a beat.
    const rate = c.rate && Math.min(Math.max(c.rate, 0.1), 4), seconds = Math.min(c.seconds, rate ? 40 : 1.5)
    paceHeard.forEach((fn) => fn(rate, seconds))
    target?.pace(rate, seconds)
  }
  if (!target) return
  if (c.kind === 'slam' && typeof c.strength === 'number' && c.strength > 0) target.hit(Math.min(c.strength, 1))
  else if (c.kind === 'drop') target.surge()
  else if (c.kind === 'color' && colored) target.tint(c.color!, TINT_SECONDS)
}

/** The same, typed for the stage in this page. */
export const onStageCue: (cue: StageCue) => void = sendLyricCue
