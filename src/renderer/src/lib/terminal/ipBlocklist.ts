import { relativeTime } from '../../components/adminShared'
import { formatBytes } from '../format'
import {
  addIpBlock, checkIpBlock, expiryIn, getIpBlock, getIpBlocklist, getIpTraffic, getIpTrafficAddress, getSecurityFlag, getSecurityFlagCount,
  getSecurityFlags, removeIpBlock, reviewSecurityFlag, updateIpBlock, updateSecurityFlagSettings, windowText,
  type BlockedIp, type BlockedIpInput, type SecurityFlagStatus, type TrafficSort,
} from '../ipBlocklistApi'
import { asJson, confirmAction, fail, idArg, parseArgs, table, type TermCommand } from './types'

// The API's IP blocklist, as Admin -> IP blocklist edits it.
const SUBS = ['list', 'show', 'add', 'set', 'rm', 'check', 'top', 'traffic', 'flags', 'flag', 'auto']
const SORTS: TrafficSort[] = ['requests', 'bytes', 'errors', 'blocked']
const USAGE = 'ipblock [list] · show <id|ip> · add <ip|cidr> [--for <1h|24h|7d|30d|never>] [--reason <text>] · set <id> [--for <time|never>] [--reason <text>] [--network <ip|cidr>] · rm <id|ip> [-y] · check <ip> · top [--hours <1-168>] [--sort requests|bytes|errors|blocked] [--networks] [--limit <n>] · traffic <ip> [--hours <1-168>] · flags [open|blocked|dismissed|all|count] · flag <id> [block [<ip>…] [--for <time|never>] [-y]|dismiss|reopen|signout [-y]] · auto [<rule|option> on|off] [--for <time>]'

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

/** --for on a flag, in whole hours (the server takes nothing finer); never is null. */
function blockHours(word: string): number | null {
  const at = expiryFrom(word)
  return at === null ? null : Math.max(1, Math.round((Date.parse(at) - Date.now()) / 3600_000))
}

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
  table(entries.map((e) => [`#${e.id}`, e.network, until(e), e.reason || '-', e.added_by ?? (e.auto ? 'automatic' : '-'), relativeTime(e.created_at)]), 60)

/** The entry with this id, or the one covering this address. */
async function entryFor(target: string): Promise<BlockedIp> {
  const word = target.replace(/^#/, '')
  if (/^\d+$/.test(word)) {
    return (await getIpBlocklist()).entries.find((e) => e.id === Number(word)) ?? fail(`${target} is not on the blocklist`)
  }
  const hits = (await checkIpBlock(word.split('/')[0])).entries
  if (hits.length > 1) fail(`${target} is covered by ${hits.length} entries; name one by id:\n${rows(hits)}`)
  return hits[0] ?? fail(`${target} is not on the blocklist`)
}

export const IP_BLOCKLIST_COMMANDS: TermCommand[] = [
  {
    name: 'ipblock', aliases: ['blocklist'], group: 'Admin',
    usage: USAGE,
    description: 'The API\'s IP blocklist: a blocked address or network gets 403 on every request and can\'t open websockets. list shows the entries and your own address; show says why one was blocked and what it requested in the 24 hours before; add blocks (an address or CIDR network, /16 at the widest for IPv4), optionally --for a while; set changes one; rm unblocks; check says whether an address is blocked and by what; top ranks addresses (or /24 and /64 networks with --networks) by traffic over the last --hours, file downloads included; traffic shows one address: its hours, paths, statuses and user agents; flags lists traffic the server thinks is an attack; flag shows one, and blocks its addresses (all of them, or the ones given), dismisses or reopens it, or signs its account out everywhere; auto shows or sets which rules block on their own, for how long, and what else they may do (block on the first obvious request, block repeat attackers for longer, block whole neighbourhoods, end sessions)',
    covers: ['ipBlocklistApi.getIpBlocklist', 'ipBlocklistApi.getIpBlock', 'ipBlocklistApi.addIpBlock', 'ipBlocklistApi.updateIpBlock', 'ipBlocklistApi.removeIpBlock', 'ipBlocklistApi.checkIpBlock', 'ipBlocklistApi.getIpTraffic', 'ipBlocklistApi.getIpTrafficAddress', 'ipBlocklistApi.getSecurityFlags', 'ipBlocklistApi.getSecurityFlagCount', 'ipBlocklistApi.getSecurityFlag', 'ipBlocklistApi.reviewSecurityFlag', 'ipBlocklistApi.updateSecurityFlagSettings'],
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
        const entry = await entryFor(target)
        if (!(await confirmAction(ctx, `Unblock ${entry.network}?`, bool.has('y')))) return
        await removeIpBlock(entry.id)
        ctx.print(`unblocked ${entry.network}`, 'ok')
        return
      }

      if (sub === 'show') {
        const d = await getIpBlock((await entryFor(rest[0] || fail('usage: ipblock show <id|ip>'))).id)
        if (asJson(ctx, json, d)) return
        const { entry, flag, traffic, log } = d
        ctx.print(`#${entry.id} ${entry.network}: ${until(entry)}`)
        ctx.print(`blocked ${new Date(d.blocked_at).toLocaleString()} by ${entry.added_by ?? (entry.auto ? 'a security rule' : '-')}${entry.reason ? ` · ${entry.reason}` : ''}`, 'dim')
        if (flag) {
          ctx.print(`flag #${flag.id}, ${flag.label}: ${num(flag.count)} at its busiest`, 'dim')
          if (flag.paths.length) ctx.print(table(flag.paths.map((p) => [`  ${num(p.count)}`, p.path]), 80))
        }
        ctx.print(`last 7 days: ${num(traffic.requests)} requests, ${formatBytes(traffic.bytes)}, ${num(traffic.blocked_hits)} refused, ${num(traffic.addresses_total)} address${traffic.addresses_total === 1 ? '' : 'es'}`, 'dim')
        if (traffic.addresses.length) ctx.print(table(traffic.addresses.map((a) => [`  ${a.ip}`, `${num(a.requests)} req`, a.user ?? '-', a.last_request ?? '-']), 60))
        ctx.print(log.requests ? `${num(log.requests)} requests in the 24 hours before the block${log.recent.length < log.requests ? `, newest ${log.recent.length}` : ''}:`
          : 'the request log has nothing from before the block (it leaves out file downloads)', 'dim')
        if (log.recent.length) ctx.print(table(log.recent.map((r) => [`  ${new Date(r.at).toLocaleString()}`, `${r.status ?? '-'}`, `${r.method} ${r.path}`, r.ip, r.user ?? '-']), 80))
        if (log.truncated) ctx.print('the log was too long to read all 24 hours', 'dim')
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

      if (sub === 'flags') {
        const status = (rest[0] ?? 'open').toLowerCase()
        if (status === 'count') {
          const count = await getSecurityFlagCount()
          if (!asJson(ctx, json, count)) ctx.print(`${num(count.open)} open`)
          return
        }
        if (!['open', 'blocked', 'dismissed', 'all'].includes(status)) fail('usage: ipblock flags [open|blocked|dismissed|all|count]')
        const data = await getSecurityFlags({ status: status as SecurityFlagStatus | 'all', limit: 100 })
        if (asJson(ctx, json, data)) return
        ctx.print(data.checked_at ? `last checked ${relativeTime(data.checked_at)}` : 'no check has run yet', 'dim')
        if (!data.flags.length) { ctx.print(status === 'open' ? 'nothing suspicious' : 'no flags', 'dim'); return }
        ctx.print(table(data.flags.map((f) => [
          `#${f.id}`, f.severity, f.label, f.subject,
          `${num(f.count)} in ${windowText(f.window_minutes ?? data.settings.window_minutes)}`,
          f.subject_type === 'ip' ? '-' : `${num(f.addresses)} addresses`,
          `${f.status}${f.auto_blocked ? ' (automatic)' : ''}`,
          relativeTime(f.last_seen),
        ]), 50))
        if (data.total > data.flags.length) ctx.print(`${num(data.total - data.flags.length)} more`, 'dim')
        return
      }

      if (sub === 'flag') {
        const usage = 'ipblock flag <id> [block [<ip>…] [--for <time|never>] [-y]|dismiss|reopen|signout [-y]]'
        const id = idArg(rest[0]?.replace(/^#/, ''), usage)
        const action = rest[1]?.toLowerCase()
        if (!action) {
          const f = await getSecurityFlag(id)
          if (asJson(ctx, json, f)) return
          ctx.print(`#${f.id} ${f.label}: ${f.subject} (${f.severity}, ${f.status}${f.auto_blocked ? ' automatically' : ''})`)
          ctx.print(f.about, 'dim')
          ctx.print(`${num(f.count)} in ${windowText(f.window_minutes)} at its busiest${f.usual != null ? ` (usually ${num(f.usual)})` : ''}, ${num(f.addresses)} address${f.addresses === 1 ? '' : 'es'} · first seen ${relativeTime(f.first_seen)}, last ${relativeTime(f.last_seen)}`)
          if (f.reviewed_by) ctx.print(`reviewed by ${f.reviewed_by} ${relativeTime(f.reviewed_at)}`, 'dim')
          for (const w of f.wider ?? []) ctx.print(`whole neighbourhood blocked: ${w.network}, because of ${w.places.join(', ')}`)
          if (f.sessions_ended) ctx.print(`signed out everywhere ${relativeTime(f.sessions_ended)}`)
          if (f.paths.length) {
            ctx.print('asked for:', 'dim')
            ctx.print(table(f.paths.map((p) => [`  ${num(p.count)}`, p.path]), 80))
          }
          if (f.places.length) {
            ctx.print('addresses:', 'dim')
            ctx.print(table(f.places.map((p) => [`  ${num(p.count)}`, p.ip, p.blocked_by != null ? `blocked #${p.blocked_by}` : '-'])))
          }
          return
        }
        if (action === 'dismiss' || action === 'reopen') {
          const r = await reviewSecurityFlag(id, { action })
          if (!asJson(ctx, json, r)) ctx.print(`#${id} is ${r.flag.status}`, 'ok')
          return
        }
        if (action === 'signout') {
          const f = await getSecurityFlag(id)
          if (f.subject_type !== 'account') fail(`#${id} is not about an account`)
          if (!(await confirmAction(ctx, `Sign ${f.subject} out everywhere? The owner has to sign in again too.`, bool.has('y')))) return
          const r = await reviewSecurityFlag(id, { action: 'end_sessions' })
          if (!asJson(ctx, json, r)) ctx.print(`signed ${f.subject} out of ${num(r.sessions ?? 0)} session${r.sessions === 1 ? '' : 's'}`, 'ok')
          return
        }
        if (action !== 'block') fail(`usage: ${usage}`)
        const addresses = rest.slice(2)
        if (!addresses.length) {
          const f = await getSecurityFlag(id)
          if (!f.blockable) fail('ordinary listeners can be in this flag too, so name the addresses to block: ipblock flag ' + id + ' block <ip>…')
          if (!(await confirmAction(ctx, `Block ${num(f.places_total)} address${f.places_total === 1 ? '' : 'es'} from #${id} (${f.label})?`, bool.has('y')))) return
        }
        const r = await reviewSecurityFlag(id, {
          action: 'block',
          ...(value.has('for') ? { hours: blockHours(value.get('for')!) } : {}),
          ...(addresses.length ? { addresses } : {}),
        })
        if (asJson(ctx, json, r)) return
        if (r.blocked.length) ctx.print(`blocked ${r.blocked.join(', ')}`, 'ok')
        else ctx.print('nothing was blocked', 'error')
        if (r.skipped.length) ctx.print(table(r.skipped.map((s) => [`  left out ${s.place}`, s.why]), 80), 'dim')
        return
      }

      if (sub === 'auto') {
        let { settings } = await getSecurityFlags({ limit: 1 })
        const rules = settings.rules.filter((r) => r.blockable)
        const options = settings.options ?? []
        const change: { auto_block?: string[]; block_hours?: number; options?: string[] } = {}
        if (rest.length) {
          const kind = rest[0].toLowerCase()
          const on = rest[1]?.toLowerCase()
          const option = options.some((o) => o.id === kind)
          if ((!option && !rules.some((r) => r.kind === kind)) || (on !== 'on' && on !== 'off')) {
            fail(`usage: ipblock auto <${[...rules.map((r) => r.kind), ...options.map((o) => o.id)].join('|')}> on|off`)
          }
          if (option) change.options = [...options.filter((o) => o.on && o.id !== kind).map((o) => o.id), ...(on === 'on' ? [kind] : [])]
          else change.auto_block = [...settings.auto_block.filter((k) => k !== kind), ...(on === 'on' ? [kind] : [])]
        }
        if (value.has('for')) {
          change.block_hours = blockHours(value.get('for')!) ?? fail('automatic blocks always end: give --for a length like 24h or 7d')
        }
        if (Object.keys(change).length) settings = await updateSecurityFlagSettings(change)
        if (asJson(ctx, json, settings)) return
        ctx.print(`automatic blocks last ${settings.block_hours}h`, 'dim')
        ctx.print(table(rules.map((r) => [r.kind, settings.auto_block.includes(r.kind) ? 'on' : 'off', r.label]), 60))
        if (settings.options?.length) {
          ctx.print('options:', 'dim')
          ctx.print(table(settings.options.map((o) => [o.id, o.on ? 'on' : 'off', o.label]), 60))
        }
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
