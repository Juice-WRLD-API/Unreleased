import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { AtSign, BookOpenText, ChartPie, ChevronRight, Clapperboard, Compass, Contact, HandCoins, Handshake, Image as ImageIcon, Pin, Search, ShieldCheck, X } from 'lucide-react'
import { useStorePick } from '../store/useStore'
import type { ViewType } from '../types'
import { ELECTRON_TITLEBAR_CLEARANCE_Y, IS_ELECTRON } from '../lib/platform'
import { fetchSongChart, type ChartSong } from '../lib/songChartsApi'
import { fetchGrails, type GrailRow } from '../lib/grailsApi'
import { getPeople } from '../lib/discoveryApi'
import { getPublicProposals } from '../lib/communityApi'
import { preloadView } from '../lib/lazyViews'
import { showAppToast } from '../lib/appToast'
import { GLASS_SEARCH, GLASS_SEARCH_WRAP } from './glassControls'

// The Explore tab: one page for the destinations that used to crowd the bar
// (EXPLORE_VIEWS in lib/navItems). Four with something to show get a card of
// their own; the rest sit in two grouped lists. Any of them can be pinned back
// to the bar, which is just its navVisibility switch.

interface ExplorePage { view: ViewType; label: string; blurb: string; icon?: ReactNode }

const CATALOGUE: ExplorePage[] = [
  { view: 'people', label: 'People', blurb: 'Producers, engineers and artists', icon: <Contact size={17} /> },
  { view: 'collabs', label: 'Collaborations', blurb: 'Every artist he made songs with', icon: <Handshake size={17} /> },
  { view: 'catalogue-stats', label: 'Catalogue stats', blurb: 'The whole catalogue in numbers', icon: <ChartPie size={17} /> },
  { view: 'covers', label: 'Covers', blurb: 'Every cover art in Files', icon: <ImageIcon size={17} /> },
  { view: 'snippets', label: 'Snippets and footage', blurb: 'Previews, studio clips and live sets', icon: <Clapperboard size={17} /> },
]
const COMMUNITY: ExplorePage[] = [
  { view: 'community', label: 'Community', blurb: 'Vote on the edits fans suggest', icon: <ShieldCheck size={17} /> },
  { view: 'groupbuys', label: 'Group buys', blurb: 'Songs fans raised money for', icon: <HandCoins size={17} /> },
]
const ABOUT: ExplorePage[] = [
  { view: 'lore', label: 'Juice Lore', blurb: 'His life and music, every fact sourced', icon: <BookOpenText size={17} /> },
  { view: 'socials', label: 'Official socials', blurb: "His estate's accounts and latest posts", icon: <AtSign size={17} /> },
]
const FEATURED: ExplorePage[] = [
  { view: 'charts', label: 'Charts', blurb: 'The most played songs this week' },
  { view: 'grails', label: 'Grails', blurb: 'The unsurfaced songs fans want most' },
  { view: 'dna', label: 'Your DNA', blurb: 'Your eras, producers and deep cuts' },
  { view: 'song-web', label: 'Song web', blurb: 'Every song, linked by what they share' },
]
const ALL_PAGES = [...FEATURED, ...CATALOGUE, ...COMMUNITY, ...ABOUT]

interface Live { chart: ChartSong[] | null; grails: GrailRow[] | null; people: number | null; pending: number | null }

/** The numbers the cards show. Each call stands alone: one failing only
 *  leaves its own card without numbers. */
function useExploreLive(): Live {
  const [live, setLive] = useState<Live>({ chart: null, grails: null, people: null, pending: null })
  useEffect(() => {
    const ac = new AbortController()
    const put = (patch: Partial<Live>): void => { if (!ac.signal.aborted) setLive((l) => ({ ...l, ...patch })) }
    fetchSongChart({ range: '7d', sort: 'plays', limit: 5 }, ac.signal).then((c) => put({ chart: c.songs.slice(0, 5) })).catch(() => undefined)
    fetchGrails({ sort: 'top', group: 'song', pageSize: 3, signal: ac.signal }).then((p) => put({ grails: p.results.slice(0, 3) })).catch(() => undefined)
    getPeople({ pageSize: 1, signal: ac.signal }).then((p) => put({ people: p.count })).catch(() => undefined)
    getPublicProposals({ signal: ac.signal }).then((p) => put({ pending: p.count })).catch(() => undefined)
    return () => ac.abort()
  }, [])
  return live
}

export default function ExploreView(): JSX.Element {
  const { setActiveView, appMenuPosition, navVisibility, setNavItemVisible } = useStorePick('setActiveView', 'appMenuPosition', 'navVisibility', 'setNavItemVisible')
  const live = useExploreLive()
  const [q, setQ] = useState('')

  const open = (view: ViewType): void => setActiveView(view)
  const pinned = (view: ViewType): boolean => !!navVisibility[view]
  const togglePin = (page: ExplorePage): void => {
    const on = !pinned(page.view)
    setNavItemVisible(page.view, on)
    showAppToast(on ? `${page.label} is on the bar` : `${page.label} is back in Explore`, { tone: 'info' })
  }

  const query = q.trim().toLowerCase()
  const matches = useMemo(
    () => (query ? ALL_PAGES.filter((p) => p.label.toLowerCase().includes(query) || p.blurb.toLowerCase().includes(query)) : []),
    [query],
  )

  const blurbOf = (page: ExplorePage): string => {
    if (page.view === 'people' && live.people != null) return `${live.people.toLocaleString()} producers, engineers and artists`
    return page.blurb
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto pb-player">
      <div
        className="w-full max-w-5xl mx-auto px-4 md:px-8 pb-16"
        style={{ paddingTop: IS_ELECTRON && appMenuPosition !== 'title-bar' ? ELECTRON_TITLEBAR_CLEARANCE_Y + 8 : 32 }}
      >
        <header className="flex flex-wrap items-end justify-between gap-5 mb-9">
          <div className="min-w-0">
            <h1 className="text-text-primary text-4xl md:text-5xl font-bold tracking-tight leading-none">Explore</h1>
            <p className="mt-3 text-text-secondary text-[15px]">The charts, the people behind the songs, and his story.</p>
          </div>
          <div className={`${GLASS_SEARCH_WRAP} w-full sm:w-72`}>
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && matches[0]) open(matches[0].view) }}
              placeholder="Find a page"
              aria-label="Find a page"
              className={`${GLASS_SEARCH} pl-9 pr-9`}
            />
            {q && (
              <button onClick={() => setQ('')} aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-text-muted hover:text-text-primary">
                <X size={14} />
              </button>
            )}
          </div>
        </header>

        {query ? (
          matches.length ? (
            <ListPanel pages={matches} blurbOf={blurbOf} open={open} pinned={pinned} togglePin={togglePin} />
          ) : (
            <p className="text-text-muted text-sm px-1">No page matches "{q}".</p>
          )
        ) : (
          <>
            <section aria-label="Featured" className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <FeatureCard page={FEATURED[0]} eyebrow="This week" className="md:col-span-2 md:row-span-2 min-h-[380px]" open={open} pinned={pinned} togglePin={togglePin} glow>
                <ChartBars songs={live.chart} />
                <p className="mt-auto text-sm font-semibold text-accent">See the top 100</p>
              </FeatureCard>
              <FeatureCard page={FEATURED[1]} eyebrow="Most wanted" className="md:col-span-2" open={open} pinned={pinned} togglePin={togglePin}>
                <GrailRanks rows={live.grails} />
              </FeatureCard>
              <FeatureCard page={FEATURED[2]} eyebrow="Just you" className="min-h-[170px]" open={open} pinned={pinned} togglePin={togglePin} art={<DnaRing />} blurbBelow />
              <FeatureCard page={FEATURED[3]} eyebrow="How it connects" className="min-h-[170px]" open={open} pinned={pinned} togglePin={togglePin} art={<MiniWeb />} blurbBelow />
            </section>

            <section className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              <div>
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-muted mb-2.5 pl-1.5">The catalogue</h2>
                <ListPanel pages={CATALOGUE} blurbOf={blurbOf} open={open} pinned={pinned} togglePin={togglePin} />
              </div>
              <div className="flex flex-col gap-7">
                <div>
                  <h2 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-muted mb-2.5 pl-1.5">Community</h2>
                  <ListPanel pages={COMMUNITY} blurbOf={blurbOf} open={open} pinned={pinned} togglePin={togglePin} badge={{ community: live.pending }} />
                </div>
                <div>
                  <h2 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-muted mb-2.5 pl-1.5">About Juice</h2>
                  <ListPanel pages={ABOUT} blurbOf={blurbOf} open={open} pinned={pinned} togglePin={togglePin} />
                </div>
              </div>
            </section>

            <p className="mt-8 text-xs text-text-muted flex items-center gap-1.5 pl-1.5">
              <Pin size={12} /> Pin a page to give it its own button on the bar.
            </p>
          </>
        )}
      </div>
    </div>
  )
}

interface PinProps { open: (view: ViewType) => void; pinned: (view: ViewType) => boolean; togglePin: (page: ExplorePage) => void }

function PinButton({ page, pinned, togglePin }: { page: ExplorePage } & Omit<PinProps, 'open'>): JSX.Element {
  const on = pinned(page.view)
  return (
    <button
      onClick={(e) => { e.stopPropagation(); togglePin(page) }}
      aria-label={on ? `Unpin ${page.label} from the bar` : `Pin ${page.label} to the bar`}
      title={on ? 'Pinned to the bar' : 'Pin to the bar'}
      aria-pressed={on}
      className={`relative z-10 w-8 h-8 shrink-0 rounded-full flex items-center justify-center transition-[opacity,background-color] duration-200 ${on ? 'opacity-100 bg-accent/15 text-accent' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 bg-[var(--fill)] text-text-secondary hover:text-text-primary'}`}
    >
      <Pin size={14} fill={on ? 'currentColor' : 'none'} />
    </button>
  )
}

function FeatureCard({ page, eyebrow, className = '', children, art, blurbBelow, glow, open, pinned, togglePin }: PinProps & {
  page: ExplorePage
  eyebrow: string
  className?: string
  children?: ReactNode
  art?: ReactNode
  blurbBelow?: boolean
  glow?: boolean
}): JSX.Element {
  return (
    // overflow-clip, not hidden: the glow and art hang past the edge, and a
    // hidden-overflow box scrolls sideways when the pin button takes focus.
    <div className={`group relative overflow-clip rounded-[22px] glass-pane flex flex-col ${className}`} onPointerEnter={() => preloadView(page.view)}>
      {/* The whole card opens the page; the pin sits above this button. */}
      <button onClick={() => open(page.view)} aria-label={`Open ${page.label}`} className="absolute inset-0 z-0 rounded-[22px] hover:bg-[var(--fill)] transition-colors" />
      {glow && <div aria-hidden className="pointer-events-none absolute -right-20 -bottom-28 w-80 h-80 rounded-full bg-accent/20 blur-3xl" />}
      {art && <div aria-hidden className="pointer-events-none absolute -right-5 -top-5">{art}</div>}
      <div className={`relative pointer-events-none flex flex-col flex-1 gap-5 ${blurbBelow ? 'p-5 justify-end' : 'p-6'}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-muted">{eyebrow}</p>
            <p className={`mt-1 text-text-primary font-bold tracking-tight ${blurbBelow ? 'text-lg' : 'text-2xl'}`}>{page.label}</p>
            {blurbBelow && <p className="mt-0.5 text-[13px] text-text-secondary">{page.blurb}</p>}
          </div>
          {!blurbBelow && <span className="pointer-events-auto"><PinButton page={page} pinned={pinned} togglePin={togglePin} /></span>}
        </div>
        {children}
      </div>
      {blurbBelow && <span className="absolute top-3 right-3 z-10"><PinButton page={page} pinned={pinned} togglePin={togglePin} /></span>}
    </div>
  )
}

function ChartBars({ songs }: { songs: ChartSong[] | null }): JSX.Element {
  if (!songs) {
    return (
      <div className="flex flex-col gap-4" aria-hidden>
        {[100, 70, 55, 42, 28].map((w, i) => <div key={i} className="h-4 rounded bg-[var(--fill)]" style={{ width: `${w}%` }} />)}
      </div>
    )
  }
  if (!songs.length) return <p className="text-sm text-text-muted">Nothing played this week yet.</p>
  const max = Math.max(...songs.map((s) => s.plays), 1)
  return (
    <ol className="flex flex-col gap-4">
      {songs.map((s, i) => (
        <li key={s.id} className="grid grid-cols-[18px_minmax(0,11rem)_1fr_3.5rem] items-center gap-3 text-[15px]">
          <span className={`font-bold tabular-nums ${i < 3 ? 'text-accent' : 'text-text-muted'}`}>{i + 1}</span>
          <span className="font-semibold text-text-primary truncate">{s.name}</span>
          <span className="h-1.5 rounded-full bg-accent" style={{ width: `${Math.max(6, (s.plays / max) * 100)}%`, opacity: 1 - i * 0.13 }} />
          <span className="text-right text-text-secondary tabular-nums text-sm">{s.plays.toLocaleString()}</span>
        </li>
      ))}
    </ol>
  )
}

function GrailRanks({ rows }: { rows: GrailRow[] | null }): JSX.Element {
  if (!rows) {
    return (
      <div className="flex flex-col gap-3" aria-hidden>
        {[0, 1, 2].map((i) => <div key={i} className="h-7 rounded bg-[var(--fill)]" />)}
      </div>
    )
  }
  if (!rows.length) return <p className="text-sm text-text-muted">No grails yet.</p>
  return (
    <ol className="flex flex-col">
      {rows.map((r, i) => (
        <li key={r.id} className={`flex items-center gap-3 py-2.5 ${i ? 'border-t border-[var(--border)]' : ''}`}>
          <span
            className="w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-sm font-bold"
            style={i === 0 ? { background: 'rgb(242 193 78 / 0.16)', color: '#f2c14e' } : { background: 'var(--fill)', color: 'var(--text-secondary)' }}
          >
            {i + 1}
          </span>
          <span className="text-[15px] font-semibold text-text-primary truncate">{r.name}</span>
          <span className="ml-auto shrink-0 text-[13px] text-text-muted tabular-nums">{r.grail_count.toLocaleString()} {r.grail_count === 1 ? 'fan' : 'fans'}</span>
        </li>
      ))}
    </ol>
  )
}

function ListPanel({ pages, blurbOf, open, pinned, togglePin, badge = {} }: PinProps & {
  pages: ExplorePage[]
  blurbOf: (page: ExplorePage) => string
  badge?: Partial<Record<ViewType, number | null>>
}): JSX.Element {
  return (
    <div className="glass-pane rounded-[20px] overflow-hidden">
      {pages.map((page, i) => {
        const count = badge[page.view]
        return (
          <div
            key={page.view}
            className={`group relative flex items-center gap-3.5 min-h-[64px] px-4 ${i ? 'border-t border-[var(--border)]' : ''}`}
            onPointerEnter={() => preloadView(page.view)}
          >
            <button onClick={() => open(page.view)} aria-label={`Open ${page.label}`} className="absolute inset-0 z-0 hover:bg-[var(--fill)] transition-colors" />
            <span className="relative pointer-events-none w-9 h-9 shrink-0 rounded-[11px] bg-accent/15 text-accent flex items-center justify-center">
              {page.icon ?? <Compass size={17} />}
            </span>
            <span className="relative pointer-events-none min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-text-primary truncate">{page.label}</span>
              <span className="block text-[13px] text-text-secondary truncate">{blurbOf(page)}</span>
            </span>
            {count ? (
              <span className="relative pointer-events-none shrink-0 rounded-full bg-accent text-black text-xs font-bold px-2 py-0.5 tabular-nums">{count.toLocaleString()}</span>
            ) : null}
            <PinButton page={page} pinned={pinned} togglePin={togglePin} />
            <ChevronRight size={16} className="relative pointer-events-none shrink-0 text-text-muted" />
          </div>
        )
      })}
    </div>
  )
}

/** Your DNA's card art: an era ring. Decorative; the real one is on the page. */
function DnaRing(): JSX.Element {
  const r = 44
  const c = 2 * Math.PI * r
  const arcs = [
    { len: 96, off: 0, color: 'rgb(var(--accent-rgb))' },
    { len: 62, off: 104, color: '#4a8ef0' },
    { len: 40, off: 174, color: '#f0913c' },
    { len: 26, off: 222, color: '#a46ff0' },
  ]
  return (
    <svg viewBox="0 0 120 120" width="118" height="118" aria-hidden>
      <circle cx="60" cy="60" r={r} fill="none" stroke="var(--fill)" strokeWidth="12" />
      {arcs.map((a, i) => (
        <circle key={i} cx="60" cy="60" r={r} fill="none" stroke={a.color} strokeWidth="12" strokeLinecap="round"
          strokeDasharray={`${a.len} ${c - a.len}`} strokeDashoffset={-a.off} transform="rotate(-90 60 60)" />
      ))}
    </svg>
  )
}

/** The Song web card's art: a few linked dots. Decorative. */
function MiniWeb(): JSX.Element {
  const dots: [number, number, number, string][] = [
    [30, 30, 5, 'rgb(var(--accent-rgb))'], [62, 22, 7, 'rgb(var(--accent-rgb))'], [98, 38, 5, '#4a8ef0'], [70, 58, 8, '#4a8ef0'],
    [40, 70, 4, '#f0913c'], [108, 72, 5, '#a46ff0'], [126, 20, 3.5, '#f0913c'], [84, 94, 4, 'rgb(var(--accent-rgb))'],
  ]
  return (
    <svg viewBox="0 0 140 110" width="140" height="110" aria-hidden>
      <path d="M30 30 62 22M62 22 98 38M62 22 70 58M30 30 40 70M40 70 70 58M70 58 108 72M98 38 108 72M98 38 126 20M70 58 84 94M40 70 84 94" stroke="var(--text-muted)" strokeOpacity="0.45" strokeWidth="1" />
      {dots.map(([x, y, r, fill], i) => <circle key={i} cx={x} cy={y} r={r} fill={fill} />)}
    </svg>
  )
}

