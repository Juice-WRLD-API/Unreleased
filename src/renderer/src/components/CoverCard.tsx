import { memo, useCallback, useEffect, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { Check, Download, FileMusic, Image as ImageIcon, Link2, Loader2, MoreHorizontal, Search, Unlink, X } from 'lucide-react'
import { useStore } from '../store/useStore'
import { canPropose, isChannelManager } from '../lib/userApi'
import ContextMenu, { type ContextMenuEntry } from './ContextMenu'
import { ModalOverlay } from './Modal'
import { FallbackImg } from './ProgressiveCover'
import { showAppToast } from '../lib/appToast'
import { triggerDownload } from '../lib/apiFilesShared'
import { reportSaveError } from '../lib/fileSave'
import { buildImageUrl, searchSongs, type JWApiSong } from '../lib/juicewrldApi'
import {
  coverArtistLabel, coverFileName, coverFullUrl, coverLabel, coverPrefValue, coverSizeText, coverThumbSources,
  isPrefCover, suggestCoverSong, updateCover, type CoverSong, type GalleryCover,
} from '../lib/coverGalleryApi'
import { closeCoverViewer, publishCoverChange } from '../lib/coverViewer'
import { openSongPage } from '../lib/songPage'

// One gallery cover as a square card (the Covers page, a song's Covers strip),
// plus the actions every surface shares: look at it large, download the full
// file, use it as the song's personal cover, open its song, and fix its song
// (trusted accounts save at once, anyone else signed in sends the fix for
// review). Cards only ever load the thumbnail, then the small copy.

/** Anyone signed in who isn't blocked from proposing can fix a cover's song. */
export function useCanFixCovers(): boolean {
  return useStore((s) => canPropose(s.account))
}

function fixesDirectly(): boolean {
  const { account, channels } = useStore.getState()
  return isChannelManager(account, channels.find((c) => c.is_primary)?.slug, true)
}

export function useFixesCoversDirectly(): boolean {
  return useStore((s) => isChannelManager(s.account, s.channels.find((c) => c.is_primary)?.slug, true))
}

/** True when this cover is its song's personal cover right now. */
export function useIsMyCover(c: GalleryCover): boolean {
  return useStore((s) => (c.song ? isPrefCover(c, s.songPrefs[c.song.id]?.cover_url) : false))
}

function songSummary(song: JWApiSong): CoverSong {
  return { id: song.id, public_id: song.public_id ?? null, name: song.name, category: song.category, image_url: song.image_url ?? null, era: song.era?.name ?? null }
}

/** Sets the cover as its song's personal cover. The write is local first and
 *  synced in the background (the store's song prefs), so it shows at once;
 *  the toast's Undo puts the previous cover back. */
export function setAsMyCover(c: GalleryCover, songId = c.song?.id): void {
  if (songId == null) { showAppToast('Link this cover to a song first'); return }
  const st = useStore.getState()
  const previous = st.songPrefs[songId]?.cover_url ?? null
  const name = c.song?.id === songId ? c.song.name : 'the song'
  try {
    st.setSongCover(songId, coverPrefValue(c))
  } catch (err) {
    st.setSongCover(songId, previous)
    showAppToast(`Couldn't set the cover: ${err instanceof Error ? err.message : String(err)}`)
    return
  }
  showAppToast(`Cover set for ${name}`, {
    tone: 'info',
    action: { label: 'Undo', onClick: () => useStore.getState().setSongCover(songId, previous) },
  })
}

export function clearMyCover(c: GalleryCover): void {
  if (!c.song) return
  useStore.getState().setSongCover(c.song.id, null)
  showAppToast(`${c.song.name} is back on its own cover`, { tone: 'info' })
}

/** Opens the cover's song page, closing the viewer if it's up. */
export function openCoverSong(c: GalleryCover): void {
  if (!c.song) return
  closeCoverViewer()
  openSongPage(c.song.id)
}

export function downloadCover(c: GalleryCover): void {
  void triggerDownload(coverFullUrl(c), coverFileName(c)).catch(reportSaveError)
}

/** Trusted accounts: optimistic, every list shows the new song at once and
 *  gets the old cover back if the server refuses. Anyone else: a suggestion. */
export function linkCover(c: GalleryCover, songId: number | null, song: JWApiSong | null): void {
  if (!fixesDirectly()) {
    suggestCoverSong(c.id, songId)
      .then((sent) => {
        if (sent.status === 'approved') { publishCoverChange(sent.cover); showAppToast('Saved', { tone: 'info' }) }
        else showAppToast('Sent for review. A trusted member will look at it.', { tone: 'info' })
      })
      .catch((err) => showAppToast(`Couldn't send the fix: ${err instanceof Error ? err.message : String(err)}`))
    return
  }
  publishCoverChange({ ...c, song: song ? songSummary(song) : null, match_confidence: songId == null ? '' : 'editor', edited: true })
  updateCover(c.id, songId)
    .then((saved) => {
      publishCoverChange(saved)
      showAppToast(saved.song ? `Linked to ${saved.song.name}` : 'Unlinked', { tone: 'info' })
    })
    .catch((err) => {
      publishCoverChange(c)
      showAppToast(`Couldn't save the change: ${err instanceof Error ? err.message : String(err)}`)
    })
}

export function coverMenuItems(c: GalleryCover, opts: {
  onView?: () => void; onPickSong?: () => void; canFix: boolean; direct?: boolean; isMine: boolean; inSong?: boolean
}): ContextMenuEntry[] {
  return [
    opts.onView && { label: 'View large', icon: ImageIcon, onSelect: opts.onView },
    { label: 'Download full size', icon: Download, onSelect: () => downloadCover(c) },
    c.song && (opts.isMine
      ? { label: 'Stop using as my cover', icon: X, onSelect: () => clearMyCover(c) }
      : { label: 'Use as my cover', icon: Check, onSelect: () => setAsMyCover(c) }),
    !opts.inSong && c.song && { label: `Song page: ${c.song.name}`, icon: FileMusic, separatorBefore: true, onSelect: () => openCoverSong(c) },
    opts.canFix && opts.onPickSong && {
      label: c.song ? 'Wrong song?' : opts.direct ? 'Link to a song' : 'Suggest a song',
      icon: Link2, separatorBefore: true, onSelect: opts.onPickSong,
    },
  ]
}

/** "Wrong song?" on a cover: search the catalogue and pick the song it's for,
 *  or unlink it. */
export function CoverSongPicker({ cover, onPick, onClose, suggest }: {
  cover: GalleryCover
  onPick: (songId: number | null, song: JWApiSong | null) => void
  onClose: () => void
  suggest: boolean
}): JSX.Element {
  const [query, setQuery] = useState(cover.song?.name ?? cover.title)
  const [results, setResults] = useState<JWApiSong[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) { setResults([]); return }
    let live = true
    setLoading(true)
    const t = setTimeout(() => {
      searchSongs(q, 20)
        .then((r) => { if (live) setResults(r) })
        .catch(() => { if (live) setResults([]) })
        .finally(() => { if (live) setLoading(false) })
    }, 250)
    return () => { live = false; clearTimeout(t) }
  }, [query])

  return (
    <ModalOverlay
      onClose={onClose}
      standalone
      zIndexClassName="z-[190]"
      panelClassName="bg-surface border border-[var(--border)] rounded-2xl shadow-2xl w-full max-w-md max-h-[80vh]"
      minWidth={320}
      minHeight={320}
    >
      {() => (
        <div className="flex flex-col p-5 min-h-0 h-full">
          <div className="flex items-start justify-between gap-3 mb-1">
            <h2 className="text-text-primary text-base font-semibold flex items-center gap-2"><Link2 size={16} /> {suggest ? 'Suggest a song' : 'Link to a song'}</h2>
            <button onClick={onClose} title="Close" className="text-text-muted hover:text-text-primary transition-colors"><X size={18} /></button>
          </div>
          <p className="text-text-muted text-xs mb-3 truncate" title={cover.path}>
            {coverFileName(cover)} · by {coverArtistLabel(cover.artist)}
          </p>
          {suggest && <p className="text-text-muted text-xs mb-3">A trusted member reviews your pick before it changes.</p>}
          <div className="relative mb-3">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search songs"
              aria-label="Search songs"
              className="w-full h-10 rounded-full pl-9 pr-9 bg-[var(--fill)] text-sm text-text-primary placeholder:text-text-muted outline-none"
            />
            {loading && <Loader2 size={14} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-text-muted" />}
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto -mx-2">
            {results.map((s) => (
              <button
                key={s.id}
                onClick={() => onPick(s.id, s)}
                className={`w-full flex items-center gap-3 px-2 py-1.5 rounded-lg text-left hover:bg-[var(--fill)] transition-colors ${cover.song?.id === s.id ? 'bg-[var(--fill)]' : ''}`}
              >
                <div className="w-9 h-9 rounded-md overflow-hidden bg-[var(--fill)] shrink-0">
                  <FallbackImg sources={[buildImageUrl(s.image_url)]} lazy className="w-full h-full object-cover" />
                </div>
                <div className="min-w-0">
                  <p className="text-text-primary text-sm truncate">{s.name}</p>
                  <p className="text-text-muted text-xs truncate">{s.era?.name ?? 'Unknown era'} · {s.category.replace('_', ' ')} · #{s.id}</p>
                </div>
              </button>
            ))}
            {!loading && query.trim().length >= 2 && results.length === 0 && (
              <p className="text-text-muted text-sm text-center py-6">No songs match.</p>
            )}
          </div>
          {cover.song && (
            <button
              onClick={() => onPick(null, null)}
              className="mt-3 self-start flex items-center gap-1.5 text-xs text-text-muted hover:text-red-400 transition-colors"
            >
              <Unlink size={13} /> {suggest ? `It isn't ${cover.song.name}` : `Unlink from ${cover.song.name}`}
            </button>
          )}
        </div>
      )}
    </ModalOverlay>
  )
}

/** The menu and the song picker, opened from a card's button or a right-click. */
export function useCoverMenu(zIndex?: number): {
  open: (e: ReactMouseEvent, c: GalleryCover, onView?: () => void, inSong?: boolean) => void
  element: JSX.Element | null
} {
  const canFix = useCanFixCovers()
  const direct = useFixesCoversDirectly()
  const prefs = useStore((s) => s.songPrefs)
  const [menu, setMenu] = useState<{ x: number; y: number; c: GalleryCover; onView?: () => void; inSong?: boolean } | null>(null)
  const [picking, setPicking] = useState<GalleryCover | null>(null)
  const open = useCallback((e: ReactMouseEvent, c: GalleryCover, onView?: () => void, inSong?: boolean): void => {
    e.preventDefault()
    e.stopPropagation()
    setMenu({ x: e.clientX, y: e.clientY, c, onView, inSong })
  }, [])
  const element = (
    <>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          zIndex={zIndex}
          title={coverLabel(menu.c)}
          subtitle={`by ${coverArtistLabel(menu.c.artist)}${menu.c.variant ? ` · ${menu.c.variant}` : ''}`}
          onClose={() => setMenu(null)}
          items={coverMenuItems(menu.c, {
            onView: menu.onView, canFix, direct, inSong: menu.inSong,
            isMine: !!menu.c.song && isPrefCover(menu.c, prefs[menu.c.song.id]?.cover_url),
            onPickSong: () => setPicking(menu.c),
          })}
        />
      )}
      {picking && (
        <CoverSongPicker
          cover={picking}
          suggest={!direct}
          onClose={() => setPicking(null)}
          onPick={(songId, song) => {
            const c = picking
            setPicking(null)
            if ((c.song?.id ?? null) !== songId) linkCover(c, songId, song)
          }}
        />
      )}
    </>
  )
  return { open, element: menu || picking ? element : null }
}

export default memo(function CoverCard({ cover: c, onView, onMenu, inSong = false }: {
  cover: GalleryCover
  onView: (c: GalleryCover) => void
  onMenu: (e: ReactMouseEvent, c: GalleryCover, onView?: () => void, inSong?: boolean) => void
  /** On a song's own page: the song is known, so the card names the artist. */
  inSong?: boolean
}): JSX.Element {
  const canFix = useCanFixCovers()
  const mine = useIsMyCover(c)
  const title = inSong ? coverArtistLabel(c.artist) : coverLabel(c)
  const sub = inSong ? (c.variant || coverSizeText(c)) : [`by ${coverArtistLabel(c.artist)}`, c.variant].filter(Boolean).join(' · ')
  return (
    <div className="group relative min-w-0" onContextMenu={(e) => onMenu(e, c, () => onView(c), inSong)}>
      <button
        onClick={() => onView(c)}
        title={`${coverLabel(c)} by ${coverArtistLabel(c.artist)}`}
        className="relative block w-full aspect-square rounded-xl overflow-hidden bg-[var(--fill)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      >
        <ImageIcon size={22} className="absolute inset-0 m-auto text-text-muted opacity-40" />
        <FallbackImg
          sources={coverThumbSources(c)}
          lazy
          className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.4,0,0.2,1)] group-hover:scale-[1.04] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
        />
        {mine && (
          <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-[var(--accent)] text-white text-[10px] font-semibold">
            <Check size={10} /> My cover
          </span>
        )}
        {canFix && !c.song && (
          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-amber-500/85 text-black text-[10px] font-semibold">No song</span>
        )}
      </button>
      <div className="flex items-start gap-1 mt-1.5">
        <div className="min-w-0 flex-1">
          {!inSong && c.song ? (
            <button
              onClick={() => openCoverSong(c)}
              title={`Song page: ${c.song.name}`}
              className="block max-w-full text-left text-text-primary text-[13px] font-medium truncate hover:underline"
            >
              {title}
            </button>
          ) : (
            <p className="text-text-primary text-[13px] font-medium truncate" title={c.path}>{title}</p>
          )}
          <p className="text-text-muted text-[11px] truncate">{sub}</p>
        </div>
        <button
          onClick={(e) => onMenu(e, c, () => onView(c), inSong)}
          title="More"
          aria-label="More"
          className="shrink-0 p-1 -mr-1 rounded-full text-text-muted hover:text-text-primary hover:bg-[var(--fill)] opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
        >
          <MoreHorizontal size={15} />
        </button>
      </div>
    </div>
  )
})
