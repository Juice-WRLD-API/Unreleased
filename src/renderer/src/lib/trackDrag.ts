// Dragging songs out of a list: onto the queue, or onto the row of places
// that comes up while a drag is on (components/TrackDropDock).
import { useEffect, useRef } from 'react'
import { create } from 'zustand'
import type { Track } from '../types'
import { smallCoverUrl } from './juicewrldApi'

const TYPE = 'application/x-unreleased-tracks'

interface TrackDragState {
  /** The songs being dragged, or none. */
  tracks: Track[]
  /** Dragged in a list that can be reordered: the row of places waits until the
   *  pointer is down at the player bar, or it would cover the rows below. */
  waiting: boolean
}
export const useTrackDrag = create<TrackDragState>(() => ({ tracks: [], waiting: false }))

const end = (): void => { if (useTrackDrag.getState().tracks.length) useTrackDrag.setState({ tracks: [], waiting: false }) }

let watching = false
function watchForEnd(): void {
  if (watching) return
  watching = true
  window.addEventListener('dragend', end, true)
  // After the drop's own handlers have read the songs.
  window.addEventListener('drop', () => setTimeout(end, 0), true)
  // The row a drag began on can scroll out of the list, and then no dragend
  // comes. The mouse only moves again once the drag is over.
  window.addEventListener('mousemove', end, true)
  window.addEventListener('dragover', (e) => {
    if (!useTrackDrag.getState().waiting) return
    const dock = document.documentElement
    const bar = parseFloat(getComputedStyle(dock).getPropertyValue('--player-dock')) || 96
    if (e.clientY > window.innerHeight - bar) useTrackDrag.setState({ waiting: false })
  }, true)
}

let selection: (() => Track[]) | null = null
/** A list with a multi-select says what is selected, so dragging one of those songs takes them all. */
export function useDragSelection(get: () => Track[]): void {
  const latest = useRef(get)
  latest.current = get
  useEffect(() => {
    const mine = (): Track[] => latest.current()
    selection = mine
    return () => { if (selection === mine) selection = null }
  }, [])
}

/** What hangs under the pointer: a small card with the cover and the name. */
function dragCard(tracks: Track[]): HTMLElement {
  const card = document.createElement('div')
  card.className = 'track-drag-card'
  const cover = tracks[0].imageUrl && smallCoverUrl(tracks[0].imageUrl)
  if (cover) {
    const img = document.createElement('img')
    img.src = cover
    img.alt = ''
    card.append(img)
  }
  const text = document.createElement('span')
  text.textContent = tracks.length === 1 ? tracks[0].title : `${tracks.length} songs`
  card.append(text)
  document.body.append(card)
  // The browser takes its picture of it right after dragstart.
  setTimeout(() => card.remove(), 0)
  return card
}

/** onDragStart for a song's row. `effect` is copyMove where the list can also be reordered. */
export function startTrackDrag(e: React.DragEvent, track: Track, effect: 'copy' | 'copyMove' = 'copy'): void {
  const picked = selection?.() ?? []
  const tracks = picked.length > 1 && picked.some((t) => t.id === track.id) ? picked : [track]
  watchForEnd()
  // A cover inside the row would otherwise put its own address in there too.
  e.dataTransfer.clearData()
  e.dataTransfer.setData(TYPE, '1')
  e.dataTransfer.setData('text/plain', tracks.map((t) => `${t.artist} - ${t.title}`).join('\n'))
  e.dataTransfer.effectAllowed = effect
  e.dataTransfer.setDragImage(dragCard(tracks), -14, -10)
  // Changing the page inside dragstart itself can end the drag at once.
  setTimeout(() => useTrackDrag.setState({ tracks, waiting: effect === 'copyMove' }), 0)
}

export const isTrackDrag = (e: React.DragEvent): boolean => e.dataTransfer.types.includes(TYPE)
export const draggedTracks = (): Track[] => useTrackDrag.getState().tracks

/** For a row that plays on a click and has nothing else to it: it can be dragged, and reached and walked with the keyboard (lib/rowKeys). */
export function songRowProps(track: Track | null): {
  'data-track-drag': true
  tabIndex: 0
  draggable: boolean
  onDragStart?: (e: React.DragEvent) => void
} {
  return {
    'data-track-drag': true, tabIndex: 0, draggable: !!track,
    ...(track ? { onDragStart: (e: React.DragEvent) => startTrackDrag(e, track) } : {}),
  }
}
