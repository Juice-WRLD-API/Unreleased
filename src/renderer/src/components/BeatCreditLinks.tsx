import { Fragment, useMemo } from 'react'
import type { JWApiSong } from '../lib/juicewrldApi'
import { songBeatCredits } from '../lib/trackerSearch'
import { beatDisplayName, type BeatCredits } from '../lib/beatCredits'
import { openTrackerSearch, fieldToken } from '../lib/trackerNav'

// What a song was made from (lib/beatCredits.ts), each name a link that runs
// that search in the Tracker: beat:, midi:, loop:, kit:, pack:.

const ROWS: { key: keyof BeatCredits; label: string; field: string }[] = [
  { key: 'instrumental', label: 'Beat', field: 'beat' },
  { key: 'midi', label: 'MIDI', field: 'midi' },
  { key: 'loop', label: 'Loop', field: 'loop' },
  { key: 'loopKit', label: 'Loop kit', field: 'kit' },
  { key: 'beatPack', label: 'Beat pack', field: 'pack' },
]

export function hasBeatCredits(song: JWApiSong): boolean {
  const c = songBeatCredits(song)
  return ROWS.some((r) => c[r.key].length > 0)
}

export default function BeatCreditLinks({ song, onNavigate, compact = false }: {
  song: JWApiSong
  /** Called after a link opens the Tracker (a dialog closes itself here). */
  onNavigate?: () => void
  /** One truncated line per kind, for the track page's credit block. */
  compact?: boolean
}): JSX.Element | null {
  const credits = useMemo(() => songBeatCredits(song), [song])
  const rows = ROWS.filter((r) => credits[r.key].length > 0)
  if (!rows.length) return null

  const link = (field: string, value: string): JSX.Element => (
    <button
      type="button"
      onClick={() => { openTrackerSearch(fieldToken(field, field === 'beat' ? beatDisplayName(value) : value)); onNavigate?.() }}
      title={`Find every song with this ${field === 'pack' ? 'beat pack' : field === 'kit' ? 'loop kit' : field}`}
      className="text-left text-text-primary hover:text-accent hover:underline underline-offset-2 transition-colors"
    >
      {value}
    </button>
  )

  if (compact) {
    return (
      <>
        {rows.map((r) => (
          <p key={r.key} className="truncate">
            <span className="text-text-muted">{r.label}: </span>
            {credits[r.key].map((v, i) => <Fragment key={v}>{i > 0 && <span className="text-text-muted">, </span>}{link(r.field, v)}</Fragment>)}
          </p>
        ))}
      </>
    )
  }
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs leading-relaxed">
      {rows.map((r) => (
        <Fragment key={r.key}>
          <dt className="text-text-muted">{r.label}</dt>
          <dd className="min-w-0 flex flex-col items-start break-words">
            {credits[r.key].map((v) => <Fragment key={v}>{link(r.field, v)}</Fragment>)}
          </dd>
        </Fragment>
      ))}
    </dl>
  )
}
