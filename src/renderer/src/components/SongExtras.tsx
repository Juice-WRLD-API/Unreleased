import { useEffect, useState } from 'react'
import {
  AudioLines, Check, ChevronDown, CircleHelp, ExternalLink, Link2, Loader2, Play, Plus, Trash2, X, Youtube,
} from 'lucide-react'
import { IS_FLOAT_WINDOW, useStorePick } from '../store/useStore'
import { songToTrack, type JWApiSong } from '../lib/juicewrldApi'
import { canPropose } from '../lib/userApi'
import { listeningLabel, useListeningCount } from '../lib/presenceApi'
import {
  FACT_LABELS, PLATFORM_LABELS, addSongLink, compactCount, getSongLinks, getSongRelated, removeSongLink,
  reviewSongLink, songMissingFacts, type FactField, type SongLink, type SongRelated,
} from '../lib/songExtrasApi'
import { attachToMainWindow } from '../lib/windowSync'
import { showAppToast } from '../lib/appToast'
import { AlbumArtThumbnail } from './AlbumArtThumbnail'
import ScrollRow from './ScrollRow'
import { UserName } from './queueMenus'

// The song page extras (docs/33-song-page-extras.md): how many people are on
// the song right now, what its listeners also play, what was recorded the same
// day, the facts it still lacks, and its YouTube/SoundCloud uploads. Shown on
// the song page (TrackView) and in Song info.

const sectionTitle = 'text-[10px] font-semibold uppercase tracking-widest text-text-muted'

/** "3 listening" with a live dot; nothing while nobody is (or the count is unknown). */
export function ListeningPill({ songId, className = '', onDark = false }: {
  songId: number
  className?: string
  /** Over cover art (Song info's header) rather than a page surface. */
  onDark?: boolean
}): JSX.Element | null {
  const n = useListeningCount(songId)
  if (!n) return null
  const tone = onDark
    ? 'bg-black/30 border border-white/15 text-white/80 text-[10px]'
    : 'bg-[var(--fill)] text-text-secondary text-[11px]'
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-medium ${tone} ${className}`}
      title="People playing this song right now"
    >
      <span className="relative flex h-1.5 w-1.5">
        <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 motion-safe:animate-ping" />
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
      </span>
      {listeningLabel(n)}
    </span>
  )
}

/** A row's compact "● 3": only while someone is on the song. Counts the
 *  song only while the row is mounted (on screen). */
export function ListeningDot({ songId }: { songId: number }): JSX.Element | null {
  const n = useListeningCount(songId)
  if (!n) return null
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-400/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-400" title={`${listeningLabel(n)} now`}>
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
      {n.toLocaleString()}
    </span>
  )
}

// --- Missing facts ----------------------------------------------------------

/** "3 facts missing": opens a list, each item opening the song editor on that field. */
export function MissingFacts({ song, className = '', onLeave }: {
  song: JWApiSong
  className?: string
  /** Called before the editor opens (Song info closes itself). */
  onLeave?: () => void
}): JSX.Element | null {
  const { account, openSongEditor, setShowUserAuth } = useStorePick('account', 'openSongEditor', 'setShowUserAuth')
  const [open, setOpen] = useState(false)
  const missing = songMissingFacts(song)
  useEffect(() => { setOpen(false) }, [song.id])
  if (!missing.length) return null

  const signedIn = !!account
  const allowed = canPropose(account)
  const fill = (field: FactField): void => {
    if (!signedIn) { setShowUserAuth(true); return }
    if (!allowed) return
    onLeave?.()
    openSongEditor(song.id, field)
  }

  return (
    <div className={className}>
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 rounded-xl bg-[var(--fill)] px-3 py-2 text-left text-xs text-text-secondary hover:bg-[var(--fill-strong)] transition-colors"
      >
        <CircleHelp size={14} className="shrink-0 text-text-muted" />
        <span className="flex-1">
          <span className="font-semibold text-text-primary">{missing.length} {missing.length === 1 ? 'fact' : 'facts'} missing</span>
          <span className="text-text-muted"> · know one? Suggest it</span>
        </span>
        <ChevronDown size={14} className={`shrink-0 text-text-muted transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="mt-1.5 flex flex-col gap-0.5">
          {missing.map((f) => (
            <button
              key={f}
              onClick={() => fill(f)}
              disabled={signedIn && !allowed}
              className="flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-xs text-text-secondary hover:bg-[var(--fill)] hover:text-text-primary disabled:opacity-50 disabled:hover:bg-transparent transition-colors"
            >
              <span>{FACT_LABELS[f]}</span>
              <span className="text-[11px] text-accent">{signedIn ? (allowed ? 'Add' : '') : 'Sign in'}</span>
            </button>
          ))}
          <p className="px-3 pt-1 text-[11px] text-text-muted">
            {!signedIn
              ? 'Sign in to suggest an edit.'
              : allowed
                ? 'Your edit goes to a trusted member of the team for review.'
                : "Your account can't send edits right now."}
          </p>
        </div>
      )}
    </div>
  )
}

// --- Related songs ----------------------------------------------------------

const isPlayable = (s: JWApiSong): boolean => !!s.path && s.category !== 'unsurfaced'

function RelatedCard({ song, onPick }: { song: JWApiSong; onPick: () => void }): JSX.Element {
  const track = songToTrack(song)
  const playable = isPlayable(song)
  return (
    <button
      onClick={onPick}
      title={playable ? `Play ${song.name}` : `${song.name} (no audio)`}
      className="group w-28 shrink-0 text-left"
    >
      <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-[var(--fill)]">
        <AlbumArtThumbnail track={track} fill res={256} className="h-full w-full" />
        {playable && (
          <span className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition-opacity group-hover:opacity-100">
            <Play size={20} fill="currentColor" className="text-white" />
          </span>
        )}
      </div>
      <p className="mt-1.5 truncate text-xs font-medium text-text-primary">{song.name}</p>
      <p className="truncate text-[11px] text-text-muted">{song.era?.name ?? ''}</p>
    </button>
  )
}

function RelatedRow({ title, songs, note }: { title: string; songs: JWApiSong[]; note?: string }): JSX.Element {
  const { playTrack, setInfoSongId } = useStorePick('playTrack', 'setInfoSongId')
  const pick = (song: JWApiSong): void => {
    if (isPlayable(song)) {
      const queue = songs.filter(isPlayable).map(songToTrack)
      playTrack(songToTrack(song), queue)
      return
    }
    // No audio: show what we know instead.
    if (IS_FLOAT_WINDOW) attachToMainWindow({ view: 'song-info', songId: song.id })
    else setInfoSongId(song.id)
  }
  return (
    <div>
      <div className="mb-2 flex items-baseline gap-2">
        <h3 className={sectionTitle}>{title}</h3>
        {note && <span className="text-[11px] text-text-muted">{note}</span>}
      </div>
      <ScrollRow className="-mx-1 flex gap-3 px-1 pb-1">
        {songs.map((s) => <RelatedCard key={s.id} song={s} onPick={() => pick(s)} />)}
      </ScrollRow>
    </div>
  )
}

function formatRecordedOn(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
}

/** "Listeners also played" and "Recorded the same day", as playable cards. */
export function SongRelatedRows({ songId, className = '' }: { songId: number; className?: string }): JSX.Element | null {
  const [data, setData] = useState<SongRelated | null>(null)
  useEffect(() => {
    setData(null)
    let live = true
    getSongRelated(songId).then((d) => { if (live) setData(d) }, () => {})
    return () => { live = false }
  }, [songId])
  if (!data || (!data.also_played.length && !data.same_day.length)) return null
  return (
    <section className={`flex flex-col gap-4 ${className}`}>
      {data.also_played.length > 0 && <RelatedRow title="Listeners also played" songs={data.also_played} />}
      {data.same_day.length > 0 && (
        <RelatedRow
          title="Recorded the same day"
          songs={data.same_day}
          note={data.recorded_on ? formatRecordedOn(data.recorded_on) : undefined}
        />
      )}
    </section>
  )
}

// --- Video links ------------------------------------------------------------

function PlatformIcon({ platform }: { platform: SongLink['platform'] }): JSX.Element {
  return platform === 'youtube'
    ? <Youtube size={16} className="shrink-0 text-red-500" />
    : <AudioLines size={16} className="shrink-0 text-orange-500" />
}

function linkStatsLine(link: SongLink): string {
  const s = link.stats ?? {}
  if (s.unavailable) return 'No longer available'
  const parts: string[] = []
  if (s.views != null) parts.push(`${compactCount(s.views)} ${link.platform === 'soundcloud' ? 'plays' : 'views'}`)
  if (s.likes != null) parts.push(`${compactCount(s.likes)} likes`)
  if (s.comments != null) parts.push(`${compactCount(s.comments)} comments`)
  return parts.join(' · ')
}

function LinkRow({ link, canReview, onReview, onRemove }: {
  link: SongLink
  canReview: boolean
  onReview: (action: 'approve' | 'reject') => void
  onRemove: () => void
}): JSX.Element {
  const stats = linkStatsLine(link)
  const iconBtn = 'flex h-7 w-7 items-center justify-center rounded-full text-text-muted hover:bg-[var(--fill)] hover:text-text-primary transition-colors'
  return (
    <li className="flex items-center gap-2.5 rounded-xl px-2 py-2 hover:bg-[var(--fill)] transition-colors">
      <PlatformIcon platform={link.platform} />
      <a href={link.url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium text-text-primary">{link.title || link.url}</p>
        <p className="truncate text-[11px] text-text-muted">
          {link.status === 'pending' && <span className="text-amber-400">{link.mine ? 'Waiting for review' : 'Pending'}{stats || link.submitted_by ? ' · ' : ''}</span>}
          {link.status === 'rejected' && <span className="text-red-400">Not added{link.review_notes ? `: ${link.review_notes}` : ''}{stats ? ' · ' : ''}</span>}
          {stats || (link.status === 'approved' ? PLATFORM_LABELS[link.platform] : '')}
          {canReview && link.status === 'pending' && link.submitted_by?.username
            ? <>from <UserName id={link.submitted_by.id} name={link.submitted_by.username} /></> : ''}
        </p>
      </a>
      {canReview && link.status === 'pending' && (
        <>
          <button onClick={() => onReview('approve')} title="Approve" className={iconBtn}><Check size={14} /></button>
          <button onClick={() => onReview('reject')} title="Reject" className={iconBtn}><X size={14} /></button>
        </>
      )}
      {(canReview ? link.status !== 'pending' : link.mine && link.status === 'pending') && (
        <button onClick={onRemove} title={canReview ? 'Remove' : 'Withdraw'} className={iconBtn}><Trash2 size={13} /></button>
      )}
      <a href={link.url} target="_blank" rel="noopener noreferrer" title={`Open on ${PLATFORM_LABELS[link.platform]}`} className={iconBtn}>
        <ExternalLink size={13} />
      </a>
    </li>
  )
}

/** YouTube and SoundCloud uploads of the song, plus "Add a link". */
export function SongLinksCard({ songId, className = '' }: { songId: number; className?: string }): JSX.Element {
  const { account, setShowUserAuth } = useStorePick('account', 'setShowUserAuth')
  const [links, setLinks] = useState<SongLink[] | null>(null)
  const [canReview, setCanReview] = useState(false)
  const [error, setError] = useState(false)
  const [adding, setAdding] = useState(false)
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const accountId = account?.id ?? null

  useEffect(() => {
    setLinks(null)
    setError(false)
    setAdding(false)
    setNotice(null)
    const ctl = new AbortController()
    getSongLinks(songId, ctl.signal)
      .then((r) => { setLinks(r.results); setCanReview(r.can_review) })
      .catch((e) => { if (!ctl.signal.aborted) { setError(true); console.warn('song links', e) } })
    return () => ctl.abort()
  }, [songId, accountId])

  const submit = async (): Promise<void> => {
    if (!url.trim() || busy) return
    setBusy(true)
    setFormError(null)
    try {
      const link = await addSongLink(songId, url.trim())
      setLinks((prev) => [link, ...(prev ?? []).filter((l) => l.id !== link.id)])
      setUrl('')
      setAdding(false)
      setNotice(link.status === 'approved' ? 'Link added.' : 'Thanks. A trusted member of the team will review it.')
    } catch (e) {
      setFormError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  // Quick and low-risk: the row changes at once and comes back if the server says no.
  const review = (link: SongLink, action: 'approve' | 'reject'): void => {
    const before = links
    const status: SongLink['status'] = action === 'approve' ? 'approved' : 'rejected'
    setLinks((prev) => (prev ?? []).map((l) => (l.id === link.id ? { ...l, status } : l))
      .filter((l) => l.status !== 'rejected' || l.mine))
    reviewSongLink(link.id, action).catch((e) => {
      setLinks(before)
      showAppToast(`Couldn't ${action} that link: ${e instanceof Error ? e.message : e}`)
    })
  }

  const remove = (link: SongLink): void => {
    const before = links
    setLinks((prev) => (prev ?? []).filter((l) => l.id !== link.id))
    removeSongLink(link.id).catch((e) => {
      setLinks(before)
      showAppToast(`Couldn't remove that link: ${e instanceof Error ? e.message : e}`)
    })
  }

  const allowed = canPropose(account)

  return (
    <section className={className}>
      <div className="mb-2 flex items-center gap-2">
        <Link2 size={14} className="text-text-muted" />
        <h3 className={`${sectionTitle} flex-1`}>Uploads{links && links.length ? ` (${links.filter((l) => l.status === 'approved').length})` : ''}</h3>
        {!adding && (
          <button
            onClick={() => {
              setNotice(null)
              if (!account) { setShowUserAuth(true); return }
              setAdding(true)
            }}
            disabled={!!account && !allowed}
            title={account ? (allowed ? 'Add a YouTube or SoundCloud link' : "Your account can't send edits right now") : 'Sign in to add a link'}
            className="flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium text-text-muted hover:bg-[var(--fill)] hover:text-text-primary disabled:opacity-50 transition-colors"
          >
            <Plus size={12} /> Add a link
          </button>
        )}
      </div>

      {adding && (
        <form
          onSubmit={(e) => { e.preventDefault(); void submit() }}
          className="mb-2 flex flex-col gap-1.5"
        >
          <div className="flex gap-1.5">
            <input
              autoFocus
              value={url}
              onChange={(e) => { setUrl(e.target.value); setFormError(null) }}
              placeholder="YouTube or SoundCloud link"
              className="min-w-0 flex-1 rounded-lg bg-[var(--fill)] px-3 py-1.5 text-xs text-text-primary placeholder:text-text-muted outline-none focus:bg-[var(--fill-strong)]"
            />
            <button
              type="submit"
              disabled={busy || !url.trim()}
              className="flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50"
            >
              {busy ? <Loader2 size={12} className="animate-spin" /> : 'Add'}
            </button>
            <button type="button" onClick={() => { setAdding(false); setFormError(null) }} title="Cancel" className="rounded-lg px-2 text-text-muted hover:text-text-primary">
              <X size={14} />
            </button>
          </div>
          {formError && <p className="text-[11px] text-red-400">{formError}</p>}
        </form>
      )}

      {notice && <p className="mb-2 text-[11px] text-text-muted">{notice}</p>}

      {error ? (
        <p className="py-2 text-xs text-text-muted">Couldn't load uploads.</p>
      ) : !links ? (
        <div className="flex items-center gap-2 py-2 text-xs text-text-muted"><Loader2 size={13} className="animate-spin" /> Loading uploads…</div>
      ) : links.length === 0 ? (
        <p className="py-1 text-xs text-text-muted">No YouTube or SoundCloud uploads linked yet.</p>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {links.map((l) => (
            <LinkRow key={l.id} link={l} canReview={canReview} onReview={(a) => review(l, a)} onRemove={() => remove(l)} />
          ))}
        </ul>
      )}
    </section>
  )
}
