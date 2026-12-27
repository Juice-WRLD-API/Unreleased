import { useState, type ReactNode } from 'react'
import { ListEnd, ListMusic, ListStart } from 'lucide-react'
import { usePresence } from '../hooks/usePresence'
import { showAppToast } from '../lib/appToast'
import { playlistCoverUrl, smallCoverUrl } from '../lib/juicewrldApi'
import { addTracksInBackground } from '../lib/optimisticPlaylist'
import { isTrackDrag, draggedTracks, useTrackDrag } from '../lib/trackDrag'
import { ownsPlaylist } from '../lib/userApi'
import { useStore } from '../store/useStore'
import type { Track } from '../types'
import { FallbackImg } from './ProgressiveCover'

const PLAYLISTS_SHOWN = 4
const count = (n: number): string => (n === 1 ? '1 song' : `${n} songs`)

// Where a dragged song can go, shown over the player bar for as long as the
// drag lasts: next, the end of the queue, or one of the latest playlists.
export default function TrackDropDock(): JSX.Element | null {
  const wanted = useTrackDrag((s) => s.tracks.length > 0 && !s.waiting)
  const { mounted, exiting } = usePresence(wanted, 160)
  if (!mounted) return null
  return <Dock leaving={exiting} />
}

function Dock({ leaving }: { leaving: boolean }): JSX.Element {
  const account = useStore((s) => s.account)
  const playlists = useStore((s) => s.playlists)
  const latest = account
    ? playlists.filter((p) => ownsPlaylist(p) || p.collaborative).slice()
      .sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? '')).slice(0, PLAYLISTS_SHOWN)
    : []

  const queue = (next: boolean) => (songs: Track[]): void => {
    useStore.getState().insertInQueue(songs, next ? 0 : null)
    const what = songs.length === 1 ? songs[0].title : count(songs.length)
    showAppToast(next ? `Playing ${what} next` : `Added ${what} to the queue`, { tone: 'info' })
  }
  const add = (id: number, name: string) => (songs: Track[]): void => {
    void addTracksInBackground(id, songs).then((failed) => {
      const done = songs.length - failed.length
      if (done > 0) showAppToast(`Added ${done === 1 && songs.length === 1 ? songs[0].title : count(done)} to "${name}"`, { tone: 'info' })
    })
  }

  return (
    <div className={`fixed above-dock left-1/2 -translate-x-1/2 z-[150] max-w-[calc(100vw-32px)] ${leaving ? 'track-dock-out' : 'track-dock-in'}`}>
      <div className="modal-glass rounded-2xl border border-[var(--border)] shadow-2xl p-1.5 flex items-stretch gap-1">
        <Target icon={<ListStart size={16} />} label="Play next" onTracks={queue(true)} />
        <Target icon={<ListEnd size={16} />} label="Add to queue" onTracks={queue(false)} />
        {latest.length > 0 && <span className="w-px my-2 mx-0.5 bg-[var(--border)] shrink-0" aria-hidden />}
        {latest.map((p) => {
          const cover = playlistCoverUrl(p)
          return (
            <Target
              key={p.id} label={p.name} onTracks={add(p.id, p.name)}
              icon={cover
                ? <FallbackImg sources={[smallCoverUrl(cover), cover]} className="w-full h-full object-cover" stallMs={6000} />
                : <ListMusic size={16} />}
              cover={!!cover}
            />
          )
        })}
      </div>
    </div>
  )
}

function Target({ icon, label, cover, onTracks }: {
  icon: ReactNode; label: string; cover?: boolean; onTracks: (tracks: Track[]) => void
}): JSX.Element {
  const [over, setOver] = useState(false)
  return (
    <div
      onDragEnter={(e) => { if (isTrackDrag(e)) { e.preventDefault(); setOver(true) } }}
      onDragOver={(e) => { if (isTrackDrag(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
      onDrop={(e) => { if (!isTrackDrag(e)) return; e.preventDefault(); setOver(false); const t = draggedTracks(); if (t.length) onTracks(t) }}
      className={`w-[104px] min-w-0 px-2 py-2 rounded-xl flex flex-col items-center gap-1.5 text-center transition-colors duration-150 ${over ? 'bg-accent text-black' : 'text-text-secondary'}`}
    >
      <span className={`w-9 h-9 rounded-lg overflow-hidden flex items-center justify-center shrink-0 pointer-events-none ${cover ? '' : over ? 'bg-black/10' : 'bg-[var(--fill)]'}`}>{icon}</span>
      <span className="w-full truncate text-[11px] font-medium pointer-events-none">{label}</span>
    </div>
  )
}
