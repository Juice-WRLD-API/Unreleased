import { useCallback, useEffect, useMemo, useState } from 'react'
import { SkeletonRows } from './Skeletons'
import { lastThenFresh } from '../lib/apiClient'
import { ChevronDown, HandCoins, Pencil, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import { useIsMobile } from '../hooks/useIsMobile'
import { showAppToast } from '../lib/appToast'
import { errorMessage } from '../lib/format'
import {
  buyYear, fetchAllGroupBuys, fetchGroupBuyStats, formatBuyDate, formatUsd, OG_LABEL, onGroupBuysChanged,
  type GroupBuy, type GroupBuyOutcome, type GroupBuyStats,
} from '../lib/groupBuysApi'
import { PageHeader } from './PageHeader'
import { GlassSegmented } from './GlassSegmented'
import { GLASS_SEARCH, GLASS_SEARCH_WRAP, glassPillButton } from './glassControls'
import ThemedSelect from './ThemedSelect'
import { LoadMoreSentinel } from './LoadMoreSentinel'
import { FakeBadge, GroupBuyEditor, OutcomeBadge, proposeRemoveGroupBuy, useGroupBuyRoles } from './groupBuysShared'
import { useKept, useOnChange } from '../hooks/useKept'

// The group buy history: headline numbers from /groupbuys/stats/, buys per
// year, and every buy in a filterable table (cards on phones). The list is
// small (hundreds), so it loads once and filters here; rows mount in steps.

type OutcomeFilter = 'all' | GroupBuyOutcome
const STEP = 100
/** The table's columns. The start date waits for a wide window; opening a row shows it. */
const COLUMNS = 'grid gap-2 xl:gap-3 grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)_84px_100px_100px_78px_16px] xl:grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)_110px_128px_112px_120px_90px_28px]'

const OUTCOME_OPTIONS: { value: OutcomeFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'finished', label: 'Finished' },
  { value: 'not_finished', label: 'Not finished' },
  { value: 'ongoing', label: 'Ongoing' },
]

function songLine(b: GroupBuy): string {
  return b.songs && b.songs.length ? b.songs.map((s) => s.name).join(' / ') : b.title
}

function eraLine(b: GroupBuy): string {
  const names = [...new Set((b.songs ?? []).map((s) => s.era?.name).filter(Boolean))]
  return names.join(', ') || '—'
}

function Stat({ label, value, sub, pane }: { label: string; value: string; sub?: string; pane: string }): JSX.Element {
  return (
    <div className={`${pane} rounded-2xl px-4 py-3 min-w-0`}>
      <p className="text-[11px] font-medium text-text-muted truncate">{label}</p>
      <p className="text-text-primary text-xl font-bold tabular-nums truncate">{value}</p>
      {sub && <p className="text-[11px] text-text-muted truncate">{sub}</p>}
    </div>
  )
}

function YearBars({ stats, year, onPick, pane }: { stats: GroupBuyStats; year: number | null; onPick: (y: number | null) => void; pane: string }): JSX.Element | null {
  const years = stats.by_year
  if (years.length < 2) return null
  const max = Math.max(...years.map((y) => y.total), 1)
  return (
    <div className={`${pane} rounded-2xl px-4 pt-3 pb-2 mt-3`}>
      <div className="flex items-center mb-2">
        <p className="text-[11px] font-medium text-text-muted">Buys per year</p>
        <div className="ml-auto flex items-center gap-3 text-[10px] text-text-muted">
          <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-emerald-500" />Finished</span>
          <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-red-400" />Not finished</span>
          <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-amber-500" />Ongoing</span>
        </div>
      </div>
      <div className="flex items-end gap-1.5 h-24">
        {years.map((y) => {
          const on = year === y.year
          const seg = (n: number): string => `${(n / max) * 100}%`
          return (
            <button
              key={y.year}
              onClick={() => onPick(on ? null : y.year)}
              title={`${y.year}: ${y.total} buys, ${y.finished} finished, listed goals met ${formatUsd(y.goal_met_usd)}`}
              aria-pressed={on}
              className={`group flex-1 min-w-0 h-full flex flex-col items-stretch justify-end rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${year != null && !on ? 'opacity-40' : ''}`}
            >
              <span className="w-full flex flex-col justify-end h-full">
                <span className="block w-full bg-amber-500 rounded-t-sm" style={{ height: seg(y.ongoing) }} />
                <span className="block w-full bg-red-400" style={{ height: seg(y.not_finished + y.unknown) }} />
                <span className="block w-full bg-emerald-500" style={{ height: seg(y.finished) }} />
              </span>
            </button>
          )
        })}
      </div>
      <div className="flex gap-1.5 mt-1">
        {years.map((y) => <span key={y.year} className="flex-1 min-w-0 text-center text-[10px] text-text-muted tabular-nums truncate">{`'${String(y.year).slice(2)}`}</span>)}
      </div>
    </div>
  )
}

function BuyDetails({ buy, canPropose, onEdit }: { buy: GroupBuy; canPropose: boolean; onEdit: () => void }): JSX.Element {
  return (
    <div className="px-4 pb-3 pt-1 text-xs space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {(buy.songs ?? []).map((s) => (
          <button
            key={s.id}
            onClick={() => useStore.getState().setInfoSongId(s.id)}
            className="px-2.5 py-1 rounded-full bg-[var(--fill)] hover:bg-[var(--fill-strong)] text-text-primary"
            title="Song info"
          >
            {s.name}{s.era ? <span className="text-text-muted"> · {s.era.name}</span> : null}
          </button>
        ))}
      </div>
      <p className="text-text-muted">
        {buy.started_on ? <span className="xl:hidden">Started {formatBuyDate(buy.started_on)}. </span> : null}
        {buy.blind ? 'Blind buy. ' : ''}
        {buy.raised_usd != null ? `Listed raised ${formatUsd(buy.raised_usd)}. ` : ''}
        {buy.host ? `Host: ${buy.host}.` : ''}
      </p>
      {buy.notes && <p className="text-text-secondary whitespace-pre-wrap leading-relaxed">{buy.notes}</p>}
      {canPropose && (
        <div className="flex gap-2 pt-1">
          <button onClick={onEdit} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--fill)] hover:bg-[var(--fill-strong)] text-text-primary">
            <Pencil size={12} /> Edit
          </button>
          <button onClick={() => { void proposeRemoveGroupBuy(buy) }} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-red-400 hover:bg-red-500/10">
            <Trash2 size={12} /> Remove
          </button>
        </div>
      )}
    </div>
  )
}

export default function GroupBuysView(): JSX.Element {
  const { goBack } = useStorePick('goBack')
  const isMobile = useIsMobile()
  // Phones group content in glass cards; the desktop shell's panes are a veil.
  const pane = isMobile ? 'glass-card relative' : 'glass-pane'
  const { canPropose } = useGroupBuyRoles()
  const [buys, setBuys] = useState<GroupBuy[] | null>(null)
  const [stats, setStats] = useState<GroupBuyStats | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [turn, setTurn] = useState(0)
  const [q, setQ] = useKept('groupbuys.q', '')
  const [outcome, setOutcome] = useKept<OutcomeFilter>('groupbuys.outcome', 'all')
  const [era, setEra] = useKept('groupbuys.era', '')
  const [year, setYear] = useKept<number | null>('groupbuys.year', null)
  const [fakes, setFakes] = useKept('groupbuys.fakes', false)
  const [open, setOpen] = useKept<number | null>('groupbuys.open', null)
  const [shown, setShown] = useKept('groupbuys.shown', STEP)
  const [editing, setEditing] = useState<GroupBuy | 'new' | null>(null)

  useEffect(() => onGroupBuysChanged(() => setTurn((t) => t + 1)), [])

  useEffect(() => {
    const ctrl = new AbortController()
    setLoading(true)
    lastThenFresh((signal) => fetchAllGroupBuys({ fakes: true }, signal), ctrl.signal, (b) => { setBuys(b); setError('') })
      .catch((e) => { if (!ctrl.signal.aborted) setError(errorMessage(e, "Couldn't load group buys")) })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false) })
    return () => ctrl.abort()
  }, [turn])

  useEffect(() => {
    const ctrl = new AbortController()
    lastThenFresh((signal) => fetchGroupBuyStats(fakes, signal), ctrl.signal, setStats).catch((e) => {
      if (!ctrl.signal.aborted) showAppToast(errorMessage(e, "Couldn't load group buy numbers"), { tone: 'error' })
    })
    return () => ctrl.abort()
  }, [fakes, turn])

  const eras = useMemo(() => {
    const names = new Set<string>()
    for (const b of buys ?? []) for (const s of b.songs ?? []) if (s.era?.name) names.add(s.era.name)
    return [...names].sort((a, b) => a.localeCompare(b))
  }, [buys])

  const years = useMemo(() => {
    const ys = new Set<number>()
    for (const b of buys ?? []) { const y = buyYear(b); if (y) ys.add(y) }
    return [...ys].sort((a, b) => b - a)
  }, [buys])

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (buys ?? []).filter((b) => {
      if (!fakes && b.is_fake) return false
      if (outcome !== 'all' && b.outcome !== outcome) return false
      if (era && !(b.songs ?? []).some((s) => s.era?.name === era)) return false
      if (year && buyYear(b) !== year) return false
      if (needle) {
        const hay = `${b.title}\n${b.notes}\n${b.host}\n${(b.songs ?? []).map((s) => s.name).join('\n')}`.toLowerCase()
        if (!hay.includes(needle)) return false
      }
      return true
    })
  }, [buys, q, outcome, era, year, fakes])

  useOnChange(() => setShown(STEP), [q, outcome, era, year, fakes])

  const reload = useCallback(() => setTurn((t) => t + 1), [])
  const filtered = !!(q.trim() || outcome !== 'all' || era || year)
  const rows = visible.slice(0, shown)

  return (
    <div className="flex-1 min-h-0 overflow-y-auto pb-player">
      <div className="w-full max-w-6xl mx-auto px-4 md:px-6 pt-6 pb-12">
        <PageHeader
          view="groupbuys"
          title="Group buys"
          subtitle="Times fans pooled money to buy unreleased songs, and how each ended. Amounts are what fans listed, not verified."
          onBack={() => goBack()}
          actions={(
            <>
              {canPropose && (
                <button onClick={() => setEditing('new')} className={glassPillButton(false)}>
                  <Plus size={14} /> Add
                </button>
              )}
              <button onClick={reload} disabled={loading} className={glassPillButton(false)} title="Reload" aria-label="Reload">
                <RefreshCw size={14} className={loading ? 'animate-spin motion-reduce:animate-none' : ''} />
              </button>
            </>
          )}
        />

        {stats && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
              <Stat label="Group buys" value={String(stats.total)} sub={`${stats.songs} songs`} pane={pane} />
              <Stat label="Finished" value={String(stats.finished)} sub={stats.total ? `${Math.round((stats.finished / stats.total) * 100)}%` : undefined} pane={pane} />
              <Stat label="Not finished" value={String(stats.not_finished)} sub={stats.ongoing ? `${stats.ongoing} ongoing` : undefined} pane={pane} />
              <Stat label="Listed goals met" value={formatUsd(stats.goal_met_usd)} sub="finished buys" pane={pane} />
              <Stat label="OG files surfaced" value={String(stats.og_surfaced)} sub={stats.blind ? `${stats.blind} blind buys` : undefined} pane={pane} />
            </div>
            <YearBars stats={stats} year={year} onPick={setYear} pane={pane} />
          </>
        )}

        <div className="flex flex-wrap items-center gap-2 mt-5 mb-3">
          <div className={`${GLASS_SEARCH_WRAP} flex-1 min-w-[200px]`}>
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search songs, notes" aria-label="Search group buys" className={`${GLASS_SEARCH} pl-9 pr-9`} />
            {q && (
              <button onClick={() => setQ('')} aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-text-muted hover:text-text-primary">
                <X size={13} />
              </button>
            )}
          </div>
          <GlassSegmented options={OUTCOME_OPTIONS} value={outcome} onChange={setOutcome} ariaLabel="Outcome" />
          <ThemedSelect
            value={era}
            onChange={setEra}
            options={[{ value: '', label: 'Every era' }, ...eras.map((e) => ({ value: e, label: e }))]}
            className="glass-field glass-specular relative h-10 md:h-9 px-3.5 rounded-full text-xs text-text-primary min-w-[120px]"
          />
          <ThemedSelect
            value={year ? String(year) : ''}
            onChange={(v) => setYear(v ? Number(v) : null)}
            options={[{ value: '', label: 'Every year' }, ...years.map((y) => ({ value: String(y), label: String(y) }))]}
            className="glass-field glass-specular relative h-10 md:h-9 px-3.5 rounded-full text-xs text-text-primary min-w-[110px]"
          />
          <button onClick={() => setFakes((f) => !f)} aria-pressed={fakes} className={glassPillButton(fakes)} title="Show buys marked as fake or scams">
            Show fakes{stats?.fakes ? ` (${stats.fakes})` : ''}
          </button>
        </div>

        {error && !buys ? (
          <div className="text-center py-16">
            <p className="text-text-muted text-sm mb-3">{error}</p>
            <button onClick={reload} className={glassPillButton(false)}>Try again</button>
          </div>
        ) : !buys ? (
          <SkeletonRows count={7} height={84} />
        ) : visible.length === 0 ? (
          <div className="text-center py-16">
            <HandCoins size={32} className="mx-auto text-text-muted mb-3" />
            <p className="text-text-muted text-sm">{filtered ? 'No group buys match.' : 'No group buys yet.'}</p>
          </div>
        ) : isMobile ? (
          <div className="space-y-2.5">
            {rows.map((b) => (
              <div key={b.id} className="glass-card relative rounded-2xl">
                <button onClick={() => setOpen(open === b.id ? null : b.id)} aria-expanded={open === b.id} className="w-full text-left px-4 py-3">
                  <div className="flex items-start gap-2">
                    <p className="flex-1 min-w-0 text-text-primary text-sm font-semibold leading-snug">{songLine(b)}</p>
                    <OutcomeBadge outcome={b.outcome} />
                  </div>
                  <p className="text-xs text-text-muted mt-1">
                    {eraLine(b)} · Listed goal {formatUsd(b.goal_usd)}
                  </p>
                  <p className="text-xs text-text-muted mt-0.5">
                    {formatBuyDate(b.started_on)} to {formatBuyDate(b.ended_on)} · OG surfaced: {OG_LABEL[b.og_surfaced]}
                    {b.is_fake && <> · <FakeBadge /></>}
                  </p>
                </button>
                {open === b.id && <BuyDetails buy={b} canPropose={canPropose} onEdit={() => setEditing(b)} />}
              </div>
            ))}
          </div>
        ) : (
          <div className="glass-pane rounded-2xl overflow-hidden">
            <div className={`${COLUMNS} px-4 py-2.5 border-b border-[var(--border)] text-[11px] font-medium text-text-muted`}>
              <span>Song</span><span>Era</span><span className="text-right">Listed goal</span><span className="hidden xl:block pl-4">Started</span><span className="pl-2 xl:pl-0">Ended</span><span>Outcome</span><span>OG surfaced</span><span />
            </div>
            {rows.map((b) => {
              const isOpen = open === b.id
              return (
                <div key={b.id} className="border-b border-[var(--border)] last:border-b-0">
                  <button
                    onClick={() => setOpen(isOpen ? null : b.id)}
                    aria-expanded={isOpen}
                    className={`w-full ${COLUMNS} items-center px-4 py-2.5 text-left text-sm hover:bg-[var(--fill)] transition-colors`}
                  >
                    <span className="min-w-0 flex items-center gap-2">
                      <span className="truncate text-text-primary" title={songLine(b)}>{songLine(b)}</span>
                      {b.is_fake && <FakeBadge />}
                      {b.blind && <span className="text-[10px] text-text-muted shrink-0">Blind</span>}
                    </span>
                    <span className="truncate text-text-secondary text-xs">{eraLine(b)}</span>
                    <span className="text-right tabular-nums text-text-primary">{formatUsd(b.goal_usd)}</span>
                    <span className="hidden xl:block text-xs text-text-secondary pl-4">{formatBuyDate(b.started_on)}</span>
                    <span className="text-xs text-text-secondary pl-2 xl:pl-0">{formatBuyDate(b.ended_on)}</span>
                    <span><OutcomeBadge outcome={b.outcome} /></span>
                    <span className={`text-xs ${b.og_surfaced === 'yes' ? 'text-emerald-400 font-medium' : 'text-text-secondary'}`}>{OG_LABEL[b.og_surfaced]}</span>
                    <ChevronDown size={14} className={`text-text-muted transition-transform duration-200 motion-reduce:transition-none ${isOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {isOpen && <BuyDetails buy={b} canPropose={canPropose} onEdit={() => setEditing(b)} />}
                </div>
              )
            })}
          </div>
        )}
        {buys && <LoadMoreSentinel hasMore={shown < visible.length} loading={false} onVisible={() => setShown((s) => s + STEP)} />}
        {buys && visible.length > 0 && (
          <p className="text-[11px] text-text-muted mt-3">
            {visible.length} of {buys.filter((b) => fakes || !b.is_fake).length} group buys shown.
          </p>
        )}
      </div>
      {editing && <GroupBuyEditor buy={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
