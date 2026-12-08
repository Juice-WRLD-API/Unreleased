// One viewer for every snippet card, the Home row and the terminal: a list and
// the index being watched. SnippetViewerHost (mounted once in App) shows it in
// MediaLightbox and counts each video it opens. Only the opened video gets a
// <video> element; cards show the server's poster frame.
import { useSyncExternalStore } from 'react'
import type { Snippet } from './snippetsApi'

export interface SnippetViewerState {
  list: Snippet[]
  index: number
}

let state: SnippetViewerState | null = null
const listeners = new Set<() => void>()

function emit(next: SnippetViewerState | null): void {
  state = next
  for (const l of listeners) l()
}

export function openSnippet(list: Snippet[], index = 0): void {
  if (!list.length) return
  emit({ list, index: Math.max(0, Math.min(list.length - 1, index)) })
}

export function moveSnippetViewer(index: number): void {
  if (state) emit({ ...state, index })
}

export function closeSnippetViewer(): void {
  emit(null)
}

// Lists showing snippets (song sections, the pages, the Home row) follow an
// editor's fix made anywhere, the viewer included.
const changeListeners = new Set<(s: Snippet) => void>()

/** Replace a snippet in the viewer and in every list showing it. */
export function publishSnippetChange(s: Snippet): void {
  if (state && state.list.some((x) => x.id === s.id)) emit({ ...state, list: state.list.map((x) => (x.id === s.id ? s : x)) })
  for (const l of changeListeners) l(s)
}

export function onSnippetChange(listener: (s: Snippet) => void): () => void {
  changeListeners.add(listener)
  return () => { changeListeners.delete(listener) }
}

/** `list` with `s` swapped in, or the same array when it isn't there. */
export function withSnippet(list: Snippet[], s: Snippet): Snippet[] {
  return list.some((x) => x.id === s.id) ? list.map((x) => (x.id === s.id ? s : x)) : list
}

export function useSnippetViewer(): SnippetViewerState | null {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l) },
    () => state,
    () => null,
  )
}
