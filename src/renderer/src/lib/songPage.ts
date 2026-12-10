import { useStore, IS_FLOAT_WINDOW } from '../store/useStore'
import { sendPlayerCommand } from './windowSync'

/** Opens a catalogue song's page (the `track` view, /track/<id>). A pop-out
 *  window (Song info, the mini player) can't show pages, so it asks the main
 *  window to open it there and brings that window forward. */
export function openSongPage(songId: number): void {
  if (!(songId > 0)) return
  if (IS_FLOAT_WINDOW) {
    sendPlayerCommand('open-song-page', songId)
    ;(window as unknown as { electron?: { focusMainWindow?: () => void } }).electron?.focusMainWindow?.()
    return
  }
  useStore.getState().openSongPage(songId)
}
