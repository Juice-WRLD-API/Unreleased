import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, Loader2, Plus, Save, Trash2 } from 'lucide-react'
import {
  addWrldFootage, getWrldFootageAdmin, removeWrldFootage, updateWrldFootage, type WrldFootageClip, type WrldFootageInput,
} from '../lib/wrldFootageApi'
import { buildStreamUrl } from '../lib/juicewrldApi'
import { errorMessage } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { relativeTime } from './adminShared'

// Admin tab for WRLD's footage: the clips players show, a random stretch at a time, while a song has no video of its
// own. Clips can also be added from Files (right-click a video → Add to WRLD footage). A clip's range keeps players
// inside the part worth showing; the preview sets either end from where it's paused.

const field = 'w-full h-8 rounded-lg bg-surface-raised border border-[var(--border)] px-3 text-xs text-text-primary outline-none focus:border-accent'
const button = 'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50'
const quiet = `${button} text-text-secondary hover:text-text-primary hover:bg-surface-overlay`

/** Seconds as m:ss (h:mm:ss past an hour), '' for none. */
function timeText(s: number | null): string {
  if (s === null) return ''
  const whole = Math.floor(s)
  const h = Math.floor(whole / 3600)
  const m = Math.floor((whole % 3600) / 60)
  const sec = String(whole % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** "90", "1:30" or "1:02:03" as seconds, '' as null; undefined when it isn't a time. */
function parseTime(text: string): number | null | undefined {
  const t = text.trim()
  if (!t) return null
  if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d+)?$/.test(t)) return undefined
  return t.split(':').reduce((total, part) => total * 60 + Number(part), 0)
}

interface Draft { label: string; start: string; end: string }
const draftOf = (c: WrldFootageClip): Draft => ({ label: c.label, start: timeText(c.start), end: timeText(c.end) })

function ClipRow({ clip, open, onToggle, onSaved, onRemoved }: {
  clip: WrldFootageClip
  open: boolean
  onToggle: () => void
  onSaved: (clip: WrldFootageClip) => void
  onRemoved: (id: number) => void
}): JSX.Element {
  const [draft, setDraft] = useState<Draft>(() => draftOf(clip))
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  useEffect(() => { setDraft(draftOf(clip)) }, [clip])

  const start = parseTime(draft.start)
  const end = parseTime(draft.end)
  const valid = start !== undefined && end !== undefined && (start === null || end === null || end - start >= 5)
  const changes: WrldFootageInput = {}
  if (draft.label.trim() !== clip.label) changes.label = draft.label.trim()
  // By the text, so a stored 30.5 shown as 0:30 doesn't count as a change.
  if (start !== undefined && draft.start.trim() !== timeText(clip.start)) changes.start = start
  if (end !== undefined && draft.end.trim() !== timeText(clip.end)) changes.end = end
  const dirty = Object.keys(changes).length > 0

  const save = async (): Promise<void> => {
    setBusy('save')
    try {
      onSaved(await updateWrldFootage(clip.id, changes))
      showAppToast('Clip saved')
    } catch (e) {
      showAppToast(`Couldn't save: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
    } finally { setBusy(null) }
  }

  const remove = async (): Promise<void> => {
    if (!window.confirm(`Take "${clip.label || clip.path}" out of WRLD's footage for every player?`)) return
    setBusy('remove')
    try {
      await removeWrldFootage(clip.id)
      onRemoved(clip.id)
    } catch (e) {
      showAppToast(`Couldn't remove: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
      setBusy(null)
    }
  }

  const fromPreview = (which: 'start' | 'end'): void => {
    const t = videoRef.current?.currentTime
    if (t !== undefined) setDraft((d) => ({ ...d, [which]: timeText(t) }))
  }

  return (
    <div className="rounded-xl border border-[var(--border)] p-3 space-y-2">
      <div className="flex items-center gap-2">
        <button onClick={onToggle} title={open ? 'Hide preview' : 'Preview'} className="p-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-overlay">
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
        <input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} maxLength={120} placeholder="Label" className={`${field} flex-1 min-w-0`} />
        <input value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value })} placeholder="start" title="Start (m:ss), empty for the file's start"
          className={`${field} w-20 ${start === undefined ? 'border-red-400' : ''}`} />
        <span className="text-text-muted text-xs">to</span>
        <input value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.target.value })} placeholder="end" title="End (m:ss), empty for the file's end"
          className={`${field} w-20 ${end === undefined ? 'border-red-400' : ''}`} />
        <button onClick={save} disabled={!dirty || !valid || !!busy} className={`${button} bg-accent text-white hover:opacity-90`}>
          {busy === 'save' ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save
        </button>
        <button onClick={remove} disabled={!!busy} title="Remove" className="p-1.5 rounded-lg text-text-muted hover:text-red-400 hover:bg-surface-overlay disabled:opacity-50">
          {busy === 'remove' ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
        </button>
      </div>
      <p className="text-[11px] text-text-muted truncate pl-8" title={clip.path}>
        {clip.path}
        {clip.added_by ? <> · added by {clip.added_by}</> : null}
        {clip.created_at ? <> {relativeTime(clip.created_at)}</> : null}
      </p>
      {!valid && start !== undefined && end !== undefined && <p className="text-[11px] text-red-400 pl-8">The range must be at least 5 seconds long.</p>}
      {open && (
        <div className="pl-8 space-y-2">
          <video
            ref={videoRef}
            src={buildStreamUrl(clip.path)}
            controls
            muted
            preload="metadata"
            className="w-full max-h-72 rounded-lg bg-black"
            onLoadedMetadata={(e) => { if (clip.start !== null) e.currentTarget.currentTime = clip.start }}
          />
          <div className="flex gap-2">
            <button onClick={() => fromPreview('start')} className={quiet}>Start here</button>
            <button onClick={() => fromPreview('end')} className={quiet}>End here</button>
          </div>
        </div>
      )}
    </div>
  )
}

export default function WrldFootageAdminTab(): JSX.Element {
  const [clips, setClips] = useState<WrldFootageClip[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [path, setPath] = useState('')
  const [adding, setAdding] = useState(false)
  // One preview at a time: each is a video stream.
  const [openId, setOpenId] = useState<number | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    getWrldFootageAdmin(ctrl.signal).then((d) => setClips(d.clips))
      .catch((e) => { if (!ctrl.signal.aborted) setError(errorMessage(e, 'Could not load the footage.')) })
    return () => ctrl.abort()
  }, [])

  const add = async (): Promise<void> => {
    const p = path.trim()
    if (!p) return
    setAdding(true)
    try {
      const clip = await addWrldFootage({ path: p, label: (p.split('/').pop() ?? p).replace(/\.[^.]+$/, '') })
      setClips((c) => [...(c ?? []), clip])
      setPath('')
      setOpenId(clip.id)
    } catch (e) {
      showAppToast(`Couldn't add it: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
    } finally { setAdding(false) }
  }

  if (error) return <div className="p-6 text-xs text-red-400">{error}</div>
  if (!clips) return <div className="p-6 flex justify-center"><Loader2 size={16} className="animate-spin text-text-muted" /></div>

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-3xl space-y-4">
        <p className="text-xs text-text-muted">
          Footage of Juice that WRLD shows, muted and a random stretch at a time, while a song has no video of its own.
          Listeners turn it on in WRLD&apos;s settings. Add a video by its path in Files&apos; primary channel, or right-click
          one in Files → Add to WRLD footage. A range keeps players inside the part worth showing.
        </p>
        <div className="flex items-center gap-2">
          <input value={path} onChange={(e) => setPath(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void add() }}
            placeholder="Footage/…mp4" className={`${field} flex-1`} />
          <button onClick={add} disabled={!path.trim() || adding} className={`${button} bg-accent text-white hover:opacity-90`}>
            {adding ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Add
          </button>
        </div>
        {!clips.length && <p className="text-xs text-text-muted">No footage yet: players keep the visualizer.</p>}
        {clips.map((clip) => (
          <ClipRow
            key={clip.id}
            clip={clip}
            open={openId === clip.id}
            onToggle={() => setOpenId((id) => (id === clip.id ? null : clip.id))}
            onSaved={(next) => setClips((c) => (c ?? []).map((x) => (x.id === next.id ? next : x)))}
            onRemoved={(id) => setClips((c) => (c ?? []).filter((x) => x.id !== id))}
          />
        ))}
      </div>
    </div>
  )
}
