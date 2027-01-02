// Per-route metadata for the web build.
//
// The site is a client-rendered SPA, so every route ships the same index.html:
// without this every page in Google looks identical, and the site-wide title
// and description in index.html are the only thing a crawler ever records.
// applySeo() rewrites title / description / canonical / robots / og+twitter
// after each navigation - Googlebot renders JS and reads the post-render head,
// so per-route titles do land.
//
// Deliberately not indexable: per-user views (liked, stats, library,
// playlists), authoring surfaces (editor, contributor, admin), share links,
// the OAuth callback, and anything still dark (news). Those also get a
// Disallow in public/robots.txt.

import { ViewType } from '../types'

const ORIGIN = 'https://player.juicewrldapi.com'
const SITE = 'unreleased'

const DEFAULT_DESCRIPTION =
  "Stream Juice WRLD's full catalog - every released and unreleased song - free in your browser. Search by era, producer or engineer, build playlists, listen to 999 FM radio, and read synced lyrics."

type SeoEntry = {
  /** Canonical path for the view. Omitted for views with no stable URL. */
  path?: string
  /** Rendered as "<title> · unreleased" unless it already names the site. */
  title: string
  description: string
  noindex?: boolean
}

const ROUTES: Record<ViewType, SeoEntry> = {
  // Android-only on-device library - never served as a web page.
  library: { path: '/library', title: 'Library', description: DEFAULT_DESCRIPTION, noindex: true },
  'api-tracker': {
    // Canonical on the root, not /discography: the two render the same view and
    // the root is what people link to. /discography (and the old /tracker) consolidate into it.
    path: '/',
    title: 'unreleased - Juice WRLD music player',
    description: DEFAULT_DESCRIPTION,
  },
  'api-files': {
    path: '/files',
    title: 'Files',
    description:
      'Browse the Juice WRLD API filesystem folder by folder - stream any track in place or download the original file.',
  },
  wrld: {
    path: '/wrld',
    title: '999 FM - live Juice WRLD radio',
    description:
      'A 24/7 Juice WRLD radio station. See what everyone is listening to in real time, vote to skip, suggest the next song, and preview the upcoming queue.',
  },
  heardle: {
    path: '/heardle',
    title: 'Heardle - the daily Juice WRLD song game',
    description:
      'Guess the Juice WRLD song from its opening second. A new track every day, drawn from the released and unreleased catalog.',
  },
  wordle: {
    path: '/wordle',
    title: 'Wordle - the daily Juice WRLD song title game',
    description:
      'Guess the Juice WRLD song title letter by letter. A new title every day, and every guess is a real track from the released and unreleased catalog.',
  },
  games: {
    path: '/games',
    title: 'Games - Juice WRLD song games',
    description:
      'Daily Juice WRLD games: Heardle, Wordle, HiLo, Leaked First, Beat Credit and Buy-In, plus 1v1 matches against other fans.',
  },
  hilo: {
    path: '/hilo',
    title: 'HiLo - which Juice WRLD song has more plays?',
    description:
      'Two Juice WRLD songs, one question: which has been played more? Keep your streak going in the daily round or play unlimited.',
  },
  leakedfirst: {
    path: '/leaked-first',
    title: 'Leaked First - which Juice WRLD leak surfaced first?',
    description:
      'Pick which of two Juice WRLD leaks surfaced first. The dates get closer the longer your streak runs.',
  },
  beatcredit: {
    path: '/beat-credit',
    title: 'Beat Credit - who produced this Juice WRLD song?',
    description:
      'A Juice WRLD song and four producers. Pick who made the beat, round after round.',
  },
  buyin: {
    path: '/buy-in',
    title: 'Buy-In - guess the Juice WRLD group buy goal',
    description:
      'Guess the listed goal of finished Juice WRLD group buys. The closer your guess, the more points you score.',
  },
  studio: {
    path: '/studio',
    title: 'Studio - mix Juice WRLD studio sessions',
    description:
      'Open a Juice WRLD studio session, line the vocal takes up over the beat, add effects and post your own version of the song.',
  },
  tierlist: {
    path: '/tierlist',
    title: 'Tier List - rank Juice WRLD songs',
    description:
      'Build a tier list of Juice WRLD songs, released and unreleased. Drag tracks into S through D tiers and save your ranking.',
  },
  docs: {
    path: '/docs',
    title: 'Docs',
    description:
      'How to use the unreleased player: search and filters, playlists, the equalizer, offline downloads, Last.fm scrobbling, and keyboard shortcuts.',
  },
  statistics: {
    path: '/statistics',
    title: 'Catalogue statistics',
    description:
      'How big the Juice WRLD catalog is: total songs, the split across released, unreleased, unsurfaced and recording sessions, and a per-era breakdown.',
  },
  download: {
    path: '/download',
    title: 'Download the desktop app',
    description:
      'Get unreleased for Windows, macOS and Linux - local file playback, offline downloads, Discord Rich Presence, global hotkeys, and pop-out windows.',
  },
  thanks: {
    path: '/thank-you',
    title: 'Thank you',
    description: 'Thank you to everyone who has donated to help keep unreleased running.',
  },
  status: {
    path: '/status',
    title: 'Service status',
    description: 'Is juicewrldapi.com up? Live status of the API, catalogue, files, streaming and 999 FM.',
  },
  lore: {
    path: '/lore',
    title: 'Juice Lore',
    description: "Juice WRLD's life and music, from Chicago and SoundCloud to his albums, his death and the music released since, with a source for every fact and a dated chronology.",
  },
  socials: {
    path: '/socials',
    title: 'Official socials',
    description: "Juice WRLD's official accounts, run by his estate, and the Live Free 999 foundation's, with follower counts and the newest posts.",
  },
  terms: {
    path: '/terms',
    title: 'Terms of Service',
    description: 'The terms for using unreleased, the Juice WRLD music player: acceptable use, accounts, copyright complaints and liability.',
  },
  privacy: {
    path: '/privacy',
    title: 'Privacy Policy',
    description: 'What unreleased stores on your device and on your account, what it sends to the Juice WRLD API, and how to delete your account.',
  },
  people: {
    path: '/people',
    title: 'People',
    description: 'Everyone credited on Juice WRLD songs: producers, engineers, featured artists, leakers and cover artists, with their songs by era.',
  },
  collabs: {
    path: '/collaborations',
    title: 'Collaborations',
    description: 'Every artist billed with Juice WRLD, ranked by songs together, with released counts and their best-known songs.',
  },
  'community-works': {
    path: '/community-works',
    title: 'Community works',
    description: 'Juice WRLD session edits, remixes and edits from the archive and from fans, each linked to the song it comes from.',
  },
  'catalogue-stats': {
    path: '/stats/catalogue',
    title: 'Catalogue stats',
    description: 'The Juice WRLD catalogue in numbers: songs by era and status, leaks and recordings per year, versions, top producers and engineers.',
  },
  'song-web': {
    path: '/web',
    title: 'Song web',
    description: 'A map of every Juice WRLD song, grouped by era and linked to songs that share a producer, album, key or tempo.',
  },
  grails: {
    path: '/grails',
    title: 'Grails',
    description: 'The unsurfaced Juice WRLD songs fans want most, ranked by how many people are waiting on each.',
  },
  covers: {
    path: '/covers',
    title: 'Covers',
    description: 'Juice WRLD cover art from the archive, fan-made and official, by song and by artist. Download any cover or use it as a song\'s cover.',
  },
  snippets: {
    path: '/snippets',
    title: 'Snippets',
    description: 'Juice WRLD snippets: short previews of songs from Instagram, lives and the studio, linked to the songs they are from.',
  },
  footage: {
    path: '/snippets/footage',
    title: 'Footage',
    description: 'Juice WRLD footage: freestyles, Instagram lives, studio sessions, interviews and official videos.',
  },

  // Personal or unstable surfaces: crawlable in principle, worthless in an
  // index, and in several cases they render empty for a signed-out crawler.
  home: { path: '/home', title: 'Home', description: 'Your playlists, games and listening stats.', noindex: true },
  liked: { path: '/liked', title: 'Liked songs', description: 'Your liked Juice WRLD songs.', noindex: true },
  playlists: { path: '/playlists', title: 'Playlists', description: 'Your playlists and folders.', noindex: true },
  stats: { path: '/wrapped', title: 'Your Wrapped', description: 'Your listening: top songs, eras, habits and your listening DNA.', noindex: true },
  charts: {
    path: '/charts',
    title: 'Charts',
    description: 'The most played Juice WRLD songs this week, this month and all time, with top albums, producers, best rated and Last.fm counts.',
  },
  settings: { path: '/settings', title: 'Settings', description: 'App settings and preferences.', noindex: true },
  editor: { path: '/editor', title: 'Editor', description: 'Catalogue editing tools.', noindex: true },
  contributor: { path: '/contributor', title: 'Contributor', description: 'Contributor tools.', noindex: true },
  admin: { path: '/admin', title: 'Admin', description: 'Administration.', noindex: true },
  groupbuys: {
    path: '/groupbuys',
    title: 'Group buys',
    description: 'A history of Juice WRLD fan group buys: listed goals, dates, how each ended and whether the original file surfaced.',
  },
  community: {
    path: '/contribute',
    title: 'Contribute',
    description: 'Help fix the Juice WRLD archive: edits waiting for review, recent changes, songs with missing info and top contributors.',
  },
  albums: { path: '/albums', title: 'Albums', description: "Juice WRLD's albums, EPs and mixtapes." },
  'albums-admin': { title: 'Albums', description: 'Album administration.', noindex: true },
  'editor-profile': { title: 'My proposals', description: 'Your proposals, and the review queues for trusted accounts.', noindex: true },
  'contributor-profile': { title: 'My proposals', description: 'Your proposals, and the review queues for trusted accounts.', noindex: true },
  // Flip noindex off with NEWS_ENABLED when the /news backend ships.
  news: { path: '/news', title: 'News', description: 'Juice WRLD news and announcements.', noindex: true },
  'shared-playlist': { title: 'Shared playlist', description: 'A playlist shared from unreleased.', noindex: true },
  track: { title: 'Track', description: 'A Juice WRLD song on unreleased.', noindex: true },
  'public-profile': { title: 'Profile', description: 'A public unreleased.gg user profile.', noindex: true },
  chat: { path: '/chat', title: 'Staff chat', description: 'Staff-only chat.', noindex: true },
  terminal: { path: '/terminal', title: 'Terminal', description: 'Administrator console.', noindex: true },
  'not-found': { title: 'Page not found', description: 'This page does not exist.', noindex: true },
}

function setMeta(selector: string, attr: 'name' | 'property', key: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(selector)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

function setLink(rel: string, href: string): void {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`)
  if (!el) {
    el = document.createElement('link')
    el.rel = rel
    document.head.appendChild(el)
  }
  el.href = href
}

/**
 * Rewrite the document head for `view`. Safe to call on every navigation -
 * it only ever mutates tags it owns.
 */
export function applySeo(view: ViewType): void {
  if (typeof document === 'undefined') return

  // `/` renders Home for desktop and installed apps (see getViewFromPath in
  // App.tsx), but it stays the catalog's canonical, indexable URL - a
  // dashboard's noindex must never land on the site root.
  const atRoot = typeof window !== 'undefined' && window.location.pathname === '/'
  const entry = (atRoot ? ROUTES['api-tracker'] : ROUTES[view]) ?? ROUTES['not-found']
  const title = entry.title.includes(SITE) ? entry.title : `${entry.title} · ${SITE}`
  // Views without a canonical path (share links) keep their own URL, minus any
  // query string - ?q= searches and OAuth params must never become canonicals.
  const canonical = ORIGIN + (entry.path ?? window.location.pathname)

  document.title = title
  setMeta('meta[name="description"]', 'name', 'description', entry.description)
  setMeta(
    'meta[name="robots"]',
    'name',
    'robots',
    entry.noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large, max-snippet:-1'
  )
  setLink('canonical', canonical)

  setMeta('meta[property="og:title"]', 'property', 'og:title', title)
  setMeta('meta[property="og:description"]', 'property', 'og:description', entry.description)
  setMeta('meta[property="og:url"]', 'property', 'og:url', canonical)
  setMeta('meta[name="twitter:title"]', 'name', 'twitter:title', title)
  setMeta('meta[name="twitter:description"]', 'name', 'twitter:description', entry.description)
}
