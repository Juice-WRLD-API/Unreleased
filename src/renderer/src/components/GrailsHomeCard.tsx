import { useEffect, useState } from 'react'
import { ChevronRight, Trophy } from 'lucide-react'
import { useStore } from '../store/useStore'
import { useGrailsStore } from '../store/grailsStore'
import { fetchGrails, type GrailRow } from '../lib/grailsApi'

// Home's side rail: the eight most-grailed unsurfaced songs. Home remounts on
// every visit, so the list is kept at module level and handed back as the same
// array until it's refreshed (AGENTS.md §10, 2026-11-21).

const TTL = 2 * 60_000
let cached: GrailRow[] | null = null
let cachedAt = 0
let inflight: Promise<GrailRow[]> | null = null

function loadTop(): Promise<GrailRow[]> {
  if (cached && Date.now() - cachedAt < TTL) return Promise.resolve(cached)
  if (!inflight) {
    inflight = fetchGrails({ sort: 'top', group: 'song', pageSize: 8 })
      .then((res) => {
        const top = res.results.filter((r) => r.grail_count > 0)
        const same = cached && cached.length === top.length
          && cached.every((r, i) => r.id === top[i].id && r.grail_count === top[i].grail_count)
        if (!same) cached = top
        cachedAt = Date.now()
        return cached as GrailRow[]
      })
      .finally(() => { inflight = null })
  }
  return inflight
}

export default function GrailsHomeCard(): JSX.Element | null {
  const [rows, setRows] = useState<GrailRow[] | null>(cached)
  useEffect(() => {
    let live = true
    loadTop().then((r) => { if (live) setRows(r) }, () => {})
    return () => { live = false }
  }, [])
  if (!rows || rows.length === 0) return null

  const openPage = (): void => {
    useGrailsStore.getState().setTab('top')
    useStore.getState().setActiveView('grails')
  }

  return (
    <div data-swap className="w-full rounded-xl glass-pane px-2 py-2.5 shrink-0">
      <button onClick={openPage} className="group w-full flex items-center gap-2 px-1.5 pb-1.5 text-left">
        <Trophy size={15} className="text-amber-300 shrink-0" />
        <span className="flex-1 text-text-primary text-sm font-semibold">Most wanted</span>
        <ChevronRight size={15} className="text-text-muted group-hover:text-text-primary transition-colors" />
      </button>
      <ol>
        {rows.map((r, i) => (
          <li key={r.id}>
            <button
              onClick={() => useStore.getState().setInfoSongId('song' in r ? r.song.id : r.id)}
              className="w-full flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-[var(--fill)] transition-colors text-left"
            >
              <span className="w-4 text-center text-[11px] text-text-muted tabular-nums shrink-0">{r.rank ?? i + 1}</span>
              <span className="flex-1 min-w-0 text-text-primary text-xs truncate">{r.name}</span>
              <span className="text-text-muted text-[11px] tabular-nums shrink-0">{r.grail_count.toLocaleString()}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  )
}
