import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, ChevronDown, ChevronLeft, Loader2, Music2, Pencil, Play, Users } from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import {
  fieldLabel, getPublicProposals, type PublicProposal, type SuggestionSort,
} from '../lib/communityApi'
import {
  FACT_FIELDS, FACT_LABELS, getMissingSongs, isFactField, type FactField, type MissingSongRow,
} from '../lib/songExtrasApi'
import { canPropose, getLeaderboard, isTrusted, type LeaderboardRow } from '../lib/userApi'
import { buildImageUrl, getSongById, songToTrack } from '../lib/juicewrldApi'
import { listEras, loadEraFullNames } from '../lib/eras'
import { useCachedFeed, type FeedCache } from '../hooks/useCachedFeed'
import { useIsMobile } from '../hooks/useIsMobile'
import { showAppToast } from '../lib/appToast'
import { GlassSegmented } from './GlassSegmented'
import { glassPillButton } from './glassControls'
import { FallbackImg } from './ProgressiveCover'
import ThemedSelect from './ThemedSelect'
import ChangesFeedPanel from './ChangesFeedPanel'
import { TrustedInvite } from './TrustedInvite'
import { SuggestionVote } from './SuggestionVote'
import { SuggestionChanges } from './SuggestionChanges'
import { MotionDisclosure } from './MotionDisclosure'
import { relativeTime } from './adminShared'
import { UserName } from './queueMenus'
import { LoadMoreSentinel } from './LoadMoreSentinel'

// Contribute (/contribute; /community still opens it): fixing the archive together. Edits waiting for
// review with members' votes, recent changes, songs with facts missing, and
// this week's top contributors. Backend docs/45-community-editing.md (the
// missing-info board is docs/33-song-page-extras.md).

export type CommunityTab = 'suggestions' | 'changes' | 'missing' | 'contributors'

// Kept across visits: the view remounts each time it's opened.
let lastTab: CommunityTab = 'suggestions'
let lastSort: SuggestionSort = 'votes'
let lastRange: 'week' | 'all' = 'week'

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

function SuggestionRow({ p, onVote }: { p: PublicProposal; onVote: (id: number, state: { vote_count: number; voted: boolean }) => void }): JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <li className="glass-card relative rounded-2xl px-3 py-2.5">
      <div className="flex items-center gap-3">
        <button
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          title={open ? 'Hide the change' : 'See what this edit changes'}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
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
              {p.mine ? 'You' : <UserName id={p.author?.id} name={p.author?.name} fallback="Someone" />} · {relativeTime(p.created_at)}
            </p>
          </div>
          <ChevronDown size={15} className={`shrink-0 text-text-muted transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
        </button>
        <SuggestionVote proposal={p} onChange={(s) => onVote(p.id, s)} />
      </div>
      <MotionDisclosure open={open}>
        <div className="ml-[52px] mt-2 border-t border-[var(--fill)] pt-2.5 pb-1">
          <SuggestionChanges proposal={p} />
          {p.song && (
            <button onClick={() => p.song && openInfo(p.song.id)} className="mt-3 text-[11px] font-medium text-accent hover:underline">
              Open the song
            </button>
          )}
        </div>
      </MotionDisclosure>
    </li>
  )
}

// Each tab keeps its last result per query (useCachedFeed), so switching tabs
// or coming back to the page shows it at once and refreshes it quietly.
const suggestionsCache: FeedCache<PublicProposal> = new Map()
const missingCache: FeedCache<MissingSongRow> = new Map()
const contributorsCache: FeedCache<LeaderboardRow> = new Map()

function Suggestions(): JSX.Element {
  const [sort, setSortState] = useState<SuggestionSort>(lastSort)
  const setSort = (s: SuggestionSort): void => { lastSort = s; setSortState(s) }
  // Signing in (or as someone else) changes `voted` and `mine` on every row.
  const accountId = useStore((s) => s.account?.id ?? 0)
  const { rows, count, hasMore, loading, more, refreshing, error, reload, loadMore, patch } = useCachedFeed(
    suggestionsCache,
    `${sort}|${accountId}`,
    async (cursor, signal) => {
      const page = cursor ?? 1
      const data = await getPublicProposals({ sort, page, signal })
      return { results: data.results, count: data.count, next: data.next ? page + 1 : null }
    },
  )
  // A vote also lands in the other sort's cached copy of the row.
  const onVote = useCallback((id: number, s: { vote_count: number; voted: boolean }) => {
    patch((r) => (r.id === id ? { ...r, ...s } : r))
  }, [patch])

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <p className="flex-1 text-sm text-text-muted">
          {loading ? 'Loading…' : `${count.toLocaleString()} ${count === 1 ? 'edit' : 'edits'} waiting for review. Open one to see the change, and vote for the ones you know are right.`}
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
        <ErrorLine message={error} onRetry={reload} />
      ) : rows.length === 0 ? (
        <p className="py-14 text-center text-sm text-text-muted">Nothing waiting for review right now.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((p) => <SuggestionRow key={p.id} p={p} onVote={onVote} />)}
          <LoadMoreSentinel hasMore={hasMore} loading={more || refreshing} onVisible={loadMore} />
        </ul>
      )}
    </>
  )
}

// --- Missing info --------------------------------------------------------------

async function playSong(id: number, name: string): Promise<void> {
  try {
    const track = songToTrack(await getSongById(id))
    useStore.getState().playTrack(track, [track])
  } catch (err) {
    showAppToast(`Couldn't play ${name}: ${err instanceof Error ? err.message : String(err)}`)
  }
}

function MissingRow({ row, onFill }: { row: MissingSongRow; onFill: (row: MissingSongRow, field: FactField) => void }): JSX.Element {
  return (
    <li className="glass-card relative flex items-center gap-3 rounded-2xl px-3 py-2.5">
      <Cover url={row.image_url} />
      <div className="min-w-0 flex-1">
        <button onClick={() => openInfo(row.id)} className="block max-w-full truncate text-left text-sm font-semibold text-text-primary hover:underline">
          {row.name}
        </button>
        <p className="truncate text-[11px] text-text-muted">{row.era?.name ?? 'No era'}</p>
        <div className="mt-1 flex flex-wrap gap-1">
          {row.missing.map((f) => (
            <button
              key={f}
              onClick={() => onFill(row, f)}
              title={`Add the ${FACT_LABELS[f].toLowerCase()}`}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-text-secondary hover:bg-[var(--fill-strong)] hover:text-text-primary transition-colors"
            >
              <Pencil size={10} /> {FACT_LABELS[f]}
            </button>
          ))}
        </div>
      </div>
      {row.playable && (
        <button
          onClick={() => { void playSong(row.id, row.name) }}
          title="Play"
          aria-label={`Play ${row.name}`}
          className="shrink-0 rounded-full p-2 text-text-muted hover:bg-[var(--fill)] hover:text-text-primary transition-colors"
        >
          <Play size={15} />
        </button>
      )}
    </li>
  )
}

function MissingBoard(): JSX.Element {
  const { account, openSongEditor, setShowUserAuth } = useStorePick('account', 'openSongEditor', 'setShowUserAuth')
  const [eras, setEras] = useState(() => listEras())
  useEffect(() => { loadEraFullNames().then(() => setEras(listEras()), () => setEras(listEras())) }, [])
  const [era, setEra] = useState('')
  const [field, setField] = useState('')
  const { rows, count, hasMore, loading, more, refreshing, error, reload, loadMore } = useCachedFeed(
    missingCache,
    `${era}|${field}`,
    async (cursor, signal) => {
      const page = cursor ?? 1
      const data = await getMissingSongs({
        field: isFactField(field) ? field : undefined, era: era || undefined, page, signal,
      })
      return { results: data.results, count: data.count, next: data.next ? page + 1 : null }
    },
  )

  const fill = (row: MissingSongRow, f: FactField): void => {
    if (!account) { showAppToast('Sign in to suggest an edit'); setShowUserAuth(true); return }
    if (!canPropose(account)) { showAppToast("Your account can't send edits right now"); return }
    openSongEditor(row.id, f)
  }

  const eraOptions = useMemo(
    () => [{ value: '', label: 'All eras' }, ...eras.map((e) => ({ value: e.name, label: e.name }))],
    [eras],
  )
  const fieldOptions = useMemo(
    () => [{ value: '', label: 'Any fact' }, ...FACT_FIELDS.map((f) => ({ value: f, label: FACT_LABELS[f] }))],
    [],
  )

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <p className="min-w-[12rem] flex-1 text-sm text-text-muted">
          {loading ? 'Loading…' : `${count.toLocaleString()} ${count === 1 ? 'song is' : 'songs are'} missing something. Songs you can play come first.`}
        </p>
        <ThemedSelect value={era} onChange={setEra} options={eraOptions} className={`${glassPillButton(!!era)} min-w-[8rem] justify-between`} title="Era" />
        <ThemedSelect value={field} onChange={setField} options={fieldOptions} className={`${glassPillButton(!!field)} min-w-[8rem] justify-between`} title="Missing fact" />
      </div>
      {loading ? (
        <div className="flex justify-center py-14"><Loader2 size={20} className="animate-spin text-text-muted" /></div>
      ) : error ? (
        <ErrorLine message={error} onRetry={reload} />
      ) : rows.length === 0 ? (
        <p className="py-14 text-center text-sm text-text-muted">Nothing missing there.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((r) => <MissingRow key={r.id} row={r} onFill={fill} />)}
          <LoadMoreSentinel hasMore={hasMore} loading={more || refreshing} onVisible={loadMore} />
        </ul>
      )}
    </>
  )
}

// --- Contributors --------------------------------------------------------------

function Contributors(): JSX.Element {
  const { account, setShowUserAuth } = useStorePick('account', 'setShowUserAuth')
  if (!account) {
    return (
      <div className="flex flex-col items-center gap-3 py-14 text-center">
        <p className="text-sm text-text-secondary">Sign in to see who's been fixing the archive.</p>
        <button onClick={() => setShowUserAuth(true)} className={glassPillButton(true)}>Sign in</button>
      </div>
    )
  }
  return <ContributorsBoard accountId={account.id} />
}

function ContributorsBoard({ accountId }: { accountId: number }): JSX.Element {
  const openPublicProfile = useStore((s) => s.openPublicProfile)
  const [range, setRangeState] = useState<'week' | 'all'>(lastRange)
  const setRange = (r: 'week' | 'all'): void => { lastRange = r; setRangeState(r) }
  const { rows, loading, error, reload } = useCachedFeed(
    contributorsCache,
    `${range}|${accountId}`,
    async () => ({ results: await getLeaderboard(range === 'week' ? 'week' : undefined), next: null }),
    (r) => r.user_id,
  )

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
        <ErrorLine message={error} onRetry={reload} />
      ) : loading ? (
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
          <h1 className="text-text-primary text-xl font-bold">Contribute</h1>
        </div>
        <p className="text-text-muted text-sm mb-4">
          The archive is fixed by the people who use it. Anyone signed in can suggest an edit; trusted members review them.
        </p>
        {!trusted && <TrustedInvite className="mb-4" />}
        {/* Phones get short labels: four full ones truncate at 375 px. */}
        <GlassSegmented<CommunityTab>
          className={mobile ? 'mb-4 w-full' : 'mb-4'}
          ariaLabel="Contribute"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'suggestions', label: mobile ? 'Review' : 'Waiting for review' },
            { value: 'changes', label: mobile ? 'Changes' : 'Recent changes' },
            { value: 'missing', label: mobile ? 'Missing' : 'Missing info' },
            { value: 'contributors', label: mobile ? 'People' : 'Contributors' },
          ]}
        />
        {tab === 'suggestions' ? <Suggestions />
          : tab === 'changes' ? <ChangesFeedPanel />
            : tab === 'missing' ? <MissingBoard />
              : <Contributors />}
      </div>
    </div>
  )
}
