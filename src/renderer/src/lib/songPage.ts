import { useStore } from '../store/useStore'

/** Song info is off for now (the user's call, 2026-12-10): the song page
 *  shows all of it. While false, every Song info opening (menus, `open song`,
 *  Grails rows, phones' lists...) opens the song page instead, and the song
 *  menu drops its Song info item. Set it back to true to bring Song info back. */
export const SONG_INFO_ENABLED = false

/** Opens a catalogue song's page (the `track` view, /track/<id>). */
export function openSongPage(songId: number): void {
  if (!(songId > 0)) return
  useStore.getState().openSongPage(songId)
}
