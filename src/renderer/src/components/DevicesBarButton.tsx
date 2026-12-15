import type { ReactNode } from 'react'
import { MonitorSpeaker } from 'lucide-react'
import { deviceLabel, otherActiveDevice, toggleDevicesPanel, useDevicesPanel, useDevicesStore } from '../store/devicesStore'

/** Whether there is anything to open: signed in, switched on, and connected
 *  at least once since. */
export function useDevicesAvailable(): boolean {
  return useDevicesStore((s) => s.devices.length > 0)
}

/** The other device that plays, by name, or ''. */
export function useElsewhereName(): string {
  return useDevicesStore((s) => {
    const other = otherActiveDevice(s)
    return other ? deviceLabel(other, s.devices) : ''
  })
}

/** The player bar's way to the account's devices. It names the one that
 *  plays when that isn't this one. */
export default function DevicesBarButton(): JSX.Element | null {
  const available = useDevicesAvailable()
  const name = useElsewhereName()
  const open = useDevicesPanel((s) => s.open)
  if (!available) return null
  const title = name ? `Playing on ${name}` : 'Your devices'
  return (
    <button
      onClick={(e) => toggleDevicesPanel(e.currentTarget)}
      title={title}
      aria-label={title}
      aria-expanded={open}
      className={`bar-tool ${name ? 'bar-device' : ''} ${name || open ? 'is-on' : ''}`}
    >
      <MonitorSpeaker size={16} className={name ? 'text-accent' : undefined} />
      {name && <span className="hidden xl:block truncate text-xs font-medium text-accent">{name}</span>}
    </button>
  )
}

/** On the phone player: which other device plays, in the artist's place. */
export function ElsewhereLine({ children }: { children: ReactNode }): JSX.Element {
  const name = useElsewhereName()
  return name ? <p className="text-footnote text-accent truncate">Playing on {name}</p> : <>{children}</>
}

/** The phone player's way to the devices, while another one plays. */
export function ElsewhereButton(): JSX.Element | null {
  const name = useElsewhereName()
  if (!name) return null
  return (
    <button
      onClick={() => toggleDevicesPanel()}
      aria-label={`Playing on ${name}. Your devices`}
      className="w-10 h-11 rounded-full flex items-center justify-center text-accent active:bg-[var(--fill)] transition-colors"
    >
      <MonitorSpeaker size={20} />
    </button>
  )
}

/** The same button for WRLD's own controls, which draw in the cover's colors. */
export function DevicesPlainButton({ size, color }: { size: number; color: string }): JSX.Element | null {
  const available = useDevicesAvailable()
  const name = useElsewhereName()
  if (!available) return null
  const title = name ? `Playing on ${name}` : 'Your devices'
  return (
    <button
      onClick={(e) => toggleDevicesPanel(e.currentTarget)}
      title={title}
      aria-label={title}
      className="shrink-0 transition-opacity hover:opacity-70"
      style={{ color: name ? 'var(--accent)' : color }}
    >
      <MonitorSpeaker size={size} />
    </button>
  )
}
