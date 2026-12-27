import { useEffect, useRef, useState } from 'react'
import { CheckSquare2, Library, ListEnd, MoreHorizontal, Music2, Pause, Play, Trash2 } from 'lucide-react'
import type { LibraryTrack, LocalPlaylist, Track } from '../types'
import { useStore, useStorePick } from '../store/useStore'
import * as userApi from '../lib/userApi'
import { useVirtualWindowEl } from '../hooks/useVirtualWindow'
import { libraryTrackToTrack } from '../lib/fileTypes'
import { removeFromDevicePlaylist } from '../lib/deletePlaylists'
import { moveIds } from '../lib/listOrder'
import { startTrackDrag, useDragSelection } from '../lib/trackDrag'
import { formatDuration } from '../lib/format'
import { glassPillButton } from './glassControls'
import { AlbumArtThumb } from './LibraryTab'
import SelectionBar, { SELECT_BTN, SELECT_BTN_DANGER, SELECT_LINK, SelectionBarRoom } from './SelectionBar'
import SongContextMenu, { type SongContextMenuState } from './SongContextMenu'

const ROW = 56

/** The songs of a playlist kept on this device: play, reorder by dragging, pick several, take out. */
export default function LocalPlaylistSongs({ playlist, tracks }: { playlist: LocalPlaylist; tracks: LibraryTrack[] }): JSX.Element {
  const { account, currentTrack, isPlaying, setIsPlaying, playTrack, addToQueue, playNext, reorderLocalPlaylist, likedTrackIds, toggleLike, openLocalEditor, libraryLoaded } =
    useStorePick('account', 'currentTrack', 'isPlaying', 'setIsPlaying', 'playTrack', 'addToQueue', 'playNext', 'reorderLocalPlaylist', 'likedTrackIds', 'toggleLike', 'openLocalEditor', 'libraryLoaded')
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null)
  const [contentEl, setContentEl] = useState<HTMLDivElement | null>(null)
  const [menu, setMenu] = useState<SongContextMenuState | null>(null)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const lastPicked = useRef<string | null>(null)
  const [dragging, setDragging] = useState<ReadonlySet<string> | null>(null)
  const [over, setOver] = useState<{ id: string; after: boolean } | null>(null)
  const stride = Math.round(ROW * useStore((s) => s.appTextScale))
  const { start, end, totalHeight } = useVirtualWindowEl(scrollEl, contentEl, tracks.length, stride, 8, 4)

  const queue: Track[] = tracks.map(libraryTrackToTrack)
  const missing = libraryLoaded ? playlist.trackIds.length - tracks.length : 0

  useEffect(() => { setPicked(new Set()); lastPicked.current = null }, [playlist.id])
  useDragSelection(() => queue.filter((t) => picked.has(t.id)))

  const play = (t: Track): void => {
    if (currentTrack?.id === t.id) setIsPlaying(!isPlaying)
    else playTrack(t, queue, null, 'playlist')
  }
  const pick = (id: string, range: boolean): void => {
    const next = new Set(picked)
    const from = range && lastPicked.current ? tracks.findIndex((t) => t.id === lastPicked.current) : -1
    if (from >= 0) {
      const to = tracks.findIndex((t) => t.id === id)
      for (let i = Math.min(from, to); i <= Math.max(from, to); i++) next.add(tracks[i].id)
    } else if (!next.delete(id)) next.add(id)
    lastPicked.current = id
    setPicked(next)
  }
  const takeOut = (ids: string[]): void => {
    removeFromDevicePlaylist(playlist.id, ids)
    setPicked(new Set())
  }
  const drop = (): void => {
    if (dragging && over) {
      const next = moveIds(playlist.trackIds, dragging, over.id, over.after)
      if (next !== playlist.trackIds) reorderLocalPlaylist(playlist.id, next)
    }
    setDragging(null); setOver(null)
  }

  if (tracks.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 text-center px-8 pt-8">
        <Music2 className="text-text-muted opacity-40 mb-1" size={36} />
        <p className="text-text-primary text-sm font-medium">{missing > 0 ? 'None of its songs are in your library right now' : 'No songs in here yet'}</p>
        <p className="text-text-muted text-xs max-w-xs text-balance">
          {missing > 0 ? 'They come back once their folder or drive does.' : 'Right-click a song in your library and pick Add to playlist, or select several at once.'}
        </p>
        <button onClick={() => useStore.getState().setActiveView('library')} className={`${glassPillButton(false)} mt-3`}>
          <Library size={14} /> Open Library
        </button>
      </div>
    )
  }

  return (
    <>
      <div
        ref={setScrollEl}
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden pb-player px-2"
        style={{ '--scroll-top-inset': '0px' } as React.CSSProperties}
      >
        <div ref={setContentEl} className="relative" style={{ height: totalHeight }}>
          {tracks.slice(start, end).map((lt, n) => {
            const i = start + n
            const track = queue[i]
            const current = currentTrack?.id === lt.id
            const on = picked.has(lt.id)
            const target = over?.id === lt.id && !dragging?.has(lt.id)
            return (
              <div
                key={lt.id}
                className={`group absolute inset-x-0 grid items-center gap-3 px-4 rounded-lg cursor-default select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${
                  dragging?.has(lt.id) ? 'opacity-40 bg-[var(--fill)]' : target ? `${over.after ? 'drop-below' : 'drop-above'} bg-[var(--fill)]` : on ? 'bg-accent/15' : current ? 'bg-accent/5 hover:bg-[var(--fill)]' : 'hover:bg-[var(--fill)]'
                }`}
                style={{ top: i * stride, height: stride, gridTemplateColumns: '1.75rem 2.5rem 1fr 3.5rem 1.75rem' }}
                role="group"
                tabIndex={0}
                aria-label={`${lt.title}, ${lt.artist || 'Unknown artist'}${on ? ', selected' : ''}`}
                onClick={(e) => { if (picked.size > 0 || e.ctrlKey || e.metaKey) pick(lt.id, e.shiftKey) }}
                onDoubleClick={() => { if (picked.size === 0) play(track) }}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return
                  if (e.key === 'Delete') { e.preventDefault(); takeOut(on ? [...picked] : [lt.id]) }
                }}
                onContextMenu={(e) => { e.preventDefault(); setMenu({ track, songId: userApi.trackIdToSongId(track.id), x: e.clientX, y: e.clientY }) }}
                draggable
                data-track-drag
                onDragStart={(e) => {
                  startTrackDrag(e, track, 'copyMove')
                  const moving: ReadonlySet<string> = on ? picked : new Set([lt.id])
                  // Changing the row inside dragstart itself can end the drag at once.
                  setTimeout(() => setDragging(moving), 0)
                }}
                onDragOver={(e) => {
                  if (!dragging) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  const after = tracks.findIndex((t) => dragging.has(t.id)) < i
                  if (over?.id !== lt.id || over.after !== after) setOver({ id: lt.id, after })
                }}
                onDrop={(e) => { if (dragging) { e.preventDefault(); drop() } }}
                onDragEnd={() => { setDragging(null); setOver(null) }}
              >
                {picked.size > 0 ? (
                  <span className="flex justify-center" aria-hidden>
                    {on ? <CheckSquare2 size={15} className="text-accent" /> : <span className="w-[13px] h-[13px] rounded-[3px] border border-current text-text-muted opacity-60" />}
                  </span>
                ) : (
                  <span className="relative flex items-center justify-center h-full">
                    <span className={`text-xs text-text-muted tabular-nums group-hover:invisible group-focus-within:invisible ${current ? 'invisible' : ''}`}>{i + 1}</span>
                    <button
                      title={current && isPlaying ? 'Pause' : 'Play'}
                      onClick={(e) => { e.stopPropagation(); play(track) }}
                      onDoubleClick={(e) => e.stopPropagation()}
                      className={`absolute inset-0 flex items-center justify-center ${current ? 'text-accent' : 'text-text-primary opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'}`}
                    >
                      {current && isPlaying ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
                    </button>
                  </span>
                )}
                <div className="w-10 h-10 rounded-md overflow-hidden shrink-0"><AlbumArtThumb track={lt} size={40} /></div>
                <div className="min-w-0">
                  <p className={`text-sm font-medium truncate ${current ? 'text-accent' : 'text-text-primary'}`} title={lt.title}>{lt.title}</p>
                  <p className="text-text-muted text-xs truncate">{lt.artist || 'Unknown artist'}{lt.album ? ` · ${lt.album}` : ''}</p>
                </div>
                <span className="text-text-muted text-xs tabular-nums text-center">{formatDuration(lt.duration, '--:--')}</span>
                <button
                  title="More options"
                  onClick={(e) => {
                    e.stopPropagation()
                    const r = e.currentTarget.getBoundingClientRect()
                    setMenu({ track, songId: userApi.trackIdToSongId(track.id), x: r.right, y: r.bottom })
                  }}
                  onDoubleClick={(e) => e.stopPropagation()}
                  className="w-7 h-7 flex items-center justify-center rounded text-text-muted hover:text-text-primary hover:bg-[var(--fill-strong)] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                >
                  <MoreHorizontal size={15} />
                </button>
              </div>
            )
          })}
        </div>
        {missing > 0 && (
          <p className="px-4 py-3 text-xs text-text-muted">
            {missing === 1 ? '1 more song isn’t' : `${missing} more songs aren’t`} in your library right now. {missing === 1 ? 'It comes' : 'They come'} back once {missing === 1 ? 'its' : 'their'} folder or drive does.
          </p>
        )}
        {picked.size > 0 && <SelectionBarRoom />}
      </div>

      {picked.size > 0 && (
        <SelectionBar label={`${picked.size} selected`} onExit={() => setPicked(new Set())}>
          <button className={SELECT_LINK} onClick={() => setPicked(new Set(picked.size === tracks.length ? [] : tracks.map((t) => t.id)))}>
            {picked.size === tracks.length ? 'Deselect all' : 'Select all'}
          </button>
          <button className={SELECT_BTN} onClick={() => { queue.filter((t) => picked.has(t.id)).forEach((t) => addToQueue(t)); setPicked(new Set()) }}>
            <ListEnd size={13} /> Queue
          </button>
          <button className={SELECT_BTN_DANGER} onClick={() => takeOut([...picked])}>
            <Trash2 size={13} /> Remove
          </button>
        </SelectionBar>
      )}

      {menu && (
        <SongContextMenu
          state={menu}
          onClose={() => setMenu(null)}
          canEdit={userApi.canPropose(account)}
          onInfo={() => {}}
          onPlay={() => playTrack(menu.track, queue, null, 'playlist')}
          onPlayNext={() => playNext(menu.track)}
          onAddToQueue={() => addToQueue(menu.track)}
          onSelect={() => pick(menu.track.id, false)}
          onEditLocalMetadata={() => { const lt = tracks.find((t) => t.id === menu.track.id); if (lt) openLocalEditor(lt) }}
          liked={likedTrackIds.includes(menu.track.id)}
          onToggleLike={() => toggleLike(menu.track.id)}
          removeAction={{ label: 'Remove from playlist', onClick: () => takeOut([menu.track.id]) }}
        />
      )}
    </>
  )
}
