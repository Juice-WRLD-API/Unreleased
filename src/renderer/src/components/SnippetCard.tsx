import { memo, useCallback, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { Clapperboard, Eye, Info, Link2, ListEnd, ListPlus, MonitorPlay, MoreHorizontal, Play, Tag, Volume2 } from 'lucide-react'
import { useStore } from '../store/useStore'
import { canPropose, isChannelManager } from '../lib/userApi'
import ContextMenu, { type ContextMenuEntry } from './ContextMenu'
import SnippetSongPicker from './SnippetSongPicker'
import VideoPoster from './VideoPoster'
import { showAppToast } from '../lib/appToast'
import { buildImageUrl, getSongById, smallCoverUrl, songToTrack, type JWApiSong } from '../lib/juicewrldApi'
import {
  clipName, formatSnippetDate, formatSnippetDuration, SNIPPET_KIND_LABELS, SNIPPET_KINDS, snippetLabel, snippetPosterUrl,
  snippetToTrack, suggestSnippetFix, updateSnippet, type Snippet, type SnippetFix, type SnippetKind, type SnippetSong,
} from '../lib/snippetsApi'
import { publishSnippetChange } from '../lib/snippetViewer'

// One snippet as a poster card (the song sections, the Snippets and Footage
// pages, the Home row), plus the actions every surface shares: play the
// video, play or queue its sound, open its song, and fix the song or the
// kind: trusted accounts save at once, anyone else signed in sends the fix for
// review. The card never creates a <video>: the poster is a frame the server
// cuts, and the video only loads once the viewer opens it.

/** Anyone signed in who isn't blocked from proposing can fix a snippet. */
export function useCanFixSnippets(): boolean {
  return useStore((s) => canPropose(s.account))
}

/** Saves directly (PATCH) rather than suggesting: the server takes managers of
 *  the primary channel and administrators. */
function fixesDirectly(): boolean {
  const { account, channels } = useStore.getState()
  return isChannelManager(account, channels.find((c) => c.is_primary)?.slug, true)
}

export function useFixesSnippetsDirectly(): boolean {
  return useStore((s) => isChannelManager(s.account, s.channels.find((c) => c.is_primary)?.slug, true))
}

function songSummary(song: JWApiSong): SnippetSong {
  return { id: song.id, public_id: song.public_id ?? null, name: song.name, category: song.category, image_url: song.image_url ?? null, era: song.era?.name ?? null }
}

/** Trusted accounts: optimistic, every list shows the fix at once and gets
 *  the old snippet back with a note if the server refuses. Anyone else: the
 *  fix goes in as a suggestion and the snippet stays as it is until approved. */
export function editSnippet(s: Snippet, change: SnippetFix, song?: JWApiSong | null): void {
  if (!fixesDirectly()) {
    suggestSnippetFix(s.id, change)
      .then((sent) => {
        if (sent.status === 'approved') { publishSnippetChange(sent.snippet); showAppToast('Saved', { tone: 'info' }) }
        else showAppToast('Sent for review. A trusted member will look at it.', { tone: 'info' })
      })
      .catch((err) => showAppToast(`Couldn't send the fix: ${err instanceof Error ? err.message : String(err)}`))
    return
  }
  const next: Snippet = { ...s, edited: true }
  if (change.kind) next.kind = change.kind
  if ('song' in change) {
    next.song = song ? songSummary(song) : null
    next.match_confidence = change.song == null ? '' : 'editor'
  }
  publishSnippetChange(next)
  updateSnippet(s.id, change)
    .then((saved) => {
      publishSnippetChange(saved)
      if ('song' in change) showAppToast(saved.song ? `Linked to ${saved.song.name}` : 'Unlinked', { tone: 'info' })
    })
    .catch((err) => {
      publishSnippetChange(s)
      showAppToast(`Couldn't save the change: ${err instanceof Error ? err.message : String(err)}`)
    })
}

export function playSnippetSound(s: Snippet, how: 'play' | 'next' | 'queue'): void {
  const track = snippetToTrack(s)
  const st = useStore.getState()
  if (how === 'play') st.playTrack(track, [track])
  else if (how === 'next') { st.playNext(track); showAppToast('Plays next', { tone: 'info' }) }
  else { st.addToQueue(track); showAppToast('Added to queue', { tone: 'info' }) }
}

/** An official upload's song, played in WRLD, where lib/musicVideos shows
 *  its video in step with the song. */
async function playSongWithVideo(songId: number): Promise<void> {
  try {
    const song = await getSongById(songId)
    if (!song.path) { showAppToast(`${song.name} has no audio to play`); return }
    const track = songToTrack(song)
    const st = useStore.getState()
    st.playTrack(track, [track])
    st.setActiveView('wrld')
  } catch (err) {
    showAppToast(`Couldn't play the song: ${err instanceof Error ? err.message : String(err)}`)
  }
}

export function snippetMenuItems(s: Snippet, opts: { onWatch?: () => void; onPickSong?: () => void; canFix: boolean; direct?: boolean; inSong?: boolean }): ContextMenuEntry[] {
  return [
    opts.onWatch && { label: 'Watch', icon: Play, onSelect: opts.onWatch },
    s.kind === 'music_video' && s.song && { label: 'Play the song with its video', icon: MonitorPlay, onSelect: () => void playSongWithVideo(s.song!.id) },
    { label: 'Play sound', icon: Volume2, onSelect: () => playSnippetSound(s, 'play') },
    { label: 'Play sound next', icon: ListPlus, onSelect: () => playSnippetSound(s, 'next') },
    { label: 'Add sound to queue', icon: ListEnd, onSelect: () => playSnippetSound(s, 'queue') },
    !opts.inSong && s.song && { label: `Song info: ${s.song.name}`, icon: Info, separatorBefore: true, onSelect: () => useStore.getState().setInfoSongId(s.song!.id) },
    opts.canFix && opts.onPickSong && {
      label: s.song ? 'Wrong song?' : opts.direct ? 'Link to a song' : 'Suggest a song',
      icon: Link2, separatorBefore: true, onSelect: opts.onPickSong,
    },
    opts.canFix && {
      label: opts.direct ? 'Kind' : 'Suggest a kind', icon: Tag,
      children: SNIPPET_KINDS.map((k) => ({
        label: SNIPPET_KIND_LABELS[k],
        checked: s.kind === k,
        onSelect: () => { if (s.kind !== k) editSnippet(s, { kind: k }) },
      })),
    },
  ]
}

/** The menu and the song picker for fixes, opened from a card's button or a
 *  right-click. */
export function useSnippetMenu(zIndex?: number): {
  open: (e: ReactMouseEvent, s: Snippet, onWatch?: () => void, inSong?: boolean) => void
  element: JSX.Element | null
} {
  const canFix = useCanFixSnippets()
  const direct = useFixesSnippetsDirectly()
  const [menu, setMenu] = useState<{ x: number; y: number; s: Snippet; onWatch?: () => void; inSong?: boolean } | null>(null)
  const [picking, setPicking] = useState<Snippet | null>(null)
  const open = useCallback((e: ReactMouseEvent, s: Snippet, onWatch?: () => void, inSong?: boolean): void => {
    e.preventDefault()
    e.stopPropagation()
    setMenu({ x: e.clientX, y: e.clientY, s, onWatch, inSong })
  }, [])
  const element = (
    <>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          zIndex={zIndex}
          title={menu.s.song?.name ?? snippetLabel(menu.s)}
          subtitle={`${SNIPPET_KIND_LABELS[menu.s.kind]}${menu.s.created_at ? ` · ${formatSnippetDate(menu.s.created_at)}` : ''}`}
          onClose={() => setMenu(null)}
          items={snippetMenuItems(menu.s, { onWatch: menu.onWatch, canFix, direct, inSong: menu.inSong, onPickSong: () => setPicking(menu.s) })}
        />
      )}
      {picking && (
        <SnippetSongPicker
          snippet={picking}
          suggest={!direct}
          onClose={() => setPicking(null)}
          onPick={(songId, song) => {
            const s = picking
            setPicking(null)
            if ((s.song?.id ?? null) !== songId) editSnippet(s, { song: songId }, song)
          }}
        />
      )}
    </>
  )
  return { open, element: menu || picking ? element : null }
}

export default memo(function SnippetCard({ snippet: s, onWatch, onMenu, inSong = false }: {
  snippet: Snippet
  onWatch: (s: Snippet) => void
  onMenu: (e: ReactMouseEvent, s: Snippet, onWatch?: () => void, inSong?: boolean) => void
  /** On a song's own page: the song is known, so the card names the clip. */
  inSong?: boolean
}): JSX.Element {
  const canFix = useCanFixSnippets()
  const duration = formatSnippetDuration(s.duration_s)
  const date = formatSnippetDate(s.created_at)
  const title = !inSong && s.song ? s.song.name : snippetLabel(s)
  const sub = [
    inSong || !s.song ? SNIPPET_KIND_LABELS[s.kind] : '',
    date,
    inSong || !s.song ? '' : clipName(s),
  ].filter(Boolean).join(' · ')
  return (
    <div className="group relative min-w-0" onContextMenu={(e) => onMenu(e, s, () => onWatch(s), inSong)}>
      <button
        onClick={() => onWatch(s)}
        title={`Watch ${snippetLabel(s)}`}
        className="relative block w-full aspect-video rounded-xl overflow-hidden bg-[var(--fill)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      >
        <Clapperboard size={22} className="absolute inset-0 m-auto text-text-muted opacity-40" />
        <VideoPoster
          src={snippetPosterUrl(s)}
          cover={smallCoverUrl(buildImageUrl(s.song?.image_url))}
          className="absolute inset-0 w-full h-full transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.4,0,0.2,1)] group-hover:scale-[1.04] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
        />
        <span className="absolute inset-0 flex items-center justify-center bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity duration-300 motion-reduce:transition-none">
          <span className="w-10 h-10 rounded-full bg-black/55 flex items-center justify-center text-white">
            <Play size={17} fill="currentColor" className="translate-x-px" />
          </span>
        </span>
        {!inSong && s.kind !== 'snippet' && (
          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-black/60 text-white text-[10px] font-medium">{SNIPPET_KIND_LABELS[s.kind]}</span>
        )}
        {canFix && !s.song && s.source === 'snippets' && (
          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-amber-500/85 text-black text-[10px] font-semibold">No song</span>
        )}
        {duration && (
          <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-black/65 text-white text-[10px] font-medium tabular-nums">{duration}</span>
        )}
      </button>
      <div className="flex items-start gap-1 mt-1.5">
        <div className="min-w-0 flex-1">
          {!inSong && s.song ? (
            <button
              onClick={() => useStore.getState().setInfoSongId(s.song!.id)}
              title={`Song info: ${s.song.name}`}
              className="block max-w-full text-left text-text-primary text-[13px] font-medium truncate hover:underline"
            >
              {title}
            </button>
          ) : (
            <p className="text-text-primary text-[13px] font-medium truncate" title={s.path}>{title}</p>
          )}
          <p className="text-text-muted text-[11px] truncate flex items-center gap-1">
            <span className="truncate">{sub}</span>
            {s.view_count > 0 && (
              <span className="shrink-0 inline-flex items-center gap-0.5"> · <Eye size={10} /> {s.view_count.toLocaleString()}</span>
            )}
          </p>
        </div>
        <button
          onClick={(e) => onMenu(e, s, () => onWatch(s), inSong)}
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
