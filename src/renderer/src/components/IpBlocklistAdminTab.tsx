import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronDown, Loader2, Plus, ShieldBan, Trash2 } from 'lucide-react'
import {
  addIpBlock, BLOCK_DURATIONS, checkIpBlock, expiryIn, getIpBlocklist, removeIpBlock, updateIpBlock, type BlockedIp,
} from '../lib/ipBlocklistApi'
import { errorMessage } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { relativeTime } from './adminShared'
import ThemedSelect from './ThemedSelect'
import { GlassSegmented } from './GlassSegmented'
import IpBlockDetail from './IpBlockDetail'
import { MotionDisclosure } from './MotionDisclosure'
import IpTrafficPanel from './IpTrafficPanel'
import SecurityFlagsPanel from './SecurityFlagsPanel'
import { ADMIN_BTN, ADMIN_FIELD, ADMIN_ICON_BTN, PageSection, Pane, QueuePage, QueueSearchField } from './adminQueue'

// Admin tab for the API's IP blocklist: a blocked address or network gets 403 on every request and can't open
// websockets. The Flags view (SecurityFlagsPanel) lists traffic the server thinks is an attack; the Traffic view
// (IpTrafficPanel) ranks addresses by traffic and blocks from the row. Terminal: `ipblock`.

const field = ADMIN_FIELD.replace('w-full ', '')

const durationOptions = BLOCK_DURATIONS.map((d) => ({ value: d.hours === null ? 'never' : String(d.hours), label: d.label }))
const hoursOf = (v: string): number | null => (v === 'never' ? null : Number(v))

function until(e: BlockedIp): string {
  if (!e.active) return 'Expired'
  if (!e.expires_at) return 'Permanent'
  return `Until ${new Date(e.expires_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`
}

export default function IpBlocklistAdminTab({ openFlags, onOpenFlags }: {
  openFlags: number
  /** The open flag count, for the menu's badge. */
  onOpenFlags: (n: number) => void
}): JSX.Element {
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
  const [openId, setOpenId] = useState<number | null>(null)
  const [view, setView] = useState<'flags' | 'traffic' | 'blocklist'>('flags')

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

  // Blocks from the Traffic view. They throw so the row can show the server's reason (own address, too wide…).
  const blockFromTraffic = async (net: string, why: string, hours: number | null): Promise<BlockedIp> => {
    const entry = await addIpBlock({ network: net, reason: why, expires_at: expiryIn(hours) })
    setEntries((list) => [entry, ...(list ?? [])])
    return entry
  }

  const unblockFromTraffic = async (entry: BlockedIp): Promise<void> => {
    await removeIpBlock(entry.id)
    setEntries((list) => (list ?? []).filter((e) => e.id !== entry.id))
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

  return (
    <QueuePage
      title="IP blocklist"
      wide={view === 'traffic'}
      description={<>A blocked address or network gets a 403 on every API request and can&apos;t connect to chat, radio or any other
        live feature. Your own address{yourIp ? <> (<span className="font-mono text-text-secondary">{yourIp}</span>)</> : null} can&apos;t be blocked.
        From the server shell: <span className="font-mono">manage.py ipblock</span>.</>}
      toolbar={<>
        <GlassSegmented ariaLabel="View" value={view} onChange={setView}
          options={[{ value: 'flags', label: `Flags${openFlags ? ` · ${openFlags}` : ''}` }, { value: 'traffic', label: 'Traffic' }, { value: 'blocklist', label: `Blocklist${entries?.length ? ` · ${entries.length}` : ''}` }]} />
        {view === 'blocklist' && entries && entries.length > 0 && (
          <QueueSearchField value={filter} onChange={setFilter} placeholder="Filter by address, reason or who added it" matches={shown.length} total={entries.length} />
        )}
      </>}
    >
      {view === 'flags' && <SecurityFlagsPanel onOpenCount={onOpenFlags} onBlocked={() => load()} />}
      {view !== 'flags' && error && <p className="text-xs text-red-400">{error}</p>}
      {view !== 'flags' && !error && !entries && <div className="py-10 flex justify-center"><Loader2 size={18} className="animate-spin text-text-muted" /></div>}
      {entries && view === 'traffic' && (
        <IpTrafficPanel yourIp={yourIp} entries={entries} onBlock={blockFromTraffic} onUnblock={unblockFromTraffic} />
      )}
      {entries && view === 'blocklist' && (
        <div className="space-y-6">
          <div className="grid gap-3">
            <Pane>
              <p className="text-sm font-semibold text-text-primary">Block an address</p>
              <p className="text-[11px] text-text-muted">An address or a CIDR network, at widest /16 for IPv4 and /32 for IPv6.</p>
              <div className="flex flex-wrap items-center gap-2">
                <input value={network} onChange={(e) => setNetwork(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void add() }}
                  placeholder="203.0.113.7 or 203.0.113.0/24" className={`${field} w-56 font-mono`} />
                <input value={reason} onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void add() }}
                  placeholder="Reason (optional)" maxLength={300} className={`${field} flex-1 min-w-[160px]`} />
                <ThemedSelect value={duration} onChange={setDuration} options={durationOptions} title="How long the block lasts"
                  className={`${field} w-32 flex items-center justify-between`} />
                <button onClick={() => void add()} disabled={!network.trim() || adding} className={ADMIN_BTN.primary}>
                  {adding ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Block
                </button>
              </div>
              {addError && <p className="text-[11px] text-red-400">{addError}</p>}
            </Pane>
            <Pane>
              <p className="text-sm font-semibold text-text-primary">Check an address</p>
              <div className="flex items-center gap-2">
                <input value={checkIp} onChange={(e) => { setCheckIp(e.target.value); setCheckResult(null) }}
                  onKeyDown={(e) => { if (e.key === 'Enter') void check() }} placeholder="203.0.113.7" className={`${field} flex-1 font-mono`} />
                <button onClick={() => void check()} disabled={!checkIp.trim()} className={ADMIN_BTN.quiet}>Check</button>
              </div>
              {checkResult && <p className="text-xs text-text-secondary">{checkResult}</p>}
            </Pane>
          </div>

          <PageSection title={`Blocked${entries.length ? ` · ${entries.length}` : ''}`}>
            {!entries.length && <Pane><p className="text-xs text-text-muted text-center py-2">Nothing is blocked.</p></Pane>}
            {entries.length > 0 && !shown.length && <Pane><p className="text-xs text-text-muted text-center py-2">No entry matches.</p></Pane>}
            {shown.length > 0 && (
              <Pane list>
                {shown.map((e) => (
                  <div key={e.id}>
                    <div className={`pr-4 flex items-center gap-3 ${e.active ? '' : 'opacity-60'}`}>
                      <button onClick={() => setOpenId((id) => (id === e.id ? null : e.id))} aria-expanded={openId === e.id}
                        className="min-w-0 flex-1 text-left pl-4 py-3 flex items-center gap-3 hover:bg-[var(--fill)] transition-colors">
                        <div className={`w-10 h-10 shrink-0 grid place-items-center rounded-xl ${e.active ? 'bg-red-500/15 text-red-400' : 'bg-[var(--fill)] text-text-muted'}`}>
                          <ShieldBan size={17} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-text-primary font-mono truncate">{e.network}</p>
                          <p className="text-[11px] text-text-muted truncate">
                            {until(e)}
                            {e.reason ? <> · {e.reason}</> : null}
                            {e.added_by ? <> · {e.added_by}</> : e.auto ? <> · automatic</> : null}
                            {' · '}{relativeTime(e.created_at)}
                          </p>
                        </div>
                        <ChevronDown size={14} className={`shrink-0 mr-2 text-text-muted transition-transform duration-300 ${openId === e.id ? 'rotate-180' : ''}`} />
                      </button>
                      <ThemedSelect value="" onChange={(v) => void extend(e, v)} options={durationOptions} disabled={busy === e.id}
                        placeholder={busy === e.id ? 'Saving…' : e.active ? 'Change expiry' : 'Block again'}
                        className={`${field} w-36 flex items-center justify-between`} />
                      <button onClick={() => void remove(e)} title="Unblock" className={`${ADMIN_ICON_BTN} w-9 h-9 hover:text-red-400`}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <MotionDisclosure open={openId === e.id}><IpBlockDetail entry={e} /></MotionDisclosure>
                  </div>
                ))}
              </Pane>
            )}
          </PageSection>
        </div>
      )}
    </QueuePage>
  )
}
