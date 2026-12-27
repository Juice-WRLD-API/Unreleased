// Mixes the song by itself, to a sound you pick or to match the original bounce.
import React, { useMemo, useRef, useState } from 'react'
import { AudioWaveform, Check, Disc3, Loader2, MicVocal, Moon, Pause, Play, Radio, Sparkles, Wand2, Zap } from 'lucide-react'
import { errorMessage } from '../../lib/format'
import { formatTime, type SmProject } from '../../lib/sessionMaker'
import { PARTS, VIBES, autoMix, guessParts, type MixNote, type MixPlan, type Part } from '../../lib/studio/automix'
import type { Sound } from '../../lib/studio/exporters'
import { NOTE_NAMES, SCALES } from '../../lib/studio/effects'
import { projectKey } from '../../lib/studio/mixSpec'
import { GlassSegmented } from '../GlassSegmented'
import ThemedSelect from '../ThemedSelect'
import { Toggle } from '../SettingsRow'
import { MiniSlider } from './controls'
import { laneColor } from './shared'
import { StudioDialog, plainBtn, primaryBtn } from './Dialog'
import { input } from './ui'

const ICONS: Record<string, React.ElementType> = { clean: Sparkles, radio: Radio, dreamy: AudioWaveform, dark: Moon, raw: Zap, original: Disc3 }
const KEY = 'sm-automix'
type Choice = Pick<MixPlan, 'vibe' | 'voice' | 'space' | 'tune' | 'even'>
const DEFAULTS: Choice = { vibe: 'clean', voice: 0, space: 1, tune: false, even: true }
const last = (): Choice => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Choice> } } catch { return DEFAULTS } }

const Row = ({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }): JSX.Element => (
  <div className="flex items-center gap-4 min-h-10">
    <div className="flex-1 min-w-0"><div className="text-[13px] text-text-primary">{label}</div>{hint && <div className="text-[11px] leading-snug text-text-muted">{hint}</div>}</div>
    {children}
  </div>
)

export function AutoMixDialog({ project, takeName, playing, reference, load, onPlay, onMixed, onBefore, onClose }: {
  project: SmProject
  takeName: (id: string) => string | undefined
  playing: boolean
  /** The original to match, lined up with the song; null when the song has none picked. */
  reference: { name: string; load: () => Promise<{ sound: Sound; offset: number }> } | null
  load: (p: SmProject) => Promise<Map<string, AudioBuffer>>
  onPlay: () => void
  onMixed: (p: SmProject, what: string) => void
  /** Switches between how it was (true) and the new mix. */
  onBefore: (before: boolean) => void
  onClose: () => void
}): JSX.Element {
  const [c, setC] = useState((): Choice => { const l = last(); return { ...l, vibe: l.vibe === 'original' && !reference ? 'clean' : l.vibe } })
  const [parts, setParts] = useState<Record<string, Part>>(() => guessParts(project, takeName))
  const [step, setStep] = useState<{ what: string; done: number } | null>(null)
  const [notes, setNotes] = useState<MixNote[] | null>(null)
  const [before, setBefore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const stop = useRef<AbortController | null>(null)
  const set = (patch: Partial<Choice>): void => { const next = { ...c, ...patch }; setC(next); try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* storage off */ } }

  const lanes = useMemo(() => project.tracks.filter((t) => t.clips.some((x) => !x.muted)), [project.tracks])
  const some = lanes.some((t) => (parts[t.id] ?? 'skip') !== 'skip'), voices = lanes.some((t) => ['lead', 'double', 'adlib', 'harmony'].includes(parts[t.id])), under = lanes.some((t) => parts[t.id] === 'beat' || parts[t.id] === 'sound')
  const key = projectKey(project)
  const vibes = [...VIBES.map((v) => ({ id: v.id as MixPlan['vibe'], name: v.name, hint: v.hint, off: '' })), {
    id: 'original' as const, name: 'Like the original', hint: reference ? `Does what was done on ${reference.name}` : '', off: !reference ? 'Pick the original under A/B first' : !voices || !under ? 'Needs a beat and a voice on the timeline' : '',
  }]
  const picked = vibes.find((v) => v.id === c.vibe)!, ready = some && !picked.off

  const go = async (): Promise<void> => {
    if (stop.current || !ready) return
    const abort = (stop.current = new AbortController())
    setError(null); setNotes(null); setBefore(false); setStep({ what: 'Loading the takes', done: 0 })
    try {
      const buffers = await load(project), original = c.vibe === 'original' && reference ? await reference.load() : null
      if (abort.signal.aborted) return
      const done = await autoMix(project, (id) => buffers.get(id), { ...c, parts }, original, (what, x) => { if (!abort.signal.aborted) setStep({ what, done: x }) }, abort.signal)
      if (abort.signal.aborted) return
      onMixed(done.project, `Auto mix: ${picked.name}`)
      setNotes(done.notes)
    } catch (err) {
      if (!abort.signal.aborted) setError(errorMessage(err, 'The mix couldn’t be made'))
    } finally { stop.current = null; setStep(null) }
  }
  const cancel = (): void => { stop.current?.abort(); setStep(null) }
  const flip = (b: boolean): void => { if (b !== before) { setBefore(b); onBefore(b) } }

  return (
    <StudioDialog
      icon={Wand2} title="Auto mix" hint={notes ? picked.name : `${lanes.length} track${lanes.length === 1 ? '' : 's'}`} width="md:max-w-3xl" height="h-auto" onClose={() => { cancel(); onClose() }}
      footer={<>
        <div className="flex-1 min-w-0 flex items-center gap-3 text-xs text-text-muted">
          {step ? (
            <>
              <Loader2 size={14} className="animate-spin shrink-0" /><span className="truncate w-52 shrink-0">{step.what}…</span>
              <div className="flex-1 h-1 rounded-full bg-[var(--fill)] overflow-hidden"><div className="h-full w-full bg-accent origin-left transition-transform duration-200" style={{ transform: `scaleX(${step.done})` }} /></div>
            </>
          ) : error ? <span className="text-red-400">{error}</span>
            : notes ? (
              <>
                <button className={plainBtn} onClick={onPlay} >{playing ? <Pause size={14} /> : <Play size={14} />}{playing ? 'Pause' : 'Play'}</button>
                <GlassSegmented options={[{ value: 'before', label: 'Before' }, { value: 'after', label: 'After' }]} value={before ? 'before' : 'after'} onChange={(v) => flip(v === 'before')} ariaLabel="Compare" />
              </>
            ) : <span className="truncate">{!some ? 'Pick a part for at least one track.' : picked.off || 'Faders, effects and the master are set for you. One undo puts it all back.'}</span>}
        </div>
        {step ? <button className={plainBtn} onClick={cancel}>Stop</button> : notes ? (
          <>
            <button className={plainBtn} onClick={() => { if (!before) onBefore(true); setBefore(false); setNotes(null) }}>Try another</button>
            <button className={primaryBtn} onClick={onClose} autoFocus><Check size={15} /> {before ? 'Keep it as it was' : 'Keep it'}</button>
          </>
        ) : <button className={primaryBtn} onClick={() => void go()} disabled={!ready} autoFocus><Wand2 size={15} /> Mix it</button>}
      </>}
    >
      {notes ? (
        <div className="px-5 py-4 overflow-y-auto min-h-[300px] max-h-[520px]">
          <p className="text-xs text-text-muted pb-3">What it did. Everything is an ordinary setting in the mixer, so you can carry on from here.</p>
          <ul className="divide-y divide-[var(--border)]">
            {notes.map((n, i) => <li key={i} className="py-2.5 flex gap-4 text-[13px]"><span className="w-40 shrink-0 truncate font-medium text-text-primary">{n.name}</span><span className="flex-1 text-text-secondary leading-snug first-letter:uppercase">{n.text}</span></li>)}
          </ul>
        </div>
      ) : (
        <div className={`grid md:grid-cols-[1fr_330px] min-h-0 overflow-y-auto ${step ? 'pointer-events-none opacity-60' : ''}`} aria-busy={!!step}>
          <div className="px-5 py-4 min-w-0">
            <div role="radiogroup" aria-label="Sound" className="space-y-1">
              {vibes.map((v) => {
                const Icon = ICONS[v.id], on = c.vibe === v.id
                return (
                  <button key={v.id} role="radio" aria-checked={on} disabled={!!v.off} onClick={() => set({ vibe: v.id })} className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left transition-colors ${on ? 'bg-accent/15' : 'hover:bg-[var(--fill)]'} disabled:opacity-50 disabled:pointer-events-none`}>
                    <Icon size={17} className={`shrink-0 ${on ? 'text-accent' : 'text-text-muted'}`} />
                    <span className="flex-1 min-w-0"><span className={`block text-[13px] font-medium ${on ? 'text-accent' : 'text-text-primary'}`}>{v.name}</span><span className="block text-[11px] text-text-muted truncate">{v.off || v.hint}</span></span>
                    {on && <Check size={15} className="shrink-0 text-accent" />}
                  </button>
                )
              })}
            </div>
            <div className="mt-3 pt-3 border-t border-[var(--border)] space-y-1">
              <Row label="Voices" hint={c.voice === 0 ? 'Where this sound puts them' : `${Math.abs(c.voice).toFixed(1)} dB ${c.voice > 0 ? 'louder' : 'quieter'}`}><div className="w-36"><MiniSlider value={(c.voice + 6) / 12} def={0.5} centre={0.5} title="How loud the voices are" onChange={(x) => set({ voice: Math.round((x * 12 - 6) * 2) / 2 })} /></div></Row>
              <Row label="Room and echo" hint={c.space === 0 ? 'None' : c.space === 1 ? 'As this sound has it' : `${Math.round(c.space * 100)}%`}><div className="w-36"><MiniSlider value={c.space / 2} def={0.5} title="How much room and echo" onChange={(x) => set({ space: Math.round(x * 40) / 20 })} /></div></Row>
              <Row label="Even out the takes" hint="Quiet and loud clips on a voice come closer first"><Toggle on={c.even} onClick={() => set({ even: !c.even })} /></Row>
              <Row label="Tune the voices" hint={key ? `To ${NOTE_NAMES[key.key]} ${SCALES[key.scale]?.name.toLowerCase() ?? ''}` : 'To the nearest note. Set the song’s key for better results.'}><Toggle on={c.tune} onClick={() => set({ tune: !c.tune })} /></Row>
            </div>
          </div>
          <div className="border-t md:border-t-0 md:border-l border-[var(--border)] px-4 py-4 min-h-0">
            <div className="pb-2 text-[11px] text-text-muted">What each track is</div>
            <div className="space-y-1 overflow-y-auto max-h-[460px]">
              {lanes.map((t) => (
                <div key={t.id} className={`flex items-center gap-2 h-9 ${(parts[t.id] ?? 'skip') === 'skip' ? 'opacity-60' : ''}`}>
                  <span className="w-1 h-5 rounded-full shrink-0" style={{ background: laneColor(project, project.tracks.indexOf(t)) }} />
                  <span className="flex-1 min-w-0 truncate text-[13px] text-text-primary" title={t.name}>{t.name || 'Track'}{t.muted && <span className="text-text-muted"> (muted)</span>}</span>
                  <ThemedSelect value={parts[t.id] ?? 'skip'} onChange={(x) => setParts((cur) => ({ ...cur, [t.id]: x as Part }))} options={PARTS.map((x) => ({ value: x.id, label: x.name }))} className={`${input} w-32 flex items-center justify-between`} />
                </div>
              ))}
              {!lanes.length && <p className="py-6 text-center text-xs text-text-muted">Put some takes on the timeline first.</p>}
            </div>
            {lanes.length > 0 && <p className="pt-3 text-[11px] leading-snug text-text-muted"><MicVocal size={11} className="inline -mt-0.5 mr-1" />{formatTime(lanes.reduce((s, t) => (['lead', 'double', 'adlib', 'harmony'].includes(parts[t.id]) ? s + t.clips.reduce((n, x) => n + (x.muted ? 0 : x.length), 0) : s), 0))} of voices. Your own effects on these tracks are replaced; plug-ins stay.</p>}
          </div>
        </div>
      )}
    </StudioDialog>
  )
}
