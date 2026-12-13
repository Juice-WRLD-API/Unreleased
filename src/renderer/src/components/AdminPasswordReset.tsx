import { useEffect, useState } from 'react'
import { Check, Copy, Loader2 } from 'lucide-react'
import { adminResetUserPassword, type AdminUser } from '../lib/userApi'
import { copyText } from '../lib/clipboard'
import { showAppToast } from '../lib/appToast'
import { errorMessage } from '../lib/format'

type Target = Pick<AdminUser, 'user_id' | 'username' | 'role' | 'username_chosen' | 'has_password'>

/** Admin reset of someone's password, for a person locked out of their
 *  account. The server signs every session of theirs out and refuses
 *  administrators and your own account, so the caller only shows this where
 *  it can act. Not optimistic: it replaces a credential. */
export default function AdminPasswordReset({ user, onReset }: {
  user: Target
  onReset?: (updated: AdminUser) => void
}): JSX.Element | null {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<{ password: string; signedOut: number } | null>(null)
  const [copied, setCopied] = useState(false)

  // A different user in the same panel starts clean; the shown password must not carry over.
  useEffect(() => {
    setOpen(false); setTyped(''); setError(''); setResult(null); setCopied(false)
  }, [user.user_id])

  if (user.role === 'administrator') return null

  const submit = async (password?: string): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      const res = await adminResetUserPassword(user.user_id, password)
      setResult({ password: res.temporary_password ?? password ?? '', signedOut: res.signed_out })
      setTyped('')
      setOpen(false)
      onReset?.(res.user)
    } catch (e) {
      setError(errorMessage(e, "Couldn't reset the password"))
    } finally {
      setBusy(false)
    }
  }

  const copy = (): void => {
    if (!result) return
    copyText(result.password).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    }).catch(() => showAppToast("Couldn't copy"))
  }

  const hint = user.username_chosen === false
    ? 'No username yet, so a password can’t sign them in; they sign in with Discord'
    : `${user.has_password === undefined ? '' : user.has_password ? 'Has a password. ' : 'No password yet. '}Signs them out on every device`

  return (
    <div className="space-y-1.5 mb-3">
      <p className="text-[10px] font-bold uppercase tracking-widest text-text-muted">Password</p>
      <div className="flex items-center justify-between gap-2 text-sm text-text-secondary">
        <span className="min-w-0">
          Reset password
          <span className="block text-[11px] text-text-muted">{hint}</span>
        </span>
        {user.username_chosen !== false && !open && (
          <button type="button" onClick={() => { setOpen(true); setResult(null) }}
            className="shrink-0 rounded-lg bg-[var(--fill)] px-2.5 py-1 text-xs font-semibold text-text-primary hover:bg-[var(--fill-strong)]">
            Reset…
          </button>
        )}
      </div>

      {open && (
        <form className="space-y-1.5 pl-3 text-xs"
          onSubmit={(e) => { e.preventDefault(); if (typed.trim() && !busy) void submit(typed) }}>
          <div className="flex items-center gap-2">
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="New password, or generate one"
              aria-label={`New password for ${user.username}`}
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              className="min-w-0 flex-1 rounded-lg bg-[var(--fill)] px-2 py-1 font-mono text-text-primary outline-none focus:ring-1 focus:ring-accent"
            />
            {typed.trim() ? (
              <button type="submit" disabled={busy}
                className="shrink-0 rounded-lg bg-red-500 px-2.5 py-1 font-semibold text-white hover:bg-red-400 disabled:opacity-60">
                {busy ? <Loader2 size={12} className="animate-spin" /> : 'Set'}
              </button>
            ) : (
              <button type="button" disabled={busy} onClick={() => void submit()}
                className="shrink-0 rounded-lg bg-red-500 px-2.5 py-1 font-semibold text-white hover:bg-red-400 disabled:opacity-60">
                {busy ? <Loader2 size={12} className="animate-spin" /> : 'Generate'}
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => { setOpen(false); setTyped(''); setError('') }}
              className="shrink-0 rounded-lg px-2 py-1 text-text-muted hover:text-text-primary">
              Cancel
            </button>
          </div>
          {error && <p className="text-[11px] text-red-400">{error}</p>}
        </form>
      )}

      {result && (
        <div className="ml-3 space-y-1 rounded-lg bg-[var(--fill)] px-2.5 py-2 text-xs">
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 select-all truncate font-mono text-[13px] text-text-primary">{result.password}</code>
            <button type="button" onClick={copy} aria-label="Copy password"
              className="shrink-0 rounded-md p-1 text-text-muted hover:text-text-primary">
              {copied ? <Check size={13} /> : <Copy size={13} />}
            </button>
            <button type="button" onClick={() => setResult(null)}
              className="shrink-0 rounded-md px-1.5 py-0.5 text-text-muted hover:text-text-primary">
              Done
            </button>
          </div>
          <p className="text-[11px] text-text-muted">
            Send this to {user.username} privately; it won’t be shown again.
            {result.signedOut > 0 ? ` Signed out of ${result.signedOut} session${result.signedOut === 1 ? '' : 's'}.` : ''}
          </p>
        </div>
      )}
    </div>
  )
}
