// Shared playlist-level (not track-level) bulk delete/add-to operations for
// PlaylistsView desktop/mobile. Keys are the "api:<id>" / "local:<id>"
// composite both views already use for playlist multi-select.
import { useCallback, useState } from 'react'
import * as userApi from '../lib/userApi'
import { addPlaylistInBackground } from '../lib/optimisticPlaylist'
import type { LocalPlaylist } from '../types'
import { showAppToast } from '../lib/appToast'
import { deleteDevicePlaylists, sureToDeleteMany } from '../lib/deletePlaylists'
import { useStore } from '../store/useStore'

export function usePlaylistBulkDeletePlaylists(
  refreshPlaylists: () => Promise<void>,
  selectedId: number | null,
  setSelectedId: (id: number | null) => void,
  localSelectedId: string | null,
  setLocalSelectedId: (id: string | null) => void,
  exitPlaylistSelectMode: () => void,
): { busy: boolean; run: (keys: string[]) => Promise<void> } {
  const [busy, setBusy] = useState(false)

  const run = useCallback(async (keys: string[]) => {
    if (!keys.length) return
    const apiIds = keys.filter(k => k.startsWith('api:')).map(k => Number(k.slice(4)))
    const localIds = keys.filter(k => k.startsWith('local:')).map(k => k.slice(6))
    const shared = useStore.getState().playlists.filter(p => apiIds.includes(p.id) && !userApi.ownsPlaylist(p)).length
    if (!(await sureToDeleteMany(apiIds.length + localIds.length, apiIds.length, shared))) return
    setBusy(true)
    try {
      // Someone else's collaborative playlist in the selection is left, not deleted.
      const myId = useStore.getState().account?.id
      const results = await Promise.all(apiIds.map(id => userApi.deleteOrLeavePlaylist(id, myId).then(() => true, () => false)))
      const failed = results.filter(ok => !ok).length
      if (failed > 0) showAppToast(failed === 1 && apiIds.length === 1 ? "Couldn't delete the playlist" : `Couldn't delete ${failed} of ${apiIds.length} playlists`)
    } finally {
      deleteDevicePlaylists(localIds)
      if (selectedId != null && apiIds.includes(selectedId)) setSelectedId(null)
      if (localSelectedId != null && localIds.includes(localSelectedId)) setLocalSelectedId(null)
      await refreshPlaylists()
      setBusy(false)
      exitPlaylistSelectMode()
    }
  }, [refreshPlaylists, selectedId, setSelectedId, localSelectedId, setLocalSelectedId, exitPlaylistSelectMode])

  return { busy, run }
}

export function usePlaylistBulkAddPlaylistsTo(
  refreshPlaylists: () => Promise<void>,
  localPlaylists: LocalPlaylist[],
  addToLocalPlaylist: (targetId: string, trackId: string) => void,
  exitPlaylistSelectMode: () => void,
  onDone?: () => void,
): { busy: boolean; run: (keys: string[], target: { kind: 'api'; id: number } | { kind: 'local'; id: string }) => Promise<void> } {
  const [busy, setBusy] = useState(false)

  const run = useCallback(async (keys: string[], target: { kind: 'api'; id: number } | { kind: 'local'; id: string }) => {
    setBusy(true)
    try {
      if (target.kind === 'api') {
        const srcIds = keys.filter(k => k.startsWith('api:')).map(k => Number(k.slice(4))).filter(id => id !== target.id)
        for (const srcId of srcIds) await addPlaylistInBackground(srcId, target.id)
      } else {
        const srcIds = keys.filter(k => k.startsWith('local:')).map(k => k.slice(6)).filter(id => id !== target.id)
        const targetPl = localPlaylists.find(p => p.id === target.id)
        const existing = new Set(targetPl?.trackIds ?? [])
        for (const srcId of srcIds) {
          const src = localPlaylists.find(p => p.id === srcId)
          if (!src) continue
          src.trackIds.filter(id => !existing.has(id)).forEach(id => { existing.add(id); addToLocalPlaylist(target.id, id) })
        }
      }
    } finally {
      setBusy(false)
      onDone?.()
      exitPlaylistSelectMode()
    }
  }, [refreshPlaylists, localPlaylists, addToLocalPlaylist, exitPlaylistSelectMode, onDone])

  return { busy, run }
}
