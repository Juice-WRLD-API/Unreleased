// "Made in Studio" on a public profile: the person's approved Studio edits and fan
// remasters (backend docs/44-studio.md, "Posted edits on profiles"). Each plays from
// where it was filed in the community channel.
import { useEffect, useState } from 'react'
import { AudioWaveform, Play } from 'lucide-react'
import { listUserEdits } from '../lib/studioApi'
import { communityEditKindLabel, type CommunityEdit } from '../lib/communityEditsApi'
import { apiFilePathToTrack } from '../lib/juicewrldApi'
import { useStore } from '../store/useStore'
import { clickable } from '../lib/a11y'

const STUDIO_KINDS = ['studio_edit', 'remaster']

const lengthOf = (s: number): string => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`

export default function StudioEditsCard({ userId }: { userId: number }): JSX.Element | null {
  const [edits, setEdits] = useState<CommunityEdit[] | null>(null)
  const playTrack = useStore((s) => s.playTrack)

  useEffect(() => {
    let live = true
    setEdits(null)
    listUserEdits(userId, STUDIO_KINDS).then((page) => { if (live) setEdits(page.results) }).catch(() => { if (live) setEdits([]) })
    return () => { live = false }
  }, [userId])

  const playable = (edits ?? []).filter((e) => e.comp_path)
  if (!playable.length) return null
  const tracks = playable.map((e) => ({ ...apiFilePathToTrack(e.comp_path!, undefined, e.comp_channel ?? undefined), title: e.title }))

  return (
    <div className="rounded-xl border border-[var(--border)] bg-surface-overlay/20 p-4 flex flex-col min-h-0">
      <h2 className="flex items-center gap-2 text-text-primary text-sm font-bold uppercase tracking-wide mb-3 shrink-0">
        <AudioWaveform size={15} /> Made in Studio
      </h2>
      <div className="overflow-y-auto max-h-[420px] -mx-1 px-1 space-y-1">
        {playable.map((e, i) => (
          <div
            key={e.id}
            {...clickable(() => playTrack(tracks[i], tracks))}
            className="group w-full flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-surface-overlay text-left transition-colors cursor-pointer"
          >
            <Play size={14} className="text-text-muted group-hover:text-accent shrink-0" />
            <span className="flex-1 min-w-0">
              <span className="block text-text-primary text-sm truncate">{e.title}</span>
              <span className="block text-text-muted text-xs truncate">
                {communityEditKindLabel(e.kind)}{e.song_name ? ` · from ${e.song_name}` : ''}
              </span>
            </span>
            <span className="text-text-muted text-xs tabular-nums shrink-0">{lengthOf(e.duration)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
