import { useCallback, useEffect, useMemo, useState } from 'react'
import { Film, Loader2, Plus, Scissors, Trash2 } from 'lucide-react'
import { getWrldFootageAdmin, onWrldFootageChange, saveWrldFootageFile, type WrldFootageClip } from '../lib/wrldFootageApi'
import { errorMessage } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { relativeTime } from './adminShared'
import WrldFootageEditor, { footageTime } from './WrldFootageEditor'

// Admin tab for WRLD's footage: the clips players show, a random stretch at a time, while a song has no video of its
// own. Clips are cut from videos in Files, several per video if it has several good parts. The editor
// (WrldFootageEditor) opens from here or from Files (right-click a video → WRLD footage).

const button = 'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50'
const quiet = `${button} text-text-secondary bg-[var(--fill)] hover:text-text-primary hover:bg-[var(--fill-strong)]`

interface FileGroup { path: string; clips: WrldFootageClip[]; latest: string | null }

const range = (c: WrldFootageClip): string =>
  c.start === null && c.end === null ? 'whole video' : `${c.start === null ? 'start' : footageTime(c.start, false)}–${c.end === null ? 'end' : footageTime(c.end, false)}`

export default function WrldFootageAdminTab(): JSX.Element {
  const [clips, setClips] = useState<WrldFootageClip[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [path, setPath] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)

  const load = useCallback((signal?: AbortSignal) => {
    getWrldFootageAdmin(signal).then((d) => setClips(d.clips))
      .catch((e) => { if (!signal?.aborted) setError(errorMessage(e, 'Could not load the footage.')) })
  }, [])

  useEffect(() => {
    const ctrl = new AbortController()
    load(ctrl.signal)
    // Saved from Files or the terminal too.
    const off = onWrldFootageChange(() => load())
    return () => { ctrl.abort(); off() }
  }, [load])

  const files = useMemo<FileGroup[]>(() => {
    const byPath = new Map<string, FileGroup>()
    for (const c of clips ?? []) {
      const g = byPath.get(c.path) ?? { path: c.path, clips: [], latest: null }
      g.clips.push(c)
      if (c.created_at && (!g.latest || c.created_at > g.latest)) g.latest = c.created_at
      byPath.set(c.path, g)
    }
    for (const g of byPath.values()) g.clips.sort((a, b) => (a.start ?? 0) - (b.start ?? 0))
    return [...byPath.values()].sort((a, b) => (b.latest ?? '').localeCompare(a.latest ?? ''))
  }, [clips])

  const open = (): void => {
    const p = path.trim().replace(/^\/+/, '')
    if (!p) return
    setEditing(p)
    setPath('')
  }

  const removeFile = async (g: FileGroup): Promise<void> => {
    const name = g.path.split('/').pop()
    if (!window.confirm(`Take ${name} (${g.clips.length} clip${g.clips.length === 1 ? '' : 's'}) out of WRLD's footage for every player?`)) return
    setRemoving(g.path)
    try {
      await saveWrldFootageFile(g.path, [])
      setClips((list) => (list ?? []).filter((c) => c.path !== g.path))
    } catch (e) {
      showAppToast(`Couldn't remove it: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
    } finally { setRemoving(null) }
  }

  if (error) return <div className="p-6 text-xs text-red-400">{error}</div>
  if (!clips) return <div className="p-6 flex justify-center"><Loader2 size={16} className="animate-spin text-text-muted" /></div>

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-3xl space-y-4">
        <p className="text-xs text-text-muted">
          Footage of Juice that WRLD shows, muted and a random stretch at a time, while a song has no video of its own.
          Listeners turn it on in WRLD&apos;s settings. Cut clips from a video in Files&apos; primary channel: right-click it
          in Files → WRLD footage, or open it here by its path. One video can give as many clips as it has good parts.
        </p>
        <div className="flex items-center gap-2">
          <input value={path} onChange={(e) => setPath(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') open() }}
            placeholder="Footage/…mp4"
            className="flex-1 h-8 rounded-lg bg-[var(--fill)] px-3 text-xs text-text-primary outline-none focus:ring-1 focus:ring-accent" />
          <button onClick={open} disabled={!path.trim()} className={`${button} bg-accent text-white hover:opacity-90`}>
            <Plus size={12} /> Cut clips
          </button>
        </div>
        {!files.length && <p className="text-xs text-text-muted">No footage yet: players keep the visualizer.</p>}
        <div className="space-y-2">
          {files.map((g) => {
            const name = g.path.split('/').pop() ?? g.path
            const folder = g.path.slice(0, -name.length).replace(/\/$/, '')
            const adders = [...new Set(g.clips.map((c) => c.added_by).filter(Boolean))]
            return (
              <div key={g.path} className="glass-card relative rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 shrink-0 grid place-items-center rounded-lg bg-accent/15 text-accent"><Film size={16} /></div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-text-primary truncate" title={g.path}>{name}</p>
                    <p className="text-[11px] text-text-muted truncate">
                      {folder || 'primary channel'}
                      {adders.length ? <> · {adders.join(', ')}</> : null}
                      {g.latest ? <> · {relativeTime(g.latest)}</> : null}
                    </p>
                  </div>
                  <button onClick={() => setEditing(g.path)} className={quiet}><Scissors size={12} /> Edit clips</button>
                  <button onClick={() => void removeFile(g)} disabled={removing === g.path} title="Take this video out"
                    className="p-2 rounded-lg text-text-muted hover:text-red-400 hover:bg-[var(--fill)] disabled:opacity-50">
                    {removing === g.path ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 pl-12">
                  {g.clips.map((c, i) => (
                    <span key={c.id} className="inline-flex items-center gap-1.5 h-6 px-2 rounded-md bg-[var(--fill)] text-[11px] text-text-secondary">
                      <span className="font-bold text-accent">{i + 1}</span>
                      {c.label && <span className="max-w-[160px] truncate">{c.label}</span>}
                      <span className="tabular-nums text-text-muted">{range(c)}</span>
                    </span>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      </div>
      {editing && <WrldFootageEditor path={editing} onClose={() => setEditing(null)} onSaved={() => load()} />}
    </div>
  )
}
