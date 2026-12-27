// Starts a mix from anywhere without pulling the picking (lib/mixes.ts) into
// launch. A pop-out only mirrors the queue, so it asks the main window.
import type { Track } from '../types'
import { IS_FLOAT_WINDOW } from '../store/useStore'
import { sendPlayerCommand } from './windowSync'

export function openMix(track: Track): void {
  if (IS_FLOAT_WINDOW) { sendPlayerCommand('start-mix', track); return }
  void import('./mixes').then((m) => m.startMix(track))
}
