// Every step of this sitting, and the versions kept from before. Pick one to go back to it.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Bookmark, Clock, Pencil, RotateCcw, Trash2, X } from 'lucide-react'
import { errorMessage } from '../../lib/format'
import { showAppToast } from '../../lib/appToast'
import type { SmProject } from '../../lib/sessionMaker'
import type { Step } from '../../lib/studio/history'
import { dropVersion, keepVersion, renameVersion, restored, sameProject, versionFacts, versionsOf, type Version } from '../../lib/studio/versions'
import { GlassSegmented } from '../GlassSegmented'
import { Popover } from './Popover'
import { RenameInput, btn, input } from './ui'

const clock = (at: number): string => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
function when(at: number): string {
  const d = new Date(at), today = new Date(), days = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000)
  return `${days === 0 ? 'Today' : days === 1 ? 'Yesterday' : d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${clock(at)}`
}

export function HistoryPanel({ anchor, project, undo, redo, opened, onTravel, onRestore, onClose }: {
  anchor: HTMLElement; project: SmProject; undo: readonly Step[]; redo: readonly Step[]
  /** When the project was opened. */
  opened: number
  onTravel: (by: number) => void
  onRestore: (p: SmProject, what: string) => void
  onClose: () => void
}): JSX.Element {
  const [tab, setTab] = useState<'steps' | 'versions'>('steps')
  const [versions, setVersions] = useState<Version[] | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [name, setName] = useState('')
  const here = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (tab !== 'versions') return
    let gone = false
    versionsOf(project.id).then((v) => { if (!gone) setVersions(v) }, () => { if (!gone) setVersions([]) })
    return () => { gone = true }
  }, [tab, project.id])
  useLayoutEffect(() => { here.current?.scrollIntoView({ block: 'nearest' }) }, [undo.length, redo.length, tab])

  const failed = (err: unknown): void => { showAppToast(errorMessage(err, 'That version couldn’t be saved'), { tone: 'error' }) }
  const keep = (): void => {
    const label = name.trim() || `Version ${(versions?.filter((v) => v.name != null).length ?? 0) + 1}`
    keepVersion(project, label).then((v) => { if (v) setVersions((cur) => [v, ...(cur ?? [])]); setName('') }, failed)
  }
  const step = (key: string, what: string, time: number, by: number, now: boolean, later: boolean): JSX.Element => (
    <button
      key={key} ref={now ? here : undefined} onClick={() => onTravel(by)} aria-current={now || undefined}
      className={`w-full h-8 px-3 flex items-center gap-2.5 text-left menu-glass-row transition-colors ${now ? 'text-accent font-medium' : later ? 'text-text-muted' : 'text-text-secondary hover:text-text-primary'}`}
    >
      <span className={`shrink-0 w-1.5 h-1.5 rounded-full ${now ? 'bg-accent' : later ? 'border border-current' : 'bg-current opacity-40'}`} />
      <span className="flex-1 min-w-0 truncate text-[13px]">{what}</span>
      <span className="shrink-0 text-[11px] text-text-muted tabular-nums font-normal">{clock(time)}</span>
    </button>
  )

  return (
    <Popover anchor={anchor} label="History" width={340} onClose={onClose}>
      <div className="shrink-0 flex items-center gap-2 p-2.5">
        <GlassSegmented options={[{ value: 'steps', label: 'Steps', icon: <Clock size={13} /> }, { value: 'versions', label: 'Versions', icon: <Bookmark size={13} /> }]} value={tab} onChange={setTab} ariaLabel="History" />
        <span className="flex-1" />
        <button className={`${btn} !w-7 !h-7 !px-0`} title="Close (Esc)" onClick={onClose}><X size={14} /></button>
      </div>
      {tab === 'steps' ? (
        <div className="flex-1 min-h-0 overflow-y-auto px-1.5 pb-2">
          {[...redo].map((s, i) => step(`r${redo.length - i}`, s.what, s.at, redo.length - i, false, true))}
          {[...undo].reverse().map((s, i) => step(`u${undo.length - i}`, s.what, s.at, -i, i === 0, false))}
          {step('open', undo.length >= 200 ? 'Where the list begins' : 'Opened the project', opened, -undo.length, undo.length === 0, false)}
        </div>
      ) : (
        <>
          <form className="shrink-0 flex items-center gap-1.5 px-2.5 pb-2" onSubmit={(e) => { e.preventDefault(); keep() }}>
            <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation() }} placeholder="Name this version" aria-label="Name this version" className={`${input} flex-1 min-w-0`} />
            <button type="submit" className={`${btn} bg-accent/15 text-accent hover:text-accent`}>Keep it</button>
          </form>
          <div className="flex-1 min-h-0 overflow-y-auto px-1.5 pb-2">
            {versions?.map((v) => {
              const same = sameProject(v.data, project)
              return (
                <div key={v.id} className="group menu-glass-row px-3 py-1.5 flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    {renaming === v.id
                      ? <RenameInput value={v.name ?? ''} placeholder={when(v.at)} onDone={(n) => { setRenaming(null); if (n?.trim()) { const next = { ...v, name: n.trim() }; setVersions((cur) => cur?.map((x) => (x.id === v.id ? next : x)) ?? null); renameVersion(v, n.trim()).catch(failed) } }} />
                      : <div className={`truncate text-[13px] ${v.name != null ? 'text-text-primary font-medium' : 'text-text-secondary'}`}>{v.name ?? when(v.at)}</div>}
                    <div className="truncate text-[11px] text-text-muted">{v.name != null ? `${when(v.at)} · ` : 'Kept automatically · '}{versionFacts(v.data)}</div>
                  </div>
                  {same ? <span className="shrink-0 text-[11px] text-accent">Now</span> : (
                    <div className="shrink-0 flex items-center opacity-60 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      <button className={`${btn} !w-7 !h-7 !px-0`} title={v.name != null ? 'Rename' : 'Name it, to keep it for good'} onClick={() => setRenaming(v.id)}><Pencil size={13} /></button>
                      <button className={`${btn} !w-7 !h-7 !px-0`} title="Delete this version" onClick={() => { setVersions((cur) => cur?.filter((x) => x.id !== v.id) ?? null); dropVersion(v.id).catch(failed) }}><Trash2 size={13} /></button>
                      <button className={`${btn} !w-7 !h-7 !px-0`} title="Go back to this version (you can undo it)" onClick={() => onRestore(restored(project, v), `Back to ${v.name ?? when(v.at)}`)}><RotateCcw size={13} /></button>
                    </div>
                  )}
                </div>
              )
            })}
            {versions && !versions.length && <p className="px-4 py-6 text-center text-xs leading-relaxed text-text-muted">No versions yet. Studio keeps one every ten minutes while you work. Name one before a big change and it stays until you delete it.</p>}
          </div>
        </>
      )}
    </Popover>
  )
}
