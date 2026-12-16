import { useEffect, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { VISUALIZERS, needsWebGL, type Visualizer } from '../lib/viz'
import { getAnalysisTap } from '../lib/audioEffects'
import { acquireWrldEngine, ownsWrldEngine, releaseWrldEngine } from '../lib/wrldSkinEngine'
import { smallCoverUrl } from '../lib/juicewrldApi'
import { playingCover } from '../lib/playingCover'
import { ERA_PALETTES } from '../lib/eraPalettes'
import { eraAssetPath } from '../desktop/artColors'
import { useStore } from '../store/useStore'
import { useVizStore } from '../store/vizStore'

// The WRLD skin's moving part: WRLD's own visualizer, drawn behind every page
// over the blurred cover (AmbientBackdrop with html.skin-wrld). It follows
// WRLD's visualizer settings (mode, quality, artwork colors, boost), so the
// scene looks the same on every page as on WRLD. App mounts it (main window
// only) while the skin is on. The engine is shared with WRLD
// (lib/wrldSkinEngine): opening WRLD moves it into WRLD's page and closing
// WRLD brings it back here, so nothing is rebuilt on the switch. Loaded
// lazily, so lib/viz stays out of the main bundle for the other skins.
//
// Dimmed a little (intensity) so text on the pages over it keeps its
// contrast. The engine stops itself while the window is hidden.
const INTENSITY = 0.75
// It runs at full rate behind pages too. Profiled 2026-12-10 (144 Hz, dev
// build): capping it at 30 fps or pausing it on view switches dropped no
// fewer frames, and 30 fps judders on a 144 Hz screen (4 and 5 refreshes per
// frame in turn). The stalls on a switch were the new view mounting on the
// main thread; the engine now draws in a worker (lib/viz/worker.ts), where
// they don't reach it.

const modeFor = (viz: Visualizer, mode: string): string =>
  // A shader mode without WebGL: draw Aurora here, without changing the saved
  // mode (WRLD does the same).
  !viz.glSupported && needsWebGL(VISUALIZERS.find((v) => v.id === mode)) ? 'aurora' : mode

export default function WrldSkinBackdrop(): JSX.Element {
  const isPlaying = useStore((s) => s.isPlaying || s.radioFmActive)
  const art = useStore((s) => (s.radioFmActive
    ? s.radioFmMatchedSong?.imageUrl
    : playingCover(s.currentTrackFull, s.currentTrack, s.offlineTracks)) || null)
  const { activeMode, vizQuality, vizUseArtwork, vizBoost } = useVizStore(useShallow((s) => ({
    activeMode: s.activeMode,
    vizQuality: s.vizQuality,
    vizUseArtwork: s.vizUseArtwork,
    vizBoost: s.vizBoost,
  })))
  const off = activeMode === 'none'

  const hostRef = useRef<HTMLDivElement>(null)
  const vizRef = useRef<Visualizer | null>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host || off) return
    vizRef.current = acquireWrldEngine({
      home: host,
      priority: 0,
      layout: () => ({ focus: null, protect: [], intensity: INTENSITY }),
      // Back from WRLD: run at full rate again, even if WRLD's video had it stopped.
      resume: (viz) => {
        const { activeMode: mode } = useVizStore.getState()
        if (mode === 'none') return
        viz.setMode(modeFor(viz, mode))
        viz.start()
      },
    })
    return () => {
      vizRef.current = null
      releaseWrldEngine(host)
    }
  }, [off])

  useEffect(() => { vizRef.current?.setQuality(vizQuality) }, [vizQuality, off])
  useEffect(() => { vizRef.current?.setBoost(vizBoost) }, [vizBoost, off])
  useEffect(() => { vizRef.current?.setUsePalette(vizUseArtwork) }, [vizUseArtwork, off])

  useEffect(() => {
    const viz = vizRef.current
    if (!viz) return
    // Same as WRLD: era images have baked palettes (no CORS to sample them).
    const era = art ? eraAssetPath(art) : null
    if (era) viz.setArtworkPalette(ERA_PALETTES[era] ?? null)
    else void viz.setArtwork(art ? (smallCoverUrl(art) ?? art) : '')
  }, [art, off])

  useEffect(() => {
    const viz = vizRef.current
    if (!viz) return
    viz.setPlaying(isPlaying)
    // The audio graph is built on the first play; pick it up once it exists.
    if (!viz.audioActive) {
      const tap = getAnalysisTap()
      if (tap) viz.enableAudioNode(tap.ctx, tap.node)
    }
  }, [isPlaying, off])

  useEffect(() => {
    const viz = vizRef.current
    // While WRLD holds the engine, its own mode effect starts and stops it
    // (it stops under a music video).
    if (!viz || off || !ownsWrldEngine(hostRef.current)) return
    viz.setMode(modeFor(viz, activeMode))
    viz.syncAccent()
    viz.start()
  }, [activeMode, off])

  // Follow the accent wherever it's written (skins, picker, /theme).
  useEffect(() => {
    const mo = new MutationObserver(() => vizRef.current?.syncAccent())
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
    return () => mo.disconnect()
  }, [])

  return <div ref={hostRef} className="app-wrld-viz" aria-hidden />
}
