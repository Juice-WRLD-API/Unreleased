import { useGrailsStore } from '../../store/grailsStore'
import { useStore } from '../../store/useStore'
import { loadAllSongs, songToTrack, type JWApiSong } from '../juicewrldApi'
import { groupBuySongIds } from '../groupBuysApi'
import { parseSearchQuery, matchesFieldFilters, filterWants, textMatches, songBpm, HAS_WORDS, IS_WORDS } from '../trackerSearch'
import { displaySongName } from '../songPrefs'
import { loadBeatIndex, matchBeats } from '../beatIndex'
import { openSavedSearch, openTrackerSearch, fieldToken } from '../trackerNav'
import { emptySetup, filterWords, type SavedSearch } from '../savedSearches'
import { useSavedSearches } from '../../store/savedSearchesStore'
import { pageRows } from './more'
import { rememberFind } from './player'
import { asJson, fail, parseArgs, table, type TermCommand } from './types'

// The Tracker's search from the terminal (lib/trackerSearch.ts,
// docs/41-search.md): the same field:"value" syntax over the whole catalogue,
// and the beats behind it. Not `search`: that's a chat slash command.

const FIELDS = ['title', 'artists', 'producers', 'era', 'category', 'beat', 'loop', 'midi', 'kit', 'pack', 'og', 'bpm', 'key', 'mode', 'has', 'is', 'sort']

function savedOne(which: string): SavedSearch {
  const { list } = useSavedSearches.getState()
  const n = Number(which)
  const found = Number.isInteger(n) && n > 0 ? list[n - 1] : list.find((s) => s.name.toLowerCase() === which.toLowerCase())
  return found ?? fail(`no saved search "${which}" (searches lists them)`)
}

export const TRACKER_SEARCH_COMMANDS: TermCommand[] = [
  {
    name: 'searches', group: 'Library',
    usage: 'searches [open <n|name> | save "<name>" <query> | rename <n> <name> | remove <n|name>] [--json]',
    description: 'Discography searches kept under a name, as its bookmark button has them. save takes the same syntax as tracker: searches save "Liked grails" is:liked is:grailed',
    complete: (before, partial) => (before.length ? [] : ['open', 'save', 'rename', 'remove'].filter((w) => w.startsWith(partial.toLowerCase()))),
    run: (args, ctx) => {
      const store = useSavedSearches.getState()
      const [, verb = '', rest = ''] = /^(\S*)\s*([\s\S]*)$/.exec(args.trim()) ?? []
      if (!verb || verb === '--json' || verb === 'list') {
        const { list } = store
        if (asJson(ctx, /--json\b/.test(args), list)) return
        if (!list.length) { ctx.print('no saved searches yet: searches save "<name>" <query>', 'dim'); return }
        ctx.print(`${table([['#', 'Name', 'Search'], ...list.map((s, i) => [String(i + 1), s.name, [s.query, ...filterWords(s)].filter(Boolean).join(' · ')])])}\nsearches open N`)
        return
      }
      if (verb === 'open') { const s = savedOne(rest.trim()); openSavedSearch(s); ctx.print(`opened ${s.name}`, 'ok'); return }
      if (verb === 'save') {
        // The query keeps its own quotes, so only the name is unwrapped.
        const m = /^(?:"([^"]+)"|(\S+))\s+([\s\S]+)$/.exec(rest) ?? fail('usage: searches save "<name>" <query>')
        const saved = store.save(emptySetup(m[3].trim()), m[1] ?? m[2]) ?? fail('that is as many searches as fit; remove one first')
        ctx.print(`saved ${saved.name}`, 'ok')
        return
      }
      if (verb === 'rename') {
        const m = /^(\S+)\s+(.+)$/.exec(rest) ?? fail('usage: searches rename <n> <name>')
        store.rename(savedOne(m[1]).id, m[2].replace(/^"(.*)"$/, '$1'))
        ctx.print('renamed', 'ok')
        return
      }
      if (verb === 'remove' || verb === 'delete' || verb === 'rm') { const s = savedOne(rest.trim()); store.remove(s.id); ctx.print(`removed ${s.name}`, 'ok'); return }
      fail('usage: searches [open | save | rename | remove]')
    },
  },
  {
    name: 'tracker', aliases: ['ts'], group: 'Library',
    usage: 'tracker <query> [--open | --play | --shuffle | --queue] [--json]',
    description: `Search the catalogue with the Tracker's syntax: plain words plus field:"value" tokens (beat:"Cite", loop:Skies, og:"remember me", bpm:140-160, key:"A minor", mode:minor, has:${HAS_WORDS.join('|')}, is:${IS_WORDS.join('|')}). Numbers the songs for play N / queue add N; --open shows the search in the Tracker`,
    covers: ['groupBuysApi.groupBuySongIds', 'trackerNav.openTrackerSearch'],
    complete: (_before, partial) => FIELDS.map((f) => `${f}:`).filter((f) => f.startsWith(partial.toLowerCase())),
    run: async (args, ctx) => {
      // Flags come off the raw text: tokenizing would drop the quotes the
      // field:"value" tokens need.
      const bool = new Set<string>()
      const query = args.replace(/(^|\s)--(open|json|play|shuffle|queue)(?=\s|$)/gi, (_m, sp: string, f: string) => { bool.add(f.toLowerCase()); return sp }).trim()
      if (!query) fail('usage: tracker <query>   (help: the Tracker search box\'s ⓘ)')
      if (bool.has('open')) { openTrackerSearch(query); ctx.print(`opened the Tracker on ${query}`, 'ok'); return }
      const { freeText, filters } = parseSearchQuery(query)
      // Flags that read outside the song rows load first.
      await Promise.all([
        filterWants(filters, 'is', 'grailed') ? useGrailsStore.getState().loadMine() : null,
        filterWants(filters, 'has', 'groupbuy') ? groupBuySongIds() : null,
      ])
      const words = freeText.split(/\s+/).filter(Boolean)
      const text = (s: JWApiSong): string => [displaySongName(s), s.name, s.credited_artists, s.producers, s.era?.name ?? ''].join(' ')
      const hits = (await loadAllSongs()).filter((s) => words.every((w) => textMatches(text(s), w)) && matchesFieldFilters(s, filters))
      if (asJson(ctx, bool.has('json'), hits.map((s) => ({ id: s.id, name: displaySongName(s), era: s.era?.name ?? null, category: s.category, bpm: songBpm(s) })))) return
      if (!hits.length) { ctx.print(`no songs match ${query}`, 'dim'); return }
      rememberFind(hits)
      if (bool.has('play') || bool.has('shuffle') || bool.has('queue')) {
        const tracks = hits.filter((s) => !!s.path).map(songToTrack)
        if (!tracks.length) { ctx.print('none of these have audio', 'dim'); return }
        const player = useStore.getState()
        if (bool.has('queue')) player.insertInQueue(tracks, null)
        else if (bool.has('shuffle')) await player.shufflePlay(tracks, { source: 'tracker' })
        else player.playTrack(tracks[0], tracks, null, 'tracker')
        ctx.print(`${bool.has('queue') ? 'queued' : bool.has('shuffle') ? 'shuffling' : 'playing'} ${tracks.length} song${tracks.length === 1 ? '' : 's'}`, 'ok')
        return
      }
      const bpmShown = filters.some((f) => f.label === 'bpm')
      ctx.print(`${hits.length} song${hits.length === 1 ? '' : 's'}\n${pageRows(hits.length, (i) => {
        const s = hits[i]
        const bpm = bpmShown ? songBpm(s) : null
        return `${String(i + 1).padStart(4)}  ${displaySongName(s)}  (${s.era?.name ?? s.category})${bpm != null ? `  ${bpm} BPM` : ''}`
      }, 40)}\nplay N · queue add N · queue next N`, 'plain')
    },
  },
  {
    name: 'beats', group: 'Library',
    usage: 'beats [query] [--open N] [--json]',
    description: 'List the beats songs were made on, with how many songs use each (most used first, or matching the query). --open N shows that beat\'s songs in the Tracker; tracker beat:"<name>" lists them here',
    covers: ['beatIndex.loadBeatIndex'],
    run: async (args, ctx) => {
      const { rest, bool, value } = parseArgs(args, ['open'])
      const query = rest.join(' ').trim()
      const index = await loadBeatIndex()
      const rows = query ? matchBeats(index, query, 200) : index.slice(0, 200)
      if (asJson(ctx, bool.has('json'), rows.map((b) => ({ name: b.name, songs: b.songIds.length, song_ids: b.songIds })))) return
      const open = value.get('open')
      if (open != null) {
        const b = rows[Number(open) - 1] ?? fail(`pick a number from 1 to ${rows.length}`)
        openTrackerSearch(fieldToken('beat', b.name))
        ctx.print(`opened the Tracker on beat:"${b.name}"`, 'ok')
        return
      }
      if (!rows.length) { ctx.print(`no beat matches "${query}"`, 'dim'); return }
      ctx.print(`${query ? `${rows.length} matching` : `${index.length} beats, most used first`}\n${table([
        ['#', 'Beat', 'Songs'],
        ...rows.slice(0, 60).map((b, i) => [String(i + 1), b.name, String(b.songIds.length)]),
      ])}${rows.length > 60 ? `\n… ${rows.length - 60} more (narrow it with a query)` : ''}\nbeats ${query ? `${query} ` : ''}--open N · tracker beat:"<name>"`)
    },
  },
]
