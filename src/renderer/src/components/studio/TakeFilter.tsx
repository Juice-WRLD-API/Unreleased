// How the bin is shown: which takes, in what order, in what groups.
import React, { useCallback, useState } from 'react'
import { Loader2, SlidersHorizontal } from 'lucide-react'
import { GROUPS, PLAIN_VIEW, SORTS, filtersOf, partPlural, takePart, type TakeGroup, type TakeSort, type TakeView } from '../../lib/studio/takeInfo'
import type { Part } from '../../lib/studio/automix'
import type { Take } from '../../lib/sessionMaker'
import ThemedSelect from '../ThemedSelect'
import { Toggle } from '../SettingsRow'
import { Popover } from './Popover'
import { btn, input } from './ui'

function Check({ on, name, does, onChange }: { on: boolean; name: string; does: string; onChange: () => void }): JSX.Element {
  return (
    <label className="flex items-center gap-3 cursor-pointer">
      <span className="flex-1 min-w-0"><span className="block text-[13px] text-text-primary">{name}</span><span className="block text-[11px] text-text-muted leading-snug">{does}</span></span>
      <Toggle on={on} onClick={onChange} />
    </label>
  )
}

export function TakeFilter({ view, onChange, takes, known, total, working, download }: {
  view: TakeView; onChange: (v: TakeView) => void; takes: readonly Take[]
  known: number; total: number; working: boolean; /** Gets the session onto this device, when it isn't. */ download?: React.ReactNode
}): JSX.Element {
  const [at, setAt] = useState<HTMLElement | null>(null), close = useCallback(() => setAt(null), [])
  const counts = new Map<Part, number>()
  for (const t of takes) if (t.kind === 'take' || t.kind === 'other') { const p = takePart(t); counts.set(p, (counts.get(p) ?? 0) + 1) }
  const on = filtersOf(view), changed = on > 0 || view.sort !== 'session' || view.group !== 'none'
  const pick = (p: Part): void => onChange({ ...view, parts: view.parts.includes(p) ? view.parts.filter((x) => x !== p) : [...view.parts, p] })
  return (
    <>
      <button className={`${btn} relative shrink-0 w-8 px-0 ${changed ? 'text-accent' : ''}`} title="Filter, sort and group the takes" aria-label="Filter, sort and group the takes" aria-expanded={!!at} onClick={(e) => { const el = e.currentTarget; setAt((c) => (c ? null : el)) }}>
        <SlidersHorizontal size={15} />
        {on > 0 && <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-accent" />}
      </button>
      {at && (
        <Popover anchor={at} label="Takes" width={272} onClose={close}>
          <div className="p-3.5 space-y-3.5">
            {counts.size > 1 && (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Kinds of takes">
                {[...counts].sort((a, b) => b[1] - a[1]).map(([p, n]) => (
                  <button key={p} aria-pressed={view.parts.includes(p)} onClick={() => pick(p)} className={`h-7 px-2.5 rounded-full text-xs transition-colors ${view.parts.includes(p) ? 'bg-accent text-white' : 'bg-[var(--fill)] text-text-secondary hover:text-text-primary'}`}>{partPlural(p)} <span className="tabular-nums opacity-70">{n}</span></button>
                ))}
              </div>
            )}
            <Check on={view.unused} name="Not used yet" does="Leaves out takes on the timeline" onChange={() => onChange({ ...view, unused: !view.unused })} />
            <Check on={view.tidy} name="Only full takes" does="Leaves out false starts, empty ones and copies" onChange={() => onChange({ ...view, tidy: !view.tidy })} />
            <div className="grid grid-cols-[3.5rem_1fr] items-center gap-y-2 text-xs text-text-muted">
              <span>Order</span><ThemedSelect value={view.sort} onChange={(v) => onChange({ ...view, sort: v as TakeSort })} options={SORTS.map((s) => ({ value: s.id, label: s.name }))} className={`${input} w-full flex items-center justify-between`} />
              <span>Groups</span><ThemedSelect value={view.group} onChange={(v) => onChange({ ...view, group: v as TakeGroup })} options={GROUPS.map((s) => ({ value: s.id, label: s.name }))} className={`${input} w-full flex items-center justify-between`} />
            </div>
            {total > 0 && known < total && (
              <div className="pt-3 border-t border-[var(--border)] text-[11px] leading-snug text-text-muted">
                {working
                  ? <span className="flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> Listening to the takes: <span className="tabular-nums">{known} of {total}</span></span>
                  : <>How much is sung, false starts and copies are known for {known} of {total} takes{download ? '. With the session on this device Studio checks them all.' : '.'}{download && <div className="mt-2">{download}</div>}</>}
              </div>
            )}
            {changed && <button className={`${btn} w-full bg-[var(--fill)]`} onClick={() => onChange(PLAIN_VIEW)}>Show everything as usual</button>}
          </div>
        </Popover>
      )}
    </>
  )
}
