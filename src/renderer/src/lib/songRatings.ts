import { useSyncExternalStore } from 'react'
import { clearSongRating, getSongReviews, putSongRating, type RatingSummary } from './ratingsApi'
import { showAppToast } from './appToast'

// One live view of each song's rating for every surface (song page, Song info,
// Tracker rows, the song menu, the terminal): the average and count the server
// last told us, plus the caller's own stars. Song payloads carry rating_avg /
// rating_count but /songs/ is cached for minutes, so anything learned here
// wins over the payload. Setting stars is optimistic with rollback, and
// windows (the Song info pop-out) share changes over a BroadcastChannel.

export interface LiveRating {
  avg: number | null
  count: number
  /** Your stars: a number, null for "not rated", undefined for "don't know yet". */
  mine: number | null | undefined
}

const known = new Map<number, LiveRating>()
const listeners = new Set<() => void>()
let version = 0

const channel: BroadcastChannel | null = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('unreleased:ratings') : null
channel?.addEventListener('message', (e: MessageEvent) => {
  const d = e.data as { songId?: number; live?: LiveRating } | null
  if (d && typeof d.songId === 'number' && d.live) store(d.songId, d.live, false)
})

function emit(): void {
  version++
  for (const fn of listeners) fn()
}

function store(songId: number, live: LiveRating, share = true): void {
  known.set(songId, live)
  if (share) channel?.postMessage({ songId, live })
  emit()
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** Records a summary the server sent (any rating read or write). */
export function noteRatingSummary(s: RatingSummary): void {
  store(s.song_id, { avg: s.rating_avg, count: s.rating_count, mine: s.mine ? s.mine.stars : null })
}

/** Forgets the account's own stars, e.g. on sign-out. */
export function forgetMyRatings(): void {
  for (const [id, live] of known) known.set(id, { ...live, mine: undefined })
  emit()
}

export function peekRating(songId: number): LiveRating | undefined {
  return known.get(songId)
}

/** A song's live rating, falling back to the payload's numbers. */
export function useLiveRating(songId: number | null | undefined, fallback?: { rating_avg?: number | null; rating_count?: number }): LiveRating {
  useSyncExternalStore(subscribe, () => version)
  const live = songId != null ? known.get(songId) : undefined
  if (live) return live
  return { avg: fallback?.rating_avg ?? null, count: fallback?.rating_count ?? 0, mine: undefined }
}

function withStars(prev: LiveRating, stars: number | null): LiveRating {
  const mine = prev.mine ?? null
  let sum = (prev.avg ?? 0) * prev.count
  let count = prev.count
  if (mine != null) { sum -= mine; count -= 1 }
  if (stars != null) { sum += stars; count += 1 }
  count = Math.max(0, count)
  return { avg: count ? Math.round((sum / count) * 100) / 100 : null, count, mine: stars }
}

/** Sets your stars at once and sends them; rolls back with a toast on failure.
 *  `review` left out keeps the one there. */
export async function rateSong(
  songId: number, stars: number, review?: string, base?: { rating_avg?: number | null; rating_count?: number },
): Promise<RatingSummary | null> {
  const before = known.get(songId) ?? { avg: base?.rating_avg ?? null, count: base?.rating_count ?? 0, mine: undefined }
  // Without knowing your old stars the count can't be adjusted, so only the
  // stars change until the server answers.
  store(songId, before.mine === undefined ? { ...before, mine: stars } : withStars(before, stars))
  try {
    const saved = await putSongRating(songId, stars, review)
    noteRatingSummary(saved)
    return saved
  } catch (err) {
    store(songId, before)
    showAppToast(err instanceof Error ? err.message : 'Could not save your rating.', { tone: 'error' })
    return null
  }
}

/** Removes your rating at once; rolls back with a toast on failure. */
export async function unrateSong(songId: number): Promise<RatingSummary | null> {
  const before = known.get(songId)
  if (before && before.mine !== undefined) store(songId, withStars(before, null))
  try {
    const saved = await clearSongRating(songId)
    noteRatingSummary(saved)
    return saved
  } catch (err) {
    if (before) store(songId, before)
    showAppToast(err instanceof Error ? err.message : 'Could not remove your rating.', { tone: 'error' })
    return null
  }
}

/** Fetches a song's summary (and your stars) when they aren't known yet. */
export async function loadMyRating(songId: number, signal?: AbortSignal): Promise<LiveRating> {
  const live = known.get(songId)
  if (live && live.mine !== undefined) return live
  const page = await getSongReviews(songId, { pageSize: 1, signal })
  noteRatingSummary(page)
  return known.get(songId) as LiveRating
}
