import { useCallback, useEffect, useMemo, useState } from 'react'
import { Film, Loader2, Scissors, Trash2 } from 'lucide-react'
import { getWrldFootageAdmin, onWrldFootageChange, saveWrldFootageFile, type WrldFootageClip } from '../lib/wrldFootageApi'
import { errorMessage } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { relativeTime } from './adminShared'
import WrldFootageEditor, { footageTime } from './WrldFootageEditor'
import { ADMIN_BTN, ADMIN_FIELD, ADMIN_ICON_BTN, PageSection, Pane, QueuePage } from './adminQueue'
import { askFirst } from '../lib/askFirst'

// Admin tab for WRLD's footage: the clips players show, a random stretch at a time, while a song has no video of its
// own. Clips are cut from videos in Files, several per video if it has several good parts. The editor
// (WrldFootageEditor) opens from here or from Files (right-click a video → WRLD footage).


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
    if (!(await askFirst({ title: `Take ${name} out of WRLD’s footage?`, text: `${g.clips.length === 1 ? 'Its clip goes' : `Its ${g.clips.length} clips go`} for every player.`, action: 'Take out', danger: true }))) return
    setRemoving(g.path)
    try {
      await saveWrldFootageFile(g.path, [])
      setClips((list) => (list ?? []).filter((c) => c.path !== g.path))
    } catch (e) {
      showAppToast(`Couldn't remove it: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
    } finally { setRemoving(null) }
  }

  return (
    <QueuePage
      title="WRLD footage"
      description={<>Footage of Juice that WRLD shows, muted and a random stretch at a time, while a song has no video of its own.
        Listeners turn it on in WRLD&apos;s settings. One video can give as many clips as it has good parts.</>}
    >
      {error && <p className="text-xs text-red-400">{error}</p>}
      {!error && !clips && <div className="py-10 flex justify-center"><Loader2 size={18} className="animate-spin text-text-muted" /></div>}
      {clips && (
        <div className="space-y-6">
          <Pane>
            <p className="text-sm font-semibold text-text-primary">Cut clips from a video</p>
            <p className="text-[11px] text-text-muted leading-relaxed">
              Any video in Files&apos; primary channel. Right-click it in Files → WRLD footage, or open it here by its path.
            </p>
            <div className="flex items-center gap-2">
              <input value={path} onChange={(e) => setPath(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') open() }}
                placeholder="Footage/…mp4" className={`${ADMIN_FIELD} flex-1 font-mono`} />
              <button onClick={open} disabled={!path.trim()} className={ADMIN_BTN.primary}>
                <Scissors size={13} /> Cut clips
              </button>
            </div>
          </Pane>

          <PageSection title={`Videos${files.length ? ` · ${files.length}` : ''}`}>
            {!files.length && <Pane><p className="text-xs text-text-muted text-center py-2">No footage yet: players keep the visualizer.</p></Pane>}
            {files.map((g) => {
              const name = g.path.split('/').pop() ?? g.path
              const folder = g.path.slice(0, -name.length).replace(/\/$/, '')
              const adders = [...new Set(g.clips.map((c) => c.added_by).filter(Boolean))]
              return (
                <Pane key={g.path}>
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 shrink-0 grid place-items-center rounded-xl bg-accent/15 text-accent"><Film size={17} /></div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-semibold text-text-primary truncate" title={g.path}>{name}</p>
                      <p className="text-[11px] text-text-muted truncate">
                        {folder || 'primary channel'}
                        {adders.length ? <> · {adders.join(', ')}</> : null}
                        {g.latest ? <> · {relativeTime(g.latest)}</> : null}
                      </p>
                    </div>
                    <button onClick={() => setEditing(g.path)} className={ADMIN_BTN.quiet}><Scissors size={13} /> Edit clips</button>
                    <button onClick={() => void removeFile(g)} disabled={removing === g.path} title="Take this video out"
                      className={`${ADMIN_ICON_BTN} w-9 h-9 hover:text-red-400`}>
                      {removing === g.path ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pl-[52px]">
                    {g.clips.map((c, i) => (
                      <span key={c.id} className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-[var(--fill)] text-[11px] text-text-secondary">
                        <span className="font-bold text-accent">{i + 1}</span>
                        {c.label && <span className="max-w-[160px] truncate">{c.label}</span>}
                        <span className="tabular-nums text-text-muted">{range(c)}</span>
                      </span>
                    ))}
                  </div>
                </Pane>
              )
            })}
          </PageSection>
        </div>
      )}
      {editing && <WrldFootageEditor path={editing} onClose={() => setEditing(null)} onSaved={() => load()} />}
    </QueuePage>
  )
}
