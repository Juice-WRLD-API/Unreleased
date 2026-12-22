import { useState } from 'react'
import { MonitorSmartphone, Loader2 } from 'lucide-react'
import { MotionOverlay } from './MotionOverlay'
import { useStore } from '../store/useStore'
import { approveAppLogin, cancelAppLogin, clearAppLogin, type AppLoginRequest } from '../lib/appLogin'

/** Shown on the website when the desktop app asked to sign in through it. */
export default function AppLoginPrompt({ request, onClose }: { request: AppLoginRequest; onClose: () => void }): JSX.Element | null {
  const account = useStore((s) => s.account)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!account) return null

  const leaveFor = (url: string): void => {
    clearAppLogin()
    onClose()
    window.location.href = url
  }

  const approve = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      leaveFor(await approveAppLogin(request))
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Could not sign the app in. Try again.')
      setBusy(false)
    }
  }

  return (
    <MotionOverlay className="fixed inset-0 z-[60] flex items-end md:items-center justify-center glass-scrim p-0 md:p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="app-login-title" className="relative modal-glass w-full md:max-w-sm bg-surface border border-[var(--border)] rounded-t-2xl md:rounded-2xl shadow-2xl p-5 space-y-4">
        <div id="app-login-title" className="flex items-center gap-2 text-text-primary text-sm font-semibold">
          <MonitorSmartphone size={18} className="text-accent" /> Sign in to the desktop app?
        </div>
        <p className="text-xs text-text-secondary leading-relaxed">
          The Unreleased app on this computer will be signed in as{' '}
          <span className="font-semibold text-text-primary break-words">{account.display_name || account.username}</span>.
          Continue only if you just started this from the app.
        </p>
        {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
        <div className="flex gap-2">
          <button
            onClick={() => leaveFor(cancelAppLogin(request))}
            disabled={busy}
            className="flex-1 py-2.5 rounded-xl border border-[var(--border)] text-text-primary text-sm font-semibold hover:bg-white/5 disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            onClick={() => void approve()}
            disabled={busy}
            autoFocus
            className="flex-1 py-2.5 rounded-xl bg-accent text-white text-sm font-semibold hover:opacity-90 disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {busy && <Loader2 size={14} className="animate-spin" />} Continue
          </button>
        </div>
      </div>
    </MotionOverlay>
  )
}
