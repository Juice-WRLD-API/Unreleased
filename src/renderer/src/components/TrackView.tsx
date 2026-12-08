import { useEffect, useState } from 'react'
import { Play, Loader2, Music2, ChevronLeft, Share2, Download, Check } from 'lucide-react'
import { useStorePick } from '../store/useStore'
import { getSongById, songToTrack, buildStreamUrl, CATEGORY_LABELS, JWApiSong } from '../lib/juicewrldApi'
import { isSessionEditPlaceholder } from '../lib/sessionEditLinksMirror'
import { resolveTrackFile } from '../lib/sessionEditsApi'
import { trackShareUrl } from '../lib/platform'
import { formatDuration } from '../lib/format'
import { AlbumArtThumbnail } from './AlbumArtThumbnail'
import SongComments from './SongComments'
import SongRatings from './SongRatings'
import SongSnippets from './SongSnippets'
import SongCovers from './SongCovers'
import GrailButton from './GrailButton'
import { SongGroupBuys } from './groupBuysShared'
import BeatCreditLinks, { hasBeatCredits } from './BeatCreditLinks'
import { AnnotatedLyrics } from './LyricAnnotations'
import { ListeningPill, MissingFacts, SongLinksCard, SongRelatedRows } from './SongExtras'
import { SongHistory } from './SongHistory'
import CreditNames from './CreditNames'

// Public track page - a real, shareable URL for a single song (unlike an
// in-app chat share card, which only ever renders inside this app). Fetched
// by internal song id, the same id every other surface already fetches
// `/songs/{id}/` with (see juicewrldApi.ts) - no separate public identifier
// needed. See seo.ts (noindex - one URL per song is a lot of near-duplicate
// pages, not worth it in Google) and server/social-preview.mjs (per-track
// Discord/Twitter unfurl - that service re-fetches the same song server-side
// since this component's tags only ever reach a JS-executing visitor).
function trackIdFromPath(pathname: string): number | null {
  const m = pathname.match(/^\/track\/(\d+)\/?$/)
  return m ? Number(m[1]) : null
}

export default function TrackView(): JSX.Element {
  const { playTrack, setActiveView } = useStorePick('playTrack', 'setActiveView')
  // Read once on mount: TrackView stays mounted behind WRLD while the URL
  // moves to /wrld, so re-deriving this per render would lose the id.
  const [songId] = useState(() => trackIdFromPath(window.location.pathname))

  const [song, setSong] = useState<JWApiSong | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (songId == null) { setError(true); setLoading(false); return }
    let cancelled = false
    getSongById(songId)
      .then((s) => { if (!cancelled) setSong(s) })
      .catch(() => { if (!cancelled) setError(true) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [songId])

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
        <p className="text-subhead md:text-sm md:tracking-normal">Track not found.</p>
        <button
          onClick={() => setActiveView('api-tracker')}
          className="flex items-center gap-1.5 text-accent md:text-text-muted hover:text-text-primary text-body md:text-sm md:tracking-normal max-md:active:opacity-60 transition-colors mt-1"
        >
          <ChevronLeft size={15} /> Back to app
        </button>
      </div>
    )
  }

  const track = songToTrack(song)
  const duration = formatDuration(track.duration)
  const categoryLabel = CATEGORY_LABELS[song.category] ?? song.category
  // Same rule as SongContextMenu's isUnplayable - unsurfaced songs and
  // pathless sessions have no audio to play or download.
  const isUnplayable = song.category === 'unsurfaced' || (song.category === 'recording_session' && !track.path)
  const canPlay = !!track.path && !isUnplayable

  const handleShare = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(trackShareUrl(songId))
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {}
  }

  const btnSecondary = 'flex-1 flex items-center justify-center gap-2 px-4 h-11 md:h-auto md:py-2.5 rounded-full bg-[var(--fill)] md:bg-surface-overlay text-text-primary text-subhead md:text-sm md:tracking-normal font-semibold hover:bg-surface-highest max-md:active:bg-[var(--fill-strong)] transition-colors'

  return (
    // my-auto rather than justify-center: with the comments below, a centered
    // column taller than the view would cut its top off out of scroll reach.
    <div className="flex-1 flex flex-col items-center min-h-0 overflow-y-auto px-4 py-8 pb-player">
      <div className="w-full max-w-sm my-auto">
        <button
          onClick={() => setActiveView('api-tracker')}
          className="flex items-center gap-1.5 text-accent md:text-text-muted hover:text-text-primary text-body md:text-sm md:tracking-normal max-md:active:opacity-60 transition-colors mb-3"
        >
          <ChevronLeft size={15} /> Back to app
        </button>

        <div className="rounded-[28px] md:rounded-2xl md:border md:border-[var(--border)] bg-[var(--grouped)] md:bg-surface-raised p-5 md:shadow-2xl">
          <div className="aspect-square w-full rounded-xl overflow-hidden bg-surface-overlay mb-4">
            <AlbumArtThumbnail track={track} fill res={512} className="w-full h-full" />
          </div>

          <p className="text-footnote font-semibold text-accent md:text-text-muted md:text-[11px] md:uppercase md:tracking-widest mb-1">{categoryLabel}</p>
          <h1 className="text-title2 md:text-xl md:font-bold md:tracking-normal text-text-primary truncate" title={track.title}>{track.title}</h1>
          <p className="text-subhead md:text-sm md:tracking-normal text-text-secondary md:text-text-muted truncate">{track.artist}{song.era?.name ? ` · ${song.era.name}` : ''}{duration !== '0:00' ? ` · ${duration}` : ''}</p>
          <ListeningPill songId={song.id} className="mt-2" />

          {(song.album || song.producers || song.engineers || hasBeatCredits(song)) && (
            <div className="mt-3 pt-3 border-t border-[var(--separator)] md:border-[var(--border)] space-y-1 text-footnote md:text-xs md:tracking-normal">
              {song.album && <p className="truncate"><span className="text-text-muted">Album: </span><span className="text-text-primary">{song.album}</span></p>}
              {song.producers && <p className="truncate"><span className="text-text-muted">Producers: </span><CreditNames value={song.producers} className="text-text-primary" /></p>}
              {song.engineers && <p className="truncate"><span className="text-text-muted">Engineers: </span><CreditNames value={song.engineers} className="text-text-primary" /></p>}
              <BeatCreditLinks song={song} compact />
            </div>
          )}

          <div className="flex flex-col gap-2 mt-5">
            {canPlay && (
              <button
                onClick={() => playTrack(track, [track])}
                className="flex items-center justify-center gap-2 px-6 h-12 md:h-auto md:py-3 rounded-full bg-accent text-black text-headline md:text-sm md:font-bold md:tracking-normal hover:scale-[1.02] active:scale-95 transition-transform md:shadow-lg"
              >
                <Play size={17} fill="currentColor" /> Play
              </button>
            )}
            <GrailButton songId={song.id} category={song.category} variant="pill" />
            <div className="flex gap-2">
              <button onClick={handleShare} className={btnSecondary}>
                {copied ? <Check size={15} /> : <Share2 size={15} />} {copied ? 'Copied' : 'Copy link'}
              </button>
              {canPlay && (
                <a
                  href={track.streamUrl ?? buildStreamUrl(track.path)}
                  download={`${track.title}.mp3`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={btnSecondary}
                  onClick={(e) => {
                    // A session not yet looked up only has its marker as an
                    // href - find its file first, then follow that.
                    const a = e.currentTarget
                    if (!isSessionEditPlaceholder(a.getAttribute('href') ?? undefined)) return
                    e.preventDefault()
                    resolveTrackFile(track).then(({ url }) => { a.href = url; a.click() }, console.error)
                  }}
                >
                  <Download size={15} /> Download
                </a>
              )}
            </div>
          </div>

          <MissingFacts song={song} className="mt-3" />
        </div>

        <SongSnippets
          songId={song.id}
          count={song.snippet_count}
          className="mt-4 rounded-2xl border border-[var(--border)] bg-surface-raised p-4"
        />
        <SongCovers
          songId={song.id}
          className="mt-4 rounded-2xl border border-[var(--border)] bg-surface-raised p-4"
        />

        <AnnotatedLyrics
          songId={song.id}
          lyrics={song.lyrics}
          syncedLyrics={song.synced_lyrics}
          className="mt-4 rounded-2xl glass-card relative p-4"
        />

        <SongRelatedRows songId={song.id} className="mt-4 rounded-2xl glass-card relative p-4" />
        <SongLinksCard songId={song.id} className="mt-4 rounded-2xl glass-card relative p-4" />
        <SongHistory songId={song.id} className="mt-4 rounded-2xl glass-card relative p-4" />

        {/* Comments posted from here carry no time; the player's panel offers one. */}
        <SongGroupBuys songId={song.id} songName={track.title} className="mt-4 rounded-2xl glass-card relative p-4" />
        <SongRatings songId={song.id} base={song} className="mt-4 rounded-2xl glass-card relative p-4" />
        <SongComments songId={song.id} className="mt-4 rounded-2xl glass-card relative p-4" />
      </div>
    </div>
  )
}
