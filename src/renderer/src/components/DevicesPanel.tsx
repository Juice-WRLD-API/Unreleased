import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Globe, Laptop, Pencil, Smartphone, Tablet, Volume2, X } from 'lucide-react'
import { movePlayback } from '../lib/deviceSync'
import { MAX_DEVICE_NAME } from '../lib/devicesApi'
import type { PlaybackDevice } from '../lib/devicesApi'
import { renameThisDevice } from '../lib/devicesSocket'
import { useRemotePlayback } from '../lib/remotePlayback'
import { closeDevicesPanel, DEVICES_PANEL_WIDTH, deviceLabel, useDevicesPanel, useDevicesStore } from '../store/devicesStore'
import { useStore } from '../store/useStore'
import { useIsMobile } from '../hooks/useIsMobile'
import { Sheet } from './mobile/Sheet'
import { PopLayer } from './PopLayer'

const ICONS = { desktop: Laptop, web: Globe, phone: Smartphone, tablet: Tablet } as const

function RenameDevice({ name, onDone }: { name: string; onDone: () => void }): JSX.Element {
  const [value, setValue] = useState(name)
  const save = (): void => {
    if (value.trim() !== name) renameThisDevice(value)
    onDone()
  }
  return (
    <form className="flex items-center gap-1.5 px-2.5 py-2" onSubmit={(e) => { e.preventDefault(); save() }}>
      <input
        autoFocus
        value={value}
        maxLength={MAX_DEVICE_NAME}
        placeholder="Name this device"
        aria-label="Device name"
        onChange={(e) => setValue(e.target.value)}
        onFocus={(e) => e.target.select()}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onDone() } }}
        className="flex-1 min-w-0 rounded-full bg-[var(--fill)] px-3 py-1.5 text-sm text-text-primary outline-none focus:bg-[var(--fill-strong)]"
      />
      <button type="submit" aria-label="Save name" title="Save" className="bar-tool"><Check size={15} /></button>
      <button type="button" onClick={onDone} aria-label="Keep the old name" title="Cancel" className="bar-tool"><X size={15} /></button>
    </form>
  )
}

/** The account's connected devices; a click moves playback to one. */
export function DevicesList({ onPicked }: { onPicked?: () => void }): JSX.Element {
  const { me, devices, active, state, status } = useDevicesStore()
  const isPlaying = useStore((s) => s.isPlaying)
  const remote = useRemotePlayback((s) => s.on)
  const volume = useStore((s) => s.volume)
  const setVolume = useStore((s) => s.setVolume)
  const [renaming, setRenaming] = useState(false)
  const sorted = [...devices].sort((a, b) => Number(b.id === me) - Number(a.id === me))

  const about = (d: PlaybackDevice): string => {
    const parts: string[] = []
    if (d.id === me) parts.push('This device')
    if (!d.online) parts.push('Reconnecting…')
    else if (d.id === active) {
      // This device knows before the server does.
      const playing = d.id === me ? isPlaying : state?.playing
      parts.push(playing ? 'Playing' : 'Paused')
      if (d.id !== me && state?.track) parts.push(state.track.title)
    }
    return parts.join(' · ')
  }

  return (
    <div className="flex flex-col">
      {sorted.map((d) => {
        const Icon = ICONS[d.kind] ?? Laptop
        const on = d.id === active
        const sub = about(d)
        if (renaming && d.id === me) return <RenameDevice key={d.id} name={d.name} onDone={() => setRenaming(false)} />
        return (
          <div key={d.id} className={`flex items-center rounded-xl transition-colors ${on ? 'bg-[var(--fill)]' : 'hover:bg-[var(--fill)]'}`}>
            <button
              onClick={() => { if (!on) { movePlayback(d.id); onPicked?.() } }}
              aria-current={on || undefined}
              title={on ? undefined : d.id === me ? 'Play here' : `Play on ${deviceLabel(d, devices)}`}
              className={`flex flex-1 min-w-0 items-center gap-3 px-2.5 py-2 text-left ${on ? 'cursor-default' : ''}`}
            >
              <Icon size={18} className={`shrink-0 ${on ? 'text-accent' : 'text-text-secondary'}`} />
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-sm font-medium ${on ? 'text-accent' : 'text-text-primary'}`}>{deviceLabel(d, devices)}</span>
                {sub && <span className="block truncate text-xs text-text-muted">{sub}</span>}
              </span>
              {on && <Volume2 size={15} className="shrink-0 text-accent" aria-hidden />}
            </button>
            {d.id === me && (
              <button onClick={() => setRenaming(true)} title="Rename this device" aria-label="Rename this device" className="bar-tool mr-1.5">
                <Pencil size={13} />
              </button>
            )}
          </div>
        )
      })}
      {/* Phones have no volume slider of their own to reach it with. */}
      {remote && state?.volume != null && (
        <label className="flex items-center gap-3 px-2.5 pt-2.5 pb-2">
          <Volume2 size={18} className="shrink-0 text-text-secondary" aria-hidden />
          <input
            type="range" min={0} max={1} step={0.01} value={volume}
            onChange={(e) => setVolume(parseFloat(e.target.value))}
            aria-label={`Volume on ${devices.find((d) => d.id === active)?.name ?? 'the other device'}`}
            className="flex-1 min-w-0 accent-[var(--accent)]"
          />
        </label>
      )}
      {devices.length < 2 && (
        <p className="px-2.5 py-2 text-xs leading-relaxed text-text-muted">
          {status === 'open'
            ? 'Open Unreleased on another device with the same account and it shows up here.'
            : 'Connecting to your devices…'}
        </p>
      )}
    </div>
  )
}

/** The devices pop-up. Mounted once by App; buttons open it through
 *  toggleDevicesPanel. */
export default function DevicesPanel(): JSX.Element | null {
  const { open, place } = useDevicesPanel()
  const isMobile = useIsMobile()
  const connected = useDevicesStore((s) => s.status !== 'off')
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') closeDevicesPanel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  useEffect(() => { if (!connected) closeDevicesPanel() }, [connected])
  if (!open) return null
  if (isMobile) {
    return (
      <Sheet onClose={closeDevicesPanel} title="Your Devices">
        <div className="px-2.5 pb-2"><DevicesList onPicked={closeDevicesPanel} /></div>
      </Sheet>
    )
  }
  return createPortal(
    <>
      <div className="fixed inset-0 z-[60]" onClick={closeDevicesPanel} />
      <PopLayer
        role="dialog"
        aria-label="Your devices"
        className="fixed z-[61] flex flex-col bg-surface-highest border border-[var(--border)] rounded-2xl shadow-2xl overflow-hidden animate-menu-pop"
        style={{
          ...place, width: DEVICES_PANEL_WIDTH, maxWidth: 'calc(100vw - 16px)',
          maxHeight: `calc(100vh - ${(place.bottom ?? place.top ?? 0) + 48}px)`,
          transformOrigin: place.bottom != null ? 'bottom center' : 'top center',
        }}
      >
        <h2 className="px-4 pt-3 pb-1.5 text-sm font-semibold text-text-primary">Your devices</h2>
        <div className="overflow-y-auto px-1.5 pb-1.5"><DevicesList onPicked={closeDevicesPanel} /></div>
      </PopLayer>
    </>,
    document.body,
  )
}
