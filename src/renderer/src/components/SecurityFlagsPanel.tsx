// The Flags view of Admin -> IP blocklist: traffic the server thinks is an attack (backend accounts/ip_flags.py), each
// with the addresses behind it to block or dismiss. Automatic blocking is per rule and off until switched on here.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Ban, Globe, Loader2, LogOut, Route, ShieldAlert, SlidersHorizontal, UserRound } from 'lucide-react'
import {
  BLOCK_DURATIONS, getSecurityFlag, getSecurityFlags, reviewSecurityFlag, updateSecurityFlagSettings, windowText,
  type SecurityFlag, type SecurityFlagList, type SecurityFlagSettings, type SecurityFlagStatus,
} from '../lib/ipBlocklistApi'
import { errorMessage } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { relativeTime } from './adminShared'
import { Toggle } from './SettingsRow'
import ThemedSelect from './ThemedSelect'
import {
  ADMIN_BTN, ADMIN_FIELD, CardLabel, CardThumb, PageSection, Pane, QueueCard, QueueEmpty, QueueError, QueueFilter, QueueList,
  RefreshButton, ReviewedLine, ReverseButton, useQueueKeys, useQueueOpen,
} from './adminQueue'

const REFRESH_MS = 30_000
const LIST_LIMIT = 100
const field = ADMIN_FIELD.replace('w-full ', '')

const FILTERS: { id: SecurityFlagStatus; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'blocked', label: 'Blocked' },
  { id: 'dismissed', label: 'Dismissed' },
]
const SEVERITY = {
  high: { label: 'High', tone: 'text-red-400', bg: 'bg-red-500/15 text-red-400' },
  medium: { label: 'Medium', tone: 'text-amber-400', bg: 'bg-amber-500/15 text-amber-400' },
  low: { label: 'Low', tone: 'text-text-muted', bg: '' },
} as const
const SUBJECT_ICON = { ip: Globe, account: UserRound, route: Route } as const

const num = (n: number): string => n.toLocaleString()
const plural = (n: number, one: string, many: string): string => `${num(n)} ${n === 1 ? one : many}`
const durationValue = (hours: number | null): string => (hours === null ? 'never' : String(hours))
const hoursOf = (v: string): number | null => (v === 'never' ? null : Number(v))

/** The offered lengths, plus the saved one when it was set to something else (terminal, API). */
function durationOptions(hours: number, withNever: boolean): { value: string; label: string }[] {
  const list = BLOCK_DURATIONS.filter((d) => withNever || d.hours !== null).map((d) => ({ value: durationValue(d.hours), label: d.label }))
  return list.some((d) => d.value === String(hours)) ? list : [{ value: String(hours), label: `${hours} hours` }, ...list]
}

const flagId = (f: SecurityFlag): number => f.id

export default function SecurityFlagsPanel({ onOpenCount, onBlocked }: {
  onOpenCount: (n: number) => void
  /** Addresses went onto the blocklist, so its list is out of date. */
  onBlocked: () => void
}): JSX.Element {
  const [status, setStatus] = useState<SecurityFlagStatus>('open')
  const [data, setData] = useState<SecurityFlagList | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [hours, setHours] = useState<string | null>(null)
  /** The flag whose "Sign out everywhere" waits for a second click. */
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const root = useRef<HTMLDivElement>(null)
  // Only the newest request may set the list: a slow refresh must not bring back a flag reviewed meanwhile.
  const turn = useRef(0)

  const load = useCallback(async (quiet = false): Promise<void> => {
    const mine = ++turn.current
    if (!quiet) setLoading(true)
    try {
      const next = await getSecurityFlags({ status, limit: LIST_LIMIT })
      if (mine !== turn.current) return
      // Keep the full address list of a flag someone expanded.
      setData((prev) => ({
        ...next,
        flags: next.flags.map((f) => {
          const old = prev?.flags.find((p) => p.id === f.id)
          return old && old.places.length > f.places.length && old.last_seen === f.last_seen ? { ...f, places: old.places } : f
        }),
      }))
      setError(null)
      onOpenCount(next.open)
    } catch (e) {
      if (mine === turn.current && !quiet) setError(errorMessage(e, 'Could not load the security flags.'))
    } finally { if (mine === turn.current) setLoading(false) }
  }, [status, onOpenCount])

  useEffect(() => {
    setData((d) => d && { ...d, flags: [], total: 0 })
    void load()
  }, [load])

  useEffect(() => {
    const timer = setInterval(() => {
      // The tab stays mounted while hidden.
      if (!document.hidden && root.current?.getClientRects().length) void load(true)
    }, REFRESH_MS)
    return () => clearInterval(timer)
  }, [load])

  const flags = data?.flags ?? []
  const [openId, setOpenId] = useQueueOpen(flags, flagId)
  useQueueKeys(flags.map(flagId), openId, setOpenId, root)

  const settings = data?.settings
  const duration = hours ?? String(settings?.block_hours ?? 24)

  const replace = (flag: SecurityFlag): void => setData((d) => d && {
    ...d,
    flags: flag.status === status ? d.flags.map((f) => (f.id === flag.id ? flag : f)) : d.flags.filter((f) => f.id !== flag.id),
  })

  const changeOpen = (by: number): void => {
    const open = Math.max(0, (data?.open ?? 0) + by)
    setData((d) => d && { ...d, open })
    onOpenCount(open)
  }

  const block = async (flag: SecurityFlag, addresses?: string[]): Promise<void> => {
    if (busy) return
    setBusy(`${flag.id}:${addresses?.[0] ?? 'all'}`)
    turn.current++
    try {
      const r = await reviewSecurityFlag(flag.id, { action: 'block', hours: hoursOf(duration), ...(addresses ? { addresses } : {}) })
      turn.current++
      replace(r.flag)
      if (r.flag.status !== 'open' && flag.status === 'open') changeOpen(-1)
      if (r.blocked.length) onBlocked()
      const why = r.skipped[0]?.why ?? ''
      if (!r.blocked.length) showAppToast(`Nothing was blocked. ${why}`.trim(), { tone: 'error' })
      else {
        const left = r.skipped.length ? ` Left out ${num(r.skipped.length)}: ${why}` : ''
        showAppToast(`Blocked ${plural(r.blocked.length, 'address', 'addresses')}.${left}`, { tone: 'info' })
      }
    } catch (e) {
      showAppToast(`Couldn't block: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
    } finally { setBusy(null); setLoading(false) }
  }

  // Dismissing is quick and can be undone, so the card goes at once and comes back if the server refuses.
  const move = async (flag: SecurityFlag, action: 'dismiss' | 'reopen'): Promise<void> => {
    const before = data
    turn.current++
    setLoading(false)
    replace({ ...flag, status: action === 'reopen' ? 'open' : 'dismissed' })
    changeOpen(action === 'reopen' ? 1 : -1)
    try {
      await reviewSecurityFlag(flag.id, { action })
      turn.current++
    } catch (e) {
      setData(before)
      onOpenCount(before?.open ?? 0)
      showAppToast(`Couldn't ${action} it: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
    }
  }

  const endSessions = async (flag: SecurityFlag): Promise<void> => {
    if (busy) return
    if (confirmId !== flag.id) { setConfirmId(flag.id); return }
    setConfirmId(null)
    setBusy(`${flag.id}:sessions`)
    turn.current++
    try {
      const r = await reviewSecurityFlag(flag.id, { action: 'end_sessions' })
      turn.current++
      replace(r.flag)
      showAppToast(`Signed ${flag.subject} out of ${plural(r.sessions ?? 0, 'session', 'sessions')}.`, { tone: 'info' })
    } catch (e) {
      showAppToast(`Couldn't sign them out: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
    } finally { setBusy(null); setLoading(false) }
  }

  const expand = async (flag: SecurityFlag): Promise<void> => {
    setBusy(`${flag.id}:expand`)
    try { replace(await getSecurityFlag(flag.id)) }
    catch (e) { showAppToast(`Couldn't load the addresses: ${errorMessage(e, 'request failed')}`, { tone: 'error' }) }
    finally { setBusy(null) }
  }

  const saveSettings = async (change: Parameters<typeof updateSecurityFlagSettings>[0]): Promise<void> => {
    if (!settings) return
    const before = settings
    const put = (s: SecurityFlagSettings): void => setData((d) => d && { ...d, settings: s })
    const { options, ...rest } = change
    put({ ...settings, ...rest, ...(options ? { options: settings.options?.map((o) => ({ ...o, on: options.includes(o.id) })) } : {}) })
    try { put(await updateSecurityFlagSettings(change)) }
    catch (e) {
      put(before)
      showAppToast(`Couldn't save: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
    }
  }

  const places = (f: SecurityFlag): JSX.Element => (
    <div>
      <CardLabel>Addresses, busiest first</CardLabel>
      <ul className="max-h-72 overflow-y-auto divide-y divide-[var(--border)]">
        {f.places.map((p) => (
          <li key={p.ip} className="flex items-center gap-3 py-1.5">
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-text-primary">{p.ip}</span>
            <span className="text-[11px] tabular-nums text-text-muted">{num(p.count)}</span>
            {p.blocked_by != null
              ? <span className="w-16 text-right text-[11px] text-red-400">Blocked</span>
              : (
                <button onClick={() => void block(f, [p.ip])} disabled={!!busy}
                  className="w-16 text-right text-[11px] font-semibold text-accent hover:underline disabled:opacity-40">
                  {busy === `${f.id}:${p.ip}` ? 'Blocking…' : 'Block'}
                </button>
              )}
          </li>
        ))}
      </ul>
      {f.places_total > f.places.length && (
        <button onClick={() => void expand(f)} disabled={busy === `${f.id}:expand`} className="mt-2 text-xs font-semibold text-accent disabled:opacity-60">
          {busy === `${f.id}:expand` ? 'Loading…' : `Show all ${num(f.places_total)}`}
        </button>
      )}
      {!f.blockable && (
        <p className="mt-2 text-[11px] text-text-muted">Ordinary listeners can be in this list too, so addresses are blocked one at a time.</p>
      )}
    </div>
  )

  return (
    <div ref={root} className="space-y-6">
      <div>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <QueueFilter options={FILTERS.map((f) => ({ ...f, count: f.id === 'open' ? data?.open || undefined : undefined }))}
            value={status} onChange={setStatus} />
          <span className="flex-1 text-right text-[11px] text-text-muted">
            {data ? (data.checked_at ? `Last checked ${relativeTime(data.checked_at)}` : 'No check has run yet') : ''}
          </span>
          <RefreshButton onClick={() => void load()} loading={loading} />
        </div>
        {error && <QueueError message={error} />}
        {!flags.length && !error && (
          <QueueEmpty loading={loading || !data} title={status === 'open' ? 'Nothing suspicious' : 'No flags here'}
            hint={status === 'open' ? 'Attacks, probing and unusual traffic show up here within about a minute.' : undefined} />
        )}
        {flags.length > 0 && (
          <QueueList>
            {flags.map((f) => {
              const tone = SEVERITY[f.severity]
              const Icon = SUBJECT_ICON[f.subject_type]
              const many = f.subject_type !== 'ip'
              const free = f.places_total - f.places.filter((p) => p.blocked_by != null).length
              return (
                <QueueCard key={f.id} id={f.id} open={openId === f.id} onToggle={() => setOpenId(openId === f.id ? null : f.id)}
                  muted={f.status !== 'open'} mono
                  leading={(
                    <CardThumb size="sm">
                      <span className={`w-full h-full grid place-items-center ${tone.bg}`}><Icon size={17} /></span>
                    </CardThumb>
                  )}
                  eyebrow={(
                    <>
                      <span className={`font-semibold ${tone.tone}`}>{tone.label}</span>
                      <span>{f.label}</span>
                      {f.auto_blocked && <span className="text-accent">Blocked automatically</span>}
                      {f.sessions_ended && <span>Signed out everywhere</span>}
                    </>
                  )}
                  title={f.subject}
                  meta={(
                    <>
                      <span>{num(f.count)} in {windowText(f.window_minutes ?? settings?.window_minutes)}{f.usual != null ? ` (usually ${num(f.usual)})` : ''}</span>
                      {many && <span>{plural(f.addresses, 'address', 'addresses')}</span>}
                      <span>Seen {relativeTime(f.last_seen)}</span>
                    </>
                  )}>
                  <p className="text-xs text-text-secondary">{f.about}</p>
                  {f.paths.length > 0 && (
                    <div>
                      <CardLabel>Asked for</CardLabel>
                      <ul className="space-y-1">
                        {f.paths.map((p) => (
                          <li key={p.path} className="flex gap-3 text-[11px]">
                            <span className="min-w-0 flex-1 font-mono text-text-secondary break-all">{p.path}</span>
                            <span className="tabular-nums text-text-muted">{num(p.count)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {f.wider?.map((w) => (
                    <div key={w.network}>
                      <CardLabel>Whole neighbourhood blocked</CardLabel>
                      <p className="font-mono text-xs text-text-primary">{w.network}</p>
                      <p className="mt-1 text-[11px] text-text-muted">Because of {w.places.join(', ')}</p>
                    </div>
                  ))}
                  {many && f.places.length > 0 && places(f)}
                  {f.status === 'open' ? (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <div className="mr-auto flex items-center gap-2 text-[11px] text-text-muted">
                        Block for
                        <ThemedSelect value={duration} onChange={setHours} options={durationOptions(settings?.block_hours ?? 24, true)}
                          title="How long the block lasts" className={`${field} w-32 flex items-center justify-between`} />
                      </div>
                      {f.subject_type === 'account' && f.sessions_ended !== undefined && (
                        <button onClick={() => void endSessions(f)} onBlur={() => setConfirmId(null)} disabled={!!busy}
                          title="Ends every session of this account. The owner has to sign in again too." className={ADMIN_BTN.quiet}>
                          {busy === `${f.id}:sessions` ? <Loader2 size={13} className="animate-spin" /> : <LogOut size={13} />}
                          {confirmId === f.id ? 'Click again to sign out' : 'Sign out everywhere'}
                        </button>
                      )}
                      <button onClick={() => void move(f, 'dismiss')} title="Not a problem. Stays quiet for 24 hours." className={ADMIN_BTN.quiet}>Dismiss</button>
                      {f.blockable && free > 0 && (
                        <button onClick={() => void block(f)} disabled={!!busy} className={ADMIN_BTN.danger}>
                          {busy === `${f.id}:all` ? <Loader2 size={13} className="animate-spin" /> : <Ban size={13} />}
                          {many ? `Block ${plural(free, 'address', 'addresses')}` : 'Block'}
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-3">
                      <div><ReviewedLine reviewer={f.reviewed_by} when={relativeTime(f.reviewed_at)} /></div>
                      <ReverseButton onClick={() => void move(f, 'reopen')} busy={false} label="Reopen"
                        title={f.status === 'blocked' ? 'Back to Open. The addresses stay blocked.' : 'Back to Open'} />
                    </div>
                  )}
                </QueueCard>
              )
            })}
          </QueueList>
        )}
      </div>

      {settings && (
        <PageSection title="Block automatically">
          <Pane>
            <p className="text-[11px] text-text-muted leading-relaxed">
              Blocks as soon as a rule matches, without waiting for you. Phones on one carrier can share an address, so a block can also hit
              ordinary listeners. Addresses administrators are signed in from are never blocked this way.
            </p>
            {settings.rules.filter((r) => r.blockable).map((r) => {
              const on = settings.auto_block.includes(r.kind)
              return (
                <div key={r.kind} className="flex items-center gap-3">
                  <ShieldAlert size={15} className={`shrink-0 ${SEVERITY[r.severity].tone}`} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-text-primary">{r.label}</p>
                    <p className="text-[11px] text-text-muted">
                      {r.about} Flags at {num(r.count)} in {windowText(r.window_minutes ?? settings.window_minutes)}{r.addresses ? ` from ${r.addresses} addresses` : ''}.
                    </p>
                  </div>
                  <Toggle on={on} onClick={() => void saveSettings({
                    auto_block: on ? settings.auto_block.filter((k) => k !== r.kind) : [...settings.auto_block, r.kind],
                  })} />
                </div>
              )
            })}
            {!!settings.options?.length && (
              <div className="space-y-3 border-t border-[var(--border)] pt-3">
                {settings.options.map((o) => (
                  <div key={o.id} className="flex items-center gap-3">
                    <SlidersHorizontal size={15} className="shrink-0 text-text-muted" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-text-primary">{o.label}</p>
                      <p className="text-[11px] text-text-muted">{o.about}</p>
                    </div>
                    <Toggle on={o.on} onClick={() => void saveSettings({
                      options: (settings.options ?? []).filter((x) => (x.id === o.id ? !x.on : x.on)).map((x) => x.id),
                    })} />
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-center gap-3 border-t border-[var(--border)] pt-3">
              <p className="flex-1 text-sm text-text-primary">Block for</p>
              <ThemedSelect value={String(settings.block_hours)} onChange={(v) => void saveSettings({ block_hours: Number(v) })}
                options={durationOptions(settings.block_hours, false)} className={`${field} w-32 flex items-center justify-between`} />
            </div>
          </Pane>
        </PageSection>
      )}
    </div>
  )
}
