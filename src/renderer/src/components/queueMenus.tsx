// Song and user menus for the admin pages and My proposals (which mounts its
// own provider around its rows). QueuePage mounts one provider, so
// any card under it can open them by id: QueueCard's `songId` (right-click on
// the header), SongRef for a song named in the body, and UserName for a person
// (click opens the profile, right-click the menu).
import { createContext, useContext, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { Copy, UserRound } from 'lucide-react'
import SongContextMenu, { type SongContextMenuState } from './SongContextMenu'
import ContextMenu, { type ContextMenuItem } from './ContextMenu'
import { getSongById, songToTrack, type JWApiSong } from '../lib/juicewrldApi'
import { openSongPage } from '../lib/songPage'
import { openUserPage } from '../lib/userPage'
import { copyText } from '../lib/clipboard'
import { errorMessage } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { useCanEdit } from '../hooks/useChannelRoles'
import { useStorePick } from '../store/useStore'

interface QueueMenus {
  openSong: (songId: number, e: ReactMouseEvent) => void
  openUser: (id: number, name: string, e: ReactMouseEvent) => void
}

const Ctx = createContext<QueueMenus | null>(null)

export function useQueueMenus(): QueueMenus | null {
  return useContext(Ctx)
}

/** Extra rows for the user menu, e.g. "Their covers here". */
export type UserMenuItems = (name: string) => ContextMenuItem[]

export function QueueMenusProvider({ userMenuItems, children }: { userMenuItems?: UserMenuItems; children: ReactNode }): JSX.Element {
  const [songMenu, setSongMenu] = useState<(SongContextMenuState & { song: JWApiSong }) | null>(null)
  const [userMenu, setUserMenu] = useState<{ id: number; name: string; x: number; y: number } | null>(null)
  const { playTrack } = useStorePick('playTrack')
  const canEdit = useCanEdit()
  // The song is fetched on the click; only the last click may open a menu.
  const seq = useRef(0)
  useEffect(() => () => { seq.current++ }, [])

  const menus = useMemo<QueueMenus>(() => ({
    openSong: (songId, e) => {
      e.preventDefault()
      e.stopPropagation()
      const { clientX: x, clientY: y } = e
      const mine = ++seq.current
      setUserMenu(null)
      getSongById(songId).then(
        (song) => { if (mine === seq.current) setSongMenu({ track: songToTrack(song), songId, song, x, y }) },
        (err) => { if (mine === seq.current) showAppToast(errorMessage(err, "Couldn't load the song")) },
      )
    },
    openUser: (id, name, e) => {
      e.preventDefault()
      e.stopPropagation()
      seq.current++
      setSongMenu(null)
      setUserMenu({ id, name, x: e.clientX, y: e.clientY })
    },
  }), [])

  return (
    <Ctx.Provider value={menus}>
      {children}
      {songMenu && (
        <SongContextMenu
          state={songMenu}
          song={songMenu.song}
          onClose={() => setSongMenu(null)}
          canEdit={canEdit}
          onInfo={() => songMenu.songId != null && openSongPage(songMenu.songId)}
          onPlay={songMenu.track.path ? () => playTrack(songMenu.track, [songMenu.track]) : undefined}
        />
      )}
      {userMenu && (
        <ContextMenu
          x={userMenu.x}
          y={userMenu.y}
          title={userMenu.name}
          onClose={() => setUserMenu(null)}
          items={[
            { label: 'View profile', icon: UserRound, onSelect: () => openUserPage(userMenu.id) },
            ...(userMenuItems?.(userMenu.name) ?? []),
            { label: 'Copy username', icon: Copy, separatorBefore: true, onSelect: () => void copyText(userMenu.name) },
          ]}
        />
      )}
    </Ctx.Provider>
  )
}

/** A person's name that opens their profile. A span, not a button, because it
 *  also sits in QueueCard's header, which is a button; there the click is kept
 *  from toggling the card. Plain text without an id (a deleted account). */
export function UserName({ id, name, fallback = 'someone', className = '', onOpen }: {
  id: number | null | undefined
  name: string | null | undefined
  fallback?: string
  className?: string
  /** Called as the profile opens, e.g. to close the pop-over the name is in. */
  onOpen?: () => void
}): JSX.Element {
  const menus = useQueueMenus()
  if (!id) return <span className={className}>{name || fallback}</span>
  const shown = name || `User ${id}`
  return (
    <span title="Open their profile" className={`cursor-pointer hover:underline ${className}`}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onOpen?.(); openUserPage(id) }}
      onContextMenu={menus ? (e) => menus.openUser(id, shown, e) : undefined}>
      {shown}
    </span>
  )
}

/** A song named in a card's body: click for its page, right-click for its menu. */
export function SongRef({ id, name, className = 'hover:underline' }: { id: number; name?: ReactNode; className?: string }): JSX.Element {
  const menus = useQueueMenus()
  return (
    <button type="button" title="Open the song's page" className={`text-left ${className}`}
      onClick={() => openSongPage(id)}
      onContextMenu={menus ? (e) => menus.openSong(id, e) : undefined}>
      {name || `#${id}`}
    </button>
  )
}
