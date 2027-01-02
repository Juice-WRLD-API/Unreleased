// Studio's first page: your projects, the archive's sessions, and ways to begin: a session
// from this device, your own audio, or a song nobody has finished.
import React, { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Check, ChevronDown, ChevronRight, Cloud, Copy, Ellipsis, FileArchive, FileDown, FileJson, FolderOpen, HardDrive, HardDriveDownload, LayoutTemplate, Layers, Loader2, Pencil, Play, Plus, Search, Sparkles, Trash2 } from 'lucide-react'
import {
  chooseSessionFolder, deleteProject, downloadBlob, downloadSessionByPath, downloadsVersion, duplicateProject, hasSessionFolderSupport, isAudioFile, isBlankProject, listDownloadedSessions, listSessionFolders, listSessionZips,
  loadProjects, parseProjectFile, projectEnd, removeDownloadedSession, saveProject, searchSessionZips, sessionFolder, sessionTitle, subscribeDownloads, sweepImports, type DownloadedSession, type SessionFolder, type SmProject,
} from '../../lib/sessionMaker'
import { deleteStudioProject, listRemasterSongs, listStudioProjects, type RemasterSong, type StudioProjectSummary } from '../../lib/studioApi'
import { droppedSession, keepPicked, pickSession, type Picked } from '../../lib/studio/deviceSession'
import { markerColor, sectionsOf } from '../../lib/studio/arrange'
import { READY_TEMPLATES, deleteTemplate, savedTemplates, type Setup } from '../../lib/studio/templates'
import { askFirst } from '../../lib/askFirst'
import { showAppToast } from '../../lib/appToast'
import { errorMessage, formatBytes } from '../../lib/format'
import type { JWApiFileEntry } from '../../lib/juicewrldApi'
import { useStore } from '../../store/useStore'
import ContextMenu, { type ContextMenuEntry } from '../ContextMenu'
import { PageHeader } from '../PageHeader'
import { GLASS_SEARCH, GLASS_SEARCH_WRAP, glassPillButton } from '../glassControls'
import { laneColor } from './shared'
import { btn, input } from './ui'

/** The arrangement in small: a row for each track, its clips in the track's colour. */
const ProjectArt = memo(function ProjectArt({ project: p }: { project: SmProject }): JSX.Element {
  const end = Math.max(8, projectEnd(p)), lanes = p.tracks.filter((t) => t.clips.length).slice(0, 16), h = 100 / Math.max(5, lanes.length)
  return (
    <svg viewBox={`0 0 ${end} 100`} preserveAspectRatio="none" className="absolute inset-3 w-[calc(100%-1.5rem)] h-[calc(100%-1.5rem)]" aria-hidden>
      {sectionsOf(p, end).map((s) => <rect key={s.m.id} x={s.from} y={0} width={s.to - s.from} height={100} fill={markerColor(s.m)} opacity={0.1} />)}
      {lanes.flatMap((t, i) => t.clips.slice(0, 80).map((c) => <rect key={c.id} x={c.start} y={i * h + h * 0.1} width={Math.max(end / 300, c.length - end / 600)} height={h * 0.8} fill={laneColor(p, p.tracks.indexOf(t))} opacity={t.muted || c.muted ? 0.2 : 0.75} />))}
    </svg>
  )
})

/** Where a project came from; its session's name only when the project is called something else. */
function about(p: SmProject): string {
  if (p.studio?.kind === 'remaster') return 'Fan remaster'
  if (isBlankProject(p)) return 'Your own files'
  const name = sessionTitle(p.zipPath.split('/').pop() ?? '')
  return name && name !== p.name ? name : 'Studio session'
}
const clipCount = (p: SmProject): string => { const n = p.tracks.reduce((s, t) => s + t.clips.length, 0); return `${n} clip${n === 1 ? '' : 's'}` }
function ago(at: number): string {
  const s = (Date.now() - at) / 1000
  if (s < 90) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return s < 172800 ? 'yesterday' : new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(new Date(at).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })
}

/** How many project cards show before "Show all". */
const FEW = 8

export function SessionBrowser({ opening, error, gone, onOpenZip, onOpenProject, onNewProject, onOpenCloud, onRemaster }: {
  opening: { label: string; done: number; total: number } | null
  error: string | null
  /** A project whose session has to be picked again. */
  gone: { zipPath: string; project?: SmProject } | null
  onOpenZip: (zipPath: string) => void
  onOpenProject: (p: SmProject) => void
  onNewProject: (files?: File[], setup?: Setup) => void
  onOpenCloud: (id: string) => void
  onRemaster: (song: RemasterSong) => void
}): JSX.Element {
  const signedIn = useStore((s) => !!s.account)
  const [cloud, setCloud] = useState<StudioProjectSummary[] | null>(null)
  useEffect(() => {
    if (!signedIn) { setCloud(null); return }
    let live = true
    listStudioProjects().then((r) => { if (live) setCloud(r) }).catch(() => { if (live) setCloud([]) })
    return () => { live = false }
  }, [signedIn])
  const [remasters, setRemasters] = useState<RemasterSong[] | null>(null)
  const [remasterQuery, setRemasterQuery] = useState('')
  useEffect(() => { listRemasterSongs().then(setRemasters).catch(() => setRemasters([])) }, [])
  const shownRemasters = useMemo(() => {
    const q = remasterQuery.trim().toLowerCase()
    return (remasters ?? []).filter((s) => !q || s.name.toLowerCase().includes(q)).slice(0, q ? 50 : 12)
  }, [remasters, remasterQuery])
  // Deleting is quick to undo nowhere, so it asks first; the row goes at once and comes back if the server says no.
  const deleteCloud = async (p: StudioProjectSummary): Promise<void> => {
    if (!(await askFirst({ title: `Delete “${p.name}” from your account?`, text: 'Copies on your devices stay.', action: 'Delete', danger: true }))) return
    const before = cloud
    setCloud((c) => c?.filter((x) => x.id !== p.id) ?? c)
    deleteStudioProject(p.id).catch((err) => { setCloud(before); showAppToast(errorMessage(err, "Couldn't delete it"), { tone: 'error' }) })
  }
  const [folders, setFolders] = useState<SessionFolder[] | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [zips, setZips] = useState<Record<string, JWApiFileEntry[]>>({})
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<JWApiFileEntry[] | null>(null)
  const [projects, setProjects] = useState<SmProject[]>(() => loadProjects())
  const [all, setAll] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; title?: string; items: ContextMenuEntry[] } | null>(null)
  const [naming, setNaming] = useState<string | null>(null)
  // Multi-select: ctrl/shift-click (or the boxes) pick sessions; plain clicks then toggle too.
  const [picked, setPicked] = useState<Map<string, number>>(() => new Map())
  const togglePicked = (z: JWApiFileEntry): void =>
    setPicked((m) => { const n = new Map(m); if (n.has(z.path)) n.delete(z.path); else n.set(z.path, z.size ?? 0); return n })
  const fileRef = useRef<HTMLInputElement>(null)
  const dlVersion = useSyncExternalStore(subscribeDownloads, downloadsVersion)
  const [downloaded, setDownloaded] = useState<DownloadedSession[]>([])
  useEffect(() => { void listDownloadedSessions().then(setDownloaded) }, [dlVersion])
  // No editor is open here, so imported files no saved project uses can go.
  useEffect(() => { void sweepImports() }, [])
  const downloadedPaths = useMemo(() => new Set(downloaded.map((d) => d.zipPath)), [downloaded])

  const [listTurn, setListTurn] = useState(0)
  const [listFailed, setListFailed] = useState(false)
  useEffect(() => {
    setListFailed(false)
    listSessionFolders().then(setFolders).catch(() => setListFailed(true))
  }, [listTurn])
  useEffect(() => {
    if (!expanded || zips[expanded]) return
    listSessionZips(expanded).then((z) => setZips((m) => ({ ...m, [expanded]: z }))).catch(() => setZips((m) => ({ ...m, [expanded]: [] })))
  }, [expanded, zips])
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) { setResults(null); return }
    let live = true
    const t = setTimeout(() => {
      searchSessionZips(q).then((r) => { if (live) setResults(r) }).catch(() => { if (live) setResults([]) })
    }, 300)
    return () => { live = false; clearTimeout(t) }
  }, [query])

  const importFile = async (f: File): Promise<void> => {
    setLoadError(null)
    try {
      const p = parseProjectFile(await f.text())
      saveProject(p)
      setProjects(loadProjects())
      onOpenProject(p)
    } catch { setLoadError(`“${f.name}” isn't a Studio project`) }
  }
  /** Opens what was picked; for a project that lost its session, as that session. */
  const openPicked = (ask: Promise<Picked | null>, lost?: { zipPath: string; project?: SmProject } | null): void => {
    setLoadError(null)
    ask.then(async (p) => {
      if (!p) return
      const zipPath = await keepPicked(p, lost?.zipPath)
      if (lost?.project) onOpenProject(lost.project); else onOpenZip(zipPath)
    }).catch((err) => setLoadError(errorMessage(err, "Couldn't open that")))
  }
  const openItems: ContextMenuEntry[] = [
    { icon: FileArchive, label: 'Session zip…', onSelect: () => openPicked(pickSession('zip')) },
    { icon: FolderOpen, label: 'Session folder…', onSelect: () => openPicked(pickSession('folder')) },
    { icon: FileJson, label: 'Project file…', separatorBefore: true, onSelect: () => fileRef.current?.click() },
  ]

  const templateItems = (): ContextMenuEntry[] => {
    const own = savedTemplates()
    return [
      ...own.map((t) => ({ icon: LayoutTemplate, label: t.name, onSelect: () => onNewProject(undefined, t.setup) })),
      ...READY_TEMPLATES.map((t, i) => ({ icon: LayoutTemplate, label: t.name, hint: t.hint, separatorBefore: i === 0 && own.length > 0, onSelect: () => onNewProject(undefined, t.make()) })),
      ...(own.length ? [{
        icon: Trash2, label: 'Delete a template', separatorBefore: true,
        children: own.map((t) => ({ label: t.name, danger: true, onSelect: () => { void askFirst({ title: `Delete the template “${t.name}”?`, text: 'Projects made from it stay as they are.', action: 'Delete', danger: true }).then((yes) => { if (yes) deleteTemplate(t.id) }) } })),
      }] : []),
    ]
  }

  // ── Dropped on the page: a session's zip or folder, a project file, or audio to begin with ──
  const [dropping, setDropping] = useState(false)
  const drop = (e: React.DragEvent): void => {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault(); setDropping(false)
    if (opening) return
    const files = [...e.dataTransfer.files], audio = files.filter(isAudioFile), project = files.find((f) => /\.json$/i.test(f.name))
    if (project) void importFile(project)
    else if (audio.length) onNewProject(audio)
    else openPicked(droppedSession(e.dataTransfer).then((p) => { if (!p) throw new Error('Studio opens session zips, session folders, audio files and its own project files'); return p }))
  }

  const rename = (p: SmProject, name: string): void => { setNaming(null); const next = name.trim(); if (next && next !== p.name) { saveProject({ ...p, name: next }); setProjects(loadProjects()) } }
  const projectItems = (p: SmProject): ContextMenuEntry[] => [
    { icon: Play, label: 'Open', onSelect: () => onOpenProject(p) },
    { icon: Pencil, label: 'Rename', onSelect: () => setNaming(p.id) },
    { icon: Copy, label: 'Duplicate', onSelect: () => { duplicateProject(p); setProjects(loadProjects()) } },
    { icon: FileDown, label: 'Save project file', onSelect: () => downloadBlob(new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' }), `${p.name || 'session'}.session.json`) },
    {
      icon: Trash2, label: 'Delete', danger: true, separatorBefore: true, onSelect: () => {
        void askFirst({ title: `Delete “${p.name}”?`, text: 'Its versions and imported files go too. This can’t be undone.', action: 'Delete', danger: true }).then((yes) => { if (yes) { deleteProject(p.id); setProjects(loadProjects()) } })
      },
    },
  ]
  const openMenu = (e: React.MouseEvent, title: string | undefined, items: ContextMenuEntry[], under = false): void => {
    e.preventDefault(); e.stopPropagation()
    const r = e.currentTarget.getBoundingClientRect()
    setMenu({ x: under ? r.left : e.clientX, y: under ? r.bottom + 4 : e.clientY, title, items })
  }

  const zipRow = (z: JWApiFileEntry): JSX.Element => {
    const on = picked.has(z.path)
    return (
      <button
        key={z.path}
        onClick={(e) => { if (e.shiftKey || e.ctrlKey || e.metaKey || picked.size > 0) togglePicked(z); else onOpenZip(z.path) }}
        disabled={!!opening}
        className={`group w-full flex items-center gap-3 px-3 py-2 rounded-lg text-left hover:bg-[var(--fill)] transition-colors disabled:opacity-50 ${on ? 'bg-accent/10' : ''}`}
      >
        <span
          role="checkbox"
          aria-checked={on}
          title={on ? 'Deselect' : 'Select'}
          onClick={(e) => { e.stopPropagation(); togglePicked(z) }}
          className={`shrink-0 w-[15px] h-[15px] rounded border flex items-center justify-center ${on ? 'bg-accent border-accent text-white' : 'border-[var(--border)] text-transparent'} ${on || picked.size > 0 ? '' : 'hidden group-hover:flex'}`}
        >
          <Check size={11} />
        </span>
        {!on && picked.size === 0 && <Layers size={15} className="text-text-muted shrink-0 group-hover:hidden" />}
        <span className="flex-1 truncate text-sm text-text-primary">{sessionTitle(z.name)}</span>
        {downloadedPaths.has(z.path) && <span title="Downloaded: opens and previews instantly"><HardDrive size={13} className="text-accent" /></span>}
        <span className="text-xs text-text-muted tabular-nums">{z.size ? formatBytes(z.size) : ''}</span>
      </button>
    )
  }
  const heading = (name: string, extra?: React.ReactNode, className = 'mt-8 mb-2'): JSX.Element => (
    <div className={`flex items-center justify-between min-h-7 ${className}`}><h2 className="text-sm font-semibold text-text-primary">{name}</h2>{extra}</div>
  )
  const count = (n: React.ReactNode): JSX.Element => <span className="text-xs text-text-muted tabular-nums">{n}</span>
  const wait = (what: string): JSX.Element => <div className="flex items-center gap-2 text-sm text-text-muted px-3 py-3"><Loader2 size={14} className="animate-spin" /> {what}</div>

  return (
    <div
      className="relative flex-1 min-h-0 flex flex-col"
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setDropping(true) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false) }}
      onDrop={drop}
    >
      {menu && <ContextMenu x={menu.x} y={menu.y} title={menu.title} items={menu.items} onClose={() => setMenu(null)} />}
      <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f) }} />
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-6xl mx-auto px-8 pt-10 pb-16">
          <PageHeader
            view="studio" title="Studio" className="mb-7"
            subtitle="Open a session, put the takes over the beat and make your own version. Takes stream straight out of the session, so there’s nothing to download first."
            actions={<>
              <button className={glassPillButton(false)} onClick={(e) => openMenu(e, undefined, openItems, true)} disabled={!!opening} title="Open a session or a project from this device"><FolderOpen size={15} /> Open <ChevronDown size={13} /></button>
              <div className="flex h-9 rounded-full bg-accent text-white text-xs font-semibold overflow-hidden">
                <button className="pl-4 pr-3 flex items-center gap-1.5 hover:bg-black/10 transition-colors disabled:opacity-40" onClick={() => onNewProject()} disabled={!!opening} title="Start with your own audio"><Plus size={15} /> New project</button>
                <button className="pl-2 pr-3 flex items-center border-l border-black/15 hover:bg-black/10 transition-colors disabled:opacity-40" onClick={(e) => openMenu(e, undefined, templateItems(), true)} disabled={!!opening} title="Start from a template" aria-label="Start from a template"><ChevronDown size={14} /></button>
              </div>
            </>}
          />

          {opening && (
            <div className="glass-card rounded-2xl mb-6 p-4 flex items-center gap-3">
              <Loader2 size={18} className="animate-spin text-accent shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-sm text-text-primary truncate">Opening {opening.label}…</div>
                <div className="text-xs text-text-muted tabular-nums">{opening.total ? `Reading takes ${opening.done}/${opening.total}` : 'Reading the session'}</div>
              </div>
            </div>
          )}
          {gone && !opening && (
            <div className="glass-card rounded-2xl mb-6 p-4 flex items-center gap-4">
              <div className="flex-1 min-w-0">
                <div className="text-sm text-text-primary truncate">“{gone.zipPath.split('/').pop()}” isn’t on this device</div>
                <div className="text-xs text-text-muted">It was moved, or the project was made on another device. Pick it again and everything is back in place.</div>
              </div>
              <button className={glassPillButton(false)} onClick={() => openPicked(pickSession('zip'), gone)}><FileArchive size={15} /> Pick the zip</button>
              <button className={glassPillButton(false)} onClick={() => openPicked(pickSession('folder'), gone)}><FolderOpen size={15} /> Pick the folder</button>
            </div>
          )}
          {(error || loadError) && <div role="alert" className="mb-6 p-3 rounded-xl border border-red-500/30 bg-red-500/10 text-sm text-red-400">{error || loadError}</div>}

          {projects.length > 0 && (
            <section className="mb-9">
              {heading('Your projects', projects.length > FEW ? <button className={`${btn} h-7 text-xs`} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${projects.length}`}</button> : undefined, 'mb-2')}
              <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3">
                {(all ? projects : projects.slice(0, FEW)).map((p) => (
                  <div key={p.id} className="glass-card glass-press group relative rounded-2xl overflow-hidden" onContextMenu={(e) => openMenu(e, p.name, projectItems(p))}>
                    <button className="block w-full text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60 rounded-2xl" disabled={!!opening} onClick={() => { if (naming !== p.id) onOpenProject(p) }}>
                      <span className="relative block h-24 bg-black/[0.05] dark:bg-black/20"><ProjectArt project={p} /></span>
                      <span className="block px-3 py-2.5">
                        {naming === p.id
                          ? <input autoFocus defaultValue={p.name} onFocus={(e) => e.currentTarget.select()} onClick={(e) => e.stopPropagation()} onBlur={(e) => rename(p, e.currentTarget.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') rename(p, e.currentTarget.value); else if (e.key === 'Escape') setNaming(null) }} className={`${input} h-6 w-full px-1.5`} aria-label="Project name" />
                          : <span className="block text-sm font-medium text-text-primary truncate h-6 leading-6">{p.name}</span>}
                        <span className="block text-xs text-text-muted truncate" title={about(p)}>{p.cloudId && <Cloud size={11} className="inline mr-1 -mt-0.5 text-accent" aria-label="On your account" />}{about(p)}</span>
                        <span className="block text-xs text-text-muted tabular-nums">{clipCount(p)} · {ago(p.updatedAt)}</span>
                      </span>
                    </button>
                    <button className="absolute top-2 right-2 w-7 h-7 rounded-full flex items-center justify-center bg-black/50 text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity" title="More" aria-label={`More for ${p.name}`} onClick={(e) => openMenu(e, p.name, projectItems(p), true)}><Ellipsis size={15} /></button>
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="grid grid-cols-[minmax(0,1fr)_300px] gap-8">
            <section>
              {heading('Sessions', undefined, 'mb-2')}
              {picked.size > 0 && (
                <div className="mb-3 flex items-center gap-1 px-3 py-1.5 rounded-xl border border-accent/40 bg-accent/10 text-sm">
                  <span className="flex-1 text-text-primary tabular-nums">{picked.size} selected · {formatBytes([...picked.values()].reduce((n, v) => n + v, 0))}</span>
                  <button
                    className={btn}
                    title="Download the selected sessions"
                    onClick={() => { for (const [path, size] of picked) if (!downloadedPaths.has(path)) downloadSessionByPath(path, size); setPicked(new Map()) }}
                  >
                    <HardDriveDownload size={15} /> Download
                  </button>
                  {[...picked.keys()].some((p) => downloadedPaths.has(p)) && (
                    <button
                      className={`${btn} hover:text-red-400`}
                      title="Remove the downloaded copies of the selected sessions"
                      onClick={async () => {
                        const old = [...picked.keys()].filter((p) => downloadedPaths.has(p))
                        if (!(await askFirst({ title: `Remove ${old.length} downloaded session${old.length === 1 ? '' : 's'}?`, text: 'Takes will stream again.', action: 'Remove', danger: true }))) return
                        for (const p of old) void removeDownloadedSession(p)
                        setPicked(new Map())
                      }}
                    >
                      <Trash2 size={15} /> Remove
                    </button>
                  )}
                  <button className={btn} onClick={() => setPicked(new Map())}>Clear</button>
                </div>
              )}
              <div className={`${GLASS_SEARCH_WRAP} mb-3`}>
                <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted" />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search the archive’s sessions" aria-label="Search sessions" className={`${GLASS_SEARCH} pl-10 pr-4`} />
              </div>
              <div className="glass-card rounded-2xl p-1.5">
                {results ? (
                  results.length ? results.map(zipRow) : <div className="text-sm text-text-muted px-3 py-6">No session is called “{query}”.</div>
                ) : !folders && listFailed ? (
                  <div className="flex items-center gap-3 text-sm text-text-muted px-3 py-6">
                    The sessions couldn’t be listed.
                    <button onClick={() => setListTurn((t) => t + 1)} className="text-accent font-semibold hover:underline">Try again</button>
                  </div>
                ) : !folders ? wait('Loading sessions…') : folders.filter((f) => f.count > 0).map((f) => (
                  <div key={f.path}>
                    <button onClick={() => setExpanded(expanded === f.path ? null : f.path)} aria-expanded={expanded === f.path} className="w-full flex items-center gap-2 px-2.5 py-2.5 rounded-lg text-left hover:bg-[var(--fill)] transition-colors">
                      <ChevronRight size={16} className={`text-text-muted transition-transform ${expanded === f.path ? 'rotate-90' : ''}`} />
                      <span className="flex-1 text-sm font-medium text-text-primary">{f.name.replace(/^\d+\.\s*/, '').replace(/\s*\(Sessions\)$/i, '')}</span>
                      <span className="text-xs text-text-muted tabular-nums">{f.count}</span>
                    </button>
                    {expanded === f.path && <div className="pl-3 pb-1.5">{zips[f.path] ? zips[f.path].map(zipRow) : wait('Loading…')}</div>}
                  </div>
                ))}
              </div>
            </section>

            <aside>
              {!projects.length && (
                <div className="glass-card rounded-2xl p-4 text-xs leading-relaxed text-text-muted">
                  <div className="text-sm font-medium text-text-primary mb-1">Nothing here yet</div>
                  Open one of the sessions on the left, drop a session’s zip or folder on this page, or start with your own audio. What you make is saved by itself.
                </div>
              )}
              {signedIn && (
                <div className="mb-8">
                  {heading('On your account', cloud ? count(cloud.length) : undefined, 'mb-1')}
                  {!cloud ? wait('Loading…') : !cloud.length ? (
                    <div className="text-xs text-text-muted">Save a project to your account from its menu to open it on any device.</div>
                  ) : cloud.map((p) => (
                    <div key={p.id} className="group flex items-center gap-2 -mx-2 px-2 py-1.5 rounded-lg hover:bg-[var(--fill)] transition-colors">
                      <button className="flex-1 min-w-0 flex items-center gap-2 text-left" disabled={!!opening} onClick={() => onOpenCloud(p.id)}>
                        <Cloud size={14} className="text-accent shrink-0" />
                        <span className="flex-1 min-w-0">
                          <span className="block text-sm text-text-primary truncate">{p.name}</span>
                          <span className="block text-xs text-text-muted truncate">{p.kind === 'remaster' ? 'Fan remaster' : p.kind === 'blank' ? 'Your own files' : 'Studio session'} · {ago(Date.parse(p.updated_at))}</span>
                        </span>
                      </button>
                      <button className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1.5 rounded-md text-text-muted hover:text-red-400 transition" title="Delete from your account" onClick={() => void deleteCloud(p)}><Trash2 size={14} /></button>
                    </div>
                  ))}
                </div>
              )}

              {heading('Fan remasters', remasters && count(remasters.length), projects.length || signedIn ? 'mb-1' : 'mt-8 mb-1')}
              <p className="text-xs text-text-muted mb-2">Unsurfaced songs with an instrumental and snippets, ready to be finished: the beat on its track, the snippets’ vocals beside it.</p>
              {remasters && remasters.length > 12 && <input value={remasterQuery} onChange={(e) => setRemasterQuery(e.target.value)} placeholder="Find a song" aria-label="Find a song to remaster" className={`${input} w-full mb-2`} />}
              {!remasters ? wait('Loading…') : !remasters.length ? <div className="text-xs text-text-muted">None right now.</div> : shownRemasters.map((s) => (
                <button key={s.id} disabled={!!opening} onClick={() => onRemaster(s)} className="w-[calc(100%+1rem)] flex items-center gap-2 -mx-2 px-2 py-1.5 rounded-lg text-left hover:bg-[var(--fill)] transition-colors disabled:opacity-50">
                  <Sparkles size={13} className="text-text-muted shrink-0" />
                  <span className="flex-1 truncate text-sm text-text-primary">{s.name}</span>
                  {s.era && <span className="text-[11px] text-text-muted shrink-0">{s.era}</span>}
                </button>
              ))}

              {downloaded.length > 0 && <>
                {heading('Downloaded', count(formatBytes(downloaded.reduce((n, d) => n + d.size, 0))), 'mt-8 mb-1')}
                {downloaded.map((d) => (
                  <div key={d.zipPath} className="group flex items-center gap-2 -mx-2 px-2 py-1.5 rounded-lg hover:bg-[var(--fill)] transition-colors">
                    <button className="flex-1 min-w-0 flex items-center gap-2 text-left" disabled={!!opening} onClick={() => onOpenZip(d.zipPath)}>
                      <HardDrive size={14} className="text-accent shrink-0" />
                      <span className="flex-1 truncate text-sm text-text-primary">{sessionTitle(d.zipPath.split('/').pop() ?? '')}</span>
                      <span className="text-xs text-text-muted tabular-nums">{formatBytes(d.size)}</span>
                    </button>
                    <button className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1.5 rounded-md text-text-muted hover:text-red-400 transition" title="Remove the download (projects are kept)" onClick={() => void removeDownloadedSession(d.zipPath)}><Trash2 size={14} /></button>
                  </div>
                ))}
              </>}
              {hasSessionFolderSupport() && (
                <div className="flex items-center gap-2 mt-6 text-xs text-text-muted">
                  <HardDrive size={14} className="shrink-0" />
                  <span className="flex-1 min-w-0 truncate" title={sessionFolder() ?? undefined}>{sessionFolder() ?? 'Downloads ask for a folder'}</span>
                  <button className="text-accent hover:underline shrink-0" onClick={() => void chooseSessionFolder().then(() => listDownloadedSessions().then(setDownloaded))}>{sessionFolder() ? 'Change' : 'Choose'}</button>
                </div>
              )}
            </aside>
          </div>
        </div>
      </div>
      {dropping && (
        <div className="pointer-events-none absolute inset-4 rounded-3xl border-2 border-dashed border-accent/60 bg-surface/90 flex flex-col items-center justify-center gap-1 animate-fade-in">
          <FolderOpen size={26} className="text-accent mb-1" />
          <div className="text-sm font-medium text-text-primary">Drop it to open it</div>
          <div className="text-xs text-text-muted">A session’s zip or folder, a project file, or audio for a new project</div>
        </div>
      )}
    </div>
  )
}
