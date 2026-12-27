// An effect's own window: what it does drawn at the top, its knobs under it. Windows float
// over Studio, can be moved, and keep their place for the next effect of the same kind.
import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, Copy, Ellipsis, Power, RotateCcw, Save, Spline, Trash2, X } from 'lucide-react'
import type { SmProject } from '../../lib/sessionMaker'
import { autoOfHost, cloneRack, findEffect, patchEffect, presetParams, removeEffect, setParam, stripName } from '../../lib/studio/mix'
import { autoTarget, autoValue } from '../../lib/studio/automation'
import { fromKnob, fxDef, fxValue, readValue, showValue, toKnob, type FxParam, type FxPreset, type SmEffect } from '../../lib/studio/effects'
import { deletePreset, savedPresets, savePreset } from '../../lib/studio/racks'
import type { ContextMenuEntry } from '../ContextMenu'
import ThemedSelect from '../ThemedSelect'
import { useStudio } from './context'
import { Knob, TypeValue } from './controls'
import { CutIcon, DelayGraph, DriveGraph, EqGraph, NoteGraph, PulseGraph, ReductionGraph, ReverbGraph, SpectrumGraph, type GraphProps } from './graphs'
import { BANDS, rackClipboard } from './shared'
import { clamp, useFrame } from './ui'

/** What each effect has to show at the top of its window. */
const GRAPHS: Partial<Record<SmEffect['type'], (p: GraphProps) => JSX.Element>> = {
  eq: EqGraph, comp: ReductionGraph, gate: ReductionGraph, deess: ReductionGraph, limiter: ReductionGraph, tune: NoteGraph, harmony: NoteGraph,
  drive: DriveGraph, delay: DelayGraph, reverb: ReverbGraph, pump: PulseGraph, autopan: PulseGraph,
  exciter: SpectrumGraph, filter: SpectrumGraph, crush: SpectrumGraph, vinyl: SpectrumGraph, phaser: SpectrumGraph, flanger: SpectrumGraph,
}
const WIDTH: Partial<Record<SmEffect['type'], number>> = { eq: 700, harmony: 560, tune: 540, reverb: 520, delay: 540, comp: 500 }
/** Where each kind of effect's window was left. */
const places = new Map<string, { x: number; y: number }>()

function useEffectControls(project: SmProject, host: string, fx: SmEffect): {
  value: (id: string) => number; set: (patch: Record<string, number>) => void; done: () => void; automated: (to: string) => boolean
  follow: (to: string, q?: FxParam) => (() => number | null) | undefined
} {
  const api = useStudio(), def = fxDef(fx.type)!, auto = autoOfHost(project, host)
  const lineOf = (to: string): (typeof auto)[number] | undefined => auto.find((a) => a.to === to && !a.off && a.pts.length)
  const targetOf = (to: string): ReturnType<typeof autoTarget> => autoTarget({ rack: [fx], auto }, to, () => undefined, showValue)
  const now = (to: string): number | null => {
    const line = lineOf(to), target = line && targetOf(to)
    return line && target ? autoValue(line.pts, api.engine.position(), target) : null
  }
  return {
    value: (id) => { const q = def.params.find((x) => x.id === id); return q ? now(`fx:${fx.id}:${id}`) ?? fxValue(fx, q) : 0 },
    set: (patch) => {
      const p = api.get(), cur = findEffect(p, fx.id)
      if (!cur) return
      let next = cur.fx
      for (const [k, v] of Object.entries(patch)) next = { ...next, p: setParam(next, k, v) }
      api.live(patchEffect(p, cur.host, fx.id, { p: next.p }), `${def.name} on ${stripName(p, cur.host)}`)
    },
    done: api.settle,
    automated: (to) => !!lineOf(to),
    follow: (to, q) => (lineOf(to) ? () => { const v = now(to); return v == null ? null : q ? toKnob(q, v) : v } : undefined),
  }
}

/** One setting: a knob, a switch or a choice. */
function Param({ q, fx, host, project, size = 44 }: { q: FxParam; fx: SmEffect; host: string; project: SmProject; size?: number }): JSX.Element {
  const api = useStudio(), c = useEffectControls(project, host, fx), v = fxValue(fx, q), to = `fx:${fx.id}:${q.id}`
  const menu = (e: React.MouseEvent): void => {
    e.preventDefault(); e.stopPropagation()
    api.menu({ x: e.clientX, y: e.clientY, title: q.label, subtitle: showValue(q, v), items: [
      { icon: Spline, label: c.automated(to) ? 'Show its automation' : 'Automate it', onSelect: () => api.automate(host, to) },
      { icon: RotateCcw, label: `Back to ${showValue(q, q.def)}`, disabled: v === q.def, onSelect: () => { c.set({ [q.id]: q.def }); c.done() } },
    ] })
  }
  if (q.toggle) {
    return (
      <div className="flex flex-col items-center gap-1 min-w-[52px]" onContextMenu={menu}>
        <button
          role="switch" aria-checked={v > 0} aria-label={q.label} title={q.label}
          onClick={() => { c.set({ [q.id]: v > 0 ? 0 : 1 }); c.done() }}
          className={`relative my-2.5 w-9 h-5 rounded-full transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${v > 0 ? 'bg-accent' : 'bg-[var(--fill-strong)]'}`}
        ><span className={`absolute left-0.5 top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${v > 0 ? 'translate-x-4' : ''}`} />{c.automated(to) && <span className="absolute -right-1 -top-1 w-1.5 h-1.5 rounded-full bg-amber-400" />}</button>
        <span className="text-[10.5px] text-text-muted whitespace-nowrap">{q.label}</span>
      </div>
    )
  }
  if (q.options) {
    return (
      <div className="flex flex-col items-center gap-1" onContextMenu={menu}>
        <ThemedSelect
          value={String(Math.round(v))} options={q.options.map((o, i) => ({ value: String(i), label: o }))} title={q.label}
          onChange={(x) => { c.set({ [q.id]: Number(x) }); c.done() }}
          className="my-1.5 h-7 min-w-[76px] max-w-[132px] px-2 rounded-lg bg-[var(--fill-strong)] text-xs text-text-primary"
        />
        <span className="text-[10.5px] text-text-muted whitespace-nowrap">{q.label}</span>
      </div>
    )
  }
  return (
    <Knob
      size={size} value={toKnob(q, v)} def={toKnob(q, q.def)} label={q.label} text={showValue(q, v)}
      centre={q.min < 0 && q.max > 0 ? toKnob(q, 0) : 0} steps={q.step && (q.max - q.min) / q.step <= 60 ? Math.round((q.max - q.min) / q.step) : undefined}
      automated={c.automated(to)} follow={c.follow(to, q)}
      onChange={(x) => c.set({ [q.id]: fromKnob(q, x) })} onDone={c.done} onMenu={menu}
      onType={(t) => { const n = readValue(q, t); if (n == null) return false; c.set({ [q.id]: n }); return true }}
    />
  )
}

function Knobs({ fx, host, project, band, onBand }: { fx: SmEffect; host: string; project: SmProject; band: number; onBand: (i: number) => void }): JSX.Element {
  const def = fxDef(fx.type)!, by = (id: string): FxParam => def.params.find((x) => x.id === id)!
  const named = (id: string, label: string): FxParam => ({ ...by(id), label })
  const one = (q: FxParam, size?: number): JSX.Element => <Param key={q.id} q={q} fx={fx} host={host} project={project} size={size} />
  if (fx.type === 'eq') {
    const b = BANDS[band], used = (i: number): boolean => { const x = BANDS[i], q = by(x.on ?? x.gain!); return fxValue(fx, q) !== q.def }
    return (
      <div className="flex items-center gap-4">
        <div className="grid grid-cols-7 gap-1 flex-1" role="radiogroup" aria-label="Band">
          {BANDS.map((x, i) => (
            <button
              key={x.name} role="radio" aria-checked={i === band} title={x.name} onClick={() => onBand(i)}
              className={`h-[58px] rounded-lg flex flex-col items-center justify-center gap-1 text-[10.5px] transition-colors ${i === band ? 'bg-accent/20 text-text-primary ring-1 ring-inset ring-accent/50' : 'bg-[var(--fill)] text-text-muted hover:text-text-primary'}`}
            >
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${used(i) ? 'bg-accent text-white' : 'bg-[var(--fill-strong)]'}`}>{x.on ? <CutIcon high={i === 6} size={11} /> : i}</span>
              {x.name.replace(' shelf', '')}
            </button>
          ))}
        </div>
        <div className="flex items-start gap-3 min-w-[196px] justify-center">
          {b.on && one(named(b.on, 'On'))}
          {one(named(b.hz, 'Freq'))}
          {b.gain && one(named(b.gain, 'Gain'))}
          {b.q && one(named(b.q, 'Width'))}
          {band === 0 && one(by('slope'))}
        </div>
        <div className="pl-3 border-l border-[var(--border)]">{one(by('out'))}</div>
      </div>
    )
  }
  if (fx.type === 'harmony') {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-2">
          {['a', 'b', 'c'].map((k, i) => (
            <div key={k} className="rounded-lg bg-[var(--fill)] py-2">
              <div className="text-center text-[10.5px] font-medium text-text-secondary mb-1.5">Part {i + 1}</div>
              <div className="flex justify-center gap-2">{one(named(`${k}Step`, 'Steps'), 36)}{one(named(`${k}Level`, 'Level'), 36)}{one(named(`${k}Pan`, 'Pan'), 36)}</div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap justify-center gap-x-5 gap-y-3">{['key', 'scale', 'formant', 'lead', 'loose'].map((id) => one(by(id)))}</div>
      </div>
    )
  }
  return <div className="flex flex-wrap justify-center gap-x-5 gap-y-3.5">{def.params.filter((q) => !q.hidden).map((q) => one(q))}</div>
}

/** How much an effect turns down, as a thin bar and a number. */
export function Reduction({ id, className = 'w-24' }: { id: string; className?: string }): JSX.Element {
  const api = useStudio(), bar = useRef<HTMLDivElement>(null), num = useRef<HTMLSpanElement>(null), was = useRef(-1)
  useFrame(() => {
    const r = api.engine.playing ? Math.max(0, -api.engine.meters.effect(id)[0]) : 0, k = Math.round(r * 10)
    if (k === was.current) return
    was.current = k
    if (bar.current) bar.current.style.transform = `scaleX(${Math.min(1, r / 20)})`
    if (num.current) num.current.textContent = r > 0.05 ? `-${r.toFixed(1)} dB` : '0 dB'
  }, [id])
  return (
    <div className="flex items-center gap-2" title="How much it turns down right now">
      <div className={`${className} h-1.5 rounded-full bg-[var(--fill-strong)] overflow-hidden`}><div ref={bar} className="h-full origin-left bg-amber-400" style={{ transform: 'scaleX(0)' }} /></div>
      <span ref={num} className="w-12 text-[11px] tabular-nums text-text-muted">0 dB</span>
    </div>
  )
}

export const EffectWindow = memo(function EffectWindow({ fxId, project, index, front, onFront }: { fxId: string; project: SmProject; index: number; front: boolean; onFront: (id: string) => void }): JSX.Element | null {
  const api = useStudio()
  const found = findEffect(project, fxId)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const [naming, setNaming] = useState(false)
  const [band, setBand] = useState(3)
  const [picked, setPicked] = useState<string | null>(null)
  const [, redraw] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const type = found?.fx.type
  const width = (type && WIDTH[type]) || 440
  useEffect(() => { if (!found) api.closeFx(fxId) }, [found, api, fxId])
  useLayoutEffect(() => {
    const el = box.current
    if (!el || !type) return
    const keep = (p: { x: number; y: number }): { x: number; y: number } => ({ x: clamp(p.x, 8, Math.max(8, window.innerWidth - el.offsetWidth - 8)), y: clamp(p.y, 40, Math.max(40, window.innerHeight - el.offsetHeight - 8)) })
    // Beside the strip it was opened from, so the strip and its fader stay in sight.
    const strip = document.querySelector(`[data-strip="${CSS.escape(host)}"]`)?.getBoundingClientRect(), w = el.offsetWidth
    const beside = strip && (strip.right + 8 + w < window.innerWidth - 8 ? strip.right + 8 : strip.left - 8 - w > 8 ? strip.left - 8 - w : null)
    setAt(keep(places.get(type) ?? { x: beside ?? window.innerWidth / 2 - w / 2 + index * 28, y: Math.max(56, window.innerHeight / 2 - el.offsetHeight / 2 - 60 + index * 28) }))
    const fit = (): void => setAt((p) => p && keep(p))
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type])
  const presets = useMemo(() => (type ? [...fxDef(type)!.presets, ...savedPresets(type)] : []), [type, naming, picked])
  // Changing a knob means it's no longer that preset.
  const preset = picked != null ? presets.find((x) => x.name === picked) : undefined
  const same = preset && found && JSON.stringify(presetParams(found.fx, preset).p) === JSON.stringify({ ...found.fx.p })
  const controls = useEffectControls(project, found?.host ?? '', found?.fx ?? { id: '', type: 'utility' })
  if (!found) return null
  const { host, fx } = found, def = fxDef(fx.type)!, Graph = GRAPHS[fx.type], where = stripName(project, host), mix = fx.mix ?? def.mix ?? 1, mixTo = `mix:${fx.id}`
  const change = (patch: Parameters<typeof patchEffect>[3], what: string): void => api.commit(patchEffect(api.get(), host, fx.id, patch), what)
  const use = (x: FxPreset): void => { change(presetParams(fx, x), `${def.name}: ${x.name}`); setPicked(x.name) }
  const step = (by: number): void => { if (presets.length) { const i = presets.findIndex((x) => x.name === picked); use(presets[(i + by + presets.length) % presets.length]) } }
  const drag = (e: React.PointerEvent): void => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button,input,[role=slider]') || !at) return
    e.preventDefault()
    const dx = e.clientX - at.x, dy = e.clientY - at.y, w = box.current!.offsetWidth
    const move = (ev: PointerEvent): void => { const p = { x: clamp(ev.clientX - dx, 60 - w, window.innerWidth - 60), y: clamp(ev.clientY - dy, 32, window.innerHeight - 44) }; places.set(fx.type, p); setAt(p) }
    const up = (): void => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  const more = (e: React.MouseEvent): void => {
    const r = e.currentTarget.getBoundingClientRect(), mine = savedPresets(fx.type)
    const items: ContextMenuEntry[] = [
      { icon: Save, label: 'Save these settings…', onSelect: () => setNaming(true) },
      !!mine.length && { icon: Trash2, label: 'Delete a saved setting', children: mine.map((x) => ({ label: x.name, onSelect: () => { deletePreset(fx.type, x.name); redraw((n) => n + 1) } })) },
      { icon: RotateCcw, label: 'Back to how it starts', onSelect: () => { change({ p: undefined, mix: undefined }, `Reset ${def.name}`); setPicked(null) } },
      { icon: Copy, label: 'Copy', onSelect: () => { rackClipboard.held = { rack: cloneRack([fx]), from: where } } },
      'divider',
      { icon: Trash2, label: 'Remove', danger: true, onSelect: () => api.commit(removeEffect(api.get(), host, fx.id), `Remove ${def.name} from ${where}`) },
    ]
    api.menu({ x: r.right, y: r.bottom + 4, title: def.name, subtitle: where, items })
  }
  return createPortal(
    <div
      ref={box} role="dialog" aria-label={`${def.name} on ${where}`} data-studio-window tabIndex={-1}
      className={`fixed rounded-2xl border border-[var(--border)] modal-glass text-text-primary shadow-2xl outline-none animate-menu-pop ${front ? '' : 'opacity-95'}`}
      style={{ position: 'fixed', width, maxWidth: 'calc(100vw - 16px)', left: at?.x ?? 0, top: at?.y ?? 0, visibility: at ? 'visible' : 'hidden', zIndex: 120 + index }}
      onPointerDownCapture={() => onFront(fxId)}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); api.closeFx(fxId) } }}
    >
      <div className="flex items-center gap-1.5 pl-3 pr-2 h-11 cursor-grab active:cursor-grabbing select-none touch-none" onPointerDown={drag}>
        <button className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${fx.off ? 'text-text-muted hover:text-text-primary bg-[var(--fill)]' : 'text-white bg-accent'}`} title={fx.off ? 'Turn it on' : 'Turn it off'} aria-pressed={!fx.off} onClick={() => change({ off: !fx.off }, `${fx.off ? 'Turn on' : 'Turn off'} ${def.name}`)}><Power size={14} /></button>
        <div className="min-w-0 ml-1 leading-tight">
          <div className="text-[13px] font-semibold truncate">{def.name}</div>
          <div className="text-[11px] text-text-muted truncate">{where}</div>
        </div>
        <div className="flex-1" />
        {naming
          ? <TypeValue text={picked && !fxDef(fx.type)!.presets.some((x) => x.name === picked) ? picked : ''} className="w-40 h-7 px-2 text-xs" onDone={(v) => { setNaming(false); const name = v?.trim(); if (name) { savePreset(fx.type, { name, p: { ...fx.p }, ...(fx.mix != null ? { mix: fx.mix } : {}) }); setPicked(name) } }} />
          : !!presets.length && (
            <div className="flex items-center rounded-lg bg-[var(--fill)]">
              <button className="w-6 h-7 flex items-center justify-center text-text-muted hover:text-text-primary" title="Previous preset" onClick={() => step(-1)}><ChevronLeft size={14} /></button>
              <ThemedSelect value={same ? picked! : ''} placeholder="Presets" options={presets.map((x) => ({ value: x.name, label: x.name }))} onChange={(n) => { const x = presets.find((y) => y.name === n); if (x) use(x) }} className="h-7 w-[132px] px-1 text-xs text-text-primary" />
              <button className="w-6 h-7 flex items-center justify-center text-text-muted hover:text-text-primary" title="Next preset" onClick={() => step(1)}><ChevronRight size={14} /></button>
            </div>
          )}
        <button className="w-7 h-7 rounded-lg flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-[var(--fill)]" title="More" onClick={more}><Ellipsis size={15} /></button>
        <button className="w-7 h-7 rounded-lg flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-[var(--fill)]" title="Close (Esc)" onClick={() => api.closeFx(fxId)}><X size={15} /></button>
      </div>
      <div className={`px-3 pb-3 space-y-3 overflow-y-auto transition-opacity ${fx.off ? 'opacity-55' : ''}`} style={{ maxHeight: 'calc(100vh - 110px)' }}>
        {Graph && <Graph fx={fx} engine={api.engine} bpm={project.bpm ?? 120} value={controls.value} set={controls.set} done={controls.done} band={band} onBand={setBand} />}
        <Knobs fx={fx} host={host} project={project} band={band} onBand={setBand} />
        <div className="flex items-center gap-3 pt-2 border-t border-[var(--border)]">
          {def.meter === 'reduction' ? <Reduction id={fx.id} /> : <span className="text-[11px] text-text-muted truncate">{def.hint}</span>}
          <div className="flex-1" />
          <span className="text-[11px] text-text-muted" title="How much of the effect is heard against the dry sound">Mix</span>
          <Knob
            size={28} title="Mix" value={mix} def={def.mix ?? 1} text={`${Math.round(mix * 100)}%`} automated={controls.automated(mixTo)} follow={controls.follow(mixTo)}
            onChange={(x) => api.live(patchEffect(api.get(), host, fx.id, { mix: Math.round(x * 100) / 100 }), `${def.name} mix`)} onDone={api.settle}
            onMenu={(e) => { e.preventDefault(); api.menu({ x: e.clientX, y: e.clientY, title: 'Mix', items: [{ icon: Spline, label: controls.automated(mixTo) ? 'Show its automation' : 'Automate it', onSelect: () => api.automate(host, mixTo) }] }) }}
          />
          <span className="w-9 text-[11px] tabular-nums text-text-secondary">{Math.round(mix * 100)}%</span>
        </div>
      </div>
    </div>,
    document.body,
  )
})
