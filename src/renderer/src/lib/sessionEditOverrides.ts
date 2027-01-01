import { ls } from './persist'

// Which file plays for a session song, where the user picked it themselves.
// Kept on the device and sent with the account's settings (`session_links`), so a link
// made on the computer plays on the phone too.

export interface SessionEditOverride {
  path: string
  duration: string | null
  /** The comp the file lives in, when it was picked from another one than
   *  the override is filed under. Absent on older overrides. */
  channel?: string
}

/** As kept: when it was made, and an empty path for a link taken off, so another device doesn't bring it back. */
interface KeptLink extends SessionEditOverride { at?: number }

type LinksByChannel = Record<string, Record<number, KeptLink>>

/** One link as it travels: filed under, song, path, the file's comp, duration, when. */
export type SessionLinkRow = [string, number, string, string | null, string | null, number]

const KEY = 'sessionEditOverrides'
// The account's whole settings have to stay under the server's 50,000 characters, or none of them save.
const MAX_SENT_CHARS = 15_000

let _links: LinksByChannel = ls.get<LinksByChannel>(KEY) ?? {}

/** The newer of each link. Where neither says when it was made, `mine` stays. */
function merged(mine: LinksByChannel, theirs: LinksByChannel): LinksByChannel {
  const out: LinksByChannel = { ...mine }
  for (const [channel, links] of Object.entries(theirs)) {
    const forChannel = { ...out[channel] }
    for (const [id, link] of Object.entries(links ?? {})) {
      const have = forChannel[Number(id)]
      if (!have || (link.at ?? 0) > (have.at ?? 0)) forChannel[Number(id)] = link
    }
    out[channel] = forChannel
  }
  return out
}

// Another window or tab made a link: without this its next one would be saved over ours, or ours over it.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === `unreleased:${KEY}`) _links = merged(_links, ls.get<LinksByChannel>(KEY) ?? {})
  })
}

function save(next: LinksByChannel): void {
  _links = next
  ls.set(KEY, next)
}

/** The file linked to a song. A link belongs to the comp that was on when it was made, and the
 *  newest one made in another comp stands in where this comp has none: switching comps used to
 *  look like the link was lost. */
export function peekSessionEditOverride(songId: number, channel: string): SessionEditOverride | undefined {
  const own = _links[channel]?.[songId]
  if (own?.path) return { path: own.path, duration: own.duration, channel: own.channel ?? channel }
  let best: KeptLink | undefined
  let filed = ''
  for (const other in _links) {
    const link = _links[other]?.[songId]
    if (link?.path && (!best || (link.at ?? 0) > (best.at ?? 0))) { best = link; filed = other }
  }
  return best && { path: best.path, duration: best.duration, channel: best.channel ?? filed }
}

/** The song a user linked this file to, in any comp - the reverse of
 *  peekSessionEditOverride, for crediting a play of the file itself. */
export function sessionEditOverrideSongForPath(path: string): number | null {
  if (!path) return null
  for (const forChannel of Object.values(_links)) {
    for (const [songId, link] of Object.entries(forChannel ?? {})) {
      if (link?.path === path) return Number(songId)
    }
  }
  return null
}

/** Links a file, or takes the song's link off in every comp. The caller sends it to the account
 *  (`_scheduleProfilePush(['userSettings'])`). */
export function setSessionEditOverride(songId: number, channel: string, override: SessionEditOverride | null): void {
  const next = merged(_links, ls.get<LinksByChannel>(KEY) ?? {})
  const at = Date.now()
  if (override) {
    next[channel] = { ...next[channel], [songId]: { ...override, at } }
  } else {
    for (const c of Object.keys(next)) {
      if (next[c]?.[songId]?.path) next[c] = { ...next[c], [songId]: { path: '', duration: null, at } }
    }
  }
  save(next)
}

/** The links as they go up with the account's settings, newest first, as many as there's room for. */
export function sessionLinkRows(): SessionLinkRow[] {
  const rows: SessionLinkRow[] = []
  for (const [filed, links] of Object.entries(_links)) {
    for (const [id, l] of Object.entries(links ?? {})) {
      if (l) rows.push([filed, Number(id), l.path, l.channel ?? null, l.duration ?? null, l.at ?? 0])
    }
  }
  rows.sort((a, b) => b[5] - a[5] || a[1] - b[1] || (a[0] < b[0] ? -1 : 1))
  let room = MAX_SENT_CHARS
  const cut = rows.findIndex((row) => (room -= JSON.stringify(row).length + 2) < 0)
  return cut < 0 ? rows : rows.slice(0, cut)
}

/** Takes in the links another device sent. */
export function mergeSessionLinkRows(rows: unknown): void {
  if (!Array.isArray(rows) || !rows.length) return
  const theirs: LinksByChannel = {}
  for (const row of rows as SessionLinkRow[]) {
    if (!Array.isArray(row)) continue
    const [filed, id, path, channel, duration, at] = row
    if (typeof filed !== 'string' || typeof id !== 'number' || typeof path !== 'string') continue
    const link: KeptLink = { path, duration: duration ?? null, at: Number(at) || 0 }
    if (typeof channel === 'string') link.channel = channel
    ;(theirs[filed] ??= {})[id] = link
  }
  save(merged(merged(_links, ls.get<LinksByChannel>(KEY) ?? {}), theirs))
}
