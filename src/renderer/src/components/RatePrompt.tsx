import { useCallback, useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useStore, IS_FLOAT_WINDOW } from '../store/useStore'
import { trackIdToSongId } from '../lib/userApi'
import { loadMyRating, rateSong } from '../lib/songRatings'
import {
  RATE_PROMPT_AT, RATE_PROMPT_SKIP_SONGS, isRatePromptMuted, markRatePromptShown,
  muteRatePromptForSong, noteRatePromptDismissed, noteRatePromptRated, ratePromptAllowed,
} from '../lib/ratePrompt'
import { useIsMobile } from '../hooks/useIsMobile'
import { AlbumArtThumbnail } from './AlbumArtThumbnail'
import { StarPicker } from './StarRating'
import type { Track } from '../types'

// "Rate this song": a small card above the player bar once a listener has
// heard most of a catalogue song they haven't rated (docs/31-ratings-and-reviews.md).
// Main window only. When it may show is decided in lib/ratePrompt.ts; the
// playhead is read in a store subscription so playback never re-renders it.

const SHOW_MS = 12_000
const THANKS_MS = 1_400
const FADE_MS = 500

// Songs started this session, counted on every track change whether or not
// the card is on (a queue restored at launch counts as the first).
let songsThisSession = useStore.getState().currentTrack ? 1 : 0
if (!IS_FLOAT_WINDOW) {
  useStore.subscribe((s, prev) => {
    const id = s.currentTrack?.id ?? null
    if (id && id !== (prev.currentTrack?.id ?? null)) songsThisSession++
  })
}

interface Shown {
  songId: number
  track: Track
}

export default function RatePrompt(): JSX.Element | null {
  const enabled = useStore((s) => s.ratePrompts)
  const signedIn = useStore((s) => !!s.account)
  const inWrld = useStore((s) => s.activeView === 'wrld')
  const isMobile = useIsMobile()
  const [shown, setShown] = useState<Shown | null>(null)
  const [visible, setVisible] = useState(false)
  const [thanks, setThanks] = useState(false)
  const timer = useRef<number | null>(null)
  const deadline = useRef(0)
  const remaining = useRef(SHOW_MS)

  const clearTimer = (): void => {
    if (timer.current != null) window.clearTimeout(timer.current)
    timer.current = null
  }

  const close = useCallback((): void => {
    clearTimer()
    setVisible(false)
    window.setTimeout(() => { setShown(null); setThanks(false) }, FADE_MS)
  }, [])

  const startTimer = useCallback((ms: number): void => {
    clearTimer()
    remaining.current = ms
    deadline.current = Date.now() + ms
    timer.current = window.setTimeout(close, ms)
  }, [close])

  // Watch for the 60% mark of each new catalogue song.
  useEffect(() => {
    if (IS_FLOAT_WINDOW || !enabled || !signedIn) return
    let checked = false
    let busy: AbortController | null = null
    const unsub = useStore.subscribe((s, prev) => {
      if ((s.currentTrack?.id ?? null) !== (prev.currentTrack?.id ?? null)) {
        checked = false
        busy?.abort()
        busy = null
      }
      if (checked || s.progress === prev.progress || s.progress < RATE_PROMPT_AT) return
      checked = true
      const track = s.currentTrack
      const songId = track ? trackIdToSongId(track.id) : null
      if (!track || songId == null || s.radioFmActive || s.activeView === 'wrld') return
      if (songsThisSession <= RATE_PROMPT_SKIP_SONGS || isRatePromptMuted(songId) || !ratePromptAllowed()) return
      const ctrl = new AbortController()
      busy = ctrl
      // `mine` is undefined until fetched and null when not rated.
      loadMyRating(songId, ctrl.signal).then((live) => {
        if (ctrl.signal.aborted || live.mine !== null) return
        const now = useStore.getState()
        if (now.currentTrack?.id !== track.id || now.activeView === 'wrld' || now.radioFmActive) return
        if (!ratePromptAllowed()) return
        markRatePromptShown()
        setThanks(false)
        setShown({ songId, track })
      }).catch(() => { /* no prompt when the rating can't be read */ })
    })
    return () => { unsub(); busy?.abort() }
  }, [enabled, signedIn])

  // Fade in once mounted, then hide after about 12 seconds.
  useEffect(() => {
    if (!shown) return
    const raf = requestAnimationFrame(() => setVisible(true))
    startTimer(SHOW_MS)
    return () => { cancelAnimationFrame(raf); clearTimer() }
  }, [shown, startTimer])

  // WRLD taking over, or the setting turned off, closes it.
  useEffect(() => {
    if (shown && (inWrld || !enabled || !signedIn)) close()
  }, [shown, inWrld, enabled, signedIn, close])

  if (IS_FLOAT_WINDOW || !shown) return null

  const rate = (stars: number): void => {
    void rateSong(shown.songId, stars)
    noteRatePromptRated()
    setThanks(true)
    startTimer(THANKS_MS)
  }
  const dismiss = (): void => {
    noteRatePromptDismissed()
    close()
  }
  const notThisSong = (): void => {
    muteRatePromptForSong(shown.songId)
    close()
  }
  const pause = (): void => {
    if (timer.current == null) return
    remaining.current = Math.max(0, deadline.current - Date.now())
    clearTimer()
  }
  const resume = (): void => {
    if (timer.current == null) startTimer(remaining.current)
  }

  return (
    <div
      role="dialog"
      aria-label="Rate this song"
      onMouseEnter={pause}
      onMouseLeave={resume}
      className={`fixed z-50 ${isMobile ? 'left-3 right-3' : 'above-player right-5 w-[320px]'} glass-thick glass-specular rounded-2xl shadow-2xl px-3.5 py-3 text-text-primary transition-[opacity,transform] duration-500 ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:transition-none ${visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2 pointer-events-none'}`}
      style={isMobile ? { bottom: 'calc(var(--dock-h, 0px) + 0.75rem)' } : undefined}
    >
      <div className="flex items-center gap-3">
        <AlbumArtThumbnail track={shown.track} size={44} className="rounded-lg shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-text-muted">{thanks ? 'Thanks for rating' : 'Rate this song?'}</p>
          <p className="text-sm font-medium truncate">{shown.track.title}</p>
          {!thanks && (
            <div className="mt-1">
              <StarPicker value={null} onChange={rate} size={20} label={`Rate ${shown.track.title}`} />
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Close"
          className="self-start p-1 -m-1 rounded-full text-text-muted hover:text-text-primary hover:bg-[var(--fill)]"
        >
          <X size={15} />
        </button>
      </div>
      {!thanks && (
        <div className="mt-2 flex justify-end">
          <button type="button" onClick={notThisSong} className="text-[11px] text-text-muted hover:text-text-primary">
            Not this song
          </button>
        </div>
      )}
    </div>
  )
}
