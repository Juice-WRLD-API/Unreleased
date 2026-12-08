import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, Plus, Search, ShieldBan, Trash2 } from 'lucide-react'
import {
  addIpBlock, BLOCK_DURATIONS, checkIpBlock, expiryIn, getIpBlocklist, removeIpBlock, updateIpBlock, type BlockedIp,
} from '../lib/ipBlocklistApi'
import { errorMessage } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { relativeTime } from './adminShared'
import ThemedSelect from './ThemedSelect'

// Admin tab for the API's IP blocklist: a blocked address or network gets 403 on every request and can't open
// websockets. Terminal: `ipblock`.

const button = 'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50'
const quiet = `${button} text-text-secondary bg-[var(--fill)] hover:text-text-primary hover:bg-[var(--fill-strong)]`
const field = 'h-8 rounded-lg bg-[var(--fill)] px-3 text-xs text-text-primary outline-none focus:ring-1 focus:ring-accent'

const durationOptions = BLOCK_DURATIONS.map((d) => ({ value: d.hours === null ? 'never' : String(d.hours), label: d.label }))
const hoursOf = (v: string): number | null => (v === 'never' ? null : Number(v))

function until(e: BlockedIp): string {
  if (!e.active) return 'Expired'
  if (!e.expires_at) return 'Permanent'
  return `Until ${new Date(e.expires_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`
}

export default function IpBlocklistAdminTab(): JSX.Element {
  const [entries, setEntries] = useState<BlockedIp[] | null>(null)
  const [yourIp, setYourIp] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [network, setNetwork] = useState('')
  const [reason, setReason] = useState('')
  const [duration, setDuration] = useState('never')
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [checkIp, setCheckIp] = useState('')
  const [checkResult, setCheckResult] = useState<string | null>(null)
  const [busy, setBusy] = useState<number | null>(null)

  const load = useCallback((signal?: AbortSignal) => {
    getIpBlocklist(signal).then((d) => { setEntries(d.entries); setYourIp(d.your_ip) })
      .catch((e) => { if (!signal?.aborted) setError(errorMessage(e, 'Could not load the blocklist.')) })
  }, [])

  useEffect(() => {
    const ctrl = new AbortController()
    load(ctrl.signal)
    return () => ctrl.abort()
  }, [load])

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return entries ?? []
    return (entries ?? []).filter((e) => `${e.network} ${e.reason} ${e.added_by ?? ''}`.toLowerCase().includes(q))
  }, [entries, filter])

  const add = async (): Promise<void> => {
    if (!network.trim() || adding) return
    setAdding(true)
    setAddError(null)
    try {
      const entry = await addIpBlock({ network: network.trim(), reason: reason.trim(), expires_at: expiryIn(hoursOf(duration)) })
      setEntries((list) => [entry, ...(list ?? [])])
      setNetwork('')
      setReason('')
    } catch (e) {
      setAddError(errorMessage(e, 'Could not block it.'))
    } finally { setAdding(false) }
  }

  // Unblocking is quick and undoable, so the row goes at once and comes back if the server refuses.
  const remove = async (entry: BlockedIp): Promise<void> => {
    const before = entries
    setEntries((list) => (list ?? []).filter((e) => e.id !== entry.id))
    try {
      await removeIpBlock(entry.id)
    } catch (e) {
      setEntries(before)
      showAppToast(`Couldn't unblock ${entry.network}: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
    }
  }

  const extend = async (entry: BlockedIp, value: string): Promise<void> => {
    setBusy(entry.id)
    try {
      const updated = await updateIpBlock(entry.id, { expires_at: expiryIn(hoursOf(value)) })
      setEntries((list) => (list ?? []).map((e) => (e.id === updated.id ? updated : e)))
    } catch (e) {
      showAppToast(`Couldn't change ${entry.network}: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
    } finally { setBusy(null) }
  }

  const check = async (): Promise<void> => {
    const ip = checkIp.trim()
    if (!ip) return
    try {
      const r = await checkIpBlock(ip)
      const active = r.entries.filter((e) => e.active).map((e) => e.network)
      setCheckResult(r.blocked ? `${r.ip} is blocked by ${active.join(', ')}.` : r.entries.length
        ? `${r.ip} is not blocked (only expired entries cover it).` : `${r.ip} is not blocked.`)
    } catch (e) {
      setCheckResult(errorMessage(e, 'Could not check it.'))
    }
  }

  if (error) return <div className="p-6 text-xs text-red-400">{error}</div>
  if (!entries) return <div className="p-6 flex justify-center"><Loader2 size={16} className="animate-spin text-text-muted" /></div>

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-3xl space-y-4">
        <p className="text-xs text-text-muted">
          A blocked address or network gets a 403 on every API request and can&apos;t connect to chat, radio or any other
          live feature. Enter an address or a CIDR network (at widest /16 for IPv4, /32 for IPv6). Your own address
          {yourIp ? <> (<span className="font-mono text-text-secondary">{yourIp}</span>)</> : null} can&apos;t be blocked.
          From the server shell: <span className="font-mono">manage.py ipblock</span>.
        </p>

        <div className="glass-card relative rounded-xl p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <input value={network} onChange={(e) => setNetwork(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void add() }}
              placeholder="203.0.113.7 or 203.0.113.0/24" className={`${field} w-56 font-mono`} />
            <input value={reason} onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void add() }}
              placeholder="Reason (optional)" maxLength={300} className={`${field} flex-1 min-w-[160px]`} />
            <ThemedSelect value={duration} onChange={setDuration} options={durationOptions} title="How long the block lasts"
              className={`${field} w-28 flex items-center justify-between`} />
            <button onClick={() => void add()} disabled={!network.trim() || adding} className={`${button} bg-accent text-white hover:opacity-90`}>
              {adding ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Block
            </button>
          </div>
          {addError && <p className="text-[11px] text-red-400">{addError}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter the list"
              className={`${field} w-full pl-7`} />
          </div>
          <input value={checkIp} onChange={(e) => { setCheckIp(e.target.value); setCheckResult(null) }}
            onKeyDown={(e) => { if (e.key === 'Enter') void check() }} placeholder="Check an address" className={`${field} w-44 font-mono`} />
          <button onClick={() => void check()} disabled={!checkIp.trim()} className={quiet}>Check</button>
        </div>
        {checkResult && <p className="text-xs text-text-secondary">{checkResult}</p>}

        {!entries.length && <p className="text-xs text-text-muted">Nothing is blocked.</p>}
        {entries.length > 0 && !shown.length && <p className="text-xs text-text-muted">No entry matches.</p>}
        <div className="space-y-2">
          {shown.map((e) => (
            <div key={e.id} className={`glass-card relative rounded-xl p-3.5 flex items-center gap-3 ${e.active ? '' : 'opacity-60'}`}>
              <div className={`w-9 h-9 shrink-0 grid place-items-center rounded-lg ${e.active ? 'bg-red-500/15 text-red-400' : 'bg-[var(--fill)] text-text-muted'}`}>
                <ShieldBan size={16} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-text-primary font-mono truncate">{e.network}</p>
                <p className="text-[11px] text-text-muted truncate">
                  {until(e)}
                  {e.reason ? <> · {e.reason}</> : null}
                  {e.added_by ? <> · {e.added_by}</> : null}
                  {' · '}{relativeTime(e.created_at)}
                </p>
              </div>
              <ThemedSelect value="" onChange={(v) => void extend(e, v)} options={durationOptions} disabled={busy === e.id}
                placeholder={busy === e.id ? 'Saving…' : e.active ? 'Change expiry' : 'Block again'}
                className={`${field} w-32 flex items-center justify-between`} />
              <button onClick={() => void remove(e)} title="Unblock"
                className="p-2 rounded-lg text-text-muted hover:text-red-400 hover:bg-[var(--fill)]">
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
