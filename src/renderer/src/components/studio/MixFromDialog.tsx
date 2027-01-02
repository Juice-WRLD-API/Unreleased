// Puts the mix of another project, or a template's, on this song.
import { useMemo, useState } from 'react'
import { Check, LayoutTemplate, Layers, SlidersVertical } from 'lucide-react'
import { hasEffects, loadProjects, type SmProject } from '../../lib/sessionMaker'
import { hasMix } from '../../lib/studio/mix'
import { READY_TEMPLATES, mixFrom, pairLanes, savedTemplates, setupOf, type Setup } from '../../lib/studio/templates'
import ThemedSelect from '../ThemedSelect'
import { Toggle } from '../SettingsRow'
import { StudioDialog, primaryBtn } from './Dialog'
import { laneColor } from './shared'
import { input } from './ui'

interface Source { id: string; name: string; hint: string; icon: React.ElementType; setup: () => Setup }

const isMixed = (p: SmProject): boolean => p.tracks.some((t) => hasEffects(t) || hasMix(t) || t.gain !== 1 || !!t.pan) || !!p.masterRack?.length
const tracksOf = (n: number): string => `${n} track${n === 1 ? '' : 's'}`

export function MixFromDialog({ project, onDone, onClose }: { project: SmProject; onDone: (p: SmProject, what: string) => void; onClose: () => void }): JSX.Element {
  const groups = useMemo((): { name: string; items: Source[] }[] => [
    { name: 'Your projects', items: loadProjects().filter((p) => p.id !== project.id && isMixed(p)).map((p) => ({ id: p.id, name: p.name, hint: `${tracksOf(p.tracks.length)}${p.buses?.length ? ` · ${p.buses.length} bus${p.buses.length === 1 ? '' : 'es'}` : ''}`, icon: Layers, setup: () => setupOf(p) })) },
    { name: 'Your templates', items: savedTemplates().map((t) => ({ id: t.id, name: t.name, hint: tracksOf(t.setup.tracks.length), icon: LayoutTemplate, setup: () => t.setup })) },
    { name: 'Ready-made', items: READY_TEMPLATES.map((t) => ({ id: t.id, name: t.name, hint: t.hint, icon: LayoutTemplate, setup: t.make })) },
  ].filter((g) => g.items.length), [project.id])
  const [picked, setPicked] = useState<{ source: Source; setup: Setup }>(() => { const source = groups[0].items[0]; return { source, setup: source.setup() } })
  const [pairs, setPairs] = useState(() => pairLanes(project, picked.setup))
  const [master, setMaster] = useState(true)
  const pick = (source: Source): void => { const setup = source.setup(); setPicked({ source, setup }); setPairs(pairLanes(project, setup)) }
  const n = Object.values(pairs).filter(Boolean).length

  return (
    <StudioDialog
      icon={SlidersVertical} title="Use another mix" width="md:max-w-3xl" height="h-[560px]" onClose={onClose}
      footer={<>
        <span className="flex-1 min-w-0 truncate text-xs text-text-muted">{n ? 'Faders, effects, sends and buses come over. Clips stay as they are, and one undo puts the mix back.' : 'Pick a track to mix like for at least one of yours.'}</span>
        <button className={primaryBtn} disabled={!n && !master} autoFocus onClick={() => { onDone(mixFrom(project, picked.setup, pairs, master), `Mix from ${picked.source.name}`); onClose() }}><Check size={15} /> Use it</button>
      </>}
    >
      <div className="flex-1 min-h-0 grid md:grid-cols-[270px_1fr]">
        <div role="radiogroup" aria-label="Mix to use" className="min-h-0 overflow-y-auto px-3 py-3 md:border-r border-[var(--border)]">
          {groups.map((g) => (
            <div key={g.name} className="pb-3">
              <div className="px-2 pb-1 text-[11px] text-text-muted">{g.name}</div>
              {g.items.map((s) => {
                const on = s.id === picked.source.id
                return (
                  <button key={s.id} role="radio" aria-checked={on} onClick={() => pick(s)} className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-left transition-colors ${on ? 'bg-accent/15' : 'hover:bg-[var(--fill)]'}`}>
                    <s.icon size={15} className={`shrink-0 ${on ? 'text-accent' : 'text-text-muted'}`} />
                    <span className="flex-1 min-w-0"><span className={`block truncate text-[13px] ${on ? 'text-accent font-medium' : 'text-text-primary'}`}>{s.name}</span><span className="block truncate text-[11px] text-text-muted" title={s.hint}>{s.hint}</span></span>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
        <div className="min-h-0 overflow-y-auto px-5 py-3">
          <div className="flex pb-1 text-[11px] text-text-muted"><span className="flex-1">Your track</span><span className="w-52">Mixed like</span></div>
          {project.tracks.map((t, i) => (
            <div key={t.id} className={`flex items-center gap-2.5 h-10 ${pairs[t.id] ? '' : 'opacity-60'}`}>
              <span className="w-1 h-5 rounded-full shrink-0" style={{ background: laneColor(project, i) }} />
              <span className="flex-1 min-w-0 truncate text-[13px] text-text-primary" title={t.name}>{t.name || 'Track'}</span>
              <ThemedSelect value={pairs[t.id] ?? ''} onChange={(v) => setPairs((cur) => ({ ...cur, [t.id]: v }))} title={`Mix ${t.name} like`} className={`${input} w-52 flex items-center`} options={[{ value: '', label: 'Leave as it is' }, ...picked.setup.tracks.map((x) => ({ value: x.id, label: x.name || 'Track' }))]} />
            </div>
          ))}
          <div className="mt-2 pt-2 border-t border-[var(--border)] flex items-center gap-4 min-h-10">
            <span className="flex-1 text-[13px] text-text-primary">Master too</span><Toggle on={master} onClick={() => setMaster(!master)} />
          </div>
        </div>
      </div>
    </StudioDialog>
  )
}
