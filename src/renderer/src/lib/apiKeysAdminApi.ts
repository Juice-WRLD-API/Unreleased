// Every account's API keys, for administrators (/accounts/admin/api-keys/): find a bot's key and let it skip
// rate limits (`unthrottled`) or turn a leaked key off. Administrators with two-factor only. The key itself is
// never returned. Backend docs/11-admin.md, "Admin: API keys".
import { routeUrl } from './apiServers'
import { authedRequest } from './apiClient'
import { getToken, type UserApiKey } from './userApi'

const ADMIN_URL = routeUrl('/accounts/admin/api-keys/')

export interface AdminApiKey extends UserApiKey {
  unthrottled: boolean
  user: { id: number; username: string }
}

export interface AdminApiKeyQuery {
  /** A key prefix (jwapi_1a2b), part of a key name, or an exact username. */
  q?: string
  unthrottledOnly?: boolean
  limit?: number
  offset?: number
}

export function getAdminApiKeys(query: AdminApiKeyQuery = {}, signal?: AbortSignal): Promise<{ count: number; keys: AdminApiKey[] }> {
  const params = new URLSearchParams()
  if (query.q?.trim()) params.set('q', query.q.trim())
  if (query.unthrottledOnly) params.set('unthrottled', '1')
  if (query.limit) params.set('limit', String(query.limit))
  if (query.offset) params.set('offset', String(query.offset))
  const qs = params.toString()
  return authedRequest(qs ? `${ADMIN_URL}?${qs}` : ADMIN_URL, { signal }, getToken())
}

/** `unthrottled` lets the key skip rate limits (sign-in, game answers, play counts, review queues and heavy jobs still hold). */
export function setAdminApiKey(id: string, patch: { unthrottled?: boolean; is_active?: boolean }): Promise<AdminApiKey> {
  return authedRequest(`${ADMIN_URL}${id}/`, { method: 'PATCH', body: JSON.stringify(patch) }, getToken())
}
