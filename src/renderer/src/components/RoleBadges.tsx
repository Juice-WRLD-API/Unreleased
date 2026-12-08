// Admin/Trusted badge cluster: Admin = accent, Trusted = amber, Blocked = red.
// The editor and contributor roles are retired (anyone signed in proposes),
// so they get no badge. "Trusted" is the manager role under its UI name.
//
// Callers pass raw booleans (not pre-subtracted) - this component owns the
// "don't show Trusted once Admin is already shown" precedence.
export interface RoleBadgesProps {
  isAdmin: boolean
  isTrusted: boolean
  /** Blocked from proposing (admin views only). */
  isBlocked?: boolean
}

const BADGE = 'px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide shrink-0'

export default function RoleBadges({ isAdmin, isTrusted, isBlocked }: RoleBadgesProps): JSX.Element {
  return (
    <>
      {isAdmin && (
        <span className={`${BADGE} bg-accent/15 text-accent`}>Admin</span>
      )}
      {isTrusted && !isAdmin && (
        <span className={`${BADGE} bg-amber-500/15 text-amber-400`}>Trusted</span>
      )}
      {isBlocked && (
        <span className={`${BADGE} bg-red-500/15 text-red-400`} title="Blocked from proposing">Blocked</span>
      )}
    </>
  )
}
