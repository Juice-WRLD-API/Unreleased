import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent } from 'react'
import { useStore, IS_FLOAT_WINDOW } from '../store/useStore'
import { useShallow } from 'zustand/react/shallow'
import { LyricStage, type LyricTune, type StageSong } from '../desktop/lyrics/stage'
import { lyricFontFor } from '../desktop/lyrics/looks'
import { timedFromLines, pacedFromText } from '../desktop/lyrics/timing'
import { noteSpotOnRow } from '../desktop/lyrics/noteSpot'
import { notesOnLine, useNoteColors, usePlacedAnnotations } from '../hooks/useSongAnnotations'
import { AnnotationMarker, AnnotationPopover } from './LyricAnnotations'
import { isLrcFormat, parseLrc } from '../lib/lyrics'
import type { LyricAnnotation } from '../lib/annotationsApi'
import { lyricLinesOf } from '../lib/annotationAnchors'
import { albumColorsFor, useAlbumColorsState } from '../desktop/artColors'
import { buildImageUrl } from '../lib/juicewrldApi'
import { usePlayClock } from '../desktop/playClock'
import { latestMeter, listenToMeter } from '../desktop/meter'
import { onSceneGlow, onStageCue, sceneGlow } from '../lib/wrldCues'
import { clockTime } from '../desktop/lyrics/scene'
import { lineStarts, lyricIndexAt, type LineStart } from '../lib/lyricLineMenu'
import { sendPlayerCommand } from '../lib/windowSync'
import { seekAudio } from './Player'
import type { SyncedLyricLine } from '../types'


// WRLD's lyrics in one of the iJWA styles (Settings > Desktop > Lyric style): the app's own lyrics, offset and play
// clock, sung by the style picked. Line-timed lyrics get their words paced over each line; untimed ones over the song.

/** The styles were laid out for a box about this big; a bigger one sets everything larger. */
const DESIGN_WIDTH = 440
const DESIGN_HEIGHT = 380
/** How long a new song's words wait for its cover's colors before going up with the last ones. */
const COLORS_WAIT_MS = 300

interface Props {
  look: string
  trackId: string
  title: string
  artist: string
  duration: number
  rawLyrics: string
  isSynced: boolean
  /** Already painted with the song's note colors (useWrldLyricsSource). */
  syncedLines: SyncedLyricLine[]
  /** The catalogue song, for note colors on plain lyrics; null over 999 FM and for files. */
  noteSongId?: number | null
  artUrl: string | null | undefined
  /** Show a button beside a sung line that has notes; the mini player has no room for what it opens. */
  marks?: boolean
  /** A right-click on the lyrics: the line it's on (Karaoke's rows) or else the one being sung, as an index among
   *  the lyrics' lines (lyricLinesOf); null before the first. */
  onLineMenu?: (e: ReactMouseEvent<HTMLElement>, line: { index: number | null; text: string | null } | null) => void
}

export default function LyricStageView({ look, trackId, title, artist, duration, rawLyrics, isSynced, syncedLines, noteSongId = null, artUrl, marks = true, onLineMenu }: Props): JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<LyricStage | null>(null)
  const lyricsOffset = useStore((s) => s.lyricsOffset)
  const fonts = useStore((s) => s.desktop.lyrics.fonts)
  const lens = useStore((s) => s.desktop.lyrics.lens)
  const effects = useStore((s) => s.desktop.lyrics.effects)
  // The app's lyric size and colors, for the styles that follow them.
  const tune = useStore(useShallow((s): LyricTune => ({ size: s.lyricsScale, active: s.lyricsColorActive, inactive: s.lyricsColorInactive })))
  // A line clicked plays the song from it - not on 999 FM, which can't be moved.
  const radioFmActive = useStore((s) => s.radioFmActive)
  const seek = useMemo(() => (radioFmActive ? undefined : (seconds: number) => {
    const to = Math.max(seconds, 0)
    if (IS_FLOAT_WINDOW) sendPlayerCommand('seek', to)
    else seekAudio(to)
  }), [radioFmActive])
  const { colors, ready: colorsReady } = useAlbumColorsState(artUrl)
  const clock = usePlayClock()
  // The covers a skip either way lands on, read ahead: a style rebuilds its whole stage when the colors change, so a
  // new song shown with the last cover's colors was set out twice, once more as its own came in - a hitch per skip.
  const neighbourArt = useStore(useShallow((s) => [s.queue[s.queueIndex + 1]?.imageUrl, s.queueIndex > 0 ? s.queue[s.queueIndex - 1]?.imageUrl : undefined]))
  useEffect(() => { neighbourArt.forEach((u) => { const url = buildImageUrl(u); if (url) void albumColorsFor(url) }) }, [neighbourArt])
  // A new song whose colors aren't read yet waits for them, briefly, rather than being set out twice.
  const shownSong = useRef<string | null>(null)
  const [waitedFor, setWaitedFor] = useState<string | null>(null)
  // Its own effect, so the clock moving as the new song loads doesn't restart the wait.
  useEffect(() => {
    if (colorsReady) return
    const id = trackId
    const t = window.setTimeout(() => setWaitedFor(id), COLORS_WAIT_MS)
    return () => window.clearTimeout(t)
  }, [trackId, colorsReady])
  const [scale, setScale] = useState(1)
  const glow = useSyncExternalStore(onSceneGlow, sceneGlow)
  // In sight: the page shown, and the stage laid out. WRLD keeps its own layout mounted but hidden under the Widgets
  // layout, and its phone layout hidden on a wide window; a stage there waits instead of drawing words no one sees.
  const [seen, setSeen] = useState(false)

  const plainLines = useMemo(() => (isSynced ? [] : lyricLinesOf(rawLyrics, null)), [isSynced, rawLyrics])
  const plainColors = useNoteColors(isSynced ? null : noteSongId, plainLines)
  const lyrics = useMemo(
    () => (isSynced && syncedLines.length ? timedFromLines(syncedLines, lyricsOffset) : pacedFromText(rawLyrics, duration, plainColors)),
    [isSynced, syncedLines, lyricsOffset, rawLyrics, duration, plainColors],
  )
  const song = useMemo<StageSong>(() => ({ id: trackId, title, artist, lyrics }), [trackId, title, artist, lyrics])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const stage = new LyricStage(host)
    stageRef.current = stage
    let laidOut = false
    const onVisibility = (): void => setSeen(laidOut && document.visibilityState === 'visible')
    const measure = (): void => {
      laidOut = host.clientWidth > 0 && host.clientHeight > 0
      if (laidOut) {
        const s = Math.min(host.clientWidth / DESIGN_WIDTH, host.clientHeight / DESIGN_HEIGHT)
        setScale(Math.round(Math.min(Math.max(s, 0.7), 2.4) * 20) / 20)
      }
      onVisibility()
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(host)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      ro.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      stage.destroy()
      stageRef.current = null
    }
  }, [])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    stage.use(look)
    // Out of sight it's emptied rather than kept up: even setting a new song's words out costs a frame or two.
    if (!seen || !song.lyrics.lines.length || !clock) { stage.stop(); shownSong.current = null; return }
    if (!colorsReady && shownSong.current !== song.id && waitedFor !== song.id) {
      // The last song's words don't stay up meanwhile: its lines would follow the new song's clock.
      stage.stop()
      shownSong.current = null
      return
    }
    stage.show(song, { clock, isSeen: true, colors, face: lyricFontFor(fonts, stage.look), scale, tune, seek, meter: latestMeter, cue: onStageCue, glow, room: 'open', lens, effects })
    shownSong.current = song.id
  }, [look, song, clock, seen, colors, colorsReady, waitedFor, fonts, scale, tune, seek, glow, lens, effects])

  // The fisheye kicks with the bass: the meter runs only while it's in sight and the song plays.
  const hears = look === 'fisheye' && seen && !!clock?.running
  useEffect(() => (hears ? listenToMeter(() => {}) : undefined), [hears])

  // Lyric notes: the styles draw no marks, so a note button floats beside the line being sung (Karaoke's row; the
  // stage's corner in the styles without rows), as WRLD's list shows one on its sung line.
  const wrapRef = useRef<HTMLDivElement>(null)
  const noteRef = useRef<HTMLSpanElement>(null)
  const noteLines = useMemo(() => lyricLinesOf(rawLyrics, null), [rawLyrics])
  const placedNotes = usePlacedAnnotations(radioFmActive || !marks ? null : noteSongId, noteLines)
  const starts = useMemo(() => lineStarts(rawLyrics, lyrics.lines, lyricsOffset), [rawLyrics, lyrics, lyricsOffset])
  const [sung, setSung] = useState<LineStart | null>(null)
  const [openNote, setOpenNote] = useState<{ notes: LyricAnnotation[]; anchor: Element } | null>(null)
  const sungNotes = useMemo(() => (sung ? notesOnLine(placedNotes, sung.index, sung.backing) : []), [placedNotes, sung])
  // Kept while the button fades out, so it doesn't empty mid-fade.
  const lastNotes = useRef<LyricAnnotation[]>([])
  if (sungNotes.length) lastNotes.current = sungNotes
  useEffect(() => {
    if (!placedNotes || !seen || !clock) { setSung(null); return }
    let raf = 0
    const tick = (): void => {
      const by = clockTime(clock) + 0.05
      let found: LineStart | null = null
      for (const st of starts) if (st.time <= by) found = st
      setSung(found)
      const wrap = wrapRef.current, btn = noteRef.current
      if (wrap && btn) {
        const c = wrap.getBoundingClientRect()
        let row: HTMLElement | null = null, rowTime = -Infinity
        for (const el of wrap.querySelectorAll<HTMLElement>('[data-lyric-time]')) {
          const t = Number(el.dataset.lyricTime)
          if (t <= by && t > rowTime) { row = el; rowTime = t }
        }
        const bw = btn.offsetWidth, bh = btn.offsetHeight
        let x = c.width - bw - 12, y = c.height - bh - 12
        if (row) {
          ({ x, y } = noteSpotOnRow(row, c, bw, bh))
        }
        btn.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
      }
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [placedNotes, seen, clock, starts])

  const lineMenu = (e: ReactMouseEvent<HTMLElement>): void => {
    if (!onLineMenu) return
    const row = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-lyric-time]') : null
    const t = row ? Number(row.dataset.lyricTime) : clock ? clockTime(clock) : NaN
    if (!Number.isFinite(t)) { onLineMenu(e, null); return }
    const index = lyricIndexAt(rawLyrics, lyrics.lines, lyricsOffset, t)
    onLineMenu(e, index == null ? null : { index, text: null })
  }

  return (
    <div ref={wrapRef} className="relative flex-1 min-h-0" onWheel={(e) => stageRef.current?.scrollBy(e.deltaY)} onContextMenu={lineMenu}>
      <div ref={hostRef} />
      {placedNotes && (
        <span
          ref={noteRef}
          aria-hidden={!sungNotes.length}
          className="absolute left-0 top-0 z-10 transition-opacity duration-[400ms] ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:transition-none"
          style={{ opacity: sungNotes.length ? 1 : 0, pointerEvents: sungNotes.length ? 'auto' : 'none' }}
        >
          {lastNotes.current.length > 0 && (
            <AnnotationMarker notes={lastNotes.current} size={Math.round(13 * scale)} onOpen={(anchor) => setOpenNote({ notes: lastNotes.current, anchor })} />
          )}
        </span>
      )}
      {openNote && <AnnotationPopover notes={openNote.notes} anchor={openNote.anchor} onClose={() => setOpenNote(null)} />}
    </div>
  )
}
