import { useState, useEffect, useRef, ReactNode, ElementType, CSSProperties } from 'react'
import {
  X, Brush, Palette, Volume2, Zap, Clock, Info, Github, MessageCircle, PenLine, BookOpen, Eye, EyeOff, ChevronDown, Globe, RefreshCw, DownloadCloud, FolderOpen, FolderPlus, Monitor, BellOff, Minus, Loader2, Plus, AlignLeft, FileText, Trash2, Wrench, FlaskConical, PanelLeft, PanelRight, PanelTop, PanelBottom, Waves, Keyboard, RotateCcw, AppWindow, PictureInPicture2, Minimize2, ListOrdered, GripVertical, CloudUpload, Type, AlignCenter, Menu, Pencil, Upload, ScrollText, ShieldCheck, Disc, Images, Search, Cloud, Server, Home, AudioLines, SlidersHorizontal, Bell, Bug, House, Heart, User, Check,
  Activity, Lightbulb, Headphones, MonitorSpeaker, AudioWaveform, MessageSquareQuote, Star, Users,
} from 'lucide-react'
import VstPluginSettings from './VstPluginSettings'
import { useVstPlugins } from '../lib/vstPlugins'
import { DebugAnonymousToggle, DebugLogOpenButton, DebugRecordButton } from './DebugRecorder'
import { ADDRESSES as DONATION_ADDRESSES, AddressRow as DonationAddressRow } from './DonationNotice'
import VizControls from './VizControls'
import { useVizStore } from '../store/vizStore'
import AccountSettings, { type AccountPage } from './AccountSettings'
import { useStore, useStorePick, type SidebarPosition, type AppMenuPosition, type PopoutWindowKind } from '../store/useStore'
import { HOTKEY_ACTIONS, HOTKEY_CATEGORIES, effectiveBinding, effectiveGlobalBinding, comboTokens, eventToCombo, isGloballyRegistrable } from '../lib/hotkeys'
import { SKINS, getSkin, createCustomSkin, parseSkinFile } from '../lib/skins'
import { LENS_SUPPORTED } from '../lib/liquidLens'
import SkinEditorModal from './SkinEditorModal'
import { allFonts, addFontFile, addInstalledFont, FONT_ACCEPT } from '../lib/fonts'
import { deleteFont } from '../lib/fontActions'
import { useCustomFonts } from '../hooks/useCustomFonts'
import { orderedNavItems, isNavItemVisible, sideNavLayout, isSideNavLayout, DEFAULT_NAV_ORDER, DEFAULT_NAV_VISIBILITY, orderedNavControls, isNavControlAvailable, DEFAULT_NAV_CONTROL_ORDER, DEFAULT_NAV_CONTROL_VISIBILITY } from '../lib/navItems'
import { HOME_SECTIONS, DEFAULT_HOME_SECTION_VISIBILITY, isHomeSectionVisible } from '../lib/homeSections'
import { hasChatAccess } from '../store/chatStore'
import ChatDevices from './chat/ChatDevices'
import ChatKeyTransfer from './chat/ChatKeyTransfer'
import { DISCORD_INVITE_URL, isTrusted, staffProfileLabel, staffProfileView, showStaffProfile } from '../lib/userApi'
import { APP_VERSION, COMMIT_HASH, useCommitStatus } from '../lib/appVersion'
import { DEFAULT_JWAPI_BASE, JWAPI_BASE, getServerOverride, setServerOverride, getRouteRules, setRouteRules, cleanRouteRules, isIncompleteRouteRule, normalizeServerUrl, KNOWN_ROUTE_PREFIXES, type RouteRule } from '../lib/apiServers'
import { NOTIFICATION_SOUNDS, getNotificationSoundId, setNotificationSoundId, playNotificationSound } from '../lib/notifications'
import { useLastfmConnect } from '../hooks/useLastfmConnect'
import { lastfmConfigured } from '../lib/lastfm'
import { cacheClearAll } from '../lib/apiCache'
import cdnService from '../lib/cdn'
import { formatBytes } from '../lib/format'
import { navigateMainWindow, attachToMainWindow } from '../lib/windowSync'
import type { ViewType } from '../types'
import LegalModal, { type LegalDoc } from './LegalModal'
import { ModalOverlay, LockToggle, useSandboxStore } from './Modal'
import EraCoversSection from './EraCoversSection'
import ThemedSelect from './ThemedSelect'
import ThemedColorPicker from './ThemedColorPicker'
import { Row, Toggle, SettingsGroup, SettingsLink, SettingsTitle } from './SettingsRow'
import { LOW_END_DEVICE, effectsReduced } from '../lib/reduceEffects'
import DesktopSettings from './DesktopSettings'
import { useContentMotion } from '../hooks/useContentMotion'
import { useSlidingIndicator } from '../hooks/useSlidingIndicator'
import { MotionDisclosure } from './MotionDisclosure'

const ACCENT_PRESETS = [
  '#1db954', '#7c3aed', '#2563eb', '#dc2626',
  '#ea580c', '#d97706', '#059669', '#db2777',
]

const APP_TEXT_SIZES: { label: string; value: number }[] = [
  { label: 'Small', value: 0.9 },
  { label: 'Default', value: 1 },
  { label: 'Large', value: 1.1 },
  { label: 'Larger', value: 1.2 },
]

// Swatches offered for the lyric line colors. The sung line wants bright,
// high-contrast tones; the rest want dimmer ones that still read against the
// WRLD tab's blurred cover art.
const LYRIC_ACTIVE_PRESETS = ['#ffffff', '#1db954', '#a78bfa', '#60a5fa', '#f472b6', '#facc15']
const LYRIC_INACTIVE_PRESETS = ['#9ca3af', '#6b7280', '#94a3b8', '#c4b5fd', '#7dd3fc', '#fda4af']

const LYRIC_TEXT_SIZES: { label: string; value: number }[] = [
  { label: 'Small', value: 0.85 },
  { label: 'Default', value: 1 },
  { label: 'Large', value: 1.2 },
  { label: 'Huge', value: 1.4 },
]

const NAV_POSITIONS: { id: SidebarPosition; label: string; icon: ElementType }[] = [
  { id: 'left', label: 'Left', icon: PanelLeft },
  { id: 'right', label: 'Right', icon: PanelRight },
  { id: 'top', label: 'Top', icon: PanelTop },
  { id: 'bottom', label: 'Bottom', icon: PanelBottom },
]

const APP_MENU_POSITIONS: { id: AppMenuPosition; label: string; icon: ElementType }[] = [
  { id: 'sidebar', label: 'Side menu', icon: PanelLeft },
  { id: 'title-bar', label: 'Title bar', icon: PanelTop },
  { id: 'hidden', label: 'Hidden', icon: EyeOff },
]

// The detached pop-out windows the user can turn on/off individually. Order =
// display order. `sub` only where a kind behaves differently from the default
// "opens in the main window when off".
const POPOUT_KINDS: { key: PopoutWindowKind; label: string; sub?: string }[] = [
  { key: 'settings', label: 'Settings' },
  { key: 'songInfo', label: 'Song info' },
  { key: 'editor', label: 'Song editor' },
  { key: 'localEditor', label: 'Local metadata editor' },
  { key: 'convert', label: 'Convert format' },
  { key: 'profile', label: 'Profile', sub: 'Proposals, comp files, reports and admin in their own window' },
]

type UpdateState = 'idle' | 'checking' | 'available' | 'latest' | 'downloading' | 'downloaded' | 'error'
type Tab = 'account' | 'general' | 'appearance' | 'navigation' | 'playback' | 'lyrics' | 'connections' | 'desktop' | 'shortcuts' | 'library' | 'plugins' | 'app' | 'developer' | 'about'

// Older links name pages that were split up or merged: Feedback lives under
// About, and Preferences became General plus Navigation.
function tabFromLink(t: string): Tab {
  if (t === 'feedback') return 'about'
  if (t === 'preferences') return 'general'
  return t as Tab
}

// A hand-maintained index of every setting row, used by the search bar to
// jump straight to the tab a match lives on. `electronOnly`/`devOnly` mirror
// the same gates the rows themselves are rendered behind, so a search never
// offers to jump somewhere the tab doesn't actually exist.
// `page` is the Account sub-page a match lives on.
const SETTINGS_SEARCH_INDEX: { tab: Tab; label: string; sub?: string; electronOnly?: boolean; devOnly?: boolean; pluginsOnly?: boolean; page?: AccountPage }[] = [
  // Account
  { tab: 'account', label: 'Display name' },
  { tab: 'account', label: 'Profile photo' },
  { tab: 'account', label: 'Bio', page: 'profile' },
  { tab: 'account', label: 'Show listening history', sub: 'Visible to anyone with your profile link', page: 'profile' },
  { tab: 'account', label: 'Show public playlists', sub: 'Lists playlists already marked public', page: 'profile' },
  { tab: 'account', label: "Share what you're listening to", sub: "Shows the track you're currently playing on your profile", page: 'profile' },
  { tab: 'account', label: 'Hide me from Contribute', sub: 'Trusted accounts: stay off the contributors board', page: 'profile' },
  { tab: 'account', label: 'Username', sub: 'Choose or change the name you sign in with', page: 'security' },
  { tab: 'account', label: 'Password', sub: 'Add or change a password, Discord accounts too', page: 'security' },
  { tab: 'account', label: 'Two-factor authentication', sub: 'Whether sign-ins ask for an authenticator code', page: 'security' },
  { tab: 'account', label: 'Passkeys', sub: 'Sign in with your face, fingerprint, PIN, a security key or your phone', page: 'security' },
  { tab: 'account', label: 'Delete account', sub: 'Delete your account and everything on it for good', page: 'security' },
  { tab: 'account', label: 'Chat online status and read receipts', page: 'chat' },
  { tab: 'account', label: 'My cover art', sub: 'Cover art you submitted', page: 'uploads' },
  { tab: 'account', label: 'Artist folder', sub: 'Upload covers to your own folder, or apply to be an artist', page: 'uploads' },
  { tab: 'account', label: 'My remixes & edits', sub: 'Remixes and edits you submitted', page: 'uploads' },
  { tab: 'account', label: 'My CDN nodes', sub: 'Nodes linked to your account', page: 'uploads' },
  { tab: 'account', label: 'API keys', sub: 'Keys for scripts and integrations', page: 'developer' },
  { tab: 'account', label: 'Auth Token', sub: 'View and copy your account token', page: 'developer' },
  { tab: 'account', label: 'Log out' },
  // Appearance
  { tab: 'appearance', label: 'Skin', sub: 'Custom skin colors and presets' },
  { tab: 'appearance', label: 'Accent color' },
  { tab: 'appearance', label: 'App gradients', sub: 'Accent and cover colors washed behind the app and sidebar' },
  { tab: 'appearance', label: 'Control gradients', sub: 'Accent-tinted gradients on the player bar, toggle groups, search bars, badges, and menus' },
  { tab: 'appearance', label: 'Reduce effects', sub: 'Fewer blurs and animated backgrounds, for slow or laggy computers. Better performance on low-end machines' },
  { tab: 'appearance', label: 'Glass refraction', sub: 'The player bar and pill nav bend what passes under their edges, like real glass' },
  { tab: 'lyrics', label: 'Theme background in WRLD', sub: "Use the app's theme behind the WRLD tab instead of the playing song's cover" },
  { tab: 'lyrics', label: 'Old WRLD style', sub: "WRLD's own player and lyrics instead of the widgets" },
  { tab: 'lyrics', label: '999 FM in WRLD', sub: "A 999 FM card in WRLD's widgets while it's on: votes, suggestions and chat" },
  { tab: 'lyrics', label: 'Listening party in WRLD', sub: "A party card in WRLD: what's playing, who's in and the chat" },
  { tab: 'lyrics', label: 'Comments in WRLD', sub: "A card in WRLD with the playing song's comments, opened from WRLD's toolbar" },
  { tab: 'lyrics', label: 'Sound for 999 FM chat and votes', sub: 'Play the notification sound for new chat lines and when a vote starts' },
  { tab: 'appearance', label: 'Playlist header art', sub: "Blurred cover art behind a playlist's header" },
  { tab: 'appearance', label: 'App font' },
  { tab: 'lyrics', label: 'Lyrics font' },
  { tab: 'appearance', label: 'Custom fonts' },
  { tab: 'appearance', label: 'App text size' },
  { tab: 'lyrics', label: 'Lyrics text size' },
  { tab: 'lyrics', label: 'Lyrics alignment' },
  { tab: 'lyrics', label: 'Blur inactive lyrics', sub: 'Soften every synced line except the one playing' },
  { tab: 'lyrics', label: 'Lyric colors', sub: 'Current line and other lines' },
  { tab: 'lyrics', label: 'WRLD visualizer', sub: 'Visualizer, Edge light, quality, input boost, auto-switch, music videos, artwork colors' },
  // General and Navigation
  { tab: 'general', label: 'Full era names', sub: 'Show eras spelled out instead of abbreviated' },
  { tab: 'general', label: 'Ratings on song rows', sub: 'Show the star average on Discography rows and song cards' },
  { tab: 'general', label: 'Add song info to downloads', sub: "Write the song's name, artist, cover and lyrics into downloaded MP3s" },
  { tab: 'navigation', label: 'Auto-hide navigation', sub: 'Hide the nav menu until the pointer reaches its edge' },
  { tab: 'navigation', label: 'Flat menu', sub: 'The old solid nav bar, docked to the window edge instead of glass' },
  { tab: 'navigation', label: 'Navigation position', sub: 'Where the nav menu sits — left, right, top, bottom' },
  { tab: 'navigation', label: 'Navigation style', sub: 'Classic or a floating pill' },
  { tab: 'navigation', label: 'App menu button', sub: 'Where the File / Edit / View… menu opens from', electronOnly: true },
  { tab: 'navigation', label: 'Home screen', sub: 'Choose which sections show on the Home tab' },
  { tab: 'navigation', label: 'Menu items', sub: 'Hide pages from the side menu, or reorder the bar' },
  { tab: 'navigation', label: 'Menu controls', sub: 'Reorder or hide the buttons at the foot of the menu' },
  // Playback
  { tab: 'playback', label: 'Audio output' },
  { tab: 'playback', label: 'Remember queue and now playing', sub: 'Restore your queue, current track and position on this device when you reopen. Playback stays paused.' },
  { tab: 'lyrics', label: 'Lyrics sync', sub: 'Offset lyrics timing' },
  { tab: 'playback', label: 'Crossfade' },
  { tab: 'playback', label: 'Smooth fade when pausing' },
  { tab: 'playback', label: 'Pause when headphones disconnect', sub: 'And play again when they reconnect' },
  { tab: 'playback', label: 'Connect your devices', sub: 'See and control what your other devices play' },
  { tab: 'playback', label: 'Waveform seek bar', sub: 'Show the song as a waveform in the player bar' },
  { tab: 'playback', label: 'Comments on the seek bar', sub: 'Timed comments as avatars above the waveform' },
  { tab: 'playback', label: 'Comment pop-ups', sub: 'Show a timed comment as the song reaches it' },
  { tab: 'playback', label: 'Prefer OG version' },
  { tab: 'playback', label: 'Ask me to rate songs', sub: 'After most of a song you haven’t rated, a small card asks for stars' },
  { tab: 'playback', label: 'Rotate suggested covers' },
  { tab: 'playback', label: 'Covers from every comp', sub: 'Suggest and pick covers from every comp in Files, not just the main one' },
  { tab: 'playback', label: 'Era covers', sub: 'Custom cover art per era, used when a song has no cover of its own' },
  { tab: 'playback', label: 'Sleep timer' },
  { tab: 'general', label: 'Notification sound' },
  { tab: 'connections', label: 'Last.fm scrobbling' },
  { tab: 'connections', label: 'Distributed CDN downloads', sub: 'Use the peer-to-peer CDN network for faster downloads' },
  // Shortcuts
  { tab: 'shortcuts', label: 'Skip amount', sub: 'How far skip-forward / skip-backward jump' },
  { tab: 'shortcuts', label: 'Global shortcuts', sub: 'Work while the app is in the background', electronOnly: true },
  { tab: 'shortcuts', label: 'Keyboard shortcuts', sub: 'Rebind any in-app or global hotkey' },
  // Library
  { tab: 'library', label: 'Library folders', sub: 'Local folders scanned into your library', electronOnly: true },
  { tab: 'library', label: 'Auto-refresh changed files', electronOnly: true },
  // Plug-ins (desktop builds that can host VST3, Windows for now)
  { tab: 'plugins', label: 'VST3 plug-ins', sub: "Effects for Studio's lanes", pluginsOnly: true },
  { tab: 'plugins', label: 'Plug-in folders', sub: 'Where the app looks for VST3 plug-ins', pluginsOnly: true },
  { tab: 'plugins', label: 'Hidden plug-ins', sub: "Plug-ins left out of Studio's lists", pluginsOnly: true },
  { tab: 'plugins', label: 'Rescan plug-ins', pluginsOnly: true },
  // Desktop (the light round the screen, the desktop's own windows and the
  // desk cleared are Windows only; the tab, its lyric styles, the Edge light
  // and the widgets' looks - for WRLD's Widgets layout - are everywhere)
  { tab: 'desktop', label: 'Screen-edge light', sub: 'A glow round your screens that moves with the music', electronOnly: true },
  { tab: 'desktop', label: 'Light', sub: 'Snake, Lava, Fireflies, Lyrics Ticker, Fire, Snow… and how WRLD’s Edge light looks' },
  { tab: 'desktop', label: 'Light place', sub: 'Everywhere, bottom, top or corners' },
  { tab: 'desktop', label: 'Only on the desktop', sub: 'Light hidden while another app is in front', electronOnly: true },
  { tab: 'desktop', label: 'Light animation', sub: 'Flow, still or music sync' },
  { tab: 'desktop', label: 'Sensitivity', sub: 'How the light follows the music' },
  { tab: 'desktop', label: 'Light thickness, glow and particles' },
  { tab: 'desktop', label: 'Light colors', sub: 'One or two colors, or the cover’s' },
  { tab: 'desktop', label: 'Lyric style', sub: 'Fisheye, Spread, Karaoke, Typewriter, Neon, Echo, Glitch, Cinema' },
  { tab: 'desktop', label: 'Lyric font', sub: 'A font for each lyric style' },
  { tab: 'desktop', label: 'Player widget', sub: 'Your queue as glass cards, on the desktop or in WRLD’s Widgets layout' },
  { tab: 'desktop', label: 'Mini player widget' },
  { tab: 'desktop', label: 'Playlist widget', sub: 'Queue, playlists or liked songs, on the desktop or in WRLD' },
  { tab: 'desktop', label: 'Clock widget', sub: 'Tall glass digits, on the desktop or in WRLD' },
  { tab: 'desktop', label: 'Clear desk', sub: 'Cover the displays showing the desktop, taskbar too', electronOnly: true },
  { tab: 'desktop', label: 'Visualizer on the cleared desk', sub: 'WRLD’s visualizer behind the widgets in place of the wallpaper', electronOnly: true },
  { tab: 'desktop', label: 'Displays', sub: 'Which screens get the light and the widgets', electronOnly: true },
  // App
  { tab: 'library', label: 'Download folder', electronOnly: true },
  { tab: 'library', label: 'Offline songs folder', electronOnly: true },
  { tab: 'library', label: 'Offline downloads' , electronOnly: true },
  { tab: 'app', label: 'Start on', sub: 'Which view opens on launch', electronOnly: true },
  { tab: 'app', label: 'Auto-download updates', electronOnly: true },
  { tab: 'app', label: 'Beta updates', electronOnly: true },
  { tab: 'app', label: 'Minimize to', sub: 'Taskbar or tray', electronOnly: true },
  { tab: 'app', label: 'Minimize to tray on close', electronOnly: true },
  { tab: 'app', label: 'Show current song in the window title', electronOnly: true },
  { tab: 'app', label: 'Remember window sizes', electronOnly: true },
  { tab: 'app', label: 'Sandbox', sub: 'Dock modals into a pill at the top of the window', electronOnly: true },
  { tab: 'app', label: 'Confirm before quitting while playing', electronOnly: true },
  { tab: 'app', label: 'Media key overlay', electronOnly: true },
  { tab: 'app', label: 'Solo mini player', electronOnly: true },
  { tab: 'app', label: 'Lyric line in mini player', sub: 'The line being sung, under the title', electronOnly: true },
  { tab: 'connections', label: 'Show Discord Status', sub: 'Discord Rich Presence', electronOnly: true },
  { tab: 'connections', label: 'Discord status header', sub: 'Artist, song name or Unreleased', electronOnly: true },
  { tab: 'app', label: 'Developer options', sub: 'Shows a Developer tab with cache & diagnostics tools', electronOnly: true },
  { tab: 'app', label: 'Pop-out windows', sub: 'Which panels open in their own window', electronOnly: true },
  { tab: 'app', label: 'Equalizer as pop-out', sub: 'Open the equalizer in its own window instead of an in-app panel', electronOnly: true },
  // Developer
  { tab: 'developer', label: 'Diagnostic logs', electronOnly: true, devOnly: true },
  { tab: 'developer', label: 'Clear cache', sub: 'Removes cached API responses and cover art', electronOnly: true, devOnly: true },
  { tab: 'developer', label: 'Online installer', sub: 'Repairs or reinstalls the app', electronOnly: true, devOnly: true },
  { tab: 'developer', label: 'API servers', sub: 'Main API base and per-path route rules', electronOnly: true, devOnly: true },
  // Feedback / About
  { tab: 'about', label: 'Feedback', sub: 'Report a bug or share an idea' },
  { tab: 'general', label: 'Auto-report app errors', sub: 'Automatically send a crash report when the app hits an unexpected error' },
  { tab: 'about', label: 'Record debug log', sub: 'Record console messages and network requests to a file you can send us' },
  { tab: 'about', label: 'Open debug log', sub: 'View a saved debug log file - requests, errors and console messages' },
  { tab: 'about', label: 'About', sub: 'Version, GitHub, Discord, API links' },
  { tab: 'about', label: 'API Docs' },
  { tab: 'about', label: 'Thank You', sub: 'Donors and contributors' },
  { tab: 'about', label: 'Service status', sub: 'Is juicewrldapi.com up? Uptime and incidents' },
  { tab: 'about', label: 'GitHub' },
  { tab: 'about', label: 'Discord' },
  { tab: 'about', label: 'Terms of Service' },
  { tab: 'about', label: 'Privacy Policy' },
  { tab: 'about', label: 'Suggest an edit', sub: 'Anyone signed in can propose changes' },
  { tab: 'about', label: 'Want to approve edits?', sub: 'Become trusted through the Discord server' },
  { tab: 'about', label: 'FAQ', sub: 'What is this? Who are you? Why did you build this? Technical stuff?' },
]

// One line of the "Lyric colors" setting: presets + a custom picker, with
// "Auto" (value === null) meaning "leave it to the surface's own colors" —
// the theme's text vars in the mini/now-playing lyrics, the cover-art-derived
// ones in the WRLD tab. The color picker always needs a concrete hex,
// so `fallback` is what it shows while the setting is on Auto.
function LyricColorRow({ label, presets, value, fallback, onChange }: {
  label: string
  presets: string[]
  value: string | null
  fallback: string
  onChange: (color: string | null) => void
}): JSX.Element {
  const [custom, setCustom] = useState(value ?? fallback)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (debounceRef.current) clearTimeout(debounceRef.current) }, [])
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-text-muted text-[11px] w-[86px] shrink-0">{label}</span>
      <button
        onClick={() => onChange(null)}
        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
          value === null
            ? 'bg-accent/15 text-accent border-[var(--accent)]'
            : 'text-text-muted border-[var(--border)] hover:text-text-primary hover:bg-[var(--surface-overlay)]'
        }`}
      >
        Auto
      </button>
      {presets.map((c) => (
        <button
          key={c}
          onClick={() => { onChange(c); setCustom(c) }}
          className="w-6 h-6 rounded-full border border-[var(--border)] transition-transform hover:scale-110"
          style={{ backgroundColor: c, outline: value?.toLowerCase() === c ? `2px solid ${c}` : 'none', outlineOffset: '2px' }}
          title={c}
        />
      ))}
      <ThemedColorPicker
        value={custom}
        onChange={(next) => {
          setCustom(next)
          if (debounceRef.current) clearTimeout(debounceRef.current)
          debounceRef.current = setTimeout(() => onChange(next), 80)
        }}
        className="w-6 h-6 rounded-full"
        title="Custom color"
        pipette
      />
    </div>
  )
}

function VizSettings(): JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <div className="py-3 border-b border-[var(--border)] last:border-b-0">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex items-center gap-2.5 w-full text-left"
      >
        <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#db2777' }}>
          <AudioLines size={13} className="text-white" strokeWidth={2.25} />
        </div>
        <div className="min-w-0 flex-1">
          <span className="text-text-primary text-sm">WRLD visualizer</span>
          <p className="text-text-muted text-[11px]">Plays behind the WRLD tab - ← → switches visualizer in fullscreen</p>
        </div>
        <ChevronDown size={14} className={`text-text-muted control-motion shrink-0 ${open ? 'rotate-180' : ''}`} />
      </button>
      <MotionDisclosure open={open} className="pl-[34px] pt-2.5"><VizControls /></MotionDisclosure>
    </div>
  )
}

const SERVER_INPUT_CLASS = 'min-w-0 bg-[var(--surface-overlay)] text-text-primary text-xs font-mono rounded-lg px-2.5 py-1.5 border border-[var(--border)] placeholder:text-text-muted focus:outline-none focus:border-[var(--accent)] transition-colors'
const SERVER_SAVE_CLASS = 'px-3 py-1.5 rounded-lg bg-accent/10 hover:bg-accent/15 disabled:opacity-40 disabled:hover:bg-accent/10 border border-accent/25 text-accent text-xs font-medium transition-colors shrink-0'
const SERVER_GHOST_CLASS = 'px-3 py-1.5 rounded-lg bg-[var(--surface-raised)] hover:bg-[var(--surface-overlay)] border border-[var(--border)] text-text-secondary text-xs font-medium transition-colors shrink-0'

// The "Main API" row of the API servers section in About - moves the whole
// app to a different API instance.
function ApiServerRow(): JSX.Element {
  const [value, setValue] = useState(() => getServerOverride() ?? '')
  const current = getServerOverride() ?? ''
  const typed = value.trim().replace(/\/+$/, '')
  // A bare host is saved with a scheme added; show that before saving rather
  // than letting the reload surprise anyone.
  const next = typed ? normalizeServerUrl(typed) : ''
  const invalid = next === null
  return (
    <div>
      <p className="text-text-muted text-[11px] font-medium mb-1">Main API</p>
      <div className="flex gap-2">
        <input
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={DEFAULT_JWAPI_BASE}
          spellCheck={false}
          className={`flex-1 ${SERVER_INPUT_CLASS}${invalid ? ' !border-red-500/60' : ''}`}
        />
        <button
          onClick={() => setServerOverride(value)}
          disabled={invalid || next === current}
          className={SERVER_SAVE_CLASS}
        >
          Save &amp; reload
        </button>
        {current && (
          <button onClick={() => setServerOverride(null)} className={SERVER_GHOST_CLASS}>
            Reset
          </button>
        )}
      </div>
      {invalid ? (
        <p className="text-red-400 text-[11px] mt-1">Not a server address. Try https://staging.example.com/juicewrld</p>
      ) : next && next !== typed ? (
        <p className="text-text-muted text-[11px] mt-1">Saves as <span className="font-mono">{next}</span></p>
      ) : null}
    </div>
  )
}

// Route rules under the main API: each sends one path prefix (`/cdn`,
// `/chat`, ...) to its own server. Edited as a draft and saved together,
// since saving reloads the app.
function RouteRulesEditor(): JSX.Element {
  const [saved] = useState(getRouteRules)
  const [draft, setDraft] = useState<RouteRule[]>(saved)
  const dirty = JSON.stringify(cleanRouteRules(draft)) !== JSON.stringify(saved)
  // Rows that would be dropped on save: keep Save off and say why, instead of
  // the rule silently disappearing after the reload.
  const incomplete = draft.some(isIncompleteRouteRule)
  const update = (i: number, patch: Partial<RouteRule>): void =>
    setDraft((d) => d.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  return (
    <div className="mt-2.5 pt-2.5 border-t border-[var(--border)]">
      <p className="text-text-muted text-[11px] font-medium mb-1">Route rules</p>
      <datalist id="route-prefix-options">
        {KNOWN_ROUTE_PREFIXES.map((o) => (
          <option key={o.prefix} value={o.prefix}>{o.label}</option>
        ))}
      </datalist>
      <div className="flex flex-col gap-1.5">
        {draft.map((rule, i) => (
          <div key={i} className="flex gap-2">
            <input
              type="text"
              value={rule.prefix}
              onChange={(e) => update(i, { prefix: e.target.value })}
              placeholder="/cdn"
              list="route-prefix-options"
              spellCheck={false}
              className={`w-32 ${SERVER_INPUT_CLASS}`}
            />
            <input
              type="text"
              value={rule.base}
              onChange={(e) => update(i, { base: e.target.value })}
              placeholder={JWAPI_BASE}
              spellCheck={false}
              className={`flex-1 ${SERVER_INPUT_CLASS}${isIncompleteRouteRule(rule) ? ' !border-red-500/60' : ''}`}
            />
            <button
              onClick={() => setDraft((d) => d.filter((_, j) => j !== i))}
              title="Remove rule"
              className="p-1.5 rounded-lg text-text-muted hover:text-red-500 hover:bg-[var(--surface-overlay)] transition-colors shrink-0"
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
      <div className="flex gap-2 mt-2">
        <button onClick={() => setDraft((d) => [...d, { prefix: '', base: '' }])} className={`flex items-center gap-1 ${SERVER_GHOST_CLASS}`}>
          <Plus size={12} />
          Add rule
        </button>
        <div className="flex-1" />
        {dirty && (
          <button onClick={() => setDraft(saved)} className={SERVER_GHOST_CLASS}>
            Discard
          </button>
        )}
        <button onClick={() => setRouteRules(draft)} disabled={!dirty || incomplete} className={SERVER_SAVE_CLASS}>
          Save &amp; reload
        </button>
      </div>
      {incomplete && (
        <p className="text-red-400 text-[11px] mt-1">Each rule needs a path (/cdn) and a server address (https://cdn.example.com/juicewrld).</p>
      )}
    </div>
  )
}

// Green when this build's commit is the latest on the deploy branch, yellow
// when the site is already serving a newer build (reload to get it), red when
// GitHub has a newer commit that isn't live yet.
function CommitFreshnessBulb(): JSX.Element | null {
  const [status, refresh] = useCommitStatus()
  if (status === 'unknown') return null
  const checking = status === 'checking'
  const color = checking ? 'bg-gray-400' : {
    latest: 'bg-green-500',
    'refresh-needed': 'bg-yellow-500',
    outdated: 'bg-red-500',
    error: 'bg-blue-500',
  }[status]
  const label = checking ? 'Checking for updates…' : {
    latest: 'Running the latest commit',
    'refresh-needed': 'A newer version is already live - refresh to run it',
    outdated: 'A newer commit exists but is not live on the site yet',
    error: "Couldn't check for updates (rate-limited or offline)",
  }[status]
  return (
    <button
      type="button"
      onClick={refresh}
      disabled={checking}
      aria-label={`${label} - click to re-check`}
      title={`${label} - click to re-check`}
      className={`inline-block w-2 h-2 rounded-full shrink-0 border-0 p-0 ${color} ${checking ? 'cursor-default' : 'cursor-pointer'}`}
    />
  )
}

interface AppSettings {
  downloadPath: string
  autoDownload: boolean
  minimizeToTray: boolean
  minimizeTo: 'taskbar' | 'tray'
  startupView: string
  discordRpcEnabled: boolean
  discordRpcLabel: 'app' | 'artist' | 'song'
  offlineLibraryPath: string
  miniPlayerHidesWindows: boolean
  confirmCloseWhilePlaying: boolean
  windowTitleNowPlaying: boolean
  rememberWindowSizes: boolean
}

// `floating` — rendered as the sole content of a pop-out BrowserWindow (see
// FloatApp) rather than as an in-app overlay: the panel fills the window, the
// header doubles as the window's drag handle, closing closes the OS window,
// and view links (Docs, Editor) navigate the MAIN window instead.
export default function Settings({ floating = false }: { floating?: boolean }): JSX.Element {
  // Which Account sub-page is open; kept here so a search result can land on it.
  const [accountPage, setAccountPage] = useState<AccountPage>('home')
  const [notificationSound, setNotificationSoundState] = useState(getNotificationSoundId())
  const chooseNotificationSound = (id: string): void => {
    setNotificationSoundId(id)
    setNotificationSoundState(id)
    playNotificationSound(id)
  }
  const [cdnEnabled, setCdnEnabled] = useState(cdnService.enabled)
  const [openAbout, setOpenAbout] = useState<string | null>(null)
  const [legalDoc, setLegalDoc] = useState<LegalDoc | null>(null)
  // Re-opening while already docked (sandbox notch collapsed) wouldn't
  // otherwise re-expand it — see the matching comment on setShowSettings.
  const openLegal = (doc: LegalDoc): void => { useSandboxStore.getState().expand(); setLegalDoc(doc) }
  const sandboxEnabled = useSandboxStore((s) => s.sandboxEnabled)
  const setSandboxEnabled = useSandboxStore((s) => s.setSandboxEnabled)
  const {
    setShowSettings, setActiveView,
    account, logoutAccount, setShowUserAuth,
    theme, setTheme,
    customSkins, saveCustomSkin, deleteCustomSkin,
    accentColor, setAccentColor,
    settingsTab, setSettingsTab,
    sidebarPosition, setSidebarPosition,
    appMenuPosition, setAppMenuPosition,
    navStyle, setNavStyle,
    autoHideNav, setAutoHideNav,
    autoHideNavZone, setAutoHideNavZone,
    flatNav, setFlatNav,
    navOrder, setNavOrder,
    navVisibility, setNavItemVisible,
    sideNavHidden, setSideNavHidden, resetSideNav,
    homeSectionVisibility, setHomeSectionVisible,
    navControlOrder, setNavControlOrder,
    navControlVisibility, setNavControlVisible,
    audioOutput, setAudioOutput,
    crossfadeEnabled, crossfadeDuration, setCrossfade,
    pauseFadeEnabled, setPauseFade,
    pauseOnDisconnect, setPauseOnDisconnect, connectDevices, setConnectDevices,
    waveformSeek, setWaveformSeek, seekBarComments, setSeekBarComments, commentPopups, setCommentPopups,
    miniLyricLine, setMiniLyricLine,
    rememberQueue, setRememberQueue,
    preferOgVersion, setPreferOgVersion,
    rotateSuggestedCovers, setRotateSuggestedCovers,
    coversFromAllComps, setCoversFromAllComps,
    mediaOverlayEnabled, setMediaOverlayEnabled,
    popoutWindows, setPopoutWindow,
    lyricsOffset, setLyricsOffset,
    sleepTimerEnd, setSleepTimer,
    hotkeyBindings, setHotkeyBinding, resetHotkeyBindings, resetGlobalHotkeyBindings, hotkeySeekSeconds, setHotkeySeekSeconds,
    globalHotkeysEnabled, setGlobalHotkeysEnabled,
    globalHotkeyBindings, setGlobalHotkeyBinding,
    libraryFolders, addLibraryFolder, removeLibraryFolder, scanLibrary, libraryScanning, libraryLastScanned,
    libraryAutoRefresh, setLibraryAutoRefresh,
    developerMode, setDeveloperMode,
    lastfmUser, setLastfmUser, lastfmEnabled, setLastfmEnabled,
    appTextScale, setAppTextScale,
    lyricsScale, setLyricsScale,
    lyricsAlign, setLyricsAlign,
    lyricsBlur, setLyricsBlur,
    lyricsBlurAmount, setLyricsBlurAmount,
    lyricsColorActive, setLyricsColorActive,
    lyricsColorInactive, setLyricsColorInactive,
    appFont, setAppFont,
    lyricsFont, setLyricsFont,
    gradientsEnabled, setGradientsEnabled,
    surfaceGradientsEnabled, setSurfaceGradientsEnabled,
    glassRefraction, setGlassRefraction,
    reduceEffects, setReduceEffects,
    wrldThemeBackground, setWrldThemeBackground,
    playlistHeroEnabledDark, playlistHeroEnabledLight, setPlaylistHeroEnabled,
    refreshPlaylists,
    fullEraNames, setFullEraNames, showRowRatings, setShowRowRatings, ratePrompts, setRatePrompts,
    autoReportErrors, setAutoReportErrors,
    embedSongInfoOnDownload, setEmbedSongInfoOnDownload,
  } = useStorePick('setShowSettings', 'setActiveView', 'account', 'theme', 'setTheme', 'customSkins', 'saveCustomSkin', 'deleteCustomSkin', 'accentColor', 'setAccentColor', 'settingsTab', 'setSettingsTab', 'sidebarPosition', 'setSidebarPosition', 'appMenuPosition', 'setAppMenuPosition', 'navStyle', 'setNavStyle', 'autoHideNav', 'setAutoHideNav', 'autoHideNavZone', 'setAutoHideNavZone', 'flatNav', 'setFlatNav', 'navOrder', 'setNavOrder', 'navVisibility', 'setNavItemVisible', 'sideNavHidden', 'setSideNavHidden', 'resetSideNav', 'homeSectionVisibility', 'setHomeSectionVisible', 'navControlOrder', 'setNavControlOrder', 'navControlVisibility', 'setNavControlVisible', 'audioOutput', 'setAudioOutput', 'crossfadeEnabled', 'crossfadeDuration', 'setCrossfade', 'pauseFadeEnabled', 'setPauseFade', 'pauseOnDisconnect', 'setPauseOnDisconnect', 'connectDevices', 'setConnectDevices', 'waveformSeek', 'setWaveformSeek', 'seekBarComments', 'setSeekBarComments', 'commentPopups', 'setCommentPopups', 'miniLyricLine', 'setMiniLyricLine', 'rememberQueue', 'setRememberQueue', 'preferOgVersion', 'setPreferOgVersion', 'rotateSuggestedCovers', 'setRotateSuggestedCovers', 'coversFromAllComps', 'setCoversFromAllComps', 'mediaOverlayEnabled', 'setMediaOverlayEnabled', 'popoutWindows', 'setPopoutWindow', 'lyricsOffset', 'setLyricsOffset', 'sleepTimerEnd', 'setSleepTimer', 'hotkeyBindings', 'setHotkeyBinding', 'resetHotkeyBindings', 'resetGlobalHotkeyBindings', 'hotkeySeekSeconds', 'setHotkeySeekSeconds', 'globalHotkeysEnabled', 'setGlobalHotkeysEnabled', 'globalHotkeyBindings', 'setGlobalHotkeyBinding', 'libraryFolders', 'addLibraryFolder', 'removeLibraryFolder', 'scanLibrary', 'libraryScanning', 'libraryLastScanned', 'libraryAutoRefresh', 'setLibraryAutoRefresh', 'developerMode', 'setDeveloperMode', 'lastfmUser', 'setLastfmUser', 'lastfmEnabled', 'setLastfmEnabled', 'appTextScale', 'setAppTextScale', 'lyricsScale', 'setLyricsScale', 'lyricsAlign', 'setLyricsAlign', 'lyricsBlur', 'setLyricsBlur', 'lyricsBlurAmount', 'setLyricsBlurAmount', 'lyricsColorActive', 'setLyricsColorActive', 'lyricsColorInactive', 'setLyricsColorInactive', 'appFont', 'setAppFont', 'lyricsFont', 'setLyricsFont', 'gradientsEnabled', 'setGradientsEnabled', 'surfaceGradientsEnabled', 'setSurfaceGradientsEnabled', 'glassRefraction', 'setGlassRefraction', 'reduceEffects', 'setReduceEffects','wrldThemeBackground', 'setWrldThemeBackground', 'refreshPlaylists', 'fullEraNames', 'setFullEraNames', 'showRowRatings', 'setShowRowRatings', 'ratePrompts', 'setRatePrompts', 'logoutAccount', 'setShowUserAuth', 'playlistHeroEnabledDark', 'playlistHeroEnabledLight', 'setPlaylistHeroEnabled', 'autoReportErrors', 'setAutoReportErrors', 'embedSongInfoOnDownload', 'setEmbedSongInfoOnDownload')
  const wrldWidgets = useVizStore(s => s.wrldWidgets)
  const setWrldWidgets = useVizStore(s => s.setWrldWidgets)
  const wrldFm = useVizStore(s => s.wrldFm)
  const setWrldFm = useVizStore(s => s.setWrldFm)
  const wrldFmSound = useVizStore(s => s.wrldFmSound)
  const setWrldFmSound = useVizStore(s => s.setWrldFmSound)
  const wrldParty = useVizStore(s => s.wrldParty)
  const setWrldParty = useVizStore(s => s.setWrldParty)
  const wrldComments = useVizStore(s => s.wrldComments)
  const setWrldComments = useVizStore(s => s.setWrldComments)
  // Only the count is shown; the track list itself changes on every scan.
  const libraryTrackCount = useStore((s) => s.libraryTracks.length)

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [customAccent, setCustomAccent] = useState(accentColor)
  // Drag-to-reorder state for the "Menu order" list — indices into the visible
  // nav list (see shownNav below). null = nothing being dragged / hovered.
  const [navDragIdx, setNavDragIdx] = useState<number | null>(null)
  const [navOverIdx, setNavOverIdx] = useState<number | null>(null)
  // Same, for the separate "Menu controls" list below.
  const [ctrlDragIdx, setCtrlDragIdx] = useState<number | null>(null)
  const [ctrlOverIdx, setCtrlOverIdx] = useState<number | null>(null)
  const [sleepMinutes, setSleepMinutes] = useState(30)
  const [updateState, setUpdateState] = useState<UpdateState>('idle')
  const [updateVersion, setUpdateVersion] = useState<string | null>(null)
  const [updatePercent, setUpdatePercent] = useState(0)
  // Sticky companion to updateState === 'error': that state self-clears back to
  // 'idle' after a few seconds, which is fine for the red flash but useless as a
  // gate for the recovery button. This stays set until a check actually succeeds,
  // so someone whose updater is wedged keeps a visible way out.
  const [updateFailed, setUpdateFailed] = useState(false)
  const accentDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Custom skins — which one the editor modal is open on (null = closed), the
  // hidden file input for Import, and a transient "that file wasn't a skin"
  // message shown under the section.
  const [editingSkinId, setEditingSkinId] = useState<string | null>(null)
  const skinImportRef = useRef<HTMLInputElement>(null)
  const [skinImportError, setSkinImportError] = useState<string | null>(null)
  // Custom fonts - the hidden file input, the installed-font name being typed,
  // and the last add error.
  const customFonts = useCustomFonts()
  const allFontChoices = allFonts()
  const fontImportRef = useRef<HTMLInputElement>(null)
  const [installedFontName, setInstalledFontName] = useState('')
  const [fontError, setFontError] = useState<string | null>(null)
  const [fontBusy, setFontBusy] = useState(false)

  const importFontFile = async (file: File): Promise<void> => {
    setFontBusy(true)
    setFontError(null)
    try {
      const font = await addFontFile(file)
      setAppFont(font.id)
    } catch (e) {
      setFontError(e instanceof Error ? e.message : 'Could not add that font')
    } finally {
      setFontBusy(false)
    }
  }

  const addInstalled = (): void => {
    try {
      const font = addInstalledFont(installedFontName)
      setInstalledFontName('')
      setFontError(null)
      setAppFont(font.id)
    } catch (e) {
      setFontError(e instanceof Error ? e.message : 'Could not add that font')
    }
  }

  // Clone the current look into a new editable skin, make it active (so the
  // editor previews live), and open the editor on it.
  const createSkin = (): void => {
    const skin = createCustomSkin(getSkin(theme), 'My skin')
    saveCustomSkin(skin)
    setTheme(skin.id)
    if (skin.accent) setCustomAccent(skin.accent)
    setEditingSkinId(skin.id)
  }

  const importSkinFile = async (file: File): Promise<void> => {
    setSkinImportError(null)
    const skin = parseSkinFile(await file.text())
    if (!skin) { setSkinImportError('That file isn’t a valid skin.'); return }
    saveCustomSkin(skin)
    setTheme(skin.id)
    if (skin.accent) { setAccentColor(skin.accent); setCustomAccent(skin.accent) }
    setEditingSkinId(skin.id)
  }
  const isElectron = navigator.userAgent.includes('Electron')
  const el = (window as any).electron
  // Master pop-out switch reflects "any kind still on"; flipping it turns them
  // all off (or, from all-off, back on).
  const anyPopout = POPOUT_KINDS.some((k) => popoutWindows[k.key])

  const homeIsDefault = HOME_SECTIONS.every((sec) => isHomeSectionVisible(sec.id, homeSectionVisibility) === (DEFAULT_HOME_SECTION_VISIBILITY[sec.id] ?? true))
  const resetHome = (): void => {
    for (const sec of HOME_SECTIONS) {
      const def = DEFAULT_HOME_SECTION_VISIBILITY[sec.id] ?? true
      if (isHomeSectionVisible(sec.id, homeSectionVisibility) !== def) setHomeSectionVisible(sec.id, def)
    }
  }

  // ── Menu items (Appearance) ──────────────────────────────────────────────
  // Every platform-eligible nav item in saved order — visible ones and the
  // toggled-off extras alike — so the list is where you both reorder and
  // show/hide. Web-only tabs (Library) are dropped on web.
  const navRows = orderedNavItems(navOrder, hasChatAccess(account), showStaffProfile(account)).filter((i) => isElectron || !i.electronOnly)
  const navOrderIsDefault = navOrder.length === DEFAULT_NAV_ORDER.length && navOrder.every((v, i) => v === DEFAULT_NAV_ORDER[i])
  const navVisIsDefault = navRows.every((i) => (navVisibility[i.view] ?? true) === (DEFAULT_NAV_VISIBILITY[i.view] ?? true))
  const navIsDefault = navOrderIsDefault && navVisIsDefault
  const resetNav = (): void => {
    setNavOrder(DEFAULT_NAV_ORDER)
    for (const item of navRows) {
      const def = DEFAULT_NAV_VISIBILITY[item.view] ?? true
      if ((navVisibility[item.view] ?? true) !== def) setNavItemVisible(item.view, def)
    }
  }
  // The docked side menu (left/right, not the pill) has fixed sections instead:
  // its list here only hides and shows, through sideNavHidden.
  const sideNav = isSideNavLayout(navStyle, sidebarPosition)
  const sideSections = sideNav ? sideNavLayout({ includeStaff: hasChatAccess(account), includeStaffProfile: showStaffProfile(account), isElectron }) : []
  const sideNavIsDefault = Object.keys(sideNavHidden).length === 0
  const sideMenuRow = (id: string, icon: React.ReactNode, label: string, always: boolean, nested = false, parentHidden = false): JSX.Element => {
    const shown = always || !sideNavHidden[id]
    const dim = !shown || parentHidden
    return (
      <div key={id} className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-[var(--fill)] ${nested ? 'ml-6' : ''}`}>
        <span className={`w-6 h-6 shrink-0 flex items-center justify-center transition-opacity ${dim ? 'opacity-40' : 'text-text-secondary'}`}>{icon}</span>
        <span className={`text-sm truncate transition-colors ${dim ? 'text-text-muted' : 'text-text-primary'}`}>{label}</span>
        {always ? (
          <span className="ml-auto shrink-0 text-[10px] font-semibold uppercase tracking-widest text-text-muted">Always shown</span>
        ) : (
          <button
            onClick={() => setSideNavHidden(id, shown)}
            title={shown ? 'Hide from menu' : 'Show in menu'}
            className="ml-auto shrink-0 p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-[var(--surface-raised)] transition-colors"
          >
            {shown ? <Eye size={15} /> : <EyeOff size={15} />}
          </button>
        )}
      </div>
    )
  }
  // Move a row to sit adjacent to a target row. Reordering happens on the FULL
  // order (including any web-hidden items) so their relative spots are preserved
  // even when a web user rearranges the visible ones.
  const moveNavItem = (fromRow: number, toRow: number): void => {
    if (fromRow === toRow) return
    const full = orderedNavItems(navOrder, true, true).map((i) => i.view)
    const dragView = navRows[fromRow].view
    const targetView = navRows[toRow].view
    const from = full.indexOf(dragView)
    const next = [...full]
    next.splice(from, 1)
    const targetIdx = next.indexOf(targetView)
    next.splice(toRow > fromRow ? targetIdx + 1 : targetIdx, 0, dragView)
    setNavOrder(next)
  }

  // ── Menu controls — the foot-of-menu buttons (Profile, Log out, Diagnostics,
  // Download, Settings). Same reorder/hide model, filtered to the controls
  // that actually apply to this session (account state, platform, dev mode).
  const controlCtx = { account: !!account, isElectron, developerMode, hasUploads: true }
  const ctrlRows = orderedNavControls(navControlOrder).filter((c) => isNavControlAvailable(c.id, controlCtx))
  const ctrlOrderIsDefault = navControlOrder.length === DEFAULT_NAV_CONTROL_ORDER.length && navControlOrder.every((v, i) => v === DEFAULT_NAV_CONTROL_ORDER[i])
  const ctrlVisIsDefault = ctrlRows.every((c) => (navControlVisibility[c.id] ?? true) === (DEFAULT_NAV_CONTROL_VISIBILITY[c.id] ?? true))
  const ctrlIsDefault = ctrlOrderIsDefault && ctrlVisIsDefault
  const resetControls = (): void => {
    setNavControlOrder(DEFAULT_NAV_CONTROL_ORDER)
    for (const c of ctrlRows) {
      const def = DEFAULT_NAV_CONTROL_VISIBILITY[c.id] ?? true
      if ((navControlVisibility[c.id] ?? true) !== def) setNavControlVisible(c.id, def)
    }
  }
  const moveNavControl = (fromRow: number, toRow: number): void => {
    if (fromRow === toRow) return
    const full = orderedNavControls(navControlOrder).map((c) => c.id as string)
    const dragId = ctrlRows[fromRow].id
    const targetId = ctrlRows[toRow].id
    const from = full.indexOf(dragId)
    const next = [...full]
    next.splice(from, 1)
    const targetIdx = next.indexOf(targetId)
    next.splice(toRow > fromRow ? targetIdx + 1 : targetIdx, 0, dragId)
    setNavControlOrder(next)
  }

  const closeSettings = (): void => {
    if (floating) el?.closeSelf?.()
    else setShowSettings(false)
  }
  const openMainView = (view: ViewType): void => {
    if (floating) navigateMainWindow(view)
    else { setShowSettings(false); setActiveView(view) }
  }
  // Interactive elements inside the floating header must opt back out of the
  // drag region or they'd be unclickable.
  const noDrag = floating ? ({ WebkitAppRegion: 'no-drag' } as CSSProperties) : undefined

  const [appSettings, setAppSettings] = useState<AppSettings>({
    downloadPath: '',
    autoDownload: true,
    minimizeToTray: false,
    minimizeTo: 'taskbar',
    startupView: 'api-tracker',
    discordRpcEnabled: true,
    discordRpcLabel: 'artist',
    offlineLibraryPath: '',
    miniPlayerHidesWindows: false,
    confirmCloseWhilePlaying: true,
    windowTitleNowPlaying: true,
    rememberWindowSizes: true,
  })
  const [movingOfflinePath, setMovingOfflinePath] = useState(false)
  const [offlinePathError, setOfflinePathError] = useState<string | null>(null)
  const [cacheCleared, setCacheCleared] = useState<number | null>(null)
  const [offlineStats, setOfflineStats] = useState<{ count: number; totalSize: number } | null>(null)
  const [offlineStatsLoading, setOfflineStatsLoading] = useState(false)

  const {
    lastfmBusy, lastfmWaiting, lastfmError, connectLastfm, disconnectLastfm, stopLastfmPoll,
  } = useLastfmConnect(setLastfmUser)

  // Which shortcut cell is currently "listening" for a key combo (null = none).
  // `column` picks which independent binding map the keypress writes into.
  const [recording, setRecording] = useState<{ id: string; column: 'app' | 'global' } | null>(null)
  // While recording, the next keypress becomes the binding. Capture phase +
  // stopPropagation so the key doesn't also fire the live hotkey (Player's
  // listener is on document, bubble phase) or type into anything.
  useEffect(() => {
    if (!recording) return
    const onKey = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') { setRecording(null); return }
      const bare = !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey
      // Bare Backspace/Delete clears the binding; modified, they can still bind.
      if (bare && (e.key === 'Backspace' || e.key === 'Delete')) {
        if (recording.column === 'app') setHotkeyBinding(recording.id, '')
        else setGlobalHotkeyBinding(recording.id, '')
        setRecording(null)
        return
      }
      const combo = eventToCombo(e)
      if (!combo) return // modifier held on its own — keep waiting for a real key
      // The global column can only hold combos the OS can register system-wide
      // (a modifier or a media key) — a bare letter would swallow that key in
      // every other app. Ignore it and keep listening instead of binding it.
      if (recording.column === 'global' && !isGloballyRegistrable(combo)) return
      if (recording.column === 'app') setHotkeyBinding(recording.id, combo)
      else setGlobalHotkeyBinding(recording.id, combo)
      setRecording(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [recording, setHotkeyBinding, setGlobalHotkeyBinding])

  const [tab, setTab] = useState<Tab>(settingsTab ? tabFromLink(settingsTab) : 'general')
  const { containerRef: categoryRef, indicatorRef: categoryIndicatorRef } = useSlidingIndicator<HTMLDivElement>(tab)
  const { containerRef: mobileCategoryRef, indicatorRef: mobileCategoryIndicatorRef } = useSlidingIndicator<HTMLDivElement>(tab)
  const contentRef = useRef<HTMLDivElement>(null)
  // Sidebar order, iOS Settings style: a colored badge per page, and `gap`
  // starting a new cluster.
  // Plug-ins only exist where this build can host them (Windows desktop, for now).
  const vstHost = useVstPlugins().available
  const vstAvailable = !!vstHost
  const tabs: { id: Tab; label: string; icon: ElementType; color: string; gap?: boolean }[] = [
    { id: 'account', label: 'Account', icon: User, color: '#64748b' },
    { id: 'general', label: 'General', icon: SlidersHorizontal, color: '#6b7280', gap: true },
    { id: 'appearance', label: 'Appearance', icon: Palette, color: '#ec4899' },
    { id: 'navigation', label: 'Navigation', icon: PanelLeft, color: '#0d9488' },
    { id: 'playback', label: 'Playback', icon: Volume2, color: '#ef4444', gap: true },
    { id: 'lyrics', label: 'Lyrics & WRLD', icon: AlignLeft, color: '#8b5cf6' },
    { id: 'connections', label: 'Connections', icon: Cloud, color: '#2563eb' },
    { id: 'desktop', label: 'Desktop', icon: Lightbulb, color: '#f59e0b', gap: true },
    { id: 'shortcuts', label: 'Shortcuts', icon: Keyboard, color: '#475569' },
    ...(isElectron ? [{ id: 'library' as Tab, label: 'Library & storage', icon: FolderOpen, color: '#0891b2' }] : []),
    ...(isElectron && vstAvailable ? [{ id: 'plugins' as Tab, label: 'Plug-ins', icon: AudioLines, color: '#7c3aed' }] : []),
    ...(isElectron ? [{ id: 'app' as Tab, label: 'App', icon: Monitor, color: '#4f46e5' }] : []),
    ...(isElectron && developerMode ? [{ id: 'developer' as Tab, label: 'Developer', icon: Wrench, color: '#374151' }] : []),
    { id: 'about', label: 'About', icon: Info, color: '#0ea5e9', gap: true },
  ]

  useEffect(() => {
    if (tab === 'developer' && !developerMode) setTab('app')
  }, [tab, developerMode, account?.is_donor])
  useEffect(() => {
    if (tab === 'plugins' && vstHost === false) setTab('app')
  }, [tab, vstHost])

  // ── Settings search — a flat filter over SETTINGS_SEARCH_INDEX rather than
  // per-tab content, since matches can live on a tab you're not currently
  // viewing. Gated the same way the rows themselves are (electron/dev mode)
  // so a result never points at a tab that doesn't exist in this build.
  const [settingsQuery, setSettingsQuery] = useState('')
  const settingsQueryTrimmed = settingsQuery.trim().toLowerCase()
  useContentMotion(contentRef, settingsQueryTrimmed ? 'search' : tab)
  const searchResults = settingsQueryTrimmed
    ? SETTINGS_SEARCH_INDEX.filter((r) =>
        (!r.electronOnly || isElectron) &&
        (!r.devOnly || developerMode) &&
        (!r.pluginsOnly || vstAvailable) &&
        (r.label.toLowerCase().includes(settingsQueryTrimmed) || r.sub?.toLowerCase().includes(settingsQueryTrimmed))
      )
    : []
  const jumpToResult = (t: Tab, page?: AccountPage): void => {
    setTab(t)
    if (t === 'account') setAccountPage(page ?? 'home')
    setSettingsQuery('')
  }

  // A deep-linked open (app menu → "Keyboard shortcuts"/"Version") sets
  // settingsTab; jump to it, then clear so a later plain open lands wherever
  // the user last was rather than snapping back here.
  useEffect(() => {
    if (!settingsTab) return
    setTab(tabFromLink(settingsTab))
    setSettingsTab(null)
  }, [settingsTab, setSettingsTab])

  useEffect(() => {
    navigator.mediaDevices?.enumerateDevices().then((devs) => {
      setDevices(devs.filter((d) => d.kind === 'audiooutput'))
    }).catch(() => {})
  }, [])

  useEffect(() => {
    if (!isElectron || !el) return
    el.getAppSettings().then((s: AppSettings) => setAppSettings(s)).catch(() => {})
  }, [isElectron, el])

  const loadOfflineStats = (): void => {
    if (!isElectron || !el?.offlineGetStats) return
    setOfflineStatsLoading(true)
    el.offlineGetStats().then((s: { count: number; totalSize: number }) => setOfflineStats(s)).catch(() => {}).finally(() => setOfflineStatsLoading(false))
  }

  useEffect(() => {
    loadOfflineStats()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isElectron, el])

  useEffect(() => {
    if (!isElectron || !el) return
    const off = el.onUpdateStatus?.((d: { type: string; version?: string; percent?: number; message?: string }) => {
      if (d.type === 'checking') { setUpdateState('checking'); setUpdateVersion(null) }
      else if (d.type === 'available') { setUpdateState('available'); setUpdateVersion(d.version ?? null); setUpdateFailed(false) }
      else if (d.type === 'not-available') { setUpdateState('latest'); setUpdateVersion(d.version ?? null); setUpdateFailed(false); setTimeout(() => setUpdateState('idle'), 5000) }
      else if (d.type === 'downloading') { setUpdateState('downloading'); setUpdatePercent(d.percent ?? 0) }
      else if (d.type === 'downloaded') { setUpdateState('downloaded'); setUpdateVersion(d.version ?? null); setUpdateFailed(false) }
      else if (d.type === 'error') { setUpdateState('error'); setUpdateFailed(true); setTimeout(() => setUpdateState('idle'), 5000) }
    })
    return () => off?.()
  }, [isElectron, el])

  // Read once rather than subscribed: the listener above follows every update
  // after mount, and a subscription would re-render all of Settings on each
  // download progress tick.
  useEffect(() => {
    const updateStatus = useStore.getState().updateStatus
    if (!updateStatus) return
    if (updateStatus.type === 'downloading') { setUpdateState('downloading'); setUpdatePercent(updateStatus.percent ?? 0) }
    else if (updateStatus.type === 'downloaded') { setUpdateState('downloaded'); setUpdateVersion(updateStatus.version ?? null) }
    else if (updateStatus.type === 'available') { setUpdateState('available'); setUpdateVersion(updateStatus.version ?? null) }
    else if (updateStatus.type === 'checking') setUpdateState('checking')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const setSetting = async (key: keyof AppSettings, value: unknown) => {
    if (!el) return
    setAppSettings((prev) => ({ ...prev, [key]: value }))
    await el.setAppSetting(key, value)
  }

  // ── Beta channel — join needs a valid access code (verified in main.js
  // against the same hash list the installer uses); leaving is always free ──
  const [betaEnabled, setBetaEnabled] = useState(false)
  const [betaCode, setBetaCode] = useState('')
  const [betaMsg, setBetaMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!isElectron || !el?.betaGetStatus) return
    el.betaGetStatus().then((on: boolean) => setBetaEnabled(!!on)).catch(() => {})
  }, [isElectron, el])

  const joinBeta = async () => {
    if (!el?.betaJoin || !betaCode.trim()) return
    const ok = await el.betaJoin(betaCode)
    if (ok === 'unavailable') setBetaMsg("Beta signup is unavailable right now — the server didn't respond properly")
    else if (ok) { setBetaEnabled(true); setBetaCode(''); setBetaMsg(null) }
    else setBetaMsg('Invalid code — double-check it and try again')
  }

  const leaveBeta = async () => {
    if (!el?.betaLeave) return
    await el.betaLeave()
    setBetaEnabled(false)
    setBetaMsg(null)
  }

  const pickDownloadFolder = async () => {
    if (!el) return
    const picked = await el.pickFolder()
    if (picked) setSetting('downloadPath', picked)
  }

  const pickOfflineFolder = async () => {
    if (!el) return
    const picked = await el.pickFolder()
    if (!picked || picked === appSettings.offlineLibraryPath) return
    setMovingOfflinePath(true)
    setOfflinePathError(null)
    try {
      const result = await el.offlineSetLibraryPath(picked)
      if (result?.error) { setOfflinePathError(result.error); return }
      setAppSettings((prev) => ({ ...prev, offlineLibraryPath: result.path }))
      if (result?.failedCount) setOfflinePathError(`${result.failedCount} file(s) couldn't be moved and will re-download on next sync`)
      loadOfflineStats()
    } finally {
      setMovingOfflinePath(false)
    }
  }

  const toggleSleepTimer = (): void => {
    if (sleepTimerEnd) setSleepTimer(null)
    else setSleepTimer(Date.now() + sleepMinutes * 60 * 1000)
  }

  const updateBtnTitle = updateState === 'checking' ? 'Checking...'
    : updateState === 'available' ? `v${updateVersion} available`
    : updateState === 'downloading' ? `Downloading ${updatePercent}%`
    : updateState === 'downloaded' ? 'Ready to install'
    : updateState === 'latest' ? 'Up to date'
    : updateState === 'error' ? 'Check failed — use Reinstall latest release'
    : updateFailed ? 'Check for updates (last check failed)'
    : 'Check for updates'

  return (
    <ModalOverlay
      onClose={closeSettings}
      floating={floating}
      zIndexClassName="z-50"
      panelClassName="bg-surface border border-[var(--border)] rounded-3xl shadow-2xl w-full max-w-[1060px] h-[800px] max-h-[90vh]"
      minWidth={600} minHeight={480}
    >
      {({ onHandleMouseDown, locked, toggleLock, canLock }) => (
      <>
      {/* Custom-skin editor (portals to <body>, so placement here is fine) */}
      {editingSkinId && (
        <SkinEditorModal
          skinId={editingSkinId}
          onClose={() => setEditingSkinId(null)}
          onEditSkin={setEditingSkinId}
        />
      )}
      <div className="bg-surface w-full h-full flex flex-col overflow-hidden">
        {/* Header — in a pop-out it doubles as the frameless window's drag strip;
            in-app it's the JS drag handle instead (see ModalOverlay). */}
        <div
          className={`flex items-center justify-between px-6 py-4 border-b border-[var(--border)] shrink-0 select-none`}
          style={floating ? ({ WebkitAppRegion: 'drag' } as CSSProperties) : undefined}
          onMouseDown={onHandleMouseDown}
        >
          <div className="flex items-center gap-2" style={noDrag}>
            <h2 className="text-text-primary font-black text-xl tracking-tight">Settings</h2>
            {isElectron && (
              <button
                disabled={updateState === 'checking' || updateState === 'downloading'}
                title={updateBtnTitle}
                onClick={async () => {
                  if (updateState === 'downloaded') { (el as any)?.installUpdate?.(); return }
                  setUpdateState('checking')
                  try {
                    await el?.checkForUpdates()
                    setUpdateState((s: UpdateState) => s === 'checking' ? 'latest' : s)
                    setUpdateFailed(false)
                    setTimeout(() => setUpdateState((s: UpdateState) => s === 'latest' ? 'idle' : s), 4000)
                  } catch {
                    setUpdateState('error')
                    setUpdateFailed(true)
                    setTimeout(() => setUpdateState('idle'), 4000)
                  }
                }}
                className={`p-1 rounded transition-colors disabled:opacity-50 ${
                  updateState === 'latest' || updateState === 'downloaded' ? 'text-emerald-400' :
                  updateState === 'available' ? 'text-yellow-400' :
                  updateState === 'error' ? 'text-red-400' :
                  'text-text-muted hover:text-text-primary'
                }`}
              >
                <RefreshCw size={14} className={updateState === 'checking' || updateState === 'downloading' ? 'animate-spin' : ''} />
              </button>
            )}
            {/* Normally a developer-mode affordance, but it's also the only exit
                from a wedged updater — so unhide it once a check has failed. */}
            {isElectron && (developerMode || updateFailed) && updateState !== 'downloading' && updateState !== 'checking' && (
              <button
                title={updateFailed ? 'Update check failed — reinstall the latest release' : 'Force reinstall latest release'}
                onClick={() => el?.forceUpdate?.()}
                className={`p-1 rounded transition-colors ${updateFailed ? 'text-red-400 hover:text-red-300' : 'text-text-muted hover:text-text-primary'}`}
              >
                <DownloadCloud size={14} />
              </button>
            )}
            {updateState === 'downloading' && (
              <span className="text-[10px] text-accent font-medium">{updatePercent}%</span>
            )}
            {updateState === 'available' && updateVersion && (
              <span className="text-[10px] text-yellow-400">v{updateVersion}</span>
            )}
            {updateState === 'downloaded' && (
              <span className="text-[10px] text-emerald-400">Restart to update</span>
            )}
          </div>
          <div className="flex items-center gap-3" style={noDrag}>
            {/* Manual pop-out — only when shown in-app on desktop (i.e. the
                Settings pop-out was turned off); detaches into its own window. */}
            {!floating && isElectron && el?.openFloatWindow && (
              <button
                onClick={() => { el.openFloatWindow('settings'); setShowSettings(false) }}
                title="Open in a separate window"
                className="text-text-muted hover:text-text-primary transition-colors"
              >
                <PictureInPicture2 size={18} />
              </button>
            )}
            {/* Manual attach — from the pop-out window, dock back into the
                main window's in-app settings overlay, then close this window. */}
            {floating && (
              <button
                onClick={() => { attachToMainWindow({ view: 'settings' }); el?.closeSelf?.() }}
                title="Dock into main window"
                className="text-text-muted hover:text-text-primary transition-colors"
              >
                <Minimize2 size={18} />
              </button>
            )}
            {!floating && canLock && <LockToggle locked={locked} onClick={toggleLock} />}
            <button onClick={closeSettings} className="text-text-muted hover:text-text-primary transition-colors">
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Search — a flat filter over every setting row (see
            SETTINGS_SEARCH_INDEX), not just the current tab, since the row
            you're after might live somewhere you're not currently looking. */}
        <div className="shrink-0 px-4 sm:px-5 pt-3 pb-3 border-b border-[var(--border)]">
          <div className="relative rounded-full glass-specular">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
            <input
              type="text"
              value={settingsQuery}
              onChange={(e) => setSettingsQuery(e.target.value)}
              placeholder="Search settings"
              autoComplete="off"
              className="glass-field w-full h-9 text-text-primary text-sm rounded-full pl-9 pr-9 placeholder:text-text-muted"
            />
            {settingsQuery && (
              <button
                onClick={() => setSettingsQuery('')}
                title="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary transition-colors"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Mobile tab bar — the sidebar collapses below sm, so categories
            move into a horizontal scroller instead. */}
        <div ref={mobileCategoryRef} className="relative isolate sm:hidden shrink-0 flex gap-1.5 px-4 py-2.5 border-b border-[var(--border)] overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.id}
              data-indicator-key={t.id}
              onClick={() => { setTab(t.id); setSettingsQuery('') }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors shrink-0 ${
                tab === t.id ? 'text-accent' : 'text-text-muted hover:text-text-primary bg-[var(--surface-overlay)]'
              }`}
            >
              <t.icon size={13} />
              {t.label}
            </button>
          ))}
          <div ref={mobileCategoryIndicatorRef} aria-hidden="true" className="nav-indicator rounded-full bg-accent/15" />
        </div>

        {/* Body — sidebar category list + flat content pane, mirroring
            macOS System Settings / Apple Music's own preferences window. */}
        <div className="flex flex-1 min-h-0">
          <div ref={categoryRef} className="relative isolate w-[230px] shrink-0 border-r border-[var(--border)] py-4 px-3 overflow-y-auto hidden sm:block">
            {tabs.map((t, i) => (
              <button
                key={t.id}
                data-indicator-key={t.id}
                onClick={() => { setTab(t.id); if (t.id === 'account') setAccountPage('home'); setSettingsQuery('') }}
                className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-sm font-medium transition-colors mb-0.5 ${t.gap && i > 0 ? 'mt-3' : ''} ${
                  tab === t.id ? 'text-text-primary' : 'text-text-secondary hover:text-text-primary hover:bg-[var(--fill)]'
                }`}
              >
                <span className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 shadow-sm" style={{ backgroundColor: t.color }}>
                  <t.icon size={15} className="text-white" strokeWidth={2.25} />
                </span>
                <span className="truncate">{t.label}</span>
              </button>
            ))}
            <div ref={categoryIndicatorRef} aria-hidden="true" className="nav-indicator rounded-xl glass-specular bg-[var(--glass-pane)] shadow-[inset_0_0_0_0.5px_var(--glass-rim),0_2px_8px_rgb(0_0_0/0.12)]" />
          </div>

          <div key={tab} ref={contentRef} className="flex-1 min-w-0 overflow-y-auto px-5 sm:px-10 py-7">
            <div className="max-w-[760px] mx-auto">

            {/* ── Search results ── shown instead of the active tab's content
                whenever there's a query; picking one jumps to its tab. */}
            {settingsQueryTrimmed && (
              <div>
                <h3 className="text-text-primary text-lg font-bold mb-4">
                  {searchResults.length > 0 ? `${searchResults.length} result${searchResults.length === 1 ? '' : 's'}` : 'No results'}
                </h3>
                {searchResults.length === 0 && (
                  <p className="text-text-muted text-sm">Nothing matches “{settingsQuery.trim()}”.</p>
                )}
                <div className="flex flex-col">
                  {searchResults.map((r, i) => (
                    <button
                      key={`${r.tab}-${r.label}-${i}`}
                      onClick={() => jumpToResult(r.tab, r.page)}
                      className="flex items-center justify-between gap-3 py-3 border-b border-[var(--border)] last:border-b-0 text-left hover:bg-[var(--surface-overlay)] -mx-2 px-2 rounded-lg transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-text-primary text-sm truncate">{r.label}</p>
                        {r.sub && <p className="text-text-muted text-[11px] truncate">{r.sub}</p>}
                      </div>
                      <span className="shrink-0 text-[11px] font-medium text-text-muted bg-[var(--surface-overlay)] border border-[var(--border)] rounded-full px-2 py-0.5">
                        {tabs.find((t) => t.id === r.tab)?.label ?? r.tab}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* ── Account ── */}
            {!settingsQueryTrimmed && tab === 'account' && (
              <AccountSettings page={accountPage} setPage={setAccountPage} openMainView={openMainView} />
            )}

            {/* ── General ── */}
            {!settingsQueryTrimmed && tab === 'general' && (
              <div>
                <SettingsTitle>General</SettingsTitle>
                <SettingsGroup title="Browsing">
                  <Row
                    icon={BookOpen}
                    iconColor="#0891b2"
                    label="Full era names"
                    sub='Show eras spelled out ("WRLD On Drugs") instead of abbreviated ("WOD")'
                    labelExtra={<div className="ml-2 translate-y-[3px]"><Toggle on={fullEraNames} onClick={() => setFullEraNames(!fullEraNames)} /></div>}
                  />
                  <Row
                    icon={Star}
                    iconColor="#f59e0b"
                    label="Ratings on song rows"
                    sub="Show the star average on Discography rows and song cards"
                  >
                    <Toggle on={showRowRatings} onClick={() => setShowRowRatings(!showRowRatings)} />
                  </Row>
                  <Row
                    icon={FileText}
                    iconColor="#8b5cf6"
                    label="Add song info to downloads"
                    sub="When you download an MP3, write the song's name, artist, album, cover and lyrics (synced too, if it has them) into the file's tags - a cover you set for the song replaces the one in the file"
                  >
                    <Toggle on={embedSongInfoOnDownload} onClick={() => setEmbedSongInfoOnDownload(!embedSongInfoOnDownload)} />
                  </Row>
                </SettingsGroup>
                <SettingsGroup title="Notifications">
                  <div className="py-3 border-b border-[var(--border)] last:border-b-0">
                    <div className="flex items-center gap-2.5 mb-2.5">
                      <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#f59e0b' }}>
                        <Bell size={13} className="text-white" strokeWidth={2.25} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="text-text-primary text-sm">Notification sound</span>
                        <p className="text-text-muted text-[11px]">Plays when a chat message or news post notification fires - click one to preview it</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap pl-[34px]">
                      {NOTIFICATION_SOUNDS.map((s) => {
                        const active = notificationSound === s.id
                        return (
                          <button
                            key={s.id}
                            onClick={() => chooseNotificationSound(s.id)}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium border transition-colors ${
                              active
                                ? 'bg-accent/15 text-accent border-[var(--accent)]'
                                : 'text-text-secondary border-transparent bg-[var(--fill)] hover:text-text-primary hover:bg-[var(--fill-strong)]'
                            }`}
                          >
                            {s.notes.length > 0 ? <Volume2 size={11} /> : <BellOff size={11} />}
                            {s.label}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </SettingsGroup>
                <SettingsGroup title="Diagnostics">
                  <Row
                    icon={Bug}
                    iconColor="#ef4444"
                    label="Auto-report app errors"
                    sub="When the app hits an unexpected error, send a crash report automatically instead of asking first"
                  >
                    <Toggle on={autoReportErrors} onClick={() => setAutoReportErrors(!autoReportErrors)} />
                  </Row>
                </SettingsGroup>
              </div>
            )}

            {/* ── Appearance ── */}
            {!settingsQueryTrimmed && tab === 'appearance' && (
              <div>
                <SettingsTitle>Appearance</SettingsTitle>
                <SettingsGroup title="Theme">
                  <div className="py-3 border-b border-[var(--border)]">
                    <div className="flex items-center gap-2.5 mb-2.5">
                      <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#4b5563' }}>
                        <Brush size={13} className="text-white" strokeWidth={2.25} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="text-text-primary text-sm">Skin</span>
                        <p className="text-text-muted text-[11px]">Skins with a signature color also set the accent — or build your own below</p>
                      </div>
                      <button
                        onClick={() => skinImportRef.current?.click()}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-text-secondary hover:text-text-primary hover:bg-[var(--surface-overlay)] transition-colors shrink-0"
                        title="Import a skin file"
                      >
                        <Upload size={13} /> Import
                      </button>
                      <input
                        ref={skinImportRef}
                        type="file"
                        accept="application/json,.json"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          if (file) importSkinFile(file)
                          e.target.value = ''
                        }}
                      />
                    </div>
                    {skinImportError && (
                      <p className="text-red-400 text-[11px] mb-2 pl-[34px]">{skinImportError}</p>
                    )}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pl-[34px]">
                      {[...SKINS, ...customSkins].map((skin) => {
                        const active = theme === skin.id
                        return (
                          <div key={skin.id} className="relative group">
                            <button
                              onClick={() => {
                                setTheme(skin.id)
                                if (skin.accent) { setAccentColor(skin.accent); setCustomAccent(skin.accent) }
                              }}
                              onDoubleClick={() => { if (skin.custom) setEditingSkinId(skin.id) }}
                              className="w-full text-left"
                              title={skin.dynamic ? 'Palette follows the current song’s cover art' : skin.backdrop === 'wrld' ? 'WRLD’s background behind the whole app' : skin.name}
                            >
                              {/* Mini app mock: sidebar strip, two "text" lines, and a
                                  player bar with the skin's accent — a live swatch of
                                  the actual palette values, not approximations. */}
                              <div
                                className="h-14 rounded-lg overflow-hidden flex border transition-transform group-hover:scale-[1.03] group-active:scale-[0.98]"
                                style={{
                                  // WRLD skin: a dim cover-colored wash, like its backdrop.
                                  background: skin.backdrop === 'wrld'
                                    ? 'radial-gradient(80% 90% at 85% 15%, #3b1d5c, transparent 70%), radial-gradient(70% 80% at 15% 90%, #12324a, transparent 70%), #000'
                                    : skin.vars['--surface'],
                                  borderColor: active ? 'var(--accent)' : 'var(--border)',
                                  boxShadow: active ? '0 0 0 1px var(--accent)' : undefined,
                                }}
                              >
                                <div className="w-1/4 h-full border-r" style={{ background: skin.backdrop === 'wrld' ? 'rgba(0, 0, 0, 0.35)' : skin.vars['--sidebar'], borderColor: skin.vars['--border'] }} />
                                <div className="flex-1 p-1.5 flex flex-col gap-1 min-w-0">
                                  <div className="h-1.5 rounded-full w-3/4" style={{ background: skin.vars['--text-primary'] }} />
                                  <div className="h-1.5 rounded-full w-1/2" style={{ background: skin.vars['--text-secondary'], opacity: 0.7 }} />
                                  <div className="mt-auto flex items-center gap-1">
                                    <div
                                      className="w-2.5 h-2.5 rounded-full shrink-0"
                                      style={{
                                        // Dynamic skin has no fixed accent — a color wheel
                                        // signals "follows the song's cover art".
                                        background: skin.dynamic
                                          ? 'conic-gradient(#f43f5e, #f59e0b, #10b981, #38bdf8, #a78bfa, #f43f5e)'
                                          : skin.accent ?? accentColor,
                                      }}
                                    />
                                    <div className="h-1 flex-1 rounded-full" style={{ background: skin.vars['--surface-highest'] }} />
                                  </div>
                                </div>
                              </div>
                              <p className={`mt-1 text-[11px] font-medium text-center transition-colors ${active ? 'text-accent' : 'text-text-muted group-hover:text-text-primary'}`}>
                                {skin.name}
                              </p>
                            </button>
                            {/* Custom skins get an edit button (sibling, not nested,
                                to keep the markup button-in-button free). */}
                            {skin.custom && (
                              <button
                                onClick={() => setEditingSkinId(skin.id)}
                                className="absolute top-1 right-1 p-1 rounded-md bg-black/45 text-white opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-black/65 transition-opacity"
                                title="Edit skin"
                              >
                                <Pencil size={11} />
                              </button>
                            )}
                          </div>
                        )
                      })}
                      {/* Create-a-skin tile */}
                      <button
                        onClick={createSkin}
                        className="group text-left"
                        title="Create a new skin"
                      >
                        <div className="h-14 rounded-lg border border-dashed border-[var(--border)] flex flex-col items-center justify-center gap-0.5 text-text-muted group-hover:text-accent group-hover:border-accent transition-colors">
                          <Plus size={16} />
                        </div>
                        <p className="mt-1 text-[11px] font-medium text-center text-text-muted group-hover:text-text-primary transition-colors">
                          Create
                        </p>
                      </button>
                    </div>
                  </div>
                  <div className="py-3 border-b border-[var(--border)] last:border-b-0">
                    <div className="flex items-center gap-2.5 mb-2.5">
                      <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#ec4899' }}>
                        <Palette size={13} className="text-white" strokeWidth={2.25} />
                      </div>
                      <span className="text-text-primary text-sm">Accent color</span>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap pl-[34px]">
                      {ACCENT_PRESETS.map((c) => (
                        <button
                          key={c}
                          onClick={() => { setAccentColor(c); setCustomAccent(c) }}
                          className="w-7 h-7 rounded-full transition-transform hover:scale-110"
                          style={{ backgroundColor: c, outline: accentColor === c ? `2px solid ${c}` : 'none', outlineOffset: '2px' }}
                        />
                      ))}
                      <ThemedColorPicker
                        value={customAccent}
                        onChange={(next) => {
                          setCustomAccent(next)
                          if (accentDebounceRef.current) clearTimeout(accentDebounceRef.current)
                          accentDebounceRef.current = setTimeout(() => setAccentColor(next), 80)
                        }}
                        className="w-7 h-7 rounded-full"
                        title="Custom color"
                        pipette
                      />
                    </div>
                  </div>
                </SettingsGroup>
                <SettingsGroup title="Effects">
                  <Row
                    icon={Zap}
                    iconColor="#f59e0b"
                    label="Reduce effects"
                    sub={reduceEffects === 'auto'
                      ? (LOW_END_DEVICE ? 'On: this computer looks low-end. No blurs, glass bending or moving backdrop' : 'Off: this computer can handle the blurs and moving backdrop')
                      : 'No blurs, glass bending or moving backdrop behind pages, for slower computers'}
                  >
                    <div className="flex items-center gap-1.5 shrink-0">
                      {([
                        { id: 'auto' as const, label: 'Auto' },
                        { id: 'on' as const, label: 'On' },
                        { id: 'off' as const, label: 'Off' },
                      ]).map(({ id, label }) => (
                        <button
                          key={id}
                          onClick={() => setReduceEffects(id)}
                          className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                            reduceEffects === id
                              ? 'bg-accent/15 text-accent border-[var(--accent)]'
                              : 'text-text-secondary border-transparent bg-[var(--fill)] hover:text-text-primary hover:bg-[var(--fill-strong)]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </Row>
                  <Row
                    icon={Waves}
                    iconColor="#8b5cf6"
                    label="App gradients"
                    sub="Accent and cover colors washed behind the app and sidebar"
                  >
                    <Toggle on={gradientsEnabled} onClick={() => setGradientsEnabled(!gradientsEnabled)} />
                  </Row>
                  <Row
                    icon={Waves}
                    iconColor="#8b5cf6"
                    label="Control gradients"
                    sub="Accent-tinted gradients on the player bar, toggle groups, search bars, badges, and menus"
                  >
                    <Toggle on={surfaceGradientsEnabled} onClick={() => setSurfaceGradientsEnabled(!surfaceGradientsEnabled)} />
                  </Row>
                  {LENS_SUPPORTED && (
                    <Row
                      icon={Waves}
                      iconColor="#8b5cf6"
                      label="Glass refraction"
                      sub="The player bar and pill nav bend what passes under their edges, like real glass"
                    >
                      <Toggle
                        on={glassRefraction && !effectsReduced(reduceEffects)}
                        locked={effectsReduced(reduceEffects)}
                        lockedReason="Off while effects are reduced"
                        onClick={() => setGlassRefraction(!glassRefraction)}
                      />
                    </Row>
                  )}
                  <Row
                    icon={Images}
                    iconColor="#8b5cf6"
                    label="Playlist header art"
                    sub="Full-bleed blurred cover art behind a playlist's header - off falls back to a plain header. Tracked separately for light and dark skins."
                  >
                    {/* Tracked per skin darkness (playlistHeroEnabledDark/Light)
                        rather than one flag, so a choice made on a dark skin
                        doesn't silently carry over to a light one and vice
                        versa - this toggle always shows/writes the value for
                        whichever skin is active right now. */}
                    {(() => {
                      const heroOn = getSkin(theme).dark ? playlistHeroEnabledDark : playlistHeroEnabledLight
                      return <Toggle on={heroOn} onClick={() => setPlaylistHeroEnabled(!heroOn)} />
                    })()}
                  </Row>
                </SettingsGroup>
                <SettingsGroup title="Text">
                  <div className="py-3 border-b border-[var(--border)] last:border-b-0">
                    <div className="flex items-center gap-2.5 mb-2.5">
                      <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#7c3aed' }}>
                        <Type size={13} className="text-white" strokeWidth={2.25} />
                      </div>
                      <div className="min-w-0">
                        <span className="text-text-primary text-sm">App font</span>
                        <p className="text-text-muted text-[11px]">Typeface for the whole app — each option previews in its own font</p>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pl-[34px]">
                      {allFontChoices.map((font) => {
                        const active = appFont === font.id
                        return (
                          <button
                            key={font.id}
                            onClick={() => setAppFont(font.id)}
                            title={font.name}
                            className={`px-3 py-2.5 rounded-xl border text-left transition-colors ${
                              active
                                ? 'bg-accent/15 border-[var(--accent)]'
                                : 'border-transparent bg-[var(--fill)] hover:bg-[var(--fill-strong)]'
                            }`}
                          >
                            {/* Specimen renders in the stack it selects, so the
                                list previews itself without applying anything. */}
                            <span
                              className={`block text-base leading-tight truncate ${active ? 'text-accent' : 'text-text-primary'}`}
                              style={{ fontFamily: font.stack }}
                            >
                              Ag
                            </span>
                            <span className={`block text-[11px] mt-0.5 truncate ${active ? 'text-accent' : 'text-text-muted'}`}>
                              {font.name}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                  <div className="py-3 border-b border-[var(--border)] last:border-b-0">
                    <div className="flex items-center gap-2.5 mb-2.5">
                      <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#ca8a04' }}>
                        <Type size={13} className="text-white" strokeWidth={2.25} />
                      </div>
                      <div className="min-w-0">
                        <span className="text-text-primary text-sm">App text size</span>
                        <p className="text-text-muted text-[11px]">Scales text across the whole app</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap pl-[34px]">
                      {APP_TEXT_SIZES.map(({ label, value }) => {
                        const active = appTextScale === value
                        return (
                          <button
                            key={value}
                            onClick={() => setAppTextScale(value)}
                            className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                              active
                                ? 'bg-accent/15 text-accent border-[var(--accent)]'
                                : 'text-text-secondary border-transparent bg-[var(--fill)] hover:text-text-primary hover:bg-[var(--fill-strong)]'
                            }`}
                          >
                            {label}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                  <div className="py-3 border-b border-[var(--border)] last:border-b-0">
                    <div className="flex items-center gap-2.5 mb-2.5">
                      <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#0d9488' }}>
                        <Type size={13} className="text-white" strokeWidth={2.25} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="text-text-primary text-sm">Custom fonts</span>
                        <p className="text-text-muted text-[11px]">Import a font file, or use one already installed on this computer — they show up in the app and lyrics font lists</p>
                      </div>
                      <button
                        onClick={() => fontImportRef.current?.click()}
                        disabled={fontBusy}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-text-secondary hover:text-text-primary hover:bg-[var(--surface-overlay)] transition-colors shrink-0 disabled:opacity-50"
                        title="Import a .ttf, .otf, .woff or .woff2 file"
                      >
                        {fontBusy ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />} Import file
                      </button>
                      <input
                        ref={fontImportRef}
                        type="file"
                        accept={FONT_ACCEPT}
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          if (file) void importFontFile(file)
                          e.target.value = ''
                        }}
                      />
                    </div>
                    <div className="pl-[34px]">
                      <form
                        className="flex items-center gap-2"
                        onSubmit={(e) => { e.preventDefault(); addInstalled() }}
                      >
                        <input
                          type="text"
                          value={installedFontName}
                          onChange={(e) => { setInstalledFontName(e.target.value); setFontError(null) }}
                          placeholder="Installed font name, e.g. Comic Sans MS"
                          maxLength={64}
                          className="flex-1 min-w-0 h-8 rounded-lg bg-[var(--surface-highest)] text-text-primary text-xs px-2.5 outline-none focus:ring-1 focus:ring-accent/50 transition-shadow placeholder:text-text-muted"
                        />
                        <button
                          type="submit"
                          disabled={!installedFontName.trim()}
                          className="flex items-center gap-1.5 px-2.5 h-8 rounded-lg text-[11px] font-medium text-text-secondary hover:text-text-primary hover:bg-[var(--surface-overlay)] transition-colors shrink-0 disabled:opacity-40"
                        >
                          <Plus size={13} /> Add
                        </button>
                      </form>
                      {fontError && <p className="text-red-400 text-[11px] mt-2">{fontError}</p>}
                      {customFonts.length > 0 && (
                        <div className="mt-2.5 flex flex-col gap-1">
                          {customFonts.map((font) => (
                            <div key={font.id} className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-[var(--border)]">
                              <span className="flex-1 min-w-0 truncate text-sm text-text-primary" style={{ fontFamily: allFontChoices.find((f) => f.id === font.id)?.stack }}>
                                {font.name}
                              </span>
                              <span className="text-[10px] text-text-muted shrink-0">{font.kind === 'file' ? 'Imported file' : 'Installed'}</span>
                              <button
                                onClick={() => void deleteFont(font.id)}
                                className="p-1 rounded-md text-text-muted hover:text-red-400 hover:bg-[var(--surface-overlay)] transition-colors shrink-0"
                                title={`Remove ${font.name}`}
                                aria-label={`Remove ${font.name}`}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </SettingsGroup>
              </div>
            )}

            {/* ── Navigation ── */}
            {!settingsQueryTrimmed && tab === 'navigation' && (
              <div>
                <SettingsTitle>Navigation</SettingsTitle>
                <SettingsGroup title="Layout">
                  <div className="py-3 border-b border-[var(--border)] last:border-b-0">
                    <div className="flex items-center gap-2.5 mb-2.5">
                      <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#0d9488' }}>
                        <PanelLeft size={13} className="text-white" strokeWidth={2.25} />
                      </div>
                      <div className="min-w-0">
                        <span className="text-text-primary text-sm">Navigation position</span>
                        <p className="text-text-muted text-[11px]">Where the nav menu sits on desktop — phones keep the bottom tabs</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap pl-[34px]">
                      {NAV_POSITIONS.map(({ id, label, icon: PosIcon }) => {
                        const active = sidebarPosition === id
                        return (
                          <button
                            key={id}
                            onClick={() => setSidebarPosition(id)}
                            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                              active
                                ? 'bg-accent/15 text-accent border-[var(--accent)]'
                                : 'text-text-secondary border-transparent bg-[var(--fill)] hover:text-text-primary hover:bg-[var(--fill-strong)]'
                            }`}
                          >
                            <PosIcon size={14} className="shrink-0" />
                            {label}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                  {isElectron && (
                    <div className="py-3 border-b border-[var(--border)] last:border-b-0">
                      <div className="flex items-center gap-2.5 mb-2.5">
                        <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#f59e0b' }}>
                          <Menu size={13} className="text-white" strokeWidth={2.25} />
                        </div>
                        <div className="min-w-0">
                          <span className="text-text-primary text-sm">App menu button</span>
                          <p className="text-text-muted text-[11px]">Where the File / Edit / View… menu opens from</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap pl-[34px]">
                        {APP_MENU_POSITIONS.map(({ id, label, icon: MenuIcon }) => {
                          const active = appMenuPosition === id
                          return (
                            <button
                              key={id}
                              onClick={() => setAppMenuPosition(id)}
                              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                                active
                                  ? 'bg-accent/15 text-accent border-[var(--accent)]'
                                  : 'text-text-secondary border-transparent bg-[var(--fill)] hover:text-text-primary hover:bg-[var(--fill-strong)]'
                              }`}
                            >
                              <MenuIcon size={14} className="shrink-0" />
                              {label}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}
                  <div className="py-3 border-b border-[var(--border)] last:border-b-0">
                    <div className="flex items-center gap-2.5 mb-2.5">
                      <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#0d9488' }}>
                        <PanelLeft size={13} className="text-white" strokeWidth={2.25} />
                      </div>
                      <div className="min-w-0">
                        <span className="text-text-primary text-sm">Navigation style</span>
                        <p className="text-text-muted text-[11px]">Classic docks the menu to an edge; Pill floats a compact rounded bar over the page. Follows the position and auto-hide settings. Desktop only.</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap pl-[34px]">
                      {([['classic', 'Classic'], ['pill', 'Pill']] as const).map(([id, label]) => (
                        <button
                          key={id}
                          onClick={() => setNavStyle(id)}
                          className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                            navStyle === id
                              ? 'bg-accent/15 text-accent border-[var(--accent)]'
                              : 'text-text-secondary border-transparent bg-[var(--fill)] hover:text-text-primary hover:bg-[var(--fill-strong)]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <Row
                    icon={PanelLeft}
                    iconColor="#64748b"
                    label="Flat menu"
                    sub="The menu from older versions: a solid bar docked flush to the window edge, with the page beside it rather than under it. Classic style only. Desktop only."
                  >
                    <Toggle on={flatNav && navStyle !== 'pill'} locked={navStyle === 'pill'} onClick={() => setFlatNav(!flatNav)} />
                  </Row>
                  <Row
                    icon={Minimize2}
                    iconColor="#0d9488"
                    label="Auto-hide navigation"
                    sub="Hide the nav menu until you move the pointer to the edge of the window it sits on, like an auto-hiding taskbar. Desktop only."
                  >
                    <Toggle on={autoHideNav && navStyle !== 'pill'} locked={navStyle === 'pill'} onClick={() => setAutoHideNav(!autoHideNav)} />
                  </Row>
                  {autoHideNav && navStyle !== 'pill' && (
                    <Row
                      icon={Minimize2}
                      iconColor="#0d9488"
                      label="Reveal area"
                      sub="How close to the edge the pointer needs to get to bring the menu back"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="range" min={4} max={120} step={4}
                          value={autoHideNavZone}
                          onChange={(e) => setAutoHideNavZone(parseInt(e.target.value))}
                          className="w-28 accent-[var(--accent)]"
                        />
                        <span className="text-text-muted text-xs tabular-nums w-10 text-right">{autoHideNavZone}px</span>
                      </div>
                    </Row>
                  )}
                </SettingsGroup>
                <SettingsGroup title="Menu">
                  {sideNav ? (
                    <div className="py-3 border-b border-[var(--border)] last:border-b-0">
                      <div className="flex items-center gap-2.5 mb-2.5">
                        <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#6366f1' }}>
                          <ListOrdered size={13} className="text-white" strokeWidth={2.25} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <span className="text-text-primary text-sm">Menu items</span>
                          <p className="text-text-muted text-[11px]">Sorted into sections · tap the eye to show or hide a page or group</p>
                        </div>
                        {!sideNavIsDefault && (
                          <button
                            onClick={resetSideNav}
                            title="Show every page again"
                            className="flex items-center gap-1 text-[11px] text-text-muted hover:text-text-primary transition-colors shrink-0"
                          >
                            <RotateCcw size={11} /> Reset
                          </button>
                        )}
                      </div>
                      <div className="pl-[34px] space-y-3">
                        {sideSections.map((sec) => (
                          <div key={sec.id}>
                            {sec.label && <div className="text-[11px] font-medium text-text-muted mb-1.5">{sec.label}</div>}
                            <div className="space-y-1.5">
                              {sec.rows.map((row) => (row.kind === 'item'
                                ? sideMenuRow(row.item.view, row.item.icon, row.item.label, !!row.item.alwaysVisible)
                                : (
                                  <div key={row.group.id} className="space-y-1.5">
                                    {row.page
                                      ? sideMenuRow(row.page.view, row.page.icon, row.page.label, !!row.page.alwaysVisible)
                                      : sideMenuRow(row.group.id, row.group.icon, row.group.label, false)}
                                    {row.items.map((i) => sideMenuRow(i.view, i.icon, i.label, !!i.alwaysVisible, true, !row.page && !!sideNavHidden[row.group.id]))}
                                  </div>
                                )))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                  <div className="py-3 border-b border-[var(--border)] last:border-b-0">
                    <div className="flex items-center gap-2.5 mb-2.5">
                      <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#6366f1' }}>
                        <ListOrdered size={13} className="text-white" strokeWidth={2.25} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="text-text-primary text-sm">Menu items</span>
                        <p className="text-text-muted text-[11px]">Drag to reorder · tap the eye to show or hide a tab · the rest are under Explore</p>
                      </div>
                      {!navIsDefault && (
                        <button
                          onClick={resetNav}
                          title="Restore the default menu items and order"
                          className="flex items-center gap-1 text-[11px] text-text-muted hover:text-text-primary transition-colors shrink-0"
                        >
                          <RotateCcw size={11} /> Reset
                        </button>
                      )}
                    </div>
                    <div className="pl-[34px] space-y-1.5">
                      {navRows.map((item, idx) => {
                        const shown = isNavItemVisible(item, navVisibility, isElectron)
                        return (
                          <div
                            key={item.view}
                            draggable
                            onDragStart={(e) => { setNavDragIdx(idx); e.dataTransfer.effectAllowed = 'move' }}
                            onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setNavOverIdx(idx) }}
                            onDrop={(e) => { e.preventDefault(); if (navDragIdx !== null) moveNavItem(navDragIdx, idx); setNavDragIdx(null); setNavOverIdx(null) }}
                            onDragEnd={() => { setNavDragIdx(null); setNavOverIdx(null) }}
                            className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl border cursor-grab active:cursor-grabbing transition-colors ${
                              navDragIdx === idx
                                ? 'opacity-50 border-[var(--accent)] bg-[var(--surface-overlay)]'
                                : navOverIdx === idx
                                  ? 'border-[var(--accent)] bg-accent/10'
                                  : 'border-transparent bg-[var(--fill)]'
                            }`}
                          >
                            <GripVertical size={14} className="text-text-muted shrink-0" />
                            <span className={`w-6 h-6 shrink-0 flex items-center justify-center transition-opacity ${shown ? 'text-text-secondary' : 'opacity-40'}`}>{item.icon}</span>
                            <span className={`text-sm truncate transition-colors ${shown ? 'text-text-primary' : 'text-text-muted'}`}>{item.label}</span>
                            {item.alwaysVisible ? (
                              <span className="ml-auto shrink-0 text-[10px] font-semibold uppercase tracking-widest text-text-muted">
                                Always shown
                              </span>
                            ) : (
                              <button
                                onClick={() => setNavItemVisible(item.view, !shown)}
                                title={shown ? 'Hide from menu' : 'Add to menu'}
                                className="ml-auto shrink-0 p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-[var(--surface-raised)] transition-colors"
                              >
                                {shown ? <Eye size={15} /> : <EyeOff size={15} />}
                              </button>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                  )}
                  {ctrlRows.length > 0 && (
                    <div className="py-3 border-b border-[var(--border)] last:border-b-0">
                      <div className="flex items-center gap-2.5 mb-2.5">
                        <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#8b5cf6' }}>
                          <ListOrdered size={13} className="text-white" strokeWidth={2.25} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <span className="text-text-primary text-sm">Menu controls</span>
                          <p className="text-text-muted text-[11px]">The buttons at the foot of the menu — reorder or hide them</p>
                        </div>
                        {!ctrlIsDefault && (
                          <button
                            onClick={resetControls}
                            title="Restore the default controls and order"
                            className="flex items-center gap-1 text-[11px] text-text-muted hover:text-text-primary transition-colors shrink-0"
                          >
                            <RotateCcw size={11} /> Reset
                          </button>
                        )}
                      </div>
                      <div className="pl-[34px] space-y-1.5">
                        {ctrlRows.map((ctrl, idx) => {
                          const shown = navControlVisibility[ctrl.id] ?? true
                          return (
                            <div
                              key={ctrl.id}
                              draggable
                              onDragStart={(e) => { setCtrlDragIdx(idx); e.dataTransfer.effectAllowed = 'move' }}
                              onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setCtrlOverIdx(idx) }}
                              onDrop={(e) => { e.preventDefault(); if (ctrlDragIdx !== null) moveNavControl(ctrlDragIdx, idx); setCtrlDragIdx(null); setCtrlOverIdx(null) }}
                              onDragEnd={() => { setCtrlDragIdx(null); setCtrlOverIdx(null) }}
                              className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl border cursor-grab active:cursor-grabbing transition-colors ${
                                ctrlDragIdx === idx
                                  ? 'opacity-50 border-[var(--accent)] bg-[var(--surface-overlay)]'
                                  : ctrlOverIdx === idx
                                    ? 'border-[var(--accent)] bg-accent/10'
                                    : 'border-transparent bg-[var(--fill)]'
                              }`}
                            >
                              <GripVertical size={14} className="text-text-muted shrink-0" />
                              <span className={`w-6 h-6 shrink-0 flex items-center justify-center transition-opacity ${shown ? 'text-text-secondary' : 'opacity-40'}`}>{ctrl.icon}</span>
                              <span className={`text-sm truncate transition-colors ${shown ? 'text-text-primary' : 'text-text-muted'}`}>{ctrl.label}</span>
                              <button
                                onClick={() => setNavControlVisible(ctrl.id, !shown)}
                                title={shown ? 'Hide from menu' : 'Show in menu'}
                                className="ml-auto shrink-0 p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-[var(--surface-raised)] transition-colors"
                              >
                                {shown ? <Eye size={15} /> : <EyeOff size={15} />}
                              </button>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </SettingsGroup>
                <SettingsGroup title="Home">
                  <div className="py-3 border-b border-[var(--border)] last:border-b-0">
                    <div className="flex items-center gap-2.5 mb-2.5">
                      <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#0ea5e9' }}>
                        <Home size={13} className="text-white" strokeWidth={2.25} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="text-text-primary text-sm">Home screen</span>
                        <p className="text-text-muted text-[11px]">Choose which sections show on the Home tab</p>
                      </div>
                      {!homeIsDefault && (
                        <button
                          onClick={resetHome}
                          title="Restore all Home sections"
                          className="flex items-center gap-1 text-[11px] text-text-muted hover:text-text-primary transition-colors shrink-0"
                        >
                          <RotateCcw size={11} /> Reset
                        </button>
                      )}
                    </div>
                    <div className="pl-[34px] space-y-1.5">
                      {HOME_SECTIONS.filter((section) => !section.staffOnly || hasChatAccess(account)).map((section) => {
                        const shown = isHomeSectionVisible(section.id, homeSectionVisibility)
                        return (
                          <div key={section.id} className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl border border-transparent bg-[var(--fill)]">
                            <span className={`w-6 h-6 shrink-0 flex items-center justify-center transition-opacity ${shown ? 'text-text-secondary' : 'opacity-40'}`}>{section.icon}</span>
                            <span className={`text-sm truncate transition-colors ${shown ? 'text-text-primary' : 'text-text-muted'}`}>{section.label}</span>
                            <button
                              onClick={() => setHomeSectionVisible(section.id, !shown)}
                              title={shown ? 'Hide from Home' : 'Show on Home'}
                              className="ml-auto shrink-0 p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-[var(--surface-raised)] transition-colors"
                            >
                              {shown ? <Eye size={15} /> : <EyeOff size={15} />}
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                  {/* Editor/admin-only tabs on the mobile bottom bar (Albums, and
                      the Editor/Admin profile tab). They aren't part of the
                      NAV_ITEMS registry above (which drives the desktop side
                      menu) — desktop reaches those views via the profile avatar /
                      "Edit albums" button — so they get their own toggle here,
                      shown only to editors/admins on the web build where the
                      bottom bar exists. Reuses the shared navVisibility map. */}
                  {!isElectron && showStaffProfile(account) && (
                    <div className="py-3 border-b border-[var(--border)] last:border-b-0">
                      <div className="flex items-center gap-2.5 mb-2.5">
                        <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#f59e0b' }}>
                          <ShieldCheck size={13} className="text-white" strokeWidth={2.25} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <span className="text-text-primary text-sm">Staff tabs (mobile)</span>
                          <p className="text-text-muted text-[11px]">Show or hide staff tabs in the mobile bottom bar</p>
                        </div>
                      </div>
                      <div className="pl-[34px] space-y-1.5">
                        {([
                          // The profile tab keys off the same helpers BottomNav
                          // routes with, so the toggle can't end up pointing at a
                          // different view than the tab it's meant to hide.
                          { view: staffProfileView(account), label: staffProfileLabel(account), icon: <ShieldCheck size={18} /> },
                        ]).map((item) => {
                          const shown = navVisibility[item.view] ?? true
                          return (
                            <div key={item.view} className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl border border-transparent bg-[var(--fill)]">
                              <span className={`w-6 h-6 shrink-0 flex items-center justify-center transition-opacity ${shown ? 'text-text-secondary' : 'opacity-40'}`}>{item.icon}</span>
                              <span className={`text-sm truncate transition-colors ${shown ? 'text-text-primary' : 'text-text-muted'}`}>{item.label}</span>
                              <button
                                onClick={() => setNavItemVisible(item.view, !shown)}
                                title={shown ? 'Hide from menu' : 'Show in menu'}
                                className="ml-auto shrink-0 p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-[var(--surface-raised)] transition-colors"
                              >
                                {shown ? <Eye size={15} /> : <EyeOff size={15} />}
                              </button>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </SettingsGroup>
              </div>
            )}

            {/* ── Playback ── */}
            {!settingsQueryTrimmed && tab === 'playback' && (
              <div>
                <SettingsTitle>Playback</SettingsTitle>
                <SettingsGroup title="Playback">
                  <Row
                    icon={ListOrdered}
                    iconColor="#7c3aed"
                    label="Remember queue and now playing"
                    sub="Restore your queue, current track and position on this device when you reopen. Playback stays paused."
                  >
                    <Toggle on={rememberQueue} onClick={() => setRememberQueue(!rememberQueue)} />
                  </Row>
                  {devices.length > 0 && (
                    <Row icon={Volume2} iconColor="#2563eb" label="Audio output">
                      <ThemedSelect
                        value={audioOutput}
                        onChange={setAudioOutput}
                        options={[
                          { value: '', label: 'Default' },
                          ...devices.map((d) => ({ value: d.deviceId, label: d.label || `Device ${d.deviceId.slice(0, 6)}` })),
                        ]}
                        className="bg-[var(--fill)] text-text-primary text-xs rounded-full px-3 py-1.5 border border-transparent min-w-0 max-w-[180px]"
                      />
                    </Row>
                  )}
                  <Row
                    icon={Zap}
                    iconColor="#7c3aed"
                    label="Crossfade"
                    labelExtra={<div className="ml-2 translate-y-[3px]"><Toggle on={crossfadeEnabled} onClick={() => setCrossfade(!crossfadeEnabled, crossfadeDuration)} /></div>}
                  >
                    {crossfadeEnabled && (
                      <div className="flex items-center gap-2">
                        <input
                          type="range" min={1} max={12} step={1}
                          value={crossfadeDuration}
                          onChange={(e) => setCrossfade(true, parseInt(e.target.value))}
                          className="w-20 accent-[var(--accent)]"
                        />
                        <span className="text-text-muted text-xs tabular-nums w-10 text-right">{crossfadeDuration}s</span>
                      </div>
                    )}
                  </Row>
                  <Row
                    icon={Waves}
                    iconColor="#0ea5e9"
                    label="Smooth fade when pausing"
                    labelExtra={<div className="ml-2 translate-y-[3px]"><Toggle on={pauseFadeEnabled} onClick={() => setPauseFade(!pauseFadeEnabled)} /></div>}
                  />
                  <Row
                    icon={Headphones}
                    iconColor="#2563eb"
                    label="Pause when headphones disconnect"
                    sub="And play again when they reconnect"
                    labelExtra={<div className="ml-2 translate-y-[3px]"><Toggle on={pauseOnDisconnect} onClick={() => setPauseOnDisconnect(!pauseOnDisconnect)} /></div>}
                  />
                </SettingsGroup>
                <SettingsGroup title="Your devices">
                  <Row
                    icon={MonitorSpeaker}
                    iconColor="#16a34a"
                    label="Connect your devices"
                    sub="See and control what your other devices play, and let them control this one"
                    labelExtra={<div className="ml-2 translate-y-[3px]"><Toggle on={connectDevices} onClick={() => setConnectDevices(!connectDevices)} /></div>}
                  />
                </SettingsGroup>
                <SettingsGroup title="Seek bar">
                  <Row
                    icon={AudioWaveform}
                    iconColor="#8b5cf6"
                    label="Waveform seek bar"
                    sub="Show the song as a waveform in the player bar"
                    labelExtra={<div className="ml-2 translate-y-[3px]"><Toggle on={waveformSeek} onClick={() => setWaveformSeek(!waveformSeek)} /></div>}
                  />
                  {waveformSeek && (
                    <>
                      <Row
                        icon={MessageCircle}
                        iconColor="#f59e0b"
                        label="Comments on the seek bar"
                        sub="Timed comments as avatars above the waveform"
                        labelExtra={<div className="ml-2 translate-y-[3px]"><Toggle on={seekBarComments} onClick={() => setSeekBarComments(!seekBarComments)} /></div>}
                      />
                      <Row
                        icon={MessageSquareQuote}
                        iconColor="#ec4899"
                        label="Comment pop-ups"
                        sub="Show a timed comment as the song reaches it"
                        labelExtra={<div className="ml-2 translate-y-[3px]"><Toggle on={commentPopups} onClick={() => setCommentPopups(!commentPopups)} /></div>}
                      />
                    </>
                  )}
                </SettingsGroup>
                <SettingsGroup title="Songs">
                  <Row
                    icon={FileText}
                    iconColor="#059669"
                    label="Prefer OG version"
                    labelExtra={<div className="ml-2 translate-y-[3px]"><Toggle on={preferOgVersion} onClick={() => setPreferOgVersion(!preferOgVersion)} /></div>}
                  />
                  <Row
                    icon={Star}
                    iconColor="#f59e0b"
                    label="Ask me to rate songs"
                    sub="After most of a song you haven’t rated, a small card asks for stars"
                  >
                    <Toggle on={ratePrompts} onClick={() => setRatePrompts(!ratePrompts)} />
                  </Row>
                  <Row
                    icon={Images}
                    iconColor="#d946ef"
                    label="Rotate suggested covers"
                    sub="Songs without a custom cover show a different cover from the API files each play"
                    labelExtra={<div className="ml-2 translate-y-[3px]"><Toggle on={rotateSuggestedCovers} onClick={() => setRotateSuggestedCovers(!rotateSuggestedCovers)} /></div>}
                  />
                  <Row
                    icon={Images}
                    iconColor="#0ea5e9"
                    label="Covers from every comp"
                    sub="Suggest and pick covers from every comp in Files, not just the main one"
                    labelExtra={<div className="ml-2 translate-y-[3px]"><Toggle on={coversFromAllComps} onClick={() => setCoversFromAllComps(!coversFromAllComps)} /></div>}
                  />
                  <div className="py-2">
                    <EraCoversSection />
                  </div>
                </SettingsGroup>
                <SettingsGroup title="Sleep timer">
                  <Row icon={Clock} iconColor="#4f46e5" label="Sleep timer">
                    <div className="flex items-center gap-2">
                      {sleepTimerEnd ? (
                        <span className="text-accent text-xs font-medium">
                          {Math.max(0, Math.ceil((sleepTimerEnd - Date.now()) / 60000))} min left
                        </span>
                      ) : (
                        <ThemedSelect
                          value={String(sleepMinutes)}
                          onChange={(v) => setSleepMinutes(parseInt(v))}
                          options={[15, 30, 45, 60, 90].map((m) => ({ value: String(m), label: `${m} min` }))}
                          className="bg-[var(--fill)] text-text-primary text-xs rounded-full px-3 py-1.5 border border-transparent"
                        />
                      )}
                      <button
                        onClick={toggleSleepTimer}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          sleepTimerEnd ? 'bg-red-500/15 text-red-400 hover:bg-red-500/25' : 'bg-accent/15 text-accent hover:bg-accent/25'
                        }`}
                      >
                        {sleepTimerEnd ? 'Cancel' : 'Start'}
                      </button>
                    </div>
                  </Row>
                </SettingsGroup>
              </div>
            )}

            {/* ── Lyrics & WRLD ── */}
            {!settingsQueryTrimmed && tab === 'lyrics' && (
              <div>
                <SettingsTitle>Lyrics &amp; WRLD</SettingsTitle>
                <SettingsGroup title="Lyrics">
                  <Row icon={AlignLeft} iconColor="#0891b2" label="Lyrics sync">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setLyricsOffset(Math.round((lyricsOffset - 0.1) * 10) / 10)}
                        title="Shift lyrics earlier"
                        className="w-7 h-7 flex items-center justify-center rounded-lg bg-[var(--fill)] hover:bg-[var(--fill-strong)] text-text-secondary hover:text-text-primary transition-colors"
                      >
                        <Minus size={13} />
                      </button>
                      <span className="text-text-muted text-xs tabular-nums w-12 text-center">
                        {lyricsOffset > 0 ? '+' : ''}{lyricsOffset.toFixed(1)}s
                      </span>
                      <button
                        onClick={() => setLyricsOffset(Math.round((lyricsOffset + 0.1) * 10) / 10)}
                        title="Shift lyrics later"
                        className="w-7 h-7 flex items-center justify-center rounded-lg bg-[var(--fill)] hover:bg-[var(--fill-strong)] text-text-secondary hover:text-text-primary transition-colors"
                      >
                        <Plus size={13} />
                      </button>
                      {lyricsOffset !== 0 && (
                        <button
                          onClick={() => setLyricsOffset(0)}
                          title="Reset to 0"
                          className="text-text-muted hover:text-text-primary text-xs transition-colors"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </Row>
                  <div className="py-3 border-b border-[var(--border)] last:border-b-0">
                    <div className="flex items-center gap-2.5 mb-2.5">
                      <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#e11d48' }}>
                        <Type size={13} className="text-white" strokeWidth={2.25} />
                      </div>
                      <div className="min-w-0">
                        <span className="text-text-primary text-sm">Lyrics font</span>
                        <p className="text-text-muted text-[11px]">Used only in the lyric panels, so lyrics can differ from the rest of the app</p>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pl-[34px]">
                      {allFontChoices.map((font) => {
                        const active = lyricsFont === font.id
                        return (
                          <button
                            key={font.id}
                            onClick={() => setLyricsFont(font.id)}
                            title={font.name}
                            className={`px-3 py-2.5 rounded-xl border text-left transition-colors ${
                              active
                                ? 'bg-accent/15 border-[var(--accent)]'
                                : 'border-transparent bg-[var(--fill)] hover:bg-[var(--fill-strong)]'
                            }`}
                          >
                            <span
                              className={`block text-base leading-tight truncate ${active ? 'text-accent' : 'text-text-primary'}`}
                              style={{ fontFamily: font.stack }}
                            >
                              Ag
                            </span>
                            <span className={`block text-[11px] mt-0.5 truncate ${active ? 'text-accent' : 'text-text-muted'}`}>
                              {font.name}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                  <div className="py-3 border-b border-[var(--border)] last:border-b-0">
                    <div className="flex items-center gap-2.5 mb-2.5">
                      <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#db2777' }}>
                        <FileText size={13} className="text-white" strokeWidth={2.25} />
                      </div>
                      <div className="min-w-0">
                        <span className="text-text-primary text-sm">Lyrics text size</span>
                        <p className="text-text-muted text-[11px]">Synced and plain lyrics everywhere — WRLD tab, now playing, mini player</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap pl-[34px]">
                      {LYRIC_TEXT_SIZES.map(({ label, value }) => {
                        const active = lyricsScale === value
                        return (
                          <button
                            key={value}
                            onClick={() => setLyricsScale(value)}
                            className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                              active
                                ? 'bg-accent/15 text-accent border-[var(--accent)]'
                                : 'text-text-secondary border-transparent bg-[var(--fill)] hover:text-text-primary hover:bg-[var(--fill-strong)]'
                            }`}
                          >
                            {label}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                  <div className="py-3 border-b border-[var(--border)] last:border-b-0">
                    <div className="flex items-center gap-2.5 mb-2.5">
                      <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#0ea5e9' }}>
                        <AlignCenter size={13} className="text-white" strokeWidth={2.25} />
                      </div>
                      <div className="min-w-0">
                        <span className="text-text-primary text-sm">Lyrics alignment</span>
                        <p className="text-text-muted text-[11px]">How lyric lines line up</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap pl-[34px]">
                      {([
                        { id: 'left' as const, label: 'Left', icon: AlignLeft },
                        { id: 'center' as const, label: 'Center', icon: AlignCenter },
                      ]).map(({ id, label, icon: AlignIcon }) => {
                        const active = lyricsAlign === id
                        return (
                          <button
                            key={id}
                            onClick={() => setLyricsAlign(id)}
                            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                              active
                                ? 'bg-accent/15 text-accent border-[var(--accent)]'
                                : 'text-text-secondary border-transparent bg-[var(--fill)] hover:text-text-primary hover:bg-[var(--fill-strong)]'
                            }`}
                          >
                            <AlignIcon size={14} className="shrink-0" />
                            {label}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                  <Row
                    icon={Eye}
                    iconColor="#64748b"
                    label="Blur inactive lyrics"
                    sub="Soften every synced line except the one playing"
                    labelExtra={<div className="ml-2 translate-y-[3px]"><Toggle on={lyricsBlur} onClick={() => setLyricsBlur(!lyricsBlur)} /></div>}
                  >
                    {lyricsBlur && (
                      <div className="flex items-center gap-2">
                        <input
                          type="range" min={0.25} max={4} step={0.25}
                          value={lyricsBlurAmount}
                          onChange={(e) => setLyricsBlurAmount(parseFloat(e.target.value))}
                          className="w-20 accent-[var(--accent)]"
                        />
                        <span className="text-text-muted text-xs tabular-nums w-10 text-right">{lyricsBlurAmount}×</span>
                      </div>
                    )}
                  </Row>
                  <div className="py-3 border-b border-[var(--border)] last:border-b-0">
                    <div className="flex items-center gap-2.5 mb-2.5">
                      <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#9333ea' }}>
                        <Palette size={13} className="text-white" strokeWidth={2.25} />
                      </div>
                      <div className="min-w-0">
                        <span className="text-text-primary text-sm">Lyric colors</span>
                        <p className="text-text-muted text-[11px]">Color the line being sung and the ones that aren't — WRLD tab, now playing, mini player</p>
                      </div>
                    </div>
                    <div className="flex flex-col gap-2.5 pl-[34px]">
                      <LyricColorRow
                        label="Current line"
                        presets={LYRIC_ACTIVE_PRESETS}
                        value={lyricsColorActive}
                        fallback="#ffffff"
                        onChange={setLyricsColorActive}
                      />
                      <LyricColorRow
                        label="Other lines"
                        presets={LYRIC_INACTIVE_PRESETS}
                        value={lyricsColorInactive}
                        fallback="#9ca3af"
                        onChange={setLyricsColorInactive}
                      />
                    </div>
                  </div>
                </SettingsGroup>
                <SettingsGroup title="WRLD">
                  <Row
                    icon={Disc}
                    iconColor="#8b5cf6"
                    label="Theme background in WRLD"
                    sub="Use the app's theme behind the WRLD tab instead of the playing song's cover"
                  >
                    <Toggle on={wrldThemeBackground} onClick={() => setWrldThemeBackground(!wrldThemeBackground)} />
                  </Row>
                  <Row
                    icon={Disc}
                    iconColor="#8b5cf6"
                    label="Old WRLD style"
                    sub="WRLD's own player and lyrics instead of the widgets"
                  >
                    <Toggle on={!wrldWidgets} onClick={() => setWrldWidgets(!wrldWidgets)} />
                  </Row>
                  {wrldWidgets && (
                    <Row
                      icon={Disc}
                      iconColor="#8b5cf6"
                      label="999 FM in WRLD"
                      sub="A 999 FM card in WRLD's widgets while it's on, or opened from WRLD's toolbar without tuning in: votes, suggestions and chat"
                    >
                      <Toggle on={wrldFm} onClick={() => setWrldFm(!wrldFm)} />
                    </Row>
                  )}
                  {wrldWidgets && wrldFm && (
                    <Row
                      icon={Bell}
                      iconColor="#8b5cf6"
                      label="Sound for 999 FM chat and votes"
                      sub="Play the notification sound for new chat lines and when a vote starts, while the 999 FM card is up"
                    >
                      <Toggle on={wrldFmSound} onClick={() => setWrldFmSound(!wrldFmSound)} />
                    </Row>
                  )}
                  <Row
                    icon={Users}
                    iconColor="#8b5cf6"
                    label="Listening party in WRLD"
                    sub="A party card in WRLD while you're in a listening party, or opened from WRLD's toolbar: what's playing, who's in and the chat"
                  >
                    <Toggle on={wrldParty} onClick={() => setWrldParty(!wrldParty)} />
                  </Row>
                  <Row
                    icon={MessageCircle}
                    iconColor="#8b5cf6"
                    label="Comments in WRLD"
                    sub="A card in WRLD with the playing song's comments, opened from WRLD's toolbar or a comment notice"
                  >
                    <Toggle on={wrldComments} onClick={() => setWrldComments(!wrldComments)} />
                  </Row>
                  <VizSettings />
                </SettingsGroup>
              </div>
            )}

            {/* ── Connections ── */}
            {!settingsQueryTrimmed && tab === 'connections' && (
              <div>
                <SettingsTitle>Connections</SettingsTitle>
                <SettingsGroup title="Last.fm">
                  <Row
                    icon={CloudUpload}
                    iconColor="#d51007"
                    label="Last.fm scrobbling"
                    sub={
                      !lastfmConfigured() ? 'Unavailable — this build has no Last.fm API key'
                      : lastfmError ? lastfmError
                      : lastfmUser ? `Connected as ${lastfmUser}`
                      : lastfmWaiting ? 'Approve access on last.fm, then come back here'
                      : 'Send what you listen to, to your Last.fm profile'
                    }
                    labelExtra={lastfmUser
                      ? <div className="ml-2 translate-y-[3px]"><Toggle on={lastfmEnabled} onClick={() => setLastfmEnabled(!lastfmEnabled)} /></div>
                      : undefined}
                  >
                    {lastfmConfigured() && (
                      lastfmUser ? (
                        <button
                          onClick={disconnectLastfm}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium transition-colors bg-red-500/15 text-red-400 hover:bg-red-500/25"
                        >
                          Disconnect
                        </button>
                      ) : lastfmWaiting ? (
                        <div className="flex items-center gap-2">
                          <Loader2 size={14} className="animate-spin text-text-muted" />
                          <button
                            onClick={stopLastfmPoll}
                            className="px-3 py-1.5 rounded-lg text-xs font-medium transition-colors bg-[var(--surface-overlay)] text-text-secondary hover:text-text-primary border border-[var(--border)]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={connectLastfm}
                          disabled={lastfmBusy}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium transition-colors bg-accent/15 text-accent hover:bg-accent/25 disabled:opacity-50"
                        >
                          Connect
                        </button>
                      )
                    )}
                  </Row>
                </SettingsGroup>
                {isElectron && (
                  <SettingsGroup title="Discord">
                    <Row icon={MessageCircle} iconColor="#5865f2" label="Show Discord Status">
                      <Toggle on={appSettings.discordRpcEnabled} onClick={() => setSetting('discordRpcEnabled', !appSettings.discordRpcEnabled)} />
                    </Row>
                    {appSettings.discordRpcEnabled && (
                      <Row
                        icon={MessageCircle}
                        iconColor="#5865f2"
                        label="Status header"
                        sub={
                          appSettings.discordRpcLabel === 'song'
                            ? 'Shows "Listening to <song name>"'
                            : appSettings.discordRpcLabel === 'app'
                              ? 'Shows "Listening to Unreleased"'
                              : 'Shows "Listening to Juice WRLD"'
                        }
                      >
                        <ThemedSelect
                          value={appSettings.discordRpcLabel}
                          onChange={(v) => setSetting('discordRpcLabel', v)}
                          options={[
                            { value: 'artist', label: 'Artist' },
                            { value: 'song', label: 'Song name' },
                            { value: 'app', label: 'Unreleased' },
                          ]}
                          className="bg-[var(--fill)] text-text-primary text-xs rounded-full px-3 py-1.5 border border-transparent"
                        />
                      </Row>
                    )}
                  </SettingsGroup>
                )}
                <SettingsGroup title="Downloads">
                  <Row
                    icon={Server}
                    iconColor="#0ea5e9"
                    label="Distributed CDN downloads"
                    sub="Use the peer-to-peer CDN network for faster downloads when available. Turning this off always downloads from the origin server."
                  >
                    <Toggle
                      on={cdnEnabled}
                      onClick={() => {
                        const next = !cdnEnabled
                        cdnService.setEnabled(next)
                        setCdnEnabled(next)
                      }}
                    />
                  </Row>
                </SettingsGroup>
              </div>
            )}

            {/* ── Desktop ── */}
            {!settingsQueryTrimmed && tab === 'desktop' && <DesktopSettings />}

            {/* ── Shortcuts ── */}
            {!settingsQueryTrimmed && tab === 'shortcuts' && (
              <div>
                <SettingsTitle action={
                  <button
                    onClick={() => { setRecording(null); resetHotkeyBindings(); resetGlobalHotkeyBindings() }}
                    className="flex items-center gap-1.5 text-xs text-text-muted hover:text-text-primary transition-colors px-2.5 py-1.5 rounded-lg bg-[var(--fill)] hover:bg-[var(--fill-strong)] border border-transparent shrink-0"
                    title="Restore every shortcut to its default"
                  >
                    <RotateCcw size={12} /> Reset to defaults
                  </button>
                }>Keyboard shortcuts</SettingsTitle>
                <SettingsGroup footer='Click a shortcut, then press the keys. Esc cancels · Backspace clears. Shortcuts work while the app window is focused.'>
                  <Row icon={Clock} iconColor="#4f46e5" label="Skip amount" sub="How far skip-forward / skip-backward jump">
                    <ThemedSelect
                      value={String(hotkeySeekSeconds)}
                      onChange={(v) => setHotkeySeekSeconds(parseInt(v))}
                      options={[5, 10, 15, 30, 60].map((s) => ({ value: String(s), label: `${s} seconds` }))}
                      className="bg-[var(--fill)] text-text-primary text-xs rounded-full px-3 py-1.5 border border-transparent"
                    />
                  </Row>
                  {isElectron && (
                    <Row
                      icon={Globe}
                      iconColor="#0ea5e9"
                      label="Global shortcuts"
                      sub="Also trigger the global-column shortcuts below when the app is in the background. Only shortcuts that use a modifier (Ctrl, Alt…) or a media key can be global — plain keys can't be captured system-wide."
                      labelExtra={<div className="ml-2 translate-y-[3px]"><Toggle on={globalHotkeysEnabled} onClick={() => setGlobalHotkeysEnabled(!globalHotkeysEnabled)} /></div>}
                    />
                  )}
                </SettingsGroup>
                {HOTKEY_CATEGORIES.map((category) => {
                  const actions = HOTKEY_ACTIONS.filter((a) => a.category === category && (isElectron || !a.electronOnly) && (developerMode || !a.devModeOnly))
                  if (actions.length === 0) return null
                  return (
                    <div key={category} className="mb-6 last:mb-0">
                      <div className="flex items-center gap-2 mb-1.5 px-4">
                        <p className="flex-1 min-w-0 text-[11px] font-semibold uppercase tracking-wider text-text-muted">{category}</p>
                        {isElectron && (
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="w-[134px] text-center text-[10px] font-semibold uppercase tracking-widest text-text-muted">In-app</span>
                            <span className="w-[134px] text-center text-[10px] font-semibold uppercase tracking-widest text-text-muted">Global</span>
                          </div>
                        )}
                      </div>
                      <div className="glass-pane rounded-2xl divide-y divide-[var(--border)]">
                        {actions.map((action) => {
                          const appBinding = effectiveBinding(action.id, hotkeyBindings)
                          const appTokens = comboTokens(appBinding)
                          const isRecordingApp = recording?.id === action.id && recording.column === 'app'
                          const globalBinding = effectiveGlobalBinding(action.id, globalHotkeyBindings)
                          const globalTokens = comboTokens(globalBinding)
                          const isRecordingGlobal = recording?.id === action.id && recording.column === 'global'
                          return (
                            <div key={action.id} className="flex items-center gap-2 px-4 py-2">
                              <span className="flex-1 min-w-0 text-text-secondary text-sm truncate">{action.label}</span>
                              {/* Each column is a fixed width (button + reserved clear-button slot,
                                  present or not) so the two columns line up with their headers and
                                  with each other row-to-row regardless of combo length. */}
                              <div className="shrink-0 flex items-center gap-1 w-[134px]">
                                <button
                                  onClick={() => setRecording(isRecordingApp ? null : { id: action.id, column: 'app' })}
                                  className={`flex-1 min-w-0 flex items-center justify-center flex-wrap gap-1 px-2 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                                    isRecordingApp
                                      ? 'border-accent text-accent bg-accent/10 animate-pulse'
                                      : appTokens.length > 0
                                        ? 'border-[var(--border)] bg-[var(--surface-overlay)] hover:bg-[var(--surface-raised)]'
                                        : 'border-dashed border-[var(--border)] text-text-muted hover:text-text-primary hover:bg-[var(--surface-overlay)]'
                                  }`}
                                  title={isRecordingApp ? 'Press a key combination…' : 'Click to change the in-app shortcut'}
                                >
                                  {isRecordingApp ? (
                                    'Press keys…'
                                  ) : appTokens.length > 0 ? (
                                    appTokens.map((t, i) => (
                                      <kbd key={i} className="px-1.5 py-0.5 rounded bg-[var(--surface-highest)] text-text-primary text-[10px] font-semibold leading-none border border-[var(--border)] tabular-nums">
                                        {t}
                                      </kbd>
                                    ))
                                  ) : (
                                    'Not set'
                                  )}
                                </button>
                                {appTokens.length > 0 && !isRecordingApp ? (
                                  <button
                                    onClick={() => { setHotkeyBinding(action.id, ''); if (isRecordingApp) setRecording(null) }}
                                    title="Clear the in-app shortcut"
                                    className="shrink-0 p-1.5 rounded-lg text-text-muted hover:text-red-400 hover:bg-[var(--surface-overlay)] transition-colors"
                                  >
                                    <X size={13} />
                                  </button>
                                ) : (
                                  <span className="shrink-0 w-[25px]" aria-hidden="true" />
                                )}
                              </div>
                              {isElectron && (
                                <div className="shrink-0 flex items-center gap-1 w-[134px]">
                                  <button
                                    onClick={() => setRecording(isRecordingGlobal ? null : { id: action.id, column: 'global' })}
                                    className={`flex-1 min-w-0 flex items-center justify-center flex-wrap gap-1 px-2 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                                      isRecordingGlobal
                                        ? 'border-accent text-accent bg-accent/10 animate-pulse'
                                        : globalTokens.length > 0
                                          ? 'border-[var(--border)] bg-[var(--surface-overlay)] hover:bg-[var(--surface-raised)]'
                                          : 'border-dashed border-[var(--border)] text-text-muted hover:text-text-primary hover:bg-[var(--surface-overlay)]'
                                    }`}
                                    title={isRecordingGlobal ? 'Press a key combination (needs a modifier or media key)…' : 'Click to change the global (OS-wide) shortcut'}
                                  >
                                    {isRecordingGlobal ? (
                                      'Press keys…'
                                    ) : globalTokens.length > 0 ? (
                                      globalTokens.map((t, i) => (
                                        <kbd key={i} className="px-1.5 py-0.5 rounded bg-[var(--surface-highest)] text-text-primary text-[10px] font-semibold leading-none border border-[var(--border)] tabular-nums">
                                          {t}
                                        </kbd>
                                      ))
                                    ) : (
                                      'Not set'
                                    )}
                                  </button>
                                  {globalTokens.length > 0 && !isRecordingGlobal ? (
                                    <button
                                      onClick={() => { setGlobalHotkeyBinding(action.id, ''); if (isRecordingGlobal) setRecording(null) }}
                                      title="Clear the global shortcut"
                                      className="shrink-0 p-1.5 rounded-lg text-text-muted hover:text-red-400 hover:bg-[var(--surface-overlay)] transition-colors"
                                    >
                                      <X size={13} />
                                    </button>
                                  ) : (
                                    <span className="shrink-0 w-[25px]" aria-hidden="true" />
                                  )}
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {/* ── Library & storage ── */}
            {!settingsQueryTrimmed && tab === 'library' && isElectron && (
              <div>
                <SettingsTitle>Library &amp; storage</SettingsTitle>
                <SettingsGroup title="Library folders" footer={libraryLastScanned ? `Last scanned ${new Date(libraryLastScanned).toLocaleString()} · ${libraryTrackCount} tracks` : 'Folders on this computer that are scanned into your Library.'}>
                  <div className="py-3 border-b border-[var(--border)]">
                    <div className="space-y-2 mb-3">
                      {libraryFolders.length === 0 && (
                        <p className="text-text-muted text-xs">No folders added yet.</p>
                      )}
                      {libraryFolders.map((folder) => (
                        <div key={folder} className="flex items-center gap-2 bg-[var(--fill)] rounded-lg px-3 py-2 border border-transparent">
                          <FolderOpen size={13} className="text-text-muted shrink-0" />
                          <span className="flex-1 text-text-primary text-xs truncate" title={folder}>{folder}</span>
                          <button
                            onClick={() => removeLibraryFolder(folder)}
                            title="Remove folder"
                            aria-label={`Remove ${folder}`}
                            className="text-text-muted hover:text-red-400 transition-colors text-xs px-1"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={async () => { if (!el) return; const p = await el.pickFolder(); if (p) addLibraryFolder(p) }}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[var(--surface-overlay)] border border-[var(--border)] text-text-secondary hover:text-text-primary hover:bg-[var(--surface-raised)] transition-colors"
                      >
                        <FolderPlus size={13} /> Add Folder
                      </button>
                      <button
                        onClick={() => scanLibrary()}
                        disabled={libraryScanning || libraryFolders.length === 0}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-accent/15 text-accent hover:bg-accent/25 disabled:opacity-40 transition-colors"
                      >
                        {libraryScanning ? <Loader2 size={13} className="animate-spin" /> : null}
                        {libraryScanning ? 'Scanning…' : 'Scan Now'}
                      </button>
                    </div>
                  </div>
                  <Row icon={RefreshCw} iconColor="#0891b2" label="Auto-refresh changed files" sub="Reload tags when a file changes on disk, e.g. edited in another app">
                    <Toggle on={libraryAutoRefresh} onClick={() => setLibraryAutoRefresh(!libraryAutoRefresh)} />
                  </Row>
                </SettingsGroup>
                <SettingsGroup title="Storage">
                  <div className="py-3 border-b border-[var(--border)]">
                    <div className="flex items-center gap-2.5 mb-2">
                      <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#0891b2' }}>
                        <FolderOpen size={13} className="text-white" strokeWidth={2.25} />
                      </div>
                      <span className="text-text-primary text-sm">Download folder</span>
                    </div>
                    <div className="flex items-center gap-2 pl-[34px]">
                      <span className="flex-1 text-text-muted text-xs truncate bg-[var(--fill)] rounded-lg px-3 py-2 border border-transparent" title={appSettings.downloadPath}>
                        {appSettings.downloadPath || 'Default Downloads folder'}
                      </span>
                      <button
                        onClick={pickDownloadFolder}
                        className="shrink-0 px-3 py-2 rounded-lg text-xs font-medium bg-[var(--fill)] hover:bg-[var(--fill-strong)] border border-transparent text-text-secondary transition-colors"
                      >
                        Change
                      </button>
                    </div>
                  </div>
                  <div className="py-3 border-b border-[var(--border)]">
                    <div className="flex items-center gap-2.5 mb-2">
                      <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#7c3aed' }}>
                        <FolderOpen size={13} className="text-white" strokeWidth={2.25} />
                      </div>
                      <span className="text-text-primary text-sm">Offline songs folder</span>
                    </div>
                    <div className="flex items-center gap-2 pl-[34px]">
                      <span className="flex-1 text-text-muted text-xs truncate bg-[var(--fill)] rounded-lg px-3 py-2 border border-transparent" title={appSettings.offlineLibraryPath}>
                        {appSettings.offlineLibraryPath || 'Default app data folder'}
                      </span>
                      <button
                        onClick={pickOfflineFolder}
                        disabled={movingOfflinePath}
                        className="shrink-0 px-3 py-2 rounded-lg text-xs font-medium bg-[var(--fill)] hover:bg-[var(--fill-strong)] border border-transparent text-text-secondary transition-colors disabled:opacity-50 flex items-center gap-1.5"
                      >
                        {movingOfflinePath && <Loader2 size={12} className="animate-spin" />}
                        {movingOfflinePath ? 'Moving…' : 'Change'}
                      </button>
                    </div>
                    {offlinePathError && (
                      <p className="text-red-400 text-[10px] mt-1.5 pl-[34px]">{offlinePathError}</p>
                    )}
                  </div>
                  <Row
                    icon={DownloadCloud}
                    iconColor="#7c3aed"
                    label="Offline downloads"
                    sub={offlineStatsLoading ? 'Calculating…' : offlineStats ? `${offlineStats.count} file${offlineStats.count === 1 ? '' : 's'} · ${formatBytes(offlineStats.totalSize)}` : undefined}
                  >
                    <button
                      onClick={loadOfflineStats}
                      disabled={offlineStatsLoading}
                      title="Refresh"
                      className="shrink-0 p-1.5 rounded-lg bg-[var(--fill)] hover:bg-[var(--fill-strong)] border border-transparent text-text-secondary transition-colors disabled:opacity-50"
                    >
                      <RefreshCw size={12} className={offlineStatsLoading ? 'animate-spin' : ''} />
                    </button>
                  </Row>
                </SettingsGroup>
              </div>
            )}

            {/* ── Plug-ins ── */}
            {!settingsQueryTrimmed && tab === 'plugins' && isElectron && vstAvailable && <VstPluginSettings />}

            {/* ── App ── */}
            {!settingsQueryTrimmed && tab === 'app' && isElectron && (
              <div>
                <SettingsTitle>App</SettingsTitle>
                <SettingsGroup title="Startup & updates">
                  <Row icon={Monitor} iconColor="#6b7280" label="Start on">
                    <ThemedSelect
                      value={appSettings.startupView}
                      onChange={(v) => setSetting('startupView', v)}
                      options={[
                        { value: 'api-tracker', label: 'Discography' },
                        { value: 'api-files', label: 'Files' },
                        { value: 'liked', label: 'Liked Songs' },
                        { value: 'playlists', label: 'Playlists' },
                      ]}
                      className="bg-[var(--fill)] text-text-primary text-xs rounded-full px-3 py-1.5 border border-transparent"
                    />
                  </Row>
                  <Row icon={BellOff} iconColor="#16a34a" label="Auto-download updates">
                    <Toggle on={appSettings.autoDownload} onClick={() => setSetting('autoDownload', !appSettings.autoDownload)} />
                  </Row>
                  {isElectron && (
                    <Row
                      icon={FlaskConical}
                      iconColor="#f59e0b"
                      label="Beta updates"
                      sub={betaEnabled
                        ? 'This install receives beta (pre-release) builds'
                        : betaMsg ?? 'Have an access code? Enter it to receive beta builds'}
                    >
                      {betaEnabled ? (
                        <Toggle on={betaEnabled} onClick={leaveBeta} />
                      ) : (
                        <div className="flex items-center gap-2 shrink-0">
                          <input
                            type="text"
                            value={betaCode}
                            onChange={(e) => { setBetaCode(e.target.value); setBetaMsg(null) }}
                            onKeyDown={(e) => { if (e.key === 'Enter') joinBeta() }}
                            placeholder="Access code"
                            className="w-32 bg-[var(--fill)] text-text-primary text-xs rounded-full px-3 py-1.5 border border-transparent placeholder:text-text-muted"
                          />
                          <button
                            onClick={joinBeta}
                            disabled={!betaCode.trim()}
                            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--fill)] hover:bg-[var(--fill-strong)] border border-transparent text-text-secondary transition-colors disabled:opacity-50"
                          >
                            Join
                          </button>
                        </div>
                      )}
                    </Row>
                  )}
                </SettingsGroup>
                <SettingsGroup title="Windows">
                  <Row
                    icon={Minus}
                    iconColor="#6b7280"
                    label="Minimize to"
                    sub={{
                      taskbar: 'Minimize keeps the window on the taskbar',
                      tray: 'Minimize hides the window to the tray icon',
                    }[appSettings.minimizeTo]}
                  >
                    <ThemedSelect
                      value={appSettings.minimizeTo}
                      onChange={(v) => setSetting('minimizeTo', v)}
                      options={[{ value: 'taskbar', label: 'Taskbar' }, { value: 'tray', label: 'Tray' }]}
                      className="bg-[var(--fill)] text-text-primary text-xs rounded-full px-3 py-1.5 border border-transparent"
                    />
                  </Row>
                  <Row icon={Minus} iconColor="#6b7280" label="Minimize to tray on close">
                    <Toggle on={appSettings.minimizeToTray} onClick={() => setSetting('minimizeToTray', !appSettings.minimizeToTray)} />
                  </Row>
                  <Row
                    icon={AppWindow}
                    iconColor="#8b5cf6"
                    label="Show current song in the window title"
                    sub="The taskbar and alt-tab label follows what's playing instead of just saying Unreleased"
                  >
                    <Toggle on={appSettings.windowTitleNowPlaying} onClick={() => setSetting('windowTitleNowPlaying', !appSettings.windowTitleNowPlaying)} />
                  </Row>
                  <Row
                    icon={AppWindow}
                    iconColor="#8b5cf6"
                    label="Remember window sizes"
                    sub="Reopen the main window and every pop-out at the size you last left it. Turning this off restores the default sizes."
                  >
                    <Toggle on={appSettings.rememberWindowSizes} onClick={() => setSetting('rememberWindowSizes', !appSettings.rememberWindowSizes)} />
                  </Row>
                  <Row
                    icon={Minus}
                    iconColor="#6b7280"
                    label="Confirm before quitting while playing"
                    sub="Ask before closing the app if a song is still playing (not when it just hides to the tray)"
                  >
                    <Toggle on={appSettings.confirmCloseWhilePlaying} onClick={() => setSetting('confirmCloseWhilePlaying', !appSettings.confirmCloseWhilePlaying)} />
                  </Row>
                  <Row
                    icon={Volume2}
                    iconColor="#0891b2"
                    label="Media key overlay"
                    sub="Show the Windows volume/media flyout when pressing media keys"
                  >
                    <Toggle on={mediaOverlayEnabled} onClick={() => setMediaOverlayEnabled(!mediaOverlayEnabled)} />
                  </Row>
                  <Row
                    icon={FlaskConical}
                    iconColor="#f59e0b"
                    label="Sandbox"
                    sub="Dock modals into a collapsible pill at the top of the window instead of a centered popup. Off restores the plain popup for every modal."
                  >
                    <Toggle on={sandboxEnabled} onClick={() => setSandboxEnabled(!sandboxEnabled)} />
                  </Row>
                </SettingsGroup>
                <SettingsGroup title="Pop-outs">
                  <div className="py-3 border-b border-[var(--border)]">
                    <div className="flex items-center gap-2.5">
                      <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#8b5cf6' }}>
                        <AppWindow size={13} className="text-white" strokeWidth={2.25} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="text-text-primary text-sm">Pop-out windows</span>
                        <p className="text-text-muted text-[11px]">Open these in their own separate window. Turn one off to keep it inside the main window instead.</p>
                      </div>
                      <div className="ml-2 shrink-0">
                        <Toggle on={anyPopout} onClick={() => { const next = !anyPopout; POPOUT_KINDS.forEach((k) => setPopoutWindow(k.key, next)) }} />
                      </div>
                    </div>
                    {anyPopout && (
                      <div className="pl-[34px] mt-2.5 space-y-2.5">
                        {POPOUT_KINDS.map(({ key, label, sub }) => (
                          <div key={key} className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-text-secondary text-sm truncate">{label}</p>
                              {sub && <p className="text-text-muted text-[11px] truncate">{sub}</p>}
                            </div>
                            <Toggle on={popoutWindows[key]} onClick={() => setPopoutWindow(key, !popoutWindows[key])} />
                          </div>
                        ))}
                      </div>
                    )}
                    {/* Equalizer is the inverse of the group above — normally an
                        in-app popover, so this opts INTO a pop-out. Still gated
                        on the master toggle: with pop-outs off there's no
                        pop-out window for it to open into. */}
                    {anyPopout && (
                      <div className="pl-[34px] mt-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-text-secondary text-sm truncate">Equalizer as pop-out</p>
                          <p className="text-text-muted text-[11px] truncate">Open the equalizer in its own window instead of an in-app panel</p>
                        </div>
                        <Toggle on={popoutWindows.equalizer} onClick={() => setPopoutWindow('equalizer', !popoutWindows.equalizer)} />
                      </div>
                    )}
                  </div>
                  <Row
                    icon={PictureInPicture2}
                    iconColor="#8b5cf6"
                    label="Solo mini player"
                    sub="Hide the main window and other pop-outs while the mini player is open — restored when it closes"
                  >
                    <Toggle on={appSettings.miniPlayerHidesWindows} onClick={() => setSetting('miniPlayerHidesWindows', !appSettings.miniPlayerHidesWindows)} />
                  </Row>
                  <Row
                    icon={ScrollText}
                    iconColor="#ec4899"
                    label="Lyric line in mini player"
                    sub="The line being sung, under the title, for songs with synced lyrics"
                  >
                    <Toggle on={miniLyricLine} onClick={() => setMiniLyricLine(!miniLyricLine)} />
                  </Row>
                </SettingsGroup>
                <SettingsGroup title="Advanced">
                  <Row icon={Wrench} iconColor="#6b7280" label="Developer options" sub="Shows a Developer tab with cache & diagnostics tools">
                    <Toggle on={developerMode} onClick={() => setDeveloperMode(!developerMode)} />
                  </Row>
                </SettingsGroup>
              </div>
            )}

            {/* ── Developer ── */}
            {!settingsQueryTrimmed && tab === 'developer' && isElectron && developerMode && (
              <div>
                <SettingsTitle>Developer</SettingsTitle>
                <SettingsGroup title="Tools">
                  <Row icon={FileText} iconColor="#6b7280" label="Diagnostic logs" sub="Opens the folder with current-run.log & previous-run.log">
                    <button
                      onClick={() => el?.openLogsFolder?.()}
                      className="flex items-center gap-1.5 text-xs text-text-secondary hover:text-text-primary transition-colors px-3 py-1.5 rounded-lg bg-[var(--fill)] hover:bg-[var(--fill-strong)] border border-transparent shrink-0"
                    >
                      <FolderOpen size={13} />
                      Open logs
                    </button>
                  </Row>
                  <Row icon={Trash2} iconColor="#dc2626" label="Clear cache" sub="Removes cached API responses and cover art used for offline browsing">
                    <button
                      onClick={() => {
                        // Cover art is cached by Chromium, not apiCache — clear both.
                        setCacheCleared(cacheClearAll())
                        el?.clearImageCache?.()
                        setTimeout(() => setCacheCleared(null), 3000)
                        // Playlists (and everything else backed by apiCache) were
                        // just wiped from cache but not from the in-memory store —
                        // without this, the UI keeps showing the stale list until
                        // the next natural refetch (e.g. app restart).
                        refreshPlaylists()
                      }}
                      className="flex items-center gap-1.5 text-xs text-text-secondary hover:text-text-primary transition-colors px-3 py-1.5 rounded-lg bg-[var(--fill)] hover:bg-[var(--fill-strong)] border border-transparent shrink-0"
                    >
                      <Trash2 size={13} />
                      {cacheCleared !== null ? `Cleared ${cacheCleared}` : 'Clear cache'}
                    </button>
                  </Row>
                  <Row icon={DownloadCloud} iconColor="#0ea5e9" label="Online installer" sub="Ships with the app — repairs or reinstalls even if the app won't launch">
                    <button
                      onClick={() => el?.openOnlineInstaller?.()}
                      className="flex items-center gap-1.5 text-xs text-text-secondary hover:text-text-primary transition-colors px-3 py-1.5 rounded-lg bg-[var(--fill)] hover:bg-[var(--fill-strong)] border border-transparent shrink-0"
                    >
                      <DownloadCloud size={13} />
                      Open
                    </button>
                  </Row>
                </SettingsGroup>
                <SettingsGroup title="API servers" footer={<>Each rule sends requests under a path (like <code className="font-mono">/cdn</code> or <code className="font-mono">/chat</code>) to another API base; everything else uses the main API. The longest matching path wins. Changes take effect after a reload.</>}>
                  <div className="py-3">
                    <ApiServerRow />
                    <RouteRulesEditor />
                  </div>
                </SettingsGroup>
              </div>
            )}

            {/* ── About ── */}
            {!settingsQueryTrimmed && tab === 'about' && (
              <div>
                <SettingsTitle>About</SettingsTitle>
                <div className="glass-pane rounded-2xl p-5 mb-6 flex items-start gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-accent text-white flex items-center justify-center shrink-0 shadow-lg">
                    <Disc size={28} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-text-primary text-lg font-bold leading-tight">Unreleased</p>
                    <p className="text-text-muted text-xs mt-0.5">
                      Version {APP_VERSION} · powered by{' '}
                      <a href="https://juicewrldapi.com" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">juicewrldapi.com</a>
                    </p>
                    <p className="text-text-muted text-xs mt-0.5 flex items-center gap-1.5">
                      <span>
                        Commit{' '}
                        <a
                          href={`https://github.com/Juice-WRLD-API/Unreleased/commit/${COMMIT_HASH}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-accent font-mono hover:underline"
                        >
                          {COMMIT_HASH}
                        </a>
                      </span>
                      <CommitFreshnessBulb />
                    </p>
                    <div className="flex flex-wrap gap-2 mt-3">
                      {([
                        { href: 'https://github.com/Juice-WRLD-API/Unreleased', label: 'GitHub', icon: Github },
                        { href: 'https://discord.gg/jwa', label: 'Discord', icon: MessageCircle },
                        { href: 'https://juicewrldapi.com', label: 'API', icon: Globe },
                      ]).map(({ href, label, icon: LinkIcon }) => (
                        <a
                          key={label}
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1.5 text-xs font-medium text-text-secondary hover:text-text-primary transition-colors px-3 py-1.5 rounded-full bg-[var(--fill)] hover:bg-[var(--fill-strong)]"
                        >
                          <LinkIcon size={13} />
                          {label}
                        </a>
                      ))}
                    </div>
                  </div>
                </div>

                <SettingsGroup flush>
                  <SettingsLink icon={PenLine} color="#2563eb" label="Suggest an edit" sub="Anyone signed in can fix song info and files" onClick={() => openMainView('editor')} />
                  {!isTrusted(account) && (
                    <SettingsLink icon={ShieldCheck} color="#d97706" label="Want to approve edits?" sub="Trusted reviewers are picked by the team. Contact us on the Discord server." onClick={() => window.open(DISCORD_INVITE_URL, '_blank', 'noopener,noreferrer')} />
                  )}
                  <SettingsLink icon={BookOpen} color="#0d9488" label="API docs" onClick={() => openMainView('docs')} />
                  <SettingsLink icon={MessageCircle} color="#7c3aed" label="Send feedback" sub="Report a bug or share an idea" onClick={() => useStore.getState().openReport({ kind: 'feedback' })} />
                  <SettingsLink icon={Heart} color="#db2777" label="Thank you" sub="Donors and contributors" onClick={() => openMainView('thanks')} />
                  <SettingsLink icon={Activity} color="#16a34a" label="Service status" sub="Is juicewrldapi.com up?" onClick={() => openMainView('status')} />
                </SettingsGroup>

                <SettingsGroup title="Debug log">
                  <Row
                    icon={Activity}
                    iconColor="#dc2626"
                    label="Record debug log"
                    sub="Records console messages and network requests while you reproduce a problem, then saves them to a file you can send us"
                  >
                    <div className="flex items-center gap-2 shrink-0">
                      <DebugLogOpenButton />
                      <DebugRecordButton />
                    </div>
                  </Row>
                  <Row
                    icon={EyeOff}
                    iconColor="#6b7280"
                    label="Anonymous"
                    sub="Leaves out device and browser details, and scrubs your username, email, IP and folder paths from the log"
                  >
                    <DebugAnonymousToggle />
                  </Row>
                </SettingsGroup>

                <SettingsGroup title="Support the app" footer="Donations help keep the servers running.">
                  <div className="flex flex-col gap-1.5 py-3">
                    {DONATION_ADDRESSES.map(a => <DonationAddressRow key={a.label} label={a.label} value={a.value} />)}
                  </div>
                </SettingsGroup>

                <SettingsGroup title="Legal" flush>
                  <SettingsLink icon={ScrollText} color="#6b7280" label="Terms of Service" onClick={() => openLegal('terms')} />
                  <SettingsLink icon={ShieldCheck} color="#6b7280" label="Privacy Policy" onClick={() => openLegal('privacy')} />
                </SettingsGroup>

                <SettingsGroup title="FAQ" flush>
                  {([
                    {
                      q: 'What is this?',
                      a: "The Juice WRLD API is a RESTful API providing access to a comprehensive database of Juice WRLD songs, albums, and eras. Whether you are a fan, developer, or researcher, this API offers the tools you need to dive deep into Juice WRLD music.",
                      link: { text: 'Check out the documentation to get started.' },
                    },
                    {
                      q: 'Who are you?',
                      a: "We are passionate Juice WRLD fans and developers who wanted to create an accessible platform for others to explore and analyze Juice WRLD musical legacy. Shoutout to hypixelforums on Discord for the bug feedback.",
                    },
                    {
                      q: 'Why did you build this?',
                      a: "We built this API to celebrate Juice WRLD legacy by making his music and history more accessible to fans and developers alike.",
                    },
                    {
                      q: 'Technical stuff?',
                      a: 'The Juice WRLD API is built with Django and PostgreSQL. This player (unreleased) is built with React, TypeScript, Vite, and Tailwind CSS.',
                    },
                  ] as { q: string; a: string; link?: { text: string } }[]).map(({ q, a, link }) => (
                    <div key={q} className="border-b border-[var(--border)] last:border-b-0">
                      <button
                        onClick={() => setOpenAbout(openAbout === q ? null : q)}
                        aria-expanded={openAbout === q}
                        className="flex items-center justify-between w-full px-4 py-3 hover:bg-[var(--fill)] transition-colors text-left"
                      >
                        <span className="text-text-primary text-sm">{q}</span>
                        <ChevronDown size={12} className={`text-text-muted control-motion shrink-0 ml-2 ${openAbout === q ? 'rotate-180' : ''}`} />
                      </button>
                      <MotionDisclosure open={openAbout === q} className="px-4 pb-3 pt-0">
                        <p className="text-text-muted text-xs leading-relaxed">{a}</p>
                        {link && (
                          <button
                            onClick={() => openMainView('docs')}
                            className="mt-1.5 inline-block text-xs text-accent hover:underline">
                            {link.text}
                          </button>
                        )}
                      </MotionDisclosure>
                    </div>
                  ))}
                </SettingsGroup>
              </div>
            )}
            </div>
          </div>
        </div>
      </div>

      {legalDoc && <LegalModal initialDoc={legalDoc} onClose={() => setLegalDoc(null)} />}
      </>
      )}
    </ModalOverlay>
  )
}
