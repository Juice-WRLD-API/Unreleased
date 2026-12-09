import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Loader2, ShieldBan, ShieldCheck } from 'lucide-react'
import {
  BLOCK_DURATIONS, getIpTraffic, getIpTrafficAddress, TRAFFIC_WINDOWS,
  type BlockedIp, type IpTraffic, type IpTrafficAddress, type Ranked, type TrafficGroup, type TrafficPoint, type TrafficRow,
  type TrafficSort,
} from '../lib/ipBlocklistApi'
import { errorMessage, formatBytes } from '../lib/format'
import { relativeTime } from './adminShared'
import ThemedSelect from './ThemedSelect'
import { GlassSegmented } from './GlassSegmented'
import { MotionDisclosure } from './MotionDisclosure'
import { ADMIN_BTN, ADMIN_FIELD, PageSection, Pane, RefreshButton } from './adminQueue'

// The Traffic half of Admin -> IP blocklist: the busiest addresses (or /24 and /64 networks) over a window, with
// blocking from the row. Counts come from the server's per-hour counters, which include file downloads. Terminal:
// `ipblock top`, `ipblock traffic <ip>`.

const field = ADMIN_FIELD.replace('w-full ', '')
const num = (n: number): string => n.toLocaleString()
const durationOptions = BLOCK_DURATIONS.map((d) => ({ value: d.hours === null ? 'never' : String(d.hours), label: d.label }))

const SORTS: { value: TrafficSort; label: string }[] = [
  { value: 'requests', label: 'Requests' },
  { value: 'bytes', label: 'Data' },
  { value: 'errors', label: 'Errors' },
  { value: 'blocked', label: 'Blocked' },
]

const keyOf = (r: TrafficRow): string => r.ip ?? r.network ?? ''

function hourLabel(iso: string, hours: number): string {
  const d = new Date(iso)
  return hours > 24
    ? d.toLocaleString(undefined, { weekday: 'short', hour: 'numeric' })
    : d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

/** Requests per hour as bars; the hover title has the numbers. */
function HourBars({ series, hours, height = 'h-16' }: { series: TrafficPoint[]; hours: number; height?: string }): JSX.Element {
  const max = Math.max(1, ...series.map((p) => p.requests))
  return (
    <div className={`flex items-end gap-px ${height}`} role="img" aria-label="Requests per hour">
      {series.map((p) => (
        <div key={p.hour} title={`${hourLabel(p.hour, hours)}: ${num(p.requests)} requests, ${formatBytes(p.bytes)}`}
          className="flex-1 min-w-0 h-full flex items-end">
          <div className="w-full rounded-t-sm bg-accent/70 hover:bg-accent" style={{ height: `${Math.max(p.requests ? 4 : 0, (p.requests / max) * 100)}%` }} />
        </div>
      ))}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="min-w-0">
      <p className="text-[11px] text-text-muted">{label}</p>
      <p className="text-lg font-bold tabular-nums text-text-primary truncate">{value}</p>
    </div>
  )
}

function RankedList({ title, items, mono = false }: { title: string; items: Ranked[]; mono?: boolean }): JSX.Element | null {
  if (!items.length) return null
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-semibold text-text-muted mb-1">{title}</p>
      <ul className="space-y-0.5">
        {items.map((i) => (
          <li key={i.key} className="flex items-baseline gap-2 text-[11px]">
            <span className={`min-w-0 flex-1 truncate text-text-secondary ${mono ? 'font-mono' : ''}`} title={i.key}>{i.key}</span>
            <span className="tabular-nums text-text-muted">{num(i.count)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function IpTrafficPanel({ yourIp, entries, onBlock, onUnblock }: {
  yourIp: string
  /** The blocklist, to name the entry that blocks a row. */
  entries: BlockedIp[]
  onBlock: (network: string, reason: string, hours: number | null) => Promise<BlockedIp>
  onUnblock: (entry: BlockedIp) => Promise<void>
}): JSX.Element {
  const [hours, setHours] = useState(24)
  const [sort, setSort] = useState<TrafficSort>('requests')
  const [group, setGroup] = useState<TrafficGroup>('ip')
  const [data, setData] = useState<IpTraffic | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const ctrlRef = useRef<AbortController | null>(null)

  const load = useCallback(() => {
    ctrlRef.current?.abort()
    const ctrl = new AbortController()
    ctrlRef.current = ctrl
    setLoading(true)
    getIpTraffic({ hours, sort, group, limit: 100 }, ctrl.signal)
      .then((d) => { setData(d); setError(null) })
      .catch((e) => { if (!ctrl.signal.aborted) setError(errorMessage(e, 'Could not load traffic.')) })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false) })
  }, [hours, sort, group])

  useEffect(() => {
    load()
    return () => ctrlRef.current?.abort()
  }, [load])

  useEffect(() => { setOpen(null) }, [group])

  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries])
  const topRequests = data?.rows.reduce((m, r) => Math.max(m, r.requests), 1) ?? 1

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <GlassSegmented ariaLabel="Window" value={String(hours)} onChange={(v) => setHours(Number(v))}
          options={TRAFFIC_WINDOWS.map((w) => ({ value: String(w.hours), label: w.label }))} />
        <GlassSegmented ariaLabel="Sort by" value={sort} onChange={setSort} options={SORTS} />
        <GlassSegmented ariaLabel="Group" value={group} onChange={setGroup}
          options={[{ value: 'ip', label: 'Addresses' }, { value: 'network', label: 'Networks' }]} />
        <div className="flex-1" />
        <RefreshButton onClick={load} loading={loading} />
      </div>

      {error && <p className="text-xs text-red-400">{error}</p>}
      {!error && !data && <div className="py-10 flex justify-center"><Loader2 size={18} className="animate-spin text-text-muted" /></div>}

      {data && (
        <>
          <Pane>
            <div className="grid grid-cols-3 gap-3">
              <Stat label="Requests" value={num(data.total.requests)} />
              <Stat label="Data sent" value={formatBytes(data.total.bytes)} />
              <Stat label="Addresses" value={num(data.total.addresses)} />
            </div>
            <HourBars series={data.series} hours={data.hours} />
            <p className="text-[11px] text-text-muted">
              Every API response per hour, file downloads and blocked requests included.
              {data.store === 'memory' && ' The server has no Redis, so this is one process only.'}
              {data.store === 'unavailable' && ' Redis could not be read, so nothing is shown.'}
            </p>
          </Pane>

          <PageSection title={group === 'ip' ? `Busiest addresses · ${data.rows.length}` : `Busiest networks · ${data.rows.length}`}>
            {!data.rows.length && <Pane><p className="text-xs text-text-muted text-center py-2">No traffic in this window.</p></Pane>}
            {data.rows.length > 0 && (
              <Pane list>
                {data.rows.map((r, i) => (
                  <TrafficRowItem key={keyOf(r)} row={r} rank={i + 1} hours={data.hours} share={r.requests / topRequests}
                    you={!!r.ip && r.ip === yourIp} entry={r.blocked_by != null ? byId.get(r.blocked_by) ?? null : null}
                    blockedElsewhere={r.blocked_by != null}
                    open={open === keyOf(r)} onToggle={() => setOpen((o) => (o === keyOf(r) ? null : keyOf(r)))}
                    onBlock={async (network, reason, h) => {
                      const entry = await onBlock(network, reason, h)
                      setData((d) => d && { ...d, rows: d.rows.map((x) => (covers(entry.network, x) ? { ...x, blocked_by: entry.id } : x)) })
                      load()
                    }}
                    onUnblock={async (entry) => {
                      await onUnblock(entry)
                      setData((d) => d && { ...d, rows: d.rows.map((x) => (x.blocked_by === entry.id ? { ...x, blocked_by: null } : x)) })
                      load()
                    }} />
                ))}
              </Pane>
            )}
          </PageSection>
        </>
      )}
    </div>
  )
}

/** Whether a new entry covers a row, so it shows as blocked before the refresh that follows lands. IPv6 networks
 *  wider than the row are left to that refresh. */
function covers(network: string, row: TrafficRow): boolean {
  if (row.network === network) return true
  if (!row.ip) return false
  const [base, bitsText] = network.split('/')
  if (row.ip === base) return true
  if (row.ip.includes(':') || base.includes(':')) return false
  const toInt = (ip: string): number => ip.split('.').reduce((n, o) => n * 256 + Number(o), 0)
  const size = 2 ** (32 - Number(bitsText))
  return Math.floor(toInt(row.ip) / size) === Math.floor(toInt(base) / size)
}

function TrafficRowItem({ row, rank, hours, share, you, entry, blockedElsewhere, open, onToggle, onBlock, onUnblock }: {
  row: TrafficRow
  rank: number
  hours: number
  share: number
  you: boolean
  entry: BlockedIp | null
  blockedElsewhere: boolean
  open: boolean
  onToggle: () => void
  onBlock: (network: string, reason: string, hours: number | null) => Promise<void>
  onUnblock: (entry: BlockedIp) => Promise<void>
}): JSX.Element {
  const errors = row.client_errors + row.server_errors
  const label = row.ip ?? row.network ?? '?'
  return (
    <div>
      <button onClick={onToggle} aria-expanded={open}
        className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-[var(--fill)] transition-colors">
        <span className="w-6 shrink-0 text-[11px] tabular-nums text-text-muted text-right">{rank}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-sm font-semibold text-text-primary font-mono truncate">{label}</span>
            {you && <span className="shrink-0 rounded-full bg-accent/15 text-accent px-1.5 text-[10px] font-semibold">You</span>}
            {blockedElsewhere && (
              <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-red-500/15 text-red-400 px-1.5 text-[10px] font-semibold">
                <ShieldBan size={10} /> Blocked
              </span>
            )}
            {row.user && <span className="shrink-0 truncate text-[11px] text-text-secondary">{row.user}</span>}
          </div>
          <p className="text-[11px] text-text-muted truncate">
            {row.addresses != null
              ? <>{num(row.addresses)} address{row.addresses === 1 ? '' : 'es'}{row.busiest?.length ? <> · {row.busiest.slice(0, 3).join(', ')}</> : null}</>
              : <>{row.last_request ?? 'No request line'}{row.last_seen ? <> · {relativeTime(row.last_seen)}</> : null}</>}
          </p>
          <div className="mt-1.5 h-1 rounded-full bg-[var(--fill)] overflow-hidden">
            <div className="h-full rounded-full bg-accent/60" style={{ width: `${Math.max(2, share * 100)}%` }} />
          </div>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-sm font-semibold tabular-nums text-text-primary">{num(row.requests)}</p>
          <p className="text-[11px] tabular-nums text-text-muted">
            {formatBytes(row.bytes)}
            {errors > 0 && <span className="text-amber-400"> · {num(errors)} err</span>}
            {row.blocked_hits > 0 && <span className="text-red-400"> · {num(row.blocked_hits)} refused</span>}
          </p>
        </div>
        <ChevronDown size={14} className={`shrink-0 text-text-muted transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
      </button>
      <MotionDisclosure open={open}>
        <RowDetail row={row} hours={hours} you={you} entry={entry} blockedElsewhere={blockedElsewhere}
          onBlock={onBlock} onUnblock={onUnblock} />
      </MotionDisclosure>
    </div>
  )
}

function RowDetail({ row, hours, you, entry, blockedElsewhere, onBlock, onUnblock }: {
  row: TrafficRow
  hours: number
  you: boolean
  entry: BlockedIp | null
  blockedElsewhere: boolean
  onBlock: (network: string, reason: string, hours: number | null) => Promise<void>
  onUnblock: (entry: BlockedIp) => Promise<void>
}): JSX.Element {
  const [detail, setDetail] = useState<IpTrafficAddress | null>(null)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [reason, setReason] = useState('High traffic')
  const [duration, setDuration] = useState('24')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    if (!row.ip) return
    const ctrl = new AbortController()
    getIpTrafficAddress(row.ip, hours, ctrl.signal).then(setDetail)
      .catch((e) => { if (!ctrl.signal.aborted) setDetailError(errorMessage(e, 'Could not load this address.')) })
    return () => ctrl.abort()
  }, [row.ip, hours])

  const act = async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setActionError(null)
    try { await fn() } catch (e) { setActionError(errorMessage(e, 'Request failed.')) } finally { setBusy(false) }
  }
  const block = (network: string): Promise<void> =>
    act(() => onBlock(network, reason.trim(), duration === 'never' ? null : Number(duration)))

  return (
    <div className="px-4 pb-4 pl-[3.25rem] space-y-3">
      {row.ip && !detail && !detailError && <Loader2 size={14} className="animate-spin text-text-muted" />}
      {detailError && <p className="text-[11px] text-red-400">{detailError}</p>}
      {detail && (
        <>
          <HourBars series={detail.series} hours={hours} height="h-10" />
          {detail.user_agent && <p className="text-[11px] text-text-muted break-all">{detail.user_agent}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <RankedList title="Paths (request log)" items={detail.log.paths} mono />
            <RankedList title="Statuses" items={detail.log.statuses} mono />
            <RankedList title="Accounts" items={detail.log.users} />
            <RankedList title="User agents" items={detail.log.user_agents} />
          </div>
          {!detail.log.requests && <p className="text-[11px] text-text-muted">The request log has nothing from this address in this window (it leaves out file downloads).</p>}
          {detail.log.truncated && <p className="text-[11px] text-text-muted">The request log was only read part of the way back.</p>}
        </>
      )}
      {row.busiest && row.busiest.length > 0 && (
        <p className="text-[11px] text-text-muted">Busiest here: <span className="font-mono text-text-secondary">{row.busiest.join(', ')}</span></p>
      )}

      {blockedElsewhere ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-text-secondary flex-1 min-w-0">
            Blocked by <span className="font-mono">{entry?.network ?? `entry #${row.blocked_by}`}</span>
            {entry?.reason ? <> · {entry.reason}</> : null}
          </p>
          {entry && (
            <button onClick={() => void act(() => onUnblock(entry))} disabled={busy} className={ADMIN_BTN.quiet}>
              {busy ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />} Unblock {entry.network}
            </button>
          )}
        </div>
      ) : you ? (
        <p className="text-[11px] text-text-muted">This is your own address, so it can&apos;t be blocked.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Reason (optional)"
            className={`${field} flex-1 min-w-[140px]`} />
          <ThemedSelect value={duration} onChange={setDuration} options={durationOptions} title="How long the block lasts"
            className={`${field} w-28 flex items-center justify-between`} />
          {row.ip && (
            <button onClick={() => void block(row.ip!)} disabled={busy} className={ADMIN_BTN.danger}>
              {busy ? <Loader2 size={13} className="animate-spin" /> : <ShieldBan size={13} />} Block address
            </button>
          )}
          {row.network && (
            <button onClick={() => void block(row.network!)} disabled={busy} className={row.ip ? ADMIN_BTN.quiet : ADMIN_BTN.danger}>
              <ShieldBan size={13} /> Block {row.network}
            </button>
          )}
        </div>
      )}
      {actionError && <p className="text-[11px] text-red-400">{actionError}</p>}
    </div>
  )
}
