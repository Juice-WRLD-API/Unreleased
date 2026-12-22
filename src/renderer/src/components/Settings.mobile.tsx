import { useState, useEffect, useRef, ReactNode, ElementType } from 'react'
import {
  Brush, Palette, Volume2, Zap, Clock, Info, Github, MessageCircle, Check,
  PenLine, BookOpen, Copy, Eye, EyeOff, ChevronDown, ChevronRight, KeyRound, Globe, RefreshCw,
  FolderOpen, FolderPlus, Minus, Loader2, Plus, AlignLeft, FileText, Trash2, Music2,
  Waves, RotateCcw, ExternalLink,
  ListOrdered, CloudUpload, Type, AlignCenter, Menu, Pencil, Upload,
  ScrollText, ShieldCheck, User, LogOut, LogIn, AlertCircle, GripVertical, Images, Search, X, Wrench, Bug, Disc, Lock, House, Heart, History, Bell, BellOff, Radio, Server, SlidersHorizontal,
  Activity, Bluetooth, Car, MonitorSpeaker, Star, Users,
} from 'lucide-react'
import { syncCarLibrary } from '../lib/carLibrary'
import { DebugAnonymousToggle, DebugLogOpenButton, DebugRecordButton } from './DebugRecorder'
import { BADGE_ROW_INSET, GroupedRow, GroupedSection, IconBadge } from './mobile/Grouped'
import OfflineDownloadsSettings from './OfflineDownloadsSettings'
import { BackButton, CompactBar, LARGE_TITLE_COLLAPSE, LargeTitle, useScrolledPast } from './mobile/NavBar'
import { Segmented } from './mobile/Segmented'
import { SearchField } from './mobile/SearchField'
import { effectsReduced } from '../lib/reduceEffects'
import { useStore, useStorePick } from '../store/useStore'
import { SKINS, getSkin } from '../lib/skins'
import { ADDRESSES as DONATION_ADDRESSES, AddressRow as DonationAddressRow } from './DonationNotice'
import SkinEditorModal from './SkinEditorModal'
import { allFonts } from '../lib/fonts'
import { useCustomFonts } from '../hooks/useCustomFonts'
import { orderedNavItems, isNavItemVisible, DEFAULT_NAV_ORDER, DEFAULT_NAV_VISIBILITY } from '../lib/navItems'
import { hasChatAccess, useChatStore } from '../store/chatStore'
import ChatDevices from './chat/ChatDevices'
import MyCdnNodes from './MyCdnNodes'
import MyCoverArt from './MyCoverArt'
import ArtistCovers from './ArtistCovers'
import ArtistApply from './ArtistApply'
import MyCommunityEdits from './MyCommunityEdits'
import MyFootage from './MyFootage'
import ApiKeys from './ApiKeys'
import Passkeys from './Passkeys'
import DeleteAccount from './DeleteAccount'
import AccountSignIn from './AccountSignIn'
import ChatKeyTransfer from './chat/ChatKeyTransfer'
import { HOME_SECTIONS, DEFAULT_HOME_SECTION_VISIBILITY, isHomeSectionVisible } from '../lib/homeSections'
import { getToken, DISCORD_INVITE_URL, isTrusted, showStaffProfile, staffProfileLabel } from '../lib/userApi'
import { APP_VERSION, COMMIT_HASH, useCommitStatus } from '../lib/appVersion'
import { DEFAULT_JWAPI_BASE, JWAPI_BASE, getServerOverride, setServerOverride, getRouteRules, setRouteRules, cleanRouteRules, KNOWN_ROUTE_PREFIXES, type RouteRule } from '../lib/apiServers'
import { lastfmConfigured } from '../lib/lastfm'
import cdnService from '../lib/cdn'
import { cacheClearAll } from '../lib/apiCache'
import { NOTIFICATION_SOUNDS } from '../lib/notifications'
import { IS_IOS } from '../lib/platform'
import { localLibraryAvailable, pickFolder, pickFiles, decodeSourceLabel } from '../lib/localLibrary'
import { isAndroidApp } from '../lib/androidUpdate'
import { pickDownloadFolder, clearDownloadFolder } from '../lib/fileSave'
import AndroidUpdateSection from './AndroidUpdateSection'
import { formatBytes, accountDisplayName, initial } from '../lib/format'
import { registerBackHandler } from '../lib/backHandlers'
import { useBackToClose } from '../hooks/useBackToClose'
import { Sheet } from './mobile/Sheet'
import { useDragReorder } from './mobile/useDragReorder'
import type { ViewType } from '../types'
import LegalModal, { type LegalDoc } from './LegalModal'
import EraCoversSection from './EraCoversSection'
import { useContentMotion } from '../hooks/useContentMotion'
import { MotionDisclosure } from './MotionDisclosure'
import { useSettingsAccount } from '../hooks/useSettingsAccount'
import { useSettingsAppearance } from '../hooks/useSettingsAppearance'
import { useLastfmConnect } from '../hooks/useLastfmConnect'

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

const LYRIC_TEXT_SIZES: { label: string; value: number }[] = [
  { label: 'Small', value: 0.85 },
  { label: 'Default', value: 1 },
  { label: 'Large', value: 1.2 },
  { label: 'Huge', value: 1.4 },
]

const LYRIC_ACTIVE_PRESETS = ['#ffffff', '#1db954', '#a78bfa', '#60a5fa', '#f472b6', '#facc15']
const LYRIC_INACTIVE_PRESETS = ['#9ca3af', '#6b7280', '#94a3b8', '#c4b5fd', '#7dd3fc', '#fda4af']

// One row of the "Lyric colors" setting: presets + a custom picker, with
// "Auto" (value === null) meaning "leave it to the surface's own colors" -
// the theme's text vars in the mini/now-playing lyrics, the cover-art-derived
// ones in the WRLD tab. The native color input always needs a concrete hex,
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
      <span className="text-text-muted text-xs w-full">{label}</span>
      <button
        onClick={() => onChange(null)}
        className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold border transition-colors ${
          value === null
            ? 'bg-accent/15 text-accent border-[var(--accent)]'
            : 'text-text-muted border-[var(--border)] active:bg-[var(--surface-raised)]'
        }`}
      >
        Auto
      </button>
      {presets.map((c) => (
        <button
          key={c}
          onClick={() => { onChange(c); setCustom(c) }}
          className="w-8 h-8 rounded-full border border-[var(--border)] shrink-0"
          style={{ backgroundColor: c, outline: value?.toLowerCase() === c ? `2px solid ${c}` : 'none', outlineOffset: '2px' }}
          title={c}
        />
      ))}
      <input
        type="color"
        value={custom}
        onChange={(e) => {
          const next = e.target.value
          setCustom(next)
          if (debounceRef.current) clearTimeout(debounceRef.current)
          debounceRef.current = setTimeout(() => onChange(next), 80)
        }}
        className="w-8 h-8 rounded-full border border-[var(--border)] shrink-0 bg-transparent p-0"
      />
    </div>
  )
}

type Tab = 'account' | 'appearance' | 'preferences' | 'playback' | 'library' | 'developer' | 'about'

const SECTION_IDS: Tab[] = ['account', 'appearance', 'preferences', 'playback', 'library', 'developer', 'about']

// A hand-maintained index of every setting row, used by the search bar to
// jump straight to the tab a match lives on. Only lists rows that actually
// exist on the mobile layout - no Shortcuts/Library/App/Developer tabs here
// (keyboard shortcuts and Electron-only settings don't apply on mobile).
const SETTINGS_SEARCH_INDEX: { tab: Tab; label: string; sub?: string; devOnly?: boolean }[] = [
  // Appearance
  { tab: 'appearance', label: 'Skin', sub: 'Custom skin colors and presets' },
  { tab: 'appearance', label: 'Accent color' },
  { tab: 'appearance', label: 'App gradients', sub: 'Accent and cover colors washed behind the app and nav' },
  { tab: 'appearance', label: 'Control gradients', sub: 'Accent-tinted gradients on the player bar, toggle groups, search bars, badges, and menus' },
  { tab: 'appearance', label: 'Reduce effects', sub: 'Fewer blurs and animated backgrounds, for slow or laggy devices' },
  { tab: 'appearance', label: 'Theme background in WRLD', sub: "Use the app's theme behind the WRLD tab instead of the playing song's cover" },
  { tab: 'appearance', label: 'Playlist header art', sub: "Blurred cover art behind a playlist's header" },
  { tab: 'appearance', label: 'App font' },
  { tab: 'appearance', label: 'Lyrics font' },
  { tab: 'appearance', label: 'App text size' },
  { tab: 'appearance', label: 'Lyrics text size' },
  { tab: 'appearance', label: 'Lyrics alignment' },
  { tab: 'appearance', label: 'Blur inactive lyrics', sub: 'Soften every synced line except the one playing' },
  { tab: 'appearance', label: 'Lyric colors', sub: 'Current line and other lines' },
  // Preferences
  { tab: 'preferences', label: 'Full era names', sub: 'Show eras spelled out instead of abbreviated' },
  { tab: 'preferences', label: 'Ratings on song rows', sub: 'Show the star average on Discography rows' },
  { tab: 'preferences', label: 'Add song info to downloads', sub: "Write the song's name, artist, cover and lyrics into downloaded MP3s" },
  { tab: 'preferences', label: 'Navigation position', sub: 'Where the nav menu sits' },
  { tab: 'preferences', label: 'Menu items', sub: 'Reorder or hide nav tabs' },
  { tab: 'preferences', label: 'Menu controls', sub: 'Reorder or hide the buttons at the foot of the menu' },
  { tab: 'preferences', label: 'Home screen', sub: 'Choose which sections show on the Home tab' },
  // Playback
  { tab: 'playback', label: 'Audio output' },
  { tab: 'playback', label: 'Remember queue and now playing', sub: 'Restore your queue, current track and position on this device when you reopen. Playback stays paused.' },
  { tab: 'playback', label: 'Lyrics sync', sub: 'Offset lyrics timing' },
  { tab: 'playback', label: 'Crossfade' },
  // Smooth fade when pausing is iOS-excluded further down (Safari ignores
  // <audio>.volume), so it's filtered out of this index below rather than
  // listed unconditionally here.
  ...(IS_IOS ? [] : [{ tab: 'playback' as const, label: 'Smooth fade when pausing' }]),
  ...(isAndroidApp() ? [{ tab: 'playback' as const, label: 'Resume when Bluetooth connects', sub: 'Pick up where you left off when your car or headphones reconnect' }] : []),
  ...(isAndroidApp() ? [{ tab: 'playback' as const, label: 'Android Auto', sub: 'Playlists, favorites, eras and 999 FM in your car' }] : []),
  { tab: 'playback', label: 'Connect your devices', sub: 'See and control what your other devices play' },
  { tab: 'playback', label: 'Comments on the seek bar', sub: 'Timed comments as avatars above the scrubber in WRLD' },
  { tab: 'playback', label: 'Prefer OG version' },
  { tab: 'playback', label: 'Ask me to rate songs', sub: 'After most of a song you haven’t rated, a small card asks for stars' },
  { tab: 'playback', label: 'Rotate suggested covers' },
  { tab: 'playback', label: 'Covers from every comp', sub: 'Suggest and pick covers from every comp in Files, not just the main one' },
  { tab: 'playback', label: 'Era covers', sub: 'Custom cover art per era, used when a song has no cover of its own' },
  { tab: 'playback', label: 'Notification sound' },
  { tab: 'playback', label: 'Sleep timer' },
  { tab: 'playback', label: 'Last.fm scrobbling' },
  { tab: 'playback', label: 'Distributed CDN downloads', sub: 'Use the peer-to-peer CDN network for faster downloads' },
  // Library (Android - on-device music through the native LocalLibrary plugin)
  ...(localLibraryAvailable() ? [
    { tab: 'library' as const, label: 'Folders and files', sub: 'What gets scanned into your library' },
    { tab: 'library' as const, label: 'Scan now' },
    { tab: 'library' as const, label: 'Auto-refresh', sub: 'Rescan on app start and every 15 minutes' },
  ] : []),
  ...(isAndroidApp() ? [{ tab: 'library' as const, label: 'Download folder', sub: 'Where downloads are saved' }] : []),
  // Developer
  { tab: 'developer', label: 'API servers', sub: 'Main API and route rules', devOnly: true },

  // Feedback / About
  { tab: 'about', label: 'Feedback', sub: 'Report a bug or share an idea' },
  { tab: 'preferences', label: 'Auto-report app errors', sub: 'Automatically send a crash report when the app hits an unexpected error' },
  { tab: 'about', label: 'Record debug log', sub: 'Record console messages and network requests to a file you can send us' },
  { tab: 'about', label: 'Open debug log', sub: 'View a saved debug log file - requests, errors and console messages' },
  { tab: 'about', label: 'About', sub: 'Version, GitHub, Discord, API links' },
  { tab: 'account', label: "Share what you're listening to", sub: "Shows the track you're currently playing on your profile" },
  { tab: 'account', label: 'Hide me from Contribute', sub: 'Trusted accounts: stay off the contributors board' },
  { tab: 'account', label: 'My cover art', sub: 'Cover art you sent in for songs' },
  { tab: 'account', label: 'My CDN nodes', sub: 'Nodes linked to your account' },
  { tab: 'account', label: 'Two-factor authentication', sub: 'Whether sign-ins ask for an authenticator code' },
  { tab: 'account', label: 'Username', sub: 'Choose or change the name you sign in with' },
  { tab: 'account', label: 'Password', sub: 'Add or change a password, Discord accounts too' },
  { tab: 'account', label: 'Passkeys', sub: 'Sign in with your face, fingerprint, PIN, a security key or your phone' },
  { tab: 'account', label: 'Delete account', sub: 'Delete your account and everything on it for good' },
  { tab: 'account', label: 'API keys', sub: 'Keys for scripts and integrations' },
  { tab: 'about', label: 'Auth Token', sub: 'View and copy your account token' },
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

// ── Row primitives ────────────────────────────────────────────────────────
// Every section is built from these, inside a SettingsCard (an iOS inset
// group - see mobile/Grouped): `Row` for a label with its control on the
// right, `Block` for a label whose control is too wide to sit beside it, and
// the shared `Segmented` for a small closed set of choices. The icon sits in
// a colored badge (iOS Settings-style) - a fixed color + white icon reads
// correctly in both themes. Rows bleed to the card's edges (-mx-4 px-4) so a
// pressed row highlights edge to edge, and draw iOS's inset hairline between
// them (.grouped-row).

const BADGE_INSET = { ['--row-inset' as string]: BADGE_ROW_INSET }

/** Android Auto reads a copy of the library saved on the phone; this
 *  refreshes it on demand (it also updates by itself as the library changes). */
function AndroidAutoRow(): JSX.Element {
  const [status, setStatus] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle')
  const update = (): void => {
    setStatus('busy')
    syncCarLibrary().then(() => setStatus('done'), () => setStatus('failed'))
  }
  return (
    <Row
      icon={Car}
      iconColor="#0891b2"
      label="Android Auto"
      sub="Playlists, favorites, eras and 999 FM in your car. Because this app isn't from the Play Store, turn on Unknown sources in Android Auto's developer settings once (tap its version number 10 times to show them)."
    >
      <button
        type="button"
        onClick={update}
        disabled={status === 'busy'}
        className="shrink-0 px-3 h-8 rounded-full text-subhead font-semibold bg-[var(--fill)] text-accent active:opacity-70 disabled:opacity-50 transition-opacity"
      >
        {status === 'busy' ? 'Updating…' : status === 'done' ? 'Updated' : status === 'failed' ? 'Try again' : 'Update'}
      </button>
    </Row>
  )
}

function Row({ icon, iconColor, label, sub, labelExtra, children }: {
  icon: ElementType
  iconColor: string
  label: string
  sub?: string
  // Rendered immediately after the label, on the left - for controls that
  // are conceptually part of the label (e.g. an on/off toggle right next
  // to "Crossfade"), as opposed to `children`, which sits at the row's
  // right edge (e.g. the crossfade duration slider).
  labelExtra?: ReactNode
  children?: ReactNode
}): JSX.Element {
  return (
    // The helper text wraps rather than truncating: on a phone the sub-label
    // is usually the part that explains what the control does, so clipping it
    // to one line loses exactly the useful half.
    <div className="grouped-row -mx-4 px-4 flex items-center justify-between gap-3 py-2.5 min-h-[44px]" style={BADGE_INSET}>
      <div className="flex items-center gap-3 min-w-0">
        <IconBadge icon={icon} color={iconColor} />
        <div className="min-w-0">
          <p className="text-body text-text-primary">{label}</p>
          {sub && <p className="text-footnote text-text-secondary mt-0.5">{sub}</p>}
        </div>
        {labelExtra}
      </div>
      {children}
    </div>
  )
}

// A row that *is* the control: the whole strip is tappable and a chevron
// (or an external-link arrow) says so. About's pill buttons and full-width
// bordered buttons became these, so navigation looks like navigation and only
// switches and pickers look like controls.
function ActionRow({ icon, iconColor, label, sub, onClick }: {
  icon: ElementType
  iconColor: string
  label: string
  sub?: string
  onClick: () => void
}): JSX.Element {
  return <GroupedRow icon={icon} iconColor={iconColor} label={label} sub={sub} onClick={onClick} />
}

// Same, for a link that leaves the app.
function LinkRow({ icon, iconColor, label, href }: {
  icon: ElementType
  iconColor: string
  label: string
  href: string
}): JSX.Element {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="grouped-row -mx-4 px-4 flex items-center gap-3 py-2.5 min-h-[44px] transition-colors active:bg-[var(--fill)]"
      style={BADGE_INSET}
    >
      <IconBadge icon={icon} color={iconColor} />
      <span className="min-w-0 flex-1 text-body text-text-primary">{label}</span>
      <ExternalLink size={17} className="text-text-muted shrink-0" />
    </a>
  )
}

// A label whose control can't fit beside it - a swatch grid, a segmented
// control, a reorderable list. Same badge, label and hairline as `Row`, but the
// control goes underneath at full card width instead of at the right edge.
//
// This replaces the header markup that used to be hand-rolled at each such
// site, which had drifted: a 24px badge against Row's 28px, `text-sm` against
// Row's 15px, and a 34px indent under the label that only some of them applied.
function Block({ icon: Icon, iconColor, label, sub, action, children }: {
  icon: ElementType
  iconColor: string
  label: string
  sub?: string
  // Optional trailing control on the header line itself (Import, Reset…).
  action?: ReactNode
  children: ReactNode
}): JSX.Element {
  return (
    <div className="grouped-row -mx-4 px-4 py-3" style={BADGE_INSET}>
      <div className="flex items-center gap-3 mb-3">
        <IconBadge icon={Icon} color={iconColor} />
        <div className="min-w-0 flex-1">
          <p className="text-body text-text-primary">{label}</p>
          {sub && <p className="text-footnote text-text-secondary mt-0.5">{sub}</p>}
        </div>
        {action}
      </div>
      {children}
    </div>
  )
}

// ── Grouped-card wrapper ──────────────────────────────────────────────────
// Related rows grouped into one inset card, the platform idiom on both iOS and
// Android. Without it the pane is a bare list of rows with hairlines between
// them, which reads as options floating on the page rather than a settings
// screen. `title` is the small caption above the group - worth setting on any
// pane long enough to scroll, so the groups are findable rather than an
// undifferentiated stack of cards.
const SERVER_INPUT_CLASS = 'w-full min-w-0 bg-[var(--surface-raised)] text-text-primary text-xs font-mono rounded-lg px-2.5 py-2 border border-[var(--border)] placeholder:text-text-muted focus:outline-none focus:border-[var(--accent)] transition-colors'
const SERVER_SAVE_CLASS = 'flex-1 px-3 py-2 rounded-lg bg-accent/10 disabled:opacity-40 border border-accent/25 text-accent text-xs font-medium active:opacity-70'
const SERVER_GHOST_CLASS = 'px-3 py-2 rounded-lg bg-[var(--surface-raised)] border border-[var(--border)] text-text-secondary text-xs font-medium active:opacity-70'

// The "Main API" row of the API servers card in Developer - moves the whole app
// to a different API instance.
function ApiServerRow(): JSX.Element {
  const [value, setValue] = useState(() => getServerOverride() ?? '')
  const current = getServerOverride() ?? ''
  return (
    <div className="py-3 border-b border-[var(--border)]">
      <p className="text-text-primary text-[13px] font-medium mb-1.5">Main API</p>
      <input
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={DEFAULT_JWAPI_BASE}
        spellCheck={false}
        className={SERVER_INPUT_CLASS}
      />
      <div className="flex gap-2 mt-2">
        <button
          onClick={() => setServerOverride(value)}
          disabled={value.trim().replace(/\/+$/, '') === current}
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
  const update = (i: number, patch: Partial<RouteRule>): void =>
    setDraft((d) => d.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  return (
    <div className="py-3">
      <p className="text-text-primary text-[13px] font-medium mb-1.5">Route rules</p>
      <datalist id="route-prefix-options">
        {KNOWN_ROUTE_PREFIXES.map((o) => (
          <option key={o.prefix} value={o.prefix}>{o.label}</option>
        ))}
      </datalist>
      <div className="flex flex-col gap-3">
        {draft.map((rule, i) => (
          <div key={i} className="flex flex-col gap-1.5">
            <div className="flex gap-2">
              <input
                type="text"
                value={rule.prefix}
                onChange={(e) => update(i, { prefix: e.target.value })}
                placeholder="/cdn"
                list="route-prefix-options"
                spellCheck={false}
                className={SERVER_INPUT_CLASS}
              />
              <button
                onClick={() => setDraft((d) => d.filter((_, j) => j !== i))}
                aria-label="Remove rule"
                className="p-2 rounded-lg text-text-muted active:text-red-500 active:bg-[var(--surface-raised)] shrink-0"
              >
                <X size={16} />
              </button>
            </div>
            <input
              type="text"
              value={rule.base}
              onChange={(e) => update(i, { base: e.target.value })}
              placeholder={JWAPI_BASE}
              spellCheck={false}
              className={SERVER_INPUT_CLASS}
            />
          </div>
        ))}
      </div>
      <button
        onClick={() => setDraft((d) => [...d, { prefix: '', base: '' }])}
        className={`flex items-center justify-center gap-1 w-full mt-2.5 ${SERVER_GHOST_CLASS}`}
      >
        <Plus size={13} />
        Add rule
      </button>
      <div className="flex gap-2 mt-2">
        <button onClick={() => setRouteRules(draft)} disabled={!dirty} className={SERVER_SAVE_CLASS}>
          Save &amp; reload
        </button>
        {dirty && (
          <button onClick={() => setDraft(saved)} className={SERVER_GHOST_CLASS}>
            Discard
          </button>
        )}
      </div>
    </div>
  )
}

function SettingsCard({ title, children }: { title?: string; children: ReactNode }): JSX.Element {
  return <GroupedSection header={title} className="mb-6">{children}</GroupedSection>
}

// Collapses a bulky inline picker (skin swatches, a 7-item font list) down to
// one summary row - current value + chevron - that opens a bottom sheet with
// the full picker. This is what actually shortens the Appearance page instead
// of just tidying it: three ~250-450px sections become three ~50px rows.
function PickerRow({ preview, title, sub, onClick }: {
  preview: ReactNode
  title: string
  sub?: string
  onClick: () => void
}): JSX.Element {
  return (
    <button onClick={onClick} className="w-full flex items-center gap-3 py-2.5 -my-1 text-left active:opacity-60 transition-opacity">
      {preview}
      <div className="min-w-0 flex-1">
        <p className="text-body text-text-primary truncate">{title}</p>
        {sub && <p className="text-footnote text-text-secondary truncate">{sub}</p>}
      </div>
      <ChevronRight size={18} strokeWidth={2.5} className="text-text-muted opacity-60 shrink-0" />
    </button>
  )
}

function Toggle({ on, onClick }: { on: boolean; onClick: () => void }): JSX.Element {
  return (
    // iOS's switch: 51×31 with a 27px white knob, its tap target extended past
    // it by padding. The knob slides (transform only, by the track's width
    // less its own and the 2px insets) rather than jumping between ends, and
    // the off track is a fill mixed from the text color, so it shows on any
    // card in any skin.
    <button onClick={onClick} role="switch" aria-checked={on} className="shrink-0 -m-1.5 p-1.5">
      <span className={`relative block w-[51px] h-[31px] rounded-full transition-colors duration-200 ${
        on ? 'bg-accent' : 'bg-[var(--fill-strong)]'
      }`}>
        <span
          className="absolute top-[2px] left-[2px] w-[27px] h-[27px] rounded-full bg-white shadow-[0_3px_8px_rgb(0_0_0/0.15),0_3px_1px_rgb(0_0_0/0.06)] transition-transform duration-200 motion-reduce:transition-none"
          style={{ transform: `translateX(${on ? 20 : 0}px)` }}
        />
      </span>
    </button>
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
      aria-label={`${label} - tap to re-check`}
      title={`${label} - tap to re-check`}
      className={`inline-block w-2 h-2 rounded-full shrink-0 border-0 p-0 ${color} ${checking ? 'cursor-default' : 'cursor-pointer'}`}
    />
  )
}

export default function Settings(): JSX.Element {
  const [showToken, setShowToken] = useState(false)
  const [tokenCopied, setTokenCopied] = useState(false)
  const [cdnEnabled, setCdnEnabled] = useState(cdnService.enabled)
  const [openAbout, setOpenAbout] = useState<string | null>(null)
  const [legalDoc, setLegalDoc] = useState<LegalDoc | null>(null)
  const [pickingDownloadFolder, setPickingDownloadFolder] = useState(false)
  const {
    libraryFolders, addLibraryFolder, removeLibraryFolder, scanLibrary, libraryScanning, libraryScanProgress,
    libraryTracks, libraryLastScanned, libraryAutoRefresh, setLibraryAutoRefresh, downloadFolder,
  } = useStorePick('libraryFolders', 'addLibraryFolder', 'removeLibraryFolder', 'scanLibrary', 'libraryScanning', 'libraryScanProgress',
    'libraryTracks', 'libraryLastScanned', 'libraryAutoRefresh', 'setLibraryAutoRefresh', 'downloadFolder')
  const {
    setShowSettings, setActiveView, openProfile,
    account, setShowUserAuth, logoutAccount,
    theme, setTheme,
    customSkins, saveCustomSkin, deleteCustomSkin,
    accentColor, setAccentColor,
    settingsTab, setSettingsTab,
    navOrder, setNavOrder,
    navVisibility, setNavItemVisible,
    homeSectionVisibility, setHomeSectionVisible,
    audioOutput, setAudioOutput,
    crossfadeEnabled, crossfadeDuration, setCrossfade,
    resumeOnBluetooth, setResumeOnBluetooth,
    pauseFadeEnabled, setPauseFade, connectDevices, setConnectDevices,
    seekBarComments, setSeekBarComments,
    rememberQueue, setRememberQueue,
    preferOgVersion, setPreferOgVersion,
    rotateSuggestedCovers, setRotateSuggestedCovers,
    coversFromAllComps, setCoversFromAllComps,
    mediaOverlayEnabled, setMediaOverlayEnabled,
    lyricsOffset, setLyricsOffset,
    sleepTimerEnd, setSleepTimer,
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
    reduceEffects, setReduceEffects,
    wrldThemeBackground, setWrldThemeBackground,
    playlistHeroEnabledDark, playlistHeroEnabledLight, setPlaylistHeroEnabled,
    fullEraNames, setFullEraNames, showRowRatings, setShowRowRatings, ratePrompts, setRatePrompts,
    autoReportErrors, setAutoReportErrors,
    embedSongInfoOnDownload, setEmbedSongInfoOnDownload,
  } = useStorePick('setShowSettings', 'setActiveView', 'openProfile', 'account', 'setShowUserAuth', 'logoutAccount', 'theme', 'setTheme', 'customSkins', 'saveCustomSkin', 'deleteCustomSkin', 'accentColor', 'setAccentColor', 'settingsTab', 'setSettingsTab', 'navOrder', 'setNavOrder', 'navVisibility', 'setNavItemVisible', 'homeSectionVisibility', 'setHomeSectionVisible', 'audioOutput', 'setAudioOutput', 'crossfadeEnabled', 'crossfadeDuration', 'setCrossfade', 'pauseFadeEnabled', 'setPauseFade', 'connectDevices', 'setConnectDevices', 'seekBarComments', 'setSeekBarComments', 'rememberQueue', 'setRememberQueue', 'preferOgVersion', 'setPreferOgVersion', 'rotateSuggestedCovers', 'setRotateSuggestedCovers', 'coversFromAllComps', 'setCoversFromAllComps', 'mediaOverlayEnabled', 'setMediaOverlayEnabled', 'lyricsOffset', 'setLyricsOffset', 'sleepTimerEnd', 'setSleepTimer', 'developerMode', 'setDeveloperMode', 'lastfmUser', 'setLastfmUser', 'lastfmEnabled', 'setLastfmEnabled', 'appTextScale', 'setAppTextScale', 'lyricsScale', 'setLyricsScale', 'lyricsAlign', 'setLyricsAlign', 'lyricsBlur', 'setLyricsBlur', 'lyricsBlurAmount', 'setLyricsBlurAmount', 'lyricsColorActive', 'setLyricsColorActive', 'lyricsColorInactive', 'setLyricsColorInactive', 'appFont', 'setAppFont', 'lyricsFont', 'setLyricsFont', 'gradientsEnabled', 'setGradientsEnabled', 'surfaceGradientsEnabled', 'setSurfaceGradientsEnabled', 'wrldThemeBackground', 'setWrldThemeBackground', 'playlistHeroEnabledDark', 'playlistHeroEnabledLight', 'setPlaylistHeroEnabled', 'fullEraNames', 'setFullEraNames', 'showRowRatings', 'setShowRowRatings', 'ratePrompts', 'setRatePrompts', 'autoReportErrors', 'setAutoReportErrors', 'embedSongInfoOnDownload', 'setEmbedSongInfoOnDownload', 'resumeOnBluetooth', 'setResumeOnBluetooth', 'reduceEffects', 'setReduceEffects')

  const avatarInputRef = useRef<HTMLInputElement>(null)
  const {
    avatarUploading, avatarError, handleAvatarFile, handleAvatarRemove,
    bioDraft, setBioDraft, bioSaving, saveBio,
    privacyError, togglePublicPlayHistory, togglePublicPlaylists, togglePublicNowPlaying,
    communityError, toggleHiddenFromCommunity,
  } = useSettingsAccount()
  const chatPresenceEnabled = useChatStore((s) => s.presenceEnabled)
  const chatReadEnabled = useChatStore((s) => s.readEnabled)
  const setChatPresenceEnabled = useChatStore((s) => s.setPresenceEnabled)
  const setChatReadEnabled = useChatStore((s) => s.setReadEnabled)

  // ── Menu items (Appearance) ──────────────────────────────────────────────
  // Games ('heardle' - see NAV_ITEMS) is dropped from the reorder/show-hide
  // list here: it's unconditionally excluded from the actual mobile nav now
  // that Home covers it directly (see useMobileNavTabs' MOBILE_HIDDEN_VIEWS),
  // so a row for it here would toggle something with no visible effect.
  // Desktop's Settings keeps it - Sidebar still has its own tab for it.
  const {
    customAccent, setCustomAccent, setAccentDebounced,
    editingSkinId, setEditingSkinId, skinImportRef, skinImportError, createSkin, importSkinFile,
    navRows, navIsDefault, resetNav, homeIsDefault, resetHome, moveNavItem,
    notificationSound, chooseNotificationSound,
    sleepMinutes, setSleepMinutes,
    devices,
  } = useSettingsAppearance({
    filterNavRows: (i) => i.view !== 'heardle',
    onSkinCreated: () => setPickerOpen(null),
  })
  const navDrag = useDragReorder(navRows.length, moveNavItem)

  // The foot-of-menu controls (Profile, Log out, Diagnostics, Download) had a
  // reorder/hide list here too. They belong to the desktop side menu; the phone
  // bar has no equivalent row - Settings is pinned there and the profile entry
  // is role-gated by the card below - so the list configured nothing you could
  // see. It's gone, along with its drag handlers; the store keys it wrote
  // (navControlOrder / navControlVisibility) are untouched and still drive the
  // desktop build off their defaults.

  const closeSettings = (): void => setShowSettings(false)
  // setActiveView alone leaves Settings now that it's a real page in the same
  // slot as every other view - no separate close step, and no extra history
  // entry from one.
  const openMainView = (view: ViewType): void => setActiveView(view)

  const {
    lastfmBusy, lastfmWaiting, lastfmError, connectLastfm, disconnectLastfm, stopLastfmPoll,
  } = useLastfmConnect(setLastfmUser)

  // The Shortcuts section - a key-combo recorder over every hotkey action -
  // is gone: there's no keyboard here to record from, and the recorder listened
  // on `window` for a keydown that a touch device never sends. The bindings
  // themselves are untouched in the store, so a paired Bluetooth keyboard still
  // works off the defaults; only the editor for them is desktop-side now.

  const [tab, setTab] = useState<Tab>((settingsTab as Tab) ?? 'appearance')
  const contentRef = useRef<HTMLDivElement>(null)
  // The category list's scroller, for its collapsing large title.
  const [rootScrollEl, setRootScrollEl] = useState<HTMLDivElement | null>(null)
  const rootCollapsed = useScrolledPast(rootScrollEl, LARGE_TITLE_COLLAPSE)

  // Settings is a two-level page: a category list that drills into one section
  // at a time. `inSection` = a section is open.
  const [inSection, setInSection] = useState(!!settingsTab)

  // Which picker sheet is open (see PickerRow) - null when none.
  const [pickerOpen, setPickerOpen] = useState<'skin' | 'appFont' | 'lyricsFont' | null>(null)
  useBackToClose(() => setPickerOpen(null), pickerOpen !== null)

  // ── Settings search - a flat filter over SETTINGS_SEARCH_INDEX rather than
  // per-tab content, since matches can live on a tab you're not currently
  // viewing. Gated the same way the rows themselves are (electron/dev mode)
  // so a result never points at a tab that doesn't exist in this build.
  const [settingsQuery, setSettingsQuery] = useState('')
  const settingsQueryTrimmed = settingsQuery.trim().toLowerCase()
  useContentMotion(contentRef, settingsQueryTrimmed ? 'search' : tab)
  const searchResults = settingsQueryTrimmed
    ? SETTINGS_SEARCH_INDEX.filter((r) =>
        (!r.devOnly || developerMode) &&
        r.label.toLowerCase().includes(settingsQueryTrimmed) || r.sub?.toLowerCase().includes(settingsQueryTrimmed)
      )
    : []
  const jumpToResult = (t: Tab): void => {
    setTab(t)
    setInSection(true)
    setSettingsQuery('')
  }

  // `sub` shows under the label in the category list; `color` is the badge
  // tint, matching the iOS-Settings idiom the Row primitive already uses.
  const tabs: { id: Tab; label: string; icon: ElementType; color: string; sub: string }[] = [
    { id: 'account', label: 'Account', icon: User, color: '#1d4ed8', sub: account ? accountDisplayName(account) : 'Not signed in' },
    { id: 'appearance', label: 'Appearance', icon: Palette, color: '#7c3aed', sub: 'Skin, accent, fonts, lyrics' },
    { id: 'preferences', label: 'Preferences', icon: SlidersHorizontal, color: '#0d9488', sub: 'Navigation, home screen, eras' },
    { id: 'playback', label: 'Playback', icon: Volume2, color: '#2563eb', sub: 'Output, crossfade, lyrics' },
    // Shown whenever there's something in it: on-device music (native plugin)
    // and/or the Android download folder.
    ...(localLibraryAvailable() || isAndroidApp() ? [{ id: 'library' as Tab, label: 'Library', icon: FolderOpen, color: '#ea580c', sub: 'Folders, files and downloads' }] : []),
    ...(developerMode ? [{ id: 'developer' as Tab, label: 'Developer', icon: Wrench, color: '#6b7280', sub: 'API servers' }] : []),
    { id: 'about', label: 'About', icon: Info, color: '#6b7280', sub: 'Version, links, legal' },
  ]

  const openSection = (id: Tab): void => {
    setTab(id)
    setInSection(true)
  }

  // Android back inside a section returns to the category list; only once
  // we're on the list does back fall through to closing Settings entirely.
  useEffect(() => {
    if (!inSection) return
    return registerBackHandler(() => { setInSection(false); return true })
  }, [inSection])

  // A deep-linked open (app menu → "Version", say) sets settingsTab; jump to
  // it, then clear so a later plain open lands wherever the user last was
  // rather than snapping back here. It must land in the section itself, not on
  // the category list. The store's SettingsTab union is the desktop one and
  // still carries categories this page doesn't have (shortcuts, app,
  // developer), so an unknown target falls back to the list rather than
  // rendering a blank pane.
  useEffect(() => {
    if (!settingsTab) return
    // Feedback used to be its own section; it now lives under About.
    const target = (settingsTab as string) === 'feedback' ? 'about' : settingsTab
    const known = SECTION_IDS.includes(target as Tab) && (target !== 'developer' || developerMode)
    if (known) { setTab(target as Tab); setInSection(true) }
    setSettingsTab(null)
  }, [settingsTab, setSettingsTab, developerMode])

  const toggleSleepTimer = (): void => {
    if (sleepTimerEnd) setSleepTimer(null)
    else setSleepTimer(Date.now() + sleepMinutes * 60 * 1000)
  }

  // ── Appearance pickers ───────────────────────────────────────────────────
  // Each of these is the body of a picker sheet, summarised inline by a
  // PickerRow. The current value drives that row's preview.
  const currentSkin = getSkin(theme)
  useCustomFonts()
  const FONTS = allFonts()
  const currentAppFont = FONTS.find((f) => f.id === appFont) ?? FONTS[0]
  const currentLyricsFont = FONTS.find((f) => f.id === lyricsFont) ?? FONTS[0]

  // Two across: the sheet is the full screen width, and a 4-across grid put
  // four ~80px mocks in a row where nothing in them was legible.
  const skinGrid = (
    <div className="grid grid-cols-2 gap-2.5">
      {[...SKINS, ...customSkins].map((skin) => {
        const active = theme === skin.id
        return (
          <div key={skin.id} className="relative group">
            <button
              onClick={() => {
                setTheme(skin.id)
                if (skin.accent) { setAccentColor(skin.accent); setCustomAccent(skin.accent) }
              }}
              onDoubleClick={() => { if (skin.custom) { setEditingSkinId(skin.id); setPickerOpen(null) } }}
              className="w-full text-left"
              title={skin.dynamic ? 'Palette follows the current song’s cover art' : skin.backdrop === 'wrld' ? 'WRLD’s background behind the whole app' : skin.name}
            >
              {/* Mini app mock: sidebar strip, two "text" lines, and a
                  player bar with the skin's accent - a live swatch of
                  the actual palette values, not approximations. */}
              <div
                className="h-16 rounded-xl overflow-hidden flex border transition-transform group-active:scale-[0.97]"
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
                        // Dynamic skin has no fixed accent - a color wheel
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
              <p className={`mt-1.5 text-xs font-medium text-center truncate ${active ? 'text-accent' : 'text-text-muted'}`}>
                {skin.name}
              </p>
            </button>
            {/* Custom skins get an edit button (sibling, not nested, to keep
                the markup button-in-button free). It used to be a hover
                reveal, with double-click as the alternative - neither exists
                on touch, so it stays visible. */}
            {skin.custom && (
              <button
                onClick={(e) => { e.stopPropagation(); setEditingSkinId(skin.id); setPickerOpen(null) }}
                className="absolute top-1.5 right-1.5 w-8 h-8 rounded-full bg-black/50 text-white flex items-center justify-center active:bg-black/70 transition-colors"
                aria-label={`Edit ${skin.name}`}
              >
                <Pencil size={14} />
              </button>
            )}
          </div>
        )
      })}
      {/* Create-a-skin tile */}
      <button onClick={createSkin} className="text-left active:opacity-70" title="Create a new skin">
        <div className="h-16 rounded-xl border border-dashed border-[var(--border)] flex items-center justify-center text-text-muted">
          <Plus size={18} />
        </div>
        <p className="mt-1.5 text-xs font-medium text-center text-text-muted">
          Create
        </p>
      </button>
    </div>
  )

  const fontListPicker = (value: string, onSelect: (id: string) => void): ReactNode => (
    <div className="flex flex-col gap-1.5">
      {FONTS.map((font) => {
        const active = value === font.id
        return (
          <button
            key={font.id}
            onClick={() => onSelect(font.id)}
            title={font.name}
            className={`flex items-center gap-3 px-3 py-3 rounded-lg border text-left transition-colors ${
              active ? 'bg-accent/15 border-[var(--accent)]' : 'border-[var(--border)] hover:bg-[var(--surface-overlay)] active:bg-[var(--surface-overlay)]'
            }`}
          >
            <span className={`text-lg leading-tight shrink-0 ${active ? 'text-accent' : 'text-text-primary'}`} style={{ fontFamily: font.stack }}>
              Ag
            </span>
            <span className={`flex-1 min-w-0 truncate text-sm ${active ? 'text-accent' : 'text-text-muted'}`}>{font.name}</span>
            {active && <Check size={16} className="text-accent shrink-0" />}
          </button>
        )
      })}
    </div>
  )

  const activeTab = tabs.find((t) => t.id === tab)

  return (
    // A page, not a dialog. This used to be a fixed overlay covering the whole
    // viewport, which meant the player bar disappeared the moment you opened
    // Settings - you couldn't see or control what was playing while changing
    // playback settings, which is exactly when you'd want to. It now renders
    // inside the app's content area like every other tab, so the player and the
    // nav bar stay put, the status-bar inset is already handled upstream, and
    // there's no z-index, no backdrop, and no close button to get out with:
    // you leave by tapping another tab.
    <div className="relative flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Custom-skin editor (portals to <body>, so placement here is fine) */}
      {editingSkinId && (
        <SkinEditorModal
          skinId={editingSkinId}
          onClose={() => setEditingSkinId(null)}
          onEditSkin={setEditingSkinId}
        />
      )}

      {/* iOS navigation: the root's large title collapses into a glass bar as
          it scrolls under; a section opens with that bar already up, its back
          button and name pinned while the content scrolls beneath. Settings
          is in App's MOBILE_BLEED_TOP, so both pad themselves below the
          status bar. */}
      <CompactBar
        title={inSection ? (activeTab?.label ?? 'Settings') : 'Settings'}
        shown={inSection || rootCollapsed}
        leading={inSection ? <BackButton label="Settings" onClick={() => setInSection(false)} /> : undefined}
      />

        {/* Root - the category list. Tapping a row drills into that section
            (the bar grows a back button), so each pane gets the whole screen
            instead of sharing it with a pill scroller. */}
        {!inSection && (
          <div ref={setRootScrollEl} className="flex-1 min-h-0 overflow-y-auto overscroll-contain pb-dock">
            <LargeTitle title="Settings" />
            <div className="px-4 pt-1 space-y-6">
            {/* Search - a flat filter over every setting row (see
                SETTINGS_SEARCH_INDEX), not just the active tab; picking a
                result drills straight into its section. */}
            <SearchField
              value={settingsQuery}
              onChange={setSettingsQuery}
              placeholder="Search"
              enterKeyHint="search"
            />

            {settingsQueryTrimmed ? (
              <GroupedSection
                header={searchResults.length > 0 ? `${searchResults.length} result${searchResults.length === 1 ? '' : 's'}` : undefined}
              >
                {searchResults.length === 0 ? (
                  <p className="py-3 text-body text-text-muted">Nothing matches “{settingsQuery.trim()}”.</p>
                ) : searchResults.map((r, i) => (
                  <GroupedRow
                    key={`${r.tab}-${r.label}-${i}`}
                    label={r.label}
                    sub={r.sub}
                    detail={<span className="text-footnote">{tabs.find((t) => t.id === r.tab)?.label ?? r.tab}</span>}
                    onClick={() => jumpToResult(r.tab)}
                  />
                ))}
              </GroupedSection>
            ) : (
              <>
            {/* Account gets a profile header rather than a list row - the
                platform idiom (iOS's Apple Account card, Android's account
                chip), and it makes signing in discoverable instead of buried
                as one more identical row. It's pulled out of the list below. */}
            <GroupedSection>
              <button
                onClick={() => openSection('account')}
                className="-mx-4 px-4 w-[calc(100%+2rem)] flex items-center gap-3.5 py-3 text-left active:bg-[var(--fill)] transition-colors"
              >
                {account?.avatar
                  ? <img src={account.avatar} alt="" className="w-[60px] h-[60px] rounded-full object-cover shrink-0" />
                  : (
                    <div className={`w-[60px] h-[60px] rounded-full flex items-center justify-center shrink-0 ${account ? 'bg-accent/20 text-accent text-title2' : 'bg-[var(--fill)] text-text-muted'}`}>
                      {account
                        ? initial(accountDisplayName(account))
                        : <User size={28} />}
                    </div>
                  )}
                <div className="min-w-0 flex-1">
                  <p className="text-title3 text-text-primary truncate">
                    {account ? accountDisplayName(account) : 'Not Signed In'}
                  </p>
                  <p className="text-footnote text-text-secondary truncate">
                    {account ? 'Account, token, sign out' : 'Sign in to sync likes and playlists'}
                  </p>
                </div>
                <ChevronRight size={18} strokeWidth={2.5} className="text-text-muted opacity-60 shrink-0 -mr-1" />
              </button>
            </GroupedSection>

            {/* The rest as one inset group, so the section reads as a single
                surface instead of rows floating on the page. */}
            <GroupedSection>
              {tabs.filter((t) => t.id !== 'account').map((t) => (
                <GroupedRow
                  key={t.id}
                  icon={t.icon}
                  iconColor={t.color}
                  label={t.label}
                  sub={t.sub}
                  onClick={() => openSection(t.id)}
                />
              ))}
            </GroupedSection>
              </>
            )}
            </div>

          </div>
        )}

        {/* The drilled-into section - one category owns the whole screen,
            scrolling under the pinned bar. */}
        {inSection && (
          <div
            key={tab}
            ref={contentRef}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-dock"
            style={{ paddingTop: 'calc(var(--top-inset, 0px) + 3.5rem)' }}
          >
            {activeTab?.sub && <p className="px-4 pb-4 text-footnote text-text-secondary">{activeTab.sub}</p>}

            {/* ── Account ── */}
            {tab === 'account' && (
              <div>
                {account ? (
                  <>
                    {/* Identity as a centred header rather than a list row -
                        the platform idiom, and there's nothing to compare it
                        against on a screen it has to itself. */}
                    <div className="flex flex-col items-center text-center pt-2 pb-6">
                      <input
                        ref={avatarInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          if (file) void handleAvatarFile(file)
                          e.target.value = ''
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => avatarInputRef.current?.click()}
                        disabled={avatarUploading}
                        className="relative w-20 h-20 rounded-full active:opacity-80 transition-opacity"
                      >
                        {account.avatar
                          ? <img src={account.avatar} alt="" className="w-20 h-20 rounded-full object-cover" />
                          : <div className="w-20 h-20 rounded-full bg-accent/20 text-accent flex items-center justify-center text-2xl font-semibold">{initial(accountDisplayName(account))}</div>}
                        <span className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-accent text-white flex items-center justify-center ring-2 ring-surface">
                          {avatarUploading ? <Loader2 size={12} className="animate-spin" /> : <Pencil size={12} />}
                        </span>
                      </button>
                      <p className="mt-3 text-text-primary text-lg font-semibold truncate max-w-full">{accountDisplayName(account)}</p>
                      <p className="text-text-muted text-xs">{account.discord_id ? 'Signed in with Discord' : 'Signed in'}</p>
                      {avatarError && <p className="text-red-400 text-xs mt-1">{avatarError}</p>}
                      {account.avatar && !avatarUploading && (
                        <button
                          type="button"
                          onClick={() => void handleAvatarRemove()}
                          className="mt-2 text-xs text-text-muted hover:text-red-400 transition-colors"
                        >
                          Remove photo
                        </button>
                      )}
                    </div>

                    {account.is_donor && (
                      <div className="flex items-center gap-2.5 mb-4 px-3 py-2.5 rounded-xl border border-pink-500/20 bg-pink-500/5">
                        <Heart size={16} className="text-pink-400 shrink-0" fill="currentColor" />
                        <div className="min-w-0">
                          <p className="text-text-primary text-xs font-semibold">
                            Donor{account.donor_since ? ` since ${new Date(account.donor_since).toLocaleDateString()}` : ''}
                          </p>
                          <p className="text-text-muted text-[11px]">Priority CDN downloads — your files get matched to faster nodes first</p>
                        </div>
                      </div>
                    )}

                    <SettingsCard title="Bio">
                      <textarea
                        value={bioDraft}
                        onChange={(e) => setBioDraft(e.target.value.slice(0, 500))}
                        onBlur={() => void saveBio()}
                        placeholder="Tell people about yourself"
                        rows={3}
                        className="w-full py-3 bg-transparent text-text-primary text-[15px] placeholder:text-text-muted resize-none focus:outline-none"
                      />
                      <div className="flex items-center justify-between pb-1">
                        <span className="text-text-muted text-xs">{bioSaving ? 'Saving…' : `${bioDraft.length}/500`}</span>
                      </div>
                    </SettingsCard>

                    <SettingsCard title="Public profile">
                      <Row
                        icon={History}
                        iconColor="#0f766e"
                        label="Show listening history"
                        sub="Let anyone with your profile link see your recently played tracks"
                      >
                        <Toggle on={!!account.public_play_history} onClick={() => void togglePublicPlayHistory()} />
                      </Row>
                      <Row
                        icon={Music2}
                        iconColor="#0f766e"
                        label="Show public playlists"
                        sub="List your playlists that are already marked public on your profile"
                      >
                        <Toggle on={!!account.public_playlists} onClick={() => void togglePublicPlaylists()} />
                      </Row>
                      <Row
                        icon={Radio}
                        iconColor="#0f766e"
                        label="Share what you're listening to"
                        sub="Shows the track you're currently playing on your profile"
                      >
                        <Toggle on={!!account.public_now_playing} onClick={() => void togglePublicNowPlaying()} />
                      </Row>
                      {privacyError && <p className="text-red-400 text-xs pb-2">{privacyError}</p>}
                    </SettingsCard>

                    {/* Only trusted accounts can hide; the server ignores the flag for anyone else. */}
                    {isTrusted(account) && (
                      <SettingsCard title="Community">
                        <Row
                          icon={Users}
                          iconColor="#7c3aed"
                          label="Hide me from Contribute"
                          sub="Leave you off the contributors board and the author line of your pending edits. Your approved edits still count."
                        >
                          <Toggle on={!!account.hidden_from_community} onClick={() => void toggleHiddenFromCommunity()} />
                        </Row>
                        {communityError && <p className="text-red-400 text-xs pb-2">{communityError}</p>}
                      </SettingsCard>
                    )}

                    {hasChatAccess(account) && (
                      <SettingsCard title="Chat privacy">
                        <Row
                          icon={Radio}
                          iconColor="#0f766e"
                          label="Online status"
                          sub="Turn off to stop requesting and showing who's online"
                        >
                          <Toggle on={chatPresenceEnabled} onClick={() => setChatPresenceEnabled(!chatPresenceEnabled)} />
                        </Row>
                        <Row
                          icon={Check}
                          iconColor="#0f766e"
                          label="Read receipts"
                          sub="Turn off to stop sending read marks to the server"
                        >
                          <Toggle on={chatReadEnabled} onClick={() => setChatReadEnabled(!chatReadEnabled)} />
                        </Row>
                      </SettingsCard>
                    )}
                    {hasChatAccess(account) && (
                      <SettingsCard title="Chat devices">
                        <ChatDevices userId={account.id} />
                        <ChatKeyTransfer userId={account.id} />
                      </SettingsCard>
                    )}
                    <SettingsCard title="Artist folder">{account?.is_artist ? <ArtistCovers /> : <ArtistApply />}</SettingsCard>
                    <SettingsCard title="My cover art">
                      <MyCoverArt />
                    </SettingsCard>
                    <SettingsCard title="My remixes & edits">
                      <MyCommunityEdits />
                    </SettingsCard>
                    <SettingsCard title="My footage">
                      <MyFootage />
                    </SettingsCard>
                    <SettingsCard title="My CDN nodes">
                      <MyCdnNodes />
                    </SettingsCard>
                    {/* Setup is admin-only on the server (GET otp/setup/ answers
                        "Administrator access required."), and Admin already
                        parks an admin without 2FA on its setup panel. */}
                    <SettingsCard title="Sign-in">
                      <AccountSignIn account={account} />
                    </SettingsCard>
                    <SettingsCard title="Security">
                      <Row
                        icon={ShieldCheck}
                        iconColor={account.otp_enabled ? '#059669' : '#6b7280'}
                        label="Two-factor authentication"
                        sub={account.otp_enabled
                          ? 'Sign-ins ask for a code from your authenticator app'
                          : account.is_administrator ? 'Required for admin tools' : 'Not turned on for this account'}
                      >
                        {account.otp_enabled ? (
                          <span className="shrink-0 text-[11px] font-semibold text-emerald-500">On</span>
                        ) : account.is_administrator ? (
                          <button onClick={() => openMainView('admin')} className="shrink-0 text-[11px] font-semibold text-accent hover:underline">Set up</button>
                        ) : (
                          <span className="shrink-0 text-[11px] font-semibold text-text-muted">Off</span>
                        )}
                      </Row>
                    </SettingsCard>
                    <SettingsCard title="Passkeys">
                      <Passkeys />
                    </SettingsCard>
                    <SettingsCard title="API keys">
                      <ApiKeys />
                    </SettingsCard>
                    <SettingsCard title="Delete account">
                      <DeleteAccount />
                    </SettingsCard>

                    {showStaffProfile(account) && (
                      <SettingsCard>
                        <button
                          onClick={() => openProfile()}
                          className="w-full flex items-center gap-3 py-3 min-h-[52px] active:opacity-70"
                        >
                          <ShieldCheck size={18} className="text-accent shrink-0" />
                          <span className="flex-1 text-left text-text-primary text-[15px] font-medium">{staffProfileLabel(account)} profile</span>
                        </button>
                      </SettingsCard>
                    )}

                    <SettingsCard title="Auth token">
                      <Row
                        icon={KeyRound}
                        iconColor="#0f766e"
                        label="Show token"
                        sub="Paste it on a device where Discord sign-in can't complete - like this app, where the redirect can't come back in-app"
                      >
                        <Toggle on={showToken} onClick={() => setShowToken(v => !v)} />
                      </Row>
                      {showToken && (
                        <div className="py-3 border-b border-[var(--border)] last:border-b-0">
                          <button
                            onClick={() => {
                              const t = getToken()
                              if (t) {
                                navigator.clipboard.writeText(t)
                                setTokenCopied(true)
                                setTimeout(() => setTokenCopied(false), 2000)
                              }
                            }}
                            className="w-full flex items-center gap-2 p-3 rounded-xl bg-[var(--surface-highest)] active:bg-[var(--surface-raised)] transition-colors"
                          >
                            <code className="flex-1 min-w-0 text-left text-[11px] font-mono text-text-muted truncate">
                              {getToken() ?? '—'}
                            </code>
                            <span className={`shrink-0 flex items-center gap-1 text-xs font-medium ${tokenCopied ? 'text-emerald-500' : 'text-text-secondary'}`}>
                              {tokenCopied ? 'Copied' : <><Copy size={13} /> Copy</>}
                            </span>
                          </button>
                        </div>
                      )}
                    </SettingsCard>

                    <SettingsCard>
                      <button
                        onClick={() => logoutAccount()}
                        className="w-full flex items-center justify-center gap-2 py-3 min-h-[52px] text-red-400 text-[15px] font-medium active:opacity-70"
                      >
                        <LogOut size={16} />
                        Log out
                      </button>
                    </SettingsCard>
                  </>
                ) : (
                  <>
                    <div className="flex flex-col items-center text-center pt-2 pb-5">
                      <div className="w-20 h-20 rounded-full bg-[var(--surface-overlay)] text-text-muted flex items-center justify-center">
                        <User size={34} />
                      </div>
                      <p className="mt-3 text-text-primary text-lg font-semibold">Not signed in</p>
                      <p className="text-text-muted text-xs leading-relaxed mt-1 max-w-[280px]">
                        Log in to save favorite tracks and playlists that follow you on every device.
                      </p>
                    </div>

                    <button
                      onClick={() => setShowUserAuth(true)}
                      className="w-full h-12 rounded-xl bg-accent text-white text-[15px] font-semibold flex items-center justify-center gap-2 active:opacity-80 transition-opacity mb-4"
                    >
                      <LogIn size={17} />
                      Log in
                    </button>
                  </>
                )}
              </div>
            )}

            {/* ── Appearance ── */}
            {!settingsQueryTrimmed && tab === 'appearance' && (
              <div>
                <SettingsCard title="Theme">
                  <Block
                    icon={Brush}
                    iconColor="#4b5563"
                    label="Skin"
                    sub="Skins with a signature color also set the accent"
                    action={
                      <button
                        onClick={() => skinImportRef.current?.click()}
                        className="flex items-center gap-1.5 px-3 py-2 -my-1 rounded-lg text-xs font-medium text-text-secondary active:bg-[var(--surface-highest)] transition-colors shrink-0"
                      >
                        <Upload size={13} /> Import
                      </button>
                    }
                  >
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
                    {skinImportError && (
                      <p className="text-red-400 text-xs mb-2">{skinImportError}</p>
                    )}
                    <PickerRow
                      preview={
                        <div className="h-10 w-14 rounded-lg overflow-hidden flex border shrink-0" style={{ background: currentSkin.vars['--surface'], borderColor: 'var(--border)' }}>
                          <div className="w-1/4 h-full border-r" style={{ background: currentSkin.vars['--sidebar'], borderColor: currentSkin.vars['--border'] }} />
                          <div className="flex-1 p-1 flex flex-col justify-center gap-0.5 min-w-0">
                            <div className="h-1 rounded-full w-3/4" style={{ background: currentSkin.vars['--text-primary'] }} />
                            <div className="h-1 rounded-full w-1/2" style={{ background: currentSkin.vars['--text-secondary'], opacity: 0.7 }} />
                          </div>
                        </div>
                      }
                      title={currentSkin.name}
                      sub="Tap to change"
                      onClick={() => setPickerOpen('skin')}
                    />
                  </Block>
                  <Block icon={Palette} iconColor="#ec4899" label="Accent color" sub="Highlights, the active tab, and the player's progress">
                    {/* A fixed 5-across grid rather than a wrapping row: the
                        swatches are 40px (a 28px circle is a mouse target, not
                        a finger one), and eight presets plus the custom one
                        wrap to an even 5 + 4. The active preset carries a check
                        - at this size an outline ring around a saturated circle
                        is easy to miss. */}
                    <div className="grid grid-cols-5 gap-x-2 gap-y-3 justify-items-center">
                      {ACCENT_PRESETS.map((c) => (
                        <button
                          key={c}
                          onClick={() => { setAccentColor(c); setCustomAccent(c) }}
                          className="w-10 h-10 rounded-full flex items-center justify-center active:scale-95 transition-transform"
                          style={{ backgroundColor: c }}
                          aria-label={`Accent color ${c}`}
                          aria-pressed={accentColor === c}
                        >
                          {accentColor === c && <Check size={18} className="text-white" strokeWidth={3} />}
                        </button>
                      ))}
                      {/* The custom swatch is the color input itself - you
                          can't put a check inside one, so this is the one that
                          shows selection as a ring. `color-dot` strips the
                          native bordered square Chrome draws inside the
                          control, which is what made this tile the odd one out
                          in a row of circles. */}
                      <span className="relative w-10 h-10 shrink-0">
                        <input
                          type="color"
                          value={customAccent}
                          onChange={(e) => {
                            setCustomAccent(e.target.value)
                            setAccentDebounced(e.target.value)
                          }}
                          className="color-dot absolute inset-0 w-10 h-10 rounded-full"
                          style={{ outline: accentColor === customAccent && !ACCENT_PRESETS.includes(accentColor) ? '2px solid var(--text-primary)' : 'none', outlineOffset: '2px' }}
                          aria-label="Custom accent color"
                        />
                        {/* Otherwise this is just a ninth coloured circle with
                            no hint that it opens a picker - and it starts out
                            holding the current accent, so it can be an exact
                            duplicate of the swatch beside it. */}
                        <span className="pointer-events-none absolute -bottom-0.5 -right-0.5 w-[18px] h-[18px] rounded-full bg-[var(--surface-overlay)] flex items-center justify-center">
                          <Plus size={11} className="text-text-secondary" strokeWidth={3} />
                        </span>
                      </span>
                    </div>
                  </Block>
                  <Row
                    icon={Waves}
                    iconColor="#8b5cf6"
                    label="App gradients"
                    sub="Accent and cover colors washed behind the app and nav"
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
                  <Row
                    icon={Zap}
                    iconColor="#f59e0b"
                    label="Reduce effects"
                    sub="No blurs behind bars and menus, for slower phones"
                  >
                    <Toggle on={effectsReduced(reduceEffects)} onClick={() => setReduceEffects(effectsReduced(reduceEffects) ? 'off' : 'on')} />
                  </Row>
                  <Row
                    icon={Disc}
                    iconColor="#8b5cf6"
                    label="Theme background in WRLD"
                    sub="Use the app's theme behind the WRLD tab instead of the playing song's cover"
                  >
                    <Toggle on={wrldThemeBackground} onClick={() => setWrldThemeBackground(!wrldThemeBackground)} />
                  </Row>
                  <Row
                    icon={Images}
                    iconColor="#8b5cf6"
                    label="Playlist header art"
                    sub="Full-bleed blurred cover art behind a playlist's header - off falls back to a plain header. Tracked separately for light and dark skins."
                  >
                    {/* Tracked per skin darkness (playlistHeroEnabledDark/
                        Light) rather than one flag - this always shows/writes
                        the value for whichever skin is active right now. */}
                    {(() => {
                      const heroOn = getSkin(theme).dark ? playlistHeroEnabledDark : playlistHeroEnabledLight
                      return <Toggle on={heroOn} onClick={() => setPlaylistHeroEnabled(!heroOn)} />
                    })()}
                  </Row>
                </SettingsCard>

                <SettingsCard title="Text">
                  <Block icon={Type} iconColor="#7c3aed" label="App font" sub="Typeface for the whole app">
                    <PickerRow
                      preview={<span className="text-lg w-9 text-center shrink-0" style={{ fontFamily: currentAppFont.stack }}>Ag</span>}
                      title={currentAppFont.name}
                      sub="Tap to change"
                      onClick={() => setPickerOpen('appFont')}
                    />
                  </Block>
                  <Block icon={Type} iconColor="#ca8a04" label="App text size" sub="Scales text across the whole app">
                    <Segmented value={appTextScale} options={APP_TEXT_SIZES.map(({ label, value }) => ({ value, label }))} onChange={setAppTextScale} />
                  </Block>
                </SettingsCard>

                <SettingsCard title="Lyrics">
                  <Block icon={Type} iconColor="#e11d48" label="Lyrics font" sub="Used only in the lyric panels, so lyrics can differ from the rest of the app">
                    <PickerRow
                      preview={<span className="text-lg w-9 text-center shrink-0" style={{ fontFamily: currentLyricsFont.stack }}>Ag</span>}
                      title={currentLyricsFont.name}
                      sub="Tap to change"
                      onClick={() => setPickerOpen('lyricsFont')}
                    />
                  </Block>
                  <Block icon={FileText} iconColor="#db2777" label="Lyrics text size" sub="Synced and plain lyrics everywhere - WRLD tab, now playing, mini player">
                    <Segmented value={lyricsScale} options={LYRIC_TEXT_SIZES.map(({ label, value }) => ({ value, label }))} onChange={setLyricsScale} />
                  </Block>
                  <Block icon={AlignCenter} iconColor="#0ea5e9" label="Lyrics alignment" sub="How lyric lines line up">
                    <Segmented
                      value={lyricsAlign}
                      options={[
                        { value: 'left' as const, label: 'Left', icon: AlignLeft },
                        { value: 'center' as const, label: 'Center', icon: AlignCenter },
                      ]}
                      onChange={setLyricsAlign}
                    />
                  </Block>
                  <Row
                    icon={Eye}
                    iconColor="#64748b"
                    label="Blur inactive lyrics"
                    sub="Soften every synced line except the one playing"
                    labelExtra={<Toggle on={lyricsBlur} onClick={() => setLyricsBlur(!lyricsBlur)} />}
                  >
                    {lyricsBlur && (
                      <div className="flex items-center gap-2 shrink-0">
                        <input
                          type="range" min={0.25} max={4} step={0.25}
                          value={lyricsBlurAmount}
                          onChange={(e) => setLyricsBlurAmount(parseFloat(e.target.value))}
                          className="w-20 accent-[var(--accent)]"
                        />
                        <span className="text-text-muted text-xs tabular-nums w-8 text-right">{lyricsBlurAmount}×</span>
                      </div>
                    )}
                  </Row>
                  <Block icon={Palette} iconColor="#9333ea" label="Lyric colors" sub="Color the line being sung and the ones that aren't - WRLD tab, now playing, mini player">
                    <div className="flex flex-col gap-3">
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
                  </Block>
                </SettingsCard>
              </div>
            )}

            {/* ── Preferences ── */}
            {!settingsQueryTrimmed && tab === 'preferences' && (
              <div>
                <SettingsCard title="General">
                  <Row
                    icon={BookOpen}
                    iconColor="#0891b2"
                    label="Full era names"
                    sub='Show eras spelled out ("WRLD On Drugs") instead of abbreviated ("WOD")'
                    labelExtra={<Toggle on={fullEraNames} onClick={() => setFullEraNames(!fullEraNames)} />}
                  />
                  <Row
                    icon={Star}
                    iconColor="#f59e0b"
                    label="Ratings on song rows"
                    sub="Show the star average on Discography rows"
                    labelExtra={<Toggle on={showRowRatings} onClick={() => setShowRowRatings(!showRowRatings)} />}
                  />
                  <Row
                    icon={ScrollText}
                    iconColor="#8b5cf6"
                    label="Add song info to downloads"
                    sub="When you download an MP3, write the song's name, artist, album, cover and lyrics (synced too, if it has them) into the file's tags - a cover you set for the song replaces the one in the file"
                  >
                    <Toggle on={embedSongInfoOnDownload} onClick={() => setEmbedSongInfoOnDownload(!embedSongInfoOnDownload)} />
                  </Row>
                  <Row
                    icon={Bug}
                    iconColor="#ef4444"
                    label="Auto-report app errors"
                    sub="When the app hits an unexpected error, send a crash report automatically instead of asking first"
                  >
                    <Toggle on={autoReportErrors} onClick={() => setAutoReportErrors(!autoReportErrors)} />
                  </Row>
                  <Row
                    icon={Wrench}
                    iconColor="#6b7280"
                    label="Developer options"
                    sub="Shows a Developer section with API server settings"
                  >
                    <Toggle on={developerMode} onClick={() => setDeveloperMode(!developerMode)} />
                  </Row>
                </SettingsCard>

                <SettingsCard title="Navigation">
                  <Block
                    icon={ListOrdered}
                    iconColor="#6366f1"
                    label="Tabs"
                    sub="Drag the handle to reorder · tap the eye to show or hide"
                    action={!navIsDefault ? (
                      <button
                        onClick={resetNav}
                        className="flex items-center gap-1 px-2 py-2 -my-1 text-xs text-text-muted active:text-text-primary transition-colors shrink-0"
                      >
                        <RotateCcw size={12} /> Reset
                      </button>
                    ) : undefined}
                  >
                    {/* HTML5 drag events never fire for touch, so this is a
                        real touch drag (see mobile/useDragReorder) driven by
                        the grip handle, not the row itself - the row still
                        needs to host the visibility toggle without that tap
                        being mistaken for the start of a drag. */}
                    <div className="rounded-xl bg-[var(--surface-highest)] overflow-hidden">
                      {navRows.map((item, idx) => {
                        const shown = isNavItemVisible(item, navVisibility, false)
                        const dragging = navDrag.dragIndex === idx
                        return (
                          <div
                            key={item.view}
                            data-drag-row
                            style={navDrag.rowStyle(idx)}
                            className={`flex items-center gap-2 pl-1 pr-1 py-1 border-b border-[var(--border)] last:border-b-0 bg-[var(--surface-highest)] ${
                              dragging ? 'shadow-xl rounded-lg' : ''
                            }`}
                          >
                            <button
                              {...navDrag.handleProps(idx)}
                              aria-label={`Drag to reorder ${item.label}`}
                              className="w-9 h-11 shrink-0 flex items-center justify-center text-text-muted touch-none active:text-text-primary transition-colors"
                            >
                              <GripVertical size={16} />
                            </button>
                            <span className={`w-6 h-6 shrink-0 flex items-center justify-center ${shown ? 'text-text-secondary' : 'opacity-40'}`}>{item.icon}</span>
                            <span className={`flex-1 min-w-0 truncate text-sm ${shown ? 'text-text-primary' : 'text-text-muted'}`}>{item.label}</span>
                            {item.alwaysVisible ? (
                              <span
                                title="Always shown"
                                className="shrink-0 w-11 h-11 flex items-center justify-center text-text-muted/50"
                              >
                                <Lock size={15} />
                              </span>
                            ) : (
                              <button
                                onClick={() => setNavItemVisible(item.view, !shown)}
                                aria-label={shown ? `Hide ${item.label}` : `Show ${item.label}`}
                                className="shrink-0 w-11 h-11 flex items-center justify-center rounded-lg text-text-muted active:bg-[var(--surface-overlay)] transition-colors"
                              >
                                {shown ? <Eye size={16} /> : <EyeOff size={16} />}
                              </button>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </Block>
                  <Block
                    icon={House}
                    iconColor="#059669"
                    label="Home screen"
                    sub="Choose which sections show on the Home tab"
                    action={!homeIsDefault ? (
                      <button
                        onClick={resetHome}
                        className="flex items-center gap-1 px-2 py-2 -my-1 text-xs text-text-muted active:text-text-primary transition-colors shrink-0"
                      >
                        <RotateCcw size={12} /> Reset
                      </button>
                    ) : undefined}
                  >
                    <div className="rounded-xl bg-[var(--surface-highest)] overflow-hidden">
                      {HOME_SECTIONS.filter((section) => (!section.staffOnly || hasChatAccess(account))).map((section) => {
                        const shown = isHomeSectionVisible(section.id, homeSectionVisibility)
                        return (
                          <div
                            key={section.id}
                            className="flex items-center gap-2 pl-3 pr-1 py-1 border-b border-[var(--border)] last:border-b-0 bg-[var(--surface-highest)]"
                          >
                            <span className={`w-6 h-6 shrink-0 flex items-center justify-center ${shown ? 'text-text-secondary' : 'opacity-40'}`}>{section.icon}</span>
                            <span className={`flex-1 min-w-0 truncate text-sm ${shown ? 'text-text-primary' : 'text-text-muted'}`}>{section.label}</span>
                            <button
                              onClick={() => setHomeSectionVisible(section.id, !shown)}
                              aria-label={shown ? `Hide ${section.label}` : `Show ${section.label}`}
                              className="shrink-0 w-11 h-11 flex items-center justify-center rounded-lg text-text-muted active:bg-[var(--surface-overlay)] transition-colors"
                            >
                              {shown ? <Eye size={16} /> : <EyeOff size={16} />}
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  </Block>
                </SettingsCard>
              </div>
            )}

            {/* ── Playback ── */}
            {!settingsQueryTrimmed && tab === 'playback' && (
              <div>
                <SettingsCard title="Audio">
                  {devices.length > 0 && (
                    <Row icon={Volume2} iconColor="#2563eb" label="Audio output">
                      <select
                        value={audioOutput}
                        onChange={(e) => setAudioOutput(e.target.value)}
                        className="bg-[var(--surface-highest)] text-text-primary text-sm rounded-lg px-3 h-10 border-0 max-w-[160px] truncate"
                      >
                        <option value="">Default</option>
                        {devices.map((d) => (
                          <option key={d.deviceId} value={d.deviceId}>{d.label || `Device ${d.deviceId.slice(0, 6)}`}</option>
                        ))}
                      </select>
                    </Row>
                  )}
                  {/* Playback speed lives in the player bar's Equalizer panel */}
                  <Row icon={Zap} iconColor="#7c3aed" label="Crossfade" sub="Blend the end of a track into the next one">
                    <Toggle on={crossfadeEnabled} onClick={() => setCrossfade(!crossfadeEnabled, crossfadeDuration)} />
                  </Row>
                  {crossfadeEnabled && (
                    // Indented to the label column (28px badge + 12px gap) so it
                    // reads as part of the row above rather than a new setting.
                    // The slider was 80px wide next to the label; on a phone that
                    // is 12 steps across five-eighths of an inch.
                    <div className="flex items-center gap-3 py-2 pl-10 border-b border-[var(--border)] last:border-b-0">
                      <div className="flex-1 min-w-0 progress-track">
                        <input
                          type="range" min={1} max={12} step={1}
                          value={crossfadeDuration}
                          onChange={(e) => setCrossfade(true, parseInt(e.target.value))}
                          aria-label="Crossfade length"
                          className="w-full h-9"
                          style={{ '--val': `${((crossfadeDuration - 1) / 11) * 100}%` } as React.CSSProperties}
                        />
                      </div>
                      <span className="text-text-muted text-xs tabular-nums w-8 text-right shrink-0">{crossfadeDuration}s</span>
                    </div>
                  )}
                  {/* Hidden on iOS: Safari ignores <audio>.volume entirely (locked
                      to the hardware buttons), so the fade ramp has nothing to
                      animate there - same restriction that hides the EQ. */}
                  {!IS_IOS && (
                    <Row icon={Waves} iconColor="#0ea5e9" label="Smooth fade when pausing">
                      <Toggle on={pauseFadeEnabled} onClick={() => setPauseFade(!pauseFadeEnabled)} />
                    </Row>
                  )}
                  <Row icon={MonitorSpeaker} iconColor="#16a34a" label="Connect your devices" sub="See and control what your other devices play, and let them control this one">
                    <Toggle on={connectDevices} onClick={() => setConnectDevices(!connectDevices)} />
                  </Row>
                  {/* Phones have no waveform or pop-ups: the markers sit above WRLD's scrubber. */}
                  <Row icon={MessageCircle} iconColor="#f59e0b" label="Comments on the seek bar" sub="Timed comments as avatars above the scrubber in WRLD">
                    <Toggle on={seekBarComments} onClick={() => setSeekBarComments(!seekBarComments)} />
                  </Row>
                  <Row
                    icon={ListOrdered}
                    iconColor="#7c3aed"
                    label="Remember queue and now playing"
                    sub="Restore your queue, current track and position on this device when you reopen. Playback stays paused."
                  >
                    <Toggle on={rememberQueue} onClick={() => setRememberQueue(!rememberQueue)} />
                  </Row>
                  {isAndroidApp() && (
                    <Row
                      icon={Bluetooth}
                      iconColor="#2563eb"
                      label="Resume when Bluetooth connects"
                      sub="Pick up where you left off when your car or headphones reconnect"
                    >
                      <Toggle on={resumeOnBluetooth} onClick={() => setResumeOnBluetooth(!resumeOnBluetooth)} />
                    </Row>
                  )}
                  {isAndroidApp() && <AndroidAutoRow />}
                  <Row icon={FileText} iconColor="#059669" label="Prefer OG version">
                    <Toggle on={preferOgVersion} onClick={() => setPreferOgVersion(!preferOgVersion)} />
                  </Row>
                  <Row icon={Star} iconColor="#f59e0b" label="Ask me to rate songs" sub="After most of a song you haven’t rated, a small card asks for stars">
                    <Toggle on={ratePrompts} onClick={() => setRatePrompts(!ratePrompts)} />
                  </Row>
                  <Row
                    icon={Images}
                    iconColor="#d946ef"
                    label="Rotate suggested covers"
                    sub="Songs without a custom cover show a different cover from the API files each play"
                    labelExtra={<Toggle on={rotateSuggestedCovers} onClick={() => setRotateSuggestedCovers(!rotateSuggestedCovers)} />}
                  />
                  <Row
                    icon={Images}
                    iconColor="#0ea5e9"
                    label="Covers from every comp"
                    sub="Suggest and pick covers from every comp in Files, not just the main one"
                    labelExtra={<Toggle on={coversFromAllComps} onClick={() => setCoversFromAllComps(!coversFromAllComps)} />}
                  />
                  <div className="py-2">
                    <EraCoversSection />
                  </div>
                </SettingsCard>

                <SettingsCard title="Lyrics">
                  <Block icon={AlignLeft} iconColor="#0891b2" label="Lyrics sync" sub="Shift synced lines earlier or later against the audio">
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => setLyricsOffset(Math.round((lyricsOffset - 0.1) * 10) / 10)}
                        aria-label="Shift lyrics earlier"
                        className="w-11 h-11 shrink-0 flex items-center justify-center rounded-xl bg-[var(--surface-highest)] text-text-secondary active:bg-[var(--surface-raised)] transition-colors"
                      >
                        <Minus size={16} />
                      </button>
                      <span className="flex-1 text-center text-text-primary text-[15px] font-medium tabular-nums">
                        {lyricsOffset > 0 ? '+' : ''}{lyricsOffset.toFixed(1)}s
                      </span>
                      <button
                        onClick={() => setLyricsOffset(Math.round((lyricsOffset + 0.1) * 10) / 10)}
                        aria-label="Shift lyrics later"
                        className="w-11 h-11 shrink-0 flex items-center justify-center rounded-xl bg-[var(--surface-highest)] text-text-secondary active:bg-[var(--surface-raised)] transition-colors"
                      >
                        <Plus size={16} />
                      </button>
                      {lyricsOffset !== 0 && (
                        <button
                          onClick={() => setLyricsOffset(0)}
                          className="shrink-0 px-3 h-11 rounded-xl text-xs font-medium text-text-muted active:bg-[var(--surface-highest)] transition-colors"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </Block>
                </SettingsCard>

                <SettingsCard title="More">
                  <Block
                    icon={Clock}
                    iconColor="#4f46e5"
                    label="Sleep timer"
                    sub={sleepTimerEnd
                      ? `Stopping in ${Math.max(0, Math.ceil((sleepTimerEnd - Date.now()) / 60000))} min`
                      : 'Stop playback after a set time'}
                  >
                    {sleepTimerEnd ? (
                      <button
                        onClick={toggleSleepTimer}
                        className="w-full h-11 rounded-xl text-sm font-semibold bg-red-500/15 text-red-400 active:bg-red-500/25 transition-colors"
                      >
                        Cancel timer
                      </button>
                    ) : (
                      <>
                        {/* Was a native <select> beside a Start button - two
                            taps and an OS dialog to pick one of five values. */}
                        <Segmented
                          value={sleepMinutes}
                          options={[15, 30, 45, 60, 90].map((m) => ({ value: m, label: `${m}m` }))}
                          onChange={setSleepMinutes}
                        />
                        <button
                          onClick={toggleSleepTimer}
                          className="mt-2 w-full h-11 rounded-xl text-sm font-semibold bg-accent text-white active:opacity-80 transition-opacity"
                        >
                          Start
                        </button>
                      </>
                    )}
                  </Block>
                  <Block
                    icon={Bell}
                    iconColor="#f59e0b"
                    label="Notification sound"
                    sub="Plays when a chat message or news post notification fires - tap one to preview it"
                  >
                    <div className="flex flex-wrap gap-1.5">
                      {NOTIFICATION_SOUNDS.map((s) => {
                        const active = notificationSound === s.id
                        return (
                          <button
                            key={s.id}
                            onClick={() => chooseNotificationSound(s.id)}
                            aria-pressed={active}
                            className={`flex items-center gap-1.5 px-3 h-9 rounded-full text-[13px] font-medium transition-colors ${
                              active ? 'bg-accent text-white' : 'bg-[var(--surface-highest)] text-text-secondary active:bg-[var(--surface-overlay)]'
                            }`}
                          >
                            {s.notes.length > 0 ? <Volume2 size={13} /> : <BellOff size={13} />}
                            {s.label}
                          </button>
                        )
                      })}
                    </div>
                  </Block>
                  <Block
                    icon={CloudUpload}
                    iconColor="#d51007"
                    label="Last.fm scrobbling"
                    sub={
                      !lastfmConfigured() ? 'Unavailable - this build has no Last.fm API key'
                      : lastfmError ? lastfmError
                      : lastfmUser ? `Connected as ${lastfmUser}`
                      : lastfmWaiting ? 'Approve access on last.fm, then come back here'
                      : 'Send what you listen to, to your Last.fm profile'
                    }
                    action={lastfmUser
                      ? <Toggle on={lastfmEnabled} onClick={() => setLastfmEnabled(!lastfmEnabled)} />
                      : undefined}
                  >
                    {lastfmConfigured() && (
                      lastfmUser ? (
                        <button
                          onClick={disconnectLastfm}
                          className="w-full h-11 rounded-xl text-sm font-semibold bg-[var(--surface-highest)] text-red-400 active:bg-red-500/15 transition-colors"
                        >
                          Disconnect
                        </button>
                      ) : lastfmWaiting ? (
                        <button
                          onClick={stopLastfmPoll}
                          className="w-full h-11 rounded-xl text-sm font-semibold bg-[var(--surface-highest)] text-text-secondary flex items-center justify-center gap-2 active:bg-[var(--surface-raised)] transition-colors"
                        >
                          <Loader2 size={15} className="animate-spin" />
                          Waiting - tap to cancel
                        </button>
                      ) : (
                        <button
                          onClick={connectLastfm}
                          disabled={lastfmBusy}
                          className="w-full h-11 rounded-xl text-sm font-semibold bg-accent/15 text-accent active:bg-accent/25 disabled:opacity-50 transition-colors"
                        >
                          Connect
                        </button>
                      )
                    )}
                  </Block>
                  <Block
                    icon={Server}
                    iconColor="#0ea5e9"
                    label="Distributed CDN downloads"
                    sub="Use the peer-to-peer CDN network for faster downloads when available. Turning this off always downloads from the origin server."
                    action={
                      <Toggle
                        on={cdnEnabled}
                        onClick={() => {
                          const next = !cdnEnabled
                          cdnService.setEnabled(next)
                          setCdnEnabled(next)
                        }}
                      />
                    }
                  >
                    <></>
                  </Block>
                </SettingsCard>
                <OfflineDownloadsSettings />
              </div>
            )}

            {/* ── Library ── */}
            {!settingsQueryTrimmed && tab === 'library' && (
              <div>
                <p className="text-text-muted text-xs mb-4 leading-relaxed">
                  Music you add here stays on your device - nothing is uploaded. Android
                  only grants access to what you pick, so choose a folder (everything
                  inside it, including subfolders) or individual files.
                </p>

                <SettingsCard title="Sources">
                  <Block icon={FolderOpen} iconColor="#ea580c" label="Folders and files" sub="What gets scanned into your library">
                    {libraryFolders.length === 0 ? (
                      <p className="text-text-muted text-sm py-2">Nothing added yet.</p>
                    ) : (
                      <div className="rounded-xl bg-[var(--surface-highest)] overflow-hidden mb-2">
                        {libraryFolders.map((source) => (
                          <div
                            key={source}
                            className="flex items-center gap-2.5 pl-3 pr-1 py-1 border-b border-[var(--border)] last:border-b-0"
                          >
                            <FolderOpen size={15} className="text-text-secondary shrink-0" />
                            <span className="flex-1 min-w-0 text-text-primary text-sm truncate py-2" title={source}>
                              {decodeSourceLabel(source)}
                            </span>
                            <button
                              onClick={() => removeLibraryFolder(source)}
                              aria-label={`Remove ${decodeSourceLabel(source)}`}
                              className="shrink-0 w-11 h-11 flex items-center justify-center rounded-lg text-text-muted active:text-red-400 active:bg-[var(--surface-overlay)] transition-colors"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Full-width stacked buttons: these were three pills on one
                        wrapping line, which put "Scan now" on its own second row
                        at a hair over the minimum tap height. */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={async () => {
                          const picked = await pickFolder()
                          if (!picked) return
                          addLibraryFolder(picked)
                          scanLibrary()
                        }}
                        className="flex items-center justify-center gap-1.5 h-11 rounded-xl text-sm font-medium text-text-secondary bg-[var(--surface-highest)] active:bg-[var(--surface-raised)] transition-colors"
                      >
                        <FolderPlus size={15} /> Folder
                      </button>
                      <button
                        onClick={async () => {
                          const picked = await pickFiles()
                          if (picked.length === 0) return
                          for (const uri of picked) addLibraryFolder(uri)
                          scanLibrary()
                        }}
                        className="flex items-center justify-center gap-1.5 h-11 rounded-xl text-sm font-medium text-text-secondary bg-[var(--surface-highest)] active:bg-[var(--surface-raised)] transition-colors"
                      >
                        <Plus size={15} /> Files
                      </button>
                    </div>
                    <button
                      onClick={() => scanLibrary()}
                      disabled={libraryScanning || libraryFolders.length === 0}
                      className="mt-2 w-full h-11 rounded-xl text-sm font-semibold bg-accent/15 text-accent flex items-center justify-center gap-2 active:bg-accent/25 disabled:opacity-40 transition-colors"
                    >
                      {libraryScanning
                        ? <><Loader2 size={15} className="animate-spin" /> Scanning…</>
                        : <><RefreshCw size={15} /> Scan now</>}
                    </button>

                    {/* A first scan reads tags file by file, so a large folder takes
                        minutes - show what it's actually up to rather than a bare
                        spinner. `parsed` lags `found` because unchanged files are
                        carried over from the last scan instead of being re-read. */}
                    {libraryScanning && libraryScanProgress && (
                      <p className="text-text-muted text-xs mt-2.5 text-center">
                        Found {libraryScanProgress.found} file{libraryScanProgress.found === 1 ? '' : 's'}
                        {libraryScanProgress.parsed > 0 && <> · read tags for {libraryScanProgress.parsed}</>}
                      </p>
                    )}
                  </Block>
                </SettingsCard>

                {/* Where "Download" (ZIPs, lyrics exports, single tracks) actually
                    writes to - Android only, since it's backed by DownloadsPlugin's
                    Storage Access Framework folder grant, not something the plain
                    web build has a mechanism for. */}
                {isAndroidApp() && (
                  <SettingsCard title="Downloads">
                    <Row
                      icon={FolderOpen}
                      iconColor="#0ea5e9"
                      label="Save to"
                      sub={downloadFolder ? downloadFolder.name : 'Downloads (default)'}
                    >
                      <button
                        onClick={async () => {
                          setPickingDownloadFolder(true)
                          try { await pickDownloadFolder() } finally { setPickingDownloadFolder(false) }
                        }}
                        disabled={pickingDownloadFolder}
                        className="h-9 px-3.5 rounded-full text-xs font-semibold text-text-secondary bg-[var(--surface-highest)] active:bg-[var(--surface-raised)] disabled:opacity-40 transition-colors"
                      >
                        {pickingDownloadFolder ? <Loader2 size={14} className="animate-spin" /> : 'Choose'}
                      </button>
                    </Row>
                    {downloadFolder && (
                      <ActionRow
                        icon={RotateCcw}
                        iconColor="#6b7280"
                        label="Reset to default"
                        onClick={clearDownloadFolder}
                      />
                    )}
                  </SettingsCard>
                )}

                <SettingsCard title="Status">
                  <Row icon={Music2} iconColor="#0891b2" label="Tracks in library">
                    <span className="text-text-secondary text-[15px] tabular-nums">{libraryTracks.length}</span>
                  </Row>
                  <Row icon={Clock} iconColor="#4f46e5" label="Last scanned">
                    <span className="text-text-secondary text-[13px] text-right">
                      {libraryLastScanned ? new Date(libraryLastScanned).toLocaleString() : 'Never'}
                    </span>
                  </Row>
                  <Row
                    icon={RefreshCw}
                    iconColor="#059669"
                    label="Auto-refresh"
                    sub="Rescan on app start and every 15 minutes. Files whose size and date are unchanged are skipped, so this is cheap."
                  >
                    <Toggle on={libraryAutoRefresh} onClick={() => setLibraryAutoRefresh(!libraryAutoRefresh)} />
                  </Row>
                </SettingsCard>
              </div>
            )}

            {/* ── Developer ── */}
            {!settingsQueryTrimmed && tab === 'developer' && developerMode && (
              <div>
                <SettingsCard title="API servers">
                  <ApiServerRow />
                  <RouteRulesEditor />
                  <p className="text-text-muted text-[11px] pb-1 leading-snug">
                    Each rule sends requests under a path (like <code className="font-mono">/cdn</code> or <code className="font-mono">/chat</code>) to another API base; everything else uses the main API. The longest matching path wins. Changes take effect after a reload.
                  </p>
                </SettingsCard>
              </div>
            )}

            {/* ── About ── */}
            {!settingsQueryTrimmed && tab === 'about' && (
              <div>
                <p className="text-text-muted text-xs mb-1">
                  unreleased v{APP_VERSION} &mdash; powered by{' '}
                  <a href="https://juicewrldapi.com" target="_blank" rel="noopener noreferrer" className="text-accent">
                    juicewrldapi.com
                  </a>
                </p>
                <p className="text-text-muted text-xs mb-3 flex items-center gap-1.5">
                  <span>
                    Last updated to commit{' '}
                    <a
                      href={`https://github.com/Juice-WRLD-API/Unreleased/commit/${COMMIT_HASH}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-accent font-mono"
                    >
                      {COMMIT_HASH}
                    </a>
                  </span>
                  <CommitFreshnessBulb />
                </p>
                {/* Android has no store/update channel (sideloaded APK), so it
                    gets its own updater here - see lib/androidUpdate. */}
                {isAndroidApp() && <div className="mb-4"><AndroidUpdateSection /></div>}

                <SettingsCard title="Links">
                  <LinkRow icon={Github} iconColor="#24292f" label="GitHub" href="https://github.com/Juice-WRLD-API/Unreleased" />
                  <LinkRow icon={MessageCircle} iconColor="#5865F2" label="Discord" href="https://discord.gg/jwa" />
                  <LinkRow icon={Globe} iconColor="#0891b2" label="API" href="https://juicewrldapi.com" />
                  <ActionRow icon={BookOpen} iconColor="#6366f1" label="API Docs" onClick={() => openMainView('docs')} />
                  <ActionRow icon={MessageCircle} iconColor="#db2777" label="Send Feedback" sub="Report a bug or share an idea" onClick={() => useStore.getState().openReport({ kind: 'feedback' })} />
                  <Row
                    icon={Activity}
                    iconColor="#dc2626"
                    label="Record debug log"
                    sub="Records console messages and network requests while you reproduce a problem, then saves them to a file you can send us"
                  >
                    <div className="flex items-center gap-2 shrink-0">
                      <DebugLogOpenButton />
                      <DebugRecordButton size="lg" />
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
                  <ActionRow icon={Heart} iconColor="#ec4899" label="Thank You" sub="Donors and contributors" onClick={() => openMainView('thanks')} />
                  <ActionRow icon={Activity} iconColor="#16a34a" label="Service status" sub="Is juicewrldapi.com up?" onClick={() => openMainView('status')} />
                </SettingsCard>

                <div className="mt-3 px-3 py-2.5 rounded-xl bg-[var(--surface-raised)] border border-[var(--border)]">
                  <p className="flex items-center gap-2 text-text-secondary text-xs mb-2">
                    <Heart size={13} className="text-accent shrink-0" />
                    Enjoying the app? Donations help keep it running.
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {DONATION_ADDRESSES.map(a => <DonationAddressRow key={a.label} label={a.label} value={a.value} />)}
                  </div>
                </div>

                {/* Anyone signed in proposes; trusted reviewers are picked by the team. */}
                <SettingsCard title="Get involved">
                  <ActionRow icon={PenLine} iconColor="#7c3aed" label="Suggest an edit" sub="Anyone signed in can fix song info and files" onClick={() => openMainView('editor')} />
                  {!isTrusted(account) && (
                    <ActionRow icon={ShieldCheck} iconColor="#d97706" label="Want to approve edits?" sub="Trusted reviewers are picked by the team. Contact us on the Discord server." onClick={() => window.open(DISCORD_INVITE_URL, '_blank', 'noopener,noreferrer')} />
                  )}
                </SettingsCard>

                <SettingsCard title="Legal">
                  <ActionRow icon={ScrollText} iconColor="#6b7280" label="Terms of Service" onClick={() => setLegalDoc('terms')} />
                  <ActionRow icon={ShieldCheck} iconColor="#6b7280" label="Privacy Policy" onClick={() => setLegalDoc('privacy')} />
                </SettingsCard>

                <SettingsCard title="FAQ">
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
                        className="flex items-center justify-between gap-3 w-full py-3 min-h-[52px] text-left"
                      >
                        <span className="text-text-primary text-[15px]">{q}</span>
                        <ChevronDown size={16} className={`text-text-muted control-motion shrink-0 ${openAbout === q ? 'rotate-180' : ''}`} />
                      </button>
                      <MotionDisclosure open={openAbout === q} className="pb-3 -mt-1">
                        <p className="text-text-muted text-[13px] leading-relaxed">{a}</p>
                        {link && (
                          <button
                            onClick={() => openMainView('docs')}
                            className="mt-2 inline-block text-[13px] text-accent">
                            {link.text}
                          </button>
                        )}
                      </MotionDisclosure>
                    </div>
                  ))}
                </SettingsCard>
              </div>
            )}
          </div>
        )}

      {legalDoc && <LegalModal initialDoc={legalDoc} onClose={() => setLegalDoc(null)} />}

      {/* Picker sheet - the expanded form of whichever PickerRow was tapped
          (Skin / App font / Lyrics font), on the app's shared bottom-sheet
          primitive rather than a hand-rolled portal. */}
      {pickerOpen && (
        <Sheet
          onClose={() => setPickerOpen(null)}
          title={pickerOpen === 'skin' ? 'Skin' : pickerOpen === 'appFont' ? 'App font' : 'Lyrics font'}
        >
          <div className="px-4 pt-2">
            {pickerOpen === 'skin' && skinGrid}
            {pickerOpen === 'appFont' && fontListPicker(appFont, setAppFont)}
            {pickerOpen === 'lyricsFont' && fontListPicker(lyricsFont, setLyricsFont)}
          </div>
        </Sheet>
      )}
    </div>
  )
}
