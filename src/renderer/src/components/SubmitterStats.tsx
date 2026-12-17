// The submitter's record on a review card: a small badge in the card's header
// (acceptance rate and trust level) and a panel in the open card with the
// breakdown. Data: lib/submitterStatsApi.ts.
import type { MouseEvent as ReactMouseEvent } from 'react'
import { ShieldAlert, ShieldCheck, ShieldQuestion, Sparkles } from 'lucide-react'
import { useSubmitterStats, type SubmitterStats, type TrustLevel } from '../lib/submitterStatsApi'
import { CardLabel } from './adminQueue'

const LEVEL: Record<TrustLevel, { label: string; text: string; dot: string; bg: string }> = {
  trusted: { label: 'Trusted', text: 'text-sky-400', dot: 'bg-sky-400', bg: 'bg-sky-500/10' },
  high: { label: 'Reliable', text: 'text-emerald-400', dot: 'bg-emerald-400', bg: 'bg-emerald-500/10' },
  medium: { label: 'Mixed record', text: 'text-amber-400', dot: 'bg-amber-400', bg: 'bg-amber-500/10' },
  low: { label: 'Often rejected', text: 'text-red-400', dot: 'bg-red-400', bg: 'bg-red-500/10' },
  new: { label: 'New submitter', text: 'text-text-secondary', dot: 'bg-zinc-400', bg: 'bg-[var(--fill)]' },
  blocked: { label: 'Blocked', text: 'text-red-400', dot: 'bg-red-500', bg: 'bg-red-500/15' },
}

function pct(rate: number | null): string {
  return rate == null ? '–' : `${Math.round(rate * 100)}%`
}

function accountAge(iso: string | null): string | null {
  if (!iso) return null
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  if (!Number.isFinite(days) || days < 0) return null
  if (days < 1) return 'joined today'
  if (days < 60) return `joined ${days} day${days === 1 ? '' : 's'} ago`
  const months = Math.floor(days / 30.4)
  if (months < 24) return `joined ${months} months ago`
  return `joined ${Math.floor(days / 365)} years ago`
}

function badgeTitle(s: SubmitterStats): string {
  const l = LEVEL[s.trust.level] ?? LEVEL.new
  return [`${l.label} · trust ${s.trust.score}/100`, ...s.trust.reasons].join('\n')
}

/** For a card's `meta` row (inside the header button, so no buttons here). */
export function SubmitterBadge({ userId }: { userId: number | null | undefined }): JSX.Element | null {
  const s = useSubmitterStats(userId)
  if (!s) return null
  const l = LEVEL[s.trust.level] ?? LEVEL.new
  return (
    <span title={badgeTitle(s)}
      className={`inline-flex items-center gap-1.5 px-1.5 py-px rounded-full text-[10px] font-semibold ${l.bg} ${l.text}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${l.dot}`} />
      {s.reviewed ? `${pct(s.acceptance_rate)} accepted` : l.label}
      {s.reviewed > 0 && <span className="font-normal opacity-80">· {s.reviewed}</span>}
    </span>
  )
}

function LevelIcon({ level }: { level: TrustLevel }): JSX.Element {
  const cls = 'shrink-0'
  if (level === 'trusted' || level === 'high') return <ShieldCheck size={16} className={cls} />
  if (level === 'low' || level === 'blocked') return <ShieldAlert size={16} className={cls} />
  if (level === 'new') return <Sparkles size={16} className={cls} />
  return <ShieldQuestion size={16} className={cls} />
}

/** Approved / reversed / rejected as one bar. */
function OutcomeBar({ approved, rejected, reversed }: { approved: number; rejected: number; reversed: number }): JSX.Element | null {
  const total = approved + rejected + reversed
  if (!total) return null
  const seg = (n: number, cls: string): JSX.Element | null =>
    n ? <span className={cls} style={{ flexGrow: n, flexBasis: 0 }} /> : null
  return (
    <div className="flex h-1.5 rounded-full overflow-hidden bg-[var(--fill)] gap-px">
      {seg(approved, 'bg-emerald-400')}
      {seg(reversed, 'bg-zinc-500')}
      {seg(rejected, 'bg-red-400')}
    </div>
  )
}

/** The submitter's record, for the open card. */
export function SubmitterPanel({ userId, name, onNameMenu }: {
  userId: number | null | undefined
  name?: string | null
  /** Opens a menu for the submitter (click or right-click on the name). */
  onNameMenu?: (e: ReactMouseEvent) => void
}): JSX.Element | null {
  const s = useSubmitterStats(userId)
  if (!userId) return null
  if (s === undefined) {
    return (
      <div>
        <CardLabel>Submitter</CardLabel>
        <div className="h-[74px] rounded-xl bg-[var(--fill)] animate-pulse" />
      </div>
    )
  }
  if (!s) return null
  const l = LEVEL[s.trust.level] ?? LEVEL.new
  const who = name || s.username || 'This account'
  const age = accountAge(s.date_joined)
  const r = s.recent
  const kinds = s.by_kind.filter((k) => k.reviewed + k.pending > 0)

  return (
    <div>
      <CardLabel>Submitter</CardLabel>
      <div className="rounded-xl bg-[var(--fill)] px-3.5 py-3 space-y-2.5">
        <div className="flex items-start gap-2.5">
          <span className={`mt-px inline-flex items-center justify-center w-7 h-7 rounded-full ${l.bg} ${l.text}`}>
            <LevelIcon level={s.trust.level} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-text-primary">
              {onNameMenu ? (
                <button type="button" onClick={onNameMenu}
                  onContextMenu={(e) => { e.preventDefault(); onNameMenu(e) }}
                  className="font-semibold hover:underline">{who}</button>
              ) : <span className="font-semibold">{who}</span>}
              <span className={`ml-2 font-semibold ${l.text}`}>{l.label}</span>
              <span className="ml-1.5 text-text-muted">· trust {s.trust.score}/100</span>
            </p>
            <p className="text-[11px] text-text-muted">
              {s.reviewed
                ? <><span className="text-text-secondary font-semibold">{pct(s.acceptance_rate)}</span> accepted · {s.approved} approved, {s.rejected} rejected{s.reversed ? `, ${s.reversed} reversed` : ''}</>
                : 'Nothing reviewed yet'}
              {s.pending > 0 && ` · ${s.pending} waiting`}
            </p>
          </div>
          {r.reviewed > 0 && r.reviewed !== s.reviewed && (
            <div className="shrink-0 text-right" title={`Proposals reviewed in the last ${r.days} days`}>
              <p className="text-xs font-semibold text-text-secondary">{pct(r.rate)}</p>
              <p className="text-[10px] text-text-muted">last {r.days}d · {r.reviewed}</p>
            </div>
          )}
        </div>

        <OutcomeBar approved={s.approved} rejected={s.rejected} reversed={s.reversed} />

        {kinds.length > 1 && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-text-muted">
            {kinds.map((k) => (
              <span key={k.kind} title={`${k.approved} approved, ${k.rejected} rejected${k.reversed ? `, ${k.reversed} reversed` : ''}${k.pending ? `, ${k.pending} waiting` : ''}`}>
                {k.label} <span className="text-text-secondary font-medium">{k.reviewed ? pct(k.rate) : '–'}</span>
                <span className="opacity-70"> ({k.reviewed})</span>
              </span>
            ))}
          </div>
        )}

        {(() => {
          // Leave out reasons the panel already shows (counts, age, the trusted label).
          const extra = s.trust.reasons.filter((t) =>
            !/reviewed approved$|^Nothing reviewed yet$|^Account is \d+ days? old$|^Administrator$|^Trusted account$/.test(t))
          const facts = [age, s.auto_approve ? 'auto-approve on' : null, ...extra].filter(Boolean) as string[]
          if (!facts.length) return null
          return <p className="text-[11px] text-text-muted">{facts.join(' · ')}</p>
        })()}
      </div>
    </div>
  )
}
