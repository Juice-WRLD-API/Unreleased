import { useEffect, useState } from 'react'
import { Blend, ListEnd, ListPlus, ListVideo, Play, RefreshCw, Shuffle } from 'lucide-react'
import { AlbumArtThumbnail } from './AlbumArtThumbnail'
import ContextMenu from './ContextMenu'
import ScrollRow from './ScrollRow'
import { Tile } from './Tile'
import { useStore, useStorePick } from '../store/useStore'
import { eraTone } from '../lib/eraArt'
import { showAppToast } from '../lib/appToast'
import { canSaveQueue, saveQueueAsPlaylist } from '../lib/queueTools'
import type { HomeMix } from '../lib/homeMixes'
import type { Track } from '../types'

// Loaded once Home is up: making them takes the whole catalogue.
const load = (other = false): Promise<HomeMix[]> => import('../lib/homeMixes').then((m) => m.homeMixes(other))
/** The last ones, so they're there at once on the next visit. */
let last: HomeMix[] | null = null

/** The first song of each of up to three covers. Most songs share their era's. */
function coversOf(tracks: Track[]): Track[] {
  const seen = new Set<string>()
  const found: Track[] = []
  for (const t of tracks) {
    if (!t.imageUrl || seen.has(t.imageUrl)) continue
    seen.add(t.imageUrl)
    found.push(t)
    if (found.length === 3) break
  }
  return found.length ? found : tracks.slice(0, 1)
}

function MixCard({ mix, onPlay, onMenu }: { mix: HomeMix; onPlay: () => void; onMenu: (e: React.MouseEvent) => void }): JSX.Element {
  const covers = coversOf(mix.tracks)
  const tone = covers[0]?.imageUrl ? eraTone(covers[0].imageUrl) : null
  return (
    <button
      onClick={onPlay}
      onContextMenu={onMenu}
      title={`Play ${mix.title}: ${mix.tracks.length} songs`}
      className="mix-card group relative shrink-0 w-[248px] flex items-center gap-3 overflow-hidden rounded-xl bg-[var(--fill)] hover:bg-[var(--fill-strong)] transition-colors p-2.5 text-left"
    >
      {tone && (
        <span
          aria-hidden="true"
          className="absolute inset-0"
          style={{ backgroundImage: `linear-gradient(100deg, hsl(${Math.round(tone.h)} ${Math.round(Math.min(0.75, tone.s) * 100)}% 50% / 0.26), transparent 78%)` }}
        />
      )}
      <span className="mix-fan relative shrink-0 w-[84px] h-16" aria-hidden="true">
        {covers.map((t, i) => (
          <span key={t.id} data-place={i} className="absolute top-0 left-0 w-16 h-16 rounded-lg overflow-hidden bg-surface-raised">
            <AlbumArtThumbnail track={t} fill res={256} className="w-full h-full object-cover" />
          </span>
        ))}
        <span className="absolute left-4 top-4 z-10 w-8 h-8 rounded-full bg-accent text-black flex items-center justify-center opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">
          <Play size={13} className="ml-0.5" fill="currentColor" />
        </span>
      </span>
      <span className="relative min-w-0 flex-1">
        <span className="block text-text-primary text-sm font-semibold leading-snug line-clamp-2">{mix.title}</span>
        <span className="block text-text-muted text-[11px] leading-snug mt-0.5 line-clamp-2">{mix.why}</span>
      </span>
    </button>
  )
}

/** Home's Mixes: today's lists made from what was played and liked here (lib/homeMixes.ts). */
export default function HomeMixesTile({ span }: { span: string }): JSX.Element | null {
  const { playCollection, insertInQueue } = useStorePick('playCollection', 'insertInQueue')
  const who = useStore((s) => s.account?.id ?? 0)
  // Rough on purpose: the first plays and likes bring more mixes, the next ones wait for tomorrow.
  const facts = useStore((s) => Math.round(Math.log2(1 + s.listeningPlays.length)) * 100 + Math.round(Math.log2(1 + s.likedTrackIds.length)))
  const [mixes, setMixes] = useState(last)
  const [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState<{ mix: HomeMix; x: number; y: number } | null>(null)

  useEffect(() => {
    let gone = false
    // Offline with nothing kept there's no catalogue, and then no tile.
    load().then((made) => { last = made; if (!gone) setMixes(made) }, () => { if (!gone) setMixes((m) => m ?? []) })
    return () => { gone = true }
  }, [who, facts])

  if (mixes?.length === 0) return null

  const others = (): void => {
    if (busy) return
    setBusy(true)
    load(true).then((made) => { last = made; setMixes(made) }, () => showAppToast('Couldn’t make other mixes')).finally(() => setBusy(false))
  }
  const save = (mix: HomeMix): void => {
    // Songs from the catalogue need an account to keep them in a playlist.
    if (!canSaveQueue(mix.tracks)) { useStore.getState().setShowUserAuth(true); return }
    saveQueueAsPlaylist(mix.title, mix.tracks).catch(() => showAppToast('Couldn’t save the mix as a playlist'))
  }

  return (
    <Tile
      title="Mixes"
      icon={<Blend size={15} />}
      span={span}
      controls={(
        <button
          onClick={others}
          disabled={!mixes || busy}
          title="Other mixes"
          aria-label="Other mixes"
          className="w-7 h-7 -my-1 rounded-lg flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-[var(--surface-raised)] disabled:opacity-40 transition-colors"
        >
          <RefreshCw size={14} className={busy ? 'animate-spin' : ''} />
        </button>
      )}
    >
      <ScrollRow className="flex gap-3 min-h-[84px]">
        {mixes
          ? mixes.map((mix) => (
              <MixCard
                key={mix.kind}
                mix={mix}
                onPlay={() => playCollection(mix.tracks)}
                onMenu={(e) => { e.preventDefault(); setMenu({ mix, x: e.clientX, y: e.clientY }) }}
              />
            ))
          : [0, 1, 2, 3].map((i) => <div key={i} className="shrink-0 w-[248px] h-[84px] rounded-xl bg-[var(--fill)] animate-pulse" />)}
      </ScrollRow>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          title={menu.mix.title}
          subtitle={`${menu.mix.tracks.length} songs`}
          items={[
            { label: 'Play', icon: Play, onSelect: () => playCollection(menu.mix.tracks) },
            { label: 'Shuffle', icon: Shuffle, onSelect: () => playCollection([...menu.mix.tracks].sort(() => Math.random() - 0.5)) },
            'divider',
            { label: 'Play next', icon: ListVideo, onSelect: () => insertInQueue(menu.mix.tracks, 0) },
            { label: 'Add to queue', icon: ListEnd, onSelect: () => insertInQueue(menu.mix.tracks, null) },
            { label: 'Save as playlist', icon: ListPlus, onSelect: () => save(menu.mix) },
          ]}
        />
      )}
    </Tile>
  )
}
