import { deviceId, devicesSocketUrl, fetchDevicesTicket, saveDeviceName, thisDevice } from './devicesApi'
import type { DeviceCommand, DeviceQueue, DeviceState, PlaybackDevice } from './devicesApi'
import { getToken } from './userApi'
import { useDevicesStore } from '../store/devicesStore'
import { IS_FLOAT_WINDOW, useStore } from '../store/useStore'

// The socket that connects the account's devices (/ws/connect/). What the
// frames mean for the player is in deviceSync.ts.
//
// It also carries the "listening now" heartbeats (presenceApi.ts), so it is
// open in the main window whenever the app runs, signed in or not. It signs
// in as this device only while signed in with the setting on; otherwise it
// carries presence alone, and devicesStore stays 'off'.

const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 15000, 30000]
// A server that never let us in may not have this socket yet.
const UNKNOWN_DELAYS_MS = [3000, 15000, 60000, 300000]
const PING_MS = 25_000

type Frame = { type?: string; [key: string]: unknown }

/** Presence over this socket: `ready` once heartbeats can go out here, then
 *  every count reply. */
export type PresenceSocketEvent =
  | { type: 'ready' }
  | { type: 'counts'; online: number; songs: Record<string, number>; ttl: number }

export type DeviceEvent =
  | { type: 'welcome' | 'playback' | 'take' | 'report' }
  | { type: 'report.ok'; active: string | null }
  | { type: 'command'; at: number; command: DeviceCommand }
  | { type: 'command.ok'; at: number }
  | { type: 'error'; detail: string }
  /** 'replaced': a copied tab took this one's id, so it gets a new one. */
  | { type: 'closed' | 'off' | 'replaced' }

let ws: WebSocket | null = null
let authed = false
let everWorked = false
// The server said hello with `presence`: it takes heartbeats on this socket.
let presenceOn = false
let presenceEverWorked = false
let attempt = 0
let retryTimer: ReturnType<typeof setTimeout> | null = null
let pingTimer: ReturnType<typeof setInterval> | null = null

const patch = useDevicesStore.setState

const listeners = new Set<(event: DeviceEvent) => void>()

export function onDeviceEvent(fn: (event: DeviceEvent) => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

function tell(event: DeviceEvent): void {
  for (const fn of listeners) {
    try { fn(event) } catch (e) { console.error(e) }
  }
}

const presenceListeners = new Set<(event: PresenceSocketEvent) => void>()

export function onPresenceSocket(fn: (event: PresenceSocketEvent) => void): () => void {
  presenceListeners.add(fn)
  return () => { presenceListeners.delete(fn) }
}

function tellPresence(event: PresenceSocketEvent): void {
  for (const fn of presenceListeners) {
    try { fn(event) } catch (e) { console.error(e) }
  }
}

/** Heartbeats can go over the socket: the server takes them, and the socket
 *  has signed in already or isn't going to (so a beat never counts as the
 *  device and then again as the account). */
export function presenceSocketReady(): boolean {
  return presenceOn && ws?.readyState === WebSocket.OPEN && (authed || !wanted())
}

/** A `presence` or `presence.read` frame. False when it couldn't go out. */
export function sendPresenceFrame(frame: Record<string, unknown>): boolean {
  if (!presenceSocketReady()) return false
  try {
    ws!.send(JSON.stringify(frame))
    return true
  } catch {
    return false
  }
}

// ── server clock ────────────────────────────────────────────────────────────

let offsetMs = 0
let bestRtt = Infinity
let offsetAt = 0

/** The server's clock now, in ms: what a state's `at` is measured in. */
export function devicesServerNow(): number {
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
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping', t: Date.now() }))
}

// ── frames ──────────────────────────────────────────────────────────────────

/** False when it couldn't go out. */
export function sendDeviceFrame(frame: Record<string, unknown>): boolean {
  if (!authed || ws?.readyState !== WebSocket.OPEN) return false
  try {
    ws.send(JSON.stringify(frame))
    return true
  } catch {
    return false
  }
}

function takePlayback(frame: Frame): void {
  patch({
    devices: (frame.devices as PlaybackDevice[]) ?? [],
    active: (frame.active as string | null) ?? null,
    state: (frame.state as DeviceState | null) ?? null,
    queue: (frame.queue as DeviceQueue | null) ?? null,
  })
}

function onFrame(frame: Frame): void {
  switch (frame.type) {
    case 'hello':
      if (typeof frame.server === 'number') offsetMs = frame.server - Date.now()
      presenceOn = frame.presence === true
      if (presenceOn) presenceEverWorked = true
      if (presenceOn && !wanted()) {
        // Keeps a socket that won't sign in open past the server's sign-in
        // deadline, even while the window is hidden and sends no heartbeats.
        try { ws?.send(JSON.stringify({ type: 'presence.read', songs: [] })) } catch {}
        tellPresence({ type: 'ready' })
      }
      break
    case 'presence':
      tellPresence({
        type: 'counts',
        online: Number(frame.online) || 0,
        songs: (frame.songs as Record<string, number>) ?? {},
        ttl: Number(frame.ttl) || 0,
      })
      break
    case 'pong':
      if (typeof frame.t === 'number' && typeof frame.server === 'number') sampleClock(frame.t, frame.server)
      break
    case 'auth.failed':
      // The ticket ran out on a slow connection, or the sign-in did. Later.
      try { ws?.close() } catch {}
      break
    case 'welcome':
      authed = true
      everWorked = true
      attempt = 0
      patch({ status: 'open', me: String(frame.you ?? '') })
      takePlayback(frame)
      pingClock()
      setTimeout(pingClock, 400)
      setTimeout(pingClock, 1200)
      tell({ type: 'welcome' })
      if (presenceOn) tellPresence({ type: 'ready' })
      break
    case 'playback':
    case 'take':
      takePlayback(frame)
      tell({ type: frame.type })
      break
    case 'devices':
      patch({ devices: (frame.devices as PlaybackDevice[]) ?? [] })
      break
    case 'report':
      patch({ state: frame.state as DeviceState, ...(frame.queue ? { queue: frame.queue as DeviceQueue } : {}) })
      tell({ type: 'report' })
      break
    case 'report.ok':
      tell({ type: 'report.ok', active: (frame.active as string | null) ?? null })
      break
    case 'command':
      tell({ type: 'command', at: Number(frame.at) || 0, command: (frame.command as DeviceCommand) ?? {} })
      break
    case 'command.ok':
      tell({ type: 'command.ok', at: Number(frame.at) || 0 })
      break
    case 'replaced':
      deviceId(true)
      tell({ type: 'replaced' })
      try { ws?.close() } catch {}
      break
    case 'error':
      tell({ type: 'error', detail: String(frame.detail ?? 'That didn’t work.') })
      break
  }
}

// ── connection ──────────────────────────────────────────────────────────────

/** Signed in as this device: signed in, with the setting on. */
function wanted(): boolean {
  const s = useStore.getState()
  return !IS_FLOAT_WINDOW && s.connectDevices && !!s.account && !!getToken()
}

/** The socket itself: the main window, for presence if nothing else. */
function socketWanted(): boolean {
  return started && !IS_FLOAT_WINDOW
}

function clearTimers(): void {
  if (retryTimer) clearTimeout(retryTimer)
  if (pingTimer) clearInterval(pingTimer)
  retryTimer = null
  pingTimer = null
}

async function introduce(socket: WebSocket): Promise<void> {
  try {
    const ticket = await fetchDevicesTicket()
    if (ws === socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'auth', ticket, device: thisDevice() }))
    }
  } catch {
    try { socket.close() } catch {}
  }
}

function connect(): void {
  if (ws || !socketWanted()) return
  clearTimers()
  if (wanted()) patch({ status: 'connecting' })
  let socket: WebSocket
  try {
    socket = new WebSocket(devicesSocketUrl())
  } catch {
    retryLater()
    return
  }
  ws = socket
  authed = false
  presenceOn = false
  socket.onopen = () => {
    if (ws !== socket) return
    pingTimer = setInterval(pingClock, PING_MS)
    if (wanted()) void introduce(socket)
  }
  socket.onmessage = (event) => {
    if (ws !== socket || typeof event.data !== 'string') return
    let frame: Frame
    try { frame = JSON.parse(event.data) as Frame } catch { return }
    onFrame(frame)
  }
  socket.onclose = () => {
    if (ws !== socket) return
    ws = null
    authed = false
    presenceOn = false
    clearTimers()
    if (useDevicesStore.getState().status !== 'off') {
      patch({ status: 'closed' })
      tell({ type: 'closed' })
    }
    retryLater()
  }
  socket.onerror = () => {}
}

function retryLater(): void {
  if (retryTimer || !socketWanted()) return
  const delays = everWorked || presenceEverWorked ? RECONNECT_DELAYS_MS : UNKNOWN_DELAYS_MS
  const delay = delays[Math.min(attempt, delays.length - 1)]
  attempt += 1
  retryTimer = setTimeout(() => { retryTimer = null; connect() }, delay)
}

function disconnect(): void {
  sendDeviceFrame({ type: 'leave' })
  clearTimers()
  attempt = 0
  const socket = ws
  ws = null
  authed = false
  presenceOn = false
  try { socket?.close() } catch {}
  tell({ type: 'off' })
  patch({ status: 'off', devices: [], active: null, state: null, queue: null })
}

export function renameThisDevice(name: string): void {
  const saved = saveDeviceName(name)
  const s = useDevicesStore.getState()
  patch({ devices: s.devices.map((d) => d.id === s.me ? { ...d, name: saved } : d) })
  sendDeviceFrame({ type: 'rename', name: saved })
}

let started = false

/** Keep the socket open in the main window, signed in as this device whenever
 *  it should be. */
export function startDevicesSocket(): () => void {
  if (started || IS_FLOAT_WINDOW) return () => {}
  started = true
  connect()
  const unsubscribe = useStore.subscribe((s, prev) => {
    if (s.account?.id === prev.account?.id && s.connectDevices === prev.connectDevices) return
    // Signed out, switched off, or another account: not with these devices.
    // Leaving closes the socket; a new one opens for presence.
    if (useDevicesStore.getState().status !== 'off') disconnect()
    const socket = ws
    if (socket && !authed && wanted()) {
      // Signed in (or switched on) while carrying presence alone: sign this
      // socket in rather than opening another. A socket still opening signs
      // in from onopen.
      patch({ status: 'connecting' })
      if (socket.readyState === WebSocket.OPEN) void introduce(socket)
    } else connect()
  })
  // A phone drops its sockets in the background; don't wait out the backoff.
  const wake = (): void => {
    if (document.visibilityState === 'hidden' || ws || !(everWorked || presenceEverWorked)) return
    attempt = 0
    connect()
  }
  document.addEventListener('visibilitychange', wake)
  window.addEventListener('online', wake)
  return () => {
    started = false
    unsubscribe()
    document.removeEventListener('visibilitychange', wake)
    window.removeEventListener('online', wake)
    disconnect()
  }
}
