// The mixer: a strip for every lane, then the buses, then the master with its loudness.
// Strips have one width, so only the ones in view are drawn however long the session.
import React, { memo, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, AudioLines, LogOut, Palette, Pencil, Plus, RotateCcw, Spline, Trash2, Waves } from 'lucide-react'
import type { SmProject } from '../../lib/sessionMaker'
import { MASTER, addBus, addReturn, autoOfHost, canFeed, dropSend, groupStrips, moveBus, patchStrip, rackOf, removeBus, setOut, setSend, stripOf } from '../../lib/studio/mix'
import { autoTarget, autoValue, faderToGain, gainToFader, showGain, showPan } from '../../lib/studio/automation'
import { fxDef, showValue, type FxType } from '../../lib/studio/effects'
import type { SmBus, SmStrip } from '../../lib/studio/mixSpec'
import { LOUDNESS_TARGETS, showLufs } from '../../lib/studio/loudness'
import type { ContextMenuEntry } from '../ContextMenu'
import { Fader, Knob, MiniSlider, readGain, TypeValue } from './controls'
import { useStudio } from './context'
import { Rack } from './Rack'
import { laneColor } from './shared'
import { TRACK_COLORS, clamp, useFrame } from './ui'

const W = 112, GAP = 6, STEP = W + GAP
const BUS_COLOR = '#94a3b8'

/** Every strip leaves the same room for sends, so the faders line up. */
const SEND_H = 27
/** What's left for the fader once the rack has room for two effects. */
const faderHeight = (height: number, slots: number): number => clamp(height - 200 - slots * SEND_H - Math.max(0, height - 330) * 0.45, 40, 210)

/** The control's value where the playhead is, when it's automated. */
function useFollow(project: SmProject, host: string): (to: string) => (() => number | null) | undefined {
  const api = useStudio(), auto = autoOfHost(project, host)
  return (to) => {
    const line = auto.find((a) => a.to === to && !a.off && a.pts.length), target = line && autoTarget({ rack: rackOf(project, host), auto }, to, (id) => project.buses?.find((b) => b.id === id)?.name, showValue)
    return line && target ? () => autoValue(line.pts, api.engine.position(), target) : undefined
  }
}

function Overload({ id }: { id: string }): JSX.Element {
  const api = useStudio(), ref = useRef<HTMLButtonElement>(null), was = useRef('')
  useFrame(() => {
    const v = api.engine.meters.level(id), text = v.hold > -60 ? v.hold.toFixed(1) : '-∞', key = `${text}${v.over}`
    if (key === was.current || !ref.current) return
    was.current = key
    ref.current.textContent = text
    ref.current.style.color = v.over ? '#ef4444' : ''
  }, [id])
  return <button ref={ref} className="w-9 h-4 text-right text-[10px] tabular-nums text-text-muted" title="Highest level, dB. Red means it went over 0; click to clear" onClick={() => api.engine.meters.clearOver(id)}>-∞</button>
}

const ms = (on: boolean, cls: string): string => `w-6 h-6 rounded-md text-[11px] font-bold transition-colors ${on ? cls : 'bg-[var(--fill)] text-text-muted hover:text-text-primary'}`

const Strip = memo(function Strip({ strip, project, bus, color, index, height, slots, selected, open, group, onSelect }: {
  strip: SmStrip; project: SmProject; bus: boolean; color: string; index: number; height: number; slots: number; selected: boolean; open: readonly string[]
  /** The lanes a move here also goes to. */
  group: readonly string[]
  onSelect: (id: string, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => void
}): JSX.Element {
  const api = useStudio(), id = strip.id, follow = useFollow(project, id), [typing, setTyping] = useState(false), [naming, setNaming] = useState(false)
  const buses = project.buses ?? [], pan = strip.pan ?? 0, width = strip.width ?? 1
  const ids = group.includes(id) && group.length > 1 ? group : [id]
  const each = (fn: (s: SmStrip) => Partial<SmStrip>): SmProject => ids.reduce((p, x) => { const s = stripOf(p, x); return s ? patchStrip(p, x, fn(s)) : p }, api.get())
  const what = ids.length > 1 ? `${ids.length} tracks` : strip.name
  // Moving one fader of a selection keeps the balance between them.
  const setGain = (g: number): void => { const from = stripOf(api.get(), id)?.gain ?? 1, by = from > 0.001 ? g / from : 1; api.live(each((s) => ({ gain: s.id === id ? g : clamp(s.gain * by, 0, 2) })), `Volume of ${what}`) }
  const autoMenu = (to: string, name: string, reset: () => void) => (e: React.MouseEvent): void => {
    e.preventDefault(); e.stopPropagation()
    api.menu({ x: e.clientX, y: e.clientY, title: name, subtitle: strip.name, items: [
      { icon: Spline, label: follow(to) ? 'Show its automation' : 'Automate it', onSelect: () => api.automate(id, to) },
      { icon: RotateCcw, label: 'Reset', onSelect: () => { reset(); api.settle() } },
    ] })
  }
  const menu = (e: React.MouseEvent): void => {
    e.preventDefault(); e.stopPropagation()
    const p = api.get(), others = (p.buses ?? []).filter((b) => canFeed(p, id, b.id) || strip.out === b.id)
    const items: ContextMenuEntry[] = [
      { icon: Pencil, label: 'Rename', onSelect: () => setNaming(true) },
      { icon: Palette, label: 'Color', children: [...TRACK_COLORS.map((c, i) => ({ label: ['Violet', 'Blue', 'Green', 'Amber', 'Pink', 'Cyan', 'Orange', 'Lime'][i], icon: Dot(c), checked: strip.color === c, onSelect: () => api.commit(each(() => ({ color: c })), `Color ${what}`) })), 'divider', { label: 'Automatic', checked: !strip.color, onSelect: () => api.commit(each(() => ({ color: undefined })), `Color ${what}`) }] },
      { icon: LogOut, label: 'Plays into', separatorBefore: true, children: outItems(others) },
      { icon: AudioLines, label: ids.length > 1 ? `Group these ${ids.length} on a bus` : 'Give it a bus of its own', onSelect: () => { const r = groupStrips(api.get(), ids, ids.length > 1 ? 'Vocals' : `${strip.name} bus`); api.commit(r.project, `New bus for ${what}`) } },
      bus && { icon: ArrowLeft, label: 'Move left', disabled: index === 0, separatorBefore: true, onSelect: () => api.commit(moveBus(api.get(), id, -1), 'Move the bus') },
      bus && { icon: ArrowRight, label: 'Move right', disabled: index === buses.length - 1, onSelect: () => api.commit(moveBus(api.get(), id, 1), 'Move the bus') },
      { icon: RotateCcw, label: 'Volume, pan and width back to normal', separatorBefore: true, onSelect: () => api.commit(each(() => ({ gain: 1, pan: undefined, width: undefined })), `Reset ${what}`) },
      bus && { icon: Trash2, label: 'Delete the bus', danger: true, onSelect: () => api.commit(removeBus(api.get(), id), `Delete ${strip.name}`) },
    ]
    api.menu({ x: e.clientX, y: e.clientY, title: strip.name, subtitle: bus ? 'Bus' : `Track ${index + 1}`, items })
  }
  const outItems = (others: SmBus[]): ContextMenuEntry[] => [
    { label: 'Master', checked: !strip.out, onSelect: () => api.commit(ids.reduce((q, x) => setOut(q, x, undefined), api.get()), `${what} into the master`) },
    ...others.map((b) => ({ label: b.name, checked: strip.out === b.id, onSelect: () => api.commit(ids.reduce((q, x) => setOut(q, x, b.id), api.get()), `${what} into ${b.name}`) })),
    'divider',
    { icon: Plus, label: 'New bus', onSelect: () => { const r = groupStrips(api.get(), ids, 'Bus'); api.commit(r.project, `New bus for ${what}`) } },
  ]
  const addSend = (e: React.MouseEvent): void => {
    const r = e.currentTarget.getBoundingClientRect(), p = api.get(), have = new Set((strip.sends ?? []).map((s) => s.to))
    const send = (q: SmProject, to: string): SmProject => ids.reduce((x, one) => (one === to ? x : setSend(x, one, to, { level: 0.35 })), q)
    const ret = (type: FxType, preset: number, label: string) => ({ icon: Waves, label, onSelect: () => { const made = addReturn(api.get(), type, fxDef(type)!.presets[preset]); api.commit(send(made.project, made.id), `Send ${what} to a new ${fxDef(type)!.name.toLowerCase()}`) } })
    api.menu({ x: r.left, y: r.bottom + 4, title: 'Send to', subtitle: 'A copy of the sound, for shared effects', items: [
      ...(p.buses ?? []).filter((b) => !have.has(b.id) && canFeed(p, id, b.id)).map((b) => ({ icon: Dot(b.color ?? BUS_COLOR), label: b.name, onSelect: () => api.commit(send(api.get(), b.id), `Send ${what} to ${b.name}`) })),
      'divider', ret('reverb', 0, 'New reverb'), ret('delay', 0, 'New delay'), ret('chorus', 0, 'New chorus'),
      { icon: Plus, label: 'New empty bus', onSelect: () => { const made = addBus(api.get(), 'Bus'); api.commit(send(made.project, made.id), `Send ${what} to a new bus`) } },
    ] })
  }
  const outName = buses.find((b) => b.id === strip.out)?.name ?? 'Master'
  const faderH = faderHeight(height, slots)
  return (
    <div
      data-strip={id}
      className={`absolute top-0 bottom-0 flex flex-col rounded-xl overflow-hidden transition-colors ${selected ? 'bg-accent/10 ring-1 ring-inset ring-accent/40' : 'bg-[var(--fill)]'}`}
      style={{ width: W, left: 0 }} onContextMenu={menu}
    >
      <div className="shrink-0 h-1" style={{ background: color }} />
      {naming
        ? <TypeValue text={strip.name} className="mx-1.5 my-1 h-5 px-1 text-xs" onDone={(v) => { setNaming(false); if (v?.trim()) api.commit(patchStrip(api.get(), id, { name: v.trim() }), `Rename ${strip.name}`) }} />
        : <button className="shrink-0 h-7 px-2 text-xs font-medium text-text-primary text-left truncate" title={`${strip.name} - double-click to rename`} onClick={(e) => onSelect(id, e)} onDoubleClick={() => setNaming(true)}>{strip.name || (bus ? 'Bus' : `Track ${index + 1}`)}</button>}
      <div className="flex-1 min-h-[20px] overflow-y-auto overflow-x-hidden px-1.5"><Rack host={id} project={project} open={open} slim /></div>
      <div className="shrink-0 px-2 pt-1 border-t border-[var(--border)] overflow-y-auto overflow-x-hidden" style={{ height: 25 + slots * SEND_H }}>
        {(strip.sends ?? []).map((s) => {
          const b = buses.find((x) => x.id === s.to)
          return b && (
            <div
              key={s.to} title={`Send to ${b.name}: ${showGain(s.level)}${s.pre ? ', before the fader' : ''}`}
              onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); api.menu({ x: e.clientX, y: e.clientY, title: `Send to ${b.name}`, subtitle: strip.name, items: [
                { icon: Spline, label: follow(`send:${b.id}`) ? 'Show its automation' : 'Automate it', onSelect: () => api.automate(id, `send:${b.id}`) },
                { label: 'Before the fader', checked: !!s.pre, hint: 'Keeps sending the same amount whatever the volume', onSelect: () => api.commit(setSend(api.get(), id, s.to, { pre: !s.pre }), `Send to ${b.name}`) },
                { icon: Trash2, label: 'Remove', danger: true, onSelect: () => api.commit(dropSend(api.get(), id, s.to), `Stop sending ${strip.name} to ${b.name}`) },
              ] }) }}
            >
              <div className="flex justify-between text-[10px] leading-3 text-text-muted"><span className="truncate">{b.name}</span><span className="tabular-nums">{Math.round(s.level * 100)}</span></div>
              <MiniSlider value={gainToFader(s.level * 2)} def={gainToFader(1)} automated={!!follow(`send:${b.id}`)} title={`Send to ${b.name}`} className="h-[3px]" onChange={(x) => api.live(ids.reduce((q, one) => (stripOf(q, one)?.sends?.some((y) => y.to === s.to) ? setSend(q, one, s.to, { level: faderToGain(x) / 2 }) : q), api.get()), `Send to ${b.name}`)} onDone={api.settle} />
            </div>
          )
        })}
        <button className="h-5 flex items-center gap-1 text-[11px] text-text-muted hover:text-text-primary" onClick={addSend}><Plus size={11} /> Send</button>
      </div>
      <div className="shrink-0 flex items-end justify-center gap-4 pt-1.5">
        <div className="flex flex-col items-center"><Knob size={26} title="Pan" value={(pan + 1) / 2} def={0.5} centre={0.5} text={showPan(pan)} automated={!!follow('pan')} follow={(() => { const f = follow('pan'); return f && (() => { const v = f(); return v == null ? null : (v + 1) / 2 }) })()} onChange={(x) => { const v = Math.abs(x - 0.5) < 0.012 ? 0 : x * 2 - 1; api.live(each(() => ({ pan: v || undefined })), `Pan of ${what}`) }} onDone={api.settle} onMenu={autoMenu('pan', 'Pan', () => api.live(each(() => ({ pan: undefined }))))} /><span className="text-[9.5px] text-text-muted">{pan ? `${Math.round(Math.abs(pan) * 100)}${pan < 0 ? 'L' : 'R'}` : 'Pan'}</span></div>
        <div className="flex flex-col items-center"><Knob size={26} title="Stereo width" value={width / 2} def={0.5} centre={0.5} text={`${Math.round(width * 100)}%`} automated={!!follow('width')} follow={(() => { const f = follow('width'); return f && (() => { const v = f(); return v == null ? null : v / 2 }) })()} onChange={(x) => { const v = Math.abs(x - 0.5) < 0.012 ? 1 : x * 2; api.live(each(() => ({ width: v === 1 ? undefined : v })), `Width of ${what}`) }} onDone={api.settle} onMenu={autoMenu('width', 'Width', () => api.live(each(() => ({ width: undefined }))))} /><span className="text-[9.5px] text-text-muted">{width === 1 ? 'Width' : `${Math.round(width * 100)}%`}</span></div>
      </div>
      <div className="shrink-0 flex items-center justify-between px-2 pt-1">
        {typing
          ? <TypeValue text={showGain(strip.gain)} className="w-12 h-4 px-0.5 text-[10px]" onDone={(v) => { setTyping(false); const g = v == null ? null : readGain(v); if (g != null) { setGain(g); api.settle() } }} />
          : <button className="text-[10px] tabular-nums text-text-secondary hover:text-text-primary" title="Volume: click to type it" onClick={() => setTyping(true)}>{showGain(strip.gain)}</button>}
        <Overload id={id} />
      </div>
      <div className="shrink-0 flex justify-center gap-1.5 pr-1">
        <Fader gain={strip.gain} height={faderH} hub={api.engine.meters} id={id} automated={!!follow('gain')} follow={follow('gain')} title={`Volume of ${strip.name}`} onChange={setGain} onDone={api.settle} onMenu={autoMenu('gain', 'Volume', () => setGain(1))} />
        <div className="flex flex-col justify-center gap-1.5">
          <button className={ms(strip.muted, 'bg-amber-500/80 text-black')} title="Mute" aria-pressed={strip.muted} onClick={() => api.commit(each(() => (strip.muted ? { muted: false } : { muted: true, solo: false })), `${strip.muted ? 'Unmute' : 'Mute'} ${what}`)}>M</button>
          <button className={ms(strip.solo, 'bg-emerald-500/80 text-black')} title="Solo" aria-pressed={strip.solo} onClick={() => api.commit(each(() => (strip.solo ? { solo: false } : { solo: true, muted: false })), `${strip.solo ? 'Unsolo' : 'Solo'} ${what}`)}>S</button>
        </div>
      </div>
      <button className="shrink-0 h-6 mx-1.5 mb-1.5 px-1.5 rounded-md bg-[var(--fill)] text-[10.5px] text-text-secondary hover:text-text-primary truncate" title={`Plays into ${outName}`} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); api.menu({ x: r.left, y: r.bottom + 2, title: 'Plays into', subtitle: strip.name, items: outItems(buses.filter((b) => canFeed(api.get(), id, b.id) || strip.out === b.id)) }) }}>→ {outName}</button>
    </div>
  )
})

const dots = new Map<string, React.ElementType>()
function Dot(color: string): React.ElementType {
  let d = dots.get(color)
  if (!d) { d = ({ size = 14 }: { size?: number }) => <span className="inline-flex items-center justify-center" style={{ width: size, height: size }}><span className="w-2.5 h-2.5 rounded-full" style={{ background: color }} /></span>; dots.set(color, d) }
  return d
}

/** Loudness as streaming services measure it, with a target to aim for. */
export function LoudnessReadout({ compact = false }: { compact?: boolean }): JSX.Element {
  const api = useStudio(), a = useRef<HTMLSpanElement>(null), b = useRef<HTMLSpanElement>(null), was = useRef('')
  useFrame(() => {
    const v = api.engine.meters.loudness.read(), key = `${showLufs(v.short)}|${showLufs(v.whole)}`
    if (key === was.current) return
    was.current = key
    if (a.current) a.current.textContent = showLufs(v.short)
    if (b.current) b.current.textContent = showLufs(v.whole)
  }, [])
  return (
    <div className={compact ? 'flex items-center gap-2 text-[10.5px]' : 'grid grid-cols-2 gap-x-2 text-[10.5px]'} title={`Loudness in LUFS. ${LOUDNESS_TARGETS.map((t) => `${t.name}: ${t.lufs}`).join(' · ')}`}>
      <span className="text-text-muted">LUFS <span ref={a} className="tabular-nums text-text-primary">-</span></span>
      <span className="text-text-muted">Song <span ref={b} className="tabular-nums text-text-primary">-</span></span>
    </div>
  )
}

const MasterStrip = memo(function MasterStrip({ project, height, open }: { project: SmProject; height: number; open: readonly string[] }): JSX.Element {
  const api = useStudio(), follow = useFollow(project, MASTER), [typing, setTyping] = useState(false)
  const set = (g: number): void => api.live({ ...api.get(), masterGain: g }, 'Master volume')
  return (
    <div data-strip={MASTER} className="shrink-0 h-full flex flex-col rounded-xl overflow-hidden bg-[var(--fill-strong)]" style={{ width: 136 }}>
      <div className="shrink-0 h-1 bg-accent" />
      <div className="shrink-0 h-7 px-2 flex items-center text-xs font-semibold text-text-primary">Master</div>
      <div className="flex-1 min-h-[20px] overflow-y-auto overflow-x-hidden px-1.5"><Rack host={MASTER} project={project} open={open} slim /></div>
      <div className="shrink-0 px-2 py-1.5 border-t border-[var(--border)]"><LoudnessReadout /></div>
      <div className="shrink-0 flex items-center justify-between px-3">
        {typing
          ? <TypeValue text={showGain(project.masterGain)} className="w-12 h-4 px-0.5 text-[10px]" onDone={(v) => { setTyping(false); const g = v == null ? null : readGain(v); if (g != null) { set(g); api.settle() } }} />
          : <button className="text-[10px] tabular-nums text-text-secondary hover:text-text-primary" onClick={() => setTyping(true)}>{showGain(project.masterGain)}</button>}
        <Overload id={MASTER} />
      </div>
      <Fader gain={project.masterGain} height={faderHeight(height, 0) + 30} hub={api.engine.meters} id={MASTER} automated={!!follow('gain')} follow={follow('gain')} title="Master volume" onChange={set} onDone={api.settle} onMenu={(e) => { e.preventDefault(); api.menu({ x: e.clientX, y: e.clientY, title: 'Master volume', items: [{ icon: Spline, label: 'Automate it', onSelect: () => api.automate(MASTER, 'gain') }, { icon: RotateCcw, label: 'Reset', onSelect: () => { set(1); api.settle() } }] }) }} />
      <div className="h-2 shrink-0" />
    </div>
  )
})

export function Mixer({ project, height, selected, open, onSelect }: { project: SmProject; height: number; selected: readonly string[]; open: readonly string[]; onSelect: (id: string, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => void }): JSX.Element {
  const api = useStudio(), scroller = useRef<HTMLDivElement>(null), [view, setView] = useState({ from: 0, to: 14 })
  const buses = project.buses ?? [], lanes = project.tracks, busX = lanes.length * STEP + (lanes.length ? 14 : 0), total = busX + buses.length * STEP + 88
  const look = (): void => {
    const el = scroller.current
    if (!el) return
    const from = Math.max(0, Math.floor(el.scrollLeft / STEP) - 2), to = Math.ceil((el.scrollLeft + el.clientWidth) / STEP) + 2
    setView((v) => (v.from === from && v.to === to ? v : { from, to }))
  }
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    look()
    const ro = new ResizeObserver(look)
    ro.observe(el)
    // The wheel moves along the strips, unless a rack under the pointer can scroll.
    const wheel = (e: WheelEvent): void => {
      if (e.ctrlKey || e.deltaX || !e.deltaY) return
      let n = e.target as HTMLElement | null
      while (n && n !== el) { if (n.scrollHeight > n.clientHeight + 1 && getComputedStyle(n).overflowY === 'auto') return; n = n.parentElement }
      if (el.scrollWidth <= el.clientWidth) return
      e.preventDefault()
      el.scrollLeft += e.deltaY
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => { ro.disconnect(); el.removeEventListener('wheel', wheel) }
  }, [])
  const last = selected[selected.length - 1]
  useEffect(() => {
    const el = scroller.current, i = lanes.findIndex((t) => t.id === last)
    if (!el || i < 0) return
    if (i * STEP < el.scrollLeft || (i + 1) * STEP > el.scrollLeft + el.clientWidth) el.scrollTo({ left: Math.max(0, i * STEP - el.clientWidth / 2 + W / 2) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last])
  const group = useMemo(() => selected.filter((id) => lanes.some((t) => t.id === id)), [selected, lanes])
  const inner = height - 16, slots = Math.min(inner > 320 ? 3 : 1, Math.max(0, ...[...lanes, ...buses].map((x) => x.sends?.length ?? 0)))
  return (
    <div className="flex-1 min-h-0 flex gap-2 p-2">
      <div ref={scroller} data-native-wheel className="flex-1 min-w-0 overflow-x-auto overflow-y-hidden" onScroll={look}>
        <div className="relative h-full" style={{ width: total }}>
          {lanes.map((t, i) => (i < view.from || i > view.to ? null : (
            <div key={t.id} className="absolute top-0 bottom-0" style={{ transform: `translateX(${i * STEP}px)`, width: W }}>
              <Strip strip={t} project={project} bus={false} color={laneColor(project, i)} index={i} height={inner} slots={slots} selected={selected.includes(t.id)} open={open} group={group} onSelect={onSelect} />
            </div>
          )))}
          {buses.map((b, i) => { const x = busX + i * STEP; return x / STEP < view.from - 1 || x / STEP > view.to ? null : (
            <div key={b.id} className="absolute top-0 bottom-0" style={{ transform: `translateX(${x}px)`, width: W }}>
              <Strip strip={b} project={project} bus color={b.color ?? BUS_COLOR} index={i} height={inner} slots={slots} selected={false} open={open} group={NONE} onSelect={onSelect} />
            </div>
          ) })}
          <button className="absolute top-0 bottom-0 w-[74px] rounded-xl border border-dashed border-[var(--border)] text-[11px] text-text-muted hover:text-text-primary hover:bg-[var(--fill)] flex flex-col items-center justify-center gap-1" style={{ left: busX + buses.length * STEP }} title="A strip of its own to play lanes through or send them to" onClick={() => api.commit(addBus(api.get(), 'Bus').project, 'New bus')}><Plus size={15} /> Bus</button>
        </div>
      </div>
      <MasterStrip project={project} height={inner} open={open} />
    </div>
  )
}
const NONE: readonly string[] = []
