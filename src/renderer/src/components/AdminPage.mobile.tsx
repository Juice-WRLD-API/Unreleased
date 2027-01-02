import { useState, memo, useEffect, useMemo, useRef } from 'react'
import {
  ChevronLeft, Users, Clock, CheckCircle, XCircle, ShieldCheck, BarChart2,
  Loader2, RefreshCw, FileEdit, KeyRound, Check, AlertCircle, RotateCcw,
  ChevronDown, ChevronUp, Shield, MessageSquare, Calendar,
  Hash, Plus, UserCheck, FileCheck, Activity, Pencil, X as XIcon, ChevronDown as ChevronDownIcon,
  Play, History,
} from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import { displayName } from '../store/chatStore'
import { discordHandle, errorMessage } from '../lib/format'
import * as userApi from '../lib/userApi'
import type { EditorApplication, SongEditProposal, AdminUser, ProposalStatus } from '../lib/userApi'
import { apiFetch, songToTrack } from '../lib/juicewrldApi'
import type { JWApiSong } from '../lib/juicewrldApi'
import {
  relativeTime, shortDate, STATUS_STYLE, StatusChip, Avatar, Empty, AppSection,
  QueueSearch, ProposalDiff,
} from './adminShared'
import ReportsTab from './ReportsTab.mobile'
import FeedbackTab from './FeedbackTab'
import CompProposalsTab from './CompProposalsTab.mobile'
import CoverArtTab from './CoverArtTab'
import ArtistFolderField from './ArtistFolderField'
import CommunityEditsTab from './CommunityEditsTab'
import FootageSubmissionsTab from './FootageSubmissionsTab'
import LoreSuggestionsTab from './LoreSuggestionsTab'
import ChannelsTab from './ChannelsTab.mobile'
import NewsChannelsTab from './NewsChannelsTab'
import EraTab from './EraTab.mobile'
import CdnNodesTab from './CdnNodesTab.mobile'
import LogsTab from './LogsTab'
import LyricsGenAdminTab from './LyricsGenAdminTab'
import ThanksAdminTab from './ThanksAdminTab'
import WrldFootageAdminTab from './WrldFootageAdminTab'
import GroupBuyProposalsTab from './GroupBuyProposalsTab'
import FootageProposalsTab from './FootageProposalsTab'
import IpBlocklistAdminTab from './IpBlocklistAdminTab'
import SongLinksAdminTab from './SongLinksAdminTab'
import LyricAnnotationsAdminTab from './LyricAnnotationsAdminTab'
import PersonSuggestionsTab from './PersonSuggestionsTab'
import ApiKeysAdminTab from './ApiKeysAdminTab'
import SupportBotAdminTab from './SupportBotAdminTab'
import SnippetSuggestionsTab from './SnippetSuggestionsTab'
import CoverSuggestionsTab from './CoverSuggestionsTab'
import { UserName } from './queueMenus'
import { useBackToClose } from '../hooks/useBackToClose'
import { useStaffRoles } from '../hooks/useStaffRoles'
import { useCanManage } from '../hooks/useChannelRoles'
import { useAdminQueue, type AdminTab } from '../hooks/useAdminQueue'
import { useOtpGate } from '../hooks/useOtpGate'
import { useVisitedTabs } from '../hooks/useVisitedTabs'
import { useReviseProposalForm } from '../hooks/useReviseProposalForm'
import { useProposalsTabData } from '../hooks/useProposalsTabData'
import { isTrustedUser, useAdminUsersList } from '../hooks/useAdminUsersList'
import { ChannelTrustToggles, ProposalBlockField } from './AdminUserTrust'
import AdminPasswordReset from './AdminPasswordReset'
import { useAdminStats } from '../hooks/useAdminStats'
import { TEXTAREA_FIELDS, ALL_SONG_FIELDS, PROPOSAL_FILTERS, PROPOSAL_SORTS, PROPOSAL_PAGE } from '../lib/proposalRevise'
import RoleBadges from './RoleBadges'
import { SubmitterBadge, SubmitterPanel } from './SubmitterStats'
import { refreshSubmitterStats } from '../lib/submitterStatsApi'
import { useReviewQueue } from '../hooks/useReviewQueue'
import { showAppToast } from '../lib/appToast'
import ThemedSelect from './ThemedSelect'
import ThemedCheckbox from './ThemedCheckbox'
import { BackButton, BarButton } from './mobile/NavBar'
import { useContentMotion } from '../hooks/useContentMotion'

type Tab = AdminTab

// ── Main Page ─────────────────────────────────────────────────────────────────

// `embedded` renders the page as a panel inside another view (the editor
// profile's Admin tab) - no back button, page title, or window-control
// clearance, since the host view owns that chrome.
export default function AdminPage({ embedded = false, initialTab, onExit }: {
  embedded?: boolean
  /** Which section to show - used by EditorProfileView's managerOnly landing
   *  (the only remaining embedded caller). Standalone falls back to the
   *  URL-derived tab below instead. */
  initialTab?: AdminTab
  /** Embedded-only: lets the host (EditorProfileView) close this panel and
   *  return to its own page. */
  onExit?: () => void
}): JSX.Element {
  const { account, setActiveView, setActiveAdminTab, loadAccount, activeChannel, channels, activeAdminTab } = useStorePick('account', 'setActiveView', 'setActiveAdminTab', 'loadAccount', 'activeChannel', 'channels', 'activeAdminTab')
  // Falls back to the standalone console's own deep link (see
  // ADMIN_TAB_PATHS) when nobody passed an explicit initialTab - only
  // relevant when not embedded, since the embedded panel has no URL of its
  // own and always arrives with an explicit initialTab from its host
  // (e.g. EditorProfileView's Admin tile) instead.
  const effectiveInitialTab = initialTab ?? (embedded ? undefined : activeAdminTab ?? undefined)
  // The header's rightmost controls (refresh + tabs) sit at the same corner
  // as the custom frameless-window buttons (see WindowControls in App.tsx,
  // fixed top-right). Without extra clearance they render underneath them -
  // is_manager grants no admin power beyond reviewing comp-file proposals -
  // everything else on this page (song edits, applications, users, stats,
  // security) stays isAdmin-only. managerOnly narrows the page down to just
  // that one tab instead of the full admin console. Scoped to the active
  // channel, not "any channel" - see useChannelRoles.
  const { isAdmin, isManager, canReviewStaff } = useStaffRoles(account, activeChannel, channels)
  const managerOnly  = isManager && !isAdmin
  // Cover art isn't per channel: the server asks for a primary-channel manager.
  const canReviewCoverArt = useCanManage()
  const otpEnabled = !!account?.otp_enabled

  const {
    tab, setTab,
    loading, error,
    applications, setApplications,
    propStatus, setPropStatus,
    proposals, setProposals,
    users, setUsers,
    reportStatus, setReportStatus,
    reports, setReports,
    feedbackFilter, setFeedbackFilter,
    feedback,
    refresh,
    refreshCoverArtCount,
    refreshCommunityEditCount,
    refreshFootageSubmissionCount,
    refreshLoreCount,
    openSecurityFlags, setOpenSecurityFlags,
    refreshFootageCount,
    nav,
  } = useAdminQueue({
    canLoad: isAdmin,
    isFullAdmin: isAdmin,
    gateNonProposalTabs: false,
    activeChannel,
    initialTab: effectiveInitialTab ?? (managerOnly ? 'comp-proposals' : 'proposals'),
    // account can still be loading when this page first mounts (deep link,
    // page refresh) - managerOnly flips from false to true once it lands,
    // and the tab set at mount time (still 'proposals') would otherwise
    // strand a manager on a tab their nav bar no longer offers a button for.
    // Cover art stays when it's in that nav (see useAdminQueue).
    forceTab: { when: managerOnly, tab: 'comp-proposals' },
    managerNavIds: ['cover-art', 'community-edits', 'footage-submissions', 'group-buys', 'song-links', 'annotations', 'person-fixes', 'snippet-fixes', 'cover-fixes', 'footage-proposals', 'comp-proposals'],
    canReviewCoverArt,
  })

  // The filters showing now: a review's answer can come after they were switched.
  const propStatusRef = useRef(propStatus)
  propStatusRef.current = propStatus
  const reportStatusRef = useRef(reportStatus)
  reportStatusRef.current = reportStatus

  // No more overview grid - every section already has its own deep link
  // (see ADMIN_TAB_PATHS) and its own entry point on the profile page's
  // Admin tile, so a second, in-page "pick a section" screen was a
  // redundant extra hop rather than a real navigation aid. AdminPage now
  // just shows whichever single section it was asked for, directly, but
  // still offers a compact in-page tab row to move between sections
  // without leaving the page.
  const activeNavItem = nav.find(n => n.id === tab)
  const switchTab = (t: AdminTab): void => {
    setTab(t)
    if (!embedded) setActiveAdminTab(t)
  }

  // Each tab's content, once mounted, stays mounted (just hidden) instead of
  // being torn down and rebuilt every time you switch away and back - an
  // unmount/remount was re-triggering every <img> in the tab (avatars, song
  // art) on every single switch, which for a list of any size fired hundreds
  // of redundant image requests for data that hadn't changed.
  const visited = useVisitedTabs(tab)
  const contentRef = useRef<HTMLDivElement>(null)
  useContentMotion(contentRef, tab)

  if (!canReviewStaff) return (
    <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center">
      <Shield size={32} strokeWidth={1.75} className="text-text-muted" />
      <p className="text-headline text-text-primary">Admins only</p>
      <button onClick={() => setActiveView('api-tracker')} className="text-body text-accent active:opacity-60">Go back</button>
    </div>
  )

  if (!otpEnabled) return (
    <div className="flex-1 overflow-y-auto flex items-center justify-center p-8">
      <div className="w-full max-w-sm">
        <OtpSetupPanel onEnabled={async () => { await loadAccount() }} />
      </div>
    </div>
  )

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      {/* Header */}
      {/* iOS nav bar: back on the left, the section's name centered, refresh
          on the right (an empty slot keeps the title centered without it). */}
      <div className={`shrink-0 ${embedded ? 'px-3 pt-1' : 'px-2 pt-1'}`}>
        <div className="flex items-center gap-2">
          {embedded && onExit ? (
            <BackButton onClick={onExit} />
          ) : !embedded ? (
            <BackButton onClick={() => setActiveView('api-tracker')} />
          ) : <span className="w-11 shrink-0" />}
          <div className="flex-1 min-w-0 text-center">
            <h1 className="text-headline text-text-primary truncate">{activeNavItem?.label ?? (managerOnly ? 'Manager' : 'Admin')}</h1>
            {!embedded && account?.discord_username && <p className="text-caption1 text-text-secondary truncate">{account.discord_username}</p>}
          </div>
          {/* A tab's data loads once per visit (see the sig comment in
              useAdminQueue) rather than refetching every time it's reselected -
              this is the explicit way back to fresh data instead. */}
          {tab !== 'cover-art' && tab !== 'community-edits' && tab !== 'footage-submissions' && tab !== 'lore-suggestions' && tab !== 'comp-proposals' && tab !== 'channels' && tab !== 'news-channels' && tab !== 'eras' && tab !== 'cdn-nodes' && tab !== 'lyrics' && tab !== 'thanks' && tab !== 'wrld-footage' && tab !== 'group-buys' && tab !== 'person-fixes' && tab !== 'annotations' && tab !== 'ip-blocklist' && tab !== 'api-keys' && tab !== 'support-bot' && tab !== 'snippet-fixes' && tab !== 'cover-fixes' && tab !== 'logs' ? (
            <BarButton label="Refresh" onClick={() => { if (!loading) refresh() }}>
              <RefreshCw size={18} className={loading ? 'animate-spin opacity-60' : ''} />
            </BarButton>
          ) : <span className="w-11 shrink-0" />}
        </div>
      </div>

      {nav.length > 1 && (
        <div className="shrink-0 flex items-center gap-2 overflow-x-auto px-4 pt-2 pb-2.5 scrollbar-none">
          {nav.map(item => (
            <button key={item.id} onClick={() => switchTab(item.id)}
              className={`shrink-0 flex items-center gap-1.5 h-8 px-3.5 rounded-full text-subhead font-medium transition-colors ${
                tab === item.id ? 'bg-text-primary text-surface' : 'bg-[var(--fill)] text-text-primary active:bg-[var(--fill-strong)]'
              }`}>
              {item.label}
              {!!item.badge && (
                <span className="text-caption2 font-bold px-1.5 min-w-[18px] h-[18px] flex items-center justify-center rounded-full bg-accent text-white tabular-nums">{item.badge}</span>
              )}
            </button>
          ))}
        </div>
      )}

      {error && (
        <div className="mx-4 mb-2 flex items-start gap-2 px-3 py-2.5 rounded-xl bg-red-500/10 text-red-500 text-footnote shrink-0">
          <AlertCircle size={13} className="shrink-0 mt-0.5" /> {error}
        </div>
      )}

      {/* The tab body stays mounted through a reload (switching the reports/
          proposals status filter, hitting refresh, etc.) instead of being
          replaced by a spinner - that was unmounting things like the status
          filter chips and each tab's local state (selection, draft notes,
          cached song lookups) on every refetch. A translucent overlay signals
          the load without tearing the UI down. */}
      <div ref={contentRef} className="flex-1 overflow-hidden relative">
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[var(--bg)]/60 backdrop-blur-[1px]">
            <Loader2 size={20} className="animate-spin text-text-muted" />
          </div>
        )}
        {visited.has('proposals') && (
          <div className={tab === 'proposals' ? 'h-full' : 'hidden'}>
            <ProposalsTab
              proposals={proposals}
              status={propStatus}
              setStatus={setPropStatus}
              onChanged={() => refresh()}
              onReviewed={(updated) => setProposals(prev => {
                const now = propStatusRef.current
                const next = prev.map(p => p.id === updated.id ? updated : p)
                return now && updated.status !== now ? next.filter(p => p.id !== updated.id) : next
              })}
              channel={activeChannel}
            />
          </div>
        )}
        {visited.has('community-edits') && canReviewCoverArt && (
          <div className={tab === 'community-edits' ? 'h-full' : 'hidden'}>
            <CommunityEditsTab onCountsChanged={refreshCommunityEditCount} />
          </div>
        )}
        {visited.has('footage-submissions') && canReviewCoverArt && (
          <div className={tab === 'footage-submissions' ? 'h-full' : 'hidden'}>
            <FootageSubmissionsTab onCountsChanged={refreshFootageSubmissionCount} />
          </div>
        )}
        {visited.has('lore-suggestions') && (
          <div className={tab === 'lore-suggestions' ? 'h-full' : 'hidden'}>
            <LoreSuggestionsTab onCountsChanged={refreshLoreCount} />
          </div>
        )}
        {visited.has('cover-art') && canReviewCoverArt && (
          <div className={tab === 'cover-art' ? 'h-full' : 'hidden'}>
            <CoverArtTab onCountsChanged={refreshCoverArtCount} />
          </div>
        )}
        {visited.has('comp-proposals') && (
          <div className={tab === 'comp-proposals' ? 'h-full' : 'hidden'}>
            <CompProposalsTab embedded onChanged={() => refresh()} />
          </div>
        )}
        {visited.has('applications') && (
          <div className={tab === 'applications' ? 'h-full' : 'hidden'}>
            <ApplicationsTab
              applications={applications}
              onReviewed={(updated) => setApplications(prev => prev.map(a => a.id === updated.id ? updated : a))}
            />
          </div>
        )}
        {visited.has('reports') && (
          <div className={tab === 'reports' ? 'h-full' : 'hidden'}>
            <ReportsTab reports={reports} status={reportStatus} setStatus={setReportStatus} onChanged={() => refresh()}
              onReviewed={(id, next) => setReports(prev => {
                const now = reportStatusRef.current
                return now && next.status !== now ? prev.filter(r => r.id !== id) : prev.map(r => r.id === id ? { ...r, ...next } : r)
              })} />
          </div>
        )}
        {visited.has('feedback') && (
          <div className={tab === 'feedback' ? 'h-full' : 'hidden'}>
            <FeedbackTab feedback={feedback} filter={feedbackFilter} setFilter={setFeedbackFilter} />
          </div>
        )}
        {visited.has('users') && (
          <div className={tab === 'users' ? 'h-full' : 'hidden'}>
            <UsersTab users={users} setUsers={setUsers} currentUserId={account?.id} />
          </div>
        )}
        {visited.has('stats') && (
          <div className={tab === 'stats' ? 'h-full' : 'hidden'}>
            <StatsTab applications={applications} proposals={proposals} users={users} />
          </div>
        )}
        {visited.has('channels') && (
          <div className={tab === 'channels' ? 'h-full' : 'hidden'}>
            <ChannelsTab />
          </div>
        )}
        {visited.has('news-channels') && (
          <div className={tab === 'news-channels' ? 'h-full' : 'hidden'}>
            <NewsChannelsTab />
          </div>
        )}
        {visited.has('eras') && (
          <div className={tab === 'eras' ? 'h-full' : 'hidden'}>
            <EraTab />
          </div>
        )}
        {visited.has('cdn-nodes') && (
          <div className={tab === 'cdn-nodes' ? 'h-full' : 'hidden'}>
            <CdnNodesTab />
          </div>
        )}
        {visited.has('lyrics') && (
          <div className={tab === 'lyrics' ? 'h-full' : 'hidden'}>
            <LyricsGenAdminTab />
          </div>
        )}
        {visited.has('thanks') && (
          <div className={tab === 'thanks' ? 'h-full' : 'hidden'}>
            <ThanksAdminTab />
          </div>
        )}
        {visited.has('snippet-fixes') && canReviewCoverArt && (
          <div className={tab === 'snippet-fixes' ? 'h-full' : 'hidden'}>
            <SnippetSuggestionsTab />
          </div>
        )}
        {visited.has('cover-fixes') && canReviewCoverArt && (
          <div className={tab === 'cover-fixes' ? 'h-full' : 'hidden'}>
            <CoverSuggestionsTab />
          </div>
        )}
        {visited.has('wrld-footage') && (
          <div className={tab === 'wrld-footage' ? 'h-full' : 'hidden'}>
            <WrldFootageAdminTab />
          </div>
        )}
        {visited.has('footage-proposals') && canReviewCoverArt && (
          <div className={tab === 'footage-proposals' ? 'h-full' : 'hidden'}>
            <FootageProposalsTab onCountsChanged={refreshFootageCount} />
          </div>
        )}
        {visited.has('group-buys') && canReviewCoverArt && (
          <div className={tab === 'group-buys' ? 'h-full' : 'hidden'}>
            <GroupBuyProposalsTab />
          </div>
        )}
        {visited.has('ip-blocklist') && (
          <div className={tab === 'ip-blocklist' ? 'h-full' : 'hidden'}>
            <IpBlocklistAdminTab openFlags={openSecurityFlags ?? 0} onOpenFlags={setOpenSecurityFlags} />
          </div>
        )}
        {visited.has('song-links') && canReviewCoverArt && (
          <div className={tab === 'song-links' ? 'h-full' : 'hidden'}>
            <SongLinksAdminTab />
          </div>
        )}
        {visited.has('annotations') && canReviewCoverArt && (
          <div className={tab === 'annotations' ? 'h-full' : 'hidden'}>
            <LyricAnnotationsAdminTab />
          </div>
        )}
        {visited.has('person-fixes') && canReviewCoverArt && (
          <div className={tab === 'person-fixes' ? 'h-full' : 'hidden'}>
            <PersonSuggestionsTab />
          </div>
        )}
        {visited.has('api-keys') && (
          <div className={tab === 'api-keys' ? 'h-full' : 'hidden'}>
            <ApiKeysAdminTab />
          </div>
        )}
        {visited.has('support-bot') && (
          <div className={tab === 'support-bot' ? 'h-full' : 'hidden'}>
            <SupportBotAdminTab />
          </div>
        )}
        {visited.has('logs') && (
          <div className={tab === 'logs' ? 'h-full' : 'hidden'}>
            <LogsTab active={tab === 'logs'} />
          </div>
        )}
      </div>
    </div>
  )
}


// ── Revise Panel ──────────────────────────────────────────────────────────────

function RevisePanel({ proposal, onClose, onDone, channel }: {
  proposal: SongEditProposal
  onClose: () => void
  onDone:  () => void
  channel?: string
}): JSX.Element {
  const {
    fields, reviewNote, setReviewNote, addKey, setAddKey, saving, err,
    snap, available, addField, removeField, setFieldValue, submit,
  } = useReviseProposalForm(proposal, channel, onDone)

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-[var(--surface)]">
      {/* Panel header */}
      <div className="shrink-0 flex items-center gap-2 px-2 py-1.5 border-b border-[var(--separator)]">
        <button onClick={onClose} title="Back" className="glass-button w-11 h-11 shrink-0 flex items-center justify-center rounded-full text-text-primary active:opacity-60 transition-opacity">
          <ChevronLeft size={24} strokeWidth={2.25} className="-ml-0.5" />
        </button>
        <Pencil size={14} className="text-accent shrink-0" />
        <span className="text-text-primary text-headline flex-1 min-w-0 truncate">Revise proposal</span>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {/* Field editors */}
        {Object.entries(fields).map(([key, val]) => (
          <div key={key} className="rounded-xl bg-[var(--grouped)] overflow-hidden">
            <div className="flex items-center gap-2 px-3 py-1.5 bg-[var(--surface-raised)] border-b border-[var(--separator)]">
              <span className="font-mono text-[10px] text-text-muted flex-1">{key.replace(/_/g, ' ')}</span>
              <button onClick={() => removeField(key)} className="text-[10px] text-red-400 active:text-red-300 transition-colors">
                remove
              </button>
            </div>
            {TEXTAREA_FIELDS.has(key) ? (
              <textarea
                value={val}
                onChange={e => setFieldValue(key, e.target.value)}
                rows={key === 'lyrics' || key === 'synced_lyrics' ? 10 : 4}
                className="w-full bg-[var(--surface)] text-text-primary text-xs font-mono px-3 py-2.5 resize-none focus:outline-none focus:bg-[var(--surface-raised)] transition-colors"
              />
            ) : (
              <input
                type="text"
                value={val}
                onChange={e => setFieldValue(key, e.target.value)}
                className="w-full bg-[var(--surface)] text-text-primary text-xs px-3 py-2.5 focus:outline-none focus:bg-[var(--surface-raised)] transition-colors"
              />
            )}
          </div>
        ))}

        {/* Add field */}
        <div className="rounded-xl border border-dashed border-[var(--separator)] overflow-hidden">
          <div className="flex items-center gap-2 px-3 py-1.5 bg-[var(--surface-raised)]">
            <Plus size={11} className="text-text-muted" />
            <span className="text-[10px] text-text-muted font-semibold">Add field</span>
          </div>
          <div className="flex gap-2 p-2">
            <ThemedSelect
              value={addKey}
              onChange={setAddKey}
              placeholder="Choose a field…"
              options={[
                ...available,
                // Also allow snapshot fields not in the predefined list
                ...Object.keys(snap).filter(k => !ALL_SONG_FIELDS.includes(k) && !(k in fields)),
              ].map(k => ({ value: k, label: k.replace(/_/g, ' ') }))}
              className="flex-1 min-w-0 bg-[var(--surface)] text-text-primary text-xs px-2 py-1.5 rounded-lg border border-[var(--separator)] focus:outline-none focus:border-accent/40"
            />
            <button
              onClick={() => addField(addKey)}
              disabled={!addKey}
              className="px-3 py-1.5 rounded-lg bg-accent/10 active:bg-accent/20 text-accent text-xs font-semibold disabled:opacity-40 transition-colors"
            >
              Add
            </button>
          </div>
        </div>

        {/* Review note */}
        <div className="rounded-xl bg-[var(--grouped)] overflow-hidden">
          <div className="flex items-center gap-2 px-3 py-1.5 bg-[var(--surface-raised)]">
            <MessageSquare size={11} className="text-text-muted" />
            <span className="text-[10px] text-text-muted font-semibold">Review note (optional)</span>
          </div>
          <input
            type="text"
            value={reviewNote}
            onChange={e => setReviewNote(e.target.value)}
            placeholder="Explain what you changed…"
            className="w-full bg-[var(--surface)] text-text-primary text-xs px-3 py-2.5 focus:outline-none"
          />
        </div>

        {err && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-red-500/10 text-red-500 text-footnote">
            <AlertCircle size={12} />{err}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="shrink-0 flex items-center gap-2 p-3 border-t border-[var(--separator)]">
        <button onClick={onClose} className="h-11 px-4 rounded-full text-body text-accent active:opacity-60 transition-colors">
          Cancel
        </button>
        <button
          onClick={submit}
          disabled={saving || Object.keys(fields).length === 0}
          className="flex-1 h-11 rounded-full bg-accent active:opacity-80 text-white text-headline transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5"
        >
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
          Save revision
        </button>
      </div>
    </div>
  )
}

// ── Proposals (master-detail) ─────────────────────────────────────────────────

// Memoized because the list isn't windowed: with the status filter on "All"
// it holds the whole proposal archive, and without this every keystroke in
// the search box re-rendered every row that survived the filter. `onSelect`
// is setSelected straight from useState, so its identity is stable and the
// memo actually holds.
const ProposalRow = memo(function ProposalRow({ item, showUserHeader, pendingCount, onSelect, onAcceptAll, onRejectAll }: {
  item: SongEditProposal
  showUserHeader: boolean
  /** Pending proposals by this user, across the whole list - drives whether
   *  the group header offers "Accept all". */
  pendingCount: number
  onSelect: (p: SongEditProposal) => void
  onAcceptAll: (editorId: number) => void
  onRejectAll: (editorId: number) => void
}): JSX.Element {
  const ss = STATUS_STYLE[item.status] ?? { border: 'border-l-transparent', text: 'text-text-muted', bg: '', dot: '' }
  return (
    <div>
      {showUserHeader && (
        <div className="flex items-center gap-2 px-3 py-1.5 bg-surface sticky top-0 z-[1]">
          <span className="flex-1 min-w-0 truncate text-footnote font-semibold text-text-secondary">
            {item.editor_username}
          </span>
          {pendingCount > 1 && (
            <>
            <button onClick={(e) => { e.stopPropagation(); onAcceptAll(item.editor_id) }}
              className="shrink-0 flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold text-emerald-400 bg-emerald-500/10 active:bg-emerald-500/20 transition-colors">
              <CheckCircle size={10} />
              Accept all ({pendingCount})
            </button>
            <button onClick={(e) => { e.stopPropagation(); onRejectAll(item.editor_id) }}
              className="shrink-0 flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold text-red-400 bg-red-500/10 active:bg-red-500/20 transition-colors">
              <XCircle size={10} />
              Deny all ({pendingCount})
            </button>
            </>
          )}
        </div>
      )}
      <button onClick={() => onSelect(item)}
        className={`w-full text-left px-3 py-3 border-b border-[var(--separator)] border-l-2 ${ss.border} transition-colors active:bg-[var(--fill)]`}>
        <div className="flex items-center gap-1.5 mb-1">
          <StatusChip status={item.status} />
          <span className="text-[10px] text-text-muted bg-surface-raised px-1.5 py-0.5 rounded font-medium">
            {item.change_type}
          </span>
          {item.status === 'pending' && <SubmitterBadge userId={item.editor_id} />}
          {item.song_public_id != null && (
            <span className="text-[10px] text-text-muted ml-auto flex items-center gap-0.5">
              <Hash size={9} />{item.song_public_id}
            </span>
          )}
        </div>
        <p className="text-body font-semibold truncate mb-0.5 text-text-primary">
          {item.title || `Proposal #${item.id}`}
        </p>
        <p className="text-footnote text-text-muted truncate">
          {item.editor_username} · {relativeTime(item.created_at)}
        </p>
      </button>
    </div>
  )
})

function ProposalsTab({ proposals: loaded, status, setStatus, onChanged, onReviewed, channel }: {
  proposals: SongEditProposal[]
  status: ProposalStatus | ''
  setStatus: (s: ProposalStatus | '') => void
  onChanged: () => void
  onReviewed: (updated: SongEditProposal) => void
  channel?: string
}): JSX.Element {
  const [actionId,    setActionId]    = useState<number | null>(null)
  const [notes,       setNotes]       = useState<Record<number, string>>({})
  const [selected,    setSelected]    = useState<SongEditProposal | null>(null)
  const [revising,    setRevising]    = useState(false)
  const { rows: proposals, isSending, review: sendReview } = useReviewQueue('song-edits', loaded, status === 'pending')
  const { playTrack } = useStorePick('playTrack')

  const {
    sortBy, setSortBy, query, setQuery, sortedProposals, pageOf, remaining, setShown,
    dropCache, setArchive, archive, archiveLoading, archiveError,
    historyOpen, setHistoryOpen, openHistory, expandedPast, setExpandedPast,
    history, pastCount, loadingSongId, setLoadingSongId, playError, setPlayError,
  } = useProposalsTabData(proposals, channel, selected)

  const doReview = (p: SongEditProposal, action: 'approve' | 'reject'): void => {
    void sendReview(p.id, async () => {
      const updated = await userApi.adminReviewProposal(p.id, { action, review_notes: notes[p.id] || '', channel })
      dropCache(p.id); setArchive(null)
      refreshSubmitterStats(updated.editor_id)
      // The endpoint hands back the updated row, so apply it in place instead
      // of refetching the whole queue (which also covered the list with the
      // loading overlay and collapsed "Show more").
      onReviewed(updated)
    }, { failed: `Couldn't ${action} “${p.title || `Proposal #${p.id}`}”`, reopen: () => setSelected(p) })
    setSelected(null)
  }

  const doReverse = async (id: number) => {
    if (!confirm('Reverse this approval?')) return
    setActionId(id)
    try {
      const updated = await userApi.adminReverseProposal(id, channel)
      dropCache(id); setArchive(null)
      refreshSubmitterStats(updated.editor_id)
      onReviewed(updated); setSelected(null)
    }
    catch (e) { showAppToast(errorMessage(e, "Couldn't reverse the proposal")) } finally { setActionId(null) }
  }

  // Keyed off the full list so the group header's count and "Accept all"
  // button reflect what's actually pending.
  const pendingByUser = useMemo(() => {
    const m = new Map<number, number>()
    for (const x of proposals) {
      if (x.status === 'pending') m.set(x.editor_id, (m.get(x.editor_id) ?? 0) + 1)
    }
    return m
  }, [proposals])

  // Reviews every pending proposal from one editor in one backend request.
  const doReviewAllForUser = async (editorId: number, action: 'approve' | 'reject') => {
    const pending = proposals.filter(x => x.editor_id === editorId && x.status === 'pending')
    if (pending.length === 0) return
    if (!confirm(`${action === 'approve' ? 'Approve' : 'Deny'} all ${pending.length} pending proposal${pending.length !== 1 ? 's' : ''} from ${pending[0].editor_username} (#${editorId})?`)) return
    await sendReview(pending.map(p => p.id), async () => {
      const result = await userApi.adminReviewProposalsBatch(pending.map(p => p.id), action, channel)
        // Some may have gone through before it failed.
        .catch((e: unknown) => { onChanged(); throw e })
      for (const row of result.results) {
        const original = pending.find(p => p.id === row.id)
        if (!row.proposal || !original) continue
        dropCache(row.id); setArchive(null)
        onReviewed({ ...original, ...row.proposal })
      }
      refreshSubmitterStats(editorId)
      const failed = result.results.filter(row => row.result === 'failed' || row.result === 'not_run')
      if (failed.length) showAppToast(`${failed.length} proposals weren't reviewed. ${failed[0].detail ?? 'Try again.'}`)
      // A row the answer left out (someone else got to it first) needs a fresh list.
      if (result.results.some(row => !row.proposal)) onChanged()
      return failed.map(row => row.id)
    }, { failed: `Couldn't ${action} ${pending[0].editor_username}'s proposals` })
  }

  // Plays the song a proposal targets, so a reviewer can hear what they're
  // approving without leaving the queue.
  const playProposalSong = async (songId: number): Promise<void> => {
    setPlayError(null)
    setLoadingSongId(songId)
    try {
      const song = await apiFetch<JWApiSong>(`/songs/${songId}/`)
      // An unsurfaced song is a real catalog entry with no file behind it -
      // the proposal is still reviewable, there's just nothing to play.
      if (!song.path) { setPlayError('No file on this song to play'); return }
      const track = songToTrack(song)
      playTrack(track, [track])
    } catch {
      setPlayError('Could not load this song')
    } finally {
      setLoadingSongId(null)
    }
  }

  const FILTERS = PROPOSAL_FILTERS
  const SORTS = PROPOSAL_SORTS

  const p = selected

  // A refetch replaces the rows wholesale, so a half-written revision no
  // longer lines up with what's on screen. Typing in the search box must not
  // trip this, nor an earlier review's answer coming in, so it keys off the
  // open proposal itself.
  useEffect(() => { setRevising(false) }, [selected])

  useBackToClose(() => (revising ? setRevising(false) : historyOpen ? setHistoryOpen(false) : setSelected(null)), p != null)

  if (p && revising) return (
    <RevisePanel
      proposal={p}
      onClose={() => setRevising(false)}
      onDone={() => { setRevising(false); setSelected(null); onChanged() }}
      channel={channel}
    />
  )

  if (p) return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      {/* Detail header */}
      <div className="shrink-0 flex items-center gap-2 px-2 py-1.5 border-b border-[var(--separator)]">
        <button onClick={() => setSelected(null)}
          className="glass-button w-11 h-11 shrink-0 flex items-center justify-center rounded-full text-text-primary active:opacity-60 transition-opacity">
          <ChevronLeft size={24} strokeWidth={2.25} className="-ml-0.5" />
        </button>
        <h2 className="flex-1 min-w-0 truncate text-text-primary text-headline">{p.title || `Proposal #${p.id}`}</h2>
        {/* Hearing the song is just as useful when auditing something already
            approved or reversed, so this isn't gated to pending. */}
        {p.song != null && (
          <button onClick={() => playProposalSong(p.song as number)} disabled={loadingSongId != null}
            aria-label="Play this song"
            className="w-9 h-9 shrink-0 flex items-center justify-center rounded-full text-text-secondary active:bg-[var(--fill)] transition-colors disabled:opacity-40">
            {loadingSongId === p.song ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />}
          </button>
        )}
        <StatusChip status={p.status} />
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="p-4 space-y-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] text-text-muted bg-surface-overlay px-2 py-0.5 rounded font-medium">{p.change_type}</span>
            {p.song_public_id != null && (
              <span className="flex items-center gap-0.5 text-xs text-text-muted"><Hash size={10} />{p.song_public_id}</span>
            )}
            <span className="text-xs text-text-muted">by <UserName id={p.editor_id} name={p.editor_username} /></span>
            {!!p.vote_count && <span className="text-xs text-text-muted">{p.vote_count} {p.vote_count === 1 ? 'vote' : 'votes'}</span>}
            <span className="flex items-center gap-1 text-xs text-text-muted"><Calendar size={10} />{shortDate(p.created_at)}</span>
            {p.reviewer_username && <span className="text-xs text-text-muted">reviewed by {p.reviewer_username}</span>}
            {p.edit_count > 0 && <span className="text-xs text-text-muted">{p.edit_count} edit{p.edit_count !== 1 ? 's' : ''}</span>}
            {p.song != null && (
              <button onClick={openHistory}
                className={`flex items-center gap-1 text-xs transition-colors ${historyOpen ? 'text-accent' : 'text-text-muted active:text-text-primary'}`}>
                <History size={10} />
                {/* The count is unknown until the archive loads, so the label
                    stays generic rather than promising a number it might have
                    to take back. */}
                {archive ? (pastCount === 0 ? 'no earlier proposals' : `${pastCount} earlier proposal${pastCount === 1 ? '' : 's'}`) : 'history'}
                {historyOpen ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
              </button>
            )}
          </div>

          <SubmitterPanel userId={p.editor_id} name={p.editor_username} />

          {playError && (
            <p className="flex items-center gap-1.5 text-[11px] text-amber-400">
              <AlertCircle size={11} /> {playError}
            </p>
          )}

          {(p.editor_notes || p.review_notes) && (
            <div className="flex flex-col gap-2">
              {p.editor_notes && (
                <div className="flex items-start gap-1.5 px-3 py-2 bg-[var(--fill)] rounded-xl text-footnote text-text-secondary italic">
                  <MessageSquare size={11} className="text-text-muted shrink-0 mt-0.5" />
                  {p.editor_notes}
                </div>
              )}
              {p.review_notes && (
                <div className="flex items-start gap-1.5 px-3 py-2 bg-[var(--fill)] rounded-xl text-footnote text-text-secondary italic">
                  <Check size={11} className="text-text-muted shrink-0 mt-0.5" />
                  {p.review_notes}
                </div>
              )}
            </div>
          )}

          {p.status === 'pending' && (
            <input
              type="text"
              value={notes[p.id] || ''}
              onChange={e => setNotes(n => ({ ...n, [p.id]: e.target.value }))}
              placeholder="Add review note (optional)…"
              className="w-full bg-[var(--fill)] border border-transparent rounded-xl px-3.5 py-2.5 text-text-primary text-sm focus:outline-none focus:border-accent/40"
            />
          )}
        </div>

        {/* Song history - every proposal ever filed against this song, so a
            reviewer can see whether a field has been fought over before, or
            whether this editor is re-submitting something already rejected.
            Read-only: expanding a row shows its diff in place rather than
            moving the selection, which would fight the status filter (a
            rejected proposal isn't in a Pending list). */}
        {historyOpen && p.song != null && (
          <div className="border-y border-[var(--separator)] bg-[var(--surface)]">
            {archiveLoading && (
              <div className="flex justify-center py-4"><Loader2 size={14} className="animate-spin text-text-muted" /></div>
            )}
            {archiveError && (
              <p className="flex items-center gap-1.5 px-4 py-3 text-[11px] text-amber-400">
                <AlertCircle size={11} /> Could not load this song&apos;s history
              </p>
            )}
            {archive && history.length <= 1 && (
              <p className="px-4 py-3 text-[11px] text-text-muted italic">
                No other proposals have been filed for this song.
              </p>
            )}
            {archive && history.length > 1 && history.map(row => {
              const isViewing = row.id === p.id
              const open = expandedPast === row.id
              return (
                <div key={row.id} className="border-b border-[var(--separator)] last:border-b-0">
                  <button onClick={() => setExpandedPast(open ? null : row.id)}
                    className={`w-full flex items-center gap-2 px-4 py-2.5 text-left transition-colors ${isViewing ? 'bg-accent/5' : 'active:bg-[var(--fill)]'}`}>
                    <StatusChip status={row.status} />
                    <span className="text-[11px] text-text-primary truncate flex-1 min-w-0">
                      {row.title || `Proposal #${row.id}`}
                    </span>
                    {isViewing && <span className="text-[9px] text-accent font-semibold shrink-0">viewing</span>}
                    <span className="text-[10px] text-text-muted shrink-0">{shortDate(row.created_at)}</span>
                    {open ? <ChevronUp size={11} className="text-text-muted shrink-0" /> : <ChevronDown size={11} className="text-text-muted shrink-0" />}
                  </button>
                  {open && (
                    <div className="bg-[var(--surface-raised)] border-t border-[var(--separator)]">
                      {row.review_notes && (
                        <p className="px-4 pt-3 text-[11px] text-text-muted italic">
                          {row.reviewer_username ? `${row.reviewer_username}: ` : ''}{row.review_notes}
                        </p>
                      )}
                      <ProposalDiff proposal={row} stacked />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {/* Diff body */}
        <ProposalDiff proposal={p} stacked />
      </div>

      {/* Actions */}
      <div className="shrink-0 p-3 border-t border-[var(--separator)] flex items-center gap-2">
        {actionId !== null || isSending(p.id) ? (
          <div className="flex-1 flex justify-center py-2.5"><Loader2 size={16} className="animate-spin text-text-muted" /></div>
        ) : p.status === 'pending' ? (
          <>
            <button onClick={() => setRevising(true)}
              className="h-11 px-4 rounded-full bg-[var(--fill)] active:bg-[var(--fill-strong)] text-text-primary text-headline transition-colors flex items-center gap-1.5">
              <Pencil size={14} /> Revise
            </button>
            <button onClick={() => doReview(p, 'reject')}
              className="flex-1 h-11 rounded-full bg-red-500/10 active:bg-red-500/20 text-red-500 text-headline transition-colors flex items-center justify-center gap-1.5">
              <XCircle size={15} /> Reject
            </button>
            <button onClick={() => doReview(p, 'approve')}
              className="flex-1 h-11 rounded-full bg-emerald-500/15 active:bg-emerald-500/25 text-emerald-500 text-headline transition-colors flex items-center justify-center gap-1.5">
              <CheckCircle size={15} /> Approve
            </button>
          </>
        ) : p.status === 'approved' ? (
          <button onClick={() => doReverse(p.id)} disabled={actionId !== null}
            className="w-full h-11 rounded-full bg-[var(--fill)] text-headline text-amber-500 active:bg-[var(--fill-strong)] transition-colors flex items-center justify-center gap-1.5 disabled:opacity-40">
            <RotateCcw size={15} /> Reverse
          </button>
        ) : null}
      </div>
    </div>
  )

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      {/* Filter bar */}
      <div className="shrink-0 flex flex-col gap-2 px-3 py-2.5 border-b border-[var(--separator)]">
        <div className="flex items-center gap-2">
          <div className="flex gap-2 overflow-x-auto scrollbar-none">
            {FILTERS.map(f => (
              <button key={f.id || 'all'} onClick={() => setStatus(f.id)}
                className={`shrink-0 h-8 px-3.5 rounded-full text-subhead font-medium transition-colors ${
                  status === f.id ? 'bg-text-primary text-surface' : 'bg-[var(--fill)] text-text-primary active:bg-[var(--fill-strong)]'
                }`}>{f.label}
              </button>
            ))}
          </div>
          <div className="ml-auto flex gap-1 shrink-0">
            {SORTS.map(s => (
              <button key={s.id} onClick={() => setSortBy(s.id)}
                className={`h-8 px-3 rounded-full text-footnote font-medium transition-colors ${
                  sortBy === s.id ? 'bg-text-primary text-surface' : 'bg-[var(--fill)] text-text-primary active:bg-[var(--fill-strong)]'
                }`}>{s.label}
              </button>
            ))}
          </div>
        </div>
        <QueueSearch value={query} onChange={setQuery} placeholder="Search title, editor, #id…"
          matches={sortedProposals.length} total={proposals.length} />
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto">
        {proposals.length === 0 && <Empty label="No proposals" />}
        {proposals.length > 0 && sortedProposals.length === 0 && <Empty label="No matches" />}
        {pageOf.map((item, idx) => (
          <ProposalRow
            key={item.id}
            item={item}
            showUserHeader={sortBy === 'user' && (idx === 0 || pageOf[idx - 1].editor_id !== item.editor_id)}
            pendingCount={pendingByUser.get(item.editor_id) ?? 0}
            onSelect={setSelected}
            onAcceptAll={(id) => doReviewAllForUser(id, 'approve')}
            onRejectAll={(id) => doReviewAllForUser(id, 'reject')}
          />
        ))}
        {remaining > 0 && (
          <button onClick={() => setShown(s => s + PROPOSAL_PAGE)}
            className="w-full px-3 py-3 text-subhead font-semibold text-accent active:bg-[var(--fill)] transition-colors">
            Show {Math.min(remaining, PROPOSAL_PAGE)} more · {remaining} left
          </button>
        )}
      </div>
    </div>
  )
}

// ── Applications (master-detail) ──────────────────────────────────────────────

function ApplicationsTab({ applications: loaded, onReviewed }: { applications: EditorApplication[]; onReviewed: (updated: EditorApplication) => void }): JSX.Element {
  // One list for both groups: a decided one leaves Pending at once and shows
  // under Reviewed when the answer is in.
  const { rows: applications, isSending, review: sendReview } = useReviewQueue('applications', loaded, true)
  const [notes,    setNotes]    = useState<Record<number, string>>({})
  // Artist applications: the folder to give, when not the one they asked for.
  const [folders,  setFolders]  = useState<Record<number, string>>({})
  const [selected, setSelected] = useState<EditorApplication | null>(null)

  const doReview = (a: EditorApplication, action: 'approve' | 'reject'): void => {
    void sendReview(a.id, async () => {
      const artist_folder = action === 'approve' ? folders[a.id]?.trim() || undefined : undefined
      const updated = await userApi.adminReviewApplication(a.id, { action, review_notes: notes[a.id] || '', artist_folder })
      // Applied in place, same as ProposalsTab's doReview - no full refetch.
      onReviewed(updated)
    }, { failed: `Couldn't ${action} ${displayName(a)}'s application`, reopen: () => setSelected(a) })
    setSelected(null)
  }

  const pending  = applications.filter(a => a.status === 'pending')
  const reviewed = applications.filter(a => a.status !== 'pending')
  const a = selected

  useBackToClose(() => setSelected(null), a != null)

  if (a) return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      <div className="shrink-0 flex items-center gap-2 px-2 py-1.5 border-b border-[var(--separator)]">
        <button onClick={() => setSelected(null)}
          className="glass-button w-11 h-11 shrink-0 flex items-center justify-center rounded-full text-text-primary active:opacity-60 transition-opacity">
          <ChevronLeft size={24} strokeWidth={2.25} className="-ml-0.5" />
        </button>
        <h2 className="flex-1 min-w-0 truncate text-text-primary text-headline">{displayName(a)}</h2>
        <StatusChip status={a.status} />
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="flex items-center gap-3">
          <Avatar src={a.discord_avatar} name={displayName(a)} size={12} />
          <div className="flex-1 min-w-0 flex flex-col gap-0.5 text-xs text-text-muted">
            {a.discord_username && <span>{a.discord_username}</span>}
            {a.contact && <span>{a.contact}</span>}
            <span className="flex items-center gap-1"><Calendar size={10} />{shortDate(a.created_at)}</span>
            {a.reviewer_username && <span>Reviewed by {a.reviewer_username}</span>}
          </div>
        </div>

        <div className="space-y-4">
          {a.areas && <AppSection label="Areas of interest" value={a.areas} />}
          {a.experience && <AppSection label="Experience" value={a.experience} />}
          {a.motivation && <AppSection label="Motivation" value={a.motivation} />}
          {a.portfolio && <AppSection label="Their work" value={a.portfolio} />}
          {a.application_type === 'artist' && a.status !== 'pending' && a.artist_folder && <AppSection label="Folder" value={a.artist_folder} />}
        </div>

        {a.application_type === 'artist' && a.status === 'pending' && (
          <label className="space-y-2 block">
            <span className="text-footnote font-semibold text-text-secondary">Folder under Cover Arts</span>
            <input
              value={folders[a.id] ?? a.artist_folder ?? ''}
              onChange={e => setFolders(f => ({ ...f, [a.id]: e.target.value }))}
              placeholder="Leave empty to name it after them"
              maxLength={120}
              className="w-full bg-[var(--fill)] border border-transparent rounded-xl px-3.5 py-2.5 text-text-primary text-sm focus:outline-none focus:border-accent/40"
            />
          </label>
        )}

        {a.status === 'pending' && (
          <label className="space-y-2 block">
            <span className="text-footnote font-semibold text-text-secondary">Review note</span>
            <textarea
              value={notes[a.id] || ''}
              onChange={e => setNotes(n => ({ ...n, [a.id]: e.target.value }))}
              placeholder="Optional note for the applicant…"
              rows={3}
              className="w-full bg-[var(--fill)] border border-transparent rounded-xl px-3.5 py-2.5 text-text-primary text-sm resize-none focus:outline-none focus:border-accent/40"
            />
          </label>
        )}
      </div>

      {a.status === 'pending' && (
        <div className="shrink-0 p-3 border-t border-[var(--separator)] flex items-center gap-2">
          {isSending(a.id) ? (
            <div className="flex-1 flex justify-center py-2.5"><Loader2 size={16} className="animate-spin text-text-muted" /></div>
          ) : (
            <>
              <button onClick={() => doReview(a, 'reject')}
                className="flex-1 h-11 rounded-full bg-red-500/10 active:bg-red-500/20 text-red-500 text-headline transition-colors flex items-center justify-center gap-1.5">
                <XCircle size={15} /> Reject
              </button>
              <button onClick={() => doReview(a, 'approve')}
                className="flex-1 h-11 rounded-full bg-emerald-500/15 active:bg-emerald-500/25 text-emerald-500 text-headline transition-colors flex items-center justify-center gap-1.5">
                <CheckCircle size={15} /> Approve
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      <div className="flex-1 overflow-y-auto">
        {applications.length === 0 && <Empty label="No applications" />}
        {pending.length > 0 && (
          <div className="px-3 pt-3 pb-1">
            <p className="text-footnote font-semibold text-text-secondary">Pending · {pending.length}</p>
          </div>
        )}
        {pending.map(item => (
          <button key={item.id} onClick={() => setSelected(item)}
            className="w-full text-left px-3 py-3 border-b border-[var(--separator)] border-l-2 border-l-amber-500/60 transition-colors text-text-primary active:bg-[var(--fill)]">
            <div className="flex items-center gap-2.5">
              <Avatar src={item.discord_avatar} name={displayName(item)} size={9} />
              <div className="min-w-0 flex-1">
                <p className="text-text-primary text-body font-semibold truncate">{displayName(item)}</p>
                <p className="text-text-muted text-footnote truncate">{item.application_type} · {item.discord_username} · {relativeTime(item.created_at)}</p>
              </div>
            </div>
          </button>
        ))}

        {reviewed.length > 0 && (
          <div className="px-3 pt-3 pb-1">
            <p className="text-footnote font-semibold text-text-secondary">Reviewed</p>
          </div>
        )}
        {reviewed.map(item => (
          <button key={item.id} onClick={() => setSelected(item)}
            className={`w-full text-left px-3 py-3 border-b border-[var(--separator)] border-l-2 ${STATUS_STYLE[item.status]?.border ?? 'border-l-transparent'} transition-colors text-text-primary opacity-60 active:bg-[var(--fill)] active:opacity-100`}>
            <div className="flex items-center gap-2.5">
              <Avatar src={item.discord_avatar} name={displayName(item)} size={8} />
              <div className="min-w-0 flex-1">
                <p className="text-text-primary text-body truncate">{displayName(item)}</p>
                <p className="text-text-muted text-xs">{item.status} · {shortDate(item.reviewed_at)}</p>
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  )
}

// ── Users ─────────────────────────────────────────────────────────────────────

function UsersTab({ users, setUsers, currentUserId }: { users: AdminUser[]; setUsers: React.Dispatch<React.SetStateAction<AdminUser[]>>; currentUserId?: number }): JSX.Element {
  const { filter, setFilter, search, setSearch, filters: FILTERS, visible, doUpdate, canAct } = useAdminUsersList(users, setUsers, currentUserId)
  // Collapsed-by-default accordion instead of always-expanded cards - one
  // row open at a time, mirroring the desktop master/detail split adapted to
  // a single column.
  const [expandedId, setExpandedId] = useState<number | null>(null)

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="shrink-0 flex flex-col gap-2 px-3 py-2.5 border-b border-[var(--separator)]">
        <div className="flex gap-2 overflow-x-auto scrollbar-none">
          {FILTERS.map(f => (
            <button key={f.id} onClick={() => setFilter(f.id)}
              className={`shrink-0 flex items-center gap-1.5 h-8 px-3.5 rounded-full text-subhead font-medium transition-colors ${
                filter === f.id ? 'bg-text-primary text-surface' : 'bg-[var(--fill)] text-text-primary active:bg-[var(--fill-strong)]'
              }`}>
              {f.label}
              <span className={`text-[10px] px-1 rounded-full ${filter === f.id ? 'bg-accent/20' : 'bg-surface-raised'}`}>{f.count}</span>
            </button>
          ))}
        </div>
        <QueueSearch value={search} onChange={setSearch} placeholder="Search users…" matches={visible.length} total={users.length} />
      </div>

      {/* Rows */}
      <div className="flex-1 overflow-y-auto divide-y divide-[var(--separator)]">
        {visible.length === 0 && <Empty label="No users" />}
        {visible.map(u => {
          const isOpen = expandedId === u.user_id
          return (
            <div key={u.user_id}>
              <button className="w-full flex items-center gap-3 px-3 py-3 text-left active:bg-[var(--fill)]"
                onClick={() => setExpandedId(isOpen ? null : u.user_id)}>
                <Avatar src={u.discord_avatar} name={discordHandle(u)} size={9} />
                <div className="min-w-0 flex-1">
                  <p className="text-text-primary text-body truncate flex items-center gap-1.5">
                    {discordHandle(u)}
                    {u.user_id === currentUserId && <span className="text-[10px] text-text-muted italic font-normal shrink-0">you</span>}
                  </p>
                  <div className="flex gap-1 flex-wrap mt-0.5">
                    <RoleBadges isAdmin={u.role === 'administrator'} isTrusted={isTrustedUser(u)} isBlocked={!!u.proposals_blocked} />
                    {!u.is_active && <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded text-red-400 bg-red-500/15">disabled</span>}
                  </div>
                </div>
                <ChevronDown size={16} className={`text-text-muted transition-transform shrink-0 ${isOpen ? 'rotate-180' : ''}`} />
              </button>

              {isOpen && (
                <div className="px-3 pb-3 space-y-3">
                  <p className="text-text-muted text-xs">
                    Joined {shortDate(u.date_joined)} · {u.approved_count} approved · {u.proposal_count} props
                    {u.comp_proposal_count > 0 && <> · {u.comp_approved_count} comp approved · {u.comp_proposal_count} comp props</>}
                  </p>
                  <p className="text-text-muted text-xs">Last seen {relativeTime(u.last_login)}</p>

                  {u.badges.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {u.badges.map(b => (
                        <span key={b.slug} title={b.description}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-surface-overlay text-[11px] text-text-secondary">
                          <span>{b.icon}</span>{b.name}
                        </span>
                      ))}
                    </div>
                  )}

                  {canAct(u) ? (
                    <>
                      <div className="space-y-1.5">
                        <p className="text-footnote font-semibold text-text-secondary">Auto-approve</p>
                        <label className="flex items-center justify-between gap-2 text-sm text-text-secondary">
                          Song edit proposals
                          <ThemedCheckbox variant="switch" checked={u.auto_approve_proposals}
                            onChange={v => doUpdate(u.user_id, { auto_approve_proposals: v })} />
                        </label>
                        <label className="flex items-center justify-between gap-2 text-sm text-text-secondary">
                          Comp file proposals
                          <ThemedCheckbox variant="switch" checked={u.auto_approve_comp_proposals}
                            onChange={v => doUpdate(u.user_id, { auto_approve_comp_proposals: v })} />
                        </label>
                      </div>

                      <div className="space-y-1.5 mb-3">
                        <p className="text-footnote font-semibold text-text-secondary">Roles</p>
                        {([
                          ['Trusted', 'Approves proposals on every channel', !!u.manager_enabled, (on: boolean) => ({ manager_enabled: on })],
                          ['News', 'Posts news', !!u.news_enabled, (on: boolean) => ({ news_enabled: on })],
                          ['Artist', 'Uploads covers to their own folder', !!u.artist_enabled, (on: boolean) => ({ artist_enabled: on })],
                          // The retired roles grant nothing new; they only skip the
                          // proposal limits. Shown while set so they can be cleared.
                          ...(u.role === 'editor' ? [['Former editor', 'Skips proposal limits', true, (on: boolean) => ({ role: on ? 'editor' : 'applicant' } as const)] as const] : []),
                          ...(u.contributor_enabled ? [['Former contributor', 'Skips proposal limits', true, (on: boolean) => ({ contributor_enabled: on })] as const] : []),
                        ] as const).map(([label, sub, checked, payload]) => (
                          <label key={label} className="flex items-center justify-between gap-2 text-sm text-text-secondary cursor-pointer">
                            <span className="min-w-0">
                              {label}
                              <span className="block text-[11px] text-text-muted">{sub}</span>
                            </span>
                            <ThemedCheckbox variant="switch" checked={checked}
                              onChange={v => doUpdate(u.user_id, payload(v))} />
                          </label>
                        ))}
                        <ChannelTrustToggles userId={u.user_id} />
                        <ArtistFolderField user={u} onSave={folder => doUpdate(u.user_id, { artist_folder: folder })} />
                      </div>
                      <ProposalBlockField user={u} onSave={(blocked, reason) => doUpdate(u.user_id, {
                        proposals_blocked: blocked, ...(blocked ? { proposals_blocked_reason: reason } : {}),
                      })} />
                      <AdminPasswordReset user={u} onReset={row => setUsers(list => list.map(x => (x.user_id === row.user_id ? { ...x, ...row } : x)))} />
                      <div className="grid grid-cols-2 gap-2">
                        <button onClick={() => doUpdate(u.user_id, { is_active: !u.is_active })}
                          className="col-span-2 h-11 rounded-full text-subhead font-semibold text-text-primary bg-[var(--fill)] active:bg-[var(--fill-strong)] transition-colors">
                          {u.is_active ? 'Disable account' : 'Enable account'}
                        </button>
                      </div>
                    </>
                  ) : (
                    <p className="text-text-muted text-xs italic">
                      {u.user_id === currentUserId ? "You can't modify your own account here." : 'Administrators can only be modified elsewhere.'}
                    </p>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Stats ─────────────────────────────────────────────────────────────────────

function StatsTab({ applications, proposals, users }: {
  applications: EditorApplication[]; proposals: SongEditProposal[]; users: AdminUser[]
}): JSX.Element {
  const { approved, approvalPct, editors, managers, topEditors, pendingProposals, pendingApplications, applicants } = useAdminStats(applications, proposals, users)

  const metrics = [
    { label: 'Total users',       value: users.length,        color: 'text-accent',        icon: <Users size={16} /> },
    { label: 'Trusted',           value: managers.length,     color: 'text-amber-400',     icon: <Shield size={16} /> },
    { label: 'Former editors',    value: editors.length,      color: 'text-emerald-400',   icon: <UserCheck size={16} /> },
    { label: 'Total proposals',   value: proposals.length,    color: 'text-blue-400',      icon: <FileEdit size={16} /> },
    { label: 'Approved',          value: approved,            color: 'text-emerald-400',   icon: <FileCheck size={16} /> },
    { label: 'Pending proposals', value: pendingProposals,    color: 'text-amber-400',     icon: <Clock size={16} /> },
    { label: 'Artist apps',       value: pendingApplications, color: 'text-amber-400',     icon: <Clock size={16} /> },
    { label: 'Approval rate',     value: `${approvalPct}%`,   color: 'text-purple-400',    icon: <Activity size={16} /> },
    { label: 'Applicants',        value: applicants,          color: 'text-text-muted',    icon: <Users size={16} /> },
  ]

  return (
    <div className="h-full overflow-y-auto p-4">
      <div className="grid grid-cols-2 gap-2.5 mb-6">
        {metrics.map(m => (
          <div key={m.label} className="glass-card relative rounded-[20px] p-3.5">
            <div className={`mb-2 ${m.color}`}>{m.icon}</div>
            <p className={`text-title1 leading-none ${m.color}`}>{m.value}</p>
            <p className="text-text-muted text-[11px] mt-2">{m.label}</p>
          </div>
        ))}
      </div>

      {topEditors.length > 0 && (
        <div>
          <p className="text-footnote font-semibold text-text-secondary mb-3">Top proposers by approvals</p>
          <div className="grid grid-cols-1 gap-2">
            {topEditors.map((u, i) => (
              <div key={u.user_id} className="flex items-center gap-3 px-4 py-3 bg-surface-overlay border border-[var(--separator)] rounded-xl">
                <span className={`text-sm font-black w-6 text-center shrink-0 ${i === 0 ? 'text-yellow-400' : i === 1 ? 'text-slate-400' : i === 2 ? 'text-amber-700' : 'text-text-muted'}`}>
                  {i + 1}
                </span>
                <Avatar src={u.discord_avatar} name={discordHandle(u)} size={8} />
                <div className="flex-1 min-w-0">
                  <p className="text-text-primary text-xs font-semibold truncate">{discordHandle(u)}</p>
                  <p className="text-text-muted text-[10px]">{u.proposal_count} total</p>
                </div>
                <div className="text-right">
                  <p className="text-text-primary text-sm font-bold">{u.approved_count}</p>
                  <p className="text-text-muted text-[9px]">approved</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ── OTP Setup ─────────────────────────────────────────────────────────────────

function OtpSetupPanel({ onEnabled }: { onEnabled: () => Promise<void> }): JSX.Element {
  const { setup, loading, code, setCode, confirming, error, confirm } = useOtpGate(onEnabled)

  if (loading) return <div className="flex items-center justify-center h-32"><Loader2 size={20} className="animate-spin text-text-muted" /></div>
  if (!setup) return <p className="text-red-400 text-sm">Could not load OTP setup.</p>

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-text-primary text-base font-bold flex items-center gap-2"><KeyRound size={16} /> Enable 2FA</h2>
        <p className="text-text-muted text-sm mt-1.5 leading-relaxed">Admins must enable two-factor authentication. Scan the QR code with your authenticator app.</p>
      </div>
      {setup.qr_code && (
        <div className="bg-white p-4 rounded-2xl flex items-center justify-center w-fit mx-auto">
          <img src={setup.qr_code} alt="OTP QR code" className="w-40 h-40" />
        </div>
      )}
      {setup.otp_secret && (
        <div>
          <p className="text-text-muted text-[10px] mb-1.5">Manual entry:</p>
          <code className="block bg-[var(--fill)] border border-transparent rounded-xl px-3.5 py-2.5 text-text-primary text-xs font-mono break-all">{setup.otp_secret}</code>
        </div>
      )}
      <label className="block">
        <span className="block text-xs font-semibold text-text-muted mb-1.5">Verification code</span>
        <input type="text" inputMode="numeric" value={code}
          onChange={e => setCode(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && confirm()} placeholder="123456"
          className="w-full bg-surface-overlay border border-[var(--separator)] rounded-xl px-4 py-2.5 text-text-primary text-base focus:outline-none focus:border-accent/50 font-mono tracking-[0.5em] text-center"
        />
      </label>
      {error && (
        <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-red-500/10 text-red-500 text-footnote">
          <AlertCircle size={13} className="shrink-0 mt-0.5" /> {error}
        </div>
      )}
      <button onClick={confirm} disabled={confirming || !code}
        className="w-full py-2.5 rounded-xl bg-accent text-[var(--bg)] text-sm font-semibold hover:opacity-90 active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-40">
        {confirming && <Loader2 size={14} className="animate-spin" />} Verify & enable
      </button>
    </div>
  )
}
