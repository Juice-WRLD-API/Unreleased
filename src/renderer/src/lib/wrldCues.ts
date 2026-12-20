import type { StageCue } from '../desktop/lyrics/scene'
import type { Visualizer } from './viz'

// Moments in the lyrics (Fisheye's slams and the words that name a color), passed on to the visualizer behind WRLD:
// from the lyric stage in the old layout, and from the player widget's frame in the Widgets one.

/** How long the scene holds a word's color before it melts back. */
const TINT_SECONDS = 1.4

let target: Visualizer | null = null

/** The visualizer WRLD shows, until the returned function is called. */
export function setCueTarget(viz: Visualizer): () => void {
  target = viz
  return () => { if (target === viz) target = null }
}

/** Passes a moment on; anything that isn't one is ignored (a frame's messages are read as they come). */
export function sendLyricCue(cue: unknown): void {
  const c = cue as Partial<{ kind: string; strength: number; color: string }> | null
  if (!target || !c || typeof c !== 'object') return
  if (c.kind === 'slam' && typeof c.strength === 'number' && c.strength > 0) target.hit(Math.min(c.strength, 1))
  else if (c.kind === 'color' && typeof c.color === 'string' && /^#[0-9a-f]{6}$/i.test(c.color)) target.tint(c.color, TINT_SECONDS)
}

/** The same, typed for the stage in this page. */
export const onStageCue: (cue: StageCue) => void = sendLyricCue
