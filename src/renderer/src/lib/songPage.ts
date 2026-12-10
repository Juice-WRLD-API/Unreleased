import { useStore } from '../store/useStore'

/** Opens a catalogue song's page (the `track` view, /track/<id>). */
export function openSongPage(songId: number): void {
  if (!(songId > 0)) return
  useStore.getState().openSongPage(songId)
}
