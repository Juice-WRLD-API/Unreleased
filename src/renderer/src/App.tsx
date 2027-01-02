import React, { useEffect, useLayoutEffect, useRef, useState, Suspense } from 'react'
import { startNavHere, useStore, useStorePick } from './store/useStore'
import { nav } from './lib/navHistory'
import { pressBack } from './lib/pressBack'
import { wrldBehindPages } from './lib/skins'
import { effectsReduced } from './lib/reduceEffects'
import { useRadioChatStore } from './store/radioChatStore'
import { useLibraryTools } from './store/libraryToolsStore'
import { setToken, getToken, trackIdToSongId } from './lib/userApi'
import { claimAppLoginStart, readAppLogin } from './lib/appLogin'
import { startPresence } from './lib/presenceApi'
import { useThemeEffects } from './lib/themeEffects'
import { runWhenIdle, isStandalonePWA } from './lib/platform'
import { startOfflineDownloads } from './lib/offlineDownloads'
import { applySeo } from './lib/seo'
import { orderedNavItems, isNavItemVisible } from './lib/navItems'
import { hasChatAccess } from './lib/chatAccess'
import { useIsMobile, isMobileViewport } from './hooks/useIsMobile'
import ViewSkeleton from './components/ViewSkeleton'
import { ViewType } from './types'
import { ADMIN_PATH_TABS } from './hooks/useAdminQueue'
import { useAndroidBackButton } from './hooks/useAndroidBackButton'
import { collapseWrld, useWrldCollapsing, wrldOpenedFrom } from './lib/wrldExpand'
import ViewFade from './components/ViewFade'
import { captureLeaving, dashboardSwap, isWholePageSwap, reducedMotion } from './lib/dashboardSwap'

// Minimum gap between window-focus-triggered refetches (playlists, news) -
// alt-tabbing back and forth shouldn't refire a request on every focus event.
const FOCUS_REFRESH_MIN_INTERVAL_MS = 60 * 1000

// Views that stay mounted (hidden) underneath the terminal so their local
// state survives opening and closing it. Only form-like views with no
// route-driven side effects - Admin pushes its own history entries and Heardle/
// Wordle play audio, so those are left to remount.
const HOLD_UNDER_TERMINAL: ViewType[] = ['editor', 'contributor', 'playlists', 'settings', 'chat']

// Mobile views that run their scrollers under the floating glass dock (tab bar
// + mini player) and pad their own ends for it (.pb-dock). Every other view
// gets that room reserved on `main` instead, so its layout ends above the dock
// exactly as it did when the dock took up space in the column.
const MOBILE_SCROLL_UNDER: ViewType[] = ['home', 'playlists', 'albums', 'liked', 'api-tracker', 'api-files', 'settings', 'stats', 'docs', 'people', 'collabs', 'catalogue-stats', 'song-web', 'statistics']
// Of those, the ones whose large title draws under the status bar: their own
// nav bar pads itself by --top-inset (mobile/NavBar). Tracker and Files keep
// the reserved strip - their search and tabs stay pinned at the top.
const MOBILE_BLEED_TOP: ViewType[] = ['home', 'playlists', 'settings', 'stats', 'docs', 'people', 'collabs', 'catalogue-stats', 'song-web']

const BROWSE_SWAP_VIEWS: ViewType[] = ['api-tracker', 'api-files', 'playlists']

// Views whose content scrolls under the floating glass player. Each pads its
// main scroller(s) with `.pb-player` (and lifts a `sticky bottom-0` bar with
// `.sticky-dock`). Every other view simply ends above the player, so a view
// left off this list never has anything hidden under it.
// Home and the staff dashboards are on it so their scrollers reach the window
// bottom: ending at the bar's top edge clipped the tiles' drop shadows into a
// hard line beside the bar.
const SCROLL_UNDER: ViewType[] = ['home', 'editor-profile', 'contributor-profile', 'playlists', 'albums', 'liked', 'api-tracker', 'api-files', 'news', 'stats', 'docs', 'shared-playlist', 'public-profile', 'track', 'status', 'grails', 'lore', 'socials', 'community', 'groupbuys', 'people', 'collabs', 'community-works', 'catalogue-stats', 'statistics', 'charts', 'snippets', 'footage', 'covers', 'games', 'heardle', 'wordle', 'hilo', 'leakedfirst', 'beatcredit', 'buyin', 'tierlist', 'thanks']

function getViewFromPath(pathname: string): ViewType {
  if (pathname === '/library') return 'library'
  if (pathname === '/home') return 'home'
  // Desktop and installed apps land on Home; a mobile browser tab still gets
  // the Tracker. `/` is the canonical, indexed URL for the catalog
  // (lib/seo.ts) and Google crawls mobile-first, so a phone-width crawler
  // keeps seeing the catalog there rather than a personal dashboard -
  // applySeo also pins `/`'s metadata to the catalog entry regardless of
  // which view renders, so the root can never go noindex.
  if (pathname === '/') return isStandalonePWA() || !isMobileViewport() ? 'home' : 'api-tracker'
  if (pathname === '/discography' || pathname === '/tracker') return 'api-tracker'
  if (pathname.startsWith('/files')) return 'api-files'
  if (pathname === '/editor') return 'editor'
  if (pathname === '/contributor') return 'contributor'
  // '/admin' plus one path per admin section (see ADMIN_TAB_PATHS) - all of
  // them land on the same standalone admin console, just pre-selecting a
  // different tab; see the syncFromPath effect below for the tab half of it.
  if (pathname === '/admin' || pathname in ADMIN_PATH_TABS) return 'admin'
  if (pathname === '/editor-profile') return 'editor-profile'
  if (pathname === '/contributor-profile') return 'contributor-profile'
  if (pathname === '/liked') return 'liked'
  if (pathname === '/playlists' || pathname.startsWith('/playlists/join/')) return 'playlists'
  if (pathname === '/albums' || pathname === '/albums-admin') return 'albums'
  if (pathname === '/docs') return 'docs'
  if (pathname === '/wrld') return 'wrld'
  if (pathname === '/news' || pathname.startsWith('/news/')) return 'news'
  if (pathname === '/heardle') return 'heardle'
  if (pathname === '/wordle') return 'wordle'
  if (pathname === '/games') return 'games'
  if (pathname === '/hilo') return 'hilo'
  if (pathname === '/leaked-first') return 'leakedfirst'
  if (pathname === '/beat-credit') return 'beatcredit'
  if (pathname === '/buy-in') return 'buyin'
  if (pathname === '/tierlist') return 'tierlist'
  if (pathname === '/studio' || pathname === '/session-maker') return 'studio'
  if (pathname === '/wrapped' || pathname === '/dna') return 'stats'
  if (pathname === '/statistics') return 'statistics'
  if (pathname === '/download') return 'download'
  if (pathname === '/thank-you') return 'thanks'
  if (pathname === '/status') return 'status'
  if (pathname === '/grails') return 'grails'
  if (pathname === '/groupbuys') return 'groupbuys'
  if (pathname === '/people' || pathname.startsWith('/people/')) return 'people'
  if (pathname === '/collaborations') return 'collabs'
  if (pathname === '/community-works') return 'community-works'
  if (pathname === '/stats/catalogue') return 'catalogue-stats'
  if (pathname === '/web') return 'song-web'
  if (pathname === '/lore') return 'lore'
  if (pathname === '/socials') return 'socials'
  if (pathname === '/terms') return 'terms'
  if (pathname === '/privacy') return 'privacy'
  if (pathname === '/contribute' || pathname === '/community') return 'community'
  if (pathname === '/charts') return 'charts'
  if (pathname === '/snippets/footage') return 'footage'
  if (pathname === '/snippets') return 'snippets'
  if (pathname === '/covers') return 'covers'
  // Desktop shows Settings as a modal over Home (the store opens it from the URL).
  if (pathname === '/settings') return isMobileViewport() ? 'settings' : 'home'
  if (pathname === '/chat' || pathname.startsWith('/chat/')) return 'chat'
  if (pathname === '/terminal') return 'terminal'
  if (pathname.startsWith('/shared/')) return 'shared-playlist'
  if (/^\/track\/\d+\/?$/.test(pathname)) return 'track'
  if (pathname.startsWith('/u/')) return 'public-profile'
  if (pathname === '/auth/discord/callback') return 'api-tracker'
  return 'not-found'
}

import Sidebar from './components/Sidebar'
import AmbientBackdrop from './components/AmbientBackdrop'
import AutoHideNav from './components/AutoHideNav'
import BottomNav from './components/BottomNav'
import RadioFmPlayer from './components/RadioFmPlayer'
import RadioVotePopup from './components/RadioVotePopup'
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
import ReportModal from './components/ReportModal'
import InstallPrompt from './components/InstallPrompt'
import CookieNotice from './components/CookieNotice'
import DonationNotice from './components/DonationNotice'
import Player from './components/Player'
import NativeMediaSession from './components/NativeMediaSession'
import SidePanels from './components/SidePanels'
import ErrorBoundary from './components/ErrorBoundary'
import { lazyOverlay, lazyView } from './lib/lazyView'
import SandboxNotch from './components/SandboxNotch'
import MoreNavSheet from './components/MoreNavSheet'

// Everything off the startup path loads on first navigation instead of
// inflating the initial bundle - including Playlists and Files, which are big
// enough (~5.8k and ~2.6k lines across their desktop/mobile halves) that
// shipping them to every visitor of the Tracker landing page was most of the
// eager bundle. Definitions live in lib/lazyViews so the nav chrome can warm a
// chunk on hover/tap without importing this file; preloadView is the warmer.
import {
  ApiTrackerView, EditorPage, AdminPage, SharedPlaylistView, PublicProfileView, EditorProfileView, NotFoundView,
  DocsPage, WrldView, AlbumsView, NewsView, HeardleView, WordleView, TierlistView, SessionMakerView,
  StatsView, StatisticsView, DownloadAppView, ThankYouView, StatusView, GroupBuysView, GrailsView, CommunityView, LoreView, SocialsView, PeopleView, CollaborationsView, CommunityWorksView, CatalogueStatsView, SongWebView, ChartsView, LegalView, GamesHomeView, CatalogueGameView, SnippetsView, CoversView, ContributorPage,
  ContributorProfileView, HomeView, Settings, PlaylistsView, ApiFilesView,
  LikedSongsView, DiagnosticsModal, ChatView, TerminalPage, TrackView, LibraryTab, preloadView,
} from './lib/lazyViews'
import { useChatBootstrap } from './hooks/useChatBootstrap'
import { startLyricsJobWatch } from './lib/lyricsJobWatch'
import { startOutageMonitor } from './lib/serviceStatus'
import { watchGoneCovers } from './lib/goneCovers'
import { startPartySocket } from './lib/partySocket'
import { useQuickOpen } from './store/quickOpenStore'
import { useShortcutsSheet } from './store/shortcutsStore'
import { startPartySync } from './lib/partySync'
import { startDeviceSync } from './lib/deviceSync'
import { partyCodeFrom, takePartyInvite } from './lib/partyApi'
import { closePartyDialog, openPartyDialog, usePartyStore } from './store/partyStore'
import { takePlaylistInvite } from './lib/playlistInvitePending'
import { startAutoplay } from './lib/autoplay'

// Overlays that only mount while open - fetched on first open rather than
// shipped to every visitor in the startup bundle.
import { UserCardHost } from './components/chat/UserCard'
const UserAuthModal = lazyOverlay(() => import('./components/UserAuthModal'))
const DebugLogViewer = lazyView(() => import('./components/DebugLogViewer'))
const RecognitionModal = lazyView(() => import('./components/RecognitionModal'))
const PartyDialog = lazyView(() => import('./components/PartyDialog'))
const LoginApprovalPrompt = lazyView(() => import('./components/LoginApprovalPrompt'))
const AppLoginPrompt = lazyView(() => import('./components/AppLoginPrompt'))
// Donors and administrators only - fetched the first time it opens.
const LyricsGenModal = lazyOverlay(() => import('./components/LyricsGenModal'))
const CoverArtSubmitModal = lazyOverlay(() => import('./components/CoverArtSubmitModal'))
const CommunityEditSubmitModal = lazyOverlay(() => import('./components/CommunityEditSubmitModal'))
const FootageSubmitModal = lazyOverlay(() => import('./components/FootageSubmitModal'))
const SubmitChooserModal = lazyOverlay(() => import('./components/SubmitChooserModal'))
const LibraryToolsModal = lazyOverlay(() => import('./components/LibraryToolsModal'))
const BulkEditModal = lazyOverlay(() => import('./components/BulkEditModal'))
const UploadManager = lazyOverlay(() => import('./components/UploadManager'))
const NotificationCenter = lazyOverlay(() => import('./components/NotificationCenter'))
const FmChatPopup = lazyOverlay(() => import('./components/FmChatPopup'))
const GlobalSongInfoHost = lazyOverlay(async () => ({ default: (await import('./components/SongInfoModal')).GlobalSongInfoHost }))
const QuickOpen = lazyOverlay(() => import('./components/QuickOpen'))
const ShortcutsSheet = lazyOverlay(() => import('./components/ShortcutsSheet'))
// The WRLD skin's visualizer behind every page - fetched once that skin is on.
const WrldSkinBackdrop = lazyOverlay(() => import('./components/WrldSkinBackdrop'))



export default function App(): JSX.Element {
  useAndroidBackButton()
  const { loadLibrary, loadOfflineLibrary, scanLibrary, libraryAutoRefresh, libraryFolders } = useStorePick(
    'loadLibrary', 'loadOfflineLibrary', 'scanLibrary', 'libraryAutoRefresh', 'libraryFolders')
  useEffect(() => runWhenIdle(() => {
    void loadLibrary()
    void loadOfflineLibrary().then(() => useStore.getState().syncOfflinePlaylists())
  }), [loadLibrary, loadOfflineLibrary])
  useEffect(() => {
    const sync = (): void => { void useStore.getState().syncOfflinePlaylists() }
    const onVisible = (): void => { if (document.visibilityState === 'visible') sync() }
    document.addEventListener('visibilitychange', onVisible)
    const interval = setInterval(sync, 15 * 60 * 1000)
    return () => { document.removeEventListener('visibilitychange', onVisible); clearInterval(interval) }
  }, [])
  useEffect(() => {
    if (!libraryAutoRefresh || libraryFolders.length === 0) return
    void loadLibrary().then(() => scanLibrary())
    const onVisible = (): void => { if (document.visibilityState === 'visible') void scanLibrary() }
    document.addEventListener('visibilitychange', onVisible)
    const interval = setInterval(() => { void scanLibrary() }, 15 * 60 * 1000)
    return () => { document.removeEventListener('visibilitychange', onVisible); clearInterval(interval) }
  }, [libraryAutoRefresh, libraryFolders, loadLibrary, scanLibrary])
  const showRecognition = useStore((s) => s.showRecognition)
  const fmChatOpen = useRadioChatStore((s) => s.popupOpen)
  const quickOpen = useQuickOpen((s) => s.open)
  const shortcutsOpen = useShortcutsSheet((s) => s.open)
  const { showNowPlaying, showQueue, showSettings, setShowSettings, showDiagnostics, setShowDiagnostics, showUploadManager, setShowUploadManager, showNotifications, setShowNotifications, activeView, previousView, sidebarPosition, navStyle, autoHideNav, loadAccount, completeDiscordLogin, showUserAuth, setShowUserAuth, prefetchApiData, refreshPlaylists, heroBleedTop, navOrder, navVisibility, activeChannel, bulkEdit, infoSongId, flatNav } = useStorePick(
    'showNowPlaying', 'showQueue', 'showSettings', 'setShowSettings', 'showDiagnostics', 'setShowDiagnostics', 'showUploadManager', 'setShowUploadManager', 'showNotifications', 'setShowNotifications', 'activeView', 'previousView', 'sidebarPosition', 'navStyle', 'autoHideNav', 'loadAccount', 'completeDiscordLogin', 'showUserAuth', 'setShowUserAuth', 'prefetchApiData', 'refreshPlaylists', 'heroBleedTop', 'navOrder', 'navVisibility', 'activeChannel', 'bulkEdit', 'infoSongId', 'flatNav')
  // What renders behind WRLD - WRLD is a full-screen overlay on top of
  // wherever you were (Spotify-style "now playing" sheet), not a real nav
  // destination, so dragging it down should reveal that page like a curtain
  // instead of empty space. Everywhere else this is just activeView itself.
  // Minimized: WRLD stays mounted over the page it left to while it slides down.
  const wrldCollapsing = useWrldCollapsing()
  const bgView = activeView === 'wrld' ? (previousView ?? 'api-tracker') : activeView
  // Opening the terminal from a view that holds unsaved local state (the song
  // editor's draft, a half-filled submission, an open playlist...) must not
  // unmount it - the terminal would otherwise swap it out of the ternary below,
  // and closing the terminal remounts it empty (the editor then sees "nothing
  // to edit" and bounces to its dashboard). Derived during render, not in an
  // effect, so the held view is never unmounted for even one commit.
  const heldViewRef = useRef<ViewType | null>(null)
  if (activeView === 'terminal') {
    if (previousView && HOLD_UNDER_TERMINAL.includes(previousView)) heldViewRef.current = previousView
  } else if (activeView !== heldViewRef.current) {
    heldViewRef.current = null
  }
  const heldView = heldViewRef.current
  // The WRLD skin's moving backdrop. Off with effects reduced: the blurred
  // cover stays, and WRLD draws its own visualizer only while it's open.
  const wrldSkinViz = useStore((s) => wrldBehindPages(s.theme, s.gradientsEnabled) && !effectsReduced(s.reduceEffects))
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
    const dir = isMobileViewport() ? 0 : dashboardSwap(from, activeView, useStore.getState().navOrder)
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
  // Any submit dialog, or the Submit picker that leads to them.
  const submitOpen = useStore((s) => s.coverArtModal !== null || s.communityEditModal || s.footageSubmitModal || s.submitChooser)
  const libraryToolsOpen = useLibraryTools((s) => s.open !== null)
  useThemeEffects()
  useChatBootstrap()
  // Seed auth token from env in local dev only - import.meta.env.DEV is false in production
  // builds, so this never runs for real users even if the token is baked into the bundle.
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const devToken = import.meta.env.VITE_AUTH_TOKEN as string | undefined
    if (devToken) { setToken(devToken); loadAccount() }
  }, [])

  // Sync view from URL on mount + handle back/forward
  useEffect(() => {
    const syncFromPath = (state?: unknown): void => {
      // The embedded admin panel inside the editor/manager profile pushes
      // its own history entries (see EditorProfileView's openAdmin/exitAdmin)
      // tagged `{ view: 'editor-profile' }` so its section deep links (e.g.
      // /users) have a real, shareable URL without actually leaving that
      // page - activeView never changed to 'admin' when those were pushed,
      // so a back/forward through them must not reroute here either; that
      // component's own popstate listener handles resyncing its embedded
      // panel instead.
      if (state && typeof state === 'object' && (state as { view?: string }).view === 'editor-profile') return
      // Listening parties are a pop-up: /party and invite links (/party/<code>)
      // open it over Home. The code leaves the address bar at once, or Leave
      // followed by a reload would rejoin.
      const path = window.location.pathname
      if (path === '/party' || path.startsWith('/party/')) {
        openPartyDialog(partyCodeFrom(path))
        window.history.replaceState(window.history.state, '', '/home')
        useStore.setState({ activeView: 'home' })
        return
      }
      const view = getViewFromPath(path)
      // The song page reads its id from the store (see openSongPage).
      const show = (): void => {
        if (view === 'track') useStore.setState({ activeView: view, songPageId: Number(path.split('/')[2]) })
        else if (view === 'public-profile') useStore.setState({ activeView: view, publicProfileId: Number(path.split('/')[2]) || null })
        else useStore.setState({ activeView: view })
      }
      // The browser's Back out of a WRLD opened from the player bar slides it
      // down, like its own arrow.
      const s = useStore.getState()
      if (s.activeView === 'wrld' && view === wrldOpenedFrom() && !s.wrldFullscreen) collapseWrld(view, show)
      else show()
      // Playlists keeps its open playlist selected across tab switches (it
      // doesn't unmount cleanly otherwise), so a mount-time read of ?id=
      // alone can't catch a bare back/forward navigation while already on
      // the tab - resync it here too, same as the view itself.
      if (window.location.pathname === '/playlists') {
        const id = new URLSearchParams(window.location.search).get('id')
        useStore.setState({ playlistsSelectedId: id ? Number(id) : null })
      }
      // Same idea for Admin's own per-section deep links (/users, /security,
      // ...) - land on the section the URL names, or the base queue for
      // plain /admin and for a back/forward hop that leaves the console
      // entirely (activeAdminTab only matters while view === 'admin').
      if (view === 'admin') {
        useStore.setState({ activeAdminTab: ADMIN_PATH_TABS[window.location.pathname] ?? null })
      }
    }
    syncFromPath()
    startNavHere()
    // First, so whatever the pages change on it counts as that step.
    window.addEventListener('popstate', nav.browserStep, true)
    const onPopState = (e: PopStateEvent): void => syncFromPath(e.state)
    window.addEventListener('popstate', onPopState)
    return () => {
      window.removeEventListener('popstate', nav.browserStep, true)
      window.removeEventListener('popstate', onPopState)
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

  // Give each route its own title/description/canonical. Web only - no-op in
  // the desktop app, including electron:dev (see lib/seo.ts).
  useEffect(() => { applySeo(activeView) }, [activeView])

  // For Settings -> App -> Start on -> Where you left off.

  // Lyrics jobs the user started notify them here when they finish.
  useEffect(() => startLyricsJobWatch(), [])

  // Watches for juicewrldapi.com going down (banner, Status page).
  useEffect(() => startOutageMonitor(), [])

  // Covers people picked that were moved or deleted since.
  useEffect(() => watchGoneCovers(), [])

  // Listening now: a heartbeat with the playing song every 30 s while the tab
  // is visible. A song change is reported within seconds.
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

  // Listening parties: rejoin the one this browser was in, and keep the player in step.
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
        // A listening-party or collaborative-playlist invite opened signed out
        // comes back to where it was.
        const invite = takePartyInvite()
        const playlistInvite = invite ? '' : takePlaylistInvite()
        window.history.replaceState({}, '', invite ? '/home' : playlistInvite ? `/playlists/join/${playlistInvite}` : '/discography')
        useStore.setState({ activeView: invite ? 'home' : playlistInvite ? 'playlists' : 'api-tracker' })
        if (invite) openPartyDialog(invite)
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

  // Re-fetch playlists on window focus - playlist edits made elsewhere (the
  // web player, another device, or a playlist saved from a shared link) don't
  // otherwise reach this window until it's restarted. refreshPlaylists() is a
  // no-op while signed out. Throttled so alt-tabbing back and forth doesn't
  // refire the request on every focus - only refetch if it's actually been a
  // while since the last one.
  useEffect(() => {
    let lastRun = 0
    const onFocus = (): void => {
      const now = Date.now()
      if (now - lastRun < FOCUS_REFRESH_MIN_INTERVAL_MS) return
      lastRun = now
      refreshPlaylists()
    }
    window.addEventListener('focus', onFocus)
    const onVisible = (): void => { if (document.visibilityState === 'visible') onFocus() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refreshPlaylists])

  // Warm the Tracker/Files offline cache on startup (public data - no auth
  // needed), so those views are ready before the user first opens them.
  // Deferred to idle: none of it is needed to paint, and running it in the
  // mount commit put four requests in front of the ones the visible view was
  // making at that same moment. Overlap with those is still free - apiRequest
  // dedupes identical in-flight GETs.
  useEffect(() => runWhenIdle(() => { prefetchApiData() }), [prefetchApiData])

  // Downloaded playlists (installed iOS app only): read back what's saved so
  // the Player can play it, then bring the downloads up to date in the
  // background. It defers its own network work behind startup.
  useEffect(() => { startOfflineDownloads() }, [])

  // Warm the chunks for the nav destinations the user can actually reach, so
  // switching tabs doesn't wait on a download. Scheduled at a longer idle
  // timeout than the data prefetch above so it queues behind it - a chunk for
  // a view nobody has asked for yet must never get in front of the requests
  // the visible view is making right now.
  //
  // Driven by the user's own menu (order + show/hide), not a fixed list: a
  // tab they've hidden isn't somewhere they navigate, so downloading it would
  // be pure waste. Capped, and skipped entirely on Data Saver / 2G - see
  // preloadView. The active view is already loaded by definition. Staff-only
  // tabs (Chat) count once the account resolves as staff, same as the Sidebar.
  const chatAllowed = useStore((s) => hasChatAccess(s.account))
  useEffect(() => runWhenIdle(() => {
    orderedNavItems(navOrder, chatAllowed)
      .filter((i) => isNavItemVisible(i, navVisibility, false) && i.view !== activeView)
      .slice(0, 4)
      .forEach((i) => preloadView(i.view))
  }, 4000), [navOrder, navVisibility, activeView, chatAllowed])

  // Settings is a nav control, not a nav item, so the pass above never warms
  // it - and on mobile the only other warm-up is pointerdown, which buys a few
  // tens of ms. It's reachable from every view, so warm it unconditionally.
  useEffect(() => runWhenIdle(() => preloadView('settings'), 4000), [])

  // The terminal is hidden from the nav by default, so the pass above never
  // warms it - but admins reach it by hotkey, where a chunk download would
  // read as lag. Warm it as soon as the account resolves as an admin.
  const isAdmin = useStore((s) => !!s.account?.is_administrator)
  useEffect(() => {
    if (isAdmin) return runWhenIdle(() => preloadView('terminal'), 4000)
  }, [isAdmin])

  // Deliver any reports queued in a previous session. loadAccount also flushes
  // after login (to attach the token), but this covers a signed-out user whose
  // loadAccount returns early. No-op until the reporting endpoints exist.
  useEffect(() => { useStore.getState()._flushReports() }, [])

  const account = useStore((s) => s.account)
  // Desktop app sign-in through the browser (lib/appLogin): the app opens this
  // site and waits. Signed out, start the Discord sign-in; once signed in,
  // AppLoginPrompt asks before anything is handed over.
  const [appLogin, setAppLogin] = useState(readAppLogin)
  useEffect(() => {
    if (!appLogin || account || getToken() || !claimAppLoginStart()) return
    void useStore.getState().loginWithDiscord().catch(() => setShowUserAuth(true))
  }, [appLogin, account, setShowUserAuth])

  const scrollUnder = !isMobile && SCROLL_UNDER.includes(bgView)
  // On WRLD a docked left/right sidebar floats over <main> instead of sitting
  // beside it, so WRLD's scene runs behind it; --nav-side-l / --nav-side-r say
  // how much it covers and WrldView insets its content by that. The view box
  // is padded by the same amount, so the page kept mounted under WRLD keeps
  // its width and doesn't reflow when WRLD opens or closes.
  const wrldFullscreen = useStore((s) => s.wrldFullscreen)
  // The flat menu (Settings → Navigation → Flat menu) floats over nothing:
  // it docks to the window edge in flow and the page sits beside it.
  const flatMenu = flatNav && navStyle !== 'pill'
  const sideOverlay = !isMobile && !autoHideNav && navStyle !== 'pill' && !flatMenu
    && (sidebarPosition === 'left' || sidebarPosition === 'right')
    && activeView === 'wrld' && !wrldFullscreen
  const navSideRef = useRef<HTMLDivElement>(null)
  const navSideProp = sidebarPosition === 'right' ? '--nav-side-r' : '--nav-side-l'
  useLayoutEffect(() => {
    const root = document.documentElement
    const el = navSideRef.current
    if (!sideOverlay || !el) return
    const publish = (): void => root.style.setProperty(navSideProp, `${el.offsetWidth}px`)
    publish()
    const ro = new ResizeObserver(publish)
    ro.observe(el)
    return () => { ro.disconnect(); root.style.removeProperty(navSideProp) }
  }, [sideOverlay, navSideProp])

  return (
    <UserCardHost>
    <div className="app-shell flex flex-col overflow-hidden">
      <ErrorBoundary fallback={null}><AmbientBackdrop /></ErrorBoundary>
      {/* WRLD skin: WRLD's visualizer over that. Stays mounted on WRLD, which
          borrows its engine (lib/wrldSkinEngine) instead of building one. */}
      {wrldSkinViz && !isMobile && <ErrorBoundary fallback={null}><WrldSkinBackdrop /></ErrorBoundary>}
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
          // One wrapper either way (display: contents when docked), so
          // switching to the overlay doesn't remount the sidebar. z-40: over
          // WRLD's z-30 overlay inside <main>.
          : <div ref={navSideRef} className={sideOverlay ? `absolute inset-y-0 ${sidebarPosition === 'right' ? 'right-0' : 'left-0'} z-40 flex` : 'contents'}><Sidebar /></div>}
        <main
          className="flex-1 overflow-hidden flex flex-col relative"
          // Reserve the phone status-bar inset by default; a mobile view that
          // wants a hero image to bleed full-bleed behind its own header
          // (Playlists' detail screens) raises heroBleedTop and paints that
          // strip itself instead - see the store field's doc comment.
          //
          // Deliberately NOT conditioned on `activeView === 'wrld'`: bgView
          // (below) stays mounted and visible the whole time WRLD is open -
          // through the curtain-drag reveal, and permanently once WRLD closes
          // - so it needs this padding applied consistently regardless of
          // WRLD's state, or it visibly "nudges" into place the instant WRLD
          // finishes closing and this padding would otherwise reappear. WRLD
          // still gets its own full-bleed for free - its overlay below is
          // absolutely positioned, and an absolutely positioned element's
          // offsets resolve against the containing block's padding edge,
          // which sits before (outside) this padding, so no compensation is
          // needed there.
          // Mobile's nav bar is bottom-only (no per-platform top option any
          // more - see BottomNav), so on mobile this only ever depends on
          // heroBleedTop and the large-title views (MOBILE_BLEED_TOP).
          // sidebarPosition still gates it on desktop, where Sidebar itself
          // can sit at the top and already reserves the space.
          //
          // The bottom: the mobile dock floats over `main` rather than
          // sitting under it, so views that don't scroll beneath it get its
          // height reserved here instead.
          style={{
            paddingTop: (isMobile || sidebarPosition !== 'top' || autoHideNav || navStyle === 'pill') && !heroBleedTop
              && !(isMobile && MOBILE_BLEED_TOP.includes(bgView))
              ? 'var(--top-inset)' : undefined,
            paddingBottom: isMobile && !MOBILE_SCROLL_UNDER.includes(bgView) ? 'var(--dock-h)' : undefined,
          }}
        >
          <div className="flex-1 overflow-hidden flex relative"
            style={sideOverlay ? { [sidebarPosition === 'right' ? 'paddingRight' : 'paddingLeft']: `var(${navSideProp}, 0px)` } : undefined}>
            {/* The view's own box. A view on SCROLL_UNDER runs under the
                floating player and pads its scroller (.pb-player); any other
                ends above it. */}
            <div
              ref={viewBoxRef}
              className={`flex-1 min-w-0 flex relative overflow-hidden ${scrollUnder ? 'scroll-under' : ''}`}
              style={isMobile || scrollUnder ? undefined : { paddingBottom: 'var(--bottom-dock)' }}
            >
            <ErrorBoundary>
            <Suspense fallback={<ViewSkeleton />}>
            {/* Holdable views live in their own keyed slots so toggling between
                "shown" and "hidden under the terminal" never remounts them.
                `contents` keeps the wrapper out of the flex layout. */}
            {/* ViewFade: each view fades/lifts in as it comes on screen. */}
            {HOLD_UNDER_TERMINAL.map((v) => (bgView === v || heldView === v) && (
              <ViewFade key={v} view={v} active={bgView === v}
                swap={!isMobile && v === bgView ? swapDirRef.current : 0} wholePageSwap={isWholePageSwap(fromViewRef.current, v)}>
                {v === 'editor' ? <EditorPage />
                  : v === 'contributor' ? <ContributorPage />
                  : v === 'playlists' ? <PlaylistsView />
                  : v === 'settings' ? <Settings />
                  : <ChatView />}
              </ViewFade>
            ))}
            {!HOLD_UNDER_TERMINAL.includes(bgView) && (
            <ViewFade key={bgView} view={bgView} active swap={isMobile ? 0 : swapDirRef.current}
              wholePageSwap={isWholePageSwap(fromViewRef.current, bgView)}>
              {bgView === 'home' ? <HomeView />
              : bgView === 'api-tracker' ? <ApiTrackerView />
              : bgView === 'api-files' ? <ApiFilesView />
              : bgView === 'library' ? <LibraryTab />
              : bgView === 'contributor-profile' ? <ContributorProfileView />
              : bgView === 'admin' ? <AdminPage />
              : bgView === 'liked' ? <LikedSongsView />
              : bgView === 'shared-playlist' ? <SharedPlaylistView />
              : bgView === 'track' ? <TrackView />
              : bgView === 'public-profile' ? <PublicProfileView />
              : bgView === 'editor-profile' ? <EditorProfileView />
              : bgView === 'docs' ? <DocsPage />
              : bgView === 'albums' ? <AlbumsView />
              : bgView === 'news' ? <NewsView />
              : bgView === 'heardle' ? <HeardleView />
              : bgView === 'wordle' ? <WordleView />
              : bgView === 'tierlist' ? <TierlistView />
              : bgView === 'studio' ? <SessionMakerView />
              : bgView === 'games' ? <GamesHomeView />
              : bgView === 'hilo' ? <CatalogueGameView game="hilo" />
              : bgView === 'leakedfirst' ? <CatalogueGameView game="leaks" />
              : bgView === 'beatcredit' ? <CatalogueGameView game="beats" />
              : bgView === 'buyin' ? <CatalogueGameView game="buyin" />
              : bgView === 'stats' ? <StatsView />
              : bgView === 'statistics' ? <StatisticsView />
              : bgView === 'download' ? <DownloadAppView />
              : bgView === 'thanks' ? <ThankYouView />
              : bgView === 'status' ? <StatusView />
              : bgView === 'groupbuys' ? <GroupBuysView />
              : bgView === 'people' ? <PeopleView />
              : bgView === 'collabs' ? <CollaborationsView />
              : bgView === 'community-works' ? <CommunityWorksView />
              : bgView === 'catalogue-stats' ? <CatalogueStatsView />
              : bgView === 'song-web' ? <SongWebView />
              : bgView === 'grails' ? <GrailsView />
              : bgView === 'lore' ? <LoreView />
              : bgView === 'socials' ? <SocialsView />
              : bgView === 'terms' ? <LegalView doc="terms" />
              : bgView === 'privacy' ? <LegalView doc="privacy" />
              : bgView === 'community' ? <CommunityView />
              : bgView === 'charts' ? <ChartsView />
              : bgView === 'snippets' ? <SnippetsView mode="snippets" />
              : bgView === 'footage' ? <SnippetsView mode="footage" />
              : bgView === 'covers' ? <CoversView />
              : bgView === 'terminal' ? <TerminalPage />
              : bgView === 'not-found' ? <NotFoundView />
              : <ApiTrackerView />}
            </ViewFade>
            )}
            </Suspense>
          </ErrorBoundary>
            </div>
            {/* WRLD is a full-screen overlay on top of bgView above, not a
                slot in that ternary - so bgView (whatever you had open before)
                stays mounted and visible underneath while WRLD drags down,
                curtain-style, instead of revealing empty space. */}
            {(activeView === 'wrld' || (wrldCollapsing && !isMobile)) && (
              <ErrorBoundary>
                <Suspense fallback={null}>
                  <div
                    // Mobile: pinned over the whole shell, not just `main`,
                    // so it covers the mini player and BottomNav too - both
                    // stay mounted underneath instead of being hidden while
                    // WRLD is open. Hiding them made `main` grow to full
                    // height for WRLD, so the curtain-drag revealed the page
                    // with no nav bar, and the bar (and the page reflowing to
                    // make room for it) only came back once collapse() ran
                    // after the slide-out. Sized off --app-height, same as
                    // .app-shell itself.
                    //
                    // Desktop: no compensation needed for main's padding
                    // here: an absolutely positioned element's offsets
                    // resolve against its containing block's padding edge,
                    // which sits BEFORE (outside) that padding - so `inset-0`
                    // already reaches the true top of `main` regardless of
                    // whatever padding-top `main` itself has. (An earlier
                    // version of this added a negative top offset to
                    // "compensate," which was wrong and clipped the top of
                    // WRLD - including its header row - behind `main`'s own
                    // overflow-hidden.)
                    className={isMobile ? 'fixed inset-x-0 top-0 z-30' : `absolute inset-0 z-30 ${activeView === 'wrld' ? '' : 'pointer-events-none'}`}
                    style={isMobile ? { height: 'var(--app-height)' } : undefined}
                  >
                    <WrldView />
                  </div>
                </Suspense>
              </ErrorBoundary>
            )}
            <SidePanels nowPlaying={!isMobile && showNowPlaying && activeView !== 'wrld'} queue={showQueue && activeView !== 'wrld'} />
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
      <ErrorBoundary fallback={null}><NativeMediaSession /></ErrorBoundary>
      <ErrorBoundary fallback={null}><RadioFmPlayer /></ErrorBoundary>
      <ErrorBoundary fallback={null}><RadioVotePopup /></ErrorBoundary>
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
      <ErrorBoundary fallback={null}><MoreNavSheet /></ErrorBoundary>
      {showSettings && !isMobile && (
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
      {showUploadManager && (
        <ErrorBoundary variant="overlay" onDismiss={() => setShowUploadManager(false)}>
          <UploadManager />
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
      {bulkEdit && <ErrorBoundary variant="overlay"><BulkEditModal /></ErrorBoundary>}
      {lyricsGenOpen && (
        <ErrorBoundary variant="overlay" onDismiss={() => useStore.getState().closeLyricsGen()}>
          <LyricsGenModal />
        </ErrorBoundary>
      )}
      {submitOpen && (
        <ErrorBoundary variant="overlay" onDismiss={() => { const s = useStore.getState(); s.closeCoverArtSubmit(); s.closeCommunityEditSubmit(); s.closeFootageSubmit(); s.closeSubmitChooser() }}>
          <CoverArtSubmitModal />
          <CommunityEditSubmitModal />
          <FootageSubmitModal />
          <SubmitChooserModal />
        </ErrorBoundary>
      )}
      {showRecognition && <ErrorBoundary variant="overlay"><Suspense fallback={null}><RecognitionModal /></Suspense></ErrorBoundary>}
      {libraryToolsOpen && (
        <ErrorBoundary variant="overlay" onDismiss={() => useLibraryTools.getState().close()}>
          <LibraryToolsModal />
        </ErrorBoundary>
      )}
      <ErrorBoundary fallback={null}><InstallPrompt /></ErrorBoundary>
      <ErrorBoundary fallback={null}><CookieNotice /></ErrorBoundary>
      <ErrorBoundary fallback={null}><DonationNotice /></ErrorBoundary>
      {infoSongId != null && <ErrorBoundary variant="overlay"><GlobalSongInfoHost /></ErrorBoundary>}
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
      <ErrorBoundary fallback={null}><SandboxNotch /></ErrorBoundary>
    </div>
    </UserCardHost>
  )
}
