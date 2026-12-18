import { Fragment, memo, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { ADLIB_OPACITY, wordRuns, type LyricRun } from '../lib/lyrics'
import type { SyncedLyricLine, SyncedLyricWord } from '../types'

/** How bright a word of the playing line is before it is sung. */
const UNSUNG_OPACITY = 0.4

interface Props {
  words: SyncedLyricWord[]
  /** The line being sung. Other lines show every word at full strength and
   *  leave the dimming to the line around them. */
  active: boolean
  getTime: () => number
  /** The lyrics offset, subtracted from getTime the way the line index is. */
  offset: number
  /** When the line's lyrics are over though an adlib keeps it lit
   *  (SyncedLyricLine.lyricsUntil): they dim then, the adlibs don't. */
  lyricsUntil?: number
}

/** A line's runs (lyricRuns, plainLineRuns): ad-libs dimmed, colored words in their color. */
export function LyricRunsText({ runs }: { runs: LyricRun[] }): JSX.Element {
  return (
    <>
      {runs.map((run, i) => (run.adLib || run.color
        ? <span key={i} style={{ opacity: run.adLib ? ADLIB_OPACITY : undefined, color: run.color }}>{run.text}</span>
        : <Fragment key={i}>{run.text}</Fragment>))}
    </>
  )
}

/**
 * A word-timed lyric line (enhanced LRC). While it is the playing line, each
 * word lights up as it is sung. Only this line re-renders as words change;
 * the list around it keeps following lines.
 */
const WordLyricLineMemo = memo(function WordLyricLine({ words, active, getTime, offset, lyricsUntil }: Props): JSX.Element {
  const runs = useMemo(() => wordRuns(words), [words])
  // Each word's place in the order they're sung: an adlib at the end of a
  // line can come in over the words before it.
  const place = useMemo(() => {
    const out: number[] = []
    words.map((_, i) => i).sort((a, b) => words[a].start - words[b].start || a - b).forEach((i, n) => { out[i] = n })
    return out
  }, [words])
  const sungAt = (): number => {
    const t = getTime() - offset
    let n = 0
    for (const w of words) if (w.start <= t) n++
    return n
  }
  const [sung, setSung] = useState(() => (active ? sungAt() : words.length))

  const isOver = (): boolean => lyricsUntil !== undefined && getTime() - offset >= lyricsUntil
  const [over, setOver] = useState(() => active && isOver())

  useLayoutEffect(() => {
    if (!active) { setSung(words.length); setOver(false); return }
    let raf = 0
    let last = -1
    const tick = (): void => {
      const n = sungAt()
      if (n !== last) { last = n; setSung(n) }
      setOver(isOver())
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [active, words, offset, getTime, lyricsUntil]) // what sungAt and isOver read

  return (
    <>
      {runs.map((run, i) => (
        <Fragment key={i}>
          {i > 0 && ' '}
          <span
            className="transition-opacity duration-200 ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:transition-none"
            style={{ opacity: (place[i] < sung && !(over && !run.adLib) ? 1 : UNSUNG_OPACITY) * (run.adLib ? ADLIB_OPACITY : 1), color: run.color }}
          >
            {run.text}
          </span>
        </Fragment>
      ))}
    </>
  )
})
export default WordLyricLineMemo

/**
 * A line's background lines (lib/lyricBackground.ts), under it in its own
 * row: smaller, dimmed like any adlib, each lighting its own words while the
 * line above is the one playing. A click seeks to that background line.
 */
export function BackingLyricLines({ lines, backing, active, getTime, offset, onSeek, extra }: {
  lines: SyncedLyricLine[]
  backing: number[] | undefined
  active: boolean
  getTime: () => number
  offset: number
  onSeek: (time: number) => void
  /** Anything to show after a background line's words (an annotation mark), by its index. */
  extra?: (index: number) => ReactNode
}): JSX.Element | null {
  if (!backing?.length) return null
  return (
    <>
      {backing.map((b) => {
        const line = lines[b]
        if (!line?.words) return null
        return (
          <div
            key={b}
            onClick={(e) => { e.stopPropagation(); onSeek(line.time) }}
            className="mt-1 text-[0.7em] font-semibold leading-snug"
          >
            <WordLyricLineMemo words={line.words} active={active} getTime={getTime} offset={offset} />
            {extra?.(b)}
          </div>
        )
      })}
    </>
  )
}
