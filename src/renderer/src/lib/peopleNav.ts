import { useStore, IS_FLOAT_WINDOW } from '../store/useStore'
import { sendPlayerCommand } from './windowSync'

// Opens a person's page (People, /people/<slug>) from anywhere: credit links
// on song pages and Song info, Collaborations, the stats page, the terminal.
// A pop-out can't leave its page, so the main window opens it (Player's
// 'open-person' command).

export function openPerson(slug: string): void {
  if (IS_FLOAT_WINDOW) {
    sendPlayerCommand('open-person', slug)
    ;(window as unknown as { electron?: { focusMainWindow?: () => void } }).electron?.focusMainWindow?.()
    return
  }
  const s = useStore.getState()
  // Set first: setActiveView copies the slug into the one history entry it
  // pushes. Already on People, the setter pushes /people/<slug> itself.
  s.setPeopleSlug(slug)
  if (s.infoSongId != null) s.setInfoSongId(null)
  s.setActiveView('people')
}

/** The People list (no person open). */
export function openPeopleList(): void {
  const s = useStore.getState()
  s.setPeopleSlug(null)
  s.setActiveView('people')
}
