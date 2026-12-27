import { useStore, IS_FLOAT_WINDOW } from '../store/useStore'
import { saveTrackerSearch } from './apiTrackerShared'
import { sendPlayerCommand } from './windowSync'
import type { SavedSearch } from './savedSearches'

// Opens the Tracker's Songs tab on a query, from anywhere: the song page's
// beat links, the Beats strip, the terminal. A mounted Tracker hears the
// event; one that isn't mounted reads the saved query when it mounts.

export const TRACKER_SEARCH_EVENT = 'unreleased:tracker-search'

export function openTrackerSearch(query: string): void {
  // A pop-out can't leave its page: the main window opens the Tracker.
  if (IS_FLOAT_WINDOW) {
    sendPlayerCommand('tracker-search', query)
    ;(window as unknown as { electron?: { focusMainWindow?: () => void } }).electron?.focusMainWindow?.()
    return
  }
  saveTrackerSearch(query)
  const s = useStore.getState()
  s.setApiTrackerTab('songs')
  window.dispatchEvent(new CustomEvent<string>(TRACKER_SEARCH_EVENT, { detail: query }))
  s.setActiveView('api-tracker')
}

export const SAVED_SEARCH_EVENT = 'unreleased:saved-search'
let waiting: SavedSearch | null = null

/** The saved search the Tracker was opened for, once. */
export function takeSavedSearch(): SavedSearch | null {
  const s = waiting
  waiting = null
  return s
}

/** Opens the Tracker on a saved search: its words, filters and order. */
export function openSavedSearch(saved: SavedSearch): void {
  if (IS_FLOAT_WINDOW) { openTrackerSearch(saved.query); return }
  const s = useStore.getState()
  s.setApiTrackerTab('songs')
  waiting = saved
  // One that is up takes it now; one that isn't takes it as it mounts.
  window.dispatchEvent(new Event(SAVED_SEARCH_EVENT))
  s.setActiveView('api-tracker')
}

/** `field:"value"`, quoted so the search parser reads it back whole. */
export function fieldToken(field: string, value: string): string {
  if (!value.includes('"')) return `${field}:"${value}"`
  if (!value.includes("'")) return `${field}:'${value}'`
  return `${field}:"${value.replace(/"/g, '')}"`
}
