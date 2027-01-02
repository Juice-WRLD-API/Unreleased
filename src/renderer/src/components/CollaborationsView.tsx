import { useEffect, useMemo, useState } from 'react'
import { SkeletonCards } from './Skeletons'
import { lastThenFresh } from '../lib/apiClient'
import { Handshake, Play, RefreshCw, Search, X } from 'lucide-react'
import { useStore } from '../store/useStore'
import { useIsMobile } from '../hooks/useIsMobile'
import { Segmented } from './mobile/Segmented'
import { errorMessage } from '../lib/format'
import { getCollaborations, type Collaboration } from '../lib/discoveryApi'
import { openPerson } from '../lib/peopleNav'
import { GlassSegmented } from './GlassSegmented'
import { GLASS_SEARCH, GLASS_SEARCH_WRAP, glassPillButton } from './glassControls'
import { LoadMoreSentinel } from './LoadMoreSentinel'
import { compact, DiscoveryPage, EmptyNote, PersonAvatar, playSongIds, plural } from './discoveryShared'
import { useKept, useOnChange } from '../hooks/useKept'

// Every artist billed with Juice (the songs' credited_artists), ranked by songs
// together, from /collaborations/ (docs/36-discovery.md). Each opens the
// artist's person page. The list is small (about a hundred), so it loads once
// and filters here.

type Sort = 'songs' | 'released' | 'plays'
const SORTS: { value: Sort; label: string }[] = [
  { value: 'songs', label: 'Songs' },
  { value: 'released', label: 'Released' },
  { value: 'plays', label: 'Plays' },
]
const STEP = 60

function TopSongs({ c }: { c: Collaboration }): JSX.Element {
  return (
    <span className="min-w-0 flex flex-wrap gap-x-2 gap-y-0.5 text-xs pl-4">
      {c.top_songs.map((s, i) => (
        <span key={s.id} className="min-w-0 inline-flex">
          <span
            role="button"
            tabIndex={0}
            onClick={(e) => { e.stopPropagation(); useStore.getState().setInfoSongId(s.id) }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); useStore.getState().setInfoSongId(s.id) } }}
            className="truncate text-text-secondary hover:text-text-primary hover:underline"
            title="Song info"
          >
            {s.name}
          </span>
          {i < c.top_songs.length - 1 && <span className="text-text-muted">,</span>}
        </span>
      ))}
    </span>
  )
}

export default function CollaborationsView(): JSX.Element {
  const [rows, setRows] = useState<Collaboration[] | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [turn, setTurn] = useState(0)
  const mobile = useIsMobile()
  const [q, setQ] = useKept('collabs.q', '')
  const [sort, setSort] = useKept<Sort>('collabs.sort', 'songs')
  const [shown, setShown] = useKept('collabs.shown', STEP)

  useEffect(() => {
    const ctrl = new AbortController()
    setLoading(true)
    lastThenFresh(getCollaborations, ctrl.signal, (d) => { setRows(d.results); setError('') })
      .catch((e) => { if (!ctrl.signal.aborted) setError(errorMessage(e, "Couldn't load collaborations")) })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false) })
    return () => ctrl.abort()
  }, [turn])

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const list = (rows ?? []).filter((c) => !needle || c.name.toLowerCase().includes(needle) || c.top_songs.some((s) => s.name.toLowerCase().includes(needle)))
    if (sort === 'songs') return list
    return [...list].sort((a, b) => (sort === 'released' ? b.released - a.released : b.plays - a.plays) || b.songs - a.songs || a.name.localeCompare(b.name))
  }, [rows, q, sort])

  useOnChange(() => setShown(STEP), [q, sort])
  const max = Math.max(1, ...(rows ?? []).map((c) => c.songs))
  const list = visible.slice(0, shown)

  return (
    <DiscoveryPage
      view="collabs"
      title="Collaborations"
      subtitle="Every artist billed with Juice, ranked by songs together. Pick one to see all of their credits."
      actions={(
        <button onClick={() => setTurn((t) => t + 1)} disabled={loading} className={glassPillButton(false)} title="Reload" aria-label="Reload">
          <RefreshCw size={14} className={loading ? 'animate-spin motion-reduce:animate-none' : ''} />
        </button>
      )}
    >
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className={`${GLASS_SEARCH_WRAP} flex-1 min-w-[200px]`}>
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search artists or songs" aria-label="Search collaborations" className={`${GLASS_SEARCH} pl-9 pr-9`} />
          {q && (
            <button onClick={() => setQ('')} aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-text-muted hover:text-text-primary">
              <X size={13} />
            </button>
          )}
        </div>
        {mobile
          ? <div className="w-full"><Segmented options={SORTS} value={sort} onChange={setSort} /></div>
          : <GlassSegmented options={SORTS} value={sort} onChange={setSort} ariaLabel="Rank by" />}
      </div>

      {error && !rows ? (
        <div className="text-center py-16">
          <p className="text-text-muted text-sm mb-3">{error}</p>
          <button onClick={() => setTurn((t) => t + 1)} className={glassPillButton(false)}>Try again</button>
        </div>
      ) : !rows ? (
        <SkeletonCards min="17rem" height={132} />
      ) : visible.length === 0 ? (
        <EmptyNote icon={<Handshake size={32} />}>{q ? 'No artist matches.' : 'Nothing here yet. The people index builds every hour.'}</EmptyNote>
      ) : mobile ? (
        <div className="space-y-2">
          {list.map((c) => (
            <button key={c.slug} onClick={() => openPerson(c.slug)} className="glass-card relative w-full text-left rounded-2xl px-4 py-3 flex items-center gap-3">
              <span className="w-6 text-xs text-text-muted tabular-nums text-right shrink-0">{c.rank}</span>
              <PersonAvatar name={c.name} image={c.image_path} size={40} />
              <span className="min-w-0 flex-1">
                <span className="block text-text-primary text-sm font-semibold truncate">{c.name}</span>
                <span className="block text-xs text-text-muted truncate">{plural(c.songs, 'song')} · {c.released} released</span>
                <span className="block text-xs text-text-secondary truncate">{c.top_songs.map((s) => s.name).join(', ')}</span>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="glass-pane rounded-2xl overflow-hidden">
          <div className="grid grid-cols-[36px_minmax(0,1.6fr)_minmax(0,1.2fr)_80px_90px_minmax(0,2fr)_36px] gap-3 px-4 py-2.5 border-b border-[var(--border)] text-[11px] font-medium text-text-muted">
            <span className="text-right">#</span><span>Artist</span><span>Songs together</span><span className="text-right">Released</span><span className="text-right">Plays</span><span className="pl-4">Best known</span><span />
          </div>
          {list.map((c) => (
            <div
              key={c.slug}
              role="button"
              tabIndex={0}
              onClick={() => openPerson(c.slug)}
              onKeyDown={(e) => { if (e.key === 'Enter') openPerson(c.slug) }}
              className="grid grid-cols-[36px_minmax(0,1.6fr)_minmax(0,1.2fr)_80px_90px_minmax(0,2fr)_36px] gap-3 items-center px-4 py-2 text-sm border-b border-[var(--border)] last:border-b-0 hover:bg-[var(--fill)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:bg-[var(--fill)]"
            >
              <span className="text-right text-xs text-text-muted tabular-nums">{c.rank}</span>
              <span className="min-w-0 flex items-center gap-2.5">
                <PersonAvatar name={c.name} image={c.image_path} size={28} />
                <span className="min-w-0">
                  <span className="block truncate text-text-primary font-medium">{c.name}</span>
                  {c.eras.length > 0 && <span className="block truncate text-[11px] text-text-muted">{c.eras.join(', ')}</span>}
                </span>
              </span>
              <span className="flex items-center gap-2 min-w-0">
                <span className="h-1.5 rounded-full bg-accent/80 shrink-0" style={{ width: `${Math.max(4, (c.songs / max) * 100)}%`, maxWidth: '70%' }} />
                <span className="tabular-nums text-text-primary">{c.songs}</span>
              </span>
              <span className="text-right tabular-nums text-text-secondary">{c.released}</span>
              <span className="text-right tabular-nums text-text-secondary">{compact(c.plays)}</span>
              <TopSongs c={c} />
              <button
                onClick={(e) => { e.stopPropagation(); void playSongIds(c.top_songs.map((s) => s.id)) }}
                aria-label={`Play ${c.name}'s best-known songs`}
                title="Play their best-known songs"
                className="w-8 h-8 rounded-full flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-[var(--fill-strong)]"
              >
                <Play size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      {rows && <LoadMoreSentinel hasMore={shown < visible.length} loading={false} onVisible={() => setShown((s) => s + STEP)} />}
      {rows && visible.length > 0 && <p className="text-[11px] text-text-muted mt-3">{plural(visible.length, 'artist')}. Plays are listens in this app.</p>}
    </DiscoveryPage>
  )
}
