import { useEffect, useState } from 'react'
import { FullTrack, SyncedLyricLine, SyncedLyricWord, Track } from '../types'
import { isBackgroundText, leadLineEnd, WORD_PACE } from './lyricBackground'

/**
 * True while the playing track's lyrics aren't known yet: Player hasn't built
 * its FullTrack (queue actions reset currentTrackFull to null on every track
 * change), or it has and the /songs/ fetch is still out. Pass as
 * useLyricsVisible's `pending`.
 */
export function lyricsLoading(track: Track | null, full: FullTrack | null): boolean {
  return !!track && (full?.id !== track.id || !!full.lyricsPending)
}

/**
 * Whether a lyrics section should be shown, debounced against the
 * lyrics-null placeholder `currentTrackFull` briefly holds while the real
 * lyrics for a newly-started track are still loading in - collapsing
 * immediately on that placeholder made the lyrics panel flash shut and
 * reopen on every track change. Expanding is instant (nothing to hide);
 * collapsing waits a beat in case lyrics show up before it commits to "no
 * lyrics."
 *
 * Flipping `override` is the user toggling lyrics, though, not lyrics loading
 * in - that applies at once, even mid-load. Debouncing it too left WRLD's
 * queue -> off toggle showing the lyrics column for the 250ms collapse delay.
 */
export function useLyricsVisible(hasLyricsNatural: boolean, override: boolean, pending = false): boolean {
  const wantVisible = hasLyricsNatural !== override
  const [visible, setVisible] = useState(wantVisible)
  // Adjusted during render (not in the effect) so no frame ever commits with
  // the pre-toggle value.
  const [seenOverride, setSeenOverride] = useState(override)
  if (override !== seenOverride) {
    setSeenOverride(override)
    setVisible(wantVisible)
  }

  useEffect(() => {
    // Lyrics are still being fetched for the current track - hold whatever
    // arrangement was already on screen instead of collapsing to the
    // no-lyrics layout just because they haven't loaded yet.
    if (pending) return
    if (wantVisible) {
      setVisible(true)
      return
    }
    const t = setTimeout(() => setVisible(false), 250)
    return () => clearTimeout(t)
  }, [wantVisible, pending])

  return visible
}

const WORD_TAG_RE = /<(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)>/g
const tagSeconds = (m: string, s: string): number => Number(m) * 60 + Number(s.replace(':', '.'))

/** A word-tagged line's text between tags, each piece with the time it starts. */
interface WordChunk { text: string; at: number }

/**
 * Parse LRC format into timed lines.
 * Handles: [mm:ss.xx] or [mm:ss:xx] timestamps, and enhanced LRC word tags
 * (`[0:06.88] <0:06.88>No, <0:07.20>no<0:08.10>`), which become the line's
 * `words` and are left out of its text. A trailing tag is when the last word
 * ends.
 */
export function parseLrc(lrc: string): SyncedLyricLine[] {
  const lines: (SyncedLyricLine & { chunks?: WordChunk[]; until?: number })[] = []
  const timeRegex = /\[(\d{1,2}):(\d{2})[.:](\d{2,3})\]/g

  for (const rawLine of lrc.split(/\r?\n/)) {
    const matches = [...rawLine.matchAll(timeRegex)]
    if (matches.length === 0) continue

    const body = rawLine.replace(timeRegex, '')
    const tags = [...body.matchAll(WORD_TAG_RE)]
    const text = (tags.length ? body.replace(WORD_TAG_RE, ' ') : body).replace(/\s+/g, ' ').trim()

    for (const match of matches) {
      const min = parseInt(match[1])
      const sec = parseInt(match[2])
      const ms = parseInt(match[3].padEnd(3, '0'))
      const time = min * 60 + sec + ms / 1000
      // Word times are absolute, so they only fit a line sung once.
      if (!tags.length || matches.length > 1) { lines.push({ time, text }); continue }
      const chunks: WordChunk[] = []
      let at = time
      let from = 0
      for (const t of tags) {
        const piece = body.slice(from, t.index)
        if (piece.trim()) chunks.push({ text: piece, at })
        at = tagSeconds(t[1], t[2])
        from = (t.index ?? 0) + t[0].length
      }
      const tail = body.slice(from)
      if (tail.trim()) chunks.push({ text: tail, at })
      lines.push({ time, text, chunks, until: tail.trim() ? undefined : at })
    }
  }

  lines.sort((a, b) => a.time - b.time)

  // Background lines (see lyricBackground.ts): a bracketed line that starts
  // while the word-timed line above is still sung belongs to that line.
  const background = new Set<number>()
  const backing = new Map<number, number[]>()
  let lead = -1
  lines.forEach((line, i) => {
    const owner = lines[lead]
    const last = owner?.chunks?.[owner.chunks.length - 1]
    if (owner?.text && last && isBackgroundText(line.text) && line.time >= owner.time
      && line.time < leadLineEnd(last.at, last.text.trim().split(/\s+/).length, owner.until ?? null)) {
      background.add(i)
      backing.set(lead, [...(backing.get(lead) ?? []), i])
      // Its words light on their own even when only the line is timed.
      line.chunks ??= [{ text: line.text, at: line.time }]
    } else lead = i
  })

  return lines.map((line, i) => {
    const { chunks, until, ...rest } = line
    const tie = background.has(i) ? { background: true as const } : backing.has(i) ? { backing: backing.get(i) } : null
    if (!chunks?.length) return tie ? { ...rest, ...tie } : rest
    // A word with no end of its own ends by the next line, not counting
    // background lines: they're sung over this one.
    let n = i + 1
    while (background.has(n)) n++
    const next = lines[n]?.time
    const words: SyncedLyricWord[] = []
    chunks.forEach((chunk, ci) => {
      const parts = chunk.text.trim().split(/\s+/)
      const last = chunks[ci + 1]?.at ?? until
        ?? Math.min(next ?? Infinity, chunk.at + WORD_PACE * parts.length)
      const step = Math.max(last - chunk.at, 0) / parts.length
      parts.forEach((p, pi) => words.push({ text: p, start: chunk.at + pi * step, end: chunk.at + (pi + 1) * step }))
    })
    return { ...rest, words, ...tie }
  })
}

/**
 * Check if a string contains LRC timestamps
 */
export function isLrcFormat(text: string): boolean {
  return /\[\d{1,2}:\d{2}[.:]\d{2}/.test(text)
}

/**
 * Find current lyric line index for given time. `lines` are sorted by time
 * (parseLrc sorts them), so this is a binary search: the lyric views call it
 * every frame. A background line never is the current line: the line it is
 * sung over stays current.
 */
export function getCurrentLineIndex(lines: SyncedLyricLine[], currentTime: number): number {
  let low = 0
  let high = lines.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (lines[mid].time <= currentTime) low = mid + 1
    else high = mid
  }
  let i = low - 1
  while (i >= 0 && lines[i].background) i--
  return i
}

/** Ad-libs render at the same size as the line around them, just dimmer.
 *  Applied as `opacity` on the run, which multiplies with whatever opacity the
 *  line already carries (active vs. distant), so it reads as a consistent step
 *  down from its own line rather than a fixed tone. */
export const ADLIB_OPACITY = 0.7

/**
 * Split a lyric line into plain runs and parenthesized ad-lib runs, so the
 * renderers can dim the ad-libs ("I'm still here (still here)"). The
 * brackets stay in the output - they're part of how ad-libs read.
 *
 * Only balanced `(...)` pairs on a single line count; an unclosed bracket is
 * left as ordinary text rather than swallowing the rest of the lyrics (this
 * also runs over whole multi-line plain-text lyrics, where a stray "(" would
 * otherwise shrink everything down to the next line's ")"). Nesting isn't
 * handled - it doesn't occur in practice, and the failure mode is just a
 * normally-sized fragment.
 */
export function splitAdLibs(text: string): { text: string; adLib: boolean }[] {
  const parts: { text: string; adLib: boolean }[] = []
  let last = 0
  for (const m of text.matchAll(/\([^)\r\n]*\)/g)) {
    const start = m.index ?? 0
    if (start > last) parts.push({ text: text.slice(last, start), adLib: false })
    parts.push({ text: m[0], adLib: true })
    last = start + m[0].length
  }
  if (last < text.length) parts.push({ text: text.slice(last), adLib: false })
  return parts.length > 0 ? parts : [{ text, adLib: false }]
}

export interface WordRun { text: string; start: number; adLib: boolean; color?: string }

/**
 * A word-timed line's words with the same ad-lib dimming and color easter
 * eggs the plain renderers apply (see splitAdLibs / splitColorWords), worked
 * out on the joined text so phrases spanning words still match.
 */
export function wordRuns(words: SyncedLyricWord[], rules: ColorWordRule[] = LYRIC_COLOR_WORDS): WordRun[] {
  const text = words.map(w => w.text).join(' ')
  const adLibAt = new Array<boolean>(text.length).fill(false)
  for (const m of text.matchAll(/\([^)\r\n]*\)/g)) adLibAt.fill(true, m.index ?? 0, (m.index ?? 0) + m[0].length)
  const colorAt = new Array<string | undefined>(text.length).fill(undefined)
  for (const rule of rules) {
    const re = new RegExp(rule.phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
    for (const m of text.matchAll(re)) colorAt.fill(rule.color, m.index ?? 0, (m.index ?? 0) + m[0].length)
  }
  let pos = 0
  return words.map(w => {
    const at = pos
    pos += w.text.length + 1
    return { text: w.text, start: w.start, adLib: adLibAt[at], color: colorAt[at] }
  })
}

export interface ColorWordRule { phrase: string; color: string }

/** Hardcoded word/phrase -> color easter egg for the synced lyrics view.
 *  Edit this list directly to add or change pairs. */
export const LYRIC_COLOR_WORDS: ColorWordRule[] = [
  { phrase: 'R Kelly', color: '#fcba03' },
    { phrase: 'R. Kelly', color: '#fcba03' },
]

/**
 * Split a run of lyric text around any configured color-word phrases, so the
 * renderer can color just the matched text and leave the rest untouched.
 * Case-insensitive; matched phrases keep their original casing in the output.
 */
export function splitColorWords(text: string, rules: ColorWordRule[] = LYRIC_COLOR_WORDS): { text: string; color?: string }[] {
  if (rules.length === 0 || !text) return [{ text }]
  const pattern = rules.map(r => r.phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  const parts = text.split(new RegExp(`(${pattern})`, 'gi')).filter(p => p !== undefined && p !== '')
  return parts.map(part => {
    const rule = rules.find(r => r.phrase.toLowerCase() === part.toLowerCase())
    return rule ? { text: part, color: rule.color } : { text: part }
  })
}

/**
 * Save a synced (LRC) lyrics string as a local .lrc file - a plain client-side
 * Blob download, not a server fetch, since the lyrics text is already in
 * memory (loaded with the track).
 */
export function downloadSyncedLyrics(title: string, artist: string, lrcContent: string): void {
  // Strip characters that are invalid in filenames on Windows/macOS.
  const safeName = `${title} - ${artist}`.replace(/[/\\?%*:|"<>]/g, '').trim() || 'lyrics'
  const blob = new Blob([lrcContent], { type: 'text/plain' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${safeName}.lrc`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
