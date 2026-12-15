import { isPrimaryChannelSlug } from './useChannelRoles'
import { isChannelContributor, isChannelEditor, isChannelManager } from '../lib/userApi'
import type { AccountUser } from '../lib/userApi'
import type { JWApiChannel } from '../lib/juicewrldApi'

export interface StaffRoles {
  isPrimary: boolean
  isContributor: boolean
  isEditor: boolean
  isManager: boolean
  isAdmin: boolean
  canReviewReports: boolean
  canReviewStaff: boolean
  /** Approve/deny proposals from the user's own lists: staff review rights,
   *  and an admin also needs 2FA on (the server refuses otherwise). */
  canReviewProposals: boolean
}

// Wraps userApi's per-channel role helpers so the same
// isPrimaryChannelSlug + isChannelContributor/Manager + canReviewReports/
// canReviewStaff pattern isn't hand-rolled in EditorProfileView.desktop.tsx,
// EditorProfileView.mobile.tsx, and AdminPage.desktop.tsx/.mobile.tsx.
//
// canReviewReports is song report review, which the server gives trusted
// accounts (managers of the primary channel) and admins - not channel-scoped
// to activeChannel. isEditor/isContributor now mean "can propose" (the roles
// are retired); review rights are isManager/canReviewStaff.
export function useStaffRoles(
  account: AccountUser | null,
  activeChannel: string | null | undefined,
  channels: JWApiChannel[],
): StaffRoles {
  const isPrimary = isPrimaryChannelSlug(channels, activeChannel)
  const isContributor = isChannelContributor(account, activeChannel, isPrimary)
  const isEditor = isChannelEditor(account, activeChannel, isPrimary)
  const isManager = isChannelManager(account, activeChannel, isPrimary)
  const isAdmin = !!account?.is_administrator
  const canReviewReports = isChannelManager(account, channels.find((c) => c.is_primary)?.slug, true)
  const canReviewStaff = isAdmin || isManager
  const canReviewProposals = canReviewStaff && !(isAdmin && !account?.otp_enabled)

  return { isPrimary, isContributor, isEditor, isManager, isAdmin, canReviewReports, canReviewStaff, canReviewProposals }
}
