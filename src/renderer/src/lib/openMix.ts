// Starts a mix from anywhere without pulling the picking (lib/mixes.ts) into
// launch.
import type { Track } from '../types'

export function openMix(track: Track): void {
  void import('./mixes').then((m) => m.startMix(track))
}
