import { useEffect, useState } from 'react'
import { Gauge, KeyRound, Loader2 } from 'lucide-react'
import { getAdminApiKeys, setAdminApiKey, type AdminApiKey } from '../lib/apiKeysAdminApi'
import { errorMessage } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { relativeTime } from './adminShared'
import { UserName } from './queueMenus'
import { GlassSegmented } from './GlassSegmented'
import { ADMIN_BTN, PageSection, Pane, QueuePage, QueueSearchField } from './adminQueue'

// Admin tab for every account's API keys: mark a bot's key unthrottled (it skips rate limits) or turn a leaked key
// off. Backend docs/11-admin.md, "Admin: API keys". Terminal: `keyadmin`.

const PAGE = 100

export default function ApiKeysAdminTab(): JSX.Element {
  const [keys, setKeys] = useState<AdminApiKey[] | null>(null)
  const [count, setCount] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [show, setShow] = useState<'all' | 'unthrottled'>('all')

  useEffect(() => {
    const ctrl = new AbortController()
    const t = window.setTimeout(() => {
      getAdminApiKeys({ q: query, unthrottledOnly: show === 'unthrottled', limit: PAGE }, ctrl.signal)
        .then((d) => { setKeys(d.keys); setCount(d.count); setError(null) })
        .catch((e) => { if (!ctrl.signal.aborted) setError(errorMessage(e, 'Could not load API keys.')) })
    }, query ? 250 : 0)
    return () => { ctrl.abort(); window.clearTimeout(t) }
  }, [query, show])

  // Both switches are quick to undo, so the row changes at once and goes back if the server refuses.
  const change = async (key: AdminApiKey, patch: { unthrottled?: boolean; is_active?: boolean }): Promise<void> => {
    const swap = (next: AdminApiKey): void => setKeys((list) => (list ?? []).map((k) => (k.id === next.id ? next : k)))
    swap({ ...key, ...patch })
    try {
      swap(await setAdminApiKey(key.id, patch))
    } catch (e) {
      swap(key)
      showAppToast(`Couldn't change ${key.name}: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
    }
  }

  return (
    <QueuePage
      title="API keys"
      description={<>Every account&apos;s API keys. An <span className="text-text-secondary">unthrottled</span> key skips rate limits, for
        bots and other integrations you trust. Sign-in, game answers, play counts, review queues and heavy jobs stay limited.
        Only the key&apos;s prefix is shown here; ask its owner which one their bot uses.</>}
      toolbar={<>
        <GlassSegmented ariaLabel="Show" value={show} onChange={setShow}
          options={[{ value: 'all', label: 'All' }, { value: 'unthrottled', label: 'Unthrottled' }]} />
        <QueueSearchField value={query} onChange={setQuery} placeholder="Key prefix, key name or exact username"
          matches={keys?.length ?? 0} total={count} />
      </>}
    >
      {error && <p className="text-xs text-red-400">{error}</p>}
      {!error && !keys && <div className="py-10 flex justify-center"><Loader2 size={18} className="animate-spin text-text-muted" /></div>}
      {keys && (
        <PageSection title={`${show === 'unthrottled' ? 'Unthrottled' : 'Keys'}${count ? ` · ${count}` : ''}`}>
          {!keys.length && (
            <Pane><p className="text-xs text-text-muted text-center py-2">
              {query ? 'No key matches.' : show === 'unthrottled' ? 'No key skips rate limits.' : 'Nobody has made an API key yet.'}
            </p></Pane>
          )}
          {keys.length > 0 && (
            <Pane list>
              {keys.map((k) => (
                <div key={k.id} className={`px-4 py-3 flex items-center gap-3 ${k.is_active ? '' : 'opacity-60'}`}>
                  <div className={`w-10 h-10 shrink-0 max-sm:hidden grid place-items-center rounded-xl ${k.unthrottled ? 'bg-amber-500/15 text-amber-400' : 'bg-[var(--fill)] text-text-muted'}`}>
                    {k.unthrottled ? <Gauge size={17} /> : <KeyRound size={17} />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-text-primary truncate">
                      {k.name}
                      <span className="font-normal text-text-muted"> · <UserName id={k.user.id} name={k.user.username} /></span>
                    </p>
                    <p className="text-[11px] text-text-muted truncate">
                      <code className="font-mono">{k.key_prefix}…</code>
                      {' · '}{k.scopes.join(', ')}
                      {!k.is_active && <span className="text-red-400"> · revoked</span>}
                      {' · '}{k.last_used_at ? `used ${relativeTime(k.last_used_at)}` : 'never used'}
                    </p>
                  </div>
                  <button onClick={() => void change(k, { unthrottled: !k.unthrottled })}
                    title={k.unthrottled ? 'Apply rate limits to this key again' : 'Let this key skip rate limits'}
                    className={k.unthrottled ? ADMIN_BTN.good : ADMIN_BTN.quiet}>
                    <Gauge size={13} /> {k.unthrottled ? 'Unthrottled' : 'Unthrottle'}
                  </button>
                  <button onClick={() => void change(k, { is_active: !k.is_active })}
                    title={k.is_active ? 'Turn this key off (its owner can turn it back on)' : 'Turn this key back on'}
                    className={k.is_active ? ADMIN_BTN.danger : ADMIN_BTN.quiet}>
                    {k.is_active ? 'Revoke' : 'Restore'}
                  </button>
                </div>
              ))}
            </Pane>
          )}
          {count > keys.length && (
            <p className="text-[11px] text-text-muted text-center">Showing {keys.length} of {count}. Search to narrow it down.</p>
          )}
        </PageSection>
      )}
    </QueuePage>
  )
}
