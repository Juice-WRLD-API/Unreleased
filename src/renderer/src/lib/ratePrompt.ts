// When the "rate this song" card may show (components/RatePrompt.tsx). The
// counters live in localStorage under keys of their own, so they survive a
// reload but stay on this device.

const LAST_SHOWN_KEY = 'unreleased:ratePrompt:lastShown'
const DISMISSALS_KEY = 'unreleased:ratePrompt:dismissals'
const MUTED_SONGS_KEY = 'unreleased:ratePrompt:mutedSongs'

/** At most one card per this long. */
export const RATE_PROMPT_GAP_MS = 30 * 60 * 1000
/** Share of the song heard before the card may show. */
export const RATE_PROMPT_AT = 0.6
/** The first songs of a session never get a card. */
export const RATE_PROMPT_SKIP_SONGS = 3
/** Dismissals in a row that pause the card for the rest of the day. */
const DISMISSALS_PAUSE = 3
const MUTED_SONGS_MAX = 500

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* storage full or blocked */ }
}

function today(now: number): string {
  const d = new Date(now)
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

/** False while the 30-minute gap or a day's pause after dismissals holds. */
export function ratePromptAllowed(now = Date.now()): boolean {
  const last = Number(localStorage.getItem(LAST_SHOWN_KEY) || 0)
  if (last && now - last < RATE_PROMPT_GAP_MS) return false
  const streak = readJson<{ count: number; day: string }>(DISMISSALS_KEY, { count: 0, day: '' })
  if (streak.count >= DISMISSALS_PAUSE && streak.day === today(now)) return false
  return true
}

export function markRatePromptShown(now = Date.now()): void {
  try { localStorage.setItem(LAST_SHOWN_KEY, String(now)) } catch { /* ignore */ }
}

/** The × button. A new day starts the count again. */
export function noteRatePromptDismissed(now = Date.now()): void {
  const streak = readJson<{ count: number; day: string }>(DISMISSALS_KEY, { count: 0, day: '' })
  const day = today(now)
  writeJson(DISMISSALS_KEY, { count: streak.day === day ? streak.count + 1 : 1, day })
}

/** Rating from the card ends a run of dismissals. */
export function noteRatePromptRated(): void {
  try { localStorage.removeItem(DISMISSALS_KEY) } catch { /* ignore */ }
}

/** "Not this song": never ask about it again. */
export function muteRatePromptForSong(songId: number): void {
  const ids = readJson<number[]>(MUTED_SONGS_KEY, []).filter((id) => id !== songId)
  ids.push(songId)
  writeJson(MUTED_SONGS_KEY, ids.slice(-MUTED_SONGS_MAX))
}

export function isRatePromptMuted(songId: number): boolean {
  return readJson<number[]>(MUTED_SONGS_KEY, []).includes(songId)
}
