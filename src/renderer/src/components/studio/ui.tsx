// Small pieces the Studio editor's parts share: sizes, button classes, inputs.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { clipSpeed, type SmClip } from '../../lib/sessionMaker'

export const HEADER_W = 232
/** Track heights the button steps through; Alt+wheel sets anything between. */
export const LANE_SIZES = [46, 76, 124]
export const RULER_H = 30
export const MIN_PPS = 4
export const MAX_PPS = 1500
export const TILE_W = 2048
export type DragMode = 'move' | 'trimL' | 'trimR' | 'fadeIn' | 'fadeOut' | 'bendIn' | 'bendOut' | 'gain' | 'slip' | 'stretchL' | 'stretchR'
export type Tool = 'select' | 'cut' | 'slip' | 'comp' | 'mute' | 'erase' | 'draw'

export const TRACK_COLORS = ['#a78bfa', '#60a5fa', '#34d399', '#fbbf24', '#f472b6', '#22d3ee', '#fb923c', '#a3e635']

export const btn = 'inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-lg text-sm text-text-secondary hover:text-text-primary hover:bg-surface-overlay transition-colors disabled:opacity-40 disabled:pointer-events-none'
/** For canvases drawn once and left: kept in memory, as one on the graphics card goes blank when the card is reset (sleep, a driver update). */
export const KEPT: CanvasRenderingContext2DSettings = { willReadFrequently: true }

/** A button's word, left out once the toolbar (a size container) runs short of room; its tooltip still says it. */
/** Left out of the toolbar in a narrow window. */
export const WIDE = '[@container(max-width:960px)]:hidden'
export const Word = ({ children }: { children: React.ReactNode }): JSX.Element => <span className={`whitespace-nowrap ${WIDE}`}>{children}</span>
export const btnOn = 'bg-accent/15 text-accent hover:text-accent'
export const input = 'h-8 px-2 rounded-lg bg-[var(--surface-raised)] border border-[var(--border)] text-sm text-text-primary outline-none focus:border-accent/60'

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))
export const sameIds = (a: string[], b: string[]): boolean => a.length === b.length && a.every((id, i) => id === b[i])

/** A callback whose identity never changes but always runs the latest closure - keeps memoized rows from re-rendering. */
export function useStableCallback<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const ref = useRef(fn)
  ref.current = fn
  return useCallback((...args: A) => ref.current(...args), [])
}
export const dbOf = (g: number): number => (g <= 0 ? -60 : 20 * Math.log10(g))
export const gainOf = (db: number): number => (db <= -60 ? 0 : Math.pow(10, db / 20))

/** Runs `cb` every animation frame while mounted. */
export function useFrame(cb: () => void, deps: React.DependencyList): void {
  const cbRef = useRef(cb)
  cbRef.current = cb
  useEffect(() => {
    let raf = 0
    const tick = (): void => { cbRef.current(); raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}

/** Inline text field: Enter or blur saves, Esc cancels (onDone(null)). Empty restores the original name. */
/** Enter or Escape leaves a field that saves as it's typed in, so the next key is a shortcut again. */
export const leaveField = (e: React.KeyboardEvent<HTMLInputElement>): void => {
  if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
}

export function RenameInput({ value, placeholder, onDone, className = '' }: { value: string; placeholder?: string; onDone: (v: string | null) => void; className?: string }): JSX.Element {
  const [v, setV] = useState(value)
  const done = useRef(false)
  const finish = (out: string | null): void => { if (done.current) return; done.current = true; onDone(out) }
  return (
    <input
      autoFocus
      value={v}
      placeholder={placeholder}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(v)
        else if (e.key === 'Escape') finish(null)
      }}
      onBlur={() => finish(v)}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className={`w-full h-6 -my-0.5 px-1 -mx-1 rounded bg-[var(--surface-raised)] text-[13px] text-text-primary outline-none ring-1 ring-accent/60 ${className}`}
    />
  )
}

/** A number field that applies once typing or the arrows pause (or on Enter / leaving it).
 *  Each new speed or pitch can mean re-stretching a whole take, so not every keystroke. */
export function CommitNumber({ value, min, max, step, onCommit, className }: {
  value: number; min: number; max: number; step: number | 'any'; onCommit: (v: number) => void; className: string
}): JSX.Element {
  const [text, setText] = useState(String(value))
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => { setText(String(value)) }, [value])
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const apply = (t: string): void => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    const v = Number(t)
    if (t.trim() === '' || !Number.isFinite(v)) { setText(String(value)); return }
    const c = clamp(v, min, max)
    if (c !== value) onCommit(c)
    else setText(String(value))
  }
  return (
    <input
      type="number" min={min} max={max} step={step} value={text}
      onChange={(e) => {
        const t = e.target.value
        setText(t)
        if (timer.current) clearTimeout(timer.current)
        timer.current = setTimeout(() => apply(t), 600)
      }}
      onBlur={(e) => apply(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        else if (e.key === 'Escape') { if (timer.current) clearTimeout(timer.current); setText(String(value)) }
      }}
      className={className}
    />
  )
}

export const panLabel = (pan: number): string => (pan === 0 ? 'center' : `${Math.round(Math.abs(pan) * 100)}% ${pan < 0 ? 'left' : 'right'}`)

export type RetimePatch = { speed?: number; pitch?: number; keepPitch?: boolean }

/** "80% · +2 st" for a clip at another speed or pitch; empty when it plays as recorded. */
export function retimeLabel(c: SmClip): string {
  const parts: string[] = []
  if (clipSpeed(c) !== 1) parts.push(`${Math.round(clipSpeed(c) * 1000) / 10}%${c.keepPitch ? ' (pitch held)' : ''}`)
  if (c.pitch) parts.push(`${c.pitch > 0 ? '+' : ''}${Math.round(c.pitch * 100) / 100} st`)
  return parts.join(' · ')
}
