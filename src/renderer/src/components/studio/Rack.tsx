// A strip's effects in the order the sound goes through them. Click one to open it, drag
// to reorder or onto another strip (Ctrl copies it), right-click for the rest.
import React, { memo, useState } from 'react'
import { AppWindow, ArrowDown, ArrowUp, ClipboardPaste, Copy, CopyPlus, Plug, Plus, Power, Replace, Save, Trash2 } from 'lucide-react'
import type { SmProject, SmTrack } from '../../lib/sessionMaker'
import { editTracksFx } from '../../lib/sessionMaker'
import { addEffect, cloneRack, findEffect, moveEffect, patchEffect, presetParams, rackOf, removeEffect, stripName, withRack } from '../../lib/studio/mix'
import { fxDef, type SmEffect } from '../../lib/studio/effects'
import { savedPresets, saveRack } from '../../lib/studio/racks'
import { TypeValue } from './controls'
import { useStudio } from './context'
import { rackClipboard } from './shared'
import { GROUP_ICONS } from './EffectPicker'

const DRAG = 'text/x-studio-effect'

export const Rack = memo(function Rack({ host, project, open, slim = false }: { host: string; project: SmProject; open: readonly string[]; slim?: boolean }): JSX.Element {
  const api = useStudio(), rack = rackOf(project, host), name = stripName(project, host)
  const plugins = (project.tracks.find((t) => t.id === host) as SmTrack | undefined)?.plugins ?? []
  const vst = api.plugins()
  const [mark, setMark] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const paste = (index?: number): void => {
    const held = rackClipboard.held
    if (!held) return
    const cur = [...rackOf(api.get(), host)]
    cur.splice(index ?? cur.length, 0, ...cloneRack(held.rack))
    api.commit(withRack(api.get(), host, cur), `Paste effects onto ${name}`)
  }
  const pasteItem = (index?: number) => !!rackClipboard.held && { icon: ClipboardPaste, label: `Paste ${rackClipboard.held.rack.length > 1 ? `${rackClipboard.held.rack.length} effects` : fxDef(rackClipboard.held.rack[0]?.type)?.name ?? 'effect'} from ${rackClipboard.held.from}`, onSelect: () => paste(index) }
  const rackMenu = (e: React.MouseEvent): void => {
    e.preventDefault(); e.stopPropagation()
    const at = e.currentTarget.getBoundingClientRect(), anyOn = rack.some((f) => !f.off)
    api.menu({ x: e.clientX, y: e.clientY, title: 'Effects', subtitle: name, items: [
      { icon: Plus, label: 'Add an effect…', onSelect: () => api.pickFx(host, at) },
      pasteItem(),
      rack.length > 0 && { icon: Copy, label: 'Copy all of them', separatorBefore: true, onSelect: () => { rackClipboard.held = { rack: cloneRack(rack), from: name } } },
      rack.length > 0 && { icon: Save, label: 'Save as a rack…', onSelect: () => setSaving(true) },
      rack.length > 0 && { icon: Power, label: anyOn ? 'Turn them all off' : 'Turn them all on', onSelect: () => api.commit(withRack(api.get(), host, rackOf(api.get(), host).map(({ off: _, ...f }) => (anyOn ? { ...f, off: true } : f))), `${anyOn ? 'Turn off' : 'Turn on'} the effects on ${name}`) },
      rack.length > 0 && { icon: Trash2, label: 'Remove them all', danger: true, separatorBefore: true, onSelect: () => api.commit(withRack(api.get(), host, []), `Clear the effects on ${name}`) },
    ] })
  }
  const fxMenu = (e: React.MouseEvent, fx: SmEffect, i: number): void => {
    e.preventDefault(); e.stopPropagation()
    const def = fxDef(fx.type)!, at = e.currentTarget.getBoundingClientRect(), presets = [...def.presets, ...savedPresets(fx.type)]
    api.menu({ x: e.clientX, y: e.clientY, title: def.name, subtitle: name, items: [
      { icon: AppWindow, label: 'Open', onSelect: () => api.openFx(fx.id) },
      { icon: Power, label: fx.off ? 'Turn on' : 'Turn off', onSelect: () => toggle(fx) },
      presets.length > 0 && { icon: Save, label: 'Presets', children: presets.map((x) => ({ label: x.name, onSelect: () => api.commit(patchEffect(api.get(), host, fx.id, presetParams(fx, x)), `${def.name}: ${x.name}`) })) },
      'divider',
      { icon: Copy, label: 'Copy', onSelect: () => { rackClipboard.held = { rack: cloneRack([fx]), from: name } } },
      pasteItem(i + 1),
      { icon: CopyPlus, label: 'Duplicate', onSelect: () => api.commit(addEffect(api.get(), host, cloneRack([fx])[0], i + 1), `Duplicate ${def.name}`) },
      { icon: Replace, label: 'Add one before it…', onSelect: () => api.pickFx(host, at, i) },
      { icon: ArrowUp, label: 'Move earlier', disabled: i === 0, onSelect: () => api.commit(moveEffect(api.get(), host, fx.id, host, i - 1), `Move ${def.name}`) },
      { icon: ArrowDown, label: 'Move later', disabled: i === rack.length - 1, onSelect: () => api.commit(moveEffect(api.get(), host, fx.id, host, i + 2), `Move ${def.name}`) },
      'divider',
      { icon: Trash2, label: 'Remove', danger: true, onSelect: () => api.commit(removeEffect(api.get(), host, fx.id), `Remove ${def.name} from ${name}`) },
    ] })
  }
  const toggle = (fx: SmEffect): void => api.commit(patchEffect(api.get(), host, fx.id, { off: !fx.off }), `${fx.off ? 'Turn on' : 'Turn off'} ${fxDef(fx.type)!.name}`)
  const slotAt = (e: React.DragEvent): number => {
    const rows = [...(e.currentTarget as HTMLElement).querySelectorAll('[data-fx-row]')]
    const i = rows.findIndex((r) => { const b = r.getBoundingClientRect(); return e.clientY < b.top + b.height / 2 })
    return i < 0 ? rows.length : i
  }
  const row = `group/r relative flex items-center rounded-md ${slim ? 'h-[22px]' : 'h-8'}`
  return (
    <div
      className={`flex flex-col ${slim ? 'gap-[3px] min-h-full' : 'gap-1'}`}
      onContextMenu={rackMenu}
      onDragOver={(e) => { if (!e.dataTransfer.types.includes(DRAG)) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = e.ctrlKey ? 'copy' : 'move'; const at = slotAt(e); if (at !== mark) setMark(at) }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setMark(null) }}
      onDrop={(e) => {
        const id = e.dataTransfer.getData(DRAG)
        if (!id) return
        e.preventDefault(); e.stopPropagation(); setMark(null)
        const p = api.get(), found = findEffect(p, id), at = slotAt(e)
        if (!found) return
        const what = fxDef(found.fx.type)!.name
        if (e.ctrlKey) api.commit(addEffect(p, host, cloneRack([found.fx])[0], at), `Copy ${what} to ${name}`)
        else api.commit(moveEffect(p, found.host, id, host, at), found.host === host ? `Move ${what}` : `Move ${what} to ${name}`)
      }}
    >
      {saving && <TypeValue text="" className="w-full h-6 px-1.5 text-xs" onDone={(v) => { setSaving(false); if (v?.trim()) saveRack(v.trim(), cloneRack(rack)) }} />}
      {plugins.map((pl) => (
        <div key={pl.id} className={`${row} bg-[var(--fill)]`} title={`${pl.name}: plug-ins come before Studio’s own effects`}>
          <button className={`${slim ? 'w-5' : 'w-7'} h-full shrink-0 flex items-center justify-center ${pl.bypass ? 'text-text-muted' : 'text-accent'}`} title={pl.bypass ? 'Turn on' : 'Turn off'} onClick={() => api.commit(editTracksFx(api.get(), [host], { kind: 'bypassPlugin', id: pl.id, bypass: !pl.bypass }), `${pl.bypass ? 'Turn on' : 'Turn off'} ${pl.name}`)}><Plug size={slim ? 11 : 13} /></button>
          <button className={`flex-1 min-w-0 h-full pr-1.5 text-left truncate ${slim ? 'text-[11px]' : 'text-[13px]'} ${pl.bypass ? 'text-text-muted line-through' : 'text-text-primary'}`} onClick={() => vst?.edit([host], pl, name)}>{pl.name}</button>
        </div>
      ))}
      {rack.map((fx, i) => {
        const def = fxDef(fx.type), Icon = def ? GROUP_ICONS[def.group] : Plug
        if (!def) return null
        return (
          <div
            key={fx.id} data-fx-row draggable className={`${row} transition-colors ${open.includes(fx.id) ? 'bg-accent/20' : 'bg-[var(--fill)] hover:bg-[var(--fill-strong)]'}`}
            onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData(DRAG, fx.id); e.dataTransfer.effectAllowed = 'copyMove' }}
            onDragEnd={() => setMark(null)} onContextMenu={(e) => fxMenu(e, fx, i)}
          >
            {mark === i && <div className="absolute -top-[2px] left-0 right-0 h-0.5 rounded-full bg-accent" />}
            {mark === rack.length && i === rack.length - 1 && <div className="absolute -bottom-[2px] left-0 right-0 h-0.5 rounded-full bg-accent" />}
            <button className={`${slim ? 'w-5' : 'w-7'} h-full shrink-0 flex items-center justify-center transition-colors ${fx.off ? 'text-text-muted opacity-60' : 'text-accent'}`} title={fx.off ? 'Turn on' : 'Turn off'} aria-label={`${fx.off ? 'Turn on' : 'Turn off'} ${def.name}`} onClick={() => toggle(fx)}><Icon size={slim ? 11 : 13} /></button>
            <button className={`flex-1 min-w-0 h-full pr-1.5 text-left truncate ${slim ? 'text-[11px]' : 'text-[13px]'} ${fx.off ? 'text-text-muted line-through' : 'text-text-primary'}`} title={`${def.name}: ${def.hint}`} onClick={() => api.openFx(fx.id)}>{def.name}</button>
            {!slim && fx.mix != null && fx.mix < 1 && <span className="pr-2 text-[11px] tabular-nums text-text-muted">{Math.round(fx.mix * 100)}%</span>}
            {!slim && <button className="w-7 h-full shrink-0 flex items-center justify-center text-text-muted opacity-0 group-hover/r:opacity-100 focus-visible:opacity-100 hover:text-red-400" title={`Remove ${def.name}`} onClick={() => api.commit(removeEffect(api.get(), host, fx.id), `Remove ${def.name} from ${name}`)}><Trash2 size={13} /></button>}
          </div>
        )
      })}
      <button
        className={`relative flex items-center gap-1 rounded-md text-text-muted hover:text-text-primary hover:bg-[var(--fill)] transition-colors ${slim ? 'h-[22px] px-1 text-[11px]' : 'h-8 px-2 text-[13px]'}`}
        title={`Add an effect to ${name}`} onClick={(e) => api.pickFx(host, e.currentTarget.getBoundingClientRect())}
      >
        {mark === 0 && !rack.length && <div className="absolute top-0 left-0 right-0 h-0.5 rounded-full bg-accent" />}
        <Plus size={slim ? 12 : 14} /> {slim && (rack.length || plugins.length) ? '' : 'Effect'}
      </button>
    </div>
  )
})
