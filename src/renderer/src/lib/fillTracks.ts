import { partyTrackOf, trackFromParty } from './partyApi'
import { useStore } from '../store/useStore'
import type { Track } from '../types'

/** Parties and other devices send a song's title, cover and file. Get the
 *  rest (its era, its category) for the current and next one, without
 *  touching what plays. `change` runs the store update. */
export function fillPlayingTracks(change: (update: () => void) => void): void {
  const st = useStore.getState()
  for (const track of [st.currentTrack, st.queue[st.queueIndex + 1]]) {
    const t = track && !track.genre && !track.album ? partyTrackOf(track) : null
    if (!t || t.kind !== 'song') continue
    trackFromParty(t).then((full) => {
      if (!full.genre && !full.album) return
      const now = useStore.getState()
      const fill = (old: Track): Track => old.id === full.id && !old.genre && !old.album
        ? { ...full, path: old.path, streamUrl: old.streamUrl, duration: old.duration || full.duration }
        : old
      if (!now.queue.some((q) => fill(q) !== q)) return
      const current = now.currentTrack ? fill(now.currentTrack) : null
      const shown = now.currentTrackFull
      change(() => useStore.setState({
        queue: now.queue.map(fill),
        queueOriginal: now.queueOriginal?.map(fill) ?? null,
        currentTrack: current,
        currentTrackFull: shown && current && current !== now.currentTrack && shown.id === current.id
          ? { ...shown, ...current, albumArt: shown.albumArt && shown.albumArt !== now.currentTrack?.imageUrl ? shown.albumArt : current.imageUrl ?? null }
          : shown,
      }))
    }).catch(() => {})
  }
}
