import type { FullTrack, OfflineTrackMeta, Track } from '../types'
import { toFileUrl } from './fileTypes'

type OfflineTracks = Record<string, OfflineTrackMeta>

// Short id for the cover a saved copy was made from. The copy keeps its file
// name when the cover changes, so without this in the URL the old picture
// would come out of the image cache. Remembers the last one: a cover can be a
// 500 KB data URL, and this runs in store selectors.
let lastHash = { src: '', id: '' }
function coverId(src: string): string {
  if (lastHash.src === src) return lastHash.id
  let h = 5381
  for (let i = 0; i < src.length; i++) h = ((h * 33) ^ src.charCodeAt(i)) >>> 0
  lastHash = { src, id: h.toString(36) }
  return lastHash.id
}

/** A downloaded song's cover on disk, as long as it was saved from the cover
 *  the track shows now; null otherwise. */
export function offlineCoverUrl(track: Track | null | undefined, offlineTracks: OfflineTracks): string | null {
  const saved = track ? offlineTracks[track.id] : undefined
  if (!track || !saved?.localImagePath || !saved.coverSourceUrl || saved.coverSourceUrl !== track.imageUrl) return null
  return `${toFileUrl(saved.localImagePath)}&v=${coverId(saved.coverSourceUrl)}`
}

/** The playing song's cover. Everything that draws it goes through here:
 *  currentTrackFull is empty for a moment on every song change, and falling
 *  straight to the track's own imageUrl then loaded the API's cover for a
 *  downloaded song just before swapping to the copy on disk. */
export function playingCover(
  full: FullTrack | null | undefined,
  track: Track | null | undefined,
  offlineTracks: OfflineTracks,
): string | null {
  return full?.albumArt ?? offlineCoverUrl(track, offlineTracks) ?? track?.imageUrl ?? null
}
