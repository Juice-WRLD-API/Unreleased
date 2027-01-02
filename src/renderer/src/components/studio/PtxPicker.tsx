// Opens the engineer's own Pro Tools session: pick the file, see what's in it, choose tracks.
import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Check, FileAudio2, Flag, History, Loader2 } from 'lucide-react'
import { formatBytes, errorMessage } from '../../lib/format'
import { isBeatTrack, projectEnd, type ScannedSession, type SmProject } from '../../lib/sessionMaker'
import { applyEngineer, engineerBytes, engineerFiles, planEngineer, readEngineerFile, type EngineerFile, type EngineerPlan } from '../../lib/studio/engineer'
import { StudioDialog, plainBtn, primaryBtn } from './Dialog'

const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`

export function PtxPicker({ session, project, onApply, onClose }: {
  session: ScannedSession; project: SmProject; onApply: (p: SmProject, note: string) => void; onClose: () => void
}): JSX.Element {
  const files = useMemo(() => engineerFiles(session.zip.entries), [session.zip])
  const [file, setFile] = useState<EngineerFile>(files[0])
  const [state, setState] = useState<{ file: EngineerFile; plan?: EngineerPlan; error?: string } | null>(null)
  const [pick, setPick] = useState<Set<number>>(new Set())
  const [backups, setBackups] = useState(files[0]?.backup ?? false)
  const hasClips = project.tracks.some((t) => !isBeatTrack(t) && t.clips.length)

  useEffect(() => {
    if (!file) return
    let gone = false
    readEngineerFile(session, file)
      .then((s) => {
        if (gone) return
        const plan = planEngineer(s, session.takes, file.entry.name, session.bpm)
        setState({ file, plan })
        setPick(new Set(plan.tracks.filter((t) => t.missing < t.clips).map((t) => t.index)))
      })
      .catch((err) => { if (!gone) setState({ file, error: errorMessage(err, 'This Pro Tools file can’t be read') }) })
    return () => { gone = true }
  }, [file, session])

  const plan = state?.file === file ? state.plan : undefined
  const error = state?.file === file ? state.error : undefined
  const bytes = plan ? engineerBytes(plan, pick, session.takes) : 0
  const preview = useMemo(() => (plan ? applyEngineer({ ...project, tracks: [] }, plan, new Set(plan.tracks.map((t) => t.index)), false) : null), [plan, project])
  const shown = files.filter((f) => backups || !f.backup)
  const apply = (keep: boolean): void => {
    if (!plan) return
    const next = applyEngineer(project, plan, pick, keep)
    onApply(next, `Opened “${file.name}”`)
  }

  return (
    <StudioDialog
      icon={FileAudio2} title="The engineer’s session" hint="Pro Tools" width="md:max-w-4xl" onClose={onClose}
      footer={<>
        <div className="min-w-0 text-xs text-text-muted truncate">
          {plan && pick.size > 0 && <>{count(pick.size, 'track')} · {formatBytes(bytes)} of recordings to load. Studio can’t read their volumes and effects, so you start from a flat mix.</>}
        </div>
        <div className="flex-1" />
        {hasClips && <button className={plainBtn} disabled={!plan || !pick.size} onClick={() => apply(true)} title="Keep what’s on the timeline and add these tracks under it">Add below mine</button>}
        <button className={primaryBtn} disabled={!plan || !pick.size} onClick={() => apply(false)}>{hasClips ? 'Replace my timeline' : 'Open it'}</button>
      </>}
    >
      <div className="flex-1 min-h-0 grid grid-cols-[220px_1fr]">
        <div className="min-h-0 overflow-y-auto border-r border-[var(--border)] p-2 space-y-0.5">
          {shown.map((f) => (
            <button
              key={f.entry.name} onClick={() => setFile(f)} title={f.entry.name}
              className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors ${f === file ? 'bg-accent/15 text-accent' : 'text-text-secondary hover:bg-[var(--fill)] hover:text-text-primary'}`}
            >
              <div className="text-[13px] font-medium leading-snug break-words">{f.name}</div>
              <div className="text-[11px] text-text-muted">{f.backup ? 'Automatic backup' : 'Session'} · {formatBytes(f.entry.size)}</div>
            </button>
          ))}
          {files.some((f) => f.backup) && files.some((f) => !f.backup) && (
            <button className="w-full flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs text-text-muted hover:text-text-primary hover:bg-[var(--fill)]" onClick={() => setBackups(!backups)}>
              <History size={13} /> {backups ? 'Hide' : 'Show'} {count(files.filter((f) => f.backup).length, 'backup')}
            </button>
          )}
        </div>
        <div className="min-h-0 flex flex-col">
          {!plan && !error && <div className="flex-1 flex items-center justify-center gap-2 text-sm text-text-muted"><Loader2 size={16} className="animate-spin" /> Reading {file?.name}…</div>}
          {error && <div className="flex-1 flex items-center justify-center text-sm text-text-muted px-8 text-center">{error}. Try another file on the left.</div>}
          {plan && !plan.tracks.length && <div className="flex-1 flex items-center justify-center text-sm text-text-muted px-8 text-center">Nothing was placed on the timeline in this one. Try another file on the left.</div>}
          {plan && preview && plan.tracks.length > 0 && <>
            <div className="shrink-0 px-4 py-3 border-b border-[var(--border)] space-y-2">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-secondary">
                <span>{plan.bpm ? `${plan.bpm} BPM` : 'No tempo set'}</span>
                <span>{(plan.session.sampleRate / 1000).toString()} kHz</span>
                <span>{count(plan.tracks.reduce((n, t) => n + t.clips, 0), 'clip')}</span>
                {plan.session.markers.length > 0 && <span className="inline-flex items-center gap-1"><Flag size={12} /> {plan.session.markers.map((m) => m.name).filter(Boolean).slice(0, 6).join(', ') || count(plan.session.markers.length, 'marker')}</span>}
              </div>
              <Overview project={preview} pick={pick} plan={plan} />
              {plan.missingFiles.length > 0 && (
                <div className="flex items-start gap-1.5 text-xs text-amber-400" title={plan.missingFiles.join('\n')}>
                  <AlertTriangle size={13} className="mt-px shrink-0" /> {count(plan.missingFiles.length, 'recording')} it uses {plan.missingFiles.length === 1 ? 'isn’t' : 'aren’t'} in this download. Those clips are left out.
                </div>
              )}
            </div>
            <div className="shrink-0 flex items-center px-4 pt-2 pb-1 text-[11px] text-text-muted">
              <span>Tracks to bring in</span>
              <div className="flex-1" />
              <button className="hover:text-text-primary" onClick={() => setPick(pick.size ? new Set() : new Set(plan.tracks.filter((t) => t.missing < t.clips).map((t) => t.index)))}>{pick.size ? 'None' : 'All'}</button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-2">
              {plan.tracks.map((t) => {
                const on = pick.has(t.index), gone = t.missing >= t.clips
                return (
                  <button
                    key={t.index} disabled={gone}
                    onClick={() => setPick((cur) => { const n = new Set(cur); if (on) n.delete(t.index); else n.add(t.index); return n })}
                    className="w-full flex items-center gap-2.5 px-2 h-8 rounded-lg text-left hover:bg-[var(--fill)] disabled:opacity-40"
                  >
                    <span className={`w-4 h-4 rounded-[5px] flex items-center justify-center border ${on ? 'bg-accent border-accent text-white' : 'border-[var(--border)]'}`}>{on && <Check size={12} strokeWidth={3} />}</span>
                    <span className="flex-1 min-w-0 truncate text-[13px] text-text-primary">{t.name}</span>
                    <span className="text-[11px] text-text-muted tabular-nums">{gone ? 'recordings missing' : `${count(t.clips - t.missing, 'clip')}${t.stereo ? ' · stereo' : ''}`}</span>
                  </button>
                )
              })}
            </div>
          </>}
        </div>
      </div>
    </StudioDialog>
  )
}

/** The arrangement at a glance: one thin row a track. */
function Overview({ project, plan, pick }: { project: SmProject; plan: EngineerPlan; pick: ReadonlySet<number> }): JSX.Element {
  const end = projectEnd(project) || 1
  const names = new Map(plan.tracks.map((t) => [t.name, t.index]))
  const h = Math.max(2, Math.min(6, 84 / project.tracks.length))
  return (
    <svg className="w-full rounded-lg bg-[var(--fill)]" height={h * project.tracks.length + 8} viewBox={`0 0 1000 ${h * project.tracks.length + 8}`} preserveAspectRatio="none" aria-hidden>
      {project.tracks.map((t, i) => t.clips.map((c) => (
        <rect
          key={c.id} x={(c.start / end) * 1000} y={4 + i * h} width={Math.max(1, (c.length / end) * 1000)} height={Math.max(1, h - 1)} rx={0.5}
          fill={t.role === 'beat' ? 'var(--text-muted)' : 'rgb(var(--accent-rgb))'} opacity={pick.has(names.get(t.name) ?? -1) ? 0.85 : 0.2}
        />
      )))}
    </svg>
  )
}
