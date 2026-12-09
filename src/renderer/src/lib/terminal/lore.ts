import { useStore } from '../../store/useStore'
import {
  findLoreChapter, getLore, getLoreEvents, loreChapterText, loreDateLabel, updateLore, updateLoreEvents,
  type LoreEvent, type LoreSource,
} from '../loreApi'
import {
  followersSentence, getSocials, PLATFORM_LABELS, refreshSocials, socialAgoText, updateSocialAccount,
  type SocialGroup, type SocialPlatform,
} from '../socialsApi'
import { termAccess } from './access'
import { asJson, fail, parseArgs, parseJsonArg, table, type TermCommand } from './types'

// Juice Lore and the official socials from the terminal (backend
// docs/37-lore-and-socials.md). Long article edits are easier on the page;
// administrators can add one source or event at a time here, or replace the
// whole lists with JSON when they script them.

const LORE_USAGE = [
  'lore                                   the chapters',
  'lore <chapter | number>                read one chapter',
  'lore sources [--json]                  the numbered references',
  'lore events [year] [--json]            the chronology',
  'lore open                              open the Lore page',
  'admin:',
  'lore title -- <title>',
  'lore sources add --url <link> [--publisher <name>] [--date YYYY[-MM[-DD]]] -- <title>',
  'lore events add <YYYY[-MM[-DD]]> [--sources 3,7] -- <what happened>',
  'lore sources set -- <[{n,title,publisher,date,url}]>',
  'lore events set -- <[{date,text,sources}]>',
].join('\n  ')

const SOCIALS_USAGE = [
  'socials [platform] [--json]            accounts, follower counts and the newest posts',
  'socials open                           open the Socials page',
  'admin:',
  'socials refresh                        read every feed and count now',
  'socials set <id> followers <n|none> [--approx] [--at <iso time>]',
  'socials set <id> <label|handle|url|feed|sort|active|group> <value>',
].join('\n  ')

function sourceLine(s: LoreSource): string {
  return `${String(s.n).padStart(3)}. ${s.title}${s.publisher ? ` · ${s.publisher}` : ''}${s.date ? ` · ${s.date}` : ''}\n     ${s.url}`
}

function eventLine(e: LoreEvent): string {
  return `${loreDateLabel(e.date, e.precision).padEnd(20)} ${e.text}${e.sources.length ? ` [${e.sources.join(', ')}]` : ''}`
}

const PLATFORMS = Object.keys(PLATFORM_LABELS) as SocialPlatform[]

export const LORE_COMMANDS: TermCommand[] = [
  {
    name: 'lore', aliases: ['juicelore'], group: 'Content',
    usage: 'lore [chapter | sources | events | open | title | sources set | events set] ...',
    description: "Juice WRLD's life and music, chapter by chapter, with numbered sources and a chronology",
    covers: ['loreApi.getLore', 'loreApi.getLoreEvents', 'loreApi.updateLore', 'loreApi.updateLoreEvents'],
    complete: async (before, partial) => {
      const p = partial.toLowerCase()
      if (before.length > 0) return before.length === 1 && (before[0] === 'sources' || before[0] === 'events') ? ['add', 'set'].filter((v) => v.startsWith(p) && termAccess().admin) : []
      const page = await getLore().catch(() => null)
      const chapters = page ? page.chapters.map((c) => c.id) : []
      return ['sources', 'events', 'open', ...(termAccess().admin ? ['title'] : []), ...chapters].filter((v) => v.startsWith(p))
    },
    run: async (args, ctx) => {
      const dash = args.split(/\s+--(?:\s+|$)/)
      const text = dash.slice(1).join(' -- ').trim()
      const { rest, bool, value } = parseArgs(dash[0], ['url', 'publisher', 'date', 'sources'])
      const sub = (rest[0] ?? '').toLowerCase()
      const json = bool.has('json')

      if (sub === 'open') { useStore.getState().setActiveView('lore'); ctx.print('opened Juice Lore', 'ok'); return }

      if (sub === 'title') {
        if (!termAccess().admin) fail('only administrators can edit Lore')
        if (!text) fail(`usage:\n  ${LORE_USAGE}`)
        const page = await updateLore({ title: text })
        ctx.print(`title is now "${page.title}"`, 'ok')
        return
      }

      if (sub === 'sources') {
        if ((rest[1] ?? '').toLowerCase() === 'add') {
          if (!termAccess().admin) fail('only administrators can edit Lore')
          const url = value.get('url') ?? ''
          const date = value.get('date') ?? ''
          if (!text || !url) fail('usage: lore sources add --url <link> [--publisher <name>] [--date YYYY[-MM[-DD]]] -- <title>')
          if (!/^https?:\/\//i.test(url)) fail('the link must start with https:// or http://')
          if (date && !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(date)) fail('the date is YYYY, YYYY-MM or YYYY-MM-DD')
          const page = await getLore(true)
          const n = page.sources.reduce((m, s) => Math.max(m, s.n), 0) + 1
          await updateLore({ sources: [...page.sources, { n, title: text, publisher: value.get('publisher') ?? '', date, url }] })
          ctx.print(`added source [${n}]; cite it as [${n}]`, 'ok')
          return
        }
        if ((rest[1] ?? '').toLowerCase() === 'set') {
          if (!termAccess().admin) fail('only administrators can edit Lore')
          const sources = parseJsonArg(text, 'lore sources set -- <[{n,title,publisher,date,url}]>')
          if (!Array.isArray(sources)) fail('give a JSON list of sources')
          const page = await updateLore({ sources: sources as LoreSource[] })
          ctx.print(`saved ${page.sources.length} sources`, 'ok')
          return
        }
        const page = await getLore()
        if (asJson(ctx, json, page.sources)) return
        ctx.print(page.sources.map(sourceLine).join('\n'))
        return
      }

      if (sub === 'events') {
        if ((rest[1] ?? '').toLowerCase() === 'add') {
          if (!termAccess().admin) fail('only administrators can edit Lore')
          const date = rest[2] ?? ''
          if (!/^\d{4}(-\d{2}(-\d{2})?)?$/.test(date) || !text) fail('usage: lore events add <YYYY[-MM[-DD]]> [--sources 3,7] -- <what happened>')
          const refs = (value.get('sources') ?? '').split(/[\s,]+/).filter(Boolean).map(Number)
          if (refs.some((n) => !Number.isInteger(n) || n < 1)) fail('--sources takes source numbers, like 3,7 (lore sources lists them)')
          const [page, events] = await Promise.all([getLore(true), getLoreEvents(true)])
          const missing = refs.filter((n) => !page.sources.some((s) => s.n === n))
          if (missing.length) fail(`no source ${missing.join(', ')}: add it with lore sources add`)
          // Same order the server uses: a missing month or day counts as the first.
          const key = (d: string): string => (d.length === 4 ? `${d}-01-01` : d.length === 7 ? `${d}-01` : d)
          const list = events.map((e) => ({ date: e.date, text: e.text, sources: e.sources }))
          const at = list.findIndex((e) => key(e.date) > key(date))
          list.splice(at < 0 ? list.length : at, 0, { date, text, sources: refs })
          const saved = await updateLoreEvents(list)
          ctx.print(`added; the chronology has ${saved.length} events`, 'ok')
          return
        }
        if ((rest[1] ?? '').toLowerCase() === 'set') {
          if (!termAccess().admin) fail('only administrators can edit Lore')
          const events = parseJsonArg(text, 'lore events set -- <[{date,text,sources}]>')
          if (!Array.isArray(events)) fail('give a JSON list of events')
          const saved = await updateLoreEvents(events as Array<Pick<LoreEvent, 'date' | 'text' | 'sources'>>)
          ctx.print(`saved ${saved.length} events`, 'ok')
          return
        }
        const year = rest[1]
        const events = (await getLoreEvents()).filter((e) => !year || e.date.startsWith(year))
        if (asJson(ctx, json, events)) return
        if (!events.length) { ctx.print(year ? `nothing in ${year}` : 'no events yet', 'dim'); return }
        ctx.print(events.map(eventLine).join('\n'))
        ctx.print('numbers in brackets are sources: lore sources', 'dim')
        return
      }

      const page = await getLore()
      if (!sub) {
        if (asJson(ctx, json, page.chapters)) return
        ctx.print(`${page.title}: ${page.word_count.toLocaleString()} words, ${page.sources.length} sources`, 'ok')
        let n = 0
        ctx.print(table(page.chapters.map((c) => [c.level === 2 ? `${++n}.` : '', c.level === 2 ? c.title : `  ${c.title}`])))
        ctx.print('lore <number or name> reads a chapter · lore events · lore sources', 'dim')
        return
      }
      const chapter = findLoreChapter(page, rest.join(' ')) ?? fail(`no chapter matches "${rest.join(' ')}" (lore lists them)`)
      const body = loreChapterText(page, chapter)
      if (asJson(ctx, json, { ...chapter, text: body })) return
      ctx.print(body)
      const cited = [...new Set([...body.matchAll(/\[(\d{1,4})\](?![(:])/g)].map((m) => Number(m[1])))]
      if (cited.length) {
        ctx.print('')
        ctx.print(page.sources.filter((s) => cited.includes(s.n)).map(sourceLine).join('\n'), 'dim')
      }
      if (/death|addiction|getting help/i.test(chapter.title)) {
        ctx.print('If you need someone to talk to: call or text 988 in the US, or see findahelpline.com.', 'dim')
      }
    },
  },
  {
    name: 'socials', aliases: ['official'], group: 'Content',
    usage: 'socials [platform | open | refresh | set] ...',
    description: "Juice WRLD's official accounts (run by his estate) and Live Free 999's, with follower counts and the newest posts",
    covers: ['socialsApi.getSocials', 'socialsApi.refreshSocials', 'socialsApi.updateSocialAccount'],
    complete: (before, partial) => {
      const p = partial.toLowerCase()
      if (before.length === 0) return ['open', ...(termAccess().admin ? ['refresh', 'set'] : []), ...PLATFORMS].filter((v) => v.startsWith(p))
      if (before[0] === 'set' && before.length === 2) return ['followers', 'label', 'handle', 'url', 'feed', 'sort', 'active', 'group'].filter((v) => v.startsWith(p))
      return []
    },
    run: async (args, ctx) => {
      const { rest, bool, value } = parseArgs(args, ['at'])
      const sub = (rest[0] ?? '').toLowerCase()
      if (sub === 'open') { useStore.getState().setActiveView('socials'); ctx.print('opened Official socials', 'ok'); return }

      if (sub === 'refresh') {
        if (!termAccess().admin) fail('only administrators can refresh the feeds')
        ctx.print('reading feeds…', 'dim')
        const r = await refreshSocials()
        for (const line of r.log) ctx.print(line, line.includes(':') && /error|fail|feed:|followers:/i.test(line) ? 'error' : 'plain')
        ctx.print(`${r.posts_read} posts read`, 'ok')
        return
      }

      if (sub === 'set') {
        if (!termAccess().admin) fail('only administrators can change accounts')
        const id = Number(rest[1])
        const field = (rest[2] ?? '').toLowerCase()
        const raw = rest.slice(3).join(' ')
        if (!Number.isInteger(id) || id < 1 || !field) fail(`usage:\n  ${SOCIALS_USAGE}`)
        let a
        if (field === 'followers') {
          const n = raw === 'none' || raw === '' ? null : Number(raw.replace(/[,_]/g, ''))
          if (n !== null && (!Number.isInteger(n) || n < 0)) fail('followers is a whole number, or none')
          a = await updateSocialAccount(id, { followers: n, followers_approx: bool.has('approx'), ...(value.get('at') ? { followers_at: value.get('at') } : {}) })
        } else if (field === 'sort') {
          a = await updateSocialAccount(id, { sort: Number(raw) || 0 })
        } else if (field === 'active') {
          a = await updateSocialAccount(id, { active: /^(on|yes|true|1)$/i.test(raw) })
        } else if (field === 'group') {
          if (raw !== 'artist' && raw !== 'foundation') fail('group is artist or foundation')
          a = await updateSocialAccount(id, { group: raw as SocialGroup })
        } else if (['label', 'handle', 'url', 'feed'].includes(field)) {
          a = await updateSocialAccount(id, { [field === 'feed' ? 'feed_id' : field]: raw })
        } else {
          return fail(`usage:\n  ${SOCIALS_USAGE}`)
        }
        ctx.print(`#${a.id} ${PLATFORM_LABELS[a.platform]} ${a.handle}: saved`, 'ok')
        return
      }

      const platform = sub ? (PLATFORMS.find((p) => p === sub || PLATFORM_LABELS[p].toLowerCase() === sub) ?? fail(`platforms are: ${PLATFORMS.join(', ')}`)) : undefined
      const data = await getSocials(platform)
      if (asJson(ctx, bool.has('json'), data)) return
      const admin = termAccess().admin
      for (const group of ['artist', 'foundation'] as const) {
        const accounts = data.accounts.filter((a) => a.group === group && (!platform || a.platform === platform))
        if (!accounts.length) continue
        ctx.print(group === 'artist' ? 'Juice WRLD' : 'Live Free 999', 'ok')
        for (const a of accounts) {
          ctx.print(`  ${admin ? `#${a.id} ` : ''}${PLATFORM_LABELS[a.platform]} ${a.handle}  ${a.url}`)
          ctx.print(`    ${followersSentence(a) || 'no public count'}${admin && a.refresh_error ? `  · last refresh: ${a.refresh_error}` : ''}`, 'dim')
        }
      }
      if (data.posts.length) {
        ctx.print('Latest posts', 'ok')
        ctx.print(table(data.posts.slice(0, 15).map((p) => [socialAgoText(p.posted_at), PLATFORM_LABELS[p.platform], p.title || p.url])))
        ctx.print('socials --json has the links', 'dim')
      }
    },
  },
]
