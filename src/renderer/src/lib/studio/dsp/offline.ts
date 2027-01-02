// Mixes a project straight through, faster than it plays: exports without the Windows
// host, stems, loudness checks and the tests.
import { BLOCK, MixEngine, type Meters, type MixSpec } from './mixer'
import { readClip, type ClipSpec } from './clips'

export interface OfflineJob {
  spec: MixSpec
  /** Each lane's clips, by lane id. */
  clips: Record<string, ClipSpec[]>
  /** Timeline seconds: where it starts and how much of it to mix. */
  from: number
  duration: number
  sampleRate: number
}

export class OfflineMix {
  readonly L: Float32Array
  readonly R: Float32Array
  readonly engine: MixEngine
  loud: number[] = []
  private at: number
  private lanes: ClipSpec[][]
  private a = new Float32Array(BLOCK); private b = new Float32Array(BLOCK)

  constructor(private job: OfflineJob) {
    const n = Math.max(1, Math.ceil(job.duration * job.sampleRate))
    this.L = new Float32Array(n); this.R = new Float32Array(n)
    this.engine = new MixEngine(job.sampleRate)
    this.engine.configure(job.spec)
    this.engine.clear()
    this.lanes = this.engine.lanes.map((l) => job.clips[l.id] ?? [])
    // Run in before the start for as long as the mix looks ahead, in whole blocks.
    this.at = -Math.ceil(this.engine.latency / BLOCK) * BLOCK
  }

  get progress(): number { return Math.max(0, this.at) / this.L.length }

  /** Mixes on for about `ms` milliseconds; true once it's done. */
  run(ms: number): boolean {
    const { sampleRate: sr, from } = this.job, until = performance.now() + ms, total = this.L.length
    for (let k = 0; this.at < total; k++) {
      if ((k & 15) === 15 && performance.now() > until) return false
      const t = from + this.at / sr
      this.engine.lanes.forEach((l, i) => {
        l.L.fill(0); l.R.fill(0)
        for (const c of this.lanes[i]) readClip(c, t + l.depth / sr, BLOCK, sr, l.L, l.R)
      })
      this.engine.block(this.a, this.b, BLOCK, t)
      if (this.at >= 0) {
        const n = Math.min(BLOCK, total - this.at)
        this.L.set(n === BLOCK ? this.a : this.a.subarray(0, n), this.at); this.R.set(n === BLOCK ? this.b : this.b.subarray(0, n), this.at)
      }
      this.at += BLOCK
      if ((k & 1023) === 1023) this.collect()
    }
    this.collect()
    return true
  }

  peaks: Meters['peaks'] = {}
  private collect(): void {
    const m = this.engine.meters()
    this.loud.push(...m.loud)
    for (const [id, [l, r]] of Object.entries(m.peaks)) { const was = this.peaks[id] ?? [0, 0]; this.peaks[id] = [Math.max(was[0], l), Math.max(was[1], r)] }
  }
}

/** Lets the page draw and answer; a timer would wait several milliseconds each time. */
const breath = (): Promise<void> => new Promise((resolve) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { port1.close(); resolve() }; port2.postMessage(0) })

/** The whole job, giving the page a turn every few milliseconds. */
export async function mixOffline(job: OfflineJob, onProgress?: (done: number) => void, signal?: AbortSignal): Promise<OfflineMix> {
  const mix = new OfflineMix(job)
  while (!mix.run(24)) {
    onProgress?.(mix.progress)
    await breath()
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError')
  }
  onProgress?.(1)
  return mix
}
