// Listening parties: what goes over the wire and how a party track turns back
// into something this player can play. The socket itself is partySocket.ts,
// the playback follow/broadcast is partySync.ts. Backend: juicewrld/parties.py,
// docs/25-listening-parties.md.
import type { Track } from '../types'
import { authedRequest } from './apiClient'
import { routeUrl } from './apiServers'
import { apiFileIdToRef, apiFilePathToTrack, buildImageUrl, buildStreamUrl, getSongById, overrideCoverUrl, songToTrack } from './juicewrldApi'
import { shareOrigin } from './platform'
import { sessionEditPlaceholder } from './sessionEditLinksMirror'
import { peekSongPref } from './songPrefs'
import { getToken } from './userApi'

// Server limits (juicewrld/parties.py).
export const PARTY_MAX_TEXT = 300
export const PARTY_MAX_MEMBERS = 50
export const PARTY_CODE_LENGTH = 6
export const PARTY_MAX_QUEUE = 200
// The server drops queue frames over 160,000 characters.
const QUEUE_CHARS = 150_000
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export interface PartyMember {
  id: number
  name: string
  avatar: string
  /** Their socket dropped; they keep their place for a minute. */
  away: boolean
}

/** What is playing, as every member can play it. */
export interface PartyTrack {
  kind: 'song' | 'file'
  /** Internal song id (kind 'song'). */
  song_id?: number
  /** The file the controller streams; '' for a song means its own file. */
  path: string
  channel?: string
  title: string
  artist: string
  image: string
  duration: number
}

/** The host's equalizer, which members hear the party through (lib/partyEq.ts).
 *  `fx` is the player's AudioFx; read it through sanitizeFx. */
export interface PartySound {
  enabled: boolean
  gains: number[]
  boost: number
  fx: Record<string, number | boolean>
}

export interface PartyState {
  track: PartyTrack | null
  playing: boolean
  /** Seconds, at server time `at` (ms). */
  position: number
  /** The host's EQ; missing from older servers and clients. */
  eq?: PartySound | null
  at: number
  /** User id of whoever sent it. */
  by: number
}

/** What plays after the party's current song. */
export interface PartyQueue {
  tracks: PartyTrack[]
  /** The sender's own queue goes on past this list. */
  more: boolean
  at: number
  by: number
}

export interface PartyMessage {
  id: number
  user_id: number
  name: string
  text: string
  at: number
}

export interface PartySnapshot {
  code: string
  host_id: number
  members: PartyMember[]
  everyone_controls: boolean
  locked: boolean
  state: PartyState | null
  /** Missing from older servers. */
  queue?: PartyQueue | null
  messages: PartyMessage[]
  created_at: number
}

export interface PartyIdentity {
  id: number
  name: string
  avatar: string
}

export async function fetchPartyTicket(): Promise<string> {
  const res = await authedRequest<{ ticket: string }>(routeUrl('/party/ws-ticket/'), { method: 'POST' }, getToken())
  return res.ticket
}

export function partySocketUrl(): string {
  const url = new URL(routeUrl('/party/'))
  const proto = url.protocol === 'https:' ? 'wss:' : 'ws:'
  // routeUrl gives …/juicewrld/party/; the socket is …/juicewrld/ws/party/.
  const prefix = url.pathname.replace(/\/party\/$/, '')
  return `${proto}//${url.host}${prefix}/ws/party/`
}

/** Upper-case, without spaces or dashes; '' unless it is a well-formed code. */
export function normalizePartyCode(value: string): string {
  const code = value.replace(/[\s-]/g, '').toUpperCase()
  if (code.length !== PARTY_CODE_LENGTH) return ''
  for (const ch of code) if (!CODE_ALPHABET.includes(ch)) return ''
  return code
}

/** The code out of an invite link (…/party/ABC123) or a pasted code. */
export function partyCodeFrom(text: string): string {
  const match = /\/party\/([A-Za-z0-9-]{6,8})/.exec(text)
  return normalizePartyCode(match ? match[1] : text.trim())
}

export function partyInviteUrl(code: string): string {
  return `${shareOrigin()}/party/${code}`
}

const INVITE_KEY = 'party:invite'

/** An invite opened signed out, kept for this tab so Discord sign-in (a full
 *  page redirect) can come back to it. */
export function rememberPartyInvite(code: string): void {
  try { sessionStorage.setItem(INVITE_KEY, code) } catch {}
}

/** The kept invite code ('' when there is none), forgetting it. */
export function takePartyInvite(): string {
  try {
    const code = normalizePartyCode(sessionStorage.getItem(INVITE_KEY) ?? '')
    sessionStorage.removeItem(INVITE_KEY)
    return code
  } catch {
    return ''
  }
}

/** "ABC123" as "ABC 123", easier to read out. */
export function formatPartyCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code
}

function channelOf(streamUrl: string | undefined): string | undefined {
  if (!streamUrl || !/^https?:/i.test(streamUrl)) return undefined
  try {
    return new URL(streamUrl).searchParams.get('channel') || undefined
  } catch {
    return undefined
  }
}

function shareableImage(url: string | undefined): string {
  return url && (/^https?:\/\//i.test(url) || (url.startsWith('/') && !url.startsWith('//'))) ? url : ''
}

/** The party form of a track, or null when others can't play it (local or
 *  donor files, a session edit that hasn't resolved). */
export function partyTrackOf(track: Track | null | undefined, duration?: number): PartyTrack | null {
  if (!track) return null
  const common = {
    title: track.apiTitle || track.title,
    artist: track.artist,
    image: shareableImage(track.apiImageUrl || track.imageUrl),
    // The listed length first: the audio's can lag a track change.
    duration: track.duration > 0 ? track.duration : duration && Number.isFinite(duration) ? duration : 0,
  }
  const song = /^jw-(\d+)$/.exec(track.id)
  if (song) {
    // Only a file streamed from the API can be shared by path; anything else
    // (a placeholder for an edit still loading) falls back to the song's own.
    const fromApi = !!track.streamUrl && /^https?:/i.test(track.streamUrl) && !!track.path
    return {
      kind: 'song',
      song_id: Number(song[1]),
      path: fromApi ? track.path : '',
      channel: fromApi ? channelOf(track.streamUrl) : undefined,
      ...common,
    }
  }
  const file = apiFileIdToRef(track.id)
  if (file) return { kind: 'file', path: file.path, channel: file.channel, ...common }
  return null
}

/** Same song and file, so a member already playing it needn't reload. */
export function samePartyTrack(a: PartyTrack | null | undefined, b: PartyTrack | null | undefined): boolean {
  if (!a || !b) return !a && !b
  if (a.kind !== b.kind) return false
  if (a.kind === 'song') return a.song_id === b.song_id && (!a.path || !b.path || (a.path === b.path && (a.channel ?? '') === (b.channel ?? '')))
  return a.path === b.path && (a.channel ?? '') === (b.channel ?? '')
}

const resolved = new Map<string, Promise<Track>>()

/** Which song and file this is, whatever it is titled. */
export function partyTrackKey(t: PartyTrack): string {
  return `${t.kind}:${t.song_id ?? ''}:${t.channel ?? ''}:${t.path}`
}

/** The playable Track for a party track: the catalogue song (with this
 *  listener's own title and cover preferences) playing the controller's file. */
export function trackFromParty(t: PartyTrack): Promise<Track> {
  const key = partyTrackKey(t)
  let hit = resolved.get(key)
  if (!hit) {
    hit = (async (): Promise<Track> => {
      if (t.kind === 'file') return apiFilePathToTrack(t.path, undefined, t.channel)
      const track = songToTrack(await getSongById(t.song_id as number))
      if (!t.path || t.path === track.path) return track
      return { ...track, path: t.path, streamUrl: buildStreamUrl(t.path, t.channel) }
    })()
    hit.catch(() => resolved.delete(key))
    resolved.set(key, hit)
    if (resolved.size > 50) resolved.delete(resolved.keys().next().value as string)
  }
  return hit
}

/** A playable Track straight from what the party sent, with no request, so a
 *  skip starts at once and a whole queue can be listed. A session whose file
 *  its sender hadn't looked up yet resolves when it plays, as anywhere else. */
export function partyTrackNow(t: PartyTrack): Track {
  if (t.kind === 'file') return apiFilePathToTrack(t.path, undefined, t.channel)
  const id = t.song_id as number
  const pref = peekSongPref(id)
  const apiImageUrl = buildImageUrl(t.image)
  const imageUrl = overrideCoverUrl(id, pref?.cover_url, undefined, undefined) ?? apiImageUrl
  const path = t.path || sessionEditPlaceholder(id)
  return {
    id: `jw-${id}`,
    path,
    streamUrl: t.path ? buildStreamUrl(t.path, t.channel) : path,
    imageUrl,
    title: pref?.name || t.title,
    apiTitle: t.title,
    apiImageUrl,
    artist: t.artist,
    album: '',
    albumArtist: 'Juice WRLD',
    year: null,
    trackNumber: null,
    duration: t.duration,
    genre: '',
    hasAlbumArt: !!imageUrl,
  }
}

/** The part of a queue that goes over the wire: what everyone can play, cut
 *  to what one frame may hold. */
export function shareableQueue(tracks: readonly (Track | null | undefined)[]): { tracks: PartyTrack[]; cut: boolean } {
  const out: PartyTrack[] = []
  let chars = 0
  for (const track of tracks) {
    const t = partyTrackOf(track)
    if (!t) continue
    chars += JSON.stringify(t).length + 1
    if (out.length >= PARTY_MAX_QUEUE || chars > QUEUE_CHARS) return { tracks: out, cut: true }
    out.push(t)
  }
  return { tracks: out, cut: false }
}

/** A member's own copy of the song running out, reported as if they had
 *  paused the party. App versions up to 2.6.100 sent these, and taking one
 *  stopped the party on a song that was already over. */
export function isRunOutEcho(previous: PartyState | null, next: PartyState): boolean {
  if (!previous?.track || !next.track || previous.by === next.by || next.playing) return false
  return next.track.duration > 0 && Math.abs(next.position - next.track.duration) < 1.5
}
