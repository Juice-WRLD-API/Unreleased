// The right-click menu on a lyric line, shared by every lyrics view (Now
// Playing, WRLD's list and its lyric styles, the song page): add a note on the
// line, or share lyrics starting from it. A view calls openLyricLineMenu; the
// one LyricLineMenuHost (mounted in App) shows the menu and the dialogs.
import { useSyncExternalStore } from 'react'
import type { ContextMenuEntry } from '../components/ContextMenu'
import { lineKey, lyricLinesOf } from './annotationAnchors'
import { isLrcFormat, parseLrc } from './lyrics'

export interface LyricLineMenuRequest {
  x: number
  y: number
  /** The catalogue song, for notes; null for files, which can't take notes. */
  songId: number | null
  title: string
  artist: string
  imageUrl: string | null | undefined
  /** The lyrics as shown: synced if there are any, else plain. */
  rawLyrics: string
  /** The line's index among rawLyrics' lines (as lyricLinesOf splits them), when the view knows it. */
  lineIndex?: number | null
  /** The line's words, for a view that only knows those (they're looked up). */
  lineText?: string | null
  /** A view's own entries, under the shared ones (Download synced lyrics). */
  extra?: ContextMenuEntry[]
}

/** What the menu opens: the note form, the share card (`clip`: on its Video tab), or the notes already on the line (the
 *  player widget's note button, which can't show them itself). */
export type LyricLineDialog = 'note' | 'share' | 'clip' | 'notes'

interface LyricLineState {
  menu: LyricLineMenuRequest | null
  dialog: { kind: LyricLineDialog; req: LyricLineMenuRequest } | null
}

let state: LyricLineState = { menu: null, dialog: null }
const listeners = new Set<() => void>()

function emit(next: Partial<LyricLineState>): void {
  state = { ...state, ...next }
  for (const l of listeners) l()
}

export function openLyricLineMenu(req: LyricLineMenuRequest): void {
  emit({ menu: req })
}

export function closeLyricLineMenu(): void {
  emit({ menu: null })
}

/** Straight to a dialog, for a menu that isn't this one (the player widget's). */
export function openLyricLineDialog(kind: LyricLineDialog, req: LyricLineMenuRequest): void {
  emit({ dialog: { kind, req } })
}

export function closeLyricLineDialog(): void {
  emit({ dialog: null })
}

export function useLyricLineMenu(): LyricLineState {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l) } },
    () => state,
  )
}

export interface LineStart { time: number; index: number; backing?: number[] }

/** When each lyric line starts on the play clock, by its index among lyricLinesOf's lines (the rule of lyricIndexAt,
 *  worked out once instead of per frame). Background lines are left out; their lead line lists them in `backing`. */
export function lineStarts(raw: string, paced: readonly { time: number }[], offset: number): LineStart[] {
  if (isLrcFormat(raw)) {
    const out: LineStart[] = []
    parseLrc(raw).forEach((l, i) => { if (!l.background && l.text.trim()) out.push({ time: l.time + offset, index: i, backing: l.backing }) })
    return out
  }
  const worded = lyricLinesOf(raw, null).flatMap((l, i) => (l.trim() ? [i] : []))
  return paced.flatMap((l, i) => (worded[i] != null ? [{ time: l.time, index: worded[i] }] : []))
}

/** The line being sung at `seconds`, as an index among `raw`'s lines (lyricLinesOf), or null before the first.
 *  `paced` is where untimed lyrics' lines were put over the song (pacedFromText, which leaves the blank ones out). */
export function lyricIndexAt(raw: string, paced: readonly { time: number }[], offset: number, seconds: number): number | null {
  // A little slack: a row's first word can start on its line's own time.
  const by = seconds + 0.05
  let found: number | null = null
  if (isLrcFormat(raw)) {
    parseLrc(raw).forEach((l, i) => { if (!l.background && l.text.trim() && l.time + offset <= by) found = i })
    return found
  }
  const worded = lyricLinesOf(raw, null).flatMap((l, i) => (l.trim() ? [i] : []))
  paced.forEach((l, i) => { if (l.time <= by) found = worded[i] ?? null })
  return found
}

/** Where the picked line is in `lines`: its own index when the text there
 *  agrees, else the line with the same words nearest it; null if it isn't in
 *  the lyrics at all (a note on it would have nothing to stick to). */
export function resolveLyricLine(lines: readonly string[], index: number | null | undefined, text: string | null | undefined): number | null {
  if (index != null && index >= 0 && index < lines.length && lines[index].trim()) {
    if (!text || lineKey(lines[index]) === lineKey(text)) return index
  }
  if (!text?.trim()) return null
  const key = lineKey(text)
  let best: number | null = null
  lines.forEach((l, i) => {
    if (lineKey(l) !== key) return
    if (best == null || (index != null && Math.abs(i - index) < Math.abs(best - index))) best = i
  })
  return best
}

/** The line under a point in plain lyrics shown as one block of text (a
 *  `<pre>` whose lines are split by newlines): the newlines before the
 *  character there. Null outside the block's text. */
export function plainLineAtPoint(block: Element, x: number, y: number): number | null {
  const doc = block.ownerDocument
  const caret = doc.caretRangeFromPoint?.(x, y)
  if (!caret || !block.contains(caret.startContainer)) return null
  const before = doc.createRange()
  before.setStart(block, 0)
  before.setEnd(caret.startContainer, caret.startOffset)
  return (before.toString().match(/\n/g) ?? []).length
}

/** The line an element of a lyrics view stands for: the nearest
 *  `data-lyric-line` (an index) or `data-lyric-text` around the target. */
export function lyricLineOfTarget(target: EventTarget | null): { index: number | null; text: string | null } | null {
  const el = target instanceof Element ? target.closest<HTMLElement>('[data-lyric-line],[data-lyric-text]') : null
  if (!el) return null
  const raw = el.dataset.lyricLine
  const index = raw != null && raw !== '' && Number.isFinite(Number(raw)) ? Number(raw) : null
  return { index, text: el.dataset.lyricText ?? null }
}
