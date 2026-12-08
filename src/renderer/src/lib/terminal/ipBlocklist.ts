import { relativeTime } from '../../components/adminShared'
import {
  addIpBlock, checkIpBlock, expiryIn, getIpBlocklist, removeIpBlock, updateIpBlock, type BlockedIp, type BlockedIpInput,
} from '../ipBlocklistApi'
import { asJson, confirmAction, fail, idArg, parseArgs, table, type TermCommand } from './types'

// The API's IP blocklist, as Admin -> IP blocklist edits it.
const SUBS = ['list', 'add', 'set', 'rm', 'check']
const USAGE = 'ipblock [list] · add <ip|cidr> [--for <1h|24h|7d|30d|never>] [--reason <text>] · set <id> [--for <time|never>] [--reason <text>] [--network <ip|cidr>] · rm <id|ip> [-y] · check <ip>'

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

const rows = (entries: BlockedIp[]): string =>
  table(entries.map((e) => [`#${e.id}`, e.network, until(e), e.reason || '-', e.added_by ?? '-', relativeTime(e.created_at)]), 60)

export const IP_BLOCKLIST_COMMANDS: TermCommand[] = [
  {
    name: 'ipblock', aliases: ['blocklist'], group: 'Admin',
    usage: USAGE,
    description: 'The API\'s IP blocklist: a blocked address or network gets 403 on every request and can\'t open websockets. list shows the entries and your own address; add blocks (an address or CIDR network, /16 at the widest for IPv4), optionally --for a while; set changes one; rm unblocks; check says whether an address is blocked and by what',
    covers: ['ipBlocklistApi.getIpBlocklist', 'ipBlocklistApi.addIpBlock', 'ipBlocklistApi.updateIpBlock', 'ipBlocklistApi.removeIpBlock', 'ipBlocklistApi.checkIpBlock'],
    complete: (before, partial) => (before.length === 0 ? SUBS.filter((s) => s.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      const { rest, bool, value } = parseArgs(args, ['for', 'reason', 'network'])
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

      const ip = rest[0] || fail('usage: ipblock check <ip>')
      const result = await checkIpBlock(ip)
      if (asJson(ctx, json, result)) return
      ctx.print(result.blocked ? `${result.ip} is blocked` : `${result.ip} is not blocked`, result.blocked ? 'error' : 'ok')
      if (result.entries.length) ctx.print(rows(result.entries))
    },
  },
]
