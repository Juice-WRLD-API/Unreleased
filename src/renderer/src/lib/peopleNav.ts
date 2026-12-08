import { useStore } from '../store/useStore'

// Opens a person's page (People, /people/<slug>) from anywhere: credit links
// on song pages and Song info, Collaborations, the stats page, the terminal.

export function openPerson(slug: string): void {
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
