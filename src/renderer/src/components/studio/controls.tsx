// Studio's own controls: a knob, a fader, level meters and a value that can be typed.
// Drag them up and down (Shift for fine steps), scroll on them, or use the arrow keys;
// a double-click puts the default back and a right-click opens what else they can do.
import React, { useEffect, useRef, useState } from 'react'
import type { MeterHub } from '../../lib/studio/meters'
import { faderToGain, gainToFader, showGain } from '../../lib/studio/automation'
import { KEPT, clamp, useFrame } from './ui'

/** Turns a drag, the wheel and the keyboard into a position from 0 to 1. `done` ends a move. */
export function useDial({ value, def, onChange, onDone, steps, travel = 180, axis = 'y' }: {
  value: number; def?: number; onChange: (x: number) => void; onDone?: () => void; steps?: number; travel?: number; axis?: 'x' | 'y'
}): { ref: React.RefObject<HTMLDivElement>; dragging: boolean; handlers: { onPointerDown: (e: React.PointerEvent) => void; onDoubleClick: (e: React.MouseEvent) => void; onKeyDown: (e: React.KeyboardEvent) => void } } {
  const ref = useRef<HTMLDivElement>(null)
  const now = useRef(value)
  now.current = value
  const cb = useRef({ onChange, onDone })
  cb.current = { onChange, onDone }
  const [dragging, setDragging] = useState(false)
  const to = (x: number): void => { const v = clamp(x, 0, 1); if (v !== now.current) { now.current = v; cb.current.onChange(v) } }
  // React's wheel handlers are passive; this one has to keep the page still.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let end: ReturnType<typeof setTimeout> | undefined
    const wheel = (e: WheelEvent): void => {
      if (e.ctrlKey) return
      e.preventDefault()
      e.stopPropagation()
      to(now.current - Math.sign(e.deltaY || e.deltaX) * (steps ? 1 / steps : e.shiftKey ? 0.005 : 0.025))
      clearTimeout(end)
      end = setTimeout(() => cb.current.onDone?.(), 400)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => { el.removeEventListener('wheel', wheel); clearTimeout(end) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [steps])
  return {
    ref, dragging,
    handlers: {
      onPointerDown: (e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.stopPropagation()
        ;(e.currentTarget as HTMLElement).focus({ preventScroll: true })
        let x = now.current, last = axis === 'y' ? e.clientY : e.clientX
        const move = (ev: PointerEvent): void => {
          const at = axis === 'y' ? ev.clientY : ev.clientX
          x = clamp(x + (axis === 'y' ? last - at : at - last) / travel * (ev.shiftKey ? 0.15 : 1), 0, 1)
          last = at
          to(x)
        }
        const up = (): void => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
          window.removeEventListener('pointercancel', up)
          document.body.style.cursor = ''
          setDragging(false)
          cb.current.onDone?.()
        }
        setDragging(true)
        document.body.style.cursor = axis === 'y' ? 'ns-resize' : 'ew-resize'
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', up)
      },
      onDoubleClick: (e) => { e.stopPropagation(); if (def != null) { to(def); cb.current.onDone?.() } },
      onKeyDown: (e) => {
        const step = steps ? 1 / steps : e.shiftKey ? 0.002 : 0.01
        const by = { ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step, PageUp: 0.1, PageDown: -0.1 }[e.key]
        if (by != null) to(now.current + by)
        else if (e.key === 'Home') to(0)
        else if (e.key === 'End') to(1)
        else if ((e.key === 'Delete' || e.key === 'Backspace') && def != null) to(def)
        else return
        e.preventDefault()
        e.stopPropagation()
        cb.current.onDone?.()
      },
    },
  }
}

const ARC = 135
const point = (deg: number, r: number, c: number): string => { const a = (deg - 90) * Math.PI / 180; return `${(c + r * Math.cos(a)).toFixed(2)} ${(c + r * Math.sin(a)).toFixed(2)}` }
function arc(from: number, to: number, r: number, c: number): string {
  const [a, b] = from < to ? [from, to] : [to, from]
  return b - a < 0.5 ? '' : `M${point(a, r, c)} A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${point(b, r, c)}`
}

export function Knob({ value, def, label, text, size = 40, centre = 0, steps, disabled, automated, follow, onChange, onDone, onType, onMenu, title }: {
  /** 0 to 1. */
  value: number; def?: number; label?: string
  /** The value in words. */
  text: string; size?: number
  /** Where the lit arc starts, 0 to 1: the middle for a pan. */
  centre?: number; steps?: number; disabled?: boolean
  automated?: boolean
  /** Where automation has it right now, while playing. */
  follow?: () => number | null
  onChange: (x: number) => void; onDone?: () => void
  /** Takes a typed value; false when it makes no sense. */
  onType?: (text: string) => boolean
  onMenu?: (e: React.MouseEvent) => void
  title?: string
}): JSX.Element {
  const { ref, dragging, handlers } = useDial({ value, def, onChange, onDone, steps })
  const [typing, setTyping] = useState(false)
  const c = size / 2, r = c - 3
  const deg = (x: number): number => -ARC + clamp(x, 0, 1) * ARC * 2
  const lit = useRef<SVGPathElement>(null), hand = useRef<SVGGElement>(null), shown = useRef(value)
  const draw = (x: number): void => {
    if (shown.current === x) return
    shown.current = x
    lit.current?.setAttribute('d', arc(deg(centre), deg(x), r, c))
    hand.current?.setAttribute('transform', `rotate(${deg(x)} ${c} ${c})`)
  }
  useFrame(() => { if (follow) draw(dragging ? value : follow() ?? value) }, [follow, value, dragging])
  shown.current = follow ? shown.current : value
  return (
    <div className={`flex flex-col items-center gap-1 select-none ${disabled ? 'opacity-40 pointer-events-none' : ''}`} style={{ minWidth: size }} onContextMenu={onMenu}>
      <div
        ref={ref} role="slider" tabIndex={0} aria-label={label ?? title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} aria-valuetext={text}
        title={title ?? `${label ? `${label}: ` : ''}${text}`}
        className="relative cursor-ns-resize touch-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        style={{ width: size, height: size }} {...handlers}
      >
        <svg width={size} height={size} className="block overflow-visible">
          <path d={arc(-ARC, ARC, r, c)} fill="none" stroke="var(--fill-strong)" strokeWidth={size > 30 ? 3 : 2.5} strokeLinecap="round" />
          <path ref={lit} d={arc(deg(centre), deg(value), r, c)} fill="none" stroke="rgb(var(--accent-rgb))" strokeWidth={size > 30 ? 3 : 2.5} strokeLinecap="round" />
          <circle cx={c} cy={c} r={r - (size > 30 ? 5 : 3.5)} fill="var(--fill-strong)" />
          <g ref={hand} transform={`rotate(${deg(value)} ${c} ${c})`}>
            <line x1={c} x2={c} y1={size > 30 ? 9.5 : 6.5} y2={c - (size > 30 ? 5 : 3)} stroke="var(--text-primary)" strokeWidth={2} strokeLinecap="round" />
          </g>
        </svg>
        {automated && <span className="absolute -right-0.5 -top-0.5 w-1.5 h-1.5 rounded-full bg-amber-400" title="Automated" />}
      </div>
      {(label || size > 30) && (
        <div className="flex flex-col items-center leading-tight">
          {label && <span className="text-[10.5px] text-text-muted whitespace-nowrap">{label}</span>}
          {typing && onType
            ? <TypeValue text={text} onDone={(v) => { setTyping(false); if (v != null && onType(v)) onDone?.() }} />
            : <button className="text-[11px] tabular-nums text-text-secondary hover:text-text-primary whitespace-nowrap" title={onType ? 'Click to type a value' : undefined} tabIndex={-1} onClick={() => onType && setTyping(true)}>{text}</button>}
        </div>
      )}
    </div>
  )
}

export function TypeValue({ text, onDone, className = 'w-14 h-4 text-center text-[11px]' }: { text: string; onDone: (v: string | null) => void; className?: string }): JSX.Element {
  const [v, setV] = useState(text)
  const left = useRef(false)
  const finish = (x: string | null): void => { if (left.current) return; left.current = true; onDone(x) }
  return (
    <input
      autoFocus value={v} onChange={(e) => setV(e.target.value)} onFocus={(e) => e.currentTarget.select()} onBlur={() => finish(v === text ? null : v)}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') finish(v); else if (e.key === 'Escape') finish(null) }}
      className={`${className} rounded bg-[var(--surface-raised)] tabular-nums text-text-primary outline-none ring-1 ring-accent/60`}
    />
  )
}

/** Reads "-6", "-6 dB" or "+2.5db" as a gain; "-inf" is silence. */
export function readGain(text: string): number | null {
  if (/inf|∞/i.test(text)) return 0
  const m = /-?\+?\d+(?:[.,]\d+)?/.exec(text)
  if (!m) return null
  const db = Number(m[0].replace(',', '.').replace('+', ''))
  return Number.isFinite(db) ? Math.min(2, db <= -60 ? 0 : 10 ** (db / 20)) : null
}

/** Levels in dB to a meter's height: the top 30 dB get most of it. */
export const meterAt = (db: number): number => (db <= -60 ? 0 : db >= 6 ? 1 : db > -30 ? 0.35 + (db + 30) / 36 * 0.65 : (db + 60) / 30 * 0.35)

/** A stereo level meter, drawn on a canvas once a frame while something moves. */
export function LevelMeter({ hub, id, height, width = 10, horizontal = false }: { hub: MeterHub; id: string; height: number; width?: number; horizontal?: boolean }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const was = useRef('')
  useFrame(() => {
    const c = ref.current
    if (!c || c.offsetParent === null) return
    const v = hub.level(id), dpr = window.devicePixelRatio || 1
    const long = horizontal ? width : height, across = horizontal ? height : width
    const a = Math.round(meterAt(v.l) * long * dpr), b = Math.round(meterAt(v.r) * long * dpr), h = v.hold > -60 ? Math.round(meterAt(v.hold) * long * dpr) : 0
    const key = `${a},${b},${h},${v.over},${long},${dpr}`
    if (key === was.current) return
    was.current = key
    const W = Math.round(width * dpr), H = Math.round(height * dpr)
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H }
    const g = c.getContext('2d', KEPT)!
    g.clearRect(0, 0, W, H)
    const L = long * dpr, bar = Math.floor((across * dpr - dpr) / 2)
    const paint = g.createLinearGradient(0, horizontal ? 0 : H, horizontal ? W : 0, 0)
    paint.addColorStop(0, '#22c55e'); paint.addColorStop(meterAt(-12), '#4ade80'); paint.addColorStop(meterAt(-6), '#facc15'); paint.addColorStop(meterAt(-0.5), '#f97316'); paint.addColorStop(1, '#ef4444')
    const box = (at: number, from: number, to: number): void => { if (horizontal) g.fillRect(from, at, to - from, bar); else g.fillRect(at, L - to, bar, to - from) }
    g.fillStyle = 'rgba(127,127,127,0.18)'
    box(0, 0, L); box(bar + dpr, 0, L)
    g.fillStyle = paint
    box(0, 0, a); box(bar + dpr, 0, b)
    if (h) { g.fillStyle = v.over ? '#ef4444' : 'rgba(200,200,200,0.85)'; box(0, Math.max(0, h - 2 * dpr), h); box(bar + dpr, Math.max(0, h - 2 * dpr), h) }
  }, [hub, id, height, width, horizontal])
  return <canvas ref={ref} style={{ width, height }} className="block rounded-[2px]" aria-hidden />
}

const MARKS = [6, 0, -6, -12, -24, -40]

/** A volume fader over its meter. */
export function Fader({ gain, height, hub, id, automated, follow, title, onChange, onDone, onMenu }: {
  gain: number; height: number; hub: MeterHub; id: string; automated?: boolean; follow?: () => number | null; title?: string
  onChange: (g: number) => void; onDone?: () => void; onMenu?: (e: React.MouseEvent) => void
}): JSX.Element {
  const travel = height - 22
  const { ref, dragging, handlers } = useDial({ value: gainToFader(gain), def: gainToFader(1), onChange: (x) => { const g = faderToGain(x); onChange(Math.abs(g - 1) < 0.018 ? 1 : g) }, onDone, travel })
  const cap = useRef<HTMLDivElement>(null)
  const at = (g: number): string => `translateY(${(1 - gainToFader(g)) * travel}px)`
  // 0 dB first, then as many of the others as fit without touching.
  const marks: { m: number; y: number }[] = []
  for (const m of [0, ...MARKS]) { const y = (1 - gainToFader(10 ** (m / 20))) * travel; if (marks.every((o) => Math.abs(o.y - y) >= 10)) marks.push({ m, y }) }
  useFrame(() => { if (follow && cap.current) cap.current.style.transform = at(dragging ? gain : follow() ?? gain) }, [follow, gain, dragging, travel])
  return (
    <div className="relative flex justify-center gap-1.5" style={{ height }} onContextMenu={onMenu}>
      <div className="relative w-5 text-[8.5px] text-text-muted tabular-nums text-right" aria-hidden>
        {marks.map(({ m, y }) => <span key={m} className="absolute right-0 -translate-y-1/2" style={{ top: 11 + y }}>{m > 0 ? `+${m}` : m}</span>)}
      </div>
      <div
        ref={ref} role="slider" tabIndex={0} aria-orientation="vertical" aria-label={title ?? 'Volume'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(gainToFader(gain) * 100)} aria-valuetext={showGain(gain)}
        title={`${title ? `${title}: ` : ''}${showGain(gain)} - double-click for 0 dB`}
        className="group/f relative w-6 cursor-ns-resize touch-none outline-none" style={{ height }} {...handlers}
      >
        <div className="absolute left-1/2 -translate-x-1/2 w-[3px] rounded-full bg-[var(--fill-strong)]" style={{ top: 11, bottom: 11 }} />
        <div className="absolute left-1 right-1 h-px bg-[var(--text-muted)] opacity-50" style={{ top: 11 + (1 - gainToFader(1)) * travel }} />
        <div ref={cap} className="absolute left-0 right-0 top-0 h-[22px] rounded-md bg-[var(--surface-highest,#3a3a3a)] border border-[var(--border)] shadow-md group-focus-visible/f:ring-2 group-focus-visible/f:ring-accent/60" style={{ transform: at(gain) }}>
          <div className={`absolute left-1 right-1 top-1/2 h-0.5 -translate-y-1/2 rounded-full ${automated ? 'bg-amber-400' : 'bg-accent'}`} />
        </div>
      </div>
      <div className="py-[11px]"><LevelMeter hub={hub} id={id} height={height - 22} width={11} /></div>
    </div>
  )
}

/** A small horizontal level: sends, and volumes in tight places. */
export function MiniSlider({ value, def, onChange, onDone, title, automated, centre, className = 'h-1.5' }: { value: number; def?: number; onChange: (x: number) => void; onDone?: () => void; title?: string; automated?: boolean; centre?: number; className?: string }): JSX.Element {
  const [w, setW] = useState(80)
  const { ref, handlers } = useDial({ value, def, onChange, onDone, axis: 'x', travel: w })
  useEffect(() => { if (ref.current) setW(ref.current.clientWidth || 80) }, [ref])
  const from = centre ?? 0, a = Math.min(from, value), b = Math.max(from, value)
  return (
    <div ref={ref} role="slider" tabIndex={0} aria-label={title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} title={title} className="group/m py-1.5 cursor-ew-resize touch-none outline-none" {...handlers}>
      <div className={`relative rounded-full bg-[var(--fill-strong)] ${className} group-focus-visible/m:ring-2 group-focus-visible/m:ring-accent/60`}>
        <div className={`absolute inset-y-0 rounded-full ${automated ? 'bg-amber-400' : 'bg-accent'}`} style={{ left: `${a * 100}%`, width: `${(b - a) * 100}%` }} />
        <div className="absolute top-1/2 w-2.5 h-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-text-primary shadow" style={{ left: `${value * 100}%` }} />
      </div>
    </div>
  )
}
