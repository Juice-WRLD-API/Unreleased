import { useEffect, useMemo, useState } from 'react'
import { useStorePick } from '../store/useStore'
import { useGrailsStore } from '../store/grailsStore'
import { buildListeningDna, dnaCounts, type DnaPeriod, type ListeningDna } from '../lib/listeningDna'
import { resolveStatsSongs, type StatsSong, type ResolveProgress } from '../lib/statsCatalog'

// Data for the DNA page (/dna). Same sources as Wrapped: the timestamped play
// log plus songPrefs' running totals, with ids resolved to songs through
// lib/statsCatalog. Computed on the device; nothing is sent anywhere.

export function useListeningDna(): {
  period: DnaPeriod
  setPeriod: (p: DnaPeriod) => void
  dna: ListeningDna
  songs: Map<number, StatsSong>
  eraImages: Map<string, string | null>
  loading: boolean
  progress: ResolveProgress | null
  nothingEverPlayed: boolean
} {
  const { listeningPlays, songPrefs, account } = useStorePick('listeningPlays', 'songPrefs', 'account')
  const [period, setPeriod] = useState<DnaPeriod>('month')
  const [songs, setSongs] = useState<Map<number, StatsSong>>(() => new Map())
  const [loading, setLoading] = useState(true)
  const [progress, setProgress] = useState<ResolveProgress | null>(null)

  const grailCount = useGrailsStore((s) => (s.mineLoaded ? Object.keys(s.grailed).length : null))
  useEffect(() => { void useGrailsStore.getState().loadMine() }, [account?.id])

  // Fetch for every period at once: switching periods then never waits.
  const idsKey = useMemo(() => {
    const ids = new Set<number>(dnaCounts(listeningPlays, 'all', songPrefs).keys())
    return [...ids].sort((a, b) => a - b).join(',')
  }, [listeningPlays, songPrefs])

  useEffect(() => {
    const ids = idsKey ? idsKey.split(',').map(Number) : []
    if (ids.length === 0) { setSongs(new Map()); setLoading(false); return }
    let cancelled = false
    setLoading(true)
    resolveStatsSongs(ids, (p) => { if (!cancelled) setProgress(p) }, () => cancelled)
      .then((map) => { if (!cancelled) { setSongs(map); setLoading(false) } })
      .catch(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [idsKey])

  const dna = useMemo(
    () => buildListeningDna({ period, events: listeningPlays, songPrefs, songs, grailCount }),
    [period, listeningPlays, songPrefs, songs, grailCount],
  )

  const eraImages = useMemo(() => {
    const out = new Map<string, string | null>()
    for (const s of songs.values()) {
      const era = s.era?.name
      if (era && s.image_url && !out.has(era)) out.set(era, s.image_url)
    }
    return out
  }, [songs])

  return { period, setPeriod, dna, songs, eraImages, loading, progress, nothingEverPlayed: listeningPlays.length === 0 && Object.keys(songPrefs).length === 0 }
}
