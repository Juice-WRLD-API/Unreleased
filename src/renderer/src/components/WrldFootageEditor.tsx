import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Film, Loader2, Pause, Play, Scissors, Trash2, Volume2, VolumeX, X } from 'lucide-react'
import { ModalOverlay, LockToggle } from './Modal'
import { buildStreamUrl } from '../lib/juicewrldApi'
import {
  getWrldFootage, getWrldFootageFile, proposeWrldFootage, saveWrldFootageFile,
  type FootageProposalClip, type WrldFootageClip, type WrldFootageCut,
} from '../lib/wrldFootageApi'
import { errorMessage } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { askFirst } from '../lib/askFirst'

// Cuts WRLD footage out of one video: play it, mark where a good part starts and ends, as many times as the file has
// good parts. Each mark is a clip of its own; WRLD picks a random clip, then a random stretch inside it. Opened from
// Files (right-click a video → WRLD footage) and from Admin → WRLD footage. Nothing is saved until Save, which sends
// the file's whole clip list in one request (saveWrldFootageFile).
// In 'propose' mode (anyone signed in) the clips already showing are drawn but can't change, and the new ones go to a
// trusted account for review (proposeWrldFootage). With `onPick` they're handed back instead: the comp upload form
// uses that for a video that is still only on this device, and sends them once its upload proposal exists.

/** The server turns away anything shorter (MIN_RANGE_SECONDS in accounts/wrld_footage_views.py). */
const MIN_LENGTH = 5
/** Frames in the filmstrip behind the timeline. */
const FRAMES = 16
const FRAME_W = 160
const FRAME_H = 90

interface Cut { key: string; id?: number; start: number | null; end: number | null; label: string }

let keySeq = 0
const newKey = (): string => `cut${++keySeq}`
const cutOf = (c: WrldFootageClip): Cut => ({ key: newKey(), id: c.id, start: c.start, end: c.end, label: c.label })
const snapshot = (cuts: Cut[]): string => JSON.stringify(cuts.map((c) => [c.id ?? null, c.start, c.end, c.label.trim()]))
const round = (t: number): number => Math.round(t * 10) / 10
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** Seconds as m:ss (h:mm:ss past an hour), with tenths when there are any. */
export function footageTime(s: number | null, tenths = true): string {
  if (s === null || !Number.isFinite(s)) return ''
  const whole = Math.floor(s + 1e-6)
  const h = Math.floor(whole / 3600)
  const m = Math.floor((whole % 3600) / 60)
  const sec = String(whole % 60).padStart(2, '0')
  const frac = Math.round((s - whole) * 10)
  const tail = tenths && frac > 0 && frac < 10 ? `.${frac}` : ''
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}${tail}` : `${m}:${sec}${tail}`
}

/** "90", "1:30", "1:30.5" or "1:02:03" as seconds, '' as null; undefined when it isn't a time. */
function parseTime(text: string): number | null | undefined {
  const t = text.trim()
  if (!t) return null
  if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d+)?$/.test(t)) return undefined
  return t.split(':').reduce((total, part) => total * 60 + Number(part), 0)
}

/** A time box that keeps what's typed until Enter or leaving it, then hands it over (or goes back if it's refused). */
function TimeField({ value, placeholder, title, onCommit }: {
  value: number | null
  placeholder: string
  title: string
  onCommit: (t: number | null) => boolean
}): JSX.Element {
  const [text, setText] = useState(() => footageTime(value))
  const [focused, setFocused] = useState(false)
  useEffect(() => { if (!focused) setText(footageTime(value)) }, [value, focused])
  const commit = (): void => {
    const t = parseTime(text)
    if (t === undefined || !onCommit(t === null ? null : round(t))) setText(footageTime(value))
  }
  return (
    <input
      value={text}
      placeholder={placeholder}
      title={title}
      onChange={(e) => setText(e.target.value)}
      onFocus={() => setFocused(true)}
      onBlur={() => { setFocused(false); commit() }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') { e.stopPropagation(); setText(footageTime(value)); setFocused(false); e.currentTarget.blur() }
      }}
      className={`w-[72px] h-7 rounded-lg bg-[var(--fill)] px-2 text-[11px] tabular-nums text-text-primary outline-none focus:ring-1 focus:ring-accent ${parseTime(text) === undefined ? 'ring-1 ring-red-400' : ''}`}
    />
  )
}

/** Stills from across the video, drawn by a second <video> that seeks from frame to frame. */
function Filmstrip({ src, duration }: { src: string; duration: number }): JSX.Element {
  const canvases = useRef<(HTMLCanvasElement | null)[]>([])
  useEffect(() => {
    if (!(duration > 0)) return
    const v = document.createElement('video')
    v.muted = true
    v.preload = 'auto'
    let stopped = false
    const seekTo = (t: number): Promise<void> => new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => done(() => reject(new Error('seek timed out'))), 10_000)
      const done = (fn: () => void): void => {
        window.clearTimeout(timer)
        v.removeEventListener('seeked', onSeeked)
        v.removeEventListener('error', onError)
        fn()
      }
      const onSeeked = (): void => done(() => resolve())
      const onError = (): void => done(() => reject(v.error))
      v.addEventListener('seeked', onSeeked)
      v.addEventListener('error', onError)
      v.currentTime = t
    })
    void (async () => {
      try {
        await new Promise<void>((resolve, reject) => {
          v.addEventListener('loadeddata', () => resolve(), { once: true })
          v.addEventListener('error', () => reject(v.error), { once: true })
          v.src = src
        })
        for (let i = 0; i < FRAMES && !stopped; i++) {
          await seekTo(((i + 0.5) / FRAMES) * duration)
          const canvas = canvases.current[i]
          const ctx = canvas?.getContext('2d')
          if (stopped || !ctx || !v.videoWidth) continue
          const scale = Math.max(FRAME_W / v.videoWidth, FRAME_H / v.videoHeight)
          const w = v.videoWidth * scale
          const h = v.videoHeight * scale
          ctx.drawImage(v, (FRAME_W - w) / 2, (FRAME_H - h) / 2, w, h)
          canvas!.style.opacity = '1'
        }
      } catch { /* the timeline works without stills */ }
    })()
    return () => {
      stopped = true
      v.removeAttribute('src')
      v.load()
    }
  }, [src, duration])
  return (
    <div className="absolute inset-0 flex overflow-hidden rounded-lg bg-black/60 pointer-events-none">
      {Array.from({ length: FRAMES }, (_, i) => (
        <canvas
          key={i}
          ref={(el) => { canvases.current[i] = el }}
          width={FRAME_W}
          height={FRAME_H}
          className="h-full min-w-0 flex-1 object-cover opacity-0 transition-opacity duration-500"
        />
      ))}
    </div>
  )
}

type Drag =
  | { kind: 'scrub' }
  | { kind: 'start' | 'end'; key: string }
  | { kind: 'move'; key: string; offset: number; length: number }

export default function WrldFootageEditor({ path, onClose, onSaved, mode = 'admin', src: localSrc, onPick, initialPick }: {
  /** A video in Files' primary channel (or, with `src`, where its upload will put it). */
  path: string
  onClose: () => void
  onSaved?: (clips: WrldFootageClip[]) => void
  /** 'propose': suggest new clips for review; the clips already showing can't change here. */
  mode?: 'admin' | 'propose'
  /** Plays this instead of the file in Files: a video still only on this device. */
  src?: string
  /** Hands the picked clips back instead of sending them. */
  onPick?: (clips: FootageProposalClip[], notes: string) => void
  initialPick?: { clips: FootageProposalClip[]; notes: string }
}): JSX.Element {
  const proposing = mode === 'propose'
  const src = useMemo(() => localSrc ?? buildStreamUrl(path), [localSrc, path])
  const name = path.split('/').pop() ?? path
  const [cuts, setCuts] = useState<Cut[] | null>(null)
  /** Propose mode: the video's clips already showing in WRLD, drawn but fixed. */
  const [existing, setExisting] = useState<WrldFootageClip[]>([])
  const [notes, setNotes] = useState(initialPick?.notes ?? '')
  const [saved, setSaved] = useState('[]')
  const [savedCount, setSavedCount] = useState(0)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [duration, setDuration] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(true)
  const [markIn, setMarkIn] = useState<number | null>(null)
  const [hover, setHover] = useState<{ t: number; x: number } | null>(null)
  const [saving, setSaving] = useState(false)

  const rootRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const playheadRef = useRef<HTMLDivElement>(null)
  const pendingRef = useRef<HTMLDivElement>(null)
  const clockRef = useRef<HTMLSpanElement>(null)
  const drag = useRef<Drag | null>(null)
  const queuedSeek = useRef<number | null>(null)
  /** Playing one clip to hear it: stops at its end. */
  const preview = useRef<{ end: number } | null>(null)
  const markInRef = useRef<number | null>(null)
  markInRef.current = markIn
  const durationRef = useRef(0)
  durationRef.current = duration

  useEffect(() => {
    if (!proposing) return
    let live = true
    const list = (initialPick?.clips ?? []).map((c) => ({ key: newKey(), start: c.start, end: c.end, label: c.label }))
    setCuts(list)
    setSaved(snapshot(list))
    setSelected(list[0]?.key ?? null)
    if (!localSrc) getWrldFootage().then((all) => { if (live) setExisting(all.filter((c) => c.path === path)) }).catch(() => {})
    return () => { live = false }
  }, [path, proposing])

  useEffect(() => {
    if (proposing) return
    const ctrl = new AbortController()
    getWrldFootageFile(path, ctrl.signal).then((d) => {
      const list = d.clips.map(cutOf)
      setCuts(list)
      setSaved(snapshot(list))
      setSavedCount(list.length)
      setSelected(list[0]?.key ?? null)
    }).catch((e) => { if (!ctrl.signal.aborted) setLoadError(errorMessage(e, 'Could not load this file’s clips.')) })
    return () => ctrl.abort()
  }, [path])

  useEffect(() => { rootRef.current?.focus({ preventScroll: true }) }, [])

  const lo = (c: Cut): number => c.start ?? 0
  const hi = (c: Cut): number => c.end ?? duration
  const now = (): number => videoRef.current?.currentTime ?? 0

  /** Moves the playhead, the clock and the clip being marked without a render: this runs every frame while playing. */
  const paint = (t: number): void => {
    const d = durationRef.current
    if (playheadRef.current && d > 0) playheadRef.current.style.left = `${(t / d) * 100}%`
    if (clockRef.current) clockRef.current.textContent = footageTime(t, false)
    const from = markInRef.current
    if (pendingRef.current && from !== null && d > 0) {
      const a = Math.min(from, t)
      const b = Math.max(from, t)
      pendingRef.current.style.left = `${(a / d) * 100}%`
      pendingRef.current.style.width = `${((b - a) / d) * 100}%`
    }
  }

  useEffect(() => {
    if (!playing) return
    let raf = 0
    const step = (): void => {
      const v = videoRef.current
      if (v) {
        if (preview.current && v.currentTime >= preview.current.end) {
          preview.current = null
          v.pause()
        }
        paint(v.currentTime)
      }
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [playing])

  useEffect(() => { paint(now()) }, [markIn, duration])

  /** Seeks, but only one seek at a time: dragging over a big remote file would otherwise queue dozens of requests. */
  const seek = (t: number): void => {
    const v = videoRef.current
    const at = clamp(t, 0, durationRef.current || t)
    paint(at)
    if (!v) return
    if (v.seeking) queuedSeek.current = at
    else v.currentTime = at
  }

  const togglePlay = (): void => {
    const v = videoRef.current
    if (!v) return
    preview.current = null
    if (v.paused) void v.play().catch(() => {})
    else v.pause()
  }

  const update = (key: string, patch: Partial<Cut>): void =>
    setCuts((list) => (list ?? []).map((c) => (c.key === key ? { ...c, ...patch } : c)))

  const sorted = useMemo(() => [...(cuts ?? [])].sort((a, b) => lo(a) - lo(b)), [cuts, duration])
  const numberOf = (key: string): number => sorted.findIndex((c) => c.key === key) + 1
  const overlaps = useMemo(() => {
    const out: string[] = []
    for (let i = 1; i < sorted.length; i++) if (lo(sorted[i]) < hi(sorted[i - 1]) - 0.05) out.push(`${i} and ${i + 1}`)
    return out
  }, [sorted])

  /** I: a clip starts here. O: it ends here, and becomes a clip. */
  const markStart = (): void => setMarkIn(round(now()))
  const markEnd = (): void => {
    if (markIn === null) return
    const t = round(now())
    const a = Math.min(markIn, t)
    const b = Math.max(markIn, t)
    if (b - a < MIN_LENGTH) {
      showAppToast(`A clip needs at least ${MIN_LENGTH} seconds: play on a little further`, { tone: 'error' })
      return
    }
    const cut: Cut = { key: newKey(), start: a, end: b, label: '' }
    setCuts((list) => [...(list ?? []), cut])
    setSelected(cut.key)
    setMarkIn(null)
  }

  const removeCut = (key: string): void => {
    setCuts((list) => (list ?? []).filter((c) => c.key !== key))
    setSelected((s) => (s === key ? null : s))
  }

  const playCut = (c: Cut): void => {
    const v = videoRef.current
    if (!v) return
    setSelected(c.key)
    seek(lo(c))
    preview.current = { end: hi(c) }
    void v.play().catch(() => {})
  }

  /** Sets one end of a clip, keeping it at least MIN_LENGTH long. Says why when it can't. */
  const setEdge = (c: Cut, edge: 'start' | 'end', t: number | null): boolean => {
    const a = edge === 'start' ? (t ?? 0) : lo(c)
    const b = edge === 'end' ? (t ?? duration) : hi(c)
    if (duration > 0 && (t ?? 0) > duration) { showAppToast('That’s past the end of the video', { tone: 'error' }); return false }
    if (b - a < MIN_LENGTH) { showAppToast(`A clip needs at least ${MIN_LENGTH} seconds`, { tone: 'error' }); return false }
    update(c.key, { [edge]: t })
    return true
  }

  // Timeline: drag the empty bar to scrub, a clip to move it, its edges to trim it.
  const timeAt = (clientX: number): number => {
    const r = barRef.current?.getBoundingClientRect()
    if (!r || !(duration > 0)) return 0
    return clamp((clientX - r.left) / r.width, 0, 1) * duration
  }
  const grab = (e: ReactPointerEvent, d: Drag): void => {
    if (e.button !== 0 || !(duration > 0)) return
    e.stopPropagation()
    e.preventDefault()
    barRef.current?.setPointerCapture(e.pointerId)
    drag.current = d
    rootRef.current?.focus({ preventScroll: true })
  }
  const onBarDown = (e: ReactPointerEvent): void => {
    grab(e, { kind: 'scrub' })
    if (drag.current) { preview.current = null; seek(timeAt(e.clientX)) }
  }
  const onBarMove = (e: ReactPointerEvent): void => {
    const t = timeAt(e.clientX)
    const r = barRef.current?.getBoundingClientRect()
    if (r) setHover({ t, x: e.clientX - r.left })
    const d = drag.current
    if (!d) return
    if (d.kind === 'scrub') { seek(t); return }
    const c = cuts?.find((x) => x.key === d.key)
    if (!c) return
    if (d.kind === 'start') {
      const s = round(clamp(t, 0, hi(c) - MIN_LENGTH))
      update(c.key, { start: s })
      seek(s)
    } else if (d.kind === 'end') {
      const s = round(clamp(t, lo(c) + MIN_LENGTH, duration))
      update(c.key, { end: s })
      seek(s)
    } else if (d.kind === 'move') {
      const s = round(clamp(t - d.offset, 0, duration - d.length))
      update(c.key, { start: s, end: round(s + d.length) })
      seek(s)
    }
  }
  const onBarUp = (): void => { drag.current = null }

  const dirty = cuts !== null && (snapshot(cuts) !== saved || (proposing && notes !== (initialPick?.notes ?? '')))
  const total = sorted.reduce((sum, c) => sum + Math.max(0, hi(c) - lo(c)), 0)

  const close = async (): Promise<void> => {
    if (dirty && !(await askFirst({ title: 'Leave without saving these clips?', action: 'Leave', cancel: 'Stay', danger: true }))) return
    onClose()
  }

  const propose = async (): Promise<void> => {
    if (!cuts?.length) return
    const clips: FootageProposalClip[] = sorted.map((c) => ({ start: c.start, end: c.end, label: c.label.trim() }))
    if (onPick) { onPick(clips, notes.trim()); onClose(); return }
    setSaving(true)
    try {
      const made = await proposeWrldFootage({ path, clips, notes: notes.trim() })
      const n = `${clips.length} clip${clips.length === 1 ? '' : 's'}`
      showAppToast(made.status === 'approved' ? `${n} of ${name} added to WRLD footage` : `${n} of ${name} sent for review`)
      onClose()
    } catch (e) {
      showAppToast(`Couldn't send: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
      setSaving(false)
    }
  }

  const save = async (): Promise<void> => {
    if (proposing) { await propose(); return }
    if (!cuts) return
    setSaving(true)
    try {
      const body: WrldFootageCut[] = sorted.map((c) => ({ ...(c.id ? { id: c.id } : {}), start: c.start, end: c.end, label: c.label.trim() }))
      const result = await saveWrldFootageFile(path, body)
      showAppToast(result.clips.length
        ? `${result.clips.length} clip${result.clips.length === 1 ? '' : 's'} of ${name} in WRLD footage`
        : `${name} is out of WRLD footage`)
      onSaved?.(result.clips)
      onClose()
    } catch (e) {
      showAppToast(`Couldn't save: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
      setSaving(false)
    }
  }

  const onKeyDown = (e: ReactKeyboardEvent): void => {
    const target = e.target as HTMLElement
    if (target.closest('input, textarea, [contenteditable="true"]')) return
    const key = e.key.toLowerCase()
    const handled = (): void => { e.preventDefault(); e.stopPropagation() }
    if (key === ' ' || key === 'k') { handled(); togglePlay() }
    else if (key === 'arrowleft' || key === 'arrowright') {
      handled()
      seek(now() + (key === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 1 : 5))
    }
    else if (key === 'i') { handled(); markStart() }
    else if (key === 'o') { handled(); markEnd() }
    else if ((key === 'delete' || key === 'backspace') && selected) { handled(); removeCut(selected) }
    else if (key === 'escape') {
      handled()
      if (markIn !== null) setMarkIn(null)
      else close()
    }
  }

  const ready = duration > 0
  const pct = (t: number): string => `${(t / duration) * 100}%`
  const selectedCut = sorted.find((c) => c.key === selected) ?? null
  const button = 'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold transition-colors disabled:opacity-40 disabled:pointer-events-none'
  const quiet = `${button} text-text-secondary bg-[var(--fill)] hover:text-text-primary hover:bg-[var(--fill-strong)]`
  const kbd = 'hidden md:inline ml-1 px-1 rounded bg-black/20 text-[10px] font-medium opacity-70'

  return (
    <ModalOverlay
      onClose={close}
      closeOnEscape={false}
      zIndexClassName="z-[170]"
      panelClassName="bg-surface border border-[var(--border)] rounded-t-2xl md:rounded-2xl shadow-2xl w-full md:max-w-4xl max-h-[94svh]"
      minWidth={620} minHeight={520}
    >
      {({ onHandleMouseDown, locked, toggleLock, canLock }) => (
        <div ref={rootRef} tabIndex={-1} onKeyDown={onKeyDown} className="bg-surface w-full h-full flex flex-col min-h-0 outline-none">
          <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[var(--border)] shrink-0" onMouseDown={onHandleMouseDown}>
            <div className="min-w-0">
              <h2 className="flex items-center gap-2 text-text-primary text-sm font-semibold">
                <Film size={15} className="text-accent shrink-0" /> WRLD footage
              </h2>
              <p className="text-[11px] text-text-muted truncate" title={path}>
                {name}{proposing && ' · a trusted account reviews new clips before they show'}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {canLock && <LockToggle locked={locked} onClick={toggleLock} />}
              <button onClick={close} title="Close" className="text-text-muted hover:text-text-primary transition-colors">
                <X size={18} />
              </button>
            </div>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto">

            <div className="p-5 space-y-4">
              <div className="relative rounded-xl overflow-hidden bg-black aspect-video max-h-[46svh] mx-auto">
                <video
                  ref={videoRef}
                  src={src}
                  muted={muted}
                  playsInline
                  preload="auto"
                  onClick={togglePlay}
                  onLoadedMetadata={(e) => {
                    const d = e.currentTarget.duration
                    if (Number.isFinite(d) && d > 0) setDuration(d)
                  }}
                  onPlay={() => setPlaying(true)}
                  onPause={() => { setPlaying(false); paint(now()) }}
                  onSeeked={(e) => {
                    const next = queuedSeek.current
                    queuedSeek.current = null
                    if (next !== null) e.currentTarget.currentTime = next
                    else paint(e.currentTarget.currentTime)
                  }}
                  onTimeUpdate={(e) => { if (!playing) paint(e.currentTarget.currentTime) }}
                  className="w-full h-full object-contain cursor-pointer"
                />
                {!ready && (
                  <div className="absolute inset-0 grid place-items-center text-white/70">
                    <Loader2 size={20} className="animate-spin" />
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button onClick={togglePlay} disabled={!ready} title="Play or pause (Space)" className={`${quiet} w-9 px-0 justify-center`}>
                  {playing ? <Pause size={14} /> : <Play size={14} />}
                </button>
                <button onClick={() => setMuted((m) => !m)} title={muted ? 'Sound on' : 'Sound off'} className={`${quiet} w-9 px-0 justify-center`}>
                  {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                </button>
                <span className="text-xs tabular-nums text-text-secondary px-1">
                  <span ref={clockRef}>0:00</span>
                  <span className="text-text-muted"> / {ready ? footageTime(duration, false) : '-:--'}</span>
                </span>
                <div className="flex-1" />
                {markIn === null ? (
                  <button onClick={markStart} disabled={!ready} title="Start a clip where the video is (I)" className={`${button} bg-accent text-white hover:opacity-90`}>
                    <Scissors size={13} /> Start clip here <span className={kbd}>I</span>
                  </button>
                ) : (
                  <>
                    <span className="text-[11px] text-text-muted">from {footageTime(markIn, false)}</span>
                    <button onClick={() => setMarkIn(null)} className={quiet}>Cancel</button>
                    <button onClick={markEnd} title="End the clip where the video is (O)" className={`${button} bg-accent text-white hover:opacity-90`}>
                      <Scissors size={13} /> End clip here <span className={kbd}>O</span>
                    </button>
                  </>
                )}
              </div>

              <div>
                <div
                  ref={barRef}
                  onPointerDown={onBarDown}
                  onPointerMove={onBarMove}
                  onPointerUp={onBarUp}
                  onPointerCancel={onBarUp}
                  onPointerLeave={() => setHover(null)}
                  className={`relative h-14 rounded-lg select-none touch-none ${ready ? 'cursor-pointer' : 'opacity-50'}`}
                >
                  {ready && <Filmstrip src={src} duration={duration} />}
                  <div className="absolute inset-0 rounded-lg bg-black/35 pointer-events-none" />
                  {ready && existing.map((c) => (
                    <div
                      key={`x${c.id}`}
                      title={`Already showing${c.label ? `: ${c.label}` : ''}`}
                      className="absolute inset-y-2 rounded-md bg-white/15 ring-1 ring-white/30 pointer-events-none"
                      style={{ left: pct(c.start ?? 0), width: pct((c.end ?? duration) - (c.start ?? 0)) }}
                    />
                  ))}
                  {ready && sorted.map((c, i) => {
                    const on = c.key === selected
                    return (
                      <div
                        key={c.key}
                        onPointerDown={(e) => {
                          setSelected(c.key)
                          grab(e, { kind: 'move', key: c.key, offset: timeAt(e.clientX) - lo(c), length: hi(c) - lo(c) })
                        }}
                        title={`${c.label || `Clip ${i + 1}`}: ${footageTime(lo(c))}–${footageTime(hi(c))}`}
                        className={`absolute inset-y-0 rounded-md cursor-grab active:cursor-grabbing ${on ? 'bg-accent/40 ring-2 ring-accent z-10' : 'bg-accent/20 ring-1 ring-accent/70 hover:bg-accent/30'}`}
                        style={{ left: pct(lo(c)), width: pct(hi(c) - lo(c)) }}
                      >
                        <span className="absolute left-2 top-1 text-[10px] font-bold text-white drop-shadow pointer-events-none">{i + 1}</span>
                        <div onPointerDown={(e) => { setSelected(c.key); grab(e, { kind: 'start', key: c.key }) }}
                          className={`absolute -left-1 inset-y-0 w-2.5 cursor-ew-resize rounded-l-md ${on ? 'bg-accent' : ''}`} />
                        <div onPointerDown={(e) => { setSelected(c.key); grab(e, { kind: 'end', key: c.key }) }}
                          className={`absolute -right-1 inset-y-0 w-2.5 cursor-ew-resize rounded-r-md ${on ? 'bg-accent' : ''}`} />
                      </div>
                    )
                  })}
                  {ready && markIn !== null && (
                    <div ref={pendingRef} className="absolute inset-y-1 rounded-md border-2 border-dashed border-white/80 bg-white/15 pointer-events-none z-10" />
                  )}
                  {ready && <div ref={playheadRef} className="absolute -top-1 -bottom-1 w-0.5 -ml-px bg-white rounded-full shadow pointer-events-none z-20" />}
                  {ready && hover && (
                    <div className="absolute -top-6 -translate-x-1/2 px-1.5 py-0.5 rounded bg-black/80 text-[10px] tabular-nums text-white pointer-events-none z-30" style={{ left: hover.x }}>
                      {footageTime(hover.t, false)}
                    </div>
                  )}
                </div>
                <div className="flex justify-between mt-1 text-[10px] tabular-nums text-text-muted">
                  {[0, 0.25, 0.5, 0.75, 1].map((f) => <span key={f}>{ready ? footageTime(duration * f, false) : ''}</span>)}
                </div>
                {existing.length > 0 && (
                  <p className="mt-1.5 text-[11px] text-text-muted">
                    Already showing (light bands): {existing.map((c) => `${footageTime(c.start ?? 0, false)}–${c.end === null ? 'end' : footageTime(c.end, false)}`).join(', ')}
                  </p>
                )}
              </div>

              {loadError ? (
                <p className="text-xs text-red-400">{loadError}</p>
              ) : !cuts ? (
                <div className="flex justify-center py-4"><Loader2 size={16} className="animate-spin text-text-muted" /></div>
              ) : !sorted.length ? (
                <div className="rounded-xl bg-[var(--fill)] px-4 py-5 text-center space-y-2">
                  <p className="text-xs text-text-secondary">
                    Play the video and press <b>Start clip here</b> (I) where a good part begins, then <b>End clip here</b> (O)
                    where it ends. Do it again for every part worth showing. WRLD plays a random stretch of a random clip.
                    {proposing && ' A trusted account reviews your clips before they show.'}
                  </p>
                  <button onClick={() => { const c: Cut = { key: newKey(), start: null, end: null, label: '' }; setCuts([c]); setSelected(c.key) }}
                    disabled={!ready} className={quiet}>
                    Use the whole video
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {sorted.map((c, i) => {
                    const on = c.key === selected
                    return (
                      <div
                        key={c.key}
                        onClick={() => setSelected(c.key)}
                        className={`flex flex-wrap md:flex-nowrap items-center gap-2 rounded-xl px-2.5 py-1.5 transition-colors ${on ? 'bg-accent/10 ring-1 ring-accent/50' : 'bg-[var(--fill)] hover:bg-[var(--fill-strong)]'}`}
                      >
                        <span className={`w-6 h-6 shrink-0 grid place-items-center rounded-md text-[11px] font-bold ${on ? 'bg-accent text-white' : 'bg-accent/20 text-accent'}`}>{i + 1}</span>
                        <button onClick={(e) => { e.stopPropagation(); playCut(c) }} title="Play this clip" className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-[var(--fill-strong)]">
                          <Play size={13} />
                        </button>
                        <input
                          value={c.label}
                          onChange={(e) => update(c.key, { label: e.target.value })}
                          maxLength={120}
                          placeholder={`Clip ${i + 1}`}
                          className="order-last basis-full md:order-none md:basis-0 flex-1 min-w-0 h-7 rounded-lg bg-transparent px-2 text-xs text-text-primary outline-none focus:bg-[var(--fill)] focus:ring-1 focus:ring-accent"
                        />
                        <TimeField value={c.start} placeholder="start" title="Start (m:ss), empty for the video's start" onCommit={(t) => setEdge(c, 'start', t)} />
                        <span className="text-text-muted text-[11px]">–</span>
                        <TimeField value={c.end} placeholder="end" title="End (m:ss), empty for the video's end" onCommit={(t) => setEdge(c, 'end', t)} />
                        <span className="hidden md:block w-12 text-right text-[11px] tabular-nums text-text-muted">{ready ? footageTime(hi(c) - lo(c), false) : ''}</span>
                        <button onClick={(e) => { e.stopPropagation(); removeCut(c.key) }} title="Remove this clip (Delete)" className="ml-auto md:ml-0 p-1.5 rounded-lg text-text-muted hover:text-red-400 hover:bg-[var(--fill-strong)]">
                          <Trash2 size={13} />
                        </button>
                      </div>
                    )
                  })}
                  {selectedCut && (
                    <div className="flex items-center gap-2 pt-1 pl-1 text-[11px] text-text-muted">
                      <span>Clip {numberOf(selectedCut.key)}:</span>
                      <button onClick={() => setEdge(selectedCut, 'start', round(now()))} className="text-accent hover:underline">start where the video is</button>
                      <span>·</span>
                      <button onClick={() => setEdge(selectedCut, 'end', round(now()))} className="text-accent hover:underline">end where the video is</button>
                      <span className="hidden md:inline ml-auto">Drag a clip on the timeline to move it, its edges to trim it</span>
                    </div>
                  )}
                  {overlaps.length > 0 && (
                    <p className="text-[11px] text-amber-400 pl-1">Clips {overlaps.join(', ')} overlap, so that part comes up more often.</p>
                  )}
                </div>
              )}
            </div>

          </div>
          <div className="flex items-center gap-2 px-5 py-3 border-t border-[var(--border)] shrink-0">
            <span className="text-[11px] text-text-muted">
              {cuts && sorted.length ? `${sorted.length} clip${sorted.length === 1 ? '' : 's'} · ${footageTime(total, false)} in all` : ''}
            </span>
            {proposing && (
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={1000}
                placeholder="Note for the reviewer (optional)"
                className="flex-1 min-w-0 h-8 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-text-primary outline-none focus:ring-1 focus:ring-accent"
              />
            )}
            {!proposing && <div className="flex-1" />}
            <button onClick={close} className={quiet}>Cancel</button>
            {proposing ? (
              <button onClick={save} disabled={saving || !sorted.length} className={`${button} bg-accent text-white hover:opacity-90`}>
                {saving && <Loader2 size={12} className="animate-spin" />}
                {onPick ? 'Use these clips' : sorted.length > 1 ? `Propose ${sorted.length} clips` : 'Propose clip'}
              </button>
            ) : (
              <button onClick={save} disabled={!dirty || saving || !cuts} className={`${button} ${cuts && !sorted.length && savedCount ? 'bg-red-500' : 'bg-accent'} text-white hover:opacity-90`}>
                {saving && <Loader2 size={12} className="animate-spin" />}
                {cuts && !sorted.length && savedCount ? 'Take out of WRLD footage' : 'Save'}
              </button>
            )}
          </div>
        </div>
      )}
    </ModalOverlay>
  )
}
