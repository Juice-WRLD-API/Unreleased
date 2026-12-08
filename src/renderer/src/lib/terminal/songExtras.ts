import { useStore } from '../../store/useStore'
import { getPresence, getPresenceTop, sendPresenceBeat } from '../presenceApi'
import {
  FACT_FIELDS, FACT_LABELS, addSongLink, compactCount, getMissingSongs, getSongLinkQueue, getSongLinks, getSongRelated,
  isFactField, removeSongLink, reviewSongLink, songMissingFacts, type LinkStatus, type SongLink,
} from '../songExtrasApi'
import { getSongById, type JWApiSong } from '../juicewrldApi'
import { trackIdToSongId } from '../userApi'
import { completeSongs, songFromArg } from './player'
import { asJson, fail, idArg, parseArgs, table, type TermCommand } from './types'

// Song page extras from the terminal (docs/33-song-page-extras.md): listening
// now, related songs, missing facts and video links. The same requests as the
// song page (lib/presenceApi.ts, lib/songExtrasApi.ts). `online` was already
// the chat command for who is in staff chat, so the app's online count lives
// under `listening`.

async function songFor(words: string[]): Promise<JWApiSong> {
  const arg = words.join(' ').trim()
  if (!arg) fail('name a song')
  const byId = /^id:(\d+)$/i.exec(arg)
  // songFromArg gives a list row; detail carries `missing`.
  const found = byId ? { id: Number(byId[1]) } : await songFromArg(arg)
  return getSongById(found.id)
}

const songLine = (s: JWApiSong): string => `${s.name}${s.era?.name ? ` · ${s.era.name}` : ''}`

function linkRows(links: SongLink[], withSong = false): string[][] {
  return [
    ['ID', ...(withSong ? ['Song'] : []), 'Where', 'Title', 'Views', 'Status'],
    ...links.map((l) => [
      String(l.id),
      ...(withSong ? [l.song?.name ?? String(l.song_id)] : []),
      l.platform === 'youtube' ? 'YouTube' : 'SoundCloud',
      l.title || l.url,
      l.stats?.unavailable ? 'gone' : compactCount(l.stats?.views),
      l.status + (l.mine ? ' (yours)' : ''),
    ]),
  ]
}

const LINK_SUBS = ['add', 'review', 'remove', 'queue']
const MISSING_SUBS = ['list', 'fill']

export const SONG_EXTRAS_COMMANDS: TermCommand[] = [
  {
    name: 'listening', group: 'Content',
    usage: 'listening [song] [--json] · ping',
    description: [
      'How many people are on the app, and what they are listening to right now. Counts only, never who.',
      '  listening              people online and the most-played songs right now',
      '  listening <song>       how many are on one song',
      '  listening ping         send this window\'s heartbeat now (the main window sends one every 30 s)',
    ].join('\n'),
    covers: ['presenceApi.getPresence', 'presenceApi.getPresenceTop', 'presenceApi.sendPresenceBeat'],
    complete: (before, partial) => (before.length === 0 && 'ping'.startsWith(partial.toLowerCase()) ? ['ping'] : completeSongs(before, partial)),
    run: async (args, ctx) => {
      const { rest, bool } = parseArgs(args)
      if (rest.length === 1 && rest[0].toLowerCase() === 'ping') {
        const s = useStore.getState()
        const songId = s.isPlaying && s.currentTrack ? trackIdToSongId(s.currentTrack.id) : null
        const res = await sendPresenceBeat({ songId, view: s.activeView })
        if (asJson(ctx, bool.has('json'), res)) return
        ctx.print(`sent · ${res.online.toLocaleString()} online${songId ? ` · ${res.songs[String(songId)] ?? 0} on what you're playing` : ''}`, 'ok')
        return
      }
      if (rest.length) {
        const song = await songFor(rest)
        const res = await getPresence([song.id], ctx.signal)
        if (asJson(ctx, bool.has('json'), res)) return
        const n = res.songs[String(song.id)] ?? 0
        ctx.print(`${songLine(song)} · ${n} listening now · ${res.online.toLocaleString()} online`, 'plain')
        return
      }
      const top = await getPresenceTop(10, ctx.signal)
      if (asJson(ctx, bool.has('json'), top)) return
      ctx.print(`${top.online.toLocaleString()} online now`, 'plain')
      if (!top.results.length) { ctx.print('nobody is playing a catalogue song right now', 'dim'); return }
      ctx.print(table([
        ['#', 'Song', 'Era', 'Listening'],
        ...top.results.map((s, i) => [String(i + 1), s.name, s.era?.name ?? '', String(s.listening)]),
      ]), 'plain')
    },
  },
  {
    name: 'related', group: 'Content',
    usage: 'related <song|id:N> [--json]',
    description: 'Songs the same listeners play (rebuilt nightly from listening history) and songs recorded the same day.',
    covers: ['songExtrasApi.getSongRelated'],
    complete: (before, partial) => completeSongs(before, partial),
    run: async (args, ctx) => {
      const { rest, bool } = parseArgs(args)
      const song = await songFor(rest)
      const data = await getSongRelated(song.id)
      if (asJson(ctx, bool.has('json'), data)) return
      ctx.print(songLine(song), 'plain')
      ctx.print('listeners also played', 'dim')
      if (data.also_played.length) ctx.print(table(data.also_played.map((s, i) => [String(i + 1), s.name, s.era?.name ?? ''])), 'plain')
      else ctx.print('  not enough listening history yet', 'dim')
      ctx.print(`recorded the same day${data.recorded_on ? ` (${data.recorded_on})` : ''}`, 'dim')
      if (data.same_day.length) ctx.print(table(data.same_day.map((s, i) => [String(i + 1), s.name, s.era?.name ?? ''])), 'plain')
      else ctx.print(data.recorded_on ? '  nothing else that day' : '  no exact recording day on file', 'dim')
    },
  },
  {
    name: 'missing', group: 'Content',
    usage: 'missing <song> · list [--field F] [--era E] [--category C] [--page N] · fill <field> <song>',
    description: [
      'The facts a song page still lacks, and the songs that lack them.',
      '  missing <song>                   what this song is missing',
      `  missing list [--field F] [--era E] [--category C] [--page N]   songs with facts missing (fields: ${FACT_FIELDS.join(', ')})`,
      '  missing fill <field> <song>      open the song editor on that field (your edit is reviewed by a trusted account)',
    ].join('\n'),
    covers: ['songExtrasApi.getMissingSongs'],
    complete: (before, partial) => {
      if (before.length === 0) return MISSING_SUBS.filter((s) => s.startsWith(partial.toLowerCase()))
      if (before[0] === 'fill' && before.length === 1) return FACT_FIELDS.filter((f) => f.startsWith(partial.toLowerCase()))
      if (before[0] === 'fill') return completeSongs(before.slice(2), partial)
      return before[0] === 'list' ? [] : completeSongs(before, partial)
    },
    run: async (args, ctx) => {
      const { rest, bool, value } = parseArgs(args, ['field', 'era', 'category', 'page'])
      const sub = rest[0]?.toLowerCase()
      if (sub === 'list') {
        const field = value.get('field')
        if (field && !isFactField(field)) fail(`--field is one of: ${FACT_FIELDS.join(', ')}`)
        const page = value.has('page') ? Number(value.get('page')) : 1
        if (!Number.isInteger(page) || page < 1) fail('--page needs a whole number')
        const data = await getMissingSongs({
          field: field as typeof FACT_FIELDS[number] | undefined, era: value.get('era'), category: value.get('category'), page, signal: ctx.signal,
        })
        if (asJson(ctx, bool.has('json'), data)) return
        if (!data.results.length) { ctx.print('nothing missing there', 'dim'); return }
        ctx.print(`${data.count.toLocaleString()} songs · page ${page}`, 'dim')
        ctx.print(table([
          ['ID', 'Song', 'Era', 'Missing'],
          ...data.results.map((r) => [String(r.id), r.name, r.era?.name ?? '', r.missing.map((f) => FACT_LABELS[f]).join(', ')]),
        ]), 'plain')
        if (data.next) ctx.print(`more: missing list${field ? ` --field ${field}` : ''}${value.get('era') ? ` --era "${value.get('era')}"` : ''} --page ${page + 1}`, 'dim')
        return
      }
      if (sub === 'fill') {
        const raw = rest[1]?.toLowerCase() ?? ''
        const field = isFactField(raw) ? raw : fail(`name a field: ${FACT_FIELDS.join(', ')}`)
        if (!useStore.getState().account) fail('sign in first (login)')
        const song = await songFor(rest.slice(2))
        useStore.getState().openSongEditor(song.id, field)
        ctx.print(`opened the editor on ${FACT_LABELS[field]} for ${song.name}`, 'dim')
        return
      }
      const song = await songFor(rest)
      const missing = songMissingFacts(song)
      if (asJson(ctx, bool.has('json'), { id: song.id, missing })) return
      if (!missing.length) { ctx.print(`${songLine(song)} · nothing missing`, 'ok'); return }
      ctx.print(`${songLine(song)} · ${missing.length} missing: ${missing.map((f) => FACT_LABELS[f]).join(', ')}`, 'plain')
      ctx.print(`missing fill <field> ${song.name} opens the editor there`, 'dim')
    },
  },
  {
    name: 'links', group: 'Content',
    usage: 'links <song|id:N> [--json]',
    description: 'YouTube and SoundCloud uploads of a song, with views. Add one with link add.',
    covers: ['songExtrasApi.getSongLinks'],
    complete: (before, partial) => completeSongs(before, partial),
    run: async (args, ctx) => {
      const { rest, bool } = parseArgs(args)
      const song = await songFor(rest)
      const data = await getSongLinks(song.id, ctx.signal)
      if (asJson(ctx, bool.has('json'), data)) return
      if (!data.results.length) { ctx.print(`${songLine(song)} · no uploads linked yet`, 'dim'); return }
      ctx.print(songLine(song), 'plain')
      ctx.print(table(linkRows(data.results)), 'plain')
      for (const l of data.results) ctx.print(`  ${l.id}  ${l.url}`, 'dim')
    },
  },
  {
    name: 'link', group: 'Content',
    usage: 'link add <song> <url> · review <id> approve|reject [--note T] · remove <id> · queue [--status S] [--page N]',
    description: [
      'Add and review song uploads.',
      '  link add <song> <url>                    a YouTube or SoundCloud link (trusted accounts\' go live at once)',
      '  link remove <id>                         withdraw your pending link (trusted: remove any)',
      '  link queue [--status pending|approved|rejected|all] [--page N]   the review queue (trusted)',
      '  link review <id> approve|reject [--note T]   review one (trusted)',
    ].join('\n'),
    covers: ['songExtrasApi.addSongLink', 'songExtrasApi.removeSongLink', 'songExtrasApi.getSongLinkQueue', 'songExtrasApi.reviewSongLink'],
    complete: (before, partial) => {
      if (before.length === 0) return LINK_SUBS.filter((s) => s.startsWith(partial.toLowerCase()))
      if (before[0] === 'review' && before.length === 2) return ['approve', 'reject'].filter((s) => s.startsWith(partial.toLowerCase()))
      return before[0] === 'add' ? completeSongs(before.slice(1), partial) : []
    },
    run: async (args, ctx) => {
      const { rest, bool, value } = parseArgs(args, ['note', 'status', 'page'])
      const sub = rest[0]?.toLowerCase()
      if (sub === 'add') {
        const url = rest[rest.length - 1]
        if (rest.length < 3 || !/[./]/.test(url ?? '')) fail('usage: link add <song> <url>')
        const song = await songFor(rest.slice(1, -1))
        const link = await addSongLink(song.id, url)
        if (asJson(ctx, bool.has('json'), link)) return
        ctx.print(`${link.status === 'approved' ? 'added' : 'sent for review'}: ${link.title || link.url} on ${song.name} (id ${link.id})`, 'ok')
        return
      }
      if (sub === 'remove') {
        const id = idArg(rest[1], 'link remove <id>')
        await removeSongLink(id)
        ctx.print(`removed link ${id}`, 'ok')
        return
      }
      if (sub === 'queue') {
        const status = (value.get('status') ?? 'pending') as LinkStatus | 'all'
        if (!['pending', 'approved', 'rejected', 'all'].includes(status)) fail('--status is pending, approved, rejected or all')
        const page = value.has('page') ? Number(value.get('page')) : 1
        const data = await getSongLinkQueue(status, page, ctx.signal)
        if (asJson(ctx, bool.has('json'), data)) return
        ctx.print(`${data.pending} waiting for review`, 'dim')
        if (data.results.length) ctx.print(table(linkRows(data.results, true)), 'plain')
        if (data.next) ctx.print(`more: link queue --status ${status} --page ${page + 1}`, 'dim')
        return
      }
      if (sub === 'review') {
        const id = idArg(rest[1], 'link review <id> approve|reject')
        const word = rest[2]?.toLowerCase()
        const action = word === 'approve' || word === 'reject' ? word : fail('link review <id> approve|reject')
        const link = await reviewSongLink(id, action, value.get('note') ?? '')
        if (asJson(ctx, bool.has('json'), link)) return
        ctx.print(`${action === 'approve' ? 'approved' : 'rejected'} ${link.title || link.url}`, 'ok')
        return
      }
      fail('link add <song> <url> · review <id> approve|reject · remove <id> · queue')
    },
  },
]
