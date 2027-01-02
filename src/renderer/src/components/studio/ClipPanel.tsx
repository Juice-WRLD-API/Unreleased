// Settings of the selected clips.
import React, { useState } from 'react'
import { ChevronLeft, ChevronRight, Lock, LockOpen, MoreHorizontal, Pencil, Rewind, Scissors, Trash2, VolumeX } from 'lucide-react'
import { formatTime, clipSpeed, MAX_PITCH, MAX_SPEED, MIN_SPEED, type SmClip, type Take } from '../../lib/sessionMaker'
import { btn, btnOn, input, clamp, dbOf, gainOf, RenameInput, CommitNumber, type RetimePatch } from './ui'
import { showGain, showPan } from '../../lib/studio/automation'
import { fadeShape } from '../../lib/studio/dsp/clips'
import { Knob, readGain } from './controls'
import { swatches } from './menus'
import { useStudio } from './context'

/** Exact speed and pitch for the clip menu: type the numbers, Enter or Apply. */
export function RetimePanel({ clip, onApply }: { clip: SmClip; onApply: (patch: RetimePatch) => void }): JSX.Element {
  const [speed, setSpeed] = useState(String(Math.round(clipSpeed(clip) * 1000) / 10))
  const [pitch, setPitch] = useState(String(clip.pitch ?? 0))
  const [hold, setHold] = useState(!!clip.keepPitch)
  const sp = Number(speed), pt = Number(pitch)
  const valid = speed.trim() !== '' && pitch.trim() !== '' && Number.isFinite(sp) && Number.isFinite(pt)
    && sp >= MIN_SPEED * 100 && sp <= MAX_SPEED * 100 && Math.abs(pt) <= MAX_PITCH
  const apply = (): void => { if (valid) onApply({ speed: sp / 100, pitch: pt, keepPitch: hold }) }
  const onKey = (e: React.KeyboardEvent): void => { if (e.key === 'Enter') { e.preventDefault(); apply() } }
  return (
    <div className="w-[220px] p-3 space-y-2.5">
      <label className="flex items-center gap-2 text-xs text-text-secondary">
        <span className="w-12 shrink-0">Speed</span>
        <input autoFocus type="number" step="any" min={MIN_SPEED * 100} max={MAX_SPEED * 100} value={speed} onChange={(e) => setSpeed(e.target.value)} onKeyDown={onKey} className={`${input} h-7 flex-1 min-w-0 tabular-nums`} />
        <span className="w-5 text-text-muted">%</span>
      </label>
      <label className="flex items-center gap-2 text-xs text-text-secondary">
        <span className="w-12 shrink-0">Pitch</span>
        <input type="number" step="any" min={-MAX_PITCH} max={MAX_PITCH} value={pitch} onChange={(e) => setPitch(e.target.value)} onKeyDown={onKey} className={`${input} h-7 flex-1 min-w-0 tabular-nums`} />
        <span className="w-5 text-text-muted">st</span>
      </label>
      <label className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer" title="Off: pitch follows the speed, like tape (sped up / slowed). On: the speed changes, the pitch doesn't.">
        <input type="checkbox" checked={hold} onChange={(e) => setHold(e.target.checked)} className="accent-[rgb(var(--accent-rgb))]" />
        Hold pitch when the speed changes
      </label>
      <div className="flex items-center gap-2">
        <span className="flex-1 text-[11px] text-text-muted">{valid ? '' : `Speed ${MIN_SPEED * 100}-${MAX_SPEED * 100}%, pitch ±${MAX_PITCH}`}</span>
        <button className={`${btn} h-7 ${btnOn}`} disabled={!valid} onClick={apply}>Apply</button>
      </div>
    </div>
  )
}

/** A fade's shapes, as the bends the clip keeps. */
const FADES: { name: string; curve: number }[] = [{ name: 'Straight', curve: 0 }, { name: 'Equal power', curve: 0.5 }, { name: 'Full', curve: 1 }, { name: 'Scooped', curve: -0.5 }, { name: 'Very scooped', curve: -1 }]
const shapeOf = (c = 0): number => FADES.reduce((b, f, i) => (Math.abs(f.curve - c) < Math.abs(FADES[b].curve - c) ? i : b), 0)

function FadeLine({ curve = 0, out }: { curve?: number; out: boolean }): JSX.Element {
  const line = Array.from({ length: 13 }, (_, i) => `${i ? 'L' : 'M'}${2 + i / 12 * 16} ${14 - 11 * fadeShape(out ? 1 - i / 12 : i / 12, curve)}`).join(' ')
  return <svg width={20} height={16} className="shrink-0"><path d={line} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" /></svg>
}
const FADE_ICONS = [false, true].map((out) => FADES.map((f) => () => <FadeLine curve={f.curve} out={out} />))

function FadeField({ label, out, seconds, curve, max, onChange }: { label: string; out: boolean; seconds: number; curve: number | undefined; max: number; onChange: (seconds: number, curve: number | undefined) => void }): JSX.Element {
  const api = useStudio()
  return (
    <div className="flex items-center text-xs text-text-muted" title={`${label}, seconds`}>
      <button
        className="w-7 h-7 rounded-md flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-[var(--fill)] disabled:opacity-40" disabled={!seconds} title={`${label}: ${FADES[shapeOf(curve)].name.toLowerCase()} - click for other shapes`}
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); api.menu({ x: r.left, y: r.top - 8, title: `${label} shape`, items: FADES.map((f, i) => ({ icon: FADE_ICONS[Number(out)][i], label: f.name, checked: i === shapeOf(curve), onSelect: () => onChange(seconds, f.curve || undefined) })) }) }}
      ><FadeLine curve={curve} out={out} /></button>
      <CommitNumber value={Math.round(seconds * 1000) / 1000} min={0} max={Math.max(0, max)} step="any" onCommit={(v) => onChange(v, curve)} className={`${input} w-[52px] h-7 !px-1.5 tabular-nums`} />
    </div>
  )
}

const LOW = -36, HIGH = 12

export function ClipInspector({ count, clip, take, color, originalName, renaming, setRenaming, alternates, alternateIndex, onCycle, onComp, onToggleMute, onReverse, onRetime, onChange, onDone, onRename, onName, onColor, onMore, onSplit, onDelete, onLocate }: {
  clip: SmClip; take: Take | undefined; color: string; originalName: string | undefined
  renaming: boolean; setRenaming: (on: boolean) => void
  onRename: (takeId: string, name: string) => void
  onName: (name: string) => void; onColor: (color: string | undefined) => void
  alternates: number; alternateIndex: number
  onCycle: (dir: 1 | -1) => void; onComp: () => void; onToggleMute: () => void; onReverse: () => void; onRetime: (patch: RetimePatch) => void
  count: number
  onChange: (patch: Partial<SmClip>, history: boolean) => void
  onDone: () => void; onMore: (e: React.MouseEvent) => void
  onSplit: () => void; onDelete: () => void; onLocate: () => void
}): JSX.Element {
  const api = useStudio(), db = clip.gain <= 0 ? LOW : clamp(dbOf(clip.gain), LOW, HIGH), icon = `${btn} w-8 h-8 !px-0`, name = clip.name ?? take?.name ?? 'Missing take'
  const setDb = (v: number): void => onChange({ gain: v <= LOW ? 0 : Math.abs(v) < 0.4 ? 1 : gainOf(v) }, false)
  return (
    <div className="shrink-0 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 border-t border-[var(--border)] bg-[var(--surface-raised)]">
      <div className="group/name min-w-0 flex items-center gap-2">
        <button className="w-4 h-4 rounded-full shrink-0 ring-1 ring-white/20 hover:ring-white/60 transition-shadow" style={{ background: clip.color ?? color }} title="Color" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); api.menu({ x: r.left, y: r.top - 8, title: 'Color', items: swatches(onColor, clip.color) }) }} />
        {renaming && take
          ? <div className="w-[170px]"><RenameInput value={name} placeholder={originalName} onDone={(v) => { setRenaming(false); if (v != null) { if (clip.name || count > 1) onName(v === take.name ? '' : v); else onRename(take.id, v) } }} /></div>
          : <button className="min-w-0 text-left" onClick={onLocate} onDoubleClick={() => setRenaming(true)} title={`Click to go there, double-click to rename${take && originalName && name !== originalName ? `\nFile: ${originalName}` : ''}`}>
              <div className="text-sm text-text-primary truncate max-w-[170px]">{name}{count > 1 ? ` + ${count - 1} more` : ''}</div>
              <div className="text-[11px] text-text-muted tabular-nums">{formatTime(clip.start)} to {formatTime(clip.start + clip.length)}</div>
            </button>}
        {take && !renaming && (
          <button className="w-6 h-6 shrink-0 rounded-md flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-overlay opacity-0 group-hover/name:opacity-100 focus-visible:opacity-100 transition" title="Rename" onClick={() => setRenaming(true)}>
            <Pencil size={12} />
          </button>
        )}
      </div>
      <div className="flex items-center gap-3 text-xs text-text-muted">
        <div className="flex items-center gap-1.5"><Knob size={28} title="Volume" text={showGain(clip.gain)} value={(db - LOW) / (HIGH - LOW)} def={-LOW / (HIGH - LOW)} centre={-LOW / (HIGH - LOW)} onChange={(x) => setDb(LOW + x * (HIGH - LOW))} onDone={onDone} onType={(v) => { const g = readGain(v); if (g == null) return false; onChange({ gain: clamp(g, 0, 4) }, true); return true }} /></div>
        <div className="flex items-center gap-1.5"><Knob size={28} title="Pan" text={showPan(clip.pan ?? 0)} value={((clip.pan ?? 0) + 1) / 2} def={0.5} centre={0.5} onChange={(x) => onChange({ pan: Math.abs(x - 0.5) < 0.012 ? undefined : x * 2 - 1 }, false)} onDone={onDone} /></div>
      </div>
      {alternates > 1 && (
        <div className="flex items-center text-xs text-text-muted" title="Other takes over the same stretch: [ and ] switch, and the one you land on is the one heard">
          <button className={`${btn} h-7 !px-1`} aria-label="Previous take" onClick={() => onCycle(-1)}><ChevronLeft size={15} /></button>
          <span className="tabular-nums text-text-secondary">Take {alternateIndex + 1}/{alternates}</span>
          <button className={`${btn} h-7 !px-1`} aria-label="Next take" onClick={() => onCycle(1)}><ChevronRight size={15} /></button>
          <button className={`${btn} h-7 !px-2 text-xs`} onClick={onComp} title={`Hear only this take here - mutes the other ${alternates - 1} (C)`}>Only this</button>
        </div>
      )}
      <div className="flex items-center gap-2 text-xs text-text-muted">
        <label className="flex items-center gap-1" title="Playback speed in percent - the clip grows or shrinks on the timeline. Ctrl+drag an edge does the same">
          Speed
          <CommitNumber value={Math.round(clipSpeed(clip) * 1000) / 10} min={MIN_SPEED * 100} max={MAX_SPEED * 100} step="any" onCommit={(v) => onRetime({ speed: v / 100 })} className={`${input} w-[52px] h-7 !px-1.5 tabular-nums`} />
        </label>
        <button
          className={`${icon} !w-7 !h-7 ${clip.keepPitch ? btnOn : ''}`} disabled={clipSpeed(clip) === 1} aria-pressed={!!clip.keepPitch} onClick={() => onRetime({ keepPitch: !clip.keepPitch })}
          title={clip.keepPitch ? 'Pitch held while the speed changes - click to let it follow, like tape' : 'Pitch follows the speed, like tape (sped up / slowed) - click to hold it'}
        >{clip.keepPitch ? <Lock size={13} /> : <LockOpen size={13} />}</button>
        <label className="flex items-center gap-1" title="Pitch shift in semitones, without changing the speed. 0.5 is fifty cents">
          Pitch
          <CommitNumber value={clip.pitch ?? 0} min={-MAX_PITCH} max={MAX_PITCH} step="any" onCommit={(v) => onRetime({ pitch: v })} className={`${input} w-[44px] h-7 !px-1.5 tabular-nums`} />
        </label>
      </div>
      <div className="flex items-center gap-1.5 text-xs text-text-muted">
        Fades
        <FadeField label="Fade in" out={false} seconds={clip.fadeIn} curve={clip.fadeInCurve} max={clip.length - clip.fadeOut} onChange={(v, c) => onChange({ fadeIn: v, fadeInCurve: c }, true)} />
        <FadeField label="Fade out" out seconds={clip.fadeOut} curve={clip.fadeOutCurve} max={clip.length - clip.fadeIn} onChange={(v, c) => onChange({ fadeOut: v, fadeOutCurve: c }, true)} />
      </div>
      <div className="flex-1" />
      <div className="flex items-center gap-0.5">
        <button className={`${icon} ${clip.muted ? btnOn : ''}`} aria-pressed={!!clip.muted} onClick={onToggleMute} title={clip.muted ? 'Unmute (M)' : 'Mute (M)'}><VolumeX size={15} /></button>
        <button className={`${icon} ${clip.reversed ? btnOn : ''}`} aria-pressed={!!clip.reversed} onClick={onReverse} title={clip.reversed ? 'Play it forwards again' : 'Play it backwards'}><Rewind size={15} /></button>
        <button className={icon} onClick={onSplit} title="Split at the playhead (S)"><Scissors size={15} /></button>
        <button className={`${icon} hover:text-red-400`} onClick={onDelete} title="Delete (Del)"><Trash2 size={15} /></button>
        <button className={icon} onClick={onMore} title="Everything else"><MoreHorizontal size={15} /></button>
      </div>
    </div>
  )
}
