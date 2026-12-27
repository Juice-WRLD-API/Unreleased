import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Sparkles, Grid3x3, CircleHelp, Activity, History, FileAudio2, ArrowDown, FolderOpen, ArrowLeft, ArrowUp, ClipboardCopy, ClipboardPaste, CopyPlus, Eraser, FolderInput, FolderMinus, FolderPlus, Headphones, ChevronDown, ChevronRight, Copy, Crosshair, Download, FileDown, FileUp, Flag, Layers, Loader2, Magnet, Pause, Play, Pencil, Plus, Gauge, Redo2, Repeat, Rewind, RotateCcw, Scissors, Search, SquareDashedMousePointer, Settings2, SkipBack, SlidersHorizontal, Trash2, Undo2, Volume2, VolumeX, Wand2, X, CloudUpload, MicVocal, Send, Timer, SlidersVertical, ZoomIn, ZoomOut, Maximize2, LocateFixed, Hand, Spline, UnfoldVertical, LayoutTemplate, Eye, EyeOff, Palette, AudioLines, Blend, Combine, Link2, Unlink2 } from 'lucide-react'
import { useStore } from '../store/useStore'
import { useIsMobile } from '../hooks/useIsMobile'
import { onOpenSessionRequest, takePendingStudioRequest, type StudioRequest } from '../lib/sessionMakerOpen'
import {
  createStudioProject, getRemasterMaterial, getSeparation, getStudioProject, requestSeparation, separationDone, sourceAudioUrl, stemUrl, updateStudioProject, type Separation,
} from '../lib/studioApi'
import { showAppToast } from '../lib/appToast'
import { askFirst } from '../lib/askFirst'
import { ApiError, isRateLimited } from '../lib/apiClient'
import { errorMessage } from '../lib/format'
import { useVstPlugins, vstApi } from '../lib/vstPlugins'
import ContextMenu, { type ContextMenuEntry, type ContextMenuItem } from './ContextMenu'
import ThemedSelect from './ThemedSelect'
import SessionFileExplorer, { FS_DRAG, draggedFsFiles } from './SessionFileExplorer'
import { MAX_SPEED, MIN_SPEED, PEAKS_PER_SEC, reversedPeaks, SessionEngine, alignReference, detectTempo, alternatesOf, compTo, hasMutedClips, unmuteAll, defaultReference, duplicateProject, isBeatTrack, namedLikeBeat, downloadBlob, encodeWav, formatTime, loadProjects, loadTake, newProject, peakOf, placeAllTakes, projectEnd, renderProject, scaleBuffer, saveProject, scanSession, blankSession, isBlankProject, newBlankProject, importAudioFiles, importedTakes, remoteTakes, describeRemoteTake, makeRemoteTake, newRemasterProject, applySeparation, takeSource, canEncodeMp3, encodeMp3, isAudioFile, removeImport, sessionTitle, swipeComp, groupIntoFolder, lastFolder, normalizeFolders, timelineRows, ungroupFolder, uid, DEFAULT_ECHO_NOTE, DEFAULT_REVERB_SIZE, audioContext, clipSpeed, copyEffects, editTracksFx, hasEffects, laneFx, pasteEffects, pluginEditorKey, retimeClip, reverseClip, stretchVersion, subscribeStretches, takeTime, type PendingSeparation, type RemoteTake, type FxEdit, type SmPlugin, type AB, type LoadedTake, type LoopRange, type ScannedSession, type SmClip, type SmProject, type SmTrack, type Take, type TakeCategory } from '../lib/sessionMaker'
import { Word, WIDE, RenameInput, HEADER_W, LANE_SIZES, RULER_H, MIN_PPS, MAX_PPS, btn, btnOn, input, clamp, leaveField, sameIds, useStableCallback, dbOf, type RetimePatch, type DragMode, type Tool, retimeLabel } from './studio/ui'
import { AutomationLane } from './studio/AutomationLane'
import { autoMenu, swatches } from './studio/menus'
import { AUTO_H, LISTENS, MARKER_H, fxClipboard, laneColor } from './studio/shared'
import { MarkerLane } from './studio/MarkerLane'
import { MiniMap } from './studio/MiniMap'
import { ToolPicker, TOOLS } from './studio/ToolbarParts'
import { TakeFilter } from './studio/TakeFilter'
import { useTakeFacts } from '../lib/studio/useTakeFacts'
import { PLAIN_VIEW, arrangeTakes, filtersOf, type TakeView } from '../lib/studio/takeInfo'
import { addThrow, bounceClips, type Throw } from '../lib/studio/throws'
import { GuideDialog } from './studio/GuideDialog'
import { SessionBrowser } from './studio/SessionBrowser'
import { SessionDownloadButton } from './studio/SessionDownloadButton'
import { SessionGone, isDeviceSession, matchTakes } from '../lib/studio/deviceSession'
import { droppedTakeIds, CategoryDot, CategoryHeading, BinHeading, BinRow, PreviewDeck } from './studio/Bin'
import { FolderHeader, CompLane, TrackHeader, LaneClips, GridLines, Ruler, Playhead, TimeReadout } from './studio/Timeline'
import { Shown } from './studio/shown'
import { type SharedFx, type FxTarget, FxPopover, type PluginHost } from './studio/LaneFx'
import { RetimePanel, ClipInspector } from './studio/ClipPanel'
import { PtxPicker } from './studio/PtxPicker'
import { ExportDialog } from './studio/ExportDialog'
import { HistoryPanel } from './studio/HistoryPanel'
import { AutoMixDialog } from './studio/AutoMixDialog'
import { MixFromDialog } from './studio/MixFromDialog'
import { TypeValue } from './studio/controls'
import { KeyPicker } from './studio/KeyPicker'
import { findKey } from '../lib/studio/listen'
import { NOTE_NAMES } from '../lib/studio/effects'
import { VERSION_EVERY, keepVersion } from '../lib/studio/versions'
import { engineerFiles } from '../lib/studio/engineer'
import { describeChange, type Step } from '../lib/studio/history'
import { beatOf, gridBeats, GRID_NAMES, Tapper, type GridDiv } from '../lib/studio/tempo'
import { MASTER, autoOfHost, copyStrip, openAuto, setKey, withAuto, withoutFxAuto } from '../lib/studio/mix'
import { StudioContext, type StudioApi, type StudioMenu } from './studio/context'
import { EffectWindow } from './studio/EffectWindow'
import { EffectPicker } from './studio/EffectPicker'
import { Mixer } from './studio/Mixer'
import { Rack } from './studio/Rack'
import { findEffect } from '../lib/studio/mix'
import { saveTemplate, savedTemplates, setupNamed, startFrom } from '../lib/studio/templates'
import { fadeShape } from '../lib/studio/dsp/clips'
import { OutputMeter, Sep, TempoField } from './studio/ToolbarParts'
import { addMarker, carryAuto, barsNear, clipEnd, copyClips, crossfade, cutAt, groupClips, joinClips, mapClips, laneFor, lineUp, pasteClips, rippleDelete, sortMarkers, spanOf, stripSilence, trimClips, withGroups, type ClipCopy } from '../lib/studio/arrange'

interface Opened { project: SmProject; session: ScannedSession; /** Audio dropped on the first page, to bring in. */ files?: File[] }

// ─── Root ────────────────────────────────────────────────────────────────────

export default function SessionMakerView(): JSX.Element {
  const isMobile = useIsMobile()
  const [opened, setOpened] = useState<Opened | null>(null)
  const [opening, setOpening] = useState<{ label: string; done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [gone, setGone] = useState<{ zipPath: string; project?: SmProject } | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const open = useCallback(async (zipPath: string, existing?: SmProject, files?: File[]) => {
    abortRef.current?.abort()
    const ac = new AbortController()
    abortRef.current = ac
    setError(null); setGone(null)
    // A project made without a session has nothing to scan.
    if (existing && isBlankProject(existing)) {
      saveProject(existing)
      setOpened({ project: existing, session: blankSession(), files })
      return
    }
    const label = sessionTitle(zipPath.split('/').pop() ?? zipPath)
    setOpening({ label, done: 0, total: 0 })
    try {
      const session = await scanSession(zipPath, (done, total) => { if (!ac.signal.aborted) setOpening({ label, done, total }) }, ac.signal)
      if (ac.signal.aborted) return
      if (!session.takes.length) throw new Error('No audio files found in this session')
      const project = existing ? (isDeviceSession(zipPath) ? matchTakes(existing, session.takes) : existing) : newProject(session, label)
      saveProject(project)
      setOpened({ project, session })
    } catch (err) {
      if (!ac.signal.aborted && err instanceof SessionGone) setGone({ zipPath: err.zipPath, project: existing })
      else if (!ac.signal.aborted) setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (abortRef.current === ac) setOpening(null)
    }
  }, [])

  // A fan remaster: the song's instrumental and snippets from the server. Snippets
  // the server has already split come in as their vocals; the rest come in whole
  // and are sent for separation, which the editor swaps in once it's done.
  const openRemaster = useCallback(async (songId: number, songName?: string) => {
    abortRef.current?.abort()
    const ac = new AbortController()
    abortRef.current = ac
    setError(null)
    const label = `${songName ?? 'the song'} (fan remaster)`
    setOpening({ label, done: 0, total: 0 })
    try {
      const m = await getRemasterMaterial(songId)
      if (ac.signal.aborted) return
      if (!m.instrumentals.length && !m.snippets.length) throw new Error(`There's nothing to remaster "${m.song.name}" from yet: Files has no instrumental or snippets for it.`)
      const inst = m.instrumentals[0]
      const beat = inst
        ? await makeRemoteTake({ name: inst.name.replace(/\.[^.]+$/, ''), url: sourceAudioUrl(inst.path, m.channel), kind: 'beat', source: { path: inst.path, channel: m.channel } })
        : null
      if (ac.signal.aborted) return
      const snippets: RemoteTake[] = []
      const pending: PendingSeparation[] = []
      let canAsk = !!useStore.getState().account
      for (const [i, s] of m.snippets.entries()) {
        setOpening({ label, done: i, total: m.snippets.length })
        const name = (s.path.split('/').pop() ?? `Snippet ${i + 1}`).replace(/\.[^.]+$/, '')
        const sep = s.separation
        const vocal = sep?.status === 'completed' ? stemUrl(sep, 'vocal') : null
        if (sep && vocal) {
          snippets.push(describeRemoteTake({ name: `${name} (vocal)`, url: vocal, kind: 'take', separation: { id: sep.id, stem: 'vocal' } }, sep.duration ?? s.duration))
          continue
        }
        const take = describeRemoteTake({ name, url: sourceAudioUrl(s.path, m.channel), kind: 'take', source: { path: s.path, channel: m.channel } }, s.duration)
        snippets.push(take)
        let job = sep && !separationDone(sep) ? sep : null
        // Stops asking at the first refusal (the hourly or running-job limit); the rest can be asked for from the take's menu.
        if (!job && canAsk) job = await requestSeparation({ path: s.path, channel: m.channel, song: songId }).catch(() => { canAsk = false; return null })
        if (job && job.status !== 'failed') pending.push({ id: job.id, takeId: take.id, takeName: name })
      }
      if (ac.signal.aborted) return
      const project = newRemasterProject({ id: m.song.id, name: m.song.name }, beat, snippets, pending)
      saveProject(project)
      setOpened({ project, session: blankSession() })
    } catch (err) {
      if (!ac.signal.aborted) setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (abortRef.current === ac) setOpening(null)
    }
  }, [])

  const openedRef = useRef(opened)
  openedRef.current = opened
  const handle = useCallback((req: StudioRequest | null) => {
    if (!req) return
    if (req.kind === 'project') {
      const p = loadProjects().find((x) => x.id === req.id)
      if (!p || openedRef.current?.project.id === p.id) return
      setOpened(null)
      void open(p.zipPath, p)
      return
    }
    setOpened(null)
    if (req.kind === 'session') void open(req.zipPath)
    else if (req.kind === 'new') {
      const setup = req.template ? setupNamed(req.template) : null, blank = newBlankProject(), p = setup ? startFrom(blank, setup) : blank
      void open('', req.name ? { ...p, name: req.name } : p)
    } else void openRemaster(req.songId, req.songName)
  }, [open, openRemaster])

  // A project saved on the account: kept on this device too, then opened like any other.
  const openCloud = useCallback(async (id: string) => {
    setError(null)
    try {
      const rec = await getStudioProject<SmProject>(id)
      const data = rec.data
      if (!data || data.v !== 1 || !Array.isArray(data.tracks)) throw new Error("That project can't be opened in this version of Studio")
      const local = loadProjects().find((p) => p.cloudId === id || p.id === data.id)
      // The copy here wins when it was changed after the one on the account.
      const project: SmProject = local && local.updatedAt > Date.parse(rec.updated_at) ? local : { ...data, name: rec.name, cloudId: id }
      void open(project.zipPath, project)
    } catch (err) {
      setError(errorMessage(err, "Couldn't open that project"))
    }
  }, [open])

  // A session or remaster handed over by the song menu / terminal, or a /studio?zip=<path> link.
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('zip')
    if (fromUrl) window.history.replaceState(window.history.state, '', '/studio')
    const first = takePendingStudioRequest() ?? (fromUrl ? { kind: 'session' as const, zipPath: fromUrl } : null)
    handle(first)
    const off = onOpenSessionRequest(() => handle(takePendingStudioRequest()))
    return () => { off(); abortRef.current?.abort() }
  }, [handle])

  if (isMobile) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-2 p-8 text-center">
        <Layers size={36} className="text-text-muted" />
        <div className="text-text-primary font-semibold">Studio is desktop-only</div>
        <div className="text-text-muted text-sm max-w-xs">Open the site on a computer (or the desktop app) to arrange studio sessions.</div>
      </div>
    )
  }

  if (opened) {
    return <SessionEditor key={opened.project.id} initial={opened.project} session={opened.session} startFiles={opened.files} onClose={() => setOpened(null)} onOpenCopy={(project) => setOpened({ project, session: opened.session })} />
  }

  return (
    <SessionBrowser
      opening={opening} error={error} gone={gone}
      onOpenZip={(p) => void open(p)} onOpenProject={(p) => void open(p.zipPath, p)} onNewProject={(files, setup) => void open('', setup ? startFrom(newBlankProject(), setup) : newBlankProject(), files)}
      onOpenCloud={(id) => void openCloud(id)} onRemaster={(s) => void openRemaster(s.id, s.name)}
    />
  )
}

// ─── Editor ──────────────────────────────────────────────────────────────────

interface DragState {
  mode: DragMode
  clipId: string
  trackIdx: number
  startX: number
  startY: number
  orig: SmClip
  /** Every clip a 'move' drags: the whole selection when the grabbed clip is part of it. */
  group: { orig: SmClip; trackIdx: number }[]
  /** Plain click on a clip inside a multi-selection: narrows to it on release if nothing was dragged. */
  collapseTo?: string
  snapshot: SmProject
  moved: boolean
  /** The last applied result, so pointer moves that snap to the same spot don't re-render. */
  last?: string
  /** Where the timeline was scrolled to when the drag began. */
  scroll0: number
}

/** Copied clips; kept across projects while the app is open. */
let heldClips: ClipCopy | null = null

function findClip(p: SmProject, clipId: string): { track: SmTrack; trackIdx: number; clip: SmClip } | null {
  for (let i = 0; i < p.tracks.length; i++) {
    const clip = p.tracks[i].clips.find((c) => c.id === clipId)
    if (clip) return { track: p.tracks[i], trackIdx: i, clip }
  }
  return null
}

function mapClip(p: SmProject, clipId: string, fn: (c: SmClip) => SmClip): SmProject {
  return { ...p, tracks: p.tracks.map((t) => (t.clips.some((c) => c.id === clipId) ? { ...t, clips: t.clips.map((c) => (c.id === clipId ? fn(c) : c)) } : t)) }
}

function SessionEditor({ initial, session: zipSession, startFiles, onClose, onOpenCopy }: { initial: SmProject; session: ScannedSession; startFiles?: File[]; onClose: () => void; onOpenCopy: (p: SmProject) => void }): JSX.Element {
  // Projects saved before references existed get the default one.
  const [project, setProject] = useState<SmProject>(() => {
    if (initial.reference !== undefined) return initial
    const ref = defaultReference(zipSession)
    return { ...initial, reference: ref ? { takeId: ref.id, offset: 0 } : null }
  })
  const projectRef = useRef(project)
  projectRef.current = project
  const undoRef = useRef<Step[]>([])
  const redoRef = useRef<Step[]>([])
  const [, bumpHistory] = useState(0)
  const [historyAt, setHistoryAt] = useState<HTMLElement | null>(null)
  const openedRef = useRef(Date.now()), keptRef = useRef(Date.now()), fullRef = useRef(false)
  // The zip's takes plus any files the user imported and any audio from the server, under their own names.
  const imports = project.imports
  const remotes = project.remotes
  const scanned = useMemo<ScannedSession>(
    () => (imports?.length || remotes?.length ? { ...zipSession, takes: [...zipSession.takes, ...importedTakes(imports), ...remoteTakes(remotes)] } : zipSession),
    [zipSession, imports, remotes],
  )
  // The session as the editor sees it: takes carry any names the user gave them.
  const takeNames = project.takeNames
  const session = useMemo<ScannedSession>(
    () => (takeNames && Object.keys(takeNames).length ? { ...scanned, takes: scanned.takes.map((t) => (takeNames[t.id] ? { ...t, name: takeNames[t.id] } : t)) } : scanned),
    [scanned, takeNames],
  )

  const [pps, setPps] = useState(40)
  const ppsRef = useRef(pps)
  ppsRef.current = pps
  const [grid, setGrid] = useState<GridDiv>(session.bpm ? 'beat' : 'off')
  const [follow, setFollow] = useState(true)
  // Clip ids; the last is the "primary" one the inspector, comping and alternates act on.
  const [selection, setSelection] = useState<string[]>([])
  const selectionRef = useRef(selection)
  selectionRef.current = selection
  const selected = selection.length ? selection[selection.length - 1] : null
  const setSelected = useCallback((id: string | null) => setSelection(id ? [id] : []), [])
  const selectedSet = useMemo(() => new Set(selection), [selection])
  // Track ids, in click order; the last one anchors shift-click ranges.
  const [trackSel, setTrackSel] = useState<string[]>([])
  const trackSelRef = useRef(trackSel)
  trackSelRef.current = trackSel
  const trackSelSet = useMemo(() => new Set(trackSel), [trackSel])
  // Clips and tracks don't stay selected at the same time.
  useEffect(() => { if (selection.length) setTrackSel((cur) => (cur.length ? [] : cur)) }, [selection])
  const marqueeRef = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState(false)
  const [loaded, setLoaded] = useState<Map<string, LoadedTake>>(() => new Map())
  const [failed, setFailed] = useState<Set<string>>(() => new Set())
  const [previewing, setPreviewing] = useState<string | null>(null)
  const previewingRef = useRef(previewing)
  previewingRef.current = previewing
  const [previewPaused, setPreviewPaused] = useState(false)
  const [previewLoop, setPreviewLoop] = useState(false)
  const [previewVolume, setPreviewVolume] = useState(1)
  // Right-click menu for a take in the bin, or for a clip of it on the timeline.
  const [takeMenu, setTakeMenu] = useState<{ takeId: string; clipId?: string; x: number; y: number } | null>(null)
  // Which take's name is being edited, and where - the bin row or the clip inspector.
  const [renaming, setRenaming] = useState<{ takeId: string; where: 'bin' | 'inspector' } | null>(null)
  // Tracks being dragged to a new position, and the gap (0..tracks.length) they'd land in.
  // Tracks being dragged, and the gap between timeline rows (0..rows.length) they'd land in.
  const [trackDrag, setTrackDrag] = useState<{ ids: string[]; insertAt: number } | null>(null)
  // Take folders folded down to their comp lane (view state only), and a folder's right-click menu.
  const [closedFolders, setClosedFolders] = useState<Set<string>>(() => new Set())
  const [folderMenu, setFolderMenu] = useState<{ folderId: string; x: number; y: number } | null>(null)
  // Categories folded shut in the bin (view state only), the one whose name is being edited, and its right-click menu.
  const [closedCats, setClosedCats] = useState<Set<string>>(() => new Set())
  const [renamingCat, setRenamingCat] = useState<string | null>(null)
  const [catMenu, setCatMenu] = useState<{ catId: string; x: number; y: number } | null>(null)
  const [catDropTarget, setCatDropTarget] = useState<string | null>(null)
  // A drag that ends anywhere (dropped on the timeline, cancelled) clears the highlight.
  useEffect(() => {
    const clear = (): void => setCatDropTarget(null)
    window.addEventListener('dragend', clear)
    return () => window.removeEventListener('dragend', clear)
  }, [])
  const [trackMenu, setTrackMenu] = useState<{ trackId: string; x: number; y: number } | null>(null)
  const editBinName = useCallback((takeId: string | null) => setRenaming(takeId ? { takeId, where: 'bin' } : null), [])
  // Takes selected in the bin, in click order; the last anchors shift-click ranges.
  const [binSel, setBinSel] = useState<string[]>([])
  const binSelRef = useRef(binSel)
  binSelRef.current = binSel
  const binSelSet = useMemo(() => new Set(binSel), [binSel])
  const binListRef = useRef<HTMLDivElement>(null)
  /** Visible bin order, for shift-click ranges and Ctrl+A. */
  const binOrderRef = useRef<string[]>([])
  const placeFromBinRef = useRef<(t: Take) => void>(() => {})
  const [exporting, setExporting] = useState<string | null>(null)
  const [projMenu, setProjMenu] = useState(false)
  const projMenuRef = useRef<HTMLDivElement>(null)
  const [mixFromOpen, setMixFromOpen] = useState(false)
  const [namingTemplate, setNamingTemplate] = useState(false)
  const keepTemplate = (name: string): void => {
    const there = savedTemplates().some((t) => t.name === name)
    if (!saveTemplate(name, projectRef.current)) { showAppToast('There’s no room left on this device for it'); return }
    showAppToast(there ? `Template “${name}” replaced` : `Saved. “${name}” is under New project now`, { tone: 'info' })
  }
  useEffect(() => {
    if (!projMenu) return
    const onDown = (e: PointerEvent): void => { if (!projMenuRef.current?.contains(e.target as Node)) { setProjMenu(false); setNamingTemplate(false) } }
    window.addEventListener('pointerdown', onDown)
    return () => window.removeEventListener('pointerdown', onDown)
  }, [projMenu])
  const [binQuery, setBinQuery] = useState('')
  // The order and groups are remembered; what's left out starts over with each project.
  const [binView, setBinViewState] = useState<TakeView>(() => { try { return { ...PLAIN_VIEW, ...JSON.parse(localStorage.getItem('sm-bin-view') ?? '{}') } } catch { return PLAIN_VIEW } })
  const setBinView = useCallback((v: TakeView) => { setBinViewState(v); try { localStorage.setItem('sm-bin-view', JSON.stringify({ sort: v.sort, group: v.group })) } catch { /* storage off */ } }, [])
  const heard = useTakeFacts(session, loaded)
  // The bin shows the session's takes, or a file explorer for pulling in audio from this device.
  const [binTab, setBinTabState] = useState<'takes' | 'files'>(() => (localStorage.getItem('sm-bin-tab') === 'files' ? 'files' : 'takes'))
  const setBinTab = (t: 'takes' | 'files'): void => { setBinTabState(t); try { localStorage.setItem('sm-bin-tab', t) } catch { /* storage off */ } }
  const [showBounces, setShowBounces] = useState(false)
  const [ab, setAb] = useState<AB>('mix')

  // The engineer's own Pro Tools files in the zip, if it has any.
  const hasPtx = useMemo(() => engineerFiles(zipSession.zip.entries).length > 0, [zipSession])
  const [ptxOpen, setPtxOpen] = useState(false)

  const engineRef = useRef<SessionEngine>()
  if (!engineRef.current) engineRef.current = new SessionEngine()
  const engine = engineRef.current
  const closePreview = useCallback(() => { engine.stopPreview(); setPreviewing(null); setPreviewPaused(false) }, [engine])
  const scrollRef = useRef<HTMLDivElement>(null)
  const rowsRef = useRef<HTMLDivElement>(null)
  const shownRef = useRef<Shown>()
  const shown = shownRef.current ??= new Shown(pps)
  const dragRef = useRef<DragState | null>(null)

  const takesById = useMemo(() => new Map(session.takes.map((t) => [t.id, t])), [session])
  const rows = useMemo(() => timelineRows(project, closedFolders), [project, closedFolders])
  const rowsLayoutRef = useRef(rows)
  rowsLayoutRef.current = rows
  const [laneH, setLaneH] = useState(() => clamp(Number(localStorage.getItem('sm-lane-h')) || LANE_SIZES[1], 40, 200))
  useEffect(() => { try { localStorage.setItem('sm-lane-h', String(laneH)) } catch { /* storage off */ } }, [laneH])
  /** Where each row starts, and one more for the end; a track's row holds its automation too. */
  const rowTops = useMemo(() => {
    const tops = [0]
    for (const r of rows) tops.push(tops[tops.length - 1] + laneH + (r.kind === 'track' ? (project.tracks[r.trackIdx].auto?.filter((a) => a.open).length ?? 0) * AUTO_H : 0))
    return tops
  }, [rows, project.tracks, laneH])
  const rowTopsRef = useRef(rowTops)
  rowTopsRef.current = rowTops
  const importedKeys = useMemo(() => new Set((project.imports ?? []).map((t) => `${t.name}|${t.size}`)), [project.imports])
  const scannedNames = useMemo(() => new Map(scanned.takes.map((t) => [t.id, t.name])), [scanned])
  const loadedRef = useRef(loaded)
  loadedRef.current = loaded
  const bufferFor = useCallback((takeId: string) => loadedRef.current.get(takeId)?.buffer, [])

  // ── History ──
  const nameOfTake = useStableCallback((id: string) => takesById.get(id)?.name)
  const pushUndo = (prev: SmProject, next: SmProject, what?: string): void => {
    undoRef.current.push({ p: prev, what: what ?? describeChange(prev, next, nameOfTake), at: Date.now() })
    if (undoRef.current.length > 200) undoRef.current.shift()
    redoRef.current = []
  }
  // Live edits (typing, slider drags) apply as they happen; a burst of them
  // becomes one undo step, closed once input pauses or anything else touches history.
  const liveRef = useRef<{ start: SmProject; latest: SmProject; what?: string; timer: ReturnType<typeof setTimeout> } | null>(null)
  const settleLive = useCallback(() => {
    const live = liveRef.current
    if (!live) return
    liveRef.current = null
    clearTimeout(live.timer)
    if (live.latest !== live.start) { pushUndo(live.start, live.latest, live.what); bumpHistory((n) => n + 1) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const setLive = useCallback((next: SmProject, what?: string) => {
    // Moving another control starts a step of its own.
    if (liveRef.current && what !== liveRef.current.what) settleLive()
    const live = liveRef.current
    if (live) clearTimeout(live.timer)
    liveRef.current = { start: live?.start ?? projectRef.current, latest: next, what, timer: setTimeout(settleLive, 800) }
    projectRef.current = next
    setProject(next)
  }, [settleLive])
  useEffect(() => () => { if (liveRef.current) clearTimeout(liveRef.current.timer) }, [])
  const commit = useCallback((next: SmProject, prev?: SmProject, what?: string) => {
    settleLive()
    const before = prev ?? projectRef.current
    // Take folders' lanes stay together whatever moved them.
    next = normalizeFolders(next)
    if (next === before) return
    pushUndo(before, next, what)
    projectRef.current = next
    setProject(next)
    bumpHistory((n) => n + 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settleLive])
  /** Goes back (negative) or forward by so many steps. */
  const travel = useCallback((by: number) => {
    settleLive()
    const from = by < 0 ? undoRef.current : redoRef.current, to = by < 0 ? redoRef.current : undoRef.current
    let p = projectRef.current
    for (let i = 0; i < Math.abs(by); i++) {
      const step = from.pop()
      if (!step) break
      to.push({ ...step, p })
      p = step.p
    }
    if (p === projectRef.current) return
    projectRef.current = p
    setProject(p)
    bumpHistory((n) => n + 1)
  }, [settleLive])
  const closeHistory = useCallback(() => setHistoryAt(null), [])
  const undo = useCallback(() => travel(-1), [travel])
  const redo = useCallback(() => travel(1), [travel])

  // ── Autosave ──
  const savedRef = useRef(project)
  useEffect(() => {
    const t = setTimeout(() => {
      if (project === savedRef.current) return
      savedRef.current = project
      const saved = saveProject({ ...project, updatedAt: Date.now() })
      if (!saved && !fullRef.current) showAppToast('No room left on this device to save this project. Save it as a file from the Project menu.', { tone: 'error' })
      fullRef.current = !saved
      if (!saved || Date.now() - keptRef.current > VERSION_EVERY) { keptRef.current = Date.now(); keepVersion(project).catch(() => { /* storage off */ }) }
    }, 400)
    return () => clearTimeout(t)
  }, [project])
  // An edit made just before the editor goes away: another session opened over it, the window closed.
  useEffect(() => {
    const flush = (): void => {
      const p = projectRef.current
      if (p === savedRef.current) return
      savedRef.current = p
      saveProject({ ...p, updatedAt: Date.now() })
    }
    window.addEventListener('pagehide', flush)
    return () => { window.removeEventListener('pagehide', flush); flush() }
  }, [])
  // One as it was when it was opened, and one as it was left.
  useEffect(() => {
    const keep = (): void => { keepVersion(projectRef.current).catch(() => { /* storage off */ }) }
    keep()
    return keep
  }, [])

  // ── Load every take that's on the timeline ──
  const usedTakeIds = useMemo(() => [...new Set(project.tracks.flatMap((t) => t.clips.map((c) => c.takeId)))], [project.tracks])
  const ensureLoaded = useCallback((take: Take): Promise<LoadedTake> => {
    const p = loadTake(session, take)
    p.then((lt) => setLoaded((m) => (m.get(take.id) === lt ? m : new Map(m).set(take.id, lt))))
      .catch(() => setFailed((s) => new Set(s).add(take.id)))
    return p
  }, [session])
  /** Has another go at takes that didn't load. */
  const reload = useStableCallback((ids: string[]) => {
    setFailed((s) => new Set([...s].filter((id) => !ids.includes(id))))
    for (const id of ids) { const take = takesById.get(id); if (take) void ensureLoaded(take).catch(() => {}) }
  })
  useEffect(() => {
    for (const id of usedTakeIds) {
      const take = takesById.get(id)
      if (take && !loadedRef.current.has(id)) void ensureLoaded(take).catch(() => {})
    }
  }, [usedTakeIds, takesById, ensureLoaded])

  // ── Transport ──
  const playOpts = useCallback((): { loop: LoopRange | null; reference: { buffer: AudioBuffer; offset: number } | null } => {
    const p = projectRef.current
    const refBuf = p.reference ? loadedRef.current.get(p.reference.takeId)?.buffer : undefined
    return {
      loop: p.loop?.on ? { start: p.loop.start, end: p.loop.end } : null,
      reference: refBuf && p.reference ? { buffer: refBuf, offset: p.reference.offset } : null,
    }
  }, [])
  const play = useCallback(() => {
    const s = useStore.getState()
    if (s.isPlaying) s.setIsPlaying(false)
    engine.stopPreview()
    setPreviewing(null)
    // Played to the end: it starts over.
    const p = projectRef.current, at = engine.position()
    engine.play(p, !p.loop?.on && at >= projectEnd(p) - 0.02 ? 0 : at, bufferFor, playOpts())
    setPlaying(true)
  }, [engine, bufferFor, playOpts])
  const pause = useCallback(() => { engine.pause(); setPlaying(false) }, [engine])
  const toggle = useCallback(() => (engine.playing ? pause() : play()), [engine, play, pause])
  const seek = useCallback((t: number) => {
    const to = Math.max(0, t)
    if (engine.playing) engine.play(projectRef.current, to, bufferFor, playOpts())
    else engine.seek(to)
  }, [engine, bufferFor, playOpts])
  const playFrom = useStableCallback((t: number) => { seek(t); if (!engine.playing) play() })
  /** Double-clicking a clip shows everything about it. */
  const openClip = useCallback((id: string) => { setSelection((cur) => (cur.includes(id) ? cur : [id])); setDock('clip') }, [])
  // Dragging the playhead: playback holds while it moves and resumes from where it's dropped.
  const scrubResume = useRef(false)
  const scrub = useCallback((t: number, phase: 'start' | 'move' | 'end') => {
    if (phase === 'start') {
      scrubResume.current = engine.playing
      if (engine.playing) engine.pause()
    }
    engine.seek(t)
    if (phase === 'end' && scrubResume.current) {
      scrubResume.current = false
      engine.play(projectRef.current, t, bufferFor, playOpts())
    }
  }, [engine, bufferFor, playOpts])

  // Edits while playing: re-schedule clips from where we are. Mix changes go live without a restart.
  // Bumps only when clips, the loop or the reference change - not on mix moves (gain/mute keep each track's clips array).
  const clipsSig = useRef<{ ids: string[]; arrs: SmClip[][]; loop: unknown; ref: unknown; ver: number }>({ ids: [], arrs: [], loop: null, ref: null, ver: 0 })
  const clipsKey = useMemo(() => {
    const r = clipsSig.current
    const ids = project.tracks.map((t) => t.id)
    const arrs = project.tracks.map((t) => t.clips)
    const loopKey = project.loop ? `${project.loop.start}|${project.loop.end}|${project.loop.on}` : null
    const refKey = project.reference ? `${project.reference.takeId}|${project.reference.offset}` : null
    if (!sameIds(ids, r.ids) || arrs.length !== r.arrs.length || arrs.some((a, i) => a !== r.arrs[i]) || loopKey !== r.loop || refKey !== r.ref) {
      clipsSig.current = { ids, arrs, loop: loopKey, ref: refKey, ver: r.ver + 1 }
    }
    return clipsSig.current.ver
  }, [project.tracks, project.loop, project.reference])
  const loadedKey = loaded.size
  // A clip's time-stretch finishing: it can be heard now.
  const stretchKey = useSyncExternalStore(subscribeStretches, stretchVersion)
  // A clip drag re-schedules once on drop, not on every step: rebuilding the whole arrangement
  // per pointer move stutters playback, even when the clip being moved isn't playing.
  const dragRestart = useRef(false)
  const [dropKey, bumpDrop] = useState(0)
  useEffect(() => {
    if (!engine.playing) return
    if (dragRef.current?.moved) { dragRestart.current = true; return }
    dragRestart.current = false
    engine.play(projectRef.current, engine.position(), bufferFor, playOpts())
  }, [clipsKey, loadedKey, stretchKey, dropKey, engine, bufferFor, playOpts])
  useEffect(() => { engine.applyMix(project) }, [project, engine])
  useEffect(() => {
    engine.onError = (message) => { setPlaying(false); showAppToast(`Playback stopped: ${message}`) }
    return () => { engine.onError = null }
  }, [engine])

  useEffect(() => () => engine.dispose(), [engine])
  // The app's own player starting should stop us, not play on top.
  useEffect(() => useStore.subscribe((s, prev) => {
    if (s.isPlaying && !prev.isPlaying && engine.playing) { engine.pause(); setPlaying(false) }
    if (s.isPlaying && !prev.isPlaying && engine.previewPlaying) { engine.pausePreview(); setPreviewPaused(true) }
  }), [engine])

  // Stop at the end of the arrangement.
  useEffect(() => {
    if (!playing) return
    const id = setInterval(() => {
      const p = projectRef.current
      if (!p.loop?.on && engine.position() > projectEnd(p) + 0.5) { engine.pause(); engine.seek(0); setPlaying(false) }
    }, 250)
    return () => clearInterval(id)
  }, [playing, engine])

  // ── Grid ──
  const beatLen = project.bpm ? 60 / project.bpm : 0
  const perBar = project.beatsPerBar ?? 4
  const snapStep = beatLen * gridBeats(grid, perBar)
  const snapAbs = useCallback((t: number, alt: boolean): number => {
    if (!snapStep || alt) return t
    const g = projectRef.current.gridOffset
    return g + Math.round((t - g) / snapStep) * snapStep
  }, [snapStep])

  // ── Reference A/B ──
  const refTake = project.reference ? takesById.get(project.reference.takeId) : undefined
  const refLoading = !!refTake && ab === 'ref' && !loaded.has(refTake.id) && !failed.has(refTake.id)
  useEffect(() => {
    if (ab === 'ref' && refTake && !loadedRef.current.has(refTake.id)) void ensureLoaded(refTake).catch(() => {})
  }, [ab, refTake, ensureLoaded])
  const toggleAB = useCallback(() => {
    if (!projectRef.current.reference) return
    setAb((cur) => {
      const next: AB = cur === 'mix' ? 'ref' : 'mix'
      engine.setAB(next)
      return next
    })
  }, [engine])
  const setReference = useCallback((takeId: string | null) => {
    const p = projectRef.current
    commit({ ...p, reference: takeId ? { takeId, offset: p.reference?.takeId === takeId ? p.reference.offset : 0 } : null })
    if (!takeId) { setAb('mix'); engine.setAB('mix') }
  }, [commit, engine])
  const [aligning, setAligning] = useState(false)
  const [alignNote, setAlignNote] = useState<string | null>(null)
  useEffect(() => setAlignNote(null), [project.reference?.takeId])
  const lineUpReference = useStableCallback(async (): Promise<void> => {
    const p = projectRef.current
    const take = p.reference ? takesById.get(p.reference.takeId) : undefined
    if (!take || aligning) return
    setAligning(true)
    setAlignNote(null)
    try {
      const buffers = await loadTimelineTakes(p, true)
      const ref = await ensureLoaded(take)
      const res = await alignReference(p, (id) => buffers.get(id), ref.buffer)
      if (!res) { setAlignNote('Put the beat or some takes on the timeline first'); return }
      const cur = projectRef.current
      if (cur.reference?.takeId !== take.id) return
      commit({ ...cur, reference: { ...cur.reference, offset: res.offset } })
      if (!res.confident) setAlignNote('No clear match - A/B it to check')
    } catch (err) {
      setAlignNote(err instanceof Error ? err.message : String(err))
    } finally {
      setAligning(false)
    }
  })

  // ── Grid ──
  // The beat lane's first clip: tempo comes from its audio, bar 1 is placed through it on the timeline.
  const beatClipOf = (p: SmProject): SmClip | undefined => p.tracks.filter(isBeatTrack).flatMap((t) => t.clips).sort((a, b) => a.start - b.start)[0]
  const hasBeatClip = !!beatClipOf(project)
  const [detecting, setDetecting] = useState(false)
  const detectingRef = useRef(false)
  const detectGrid = useStableCallback(async (quiet = false): Promise<void> => {
    const clip = beatClipOf(projectRef.current)
    const take = clip && takesById.get(clip.takeId)
    if (!clip || !take || detectingRef.current) return
    detectingRef.current = true
    setDetecting(true)
    try {
      const g = await detectTempo((await ensureLoaded(take)).buffer)
      if (!g) { if (!quiet) showAppToast('Couldn’t find a steady tempo in the beat'); return }
      commit({ ...projectRef.current, bpm: g.bpm * clipSpeed(clip), gridOffset: clip.start + (g.bar1 - clip.offset) / clipSpeed(clip) })
      setGrid((v) => (v === 'off' ? 'beat' : v))
    } catch (err) {
      if (!quiet) showAppToast(errorMessage(err, 'The tempo couldn’t be worked out'))
    } finally {
      detectingRef.current = false
      setDetecting(false)
    }
  })
  /** The song's key, from the beat or else from whatever plays. */
  const hearKey = useStableCallback(async (): Promise<void> => {
    const p = projectRef.current, beats = p.tracks.filter((t) => isBeatTrack(t) && t.clips.length), from = beats.length ? beats : p.tracks.filter((t) => t.clips.length)
    try {
      if (!from.length) { showAppToast('Put the beat on the timeline first', { tone: 'info' }); return }
      const only = { ...p, tracks: from.map((t) => ({ ...t, muted: false, solo: false, sends: undefined, rack: undefined })), buses: [], masterRack: [], masterAuto: [] }, buffers = await loadTimelineTakes(only, true)
      const b = await renderProject(only, (id) => buffers.get(id), { sampleRate: 44100, tail: false, to: Math.min(projectEnd(only), 120) }), k = findKey({ sr: b.sampleRate, ch: [b.getChannelData(0), b.getChannelData(1)] })
      if (!k) { showAppToast('No notes to hear in it', { tone: 'info' }); return }
      commit(setKey(projectRef.current, { root: k.root, scale: k.minor ? 0 : 1 }), undefined, 'Set the key')
      showAppToast(`${NOTE_NAMES[k.root]} ${k.minor ? 'minor' : 'major'}${k.sure < 0.25 ? ', but it’s a close call' : ''}`, { tone: 'info' })
    } catch (err) { showAppToast(errorMessage(err, 'The key couldn’t be worked out')) }
  })
  // No tempo in the file name: work it out from the beat when the project opens.
  useEffect(() => { if (projectRef.current.bpm == null) void detectGrid(true) }, [detectGrid])
  const setBar1AtPlayhead = useCallback(() => commit({ ...projectRef.current, gridOffset: engine.position() }), [commit, engine])

  // ── Loop ──
  const setLoop = useCallback((range: LoopRange | null, on = true) => {
    const p = projectRef.current
    commit({ ...p, loop: range && range.end - range.start > 0.05 ? { ...range, on } : null })
  }, [commit])
  const toggleLoop = useCallback(() => {
    const p = projectRef.current
    if (p.loop) { commit({ ...p, loop: { ...p.loop, on: !p.loop.on } }); return }
    // Nothing set yet: loop the selected clip, else four bars (or 8 s) from the playhead.
    const picked = selectionRef.current.map((id) => findClip(p, id)).filter((f): f is NonNullable<typeof f> => !!f)
    if (picked.length) {
      setLoop({ start: Math.min(...picked.map((f) => f.clip.start)), end: Math.max(...picked.map((f) => f.clip.start + f.clip.length)) })
      return
    }
    const bar = p.bpm ? (60 / p.bpm) * 4 : 0
    const at = engine.position()
    const start = bar ? p.gridOffset + Math.floor((at - p.gridOffset) / bar) * bar : at
    setLoop({ start: Math.max(0, start), end: Math.max(0, start) + (bar ? bar * 4 : 8) })
  }, [commit, setLoop, engine])

  // ── Comping ──
  const compClip = useCallback((clipId: string) => commit(compTo(projectRef.current, clipId)), [commit])
  const cycleAlternate = useCallback((dir: 1 | -1) => {
    if (!selected) return
    const alts = alternatesOf(projectRef.current, selected)
    if (alts.length < 2) return
    const i = alts.findIndex((c) => c.id === selected)
    const next = alts[(i + dir + alts.length) % alts.length]
    commit(compTo(projectRef.current, next.id))
    setSelected(next.id)
  }, [selected, commit])
  const toggleClipMute = useCallback((ids: string[]) => {
    const p = projectRef.current
    const set = new Set(ids)
    const clips = p.tracks.flatMap((t) => t.clips).filter((c) => set.has(c.id))
    const muted = clips.some((c) => !c.muted)
    commit({ ...p, tracks: p.tracks.map((t) => (t.clips.some((c) => set.has(c.id)) ? { ...t, clips: t.clips.map((c) => (set.has(c.id) ? { ...c, muted } : c)) } : t)) })
  }, [commit])
  /** Flips each clip to play backwards over the same stretch (or forwards again). */
  const reverseClips = useCallback((ids: string[]) => {
    const p = projectRef.current
    const set = new Set(ids)
    const flip = (c: SmClip): SmClip => {
      const len = loadedRef.current.get(c.takeId)?.buffer.duration ?? takesById.get(c.takeId)?.duration
      return len ? reverseClip(c, len) : c
    }
    commit({ ...p, tracks: p.tracks.map((t) => (t.clips.some((c) => set.has(c.id)) ? { ...t, clips: t.clips.map((c) => (set.has(c.id) ? flip(c) : c)) } : t)) })
  }, [commit, takesById])
  /** Sets speed / pitch on each clip - `patch` can depend on the clip, for relative moves. */
  const retimeClips = useCallback((ids: string[], patch: RetimePatch | ((c: SmClip) => RetimePatch)) => {
    let next = projectRef.current
    for (const id of ids) next = mapClip(next, id, (c) => retimeClip(c, typeof patch === 'function' ? patch(c) : patch))
    commit(next)
  }, [commit])

  // ── Clip operations ──
  type Placement = { take: Take; trackIdx: number | null; at: number | null }
  // Places several takes in one commit (one undo step). trackIdx null = first free vocal lane, past the end = a new lane.
  const placeTakes = useCallback((items: Placement[], alt = false) => {
    if (!items.length) return
    const go = (durations: number[]): void => {
      let p = projectRef.current
      const ids: string[] = []
      items.forEach((it, i) => {
        const r = withPlacedTake(p, it.take, durations[i], it.trackIdx, it.at, alt)
        p = r.project
        ids.push(r.clipId)
      })
      commit(p)
      setSelection(ids)
    }
    const known = items.map((it) => it.take.duration)
    if (known.every((d): d is number => !!d)) go(known)
    else void Promise.all(items.map((it) => (it.take.duration ? it.take.duration : ensureLoaded(it.take).then((lt) => lt.buffer.duration)))).then(go).catch(() => {})
  }, [commit, ensureLoaded, beatLen, snapAbs, engine])
  const placeTake = useCallback((take: Take, trackIdx: number | null, at: number | null, alt = false) => placeTakes([{ take, trackIdx, at }], alt), [placeTakes])

  function withPlacedTake(p: SmProject, take: Take, duration: number, trackIdx: number | null, at: number | null, alt: boolean): { project: SmProject; clipId: string } {
    let start: number
    if (at == null) start = take.position ?? engine.position()
    else if (take.position != null && beatLen && !alt) {
      // Keep the take's original groove: move it by whole beats from where it was recorded.
      start = take.position + Math.round((at - take.position) / beatLen) * beatLen
    } else start = snapAbs(at, alt)
    start = Math.max(0, start)
    const clip: SmClip = { id: uid(), takeId: take.id, start, offset: 0, length: duration, gain: 1, fadeIn: 0, fadeOut: 0 }
    const free = (t: SmTrack): boolean => t.clips.every((c) => c.start >= start + duration - 1e-3 || c.start + c.length <= start + 1e-3)
    let idx = trackIdx
    if (idx == null || idx >= p.tracks.length) {
      // Takes go in the take folder's lanes when there is one; the reference anywhere free.
      const home = take.kind === 'bounce' ? undefined : lastFolder(p.tracks)
      idx = trackIdx == null ? p.tracks.findIndex((t) => !isBeatTrack(t) && (!home || t.folder === home) && free(t)) : -1
    }
    const tracks = [...p.tracks]
    if (idx < 0 || idx >= tracks.length) {
      // A lane made because nothing had room joins the take folder; one asked for (dropped below the last lane) doesn't.
      const folder = trackIdx == null && take.kind !== 'bounce' ? lastFolder(tracks) : undefined
      tracks.push({ id: uid(), name: take.kind === 'bounce' ? 'Reference' : `Vocals ${tracks.length}`, gain: 1, muted: false, solo: false, clips: [], ...(folder ? { folder } : {}) })
      idx = tracks.length - 1
    }
    tracks[idx] = { ...tracks[idx], clips: [...tracks[idx].clips, clip] }
    return { project: { ...p, tracks }, clipId: clip.id }
  }

  const deleteClips = useCallback((ids: string[]) => {
    const p = projectRef.current
    const set = new Set(ids)
    commit({ ...p, tracks: p.tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => !set.has(c.id)) })) })
    setSelection([])
  }, [commit])

  /** Splits every given clip the cut point falls inside; the right-hand halves (and any untouched clips) stay selected. */
  const splitClips = useCallback((ids: string[], at: number) => {
    const p = projectRef.current
    const set = new Set(ids)
    const picked: string[] = []
    let changed = false
    const tracks = p.tracks.map((t) => ({
      ...t,
      clips: t.clips.flatMap((clip) => {
        if (!set.has(clip.id)) return [clip]
        if (at <= clip.start + 0.02 || at >= clip.start + clip.length - 0.02) { picked.push(clip.id); return [clip] }
        const left: SmClip = { ...clip, length: at - clip.start, fadeOut: 0 }
        const right: SmClip = { ...clip, id: uid(), start: at, offset: takeTime(clip, at), length: clip.start + clip.length - at, fadeIn: 0 }
        changed = true
        picked.push(right.id)
        return [left, right]
      }),
    }))
    if (!changed) return
    commit({ ...p, tracks })
    setSelection(picked)
  }, [commit])

  const carryRef = useRef(true)
  /** Arrow keys: shifts the clips `dt` seconds (not before 0) and `dLane` lanes (only if they all fit). Held keys make one undo step. */
  const moveClips = useCallback((ids: string[], dt: number, dLane: number) => {
    const p = projectRef.current
    const set = new Set(ids)
    const at = p.tracks.flatMap((t, i) => t.clips.filter((c) => set.has(c.id)).map((c) => ({ c, i })))
    if (!at.length) return
    const shift = Math.max(dt, -Math.min(...at.map((g) => g.c.start)))
    const lanes = Math.min(...at.map((g) => g.i)) + dLane >= 0 && Math.max(...at.map((g) => g.i)) + dLane < p.tracks.length ? dLane : 0
    if (!shift && !lanes) return
    const moved = {
      ...p,
      tracks: p.tracks.map((t, i) => {
        const incoming = at.filter((g) => g.i + lanes === i).map((g): SmClip => ({ ...g.c, start: g.c.start + shift }))
        const without = t.clips.filter((c) => !set.has(c.id))
        return incoming.length || without.length !== t.clips.length ? { ...t, clips: [...without, ...incoming] } : t
      }),
    }
    setLive(carryRef.current ? carryAuto(p, moved) : moved, `Move ${at.length > 1 ? `${at.length} clips` : 'a clip'}`)
  }, [setLive])

  // ── More for clips: join, crossfade, group, silence, levels, copy and paste ──
  const lengthOfTake = (id: string): number => takesById.get(id)?.duration ?? loadedRef.current.get(id)?.buffer.duration ?? 0
  const joinSelected = useStableCallback((ids: string[]) => {
    const r = joinClips(projectRef.current, ids)
    if (!r.joined) { showAppToast('Only parts of one take that run on into each other can be joined', { tone: 'info' }); return }
    commit(r.project, undefined, 'Join clips')
    setSelection(r.ids)
  })
  const crossfadeSelected = useStableCallback((ids: string[]) => {
    const r = crossfade(projectRef.current, ids, lengthOfTake)
    if (r.made) commit(r.project, undefined, r.made > 1 ? `${r.made} crossfades` : 'Crossfade')
    else showAppToast('Pick clips that touch or overlap on one track', { tone: 'info' })
  })
  const groupSelected = useStableCallback((ids: string[], on: boolean) => commit(groupClips(projectRef.current, ids, on), undefined, on ? 'Group clips' : 'Ungroup clips'))
  // ── Sounds made from clips ──
  const makingRef = useRef(false)
  const made = async (what: string, make: () => Promise<{ project: SmProject; id: string } | null>, none: string): Promise<void> => {
    if (makingRef.current) return
    makingRef.current = true
    try {
      const out = await make()
      if (!out) { showAppToast(none, { tone: 'info' }); return }
      commit(out.project, undefined, what)
      setSelection([out.id])
    } catch (err) { showAppToast(errorMessage(err, `${what} didn’t work`)) } finally { makingRef.current = false }
  }
  const makeThrow = (clip: SmClip, what: Throw): void => {
    const name = clip.name ?? takesById.get(clip.takeId)?.name ?? 'Clip'
    void made(what.kind === 'swell' ? 'Swell into a clip' : 'Echo a word', () => addThrow(() => projectRef.current, clip.id, what, name, bufferFor), 'There’s nothing to hear in that clip')
  }
  const bounceSelected = (ids: string[], name: string): void => { void made('Bounce', () => bounceClips(() => projectRef.current, ids, name, bufferFor), 'There’s nothing to hear in there') }
  const stripSelected = useStableCallback((ids: string[]) => {
    const made: string[] = []
    const next = mapClips(projectRef.current, ids, (c) => {
      const lt = loadedRef.current.get(c.takeId)
      const parts = lt ? stripSilence(c, c.reversed ? reversedPeaks(lt.peaks) : lt.peaks, PEAKS_PER_SEC) : [c]
      made.push(...parts.map((x) => x.id))
      return parts.length === 1 && parts[0] === c ? c : parts
    })
    if (next === projectRef.current) { showAppToast('No silence to take out', { tone: 'info' }); return }
    commit(next, undefined, 'Take out silence')
    setSelection(made)
  })
  /** Sets each clip's volume so its loudest moment sits at -1 dB; `even` matches how loud they sound instead. */
  const levelSelected = useStableCallback((ids: string[], even: boolean) => {
    const heard = (c: SmClip): { peak: number; rms: number } => {
      const lt = loadedRef.current.get(c.takeId), pk = lt && (c.reversed ? reversedPeaks(lt.peaks) : lt.peaks)
      if (!pk) return { peak: 0, rms: 0 }
      const part = [...pk.subarray(Math.floor(c.offset * PEAKS_PER_SEC), Math.ceil(takeTime(c, clipEnd(c)) * PEAKS_PER_SEC))], peak = part.reduce((a, b) => Math.max(a, b), 0)
      // Only what's sung counts: the gaps would drag a sparse take down.
      const loud = part.filter((v) => v > peak * 0.1)
      return { peak, rms: Math.sqrt(loud.reduce((a, v) => a + v * v, 0) / Math.max(1, loud.length)) }
    }
    const clips = projectRef.current.tracks.flatMap((t) => t.clips).filter((c) => ids.includes(c.id)), levels = new Map(clips.map((c) => [c.id, heard(c)]))
    const known = clips.map((c) => levels.get(c.id)!.rms * c.gain).filter((v) => v > 0).sort((a, b) => a - b), mid = known[known.length >> 1]
    commit(mapClips(projectRef.current, ids, (c) => { const l = levels.get(c.id)!; if (!l.peak) return c; return { ...c, gain: Math.min(4, even ? mid / l.rms : 0.891 / l.peak) } }), undefined, even ? 'Even out clips' : 'Normalize')
  })
  const nameSelected = useStableCallback((ids: string[], name: string) => commit(mapClips(projectRef.current, ids, ({ name: _, ...c }) => (name.trim() ? { ...c, name: name.trim() } : c)), undefined, 'Rename a clip'))
  const colorSelected = useStableCallback((ids: string[], color: string | undefined) => commit(mapClips(projectRef.current, ids, ({ color: _, ...c }) => (color ? { ...c, color } : c)), undefined, 'Color clips'))
  const copySelected = useStableCallback((ids: string[], cutThem = false) => {
    const held = copyClips(projectRef.current, ids)
    if (!held) return
    heldClips = held
    if (cutThem) deleteClips(ids)
    showAppToast(`${held.clips.length === 1 ? 'Clip' : `${held.clips.length} clips`} ${cutThem ? 'cut' : 'copied'}. Paste at the playhead, in this project or another`, { tone: 'info' })
  })
  const pasteHeld = useStableCallback(() => {
    if (!heldClips) return
    const p = projectRef.current, first = p.tracks.findIndex((t) => trackSelRef.current.includes(t.id))
    const r = pasteClips(p, heldClips, engine.position(), first >= 0 ? first : laneFor(p, heldClips), (id) => takesById.has(id))
    if (r.left) showAppToast(r.ids.length ? `${r.left} of the clips stayed behind: their audio is in ${heldClips.from}'s session` : `Those clips play from ${heldClips.from}'s session, which this project doesn't have`)
    if (r.ids.length) { commit(r.project, undefined, `Paste ${r.ids.length === 1 ? 'a clip' : `${r.ids.length} clips`}`); setSelection(r.ids) }
  })
  const stepHead = (dir: -1 | 1, bar: boolean, fine: boolean): void => {
    const p = projectRef.current, beat = beatOf(p), step = fine ? 0.01 : bar ? beat * (p.beatsPerBar ?? 4) : snapStep || beat
    const n = (engine.position() - (fine ? 0 : p.gridOffset)) / step
    seek((fine ? 0 : p.gridOffset) + (dir > 0 ? Math.floor(n + 0.01) + 1 : Math.ceil(n - 0.01) - 1) * step)
  }
  /** Scrolls to the playhead when it isn't on screen. */
  const showHead = (): void => {
    const el = scrollRef.current
    if (!el) return
    const x = engine.position() * ppsRef.current, wide = el.clientWidth - HEADER_W
    if (x < el.scrollLeft || x > el.scrollLeft + wide - 20) el.scrollLeft = Math.max(0, x - wide / 3)
  }
  const jumpMarker = useStableCallback((dir: -1 | 1) => {
    const now = engine.position(), at = sortMarkers(projectRef.current.markers ?? []).map((m) => m.at)
    const to = dir > 0 ? at.find((t) => t > now + 0.05) : [...at].reverse().find((t) => t < now - (engine.playing ? 0.6 : 0.05))
    seek(to ?? (dir > 0 ? projectEnd(projectRef.current) : 0))
    showHead()
  })

  /** Copies the whole selection as one block, placed right after it. */
  const duplicateClips = useCallback((ids: string[]) => {
    const p = projectRef.current
    const set = new Set(ids)
    const clips = p.tracks.flatMap((t) => t.clips).filter((c) => set.has(c.id))
    if (!clips.length) return
    const first = Math.min(...clips.map((c) => c.start))
    const span = Math.max(...clips.map((c) => c.start + c.length)) - first
    const shift = snapStep ? Math.ceil(span / snapStep - 1e-6) * snapStep : span
    const made: string[] = []
    commit({
      ...p,
      tracks: p.tracks.map((t) => {
        const copies = t.clips.filter((c) => set.has(c.id)).map((c) => { const copy: SmClip = { ...c, id: uid(), start: c.start + shift }; made.push(copy.id); return copy })
        return copies.length ? { ...t, clips: [...t.clips, ...copies] } : t
      }),
    })
    setSelection(made)
  }, [commit, snapStep])

  // Mute, solo and volume on a selected track apply to every selected track; names stay per-track.
  const updateTrack = useCallback((trackId: string, patch: Partial<SmTrack>, history = true) => {
    const p = projectRef.current
    const sel = trackSelRef.current
    const group = sel.includes(trackId) && !('name' in patch) ? new Set(sel) : new Set([trackId])
    const next = { ...p, tracks: p.tracks.map((t) => (group.has(t.id) ? { ...t, ...patch } : t)) }
    if (history) commit(next)
    else setLive(next)
  }, [commit, setLive])
  const sharedFx = useMemo<SharedFx>(
    () => ({ bpm: project.bpm, echoNote: project.echoNote ?? DEFAULT_ECHO_NOTE, reverbSize: project.reverbSize ?? DEFAULT_REVERB_SIZE }),
    [project.bpm, project.echoNote, project.reverbSize],
  )
  const openLaneAuto = useCallback((trackId: string, anchor: HTMLElement) => {
    const r = anchor.getBoundingClientRect(), t = projectRef.current.tracks.find((x) => x.id === trackId), auto = t?.auto ?? [], shown = auto.some((a) => a.open)
    setPopMenu({ x: r.left, y: r.bottom + 4, title: 'Automate', subtitle: t?.name, items: [
      ...autoMenu(projectRef.current, trackId, (to) => api.automate(trackId, to)),
      auto.length > 0 && 'divider',
      auto.length > 0 && { icon: shown ? EyeOff : Eye, label: shown ? 'Hide the lanes' : 'Show the lanes', onSelect: () => commit(withAuto(projectRef.current, trackId, autoOfHost(projectRef.current, trackId).map((a) => ({ ...a, open: !shown }))), undefined, shown ? 'Hide automation' : 'Show automation') },
    ] })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commit])
  const setSharedFx = useCallback((patch: Partial<Pick<SmProject, 'echoNote' | 'reverbSize'>>) => commit({ ...projectRef.current, ...patch }), [commit])

  // ── VST3 plug-ins (desktop app) ──
  const vst = useVstPlugins()
  const [openEditors, setOpenEditors] = useState<ReadonlySet<string>>(() => new Set())
  const openSettings = useStore((s) => s.openSettings)
  // A window opened on a plug-in several lanes share (added to them together) edits all of them.
  const editorLinks = useRef(new Map<string, string[]>())
  const editPlugin = useCallback((lanes: string[], pl: SmPlugin, where: string) => {
    const key = pluginEditorKey(lanes[0], pl.id)
    editorLinks.current.set(key, lanes)
    void vstApi()?.vstEditOpen({
      key, lanes, path: pl.path, cid: pl.cid, state: pl.state ?? '',
      title: `${pl.name} - ${where}`, sampleRate: engine.nativePlayback ? 48000 : audioContext().sampleRate,
    }).then((r) => { if (r.error) showAppToast(r.error) })
  }, [])
  // The same plug-in as plain sliders, for any VST3 - by pluginEditorKey.
  const controlPlugin = useCallback((lanes: string[], pl: SmPlugin, where: string) => {
    const key = pluginEditorKey(lanes[0], pl.id)
    editorLinks.current.set(key, lanes)
    void vstApi()?.vstEditOpen({
      key, generic: true, lanes, path: pl.path, cid: pl.cid, state: pl.state ?? '',
      title: `${pl.name} - ${where}`, sampleRate: engine.nativePlayback ? 48000 : audioContext().sampleRate,
    }).then((r) => { if (r.error) showAppToast(r.error) })
  }, [])
  const closePlugin = useCallback((trackId: string, pluginId: string) => { void vstApi()?.vstEditClose(pluginEditorKey(trackId, pluginId)) }, [])
  useEffect(() => {
    const api = vstApi()
    if (!api) return
    const open = new Set<string>()
    const off = api.onVstEditor((e) => {
      if (e.type === 'open') { open.add(e.key); setOpenEditors(new Set(open)) }
      else if (e.type === 'closed') { open.delete(e.key); editorLinks.current.delete(e.key); setOpenEditors(new Set(open)) }
      else if (e.type === 'error') showAppToast(e.error ?? 'The plug-in window failed')
      else if (e.type === 'state' && e.state) {
        // Tweaks in the plug-in's window land on its lane's plug-in - or every linked lane's -
        // grouped for undo like a slider drag.
        const at = e.key.indexOf(':')
        const trackId = e.key.slice(0, at), pluginId = e.key.slice(at + 1)
        const lanes = new Set(editorLinks.current.get(e.key) ?? [trackId])
        const p = projectRef.current
        let changed = false
        const tracks = p.tracks.map((t) => {
          if (!lanes.has(t.id) || !t.plugins?.some((pl) => pl.id === pluginId && pl.state !== e.state)) return t
          changed = true
          return { ...t, plugins: t.plugins.map((pl) => (pl.id === pluginId ? { ...pl, state: e.state } : pl)) }
        })
        if (changed) setLive({ ...p, tracks })
      }
    })
    return () => { off(); for (const k of open) void api.vstEditClose(k) }
  }, [setLive])
  const pluginHost = useMemo<PluginHost | null>(
    () => (vst.available ? { scan: vst.list, scanning: vst.scanning, open: openEditors, edit: editPlugin, controls: controlPlugin, manage: () => openSettings('plugins') } : null),
    [vst.available, vst.list, vst.scanning, openEditors, editPlugin, controlPlugin, openSettings],
  )

  // ── What the mixer, the racks and the effect windows share ──
  const [dock, setDock] = useState<'clip' | 'mixer' | null>('clip')
  const [dockWish, setDockH] = useState(() => clamp(Number(localStorage.getItem('sm-dock-h')) || 330, 250, 560))
  // In a low window the mixer gives way, so a few tracks stay in sight above it.
  const [columnH, setColumnH] = useState(0), dockH = columnH ? clamp(dockWish, 250, Math.max(250, columnH - 175)) : dockWish
  const [fxOpen, setFxOpen] = useState<string[]>([])
  const [picking, setPicking] = useState<{ host: string; at: DOMRect; index?: number } | null>(null)
  const [popMenu, setPopMenu] = useState<StudioMenu | null>(null)
  const pluginHostRef = useRef(pluginHost)
  pluginHostRef.current = pluginHost
  const frontFx = useCallback((id: string) => setFxOpen((cur) => (cur[cur.length - 1] === id ? cur : [...cur.filter((x) => x !== id), id])), [])
  const api = useMemo<StudioApi>(() => ({
    engine,
    get: () => projectRef.current,
    commit: (next, what) => commit(next, undefined, what),
    live: setLive,
    settle: settleLive,
    menu: setPopMenu,
    openFx: frontFx,
    closeFx: (id) => setFxOpen((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur)),
    pickFx: (host, at, index) => setPicking({ host, at, index }),
    automate: (host, to) => commit(openAuto(projectRef.current, host, to), undefined, 'Show automation'),
    plugins: () => pluginHostRef.current,
    addPlugin: (lane, pl) => {
      commit(editTracksFx(projectRef.current, [lane], { kind: 'addPlugin', plugin: pl }), undefined, `Add ${pl.name}`)
      editPlugin([lane], pl, projectRef.current.tracks.find((t) => t.id === lane)?.name ?? 'Track')
    },
  }), [engine, commit, setLive, settleLive, frontFx, editPlugin])
  const closePicker = useCallback(() => setPicking(null), [])
  // Studio stays mounted behind other pages; its windows don't.
  const inView = useStore((s) => s.activeView === 'studio')

  // ── Metronome, tapped tempo, and the sound the open effect wants to see ──
  const [click, setClick] = useState(false)
  const tapper = useRef(new Tapper())
  const [taps, setTaps] = useState(0)
  const tapTempo = useStableCallback(() => {
    const bpm = tapper.current.tap(performance.now() / 1000)
    setTaps(tapper.current.count)
    if (bpm) setLive({ ...projectRef.current, bpm }, 'Tap the tempo')
  })
  useEffect(() => { if (!taps) return; const t = setTimeout(() => setTaps(0), 2200); return () => clearTimeout(t) }, [taps])
  const scopeId = inView ? [...fxOpen].reverse().find((id) => { const f = findEffect(project, id); return f && LISTENS.has(f.fx.type) }) ?? null : null
  useEffect(() => {
    engine.setExtras({ click: { on: click && !!project.bpm, offset: project.gridOffset, gain: 0.35, beats: perBar }, scope: scopeId })
  }, [engine, click, project.bpm, project.gridOffset, perBar, scopeId])

  // ── The FX popover: one lane, the selected lanes, or a take folder's lanes ──
  const [fxPop, setFxPop] = useState<FxTarget | null>(null)
  const [, setFxClipVer] = useState(0)
  const fxPlace = (x: number, y: number): { left: number; top: number } => ({
    left: Math.max(8, Math.min(x, window.innerWidth - 268)),
    top: Math.max(8, Math.min(y, window.innerHeight - 430)),
  })
  const openLaneFx = useCallback((trackId: string, anchor: HTMLElement) => {
    const p = projectRef.current
    const sel = trackSelRef.current
    const ids = sel.includes(trackId) && sel.length > 1 ? p.tracks.filter((t) => sel.includes(t.id)).map((t) => t.id) : [trackId]
    const r = anchor.getBoundingClientRect()
    setFxPop((cur) => (cur?.anchor === anchor ? null : { ids, anchor, ...fxPlace(r.left, r.bottom + 4) }))
  }, [])
  const openFolderFx = useCallback((folderId: string, anchor: HTMLElement) => {
    const ids = projectRef.current.tracks.filter((t) => t.folder === folderId).map((t) => t.id)
    const r = anchor.getBoundingClientRect()
    setFxPop((cur) => (cur?.anchor === anchor ? null : { ids, folderId, anchor, ...fxPlace(r.left, r.bottom + 4) }))
  }, [])
  const editFx = useCallback((ids: string[], e: FxEdit, history: boolean) => {
    if (e.kind === 'removePlugin') for (const id of ids) closePlugin(id, e.id)
    const p = projectRef.current
    const next = editTracksFx(p, ids, e)
    if (next === p) return
    if (history) commit(next)
    else setLive(next)
  }, [commit, setLive, closePlugin])
  const copyLaneFx = useCallback((trackId: string) => {
    const t = projectRef.current.tracks.find((x) => x.id === trackId)
    if (!t) return
    fxClipboard.held = { fx: copyEffects(t), from: t.name }
    setFxClipVer((n) => n + 1)
  }, [])
  const pasteLaneFx = useCallback((ids: string[]) => {
    if (!fxClipboard.held) return
    const p = projectRef.current
    // Their own plug-ins are replaced, so their windows go too.
    for (const t of p.tracks) if (ids.includes(t.id)) for (const pl of t.plugins ?? []) closePlugin(t.id, pl.id)
    commit(pasteEffects(p, ids, fxClipboard.held.fx))
  }, [commit, closePlugin])

  const selectTrack = useCallback((trackId: string, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => {
    const ids = projectRef.current.tracks.map((t) => t.id)
    const cur = trackSelRef.current
    let next: string[]
    if (e.ctrlKey || e.metaKey) next = cur.includes(trackId) ? cur.filter((id) => id !== trackId) : [...cur, trackId]
    else if (e.shiftKey && cur.length) {
      const anchor = cur[cur.length - 1]
      const a = ids.indexOf(anchor), b = ids.indexOf(trackId)
      const range = ids.slice(Math.min(a, b), Math.max(a, b) + 1)
      // Keep the anchor last so the next shift-click ranges from it.
      next = [...cur.filter((id) => !range.includes(id)), ...range.filter((id) => id !== anchor), anchor]
    } else next = [trackId]
    setTrackSel(next)
    setSelection([])
  }, [])

  const renameTake = useCallback((takeId: string, name: string) => {
    const p = projectRef.current
    const original = scanned.takes.find((t) => t.id === takeId)?.name
    const names = { ...(p.takeNames ?? {}) }
    const n = name.trim()
    if (!n || n === original) delete names[takeId]
    else names[takeId] = n
    if ((p.takeNames?.[takeId] ?? '') === (names[takeId] ?? '')) return
    commit({ ...p, takeNames: names })
  }, [commit, scanned])

  // ── Take categories ──
  const addCategory = useCallback((takeIds: string[] = []): string => {
    const p = projectRef.current
    const cats = p.takeCategories ?? []
    let name = 'New category', n = 2
    while (cats.some((c) => c.name === name)) name = `New category ${n++}`
    const cat: TakeCategory = { id: uid(), name }
    const map = { ...(p.takeCategory ?? {}) }
    for (const id of takeIds) map[id] = cat.id
    commit({ ...p, takeCategories: [...cats, cat], takeCategory: map })
    setRenamingCat(cat.id)
    return cat.id
  }, [commit])
  const renameCategory = useCallback((catId: string, name: string) => {
    const p = projectRef.current
    const n = name.trim()
    if (!n || p.takeCategories?.find((c) => c.id === catId)?.name === n) return
    commit({ ...p, takeCategories: (p.takeCategories ?? []).map((c) => (c.id === catId ? { ...c, name: n } : c)) })
  }, [commit])
  // Deleting a category keeps its takes; they go back to the plain Takes section.
  const deleteCategory = useCallback((catId: string) => {
    const p = projectRef.current
    const map = Object.fromEntries(Object.entries(p.takeCategory ?? {}).filter(([, c]) => c !== catId))
    commit({ ...p, takeCategories: (p.takeCategories ?? []).filter((c) => c.id !== catId), takeCategory: map })
  }, [commit])
  const moveCategory = useCallback((catId: string, dir: -1 | 1) => {
    const p = projectRef.current
    const cats = [...(p.takeCategories ?? [])]
    const i = cats.findIndex((c) => c.id === catId)
    if (i < 0 || i + dir < 0 || i + dir >= cats.length) return
    ;[cats[i], cats[i + dir]] = [cats[i + dir], cats[i]]
    commit({ ...p, takeCategories: cats })
  }, [commit])
  /** Puts takes in a category, or back in plain Takes with null. */
  const sendToCategory = useCallback((takeIds: string[], catId: string | null) => {
    const p = projectRef.current
    const map = { ...(p.takeCategory ?? {}) }
    let changed = false
    for (const id of takeIds) {
      if ((map[id] ?? null) === catId) continue
      changed = true
      if (catId) map[id] = catId
      else delete map[id]
    }
    if (changed) commit({ ...p, takeCategory: map })
    // Make sure the takes stay in view.
    if (catId) setClosedCats((s) => { if (!s.has(catId)) return s; const n = new Set(s); n.delete(catId); return n })
  }, [commit])

  const openTakeMenu = useCallback((takeId: string, e: React.MouseEvent, clipId?: string) => {
    e.preventDefault()
    e.stopPropagation()
    if (clipId && !selectionRef.current.includes(clipId)) setSelected(clipId)
    if (!clipId && !binSelRef.current.includes(takeId)) setBinSel([takeId])
    setTakeMenu({ takeId, clipId, x: e.clientX, y: e.clientY })
  }, [setSelected])

  const addTrack = useCallback(() => {
    const p = projectRef.current
    commit({ ...p, tracks: [...p.tracks, { id: uid(), name: `Track ${p.tracks.length + 1}`, gain: 1, muted: false, solo: false, clips: [] }] })
  }, [commit])

  // Deleting a selected track deletes the whole track selection.
  const removeTrack = useCallback((trackId: string) => {
    const p = projectRef.current
    const sel = trackSelRef.current
    const gone = new Set(sel.includes(trackId) ? sel : [trackId])
    commit({ ...p, tracks: p.tracks.filter((t) => !gone.has(t.id)) })
    setTrackSel((cur) => cur.filter((id) => !gone.has(id)))
  }, [commit])

  const openTrackMenu = useCallback((trackId: string, e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!trackSelRef.current.includes(trackId)) { setTrackSel([trackId]); setSelection([]) }
    setTrackMenu({ trackId, x: e.clientX, y: e.clientY })
  }, [])

  /** Moves the given tracks, as one block in their current order, into gap `insertAt` of the track list. */
  /** `folder`: the folder the moved tracks join (null: none); left out, they keep theirs. */
  const moveTracksTo = useCallback((ids: string[], insertAt: number, folder?: string | null) => {
    const p = projectRef.current
    const set = new Set(ids)
    const block = p.tracks.filter((t) => set.has(t.id)).map((t) => {
      if (folder === undefined || (t.folder ?? null) === folder) return t
      if (folder) return { ...t, folder }
      const { folder: _, ...rest } = t
      return rest
    })
    const rest = p.tracks.filter((t) => !set.has(t.id))
    const k = p.tracks.slice(0, insertAt).filter((t) => !set.has(t.id)).length
    const tracks = [...rest.slice(0, k), ...block, ...rest.slice(k)]
    if (tracks.every((t, i) => t === p.tracks[i])) return
    commit({ ...p, tracks })
  }, [commit])

  /** Drops tracks into the gap above timeline row `r`. Right under an open folder's
   *  row, or between two of its lanes, they join it; anywhere else they're in none. */
  const dropTracksAt = useCallback((ids: string[], r: number, keepFolder: boolean) => {
    const rs = rowsLayoutRef.current
    const next = rs[r], prev = rs[r - 1]
    const at = !next ? projectRef.current.tracks.length : next.kind === 'track' ? next.trackIdx : next.members[0]
    let folder: string | null = null
    if (prev?.kind === 'folder' && prev.open) folder = prev.folder.id
    else if (prev?.kind === 'track' && prev.folder && next?.kind === 'track' && next.folder === prev.folder) folder = prev.folder
    moveTracksTo(ids, at, keepFolder ? undefined : folder)
  }, [moveTracksTo])

  /** Drags tracks up or down by their header; `onClick` runs instead when the pointer barely moved.
   *  A whole folder keeps its folder; single lanes join whichever they're dropped into. */
  const startTrackDrag = useCallback((ids: string[], e: React.PointerEvent, keepFolder: boolean, onClick?: () => void) => {
    const y0 = e.clientY
    let dragging = false
    let insertAt = -1
    const move = (ev: PointerEvent): void => {
      if (!dragging && Math.abs(ev.clientY - y0) < 5) return
      if (!dragging) {
        dragging = true
        ;(document.activeElement as HTMLElement | null)?.blur()
        window.getSelection()?.removeAllRanges()
        document.body.style.cursor = 'grabbing'
      }
      const box = rowsRef.current?.getBoundingClientRect()
      if (!box) return
      // The gap nearest the pointer.
      const y = ev.clientY - box.top, tops = rowTopsRef.current
      const at = tops.reduce((best, t, i) => (Math.abs(t - y) < Math.abs(tops[best] - y) ? i : best), 0)
      if (at !== insertAt) { insertAt = at; setTrackDrag({ ids, insertAt: at }) }
      // Near the top/bottom edge of the timeline, scroll so far-away lanes are reachable.
      const sc = scrollRef.current
      if (sc) {
        const r = sc.getBoundingClientRect()
        if (ev.clientY < r.top + RULER_H + 24) sc.scrollTop -= 14
        else if (ev.clientY > r.bottom - 24) sc.scrollTop += 14
      }
    }
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      document.body.style.cursor = ''
      setTrackDrag(null)
      if (dragging && insertAt >= 0) dropTracksAt(ids, insertAt, keepFolder)
      else if (!dragging) onClick?.()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }, [dropTracksAt])

  // Pressing on a header selects it; dragging it (or the selection it's part of) up or down reorders.
  const onTrackPointerDown = useCallback((trackId: string, e: React.PointerEvent) => {
    const cur = trackSelRef.current
    const plain = !(e.shiftKey || e.ctrlKey || e.metaKey)
    // A plain press inside a multi-selection keeps it, so the whole group can be dragged; a click without dragging narrows it.
    const inGroup = plain && cur.length > 1 && cur.includes(trackId)
    if (!inGroup) selectTrack(trackId, e)
    if (!plain) return
    const ids = inGroup ? projectRef.current.tracks.filter((t) => cur.includes(t.id)).map((t) => t.id) : [trackId]
    startTrackDrag(ids, e, false, inGroup ? () => setTrackSel([trackId]) : undefined)
  }, [selectTrack, startTrackDrag])

  // A folder's row: selects its lanes (so volume and the track menu act on them all); dragging moves the folder.
  const onFolderPointerDown = useCallback((folderId: string, e: React.PointerEvent) => {
    if (e.button !== 0) return
    const ids = projectRef.current.tracks.filter((t) => t.folder === folderId).map((t) => t.id)
    setTrackSel(ids)
    setSelection([])
    startTrackDrag(ids, e, true)
  }, [startTrackDrag])

  /** Alt+Up/Down: nudge tracks (the selection by default) one lane - past a whole folder they aren't in. */
  const nudgeTracks = useCallback((dir: -1 | 1, ids: string[] = trackSelRef.current) => {
    const p = projectRef.current
    const idx = p.tracks.map((t, i) => (ids.includes(t.id) ? i : -1)).filter((i) => i >= 0)
    if (!idx.length) return
    const own = p.tracks[idx[0]].folder
    if (dir < 0 && idx[0] > 0) {
      const above = p.tracks[idx[0] - 1]
      moveTracksTo(ids, above.folder && above.folder !== own ? p.tracks.findIndex((t) => t.folder === above.folder) : idx[0] - 1)
    } else if (dir > 0 && idx[idx.length - 1] < p.tracks.length - 1) {
      const below = p.tracks[idx[idx.length - 1] + 1]
      let to = idx[idx.length - 1] + 2
      if (below.folder && below.folder !== own) p.tracks.forEach((t, i) => { if (t.folder === below.folder) to = i + 1 })
      moveTracksTo(ids, to)
    }
  }, [moveTracksTo])

  // ── Pointer: clips ──
  /** Timeline row under clientY (may be past either end). */
  const rowAt = (clientY: number): number => {
    const r = rowsRef.current?.getBoundingClientRect()
    if (!r) return 0
    const y = clientY - r.top, tops = rowTopsRef.current
    if (y < 0) return -1
    const i = tops.findIndex((t) => t > y)
    return i < 0 ? tops.length - 1 : i - 1
  }
  /** Track under clientY: a folder's row counts as its first lane, below the last row is one past the end (a new lane). */
  const laneAt = (clientY: number): number => {
    const row = rowAt(clientY), rs = rowsLayoutRef.current
    if (row < 0) return 0
    if (row >= rs.length) return projectRef.current.tracks.length
    const x = rs[row]
    return x.kind === 'track' ? x.trackIdx : x.members[0]
  }
  const timeAt = (clientX: number): number => {
    const r = rowsRef.current?.getBoundingClientRect()
    if (!r) return 0
    return Math.max(0, (clientX - r.left - HEADER_W) / ppsRef.current)
  }

  // ── Swipe comping: with the comp tool on, dragging across a vocal clip makes it the take heard there ──
  const [tool, setTool] = useState<Tool>('select')
  const toolRef = useRef(tool)
  toolRef.current = tool
  const [swipe, setSwipe] = useState<{ clipId: string; from: number; to: number } | null>(null)
  const startSwipe = useStableCallback((e: React.PointerEvent, clipId: string): boolean => {
    const f = findClip(projectRef.current, clipId)
    if (!f || isBeatTrack(f.track)) return false
    const c = f.clip
    const at = (clientX: number, alt: boolean): number => clamp(snapAbs(timeAt(clientX), alt), c.start, c.start + c.length)
    const t0 = at(e.clientX, e.altKey)
    let t1 = t0
    setSelected(clipId)
    setSwipe({ clipId, from: t0, to: t0 })
    const move = (ev: PointerEvent): void => {
      t1 = at(ev.clientX, ev.altKey)
      setSwipe({ clipId, from: Math.min(t0, t1), to: Math.max(t0, t1) })
    }
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      setSwipe(null)
      if (Math.abs(t1 - t0) >= 0.02) commit(swipeComp(projectRef.current, clipId, Math.min(t0, t1), Math.max(t0, t1)))
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return true
  })

  const onClipPointerDown = useCallback((e: React.PointerEvent, clipId: string, mode: DragMode) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const p = projectRef.current
    const f = findClip(p, clipId)
    if (!f) return
    const additive = e.shiftKey || e.ctrlKey || e.metaKey
    const cur = selectionRef.current, using = toolRef.current
    if (mode === 'move' && using === 'cut') {
      // Shift cuts every lane there, a selection is cut together.
      const at = snapAbs(timeAt(e.clientX), e.altKey), ids = e.shiftKey ? null : cur.includes(clipId) ? cur : withGroups(p, [clipId])
      commit(cutAt(p, ids, at))
      return
    }
    if (mode === 'move' && (using === 'mute' || using === 'erase')) { paintClips(clipId, using); return }
    if (mode === 'move' && using === 'slip') mode = 'slip'
    if ((mode === 'trimL' || mode === 'trimR') && (e.ctrlKey || e.metaKey)) mode = mode === 'trimL' ? 'stretchL' : 'stretchR'
    if (mode === 'move' && !additive && using === 'comp' && startSwipe(e, clipId)) return
    if (mode === 'move' && additive) {
      // Shift/Ctrl-click toggles the clip (and its group) in or out of the selection without dragging.
      const own = withGroups(p, [clipId])
      setSelection(cur.includes(clipId) ? cur.filter((id) => !own.includes(id)) : [...cur.filter((id) => !own.includes(id)), ...own])
      return
    }
    // Grabbing one of several selected clips drags them all; a plain click narrows to it and its group.
    const own = withGroups(p, [clipId]), groupDrag = mode !== 'stretchL' && mode !== 'stretchR' && mode !== 'bendIn' && mode !== 'bendOut' && cur.length > 1 && cur.includes(clipId)
    if (groupDrag) setSelection([...cur.filter((id) => id !== clipId), clipId])
    else if (mode === 'move') setSelection(own)
    else setSelected(clipId)
    const ids = groupDrag ? (mode === 'move' || mode === 'slip' ? withGroups(p, cur) : cur) : mode === 'move' ? own : [clipId]
    const group = ids.flatMap((id) => { const g = findClip(p, id); return g ? [{ orig: g.clip, trackIdx: g.trackIdx }] : [] })
    dragRef.current = { mode, clipId, trackIdx: f.trackIdx, startX: e.clientX, startY: e.clientY, orig: f.clip, group, collapseTo: groupDrag ? clipId : undefined, snapshot: p, moved: false, scroll0: scrollRef.current?.scrollLeft ?? 0 }
    // Window listeners, not pointer capture: moving a clip to another lane
    // remounts its element, which would drop the capture mid-drag.
    let last: PointerEvent | null = null, raf = 0
    const move = (ev: PointerEvent): void => { last = ev; dragMoveRef.current(ev) }
    // Held near the window's left or right edge, the timeline scrolls along.
    const roll = (): void => {
      raf = requestAnimationFrame(roll)
      const el = scrollRef.current
      if (!el || !last || !dragRef.current?.moved) return
      const box = el.getBoundingClientRect(), l = last.clientX - box.left - HEADER_W, rr = box.right - last.clientX
      const by = l < 36 ? -Math.min(18, (36 - l) / 3) : rr < 36 ? Math.min(18, (36 - rr) / 3) : 0
      if (by) { const was = el.scrollLeft; el.scrollLeft += by; if (el.scrollLeft !== was) dragMoveRef.current(last) }
    }
    raf = requestAnimationFrame(roll)
    const up = (): void => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      dragEndRef.current()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }, [setSelected, startSwipe, snapAbs, commit])

  /** On the grid that's set, or on the beat with snap off. */
  const lineUpClips = (ids: string[]): void => {
    const p = projectRef.current, step = snapStep || (p.bpm ? beatOf(p) : 0)
    if (!step) { showAppToast('Set the tempo first, so there is a grid to line up with', { tone: 'info' }); return }
    const next = lineUp(p, ids, (t) => p.gridOffset + Math.round((t - p.gridOffset) / step) * step)
    if (next !== p) commit(carry ? carryAuto(p, next) : next, undefined, `Line up ${ids.length > 1 ? `${ids.length} clips` : 'a clip'} with the grid`)
  }
  const pickOthers = (): void => { setSelection(projectRef.current.tracks.flatMap((t) => t.clips.map((c) => c.id)).filter((id) => !selectionRef.current.includes(id))) }
  /** Stretched or squeezed to a whole number of bars, at the same pitch. */
  const fitToBars = (ids: string[]): void => { const p = projectRef.current, bar = beatOf(p) * (p.beatsPerBar ?? 4); retimeClips(ids, (c) => ({ speed: clipSpeed(c) * c.length / (barsNear(c.length, bar) * bar), keepPitch: true })) }

  /** The mute and erase tools act on every clip the pointer is dragged across. */
  const paintClips = (first: string, using: 'mute' | 'erase'): void => {
    const start = projectRef.current, seen = new Set<string>(), quiet = !findClip(start, first)?.clip.muted
    const hit = (id: string | undefined): void => {
      if (!id || seen.has(id)) return
      seen.add(id)
      const p = projectRef.current
      setLive(using === 'erase' ? mapClips(p, [id], () => null) : mapClips(p, [id], ({ muted: _, ...c }) => (quiet ? { ...c, muted: true } : c)), `${using === 'erase' ? 'Erase' : quiet ? 'Mute' : 'Unmute'} clips`)
    }
    hit(first)
    const move = (ev: PointerEvent): void => hit(document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-clip]')?.dataset.clip)
    const up = (): void => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); settleLive(); setSelection((cur) => cur.filter((id) => findClip(projectRef.current, id))) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  const [magnet, setMagnet] = useState(true)
  /** Times worth lining up with: other clips' edges, markers, the playhead, the loop. */
  const magnets = useRef<{ p: SmProject; times: number[] } | null>(null)
  const pull = (edges: number[], d: DragState): { by: number; at: number } | null => {
    if (!magnet) return null
    if (magnets.current?.p !== d.snapshot) {
      const own = new Set(d.group.map((g) => g.orig.id)), p = d.snapshot
      magnets.current = { p, times: [0, engine.position(), ...p.tracks.flatMap((t) => t.clips.filter((c) => !own.has(c.id)).flatMap((c) => [c.start, clipEnd(c)])), ...(p.markers ?? []).map((m) => m.at), ...(p.loop ? [p.loop.start, p.loop.end] : [])] }
    }
    let best: { by: number; at: number } | null = null
    for (const e of edges) for (const t of magnets.current.times) { const by = t - e; if (Math.abs(by) * ppsRef.current < 7 && (!best || Math.abs(by) < Math.abs(best.by))) best = { by, at: t } }
    return best
  }
  const guideRef = useRef<HTMLDivElement>(null)
  const guide = (t: number | null): void => { const g = guideRef.current; if (g) { g.style.display = t == null ? 'none' : 'block'; if (t != null) g.style.left = `${HEADER_W + t * ppsRef.current}px` } }

  const onClipPointerMove = useCallback((e: PointerEvent) => {
    const d = dragRef.current
    if (!d) return
    if (!d.moved && Math.abs(e.clientX - d.startX) < 3 && Math.abs(e.clientY - d.startY) < 3) return
    d.moved = true
    const dx = (e.clientX - d.startX + (scrollRef.current?.scrollLeft ?? 0) - d.scroll0) / ppsRef.current
    const o = d.orig
    const lengthOf = (c: SmClip): number => takesById.get(c.takeId)?.duration ?? loadedRef.current.get(c.takeId)?.buffer.duration ?? c.offset + c.length * clipSpeed(c)
    const takeLen = lengthOf(o)
    const alt = e.altKey
    let next = d.snapshot
    const same = (key: string): boolean => { if (d.last === key) return true; d.last = key; return false }
    if (d.mode === 'move') {
      let shift = dx
      if (snapStep && !alt) shift = Math.round(dx / snapStep) * snapStep
      const at = !alt && pull(d.group.flatMap((g) => [g.orig.start + dx, clipEnd(g.orig) + dx]), d)
      if (at) shift = dx + at.by
      guide(at ? at.at : null)
      shift = Math.max(shift, -Math.min(...d.group.map((g) => g.orig.start)))
      const n = d.snapshot.tracks.length
      const laneShift = clamp(
        clamp(laneAt(e.clientY), 0, n - 1) - d.trackIdx,
        -Math.min(...d.group.map((g) => g.trackIdx)),
        n - 1 - Math.max(...d.group.map((g) => g.trackIdx)),
      )
      if (same(`${shift}|${laneShift}`)) return
      const ids = new Set(d.group.map((g) => g.orig.id))
      next = {
        ...d.snapshot,
        tracks: d.snapshot.tracks.map((t, i) => {
          const incoming = d.group.filter((g) => g.trackIdx + laneShift === i).map((g): SmClip => ({ ...g.orig, start: g.orig.start + shift }))
          const without = t.clips.filter((c) => !ids.has(c.id))
          return incoming.length || without.length !== t.clips.length ? { ...t, clips: [...without, ...incoming] } : t
        }),
      }
    } else if (d.mode === 'trimL') {
      const at = !alt && pull([o.start + dx], d)
      let start = at ? at.at : snapAbs(o.start + dx, alt)
      guide(at ? at.at : null)
      start = clamp(start, Math.max(0, o.start - o.offset / clipSpeed(o)), o.start + o.length - 0.05)
      if (same(`${start}`)) return
      next = trimClips(d.snapshot, d.group.map((g) => g.orig.id), 'start', start - o.start, lengthOf)
    } else if (d.mode === 'trimR') {
      const at = !alt && pull([clipEnd(o) + dx], d)
      let end = at ? at.at : snapAbs(clipEnd(o) + dx, alt)
      guide(at ? at.at : null)
      end = clamp(end, o.start + 0.05, o.start + (takeLen - o.offset) / clipSpeed(o))
      if (same(`${end}`)) return
      next = trimClips(d.snapshot, d.group.map((g) => g.orig.id), 'end', end - clipEnd(o), lengthOf)
    } else if (d.mode === 'fadeIn') {
      next = mapClips(d.snapshot, d.group.map((g) => g.orig.id), (c) => ({ ...c, fadeIn: clamp(o.fadeIn + dx, 0, c.length - c.fadeOut) }))
    } else if (d.mode === 'fadeOut') {
      next = mapClips(d.snapshot, d.group.map((g) => g.orig.id), (c) => ({ ...c, fadeOut: clamp(o.fadeOut - dx, 0, c.length - c.fadeIn) }))
    } else if (d.mode === 'bendIn' || d.mode === 'bendOut') {
      const key = d.mode === 'bendIn' ? 'fadeInCurve' : 'fadeOutCurve', c0 = o[key] ?? 0
      const y = clamp(fadeShape(0.5, c0) - (e.clientY - d.startY) / (laneH - 10), 0.0625, 0.84), curve = -Math.log(Math.log(y) / Math.log(0.5)) / Math.log(4)
      next = mapClip(d.snapshot, o.id, (c) => ({ ...c, [key]: Math.abs(curve) < 0.05 ? undefined : clamp(curve, -1, 1) }))
    } else if (d.mode === 'gain') {
      const by = (d.startY - e.clientY) * (e.shiftKey ? 0.05 : 0.2)
      next = mapClips(d.snapshot, d.group.map((g) => g.orig.id), (c) => { const db = clamp(Math.max(-40, dbOf(c.gain)) + by, -40, 12); return { ...c, gain: Math.abs(db) < 0.3 ? 1 : db <= -40 ? 0 : 10 ** (db / 20) } })
    } else if (d.mode === 'slip') {
      // The clip stays put, the take slides underneath it.
      next = mapClips(d.snapshot, d.group.map((g) => g.orig.id), (c) => {
        const len = lengthOf(c)
        return { ...c, offset: clamp(c.offset - dx * clipSpeed(c), 0, Math.max(0, len - c.length * clipSpeed(c))) }
      })
    } else if (d.mode === 'stretchL' || d.mode === 'stretchR') {
      // The same audio over a longer or shorter time, at the same pitch.
      const edge = d.mode === 'stretchR' ? snapAbs(clipEnd(o) + dx, alt) : snapAbs(o.start + dx, alt)
      const length = Math.max(0.05, d.mode === 'stretchR' ? edge - o.start : clipEnd(o) - edge), speed = clamp(clipSpeed(o) * o.length / length, MIN_SPEED, MAX_SPEED)
      next = mapClip(d.snapshot, o.id, (c) => { const x = retimeClip(c, { speed, keepPitch: true }); return d.mode === 'stretchL' ? { ...x, start: clipEnd(o) - x.length } : x })
    }
    setProject(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapStep, snapAbs, takesById, laneH, magnet])

  /** Automation goes along when clips move. */
  const [carry, setCarry] = useState(true)
  const onClipPointerUp = useCallback(() => {
    const d = dragRef.current
    dragRef.current = null
    magnets.current = null
    guide(null)
    if (d?.moved) commit(carry ? carryAuto(d.snapshot, projectRef.current) : projectRef.current, d.snapshot)
    else if (d?.collapseTo) setSelected(d.collapseTo)
    if (dragRestart.current) bumpDrop((n) => n + 1)
  }, [commit, setSelected, carry])
  carryRef.current = carry
  const dragMoveRef = useRef(onClipPointerMove)
  dragMoveRef.current = onClipPointerMove
  const dragEndRef = useRef(onClipPointerUp)
  dragEndRef.current = onClipPointerUp

  // ── Marquee: drag on empty lane space to select the clips it touches ──
  /** What the Draw tool puts down: the take or clip picked last. */
  const brush = useRef<{ take: string } | { clip: SmClip } | null>(null)
  useEffect(() => { if (binSel.length) brush.current = { take: binSel[binSel.length - 1] } }, [binSel])
  useEffect(() => { const f = selected && findClip(projectRef.current, selected); if (f) brush.current = { clip: f.clip } }, [selected])
  const drawAt = (e: React.PointerEvent): void => {
    const b = brush.current, p = projectRef.current, trackIdx = laneAt(e.clientY), take = b && 'take' in b ? takesById.get(b.take) : undefined
    if (take && take.kind !== 'bounce') { placeTakes([{ take, trackIdx, at: timeAt(e.clientX) }], e.altKey); return }
    if (!b || !('clip' in b)) { showAppToast('Pick a take in the list or a clip first, then click where it goes', { tone: 'info' }); return }
    if (trackIdx == null || !p.tracks[trackIdx]) return
    const clip: SmClip = { ...(findClip(p, b.clip.id)?.clip ?? b.clip), id: uid(), group: undefined, start: Math.max(0, snapAbs(timeAt(e.clientX), e.altKey)) }
    commit({ ...p, tracks: p.tracks.map((t, i) => (i === trackIdx ? { ...t, clips: [...t.clips, clip] } : t)) }, undefined, 'Draw a clip')
    setSelection([clip.id])
  }
  const onLanePointerDown = (e: React.PointerEvent): void => {
    if (e.button !== 0) return
    if (toolRef.current === 'draw') { drawAt(e); return }
    const additive = e.shiftKey || e.ctrlKey || e.metaKey
    const base = additive ? selectionRef.current : []
    if (!additive) setTrackSel((cur) => (cur.length ? [] : cur))
    const x0 = e.clientX, y0 = e.clientY
    let dragged = false
    const hit = (x1: number, y1: number): string[] => {
      const p = projectRef.current
      const rs = rowsLayoutRef.current
      const [ra, rb] = [clamp(rowAt(y0), 0, rs.length - 1), clamp(rowAt(y1), 0, rs.length - 1)].sort((a, b) => a - b)
      const [ta, tb] = [timeAt(x0), timeAt(x1)].sort((a, b) => a - b)
      // A folded folder's row stands for all its lanes; an open one's lanes have rows of their own.
      const lanes = rs.slice(ra, rb + 1).flatMap((r) => (r.kind === 'track' ? [r.trackIdx] : r.open ? [] : r.members))
      const ids = lanes.flatMap((i) => p.tracks[i].clips.filter((c) => c.start < tb && c.start + c.length > ta).map((c) => c.id))
      const inBox = new Set(ids)
      return [...base.filter((id) => !inBox.has(id)), ...ids]
    }
    // Pointer moves come faster than frames; coalesce to one hit-test + paint per frame.
    let raf = 0, lastX = x0, lastY = y0
    const frame = (): void => {
      raf = 0
      const box = marqueeRef.current
      if (box) {
        box.style.display = 'block'
        box.style.left = `${Math.min(x0, lastX)}px`
        box.style.top = `${Math.min(y0, lastY)}px`
        box.style.width = `${Math.abs(lastX - x0)}px`
        box.style.height = `${Math.abs(lastY - y0)}px`
      }
      const next = hit(lastX, lastY)
      if (!sameIds(next, selectionRef.current)) setSelection(next)
    }
    const move = (ev: PointerEvent): void => {
      if (!dragged && Math.abs(ev.clientX - x0) < 4 && Math.abs(ev.clientY - y0) < 4) return
      dragged = true
      lastX = ev.clientX
      lastY = ev.clientY
      if (!raf) raf = requestAnimationFrame(frame)
    }
    const up = (ev: PointerEvent): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (raf) { cancelAnimationFrame(raf); frame() }
      if (marqueeRef.current) marqueeRef.current.style.display = 'none'
      if (!dragged) {
        if (!additive) setSelection([])
        seek(timeAt(ev.clientX))
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  // ── Drop from the take bin ──
  const onDrop = (e: React.DragEvent): void => {
    if (e.dataTransfer.types.includes(FS_DRAG)) {
      e.preventDefault()
      const at = { trackIdx: laneAt(e.clientY), time: timeAt(e.clientX), alt: e.altKey }
      void draggedFsFiles().then((files) => importFiles(files, at))
      return
    }
    if (draggingFiles(e)) {
      e.preventDefault()
      void importFiles(droppedAudio(e), { trackIdx: laneAt(e.clientY), time: timeAt(e.clientX), alt: e.altKey })
      return
    }
    const id = e.dataTransfer.getData('text/x-session-take')
    const take = id ? takesById.get(id) : undefined
    if (!take) return
    e.preventDefault()
    const lane = laneAt(e.clientY)
    const at = timeAt(e.clientX)
    let group: Take[] = []
    try { group = (JSON.parse(e.dataTransfer.getData('text/x-session-takes') || '[]') as string[]).map((t) => takesById.get(t)).filter((t): t is Take => !!t && t.id !== take.id && t.kind !== 'bounce') } catch {}
    // The grabbed take lands where it's dropped; the rest keep their recorded distance from it and find free lanes.
    placeTakes([
      { take, trackIdx: lane, at },
      ...group.map((t) => ({ take: t, trackIdx: null, at: t.position != null && take.position != null ? at + (t.position - take.position) : at })),
    ], e.altKey)
  }

  // ── Importing the user's own audio files ──
  const [importing, setImporting] = useState<number | null>(null)
  const [binFileDrop, setBinFileDrop] = useState(false)
  const importInputRef = useRef<HTMLInputElement>(null)
  /** Adds the files to the bin; dropped on the timeline (`at`), they're placed there too: the first on the drop lane, the rest on free ones. */
  const importFiles = useStableCallback(async (files: File[], at?: { trackIdx: number; time: number; alt: boolean }) => {
    if (!files.length || importing != null) return
    setImporting(files.length)
    try {
      const { imported, failed, found } = await importAudioFiles(files, projectRef.current.imports)
      if (found.length) { reload(found); showAppToast(found.length === 1 ? 'Found it: its clips play again' : `Found ${found.length} files: their clips play again`, { tone: 'info' }) }
      if (imported.length) {
        let next: SmProject = { ...projectRef.current, imports: [...(projectRef.current.imports ?? []), ...imported] }
        const ids: string[] = []
        if (at) {
          for (const [i, take] of importedTakes(imported).entries()) {
            const r = withPlacedTake(next, take, take.duration!, i === 0 ? at.trackIdx : null, at.time, at.alt)
            next = r.project
            ids.push(r.clipId)
          }
        }
        commit(next)
        if (ids.length) setSelection(ids)
        else setBinSel(imported.map((t) => t.id))
      }
      if (failed.length) showAppToast(`Couldn’t import ${failed.length === 1 ? failed[0] : `${failed.length} files (${failed.slice(0, 3).join(', ')}${failed.length > 3 ? '…' : ''})`}. Studio opens WAV, AIFF, MP3, M4A, FLAC and OGG.`)
    } catch (err) {
      showAppToast(errorMessage(err, 'The import didn’t work'))
    } finally {
      setImporting(null)
    }
  })
  // Audio the project was started with: the beat goes on its track, the rest waits in the list.
  useEffect(() => {
    const files = startFiles?.splice(0) ?? [], beat = files.length === 1 ? files[0] : files.find((f) => namedLikeBeat(f.name))
    if (files.length) void (async () => { if (beat) await importFiles([beat], { trackIdx: 0, time: 0, alt: false }); await importFiles(files.filter((f) => f !== beat)) })()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const draggingFiles = (e: React.DragEvent): boolean => e.dataTransfer.types.includes('Files')
  const droppedAudio = (e: React.DragEvent): File[] => [...e.dataTransfer.files].filter(isAudioFile)

  // ── Zoom ──
  /** The time that stays put on screen through the next zoom, and where on screen it is. */
  const zoomHold = useRef<{ t: number; x: number } | null>(null)
  useLayoutEffect(() => {
    const h = zoomHold.current, el = scrollRef.current
    zoomHold.current = null
    if (h && el) el.scrollLeft = h.t * pps - h.x
    if (el) shown.look(el, pps)
  }, [pps, shown])
  /** Every zoom goes through here: `t` stays `x` pixels into the lanes. */
  const setZoom = useCallback((next: number, t: number, x: number) => {
    const el = scrollRef.current
    if (!el) return
    if (next === ppsRef.current) { el.scrollLeft = t * next - x; return }
    zoomHold.current = { t, x }
    shown.look(el, next, Math.max(0, t * next - x), true)
    ppsRef.current = next
    setPps(next)
  }, [shown])
  /** As close as it goes; less in a session of hours, as a page can only be so wide. */
  const maxPps = useCallback((): number => Math.min(MAX_PPS, 3e7 / (projectEnd(projectRef.current) + 60)), [])
  /** As far out as it goes: far enough to see all of a long one. */
  const minPps = useCallback((): number => Math.min(MIN_PPS, ((scrollRef.current?.clientWidth ?? 1200) - HEADER_W - 24) / Math.max(4, projectEnd(projectRef.current))), [])
  /** Zooms around `x` pixels into the lanes; the playhead when it's in view, else the middle. */
  const zoomTo = useCallback((next: number, x?: number) => {
    const el = scrollRef.current, to = clamp(next, minPps(), maxPps())
    if (!el || to === ppsRef.current) return
    const wide = el.clientWidth - HEADER_W, head = engine.position() * ppsRef.current - el.scrollLeft
    const at = x ?? (head >= 0 && head <= wide ? head : wide / 2)
    setZoom(to, (el.scrollLeft + at) / ppsRef.current, at)
  }, [engine, minPps, maxPps, setZoom])
  /** Fits a stretch of the timeline, or all of it, to the window. */
  const zoomFit = useStableCallback((from?: number, until?: number) => {
    from ??= 0
    const to = until ?? Math.max(4, projectEnd(projectRef.current))
    const el = scrollRef.current
    if (!el) return
    setZoom(clamp((el.clientWidth - HEADER_W - 24) / Math.max(0.05, to - from), minPps(), maxPps()), from, from > 0 ? 12 : 0)
  })
  /** Exactly this stretch, edge to edge. */
  const zoomSpan = useStableCallback((from: number, to: number) => {
    const el = scrollRef.current
    if (!el) return
    setZoom(clamp((el.clientWidth - HEADER_W) / Math.max(0.05, to - from), minPps(), maxPps()), from, 0)
  })
  /** The middle button drags the timeline itself. */
  const startPan = (e: React.PointerEvent): void => {
    const el = scrollRef.current
    if (e.button !== 1 || !el) return
    e.preventDefault()
    const x0 = e.clientX + el.scrollLeft, y0 = e.clientY + el.scrollTop
    document.body.style.cursor = 'grabbing'
    const move = (ev: PointerEvent): void => { el.scrollLeft = x0 - ev.clientX; el.scrollTop = y0 - ev.clientY }
    const up = (): void => { document.body.style.cursor = ''; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }
  const zoomSelection = useStableCallback(() => {
    const clips = projectRef.current.tracks.flatMap((t) => t.clips).filter((c) => selectionRef.current.includes(c.id))
    if (clips.length) zoomFit(Math.min(...clips.map((c) => c.start)), Math.max(...clips.map((c) => c.start + c.length)))
    else zoomFit()
  })

  // ── Keyboard ──
  const onKey = useStableCallback((e: KeyboardEvent): void => {
    // The view stays mounted (hidden) while another tab is open; its shortcuts mustn't fire there.
    if (useStore.getState().activeView !== 'studio') return
    const at = e.target as HTMLElement | null, tag = at?.tagName, kind = tag === 'INPUT' ? (at as HTMLInputElement).type : ''
    // Fields keep every key; a slider or tick box that was just clicked only its own.
    if (tag === 'TEXTAREA' || tag === 'SELECT' || (kind && !(kind === 'range' ? !/^(Arrow|Page|Home|End)/.test(e.key) : /^(checkbox|radio)$/.test(kind) && e.code !== 'Space'))) return
    // An open menu or dialog has the keys to itself.
    if (document.querySelector('[data-ctx-menu], [aria-modal="true"], [data-studio-dialog]') || (e.target as HTMLElement | null)?.closest?.('[data-modal-id]')) return
    const mod = e.ctrlKey || e.metaKey
    const k = e.key.toLowerCase()
    // A focused knob, fader or automation lane keeps its own keys.
    const lane = (e.target as HTMLElement | null)?.closest?.('[data-auto-body]')
    if (lane && (/^(arrow|delete|backspace)/.test(k) || (mod && k === 'a') || (k === 'escape' && !fxOpen.length))) return
    if ((e.target as HTMLElement | null)?.getAttribute?.('role') === 'slider' && /^(arrow|page|home|end|delete|backspace)/.test(k)) return
    // The file explorer has its own arrows, Enter, Space and friends; undo and the like still reach the editor.
    if ((e.target as HTMLElement | null)?.closest?.('[data-fs-explorer]') && (!mod || k === 'a') && !['l', 'r', 'k', '[', ']', '=', '+', '-'].includes(k)) return
    let handled = true
    // With a take in the preview deck, Space drives the preview instead of the arrangement.
    if (e.code === 'Space' && previewingRef.current) {
      if (engine.previewPlaying) { engine.pausePreview(); setPreviewPaused(true) }
      else if (engine.previewActive) { engine.resumePreview(); setPreviewPaused(false) }
    }
    else if (e.code === 'Space') toggle()
    else if (mod && k === 'z' && !e.shiftKey) undo()
    else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) redo()
    else if (mod && k === 'a' && binListRef.current?.contains(document.activeElement)) setBinSel(binOrderRef.current)
    else if (mod && k === 'a' && trackSelRef.current.length) setTrackSel(projectRef.current.tracks.map((t) => t.id))
    else if (k === 'enter' && !mod && binSelRef.current.length && binListRef.current?.contains(document.activeElement)) { const t = takesById.get(binSelRef.current[binSelRef.current.length - 1]); if (t) placeFromBinRef.current(t) }
    else if (mod && k === 'a') setSelection(projectRef.current.tracks.flatMap((t) => t.clips.map((c) => c.id)))
    else if (mod && k === 'd' && selection.length) duplicateClips(selection)
    else if ((k === 'delete' || k === 'backspace') && e.shiftKey && selection.length) { commit(rippleDelete(projectRef.current, selection), undefined, 'Delete and close the gap'); setSelection([]) }
    else if ((k === 'delete' || k === 'backspace') && selection.length) deleteClips(selection)
    else if (mod && (k === 'c' || k === 'x') && selection.length) copySelected(selection, k === 'x')
    else if (mod && k === 'v') pasteHeld()
    else if (mod && k === 'j' && selection.length) joinSelected(selection)
    else if (mod && k === 'i') pickOthers()
    else if (k === 'q' && !mod && selection.length) lineUpClips(selection)
    else if (mod && k === 'g' && selection.length) groupSelected(selection, !e.shiftKey)
    else if (mod && k === 'e') { if (projectEnd(projectRef.current) > 0) setExportOpen({}) }
    else if (mod && k === 'l') { const at = spanOf(projectRef.current.tracks.flatMap((t) => t.clips.filter((c) => selection.includes(c.id)))); if (at) setLoop({ start: at.from, end: at.to }) }
    else if (k === 's' && e.shiftKey && !mod) commit(cutAt(projectRef.current, null, engine.position()), undefined, 'Split every track')
    else if (k === 'm' && e.shiftKey && !mod) commit(addMarker(projectRef.current, engine.position()).project, undefined, 'Add a marker')
    else if (k === 'x' && e.shiftKey && !mod) crossfadeSelected(selection)
    else if ((k === 'delete' || k === 'backspace') && trackSelRef.current.length) removeTrack(trackSelRef.current[0])
    else if (k === 's' && !mod && selection.length) splitClips(selection, engine.position())
    else if (k === 'home') { seek(0); showHead() }
    else if ((k === '=' || k === '+') && !mod) zoomTo(ppsRef.current * 1.25)
    else if (k === '-' && !mod) zoomTo(ppsRef.current / 1.25)
    else if (k === 'escape' && fxOpen.length) api.closeFx(fxOpen[fxOpen.length - 1])
    else if (k === 'escape' && previewingRef.current && !selection.length && !trackSelRef.current.length && !binSelRef.current.length) closePreview()
    else if (k === 'escape') { setSelection([]); setTrackSel([]); setBinSel([]) }
    else if (k === 'l' && !mod) toggleLoop()
    else if (k === 'x' && !mod) setDock((d) => (d === 'mixer' ? null : 'mixer'))
    else if (k === 'f' && !mod) { if (e.shiftKey) zoomSelection(); else zoomFit() }
    else if (k === 'a' && e.shiftKey && !mod) { if (projectEnd(projectRef.current) > 0) setMixOpen(true) }
    else if (k === '?') setHelp('keys')
    else if (k === 'h' && !mod) document.querySelector<HTMLElement>('[data-history-button]')?.click()
    else if (k === 't' && !mod) tapTempo()
    else if (k === 'n' && !mod) setClick((v) => !v)
    else if (k === 'r' && !mod) toggleAB()
    else if (k === 'c' && !mod && selected) compClip(selected)
    else if (k === 'k' && !mod) setTool((v) => (v === 'comp' ? 'select' : 'comp'))
    else if (!mod && !e.altKey && /^Digit[1-7]$/.test(e.code)) setTool(TOOLS[Number(e.code.slice(5)) - 1].id)
    else if (k === ',' && !mod) jumpMarker(-1)
    else if (k === '.' && !mod) jumpMarker(1)
    else if (k === 'end') { seek(projectEnd(projectRef.current)); showHead() }
    else if (k === 'm' && !mod && selection.length) toggleClipMute(selection)
    else if (e.altKey && k === 'arrowup' && trackSelRef.current.length) nudgeTracks(-1)
    else if (e.altKey && k === 'arrowdown' && trackSelRef.current.length) nudgeTracks(1)
    // Arrows move the selected clips, or the playhead with none selected: a grid step (0.1 s, or a beat for the
    // playhead, with snap off), Shift for a bar, Ctrl+Shift for a fine 10 ms. Alt+Left/Right is the app's Back and Forward.
    else if ((k === 'arrowleft' || k === 'arrowright') && !e.altKey && (!mod || e.shiftKey)) {
      const dir = k === 'arrowleft' ? -1 : 1, p = projectRef.current
      if (selection.length) moveClips(selection, dir * (mod ? 0.01 : e.shiftKey ? beatOf(p) * (p.beatsPerBar ?? 4) : snapStep || 0.1), 0)
      else { stepHead(dir, e.shiftKey, mod); showHead() }
    }
    else if ((k === 'arrowup' || k === 'arrowdown') && !mod && selection.length) moveClips(selection, 0, k === 'arrowup' ? -1 : 1)
    else if (k === ']' && !mod) cycleAlternate(1)
    else if (k === '[' && !mod) cycleAlternate(-1)
    else handled = false
    if (handled) { e.preventDefault(); e.stopPropagation() }
  })
  useEffect(() => {
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onKey])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      if (e.altKey && !e.ctrlKey) { e.preventDefault(); setLaneH((h) => Math.round(clamp(h * Math.pow(1.0015, -(e.deltaY || e.deltaX)), 40, 200))); return }
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      zoomTo(ppsRef.current * Math.pow(1.0015, -e.deltaY), Math.max(0, e.clientX - el.getBoundingClientRect().left - HEADER_W))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomTo])

  // ── Export ──
  /** Every take on the timeline, loaded. Read from what was awaited, not
   *  loadedRef - that only catches up once React re-renders. `skipFailed` leaves
   *  out takes that won't load instead of throwing. */
  const loadTimelineTakes = async (p: SmProject, skipFailed = false): Promise<Map<string, AudioBuffer>> => {
    const ids = [...new Set(p.tracks.flatMap((t) => t.clips.map((c) => c.takeId)))]
    const loads = ids.map((id) => { const t = takesById.get(id); return t ? ensureLoaded(t) : Promise.reject(new Error('Missing take')) })
    const out = new Map<string, AudioBuffer>()
    if (skipFailed) {
      const settled = await Promise.allSettled(loads)
      settled.forEach((r, i) => { if (r.status === 'fulfilled') out.set(ids[i], r.value.buffer) })
    } else {
      (await Promise.all(loads)).forEach((lt, i) => out.set(ids[i], lt.buffer))
    }
    return out
  }
  const [exportOpen, setExportOpen] = useState<{ only?: string[] } | null>(null)
  const [mixOpen, setMixOpen] = useState(false)
  const [help, setHelp] = useState<'basics' | 'keys' | null>(null)
  /** The original to mix like: the one picked to compare against, else the session's own bounce, lined up. */
  const mixReference = useMemo(() => {
    const take = refTake ?? defaultReference(session)
    return take && {
      name: take.name,
      load: async () => {
        const p = projectRef.current, buffers = await loadTimelineTakes(p, true), { buffer } = await ensureLoaded(take), found = await alignReference(p, (id) => buffers.get(id), buffer)
        const picked = p.reference?.takeId === take.id ? p.reference.offset : null, offset = found && (found.confident || picked == null) ? found.offset : picked ?? 0
        return { offset, sound: { sr: buffer.sampleRate, ch: Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, i) => buffer.getChannelData(i)) } }
      },
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refTake, session])
  /** Renders the mix and opens the form that sends it in. */
  const postMix = async (): Promise<void> => {
    const p = projectRef.current, base = p.name || 'session'
    if (exporting) return
    try {
      setExporting('Loading takes…')
      const buffers = await loadTimelineTakes(p)
      setExporting('Rendering…')
      const buf = await renderProject(p, (id) => buffers.get(id))
      const peak = peakOf(buf)
      if (peak > 1) {
        // Down to -0.3 dBFS, leaving a little room for the converter.
        const target = 10 ** (-0.3 / 20)
        const over = 20 * Math.log10(peak)
        const fit = await askFirst({ title: 'This mix is too loud and will clip', text: `It peaks ${over.toFixed(1)} dB over the top. Turned down ${(over + 0.3).toFixed(1)} dB, it fits.`, action: 'Turn it down', cancel: 'Send it as it is' })
        if (fit) scaleBuffer(buf, target / peak)
      }
      // Posts go up as MP3 where the app can encode one (smaller, and under the upload cap); WAV otherwise.
      const mp3 = canEncodeMp3()
      if (mp3) setExporting('Encoding MP3…')
      const blob = mp3 ? await encodeMp3(buf, 256) : encodeWav(buf)
      const file = new File([blob], `${base}.${mp3 ? 'mp3' : 'wav'}`, { type: blob.type })
      const remaster = p.studio?.kind === 'remaster'
      useStore.getState().openCommunityEditSubmit({
        file,
        title: base,
        kind: remaster ? 'remaster' : 'studio_edit',
        song: remaster && p.studio ? { id: p.studio.songId, name: p.studio.songName } : null,
      })
    } catch (err) {
      showAppToast(errorMessage(err, 'The mix couldn’t be made'))
    } finally {
      setExporting(null)
    }
  }

  // ── The account copy ──
  const [cloudSaving, setCloudSaving] = useState(false)
  const signedIn = useStore((s) => !!s.account)
  const saveToAccount = async (): Promise<void> => {
    if (cloudSaving) return
    setCloudSaving(true)
    const p = { ...projectRef.current, updatedAt: Date.now() }
    const kind = p.studio?.kind === 'remaster' ? 'remaster' : isBlankProject(p) ? 'blank' : 'session'
    const fields = { name: p.name || 'Untitled project', kind, song: p.studio?.songId ?? null } as const
    try {
      if (p.cloudId) {
        const { cloudId: _, ...data } = p
        await updateStudioProject(p.cloudId, { ...fields, data })
      } else {
        const rec = await createStudioProject({ ...fields, data: p })
        // Not an undo step: where the project is saved isn't an edit to it.
        setProject((cur) => ({ ...cur, cloudId: rec.id }))
      }
      showAppToast('Saved to your account', { tone: 'info' })
    } catch (err) {
      showAppToast(errorMessage(err, "Couldn't save it to your account"), { tone: 'error' })
    } finally {
      setCloudSaving(false)
    }
  }

  // ── Vocal separation ──
  // Jobs asked for from this project are polled until they finish; a finished one adds its
  // stems to the bin and swaps the vocal in for the separated take everywhere it's placed.
  const separations = project.separations
  useEffect(() => {
    if (!separations?.length) return
    let live = true
    const tick = async (): Promise<void> => {
      for (const pending of separations) {
        let sep: Separation | null = null
        try {
          sep = await getSeparation(pending.id)
        } catch (err) {
          // Busy or rate limited: leave the rest for the next round.
          if (isRateLimited(err)) return
          // A job the server no longer has (forgotten, or cleaned up) is dropped
          // rather than asked about every few seconds forever.
          if (live && err instanceof ApiError && err.status === 404) {
            setProject((cur) => ({ ...cur, separations: (cur.separations ?? []).filter((s) => s.id !== pending.id) }))
          }
          continue
        }
        if (!live || !separationDone(sep)) continue
        if (sep.status === 'failed') {
          setProject((cur) => ({ ...cur, separations: (cur.separations ?? []).filter((s) => s.id !== sep.id) }))
          showAppToast(`Couldn't separate ${pending.takeName}${sep.error ? `: ${sep.error}` : ''}`, { tone: 'error' })
          continue
        }
        const vocalUrl = stemUrl(sep, 'vocal')
        const instUrl = stemUrl(sep, 'instrumental')
        if (!vocalUrl) continue
        try {
          const vocal = await makeRemoteTake({ name: `${pending.takeName} (vocal)`, url: vocalUrl, kind: 'take', separation: { id: sep.id, stem: 'vocal' } })
          const inst = instUrl ? describeRemoteTake({ name: `${pending.takeName} (instrumental)`, url: instUrl, kind: 'take', separation: { id: sep.id, stem: 'instrumental' } }, sep.duration) : null
          if (!live) return
          const cur = projectRef.current
          if (!(cur.separations ?? []).some((s) => s.id === sep.id)) continue
          commit(applySeparation(cur, pending, vocal, inst))
          showAppToast(`${pending.takeName}: vocal separated`, { tone: 'info' })
        } catch {
          // The stem didn't load this time; the next round tries again.
        }
      }
    }
    void tick()
    const t = setInterval(() => void tick(), 6000)
    return () => { live = false; clearInterval(t) }
  }, [separations, commit])
  const separateTake = async (take: Take): Promise<void> => {
    const p = projectRef.current
    const source = takeSource(p, take)
    if (!source) return
    try {
      const sep = await requestSeparation({ ...source, song: p.studio?.songId ?? null })
      if (sep.status === 'failed') throw new Error(sep.error ?? 'The separation failed')
      setProject((cur) => ({ ...cur, separations: [...(cur.separations ?? []).filter((s) => s.takeId !== take.id), { id: sep.id, takeId: take.id, takeName: take.name }] }))
      if (!separationDone(sep)) showAppToast(sep.position ? `Separating ${take.name} (number ${sep.position} in line)` : `Separating ${take.name}…`, { tone: 'info' })
    } catch (err) {
      showAppToast(errorMessage(err, "Couldn't start the separation"), { tone: 'error' })
    }
  }
  const exportTake = (take: Take): void => {
    void ensureLoaded(take).then((lt) => downloadBlob(encodeWav(lt.buffer), `${take.name}.wav`)).catch((err) => showAppToast(errorMessage(err, 'That take didn’t load')))
  }
  const exportProject = (): void => {
    const p = projectRef.current
    downloadBlob(new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' }), `${p.name || 'session'}.session.json`)
  }

  // The take in the preview deck stays there (paused) after it ends, until it's closed or another is picked.
  const togglePreview = useStableCallback((take: Take): void => {
    if (previewingRef.current === take.id) {
      if (engine.previewPlaying) { engine.pausePreview(); setPreviewPaused(true) }
      else if (engine.previewActive) { engine.resumePreview(); setPreviewPaused(false) }
      return
    }
    if (engine.playing) pause()
    engine.stopPreview()
    setPreviewing(take.id)
    setPreviewPaused(false)
    void ensureLoaded(take).then((lt) => {
      if (previewingRef.current !== take.id) return
      engine.playPreview(lt.buffer, () => { if (previewingRef.current === take.id) setPreviewPaused(true) })
    }).catch(() => { if (previewingRef.current === take.id) setPreviewing(null) })
  })
  const selectedBinTakes = (): Take[] => binSelRef.current.map((id) => takesById.get(id)).filter((t): t is Take => !!t)
  // Acting on a take that's part of a multi-selection acts on the whole selection.
  const binGroup = (take: Take): Take[] => (binSelRef.current.length > 1 && binSelRef.current.includes(take.id) ? selectedBinTakes() : [take])
  const placeFromBin = useStableCallback((take: Take) => {
    const group = binGroup(take).filter((t) => t.kind !== 'bounce')
    placeTakes((group.length ? group : [take]).map((t) => ({ take: t, trackIdx: null, at: null })))
  })
  placeFromBinRef.current = placeFromBin
  const selectBinTake = useStableCallback((takeId: string, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => {
    const cur = binSelRef.current
    const order = binOrderRef.current
    if (e.ctrlKey || e.metaKey) setBinSel(cur.includes(takeId) ? cur.filter((id) => id !== takeId) : [...cur, takeId])
    else if (e.shiftKey && cur.length) {
      const anchor = cur[cur.length - 1]
      const a = order.indexOf(anchor), b = order.indexOf(takeId)
      if (a < 0 || b < 0) { setBinSel([takeId]); return }
      const range = order.slice(Math.min(a, b), Math.max(a, b) + 1)
      setBinSel([...cur.filter((id) => !range.includes(id)), ...range.filter((id) => id !== anchor), anchor])
    } else setBinSel(cur.length === 1 && cur[0] === takeId ? cur : [takeId])
  })
  const binDragIds = useStableCallback((takeId: string): string[] => (binSelRef.current.length > 1 && binSelRef.current.includes(takeId) ? binSelRef.current : [takeId]))
  const referenceFromBin = useStableCallback((take: Take) => setReference(take.id))
  const togglePreviewLoop = (): void => { engine.setPreviewLoop(!previewLoop); setPreviewLoop(!previewLoop) }
  const setPreviewVol = (v: number): void => { engine.setPreviewVolume(v); setPreviewVolume(v) }
  const previewTake = previewing ? takesById.get(previewing) : undefined

  // ── Take folders ──
  const toggleFolder = useCallback((id: string) => setClosedFolders((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n }), [])
  const renameFolder = useCallback((id: string, name: string) => {
    const p = projectRef.current
    setLive({ ...p, folders: (p.folders ?? []).map((f) => (f.id === id ? { ...f, name } : f)) })
  }, [setLive])
  // M and S on a folder act on all its lanes: on unless every lane already is.
  const folderToggle = useCallback((id: string, key: 'muted' | 'solo') => {
    const p = projectRef.current
    const on = !p.tracks.filter((t) => t.folder === id).every((t) => t[key])
    const other = key === 'muted' ? 'solo' : 'muted'
    commit({ ...p, tracks: p.tracks.map((t) => (t.folder === id ? { ...t, [key]: on, [other]: on ? false : t[other] } : t)) })
  }, [commit])
  const folderMute = useCallback((id: string) => folderToggle(id, 'muted'), [folderToggle])
  const folderSolo = useCallback((id: string) => folderToggle(id, 'solo'), [folderToggle])
  const openFolderMenu = useCallback((folderId: string, e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setFolderMenu({ folderId, x: e.clientX, y: e.clientY })
  }, [])
  // Clicking a stretch of the comp lane selects the clip it comes from.
  const onCompClipDown = useCallback((e: React.PointerEvent, clipId: string) => {
    if (e.button !== 0) return
    e.stopPropagation()
    if (e.shiftKey || e.ctrlKey || e.metaKey) setSelection((cur) => (cur.includes(clipId) ? cur.filter((id) => id !== clipId) : [...cur, clipId]))
    else setSelected(clipId)
  }, [setSelected])

  const renderFolderMenu = (): JSX.Element | null => {
    const m = folderMenu
    const p = projectRef.current
    const folder = m ? (p.folders ?? []).find((f) => f.id === m.folderId) : undefined
    if (!m || !folder) return null
    const lanes = p.tracks.filter((t) => t.folder === folder.id)
    const clips = lanes.flatMap((t) => t.clips)
    const open = !closedFolders.has(folder.id)
    const addLane = (): void => {
      let last = -1
      p.tracks.forEach((t, i) => { if (t.folder === folder.id) last = i })
      const t: SmTrack = { id: uid(), name: `Vocals ${lanes.length + 1}`, gain: 1, muted: false, solo: false, clips: [], folder: folder.id }
      commit({ ...p, tracks: [...p.tracks.slice(0, last + 1), t, ...p.tracks.slice(last + 1)] })
      setClosedFolders((cur) => { if (!cur.has(folder.id)) return cur; const n = new Set(cur); n.delete(folder.id); return n })
    }
    const deleteAll = (): void => {
      const gone = new Set(lanes.map((t) => t.id))
      commit({ ...p, tracks: p.tracks.filter((t) => !gone.has(t.id)) })
      setTrackSel((cur) => cur.filter((id) => !gone.has(id)))
      setSelection((cur) => cur.filter((id) => !clips.some((c) => c.id === id)))
    }
    return (
      <ContextMenu
        x={m.x}
        y={m.y}
        title={folder.name || 'Take folder'}
        subtitle={`${lanes.length} lane${lanes.length === 1 ? '' : 's'} · ${clips.length} take${clips.length === 1 ? '' : 's'}`}
        onClose={() => setFolderMenu(null)}
        items={[
          { icon: Pencil, label: 'Rename', onSelect: () => setTimeout(() => { const el = document.querySelector<HTMLInputElement>(`[data-folder-name="${folder.id}"]`); el?.focus(); el?.select() }) },
          { icon: open ? ChevronDown : ChevronRight, label: open ? 'Fold to the comp lane' : 'Show the take lanes', onSelect: () => toggleFolder(folder.id) },
          { icon: Plus, label: 'Add a take lane', onSelect: addLane },
          clips.length > 0 && { icon: SquareDashedMousePointer, label: `Select its clips (${clips.length})`, onSelect: () => setSelection(clips.map((c) => c.id)) },
          lanes.length > 0 && { icon: SlidersHorizontal, label: `Effects on all ${lanes.length} lane${lanes.length === 1 ? '' : 's'}…`, separatorBefore: true, onSelect: () => setFxPop({ ids: lanes.map((t) => t.id), folderId: folder.id, anchor: null, ...fxPlace(m.x, m.y) }) },
          lanes.length > 0 && fxClipboard.held && { icon: ClipboardPaste, label: `Paste effects from ${fxClipboard.held.from} to all its lanes`, onSelect: () => pasteLaneFx(lanes.map((t) => t.id)) },
          lanes.some(hasEffects) && {
            icon: RotateCcw,
            label: 'Clear effects on all its lanes',
            onSelect: () => {
              for (const t of lanes) for (const pl of t.plugins ?? []) closePlugin(t.id, pl.id)
              commit({ ...p, tracks: p.tracks.map((t) => (t.folder === folder.id ? { ...t, fx: undefined, chain: undefined, plugins: undefined, rack: undefined, auto: withoutFxAuto(t.auto) } : t)) })
            },
          },
          'divider',
          { icon: FolderMinus, label: 'Ungroup (keep the lanes)', onSelect: () => commit(ungroupFolder(p, folder.id)) },
          { icon: Trash2, label: `Delete the folder and its ${lanes.length} lane${lanes.length === 1 ? '' : 's'}`, danger: true, onSelect: deleteAll },
        ]}
      />
    )
  }

  const renderTrackMenu = (): JSX.Element | null => {
    const m = trackMenu
    const p = projectRef.current
    const idx = m ? p.tracks.findIndex((t) => t.id === m.trackId) : -1
    if (!m || idx < 0) return null
    const track = p.tracks[idx]
    const group = trackSel.includes(track.id) && trackSel.length > 1 ? p.tracks.filter((t) => trackSel.includes(t.id)) : [track]
    const ids = new Set(group.map((t) => t.id))
    const many = group.length > 1
    const what = many ? `${group.length} tracks` : 'track'
    const clips = group.flatMap((t) => t.clips)
    const newTrack = (): SmTrack => ({ id: uid(), name: `Track ${p.tracks.length + 1}`, gain: 1, muted: false, solo: false, clips: [], ...(track.folder ? { folder: track.folder } : {}) })
    const insertAt = (at: number): void => {
      const t = newTrack()
      commit({ ...p, tracks: [...p.tracks.slice(0, at), t, ...p.tracks.slice(at)] })
      setTrackSel([t.id])
    }
    const move = (dir: -1 | 1): void => nudgeTracks(dir, [track.id])
    const foldable = group.filter((t) => !isBeatTrack(t))
    const toFolder = (): void => {
      const { project: next, folderId } = groupIntoFolder(p, foldable.map((t) => t.id), 'Takes')
      if (!folderId) return
      commit(next)
      setTimeout(() => { const el = document.querySelector<HTMLInputElement>(`[data-folder-name="${folderId}"]`); el?.focus(); el?.select() })
    }
    const inFolder = group.filter((t) => t.folder)
    const outOfFolder = (): void => commit({ ...p, tracks: p.tracks.map((t) => { if (!ids.has(t.id) || !t.folder) return t; const { folder: _, ...rest } = t; return rest }) })
    const duplicate = (): void => {
      const copies: string[] = []
      const tracks = p.tracks.flatMap((t) => {
        if (!ids.has(t.id)) return [t]
        const { role: _role, ...rest } = t
        const copy: SmTrack = { ...copyStrip(rest), name: `${t.name} copy`, solo: false, clips: t.clips.map((c) => ({ ...c, id: uid() })) }
        copies.push(copy.id)
        return [t, copy]
      })
      commit({ ...p, tracks })
      setTrackSel(copies)
    }
    const exportTracks = (): void => {
      setExportOpen({ only: group.map((t) => t.id) })
    }
    return (
      <ContextMenu
        x={m.x}
        y={m.y}
        title={many ? `${group.length} tracks` : track.name}
        subtitle={`${clips.length} clip${clips.length === 1 ? '' : 's'}${many ? '' : ` · ${dbOf(track.gain).toFixed(1)} dB`}`}
        onClose={() => setTrackMenu(null)}
        items={[
          !many && { icon: Pencil, label: 'Rename', onSelect: () => setTimeout(() => { const el = document.querySelector<HTMLInputElement>(`[data-track-name="${track.id}"]`); el?.focus(); el?.select() }) },
          { icon: track.muted ? Volume2 : VolumeX, label: `${track.muted ? 'Unmute' : 'Mute'}${many ? ` ${what}` : ''}`, onSelect: () => updateTrack(track.id, { muted: !track.muted }) },
          { icon: Headphones, label: `${track.solo ? 'Unsolo' : 'Solo'}${many ? ` ${what}` : ''}`, active: track.solo, onSelect: () => updateTrack(track.id, { solo: !track.solo }) },
          { icon: Palette, label: 'Color', children: swatches((c) => updateTrack(track.id, { color: c }), many ? undefined : track.color) },
          track.gain !== 1 && { icon: RotateCcw, label: `Reset volume${many ? 's' : ''} to 0 dB`, onSelect: () => updateTrack(track.id, { gain: 1 }) },
          { icon: SlidersHorizontal, label: many ? `Effects on ${what}…` : 'Effects…', separatorBefore: true, onSelect: () => setFxPop({ ids: group.map((t) => t.id), anchor: null, ...fxPlace(m.x, m.y) }) },
          !many && { icon: Copy, label: 'Copy effects', disabled: !hasEffects(track), onSelect: () => copyLaneFx(track.id) },
          fxClipboard.held && { icon: ClipboardPaste, label: `Paste effects from ${fxClipboard.held.from}${many ? ` to ${what}` : ''}`, onSelect: () => pasteLaneFx(group.map((t) => t.id)) },
          group.some(hasEffects) && {
            icon: RotateCcw,
            label: `Clear effects${many ? ` on ${what}` : ''}`,
            onSelect: () => {
              for (const id of trackSelRef.current.includes(track.id) ? trackSelRef.current : [track.id]) {
                for (const pl of projectRef.current.tracks.find((t) => t.id === id)?.plugins ?? []) closePlugin(id, pl.id)
              }
              commit({ ...p, tracks: p.tracks.map((t) => (ids.has(t.id) ? { ...t, fx: undefined, chain: undefined, plugins: undefined, rack: undefined, auto: withoutFxAuto(t.auto) } : t)) }, undefined, `Clear effects on ${many ? what : track.name}`)
            },
          },
          'divider',
          clips.length > 0 && { icon: SquareDashedMousePointer, label: `Select clips (${clips.length})`, onSelect: () => setSelection(clips.map((c) => c.id)) },
          { icon: CopyPlus, label: `Duplicate ${what}`, onSelect: duplicate },
          !many && { icon: ArrowUp, label: 'Move up', disabled: idx === 0, onSelect: () => move(-1) },
          !many && { icon: ArrowDown, label: 'Move down', disabled: idx === p.tracks.length - 1, onSelect: () => move(1) },
          !many && { icon: Plus, label: 'Add track above', onSelect: () => insertAt(idx) },
          !many && { icon: Plus, label: 'Add track below', onSelect: () => insertAt(idx + 1) },
          foldable.length > 0 && { icon: FolderPlus, label: `Put ${foldable.length > 1 ? `${foldable.length} tracks` : 'track'} in a take folder`, separatorBefore: true, onSelect: toFolder },
          inFolder.length > 0 && { icon: FolderMinus, label: `Take ${inFolder.length > 1 ? `${inFolder.length} tracks` : 'track'} out of the folder`, onSelect: outOfFolder },
          'divider',
          clips.length > 0 && { icon: FileDown, label: many ? `Export ${group.length} tracks…` : 'Export the track…', disabled: !!exporting, onSelect: exportTracks },
          clips.length > 0 && { icon: Eraser, label: `Clear clips (${clips.length})`, danger: true, onSelect: () => commit({ ...p, tracks: p.tracks.map((t) => (ids.has(t.id) ? { ...t, clips: [] } : t)) }) },
          { icon: Trash2, label: `Delete ${what}`, kbd: ['Del'], danger: true, onSelect: () => removeTrack(track.id) },
        ]}
      />
    )
  }

  const sendToItem = (takeIds: string[]): ContextMenuItem => {
    const p = projectRef.current
    const cats = p.takeCategories ?? []
    const current = new Set(takeIds.map((id) => p.takeCategory?.[id] ?? null))
    const only = current.size === 1 ? [...current][0] : undefined
    return {
      icon: FolderInput,
      label: 'Send to category',
      children: [
        ...cats.map((c, i) => ({ label: c.name, icon: CategoryDot(i), checked: only === c.id, onSelect: () => sendToCategory(takeIds, c.id) })),
        cats.length > 0 && 'divider',
        { label: 'No category', checked: only === null, disabled: only === null, onSelect: () => sendToCategory(takeIds, null) },
        'divider',
        { icon: FolderPlus, label: 'New category…', onSelect: () => addCategory(takeIds) },
      ],
    }
  }

  const renderCatMenu = (): JSX.Element | null => {
    const m = catMenu
    const p = projectRef.current
    const cats = p.takeCategories ?? []
    const i = m ? cats.findIndex((c) => c.id === m.catId) : -1
    if (!m || i < 0) return null
    const cat = cats[i]
    const members = session.takes.filter((t) => p.takeCategory?.[t.id] === cat.id)
    const placeable = members.filter((t) => t.kind !== 'bounce')
    return (
      <ContextMenu
        x={m.x}
        y={m.y}
        title={cat.name}
        subtitle={`${members.length} take${members.length === 1 ? '' : 's'}`}
        onClose={() => setCatMenu(null)}
        items={[
          members.length > 0 && { icon: SquareDashedMousePointer, label: `Select all (${members.length})`, onSelect: () => setBinSel(members.map((t) => t.id)) },
          placeable.length > 0 && { icon: Wand2, label: `Place all where recorded (${placeable.length})`, onSelect: () => placeTakes(placeable.map((t) => ({ take: t, trackIdx: null, at: null }))) },
          'divider',
          { icon: Pencil, label: 'Rename', onSelect: () => setRenamingCat(cat.id) },
          { icon: ArrowUp, label: 'Move up', disabled: i === 0, onSelect: () => moveCategory(cat.id, -1) },
          { icon: ArrowDown, label: 'Move down', disabled: i === cats.length - 1, onSelect: () => moveCategory(cat.id, 1) },
          { icon: FolderPlus, label: 'New category', onSelect: () => addCategory() },
          'divider',
          { icon: Trash2, label: 'Delete category', danger: true, onSelect: () => deleteCategory(cat.id) },
        ]}
      />
    )
  }

  const renderTakeMenu = (): JSX.Element | null => {
    const m = takeMenu
    const take = m ? takesById.get(m.takeId) : undefined
    if (!m || !take) return null
    const p = projectRef.current
    const clip = m.clipId ? findClip(p, m.clipId)?.clip : undefined
    const clipSel = clip ? (selection.includes(clip.id) ? selection : [clip.id]) : []
    const many = clipSel.length > 1 ? ` ${clipSel.length} clips` : ' clip'
    const onTimeline = p.tracks.flatMap((t) => t.clips).filter((c) => c.takeId === take.id)
    const original = scannedNames.get(take.id) ?? take.name
    const renamed = take.name !== original
    const sounding = previewing === take.id && !previewPaused
    const isRef = p.reference?.takeId === take.id
    const group = !clip && binSel.length > 1 && binSel.includes(take.id) ? selectedBinTakes() : null
    if (group) {
      const placeable = group.filter((t) => t.kind !== 'bounce')
      const ids = new Set(group.map((t) => t.id))
      const groupClips = p.tracks.flatMap((t) => t.clips).filter((c) => ids.has(c.takeId))
      const renamedOnes = group.filter((t) => t.name !== (scannedNames.get(t.id) ?? t.name))
      const len = group.reduce((a, t) => a + (t.duration ?? 0), 0)
      const n = placeable.length
      return (
        <ContextMenu
          x={m.x}
          y={m.y}
          title={`${group.length} takes`}
          subtitle={`${formatTime(len)} total`}
          onClose={() => setTakeMenu(null)}
          items={[
            { icon: sounding ? Pause : Play, label: sounding ? `Pause ${take.name}` : `Preview ${take.name}`, onSelect: () => togglePreview(take) },
            'divider',
            n > 0 && { icon: Wand2, label: `Place ${n} where recorded`, kbd: ['Enter'], onSelect: () => placeTakes(placeable.map((t) => ({ take: t, trackIdx: null, at: null }))) },
            n > 0 && { icon: Plus, label: `Place ${n} at playhead`, onSelect: () => { const at = engine.position(), first = Math.min(...placeable.map((t) => t.position ?? 0)); placeTakes(placeable.map((t) => ({ take: t, trackIdx: null, at: at + (t.position ?? first) - first })), true) } },
            n > 0 && { icon: Plus, label: `Place ${n} on new tracks`, onSelect: () => placeTakes(placeable.map((t, i) => ({ take: t, trackIdx: p.tracks.length + i, at: null }))) },
            groupClips.length > 0 && { icon: SquareDashedMousePointer, label: `Select on timeline (${groupClips.length})`, onSelect: () => { setSelection(groupClips.map((c) => c.id)); seek(Math.min(...groupClips.map((c) => c.start))) } },
            groupClips.length > 0 && { icon: Trash2, label: `Remove from timeline (${groupClips.length})`, danger: true, onSelect: () => deleteClips(groupClips.map((c) => c.id)) },
            'divider',
            renamedOnes.length > 0 && { icon: RotateCcw, label: `Restore original names (${renamedOnes.length})`, onSelect: () => { const names = { ...(p.takeNames ?? {}) }; for (const t of renamedOnes) delete names[t.id]; commit({ ...p, takeNames: names }) } },
            sendToItem(group.map((t) => t.id)),
            { icon: ClipboardCopy, label: 'Copy names', onSelect: () => void navigator.clipboard.writeText(group.map((t) => t.name).join('\n')).catch(() => {}) },
            { icon: FileDown, label: `Export ${group.length} as WAV`, onSelect: () => { for (const t of group) exportTake(t) } },
            'divider',
            { icon: X, label: 'Clear selection', kbd: ['Esc'], onSelect: () => setBinSel([]) },
          ]}
        />
      )
    }
    const ofTake: ContextMenuEntry[] = [
      { icon: sounding ? Pause : Play, label: sounding ? 'Pause preview' : previewing === take.id ? 'Resume preview' : 'Preview', onSelect: () => togglePreview(take) },
      take.kind === 'bounce'
        ? { icon: Layers, label: isRef ? 'Stop using as reference' : 'Use as reference', checked: isRef, onSelect: () => setReference(isRef ? null : take.id) }
        : { icon: Wand2, label: take.position != null ? 'Place where it was recorded' : 'Place on the timeline', onSelect: () => placeTake(take, null, null) },
      take.kind !== 'bounce' && { icon: Plus, label: 'Place at playhead', onSelect: () => placeTake(take, null, engine.position(), true) },
      take.kind !== 'bounce' && { icon: Plus, label: 'Place on a new track', onSelect: () => placeTake(take, p.tracks.length, null) },
      !clip && onTimeline.length > 0 && { icon: SquareDashedMousePointer, label: `Select on timeline (${onTimeline.length})`, onSelect: () => { setSelection(onTimeline.map((c) => c.id)); seek(Math.min(...onTimeline.map((c) => c.start))) } },
      !clip && onTimeline.length > 0 && { icon: Trash2, label: `Remove from timeline (${onTimeline.length})`, danger: true, onSelect: () => deleteClips(onTimeline.map((c) => c.id)) },
      'divider',
      { icon: Pencil, label: 'Rename…', kbd: clip ? undefined : ['F2'], onSelect: () => setRenaming({ takeId: take.id, where: clip ? 'inspector' : 'bin' }) },
      renamed && { icon: RotateCcw, label: 'Restore original name', onSelect: () => renameTake(take.id, '') },
      sendToItem([take.id]),
      { icon: ClipboardCopy, label: 'Copy name', onSelect: () => void navigator.clipboard.writeText(take.name).catch(() => {}) },
      { icon: FileDown, label: 'Export as WAV', onSelect: () => exportTake(take) },
      signedIn && !!takeSource(p, take) && take.kind !== 'beat' && (() => {
        const waiting = (p.separations ?? []).some((s) => s.takeId === take.id)
        return {
          icon: MicVocal,
          label: waiting ? 'Separating vocals…' : 'Separate vocals',
          disabled: waiting,
          trailing: waiting ? undefined : 'server',
          onSelect: () => void separateTake(take),
        }
      })(),
      take.imported && 'divider',
      take.imported && {
        icon: Trash2,
        label: 'Remove from project',
        danger: true,
        onSelect: () => {
          if (previewingRef.current === take.id) closePreview()
          setBinSel((cur) => cur.filter((id) => id !== take.id))
          commit(removeImport(projectRef.current, take.id))
          if (onTimeline.length) showAppToast(`Removed ${take.name} and its ${onTimeline.length} clip${onTimeline.length === 1 ? '' : 's'}`, { tone: 'info', action: { label: 'Undo', onClick: undo } })
        },
      },
    ]
    return (
      <ContextMenu
        x={m.x}
        y={m.y}
        title={take.name}
        subtitle={[renamed ? original : null, take.duration != null ? formatTime(take.duration) : null, take.position != null ? `recorded @ ${formatTime(take.position)}` : null].filter(Boolean).join(' · ')}
        onClose={() => setTakeMenu(null)}
        items={[
          clip && { icon: clip.muted ? Volume2 : VolumeX, label: `${clip.muted ? 'Unmute' : 'Mute'}${many}`, kbd: ['M'], onSelect: () => toggleClipMute(clipSel) },
          clip && { icon: Rewind, label: `${clip.reversed ? 'Play forwards' : 'Reverse'}${many}`, active: !!clip.reversed, onSelect: () => reverseClips(clipSel) },
          clip && {
            icon: Gauge,
            label: `Speed & pitch${many}`,
            trailing: retimeLabel(clip) || undefined,
            children: [
              { label: 'Slowed (80%)', checked: clipSpeed(clip) === 0.8 && !clip.keepPitch, onSelect: () => retimeClips(clipSel, { speed: 0.8, keepPitch: false }) },
              { label: 'Sped up (125%)', checked: clipSpeed(clip) === 1.25 && !clip.keepPitch, onSelect: () => retimeClips(clipSel, { speed: 1.25, keepPitch: false }) },
              { label: 'Half speed, same pitch', checked: clipSpeed(clip) === 0.5 && !!clip.keepPitch, onSelect: () => retimeClips(clipSel, { speed: 0.5, keepPitch: true }) },
              { label: 'Double speed, same pitch', checked: clipSpeed(clip) === 2 && !!clip.keepPitch, onSelect: () => retimeClips(clipSel, { speed: 2, keepPitch: true }) },
              { label: `Fit to ${((n) => (n < 1 ? (n === 0.5 ? 'half a bar' : 'a beat') : `${n} bar${n > 1 ? 's' : ''}`))(barsNear(clip.length, beatLen * (p.beatsPerBar ?? 4)))}, same pitch`, disabled: !beatLen, hint: beatLen ? undefined : 'Set the tempo first', onSelect: () => fitToBars(clipSel) },
              { label: 'Pitch up a semitone', separatorBefore: true, onSelect: () => retimeClips(clipSel, (c) => ({ pitch: (c.pitch ?? 0) + 1 })) },
              { label: 'Pitch down a semitone', onSelect: () => retimeClips(clipSel, (c) => ({ pitch: (c.pitch ?? 0) - 1 })) },
              {
                icon: Pencil,
                label: 'Custom…',
                separatorBefore: true,
                panel: ({ close }) => <RetimePanel clip={clip} onApply={(patch) => { retimeClips(clipSel, patch); close() }} />,
              },
              { icon: RotateCcw, label: 'Normal speed and pitch', disabled: !retimeLabel(clip), onSelect: () => retimeClips(clipSel, { speed: 1, pitch: 0, keepPitch: false }) },
            ],
          },
          clip && {
            icon: SlidersHorizontal,
            label: 'Clip',
            children: [
              { icon: Pencil, label: 'Name this clip…', panel: ({ close }) => <div className="w-[200px] p-2"><RenameInput value={clip.name ?? take.name} onDone={(v) => { if (v != null) nameSelected(clipSel, v === take.name ? '' : v); close() }} /></div> },
              { icon: AudioLines, label: 'Loudest moment to -1 dB', separatorBefore: true, onSelect: () => levelSelected(clipSel, false) },
              { icon: AudioLines, label: 'Make them equally loud', disabled: clipSel.length < 2, onSelect: () => levelSelected(clipSel, true) },
              { icon: Eraser, label: 'Take out the silence', onSelect: () => stripSelected(clipSel) },
              { icon: Grid3x3, label: 'Line up with the grid', kbd: ['Q'], separatorBefore: true, disabled: !beatLen, hint: beatLen ? undefined : 'Set the tempo first', onSelect: () => lineUpClips(clipSel) },
              { icon: Blend, label: 'Crossfade', kbd: ['Shift', 'X'], disabled: clipSel.length < 2, onSelect: () => crossfadeSelected(clipSel) },
              { icon: Combine, label: 'Join', kbd: ['Ctrl', 'J'], disabled: clipSel.length < 2, onSelect: () => joinSelected(clipSel) },
              clip.group
                ? { icon: Unlink2, label: 'Ungroup', kbd: ['Ctrl', 'Shift', 'G'], onSelect: () => groupSelected(clipSel, false) }
                : { icon: Link2, label: 'Group: move and select as one', kbd: ['Ctrl', 'G'], disabled: clipSel.length < 2, onSelect: () => groupSelected(clipSel, true) },
              { icon: ClipboardCopy, label: 'Copy', kbd: ['Ctrl', 'C'], separatorBefore: true, onSelect: () => copySelected(clipSel) },
              { icon: Trash2, label: 'Delete and close the gap', kbd: ['Shift', 'Del'], onSelect: () => { commit(rippleDelete(projectRef.current, clipSel), undefined, 'Delete and close the gap'); setSelection([]) } },
            ],
          },
          clip && {
            icon: Sparkles,
            label: 'Make from it',
            children: [
              ...([['half a bar', 0.5], ['one bar', 1], ['two bars', 2]] as const).map(([n, bars]) => ({ label: `Swell into it, ${beatLen ? n : `${bars * 2} s`}`, disabled: clip.start <= 0, onSelect: () => makeThrow(clip, { kind: 'swell', seconds: beatLen ? bars * beatLen * (p.beatsPerBar ?? 4) : bars * 2 }) })),
              ...([['every half beat', 0.5], ['every beat', 1], ['every 1½ beats', 1.5]] as const).map(([n, beats], i) => ({ label: `Echo its last word, ${beatLen ? n : `every ${beats * 0.5} s`}`, separatorBefore: !i, onSelect: () => makeThrow(clip, { kind: 'echo', seconds: beats * (beatLen || 0.5) }) })),
              { icon: Combine, label: `Bounce${many} with effects`, separatorBefore: true, onSelect: () => bounceSelected(clipSel, clipSel.length > 1 ? 'Bounce' : `${clip.name ?? take.name} bounce`) },
            ],
          },
          clip && { icon: Palette, label: 'Color', children: swatches((c) => colorSelected(clipSel, c), clip.color) },
          clip && { icon: Scissors, label: `Split${many} at playhead`, kbd: ['S'], onSelect: () => splitClips(clipSel, engine.position()) },
          clip && { icon: Copy, label: `Duplicate${many}`, kbd: ['Ctrl', 'D'], onSelect: () => duplicateClips(clipSel) },
          clip && {
            icon: SquareDashedMousePointer,
            label: 'Pick more',
            children: [
              { label: `Every clip of this take (${onTimeline.length})`, disabled: onTimeline.length < 2, onSelect: () => setSelection(onTimeline.map((c) => c.id)) },
              { label: 'All after it on this track', onSelect: () => setSelection(findClip(p, clip.id)!.track.clips.filter((c) => c.start >= clip.start - 1e-6).map((c) => c.id)) },
              { label: 'All after it on every track', onSelect: () => setSelection(p.tracks.flatMap((t) => t.clips).filter((c) => c.start >= clip.start - 1e-6).map((c) => c.id)) },
              { label: 'All the others instead', kbd: ['Ctrl', 'I'], separatorBefore: true, onSelect: pickOthers },
            ],
          },
          clip && { icon: Repeat, label: 'Loop this clip', onSelect: () => setLoop({ start: clip.start, end: clip.start + clip.length }) },
          clip && { icon: Trash2, label: `Delete${many}`, kbd: ['Del'], danger: true, onSelect: () => deleteClips(clipSel) },
          ...(clip ? ['divider' as const, { icon: FileAudio2, label: 'Its take', children: ofTake }] : ofTake),
        ]}
      />
    )
  }

  const tempoItems = (): ContextMenuItem[] => {
    const p = projectRef.current, bpm = (v: number, what: string): void => commit({ ...p, bpm: Math.round(v * 1000) / 1000 }, undefined, what)
    return [
      { icon: Hand, label: 'Tap it', kbd: ['T'], keepOpen: true, onSelect: tapTempo },
      { icon: Activity, label: 'Detect it from the beat', disabled: !hasBeatClip || detecting, hint: hasBeatClip ? undefined : 'Put the beat on its lane first', onSelect: () => void detectGrid() },
      { icon: Flag, label: 'Make the playhead bar 1', disabled: !p.bpm, onSelect: setBar1AtPlayhead },
      { label: 'Half the tempo', disabled: !p.bpm || p.bpm < 60, separatorBefore: true, onSelect: () => bpm(p.bpm! / 2, 'Half the tempo') },
      { label: 'Double the tempo', disabled: !p.bpm || p.bpm > 150, onSelect: () => bpm(p.bpm! * 2, 'Double the tempo') },
      { label: 'Beats in a bar', trailing: String(p.beatsPerBar ?? 4), children: [2, 3, 4, 5, 6, 7].map((n) => ({ label: String(n), checked: (p.beatsPerBar ?? 4) === n, onSelect: () => commit({ ...p, beatsPerBar: n === 4 ? undefined : n }) })) },
    ]
  }
  const startDockResize = (e: React.PointerEvent): void => {
    if (e.button !== 0) return
    e.preventDefault()
    const y0 = e.clientY, h0 = dockH
    let h = h0
    const move = (ev: PointerEvent): void => { h = clamp(h0 + y0 - ev.clientY, 250, Math.max(250, window.innerHeight - 330)); setDockH(h) }
    const up = (): void => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); try { localStorage.setItem('sm-dock-h', String(Math.round(h))) } catch { /* storage off */ } }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  // ── Layout ──
  const end = projectEnd(project)
  const [viewW, setViewW] = useState(1200)
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const look = (): void => shown.look(el, ppsRef.current)
    const ro = new ResizeObserver(() => { setViewW(el.clientWidth); setColumnH(el.parentElement!.clientHeight); look() })
    ro.observe(el)
    ro.observe(el.parentElement!)
    el.addEventListener('scroll', look, { passive: true })
    return () => { ro.disconnect(); el.removeEventListener('scroll', look) }
  }, [shown])
  const contentW = Math.max(viewW - HEADER_W, (end + 60) * pps)
  const placedIds = useMemo(() => new Set(usedTakeIds), [usedTakeIds])
  const sel = selected ? findClip(project, selected) : null
  const selAlts = sel ? alternatesOf(project, sel.clip.id) : []
  const loop = project.loop ?? null

  const bounceTakes = session.takes.filter((t) => t.kind === 'bounce')
  const bq = binQuery.trim().toLowerCase()
  const binTakes = session.takes.filter((t) => !bq || t.name.toLowerCase().includes(bq) || (scannedNames.get(t.id) ?? '').toLowerCase().includes(bq))
  const beats = binTakes.filter((t) => t.kind === 'beat')
  const categories = project.takeCategories ?? []
  const catOf = (t: Take): string | null => { const c = project.takeCategory?.[t.id]; return c && categories.some((x) => x.id === c) ? c : null }
  // The beat keeps its own section; any other take in a category is listed there instead.
  const arranged = (list: Take[], flat = true): { title: string | null; takes: Take[] }[] => arrangeTakes(list, flat ? { ...binView, group: 'none' } : binView, heard.facts, heard.notes, (id) => placedIds.has(id))
  const listed = (list: Take[]): Take[] => arranged(list).flatMap((g) => g.takes)
  const vocalGroups = arranged(binTakes.filter((t) => (t.kind === 'take' || t.kind === 'other') && !t.imported && !catOf(t)), false)
  const vocals = vocalGroups.flatMap((g) => g.takes)
  const yours = listed(binTakes.filter((t) => t.imported && !catOf(t)))
  const byCat = categories.map((c) => ({ cat: c, takes: listed(binTakes.filter((t) => t.kind !== 'beat' && catOf(t) === c.id)) }))
  const bounces = binTakes.filter((t) => t.kind === 'bounce' && !catOf(t))
  binOrderRef.current = [...beats, ...byCat.flatMap((g) => (closedCats.has(g.cat.id) ? [] : g.takes)), ...vocals, ...yours, ...(showBounces ? bounces : [])].map((t) => t.id)
  /** Some sessions (Logic's, mostly) don't say where in the song a take was recorded. */
  const knowsPlaces = session.takes.some((t) => t.kind === 'take' && t.position != null)
  const unplacedWithPos = session.takes.some((t) => t.kind === 'take' && t.position != null && !placedIds.has(t.id))

  /** Nothing but a beat so far: the timeline says how to begin. */
  const bare = !project.tracks.some((t) => !isBeatTrack(t) && t.clips.length)

  /** What the bin is sorted by, written on the rows. */
  const sortedBy = (t: Take): string | undefined => {
    const f = heard.facts[t.id]
    if ((binView.sort === 'newest' || binView.sort === 'oldest') && t.recordedAt) return new Date(t.recordedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    return f && binView.sort === 'sung' ? `${formatTime(f.sung)} sung` : f && binView.sort === 'loud' ? `${f.peak.toFixed(1)} dB` : undefined
  }
  const binRows = (list: Take[]): JSX.Element[] => list.map((t, i, a) => {
    const bounce = t.kind === 'bounce'
    return (
      <BinRow
        key={t.id} take={t} selected={binSelSet.has(t.id)} joinUp={i > 0 && binSelSet.has(a[i - 1].id)} joinDown={i < a.length - 1 && binSelSet.has(a[i + 1].id)}
        onSelect={selectBinTake} dragIds={binDragIds} originalName={scannedNames.get(t.id) ?? t.name} onRename={renameTake}
        editing={renaming?.where === 'bin' && renaming.takeId === t.id} onEditing={editBinName} onMenu={openTakeMenu} zipPath={session.zipPath}
        placed={placedIds.has(t.id) || (bounce && project.reference?.takeId === t.id)} previewing={previewing === t.id} previewPaused={previewing === t.id && previewPaused}
        engine={engine} failed={failed.has(t.id)} onPreview={togglePreview} onPlace={bounce ? referenceFromBin : placeFromBin}
        placeHint={bounce ? 'Double-click to use it as the reference' : undefined}
        shown={sortedBy(t)} facts={heard.facts[t.id]} notes={heard.notes.get(t.id)} copyOf={takesById.get(heard.notes.get(t.id)?.find((n) => n.of)?.of ?? '')?.name}
      />
    )
  })

  return (
    <StudioContext.Provider value={api}>
    <div className="flex-1 flex flex-col overflow-hidden select-none">
      {renderTakeMenu()}
      {renderTrackMenu()}
      {renderFolderMenu()}
      {fxPop && (
        <FxPopover
          target={fxPop}
          lanes={project.tracks.filter((t) => fxPop.ids.includes(t.id))}
          folderName={fxPop.folderId ? (project.folders ?? []).find((f) => f.id === fxPop.folderId)?.name || 'Take folder' : undefined}
          shared={sharedFx}
          host={pluginHost}
          clipboard={fxClipboard.held}
          onEdit={editFx}
          onShared={setSharedFx}
          onCopy={copyLaneFx}
          onPaste={pasteLaneFx}
          onClose={() => setFxPop(null)}
        >
          {fxPop.ids.length === 1
            ? <Rack host={fxPop.ids[0]} project={project} open={fxOpen} />
            : <div className="text-[11px] leading-snug text-text-muted">Each lane has its own effects. Open one lane to change them, or give them a bus in the mixer and put the effects there once.</div>}
        </FxPopover>
      )}
      {inView && fxOpen.map((id, i) => <EffectWindow key={id} fxId={id} project={project} index={i} front={i === fxOpen.length - 1} onFront={frontFx} />)}
      {inView && picking && <EffectPicker host={picking.host} at={picking.at} index={picking.index} project={project} onClose={closePicker} />}
      {popMenu && <ContextMenu {...popMenu} onClose={() => setPopMenu(null)} />}
      {renderCatMenu()}
      {inView && historyAt && (
        <HistoryPanel
          anchor={historyAt} project={project} undo={undoRef.current} redo={redoRef.current} opened={openedRef.current}
          onTravel={travel} onClose={closeHistory} onRestore={(p, what) => { commit(p, undefined, what); setSelection([]) }}
        />
      )}
      {help && <GuideDialog first={help} onClose={() => setHelp(null)} />}
      {mixFromOpen && <MixFromDialog project={project} onDone={(next, what) => { for (const t of projectRef.current.tracks) for (const pl of t.plugins ?? []) if (!next.tracks.some((x) => x.plugins?.some((y) => y.id === pl.id))) closePlugin(t.id, pl.id); commit(next, undefined, what) }} onClose={() => setMixFromOpen(false)} />}
      {mixOpen && (
        <AutoMixDialog
          project={project} takeName={(id) => takesById.get(id)?.name} playing={playing} reference={mixReference ?? null} load={loadTimelineTakes}
          onPlay={toggle} onMixed={(p, what) => commit(p, undefined, what)} onBefore={(b) => (b ? undo() : redo())} onClose={() => setMixOpen(false)}
        />
      )}
      {exportOpen && <ExportDialog project={project} only={exportOpen.only} loop={loop ?? null} load={loadTimelineTakes} onClose={() => setExportOpen(null)} />}
      {ptxOpen && (
        <PtxPicker
          session={session} project={project} onClose={() => setPtxOpen(false)}
          onApply={(next, note) => { engine.pause(); setPlaying(false); commit(next); setPtxOpen(false); setSelection([]); engine.seek(0); showAppToast(note, { tone: 'info' }) }}
        />
      )}
      {/* Toolbar */}
      <div className="shrink-0 flex items-center gap-0.5 px-3 pt-8 pb-1.5">
        <button className={btn} title="Back to sessions" onClick={() => { engine.dispose(); saveProject({ ...projectRef.current, updatedAt: Date.now() }); onClose() }}>
          <ArrowLeft size={16} />
        </button>
        <input
          value={project.name} aria-label="Project name"
          onChange={(e) => setLive({ ...projectRef.current, name: e.target.value })} onKeyDown={leaveField}
          className="h-8 px-2 w-24 flex-1 max-w-[220px] rounded-lg bg-transparent hover:bg-[var(--surface-raised)] focus:bg-[var(--surface-raised)] text-sm font-semibold text-text-primary outline-none truncate"
        />
        <button className={btn} title={undoRef.current.length ? `Undo: ${undoRef.current[undoRef.current.length - 1].what} (Ctrl+Z)` : 'Nothing to undo'} disabled={!undoRef.current.length} onClick={undo}><Undo2 size={15} /></button>
        <button className={btn} title={redoRef.current.length ? `Redo: ${redoRef.current[redoRef.current.length - 1].what} (Ctrl+Shift+Z)` : 'Nothing to redo'} disabled={!redoRef.current.length} onClick={redo}><Redo2 size={15} /></button>
        <button className={`${btn} ${historyAt ? btnOn : ''}`} title="History and versions (H)" aria-label="History and versions" aria-expanded={!!historyAt} data-history-button onClick={(e) => { const el = e.currentTarget; settleLive(); setHistoryAt((cur) => (cur ? null : el)) }}><History size={15} /></button>
        <Sep />
        <button className={btn} title="Back to start (Home)" onClick={() => seek(0)}><SkipBack size={16} /></button>
        <button className={`${btn} w-10 bg-accent/15 text-accent hover:text-accent`} title="Play / pause (Space)" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>
          {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
        </button>
        <button className={`${btn} ${loop?.on ? btnOn : ''}`} title="Loop (L) - drag across the ruler to set the range" aria-pressed={!!loop?.on} onClick={toggleLoop}><Repeat size={15} /></button>
        <button className={`${btn} ${click ? btnOn : ''}`} title={project.bpm ? 'Metronome (N)' : 'Set the tempo for the metronome'} aria-pressed={click} disabled={!project.bpm} onClick={() => setClick(!click)}><Timer size={15} /></button>
        <TimeReadout engine={engine} bpm={project.bpm} perBar={perBar} gridOffset={project.gridOffset} />
        <div className="flex items-center rounded-lg bg-[var(--surface-raised)] border border-[var(--border)] h-8">
          <TempoField value={project.bpm} onSet={(bpm) => setLive({ ...projectRef.current, bpm })} />
          <button
            className={`h-full px-1.5 flex items-center gap-1 text-xs rounded-r-lg transition-colors ${taps ? 'text-accent' : 'text-text-muted hover:text-text-primary'}`} title="Tempo: tap it, detect it, set bar 1"
            onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setPopMenu({ x: r.left - 70, y: r.bottom + 6, items: tempoItems() }) }}
          >{detecting ? <Loader2 size={13} className="animate-spin" /> : 'BPM'} <ChevronDown size={12} /></button>
        </div>
        <div className="flex-1" />
        {project.reference && (
          <button
            className={`${btn} ${ab === 'ref' ? 'bg-amber-500/20 text-amber-400 hover:text-amber-400' : ''}`}
            title="Switch between your arrangement and the original, in sync (R)" aria-pressed={ab === 'ref'} onClick={toggleAB}
          >{refLoading ? <Loader2 size={14} className="animate-spin" /> : <Layers size={14} />} {ab === 'ref' ? 'Original' : 'Your mix'}</button>
        )}
        <OutputMeter engine={engine} gain={project.masterGain} onGain={(g) => setLive({ ...projectRef.current, masterGain: g }, 'Master volume')} onDone={settleLive} onOpen={() => setDock('mixer')} />
        <Sep />
        <div ref={projMenuRef} className="relative">
          <button
            className={`${btn} ${projMenu ? btnOn : ''}`}
            title="Reference, download, save and export"
            onClick={() => setProjMenu(!projMenu)}
          >
            {exporting ? <Loader2 size={15} className="animate-spin" /> : <Settings2 size={15} />} {exporting || 'Project'}
          </button>
          {projMenu && (
            <div className="absolute right-0 top-full mt-1 z-50 w-72 p-2 space-y-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xl">
              {bounceTakes.length > 0 && (
                <div className="p-1 pb-2 space-y-1.5 border-b border-[var(--border)]">
                  <div className="text-[11px] uppercase tracking-wider text-text-muted">Original to compare against</div>
                  <select
                    value={project.reference?.takeId ?? ''}
                    onChange={(e) => setReference(e.target.value || null)}
                    className={`${input} w-full`}
                    title="The original bounce to compare against"
                  >
                    <option value="">No reference</option>
                    {bounceTakes.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}{/\.mp3$/i.test(t.entries[0].name) ? ' (mp3)' : ''}</option>
                    ))}
                  </select>
                  {project.reference && (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number" step={0.01}
                        value={Number(project.reference.offset.toFixed(3))}
                        onChange={(e) => { const p = projectRef.current; if (p.reference) setLive({ ...p, reference: { ...p.reference, offset: Number(e.target.value) || 0 } }) }} onKeyDown={leaveField}
                        title="Where the original starts on the timeline, in seconds - nudge it until it lines up"
                        className={`${input} w-[80px] tabular-nums`}
                      />
                      <button
                        className={`${btn} bg-[var(--surface-raised)]`}
                        title="Line the original up with your arrangement"
                        onClick={() => void lineUpReference()}
                        disabled={aligning}
                      >
                        {aligning ? <Loader2 size={14} className="animate-spin" /> : <Crosshair size={14} />}
                      </button>
                      <button
                        className={`${btn} flex-1 ${ab === 'ref' ? 'bg-amber-500/20 text-amber-400 hover:text-amber-400' : 'bg-[var(--surface-raised)]'}`}
                        title="Switch between your arrangement and the original, in sync (R)"
                        onClick={toggleAB}
                      >
                        {refLoading ? <Loader2 size={14} className="animate-spin" /> : null}
                        {ab === 'ref' ? 'Playing original' : 'Playing your mix'}
                      </button>
                    </div>
                  )}
                  {project.reference && alignNote && <div className="text-xs text-amber-400">{alignNote}</div>}
                </div>
              )}
              {hasPtx && (
                <button className={`${btn} w-full !justify-start`} title="Load the arrangement from the Pro Tools file in this session" onClick={() => { setPtxOpen(true); setProjMenu(false) }}>
                  <FileAudio2 size={15} /> The engineer’s session…
                </button>
              )}
              {session.zipPath && <SessionDownloadButton session={session} full />}
              <button className={`${btn} w-full !justify-start`} title="Save the project as a file (share it - it holds no audio)" onClick={() => { exportProject(); setProjMenu(false) }}>
                <FileDown size={15} /> Save project file
              </button>
              <button
                className={`${btn} w-full !justify-start`}
                title="Save a copy of this project and switch to it (this one stays as it is)"
                onClick={() => {
                  const current = { ...projectRef.current, updatedAt: Date.now() }
                  saveProject(current)
                  engine.dispose()
                  onOpenCopy(duplicateProject(current))
                }}
              >
                <Copy size={15} /> Duplicate project
              </button>
              <button className={`${btn} w-full !justify-start`} title="Put the faders, effects and buses of another project on this song" onClick={() => { setProjMenu(false); setMixFromOpen(true) }}>
                <SlidersVertical size={15} /> Use another mix…
              </button>
              {namingTemplate
                ? <TypeValue text={project.name} className="w-full h-8 px-2.5 text-sm" onDone={(v) => { setNamingTemplate(false); const name = v === null ? '' : v.trim(); if (name) keepTemplate(name) }} />
                : (
                  <button className={`${btn} w-full !justify-start`} title="Start new projects with these tracks, effects and buses" onClick={() => setNamingTemplate(true)}>
                    <LayoutTemplate size={15} /> Save as a template…
                  </button>
                )}
              {signedIn && (
                <button className={`${btn} w-full !justify-start`} title="Keep a copy on your account, to open on any device (it holds no audio)" onClick={() => void saveToAccount()} disabled={cloudSaving}>
                  {cloudSaving ? <Loader2 size={15} className="animate-spin" /> : <CloudUpload size={15} />} {project.cloudId ? 'Update the copy on your account' : 'Save to your account'}
                </button>
              )}
              <button
                className={`${btn} w-full !justify-start`}
                title={project.studio?.kind === 'remaster' ? 'Render it and send it in as a fan remaster' : 'Render it and send it in as a community edit'}
                onClick={() => { setProjMenu(false); void postMix() }}
                disabled={!!exporting || end <= 0}
              >
                <Send size={15} /> Post to the community
              </button>
              <button className={`${btn} w-full !justify-start bg-accent text-white hover:bg-accent-hover hover:text-white`} title="Save it as WAV, AIFF or MP3, whole or in parts (Ctrl+E)" onClick={() => { setProjMenu(false); setExportOpen({}) }} disabled={!!exporting || end <= 0}>
                {exporting ? <><Loader2 size={15} className="animate-spin" /> {exporting}</> : <><Download size={15} /> Export…</>}
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        {/* Take bin */}
        <div
          className={`relative ${binTab === 'files' ? 'w-80' : 'w-72'} transition-[width] duration-200 shrink-0 flex flex-col border-r border-[var(--border)] ${binFileDrop ? 'bg-accent/10' : ''}`}
          onDragOver={(e) => { if (draggingFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setBinFileDrop(true) } }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setBinFileDrop(false) }}
          onDrop={(e) => { if (!draggingFiles(e)) return; e.preventDefault(); setBinFileDrop(false); void importFiles(droppedAudio(e)) }}
        >
          <div className="shrink-0 px-2 pt-2">
            <div className="relative grid grid-cols-2 p-0.5 rounded-xl bg-[var(--surface-raised)] border border-[var(--border)] text-xs">
              <div className={`absolute top-0.5 bottom-0.5 w-[calc(50%-2px)] rounded-[10px] bg-[var(--surface)] shadow-sm ring-1 ring-[var(--border)] transition-transform duration-200 ${binTab === 'files' ? 'translate-x-[calc(100%)]' : 'translate-x-0'}`} style={{ left: 2 }} />
              <button className={`relative h-7 flex items-center justify-center gap-1.5 transition-colors ${binTab === 'takes' ? 'text-text-primary font-medium' : 'text-text-muted hover:text-text-secondary'}`} onClick={() => setBinTab('takes')}>
                <Layers size={13} /> Takes <span className="tabular-nums text-text-muted">{session.takes.length}</span>
              </button>
              <button className={`relative h-7 flex items-center justify-center gap-1.5 transition-colors ${binTab === 'files' ? 'text-text-primary font-medium' : 'text-text-muted hover:text-text-secondary'}`} onClick={() => setBinTab('files')}>
                <FolderOpen size={13} /> Files
              </button>
            </div>
          </div>
          <div className={binTab === 'files' ? 'flex-1 flex flex-col min-h-0' : 'hidden'}>
            <SessionFileExplorer active={binTab === 'files'} importing={importing != null} importedKeys={importedKeys} onImport={(files) => void importFiles(files)} onPreviewStart={closePreview} />
          </div>
          {binTab === 'takes' && <>
          <div className="p-2 space-y-2 border-b border-[var(--border)]">
            <div className="flex gap-1.5">
              <div className="relative flex-1 min-w-0">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted" />
                <input value={binQuery} onChange={(e) => setBinQuery(e.target.value)} placeholder={`Filter ${session.takes.length} files…`} className={`${input} w-full pl-8`} />
              </div>
              <TakeFilter view={binView} onChange={setBinView} takes={session.takes} known={heard.known} total={heard.total} working={heard.working} download={session.zipPath && !session.zip.local && !isDeviceSession(session.zipPath) ? <SessionDownloadButton session={session} full /> : undefined} />
              <button
                className={`${btn} shrink-0 w-8 px-0`}
                disabled={importing != null}
                title="Import your own audio files (or drop them on the bin or a lane)"
                onClick={() => importInputRef.current?.click()}
              >
                {importing != null ? <Loader2 size={15} className="animate-spin" /> : <FileUp size={15} />}
              </button>
              <input
                ref={importInputRef}
                type="file"
                multiple
                accept="audio/*,.wav,.aif,.aiff,.mp3,.m4a,.aac,.flac,.ogg"
                className="hidden"
                onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; void importFiles(files) }}
              />
            </div>
            {session.zipPath && <button
              className={`${btn} w-full !justify-start`}
              disabled={!unplacedWithPos}
              title={knowsPlaces ? 'Put every take back where it was recorded, on as many lanes as needed' : 'The files in this session don’t say where they were recorded'}
              onClick={() => commit(placeAllTakes(projectRef.current, session))}
            >
              <Wand2 size={15} /> Place all takes at original positions
            </button>}
          </div>
          {binSel.length > 1 && (
            <div className="shrink-0 flex items-center gap-1 px-3 py-1.5 border-b border-[var(--border)] bg-accent/10 text-xs animate-fade-in">
              <span className="font-medium text-accent tabular-nums">{binSel.length} selected</span>
              <div className="flex-1" />
              <button className="h-6 px-2 rounded-md text-accent hover:bg-accent/15" title="Place them where they were recorded (Enter)" onClick={() => { const t = takesById.get(binSel[binSel.length - 1]); if (t) placeFromBin(t) }}>Place</button>
              <button className="h-6 w-6 rounded-md flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-[var(--surface-raised)]" title="Clear selection (Esc)" onClick={() => setBinSel([])}><X size={13} /></button>
            </div>
          )}
          {failed.size > 0 && (() => {
            const own = [...failed].filter((id) => takesById.get(id)?.imported), n = own.length || failed.size, one = n === 1
            return (
              <div className="shrink-0 mx-2 mt-2 px-3 py-2 rounded-lg bg-red-500/10 text-xs text-text-secondary animate-fade-in" role="status">
                {own.length ? `${one ? 'A file' : `${n} files`} you imported ${one ? 'isn’t' : 'aren’t'} on this device. Import ${one ? 'it' : 'them'} again and ${one ? 'its' : 'their'} clips come back.` : `${one ? 'A take' : `${n} takes`} didn’t load.`}
                <button className="ml-1.5 text-accent hover:underline" onClick={() => (own.length ? importInputRef.current?.click() : reload([...failed]))}>{own.length ? 'Import' : 'Try again'}</button>
              </div>
            )
          })()}
          <div ref={binListRef} className="flex-1 overflow-y-auto py-1">
            {beats.length > 0 && <BinHeading>Beat</BinHeading>}
            {binRows(beats)}
            {byCat.map(({ cat, takes }, ci) => {
              const open = !closedCats.has(cat.id)
              return (
                <React.Fragment key={cat.id}>
                  <CategoryHeading
                    cat={cat}
                    index={ci}
                    count={takes.length}
                    open={open}
                    renaming={renamingCat === cat.id}
                    dropTarget={catDropTarget === cat.id}
                    onToggle={() => setClosedCats((s) => { const n = new Set(s); if (open) n.add(cat.id); else n.delete(cat.id); return n })}
                    onRename={(name) => { setRenamingCat(null); if (name != null) renameCategory(cat.id, name) }}
                    onStartRename={() => setRenamingCat(cat.id)}
                    onMenu={(e) => { e.preventDefault(); setCatMenu({ catId: cat.id, x: e.clientX, y: e.clientY }) }}
                    onDragTarget={(on) => setCatDropTarget((cur) => (on ? cat.id : cur === cat.id ? null : cur))}
                    onDropTakes={(ids) => { setCatDropTarget(null); sendToCategory(ids, cat.id) }}
                  />
                  {open && binRows(takes)}
                  {open && !takes.length && !bq && <div className="mx-3 mb-1 px-2 py-2 rounded-lg border border-dashed border-[var(--border)] text-[11px] text-text-muted text-center">Drag takes here, or right-click one → Send to category</div>}
                </React.Fragment>
              )
            })}
            <div
              className={`flex items-center rounded-md mx-1 transition-colors ${catDropTarget === '' ? 'bg-accent/15' : ''}`}
              onDragOver={(e) => { if (e.dataTransfer.types.includes('text/x-session-take') && categories.length) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setCatDropTarget('') } }}
              onDragLeave={() => setCatDropTarget((cur) => (cur === '' ? null : cur))}
              onDrop={(e) => { e.preventDefault(); setCatDropTarget(null); sendToCategory(droppedTakeIds(e), null) }}
            >
              {(vocals.length > 0 || categories.length > 0) && <BinHeading>Takes · {vocals.length}</BinHeading>}
              <div className="flex-1" />
              <button className="mr-1 mt-2 h-6 px-1.5 rounded-md flex items-center gap-1 text-[11px] text-text-muted hover:text-text-primary hover:bg-[var(--surface-raised)]" title="New take category" onClick={() => addCategory()}>
                <FolderPlus size={13} /> Category
              </button>
            </div>
            {vocalGroups.map((g) => (
              <React.Fragment key={g.title ?? ''}>
                {g.title && <div className="mx-1 px-2 pt-2.5 pb-1 text-xs text-text-secondary">{g.title} <span className="tabular-nums text-text-muted">{g.takes.length}</span></div>}
                {binRows(g.takes)}
              </React.Fragment>
            ))}
            {filtersOf(binView) > 0 && !vocals.length && !yours.length && <div className="mx-3 my-2 px-3 py-4 rounded-lg border border-dashed border-[var(--border)] text-xs text-text-muted text-center">No take passes the filter.<button className="block mx-auto mt-1 text-accent" onClick={() => setBinView({ ...binView, parts: [], unused: false, tidy: false })}>Show all of them</button></div>}
            {(yours.length > 0 || importing != null) && (
              <div className="flex items-center mx-1">
                <BinHeading>Your files · {yours.length}</BinHeading>
                <div className="flex-1" />
                {importing != null && <span className="mr-2 mt-2 flex items-center gap-1 text-[11px] text-text-muted"><Loader2 size={12} className="animate-spin" /> Importing {importing}…</span>}
              </div>
            )}
            {binRows(yours)}
            {bounces.length > 0 && (
              <button className="w-full flex items-center gap-1 px-3 pt-3 pb-1 text-[11px] uppercase tracking-wider text-text-muted hover:text-text-secondary" onClick={() => setShowBounces(!showBounces)}>
                {showBounces ? <ChevronDown size={12} /> : <ChevronRight size={12} />} Bounces · {bounces.length}
              </button>
            )}
            {showBounces && binRows(bounces)}
            {!session.takes.length && importing == null && (
              <div className="mx-3 mt-2 px-3 py-4 rounded-lg border border-dashed border-[var(--border)] text-xs text-text-muted text-center">
                No audio yet. Drop files here or on a lane, use the import button, or browse the Files tab.
              </div>
            )}
          </div>
          </>}
          {binFileDrop && (
            <div className="pointer-events-none absolute inset-2 rounded-xl border-2 border-dashed border-accent/60 flex items-center justify-center text-sm text-accent bg-[var(--surface)]/70">
              Drop to import into this project
            </div>
          )}
          {previewTake && binTab === 'takes' && (
            <PreviewDeck
              key={previewTake.id}
              take={previewTake}
              zipPath={session.zipPath}
              engine={engine}
              loaded={loaded.get(previewTake.id)}
              paused={previewPaused}
              loop={previewLoop}
              volume={previewVolume}
              placed={placedIds.has(previewTake.id) || project.reference?.takeId === previewTake.id}
              onToggle={() => togglePreview(previewTake)}
              onClose={closePreview}
              onLoop={togglePreviewLoop}
              onVolume={setPreviewVol}
              onPlace={() => (previewTake.kind === 'bounce' ? setReference(previewTake.id) : placeTake(previewTake, null, null))}
            />
          )}
        </div>

        {/* Timeline */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <div className="shrink-0 h-10 flex items-center gap-0.5 px-2 border-b border-[var(--border)]" style={{ containerType: 'inline-size' }}>
            <ToolPicker tool={tool} onPick={setTool} />
            {hasMutedClips(project) && (
              <button className={btn} title="Unmute every muted clip" onClick={() => commit(unmuteAll(projectRef.current))}><Volume2 size={15} /> <Word>Unmute all</Word></button>
            )}
            <div className="flex-1" />
            <KeyPicker value={project.key} onFind={hearKey} onPick={(k) => commit(setKey(projectRef.current, k), undefined, k ? 'Set the key' : 'Clear the key')} />
            <Word><span className="text-xs text-text-muted ml-1 mr-1.5">Snap</span></Word>
            <ThemedSelect
              value={project.bpm ? grid : 'off'} disabled={!project.bpm} title={project.bpm ? 'Snap to the grid (hold Alt while dragging to ignore it)' : 'Set the tempo to snap to its grid'}
              onChange={(v) => setGrid(v as GridDiv)} options={(Object.keys(GRID_NAMES) as GridDiv[]).map((g) => ({ value: g, label: GRID_NAMES[g] }))}
              className="h-7 w-[104px] px-2 rounded-lg bg-[var(--surface-raised)] text-xs text-text-primary"
            />
            <button className={`${btn} ${magnet ? btnOn : ''}`} title="Clips line up with each other, markers and the playhead (hold Alt to ignore it)" aria-pressed={magnet} onClick={() => setMagnet(!magnet)}><Magnet size={15} /></button>
            <button className={`${btn} ${carry ? btnOn : ''}`} title="Automation moves along with the clips over it" aria-pressed={carry} onClick={() => setCarry(!carry)}><Spline size={15} /></button>
            <button className={`${btn} ${follow ? btnOn : ''}`} title="Follow the playhead" aria-pressed={follow} onClick={() => setFollow(!follow)}><LocateFixed size={15} /></button>
            <Sep />
            <button className={`${btn} ${WIDE}`} title="Zoom out (-, Ctrl+wheel)" onClick={() => zoomTo(ppsRef.current / 1.4)}><ZoomOut size={15} /></button>
            <button className={`${btn} ${WIDE}`} title="Zoom in (+, Ctrl+wheel)" onClick={() => zoomTo(ppsRef.current * 1.4)}><ZoomIn size={15} /></button>
            <button className={btn} title="Fit it all (F) - Shift+F fits the selection" onClick={() => zoomFit()}><Maximize2 size={14} /></button>
            <Sep />
            <button className={`${btn} ${dock === 'mixer' ? btnOn : ''}`} title="Mixer (X)" aria-pressed={dock === 'mixer'} onClick={() => setDock(dock === 'mixer' ? null : 'mixer')}><SlidersVertical size={15} /> <Word>Mixer</Word></button>
            <button className={btn} title="Auto mix: sets faders, effects and the master for you (Shift+A)" disabled={end <= 0} onClick={() => setMixOpen(true)}><Wand2 size={15} /> <Word>Auto mix</Word></button>
            <button className={btn} title="How Studio works, every key and mouse move (?)" aria-label="Help" onClick={() => setHelp('basics')}><CircleHelp size={15} /></button>
          </div>
          <MiniMap engine={engine} project={project} rows={rows} end={projectEnd(project)} pps={pps} scrollRef={scrollRef} onZoom={zoomSpan} />
          <div ref={scrollRef} onPointerDown={startPan} onAuxClick={(e) => { if (e.button === 1) e.preventDefault() }} className="timeline-scroll flex-1 overflow-auto relative [&::-webkit-scrollbar-corner]:bg-transparent" style={{ '--track-header-w': `${HEADER_W}px` } as React.CSSProperties}>
            <div style={{ width: HEADER_W + contentW, minHeight: '100%' }} className="relative flex flex-col">
              {/* Ruler */}
              <div className="sticky top-0 z-20 shrink-0" style={{ height: RULER_H + MARKER_H }}>
              <div className="flex" style={{ height: RULER_H }}>
                <div className="sticky left-0 z-10 shrink-0 flex items-center justify-between pl-3 pr-1.5 bg-[var(--surface)] border-b border-r border-[var(--border)] text-[11px] text-text-muted" style={{ width: HEADER_W }}>
                  <span className="tabular-nums">{project.tracks.length} track{project.tracks.length === 1 ? '' : 's'}</span>
                  <span className="flex">
                    <button className="w-6 h-6 rounded flex items-center justify-center hover:text-text-primary hover:bg-[var(--fill)]" title="Track height: small, normal, tall (or Alt+wheel over the lanes)" onClick={() => setLaneH(LANE_SIZES.find((h) => h > laneH + 4) ?? LANE_SIZES[0])}><UnfoldVertical size={13} /></button>
                    <button className="w-6 h-6 rounded flex items-center justify-center hover:text-text-primary hover:bg-[var(--fill)]" title="Add a track" onClick={addTrack}><Plus size={14} /></button>
                  </span>
                </div>
                <Ruler shown={shown} width={contentW} pps={pps} bpm={project.bpm} perBar={perBar} gridOffset={project.gridOffset} loop={loop} snap={snapAbs} onSeek={seek} onPlay={playFrom} onLoop={(r) => setLoop(r)} />
              </div>
              <MarkerLane project={project} width={contentW} pps={pps} end={projectEnd(project)} snap={snapAbs} onSeek={seek} onLoop={setLoop} onPlay={playFrom} />
              </div>

              {/* Lanes */}
              <div ref={rowsRef} className="relative flex-1 flex flex-col" onDragOver={(e) => { if (e.dataTransfer.types.includes('text/x-session-take') || e.dataTransfer.types.includes(FS_DRAG) || draggingFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }} onDrop={onDrop}>
                {beatLen > 0 && grid !== 'off' && <GridLines shown={shown} pps={pps} beat={beatLen} perBar={perBar} step={snapStep} offset={project.gridOffset} />}
                {trackDrag && (
                  // Where the dragged tracks will land; a line across the full width, stronger over the header column.
                  <div className="absolute left-0 right-0 z-40 pointer-events-none" style={{ top: rowTops[Math.min(trackDrag.insertAt, rows.length)] - 1 }}>
                    <div className="h-0.5 bg-accent/60" />
                    <div className="sticky left-0 -mt-[5px] flex items-center" style={{ width: HEADER_W }}>
                      <div className="w-2.5 h-2.5 rounded-full bg-accent shadow-[0_0_10px_rgb(var(--accent-rgb)/0.8)]" />
                      <div className="flex-1 h-[3px] bg-accent" />
                      {trackDrag.ids.length > 1 && <span className="ml-1 px-1.5 rounded-full bg-accent text-white text-[10px] font-semibold leading-4">{trackDrag.ids.length}</span>}
                    </div>
                  </div>
                )}
                {rows.map((row, ri) => {
                  if (row.kind === 'folder') {
                    const members = row.members.map((i) => project.tracks[i])
                    const ids = members.map((t) => t.id)
                    const anySolo = project.tracks.some((t) => t.solo)
                    return (
                      <div key={`folder:${row.folder.id}`} className="flex shrink-0 border-b border-[var(--border)] transition-opacity" style={{ height: laneH, opacity: trackDrag && ids.every((id) => trackDrag.ids.includes(id)) ? 0.35 : 1 }}>
                        <FolderHeader
                          folder={row.folder}
                          members={members}
                          height={laneH}
                          open={row.open}
                          selected={ids.length > 0 && ids.every((id) => trackSelSet.has(id))}
                          onToggle={toggleFolder}
                          onRename={renameFolder}
                          onPointerDown={onFolderPointerDown}
                          onMute={folderMute}
                          onSolo={folderSolo}
                          onFx={openFolderFx}
                          onMenu={openFolderMenu}
                        />
                        <CompLane
                          members={row.members.map((i) => ({ track: project.tracks[i], color: laneColor(project, i), heard: !project.tracks[i].muted && (!anySolo || project.tracks[i].solo) }))}
                          loaded={loaded}
                          takesById={takesById}
                          pps={pps}
                          shown={shown}
                          top={rowTops[ri]}
                          width={contentW}
                          height={laneH}
                          selectedSet={selectedSet}
                          onClipDown={onCompClipDown}
                          onLanePointerDown={onLanePointerDown}
                          onMenu={openTakeMenu}
                        />
                      </div>
                    )
                  }
                  const ti = row.trackIdx
                  const track = project.tracks[ti]
                  const color = laneColor(project, ti)
                  return (
                  <React.Fragment key={track.id}>
                  <div className="flex shrink-0 border-b border-[var(--border)] transition-opacity" style={{ height: laneH, opacity: trackDrag?.ids.includes(track.id) ? 0.35 : 1 }}>
                    <TrackHeader
                      track={track}
                      engine={engine}
                      height={laneH}
                      nested={!!row.folder}
                      color={color}
                      selected={trackSelSet.has(track.id)}
                      groupSize={trackSelSet.has(track.id) ? trackSel.length : 1}
                      onSelect={onTrackPointerDown}
                      onFx={openLaneFx}
                      onAuto={openLaneAuto}
                      onChange={updateTrack}
                      onSettle={settleLive}
                      onRemove={removeTrack}
                      onMenu={openTrackMenu}
                    />
                    <div
                      className="relative isolate shrink-0"
                      style={{ width: contentW, opacity: track.muted ? 0.45 : 1, cursor: tool === 'draw' ? 'copy' : undefined }}
                      onPointerDown={onLanePointerDown}
                      onContextMenu={(e) => openTrackMenu(track.id, e)}
                    >
                      <LaneClips
                        clips={track.clips}
                        shown={shown}
                        top={rowTops[ri]}
                        takesById={takesById}
                        zipPath={session.zipPath}
                        loaded={loaded}
                        failed={failed}
                        pps={pps}
                        height={laneH}
                        color={color}
                        selectedSet={selectedSet}
                        tool={tool === 'draw' || (tool === 'comp' && isBeatTrack(track)) ? 'select' : tool}
                        swipe={swipe}
                        fx={laneFx(track, project.bpm)}
                        onPointerDown={onClipPointerDown}
                        onDoubleClick={openClip}
                        onMenu={openTakeMenu}
                      />
                    </div>
                  </div>
                  {track.auto?.map((a) => a.open && <AutomationLane key={a.id} host={track.id} auto={a} project={project} width={contentW} pps={pps} snap={snapAbs} color={color} nested={!!row.folder} clips={track.clips} />)}
                  </React.Fragment>
                  )
                })}
                {[...(project.buses ?? []).map((b) => b.id), MASTER].flatMap((h) => autoOfHost(project, h).filter((a) => a.open).map((a) => (
                  <AutomationLane key={a.id} host={h} auto={a} project={project} width={contentW} pps={pps} snap={snapAbs} color={project.buses?.find((b) => b.id === h)?.color ?? 'rgb(var(--accent-rgb))'} />
                )))}
                {/* Drop below the last lane to start a new one */}
                <div className="flex flex-1" style={{ minHeight: 76 }}>
                  {/* Padding lines the icon up with the track names above (colour bar + header + input padding). */}
                  <div className="sticky left-0 z-10 shrink-0 flex items-start pt-2 pl-1.5 pr-2 bg-[var(--surface)] border-r border-[var(--border)]" style={{ width: HEADER_W }}>
                    <button className={`${btn} w-full !justify-start`} onClick={addTrack}><Plus size={15} /> Add track</button>
                  </div>
                  <div style={{ width: contentW }}>
                    {bare && (
                      <div className="sticky w-max max-w-[min(560px,60vw)] mt-8 px-5 py-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)]" style={{ left: HEADER_W + 32 }}>
                        <div className="text-sm font-medium text-text-primary">{hasPtx ? 'The engineer’s Pro Tools session is in here' : 'Start by placing some takes'}</div>
                        <p className="mt-1 text-[13px] leading-relaxed text-text-secondary">
                          {hasPtx ? 'Open it to begin from their arrangement: every clip where they left it.' : session.zipPath && knowsPlaces ? 'Double-click a take on the left to put it where it was recorded, or drag it onto a lane.' : session.zipPath ? 'The files in this session don’t say where they were recorded. Double-click a take on the left to put it at the playhead, or drag it onto a lane.' : 'Drop audio files on a lane, or import them on the left.'}
                        </p>
                        {session.zipPath && (hasPtx || knowsPlaces) && (
                          <div className="mt-3 flex items-center gap-2">
                            {hasPtx && <button className={`${btn} bg-accent text-white hover:bg-accent-hover hover:text-white`} onClick={() => setPtxOpen(true)}><FileAudio2 size={15} /> Open their session</button>}
                            {knowsPlaces && <button className={`${btn} bg-[var(--fill)]`} disabled={!unplacedWithPos} title="Put every take back where it was recorded, on as many lanes as needed" onClick={() => commit(placeAllTakes(projectRef.current, session))}><Wand2 size={15} /> Place every take</button>}
                          </div>
                        )}
                        <button className="mt-3 text-xs text-accent hover:underline" onClick={() => setHelp('basics')}>New to Studio? See the basics</button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {loop?.on && (
                <div
                  className="absolute bottom-0 z-[5] pointer-events-none bg-accent/[0.07] border-x border-accent/40"
                  style={{ top: RULER_H + MARKER_H, left: HEADER_W + loop.start * pps, width: (loop.end - loop.start) * pps }}
                />
              )}
              <div ref={guideRef} className="absolute bottom-0 w-px z-30 pointer-events-none bg-amber-300" style={{ display: 'none', top: RULER_H }} />
              <div ref={marqueeRef} className="fixed z-30 pointer-events-none border border-accent bg-accent/10" style={{ display: 'none' }} />
              <Playhead engine={engine} pps={pps} follow={follow && playing} scrollRef={scrollRef} onScrub={scrub} onPlay={() => playFrom(engine.position())} />
            </div>
          </div>

          {/* Mixer */}
          {dock === 'mixer' && (
            <div className="relative shrink-0 flex flex-col border-t border-[var(--border)]" style={{ height: dockH }}>
              <div className="absolute -top-1 left-0 right-0 h-2 z-40 cursor-ns-resize touch-none" title="Drag to resize the mixer" onPointerDown={startDockResize} />
              <Mixer project={project} height={dockH} selected={trackSel} open={fxOpen} onSelect={selectTrack} />
            </div>
          )}
          {/* Inspector */}
          {sel && dock !== 'mixer' && (
            <ClipInspector
              clip={sel.clip}
              take={takesById.get(sel.clip.takeId)}
              originalName={scannedNames.get(sel.clip.takeId)}
              renaming={renaming?.where === 'inspector' && renaming.takeId === sel.clip.takeId}
              setRenaming={(on) => setRenaming(on ? { takeId: sel.clip.takeId, where: 'inspector' } : null)}
              onRename={renameTake}
              color={laneColor(project, sel.trackIdx)}
              onName={(name) => nameSelected(selection, name)}
              onColor={(c) => colorSelected(selection, c)}
              onDone={settleLive}
              onMore={(e) => { const b = e.currentTarget.getBoundingClientRect(); setTakeMenu({ takeId: sel.clip.takeId, clipId: sel.clip.id, x: b.right, y: b.top - 8 }) }}
              onChange={(patch, history) => {
                // Gain and fades apply to every selected clip.
                let next = projectRef.current
                for (const id of selectionRef.current) {
                  next = mapClip(next, id, (c) => {
                    const m = { ...c, ...patch }
                    return { ...m, fadeIn: Math.min(m.fadeIn, m.length - m.fadeOut), fadeOut: Math.min(m.fadeOut, m.length - m.fadeIn) }
                  })
                }
                if (history) commit(next)
                else setLive(next)
              }}
              alternates={selAlts.length}
              alternateIndex={selAlts.findIndex((c) => c.id === sel.clip.id)}
              onCycle={cycleAlternate}
              onComp={() => compClip(sel.clip.id)}
              count={selection.length}
              onToggleMute={() => toggleClipMute(selection)}
              onReverse={() => reverseClips(selection)}
              onRetime={(patch) => retimeClips(selection, patch)}
              onSplit={() => splitClips(selection, engine.position())}
              onDelete={() => deleteClips(selection)}
              onLocate={() => seek(sel.clip.start)}
            />
          )}
        </div>
      </div>
    </div>
    </StudioContext.Provider>
  )
}
