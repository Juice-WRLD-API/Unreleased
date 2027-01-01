import { createElement, type ReactNode } from 'react'
import { AtSign, Blend, Bookmark, BookOpenText, CalendarRange, CircleHelp, Clapperboard, Disc3, Heart, Library as LibraryIcon, ListMusic, Mic2, Palette, PartyPopper, Settings as SettingsIcon, Signal, User, Zap } from 'lucide-react'
import { useStore } from '../store/useStore'
import { openPartyDialog } from '../store/partyStore'
import { useLibraryTools } from '../store/libraryToolsStore'
import type { ViewType } from '../types'
import { NAV_ITEMS, orderedNavItems } from './navItems'
import { gameIcon } from './gameIcons'
import { HOTKEY_ACTIONS, comboTokens, effectiveBinding, runHotkeyAction } from './hotkeys'
import { SETTINGS_SEARCH_INDEX } from './settingsIndex'
import { allSkins } from './skins'
import { openPerson } from './peopleNav'
import { openSongPage } from './songPage'
import { openMix } from './openMix'
import { showAppToast } from './appToast'
import { fold } from './quickSearch'
import { eraFullName, listEras } from './eras'
import { fieldToken, openSavedSearch, openTrackerSearch } from './trackerNav'
import { filterWords } from './savedSearches'
import { useSavedSearches } from '../store/savedSearchesStore'
import { hasChatAccess } from './chatAccess'
import { showStaffProfile, type AccountUser } from './userApi'

// What quick open can reach besides songs, albums, playlists and people, and
// how each kind of row opens. A row is named by a short reference ("song:123",
// "view:charts"), which is also what the recent list keeps.

export interface QuickItem {
  ref: string
  title: string
  sub?: string
  /** An icon for pages, settings and commands; songs and the rest have covers. */
  icon?: ReactNode
  image?: string
  /** The shortcut that does the same, as key labels. */
  keys?: string[]
  /** Folded names to search by, the shown one first. */
  names: string[]
}

const icon = (Icon: typeof User): ReactNode => createElement(Icon, { size: 16 })
const electron = (): boolean => !!(window as unknown as { electron?: unknown }).electron

// Pages that aren't in the menu's own list, and other words people know a page by.
const MORE_PAGES: { view: ViewType; label: string; icon: ReactNode }[] = [
  { view: 'albums', label: 'Albums', icon: icon(Disc3) },
  { view: 'liked', label: 'Liked songs', icon: icon(Heart) },
  { view: 'heardle', label: 'Heardle', icon: icon(gameIcon('heardle')) },
  { view: 'wordle', label: 'Wordle', icon: icon(gameIcon('wordle')) },
  { view: 'hilo', label: 'HiLo', icon: icon(gameIcon('hilo')) },
  { view: 'leakedfirst', label: 'Leaked First', icon: icon(gameIcon('leakedfirst')) },
  { view: 'beatcredit', label: 'Beat Credit', icon: icon(gameIcon('beatcredit')) },
  { view: 'buyin', label: 'Buy-In', icon: icon(gameIcon('buyin')) },
  { view: 'tierlist', label: 'Tier List', icon: icon(gameIcon('tierlist')) },
  { view: 'status', label: 'Service status', icon: icon(Signal) },
  { view: 'docs', label: 'API docs', icon: icon(BookOpenText) },
]
const ALSO: Partial<Record<ViewType, string[]>> = {
  'api-tracker': ['tracker', 'songs', 'discography'],
  wrld: ['now playing full screen', 'visualizer'],
  stats: ['stats', 'listening dna', 'year in review'],
  community: ['community', 'edits', 'proposals'],
  studio: ['session maker', 'session editor', 'remaster'],
  snippets: ['footage', 'videos'],
  covers: ['cover art', 'gallery'],
  socials: ['instagram', 'youtube', 'soundcloud'],
  groupbuys: ['gb'],
  status: ['downtime', 'is it down'],
  library: ['local files'],
}
const PAGE_KEYS: Partial<Record<ViewType, string>> = {
  'api-tracker': 'view-tracker', playlists: 'view-playlists', library: 'view-library', wrld: 'view-wrld', terminal: 'open-terminal',
}

const keysOf = (action: string | undefined): string[] | undefined => {
  const keys = action ? comboTokens(effectiveBinding(action, useStore.getState().hotkeyBindings)) : []
  return keys.length ? keys : undefined
}

export function quickPages(account: AccountUser | null): QuickItem[] {
  const listed = orderedNavItems(NAV_ITEMS.map((i) => i.view), hasChatAccess(account), showStaffProfile(account))
    .filter((i) => !i.electronOnly || electron())
    // The menu's Games goes by Heardle's id; here it's the page with all of them.
    .map((i) => (i.view === 'heardle' ? { ...i, view: 'games' as ViewType } : i))
  return [...listed, ...MORE_PAGES].map((p) => ({
    ref: `view:${p.view}`, title: p.label, icon: p.icon, keys: keysOf(PAGE_KEYS[p.view]),
    names: [p.label, ...(ALSO[p.view] ?? [])].map(fold),
  }))
}

const SETTINGS_PAGES: Record<string, string> = {
  account: 'Account', general: 'General', appearance: 'Appearance', navigation: 'Navigation', playback: 'Playback', lyrics: 'Lyrics',
  connections: 'Connections', desktop: 'Desktop', shortcuts: 'Shortcuts', library: 'Library', plugins: 'Plug-ins', app: 'App',
  developer: 'Developer', about: 'About',
}

export function quickSettings(developerMode: boolean): QuickItem[] {
  const rows = SETTINGS_SEARCH_INDEX.filter((r) => (!r.electronOnly || electron()) && (!r.devOnly || developerMode) && !r.pluginsOnly && (!(r.liteOnly || r.windowsOnly) || navigator.userAgent.includes('Windows')))
  // The pages themselves, those with something on them here.
  const pages = [...new Set(rows.map((r) => r.tab))].map((tab) => {
    const label = SETTINGS_PAGES[tab] ?? tab
    return { ref: `setting:${tab}:`, title: label, sub: 'Settings', icon: icon(SettingsIcon), names: [label, `${label} settings`, `settings ${label}`].map(fold) }
  })
  return [...pages, ...rows.filter((r) => r.label !== SETTINGS_PAGES[r.tab]).map((r) => ({
      ref: `setting:${r.tab}:${r.label}`, title: r.label, sub: `Settings · ${SETTINGS_PAGES[r.tab] ?? r.tab}`, icon: icon(SettingsIcon),
      names: [r.label, r.sub ?? ''].map(fold).filter(Boolean),
    }))]
}

/** An era opens Discography on that era's songs. */
export function quickEras(): QuickItem[] {
  return listEras().map((e) => {
    const full = eraFullName(e.name)
    return {
      ref: `era:${e.name}`, title: full ?? e.name, sub: [full && full !== e.name ? e.name : null, e.time_frame].filter(Boolean).join(' · ') || 'Era',
      icon: icon(CalendarRange), names: [full, e.name].filter((n): n is string => !!n).map(fold),
    }
  })
}

/** Discography searches kept under a name. */
export const quickSearches = (): QuickItem[] => useSavedSearches.getState().list.map((s) => ({
  ref: `search:${s.id}`, title: s.name, sub: [s.query, ...filterWords(s)].filter(Boolean).join(' · '), icon: icon(Bookmark), names: [s.name, s.query].filter(Boolean).map(fold),
}))

// Dialogs that have no shortcut of their own.
const DIALOGS: { id: string; label: string; also?: string[]; icon: ReactNode; electronOnly?: true; run: () => void }[] = [
  { id: 'party', label: 'Listening party', also: ['listen together', 'jam'], icon: icon(PartyPopper), run: () => openPartyDialog() },
  { id: 'identify', label: 'Identify a song', also: ['shazam', 'recognize'], icon: icon(Mic2), run: () => useStore.getState().setShowRecognition(true) },
  { id: 'spotify', label: 'Import a Spotify playlist', icon: icon(ListMusic), run: () => useLibraryTools.getState().openTools('spotify') },
  { id: 'backup', label: 'Back up your library', also: ['export library'], icon: icon(LibraryIcon), run: () => useLibraryTools.getState().openTools('backup') },
  { id: 'mix', label: 'Start a mix from this song', also: ['song radio', 'similar songs', 'autoplay'], icon: icon(Blend), run: () => {
    const { currentTrack } = useStore.getState()
    if (currentTrack) openMix(currentTrack)
    else showAppToast('Play a song first, then start a mix from it', { tone: 'info' })
  } },
  { id: 'clip', label: 'Make a lyric clip', also: ['share lyrics as a video', 'lyric video', 'tiktok', 'reel', 'short'], icon: icon(Clapperboard), electronOnly: true, run: () => { void import('./lyricClip').then((m) => m.openClipOfPlaying()) } },
  { id: 'lyrics', label: 'Synced lyrics tool', also: ['time lyrics', 'sync lyrics'], icon: icon(AtSign), run: () => useStore.getState().openLyricsGen() },
  { id: 'faq', label: 'Help and FAQ', icon: icon(CircleHelp), run: () => useStore.getState().openSettings('about') },
]

/** Everything that does something rather than opening a page: the shortcut
 *  actions, the dialogs above and the themes. */
export function quickCommands(): QuickItem[] {
  const desktop = electron()
  const actions = HOTKEY_ACTIONS
    .filter((a) => !/^(seek-\d|view-|quick-open|open-terminal|edit-song|song-info)/.test(a.id) && (!a.electronOnly || desktop) && !a.devModeOnly)
    .map((a) => ({ ref: `do:${a.id}`, title: a.label, icon: icon(Zap), keys: keysOf(a.id),
      // "mini player" means "Open mini player", "queue" "Toggle queue panel".
      names: [a.label, a.label.replace(/^(Open|Toggle|Show) (the )?/, '').replace(/ panel$/, '')].map(fold) }))
  const dialogs = DIALOGS.filter((d) => !d.electronOnly || desktop).map((d) => ({ ref: `open:${d.id}`, title: d.label, icon: d.icon, names: [d.label, ...(d.also ?? [])].map(fold) }))
  const themes = allSkins().map((s) => ({
    ref: `theme:${s.id}`, title: `Theme: ${s.name}`, icon: icon(Palette), names: [`theme ${s.name}`, s.name, `skin ${s.name}`].map(fold),
  }))
  return [...actions, ...dialogs, ...themes]
}

/** Opens a row by its reference. False when it leads nowhere any more (a
 *  playlist deleted since it was last opened, say). */
export function openQuickRef(ref: string): boolean {
  const cut = ref.indexOf(':')
  const kind = ref.slice(0, cut)
  const id = ref.slice(cut + 1)
  const s = useStore.getState()
  switch (kind) {
    case 'song': openSongPage(Number(id)); return true
    case 'person': openPerson(id); return true
    case 'album':
      // The id first, or Back from the album stops on the grid (AGENTS.md, Albums).
      s.setAlbumsSelectedId(Number(id))
      s.setActiveView('albums')
      return true
    case 'playlist':
      if (!s.playlists.some((p) => p.id === Number(id))) return false
      s.setPlaylistsSelectedLocalId(null)
      s.setPlaylistsSelectedId(Number(id))
      s.setActiveView('playlists')
      return true
    case 'local':
      if (!s.localPlaylists.some((p) => p.id === id)) return false
      s.setPlaylistsSelectedId(null)
      s.setPlaylistsSelectedLocalId(id)
      s.setActiveView('playlists')
      return true
    case 'search': {
      const saved = useSavedSearches.getState().list.find((x) => x.id === id)
      if (saved) openSavedSearch(saved)
      return !!saved
    }
    case 'era': openTrackerSearch(fieldToken('era', id)); return true
    case 'view':
      if (id === 'editor-profile') s.openProfile()
      else s.setActiveView(id as ViewType)
      return true
    case 'setting': s.openSettings(id.slice(0, id.indexOf(':')) as Parameters<typeof s.openSettings>[0]); return true
    case 'do': runHotkeyAction(id); return true
    case 'open': DIALOGS.find((d) => d.id === id)?.run(); return true
    case 'theme': s.setTheme(id); return true
    default: return false
  }
}

// ─── Recent ──────────────────────────────────────────────────────────────────

const RECENT_KEY = 'unreleased:quickOpenRecent'
const RECENT_MAX = 8

/** What was opened from here last, newest first. Icons aren't kept, only the
 *  reference: pages, settings and commands are looked up again. */
export interface RecentRow { ref: string; title: string; sub?: string; image?: string }

export function quickRecent(): RecentRow[] {
  try {
    const rows = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as RecentRow[]
    return Array.isArray(rows) ? rows.filter((r) => typeof r?.ref === 'string' && typeof r.title === 'string') : []
  } catch { return [] }
}

export function rememberQuick({ ref, title, sub, image }: QuickItem): void {
  // An embedded cover is far too big to keep a copy of.
  const row: RecentRow = { ref, title, sub, image: image?.startsWith('data:') ? undefined : image }
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([row, ...quickRecent().filter((r) => r.ref !== ref)].slice(0, RECENT_MAX)))
  } catch { /* full or blocked: the list just doesn't grow */ }
}
