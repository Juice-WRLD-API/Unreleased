import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { CornerDownLeft, ListPlus, Loader2, Music2, Play, Search } from 'lucide-react'
import { MotionOverlay } from './MotionOverlay'
import { FallbackImg } from './ProgressiveCover'
import { PersonAvatar } from './discoveryShared'
import { useBackToClose } from '../hooks/useBackToClose'
import { useStore } from '../store/useStore'
import { useQuickOpen } from '../store/quickOpenStore'
import { CATEGORY_LABELS, loadAllSongs, playlistCoverUrl, smallCoverUrl, songToTrack, type JWApiSong } from '../lib/juicewrldApi'
import { albumCoverUrl, defaultAlbums, fetchAlbums, indexSongsByPath, type Album } from '../lib/albumsApi'
import { getPeople, type PersonSummary } from '../lib/discoveryApi'
import { fold, rank, scoreText } from '../lib/quickSearch'
import { openQuickRef, quickCommands, quickEras, quickPages, quickRecent, quickSearches, quickSettings, rememberQuick, type QuickItem } from '../lib/quickOpen'
import { loadEraFullNames } from '../lib/eras'
import { showAppToast } from '../lib/appToast'

// Quick open: one box that finds a song, album, playlist, person, page, setting
// or command and goes there. Ctrl+K from anywhere, typing included. What it
// lists and how each row opens is lib/quickOpen; the matching is lib/quickSearch.

interface Row extends QuickItem { song?: JWApiSong; person?: PersonSummary }
interface Section { title: string; rows: Row[]; score: number }

const PER_SECTION = { songs: 7, albums: 3, eras: 3, searches: 3, playlists: 4, people: 3, pages: 4, commands: 4, settings: 4 }
// Between songs that match equally well, the finished ones first.
const CATEGORY_RANK: Record<string, number> = { released: 0, unreleased: 1, unsurfaced: 2, recording_session: 3 }

// Folding 2,800 names on every keystroke is what would make typing drag.
const foldedNames = new WeakMap<JWApiSong, string[]>()
const namesOf = (song: JWApiSong): string[] => {
  let names = foldedNames.get(song)
  if (!names) {
    names = [...new Set([song.name, ...(song.track_titles ?? [])].map(fold))].filter(Boolean)
    foldedNames.set(song, names)
  }
  return names
}

const songSub = (song: JWApiSong): string =>
  [CATEGORY_LABELS[song.category] ?? song.category, song.era?.name, song.length].filter(Boolean).join(' · ')

export default function QuickOpen(): JSX.Element {
  const hide = useQuickOpen((s) => s.hide)
  useBackToClose(hide)
  const [query, setQuery] = useState(() => useQuickOpen.getState().query)
  const [active, setActive] = useState(0)
  const [songs, setSongs] = useState<JWApiSong[] | null>(null)
  const [albums, setAlbums] = useState<Album[]>([])
  const [eras, setEras] = useState<QuickItem[]>(quickEras)
  const [people, setPeople] = useState<{ q: string; rows: PersonSummary[] }>({ q: '', rows: [] })
  const account = useStore((s) => s.account)
  const developerMode = useStore((s) => s.developerMode)
  const songPrefs = useStore((s) => s.songPrefs)
  const playlists = useStore((s) => s.playlists)
  const localPlaylists = useStore((s) => s.localPlaylists)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  // Closing without going anywhere hands the keyboard back to where it was.
  const cameFrom = useRef<Element | null>(null)

  useEffect(() => {
    cameFrom.current ??= document.activeElement
    inputRef.current?.focus()
    inputRef.current?.select()
    let live = true
    loadAllSongs().then((s) => { if (live) setSongs(s) }).catch(() => { if (live) setSongs([]) })
    loadEraFullNames().catch(() => { /* whatever loaded is listed */ }).then(() => { if (live) setEras(quickEras()) })
    fetchAlbums().then((a) => { if (live) setAlbums(defaultAlbums(a)) }).catch(() => { /* the rest still works */ })
    return () => { live = false }
  }, [])

  // The terminal can hand over a new search while the box is already up.
  useEffect(() => useQuickOpen.subscribe((s, before) => { if (s.query !== before.query) setQuery(s.query) }), [])

  const typed = query.trim()
  useEffect(() => {
    if (typed.length < 2) return
    const stop = new AbortController()
    const t = window.setTimeout(() => {
      getPeople({ q: typed, pageSize: PER_SECTION.people, signal: stop.signal })
        .then((page) => setPeople({ q: typed, rows: page.results.slice(0, PER_SECTION.people) }))
        .catch(() => { /* offline or replaced by the next letter */ })
    }, 220)
    return () => { window.clearTimeout(t); stop.abort() }
  }, [typed])

  const fixed = useMemo(() => ({
    pages: quickPages(account), settings: quickSettings(developerMode), commands: quickCommands(), searches: quickSearches(),
  }), [account, developerMode])
  // Names the listener gave songs themselves: they are found by those too.
  const ownNames = useMemo(() => {
    const out = new Map<number, string>()
    for (const [id, p] of Object.entries(songPrefs)) if (p?.name) out.set(Number(id), fold(p.name))
    return out
  }, [songPrefs])

  const sections = useMemo<Section[]>(() => {
    if (!typed) {
      const known = new Map([...fixed.pages, ...fixed.commands, ...fixed.settings, ...fixed.searches].map((r) => [r.ref, r]))
      const recent = quickRecent()
        // A page or command that went away (signed out, a switched off feature) drops out.
        .filter((r) => !/^(view|do|open|theme|setting|search):/.test(r.ref) || known.has(r.ref))
        .map((r): Row => known.get(r.ref) ?? { ...r, names: [] })
        .slice(0, 5)
      const shown = new Set(recent.map((r) => r.ref))
      return [
        { title: 'Recent', rows: recent, score: 1 },
        { title: 'Go to', rows: fixed.pages.filter((p) => !shown.has(p.ref)).slice(0, 8), score: 0 },
      ].filter((s) => s.rows.length)
    }
    const byPath = songs ? indexSongsByPath(songs) : new Map<string, JWApiSong>()
    const q = fold(typed)
    const section = <T,>(slips: boolean, title: string, items: readonly T[], names: (t: T) => readonly string[], limit: number, row: (t: T) => Row, prefer?: (t: T) => number): Section => {
      const found = rank(items, typed, names, limit, { prefer, slips })
      return { title, rows: found.map((f) => row(f.item)), score: found[0]?.score ?? 0 }
    }
    const search = (slips: boolean): Section[] => [
      section(slips, 'Songs', songs ?? [], (s) => { const own = ownNames.get(s.id); return own ? [own, ...namesOf(s)] : namesOf(s) }, PER_SECTION.songs, (song) => {
        const track = songToTrack(song)
        return { ref: `song:${song.id}`, title: track.title, sub: songSub(song), image: track.imageUrl, names: [], song }
      }, (s) => (CATEGORY_RANK[s.category] ?? 4) * 2 + (s.path ? 0 : 1)),
      section(slips, 'Albums', albums, (a) => [fold(a.title)], PER_SECTION.albums, (a) => ({
        ref: `album:${a.id}`, title: a.title, sub: a.type || 'Album', image: albumCoverUrl(a, byPath, songPrefs), names: [],
      })),
      section(slips, 'Eras', eras, (e) => e.names, PER_SECTION.eras, (e) => e),
      section(slips, 'Saved searches', fixed.searches, (s) => s.names, PER_SECTION.searches, (s) => s),
      section(slips, 'Playlists', [
        ...playlists.map((p): Row => ({ ref: `playlist:${p.id}`, title: p.name, sub: `${p.track_count} ${p.track_count === 1 ? 'song' : 'songs'}`, image: playlistCoverUrl(p), names: [fold(p.name)] })),
        ...localPlaylists.map((p): Row => ({ ref: `local:${p.id}`, title: p.name, sub: 'On this device', image: p.coverImage ?? undefined, names: [fold(p.name)] })),
      ], (p) => p.names, PER_SECTION.playlists, (p) => p),
      // The server did the matching; these are only put in their place among the rest.
      people.q === typed && people.rows.length
        ? {
            title: 'People',
            rows: people.rows.map((p): Row => ({ ref: `person:${p.slug}`, title: p.name, sub: `${p.song_count} ${p.song_count === 1 ? 'song' : 'songs'}`, names: [], person: p })),
            score: Math.max(25, ...people.rows.map((p) => Math.max(...[p.name, ...p.aliases].map((n) => scoreText(fold(n), q))))),
          }
        : { title: 'People', rows: [], score: 0 },
      section(slips, 'Pages', fixed.pages, (p) => p.names, PER_SECTION.pages, (p) => p),
      section(slips, 'Commands', fixed.commands, (p) => p.names, PER_SECTION.commands, (p) => p),
      section(slips, 'Settings', fixed.settings, (p) => p.names, PER_SECTION.settings, (p) => p),
    ]
    const found = search(false).filter((s) => s.rows.length)
    // Nothing as typed: allow a slip. Not before the songs are in, or a page
    // that only looks like the word flashes up first.
    const all = found.length || !songs ? found : search(true).filter((s) => s.rows.length)
    // The section holding the best match leads; the order above settles ties.
    return all.sort((a, b) => b.score - a.score)
  }, [typed, songs, albums, eras, playlists, localPlaylists, people, fixed, ownNames, songPrefs])

  const rows = useMemo(() => sections.flatMap((s) => s.rows), [sections])
  const at = Math.min(active, Math.max(0, rows.length - 1))
  const current = rows[at]
  useEffect(() => { setActive(0); listRef.current?.scrollTo({ top: 0 }) }, [typed])
  useEffect(() => {
    listRef.current?.querySelector(`[data-row="${at}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [at, rows])

  const close = (): void => {
    hide()
    if (cameFrom.current instanceof HTMLElement && cameFrom.current.isConnected) cameFrom.current.focus({ preventScroll: true })
  }
  const go = (row: Row): void => {
    hide()
    rememberQuick(row)
    // Once the box is gone: some commands move the focus or open a dialog.
    window.setTimeout(() => { if (!openQuickRef(row.ref)) showAppToast(`"${row.title}" isn't there any more`, { tone: 'info' }) }, 0)
  }
  const play = (row: Row): void => {
    if (!row.song) return
    if (!row.song.path) { showAppToast(`No audio for "${row.title}"`, { tone: 'info' }); return }
    hide()
    rememberQuick(row)
    const track = songToTrack(row.song)
    useStore.getState().playTrack(track, [track])
  }
  const queue = (row: Row): void => {
    if (!row.song) return
    if (!row.song.path) { showAppToast(`No audio for "${row.title}"`, { tone: 'info' }); return }
    // Stays open, to queue several in one go.
    useStore.getState().addToQueue(songToTrack(row.song))
    showAppToast(`Queued "${row.title}"`, { tone: 'info' })
  }

  const onKeyDown = (e: KeyboardEvent): void => {
    // The page's own shortcuts wait while this is up, Escape above all.
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return }
    if (e.nativeEvent.isComposing) return
    const step = (by: number): void => { e.preventDefault(); if (rows.length) setActive((at + by + rows.length) % rows.length) }
    if (e.key === 'ArrowDown') step(1)
    else if (e.key === 'ArrowUp') step(-1)
    else if (e.key === 'PageDown') { e.preventDefault(); setActive(Math.min(rows.length - 1, at + 6)) }
    else if (e.key === 'PageUp') { e.preventDefault(); setActive(Math.max(0, at - 6)) }
    else if (e.key === 'Enter' && current) {
      e.preventDefault()
      if (current.song && e.shiftKey) play(current)
      else if (current.song && (e.ctrlKey || e.metaKey)) queue(current)
      else go(current)
    }
  }

  let index = -1
  return (
    <MotionOverlay
      className="fixed inset-0 z-[178] flex items-start justify-center px-4 pt-[12vh]"
      onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}
      onKeyDown={onKeyDown}
    >
      <div className="absolute inset-0 bg-black/30 pointer-events-none" aria-hidden="true" />
      <div
        role="dialog" aria-label="Quick open" aria-modal="true"
        className="relative modal-glass w-full max-w-[620px] rounded-2xl border border-[var(--border)] shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="flex items-center gap-3 px-4 h-[52px] shrink-0 border-b border-[var(--border)]">
          <Search size={17} className="text-text-muted shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a song, page, playlist or setting"
            role="combobox" aria-expanded="true" aria-controls="quick-open-list" aria-autocomplete="list"
            aria-activedescendant={current ? `quick-open-${at}` : undefined}
            aria-label="Find a song, page, playlist or setting"
            autoComplete="off" spellCheck={false}
            className="flex-1 min-w-0 bg-transparent text-text-primary text-[15px] placeholder:text-text-muted focus:outline-none"
          />
          {!!typed && songs == null && <Loader2 size={15} className="animate-spin text-text-muted shrink-0" aria-label="Loading songs" />}
        </div>
        <div ref={listRef} id="quick-open-list" role="listbox" aria-label="Results" className="overflow-y-auto overscroll-contain max-h-[min(56vh,470px)] px-2 py-2">
          {sections.map((s) => (
            <div key={s.title} role="group" aria-label={s.title} className="mb-1.5 last:mb-0">
              <p className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-text-muted">{s.title}</p>
              {s.rows.map((r) => {
                index += 1
                const i = index
                return (
                  <ResultRow
                    key={r.ref} row={r} index={i} active={i === at}
                    onPoint={() => { if (i !== at) setActive(i) }}
                    onOpen={(e) => { if (r.song && e.shiftKey) play(r); else if (r.song && (e.ctrlKey || e.metaKey)) queue(r); else go(r) }}
                    onPlay={r.song?.path ? () => play(r) : undefined}
                    onQueue={r.song?.path ? () => queue(r) : undefined}
                  />
                )
              })}
            </div>
          ))}
          {!rows.length && (
            <p className="px-3 py-8 text-center text-text-muted text-sm">
              {songs == null ? 'Loading songs…' : `Nothing found for "${typed}"`}
            </p>
          )}
        </div>
        <div className="flex items-center gap-4 px-4 h-9 shrink-0 border-t border-[var(--border)] text-text-muted text-[11px]">
          <Hint keys={['↵']}>{current?.song ? 'Song page' : 'Open'}</Hint>
          {current?.song?.path && <Hint keys={['Shift', '↵']}>Play</Hint>}
          {current?.song?.path && <Hint keys={['Ctrl', '↵']}>Add to queue</Hint>}
          <span className="ml-auto"><Hint keys={['Esc']}>Close</Hint></span>
        </div>
      </div>
    </MotionOverlay>
  )
}

function Keys({ keys }: { keys: string[] }): JSX.Element {
  return (
    <span className="flex items-center gap-1 shrink-0">
      {keys.map((k) => (
        <kbd key={k} className="min-w-[18px] h-[18px] px-1 inline-flex items-center justify-center rounded-[5px] bg-[var(--fill)] text-text-muted text-[10px] font-sans leading-none">{k}</kbd>
      ))}
    </span>
  )
}

function Hint({ keys, children }: { keys: string[]; children: ReactNode }): JSX.Element {
  return <span className="flex items-center gap-1.5"><Keys keys={keys} />{children}</span>
}

function ResultRow({ row, index, active, onPoint, onOpen, onPlay, onQueue }: {
  row: Row
  index: number
  active: boolean
  onPoint: () => void
  onOpen: (e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => void
  onPlay?: () => void
  onQueue?: () => void
}): JSX.Element {
  const isPerson = row.ref.startsWith('person:')
  return (
    <div
      id={`quick-open-${index}`} data-row={index} role="option" aria-selected={active}
      // Moving, not entering: a list scrolled by the arrow keys slides under a
      // resting pointer, which must not take the pick.
      onMouseMove={onPoint}
      // Keeps the text box focused.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onOpen}
      className={`flex items-center gap-3 px-2.5 h-[46px] rounded-xl cursor-pointer ${active ? 'bg-[var(--fill-strong)]' : ''}`}
    >
      {isPerson
        ? <PersonAvatar name={row.title} image={row.person?.image_path} size={34} />
        : (
          <span className={`w-[34px] h-[34px] rounded-lg overflow-hidden shrink-0 flex items-center justify-center bg-[var(--fill)] ${active ? 'text-text-primary' : 'text-text-muted'}`}>
            {row.image
              ? <FallbackImg sources={[smallCoverUrl(row.image), row.image]} className="w-full h-full object-cover" stallMs={6000} />
              : row.icon ?? <Music2 size={16} />}
          </span>
        )}
      <span className="flex-1 min-w-0">
        <span className="block truncate text-text-primary text-[13px] leading-tight">{row.title}</span>
        {row.sub && <span className="block truncate text-text-muted text-[11px] leading-tight mt-0.5">{row.sub}</span>}
      </span>
      {active && onPlay && <RowButton label={`Play ${row.title}`} onClick={onPlay}><Play size={13} fill="currentColor" /></RowButton>}
      {active && onQueue && <RowButton label={`Add ${row.title} to the queue`} onClick={onQueue}><ListPlus size={15} /></RowButton>}
      {row.keys && <Keys keys={row.keys} />}
      {active && !row.song && !row.keys && <CornerDownLeft size={13} className="text-text-muted shrink-0" aria-hidden="true" />}
    </div>
  )
}

function RowButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }): JSX.Element {
  return (
    <button
      type="button" tabIndex={-1} aria-label={label} title={label}
      onClick={(e) => { e.stopPropagation(); onClick() }}
      className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-text-primary hover:bg-[var(--fill-strong)] transition-colors"
    >
      {children}
    </button>
  )
}
