import { useLayoutEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'

// A card floating over WRLD (the listening party card, WrldPartyWidget):
// dragged by its header, resized from its bottom-right corner, folded down
// to the header, kept inside the tab. Where it was left is saved as its
// center's share of the tab, so it stays put when the window resizes.
// WrldFmWidget does the same thing inline.

type Point = { x: number; y: number }
type Size = { w: number; h: number }

export interface WrldCardOptions {
  /** The size it starts at, and the smallest it can be dragged to. */
  width: number
  height: number
  minWidth: number
  minHeight: number
  /** Its header's height: all that shows while folded. */
  header: number
  /** How far off the tab's edges it is kept. */
  margin?: number
  /** The saved spot (center as a share of the tab) and size; null for the defaults. */
  place: Point | null
  defaultPlace: Point
  size: Size | null
  collapsed: boolean
  onPlace: (place: Point) => void
  onSize: (size: Size) => void
}

type Handlers = {
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void
  onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => void
  onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => void
  onPointerCancel: (e: ReactPointerEvent<HTMLDivElement>) => void
}

export function useWrldCard(o: WrldCardOptions): {
  layerRef: React.RefObject<HTMLDivElement>
  ready: boolean
  left: number
  top: number
  width: number
  height: number
  moving: boolean
  header: Handlers
  corner: Handlers
} {
  const margin = o.margin ?? 12
  const layerRef = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState({ width: 0, height: 0 })
  const [moving, setMoving] = useState<Point | null>(null)
  const [sizing, setSizing] = useState<Size | null>(null)
  const drag = useRef<{ id: number; from: Point; base: Point } | null>(null)
  const sizeDrag = useRef<{ id: number; from: Point; base: Size; left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    const layer = layerRef.current
    if (!layer) return
    const measure = (): void => setArea({ width: layer.clientWidth, height: layer.clientHeight })
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(layer)
    return () => watch.disconnect()
  }, [])

  const fit = (v: number, min: number, room: number): number => Math.round(Math.min(Math.max(v, min), Math.max(room - margin * 2, o.header)))
  const width = fit(sizing?.w ?? o.size?.w ?? o.width, o.minWidth, area.width)
  const fullHeight = fit(sizing?.h ?? o.size?.h ?? o.height, o.minHeight, area.height)
  const height = o.collapsed ? o.header : fullHeight
  const place = o.place ?? o.defaultPlace
  const center = moving ?? { x: area.width * place.x, y: area.height * place.y }
  const clamp = (v: number, size: number, room: number): number => Math.min(Math.max(v - size / 2, margin), Math.max(room - size - margin, margin))
  // Folded, it keeps its header where the full card's header was.
  const lift = o.collapsed ? (fullHeight - o.header) / 2 : 0
  const left = Math.round(clamp(center.x, width, area.width))
  const top = Math.round(clamp(center.y - lift, height, area.height))

  const endMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    if (moving && area.width && area.height) {
      o.onPlace({ x: (left + width / 2) / area.width, y: (top + height / 2 + lift) / area.height })
    }
    setMoving(null)
  }
  const header: Handlers = {
    onPointerDown: (e) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest('button, input')) return
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { id: e.pointerId, from: { x: e.clientX, y: e.clientY }, base: center }
    },
    onPointerMove: (e) => {
      const d = drag.current
      if (!d || d.id !== e.pointerId) return
      setMoving({ x: d.base.x + e.clientX - d.from.x, y: d.base.y + e.clientY - d.from.y })
    },
    onPointerUp: endMove,
    onPointerCancel: endMove,
  }

  // The top-left stays put and the far corner follows the pointer.
  const endSize = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const d = sizeDrag.current
    if (!d || d.id !== e.pointerId) return
    sizeDrag.current = null
    if (sizing && area.width && area.height) {
      o.onSize(sizing)
      o.onPlace({ x: (left + width / 2) / area.width, y: (top + height / 2) / area.height })
    }
    setSizing(null)
    setMoving(null)
  }
  const corner: Handlers = {
    onPointerDown: (e) => {
      if (e.button !== 0) return
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)
      sizeDrag.current = { id: e.pointerId, from: { x: e.clientX, y: e.clientY }, base: { w: width, h: height }, left, top }
    },
    onPointerMove: (e) => {
      const d = sizeDrag.current
      if (!d || d.id !== e.pointerId) return
      const w = Math.round(Math.min(Math.max(d.base.w + e.clientX - d.from.x, o.minWidth), Math.max(area.width - margin - d.left, o.minWidth)))
      const h = Math.round(Math.min(Math.max(d.base.h + e.clientY - d.from.y, o.minHeight), Math.max(area.height - margin - d.top, o.minHeight)))
      setSizing({ w, h })
      setMoving({ x: d.left + w / 2, y: d.top + h / 2 })
    },
    onPointerUp: endSize,
    onPointerCancel: endSize,
  }

  return { layerRef, ready: area.width > 0, left, top, width, height, moving: !!moving && !sizing, header, corner }
}
