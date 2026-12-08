// Loudness bars for the waveform seek bar: GET /files/waveform/ (backend
// juicewrld/waveforms.py, docs/27-waveforms.md). 600 bars of one byte each,
// built from the file on the server, so nothing here downloads the audio.
import { apiRequest } from './apiClient'
import { routeUrl } from './apiServers'

export interface Waveform {
  durationMs: number
  /** 0-255 per bar, left to right across the whole file. */
  bars: Uint8Array
}

interface WaveformPayload {
  version: number
  duration_ms: number
  count: number
  bars: string
}

const TIMEOUT_MS = 12000
const KEEP = 60
// A miss (busy server, a decode that failed, a timeout) is retried after this.
const RETRY_AFTER_MS = 30 * 1000

const held = new Map<string, Promise<Waveform | null>>()

/** The comp file behind a stream URL, or null for anything that isn't one
 *  (local files, donor files, 999 FM): those keep the plain bar. */
export function waveformSource(streamUrl: string | undefined): { path: string; channel?: string } | null {
  if (!streamUrl) return null
  const base = routeUrl('/files/download/')
  if (!streamUrl.startsWith(base)) return null
  try {
    const q = new URL(streamUrl, window.location.href).searchParams
    const path = q.get('path')
    if (!path) return null
    return { path, channel: q.get('channel') || undefined }
  } catch {
    return null
  }
}

function decode(data: WaveformPayload): Waveform {
  const raw = atob(data.bars)
  const bars = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bars[i] = raw.charCodeAt(i)
  return { durationMs: data.duration_ms, bars }
}

/** The file's waveform, or null when the server has none to give. Shared per
 *  file, so every caller waits on one request. */
export function getWaveform(path: string, channel?: string): Promise<Waveform | null> {
  const key = `${channel ?? ''}\u0000${path}`
  const existing = held.get(key)
  if (existing) return existing
  const q = new URLSearchParams({ path })
  if (channel) q.set('channel', channel)
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  const p = apiRequest<WaveformPayload>(`${routeUrl('/files/waveform/')}?${q}`, { signal: ctrl.signal })
    .then((data) => (data && typeof data.bars === 'string' && data.duration_ms > 0 ? decode(data) : null))
    .catch(() => null)
    .then((wf) => {
      window.clearTimeout(timer)
      if (!wf) window.setTimeout(() => { if (held.get(key) === p) held.delete(key) }, RETRY_AFTER_MS)
      return wf
    })
  held.set(key, p)
  while (held.size > KEEP) held.delete(held.keys().next().value as string)
  return p
}
