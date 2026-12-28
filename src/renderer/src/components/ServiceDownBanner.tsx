import { API_HOST } from '../lib/apiServers'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Copy, Gamepad2, ShieldAlert, X, XCircle } from 'lucide-react'
import { useStorePick } from '../store/useStore'
import { IS_ELECTRON } from '../lib/platform'
import { ipBlockText, useServiceStatus } from '../lib/serviceStatus'
import { copyText } from '../lib/clipboard'
import { showAppToast } from '../lib/appToast'
import { openRunnerGame } from '../lib/runnerGame'
import { DISCORD_INVITE_URL } from '../lib/userApi'

/** How long the whole notice stays before it folds into the title strip. */
const OPEN_MS = 9000

// Shown across the top of the main window while juicewrldapi.com is down
// or refuses this network (lib/serviceStatus decides that). It lies over page
// titles and tabs, so after a moment it folds into a small pill in the title
// strip; a click unfolds it. Dismissing hides it for this outage only;
// the next one shows it again. Not shown on the Status page, which says the
// same thing in full.
export default function ServiceDownBanner(): JSX.Element | null {
  const { activeView, setActiveView } = useStorePick('activeView', 'setActiveView')
  const status = useServiceStatus()
  const outageStart = status.downSince
  const [dismissed, setDismissed] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now())
  const [open, setOpen] = useState(true)
  const [held, setHeld] = useState(false)

  const blocked = status.state === 'blocked'
  const show = (status.state === 'down' || blocked) && dismissed !== outageStart && activeView !== 'status'

  useEffect(() => {
    if (!show) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [show])

  useEffect(() => { setOpen(true); setHeld(false) }, [outageStart, blocked])
  useEffect(() => {
    if (!show || !open || held) return
    const id = setTimeout(() => setOpen(false), OPEN_MS)
    return () => clearTimeout(id)
  }, [show, open, held, outageStart])

  if (!show) return null

  const next = status.nextCheckAt ? Math.max(0, Math.ceil((status.nextCheckAt - now) / 1000)) : null
  const which = ipBlockText(status.block)
  const retry = status.checking ? 'Checking…' : next != null ? `Checking again in ${next} s` : ''
  const lead = IS_ELECTRON ? 'Downloads and local files still play.' : 'Pages you’ve opened show their last copy.'

  if (!open) {
    return createPortal(
      <div
        className="fixed inset-x-0 z-[240] flex justify-center pointer-events-none px-3"
        style={{ top: IS_ELECTRON ? 4 : 'calc(env(safe-area-inset-top, 0px) + 4px)' }}
      >
        <button
          onClick={() => setOpen(true)}
          title={retry || undefined}
          className="titlebar-no-drag pointer-events-auto relative h-6 px-2.5 inline-flex items-center gap-1.5 rounded-full glass-thick glass-specular text-xs text-text-secondary hover:text-text-primary animate-fade-in"
        >
          <span className={`w-1.5 h-1.5 rounded-full ${blocked ? 'bg-amber-400' : 'bg-red-400'}`} />
          {blocked ? 'Your network is blocked' : `${API_HOST} is down`}
        </button>
      </div>,
      document.body,
    )
  }

  return createPortal(
    <div
      className="fixed inset-x-0 z-[240] flex justify-center pointer-events-none px-3"
      style={{ top: IS_ELECTRON ? 44 : 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
    >
      <div
        role="status"
        onMouseEnter={() => setHeld(true)}
        onMouseLeave={() => setHeld(false)}
        className="pointer-events-auto relative flex max-sm:flex-wrap items-center gap-x-3 gap-y-2.5 pl-3.5 pr-2 py-2.5 rounded-2xl glass-thick glass-specular text-sm max-w-[min(560px,100%)] animate-status-banner-in"
      >
        {blocked ? <ShieldAlert size={18} className="text-amber-400 shrink-0" /> : <XCircle size={18} className="text-red-400 shrink-0" />}
        <div className="min-w-0 max-sm:flex-1">
          <p className="text-text-primary font-medium leading-tight">{blocked ? `Your network is blocked from ${API_HOST}` : `${API_HOST} is down`}</p>
          <p className="text-text-secondary text-xs mt-0.5">{blocked ? 'A VPN or shared network can cause this. Ask on Discord to have it lifted' + (which ? ' and send them this:' : '.') : lead}{retry && !which ? ` ${retry}.` : ''}</p>
          {which && (
            <button
              onClick={() => { copyText(which).then(() => showAppToast('Copied', { tone: 'info' }), () => showAppToast('Couldn’t copy')) }}
              title="Copy"
              className="mt-1 inline-flex items-center gap-1.5 text-left text-xs font-medium text-text-primary hover:text-accent"
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">{which}</span> <Copy size={12} className="shrink-0" />
            </button>
          )}
          {which && retry && <p className="text-text-muted text-xs mt-0.5">{retry}</p>}
        </div>
        {/* On a phone the buttons get a row of their own, or they squeeze the text into a sliver. */}
        <div className="shrink-0 flex items-center gap-3 max-sm:order-last max-sm:w-full max-sm:pl-[30px]">
          {blocked ? (
            <button
              onClick={() => window.open(DISCORD_INVITE_URL, '_blank', 'noopener,noreferrer')}
              className="shrink-0 px-2.5 py-1 rounded-lg bg-[var(--fill)] text-text-primary text-xs font-medium hover:bg-[var(--fill-strong)]"
            >
              Discord
            </button>
          ) : (
            <button
              onClick={openRunnerGame}
              title="Play Offline Run while you wait"
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--fill)] text-text-primary text-xs font-medium hover:bg-[var(--fill-strong)]"
            >
              <Gamepad2 size={13} /> Play
            </button>
          )}
          <button
            onClick={() => setActiveView('status')}
            className="shrink-0 px-2.5 py-1 rounded-lg bg-accent text-white text-xs font-medium hover:opacity-90"
          >
            Status
          </button>
        </div>
        <button onClick={() => setDismissed(outageStart)} title="Hide" aria-label="Hide" className="p-1 rounded-md text-text-muted hover:text-text-primary shrink-0">
          <X size={14} />
        </button>
      </div>
    </div>,
    document.body,
  )
}
