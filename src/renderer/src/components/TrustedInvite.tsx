import { MessageCircle, ShieldCheck, Ban, LogIn } from 'lucide-react'
import { DISCORD_INVITE_URL, type AccountUser } from '../lib/userApi'
import { useStore } from '../store/useStore'
import { IS_MOBILE } from '../lib/platform'

/** Where "Apply" used to be. Anyone signed in proposes; trusted reviewers are
 *  picked by the team, and people ask for it on the Discord server. */
export function TrustedInvite({ className = '' }: { className?: string }): JSX.Element {
  return (
    <div className={`rounded-2xl ${IS_MOBILE ? 'glass-card relative' : 'bg-[var(--fill)]'} px-4 py-3.5 flex items-start gap-3 ${className}`}>
      <div className="w-9 h-9 rounded-xl bg-accent/10 flex items-center justify-center shrink-0">
        <ShieldCheck size={17} className="text-accent" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-text-primary">Want to approve edits?</p>
        <p className="text-xs text-text-muted mt-0.5 leading-relaxed">
          Trusted reviewers are picked by the team. Contact us on the Discord server.
        </p>
        <a
          href={DISCORD_INVITE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 mt-2 text-xs font-medium text-accent hover:underline"
        >
          <MessageCircle size={13} /> Join the Discord server
        </a>
      </div>
    </div>
  )
}

/** Shown instead of a propose form to an account an administrator blocked. */
export function ProposalsBlocked({ account }: { account: AccountUser | null }): JSX.Element {
  const reason = account?.proposals_blocked_reason?.trim()
  return (
    <div className="flex-1 min-w-0 flex flex-col items-center justify-center h-full gap-3 px-6 text-center">
      <Ban size={30} className="text-text-muted opacity-50" />
      <p className="text-sm font-semibold text-text-primary">You can't suggest edits right now</p>
      <p className="text-xs text-text-muted max-w-xs leading-relaxed">
        An administrator stopped this account from sending proposals.
        {reason ? <> Reason: <span className="italic">{reason}</span></> : null}
      </p>
      <a
        href={DISCORD_INVITE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"
      >
        <MessageCircle size={13} /> Ask about it on the Discord server
      </a>
    </div>
  )
}

/** Signed-out stand-in for a propose form. */
export function SignInToSuggest({ detail }: { detail?: string }): JSX.Element {
  return (
    <div className="flex-1 min-w-0 flex flex-col items-center justify-center h-full gap-4 px-6 text-center">
      <LogIn size={30} className="text-text-muted opacity-50" />
      <div className="space-y-1.5">
        <p className="text-sm font-semibold text-text-primary">Sign in to suggest an edit</p>
        {detail && <p className="text-xs text-text-muted max-w-xs">{detail}</p>}
      </div>
      <button
        onClick={() => useStore.getState().setShowUserAuth(true)}
        className="px-4 py-2 rounded-xl bg-accent text-white text-sm font-semibold hover:bg-accent/90 transition-colors"
      >
        Sign in
      </button>
    </div>
  )
}
