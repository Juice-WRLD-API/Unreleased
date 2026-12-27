import { create } from 'zustand'
import { cleanSaved, MAX_SAVED, NAME_MAX, sameSearch, suggestName, type SavedSearch, type SearchSetup } from '../lib/savedSearches'

// The searches kept on this device, newest first. Discography's bookmark
// button, quick open and the terminal's `searches` all read this.

const KEY = 'unreleased:savedSearches'

const read = (): SavedSearch[] => {
  try { return cleanSaved(JSON.parse(localStorage.getItem(KEY) ?? '[]')) } catch { return [] }
}

interface SavedSearches {
  list: SavedSearch[]
  /** Keeps a search. One that finds the same songs is renamed, not kept twice. Null when the list is full. */
  save: (setup: SearchSetup, name?: string) => SavedSearch | null
  rename: (id: string, name: string) => void
  remove: (id: string) => void
  /** Puts a removed one back where it was. */
  restore: (search: SavedSearch, at: number) => void
}

export const useSavedSearches = create<SavedSearches>((set, get) => {
  const write = (list: SavedSearch[]): void => {
    set({ list })
    try { localStorage.setItem(KEY, JSON.stringify(list)) } catch { /* full or blocked: kept until the app closes */ }
  }
  return {
    list: read(),
    save: (setup, name) => {
      const { list } = get()
      const called = (name?.trim() || suggestName(setup)).slice(0, NAME_MAX)
      const same = list.find((s) => sameSearch(s, setup))
      if (!same && list.length >= MAX_SAVED) return null
      const saved: SavedSearch = { ...setup, query: setup.query.trim(), name: called, id: same?.id ?? `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` }
      write(same ? list.map((s) => (s === same ? saved : s)) : [saved, ...list])
      return saved
    },
    rename: (id, name) => {
      const called = name.trim().slice(0, NAME_MAX)
      if (called) write(get().list.map((s) => (s.id === id ? { ...s, name: called } : s)))
    },
    remove: (id) => write(get().list.filter((s) => s.id !== id)),
    restore: (search, at) => {
      const list = get().list.filter((s) => s.id !== search.id)
      write([...list.slice(0, at), search, ...list.slice(at)])
    },
  }
})

// A pop-out's quick open or terminal can change the list too.
window.addEventListener('storage', (e) => { if (e.key === KEY) useSavedSearches.setState({ list: read() }) })
