// Adding to a rack: every effect by what it's for, ready-made racks, saved ones and the
// VST3 plug-ins, all found by typing. Arrows move, Enter adds.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AudioLines, Gauge, Layers, Loader2, Mic, Orbit, Plug, Search, Sparkles, Trash2, Waves, type LucideIcon } from 'lucide-react'
import { uid, type SmProject } from '../../lib/sessionMaker'
import { MASTER, addEffect, cloneRack, isBus, makeEffect, rackOf, stripName, withRack } from '../../lib/studio/mix'
import { searchEffects, type FxDef, type SmEffect } from '../../lib/studio/effects'
import { deleteRack, READY_RACKS, savedRacks } from '../../lib/studio/racks'
import { vstPlugins } from '../../lib/vstPlugins'
import { GlassSegmented } from '../GlassSegmented'
import { useStudio } from './context'
import { clamp } from './ui'

export const GROUP_ICONS: Record<FxDef['group'], LucideIcon> = { Voice: Mic, Tone: AudioLines, Level: Gauge, Space: Waves, Movement: Orbit, Color: Sparkles }
const GROUPS = Object.keys(GROUP_ICONS) as FxDef['group'][]
const W = 348, H = 440
type Tab = 'fx' | 'racks' | 'vst'
interface Row { key: string; name: string; hint?: string; icon: LucideIcon; heading?: string; add: () => void; remove?: () => void }

export function EffectPicker({ host, at, index, project, onClose }: { host: string; at: DOMRect; index?: number; project: SmProject; onClose: () => void }): JSX.Element {
  const api = useStudio()
  const [tab, setTab] = useState<Tab>('fx')
  const [query, setQuery] = useState('')
  const [hi, setHi] = useState(0)
  const [, redraw] = useState(0)
  const box = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null)
  const plugins = api.plugins(), lane = host !== MASTER && !isBus(project, host), canVst = lane && !!plugins
  const where = stripName(project, host)
  useEffect(() => { if (tab === 'vst' && plugins && !plugins.scan && !plugins.scanning) void vstPlugins.load() }, [tab, plugins])
  useEffect(() => {
    const down = (e: PointerEvent): void => { if (!box.current?.contains(e.target as Node)) onClose() }
    window.addEventListener('pointerdown', down, true)
    return () => window.removeEventListener('pointerdown', down, true)
  }, [onClose])

  const rows = useMemo<Row[]>(() => {
    const q = query.trim().toLowerCase()
    const put = (rack: SmEffect[], what: string, open: boolean): void => {
      const made = cloneRack(rack), p = api.get()
      if (made.length === 1) api.commit(addEffect(p, host, made[0], index), what)
      else { const cur = [...rackOf(p, host)]; cur.splice(index ?? cur.length, 0, ...made); api.commit(withRack(p, host, cur), what) }
      if (open) api.openFx(made[0].id)
      onClose()
    }
    const effects = (): Row[] => {
      const found = searchEffects(query), out: Row[] = []
      const row = (d: FxDef, heading?: string): Row => ({ key: d.type, name: d.name, hint: d.hint, icon: GROUP_ICONS[d.group], heading, add: () => put([makeEffect(api.get(), d.type)], `Add ${d.name} to ${where}`, true) })
      if (q) return found.map((d) => row(d))
      for (const g of GROUPS) found.filter((d) => d.group === g).forEach((d, i) => out.push(row(d, i ? undefined : g)))
      return out
    }
    const racks = (): Row[] => {
      const mine = savedRacks().filter((r) => r.name.toLowerCase().includes(q)), want = host === MASTER ? ['master'] : ['voice', 'beat']
      return [
        ...mine.map((r, i) => ({ key: r.id, name: r.name, hint: r.rack.map((f) => searchEffects('').find((d) => d.type === f.type)?.name).filter(Boolean).join(', '), icon: Layers, heading: i ? undefined : 'Yours', add: () => put(r.rack, `Add “${r.name}” to ${where}`, false), remove: () => { deleteRack(r.id); redraw((n) => n + 1) } })),
        ...READY_RACKS.filter((r) => want.includes(r.for) && `${r.name} ${r.hint}`.toLowerCase().includes(q)).map((r, i) => ({ key: r.name, name: r.name, hint: r.hint, icon: Layers, heading: i ? undefined : 'Ready-made', add: () => put(r.rack.map((f) => ({ ...makeEffect(api.get(), f.type), ...(f.mix != null ? { mix: f.mix } : {}), p: { ...makeEffect(api.get(), f.type).p, ...f.p } })), `Add “${r.name}” to ${where}`, false) })),
      ]
    }
    const vsts = (): Row[] => (plugins?.scan?.plugins ?? []).filter((x) => !x.hidden && `${x.name} ${x.vendor}`.toLowerCase().includes(q)).map((x) => ({
      key: `${x.path}|${x.cid}`, name: x.name, hint: x.vendor, icon: Plug,
      add: () => { api.addPlugin(host, { id: uid(), path: x.path, cid: x.cid, name: x.name, ...(x.vendor ? { vendor: x.vendor } : {}) }); onClose() },
    }))
    if (tab === 'racks') return racks()
    if (tab === 'vst') return vsts()
    // Typing searches everything at once.
    return q ? [...effects(), ...racks().map((r) => ({ ...r, heading: undefined })), ...(canVst ? vsts() : [])] : effects()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, tab, host, index, api, plugins?.scan, canVst, where, onClose, redraw])
  useEffect(() => { setHi(0) }, [query, tab])
  useLayoutEffect(() => { list.current?.querySelector('[data-hi]')?.scrollIntoView({ block: 'nearest' }) }, [hi])

  const left = clamp(at.right + 8 + W > window.innerWidth ? at.left - W - 8 : at.right + 8, 8, window.innerWidth - W - 8)
  const top = clamp(at.top - 60, 44, Math.max(44, window.innerHeight - H - 12))
  return createPortal(
    <div
      ref={box} data-studio-window role="dialog" aria-label={`Add an effect to ${where}`} className="modal-glass rounded-2xl border border-[var(--border)] shadow-2xl flex flex-col overflow-hidden animate-menu-pop text-text-primary"
      style={{ position: 'fixed', left, top, width: W, height: Math.min(H, window.innerHeight - 56), zIndex: 165 }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') onClose()
        else if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(rows.length - 1, h + 1)) }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)) }
        else if (e.key === 'Enter') { e.preventDefault(); rows[hi]?.add() }
      }}
    >
      <div className="shrink-0 p-2.5 space-y-2 border-b border-[var(--border)]">
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted" />
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Add to ${where}`} className="w-full h-8 pl-8 pr-2 rounded-lg bg-[var(--fill)] text-[13px] outline-none focus:ring-1 focus:ring-accent/60 placeholder:text-text-muted" />
        </div>
        <GlassSegmented<Tab> value={tab} onChange={setTab} options={[{ value: 'fx', label: 'Effects' }, { value: 'racks', label: 'Racks' }, ...(canVst ? [{ value: 'vst' as const, label: 'Plug-ins' }] : [])]} />
      </div>
      <div ref={list} className="flex-1 overflow-y-auto p-1.5" role="listbox">
        {rows.map((r, i) => (
          <React.Fragment key={r.key}>
            {r.heading && <div className="px-2 pt-2 pb-1 text-[11px] font-medium text-text-muted">{r.heading}</div>}
            <div
              role="option" aria-selected={i === hi} data-hi={i === hi ? '' : undefined}
              className={`group w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg cursor-pointer ${i === hi ? 'bg-[var(--fill-strong)]' : ''}`}
              onPointerMove={() => i !== hi && setHi(i)} onClick={r.add}
            >
              <r.icon size={15} className="shrink-0 text-accent" />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] leading-tight truncate">{r.name}</span>
                {r.hint && <span className="block text-[11px] leading-snug text-text-muted truncate">{r.hint}</span>}
              </span>
              {r.remove && <button className="w-6 h-6 rounded-md flex items-center justify-center text-text-muted opacity-0 group-hover:opacity-100 hover:text-red-400" title="Delete this rack" onClick={(e) => { e.stopPropagation(); r.remove!() }}><Trash2 size={13} /></button>}
            </div>
          </React.Fragment>
        ))}
        {!rows.length && (tab === 'vst' && plugins?.scanning
          ? <div className="flex items-center gap-2 px-2 py-4 text-xs text-text-muted"><Loader2 size={13} className="animate-spin" /> Looking for plug-ins…</div>
          : <div className="px-2 py-4 text-xs text-text-muted">{tab === 'vst' && !query ? 'No VST3 effects found. Add their folder in Settings → Plug-ins.' : `Nothing matches “${query}”.`}</div>)}
      </div>
    </div>,
    document.body,
  )
}

