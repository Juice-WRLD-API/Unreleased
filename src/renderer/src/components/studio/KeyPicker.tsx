// The song's key: what new Tune and Harmony effects start in, picked by hand or heard from the beat.
import { useCallback, useState } from 'react'
import { ChevronDown, Ear, Loader2, Music } from 'lucide-react'
import { NOTE_NAMES, SCALES, scaleMask } from '../../lib/studio/effects'
import type { SmProject } from '../../lib/sessionMaker'
import ThemedSelect from '../ThemedSelect'
import { Popover } from './Popover'
import { btn, input, Word } from './ui'

const SHORT: Record<string, string> = { Minor: 'm', Major: '' }
export function KeyPicker({ value, onPick, onFind }: { value: SmProject['key']; onPick: (k: SmProject['key'] | undefined) => void; /** Works it out from the beat. */ onFind: () => Promise<void> }): JSX.Element {
  const [at, setAt] = useState<HTMLElement | null>(null), [finding, setFinding] = useState(false)
  const close = useCallback(() => setAt(null), [])
  const scale = value?.scale ?? 0, mask = value ? scaleMask(value.root, value.scale) : 0
  const name = value && SCALES[scale] ? `${NOTE_NAMES[value.root]}${SHORT[SCALES[scale].name] ?? ` ${SCALES[scale].name.toLowerCase()}`}` : 'Key'
  return (
    <>
      <button className={`${btn} ${value ? '' : 'text-text-muted'}`} title="The song’s key: Tune, Harmony and auto mix follow it" aria-expanded={!!at} onClick={(e) => { const el = e.currentTarget; setAt((cur) => (cur ? null : el)) }}><Music size={14} /> {value ? name : <Word>{name}</Word>} <ChevronDown size={12} /></button>
      {at && (
        <Popover anchor={at} label="Key" width={268} onClose={close}>
          <div className="p-3 space-y-3">
            <div className="grid grid-cols-6 gap-1" role="radiogroup" aria-label="Key">
              {NOTE_NAMES.map((n, i) => {
                const on = value?.root === i, inKey = !on && !!(mask & (1 << i))
                return <button key={n} role="radio" aria-checked={on} onClick={() => onPick({ root: i, scale })} className={`h-9 rounded-lg text-[13px] font-medium transition-colors ${on ? 'bg-accent text-white' : inKey ? 'bg-accent/15 text-text-primary' : 'bg-[var(--fill)] text-text-secondary hover:text-text-primary'}`} title={inKey ? `${n} is in this key` : n}>{n}</button>
              })}
            </div>
            <ThemedSelect value={String(scale)} onChange={(v) => onPick({ root: value?.root ?? 0, scale: Number(v) })} options={SCALES.map((s, i) => ({ value: String(i), label: s.name }))} className={`${input} w-full flex items-center justify-between`} />
            <div className="flex items-center gap-1.5">
              <button className={`${btn} flex-1 bg-[var(--fill)]`} disabled={finding} title="Listens to the beat and picks the key it’s most likely in" onClick={() => { setFinding(true); void onFind().finally(() => setFinding(false)) }}>{finding ? <Loader2 size={14} className="animate-spin" /> : <Ear size={14} />} Hear it from the beat</button>
              {value && <button className={btn} onClick={() => { onPick(undefined); close() }}>Clear</button>}
            </div>
          </div>
        </Popover>
      )}
    </>
  )
}
