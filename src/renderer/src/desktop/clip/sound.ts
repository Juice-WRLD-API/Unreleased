// What the lyrics and the visualizer would hear of a clip's sound as it plays, worked out ahead of time: the meter's
// sums a block at a time (as public/desktop/meter-worklet.js does them) and WRLD's own analysis a frame at a time.
import { AudioEngine, packFrame } from '../../lib/viz/audio'
import type { Meter } from '../light/engine'
import { MeterMath } from '../meter'

export interface Heard {
  meter: (seconds: number) => Meter
  /** The visualizer's frame; null when none was asked for. */
  frame: (seconds: number) => Float32Array | null
}

const BLOCK = 128
/** The meter says how loud it is this often, in blocks: about every 8 ms, as the worklet does. */
const EVERY = 3

/** `fps`: how often the visualizer looks; 0 for no visualizer. Times count from the start of the sound. */
export async function hear(sound: { rate: number; left: Float32Array; right: Float32Array }, fps: number): Promise<Heard> {
  const { rate, left, right } = sound
  const both = new Float32Array(left.length)
  for (let i = 0; i < both.length; i++) both[i] = (left[i] + right[i]) / 2
  const math = new MeterMath(), meters: Meter[] = []
  for (let at = 0, n = 0; at + BLOCK <= both.length; at += BLOCK) {
    const heard = math.feed(both, at, BLOCK, rate)
    if (++n % EVERY === 0) meters.push(heard)
  }
  const frames = fps > 0 ? await look(left, right, rate, fps) : null
  const pick = <T,>(list: T[], at: number): T => list[Math.min(Math.max(Math.floor(at), 0), list.length - 1)]
  return {
    meter: (seconds) => pick(meters, (seconds * rate) / (BLOCK * EVERY) - 1) ?? { decibels: -120, punch: 0, voice: -120 },
    frame: (seconds) => (frames?.length ? pick(frames, seconds * fps) : null),
  }
}

async function look(left: Float32Array, right: Float32Array, rate: number, fps: number): Promise<Float32Array[]> {
  const ctx = new OfflineAudioContext(2, left.length, rate)
  const buffer = ctx.createBuffer(2, left.length, rate)
  buffer.getChannelData(0).set(left)
  buffer.getChannelData(1).set(right)
  const source = ctx.createBufferSource()
  source.buffer = buffer
  source.connect(ctx.destination)
  const engine = new AudioEngine(), frames: Float32Array[] = []
  if (!engine.enableNode(ctx as unknown as AudioContext, source)) return []
  const count = Math.floor((left.length / rate) * fps)
  for (let i = 0; i < count; i++) {
    void ctx.suspend(Math.max(i / fps, BLOCK / rate)).then(() => {
      frames[i] = packFrame(engine.analyze(1 / fps, true))
      return ctx.resume()
    }).catch(() => {})
  }
  source.start()
  await ctx.startRendering()
  engine.disable()
  return frames
}
