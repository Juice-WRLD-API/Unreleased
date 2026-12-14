import { deviceId, devicesSocketUrl, fetchDevicesTicket, saveDeviceName, thisDevice } from './devicesApi'
import type { DeviceCommand, DeviceQueue, DeviceState, PlaybackDevice } from './devicesApi'
import { getToken } from './userApi'
import { useDevicesStore } from '../store/devicesStore'
import { IS_FLOAT_WINDOW, useStore } from '../store/useStore'

// The socket that connects the account's devices (/ws/connect/). Open in the
// main window while signed in, unless the setting is off. What the frames
// mean for the player is in deviceSync.ts.

const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 15000, 30000]
// A server that never let us in may not have this socket yet.
const UNKNOWN_DELAYS_MS = [3000, 15000, 60000, 300000]
const PING_MS = 25_000

type Frame = { type?: string; [key: string]: unknown }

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

function wanted(): boolean {
  const s = useStore.getState()
  return !IS_FLOAT_WINDOW && s.connectDevices && !!s.account && !!getToken()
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
  if (ws || !wanted()) return
  clearTimers()
  patch({ status: 'connecting' })
  let socket: WebSocket
  try {
    socket = new WebSocket(devicesSocketUrl())
  } catch {
    retryLater()
    return
  }
  ws = socket
  authed = false
  socket.onopen = () => {
    if (ws !== socket) return
    pingTimer = setInterval(pingClock, PING_MS)
    void introduce(socket)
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
    clearTimers()
    patch({ status: 'closed' })
    tell({ type: 'closed' })
    retryLater()
  }
  socket.onerror = () => {}
}

function retryLater(): void {
  if (retryTimer || !wanted()) return
  const delays = everWorked ? RECONNECT_DELAYS_MS : UNKNOWN_DELAYS_MS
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

/** Keep the socket open whenever this device should be connected. */
export function startDevicesSocket(): () => void {
  if (started || IS_FLOAT_WINDOW) return () => {}
  started = true
  connect()
  const unsubscribe = useStore.subscribe((s, prev) => {
    if (s.account?.id === prev.account?.id && s.connectDevices === prev.connectDevices) return
    // Signed out, switched off, or another account: not with these devices.
    if (useDevicesStore.getState().status !== 'off') disconnect()
    connect()
  })
  // A phone drops its sockets in the background; don't wait out the backoff.
  const wake = (): void => {
    if (document.visibilityState === 'hidden' || ws || !everWorked) return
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
