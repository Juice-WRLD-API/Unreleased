// The take bin's rows, its categories and the deck that plays a take on its own.
import React, { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Check, ChevronDown, ChevronRight, Loader2, Pause, Play, Pencil, Plus, Repeat, RotateCcw, RotateCw, SkipBack, Volume2, VolumeX, X } from 'lucide-react'
import { type SessionEngine, formatTime, peekLoadProgress, subscribeLoadProgress, takeKey, type LoadedTake, type Take, type TakeCategory } from '../../lib/sessionMaker'
import { KEPT, TRACK_COLORS, clamp, useFrame, RenameInput } from './ui'
import { BADGES, type TakeFacts, type TakeNote } from '../../lib/studio/takeInfo'

/** Ids carried by a take drag from the bin: the whole selection when one of it was grabbed. */
export function droppedTakeIds(e: React.DragEvent): string[] {
  try {
    const many = JSON.parse(e.dataTransfer.getData('text/x-session-takes') || 'null') as string[] | null
    if (many?.length) return many
  } catch {}
  const one = e.dataTransfer.getData('text/x-session-take')
  return one ? [one] : []
}

export const catColor = (i: number): string => TRACK_COLORS[(i + 3) % TRACK_COLORS.length]
/** A menu icon that's just the category's colour dot. */
export function CategoryDot(i: number): React.ElementType {
  return function Dot({ size = 14 }: { size?: number }): JSX.Element {
    return <span className="inline-flex items-center justify-center" style={{ width: size, height: size }}><span className="w-2 h-2 rounded-full" style={{ background: catColor(i) }} /></span>
  }
}

export function CategoryHeading({ cat, index, count, open, renaming, dropTarget, onToggle, onRename, onStartRename, onMenu, onDragTarget, onDropTakes }: {
  cat: TakeCategory; index: number; count: number; open: boolean; renaming: boolean; dropTarget: boolean
  onToggle: () => void; onRename: (name: string | null) => void; onStartRename: () => void
  onMenu: (e: React.MouseEvent) => void; onDragTarget: (on: boolean) => void; onDropTakes: (ids: string[]) => void
}): JSX.Element {
  const color = catColor(index)
  return (
    <div
      className={`group/cat flex items-center gap-1.5 mx-1 mt-2 px-2 h-7 rounded-md transition-colors ${dropTarget ? 'bg-accent/15 ring-1 ring-inset ring-accent/50' : 'hover:bg-surface-overlay'}`}
      onContextMenu={onMenu}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('text/x-session-take')) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; onDragTarget(true) } }}
      onDragLeave={() => onDragTarget(false)}
      onDrop={(e) => { e.preventDefault(); onDropTakes(droppedTakeIds(e)) }}
    >
      <button className="flex items-center text-text-muted hover:text-text-primary" onClick={onToggle} title={open ? 'Collapse' : 'Expand'}>
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
      </button>
      <span className="w-2 h-2 rounded-full shrink-0" style={{ background: color, boxShadow: `0 0 8px ${color}80` }} />
      {renaming
        ? <div className="flex-1 min-w-0"><RenameInput value={cat.name} onDone={onRename} className="!text-[12px]" /></div>
        : <button
            className="flex-1 min-w-0 text-left text-[11px] uppercase tracking-wider font-semibold truncate"
            style={{ color }}
            onClick={onToggle}
            onDoubleClick={(e) => { e.stopPropagation(); onStartRename() }}
            title="Click to fold · double-click to rename · right-click for more"
          >
            {cat.name} <span className="text-text-muted font-normal">· {count}</span>
          </button>}
      {!renaming && (
        <button className="w-5 h-5 rounded flex items-center justify-center text-text-muted hover:text-text-primary opacity-0 group-hover/cat:opacity-100 transition" title="Rename category" onClick={onStartRename}>
          <Pencil size={11} />
        </button>
      )}
    </div>
  )
}

export function BinHeading({ children }: { children: React.ReactNode }): JSX.Element {
  return <div className="px-3 pt-3 pb-1 text-[11px] uppercase tracking-wider text-text-muted">{children}</div>
}

export function useLoadProgress(key: string): number | undefined {
  return useSyncExternalStore(subscribeLoadProgress, () => peekLoadProgress(key))
}

export const BinRow = memo(function BinRow({ take, selected, joinUp, joinDown, onSelect, dragIds, originalName, zipPath, placed, previewing, previewPaused, engine, failed, editing, onEditing, onMenu, onPreview, onPlace, onRename, shown, facts, notes, copyOf, placeHint = 'Double-click to place it where it was recorded' }: {
  take: Take; selected: boolean; joinUp: boolean; joinDown: boolean; onSelect: (takeId: string, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => void
  dragIds: (takeId: string) => string[]
  originalName: string; zipPath: string; placed: boolean; previewing: boolean; previewPaused: boolean; engine: SessionEngine; failed: boolean
  editing: boolean; onEditing: (takeId: string | null) => void; onMenu: (takeId: string, e: React.MouseEvent) => void
  onPreview: (t: Take) => void; onPlace: (t: Take) => void; onRename: (takeId: string, name: string) => void; placeHint?: string
  /** What's in it, once Studio has heard it. */
  facts?: TakeFacts; notes?: TakeNote[]; copyOf?: string; /** In place of its length. */ shown?: string
}): JSX.Element {
  const progress = useLoadProgress(takeKey(zipPath, take.id))
  const loading = previewing && progress !== undefined
  const sounding = previewing && !previewPaused && !loading
  const renamed = take.name !== originalName
  const rowRef = useRef<HTMLDivElement>(null)
  // Opened from the right-click menu while the row is scrolled away.
  useEffect(() => { if (editing) rowRef.current?.scrollIntoView({ block: 'nearest' }) }, [editing])
  return (
    <div
      ref={rowRef}
      draggable={!editing}
      tabIndex={0}
      onContextMenu={(e) => onMenu(take.id, e)}
      onDragStart={(e) => {
        const ids = dragIds(take.id)
        e.dataTransfer.setData('text/x-session-take', take.id)
        if (ids.length > 1) {
          e.dataTransfer.setData('text/x-session-takes', JSON.stringify(ids))
          // A stacked badge instead of the browser's ghost of one row.
          const ghost = document.createElement('div')
          ghost.textContent = `${ids.length} takes`
          ghost.style.cssText = 'position:fixed;top:-100px;left:0;padding:4px 10px;border-radius:999px;font:600 12px system-ui;color:#fff;background:rgb(var(--accent-rgb));box-shadow:3px 3px 0 rgb(var(--accent-rgb) / 0.4),6px 6px 0 rgb(var(--accent-rgb) / 0.2)'
          document.body.appendChild(ghost)
          e.dataTransfer.setDragImage(ghost, 12, 12)
          setTimeout(() => ghost.remove())
        }
        e.dataTransfer.effectAllowed = 'copy'
      }}
      onClick={(e) => { if (!editing && !(e.target as HTMLElement).closest('button')) onSelect(take.id, e) }}
      onDoubleClick={editing ? undefined : () => onPlace(take)}
      onKeyDown={(e) => { if (e.key === 'F2' && !editing) { e.preventDefault(); onEditing(take.id) } }}
      title={`${renamed ? `${originalName}\n` : ''}${take.id}\n${take.recordedAt ? `Recorded ${new Date(take.recordedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}\n` : ''}${facts ? `${formatTime(facts.sung)} with something in it, peaks at ${facts.peak.toFixed(1)} dB\n` : ''}${placeHint} · Ctrl/Shift+click to select several · right-click for more`}
      className={`group relative overflow-hidden outline-none focus-visible:ring-1 focus-visible:ring-accent/50 flex items-center gap-2 mx-1 px-2 py-1.5 rounded-lg cursor-grab active:cursor-grabbing transition-colors ${selected && joinUp ? 'rounded-t-none' : ''} ${selected && joinDown ? 'rounded-b-none' : ''} ${selected ? 'bg-accent/[0.18]' : previewing ? 'bg-accent/10' : 'hover:bg-surface-overlay'} ${previewing ? 'ring-1 ring-inset ring-accent/40' : ''}`}
    >
      <button
        onClick={() => onPreview(take)}
        className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center transition-all ${previewing ? 'bg-accent text-white shadow-[0_0_14px_rgb(var(--accent-rgb)/0.55)]' : 'bg-[var(--surface-raised)] text-text-secondary hover:text-text-primary hover:scale-105'}`}
        title={!previewing ? 'Preview' : previewPaused ? 'Resume preview' : 'Pause preview'}
      >
        {loading
          ? <span className="text-[9px] tabular-nums">{Math.round(progress * 100)}</span>
          : sounding
            ? <>
                <span className="group-hover:hidden"><LevelBars engine={engine} bars={3} className="h-3 gap-[2px]" barClass="w-[2px] bg-white" /></span>
                <Pause size={12} fill="currentColor" className="hidden group-hover:block" />
              </>
            : <Play size={12} fill="currentColor" className="ml-0.5" />}
      </button>
      <div className="flex-1 min-w-0">
        {editing
          ? <RenameInput value={take.name} placeholder={originalName} onDone={(name) => { onEditing(null); if (name != null) onRename(take.id, name) }} />
          : <div className={`text-[13px] truncate ${failed ? 'text-red-400' : previewing ? 'text-accent font-medium' : 'text-text-primary'}`}>
              {take.name}
            </div>}
        <div className="text-[11px] text-text-muted tabular-nums flex items-center gap-2 whitespace-nowrap">
          <span>{shown ?? (take.duration != null ? formatTime(take.duration) : '—')}</span>
          {take.position != null && !shown && <span>@ {formatTime(take.position)}</span>}
          {take.channels >= 2 && !facts && <span>stereo</span>}
          {notes?.length ? notes.slice(0, 2).map((n) => <span key={n.badge} className={n.badge === 'hot' ? 'text-amber-400' : 'text-text-secondary'} title={`${BADGES[n.badge].means}${n.badge === 'copy' && copyOf ? ` ${copyOf}` : ''}`}>{BADGES[n.badge].name}</span>)
            : facts && <TakeWave wave={facts.wave} title={`${formatTime(facts.sung)} with something in it`} />}
          {renamed && !facts && <span className="truncate italic" title="Original file name">{originalName}</span>}
        </div>
      </div>
      {!editing && (
        <button
          className="w-6 h-6 shrink-0 rounded-md flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-[var(--surface-raised)] opacity-0 group-hover:opacity-100 focus:opacity-100 transition"
          title="Rename take (F2)"
          onClick={() => onEditing(take.id)}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <Pencil size={12} />
        </button>
      )}
      {placed && <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" title="On the timeline" />}
      {previewing && !loading && <PreviewProgressBar engine={engine} />}
    </div>
  )
})

/** The whole take in a line's height. */
const TakeWave = memo(function TakeWave({ wave, title }: { wave: number[]; title: string }): JSX.Element {
  const d = wave.map((v, i) => { const h = Math.max(0.6, (v / 99) ** 0.7 * 6); return `M${i * 2 + 1} ${7 - h}V${7 + h}` }).join('')
  return <svg viewBox={`0 0 ${wave.length * 2} 14`} preserveAspectRatio="none" className="flex-1 min-w-0 h-3 text-text-muted opacity-70" aria-label={title}><title>{title}</title><path d={d} stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" fill="none" vectorEffect="non-scaling-stroke" /></svg>
})

export function PreviewProgressBar({ engine }: { engine: SessionEngine }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useFrame(() => {
    const d = engine.previewDuration
    if (ref.current) ref.current.style.transform = `scaleX(${d ? engine.previewPosition() / d : 0})`
  }, [engine])
  return <div ref={ref} className="absolute left-0 bottom-0 h-[2px] w-full origin-left bg-accent pointer-events-none" style={{ transform: 'scaleX(0)' }} />
}

/** A little spectrum meter fed from the preview's analyser. */
export function LevelBars({ engine, bars, className = '', barClass = '' }: { engine: SessionEngine; bars: number; className?: string; barClass?: string }): JSX.Element {
  const refs = useRef<(HTMLSpanElement | null)[]>([])
  const data = useMemo(() => new Uint8Array(32), [])
  useFrame(() => {
    engine.previewLevels(data)
    // Skip the lowest bin (DC/rumble) and spread the bars across the musical range.
    const span = Math.max(1, Math.floor(18 / bars))
    for (let i = 0; i < bars; i++) {
      let m = 0
      for (let j = 1 + i * span; j < 1 + (i + 1) * span; j++) if (data[j] > m) m = data[j]
      const el = refs.current[i]
      if (el) el.style.transform = `scaleY(${Math.max(0.15, Math.pow(m / 255, 1.6))})`
    }
  }, [engine, bars])
  return (
    <span className={`flex items-end ${className}`}>
      {Array.from({ length: bars }, (_, i) => (
        <span key={i} ref={(el) => { refs.current[i] = el }} className={`h-full origin-bottom rounded-full transition-transform duration-75 ${barClass}`} style={{ transform: 'scaleY(0.15)' }} />
      ))}
    </span>
  )
}

const DECK_WAVE_H = 56

/** The now-playing panel for the take being previewed from the bin. */
export function PreviewDeck({ take, zipPath, engine, loaded, paused, loop, volume, placed, onToggle, onClose, onLoop, onVolume, onPlace }: {
  take: Take; zipPath: string; engine: SessionEngine; loaded: LoadedTake | undefined
  paused: boolean; loop: boolean; volume: number; placed: boolean
  onToggle: () => void; onClose: () => void; onLoop: () => void; onVolume: (v: number) => void; onPlace: () => void
}): JSX.Element {
  const progress = useLoadProgress(takeKey(zipPath, take.id))
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const timeRef = useRef<HTMLSpanElement>(null)
  const [hoverX, setHoverX] = useState<number | null>(null)
  const hoverRef = useRef(hoverX)
  hoverRef.current = hoverX
  const dur = loaded?.buffer.duration ?? take.duration ?? 0
  const ready = !!loaded
  const sounding = ready && !paused
  const drawn = useRef({ key: '', frame: 0, accent: '', muted: '' })

  useFrame(() => {
    const c = canvasRef.current
    if (!c) return
    const memo = drawn.current
    // Theme colours can change under us, but reading computed style every frame forces a style recalc.
    if (memo.frame++ % 60 === 0) {
      const css = getComputedStyle(c)
      memo.accent = `rgb(${css.getPropertyValue('--accent-rgb').trim() || '255 255 255'})`
      memo.muted = css.getPropertyValue('--text-muted').trim() || '#888'
    }
    const { accent, muted } = memo
    const w = c.clientWidth, h = DECK_WAVE_H
    const pos = ready && engine.previewActive ? engine.previewPosition() : 0
    const hover = hoverRef.current
    // Paused with the mouse still: the picture hasn't changed. (The loading shimmer animates, so always draws.)
    const key = `${w}|${pos.toFixed(3)}|${hover}|${accent}|${muted}`
    if (ready && key === memo.key) return
    memo.key = key
    const dpr = window.devicePixelRatio || 1
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr) }
    const g = c.getContext('2d', KEPT)
    if (!g || !w) return
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, w, h)
    const frac = dur ? pos / dur : 0
    const peaks = loaded?.peaks
    const bar = 2, gap = 1, n = Math.floor(w / (bar + gap))
    const mid = h / 2
    for (let i = 0; i < n; i++) {
      let m: number
      if (peaks?.length) {
        m = 0
        const i0 = Math.floor((i / n) * peaks.length), i1 = Math.max(i0 + 1, Math.floor(((i + 1) / n) * peaks.length))
        for (let j = i0; j < i1; j++) if (peaks[j] > m) m = peaks[j]
      } else {
        // Until the audio decodes: a soft travelling wave.
        m = 0.05 + 0.04 * Math.sin(i * 0.35 - performance.now() / 160)
      }
      const y = Math.max(1, Math.min(1, Math.sqrt(m)) * (mid - 2))
      const x = i * (bar + gap)
      const isPlayed = (i + 0.5) / n <= frac
      const inHover = hover != null && ready && x >= Math.min(hover, frac * w) && x <= Math.max(hover, frac * w)
      g.fillStyle = isPlayed ? accent : muted
      g.globalAlpha = isPlayed ? (inHover ? 0.6 : 1) : inHover ? 0.75 : 0.4
      g.fillRect(x, mid - y, bar, y * 2)
    }
    g.globalAlpha = 1
    if (ready && frac > 0) {
      g.fillStyle = accent
      g.shadowColor = accent
      g.shadowBlur = 8
      g.fillRect(frac * w - 1, 1, 2, h - 2)
      g.shadowBlur = 0
    }
    const el = timeRef.current
    if (el) {
      const text = `${formatTime(pos)} / ${formatTime(dur)}`
      if (el.textContent !== text) el.textContent = text
    }
  }, [engine, loaded, dur, ready])

  const seekAt = (clientX: number): void => {
    const c = canvasRef.current
    if (!c || !ready) return
    const r = c.getBoundingClientRect()
    engine.seekPreview(clamp((clientX - r.left) / r.width, 0, 1) * dur)
  }
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    if (!ready) return
    e.currentTarget.setPointerCapture(e.pointerId)
    seekAt(e.clientX)
  }
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    setHoverX(e.clientX - e.currentTarget.getBoundingClientRect().left)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) seekAt(e.clientX)
  }
  const nudge = (d: number): void => { if (ready) engine.seekPreview(engine.previewPosition() + d) }

  const ctl = 'w-8 h-8 rounded-full flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-[var(--surface-raised)] transition-colors disabled:opacity-40 disabled:pointer-events-none'
  const canvasW = canvasRef.current?.clientWidth || 1
  return (
    <div
      className="relative shrink-0 border-t border-[var(--border)] px-3 pt-2.5 pb-3 animate-slide-up"
      style={{ background: 'linear-gradient(180deg, rgb(var(--accent-rgb) / 0.16), rgb(var(--accent-rgb) / 0.04) 75%, transparent)' }}
    >
      <div className="flex items-center gap-2.5">
        {sounding
          ? <LevelBars engine={engine} bars={4} className="h-4 w-[18px] gap-[2px] shrink-0" barClass="w-[3px] bg-accent" />
          : <span className="h-4 w-[18px] shrink-0 flex items-end gap-[2px]">{[0, 1, 2, 3].map((i) => <span key={i} className="w-[3px] h-[3px] rounded-full bg-accent/60" />)}</span>}
        <div className="min-w-0 flex-1">
          <div className="text-[10px] uppercase tracking-[0.14em] font-semibold text-accent">
            {!loaded ? `Loading${progress !== undefined ? ` ${Math.round(progress * 100)}%` : '…'}` : sounding ? 'Now previewing' : 'Paused'}
          </div>
          <div className="text-[13px] font-semibold text-text-primary truncate" title={take.id}>{take.name}</div>
        </div>
        <button className="w-6 h-6 shrink-0 rounded-md flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-[var(--surface-raised)]" title="Close preview (Esc)" onClick={onClose}>
          <X size={14} />
        </button>
      </div>

      <div className="relative mt-2.5">
        <canvas
          ref={canvasRef}
          className={`block w-full ${ready ? 'cursor-pointer' : 'cursor-wait'}`}
          style={{ height: DECK_WAVE_H }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerLeave={() => setHoverX(null)}
        />
        {hoverX != null && ready && (
          <div
            className="absolute top-0 -translate-x-1/2 -translate-y-[calc(100%+4px)] px-1.5 py-0.5 rounded bg-black/85 text-[10px] font-mono text-white pointer-events-none whitespace-nowrap"
            style={{ left: clamp(hoverX, 16, canvasW - 16) }}
          >
            {formatTime(clamp(hoverX / canvasW, 0, 1) * dur)}
          </div>
        )}
      </div>

      <div className="mt-1 flex items-center justify-between text-[11px] font-mono tabular-nums text-text-muted">
        <span ref={timeRef}>0:00 / {formatTime(dur)}</span>
        {take.position != null && <span title="Where it was recorded in the session">@ {formatTime(take.position)}</span>}
      </div>

      <div className="mt-1.5 flex items-center gap-0.5">
        <button className={ctl} title="Back to start" disabled={!ready} onClick={() => engine.seekPreview(0)}><SkipBack size={15} /></button>
        <button className={ctl} title="Back 5 s" disabled={!ready} onClick={() => nudge(-5)}><RotateCcw size={15} /></button>
        <button
          className="w-10 h-10 mx-0.5 shrink-0 rounded-full flex items-center justify-center bg-accent text-white hover:bg-accent-hover hover:scale-105 active:scale-95 transition-all shadow-[0_4px_18px_rgb(var(--accent-rgb)/0.45)] disabled:opacity-60"
          title={sounding ? 'Pause (Space)' : 'Play (Space)'}
          disabled={!loaded}
          onClick={onToggle}
        >
          {!loaded ? <Loader2 size={17} className="animate-spin" /> : sounding ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" className="ml-0.5" />}
        </button>
        <button className={ctl} title="Forward 5 s" disabled={!ready} onClick={() => nudge(5)}><RotateCw size={15} /></button>
        <button className={`${ctl} ${loop ? '!text-accent bg-accent/15' : ''}`} title="Loop the preview" onClick={onLoop}><Repeat size={15} /></button>
        <div className="flex-1" />
        <button
          className={`h-8 px-2.5 shrink-0 rounded-full flex items-center gap-1 text-xs font-medium transition-colors ${placed ? 'text-text-muted bg-[var(--surface-raised)]' : 'text-accent bg-accent/15 hover:bg-accent/25'}`}
          title={take.kind === 'bounce' ? 'Use it as the reference' : 'Drop it on the timeline where it was recorded'}
          onClick={onPlace}
        >
          {placed ? <Check size={13} /> : <Plus size={13} />} {take.kind === 'bounce' ? 'Reference' : placed ? 'Placed' : 'Place'}
        </button>
      </div>

      <div className="mt-2 flex items-center gap-2 text-text-muted" title={`Preview volume ${Math.round(volume * 100)}%`}>
        <button className="shrink-0 hover:text-text-primary" onClick={() => onVolume(volume > 0 ? 0 : 1)}>
          {volume > 0 ? <Volume2 size={14} /> : <VolumeX size={14} />}
        </button>
        <input type="range" min={0} max={1.5} step={0.01} value={volume} onChange={(e) => onVolume(Number(e.target.value))} className="flex-1 h-1 accent-[rgb(var(--accent-rgb))]" />
      </div>
    </div>
  )
}
