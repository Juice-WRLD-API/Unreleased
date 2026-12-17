import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { useStore } from '../store/useStore'
import { useShallow } from 'zustand/react/shallow'
import { LyricStage, type LyricTune, type StageSong } from '../desktop/lyrics/stage'
import { lyricFontFor } from '../desktop/lyrics/looks'
import { timedFromLines, pacedFromText } from '../desktop/lyrics/timing'
import { albumColorsFor, useAlbumColorsState } from '../desktop/artColors'
import { buildImageUrl } from '../lib/juicewrldApi'
import { usePlayClock } from '../desktop/playClock'
import { clockTime } from '../desktop/lyrics/scene'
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
  syncedLines: SyncedLyricLine[]
  artUrl: string | null | undefined
  /** A right-click on the lyrics: the line it's on (Karaoke's rows) or else the one being sung, as an index in
   *  `syncedLines` for synced lyrics or as its words for paced ones; null before the first line. */
  onLineMenu?: (e: ReactMouseEvent<HTMLElement>, line: { index: number | null; text: string | null } | null) => void
}

export default function LyricStageView({ look, trackId, title, artist, duration, rawLyrics, isSynced, syncedLines, artUrl, onLineMenu }: Props): JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<LyricStage | null>(null)
  const lyricsOffset = useStore((s) => s.lyricsOffset)
  const fonts = useStore((s) => s.desktop.lyrics.fonts)
  // The app's lyric size and colors, for the styles that follow them.
  const tune = useStore(useShallow((s): LyricTune => ({ size: s.lyricsScale, active: s.lyricsColorActive, inactive: s.lyricsColorInactive })))
  // A line clicked plays the song from it - not on 999 FM, which can't be moved.
  const radioFmActive = useStore((s) => s.radioFmActive)
  const seek = useMemo(() => (radioFmActive ? undefined : (seconds: number) => seekAudio(Math.max(seconds, 0))), [radioFmActive])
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
  // In sight: the page shown, and the stage laid out. WRLD keeps its own layout mounted but hidden under the Widgets
  // layout, and its phone layout hidden on a wide window; a stage there waits instead of drawing words no one sees.
  const [seen, setSeen] = useState(false)

  const lyrics = useMemo(
    () => (isSynced && syncedLines.length ? timedFromLines(syncedLines, lyricsOffset) : pacedFromText(rawLyrics, duration)),
    [isSynced, syncedLines, lyricsOffset, rawLyrics, duration],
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
    stage.show(song, { clock, isSeen: true, colors, face: lyricFontFor(fonts, stage.look), scale, tune, seek })
    shownSong.current = song.id
  }, [look, song, clock, seen, colors, colorsReady, waitedFor, fonts, scale, tune, seek])

  const lineMenu = (e: ReactMouseEvent<HTMLElement>): void => {
    if (!onLineMenu) return
    const row = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-lyric-time]') : null
    const t = row ? Number(row.dataset.lyricTime) : clock ? clockTime(clock) : NaN
    if (!Number.isFinite(t)) { onLineMenu(e, null); return }
    // The last line started by then; a few ms of slack for a row's first word starting on its line's own time.
    const by = t + 0.05
    if (isSynced && syncedLines.length) {
      let index: number | null = null
      syncedLines.forEach((l, i) => { if (!l.background && l.text.trim() && l.time + lyricsOffset <= by) index = i })
      onLineMenu(e, index == null ? null : { index, text: syncedLines[index].text })
      return
    }
    const line = [...lyrics.lines].reverse().find((l) => l.time <= by && l.text.trim())
    onLineMenu(e, line ? { index: null, text: line.text } : null)
  }

  return (
    <div className="relative flex-1 min-h-0" onWheel={(e) => stageRef.current?.scrollBy(e.deltaY)} onContextMenu={lineMenu}>
      <div ref={hostRef} />
    </div>
  )
}
