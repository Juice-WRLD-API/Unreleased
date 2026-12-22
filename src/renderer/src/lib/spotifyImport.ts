// Spotify import: turn a Spotify playlist's tracks into catalogue songs.
// Pure: no imports, so scripts/spotify-import.test.cjs can run it alone.
// The tracks come from the server (lib/spotifyImportApi, which reads a
// public playlist link) or from a CSV export parsed here (parseSpotifyCsv).
//
// Matching: keep tracks whose artists include Juice WRLD (or an alias), then
// look each title up among catalogue names and `track_titles`. Titles are
// compared like normalizeSongTitle (lowercase alphanumerics), first whole,
// then with brackets and " - Remastered"-style suffixes cut off. When both
// lengths are known, candidates more than DURATION_SLACK_S apart drop out
// (unless that drops all of them). Released songs rank first, since a
// Spotify track is almost always the released one.

export interface SpotifyTrack {
  title: string
  artists: string[]
  album?: string
  duration_ms?: number | null
  is_local?: boolean
}

export interface SpotifyPlaylist {
  id?: string
  name: string
  description?: string
  owner?: string
  total?: number
  truncated?: boolean
  tracks: SpotifyTrack[]
}

/** The catalogue fields matching reads (a JWApiSong fits). */
export interface MatchableSong {
  id: number
  name: string
  track_titles?: string[] | null
  length?: string | null
  category: string
  path?: string | null
  era?: { name: string } | null
}

export type MatchStatus = 'matched' | 'ambiguous' | 'missing'

export interface TrackMatch<S extends MatchableSong = MatchableSong> {
  track: SpotifyTrack
  status: MatchStatus
  /** Ranked best first. One entry when matched, none when missing. */
  candidates: S[]
}

export interface MatchResult<S extends MatchableSong = MatchableSong> {
  matches: TrackMatch<S>[]
  /** Tracks left out because no artist is Juice WRLD. */
  skipped: number
}

export const DURATION_SLACK_S = 3

const JUICE_ARTISTS = new Set(['juice wrld', 'juicewrld', 'juice the kidd', 'juicethekidd', 'juice wrld 999', 'juicewrld999'])

/** Lowercase alphanumerics separated by single spaces ("Come & Go" -> "come go"). */
export function normTitle(title: string): string {
  return title.replace(/[^a-z0-9]+/gi, ' ').trim().toLowerCase()
}

/** As normTitle, after cutting bracketed parts ("(with Marshmello)",
 *  "[Remastered]") and a trailing " - Remastered 2019" / " - From …" suffix. */
export function looseTitle(title: string): string {
  const cut = title
    .replace(/[([][^)\]]*[)\]]/g, ' ')
    .replace(/\s+-\s+[^-]*$/, ' ')
  return normTitle(cut)
}

export function isJuiceArtist(name: string): boolean {
  return JUICE_ARTISTS.has(normTitle(name))
}

export function hasJuice(track: SpotifyTrack): boolean {
  // A CSV with no artist column: trust that the list is Juice.
  if (!track.artists.length) return true
  if (track.artists.some(isJuiceArtist)) return true
  // Local files on Spotify carry whatever their tags said, often only in the title.
  return /\bjuice\s*wrld\b/i.test(track.title)
}

/** "3:59" or "1:02:03" in seconds; null when absent or unreadable. */
export function lengthSeconds(length: string | null | undefined): number | null {
  if (!length) return null
  const parts = length.trim().split(':').map(Number)
  if (parts.length < 2 || parts.some((n) => !Number.isFinite(n))) return null
  return parts.reduce((acc, n) => acc * 60 + n, 0) || null
}

const CATEGORY_RANK: Record<string, number> = { released: 0, unreleased: 1, recording_session: 2, unsurfaced: 3 }
const rankOf = (s: MatchableSong): number => CATEGORY_RANK[s.category] ?? 2

export interface SongIndex<S extends MatchableSong> {
  exact: Map<string, S[]>
  loose: Map<string, S[]>
}

export function buildSongIndex<S extends MatchableSong>(songs: S[]): SongIndex<S> {
  const exact = new Map<string, S[]>()
  const loose = new Map<string, S[]>()
  const put = (map: Map<string, S[]>, key: string, song: S): void => {
    if (!key) return
    const list = map.get(key)
    if (!list) map.set(key, [song])
    else if (!list.includes(song)) list.push(song)
  }
  for (const song of songs) {
    for (const title of [song.name, ...(song.track_titles ?? [])]) {
      if (!title) continue
      put(exact, normTitle(title), song)
      put(loose, looseTitle(title), song)
    }
  }
  return { exact, loose }
}

/** One track against the index. */
export function matchTrack<S extends MatchableSong>(track: SpotifyTrack, index: SongIndex<S>): TrackMatch<S> {
  let found = index.exact.get(normTitle(track.title)) ?? []
  if (!found.length) found = index.exact.get(looseTitle(track.title)) ?? []
  if (!found.length) found = index.loose.get(looseTitle(track.title)) ?? []
  if (!found.length) return { track, status: 'missing', candidates: [] }

  const want = track.duration_ms ? track.duration_ms / 1000 : null
  const diff = (s: S): number => {
    const have = lengthSeconds(s.length)
    return want == null || have == null ? Infinity : Math.abs(have - want)
  }
  let pool = found
  if (want != null) {
    const close = found.filter((s) => {
      const have = lengthSeconds(s.length)
      return have != null && Math.abs(have - want) <= DURATION_SLACK_S
    })
    if (close.length) pool = close
  }
  const ranked = [...pool].sort((a, b) => rankOf(a) - rankOf(b) || diff(a) - diff(b) || a.id - b.id)
  // Clear winner: alone, or better placed than the runner-up by category,
  // or (same category) the only one within the length slack.
  const [first, second] = ranked
  const clear = !second
    || rankOf(first) < rankOf(second)
    || (diff(first) <= DURATION_SLACK_S && diff(second) > DURATION_SLACK_S)
  return { track, status: clear ? 'matched' : 'ambiguous', candidates: clear ? [first] : ranked }
}

export function matchSpotifyTracks<S extends MatchableSong>(tracks: SpotifyTrack[], songs: S[]): MatchResult<S> {
  const index = buildSongIndex(songs)
  const matches: TrackMatch<S>[] = []
  let skipped = 0
  for (const track of tracks) {
    if (!hasJuice(track)) { skipped++; continue }
    matches.push(matchTrack(track, index))
  }
  return { matches, skipped }
}

/** The song ids to add, in playlist order, given the user's picks for the
 *  ambiguous rows (track index -> song id, or null to leave it out). Repeats
 *  are dropped. */
export function chosenSongIds(matches: TrackMatch[], picks: Record<number, number | null>): number[] {
  const out: number[] = []
  const seen = new Set<number>()
  matches.forEach((m, i) => {
    let id: number | null = null
    if (i in picks) id = picks[i]
    else if (m.status === 'matched') id = m.candidates[0]?.id ?? null
    else if (m.status === 'ambiguous') id = m.candidates[0]?.id ?? null
    if (id != null && !seen.has(id)) { seen.add(id); out.push(id) }
  })
  return out
}

// ── CSV route ────────────────────────────────────────────────────────────────

/** RFC 4180 rows: quoted fields, doubled quotes, CRLF or LF, a BOM. */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++ } else quoted = false
      } else field += c
      continue
    }
    if (c === '"') quoted = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      row.push(field); field = ''
      if (row.some((f) => f !== '')) rows.push(row)
      row = []
    } else field += c
  }
  row.push(field)
  if (row.some((f) => f !== '')) rows.push(row)
  return rows
}

const headerKey = (h: string): string => h.toLowerCase().replace(/[^a-z]+/g, ' ').trim()
const TITLE_HEADERS = ['track name', 'track title', 'title', 'song name', 'song', 'name', 'track']
const ARTIST_HEADERS = ['artist name s', 'artist names', 'artist name', 'artists', 'artist']
const ALBUM_HEADERS = ['album name', 'album title', 'album']
const DURATION_HEADERS = ['duration ms', 'track duration ms', 'duration', 'length', 'time']

function column(headers: string[], names: string[]): number {
  for (const name of names) {
    const i = headers.indexOf(name)
    if (i >= 0) return i
  }
  return -1
}

/** A duration cell in ms: "240000" under an "ms" header, "4:00", or seconds. */
export function parseDurationCell(cell: string, headerIsMs: boolean): number | null {
  const v = cell.trim()
  if (!v) return null
  if (v.includes(':')) {
    const s = lengthSeconds(v)
    return s == null ? null : s * 1000
  }
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) return null
  return headerIsMs || n >= 10_000 ? Math.round(n) : Math.round(n * 1000)
}

/** Tracks from a Spotify export CSV (Exportify and similar tools). Throws
 *  when there is no title column. */
export function parseSpotifyCsv(text: string): SpotifyTrack[] {
  const rows = parseCsvRows(text)
  if (!rows.length) throw new Error('That file is empty.')
  const headers = rows[0].map(headerKey)
  const t = column(headers, TITLE_HEADERS)
  if (t < 0) throw new Error('No track name column in that file. Export the playlist as CSV with a "Track Name" column.')
  const a = column(headers, ARTIST_HEADERS)
  const al = column(headers, ALBUM_HEADERS)
  const d = column(headers, DURATION_HEADERS)
  const dIsMs = d >= 0 && /\bms\b/.test(headers[d])
  const tracks: SpotifyTrack[] = []
  for (const row of rows.slice(1)) {
    const title = (row[t] ?? '').trim()
    if (!title) continue
    tracks.push({
      title,
      artists: a >= 0 ? (row[a] ?? '').split(/\s*[,;]\s*/).map((s) => s.trim()).filter(Boolean) : [],
      album: al >= 0 ? (row[al] ?? '').trim() : '',
      duration_ms: d >= 0 ? parseDurationCell(row[d] ?? '', dIsMs) : null,
    })
  }
  return tracks
}

/** "My Mix.csv" -> "My Mix". */
export function playlistNameFromFile(filename: string): string {
  return filename.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || 'Spotify playlist'
}
