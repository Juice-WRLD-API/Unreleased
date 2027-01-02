// Menu entries used in more than one place.
import React from 'react'
import { Flag, Pencil } from 'lucide-react'
import type { SmProject } from '../../lib/sessionMaker'
import type { ContextMenuEntry } from '../ContextMenu'
import { SECTION_NAMES, addMarker, markerColor, sectionName } from '../../lib/studio/arrange'
import { autoChoices, autoTarget, type AutoTarget } from '../../lib/studio/automation'
import { showValue } from '../../lib/studio/effects'
import { MASTER, hostOf, isBus } from '../../lib/studio/mix'
import { TRACK_COLORS } from './ui'

/** Colours to pick from. */
export const swatches = (pick: (c: string | undefined) => void, now?: string): ContextMenuEntry[] => [
  ...[...TRACK_COLORS, '#f87171', '#94a3b8'].map((c) => ({ label: COLOR_NAMES[c] ?? c, icon: swatch(c), checked: now === c, onSelect: () => pick(c) })),
  { label: 'As usual', separatorBefore: true, checked: !now, onSelect: () => pick(undefined) },
]
const COLOR_NAMES: Record<string, string> = { '#a78bfa': 'Purple', '#60a5fa': 'Blue', '#34d399': 'Green', '#fbbf24': 'Yellow', '#f472b6': 'Pink', '#22d3ee': 'Cyan', '#fb923c': 'Orange', '#a3e635': 'Lime', '#f87171': 'Red', '#94a3b8': 'Grey' }
const made = new Map<string, React.ElementType>()
export function swatch(color: string): React.ElementType {
  let s = made.get(color)
  if (!s) { s = () => <span className="w-3 h-3 rounded-full shrink-0" style={{ background: color }} />; made.set(color, s) }
  return s
}

/** What the section menu and the lane's own plus offer. */
export function sectionItems(get: () => SmProject, at: () => number, commit: (p: SmProject, what: string) => void, rename: (id: string) => void): ContextMenuEntry[] {
  return [
    ...SECTION_NAMES.map((n) => ({ icon: swatch(markerColor({ id: '', at: 0, name: n })), label: n, onSelect: () => { const p = get(); commit(addMarker(p, at(), { name: sectionName(p, n), section: true }).project, `Add ${n}`) } })),
    { icon: Pencil, label: 'Another name…', onSelect: () => { const r = addMarker(get(), at(), { name: 'Section', section: true }); commit(r.project, 'Add a section'); rename(r.id) } },
    { icon: Flag, label: 'Marker', kbd: ['Shift', 'M'], separatorBefore: true, onSelect: () => commit(addMarker(get(), at()).project, 'Add a marker') },
  ]
}

/** What to call a control and how it moves; null when it's gone. */
export const targetOf = (p: SmProject, host: string, to: string): AutoTarget | null => autoTarget(hostOf(p, host), to, (id) => p.buses?.find((b) => b.id === id)?.name, showValue)

/** A submenu of everything on a strip that can be automated. */
export function autoMenu(p: SmProject, host: string, pick: (to: string) => void): ContextMenuEntry[] {
  const mine = new Set(hostOf(p, host).auto?.map((a) => a.to))
  return autoChoices(hostOf(p, host), (p.buses ?? []).filter((b) => b.id !== host), host !== MASTER && !isBus(p, host)).map((g) => ({
    label: g.group, children: g.items.map((x) => ({ label: x.name, checked: mine.has(x.to), onSelect: () => pick(x.to) })),
  }))
}
