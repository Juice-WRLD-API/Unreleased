import { create } from 'zustand'

// Whether quick open (components/QuickOpen) is up, and what it opens with.
// Opened by Ctrl+K, Edit → Quick open… and the terminal's `open quick`.

interface QuickOpenStore {
  open: boolean
  query: string
  show: (query?: string) => void
  hide: () => void
  toggle: () => void
}

export const useQuickOpen = create<QuickOpenStore>((set, get) => ({
  open: false,
  query: '',
  show: (query = '') => set({ open: true, query }),
  hide: () => set({ open: false }),
  toggle: () => { if (get().open) get().hide(); else get().show() },
}))
