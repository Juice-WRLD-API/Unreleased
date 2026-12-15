import { create } from 'zustand'
import { ls } from '../lib/persist'
import { normalizeMode, EDGE_PREFIX, type Boost, type Quality } from '../lib/viz'
import { LOOKS } from '../desktop/light/looks'
import { useStore } from './useStore'
import type { MusicVideoChoice } from '../lib/musicVideos'

// Fullscreen visualizer preferences. Kept on this device rather than synced to
// the account: quality in particular is a per-GPU choice that shouldn't follow
// someone from a desktop to a laptop.
//
// Whether lyrics show in fullscreen is deliberately NOT stored here: it's the
// app's own lyrics toggle (the store's lyricsOverride and its "Toggle lyrics"
// hotkey). A second, fullscreen-only switch could disagree with it - lyrics
// hidden by one while the other says they're on, so the key appears dead.

export type VizCycle = 'off' | 'track' | 'album'

const QUALITIES: readonly Quality[] = ['low', 'medium', 'high', 'ultra']
const BOOSTS: readonly Boost[] = ['off', 'auto', '2', '4', '8']
const CYCLES: readonly VizCycle[] = ['off', 'track', 'album']
const VIDEO_CHOICES: readonly MusicVideoChoice[] = ['off', 'music', 'all']

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback
}

const fmPlace = (v: unknown): { x: number; y: number } | null => {
  const p = v as { x?: unknown; y?: unknown } | null
  return p && typeof p.x === 'number' && typeof p.y === 'number' && Number.isFinite(p.x) && Number.isFinite(p.y)
    ? { x: Math.min(Math.max(p.x, 0), 1), y: Math.min(Math.max(p.y, 0), 1) }
    : null
}

const fmSize = (v: unknown): { w: number; h: number } | null => {
  const p = v as { w?: unknown; h?: unknown } | null
  return p && typeof p.w === 'number' && typeof p.h === 'number' && Number.isFinite(p.w) && Number.isFinite(p.h)
    ? { w: Math.round(p.w), h: Math.round(p.h) }
    : null
}

export interface WrldVideoNow {
  songPath: string
  videos: { path: string; label: string }[]
  active: string | null
  /** The administrators' default for the song: a video's path, '' for no video, null for none set. */
  serverDefault: string | null
}

const videoPicks = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {}
  if (v && typeof v === 'object') for (const [k, p] of Object.entries(v)) if (typeof p === 'string' && p) out[k] = p
  return out
}

const edgeLook = (id: unknown): string | null => (LOOKS.some((l) => l.id === id) ? (id as string) : null)

// An Edge light saved as the visualizer itself, from before it was a setting of its own: Off, with that light round it.
const savedId = ls.get<string>('vizMode') ?? 'aurora'
const savedEdge = savedId.startsWith(EDGE_PREFIX) ? edgeLook(savedId.slice(EDGE_PREFIX.length)) : null
if (savedEdge) {
  ls.set('vizMode', 'none')
  ls.set('vizEdgeOverlay', savedEdge)
}
const savedMode = savedEdge ? 'none' : normalizeMode(savedId)

interface VizState {
  /** The saved default visualizer. */
  vizMode: string
  /** What's on screen now. Differs from vizMode after an auto-switch, which is
   *  deliberately not saved, so the chosen default survives a reload. */
  activeMode: string
  vizQuality: Quality
  vizUseArtwork: boolean
  vizBoost: Boost
  vizCycle: VizCycle
  /** Widgets layout: the desktop's player, playlist and clock stand in the tab instead of WRLD's own player and lyrics. */
  wrldWidgets: boolean
  /** The 999 FM card (voting, suggestions, chat) in the Widgets layout, while 999 FM is on. */
  wrldFm: boolean
  /** Where it was left: its center as a share of the tab's width and height; null for the default spot. */
  wrldFmPlace: { x: number; y: number } | null
  /** Its size in pixels as dragged from the corner (kept within the tab when drawn); null for the default size. */
  wrldFmSize: { w: number; h: number } | null
  /** Kept up without 999 FM on (it is always up while 999 FM is on): chat, up next and the station's votes without tuning in. */
  wrldFmOpen: boolean
  /** Folded down to its header. */
  wrldFmCollapsed: boolean
  /** Which side of it shows. */
  wrldFmTab: 'radio' | 'chat'
  /** A sound for new chat lines from others and for a vote starting, while the card is up. Off by default. */
  wrldFmSound: boolean
  /** The listening party card in WRLD (WrldPartyWidget): up while in a party, or opened from WRLD's toolbar. */
  wrldParty: boolean
  /** Where it was left (center as a share of the tab); null for the default spot. */
  wrldPartyPlace: { x: number; y: number } | null
  /** Its size as dragged from the corner; null for the default size. */
  wrldPartySize: { w: number; h: number } | null
  /** Kept up outside a party, to start or join one. */
  wrldPartyOpen: boolean
  /** Folded down to its header. */
  wrldPartyCollapsed: boolean
  /** The comments card in WRLD (WrldCommentsWidget): the playing song's comments, opened from WRLD's toolbar. */
  wrldComments: boolean
  /** Where it was left (center as a share of the tab); null for the default spot. */
  wrldCommentsPlace: { x: number; y: number } | null
  /** Its size as dragged from the corner; null for the default size. */
  wrldCommentsSize: { w: number; h: number } | null
  /** Up in WRLD. */
  wrldCommentsOpen: boolean
  /** The Edge light (its look's id) drawn round the edges: over the visualizer, or on its own with it Off; null for none. */
  vizEdgeOverlay: string | null
  /** How many pickers are open over the page (not saved). WRLD's visualizer and Edge light keep moving under them
   *  at a lower frame rate, so they don't fight the picker's own screens for the GPU. */
  vizCovered: number
  /** The song's official video in place of the visualizer, when the archive has one: off, music videos (a
   *  visualizer for a song with none), or lyric videos too. */
  wrldVideos: MusicVideoChoice
  /** A video is up and the visualizer stopped under it (not saved). */
  wrldVideoShown: boolean
  /** The video picked for a song (by its file path): a video's path, or 'none' for the visualizer. A song with no pick
   *  gets the best video that lines up. */
  wrldVideoPicks: Record<string, string>
  /** The playing song's videos as WRLD found them, for the pickers (not saved). `active` is the one on screen. */
  wrldVideoNow: WrldVideoNow | null
  /** Footage of Juice that administrators picked, at random, while the song has no video of its own. */
  wrldFootage: boolean

  selectMode: (id: string, persist: boolean) => void
  setVizQuality: (q: Quality) => void
  setVizUseArtwork: (on: boolean) => void
  setVizBoost: (b: Boost) => void
  setVizCycle: (c: VizCycle) => void
  setWrldWidgets: (on: boolean) => void
  setWrldFm: (on: boolean) => void
  setWrldFmPlace: (place: { x: number; y: number } | null) => void
  setWrldFmSize: (size: { w: number; h: number } | null) => void
  setWrldFmOpen: (on: boolean) => void
  setWrldFmCollapsed: (on: boolean) => void
  setWrldFmTab: (tab: 'radio' | 'chat') => void
  setWrldFmSound: (on: boolean) => void
  setWrldParty: (on: boolean) => void
  setWrldPartyPlace: (place: { x: number; y: number } | null) => void
  setWrldPartySize: (size: { w: number; h: number } | null) => void
  setWrldPartyOpen: (on: boolean) => void
  setWrldPartyCollapsed: (on: boolean) => void
  setWrldComments: (on: boolean) => void
  setWrldCommentsPlace: (place: { x: number; y: number } | null) => void
  setWrldCommentsSize: (size: { w: number; h: number } | null) => void
  setWrldCommentsOpen: (on: boolean) => void
  setVizEdgeOverlay: (look: string | null) => void
  /** A picker opened (true) or closed (false). */
  coverViz: (on: boolean) => void
  setWrldVideos: (choice: MusicVideoChoice) => void
  setWrldFootage: (on: boolean) => void
  setWrldVideoShown: (on: boolean) => void
  /** null: back to automatic. */
  setWrldVideoPick: (songPath: string, pick: string | null) => void
  setWrldVideoNow: (now: WrldVideoNow | null) => void
}

export const useVizStore = create<VizState>((set) => ({
  vizMode: savedMode,
  activeMode: savedMode,
  vizQuality: pick(ls.get('vizQuality'), QUALITIES, 'medium'),
  vizUseArtwork: ls.get<boolean>('vizUseArtwork') ?? true,
  vizBoost: pick(ls.get('vizBoost'), BOOSTS, 'off'),
  vizCycle: pick(ls.get('vizCycle'), CYCLES, 'off'),
  // The default. Someone who had the retired visualizer-only layout gets the widgets, where hiding all three is the same.
  wrldWidgets: ls.get<boolean>('immMinimal') ? true : (ls.get<boolean>('wrldWidgets') ?? true),
  vizEdgeOverlay: edgeLook(ls.get('vizEdgeOverlay')),
  wrldFm: ls.get<boolean>('wrldFm') ?? true,
  wrldFmPlace: fmPlace(ls.get('wrldFmPlace')),
  wrldFmSize: fmSize(ls.get('wrldFmSize')),
  wrldFmOpen: ls.get<boolean>('wrldFmOpen') ?? false,
  wrldFmCollapsed: ls.get<boolean>('wrldFmCollapsed') ?? false,
  wrldFmTab: ls.get('wrldFmTab') === 'chat' ? 'chat' : 'radio',
  wrldFmSound: ls.get<boolean>('wrldFmSound') === true,
  wrldParty: ls.get<boolean>('wrldParty') ?? true,
  wrldPartyPlace: fmPlace(ls.get('wrldPartyPlace')),
  wrldPartySize: fmSize(ls.get('wrldPartySize')),
  wrldPartyOpen: ls.get<boolean>('wrldPartyOpen') ?? false,
  wrldPartyCollapsed: ls.get<boolean>('wrldPartyCollapsed') ?? false,
  wrldComments: ls.get<boolean>('wrldComments') ?? true,
  wrldCommentsPlace: fmPlace(ls.get('wrldCommentsPlace')),
  wrldCommentsSize: fmSize(ls.get('wrldCommentsSize')),
  wrldCommentsOpen: ls.get<boolean>('wrldCommentsOpen') ?? false,
  vizCovered: 0,
  wrldVideos: pick(ls.get('wrldVideos'), VIDEO_CHOICES, 'music'),
  wrldVideoShown: false,
  wrldVideoPicks: videoPicks(ls.get('wrldVideoPicks')),
  wrldVideoNow: null,
  wrldFootage: ls.get<boolean>('wrldFootage') === true,

  selectMode: (id, persist) => {
    const mode = normalizeMode(id)
    if (persist) {
      set({ activeMode: mode, vizMode: mode })
      ls.set('vizMode', mode)
    } else {
      set({ activeMode: mode })
    }
  },
  setVizQuality: (vizQuality) => { set({ vizQuality }); ls.set('vizQuality', vizQuality) },
  setVizUseArtwork: (vizUseArtwork) => { set({ vizUseArtwork }); ls.set('vizUseArtwork', vizUseArtwork) },
  setVizBoost: (vizBoost) => { set({ vizBoost }); ls.set('vizBoost', vizBoost) },
  setVizCycle: (vizCycle) => { set({ vizCycle }); ls.set('vizCycle', vizCycle) },
  setWrldWidgets: (wrldWidgets) => {
    set({ wrldWidgets })
    ls.set('wrldWidgets', wrldWidgets)
    ls.set('immMinimal', false)
  },
  setWrldFm: (wrldFm) => { set({ wrldFm }); ls.set('wrldFm', wrldFm) },
  setWrldFmPlace: (place) => { const wrldFmPlace = fmPlace(place); set({ wrldFmPlace }); ls.set('wrldFmPlace', wrldFmPlace) },
  setWrldFmSize: (size) => { const wrldFmSize = fmSize(size); set({ wrldFmSize }); ls.set('wrldFmSize', wrldFmSize) },
  setWrldFmOpen: (wrldFmOpen) => { set({ wrldFmOpen }); ls.set('wrldFmOpen', wrldFmOpen) },
  setWrldFmCollapsed: (wrldFmCollapsed) => { set({ wrldFmCollapsed }); ls.set('wrldFmCollapsed', wrldFmCollapsed) },
  setWrldFmTab: (wrldFmTab) => { set({ wrldFmTab }); ls.set('wrldFmTab', wrldFmTab) },
  setWrldFmSound: (wrldFmSound) => { set({ wrldFmSound }); ls.set('wrldFmSound', wrldFmSound) },
  setWrldParty: (wrldParty) => { set({ wrldParty }); ls.set('wrldParty', wrldParty) },
  setWrldPartyPlace: (place) => { const wrldPartyPlace = fmPlace(place); set({ wrldPartyPlace }); ls.set('wrldPartyPlace', wrldPartyPlace) },
  setWrldPartySize: (size) => { const wrldPartySize = fmSize(size); set({ wrldPartySize }); ls.set('wrldPartySize', wrldPartySize) },
  setWrldPartyOpen: (wrldPartyOpen) => { set({ wrldPartyOpen }); ls.set('wrldPartyOpen', wrldPartyOpen) },
  setWrldPartyCollapsed: (wrldPartyCollapsed) => { set({ wrldPartyCollapsed }); ls.set('wrldPartyCollapsed', wrldPartyCollapsed) },
  setWrldComments: (wrldComments) => { set({ wrldComments }); ls.set('wrldComments', wrldComments) },
  setWrldCommentsPlace: (place) => { const wrldCommentsPlace = fmPlace(place); set({ wrldCommentsPlace }); ls.set('wrldCommentsPlace', wrldCommentsPlace) },
  setWrldCommentsSize: (size) => { const wrldCommentsSize = fmSize(size); set({ wrldCommentsSize }); ls.set('wrldCommentsSize', wrldCommentsSize) },
  setWrldCommentsOpen: (wrldCommentsOpen) => { set({ wrldCommentsOpen }); ls.set('wrldCommentsOpen', wrldCommentsOpen) },
  // A light picked for WRLD is the screen light's look too: there's one look, the screen light's (Settings > Desktop).
  setVizEdgeOverlay: (look) => {
    const vizEdgeOverlay = edgeLook(look)
    set({ vizEdgeOverlay })
    ls.set('vizEdgeOverlay', vizEdgeOverlay)
    if (vizEdgeOverlay) useStore.getState().setDesktop({ light: { look: vizEdgeOverlay } })
  },
  coverViz: (on) => set((s) => ({ vizCovered: Math.max(0, s.vizCovered + (on ? 1 : -1)) })),
  setWrldVideos: (wrldVideos) => { set({ wrldVideos }); ls.set('wrldVideos', wrldVideos) },
  setWrldFootage: (wrldFootage) => { set({ wrldFootage }); ls.set('wrldFootage', wrldFootage) },
  setWrldVideoShown: (wrldVideoShown) => set({ wrldVideoShown }),
  setWrldVideoPick: (songPath, pick) => set((s) => {
    const wrldVideoPicks = { ...s.wrldVideoPicks }
    if (pick) wrldVideoPicks[songPath] = pick
    else delete wrldVideoPicks[songPath]
    ls.set('wrldVideoPicks', wrldVideoPicks)
    return { wrldVideoPicks }
  }),
  setWrldVideoNow: (wrldVideoNow) => set({ wrldVideoNow }),
}))

// Settings usually runs in a pop-out window with its own copy of this store. What it saves arrives here as a storage
// event, so WRLD follows at once instead of after a restart. Straight into the state: the setters would save again.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.storageArea !== localStorage || !e.key?.startsWith('unreleased:')) return
    let value: unknown = null
    try { value = e.newValue ? JSON.parse(e.newValue) : null } catch { return }
    switch (e.key.slice('unreleased:'.length)) {
      case 'vizMode': {
        const mode = normalizeMode(typeof value === 'string' ? value : 'aurora')
        useVizStore.setState({ vizMode: mode, activeMode: mode })
        break
      }
      case 'vizQuality': useVizStore.setState({ vizQuality: pick(value, QUALITIES, 'medium') }); break
      case 'vizUseArtwork': useVizStore.setState({ vizUseArtwork: value !== false }); break
      case 'vizBoost': useVizStore.setState({ vizBoost: pick(value, BOOSTS, 'off') }); break
      case 'vizCycle': useVizStore.setState({ vizCycle: pick(value, CYCLES, 'off') }); break
      case 'wrldWidgets': useVizStore.setState({ wrldWidgets: value !== false }); break
      case 'vizEdgeOverlay': useVizStore.setState({ vizEdgeOverlay: edgeLook(value) }); break
      case 'wrldFm': useVizStore.setState({ wrldFm: value !== false }); break
      case 'wrldFmPlace': useVizStore.setState({ wrldFmPlace: fmPlace(value) }); break
      case 'wrldFmSize': useVizStore.setState({ wrldFmSize: fmSize(value) }); break
      case 'wrldFmCollapsed': useVizStore.setState({ wrldFmCollapsed: value === true }); break
      case 'wrldFmTab': useVizStore.setState({ wrldFmTab: value === 'chat' ? 'chat' : 'radio' }); break
      case 'wrldFmSound': useVizStore.setState({ wrldFmSound: value === true }); break
      case 'wrldParty': useVizStore.setState({ wrldParty: value !== false }); break
      case 'wrldPartyPlace': useVizStore.setState({ wrldPartyPlace: fmPlace(value) }); break
      case 'wrldPartySize': useVizStore.setState({ wrldPartySize: fmSize(value) }); break
      case 'wrldPartyOpen': useVizStore.setState({ wrldPartyOpen: value === true }); break
      case 'wrldPartyCollapsed': useVizStore.setState({ wrldPartyCollapsed: value === true }); break
      case 'wrldComments': useVizStore.setState({ wrldComments: value !== false }); break
      case 'wrldCommentsPlace': useVizStore.setState({ wrldCommentsPlace: fmPlace(value) }); break
      case 'wrldCommentsSize': useVizStore.setState({ wrldCommentsSize: fmSize(value) }); break
      case 'wrldCommentsOpen': useVizStore.setState({ wrldCommentsOpen: value === true }); break
      case 'wrldVideos': useVizStore.setState({ wrldVideos: pick(value, VIDEO_CHOICES, 'music') }); break
      case 'wrldVideoPicks': useVizStore.setState({ wrldVideoPicks: videoPicks(value) }); break
      case 'wrldFootage': useVizStore.setState({ wrldFootage: value === true }); break
    }
  })
}

// WRLD's Edge light draws the screen light's look; vizEdgeOverlay only says whether it's on. Read through these, not
// vizEdgeOverlay itself, which can hold an older pick (or one made in a popped-out Settings window, where the look
// changed but this window's vizEdgeOverlay didn't).

/** The look WRLD's Edge light draws, or null while it's off. */
export function wrldEdgeLook(): string | null {
  return useVizStore.getState().vizEdgeOverlay !== null ? useStore.getState().desktop.light.look : null
}

export function useWrldEdgeLook(): string | null {
  const on = useVizStore((s) => s.vizEdgeOverlay !== null)
  const look = useStore((s) => s.desktop.light.look)
  return on ? look : null
}
