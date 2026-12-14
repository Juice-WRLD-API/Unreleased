// Two people can press Next in the same moment. Each client shows its own
// change at once, so without an order both would then take the other's and the
// party would end up split. The server's `at` is that order: while a frame of
// ours is on its way, incoming ones wait for its answer, and only those the
// server took after ours are applied.

const ANSWER_TIMEOUT_MS = 3000

export class PartyLane<T extends { at: number }> {
  private waiting = 0
  private held: T | null = null
  private last = 0
  private timer: ReturnType<typeof setTimeout> | null = null

  /** `apply` takes a frame that counts; `unanswered` runs when the server
   *  never answered one of ours. */
  constructor(private readonly apply: (frame: T) => void, private readonly unanswered: () => void = () => {}) {}

  noteSent(): void {
    this.waiting += 1
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      this.waiting = 0
      this.settle()
      this.unanswered()
    }, ANSWER_TIMEOUT_MS)
  }

  /** The server took our frame at `at` (0: it refused it). */
  noteAnswer(at: number): void {
    this.last = Math.max(this.last, at)
    if (this.waiting > 0) this.waiting -= 1
    if (!this.waiting) this.settle()
  }

  take(frame: T): void {
    if (frame.at < this.last) return
    if (this.waiting) {
      if (!this.held || frame.at >= this.held.at) this.held = frame
      return
    }
    this.last = frame.at
    this.apply(frame)
  }

  /** Nothing of ours is on its way any more (a new connection or party). */
  restart(at = 0): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.waiting = 0
    this.held = null
    this.last = at
  }

  private settle(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    const frame = this.held
    this.held = null
    if (!frame || frame.at <= this.last) return
    this.last = frame.at
    this.apply(frame)
  }
}
