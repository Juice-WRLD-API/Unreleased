import { MotionOverlay } from './MotionOverlay'
import { useCallback, useEffect, useState } from 'react'
import { ShieldCheck, Loader2 } from 'lucide-react'
import { useStore } from '../store/useStore'
import * as userApi from '../lib/userApi'
import { CATCH_UP_GRACE_MS, notificationsConnected, subscribeNotifications } from '../lib/notificationSocket'
import type { PendingLoginApproval } from '../lib/userApi'
import { ApiError } from '../lib/apiClient'


/** Shown on an already-signed-in device when another device is logging in and asked for approval. */
export default function LoginApprovalPrompt(): JSX.Element | null {
  const signedIn = useStore((s) => !!s.account)
  const [pending, setPending] = useState<PendingLoginApproval[]>([])
  const [busy, setBusy] = useState(false)
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!signedIn) { setPending([]); return }
    let cancelled = false
    const tick = (): void => {
      if (document.hidden) return
      userApi.listLoginApprovals().then((list) => { if (!cancelled) setPending(list) }).catch(() => undefined)
    }
    // The notifications socket pushes a frame the moment a request is created.
    // No timer: we catch up by refetching on every (re)connect and when the
    // tab becomes visible again, which covers anything missed while offline.
    // The first connect is the initial fetch too; fetch here only when the
    // socket is already up or doesn't come up in time.
    let caughtUp = false
    const catchUp = (): void => { caughtUp = true; tick() }
    const unsubscribe = subscribeNotifications(
      (frame) => { if (/login[_-]?approval/i.test(frame.type)) tick() },
      catchUp,
    )
    if (notificationsConnected()) catchUp()
    const fallback = window.setTimeout(() => { if (!caughtUp) tick() }, CATCH_UP_GRACE_MS)
    document.addEventListener('visibilitychange', tick)
    return () => { cancelled = true; unsubscribe(); window.clearTimeout(fallback); document.removeEventListener('visibilitychange', tick) }
  }, [signedIn])

  const decide = useCallback(async (id: string, decision: 'approve' | 'deny', code?: string) => {
    setBusy(true)
    setError(null)
    try {
      await userApi.decideLoginApproval(id, decision, code)
    } catch (err) {
      // A wrong code leaves the request open for another try; anything else
      // (expired, denied after too many tries) drops it.
      if (decision === 'approve' && code && err instanceof ApiError && err.status === 400 && !/denied/i.test(err.message)) {
        setError(err.message)
        setTyped('')
        setBusy(false)
        return
      }
    }
    setPending((list) => list.filter((p) => p.id !== id))
    setTyped('')
    setBusy(false)
  }, [])

  const req = pending[0]
  if (!signedIn || !req) return null
  const mustType = !req.code || req.code_required === true

  return (
    <MotionOverlay className="fixed inset-0 z-[60] flex items-end md:items-center justify-center glass-scrim p-0 md:p-4">
      <div className="relative modal-glass w-full md:max-w-sm bg-surface border border-[var(--border)] rounded-t-2xl md:rounded-2xl shadow-2xl p-5 space-y-4">
        <div className="flex items-center gap-2 text-text-primary text-sm font-semibold">
          <ShieldCheck size={18} className="text-accent" /> Approve this login?
        </div>
        <p className="text-xs text-text-secondary leading-relaxed">
          {mustType
            ? 'Someone entered your password on another device. To approve, type the number shown on the screen you’re signing in to.'
            : 'Someone entered your password on another device. Approve only if the code below matches the one on the screen you’re signing in to.'}
        </p>
        {mustType ? (
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value.replace(/\D/g, '').slice(0, 4))}
            inputMode="numeric"
            autoFocus
            placeholder="Code"
            aria-label="Code shown on the new device"
            className="w-full text-center text-3xl font-bold tracking-widest py-2 rounded-xl bg-[var(--fill)] text-text-primary outline-none"
          />
        ) : (
          <div className="text-center text-4xl font-bold tracking-widest text-text-primary">{req.code}</div>
        )}
        {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
        <div className="text-[11px] text-text-muted break-words">
          {req.ip ? `${req.ip} · ` : ''}{req.user_agent || 'Unknown device'}
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => decide(req.id, 'deny')}
            disabled={busy}
            className="flex-1 py-2.5 rounded-xl border border-[var(--border)] text-text-primary text-sm font-semibold hover:bg-white/5 disabled:opacity-60"
          >
            Deny
          </button>
          <button
            onClick={() => decide(req.id, 'approve', mustType ? typed : undefined)}
            disabled={busy || (mustType && !typed)}
            className="flex-1 py-2.5 rounded-xl bg-accent text-white text-sm font-semibold hover:opacity-90 disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {busy && <Loader2 size={14} className="animate-spin" />} Approve
          </button>
        </div>
      </div>
    </MotionOverlay>
  )
}
