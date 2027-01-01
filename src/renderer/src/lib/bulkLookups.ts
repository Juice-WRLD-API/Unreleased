import { isRateLimited } from './apiClient'
import { showAppToast } from './appToast'
import { createRequestLimiter } from './requestLimiter'

// Finding the file a session plays takes a few searches, and the server allows
// 120 a minute per network. Exporting or zipping a playlist used to look up
// every session at once: most were refused and left out of the file, and an
// address refused often enough ends up on the API's blocklist. So whole lists
// go a few at a time, and when the server says wait, they all wait.

const AT_ONCE = 3
const MAX_TRIES = 5
const DEFAULT_WAIT_MS = 10_000
const MAX_WAIT_MS = 90_000

const listLookups = createRequestLimiter(AT_ONCE)
let pausedUntil = 0

async function sitOutPause(): Promise<void> {
  for (;;) {
    const left = pausedUntil - Date.now()
    if (left <= 0) return
    await new Promise((resolve) => setTimeout(resolve, left))
  }
}

/** Runs one lookup of a whole list's worth: `Promise.all(tracks.map((t) => lookupInBulk(() => resolveTrackFile(t))))`.
 *  A single song being played doesn't go through here, so it never waits behind a list. */
export function lookupInBulk<T>(task: () => Promise<T>): Promise<T> {
  return listLookups.run(async () => {
    for (let tries = 1; ; tries++) {
      await sitOutPause()
      try {
        return await task()
      } catch (err) {
        if (!isRateLimited(err) || tries >= MAX_TRIES) throw err
        const wait = Math.min(err.retryAfterMs ?? DEFAULT_WAIT_MS, MAX_WAIT_MS)
        // A second over, as the server rounds the seconds it gives.
        pausedUntil = Math.max(pausedUntil, Date.now() + wait + 1000)
        if (wait >= 5000) showAppToast('Finding the session files takes a little longer: the site limits how many can be looked up a minute', { tone: 'info' })
      }
    }
  })
}
