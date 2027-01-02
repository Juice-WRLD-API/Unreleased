// Shared state/logic for ReportsTab (song issue reports review). Desktop
// and mobile wrap this in their own JSX - keep behavior here, layout in them.
import { useEffect, useState } from 'react'
import * as reportsApi from '../lib/reportsApi'
import type { SongReportRow, SongReportStatus } from '../lib/reportsApi'
import { loadAllSongs } from '../lib/juicewrldApi'
import type { JWApiSong } from '../lib/juicewrldApi'
import { showAppToast } from '../lib/appToast'
import { forgetReview } from '../lib/reviewSends'

export const REPORT_FILTERS: { id: SongReportStatus | ''; label: string }[] = [
  { id: 'pending',  label: 'Pending'  },
  { id: 'resolved', label: 'Resolved' },
  { id: '',         label: 'All'      },
]

/** The queue's name in lib/reviewSends. */
export const REPORTS_QUEUE = 'reports'

// autoSelect: the master-detail split (desktop full page) always shows a
// detail pane, so it opens on the first report. The single-pane list<->detail
// layouts (mobile, compact tiles) must not - there the first report would
// open straight past the list every time.
export function useReportsTabState(reports: SongReportRow[], onChanged: () => void, autoSelect = true): {
  actionId: number | null
  notes: Record<number, string>
  setNotes: React.Dispatch<React.SetStateAction<Record<number, string>>>
  selected: SongReportRow | null
  setSelected: (r: SongReportRow | null) => void
  songLabel: (r: SongReportRow) => string
  doReview: (r: SongReportRow, newStatus: SongReportStatus) => Promise<void>
  r: SongReportRow | null
  rSong: JWApiSong | undefined
  /** The catalogue song a report is about, once the catalogue has loaded. */
  songOf: (r: SongReportRow) => JWApiSong | undefined
} {
  const [actionId, setActionId] = useState<number | null>(null)
  const [notes,    setNotes]    = useState<Record<number, string>>({})
  const [selected, setSelected] = useState<SongReportRow | null>(null)

  // Keep an open report in sync with refreshed data (e.g. after resolving it)
  // rather than jumping back to the first one; when it's gone, the split view
  // falls back to the first report and the single-pane one to the list.
  useEffect(() => {
    setSelected(cur => (cur && reports.find(x => x.id === cur.id)) ?? (autoSelect ? reports[0] ?? null : null))
  }, [reports, autoSelect])

  // Song names for rows that only carry an id - one bulk catalog fetch (the
  // shared loadAllSongs copy) instead of a request per report.
  const [songsById, setSongsById] = useState<Map<number, JWApiSong>>(new Map())
  useEffect(() => {
    loadAllSongs()
      .then(songs => setSongsById(new Map(songs.map(s => [s.id, s]))))
      .catch(() => {})
  }, [])

  const songLabel = (r: SongReportRow): string => {
    if (r.song_name) return r.song_name
    const id = reportsApi.reportSongId(r)
    if (id == null) return r.public_id != null ? `Song #${r.public_id}` : 'Unknown song'
    return songsById.get(id)?.name ?? `Song id ${id}`
  }

  const doReview = async (r: SongReportRow, newStatus: SongReportStatus): Promise<void> => {
    setActionId(r.id)
    try {
      await reportsApi.reviewSongReport(r.id, { status: newStatus, review_notes: notes[r.id] ?? r.review_notes ?? '' })
      if (newStatus === 'pending') forgetReview(REPORTS_QUEUE, [r.id])
      onChanged()
    } catch { showAppToast("Couldn't update the report") } finally { setActionId(null) }
  }

  const songOf = (x: SongReportRow): JWApiSong | undefined => {
    const id = reportsApi.reportSongId(x)
    return id != null ? songsById.get(id) : undefined
  }

  const r = selected
  const rSong = r ? (reportsApi.reportSongId(r) != null ? songsById.get(reportsApi.reportSongId(r)!) : undefined) : undefined

  return { actionId, notes, setNotes, selected, setSelected, songLabel, doReview, r, rSong, songOf }
}
