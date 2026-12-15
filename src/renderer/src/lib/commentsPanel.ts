// Song comments around the player: whether Now Playing shows its comments
// (the player bar's button, a reply notice), each song's comment summary (the
// button's count and the seek bar's markers), and playing a song from a
// comment's time. Backend: docs/26-song-comments.md.
import { create } from 'zustand'
import { useEffect } from 'react'
import { useStore } from '../store/useStore'
import { useVizStore } from '../store/vizStore'
import { getCommentSummary, type CommentSummary } from './songCommentsApi'
import { getSongById, songToTrack } from './juicewrldApi'
import { getAudioDuration, seekAudio, usePlayerLoading } from '../components/Player'
import { MOBILE_MEDIA_QUERY } from '../hooks/useIsMobile'

export interface CommentFocus {
  songId: number
  commentId: number
}

interface CommentsPanelState {
  /** Now Playing shows comments instead of lyrics. */
  open: boolean
  /** A thread to open on and scroll to, used once. */
  focus: CommentFocus | null
}

export const useCommentsPanel = create<CommentsPanelState>(() => ({ open: false, focus: null }))

/** WRLD hides Now Playing, so on wider screens comments open in WRLD's own
 *  card (WrldCommentsWidget) unless that card is turned off. Phones keep
 *  their sheet over WRLD (WrldView.mobile). */
function commentsInWrld(): boolean {
  return useStore.getState().activeView === 'wrld' && useVizStore.getState().wrldComments
    && !window.matchMedia(MOBILE_MEDIA_QUERY).matches
}

/** Show the playing song's comments, optionally on a thread: in Now Playing
 *  on wider screens (WRLD's card while WRLD is up), in a sheet over WRLD on
 *  phones (WrldView.mobile). */
export function openComments(focus: CommentFocus | null = null): void {
  if (commentsInWrld()) {
    useCommentsPanel.setState({ focus })
    useVizStore.getState().setWrldCommentsOpen(true)
    return
  }
  useCommentsPanel.setState({ open: true, focus })
  if (window.matchMedia(MOBILE_MEDIA_QUERY).matches) useStore.getState().setActiveView('wrld')
  else useStore.getState().setShowNowPlaying(true)
}

export function closeComments(): void {
  useCommentsPanel.setState({ open: false, focus: null })
}

/** The player bar's button: open Now Playing on comments, or close them. */
export function toggleComments(): void {
  if (commentsInWrld()) {
    const viz = useVizStore.getState()
    viz.setWrldCommentsOpen(!viz.wrldCommentsOpen)
    return
  }
  const { open } = useCommentsPanel.getState()
  const np = useStore.getState().showNowPlaying
  if (open && np) {
    closeComments()
    useStore.getState().setShowNowPlaying(false)
  } else {
    openComments()
  }
}

export function clearCommentFocus(): void {
  if (useCommentsPanel.getState().focus) useCommentsPanel.setState({ focus: null })
}

// ── Summaries ────────────────────────────────────────────────────────────────

const SUMMARY_TTL_MS = 2 * 60 * 1000
const SUMMARY_KEEP = 40

interface SummaryEntry { summary: CommentSummary; at: number }

export const useCommentSummaries = create<{ bySong: Record<number, SummaryEntry> }>(() => ({ bySong: {} }))
const inFlight = new Map<number, Promise<void>>()

/** Fetches a song's summary unless a fresh one is held (`force` refetches). */
export function loadCommentSummary(songId: number, force = false): Promise<void> {
  const held = useCommentSummaries.getState().bySong[songId]
  if (!force && held && Date.now() - held.at < SUMMARY_TTL_MS) return Promise.resolve()
  const pending = inFlight.get(songId)
  if (pending && !force) return pending
  const p = getCommentSummary(songId)
    .then((summary) => {
      useCommentSummaries.setState((s) => {
        const bySong = { ...s.bySong, [songId]: { summary, at: Date.now() } }
        const ids = Object.keys(bySong)
        if (ids.length > SUMMARY_KEEP) {
          ids.sort((a, b) => bySong[+a].at - bySong[+b].at)
          for (const id of ids.slice(0, ids.length - SUMMARY_KEEP)) delete bySong[+id]
        }
        return { bySong }
      })
    })
    .catch(() => { /* the button and markers just stay without it */ })
    .finally(() => { if (inFlight.get(songId) === p) inFlight.delete(songId) })
  inFlight.set(songId, p)
  return p
}

/** The summary of `songId` (null for none), loaded on first use. */
export function useCommentSummary(songId: number | null): CommentSummary | null {
  const entry = useCommentSummaries((s) => (songId == null ? undefined : s.bySong[songId]))
  useEffect(() => { if (songId != null) void loadCommentSummary(songId) }, [songId])
  return entry?.summary ?? null
}

/** After posting, editing or deleting: the count and markers catch up. */
export function refreshCommentSummary(songId: number): void {
  void loadCommentSummary(songId, true)
}

// ── Playing from a comment's time ────────────────────────────────────────────

let pendingSeek: ReturnType<typeof setInterval> | null = null

/** Seeks if the song is playing, otherwise plays it from that point. */
export async function playSongAt(songId: number, ms: number): Promise<void> {
  const st = useStore.getState()
  const id = `jw-${songId}`
  const sec = Math.max(0, ms / 1000)
  if (pendingSeek) { clearInterval(pendingSeek); pendingSeek = null }
  if (st.currentTrack?.id === id && !st.radioFmActive) {
    seekAudio(sec)
    if (!st.isPlaying) st.setIsPlaying(true)
    return
  }
  const song = await getSongById(songId)
  useStore.getState().playTrack(songToTrack(song))
  // Seek once the new song's audio has loaded: wait for the player's loading
  // state to come and go, so the old song's length can't be mistaken for it.
  const started = Date.now()
  let sawLoading = false
  pendingSeek = setInterval(() => {
    const now = useStore.getState()
    const loading = usePlayerLoading.getState().on
    if (loading) sawLoading = true
    const duration = getAudioDuration()
    const ready = isFinite(duration) && duration > 0 && !loading && (sawLoading || Date.now() - started > 3000)
    if (now.currentTrack?.id !== id || Date.now() - started > 20000 || ready) {
      if (pendingSeek) { clearInterval(pendingSeek); pendingSeek = null }
      if (ready && now.currentTrack?.id === id) seekAudio(Math.min(sec, duration - 0.5))
    }
  }, 150)
}
