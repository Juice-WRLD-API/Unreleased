// Plays a mix in the browser: the lanes' clips as ordinary buffer sources into one
// AudioWorklet running the mixer (dsp/mixer.worklet.ts). The Windows desktop app plays
// through its native host instead (lib/nativeSession.ts).
import type { MixSpec, StripSpec } from './dsp/mixer'
import type { ToMixer } from './dsp/mixer.worklet'
import type { MeterHub } from './meters'
import { fxLatency } from './dsp/effects'
import workletUrl from './dsp/mixer.worklet.ts?worker&url'

const loaded = new WeakMap<BaseAudioContext, Promise<void>>()
/** Loads the mixer into a context, once. */
export function loadMixer(ctx: BaseAudioContext): Promise<void> {
  let p = loaded.get(ctx)
  if (!p) {
    p = ctx.audioWorklet ? ctx.audioWorklet.addModule(workletUrl) : Promise.reject(new Error('This browser can’t run the mixer'))
    p.catch(() => loaded.delete(ctx))
    loaded.set(ctx, p)
  }
  return p
}

/** Frames the mix's effects hold the sound back, along the longest way through it. */
export function mixLatency(spec: MixSpec, sr: number): number {
  const own = (rack: MixSpec['rack']): number => (rack ?? []).reduce((s, f) => s + fxLatency(f.type, sr), 0)
  const buses = new Map((spec.buses ?? []).map((b) => [b.id, b])), master = own(spec.rack)
  const depth = (s: StripSpec, seen: string[]): number => {
    let most = master
    for (const id of [s.out, ...(s.sends ?? []).map((x) => x.to)]) { const b = id ? buses.get(id) : undefined; if (b && !seen.includes(b.id)) most = Math.max(most, depth(b, [...seen, b.id])) }
    return own(s.rack) + most
  }
  return Math.max(master, ...spec.lanes.map((l) => depth(l, [])))
}

/** Room kept on top of what the mix needs, so an effect can be added without a gap. */
const SPARE = 0.05

export class LiveMix {
  readonly node: AudioWorkletNode
  /** Seconds between a lane's audio going in and the mix of it coming out. */
  readonly lead: number
  readonly reference: GainNode
  private inputs = new Map<string, GainNode>()
  private order: string

  constructor(private ctx: AudioContext, spec: MixSpec, meters: MeterHub) {
    const sr = ctx.sampleRate, lead = Math.round(mixLatency(spec, sr) + SPARE * sr)
    this.lead = lead / sr
    this.node = new AudioWorkletNode(ctx, 'studio-mixer', {
      numberOfInputs: spec.lanes.length + 1, numberOfOutputs: 1, outputChannelCount: [2],
      channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers', processorOptions: { spec, lead },
    })
    this.node.port.onmessage = (e) => meters.push(e.data.meters, e.data.scope)
    this.node.connect(ctx.destination)
    this.reference = ctx.createGain()
    this.reference.connect(this.node, 0, 0)
    spec.lanes.forEach((l, i) => { const g = ctx.createGain(); g.connect(this.node, 0, i + 1); this.inputs.set(l.id, g) })
    this.order = spec.lanes.map((l) => l.id).join()
  }
  /** Where a lane's clips are played into. */
  input(id: string): AudioNode | undefined { return this.inputs.get(id) }
  /** Timeline time `from` goes in at context time `at`, and comes out `lead` later. */
  start(at: number, from: number, loop: { start: number; end: number } | null, ab: number): void {
    this.send({ type: 'ab', to: ab, now: true })
    this.send({ type: 'play', frame: Math.round((at + this.lead) * this.ctx.sampleRate), from, loop })
  }
  /** Takes the new mix, or says false when it can't without starting over. */
  update(spec: MixSpec): boolean {
    if (spec.lanes.map((l) => l.id).join() !== this.order || mixLatency(spec, this.ctx.sampleRate) > this.lead * this.ctx.sampleRate) return false
    this.send({ type: 'spec', spec })
    return true
  }
  compare(to: number): void { this.send({ type: 'ab', to }) }
  private send(m: ToMixer): void { this.node.port.postMessage(m) }
  dispose(): void {
    this.send({ type: 'stop' })
    this.node.port.onmessage = null
    for (const n of [this.node, this.reference, ...this.inputs.values()]) n.disconnect()
  }
}
