import { useState, memo, useCallback, useEffect, useMemo, useRef } from 'react'
import {
  ChevronLeft, Users, Clock, CheckCircle, XCircle, ShieldCheck, BarChart2,
  Loader2, RefreshCw, FileEdit, KeyRound, Check, AlertCircle, RotateCcw,
  ChevronDown, ChevronUp, Shield, MessageSquare, Calendar,
  Hash, Plus, UserCheck, FileCheck, Activity, Pencil, X as XIcon, ChevronDown as ChevronDownIcon,
  History, Play, PictureInPicture2,
} from 'lucide-react'
import { apiFetch, loadAllSongs, songToTrack } from '../lib/juicewrldApi'
import type { Track } from '../types'
import { AlbumArtThumbnail } from './AlbumArtThumbnail'
import SongContextMenu, { type SongContextMenuState } from './SongContextMenu'
import { UserName } from './queueMenus'
import { openSongPage } from '../lib/songPage'
import { navigateFromWindow, attachToMainWindow } from '../lib/windowSync'
import type { JWApiSong } from '../lib/juicewrldApi'
import { useStore, useStorePick, IS_FLOAT_WINDOW } from '../store/useStore'
import { displayName } from '../store/chatStore'
import { discordHandle, errorMessage } from '../lib/format'
import * as userApi from '../lib/userApi'
import type { EditorApplication, SongEditProposal, AdminUser, ProposalStatus } from '../lib/userApi'
import { matchesQuery, relativeTime, shortDate, STATUS_STYLE, StatusChip, Avatar, Empty, AppSection, QueueSearch, ProposalDiff } from './adminShared'
import ReportsTab from './ReportsTab'
import FeedbackTab from './FeedbackTab'
import CompProposalsTab from './CompProposalsTab'
import CompReplaceTab from './CompReplaceTab'
import CoverArtTab from './CoverArtTab'
import ArtistFolderField from './ArtistFolderField'
import CommunityEditsTab from './CommunityEditsTab'
import FootageSubmissionsTab from './FootageSubmissionsTab'
import LoreSuggestionsTab from './LoreSuggestionsTab'
import ChannelsTab from './ChannelsTab'
import NewsChannelsTab from './NewsChannelsTab'
import EraTab from './EraTab'
import CdnNodesTab from './CdnNodesTab'
import BetaTab from './BetaTab'
import LogsTab from './LogsTab'
import LyricsGenAdminTab from './LyricsGenAdminTab'
import ThanksAdminTab from './ThanksAdminTab'
import WrldFootageAdminTab from './WrldFootageAdminTab'
import GroupBuyProposalsTab from './GroupBuyProposalsTab'
import FootageProposalsTab from './FootageProposalsTab'
import IpBlocklistAdminTab from './IpBlocklistAdminTab'
import PersonSuggestionsTab from './PersonSuggestionsTab'
import SongLinksAdminTab from './SongLinksAdminTab'
import LyricAnnotationsAdminTab from './LyricAnnotationsAdminTab'
import ApiKeysAdminTab from './ApiKeysAdminTab'
import SupportBotAdminTab from './SupportBotAdminTab'
import SnippetSuggestionsTab from './SnippetSuggestionsTab'
import CoverSuggestionsTab from './CoverSuggestionsTab'
import AdminSidebar from './AdminSidebar'
import {
  BulkButton, CardChip, CardLabel, CardThumb, LoadMore, NoteQuote, QueueCard, QueueEmpty, QueueFilter, QueueGroupHeader, QueueList, QueuePage,
  QueueSearchField, RefreshButton, ReverseButton, ReviewBar, ReviewedLine, StatusDot, useQueueKeys, useQueueOpen, PageSection, Pane, QueueFailed,
} from './adminQueue'
import { FilePen } from 'lucide-react'
import { useStaffRoles } from '../hooks/useStaffRoles'
import { useCanEdit, useCanManage } from '../hooks/useChannelRoles'
import { useAdminQueue, type AdminTab } from '../hooks/useAdminQueue'
import { useOtpGate } from '../hooks/useOtpGate'
import { useVisitedTabs } from '../hooks/useVisitedTabs'
import { useReviseProposalForm } from '../hooks/useReviseProposalForm'
import { useProposalsTabData } from '../hooks/useProposalsTabData'
import { autoApproveApplies, isFormerProposer, isTrustedUser, useAdminUsersList } from '../hooks/useAdminUsersList'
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
import { useContentMotion } from '../hooks/useContentMotion'
import { askFirst } from '../lib/askFirst'

type Tab = AdminTab

// Sections that draw their own page header: every one but Logs, which runs the
// full width under the plain title row.
const OWN_HEADER_TABS = new Set<AdminTab>(['proposals', 'cover-art', 'community-edits', 'lore-suggestions', 'comp-proposals', 'comp-replace', 'applications', 'reports', 'feedback', 'users', 'stats', 'channels', 'news-channels', 'eras', 'cdn-nodes', 'beta', 'lyrics', 'thanks', 'wrld-footage', 'footage-proposals', 'group-buys', 'song-links', 'annotations', 'person-fixes', 'ip-blocklist', 'api-keys', 'snippet-fixes', 'cover-fixes', 'footage-submissions', 'support-bot'])
const ICON_BTN = 'shrink-0 p-2 rounded-xl text-text-muted hover:text-text-primary hover:bg-[var(--fill)] transition-colors'

// ── Main Page ─────────────────────────────────────────────────────────────────

// `embedded` renders the page as a panel inside another view (the editor
// profile's Admin tab) - no back button, page title, or window-control
// clearance, since the host view owns that chrome.
export default function AdminPage({ embedded = false, initialTab, onExit }: {
  embedded?: boolean
  /** Which section to show - used by EditorProfileView's managerOnly mobile
   *  landing (the only remaining embedded caller). Standalone falls back to
   *  the URL-derived tab below instead. */
  initialTab?: AdminTab
  /** Embedded-only: lets the host (EditorProfileView) close this panel and
   *  return to its own page. */
  onExit?: () => void
}): JSX.Element {
  const { account, loadAccount, showNowPlaying, showQueue, setActiveAdminTab, activeChannel, channels, activeAdminTab } = useStorePick('account', 'loadAccount', 'showNowPlaying', 'showQueue', 'setActiveAdminTab', 'activeChannel', 'channels', 'activeAdminTab')
  // Pop-out windows don't own the view state - setActiveView would go nowhere
  // there. See navigateFromWindow.
  const go = navigateFromWindow
  const isElectron = navigator.userAgent.includes('Electron')
  // Also renders as its own window (FloatApp's `admin` view), which has its
  // own title bar, so the main window's control clearance doesn't apply there.
  const floating = IS_FLOAT_WINDOW && !embedded
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const el = (window as any).electron
  // The frameless window's controls sit over the top-right corner.
  const needsWindowControlClearance = !embedded && !floating && isElectron && !showNowPlaying && !showQueue
  // Falls back to the standalone console's own deep link (see
  // ADMIN_TAB_PATHS) when nobody passed an explicit initialTab - only
  // relevant when not embedded, since the embedded panel has no URL of its
  // own and always arrives with an explicit initialTab from its host
  // (e.g. EditorProfileView's Admin tile) instead.
  const effectiveInitialTab = initialTab ?? (embedded ? undefined : activeAdminTab ?? undefined)
  // Scoped to the active channel, not "any channel" - a manager grant on one
  // channel shouldn't leave this nav/content visible (and then erroring) on
  // a channel they don't actually manage. See useChannelRoles for the same
  // pattern used elsewhere.
  const { isAdmin: isFullAdmin, canReviewStaff: canAccessStaff } = useStaffRoles(account, activeChannel, channels)
  // Cover art is the exception: songs aren't per channel, so the server asks
  // for a primary-channel manager (or admin) whichever channel is active.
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
    canLoad: canAccessStaff,
    isFullAdmin,
    gateNonProposalTabs: true,
    activeChannel,
    initialTab: effectiveInitialTab ?? 'proposals',
    managerNavIds: ['proposals', 'cover-art', 'community-edits', 'footage-submissions', 'group-buys', 'song-links', 'annotations', 'person-fixes', 'snippet-fixes', 'cover-fixes', 'footage-proposals', 'comp-proposals', 'comp-replace'],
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
  // still offers a compact in-page tab row below to move between sections
  // without leaving the page (embedded mode only ever switches local state;
  // standalone also updates the URL so the switch is a real deep link).
  const activeNavItem = nav.find(n => n.id === tab)
  const switchTab = (t: AdminTab): void => {
    setTab(t)
    if (!embedded) setActiveAdminTab(t)
  }
  // A pop-out stays mounted when it's asked for another section (an admin
  // tile clicked while it's open), so follow the store's tab instead of only
  // reading it at mount.
  useEffect(() => {
    if (floating && activeAdminTab && activeAdminTab !== tab) setTab(activeAdminTab)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floating, activeAdminTab])

  // Moves the console into its own window and takes the main window back to
  // where it was, so the page isn't open twice.
  const detach = (): void => {
    el?.openFloatWindow?.('admin', { tab })
    const prev = useStore.getState().previousView
    go(prev && prev !== 'admin' ? prev : 'api-tracker')
  }

  // Each tab's content, once mounted, stays mounted (just hidden) instead of
  // being torn down and rebuilt every time you switch away and back - an
  // unmount/remount was re-triggering every <img> in the tab (avatars, song
  // art) on every single switch, which for a list of any size fired hundreds
  // of redundant image requests for data that hadn't changed.
  const visited = useVisitedTabs(tab)
  const contentRef = useRef<HTMLDivElement>(null)
  useContentMotion(contentRef, tab)

  if (!canAccessStaff) return (
    <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center">
      <Shield size={28} className="text-text-muted" />
      <p className="text-text-primary font-semibold text-sm">Staff access required</p>
      <button onClick={() => go('api-tracker')} className="text-xs text-accent hover:underline">Go back</button>
    </div>
  )

  // Admins only, deliberately. A manager approving proposals is making the same
  // kind of irreversible change, so gating them on 2FA as well would be the
  // right call - but they can't satisfy it: GET accounts/otp/setup/ answers
  // "Administrator access required.", so a manager with otp_enabled false would
  // be parked in front of a panel whose first request 403s, with no way through
  // to the review queues. Enforcing this is the API's job; don't tighten it here
  // until that endpoint accepts a manager token.
  if (isFullAdmin && !otpEnabled) return (
    <div className="flex-1 overflow-y-auto flex items-center justify-center p-8">
      <div className="w-full max-w-sm">
        <OtpSetupPanel onEnabled={async () => { await loadAccount() }} />
      </div>
    </div>
  )

  // Queues and tools that draw their own page title; every other section
  // gets the plain title row below.
  const ownsHeader = OWN_HEADER_TABS.has(tab)
  const consoleTitle = isFullAdmin ? 'Admin' : 'Manager'

  const backControl = embedded && onExit ? (
    <button onClick={onExit} title="Back to the dashboard" className={ICON_BTN}><ChevronLeft size={16} /></button>
  ) : floating ? (
    // No "Back" in a pop-out - there's nothing behind it. Docking puts the
    // console back in the main window and closes this one.
    <button onClick={() => { attachToMainWindow({ view: 'admin', tab }); el?.closeSelf?.() }}
      title="Move back into the main window" className={ICON_BTN}><PictureInPicture2 size={14} /></button>
  ) : !embedded ? (
    <button onClick={() => go('api-tracker')} title="Back" className={ICON_BTN}><ChevronLeft size={16} /></button>
  ) : null
  const popOut = !embedded && !floating && el?.openFloatWindow ? (
    <button onClick={detach} title="Open in its own window" className={ICON_BTN}><PictureInPicture2 size={14} /></button>
  ) : null

  return (
    // A floating side pill sits over the window's edge; step the sidebar (and,
    // with the pill on the right, the content) clear of it (AutoHideNav).
    <div className="flex-1 flex h-full overflow-hidden" style={{
      paddingLeft: 'var(--nav-side-left, 0px)',
      paddingRight: 'var(--nav-side-right, 0px)',
      ...(needsWindowControlClearance ? { paddingTop: 36 } : null),
    }}>
      {nav.length > 1 && (
        <AdminSidebar nav={nav} tab={tab} onSelect={switchTab} title={consoleTitle}
          subtitle={embedded ? null : account?.discord_username} leading={backControl} trailing={popOut} />
      )}
      <main className="flex-1 min-w-0 flex flex-col overflow-hidden">
      {nav.length <= 1 && (backControl || popOut) && (
        <div className="shrink-0 flex items-center gap-1 px-4 pt-3">{backControl}<span className="flex-1" />{popOut}</div>
      )}
      {!ownsHeader && (
        <div className="shrink-0 flex items-center gap-3 px-5 md:px-8 pt-6 pb-3">
          <h1 className="min-w-0 flex-1 truncate text-[22px] font-bold tracking-tight text-text-primary leading-tight">{activeNavItem?.label ?? consoleTitle}</h1>
        </div>
      )}

      {error && (
        <div className="mx-5 md:mx-8 mt-3 flex items-start gap-2 px-4 py-3 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 text-xs shrink-0">
          <AlertCircle size={13} className="shrink-0 mt-0.5" /> {error}
        </div>
      )}

      {/* The tab body stays mounted through a reload (switching a status
          filter, hitting refresh, etc.) instead of being replaced by a
          spinner - that was unmounting each tab's local state (selection,
          draft notes, cached song lookups) on every refetch. */}
      <QueueFailed.Provider value={!!error}>
      <div ref={contentRef} className="flex-1 overflow-hidden relative">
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
              loading={loading}
              onRefresh={() => refresh()}
            />
          </div>
        )}
        {visited.has('cover-art') && canReviewCoverArt && (
          <div className={tab === 'cover-art' ? 'h-full' : 'hidden'}>
            <CoverArtTab onCountsChanged={refreshCoverArtCount} />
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
        {visited.has('comp-proposals') && (
          <div className={tab === 'comp-proposals' ? 'h-full' : 'hidden'}>
            <CompProposalsTab embedded onChanged={() => refresh()} />
          </div>
        )}
        {visited.has('comp-replace') && (
          <div className={tab === 'comp-replace' ? 'h-full' : 'hidden'}>
            <CompReplaceTab />
          </div>
        )}
        {visited.has('applications') && (
          <div className={tab === 'applications' ? 'h-full' : 'hidden'}>
            <ApplicationsTab
              applications={applications}
              onReviewed={(updated) => setApplications(prev => prev.map(a => a.id === updated.id ? updated : a))}
              loading={loading}
              onRefresh={() => refresh()}
            />
          </div>
        )}
        {visited.has('reports') && (
          <div className={tab === 'reports' ? 'h-full' : 'hidden'}>
            <ReportsTab reports={reports} status={reportStatus} setStatus={setReportStatus} onChanged={() => refresh()}
              onReviewed={(id, next) => setReports(prev => {
                const now = reportStatusRef.current
                return now && next.status !== now ? prev.filter(r => r.id !== id) : prev.map(r => r.id === id ? { ...r, ...next } : r)
              })} loading={loading} onRefresh={() => refresh()} />
          </div>
        )}
        {visited.has('feedback') && (
          <div className={tab === 'feedback' ? 'h-full' : 'hidden'}>
            <FeedbackTab feedback={feedback} filter={feedbackFilter} setFilter={setFeedbackFilter} loading={loading} onRefresh={() => refresh()} />
          </div>
        )}
        {visited.has('users') && (
          <div className={tab === 'users' ? 'h-full' : 'hidden'}>
            <UsersTab users={users} setUsers={setUsers} currentUserId={account?.id} loading={loading} onRefresh={() => refresh()} />
          </div>
        )}
        {visited.has('stats') && (
          <div className={tab === 'stats' ? 'h-full' : 'hidden'}>
            <StatsTab applications={applications} proposals={proposals} users={users} loading={loading} onRefresh={() => refresh()} />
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
        {visited.has('beta') && (
          <div className={tab === 'beta' ? 'h-full' : 'hidden'}>
            <BetaTab />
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
        {visited.has('snippet-fixes') && (
          <div className={tab === 'snippet-fixes' ? 'h-full' : 'hidden'}>
            <SnippetSuggestionsTab />
          </div>
        )}
        {visited.has('cover-fixes') && (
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
        {visited.has('group-buys') && (
          <div className={tab === 'group-buys' ? 'h-full' : 'hidden'}>
            <GroupBuyProposalsTab />
          </div>
        )}
        {visited.has('ip-blocklist') && (
          <div className={tab === 'ip-blocklist' ? 'h-full' : 'hidden'}>
            <IpBlocklistAdminTab openFlags={openSecurityFlags ?? 0} onOpenFlags={setOpenSecurityFlags} />
          </div>
        )}
        {visited.has('song-links') && (
          <div className={tab === 'song-links' ? 'h-full' : 'hidden'}>
            <SongLinksAdminTab />
          </div>
        )}
        {visited.has('annotations') && (
          <div className={tab === 'annotations' ? 'h-full' : 'hidden'}>
            <LyricAnnotationsAdminTab />
          </div>
        )}
        {visited.has('person-fixes') && (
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
      </QueueFailed.Provider>
      </main>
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
    <div className="flex flex-col rounded-xl overflow-hidden border border-accent/30 bg-[var(--fill)]">
      {/* Panel header */}
      <div className="shrink-0 flex items-center gap-2 px-4 py-3 bg-[var(--surface-raised)]">
        <Pencil size={13} className="text-accent" />
        <span className="text-text-primary text-xs font-semibold flex-1">Revise proposal</span>
        <button onClick={onClose} title="Close" className="p-1 rounded text-text-muted hover:text-text-primary transition-colors">
          <XIcon size={14} />
        </button>
      </div>

      <div className="p-4 space-y-3">
        {/* Field editors */}
        {Object.entries(fields).map(([key, val]) => (
          <div key={key} className="rounded-xl border border-[var(--border)] overflow-hidden">
            <div className="flex items-center gap-2 px-3 py-1.5 bg-[var(--surface-raised)]">
              <span className="font-mono text-[10px] text-text-muted flex-1">{key.replace(/_/g, ' ')}</span>
              <button onClick={() => removeField(key)} className="text-[10px] text-red-400 hover:text-red-300 transition-colors">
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
        <div className="rounded-xl border border-dashed border-[var(--border)] overflow-hidden">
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
              className="flex-1 min-w-0 bg-[var(--surface)] text-text-primary text-xs px-2 py-1.5 rounded-lg border border-[var(--border)] focus:outline-none focus:border-accent/40"
            />
            <button
              onClick={() => addField(addKey)}
              disabled={!addKey}
              className="px-3 py-1.5 rounded-lg bg-accent/10 hover:bg-accent/20 text-accent text-xs font-semibold disabled:opacity-40 transition-colors"
            >
              Add
            </button>
          </div>
        </div>

        {/* Review note */}
        <div className="rounded-xl border border-[var(--border)] overflow-hidden">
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
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-red-500/10 text-red-400 text-xs border border-red-500/20">
            <AlertCircle size={12} />{err}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="shrink-0 flex items-center gap-2 px-4 py-3 bg-[var(--surface-raised)]">
        <button onClick={onClose} className="px-3 py-1.5 rounded-lg text-xs text-text-muted hover:text-text-primary transition-colors">
          Cancel
        </button>
        <button
          onClick={submit}
          disabled={saving || Object.keys(fields).length === 0}
          className="flex-1 px-3 py-1.5 rounded-lg bg-accent hover:bg-accent/90 text-[var(--bg)] text-xs font-semibold transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5"
        >
          {saving ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
          Save revision
        </button>
      </div>
    </div>
  )
}

// ── Song edits (card feed) ────────────────────────────────────────────────────

// Cards per "Show more". The feed draws a card per proposal, so it pages
// smaller than the old list did.
const FEED_PAGE = 60

function FieldChips({ fields }: { fields: string[] }): JSX.Element | null {
  if (!fields.length) return null
  const shown = fields.slice(0, 6)
  return (
    <span className="flex items-center gap-1 flex-wrap">
      {shown.map(f => (
        <span key={f} className="px-1.5 py-0.5 rounded-md bg-[var(--fill)] text-[10px] text-text-secondary font-mono">{f.replace(/_/g, ' ')}</span>
      ))}
      {fields.length > shown.length && <span className="text-[10px]">+{fields.length - shown.length}</span>}
    </span>
  )
}

// Memoized because the "All" filter holds the whole proposal archive: a closed
// card's props don't change while the reviewer types in the search box or in
// the open card's note. `onToggle` is stable; only the open card gets children.
const ProposalCard = memo(function ProposalCard({ item, track, open, showStatus, onToggle, onMenu, children }: {
  item: SongEditProposal
  /** The song the proposal targets, from the shared catalogue copy. Absent
   *  for new-song proposals and until the catalogue loads. */
  track?: Track
  open: boolean
  showStatus: boolean
  onToggle: (id: number) => void
  onMenu: (track: Track, songId: number, e: React.MouseEvent) => void
  children?: React.ReactNode
}): JSX.Element {
  return (
    <QueueCard
      id={item.id}
      open={open}
      onToggle={() => onToggle(item.id)}
      onContextMenu={track && item.song != null ? e => onMenu(track, item.song as number, e) : undefined}
      status={item.status}
      showStatus={showStatus}
      muted={item.status !== 'pending'}
      leading={<CardThumb>{track ? <AlbumArtThumbnail track={track} fill className="w-full h-full" /> : <FilePen size={18} />}</CardThumb>}
      eyebrow={<>
        <span className="font-medium text-text-secondary capitalize">{item.change_type}</span>
        {item.song_public_id != null && <span className="flex items-center gap-0.5"><Hash size={9} />{item.song_public_id}</span>}
        <UserName id={item.editor_id} name={item.editor_username} />
        {item.status === 'pending' && <SubmitterBadge userId={item.editor_id} />}
        <span>{relativeTime(item.created_at)}</span>
        {!!item.vote_count && <span>{item.vote_count} {item.vote_count === 1 ? 'vote' : 'votes'}</span>}
      </>}
      title={item.title || `Proposal #${item.id}`}
      meta={<FieldChips fields={Object.keys(item.proposed_data || {})} />}
    >
      {children}
    </QueueCard>
  )
})

function ProposalsTab({ proposals: loaded, status, setStatus, onChanged, onReviewed, channel, loading, onRefresh }: {
  proposals: SongEditProposal[]
  status: ProposalStatus | ''
  setStatus: (s: ProposalStatus | '') => void
  onChanged: () => void
  onReviewed: (updated: SongEditProposal) => void
  channel?: string
  loading: boolean
  onRefresh: () => void
}): JSX.Element {
  const [actionId,    setActionId]    = useState<number | null>(null)
  const [notes,       setNotes]       = useState<Record<number, string>>({})
  const [revising,    setRevising]    = useState(false)
  const [shown, setShownCards] = useState(FEED_PAGE)
  const pageRef = useRef<HTMLDivElement>(null)
  const { rows: proposals, isSending, review: sendReview } = useReviewQueue('song-edits', loaded, status === 'pending')

  // The open card is `selected` for the data hook (history, play state), so
  // the hook's sorted list drives it; the hook takes the selection back as
  // an object.
  const [openId, setOpenId] = useState<number | null>(null)
  const selected = useMemo(() => proposals.find(p => p.id === openId) ?? null, [proposals, openId])
  const {
    sortBy, setSortBy, query, setQuery, sortedProposals,
    dropCache, setArchive, archive, archiveLoading, archiveError,
    historyOpen, openHistory, expandedPast, setExpandedPast,
    history, pastCount, loadingSongId, setLoadingSongId, playError, setPlayError,
  } = useProposalsTabData(proposals, channel, selected)
  const [queueOpen, setQueueOpen] = useQueueOpen(sortedProposals, p => p.id)
  useEffect(() => { setOpenId(queueOpen) }, [queueOpen])
  const openRef = useRef(queueOpen)
  openRef.current = queueOpen
  const toggle = useCallback((id: number) => setQueueOpen(openRef.current === id ? null : id), [setQueueOpen])

  const cards = useMemo(() => sortedProposals.slice(0, shown), [sortedProposals, shown])
  useQueueKeys(useMemo(() => cards.map(p => p.id), [cards]), queueOpen, setQueueOpen, pageRef)
  useEffect(() => { setShownCards(FEED_PAGE) }, [status, sortBy])

  const { playTrack } = useStorePick('playTrack')
  const canEdit = useCanEdit()

  // Covers and the song menu come from the shared catalogue copy (one bulk
  // fetch, cached), keyed by the internal song id the proposals carry.
  const [tracksById, setTracksById] = useState<Map<number, Track>>(() => new Map())
  useEffect(() => {
    let live = true
    loadAllSongs()
      .then(songs => { if (live) setTracksById(new Map(songs.map(s => [s.id, songToTrack(s)]))) })
      .catch(() => {})
    return () => { live = false }
  }, [])
  const [ctxMenu, setCtxMenu] = useState<SongContextMenuState | null>(null)
  const openMenu = useCallback((track: Track, songId: number, e: React.MouseEvent) => {
    setCtxMenu({ track, songId, x: e.clientX, y: e.clientY })
  }, [])

  // Plays the song a proposal targets, so a reviewer can hear what they're
  // approving without leaving the queue. Fetched per click rather than per
  // card opened.
  const playProposalSong = async (songId: number): Promise<void> => {
    setPlayError(null)
    setLoadingSongId(songId)
    try {
      const song = await apiFetch<JWApiSong>(`/songs/${songId}/`)
      const track = songToTrack(song)
      // An unsurfaced song is a real catalog entry with no file behind it -
      // the proposal is still reviewable, there's just nothing to play.
      if (!track.path) { setPlayError('No file on this song to play'); return }
      playTrack(track, [track])
    } catch {
      setPlayError('Could not load this song')
    } finally {
      setLoadingSongId(null)
    }
  }

  // A refetch replaces the rows wholesale, so a half-written revision no
  // longer lines up with what's on screen. Typing in the search box must not
  // trip this, nor an earlier review's answer coming in, so it keys off the
  // open proposal itself.
  useEffect(() => { setRevising(false) }, [selected, queueOpen])

  const doReview = (p: SongEditProposal, action: 'approve' | 'reject') => sendReview(p.id, async () => {
    const updated = await userApi.adminReviewProposal(p.id, { action, review_notes: notes[p.id] || '', channel })
    dropCache(p.id); setArchive(null)
    refreshSubmitterStats(updated.editor_id)
    // The endpoint hands back the updated row, so apply it in place instead
    // of refetching the whole queue. Refresh is still there.
    onReviewed(updated)
  }, { failed: `Couldn't ${action} “${p.title || `Proposal #${p.id}`}”`, reopen: () => setQueueOpen(p.id) })

  const doReverse = async (id: number) => {
    if (!(await askFirst({ title: 'Reverse this approval?', text: 'The song goes back to how it was before the edit.', action: 'Reverse', danger: true }))) return
    setActionId(id)
    try {
      const updated = await userApi.adminReverseProposal(id, channel)
      dropCache(id); setArchive(null)
      refreshSubmitterStats(updated.editor_id)
      onReviewed(updated)
    }
    catch (e) { showAppToast(errorMessage(e, "Couldn't reverse the proposal")) } finally { setActionId(null) }
  }

  // Keyed off the full (unfiltered-by-search) list so the group header's
  // count and "Accept all" reflect what's actually pending, not just what
  // the search box happens to be showing.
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
    if (!(await askFirst({ title: `${action === 'approve' ? 'Approve' : 'Deny'} ${pending.length === 1 ? 'the pending proposal' : `all ${pending.length} pending proposals`} from ${pending[0].editor_username} (#${editorId})?`, action: action === 'approve' ? 'Approve' : 'Deny' }))) return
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

  const body = (p: SongEditProposal): JSX.Element => revising ? (
    <RevisePanel
      proposal={p}
      onClose={() => setRevising(false)}
      onDone={() => { setRevising(false); onChanged() }}
      channel={channel}
    />
  ) : (
    <>
      {(p.song != null || p.status === 'pending') && (
        <div className="flex flex-wrap gap-2">
          {p.song != null && (
            <CardChip onClick={() => playProposalSong(p.song as number)} disabled={loadingSongId != null} title="Play this song">
              {loadingSongId === p.song ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />} Play song
            </CardChip>
          )}
          {p.song != null && (
            <CardChip onClick={openHistory} active={historyOpen}>
              <History size={12} />
              {/* The count is unknown until the archive loads, so the label
                  stays generic rather than promising a number. */}
              {archive ? (pastCount === 0 ? 'No earlier proposals' : `${pastCount} earlier proposal${pastCount === 1 ? '' : 's'}`) : 'Song history'}
              {historyOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
            </CardChip>
          )}
          {p.status === 'pending' && (
            <CardChip onClick={() => setRevising(true)} disabled={isSending(p.id)}><Pencil size={12} /> Revise</CardChip>
          )}
        </div>
      )}
      {playError && <p className="flex items-center gap-1.5 text-[11px] text-amber-400"><AlertCircle size={11} /> {playError}</p>}

      {/* Song history - every proposal ever filed against this song, so a
          reviewer can see whether a field has been fought over before, or
          whether this editor is re-submitting something already rejected.
          Expanding a row shows its diff in place. */}
      {historyOpen && p.song != null && (
        <div className="rounded-xl bg-[var(--fill)] max-h-72 overflow-y-auto">
          {archiveLoading && <div className="flex justify-center py-4"><Loader2 size={14} className="animate-spin text-text-muted" /></div>}
          {archiveError && (
            <p className="flex items-center gap-1.5 px-4 py-3 text-[11px] text-amber-400"><AlertCircle size={11} /> Could not load this song&apos;s history</p>
          )}
          {archive && history.length <= 1 && (
            <p className="px-4 py-3 text-[11px] text-text-muted">No other proposals have been filed for this song.</p>
          )}
          {archive && history.length > 1 && history.map(row => {
            const isViewing = row.id === p.id
            const rowOpen = expandedPast === row.id
            return (
              <div key={row.id}>
                <button onClick={() => setExpandedPast(rowOpen ? null : row.id)}
                  className={`w-full flex items-center gap-2 px-3.5 py-2 text-left transition-colors ${isViewing ? 'bg-accent/10' : 'hover:bg-[var(--fill-strong)]'}`}>
                  <StatusDot status={row.status} />
                  <span className="text-[11px] text-text-primary truncate flex-1 min-w-0">{row.title || `Proposal #${row.id}`}</span>
                  {isViewing && <span className="text-[9px] text-accent font-semibold shrink-0">this one</span>}
                  <UserName id={row.editor_id} name={row.editor_username} className="text-[10px] text-text-muted shrink-0" />
                  <span className="text-[10px] text-text-muted shrink-0">{shortDate(row.created_at)}</span>
                  {rowOpen ? <ChevronUp size={11} className="text-text-muted shrink-0" /> : <ChevronDown size={11} className="text-text-muted shrink-0" />}
                </button>
                {rowOpen && (
                  <div className="px-3.5 pb-3">
                    {row.review_notes && (
                      <p className="pt-1 pb-2 text-[11px] text-text-muted italic">{row.reviewer_username ? `${row.reviewer_username}: ` : ''}{row.review_notes}</p>
                    )}
                    <ProposalDiff proposal={row} className="space-y-2" />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      <ProposalDiff proposal={p} className="space-y-2" />

      <SubmitterPanel userId={p.editor_id} name={p.editor_username} />

      {p.editor_notes && <NoteQuote who={`${p.editor_username} wrote`}>{p.editor_notes}</NoteQuote>}
      {p.review_notes && <NoteQuote who={`Review note${p.reviewer_username ? ` from ${p.reviewer_username}` : ''}`}>{p.review_notes}</NoteQuote>}

      {p.status === 'pending' ? (
        <ReviewBar
          note={notes[p.id] || ''}
          onNote={v => setNotes(n => ({ ...n, [p.id]: v }))}
          busy={isSending(p.id)}
          onReject={() => void doReview(p, 'reject')}
          onApprove={() => void doReview(p, 'approve')}
        />
      ) : (
        <div className="flex items-center gap-3">
          <div className="flex-1"><ReviewedLine reviewer={p.reviewer_username} /></div>
          {p.status === 'approved' && <ReverseButton onClick={() => doReverse(p.id)} busy={actionId !== null} />}
        </div>
      )}
    </>
  )

  const pendingCount = proposals.filter(p => p.status === 'pending').length

  return (
    <QueuePage
      scrollRef={pageRef}
      wide
      title="Song edits"
      description="Changes editors proposed to song data. Approving writes them to the song."
      actions={<RefreshButton onClick={onRefresh} loading={loading} />}
      toolbar={<>
        <QueueFilter
          options={PROPOSAL_FILTERS.map(f => ({ ...f, count: f.id === status ? (status === 'pending' ? pendingCount : proposals.length) : undefined }))}
          value={status} onChange={setStatus} />
        <QueueFilter options={PROPOSAL_SORTS} value={sortBy} onChange={setSortBy} />
        <QueueSearchField value={query} onChange={setQuery} placeholder="Search title, editor, #id"
          matches={sortedProposals.length} total={proposals.length} />
      </>}
    >
      {proposals.length === 0 && (
        <QueueEmpty loading={loading} title={status === 'pending' ? 'Nothing to review' : 'No proposals here'}
          hint={status === 'pending' ? 'Song edits from editors show up here.' : undefined} />
      )}
      {proposals.length > 0 && sortedProposals.length === 0 && <QueueEmpty title="No matches" hint="Nothing loaded matches that search." />}

      <QueueList loading={loading && proposals.length > 0}>
        {cards.flatMap((item, idx) => {
          const card = (
            <ProposalCard key={item.id} item={item} track={item.song != null ? tracksById.get(item.song) : undefined}
              open={queueOpen === item.id} showStatus={status === ''} onToggle={toggle} onMenu={openMenu}>
              {queueOpen === item.id ? body(item) : undefined}
            </ProposalCard>
          )
          if (sortBy !== 'user' || (idx > 0 && cards[idx - 1].editor_id === item.editor_id)) return [card]
          const pendingN = pendingByUser.get(item.editor_id) ?? 0
          return [
            <QueueGroupHeader key={`u${item.editor_id}`} flipKey={`u${item.editor_id}`} label={<UserName id={item.editor_id} name={item.editor_username} />}>
              {pendingN > 1 && (
                <>
                  <BulkButton tone="approve" onClick={() => doReviewAllForUser(item.editor_id, 'approve')}>
                    <CheckCircle size={12} /> Accept all ({pendingN})
                  </BulkButton>
                  <BulkButton tone="reject" onClick={() => doReviewAllForUser(item.editor_id, 'reject')}>
                    <XCircle size={12} /> Deny all ({pendingN})
                  </BulkButton>
                </>
              )}
            </QueueGroupHeader>,
            card,
          ]
        })}
      </QueueList>

      <LoadMore left={sortedProposals.length - cards.length} step={FEED_PAGE} onClick={() => setShownCards(s => s + FEED_PAGE)} />

      {ctxMenu && (
        <SongContextMenu
          state={ctxMenu}
          onClose={() => setCtxMenu(null)}
          canEdit={canEdit}
          onInfo={() => ctxMenu.songId != null && openSongPage(ctxMenu.songId)}
          onPlay={ctxMenu.track.path ? () => playTrack(ctxMenu.track, [ctxMenu.track]) : undefined}
        />
      )}
    </QueuePage>
  )
}

// ── Applications (card feed) ──────────────────────────────────────────────────

type AppFilter = 'pending' | 'reviewed' | ''
const APP_FILTERS: { id: AppFilter; label: string }[] = [
  { id: 'pending', label: 'Pending' },
  { id: 'reviewed', label: 'Reviewed' },
  { id: '', label: 'All' },
]

function ApplicationsTab({ applications: loaded, onReviewed, loading, onRefresh }: {
  applications: EditorApplication[]
  onReviewed: (updated: EditorApplication) => void
  loading: boolean
  onRefresh: () => void
}): JSX.Element {
  const [notes,    setNotes]    = useState<Record<number, string>>({})
  // Artist applications: the folder to give, when not the one they asked for.
  const [folders,  setFolders]  = useState<Record<number, string>>({})
  const [filter,   setFilter]   = useState<AppFilter>('pending')
  const [query,    setQuery]    = useState('')
  const pageRef = useRef<HTMLDivElement>(null)

  const { rows: applications, isSending, review: sendReview } = useReviewQueue('applications', loaded, filter === 'pending')

  // Every application comes down in one list, so the filter and search are
  // both client-side.
  const inFilter = useMemo(() => applications.filter(a =>
    filter === '' ? true : filter === 'pending' ? a.status === 'pending' : a.status !== 'pending'), [applications, filter])
  const visible = useMemo(() => inFilter.filter(a =>
    matchesQuery(query, displayName(a), a.discord_username, a.application_type, a.contact, `#${a.id}`)), [inFilter, query])
  const [openId, setOpen] = useQueueOpen(visible, a => a.id)
  useQueueKeys(useMemo(() => visible.map(a => a.id), [visible]), openId, setOpen, pageRef)
  const pendingCount = applications.filter(a => a.status === 'pending').length

  const doReview = (a: EditorApplication, action: 'approve' | 'reject') => sendReview(a.id, async () => {
    const artist_folder = action === 'approve' ? folders[a.id]?.trim() || undefined : undefined
    const updated = await userApi.adminReviewApplication(a.id, { action, review_notes: notes[a.id] || '', artist_folder })
    // Applied in place, same as ProposalsTab's doReview - no full refetch.
    onReviewed(updated)
  }, { failed: `Couldn't ${action} ${displayName(a)}'s application`, reopen: () => setOpen(a.id) })

  return (
    <QueuePage
      scrollRef={pageRef}
      title="Applications"
      description="People asking for an artist cover folder. Editor and contributor applications are closed: anyone signed in proposes, and you make people trusted from Users."
      actions={<RefreshButton onClick={onRefresh} loading={loading} />}
      toolbar={<>
        <QueueFilter
          options={APP_FILTERS.map(f => ({ ...f, count: f.id === 'pending' ? pendingCount : f.id === filter ? inFilter.length : undefined }))}
          value={filter} onChange={setFilter} />
        <QueueSearchField value={query} onChange={setQuery} placeholder="Search name, type, contact"
          matches={visible.length} total={inFilter.length} />
      </>}
    >
      {inFilter.length === 0 && (
        <QueueEmpty loading={loading} title={filter === 'pending' ? 'No applications waiting' : 'No applications here'} />
      )}
      {inFilter.length > 0 && visible.length === 0 && <QueueEmpty title="No matches" hint="Nothing matches that search." />}

      <QueueList loading={loading && applications.length > 0}>
        {visible.map(a => {
          const open = openId === a.id
          return (
            <QueueCard
              key={a.id}
              id={a.id}
              open={open}
              onToggle={() => setOpen(open ? null : a.id)}
              status={a.status}
              showStatus={filter !== 'pending'}
              muted={a.status !== 'pending'}
              leading={<Avatar src={a.discord_avatar} name={displayName(a)} size={12} />}
              eyebrow={<>
                <span className="font-medium text-text-secondary capitalize">{a.application_type}</span>
                {a.discord_username && <span>{a.discord_username}</span>}
                <span>{relativeTime(a.created_at)}</span>
              </>}
              title={displayName(a)}
              meta={a.contact ? <span>{a.contact}</span> : undefined}
              summary={(a.motivation || a.areas) ? <p className="text-xs text-text-secondary line-clamp-2">{a.motivation || a.areas}</p> : undefined}
            >
              <div className="space-y-4">
                {a.areas && <AppSection label="Areas of interest" value={a.areas} />}
                {a.experience && <AppSection label="Experience" value={a.experience} />}
                {a.motivation && <AppSection label="Motivation" value={a.motivation} />}
                {a.portfolio && <AppSection label="Their work" value={a.portfolio} />}
                {a.application_type === 'artist' && a.status !== 'pending' && a.artist_folder && <AppSection label="Folder" value={a.artist_folder} />}
              </div>

              {a.application_type === 'artist' && a.status === 'pending' && (
                <label className="block">
                  <CardLabel>Folder under Cover Arts</CardLabel>
                  <input
                    value={folders[a.id] ?? a.artist_folder ?? ''}
                    onChange={e => setFolders(f => ({ ...f, [a.id]: e.target.value }))}
                    placeholder="Leave empty to name it after them"
                    maxLength={120}
                    className="w-full h-9 rounded-xl bg-[var(--fill)] px-3.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-accent/40"
                  />
                </label>
              )}

              {a.review_notes && a.status !== 'pending' && (
                <NoteQuote who={`Review note${a.reviewer_username ? ` from ${a.reviewer_username}` : ''}`}>{a.review_notes}</NoteQuote>
              )}

              {a.status === 'pending' ? (
                <ReviewBar
                  multiline
                  note={notes[a.id] || ''}
                  onNote={v => setNotes(n => ({ ...n, [a.id]: v }))}
                  notePlaceholder="Note for the applicant (optional)"
                  busy={isSending(a.id)}
                  onReject={() => void doReview(a, 'reject')}
                  onApprove={() => void doReview(a, 'approve')}
                />
              ) : (
                <ReviewedLine reviewer={a.reviewer_username} when={a.reviewed_at ? shortDate(a.reviewed_at) : null} />
              )}
            </QueueCard>
          )
        })}
      </QueueList>
    </QueuePage>
  )
}

// ── Users ─────────────────────────────────────────────────────────────────────

// The roster runs to thousands of rows; cards come in pages of this many.
const USERS_PAGE = 60

function UsersTab({ users, setUsers, currentUserId, loading, onRefresh }: {
  users: AdminUser[]
  setUsers: React.Dispatch<React.SetStateAction<AdminUser[]>>
  currentUserId?: number
  loading: boolean
  onRefresh: () => void
}): JSX.Element {
  const { filter, setFilter, search, setSearch, filters: FILTERS, visible, doUpdate, canAct } = useAdminUsersList(users, setUsers, currentUserId)
  const pageRef = useRef<HTMLDivElement>(null)
  // A roster, not a queue: nothing opens by itself.
  const [openId, setOpenId] = useState<number | null>(null)
  const [shown, setShown] = useState(USERS_PAGE)
  useEffect(() => { setShown(USERS_PAGE) }, [filter, search])
  const page = useMemo(() => visible.slice(0, shown), [visible, shown])
  useQueueKeys(useMemo(() => page.map(u => u.user_id), [page]), openId, setOpenId, pageRef)
  const inFilter = FILTERS.find(f => f.id === filter)?.count ?? users.length

  return (
    <QueuePage
      scrollRef={pageRef}
      title="Users"
      description="Roles, auto-approve and account status for everyone signed up."
      actions={<RefreshButton onClick={onRefresh} loading={loading} />}
      toolbar={<>
        <QueueFilter options={FILTERS} value={filter} onChange={setFilter} />
        <QueueSearchField value={search} onChange={setSearch} placeholder="Search name, role, artist folder"
          matches={visible.length} total={inFilter} />
      </>}
    >
      {inFilter === 0 && <QueueEmpty loading={loading} title="No users here" />}
      {inFilter > 0 && visible.length === 0 && <QueueEmpty title="No matches" hint="Nothing matches that search." />}

      <QueueList loading={loading && users.length > 0}>
        {page.map(u => {
          const open = openId === u.user_id
          const name = discordHandle(u)
          return (
            <QueueCard
              key={u.user_id}
              id={u.user_id}
              open={open}
              onToggle={() => setOpenId(open ? null : u.user_id)}
              muted={!u.is_active}
              leading={<Avatar src={u.discord_avatar} name={name} size={12} />}
              eyebrow={<>
                {!u.is_active && <span className="font-semibold text-red-400">Disabled</span>}
                {u.user_id === currentUserId && <span className="font-medium text-text-secondary">You</span>}
                <span>Joined {shortDate(u.date_joined)}</span>
                {u.last_login && <span>Seen {relativeTime(u.last_login)}</span>}
              </>}
              title={<UserName id={u.user_id} name={name} />}
              meta={<UserRoleChips user={u} />}
            >
              <UserDetail user={u} canAct={canAct(u)} isSelf={u.user_id === currentUserId} doUpdate={doUpdate}
                onUserChange={row => setUsers(list => list.map(x => (x.user_id === row.user_id ? { ...x, ...row } : x)))} />
            </QueueCard>
          )
        })}
      </QueueList>
      <LoadMore left={visible.length - page.length} step={USERS_PAGE} onClick={() => setShown(n => n + USERS_PAGE)} />
    </QueuePage>
  )
}

function UserRoleChips({ user: u }: { user: AdminUser }): JSX.Element {
  return (
    <span className="flex flex-wrap gap-1">
      <RoleBadges isAdmin={u.role === 'administrator'} isTrusted={isTrustedUser(u)} isBlocked={!!u.proposals_blocked} />
      {isFormerProposer(u) && (
        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide text-text-muted bg-[var(--fill)]"
          title="Held the retired editor or contributor role">Former {u.role === 'editor' ? 'editor' : 'contributor'}</span>
      )}
      {u.news_enabled && u.role !== 'administrator' && (
        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-violet-500/15 text-violet-400">News</span>
      )}
      {u.artist_enabled && (
        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-pink-500/15 text-pink-400">Artist</span>
      )}
    </span>
  )
}

/** A grouped list inside an open card: rows on one fill, hairlines between. */
function UserGroup({ label, children }: { label: string; children: React.ReactNode }): JSX.Element {
  return (
    <div>
      <CardLabel>{label}</CardLabel>
      <div className="rounded-xl bg-[var(--fill)] divide-y divide-[var(--border)] overflow-hidden">{children}</div>
    </div>
  )
}

function UserSwitchRow({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }): JSX.Element {
  return (
    <label className="flex items-center justify-between gap-3 min-h-[44px] px-3.5 py-2 cursor-pointer">
      <span className="min-w-0">
        <span className="block text-[13px] text-text-primary">{label}</span>
        {hint && <span className="block text-[11px] text-text-muted leading-snug">{hint}</span>}
      </span>
      <ThemedCheckbox variant="switch" checked={checked} onChange={onChange} />
    </label>
  )
}

function UserDetail({ user: u, canAct, isSelf, doUpdate, onUserChange }: {
  user: AdminUser
  canAct: boolean
  isSelf: boolean
  doUpdate: (uid: number, payload: Parameters<typeof userApi.adminUpdateUser>[1]) => Promise<void>
  onUserChange: (user: AdminUser) => void
}): JSX.Element {
  const auto = autoApproveApplies(u)
  const stats: [string, number][] = [
    ['Approved', u.approved_count],
    ['Proposals', u.proposal_count],
    ...(u.comp_proposal_count > 0 ? [['Comp approved', u.comp_approved_count], ['Comp proposals', u.comp_proposal_count]] as [string, number][] : []),
  ]
  return (
    <>
      <div className={`grid gap-2 ${stats.length > 2 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2'}`}>
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-xl bg-[var(--fill)] px-3.5 py-2.5">
            <p className="text-lg font-bold tabular-nums text-text-primary leading-tight">{value ?? 0}</p>
            <p className="text-[11px] text-text-muted">{label}</p>
          </div>
        ))}
      </div>

      {u.badges.length > 0 && (
        <div>
          <CardLabel>Badges</CardLabel>
          <div className="flex flex-wrap gap-1.5">
            {u.badges.map(b => (
              <span key={b.slug} title={b.description}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-[var(--fill)] text-[11px] text-text-secondary">
                <span>{b.icon}</span>{b.name}
              </span>
            ))}
          </div>
        </div>
      )}

      {(auto.edits || auto.comp) && (
        <UserGroup label="Auto-approve">
          {auto.edits && (
            <UserSwitchRow label="Song edit proposals" checked={u.auto_approve_proposals}
              onChange={v => doUpdate(u.user_id, { auto_approve_proposals: v })} />
          )}
          {auto.comp && (
            <UserSwitchRow label="Comp file proposals" checked={u.auto_approve_comp_proposals}
              onChange={v => doUpdate(u.user_id, { auto_approve_comp_proposals: v })} />
          )}
        </UserGroup>
      )}

      {canAct ? (
        <>
          <UserGroup label="Roles">
            <UserSwitchRow label="Trusted" hint="Approves proposals on every channel" checked={!!u.manager_enabled}
              onChange={v => doUpdate(u.user_id, { manager_enabled: v })} />
            <UserSwitchRow label="News" hint="Posts news" checked={!!u.news_enabled}
              onChange={v => doUpdate(u.user_id, { news_enabled: v })} />
            <UserSwitchRow label="Artist" hint="Uploads covers to their own folder" checked={!!u.artist_enabled}
              onChange={v => doUpdate(u.user_id, { artist_enabled: v })} />
            {/* The retired roles grant nothing new; they only skip the
                proposal limits. Shown while set so they can be cleared. */}
            {u.role === 'editor' && (
              <UserSwitchRow label="Former editor" hint="Skips proposal limits" checked
                onChange={v => doUpdate(u.user_id, { role: v ? 'editor' : 'applicant' })} />
            )}
            {u.contributor_enabled && (
              <UserSwitchRow label="Former contributor" hint="Skips proposal limits" checked
                onChange={v => doUpdate(u.user_id, { contributor_enabled: v })} />
            )}
            {u.artist_enabled && (
              <div className="px-0.5 py-2.5 pr-3.5">
                <ArtistFolderField user={u} onSave={folder => doUpdate(u.user_id, { artist_folder: folder })} />
              </div>
            )}
          </UserGroup>
          <div className="rounded-xl bg-[var(--fill)] px-3.5 py-2.5">
            <ChannelTrustToggles userId={u.user_id} />
          </div>
          <ProposalBlockField user={u} onSave={(blocked, reason) => doUpdate(u.user_id, {
            proposals_blocked: blocked, ...(blocked ? { proposals_blocked_reason: reason } : {}),
          })} />
          <AdminPasswordReset user={u} onReset={onUserChange} />
          <div className="flex justify-end">
            <button onClick={() => doUpdate(u.user_id, { is_active: !u.is_active })}
              className={`inline-flex items-center h-9 px-4 rounded-full text-xs font-semibold transition-colors ${
                u.is_active
                  ? 'bg-red-500/10 hover:bg-red-500/20 text-red-400'
                  : 'bg-emerald-500 hover:bg-emerald-400 text-white'
              }`}>
              {u.is_active ? 'Disable account' : 'Enable account'}
            </button>
          </div>
        </>
      ) : (
        <p className="text-[11px] text-text-muted">
          {isSelf ? "You can't change your own roles or account here." : "Administrators' roles and accounts can only be changed elsewhere."}
        </p>
      )}
    </>
  )
}

// ── Stats ─────────────────────────────────────────────────────────────────────

function StatsTab({ applications, proposals, users, loading, onRefresh }: {
  applications: EditorApplication[]; proposals: SongEditProposal[]; users: AdminUser[]; loading: boolean; onRefresh: () => void
}): JSX.Element {
  const { approved, approvalPct, editors, managers, topEditors, pendingProposals, pendingApplications, applicants } = useAdminStats(applications, proposals, users)

  const groups: { title: string; metrics: { label: string; value: number | string; color: string; icon: JSX.Element }[] }[] = [
    { title: 'People', metrics: [
      { label: 'Total users', value: users.length,     color: 'text-accent',      icon: <Users size={15} /> },
      { label: 'Trusted',        value: managers.length,  color: 'text-amber-400',   icon: <Shield size={15} /> },
      { label: 'Former editors', value: editors.length,   color: 'text-emerald-400', icon: <UserCheck size={15} /> },
      { label: 'Applicants',  value: applicants,       color: 'text-text-secondary', icon: <Users size={15} /> },
    ] },
    { title: 'Proposals', metrics: [
      { label: 'Total proposals',   value: proposals.length,    color: 'text-blue-400',    icon: <FileEdit size={15} /> },
      { label: 'Approved',          value: approved,            color: 'text-emerald-400', icon: <FileCheck size={15} /> },
      { label: 'Approval rate',     value: `${approvalPct}%`,   color: 'text-purple-400',  icon: <Activity size={15} /> },
      { label: 'Pending proposals', value: pendingProposals,    color: 'text-amber-400',   icon: <Clock size={15} /> },
      { label: 'Artist applications', value: pendingApplications, color: 'text-amber-400', icon: <Clock size={15} /> },
    ] },
  ]

  return (
    <QueuePage
      title="Stats"
      description="Who's on staff and how the edit queue is moving."
      actions={<RefreshButton onClick={onRefresh} loading={loading} />}
    >
      <div className={`space-y-6 transition-opacity duration-300 ${loading ? 'opacity-50' : ''}`}>
        {groups.map(g => (
          <PageSection key={g.title} title={g.title}>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {g.metrics.map(m => (
                <div key={m.label} className="glass-pane rounded-2xl p-4">
                  <span className={`w-8 h-8 rounded-full bg-[var(--fill)] flex items-center justify-center ${m.color}`}>{m.icon}</span>
                  <p className="mt-3 text-[28px] font-bold tabular-nums leading-none text-text-primary">{m.value}</p>
                  <p className="mt-1.5 text-[11px] text-text-muted">{m.label}</p>
                </div>
              ))}
            </div>
          </PageSection>
        ))}

        {topEditors.length > 0 && (
          <PageSection title="Top proposers by approvals">
            <Pane list>
              {topEditors.map((u, i) => (
                <div key={u.user_id} className="flex items-center gap-3 px-4 py-3">
                  <span className={`text-sm font-bold w-6 text-center tabular-nums shrink-0 ${i === 0 ? 'text-yellow-400' : i === 1 ? 'text-slate-300' : i === 2 ? 'text-amber-600' : 'text-text-muted'}`}>
                    {i + 1}
                  </span>
                  <Avatar src={u.discord_avatar} name={discordHandle(u)} size={9} />
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] font-semibold text-text-primary truncate"><UserName id={u.user_id} name={discordHandle(u)} /></p>
                    <p className="text-[11px] text-text-muted">{u.proposal_count} proposals</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold tabular-nums text-text-primary">{u.approved_count}</p>
                    <p className="text-[10px] text-text-muted">approved</p>
                  </div>
                </div>
              ))}
            </Pane>
          </PageSection>
        )}
      </div>
    </QueuePage>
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
          <code className="block bg-surface-overlay border border-[var(--border)] rounded-xl px-3 py-2.5 text-text-primary text-xs font-mono break-all">{setup.otp_secret}</code>
        </div>
      )}
      <label className="block">
        <span className="block text-xs font-semibold text-text-muted mb-1.5">Verification code</span>
        <input type="text" inputMode="numeric" value={code}
          onChange={e => setCode(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && confirm()} placeholder="123456"
          className="w-full bg-surface-overlay border border-[var(--border)] rounded-xl px-4 py-2.5 text-text-primary text-base focus:outline-none focus:border-accent/50 font-mono tracking-[0.5em] text-center"
        />
      </label>
      {error && (
        <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-xs">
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
