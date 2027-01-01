import React, { useEffect, useLayoutEffect, useRef, useState, Suspense } from 'react'
import { startNavHere, useStore, useStorePick } from './store/useStore'
import { nav } from './lib/navHistory'
import { rememberPage, startPage } from './lib/startPage'
import { pressBack } from './lib/pressBack'
import { wrldBehindPages } from './lib/skins'
import { effectsReduced } from './lib/reduceEffects'
import { useCatalogSync } from './store/catalogSyncStore'
import { useRadioChatStore } from './store/radioChatStore'
import { initCatalogSync } from './lib/catalogSync'
import { setToken, getToken, trackIdToSongId } from './lib/userApi'
import { claimAppLoginStart, readAppLogin } from './lib/appLogin'
import { startPresence } from './lib/presenceApi'
import { useThemeEffects } from './lib/themeEffects'
import { runWhenIdle, ELECTRON_TITLEBAR_CLEARANCE_X } from './lib/platform'
import { applySeo } from './lib/seo'
import { lazyOverlay, lazyView } from './lib/lazyView'
import { preloadAllViews } from './lib/lazyViews'
import { ViewType } from './types'
import ViewFade from './components/ViewFade'
import { captureLeaving, dashboardSwap, isWholePageSwap, reducedMotion } from './lib/dashboardSwap'
import { useWrldCollapsing, useWrldExpandUnder } from './lib/wrldExpand'

// Views that stay mounted (hidden) underneath the terminal so their local
// state survives opening and closing it. Only form-like views with no
// route-driven side effects - Admin pushes its own history entries and Heardle/
// Wordle play audio, so those are left to remount.
const HOLD_UNDER_TERMINAL: ViewType[] = ['editor', 'contributor', 'playlists', 'chat']

// Views whose content scrolls under the floating glass player. Each pads its
// main scroller(s) with `.pb-player` (and lifts a `sticky bottom-0` bar with
// `.sticky-dock`). Every other view simply ends above the player, so a view
// left off this list never has anything hidden under it.
// Home and the staff dashboards are on it so their scrollers reach the window
// bottom: ending at the bar's top edge clipped the tiles' drop shadows into a
// hard line beside the bar.
// The classic top nav bar floats over the page too (it publishes --nav-dock).
// A view listed here draws all the way up behind it and clears the bar itself
// (`.nav-clear` on its header or scroller, or --nav-dock in WRLD's layout);
// every other view's box is padded so it starts below the bar.
const UNDER_TOP_NAV: ViewType[] = ['playlists', 'wrld']
const SCROLL_UNDER: ViewType[] = ['home', 'editor-profile', 'contributor-profile', 'playlists', 'albums', 'liked', 'library', 'api-tracker', 'api-files', 'news', 'stats', 'docs', 'shared-playlist', 'public-profile', 'track', 'status', 'grails', 'lore', 'socials', 'community', 'groupbuys', 'people', 'collabs', 'community-works', 'catalogue-stats', 'statistics', 'charts', 'snippets', 'footage', 'covers', 'games', 'heardle', 'wordle', 'hilo', 'leakedfirst', 'beatcredit', 'buyin', 'tierlist', 'thanks']

function getViewFromPath(pathname: string): ViewType {
  if (pathname === '/' || pathname === '/discography' || pathname === '/tracker') return 'api-tracker'
  if (pathname === '/home') return 'home'
  if (pathname.startsWith('/files')) return 'api-files'
  if (pathname === '/editor') return 'editor'
  if (pathname === '/contributor') return 'contributor'
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return 'admin'
  if (pathname === '/editor-profile' || pathname === '/contributor-profile') return 'editor-profile'
  if (pathname === '/liked') return 'liked'
  if (pathname === '/playlists' || pathname.startsWith('/playlists/join/')) return 'playlists'
  if (pathname === '/albums' || pathname === '/albums-admin') return 'albums'
  if (pathname === '/docs') return 'docs'
  if (pathname === '/wrld') return 'wrld'
  if (pathname === '/news') return 'news'
  if (pathname === '/heardle') return 'heardle'
  if (pathname === '/wordle') return 'wordle'
  if (pathname === '/games') return 'games'
  if (pathname === '/hilo') return 'hilo'
  if (pathname === '/leaked-first') return 'leakedfirst'
  if (pathname === '/beat-credit') return 'beatcredit'
  if (pathname === '/buy-in') return 'buyin'
  if (pathname === '/tierlist') return 'tierlist'
  if (pathname === '/studio' || pathname === '/session-maker') return 'studio'
  if (pathname === '/stats' || pathname === '/wrapped' || pathname === '/dna') return 'stats'
  if (pathname === '/thank-you') return 'thanks'
  if (pathname === '/status') return 'status'
  if (pathname === '/grails') return 'grails'
  if (pathname === '/lore') return 'lore'
  if (pathname === '/socials') return 'socials'
  if (pathname === '/contribute' || pathname === '/community') return 'community'
  if (pathname === '/groupbuys') return 'groupbuys'
  if (pathname === '/people' || pathname.startsWith('/people/')) return 'people'
  if (pathname === '/collaborations') return 'collabs'
  if (pathname === '/community-works') return 'community-works'
  if (pathname === '/stats/catalogue') return 'catalogue-stats'
  if (pathname === '/web') return 'song-web'
  if (pathname === '/charts') return 'charts'
  if (pathname === '/snippets/footage') return 'footage'
  if (pathname === '/snippets') return 'snippets'
  if (pathname === '/covers') return 'covers'
  if (pathname === '/statistics') return 'statistics'
  if (pathname.startsWith('/u/')) return 'public-profile'
  if (pathname.startsWith('/chat')) return 'chat'
  if (pathname === '/terminal') return 'terminal'
  if (pathname.startsWith('/shared/')) return 'shared-playlist'
  if (pathname.startsWith('/track/') && /^[0-9]+$/.test(pathname.split('/')[2] ?? '')) return 'track'
  if (pathname === '/library') return 'library'
  if (pathname === '/auth/discord/callback') return 'api-tracker'
  return 'not-found'
}

import Sidebar from './components/Sidebar'
import AmbientBackdrop from './components/AmbientBackdrop'
import AutoHideNav from './components/AutoHideNav'
import BottomNav from './components/BottomNav'
import ApiTrackerView from './components/ApiTrackerView'
import ApiFilesView from './components/ApiFilesView'
import LikedSongsView from './components/LikedSongsView'
import PlaylistsView from './components/PlaylistsView'
import RadioFmPlayer from './components/RadioFmPlayer'
import RadioVotePopup from './components/RadioVotePopup'
import DiscordRpcSync from './components/DiscordRpcSync'
import LastfmScrobbler from './components/LastfmScrobbler'
import NowPlayingSharer from './components/NowPlayingSharer'
import NewsNotifier from './components/NewsNotifier'
import SongCommentNotifier from './components/SongCommentNotifier'
import LoreSuggestionNotifier from './components/LoreSuggestionNotifier'
import SnippetViewerHost from './components/SnippetViewerHost'
import CoverViewerHost from './components/CoverViewerHost'
import LyricLineMenuHost from './components/LyricLineMenuHost'
import BroadcastNotifier from './components/BroadcastNotifier'
import AppToastHost from './components/AppToastHost'
import AskFirstHost from './components/AskFirst'
import TrackDropDock from './components/TrackDropDock'
import DevicesPanel from './components/DevicesPanel'
import ServiceDownBanner from './components/ServiceDownBanner'
import RatePrompt from './components/RatePrompt'
import RunnerGame from './components/RunnerGame'
import DebugRecordingPill from './components/DebugRecorder'
import { useDebugLogViewer } from './lib/debugLog'
import ChatNotificationBanner from './components/ChatNotificationBanner'
import UserAuthModal from './components/UserAuthModal'
import ReportModal from './components/ReportModal'
import CoverArtSubmitModal from './components/CoverArtSubmitModal'
import CommunityEditSubmitModal from './components/CommunityEditSubmitModal'
import FootageSubmitModal from './components/FootageSubmitModal'
import SubmitChooserModal from './components/SubmitChooserModal'
import LibraryToolsModal from './components/LibraryToolsModal'
import ConvertFormatModal from './components/ConvertFormatModal'
import BulkEditModal from './components/BulkEditModal'
import UrlImportModal from './components/UrlImportModal'
import InstallPrompt from './components/InstallPrompt'
import CookieNotice from './components/CookieNotice'
import DonationNotice from './components/DonationNotice'
import { GlobalSongInfoHost } from './components/SongInfoModal'
import Player from './components/Player'
import SidePanels from './components/SidePanels'
import DownloadManager from './components/DownloadManager'
import LibraryTab from './components/LibraryTab'
import AppMenu from './components/AppMenu'
import ErrorBoundary from './components/ErrorBoundary'
import SandboxNotch from './components/SandboxNotch'
import { UserCardHost } from './components/chat/UserCard'
import { useIsMobile } from './hooks/useIsMobile'
import { useChatBootstrap } from './hooks/useChatBootstrap'
import { startLyricsJobWatch } from './lib/lyricsJobWatch'
import { startOutageMonitor } from './lib/serviceStatus'
import { watchGoneCovers } from './lib/goneCovers'
import { startPartySocket } from './lib/partySocket'
import { partyCodeFrom } from './lib/partyApi'
import { closePartyDialog, openPartyDialog, usePartyStore } from './store/partyStore'
import { useQuickOpen } from './store/quickOpenStore'
import { useShortcutsSheet } from './store/shortcutsStore'
import { startPartySync } from './lib/partySync'
import { startDeviceSync } from './lib/deviceSync'
import { startAutoplay } from './lib/autoplay'

// Rarely-visited views load on first navigation instead of inflating the
// startup bundle. Suspense fallback is null: these chunks are local (Electron)
// or small (web), so a spinner would just flash. lazyView (not React's lazy)
// so a chunk that vanished in a redeploy triggers a reload instead of an
// error card — see lib/lazyView.
const HomeView = lazyView(() => import('./components/HomeView'))
const EditorPage = lazyView(() => import('./components/EditorPage'))
const AdminPage = lazyView(() => import('./components/AdminPage'))
const SharedPlaylistView = lazyView(() => import('./components/SharedPlaylistView'))
const EditorProfileView = lazyView(() => import('./components/EditorProfileView'))
const NotFoundView = lazyView(() => import('./components/NotFoundView'))
const DocsPage = lazyView(() => import('./components/DocsPage'))
const WrldView = lazyView(() => import('./components/WrldView'))
const AlbumsView = lazyView(() => import('./components/AlbumsView'))
const NewsView = lazyView(() => import('./components/NewsView'))
const HeardleView = lazyView(() => import('./components/HeardleView'))
const WordleView = lazyView(() => import('./components/WordleView'))
const GamesHomeView = lazyView(() => import('./components/GamesHomeView'))
const CatalogueGameView = lazyView(() => import('./components/CatalogueGameView'))
const TierlistView = lazyView(() => import('./components/TierlistView'))
const SessionMakerView = lazyView(() => import('./components/SessionMakerView'))
const StatsView = lazyView(() => import('./components/StatsView'))
// Donors and administrators only - fetched the first time it opens.
const LyricsGenModal = lazyOverlay(() => import('./components/LyricsGenModal'))
// Desktop only - fetched the first time Sync is opened.
const SyncModal = lazyOverlay(() => import('./components/SyncModal'))
const NotificationCenter = lazyOverlay(() => import('./components/NotificationCenter'))
const FmChatPopup = lazyOverlay(() => import('./components/FmChatPopup'))
const QuickOpen = lazyOverlay(() => import('./components/QuickOpen'))
const ShortcutsSheet = lazyOverlay(() => import('./components/ShortcutsSheet'))
// The WRLD skin's visualizer behind every page - fetched once that skin is on.
const WrldSkinBackdrop = lazyOverlay(() => import('./components/WrldSkinBackdrop'))
const StatisticsView = lazyView(() => import('./components/StatisticsView'))
const PublicProfileView = lazyView(() => import('./components/PublicProfileView'))
const ChatView = lazyView(() => import('./components/ChatView'))
const LocalEditorPage = lazyView(() => import('./components/LocalEditorPage'))
const ContributorPage = lazyView(() => import('./components/ContributorPage'))
const ContributorProfileView = lazyView(() => import('./components/ContributorProfileView'))
const Settings = lazyView(() => import('./components/Settings'))
const DiagnosticsModal = lazyView(() => import('./components/DiagnosticsModal'))
const DebugLogViewer = lazyView(() => import('./components/DebugLogViewer'))
const RecognitionModal = lazyView(() => import('./components/RecognitionModal'))
const TerminalPage = lazyView(() => import('./components/TerminalPage'))
const TrackView = lazyView(() => import('./components/TrackView'))
const ThankYouView = lazyView(() => import('./components/ThankYouView'))
const StatusView = lazyView(() => import('./components/StatusView'))
const PartyDialog = lazyView(() => import('./components/PartyDialog'))
const GrailsView = lazyView(() => import('./components/GrailsView'))
const LoreView = lazyView(() => import('./components/LoreView'))
const SocialsView = lazyView(() => import('./components/SocialsView'))
const CommunityView = lazyView(() => import('./components/CommunityView'))
const GroupBuysView = lazyView(() => import('./components/GroupBuysView'))
const PeopleView = lazyView(() => import('./components/PeopleView'))
const CollaborationsView = lazyView(() => import('./components/CollaborationsView'))
const CommunityWorksView = lazyView(() => import('./components/CommunityWorksView'))
const CatalogueStatsView = lazyView(() => import('./components/CatalogueStatsView'))
const SongWebView = lazyView(() => import('./components/SongWebView'))
const ChartsView = lazyView(() => import('./components/ChartsView'))
const SnippetsView = lazyView(() => import('./components/SnippetsView'))
const CoversView = lazyView(() => import('./components/CoversView'))
const LoginApprovalPrompt = lazyView(() => import('./components/LoginApprovalPrompt'))
const AppLoginPrompt = lazyView(() => import('./components/AppLoginPrompt'))

function WindowControls(): JSX.Element {
  const [maximized, setMaximized] = React.useState(false)
  const el = (window as any).electron

  React.useEffect(() => {
    el?.isMaximized().then((v: boolean) => setMaximized(v))
  }, [])

  // Idle/hover colors resolve to --titlebar-icon / --titlebar-icon-hover when a
  // (custom) skin sets them, otherwise fall back to muted/primary text.
  const btn = "flex items-center justify-center w-11 h-7 text-[var(--titlebar-icon,var(--text-muted))] hover:text-[var(--titlebar-icon-hover,var(--text-primary))] transition-colors"
  return (
    <div className="fixed top-0 right-0 z-[10000] flex" style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}>
      <button className={btn} onClick={() => el?.minimizeWindow()} title="Minimize">
        <svg width="10" height="1" viewBox="0 0 10 1" fill="currentColor"><rect width="10" height="1"/></svg>
      </button>
      <button className={btn} onClick={async () => { await el?.maximizeWindow(); el?.isMaximized().then((v: boolean) => setMaximized(v)) }} title={maximized ? "Restore" : "Maximize"}>
        {maximized
          ? <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1"><path d="M2.5 0.5H9.5V7.5"/><rect x="0.5" y="2.5" width="7" height="7"/></svg>
          : <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1"><rect x="0.5" y="0.5" width="9" height="9"/></svg>}
      </button>
      <button className={`${btn} hover:bg-red-600 hover:text-white`} onClick={() => el?.closeWindow()} title="Close">
        <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" strokeWidth="1.2"><line x1="0" y1="0" x2="10" y2="10"/><line x1="10" y1="0" x2="0" y2="10"/></svg>
      </button>
    </div>
  )
}

// Window focus fires on every alt-tab and every click between the main window
// and a pop-out. The refreshes it triggers are heavy (every playlist with its
// items, a GET per offline playlist, a library walk), so focus runs each at
// most this often; startup has just done them all.
const FOCUS_REFRESH_MS = 30_000
function throttledFocus(fn: () => void): () => void {
  let last = Date.now()
  return () => {
    const now = Date.now()
    if (now - last < FOCUS_REFRESH_MS) return
    last = now
    fn()
  }
}

/** Every view but WRLD and the ones held under the terminal, by name. */
function renderView(v: ViewType): JSX.Element {
  return (
    v === 'home' ? <HomeView />
      : v === 'api-tracker' ? <ApiTrackerView />
      : v === 'api-files' ? <ApiFilesView />
      : v === 'contributor-profile' ? <ContributorProfileView />
      : v === 'admin' ? <AdminPage />
      : v === 'liked' ? <LikedSongsView />
      : v === 'shared-playlist' ? <SharedPlaylistView />
      : v === 'track' ? <TrackView />
      : v === 'thanks' ? <ThankYouView />
      : v === 'status' ? <StatusView />
      : v === 'groupbuys' ? <GroupBuysView />
      : v === 'people' ? <PeopleView />
      : v === 'collabs' ? <CollaborationsView />
      : v === 'community-works' ? <CommunityWorksView />
      : v === 'catalogue-stats' ? <CatalogueStatsView />
      : v === 'song-web' ? <SongWebView />
      : v === 'grails' ? <GrailsView />
      : v === 'lore' ? <LoreView />
      : v === 'socials' ? <SocialsView />
      : v === 'community' ? <CommunityView />
      : v === 'charts' ? <ChartsView />
      : v === 'snippets' ? <SnippetsView mode="snippets" />
      : v === 'footage' ? <SnippetsView mode="footage" />
      : v === 'covers' ? <CoversView />
      : v === 'editor-profile' ? <EditorProfileView />
      : v === 'docs' ? <DocsPage />
      : v === 'albums' ? <AlbumsView />
      : v === 'news' ? <NewsView />
      : v === 'heardle' ? <HeardleView />
      : v === 'wordle' ? <WordleView />
      : v === 'games' ? <GamesHomeView />
      : v === 'hilo' ? <CatalogueGameView game="hilo" />
      : v === 'leakedfirst' ? <CatalogueGameView game="leaks" />
      : v === 'beatcredit' ? <CatalogueGameView game="beats" />
      : v === 'buyin' ? <CatalogueGameView game="buyin" />
      : v === 'tierlist' ? <TierlistView />
      : v === 'stats' ? <StatsView />
      : v === 'statistics' ? <StatisticsView />
      : v === 'public-profile' ? <PublicProfileView />
      : v === 'terminal' ? <TerminalPage />
      : v === 'library' ? <LibraryTab />
      : v === 'local-editor' ? <LocalEditorPage />
      : v === 'not-found' ? <NotFoundView />
      : <ApiTrackerView />
  )
}

export default function App(): JSX.Element {
  const showRecognition = useStore((s) => s.showRecognition)
  const fmChatOpen = useRadioChatStore((s) => s.popupOpen)
  const quickOpen = useQuickOpen((s) => s.open)
  const shortcutsOpen = useShortcutsSheet((s) => s.open)
  const { showNowPlaying, showQueue, showSettings, setShowSettings, showDiagnostics, setShowDiagnostics, activeView, sidebarPosition, navStyle, appMenuPosition, loadAccount, completeDiscordLogin, showUserAuth, setShowUserAuth, loadLibrary, wrldFullscreen, loadOfflineLibrary, syncOfflinePlaylists, libraryAutoRefresh, libraryFolders, scanLibrary, prefetchApiData, refreshPlaylists, previousView, autoHideNav, flatNav, showNotifications, setShowNotifications } = useStorePick(
    'showNowPlaying', 'showQueue', 'showSettings', 'setShowSettings', 'showDiagnostics', 'setShowDiagnostics', 'activeView', 'sidebarPosition', 'navStyle', 'appMenuPosition', 'loadAccount', 'completeDiscordLogin', 'showUserAuth', 'setShowUserAuth', 'loadLibrary', 'wrldFullscreen', 'loadOfflineLibrary', 'syncOfflinePlaylists', 'libraryAutoRefresh', 'libraryFolders', 'scanLibrary', 'prefetchApiData', 'refreshPlaylists', 'previousView', 'autoHideNav', 'flatNav', 'showNotifications', 'setShowNotifications')
  // Opening the terminal from a view that holds unsaved local state (the song
  // editor's draft, a half-filled submission, an open playlist...) must not
  // unmount it - closing the terminal would otherwise remount it empty. Derived
  // during render, not in an effect, so the held view is never unmounted for
  // even one commit.
  const heldViewRef = useRef<ViewType | null>(null)
  if (activeView === 'terminal') {
    if (previousView && HOLD_UNDER_TERMINAL.includes(previousView)) heldViewRef.current = previousView
  } else if (activeView !== heldViewRef.current) {
    heldViewRef.current = null
  }
  const heldView = heldViewRef.current
  // Studio holds a whole open arrangement (clips, undo history, playhead,
  // loaded audio), so once visited it stays mounted and is only hidden on
  // other views. Set during render so leaving it never unmounts it.
  const studioKeptRef = useRef(false)
  if (activeView === 'studio') studioKeptRef.current = true
  const keepStudio = studioKeptRef.current
  // The page left for WRLD, kept on screen under it while it slides up from
  // the player bar (lib/wrldExpand.ts).
  const expandUnder = useWrldExpandUnder()
  const wrldUnder = activeView === 'wrld' ? expandUnder : null
  // Minimized: WRLD stays mounted over the page it left to while it slides down.
  const wrldCollapsing = useWrldCollapsing()
  const wrldOver = activeView !== 'wrld' && wrldCollapsing
  // The WRLD skin's moving backdrop. Off with effects reduced: the blurred
  // cover stays, and WRLD draws its own visualizer only while it's open.
  const wrldSkinViz = useStore((s) => wrldBehindPages(s.theme, s.gradientsEnabled) && !effectsReduced(s.reduceEffects))
  const underWrld = wrldUnder && !HOLD_UNDER_TERMINAL.includes(wrldUnder) ? wrldUnder : null
  // Studio is drawn on its own (kept mounted once visited, below), never
  // through the view list.
  const baseViews: ViewType[] = HOLD_UNDER_TERMINAL.includes(activeView) ? [] : underWrld ? [underWrld, 'wrld'] : [activeView]
  const shownViews = baseViews.filter((v) => v !== 'studio')
  if (wrldOver) shownViews.push('wrld')
  // The view on screen before this one, for the Home / browse / dashboard swipe
  // (lib/dashboardSwap.ts). Tracked here rather than read from previousView,
  // which history steps don't always update. The leaving page is copied during
  // this render, the last moment its DOM is still on screen, and the copy is
  // swiped out in the layout effect below, in the same commit as the new
  // page's widgets start swiping in (ViewFade).
  const viewBoxRef = useRef<HTMLDivElement>(null)
  const lastViewRef = useRef<ViewType>(activeView)
  const fromViewRef = useRef<ViewType | null>(null)
  const leavingRef = useRef<(() => void) | null>(null)
  // This switch's swipe direction (dashboardSwap), for the incoming view's ViewFade.
  const swapDirRef = useRef<0 | 1 | -1>(0)
  if (lastViewRef.current !== activeView) {
    const from = lastViewRef.current
    fromViewRef.current = from
    lastViewRef.current = activeView
    const dir = dashboardSwap(from, activeView, useStore.getState().navOrder)
    swapDirRef.current = dir
    const box = viewBoxRef.current
    const page = box?.querySelector(`:scope [data-view="${from}"]`)?.firstElementChild
    leavingRef.current = dir && box && page && !reducedMotion() ? captureLeaving(box, page, dir, isWholePageSwap(from, activeView)) : null
  }
  useLayoutEffect(() => {
    const play = leavingRef.current
    leavingRef.current = null
    play?.()
  }, [activeView])
  const isMobile = useIsMobile()
  const debugLogOpen = useDebugLogViewer((s) => s.log !== null)
  const partyOpen = usePartyStore((s) => s.dialogOpen)
  const lyricsGenOpen = useStore((s) => s.lyricsGenModal !== null)
  const syncOpen = useCatalogSync((s) => s.open)
  useThemeEffects()
  useChatBootstrap()

  // Seed auth token from env in local dev only — import.meta.env.DEV is false in production
  // builds, so this never runs for real users even if the token is baked into the bundle.
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const devToken = import.meta.env.VITE_AUTH_TOKEN as string | undefined
    if (devToken) { setToken(devToken); loadAccount() }
  }, [])

  // Sync view from URL on mount + handle back/forward
  useEffect(() => {
    // In Electron (file:// protocol) there is no path to read: the page picked in Settings
    if (window.location.protocol === 'file:') {
      useStore.setState({ activeView: startPage() })
      startNavHere()
      return
    }
    const syncFromPath = (): void => {
      const path = window.location.pathname
      // Listening parties are a pop-up: /party and invite links (/party/<code>) open it over Home.
      if (path === '/party' || path.startsWith('/party/')) {
        openPartyDialog(partyCodeFrom(path))
        window.history.replaceState(window.history.state, '', '/home')
        useStore.setState({ activeView: 'home' })
        return
      }
      const view = getViewFromPath(path)
      // The song page reads its id from the store (file:// has no path to read).
      if (view === 'track') useStore.setState({ activeView: view, songPageId: Number(path.split('/')[2]) })
      else useStore.setState({ activeView: view })
    }
    syncFromPath()
    startNavHere()
    // First, so whatever the pages change on it counts as that step.
    window.addEventListener('popstate', nav.browserStep, true)
    window.addEventListener('popstate', syncFromPath)
    return () => {
      window.removeEventListener('popstate', nav.browserStep, true)
      window.removeEventListener('popstate', syncFromPath)
    }
  }, [])

  // Mouse back/forward buttons (3 and 4) step through the views visited.
  useEffect(() => {
    const onMouseUp = (e: MouseEvent): void => {
      if (e.button !== 3 && e.button !== 4) return
      e.preventDefault()
      if (e.button === 3) pressBack()
      else useStore.getState().navigateHistory('forward')
    }
    // Stop the browser's own history jump (web) from firing on top of ours.
    const onDown = (e: MouseEvent): void => {
      if (e.button === 3 || e.button === 4) e.preventDefault()
    }
    window.addEventListener('mouseup', onMouseUp)
    window.addEventListener('mousedown', onDown)
    return () => {
      window.removeEventListener('mouseup', onMouseUp)
      window.removeEventListener('mousedown', onDown)
    }
  }, [])

  // Give each route its own title/description/canonical. Web only — no-op in
  // the desktop app, including electron:dev (see lib/seo.ts).
  useEffect(() => { applySeo(activeView) }, [activeView])

  // For Settings -> App -> Start on -> Where you left off.
  useEffect(() => { rememberPage(activeView) }, [activeView])

  // Lyrics jobs the user started notify them here when they finish.
  useEffect(() => startLyricsJobWatch(), [])

  // Watches for juicewrldapi.com going down (banner, Status page).
  useEffect(() => startOutageMonitor(), [])

  // Covers people picked that were moved or deleted since.
  useEffect(() => watchGoneCovers(), [])

  // Listening now: a heartbeat with the playing song, main window only
  // (pop-outs would count twice). A song change is reported within seconds.
  useEffect(() => {
    const playingId = (): number | null => {
      const s = useStore.getState()
      return s.isPlaying && s.currentTrack ? trackIdToSongId(s.currentTrack.id) : null
    }
    const presence = startPresence(() => ({ songId: playingId(), view: useStore.getState().activeView }))
    let last = playingId()
    const unsub = useStore.subscribe(() => {
      const id = playingId()
      if (id !== last) { last = id; presence.nudge() }
    })
    return () => { unsub(); presence.stop() }
  }, [])

  // Listening parties: rejoin the one this device was in, and keep the player in step.
  useEffect(() => { startPartySocket(); return startPartySync() }, [])

  // Show and control what the account's other devices play, and the other way round.
  useEffect(() => startDeviceSync(), [])
  useEffect(() => startAutoplay(), [])

  // Complete Discord OAuth redirect, then load the public account
  useEffect(() => {
    if (window.location.pathname === '/auth/discord/callback') {
      const params = new URLSearchParams(window.location.search)
      const code = params.get('code')
      const state = params.get('state')
      const finish = (): void => {
        window.history.replaceState({}, '', '/discography')
        useStore.setState({ activeView: 'api-tracker' })
      }
      if (code && state) {
        completeDiscordLogin(code, state).catch(() => undefined).finally(finish)
      } else {
        finish()
      }
      return
    }
    loadAccount()
  }, [loadAccount, completeDiscordLogin])

  // Load the offline-downloaded playlist cache, then refresh it against the
  // live API in the background — keeps downloaded songs' metadata/audio in
  // sync without blocking anything on the network round-trip. Re-run on
  // window focus (catches "edited on the site, alt-tabbed back") and on an
  // interval as a fallback for long-lived sessions, since the app doesn't
  // otherwise learn about API-side edits while it's already running.
  useEffect(() => {
    if (!(window as any).electron) return
    loadOfflineLibrary().then(() => syncOfflinePlaylists())
    const onFocus = throttledFocus(() => { syncOfflinePlaylists() })
    window.addEventListener('focus', onFocus)
    const interval = setInterval(() => syncOfflinePlaylists(), 15 * 60 * 1000)
    return () => { window.removeEventListener('focus', onFocus); clearInterval(interval) }
  }, [loadOfflineLibrary, syncOfflinePlaylists])

  // Sync (Home → Tools): while it's on, keeps the whole catalogue offline.
  useEffect(() => initCatalogSync(), [])

  // Re-fetch playlists on window focus — playlist edits made elsewhere (the
  // web player, another device, or a playlist saved from a shared link) don't
  // otherwise reach this window until it's restarted. refreshPlaylists() is a
  // no-op while signed out.
  useEffect(() => {
    const onFocus = throttledFocus(() => { refreshPlaylists() })
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refreshPlaylists])

  // "Auto-refresh changed files" (Settings → Library) — opt-in background
  // rescan so tags edited in an external tool (Mp3tag, etc.) show up without
  // an explicit "Scan Now". scanLibrary skips re-parsing anything whose
  // size/mtime hasn't changed, so this stays cheap even on a large library.
  useEffect(() => {
    if (!(window as any).electron) return
    if (!libraryAutoRefresh || libraryFolders.length === 0) return
    loadLibrary().then(() => scanLibrary())
    const onFocus = throttledFocus(() => { scanLibrary() })
    window.addEventListener('focus', onFocus)
    const interval = setInterval(() => scanLibrary(), 15 * 60 * 1000)
    return () => { window.removeEventListener('focus', onFocus); clearInterval(interval) }
  }, [libraryAutoRefresh, libraryFolders, loadLibrary, scanLibrary])

  // Warm the Tracker/Files offline cache on startup (public data — no auth
  // needed), so those views are ready before the user first opens them.
  // Deferred to idle: none of it is needed to paint, and running it in the
  // mount commit put four requests in front of the ones the visible view was
  // making at that same moment. Overlap with those is still free — apiRequest
  // dedupes identical in-flight GETs.
  useEffect(() => runWhenIdle(() => { prefetchApiData() }), [prefetchApiData])

  // Warm every view's chunk in the background, one per idle slot, so no
  // navigation (or opening Settings) ever waits on loading one. Queued behind
  // the data prefetch above. Re-runs when the account resolves so staff views
  // join the queue; anything already warmed is skipped.
  const account = useStore((s) => s.account)
  useEffect(() => preloadAllViews(account), [account])

  // Desktop app sign-in through the browser (lib/appLogin): the app opens this
  // site and waits. Signed out, start the Discord sign-in; once signed in,
  // AppLoginPrompt asks before anything is handed over.
  const [appLogin, setAppLogin] = useState(readAppLogin)
  useEffect(() => {
    if (!appLogin || account || getToken() || !claimAppLoginStart()) return
    void useStore.getState().loginWithDiscord().catch(() => setShowUserAuth(true))
  }, [appLogin, account, setShowUserAuth])

  // Warm the local library into the store during idle after boot, so the first
  // Library/Playlists open is instant instead of paying a cold disk read + IPC.
  // loadLibrary is idempotent (see its guard), so this never double-reads with
  // the tab-mount / auto-refresh calls — whichever runs first wins. Skipped when
  // the user has no library folders (nothing to read).
  useEffect(() => {
    if (!(window as any).electron || libraryFolders.length === 0) return
    const ric = (window as any).requestIdleCallback as undefined | ((cb: () => void) => number)
    const id = ric ? ric(() => loadLibrary()) : window.setTimeout(() => loadLibrary(), 1500)
    return () => { if (ric && (window as any).cancelIdleCallback) (window as any).cancelIdleCallback(id); else clearTimeout(id) }
    // Folders rarely change; re-warming when they do is harmless (guard skips it
    // if already loaded). loadLibrary identity is stable.
  }, [libraryFolders, loadLibrary])

  // Deliver any reports queued in a previous session. loadAccount also flushes
  // after login (to attach the token), but this covers a signed-out user whose
  // loadAccount returns early. No-op until the reporting endpoints exist.
  useEffect(() => { useStore.getState()._flushReports() }, [])

  const isElectron = navigator.userAgent.includes("Electron")

  const titleBarMenu = isElectron && !wrldFullscreen && appMenuPosition === 'title-bar'
  // While WRLD slides up, the box keeps the shape of the page left under it
  // (WRLD fills it absolutely either way). Taking it from activeView dropped
  // `scroll-under` and added the bar's padding mid-slide, so that page got
  // shorter and reflowed under WRLD (On this day lost a column).
  const scrollUnder = SCROLL_UNDER.includes(wrldUnder ?? activeView)
  // The in-flow classic bar on top (not the pill or the auto-hide bar, which
  // AutoHideNav floats). It sits over <main> so a view's backdrop can run up
  // behind it, the way the player bar floats over the bottom. The flat menu
  // (Settings → Navigation → Flat menu) floats over nothing: it docks to the
  // window edge in flow and the page sits beside it, as before glass chrome.
  const flatMenu = flatNav && navStyle !== 'pill'
  const topBarOverlay = sidebarPosition === 'top' && !flatMenu && !(!isMobile && (autoHideNav || navStyle === 'pill'))
  const underTopNav = UNDER_TOP_NAV.includes(wrldUnder ?? activeView)
  // On WRLD a docked left/right sidebar floats over <main> instead of sitting
  // beside it, so WRLD's scene runs behind it the way it runs under the top
  // bar; --nav-side-l / --nav-side-r say how much it covers and WrldView
  // insets its content by that. Not while WRLD slides up: the page left under
  // it keeps its shape (see scrollUnder).
  const sideOverlay = !isMobile && !autoHideNav && navStyle !== 'pill' && !flatMenu
    && (sidebarPosition === 'left' || sidebarPosition === 'right')
    && activeView === 'wrld' && !wrldUnder && !wrldFullscreen
  const viewBoxStyle: React.CSSProperties = {
    ...(scrollUnder ? null : { paddingBottom: activeView === 'wrld' ? 'var(--player-dock, 0px)' : 'var(--bottom-dock)' }),
    ...(topBarOverlay && !underTopNav ? { paddingTop: 'var(--nav-dock, 0px)' } : null),
  }
  // --nav-dock: how far the floating top bar reaches down (its drag strip and
  // the bar). 0 when the bar isn't floating, and on narrow windows, where the
  // bar is display: none.
  const navDockRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const root = document.documentElement
    const el = navDockRef.current
    if (!topBarOverlay || !el) { root.style.removeProperty('--nav-dock'); return }
    const publish = (): void => root.style.setProperty('--nav-dock', `${el.offsetHeight}px`)
    publish()
    const ro = new ResizeObserver(publish)
    ro.observe(el)
    return () => { ro.disconnect(); root.style.removeProperty('--nav-dock') }
  }, [topBarOverlay])

  const navSideRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const root = document.documentElement
    const el = navSideRef.current
    const prop = sidebarPosition === 'right' ? '--nav-side-r' : '--nav-side-l'
    if (!sideOverlay || !el) return
    const publish = (): void => root.style.setProperty(prop, `${el.offsetWidth}px`)
    publish()
    const ro = new ResizeObserver(publish)
    ro.observe(el)
    return () => { ro.disconnect(); root.style.removeProperty(prop) }
  }, [sideOverlay, sidebarPosition])

  return (
    <UserCardHost>
    <div className="app-shell flex flex-col h-dvh overflow-hidden">
      {/* What the glass chrome frosts: the playing cover, blurred, behind the
          whole window. */}
      <ErrorBoundary fallback={null}><AmbientBackdrop /></ErrorBoundary>
      {/* WRLD skin: WRLD's visualizer over that. Stays mounted on WRLD, which
          borrows its engine (lib/wrldSkinEngine) instead of building one. */}
      {wrldSkinViz && <ErrorBoundary fallback={null}><WrldSkinBackdrop /></ErrorBoundary>}
      {/* Reserved title bar — only when the app-menu button is parked here. A
          real row (not an overlay) so content flows BELOW it and the menu can
          never overlap a view's top-left corner. It carries the window's drag
          region; the fixed WindowControls/menu button sit within its height. */}
      {titleBarMenu && (
        // No fill or border of its own: it reads as part of the window, with
        // the glass sidebar and panes floating below it.
        <div
          className="shrink-0 h-9 flex items-center px-1 select-none"
          style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
        >
          <AppMenu variant="titlebar" />
        </div>
      )}
      {/* Frameless-window drag strip. Skipped only when the nav bar sits on
          top as a real in-flow bar (md+; it's hidden on narrow windows),
          which touches the window edge and carries its own strip. The pill
          and auto-hide bars float over the page and don't, so they keep it.
          Rendered before the nav in the DOM: the later of two overlapping
          app-region rects wins, so the pill's no-drag still punches through.
          ELECTRON_TITLEBAR_CLEARANCE_X clears the min/max/close buttons
          (132px). Left out on the terminal page, whose header is its own
          drag strip: Chromium takes app regions in paint order, and this
          z-20 strip paints over the whole view, so it swallowed the
          header's window dots whatever their no-drag said. */}
      {isElectron && appMenuPosition !== 'title-bar' && activeView !== 'terminal' && (
        <div
          className={`fixed top-0 left-0 right-0 h-7 z-20 select-none pointer-events-none ${sidebarPosition === 'top' && navStyle !== 'pill' && !autoHideNav ? 'md:hidden' : ''}`}
          style={{ WebkitAppRegion: 'drag', marginRight: ELECTRON_TITLEBAR_CLEARANCE_X } as React.CSSProperties}
        />
      )}
      {/* Sidebar stays first in the DOM; reverse variants place it visually
          on the right/bottom without reordering focus/tab order. */}
      <div className={`relative flex flex-1 overflow-hidden ${
        sidebarPosition === 'right' ? 'flex-row-reverse'
          : sidebarPosition === 'top' ? 'flex-col'
          : sidebarPosition === 'bottom' ? 'flex-col-reverse'
          : 'flex-row'
      }`}>
        {!isMobile && (autoHideNav || navStyle === 'pill')
          ? <AutoHideNav position={sidebarPosition} autoHide={autoHideNav && navStyle !== 'pill'} pill={navStyle === 'pill'}><Sidebar /></AutoHideNav>
          : topBarOverlay
            ? <div ref={navDockRef} className="absolute top-0 inset-x-0 z-30"><Sidebar /></div>
            // One wrapper either way (display: contents when docked), so
            // switching to the overlay doesn't remount the sidebar.
            : <div ref={navSideRef} className={sideOverlay ? `absolute inset-y-0 ${sidebarPosition === 'right' ? 'right-0' : 'left-0'} z-30 flex` : 'contents'}><Sidebar /></div>}
        <main className="flex-1 overflow-hidden flex flex-col relative">
          <div className="flex-1 overflow-hidden flex relative">
            {/* The view's own box. A view on SCROLL_UNDER runs under the
                floating player and pads its scroller (.pb-player); any other
                ends above it. */}
            <div
              ref={viewBoxRef}
              className={`flex-1 min-w-0 flex relative overflow-hidden ${scrollUnder ? 'scroll-under' : ''}`}
              style={viewBoxStyle}
            >
            <ErrorBoundary>
            <Suspense fallback={null}>
            {/* Holdable views live in their own keyed slots so toggling between
                "shown" and "hidden under the terminal" never remounts them.
                `contents` keeps the wrapper out of the flex layout. */}
            {/* ViewFade: each view fades/lifts in as it comes on screen. */}
            {HOLD_UNDER_TERMINAL.map((v) => (activeView === v || heldView === v || wrldUnder === v) && (
              <ViewFade key={v} view={v} active={activeView === v || wrldUnder === v}
                swap={v === activeView ? swapDirRef.current : 0} wholePageSwap={isWholePageSwap(fromViewRef.current, v)}>
                {v === 'editor' ? <EditorPage />
                  : v === 'contributor' ? <ContributorPage />
                  : v === 'playlists' ? <PlaylistsView />
                  : <ChatView />}
              </ViewFade>
            ))}
            {keepStudio && (
              <div className={activeView === 'studio' || wrldUnder === 'studio' ? 'contents' : 'hidden'}>
                <SessionMakerView />
              </div>
            )}
            {/* Opening WRLD from the player bar keeps the page you were on
                mounted under it while WRLD slides up (lib/wrldExpand.ts). WRLD
                fills the box absolutely, with its own Suspense, so that page
                stays on screen while WRLD's chunk loads. */}
            {shownViews.map((v) => (
            <ViewFade key={v} view={v} active swap={v === activeView ? swapDirRef.current : 0}
              wholePageSwap={isWholePageSwap(fromViewRef.current, v)}>
              {v === 'wrld' ? (
                <div className={`absolute inset-0 flex ${wrldUnder ? 'z-10' : wrldOver ? 'z-10 pointer-events-none' : ''}`}>
                  <Suspense fallback={null}><WrldView /></Suspense>
                </div>
              ) : renderView(v)}
            </ViewFade>
            ))}
            </Suspense>
          </ErrorBoundary>
            </div>
            <SidePanels nowPlaying={showNowPlaying && activeView !== 'wrld' && activeView !== 'studio'} queue={showQueue && activeView !== 'wrld' && activeView !== 'studio'} />
          </div>
          {/* Inside <main>: the desktop bar floats over the bottom of this
              area (views and side panels), clear of the sidebar. The phone
              bar stays an in-flow row below the views. */}
          <ErrorBoundary fallback={<div className="h-20 shrink-0 border-t border-[var(--border)] flex items-center justify-center text-text-muted text-xs">Player crashed — reload the app to restore playback controls.</div>}>
            <Player />
          </ErrorBoundary>
        </main>
      </div>
      {/* Everything below is a loose sibling of the main content rather than a
          child of the pane boundary above, so an uncaught render error here
          used to unmount the entire app (a blank window). Each gets its own
          boundary: the chrome keeps a compact inline notice, the invisible
          background workers fail silently, and the modals/overlays show a
          centered, dismissible card. */}
      <ErrorBoundary fallback={null}><RadioFmPlayer /></ErrorBoundary>
      <ErrorBoundary fallback={null}><RadioVotePopup /></ErrorBoundary>
      <ErrorBoundary fallback={null}><DiscordRpcSync /></ErrorBoundary>
      <ErrorBoundary fallback={null}><LastfmScrobbler /></ErrorBoundary>
      <ErrorBoundary fallback={null}><NowPlayingSharer /></ErrorBoundary>
      <ErrorBoundary fallback={null}><NewsNotifier /></ErrorBoundary>
      <ErrorBoundary fallback={null}><SongCommentNotifier /></ErrorBoundary>
      <ErrorBoundary fallback={null}><LoreSuggestionNotifier /></ErrorBoundary>
      <ErrorBoundary fallback={null}><RatePrompt /></ErrorBoundary>
      <ErrorBoundary fallback={null}><SnippetViewerHost /></ErrorBoundary>
      <ErrorBoundary fallback={null}><CoverViewerHost /></ErrorBoundary>
      <ErrorBoundary fallback={null}><LyricLineMenuHost /></ErrorBoundary>
      <ErrorBoundary fallback={null}><BroadcastNotifier /></ErrorBoundary>
      <ErrorBoundary fallback={null}><AppToastHost /></ErrorBoundary>
      <AskFirstHost />
      <ErrorBoundary fallback={null}><TrackDropDock /></ErrorBoundary>
      <ErrorBoundary fallback={null}><DevicesPanel /></ErrorBoundary>
      <ErrorBoundary fallback={null}><ServiceDownBanner /></ErrorBoundary>
      <ErrorBoundary fallback={null}><RunnerGame /></ErrorBoundary>
      <ErrorBoundary fallback={null}><DebugRecordingPill /></ErrorBoundary>
      <ErrorBoundary fallback={null}><ChatNotificationBanner /></ErrorBoundary>
      <ErrorBoundary fallback={null}><BottomNav /></ErrorBoundary>
      {showSettings && (
        <ErrorBoundary variant="overlay" onDismiss={() => setShowSettings(false)}>
          <Suspense fallback={null}><Settings /></Suspense>
        </ErrorBoundary>
      )}
      {showDiagnostics && (
        <ErrorBoundary variant="overlay" onDismiss={() => setShowDiagnostics(false)}>
          <Suspense fallback={null}><DiagnosticsModal /></Suspense>
        </ErrorBoundary>
      )}
      {debugLogOpen && (
        <ErrorBoundary variant="overlay" onDismiss={() => useDebugLogViewer.getState().close()}>
          <Suspense fallback={null}><DebugLogViewer /></Suspense>
        </ErrorBoundary>
      )}
      {partyOpen && (
        <ErrorBoundary variant="overlay" onDismiss={closePartyDialog}>
          <Suspense fallback={null}><PartyDialog /></Suspense>
        </ErrorBoundary>
      )}
      {showUserAuth && (
        <ErrorBoundary variant="overlay" onDismiss={() => setShowUserAuth(false)}>
          <UserAuthModal onClose={() => setShowUserAuth(false)} />
        </ErrorBoundary>
      )}
      <ErrorBoundary fallback={null}><Suspense fallback={null}><LoginApprovalPrompt /></Suspense></ErrorBoundary>
      {appLogin && account && <ErrorBoundary fallback={null}><Suspense fallback={null}><AppLoginPrompt request={appLogin} onClose={() => setAppLogin(null)} /></Suspense></ErrorBoundary>}
      <ErrorBoundary variant="overlay"><ReportModal /></ErrorBoundary>
      <ErrorBoundary variant="overlay"><CoverArtSubmitModal /></ErrorBoundary>
      <ErrorBoundary variant="overlay"><CommunityEditSubmitModal /></ErrorBoundary>
      <ErrorBoundary variant="overlay"><FootageSubmitModal /></ErrorBoundary>
      <ErrorBoundary variant="overlay"><SubmitChooserModal /></ErrorBoundary>
      <ErrorBoundary variant="overlay"><LibraryToolsModal /></ErrorBoundary>
      <ErrorBoundary variant="overlay"><ConvertFormatModal /></ErrorBoundary>
      <ErrorBoundary variant="overlay"><BulkEditModal /></ErrorBoundary>
      <ErrorBoundary variant="overlay"><UrlImportModal /></ErrorBoundary>
      {lyricsGenOpen && (
        <ErrorBoundary variant="overlay" onDismiss={() => useStore.getState().closeLyricsGen()}>
          <LyricsGenModal />
        </ErrorBoundary>
      )}
      {syncOpen && (
        <ErrorBoundary variant="overlay" onDismiss={() => useCatalogSync.getState().setOpen(false)}>
          <SyncModal />
        </ErrorBoundary>
      )}
      {showRecognition && <ErrorBoundary variant="overlay"><Suspense fallback={null}><RecognitionModal /></Suspense></ErrorBoundary>}
      <ErrorBoundary fallback={null}><InstallPrompt /></ErrorBoundary>
      <ErrorBoundary fallback={null}><CookieNotice /></ErrorBoundary>
      <ErrorBoundary fallback={null}><DonationNotice /></ErrorBoundary>
      <ErrorBoundary variant="overlay"><GlobalSongInfoHost /></ErrorBoundary>
      <ErrorBoundary fallback={null}><DownloadManager /></ErrorBoundary>
      {quickOpen && (
        <ErrorBoundary variant="overlay" onDismiss={() => useQuickOpen.getState().hide()}>
          <QuickOpen />
        </ErrorBoundary>
      )}
      {shortcutsOpen && (
        <ErrorBoundary variant="overlay" onDismiss={() => useShortcutsSheet.getState().hide()}>
          <ShortcutsSheet />
        </ErrorBoundary>
      )}
      {showNotifications && (
        <ErrorBoundary variant="overlay" onDismiss={() => setShowNotifications(false)}>
          <NotificationCenter />
        </ErrorBoundary>
      )}
      {/* WRLD has the same chat in its FM panel, so the pop-up waits there. */}
      {fmChatOpen && activeView !== 'wrld' && (
        <ErrorBoundary variant="overlay" onDismiss={() => useRadioChatStore.getState().setPopupOpen(false)}>
          <FmChatPopup />
        </ErrorBoundary>
      )}
      {/* Rendered last on purpose: Chromium builds the frameless window's
          draggable region in DOM order (drag rects unite, no-drag rects
          subtract, later entries win). The buttons' no-drag carve-out must
          come after any drag strip that can extend under them — with the nav
          on top/right, the sidebar's strip does, and when this rendered first
          clicking min/max/close dragged the window instead. */}
      {/* The title-bar menu is rendered inside its reserved row above (not
          here) so content flows below it; the 'sidebar' option renders it
          inside Sidebar. WindowControls stays last — Chromium builds the
          draggable region in DOM order, so its no-drag carve-out must come
          after every drag strip that can extend under the buttons. */}
      {isElectron && !wrldFullscreen && <WindowControls />}
      <ErrorBoundary fallback={null}><SandboxNotch /></ErrorBoundary>
    </div>
    </UserCardHost>
  )
}
