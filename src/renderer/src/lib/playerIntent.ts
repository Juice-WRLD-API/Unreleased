// Why the player just changed. The store only shows that it moved to another
// song or stopped, not whether the listener did it. A listening party has to
// know: a member's song running out must not be sent on as if they had pressed
// pause (lib/partySync.ts).

/** 'ended': the song ran out. 'failed': the player gave up on a file. */
export type PlayerReason = 'ended' | 'failed'

let reason: PlayerReason | null = null

/** Run a change the player makes by itself. Store subscribers run inside it. */
export function automatically<T>(why: PlayerReason, change: () => T): T {
  const outer = reason
  reason = why
  try { return change() } finally { reason = outer }
}

/** Why the change being made right now happens, or null when the listener made it. */
export function playerReason(): PlayerReason | null {
  return reason
}

const seekWatchers = new Set<() => void>()

/** Called whenever the playing song jumps to another position. */
export function onPlayerSeek(watcher: () => void): () => void {
  seekWatchers.add(watcher)
  return () => { seekWatchers.delete(watcher) }
}

export function notePlayerSeek(): void {
  for (const watcher of seekWatchers) watcher()
}
