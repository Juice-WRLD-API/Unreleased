import { useStore, IS_FLOAT_WINDOW } from '../store/useStore'
import { sendPlayerCommand } from './windowSync'

/** Song info is off for now (the user's call, 2026-12-10): the song page
 *  shows all of it. While false, every Song info opening (menus, the hotkey,
 *  `open song`, Grails rows...) opens the song page instead, and the menus
 *  drop their Song info item. Set it back to true to bring Song info back. */
export const SONG_INFO_ENABLED = false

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
