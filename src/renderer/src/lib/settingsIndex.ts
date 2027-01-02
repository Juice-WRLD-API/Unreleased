import type { SettingsTab } from '../store/useStore'
import { IS_IOS } from './platform'
import type { AccountPage } from '../components/AccountSettings'

/** One setting row, for the searches that jump to it (Settings' own search box
 *  and quick open). `electronOnly`, `devOnly` and `pluginsOnly` mirror the gates
 *  the rows are rendered behind, so a search never points at a page that isn't
 *  there. `page` is the Account sub-page a match lives on. */
export interface SettingEntry {
  tab: SettingsTab
  label: string
  sub?: string
  electronOnly?: boolean
  devOnly?: boolean
  pluginsOnly?: boolean
  page?: AccountPage
}

// Kept by hand: a new setting row gets an entry here, with the page it is on.
export const SETTINGS_SEARCH_INDEX: SettingEntry[] = [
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
  { tab: 'lyrics', label: '999 FM in WRLD', sub: "A 999 FM card in WRLD's widgets while it's on, or opened from WRLD's toolbar without tuning in: votes, suggestions and chat" },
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
  { tab: 'navigation', label: 'Navigation position', sub: 'Where the nav menu sits: left, right, top or bottom' },
  { tab: 'navigation', label: 'Navigation style', sub: 'Classic or a floating pill' },
  { tab: 'navigation', label: 'Home screen', sub: 'Choose which sections show on the Home tab' },
  { tab: 'navigation', label: 'Menu items', sub: 'Hide pages from the side menu, or reorder the bar' },
  { tab: 'navigation', label: 'Menu controls', sub: 'Reorder or hide the buttons at the foot of the menu' },
  // Playback
  { tab: 'playback', label: 'Audio output' },
  { tab: 'playback', label: 'Remember queue and now playing', sub: 'Restore your queue, current track and position on this device when you reopen. Playback stays paused.' },
  { tab: 'lyrics', label: 'Lyrics sync', sub: 'Offset lyrics timing' },
  { tab: 'playback', label: 'Crossfade' },
  // iOS-excluded like the row below (Safari ignores <audio>.volume).
  ...(IS_IOS ? [] : [{ tab: 'playback' as const, label: 'Smooth fade when pausing' }]),
  { tab: 'playback', label: 'Connect your devices', sub: 'See and control what your other devices play' },
  { tab: 'playback', label: 'Waveform seek bar', sub: 'Show the song as a waveform in the player bar' },
  { tab: 'playback', label: 'Comments on the seek bar', sub: 'Timed comments as avatars above the waveform' },
  { tab: 'playback', label: 'Comment pop-ups', sub: 'Show a timed comment as the song reaches it' },
  { tab: 'playback', label: 'Autoplay similar songs' },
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
  // Desktop: the lyric styles, WRLD's Edge light and the widgets' looks for WRLD's Widgets layout
  { tab: 'desktop', label: 'Light', sub: 'Snake, Lava, Fireflies, Lyrics Ticker, Fire, Snow… and how WRLD’s Edge light looks' },
  { tab: 'desktop', label: 'Light place', sub: 'Everywhere, bottom, top or corners' },
  { tab: 'desktop', label: 'Light animation', sub: 'Flow, still or music sync' },
  { tab: 'desktop', label: 'Sensitivity', sub: 'How the light follows the music' },
  { tab: 'desktop', label: 'Light thickness, glow and particles' },
  { tab: 'desktop', label: 'Light colors', sub: 'One or two colors, or the cover’s' },
  { tab: 'desktop', label: 'Lyric style', sub: 'JWA Lyrics (was Fisheye), Spread, Karaoke, Typewriter, Neon, Echo, Glitch, Cinema' },
  { tab: 'desktop', label: 'Lyric font', sub: 'A font for each lyric style' },
  { tab: 'desktop', label: 'Lens', sub: 'JWA Lyrics: bulging where the song is loud, never, or always' },
  { tab: 'desktop', label: 'Word effects', sub: 'JWA Lyrics: words that act out what they say' },
  { tab: 'desktop', label: 'Player widget', sub: 'Your queue as glass cards, on the desktop or in WRLD’s Widgets layout' },
  { tab: 'desktop', label: 'Mini player widget' },
  { tab: 'desktop', label: 'Playlist widget', sub: 'Queue, playlists or liked songs, on the desktop or in WRLD' },
  { tab: 'desktop', label: 'Clock widget', sub: 'Tall glass digits, on the desktop or in WRLD' },
  // App
  { tab: 'general', label: 'Sandbox', sub: 'Dock modals into a collapsible pill instead of a centered popup' },
  { tab: 'general', label: 'Developer options', sub: 'Shows a Developer tab with API server settings' },
  // Developer
  { tab: 'developer', label: 'API servers', sub: 'Main API and route rules', devOnly: true },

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
