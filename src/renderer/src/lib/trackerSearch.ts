// Field-qualified search syntax for the Tracker's search box, e.g.
// `artists:"Juice WRLD" love` - matches songs whose credited_artists field
// contains "Juice WRLD" AND whose free text (title/artist/producer/etc.)
// contains "love". Field tokens are stripped out of the query before it's
// sent to the API's `searchall` param (which has no concept of per-field
// search); the remaining free text still goes through the normal
// server-side search, while field filters are applied client-side - see
// ApiTrackerView's fetchAllMode, which this pushes field-filtered queries
// into (same as sort/multi-category search already does).
import { JWApiSong } from './juicewrldApi'
import { stripApostrophes } from './compactGroups'
import { displaySongName } from './songPrefs'
import { isSongGrailed } from './grailsApi'
import { parseBeatCredits, parseFileNames, songTempo, parseNumberRange, keyMode, type BeatCredits } from './beatCredits'
import { isSongLiked, songHasGroupBuy } from './searchLookups'

export interface FieldFilter { field: string; label: string; value: string }

interface FieldDef {
  /** Every alias that resolves to this field, e.g. "artist" and "artists". */
  keys: string[]
  /** Canonical key shown in the info popover and used as the token's field name. */
  label: string
  /** The text a value is looked for in (substring, apostrophes ignored). */
  get?: (s: JWApiSong) => string
  /** Replaces the substring test, for fields that aren't text (bpm:, has:). */
  test?: (s: JWApiSong, value: string) => boolean
  /** Optional /songs/ fields `get` / `test` read, so a bulk fetch with ?omit= keeps them. */
  api?: string[]
}

// ─── What a song was made from (lib/beatCredits.ts) ──────────────────────────
// Parsed once per song object. A catalogue reload brings new objects, so
// nothing goes stale, and typing never reparses.

const creditsCache = new WeakMap<JWApiSong, BeatCredits>()
export function songBeatCredits(s: JWApiSong): BeatCredits {
  let c = creditsCache.get(s)
  if (!c) { c = parseBeatCredits(s.instrumentals, s.instrumental_names); creditsCache.set(s, c) }
  return c
}

const ogCache = new WeakMap<JWApiSong, string>()
function ogNames(s: JWApiSong): string {
  let v = ogCache.get(s)
  if (v == null) { v = parseFileNames(s.file_names).map((e) => e.value).join('\n'); ogCache.set(s, v) }
  return v
}

/** The song's tempo: its `bpm`, else the one in its beat's name ("Cite 150BPM"). */
export function songBpm(s: JWApiSong): number | null {
  return songTempo(s.bpm as string | number | null | undefined, songBeatCredits(s))
}

const BEAT_API = ['instrumentals', 'instrumental_names']
const filled = (v: string | null | undefined): boolean => !!v && !/^\s*(n\/?a|none|unknown|\?)?\s*$/i.test(v)

// ─── has: / is: ──────────────────────────────────────────────────────────────
// One word each (commas mean "any of": `has:lyrics,synced`). A word that
// isn't listed matches everything rather than nothing, so a typo doesn't
// empty the list.

const HAS_FLAGS: Record<string, (s: JWApiSong) => boolean> = {
  snippets: (s) => !!s.snippet_count,
  lyrics: (s) => s.has_lyrics ?? !!s.lyrics?.trim(),
  synced: (s) => s.has_synced_lyrics ?? !!s.synced_lyrics?.trim(),
  instrumental: (s) => songBeatCredits(s).instrumental.length > 0,
  session: (s) => s.category === 'recording_session' || filled(s.session_titles) || filled(s.session_tracking),
  audio: (s) => !!s.path,
  groupbuy: (s) => songHasGroupBuy(s.id),
}
const HAS_ALIASES: Record<string, string> = {
  snippet: 'snippets', video: 'snippets', videos: 'snippets',
  lyric: 'lyrics',
  sync: 'synced', syncedlyrics: 'synced', lrc: 'synced', timed: 'synced',
  instrumentals: 'instrumental', inst: 'instrumental', beat: 'instrumental',
  sessions: 'session', sessionfile: 'session', sessionfiles: 'session',
  file: 'audio', playable: 'audio', stream: 'audio',
  groupbuys: 'groupbuy', gb: 'groupbuy', buy: 'groupbuy', buys: 'groupbuy',
}

const IS_FLAGS: Record<string, (s: JWApiSong) => boolean> = {
  grailed: (s) => isSongGrailed(s.id),
  liked: (s) => isSongLiked(s.id),
  leaked: (s) => s.category === 'unreleased' || filled(s.date_leaked) || filled(s.leak_type),
  unsurfaced: (s) => s.category === 'unsurfaced',
  released: (s) => s.category === 'released',
  unreleased: (s) => s.category === 'unreleased',
  session: (s) => s.category === 'recording_session',
}
const IS_ALIASES: Record<string, string> = {
  grail: 'grailed',
  like: 'liked', favorite: 'liked', favourite: 'liked', favorited: 'liked', favourited: 'liked', fav: 'liked',
  leak: 'leaked',
  recordingsession: 'session', sessions: 'session',
}

/** The words `has:` / `is:` understand, for help and completion. */
export const HAS_WORDS = Object.keys(HAS_FLAGS)
export const IS_WORDS = Object.keys(IS_FLAGS)

const flagWord = (raw: string, aliases: Record<string, string>): string => {
  const w = raw.toLowerCase().replace(/[^a-z]/g, '')
  return aliases[w] ?? w
}

function flagTest(flags: Record<string, (s: JWApiSong) => boolean>, aliases: Record<string, string>) {
  return (s: JWApiSong, value: string): boolean => value.split(',').some((raw) => {
    const f = flags[flagWord(raw, aliases)]
    return f ? f(s) : true
  })
}

/** Whether the query's has:/is: tokens name `word`, so a view loads what it needs. */
export function filterWants(filters: FieldFilter[], label: 'has' | 'is', word: string): boolean {
  const aliases = label === 'has' ? HAS_ALIASES : IS_ALIASES
  return filters.some((f) => f.label === label && f.value.split(',').some((raw) => flagWord(raw, aliases) === word))
}

const FIELD_DEFS: FieldDef[] = [
  { keys: ['title', 'name', 'song'],                       label: 'title',      get: (s) => [displaySongName(s), s.name, ...(s.track_titles ?? [])].join(' ') },
  { keys: ['artist', 'artists'],                            label: 'artists',    get: (s) => s.credited_artists },
  { keys: ['producer', 'producers'],                        label: 'producers',  get: (s) => s.producers, api: ['producers'] },
  { keys: ['engineer', 'engineers'],                        label: 'engineers',  get: (s) => s.engineers ?? '', api: ['engineers'] },
  { keys: ['era'],                                          label: 'era',        get: (s) => s.era?.name ?? '' },
  { keys: ['category', 'cat'],                              label: 'category',   get: (s) => s.category },
  { keys: ['location', 'locations', 'studio'],              label: 'location',   get: (s) => s.recording_locations ?? '', api: ['recording_locations'] },
  { keys: ['date', 'dates', 'recorddate', 'recorddates'],   label: 'date',       get: (s) => s.record_dates ?? '', api: ['record_dates'] },
  { keys: ['leak', 'leaktype'],                             label: 'leak',       get: (s) => s.leak_type ?? '', api: ['leak_type'] },
  { keys: ['dateleaked'],                                   label: 'dateleaked', get: (s) => s.date_leaked ?? '', api: ['date_leaked'] },
  { keys: ['bitrate'],                                      label: 'bitrate',    get: (s) => s.bitrate ?? '', api: ['bitrate'] },
  { keys: ['release', 'releasedate'],                       label: 'release',    get: (s) => s.release_date ?? '', api: ['release_date'] },
  { keys: ['files', 'filenames', 'file'],                   label: 'files',      get: (s) => s.file_names ?? '', api: ['file_names'] },
  { keys: ['session', 'sessiontitle', 'sessiontitles'],     label: 'session',    get: (s) => s.session_titles ?? '', api: ['session_titles'] },
  { keys: ['notes'],                                        label: 'notes',      get: (s) => s.notes ?? '' },
  { keys: ['info', 'additional', 'additionalinfo'],         label: 'info',       get: (s) => s.additional_information ?? '', api: ['additional_information'] },
  { keys: ['instrumental', 'instrumentals'],                label: 'instrumental', get: (s) => [s.instrumentals, s.instrumental_names].filter(Boolean).join(' '), api: ['instrumentals', 'instrumental_names'] },
  { keys: ['album'],                                        label: 'album',      get: (s) => s.album ?? '' },
  // The tracker's own key for a song (original_key), not its musical key.
  { keys: ['trackerkey', 'originalkey'],                    label: 'trackerkey', get: (s) => s.original_key ?? '', api: ['original_key'] },
  // What it was made from, read out of `instrumentals` (lib/beatCredits.ts).
  { keys: ['beat', 'beats'],                                label: 'beat',       get: (s) => songBeatCredits(s).instrumental.join('\n'), api: BEAT_API },
  { keys: ['loop', 'loops'],                                label: 'loop',       get: (s) => songBeatCredits(s).loop.join('\n'), api: BEAT_API },
  { keys: ['midi'],                                         label: 'midi',       get: (s) => songBeatCredits(s).midi.join('\n'), api: BEAT_API },
  { keys: ['kit', 'loopkit'],                               label: 'kit',        get: (s) => songBeatCredits(s).loopKit.join('\n'), api: BEAT_API },
  { keys: ['pack', 'beatpack'],                             label: 'pack',       get: (s) => songBeatCredits(s).beatPack.join('\n'), api: BEAT_API },
  // An OG file's name: the values in `file_names`, without their labels.
  { keys: ['og', 'ogfile', 'ogfiles'],                      label: 'og',         get: ogNames, api: ['file_names'] },
  // `bpm:140-160`, `bpm:>150`, `bpm:150`. Songs with no `bpm` use the tempo
  // in their beat's name.
  { keys: ['bpm', 'tempo'],                                 label: 'bpm',        test: (s, v) => { const r = parseNumberRange(v); if (!r) return true; const n = songBpm(s); return n != null && n >= r.min && n <= r.max }, api: ['bpm', ...BEAT_API] },
  { keys: ['key', 'musicalkey'],                            label: 'key',        get: (s) => s.key ?? '', api: ['key'] },
  { keys: ['mode', 'scale'],                                label: 'mode',       test: (s, v) => { const want = /^min/i.test(v) ? 'minor' : /^maj/i.test(v) ? 'major' : null; return !want || keyMode(s.key) === want }, api: ['key'] },
  // Flags. `is:grailed` reads your grails (docs/29-grails.md), `is:liked` your
  // likes; `has:snippets` the linked videos (docs/47-snippets.md), `has:groupbuy`
  // the group buys (docs/28-group-buys.md), loaded when asked for.
  { keys: ['is'],                                           label: 'is',         test: flagTest(IS_FLAGS, IS_ALIASES), api: ['date_leaked', 'leak_type'] },
  { keys: ['has'],                                          label: 'has',        test: flagTest(HAS_FLAGS, HAS_ALIASES), api: [...BEAT_API, 'session_titles', 'session_tracking'] },
]

const FIELD_LOOKUP = new Map<string, FieldDef>()
for (const def of FIELD_DEFS) for (const k of def.keys) FIELD_LOOKUP.set(k, def)

/** One row per distinct field (not per alias) for the info popover, in the
 *  same order they're defined above. */
export const SEARCH_FIELD_HELP: { field: string; example: string }[] = FIELD_DEFS.map((d) => ({
  field: d.label,
  example: `${d.label}:"${{
    title: 'Lucid Dreams', artists: 'Juice WRLD', producers: 'Nick Mira', engineers: 'Max Lord',
    era: 'goodbye & good riddance', category: 'unreleased', location: 'Record One', date: '2018',
    leak: 'cdq', dateleaked: '2020', bitrate: '320', release: '2018', files: '.wav', session: 'juice1',
    notes: 'snippet', info: 'reference', instrumental: 'yes', album: 'Legends Never Die', trackerkey: 'lucid',
    beat: 'Cite', loop: 'Skies', midi: 'Fleet', kit: 'Bolt', pack: 'late december', og: 'remember me',
    bpm: '140-160', key: 'A minor', mode: 'minor', is: 'liked', has: 'synced',
  }[d.label] ?? 'value'}"`,
}))

// Matches `field:"quoted value"`, `field:'quoted value'`, or `field:bareword`.
// Unrecognized field names are left untouched in the free text (so a plain
// "5:30" or similar doesn't get silently eaten).
const TOKEN_RE = /([a-zA-Z_]+):(?:"([^"]*)"|'([^']*)'|(\S+))/g

// `&`/`&&` between field tokens is purely cosmetic - filters are already
// ANDed together with no operator needed (`artists:"X" producers:"Y"` and
// `artists:"X" & producers:"Y"` behave identically) - so once field tokens
// are stripped out, any standalone `&`/`&&` left over is dropped too rather
// than leaking into the free-text search sent to the server. Only matches
// when it's its own token (surrounded by whitespace/string edges) so a
// legitimate search like "R&B" is untouched.
const AND_OPERATOR_RE = /(?:^|\s)&{1,2}(?=\s|$)/g

// `sort:length`, `sort:-length` or `sort:length:desc` orders the Tracker list
// by that column for as long as the token is in the query, over the header
// sort. Dates start newest-first and everything else ascending, like the
// header buttons.
export type SortField = 'name' | 'credited_artists' | 'era__name' | 'category' | 'length' | 'date_added' | 'date_leaked' | 'grails'
export interface SortSpec { field: SortField; dir: 'asc' | 'desc' }

const SORT_KEYS: Record<string, SortField> = {
  title: 'name', name: 'name', song: 'name',
  artist: 'credited_artists', artists: 'credited_artists',
  era: 'era__name', category: 'category', cat: 'category',
  length: 'length', duration: 'length', time: 'length',
  added: 'date_added', dateadded: 'date_added',
  leaked: 'date_leaked', dateleaked: 'date_leaked', leak: 'date_leaked', date: 'date_leaked',
  grails: 'grails', grail: 'grails', wanted: 'grails',
}
export const SORT_HELP_KEYS = ['title', 'artist', 'era', 'category', 'length', 'added', 'leaked', 'grails']

function parseSort(value: string): SortSpec | null {
  let v = value.toLowerCase().replace(/[\s_-]+(?=asc$|desc$)/, ':')
  let dir: 'asc' | 'desc' | null = null
  if (v.startsWith('-')) { dir = 'desc'; v = v.slice(1) } else if (v.startsWith('+')) { dir = 'asc'; v = v.slice(1) }
  const m = /^(.*?):(asc|desc)$/.exec(v)
  if (m) { v = m[1]; dir = m[2] as 'asc' | 'desc' }
  const field = SORT_KEYS[v]
  if (!field) return null
  return { field, dir: dir ?? (field === 'date_leaked' || field === 'date_added' || field === 'grails' ? 'desc' : 'asc') }
}

// `lyrics:"..."` (Discography only, opted into with `lyrics: true`) limits the
// list to songs whose lyrics match. It isn't a FIELD_DEF: the bulk catalogue
// is fetched without lyrics, so the view matches it against its own copy that
// keeps them (lib/lyricSearch.ts). Elsewhere the token stays plain text.
const LYRICS_KEYS = new Set(['lyrics', 'lyric'])

export interface ParsedSearch { freeText: string; filters: FieldFilter[]; sort: SortSpec | null; lyrics: string | null }

export function parseSearchQuery(raw: string, opts: { lyrics?: boolean } = {}): ParsedSearch {
  const filters: FieldFilter[] = []
  let sort = null as SortSpec | null
  let lyrics = null as string | null
  const freeText = raw
    .replace(TOKEN_RE, (match, rawField: string, dq?: string, sq?: string, plain?: string) => {
      const lower = rawField.toLowerCase()
      if (opts.lyrics && LYRICS_KEYS.has(lower)) {
        const value = (dq ?? sq ?? plain ?? '').trim()
        if (value) lyrics = lyrics ? `${lyrics} ${value}` : value
        return ''
      }
      if (lower === 'sort' || lower === 'order' || lower === 'sortby') {
        const spec = parseSort((dq ?? sq ?? plain ?? '').trim())
        if (!spec) return match
        sort = spec
        return ''
      }
      const def = FIELD_LOOKUP.get(lower)
      if (!def) return match
      const value = (dq ?? sq ?? plain ?? '').trim()
      if (!value) return ''
      filters.push({ field: rawField.toLowerCase(), label: def.label, value })
      return ''
    })
    .replace(AND_OPERATOR_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return { freeText, filters, sort, lyrics }
}

// Apostrophe-insensitive substring match, matching compactGroups.ts's
// filterCompactGroups so `artists:"wouldnt"` still matches "Wouldn't".
function normalize(s: string): string {
  return stripApostrophes(s).toLowerCase()
}

/** The same apostrophe-insensitive substring test field filters use, for
 *  callers matching against something other than a JWApiSong (999 FM's
 *  library tracks). */
export function textMatches(haystack: string, needle: string): boolean {
  return normalize(haystack).includes(normalize(needle))
}

/** The songs the server's own search would find (`searchall`: every word in the
 *  name, artists, producers or titles), for when it isn't answering. */
export function searchSongs(songs: JWApiSong[], freeText: string): JWApiSong[] {
  const words = normalize(freeText).split(/\s+/).filter(Boolean)
  return songs.filter((s) => {
    const text = normalize([s.name, s.credited_artists, s.producers, ...(s.track_titles ?? [])].join('\n'))
    return words.every((word) => text.includes(word))
  })
}

/** Optional /songs/ fields the given filters read - see useTrackerOmit. */
export function filterApiFields(filters: FieldFilter[]): string[] {
  return filters.flatMap(({ field }) => FIELD_LOOKUP.get(field)?.api ?? [])
}

export function matchesFieldFilters(song: JWApiSong, filters: FieldFilter[]): boolean {
  return filters.every(({ field, value }) => {
    const def = FIELD_LOOKUP.get(field)
    if (!def) return true
    if (def.test) return def.test(song, value)
    return textMatches(def.get?.(song) ?? '', value)
  })
}

// Id lookup over the /songs/ catalogue (loadAllSongs), rebuilt only when the
// catalogue itself is refetched - for lists whose rows carry a song id but
// not the fields filters read (playlists, the queue, the tier list).
let byIdIndex: { list: JWApiSong[]; byId: Map<number, JWApiSong> } | null = null
export function songsById(list: JWApiSong[]): Map<number, JWApiSong> {
  if (byIdIndex?.list !== list) byIdIndex = { list, byId: new Map(list.map((s) => [s.id, s])) }
  return byIdIndex.byId
}
