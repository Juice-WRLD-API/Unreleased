// Hands work to the Studio view from elsewhere in the app (the song menu, the
// terminal): a session zip to open, or a song to remaster. Its own module so
// callers don't pull the editor's audio code into the main bundle. The request
// is held until the view picks it up, since it's usually made just before
// navigating there.

export type StudioRequest =
  | { kind: 'session'; zipPath: string }
  | { kind: 'remaster'; songId: number; songName?: string }

let pending: StudioRequest | null = null
const listeners = new Set<() => void>()

function hand(req: StudioRequest): void {
  pending = req
  for (const l of listeners) l()
}

export function requestOpenSession(zipPath: string): void {
  hand({ kind: 'session', zipPath })
}

/** Opens Studio's remaster mode on an unsurfaced song (internal id). */
export function requestRemaster(songId: number, songName?: string): void {
  hand({ kind: 'remaster', songId, songName })
}

export function takePendingStudioRequest(): StudioRequest | null {
  const r = pending
  pending = null
  return r
}

export function onOpenSessionRequest(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
