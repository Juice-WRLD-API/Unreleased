// Which songs in the queue Autoplay put there (lib/autoplay.ts), for the queue
// to keep the listener's own ahead of them. Imports nothing, as queueSlice
// reads it. Kept for as long as the window is open.
import type { Track } from '../types'

const added = new Set<string>()

export const isAutoQueued = (track: Pick<Track, 'id'>): boolean => added.has(track.id)

export function markAutoQueued(tracks: readonly Pick<Track, 'id'>[]): void {
  for (const t of tracks) added.add(t.id)
}

/** Where the listener's own songs end: ahead of the run of Autoplay's at the end of the list. */
export function endOfOwnSongs(list: readonly Track[], from = 0): number {
  let at = list.length
  while (at > from && added.has(list[at - 1].id)) at--
  return at
}

/** The queue with `tracks` after the listener's own songs. One that Autoplay
 *  had picked too moves up instead of coming twice, and counts as theirs. */
export function withOwnSongs(
  s: { queue: Track[]; queueIndex: number; queueOriginal: Track[] | null },
  tracks: readonly Track[],
): { queue: Track[]; queueOriginal: Track[] | null } {
  const now = new Set(tracks.map((t) => t.id))
  const put = (list: Track[], from: number): Track[] => {
    const kept = list.filter((t, i) => i < from || !added.has(t.id) || !now.has(t.id))
    const at = endOfOwnSongs(kept, from)
    return [...kept.slice(0, at), ...tracks, ...kept.slice(at)]
  }
  const next = { queue: put(s.queue, s.queueIndex + 1), queueOriginal: s.queueOriginal && put(s.queueOriginal, 0) }
  for (const id of now) added.delete(id)
  return next
}

/** When the player last stopped because the queue had run out. Autoplay still
 *  picking then goes on from there; much later it's a player at rest. */
let ranOutAt = 0
export function queueRanOut(): void { ranOutAt = Date.now() }
export const justRanOut = (): boolean => Date.now() - ranOutAt < 10_000
