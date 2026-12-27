// Autoplay: once the queue is about to run out, similar songs go in after it
// (lib/mixes.ts picks them), so the music doesn't stop. A switch at the end of
// the queue; off until it's turned on. Main window only.
import type { Track } from '../types'
import { usePartyStore } from '../store/partyStore'
import { useStore } from '../store/useStore'
import { endOfOwnSongs, isAutoQueued, justRanOut, markAutoQueued } from './autoQueued'
import { automatically } from './playerIntent'
import { useRemotePlayback } from './remotePlayback'

/** Songs left in the queue when more come in, and how many. */
const LEFT = 2
const MORE = 10
let busy = false
/** After nothing could be picked, the same end of the queue isn't tried again. */
let gaveUpOn: Track[] | null = null

/** Repeat, the Tracker's endless shuffle, 999 FM and a queue still loading never run out. */
function runsOut(): boolean {
  const s = useStore.getState()
  if (!s.autoplaySimilar || !s.currentTrack || s.radioMode || s.radioFmActive || s.repeat !== 'none') return false
  if (s.queueIndex < 0 || s.queueLoadingMore || s.queueFilter?.hasMore) return false
  if (s.queue.length - 1 - s.queueIndex > LEFT) return false
  // Another device plays this queue, and does this itself. In a party it's the host's.
  if (useRemotePlayback.getState().on) return false
  const { party, me } = usePartyStore.getState()
  return !party || party.hostId === me?.id
}

async function fill(): Promise<void> {
  const { queue } = useStore.getState()
  if (busy || queue === gaveUpOn || !runsOut()) return
  busy = true
  const on = useStore.getState().currentTrack?.id
  let more: Track[] = []
  let failed = false
  try {
    // By the listener's own songs, so it doesn't wander off; the last one says where it goes on.
    const own = queue.filter((t) => !isAutoQueued(t)).slice(-3)
    const seeds = [...new Set([...(own.length ? own : queue.slice(-3)), queue[queue.length - 1]])]
    const { mixAfter } = await import('./mixes')
    more = await mixAfter(seeds, MORE, queue.slice(-200))
  } catch { failed = true } // offline, or the catalogue didn't load: tried again with the next song
  busy = false
  const s = useStore.getState()
  if (!runsOut()) return
  // The queue changed while they were picked: once more, for the new one.
  if (s.queue !== queue) { void fill(); return }
  if (!more.length) { if (!failed) gaveUpOn = queue; return }
  markAutoQueued(more)
  automatically('ended', () => {
    useStore.setState({ queue: [...s.queue, ...more], queueOriginal: s.queueOriginal ? [...s.queueOriginal, ...more] : null })
    if (justRanOut() && !s.isPlaying && s.currentTrack?.id === on) useStore.getState().nextTrack()
  })
}

/** Switched off: what it added comes back out, unless it's playing. */
function takeOut(): void {
  const { queue, queueIndex, queueOriginal } = useStore.getState()
  const end = endOfOwnSongs(queue, queueIndex + 1)
  if (end === queue.length) return
  const gone = new Set(queue.slice(end))
  useStore.setState({ queue: queue.slice(0, end), queueOriginal: queueOriginal?.filter((t) => !gone.has(t)) ?? null })
}

export function startAutoplay(): () => void {
  gaveUpOn = null
  const stop = useStore.subscribe((s, was) => {
    if (was.autoplaySimilar && !s.autoplaySimilar) { takeOut(); return }
    if (s.queue === was.queue && s.queueIndex === was.queueIndex && s.repeat === was.repeat
      && s.currentTrack === was.currentTrack && s.queueLoadingMore === was.queueLoadingMore
      && s.radioFmActive === was.radioFmActive && s.autoplaySimilar === was.autoplaySimilar) return
    // After whatever is changing the queue has finished with it.
    queueMicrotask(() => { void fill() })
  })
  void fill()
  return stop
}
