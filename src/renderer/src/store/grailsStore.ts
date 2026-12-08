import { create } from 'zustand'
import { fetchGrails, getMyGrails, onGrailsClaimed, setGrailLookups, setSongGrailed, type GrailSong } from '../lib/grailsApi'
import { showAppToast } from '../lib/appToast'
import { useStore } from './useStore'

// Which songs you grail and the counts last seen, shared by every trophy
// button, the Grails page and the terminal. Toggles are optimistic (AGENTS.md
// §8): the button flips at once and rolls back with a toast if the request
// fails. Each window has its own copy; a BroadcastChannel keeps them in step.

export type GrailsTab = 'top' | 'mine'

interface GrailsStore {
  /** Song ids you grail. Only trustworthy once `mineLoaded`. */
  grailed: Record<number, true>
  /** Last known count per song, from any response. */
  counts: Record<number, number>
  mine: GrailSong[]
  mineLoaded: boolean
  mineLoading: boolean
  /** The Grails page's tab; the Library tile opens it on 'mine'. */
  tab: GrailsTab
  setTab: (tab: GrailsTab) => void
  loadMine: (force?: boolean) => Promise<void>
  /** Every unsurfaced song's count, for the Tracker's `sort:grails`. */
  loadCounts: () => Promise<void>
  /** Remember counts and grailed flags from a ranking or song response. */
  note: (rows: { id: number; grail_count?: number; grailed?: boolean }[]) => void
  /** Resolves to the state it ended in (the old one after a rollback). */
  toggle: (songId: number, on?: boolean) => Promise<boolean>
}

interface SyncMessage { songId: number; grailed: boolean; count: number | null }

let channel: BroadcastChannel | null = null
try { channel = new BroadcastChannel('unreleased:grails') } catch {}

// Only the newest toggle per song may write the server's answer back.
const seq = new Map<number, number>()
let mineRun: Promise<void> | null = null
let countsRun: Promise<void> | null = null
let countsAt = 0
const COUNTS_TTL = 90_000

function withGrailed(map: Record<number, true>, songId: number, on: boolean): Record<number, true> {
  const next = { ...map }
  if (on) next[songId] = true
  else delete next[songId]
  return next
}

export const useGrailsStore = create<GrailsStore>((set, get) => ({
  grailed: {},
  counts: {},
  mine: [],
  mineLoaded: false,
  mineLoading: false,
  tab: 'top',
  setTab: (tab) => set({ tab }),

  loadMine: async (force = false) => {
    if (get().mineLoaded && !force) return
    if (mineRun) return mineRun
    set({ mineLoading: true })
    mineRun = (async () => {
      try {
        const { results } = await getMyGrails()
        const grailed: Record<number, true> = {}
        const counts = { ...get().counts }
        for (const s of results) { grailed[s.id] = true; counts[s.id] = s.grail_count }
        set({ mine: results, grailed, counts, mineLoaded: true })
      } catch {
        // Leave what we had; the next open tries again.
      } finally {
        set({ mineLoading: false })
        mineRun = null
      }
    })()
    return mineRun
  },

  loadCounts: async () => {
    if (Date.now() - countsAt < COUNTS_TTL) return
    if (countsRun) return countsRun
    countsRun = fetchGrails({ group: 'version', pageSize: 500 })
      .then((res) => { countsAt = Date.now(); get().note(res.results) })
      .catch(() => {})
      .finally(() => { countsRun = null })
    return countsRun
  },

  note: (rows) => {
    if (!rows.length) return
    const counts = { ...get().counts }
    let grailed = get().grailed
    for (const r of rows) {
      if (typeof r.grail_count === 'number') counts[r.id] = r.grail_count
      if (typeof r.grailed === 'boolean' && !seq.has(r.id)) grailed = withGrailed(grailed, r.id, r.grailed)
    }
    set({ counts, grailed })
  },

  toggle: async (songId, on) => {
    const prev = { grailed: !!get().grailed[songId], count: get().counts[songId] }
    const next = on ?? !prev.grailed
    if (next === prev.grailed) return next
    const mySeq = (seq.get(songId) ?? 0) + 1
    seq.set(songId, mySeq)
    const optimistic = typeof prev.count === 'number' ? Math.max(0, prev.count + (next ? 1 : -1)) : undefined
    set((s) => ({
      grailed: withGrailed(s.grailed, songId, next),
      counts: optimistic == null ? s.counts : { ...s.counts, [songId]: optimistic },
      mine: next ? s.mine : s.mine.filter((m) => m.id !== songId),
    }))
    try {
      const state = await setSongGrailed(songId, next)
      if (seq.get(songId) !== mySeq) return next
      seq.delete(songId)
      set((s) => ({
        grailed: withGrailed(s.grailed, songId, state.grailed),
        counts: { ...s.counts, [songId]: state.grail_count },
      }))
      channel?.postMessage({ songId, grailed: state.grailed, count: state.grail_count } satisfies SyncMessage)
      // A new grail needs its song row for the list; fetch it in the background.
      if (state.grailed && get().mineLoaded) void get().loadMine(true)
      return state.grailed
    } catch (err) {
      if (seq.get(songId) !== mySeq) return next
      seq.delete(songId)
      set((s) => ({
        grailed: withGrailed(s.grailed, songId, prev.grailed),
        counts: prev.count == null ? s.counts : { ...s.counts, [songId]: prev.count },
      }))
      if (!next && get().mineLoaded) void get().loadMine(true)
      const msg = err instanceof Error ? err.message : String(err)
      showAppToast(next ? `Couldn't grail that song: ${msg}` : `Couldn't remove that grail: ${msg}`)
      return prev.grailed
    }
  },
}))

channel?.addEventListener('message', (e: MessageEvent<SyncMessage>) => {
  const { songId, grailed, count } = e.data ?? ({} as SyncMessage)
  if (typeof songId !== 'number') return
  useGrailsStore.setState((s) => ({
    grailed: withGrailed(s.grailed, songId, grailed),
    counts: count == null ? s.counts : { ...s.counts, [songId]: count },
    mine: grailed ? s.mine : s.mine.filter((m) => m.id !== songId),
  }))
  if (grailed && useGrailsStore.getState().mineLoaded) void useGrailsStore.getState().loadMine(true)
})

function resetMine(): void {
  useGrailsStore.setState({ grailed: {}, mine: [], mineLoaded: false })
  void useGrailsStore.getState().loadMine(true)
}

// Signing in or out changes whose grails these are.
let lastAccountId = useStore.getState().account?.id ?? null
useStore.subscribe((s) => {
  const id = s.account?.id ?? null
  if (id === lastAccountId) return
  lastAccountId = id
  resetMine()
})
onGrailsClaimed(() => resetMine())

setGrailLookups({
  isGrailed: (id) => !!useGrailsStore.getState().grailed[id],
  countOf: (id) => useGrailsStore.getState().counts[id],
})
