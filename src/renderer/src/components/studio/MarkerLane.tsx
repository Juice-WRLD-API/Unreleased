// The song's sections and markers, above the lanes: double-click to name a part, drag to
// move it, click to go there, right-click to loop it, play it again or cut it out.
import React, { memo, useMemo, useState } from 'react'
import { ArrowRightToLine, Copy, Flag, Pencil, Play, Plus, Repeat, Scissors, Trash2 } from 'lucide-react'
import type { LoopRange, SmMarker, SmProject } from '../../lib/sessionMaker'
import { cutTime, dropMarker, insertTime, markerColor, patchMarker, repeatTime, sectionsOf } from '../../lib/studio/arrange'
import { TypeValue } from './controls'
import { useStudio } from './context'
import { sectionItems, swatch, swatches } from './menus'
import { MARKER_H } from './shared'
import { HEADER_W } from './ui'

export const MarkerLane = memo(function MarkerLane({ project, width, pps, end, snap, onSeek, onLoop, onPlay }: {
  project: SmProject; width: number; pps: number; end: number
  snap: (t: number, alt: boolean) => number
  onSeek: (t: number) => void; onLoop: (r: LoopRange) => void; onPlay: (t: number) => void
}): JSX.Element {
  const api = useStudio(), [naming, setNaming] = useState<string | null>(null)
  const sections = useMemo(() => sectionsOf(project, end), [project, end]), flags = (project.markers ?? []).filter((m) => !m.section)
  const add = (e: React.MouseEvent, at: () => number): void => { const r = e.currentTarget.getBoundingClientRect(); api.menu({ x: e.clientX || r.left, y: r.bottom + 2, title: 'Name this part', items: sectionItems(api.get, at, api.commit, setNaming) }) }
  const drag = (e: React.PointerEvent, m: SmMarker): void => {
    if (e.button !== 0 || naming === m.id) return
    e.stopPropagation()
    const x0 = e.clientX
    let moved = false
    const move = (ev: PointerEvent): void => {
      if (!moved && Math.abs(ev.clientX - x0) < 4) return
      moved = true
      api.live(patchMarker(api.get(), m.id, { at: Math.max(0, snap(m.at + (ev.clientX - x0) / pps, ev.altKey)) }), `Move ${m.name}`)
    }
    const up = (): void => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); if (moved) api.settle(); else onSeek(m.at) }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
  }
  /** Where on the timeline a click landed. */
  const lane = React.useRef<HTMLDivElement>(null)
  const timeAt = (e: React.MouseEvent): number => Math.max(0, snap((e.clientX - lane.current!.getBoundingClientRect().left) / pps, e.altKey))
  const menu = (e: React.MouseEvent, m: SmMarker, span?: { from: number; to: number }): void => {
    e.preventDefault(); e.stopPropagation()
    const bar = (project.bpm ? 60 / project.bpm : 0.5) * (project.beatsPerBar ?? 4), here = timeAt(e)
    api.menu({ x: e.clientX, y: e.clientY, title: m.name, items: [
      { icon: Play, label: 'Play from here', onSelect: () => onPlay(m.at) },
      !!span && { icon: Repeat, label: 'Loop it', onSelect: () => onLoop({ start: span.from, end: span.to }) },
      { icon: Pencil, label: 'Rename', onSelect: () => setNaming(m.id) },
      { icon: Plus, label: 'New part from here', children: sectionItems(api.get, () => here, api.commit, setNaming) },
      { icon: swatch(markerColor(m)), label: 'Color', children: swatches((c) => api.commit(patchMarker(api.get(), m.id, { color: c }), `Color ${m.name}`), m.color) },
      { icon: Flag, label: 'Name the whole part after it', checked: !!m.section, onSelect: () => api.commit(patchMarker(api.get(), m.id, { section: !m.section }), `Edit ${m.name}`) },
      !!span && 'divider',
      !!span && { icon: Copy, label: 'Play this part twice', hint: 'Copies everything in it and moves the rest along', onSelect: () => api.commit(repeatTime(api.get(), span.from, span.to), `Repeat ${m.name}`) },
      !!span && { icon: ArrowRightToLine, label: 'Make room before it', children: [1, 2, 4, 8].map((n) => ({ label: `${n} bar${n > 1 ? 's' : ''}`, onSelect: () => api.commit(insertTime(api.get(), m.at, bar * n), `Room before ${m.name}`) })) },
      !!span && { icon: Scissors, label: 'Cut this part out of the song', danger: true, onSelect: () => api.commit(cutTime(api.get(), span.from, span.to), `Cut out ${m.name}`) },
      'divider',
      { icon: Trash2, label: m.section ? 'Remove the name' : 'Delete the marker', danger: true, onSelect: () => api.commit(dropMarker(api.get(), m.id), `Delete ${m.name}`) },
    ] })
  }
  const nameField = (m: SmMarker): JSX.Element => <TypeValue text={m.name} className="w-24 h-4 px-1 text-[11px]" onDone={(v) => { setNaming(null); if (v?.trim()) api.commit(patchMarker(api.get(), m.id, { name: v.trim() }), `Rename ${m.name}`) }} />
  return (
    <div className="flex shrink-0" style={{ height: MARKER_H }}>
      <div className="sticky left-0 z-10 shrink-0 flex items-center justify-between pl-3 pr-1.5 bg-[var(--surface)] border-b border-r border-[var(--border)] text-[11px] text-text-muted" style={{ width: HEADER_W }}>
        Sections
        <button className="w-5 h-5 rounded flex items-center justify-center hover:text-text-primary hover:bg-[var(--fill)]" title="Name the part at the playhead" onClick={(e) => add(e, () => api.engine.position())}><Plus size={13} /></button>
      </div>
      <div
        ref={lane} className="group/k relative shrink-0 bg-[var(--surface)] border-b border-[var(--border)] overflow-clip" style={{ width }}
        onDoubleClick={(e) => { const t = timeAt(e); add(e, () => t) }}
        onContextMenu={(e) => { e.preventDefault(); const t = timeAt(e); add(e, () => t) }}
      >
        {!sections.length && !flags.length && <div className="sticky inline-block pl-2 leading-[21px] text-[11px] text-text-muted opacity-0 group-hover/k:opacity-100 transition-opacity pointer-events-none" style={{ left: HEADER_W }}>Double-click to name a part: verse, hook, bridge…</div>}
        {sections.map(({ m, from, to }) => (
          <div
            key={m.id} title={`${m.name} - click to go there, drag to move where it starts, double-click its name to rename it or further along to start another part`}
            className="absolute top-0.5 bottom-0.5 rounded-[5px] flex items-center px-1.5 cursor-pointer overflow-clip"
            style={{ left: from * pps, width: Math.max(4, (to - from) * pps - 2), background: `color-mix(in srgb, ${markerColor(m)} 26%, transparent)`, boxShadow: `inset 2px 0 0 ${markerColor(m)}` }}
            onPointerDown={(e) => drag(e, m)} onContextMenu={(e) => menu(e, m, { from, to })}
          >
            {naming === m.id ? nameField(m) : <span className="sticky truncate text-[11px] font-medium text-text-primary" style={{ left: HEADER_W + 6 }} onDoubleClick={(e) => { e.stopPropagation(); setNaming(m.id) }}>{m.name}</span>}
          </div>
        ))}
        {flags.map((m) => (
          <div key={m.id} title={`${m.name} - click to go there, drag to move it, right-click for more`} className="absolute top-0 bottom-0 flex items-center cursor-pointer" style={{ left: m.at * pps }} onPointerDown={(e) => drag(e, m)} onDoubleClick={(e) => { e.stopPropagation(); setNaming(m.id) }} onContextMenu={(e) => menu(e, m)}>
            <div className="w-0.5 h-full" style={{ background: markerColor(m) }} />
            {naming === m.id ? nameField(m) : <span className="max-w-[140px] truncate px-1 rounded-r text-[10.5px] leading-4 text-black font-medium" style={{ background: markerColor(m) }}>{m.name}</span>}
          </div>
        ))}
      </div>
    </div>
  )
})
