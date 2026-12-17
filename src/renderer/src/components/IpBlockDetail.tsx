import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { getIpBlock, windowText, type BlockedIp, type BlockedIpDetail } from '../lib/ipBlocklistApi'
import { errorMessage, formatBytes } from '../lib/format'
import { relativeTime } from './adminShared'
import { CardLabel } from './adminQueue'
import { RankedList } from './IpTrafficPanel'

// What an opened row on Admin -> IP blocklist shows: the flag behind the block, the traffic from its addresses and the
// requests they made before it started. Terminal: `ipblock show`.

const num = (n: number): string => n.toLocaleString()
const when = (iso: string): string => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' })
const statusTone = (s: number | null): string =>
  s == null ? 'text-text-muted' : s >= 500 ? 'text-red-400' : s >= 400 ? 'text-amber-400' : 'text-text-secondary'

export default function IpBlockDetail({ entry }: { entry: BlockedIp }): JSX.Element {
  const [data, setData] = useState<BlockedIpDetail | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    getIpBlock(entry.id, ctrl.signal).then(setData)
      .catch((e) => { if (!ctrl.signal.aborted) setError(errorMessage(e, 'Could not load this block.')) })
    return () => ctrl.abort()
  }, [entry.id])

  if (error) return <p className="px-4 pb-4 pl-[4.25rem] text-[11px] text-red-400">{error}</p>
  if (!data) return <div className="px-4 pb-4 pl-[4.25rem]"><Loader2 size={14} className="animate-spin text-text-muted" /></div>

  const { flag, traffic, log } = data
  const manyAddresses = traffic.addresses_total > 1
  return (
    <div className="px-4 pb-4 pl-[4.25rem] space-y-4">
      <div className="text-[11px] text-text-muted space-y-1">
        <p>Blocked {when(data.blocked_at)}{entry.added_by ? ` by ${entry.added_by}` : entry.auto ? ' automatically' : ''}</p>
        {entry.reason && <p className="text-text-secondary break-words">{entry.reason}</p>}
      </div>

      {flag && (
        <div>
          <CardLabel>Why it was flagged</CardLabel>
          <p className="text-xs text-text-secondary">{flag.about}</p>
          <p className="text-[11px] text-text-muted">
            {num(flag.count)} at its busiest, in {windowText(flag.window_minutes)} · seen {when(flag.first_seen)}
            {flag.subject_type !== 'ip' ? ` · ${flag.subject}` : ''}
          </p>
          {flag.paths.length > 0 && (
            <ul className="mt-2 space-y-1">
              {flag.paths.map((p) => (
                <li key={p.path} className="flex gap-3 text-[11px]">
                  <span className="min-w-0 flex-1 font-mono text-text-secondary break-all">{p.path}</span>
                  <span className="tabular-nums text-text-muted">{num(p.count)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div>
        <CardLabel>Last 7 days</CardLabel>
        <p className="text-xs text-text-secondary">
          {num(traffic.requests)} request{traffic.requests === 1 ? '' : 's'}, {formatBytes(traffic.bytes)}
          {' · '}{num(traffic.client_errors + traffic.server_errors)} errors · {num(traffic.blocked_hits)} refused by a block
        </p>
        {traffic.addresses.length > 0 && (
          <ul className="mt-2 space-y-1.5">
            {traffic.addresses.map((a) => (
              <li key={a.ip} className="text-[11px]">
                <div className="flex gap-3">
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-mono text-text-secondary select-text">{a.ip}</span>
                    {a.user && <span className="text-text-primary"> · {a.user}</span>}
                  </span>
                  <span className="tabular-nums text-text-muted">{num(a.requests)}</span>
                </div>
                {a.last_request && (
                  <p className="text-text-muted truncate" title={a.user_agent ?? undefined}>
                    Last: <span className="font-mono">{a.last_request}</span>{a.last_seen ? ` · ${relativeTime(a.last_seen)}` : ''}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
        {traffic.addresses_total > traffic.addresses.length && (
          <p className="mt-1 text-[11px] text-text-muted">and {num(traffic.addresses_total - traffic.addresses.length)} more addresses</p>
        )}
      </div>

      <div>
        <CardLabel>Requests in the 24 hours before the block{log.requests ? ` · ${num(log.requests)}` : ''}</CardLabel>
        {log.recent.length > 0 && (
          <>
            <div className="grid gap-3 sm:grid-cols-2 mb-3">
              <RankedList title="Paths" items={log.paths} mono />
              <RankedList title="Statuses" items={log.statuses} mono />
              <RankedList title="Accounts" items={log.users} />
              <RankedList title="User agents" items={log.user_agents} />
            </div>
            <ul className="max-h-80 overflow-y-auto rounded-xl bg-[var(--fill)] px-3 py-2 space-y-1">
              {log.recent.map((r, i) => (
                <li key={i} className="flex items-baseline gap-3 text-[11px]"
                  title={[r.ip, r.user, r.user_agent, r.duration != null ? `${num(r.duration)} ms` : null].filter(Boolean).join('\n')}>
                  <span className="shrink-0 tabular-nums text-text-muted">{when(r.at)}</span>
                  <span className={`shrink-0 w-7 tabular-nums font-semibold ${statusTone(r.status)}`}>{r.status ?? '-'}</span>
                  <span className="min-w-0 flex-1 font-mono text-text-secondary break-all select-text">{r.method} {r.path}</span>
                  {manyAddresses && <span className="hidden sm:block shrink-0 max-w-[10rem] truncate font-mono text-text-muted">{r.ip}</span>}
                </li>
              ))}
            </ul>
            {log.requests > log.recent.length && <p className="mt-1 text-[11px] text-text-muted">The newest {num(log.recent.length)} are listed.</p>}
          </>
        )}
        {!log.requests && <p className="text-[11px] text-text-muted">Nothing in the request log. It leaves out file downloads and covers, and old entries are deleted.</p>}
        {log.truncated && <p className="mt-1 text-[11px] text-text-muted">The log was too long to read all 24 hours, so there may be more.</p>}
      </div>
    </div>
  )
}
