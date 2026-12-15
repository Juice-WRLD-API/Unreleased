import { create } from 'zustand'
import type { DeviceQueue, DeviceState, PlaybackDevice } from '../lib/devicesApi'

// The account's connected devices and what the active one plays, as the
// server last described it. Written only by lib/devicesSocket.ts and
// lib/deviceSync.ts.

interface DevicesStore {
  /** 'off' while switched off or signed out. */
  status: 'off' | 'connecting' | 'open' | 'closed'
  /** This device's id. */
  me: string
  devices: PlaybackDevice[]
  /** The device making sound (or paused and holding the queue); null when none is. */
  active: string | null
  state: DeviceState | null
  queue: DeviceQueue | null
}

export const useDevicesStore = create<DevicesStore>(() => ({
  status: 'off',
  me: '',
  devices: [],
  active: null,
  state: null,
  queue: null,
}))

/** The active device when it isn't this one, or null. */
export function otherActiveDevice(s: Pick<DevicesStore, 'me' | 'active' | 'devices'>): PlaybackDevice | null {
  return s.active && s.active !== s.me ? s.devices.find((d) => d.id === s.active) ?? null : null
}

/** A device's name, numbered when another one is called the same. */
export function deviceLabel(device: PlaybackDevice, devices: readonly PlaybackDevice[]): string {
  const same = devices.filter((d) => d.name === device.name)
  return same.length > 1 ? `${device.name} (${same.findIndex((d) => d.id === device.id) + 1})` : device.name
}

/** Where the devices panel is open, or null. Any button opens it above (or
 *  below) itself; without one it sits in the bottom right corner. */
interface DevicesPanel {
  open: boolean
  place: { top?: number; bottom?: number; right: number }
}

export const useDevicesPanel = create<DevicesPanel>(() => ({ open: false, place: { bottom: 104, right: 16 } }))

export const DEVICES_PANEL_WIDTH = 320

export function toggleDevicesPanel(button?: Element | null): void {
  if (useDevicesPanel.getState().open) { closeDevicesPanel(); return }
  let place: DevicesPanel['place'] = { bottom: 104, right: 16 }
  if (button?.isConnected) {
    const r = button.getBoundingClientRect()
    const centred = window.innerWidth - (r.left + r.right) / 2 - DEVICES_PANEL_WIDTH / 2
    const right = Math.max(8, Math.min(centred, window.innerWidth - DEVICES_PANEL_WIDTH - 8))
    place = r.top > window.innerHeight / 2 ? { bottom: window.innerHeight - r.top + 8, right } : { top: r.bottom + 8, right }
  }
  useDevicesPanel.setState({ open: true, place })
}

export function closeDevicesPanel(): void {
  useDevicesPanel.setState({ open: false })
}
