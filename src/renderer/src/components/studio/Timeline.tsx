// The Studio timeline: track and folder headers, clips and their waveforms, the ruler and the playhead.
import React, { memo, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ChevronDown, ChevronRight, Link2, Spline, Trash2 } from 'lucide-react'
import { PEAKS_PER_SEC, type SessionEngine, formatTime, hasEffects, silentSpans, audibleSpans, takeKey, clipAudioState, clipSpeed, reversedPeaks, stretchVersion, subscribeStretches, takeTime, type LaneFx, type LoadedTake, type LoopRange, type SmClip, type SmTrack, type Take, type TakeFolder } from '../../lib/sessionMaker'
import { showGain, showPan, gainToFader, faderToGain } from '../../lib/studio/automation'
import { fadeShape } from '../../lib/studio/dsp/clips'
import { KEPT, HEADER_W, RULER_H, TILE_W, dbOf, leaveField, retimeLabel, type DragMode, type Tool } from './ui'
import { Knob, LevelMeter, MiniSlider } from './controls'
import { MARKER_H } from './shared'
import { useLoadProgress } from './Bin'
import { FxButton } from './LaneFx'
import { useShown, type Shown } from './shown'

/** A take folder's header: fold, name, M/S for every lane in it. */
export const FolderHeader = memo(function FolderHeader({ folder, members, height, open, selected, onToggle, onRename, onPointerDown, onMute, onSolo, onFx, onMenu }: {
  folder: TakeFolder; members: SmTrack[]; height: number; open: boolean; selected: boolean
  onToggle: (id: string) => void
  onRename: (id: string, name: string) => void
  onPointerDown: (id: string, e: React.PointerEvent) => void
  onMute: (id: string) => void
  onSolo: (id: string) => void
  /** Opens the FX popover on every lane in the folder. */
  onFx: (id: string, anchor: HTMLElement) => void
  onMenu: (id: string, e: React.MouseEvent) => void
}): JSX.Element {
  const muted = members.length > 0 && members.every((t) => t.muted)
  const solo = members.length > 0 && members.every((t) => t.solo)
  const takes = members.reduce((n, t) => n + t.clips.length, 0)
  const toggleCls = (on: boolean, onCls: string): string =>
    `w-6 h-6 rounded-md text-[11px] font-bold transition-colors ${on ? onCls : 'bg-[var(--surface)] text-text-muted hover:text-text-primary'}`
  return (
    <div
      className="group sticky left-0 z-10 shrink-0 flex bg-[var(--surface-raised)] border-r border-[var(--border)] cursor-grab"
      style={{ width: HEADER_W }}
      title="Take folder: the comp lane shows what plays from its lanes · click to select them · drag to move it · right-click for more"
      onPointerDown={(e) => {
        const el = e.target as HTMLElement
        if (e.button !== 0 || el.closest('button') || (el instanceof HTMLInputElement && document.activeElement === el)) return
        onPointerDown(folder.id, e)
      }}
      onContextMenu={(e) => onMenu(folder.id, e)}
    >
      {selected && <div className="absolute inset-0 pointer-events-none bg-accent/10 ring-1 ring-inset ring-accent/40" />}
      <div className="flex-1 min-w-0 flex flex-col justify-center gap-1 px-1.5">
        <div className="flex items-center gap-1">
          <button
            className="w-6 h-6 shrink-0 rounded-md flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-overlay"
            title={open ? 'Fold to the comp lane' : 'Show the take lanes'}
            onClick={() => onToggle(folder.id)}
          >
            {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>
          <input
            data-folder-name={folder.id}
            value={folder.name}
            placeholder="Take folder"
            onChange={(e) => onRename(folder.id, e.target.value)} onKeyDown={leaveField}
            className="flex-1 min-w-0 h-6 px-1 rounded bg-transparent hover:bg-[var(--surface)] focus:bg-[var(--surface)] text-[13px] font-semibold text-text-primary outline-none"
          />
          <button className={toggleCls(muted, 'bg-amber-500/80 text-black')} title="Mute every lane in the folder" onClick={() => onMute(folder.id)}>M</button>
          <button className={toggleCls(solo, 'bg-emerald-500/80 text-black')} title="Solo every lane in the folder" onClick={() => onSolo(folder.id)}>S</button>
          {members.length > 0 && <FxButton active={members.some(hasEffects)} title="Effects on every lane in the folder" onOpen={(el) => onFx(folder.id, el)} />}
        </div>
        {height > 58 && (
          <div className="pl-7 text-[11px] text-text-muted truncate">
            {members.length} lane{members.length === 1 ? '' : 's'} · {takes} take{takes === 1 ? '' : 's'}
          </div>
        )}
      </div>
    </div>
  )
})

/** What a folder's lanes add up to: each heard stretch drawn in its lane's colour, with a
 *  warning band wherever two takes still play at once. */
export const CompLane = memo(function CompLane({ members, loaded, takesById, pps, shown, top, width, height, selectedSet, onClipDown, onLanePointerDown, onMenu }: {
  members: { track: SmTrack; color: string; heard: boolean }[]
  loaded: Map<string, LoadedTake>; takesById: Map<string, Take>; pps: number; shown: Shown; top: number; width: number; height: number; selectedSet: Set<string>
  onClipDown: (e: React.PointerEvent, clipId: string) => void
  onLanePointerDown: (e: React.PointerEvent) => void
  onMenu: (takeId: string, e: React.MouseEvent, clipId?: string) => void
}): JSX.Element {
  const { from: left, to: right, top: above, bottom: below } = useShown(shown), near = top < below && top + height > above
  const segs = members.flatMap((m) => (m.heard
    ? m.track.clips.flatMap((c) => audibleSpans(c).map(([a, b]) => ({ key: `${c.id}:${a}`, clip: c, color: m.color, view: { ...c, start: c.start + a, offset: takeTime(c, c.start + a), length: b - a } })))
    : []))
  // Sweep for stretches with two or more takes heard; comp edges meet exactly, so skip slivers.
  const edges = segs.flatMap((sg): [number, number][] => [[sg.view.start, 1], [sg.view.start + sg.view.length, -1]]).sort((x, y) => x[0] - y[0] || x[1] - y[1])
  const clashes: { from: number; to: number; n: number }[] = []
  let n = 0, from = 0, most = 0
  for (const [t, d] of edges) {
    const before = n
    n += d
    if (before < 2 && n >= 2) { from = t; most = n }
    else if (n >= 2) most = Math.max(most, n)
    else if (before >= 2 && t - from > 0.02) clashes.push({ from, to: t, n: most })
  }
  return (
    <div className="relative isolate shrink-0" style={{ width }} onPointerDown={onLanePointerDown}>
      {!segs.length && (
        <div className="sticky left-0 inline-block px-2 pt-2 text-[11px] text-text-muted pointer-events-none">Comp - what plays from the lanes in this folder</div>
      )}
      {segs.filter(({ view }) => near && view.start < right && view.start + view.length > left).map((sg) => {
        const w = Math.max(1, sg.view.length * pps)
        const lt = loaded.get(sg.clip.takeId)
        return (
          <div
            key={sg.key}
            className="absolute top-1 bottom-1 overflow-hidden cursor-pointer"
            style={{ left: sg.view.start * pps, width: w, background: `color-mix(in srgb, ${sg.color} 22%, transparent)`, borderTop: `2px solid ${sg.color}` }}
            title={`${takesById.get(sg.clip.takeId)?.name ?? 'Missing take'} - click to select it`}
            onPointerDown={(e) => onClipDown(e, sg.clip.id)}
            onContextMenu={(e) => onMenu(sg.clip.takeId, e, sg.clip.id)}
          >
            {lt && Array.from({ length: Math.ceil(w / TILE_W) }, (_, i) => (
              <WaveTile key={i} loaded={lt} clip={sg.view} pps={pps} height={height - 10} x={i * TILE_W} width={Math.min(TILE_W, w - i * TILE_W)} color={sg.color} />
            ))}
            {selectedSet.has(sg.clip.id) && <div className="absolute inset-0 ring-2 ring-inset ring-text-primary/80 pointer-events-none" />}
          </div>
        )
      })}
      {clashes.filter((c) => c.to > Math.max(0, left) && c.from < right).map((c) => (
        <div
          key={c.from}
          className="absolute top-0 h-1.5 z-10 bg-amber-400/90"
          // A take can start before time 0; keep the band inside the lane, off the header.
          style={{ left: Math.max(0, c.from) * pps, width: (c.to - Math.max(0, c.from)) * pps }}
          title={`${c.n} takes play at once here - swipe one (K) or comp it (C)`}
        />
      ))}
    </div>
  )
})

export const TrackHeader = memo(function TrackHeader({ track, engine, height, nested = false, color, selected, groupSize, onSelect, onFx, onAuto, onChange, onSettle, onRemove, onMenu }: {
  track: SmTrack; engine: SessionEngine; height: number; nested?: boolean; color: string; selected: boolean; groupSize: number
  onSelect: (id: string, e: React.PointerEvent) => void
  /** Opens the FX popover - on every selected lane when this one is among them. */
  onFx: (id: string, anchor: HTMLElement) => void
  onAuto: (id: string, anchor: HTMLElement) => void
  onChange: (id: string, patch: Partial<SmTrack>, history?: boolean) => void
  onSettle: () => void
  onRemove: (id: string) => void
  onMenu: (id: string, e: React.MouseEvent) => void
}): JSX.Element {
  const toggleCls = (on: boolean, onCls: string): string =>
    `w-6 h-[22px] shrink-0 rounded-md text-[11px] font-bold flex items-center justify-center transition-colors ${on ? onCls : 'bg-[var(--surface-raised)] text-text-muted hover:text-text-primary'}`
  const many = groupSize > 1 ? ` (all ${groupSize} selected tracks)` : ''
  const small = height < 60
  const buttons = (
    <>
      <button className={toggleCls(track.muted, 'bg-amber-500/80 text-black')} title={`Mute${many}`} aria-pressed={track.muted} onClick={() => onChange(track.id, track.muted ? { muted: false } : { muted: true, solo: false })}>M</button>
      <button className={toggleCls(track.solo, 'bg-emerald-500/80 text-black')} title={`Solo${many}`} aria-pressed={track.solo} onClick={() => onChange(track.id, track.solo ? { solo: false } : { solo: true, muted: false })}>S</button>
    </>
  )
  return (
    <div
      className="group sticky left-0 z-10 shrink-0 flex bg-[var(--surface)] border-r border-[var(--border)] cursor-grab"
      style={{ width: HEADER_W }}
      title="Click to select · Ctrl+click to add · Shift+click for a range · drag to reorder (Alt+↑/↓) · right-click for more"
      onPointerDown={(e) => {
        const el = e.target as HTMLElement
        // Buttons, knobs and sliders act on their own; the name selects too, unless it's already being edited.
        if (e.button !== 0 || el.closest('button, [role=slider]') || (el instanceof HTMLInputElement && document.activeElement === el)) return
        onSelect(track.id, e)
      }}
      onContextMenu={(e) => onMenu(track.id, e)}
    >
      {selected && <div className="absolute inset-0 pointer-events-none bg-accent/10 ring-1 ring-inset ring-accent/40" />}
      {nested && <div className="w-3 shrink-0 bg-[var(--surface-raised)] border-r border-[var(--border)]" />}
      <div className="w-1 shrink-0" style={{ background: color }} />
      <div className="flex-1 min-w-0 flex flex-col justify-center gap-1 px-2">
        <div className="flex items-center gap-1">
          <input
            data-track-name={track.id} aria-label="Track name"
            value={track.name}
            onChange={(e) => onChange(track.id, { name: e.target.value }, false)} onKeyDown={leaveField}
            className="flex-1 min-w-0 h-[22px] px-1 rounded bg-transparent hover:bg-[var(--surface-raised)] focus:bg-[var(--surface-raised)] text-[13px] font-medium text-text-primary outline-none truncate"
          />
          {small ? <>{hasEffects(track) && <FxButton active title={`Effects${many}`} onOpen={(el) => onFx(track.id, el)} />}{buttons}</> : (
            <button className="w-6 h-[22px] shrink-0 rounded-md flex items-center justify-center text-text-muted hover:text-red-400 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition" title={groupSize > 1 ? `Delete ${groupSize} tracks` : 'Delete track'} onClick={() => onRemove(track.id)}>
              <Trash2 size={13} />
            </button>
          )}
        </div>
        {!small && (
          <div className="flex items-center gap-1">
            {buttons}
            <FxButton active={hasEffects(track)} title={`Effects${many}`} onOpen={(el) => onFx(track.id, el)} />
            <button className={toggleCls(!!track.auto?.some((a) => a.pts.length && !a.off), 'bg-accent/20 text-accent')} title="Automation: draw a control's moves along the song" onClick={(e) => onAuto(track.id, e.currentTarget)}><Spline size={12} /></button>
            <div className="flex-1 min-w-0 px-1.5">
              <MiniSlider value={gainToFader(track.gain)} def={gainToFader(1)} automated={!!track.auto?.some((a) => a.to === 'gain' && a.pts.length && !a.off)} title={`Volume ${showGain(track.gain)}${many} - double-click for 0 dB`} className="h-1" onChange={(x) => { const g = faderToGain(x); onChange(track.id, { gain: Math.abs(g - 1) < 0.03 ? 1 : g }, false) }} onDone={onSettle} />
            </div>
            <Knob size={20} title={`Pan: ${showPan(track.pan ?? 0)}${many} - double-click to center`} text={showPan(track.pan ?? 0)} value={((track.pan ?? 0) + 1) / 2} def={0.5} centre={0.5} automated={!!track.auto?.some((a) => a.to === 'pan' && a.pts.length && !a.off)} onChange={(x) => onChange(track.id, { pan: Math.abs(x - 0.5) < 0.012 ? 0 : x * 2 - 1 }, false)} onDone={onSettle} />
          </div>
        )}
        <LevelMeter hub={engine.meters} id={track.id} width={HEADER_W - 24 - (nested ? 12 : 0)} height={small ? 3 : 4} horizontal />
      </div>
    </div>
  )
})

/** A fade's line, or what it takes away, in a 100 by 100 box. */
function fadePath(curve: number, out: boolean, fill: boolean): string {
  let d = fill ? 'M0 0' : ''
  for (let i = 0; i <= 16; i++) { const x = i / 16, y = 100 - 100 * fadeShape(out ? 1 - x : x, curve); d += `${d ? ' L' : 'M'}${(x * 100).toFixed(1)} ${y.toFixed(1)}` }
  return fill ? `${d} L100 0 Z` : d
}

const CURSORS: Record<Tool, string> = { select: 'cursor-grab active:cursor-grabbing', cut: 'cursor-crosshair', slip: 'cursor-ew-resize', comp: 'cursor-text', mute: 'cursor-pointer', erase: 'cursor-pointer', draw: 'cursor-copy' }

/** A lane's clips, the ones near what the timeline shows. */
export const LaneClips = memo(function LaneClips({ clips, shown, top, takesById, loaded, failed, selectedSet, swipe, ...rest }: {
  clips: readonly SmClip[]; shown: Shown; top: number; takesById: Map<string, Take>; zipPath: string; loaded: Map<string, LoadedTake>; failed: Set<string>
  pps: number; height: number; color: string; selectedSet: Set<string>; tool: Tool; fx: LaneFx | null
  swipe: { clipId: string; from: number; to: number } | null
  onPointerDown: (e: React.PointerEvent, clipId: string, mode: DragMode) => void
  onDoubleClick: (clipId: string) => void
  onMenu: (takeId: string, e: React.MouseEvent, clipId?: string) => void
}): JSX.Element {
  const { from, to, top: above, bottom: below } = useShown(shown)
  if (top > below || top + rest.height < above) return <></>
  return (
    <>
      {clips.map((c) => c.start < to && c.start + c.length > from && (
        <ClipView key={c.id} clip={c} take={takesById.get(c.takeId)} loaded={loaded.get(c.takeId)} failed={failed.has(c.takeId)} selected={selectedSet.has(c.id)} swipe={swipe?.clipId === c.id ? swipe : undefined} {...rest} />
      ))}
    </>
  )
})

const ClipView = memo(function ClipView({ clip, take, zipPath, loaded, failed, pps, height, color, selected, tool, swipe, fx, onPointerDown, onDoubleClick, onMenu }: {
  clip: SmClip; take: Take | undefined; zipPath: string; loaded: LoadedTake | undefined; failed: boolean; pps: number; height: number; color: string; selected: boolean
  tool: Tool
  /** The lane's plug-in chain, if it has one on. */
  fx: LaneFx | null
  /** The stretch being swiped across this clip right now, timeline seconds. */
  swipe?: { from: number; to: number }
  onPointerDown: (e: React.PointerEvent, clipId: string, mode: DragMode) => void
  onDoubleClick: (clipId: string) => void
  onMenu: (takeId: string, e: React.MouseEvent, clipId?: string) => void
}): JSX.Element {
  const progress = useLoadProgress(takeKey(zipPath, clip.takeId))
  useSyncExternalStore(subscribeStretches, stretchVersion)
  const audio = loaded && !clip.muted ? clipAudioState(clip, loaded.buffer, fx) : null
  const audioNote = audio?.stage === 'stretching' ? ' · stretching…' : audio?.stage === 'plugins' ? ' · plug-ins…' : audio?.stage === 'failed' ? ` · plug-in failed (${audio.error}) - playing dry` : ''
  const w = Math.max(2, clip.length * pps)
  const left = clip.start * pps
  // Zoomed out this far a clip is a mark in its colour: no waveform, name or handles would fit.
  const tiny = w < 14
  const tiles = Math.ceil(w / TILE_W)
  const grab = tool === 'select' || tool === 'comp', own = clip.color ?? color
  const handle = 'absolute top-0 bottom-0 cursor-ew-resize z-10'
  const fadeHandle = 'absolute top-0 w-3 h-3 rounded-sm bg-white/90 border border-black/30 cursor-ew-resize z-20 opacity-0 group-hover:opacity-100'
  const fadeInW = clip.fadeIn * pps, fadeOutW = clip.fadeOut * pps, ci = clip.fadeInCurve ?? 0, co = clip.fadeOutCurve ?? 0
  const silences = clip.muted || tiny ? [] : silentSpans(clip)
  // Bends a fade: the handle rides on the middle of its line.
  const bend = (out: boolean, fw: number, curve: number): JSX.Element | false => fw > 26 && height > 50 && (
    <div
      className="absolute w-2.5 h-2.5 rounded-full border-2 border-white/90 bg-black/50 cursor-ns-resize z-20 opacity-0 group-hover:opacity-100"
      style={{ [out ? 'right' : 'left']: fw / 2 - 5, top: `calc(${100 - 100 * fadeShape(0.5, curve)}% - 5px)` }} title="Drag up or down to shape the fade" onPointerDown={(e) => onPointerDown(e, clip.id, out ? 'bendOut' : 'bendIn')}
    />
  )
  return (
    <div
      data-clip={clip.id}
      className={`group absolute top-1 bottom-1 rounded-md overflow-hidden ${CURSORS[tool]}`}
      style={{ left, width: w, opacity: clip.muted ? 0.35 : 1, background: `color-mix(in srgb, ${own} 22%, transparent)`, border: `1px ${failed && !loaded ? 'dashed' : 'solid'} color-mix(in srgb, ${own} 70%, transparent)` }}
      onPointerDown={(e) => onPointerDown(e, clip.id, 'move')}
      onDoubleClick={(e) => { if (tool === 'select') { e.stopPropagation(); onDoubleClick(clip.id) } }}
      onContextMenu={(e) => onMenu(clip.takeId, e, clip.id)}
    >
      {loaded && !tiny && Array.from({ length: tiles }, (_, i) => (
        <WaveTile key={i} loaded={loaded} clip={clip} pps={pps} height={height - 10} x={i * TILE_W} width={Math.min(TILE_W, w - i * TILE_W)} color={own} />
      ))}
      {silences.map(([a, b]) => (
        <div
          key={a}
          className="absolute top-0 bottom-0 pointer-events-none"
          style={{ left: a * pps, width: (b - a) * pps, background: 'repeating-linear-gradient(135deg, rgba(0,0,0,0.55) 0 4px, rgba(0,0,0,0.4) 4px 8px)' }}
        />
      ))}
      {swipe && swipe.to > swipe.from && (
        <div
          className="absolute top-0 bottom-0 pointer-events-none border-x-2"
          style={{ left: (swipe.from - clip.start) * pps, width: (swipe.to - swipe.from) * pps, background: 'rgba(255,255,255,0.18)', borderColor: own }}
        />
      )}
      {([[false, fadeInW, ci], [true, fadeOutW, co]] as const).map(([out, fw, curve]) => fw > 0 && !tiny && (
        <svg key={out ? 'o' : 'i'} className={`absolute top-0 h-full pointer-events-none ${out ? 'right-0' : 'left-0'}`} width={fw} preserveAspectRatio="none" viewBox="0 0 100 100">
          <path d={fadePath(curve, out, true)} fill="rgba(0,0,0,0.35)" /><path d={fadePath(curve, out, false)} fill="none" stroke="var(--text-primary)" strokeOpacity={0.75} strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
        </svg>
      ))}
      {w > 30 && <div className={`absolute left-1.5 top-0.5 right-1.5 text-[11px] font-medium truncate pointer-events-none ${tool === 'select' && fadeInW < 20 && w > 60 ? 'group-hover:pl-3' : ''}`} style={{ color: `color-mix(in srgb, ${own} 60%, var(--text-primary))` }}>
        {clip.group && <Link2 size={11} className="inline -mt-0.5 mr-1" />}{!loaded && <span className={failed ? 'text-red-400' : 'opacity-70'}>{failed ? 'Didn’t load · ' : progress !== undefined ? `Loading ${Math.round(progress * 100)}% · ` : 'Loading · '}</span>}{clip.muted ? '(muted) ' : ''}{clip.name ?? take?.name ?? 'Missing take'}{clip.reversed ? ' · reversed' : ''}{retimeLabel(clip) ? ` · ${retimeLabel(clip)}` : ''}{audioNote}{clip.gain !== 1 ? ` · ${dbOf(clip.gain).toFixed(1)} dB` : ''}{clip.pan ? ` · ${showPan(clip.pan)}` : ''}
      </div>}
      {selected && <div className="absolute inset-0 rounded-[5px] ring-2 ring-inset ring-text-primary/80 pointer-events-none z-10" />}
      {grab && !tiny && (
        <>
          <div className={`${handle} left-0`} style={{ width: Math.min(8, w / 4) }} title="Drag to trim, Ctrl+drag to stretch" onPointerDown={(e) => onPointerDown(e, clip.id, 'trimL')} />
          <div className={`${handle} right-0`} style={{ width: Math.min(8, w / 4) }} title="Drag to trim, Ctrl+drag to stretch" onPointerDown={(e) => onPointerDown(e, clip.id, 'trimR')} />
        </>
      )}
      {tool === 'select' && w > 30 && (
        <>
          <div className={fadeHandle} style={{ left: Math.max(2, fadeInW - 6) }} title="Fade in" onPointerDown={(e) => onPointerDown(e, clip.id, 'fadeIn')} />
          <div className={fadeHandle} style={{ right: Math.max(2, fadeOutW - 6) }} title="Fade out" onPointerDown={(e) => onPointerDown(e, clip.id, 'fadeOut')} />
          {bend(false, fadeInW, ci)}{bend(true, fadeOutW, co)}
          {w > 90 && height > 50 && <div className="absolute left-1/2 bottom-0.5 -translate-x-1/2 px-1.5 h-4 rounded-full bg-black/55 text-white text-[10px] leading-4 tabular-nums cursor-ns-resize z-20 opacity-0 group-hover:opacity-100" title="Drag up or down for the clip's volume, double-click for 0 dB" onPointerDown={(e) => onPointerDown(e, clip.id, 'gain')}>{showGain(clip.gain)}</div>}
        </>
      )}
    </div>
  )
})

/** Tells tiles whether they're near what the timeline shows. A long beat zoomed in is hundreds of tiles,
 *  and drawing them all on every zoom step held the page up for half a second. */
const watchers = new WeakMap<Element, IntersectionObserver>(), told = new WeakMap<Element, (near: boolean) => void>()
function watchNear(el: Element, tell: (near: boolean) => void): () => void {
  const root = el.closest('.timeline-scroll') ?? document.documentElement
  let seen = watchers.get(root)
  if (!seen) watchers.set(root, seen = new IntersectionObserver((all) => { for (const e of all) told.get(e.target)?.(e.isIntersecting) }, { root: root === document.documentElement ? null : root, rootMargin: '300px 600px' }))
  told.set(el, tell)
  seen.observe(el)
  return () => { seen.unobserve(el); told.delete(el) }
}

export const WaveTile = memo(function WaveTile({ loaded, clip, pps, height: h, x, width, color }: {
  loaded: LoadedTake; clip: SmClip; pps: number; height: number; x: number; width: number; color: string
}): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const speed = clipSpeed(clip), fine = pps / speed > 120
  const near = useRef(false), draw = useRef<(() => void) | null>(null)
  useEffect(() => watchNear(ref.current!, (on) => {
    if (on === near.current) return
    near.current = on
    if (on) draw.current?.()
    else if (ref.current) ref.current.width = 0
  }), [])
  useEffect(() => {
    draw.current = () => {
      const c = ref.current
      if (!c) return
      const dpr = window.devicePixelRatio || 1
      c.width = Math.max(1, Math.round(width * dpr))
      c.height = Math.round(h * dpr)
      const g = c.getContext('2d', KEPT)
      if (!g) return
      g.scale(dpr, dpr)
      g.clearRect(0, 0, width, h)
      g.fillStyle = color
      const top = h > 50 ? 6 : 3, mid = h / 2 + top
      const amp = Math.max(4, h / 2 - top - 2)
      const peaks = clip.reversed ? reversedPeaks(loaded.peaks) : loaded.peaks
      // Zoomed in past what the peaks hold, the samples themselves are drawn.
      const buf = loaded.buffer, wave = fine ? buf.getChannelData(0) : null, sr = buf.sampleRate, last = buf.length - 1
      for (let px = 0; px < width; px++) {
        const t0 = clip.offset + ((x + px) / pps) * speed
        if (wave) {
          const i0 = Math.floor(t0 * sr), i1 = Math.max(i0 + 1, Math.floor((t0 + speed / pps) * sr) + 1)
          let lo = Infinity, hi = -Infinity
          for (let i = i0; i <= i1; i++) { const v = wave[clip.reversed ? last - i : i] ?? 0; if (v < lo) lo = v; if (v > hi) hi = v }
          const a = mid - Math.min(1, hi * clip.gain) * amp, b = mid - Math.max(-1, lo * clip.gain) * amp
          g.fillRect(px, a - 0.5, 1, Math.max(1, b - a + 0.5))
          continue
        }
        const i0 = Math.floor(t0 * PEAKS_PER_SEC)
        const i1 = Math.max(i0 + 1, Math.floor((t0 + speed / pps) * PEAKS_PER_SEC))
        let m = 0
        for (let i = i0; i < i1 && i < peaks.length; i++) if (peaks[i] > m) m = peaks[i]
        const y = Math.max(0.5, Math.min(1, m * clip.gain) * amp)
        g.fillRect(px, mid - y, 1, y * 2)
      }
    }
    if (near.current) draw.current()
  }, [loaded, clip.offset, clip.gain, clip.reversed, speed, fine, pps, x, width, color, h])
  return <canvas ref={ref} className="absolute top-0 pointer-events-none" style={{ left: x, width, height: h, opacity: 0.85 }} />
})

export function Ruler({ shown, width, pps, bpm, perBar, gridOffset, loop, snap, onSeek, onPlay, onLoop }: {
  shown: Shown; width: number; pps: number; bpm: number | null; perBar: number; gridOffset: number
  loop: { start: number; end: number; on: boolean } | null
  snap: (t: number, alt: boolean) => number
  onSeek: (t: number) => void
  onPlay: (t: number) => void
  onLoop: (r: LoopRange) => void
}): JSX.Element {
  // A click seeks; a drag sets the loop range (snapped, Alt to ignore the grid).
  const [draft, setDraft] = useState<LoopRange | null>(null)
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    const left = e.currentTarget.getBoundingClientRect().left
    const x0 = e.clientX
    const t0 = (x0 - left) / pps
    let range: LoopRange | null = null
    const move = (ev: PointerEvent): void => {
      if (!range && Math.abs(ev.clientX - x0) < 8) return
      const a = snap(t0, ev.altKey), b = snap(Math.max(0, (ev.clientX - left) / pps), ev.altKey)
      range = { start: Math.max(0, Math.min(a, b)), end: Math.max(a, b) }
      setDraft(range)
    }
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      setDraft(null)
      // A drag that snaps to (almost) nothing is still a click.
      if (range && range.end - range.start > 0.05) onLoop(range)
      else onSeek(t0)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const band = draft ?? loop, { from, to } = useShown(shown)
  const marks: JSX.Element[] = []
  if (bpm) {
    const bar = (60 / bpm) * perBar
    const stride = Math.max(1, Math.pow(2, Math.ceil(Math.log2(56 / (bar * pps)))))
    // Counted from the first bar line, so the numbers stay the same ones wherever it's scrolled to.
    const first = Math.ceil(-gridOffset / bar), skip = Math.max(0, Math.floor(((from - gridOffset) / bar - first) / stride))
    for (let n = first + skip * stride; ; n += stride) {
      const t = gridOffset + n * bar
      const x = t * pps
      if (x > width || t > to) break
      // Zoomed right in, a bar is wider than the window: its beats are numbered too.
      if (stride === 1 && bar * pps >= 280) for (let b = 1; b < perBar; b++) {
        const at = t + (b * bar) / perBar
        if (at > 0 && at < to) marks.push(<div key={`${n}.${b}`} className="absolute top-1/2 bottom-0 border-l border-[var(--border)]" style={{ left: at * pps }}><span className="absolute left-1 -top-2.5 text-[10px] text-text-muted/70 tabular-nums">{n + 1}.{b + 1}</span></div>)
      }
      if (x < 0) continue
      marks.push(
        <div key={n} className="absolute top-0 bottom-0 border-l border-[var(--border)]" style={{ left: x }}>
          <span className="absolute left-1 top-1 text-[10px] text-text-muted tabular-nums">{n + 1}</span>
        </div>,
      )
    }
  } else {
    const steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800]
    const step = steps.find((s) => s * pps >= 70) ?? 3600
    for (let k = Math.max(0, Math.floor(from / step)); k * step * pps <= width && k * step <= to; k++) {
      const t = k * step
      marks.push(
        <div key={k} className="absolute top-0 bottom-0 border-l border-[var(--border)]" style={{ left: t * pps }}>
          <span className="absolute left-1 top-1 text-[10px] text-text-muted tabular-nums">{step < 1 ? formatTime(t) : formatTime(t).replace(/\.\d$/, '')}</span>
        </div>,
      )
    }
  }
  return (
    <div
      className="relative shrink-0 bg-[var(--surface)] border-b border-[var(--border)] cursor-text overflow-hidden"
      style={{ width }}
      onPointerDown={onPointerDown} onDoubleClick={(e) => onPlay((e.clientX - e.currentTarget.getBoundingClientRect().left) / pps)}
      title="Click to move the playhead, double-click to play from there, drag to set the loop"
    >
      {band && (
        <div
          className={`absolute bottom-0 h-2 rounded-sm ${draft || loop?.on ? 'bg-accent/70' : 'bg-text-muted/30'}`}
          style={{ left: band.start * pps, width: (band.end - band.start) * pps }}
        />
      )}
      {marks}
    </div>
  )
}

/** Bars, beats and the snap's own steps, drawn once behind every lane. As a repeating gradient on each lane
 *  the lines blurred into bands when zoomed in. */
export const GridLines = memo(function GridLines({ shown, pps, beat, perBar, step, offset }: { shown: Shown; pps: number; beat: number; perBar: number; step: number; offset: number }): JSX.Element {
  const { from, to } = useShown(shown), x0 = Math.max(0, from) * pps, bar = beat * perBar
  const lines = (every: number, over?: number): string => {
    let d = ''
    for (let k = Math.ceil((from - offset) / every - 1e-6); ; k++) {
      const t = offset + k * every
      if (t > to) return d
      if (t < 0 || (over && Math.abs(t / over - offset / over - Math.round((t - offset) / over)) < 1e-4)) continue
      d += `M${Math.round(t * pps - x0) + 0.5} 0V20000`
    }
  }
  // Lines closer than a few pixels would run into one gray: steps go first, then beats, then every other bar.
  const bars = bar * 2 ** Math.max(0, Math.ceil(Math.log2(12 / (bar * pps))))
  return (
    <svg className="absolute top-0 h-full pointer-events-none" style={{ left: HEADER_W + x0 }} width={Math.max(1, to * pps - x0)} shapeRendering="crispEdges" fill="none" stroke="var(--border)" aria-hidden>
      <path d={lines(bars)} />
      {beat * pps >= 5 && <path d={lines(beat, bar)} strokeOpacity={0.45} />}
      {step < beat && step * pps >= 9 && <path d={lines(step, beat)} strokeOpacity={0.22} />}
    </svg>
  )
})

/** Moves on its own rAF loop so the editor doesn't re-render 60 times a second. */
export function Playhead({ engine, pps, follow, scrollRef, onScrub, onPlay }: {
  engine: SessionEngine; pps: number; follow: boolean; scrollRef: React.RefObject<HTMLDivElement>
  onScrub: (t: number, phase: 'start' | 'move' | 'end') => void
  onPlay: () => void
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  // Grab the head or the line and drag it to move the playhead.
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    // On an automation lane the points under the line come first.
    const lane = document.elementsFromPoint(e.clientX, e.clientY).find((x) => x.matches('[data-auto-body]'))
    if (lane) { lane.dispatchEvent(new PointerEvent('pointerdown', e.nativeEvent)); return }
    const host = ref.current?.parentElement
    if (!host) return
    const at = (clientX: number): number => Math.max(0, (clientX - host.getBoundingClientRect().left - HEADER_W) / pps)
    onScrub(at(e.clientX), 'start')
    const move = (ev: PointerEvent): void => onScrub(at(ev.clientX), 'move')
    const up = (ev: PointerEvent): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.style.cursor = ''
      onScrub(at(ev.clientX), 'end')
    }
    document.body.style.cursor = 'ew-resize'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  useEffect(() => {
    let raf = 0
    // Manual scrolling (scrollbar drag, wheel) suspends follow until the playhead is back in view.
    let manual = false
    const el0 = scrollRef.current
    // Any scroll we didn't cause ourselves (scrollbar drag, wheel, trackpad) is manual; the scrollbar
    // doesn't reliably fire pointer events, so compare against the position we last set.
    let lastSet = el0?.scrollLeft ?? 0
    const onScroll = (): void => { if (el0 && Math.abs(el0.scrollLeft - lastSet) > 1) manual = true }
    el0?.addEventListener('scroll', onScroll, { passive: true })
    let lastX = NaN, lastCut = NaN
    const tick = (): void => {
      const x = HEADER_W + engine.position() * pps
      const el = scrollRef.current
      if (ref.current) {
        // Slide under the sticky track-header column instead of drawing over it.
        const cut = Math.max((el?.scrollLeft ?? 0) + HEADER_W - x, -20)
        if (x !== lastX) { ref.current.style.transform = `translateX(${x}px)`; lastX = x }
        if (cut !== lastCut) { ref.current.style.clipPath = `inset(0 -20px 0 ${cut}px)`; lastCut = cut }
      }
      if (follow && el && engine.playing) {
        const visL = el.scrollLeft + HEADER_W, visR = el.scrollLeft + el.clientWidth - 40
        const inView = x <= visR && x >= visL
        if (inView) manual = false
        else if (!manual) { el.scrollLeft = x - HEADER_W - 40; lastSet = el.scrollLeft }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      el0?.removeEventListener('scroll', onScroll)
    }
  }, [engine, pps, follow, scrollRef])
  return (
    <div ref={ref} className="absolute top-0 bottom-0 left-0 w-px bg-accent z-30 pointer-events-none">
      {/* Hit areas: the whole ruler height around the head, and a thin strip along the line. */}
      <div className="absolute -left-[7px] top-0 w-[15px] pointer-events-auto cursor-ew-resize" style={{ height: RULER_H }} onPointerDown={onPointerDown} title="Drag to move the playhead, double-click to play from it" onDoubleClick={onPlay} />
      <div className="absolute -left-[2px] bottom-0 w-[5px] pointer-events-auto cursor-ew-resize" style={{ top: RULER_H + MARKER_H }} onPointerDown={onPointerDown} />
      <div className="absolute -left-[5px] top-0 w-[11px] h-[11px] bg-accent pointer-events-none" style={{ clipPath: 'polygon(0 0, 100% 0, 50% 100%)' }} />
    </div>
  )
}

export function TimeReadout({ engine, bpm, perBar, gridOffset }: { engine: SessionEngine; bpm: number | null; perBar: number; gridOffset: number }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let raf = 0
    const tick = (): void => {
      const t = engine.position()
      let text = formatTime(t)
      if (bpm) {
        const beats = (t - gridOffset) / (60 / bpm)
        if (beats >= 0) text = `${Math.floor(beats / perBar) + 1}.${Math.floor(beats % perBar) + 1}  ·  ${text}`
      }
      if (ref.current && ref.current.textContent !== text) ref.current.textContent = text
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [engine, bpm, perBar, gridOffset])
  return <div ref={ref} className="min-w-[128px] px-2 text-sm font-mono tabular-nums text-text-primary whitespace-pre" />
}
