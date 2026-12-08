import { useStore } from '../../store/useStore'
import { useGrailsStore } from '../../store/grailsStore'
import {
  fetchGrails, getGrailState, getMyGrails, isGrailGroup, setSongGrailed, claimGrails,
  type GrailRow, type GrailSong,
} from '../grailsApi'
import { getSongById } from '../juicewrldApi'
import { completeSongs, songFromArg } from './player'
import { asJson, fail, parseArgs, table, type TermCommand, type TermCtx } from './types'

// Grails from the terminal: the same API as the Grails page and the trophy
// buttons (lib/grailsApi.ts, docs/29-grails.md).

const USAGE = [
  'grails [--era <name>] [--sort top|az] [--versions] [--search <text>] [--page N] [--json]   the most-wanted unsurfaced songs',
  'grails mine [--json]          your grails (on this device until you sign in)',
  'grails song <song> [--json]   a song\'s count and whether you grail it',
  'grails claim                  move this device\'s signed-out grails to your account',
  'grails open [mine]            the Grails page',
  'grail <song|n|id:N>           grail an unsurfaced song (n: a row of the last grails list)',
  'ungrail <song|n|id:N>         drop it',
].join('\n  ')

const SUBS = ['mine', 'song', 'claim', 'open']

// Rows of the last `grails` / `grails mine` listing, so `grail 3` works.
let lastRows: { id: number; name: string }[] = []

async function songIdFor(arg: string): Promise<{ id: number; name: string }> {
  const word = arg.trim()
  if (!word) fail('name a song')
  const byId = /^id:(\d+)$/i.exec(word)
  if (byId) {
    const s = await getSongById(Number(byId[1]))
    return { id: s.id, name: s.name }
  }
  if (/^\d+$/.test(word) && lastRows.length) {
    return lastRows[Number(word) - 1] ?? fail(`pick a number from 1 to ${lastRows.length}`)
  }
  const s = await songFromArg(word)
  return { id: s.id, name: s.name }
}

function rowName(r: GrailRow): string {
  if (isGrailGroup(r)) return r.versions.length > 1 ? `${r.name} (${r.versions.length} versions)` : r.name
  return r.version_title ? `${r.name} · ${r.version_title}` : r.name
}

function printMine(ctx: TermCtx, rows: GrailSong[]): void {
  lastRows = rows.map((r) => ({ id: r.id, name: r.name }))
  if (!rows.length) { ctx.print('no grails yet - grail <song>', 'dim'); return }
  ctx.print(table([
    ['#', 'Song', 'Era', 'Grails', ''],
    ...rows.map((r, i) => [
      String(i + 1),
      r.version_title ? `${r.name} · ${r.version_title}` : r.name,
      r.era?.name ?? '',
      String(r.grail_count),
      r.category === 'unsurfaced' ? '' : 'surfaced',
    ]),
  ]), 'plain')
}

async function setGrail(args: string, ctx: TermCtx, on: boolean): Promise<void> {
  const { rest, bool } = parseArgs(args)
  const song = await songIdFor(rest.join(' '))
  const state = await setSongGrailed(song.id, on)
  useGrailsStore.getState().note([{ id: song.id, grail_count: state.grail_count, grailed: state.grailed }])
  if (useGrailsStore.getState().mineLoaded) void useGrailsStore.getState().loadMine(true)
  if (asJson(ctx, bool.has('json'), state)) return
  ctx.print(`${on ? 'grailed' : 'removed'} ${song.name} · ${state.grail_count} ${state.grail_count === 1 ? 'grail' : 'grails'}`, 'ok')
}

export const GRAIL_COMMANDS: TermCommand[] = [
  {
    name: 'grails', group: 'Content',
    usage: 'grails [--era <name>] [--sort top|az] [--versions] [--search <text>] · mine · song <song> · claim · open [mine]',
    description: `The unsurfaced songs fans want most, ranked by how many people grail them, and your own grails.\n  ${USAGE}`,
    covers: [
      'grailsApi.fetchGrails', 'grailsApi.getMyGrails', 'grailsApi.getGrailState', 'grailsApi.claimGrails',
    ],
    complete: (before, partial) => (before.length === 0
      ? SUBS.filter((s) => s.startsWith(partial.toLowerCase()))
      : before[0] === 'song' ? completeSongs(before.slice(1), partial) : []),
    run: async (args, ctx) => {
      const m = /^(\S+)\s*([\s\S]*)$/.exec(args.trim())
      const first = (m?.[1] ?? '').toLowerCase()
      const sub = SUBS.includes(first) ? first : 'list'
      const tail = SUBS.includes(first) ? (m?.[2] ?? '') : args

      if (sub === 'open') {
        useGrailsStore.getState().setTab(tail.trim().toLowerCase() === 'mine' ? 'mine' : 'top')
        useStore.getState().setActiveView('grails')
        ctx.print('opened Grails', 'dim')
        return
      }

      if (sub === 'mine') {
        const { bool } = parseArgs(tail)
        const data = await getMyGrails(ctx.signal)
        if (asJson(ctx, bool.has('json'), data)) return
        if (!useStore.getState().account && data.count) ctx.print('signed out: these stay on this device until you sign in', 'dim')
        printMine(ctx, data.results)
        return
      }

      if (sub === 'song') {
        const { rest, bool } = parseArgs(tail)
        const song = await songIdFor(rest.join(' '))
        const state = await getGrailState(song.id, ctx.signal)
        if (asJson(ctx, bool.has('json'), state)) return
        ctx.print(`${song.name} · ${state.grail_count} ${state.grail_count === 1 ? 'grail' : 'grails'}${state.grailed ? ' · you grail it' : ''}${state.grailable ? '' : ' · not unsurfaced, can\'t be grailed'}`, 'plain')
        return
      }

      if (sub === 'claim') {
        if (!useStore.getState().account) fail('sign in first (login)')
        const res = await claimGrails()
        ctx.print(res ? `moved ${res.claimed} grail${res.claimed === 1 ? '' : 's'} to your account${res.merged ? ` (${res.merged} you already had)` : ''}` : 'nothing to move: this device has no signed-out grails', res ? 'ok' : 'dim')
        return
      }

      const { bool, value } = parseArgs(tail, ['era', 'sort', 'search', 'page'])
      const sort = value.get('sort')?.toLowerCase()
      if (sort && sort !== 'top' && sort !== 'az') fail('--sort is top or az')
      const page = value.has('page') ? Number(value.get('page')) : 1
      if (!Number.isInteger(page) || page < 1) fail('--page needs a whole number')
      const data = await fetchGrails({
        sort: (sort as 'top' | 'az' | undefined) ?? 'top',
        group: bool.has('versions') ? 'version' : 'song',
        era: value.get('era'),
        q: value.get('search'),
        page,
        signal: ctx.signal,
      })
      useGrailsStore.getState().note(data.results)
      if (asJson(ctx, bool.has('json'), data)) return
      lastRows = data.results.map((r) => ({ id: isGrailGroup(r) ? r.song.id : r.id, name: r.name }))
      if (!data.results.length) { ctx.print('no unsurfaced songs match', 'dim'); return }
      ctx.print(`${data.count} songs · page ${data.page} of ${data.pages}`, 'dim')
      ctx.print(table([
        ['#', 'Rank', 'Song', 'Era', 'Grails', ''],
        ...data.results.map((r, i) => [
          String(i + 1), r.rank ? String(r.rank) : '-', rowName(r), r.era?.name ?? '', String(r.grail_count), r.grailed ? 'yours' : '',
        ]),
      ]), 'plain')
      if (data.next) ctx.print(`more: grails --page ${data.next}`, 'dim')
      ctx.print('grail <n> grails a row', 'dim')
    },
  },
  {
    name: 'grail', group: 'Content',
    usage: 'grail <song|n|id:N>',
    description: 'Grail an unsurfaced song: mark it as one you want most. Works signed out too; signing in moves those to your account.',
    covers: ['grailsApi.setSongGrailed'],
    complete: (before, partial) => completeSongs(before, partial),
    run: (args, ctx) => setGrail(args, ctx, true),
  },
  {
    name: 'ungrail', group: 'Content',
    usage: 'ungrail <song|n|id:N>',
    description: 'Drop a grail, including one on a song that has since surfaced.',
    covers: ['grailsApi.setSongGrailed'],
    complete: (before, partial) => completeSongs(before, partial),
    run: (args, ctx) => setGrail(args, ctx, false),
  },
]
