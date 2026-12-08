import { useGrailsStore } from '../../store/grailsStore'
import { loadAllSongs, type JWApiSong } from '../juicewrldApi'
import { parseSearchQuery, matchesFieldFilters, filterWants, textMatches, songBpm, HAS_WORDS, IS_WORDS } from '../trackerSearch'
import { displaySongName } from '../songPrefs'
import { groupBuySongIds } from '../groupBuysApi'
import { loadBeatIndex, matchBeats } from '../beatIndex'
import { openTrackerSearch, fieldToken } from '../trackerNav'
import { pageRows } from './more'
import { rememberFind } from './player'
import { asJson, fail, parseArgs, table, type TermCommand } from './types'

// The Tracker's search from the terminal (lib/trackerSearch.ts,
// docs/41-search.md): the same field:"value" syntax over the whole catalogue,
// and the beats behind it. Not `search`: that's a chat slash command.

const FIELDS = ['title', 'artists', 'producers', 'era', 'category', 'beat', 'loop', 'midi', 'kit', 'pack', 'og', 'bpm', 'key', 'mode', 'has', 'is', 'sort']

export const TRACKER_SEARCH_COMMANDS: TermCommand[] = [
  {
    name: 'tracker', aliases: ['ts'], group: 'Library',
    usage: 'tracker <query> [--open] [--json]',
    description: `Search the catalogue with the Tracker's syntax: plain words plus field:"value" tokens (beat:"Cite", loop:Skies, og:"remember me", bpm:140-160, key:"A minor", mode:minor, has:${HAS_WORDS.join('|')}, is:${IS_WORDS.join('|')}). Numbers the songs for play N / queue add N; --open shows the search in the Tracker`,
    covers: ['groupBuysApi.groupBuySongIds', 'trackerNav.openTrackerSearch'],
    complete: (_before, partial) => FIELDS.map((f) => `${f}:`).filter((f) => f.startsWith(partial.toLowerCase())),
    run: async (args, ctx) => {
      // Flags come off the raw text: tokenizing would drop the quotes the
      // field:"value" tokens need.
      const bool = new Set<string>()
      const query = args.replace(/(^|\s)--(open|json)(?=\s|$)/gi, (_m, sp: string, f: string) => { bool.add(f.toLowerCase()); return sp }).trim()
      if (!query) fail('usage: tracker <query>   (help: the Tracker search box\'s ⓘ)')
      if (bool.has('open')) { openTrackerSearch(query); ctx.print(`opened the Tracker on ${query}`, 'ok'); return }
      const { freeText, filters } = parseSearchQuery(query)
      // Flags that read outside the song rows load first.
      await Promise.all([
        filterWants(filters, 'has', 'groupbuy') ? groupBuySongIds() : null,
        filterWants(filters, 'is', 'grailed') ? useGrailsStore.getState().loadMine() : null,
      ])
      const words = freeText.split(/\s+/).filter(Boolean)
      const text = (s: JWApiSong): string => [displaySongName(s), s.name, s.credited_artists, s.producers, s.era?.name ?? ''].join(' ')
      const hits = (await loadAllSongs()).filter((s) => words.every((w) => textMatches(text(s), w)) && matchesFieldFilters(s, filters))
      if (asJson(ctx, bool.has('json'), hits.map((s) => ({ id: s.id, name: displaySongName(s), era: s.era?.name ?? null, category: s.category, bpm: songBpm(s) })))) return
      if (!hits.length) { ctx.print(`no songs match ${query}`, 'dim'); return }
      rememberFind(hits)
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
