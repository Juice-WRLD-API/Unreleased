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
