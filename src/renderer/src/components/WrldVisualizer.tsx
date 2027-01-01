import { useCallback, useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Monitor, Minimize2, Maximize2, Radio, Settings2, PictureInPicture2, Dices, MessagesSquare, Clapperboard, Users, MessageCircle, ChevronDown } from 'lucide-react'
import { Visualizer, VISUALIZERS, needsWebGL, type VizLayout } from '../lib/viz'
import { setCueTarget } from '../lib/wrldCues'
import { getAnalysisTap, resumeEffectsContext } from '../lib/audioEffects'
import { smallCoverUrl } from '../lib/juicewrldApi'
import { ERA_PALETTES } from '../lib/eraPalettes'
import { eventToCombo } from '../lib/hotkeys'
import { hasEscapeLayer, useEscapeToClose } from '../hooks/useEscapeToClose'
import { useStore } from '../store/useStore'
import { useVizStore, useWrldEdgeLook } from '../store/vizStore'
import { usePartyStore } from '../store/partyStore'
import { trackIdToSongId } from '../lib/userApi'
import { useCommentSummary } from '../lib/commentsPanel'
import VizControls from './VizControls'
import WrldEdgeLight from './WrldEdgeLight'
import WrldMusicVideo from './WrldMusicVideo'
import WrldBackdrop from './WrldBackdrop'
import LyricsControls from './LyricsControls'
import DesktopSettings from './DesktopSettings'
import { ls } from '../lib/persist'
import { desktopWindowsSupported } from '../desktop/api'
import { eraAssetPath } from '../lib/eraArt'
import { acquireWrldEngine, releaseWrldEngine } from '../lib/wrldSkinEngine'
import { useWrldOpenedFrom } from '../lib/wrldExpand'
import { wrldBehindPages } from '../lib/skins'
import { effectsReduced } from '../lib/reduceEffects'

const DESKTOP_WIDGETS = ['player', 'playlist', 'clock'] as const
type DesktopWidget = (typeof DESKTOP_WIDGETS)[number]
import { NAV_PILL_EVENT } from './AutoHideNav'

// Audio-reactive backdrop for the WRLD tab, plus its toolbar and keys. WRLD
// only mounts while its tab is open, so the engine never renders off-screen.

const IDLE_MS = 2600
// Settings > Desktop is desktop-app only, so its tab in the settings popup is too.
const IS_ELECTRON = typeof navigator !== 'undefined' && navigator.userAgent.includes('Electron')
const OSD_MS = 1400

const vizName = (id: string): string => VISUALIZERS.find((v) => v.id === id)?.name ?? id

function rectOf(el: Element): DOMRect | null {
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0 ? r : null
}

// First match that's actually laid out. WRLD mounts a phone layout and a desktop
// layout side by side and hides one with CSS, so a plain querySelector can land
// on the hidden copy and report no rect at all.
function visibleRect(root: ParentNode, selector: string): DOMRect | null {
  for (const el of root.querySelectorAll(selector)) {
    const r = rectOf(el)
    if (r) return r
  }
  return null
}

const toRect = (r: DOMRect, strength: number): VizLayout['protect'][number] =>
  ({ x: r.left, y: r.top, w: r.width, h: r.height, strength })

// Polled by the engine ~10x/s. Circular modes orbit the cover, and every mode
// backs off around text, hardest on the lyric being sung. Elements opt in with
// data-viz attributes inside the fullscreen root, so the layout is described
// where it's rendered instead of being threaded through as refs.
function readLayout(root: HTMLElement | null): VizLayout {
  if (!root) return { focus: null, protect: [], intensity: 1 }

  const cover = visibleRect(root, '[data-viz="cover"]')
  const focus = cover
    // Half the diagonal, so orbiting modes clear the cover's corners.
    ? { x: cover.left + cover.width / 2, y: cover.top + cover.height / 2, r: Math.hypot(cover.width, cover.height) / 2 }
    : null

  const protect: VizLayout['protect'] = []
  const meta = Array.from(root.querySelectorAll('[data-viz="meta"]'), rectOf).filter((r): r is DOMRect => r !== null)
  if (meta.length) {
    const x0 = Math.min(...meta.map((r) => r.left))
    const y0 = Math.min(...meta.map((r) => r.top))
    const x1 = Math.max(...meta.map((r) => r.right))
    const y1 = Math.max(...meta.map((r) => r.bottom))
    protect.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0, strength: 0.7 })
  }
  const panel = visibleRect(root, '[data-viz="panel"]')
  if (panel) protect.push(toRect(panel, 0.4))
  const line = panel ? visibleRect(root, '[data-viz-active]') : null
  if (line) protect.push(toRect(line, 0.9))

  return { focus, protect, intensity: panel ? 0.85 : 0.95 }
}

interface Props {
  /** WRLD's page root: scopes layout lookups and carries the idle state. */
  rootRef: React.RefObject<HTMLDivElement>
  /** Cursor hiding, the chrome fade, the hotkeys and exit exist only in fullscreen. */
  fullscreen: boolean
  artUrl: string | null
  /** Changes once per track; drives auto-switch. */
  trackKey: string | null
  albumKey: string | null
  /** Whether the current track has lyrics at all - words the lyrics-toggle label. */
  hasLyrics: boolean
  /** 999 FM toggle, shown in the toolbar. */
  fm: { active: boolean; live: boolean; label: string; disabled: boolean; toggle: () => void
    /** Which panel the FM column shows. */
    tab: 'radio' | 'chat' | 'lyrics'; setTab: (t: 'radio' | 'chat' | 'lyrics') => void }
  onEnter: () => void
  onExit: () => void
  /** Desktop app only: pops the compact always-on-top mini player window. */
  onPopOutMini?: () => void
}

export default function WrldVisualizer({
  rootRef, fullscreen, artUrl, trackKey, albumKey, hasLyrics, fm, onEnter, onExit, onPopOutMini,
}: Props): JSX.Element {
  // 999 FM plays with isPlaying off; the visualizer stops listening when this is false.
  const isPlaying = useStore((s) => s.isPlaying || s.radioFmActive)
  const lyricsOverride = useStore((s) => s.lyricsOverride)
  // Random: the queue's own radio (random songs after this one), not 999 FM.
  const randomOn = useStore((s) => s.radioMode && !s.radioFmActive)
  const randomDisabled = useStore((s) => !s.currentTrack && !s.radioMode)
  const setRandomMode = useStore((s) => s.setRandomMode)
  // The screen light's look, while WRLD's Edge light is on.
  const vizEdgeOverlay = useWrldEdgeLook()
  const { activeMode, vizQuality, vizUseArtwork, vizBoost, covered } = useVizStore(useShallow((s) => ({
    activeMode: s.activeMode,
    vizQuality: s.vizQuality,
    vizUseArtwork: s.vizUseArtwork,
    vizBoost: s.vizBoost,
    covered: s.vizCovered > 0,
  })))

  const hostRef = useRef<HTMLDivElement>(null)
  const vizRef = useRef<Visualizer | null>(null)
  const [glSupported, setGlSupported] = useState(true)
  // The Edge light round the edges (WrldEdgeLight): over the visualizer, or on its own with it Off. Without WebGL2 it
  // just doesn't show.
  const [overlayFailed, setOverlayFailed] = useState(false)
  const shownEdge = overlayFailed ? null : vizEdgeOverlay
  // "Off" tears the engine down entirely - no canvases, audio tap or frame loop.
  const off = activeMode === 'none'
  // The WRLD skin already runs this visualizer behind every page; WRLD borrows
  // that engine rather than building its own (lib/wrldSkinEngine). With
  // effects reduced or App gradients off the backdrop doesn't run, so WRLD builds its own here.
  const skinEngine = useStore((s) => wrldBehindPages(s.theme, s.gradientsEnabled) && !effectsReduced(s.reduceEffects))
  const [showSettings, setShowSettings] = useState(false)
  useEscapeToClose(() => setShowSettings(false), showSettings)
  // The song's videos to pick from, in the old WRLD style (the Widgets layout's player card has its own button).
  const videoNow = useVizStore((s) => s.wrldVideoNow)
  const videoPick = useVizStore((s) => (s.wrldVideoNow ? s.wrldVideoPicks[s.wrldVideoNow.songPath] ?? null : null))
  const oldStyle = useVizStore((s) => !s.wrldWidgets)
  const [showVideos, setShowVideos] = useState(false)
  useEscapeToClose(() => setShowVideos(false), showVideos)
  const videoPicker = oldStyle && (videoNow?.videos.length ?? 0) > 1
  useEffect(() => { if (!videoPicker) setShowVideos(false) }, [videoPicker])
  // The settings popup's tab, the same one next time.
  const [settingsTab, setSettingsTab] = useState<'viz' | 'desktop'>(() => (ls.get('wrldSettingsTab') === 'desktop' ? 'desktop' : 'viz'))
  const pickSettingsTab = (tab: 'viz' | 'desktop'): void => { setSettingsTab(tab); ls.set('wrldSettingsTab', tab) }

  // ── Engine lifetime ────────────────────────────────────────────────────────
  useEffect(() => {
    const host = hostRef.current
    if (!host || off) return
    const glFallback = (viz: Visualizer): void => {
      setGlSupported(viz.glSupported)
      // A saved shader mode can't run without WebGL: the engine would quietly draw
      // Aurora while the saved mode still named the shader. Show what's actually
      // drawn - unsaved, so the same choice still works where WebGL does.
      if (!viz.glSupported) {
        const { activeMode: cur, selectMode } = useVizStore.getState()
        if (needsWebGL(VISUALIZERS.find((v) => v.id === cur))) selectMode('aurora', false)
      }
    }
    if (skinEngine) {
      // In the tab the canvases stay in the app backdrop (WRLD's background is
      // see-through under the skin), so the scene never moves or restarts on
      // the switch. Fullscreen's portal covers the backdrop: they move in.
      const viz = acquireWrldEngine({ home: host, priority: 1, hostsCanvas: fullscreen, layout: () => readLayout(rootRef.current) })
      vizRef.current = viz
      glFallback(viz)
      const stopCues = setCueTarget(viz)
      resumeEffectsContext()
      return () => {
        stopCues()
        vizRef.current = null
        releaseWrldEngine(host)
      }
    }
    // React owns only the host div. If a lost GL context never comes back the
    // engine swaps its canvas for a fresh clone, and doing that to a
    // React-managed node would pull it out from under the reconciler.
    const canvas = (): HTMLCanvasElement => {
      const c = document.createElement('canvas')
      c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'
      host.appendChild(c)
      return c
    }
    const viz = new Visualizer(canvas(), canvas(), { offThread: true })
    viz.setLayoutProvider(() => readLayout(rootRef.current))
    vizRef.current = viz
    glFallback(viz)
    const stopCues = setCueTarget(viz)
    // Entering fullscreen is a click, which is the one moment a suspended
    // context is allowed to resume.
    resumeEffectsContext()
    const tap = getAnalysisTap()
    if (tap) viz.enableAudioNode(tap.ctx, tap.node)
    return () => {
      stopCues()
      viz.dispose()
      vizRef.current = null
      host.replaceChildren()
    }
  }, [rootRef, off, skinEngine, skinEngine && fullscreen])

  // Still under a picker: its own screens draw instead.
  useEffect(() => { vizRef.current?.setHeld(covered) }, [covered, off, skinEngine])
  useEffect(() => { vizRef.current?.setQuality(vizQuality) }, [vizQuality, off, skinEngine])
  useEffect(() => { vizRef.current?.setBoost(vizBoost) }, [vizBoost, off, skinEngine])
  useEffect(() => { vizRef.current?.setUsePalette(vizUseArtwork) }, [vizUseArtwork, off, skinEngine])
  useEffect(() => {
    const viz = vizRef.current
    if (!viz) return
    // The API site's era images (every tracker song without art of its own) are
    // served with no CORS header, so sampling one can only fail; their palettes
    // are baked ahead of time instead, in eraPalettes.ts.
    const era = artUrl ? eraAssetPath(artUrl) : null
    // An era image the bake hasn't seen yet gets the accent colours.
    if (era) viz.setArtworkPalette(ERA_PALETTES[era] ?? null)
    // Sampled at 48px, so the degraded cover is all it needs.
    else void viz.setArtwork(artUrl ? (smallCoverUrl(artUrl) ?? artUrl) : '')
  }, [artUrl, off, skinEngine])

  useEffect(() => {
    const viz = vizRef.current
    if (!viz) return
    viz.setPlaying(isPlaying)
    // The graph is built on the first play (on mobile, once an effect is on);
    // pick it up here in case this mounted before that happened.
    if (!viz.audioActive) {
      const tap = getAnalysisTap()
      if (tap) viz.enableAudioNode(tap.ctx, tap.node)
    }
  }, [isPlaying, off, skinEngine])

  useEffect(() => {
    const viz = vizRef.current
    if (!viz) return
    viz.setMode(activeMode)
    if (activeMode === 'none') {
      viz.stop()
      return
    }
    viz.syncAccent()
    if (!useVizStore.getState().wrldVideoShown) viz.start()
  }, [activeMode, off, skinEngine])

  // The song's video covers the whole page once it's faded in: nothing of the visualizer would show, so it stops.
  const videoShown = useVizStore((s) => s.wrldVideoShown)
  useEffect(() => {
    const viz = vizRef.current
    if (!viz || activeMode === 'none') return
    if (videoShown) viz.stop()
    else viz.start()
  }, [videoShown, activeMode, off, skinEngine])

  // --accent is written to <html>'s inline style by several paths (accent
  // picker, skins, the chat /theme command), so follow the style itself rather
  // than guessing which store fields feed it.
  useEffect(() => {
    const mo = new MutationObserver(() => vizRef.current?.syncAccent())
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
    return () => mo.disconnect()
  }, [])

  // ── On-screen label ────────────────────────────────────────────────────────
  const [osd, setOsd] = useState({ text: '', show: false })
  const osdTimer = useRef(0)
  const announce = useCallback((text: string): void => {
    setOsd({ text, show: true })
    window.clearTimeout(osdTimer.current)
    osdTimer.current = window.setTimeout(() => setOsd((o) => ({ ...o, show: false })), OSD_MS)
  }, [])
  useEffect(() => () => window.clearTimeout(osdTimer.current), [])

  // ── Idle: toolbar and cursor fade when the mouse rests ─────────────────────
  const [idle, setIdle] = useState(false)
  const overToolbar = useRef(false)
  const idleTimer = useRef(0)
  const wake = useCallback((): void => {
    setIdle(false)
    window.clearTimeout(idleTimer.current)
    idleTimer.current = window.setTimeout(() => {
      if (!overToolbar.current) setIdle(true)
    }, IDLE_MS)
  }, [])
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    root.addEventListener('mousemove', wake)
    wake()
    return () => {
      root.removeEventListener('mousemove', wake)
      window.clearTimeout(idleTimer.current)
      root.removeAttribute('data-viz-idle')
    }
  }, [rootRef, wake])
  // On the root rather than in state here, so the cursor and WRLD's own
  // chrome can fade with the toolbar without WRLD re-rendering.
  // Cursor hiding and the chrome fade are fullscreen-only; on the tab only the toolbar fades.
  useEffect(() => { rootRef.current?.toggleAttribute('data-viz-idle', idle && fullscreen) }, [rootRef, idle, fullscreen])

  // ── Clear of a top nav pill, only when the two would actually overlap ──────
  // The toolbar is right-anchored, so its horizontal span doesn't depend on
  // its top - compare it to the pill's published edges.
  const toolbarRef = useRef<HTMLDivElement>(null)
  const [underPill, setUnderPill] = useState(false)
  useEffect(() => {
    const el = toolbarRef.current
    if (!el) return
    const GAP = 8
    const update = (): void => {
      const cs = getComputedStyle(document.documentElement)
      const left = parseFloat(cs.getPropertyValue('--nav-pill-left'))
      const right = parseFloat(cs.getPropertyValue('--nav-pill-right'))
      const r = el.getBoundingClientRect()
      setUnderPill(Number.isFinite(left) && Number.isFinite(right) && r.left < right + GAP && r.right > left - GAP)
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    window.addEventListener('resize', update)
    window.addEventListener(NAV_PILL_EVENT, update)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', update)
      window.removeEventListener(NAV_PILL_EVENT, update)
    }
  }, [])

  // ── Actions ────────────────────────────────────────────────────────────────
  // Everything the keys can reach reads the stores fresh, since the key
  // listener is registered once.
  const glRef = useRef(glSupported)
  glRef.current = glSupported
  const usableModes = (): string[] =>
    VISUALIZERS.filter((v) => v.id !== 'none' && (!needsWebGL(v) || glRef.current)).map((v) => v.id)

  const cycle = useCallback((dir: 1 | -1): void => {
    // Unlike auto-switch, the arrows also stop on "Off".
    const ids = VISUALIZERS.filter((v) => !needsWebGL(v) || glRef.current).map((v) => v.id)
    const { activeMode: cur, selectMode } = useVizStore.getState()
    let i = ids.indexOf(cur)
    if (i < 0) i = dir > 0 ? -1 : 0
    const next = ids[(i + dir + ids.length) % ids.length]
    selectMode(next, true)
    announce(vizName(next))
  }, [announce])

  // The real widgets out on the desktop (Windows). Off puts away whichever are out and remembers them; on brings
  // that same set back, or all three the first time.
  const desktopWidgetsSupported = desktopWindowsSupported()
  const desktopWidgetsOn = useStore((s) => s.desktop.player.isOn || s.desktop.playlist.isOn || s.desktop.clock.isOn)
  const toggleDesktopWidgets = (): void => {
    const { desktop, setDesktop } = useStore.getState()
    if (desktopWidgetsOn) {
      ls.set('desktopWidgetsOut', DESKTOP_WIDGETS.filter((w) => desktop[w].isOn))
      setDesktop({ player: { isOn: false }, playlist: { isOn: false }, clock: { isOn: false } })
      announce('Desktop widgets off')
    } else {
      const out = ls.get<DesktopWidget[]>('desktopWidgetsOut') ?? DESKTOP_WIDGETS
      setDesktop({ player: { isOn: out.includes('player') }, playlist: { isOn: out.includes('playlist') }, clock: { isOn: out.includes('clock') } })
      announce('Desktop widgets on')
    }
  }

  // The side panel is driven by the page's own queue/lyrics toggle and the
  // app's "Toggle lyrics" hotkey; this only follows the stores to announce it.
  const showQueue = useStore((s) => s.showQueue)
  const lyricsVisible = fm.active ? !lyricsOverride : hasLyrics !== lyricsOverride
  const panel: 'off' | 'lyrics' | 'queue' | 'radio' | 'chat' = fm.active
    ? (lyricsVisible ? fm.tab : 'off')
    : showQueue ? 'queue' : lyricsVisible ? 'lyrics' : 'off'

  const seenPanel = useRef(panel)
  useEffect(() => {
    if (seenPanel.current === panel) return
    seenPanel.current = panel
    announce(panel === 'queue' ? 'Queue' : panel === 'radio' ? 'Radio' : panel === 'chat' ? 'Chat' : panel === 'lyrics' ? 'Lyrics' : 'Panel off')
  }, [panel, announce])
  // ←/→ and V. Capture phase so these run before the Player's document-level
  // hotkeys and stop them for the keys handled here; anything else (Space,
  // L to like, the lyrics toggle) falls through to the app as usual.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      // A dialog or menu open over the fullscreen view owns the keyboard.
      if (hasEscapeLayer()) return
      const combo = eventToCombo(e)
      if (!fullscreen) return
      if (combo === 'ArrowLeft') cycle(-1)
      else if (combo === 'ArrowRight') cycle(1)
      else return
      e.preventDefault()
      e.stopPropagation()
      wake()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [cycle, wake, fullscreen])

  // ── Auto-switch: a random mode per track or album, never saved ─────────────
  const prevTrack = useRef<string | null>(null)
  const prevAlbum = useRef<string | null>(null)
  useEffect(() => {
    const first = prevTrack.current === null
    const trackChanged = trackKey !== prevTrack.current
    const albumChanged = albumKey !== prevAlbum.current
    prevTrack.current = trackKey
    prevAlbum.current = albumKey
    if (first || !trackChanged || !trackKey) return
    const { vizCycle, activeMode: cur, selectMode } = useVizStore.getState()
    if (vizCycle === 'off' || cur === 'none') return
    if (vizCycle === 'album' && !albumChanged) return
    const ids = usableModes().filter((id) => id !== cur)
    if (!ids.length) return
    const next = ids[Math.floor(Math.random() * ids.length)]
    selectMode(next, false)
    announce(vizName(next))
  }, [trackKey, albumKey, announce])

  // The 999 FM card of the Widgets layout (WrldFmWidget); open on its own or while 999 FM is on.
  const fmCardAvailable = useVizStore((s) => s.wrldWidgets && s.wrldFm)
  const fmCardShown = useVizStore((s) => fm.active ? !s.wrldFmCollapsed : s.wrldFmOpen)
  // The listening party card (WrldPartyWidget): always up in a party, so the button folds it there.
  const partyCardAvailable = useVizStore((s) => s.wrldParty)
  const inParty = usePartyStore((s) => !!s.party)
  const partyUnread = usePartyStore((s) => s.unread > 0)
  const partyCardShown = useVizStore((s) => inParty ? !s.wrldPartyCollapsed : s.wrldPartyOpen)
  // The comments card (WrldCommentsWidget), with the playing song's count on its button.
  const commentsCardAvailable = useVizStore((s) => s.wrldComments)
  const commentsCardShown = useVizStore((s) => s.wrldCommentsOpen)
  const commentsSongId = useStore((s) => (s.currentTrack && !s.radioFmActive ? trackIdToSongId(s.currentTrack.id) : null))
  const commentTotal = useCommentSummary(commentsCardAvailable ? commentsSongId : null)?.total ?? 0
  // Opened from the player bar: the down arrow slides WRLD back into it.
  const openedFromBar = useWrldOpenedFrom() !== null
  const tool = 'w-9 h-9 flex items-center justify-center rounded-[10px] transition-colors disabled:opacity-30 disabled:pointer-events-none'
  const toolIdle = 'text-white/60 hover:text-white hover:bg-white/10'
  const toolOn = 'text-[var(--accent)] bg-[rgb(var(--accent-rgb)/0.16)]'

  return (
    <>
      {/* Above WRLD's blurred-art background, beneath its content. */}
      <div ref={hostRef} className="absolute inset-0 pointer-events-none" aria-hidden />
      <WrldMusicVideo onShow={announce} />
      {shownEdge !== null && (
        <div className="absolute inset-0 pointer-events-none" aria-hidden>
          {/* One light whatever the look: a new one per look meant a new WebGL context and its programs built again. */}
          <WrldEdgeLight
            look={shownEdge}
            held={covered}
            onUnsupported={() => setOverlayFailed(true)}
          />
        </div>
      )}
      <WrldBackdrop />

      <div
        ref={toolbarRef}
        // Clear of the Electron title bar outside fullscreen, of a top-docked floating nav
        // pill only when they'd overlap, and of the classic top bar (--wrld-top, WrldView).
        style={{ top: `max(${underPill ? 'calc(var(--nav-pill-top, 0px) + 1rem)' : '1rem'}, ${IS_ELECTRON && !fullscreen ? '2.5rem' : '1rem'}, calc(var(--wrld-top, 0px) + 1rem))`, right: 'calc(var(--wrld-right, 0px) + 1rem)' }}
        className={`absolute z-40 flex items-center gap-0.5 p-[5px] rounded-[14px] bg-black/40 backdrop-blur-xl border border-white/10 transition-[opacity,transform] duration-300 ${
          idle && !showSettings && !showVideos ? 'opacity-0 -translate-y-1.5 pointer-events-none' : ''
        }`}
        onMouseEnter={() => { overToolbar.current = true }}
        onMouseLeave={() => { overToolbar.current = false; wake() }}
      >
        {videoPicker && videoNow && (
          <div className="relative">
            <button
              className={`${tool} ${showVideos ? toolOn : toolIdle}`}
              onClick={() => { setShowVideos((v) => !v); setShowSettings(false) }}
              title="Videos: the song's music video, visualizer or lyric video"
              aria-label="Videos"
              aria-expanded={showVideos}
            >
              <Clapperboard size={16} />
            </button>
            {showVideos && (
              <div className="absolute top-full left-0 mt-2 w-[260px] p-1.5 rounded-[14px] bg-[var(--surface)] border border-[var(--border)] shadow-2xl">
                <p className="px-2.5 pt-1 pb-1.5 text-[11px] font-semibold text-text-muted">Video</p>
                {[
                  { value: null, label: 'Automatic', note: videoPick === null ? (videoNow.active ? 'On' : 'On, none lines up') : '' },
                  ...videoNow.videos.map((v) => ({ value: v.path, label: v.label, note: videoNow.active === v.path ? 'Playing' : videoPick === v.path ? 'Doesn’t line up' : videoNow.serverDefault === v.path ? 'Default' : '' })),
                  { value: 'none', label: 'Visualizer', note: videoPick === 'none' ? 'On' : videoNow.serverDefault === '' ? 'Default' : '' },
                ].map((row) => (
                  <button
                    key={row.value ?? 'auto'}
                    onClick={() => { useVizStore.getState().setWrldVideoPick(videoNow.songPath, row.value); setShowVideos(false) }}
                    className="w-full flex items-baseline gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs text-text-primary hover:bg-[var(--surface-overlay)] transition-colors"
                  >
                    <span className="min-w-0 truncate">{row.label}</span>
                    {row.note && <span className="ml-auto shrink-0 text-[10.5px] font-semibold text-[var(--accent)]">{row.note}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <button
          className={`h-9 px-2.5 flex items-center gap-1.5 rounded-[10px] text-[11px] font-bold tracking-[0.1em] uppercase transition-colors disabled:opacity-30 disabled:pointer-events-none ${fm.active ? (fm.live ? 'text-red-400 bg-red-500/15' : toolOn) : toolIdle}`}
          onClick={fm.toggle}
          disabled={fm.disabled}
          title={fm.active ? 'Turn off 999 FM' : 'Turn on 999 FM'}
          aria-label={fm.active ? 'Turn off 999 FM' : 'Turn on 999 FM'}
          aria-pressed={fm.active}
        >
          <Radio size={15} className={fm.active && fm.live ? 'animate-pulse' : ''} />
          <span>{fm.label}</span>
        </button>
        {fmCardAvailable && (
          <button
            className={`${tool} ${fmCardShown ? toolOn : toolIdle}`}
            onClick={() => {
              const viz = useVizStore.getState()
              // While 999 FM is on the card is always up, so the button folds it instead.
              if (fm.active) viz.setWrldFmCollapsed(!viz.wrldFmCollapsed)
              else viz.setWrldFmOpen(!viz.wrldFmOpen)
            }}
            title={fmCardShown ? (fm.active ? 'Fold the 999 FM card' : 'Close the 999 FM card') : 'Open the 999 FM card: chat, votes and up next, without tuning in'}
            aria-label="999 FM card"
            aria-pressed={fmCardShown}
          >
            <MessagesSquare size={17} />
          </button>
        )}
        {partyCardAvailable && (
          <button
            className={`relative ${tool} ${partyCardShown ? toolOn : toolIdle}`}
            onClick={() => {
              const viz = useVizStore.getState()
              if (inParty) viz.setWrldPartyCollapsed(!viz.wrldPartyCollapsed)
              else viz.setWrldPartyOpen(!viz.wrldPartyOpen)
            }}
            title={partyCardShown ? (inParty ? 'Fold the listening party card' : 'Close the listening party card') : inParty ? 'Open the listening party card' : 'Listening party: start one or join a friend’s'}
            aria-label="Listening party card"
            aria-pressed={partyCardShown}
          >
            <Users size={16} />
            {partyUnread && !partyCardShown && <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-red-500" aria-label="New party messages" />}
          </button>
        )}
        {commentsCardAvailable && (
          <button
            className={`relative ${tool} ${commentsCardShown ? toolOn : toolIdle}`}
            onClick={() => { const viz = useVizStore.getState(); viz.setWrldCommentsOpen(!viz.wrldCommentsOpen) }}
            title={commentsCardShown ? 'Close the comments card' : commentTotal ? `Comments: ${commentTotal} on this song` : 'Comments on this song'}
            aria-label="Comments card"
            aria-pressed={commentsCardShown}
          >
            <MessageCircle size={16} />
            {commentTotal > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-[var(--accent)] text-white text-[9px] font-bold leading-[15px] text-center tabular-nums pointer-events-none">
                {commentTotal > 99 ? '99+' : commentTotal}
              </span>
            )}
          </button>
        )}
        <button
          className={`h-9 px-2.5 flex items-center gap-1.5 rounded-[10px] text-[11px] font-bold tracking-[0.1em] uppercase transition-colors disabled:opacity-30 disabled:pointer-events-none ${randomOn ? toolOn : toolIdle}`}
          onClick={() => setRandomMode(!randomOn)}
          disabled={randomDisabled}
          title={randomOn ? 'Turn off Random' : 'Random: after this song, play random songs'}
          aria-label={randomOn ? 'Turn off Random' : 'Turn on Random'}
          aria-pressed={randomOn}
        >
          <Dices size={15} />
          <span>Random</span>
        </button>
        <span className="w-px h-5 mx-1 bg-white/10" />
        {desktopWidgetsSupported && (
          <button
            className={`${tool} ${desktopWidgetsOn ? toolOn : toolIdle}`}
            onClick={toggleDesktopWidgets}
            title="Desktop widgets: the player, playlist and clock out on your desktop"
            aria-label="Desktop widgets"
            aria-pressed={desktopWidgetsOn}
          >
            <Monitor size={17} />
          </button>
        )}
        <button
          className={`${tool} ${showSettings ? toolOn : toolIdle}`}
          onClick={() => setShowSettings((v) => !v)}
          title="Visualizer settings"
          aria-label="Visualizer settings"
          aria-expanded={showSettings}
        >
          <Settings2 size={17} />
        </button>
        {fullscreen && (
          <>
            <span className="w-px h-5 mx-1 bg-white/10" />
            <button className={`${tool} ${toolIdle}`} onClick={onExit} title="Exit fullscreen (Esc)" aria-label="Exit fullscreen">
              <Minimize2 size={17} />
            </button>
          </>
        )}
        {!fullscreen && (
          <>
            <span className="w-px h-5 mx-1 bg-white/10" />
            <button className={`${tool} ${toolIdle}`} onClick={onEnter} title="Fullscreen" aria-label="Fullscreen">
              <Maximize2 size={16} />
            </button>
            {onPopOutMini && (
              <button className={`${tool} ${toolIdle}`} onClick={onPopOutMini} title="Pop out mini player" aria-label="Pop out mini player">
                <PictureInPicture2 size={15} />
              </button>
            )}
            {openedFromBar && (
              <button className={`${tool} ${toolIdle}`} onClick={() => useStore.getState().minimizeWrld()} title="Minimize WRLD" aria-label="Minimize WRLD">
                <ChevronDown size={19} />
              </button>
            )}
          </>
        )}
        {showSettings && (
          <div
            className={`absolute top-full right-0 mt-2 ${IS_ELECTRON && settingsTab === 'desktop' ? 'w-[460px]' : 'w-[400px]'} max-w-[calc(100vw-2rem)] max-h-[70vh] overflow-y-auto p-4 rounded-[14px] bg-[var(--surface)] border border-[var(--border)] shadow-2xl`}
          >
            {IS_ELECTRON && (
              <div role="tablist" aria-label="Settings" className="flex rounded-lg border border-[var(--border)] overflow-hidden mb-4">
                {([['viz', 'Visualizer'], ['desktop', 'Desktop']] as const).map(([id, label]) => (
                  <button
                    key={id}
                    role="tab"
                    aria-selected={settingsTab === id}
                    onClick={() => pickSettingsTab(id)}
                    className={`flex-1 py-1.5 text-[12px] font-medium transition-colors ${
                      settingsTab === id ? 'bg-accent text-white' : 'text-text-muted hover:text-text-primary hover:bg-[var(--surface-overlay)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {IS_ELECTRON && settingsTab === 'desktop' ? <DesktopSettings heading={false} /> : (
              <>
                <VizControls modes={false} wrldStyle />
                <p className="mt-4 mb-3 pt-4 border-t border-[var(--border)] text-text-secondary text-xs font-semibold">Lyrics</p>
                <LyricsControls />
              </>
            )}
          </div>
        )}
      </div>

      {/* In the toolbar's row, where no layout puts anything (the bottom has the
          player and the menu pill); below it once the window is too narrow. */}
      <div
        className={`absolute left-1/2 top-[calc(var(--wrld-top,0px)+3rem)] max-[1100px]:top-[calc(var(--wrld-top,0px)+6.5rem)] z-40 px-[18px] py-[9px] rounded-[20px] bg-black/45 backdrop-blur-lg text-white text-xs font-bold tracking-[0.12em] uppercase pointer-events-none transition-[opacity,transform] duration-300 ${
          osd.show ? 'opacity-100 -translate-x-1/2 translate-y-0' : 'opacity-0 -translate-x-1/2 -translate-y-2'
        }`}
        role="status"
      >
        {osd.text}
      </div>
    </>
  )
}
