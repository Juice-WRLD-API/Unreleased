import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, ChevronLeft, Loader2, Music2, Users } from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import {
  fieldLabel, getPublicProposals, type PublicProposal, type SuggestionSort,
} from '../lib/communityApi'
import { getLeaderboard, isTrusted, type LeaderboardRow } from '../lib/userApi'
import { buildImageUrl } from '../lib/juicewrldApi'
import { isAbortError } from '../lib/apiClient'
import { useIsMobile } from '../hooks/useIsMobile'
import { showAppToast } from '../lib/appToast'
import { GlassSegmented } from './GlassSegmented'
import { glassPillButton } from './glassControls'
import { FallbackImg } from './ProgressiveCover'
import ChangesFeedPanel from './ChangesFeedPanel'
import { TrustedInvite } from './TrustedInvite'
import { SuggestionVote } from './SuggestionVote'
import { relativeTime } from './adminShared'
import { LoadMoreSentinel } from './LoadMoreSentinel'

// Community (/community): fixing the archive together. Edits waiting for
// review with members' votes, recent changes and this week's top
// contributors. Backend docs/45-community-editing.md.

export type CommunityTab = 'suggestions' | 'changes' | 'contributors'

// Kept across visits: the view remounts each time it's opened.
let lastTab: CommunityTab = 'suggestions'
let lastSort: SuggestionSort = 'votes'

const openInfo = (songId: number): void => useStore.getState().setInfoSongId(songId)

function Cover({ url, size = 40 }: { url: string | null; size?: number }): JSX.Element {
  const src = url ? buildImageUrl(url) : ''
  return (
    <div className="shrink-0 rounded-lg overflow-hidden bg-[var(--fill)] flex items-center justify-center" style={{ width: size, height: size }}>
      {src ? <FallbackImg sources={[src]} lazy className="w-full h-full object-cover" /> : <Music2 size={size * 0.4} className="text-text-muted opacity-40" />}
    </div>
  )
}

function ErrorLine({ message, onRetry }: { message: string; onRetry: () => void }): JSX.Element {
  return (
    <div className="flex flex-col items-center gap-3 py-14 text-center">
      <AlertCircle size={22} className="text-red-400" />
      <p className="text-sm text-text-secondary">{message}</p>
      <button onClick={onRetry} className={glassPillButton(false)}>Try again</button>
    </div>
  )
}

// --- Waiting for review --------------------------------------------------------

const CHANGE_WORD: Record<PublicProposal['change_type'], string> = { create: 'New song', update: 'Edit', delete: 'Removal' }

function SuggestionRow({ p }: { p: PublicProposal }): JSX.Element {
  return (
    <li className="glass-card relative flex items-center gap-3 rounded-2xl px-3 py-2.5">
      <button
        onClick={() => p.song && openInfo(p.song.id)}
        disabled={!p.song}
        className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default"
      >
        <Cover url={p.song?.image_url ?? null} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="shrink-0 rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-text-muted">{CHANGE_WORD[p.change_type]}</span>
            <span className="truncate text-sm font-semibold text-text-primary">{p.title || 'Untitled'}</span>
          </div>
          {p.changed_fields.length > 0 && p.change_type === 'update' && (
            <p className="mt-0.5 truncate text-xs text-text-secondary">{p.changed_fields.map(fieldLabel).join(', ')}</p>
          )}
          {p.summary && <p className="mt-0.5 truncate text-[11px] italic text-text-muted">“{p.summary}”</p>}
          <p className="mt-0.5 text-[11px] text-text-muted">
            {p.mine ? 'You' : p.author?.name ?? 'Someone'} · {relativeTime(p.created_at)}
          </p>
        </div>
      </button>
      <SuggestionVote proposal={p} />
    </li>
  )
}

function Suggestions(): JSX.Element {
  const [sort, setSortState] = useState<SuggestionSort>(lastSort)
  const setSort = (s: SuggestionSort): void => { lastSort = s; setSortState(s) }
  const [rows, setRows] = useState<PublicProposal[]>([])
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [more, setMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const gen = useRef(0)
  const signedIn = useStore((s) => !!s.account)

  const load = useCallback(async (nextPage: number) => {
    const g = nextPage === 1 ? ++gen.current : gen.current
    if (nextPage === 1) { setLoading(true); setError(null) } else setMore(true)
    try {
      const data = await getPublicProposals({ sort, page: nextPage })
      if (g !== gen.current) return
      setRows((prev) => {
        if (nextPage === 1) return data.results
        const seen = new Set(prev.map((r) => r.id))
        return [...prev, ...data.results.filter((r) => !seen.has(r.id))]
      })
      setCount(data.count)
      setPage(nextPage)
      setHasMore(!!data.next)
    } catch (err) {
      if (g !== gen.current) return
      if (nextPage === 1) setError(err instanceof Error ? err.message : String(err))
      else setHasMore(false)
    } finally {
      if (g === gen.current) { setLoading(false); setMore(false) }
    }
  }, [sort])

  // Signing in changes `voted` on every row.
  useEffect(() => { void load(1) }, [load, signedIn])

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <p className="flex-1 text-sm text-text-muted">
          {loading ? 'Loading…' : `${count.toLocaleString()} ${count === 1 ? 'edit' : 'edits'} waiting for review. Vote for the ones you know are right.`}
        </p>
        <GlassSegmented<SuggestionSort>
          ariaLabel="Sort"
          value={sort}
          onChange={setSort}
          options={[{ value: 'votes', label: 'Most votes' }, { value: 'new', label: 'Newest' }]}
        />
      </div>
      {loading ? (
        <div className="flex justify-center py-14"><Loader2 size={20} className="animate-spin text-text-muted" /></div>
      ) : error ? (
        <ErrorLine message={error} onRetry={() => { void load(1) }} />
      ) : rows.length === 0 ? (
        <p className="py-14 text-center text-sm text-text-muted">Nothing waiting for review right now.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((p) => <SuggestionRow key={p.id} p={p} />)}
          <LoadMoreSentinel hasMore={hasMore} loading={more} onVisible={() => { void load(page + 1) }} />
        </ul>
      )}
    </>
  )
}

// --- Contributors --------------------------------------------------------------

function Contributors(): JSX.Element {
  const { account, setShowUserAuth, openPublicProfile } = useStorePick('account', 'setShowUserAuth', 'openPublicProfile')
  const [range, setRange] = useState<'week' | 'all'>('week')
  const [rows, setRows] = useState<LeaderboardRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const signedIn = !!account

  const load = useCallback(async () => {
    if (!signedIn) return
    setRows(null); setError(null)
    try {
      setRows(await getLeaderboard(range === 'week' ? 'week' : undefined))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [range, signedIn])
  useEffect(() => { void load() }, [load])

  if (!signedIn) {
    return (
      <div className="flex flex-col items-center gap-3 py-14 text-center">
        <p className="text-sm text-text-secondary">Sign in to see who's been fixing the archive.</p>
        <button onClick={() => setShowUserAuth(true)} className={glassPillButton(true)}>Sign in</button>
      </div>
    )
  }

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <p className="flex-1 text-sm text-text-muted">Approved edits{range === 'week' ? ' in the last seven days' : ', all time'}.</p>
        <GlassSegmented<'week' | 'all'>
          ariaLabel="Range"
          value={range}
          onChange={setRange}
          options={[{ value: 'week', label: 'This week' }, { value: 'all', label: 'All time' }]}
        />
      </div>
      {error ? (
        <ErrorLine message={error} onRetry={() => { void load() }} />
      ) : !rows ? (
        <div className="flex justify-center py-14"><Loader2 size={20} className="animate-spin text-text-muted" /></div>
      ) : rows.length === 0 ? (
        <p className="py-14 text-center text-sm text-text-muted">
          {range === 'week' ? 'No approved edits this week yet. Yours could be the first.' : 'Nobody on the board yet.'}
        </p>
      ) : (
        <ol className="flex flex-col gap-1.5">
          {rows.slice(0, 50).map((r) => (
            <li key={r.user_id} className="glass-card relative flex items-center gap-3 rounded-2xl px-3 py-2">
              <span className={`w-7 shrink-0 text-center text-sm font-bold tabular-nums ${r.rank <= 3 ? 'text-amber-300' : 'text-text-muted'}`}>{r.rank}</span>
              <div className="h-8 w-8 shrink-0 overflow-hidden rounded-full bg-[var(--fill)]">
                {r.discord_avatar && <FallbackImg sources={[r.discord_avatar]} lazy className="h-full w-full object-cover" />}
              </div>
              <button
                onClick={() => openPublicProfile(r.user_id)}
                className="min-w-0 flex-1 truncate text-left text-sm font-semibold text-text-primary hover:underline"
              >
                {r.discord_username || r.username}
              </button>
              <span className="shrink-0 text-xs tabular-nums text-text-secondary">
                {r.approved_count.toLocaleString()} {r.approved_count === 1 ? 'edit' : 'edits'}
              </span>
            </li>
          ))}
        </ol>
      )}
    </>
  )
}

// --- Page ------------------------------------------------------------------------

export default function CommunityView(): JSX.Element {
  // Trusted accounts already approve edits; the invite is for everyone else.
  const trusted = useStore((s) => isTrusted(s.account))
  const { setActiveView, previousView } = useStorePick('setActiveView', 'previousView')
  const mobile = useIsMobile()
  const [tab, setTabState] = useState<CommunityTab>(lastTab)
  const setTab = (t: CommunityTab): void => { lastTab = t; setTabState(t) }
  const backView = previousView && previousView !== 'community' ? previousView : 'home'

  return (
    <div className="flex-1 min-h-0 overflow-y-auto pb-player">
      <div className="w-full max-w-3xl mx-auto px-4 md:px-6 pt-6 pb-12">
        <div className="flex items-center gap-3 mb-1">
          <button
            onClick={() => setActiveView(backView)}
            title="Back"
            aria-label="Back"
            className="p-1 -ml-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-overlay transition-colors shrink-0"
          >
            <ChevronLeft size={18} />
          </button>
          <Users size={20} className="text-accent shrink-0" />
          <h1 className="text-text-primary text-xl font-bold">Community</h1>
        </div>
        <p className="text-text-muted text-sm mb-4">
          The archive is fixed by the people who use it. Anyone signed in can suggest an edit; trusted members review them.
        </p>
        {!trusted && <TrustedInvite className="mb-4" />}
        {/* Phones get short labels: four full ones truncate at 375 px. */}
        <GlassSegmented<CommunityTab>
          className={mobile ? 'mb-4 w-full' : 'mb-4'}
          ariaLabel="Community"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'suggestions', label: mobile ? 'Review' : 'Waiting for review' },
            { value: 'changes', label: mobile ? 'Changes' : 'Recent changes' },
            { value: 'contributors', label: mobile ? 'People' : 'Contributors' },
          ]}
        />
        {tab === 'suggestions' ? <Suggestions />
          : tab === 'changes' ? <ChangesFeedPanel />
            : <Contributors />}
      </div>
    </div>
  )
}
