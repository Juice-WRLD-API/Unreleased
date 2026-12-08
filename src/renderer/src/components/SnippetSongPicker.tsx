import { useEffect, useState } from 'react'
import { Link2, Loader2, Search, Unlink, X } from 'lucide-react'
import { ModalOverlay } from './Modal'
import { buildImageUrl, searchSongs, type JWApiSong } from '../lib/juicewrldApi'
import { snippetLabel, type Snippet } from '../lib/snippetsApi'
import { FallbackImg } from './ProgressiveCover'

// "Wrong song?" on a snippet. Search the catalogue and pick the song the clip
// is really from, or unlink it. The caller saves it (trusted accounts) or
// sends it as a suggestion (everyone else).

export default function SnippetSongPicker({ snippet, onPick, onClose, suggest = false }: {
  snippet: Snippet
  /** A song's internal id, or null to unlink. */
  onPick: (songId: number | null, song: JWApiSong | null) => void
  onClose: () => void
  /** The pick goes for review instead of saving. */
  suggest?: boolean
}): JSX.Element {
  const [query, setQuery] = useState(snippet.song?.name ?? snippet.folder_title.replace(/\s*[([].*$/, ''))
  const [results, setResults] = useState<JWApiSong[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) { setResults([]); return }
    let live = true
    setLoading(true)
    const t = setTimeout(() => {
      searchSongs(q, 20)
        .then((r) => { if (live) setResults(r) })
        .catch(() => { if (live) setResults([]) })
        .finally(() => { if (live) setLoading(false) })
    }, 250)
    return () => { live = false; clearTimeout(t) }
  }, [query])

  return (
    <ModalOverlay
      onClose={onClose}
      standalone
      zIndexClassName="z-[190]"
      panelClassName="bg-surface border border-[var(--border)] rounded-2xl shadow-2xl w-full max-w-md max-h-[80vh]"
      minWidth={320}
      minHeight={320}
    >
      {() => (
        <div className="flex flex-col p-5 min-h-0 h-full">
          <div className="flex items-start justify-between gap-3 mb-1">
            <h2 className="text-text-primary text-base font-semibold flex items-center gap-2"><Link2 size={16} /> {suggest ? 'Suggest a song' : 'Link to a song'}</h2>
            <button onClick={onClose} title="Close" className="text-text-muted hover:text-text-primary transition-colors"><X size={18} /></button>
          </div>
          <p className="text-text-muted text-xs mb-3 truncate" title={snippet.path}>
            {snippetLabel(snippet)} · folder “{snippet.folder_title}”
          </p>
          {suggest && <p className="text-text-muted text-xs mb-3">A trusted member reviews your pick before it changes.</p>}
          <div className="relative mb-3">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search songs"
              aria-label="Search songs"
              className="w-full h-10 rounded-full pl-9 pr-9 bg-[var(--fill)] text-sm text-text-primary placeholder:text-text-muted outline-none"
            />
            {loading && <Loader2 size={14} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-text-muted" />}
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto -mx-2">
            {results.map((s) => (
              <button
                key={s.id}
                onClick={() => onPick(s.id, s)}
                className={`w-full flex items-center gap-3 px-2 py-1.5 rounded-lg text-left hover:bg-[var(--fill)] transition-colors ${snippet.song?.id === s.id ? 'bg-[var(--fill)]' : ''}`}
              >
                <div className="w-9 h-9 rounded-md overflow-hidden bg-[var(--fill)] shrink-0">
                  <FallbackImg sources={[buildImageUrl(s.image_url)]} lazy className="w-full h-full object-cover" />
                </div>
                <div className="min-w-0">
                  <p className="text-text-primary text-sm truncate">{s.name}</p>
                  <p className="text-text-muted text-xs truncate">{s.era?.name ?? 'Unknown era'} · {s.category.replace('_', ' ')} · #{s.id}</p>
                </div>
              </button>
            ))}
            {!loading && query.trim().length >= 2 && results.length === 0 && (
              <p className="text-text-muted text-sm text-center py-6">No songs match.</p>
            )}
          </div>
          {snippet.song && (
            <button
              onClick={() => onPick(null, null)}
              className="mt-3 self-start flex items-center gap-1.5 text-xs text-text-muted hover:text-red-400 transition-colors"
            >
              <Unlink size={13} /> {suggest ? `It isn't ${snippet.song.name}` : `Unlink from ${snippet.song.name}`}
            </button>
          )}
        </div>
      )}
    </ModalOverlay>
  )
}
