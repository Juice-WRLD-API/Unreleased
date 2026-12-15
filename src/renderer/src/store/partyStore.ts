import { create } from 'zustand'
import type { PartyIdentity, PartyMember, PartyMessage, PartyQueue, PartyState } from '../lib/partyApi'

// The listening party this window is in, as the party socket last described
// it. Written only by lib/partySocket.ts (and partySync.ts for `following`).

export interface PartyPending {
  nonce: string
  text: string
  error?: string
}

export interface PartyInfo {
  code: string
  hostId: number
  members: PartyMember[]
  everyoneControls: boolean
  locked: boolean
  createdAt: number
}

interface PartyStore {
  status: 'idle' | 'connecting' | 'open' | 'closed'
  me: PartyIdentity | null
  /** null while not in a party (or still joining one). */
  party: PartyInfo | null
  /** The last playback state the party agreed on. */
  state: PartyState | null
  /** What plays next for the party; null until a controller shared it. */
  queue: PartyQueue | null
  messages: PartyMessage[]
  pending: PartyPending[]
  /** A create or join is on its way. */
  busy: 'create' | 'join' | null
  /** The last refusal (wrong code, locked…), for the join form. */
  error: string
  /** Off once a member plays or pauses something themselves: the party stops
   *  driving their player until they sync again. */
  following: boolean
  /** Held back because the browser won't play sound until the page is tapped. */
  awaitingTap: boolean
  /** Lines that arrived while the party dialog was closed. */
  unread: number
  /** The party dialog is open (it is a pop-up over whatever page is showing). */
  dialogOpen: boolean
  /** A code from an invite link, waiting for the dialog to join it. */
  invite: string
  /** Hear the party through the host's EQ instead of your own (this device). */
  useHostEq: boolean
}

const HOST_EQ_KEY = 'unreleased:partyHostEq'

function readUseHostEq(): boolean {
  try { return localStorage.getItem(HOST_EQ_KEY) !== 'off' } catch { return true }
}

export const usePartyStore = create<PartyStore>(() => ({
  status: 'idle',
  me: null,
  party: null,
  state: null,
  queue: null,
  messages: [],
  pending: [],
  busy: null,
  error: '',
  following: true,
  awaitingTap: false,
  unread: 0,
  dialogOpen: false,
  invite: '',
  useHostEq: readUseHostEq(),
}))

export function setUseHostEq(on: boolean): void {
  usePartyStore.setState({ useHostEq: on })
  try { localStorage.setItem(HOST_EQ_KEY, on ? 'on' : 'off') } catch {}
}

/** Opens the listening party pop-up, optionally to join the code from an invite link. */
export function openPartyDialog(invite = ''): void {
  usePartyStore.setState((s) => ({ dialogOpen: true, unread: 0, invite: invite || s.invite }))
}

export function closePartyDialog(): void {
  usePartyStore.setState({ dialogOpen: false })
}

export const MAX_PARTY_LINES = 200

export function mergePartyLines(current: PartyMessage[], incoming: PartyMessage[]): PartyMessage[] {
  if (!incoming.length) return current
  const seen = new Set(current.map((m) => m.id))
  const fresh = incoming.filter((m) => !seen.has(m.id))
  if (!fresh.length) return current
  const next = [...current, ...fresh].sort((a, b) => a.id - b.id)
  return next.length > MAX_PARTY_LINES ? next.slice(next.length - MAX_PARTY_LINES) : next
}

/** Can this listener change what the party hears? */
export function canControlParty(s: Pick<PartyStore, 'party' | 'me'>): boolean {
  return !!s.party && !!s.me && (s.party.hostId === s.me.id || s.party.everyoneControls)
}

export function isPartyHost(s: Pick<PartyStore, 'party' | 'me'>): boolean {
  return !!s.party && !!s.me && s.party.hostId === s.me.id
}
