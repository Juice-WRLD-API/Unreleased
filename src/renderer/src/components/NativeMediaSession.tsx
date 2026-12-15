import { useEffect } from 'react'
import { useStore, useStorePick } from '../store/useStore'
import { IS_NATIVE_APP } from '../lib/platform'
import { onMediaControlEvent, readLocalArtworkBase64, setNativeResumeOnBluetooth, startMediaSession, takeNativePlayback, updateMediaMetadata, updateMediaPlaybackState, type NativeHandOff } from '../lib/mediaControl'
import { startCarLibrarySync } from '../lib/carLibrary'
import type { Track } from '../types'
import { getAudioDuration, runPlayerCommand, seekAudio } from './Player'

/** Seeks once the new song's audio knows its length (a seek before that is
 *  lost), giving up after a while. */
function seekWhenReady(trackId: string, position: number): void {
  if (!(position > 1)) return
  const started = Date.now()
  const tick = (): void => {
    const state = useStore.getState()
    if (state.currentTrack?.id !== trackId || Date.now() - started > 15000) return
    if (getAudioDuration() > 0) { seekAudio(position); return }
    setTimeout(tick, 250)
  }
  setTimeout(tick, 250)
}

/** The car's fallback player played while the app was closed: carry on from
 *  where it is, in the app's own player. */
function resumeFromNative(handOff: NativeHandOff): void {
  const state = useStore.getState()
  if (handOff.radio) {
    if (handOff.playing) state.setRadioFmActive(true)
    return
  }
  const tracks = (handOff.tracks ?? []).filter((t): t is Track => !!t?.id)
  const track = tracks[handOff.index]
  if (!track) return
  // Already in play order (the car may have shuffled it).
  state.playTrack(track, tracks, null, null, { preshuffled: true })
  if (handOff.repeat && handOff.repeat !== state.repeat) state.setRepeat(handOff.repeat)
  if (!handOff.playing) state.setIsPlaying(false)
  seekWhenReady(track.id, handOff.position)
}

/** Android's foreground service keeps the WebView player alive when locked. */
export default function NativeMediaSession(): null {
  const { currentTrack, currentTrackFull, radioFmActive, radioFmNowPlaying, radioFmMatchedSong, resumeOnBluetooth } = useStorePick(
    'currentTrack', 'currentTrackFull', 'radioFmActive', 'radioFmNowPlaying', 'radioFmMatchedSong', 'resumeOnBluetooth')
  useEffect(() => { setNativeResumeOnBluetooth(resumeOnBluetooth) }, [resumeOnBluetooth])
  useEffect(() => {
    if (!IS_NATIVE_APP || (!currentTrack && !radioFmActive)) return
    startMediaSession()
    const title = radioFmActive ? radioFmNowPlaying?.title || '999 FM' : currentTrack?.title ?? ''
    const artist = radioFmActive ? radioFmNowPlaying?.artist ?? '' : currentTrack?.artist ?? ''
    const art = radioFmActive ? radioFmMatchedSong?.imageUrl : currentTrackFull?.albumArt ?? currentTrack?.imageUrl
    const duration = radioFmActive ? 0 : currentTrackFull?.duration ?? currentTrack?.duration ?? 0
    const album = radioFmActive ? '999 FM' : currentTrack?.album ?? ''
    const metadata = { title, artist, album, duration }
    let cancelled = false
    updateMediaMetadata({ ...metadata, artworkUrl: art?.startsWith('http') ? art : null, artworkBase64: null })
    if (art && !art.startsWith('http')) {
      void readLocalArtworkBase64(art).then((artworkBase64) => {
        if (!cancelled) updateMediaMetadata({ ...metadata, artworkUrl: null, artworkBase64 })
      })
    }
    return () => { cancelled = true }
  }, [currentTrack, currentTrackFull, radioFmActive, radioFmNowPlaying, radioFmMatchedSong])

  useEffect(() => {
    if (!IS_NATIVE_APP) return
    void takeNativePlayback().then((handOff) => { if (handOff) resumeFromNative(handOff) })
    return startCarLibrarySync()
  }, [])

  useEffect(() => {
    if (!IS_NATIVE_APP) return
    let lastPush = 0
    let resumeFm = false
    const push = (state: ReturnType<typeof useStore.getState>, previous?: ReturnType<typeof useStore.getState>): void => {
      if (state.radioFmActive || state.isPlaying || state.currentTrack?.id !== previous?.currentTrack?.id) resumeFm = false
      if (state.radioFmActive) {
        if (!previous?.radioFmActive) {
          startMediaSession()
          updateMediaPlaybackState({ playing: true, position: 0, speed: 0 })
        }
        return
      }
      if (!state.currentTrack) {
        if (previous?.currentTrack || previous?.radioFmActive) updateMediaPlaybackState({ playing: false, position: 0, speed: 1 })
        return
      }
      const now = performance.now()
      const changed = !previous || previous.radioFmActive || state.currentTrack.id !== previous.currentTrack?.id || state.isPlaying !== previous.isPlaying || state.playbackSpeed !== previous.playbackSpeed
        || state.shuffle !== previous.shuffle || state.repeat !== previous.repeat
      const seeked = previous && Math.abs(state.currentTime - previous.currentTime) > 2
      if (!changed && !seeked && now - lastPush < 3000) return
      lastPush = now
      startMediaSession()
      updateMediaPlaybackState({ playing: state.isPlaying, position: state.currentTime, speed: state.playbackSpeed, shuffle: state.shuffle, repeat: state.repeat })
    }
    push(useStore.getState())
    const unsubscribe = useStore.subscribe(push)
    const listeners = [
      onMediaControlEvent('play', () => {
        const state = useStore.getState()
        if (state.radioFmActive) return
        if (resumeFm) {
          resumeFm = false
          state.setRadioFmActive(true)
        } else {
          state.setIsPlaying(true)
        }
      }),
      onMediaControlEvent('pause', () => {
        const state = useStore.getState()
        if (state.radioFmActive) {
          resumeFm = true
          state.setRadioFmActive(false)
        } else {
          state.setIsPlaying(false)
        }
      }),
      onMediaControlEvent('next', () => { if (!useStore.getState().radioFmActive) runPlayerCommand('next') }),
      onMediaControlEvent('previous', () => { if (!useStore.getState().radioFmActive) runPlayerCommand('previous') }),
      onMediaControlEvent<{ position: number }>('seek', ({ position }) => {
        if (!useStore.getState().radioFmActive && Number.isFinite(position)) seekAudio(position)
      }),
      // Android Auto: a song, playlist, era or search result picked in the car.
      onMediaControlEvent<{ tracks: Track[]; index: number; shuffle: boolean }>('carPlay', ({ tracks, index, shuffle }) => {
        const list = (tracks ?? []).filter((t): t is Track => !!t?.id)
        if (!list.length) return
        resumeFm = false
        const state = useStore.getState()
        if (shuffle) void state.shufflePlay(list)
        else state.playTrack(list[Math.max(0, Math.min(index, list.length - 1))], list)
      }),
      onMediaControlEvent('carRadio', () => {
        resumeFm = false
        useStore.getState().setRadioFmActive(true)
      }),
      onMediaControlEvent<{ on: boolean }>('shuffle', ({ on }) => {
        const state = useStore.getState()
        if (!state.radioFmActive && state.shuffle !== !!on) state.toggleShuffle()
      }),
      onMediaControlEvent<{ mode: 'none' | 'all' | 'one' }>('repeat', ({ mode }) => {
        const state = useStore.getState()
        if (!state.radioFmActive && (mode === 'none' || mode === 'all' || mode === 'one')) state.setRepeat(mode)
      }),
    ]
    return () => { unsubscribe(); listeners.forEach((remove) => remove()) }
  }, [])
  return null
}
