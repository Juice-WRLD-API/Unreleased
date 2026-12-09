import { relativeTime } from '../../components/adminShared'
import { formatBytes } from '../format'
import {
  addIpBlock, checkIpBlock, expiryIn, getIpBlocklist, getIpTraffic, getIpTrafficAddress, removeIpBlock, updateIpBlock,
  type BlockedIp, type BlockedIpInput, type TrafficSort,
} from '../ipBlocklistApi'
import { asJson, confirmAction, fail, idArg, parseArgs, table, type TermCommand } from './types'

// The API's IP blocklist, as Admin -> IP blocklist edits it.
const SUBS = ['list', 'add', 'set', 'rm', 'check', 'top', 'traffic']
const SORTS: TrafficSort[] = ['requests', 'bytes', 'errors', 'blocked']
const USAGE = 'ipblock [list] · add <ip|cidr> [--for <1h|24h|7d|30d|never>] [--reason <text>] · set <id> [--for <time|never>] [--reason <text>] [--network <ip|cidr>] · rm <id|ip> [-y] · check <ip> · top [--hours <1-168>] [--sort requests|bytes|errors|blocked] [--networks] [--limit <n>] · traffic <ip> [--hours <1-168>]'

/** "90m", "12h", "7d" or "never" as an expiry time; never is null. */
function expiryFrom(word: string): string | null {
  const w = word.trim().toLowerCase()
  if (w === 'never' || w === 'none') return null
  const m = /^(\d+(?:\.\d+)?)(m|h|d)$/.exec(w) ?? fail(`--for takes a length like 90m, 12h, 7d, or never`)
  const hours = Number(m[1]) * (m[2] === 'm' ? 1 / 60 : m[2] === 'd' ? 24 : 1)
  return expiryIn(hours)
}

const until = (e: BlockedIp): string =>
  !e.active ? 'expired' : e.expires_at ? `until ${new Date(e.expires_at).toLocaleString()}` : 'permanent'

/** --hours as a whole number of hours, 1-168; "7d" and "12h" work too. */
function hoursArg(word: string | undefined, fallback = 24): number {
  if (!word) return fallback
  const m = /^(\d+)(h|d)?$/.exec(word.trim().toLowerCase()) ?? fail('--hours takes a number of hours (1-168), or 12h / 7d')
  const h = Number(m[1]) * (m[2] === 'd' ? 24 : 1)
  if (h < 1 || h > 168) fail('--hours must be between 1 and 168 (7 days)')
  return h
}

const num = (n: number): string => n.toLocaleString()

const rows = (entries: BlockedIp[]): string =>
  table(entries.map((e) => [`#${e.id}`, e.network, until(e), e.reason || '-', e.added_by ?? '-', relativeTime(e.created_at)]), 60)

export const IP_BLOCKLIST_COMMANDS: TermCommand[] = [
  {
    name: 'ipblock', aliases: ['blocklist'], group: 'Admin',
    usage: USAGE,
    description: 'The API\'s IP blocklist: a blocked address or network gets 403 on every request and can\'t open websockets. list shows the entries and your own address; add blocks (an address or CIDR network, /16 at the widest for IPv4), optionally --for a while; set changes one; rm unblocks; check says whether an address is blocked and by what; top ranks addresses (or /24 and /64 networks with --networks) by traffic over the last --hours, file downloads included; traffic shows one address: its hours, paths, statuses and user agents',
    covers: ['ipBlocklistApi.getIpBlocklist', 'ipBlocklistApi.addIpBlock', 'ipBlocklistApi.updateIpBlock', 'ipBlocklistApi.removeIpBlock', 'ipBlocklistApi.checkIpBlock', 'ipBlocklistApi.getIpTraffic', 'ipBlocklistApi.getIpTrafficAddress'],
    complete: (before, partial) => (before.length === 0 ? SUBS.filter((s) => s.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      const { rest, bool, value } = parseArgs(args, ['for', 'reason', 'network', 'hours', 'sort', 'limit'])
      const json = bool.has('json')
      const first = (rest[0] ?? '').toLowerCase()
      const sub = SUBS.includes(first) ? first : rest.length ? fail(`usage: ${USAGE}`) : 'list'
      if (SUBS.includes(first)) rest.shift()

      if (sub === 'list') {
        const data = await getIpBlocklist()
        if (asJson(ctx, json, data)) return
        ctx.print(`your address: ${data.your_ip}`, 'dim')
        if (!data.entries.length) { ctx.print('nothing blocked: ipblock add <ip|cidr>', 'dim'); return }
        ctx.print(rows(data.entries))
        return
      }

      if (sub === 'add') {
        const network = rest[0] || fail('usage: ipblock add <ip|cidr> [--for <time|never>] [--reason <text>]')
        const entry = await addIpBlock({
          network,
          reason: value.get('reason') ?? '',
          expires_at: value.has('for') ? expiryFrom(value.get('for')!) : null,
        })
        if (asJson(ctx, json, entry)) return
        ctx.print(`blocked ${entry.network} (#${entry.id}, ${until(entry)})`, 'ok')
        return
      }

      if (sub === 'set') {
        const id = idArg(rest[0], 'ipblock set <id> [--for <time|never>] [--reason <text>] [--network <ip|cidr>]')
        const input: BlockedIpInput = {}
        if (value.has('for')) input.expires_at = expiryFrom(value.get('for')!)
        if (value.has('reason')) input.reason = value.get('reason')!
        if (value.has('network')) input.network = value.get('network')!
        if (!Object.keys(input).length) fail('nothing to change: give --for, --reason or --network')
        const entry = await updateIpBlock(id, input)
        if (asJson(ctx, json, entry)) return
        ctx.print(`#${entry.id} ${entry.network}: ${until(entry)}`, 'ok')
        return
      }

      if (sub === 'rm') {
        const target = rest[0] || fail('usage: ipblock rm <id|ip> [-y]')
        let entry: BlockedIp | undefined
        if (/^\d+$/.test(target)) {
          entry = (await getIpBlocklist()).entries.find((e) => e.id === Number(target))
        } else {
          const hits = (await checkIpBlock(target)).entries
          if (hits.length > 1) fail(`${target} is covered by ${hits.length} entries; remove one by id:\n${rows(hits)}`)
          entry = hits[0]
        }
        if (!entry) return fail(`${target} is not on the blocklist`)
        if (!confirmAction(ctx, `Unblock ${entry.network}?`, bool.has('y'))) return
        await removeIpBlock(entry.id)
        ctx.print(`unblocked ${entry.network}`, 'ok')
        return
      }

      if (sub === 'top') {
        const sort = (value.get('sort') ?? 'requests').toLowerCase() as TrafficSort
        if (!SORTS.includes(sort)) fail(`--sort takes ${SORTS.join(', ')}`)
        const limit = value.has('limit') ? Math.max(1, Math.min(500, Number(value.get('limit')) || 30)) : 30
        const data = await getIpTraffic({ hours: hoursArg(value.get('hours')), sort, group: bool.has('networks') ? 'network' : 'ip', limit })
        if (asJson(ctx, json, data)) return
        ctx.print(`last ${data.hours}h: ${num(data.total.requests)} requests, ${formatBytes(data.total.bytes)}, ${num(data.total.addresses)} addresses`, 'dim')
        if (data.store !== 'redis') ctx.print(data.store === 'memory' ? 'the server has no Redis: one process only' : 'Redis could not be read', 'dim')
        if (!data.rows.length) { ctx.print('no traffic in this window', 'dim'); return }
        ctx.print(table(data.rows.map((r, i) => [
          `${i + 1}`,
          r.ip ?? `${r.network} (${r.addresses ?? 0})`,
          `${num(r.requests)} req`,
          formatBytes(r.bytes),
          r.client_errors + r.server_errors ? `${num(r.client_errors + r.server_errors)} err` : '-',
          r.blocked_by != null ? `blocked #${r.blocked_by}` : r.blocked_hits ? `${num(r.blocked_hits)} refused` : '-',
          r.ip === data.your_ip ? 'you' : r.user ?? (r.busiest ? r.busiest.slice(0, 3).join(', ') : r.last_request ?? '-'),
        ]), 50))
        return
      }

      if (sub === 'traffic') {
        const target = rest[0] || fail('usage: ipblock traffic <ip> [--hours <1-168>]')
        const d = await getIpTrafficAddress(target, hoursArg(value.get('hours')))
        if (asJson(ctx, json, d)) return
        ctx.print(`${d.ip} (${d.network ?? '-'}) · last ${d.hours}h: ${num(d.requests)} requests, ${formatBytes(d.bytes)}${d.blocked_by != null ? ` · blocked by #${d.blocked_by}` : ''}`)
        if (d.last_seen) ctx.print(`last seen ${relativeTime(d.last_seen)}: ${d.last_request ?? '-'}`, 'dim')
        if (d.user) ctx.print(`signed in as ${d.user}`, 'dim')
        if (d.user_agent) ctx.print(`user agent: ${d.user_agent}`, 'dim')
        const busy = d.series.filter((p) => p.requests)
        if (busy.length) ctx.print(table(busy.map((p) => [new Date(p.hour).toLocaleString(), `${num(p.requests)} req`, formatBytes(p.bytes)])))
        for (const [title, list] of [['paths', d.log.paths], ['statuses', d.log.statuses], ['accounts', d.log.users], ['user agents', d.log.user_agents]] as const) {
          if (!list.length) continue
          ctx.print(`${title} (request log):`, 'dim')
          ctx.print(table(list.map((x) => [`  ${num(x.count)}`, x.key]), 80))
        }
        if (!d.log.requests) ctx.print('the request log has nothing from this address in this window (it leaves out file downloads)', 'dim')
        return
      }

      const ip = rest[0] || fail('usage: ipblock check <ip>')
      const result = await checkIpBlock(ip)
      if (asJson(ctx, json, result)) return
      ctx.print(result.blocked ? `${result.ip} is blocked` : `${result.ip} is not blocked`, result.blocked ? 'error' : 'ok')
      if (result.entries.length) ctx.print(rows(result.entries))
    },
  },
]
