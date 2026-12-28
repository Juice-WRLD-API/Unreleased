// Time for a page that's drawn frame by frame: it stands still until it's stepped on, and then everything on the page
// goes on by just that much - the timers, the frames asked for and every animation - however long the frame takes to
// draw. So a clip never drops a frame, on a slow computer either, and the lyrics' own code runs in it as it is.
// The document's own timeline is stopped by the main process (electron/lyricClip.js), or the animations would run on.

interface Timer { due: number; every: number | null; run: () => void }

const real = { frame: window.requestAnimationFrame.bind(window), now: performance.now.bind(performance), date: Date.now.bind(Date) }

export class ClipClock {
  now = real.now()
  private readonly began = this.now
  private readonly date = real.date()
  private timers = new Map<number, Timer>()
  private frames = new Map<number, FrameRequestCallback>()
  /** How far each animation has been taken. */
  private seen = new WeakMap<Animation, number>()
  // Far from the browser's own, which other code may still hold.
  private id = 1e6

  constructor() {
    performance.now = () => this.now
    Date.now = () => this.date + this.now - this.began
    const timer = (run: TimerHandler, ms: number | undefined, repeats: boolean, args: unknown[]): number => {
      const wait = Math.max(Number(ms) || 0, repeats ? 1 : 0)
      this.timers.set(++this.id, { due: this.now + wait, every: repeats ? wait : null, run: () => { if (typeof run === 'function') run(...args) } })
      return this.id
    }
    const drop = (id: number | undefined): void => { this.timers.delete(Number(id)) }
    Object.assign(window, {
      setTimeout: (run: TimerHandler, ms?: number, ...args: unknown[]) => timer(run, ms, false, args),
      setInterval: (run: TimerHandler, ms?: number, ...args: unknown[]) => timer(run, ms, true, args),
      clearTimeout: drop, clearInterval: drop,
      requestAnimationFrame: (run: FrameRequestCallback) => { this.frames.set(++this.id, run); return this.id },
      cancelAnimationFrame: (id: number) => { this.frames.delete(id) },
    })
    const clock = this, animate = Element.prototype.animate
    Element.prototype.animate = function (...args) {
      const move = animate.apply(this, args)
      clock.seen.set(move, clock.now)
      return move
    }
  }

  /** On by `ms`, and drawn. */
  async step(ms: number): Promise<void> {
    const to = this.now + ms
    await this.runTimers(to, true)
    this.move()
    const frames = [...this.frames.values()]
    this.frames.clear()
    for (const run of frames) run(this.now)
    await painted()
  }

  /** On by `ms` with nothing drawn: the timers alone. */
  async skim(ms: number): Promise<void> {
    await this.runTimers(this.now + ms, false)
  }

  private async runTimers(to: number, moving: boolean): Promise<void> {
    for (;;) {
      let next: [number, Timer] | null = null
      for (const entry of this.timers) if (entry[1].due <= to && (!next || entry[1].due < next[1].due)) next = entry
      if (!next) break
      const [id, timer] = next
      this.now = Math.max(this.now, timer.due)
      if (timer.every == null) this.timers.delete(id)
      else timer.due += timer.every
      // It may ask where something is by now.
      if (moving) this.move()
      try { timer.run() } catch (e) { console.error(e) }
      await null
    }
    this.now = to
  }

  /** Every animation on to now. One not seen before has only just begun. */
  private move(): void {
    for (const a of document.getAnimations()) {
      const from = this.seen.get(a) ?? this.now
      this.seen.set(a, this.now)
      if (a.playState !== 'running' || from >= this.now || a.currentTime == null) continue
      a.currentTime = Number(a.currentTime) + (this.now - from) * a.playbackRate
    }
  }
}

/** Once what's on the page now has been drawn. */
export const painted = (): Promise<void> => new Promise((done) => real.frame(() => real.frame(() => done())))
/** In real time, whatever the page's clock says. */
export const realNow = real.now
