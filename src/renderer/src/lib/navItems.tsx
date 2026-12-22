import { BarChart3, Bell, Disc3, Download, Gamepad2, HardDrive, Home, House, Info, Library, ListMusic, LogOut, MessagesSquare, Newspaper, SearchCode, Settings, Shield, SquareTerminal, Upload, User, AtSign, AudioWaveform, BookOpenText, ChartColumn, ChartPie, Contact, AudioLines, Handshake, Waypoints, TrendingUp, Clapperboard, Image as ImageIcon, HandCoins, Trophy, Users, UsersRound } from 'lucide-react'
import type { ReactNode } from 'react'
import logo from '../assets/logo.png'
import type { ViewType } from '../types'
import ChatNavIcon from '../components/chat/ChatNavIcon'
import { localLibraryAvailable } from './localLibrary'

// The primary nav destinations available to the desktop side menu (Sidebar).
// `view` doubles as the stable id persisted in the saved order/visibility -
// don't rename these. `electronOnly` items are hidden on the web build.
// `defaultHidden` items ship off - they're the extras the user can add to the
// menu from Settings. The mobile BottomNav uses its own curated set and is
// unaffected.
export interface NavItemDef {
  view: ViewType
  label: string
  icon: ReactNode
  electronOnly?: boolean
  /** Always lands in the mobile "More" sheet rather than a direct bar slot,
   *  regardless of how much room the bar has - for destinations Home already
   *  gives a shortcut to (or, for News, doesn't need one), so a bar slot
   *  would just crowd out more frequently used tabs. No effect on desktop. */
  mobileOverflow?: boolean
  defaultHidden?: boolean
  /** Can't be toggled off from Settings - always occupies a bar slot. */
  alwaysVisible?: boolean
  /** Only exists for managers/administrators - dropped from every list otherwise. */
  staffOnly?: boolean
  /** Only exists for accounts with a staff profile (showStaffProfile) - the
   *  personal Admin/Editor/Manager/Contributor page. Dropped otherwise. */
  staffProfile?: boolean
}

export const NAV_ITEMS: NavItemDef[] = [
  // Desktop-only - mobile reaches WRLD through the mini player, not this
  // list (see MOBILE_HIDDEN_VIEWS in useMobileNavTabs), same as it always
  // has.
  { view: 'wrld', label: 'WRLD', icon: <img src={logo} alt="WRLD" className="w-[24px] h-[24px] object-contain" /> },
  // The landing page on both shells, so it's pinned rather than optional -
  // hiding it would leave the app with no way back to where it opened.
  { view: 'home', label: 'Home', icon: <House size={18} />, alwaysVisible: true },
  { view: 'api-tracker', label: 'Discography', icon: <SearchCode size={18} /> },
  { view: 'api-files', label: 'Files', icon: <HardDrive size={18} /> },
  ...(localLibraryAvailable() ? [{ view: 'library' as const, label: 'Library', icon: <ListMusic size={18} /> }] : []),
  // `view` stays 'heardle' - it's the persisted id (and the /heardle route);
  // only the label is Games, so the tab can hold more than one game later.
  // Excluded from the mobile bar/More entirely (see useMobileNavTabs'
  // MOBILE_HIDDEN_VIEWS) - Home's Games section already covers it directly.
  { view: 'heardle', label: 'Games', icon: <Gamepad2 size={18} />, defaultHidden: true },
  { view: 'playlists', label: 'Playlists', icon: <ListMusic size={18} /> },
  // Mix studio-session takes, remaster unsurfaced songs. Computers only: it's a
  // timeline editor (MOBILE_HIDDEN_VIEWS in useMobileNavTabs).
  { view: 'studio', label: 'Studio', icon: <AudioWaveform size={18} />, defaultHidden: true },
  { view: 'chat', label: 'Chat', icon: <ChatNavIcon size={18} />, staffOnly: true },
  // Off by default, addable from Settings → Menu items - same as Liked/Docs
  // below. (No mobileOverflow: that flag forces a tab into the "More" sheet
  // even once the user has explicitly turned it on, which reads as "I
  // enabled this and it still isn't in the bar." Once shown, these behave
  // like any other optional tab - a direct bar slot, subject to the cap.)
  { view: 'stats', label: 'Wrapped', icon: <BarChart3 size={18} />, defaultHidden: true },
  { view: 'charts', label: 'Charts', icon: <TrendingUp size={18} />, defaultHidden: true },
  { view: 'news', label: 'News', icon: <Newspaper size={18} />, defaultHidden: true },
  // Extras - off by default, addable from Settings → Appearance → Menu items.
  { view: 'grails', label: 'Grails', icon: <Trophy size={18} />, defaultHidden: true },
  { view: 'groupbuys', label: 'Group buys', icon: <HandCoins size={18} />, defaultHidden: true },
  { view: 'lore', label: 'Juice Lore', icon: <BookOpenText size={18} />, defaultHidden: true },
  { view: 'socials', label: 'Official socials', icon: <AtSign size={18} />, defaultHidden: true },
  { view: 'people', label: 'People', icon: <Contact size={18} />, defaultHidden: true },
  { view: 'collabs', label: 'Collaborations', icon: <Handshake size={18} />, defaultHidden: true },
  { view: 'community-works', label: 'Community works', icon: <AudioLines size={18} />, defaultHidden: true },
  { view: 'catalogue-stats', label: 'Catalogue stats', icon: <ChartPie size={18} />, defaultHidden: true },
  { view: 'statistics', label: 'Statistics', icon: <ChartColumn size={18} />, defaultHidden: true },
  // The map needs room and a pointer: kept out of the phone nav
  // (MOBILE_HIDDEN_VIEWS), and a phone opening /web gets a note (SongWebView).
  { view: 'song-web', label: 'Song web', icon: <Waypoints size={18} />, defaultHidden: true },
  { view: 'community', label: 'Contribute', icon: <Users size={18} />, defaultHidden: true },
  { view: 'snippets', label: 'Snippets', icon: <Clapperboard size={18} />, defaultHidden: true },
  { view: 'covers', label: 'Covers', icon: <ImageIcon size={18} />, defaultHidden: true },
  // My proposals (the sidebar's profile entry, see openProfile), with the
  // review queues for trusted accounts. Off by default, addable from Settings →
  // Menu items; desktop only (mobile's bottom bar already carries the profile button).
  { view: 'editor-profile', label: 'My proposals', icon: <Shield size={18} />, defaultHidden: true, staffProfile: true },
  // Off by default, addable from Settings → Menu items.
  { view: 'terminal', label: 'Terminal', icon: <SquareTerminal size={18} />, defaultHidden: true },
]

export const DEFAULT_NAV_ORDER: ViewType[] = NAV_ITEMS.map((i) => i.view)

// ─── Side menu sections ──────────────────────────────────────────────────────
// The docked side menu (left/right, not the pill) shows every page, sorted
// into fixed sections, some pages folded into an expandable group. Its order
// is fixed; people can only hide rows (sideNavHidden in the store, separate
// from navVisibility, which still drives the top/bottom bar, the pill and the
// phone tab bar). A page added to NAV_ITEMS without a spot below lands in
// More, so nothing goes missing.
export type NavSectionId = 'main' | 'archive' | 'listen' | 'community' | 'more'
// A group id shares sideNavHidden and the `nav` command's names with the
// views, so it must never equal a view id ('community' is a page).
export type NavGroupId = 'discography' | 'community-group' | 'me'

export interface NavGroupDef {
  id: NavGroupId
  label: string
  icon: ReactNode
  /** A page the group hangs off: its row opens that page, and a chevron beside
   *  it folds the group's other pages out. Hiding the page leaves the rest as a
   *  plain group; hidden[group.id] isn't used for such a group. */
  page?: ViewType
}

export const NAV_GROUPS: NavGroupDef[] = [
  { id: 'discography', label: 'Discography', icon: <Disc3 size={18} />, page: 'api-tracker' },
  { id: 'community-group', label: 'Community', icon: <UsersRound size={18} /> },
  { id: 'me', label: 'Me', icon: <User size={18} /> },
]

const NAV_SECTIONS: { id: NavSectionId; label: string | null; rows: (ViewType | NavGroupId)[] }[] = [
  { id: 'main', label: null, rows: ['wrld', 'home'] },
  { id: 'archive', label: 'Archive', rows: ['discography', 'api-files'] },
  { id: 'listen', label: 'Listen', rows: ['playlists', 'studio'] },
  { id: 'community', label: 'Social', rows: ['community-group'] },
  { id: 'more', label: 'More', rows: ['me'] },
]

const GROUP_PAGES: Record<NavGroupId, ViewType[]> = {
  discography: ['charts', 'community-works', 'snippets', 'covers', 'people', 'collabs', 'catalogue-stats', 'song-web', 'lore', 'socials'],
  'community-group': ['community', 'grails', 'groupbuys', 'news', 'statistics'],
  me: ['stats', 'editor-profile', 'terminal', 'heardle', 'chat'],
}

const groupById = new Map(NAV_GROUPS.map((g) => [g.id, g]))
const isGroupId = (id: string): id is NavGroupId => groupById.has(id as NavGroupId)

export type SideNavRow =
  | { kind: 'item'; item: NavItemDef }
  | { kind: 'group'; group: NavGroupDef; items: NavItemDef[]; page?: NavItemDef }

export interface SideNavSection { id: NavSectionId; label: string | null; rows: SideNavRow[] }

export interface SideNavOpts { includeStaff: boolean; includeStaffProfile: boolean; isElectron: boolean }

/** Every side menu row this session can have, hidden or not, in order. A group
 *  with no pages here is dropped. */
export function sideNavLayout(opts: SideNavOpts): SideNavSection[] {
  const byView = new Map(NAV_ITEMS.map((i) => [i.view, i]))
  const eligible = (i: NavItemDef | undefined): i is NavItemDef =>
    !!i && (!i.electronOnly || opts.isElectron) && (opts.includeStaff || !i.staffOnly) && (opts.includeStaffProfile || !i.staffProfile)
  const placed = new Set<ViewType>()
  const sections = NAV_SECTIONS.map((s): SideNavSection => ({
    id: s.id,
    label: s.label,
    rows: s.rows.flatMap((id): SideNavRow[] => {
      if (isGroupId(id)) {
        const group = groupById.get(id)!
        const head = group.page ? byView.get(group.page) : undefined
        const page = eligible(head) ? head : undefined
        const items = GROUP_PAGES[id].map((v) => byView.get(v)).filter(eligible)
        if (page) placed.add(page.view)
        items.forEach((i) => placed.add(i.view))
        if (!items.length) return page ? [{ kind: 'item', item: page }] : []
        return [{ kind: 'group', group, items, ...(page ? { page } : {}) }]
      }
      const item = byView.get(id)
      if (!eligible(item)) return []
      placed.add(item.view)
      return [{ kind: 'item', item }]
    }),
  }))
  const more = sections.find((s) => s.id === 'more')!
  for (const item of NAV_ITEMS) if (!placed.has(item.view) && eligible(item)) more.rows.push({ kind: 'item', item })
  return sections.filter((s) => s.rows.length > 0)
}

/** The side menu as shown: hidden rows (and hidden groups) left out, and a
 *  group down to one page shown as that page alone. */
export function sideNavSections(opts: SideNavOpts, hidden: Record<string, boolean>): SideNavSection[] {
  const shown = (i: NavItemDef): boolean => !!i.alwaysVisible || !hidden[i.view]
  return sideNavLayout(opts).map((s): SideNavSection => ({
    ...s,
    rows: s.rows.flatMap((r): SideNavRow[] => {
      if (r.kind === 'item') return shown(r.item) ? [r] : []
      if (r.page) {
        const items = r.items.filter(shown)
        if (shown(r.page)) return items.length ? [{ ...r, items }] : [{ kind: 'item', item: r.page }]
        if (items.length === 0) return []
        if (items.length === 1) return [{ kind: 'item', item: items[0] }]
        return [{ kind: 'group', group: r.group, items }]
      }
      if (hidden[r.group.id]) return []
      const items = r.items.filter(shown)
      if (items.length === 0) return []
      if (items.length === 1) return [{ kind: 'item', item: items[0] }]
      return [{ ...r, items }]
    }),
  })).filter((s) => s.rows.length > 0)
}

/** Every page a row stands for: a group's head page first, then its pages. */
export function rowPages(r: SideNavRow): NavItemDef[] {
  if (r.kind === 'item') return [r.item]
  return r.page ? [r.page, ...r.items] : r.items
}

/** True when the menu is the docked side menu, the layout that shows sections. */
export function isSideNavLayout(navStyle: string, sidebarPosition: string): boolean {
  return navStyle !== 'pill' && (sidebarPosition === 'left' || sidebarPosition === 'right')
}

// Views that live inside another tab rather than owning one. The Games tab is
// entered as 'heardle' but holds a view per game, so the menu has to highlight
// it for all of them - a nav item that goes dark the moment you switch game
// reads as having navigated out of the tab.
const TAB_OF: Partial<Record<ViewType, ViewType>> = {
  wordle: 'heardle',
  tierlist: 'heardle',
  games: 'heardle',
  hilo: 'heardle',
  leakedfirst: 'heardle',
  beatcredit: 'heardle',
  buyin: 'heardle',
  // openProfile lands contributor-only accounts here instead.
  'contributor-profile': 'editor-profile',
}

/** The nav tab `view` belongs to - itself, unless it's a sub-view. */
export function navTabFor(view: ViewType): ViewType {
  return TAB_OF[view] ?? view
}

const LS_LAST_GAME = 'unreleased:games:last'

/** The view a tab click actually lands on. Games reopens on the game last
 *  played: with a round in progress in one of them, coming back to the tab and
 *  landing on the other reads as having lost it. */
const GAME_VIEWS: ViewType[] = ['heardle', 'wordle', 'tierlist', 'games', 'hilo', 'leakedfirst', 'beatcredit', 'buyin']

export function tabEntryView(view: ViewType): ViewType {
  if (view !== 'heardle') return view
  try {
    const last = localStorage.getItem(LS_LAST_GAME) as ViewType | null
    return last && GAME_VIEWS.includes(last) ? last : 'heardle'
  } catch {
    return 'heardle'
  }
}

/** Remember `view` as where its tab reopens. Called by whichever game is on
 *  screen, so a /wordle link counts the same as the switcher does. */
export function rememberTabView(view: ViewType): void {
  if (navTabFor(view) !== 'heardle') return
  try {
    localStorage.setItem(LS_LAST_GAME, view)
  } catch {}
}

// Default visibility per item, keyed by view. Persisted overrides are merged
// onto this (see the store), so an item added in a newer version picks up its
// own default automatically instead of a stale saved map deciding for it.
export const DEFAULT_NAV_VISIBILITY: Record<string, boolean> = Object.fromEntries(
  NAV_ITEMS.map((i) => [i.view, !i.defaultHidden]),
)

// Reorder NAV_ITEMS by a saved list of view ids. Ids in `order` that no longer
// exist are skipped; items missing from `order` (e.g. a destination added in a
// newer version than the saved order) keep their canonical position, appended
// after the saved ones - so a stale persisted order never hides a new tab.
export function orderedNavItems(order: ViewType[], includeStaff = false, includeStaffProfile = false): NavItemDef[] {
  const byView = new Map(NAV_ITEMS.map((i) => [i.view, i]))
  const seen = new Set<ViewType>()
  const out: NavItemDef[] = []
  for (const view of order) {
    const item = byView.get(view)
    if (item && !seen.has(view)) { out.push(item); seen.add(view) }
  }
  for (const item of NAV_ITEMS) if (!seen.has(item.view)) out.push(item)
  return out.filter((i) => (includeStaff || !i.staffOnly) && (includeStaffProfile || !i.staffProfile))
}

// Hard cap on the mobile bottom nav's direct buttons, Settings included - a
// phone-width row scrolling to reach an 8th or 9th enabled item (the original
// behavior) is worse than just not offering that many at once. Above the cap,
// the tail overflows into the "More" sheet, opened from a button on Home
// rather than the bar itself - so unlike the old in-bar "More" tab, a direct
// slot never has to be reserved for the trigger; the cap here is exactly the
// bar's real capacity minus the pinned Settings slot.
export const MAX_MOBILE_TABS = 6

/** Split an already-filtered, already-ordered list of mobile nav items into
 *  the ones the bottom bar shows directly and the tail that overflows into
 *  the "More" sheet. Pure - callers supply the visible, ordered list (see
 *  BottomNav, HomeView, MoreNavSheet) so this has no store dependency.
 *  `mobileOverflow` items are pulled out regardless of how much room is
 *  left - they don't compete for the cap at all - so freeing up bar space
 *  elsewhere (as removing Playlists/Games did) can't pull them back in. */
export function splitMobileNavTabs(items: NavItemDef[]): { tabs: NavItemDef[]; moreTabs: NavItemDef[] } {
  const tabs: NavItemDef[] = []
  const moreTabs: NavItemDef[] = []
  for (const item of items) {
    if (!item.mobileOverflow && tabs.length < MAX_MOBILE_TABS - 1) tabs.push(item)
    else moreTabs.push(item)
  }
  return { tabs, moreTabs }
}

// True when an item should render in the side menu: platform-eligible and not
// toggled off. `visibility` is the merged map (defaults + user overrides).
export function isNavItemVisible(item: NavItemDef, visibility: Record<string, boolean>, isElectron: boolean): boolean {
  if (item.electronOnly && !isElectron) return false
  if (item.alwaysVisible) return true
  return visibility[item.view] ?? !item.defaultHidden
}

// ─── Bottom-section controls ─────────────────────────────────────────────────
// The account/utility buttons at the foot of the side menu - reorderable and
// hideable just like the nav tabs, but they're actions rather than views, so
// the Sidebar owns their behavior and renders each by id. `login` and the
// collapse toggle are deliberately NOT here: they stay pinned so the user can
// never hide the only ways to sign in or re-expand a collapsed menu.
export type NavControlId = 'profile' | 'uploads' | 'fmchat' | 'notifications' | 'diagnostics' | 'download' | 'settings'

export interface NavControlDef {
  id: NavControlId
  label: string
  icon: ReactNode
  defaultHidden?: boolean
}

export const NAV_CONTROLS: NavControlDef[] = [
  { id: 'profile', label: 'Profile', icon: <User size={18} /> },
  { id: 'uploads', label: 'Transfers', icon: <Upload size={18} /> },
  { id: 'fmchat', label: '999 FM chat', icon: <MessagesSquare size={18} /> },
  { id: 'notifications', label: 'Notifications', icon: <Bell size={18} /> },
  { id: 'diagnostics', label: 'Diagnostics', icon: <Info size={18} /> },
  { id: 'download', label: 'Download app', icon: <Download size={18} /> },
  { id: 'settings', label: 'Settings', icon: <Settings size={18} /> },
]

export const DEFAULT_NAV_CONTROL_ORDER: NavControlId[] = NAV_CONTROLS.map((c) => c.id)

export const DEFAULT_NAV_CONTROL_VISIBILITY: Record<string, boolean> = Object.fromEntries(
  NAV_CONTROLS.map((c) => [c.id, !c.defaultHidden]),
)

export function orderedNavControls(order: string[]): NavControlDef[] {
  const byId = new Map(NAV_CONTROLS.map((c) => [c.id, c]))
  const seen = new Set<string>()
  const out: NavControlDef[] = []
  for (const id of order) {
    const c = byId.get(id as NavControlId)
    if (c && !seen.has(id)) { out.push(c); seen.add(id) }
  }
  // A control the saved order predates goes in after its neighbour in the
  // default order, not below Settings at the very end.
  NAV_CONTROLS.forEach((c, i) => {
    if (seen.has(c.id)) return
    const before = NAV_CONTROLS.slice(0, i).reverse().find((p) => seen.has(p.id))
    out.splice(before ? out.findIndex((o) => o.id === before.id) + 1 : 0, 0, c)
    seen.add(c.id)
  })
  return out
}

export interface NavControlCtx { account: boolean; isElectron: boolean; developerMode: boolean; hasUploads: boolean }

// Whether a control applies to the current session at all (regardless of the
// user's show/hide choice): profile needs an account, download is web only,
// diagnostics needs developer mode, uploads needs something to show (an
// active transfer, this session's history, or staged proposals) - otherwise it's a button that
// opens an empty panel - notifications and settings are always available.
export function isNavControlAvailable(id: NavControlId, ctx: NavControlCtx): boolean {
  switch (id) {
    case 'profile': return ctx.account
    case 'download': return !ctx.isElectron
    case 'diagnostics': return ctx.developerMode
    case 'uploads': return ctx.hasUploads
    case 'fmchat': return true
    case 'notifications': return true
    case 'settings': return true
  }
}

export function isNavControlVisible(def: NavControlDef, visibility: Record<string, boolean>, ctx: NavControlCtx): boolean {
  return isNavControlAvailable(def.id, ctx) && (visibility[def.id] ?? !def.defaultHidden)
}
