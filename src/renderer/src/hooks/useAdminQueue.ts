// Extracts AdminPage's load() effect, tab state, per-tab refresh keys/data,
// and the pendingApps/pendingProps/pendingReports/fullNav/nav derivation -
// the highest-leverage extraction in the rewrite given the near-total
// hook-name overlap already observed between AdminPage.desktop.tsx and
// .mobile.tsx.
//
// Desktop and mobile differ in two real ways that this hook preserves via
// its options rather than papering over:
//   1. The top-level load() gate. Desktop allows managers in (canLoad =
//      isFullAdmin || isManager) so they can load the Song edits queue too;
//      mobile only allows load() to run for full admins (canLoad = isAdmin),
//      because mobile forces managers onto the Comp files tab exclusively
//      (see forceTab below) and that tab fetches its own data independently
//      inside CompProposalsTab.mobile - it was never fed by this hook.
//   2. Which tabs a manager's nav shows: desktop gives managers both
//      "Song edits" and "Comp files" (managerNavIds), mobile gives managers
//      only "Comp files". Both are deliberate, pre-existing differences -
//      not something to unify here.
import { useCallback, useEffect, useRef, useState } from 'react'
import * as userApi from '../lib/userApi'
import { getSecurityFlagCount } from '../lib/ipBlocklistApi'
import { CONTRIBUTOR_ENABLED } from '../lib/userApi'
import type { AdminUser, EditorApplication, ProposalStatus, SongEditProposal } from '../lib/userApi'
import * as reportsApi from '../lib/reportsApi'
import type { FeedbackRow, SongReportRow, SongReportStatus } from '../lib/reportsApi'
import { adminCoverArtCounts } from '../lib/coverArtApi'
import { adminCommunityEditCounts } from '../lib/communityEditsApi'
import { adminFootageCounts } from '../lib/footageSubmissionsApi'
import { getLoreSuggestionCounts } from '../lib/loreApi'
import { getFootageProposals } from '../lib/wrldFootageApi'
import { useStrictModeSafeEffect } from './useStrictModeSafeEffect'
import { errorMessage } from '../lib/format'

export type AdminTab = 'proposals' | 'cover-art' | 'community-edits' | 'lore-suggestions' | 'comp-proposals' | 'comp-replace' | 'applications' | 'reports' | 'feedback' | 'users' | 'stats' | 'channels' | 'news-channels' | 'eras' | 'cdn-nodes' | 'beta' | 'lyrics' | 'thanks' | 'wrld-footage' | 'footage-proposals' | 'group-buys' | 'person-fixes' | 'annotations' | 'song-links' | 'ip-blocklist' | 'api-keys' | 'snippet-fixes' | 'cover-fixes' | 'footage-submissions' | 'support-bot' | 'logs'

// Deep-link paths for the standalone (non-embedded) admin console - each
// section its own top-level URL instead of one flat "/admin" for every tab.
// 'proposals' keeps the existing "/admin" as its path (that's the section
// that's been there since before per-tab deep links existed); 'stats' is
// left unmapped since nothing in the UI links to it anymore (falls back to
// "/admin" like an unrecognized tab would).
export const ADMIN_TAB_PATHS: Partial<Record<AdminTab, string>> = {
  proposals: '/admin',
  'cover-art': '/cover-art',
  'community-edits': '/community-edits',
  'lore-suggestions': '/lore-suggestions',
  'comp-proposals': '/comp-files',
  'comp-replace': '/comp-replace',
  applications: '/applications',
  reports: '/reports',
  feedback: '/feedback',
  users: '/users',
  channels: '/channels',
  'news-channels': '/news-channels',
  eras: '/eras',
  'cdn-nodes': '/cdn-nodes',
  beta: '/beta',
  lyrics: '/lyrics-gen',
  thanks: '/admin-thanks',
  'wrld-footage': '/admin-wrld-footage',
  'footage-proposals': '/footage-clips',
  'group-buys': '/admin-group-buys',
  'ip-blocklist': '/admin-ip-blocklist',
  'song-links': '/admin-song-links',
  annotations: '/admin-annotations',
  'person-fixes': '/admin-person-fixes',
  'api-keys': '/admin-api-keys',
  'support-bot': '/admin-support-bot',
  'snippet-fixes': '/admin-snippet-fixes',
  'cover-fixes': '/admin-cover-fixes',
  'footage-submissions': '/admin-footage-submissions',
  logs: '/logs',
}

// Reverse of the above, for turning a URL back into a tab on load/back-forward.
export const ADMIN_PATH_TABS: Partial<Record<string, AdminTab>> = Object.fromEntries(
  Object.entries(ADMIN_TAB_PATHS).map(([tab, path]) => [path, tab as AdminTab]),
)

/** Which /feedback/ rows the Feedback tab asks for - '' is everything. */
export type FeedbackFilter = 'human' | 'automated' | ''

export interface AdminNavItem {
  id: AdminTab
  label: string
  iconKey: 'proposals' | 'cover-art' | 'community-edits' | 'lore-suggestions' | 'comp-proposals' | 'comp-replace' | 'applications' | 'reports' | 'feedback' | 'users' | 'stats' | 'channels' | 'news-channels' | 'eras' | 'cdn-nodes' | 'beta' | 'lyrics' | 'thanks' | 'wrld-footage' | 'footage-proposals' | 'group-buys' | 'person-fixes' | 'annotations' | 'song-links' | 'ip-blocklist' | 'api-keys' | 'snippet-fixes' | 'cover-fixes' | 'footage-submissions' | 'support-bot' | 'logs'
  badge?: number
}

export interface UseAdminQueueOptions {
  /** Overall gate for load() - desktop: isFullAdmin || isManager. mobile: isAdmin only. */
  canLoad: boolean
  isFullAdmin: boolean
  /** Desktop gates applications/reports/users/stats fetches on `isFullAdmin &&`
   *  (managers can reach the proposals tab, but not those). Mobile has no such
   *  gate in the body - canLoad already restricted the whole function to
   *  full admins, so pass false here to fetch unconditionally once inside. */
  gateNonProposalTabs: boolean
  activeChannel: string
  initialTab: AdminTab
  /** Mobile-only: forces the tab to a fixed value while `when` is true (handles
   *  account loading in after mount and flipping managerOnly from false to
   *  true). Omit on desktop, which has no equivalent re-forcing effect. */
  forceTab?: { when: boolean; tab: AdminTab }
  /** Tab ids visible to a non-full-admin (manager) in the nav, filtered out of
   *  fullNav. Desktop: ['proposals', 'cover-art', 'comp-proposals']. Mobile:
   *  ['cover-art', 'comp-proposals']. Cover art only appears when
   *  canReviewCoverArt adds it to fullNav. */
  managerNavIds: AdminTab[]
  /** Cover art is reviewed by managers of the primary channel and admins,
   *  whatever channel is active (songs aren't per channel). Hides the tab
   *  and skips its count otherwise. */
  canReviewCoverArt?: boolean
}

export function useAdminQueue(opts: UseAdminQueueOptions) {
  const { canLoad, isFullAdmin, gateNonProposalTabs, activeChannel, initialTab, forceTab, managerNavIds, canReviewCoverArt = false } = opts

  // The Cover art tab loads its own rows; only the pending count for its badge
  // lives here, asked for on its own (?counts=1) so the badge shows before
  // the tab is ever opened. Not gated on canLoad: mobile managers never run
  // this hook's load() (their other queues fetch themselves) but they do
  // review cover art.
  const [pendingCoverArt, setPendingCoverArt] = useState<number | null>(null)
  const [coverArtCountKey, setCoverArtCountKey] = useState(0)
  useEffect(() => {
    if (!canReviewCoverArt) { setPendingCoverArt(null); return }
    let stale = false
    adminCoverArtCounts()
      .then((c) => { if (!stale) setPendingCoverArt(c.pending) })
      .catch(() => { if (!stale) setPendingCoverArt(null) })
    return () => { stale = true }
  }, [canReviewCoverArt, coverArtCountKey])

  // Same for Remixes & edits, which the same reviewers handle.
  const [pendingCommunityEdits, setPendingCommunityEdits] = useState<number | null>(null)
  const [communityEditCountKey, setCommunityEditCountKey] = useState(0)
  useEffect(() => {
    if (!canReviewCoverArt) { setPendingCommunityEdits(null); return }
    let stale = false
    adminCommunityEditCounts()
      .then((c) => { if (!stale) setPendingCommunityEdits(c.pending) })
      .catch(() => { if (!stale) setPendingCommunityEdits(null) })
    return () => { stale = true }
  }, [canReviewCoverArt, communityEditCountKey])

  // New footage people sent in (videos for Files), the same reviewers again.
  const [pendingFootageSubmissions, setPendingFootageSubmissions] = useState<number | null>(null)
  const [footageSubmissionCountKey, setFootageSubmissionCountKey] = useState(0)
  useEffect(() => {
    if (!canLoad || !canReviewCoverArt) { setPendingFootageSubmissions(null); return }
    let stale = false
    adminFootageCounts()
      .then((c) => { if (!stale) setPendingFootageSubmissions(c.pending) })
      .catch(() => { if (!stale) setPendingFootageSubmissions(null) })
    return () => { stale = true }
  }, [canLoad, canReviewCoverArt, footageSubmissionCountKey])

  // WRLD footage clips people suggested, reviewed by the same trusted accounts.
  const [pendingFootage, setPendingFootage] = useState<number | null>(null)
  const [footageCountKey, setFootageCountKey] = useState(0)
  useEffect(() => {
    if (!canLoad || !canReviewCoverArt) { setPendingFootage(null); return }
    let stale = false
    getFootageProposals({ queue: true, limit: 1 })
      .then((page) => { if (!stale) setPendingFootage(page.count) })
      .catch(() => { if (!stale) setPendingFootage(null) })
    return () => { stale = true }
  }, [canLoad, canReviewCoverArt, footageCountKey])

  // Lore suggestions are reviewed by administrators only (the API needs
  // the same rights as editing Lore).
  const [pendingLore, setPendingLore] = useState<number | null>(null)
  const [loreCountKey, setLoreCountKey] = useState(0)
  useEffect(() => {
    if (!isFullAdmin) { setPendingLore(null); return }
    let stale = false
    getLoreSuggestionCounts()
      .then((c) => { if (!stale) setPendingLore(c.pending) })
      .catch(() => { if (!stale) setPendingLore(null) })
    return () => { stale = true }
  }, [isFullAdmin, loreCountKey])

  // Open security flags, for the IP blocklist tab's badge. The tab reports the
  // count itself while it is open (setOpenSecurityFlags).
  const [openSecurityFlags, setOpenSecurityFlags] = useState<number | null>(null)
  useEffect(() => {
    if (!isFullAdmin) { setOpenSecurityFlags(null); return }
    let stale = false
    getSecurityFlagCount()
      .then((c) => { if (!stale) setOpenSecurityFlags(c.open) })
      .catch(() => { if (!stale) setOpenSecurityFlags(null) })
    return () => { stale = true }
  }, [isFullAdmin])

  const [tab, setTab] = useState<AdminTab>(initialTab)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Per-tab, not a single shared counter: bumping it only invalidates the tab
  // that was actually asked to refresh, so pressing refresh on Reports doesn't
  // also force Users (already loaded, filters unchanged) to refetch the next
  // time it's visited.
  const [refreshKeys, setRefreshKeys] = useState<Partial<Record<AdminTab, number>>>({})
  const [applications, setApplications] = useState<EditorApplication[]>([])
  const [propStatus, setPropStatus] = useState<ProposalStatus | ''>('pending')
  const [proposals, setProposals] = useState<SongEditProposal[]>([])
  const [users, setUsers] = useState<AdminUser[]>([])
  const [reportStatus, setReportStatus] = useState<SongReportStatus | ''>('pending')
  const [reports, setReports] = useState<SongReportRow[]>([])
  // 'human' by default: the automated rows are ErrorBoundary crash reports,
  // which would otherwise bury what people actually wrote.
  const [feedbackFilter, setFeedbackFilter] = useState<FeedbackFilter>('human')
  const [feedback, setFeedback] = useState<FeedbackRow[]>([])

  // Only 'proposals' and 'stats' actually query by channel. activeChannel is
  // corrected asynchronously right after mount (it starts from a possibly
  // stale localStorage value until loadChannels() confirms/fixes it), which
  // would otherwise re-run `load` - and refetch tabs like 'users' a second
  // time - for a value change those tabs never used in the first place.
  // Collapsing it to a channel-independent constant for every other tab
  // keeps `load`'s identity stable across that correction.
  const channelDep = (tab === 'proposals' || tab === 'stats') ? activeChannel : ''

  // Identifies "the data this tab should currently be showing" - the status
  // filter it queries by, the channel (only for the two tabs that are
  // channel-scoped), and its own refresh counter. As long as a tab's sig is
  // unchanged from the last time it actually fetched, switching to it (via
  // the nav tab row, a deep link, browser back/forward, etc.) reuses what's
  // already in state instead of refetching - that's what stopped e.g. Users
  // from re-querying every single time it was reselected. A tab's sig only
  // changes when something that should genuinely invalidate its data changes
  // (its own filter, its channel, or its own refresh button), never merely
  // because some other tab became active in between.
  const tabRefreshKey = refreshKeys[tab] ?? 0
  // Only the params the active tab's own query actually reads - e.g. Reports
  // switching status filters must not also mark Users' already-cached sig
  // stale, and vice versa.
  const sig = tab === 'proposals' ? `${propStatus}|${channelDep}|${tabRefreshKey}`
    : tab === 'reports' ? `${reportStatus}|${tabRefreshKey}`
    : tab === 'feedback' ? `${feedbackFilter}|${tabRefreshKey}`
    : tab === 'stats' ? `${channelDep}|${tabRefreshKey}`
    : `${tabRefreshKey}`
  const loadedSigRef = useRef<Partial<Record<AdminTab, string>>>({})

  const load = useCallback(async () => {
    if (!canLoad) return
    setLoading(true); setError(null)
    try {
      if (tab === 'proposals') {
        setProposals(await userApi.adminListProposals(propStatus || undefined, activeChannel))
      } else if ((!gateNonProposalTabs || isFullAdmin) && tab === 'applications') {
        setApplications(await userApi.adminListApplications())
      } else if ((!gateNonProposalTabs || isFullAdmin) && tab === 'reports') {
        setReports(await reportsApi.listSongReports(reportStatus || undefined))
      } else if ((!gateNonProposalTabs || isFullAdmin) && tab === 'feedback') {
        setFeedback(await reportsApi.listFeedback(feedbackFilter === '' ? undefined : feedbackFilter === 'automated'))
      } else if ((!gateNonProposalTabs || isFullAdmin) && (tab === 'users' || tab === 'stats')) {
        setUsers(await userApi.adminListUsers())
        if (tab === 'stats') {
          setApplications(await userApi.adminListApplications())
          setProposals(await userApi.adminListProposals(undefined, activeChannel))
        }
      }
    } catch (e) {
      setError(errorMessage(e, 'Failed to load'))
      // Don't leave the previous channel's/tab's data on screen underneath the
      // error - it's stale and its action buttons (approve/reject etc.) would
      // still be live against the wrong channel context.
      if (tab === 'proposals') setProposals([])
      else if (tab === 'applications') setApplications([])
      else if (tab === 'reports') setReports([])
      else if (tab === 'feedback') setFeedback([])
      else if (tab === 'users' || tab === 'stats') setUsers([])
    }
    finally { setLoading(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- channelDep stands in for activeChannel; see comment above
  }, [tab, canLoad, isFullAdmin, gateNonProposalTabs, propStatus, reportStatus, feedbackFilter, channelDep])

  useStrictModeSafeEffect(() => {
    if (!canLoad) return
    if (loadedSigRef.current[tab] === sig) return
    loadedSigRef.current[tab] = sig
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sig already encodes every input `load` reads for the active tab (see comment above); `load` itself would fire this on every render otherwise.
  }, [tab, sig, canLoad])

  const pendingApps    = applications.filter(a => a.status === 'pending').length
  const pendingProps   = tab !== 'proposals' ? proposals.filter(p => p.status === 'pending').length : 0
  const pendingReports = tab !== 'reports' ? reports.filter(r => r.status === 'pending').length : 0

  const fullNav: AdminNavItem[] = [
    { id: 'proposals',    label: 'Song edits',   iconKey: 'proposals',   badge: pendingProps || undefined },
    ...(canReviewCoverArt ? [
      { id: 'cover-art' as const, label: 'Cover art', iconKey: 'cover-art' as const, badge: pendingCoverArt || undefined },
      { id: 'community-edits' as const, label: 'Remixes & edits', iconKey: 'community-edits' as const, badge: pendingCommunityEdits || undefined },
      { id: 'footage-submissions' as const, label: 'New footage', iconKey: 'footage-submissions' as const, badge: pendingFootageSubmissions || undefined },
      { id: 'group-buys' as const, label: 'Group buys', iconKey: 'group-buys' as const },
      { id: 'footage-proposals' as const, label: 'Footage clips', iconKey: 'footage-proposals' as const, badge: pendingFootage || undefined },
      { id: 'song-links' as const, label: 'Song links', iconKey: 'song-links' as const },
      { id: 'annotations' as const, label: 'Lyric notes', iconKey: 'annotations' as const },
      { id: 'person-fixes' as const, label: 'People fixes', iconKey: 'person-fixes' as const },
      { id: 'snippet-fixes' as const, label: 'Snippet fixes', iconKey: 'snippet-fixes' as const },
      { id: 'cover-fixes' as const, label: 'Cover fixes', iconKey: 'cover-fixes' as const },
    ] : []),
    ...(CONTRIBUTOR_ENABLED ? [
      { id: 'comp-proposals' as const, label: 'Comp files', iconKey: 'comp-proposals' as const },
      { id: 'comp-replace' as const, label: 'Replace comp', iconKey: 'comp-replace' as const },
    ] : []),
    ...(isFullAdmin ? [
      { id: 'lore-suggestions' as const, label: 'Lore suggestions', iconKey: 'lore-suggestions' as const, badge: pendingLore || undefined },
    ] : []),
    { id: 'applications', label: 'Applications', iconKey: 'applications', badge: pendingApps || undefined },
    { id: 'reports',      label: 'Reports',      iconKey: 'reports',      badge: pendingReports || undefined },
    { id: 'feedback',     label: 'Feedback',     iconKey: 'feedback' },
    { id: 'users',        label: 'Users',        iconKey: 'users' },
    { id: 'stats',        label: 'Stats',        iconKey: 'stats' },
    { id: 'channels',     label: 'Channels',     iconKey: 'channels' },
    { id: 'news-channels', label: 'News channels', iconKey: 'news-channels' },
    { id: 'eras',         label: 'Eras',         iconKey: 'eras' },
    { id: 'cdn-nodes',    label: 'CDN nodes',    iconKey: 'cdn-nodes' },
    { id: 'beta',         label: 'Beta',         iconKey: 'beta' },
    { id: 'lyrics',       label: 'Lyrics',       iconKey: 'lyrics' },
    { id: 'thanks',       label: 'Thank you',    iconKey: 'thanks' },
    { id: 'wrld-footage', label: 'WRLD footage', iconKey: 'wrld-footage' },
    { id: 'ip-blocklist', label: 'IP blocklist', iconKey: 'ip-blocklist', badge: openSecurityFlags || undefined },
    { id: 'api-keys',     label: 'API keys',     iconKey: 'api-keys' },
    { id: 'support-bot',  label: 'Support bot',  iconKey: 'support-bot' },
    { id: 'logs',         label: 'Logs',         iconKey: 'logs' },
  ]
  const nav = isFullAdmin ? fullNav : fullNav.filter(n => managerNavIds.includes(n.id))
  // Mobile re-forces a manager off a tab their nav doesn't offer once the
  // account lands (they used to mount on Song edits). A tab the nav does
  // offer, including Cover art opened from the profile tile, stays put.
  const navIds = nav.map(n => n.id).join(',')
  useEffect(() => {
    if (!forceTab?.when || tab === forceTab.tab) return
    if (navIds.split(',').includes(tab)) return
    setTab(forceTab.tab)
  }, [forceTab?.when, forceTab?.tab, tab, navIds])

  return {
    tab, setTab,
    loading,
    error,
    // Scoped to whichever tab is active when called - see the sig comment above.
    refresh: () => setRefreshKeys(k => ({ ...k, [tab]: (k[tab] ?? 0) + 1 })),
    applications, setApplications,
    propStatus, setPropStatus,
    proposals, setProposals,
    users, setUsers,
    reportStatus, setReportStatus,
    reports, setReports,
    feedbackFilter, setFeedbackFilter,
    feedback,
    pendingApps, pendingProps, pendingReports,
    pendingCoverArt,
    refreshCoverArtCount: () => setCoverArtCountKey(k => k + 1),
    pendingCommunityEdits,
    refreshCommunityEditCount: () => setCommunityEditCountKey(k => k + 1),
    pendingFootageSubmissions,
    refreshFootageSubmissionCount: () => setFootageSubmissionCountKey(k => k + 1),
    openSecurityFlags, setOpenSecurityFlags,
    pendingLore,
    refreshLoreCount: () => setLoreCountKey(k => k + 1),
    pendingFootage,
    refreshFootageCount: () => setFootageCountKey(k => k + 1),
    fullNav, nav,
  }
}
