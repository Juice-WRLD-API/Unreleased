// What the queue panels do besides showing the queue: clearing it with a way
// back, and keeping it as a playlist.
import type { Track } from '../types'
import { useStore } from '../store/useStore'
import { showAppToast } from './appToast'
import { addEntriesInBackground } from './optimisticPlaylist'
import { isPrivateEntry, trackToPlaylistEntry } from './playlistItems'
import { createPlaylist, type PlaylistEntryInput } from './userApi'

const songs = (n: number): string => `${n} ${n === 1 ? 'song' : 'songs'}`

/** Clears what's coming up and offers to put it back for as long as the note shows. */
export function clearQueueWithUndo(): void {
  const s = useStore.getState()
  const gone = s.queue.slice(s.queueIndex + 1)
  const before = {
    queue: s.queue, queueOriginal: s.queueOriginal, queueIndex: s.queueIndex, queueFilter: s.queueFilter,
    queueSource: s.queueSource, queueSongPool: s.queueSongPool,
    radioMode: s.radioMode, radioNext: s.radioNext, radioFilter: s.radioFilter,
  }
  s.clearQueue()
  if (gone.length === 0) return
  const { queue: left } = useStore.getState()
  showAppToast(`Cleared ${songs(gone.length)} from the queue`, {
    tone: 'info',
    action: {
      label: 'Undo',
      onClick: () => {
        const now = useStore.getState()
        // Nothing happened since: back to exactly what it was.
        if (now.queue === left) { useStore.setState(before); return }
        // Something was queued or played meanwhile: the old songs come after what is on now.
        const at = now.queueIndex + 1
        const queue = [...now.queue.slice(0, at), ...gone, ...now.queue.slice(at)]
        useStore.setState({ queue, queueOriginal: now.shuffle && now.queueOriginal ? [...now.queueOriginal, ...gone] : queue })
      },
    },
  })
}

export function queuePlaylistName(): string {
  return `Queue, ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
}

/** Songs without an account can only go in a playlist on this device, and only files from this PC. */
export function canSaveQueue(tracks: Track[]): boolean {
  return !!useStore.getState().account || (tracks.length > 0 && tracks.every((t) => t.id.startsWith('local-')))
}

function openPlaylist(id: number | string): void {
  const s = useStore.getState()
  s.setPlaylistsSelectedId(typeof id === 'number' ? id : null)
  s.setPlaylistsSelectedLocalId(typeof id === 'string' ? id : null)
  s.setActiveView('playlists')
}

/** Makes a playlist of the whole queue, played songs included, in order. Throws when it couldn't be made. */
export async function saveQueueAsPlaylist(name: string, tracks: Track[] = useStore.getState().queue): Promise<{ added: number; left: number }> {
  const clean = name.trim().slice(0, 120) || queuePlaylistName()
  if (!useStore.getState().account) {
    const s = useStore.getState()
    s.createLocalPlaylist(clean)
    const id = useStore.getState().activeLocalPlaylistId
    const ids = [...new Set(tracks.filter((t) => t.id.startsWith('local-')).map((t) => t.id))]
    if (id) s.reorderLocalPlaylist(id, ids)
    showAppToast(`Saved ${songs(ids.length)} to "${clean}"`, { tone: 'info', action: id ? { label: 'Open', onClick: () => openPlaylist(id) } : undefined })
    return { added: ids.length, left: tracks.length - ids.length }
  }
  const seen = new Set<string>()
  const entries: PlaylistEntryInput[] = []
  for (const track of tracks) {
    if (seen.has(track.id)) continue
    seen.add(track.id)
    const entry = trackToPlaylistEntry(track)
    if (entry) entries.push(entry)
  }
  if (!entries.length) throw new Error('Nothing in the queue can go in a playlist')
  const catalogueOnly = entries.every((e) => 'song_id' in e)
  const made = await createPlaylist(clean, {
    ...(catalogueOnly ? { song_ids: entries.map((e) => (e as { song_id: number }).song_id) } : {}),
    // Files of your own can't go in a public playlist.
    ...(entries.some(isPrivateEntry) ? { is_public: false } : {}),
  })
  const failed = catalogueOnly ? 0 : (await addEntriesInBackground(made.id, entries)).length
  void useStore.getState().refreshPlaylists()
  const added = entries.length - failed
  showAppToast(`Saved ${songs(added)} to "${clean}"`, { tone: 'info', action: { label: 'Open', onClick: () => openPlaylist(made.id) } })
  return { added, left: seen.size - added }
}
