import { useEffect, useMemo, useState } from 'react'
import { useStore, useStorePick } from '../store/useStore'
import { useGrailsStore } from '../store/grailsStore'
import { buildListeningDna, dnaCounts, dnaEvents, type DnaPeriod, type ListeningDna } from '../lib/listeningDna'
import { buildListeningStats, type ListeningStats, type PlayedSong } from '../lib/listeningStats'
import { resolveStatsSongs, statsSongToTrack, type StatsSong, type ResolveProgress } from '../lib/statsCatalog'
import { sortListeningPlays, type ListeningPlayEvent } from '../lib/listeningPlays'
import { parseDuration } from '../lib/juicewrldApi'
import type { Track } from '../types'
import { useKept } from './useKept'

// Data for Wrapped (/wrapped, with Your DNA folded in). Sources: the
// timestamped play log plus songPrefs' running totals (uncapped, for all
// time), with ids resolved to songs through lib/statsCatalog. Worked out on
// the device; nothing is sent anywhere.

/** Rows in the Recently played list when it's opened all the way. */
export const TIMELINE_LIMIT = 40
/** How many songs Play top songs queues. */
export const PLAY_TOP_N = 50

export function useWrapped(): {
  period: DnaPeriod
  setPeriod: (p: DnaPeriod) => void
  dna: ListeningDna
  /** Every song played in the period with its count, plus producer and
   *  feature rankings. */
  stats: ListeningStats
  topTracks: Track[]
  /** The period's plays, newest first. */
  recent: ListeningPlayEvent[]
  songs: Map<number, StatsSong>
  eraImages: Map<string, string | null>
  /** Songs played in the period whose details couldn't be loaded. */
  unresolved: number
  loading: boolean
  progress: ResolveProgress | null
  nothingEverPlayed: boolean
} {
  const { listeningPlays, songPrefs, account } = useStorePick('listeningPlays', 'songPrefs', 'account')
  const [period, setPeriod] = useKept<DnaPeriod>('wrapped.period', 'all')
  const [songs, setSongs] = useState<Map<number, StatsSong>>(() => new Map())
  const [loading, setLoading] = useState(true)
  const [progress, setProgress] = useState<ResolveProgress | null>(null)

  const grailCount = useGrailsStore((s) => (s.mineLoaded ? Object.keys(s.grailed).length : null))
  useEffect(() => { void useGrailsStore.getState().loadMine() }, [account?.id])
  useEffect(() => { void useStore.getState().refreshListening() }, [account?.id])

  // Resolve every song ever played at once, so switching periods never waits.
  // Only the set of ids drives this: a new play bumps a count, not the list.
  const idsKey = useMemo(() => {
    const ids = new Set<number>(dnaCounts(listeningPlays, 'all', songPrefs).keys())
    return [...ids].sort((a, b) => a - b).join(',')
  }, [listeningPlays, songPrefs])

  useEffect(() => {
    const ids = idsKey ? idsKey.split(',').map(Number) : []
    if (ids.length === 0) { setSongs(new Map()); setLoading(false); return }
    let cancelled = false
    setLoading(true)
    setProgress(null)
    resolveStatsSongs(ids, (p) => { if (!cancelled) setProgress(p) }, () => cancelled)
      .then((map) => { if (!cancelled) { setSongs(map); setLoading(false) } })
      .catch(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [idsKey])

  const dna = useMemo(
    () => buildListeningDna({ period, events: listeningPlays, songPrefs, songs, grailCount }),
    [period, listeningPlays, songPrefs, songs, grailCount],
  )

  const { stats, unresolved } = useMemo(() => {
    const counts = dnaCounts(listeningPlays, period, songPrefs)
    const played: PlayedSong[] = []
    for (const [id, n] of counts) {
      const song = songs.get(id)
      if (song) played.push({ song, playcount: n, seconds: parseDuration(song.length) * n })
    }
    played.sort((a, b) => b.playcount - a.playcount || a.song.name.localeCompare(b.song.name))
    return { stats: buildListeningStats(played), unresolved: counts.size - played.length }
  }, [listeningPlays, period, songPrefs, songs])

  const topTracks = useMemo(() => stats.played.map((p) => statsSongToTrack(p.song)), [stats.played])

  const recent = useMemo(
    () => sortListeningPlays(dnaEvents(listeningPlays, period)).slice(0, TIMELINE_LIMIT),
    [listeningPlays, period],
  )

  const eraImages = useMemo(() => {
    const out = new Map<string, string | null>()
    for (const s of songs.values()) {
      const era = s.era?.name
      if (era && s.image_url && !out.has(era)) out.set(era, s.image_url)
    }
    return out
  }, [songs])

  return {
    period, setPeriod, dna, stats, topTracks, recent, songs, eraImages,
    unresolved: loading ? 0 : unresolved, loading, progress,
    nothingEverPlayed: listeningPlays.length === 0 && Object.keys(songPrefs).length === 0,
  }
}
