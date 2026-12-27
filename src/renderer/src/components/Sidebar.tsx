import React, { useState, useEffect, useRef } from 'react'
import { Settings, LogIn, ChevronLeft, ChevronRight, ChevronDown, Download, Upload, Info, Check, EyeOff, Bell, MessagesSquare, Compass, LogOut, Shield, User } from 'lucide-react'
import logo from '../assets/logo.png'
import { useStore, useStorePick } from '../store/useStore'
import { ViewType } from '../types'
import { showStaffProfile, getToken } from '../lib/userApi'
import AppMenu from './AppMenu'
import { orderedNavItems, isNavItemVisible, orderedNavControls, isNavControlVisible, navTabFor, tabEntryView, sideNavSections, sideNavLayout, isSideNavLayout, rowPages, type NavControlId, type NavItemDef, type SideNavRow } from '../lib/navItems'
import { preloadView } from '../lib/lazyViews'
import { hasChatAccess } from '../lib/chatAccess'
import type { PlaylistContextMenuState } from './PlaylistContextMenu'
import { lazyOverlay } from '../lib/lazyView'
import { accountDisplayName, errorMessage, initial } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { ELECTRON_TITLEBAR_CLEARANCE_X } from '../lib/platform'
import { useTermFullscreen } from '../lib/terminal/fullscreenStore'
import ContextMenu, { type ContextMenuEntry } from './ContextMenu'
import NavPillGrip from './NavPillGrip'
import { useSlidingIndicator } from '../hooks/useSlidingIndicator'
import { MotionDisclosure } from './MotionDisclosure'
import { useUnreadNotificationCount } from '../hooks/useNotificationHistory'
import { useLiquidLens } from '../hooks/useLiquidLens'
import { useRadioChatStore } from '../store/radioChatStore'
import { reducedMotion } from '../lib/dashboardSwap'

const NAV_LENS = { bezel: 16, strength: 12, coreBlur: 14 }

// Right-click only - fetched on first open rather than with the app shell.
const PlaylistContextMenu = lazyOverlay(() => import('./PlaylistContextMenu'))

const LS_COLLAPSED = 'sidebar:collapsed'
// Collapse/expand: contents fade out, then the width moves, then they fade back.
const SIDEBAR_FADE_MS = 100
const SIDEBAR_WIDTH_MS = 220
const LS_PLAYLISTS_EXPANDED = 'sidebar:playlistsExpanded'
const LS_GROUPS_OPEN = 'sidebar:groupsOpen'

// ContextMenu takes icon components; nav icons are elements. One wrapper per
// page, made once, so the Explore menu's rows keep their icons stable.
const menuIcons = new Map<string, React.ElementType>()
function menuIconFor(item: NavItemDef): React.ElementType {
  let C = menuIcons.get(item.view)
  if (!C) {
    const node = item.icon
    C = function NavMenuIcon(): JSX.Element { return <span className="w-4 h-4 flex items-center justify-center shrink-0 [&>svg]:w-4 [&>svg]:h-4 [&>img]:w-4 [&>img]:h-4">{node}</span> }
    menuIcons.set(item.view, C)
  }
  return C
}

export default function Sidebar(): JSX.Element {
  const { activeView, setActiveView, openProfile, openOwnPublicProfile, openSettings, setShowDiagnostics, developerMode, account, setShowUserAuth, playlists, setPendingPlaylistId, sidebarPosition, navStyle, navOrder, setNavOrder, navVisibility, setNavItemVisible, sideNavHidden, setSideNavHidden, navControlOrder, navControlVisibility, setNavControlVisible, showDownloadManager, setShowDownloadManager, appMenuPosition, offlinePlaylists, flatNav } = useStorePick('activeView', 'setActiveView', 'openProfile', 'openOwnPublicProfile', 'openSettings', 'setShowDiagnostics', 'developerMode', 'account', 'setShowUserAuth', 'playlists', 'setPendingPlaylistId', 'sidebarPosition', 'navStyle', 'navOrder', 'setNavOrder', 'navVisibility', 'setNavItemVisible', 'sideNavHidden', 'setSideNavHidden', 'navControlOrder', 'navControlVisibility', 'setNavControlVisible', 'showDownloadManager', 'setShowDownloadManager', 'appMenuPosition', 'offlinePlaylists', 'flatNav')
  // The pre-glass look (Settings → Navigation → Flat menu): a solid bar flush
  // with the window edge and a hairline border, not an inset glass pane.
  const flat = flatNav && navStyle !== 'pill'
  // The docked side menu shows every page in sections; the top/bottom bar and
  // the pill keep their short, user-ordered list plus an Explore button.
  const sideLayout = isSideNavLayout(navStyle, sidebarPosition)
  // Counts, not the list: every progress tick replaces `downloads`, and the
  // whole menu re-rendered with it.
  const hasDownloads = useStore((s) => s.downloads.length > 0)
  const activeUploadCount = useStore((s) => s.downloads.reduce((n, d) => (d.state === 'downloading' ? n + 1 : n), 0))
  const { showNotifications, setShowNotifications } = useStorePick('showNotifications', 'setShowNotifications')
  const unreadNotifications = useUnreadNotificationCount()
  // The 999 FM chat pop-up (FmChatPopup) shares the top-right corner with
  // Notifications and Transfers, so opening it closes them.
  const fmChatOpen = useRadioChatStore((s) => s.popupOpen)
  const toggleFmChat = (): void => {
    if (!fmChatOpen) { setShowNotifications(false); setShowDownloadManager(false) }
    useRadioChatStore.getState().setPopupOpen(!fmChatOpen)
  }
  const isElectron = navigator.userAgent.includes('Electron')
  // A fullscreen terminal covers the window; its header must win the clicks
  // in that band, so this sidebar's drag strips step aside (see App.tsx).
  const termFull = useTermFullscreen()
  const dragStrip = isElectron && appMenuPosition !== 'title-bar' && !(termFull && activeView === 'terminal')

  const [collapsed, setCollapsed] = useState<boolean>(
    () => localStorage.getItem(LS_COLLAPSED) === 'true'
  )
  // Collapsing changes the whole list at once (groups fold out into icons,
  // rules appear, the logo goes, labels truncate as the width moves), so
  // doing it in view looked cluttered. Instead the contents fade out, the
  // switch and the width change happen while they're hidden, and the new
  // layout fades in once the width has settled.
  const [veiled, setVeiled] = useState(false)
  const toggleTimers = useRef<number[]>([])
  useEffect(() => () => toggleTimers.current.forEach((t) => window.clearTimeout(t)), [])

  const toggle = (): void => {
    const next = !collapsed
    localStorage.setItem(LS_COLLAPSED, String(next))
    toggleTimers.current.forEach((t) => window.clearTimeout(t))
    toggleTimers.current = []
    if (reducedMotion()) { setVeiled(false); setCollapsed(next); return }
    setVeiled(true)
    toggleTimers.current.push(
      window.setTimeout(() => setCollapsed(next), SIDEBAR_FADE_MS),
      window.setTimeout(() => setVeiled(false), SIDEBAR_FADE_MS + SIDEBAR_WIDTH_MS),
    )
  }
  const veilCls = `transition-opacity ease-[cubic-bezier(0.4,0,0.2,1)] ${veiled ? 'opacity-0 duration-100' : 'opacity-100 duration-200'}`

  const [playlistsExpanded, setPlaylistsExpanded] = useState<boolean>(
    () => localStorage.getItem(LS_PLAYLISTS_EXPANDED) === 'true'
  )
  const togglePlaylistsExpanded = (): void => {
    const next = !playlistsExpanded
    setPlaylistsExpanded(next)
    localStorage.setItem(LS_PLAYLISTS_EXPANDED, String(next))
  }

  const openPlaylist = (id: number): void => {
    setPendingPlaylistId(id)
    setActiveView('playlists')
  }

  const [playlistMenu, setPlaylistMenu] = useState<PlaylistContextMenuState | null>(null)

  // Drag-to-reorder state for the nav tabs themselves (as opposed to the
  // Settings → Appearance list, which reorders the same navOrder from a
  // dedicated menu). Index is into the currently visible `items` array.
  const [navDragIdx, setNavDragIdx] = useState<number | null>(null)
  const [navOverIdx, setNavOverIdx] = useState<number | null>(null)
  // Move a visible row to sit adjacent to a target row. Reordering happens on
  // the FULL saved order (including any hidden items) so their relative spots
  // are preserved - same approach as Settings' moveNavItem.
  const moveNavItem = (fromRow: number, toRow: number): void => {
    if (fromRow === toRow) return
    const full = orderedNavItems(navOrder, true, true).map((i) => i.view)
    const dragView = items[fromRow].view
    const targetView = items[toRow].view
    const from = full.indexOf(dragView)
    const next = [...full]
    next.splice(from, 1)
    const targetIdx = next.indexOf(targetView)
    next.splice(toRow > fromRow ? targetIdx + 1 : targetIdx, 0, dragView)
    setNavOrder(next)
  }

  // Right-click on a nav tab pops a single "Hide" action - a faster path to
  // the same navVisibility toggle Settings → Appearance → Menu items exposes.
  const [navMenu, setNavMenu] = useState<{ label: string; hide: () => void; x: number; y: number } | null>(null)
  const openHideMenu = (label: string, hide: () => void) => (e: React.MouseEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    setNavMenu({ label, hide, x: e.clientX, y: e.clientY })
  }
  const openNavMenu = (view: ViewType, label: string) => openHideMenu(label, () => (sideLayout ? setSideNavHidden(view, true) : setNavItemVisible(view, false)))
  const openControlMenu = (id: NavControlId, label: string) => openHideMenu(label, () => setNavControlVisible(id, false))
  const navContextMenu = navMenu && (
    <ContextMenu
      x={navMenu.x}
      y={navMenu.y}
      onClose={() => setNavMenu(null)}
      zIndex={61}
      className="min-w-[170px]"
      items={[{ icon: EyeOff, label: `Hide "${navMenu.label}"`, onSelect: navMenu.hide }]}
    />
  )

  // The avatar opens a small account menu: your public profile, My proposals
  // and Log out. Right-click still copies the sign-in token.
  const accountBtnRef = useRef<HTMLButtonElement>(null)
  const [accountMenu, setAccountMenu] = useState<{ x: number; y: number; anchor: { top: number; bottom: number } } | null>(null)
  const toggleAccountMenu = (e: React.MouseEvent<HTMLElement>): void => {
    const r = e.currentTarget.getBoundingClientRect()
    setAccountMenu((m) => (m ? null : { x: r.left, y: r.bottom + 6, anchor: { top: r.top, bottom: r.bottom } }))
  }
  const logOut = (): void => {
    useStore.getState().logoutAccount().catch((err: unknown) => showAppToast(errorMessage(err, "Couldn't log out"), { tone: 'error' }))
  }
  const accountContextMenu = accountMenu && account && (
    <ContextMenu
      x={accountMenu.x}
      y={accountMenu.y}
      anchor={accountMenu.anchor}
      ignoreRef={accountBtnRef}
      onClose={() => setAccountMenu(null)}
      zIndex={61}
      className="min-w-[210px]"
      title={accountDisplayName(account)}
      items={[
        { icon: User, label: 'Your profile', onSelect: openOwnPublicProfile },
        { icon: Shield, label: 'My proposals', active: activeView === 'editor-profile', onSelect: openProfile },
        'divider',
        { icon: LogOut, label: 'Log out', onSelect: logOut },
      ]}
    />
  )

  const [tokenCopied, setTokenCopied] = useState(false)
  const copyAuthToken = (e: React.MouseEvent): void => {
    e.preventDefault()
    const t = getToken()
    if (!t) return
    // A right-click isn't a user-activation gesture, so navigator.clipboard
    // has to ask for clipboard-write — which main.js's deny-all permission
    // handler refuses. Use the native clipboard bridge on Electron instead.
    const el = (window as any).electron
    const write: Promise<unknown> = el?.copyTextToClipboard ? el.copyTextToClipboard(t) : navigator.clipboard.writeText(t)
    write.then(() => {
      setTokenCopied(true)
      setTimeout(() => setTokenCopied(false), 1500)
    }).catch((err: unknown) => console.error('[copy token] failed:', err))
  }

  // Order + which tabs appear both come from Settings → Appearance → Menu
  // items. orderedNavItems sanitizes the saved order; isNavItemVisible drops
  // web-only tabs on web and anything the user has toggled off.
  const items = orderedNavItems(navOrder, hasChatAccess(account), showStaffProfile(account)).filter((i) => isNavItemVisible(i, navVisibility, isElectron))
  const navOpts = { includeStaff: hasChatAccess(account), includeStaffProfile: showStaffProfile(account), isElectron }
  // The side menu's sections, minus what the user hid (lib/navItems).
  const sections = sideLayout ? sideNavSections(navOpts, sideNavHidden) : []
  // On the bar and the pill, every page that isn't a button there, in the side
  // menu's sections, for the Explore menu.
  const exploreSections = sideLayout ? [] : sideNavLayout(navOpts)
    .map((sec) => sec.rows.flatMap(rowPages).filter((i) => !items.some((b) => b.view === i.view)))
    .filter((list) => list.length > 0)
  // Which tab reads as current - not always activeView, since some views are
  // sub-views of a tab (the games inside Games), and a page reached from the
  // Explore menu lights Explore. See navTabFor.
  const viewTab = navTabFor(activeView)
  const activeTab = exploreSections.some((list) => list.some((i) => i.view === viewTab)) ? 'explore' : viewTab

  // Which side menu groups are open, kept per device. Landing on a page inside
  // a closed group opens it, so the highlight has a row to sit on; closing it
  // again afterwards sticks, and the group's own row carries the highlight.
  const [groupsOpen, setGroupsOpen] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem(LS_GROUPS_OPEN) ?? '{}') as Record<string, boolean> } catch { return {} }
  })
  const setGroupOpen = (id: string, open: boolean): void => {
    setGroupsOpen((m) => {
      const next = { ...m, [id]: open }
      try { localStorage.setItem(LS_GROUPS_OPEN, JSON.stringify(next)) } catch {}
      return next
    })
  }
  const activeGroup = sections.flatMap((sec) => sec.rows).find((r) => r.kind === 'group' && r.items.some((i) => i.view === viewTab))
  const activeGroupId = activeGroup?.kind === 'group' ? activeGroup.group.id : null
  useEffect(() => {
    if (activeGroupId && !groupsOpen[activeGroupId]) setGroupOpen(activeGroupId, true)
    // Only a change of group opens it; a group closed while on its page stays closed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGroupId])
  // The active tab's highlight slides from tab to tab rather than jumping -
  // one indicator behind the items, in whichever layout below is rendered.
  const navLayout = navStyle === 'pill' ? 'pill' : sidebarPosition === 'top' || sidebarPosition === 'bottom' ? 'bar' : 'side'
  const { containerRef: navRef, indicatorRef: navIndicatorRef } = useSlidingIndicator<HTMLElement>(activeTab, navLayout)
  // A page opened from elsewhere can sit past the end of a short menu's list.
  useEffect(() => {
    navRef.current?.querySelector(`[data-indicator-key="${activeTab}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeTab, navRef])
  // Only the floating pill frosts a page under it; the docked layouts don't.
  useLiquidLens(navRef, 'lens-nav', NAV_LENS, navLayout === 'pill')

  // Start the view's chunk on hover/focus rather than on click. Pointing at a
  // menu item precedes clicking it by ~100ms, which is usually the whole
  // download - so by the time Suspense would need a fallback, there's nothing
  // left to wait for. Focus covers keyboard navigation. Idempotent and
  // bandwidth-aware; see preloadView.
  const warmOnIntent = (view: ViewType): { onPointerEnter: () => void; onFocus: () => void } => ({
    onPointerEnter: () => preloadView(view),
    onFocus: () => preloadView(view),
  })

  const navClick = (view: ViewType): void => {
    if (activeView === view && view === 'playlists') {
      window.dispatchEvent(new CustomEvent('playlists:back'))
    } else if (view === 'editor-profile') {
      // The Staff tab - which profile page that is depends on the account's roles.
      openProfile()
    } else {
      // Not always `view` itself - a tab holding several views reopens on the
      // one last used. See tabEntryView.
      setActiveView(tabEntryView(view))
    }
  }

  // Explore (bar and pill only): the pages without a button of their own,
  // grouped as the side menu's sections are.
  const exploreBtnRef = useRef<HTMLButtonElement>(null)
  const [exploreMenu, setExploreMenu] = useState<{ x: number; y: number; anchor: { top: number; bottom: number } } | null>(null)
  const toggleExplore = (e: React.MouseEvent<HTMLElement>): void => {
    const r = e.currentTarget.getBoundingClientRect()
    setExploreMenu((m) => (m ? null : { x: r.left, y: r.bottom + 6, anchor: { top: r.top, bottom: r.bottom } }))
  }
  const exploreEntries: ContextMenuEntry[] = exploreSections.flatMap((list, i): ContextMenuEntry[] => [
    i > 0 ? 'divider' : null,
    ...list.map((item): ContextMenuEntry => ({ label: item.label, icon: menuIconFor(item), active: viewTab === item.view, onSelect: () => navClick(item.view) })),
  ])
  const exploreContextMenu = exploreMenu && (
    <ContextMenu
      x={exploreMenu.x}
      y={exploreMenu.y}
      anchor={exploreMenu.anchor}
      ignoreRef={exploreBtnRef}
      onClose={() => setExploreMenu(null)}
      zIndex={61}
      className="min-w-[210px]"
      items={exploreEntries}
    />
  )

  // Foot-of-menu controls (Profile, Log out, Diagnostics, Settings) -
  // ordered and filtered to what's both available and toggled on in Settings.
  // Log in and the collapse toggle are rendered separately (never hideable).
  const controlCtx = { account: !!account, isElectron, developerMode, hasUploads: hasDownloads }
  const controls = orderedNavControls(navControlOrder).filter((c) => isNavControlVisible(c, navControlVisibility, controlCtx))

  const rowCls = 'flex items-center w-full py-2 rounded text-sm font-medium text-text-secondary hover:text-text-primary hover:bg-[var(--fill)] transition-colors gap-3 px-3'
  const iconWrap = 'w-6 h-6 flex items-center justify-center shrink-0'
  const labelCls = `truncate transition-opacity duration-200 ${collapsed ? 'opacity-0 pointer-events-none' : 'opacity-100'}`

  // Full-width control row for the vertical (left/right) side menu.
  // The panel itself (DownloadManager) pops out of this button, found by its
  // data-transfers-anchor attribute.

  const renderControl = (id: NavControlId): JSX.Element | null => {
    switch (id) {
      case 'profile':
        if (!account || !showStaffProfile(account)) return null
        return (
          <button key="profile" ref={accountBtnRef} onClick={toggleAccountMenu} onContextMenu={copyAuthToken} title={collapsed ? accountDisplayName(account) : undefined} aria-haspopup="menu" aria-expanded={!!accountMenu} className={rowCls}>
            <span className={`${iconWrap} relative`}>
              {account.avatar
                ? <img src={account.avatar} alt="" className="w-6 h-6 rounded-full object-cover" />
                : <div className="w-6 h-6 rounded-full bg-accent/20 text-accent flex items-center justify-center text-[10px] font-semibold">{initial(accountDisplayName(account))}</div>}
              {tokenCopied && <span className="on-dark absolute inset-0 rounded-full bg-black/60 flex items-center justify-center"><Check size={12} className="text-emerald-400" /></span>}
            </span>
            <span aria-hidden={collapsed} className={labelCls}>{tokenCopied ? 'Token copied!' : accountDisplayName(account)}</span>
          </button>
        )
      case 'uploads':
        return (
          <button key="uploads" data-transfers-anchor onClick={() => setShowDownloadManager(!showDownloadManager)} onContextMenu={openControlMenu('uploads', 'Transfers')} title={collapsed ? 'Transfers' : undefined} className={rowCls}>
            <span className={`${iconWrap} relative`}>
              <Upload size={18} className={activeUploadCount > 0 ? 'animate-pulse text-accent' : ''} />
              {activeUploadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[14px] h-[14px] rounded-full bg-accent text-white text-[9px] font-bold flex items-center justify-center px-0.5 leading-none">
                  {activeUploadCount}
                </span>
              )}
            </span>
            <span aria-hidden={collapsed} className={labelCls}>Transfers</span>
          </button>
        )
      case 'fmchat':
        return (
          <button key="fmchat" data-fmchat-toggle onClick={toggleFmChat} onContextMenu={openControlMenu('fmchat', '999 FM chat')} title={collapsed ? '999 FM chat' : undefined} aria-pressed={fmChatOpen} className={rowCls}>
            <span className={iconWrap}><MessagesSquare size={18} className={fmChatOpen ? 'text-accent' : ''} /></span>
            <span aria-hidden={collapsed} className={labelCls}>999 FM chat</span>
          </button>
        )
      case 'notifications':
        return (
          <button key="notifications" data-notifications-toggle onClick={() => setShowNotifications(!showNotifications)} onContextMenu={openControlMenu('notifications', 'Notifications')} title={collapsed ? 'Notifications' : undefined} aria-label={unreadNotifications > 0 ? `Notifications, ${unreadNotifications} new` : undefined} className={rowCls}>
            <span className={`${iconWrap} relative`}>
              <Bell size={18} />
              {unreadNotifications > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[14px] h-[14px] rounded-full bg-accent text-white text-[9px] font-bold flex items-center justify-center px-0.5 leading-none">
                  {unreadNotifications > 99 ? '99+' : unreadNotifications}
                </span>
              )}
            </span>
            <span aria-hidden={collapsed} className={labelCls}>Notifications</span>
          </button>
        )
      case 'diagnostics':
        return (
          <button key="diagnostics" onClick={() => setShowDiagnostics(true)} onContextMenu={openControlMenu('diagnostics', 'Diagnostics')} title={collapsed ? 'Diagnostics' : undefined} className={rowCls}>
            <span className={iconWrap}><Info size={18} /></span>
            <span aria-hidden={collapsed} className={labelCls}>Diagnostics</span>
          </button>
        )
      case 'download':
        return (
          <button key="download" onClick={() => setActiveView('download')} {...warmOnIntent('download')} onContextMenu={openControlMenu('download', 'Download app')} title={collapsed ? 'Download desktop app' : undefined} className={rowCls}>
            <span className={iconWrap}><Download size={18} /></span>
            <span aria-hidden={collapsed} className={labelCls}>Download app</span>
          </button>
        )
      case 'settings':
        return (
          <button key="settings" onClick={() => openSettings()} {...warmOnIntent('settings')} title={collapsed ? 'Settings' : undefined} className={rowCls}>
            <span className={iconWrap}><Settings size={18} /></span>
            <span aria-hidden={collapsed} className={labelCls}>Settings</span>
          </button>
        )
    }
  }

  // Icon-only control button for the horizontal (top/bottom) bar cluster.
  const barIconBtn = 'flex items-center justify-center w-8 h-8 rounded text-text-secondary hover:text-text-primary hover:bg-[var(--fill)] transition-colors shrink-0'
  const renderControlIcon = (id: NavControlId): JSX.Element | null => {
    switch (id) {
      case 'profile':
        if (!account || !showStaffProfile(account)) return null
        return (
          <button key="profile" ref={accountBtnRef} onClick={toggleAccountMenu} onContextMenu={copyAuthToken} title={tokenCopied ? 'Token copied!' : accountDisplayName(account)} aria-haspopup="menu" aria-expanded={!!accountMenu} className={`${barIconBtn} hover:bg-transparent hover:opacity-80 relative`}>
            {account.avatar
              ? <img src={account.avatar} alt="" className="w-6 h-6 rounded-full object-cover" />
              : <div className="w-6 h-6 rounded-full bg-accent/20 text-accent flex items-center justify-center text-[10px] font-semibold">{initial(accountDisplayName(account))}</div>}
            {tokenCopied && <span className="on-dark absolute inset-0 rounded-full bg-black/60 flex items-center justify-center"><Check size={12} className="text-emerald-400" /></span>}
          </button>
        )
      case 'uploads':
        return (
          <button key="uploads" data-transfers-anchor onClick={() => setShowDownloadManager(!showDownloadManager)} onContextMenu={openControlMenu('uploads', 'Transfers')} title="Transfers" className={`${barIconBtn} relative`}>
            <Upload size={18} className={activeUploadCount > 0 ? 'animate-pulse text-accent' : ''} />
            {activeUploadCount > 0 && (
              <span className="absolute top-0.5 right-0.5 min-w-[13px] h-[13px] rounded-full bg-accent text-white text-[8px] font-bold flex items-center justify-center px-0.5 leading-none">
                {activeUploadCount}
              </span>
            )}
          </button>
        )
      case 'fmchat':
        return (
          <button key="fmchat" data-fmchat-toggle onClick={toggleFmChat} onContextMenu={openControlMenu('fmchat', '999 FM chat')} title="999 FM chat" aria-pressed={fmChatOpen} className={barIconBtn}>
            <MessagesSquare size={18} className={fmChatOpen ? 'text-accent' : ''} />
          </button>
        )
      case 'notifications':
        return (
          <button key="notifications" data-notifications-toggle onClick={() => setShowNotifications(!showNotifications)} onContextMenu={openControlMenu('notifications', 'Notifications')} title="Notifications" aria-label={unreadNotifications > 0 ? `Notifications, ${unreadNotifications} new` : 'Notifications'} className={`${barIconBtn} relative`}>
            <Bell size={18} />
            {unreadNotifications > 0 && (
              <span className="absolute top-0.5 right-0.5 min-w-[13px] h-[13px] rounded-full bg-accent text-white text-[8px] font-bold flex items-center justify-center px-0.5 leading-none">
                {unreadNotifications > 99 ? '99+' : unreadNotifications}
              </span>
            )}
          </button>
        )
      case 'diagnostics':
        return <button key="diagnostics" onClick={() => setShowDiagnostics(true)} onContextMenu={openControlMenu('diagnostics', 'Diagnostics')} title="Diagnostics" className={barIconBtn}><Info size={18} /></button>
      case 'download':
        return <button key="download" onClick={() => setActiveView('download')} {...warmOnIntent('download')} onContextMenu={openControlMenu('download', 'Download app')} title="Download desktop app" className={barIconBtn}><Download size={18} /></button>
      case 'settings':
        return <button key="settings" onClick={() => openSettings()} {...warmOnIntent('settings')} title="Settings" className={barIconBtn}><Settings size={18} /></button>
    }
  }

  // ── Side menu rows (the docked layout's sections).
  const sideRowCls = (lit: boolean): string =>
    `flex items-center w-full scroll-my-9 rounded-lg text-sm font-medium transition-colors ${lit ? 'text-text-primary [&_svg]:text-accent' : 'text-text-secondary hover:text-text-primary hover:bg-[var(--fill)]'}`
  const sideLabelCls = `text-left truncate transition-opacity duration-200 ${collapsed ? 'w-0 flex-none opacity-0 pointer-events-none' : 'flex-1 opacity-100'}`

  // `nested`: a page inside an open group, under the group's rule.
  const renderSideItem = (item: NavItemDef, nested = false): JSX.Element => {
    const { view, label, icon } = item
    const playlistTree = view === 'playlists' && !collapsed && playlists.length > 0
    return (
      <div key={view} onContextMenu={item.alwaysVisible ? undefined : openNavMenu(view, label)}>
        <div data-indicator-key={view} className={sideRowCls(activeTab === view)}>
          <button
            onClick={() => navClick(view)}
            {...warmOnIntent(view)}
            title={collapsed ? label : undefined}
            className={`flex items-center flex-1 min-w-0 py-1.5 ${nested ? 'gap-2.5 pl-2' : 'gap-3 pl-2'}`}
          >
            <span className={`${nested ? 'w-5 h-5 [&>svg]:w-4 [&>svg]:h-4' : 'w-6 h-6'} shrink-0 flex items-center justify-center`}>{icon}</span>
            <span aria-hidden={collapsed} className={sideLabelCls}>{label}</span>
          </button>
          {playlistTree && (
            <button
              onClick={togglePlaylistsExpanded}
              aria-expanded={playlistsExpanded}
              title={playlistsExpanded ? 'Hide playlists' : 'Show playlists'}
              className="p-2 pr-3 text-text-muted hover:text-text-primary transition-colors shrink-0"
            >
              <ChevronDown size={14} className={`control-motion ${playlistsExpanded ? 'rotate-180' : ''}`} />
            </button>
          )}
        </div>
        {playlistTree && (
          <MotionDisclosure open={playlistsExpanded} className="mt-0.5 ml-[19px] space-y-0.5 border-l border-[var(--border)] pl-2 max-h-64 overflow-y-auto">
            {playlists.map((pl) => (
              <button
                key={pl.id}
                onClick={() => openPlaylist(pl.id)}
                onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setPlaylistMenu({ playlist: pl, x: e.clientX, y: e.clientY }) }}
                title={pl.name}
                className="flex items-center w-full py-1.5 px-2 rounded text-xs text-text-secondary hover:text-text-primary hover:bg-[var(--fill)] transition-colors truncate"
              >
                <span className="truncate">{pl.name}</span>
                {offlinePlaylists[`api-${pl.id}`] && (
                  <Download size={10} className="ml-1.5 shrink-0 text-emerald-400" aria-label="Downloaded for offline playback" />
                )}
              </button>
            ))}
          </MotionDisclosure>
        )}
      </div>
    )
  }

  const renderSideGroup = (row: Extract<SideNavRow, { kind: 'group' }>): JSX.Element => {
    const { group, items: pages, page } = row
    const open = !!groupsOpen[group.id]
    const holdsActive = pages.some((i) => i.view === activeTab)
    // Hung off a page (Discography): the row is that page, and the chevron
    // beside it folds the rest out, like the playlists tree.
    if (page) {
      const pageActive = activeTab === page.view
      return (
        <div key={group.id}>
          <div
            onContextMenu={page.alwaysVisible ? undefined : openNavMenu(page.view, page.label)}
            data-indicator-key={pageActive ? page.view : !open && holdsActive ? activeTab : undefined}
            className={sideRowCls(pageActive || (holdsActive && !open))}
          >
            <button
              onClick={() => navClick(page.view)}
              {...warmOnIntent(page.view)}
              className="flex items-center flex-1 min-w-0 py-1.5 gap-3 pl-2"
            >
              <span className="w-6 h-6 shrink-0 flex items-center justify-center">{page.icon}</span>
              <span className={sideLabelCls}>{page.label}</span>
            </button>
            <button
              onClick={() => setGroupOpen(group.id, !open)}
              aria-expanded={open}
              title={open ? `Hide ${pages.map((i) => i.label).join(', ')}` : `Show ${pages.map((i) => i.label).join(', ')}`}
              className="p-2 pr-3 text-text-muted hover:text-text-primary transition-colors shrink-0"
            >
              <ChevronDown size={14} className={`control-motion ${open ? '' : '-rotate-90'}`} />
            </button>
          </div>
          <MotionDisclosure open={open} className="mt-0.5 ml-[19px] space-y-0.5 border-l border-[var(--border)] pl-1">
            {pages.map((item) => renderSideItem(item, true))}
          </MotionDisclosure>
        </div>
      )
    }
    // A page-hung group whose page is hidden shows as a plain group; hiding it
    // hides its pages, since its own id isn't a hide key (see NavGroupDef.page).
    const hideGroup = (): void => {
      if (group.page) pages.forEach((i) => setSideNavHidden(i.view, true))
      else setSideNavHidden(group.id, true)
    }
    return (
      <div key={group.id} onContextMenu={openHideMenu(group.label, hideGroup)}>
        {/* Closed over the current page, the group's row takes the highlight.
            It comes before the pages in the DOM, so it wins the lookup. */}
        <button
          onClick={() => setGroupOpen(group.id, !open)}
          aria-expanded={open}
          data-indicator-key={!open && holdsActive ? activeTab : undefined}
          className={`${sideRowCls(holdsActive && !open)} py-1.5 pl-2 pr-3 gap-3`}
        >
          <span className="w-6 h-6 shrink-0 flex items-center justify-center">{group.icon}</span>
          <span className="flex-1 text-left truncate">{group.label}</span>
          <ChevronDown size={14} className={`shrink-0 text-text-muted control-motion ${open ? '' : '-rotate-90'}`} />
        </button>
        <MotionDisclosure open={open} className="mt-0.5 ml-[19px] space-y-0.5 border-l border-[var(--border)] pl-1">
          {pages.map((item) => renderSideItem(item, true))}
        </MotionDisclosure>
      </div>
    )
  }

  // ── Floating pill (Settings → Appearance → Navigation style). Icon-only, rounded,
  // laid out along the chosen edge; AutoHideNav floats it over the page.
  if (navStyle === 'pill') {
    const horizontal = sidebarPosition === 'top' || sidebarPosition === 'bottom'
    return (
      // no-drag: on the top edge the pill floats over the window's drag strip
      // (App.tsx), which would otherwise swallow its clicks.
      <aside
        ref={navRef}
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        // Frosted from a ::before layer (.glass-backdrop): NavPillGrip's drop
        // targets are position:fixed inside it.
        className={`app-sidebar glass-backdrop glass-specular glass-lift pointer-events-auto relative isolate flex ${horizontal ? 'flex-row max-w-full overflow-x-auto' : 'flex-col max-h-full overflow-y-auto'} items-center gap-1 p-1.5 rounded-full`}
      >
        <NavPillGrip horizontal={horizontal} />
        {isElectron && appMenuPosition === 'sidebar' && (
          <>
            <div className="w-10 h-10 shrink-0 flex items-center justify-center"><AppMenu variant="sidebar-icon" /></div>
            <div className={`shrink-0 bg-[var(--border)] ${horizontal ? 'w-px h-6 mx-1' : 'h-px w-6 my-1'}`} />
          </>
        )}
        {items.map(({ icon, label, view }, idx) => (
          <button
            key={view}
            draggable
            onDragStart={(e) => { setNavDragIdx(idx); e.dataTransfer.effectAllowed = 'move' }}
            onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setNavOverIdx(idx) }}
            onDrop={(e) => { e.preventDefault(); if (navDragIdx !== null) moveNavItem(navDragIdx, idx); setNavDragIdx(null); setNavOverIdx(null) }}
            onDragEnd={() => { setNavDragIdx(null); setNavOverIdx(null) }}
            onClick={() => navClick(view)}
            {...warmOnIntent(view)}
            onContextMenu={openNavMenu(view, label)}
            title={label}
            aria-label={label}
            data-indicator-key={view}
            className={`w-10 h-10 shrink-0 flex items-center justify-center rounded-full transition-colors cursor-grab active:cursor-grabbing ${
              navDragIdx === idx ? 'opacity-40' : ''
            } ${
              navOverIdx === idx && navDragIdx !== null && navDragIdx !== idx ? 'ring-1 ring-inset ring-accent' : ''
            } ${
              activeTab === view
                ? 'text-accent'
                : 'text-text-secondary hover:text-text-primary hover:bg-surface-raised'
            }`}
          >
            {icon}
          </button>
        ))}
        {exploreSections.length > 0 && (
          <button
            ref={exploreBtnRef}
            onClick={toggleExplore}
            title="Explore"
            aria-label="Explore"
            aria-haspopup="menu"
            aria-expanded={!!exploreMenu}
            data-indicator-key="explore"
            className={`w-10 h-10 shrink-0 flex items-center justify-center rounded-full transition-colors ${
              activeTab === 'explore' ? 'text-accent' : 'text-text-secondary hover:text-text-primary hover:bg-surface-raised'
            }`}
          >
            <Compass size={18} />
          </button>
        )}
        <div className={`shrink-0 bg-[var(--border)] ${horizontal ? 'w-px h-6 mx-1' : 'h-px w-6 my-1'}`} />
        {!account && (
          <button onClick={() => setShowUserAuth(true)} title="Log in" aria-label="Log in" className={`${barIconBtn} !w-10 !h-10 !rounded-full`}>
            <LogIn size={18} />
          </button>
        )}
        {controls.map((c) => renderControlIcon(c.id))}
        <div ref={navIndicatorRef} className="nav-indicator rounded-full bg-accent/20" aria-hidden />
        {navContextMenu}
        {accountContextMenu}
        {exploreContextMenu}
      </aside>
    )
  }

  // ── Horizontal bar (Settings → Appearance → Navigation position: top/bottom).
  // Nav items keep icon+label; the account/admin/settings cluster goes
  // icon-only, and the collapse toggle + inline playlist tree don't apply.
  if (sidebarPosition === 'top' || sidebarPosition === 'bottom') {
    const iconBtn = 'flex items-center justify-center w-8 h-8 rounded text-text-secondary hover:text-text-primary hover:bg-[var(--fill)] transition-colors shrink-0'
    return (
      <aside className={`hidden md:flex flex-col shrink-0 min-w-0 ${flat ? `app-sidebar bg-sidebar border-[var(--border)] ${sidebarPosition === 'top' ? 'border-b' : 'border-t'}` : ''}`}>
        {/* Bar touches the frameless window's top edge, so it carries the
            drag strip that main's overlay provides in the other layouts.
            ELECTRON_TITLEBAR_CLEARANCE_X keeps the strip clear of the
            min/max/close buttons (132px) — a drag rect under them would win the draggable-region ordering
            and swallow their clicks (see WindowControls in App.tsx). The
            strip sits above the glass bar, so the window buttons share the
            band with it rather than overlapping the bar. */}
        {dragStrip && sidebarPosition === 'top' && (
          <div className="shrink-0 h-7 select-none" style={{ WebkitAppRegion: 'drag', marginRight: ELECTRON_TITLEBAR_CLEARANCE_X } as React.CSSProperties} />
        )}
        {/* On top the bar floats over the page (App.tsx, --nav-dock), so it
            frosts what runs under it, like the pill. On the bottom it stays
            a docked veil. */}
        <div className={`${flat ? '' : `app-sidebar relative rounded-2xl mx-2 ${sidebarPosition === 'top' ? `glass-backdrop glass-specular ${isElectron && appMenuPosition !== 'title-bar' ? '' : 'mt-2'}` : 'glass-pane bg-sidebar mb-2'}`} flex items-center gap-1 px-3 py-1.5 min-w-0`}>
          {isElectron && appMenuPosition === 'sidebar' && (
            <div className="shrink-0 mr-0.5"><AppMenu variant="sidebar-icon" /></div>
          )}
          <nav ref={navRef} className="relative isolate flex items-center gap-1 flex-1 min-w-0 overflow-x-auto">
            {items.map(({ icon, label, view }, idx) => (
              <button
                key={view}
                draggable
                onDragStart={(e) => { setNavDragIdx(idx); e.dataTransfer.effectAllowed = 'move' }}
                onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setNavOverIdx(idx) }}
                onDrop={(e) => { e.preventDefault(); if (navDragIdx !== null) moveNavItem(navDragIdx, idx); setNavDragIdx(null); setNavOverIdx(null) }}
                onDragEnd={() => { setNavDragIdx(null); setNavOverIdx(null) }}
                onClick={() => navClick(view)}
                {...warmOnIntent(view)}
                onContextMenu={openNavMenu(view, label)}
                data-indicator-key={view}
                className={`flex items-center gap-2 pl-2 pr-3 py-1.5 rounded text-sm font-medium whitespace-nowrap transition-colors cursor-grab active:cursor-grabbing ${
                  navDragIdx === idx ? 'opacity-40' : ''
                } ${
                  navOverIdx === idx && navDragIdx !== null && navDragIdx !== idx ? 'ring-1 ring-accent' : ''
                } ${
                  activeTab === view
                    ? 'text-text-primary'
                    : 'text-text-secondary hover:text-text-primary hover:bg-surface-raised'
                }`}
              >
                <span className="w-6 h-6 shrink-0 flex items-center justify-center">{icon}</span>
                <span>{label}</span>
              </button>
            ))}
            {exploreSections.length > 0 && (
              <button
                ref={exploreBtnRef}
                onClick={toggleExplore}
                aria-haspopup="menu"
                aria-expanded={!!exploreMenu}
                data-indicator-key="explore"
                className={`flex items-center gap-2 pl-2 pr-3 py-1.5 rounded text-sm font-medium whitespace-nowrap transition-colors ${
                  activeTab === 'explore' ? 'text-text-primary' : 'text-text-secondary hover:text-text-primary hover:bg-surface-raised'
                }`}
              >
                <span className="w-6 h-6 shrink-0 flex items-center justify-center"><Compass size={18} /></span>
                <span>Explore</span>
              </button>
            )}
            <div ref={navIndicatorRef} className="nav-indicator rounded-lg bg-[var(--fill-strong)]" aria-hidden />
          </nav>
          <div className="flex items-center gap-1 shrink-0">
            {/* Log in stays pinned (never hideable) so signing in is always
                reachable; the rest are user-ordered/hideable controls. */}
            {!account && (
              <button onClick={() => setShowUserAuth(true)} title="Log in" className={iconBtn}>
                <LogIn size={18} />
              </button>
            )}
            {controls.map((c) => renderControlIcon(c.id))}
          </div>
        </div>
        {navContextMenu}
        {accountContextMenu}
        {exploreContextMenu}
      </aside>
    )
  }

  return (
    <aside
      // A glass pane inset from the window edges (my-2 plus the outer side),
      // stretched to the row's height rather than h-full so the margins fit.
      // The flat menu instead runs the full height, flush with the window
      // edge, with a hairline border toward the page.
      className={`app-sidebar relative hidden md:flex flex-col bg-sidebar shrink-0 ${flat ? `border-[var(--border)] ${sidebarPosition === 'right' ? 'border-l' : 'border-r'}` : `glass-pane rounded-2xl my-2 ${sidebarPosition === 'right' ? 'mr-2' : 'ml-2'}`} transition-[width] duration-[220ms] ease-[cubic-bezier(0.4,0,0.2,1)] ${collapsed ? 'w-16' : 'w-60'}`}
    >
      {/* On the right, the sidebar's top edge sits under the window buttons
          (132px) — keep the drag strip out of that corner
          (ELECTRON_TITLEBAR_CLEARANCE_X; same ordering pitfall as the top-bar strip
          above), and give the first nav item real clearance below them so
          it doesn't visually run into the buttons when the sidebar is wide
          enough to sit under them (expanded width, or any width once
          collapsed still tucks under the min/max/close cluster). */}
      {dragStrip && (
        <div
          className={`shrink-0 select-none ${sidebarPosition === 'right' ? 'h-9' : 'h-7'}`}
          style={{
            WebkitAppRegion: 'drag',
            marginRight: sidebarPosition === 'right' ? ELECTRON_TITLEBAR_CLEARANCE_X : undefined,
          } as React.CSSProperties}
        />
      )}
      {/* Everything below fades out while the menu collapses or expands
          (see toggle), so the layout switch happens out of sight. */}
      <div className={`flex flex-col flex-1 min-h-0 ${veilCls}`}>
      {/* Logo - gone when the sidebar is collapsed. The switch happens while
          the contents are faded out, so it needs no animation of its own. */}
      <div
        className="flex flex-col items-center gap-1 shrink-0 px-5 overflow-hidden"
        style={{ maxHeight: collapsed ? '0px' : '13rem' }}
      >
        <div className="pt-[clamp(0rem,1.5vh,1.25rem)] pb-[clamp(0.625rem,1.6vh,1rem)] flex flex-col items-center gap-1">
          {/* Shrinks with the window, so a short one keeps its room for the pages. */}
          <img src={logo} alt="unreleased" className="object-contain h-[clamp(3.5rem,11vh,8rem)] w-auto" />
          <span
            className="text-text-primary text-sm uppercase select-none whitespace-nowrap"
            style={{ fontFamily: "'Josefin Sans', sans-serif", fontWeight: 300, letterSpacing: '0.35em' }}
          >
            unreleased
          </span>
        </div>
      </div>

      {/* App menu (File/Edit/View…) parked in the side menu, above the tabs —
          only when the user chose the 'sidebar' spot over the title-bar pill. */}
      {isElectron && appMenuPosition === 'sidebar' && (
        <div className="px-3 pb-1 shrink-0">
          <AppMenu variant="sidebar" collapsed={collapsed} />
        </div>
      )}

      {/* Nav items, in fixed sections (sideNavSections in lib/navItems).
          Right-click hides a row; Settings → Menu items brings it back. A
          collapsed menu drops the headings for hairlines and lists a group's
          pages as plain icons. */}
      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar edge-fade-y px-3">
        {/* Natural height lets the highlight's ResizeObserver follow a
            disclosure finishing its close, even without a sidebar render. */}
        <nav ref={navRef} className="relative isolate pb-2">
          {sections.map((section, si) => (
            <div key={section.id} className={si > 0 ? (collapsed ? 'mt-4' : 'mt-0.5') : ''}>
              {/* No headings or gaps: one continuous list (a rule between sections when collapsed). */}
              {section.label && collapsed && <div className="mx-3 mb-2 h-px bg-[var(--border)]" aria-hidden />}
              <div className="space-y-0.5">
                {section.rows
                  .flatMap((row): SideNavRow[] => (row.kind === 'group' && collapsed ? rowPages(row).map((item) => ({ kind: 'item', item })) : [row]))
                  .map((row) => (row.kind === 'item' ? renderSideItem(row.item) : renderSideGroup(row)))}
              </div>
            </div>
          ))}
          <div ref={navIndicatorRef} className="nav-indicator rounded-lg bg-[var(--fill-strong)]" aria-hidden />
        </nav>
      </div>

      {/* Bottom section - Log in stays pinned (never hideable); the rest are
          user-ordered/hideable controls (Settings → Appearance → Menu controls). */}
      <div className="pb-4 space-y-1 px-2">
        {!account && (
          <button
            onClick={() => setShowUserAuth(true)}
            title={collapsed ? 'Log in' : undefined}
            className={rowCls}
          >
            <span className={iconWrap}><LogIn size={18} /></span>
            <span aria-hidden={collapsed} className={labelCls}>Log in</span>
          </button>
        )}
        {controls.map((c) => renderControl(c.id))}

        {/* Collapse toggle */}
        <button
          onClick={toggle}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="flex items-center w-full py-2 rounded text-sm font-medium text-text-muted hover:text-text-primary hover:bg-[var(--fill)] transition-colors gap-3 px-3"
        >
          {/* Chevron points where the edge will move - mirrored when the
              sidebar sits on the right. */}
          <span className="w-6 h-6 flex items-center justify-center shrink-0">
            {collapsed !== (sidebarPosition === 'right') ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
          </span>
          <span aria-hidden={collapsed} className={`truncate transition-opacity duration-200 ${collapsed ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>Collapse</span>
        </button>
      </div>
      </div>

      {playlistMenu && (
        <PlaylistContextMenu state={playlistMenu} onClose={() => setPlaylistMenu(null)} />
      )}
      {navContextMenu}
      {accountContextMenu}
    </aside>
  )
}
