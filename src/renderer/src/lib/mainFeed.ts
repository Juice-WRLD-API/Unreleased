// The song's position and its sound, for a pop-out. Only the main window has the audio, so a pop-out that draws to
// the music (the mini player's lyrics) asks it for them, and passes them on to its own copies of playClock.ts and
// meter.ts. The main window's side is popoutFeed.ts.
import { clockTime, epochNow, type StageClock } from '../desktop/lyrics/scene'
import type { Meter } from '../desktop/light/engine'
import { onFeedMessage, sendFeedMessage } from './windowSync'

/** How often what's wanted is said again. The main window stops telling whoever goes quiet (FEED_LEASE_MS), so a
 *  pop-out that closed, crashed or was put away needs no goodbye, and a main window that reloaded is asked anew. */
export const FEED_ASK_MS = 4000
export const FEED_LEASE_MS = 10000

type ClockListener = (clock: StageClock) => void
type MeterListener = (meter: Meter) => void

const clockListeners = new Set<ClockListener>()
const meterListeners = new Set<MeterListener>()
let clock: StageClock | null = null
let asking = 0
let hooked = false

/** The same course as the one already followed: told again, not changed. */
function sameCourse(a: StageClock, b: StageClock): boolean {
  return a.running === b.running && (a.rate ?? 1) === (b.rate ?? 1) && Math.abs(clockTime(a) - clockTime(b)) < 0.05
}

function ask(): void {
  sendFeedMessage({ type: 'listen', clock: clockListeners.size > 0, meter: meterListeners.size > 0 })
}

function onVisible(): void {
  // Its timers hardly ran while it was out of sight, so the main window may have stopped.
  if (document.visibilityState === 'visible' && asking) ask()
}

function wantsChanged(): void {
  if (!hooked) {
    hooked = true
    onFeedMessage((msg) => {
      if (msg.type === 'clock') {
        // Each window's own clock runs a little differently, so the moment comes as the PC's time of day.
        const at = epochNow() - Math.max(0, Date.now() - msg.wall) / 1000
        const next: StageClock = { seconds: msg.seconds, at, running: msg.running, rate: msg.rate }
        if (clock && sameCourse(clock, next)) return
        clock = next
        for (const fn of clockListeners) fn(next)
      } else if (msg.type === 'meter') {
        for (const fn of meterListeners) fn(msg.meter)
      }
    })
    document.addEventListener('visibilitychange', onVisible)
  }
  const wanted = clockListeners.size > 0 || meterListeners.size > 0
  if (!clockListeners.size) clock = null
  ask()
  if (wanted && !asking) asking = window.setInterval(ask, FEED_ASK_MS)
  else if (!wanted && asking) { window.clearInterval(asking); asking = 0 }
}

/** The main window's clock, told again whenever it changes course, until the returned function is called. */
export function watchMainClock(fn: ClockListener): () => void {
  clockListeners.add(fn)
  if (clock) fn(clock)
  if (clockListeners.size === 1) wantsChanged()
  return () => {
    if (clockListeners.delete(fn) && !clockListeners.size) wantsChanged()
  }
}

/** What the main window's meter hears, until the returned function is called. */
export function hearMainMeter(fn: MeterListener): () => void {
  meterListeners.add(fn)
  if (meterListeners.size === 1) wantsChanged()
  return () => {
    if (meterListeners.delete(fn) && !meterListeners.size) wantsChanged()
  }
}

/** Where the main window's song is, in seconds; null while nothing here follows it. */
export function mainSeconds(): number | null {
  return clock ? clockTime(clock) : null
}
