// The light's ears: the meter worklet on the app's own playback graph, at the point WRLD's visualizers tap
// (audioEffects' analysis tap), so it hears exactly what Unreleased plays and nothing else on the PC. It runs only
// while something listens.
import { getAnalysisTap, loadGraphWorklet, meterWorkletUrl } from '../lib/audioEffects'
import { IS_FLOAT_WINDOW } from '../store/useStore'
import { hearMainMeter } from '../lib/mainFeed'
import type { Meter } from './light/engine'

const SILENT: Meter = { decibels: -120, punch: 0, voice: -120 }

type Listener = (meter: Meter) => void

/** Something listening to the graph, until stopped. */
interface Hearing { stop(): void }

const listeners = new Set<Listener>()
let hearing: Hearing | null = null
let starting = false
let latest: Meter = SILENT
let retry = 0

/** A meter node with no outputs: the graph pulls it by itself, and nothing it hears can reach the speakers twice. */
async function meterNode(ctx: BaseAudioContext, onValue: Listener): Promise<AudioWorkletNode> {
  // Usually already loaded: audioEffects adds it as the graph is built, since the first worklet module on a
  // context restarts its output (see loadGraphWorklet).
  await loadGraphWorklet(ctx, meterWorkletUrl())
  const meter = new AudioWorkletNode(ctx, 'desktop-meter', { numberOfInputs: 1, numberOfOutputs: 0 })
  meter.port.onmessage = (event: MessageEvent<Meter>) => onValue(event.data)
  return meter
}

/** A second-order low-pass or high-pass at `hz`, as in the worklet. */
function corner(hz: number, high: boolean, sampleRate: number): number[] {
  const w = (2 * Math.PI * hz) / sampleRate, cos = Math.cos(w), alpha = Math.sin(w) * Math.SQRT1_2, a0 = 1 + alpha
  const b = (high ? 1 + cos : 1 - cos) / 2 / a0
  return [b, high ? -2 * b : 2 * b, b, (-2 * cos) / a0, (1 - alpha) / a0]
}

/** The worklet's sums, for when the worklet can't be loaded: the same filters run on the page over what an
 *  analyser has heard since the last look. */
export class MeterMath {
  lp1 = 0
  lp2 = 0
  envelope = 0
  bassNow = 0
  bassUsual = 0
  decibels = -120
  punch = 0
  voice = -120
  o1 = 0
  o2 = 0
  u1 = 0
  u2 = 0
  sung = 0

  feed(samples: Float32Array, from: number, frames: number, sampleRate: number): Meter {
    if (frames <= 0) return { decibels: this.decibels, punch: this.punch, voice: this.voice }
    const over = corner(900, true, sampleRate), under = corner(4000, false, sampleRate)
    const c = 1 - Math.exp((-2 * Math.PI * 150) / sampleRate)
    let squares = 0, bassSquares = 0, voiceSquares = 0
    for (let i = from; i < from + frames; i++) {
      const v = samples[i]
      squares += v * v
      this.lp1 += c * (v - this.lp1)
      this.lp2 += c * (this.lp1 - this.lp2)
      bassSquares += this.lp2 * this.lp2
      const o = over[0] * v + this.o1
      this.o1 = over[1] * v - over[3] * o + this.o2
      this.o2 = over[2] * v - over[4] * o
      const u = under[0] * o + this.u1
      this.u1 = under[1] * o - under[3] * u + this.u2
      this.u2 = under[2] * o - under[4] * u
      voiceSquares += u * u
    }
    const rms = Math.sqrt(squares / frames)
    const bass = Math.sqrt(bassSquares / frames)
    const voice = Math.sqrt(voiceSquares / frames)
    const seconds = frames / sampleRate
    const step = (t: number): number => 1 - Math.exp(-seconds / t)
    this.envelope += (rms - this.envelope) * (rms > this.envelope ? step(0.005) : step(0.05))
    this.bassNow += (bass - this.bassNow) * (bass > this.bassNow ? step(0.004) : step(0.06))
    this.bassUsual += (bass - this.bassUsual) * step(1.2)
    this.decibels = Math.max(20 * Math.log10(Math.max(this.envelope, 1e-6)), -120)
    this.punch = this.bassUsual > 0.0005 ? this.bassNow / this.bassUsual : 0
    this.sung += (voice - this.sung) * (voice > this.sung ? step(0.02) : step(0.09))
    this.voice = Math.max(20 * Math.log10(Math.max(this.sung, 1e-6)), -120)
    return { decibels: this.decibels, punch: this.punch, voice: this.voice }
  }
}

async function workletHearing(ctx: AudioContext, source: AudioNode, onValue: Listener): Promise<Hearing> {
  const meter = await meterNode(ctx, onValue)
  source.connect(meter)
  return {
    stop: () => {
      // Borrowed graph: only our own edge goes. A bare disconnect() would cut the playback chain.
      try { source.disconnect(meter) } catch { /* already gone */ }
      meter.port.close()
    },
  }
}

function analyserHearing(ctx: AudioContext, source: AudioNode, onValue: Listener): Hearing {
  const analyser = ctx.createAnalyser()
  analyser.fftSize = 2048
  source.connect(analyser)
  const buffer = new Float32Array(analyser.fftSize)
  const math = new MeterMath()
  let last = performance.now()
  const timer = window.setInterval(() => {
    const now = performance.now()
    const frames = Math.min(buffer.length, Math.round(((now - last) / 1000) * ctx.sampleRate))
    last = now
    analyser.getFloatTimeDomainData(buffer)
    onValue(math.feed(buffer, buffer.length - frames, frames, ctx.sampleRate))
  }, 16)
  return {
    stop: () => {
      window.clearInterval(timer)
      try { source.disconnect(analyser) } catch { /* already gone */ }
    },
  }
}

function publish(value: Meter): void {
  latest = value
  for (const fn of listeners) fn(value)
}

async function attach(): Promise<void> {
  window.clearTimeout(retry)
  if (hearing || starting || !listeners.size) return
  // A pop-out plays nothing itself: the main window's meter tells it.
  if (IS_FLOAT_WINDOW) { hearing = { stop: hearMainMeter(publish) }; return }
  const tap = getAnalysisTap()
  // The graph is built on the first play: look again shortly.
  if (!tap) { retry = window.setTimeout(attach, 1500); return }
  starting = true
  try {
    hearing = await workletHearing(tap.ctx, tap.node, publish)
  } catch (e) {
    console.warn('[desktop] meter worklet unavailable, measuring on the page', e)
    hearing = analyserHearing(tap.ctx, tap.node, publish)
  } finally {
    starting = false
  }
  if (!listeners.size) detach()
}

function detach(): void {
  window.clearTimeout(retry)
  hearing?.stop()
  hearing = null
  publish(SILENT)
}

/** Hears what the app plays until the returned function is called. */
export function listenToMeter(fn: Listener): () => void {
  listeners.add(fn)
  void attach()
  return () => {
    listeners.delete(fn)
    if (!listeners.size) detach()
  }
}

export function latestMeter(): Meter {
  return latest
}
