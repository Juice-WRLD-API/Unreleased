// A cover someone picked for a song can stop existing: moved to another folder in Files, or hosted
// on a site that's gone. Nothing drew in its place, so the song looked like it had no art at all.
// This watches for pictures that fail, checks the picked cover itself, follows one that was moved,
// and otherwise lets the song's own art show (isCoverGone in resolvePrefCoverUrl).

import { buildStreamUrl, resolvePrefCoverUrl, searchFiles } from './juicewrldApi'
import { lookupInBulk } from './bulkLookups'
import { coverKey, markCoverGone, movedCover, prefsByCover } from './goneCoverKeys'
import { useStore } from '../store/useStore'

const checked = new Set<string>()

type Verdict = 'there' | 'moved-or-deleted' | 'dead-site'

async function verdictOn(url: string): Promise<Verdict> {
  if (coverKey(url)?.startsWith('file:')) {
    const res = await fetch(url, { headers: { Range: 'bytes=0-1' }, cache: 'no-store' })
    void res.body?.cancel().catch(() => {})
    return res.status === 404 ? 'moved-or-deleted' : 'there'
  }
  // Another site: whether it loads is all a page can ask.
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve('there')
    img.onerror = () => resolve(navigator.onLine ? 'dead-site' : 'there')
    img.src = url
  })
}

async function checkCover(key: string, songIds: number[]): Promise<void> {
  const picked = useStore.getState().songPrefs[songIds[0]]?.cover_url
  const url = resolvePrefCoverUrl(picked)
  if (!picked || !url) return
  const verdict = await verdictOn(url)
  if (verdict === 'there') return
  // Only a file the server says isn't there is looked for. A site that doesn't answer may be back tomorrow.
  if (verdict === 'moved-or-deleted') {
    const { path, channel } = JSON.parse(key.slice('file:'.length)) as { path: string; channel: string }
    const name = path.slice(path.lastIndexOf('/') + 1)
    const found = await lookupInBulk(() => searchFiles(name.replace(/\.[^.]+$/, ''), channel ? { channel } : {})).catch(() => [])
    const moved = movedCover(path, found)
    if (moved) {
      const value = channel ? buildStreamUrl(moved, channel) : moved
      for (const id of songIds) {
        if (useStore.getState().songPrefs[id]?.cover_url === picked) useStore.getState()._writeSongPref(id, { cover_url: value })
      }
      return
    }
  }
  markCoverGone(picked)
  // A new map, so everything that draws from it draws again.
  useStore.setState((s) => ({ songPrefs: { ...s.songPrefs } }))
  for (const id of songIds) useStore.getState()._reapplySongPref(id)
}

/** Main window only. Returns the way to stop it. */
export function watchGoneCovers(): () => void {
  const onError = (e: Event): void => {
    const img = e.target
    if (!(img instanceof HTMLImageElement)) return
    const key = coverKey(img.currentSrc || img.src)
    if (!key || checked.has(key)) return
    const songIds = prefsByCover(useStore.getState().songPrefs, resolvePrefCoverUrl).get(key)
    if (!songIds) return
    checked.add(key)
    // Not now: try again the next time the picture fails.
    checkCover(key, songIds).catch(() => { checked.delete(key) })
  }
  // An image's error event doesn't bubble, but it can be caught on the way down.
  window.addEventListener('error', onError, true)
  return () => window.removeEventListener('error', onError, true)
}
