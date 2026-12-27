// Shared data/logic for WrldView (the full-screen player). Desktop and
// mobile wrap this in their own layouts - keep behavior here. Several pieces
// of the original two files were NOT extracted here because they genuinely
// diverge in behavior, not just layout - see each hook's own comment for
// what's covered and what deliberately isn't.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AccountUser } from '../lib/userApi'
import type { Track, FullTrack } from '../types'
import type { RadioTrack, RadioVote } from '../lib/radioLive'
import { buildImageUrl, getSongById, songToTrack } from '../lib/juicewrldApi'
import type { JWApiSong } from '../lib/juicewrldApi'
import { playingCover } from '../lib/playingCover'
import * as userApi from '../lib/userApi'
import { getActiveRadioClient } from '../lib/radioSocketService'
import { searchRadioLibrary } from '../lib/radioLibrary'
import type { RadioLibraryTrack } from '../lib/radioLibrary'
import { isLrcFormat, parseLrc } from '../lib/lyrics'
import { usePaintedLines } from './useSongAnnotations'
import { resumeEffectsContext } from '../lib/audioEffects'
import { useStore } from '../store/useStore'
import { showAppToast } from '../lib/appToast'

type RadioFmMatchedSong = {
  songId: number | null
  imageUrl: string | null
  path: string | null
  lyrics: string | null
  syncedLyrics: string | null
  era: string | null
} | null

/** `artSrc` - the FM-or-track cover URL - plus the `artError` fallback flag
 * that resets whenever the source changes, and the song id a right-click
 * (desktop) or long-press (mobile) "Change cover" picker should target.
 * Byte-identical in both views. */
export function useWrldArt(
  radioFmActive: boolean,
  radioFmMatchedSong: RadioFmMatchedSong,
  radioFmNowPlaying: RadioTrack | null,
  currentTrackFull: FullTrack | null,
  currentTrack: Track | null,
): { artSrc: string | null; artError: boolean; setArtError: (v: boolean) => void; coverSongId: number | null } {
  const offlineTracks = useStore((s) => s.offlineTracks)
  const artSrc = radioFmActive
    ? (radioFmMatchedSong?.imageUrl ?? buildImageUrl(radioFmNowPlaying?.image_url) ?? null)
    : (buildImageUrl(playingCover(currentTrackFull, currentTrack, offlineTracks)) ?? null)

  const [artError, setArtError] = useState(false)
  useEffect(() => { setArtError(false) }, [artSrc])

  const coverSongId = radioFmActive
    ? (radioFmNowPlaying?.song_id ?? radioFmMatchedSong?.songId ?? null)
    : (currentTrack ? userApi.trackIdToSongId(currentTrack.id) : null)

  return { artSrc, artError, setArtError, coverSongId }
}

/** Whether WRLD's text is dark: only with no cover up on a light skin. Over a
 * cover it is always light, however bright the art: the backdrop dims it to
 * 45% (22% on dark skins), and even plain white at 45% is a gray that white
 * text reads better on than black. `override` forces a value - the "theme
 * background" option, which has no art behind the text. */
export function useArtTextContrast(
  artSrc: string | null,
  artError: boolean,
  isDarkSkin: boolean,
  radioFmActive: boolean,
  override: boolean | null,
): boolean {
  return override ?? ((!artSrc || artError) && !isDarkSkin && !radioFmActive)
}

/** Lyrics derived from whichever source is live (FM match vs local track),
 * plus who's allowed to edit them. Byte-identical in both views. */
export function useWrldLyricsSource(
  radioFmActive: boolean,
  radioFmMatchedSong: RadioFmMatchedSong,
  currentTrackFull: FullTrack | null,
  account: AccountUser | null,
): { rawLyrics: string | null; isSynced: boolean; isEditor: boolean; syncedLines: ReturnType<typeof parseLrc> } {
  const rawLyrics = radioFmActive
    ? (radioFmMatchedSong?.syncedLyrics || radioFmMatchedSong?.lyrics || null)
    : (currentTrackFull?.syncedLyrics || currentTrackFull?.lyrics || null)
  const isSynced = rawLyrics ? isLrcFormat(rawLyrics) : false
  const isEditor = userApi.canPropose(account)
  // The same lines until the lyrics change: a new array every render set the lyric styles and the lyrics list going
  // again each time WRLD re-rendered (every 999 FM broadcast, among others).
  const parsed = useMemo(() => (rawLyrics && isSynced ? parseLrc(rawLyrics) : []), [rawLyrics, isSynced])
  // Words colored by lyric notes. 999 FM's lyrics are another song's.
  const songId = !radioFmActive && currentTrackFull ? userApi.trackIdToSongId(currentTrackFull.id) : null
  const syncedLines = usePaintedLines(songId, parsed)
  return { rawLyrics, isSynced, isEditor, syncedLines }
}

/** 999 FM on or off: tuning in pauses the song playing. WRLD's FM button and
 * the desktop player's (lib/desktopBridge). */
export function toggleRadioFm(): void {
  const { radioFmActive, setRadioFmActive, setIsPlaying } = useStore.getState()
  const next = !radioFmActive
  if (next) {
    setIsPlaying(false)
    resumeEffectsContext()
    void getActiveRadioClient()?.startListening()?.catch(() => setRadioFmActive(false))
  } else {
    getActiveRadioClient()?.stopListening()
  }
  setRadioFmActive(next)
}

/** Now-playing title/artist/album (FM-or-track), the transport-disabled
 * flags, and the FM on/off toggle handler. Byte-identical in both views. */
export function useWrldNowPlaying(
  radioFmActive: boolean,
  radioFmIsLive: boolean | null,
  radioFmNowPlaying: RadioTrack | null,
  currentTrack: Track | null,
): {
  displayTitle: string | undefined
  displayArtist: string | undefined
  displayAlbum: string | undefined
  fmDisabled: boolean
  noTrack: boolean
  toggleFm: () => void
} {
  const fmDisabled = radioFmIsLive === false && !radioFmActive
  const displayTitle  = radioFmActive && radioFmNowPlaying ? radioFmNowPlaying.title  : currentTrack?.title
  const displayArtist = radioFmActive && radioFmNowPlaying ? radioFmNowPlaying.artist : currentTrack?.artist
  const displayAlbum  = radioFmActive && radioFmNowPlaying ? radioFmNowPlaying.album  : currentTrack?.album
  // Nothing to control - gray out and disable the transport so it doesn't
  // look interactive when there's no track loaded (and FM isn't filling in).
  const noTrack = !radioFmActive && !currentTrack

  return { displayTitle, displayArtist, displayAlbum, fmDisabled, noTrack, toggleFm: toggleRadioFm }
}

/** Play a sibling version of the current song from the version-notch menu.
 * The list itself comes from useSongVersions (shared with Change version),
 * which already fetched each song, so getSongById is normally a cache hit. */
export function usePlayVersion(): (songId: number) => Promise<void> {
  return async (songId: number): Promise<void> => {
    try {
      const song = await getSongById(songId)
      const track = songToTrack(song)
      // Swap in place so the rest of the queue survives the version change.
      const { currentTrack, changeVersion, playTrack } = useStore.getState()
      if (currentTrack) changeVersion(currentTrack, track)
      else playTrack(track, [track])
    } catch { showAppToast("Couldn't switch to that version") }
  }
}

/** 999 FM "suggest next song" search + propose flow: debounced library
 * search, and the propose-queue handler with its confirm/error timers.
 * `notConnectedMessage` is the only thing that differs between views (the
 * copy shown when the socket rejects a proposal). */
export function useRadioSuggest(notConnectedMessage: string): {
  suggestQuery: string
  setSuggestQuery: (v: string) => void
  suggestResults: RadioLibraryTrack[]
  suggestLoading: boolean
  proposed: string | null
  proposeError: string | null
  handlePropose: (track: RadioLibraryTrack) => void
  dismissProposed: () => void
} {
  const [suggestQuery, setSuggestQuery] = useState('')
  const [suggestResults, setSuggestResults] = useState<RadioLibraryTrack[]>([])
  const [suggestLoading, setSuggestLoading] = useState(false)
  const [proposed, setProposed] = useState<string | null>(null)
  const [proposeError, setProposeError] = useState<string | null>(null)
  const suggestTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const proposeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (suggestTimer.current) clearTimeout(suggestTimer.current)
    if (!suggestQuery.trim()) { setSuggestResults([]); setSuggestLoading(false); return }
    setSuggestLoading(true)
    // A search still out when the query changes (or is cleared by a proposal)
    // is dropped, so it can't put old results back.
    let live = true
    suggestTimer.current = setTimeout(async () => {
      // Search the DJ's published library, not /songs/ - only these ids can be
      // resolved back to a playable file by propose_queue.
      let results: RadioLibraryTrack[] = []
      try { results = await searchRadioLibrary(suggestQuery) } catch { /* none */ }
      if (!live) return
      setSuggestResults(results)
      setSuggestLoading(false)
    }, 400)
    return () => { live = false; if (suggestTimer.current) clearTimeout(suggestTimer.current) }
  }, [suggestQuery])

  const handlePropose = (track: RadioLibraryTrack): void => {
    // Only confirm if the proposal actually went out over the socket - a
    // closed/absent connection used to still flash "Proposed" while nothing
    // was ever sent.
    const sent = getActiveRadioClient()?.proposeQueue(track.id) ?? false
    const name = track.title
    setSuggestQuery('')
    setSuggestResults([])
    if (proposeTimer.current) clearTimeout(proposeTimer.current)
    if (sent) {
      setProposeError(null)
      setProposed(name)
      proposeTimer.current = setTimeout(() => setProposed(null), 4000)
    } else {
      setProposed(null)
      setProposeError(notConnectedMessage)
      proposeTimer.current = setTimeout(() => setProposeError(null), 4000)
    }
  }

  const dismissProposed = (): void => {
    setProposed(null)
    if (proposeTimer.current) clearTimeout(proposeTimer.current)
  }

  return { suggestQuery, setSuggestQuery, suggestResults, suggestLoading, proposed, proposeError, handlePropose, dismissProposed }
}

/** 999 FM vote-to-skip/queue countdown: resets the local vote selection on a
 * new ballot (rising edge of `active`, not equality - see inline comment),
 * then ticks a local 1s countdown kept in sync with (not recreated on) each
 * server broadcast. `onNewVote` covers the one bit of extra reset state each
 * view keeps beside `myVote` (desktop clears a vote-send error, mobile
 * un-dismisses the vote card). */
export function useRadioVoteCountdown(
  voteActive: boolean | undefined,
  secondsLeft: number | null | undefined,
  onNewVote?: () => void,
): { myVote: 'yes' | 'no' | null; setMyVote: (v: 'yes' | 'no' | null) => void; localSecondsLeft: number | null } {
  const [myVote, setMyVote] = useState<'yes' | 'no' | null>(null)
  const [localSecondsLeft, setLocalSecondsLeft] = useState<number | null>(null)
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const wasVoteActiveRef = useRef(false)

  useEffect(() => {
    const isActive = !!voteActive
    if (isActive && !wasVoteActiveRef.current) {
      setMyVote(null)
      onNewVote?.()
    }
    wasVoteActiveRef.current = isActive
    // onNewVote deliberately excluded - each caller passes a fresh closure
    // every render, and it's only ever invoked from this rising-edge check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voteActive])

  useEffect(() => {
    if (!voteActive || secondsLeft == null) {
      if (countdownRef.current) { clearInterval(countdownRef.current); countdownRef.current = null }
      setLocalSecondsLeft(null)
      return
    }
    setLocalSecondsLeft(secondsLeft)
    if (!countdownRef.current) {
      countdownRef.current = setInterval(() => {
        setLocalSecondsLeft(s => (s != null && s > 0) ? s - 1 : 0)
      }, 1000)
    }
  }, [voteActive, secondsLeft])

  // Unmount-only cleanup for the countdown interval
  useEffect(() => () => { if (countdownRef.current) clearInterval(countdownRef.current) }, [])

  return { myVote, setMyVote, localSecondsLeft }
}
