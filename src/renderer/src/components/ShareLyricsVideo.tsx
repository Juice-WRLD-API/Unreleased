import { useEffect, useMemo, useRef, useState } from 'react'
import { Clapperboard, FolderOpen, GripVertical, Loader2, Music2, Save } from 'lucide-react'
import logo from '../assets/logo.png'
import { CLIP_MOST, clipSpan, pickLines, startLines } from '../desktop/clip/job'
import { useNoteColors } from '../hooks/useSongAnnotations'
import { lyricLinesOf } from '../lib/annotationAnchors'
import { formatBytes, formatDuration } from '../lib/format'
import {
  cancelLyricClip, clipLineAt, clipLinesOf, dragLyricClip, makeLyricClip, playingAs, sameClip, saveLyricClip, useLyricClip, watchLyricClip,
  type ClipRequest, type ClipSong,
} from '../lib/lyricClip'
import { usePartyStore } from '../store/partyStore'
import { useStore } from '../store/useStore'
import { useVizStore } from '../store/vizStore'
import { getAudioCurrentTime } from './Player'

// Share lyrics → Video: a stretch of the lyrics as a vertical video in JWA Lyrics with the song playing
// (lib/lyricClip.ts). Its lines follow each other, unlike the image's: the song plays through them.

/** The preview, smaller in a low window so the buttons under it stay in sight (the dialog is 88vh at most). */
const CARD = { height: 'min(480px, calc(88vh - 210px))', aspectRatio: '9 / 16', containerType: 'inline-size' as const }
const COLUMN = { width: 270 }

const secondsText = (s: number): string => `${Math.max(Math.round(s), 1)} s`

export default function ShareLyricsVideo({ song, startLine }: { song: ClipSong; startLine: number | null | undefined }): JSX.Element {
  const { making, made, error } = useLyricClip()
  // Its colors come from the song's notes, which may still be loading.
  const texts = useMemo(() => lyricLinesOf(song.rawLyrics, null), [song.rawLyrics])
  const noteColors = useNoteColors(song.songId, texts)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const lines = useMemo(() => clipLinesOf(song), [song, noteColors])

  // The clip that's made, or on its way, if it's of this song: the dialog comes back to it.
  const [known] = useState(() => {
    const request = making?.request ?? made?.request
    return request && request.song.rawLyrics === song.rawLyrics && request.song.title === song.title ? request : null
  })
  const [range, setRange] = useState<[number, number]>(() => {
    if (known) return [known.first, known.last]
    // From the line picked, else the one being sung.
    if (startLine != null && startLine >= 0) return startLines(lines, clipLineAt(song, lines, startLine))
    const now = playingAs(song) ? getAudioCurrentTime() : 0
    return startLines(lines, lines.filter((l) => l.time <= now).length - 1)
  })
  const [scene, setScene] = useState(() => known?.options.scene ?? useVizStore.getState().activeMode !== 'none')
  const [info, setInfo] = useState(known?.options.info ?? true)
  const [saved, setSaved] = useState<{ of: string; to: string } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(watchLyricClip, [])

  const [first, last] = range
  const span = lines.length ? clipSpan(lines, first, last) : { from: 0, to: 0 }
  const seconds = span.to - span.from
  const request: ClipRequest = { song, first, last, options: { scene, info } }
  const ready = made && sameClip(made.request, request) ? made : null
  const busy = !!making

  const firstRow = useRef<HTMLButtonElement>(null)
  useEffect(() => { firstRow.current?.scrollIntoView({ block: 'center' }) }, [])

  const make = (): void => {
    setProblem(null)
    makeLyricClip(request).catch(() => { /* shown from the state */ })
  }
  const save = async (): Promise<void> => {
    if (!ready) return
    setProblem(null)
    try {
      const to = await saveLyricClip(ready)
      if (to) setSaved({ of: ready.path, to })
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save the clip')
    }
  }
  /** The clip has the song in it, so the player stops for it - but not for everyone in a party. */
  const quietPlayer = (): void => {
    const s = useStore.getState()
    if (s.isPlaying && !usePartyStore.getState().party) s.setIsPlaying(false)
  }

  const share = making?.share ?? 0
  const passed = making ? (Date.now() - making.since) / 1000 : 0
  const left = making?.stage === 'drawing' && share > 0.2 && passed > 3 ? (passed * (1 - share)) / share : null
  const doing = !making ? '' : making.stage === 'sound' ? 'Loading the song' : making.stage === 'encoder' ? 'Getting the video encoder' : making.stage === 'finishing' ? 'Finishing' : 'Drawing'
  const showInFolder = (window as unknown as { electron?: { showItemInFolder?: (p: string) => void } }).electron?.showItemInFolder

  return (
    <div className="flex-1 min-h-0 flex flex-row overflow-hidden">
      <div className="flex-1 min-w-0 min-h-0 flex flex-col border-r border-[var(--border)]">
        <p className="text-xs text-text-muted px-4 pt-3 pb-2 shrink-0">
          Pick the first line and the last, up to {CLIP_MOST === 60 ? 'a minute' : `${CLIP_MOST} seconds`}. The song plays through the lines between them.
        </p>
        <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-3">
          {lines.map((line, i) => {
            const on = i >= first && i <= last
            return (
              <button
                key={i}
                ref={i === first ? firstRow : undefined}
                onClick={() => setRange((r) => pickLines(r, i, ([a, b]) => { const s = clipSpan(lines, a, b); return s.to - s.from <= CLIP_MOST }))}
                aria-pressed={on}
                disabled={busy}
                className={`w-full flex items-baseline gap-3 text-left px-2.5 py-1.5 text-sm transition-colors ${
                  on ? 'bg-accent/20 text-text-primary' : 'rounded-lg text-text-secondary enabled:hover:bg-surface-overlay'
                } ${on && i === first ? 'rounded-t-lg' : ''} ${on && i === last ? 'rounded-b-lg' : ''}`}
              >
                <span className="min-w-0 flex-1">{line.text}</span>
                <span className="shrink-0 text-[11px] tabular-nums text-text-muted">{formatDuration(line.time)}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="w-[190px] shrink-0 min-h-0 overflow-y-auto border-r border-[var(--border)] p-4 flex flex-col gap-4">
        <div>
          <p className="text-text-muted text-[11px] mb-1.5">Background</p>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--surface-highest)]">
            {([[true, 'Visualizer'], [false, 'Cover']] as const).map(([on, label]) => (
              <button
                key={label}
                onClick={() => setScene(on)}
                aria-pressed={scene === on}
                disabled={busy}
                className={`flex-1 min-w-0 h-7 rounded-md text-[11px] font-medium transition-colors ${
                  scene === on ? 'bg-accent text-white' : 'text-text-secondary enabled:hover:bg-surface-overlay'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2">
          <p id="clip-info" className="text-text-primary text-xs">Show song info</p>
          <button
            onClick={() => setInfo((v) => !v)}
            aria-pressed={info}
            aria-labelledby="clip-info"
            disabled={busy}
            className={`flex items-center shrink-0 w-9 h-5 p-0.5 rounded-full transition-colors ${info ? 'bg-accent justify-end' : 'bg-[var(--surface-highest)] justify-start'}`}
          >
            <span className="w-4 h-4 rounded-full bg-white" />
          </button>
        </div>
        <p className="text-[11px] leading-relaxed text-text-muted">
          It's in JWA Lyrics as you have it: the lens, word effects and font from Settings → Desktop, and WRLD's visualizer.
        </p>
      </div>

      <div className="min-w-0 shrink-0 min-h-0 flex flex-col items-center gap-3 p-5 overflow-y-auto overflow-x-hidden">
        <div className="on-dark relative shrink-0 rounded-2xl overflow-hidden shadow-2xl border border-[var(--border)] bg-[#111114]" style={CARD}>
          {ready ? (
            <video key={ready.path} src={ready.url} controls loop playsInline preload="auto" onPlay={quietPlayer} className="w-full h-full bg-black" />
          ) : (
            <>
              {song.imageUrl && <img src={song.imageUrl} alt="" className="absolute -inset-5 w-[calc(100%+40px)] h-[calc(100%+40px)] max-w-none object-cover blur-[28px] brightness-50 saturate-150" />}
              <div className={`absolute inset-x-6 top-[8%] bottom-[29%] overflow-hidden flex flex-col items-center justify-center gap-1 text-center text-white font-bold leading-snug transition-opacity ${busy ? 'opacity-25' : ''}`}
                style={{ fontFamily: 'Georgia, serif', fontSize: last - first > 5 ? '4.8cqw' : last - first > 2 ? '5.9cqw' : '7.4cqw' }}>
                {lines.slice(first, Math.min(last + 1, first + 9)).map((l, i) => (
                  <p key={i}>{l.text}</p>
                ))}
                {last - first >= 9 && <p className="text-white/60 font-normal text-xs">and {last - first - 8} more</p>}
              </div>
              {info && (
                <div className="absolute left-5 right-9 bottom-[20%] flex items-center gap-2 text-white">
                  {song.imageUrl ? <img src={song.imageUrl} alt="" className="w-8 h-8 rounded-md object-cover" /> : <Music2 size={16} className="opacity-60" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-bold">{song.title}</p>
                    <p className="truncate text-[9px] text-white/70">{song.artist}</p>
                  </div>
                  <img src={logo} alt="" className="h-6 w-auto opacity-90" />
                </div>
              )}
              {busy && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-8 bg-black/40 text-white">
                  <Loader2 size={22} className="animate-spin" />
                  <p className="text-sm font-semibold">{doing}…</p>
                  <div role="progressbar" aria-label={doing} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} className="w-full h-1.5 rounded-full bg-white/20 overflow-hidden">
                    <div className="h-full w-full origin-left bg-white rounded-full transition-transform duration-300" style={{ transform: `scaleX(${share})` }} />
                  </div>
                  <p className="h-4 text-xs text-white/70 tabular-nums">{left != null ? `About ${left >= 90 ? `${Math.round(left / 60)} min` : secondsText(Math.ceil(left / 5) * 5)} left` : ''}</p>
                </div>
              )}
            </>
          )}
        </div>

        <div className="shrink-0 flex gap-2" style={COLUMN}>
          {busy ? (
            <button onClick={cancelLyricClip} className="flex-1 h-10 rounded-xl bg-surface-overlay hover:bg-surface-highest text-text-primary text-sm font-semibold transition-colors">Cancel</button>
          ) : ready ? (
            <>
              <button onClick={() => void save()} className="flex-1 min-w-0 flex items-center justify-center gap-2 h-10 px-3 rounded-xl bg-accent hover:bg-accent-hover text-white text-sm font-semibold transition-colors">
                <Save size={15} /> Save video
              </button>
              {saved?.of === ready.path && showInFolder && (
                <button onClick={() => showInFolder(saved.to)} title="Show in folder" aria-label="Show in folder" className="flex items-center justify-center w-10 h-10 shrink-0 rounded-xl bg-surface-overlay hover:bg-surface-highest text-text-primary transition-colors">
                  <FolderOpen size={15} />
                </button>
              )}
              <div
                draggable
                onDragStart={(e) => { e.preventDefault(); dragLyricClip(ready) }}
                title="Drag the video into another app"
                className="flex items-center justify-center w-10 h-10 shrink-0 rounded-xl bg-surface-overlay hover:bg-surface-highest text-text-primary transition-colors cursor-grab"
              >
                <GripVertical size={15} />
              </div>
            </>
          ) : (
            <button
              onClick={make}
              disabled={!lines.length || seconds > CLIP_MOST + 1}
              className="flex-1 min-w-0 flex items-center justify-center gap-2 h-10 px-3 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-sm font-semibold transition-colors"
            >
              <Clapperboard size={15} /> Make video
            </button>
          )}
        </div>
        <p role="status" className="shrink-0 text-center text-xs text-text-muted" style={COLUMN}>
          {problem ?? (busy ? 'It goes on if you close this.'
            : error ?? (ready ? `${secondsText(ready.seconds)} · ${formatBytes(ready.bytes)}${saved?.of === ready.path ? ' · Saved' : ''}` : `${secondsText(seconds)} · 1080 × 1920`))}
        </p>
      </div>
    </div>
  )
}
