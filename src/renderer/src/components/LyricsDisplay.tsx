import React, { memo, useEffect, useRef, useMemo, useState } from 'react'
import { Download, Sparkles } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { parseLrc, getCurrentLineIndex, getHeldLines, sameHeldLines, isLrcFormat, downloadSyncedLyrics, lyricRuns, plainLineRuns } from '../lib/lyrics'
import { useStore, IS_FLOAT_WINDOW } from '../store/useStore'
import { canPropose, trackIdToSongId } from '../lib/userApi'
import { isDonorStreamUrl } from '../lib/donorPlayback'
import { seekAudio, getAudioCurrentTime } from './Player'
import ContextMenu from './ContextMenu'
import WordLyricLine, { BackingLyricLines, LyricRunsText } from './WordLyricLine'
import { AnnotationMarker, AnnotationPopover, annotatedLineStyle } from './LyricAnnotations'
import { hasNoteText, useNoteColors, usePaintedLines, useSongAnnotations } from '../hooks/useSongAnnotations'
import { lyricLinesOf, placeAnnotations } from '../lib/annotationAnchors'
import { lyricLineOfTarget, openLyricLineMenu, plainLineAtPoint } from '../lib/lyricLineMenu'
import type { LyricAnnotation } from '../lib/annotationsApi'

interface LyricsDisplayProps {
  /** Playback-clock source for synced-line highlighting. Defaults to the live
   *  audio element - pop-out windows (no local audio) pass an interpolated
   *  clock built from the synced currentTime instead. */
  getTime?: () => number
  /** Called when a synced line is clicked. Defaults to seeking the local
   *  audio element - pop-outs send a seek command to the main window. */
  onSeek?: (time: number) => void
  /** Tighter type sizes/padding for small surfaces like the mini player. */
  compact?: boolean
  /** Show these lyrics instead of the current track's (e.g. 999 FM's matched
   *  song, which never populates currentTrackFull). */
  override?: { lyrics: string | null; syncedLyrics: string | null } | null
}

// Memoized: the panels around it re-render on every play/pause and queue change, and it reads
// what it shows from the store itself.
export default memo(function LyricsDisplay({ getTime, onSeek, compact, override }: LyricsDisplayProps = {}): JSX.Element {
  const { currentTrackFull, account, lyricsOffset, lyricsScale, lyricsAlign, lyricsBlur, lyricsBlurAmount, lyricsColorActive, lyricsColorInactive } = useStore(useShallow(s => ({
    currentTrackFull: s.currentTrackFull,
    account: s.account,
    lyricsOffset: s.lyricsOffset,
    lyricsScale: s.lyricsScale,
    lyricsAlign: s.lyricsAlign,
    lyricsBlur: s.lyricsBlur,
    lyricsBlurAmount: s.lyricsBlurAmount,
    lyricsColorActive: s.lyricsColorActive,
    lyricsColorInactive: s.lyricsColorInactive,
  })))

  // null = auto, i.e. the theme's own text colors.
  const activeColor = lyricsColorActive ?? 'var(--text-primary)'
  const inactiveColor = lyricsColorInactive ?? 'var(--text-muted)'

  const containerRef = useRef<HTMLDivElement>(null)
  const activeRef = useRef<HTMLDivElement>(null)

  const lyrics = override ? override.lyrics : currentTrackFull?.lyrics
  const syncedLyrics = override ? override.syncedLyrics : currentTrackFull?.syncedLyrics

  const rawLyrics = syncedLyrics || lyrics
  const isSynced = rawLyrics ? isLrcFormat(rawLyrics) : false

  const parsedLines = useMemo(() => {
    if (rawLyrics && isSynced) return parseLrc(rawLyrics)
    return []
  }, [rawLyrics, isSynced])
  // Words colored by lyric notes, in the mini player too. Not over 999 FM's lyrics.
  const colorSongId = !override && currentTrackFull ? trackIdToSongId(currentTrackFull.id) : null
  const syncedLines = usePaintedLines(colorSongId, parsedLines)
  const plainLines = useMemo(() => (rawLyrics && !isSynced ? lyricLinesOf(rawLyrics, null) : []), [rawLyrics, isSynced])
  const plainColors = useNoteColors(colorSongId, plainLines)

  // Lyric annotations (docs/32-lyric-annotations.md) on the playing song's
  // lines. Not over 999 FM's lyrics or in the mini player.
  const annotationSongId = !override && !compact && currentTrackFull ? trackIdToSongId(currentTrackFull.id) : null
  const { notes: annotations } = useSongAnnotations(annotationSongId)
  const placed = useMemo(
    () => (annotations.length ? placeAnnotations(lyricLinesOf(lyrics, syncedLyrics), annotations.filter(hasNoteText)) : null),
    [annotations, lyrics, syncedLyrics],
  )
  const [openNotes, setOpenNotes] = useState<{ ids: number[]; rect: Element } | null>(null)
  useEffect(() => { setOpenNotes(null) }, [annotationSongId])
  const popNotes = openNotes
    ? openNotes.ids.map((id) => annotations.find((n) => n.id === id)).filter((n): n is LyricAnnotation => !!n)
    : []
  const notesPopover = popNotes.length > 0 && openNotes
    ? <AnnotationPopover notes={popNotes} anchor={openNotes.rect} onClose={() => setOpenNotes(null)} />
    : null
  const marker = (i: number, size: number): JSX.Element | null => {
    const starting = placed?.byStart.get(i)
    return starting
      ? <AnnotationMarker notes={starting} size={size} onOpen={(rect) => setOpenNotes({ ids: starting.map((n) => n.id), rect })} />
      : null
  }

  // Driven by requestAnimationFrame against the LIVE audio.currentTime rather
  // than the Zustand-stored value (which only updates on the native
  // 'timeupdate' event, ~4x/sec) - that throttling is what made the active
  // line snap every ~250ms instead of transitioning smoothly.
  const [currentLineIdx, setCurrentLineIdx] = useState(-1)
  const lineIdxRef = useRef(-1)
  // Lines above the current one that are still being sung over it.
  const [heldLines, setHeldLines] = useState<readonly number[]>([])
  const heldRef = useRef(heldLines)

  useEffect(() => {
    if (!isSynced || syncedLines.length === 0) {
      setCurrentLineIdx(-1)
      lineIdxRef.current = -1
      heldRef.current = []
      setHeldLines(heldRef.current)
      return
    }
    let raf = 0
    const timeSource = getTime ?? getAudioCurrentTime
    const tick = (): void => {
      const now = timeSource() - lyricsOffset
      const idx = getCurrentLineIndex(syncedLines, now)
      const held = getHeldLines(syncedLines, idx, now)
      if (!sameHeldLines(held, heldRef.current)) {
        heldRef.current = held
        setHeldLines(held)
      }
      if (idx !== lineIdxRef.current) {
        lineIdxRef.current = idx
        setCurrentLineIdx(idx)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [isSynced, syncedLines, lyricsOffset, getTime])

  useEffect(() => {
    if (activeRef.current && containerRef.current) {
      activeRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [currentLineIdx])

  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null)
  // Lyric fixes go in as proposals, which anyone signed in can send.
  const isEditor = canPropose(account)
  // Donors can have Whisper write them. Not in a pop-out (no dialog there) or
  // over 999 FM's lyrics, which aren't the playing track's.
  const canGenerate = !!account?.is_donor && !IS_FLOAT_WINDOW && !override && !!currentTrackFull && !currentTrackFull.lyricsPending
    && !!currentTrackFull.streamUrl && (!!currentTrackFull.path || isDonorStreamUrl(currentTrackFull.streamUrl))

  // Right-click a line: the lyric line menu (add a note, share lyrics), with
  // "Download synced lyrics" under it for LRC-format lyrics (the .lrc file
  // needs the timestamps; plain text has nothing worth exporting in that
  // format). 999 FM's lyrics and pop-outs keep the download alone: FM's song
  // isn't the playing track, and the line menu's dialogs live in the main
  // window.
  const handleContextMenu = (e: React.MouseEvent<HTMLElement>): void => {
    if (!rawLyrics) return
    if (override || IS_FLOAT_WINDOW || !currentTrackFull) {
      if (!isSynced) return
      e.preventDefault()
      setMenuPos({ x: e.clientX, y: e.clientY })
      return
    }
    e.preventDefault()
    const track = currentTrackFull
    const hit = lyricLineOfTarget(e.target)
    openLyricLineMenu({
      x: e.clientX,
      y: e.clientY,
      songId: trackIdToSongId(track.id),
      title: track.title,
      artist: track.artist,
      imageUrl: track.albumArt ?? track.imageUrl,
      rawLyrics,
      lineIndex: hit ? hit.index : isSynced ? null : plainLineAtPoint(e.currentTarget, e.clientX, e.clientY),
      extra: isSynced ? [{
        icon: Download,
        label: 'Download synced lyrics',
        onSelect: () => downloadSyncedLyrics(track.title, track.artist, rawLyrics),
      }] : undefined,
    })
  }
  const downloadMenu = menuPos && rawLyrics && (
    <ContextMenu
      x={menuPos.x}
      y={menuPos.y}
      onClose={() => setMenuPos(null)}
      items={[{
        icon: Download,
        label: 'Download synced lyrics',
        onSelect: () => downloadSyncedLyrics(currentTrackFull?.title ?? 'lyrics', currentTrackFull?.artist ?? '', rawLyrics),
      }]}
    />
  )

  if (!rawLyrics) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-3 text-center px-8">
        <div className="text-5xl opacity-20">♪</div>
        <p className="text-text-muted text-sm">No lyrics available</p>
        {isEditor && (
          <p className="text-text-muted text-xs">
            Right-click a track → "Edit info & lyrics" to add lyrics
          </p>
        )}
        {canGenerate && (
          <button
            onClick={() => useStore.getState().openLyricsGen({ track: currentTrackFull, songId: trackIdToSongId(currentTrackFull.id), tab: 'create' })}
            className="mt-1 inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full text-xs font-semibold bg-accent/15 text-accent hover:bg-accent/25 transition-colors"
          >
            <Sparkles size={13} /> Generate lyrics
          </button>
        )}
      </div>
    )
  }

  if (isSynced && syncedLines.length > 0) {
    return (
      <div
        ref={containerRef}
        onContextMenu={handleContextMenu}
        // no-scrollbar, not a <style> rule: an unscoped ::-webkit-scrollbar
        // rule hid every scrollbar in the app while synced lyrics were up.
        className={`h-full overflow-y-auto no-scrollbar ${compact ? 'py-10 px-5 space-y-3' : 'py-16 px-8 space-y-4'}`}
        style={{ WebkitTapHighlightColor: 'transparent' } as React.CSSProperties}
      >
        {syncedLines.map((line, i) => {
          const isActive = i === currentLineIdx
          const isPast = i < currentLineIdx
          const isLit = isActive || heldLines.includes(i)

          if (!line.text) {
            return <div key={i} className="h-4" />
          }
          // Shown under the line it's sung over.
          if (line.background) return null

          // Every line except the ones being sung - played and upcoming alike.
          const isBlurred = !isLit && lyricsBlur
          const lineStyle: React.CSSProperties = {
            opacity: isLit ? 1 : isPast ? 0.35 : 0.2,
            color: isLit ? activeColor : inactiveColor,
            filter: isBlurred ? `blur(${lyricsBlurAmount.toFixed(2)}px)` : 'none',
            transition: 'opacity 0.35s ease, color 0.35s ease, filter 0.35s ease',
            fontSize: `${(compact ? 1.125 : 1.5) * lyricsScale}rem`,
            textAlign: lyricsAlign,
            fontFamily: 'var(--font-lyrics)',
            // iOS Safari's tap-highlight overlay on this clickable line can get
            // stuck showing (a known WebKit quirk when a touch is interrupted by
            // the container's own scrolling) and, since the highlight repaints
            // independently of React, it only clears once something else forces
            // this element to repaint - which is exactly what happens when a
            // line's own opacity/color/filter changes as it goes active → past.
            // Lines that never go active never repaint, so a stuck highlight on
            // one of them lingers indefinitely. Disabling the highlight outright
            // is the standard fix.
            WebkitTapHighlightColor: 'transparent',
          }

          return (
            <div
              key={i}
              ref={isActive ? activeRef : undefined}
              data-lyric-line={i}
              onClick={() => (onSeek ?? seekAudio)(line.time)}
              className="lyric-line leading-snug cursor-pointer font-bold"
              style={lineStyle}
            >
              {/* The underline goes on the words alone: on the line's own box it
                  would run on under the background lines below. */}
              <span style={annotatedLineStyle(placed?.byLine.get(i))}>
                {line.words ? (
                  <WordLyricLine words={line.words} active={isLit} getTime={getTime ?? getAudioCurrentTime} offset={lyricsOffset} lyricsUntil={line.lyricsUntil} />
                ) : <LyricRunsText runs={lyricRuns(line.text, line.colors)} />}
              </span>
              {marker(i, Math.round(14 * lyricsScale))}
              <BackingLyricLines
                lines={syncedLines}
                backing={line.backing}
                active={isLit}
                getTime={getTime ?? getAudioCurrentTime}
                offset={lyricsOffset}
                onSeek={onSeek ?? seekAudio}
                extra={(b) => marker(b, Math.round(11 * lyricsScale))}
              />
            </div>
          )
        })}
        <div className="h-32" />
        {downloadMenu}
        {notesPopover}
      </div>
    )
  }

  return (
    <div className={`h-full overflow-y-auto ${compact ? 'py-6 px-5' : 'py-8 px-8'}`}>
      <pre
        className="whitespace-pre-wrap"
        onContextMenu={handleContextMenu}
        style={{
          // Unsynced lyrics have no "sung yet" state, so they follow the
          // upcoming/played color (auto keeps the old secondary text tone).
          color: lyricsColorInactive ?? 'var(--text-secondary)',
          fontFamily: 'var(--font-lyrics)',
          fontSize: `${(compact ? 0.75 : 0.875) * lyricsScale}rem`,
          // Unitless so line spacing tracks the chosen size (the old fixed
          // leading-6/8 cramped lines once the font grew past default).
          lineHeight: compact ? 2 : 2.3,
          textAlign: lyricsAlign,
        }}
      >
        {placed && placed.byLine.size > 0 ? (
          // Line by line, so annotated lines can be marked.
          rawLyrics.split(/\r?\n/).map((line, li, all) => (
            <span key={li}>
              <span style={annotatedLineStyle(placed.byLine.get(li))}>
                <LyricRunsText runs={lyricRuns(line, plainColors?.get(li))} />
              </span>
              {marker(li, Math.round(12 * lyricsScale))}
              {li < all.length - 1 ? '\n' : null}
            </span>
          ))
        ) : <LyricRunsText runs={plainLineRuns(rawLyrics, plainColors)} />}
      </pre>
      {notesPopover}
    </div>
  )
})
