// Runs the mixer on the audio thread for the web player. Input 0 is the original bounce,
// the rest are the lanes in order; the page schedules their audio and this mixes it.
import { BLOCK, MixEngine, type MixSpec } from './mixer'
import { Delay } from './core'

declare const sampleRate: number
declare const currentFrame: number
declare class AudioWorkletProcessor { readonly port: MessagePort; constructor(options?: unknown) }
declare function registerProcessor(name: string, ctor: unknown): void

export type ToMixer =
  | { type: 'spec'; spec: MixSpec }
  /** The frame at which timeline time `from` comes out, and the stretch being looped. */
  | { type: 'play'; frame: number; from: number; loop: { start: number; end: number } | null }
  | { type: 'ab'; to: number; now?: boolean }
  | { type: 'stop' }

/** Frames between two sets of meters: about 30 a second. */
const REPORT = 1600

class StudioMixer extends AudioWorkletProcessor {
  private engine = new MixEngine(sampleRate)
  /** Every lane waits this long, less what its own effects take, so they meet. */
  private lead: number
  private waits: { l: Delay; r: Delay; by: number }[] = []
  private ref = { l: new Delay(), r: new Delay() }
  private a = new Float32Array(BLOCK); private b = new Float32Array(BLOCK)
  private frame = 0; private from = 0; private since = 0
  private live = true
  constructor(options: { processorOptions: { spec: MixSpec; lead: number } }) {
    super()
    this.lead = options.processorOptions.lead
    this.ref.l.init(this.lead + 2); this.ref.r.init(this.lead + 2)
    this.take(options.processorOptions.spec)
    this.engine.clear()
    this.port.onmessage = (e: MessageEvent<ToMixer>) => {
      const m = e.data
      if (m.type === 'spec') this.take(m.spec)
      else if (m.type === 'play') { this.frame = m.frame; this.from = m.from; this.engine.loopStart = m.loop?.start ?? 0; this.engine.loopEnd = m.loop?.end ?? 0 }
      else if (m.type === 'ab') { this.engine.abTo = m.to; if (m.now) this.engine.ab = m.to }
      else this.live = false
    }
  }
  private take(spec: MixSpec): void {
    this.engine.configure(spec)
    this.engine.lanes.forEach((lane, i) => {
      const w = (this.waits[i] ??= (() => { const l = new Delay(), r = new Delay(); l.init(this.lead + 2); r.init(this.lead + 2); return { l, r, by: 0 } })())
      w.by = Math.max(0, this.lead - lane.depth)
    })
  }
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    if (!this.live) return false
    const out = outputs[0], n = out[0].length, e = this.engine
    for (let at = 0; at < n; at += BLOCK) {
      e.lanes.forEach((lane, i) => {
        const w = this.waits[i], input = inputs[i + 1], l = input?.[0], r = input?.[1] ?? l
        for (let k = 0; k < BLOCK; k++) { w.l.push(l ? l[at + k] : 0); w.r.push(r ? r[at + k] : 0); lane.L[k] = w.l.read(1 + w.by); lane.R[k] = w.r.read(1 + w.by) }
      })
      const rl = inputs[0]?.[0], rr = inputs[0]?.[1] ?? rl
      for (let k = 0; k < BLOCK; k++) { this.ref.l.push(rl ? rl[at + k] : 0); this.ref.r.push(rr ? rr[at + k] : 0); e.refL[k] = this.ref.l.read(1 + this.lead); e.refR[k] = this.ref.r.read(1 + this.lead) }
      e.block(this.a, this.b, BLOCK, this.from + (currentFrame + at - this.frame) / sampleRate)
      out[0].set(this.a, at)
      if (out[1]) out[1].set(this.b, at)
    }
    this.since += n
    if (this.since >= REPORT) {
      this.since = 0
      const m = e.meters(), scope = e.scoped()
      this.port.postMessage({ meters: m, scope })
    }
    return true
  }
}
registerProcessor('studio-mixer', StudioMixer)
