import { useStore } from '../../store/useStore'
import {
  createPerson, getCatalogueStats, getCollaborations, getPeople, getPerson, getPersonNames, getPersonSuggestions,
  getSongGraph, isMergeResult, PEOPLE_SORTS, PERSON_ROLES, personKey, reviewPersonSuggestion, ROLE_LABELS,
  suggestPersonChange, updatePerson, withdrawPersonSuggestion,
  type PeopleSort, type PersonChanges, type PersonDetail, type PersonRole, type PersonSuggestionStatus,
} from '../discoveryApi'
import { openPeopleList, openPerson } from '../peopleNav'
import { canPropose, isChannelManager } from '../userApi'
import { songFromArg } from './player'
import { asJson, fail, idArg, oneLine, parseArgs, type TermCommand, type TermCtx } from './types'

// The discovery pages from the terminal (docs/36-discovery.md): the people
// index and person pages, collaborations, catalogue stats and the song web.

const STATUSES: PersonSuggestionStatus[] = ['pending', 'approved', 'rejected']
const PERSON_SUBS = ['open', 'new', 'edit', 'suggestions', 'withdraw', 'queue-fixes', 'review']

const PERSON_USAGE = [
  'person <name|slug> [--json]                    their credits by era',
  'person open <name|slug>                        open their page',
  'person new <name> [--bio <text>]               trusted: add someone the index missed',
  'person edit <name|slug> [--name <n>] [--bio <text>] [--aliases "a, b"] [--image <url|path>]',
  '           [--merge <name|slug>] [--add-credit "<song>:<role>"] [--remove-credit "<song>:<role>"] [--note <text>]',
  '    trusted accounts save at once; anyone else signed in sends the change for review',
  `    roles: ${PERSON_ROLES.join(', ')}`,
  'person suggestions [--status pending|approved|rejected] [--json]   changes you sent',
  'person withdraw <suggestion id>                take back a pending change',
  'person queue-fixes [--status ...] [--json]     trusted: everyone\'s changes waiting for review',
  'person review <suggestion id> approve|reject [<note>]   trusted: review a change',
].join('\n  ')

function trusted(): boolean {
  const { account, channels } = useStore.getState()
  return !!account && isChannelManager(account, channels.find((c) => c.is_primary)?.slug, true)
}

function needSignedIn(): void {
  const { account } = useStore.getState()
  if (!account) fail('sign in first (login)')
  if (!canPropose(account)) fail(account?.proposals_blocked_reason ? `you can't propose edits: ${account.proposals_blocked_reason}` : 'your account can\'t propose edits')
}

function needTrusted(what: string): void {
  if (!useStore.getState().account) fail('sign in first (login)')
  if (!trusted()) fail(`${what} is for trusted accounts`)
}

function statusArg(word: string | undefined): PersonSuggestionStatus | '' {
  if (!word) return ''
  const s = word.toLowerCase() as PersonSuggestionStatus
  return STATUSES.includes(s) ? s : fail(`--status is one of: ${STATUSES.join(', ')}`)
}

function roleArg(word: string | undefined): PersonRole | '' {
  if (!word) return ''
  const r = word.toLowerCase().replace(/[\s-]+/g, '_').replace(/s$/, '') as PersonRole
  return PERSON_ROLES.includes(r) ? r : fail(`a role is one of: ${PERSON_ROLES.join(', ')}`)
}

/** A person's slug from a name, an alias or a slug. */
async function slugFor(arg: string, signal?: AbortSignal): Promise<string> {
  const text = arg.trim()
  if (!text) fail('name someone')
  const names = await getPersonNames()
  const hit = names.names[personKey(text)]
  if (hit) return hit
  if (names.people[text]) return text
  const page = await getPeople({ q: text, pageSize: 5, signal })
  if (!page.results.length) fail(`nobody called "${text}" in the people index (people <search>)`)
  return page.results[0].slug
}

async function creditArg(word: string): Promise<{ song: number; role: PersonRole }> {
  const at = word.lastIndexOf(':')
  if (at <= 0) fail('a credit is "<song>:<role>", e.g. "Lucid Dreams:producer"')
  const role = roleArg(word.slice(at + 1)) || fail('name a role after the colon')
  const songText = word.slice(0, at).trim()
  const song = /^id:\d+$/i.test(songText) ? Number(songText.slice(3)) : (await songFromArg(songText)).id
  return { song, role }
}

function printPerson(ctx: TermCtx, p: PersonDetail): void {
  ctx.print(`${p.name}  (${p.slug})`, 'plain')
  const roles = p.roles.map((r) => `${ROLE_LABELS[r]} ${p.role_counts[r] ?? 0}`).join(' · ')
  ctx.print(`  ${p.song_count} songs · ${p.released_count} released · ${p.play_count.toLocaleString()} plays${roles ? ` · ${roles}` : ''}`, 'dim')
  if (p.aliases.length) ctx.print(`  also: ${p.aliases.join(', ')}`, 'dim')
  if (p.bio) ctx.print(`  ${oneLine(p.bio, 200)}`, 'plain')
  for (const era of p.eras_detail) {
    ctx.print(`${era.name}${era.time_frame ? ` (${era.time_frame})` : ''}`, 'plain')
    for (const s of era.songs) {
      ctx.print(`  #${String(s.id).padEnd(6)} ${s.name}  ·  ${s.roles.map((r) => ROLE_LABELS[r]).join(', ')}${s.has_audio ? '' : '  (no audio)'}`, 'plain')
    }
  }
  if (p.often_with.length) ctx.print(`often with: ${p.often_with.map((o) => `${o.name} (${o.shared})`).join(', ')}`, 'dim')
  ctx.print(`open the page: person open ${p.slug}`, 'dim')
}

async function personChanges(value: Map<string, string>): Promise<PersonChanges> {
  const c: PersonChanges = {}
  if (value.has('name')) c.name = value.get('name')!
  if (value.has('bio')) c.bio = value.get('bio')!
  if (value.has('aliases')) c.aliases = value.get('aliases')!.split(/[,\n]/).map((a) => a.trim()).filter(Boolean)
  if (value.has('image')) c.image_path = value.get('image')!
  if (value.has('merge')) c.merge_into = await slugFor(value.get('merge')!)
  if (value.has('add-credit')) c.add_credits = [await creditArg(value.get('add-credit')!)]
  if (value.has('remove-credit')) c.remove_credits = [await creditArg(value.get('remove-credit')!)]
  return c
}

const EDIT_FLAGS = ['name', 'bio', 'aliases', 'image', 'merge', 'add-credit', 'remove-credit', 'note', 'status']

export const DISCOVERY_COMMANDS: TermCommand[] = [
  {
    name: 'people', group: 'Content',
    usage: 'people [<search>] [--role producer|engineer|artist|leaker|cover_artist] [--era <era>] [--sort songs|az|plays|released] [--page N] [--json] [--open]',
    description: 'The people index: everyone credited on a song (producers, engineers, featured artists, leakers, cover artists). "person <name>" shows one; "open people" is the page.',
    covers: ['discoveryApi.getPeople'],
    complete: (before, partial) => {
      const last = before[before.length - 1]
      if (last === '--role') return PERSON_ROLES.filter((r) => r.startsWith(partial.toLowerCase()))
      if (last === '--sort') return PEOPLE_SORTS.filter((s) => s.startsWith(partial.toLowerCase()))
      return []
    },
    run: async (args, ctx) => {
      const { rest, bool, value } = parseArgs(args, ['role', 'era', 'sort', 'page'])
      if (bool.has('open')) { openPeopleList(); ctx.print('opened People', 'ok'); return }
      const sort = (value.get('sort') ?? 'songs').toLowerCase() as PeopleSort
      if (!PEOPLE_SORTS.includes(sort)) fail(`--sort is one of: ${PEOPLE_SORTS.join(', ')}`)
      const page = value.has('page') ? idArg(value.get('page'), 'people --page N') : 1
      const data = await getPeople({ q: rest.join(' '), role: roleArg(value.get('role')), era: value.get('era'), sort, page, signal: ctx.signal })
      if (asJson(ctx, bool.has('json'), data)) return
      const pages = Math.max(1, Math.ceil(data.count / 60))
      ctx.print(`${data.count.toLocaleString()} ${data.count === 1 ? 'person' : 'people'} · page ${page} of ${pages}`, 'plain')
      for (const p of data.results) {
        const roles = p.roles.map((r) => ROLE_LABELS[r]).join(', ')
        ctx.print(`  ${String(p.song_count).padStart(4)}  ${p.name.padEnd(28)} ${roles}`, 'plain')
      }
      if (data.next) ctx.print(`more: add --page ${page + 1}`, 'dim')
      ctx.print('one person: person <name>', 'dim')
    },
  },
  {
    name: 'person', group: 'Content',
    usage: 'person <name|slug> · open|new|edit <name> · suggestions · withdraw <sid> · queue-fixes · review <sid> approve|reject',
    description: `One person from the people index: their credits by era, who they often work with. Trusted accounts edit people at once; anyone else signed in sends changes for review.\n  ${PERSON_USAGE}`,
    covers: [
      'discoveryApi.getPerson', 'discoveryApi.getPersonNames', 'discoveryApi.createPerson', 'discoveryApi.updatePerson',
      'discoveryApi.suggestPersonChange', 'discoveryApi.getPersonSuggestions', 'discoveryApi.withdrawPersonSuggestion',
      'discoveryApi.reviewPersonSuggestion',
    ],
    complete: (before, partial) => (before.length === 0
      ? PERSON_SUBS.filter((s) => s.startsWith(partial.toLowerCase()))
      : before[0] === 'review' && before.length === 2 ? ['approve', 'reject'].filter((a) => a.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      const m = /^(\S+)\s*([\s\S]*)$/.exec(args.trim())
      const first = (m?.[1] ?? '').toLowerCase()
      if (!first) fail(`usage:\n  ${PERSON_USAGE}`)
      const sub = PERSON_SUBS.includes(first) ? first : 'show'
      const tail = sub === 'show' ? args : (m?.[2] ?? '')
      const { rest, bool, value } = parseArgs(tail, EDIT_FLAGS)

      if (sub === 'show') {
        const p = await getPerson(await slugFor(rest.join(' '), ctx.signal), ctx.signal)
        if (asJson(ctx, bool.has('json'), p)) return
        printPerson(ctx, p)
        return
      }

      if (sub === 'open') {
        const slug = await slugFor(rest.join(' '), ctx.signal)
        openPerson(slug)
        ctx.print(`opened ${slug}`, 'ok')
        return
      }

      if (sub === 'new') {
        needTrusted('adding people')
        const name = rest.join(' ').trim() || fail('usage: person new <name> [--bio <text>]')
        const p = await createPerson(name, value.has('bio') ? { bio: value.get('bio') } : {})
        ctx.print(`added ${p.name} (${p.slug}); give them credits: person edit ${p.slug} --add-credit "<song>:<role>"`, 'ok')
        return
      }

      if (sub === 'edit') {
        needSignedIn()
        const slug = await slugFor(rest.join(' '), ctx.signal)
        const changes = await personChanges(value)
        if (!Object.keys(changes).length) fail('nothing to change: pass --name, --bio, --aliases, --image, --merge, --add-credit or --remove-credit')
        if (trusted()) {
          if (changes.merge_into) {
            const r = await suggestPersonChange(slug, changes, value.get('note') ?? '')
            ctx.print(isMergeResult(r) ? `merged into ${r.slug ?? changes.merge_into}` : `saved #${r.id}`, 'ok')
            return
          }
          const p = await updatePerson(slug, changes)
          ctx.print(`${p.name} saved`, 'ok')
          return
        }
        const sent = await suggestPersonChange(slug, changes, value.get('note') ?? '')
        if (isMergeResult(sent) || sent.status === 'approved') { ctx.print('saved', 'ok'); return }
        ctx.print(`sent for review as suggestion #${sent.id}; a trusted member will look at it (person suggestions)`, 'ok')
        return
      }

      if (sub === 'suggestions' || sub === 'queue-fixes') {
        const queue = sub === 'queue-fixes'
        if (queue) needTrusted('reviewing people fixes')
        else if (!useStore.getState().account) fail('sign in first (login)')
        const page = await getPersonSuggestions({ queue, status: statusArg(value.get('status')), limit: 200 }, ctx.signal)
        if (asJson(ctx, bool.has('json'), page)) return
        ctx.print(`${page.count} ${queue ? 'fix' : 'suggestion'}${page.count === 1 ? '' : queue ? 'es' : 's'}`, 'plain')
        for (const p of page.results) {
          const d = p.proposed_data
          const what = [
            d.name != null && `name → ${d.name}`,
            d.bio != null && 'bio',
            d.aliases != null && `aliases → ${d.aliases.join(', ')}`,
            d.image_path != null && 'picture',
            d.merge_into && `merge into ${d.merge_into_name ?? d.merge_into}`,
            d.add_credits?.length && `add ${d.add_credits.map((c) => `${c.song_name ?? `#${c.song}`} (${c.role})`).join(', ')}`,
            d.remove_credits?.length && `remove ${d.remove_credits.map((c) => `${c.song_name ?? `#${c.song}`} (${c.role})`).join(', ')}`,
          ].filter(Boolean).join('; ')
          ctx.print(`#${String(p.id).padEnd(6)} ${p.status.padEnd(8)} ${p.person.name}${queue ? ` by ${p.username ?? 'someone'}` : ''}`, 'plain')
          ctx.print(`         ${what || 'no changes'}`, 'dim')
          if (p.notes) ctx.print(`         note: ${p.notes}`, 'dim')
          if (p.review_notes) ctx.print(`         review: ${p.review_notes}${p.reviewer_username ? ` (${p.reviewer_username})` : ''}`, 'dim')
        }
        if (queue && page.results.some((p) => p.status === 'pending')) ctx.print('review one: person review <id> approve|reject [note]', 'dim')
        return
      }

      if (sub === 'withdraw') {
        const sid = idArg(rest[0], 'person withdraw <suggestion id>')
        await withdrawPersonSuggestion(sid)
        ctx.print(`suggestion #${sid} withdrawn`, 'ok')
        return
      }

      // review
      needTrusted('reviewing people fixes')
      const sid = idArg(rest[0], 'person review <suggestion id> approve|reject [note]')
      const action = (rest[1] ?? '').toLowerCase()
      if (action !== 'approve' && action !== 'reject') fail('usage: person review <suggestion id> approve|reject [note]')
      const done = await reviewPersonSuggestion(sid, action as 'approve' | 'reject', rest.slice(2).join(' '))
      ctx.print(isMergeResult(done) ? `#${sid} approved: merged into ${done.slug ?? 'the other person'}` : `#${sid} ${done.status}`, 'ok')
    },
  },
  {
    name: 'collabs', group: 'Content',
    usage: 'collabs [<search>] [--sort songs|released|plays] [--json]',
    description: 'Every artist billed with Juice, ranked by songs together, with their best-known songs. "open collabs" is the page.',
    covers: ['discoveryApi.getCollaborations'],
    run: async (args, ctx) => {
      const { rest, bool, value } = parseArgs(args, ['sort'])
      const data = await getCollaborations(ctx.signal)
      const needle = rest.join(' ').trim().toLowerCase()
      const sort = (value.get('sort') ?? 'songs').toLowerCase()
      if (!['songs', 'released', 'plays'].includes(sort)) fail('--sort is one of: songs, released, plays')
      let rows = data.results.filter((c) => !needle || c.name.toLowerCase().includes(needle))
      if (sort !== 'songs') rows = [...rows].sort((a, b) => (sort === 'released' ? b.released - a.released : b.plays - a.plays) || b.songs - a.songs)
      if (asJson(ctx, bool.has('json'), { ...data, results: rows })) return
      ctx.print(`${rows.length} artist${rows.length === 1 ? '' : 's'} billed with Juice`, 'plain')
      for (const c of rows) {
        ctx.print(`  ${String(c.songs).padStart(4)}  ${c.name.padEnd(26)} ${c.released} released · ${c.plays.toLocaleString()} plays`, 'plain')
        if (c.top_songs.length) ctx.print(`        ${c.top_songs.map((s) => s.name).join(', ')}`, 'dim')
      }
      ctx.print('all their credits: person <name>', 'dim')
    },
  },
  {
    name: 'catstats', group: 'Content',
    usage: 'catstats [--json]',
    description: 'Catalogue stats: songs by era and category, leaks and recordings per year, versions, top producers and engineers, tempo and keys. "open catalogue-stats" is the page.',
    covers: ['discoveryApi.getCatalogueStats'],
    run: async (args, ctx) => {
      const { bool } = parseArgs(args)
      const s = await getCatalogueStats(ctx.signal)
      if (asJson(ctx, bool.has('json'), s)) return
      const c = s.categories
      ctx.print(`${s.total_songs.toLocaleString()} songs · ${c.released} released · ${c.unreleased} unreleased · ${c.unsurfaced} unsurfaced · ${c.recording_session} sessions`, 'plain')
      ctx.print('By era', 'plain')
      for (const e of s.eras) ctx.print(`  ${String(e.total).padStart(5)}  ${e.name}`, 'plain')
      if (s.leaks_per_year.length) ctx.print(`Leaks per year: ${s.leaks_per_year.map((y) => `${y.year} ${y.count}`).join(' · ')}`, 'plain')
      if (s.recorded_per_year.length) ctx.print(`Recorded per year: ${s.recorded_per_year.map((y) => `${y.year} ${y.count}`).join(' · ')}`, 'plain')
      if (s.leak_types.length) ctx.print(`Kinds of leak: ${s.leak_types.map((t) => `${t.type} ${t.count}`).join(' · ')}`, 'plain')
      ctx.print(`Versions: ${s.versions.groups} groups covering ${s.versions.songs_in_groups} songs`, 'plain')
      ctx.print(`People: ${s.people.total} · top producers ${s.people.top_producers.slice(0, 5).map((p) => `${p.name} (${p.songs})`).join(', ')}`, 'plain')
      ctx.print(s.tempo.known ? `Tempo known for ${s.tempo.known} songs` : 'Tempo: data coming', 'dim')
      ctx.print(s.keys.known ? `Key known for ${s.keys.known} songs` : 'Keys: data coming', 'dim')
      if (s.group_buys) ctx.print(`Group buys: ${s.group_buys.total} (${s.group_buys.finished} finished, ${s.group_buys.ongoing} ongoing)`, 'plain')
    },
  },
  {
    name: 'songweb', group: 'Content',
    usage: 'songweb [<song>] [--json]',
    description: 'The song web: every song linked to songs sharing a producer, an album, a key or a close tempo. With a song, lists its links. "open song-web" is the map.',
    covers: ['discoveryApi.getSongGraph'],
    run: async (args, ctx) => {
      const { rest, bool } = parseArgs(args)
      const g = await getSongGraph(ctx.signal)
      const text = rest.join(' ').trim()
      if (!text) {
        if (asJson(ctx, bool.has('json'), { hash: g.hash, generated_at: g.generated_at, songs: g.nodes.length, edge_counts: g.edge_counts })) return
        ctx.print(`${g.nodes.length.toLocaleString()} songs · ${g.edges.length.toLocaleString()} links`, 'plain')
        for (const k of g.kinds) ctx.print(`  ${String(g.edge_counts[k] ?? 0).padStart(6)}  ${k}${(g.edge_counts[k] ?? 0) === 0 ? ' (data coming)' : ''}`, 'plain')
        ctx.print('one song\'s links: songweb <song> · the map: open song-web', 'dim')
        return
      }
      const song = await songFromArg(text)
      const at = g.nodes.findIndex((n) => n[0] === song.id)
      if (at < 0) fail(`${song.name} isn't in the song web`)
      const links = g.edges.filter((e) => e[0] === at || e[1] === at).map((e) => ({ other: g.nodes[e[0] === at ? e[1] : e[0]], kind: g.kinds[e[2]], weight: e[3] }))
      if (asJson(ctx, bool.has('json'), links.map((l) => ({ id: l.other[0], name: l.other[1], kind: l.kind, weight: l.weight })))) return
      ctx.print(`${song.name} · ${links.length} link${links.length === 1 ? '' : 's'}`, 'plain')
      for (const k of g.kinds) {
        const of = links.filter((l) => l.kind === k).sort((a, b) => b.weight - a.weight)
        if (!of.length) continue
        ctx.print(`  ${k}`, 'plain')
        for (const l of of) ctx.print(`    #${String(l.other[0]).padEnd(6)} ${l.other[1]}  ·  ${g.eras[l.other[2]] ?? ''}`, 'plain')
      }
    },
  },
]
