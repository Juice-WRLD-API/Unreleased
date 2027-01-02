import { useEffect, useState } from 'react'
import { ChevronRight, Clapperboard, Play } from 'lucide-react'
import { useStore } from '../store/useStore'
import VideoPoster from './VideoPoster'
import { buildImageUrl, smallCoverUrl } from '../lib/juicewrldApi'
import { formatSnippetDuration, getSnippets, snippetLabel, snippetPosterUrl, type Snippet } from '../lib/snippetsApi'
import { openSnippet } from '../lib/snippetViewer'

// Home's side rail: the four newest snippets, as posters that play in the
// snippet viewer. Home remounts on every visit, so the list is kept at module
// level and handed back as the same array until it changes (AGENTS.md §10,
// 2026-11-21).

const TTL = 5 * 60_000
let cached: Snippet[] | null = null
let cachedAt = 0
let inflight: Promise<Snippet[]> | null = null

function loadNewest(): Promise<Snippet[]> {
  if (cached && Date.now() - cachedAt < TTL) return Promise.resolve(cached)
  if (!inflight) {
    inflight = getSnippets({ pageSize: 4 })
      .then((res) => {
        const same = cached && cached.length === res.results.length && cached.every((s, i) => s.id === res.results[i].id)
        if (!same) cached = res.results
        cachedAt = Date.now()
        return cached as Snippet[]
      })
      .finally(() => { inflight = null })
  }
  return inflight
}

export default function SnippetsHomeCard(): JSX.Element | null {
  const [list, setList] = useState<Snippet[] | null>(cached)
  useEffect(() => {
    let live = true
    loadNewest().then((l) => { if (live) setList(l) }, () => {})
    return () => { live = false }
  }, [])
  if (!list || list.length === 0) return null

  return (
    <div data-swap className="w-full rounded-xl glass-pane px-2 py-2.5 shrink-0">
      <button onClick={() => useStore.getState().setActiveView('snippets')} className="group w-full flex items-center gap-2 px-1.5 pb-2 text-left">
        <Clapperboard size={15} className="text-accent shrink-0" />
        <span className="flex-1 text-text-primary text-sm font-semibold">Newest snippets</span>
        <ChevronRight size={15} className="text-text-muted group-hover:text-text-primary transition-colors" />
      </button>
      <div className="grid grid-cols-2 gap-2 px-1">
        {list.map((s, i) => (
          <button
            key={s.id}
            onClick={() => openSnippet(list, i)}
            title={s.song ? `${s.song.name} · ${snippetLabel(s)}` : snippetLabel(s)}
            className="group/snip min-w-0 text-left"
          >
            <div className="relative aspect-video rounded-lg overflow-hidden bg-[var(--fill)]">
              <VideoPoster src={snippetPosterUrl(s)} cover={smallCoverUrl(buildImageUrl(s.song?.image_url))} className="absolute inset-0 w-full h-full" />
              <span className="absolute inset-0 flex items-center justify-center bg-black/25 opacity-0 group-hover/snip:opacity-100 transition-opacity duration-300 motion-reduce:transition-none">
                <Play size={15} fill="currentColor" className="text-white" />
              </span>
              {s.duration_s != null && (
                <span className="absolute bottom-1 right-1 px-1 rounded bg-black/65 text-white text-[9px] tabular-nums">{formatSnippetDuration(s.duration_s)}</span>
              )}
            </div>
            <p className="text-text-primary text-[11px] font-medium truncate mt-1">{s.song?.name ?? s.folder_title}</p>
          </button>
        ))}
      </div>
    </div>
  )
}
