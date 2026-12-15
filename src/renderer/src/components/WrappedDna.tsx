import { useEffect, useState } from 'react'
import { Copy, Dna, Download, Flame, Loader2, Share2, X } from 'lucide-react'
import { useStore } from '../store/useStore'
import { WEEKDAY_NAMES, busiest, partOfDay, type ListeningDna } from '../lib/listeningDna'
import { dnaCardBlob, dnaCardFileName, dnaEraColor } from '../lib/dnaCard'
import { copyPngImage } from '../lib/clipboard'
import { eraLabel } from '../lib/eras'
import { glassPillButton } from './glassControls'
import { ModalOverlay } from './Modal'

// The Your DNA parts of Wrapped (StatsView): the era fingerprint, tags with
// the rule behind each, how deep you dig, habits, and the share card.
// Built on the device (lib/listeningDna); private until you press Share.

const pct = (x: number): string => `${Math.round(x * 100)}%`

export function WrappedCard({ title, action, children, className = '' }: { title?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }): JSX.Element {
  return (
    <section className={`glass-card relative rounded-2xl p-4 min-w-0 ${className}`}>
      {(title || action) && (
        <div className="flex items-baseline justify-between gap-3 mb-3">
          {title && <h2 className="text-[11px] font-semibold uppercase tracking-widest text-text-muted">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function EraFingerprint({ dna, eraImages, className = '' }: { dna: ListeningDna; eraImages: Map<string, string | null>; className?: string }): JSX.Element {
  const top = dna.eras[0]
  return (
    <WrappedCard className={className}>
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
    </WrappedCard>
  )
}

/** Tags (each with its why) and how deep you dig, under one heading. */
export function DnaSection({ dna }: { dna: ListeningDna }): JSX.Element {
  return (
    <section className="glass-card relative rounded-2xl p-4">
      <div className="flex items-baseline justify-between gap-3 flex-wrap mb-3">
        <h2 className="text-text-primary text-lg font-bold flex items-center gap-2"><Dna size={18} className="text-accent" />Your DNA</h2>
        <p className="text-text-muted text-xs">Each tag shows the rule that earned it</p>
      </div>
      {dna.tags.length === 0 ? (
        <p className="text-text-muted text-sm">
          {dna.plays < 15 ? 'Tags appear after 15 plays in a period.' : 'No tags this time: your listening is spread out evenly.'}
        </p>
      ) : (
        <ul className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(230px,1fr))]">
          {dna.tags.map((t) => (
            <li key={t.id} className="rounded-xl bg-[var(--fill)] px-3 py-2.5">
              <p className="text-text-primary text-sm font-semibold">{t.label}</p>
              <p className="text-text-muted text-xs mt-0.5">{t.why}</p>
            </li>
          ))}
        </ul>
      )}
      <h3 className="text-[11px] font-semibold uppercase tracking-widest text-text-muted mt-5 mb-3">How deep you dig</h3>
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
    </section>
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

export function Habits({ dna }: { dna: ListeningDna }): JSX.Element {
  const h = dna.habits
  if (h.timedPlays === 0) {
    return <WrappedCard title="Habits"><p className="text-text-muted text-sm">Habits show once plays in this period are logged with a time.</p></WrappedCard>
  }
  const peakHour = busiest(h.hours)
  const peakDay = busiest(h.weekdays)
  return (
    <WrappedCard title="Habits">
      <p className="text-text-secondary text-sm mb-2">Mostly in the <b className="text-text-primary">{partOfDay(peakHour)}</b>, busiest around {hourName(peakHour)}</p>
      <Bars values={h.hours} labels={hourName} highlight={peakHour} />
      <div className="flex justify-between text-[10px] text-text-muted mt-1"><span>{hourName(0)}</span><span>{hourName(12)}</span><span>{hourName(23)}</span></div>
      <p className="text-text-secondary text-sm mt-5 mb-2">Your biggest day is <b className="text-text-primary">{WEEKDAY_NAMES[peakDay]}</b></p>
      <Bars values={h.weekdays} labels={(i) => WEEKDAY_NAMES[i]} highlight={peakDay} />
      <div className="flex justify-between text-[10px] text-text-muted mt-1">{WEEKDAY_NAMES.map((d) => <span key={d}>{d.slice(0, 2)}</span>)}</div>
      <div className="grid grid-cols-3 gap-3 mt-5 pt-4 border-t border-[var(--border)]">
        <div><p className="text-text-primary text-xl font-bold tabular-nums">{h.longestStreak}</p><p className="text-text-muted text-xs">longest streak (days)</p></div>
        <div><p className="text-text-primary text-xl font-bold tabular-nums inline-flex items-center gap-1">{h.currentStreak}{h.currentStreak >= 3 && <Flame size={16} className="text-orange-400" />}</p><p className="text-text-muted text-xs">current streak</p></div>
        <div><p className="text-text-primary text-xl font-bold tabular-nums">{h.activeDays}</p><p className="text-text-muted text-xs">days you listened</p></div>
      </div>
    </WrappedCard>
  )
}

export function DnaShareCardModal({ dna, eraImages, onClose }: { dna: ListeningDna; eraImages: Map<string, string | null>; onClose: () => void }): JSX.Element {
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
            <h2 className="text-text-primary text-sm font-semibold">Share your Wrapped</h2>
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
