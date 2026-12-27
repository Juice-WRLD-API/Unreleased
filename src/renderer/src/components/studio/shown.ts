// Which part of the timeline is on screen, with room to spare on every side. Clips and bar numbers
// outside it aren't in the page at all: a long session has thousands, and drawing them all again on
// every zoom step held the page up for half a second.
import { useSyncExternalStore } from 'react'
import { HEADER_W } from './ui'

/** Seconds across, pixels down. */
export interface Span { from: number; to: number; top: number; bottom: number }

/** The window moves on in steps this big (px), so scrolling doesn't redraw the lanes on every frame. */
const STEP = 600, DOWN = 240

export class Shown {
  private span: Span
  private readonly told = new Set<() => void>()
  constructor(pps: number) { this.span = { from: 0, to: (window.innerWidth + STEP) / pps, top: 0, bottom: window.innerHeight } }

  readonly get = (): Span => this.span
  readonly watch = (tell: () => void): (() => void) => { this.told.add(tell); return () => { this.told.delete(tell) } }

  /** What `el` shows at this zoom, scrolled to `left`. `keep` leaves what is drawn now in place too: between
   *  asking for a zoom and the zoom itself, both are needed or clips blink. */
  look(el: HTMLElement, pps: number, left = el.scrollLeft, keep = false): void {
    const a = Math.floor(left / STEP) * STEP - STEP, b = Math.ceil((left + el.clientWidth - HEADER_W) / STEP) * STEP + STEP
    let from = a / pps, to = b / pps
    if (keep) { from = Math.min(from, this.span.from); to = Math.max(to, this.span.to) }
    const top = Math.floor(el.scrollTop / DOWN) * DOWN - DOWN, bottom = Math.ceil((el.scrollTop + el.clientHeight) / DOWN) * DOWN + DOWN, was = this.span
    if (from === was.from && to === was.to && top === was.top && bottom === was.bottom) return
    this.span = { from, to, top, bottom }
    for (const tell of [...this.told]) tell()
  }
}

export const useShown = (shown: Shown): Span => useSyncExternalStore(shown.watch, shown.get)
