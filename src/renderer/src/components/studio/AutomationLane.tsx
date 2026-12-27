// A line of automation under its track: click to add a point, drag points and the handles
// between them (which bend the line), Ctrl+drag to draw, Shift+drag to pick several.
import React, { memo, useEffect, useMemo, useRef, useState } from 'react'
import { AudioWaveform, ChevronDown, ClipboardPaste, Copy, EyeOff, Pencil, Power, Repeat, Spline, Trash2 } from 'lucide-react'
import type { SmClip, SmProject } from '../../lib/sessionMaker'
import type { ContextMenuEntry } from '../ContextMenu'
import { AUTO_SHAPES, autoValue, bendAt, drawPoints, shapePoints, tidyPoints, type AutoPoint, type AutoShape, type AutoTarget, type SmAutomation } from '../../lib/studio/automation'
import { MASTER, hostOf, openAuto, patchAuto, removeAuto, setAutoPoints, stripName, stripOf } from '../../lib/studio/mix'
import { readValue, paramOf, fxDef } from '../../lib/studio/effects'
import { TypeValue, readGain } from './controls'
import { useStudio } from './context'
import { autoMenu, targetOf } from './menus'
import { AUTO_H } from './shared'
import { HEADER_W, clamp, useFrame, useStableCallback } from './ui'

const PAD = 9
let copied: { pts: AutoPoint[]; name: string } | null = null

/** The control's value without automation. */
function resting(p: SmProject, host: string, to: string, target: AutoTarget): number {
  const s = stripOf(p, host), [kind, a] = to.split(':')
  if (to === 'gain') return host === MASTER ? p.masterGain : s?.gain ?? 1
  if (to === 'pan') return s?.pan ?? 0
  if (to === 'width') return s?.width ?? 1
  if (kind === 'send') return s?.sends?.find((x) => x.to === a)?.level ?? 0
  const t = p.tracks.find((x) => x.id === host)
  if (kind === 'shared') return t?.fx?.[a as 'reverb'] ?? 0
  if (kind === 'chain') return t?.chain?.[a as 'comp'] ?? 0
  return target.def
}

type Hit = { kind: 'point'; i: number } | { kind: 'bend'; i: number } | null

export const AutomationLane = memo(function AutomationLane({ host, auto, project, width, pps, snap, color, nested, clips }: {
  host: string; auto: SmAutomation; project: SmProject; width: number; pps: number
  snap: (t: number, alt: boolean) => number; color: string; nested?: boolean; clips?: readonly SmClip[]
}): JSX.Element | null {
  const api = useStudio(), target = useMemo(() => targetOf(project, host, auto.to), [project, host, auto.to])
  // Below the tracks nothing else says whose it is.
  const own = target?.name ?? 'Gone', name = project.tracks.some((t) => t.id === host) ? own : `${stripName(project, host)} ${own.charAt(0).toLowerCase()}${own.slice(1)}`
  const pts = auto.pts, rest = target ? resting(project, host, auto.to, target) : 0
  const [picked, setPicked] = useState<number[]>([])
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null)
  const [band, setBand] = useState<{ a: number; b: number } | null>(null)
  const [typing, setTyping] = useState<number | null>(null)
  const body = useRef<HTMLDivElement>(null), readout = useRef<HTMLSpanElement>(null), dot = useRef<HTMLDivElement>(null), said = useRef('')
  useEffect(() => { setPicked((cur) => (cur.some((i) => i >= pts.length) ? [] : cur)) }, [pts.length])
  const yOf = (v: number): number => (target ? PAD + (1 - clamp(target.toUnit(v), 0, 1)) * (AUTO_H - PAD * 2) : 0)
  const vAt = (y: number): number => target!.fromUnit(clamp(1 - (y - PAD) / (AUTO_H - PAD * 2), 0, 1))
  useFrame(() => {
    if (!target) return
    const t = api.engine.position(), v = pts.length ? autoValue(pts, t, target) : rest, text = target.show(v)
    if (text !== said.current && readout.current) { said.current = text; readout.current.textContent = text }
    if (dot.current) dot.current.style.transform = `translate(${t * pps - 3.5}px, ${yOf(v) - 3.5}px)`
  }, [target, pts, pps, rest])

  const path = useMemo(() => {
    if (!target || !pts.length) return ''
    const at = (p: AutoPoint): string => `${(p.t * pps).toFixed(1)} ${yOf(p.v).toFixed(1)}`
    let d = `M0 ${yOf(pts[0].v).toFixed(1)} L${at(pts[0])}`
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i]
      if (target.steps) { d += ` H${(b.t * pps).toFixed(1)} V${yOf(b.v).toFixed(1)}`; continue }
      if (a.bend) { const ya = yOf(a.v), yb = yOf(b.v), n = Math.min(40, Math.max(6, Math.round((b.t - a.t) * pps / 5))); for (let k = 1; k < n; k++) d += ` L${((a.t + (b.t - a.t) * k / n) * pps).toFixed(1)} ${(ya + (yb - ya) * bendAt(k / n, a.bend)).toFixed(1)}` }
      d += ` L${at(b)}`
    }
    return `${d} H${width}`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pts, pps, target, width])

  const put = (next: AutoPoint[], what: string): void => api.live(setAutoPoints(api.get(), host, auto.id, tidyPoints(next)), what)
  const middle = (i: number): { x: number; y: number } | null => {
    const a = pts[i], b = pts[i + 1]
    if (!b || target?.steps || (b.t - a.t) * pps < 26 || Math.abs(yOf(a.v) - yOf(b.v)) < 5) return null
    return { x: (a.t + b.t) / 2 * pps, y: yOf(a.v) + (yOf(b.v) - yOf(a.v)) * bendAt(0.5, a.bend) }
  }
  const hit = (x: number, y: number): Hit => {
    let best: Hit = null, near = 9
    pts.forEach((p, i) => { const d = Math.hypot(p.t * pps - x, yOf(p.v) - y); if (d < near) { near = d; best = { kind: 'point', i } } })
    if (best) return best
    for (let i = 0; i < pts.length - 1; i++) { const m = middle(i); if (m && Math.hypot(m.x - x, m.y - y) < 9) return { kind: 'bend', i } }
    return null
  }
  const label = (t: number, v: number, y: number): void => setTip({ x: t * pps, y, text: target!.show(v) })

  const onDown = (e: React.PointerEvent): void => {
    if (e.button !== 0 || !target) return
    e.stopPropagation()
    body.current?.focus({ preventScroll: true })
    const box = body.current!.getBoundingClientRect(), X = (ev: { clientX: number }): number => ev.clientX - box.left, Y = (ev: { clientY: number }): number => ev.clientY - box.top
    const x0 = X(e), y0 = Y(e), found = hit(x0, y0), was = pts
    let move: (ev: PointerEvent) => void, done = (): void => { api.settle(); setTip(null) }
    if (e.shiftKey && !found) {
      move = (ev) => { const a = Math.min(x0, X(ev)) / pps, b = Math.max(x0, X(ev)) / pps; setBand({ a, b }); setPicked(was.flatMap((p, i) => (p.t >= a && p.t <= b ? [i] : []))) }
      done = () => setBand(null)
    } else if ((e.ctrlKey || e.metaKey) && found?.kind !== 'point') {
      const stroke: AutoPoint[] = [{ t: Math.max(0, x0 / pps), v: vAt(y0) }]
      move = (ev) => {
        const p = { t: Math.max(0, X(ev) / pps), v: vAt(Y(ev)) }
        // Going back over the stroke redraws it.
        const back = p.t < stroke[stroke.length - 1].t, kept = back ? stroke.filter((s) => s.t < p.t) : stroke
        if (back) stroke.splice(0, stroke.length, ...kept)
        stroke.push(p)
        label(p.t, p.v, Y(ev)); put(drawPoints(was, stroke, target), `Draw ${name}`)
      }
      setPicked([])
    } else if (found?.kind === 'bend') {
      const ya = yOf(was[found.i].v), yb = yOf(was[found.i + 1].v)
      // The handle stays under the pointer: how far along the line is halfway, and the bend that gives it.
      move = (ev) => { const f = clamp((Y(ev) - ya) / (yb - ya), 0.016, 0.89), bend = Math.abs(f - 0.5) < 0.04 ? 0 : clamp(Math.log(Math.log(f) / Math.log(0.5)) / Math.log(6), -1, 1); put(was.map((p, i) => (i === found.i ? { t: p.t, v: p.v, ...(bend ? { bend } : {}) } : p)), `Bend ${name}`) }
    } else {
      let base = was, i = found?.i ?? -1, own = found && picked.includes(found.i) ? picked : null
      if (e.shiftKey || ((e.ctrlKey || e.metaKey) && found)) { setPicked((cur) => (cur.includes(i) ? cur.filter((k) => k !== i) : [...cur, i])); return }
      if (!found) {
        const t = Math.max(0, snap(x0 / pps, e.altKey)), line = was.length ? autoValue(was, t, target) : rest, v = Math.abs(yOf(line) - y0) < 7 ? line : vAt(y0)
        base = [...was, { t, v }].sort((a, b) => a.t - b.t); i = base.findIndex((p) => p.t === t && p.v === v); own = null
        // A point put on a bent stretch leaves both halves straight.
        if (i > 0 && base[i - 1].bend) base = base.map((p, k) => (k === i - 1 ? { t: p.t, v: p.v } : p))
        put(base, `Add a point to ${name}`)
        label(t, v, yOf(v))
      }
      const set = own ?? [i], first = Math.min(...set), last = Math.max(...set), o = base[i]
      setPicked(set)
      const lo = (first > 0 ? base[first - 1].t : 0) - base[first].t, hi = (last < base.length - 1 ? base[last + 1].t : Infinity) - base[last].t
      move = (ev) => {
        // Shift keeps it on its line, up and down or side to side.
        let dt = snap(Math.max(0, o.t + (X(ev) - x0) / pps), ev.altKey) - o.t, dy = Y(ev) - y0
        if (Math.abs(X(ev) - x0) < 4) dt = 0
        if (ev.shiftKey) { if (Math.abs(X(ev) - x0) > Math.abs(dy)) dy = 0; else dt = 0 }
        dt = clamp(dt, lo, hi)
        const du = -dy / (AUTO_H - PAD * 2)
        const next = base.map((p, k) => (set.includes(k) ? { ...p, t: p.t + dt, v: du ? target.fromUnit(clamp(target.toUnit(p.v) + du, 0, 1)) : p.v } : p))
        put(next, set.length > 1 ? `Move ${set.length} points of ${name}` : `${name} automation`)
        label(next[i].t, next[i].v, yOf(next[i].v))
      }
    }
    const up = (): void => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); done() }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
  }
  const drop = (ids: number[]): void => { api.commit(setAutoPoints(api.get(), host, auto.id, pts.filter((_, i) => !ids.includes(i))), `Delete ${ids.length > 1 ? `${ids.length} points` : 'a point'} of ${name}`); setPicked([]); setTip(null) }
  const onKey = useStableCallback((e: React.KeyboardEvent) => {
    if (!target || e.target !== body.current) return
    const mod = e.ctrlKey || e.metaKey, k = e.key
    if ((k === 'Delete' || k === 'Backspace') && picked.length) drop(picked)
    else if (mod && k.toLowerCase() === 'a') setPicked(pts.map((_, i) => i))
    else if (k === 'Escape' && picked.length) setPicked([])
    else if (k.startsWith('Arrow') && picked.length) {
      const side = k === 'ArrowLeft' ? -1 : k === 'ArrowRight' ? 1 : 0, du = (k === 'ArrowUp' ? 1 : k === 'ArrowDown' ? -1 : 0) * (e.shiftKey ? 0.002 : 0.01)
      const first = Math.min(...picked), last = Math.max(...picked), dt = clamp(side * (e.shiftKey ? 1 : 6) / pps, (first ? pts[first - 1].t : 0) - pts[first].t, (pts[last + 1]?.t ?? Infinity) - pts[last].t)
      put(pts.map((p, i) => (picked.includes(i) ? { ...p, t: p.t + dt, v: du ? target.fromUnit(clamp(target.toUnit(p.v) + du, 0, 1)) : p.v } : p)), `${name} automation`)
    } else return
    e.preventDefault(); e.stopPropagation()
  })
  const type = (i: number, text: string): void => {
    if (!target) return
    const [kind, id, param] = auto.to.split(':'), fx = kind === 'fx' ? hostOf(project, host).rack?.find((f) => f.id === id) : undefined, q = fx && paramOf(fxDef(fx.type)!, param)
    const num = parseFloat(text.replace(',', '.'))
    const v = q ? readValue(q, text) : auto.to === 'gain' ? readGain(text) : Number.isFinite(num) ? num / 100 * (auto.to === 'pan' && /l/i.test(text) ? -1 : 1) : null
    if (v != null) api.commit(setAutoPoints(api.get(), host, auto.id, pts.map((p, k) => (k === i ? { ...p, v: target.fromUnit(clamp(target.toUnit(v), 0, 1)) } : p))), `${name} to ${target.show(v)}`)
  }
  const onMenu = (e: React.MouseEvent): void => {
    e.preventDefault(); e.stopPropagation()
    if (!target) return
    const r = body.current?.getBoundingClientRect(), inBody = !!r && e.clientX >= r.left && !!(e.target as Element).closest('[data-auto-body]'), x = r ? e.clientX - r.left : 0
    const found = inBody ? hit(x, e.clientY - r!.top) : null
    const p = api.get(), loop = p.loop, beat = p.bpm ? 60 / p.bpm : 0.5, bar = beat * (p.beatsPerBar ?? 4), t0 = Math.max(0, snap(x / pps, false))
    const sel = picked.length > 1 ? { from: pts[Math.min(...picked)].t, to: pts[Math.max(...picked)].t } : null
    const over = sel ?? (loop && loop.end > loop.start ? { from: loop.start, to: loop.end } : { from: inBody ? t0 : 0, to: (inBody ? t0 : 0) + bar * 4 })
    const shape = (kind: AutoShape, every: number): void => {
      const inside = pts.filter((q) => q.t < over.from - 1e-6 || q.t > over.to + 1e-6), made = shapePoints(kind, over.from, over.to, every, rest, target)
      // The line goes on after the shape as it did before.
      const after: AutoPoint[] = pts.some((q) => q.t > over.to) ? [{ t: over.to, v: autoValue(pts, over.to, target) }] : []
      const before: AutoPoint[] = pts.length ? [{ t: over.from, v: autoValue(pts, over.from, target) }] : []
      api.commit(setAutoPoints(api.get(), host, auto.id, tidyPoints([...inside.filter((q) => q.t < over.from), ...before, ...made, ...after, ...inside.filter((q) => q.t > over.to)])), `${kind} on ${name}`)
    }
    const where = sel ? 'the points' : loop && loop.end > loop.start ? 'the loop' : '4 bars'
    const items: ContextMenuEntry[] = [
      ...(found?.kind === 'point' ? [
        { icon: Pencil, label: 'Type its value…', onSelect: () => setTyping(found.i) },
        { icon: Trash2, label: picked.length > 1 && picked.includes(found.i) ? `Delete ${picked.length} points` : 'Delete the point', danger: true, onSelect: () => drop(picked.includes(found.i) ? picked : [found.i]) },
        'divider' as const,
      ] : found?.kind === 'bend' && pts[found.i].bend ? [{ icon: Spline, label: 'Straighten', onSelect: () => api.commit(setAutoPoints(api.get(), host, auto.id, pts.map((q, i) => (i === found.i ? { t: q.t, v: q.v } : q))), `Straighten ${name}`) }, 'divider' as const] : []),
      { icon: AudioWaveform, label: `Shape over ${where}`, children: [
        ...AUTO_SHAPES.slice(0, 4).map((k) => ({ label: k, onSelect: () => shape(k, bar) })),
        ...([['Wave', [['bar', bar], ['2 beats', beat * 2], ['beat', beat]]], ['Pulse', [['beat', beat], ['1/2 beat', beat / 2]]], ['Chop', [['beat', beat], ['1/2 beat', beat / 2], ['1/4 beat', beat / 4]]]] as [AutoShape, [string, number][]][])
          .flatMap(([k, each]) => each.map(([l, n], i) => ({ label: `${k}, every ${l}`, separatorBefore: !i, onSelect: () => shape(k, n) }))),
      ] },
      { icon: Copy, label: picked.length > 1 ? 'Copy the points' : 'Copy the line', disabled: !pts.length, onSelect: () => { const some = picked.length > 1 ? pts.filter((_, i) => picked.includes(i)) : pts, t = some[0].t; copied = { pts: some.map((q) => ({ ...q, t: q.t - t, v: target.toUnit(q.v) })), name } } },
      { icon: ClipboardPaste, label: copied ? `Paste ${copied.name} at the playhead` : 'Paste at the playhead', disabled: !copied, onSelect: () => { const t = api.engine.position(), fresh = copied!.pts.map((q) => ({ ...q, t: q.t + t, v: target.fromUnit(q.v) })); api.commit(setAutoPoints(api.get(), host, auto.id, drawPoints(pts, fresh, target)), `Paste onto ${name}`) } },
      'divider',
      { icon: Repeat, label: 'Move another control instead', disabled: !!pts.length, hint: pts.length ? 'Only while the line is empty' : undefined, children: pts.length ? undefined : autoMenu(p, host, (to) => api.commit(openAuto(removeAuto(api.get(), host, auto.id), host, to))) },
      { icon: Power, label: auto.off ? 'Turn it on' : 'Turn it off', onSelect: () => api.commit(patchAuto(api.get(), host, auto.id, { off: !auto.off }), `${auto.off ? 'Turn on' : 'Turn off'} ${name} automation`) },
      { icon: EyeOff, label: 'Hide the lane', onSelect: hide },
      { icon: Trash2, label: 'Remove the automation', danger: true, onSelect: () => api.commit(removeAuto(api.get(), host, auto.id), `Remove ${name} automation`) },
    ]
    // The keys go on working on the lane once the menu is gone.
    const back = (list: ContextMenuEntry[]): ContextMenuEntry[] => list.map((x) => (typeof x === 'object' && x && !('content' in x) ? { ...x, ...(x.onSelect && { onSelect: () => { x.onSelect!(); requestAnimationFrame(() => body.current?.focus({ preventScroll: true })) } }), ...(x.children && { children: back(x.children as ContextMenuEntry[]) as typeof x.children }) } : x))
    api.menu({ x: e.clientX, y: e.clientY, title: name, subtitle: stripName(project, host), items: back(items) })
  }
  // A lane with nothing drawn on it leaves nothing behind.
  const hide = (): void => api.commit(pts.length ? patchAuto(api.get(), host, auto.id, { open: false }) : removeAuto(api.get(), host, auto.id), `Hide ${name} automation`)
  if (!target) return null
  const small = 'w-6 h-6 rounded-md flex items-center justify-center transition-colors'
  return (
    <div data-auto-lane className="group/a flex shrink-0 border-b border-[var(--border)]" style={{ height: AUTO_H }} onContextMenu={onMenu}>
      <div className="sticky left-0 z-10 shrink-0 flex bg-[var(--surface)] border-r border-[var(--border)]" style={{ width: HEADER_W }}>
        {nested && <div className="w-3 shrink-0 bg-[var(--surface-raised)] border-r border-[var(--border)]" />}
        <div className="w-1 shrink-0" style={{ background: `color-mix(in srgb, ${color} 45%, transparent)` }} />
        <div className="flex-1 min-w-0 flex flex-col justify-center gap-0.5 pl-3 pr-2">
          <button className="flex items-center gap-1 h-6 min-w-0 text-left text-xs font-medium text-text-secondary hover:text-text-primary" title={`${own} automation on ${stripName(project, host)}`} onClick={onMenu}><Spline size={13} className="shrink-0 text-text-muted" /><span className="truncate">{name}</span><ChevronDown size={12} className="shrink-0 text-text-muted" /></button>
          <div className="flex items-center gap-1">
            <span ref={readout} className={`flex-1 pl-[17px] text-[11px] tabular-nums ${auto.off ? 'text-text-muted line-through' : 'text-text-secondary'}`} />
            <button className={`${small} ${auto.off ? 'text-text-muted hover:text-text-primary' : 'text-accent'}`} title={auto.off ? 'Off - click to turn it on' : 'On - click to turn it off'} aria-pressed={!auto.off} onClick={() => api.commit(patchAuto(api.get(), host, auto.id, { off: !auto.off }), `${auto.off ? 'Turn on' : 'Turn off'} ${name} automation`)}><Power size={12} /></button>
            <button className={`${small} text-text-muted hover:text-text-primary`} title="Hide the lane (what's drawn keeps working)" onClick={hide}><EyeOff size={12} /></button>
          </div>
        </div>
      </div>
      <div
        ref={body} data-auto-body tabIndex={0} role="application" aria-label={`${name} automation, ${pts.length} points`} className="relative shrink-0 cursor-crosshair outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent/50 overflow-clip"
        style={{ width, opacity: auto.off ? 0.5 : 1 }} onPointerDown={onDown} onKeyDown={onKey}
        onDoubleClick={(e) => { const r = body.current!.getBoundingClientRect(), h = hit(e.clientX - r.left, e.clientY - r.top); if (h?.kind === 'point' && pts.length > 1) drop([h.i]) }}
      >
        {clips?.map((c) => <div key={c.id} className="absolute inset-y-2 rounded pointer-events-none" style={{ left: c.start * pps, width: Math.max(1, c.length * pps), background: `color-mix(in srgb, ${color} ${c.muted ? 4 : 9}%, transparent)` }} />)}
        {band && <div className="absolute inset-y-0 bg-accent/15 border-x border-accent/50 pointer-events-none" style={{ left: band.a * pps, width: (band.b - band.a) * pps }} />}
        <svg className="absolute inset-0 pointer-events-none overflow-visible" width={width} height={AUTO_H}>
          {pts.length > 0 && <path d={`${path} V${AUTO_H} H0 Z`} fill={color} opacity={0.12} />}
          {pts.length > 0
            ? <path d={path} fill="none" stroke={color} strokeWidth={1.75} strokeLinejoin="round" />
            : <line x1={0} x2={width} y1={yOf(rest)} y2={yOf(rest)} stroke={color} strokeWidth={1.5} strokeDasharray="5 5" opacity={0.6} />}
          {pts.map((p, i) => { const m = middle(i); return m && <circle key={`b${i}`} cx={m.x} cy={m.y} r={3.5} fill="var(--surface)" stroke={color} strokeWidth={1.25} className={pts[i].bend ? '' : 'opacity-0 group-hover/a:opacity-70 transition-opacity'} /> })}
          {pts.map((p, i) => <circle key={i} cx={p.t * pps} cy={yOf(p.v)} r={picked.includes(i) ? 5 : 4} fill={picked.includes(i) ? '#fff' : color} stroke={picked.includes(i) ? color : 'rgba(0,0,0,0.45)'} strokeWidth={picked.includes(i) ? 2 : 1} />)}
        </svg>
        <div ref={dot} className="absolute left-0 top-0 w-[7px] h-[7px] rounded-full bg-white shadow pointer-events-none" />
        {!pts.length && <div className="sticky inline-block pt-1.5 pl-3 text-[11px] text-text-muted pointer-events-none" style={{ left: HEADER_W }}>Click to add a point, Ctrl+drag to draw, right-click for shapes</div>}
        {tip && <div className="absolute px-1.5 h-5 flex items-center rounded-md bg-black/75 text-white text-[11px] tabular-nums whitespace-nowrap pointer-events-none z-10" style={{ left: tip.x + 10, top: clamp(tip.y - 24, 0, AUTO_H - 20) }}>{tip.text}</div>}
        {typing != null && pts[typing] && <div className="absolute z-20" style={{ left: pts[typing].t * pps + 8, top: clamp(yOf(pts[typing].v) - 10, 2, AUTO_H - 24) }} onPointerDown={(e) => e.stopPropagation()}><TypeValue text={target.show(pts[typing].v)} className="w-20 h-5 px-1 text-[11px]" onDone={(v) => { const i = typing; setTyping(null); if (v != null) type(i, v) }} /></div>}
      </div>
    </div>
  )
})
