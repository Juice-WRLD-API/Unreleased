// Saving a mix: as one file or in parts, in the format and loudness you need.
import React, { useMemo, useRef, useState } from 'react'
import { Check, Download, Loader2 } from 'lucide-react'
import { errorMessage } from '../../lib/format'
import { openZipTarget } from '../../lib/clientZip'
import { canEncodeMp3, formatTime, isBeatTrack, projectEnd, type LoopRange, type SmProject } from '../../lib/sessionMaker'
import { sectionsOf } from '../../lib/studio/arrange'
import { FILE_TYPES, fileNames, stemsOf, type FileType, type Level, type Split } from '../../lib/studio/exporters'
import { runExport } from '../../lib/studio/exportRun'
import { LOUDNESS_TARGETS, showLufs } from '../../lib/studio/loudness'
import { GlassSegmented } from '../GlassSegmented'
import ThemedSelect from '../ThemedSelect'
import { Toggle } from '../SettingsRow'
import { StudioDialog, plainBtn, primaryBtn } from './Dialog'
import { CommitNumber, input } from './ui'

const KEY = 'sm-export'
interface Choice { how: Split; type: FileType; rate: number; target: string; own: number; tail: boolean; master: boolean }
const DEFAULTS: Choice = { how: 'mix', type: 'wav24', rate: 48000, target: 'off', own: -12, tail: true, master: false }
function lastChoice(): Choice {
  try {
    const c = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } as Choice
    return { ...c, type: FILE_TYPES.some((t) => t.id === c.type && (t.id !== 'mp3' || canEncodeMp3())) ? c.type : 'wav24' }
  } catch { return DEFAULTS }
}

const HOW: { value: Split; label: string; does: string }[] = [
  { value: 'mix', label: 'One file', does: 'The whole mix, as you hear it.' },
  { value: 'two', label: 'Vocals and beat', does: 'Two files: everything sung, and the beat.' },
  { value: 'folders', label: 'By folder', does: 'One file for each folder, and one for each track outside them.' },
  { value: 'tracks', label: 'Every track', does: 'One file for each track.' },
]

const Line = ({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }): JSX.Element => (
  <div className="flex items-center gap-3 min-h-9">
    <div className="flex-1 min-w-0">
      <div className="text-[13px] text-text-primary">{label}</div>
      {hint && <div className="text-[11px] leading-snug text-text-muted">{hint}</div>}
    </div>
    {children}
  </div>
)

export function ExportDialog({ project: song, only, loop, load, onClose }: {
  project: SmProject; loop: LoopRange | null
  /** Just these tracks, muted or not. */
  only?: readonly string[]
  /** Everything on the timeline, loaded. */
  load: (p: SmProject) => Promise<Map<string, AudioBuffer>>
  onClose: () => void
}): JSX.Element {
  const project = useMemo((): SmProject => (only ? { ...song, tracks: song.tracks.filter((t) => only.includes(t.id)).map((t) => ({ ...t, muted: false, solo: false })) } : song), [song, only])
  const [c, setC] = useState((): Choice => ({ ...lastChoice(), ...(only ? { how: 'tracks' } : {}) }))
  const [name, setName] = useState(project.name || 'Session')
  const [range, setRange] = useState('all')
  const [skip, setSkip] = useState<ReadonlySet<string>>(new Set())
  const [step, setStep] = useState<{ what: string; done: number } | null>(null)
  const [done, setDone] = useState<{ name: string; level: Level }[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const stop = useRef<AbortController | null>(null)
  const set = (patch: Partial<Choice>): void => {
    const next = { ...c, ...patch }
    setC(next); setDone(null); setError(null)
    try { if (!only) localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* storage off */ }
  }

  const end = projectEnd(project), sections = useMemo(() => sectionsOf(project, end), [project, end])
  const part = range === 'loop' ? loop && { from: loop.start, to: loop.end } : range === 'all' ? null : sections.find((s) => s.m.id === range) ?? null
  const all = useMemo(() => stemsOf(project, c.how, isBeatTrack), [project, c.how])
  const stems = all.filter((s) => !skip.has(s.ids.join()))
  const ext = FILE_TYPES.find((t) => t.id === c.type)!.ext, names = fileNames(name, stems, ext), whole = c.how === 'mix'
  const target = !whole || c.target === 'off' ? null : c.target === 'own' ? c.own : Number(c.target)
  const over = done?.filter((f) => f.level.peakDb > 0) ?? []

  const go = async (): Promise<void> => {
    if (stop.current || !stems.length) return
    // Asked for first: the browser only opens a save dialog straight from the click.
    const zip = stems.length > 1 ? await openZipTarget(name || 'Session') : null
    if (stems.length > 1 && !zip) return
    const abort = (stop.current = new AbortController())
    setError(null); setDone(null); setStep({ what: 'Loading the takes', done: 0 })
    const made: { name: string; level: Level }[] = []
    try {
      const keep = new Set(stems.flatMap((s) => s.ids))
      const buffers = await load({ ...project, tracks: project.tracks.filter((t) => keep.has(t.id)) })
      await runExport(
        { project, name, stems, type: c.type, from: part?.from, to: part?.to, tail: c.tail, rate: c.rate, target, master: c.master },
        (id) => buffers.get(id), zip, (what, x) => { if (!abort.signal.aborted) setStep({ what, done: x }) }, (f) => made.push(f), abort.signal,
      )
      setDone(made)
    } catch (err) {
      if (!abort.signal.aborted) setError(errorMessage(err, 'The export stopped'))
    } finally {
      stop.current = null
      setStep(null)
    }
  }
  const cancel = (): void => { stop.current?.abort(); setStep(null) }

  return (
    <StudioDialog
      icon={Download} title="Export" hint={formatTime(part ? part.to - part.from : end)} width="md:max-w-3xl" height="h-auto" onClose={() => { cancel(); onClose() }}
      footer={<>
        <div className="flex-1 min-w-0 text-xs text-text-muted">
          {step ? (
            <div className="flex items-center gap-3">
              <Loader2 size={14} className="animate-spin shrink-0" /><span className="truncate w-44 shrink-0">{step.what}…</span>
              <div className="flex-1 h-1 rounded-full bg-[var(--fill)] overflow-hidden"><div className="h-full w-full bg-accent origin-left transition-transform duration-200" style={{ transform: `scaleX(${step.done})` }} /></div>
            </div>
          ) : error ? <span className="text-red-400">{error}</span>
            : over.length ? <span className="text-amber-400">{over.length === 1 ? `${over[0].name} goes` : `${over.length} files go`} over 0 dB and {c.type === 'wav32' ? 'need turning down later' : 'will clip'}. {c.type === 'wav32' ? '' : 'Turn the master down, or pick 32-bit float.'}</span>
              : done ? <span className="inline-flex items-center gap-1.5 text-text-secondary"><Check size={14} className="text-accent" /> Saved {done.length === 1 ? done[0].name : `${done.length} files`}</span> : null}
        </div>
        {step ? <button className={plainBtn} onClick={cancel}>Stop</button>
          : <button className={primaryBtn} onClick={() => void go()} disabled={!stems.length} autoFocus><Download size={15} /> {stems.length > 1 ? `Export ${stems.length} files` : 'Export'}</button>}
      </>}
    >
      <div className={`grid md:grid-cols-[1fr_260px] min-h-0 overflow-y-auto ${step ? 'pointer-events-none opacity-60' : ''}`} aria-busy={!!step}>
        <div className="px-5 py-4 space-y-3 min-w-0">
          <GlassSegmented options={HOW} value={c.how} onChange={(how) => { setSkip(new Set()); set({ how }) }} ariaLabel="What to export" className="w-full" />
          <p className="text-xs text-text-muted">{HOW.find((h) => h.value === c.how)!.does}</p>
          <div className="space-y-1.5">
            <Line label="Name"><input value={name} onChange={(e) => setName(e.target.value)} aria-label="File name" className={`${input} w-60`} /></Line>
            <Line label="Format" hint={FILE_TYPES.find((t) => t.id === c.type)!.hint}>
              <ThemedSelect value={c.type} onChange={(v) => set({ type: v as FileType })} options={FILE_TYPES.map((t) => ({ value: t.id, label: t.name + (t.id === 'mp3' && !canEncodeMp3() ? ' (desktop app)' : ''), disabled: t.id === 'mp3' && !canEncodeMp3() }))} className={`${input} w-60 flex items-center justify-between`} />
            </Line>
            <Line label="Sample rate">
              <ThemedSelect value={String(c.rate)} onChange={(v) => set({ rate: Number(v) })} options={[{ value: '44100', label: '44.1 kHz' }, { value: '48000', label: '48 kHz' }, { value: '96000', label: '96 kHz' }]} className={`${input} w-60 flex items-center justify-between`} />
            </Line>
            <Line label="Part of the song">
              <ThemedSelect
                value={range} onChange={(v) => { setRange(v); setDone(null) }} className={`${input} w-60 flex items-center justify-between`}
                options={[{ value: 'all', label: 'All of it' }, { value: 'loop', label: loop ? `The loop (${formatTime(loop.end - loop.start)})` : 'The loop (none set)', disabled: !loop }, ...sections.map((s) => ({ value: s.m.id, label: s.m.name }))]}
              />
            </Line>
            {whole ? (
              <Line label="Loudness" hint={target == null ? 'Only turned down if it would clip' : 'Limited where needed, peaks stay under -1 dB'}>
                <div className="flex items-center gap-1.5 w-60">
                  <ThemedSelect
                    value={c.target} onChange={(v) => set({ target: v })} className={`${input} flex-1 min-w-0 flex items-center justify-between`}
                    options={[{ value: 'off', label: 'As it is' }, ...LOUDNESS_TARGETS.map((t) => ({ value: String(t.lufs), label: `${t.name} (${t.lufs} LUFS)` })), { value: 'own', label: 'My own…' }]}
                  />
                  {c.target === 'own' && <CommitNumber value={c.own} min={-30} max={-5} step={0.5} onCommit={(v) => set({ own: v })} className={`${input} w-16 tabular-nums`} />}
                </div>
              </Line>
            ) : (
              <Line label="Master effects on each file" hint={c.master ? 'Each file gets the master’s effects on its own' : 'Off: the files add up to your mix without its master effects'}>
                <Toggle on={c.master} onClick={() => set({ master: !c.master })} />
              </Line>
            )}
            <Line label="Let the ending ring out" hint="Keeps going until echoes and reverb are gone"><Toggle on={c.tail} onClick={() => set({ tail: !c.tail })} /></Line>
          </div>
        </div>
        <div className="border-t md:border-t-0 md:border-l border-[var(--border)] px-3 py-4 min-h-0 flex flex-col">
          <div className="px-2 pb-2 flex text-[11px] text-text-muted"><span>{done ? 'Saved' : 'Files'}</span><span className="flex-1" />{done && <span>LUFS · peak dB</span>}</div>
          <div className="overflow-y-auto max-h-[380px]">
            {all.map((s) => {
              const id = s.ids.join(), on = !skip.has(id), file = on ? names[stems.indexOf(s)] : `${s.name}.${ext}`, out = done?.find((f) => f.name === file)
              return (
                <button
                  key={id} disabled={whole} title={file} aria-pressed={on}
                  onClick={() => { setDone(null); setSkip((cur) => { const n = new Set(cur); if (on) n.add(id); else n.delete(id); return n }) }}
                  className={`w-full min-h-8 px-2 py-1 flex items-center gap-2 rounded-lg text-left ${whole ? '' : 'hover:bg-[var(--fill)]'}`}
                >
                  {!whole && <span className={`shrink-0 w-4 h-4 rounded-[5px] flex items-center justify-center border ${on ? 'bg-accent border-accent text-white' : 'border-[var(--border)]'}`}>{on && <Check size={12} strokeWidth={3} />}</span>}
                  <span className={`flex-1 min-w-0 truncate text-[13px] ${on ? 'text-text-primary' : 'text-text-muted'}`}>{whole ? file : s.name}</span>
                  {out && <span className="shrink-0 text-[11px] tabular-nums text-text-muted">{showLufs(out.level.lufs)} · <span className={out.level.peakDb > 0 ? 'text-amber-400' : ''}>{Number.isFinite(out.level.peakDb) ? out.level.peakDb.toFixed(1) : '-∞'}</span></span>}
                </button>
              )
            })}
            {!all.length && <div className="px-2 py-6 text-xs text-text-muted text-center">Nothing on the timeline can be heard. Unmute a track first.</div>}
          </div>
          {!whole && stems.length > 1 && <p className="px-2 pt-3 text-[11px] leading-snug text-text-muted">Saved together in a ZIP. They all start at the same moment, so they line up in any editor.</p>}
        </div>
      </div>
    </StudioDialog>
  )
}
