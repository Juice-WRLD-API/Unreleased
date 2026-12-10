import { useEffect, useMemo, useState, ReactNode } from 'react'
import {
  Hash, MicVocal, Music, Wrench, FileText, Piano, MapPin,
  Calendar, CalendarClock, CalendarDays, Droplets, Gauge, Layers,
  GitBranch, Info, StickyNote, Quote, LucideIcon, Flag, ImagePlus,
  Activity, Clapperboard, Play, FolderOpen, Star
} from 'lucide-react'
import { useStore, IS_FLOAT_WINDOW } from '../store/useStore'
import { sendPlayerCommand } from '../lib/windowSync'
import { JWApiSong, buildImageUrl, buildStreamUrl } from '../lib/juicewrldApi'
import { isReleasedPath, loadMusicVideoIndex, videoFromPath, videosFor, VIDEO_KIND_LABEL, type MusicVideo } from '../lib/musicVideos'
import { clearMusicVideoDefault, getMusicVideoDefaults, onMusicVideoDefaultsChange, setMusicVideoDefault } from '../lib/musicVideoDefaultsApi'
import { openInFiles } from './SongContextMenu'
import MediaLightbox from './MediaLightbox'
import { versionsEnabled } from '../lib/versionsApi'
import { useVersionEntries } from '../hooks/useSongVersions'
import { displayDate } from '../lib/format'
import SongPrefsSection from './SongPrefsSection'
import { SongLinksCard } from './SongExtras'
import BeatCreditLinks, { hasBeatCredits } from './BeatCreditLinks'
import BpmKeyDetails, { hasBpmKey } from './BpmKeyDetails'
import CreditNames from './CreditNames'
import { showAppToast } from '../lib/appToast'

// The song's facts, shared by Song info (SongInfoModal) and the song page
// (TrackView), so the two never drift apart: Song info shows them in one
// column, the page beside its community column.

// One info block: a squircle icon chip on the left, an uppercase tracked
// label, and the value(s) underneath. The row highlights on hover and its
// values are text-selectable for copying.
export function Section({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }): JSX.Element {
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

/** Every title the song is known by besides its own name. `track_titles` is
 *  an unordered alias list, so its first entry isn't reliably the primary
 *  name: exclude by value, not by index. */
export function altTitlesOf(song: JWApiSong): string[] {
  return (song.track_titles ?? []).filter((t) => t && t !== song.name)
}

function notesText(notes: string | null | undefined): string | null {
  if (!notes) return null
  try {
    const parsed = JSON.parse(notes)
    if (typeof parsed === 'object' && parsed !== null) {
      return Object.entries(parsed)
        .filter(([, v]) => v)
        .map(([k, v]) => `${k}: ${v}`)
        .join('\n')
    }
    return String(parsed)
  } catch {
    return notes
  }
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

/** Personalize, credits, files, dates, tempo and key, versions, videos,
 *  links and notes. `onOpenVersion` shows a linked version (Song info swaps
 *  it in place, the page opens that version's page); `onLeave` runs when a
 *  link takes the listener to another page. */
export function SongFacts({ song, onLeave, onOpenVersion }: {
  song: JWApiSong
  onLeave: () => void
  onOpenVersion: (songId: number) => void
}): JSX.Element {
  // "Other versions" - a separate database from juicewrldapi.com (see
  // lib/versionsApi.ts), since that API has no concept of grouping e.g.
  // "Song (v1)" / "(v2)" / "(TV Mix)" together as the same underlying song.
  // Linking/unlinking only happens from the editor (Edit song → Versions) -
  // this view is read-only. Same list and cache as Change version
  // (useVersionEntries), unplayable siblings included.
  const versionEntries = useVersionEntries(versionsEnabled ? song.id : null)
  const versions = useMemo(() => versionEntries.entries ?? [], [versionEntries.entries])
  const loadingVersions = versionEntries.loading

  const altTitles = altTitlesOf(song)
  const hasInstrumentals = song.instrumentals || song.instrumental_names
  const hasSession = song.session_titles || song.session_tracking

  return (
    <>
      <SongPrefsSection
        songId={song.id}
        apiTitle={song.name}
        apiImageUrl={buildImageUrl(song.image_url)}
        ownImageRaw={song.image_url}
        ownHasFile={!!song.path}
        versions={versions}
        altTitles={altTitles}
      />

      {/* Alt names as chips - they're also what widens the cover picker's
          search (see SongPrefsSection's altTitles prop). */}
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

      <CreditSection icon={MicVocal} label="Credited Artist(s)" value={song.credited_artists || 'Juice WRLD'} />
      <CreditSection icon={Music} label="Producer(s)" value={song.producers} />
      <CreditSection icon={Wrench} label="Engineer(s)" value={song.engineers} />

      {song.file_names && (
        <Section icon={FileText} label="File Name(s)">
          <p className="text-text-primary text-[11px] font-mono leading-relaxed whitespace-pre-wrap">
            {song.file_names}
          </p>
        </Section>
      )}

      {hasInstrumentals && (
        <Section icon={Piano} label="Instrumental Name(s)">
          {hasBeatCredits(song) ? (
            // Parsed into beat / MIDI / loop / kit / pack, each a Tracker search.
            <BeatCreditLinks song={song} onNavigate={onLeave} />
          ) : <div className="space-y-0.5">
            {song.instrumentals && (
              <p className="text-text-primary text-xs leading-relaxed whitespace-pre-wrap">{song.instrumentals}</p>
            )}
            {song.instrumental_names && song.instrumental_names !== song.instrumentals && (
              <p className="text-text-primary text-xs leading-relaxed whitespace-pre-wrap">{song.instrumental_names}</p>
            )}
          </div>}
        </Section>
      )}

      <TextSection icon={MapPin} label="Recording Location" value={song.recording_locations} />
      <TextSection icon={Calendar} label="Record Date(s)" value={song.record_dates} />
      <TextSection icon={CalendarClock} label="Preview Date" value={displayDate(song.preview_date)} />
      <TextSection icon={CalendarDays} label="Release Date" value={displayDate(song.release_date)} />
      <TextSection icon={CalendarDays} label="Other Date(s)" value={song.dates} />

      {(song.leak_type || song.date_leaked) && (
        <Section icon={Droplets} label="Leak Info">
          <div className="space-y-0.5">
            <SubVal label="Type" value={song.leak_type} />
            <SubVal label="Date leaked" value={displayDate(song.date_leaked)} />
          </div>
        </Section>
      )}

      <TextSection icon={Gauge} label="Bitrate" value={song.bitrate} />
      {hasBpmKey(song) && (
        <Section icon={Activity} label="Tempo & Key">
          <BpmKeyDetails song={song} />
        </Section>
      )}

      {hasSession && (
        <Section icon={Layers} label="Session">
          <div className="space-y-0.5">
            <SubVal label="Titles" value={song.session_titles} />
            <SubVal label="Tracking" value={song.session_tracking} />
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
                  onClick={() => onOpenVersion(v.id)}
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

      <MusicVideoSection song={song} onLeave={onLeave} />

      <SongLinksCard key={`links-${song.id}`} songId={song.id} className="px-3 py-3 -mx-3" />
      <TextSection icon={Info} label="Additional Info" value={song.additional_information} />
      <TextSection icon={StickyNote} label="Notes" value={notesText(song.notes)} />
    </>
  )
}

// Lines the song page shows before "Show all lyrics".
const FOLDED_LINES = 12

/** `fold` (the song page) shows the first lines with a button for the rest,
 *  so a long song doesn't push everything under it far down the page. */
export function SongLyrics({ song, fold = false }: { song: JWApiSong; fold?: boolean }): JSX.Element | null {
  const [open, setOpen] = useState(false)
  useEffect(() => { setOpen(false) }, [song.id])
  if (!song.lyrics) return null
  const lines = song.lyrics.split('\n')
  const folded = fold && !open && lines.length > FOLDED_LINES + 3
  return (
    <Section icon={Quote} label="Lyrics">
      <pre className="text-text-secondary text-xs leading-relaxed whitespace-pre-wrap font-sans">
        {folded ? lines.slice(0, FOLDED_LINES).join('\n') : song.lyrics}
      </pre>
      {fold && lines.length > FOLDED_LINES + 3 && (
        <button
          onClick={() => setOpen((o) => !o)}
          className="mt-2 text-accent text-xs font-medium hover:opacity-80 transition-opacity"
        >
          {open ? 'Show less' : `Show all lyrics (${lines.length} lines)`}
        </button>
      )}
    </Section>
  )
}

/** Report wrong info, and (signed in) submit cover art. */
export function SongReportButtons({ song }: { song: JWApiSong }): JSX.Element {
  const openReport = useStore((s) => s.openReport)
  const openCoverArtSubmit = useStore((s) => s.openCoverArtSubmit)
  const signedIn = useStore((s) => !!s.account)
  return (
    <>
      <button
        onClick={() => openReport({ kind: 'song', songId: song.id, songName: song.name })}
        className="mt-4 w-full flex items-center justify-center gap-2 py-2 rounded-lg border border-[var(--border)] text-text-muted hover:text-text-primary hover:bg-surface-overlay transition-colors text-xs"
      >
        <Flag size={13} /> Report wrong or missing info / lyrics
      </button>
      {signedIn && (
        <button
          onClick={() => openCoverArtSubmit({ songId: song.id, songName: song.name, currentCover: song.image_url })}
          className="mt-2 w-full flex items-center justify-center gap-2 py-2 rounded-lg border border-[var(--border)] text-text-muted hover:text-text-primary hover:bg-surface-overlay transition-colors text-xs"
        >
          <ImagePlus size={13} /> Submit cover art
        </button>
      )}
    </>
  )
}
