import {
  fetchPartyTicket,
  isRunOutEcho,
  normalizePartyCode,
  partyCodeFrom,
  partySocketUrl,
  PARTY_MAX_TEXT,
} from './partyApi'
import type { PartyIdentity, PartyMember, PartyMessage, PartyQueue, PartySnapshot, PartyState } from './partyApi'
import { PartyLane } from './partyLane'
import { showAppToast } from './appToast'
import { getToken } from './userApi'
import { mergePartyLines, usePartyStore } from '../store/partyStore'
import { useStore } from '../store/useStore'

// The listening-party socket (/ws/party/). Open only while this window is in
// a party, or creating or joining one. The party is remembered in this browser
// so a reload or a dropped connection rejoins it (one tab at a time); a host
// whose party vanished (the server restarted) recreates it under the same code.

const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 15000, 30000]
const PING_MS = 25_000
const REPLY_TIMEOUT_MS = 10_000
const MEMBER_RETRY_MS = 5_000
// A member whose party is gone keeps asking this many times, giving its host
// time to come back after a server restart.
const MEMBER_RETRIES = 6
const STORE_KEY = 'party:current'
// How long another tab gets to say it is already in the party.
const TAB_REPLY_MS = 300

type Frame = { type?: string; [key: string]: unknown }

interface Wanted {
  code: string
  /** Create a party (code '' or the code to recreate). */
  host: boolean
}

interface Remembered extends Wanted {
  /** The host's last state and settings, to recreate the party with. */
  restore?: Record<string, unknown>
}

let ws: WebSocket | null = null
let wanted: Wanted | null = null
let attempt = 0
let memberRetries = 0
let retryTimer: ReturnType<typeof setTimeout> | null = null
let pingTimer: ReturnType<typeof setInterval> | null = null
let authed = false
let joinWaiter: { resolve: (code: string) => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> } | null = null
const outbox = new Map<string, { resolve: (ok: boolean) => void; timer: ReturnType<typeof setTimeout> }>()

const patch = usePartyStore.setState

// ── server clock ────────────────────────────────────────────────────────────

let offsetMs = 0
let bestRtt = Infinity
let offsetAt = 0

/** The server's clock now, in ms: what party state `at` is measured in. */
export function partyServerNow(): number {
  return Date.now() + offsetMs
}

function sampleClock(sentAt: number, server: number): void {
  const now = Date.now()
  const rtt = now - sentAt
  if (rtt < 0 || rtt > 10_000) return
  // Prefer the quickest round trip; let a stale best expire so drift is caught.
  if (rtt <= bestRtt || now - offsetAt > 120_000) {
    bestRtt = rtt
    offsetAt = now
    offsetMs = server - (sentAt + rtt / 2)
  }
}

function pingClock(): void {
  send({ type: 'ping', t: Date.now() })
}

// ── state listeners (partySync) ─────────────────────────────────────────────

type StateListener = (state: PartyState | null, fromSnapshot: boolean) => void
const stateListeners = new Set<StateListener>()

export function onPartyState(fn: StateListener): () => void {
  stateListeners.add(fn)
  return () => { stateListeners.delete(fn) }
}

function emitState(state: PartyState | null, fromSnapshot: boolean): void {
  for (const fn of stateListeners) {
    try { fn(state, fromSnapshot) } catch {}
  }
}

type QueueListener = (queue: PartyQueue | null) => void
const queueListeners = new Set<QueueListener>()

export function onPartyQueue(fn: QueueListener): () => void {
  queueListeners.add(fn)
  return () => { queueListeners.delete(fn) }
}

function emitQueue(queue: PartyQueue | null): void {
  for (const fn of queueListeners) {
    try { fn(queue) } catch {}
  }
}

// ── the order frames count in ───────────────────────────────────────────────

const stateLane = new PartyLane<PartyState>(takeState, () => { resendState(true) })
const queueLane = new PartyLane<PartyQueue>((queue) => {
  patch({ queue })
  emitQueue(queue)
})

function takeState(state: PartyState): void {
  const s = usePartyStore.getState()
  if (isRunOutEcho(s.state, state)) {
    // The server took it as the party's state; put ours back for everyone.
    resendState()
    return
  }
  patch({ state })
  rememberCurrent()
  emitState(state, false)
}

let resentUnanswered = false

/** Send our last state again, where its song is by now. One that got no
 *  answer is only repeated once, or a refused frame would go round forever. */
function resendState(unanswered = false): void {
  const s = usePartyStore.getState()
  if (!s.state || !s.me || s.state.by !== s.me.id || (unanswered && resentUnanswered)) return
  resentUnanswered = unanswered
  const { track, playing, eq } = s.state
  if (send({ type: 'state', track, playing, position: currentPosition(s.state), eq })) stateLane.noteSent()
}

// ── remembering the party on this device ────────────────────────────────────

function readRemembered(): Remembered | null {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as Remembered
    const code = normalizePartyCode(String(value.code ?? ''))
    return code ? { code, host: !!value.host, restore: value.restore } : null
  } catch {
    return null
  }
}

function remember(value: Remembered | null): void {
  try {
    if (value) localStorage.setItem(STORE_KEY, JSON.stringify(value))
    else localStorage.removeItem(STORE_KEY)
  } catch {}
}

function rememberCurrent(): void {
  const s = usePartyStore.getState()
  if (!s.party || !s.me) return
  const host = s.party.hostId === s.me.id
  remember({
    code: s.party.code,
    host,
    restore: host ? {
      everyone_controls: s.party.everyoneControls,
      locked: s.party.locked,
      track: s.state?.track ?? null,
      playing: !!s.state?.playing,
      position: s.state ? currentPosition(s.state) : 0,
    } : undefined,
  })
}

/** Where a state's song is now, by the server clock. */
export function currentPosition(state: PartyState): number {
  if (!state.playing) return state.position
  return state.position + Math.max(0, partyServerNow() - state.at) / 1000
}

// ── socket ──────────────────────────────────────────────────────────────────

function send(frame: Record<string, unknown>): boolean {
  if (ws?.readyState !== WebSocket.OPEN || (!authed && frame.type !== 'auth' && frame.type !== 'ping')) return false
  try {
    ws.send(JSON.stringify(frame))
    return true
  } catch {
    return false
  }
}

function clearTimers(): void {
  if (retryTimer) clearTimeout(retryTimer)
  if (pingTimer) clearInterval(pingTimer)
  retryTimer = null
  pingTimer = null
}

function settleJoin(err: Error | null, code = ''): void {
  const waiter = joinWaiter
  if (!waiter) return
  joinWaiter = null
  clearTimeout(waiter.timer)
  if (err) waiter.reject(err)
  else waiter.resolve(code)
}

function failOutbox(): void {
  for (const [nonce, line] of outbox) {
    clearTimeout(line.timer)
    line.resolve(false)
    markPending(nonce, 'Not sent.')
  }
  outbox.clear()
}

function markPending(nonce: string, error: string): void {
  patch({ pending: usePartyStore.getState().pending.map((p) => p.nonce === nonce ? { ...p, error } : p) })
}

async function authenticate(socket: WebSocket): Promise<void> {
  if (!getToken() || !useStore.getState().account) {
    stop('Sign in to join a listening party.')
    return
  }
  try {
    const ticket = await fetchPartyTicket()
    if (ws === socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'auth', ticket }))
  } catch (e) {
    if (ws !== socket) return
    // Offline: the reconnect tries again with a fresh ticket.
    patch({ error: (e as Error).message || 'Couldn’t reach the party server.' })
    try { socket.close() } catch {}
  }
}

function enter(): void {
  if (!wanted) return
  // A host coming back rejoins too; if the party is gone, onError recreates it.
  if (wanted.host && !wanted.code) send({ type: 'create' })
  else send({ type: 'join', code: wanted.code })
}

function applySnapshot(p: PartySnapshot): void {
  const prev = usePartyStore.getState()
  const sameParty = prev.party?.code === p.code
  patch({
    party: {
      code: p.code,
      hostId: p.host_id,
      members: p.members,
      everyoneControls: p.everyone_controls,
      locked: p.locked,
      createdAt: p.created_at,
    },
    state: p.state,
    queue: p.queue ?? null,
    messages: mergePartyLines(sameParty ? prev.messages : [], p.messages ?? []),
    pending: sameParty ? prev.pending : [],
    busy: null,
    error: '',
    following: sameParty ? prev.following : true,
  })
  wanted = { code: p.code, host: false }
  memberRetries = 0
  stateLane.restart(p.state?.at)
  queueLane.restart(p.queue?.at)
  resentUnanswered = false
  rememberCurrent()
  emitState(p.state, true)
  emitQueue(p.queue ?? null)
}

function onFrame(frame: Frame): void {
  const s = usePartyStore.getState()
  switch (frame.type) {
    case 'hello':
      if (typeof frame.server === 'number') offsetMs = frame.server - Date.now()
      break
    case 'pong':
      if (typeof frame.t === 'number' && typeof frame.server === 'number') sampleClock(frame.t, frame.server)
      break
    case 'authenticated':
      authed = true
      patch({ me: frame.user as PartyIdentity, status: 'open' })
      pingClock()
      setTimeout(pingClock, 400)
      setTimeout(pingClock, 1200)
      enter()
      break
    case 'auth.failed':
      stop('Couldn’t sign in to the party. Try again.')
      break
    case 'party':
      applySnapshot(frame.party as PartySnapshot)
      settleJoin(null, (frame.party as PartySnapshot).code)
      break
    case 'members':
      if (!s.party) break
      patch({ party: { ...s.party, hostId: Number(frame.host_id), members: (frame.members as PartyMember[]) ?? [] } })
      rememberCurrent()
      break
    case 'settings':
      if (!s.party) break
      patch({ party: { ...s.party, everyoneControls: !!frame.everyone_controls, locked: !!frame.locked } })
      rememberCurrent()
      break
    case 'state':
      if (frame.state) stateLane.take(frame.state as PartyState)
      break
    case 'state.ok': {
      const at = Number(frame.at) || 0
      // Our own state by the server's clock, as everyone else has it.
      if (at && s.state && s.state.by === s.me?.id) patch({ state: { ...s.state, at } })
      resentUnanswered = false
      stateLane.noteAnswer(at)
      break
    }
    case 'queue':
      if (frame.queue) queueLane.take(frame.queue as PartyQueue)
      break
    case 'queue.ok':
      queueLane.noteAnswer(Number(frame.at) || 0)
      break
    case 'chat': {
      const message = frame.message as PartyMessage
      patch({
        messages: mergePartyLines(s.messages, [message]),
        unread: s.dialogOpen ? 0 : s.unread + 1,
      })
      break
    }
    case 'sent': {
      const nonce = String(frame.nonce ?? '')
      const line = outbox.get(nonce)
      if (line) { clearTimeout(line.timer); outbox.delete(nonce); line.resolve(true) }
      patch({ pending: s.pending.filter((p) => p.nonce !== nonce), messages: mergePartyLines(s.messages, [frame.message as PartyMessage]) })
      break
    }
    case 'left':
      onLeft(String(frame.reason ?? 'left'))
      break
    case 'error':
      onError(frame)
      break
  }
}

function onError(frame: Frame): void {
  const code = String(frame.code ?? '')
  const detail = String(frame.detail ?? 'Something went wrong.')
  const nonce = typeof frame.nonce === 'string' ? frame.nonce : ''
  if (nonce) {
    const line = outbox.get(nonce)
    if (line) { clearTimeout(line.timer); outbox.delete(nonce); line.resolve(false) }
    markPending(nonce, detail)
    return
  }
  const s = usePartyStore.getState()
  if (code === 'not_found' && wanted && s.party == null) {
    const mine = readRemembered()
    if (wanted.host || (mine && mine.code === wanted.code && mine.host)) {
      // The server lost our party (a restart): bring it back as it was.
      send({ type: 'create', code: wanted.code, restore: mine?.restore })
      return
    }
    if (!joinWaiter && memberRetries < MEMBER_RETRIES) {
      memberRetries += 1
      const code = wanted.code
      setTimeout(() => { if (wanted?.code === code && !usePartyStore.getState().party) enter() }, MEMBER_RETRY_MS)
      return
    }
  }
  if (['not_found', 'locked', 'full', 'busy', 'slow_down'].includes(code) && !s.party) {
    patch({ busy: null, error: detail })
    settleJoin(new Error(detail))
    const hadParty = !!readRemembered()
    stop()
    if (hadParty && !joinWaiter && code === 'not_found') showAppToast('That listening party has ended.', { tone: 'info' })
    return
  }
  if (code === 'auth_required') return
  if (code === 'not_controller' || code === 'bad_state') {
    // Ours didn't count: take what the party is really playing.
    stateLane.noteAnswer(0)
    queueLane.noteAnswer(0)
    requestPartySync()
  }
  showAppToast(detail)
}

const LEFT_TEXT: Record<string, string> = {
  ended: 'The host ended the listening party.',
  kicked: 'You were removed from the listening party.',
  elsewhere: 'You joined this party on another device.',
}

function onLeft(reason: string): void {
  stop()
  const text = LEFT_TEXT[reason]
  if (text) showAppToast(text, { tone: 'info' })
}

function open(): void {
  if (ws && ws.readyState !== WebSocket.CLOSED) return
  clearTimers()
  authed = false
  patch({ status: 'connecting' })
  let socket: WebSocket
  try {
    socket = new WebSocket(partySocketUrl())
  } catch {
    scheduleReconnect()
    return
  }
  ws = socket
  socket.onopen = () => {
    if (ws !== socket) return
    attempt = 0
    pingTimer = setInterval(() => { if (socket.readyState === WebSocket.OPEN) pingClock() }, PING_MS)
    void authenticate(socket)
  }
  socket.onmessage = (event) => {
    if (ws !== socket || typeof event.data !== 'string' || event.data === 'pong') return
    try { onFrame(JSON.parse(event.data) as Frame) } catch {}
  }
  socket.onclose = (event) => {
    if (ws !== socket) return
    ws = null
    authed = false
    clearTimers()
    failOutbox()
    stateLane.restart()
    queueLane.restart()
    patch({ status: 'closed' })
    if (event.code === 4401) { stop('Sign in again to rejoin the party.'); return }
    scheduleReconnect()
  }
  socket.onerror = () => {}
}

function scheduleReconnect(): void {
  if (!wanted || retryTimer) return
  const delay = RECONNECT_DELAYS_MS[Math.min(attempt, RECONNECT_DELAYS_MS.length - 1)]
  attempt += 1
  retryTimer = setTimeout(() => { retryTimer = null; open() }, delay)
}

/** Close everything and forget the party on this device. */
function stop(error = ''): void {
  wanted = null
  memberRetries = 0
  clearTimers()
  failOutbox()
  settleJoin(new Error(error || 'Left the party.'))
  remember(null)
  const socket = ws
  ws = null
  authed = false
  try { socket?.close() } catch {}
  stateLane.restart()
  queueLane.restart()
  patch({ status: 'idle', party: null, state: null, queue: null, messages: [], pending: [], busy: null, following: true, unread: 0, ...(error ? { error } : {}) })
  emitState(null, true)
}

function start(next: Wanted, busy: 'create' | 'join'): Promise<string> {
  if (!useStore.getState().account || !getToken()) return Promise.reject(new Error('Sign in to start or join a listening party.'))
  settleJoin(new Error('Cancelled.'))
  wanted = next
  memberRetries = MEMBER_RETRIES
  patch({ busy, error: '' })
  const promise = new Promise<string>((resolve, reject) => {
    joinWaiter = {
      resolve,
      reject,
      timer: setTimeout(() => {
        patch({ busy: null, error: 'The party server didn’t answer.' })
        settleJoin(new Error('The party server didn’t answer.'))
      }, REPLY_TIMEOUT_MS),
    }
  })
  if (ws?.readyState === WebSocket.OPEN && authed) enter()
  else open()
  return promise
}

// ── actions ─────────────────────────────────────────────────────────────────

/** Start a party with this listener as host. Resolves with its code. */
export function createParty(): Promise<string> {
  return start({ code: '', host: true }, 'create')
}

export function joinParty(code: string): Promise<string> {
  const clean = normalizePartyCode(code)
  if (!clean) return Promise.reject(new Error('A party code is six letters and numbers.'))
  const current = usePartyStore.getState().party
  if (current?.code === clean) return Promise.resolve(clean)
  return start({ code: clean, host: false }, 'join')
}

export function leaveParty(): void {
  send({ type: 'leave' })
  stop()
}

export function endParty(): void {
  if (!send({ type: 'end' })) stop()
}

export function setPartySettings(settings: { everyoneControls?: boolean; locked?: boolean }): void {
  const s = usePartyStore.getState()
  if (!s.party) return
  const frame: Record<string, unknown> = { type: 'settings' }
  if (settings.everyoneControls !== undefined) frame.everyone_controls = settings.everyoneControls
  if (settings.locked !== undefined) frame.locked = settings.locked
  // Optimistic: the echo confirms it; a refusal comes back as an error toast.
  const previous = s.party
  patch({ party: { ...s.party, everyoneControls: settings.everyoneControls ?? s.party.everyoneControls, locked: settings.locked ?? s.party.locked } })
  if (!send(frame)) {
    patch({ party: previous })
    showAppToast('Not connected to the party.')
  }
}

export function makePartyHost(userId: number): void {
  if (!send({ type: 'host', user_id: userId })) showAppToast('Not connected to the party.')
}

export function removeFromParty(userId: number): void {
  if (!send({ type: 'kick', user_id: userId })) showAppToast('Not connected to the party.')
}

/** Send what this controller is playing. False when it couldn't go out. */
export function sendPartyState(state: { track: PartyState['track']; playing: boolean; position: number; eq?: PartyState['eq'] }): boolean {
  const s = usePartyStore.getState()
  if (!s.party || !s.me) return false
  const ok = send({ type: 'state', ...state })
  if (ok) {
    // Our own copy, as the others will see it.
    patch({ state: { ...state, at: partyServerNow(), by: s.me.id } })
    stateLane.noteSent()
    rememberCurrent()
  }
  return ok
}

/** Share what plays next. False when it couldn't go out. Older servers ignore it. */
export function sendPartyQueue(queue: Pick<PartyQueue, 'tracks' | 'more'>): boolean {
  const s = usePartyStore.getState()
  if (!s.party || !s.me) return false
  const ok = send({ type: 'queue', ...queue })
  if (ok) {
    patch({ queue: { ...queue, at: partyServerNow(), by: s.me.id } })
    queueLane.noteSent()
  }
  return ok
}

export function requestPartySync(): void {
  send({ type: 'sync' })
}

function nonce(): string {
  return (crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).slice(0, 64)
}

/** Post a chat line. Resolves once the server took it (true) or refused it. */
export function sendPartyChat(text: string): Promise<boolean> {
  const body = text.trim().slice(0, PARTY_MAX_TEXT)
  if (!body || !usePartyStore.getState().party) return Promise.resolve(false)
  const id = nonce()
  patch({ pending: [...usePartyStore.getState().pending, { nonce: id, text: body }] })
  if (!send({ type: 'chat', text: body, nonce: id })) {
    markPending(id, 'Not connected.')
    return Promise.resolve(false)
  }
  return new Promise<boolean>((resolve) => {
    outbox.set(id, {
      resolve,
      timer: setTimeout(() => {
        outbox.delete(id)
        markPending(id, 'No reply from the party.')
        resolve(false)
      }, REPLY_TIMEOUT_MS),
    })
  })
}

export function dismissPartyPending(id: string): void {
  patch({ pending: usePartyStore.getState().pending.filter((p) => p.nonce !== id) })
}

export function markPartyRead(): void {
  if (usePartyStore.getState().unread) patch({ unread: 0 })
}

// ── other tabs ──────────────────────────────────────────────────────────────
// The party is remembered for the whole browser. A new tab must not rejoin it
// while another is still in it: the server would move the party over.

const tabs = typeof BroadcastChannel === 'function' ? new BroadcastChannel('unreleased:party') : null

function heldByAnotherTab(): Promise<boolean> {
  if (!tabs) return Promise.resolve(false)
  return new Promise((resolve) => {
    const done = (held: boolean): void => {
      clearTimeout(timer)
      tabs.removeEventListener('message', onReply)
      resolve(held)
    }
    const onReply = (e: MessageEvent): void => { if (e.data === 'here') done(true) }
    const timer = setTimeout(() => done(false), TAB_REPLY_MS)
    tabs.addEventListener('message', onReply)
    tabs.postMessage('who')
  })
}

let started = false

/** Rejoin the party this browser was in, and leave it when the account signs out. */
export function startPartySocket(): void {
  if (started) return
  started = true
  // Signing out or switching accounts leaves the party (signing in at launch doesn't).
  useStore.subscribe((s, prev) => {
    if (!prev.account || s.account?.id === prev.account.id) return
    if (wanted || usePartyStore.getState().party) stop()
    else remember(null)
  })
  tabs?.addEventListener('message', (e: MessageEvent) => {
    if (e.data === 'who' && (wanted || usePartyStore.getState().party)) tabs.postMessage('here')
  })
  const mine = readRemembered()
  if (!mine) return
  // An invite to a different party beats rejoining the old one.
  const invite = partyCodeFrom(window.location.pathname)
  if (invite && invite !== mine.code) return
  if (!useStore.getState().account || !getToken()) {
    // Signed-in state arrives a moment after launch; try once it does.
    const unsub = useStore.subscribe((s) => {
      if (!s.account) return
      unsub()
      resume(mine)
    })
    return
  }
  resume(mine)
}

function resume(mine: Remembered): void {
  void heldByAnotherTab().then((held) => {
    if (held || wanted) return
    wanted = { code: mine.code, host: mine.host }
    memberRetries = 0
    open()
  })
}
