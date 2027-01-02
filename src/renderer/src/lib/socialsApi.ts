// The official accounts (Juice WRLD's, run by his estate, and the Live Free
// 999 foundation's), their follower counts and newest posts (backend
// docs/37-lore-and-socials.md). Counts are only what the platform shows
// publicly, with the time they were read; never show one without it.
import { routeUrl } from './apiServers'
import { apiRequest, authedRequest, authHeaders } from './apiClient'
import { getToken } from './userApi'
import { dayText } from './dateText'

export type SocialPlatform = 'youtube' | 'instagram' | 'x' | 'tiktok' | 'soundcloud' | 'spotify' | 'apple_music' | 'facebook' | 'website'
export type SocialGroup = 'artist' | 'foundation'

export interface SocialAccount {
  id: number
  platform: SocialPlatform
  group: SocialGroup
  handle: string
  url: string
  label: string
  followers: number | null
  followers_at: string | null
  followers_source: '' | 'api' | 'page' | 'manual'
  /** The platform rounds it ("14.1M"): say "about". */
  followers_approx: boolean
  sort: number
  /** Administrators only. */
  active?: boolean
  feed_id?: string
  refreshed_at?: string | null
  refresh_error?: string
}

export interface SocialPost {
  id: number
  account: number
  platform: SocialPlatform
  url: string
  title: string
  posted_at: string
  thumbnail: string
}

export interface SocialsPage {
  accounts: SocialAccount[]
  posts: SocialPost[]
}

export const PLATFORM_LABELS: Record<SocialPlatform, string> = {
  youtube: 'YouTube',
  instagram: 'Instagram',
  x: 'X',
  tiktok: 'TikTok',
  soundcloud: 'SoundCloud',
  spotify: 'Spotify',
  apple_music: 'Apple Music',
  facebook: 'Facebook',
  website: 'Website',
}

/** What the platform calls the people who follow. */
export const FOLLOWER_WORD: Record<SocialPlatform, string> = {
  youtube: 'subscribers',
  instagram: 'followers',
  x: 'followers',
  tiktok: 'followers',
  soundcloud: 'followers',
  spotify: 'followers',
  apple_music: 'followers',
  facebook: 'followers',
  website: 'followers',
}

const SOCIALS_URL = routeUrl('/socials/')
const accountUrl = (id: number): string => routeUrl(`/socials/accounts/${id}/`)

/** The accounts and the 40 newest posts. Signed-in administrators also get
 *  inactive accounts and each account's last refresh error. */
export async function getSocials(platform?: SocialPlatform, signal?: AbortSignal): Promise<SocialsPage> {
  const url = platform ? `${SOCIALS_URL}?platform=${encodeURIComponent(platform)}` : SOCIALS_URL
  return apiRequest<SocialsPage>(url, { signal, headers: authHeaders(getToken()), cacheKey: url })
}

export interface SocialAccountPatch {
  label?: string
  handle?: string
  url?: string
  feed_id?: string
  sort?: number
  active?: boolean
  group?: SocialGroup
  /** A count entered by hand; null clears it. */
  followers?: number | null
  /** ISO time the count was read; defaults to now. */
  followers_at?: string
  followers_approx?: boolean
}

/** Administrators: fix an account or enter a follower count by hand. */
export async function updateSocialAccount(id: number, patch: SocialAccountPatch): Promise<SocialAccount> {
  return authedRequest<SocialAccount>(accountUrl(id), { method: 'PATCH', body: JSON.stringify(patch) }, getToken())
}

/** Administrators: read every feed and count now. */
export async function refreshSocials(): Promise<{ posts_read: number; log: string[]; accounts: SocialAccount[] }> {
  return authedRequest(routeUrl('/socials/refresh/'), { method: 'POST' }, getToken())
}

/** "14.1M", "3,851,240". Exact counts stay exact. */
export function formatFollowerCount(n: number, approx: boolean): string {
  if (!approx) return n.toLocaleString()
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 100_000_000 ? 0 : 1).replace(/\.0$/, '')}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1).replace(/\.0$/, '')}K`
  return n.toLocaleString()
}

/** "3 hours ago", for when a count was read. */
export function socialAgoText(iso: string | null, now = Date.now()): string {
  if (!iso) return ''
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'just now'
  const unit = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'} ago`
  if (s < 3600) return unit(Math.floor(s / 60), 'minute')
  if (s < 86400) return unit(Math.floor(s / 3600), 'hour')
  if (s < 86400 * 60) return unit(Math.floor(s / 86400), 'day')
  return dayText(iso)
}

/** "subscribers, as YouTube shows them, updated 2 hours ago", to go beside
 *  the count. '' when no count is known. */
export function followersNote(a: SocialAccount, now = Date.now()): string {
  if (a.followers == null) return ''
  const word = a.followers === 1 ? FOLLOWER_WORD[a.platform].replace(/s$/, '') : FOLLOWER_WORD[a.platform]
  const where = a.followers_source === 'manual' ? 'entered by an administrator' : `as ${PLATFORM_LABELS[a.platform]} shows them`
  const ago = socialAgoText(a.followers_at, now)
  return `${word}, ${where}${ago ? `, updated ${ago}` : ''}`
}

/** "About 14.1M subscribers, as YouTube shows them, updated 2 hours ago", or
 *  '' when no count is known. */
export function followersSentence(a: SocialAccount, now = Date.now()): string {
  if (a.followers == null) return ''
  return `${a.followers_approx ? 'About ' : ''}${formatFollowerCount(a.followers, a.followers_approx)} ${followersNote(a, now)}`
}
