import { copyText } from '../lib/clipboard'
import { useEffect, useState } from 'react'
import { Check, ChevronLeft, Clock, Download, Info, ListEnd, Loader2, MoreHorizontal, Music2, Pause, Pencil, Play, Share2 } from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import { getSongById, songToTrack, buildStreamUrl, buildImageUrl, resolvePrefCoverUrl, parseDuration, CATEGORY_LABELS, JWApiSong } from '../lib/juicewrldApi'
import { isSessionEditPlaceholder } from '../lib/sessionEditLinksMirror'
import { resolveTrackFile } from '../lib/sessionEditsApi'
import { trackShareUrl } from '../lib/platform'
import { formatDuration } from '../lib/format'
import { openSongPage } from '../lib/songPage'
import { useCanEdit } from '../hooks/useChannelRoles'
import { ProgressiveCover } from './ProgressiveCover'
import { SwapIcon } from './PlayerMotion'
import SongComments from './SongComments'
import { SongGroupBuys } from './groupBuysShared'
import SongRatings from './SongRatings'
import GrailButton from './GrailButton'
import { SongHistory } from './SongHistory'
import { ListeningPill, MissingFacts, SongRelatedRows } from './SongExtras'
import { SongFacts, SongLyrics, SongReportButtons, altTitlesOf } from './SongDetails'
import SongContextMenu, { type SongContextMenuState } from './SongContextMenu'
import SongSnippets from './SongSnippets'
import SongCovers from './SongCovers'

// A song's page: everything Song info shows, laid out as a page, plus a real
// shareable URL (/track/<id>; unlike an in-app chat share card, which only
// ever renders inside this app). Fetched by internal song id, the same id
// every other surface fetches `/songs/{id}/` with (see juicewrldApi.ts). See
// seo.ts (noindex - one URL per song is a lot of near-duplicate pages, not
// worth it in Google) and server/social-preview.mjs (per-track
// Discord/Twitter unfurl). Open it with openSongPage (lib/songPage.ts).
function trackIdFromPath(pathname: string): number | null {
  const m = pathname.match(/^\/track\/(\d+)\/?$/)
  return m ? Number(m[1]) : null
}

const CARD = 'glass-card relative rounded-2xl p-4'

export default function TrackView(): JSX.Element {
  const { playTrack, playNext, addToQueue, goBack, isPlaying, setIsPlaying } = useStorePick('playTrack', 'playNext', 'addToQueue', 'goBack', 'isPlaying', 'setIsPlaying')
  const playingId = useStore((s) => s.currentTrack?.id)
  const signedIn = useStore((s) => !!s.account)
  const canEdit = useCanEdit()
  // The store carries the id (file:// has no path, and the path moves to
  // /wrld while this page stays mounted under WRLD); a link opened straight
  // into /track/<id> before the store knows it falls back to the path.
  const storeId = useStore((s) => s.songPageId)
  const [pathId] = useState(() => trackIdFromPath(window.location.pathname))
  const songId = storeId ?? pathId
  const pref = useStore((s) => (songId != null ? s.songPrefs[songId] : undefined))

  const [song, setSong] = useState<JWApiSong | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [copied, setCopied] = useState(false)
  const [menu, setMenu] = useState<SongContextMenuState | null>(null)

  useEffect(() => {
    setSong(null)
    setError(false)
    setMenu(null)
    if (songId == null) { setError(true); setLoading(false); return }
    setLoading(true)
    let cancelled = false
    getSongById(songId)
      .then((s) => { if (!cancelled) setSong(s) })
      .catch(() => { if (!cancelled) setError(true) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [songId])

  const back = (): void => goBack('api-tracker')
  const backButton = (
    <button
      onClick={back}
      className="relative z-10 flex items-center gap-1.5 min-h-9 -ml-1 mb-3 pl-1 pr-2 rounded-lg text-text-muted text-sm hover:text-text-primary hover:bg-[var(--fill)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      <ChevronLeft size={18} /> Back
    </button>
  )

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <Loader2 size={24} className="animate-spin text-text-muted" />
      </div>
    )
  }

  if (error || !song || songId == null) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 text-text-muted">
        <Music2 size={40} className="opacity-20" />
        <p className="text-sm">Song not found.</p>
        <button
          onClick={back}
          className="flex items-center gap-1.5 text-text-muted hover:text-text-primary text-sm transition-colors mt-1"
        >
          <ChevronLeft size={15} /> Back
        </button>
      </div>
    )
  }

  const track = songToTrack(song)
  const seconds = parseDuration(song.length)
  const categoryLabel = CATEGORY_LABELS[song.category] ?? song.category
  const coverUrl = resolvePrefCoverUrl(pref?.cover_url) ?? buildImageUrl(song.image_url)
  const title = pref?.name || song.name
  const altTitles = altTitlesOf(song)
  // Same rule as SongContextMenu's isUnplayable - unsurfaced songs and
  // pathless sessions have no audio to play or download.
  const isUnplayable = song.category === 'unsurfaced' || (song.category === 'recording_session' && !track.path)
  const canPlay = !!track.path && !isUnplayable
  const isCurrent = playingId === track.id
  const eyebrow = [categoryLabel, song.era?.name].filter(Boolean).join(' · ')

  const handleShare = async (): Promise<void> => {
    try {
      await copyText(trackShareUrl(songId))
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {}
  }

  const suggestEdit = (): void => {
    if (!signedIn) { useStore.getState().setShowUserAuth(true); return }
    useStore.getState().openSongEditor(song.id)
  }

  const primary = 'flex items-center justify-center gap-2 h-11 md:h-9 px-6 rounded-lg text-[13px] font-semibold bg-accent text-white hover:opacity-90 transition-opacity'
  const secondary = 'flex items-center justify-center gap-2 h-11 md:h-9 px-4 rounded-lg text-[13px] font-medium bg-[var(--fill)] text-text-primary hover:bg-[var(--fill-strong)] max-md:active:bg-[var(--fill-strong)] transition-colors'
  const round = 'w-11 h-11 md:w-9 md:h-9 flex items-center justify-center rounded-full bg-[var(--fill)] text-text-primary hover:bg-[var(--fill-strong)] transition-colors'

  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col">
      <div className="flex-1 min-h-0 overflow-y-auto relative isolate pb-player">
        {/* The cover's colors washed over the page top, as on an album's page. */}
        {coverUrl && (
          <div className="cover-wash pointer-events-none absolute inset-x-0 top-0 h-[460px] overflow-hidden" aria-hidden>
            <img src={coverUrl} alt="" className="w-full h-full object-cover scale-125 blur-[80px] opacity-25" />
          </div>
        )}
        <div className="relative px-5 md:px-8 pt-5 pb-12 max-w-[1200px] mx-auto">
          {backButton}

          <header className="flex flex-col items-center text-center md:flex-row md:items-end md:text-left gap-5 md:gap-8">
            <div className="w-[min(68vw,260px)] md:w-[240px] aspect-square shrink-0 rounded-xl overflow-hidden shadow-[0_12px_40px_rgba(0,0,0,0.28)] ring-1 ring-[var(--border)] bg-[var(--fill)]">
              {coverUrl
                ? <ProgressiveCover src={coverUrl} alt={title} className="w-full h-full object-cover" />
                : <div className="w-full h-full flex items-center justify-center"><Music2 size={56} className="text-text-muted opacity-30" /></div>}
            </div>
            <div className="min-w-0 flex-1 md:pb-1">
              {eyebrow && <p className="text-text-muted text-[11px] font-semibold uppercase tracking-wide">{eyebrow}</p>}
              <h1 className="text-text-primary text-[24px] md:text-[32px] font-bold leading-tight mt-1 select-text">{title}</h1>
              <p className="text-accent text-[17px] md:text-[20px] font-medium leading-tight mt-0.5">{track.artist}</p>
              {altTitles.length > 0 && <p className="text-text-muted text-xs mt-1.5 italic truncate">aka {altTitles.join(' · ')}</p>}
              <div className="flex items-center gap-1.5 mt-3 flex-wrap justify-center md:justify-start">
                {!!seconds && (
                  <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-[var(--fill)] text-text-secondary">
                    <Clock size={10} /> {formatDuration(seconds)}
                  </span>
                )}
                {song.leak_type && <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--fill)] text-text-secondary">{song.leak_type}</span>}
                <GrailButton songId={song.id} category={song.category} variant="chip" />
                <ListeningPill songId={song.id} />
              </div>
              <div className="flex items-center gap-2 mt-5 flex-wrap justify-center md:justify-start">
                {canPlay && (
                  <button onClick={() => (isCurrent ? setIsPlaying(!isPlaying) : playTrack(track, [track]))} className={`${primary} min-w-[104px]`}>
                    <SwapIcon swapKey={isCurrent && isPlaying}>
                      {isCurrent && isPlaying ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
                    </SwapIcon>
                    {isCurrent && isPlaying ? 'Pause' : 'Play'}
                  </button>
                )}
                {canPlay && (
                  <button onClick={() => addToQueue(track)} className={secondary} title="Add to queue">
                    <ListEnd size={14} /> Queue
                  </button>
                )}
                <button onClick={handleShare} className={secondary}>
                  {copied ? <Check size={14} /> : <Share2 size={14} />} {copied ? 'Copied' : 'Copy link'}
                </button>
                {canPlay && (
                  <a
                    href={track.streamUrl ?? buildStreamUrl(track.path)}
                    download={`${track.title}.mp3`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={secondary}
                    onClick={(e) => {
                      // A session not yet looked up only has its marker as an
                      // href - find its file first, then follow that.
                      const a = e.currentTarget
                      if (!isSessionEditPlaceholder(a.getAttribute('href') ?? undefined)) return
                      e.preventDefault()
                      resolveTrackFile(track).then(({ url }) => { a.href = url; a.click() }, console.error)
                    }}
                  >
                    <Download size={14} /> Download
                  </a>
                )}
                <button onClick={suggestEdit} className={round} title={signedIn ? 'Suggest an edit' : 'Sign in to suggest an edit'} aria-label="Suggest an edit">
                  <Pencil size={15} />
                </button>
                <button
                  onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ track, songId: song.id, x: r.left, y: r.bottom + 6 }) }}
                  className={round}
                  title="More"
                  aria-label="More"
                >
                  <MoreHorizontal size={17} />
                </button>
              </div>
            </div>
          </header>

          <MissingFacts song={song} className="mt-6" />

          <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(300px,380px)] items-start">
            <section className="min-w-0">
              <h2 className="flex items-center gap-1.5 text-text-primary text-[17px] font-semibold mb-2"><Info size={16} className="text-text-muted" /> About</h2>
              <SongFacts song={song} onLeave={() => {}} onOpenVersion={openSongPage} />
              <SongSnippets songId={song.id} count={song.snippet_count} className={`mt-6 ${CARD}`} />
              <SongCovers songId={song.id} className={`mt-6 ${CARD}`} />
              {/* Comments before the lyrics: a whole song's words above them was a long scroll. */}
              <SongComments key={song.id} songId={song.id} className={`mt-6 mb-3 ${CARD}`} />
              <SongLyrics song={song} fold />
              <SongReportButtons song={song} />
            </section>
            <aside className="min-w-0 space-y-4">
              <SongRatings key={`rt-${song.id}`} songId={song.id} base={song} className={CARD} />
              <SongRelatedRows songId={song.id} className={CARD} />
              <SongGroupBuys key={`gb-${song.id}`} songId={song.id} songName={song.name} className={CARD} />
              <SongHistory songId={song.id} className={CARD} />
            </aside>
          </div>
        </div>
      </div>

      {menu && (
        <SongContextMenu
          state={menu}
          onClose={() => setMenu(null)}
          canEdit={canEdit}
          song={song}
          onInfo={() => useStore.getState().setInfoSongId(song.id)}
          onPlay={canPlay ? () => playTrack(track, [track]) : undefined}
          onPlayNext={canPlay ? () => playNext(track) : undefined}
        />
      )}
    </div>
  )
}
