// Which review a song page should scroll to (a reply notice's). SongRatings
// reads it on mount or, when that page is already open, through the listener.
import { openSongPage } from './songPage'

interface ReviewFocus { songId: number; reviewId: number }

let focus: ReviewFocus | null = null
const listeners = new Set<() => void>()

export function openReview(songId: number, reviewId: number): void {
  focus = { songId, reviewId }
  openSongPage(songId)
  listeners.forEach((l) => l())
}

/** The wanted review on this song. A new object per request, so asking for
 *  the same review twice counts as a change. */
export function reviewFocusFor(songId: number): ReviewFocus | null {
  return focus?.songId === songId ? focus : null
}

export function clearReviewFocus(done: ReviewFocus): void {
  if (focus !== done) return
  focus = null
  listeners.forEach((l) => l())
}

export function subscribeReviewFocus(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
