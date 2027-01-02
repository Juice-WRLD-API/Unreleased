// Song charts: GET /plays/top-songs/ (backend docs/12-feedback-and-reports.md).
// The Statistics page's "Most played songs" table and the terminal `charts`
// command read it. An older server doesn't have the endpoint; callers fall
// back to /plays/stats/'s all-time top_songs then.
import { apiFetch, type JWApiSong } from './juicewrldApi'


export type ChartRange = '7d' | '30d' | 'all'
export type ChartSort = 'plays' | 'likes'

export const CHART_RANGES: ChartRange[] = ['7d', '30d', 'all']

export interface ChartSong {
  id: number
  public_id: number | null
  name: string
  era_name: string
  category: JWApiSong['category']
  image_url: string | null
  length: string
  producers: string
  has_audio: boolean
  snippet_count: number
  version_count: number
  plays: number
  /** Estimated: plays x the song's listed length. */
  minutes: number
  /** Distinct listeners in the range. */
  listeners: number
  likes: number
  rank: number
  /** Rank in the window before this one; null when it wasn't charted then,
   *  and always null for all time and the likes chart. */
  previous_rank: number | null
}

/** A song's status, as the charts filter it. */
export type ChartCategory = JWApiSong['category']

/** The window every /plays/top-* response opens with. */
export interface ChartWindowMeta {
  range: ChartRange
  days: number | null
  era: string | null
  /** Missing from servers older than the Charts page. */
  category?: ChartCategory | null
  since: string | null
}

export interface SongChart extends ChartWindowMeta {
  sort: ChartSort
  totals: { plays: number; minutes: number; listeners: number; songs: number }
  songs: ChartSong[]
}

export interface SongChartQuery {
  range?: ChartRange
  sort?: ChartSort
  era?: string | null
  category?: ChartCategory | null
  limit?: number
}

export function fetchSongChart(query: SongChartQuery = {}, signal?: AbortSignal): Promise<SongChart> {
  return apiFetch<SongChart>('/plays/top-songs/', {
    range: query.range ?? '7d',
    sort: query.sort ?? 'plays',
    era: query.era || undefined,
    category: query.category || undefined,
    limit: query.limit,
  }, signal)
}

// ─── Top albums and producers (backend docs/39-charts.md) ──────────────────

export interface ChartAlbum {
  id: number
  title: string
  type: string
  artist_name: string
  cover_url: string
  release_date: string | null
  /** Tracks that matched a catalogue song. */
  tracks: number
  plays: number
  listeners: number
  top_song_id: number
  rank: number
  previous_rank: number | null
}

export interface ChartProducer {
  name: string
  plays: number
  /** How many of their songs were played in the range. */
  songs: number
  listeners: number
  top_song_ids: number[]
  rank: number
  previous_rank: number | null
}

export interface AlbumChart extends ChartWindowMeta { albums: ChartAlbum[] }
export interface ProducerChart extends ChartWindowMeta { producers: ChartProducer[] }

export type ChartWindowQuery = Omit<SongChartQuery, 'sort'>

const windowParams = (query: ChartWindowQuery): Record<string, string | number | undefined> => ({
  range: query.range ?? '7d',
  era: query.era || undefined,
  category: query.category || undefined,
  limit: query.limit,
})

export function fetchAlbumChart(query: ChartWindowQuery = {}, signal?: AbortSignal): Promise<AlbumChart> {
  return apiFetch<AlbumChart>('/plays/top-albums/', windowParams(query), signal)
}

export function fetchProducerChart(query: ChartWindowQuery = {}, signal?: AbortSignal): Promise<ProducerChart> {
  return apiFetch<ProducerChart>('/plays/top-producers/', windowParams(query), signal)
}

// ─── Counts from outside this API ──────────────────────────────────────────

export type ExternalSource = 'app' | 'youtube' | 'lastfm'

export interface ExternalCount {
  count: number
  /** Last.fm's listener count; null for the others. */
  listeners: number | null
  /** When the server read it; null for this app's own plays (live). */
  fetched_at: string | null
}

export interface ExternalChartSong {
  id: number
  public_id: number | null
  name: string
  era_name: string
  category: ChartCategory
  image_url: string | null
  has_audio: boolean
  total: number
  sources: Partial<Record<ExternalSource, ExternalCount>>
  rank: number
}

export interface ExternalChart {
  era: string | null
  category: ChartCategory | null
  sources: ExternalSource[]
  /** Newest fetch across the sources; null before the first daily run. */
  fetched_at: string | null
  songs: ExternalChartSong[]
}

export type ExternalChartKind = 'everywhere' | 'lastfm'

export function fetchExternalChart(
  kind: ExternalChartKind,
  query: { era?: string | null; category?: ChartCategory | null; limit?: number } = {},
  signal?: AbortSignal,
): Promise<ExternalChart> {
  return apiFetch<ExternalChart>(`/charts/${kind}/`, {
    era: query.era || undefined,
    category: query.category || undefined,
    limit: query.limit,
  }, signal)
}

export const EXTERNAL_SOURCE_LABELS: Record<ExternalSource, string> = {
  app: 'Unreleased',
  youtube: 'YouTube',
  lastfm: 'Last.fm',
}

const compactNumber = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })

/** 1234567 -> "1.2M". */
export function compactCount(n: number): string {
  return compactNumber.format(n)
}

/** How a chart's range reads in a sentence ("in the last 7 days"). */
export function chartRangePhrase(range: ChartRange): string {
  return range === '7d' ? 'in the last 7 days' : range === '30d' ? 'in the last 30 days' : 'of all time'
}

/** Rank change since the previous window: positive is up. Null when there is
 *  nothing to compare (all time, likes), 'new' when it wasn't charted before. */
export function rankMovement(song: Pick<ChartSong, 'rank' | 'previous_rank'>, range: ChartRange, sort: ChartSort): number | 'new' | null {
  if (range === 'all' || sort === 'likes') return null
  if (song.previous_rank == null) return 'new'
  return song.previous_rank - song.rank
}
