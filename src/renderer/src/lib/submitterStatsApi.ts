// How a submitter's earlier proposals went, shown on every review card
// (backend docs/10-editor-workflow.md "Submitter stats",
// accounts/submitter_stats.py). Trusted accounts and administrators only.
//
// Cards ask one id at a time through `useSubmitterStats`; the asks are pooled
// into one request per tick (up to 100 ids) and the answers kept for a minute,
// so a queue of 50 cards costs one round-trip.
import { useEffect, useState } from 'react'
import { routeUrl } from './apiServers'
import { getToken } from './userApi'
import { authedRequest } from './apiClient'

const URL_BASE = routeUrl('/accounts/admin/submitters/')
const MAX_IDS = 100
const TTL_MS = 60_000

export type TrustLevel = 'trusted' | 'high' | 'medium' | 'low' | 'new' | 'blocked'

export interface SubmitterCounts {
  approved: number
  rejected: number
  reversed: number
  pending: number
}

export interface SubmitterKindStats extends SubmitterCounts {
  kind: string
  label: string
  reviewed: number
  rate: number | null
}

export interface SubmitterStats extends SubmitterCounts {
  user_id: number
  username: string | null
  date_joined: string | null
  is_active: boolean
  is_trusted: boolean
  is_administrator: boolean
  proposals_blocked: boolean
  blocked_reason: string
  auto_approve: boolean
  reviewed: number
  total: number
  /** approved / reviewed; null when nothing was reviewed. */
  acceptance_rate: number | null
  recent: SubmitterCounts & { reviewed: number; rate: number | null; days: number }
  last_submitted_at: string | null
  by_kind: SubmitterKindStats[]
  trust: { score: number; level: TrustLevel; reasons: string[] }
}

/** Stats for up to 100 accounts, keyed by user id. Unknown ids are left out. */
export async function getSubmitterStats(ids: number[]): Promise<Record<number, SubmitterStats>> {
  const clean = [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))].slice(0, MAX_IDS)
  if (!clean.length) return {}
  const res = await authedRequest<{ results: Record<string, SubmitterStats> }>(
    `${URL_BASE}?ids=${clean.join(',')}`, { method: 'GET' }, getToken(),
  )
  const out: Record<number, SubmitterStats> = {}
  for (const [k, v] of Object.entries(res.results ?? {})) out[Number(k)] = v
  return out
}

type Entry = { at: number; stats: SubmitterStats | null }
const cache = new Map<number, Entry>()
const listeners = new Map<number, Set<() => void>>()
let queued = new Set<number>()
let flushing = false

function notify(id: number): void {
  listeners.get(id)?.forEach((fn) => fn())
}

function flush(): void {
  flushing = false
  const ids = [...queued]
  queued = new Set()
  for (let i = 0; i < ids.length; i += MAX_IDS) {
    const chunk = ids.slice(i, i + MAX_IDS)
    getSubmitterStats(chunk).then((rows) => {
      const now = Date.now()
      for (const id of chunk) {
        cache.set(id, { at: now, stats: rows[id] ?? null })
        notify(id)
      }
    }).catch(() => {
      // Shown as unavailable; asked again once the minute is up.
      const now = Date.now()
      for (const id of chunk) {
        if (!cache.has(id)) cache.set(id, { at: now, stats: null })
        notify(id)
      }
    })
  }
}

function request(id: number): void {
  if (queued.has(id)) return
  queued.add(id)
  if (!flushing) {
    flushing = true
    queueMicrotask(flush)
  }
}

/** Drop the cached stats for these accounts (after a review changes them) and refetch for mounted cards. */
export function refreshSubmitterStats(...ids: Array<number | null | undefined>): void {
  for (const id of ids) {
    if (!id) continue
    cache.delete(id)
    if (listeners.get(id)?.size) request(id)
  }
}

/** The submitter's stats: `undefined` while loading, `null` when unavailable. */
export function useSubmitterStats(id: number | null | undefined): SubmitterStats | null | undefined {
  const [, bump] = useState(0)
  useEffect(() => {
    if (!id) return
    const fn = (): void => bump((n) => n + 1)
    let set = listeners.get(id)
    if (!set) listeners.set(id, (set = new Set()))
    set.add(fn)
    const hit = cache.get(id)
    if (!hit || Date.now() - hit.at > TTL_MS) request(id)
    return () => { set!.delete(fn) }
  }, [id])
  if (!id) return null
  const hit = cache.get(id)
  return hit ? hit.stats : undefined
}
