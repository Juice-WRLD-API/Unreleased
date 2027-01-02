// Deleting playlists. A synced one is gone from the server for good, so it's
// asked about first. One on this device goes at once, and can be put back for
// as long as the note about it shows.
import type { LocalPlaylist } from '../types'
import type { PlaylistFolder } from './playlistFolders'
import { useStore } from '../store/useStore'
import { askFirst } from './askFirst'
import { showAppToast } from './appToast'
import { putBack } from './listOrder'
import { playlistItemToEntry } from './playlistItems'
import { addPlaylistEntry, addSongsToPlaylist, removePlaylistEntry, reorderPlaylistItems, type PlaylistItemEntry } from './userApi'

const songs = (n: number): string => `${n} ${n === 1 ? 'song' : 'songs'}`

/** Asks before a synced playlist is deleted. An empty one has nothing to lose. */
export async function sureToDelete(name: string, songCount: number): Promise<boolean> {
  if (songCount === 0) return true
  return askFirst({
    title: `Delete “${name}”?`,
    text: `It has ${songs(songCount)}. The songs stay, but the playlist can’t be brought back.`,
    action: 'Delete',
    danger: true,
  })
}

export async function sureToLeave(name: string): Promise<boolean> {
  return askFirst({
    title: `Leave “${name}”?`,
    text: 'You’ll need an invite link to join it again.',
    action: 'Leave',
    danger: true,
  })
}

/** For several at once: `synced` of the `total` are on the server, `shared` of those are someone else's. */
export async function sureToDeleteMany(total: number, synced: number, shared: number): Promise<boolean> {
  if (synced === 0) return true
  const yours = total - shared
  if (yours === 0) {
    return askFirst({ title: shared === 1 ? 'Leave this playlist?' : `Leave ${shared} playlists?`, text: 'You’ll need an invite link to join again.', action: 'Leave', danger: true })
  }
  return askFirst({
    title: yours === 1 ? 'Delete this playlist?' : `Delete ${yours} playlists?`,
    text: `The songs stay, but ${yours === 1 ? 'the playlist' : 'the playlists'} can’t be brought back.${shared ? ` You’ll leave ${shared === 1 ? 'the one' : `the ${shared}`} you don’t own.` : ''}`,
    action: 'Delete',
    danger: true,
  })
}

/** Deletes playlists kept on this device, with a way back. Their folders keep their place for them. */
export function deleteDevicePlaylists(ids: string[]): void {
  const s = useStore.getState()
  const gone = s.localPlaylists.flatMap((playlist, at): { playlist: LocalPlaylist; at: number }[] => (ids.includes(playlist.id) ? [{ playlist, at }] : []))
  if (gone.length === 0) return
  for (const { playlist } of gone) s.deleteLocalPlaylist(playlist.id)
  showAppToast(gone.length === 1 ? `Deleted “${gone[0].playlist.name}”` : `Deleted ${gone.length} playlists`, {
    tone: 'info',
    action: { label: 'Undo', onClick: () => useStore.getState().restoreLocalPlaylists(gone) },
  })
}

/** Takes songs out of a playlist kept on this device, with a way back. */
export function removeFromDevicePlaylist(playlistId: string, ids: string[]): void {
  const s = useStore.getState()
  const list = s.localPlaylists.find((p) => p.id === playlistId)
  const gone = new Set(ids.filter((id) => list?.trackIds.includes(id)))
  if (!list || gone.size === 0) return
  const before = list.trackIds
  const first = gone.size === 1 ? s.libraryTracks.find((t) => gone.has(t.id)) : undefined
  s.reorderLocalPlaylist(playlistId, before.filter((id) => !gone.has(id)))
  showAppToast(`Removed ${first ? `“${first.title}”` : songs(gone.size)} from “${list.name}”`, {
    tone: 'info',
    action: {
      label: 'Undo',
      onClick: () => {
        const now = useStore.getState().localPlaylists.find((p) => p.id === playlistId)
        if (now) useStore.getState().reorderLocalPlaylist(playlistId, putBack(now.trackIds, before, gone))
      },
    },
  })
}

const entryKey = (item: PlaylistItemEntry): string => JSON.stringify(playlistItemToEntry(item) ?? item.id)

/** Takes entries out of a synced playlist, a few at a time so a big selection isn't one burst. */
export async function removeEntries(playlistId: number, items: PlaylistItemEntry[]): Promise<void> {
  const left = [...items]
  const worker = async (): Promise<void> => {
    for (let it = left.shift(); it; it = left.shift()) await removePlaylistEntry(playlistId, it.id)
  }
  await Promise.all(Array.from({ length: Math.min(4, left.length) }, worker))
}

/** Adds taken-out entries again (the server gives them new ids) and moves them to where they stood. */
export async function putEntriesBack(playlistId: number, before: PlaylistItemEntry[], gone: PlaylistItemEntry[]): Promise<void> {
  const songIds = gone.flatMap((it) => { const e = playlistItemToEntry(it); return e && 'song_id' in e ? [e.song_id] : [] })
  let detail = songIds.length ? await addSongsToPlaylist(playlistId, songIds) : null
  for (const it of gone) {
    const entry = playlistItemToEntry(it)
    if (entry && !('song_id' in entry)) detail = await addPlaylistEntry(playlistId, entry)
  }
  if (!detail) return
  const now = [...detail.items].sort((a, b) => a.position - b.position)
  const idOf = new Map(now.map((it) => [entryKey(it), it.id]))
  const goneKeys = new Set(gone.map(entryKey))
  const order = putBack(now.map(entryKey).filter((k) => !goneKeys.has(k)), before.map(entryKey), goneKeys)
  const ids = order.flatMap((k) => { const id = idOf.get(k); return id === undefined ? [] : [id] })
  if (ids.some((id, i) => id !== now[i]?.id)) await reorderPlaylistItems(playlistId, ids)
}

/** The note after songs left a synced playlist. `back` runs once they are in it again. */
export function noteRemoved(playlistId: number, name: string, before: PlaylistItemEntry[], gone: PlaylistItemEntry[], back: () => void): void {
  const title = gone.length === 1 ? gone[0].song?.name || gone[0].title : ''
  showAppToast(`Removed ${title ? `“${title}”` : songs(gone.length)} from “${name}”`, {
    tone: 'info',
    action: {
      label: 'Undo',
      onClick: () => {
        void putEntriesBack(playlistId, before, gone)
          .catch(() => showAppToast(`Couldn’t put ${gone.length === 1 ? 'the song' : 'the songs'} back`))
          .finally(back)
      },
    },
  })
}

/** A folder goes at once; what was in it stays, and Undo files it again. */
export function deleteFolderWithUndo(id: string): void {
  const s = useStore.getState()
  const at = s.playlistFolders.findIndex((f) => f.id === id)
  const folder: PlaylistFolder | undefined = s.playlistFolders[at]
  if (!folder) return
  s.deleteFolder(id)
  showAppToast(`Deleted the folder “${folder.name}”`, {
    tone: 'info',
    action: { label: 'Undo', onClick: () => useStore.getState().restoreFolder(folder, at) },
  })
}
