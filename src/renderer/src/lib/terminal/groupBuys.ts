import { loadAllSongs } from '../juicewrldApi'
import {
  fetchAllGroupBuys, fetchGroupBuys, fetchGroupBuyStats, formatBuyDate, formatUsd, getGroupBuy, getGroupBuyProposals,
  GROUP_BUY_OG, GROUP_BUY_OUTCOMES, groupBuysChanged, OG_LABEL, OUTCOME_LABEL, proposeGroupBuy, reviewGroupBuyProposal, withdrawGroupBuyProposal,
  type GroupBuy, type GroupBuyInput, type GroupBuyOg, type GroupBuyOutcome, type GroupBuyProposal, type GroupBuyProposalStatus,
} from '../groupBuysApi'
import { asJson, confirmAction, fail, idArg, oneLine, parseArgs, parseBool, pickByName, table, type TermCommand, type TermCtx } from './types'

// Group buy history from the terminal: the list with the page's filters, one
// buy, the headline numbers, and (anyone signed in) proposing adds, edits and
// removals, which trusted accounts review here too. Amounts are what fans listed.

const LIST_USAGE = 'groupbuys [--outcome o] [--era name] [--year YYYY] [--song id|name] [--q text] [--fakes] [--all] [--page N] [--json]'

const USAGE = [
  'groupbuy <id> [--json]                    one buy',
  'groupbuy stats [--fakes] [--json]         totals and buys per year',
  'anyone signed in (sent for review; a trusted account\'s own change applies at once):',
  'groupbuy add --song <id|name>[,...] [fields] [-- <notes>]',
  'groupbuy edit <id> [fields] [-- <notes>]',
  'groupbuy rm <id> [-y]',
  'groupbuy proposals [--queue] [--status pending|approved|rejected] [--json]',
  'groupbuy withdraw <proposal id>',
  'trusted accounts:',
  'groupbuy approve <proposal id> [-- <review notes>]',
  'groupbuy reject <proposal id> [-- <review notes>]',
  'fields: --title t --goal $N --raised $N --start YYYY-MM-DD --end YYYY-MM-DD --outcome o --og yes|no|unknown',
  '        --blind on|off --fake on|off --host name   (use "" or none to clear)',
].join('\n  ')

const SUBS = ['stats', 'add', 'edit', 'rm', 'proposals', 'withdraw', 'approve', 'reject']
const VALUED = ['outcome', 'era', 'year', 'song', 'q', 'page', 'title', 'goal', 'raised', 'start', 'end', 'og', 'blind', 'fake', 'host', 'status']

function pick<T extends string>(value: string | undefined, allowed: readonly T[], name: string): T | undefined {
  if (value === undefined) return undefined
  const v = value.toLowerCase().replace(/[\s-]+/g, '_') as T
  return allowed.includes(v) ? v : fail(`${name} is one of: ${allowed.join(', ')}`)
}

const cleared = (v: string): boolean => v === '' || v.toLowerCase() === 'none' || v.toLowerCase() === 'null'

async function songIds(spec: string, signal: AbortSignal): Promise<number[]> {
  const parts = spec.split(',').map((s) => s.trim()).filter(Boolean)
  if (parts.every((p) => /^\d+$/.test(p))) return parts.map(Number)
  const songs = await loadAllSongs()
  if (signal.aborted) fail('cancelled')
  return parts.map((p) => {
    if (/^\d+$/.test(p)) return Number(p)
    const hit = pickByName(songs, (s) => s.name, p)
    return hit ? hit.id : fail(`no single song matches "${p}" (use its id)`)
  })
}

async function fieldsFrom(value: Map<string, string>, notes: string, signal: AbortSignal): Promise<GroupBuyInput> {
  const out: GroupBuyInput = {}
  const flag = (key: string): boolean | undefined => {
    const v = value.get(key)
    if (v === undefined) return undefined
    const b = parseBool(v)
    return b === null ? fail(`--${key} is on or off`) : b
  }
  if (value.has('song')) out.songs = await songIds(value.get('song')!, signal)
  if (value.has('title')) out.title = value.get('title')!
  for (const [key, field] of [['goal', 'goal_usd'], ['raised', 'raised_usd']] as const) {
    const v = value.get(key)
    if (v !== undefined) out[field] = cleared(v) ? null : v
  }
  for (const [key, field] of [['start', 'started_on'], ['end', 'ended_on']] as const) {
    const v = value.get(key)
    if (v === undefined) continue
    if (!cleared(v) && !/^\d{4}-\d{2}-\d{2}$/.test(v)) fail(`--${key} is a date like 2019-06-05`)
    out[field] = cleared(v) ? null : v
  }
  const outcome = pick<GroupBuyOutcome>(value.get('outcome'), GROUP_BUY_OUTCOMES, '--outcome')
  if (outcome) out.outcome = outcome
  const og = pick<GroupBuyOg>(value.get('og'), GROUP_BUY_OG, '--og')
  if (og) out.og_surfaced = og
  const blind = flag('blind')
  if (blind !== undefined) out.blind = blind
  const fake = flag('fake')
  if (fake !== undefined) out.is_fake = fake
  if (value.has('host')) out.host = cleared(value.get('host')!) ? '' : value.get('host')!
  if (notes) out.notes = cleared(notes) ? '' : notes
  return out
}

function songNames(b: GroupBuy): string {
  return b.songs?.length ? b.songs.map((s) => s.name).join(' / ') : b.title
}

function printBuy(ctx: TermCtx, b: GroupBuy): void {
  ctx.print(`#${b.id} ${b.title}${b.is_fake ? '  (fake)' : ''}`, b.is_fake ? 'error' : 'plain')
  ctx.print(`   ${OUTCOME_LABEL[b.outcome]} · listed goal ${formatUsd(b.goal_usd)}${b.raised_usd != null ? ` · listed raised ${formatUsd(b.raised_usd)}` : ''}${b.blind ? ' · blind' : ''}`, 'dim')
  ctx.print(`   ${formatBuyDate(b.started_on)} to ${formatBuyDate(b.ended_on)} · OG file surfaced: ${OG_LABEL[b.og_surfaced]}${b.host ? ` · host ${b.host}` : ''}`, 'dim')
  for (const s of b.songs ?? []) ctx.print(`   song ${s.id}  ${s.name}${s.era ? ` (${s.era.name})` : ''}`, 'plain')
  if (b.notes) ctx.print(`   ${b.notes.replace(/\n/g, '\n   ')}`, 'plain')
}

function printProposal(ctx: TermCtx, p: GroupBuyProposal): void {
  const target = p.group_buy ? `#${p.group_buy}` : 'new'
  ctx.print(`proposal ${p.id}: ${p.change_type} ${target} ${p.group_buy_title ?? p.proposed_data.title ?? ''} · ${p.status}${p.editor_username ? ` · by ${p.editor_username}` : ''}`, p.status === 'rejected' ? 'error' : p.status === 'approved' ? 'ok' : 'plain')
  const keys = Object.keys(p.proposed_data)
  if (keys.length) ctx.print(`   ${keys.map((k) => `${k}=${oneLine(JSON.stringify((p.proposed_data as Record<string, unknown>)[k]), 40)}`).join('  ')}`, 'dim')
  if (p.editor_notes) ctx.print(`   note: ${p.editor_notes}`, 'dim')
  if (p.review_notes) ctx.print(`   review: ${p.review_notes}`, 'dim')
}

function reportProposal(ctx: TermCtx, p: GroupBuyProposal): void {
  if (p.status === 'approved') {
    groupBuysChanged()
    ctx.print(`saved${p.group_buy ? ` (#${p.group_buy})` : ''}`, 'ok')
  } else {
    ctx.print(`sent for review as proposal ${p.id}`, 'ok')
  }
}

export const GROUP_BUY_COMMANDS: TermCommand[] = [
  {
    name: 'groupbuys', aliases: ['group-buys'], group: 'Content',
    usage: LIST_USAGE,
    description: 'Fan group buy history: listed goal, dates, outcome and whether the OG file surfaced. Same filters as the Group buys page',
    // songGroupBuys is the song page's cached `?song=` read; `--song` makes the same request.
    covers: ['groupBuysApi.fetchGroupBuys', 'groupBuysApi.fetchAllGroupBuys', 'groupBuysApi.songGroupBuys'],
    complete: (before, partial) => {
      const last = before[before.length - 1]
      if (last === '--outcome') return GROUP_BUY_OUTCOMES.filter((o) => o.startsWith(partial.toLowerCase()))
      return []
    },
    run: async (args, ctx) => {
      const { bool, value } = parseArgs(args, VALUED)
      const year = value.has('year') ? Number(value.get('year')) : null
      if (year !== null && !Number.isInteger(year)) fail(`usage: ${LIST_USAGE}`)
      const filters = {
        outcome: pick<GroupBuyOutcome>(value.get('outcome'), GROUP_BUY_OUTCOMES, '--outcome'),
        era: value.get('era'),
        year,
        song: value.has('song') ? (await songIds(value.get('song')!, ctx.signal))[0] : null,
        q: value.get('q'),
        fakes: bool.has('fakes'),
      }
      let buys: GroupBuy[]
      let count: number
      if (bool.has('all')) {
        buys = await fetchAllGroupBuys(filters, ctx.signal)
        count = buys.length
      } else {
        const page = await fetchGroupBuys({ ...filters, page: Number(value.get('page') ?? 1) || 1 }, ctx.signal)
        buys = page.results
        count = page.count
        if (asJson(ctx, bool.has('json'), page)) return
      }
      if (asJson(ctx, bool.has('json'), buys)) return
      if (!buys.length) { ctx.print('no group buys match', 'dim'); return }
      ctx.print(table([
        ['id', 'songs', 'listed goal', 'started', 'ended', 'outcome', 'og'],
        ...buys.map((b) => [`#${b.id}`, `${songNames(b)}${b.is_fake ? ' (fake)' : ''}`, formatUsd(b.goal_usd), formatBuyDate(b.started_on), formatBuyDate(b.ended_on), OUTCOME_LABEL[b.outcome], OG_LABEL[b.og_surfaced]]),
      ], 44))
      if (count > buys.length) ctx.print(`${buys.length} of ${count} · --page N for more, --all for every one`, 'dim')
    },
  },
  {
    name: 'groupbuy', aliases: ['group-buy'], group: 'Content',
    usage: 'groupbuy <id> | stats | add | edit | rm | proposals | withdraw | approve | reject',
    description: 'One group buy, the totals, and proposing adds, edits and removals; trusted accounts review them',
    covers: [
      'groupBuysApi.getGroupBuy', 'groupBuysApi.fetchGroupBuyStats', 'groupBuysApi.proposeGroupBuy', 'groupBuysApi.getGroupBuyProposals',
      'groupBuysApi.withdrawGroupBuyProposal', 'groupBuysApi.reviewGroupBuyProposal',
    ],
    complete: (before, partial) => {
      const p = partial.toLowerCase()
      if (before.length === 0) return SUBS.filter((v) => v.startsWith(p))
      const last = before[before.length - 1]
      if (last === '--outcome') return GROUP_BUY_OUTCOMES.filter((o) => o.startsWith(p))
      if (last === '--og') return GROUP_BUY_OG.filter((o) => o.startsWith(p))
      return []
    },
    run: async (args, ctx) => {
      const dash = args.split(/\s+--(?:\s+|$)/)
      const text = dash.slice(1).join(' -- ').trim()
      const { rest, bool, value } = parseArgs(dash[0], VALUED)
      const sub = (rest.shift() ?? '').toLowerCase()
      const json = bool.has('json')

      if (!sub) fail(`usage:\n  ${USAGE}`)

      if (/^#?\d+$/.test(sub)) {
        const b = await getGroupBuy(Number(sub.replace('#', '')), ctx.signal)
        if (!asJson(ctx, json, b)) printBuy(ctx, b)
        return
      }

      if (sub === 'stats') {
        const s = await fetchGroupBuyStats(bool.has('fakes'), ctx.signal)
        if (asJson(ctx, json, s)) return
        ctx.print(`${s.total} group buys over ${s.songs} songs${s.includes_fakes ? ' (fakes included)' : s.fakes ? ` (${s.fakes} fake ones left out)` : ''}`)
        ctx.print(`finished ${s.finished} · not finished ${s.not_finished} · ongoing ${s.ongoing} · unknown ${s.unknown} · blind ${s.blind} · OG surfaced ${s.og_surfaced}`, 'dim')
        ctx.print(`listed goals met: ${formatUsd(s.goal_met_usd)}${s.raised_usd ? ` · listed raised: ${formatUsd(s.raised_usd)}` : ''}`, 'dim')
        if (s.by_year.length) {
          ctx.print(table([
            ['year', 'buys', 'finished', 'not finished', 'ongoing', 'goals met'],
            ...s.by_year.map((y) => [String(y.year), String(y.total), String(y.finished), String(y.not_finished + y.unknown), String(y.ongoing), formatUsd(y.goal_met_usd)]),
          ]))
        }
        return
      }

      if (sub === 'add') {
        if (!value.has('song') && !value.has('title')) fail('usage: groupbuy add --song <id|name>[,...] [fields] [-- <notes>]')
        reportProposal(ctx, await proposeGroupBuy('create', await fieldsFrom(value, text, ctx.signal)))
        return
      }

      if (sub === 'edit') {
        const id = idArg(rest[0]?.replace('#', ''), 'groupbuy edit <id> [fields] [-- <notes>]')
        const data = await fieldsFrom(value, text, ctx.signal)
        if (!Object.keys(data).length) fail(`nothing to change\n  ${USAGE}`)
        reportProposal(ctx, await proposeGroupBuy('update', data, id))
        return
      }

      if (sub === 'rm') {
        const id = idArg(rest[0]?.replace('#', ''), 'groupbuy rm <id> [-y]')
        if (!(await confirmAction(ctx, `Remove group buy #${id}?`, bool.has('y')))) return
        reportProposal(ctx, await proposeGroupBuy('delete', {}, id))
        return
      }

      if (sub === 'proposals') {
        const status = pick<GroupBuyProposalStatus>(value.get('status'), ['pending', 'approved', 'rejected'], '--status')
        const page = await getGroupBuyProposals({ queue: bool.has('queue'), status, limit: 100 }, ctx.signal)
        if (asJson(ctx, json, page)) return
        if (!page.results.length) { ctx.print('no proposals', 'dim'); return }
        page.results.forEach((p) => printProposal(ctx, p))
        if (page.count > page.results.length) ctx.print(`${page.results.length} of ${page.count}`, 'dim')
        return
      }

      if (sub === 'withdraw') {
        const id = idArg(rest[0], 'groupbuy withdraw <proposal id>')
        await withdrawGroupBuyProposal(id)
        ctx.print(`withdrew proposal ${id}`, 'ok')
        return
      }

      if (sub === 'approve' || sub === 'reject') {
        const id = idArg(rest[0], `groupbuy ${sub} <proposal id> [-- <review notes>]`)
        const p = await reviewGroupBuyProposal(id, sub, text)
        if (p.status === 'approved') groupBuysChanged()
        printProposal(ctx, p)
        return
      }

      fail(`usage:\n  ${USAGE}`)
    },
  },
]

