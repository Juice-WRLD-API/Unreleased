import { useEffect, useState, type ReactNode } from 'react'
import { SkeletonCards } from './Skeletons'
import { lastThenFresh } from '../lib/apiClient'
import { ChartPie, RefreshCw, Table2 } from 'lucide-react'
import { useStore } from '../store/useStore'
import { errorMessage } from '../lib/format'
import { CATEGORY_LABELS } from '../lib/juicewrldApi'
import { getCatalogueStats, type CatalogueStats } from '../lib/discoveryApi'
import { openPerson } from '../lib/peopleNav'
import { glassPillButton } from './glassControls'
import { DiscoveryPage, EmptyNote, plural } from './discoveryShared'

// The catalogue in numbers, from one cached payload (/stats/catalogue/,
// docs/36-discovery.md). Charts are CSS bars, no chart library; every chart
// can turn into a plain table. Personal stats stay in Wrapped.

const CATEGORIES = ['released', 'unreleased', 'unsurfaced', 'recording_session'] as const
type Category = typeof CATEGORIES[number]
// The hues CATEGORY_COLORS gives each category everywhere else.
const CAT_COLOR: Record<Category, string> = {
  released: 'bg-emerald-400',
  unreleased: 'bg-blue-400',
  unsurfaced: 'bg-amber-400',
  recording_session: 'bg-purple-400',
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }): JSX.Element {
  return (
    <div className="glass-pane rounded-2xl px-4 py-3 min-w-0">
      <p className="text-[11px] font-medium text-text-muted truncate">{label}</p>
      <p className="text-text-primary text-xl font-bold tabular-nums truncate">{value}</p>
      {sub && <p className="text-[11px] text-text-muted truncate">{sub}</p>}
    </div>
  )
}

function Legend({ items }: { items: { label: string; color: string }[] }): JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-3 text-[10px] text-text-muted">
      {items.map((i) => <span key={i.label} className="inline-flex items-center gap-1"><span className={`w-2 h-2 rounded-sm ${i.color}`} />{i.label}</span>)}
    </div>
  )
}

/** A chart with a "Table" toggle that swaps it for the same numbers as a table. */
function ChartCard({ title, note, legend, table, children, className = '' }: {
  title: string
  note?: ReactNode
  legend?: ReactNode
  table: { head: string[]; rows: (string | number)[][] }
  children: ReactNode
  className?: string
}): JSX.Element {
  const [asTable, setAsTable] = useState(false)
  return (
    <section className={`glass-pane rounded-2xl px-4 pt-3 pb-3 min-w-0 ${className}`} aria-label={title}>
      <div className="flex items-center gap-2 mb-2">
        <h2 className="text-[13px] font-semibold text-text-primary">{title}</h2>
        <div className="ml-auto flex items-center gap-3">
          {!asTable && legend}
          <button
            onClick={() => setAsTable((t) => !t)}
            aria-pressed={asTable}
            title={asTable ? 'Show as a chart' : 'Show as a table'}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] ${asTable ? 'bg-[var(--fill-strong)] text-text-primary' : 'text-text-muted hover:text-text-primary hover:bg-[var(--fill)]'}`}
          >
            <Table2 size={12} /> Table
          </button>
        </div>
      </div>
      {asTable ? (
        <div className="max-h-80 overflow-auto">
          <table className="w-full text-xs">
            <thead>
              <tr>{table.head.map((h, i) => <th key={h} scope="col" className={`py-1 font-medium text-text-muted ${i ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {table.rows.map((r, j) => (
                <tr key={j} className="border-t border-[var(--border)]">
                  {r.map((c, i) => <td key={i} className={`py-1 ${i ? 'text-right tabular-nums text-text-secondary' : 'text-text-primary'}`}>{typeof c === 'number' ? c.toLocaleString() : c}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : children}
      {note && <p className="text-[11px] text-text-muted mt-2">{note}</p>}
    </section>
  )
}

/** Horizontal bars, biggest first. `onPick` makes the labels links. */
function BarList({ rows, onPick }: { rows: { label: string; value: number; key?: string }[]; onPick?: (key: string) => void }): JSX.Element {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <div className="space-y-1">
      {rows.map((r) => (
        <div key={r.key ?? r.label} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_3rem] items-center gap-2 text-xs">
          {onPick && r.key ? (
            <button onClick={() => onPick(r.key as string)} className="truncate text-left text-text-primary hover:text-[var(--accent)] hover:underline" title={r.label}>{r.label}</button>
          ) : <span className="truncate text-text-primary" title={r.label}>{r.label}</span>}
          <span className="h-2.5 rounded-full bg-[var(--fill)] overflow-hidden">
            <span className="block h-full rounded-full bg-accent" style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
          <span className="text-right tabular-nums text-text-secondary">{r.value.toLocaleString()}</span>
        </div>
      ))}
    </div>
  )
}

/** Vertical columns, each split into stacked parts (bottom first). */
function Columns({ cols, height = 'h-32' }: {
  cols: { label: string; parts: { value: number; color: string; name: string }[] }[]
  height?: string
}): JSX.Element {
  const max = Math.max(1, ...cols.map((c) => c.parts.reduce((a, p) => a + p.value, 0)))
  return (
    <div>
      <div className={`flex items-end gap-1 ${height}`}>
        {cols.map((c) => {
          const total = c.parts.reduce((a, p) => a + p.value, 0)
          return (
            <div key={c.label} className="flex-1 min-w-0 h-full flex flex-col justify-end" title={`${c.label}: ${c.parts.map((p) => `${p.value.toLocaleString()} ${p.name}`).join(', ')}`}>
              <span className="w-full flex flex-col-reverse rounded-t-sm overflow-hidden" style={{ height: `${(total / max) * 100}%` }}>
                {c.parts.map((p) => <span key={p.name} className={`block w-full ${p.color}`} style={{ height: total ? `${(p.value / total) * 100}%` : 0 }} />)}
              </span>
            </div>
          )
        })}
      </div>
      <div className="flex gap-1 mt-1">
        {cols.map((c, i) => (
          // Too many to read side by side in a narrow window: every other one.
          <span key={c.label} title={c.label} className={`flex-1 min-w-0 text-center text-[10px] text-text-muted tabular-nums truncate ${cols.length > 14 && i % 2 ? 'invisible lg:visible' : ''}`}>
            {c.label}
          </span>
        ))}
      </div>
    </div>
  )
}

function DataComing({ what }: { what: string }): JSX.Element {
  return (
    <div className="h-32 flex items-center justify-center text-center">
      <p className="text-xs text-text-muted max-w-xs">Data coming: {what} for every song is still being worked out from the audio. This fills in as it lands.</p>
    </div>
  )
}

export default function CatalogueStatsView(): JSX.Element {
  const [stats, setStats] = useState<CatalogueStats | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [turn, setTurn] = useState(0)

  useEffect(() => {
    const ctrl = new AbortController()
    setLoading(true)
    lastThenFresh(getCatalogueStats, ctrl.signal, (s) => { setStats(s); setError('') })
      .catch((e) => { if (!ctrl.signal.aborted) setError(errorMessage(e, "Couldn't load the catalogue stats")) })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false) })
    return () => ctrl.abort()
  }, [turn])

  const catLegend = <Legend items={CATEGORIES.map((c) => ({ label: CATEGORY_LABELS[c] ?? c, color: CAT_COLOR[c] }))} />
  const s = stats

  return (
    <DiscoveryPage
      view="catalogue-stats"
      title="Catalogue stats"
      subtitle="The whole catalogue in numbers. Your own listening is in Wrapped."
      wide
      actions={(
        <>
          <button onClick={() => useStore.getState().setActiveView('stats')} className={glassPillButton(false)}>Wrapped</button>
          <button onClick={() => setTurn((t) => t + 1)} disabled={loading} className={glassPillButton(false)} title="Reload" aria-label="Reload">
            <RefreshCw size={14} className={loading ? 'animate-spin motion-reduce:animate-none' : ''} />
          </button>
        </>
      )}
    >
      {error && !s ? (
        <div className="text-center py-16">
          <p className="text-text-muted text-sm mb-3">{error}</p>
          <button onClick={() => setTurn((t) => t + 1)} className={glassPillButton(false)}>Try again</button>
        </div>
      ) : !s ? (
        <SkeletonCards count={8} min="22rem" height={250} className="gap-4" />
      ) : s.total_songs === 0 ? (
        <EmptyNote icon={<ChartPie size={32} />}>No songs to count.</EmptyNote>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <Tile label="Songs" value={s.total_songs.toLocaleString()} />
            {CATEGORIES.map((c) => (
              <Tile key={c} label={CATEGORY_LABELS[c] ?? c} value={(s.categories[c] ?? 0).toLocaleString()} sub={`${Math.round(((s.categories[c] ?? 0) / s.total_songs) * 100)}%`} />
            ))}
            <Tile label="People credited" value={s.people.total.toLocaleString()} sub={s.versions.groups ? plural(s.versions.groups, 'version group') : undefined} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 mt-3">
            <ChartCard
              title="Songs by era"
              legend={catLegend}
              className="lg:col-span-2"
              table={{ head: ['Era', 'Total', ...CATEGORIES.map((c) => CATEGORY_LABELS[c] ?? c)], rows: s.eras.map((e) => [e.name, e.total, ...CATEGORIES.map((c) => Number(e[c] ?? 0))]) }}
            >
              <Columns
                height="h-40"
                cols={s.eras.map((e) => ({ label: e.name, parts: CATEGORIES.map((c) => ({ value: Number(e[c] ?? 0), color: CAT_COLOR[c], name: CATEGORY_LABELS[c] ?? c })) }))}
              />
            </ChartCard>

            <ChartCard
              title="Leaks per year"
              note="Songs that aren't released, by the year they surfaced."
              table={{ head: ['Year', 'Songs'], rows: s.leaks_per_year.map((y) => [String(y.year), y.count]) }}
            >
              <Columns cols={s.leaks_per_year.map((y) => ({ label: `'${String(y.year).slice(2)}`, parts: [{ value: y.count, color: 'bg-amber-500', name: 'surfaced' }] }))} />
            </ChartCard>

            <ChartCard
              title="Recorded per year"
              legend={<Legend items={[{ label: 'Songs', color: 'bg-accent' }, { label: 'Sessions', color: 'bg-purple-400' }]} />}
              table={{ head: ['Year', 'Songs', 'Sessions'], rows: s.recorded_per_year.map((y) => [String(y.year), y.count, y.sessions]) }}
            >
              <Columns cols={s.recorded_per_year.map((y) => ({
                label: `'${String(y.year).slice(2)}`,
                parts: [{ value: y.sessions, color: 'bg-purple-400', name: 'sessions' }, { value: y.count - y.sessions, color: 'bg-accent', name: 'other songs' }],
              }))} />
            </ChartCard>

            <ChartCard
              title="Kinds of version"
              note="From each song's leak type, notes in brackets left off."
              table={{ head: ['Kind', 'Songs'], rows: s.leak_types.map((k) => [k.type, k.count]) }}
            >
              <BarList rows={s.leak_types.map((k) => ({ label: k.type, value: k.count }))} />
            </ChartCard>

            <ChartCard
              title="Versions per song"
              note={s.versions.groups ? `${plural(s.versions.songs_in_groups, 'song')} sit in ${plural(s.versions.groups, 'version group')}.` : 'No version groups yet.'}
              table={{ head: ['Versions in the group', 'Groups'], rows: s.versions.sizes.map((v) => [String(v.versions), v.groups]) }}
            >
              <Columns cols={s.versions.sizes.map((v) => ({ label: String(v.versions), parts: [{ value: v.groups, color: 'bg-accent', name: 'groups' }] }))} />
            </ChartCard>

            <ChartCard
              title="Most credited producers"
              table={{ head: ['Producer', 'Songs'], rows: s.people.top_producers.map((p) => [p.name, p.songs]) }}
            >
              <BarList rows={s.people.top_producers.map((p) => ({ label: p.name, value: p.songs, key: p.slug }))} onPick={openPerson} />
            </ChartCard>

            <ChartCard
              title="Most credited engineers"
              table={{ head: ['Engineer', 'Songs'], rows: s.people.top_engineers.map((p) => [p.name, p.songs]) }}
            >
              <BarList rows={s.people.top_engineers.map((p) => ({ label: p.name, value: p.songs, key: p.slug }))} onPick={openPerson} />
            </ChartCard>

            <ChartCard
              title="Tempo"
              note={s.tempo.known ? `${plural(s.tempo.known, 'song')} with a known tempo, in 10 BPM steps.` : undefined}
              table={{ head: ['BPM', 'Songs'], rows: s.tempo.histogram.map((b) => [`${b.from}-${b.to - 1}`, b.count]) }}
            >
              {s.tempo.known ? (
                <Columns cols={s.tempo.histogram.map((b) => ({ label: String(b.from), parts: [{ value: b.count, color: 'bg-accent', name: 'songs' }] }))} />
              ) : <DataComing what="the tempo" />}
            </ChartCard>

            <ChartCard
              title="Keys"
              note={s.keys.known ? `${plural(s.keys.known, 'song')} with a known key.` : undefined}
              table={{ head: ['Key', 'Songs'], rows: s.keys.counts.map((k) => [k.key, k.count]) }}
            >
              {s.keys.known ? (
                <BarList rows={s.keys.counts.slice(0, 12).map((k) => ({ label: k.key, value: k.count }))} />
              ) : <DataComing what="the key" />}
            </ChartCard>

            {s.group_buys && (
              <ChartCard
                title="Group buys"
                note="How fan group buys ended. Fakes are left out."
                table={{ head: ['Outcome', 'Buys'], rows: [['Finished', s.group_buys.finished], ['Not finished', s.group_buys.not_finished], ['Ongoing', s.group_buys.ongoing], ['Unknown', s.group_buys.unknown]] }}
              >
                <BarList rows={[
                  { label: 'Finished', value: s.group_buys.finished },
                  { label: 'Not finished', value: s.group_buys.not_finished },
                  { label: 'Ongoing', value: s.group_buys.ongoing },
                  { label: 'Unknown', value: s.group_buys.unknown },
                ].filter((r) => r.value > 0)} />
                <button onClick={() => useStore.getState().setActiveView('groupbuys')} className="mt-2 text-xs text-[var(--accent)] hover:underline">Every group buy</button>
              </ChartCard>
            )}
          </div>
          <p className="text-[11px] text-text-muted mt-3">Counted {new Date(s.generated_at).toLocaleString()}. Refreshed hourly.</p>
        </>
      )}
    </DiscoveryPage>
  )
}
