import { useEffect, useMemo, useState } from 'react'
import {
  fetchSongChart, fetchAlbumChart, fetchProducerChart, fetchExternalChart, rankMovement,
  type ChartRange, type ChartCategory, type SongChart, type AlbumChart, type ProducerChart, type ExternalChart,
  type ExternalSource,
} from '../lib/songChartsApi'
import { getTopRated, formatStars, type TopRatedList } from '../lib/ratingsApi'
import { resolveStatsSongs, statsSongToTrack, type StatsSong } from '../lib/statsCatalog'
import { isAbortError, lastThenFresh } from '../lib/apiClient'
import type { Track } from '../types'
import { useKept } from './useKept'

// Data for the Charts page (/charts, ChartsView): one list at a time, plus the
// albums and producers charts under the most-played list. Backend
// docs/39-charts.md; best rated is docs/31's /library/ratings/top/.

export type ChartList = 'plays' | 'likes' | 'rated' | 'everywhere' | 'lastfm'

export const CHART_LISTS: { value: ChartList; label: string }[] = [
  { value: 'plays', label: 'Most played' },
  { value: 'likes', label: 'Most liked' },
  { value: 'rated', label: 'Best rated' },
  { value: 'everywhere', label: 'Everywhere' },
  { value: 'lastfm', label: 'Last.fm' },
]

export const CHART_RANGE_OPTIONS: { value: ChartRange; label: string }[] = [
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: 'all', label: 'All time' },
]

/** Lists that follow the range switch. Likes, ratings and outside counts are
 *  lifetime totals. */
export const listHasRange = (list: ChartList): boolean => list === 'plays'

/** Best rated needs this many ratings before a song can rank. */
const RATED_MIN_COUNT = 5

export interface ChartStat { label: string; value: string; title?: string }

/** One row of any song list, shaped the same whatever list it came from. */
export interface ChartRowData {
  id: number
  name: string
  era_name: string
  category: ChartCategory | string
  has_audio: boolean
  rank: number
  movement: number | 'new' | null
  /** The number the list ranks by, then the extra ones. */
  stats: ChartStat[]
  /** 0-1 against the top row, for the bar. */
  share: number
}

const fmt = (n: number): string => n.toLocaleString()

function outsideStats(sources: ExternalChart['songs'][number]['sources'], kind: ChartList): ChartStat[] {
  const order: ExternalSource[] = kind === 'lastfm' ? ['lastfm'] : ['app', 'youtube', 'lastfm']
  const out: ChartStat[] = []
  for (const key of order) {
    const v = sources[key]
    if (!v) { if (kind === 'everywhere') out.push({ label: key === 'app' ? 'Here' : key === 'youtube' ? 'YouTube' : 'Last.fm', value: '–' }); continue }
    if (kind === 'lastfm') {
      out.push({ label: 'Listeners', value: v.listeners != null ? fmt(v.listeners) : '–' })
    } else {
      out.push({ label: key === 'app' ? 'Here' : key === 'youtube' ? 'YouTube' : 'Last.fm', value: fmt(v.count) })
    }
  }
  return out
}

export function useChartsPage() {
  const [list, setList] = useKept<ChartList>('charts.list', 'plays')
  const [range, setRange] = useKept<ChartRange>('charts.range', '7d')
  const [era, setEra] = useKept('charts.era', '')
  const [category, setCategory] = useKept<ChartCategory | ''>('charts.category', '')

  const [songChart, setSongChart] = useState<SongChart | null>(null)
  const [rated, setRated] = useState<TopRatedList | null>(null)
  const [external, setExternal] = useState<ExternalChart | null>(null)
  const [albums, setAlbums] = useState<AlbumChart | null>(null)
  const [producers, setProducers] = useState<ProducerChart | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const key = `${list}|${range}|${era}|${category}`

  useEffect(() => {
    const ac = new AbortController()
    setLoading(true)
    setError(null)
    const q = { range, era: era || null, category: category || null, limit: 100 }
    const done = (): void => { if (!ac.signal.aborted) setLoading(false) }
    let shown = false
    const fail = (e: unknown): void => {
      if (isAbortError(e) || ac.signal.aborted || shown) return
      setError(e instanceof Error ? e.message : String(e))
      setLoading(false)
    }
    // Last time's chart counts as loaded: the new one takes its place when it's in.
    const chart = <T,>(load: (signal?: AbortSignal) => Promise<T>, set: (chart: T) => void): Promise<void> =>
      lastThenFresh(load, ac.signal, (c) => { set(c); shown = true; setLoading(false) })
    let run: Promise<unknown>
    if (list === 'plays' || list === 'likes') {
      run = chart((signal) => fetchSongChart({ ...q, range: list === 'likes' ? 'all' : range, sort: list }, signal), setSongChart)
    } else if (list === 'rated') {
      run = chart((signal) => getTopRated({ minCount: RATED_MIN_COUNT, limit: 100, era: era || undefined, category: category || undefined, signal }), setRated)
    } else {
      run = chart((signal) => fetchExternalChart(list, q, signal), setExternal)
    }
    run.then(done, fail)
    return () => ac.abort()
  }, [key])

  // Albums and producers sit under the most-played list only.
  useEffect(() => {
    if (list !== 'plays') return
    const ac = new AbortController()
    const q = { range, era: era || null, category: category || null, limit: 20 }
    lastThenFresh((signal) => fetchAlbumChart(q, signal), ac.signal, setAlbums).catch(() => { if (!ac.signal.aborted) setAlbums(null) })
    lastThenFresh((signal) => fetchProducerChart(q, signal), ac.signal, setProducers).catch(() => { if (!ac.signal.aborted) setProducers(null) })
    return () => ac.abort()
  }, [list, range, era, category])

  const rows = useMemo((): ChartRowData[] => {
    if (list === 'plays' || list === 'likes') {
      const songs = songChart?.songs ?? []
      const metric = list === 'likes' ? 'likes' : 'plays'
      const max = songs.reduce((m, s) => Math.max(m, s[metric]), 0)
      return songs.map((s) => ({
        id: s.id, name: s.name, era_name: s.era_name, category: s.category, has_audio: s.has_audio, rank: s.rank,
        movement: rankMovement(s, songChart!.range, songChart!.sort),
        share: max ? s[metric] / max : 0,
        stats: list === 'likes'
          ? [{ label: 'Likes', value: fmt(s.likes) }, { label: 'Plays', value: fmt(s.plays) }]
          : [
              { label: 'Plays', value: fmt(s.plays) },
              { label: 'Minutes', value: fmt(s.minutes), title: 'Plays x the song\'s length' },
              { label: 'Listeners', value: fmt(s.listeners) },
            ],
      }))
    }
    if (list === 'rated') {
      const results = rated?.results ?? []
      return results.map((r) => ({
        id: r.song.id, name: r.song.name, era_name: r.song.era ?? '', category: r.song.category, has_audio: true, rank: r.rank,
        movement: null, share: r.rating_avg / 5,
        stats: [
          { label: 'Stars', value: formatStars(r.rating_avg), title: `Ranked by ${r.score.toFixed(2)}, which weighs in how many people rated it` },
          { label: 'Ratings', value: fmt(r.rating_count) },
        ],
      }))
    }
    const songs = external?.songs ?? []
    const max = songs[0]?.total ?? 0
    return songs.map((s) => ({
      id: s.id, name: s.name, era_name: s.era_name, category: s.category, has_audio: s.has_audio, rank: s.rank,
      movement: null, share: max ? s.total / max : 0,
      stats: [{ label: list === 'lastfm' ? 'Scrobbles' : 'Total', value: fmt(s.total) }, ...outsideStats(s.sources, list)],
    }))
  }, [list, songChart, rated, external])

  // Playable tracks: rows carry ids, so resolve them through the stats
  // catalogue (one cached bulk load shared with Wrapped and DNA).
  const [songs, setSongs] = useState<Map<number, StatsSong>>(() => new Map())
  const idsKey = rows.map((r) => r.id).join(',')
  useEffect(() => {
    const ids = idsKey ? idsKey.split(',').map(Number).filter((id) => !songs.has(id)) : []
    if (ids.length === 0) return
    let cancelled = false
    resolveStatsSongs(ids, () => undefined, () => cancelled)
      .then((map) => { if (!cancelled && map.size) setSongs((prev) => new Map([...prev, ...map])) })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [idsKey])

  const tracks = useMemo((): Track[] => {
    const out: Track[] = []
    for (const r of rows) {
      const full = songs.get(r.id)
      if (full?.path) out.push(statsSongToTrack(full))
    }
    return out
  }, [rows, songs])

  return {
    list, setList, range, setRange, era, setEra, category, setCategory,
    songChart: list === 'plays' || list === 'likes' ? songChart : null,
    external: list === 'everywhere' || list === 'lastfm' ? external : null,
    albums: list === 'plays' ? albums : null,
    producers: list === 'plays' ? producers : null,
    rows, songs, tracks, loading, error, key,
  }
}
