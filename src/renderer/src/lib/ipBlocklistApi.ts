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
