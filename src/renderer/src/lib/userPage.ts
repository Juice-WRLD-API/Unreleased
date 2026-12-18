import { useStore, IS_FLOAT_WINDOW } from '../store/useStore'
import { sendPlayerCommand } from './windowSync'

/** Opens someone's public profile (/u/<id>). A pop-out window (the admin
 *  console, Song info) can't show pages, so it asks the main window to open it
 *  there and brings that window forward. */
export function openUserPage(userId: number): void {
  if (!(userId > 0)) return
  if (IS_FLOAT_WINDOW) {
    sendPlayerCommand('open-user-page', userId)
    ;(window as unknown as { electron?: { focusMainWindow?: () => void } }).electron?.focusMainWindow?.()
    return
  }
  useStore.getState().openPublicProfile(userId)
}
