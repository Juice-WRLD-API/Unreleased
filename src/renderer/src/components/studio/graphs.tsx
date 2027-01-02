// What an effect is doing, drawn: the EQ's curve over the sound's spectrum, how much a
// compressor turns down, the notes Tune hears and sings, an echo's repeats.
import React, { useMemo, useRef, useState } from 'react'
import type { SessionEngine } from '../../lib/sessionMaker'
import { Biquad, HISHELF, HP, LOSHELF, LP, NOTE_BEATS, PEAK } from '../../lib/studio/dsp/core'
import { driveCurve } from '../../lib/studio/dsp/effects'
import { fxDef, fromKnob, NOTE_NAMES, paramOf, scaleMask, showValue, toKnob, type SmEffect } from '../../lib/studio/effects'
import { filterDb, Spectrum } from '../../lib/studio/spectrum'
import { clamp, useFrame } from './ui'
import { BANDS, type Band } from './shared'

export interface GraphProps {
  fx: SmEffect
  engine: SessionEngine
  bpm: number
  /** Settings as they'd be heard now, automation included. */
  value: (id: string) => number
  set: (patch: Record<string, number>) => void
  done: () => void
  /** The EQ band whose knobs show, and choosing another. */
  band?: number
  onBand?: (i: number) => void
}

interface Ink { accent: string; soft: string; text: string; muted: string; line: string }
const inks = new WeakMap<Element, { at: number; ink: Ink }>()
/** The theme's colours, for a canvas. Looked up again every second. */
function inkOf(el: Element): Ink {
  const have = inks.get(el), now = performance.now()
  if (have && now - have.at < 1000) return have.ink
  const s = getComputedStyle(el), rgb = s.getPropertyValue('--accent-rgb').trim() || '29 185 84', c = rgb.split(/[\s,]+/).join(',')
  const ink = { accent: `rgb(${c})`, soft: `rgba(${c},0.18)`, text: s.getPropertyValue('--text-primary').trim() || '#fff', muted: s.getPropertyValue('--text-muted').trim() || '#888', line: 'rgba(128,128,128,0.16)' }
  inks.set(el, { at: now, ink })
  return ink
}

/** A canvas as wide as its box, redrawn every frame it's on screen. */
function Plot({ height, draw, className = '', children, ...rest }: { height: number; draw: (g: CanvasRenderingContext2D, w: number, h: number, ink: Ink, dt: number) => void; className?: string; children?: React.ReactNode } & Omit<React.HTMLAttributes<HTMLDivElement>, 'draw'>): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null), last = useRef(performance.now())
  useFrame(() => {
    const c = ref.current
    if (!c || c.offsetParent === null && !c.isConnected) return
    const w = c.clientWidth, dpr = window.devicePixelRatio || 1, now = performance.now(), dt = Math.min(0.1, (now - last.current) / 1000)
    last.current = now
    if (!w) return
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(height * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(height * dpr) }
    const g = c.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, w, height)
    draw(g, w, height, inkOf(c), dt)
  }, [height])
  return (
    <div className={`relative overflow-hidden rounded-xl bg-[var(--fill)] ${className}`} style={{ height }} {...rest}>
      <canvas ref={ref} className="absolute inset-0 w-full h-full" aria-hidden />
      {children}
    </div>
  )
}

// ─── Spectrum and EQ ─────────────────────────────────────────────────────────

const xOf = (hz: number, w: number): number => Math.log(hz / 20) / Math.log(1000) * w
const hzAt = (x: number, w: number): number => 20 * 1000 ** clamp(x / w, 0, 1)
const HZ_LINES = [50, 100, 200, 500, 1000, 2000, 5000, 10000]

function useSpectra(engine: SessionEngine, id: string): (dt: number) => { before: Float32Array; after: Float32Array } {
  const s = useMemo(() => ({ a: new Spectrum(160), b: new Spectrum(160), last: null as Float32Array | null }), [])
  return (dt) => {
    const scope = engine.meters.scope, mine = scope?.id === id && engine.playing ? scope : null
    if (!mine || mine.in !== s.last) {
      s.a.feed(mine?.in ?? null, 48000, dt); s.b.feed(mine?.out ?? null, 48000, dt)
      s.last = mine?.in ?? null
    }
    return { before: s.a.db, after: s.b.db }
  }
}

const specY = (db: number, h: number): number => h - clamp((db + 78) / 78, 0, 1) * h

function drawSpectrum(g: CanvasRenderingContext2D, db: Float32Array, w: number, h: number, fill: string | null, stroke: string | null): void {
  g.beginPath()
  g.moveTo(0, h)
  for (let i = 0; i < db.length; i++) g.lineTo((i + 0.5) / db.length * w, specY(db[i], h))
  g.lineTo(w, h)
  if (fill) { g.fillStyle = fill; g.fill() }
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1; g.stroke() }
}

function hzGrid(g: CanvasRenderingContext2D, w: number, h: number, ink: Ink): void {
  g.strokeStyle = ink.line; g.fillStyle = ink.muted; g.lineWidth = 1; g.font = '9.5px system-ui'
  for (const f of HZ_LINES) {
    const x = Math.round(xOf(f, w)) + 0.5
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke()
    g.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x + 3, h - 4)
  }
}

/** Before (grey) and after (accent). */
export function SpectrumGraph({ fx, engine }: GraphProps): JSX.Element {
  const spectra = useSpectra(engine, fx.id)
  return <Plot height={132} draw={(g, w, h, ink, dt) => {
    hzGrid(g, w, h, ink)
    const { before, after } = spectra(dt)
    drawSpectrum(g, before, w, h, 'rgba(140,140,140,0.22)', null)
    drawSpectrum(g, after, w, h, ink.soft, ink.accent)
  }} />
}

/** A cut's shape: closed on one side. */
export const CutIcon = ({ high, size = 12 }: { high?: boolean; size?: number }): JSX.Element => <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" style={high ? { transform: 'scaleX(-1)' } : undefined}><path d="M1.5 10 C3 10 3.5 3 6 3 H10.5" /></svg>

const EQ_H = 210, SPAN = 18
const gainY = (db: number): number => EQ_H / 2 - db / SPAN * (EQ_H / 2 - 12)

/** The EQ's curve with a handle for each band: drag for frequency and gain, scroll for width. */
export function EqGraph({ fx, engine, value, set, done, band, onBand }: GraphProps): JSX.Element {
  const spectra = useSpectra(engine, fx.id), def = fxDef('eq')!
  const box = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const f = useMemo(() => Array.from({ length: 9 }, () => new Biquad()), [])
  const q = (id: string): NonNullable<ReturnType<typeof paramOf>> => paramOf(def, id)!
  const inRange = (id: string, v: number): number => clamp(v, q(id).min, q(id).max)
  const curve = (hz: number): number => {
    let sum = value('out')
    for (const b of f) sum += filterDb(b, hz, 48000)
    return sum
  }
  const tune = (): void => {
    const sr = 48000, steep = value('slope') > 0
    f.forEach((b) => b.set(PEAK, 1000, 1, 0, sr))
    if (value('lowCut') > 0) { f[0].set(HP, value('lowCutHz'), steep ? 0.5412 : 0.7071, 0, sr); if (steep) f[1].set(HP, value('lowCutHz'), 1.3066, 0, sr) }
    f[2].set(LOSHELF, value('lowHz'), 0.7071, value('low'), sr)
    for (const [i, k] of ['a', 'b', 'c'].entries()) f[3 + i].set(PEAK, value(`${k}Hz`), value(`${k}Q`), value(k), sr)
    f[6].set(HISHELF, value('highHz'), 0.7071, value('high'), sr)
    if (value('highCut') > 0) { f[7].set(LP, value('highCutHz'), 0.5412, 0, sr); f[8].set(LP, value('highCutHz'), 1.3066, 0, sr) }
  }
  const active = (b: Band): boolean => (b.on ? value(b.on) > 0 : value(b.gain!) !== 0)
  const grab = (i: number, e: React.PointerEvent): void => {
    if (e.button !== 0) return
    e.preventDefault(); e.stopPropagation()
    onBand?.(i)
    const b = BANDS[i], r = box.current!.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, hz0 = value(b.hz), g0 = b.gain ? value(b.gain) : 0
    let moved = false
    const move = (ev: PointerEvent): void => {
      const fine = ev.shiftKey ? 0.2 : 1
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return
      moved = true
      const hz = inRange(b.hz, hzAt(xOf(hz0, r.width) + (ev.clientX - x0) * fine, r.width))
      const gain = b.gain ? inRange(b.gain, Math.round((g0 - (ev.clientY - y0) * fine / (EQ_H / 2 - 12) * SPAN) * 10) / 10) : 0
      set({ [b.hz]: Math.round(hz * 10) / 10, ...(b.gain ? { [b.gain]: Math.abs(gain) < 0.25 ? 0 : gain } : { [b.on!]: 1 }) })
    }
    const up = (): void => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); setHover(null); if (moved) done() }
    setHover(i)
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  const flip = (i: number): void => { const b = BANDS[i]; set(b.on ? { [b.on]: value(b.on) > 0 ? 0 : 1 } : { [b.gain!]: 0 }); done() }
  const [w, setW] = useState(520)
  return (
    <div ref={box}>
      <Plot
        height={EQ_H}
        draw={(g, width, h, ink, dt) => {
          if (width !== w) setW(width)
          hzGrid(g, width, h, ink)
          g.fillStyle = ink.muted
          for (const d of [-12, -6, 0, 6, 12]) { const y = Math.round(gainY(d)) + 0.5; g.strokeStyle = d ? ink.line : 'rgba(128,128,128,0.35)'; g.beginPath(); g.moveTo(0, y); g.lineTo(width, y); g.stroke(); if (d) g.fillText(`${d > 0 ? '+' : ''}${d}`, 4, y - 3) }
          const { before, after } = spectra(dt)
          drawSpectrum(g, before, width, h, 'rgba(140,140,140,0.16)', null)
          drawSpectrum(g, after, width, h, null, 'rgba(160,160,160,0.45)')
          tune()
          g.beginPath()
          for (let x = 0; x <= width; x += 2) { const y = gainY(clamp(curve(hzAt(x, width)), -40, 24)); if (x) g.lineTo(x, y); else g.moveTo(x, y) }
          g.strokeStyle = fx.off ? ink.muted : ink.accent; g.lineWidth = 2; g.stroke()
          g.lineTo(width, gainY(0)); g.lineTo(0, gainY(0)); g.closePath(); g.fillStyle = ink.soft; g.fill()
        }}
        onDoubleClick={(e) => {
          // Double-click on empty space takes the nearest band that isn't in use.
          const r = e.currentTarget.getBoundingClientRect(), hz = hzAt(e.clientX - r.left, r.width), gain = Math.round((EQ_H / 2 - (e.clientY - r.top)) / (EQ_H / 2 - 12) * SPAN * 10) / 10
          const free = BANDS.filter((b) => b.q && !active(b) && hz >= q(b.hz).min && hz <= q(b.hz).max).sort((a, b) => Math.abs(Math.log(value(a.hz) / hz)) - Math.abs(Math.log(value(b.hz) / hz)))[0]
          if (free) { set({ [free.hz]: Math.round(hz), [free.gain!]: inRange(free.gain!, gain) }); done() }
        }}
      >
        {BANDS.map((b, i) => {
          const hz = value(b.hz), y = b.gain ? gainY(value(b.gain)) : gainY(0), on = active(b)
          return (
            <button
              key={b.name} aria-label={`${b.name} at ${showValue(q(b.hz), hz)}`}
              className={`absolute -translate-x-1/2 -translate-y-1/2 w-[22px] h-[22px] rounded-full flex items-center justify-center text-[10px] font-bold cursor-grab active:cursor-grabbing touch-none outline-none focus-visible:ring-2 focus-visible:ring-accent/60 transition-colors ${band === i ? 'ring-2 ring-white/70' : ''} ${on ? 'bg-accent text-white shadow' : 'bg-[var(--surface-highest)] text-text-muted hover:text-text-primary border border-[var(--border)]'}`}
              style={{ left: clamp(xOf(hz, w), 11, w - 11), top: clamp(y, 11, EQ_H - 11) }}
              onPointerDown={(e) => grab(i, e)} onPointerEnter={() => setHover(i)} onPointerLeave={(e) => { if (!e.buttons) setHover(null) }}
              onDoubleClick={(e) => { e.stopPropagation(); flip(i) }}
              onWheel={(e) => { if (b.q) { const p = q(b.q); set({ [b.q]: fromKnob(p, toKnob(p, value(b.q)) - Math.sign(e.deltaY) * 0.04) }) } }}
              data-native-wheel
            >{b.on ? <CutIcon high={i === 6} /> : i}</button>
          )
        })}
        {hover != null && (
          <div className="absolute top-2 right-2 px-2 py-1 rounded-lg bg-black/60 text-[11px] text-white tabular-nums pointer-events-none">
            {BANDS[hover].name} · {showValue(q(BANDS[hover].hz), value(BANDS[hover].hz))}{BANDS[hover].gain ? ` · ${showValue(q(BANDS[hover].gain!), value(BANDS[hover].gain!))}` : value(BANDS[hover].on!) > 0 ? '' : ' · off'}{BANDS[hover].q ? ` · width ${showValue(q(BANDS[hover].q!), value(BANDS[hover].q!))}` : ''}
          </div>
        )}
      </Plot>
    </div>
  )
}

// ─── Level ───────────────────────────────────────────────────────────────────

const FLOOR = -66
/** The level going in, and how much is taken off, over the last few seconds. The line is the threshold. */
export function ReductionGraph({ fx, engine, value, set, done }: GraphProps): JSX.Element {
  const hist = useMemo(() => ({ lvl: new Float32Array(260).fill(-100), red: new Float32Array(260), at: 0, t: 0 }), [])
  const line = fx.type === 'limiter' ? 'ceiling' : 'threshold', H = 132
  const y = (db: number): number => 6 + clamp(db / FLOOR, 0, 1) * (H - 12)
  const drag = (e: React.PointerEvent): void => {
    if (e.button !== 0) return
    e.preventDefault()
    const p = paramOf(fxDef(fx.type)!, line)!, y0 = e.clientY, v0 = value(line)
    const move = (ev: PointerEvent): void => set({ [line]: Math.round(clamp(v0 + (ev.clientY - y0) / (H - 12) * FLOOR, p.min, p.max) * 10) / 10 })
    const up = (): void => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); done() }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  return (
    <Plot height={H} draw={(g, w, h, ink, dt) => {
      hist.t += dt
      while (hist.t > 1 / 60) {
        hist.t -= 1 / 60
        const s = engine.meters.scope
        let top = 0
        if (engine.playing && s?.id === fx.id) for (let i = s.in.length - 900; i < s.in.length; i++) top = Math.max(top, Math.abs(s.in[i]))
        hist.lvl[hist.at] = top > 1e-5 ? 20 * Math.log10(top) : -100
        hist.red[hist.at] = engine.playing ? engine.meters.effect(fx.id)[0] : 0
        hist.at = (hist.at + 1) % hist.lvl.length
      }
      g.strokeStyle = ink.line; g.fillStyle = ink.muted; g.font = '9.5px system-ui'
      for (const d of [-12, -24, -36, -48]) { const yy = Math.round(y(d)) + 0.5; g.beginPath(); g.moveTo(0, yy); g.lineTo(w, yy); g.stroke(); g.fillText(`${d}`, 4, yy - 3) }
      const n = hist.lvl.length, at = (i: number): number => (hist.at + i) % n
      g.beginPath(); g.moveTo(0, h)
      for (let i = 0; i < n; i++) g.lineTo(i / (n - 1) * w, y(hist.lvl[at(i)]))
      g.lineTo(w, h); g.fillStyle = 'rgba(150,150,150,0.28)'; g.fill()
      g.beginPath(); g.moveTo(0, 0)
      for (let i = 0; i < n; i++) g.lineTo(i / (n - 1) * w, clamp(-hist.red[at(i)], 0, 40) / 30 * (h - 12))
      g.lineTo(w, 0); g.closePath(); g.fillStyle = ink.soft; g.fill(); g.strokeStyle = ink.accent; g.lineWidth = 1.5; g.stroke()
      const now = -hist.red[at(n - 1)]
      g.fillStyle = ink.text; g.font = '600 11px system-ui'; g.textAlign = 'right'; g.fillText(now > 0.05 ? `-${now.toFixed(1)} dB` : '0 dB', w - 8, h - 8); g.textAlign = 'left'
    }}>
      <div className="absolute left-0 right-0 h-3 -translate-y-1/2 cursor-ns-resize flex items-center touch-none" style={{ top: y(value(line)) }} onPointerDown={drag} title={`${line === 'ceiling' ? 'Ceiling' : 'Threshold'}: drag it`}>
        <div className="w-full border-t border-dashed border-amber-400/80" />
      </div>
    </Plot>
  )
}

// ─── Notes ───────────────────────────────────────────────────────────────────

const BLACK = [1, 3, 6, 8, 10]

/** One octave of keys; the lit ones are the notes the effect may use. */
export function NoteKeys({ value, set, done, hub, id }: Pick<GraphProps, 'value' | 'set' | 'done'> & { hub: SessionEngine['meters']; id: string }): JSX.Element {
  const all = scaleMask(value('key'), value('scale')), mask = all & ~value('skip')
  const live = useRef<(HTMLButtonElement | null)[]>([]), was = useRef(-1)
  useFrame(() => {
    const note = hub.effect(id)[0], k = note > 0 ? ((Math.round(note) % 12) + 12) % 12 : -1
    if (k === was.current) return
    if (was.current >= 0) live.current[was.current]?.removeAttribute('data-sung')
    if (k >= 0) live.current[k]?.setAttribute('data-sung', '')
    was.current = k
  }, [hub, id])
  return (
    <div className="flex gap-1" role="group" aria-label="Notes it may use">
      {NOTE_NAMES.map((n, i) => {
        const inKey = !!(all >> i & 1), on = !!(mask >> i & 1)
        return (
          <button
            key={n} ref={(el) => { live.current[i] = el }} disabled={!inKey} aria-pressed={on}
            title={inKey ? `${n}: click to ${on ? 'leave it out' : 'use it'}` : `${n} isn’t in this scale`}
            onClick={() => { set({ skip: value('skip') ^ (1 << i) }); done() }}
            className={`flex-1 h-9 rounded-lg text-[11px] font-medium transition-colors data-[sung]:ring-2 data-[sung]:ring-amber-400 ${on ? 'bg-accent text-white' : inKey ? 'bg-[var(--fill-strong)] text-text-muted line-through' : BLACK.includes(i) ? 'bg-black/30 text-text-muted/50' : 'bg-[var(--fill)] text-text-muted/60'}`}
          >{n}</button>
        )
      })}
    </div>
  )
}

/** Notes over the last few seconds: sung in grey, tuned in the accent. */
export function NoteGraph({ fx, engine, value, set, done }: GraphProps): JSX.Element {
  const hist = useMemo(() => ({ a: new Float32Array(300), b: new Float32Array(300), at: 0, t: 0, mid: 60 }), [])
  return (
    <div className="space-y-2">
      <Plot height={150} draw={(g, w, h, ink, dt) => {
        hist.t += dt
        const [sung, out] = engine.playing ? engine.meters.effect(fx.id) : [0, 0]
        while (hist.t > 1 / 60) { hist.t -= 1 / 60; hist.a[hist.at] = sung; hist.b[hist.at] = out; hist.at = (hist.at + 1) % 300 }
        let sum = 0, count = 0
        for (const v of hist.a) if (v > 0) { sum += v; count++ }
        if (count) hist.mid += (sum / count - hist.mid) * Math.min(1, dt * 3)
        const span = 7.5, y = (n: number): number => h / 2 - (n - hist.mid) / span * h / 2
        const mask = scaleMask(value('key'), value('scale'), value('skip'))
        g.font = '9.5px system-ui'
        for (let n = Math.floor(hist.mid - span); n <= hist.mid + span; n++) {
          const k = ((n % 12) + 12) % 12, yy = y(n), row = h / (span * 2)
          if (mask >> k & 1) { g.fillStyle = 'rgba(140,140,140,0.12)'; g.fillRect(0, yy - row / 2 + 0.5, w, row - 1); g.fillStyle = ink.muted; g.fillText(`${NOTE_NAMES[k]}${Math.floor(n / 12) - 1}`, 4, yy + 3) }
        }
        for (const [d, color, width] of [[hist.a, 'rgba(160,160,160,0.8)', 1.5], [hist.b, ink.accent, 2.5]] as const) {
          g.beginPath(); g.strokeStyle = color; g.lineWidth = width; g.lineJoin = 'round'
          let on = false
          for (let i = 0; i < 300; i++) { const v = d[(hist.at + i) % 300]; if (v <= 0) { on = false; continue } const x = 30 + i / 299 * (w - 34); if (on) g.lineTo(x, y(v)); else g.moveTo(x, y(v)); on = true }
          g.stroke()
        }
        if (!count) { g.fillStyle = ink.muted; g.font = '12px system-ui'; g.textAlign = 'center'; g.fillText(engine.playing ? 'Listening for a voice…' : 'Press play to see the notes', w / 2, h / 2 + 4); g.textAlign = 'left' }
      }} />
      <NoteKeys value={value} set={set} done={done} hub={engine.meters} id={fx.id} />
    </div>
  )
}

// ─── Shapes ──────────────────────────────────────────────────────────────────

export function DriveGraph({ value }: GraphProps): JSX.Element {
  return <Plot height={132} draw={(g, w, h, ink) => {
    const k = 10 ** (value('drive') / 20), mode = Math.round(value('mode'))
    g.strokeStyle = ink.line; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.stroke()
    const n = 240, ys: number[] = []
    for (let i = 0; i <= n; i++) ys.push(driveCurve(mode, k, i / n * 2 - 1))
    const top = Math.max(1e-6, ...ys.map(Math.abs))
    g.beginPath(); ys.forEach((v, i) => { const x = i / n * w, y = h / 2 - v / top * (h / 2 - 10); if (i) g.lineTo(x, y); else g.moveTo(x, y) })
    g.strokeStyle = ink.accent; g.lineWidth = 2; g.stroke()
  }} />
}

export function DelayGraph({ value, bpm }: GraphProps): JSX.Element {
  return <Plot height={104} draw={(g, w, h, ink) => {
    const beats = NOTE_BEATS[Math.round(value('note'))], time = beats > 0 ? beats * 60 / bpm : value('time') / 1000, fb = value('feedback') / 100, ping = value('ping') > 0
    const span = Math.max(4 * 60 / bpm, time * 4.5), beat = 60 / bpm
    g.font = '9.5px system-ui'
    for (let b = 0; b * beat < span; b++) { const x = Math.round(12 + b * beat / span * (w - 24)) + 0.5; g.strokeStyle = ink.line; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); g.fillStyle = ink.muted; g.fillText(`${b + 1}`, x + 3, h - 4) }
    const bar = (t: number, level: number, side: number, color: string): void => { const x = 12 + t / span * (w - 24), l = level * (h / 2 - 8); g.fillStyle = color; g.beginPath(); g.roundRect(x - 2.5, side < 0 ? h / 2 - l : side > 0 ? h / 2 : h / 2 - l, 5, side ? l : l * 2, 2.5); g.fill() }
    bar(0, 1, 0, 'rgba(160,160,160,0.7)')
    let lv = 0.8
    for (let i = 1; i * time < span && lv > 0.02; i++) { bar(i * time, lv, ping ? (i % 2 ? -1 : 1) : 0, ink.accent); lv *= Math.max(fb, 0.0001) }
    g.fillStyle = ink.text; g.font = '600 11px system-ui'; g.textAlign = 'right'; g.fillText(`${Math.round(time * 1000)} ms`, w - 8, 16); g.textAlign = 'left'
  }} />
}

export function ReverbGraph({ value }: GraphProps): JSX.Element {
  const seed = useMemo(() => Float32Array.from({ length: 400 }, () => Math.random() * 2 - 1), [])
  return <Plot height={104} draw={(g, w, h, ink) => {
    const decay = value('decay'), pre = value('pre') / 1000, span = Math.max(1.5, Math.min(12, decay * 1.1 + pre))
    g.fillStyle = 'rgba(160,160,160,0.7)'; g.fillRect(12, 8, 3, h - 16)
    g.fillStyle = ink.accent
    for (let x = 18; x < w - 6; x += 3) { const t = (x - 12) / (w - 24) * span - pre; if (t < 0) continue; const e = 10 ** (-3 * t / decay), l = e * (0.35 + 0.65 * Math.abs(seed[x % 400])) * (h / 2 - 8); g.globalAlpha = 0.35 + 0.65 * e; g.fillRect(x, h / 2 - l, 2, l * 2) }
    g.globalAlpha = 1
    g.font = '9.5px system-ui'; g.fillStyle = ink.muted; g.textAlign = 'right'; g.fillText(`${span.toFixed(1)} s`, w - 6, h - 5); g.textAlign = 'left'
  }} />
}

export function PulseGraph({ fx, value, engine, bpm }: GraphProps): JSX.Element {
  return <Plot height={96} draw={(g, w, h, ink) => {
    const pump = fx.type === 'pump', beats = NOTE_BEATS[Math.round(value('note')) + (pump ? 1 : 0)], len = beats > 0 ? beats * 60 / bpm : 1 / Math.max(0.01, value('rate'))
    const depth = value('depth') / 100, bend = 3 ** (value('shape') / 100), edge = 1 + value('square') / 100 * 14, side = !pump && value('mode') > 0
    const at = (x: number): number => {
      if (pump) { const y = ((x - value('offset') / 100) % 1 + 1) % 1; return 1 - depth * (1 - (y < 0.03 ? 1 - y / 0.03 : clamp((y - 0.03) / 0.72, 0, 1) ** bend)) }
      const s = Math.sin(2 * Math.PI * x), v = edge > 1 ? Math.tanh(s * edge) / Math.tanh(edge) : s
      return side ? 0.5 + v * depth / 2 : 1 - depth * (0.5 - 0.5 * v)
    }
    g.beginPath()
    for (let i = 0; i <= w; i++) { const y = h - 8 - at(i / w * 2) * (h - 16); if (i) g.lineTo(i, y); else g.moveTo(i, y) }
    g.strokeStyle = ink.accent; g.lineWidth = 2; g.stroke()
    if (engine.playing) { const x = ((engine.position() / len) % 2) / 2 * w; g.fillStyle = ink.text; g.beginPath(); g.arc(x, h - 8 - at(x / w * 2) * (h - 16), 4, 0, 7); g.fill() }
    if (side) { g.font = '9.5px system-ui'; g.fillStyle = ink.muted; g.fillText('Left', 6, 12); g.fillText('Right', 6, h - 5) }
  }} />
}
