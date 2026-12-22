import { useMemo } from 'react'
import { Check, Download, FileMusic, MoreHorizontal, X } from 'lucide-react'
import MediaLightbox, { type LightboxItem } from './MediaLightbox'
import { clearMyCover, downloadCover, openCoverSong, setAsMyCover, useCoverMenu, useIsMyCover } from './CoverCard'
import { coverArtistLabel, coverFullUrl, coverLabel, coverSizeText, coverThumbSources, type GalleryCover } from '../lib/coverGalleryApi'
import { closeCoverViewer, moveCoverViewer, useCoverViewer } from '../lib/coverViewer'
import { useBackToClose } from '../hooks/useBackToClose'

// The one cover viewer (lib/coverViewer): MediaLightbox over whatever list
// opened it, with the cover's artist, song, size and actions in the top bar.
// Only the cover being looked at loads full size.

const CHIP = 'inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white/85 text-xs transition-colors shrink-0'

function MyCoverChip({ cover }: { cover: GalleryCover }): JSX.Element | null {
  const mine = useIsMyCover(cover)
  if (!cover.song) return null
  return mine ? (
    <button className={CHIP} title={`Put ${cover.song.name} back on its own cover`} onClick={() => clearMyCover(cover)}>
      <X size={13} /> My cover
    </button>
  ) : (
    <button className={CHIP} title={`Use as the cover for ${cover.song.name}`} onClick={() => setAsMyCover(cover)}>
      <Check size={13} /> Use as my cover
    </button>
  )
}

export default function CoverViewerHost(): JSX.Element | null {
  const viewer = useCoverViewer()
  useBackToClose(closeCoverViewer, viewer !== null)
  const menu = useCoverMenu(185)

  const items: LightboxItem[] = useMemo(
    () => (viewer?.list ?? []).map((c) => ({ url: coverFullUrl(c), poster: coverThumbSources(c)[0], type: 'image' as const, name: `${coverLabel(c)}${c.variant ? ` (${c.variant})` : ''}` })),
    [viewer?.list],
  )
  const current = viewer ? viewer.list[viewer.index] : null
  if (!viewer || !current) return null
  const song = current.song
  const size = coverSizeText(current)

  return (
    <>
      <MediaLightbox
        items={items}
        index={viewer.index}
        onNav={moveCoverViewer}
        onClose={closeCoverViewer}
        zIndexClassName="z-[175]"
        caption={(
          <div className="ml-3 flex items-center gap-1.5 min-w-0 overflow-x-auto">
            <span className="text-white/45 text-xs shrink-0 hidden sm:inline">
              by {coverArtistLabel(current.artist)}{size ? ` · ${size}` : ''}
            </span>
            {song && (
              <button
                className={CHIP}
                title={`Song page: ${song.name}`}
                onClick={() => openCoverSong(current)}
              >
                <FileMusic size={13} /> <span className="truncate max-w-[12rem]">{song.name}</span>
              </button>
            )}
            <MyCoverChip cover={current} />
            <button className={CHIP} title="Download the full-size file" onClick={() => downloadCover(current)}>
              <Download size={13} /> Download
            </button>
            <button className={CHIP} title="More" aria-label="More" onClick={(e) => menu.open(e, current, undefined, false)}>
              <MoreHorizontal size={14} />
            </button>
          </div>
        )}
      />
      {menu.element}
    </>
  )
}
