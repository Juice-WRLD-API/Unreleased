// One viewer for every gallery cover (the Covers page, a song's Covers strip,
// the terminal): a list and the index being looked at. CoverViewerHost
// (mounted once in App, and in Song info's pop-out) shows it in MediaLightbox
// with the cover's artist, song and actions. Lists follow a song fix made
// anywhere through publishCoverChange.
import { useSyncExternalStore } from 'react'
import type { GalleryCover } from './coverGalleryApi'

export interface CoverViewerState {
  list: GalleryCover[]
  index: number
}

let state: CoverViewerState | null = null
const listeners = new Set<() => void>()

function emit(next: CoverViewerState | null): void {
  state = next
  for (const l of listeners) l()
}

export function openCover(list: GalleryCover[], index = 0): void {
  if (!list.length) return
  emit({ list, index: Math.max(0, Math.min(list.length - 1, index)) })
}

export function moveCoverViewer(index: number): void {
  if (state) emit({ ...state, index })
}

export function closeCoverViewer(): void {
  emit(null)
}

const changeListeners = new Set<(c: GalleryCover) => void>()

/** Replace a cover in the viewer and in every list showing it. */
export function publishCoverChange(c: GalleryCover): void {
  if (state && state.list.some((x) => x.id === c.id)) emit({ ...state, list: state.list.map((x) => (x.id === c.id ? c : x)) })
  for (const l of changeListeners) l(c)
}

export function onCoverChange(listener: (c: GalleryCover) => void): () => void {
  changeListeners.add(listener)
  return () => { changeListeners.delete(listener) }
}

/** `list` with `c` swapped in, or the same array when it isn't there. */
export function withCover(list: GalleryCover[], c: GalleryCover): GalleryCover[] {
  return list.some((x) => x.id === c.id) ? list.map((x) => (x.id === c.id ? c : x)) : list
}

export function useCoverViewer(): CoverViewerState | null {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l) },
    () => state,
    () => null,
  )
}
