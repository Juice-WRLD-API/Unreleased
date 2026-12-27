import { create } from 'zustand'

// Whether the shortcut sheet (components/ShortcutsSheet) is up. Opened by "?",
// Help → Keyboard shortcuts and the terminal's `open shortcuts`.

interface ShortcutsStore {
  open: boolean
  show: () => void
  hide: () => void
  toggle: () => void
}

export const useShortcutsSheet = create<ShortcutsStore>((set, get) => ({
  open: false,
  show: () => set({ open: true }),
  hide: () => set({ open: false }),
  toggle: () => set({ open: !get().open }),
}))
