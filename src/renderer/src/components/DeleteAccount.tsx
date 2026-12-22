import { useState } from 'react'
import { Loader2, Trash2 } from 'lucide-react'
import { useStore } from '../store/useStore'
import { DELETE_ACCOUNT_PHRASE, deleteAccount } from '../lib/userApi'
import { errorMessage } from '../lib/format'
import { PasswordField } from './credentialFields'
import { showAppToast } from '../lib/appToast'

// Settings → Account → Sign-in & security, last group (desktop and phones).
// Folded until asked for; the server checks the same phrase, the password and
// the 2FA code (backend docs/08-accounts.md, "Delete your account").
export default function DeleteAccount(): JSX.Element {
  const account = useStore((s) => s.account)!
  const logoutAccount = useStore((s) => s.logoutAccount)
  const [open, setOpen] = useState(false)
  const [phrase, setPhrase] = useState('')
  const [password, setPassword] = useState('')
  const [otp, setOtp] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (account.is_administrator) {
    return (
      <p className="py-3 text-text-muted text-xs">
        Administrators can&apos;t delete their account. Ask another administrator to remove your role first.
      </p>
    )
  }

  const ready = phrase.trim().toLowerCase() === DELETE_ACCOUNT_PHRASE
    && (!account.has_password || !!password)
    && (!account.otp_enabled || otp.trim().length >= 6)

  const cancel = (): void => {
    setOpen(false); setPhrase(''); setPassword(''); setOtp(''); setError('')
  }

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!ready || busy) return
    setBusy(true)
    setError('')
    try {
      await deleteAccount({
        ...(account.has_password ? { password } : {}),
        ...(account.otp_enabled ? { otp: otp.trim() } : {}),
      })
      await logoutAccount()
      showAppToast('Your account was deleted.')
    } catch (err) {
      setError(errorMessage(err, 'Could not delete the account.'))
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full flex items-center gap-2.5 py-3 text-left text-red-400 text-sm font-medium hover:text-red-300 transition-colors"
      >
        <span className="w-6 h-6 rounded-md flex items-center justify-center shrink-0 bg-red-500">
          <Trash2 size={13} className="text-white" strokeWidth={2.25} />
        </span>
        Delete account…
      </button>
    )
  }

  return (
    <form onSubmit={submit} className="py-3 flex flex-col gap-2.5">
      <p className="text-text-secondary text-xs leading-relaxed">
        This deletes your account and everything on it: playlists, liked songs, settings, listening history,
        proposals, API keys and passkeys. Every device is signed out. It can&apos;t be undone.
      </p>
      <label className="flex flex-col gap-1">
        <span className="text-text-muted text-[11px]">Type <b className="text-text-secondary">{DELETE_ACCOUNT_PHRASE}</b> to confirm</span>
        <input
          type="text"
          value={phrase}
          onChange={(e) => setPhrase(e.target.value)}
          disabled={busy}
          autoFocus
          autoComplete="off"
          spellCheck={false}
          className="w-full h-9 px-3 rounded-lg bg-[var(--fill)] text-sm text-text-primary placeholder:text-text-muted outline-none focus:ring-1 focus:ring-red-400/60"
        />
      </label>
      {account.has_password && (
        <PasswordField value={password} onChange={setPassword} placeholder="Your password" autoComplete="current-password" disabled={busy} />
      )}
      {account.otp_enabled && (
        <input
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="2FA code"
          value={otp}
          onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 8))}
          disabled={busy}
          className="w-full h-9 px-3 rounded-lg bg-[var(--fill)] text-sm text-text-primary placeholder:text-text-muted outline-none focus:ring-1 focus:ring-red-400/60"
        />
      )}
      {error && <p className="text-red-400 text-xs">{error}</p>}
      <div className="flex items-center justify-end gap-2 pt-1">
        <button type="button" onClick={cancel} disabled={busy} className="px-3.5 py-1.5 rounded-full text-xs font-medium text-text-secondary hover:text-text-primary bg-[var(--fill)] transition-colors">
          Cancel
        </button>
        <button
          type="submit"
          disabled={!ready || busy}
          className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold text-white bg-red-500 hover:bg-red-600 disabled:opacity-40 disabled:pointer-events-none transition-colors"
        >
          {busy ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
          Delete my account
        </button>
      </div>
    </form>
  )
}
