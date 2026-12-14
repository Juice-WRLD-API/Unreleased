// Whether this window's player only shows and controls what another of the
// account's devices plays (lib/deviceSync.ts). Kept apart from deviceSync so
// Player can ask without importing it back.
import { create } from 'zustand'

/** The other device's player, as far as the controls here need it. */
export interface RemotePlayer {
  /** Seconds into the song right now, by the other device's last report. */
  position: () => number
  duration: () => number
  seek: (seconds: number) => void
  skip: (way: 'next' | 'previous') => void
}

export const useRemotePlayback = create<{ on: boolean }>(() => ({ on: false }))

let player: RemotePlayer | null = null

export function setRemotePlayer(value: RemotePlayer | null): void {
  player = value
}

/** The device being controlled, or null when the sound is made here. */
export function remotePlayer(): RemotePlayer | null {
  return useRemotePlayback.getState().on ? player : null
}

let resumeId: string | null = null

/** Playback moved here: the next load of this track begins at the store's
 *  currentTime instead of the top. */
export function resumeHere(trackId: string | null): void {
  resumeId = trackId
}

export function takeResumeHere(trackId: string): boolean {
  const hit = resumeId === trackId
  resumeId = null
  return hit
}
