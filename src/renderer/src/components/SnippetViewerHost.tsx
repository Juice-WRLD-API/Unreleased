import { useEffect, useMemo, useRef } from 'react'
import { Eye, Info, MoreHorizontal, Volume2 } from 'lucide-react'
import MediaLightbox, { type LightboxItem } from './MediaLightbox'
import { playSnippetSound, useSnippetMenu } from './SnippetCard'
import { useStore } from '../store/useStore'
import {
  countSnippetView, formatSnippetDate, SNIPPET_KIND_LABELS, snippetLabel, snippetPosterUrl, snippetStreamUrl,
} from '../lib/snippetsApi'
import { closeSnippetViewer, moveSnippetViewer, publishSnippetChange, useSnippetViewer } from '../lib/snippetViewer'

// The one snippet viewer (lib/snippetViewer): MediaLightbox over whatever list
// opened it, with the clip's song, kind and date in the top bar. Each video
// it opens counts a view (the server counts one per address per hour).

const CHIP = 'inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white/85 text-xs transition-colors shrink-0'

export default function SnippetViewerHost(): JSX.Element | null {
  const viewer = useSnippetViewer()
  const menu = useSnippetMenu(185)
  const counted = useRef(new Set<number>())

  const items: LightboxItem[] = useMemo(
    () => (viewer?.list ?? []).map((s) => ({ url: snippetStreamUrl(s), type: 'video' as const, name: snippetLabel(s), poster: snippetPosterUrl(s) })),
    [viewer?.list],
  )
  const current = viewer ? viewer.list[viewer.index] : null

  useEffect(() => {
    if (!current || counted.current.has(current.id)) return
    counted.current.add(current.id)
    const s = current
    void countSnippetView(s.id).then((res) => {
      if (res?.counted) publishSnippetChange({ ...s, view_count: res.view_count })
    })
  }, [current])

  if (!viewer || !current) return null
  const date = formatSnippetDate(current.created_at)
  const song = current.song

  return (
    <>
      <MediaLightbox
        items={items}
        index={viewer.index}
        onNav={moveSnippetViewer}
        onClose={closeSnippetViewer}
        zIndexClassName="z-[175]"
        caption={(
          <div className="ml-3 flex items-center gap-1.5 min-w-0 overflow-x-auto">
            <span className="text-white/45 text-xs shrink-0 hidden sm:inline">
              {SNIPPET_KIND_LABELS[current.kind]}{date ? ` · ${date}` : ''}
            </span>
            {current.view_count > 0 && (
              <span className="text-white/45 text-xs shrink-0 hidden sm:inline-flex items-center gap-1"><Eye size={11} /> {current.view_count.toLocaleString()}</span>
            )}
            {song && (
              <button
                className={CHIP}
                title={`Song info: ${song.name}`}
                onClick={() => { closeSnippetViewer(); useStore.getState().setInfoSongId(song.id) }}
              >
                <Info size={13} /> <span className="truncate max-w-[12rem]">{song.name}</span>
              </button>
            )}
            <button className={CHIP} title="Play its sound in the player" onClick={() => playSnippetSound(current, 'play')}>
              <Volume2 size={13} /> Play sound
            </button>
            <button className={CHIP} title="More" aria-label="More" onClick={(e) => menu.open(e, current, undefined, true)}>
              <MoreHorizontal size={14} />
            </button>
          </div>
        )}
      />
      {menu.element}
    </>
  )
}
