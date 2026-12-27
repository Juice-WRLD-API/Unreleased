import { Children, useEffect, useState } from 'react'
import { Album, AudioLines, Check, ChevronLeft, ChevronRight, Disc3, Flame, Heart, Library, ListMusic, MicVocal, Music, Music2, Newspaper, Play, Plus, Radio, RefreshCw, Upload, Users, Wrench } from 'lucide-react'
import { startTrackDrag } from '../lib/trackDrag'
import { AlbumArtThumbnail } from './AlbumArtThumbnail'
import { FallbackImg, ProgressiveCover } from './ProgressiveCover'
import { Tile } from './Tile'
import HomeHero from './HomeHero'
import OnThisDayTile from './OnThisDayTile'
import HomeMixesTile from './HomeMixesTile'
import { useHomeData, HOME_ALBUMS_SHOWN, type GameCard, type HomePlaylistCard, type HomeAlbumCard } from '../hooks/useHomeData'
import { useElementSize } from '../hooks/useElementSize'
import { useStore, useStorePick } from '../store/useStore'
import { useCanEdit } from '../hooks/useChannelRoles'
import { sizedCoverUrl, smallCoverUrl } from '../lib/juicewrldApi'
import * as userApi from '../lib/userApi'
import type { SongContextMenuState } from './SongContextMenu'
import type { PlaylistContextMenuState } from './PlaylistContextMenu'
import type { NewsMenuState } from './NewsContextMenu'
import type { NewsItem } from '../lib/newsApi'
import type { Track } from '../types'
import { hasChatAccess } from '../lib/chatAccess'
import { IS_ELECTRON } from '../lib/platform'
import { gameIcon } from '../lib/gameIcons'
import { attachSidewaysWheel } from '../lib/sidewaysWheel'
import { useCatalogSync, catalogSyncSummary } from '../store/catalogSyncStore'
import { openPartyDialog, usePartyStore } from '../store/partyStore'
import { formatPartyCode } from '../lib/partyApi'
import { lazyOverlay } from '../lib/lazyView'
import { PlaylistCoverThumb } from '../lib/homeViewShared'
import GrailsHomeCard from './GrailsHomeCard'
import { useLibraryTools } from '../store/libraryToolsStore'
import SnippetsHomeCard from './SnippetsHomeCard'

// Staff-only, and it reads the chat store - loading it lazily keeps the chat
// client out of Home's chunk for everyone else.
const HomeChatCard = lazyOverlay(() => import('./chat/HomeChatCard'))
// Right-click only. Home is the desktop landing page, so anything it imports
// statically is startup cost - these load on the first right-click instead.
const SongContextMenu = lazyOverlay(() => import('./SongContextMenu'))
const PlaylistContextMenu = lazyOverlay(() => import('./PlaylistContextMenu'))
const NewsContextMenu = lazyOverlay(() => import('./NewsContextMenu'))
const ShareNewsModal = lazyOverlay(() => import('./chat/ShareNewsModal'))

// The desktop landing screen - same sections, same data (useHomeData) and the
// same Settings → Home screen toggles as the mobile shell, laid out as a bento
// that fills the window instead of a stack that scrolls out of it.
//
// Section ids map 1:1 to one place on screen, so hiding a section in
// Settings removes exactly one thing. News, 999 FM and Liked share one
// narrow right-hand rail (compact cards, News taking whatever height they
// leave it) rather than each claiming a full-height column of their own, so
// Recently played and Playlists - the two sections actually worth spending
// width on - get the rest of the page. "Your listening" is the hero's row
// of numbers, where it costs no vertical space of its own.

const GAP = 12          // matches gap-3 on the cover grids
const MIN_TILE = 104    // narrowest a cover may get before dropping a column
const MAX_NEWS = 20

// Cover strips scroll sideways. The column width sets how big a cover is
// (as many as fit at MIN_TILE or wider), and the strip then stacks as many
// rows as the tile has height for, never fewer than `minRows`. A strip only
// asks for `minRows` worth of height itself, so it never makes its bento row
// taller; when its neighbour (On this day) does, the strip grows its covers
// and adds rows into that space instead of leaving it empty.
const COVER_TEXT_H = 41 // mb-1.5 + title line + subtitle line under a cover

function stripGeometry(width: number, height: number, minRows: number): { cover: number; rows: number; minHeight: number } {
  if (width <= 0) return { cover: MIN_TILE, rows: minRows, minHeight: minRows * (MIN_TILE + COVER_TEXT_H) + (minRows - 1) * GAP }
  const cols = Math.max(1, Math.floor((width + GAP) / (MIN_TILE + GAP)))
  const base = (width - (cols - 1) * GAP) / cols
  const item = base + COVER_TEXT_H
  const minHeight = minRows * item + (minRows - 1) * GAP
  if (height <= minHeight) return { cover: base, rows: minRows, minHeight }
  // Round to the nearest row count rather than flooring: flooring left up to
  // a whole row's worth of height for the covers to soak up, so a tall
  // neighbour blew them up to nearly twice their width-based size. Rounding
  // keeps them within a fraction of `base`, a little smaller or larger.
  const fit = (r: number): number => (height - (r - 1) * GAP) / r - COVER_TEXT_H
  let rows = Math.max(minRows, Math.round((height + GAP) / (item + GAP)))
  while (rows > minRows && fit(rows) < MIN_TILE * 0.8) rows--
  return { cover: fit(rows), rows, minHeight }
}

function CoverStrip({ minRows, controlsRef, children }: {
  minRows: number
  /** Gets the strip's prev/next buttons, for the Tile header. */
  controlsRef: (controls: React.ReactNode) => void
  children: React.ReactNode
}): JSX.Element {
  const [boxRef, { width, height }] = useElementSize<HTMLDivElement>()
  const [strip, setStrip] = useState<HTMLDivElement | null>(null)
  const [edges, setEdges] = useState({ prev: false, next: false })
  const { cover, rows, minHeight } = stripGeometry(width, height, minRows)
  // A handful of covers that all fit reads left to right; only a strip that
  // scrolls sideways fills its columns first.
  const cols = Math.max(1, Math.floor((width + GAP) / (cover + GAP)))
  const allFit = Children.count(children) <= cols * rows

  useEffect(() => {
    if (!strip) return
    const update = (): void => {
      const max = strip.scrollWidth - strip.clientWidth
      const prev = strip.scrollLeft > 1
      const next = strip.scrollLeft < max - 1
      strip.toggleAttribute('data-more-left', prev)
      strip.toggleAttribute('data-more-right', next)
      setEdges((e) => (e.prev === prev && e.next === next ? e : { prev, next }))
    }
    update()
    const detachWheel = attachSidewaysWheel(strip)
    strip.addEventListener('scroll', update, { passive: true })
    const ro = new ResizeObserver(update)
    ro.observe(strip)
    return () => {
      detachWheel()
      strip.removeEventListener('scroll', update)
      ro.disconnect()
    }
  }, [strip, cover, rows])

  const page = (dir: -1 | 1): void => {
    if (!strip) return
    const step = Math.max(cover + GAP, Math.floor((strip.clientWidth + GAP) / (cover + GAP)) * (cover + GAP))
    strip.scrollBy({ left: dir * step, behavior: 'smooth' })
  }

  const showArrows = edges.prev || edges.next
  useEffect(() => {
    controlsRef(showArrows ? (
      <div className="flex items-center gap-0.5 shrink-0">
        <StripArrow dir={-1} disabled={!edges.prev} onClick={() => page(-1)} />
        <StripArrow dir={1} disabled={!edges.next} onClick={() => page(1)} />
      </div>
    ) : null)
    // page() reads the current strip and cover; re-publish when they change.
  }, [showArrows, edges.prev, edges.next, strip, cover]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={boxRef} className="relative flex-1" style={{ minHeight }}>
      <div
        ref={setStrip}
        className={`scroll-row absolute inset-0 overflow-x-auto overflow-y-hidden no-scrollbar grid gap-3 ${allFit ? '' : 'grid-flow-col'}`}
        style={allFit
          ? { gridTemplateColumns: `repeat(${cols}, ${cover}px)`, gridAutoRows: `${cover + COVER_TEXT_H}px` }
          : { gridTemplateRows: `repeat(${rows}, ${cover + COVER_TEXT_H}px)`, gridAutoColumns: `${cover}px` }}
      >
        {children}
      </div>
    </div>
  )
}

function StripArrow({ dir, disabled, onClick }: { dir: -1 | 1; disabled: boolean; onClick: () => void }): JSX.Element {
  const Icon = dir < 0 ? ChevronLeft : ChevronRight
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={dir < 0 ? 'Scroll back' : 'Scroll forward'}
      className="w-7 h-7 rounded-lg flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-[var(--surface-raised)] disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-text-muted transition-colors"
    >
      <Icon size={15} />
    </button>
  )
}

// The main column is a 12-column bento: visible sections pair up two to a row
// in page order, wide/narrow on one row and narrow/wide on the next, so no two
// rows line up. An unpaired last section takes the full row. Below
// BENTO_MIN_WIDTH a narrow half would be too cramped for covers, so every
// section gets its own row again. Class names are spelled out for Tailwind.
type MainSection = 'recent' | 'onthisday' | 'playlists' | 'albums' | 'tools'
const BENTO_MIN_WIDTH = 900

// Home's two columns scroll on their own. On md+ each runs from above the hero
// to the bottom of the window, under the floating player: the page's own room
// there (.pb-player, plus the 1.25rem of py-5 under the columns) is taken back
// with a negative margin and handed to the column as padding, so the last tile
// still ends above the player and the menu pill.
const COLUMN_SCROLLER = 'min-h-0 overflow-y-auto no-scrollbar -mx-6 px-6 -mt-4 pt-4 -mb-5 pb-5 md:mb-[calc(-1.75rem-var(--bottom-dock))] md:pb-[calc(1.25rem+var(--bottom-dock))]'
const BENTO_SPLITS: [string, string][] = [
  ['col-span-7', 'col-span-5'],
  ['col-span-5', 'col-span-7'],
]

function bentoSpans(sections: MainSection[], paired: boolean): Partial<Record<MainSection, string>> {
  const spans: Partial<Record<MainSection, string>> = {}
  for (let i = 0; i < sections.length; i += 2) {
    const a = sections[i]
    const b = sections[i + 1]
    if (!paired || !b) {
      spans[a] = 'col-span-12'
      if (b) spans[b] = 'col-span-12'
      continue
    }
    const [wa, wb] = BENTO_SPLITS[(i / 2) % BENTO_SPLITS.length]
    spans[a] = wa
    spans[b] = wb
  }
  return spans
}

function EmptyNote({ children }: { children: React.ReactNode }): JSX.Element {
  return <p className="text-text-muted text-xs">{children}</p>
}

// ─── Main column: the cover strips ───────────────────────────────────────────

function RecentTile({ tracks, onPlay, onContextMenu, span }: {
  tracks: Track[]
  onPlay: (track: Track) => void
  onContextMenu: (track: Track, e: React.MouseEvent) => void
  span: string
}): JSX.Element {
  const [controls, setControls] = useState<React.ReactNode>(null)
  return (
    <Tile title="Recently played" icon={<Disc3 size={15} />} controls={controls} span={span}>
      <CoverStrip minRows={2} controlsRef={setControls}>
        {tracks.map((track) => (
          <button
            key={track.id}
            onClick={() => onPlay(track)}
            onContextMenu={(e) => { e.preventDefault(); onContextMenu(track, e) }}
            draggable data-track-drag onDragStart={(e) => startTrackDrag(e, track)}
            className="group text-left min-w-0"
          >
            <div className="relative aspect-square rounded-lg overflow-hidden bg-surface-raised mb-1.5">
              <AlbumArtThumbnail track={track} fill res={512} className="w-full h-full object-cover" />
              <span className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity" />
              <span className="absolute bottom-1.5 right-1.5 w-8 h-8 rounded-full bg-accent text-black flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all">
                <Play size={13} className="ml-0.5" fill="currentColor" />
              </span>
            </div>
            <p className="text-text-primary text-xs leading-snug truncate group-hover:text-accent transition-colors">{track.title}</p>
            <p className="text-text-muted text-[11px] truncate mt-0.5">{track.artist}</p>
          </button>
        ))}
      </CoverStrip>
    </Tile>
  )
}

function PlaylistsTile({ playlists, onAll, onContextMenu, span }: {
  playlists: HomePlaylistCard[]
  onAll: () => void
  onContextMenu: (p: HomePlaylistCard, e: React.MouseEvent) => void
  span: string
}): JSX.Element {
  const [controls, setControls] = useState<React.ReactNode>(null)
  return (
    <Tile title="Playlists" icon={<ListMusic size={15} />} controls={controls} action={{ label: 'All', onClick: onAll }} span={span}>
      {playlists.length === 0 ? (
        <button onClick={onAll} className="group flex-1 min-h-[7rem] flex flex-col items-center justify-center gap-2.5 rounded-lg text-center">
          <span className="w-12 h-12 rounded-2xl bg-[var(--fill)] group-hover:bg-[var(--fill-strong)] flex items-center justify-center text-text-muted group-hover:text-accent transition-colors"><Plus size={20} /></span>
          <span className="text-text-muted text-xs leading-relaxed max-w-[15rem] text-balance">No playlists yet. Start one here, or from any song&apos;s menu.</span>
        </button>
      ) : (
        <CoverStrip minRows={1} controlsRef={setControls}>
          {playlists.map((p) => (
            <button
              key={p.key}
              onClick={p.open}
              onContextMenu={(e) => { if (p.playlist) { e.preventDefault(); onContextMenu(p, e) } }}
              className="group text-left min-w-0"
            >
              <div className="aspect-square rounded-lg overflow-hidden bg-surface-raised mb-1.5 flex items-center justify-center">
                <PlaylistCoverThumb cover={p.cover} mosaic={p.mosaic} alt={p.name} />
              </div>
              <p className="text-text-primary text-xs leading-snug truncate group-hover:text-accent transition-colors">{p.name}</p>
              <p className="text-text-muted text-[11px] truncate mt-0.5">{p.subtitle}</p>
            </button>
          ))}
        </CoverStrip>
      )}
    </Tile>
  )
}

function AlbumsTile({ albums, onAll, span }: {
  albums: HomeAlbumCard[]
  onAll: () => void
  span: string
}): JSX.Element {
  const [controls, setControls] = useState<React.ReactNode>(null)
  return (
    <Tile title="Albums" icon={<Album size={15} />} controls={controls} action={{ label: 'All', onClick: onAll }} span={span}>
      <CoverStrip minRows={1} controlsRef={setControls}>
        {/* Only on the very first visit, before any album list was cached. */}
        {albums.length === 0 && Array.from({ length: 8 }, (_, i) => (
          <div key={i} aria-hidden="true" className="min-w-0">
            <div className="aspect-square rounded-lg bg-surface-raised animate-pulse mb-1.5" />
            <div className="h-3 w-3/4 rounded bg-surface-raised animate-pulse" />
          </div>
        ))}
        {albums.map((a) => (
          <div key={a.key} className="group text-left min-w-0">
            <div className="relative aspect-square rounded-lg overflow-hidden bg-surface-raised mb-1.5">
              <button onClick={a.open} aria-label={a.title} className="absolute inset-0 flex items-center justify-center">
                {a.cover ? (
                  // A tile-sized copy, then the API's small one: an edition's
                  // cover can be a full-size PNG (690 KB, decoded on every visit).
                  <FallbackImg sources={[sizedCoverUrl(a.cover, 512), smallCoverUrl(a.cover)]} alt={a.title} lazy className="w-full h-full object-cover" />
                ) : (
                  <Music size={20} className="text-text-muted" />
                )}
              </button>
              <span className="pointer-events-none absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity" />
              <button
                onClick={a.play}
                aria-label={`Play ${a.title}`}
                className="absolute bottom-1.5 right-1.5 w-8 h-8 rounded-full bg-accent text-black flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 focus-visible:opacity-100 transition-all"
              >
                <Play size={13} className="ml-0.5" fill="currentColor" />
              </button>
            </div>
            <button onClick={a.open} className="block w-full text-left">
              <p className="text-text-primary text-xs leading-snug truncate group-hover:text-accent transition-colors">{a.title}</p>
              <p className="text-text-muted text-[11px] truncate mt-0.5">{a.subtitle}</p>
            </button>
          </div>
        ))}
      </CoverStrip>
    </Tile>
  )
}

// ─── Row A side: the one tile that scrolls ───────────────────────────────────

/** "Today", "3 days ago", then the date. */
function newsDay(iso: string): string {
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  const now = new Date()
  const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86_400_000)
  if (days <= 0) return 'Today'
  if (days < 7) return days === 1 ? 'Yesterday' : `${days} days ago`
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() === now.getFullYear() ? null : { year: 'numeric' }) })
}

function NewsTile({ items, onOpen, onContextMenu, onAll, span }: {
  items: NewsItem[]
  onOpen: (item: NewsItem) => void
  onContextMenu: (item: NewsItem, e: React.MouseEvent) => void
  onAll: () => void
  span: string
}): JSX.Element {
  return (
    <Tile title="News" icon={<Newspaper size={15} />} action={{ label: 'All', onClick: onAll }} span={span}>
      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar -mx-1 px-1 space-y-1">
        {items.slice(0, MAX_NEWS).map((item) => (
          <button
            key={item.id}
            onClick={() => onOpen(item)}
            onContextMenu={(e) => { e.preventDefault(); onContextMenu(item, e) }}
            className="group w-full flex items-center gap-2.5 rounded-lg p-1.5 text-left hover:bg-[var(--fill)] transition-colors"
          >
            <span className="w-12 h-12 shrink-0 rounded-md overflow-hidden bg-surface-raised flex items-center justify-center">
              {item.image_url
                ? <ProgressiveCover src={item.image_url} alt={item.title} className="w-full h-full object-cover" />
                : <Newspaper size={16} className="text-text-muted" />}
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-text-primary text-xs leading-snug line-clamp-2 group-hover:text-accent transition-colors">{item.title}</span>
              <span className="block text-text-muted text-[11px] truncate mt-0.5">
                {[item.category, newsDay(item.published_at)].filter(Boolean).join(' · ')}
              </span>
            </span>
          </button>
        ))}
      </div>
    </Tile>
  )
}

// ─── Row B side + row C: the compact shortcut tiles ──────────────────────────

function ShortcutCard({ icon, title, subtitle, tone = 'accent', progress = null, wrap = false, onClick }: {
  icon: JSX.Element
  title: React.ReactNode
  subtitle: React.ReactNode
  tone?: 'accent' | 'live'
  /** 0-1: a thin bar along the card's foot (Sync's progress). */
  progress?: number | null
  /** A subtitle that explains the card: two lines instead of cutting it off. */
  wrap?: boolean
  onClick: () => void
}): JSX.Element {
  return (
    <button
      data-swap
      onClick={onClick}
      className="group relative overflow-hidden shrink-0 w-full flex items-center gap-3 rounded-xl glass-pane glass-press px-3.5 py-3 text-left"
    >
      {progress !== null && (
        <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] bg-accent/15">
          <span
            className="block h-full bg-accent origin-left transition-transform duration-[600ms] ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:transition-none"
            style={{ transform: `scaleX(${progress})` }}
          />
        </span>
      )}
      <span className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${tone === 'live' ? 'bg-red-600/15' : 'bg-accent/15'}`}>
        {icon}
      </span>
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-1.5 text-text-primary text-sm font-semibold">{title}</span>
        <span className={`block text-text-muted text-xs mt-0.5 ${wrap ? 'leading-snug line-clamp-2' : 'truncate'}`}>{subtitle}</span>
      </span>
      <ChevronRight size={15} className="text-text-muted shrink-0 group-hover:text-text-primary transition-colors" />
    </button>
  )
}

function GamesCard({ games, onOpen }: {
  games: GameCard[]
  onOpen: (view: GameCard['view']) => void
}): JSX.Element {
  return (
    <div data-swap className="w-full flex items-stretch gap-1.5 rounded-xl glass-pane px-2 py-2.5">
      {games.map((g) => {
        const Icon = gameIcon(g.view)
        const done = g.kind === 'daily' && g.done
        return (
        <button
          key={g.view}
          onClick={() => onOpen(g.view)}
          title={done ? `${g.label}: played today` : g.label}
          className="group flex-1 min-w-0 flex flex-col items-center gap-1 rounded-lg py-1 hover:bg-[var(--fill)] transition-colors"
        >
          <span className="relative w-9 h-9 rounded-lg bg-accent/15 flex items-center justify-center shrink-0">
            <Icon size={16} className="text-accent" />
            {done && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-accent text-black flex items-center justify-center">
                <Check size={10} strokeWidth={3} />
              </span>
            )}
          </span>
          <span className="text-text-primary text-[11px] font-semibold leading-tight truncate max-w-full">{g.label}</span>
          {g.kind === 'daily' ? (
            <span className="flex items-center gap-1 text-[10px] text-text-muted">
              <Flame size={10} className={g.streak > 0 ? 'text-accent' : ''} />
              <span className="tabular-nums">{g.streak}</span>
            </span>
          ) : (
            <span className="text-[10px] text-text-muted truncate max-w-full">{g.sub}</span>
          )}
        </button>
        )
      })}
    </div>
  )
}

// ─── Main column foot: Tools ─────────────────────────────────────────────────

// Shortcuts into the app's tool dialogs. Cards keep a readable width and wrap
// onto more rows as tools are added, rather than stretching one across the page.
// The title sits beside the cards rather than above them: Tools is the last
// row of the bento, and a header line of its own pushed it past the window.
function ToolsTile({ children, span }: { children: React.ReactNode; span: string }): JSX.Element {
  return (
    <Tile title="Tools" icon={<Wrench size={15} />} span={span}>
      <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(220px,1fr))]">
        {children}
      </div>
    </Tile>
  )
}

// Its own component so Sync's progress re-renders this card, not Home.
function SyncToolCard(): JSX.Element {
  const phase = useCatalogSync((s) => s.phase)
  const have = useCatalogSync((s) => s.have)
  const target = useCatalogSync((s) => s.target)
  const failures = useCatalogSync((s) => s.failures)
  const working = phase === 'syncing' || phase === 'checking'
  const showProgress = phase !== 'off' && target > 0 && have < target
  return (
    <ShortcutCard
      icon={<RefreshCw size={18} className={`text-accent ${working ? 'motion-safe:animate-[spin_2.4s_linear_infinite]' : ''}`} />}
      title="Sync"
      subtitle={catalogSyncSummary({ phase, have, target, failures })}
      progress={showProgress ? have / target : null}
      wrap
      onClick={() => useCatalogSync.getState().setOpen(true)}
    />
  )
}

// Its own component so the party's member count re-renders this card, not Home.
function PartyToolCard(): JSX.Element {
  const party = usePartyStore((s) => s.party)
  const listening = party ? party.members.filter((m) => !m.away).length : 0
  return (
    <ShortcutCard
      icon={<Users size={18} className="text-accent" />}
      wrap
      title="Listening party"
      subtitle={party ? `In party ${formatPartyCode(party.code)} · ${listening} listening` : 'Listen together with friends, in sync'}
      onClick={() => openPartyDialog()}
    />
  )
}

export default function HomeView(): JSX.Element {
  const {
    account, likedTrackIds, radioFmIsLive, radioFmNowPlaying, setActiveView,
    showSection, recent, newsItems, games, playlistRow, albumRow, albumsPending,
    openTrack, openNewsItem, openRadioFm,
  } = useHomeData()
  const { playTrack, playNext } = useStorePick('playTrack', 'playNext')
  const canEdit = useCanEdit()
  const [ctxMenu, setCtxMenu] = useState<SongContextMenuState | null>(null)
  const [playlistMenu, setPlaylistMenu] = useState<PlaylistContextMenuState | null>(null)
  const [newsMenu, setNewsMenu] = useState<NewsMenuState | null>(null)
  const [sharingNews, setSharingNews] = useState<NewsItem | null>(null)
  const [mainRef, { width: mainWidth }] = useElementSize<HTMLDivElement>()

  const showRecent = showSection('recent') && recent.length > 0
  const showOnThisDay = showSection('onthisday')
  const showMixes = showSection('mixes')
  const showNews = showSection('news') && newsItems.length > 0
  const showPlaylists = showSection('playlists')
  const showAlbums = HOME_ALBUMS_SHOWN && showSection('albums') && (albumRow.length > 0 || albumsPending)
  const showRadio = showSection('radio')
  const showLiked = showSection('liked') && likedTrackIds.length > 0
  const showGrails = showSection('grails')
  const showSnippets = showSection('snippets')
  const showGames = showSection('games')
  const showChat = showSection('chat') && hasChatAccess(account)
  const showTools = showSection('tools')

  const mainShown = showRecent || showOnThisDay || showMixes || showPlaylists || showAlbums || showTools
  const sideShown = showChat || showNews || showRadio || showLiked || showGrails || showSnippets || showGames
  const mainSections = ([
    showRecent && 'recent',
    showOnThisDay && 'onthisday',
    showPlaylists && 'playlists',
    showAlbums && 'albums',
    showTools && 'tools',
  ] as const).filter((s): s is MainSection => !!s)
  const spans = bentoSpans(mainSections, mainWidth >= BENTO_MIN_WIDTH)
  // Mixes is one low row across the page, under the first pair of tiles.
  const mixesTile = showMixes && <HomeMixesTile key="mixes" span="col-span-12" />
  const mixesUnder = mainSections[Math.min(1, mainSections.length - 1)]

  return (
    <div className="flex-1 min-h-0 overflow-y-auto glass-scroll pb-player">
      <div className="h-full min-h-[600px] w-full px-6 py-5 flex flex-col gap-4">
        {/* Shared with the staff dashboards, so it stays put while the
            widgets swipe between them. */}
        <HomeHero on="home" />

        {/* ── Main: recently played, on this day, playlists, albums, tools as a bento ──
            ── Side rail: news, 999 FM, liked, games - compact, narrow ── */}
        {(mainShown || sideShown) && (
          <div className="flex-1 min-h-0 flex gap-7">
            {mainShown && (
              <div className={`flex-1 min-w-0 ${COLUMN_SCROLLER}`}>
              {/* A scroller clips its children's shadows at its edge, which drew a
                  hard seam where each gap between tiles met the column's side.
                  The padding gives the tiles' glass shadow room inside, and the
                  matching negative margin keeps the layout where it was. On md+
                  the column runs to the bottom of the window (COLUMN_SCROLLER):
                  ending it any higher cut its tiles off in a line beside the
                  player bar.
                  The grid sits inside the scroller, not on it: a grid of definite
                  height squeezes its auto rows to fit, and tiles then scroll inside. */}
              <div ref={mainRef} className="grid grid-cols-12 gap-4">
                {!mixesUnder && mixesTile}
                {showRecent && (
                  <RecentTile
                    tracks={recent}
                    onPlay={openTrack}
                    onContextMenu={(track, e) => setCtxMenu({ track, songId: userApi.trackIdToSongId(track.id), x: e.clientX, y: e.clientY })}
                    span={spans.recent ?? 'col-span-12'}
                  />
                )}
                {mixesUnder === 'recent' && mixesTile}
                {showOnThisDay && (
                  <OnThisDayTile
                    onContextMenu={(track, e) => setCtxMenu({ track, songId: userApi.trackIdToSongId(track.id), x: e.clientX, y: e.clientY })}
                    span={spans.onthisday ?? 'col-span-12'}
                  />
                )}
                {mixesUnder === 'onthisday' && mixesTile}
                {showPlaylists && (
                  <PlaylistsTile
                    playlists={playlistRow}
                    onAll={() => setActiveView('playlists')}
                    onContextMenu={(p, e) => { if (p.playlist) setPlaylistMenu({ playlist: p.playlist, x: e.clientX, y: e.clientY }) }}
                    span={spans.playlists ?? 'col-span-12'}
                  />
                )}
                {mixesUnder === 'playlists' && mixesTile}
                {showAlbums && (
                  <AlbumsTile
                    albums={albumRow}
                    onAll={() => setActiveView('albums')}
                    span={spans.albums ?? 'col-span-12'}
                  />
                )}
                {(mixesUnder === 'albums' || mixesUnder === 'tools') && mixesTile}
                {showTools && (
                  <ToolsTile span={spans.tools ?? 'col-span-12'}>
                    {IS_ELECTRON && <SyncToolCard />}
                    <PartyToolCard />
                    <ShortcutCard
                      icon={<MicVocal size={18} className="text-accent" />}
                      wrap
                      title="Synced lyrics"
                      subtitle="Time a song's lyrics by the line or the word"
                      onClick={() => useStore.getState().openLyricsGen()}
                    />
                    <ShortcutCard
                      icon={<AudioLines size={18} className="text-accent" />}
                      wrap
                      title="Identify song"
                      subtitle="Name a song from the mic, this PC or a file"
                      onClick={() => useStore.getState().setShowRecognition(true)}
                    />
                    <ShortcutCard
                      icon={<Upload size={18} className="text-accent" />}
                      wrap
                      title="Submit"
                      subtitle="Cover art, a remix or edit, or footage"
                      onClick={() => useStore.getState().openSubmitChooser()}
                    />
                    <ShortcutCard
                      icon={<Library size={18} className="text-accent" />}
                      wrap
                      title="Library tools"
                      subtitle="Import, back up or download it all"
                      onClick={() => useLibraryTools.getState().openTools('spotify')}
                    />
                  </ToolsTile>
                )}
              </div>
              </div>
            )}

            {sideShown && (
              // News takes the height the compact cards leave, but never less
              // than about three stories: with chat, 999 FM, Liked, Grails and
              // Games all on, "what's left" was nothing and News shrank to its
              // header. The rail scrolls instead, with the same shadow room as
              // the main column (so 300px wide plus 2 x 24px padding).
              <div className={`w-[348px] shrink-0 ${COLUMN_SCROLLER} flex flex-col gap-3`}>
                {showChat && <HomeChatCard variant="desktop" />}
                {showNews && (
                  <NewsTile
                    items={newsItems}
                    onOpen={openNewsItem}
                    onContextMenu={(item, e) => setNewsMenu({ item, x: e.clientX, y: e.clientY })}
                    onAll={() => setActiveView('news')}
                    span="flex-1 min-h-[252px]"
                  />
                )}
                {showRadio && (
                  <ShortcutCard
                    tone={radioFmIsLive ? 'live' : 'accent'}
                    icon={<Radio size={18} className={radioFmIsLive ? 'text-red-400 animate-pulse' : 'text-accent'} />}
                    title={
                      <>
                        999 FM
                        {radioFmIsLive && <span className="text-red-400 text-[10px] font-bold uppercase tracking-widest">Live</span>}
                      </>
                    }
                    subtitle={
                      radioFmIsLive && radioFmNowPlaying
                        ? `${radioFmNowPlaying.title} - ${radioFmNowPlaying.artist}`
                        : 'Juice WRLD radio, live 24/7'
                    }
                    onClick={openRadioFm}
                  />
                )}
                {showLiked && (
                  <ShortcutCard
                    icon={<Heart size={18} className="text-accent" fill="currentColor" />}
                    title="Liked songs"
                    subtitle={`${likedTrackIds.length} song${likedTrackIds.length === 1 ? '' : 's'}`}
                    onClick={() => setActiveView('liked')}
                  />
                )}
                {showGrails && <GrailsHomeCard />}
                {showSnippets && <SnippetsHomeCard />}
                {showGames && (
                  <GamesCard games={games} onOpen={(view) => setActiveView(view)} />
                )}
              </div>
            )}
          </div>
        )}

        {!mainShown && !sideShown && (
          <div className="flex-1 flex flex-col items-center justify-center text-center">
            <Music2 size={34} className="text-text-muted mb-3" />
            <p className="text-text-primary text-sm font-semibold mb-1">Nothing to show</p>
            <p className="text-text-muted text-xs max-w-xs leading-relaxed">
              Every Home section is switched off. Turn some back on in
              Settings → Appearance → Home screen.
            </p>
          </div>
        )}
      </div>

      {ctxMenu && (
        <SongContextMenu
          state={ctxMenu}
          onClose={() => setCtxMenu(null)}
          canEdit={canEdit}
          onInfo={() => ctxMenu.songId != null && useStore.getState().setInfoSongId(ctxMenu.songId)}
          onPlay={() => playTrack(ctxMenu.track)}
          onPlayNext={() => playNext(ctxMenu.track)}
        />
      )}
      {playlistMenu && (
        <PlaylistContextMenu state={playlistMenu} onClose={() => setPlaylistMenu(null)} />
      )}
      {newsMenu && (
        <NewsContextMenu
          state={newsMenu}
          onClose={() => setNewsMenu(null)}
          onOpen={() => openNewsItem(newsMenu.item)}
          onShare={hasChatAccess(account) ? () => setSharingNews(newsMenu.item) : undefined}
        />
      )}
      {sharingNews && <ShareNewsModal item={sharingNews} onClose={() => setSharingNews(null)} />}
    </div>
  )
}
