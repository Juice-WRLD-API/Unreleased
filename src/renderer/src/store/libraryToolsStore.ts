import { create } from 'zustand'

// Which tab of the Library tools dialog (components/LibraryToolsModal) is
// open, if any. Opened from the Tools menu, Home → Tools, the Library's
// Import menu and the terminal (`import spotify`, `library`).
export type LibraryToolsTab = 'spotify' | 'backup' | 'zip'

interface LibraryToolsStore {
  open: LibraryToolsTab | null
  /** A link or CSV handed over by the terminal, read once the tab mounts. */
  pendingSpotify: { url?: string; file?: { name: string; text: string } } | null
  openTools: (tab?: LibraryToolsTab, pendingSpotify?: LibraryToolsStore['pendingSpotify']) => void
  setTab: (tab: LibraryToolsTab) => void
  close: () => void
  takePendingSpotify: () => LibraryToolsStore['pendingSpotify']
}

export const useLibraryTools = create<LibraryToolsStore>((set, get) => ({
  open: null,
  pendingSpotify: null,
  openTools: (tab = 'spotify', pendingSpotify = null) => set({ open: tab, pendingSpotify }),
  setTab: (tab) => set({ open: tab }),
  close: () => set({ open: null, pendingSpotify: null }),
  takePendingSpotify: () => {
    const p = get().pendingSpotify
    if (p) set({ pendingSpotify: null })
    return p
  },
}))
