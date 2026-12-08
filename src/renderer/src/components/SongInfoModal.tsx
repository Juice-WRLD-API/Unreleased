import { useEffect, useMemo, useState, CSSProperties, ReactNode } from 'react'
import { ModalOverlay, LockToggle } from './Modal'
import {
  X, Music2, Pencil, Flag,
  Clock, Hash, MicVocal, Music, Wrench, FileText, Piano, MapPin,
  Calendar, CalendarClock, CalendarDays, Droplets, Gauge, Layers,
  GitBranch, Info, StickyNote, Quote, Copy, Download, Loader2, LucideIcon, PictureInPicture2, Minimize2,
  Activity, Music4, ImagePlus, Clapperboard, Play, FolderOpen, Star
} from 'lucide-react'
import { useStore, useStorePick, IS_FLOAT_WINDOW } from '../store/useStore'
import { useDragToDismiss } from '../hooks/useDragToDismiss'
import { useCanEdit } from '../hooks/useChannelRoles'
import { attachToMainWindow, sendPlayerCommand } from '../lib/windowSync'
import { JWApiSong, CATEGORY_LABELS, buildImageUrl, buildStreamUrl, parseDuration, getSongById, resolvePrefCoverUrl } from '../lib/juicewrldApi'
import { isReleasedPath, loadMusicVideoIndex, videoFromPath, videosFor, VIDEO_KIND_LABEL, type MusicVideo } from '../lib/musicVideos'
import { clearMusicVideoDefault, getMusicVideoDefaults, onMusicVideoDefaultsChange, setMusicVideoDefault } from '../lib/musicVideoDefaultsApi'
import { openInFiles } from './SongContextMenu'
import MediaLightbox from './MediaLightbox'
import { versionsEnabled } from '../lib/versionsApi'
import { useVersionEntries } from '../hooks/useSongVersions'
import { formatDuration, displayDate } from '../lib/format'
import { copyCoverImage, saveCoverImage } from '../lib/coverImage'
import SongPrefsSection from './SongPrefsSection'
import SongComments from './SongComments'
import SongRatings from './SongRatings'
import { AnnotatedLyrics } from './LyricAnnotations'
import SongSnippets from './SongSnippets'
import SongCovers from './SongCovers'
import GrailButton from './GrailButton'
import { ListeningPill, MissingFacts, SongLinksCard, SongRelatedRows } from './SongExtras'
import { SongHistory } from './SongHistory'
import { SongGroupBuys } from './groupBuysShared'
import { ProgressiveCover } from './ProgressiveCover'
import BeatCreditLinks, { hasBeatCredits } from './BeatCreditLinks'
import BpmKeyDetails, { hasBpmKey } from './BpmKeyDetails'
import CreditNames from './CreditNames'
import { showAppToast } from '../lib/appToast'

const CATEGORY_COLORS: Record<string, string> = {
  released:          'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
  unreleased:        'bg-blue-500/15 text-blue-400 border-blue-500/25',
  unsurfaced:        'bg-orange-500/15 text-orange-400 border-orange-500/25',
  recording_session: 'bg-purple-500/15 text-purple-400 border-purple-500/25',
}

// One info block styled like the reference design: a squircle icon chip on
// the left, an uppercase tracked label, and the value(s) underneath. The row
// highlights on hover and its values are text-selectable for copying.
function Section({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }): JSX.Element {
  return (
    <div className="group flex gap-3.5 px-3 py-3 -mx-3 rounded-xl border border-transparent hover:border-[var(--border)] hover:bg-surface-raised transition-colors">
      <div className="shrink-0 w-9 h-9 rounded-xl bg-surface-overlay border border-[var(--border)] flex items-center justify-center text-text-muted group-hover:text-text-primary transition-colors">
        <Icon size={15} strokeWidth={1.75} />
      </div>
      <div className="flex-1 min-w-0 pt-0.5">
        <p className="text-[10px] font-semibold uppercase tracking-widest text-text-muted mb-1.5 select-none">{label}</p>
        <div className="select-text cursor-text">{children}</div>
      </div>
    </div>
  )
}

function TextSection({ icon, label, value, mono = false }: {
  icon: LucideIcon
  label: string
  value: string | null | undefined
  mono?: boolean
}): JSX.Element | null {
  if (!value) return null
  return (
    <Section icon={icon} label={label}>
      <p className={`text-text-primary leading-relaxed whitespace-pre-wrap ${mono ? 'text-[11px] font-mono' : 'text-xs'}`}>
        {value}
      </p>
    </Section>
  )
}

// A credit field whose names link to their person pages (People).
function CreditSection({ icon, label, value }: { icon: LucideIcon; label: string; value: string | null | undefined }): JSX.Element | null {
  if (!value) return null
  return (
    <Section icon={icon} label={label}>
      <p className="text-text-primary leading-relaxed whitespace-pre-wrap text-xs">
        <CreditNames value={value} />
      </p>
    </Section>
  )
}

// A "Label: value" line inside a Section that holds several related fields.
function SubVal({ label, value }: { label: string; value: string | null | undefined }): JSX.Element | null {
  if (!value) return null
  return (
    <p className="text-text-primary text-xs leading-relaxed whitespace-pre-wrap">
      <span className="text-text-muted">{label}: </span>{value}
    </p>
  )
}

// The song's official videos in Files (Footage/Youtube): what WRLD plays in place of the visualizer. Listed by title,
// so for a song WRLD hasn't played yet this doesn't say whether a video's sound lines up; it nearly always does.
function MusicVideoSection({ song, onLeave }: { song: JWApiSong; onLeave: () => void }): JSX.Element | null {
  const [videos, setVideos] = useState<MusicVideo[]>([])
  const [watching, setWatching] = useState<number | null>(null)
  // The administrators' default for every player: a video's path, '' for no video, null for none set.
  const [serverDefault, setServerDefault] = useState<string | null>(null)
  const [defaultsTurn, setDefaultsTurn] = useState(0)
  useEffect(() => onMusicVideoDefaultsChange(() => setDefaultsTurn((n) => n + 1)), [])
  const isAdmin = useStore((s) => !!s.account?.is_administrator)
  const released = song.category === 'released' && isReleasedPath(song.path)
  useEffect(() => {
    setVideos([])
    setServerDefault(null)
    if (!released || !song.path) return
    let live = true
    const songPath = song.path
    Promise.all([loadMusicVideoIndex(), getMusicVideoDefaults().catch(() => new Map<string, string>())])
      .then(([map, defaults]) => {
        if (!live) return
        const list = videosFor(map, song.name, 'all')
        const def = defaults.get(songPath) ?? null
        if (def && !list.some((v) => v.path === def)) list.unshift(videoFromPath(def))
        setVideos(list)
        setServerDefault(def)
      })
      .catch(() => { /* no section without the list */ })
    return () => { live = false }
  }, [song.name, song.path, released, defaultsTurn])
  if (!videos.length) return null

  // Optimistic: shown at once, put back with a note if the server says no.
  const setDefault = (next: string | null): void => {
    const before = serverDefault
    setServerDefault(next)
    const job = next === null ? clearMusicVideoDefault(song.id) : setMusicVideoDefault(song.id, next)
    job.then(() => showAppToast(next === null ? 'Back to the automatic video for everyone' : next === '' ? 'No video for everyone' : 'Default video for everyone set', { tone: 'info' }))
      .catch((err) => { setServerDefault(before); showAppToast(`Couldn’t change the default: ${err instanceof Error ? err.message : err}`) })
  }

  const showInFiles = (v: MusicVideo): void => {
    const at = { folder: v.path.split('/').slice(0, -1).join('/'), channel: useStore.getState().channels.find((c) => c.is_primary)?.slug ?? null }
    // A pop-out can't leave its page: the main window opens Files.
    if (IS_FLOAT_WINDOW) {
      sendPlayerCommand('open-in-files', at)
      ;(window as unknown as { electron?: { focusMainWindow?: () => void } }).electron?.focusMainWindow?.()
      return
    }
    openInFiles(at)
    onLeave()
  }
  const icon = 'shrink-0 w-7 h-7 flex items-center justify-center rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-overlay transition-colors'
  return (
    <Section icon={Clapperboard} label={videos.length > 1 ? 'Music Videos' : 'Music Video'}>
      <div className="space-y-1">
        {videos.map((v, i) => (
          <div key={v.path} className="flex items-center gap-2 -mx-1.5 px-1.5 py-0.5 rounded-lg">
            <div className="flex-1 min-w-0">
              <p className="text-text-primary text-xs truncate" title={v.path}>{v.path.split('/').pop()?.replace(/\.[^.]+$/, '')}</p>
              <p className="text-text-muted text-[11px]">{VIDEO_KIND_LABEL[v.kind]}{v.date ? ` · uploaded ${new Date(`${v.date}T12:00:00`).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}` : ''}</p>
            </div>
            {serverDefault === v.path && !isAdmin && <span className="shrink-0 text-[10.5px] font-semibold text-text-muted">Default</span>}
            {isAdmin && (
              <button
                onClick={() => setDefault(serverDefault === v.path ? null : v.path)}
                className={`${icon} ${serverDefault === v.path ? 'text-[var(--accent)] hover:text-[var(--accent)]' : ''}`}
                title={serverDefault === v.path ? 'The default for everyone - click to go back to the automatic pick' : 'Make this the video every player shows for this song'}
                aria-label="Default for everyone"
                aria-pressed={serverDefault === v.path}
              >
                <Star size={14} fill={serverDefault === v.path ? 'currentColor' : 'none'} />
              </button>
            )}
            <button onClick={() => setWatching(i)} className={icon} title="Watch" aria-label="Watch"><Play size={14} /></button>
            <button onClick={() => showInFiles(v)} className={icon} title="Show in Files" aria-label="Show in Files"><FolderOpen size={14} /></button>
          </div>
        ))}
      </div>
      {serverDefault === '' && <p className="mt-1.5 text-text-muted text-[11px]">No video in WRLD for everyone: an administrator turned it off for this song.</p>}
      {isAdmin && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <button
            onClick={() => setDefault(serverDefault === '' ? null : '')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${serverDefault === '' ? 'bg-[rgb(var(--accent-rgb)/0.16)] text-[var(--accent)]' : 'bg-[var(--fill)] text-text-muted hover:text-text-primary'}`}
            title="Every player shows the visualizer for this song instead of a video"
            aria-pressed={serverDefault === ''}
          >
            No video for everyone
          </button>
          {serverDefault !== null && (
            <button onClick={() => setDefault(null)} className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[var(--fill)] text-text-muted hover:text-text-primary transition-colors">
              Use the automatic pick
            </button>
          )}
        </div>
      )}
      {watching !== null && (
        <MediaLightbox
          items={videos.map((v) => ({ url: buildStreamUrl(v.path), type: 'video' as const, name: v.path.split('/').pop() ?? v.path }))}
          index={watching}
          onClose={() => setWatching(null)}
          onNav={setWatching}
        />
      )}
    </Section>
  )
}

interface Props {
  song: JWApiSong | null
  onClose: () => void
  onEdit?: (songId: number) => void
  // Rendered as the sole content of a pop-out BrowserWindow (see FloatApp):
  // the panel fills the window, the hero doubles as the drag handle, and
  // closing closes the OS window (via the caller's onClose).
  floating?: boolean
  // Explicitly render in-app and never auto-redirect to a float window, even
  // when the song-info pop-out is enabled. Used by the main window's global
  // host so "attach" docks here instead of bouncing straight back out.
  docked?: boolean
}

export default function SongInfoModal({ song, onClose, onEdit, floating = false, docked = false }: Props): JSX.Element | null {
  // Desktop: song info lives in its own pop-out window — every existing
  // in-app <SongInfoModal> caller redirects there instead of rendering the
  // overlay, unless the user disabled that pop-out. The overlay is the
  // fallback (and the only path on the web build, and for the pop-out itself,
  // which mounts this with floating=true).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const el = (window as any).electron
  const popoutSongInfo = useStore((s) => s.popoutWindows.songInfo)
  const songPrefs = useStore((s) => s.songPrefs)
  const openReport = useStore((s) => s.openReport)
  const openCoverArtSubmit = useStore((s) => s.openCoverArtSubmit)
  const signedIn = useStore((s) => !!s.account)
  const redirectToFloat = !floating && !docked && !!el?.openFloatWindow && popoutSongInfo
  useEffect(() => {
    if (redirectToFloat && song) {
      el.openFloatWindow('song-info', { songId: song.id })
      onClose()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [redirectToFloat, song?.id])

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

  // "Other versions" - a separate database from juicewrldapi.com (see
  // lib/versionsApi.ts), since that API has no concept of grouping e.g.
  // "Song (v1)" / "(v2)" / "(TV Mix)" together as the same underlying song.
  // Linking/unlinking only happens from the editor (Edit song → Versions) -
  // this view is read-only. Same list and cache as Change version
  // (useVersionEntries), unplayable siblings included.
  const versionEntries = useVersionEntries(versionsEnabled && displaySong ? displaySong.id : null)
  const versions = useMemo(() => versionEntries.entries ?? [], [versionEntries.entries])
  const loadingVersions = versionEntries.loading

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

  if (redirectToFloat || !displaySong) return null

  // The user's per-song override (custom name/cover). Subscribing to the whole
  // map keeps the hero in step when it's edited from the Personalize section
  // below (or another window) - the map's reference only changes on a write,
  // so this modal isn't re-rendering on unrelated store churn.
  const pref = songPrefs[displaySong.id]
  const apiCoverUrl = buildImageUrl(displaySong.image_url)
  const coverUrl = resolvePrefCoverUrl(pref?.cover_url) ?? apiCoverUrl
  const apiPrimaryTitle = displaySong.name
  const primaryTitle = pref?.name || apiPrimaryTitle
  // Every OTHER known title, not just track_titles[1:] - track_titles is an
  // unordered alias list, so its first entry isn't reliably the primary name
  // (see EditorPage's baseline() for the same mismatch). Excluding by value
  // rather than by index keeps a real alias from vanishing off this list just
  // because it happened to sort first.
  const altTitles = (displaySong.track_titles ?? []).filter(t => t && t !== apiPrimaryTitle)
  const duration = formatDuration(parseDuration(displaySong.length), '—')
  const catColor = CATEGORY_COLORS[displaySong.category] ?? 'bg-surface-overlay text-text-muted border-[var(--border)]'
  const catLabel = CATEGORY_LABELS[displaySong.category] ?? displaySong.category

  const hasInstrumentals = displaySong.instrumentals || displaySong.instrumental_names
  const hasSession = displaySong.session_titles || displaySong.session_tracking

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

  let notesDisplay: string | null = null
  if (displaySong.notes) {
    try {
      const parsed = JSON.parse(displaySong.notes)
      if (typeof parsed === 'object' && parsed !== null) {
        notesDisplay = Object.entries(parsed)
          .filter(([, v]) => v)
          .map(([k, v]) => `${k}: ${v}`)
          .join('\n')
      } else {
        notesDisplay = String(parsed)
      }
    } catch {
      notesDisplay = displaySong.notes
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
      floating={floating}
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
        {/* Hero — in a pop-out it doubles as the frameless window's native OS
            drag handle; in-app it's a JS drag handle instead (see
            ModalOverlay) so the modal can be moved around the page. The
            buttons opt back out below or they'd be undraggable/unclickable. */}
        <div
          className={`relative shrink-0 overflow-hidden `}
          style={floating ? ({ WebkitAppRegion: 'drag' } as CSSProperties) : undefined}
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
          <div
            className="absolute top-3 right-3 z-10 flex items-center gap-1.5"
            style={floating ? ({ WebkitAppRegion: 'no-drag' } as CSSProperties) : undefined}
          >
            {!floating && canLock && (
              <LockToggle
                locked={locked}
                onClick={toggleLock}
                className={`w-7 h-7 flex items-center justify-center rounded-full transition-colors ${
                  locked ? 'bg-accent/80 text-white' : 'bg-black/40 text-white/70 hover:text-white'
                }`}
              />
            )}
            {/* Manual pop-out — only when shown in-app on desktop (i.e. the
                Song-info pop-out was turned off); detaches into its own window. */}
            {!floating && el?.openFloatWindow && (
              <button
                onClick={() => { el.openFloatWindow('song-info', { songId: displaySong.id }); onClose() }}
                className="w-7 h-7 flex items-center justify-center rounded-full bg-black/40 text-white/70 hover:text-white transition-colors"
                title="Open in a separate window"
              >
                <PictureInPicture2 size={13} />
              </button>
            )}
            {/* Manual attach — from the pop-out window, dock back into the main
                window (the main window opens its in-app song info). */}
            {floating && (
              <button
                onClick={() => { attachToMainWindow({ view: 'song-info', songId: displaySong.id }); onClose() }}
                className="w-7 h-7 flex items-center justify-center rounded-full bg-black/40 text-white/70 hover:text-white transition-colors"
                title="Dock into main window"
              >
                <Minimize2 size={13} />
              </button>
            )}
            {onEdit ? (
              <button
                onClick={() => { onEdit(displaySong.id); onClose() }}
                className="w-7 h-7 flex items-center justify-center rounded-full bg-black/40 text-white/70 hover:text-white transition-colors"
                title="Suggest an edit"
              >
                <Pencil size={13} />
              </button>
            ) : !signedIn && !floating && (
              <button
                onClick={() => useStore.getState().setShowUserAuth(true)}
                className="w-7 h-7 flex items-center justify-center rounded-full bg-black/40 text-white/70 hover:text-white transition-colors"
                title="Sign in to suggest an edit"
              >
                <Pencil size={13} />
              </button>
            )}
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

          <SongPrefsSection
            songId={displaySong.id}
            apiTitle={apiPrimaryTitle}
            apiImageUrl={apiCoverUrl}
            ownImageRaw={displaySong.image_url}
            ownHasFile={!!displaySong.path}
            versions={versions}
            altTitles={altTitles}
          />

          {/* Alt names as chips right under the hero, like the reference -
              they're also what widens the cover picker's search (see
              SongPrefsSection's altTitles prop). */}
          {altTitles.length > 0 && (
            <div className="px-3 py-3 -mx-3 rounded-xl border border-transparent hover:border-[var(--border)] hover:bg-surface-raised transition-colors">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest text-text-muted mb-2 select-none">
                <Hash size={11} /> Also Known As
              </p>
              <div className="flex flex-wrap gap-1.5">
                {altTitles.map((t) => (
                  <span key={t} className="select-text cursor-text text-xs px-2.5 py-1 rounded-full bg-surface-overlay border border-[var(--border)] text-text-primary">
                    {t}
                  </span>
                ))}
              </div>
            </div>
          )}

          <CreditSection icon={MicVocal} label="Credited Artist(s)" value={displaySong.credited_artists || 'Juice WRLD'} />
          <CreditSection icon={Music} label="Producer(s)" value={displaySong.producers} />
          <CreditSection icon={Wrench} label="Engineer(s)" value={displaySong.engineers} />

          {displaySong.file_names && (
            <Section icon={FileText} label="File Name(s)">
              <p className="text-text-primary text-[11px] font-mono leading-relaxed whitespace-pre-wrap">
                {displaySong.file_names}
              </p>
            </Section>
          )}

          {hasInstrumentals && (
            <Section icon={Piano} label="Instrumental Name(s)">
              {hasBeatCredits(displaySong) ? (
                // Parsed into beat / MIDI / loop / kit / pack, each a Tracker search.
                <BeatCreditLinks song={displaySong} onNavigate={onClose} />
              ) : <div className="space-y-0.5">
                {displaySong.instrumentals && (
                  <p className="text-text-primary text-xs leading-relaxed whitespace-pre-wrap">{displaySong.instrumentals}</p>
                )}
                {displaySong.instrumental_names && displaySong.instrumental_names !== displaySong.instrumentals && (
                  <p className="text-text-primary text-xs leading-relaxed whitespace-pre-wrap">{displaySong.instrumental_names}</p>
                )}
              </div>}
            </Section>
          )}

          <TextSection icon={MapPin} label="Recording Location" value={displaySong.recording_locations} />
          <TextSection icon={Calendar} label="Record Date(s)" value={displaySong.record_dates} />
          <TextSection icon={CalendarClock} label="Preview Date" value={displayDate(displaySong.preview_date)} />
          <TextSection icon={CalendarDays} label="Release Date" value={displayDate(displaySong.release_date)} />
          <TextSection icon={CalendarDays} label="Other Date(s)" value={displaySong.dates} />

          {(displaySong.leak_type || displaySong.date_leaked) && (
            <Section icon={Droplets} label="Leak Info">
              <div className="space-y-0.5">
                <SubVal label="Type" value={displaySong.leak_type} />
                <SubVal label="Date leaked" value={displayDate(displaySong.date_leaked)} />
              </div>
            </Section>
          )}

          <TextSection icon={Gauge} label="Bitrate" value={displaySong.bitrate} />
          {hasBpmKey(displaySong) && (
            <Section icon={Activity} label="Tempo & Key">
              <BpmKeyDetails song={displaySong} />
            </Section>
          )}

          {hasSession && (
            <Section icon={Layers} label="Session">
              <div className="space-y-0.5">
                <SubVal label="Titles" value={displaySong.session_titles} />
                <SubVal label="Tracking" value={displaySong.session_tracking} />
              </div>
            </Section>
          )}

          {versionsEnabled && (
            <Section icon={GitBranch} label="Other Versions">
              {loadingVersions ? (
                <p className="text-text-muted text-xs py-0.5">Loading…</p>
              ) : versions.length === 0 ? (
                <p className="text-text-muted text-xs py-0.5">No other versions linked.</p>
              ) : (
                <div className="space-y-1">
                  {versions.map(({ song: v, meta }) => (
                    <button
                      key={v.id}
                      onClick={() => handleViewVersion(v.id)}
                      className="w-full text-left cursor-pointer hover:bg-surface-overlay rounded-lg px-1.5 py-1 -mx-1.5 transition-colors"
                    >
                      <span className="text-text-primary text-xs truncate block">
                        {v.name}
                        {meta.version && <span className="text-text-muted"> ({meta.version}{meta.versionTitle ? ` - ${meta.versionTitle}` : ''})</span>}
                        {!meta.version && meta.versionTitle && <span className="text-text-muted"> ({meta.versionTitle})</span>}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </Section>
          )}

          <MusicVideoSection song={displaySong} onLeave={onClose} />

          <SongSnippets
            songId={displaySong.id}
            count={displaySong.snippet_count}
            className="px-3 py-3 -mx-3"
          />
          <SongCovers songId={displaySong.id} className="px-3 py-3 -mx-3" />

          <SongLinksCard key={`links-${displaySong.id}`} songId={displaySong.id} className="px-3 py-3 -mx-3" />

          <TextSection icon={Info} label="Additional Info" value={displaySong.additional_information} />
          <TextSection icon={StickyNote} label="Notes" value={notesDisplay} />

          <SongRelatedRows songId={displaySong.id} className="mt-3 pt-4 border-t border-[var(--border)]" />
          <SongHistory songId={displaySong.id} className="mt-3 pt-4 border-t border-[var(--border)]" />

          <SongGroupBuys key={`gb-${displaySong.id}`} songId={displaySong.id} songName={apiPrimaryTitle} className="mt-3 pt-4 border-t border-[var(--border)]" />

          {/* Lines are marked where people annotated them; Annotate writes a note. */}
          <AnnotatedLyrics
            key={`lyr-${displaySong.id}`}
            songId={displaySong.id}
            lyrics={displaySong.lyrics}
            syncedLyrics={displaySong.synced_lyrics}
            className="mt-3 pt-4 border-t border-[var(--border)]"
          />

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

          <button
            onClick={() => openReport({ kind: 'song', songId: displaySong.id, songName: apiPrimaryTitle })}
            className="mt-4 w-full flex items-center justify-center gap-2 py-2 rounded-lg border border-[var(--border)] text-text-muted hover:text-text-primary hover:bg-surface-overlay transition-colors text-xs"
          >
            <Flag size={13} /> Report wrong or missing info / lyrics
          </button>
          {signedIn && (
            <button
              onClick={() => openCoverArtSubmit({ songId: displaySong.id, songName: apiPrimaryTitle, currentCover: displaySong.image_url })}
              className="mt-2 w-full flex items-center justify-center gap-2 py-2 rounded-lg border border-[var(--border)] text-text-muted hover:text-text-primary hover:bg-surface-overlay transition-colors text-xs"
            >
              <ImagePlus size={13} /> Submit cover art
            </button>
          )}

        </div>
      </div>
      )}
    </ModalOverlay>
  )
}

// Main-window-only host for the docked song-info modal. Renders nothing until
// something sets `infoSongId` (only the "attach" flow does — a floating
// song-info window asking to dock back in), then fetches that song and shows
// the modal in-app. `docked` keeps it from bouncing straight back out to a
// float window when the song-info pop-out is enabled.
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
