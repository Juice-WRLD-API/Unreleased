import { useEffect, useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react'
import {
  AudioLines, ChevronLeft, Disc3, Ellipsis, FolderOpen, ListEnd, ListPlus, Loader2, PencilLine, Play, Plus, Search, Trash2, Upload, UserRound, X,
} from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import { GlassSegmented, SegCount } from './GlassSegmented'
import { GLASS_SEARCH, GLASS_SEARCH_WRAP, glassPillButton } from './glassControls'
import ContextMenu, { type ContextMenuEntry } from './ContextMenu'
import { FallbackImg } from './ProgressiveCover'
import { openInFiles } from './SongContextMenu'
import { useVariableVirtualWindow } from '../hooks/useVirtualWindow'
import { useIsMobile } from '../hooks/useIsMobile'
import { loadAllSongs, smallCoverUrl } from '../lib/juicewrldApi'
import { formatDuration } from '../lib/format'
import { openSongPage } from '../lib/songPage'
import {
  communityEditWork, loadCommunityWorks, replaceCachedWork, workMatches, WORK_SOURCE_LABELS,
  type CommunityWork, type CommunityWorks, type WorkSource,
} from '../lib/communityWorks'
import { adminReverseCommunityEdit, type CommunityEdit } from '../lib/communityEditsApi'
import { isTrusted } from '../lib/userApi'
import { showAppToast } from '../lib/appToast'
import { errorMessage } from '../lib/format'
import CommunityEditEditDialog from './CommunityEditEditDialog'

// Discography → Community works (/community-works): session edits, the
// archive's remixes and edits, and approved fan uploads, each linked to its
// song where the title gives it away (lib/communityWorks.ts). The list is
// windowed: headers and rows are fixed heights, scaled with the app's text.

type Tab = 'all' | WorkSource
type Sort = 'sections' | 'newest' | 'az'

const SOURCE_BADGE: Record<WorkSource, string> = {
  session: 'bg-violet-500/15 text-violet-400',
  archive: 'bg-teal-500/15 text-teal-400',
  community: 'bg-orange-500/15 text-orange-400',
}

const FRESH_COUNT = 5

type Item = { type: 'header'; key: string; label: string; count: number } | { type: 'row'; key: string; work: CommunityWork; index: number }

function relativeDay(iso: string | null): string {
  if (!iso) return ''
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return ''
  const days = Math.floor((Date.now() - t) / 86_400_000)
  if (days < 1) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 30) return `${days} days ago`
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function WorkCover({ work, className }: { work: CommunityWork; className: string }): JSX.Element {
  const sources = [work.song?.imageUrl, smallCoverUrl(work.track.imageUrl)]
  return (
    <div className={`${className} relative overflow-hidden bg-[var(--fill)] flex items-center justify-center text-text-muted shrink-0`}>
      <AudioLines size={16} className="absolute" />
      {sources.some(Boolean) && <FallbackImg sources={sources} lazy className="relative w-full h-full object-cover" />}
    </div>
  )
}

function Badge({ work }: { work: CommunityWork }): JSX.Element {
  return <span className={`text-[11px] leading-none px-2 py-1 rounded-full whitespace-nowrap ${SOURCE_BADGE[work.source]}`}>{work.kind}</span>
}

function subtitleOf(work: CommunityWork): string {
  const parts: string[] = []
  if (work.song) parts.push(`From ${work.song.name}`)
  if (work.maker) parts.push(`by ${work.maker.name}`)
  if (work.source === 'community') {
    const when = relativeDay(work.addedAt)
    if (when) parts.push(when)
  } else if (work.source === 'session') {
    parts.push(`${work.group} sessions`)
  }
  return parts.join(' · ') || WORK_SOURCE_LABELS[work.source]
}

function FreshCard({ work, onPlay, onMenu }: { work: CommunityWork; onPlay: () => void; onMenu: (e: ReactMouseEvent) => void }): JSX.Element {
  return (
    <div
      className="glass-pane relative rounded-2xl p-2.5 group cursor-pointer"
      onClick={onPlay}
      onContextMenu={onMenu}
    >
      <div className="relative">
        <WorkCover work={work} className="w-full aspect-square rounded-xl" />
        <span className="absolute right-2 bottom-2 w-9 h-9 rounded-full bg-accent text-white flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-[opacity,transform] duration-300 [transition-timing-function:cubic-bezier(0.4,0,0.2,1)]">
          <Play size={16} fill="currentColor" className="ml-0.5" />
        </span>
      </div>
      <p className="text-text-primary text-sm font-medium truncate mt-2">{work.title}</p>
      <p className="text-text-muted text-xs truncate mb-2">{work.maker ? `by ${work.maker.name}` : work.song?.name ?? ''}</p>
      <Badge work={work} />
    </div>
  )
}

function SubmitCard(): JSX.Element {
  return (
    <button
      onClick={() => useStore.getState().openCommunityEditSubmit()}
      className="rounded-2xl border border-dashed border-[var(--fill-strong)] p-2.5 flex flex-col items-center justify-center text-center gap-1.5 min-h-[10rem] text-text-muted hover:text-text-primary hover:bg-[var(--fill)] transition-colors"
    >
      <Plus size={22} />
      <span className="text-sm font-medium text-text-primary">Made one?</span>
      <span className="text-xs">Send it in for review</span>
    </button>
  )
}

export default function CommunityWorksView(): JSX.Element {
  // Phones stack the submit button under the title and shorten the tabs.
  const mobile = useIsMobile()
  const { setActiveView, previousView, appTextScale, playTrack, playNext, addToQueue, openPublicProfile } = useStorePick(
    'setActiveView', 'previousView', 'appTextScale', 'playTrack', 'playNext', 'addToQueue', 'openPublicProfile',
  )
  const currentId = useStore((s) => s.currentTrack?.id)
  const trusted = useStore((s) => isTrusted(s.account))
  const [editing, setEditing] = useState<CommunityWork | null>(null)
  const [data, setData] = useState<CommunityWorks | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [tab, setTab] = useState<Tab>('all')
  const [sort, setSort] = useState<Sort>('sections')
  const [query, setQuery] = useState('')
  const [q, setQ] = useState('')
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null)
  const [listEl, setListEl] = useState<HTMLDivElement | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; work: CommunityWork; list: CommunityWork[] } | null>(null)
  const backView = previousView && previousView !== 'community-works' ? previousView : 'home'

  useEffect(() => {
    let live = true
    setError('')
    loadCommunityWorks(attempt > 0)
      .then((d) => { if (live) setData(d) })
      .catch((err) => { if (live) setError(err instanceof Error ? err.message : String(err)) })
    return () => { live = false }
  }, [attempt])
  useEffect(() => {
    const t = setTimeout(() => setQ(query.trim()), 200)
    return () => clearTimeout(t)
  }, [query])

  const counts = useMemo(() => {
    const c: Record<Tab, number> = { all: 0, session: 0, archive: 0, community: 0 }
    for (const w of data?.works ?? []) { c.all++; c[w.source]++ }
    return c
  }, [data])

  const fresh = useMemo(() => (data?.works ?? [])
    .filter((w) => w.source === 'community')
    .sort((a, b) => (b.addedAt ?? '').localeCompare(a.addedAt ?? ''))
    .slice(0, FRESH_COUNT), [data])
  const showFresh = !q && (tab === 'all' || tab === 'community') && !!data

  const visible = useMemo(() => {
    const list = (data?.works ?? []).filter((w) => (tab === 'all' || w.source === tab) && workMatches(w, q))
    const byTitle = (a: CommunityWork, b: CommunityWork): number => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' })
    if (sort === 'az') return list.sort(byTitle)
    if (sort === 'newest') return list.sort((a, b) => (b.addedAt ?? '').localeCompare(a.addedAt ?? '') || byTitle(a, b))
    const sourceOrder: Record<WorkSource, number> = { community: 0, session: 1, archive: 2 }
    return list.sort((a, b) => sourceOrder[a.source] - sourceOrder[b.source] || a.groupOrder - b.groupOrder || a.group.localeCompare(b.group) || byTitle(a, b))
  }, [data, tab, q, sort])

  const items = useMemo((): Item[] => {
    if (sort !== 'sections') return visible.map((work, index) => ({ type: 'row', key: work.id, work, index }))
    const out: Item[] = []
    const sizes = new Map<string, number>()
    for (const w of visible) sizes.set(`${w.source}:${w.group}`, (sizes.get(`${w.source}:${w.group}`) ?? 0) + 1)
    let last = ''
    visible.forEach((work, index) => {
      const g = `${work.source}:${work.group}`
      if (g !== last) {
        last = g
        out.push({ type: 'header', key: `h:${g}`, label: work.group, count: sizes.get(g) ?? 0 })
      }
      out.push({ type: 'row', key: work.id, work, index })
    })
    return out
  }, [visible, sort])

  const rowH = Math.round(56 * appTextScale)
  const headerH = Math.round(52 * appTextScale)
  const offsets = useMemo(() => {
    const o = [0]
    for (const it of items) o.push(o[o.length - 1] + (it.type === 'header' ? headerH : rowH))
    return o
  }, [items, rowH, headerH])
  const total = offsets[offsets.length - 1]
  const { start, end } = useVariableVirtualWindow(scrollEl, listEl, offsets, total)

  const playIn = (work: CommunityWork, list: CommunityWork[]): void => {
    playTrack(work.track, list.map((w) => w.track))
  }
  const openMenu = (e: ReactMouseEvent, work: CommunityWork, list: CommunityWork[]): void => {
    e.preventDefault()
    e.stopPropagation()
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const fromButton = e.type === 'click'
    setMenu({ x: fromButton ? r.right : e.clientX, y: fromButton ? r.bottom : e.clientY, work, list })
  }
  // Trusted accounts change or take down fan uploads from here (backend docs/23).
  const saved = async (work: CommunityWork, updated: CommunityEdit): Promise<void> => {
    showAppToast(`Saved “${updated.title}”`, { tone: 'info' })
    // The song list is kept for a few minutes, so this is normally instant; it gives the new song's cover.
    const songs = await loadAllSongs().catch(() => [])
    const next = communityEditWork(updated, new Map(songs.map((x) => [x.id, x])))
    setData((d) => (d ? replaceCachedWork(d, work.id, next) : d))
  }
  const takeDown = async (work: CommunityWork): Promise<void> => {
    const edit = work.edit
    if (!edit) return
    if (!confirm(`Take down “${work.title}”? It leaves Community works and is taken out of Files (Community channel). You can find it again in Admin → Remixes & edits.`)) return
    try {
      await adminReverseCommunityEdit(edit.id)
      setData((d) => (d ? replaceCachedWork(d, work.id, null) : d))
      showAppToast(`Took down “${work.title}”`, { tone: 'info' })
    } catch (e) {
      showAppToast(errorMessage(e, "Couldn't take it down"))
    }
  }
  const menuItems = (work: CommunityWork, list: CommunityWork[]): ContextMenuEntry[] => [
    { label: 'Play', icon: Play, onSelect: () => playIn(work, list) },
    { label: 'Play next', icon: ListPlus, onSelect: () => playNext(work.track) },
    { label: 'Add to queue', icon: ListEnd, onSelect: () => addToQueue(work.track) },
    work.song && { label: `Song page: ${work.song.name}`, icon: Disc3, separatorBefore: true, onSelect: () => openSongPage(work.song!.id) },
    work.maker && { label: `${work.maker.name}'s profile`, icon: UserRound, separatorBefore: !work.song, onSelect: () => openPublicProfile(work.maker!.id) },
    work.file && {
      label: 'Show in Files', icon: FolderOpen, separatorBefore: !work.song && !work.maker,
      onSelect: () => openInFiles({ folder: work.file!.path.slice(0, Math.max(0, work.file!.path.lastIndexOf('/'))), channel: work.file!.channel }),
    },
    trusted && work.edit && { label: 'Edit…', icon: PencilLine, separatorBefore: true, onSelect: () => setEditing(work) },
    trusted && work.edit && { label: 'Take down', icon: Trash2, danger: true, onSelect: () => void takeDown(work) },
  ].filter(Boolean) as ContextMenuEntry[]

  const empty = q ? 'Nothing matches that search.' : tab === 'community' ? 'No fan uploads yet. Be the first.' : 'Nothing here yet.'

  return (
    <div ref={setScrollEl} className="flex-1 min-h-0 overflow-y-auto pb-player">
      <div
        className="w-full max-w-6xl mx-auto px-4 md:px-6 pt-6 pb-12"
      >
        <div className={mobile ? 'flex flex-col items-start gap-3 mb-4' : 'flex items-start justify-between gap-4 mb-4'}>
          <div className="min-w-0">
            <div className="flex items-center gap-3 mb-1">
              <button
                onClick={() => setActiveView(backView)}
                title="Back"
                aria-label="Back"
                className="p-1 -ml-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-overlay transition-colors shrink-0"
              >
                <ChevronLeft size={18} />
              </button>
              <AudioLines size={20} className="text-text-secondary shrink-0" />
              <h1 className="text-text-primary text-xl font-bold">Community works</h1>
            </div>
            <p className="text-text-muted text-sm">Session edits, remixes and edits, from the archive and from fans. Each one links to the song it comes from.</p>
          </div>
          <button onClick={() => useStore.getState().openCommunityEditSubmit()} className={`${glassPillButton(true)} shrink-0 gap-1.5`}>
            <Upload size={14} />
            Submit your edit
          </button>
        </div>

        <GlassSegmented<Tab>
          className={mobile ? 'mb-4 w-full' : 'mb-4'}
          ariaLabel="Which works"
          value={tab}
          onChange={(v) => { setTab(v); scrollEl?.scrollTo({ top: 0 }) }}
          options={[
            { value: 'all', label: <SegCount label="All" count={counts.all} /> },
            { value: 'session', label: <SegCount label={mobile ? 'Sessions' : 'Session edits'} count={counts.session} /> },
            { value: 'archive', label: <SegCount label={mobile ? 'Archive' : 'Remixes and edits'} count={counts.archive} /> },
            { value: 'community', label: <SegCount label={mobile ? 'Fans' : 'Community-made'} count={counts.community} /> },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2 mb-5">
          <div className={`${GLASS_SEARCH_WRAP} flex-1 min-w-[12rem]`}>
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search titles, songs or makers"
              aria-label="Search"
              className={`${GLASS_SEARCH} pl-9 pr-9`}
            />
            {query && (
              <button onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-text-muted hover:text-text-primary">
                <X size={14} />
              </button>
            )}
          </div>
          <GlassSegmented<Sort>
            ariaLabel="Sort"
            value={sort}
            onChange={setSort}
            options={[{ value: 'sections', label: 'By era' }, { value: 'newest', label: 'Newest' }, { value: 'az', label: 'A to Z' }]}
          />
        </div>

        {data && data.failed.length > 0 && (
          <p className="text-text-muted text-xs mb-4">
            Couldn't load {data.failed.map((s) => WORK_SOURCE_LABELS[s].toLowerCase()).join(' or ')} this time.{' '}
            <button onClick={() => setAttempt((a) => a + 1)} className="underline hover:text-text-primary">Try again</button>
          </p>
        )}

        {showFresh && (
          <section className="mb-7">
            <div className="flex items-baseline justify-between mb-2.5">
              <h2 className="text-text-primary text-base font-semibold">Fresh from the community</h2>
              <span className="text-text-muted text-xs">Approved fan uploads</span>
            </div>
            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(10rem, 1fr))' }}>
              {fresh.map((w) => (
                <FreshCard key={w.id} work={w} onPlay={() => playIn(w, fresh)} onMenu={(e) => openMenu(e, w, fresh)} />
              ))}
              <SubmitCard />
            </div>
          </section>
        )}

        {error && !data ? (
          <div className="text-center py-16">
            <p className="text-text-muted text-sm mb-3">Couldn't load community works: {error}</p>
            <button onClick={() => setAttempt((a) => a + 1)} className={glassPillButton(false)}>Try again</button>
          </div>
        ) : !data ? (
          <div className="flex items-center gap-2 text-text-muted h-40 justify-center"><Loader2 size={18} className="animate-spin" /><span className="text-sm">Loading…</span></div>
        ) : items.length === 0 ? (
          <p className="text-text-muted text-sm py-10 text-center">{empty}</p>
        ) : (
          <>
            {sort !== 'sections' && <p className="text-text-muted text-xs mb-2">{visible.length.toLocaleString()} {visible.length === 1 ? 'work' : 'works'}</p>}
            {/* -mx-2: rows and headers keep px-2 so the playing/hover fill has room,
                and the bleed puts their content on the page's edge like everything above. */}
            <div ref={setListEl} className="relative -mx-2" style={{ height: total }}>
              {items.slice(start, end).map((it, i) => {
                const idx = start + i
                const top = offsets[idx]
                if (it.type === 'header') {
                  return (
                    <div key={it.key} className="absolute left-0 right-0 flex items-end justify-between px-2 pb-2" style={{ top, height: headerH }}>
                      <h2 className="text-text-primary text-base font-semibold truncate">{it.label}</h2>
                      <span className="text-text-muted text-xs shrink-0">{it.count.toLocaleString()} {it.count === 1 ? 'work' : 'works'}</span>
                    </div>
                  )
                }
                const w = it.work
                const playing = w.id === currentId
                return (
                  <div
                    key={it.key}
                    role="button"
                    tabIndex={0}
                    onClick={() => playIn(w, visible)}
                    onKeyDown={(e) => { if (e.key === 'Enter') playIn(w, visible) }}
                    onContextMenu={(e) => openMenu(e, w, visible)}
                    className={`absolute left-0 right-0 grid items-center gap-3 px-2 rounded-xl cursor-pointer group transition-colors hover:bg-[var(--fill)] ${playing ? 'bg-[var(--fill)]' : ''}`}
                    style={{ top, height: rowH, gridTemplateColumns: '2.5rem minmax(0,1fr) auto 3rem 2rem' }}
                  >
                    <div className="relative">
                      <WorkCover work={w} className="w-10 h-10 rounded-md" />
                      <span className={`absolute inset-0 rounded-md bg-black/45 flex items-center justify-center text-white transition-opacity ${playing ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                        {playing ? <AudioLines size={16} /> : <Play size={14} fill="currentColor" />}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <p className={`text-sm truncate ${playing ? 'text-accent' : 'text-text-primary'}`}>{w.title}</p>
                      <p className="text-xs text-text-muted truncate">
                        {w.song ? (
                          <>
                            From{' '}
                            <button
                              onClick={(e) => { e.stopPropagation(); openSongPage(w.song!.id) }}
                              className="hover:text-text-primary hover:underline"
                            >
                              {w.song.name}
                            </button>
                            {subtitleOf(w).replace(`From ${w.song.name}`, '')}
                          </>
                        ) : subtitleOf(w)}
                      </p>
                    </div>
                    <Badge work={w} />
                    <span className="text-xs text-text-muted tabular-nums text-right">{w.duration ? formatDuration(w.duration) : ''}</span>
                    <button
                      onClick={(e) => openMenu(e, w, visible)}
                      aria-label="More"
                      className="p-1.5 rounded-lg text-text-muted hover:text-text-primary opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                    >
                      <Ellipsis size={16} />
                    </button>
                  </div>
                )
              })}
            </div>
          </>
        )}
      </div>

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          title={menu.work.title}
          subtitle={`${menu.work.kind}${menu.work.maker ? ` · by ${menu.work.maker.name}` : ''}`}
          onClose={() => setMenu(null)}
          items={menuItems(menu.work, menu.list)}
        />
      )}
      {editing?.edit && (
        <CommunityEditEditDialog
          edit={editing.edit}
          onClose={() => setEditing(null)}
          onSaved={(updated) => void saved(editing, updated)}
        />
      )}
    </div>
  )
}
