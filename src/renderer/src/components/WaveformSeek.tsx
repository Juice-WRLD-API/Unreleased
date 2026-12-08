import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useStore } from '../store/useStore'
import { getWaveform, waveformSource, type Waveform } from '../lib/waveformApi'
import { formatDuration } from '../lib/format'
import { trackIdToSongId } from '../lib/userApi'
import { openComments, useCommentSummary } from '../lib/commentsPanel'
import { formatCommentTime, type TimedComment } from '../lib/songCommentsApi'
import { PersonAvatar } from './PlaylistCollaborators'
import { getAudioDuration } from './Player'

// The player bar's seek bar as a waveform (Settings → Playback → Seek bar).
// The bars come from the server (lib/waveformApi). Two masked layers draw
// them: the unplayed bars, and the played ones in the accent, revealed by a
// clip that a store subscription writes straight to the element, so playback
// never re-renders this or the Player. The existing range input stays on top,
// invisible once the bars are in, so seeking, the keyboard and the Player's
// handlers work as before. Above the bars sits a lane of the song's timed
// comments, which also pop up as the playhead reaches them.
//
// The height depends only on the settings, never on whether data has loaded,
// so nothing shifts. Anything without a comp file behind it (local and donor
// files, 999 FM) or a waveform that fails keeps the plain bar.

const WAVE_H = 20 // the range input's own height (index.css)
const LANE_H = 13
const BAR_W = 2
const BAR_GAP = 1
const MERGE_PX = 16
const POPUP_MS = 5000


/** White rounded bars on a transparent canvas, as a data URL for mask-image. */
function drawMask(bars: Uint8Array, width: number): string {
  const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1))
  const w = Math.max(1, Math.round(width * dpr))
  const h = Math.round(WAVE_H * dpr)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const g = canvas.getContext('2d')
  if (!g) return ''
  const step = (BAR_W + BAR_GAP) * dpr
  const count = Math.max(1, Math.floor((w + BAR_GAP * dpr) / step))
  const barW = BAR_W * dpr
  const minH = 2 * dpr
  g.fillStyle = '#fff'
  for (let i = 0; i < count; i++) {
    // Each drawn bar is the loudest of the server bars it covers.
    const lo = Math.floor((i / count) * bars.length)
    const hi = Math.max(lo + 1, Math.floor(((i + 1) / count) * bars.length))
    let v = 0
    for (let j = lo; j < hi && j < bars.length; j++) if (bars[j] > v) v = bars[j]
    const bh = Math.max(minH, (v / 255) * h)
    const x = i * step
    const y = (h - bh) / 2
    g.beginPath()
    if (g.roundRect) g.roundRect(x, y, barW, bh, barW / 2)
    else g.rect(x, y, barW, bh)
    g.fill()
  }
  return canvas.toDataURL('image/png')
}

interface Cluster {
  x: number
  items: TimedComment[]
}

function clusterComments(timed: TimedComment[], durationMs: number, width: number): Cluster[] {
  if (!width || !durationMs) return []
  const out: Cluster[] = []
  const sorted = timed.filter((t) => t.position_ms <= durationMs).slice().sort((a, b) => a.position_ms - b.position_ms)
  for (const t of sorted) {
    const x = (t.position_ms / durationMs) * width
    const last = out[out.length - 1]
    if (last && x - last.x < MERGE_PX) last.items.push(t)
    else out.push({ x, items: [t] })
  }
  for (const c of out) c.items.sort((a, b) => b.like_count - a.like_count || a.position_ms - b.position_ms)
  return out
}

function CommentCard({ c }: { c: TimedComment }): JSX.Element {
  return (
    <div className="flex gap-2 min-w-0">
      <PersonAvatar person={c.author} size={20} className="shrink-0 mt-0.5" />
      <div className="min-w-0">
        <p className="text-[11px] leading-tight truncate">
          <span className="text-text-primary font-semibold">{c.author.display_name}</span>
          <span className="text-accent font-semibold tabular-nums ml-1.5">{formatCommentTime(c.position_ms)}</span>
        </p>
        <p className="text-text-secondary text-[11px] leading-snug line-clamp-2 break-words">{c.body}</p>
      </div>
    </div>
  )
}

/** Places a card above the bar at `x`, kept inside the bar's width. */
function cardLeft(x: number, width: number, cardW: number): number {
  return Math.max(0, Math.min(width - cardW, x - cardW / 2))
}

// The pop-up as the playhead reaches a timed comment. Its own subscriber, like
// ElapsedTime, so the ~4 Hz playhead never re-renders the bar around it.
function CommentPopup({ timed, durationMs, width, songId }: {
  timed: TimedComment[]
  durationMs: number
  width: number
  songId: number
}): JSX.Element | null {
  const [shown, setShown] = useState<{ c: TimedComment; key: number } | null>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!timed.length) return
    let last = useStore.getState().currentTime
    return useStore.subscribe((s, prev) => {
      if (s.currentTime === prev.currentTime) return
      const t = s.currentTime
      const from = last
      last = t
      // Only while playing forward: a seek jumps further than a tick.
      if (!s.isPlaying || t <= from || t - from > 1.5) return
      let best: TimedComment | null = null
      for (const c of timed) {
        if (c.position_ms > from * 1000 && c.position_ms <= t * 1000 && (!best || c.like_count > best.like_count)) best = c
      }
      if (best) setShown({ c: best, key: Date.now() })
    })
  }, [timed])

  useEffect(() => {
    if (!shown) return
    const show = requestAnimationFrame(() => setVisible(true))
    const hide = window.setTimeout(() => setVisible(false), POPUP_MS)
    const drop = window.setTimeout(() => setShown(null), POPUP_MS + 400)
    return () => { cancelAnimationFrame(show); window.clearTimeout(hide); window.clearTimeout(drop); setVisible(false) }
  }, [shown])

  if (!shown || !durationMs) return null
  const cardW = 230
  const x = (shown.c.position_ms / durationMs) * width
  const left = cardLeft(x, width, cardW)
  return (
    <button
      type="button"
      key={shown.key}
      onClick={() => openComments({ songId, commentId: shown.c.id })}
      className={`waveform-popup absolute bottom-full mb-1.5 z-20 text-left rounded-xl px-2.5 py-2 bg-surface-highest border border-[var(--border)] shadow-xl ${visible ? 'is-visible' : ''}`}
      style={{ left, width: cardW, ['--tail' as string]: `${Math.max(10, Math.min(cardW - 10, x - left))}px` }}
      title="Open in comments"
    >
      <CommentCard c={shown.c} />
    </button>
  )
}

export default function WaveformSeek({ seekDrag, radioFmActive, children }: {
  seekDrag: number | null
  radioFmActive: boolean
  /** The range input and the loading sweep, as the plain bar had them. */
  children: ReactNode
}): JSX.Element {
  const enabled = useStore((s) => s.waveformSeek)
  const markersOn = useStore((s) => s.seekBarComments)
  const popupsOn = useStore((s) => s.commentPopups)
  const streamUrl = useStore((s) => s.currentTrack?.streamUrl)
  const trackId = useStore((s) => s.currentTrack?.id)
  const listedSec = useStore((s) => s.currentTrack?.duration ?? 0)
  const on = enabled && !radioFmActive
  const source = useMemo(() => (on ? waveformSource(streamUrl) : null), [on, streamUrl])
  const sourceKey = source ? `${source.channel ?? ''}\u0000${source.path}` : ''
  const songId = on && trackId ? trackIdToSongId(trackId) : null
  const summary = useCommentSummary(on && markersOn ? songId : null)

  const [loaded, setLoaded] = useState<{ key: string; data: Waveform } | null>(null)
  const [width, setWidth] = useState(0)
  const [hover, setHover] = useState<number | null>(null)
  const [openCluster, setOpenCluster] = useState<number | null>(null)
  const waveRef = useRef<HTMLDivElement>(null)
  const playedRef = useRef<HTMLDivElement>(null)

  const ready = loaded && loaded.key === sourceKey ? loaded.data : null
  const durationMs = ready?.durationMs || listedSec * 1000

  useEffect(() => {
    if (!source) return
    let cancelled = false
    void getWaveform(source.path, source.channel).then((data) => {
      if (!cancelled) setLoaded(data ? { key: sourceKey, data } : null)
    })
    return () => { cancelled = true }
    // sourceKey stands for source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey])

  useLayoutEffect(() => {
    const el = waveRef.current
    if (!el) return
    setWidth(el.clientWidth)
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [on])

  // The bars, as a mask both layers share. Redrawn only for new data or a
  // new width; colors come from CSS, so a skin change needs no redraw.
  useEffect(() => {
    const el = waveRef.current
    if (!el) return
    if (!ready || !width) { el.style.removeProperty('--wf-mask'); return }
    const url = drawMask(ready.bars, width)
    if (url) el.style.setProperty('--wf-mask', `url(${url})`)
  }, [ready, width])

  // The played part: the clip follows the playhead (or the drag) directly.
  useLayoutEffect(() => {
    const el = playedRef.current
    if (!el) return
    const apply = (p: number): void => {
      const v = Math.max(0, Math.min(1, p || 0))
      el.style.clipPath = `inset(0 ${((1 - v) * 100).toFixed(3)}% 0 0)`
    }
    if (seekDrag !== null) { apply(seekDrag); return }
    apply(useStore.getState().progress)
    return useStore.subscribe((s, prev) => { if (s.progress !== prev.progress) apply(s.progress) })
  }, [seekDrag, ready])

  const clusters = useMemo(
    () => (markersOn && summary ? clusterComments(summary.timed, durationMs, width) : []),
    [markersOn, summary, durationMs, width],
  )
  useEffect(() => { setOpenCluster(null) }, [trackId])

  if (!on) return <div className="flex-1 progress-track relative">{children}</div>

  const hoverX = hover !== null ? hover * width : seekDrag !== null ? seekDrag * width : null
  const hoverCard = openCluster !== null ? clusters[openCluster] : null
  const lane = markersOn ? LANE_H : 0

  return (
    <div className={`waveform-seek flex-1 relative ${ready ? 'is-ready' : ''}`} style={{ height: WAVE_H + lane }}>
      {markersOn && songId != null && (
        <div className="absolute left-0 right-0 top-0" style={{ height: lane }} onMouseLeave={() => setOpenCluster(null)}>
          {clusters.map((c, i) => {
            const first = c.items[0]
            return (
              <button
                key={first.id}
                type="button"
                className="waveform-marker absolute top-0 rounded-full"
                style={{ left: c.x }}
                onMouseEnter={() => setOpenCluster(i)}
                onFocus={() => setOpenCluster(i)}
                onBlur={() => setOpenCluster(null)}
                onClick={() => openComments({ songId, commentId: first.id })}
                aria-label={c.items.length > 1
                  ? `${c.items.length} comments at ${formatCommentTime(first.position_ms)}`
                  : `${first.author.display_name} at ${formatCommentTime(first.position_ms)}: ${first.body}`}
              >
                {c.items.length > 1
                  ? <span className="flex items-center justify-center h-3 min-w-3 px-1 rounded-full bg-accent text-black text-[8px] font-bold leading-none tabular-nums">+{c.items.length}</span>
                  : <PersonAvatar person={first.author} size={12} />}
              </button>
            )
          })}
          {hoverCard && (
            <div
              className="absolute bottom-full mb-1.5 z-20 rounded-xl px-2.5 py-2 bg-surface-highest border border-[var(--border)] shadow-xl flex flex-col gap-2 pointer-events-none animate-menu-pop"
              style={{ left: cardLeft(hoverCard.x, width, 240), width: 240 }}
            >
              {hoverCard.items.slice(0, 3).map((c) => <CommentCard key={c.id} c={c} />)}
              {hoverCard.items.length > 3 && (
                <p className="text-text-muted text-[10px]">and {hoverCard.items.length - 3} more · click to open</p>
              )}
            </div>
          )}
        </div>
      )}

      <div
        ref={waveRef}
        className="waveform-wave absolute left-0 right-0 bottom-0"
        style={{ height: WAVE_H }}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          setHover(r.width ? Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) : null)
        }}
        onMouseLeave={() => setHover(null)}
      >
        {ready && (
          <>
            <div className="waveform-layer waveform-layer--rest" />
            <div ref={playedRef} className="waveform-layer waveform-layer--played" />
          </>
        )}
        <div className="progress-track absolute inset-0">{children}</div>
        {ready && hoverX !== null && (
          <>
            <span className="waveform-hover-line" style={{ transform: `translateX(${hoverX}px)` }} />
            {durationMs > 0 && (
              <span
                className="absolute bottom-full mb-1 -translate-x-1/2 px-1.5 py-0.5 rounded-md bg-surface-highest border border-[var(--border)] text-text-primary text-[10px] font-semibold tabular-nums pointer-events-none z-10"
                style={{ left: Math.max(16, Math.min(width - 16, hoverX)) }}
              >
                {formatDuration(Math.floor(((hover ?? seekDrag ?? 0) * durationMs) / 1000))}
              </span>
            )}
          </>
        )}
      </div>

      {popupsOn && songId != null && summary && summary.timed.length > 0 && (
        <CommentPopup timed={summary.timed} durationMs={durationMs} width={width} songId={songId} />
      )}
    </div>
  )
}

/** Phones: the playing song's timed comments as small avatars above WRLD's
 *  scrubber (Settings → Playback → Comments on the seek bar). Display only:
 *  a tap there still seeks, and phones get no pop-ups. */
export function SeekCommentMarkers({ className = '' }: { className?: string }): JSX.Element | null {
  const on = useStore((s) => s.seekBarComments && !s.radioFmActive)
  const trackId = useStore((s) => s.currentTrack?.id)
  const listedSec = useStore((s) => s.currentTrack?.duration ?? 0)
  const songId = on && trackId ? trackIdToSongId(trackId) : null
  const summary = useCommentSummary(songId)
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setWidth(el.clientWidth)
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [songId])

  const audioSec = getAudioDuration()
  const durationMs = isFinite(audioSec) && audioSec > 0 ? audioSec * 1000 : listedSec * 1000
  const clusters = useMemo(
    () => (summary ? clusterComments(summary.timed, durationMs, width) : []),
    [summary, durationMs, width],
  )
  if (songId == null) return null
  return (
    <div ref={ref} className={`pointer-events-none ${className}`} aria-hidden>
      {clusters.map((c) => (
        <span key={c.items[0].id} className="waveform-marker absolute top-0 rounded-full" style={{ left: c.x }}>
          {c.items.length > 1
            ? <span className="flex items-center justify-center h-2.5 min-w-2.5 px-0.5 rounded-full bg-accent text-black text-[7px] font-bold leading-none tabular-nums">+{c.items.length}</span>
            : <PersonAvatar person={c.items[0].author} size={10} />}
        </span>
      ))}
    </div>
  )
}
