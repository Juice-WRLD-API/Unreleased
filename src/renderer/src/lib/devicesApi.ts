// Playback across the account's own devices: what goes over the wire, and how
// a track from another device turns back into one this player has. The socket
// is devicesSocket.ts, the player side deviceSync.ts. Backend:
// juicewrld/playback_devices.py, docs/49-playback-devices.md.
import type { Track } from '../types'
import { authedRequest } from './apiClient'
import { routeUrl } from './apiServers'
import { buildImageUrl } from './juicewrldApi'
import { partyTrackKey, partyTrackNow, partyTrackOf } from './partyApi'
import type { PartyTrack } from './partyApi'
import { IS_ANDROID, IS_ELECTRON, IS_IOS } from './platform'
import { getToken } from './userApi'

// Server limits (juicewrld/playback_devices.py).
const MAX_QUEUE = 300
export const MAX_DEVICE_NAME = 40
// The server drops frames over 160,000 characters.
const QUEUE_CHARS = 140_000
// Songs before the current one that other devices can go back to.
const KEEP_BEFORE = 30

export interface PlaybackDevice {
  id: string
  name: string
  kind: 'desktop' | 'web' | 'phone' | 'tablet'
  /** False while its connection is down; it keeps its place for 20 seconds. */
  online: boolean
}

/** A track between one account's devices: what a party can share, plus their
 *  own donor files and files only one device has. */
export interface DeviceTrack extends Omit<PartyTrack, 'kind'> {
  kind: PartyTrack['kind'] | 'donor' | 'other'
  /** Donor file id, or the owning device's private name for an 'other'. */
  ref?: string
}

/** Part of a queue around the current song. */
export interface DeviceQueue {
  tracks: DeviceTrack[]
  index: number
  /** The device's own queue goes on past the end. */
  more: boolean
}

export interface DeviceState {
  track: DeviceTrack | null
  playing: boolean
  /** Seconds, at server time `at` (ms). */
  position: number
  duration: number
  speed: number
  volume: number | null
  shuffle: boolean
  repeat: 'none' | 'all' | 'one'
  /** The newest command this already reflects. */
  seen: number
  /** The current song's place in the last queue. */
  index?: number
  at: number
}

export interface DeviceCommand {
  skip?: 'next' | 'previous'
  playing?: boolean
  shuffle?: boolean
  repeat?: DeviceState['repeat']
  position?: number
  volume?: number
  play?: DeviceQueue & { radio?: { category: string; era: string; search: string; total: number } }
  upcoming?: DeviceQueue
}

export async function fetchDevicesTicket(): Promise<string> {
  const res = await authedRequest<{ ticket: string }>(routeUrl('/connect/ws-ticket/'), { method: 'POST' }, getToken())
  return res.ticket
}

export function devicesSocketUrl(): string {
  const url = new URL(routeUrl('/connect/'))
  const proto = url.protocol === 'https:' ? 'wss:' : 'ws:'
  // routeUrl gives …/juicewrld/connect/; the socket is …/juicewrld/ws/connect/.
  const prefix = url.pathname.replace(/\/connect\/$/, '')
  return `${proto}//${url.host}${prefix}/ws/connect/`
}

// ── this device ─────────────────────────────────────────────────────────────

const ID_KEY = 'connect:deviceId'
const NAME_KEY = 'connect:deviceName'

/** This copy of the player, for as long as it is open: each browser tab is a
 *  device of its own, and a reload is still the same one. */
export function deviceId(renew = false): string {
  let id = ''
  try { id = renew ? '' : sessionStorage.getItem(ID_KEY) ?? '' } catch {}
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
    const bytes = crypto.getRandomValues(new Uint8Array(12))
    id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
    try { sessionStorage.setItem(ID_KEY, id) } catch {}
  }
  return id
}

function deviceKind(): PlaybackDevice['kind'] {
  if (IS_ELECTRON) return 'desktop'
  const ua = navigator.userAgent ?? ''
  if ((IS_IOS && !/iPhone|iPod/i.test(ua)) || (IS_ANDROID && !/Mobile/i.test(ua))) return 'tablet'
  return IS_IOS || IS_ANDROID ? 'phone' : 'web'
}

export function defaultDeviceName(): string {
  const ua = navigator.userAgent ?? ''
  const kind = deviceKind()
  if (kind === 'phone') return IS_IOS ? 'iPhone' : 'Android phone'
  if (kind === 'tablet') return IS_IOS ? 'iPad' : 'Android tablet'
  const os = /Windows/i.test(ua) ? 'Windows' : /Mac/i.test(ua) ? 'Mac' : 'Linux'
  if (kind === 'desktop') return os === 'Mac' ? 'Mac' : `${os} PC`
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  return `${browser} on ${os}`
}

function tidyDeviceName(name: string): string {
  return name.split(/\s+/).join(' ').trim().slice(0, MAX_DEVICE_NAME)
}

export function deviceName(): string {
  let saved = ''
  try { saved = localStorage.getItem(NAME_KEY) ?? '' } catch {}
  return tidyDeviceName(saved) || defaultDeviceName()
}

/** Remember a name for this device; '' goes back to the default. */
export function saveDeviceName(name: string): string {
  const clean = tidyDeviceName(name)
  try {
    if (clean && clean !== defaultDeviceName()) localStorage.setItem(NAME_KEY, clean)
    else localStorage.removeItem(NAME_KEY)
  } catch {}
  return clean || defaultDeviceName()
}

/** What a connecting device says it is. */
export function thisDevice(): { id: string; name: string; kind: PlaybackDevice['kind'] } {
  return { id: deviceId(), name: deviceName(), kind: deviceKind() }
}

// ── tracks ──────────────────────────────────────────────────────────────────

const ELSEWHERE = 'elsewhere-'
const DONOR = 'donor-file-'

/** A file only another device has: shown here, not playable here. */
export function isElsewhereTrack(track: Pick<Track, 'id'> | null | undefined): boolean {
  return !!track && track.id.startsWith(ELSEWHERE)
}

// A local track's id holds its path. Other devices get this instead.
function privateRef(id: string): string {
  let a = 0x811c9dc5
  let b = 0x1000193
  for (let i = 0; i < id.length; i++) {
    const c = id.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193)
    b = Math.imul(b ^ c, 0x5bd1e995)
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`
}

const converted = new WeakMap<Track, DeviceTrack>()

/** A track as the account's other devices are told about it. */
export function deviceTrackOf(track: Track): DeviceTrack {
  const hit = converted.get(track)
  if (hit) return hit
  let out: DeviceTrack | null = partyTrackOf(track)
  if (!out) {
    const donor = track.id.startsWith(DONOR) ? track.id.slice(DONOR.length) : ''
    const usable = /^[A-Za-z0-9_-]{1,64}$/.test(donor)
    out = {
      kind: usable ? 'donor' : 'other',
      ref: usable ? donor : isElsewhereTrack(track) ? track.id.slice(ELSEWHERE.length) : privateRef(track.id),
      path: '',
      title: track.title,
      artist: track.artist,
      image: track.imageUrl && /^https?:/i.test(track.imageUrl) ? track.imageUrl : '',
      duration: track.duration > 0 ? track.duration : 0,
    }
  }
  converted.set(track, out)
  return out
}

export function deviceTrackKey(t: DeviceTrack): string {
  return t.kind === 'donor' || t.kind === 'other' ? `${t.kind}:${t.ref}` : partyTrackKey(t as PartyTrack)
}

export function queueKeyOf(tracks: readonly DeviceTrack[]): string {
  return tracks.map(deviceTrackKey).join('\n')
}

/** A Track for what another device sent, with no request. */
export function deviceTrackNow(t: DeviceTrack): Track {
  let track: Track
  if (t.kind === 'donor' || t.kind === 'other') {
    const url = t.kind === 'donor' ? `donor://${t.ref}` : ''
    const imageUrl = buildImageUrl(t.image)
    track = {
      id: `${t.kind === 'donor' ? DONOR : ELSEWHERE}${t.ref}`,
      path: url,
      streamUrl: url,
      ...(imageUrl ? { imageUrl } : {}),
      title: t.title,
      artist: t.artist,
      album: '',
      albumArtist: '',
      year: null,
      trackNumber: null,
      duration: t.duration,
      genre: '',
      hasAlbumArt: !!imageUrl,
    }
  } else {
    track = partyTrackNow(t as PartyTrack)
  }
  converted.set(track, t)
  return track
}

/** The stretch of a queue around `at` that fits in one frame. */
export function queueWindow(queue: readonly Track[], at: number): DeviceQueue & { start: number } {
  const start = Math.max(0, at - KEEP_BEFORE)
  const tracks: DeviceTrack[] = []
  let chars = 0
  let end = start
  for (; end < queue.length && tracks.length < MAX_QUEUE; end++) {
    const t = deviceTrackOf(queue[end])
    chars += JSON.stringify(t).length + 1
    if (chars > QUEUE_CHARS && end > at) break
    tracks.push(t)
  }
  return { tracks, index: tracks.length ? at - start : -1, more: end < queue.length, start }
}
