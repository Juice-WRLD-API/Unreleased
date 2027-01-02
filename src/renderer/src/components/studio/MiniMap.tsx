// The whole song at a glance: drag the frame to move along it, its edges to zoom.
import React, { memo, useEffect, useRef, useState } from 'react'
import type { SessionEngine, SmProject, TimelineRow } from '../../lib/sessionMaker'
import { markerColor, sectionsOf } from '../../lib/studio/arrange'
import { KEPT, HEADER_W, clamp, useFrame } from './ui'
import { MAP_H, laneColor } from './shared'

export const MiniMap = memo(function MiniMap({ engine, project, rows, end, pps, scrollRef, onZoom }: {
  engine: SessionEngine; project: SmProject; rows: readonly TimelineRow[]; end: number; pps: number; scrollRef: React.RefObject<HTMLDivElement>
  /** Fits this stretch to the window. */
  onZoom: (from: number, to: number) => void
}): JSX.Element {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), frame = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const o = new ResizeObserver(() => setW(el.clientWidth))
    o.observe(el)
    return () => o.disconnect()
  }, [])
  const span = Math.max(8, end * 1.03), k = w / span
  useEffect(() => {
    const c = canvas.current
    if (!c || !w) return
    const dpr = window.devicePixelRatio || 1, g = c.getContext('2d', KEPT)!
    c.width = Math.round(w * dpr); c.height = Math.round(MAP_H * dpr)
    g.scale(dpr, dpr)
    for (const s of sectionsOf(project, end)) { g.globalAlpha = 0.22; g.fillStyle = markerColor(s.m); g.fillRect(s.from * k, 0, (s.to - s.from) * k - 0.5, MAP_H); g.globalAlpha = 1; g.fillRect(s.from * k, 0, (s.to - s.from) * k - 0.5, 1.5) }
    const lanes = project.tracks.length || 1, h = (MAP_H - 6) / lanes
    project.tracks.forEach((t, i) => {
      g.fillStyle = laneColor(project, i)
      for (const c2 of t.clips) { g.globalAlpha = t.muted || c2.muted ? 0.25 : 0.85; g.fillRect(c2.start * k, 4 + i * h, Math.max(1, c2.length * k), Math.max(1, h - (h > 3 ? 1 : 0))) }
    })
    g.globalAlpha = 1
  }, [project.tracks, project.markers, rows, w, k, end]) // eslint-disable-line react-hooks/exhaustive-deps
  const place = useRef('')
  useFrame(() => {
    const el = scrollRef.current
    if (!el || !frame.current) return
    const from = el.scrollLeft / pps, wide = (el.clientWidth - HEADER_W) / pps, key = `${from}|${wide}|${k}`
    if (key !== place.current) { place.current = key; frame.current.style.transform = `translateX(${from * k}px)`; frame.current.style.width = `${Math.min(w - from * k, Math.max(10, wide * k))}px` }
    if (head.current) head.current.style.transform = `translateX(${engine.position() * k}px)`
  }, [pps, k, w])
  const onDown = (e: React.PointerEvent): void => {
    const el = scrollRef.current
    if (e.button !== 0 || !el || !box.current) return
    e.preventDefault()
    const left = box.current.getBoundingClientRect().left, at = (ev: { clientX: number }): number => (ev.clientX - left) / k
    const from = el.scrollLeft / pps, wide = (el.clientWidth - HEADER_W) / pps, t0 = at(e), edge = 6 / k
    const mode = Math.abs(t0 - from) < edge ? 'l' : Math.abs(t0 - from - wide) < edge ? 'r' : 'move'
    const grab = t0 >= from && t0 <= from + wide ? t0 - from : wide / 2
    const go = (ev: { clientX: number }): void => {
      const t = at(ev)
      if (mode === 'move') el.scrollLeft = Math.max(0, t - grab) * pps
      else if (mode === 'l') onZoom(clamp(t, 0, from + wide - 0.5), from + wide)
      else onZoom(from, Math.max(from + 0.5, t))
    }
    if (mode === 'move') go(e)
    const up = (): void => { window.removeEventListener('pointermove', go); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up) }
    window.addEventListener('pointermove', go); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
  }
  return (
    <div className="shrink-0 px-2 py-1 border-b border-[var(--border)]">
      <div ref={box} className="relative rounded-md overflow-hidden bg-[var(--fill)] cursor-grab active:cursor-grabbing touch-none" style={{ height: MAP_H }} title="The whole song: drag the frame to move along it, its edges to zoom" onPointerDown={onDown}>
        <canvas ref={canvas} className="absolute inset-0 w-full h-full" />
        <div ref={frame} className="absolute left-0 top-0 bottom-0 rounded-md border border-text-primary/60 bg-text-primary/10">
          <div className="absolute -left-1 top-0 bottom-0 w-2 cursor-ew-resize" /><div className="absolute -right-1 top-0 bottom-0 w-2 cursor-ew-resize" />
        </div>
        <div ref={head} className="absolute left-0 top-0 bottom-0 w-px bg-accent" />
      </div>
    </div>
  )
})
