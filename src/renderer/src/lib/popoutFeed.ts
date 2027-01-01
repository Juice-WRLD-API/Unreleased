// The main window's side of mainFeed.ts: while a pop-out asks for them, where the song is and what the meter hears.
import { watchPlayClock } from '../desktop/playClock'
import { listenToMeter } from '../desktop/meter'
import { onFeedMessage, sendFeedMessage, type FeedMessage } from './windowSync'
import { FEED_LEASE_MS } from './mainFeed'

/** At most this often is the meter passed on. */
const METER_MS = 16

export function initPopoutFeed(): void {
  let stopClock: (() => void) | null = null
  let stopMeter: (() => void) | null = null
  let told: FeedMessage | null = null
  let lease = 0

  const give = (wantsClock: boolean, wantsMeter: boolean): void => {
    if (wantsClock && !stopClock) {
      stopClock = watchPlayClock((clock) => {
        told = { type: 'clock', seconds: clock.seconds, wall: Date.now(), running: clock.running, rate: clock.rate ?? 1 }
        sendFeedMessage(told)
      })
    } else if (wantsClock && told) {
      // For a pop-out that came back while this one still had it down as listening.
      sendFeedMessage(told)
    } else if (!wantsClock && stopClock) {
      stopClock()
      stopClock = told = null
    }
    if (wantsMeter && !stopMeter) {
      let at = 0
      stopMeter = listenToMeter((meter) => {
        const now = performance.now()
        if (now - at < METER_MS) return
        at = now
        sendFeedMessage({ type: 'meter', meter })
      })
    } else if (!wantsMeter && stopMeter) {
      stopMeter()
      stopMeter = null
    }
  }

  onFeedMessage((msg) => {
    if (msg.type !== 'listen') return
    window.clearTimeout(lease)
    give(msg.clock, msg.meter)
    if (msg.clock || msg.meter) lease = window.setTimeout(() => give(false, false), FEED_LEASE_MS)
  })
}
