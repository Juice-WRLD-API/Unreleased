// A song's lyric annotations, shared by every lyrics view that shows the song
// (Now Playing, the song page), so a vote or a new note in one shows in the
// other. Kept per song and account at module level: Now Playing remounts with
// the view, and reopening it shouldn't refetch.
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { useStore } from '../store/useStore'
import {
  deleteAnnotation, editAnnotation, getSongAnnotations, getSongSimilarAnnotations, postAnnotation, setAnnotationVoted,
  type AnnotationColor, type BorrowedLine, type LyricAnnotation,
} from '../lib/annotationsApi'
import { showAppToast } from '../lib/appToast'
import { cleanLyricLine, lineKey, noteColorSpans, placeAnnotations, type PlacedAnnotations } from '../lib/annotationAnchors'
import { paintLine, type ColorSpan } from '../lib/lyricColors'
import type { SyncedLyricLine } from '../types'

export interface SongAnnotationsState {
  notes: LyricAnnotation[]
  /** Lines that notes on other songs explain; filled a moment after the song's own notes. */
  borrowed: BorrowedLine[]
  canReview: boolean
  loaded: boolean
}

const NO_LINES: BorrowedLine[] = []
const EMPTY: SongAnnotationsState = { notes: [], borrowed: NO_LINES, canReview: false, loaded: false }
const STALE_MS = 60 * 1000
const KEEP = 40

interface Entry { state: SongAnnotationsState; at: number; loading?: Promise<void> }
const entries = new Map<string, Entry>()
const listeners = new Set<() => void>()

const keyOf = (songId: number): string => `${songId}:${useStore.getState().account?.id ?? 0}`

function emit(): void { for (const l of listeners) l() }

function put(songId: number, state: SongAnnotationsState): void {
  const key = keyOf(songId)
  entries.delete(key)
  entries.set(key, { state, at: Date.now() })
  while (entries.size > KEEP) entries.delete(entries.keys().next().value as string)
  emit()
}

function current(songId: number): SongAnnotationsState {
  return entries.get(keyOf(songId))?.state ?? EMPTY
}

function update(songId: number, fn: (notes: LyricAnnotation[]) => LyricAnnotation[]): void {
  const state = current(songId)
  put(songId, { ...state, notes: fn(state.notes) })
}

/** Fetch a song's notes unless a fresh copy is held (`force` refetches). */
export function loadSongAnnotations(songId: number, force = false): Promise<void> {
  const key = keyOf(songId)
  const entry = entries.get(key)
  if (entry?.loading) return entry.loading
  if (!force && entry && Date.now() - entry.at < STALE_MS) return Promise.resolve()
  const loading = getSongAnnotations(songId)
    .then((res) => put(songId, { notes: res.results, borrowed: entries.get(key)?.state.borrowed ?? NO_LINES, canReview: res.can_review, loaded: true }))
    .catch(() => {
      // Signed-out readers and network blips just see no notes.
      if (!entries.get(key)?.state.loaded) put(songId, { ...EMPTY, loaded: true })
    })
  entries.set(key, { state: entry?.state ?? EMPTY, at: entry?.at ?? 0, loading })
  // Apart from the song's own notes, which shouldn't wait for it. A server without it, or any failure, marks nothing.
  void loading
    .then(() => getSongSimilarAnnotations(songId))
    .then((res) => {
      const held = entries.get(key)
      if (!held || (!res.lines.length && !held.state.borrowed.length)) return
      held.state = { ...held.state, borrowed: res.lines.length ? res.lines : NO_LINES }
      emit()
    })
    .catch(() => {})
  return loading
}

/** For code outside React (the desktop bridge): a song's notes as held now, fetching them when not held. */
export function peekSongAnnotations(songId: number | null): SongAnnotationsState {
  if (songId == null) return EMPTY
  void loadSongAnnotations(songId)
  return current(songId)
}

/** Called whenever any song's notes change. Returns the unsubscribe. */
export function subscribeSongAnnotations(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useSongAnnotations(songId: number | null): SongAnnotationsState {
  const state = useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l) } },
    () => (songId == null ? EMPTY : current(songId)),
  )
  const accountId = useStore((s) => s.account?.id ?? 0)
  useEffect(() => {
    if (songId != null) void loadSongAnnotations(songId)
  }, [songId, accountId])
  return state
}

/** Whether a note says anything, so playing lyrics mark it and the line's note dialog lists it. One that only colors
 *  words is just its colors there, your own too. */
export const hasNoteText = (n: LyricAnnotation): boolean => !!n.body.trim()

/** Whether a note is marked and listed on the song page: one with text, or your own that only
 *  colors words (so you can see it waiting for review, and edit or delete it). */
export const showsAsNote = (n: LyricAnnotation): boolean => hasNoteText(n) || n.is_mine

/** `notes` placed on `lines`, plus the notes of other songs that explain a line with none of its own here. Those carry
 *  `borrowed`, and start on every line that reads the same. Null when no line has any. */
export function placeWithBorrowed(lines: readonly string[], notes: readonly LyricAnnotation[], borrowed: readonly BorrowedLine[]): PlacedAnnotations<LyricAnnotation> | null {
  if (!notes.length && !borrowed.length) return null
  const placed = placeAnnotations([...lines], notes)
  if (!borrowed.length) return placed
  const byText = new Map(borrowed.map((b) => [lineKey(b.text), b.notes]))
  lines.forEach((text, i) => {
    const found = placed.byLine.has(i) ? undefined : byText.get(lineKey(text))
    if (!found?.length) return
    const line = cleanLyricLine(text)
    const here = found.map(({ match, ...n }): LyricAnnotation => ({ ...n, borrowed: { line, match } }))
    placed.byLine.set(i, here)
    placed.byStart.set(i, here)
  })
  return placed.byLine.size || placed.detached.length ? placed : null
}

/** The notes a popover was opened on, as they are now (votes, edits, deletions). Borrowed ones aren't the song's, so
 *  they stay as opened. */
export function currentNotes(opened: readonly LyricAnnotation[], notes: readonly LyricAnnotation[]): LyricAnnotation[] {
  return opened.map((o) => (o.borrowed ? o : notes.find((n) => n.id === o.id))).filter((n): n is LyricAnnotation => !!n)
}

/** A song's notes placed on lines a view draws itself (WRLD's lyric lists,
 *  which pass their synced line texts), borrowed ones too. null for no song or no notes. */
export function usePlacedAnnotations(songId: number | null, lines: readonly string[]): PlacedAnnotations<LyricAnnotation> | null {
  const { notes, borrowed } = useSongAnnotations(songId)
  return useMemo(() => placeWithBorrowed(lines, notes.filter(hasNoteText), borrowed), [notes, borrowed, lines])
}

/** A song's note colors on the lines a view shows (as lyricLinesOf gives them): line index -> color stretches. null
 *  for no song or no colors. */
export function useNoteColors(songId: number | null, lines: readonly string[]): Map<number, ColorSpan[]> | null {
  const { notes } = useSongAnnotations(songId)
  return useMemo(() => (notes.length ? noteColorSpans(lines, notes) : null), [notes, lines])
}

/** Parsed synced lines with the song's note colors on them (paintLine). The same array when there are none. */
export function usePaintedLines(songId: number | null, lines: SyncedLyricLine[]): SyncedLyricLine[] {
  const texts = useMemo(() => lines.map((l) => l.text), [lines])
  const colors = useNoteColors(songId, texts)
  return useMemo(() => (colors ? lines.map((l, i) => paintLine(l, colors.get(i))) : lines), [lines, colors])
}

/** The notes on a line, plus those on the background lines sung under it. */
export function notesOnLine(placed: PlacedAnnotations<LyricAnnotation> | null, line: number, backing?: number[]): LyricAnnotation[] {
  if (!placed) return []
  const seen = new Set<number>()
  const out: LyricAnnotation[] = []
  for (const i of [line, ...(backing ?? [])]) {
    for (const n of placed.byLine.get(i) ?? []) {
      if (!seen.has(n.id)) { seen.add(n.id); out.push(n) }
    }
  }
  return out
}

// ── Actions ──────────────────────────────────────────────────────────────────

export async function writeAnnotation(songId: number, lines: string[], anchorIndex: number, body: string, colors: AnnotationColor[] = []): Promise<LyricAnnotation> {
  const made = await postAnnotation(songId, lines, anchorIndex, body, colors)
  update(songId, (notes) => [...notes, made])
  return made
}

export async function saveAnnotation(note: LyricAnnotation, change: { body?: string; colors?: AnnotationColor[] }): Promise<LyricAnnotation> {
  const saved = await editAnnotation(note.id, change)
  update(note.song_id, (notes) => notes.map((n) => (n.id === note.id ? { ...n, ...saved } : n)))
  return saved
}

export async function removeAnnotation(note: LyricAnnotation): Promise<void> {
  await deleteAnnotation(note.id)
  update(note.song_id, (notes) => notes.filter((n) => n.id !== note.id))
}

/** Optimistic: the count moves at once and rolls back if the server says no. */
export function toggleAnnotationVote(note: LyricAnnotation): void {
  const voted = !note.voted
  const apply = (v: boolean, count: number): void => update(note.song_id, (notes) => notes.map((n) => (
    n.id === note.id ? { ...n, voted: v, upvotes: count } : n
  )))
  apply(voted, Math.max(0, note.upvotes + (voted ? 1 : -1)))
  setAnnotationVoted(note.id, voted)
    .then((res) => apply(res.voted, res.upvotes))
    .catch((err) => {
      apply(note.voted, note.upvotes)
      showAppToast(err instanceof Error ? err.message : 'Could not save the vote.', { tone: 'error' })
    })
}
