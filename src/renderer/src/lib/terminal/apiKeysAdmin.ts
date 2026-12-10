import { relativeTime } from '../../components/adminShared'
import { getAdminApiKeys, setAdminApiKey, type AdminApiKey } from '../apiKeysAdminApi'
import { asJson, fail, parseArgs, table, type TermCommand } from './types'

// Every account's API keys, as Admin -> API keys shows them: let a bot's key skip rate limits, or turn a key off.
const SUBS = ['list', 'unthrottle', 'throttle', 'revoke', 'restore']
const USAGE = 'keyadmin [list] [<prefix|name|username>] [--unthrottled] [--limit <n>] · unthrottle <key> · throttle <key> · revoke <key> · restore <key>'

const row = (k: AdminApiKey): string[] => [
  k.id.slice(0, 8), `${k.key_prefix}…`, k.name, k.user.username, k.scopes.join(','),
  !k.is_active ? 'revoked' : k.unthrottled ? 'unthrottled' : 'limited',
  k.last_used_at ? `used ${relativeTime(k.last_used_at)}` : 'never used',
]

// A key by its full id, id prefix (8+ characters), or key prefix (jwapi_…).
async function findKey(ref: string | undefined): Promise<AdminApiKey> {
  const usage = 'which key? give its id or its key prefix (jwapi_…), see keyadmin list'
  if (!ref) return fail(usage)
  const isPrefix = ref.startsWith('jwapi_')
  if (!isPrefix && ref.length < 8) return fail(usage)
  const { keys } = await getAdminApiKeys({ q: isPrefix ? ref : undefined, limit: 200 })
  const hits = keys.filter((k) => (isPrefix ? k.key_prefix.startsWith(ref) : k.id === ref || k.id.startsWith(ref.toLowerCase())))
  if (hits.length === 1) return hits[0]
  return fail(hits.length ? `${ref} matches ${hits.length} keys:\n${table(hits.map(row), 40)}` : `no API key matches ${ref}`)
}

export const API_KEY_ADMIN_COMMANDS: TermCommand[] = [
  {
    name: 'keyadmin', aliases: ['allkeys'], group: 'Admin',
    usage: USAGE,
    description: "Every account's API keys. unthrottle lets a key (a bot's) skip rate limits; sign-in, game answers, play counts, review queues and heavy jobs stay limited. throttle undoes it; revoke and restore turn a key off and on. list searches by key prefix, key name or exact username. Your own keys: apikeys",
    covers: ['apiKeysAdminApi.getAdminApiKeys', 'apiKeysAdminApi.setAdminApiKey'],
    complete: (before, partial) => (before.length === 0 ? SUBS.filter((s) => s.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      const { rest, bool, value } = parseArgs(args, ['limit'])
      const json = bool.has('json')
      const first = (rest[0] ?? '').toLowerCase()
      const sub = SUBS.includes(first) ? (rest.shift(), first) : 'list'

      if (sub === 'list') {
        const limit = value.has('limit') ? Math.max(1, Math.min(200, Number(value.get('limit')) || 50)) : 50
        const data = await getAdminApiKeys({ q: rest.join(' '), unthrottledOnly: bool.has('unthrottled'), limit })
        if (asJson(ctx, json, data)) return
        if (!data.keys.length) { ctx.print(bool.has('unthrottled') ? 'no key skips rate limits' : 'no API key matches', 'dim'); return }
        ctx.print(table(data.keys.map(row), 40))
        if (data.count > data.keys.length) ctx.print(`showing ${data.keys.length} of ${data.count}: search or --limit for more`, 'dim')
        return
      }

      const key = await findKey(rest[0])
      const patch = sub === 'unthrottle' || sub === 'throttle' ? { unthrottled: sub === 'unthrottle' } : { is_active: sub === 'restore' }
      const updated = await setAdminApiKey(key.id, patch)
      if (asJson(ctx, json, updated)) return
      const what = sub === 'unthrottle' ? 'now skips rate limits' : sub === 'throttle' ? 'is rate limited again' : sub === 'revoke' ? 'is turned off' : 'works again'
      ctx.print(`${updated.name} (${updated.key_prefix}…, ${updated.user.username}) ${what}`, 'ok')
    },
  },
]
