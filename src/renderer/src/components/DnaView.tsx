import { useEffect, useMemo, useRef, useState } from 'react'
import { BarChart3, ChevronLeft, Copy, Dna, Download, Flame, Loader2, Lock, Play, Share2, X } from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import { useListeningDna } from '../hooks/useListeningDna'
import { useContentMotion } from '../hooks/useContentMotion'
import { DNA_PERIODS, WEEKDAY_NAMES, busiest, dnaPeriodLabel, partOfDay, type DnaPeriod, type ListeningDna } from '../lib/listeningDna'
import { dnaCardBlob, dnaCardFileName, dnaEraColor } from '../lib/dnaCard'
import { formatListeningTime } from '../lib/listeningStats'
import { statsSongToTrack } from '../lib/statsCatalog'
import { copyPngImage } from '../lib/clipboard'
import { eraLabel } from '../lib/eras'
import { shortDate } from './adminShared'
import { ELECTRON_TITLEBAR_CLEARANCE_Y, IS_ELECTRON } from '../lib/platform'
import { GlassSegmented } from './GlassSegmented'
import { glassPillButton } from './glassControls'
import { AlbumArtThumbnail } from './AlbumArtThumbnail'
import { ModalOverlay } from './Modal'

// Listening DNA (/dna): your own profile for a period - the eras you live in,
// how deep you dig, top songs, habits, and tags with the rule behind each.
// Built on the device (lib/listeningDna); private until you press Share.

const pct = (x: number): string => `${Math.round(x * 100)}%`

function Card({ title, children, className = '' }: { title?: string; children: React.ReactNode; className?: string }): JSX.Element {
  return (
    <section className={`glass-card relative rounded-2xl p-4 ${className}`}>
      {title && <h2 className="text-[11px] font-semibold uppercase tracking-widest text-text-muted mb-3">{title}</h2>}
      {children}
    </section>
  )
}

function Fingerprint({ dna, eraImages }: { dna: ListeningDna; eraImages: Map<string, string | null> }): JSX.Element {
  const top = dna.eras[0]
  return (
    <Card>
      <p className="text-text-muted text-xs mb-1">Your top era</p>
      <p className="text-text-primary text-3xl font-bold truncate" title={top ? eraLabel(top.key, true) : undefined}>{top ? eraLabel(top.key, true) : 'Nothing yet'}</p>
      {top && <p className="text-text-muted text-sm mt-0.5">{pct(top.share)} of your plays, across {top.songs.toLocaleString()} {top.songs === 1 ? 'song' : 'songs'}</p>}
      <div className="flex h-5 rounded-full overflow-hidden bg-[var(--fill)] mt-4" role="img" aria-label="Plays by era">
        {dna.eras.map((e) => (
          <span key={e.key} title={`${e.label}: ${pct(e.share)}`} style={{ width: `${e.share * 100}%`, backgroundColor: dnaEraColor(e.key, dna, eraImages) }} />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-3">
        {dna.eras.slice(0, 10).map((e) => (
          <span key={e.key} className="inline-flex items-center gap-1.5 text-xs text-text-secondary">
            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: dnaEraColor(e.key, dna, eraImages) }} />
            {e.label}<span className="text-text-muted tabular-nums">{pct(e.share)}</span>
          </span>
        ))}
      </div>
    </Card>
  )
}

function Depth({ dna }: { dna: ListeningDna }): JSX.Element {
  return (
    <Card title="How deep you dig">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {dna.depth.map((d) => (
          <div key={d.key}>
            <p className="text-text-primary text-2xl font-bold tabular-nums">{pct(d.share)}</p>
            <p className="text-text-secondary text-xs">{d.label}</p>
            <p className="text-text-muted text-[11px] tabular-nums">{d.plays.toLocaleString()} {d.plays === 1 ? 'play' : 'plays'}</p>
            <div className="h-1 rounded-full bg-[var(--fill)] mt-1.5 overflow-hidden">
              <div className="h-full rounded-full bg-accent" style={{ width: `${d.share * 100}%` }} />
            </div>
          </div>
        ))}
      </div>
    </Card>
  )
}

function Tags({ dna }: { dna: ListeningDna }): JSX.Element {
  return (
    <Card title="Tags">
      {dna.tags.length === 0 ? (
        <p className="text-text-muted text-sm">
          {dna.plays < 15 ? 'Tags appear after 15 plays in a period.' : 'No tags this time: your listening is spread out evenly.'}
        </p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {dna.tags.map((t) => (
            <li key={t.id} className="rounded-xl bg-[var(--fill)] px-3 py-2.5">
              <p className="text-text-primary text-sm font-semibold">{t.label}</p>
              <p className="text-text-muted text-xs mt-0.5">{t.why}</p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function TopSongs({ dna }: { dna: ListeningDna }): JSX.Element {
  const playTrack = useStore((s) => s.playTrack)
  const tracks = useMemo(() => dna.top.filter((t) => t.song.path).map((t) => statsSongToTrack(t.song)), [dna.top])
  return (
    <Card title="Top songs">
      {dna.top.length === 0 ? <p className="text-text-muted text-sm">No plays in this period.</p> : (
        <div className="space-y-0.5 -mx-1.5">
          {dna.top.map((t, i) => {
            const track = t.song.path ? statsSongToTrack(t.song) : null
            return (
              <button
                key={t.song.id}
                onClick={() => track ? playTrack(track, tracks) : useStore.getState().setInfoSongId(t.song.id)}
                className="group w-full flex items-center gap-3 px-1.5 py-1.5 rounded-lg text-left hover:bg-[var(--fill)] transition-colors"
              >
                <span className="w-5 text-center text-sm font-semibold tabular-nums text-text-muted">{i + 1}</span>
                <span className="relative w-9 h-9 rounded-md overflow-hidden shrink-0 bg-[var(--fill)]">
                  {track && <AlbumArtThumbnail track={track} size={36} className="rounded-md" />}
                  {track && <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity"><Play size={13} className="text-white" fill="currentColor" /></span>}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-text-primary truncate">{t.song.name}</span>
                  <span className="block text-[11px] text-text-muted truncate">{t.song.era?.name ?? ''}</span>
                </span>
                <span className="text-sm tabular-nums text-text-secondary">{t.plays.toLocaleString()}</span>
              </button>
            )
          })}
        </div>
      )}
    </Card>
  )
}

function Bars({ values, labels, highlight }: { values: number[]; labels: (i: number) => string; highlight: number }): JSX.Element {
  const max = Math.max(1, ...values)
  return (
    <div className="flex items-end gap-[3px] h-20">
      {values.map((v, i) => (
        <span key={i} className="flex-1 flex flex-col justify-end h-full" title={`${labels(i)}: ${v.toLocaleString()} ${v === 1 ? 'play' : 'plays'}`}>
          <span className={`rounded-sm ${i === highlight && v > 0 ? 'bg-accent' : 'bg-[var(--fill-strong)]'}`} style={{ height: `${Math.max(v ? 6 : 2, (v / max) * 100)}%` }} />
        </span>
      ))}
    </div>
  )
}

const hourName = (h: number): string => new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric' })

function Habits({ dna }: { dna: ListeningDna }): JSX.Element {
  const h = dna.habits
  if (h.timedPlays === 0) {
    return <Card title="Habits"><p className="text-text-muted text-sm">Habits show once plays in this period are logged with a time.</p></Card>
  }
  const peakHour = busiest(h.hours)
  const peakDay = busiest(h.weekdays)
  return (
    <Card title="Habits">
      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <p className="text-text-secondary text-sm mb-2">Mostly in the <b className="text-text-primary">{partOfDay(peakHour)}</b>, busiest around {hourName(peakHour)}</p>
          <Bars values={h.hours} labels={hourName} highlight={peakHour} />
          <div className="flex justify-between text-[10px] text-text-muted mt-1"><span>{hourName(0)}</span><span>{hourName(12)}</span><span>{hourName(23)}</span></div>
        </div>
        <div>
          <p className="text-text-secondary text-sm mb-2">Your biggest day is <b className="text-text-primary">{WEEKDAY_NAMES[peakDay]}</b></p>
          <Bars values={h.weekdays} labels={(i) => WEEKDAY_NAMES[i]} highlight={peakDay} />
          <div className="flex justify-between text-[10px] text-text-muted mt-1">{WEEKDAY_NAMES.map((d) => <span key={d}>{d.slice(0, 2)}</span>)}</div>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3 mt-5">
        <div><p className="text-text-primary text-xl font-bold tabular-nums">{h.longestStreak}</p><p className="text-text-muted text-xs">longest streak (days)</p></div>
        <div><p className="text-text-primary text-xl font-bold tabular-nums inline-flex items-center gap-1">{h.currentStreak}{h.currentStreak >= 3 && <Flame size={16} className="text-orange-400" />}</p><p className="text-text-muted text-xs">current streak</p></div>
        <div><p className="text-text-primary text-xl font-bold tabular-nums">{h.activeDays}</p><p className="text-text-muted text-xs">days you listened</p></div>
      </div>
    </Card>
  )
}

function ShareCardModal({ dna, eraImages, onClose }: { dna: ListeningDna; eraImages: Map<string, string | null>; onClose: () => void }): JSX.Element {
  const account = useStore((s) => s.account)
  const name = account && account.username_chosen !== false ? account.username : null
  const [blob, setBlob] = useState<Blob | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState<'copy' | 'share' | null>(null)
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    let revoked = false
    let made: string | null = null
    dnaCardBlob(dna, { name, eraImages }).then((b) => {
      if (revoked) return
      made = URL.createObjectURL(b)
      setBlob(b)
      setUrl(made)
    }).catch((e) => setNote(e instanceof Error ? e.message : 'Could not make the image.'))
    return () => { revoked = true; if (made) URL.revokeObjectURL(made) }
  }, [dna, name, eraImages])

  const fileName = dnaCardFileName(dna)
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  const save = (): void => {
    if (!url) return
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    document.body.appendChild(a)
    a.click()
    a.remove()
  }
  const copy = async (): Promise<void> => {
    if (!blob) return
    setBusy('copy')
    try { await copyPngImage(blob); setNote('Copied the image.') } catch { setNote('Could not copy the image.') } finally { setBusy(null) }
  }
  const share = async (): Promise<void> => {
    if (!blob) return
    setBusy('share')
    try {
      const file = new File([blob], fileName, { type: 'image/png' })
      if (navigator.canShare && !navigator.canShare({ files: [file] })) throw new Error('unsupported')
      await navigator.share({ files: [file], title: 'My listening DNA' })
    } catch (e) {
      if (!(e instanceof Error && e.name === 'AbortError')) setNote('Could not share the image.')
    } finally { setBusy(null) }
  }

  return (
    <ModalOverlay onClose={onClose} standalone zIndexClassName="z-[170]" panelClassName="bg-surface border border-[var(--border)] rounded-2xl shadow-2xl w-full max-w-md max-h-[92vh]">
      {() => (
        <div className="flex flex-col h-full">
          <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
            <h2 className="text-text-primary text-sm font-semibold">Share your DNA</h2>
            <button onClick={onClose} title="Close" aria-label="Close" className="text-text-muted hover:text-text-primary transition-colors"><X size={18} /></button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-5">
            <div className="aspect-[4/5] rounded-xl overflow-hidden bg-[var(--fill)] flex items-center justify-center">
              {url ? <img src={url} alt="Listening DNA card" className="w-full h-full object-contain" /> : <Loader2 size={20} className="animate-spin text-text-muted" />}
            </div>
            <p className="text-text-muted text-xs mt-3">The image is made on this device. Nothing is posted until you save or share it.</p>
            {note && <p className="text-text-secondary text-xs mt-1">{note}</p>}
          </div>
          <div className="flex flex-wrap justify-end gap-2 px-5 py-4 border-t border-[var(--border)]">
            <button onClick={save} disabled={!url} className={`${glassPillButton(false)} flex items-center gap-1.5 disabled:opacity-50`}><Download size={14} />Save</button>
            <button onClick={() => void copy()} disabled={!blob || busy !== null} className={`${glassPillButton(false)} flex items-center gap-1.5 disabled:opacity-50`}><Copy size={14} />Copy</button>
            {canShare && <button onClick={() => void share()} disabled={!blob || busy !== null} className="flex items-center gap-1.5 px-3.5 h-9 rounded-full bg-accent text-white text-sm font-medium disabled:opacity-50"><Share2 size={14} />Share</button>}
          </div>
        </div>
      )}
    </ModalOverlay>
  )
}

export default function DnaView(): JSX.Element {
  const { setActiveView, previousView, appMenuPosition } = useStorePick('setActiveView', 'previousView', 'appMenuPosition')
  const backView = previousView && previousView !== 'dna' ? previousView : 'home'
  const { period, setPeriod, dna, eraImages, loading, progress, nothingEverPlayed } = useListeningDna()
  const [sharing, setSharing] = useState(false)
  const bodyRef = useRef<HTMLDivElement>(null)
  useContentMotion(bodyRef, period, !loading)

  return (
    <div className="flex-1 min-h-0 overflow-y-auto pb-player">
      <div className="w-full max-w-4xl mx-auto px-4 md:px-6 pb-12" style={{ paddingTop: IS_ELECTRON && appMenuPosition !== 'title-bar' ? ELECTRON_TITLEBAR_CLEARANCE_Y : 24 }}>
        <div className="flex items-center gap-3 mb-1">
          <button onClick={() => setActiveView(backView)} title="Back" aria-label="Back" className="p-1 -ml-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-overlay transition-colors shrink-0">
            <ChevronLeft size={18} />
          </button>
          <Dna size={20} className="text-accent shrink-0" />
          <h1 className="text-text-primary text-xl font-bold">Your listening DNA</h1>
          <div className="ml-auto flex items-center gap-2">
            <button onClick={() => setActiveView('stats')} className={glassPillButton(false)} title="Every number, song by song">Wrapped</button>
            <button onClick={() => setActiveView('charts')} className={`${glassPillButton(false)} hidden sm:flex items-center gap-1.5`}><BarChart3 size={14} />Charts</button>
          </div>
        </div>
        <p className="text-text-muted text-sm mb-4 flex items-center gap-1.5"><Lock size={12} />Only you see this. It's worked out on this device from your plays.</p>

        <div className="flex flex-wrap items-center gap-2 mb-4">
          <GlassSegmented<DnaPeriod> ariaLabel="Period" value={period} onChange={setPeriod} options={DNA_PERIODS} />
          <div className="flex-1" />
          <button onClick={() => setSharing(true)} disabled={loading || dna.plays === 0} className="flex items-center gap-1.5 px-3.5 h-9 rounded-full bg-accent text-white text-sm font-medium hover:opacity-90 disabled:opacity-50 transition-opacity">
            <Share2 size={14} />Share card
          </button>
        </div>

        {nothingEverPlayed ? (
          <Card><p className="text-text-muted text-sm py-6 text-center">Play some songs and your DNA fills in here.</p></Card>
        ) : loading && dna.plays === 0 ? (
          <div className="flex items-center justify-center gap-2 py-16 text-text-muted text-sm">
            <Loader2 size={16} className="animate-spin" />
            {progress ? 'Reading your songs…' : 'Loading…'}
          </div>
        ) : (
          <div ref={bodyRef} className="space-y-4">
            <p className="text-text-muted text-xs tabular-nums">
              {dnaPeriodLabel(period)} · <b className="text-text-primary font-medium">{dna.plays.toLocaleString()}</b> plays · <b className="text-text-primary font-medium">{dna.songs.toLocaleString()}</b> songs · <b className="text-text-primary font-medium">{formatListeningTime(dna.seconds)}</b>
              {dna.partialSince && <> · {period === 'all' ? 'habits' : 'counted'} since {shortDate(new Date(dna.partialSince).toISOString())}, when this device started logging plays</>}
            </p>
            {dna.plays === 0 ? (
              <Card><p className="text-text-muted text-sm py-4 text-center">No plays {period === 'month' ? 'this month' : period === 'year' ? 'this year' : 'in the last 30 days'} yet.</p></Card>
            ) : (
              <>
                <Fingerprint dna={dna} eraImages={eraImages} />
                <div className="grid gap-4 md:grid-cols-2">
                  <Depth dna={dna} />
                  <Tags dna={dna} />
                </div>
                <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
                  <TopSongs dna={dna} />
                  <Habits dna={dna} />
                </div>
              </>
            )}
          </div>
        )}
      </div>
      {sharing && <ShareCardModal dna={dna} eraImages={eraImages} onClose={() => setSharing(false)} />}
    </div>
  )
}
