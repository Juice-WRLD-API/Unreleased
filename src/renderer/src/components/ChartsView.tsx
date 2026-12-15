import { useMemo, useRef, useState } from 'react'
import { BarChart3, ChevronDown, ChevronLeft, Disc3, Info, ListEnd, Music2, Play, Shuffle, SlidersHorizontal } from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import { listEras, eraLabel } from '../lib/eras'
import { buildImageUrl, CATEGORY_LABELS } from '../lib/juicewrldApi'
import { chartRangePhrase, type ChartAlbum, type ChartProducer, type ChartRange } from '../lib/songChartsApi'
import { statsSongToTrack, type StatsSong } from '../lib/statsCatalog'
import { CategoryBadge, eraSwatch } from '../lib/statisticsShared'
import { openTrackerSearch } from '../lib/trackerNav'
import { showAppToast } from '../lib/appToast'
import { useCanEdit } from '../hooks/useChannelRoles'
import { useIsMobile } from '../hooks/useIsMobile'
import { CHART_LISTS, CHART_RANGE_OPTIONS, listHasRange, useChartsPage, type ChartList, type ChartRowData } from '../hooks/useChartsPage'
import { useContentMotion } from '../hooks/useContentMotion'
import { GlassSegmented } from './GlassSegmented'
import { glassPillButton } from './glassControls'
import { AlbumArtThumbnail } from './AlbumArtThumbnail'
import { FallbackImg } from './ProgressiveCover'
import { Movement } from './SongChartCard'
import SongContextMenu, { type SongContextMenuState } from './SongContextMenu'
import ThemedSelect from './ThemedSelect'

// Charts (/charts): the Top 100 for a range, by plays, likes, ratings or
// counts from outside the app, with the top albums and producers under the
// most-played list. Data: hooks/useChartsPage; backend docs/39-charts.md.

const COLLAPSED_ROWS = 50

const STATUS_OPTIONS = [
  { value: '', label: 'Any status' },
  { value: 'released', label: CATEGORY_LABELS.released ?? 'Released' },
  { value: 'unreleased', label: CATEGORY_LABELS.unreleased ?? 'Unreleased' },
  { value: 'unsurfaced', label: CATEGORY_LABELS.unsurfaced ?? 'Unsurfaced' },
  { value: 'recording_session', label: CATEGORY_LABELS.recording_session ?? 'Recording sessions' },
]

const fmt = (n: number): string => n.toLocaleString()

/** Rank change against the window before; null for all time. */
const moveOf = (rank: number, previous: number | null, range: ChartRange): number | 'new' | null =>
  range === 'all' ? null : previous == null ? 'new' : previous - rank

const shortDate = (iso: string): string =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

function SongRow({ row, full, onPlay, onContextMenu }: {
  row: ChartRowData
  full?: StatsSong
  onPlay: (id: number) => void
  onContextMenu: (row: ChartRowData, full: StatsSong | undefined, e: React.MouseEvent) => void
}): JSX.Element {
  const playable = full ? !!full.path : row.has_audio
  return (
    <div
      onClick={playable ? () => onPlay(row.id) : () => useStore.getState().setInfoSongId(row.id)}
      onContextMenu={(e) => onContextMenu(row, full, e)}
      className={`group grid grid-cols-[2.5rem_minmax(0,1fr)_auto] lg:grid-cols-[2.5rem_minmax(0,1fr)_8rem_auto] items-center gap-3 px-2.5 py-2 rounded-xl cursor-pointer transition-colors hover:bg-[var(--fill)] ${playable ? '' : 'opacity-60'}`}
      title={playable ? undefined : 'No audio for this song. Opens its info.'}
    >
      <div className="flex flex-col items-center gap-1">
        <span className="text-text-primary text-base font-semibold tabular-nums leading-none">{row.rank}</span>
        <Movement value={row.movement} />
      </div>
      <div className="flex items-center gap-3 min-w-0">
        <span className="relative w-10 h-10 rounded-lg overflow-hidden bg-[var(--fill)] flex items-center justify-center shrink-0">
          {full ? <AlbumArtThumbnail track={statsSongToTrack(full)} size={40} className="rounded-lg" /> : <Music2 size={15} className="text-text-muted" />}
          {playable && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity">
              <Play size={15} className="text-white" fill="currentColor" />
            </span>
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-text-primary text-sm font-medium truncate" title={row.name}>{row.name}</p>
          <div className="flex items-center gap-1.5 mt-1 min-w-0 overflow-hidden">
            <CategoryBadge category={row.category} />
            {row.era_name && (
              <span className="inline-flex items-center gap-1 text-[11px] text-text-muted truncate" title={eraLabel(row.era_name, true)}>
                <span className="w-2 h-2 rounded-full ring-1 ring-white/25 shrink-0" style={{ backgroundColor: eraSwatch(row.era_name) }} />
                {row.era_name}
              </span>
            )}
          </div>
        </div>
      </div>
      <div className="hidden lg:block h-1.5 rounded-full bg-[var(--fill)] overflow-hidden">
        <div className="h-full rounded-full bg-text-muted group-hover:bg-accent transition-colors" style={{ width: `${Math.max(2, row.share * 100)}%` }} />
      </div>
      <div className="flex items-center">
        {row.stats.map((s, i) => (
          <span
            key={s.label}
            title={s.title ?? s.label}
            className={`w-16 md:w-20 text-right tabular-nums text-sm ${i === 0 ? 'text-text-primary font-medium' : 'hidden md:block text-text-muted'}`}
          >{s.value}</span>
        ))}
      </div>
    </div>
  )
}

function AlbumsCard({ albums, range, words }: { albums: ChartAlbum[]; range: ChartRange; words: string }): JSX.Element {
  const { setAlbumsSelectedId, setActiveView } = useStorePick('setAlbumsSelectedId', 'setActiveView')
  const open = (id: number): void => {
    // Id first, then the view: setActiveView copies the stored id into the
    // history entry it pushes (AGENTS.md, Albums).
    setAlbumsSelectedId(id)
    setActiveView('albums')
  }
  return (
    <section className="glass-card relative rounded-2xl p-3">
      <h2 className="flex items-center gap-2 px-1 pb-2 text-text-primary text-sm font-semibold"><Disc3 size={15} className="text-text-muted" />Top albums</h2>
      {albums.length === 0 ? <p className="px-1 py-4 text-sm text-text-muted">No album plays {words}.</p> : (
        <div className="space-y-0.5">
          {albums.slice(0, 10).map((a) => {
            const src = a.cover_url ? buildImageUrl(a.cover_url) : ''
            return (
              <button key={a.id} onClick={() => open(a.id)} className="w-full flex items-center gap-3 px-1.5 py-1.5 rounded-lg text-left hover:bg-[var(--fill)] transition-colors">
                <span className="w-6 text-center text-sm font-semibold tabular-nums text-text-primary">{a.rank}</span>
                <span className="w-9 h-9 rounded-md overflow-hidden bg-[var(--fill)] shrink-0 flex items-center justify-center">
                  {src ? <FallbackImg sources={[src]} lazy className="w-full h-full object-cover" /> : <Disc3 size={14} className="text-text-muted" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-text-primary truncate">{a.title}</span>
                  <span className="block text-[11px] text-text-muted truncate">{a.type || 'Album'} · {fmt(a.listeners)} listeners</span>
                </span>
                <Movement value={moveOf(a.rank, a.previous_rank, range)} />
                <span className="w-14 text-right text-sm tabular-nums text-text-primary">{fmt(a.plays)}</span>
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}

function ProducersCard({ producers, range, words }: { producers: ChartProducer[]; range: ChartRange; words: string }): JSX.Element {
  return (
    <section className="glass-card relative rounded-2xl p-3">
      <h2 className="flex items-center gap-2 px-1 pb-2 text-text-primary text-sm font-semibold"><SlidersHorizontal size={15} className="text-text-muted" />Top producers</h2>
      {producers.length === 0 ? <p className="px-1 py-4 text-sm text-text-muted">No producer credits {words}.</p> : (
        <div className="space-y-0.5">
          {producers.slice(0, 10).map((p) => (
            <button
              key={p.name}
              onClick={() => openTrackerSearch(`producers:"${p.name.replace(/"/g, '')}"`)}
              title={`Find ${p.name}'s songs in the Tracker`}
              className="w-full flex items-center gap-3 px-1.5 py-1.5 rounded-lg text-left hover:bg-[var(--fill)] transition-colors"
            >
              <span className="w-6 text-center text-sm font-semibold tabular-nums text-text-primary">{p.rank}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-text-primary truncate">{p.name}</span>
                <span className="block text-[11px] text-text-muted truncate">{fmt(p.songs)} {p.songs === 1 ? 'song' : 'songs'} · {fmt(p.listeners)} listeners</span>
              </span>
              <Movement value={moveOf(p.rank, p.previous_rank, range)} />
              <span className="w-14 text-right text-sm tabular-nums text-text-primary">{fmt(p.plays)}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

function HowItCounts({ list }: { list: ChartList }): JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-6">
      <button onClick={() => setOpen((v) => !v)} className="flex items-center gap-1.5 text-xs text-text-muted hover:text-text-primary transition-colors" aria-expanded={open}>
        <Info size={13} />How the chart counts
        <ChevronDown size={13} className={`transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="mt-2 text-xs text-text-muted leading-relaxed space-y-1.5 max-w-2xl">
          <p>A play counts once a song has played long enough for the app to credit it, the same rule as your own play counts, so skips don't count. Every player (desktop, website, phones) reports plays the same way.</p>
          <p>7 and 30 days count the plays logged in that window; all time uses each song's running total, which is older than the log. Arrows compare a song's rank with the window before (the 7 days before the last 7 days). Listeners are distinct connections that played it, and minutes are plays times the song's listed length.</p>
          {list === 'rated' && <p>Best rated needs at least 5 ratings, and ranks by an average that weighs in how many people rated, so one five-star rating can't top it.</p>}
          {(list === 'everywhere' || list === 'lastfm') && <p>Last.fm scrobbles and views of the official YouTube uploads are read once a day. Spotify doesn't publish stream counts, so it isn't included. A song with the same name as another version gets the number once, on the released one.</p>}
          <p>Albums count plays of every catalogue song on them; a song with three producers counts in full for each.</p>
        </div>
      )}
    </div>
  )
}

export default function ChartsView(): JSX.Element {
  const { setActiveView, previousView, playTrack, shufflePlay, addToQueue } =
    useStorePick('setActiveView', 'previousView', 'playTrack', 'shufflePlay', 'addToQueue')
  const mobile = useIsMobile()
  const backView = previousView && previousView !== 'charts' ? previousView : 'home'
  const page = useChartsPage()
  const { list, setList, range, setRange, era, setEra, category, setCategory, rows, songs, tracks, loading, error, songChart, external, albums, producers } = page
  const [expanded, setExpanded] = useState(false)
  const [ctxMenu, setCtxMenu] = useState<SongContextMenuState | null>(null)
  const canEdit = useCanEdit()

  const listRef = useRef<HTMLDivElement>(null)
  useContentMotion(listRef, page.key, !loading)

  const eraOptions = useMemo(
    () => [{ value: '', label: 'All eras' }, ...listEras().map((e) => ({ value: e.name, label: eraLabel(e.name, true) }))],
    // listEras fills in as eras load; a new chart is a fine moment to re-read it.
    [rows],
  )

  const playFrom = (id: number): void => {
    const full = songs.get(id)
    if (!full?.path) return
    const track = statsSongToTrack(full)
    playTrack(tracks.find((t) => t.id === track.id) ?? track, tracks)
  }

  const openMenu = (row: ChartRowData, full: StatsSong | undefined, e: React.MouseEvent): void => {
    if (!full?.path) return
    e.preventDefault()
    setCtxMenu({ x: e.clientX, y: e.clientY, track: statsSongToTrack(full), songId: row.id })
  }

  const rangeWords = listHasRange(list) ? chartRangePhrase(range) : 'of all time'
  const shown = expanded ? rows : rows.slice(0, COLLAPSED_ROWS)
  const header = rows[0]?.stats ?? []
  const totals = songChart?.totals

  return (
    <div className="flex-1 min-h-0 overflow-y-auto pb-player">
      <div className="w-full max-w-5xl mx-auto px-4 md:px-6 pt-6 pb-12">
        <div className="flex items-center gap-3 mb-1">
          <button onClick={() => setActiveView(backView)} title="Back" aria-label="Back" className="p-1 -ml-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-overlay transition-colors shrink-0">
            <ChevronLeft size={18} />
          </button>
          <BarChart3 size={20} className="text-accent shrink-0" />
          <h1 className="text-text-primary text-xl font-bold">Charts</h1>
          <button onClick={() => setActiveView('stats')} className={`ml-auto ${glassPillButton(false)}`} title="Your own listening, with your listening DNA">Your Wrapped</button>
        </div>
        <p className="text-text-muted text-sm mb-4">The Top 100 across everyone who listens here, and how the songs do outside the app.</p>

        <div className="flex flex-wrap items-center gap-2 mb-3">
          {mobile ? (
            // Five lists don't fit a phone's segmented control: a chip row
            // that scrolls sideways, like the games switcher.
            <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 w-[calc(100%+2rem)]" role="tablist" aria-label="Chart">
              {CHART_LISTS.map((o) => (
                <button key={o.value} role="tab" aria-selected={list === o.value} onClick={() => { setList(o.value); setExpanded(false) }} className={`${glassPillButton(list === o.value)} shrink-0`}>{o.label}</button>
              ))}
            </div>
          ) : (
            <GlassSegmented<ChartList> ariaLabel="Chart" value={list} onChange={(v) => { setList(v); setExpanded(false) }} options={CHART_LISTS} />
          )}
          {listHasRange(list) && (
            <GlassSegmented className={mobile ? 'w-full' : ''} ariaLabel="Range" value={range} onChange={(v) => { setRange(v); setExpanded(false) }} options={CHART_RANGE_OPTIONS} />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <ThemedSelect value={category} onChange={(v) => setCategory(v as typeof category)} options={STATUS_OPTIONS} title="Status" className={`${glassPillButton(!!category)} min-w-[8rem] justify-between`} />
          <ThemedSelect value={era} onChange={setEra} options={eraOptions} title="Era" className={`${glassPillButton(!!era)} min-w-[8rem] justify-between`} />
          <div className="flex-1" />
          <button onClick={() => tracks.length && playTrack(tracks[0], tracks)} disabled={tracks.length === 0} className="flex items-center gap-1.5 px-3.5 h-9 rounded-full bg-accent text-white text-sm font-medium hover:opacity-90 disabled:opacity-50 transition-opacity">
            <Play size={13} fill="currentColor" />Play
          </button>
          <button onClick={() => void shufflePlay(tracks)} disabled={tracks.length === 0} className={`${glassPillButton(false)} flex items-center gap-1.5 disabled:opacity-50`}>
            <Shuffle size={13} />Shuffle
          </button>
          <button
            onClick={() => { tracks.forEach((t) => addToQueue(t)); showAppToast(`Added ${tracks.length} ${tracks.length === 1 ? 'song' : 'songs'} to the queue`, { tone: 'info' }) }}
            disabled={tracks.length === 0}
            title="Add all to queue"
            aria-label="Add all to queue"
            className={`${glassPillButton(false)} disabled:opacity-50`}
          ><ListEnd size={15} /></button>
        </div>

        {list === 'plays' && totals && (
          <p className="text-xs text-text-muted tabular-nums mb-2">
            <b className="text-text-primary font-medium">{fmt(totals.plays)}</b> plays · <b className="text-text-primary font-medium">{fmt(totals.minutes)}</b> minutes ·{' '}
            <b className="text-text-primary font-medium">{fmt(totals.listeners)}</b> listeners · <b className="text-text-primary font-medium">{fmt(totals.songs)}</b> songs {rangeWords}
          </p>
        )}
        {external && (
          <p className="text-xs text-text-muted mb-2">
            {external.fetched_at ? `Outside counts from ${shortDate(external.fetched_at)}, refreshed daily.` : 'Outside counts haven\'t been fetched yet.'}
          </p>
        )}

        <section className="glass-card relative rounded-2xl p-2">
          {rows.length > 0 && (
            <div className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] lg:grid-cols-[2.5rem_minmax(0,1fr)_8rem_auto] items-center gap-3 px-2.5 py-1.5 text-[11px] font-medium text-text-muted">
              <span className="text-center">#</span><span>Song</span><span className="hidden lg:block" />
              <div className="flex items-center">
                {header.map((s, i) => <span key={s.label} className={`w-16 md:w-20 text-right ${i === 0 ? '' : 'hidden md:block'}`}>{s.label}</span>)}
              </div>
            </div>
          )}
          <div ref={listRef} className={`transition-opacity duration-300 ${loading && rows.length ? 'opacity-60' : ''}`}>
            {loading && rows.length === 0 ? (
              Array.from({ length: 8 }, (_, i) => <div key={i} className="h-14 my-0.5 rounded-xl bg-[var(--fill)] animate-pulse" />)
            ) : error ? (
              <p className="py-10 text-center text-sm text-text-muted">Couldn't load this chart: {error}</p>
            ) : rows.length === 0 ? (
              <p className="py-10 text-center text-sm text-text-muted">Nothing on this chart{era ? ` from ${eraLabel(era, true)}` : ''} {listHasRange(list) ? rangeWords : ''}.</p>
            ) : (
              shown.map((row) => <SongRow key={row.id} row={row} full={songs.get(row.id)} onPlay={playFrom} onContextMenu={openMenu} />)
            )}
            {rows.length > COLLAPSED_ROWS && (
              <button onClick={() => setExpanded((v) => !v)} className="w-full mt-1 py-2 rounded-xl text-xs font-medium text-text-muted hover:text-text-primary hover:bg-[var(--fill)] transition-colors">
                {expanded ? 'Show the top 50' : `Show all ${rows.length}`}
              </button>
            )}
          </div>
        </section>

        {list === 'plays' && (albums || producers) && (
          <div className="grid gap-4 md:grid-cols-2 mt-4">
            {albums && <AlbumsCard albums={albums.albums} range={albums.range} words={rangeWords} />}
            {producers && <ProducersCard producers={producers.producers} range={producers.range} words={rangeWords} />}
          </div>
        )}

        <HowItCounts list={list} />
      </div>
      {ctxMenu && (
        <SongContextMenu
          state={ctxMenu}
          onClose={() => setCtxMenu(null)}
          canEdit={canEdit}
          onInfo={() => ctxMenu.songId != null && useStore.getState().setInfoSongId(ctxMenu.songId)}
          onPlay={() => playTrack(tracks.find((t) => t.id === ctxMenu.track.id) ?? ctxMenu.track, tracks)}
        />
      )}
    </div>
  )
}
