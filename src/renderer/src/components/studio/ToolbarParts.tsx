// Pieces of the Studio toolbar that keep themselves up to date.
import React, { useRef, useState } from 'react'
import { Eraser, Highlighter, MousePointer2, MoveHorizontal, Pencil, Scissors, VolumeX } from 'lucide-react'
import type { SessionEngine } from '../../lib/sessionMaker'
import { showGain } from '../../lib/studio/automation'
import { LevelMeter } from './controls'
import { clamp, leaveField, type Tool } from './ui'

/** The master's level with its volume as a line across it: drag to set it. */
export function OutputMeter({ engine, gain, onGain, onDone, onOpen }: { engine: SessionEngine; gain: number; onGain: (g: number) => void; onDone: () => void; onOpen: () => void }): JSX.Element {
  const box = useRef<HTMLDivElement>(null), [drag, setDrag] = useState(false)
  const W = 116, x = clamp(Math.sqrt(gain / 2), 0, 1) * W
  return (
    <div
      ref={box} role="slider" tabIndex={0} aria-label="Master volume" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(x / W * 100)} aria-valuetext={showGain(gain)}
      title={`Master volume ${showGain(gain)} - drag to change it, double-click for 0 dB`}
      className="group/o relative h-8 flex items-center cursor-ew-resize touch-none outline-none rounded-md focus-visible:ring-2 focus-visible:ring-accent/60" style={{ width: W }}
      onDoubleClick={() => { onGain(1); onDone() }} onContextMenu={(e) => { e.preventDefault(); onOpen() }}
      onKeyDown={(e) => { const by = { ArrowRight: 0.01, ArrowUp: 0.01, ArrowLeft: -0.01, ArrowDown: -0.01 }[e.key]; if (by) { e.preventDefault(); e.stopPropagation(); onGain(2 * clamp(x / W + by, 0, 1) ** 2) } }}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        const x0 = e.clientX, from = x / W
        const move = (ev: PointerEvent): void => { if (Math.abs(ev.clientX - x0) < 2) return; setDrag(true); const g = 2 * clamp(from + (ev.clientX - x0) / W * (ev.shiftKey ? 0.2 : 1), 0, 1) ** 2; onGain(Math.abs(g - 1) < 0.02 ? 1 : g) }
        const up = (): void => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); setDrag(false); onDone() }
        window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
      }}
    >
      <LevelMeter hub={engine.meters} id="master" width={W} height={12} horizontal />
      <div className="absolute top-1.5 bottom-1.5 w-[3px] -ml-px rounded-full bg-text-primary shadow pointer-events-none" style={{ left: x }} />
      {drag && <div className="absolute left-1/2 top-full -translate-x-1/2 px-1.5 py-0.5 rounded-md bg-black/75 text-white text-[11px] tabular-nums whitespace-nowrap z-50">{showGain(gain)}</div>}
    </div>
  )
}

export const Sep = (): JSX.Element => <div className="shrink-0 w-px h-5 bg-[var(--border)] mx-1" />

export const TOOLS: { id: Tool; name: string; icon: React.ElementType; does: string }[] = [
  { id: 'select', name: 'Select', icon: MousePointer2, does: 'move, trim and fade clips' },
  { id: 'cut', name: 'Cut', icon: Scissors, does: 'click a clip to cut it there, Shift for every track' },
  { id: 'slip', name: 'Slip', icon: MoveHorizontal, does: 'drag the take underneath a clip that stays put' },
  { id: 'comp', name: 'Swipe comp', icon: Highlighter, does: 'drag across a take to hear it there instead of the others (K)' },
  { id: 'mute', name: 'Mute', icon: VolumeX, does: 'click or drag across clips' },
  { id: 'erase', name: 'Erase', icon: Eraser, does: 'click or drag across clips' },
  { id: 'draw', name: 'Draw', icon: Pencil, does: 'click a track to put down the take or clip picked last' },
]

export function ToolPicker({ tool, onPick }: { tool: Tool; onPick: (t: Tool) => void }): JSX.Element {
  return (
    <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[var(--fill)]" role="radiogroup" aria-label="Tool">
      {TOOLS.map((t, i) => (
        <button key={t.id} role="radio" aria-checked={tool === t.id} aria-label={t.name} title={`${t.name} (${i + 1}): ${t.does}`} onClick={() => onPick(t.id)} className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors ${tool === t.id ? 'bg-[var(--fill-strong)] text-accent shadow-sm' : 'text-text-muted hover:text-text-primary'}`}><t.icon size={15} /></button>
      ))}
    </div>
  )
}

/** The tempo, typed. Only whole tempos reach the song: on the way to 120 it would play at 1 and 12 BPM. */
export function TempoField({ value, onSet }: { value: number | null; onSet: (bpm: number | null) => void }): JSX.Element {
  const [text, setText] = useState<string | null>(null)
  return (
    <input
      type="number" min={40} max={240} step={0.01} aria-label="Tempo, BPM" title="Tempo" placeholder="—"
      value={text ?? value ?? ''}
      onChange={(e) => { const v = Number(e.target.value); setText(e.target.value); if (v >= 40 && v <= 300) onSet(v) }}
      onBlur={(e) => { if (text === '' && !e.target.validity.badInput) onSet(null); setText(null) }}
      onKeyDown={leaveField}
      className="h-full w-[58px] pl-2 bg-transparent text-sm tabular-nums text-text-primary outline-none"
    />
  )
}
