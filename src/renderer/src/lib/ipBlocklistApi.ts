// The API's IP blocklist (/accounts/admin/ip-blocklist/): addresses and networks that get 403 `ip_blocked` on every
// request and can't open websockets. Administrators with two-factor only. See backend docs/11-admin.md,
// "Admin: IP blocklist".
import { routeUrl } from './apiServers'
import { authedRequest } from './apiClient'
import { getToken } from './userApi'

const ADMIN_URL = routeUrl('/accounts/admin/ip-blocklist/')

export interface BlockedIp {
  id: number
  /** Normalised CIDR: an address comes back as /32 or /128. */
  network: string
  reason: string
  /** Null blocks until removed. */
  expires_at: string | null
  /** False once expires_at has passed; the entry stays listed until removed. */
  active: boolean
  added_by: string | null
  /** Added by a security flag rule, not an administrator. Missing on older servers. */
  auto?: boolean
  created_at: string
  updated_at: string
}

export interface BlockedIpInput {
  network?: string
  reason?: string
  expires_at?: string | null
}

export function getIpBlocklist(signal?: AbortSignal): Promise<{ entries: BlockedIp[]; your_ip: string }> {
  return authedRequest(ADMIN_URL, { signal }, getToken())
}

/** The server refuses networks wider than /16 (IPv4) or /32 (IPv6), loopback, its proxies and your own address. */
export function addIpBlock(input: BlockedIpInput & { network: string }): Promise<BlockedIp> {
  return authedRequest(ADMIN_URL, { method: 'POST', body: JSON.stringify(input) }, getToken())
}

export function updateIpBlock(id: number, input: BlockedIpInput): Promise<BlockedIp> {
  return authedRequest(`${ADMIN_URL}${id}/`, { method: 'PATCH', body: JSON.stringify(input) }, getToken())
}

export async function removeIpBlock(id: number): Promise<void> {
  await authedRequest(`${ADMIN_URL}${id}/`, { method: 'DELETE' }, getToken())
}

/** Every entry covering `ip`, expired ones included, and whether any of them blocks it now. */
export function checkIpBlock(ip: string): Promise<{ ip: string; blocked: boolean; entries: BlockedIp[] }> {
  return authedRequest(`${ADMIN_URL}check/?ip=${encodeURIComponent(ip)}`, {}, getToken())
}

// Traffic per address (/accounts/admin/ip-traffic/): requests, bytes sent, errors and blocked hits per hour, counted
// for every HTTP response including file downloads, kept 8 days. Backend docs/11-admin.md, "Admin: IP traffic".
const TRAFFIC_URL = routeUrl('/accounts/admin/ip-traffic/')

export type TrafficSort = 'requests' | 'bytes' | 'errors' | 'blocked'
export type TrafficGroup = 'ip' | 'network'

export interface TrafficPoint { hour: string; requests: number; bytes: number }

interface TrafficNumbers {
  requests: number
  /** What the responses declared; a download cut short counts in full. */
  bytes: number
  /** 4xx other than the blocklist's own 403s. */
  client_errors: number
  server_errors: number
  /** Requests refused by the blocklist. */
  blocked_hits: number
  /** The active blocklist entry covering this address (or the whole network), if any. */
  blocked_by: number | null
}

export interface TrafficRow extends TrafficNumbers {
  /** Set for `group=ip`. */
  ip?: string
  /** The /24 (IPv4) or /64 (IPv6) the address is in; the row's key for `group=network`. */
  network: string | null
  /** Last signed-in account seen from the address. */
  user?: string | null
  last_seen?: string | null
  last_request?: string | null
  user_agent?: string | null
  /** `group=network` only: addresses seen, and up to five of them, busiest first. */
  addresses?: number
  busiest?: string[]
}

export interface IpTraffic {
  hours: number
  sort: TrafficSort
  group: TrafficGroup
  since: string
  /** `memory` without Redis (one process only); `unavailable` when Redis failed. */
  store: 'redis' | 'memory' | 'unavailable'
  total: { requests: number; bytes: number; addresses: number }
  /** The whole API per hour, oldest first. */
  series: TrafficPoint[]
  rows: TrafficRow[]
  your_ip: string
}

export interface Ranked { key: string; count: number }

export interface IpTrafficAddress {
  ip: string
  network: string | null
  hours: number
  blocked_by: number | null
  requests: number
  bytes: number
  user: string | null
  last_seen: string | null
  last_request: string | null
  user_agent: string | null
  series: TrafficPoint[]
  /** From the request log, which leaves out file downloads and only reaches back as far as it holds. */
  log: { requests: number; truncated: boolean; paths: Ranked[]; statuses: Ranked[]; user_agents: Ranked[]; users: Ranked[] }
}

export function getIpTraffic(
  opts: { hours?: number; sort?: TrafficSort; group?: TrafficGroup; limit?: number } = {}, signal?: AbortSignal,
): Promise<IpTraffic> {
  const q = new URLSearchParams()
  if (opts.hours) q.set('hours', String(opts.hours))
  if (opts.sort) q.set('sort', opts.sort)
  if (opts.group) q.set('group', opts.group)
  if (opts.limit) q.set('limit', String(opts.limit))
  return authedRequest(`${TRAFFIC_URL}?${q}`, { signal }, getToken())
}

export function getIpTrafficAddress(ip: string, hours = 24, signal?: AbortSignal): Promise<IpTrafficAddress> {
  return authedRequest(`${TRAFFIC_URL}address/?ip=${encodeURIComponent(ip)}&hours=${hours}`, { signal }, getToken())
}

/** One request from the server's request log. `at` is when it was answered, `duration` is in ms. */
export interface LoggedRequest {
  at: string
  ip: string
  method: string | null
  path: string | null
  status: number | null
  duration: number | null
  user: string | null
  user_agent: string | null
}

export interface BlockedIpDetail {
  entry: BlockedIp
  blocked_at: string
  /** The security flag that caused the block. Null for a block made by hand, or once the flag is deleted (30 days). */
  flag: SecurityFlag | null
  /** Every address inside the block over the last `hours`; `addresses` has the busiest 20. */
  traffic: Omit<TrafficNumbers, 'blocked_by'> & {
    hours: number
    addresses_total: number
    addresses: (Omit<TrafficNumbers, 'blocked_by'> & Pick<IpTrafficAddress, 'ip' | 'user' | 'last_seen' | 'last_request' | 'user_agent'>)[]
  }
  /** The 24 hours before the block. `recent` has the newest 100 requests, newest first. */
  log: IpTrafficAddress['log'] & { recent: LoggedRequest[] }
}

export function getIpBlock(id: number, signal?: AbortSignal): Promise<BlockedIpDetail> {
  return authedRequest(`${ADMIN_URL}${id}/`, { signal }, getToken())
}

// Security flags (/accounts/admin/ip-flags/): traffic the server thinks is an attack, checked every 30 seconds over the
// last `window_minutes`. Backend docs/11-admin.md, "Admin: Security flags".
const FLAGS_URL = routeUrl('/accounts/admin/ip-flags/')

export type SecurityFlagStatus = 'open' | 'blocked' | 'dismissed'
export type SecuritySeverity = 'high' | 'medium' | 'low'

export interface SecurityFlag {
  id: number
  /** The rule that matched, e.g. `account_attack`; `label` and `about` are its wording. */
  kind: string
  label: string
  about: string
  severity: SecuritySeverity
  /** What `subject` is: an address (a /64 for IPv6), a username or an endpoint. */
  subject_type: 'ip' | 'account' | 'route'
  subject: string
  /** The most seen in one window. */
  count: number
  addresses: number
  /** All its addresses may be blocked at once. False when ordinary listeners can be among them. */
  blockable: boolean
  status: SecurityFlagStatus
  auto_blocked: boolean
  first_seen: string
  last_seen: string
  reviewed_by: string | null
  reviewed_at: string | null
  /** What `count` was counted over: 10 minutes, or a day for the slow rules. Missing on older servers, like the next two. */
  window_minutes?: number
  /** Whole neighbourhoods (/56) an automatic block took in, and the networks that led to it. */
  wider?: { network: string; places: string[] }[]
  /** When the account was signed out everywhere from this flag. */
  sessions_ended?: string | null
  /** Endpoint floods: the endpoint's normal count for a window. */
  usual: number | null
  paths: { path: string; count: number }[]
  /** Busiest first. Lists carry the first five; `getSecurityFlag` has them all. */
  places: { ip: string; count: number; blocked_by: number | null }[]
  places_total: number
}

export interface SecurityFlagSettings {
  /** Rules that block on their own. */
  auto_block: string[]
  /** How long those blocks last. */
  block_hours: number
  window_minutes: number
  /** What automatic blocking may do beyond a rule's own block. Missing on older servers. */
  options?: { id: string; label: string; about: string; on: boolean }[]
  rules: {
    kind: string
    label: string
    about: string
    severity: SecuritySeverity
    subject_type: SecurityFlag['subject_type']
    blockable: boolean
    count: number
    addresses: number | null
    window_minutes?: number
  }[]
}

export interface SecurityFlagList {
  flags: SecurityFlag[]
  total: number
  open: number
  settings: SecurityFlagSettings
  checked_at: string | null
}

export interface SecurityFlagReview {
  /** `end_sessions` signs the flag's account out everywhere and leaves the flag open. */
  action: 'block' | 'dismiss' | 'reopen' | 'end_sessions'
  /** Null blocks until removed; left out uses the settings' block_hours. */
  hours?: number | null
  /** Some of the flag's own addresses. Required unless it is `blockable`. */
  addresses?: string[]
}

export function getSecurityFlags(
  opts: { status?: SecurityFlagStatus | 'all'; limit?: number } = {}, signal?: AbortSignal,
): Promise<SecurityFlagList> {
  const q = new URLSearchParams({ status: opts.status ?? 'open' })
  if (opts.limit) q.set('limit', String(opts.limit))
  return authedRequest(`${FLAGS_URL}?${q}`, { signal }, getToken())
}

/** How many flags are open, for the admin menu's badge. */
export function getSecurityFlagCount(): Promise<{ open: number }> {
  return authedRequest(`${FLAGS_URL}?counts=1`, {}, getToken())
}

export function getSecurityFlag(id: number): Promise<SecurityFlag> {
  return authedRequest(`${FLAGS_URL}${id}/`, {}, getToken())
}

/** `skipped` says why an address was left alone (an administrator is on it, already blocked…). */
export function reviewSecurityFlag(
  id: number, review: SecurityFlagReview,
): Promise<{ flag: SecurityFlag; blocked: string[]; skipped: { place: string; why: string }[]; sessions?: number }> {
  return authedRequest(`${FLAGS_URL}${id}/review/`, { method: 'POST', body: JSON.stringify(review) }, getToken())
}

export function updateSecurityFlagSettings(
  change: Partial<Pick<SecurityFlagSettings, 'auto_block' | 'block_hours'>> & { options?: string[] },
): Promise<SecurityFlagSettings> {
  return authedRequest(`${FLAGS_URL}settings/`, { method: 'PATCH', body: JSON.stringify(change) }, getToken())
}

/** "10 minutes" or "24 hours". */
export const windowText = (minutes = 10): string => (minutes >= 120 ? `${Math.round(minutes / 60)} hours` : `${minutes} minutes`)

/** Windows the tab and the terminal offer, in hours. */
export const TRAFFIC_WINDOWS: { label: string; hours: number }[] = [
  { label: '1 hour', hours: 1 },
  { label: '24 hours', hours: 24 },
  { label: '7 days', hours: 24 * 7 },
]

/** Durations the tab and the terminal offer, in hours; null never expires. */
export const BLOCK_DURATIONS: { label: string; hours: number | null }[] = [
  { label: '1 hour', hours: 1 },
  { label: '24 hours', hours: 24 },
  { label: '7 days', hours: 24 * 7 },
  { label: '30 days', hours: 24 * 30 },
  { label: 'Never', hours: null },
]

export const expiryIn = (hours: number | null): string | null =>
  hours === null ? null : new Date(Date.now() + hours * 3600_000).toISOString()
