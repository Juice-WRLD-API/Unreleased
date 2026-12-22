import { useEffect, useState } from 'react'
import { ModalOverlay, LockToggle } from './Modal'
import { X, Music2, Pencil, Clock, Copy, Download, Loader2, ArrowUpRight } from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import { useDragToDismiss } from '../hooks/useDragToDismiss'
import { useCanEdit } from '../hooks/useChannelRoles'
import { JWApiSong, CATEGORY_LABELS, buildImageUrl, parseDuration, getSongById, resolvePrefCoverUrl } from '../lib/juicewrldApi'
import { formatDuration } from '../lib/format'
import { copyCoverImage, saveCoverImage } from '../lib/coverImage'
import { openSongPage, SONG_INFO_ENABLED } from '../lib/songPage'
import SongComments from './SongComments'
import { SongGroupBuys } from './groupBuysShared'
import SongRatings from './SongRatings'
import GrailButton from './GrailButton'
import SongSnippets from './SongSnippets'
import SongCovers from './SongCovers'
import { ProgressiveCover } from './ProgressiveCover'
import { showAppToast } from '../lib/appToast'
import { SongHistory } from './SongHistory'
import { ListeningPill, MissingFacts, SongRelatedRows } from './SongExtras'
import { SongFacts, SongLyrics, SongReportButtons, altTitlesOf } from './SongDetails'

const CATEGORY_COLORS: Record<string, string> = {
  released:          'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
  unreleased:        'bg-blue-500/15 text-blue-400 border-blue-500/25',
  unsurfaced:        'bg-orange-500/15 text-orange-400 border-orange-500/25',
  recording_session: 'bg-purple-500/15 text-purple-400 border-purple-500/25',
}

interface Props {
  song: JWApiSong | null
  onClose: () => void
  onEdit?: (songId: number) => void
}

export default function SongInfoModal({ song, onClose, onEdit }: Props): JSX.Element | null {
  // Song info is off for now: every opening goes to the song page instead.
  const redirectToPage = !SONG_INFO_ENABLED
  useEffect(() => {
    if (redirectToPage && song) {
      openSongPage(song.id)
      onClose()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [redirectToPage, song?.id])
  const songPrefs = useStore((s) => s.songPrefs)
  const signedIn = useStore((s) => !!s.account)

  // Clicking a linked version swaps the displayed song in place, without the
  // caller needing to manage that - falls back to the `song` prop otherwise.
  const [overrideSong, setOverrideSong] = useState<JWApiSong | null>(null)
  useEffect(() => { setOverrideSong(null) }, [song?.id])
  // Rows from bulk fetches come with `?omit=lyrics,...` (see OMIT_BULK), so
  // the fields are absent rather than null - fetch the full song for those so
  // the lyrics section still shows. Rows that carry the field are used as-is.
  const [fullSong, setFullSong] = useState<JWApiSong | null>(null)
  useEffect(() => {
    setFullSong(null)
    if (!song || song.lyrics !== undefined) return
    let stale = false
    getSongById(song.id).then((s) => { if (!stale) setFullSong(s) }).catch(() => {})
    return () => { stale = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [song?.id])
  const displaySong = overrideSong ?? (fullSong && fullSong.id === song?.id ? fullSong : song)

  // Cover art actions (copy to clipboard / save to disk). `coverMsg` briefly
  // takes over the cover tile to report the outcome, since neither action
  // changes anything visible on its own.
  const [coverBusy, setCoverBusy] = useState<'copy' | 'save' | null>(null)
  const [coverMsg, setCoverMsg] = useState<string | null>(null)

  const handleViewVersion = async (id: number): Promise<void> => {
    try {
      const s = await getSongById(id)
      setOverrideSong(s)
    } catch { showAppToast("Couldn't load that version") }
  }

  // Swipe-down-to-dismiss on mobile, same curtain gesture as WRLD's full-
  // screen player. Only armed from the hero (cover/header) area - same
  // region the desktop drag-handle uses - so it doesn't fight the scrollable
  // info list below. dragY/dragging get handed to ModalOverlay so it can
  // translate the backdrop *with* the panel - otherwise the panel would slide
  // away while an opaque backdrop stayed put, hiding the app behind it until
  // the modal actually closed.
  // Called before the `!displaySong` early return below (hooks must run
  // unconditionally on every render) even though it's only used once we know
  // we're actually rendering the modal.
  const { dragY, dragging, handlers: dragHandlers } = useDragToDismiss(onClose)

  if (redirectToPage || !displaySong) return null

  // The user's per-song override (custom name/cover). Subscribing to the whole
  // map keeps the hero in step when it's edited from the Personalize section
  // below (or another window) - the map's reference only changes on a write,
  // so this modal isn't re-rendering on unrelated store churn.
  const pref = songPrefs[displaySong.id]
  const apiCoverUrl = buildImageUrl(displaySong.image_url)
  const coverUrl = resolvePrefCoverUrl(pref?.cover_url) ?? apiCoverUrl
  const apiPrimaryTitle = displaySong.name
  const primaryTitle = pref?.name || apiPrimaryTitle
  const altTitles = altTitlesOf(displaySong)
  const duration = formatDuration(parseDuration(displaySong.length), '—')
  const catColor = CATEGORY_COLORS[displaySong.category] ?? 'bg-surface-overlay text-text-muted border-[var(--border)]'
  const catLabel = CATEGORY_LABELS[displaySong.category] ?? displaySong.category

  const flashCoverMsg = (msg: string): void => {
    setCoverMsg(msg)
    setTimeout(() => setCoverMsg(null), 1900)
  }

  const runCoverAction = async (kind: 'copy' | 'save'): Promise<void> => {
    if (!coverUrl || coverBusy) return
    setCoverBusy(kind)
    try {
      if (kind === 'copy') {
        await copyCoverImage(coverUrl)
        flashCoverMsg('Copied')
      } else if (await saveCoverImage(coverUrl, primaryTitle) === 'saved') {
        flashCoverMsg('Saved')
      }
    } catch {
      flashCoverMsg(kind === 'copy' ? "Couldn't copy" : "Couldn't save")
    } finally {
      setCoverBusy(null)
    }
  }

  // ModalOverlay portals to <body> so the overlay is never trapped inside a
  // caller with a CSS transform/animation/overflow (e.g. NowPlaying's
  // slide-in panel) - a transformed ancestor becomes the containing block for
  // position: fixed, which would otherwise render this "modal" clipped
  // inside that panel.
  return (
    <ModalOverlay
      onClose={onClose}
      zIndexClassName="z-[160]"
      panelClassName="bg-surface border border-[var(--border)] rounded-t-2xl md:rounded-2xl shadow-2xl w-full md:max-w-lg max-h-[92svh] md:max-h-[86vh]"
      minWidth={420} minHeight={480}
      dragY={dragY} dragging={dragging}
    >
      {({ onHandleMouseDown, locked, toggleLock, canLock }) => (
      <div
        className="select-text bg-surface w-full flex-1 min-h-0 flex flex-col overflow-hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >

        <div
          className={`relative shrink-0 overflow-hidden ${canLock ? 'cursor-grab active:cursor-grabbing' : ''}`}
          onMouseDown={onHandleMouseDown}
          {...dragHandlers}
        >
          {coverUrl && (
            <div
              className="absolute inset-0 bg-cover bg-center scale-110"
              style={{ backgroundImage: `url(${coverUrl})`, filter: 'blur(24px) brightness(0.35)' }}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-transparent to-surface" />
          <div className="absolute top-3 right-3 z-10 flex items-center gap-1.5">
            {canLock && (
              <LockToggle
                locked={locked}
                onClick={toggleLock}
                className={`w-7 h-7 flex items-center justify-center rounded-full transition-colors ${
                  locked ? 'bg-accent/80 text-white' : 'bg-black/40 text-white/70 hover:text-white'
                }`}
              />
            )}
            {onEdit ? (
              <button
                onClick={() => { onEdit(displaySong.id); onClose() }}
                className="w-7 h-7 flex items-center justify-center rounded-full bg-black/40 text-white/70 hover:text-white transition-colors"
                title="Suggest an edit"
              >
                <Pencil size={13} />
              </button>
            ) : !signedIn && (
              <button
                onClick={() => useStore.getState().setShowUserAuth(true)}
                className="w-7 h-7 flex items-center justify-center rounded-full bg-black/40 text-white/70 hover:text-white transition-colors"
                title="Sign in to suggest an edit"
              >
                <Pencil size={13} />
              </button>
            )}
            {/* The whole page for this song. */}
            <button
              onClick={() => { openSongPage(displaySong.id); onClose() }}
              className="w-7 h-7 flex items-center justify-center rounded-full bg-black/40 text-white/70 hover:text-white transition-colors"
              title="Open song page"
              aria-label="Open song page"
            >
              <ArrowUpRight size={14} />
            </button>
            <button
              onClick={onClose}
              title="Close"
              className="w-7 h-7 flex items-center justify-center rounded-full bg-black/40 text-white/70 hover:text-white transition-colors"
            >
              <X size={15} />
            </button>
          </div>
          <div className="relative flex items-end gap-4 px-5 pt-8 pb-5">
            <div className="relative shrink-0 w-24 h-24 rounded-xl overflow-hidden shadow-2xl bg-surface-overlay">
              {coverUrl ? (
                <ProgressiveCover src={coverUrl} alt={primaryTitle} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <Music2 size={32} className="text-text-muted opacity-30" />
                </div>
              )}
              {coverUrl && (coverMsg ? (
                <div className="absolute inset-0 flex items-center justify-center bg-black/75 px-1 text-center">
                  <span className="text-white text-[10px] font-semibold">{coverMsg}</span>
                </div>
              ) : (
                // Copy/save actions - always visible (no hover on touch),
                // tucked in the bottom-right corner so they don't compete with
                // the cover itself.
                <div className="absolute bottom-1 right-1 flex items-center gap-1">
                  <button
                    onClick={() => runCoverAction('copy')}
                    disabled={!!coverBusy}
                    className="w-6 h-6 flex items-center justify-center rounded-lg bg-black/50 text-white active:bg-black/70 disabled:opacity-50 transition-colors"
                    title="Copy cover image"
                  >
                    {coverBusy === 'copy' ? <Loader2 size={11} className="animate-spin" /> : <Copy size={11} />}
                  </button>
                  <button
                    onClick={() => runCoverAction('save')}
                    disabled={!!coverBusy}
                    className="w-6 h-6 flex items-center justify-center rounded-lg bg-black/50 text-white active:bg-black/70 disabled:opacity-50 transition-colors"
                    title="Save cover image"
                  >
                    {coverBusy === 'save' ? <Loader2 size={11} className="animate-spin" /> : <Download size={11} />}
                  </button>
                </div>
              ))}
            </div>
            <div className="flex-1 min-w-0 pb-0.5">
              <h2 className="text-white font-bold text-xl leading-tight">{primaryTitle}</h2>
              {altTitles.length > 0 && (
                <p className="text-white/50 text-xs mt-0.5 truncate italic">aka {altTitles.join(' · ')}</p>
              )}
              <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${catColor}`}>
                  {catLabel}
                </span>
                {displaySong.era?.name && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-white/60 border border-white/15">
                    {displaySong.era.name}
                  </span>
                )}
                {displaySong.leak_type && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full text-white/60 border border-white/20">
                    {displaySong.leak_type}
                  </span>
                )}
                {!!parseDuration(displaySong.length) && (
                  <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-black/30 text-white/70 border border-white/15">
                    <Clock size={9} /> {duration}
                  </span>
                )}
                <GrailButton songId={displaySong.id} category={displaySong.category} variant="chip" />
                <ListeningPill songId={displaySong.id} onDark />
              </div>
            </div>
          </div>
        </div>

        {/* Scrollable info */}
        <div className="overflow-y-auto flex-1 min-h-0 px-5 py-4">

          <MissingFacts song={displaySong} onLeave={onClose} className="mb-3" />

          <SongFacts song={displaySong} onLeave={onClose} onOpenVersion={handleViewVersion} />
          <SongRelatedRows songId={displaySong.id} className="mt-3 pt-4 border-t border-[var(--border)]" />
          <SongGroupBuys key={`gb-${displaySong.id}`} songId={displaySong.id} songName={apiPrimaryTitle} className="mt-3 pt-4 border-t border-[var(--border)]" />
          <SongSnippets songId={displaySong.id} count={displaySong.snippet_count} className="mt-3 pt-4 border-t border-[var(--border)]" />
          <SongCovers songId={displaySong.id} className="mt-3 pt-4 border-t border-[var(--border)]" />

          <SongLyrics song={displaySong} />
          <SongHistory songId={displaySong.id} className="mt-3 pt-4 border-t border-[var(--border)]" />

          <SongRatings
            key={`rt-${displaySong.id}`}
            songId={displaySong.id}
            base={displaySong}
            onLeave={onClose}
            className="mt-3 pt-4 border-t border-[var(--border)]"
          />

          <SongComments
            key={displaySong.id}
            songId={displaySong.id}
            onLeave={onClose}
            className="mt-3 pt-4 border-t border-[var(--border)]"
          />

          <SongReportButtons song={displaySong} />

        </div>
      </div>
      )}
    </ModalOverlay>
  )
}

// Global host for the song-info modal, driven purely by `infoSongId` (e.g.
// ChangesFeedPanel opening info for a feed item). Renders nothing until
// something sets it, then fetches that song and shows the modal in-app.
export function GlobalSongInfoHost(): JSX.Element | null {
  const { infoSongId, setInfoSongId } = useStorePick('infoSongId', 'setInfoSongId')
  const [song, setSong] = useState<JWApiSong | null>(null)

  useEffect(() => {
    if (infoSongId == null) { setSong(null); return }
    let stale = false
    getSongById(infoSongId).then((s) => { if (!stale) setSong(s) }).catch(() => {})
    return () => { stale = true }
  }, [infoSongId])

  const canEdit = useCanEdit()

  if (infoSongId == null || !song) return null
  return (
    <SongInfoModal
      song={song}
      onClose={() => setInfoSongId(null)}
      onEdit={canEdit ? (id) => useStore.getState().openSongEditor(id) : undefined}
    />
  )
}
