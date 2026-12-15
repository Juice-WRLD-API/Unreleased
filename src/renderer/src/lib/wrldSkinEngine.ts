import { Visualizer, type VizLayout } from './viz'
import { getAnalysisTap } from './audioEffects'

// One WRLD visualizer shared by the WRLD skin's backdrop (WrldSkinBackdrop,
// behind every page) and the WRLD tab (WrldVisualizer), while that skin is on.
// Building an engine costs a GL context and shader compiles, and the switch
// into WRLD used to tear one down and build another on the same frame, which
// stuttered. Here the engine outlives both: whoever holds it gets its canvases
// moved into their own box (the engine draws in a worker, and its placeholder
// canvases keep showing it across DOM moves),
// and the scene runs on without a restart.
//
// Holders rank by priority (WRLD above the backdrop), so the backdrop
// mounting late never takes the engine from an open WRLD. The top holder sets
// the layout (where the cover and text are); the canvases sit in the top
// holder that hosts them. WRLD in the tab doesn't (`hostsCanvas: false`): its
// background is see-through under the skin, so the scene stays in the
// backdrop and never moves on the switch. WRLD fullscreen does host them,
// since its portal covers the backdrop. The engine is disposed when the last
// holder lets go.

interface Holder {
  home: HTMLElement
  priority: number
  layout: () => VizLayout
  /** Whether the canvases move into `home` while this holder ranks highest (default true). */
  hostsCanvas?: boolean
  /** Called when this holder gets the engine back from a higher one. */
  resume?: (viz: Visualizer) => void
}

let engine: { viz: Visualizer; host: HTMLDivElement } | null = null
let holders: Holder[] = []

const engineOwner = (): Holder | undefined =>
  holders.reduce<Holder | undefined>((best, h) => (!best || h.priority >= best.priority ? h : best), undefined)

function buildSharedEngine(): { viz: Visualizer; host: HTMLDivElement } {
  const host = document.createElement('div')
  host.style.cssText = 'position:absolute;inset:0;pointer-events:none'
  const canvas = (): HTMLCanvasElement => {
    const c = document.createElement('canvas')
    c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'
    host.appendChild(c)
    return c
  }
  const viz = new Visualizer(canvas(), canvas(), { offThread: true })
  const tap = getAnalysisTap()
  if (tap) viz.enableAudioNode(tap.ctx, tap.node)
  return { viz, host }
}

/** Takes (or queues for) the shared engine, shown in `home` while this holder ranks highest. */
export function acquireWrldEngine(holder: Holder): Visualizer {
  engine ??= buildSharedEngine()
  holders = holders.filter((h) => h.home !== holder.home)
  holders.push(holder)
  showInOwnerHome()
  return engine.viz
}

/** Lets go of the engine; the next holder in line gets it back, or it's disposed. */
export function releaseWrldEngine(home: HTMLElement): void {
  if (!engine) return
  const wasOwner = engineOwner()?.home === home
  holders = holders.filter((h) => h.home !== home)
  if (!holders.length) {
    engine.viz.dispose()
    engine.host.remove()
    engine = null
    return
  }
  if (wasOwner) {
    showInOwnerHome()
    const next = engineOwner()
    // WRLD may have left it held under a picker or stopped under a video.
    engine.viz.setHeld(false)
    next?.resume?.(engine.viz)
  }
}

/** Whether `home`'s holder is the one showing the engine now. */
export function ownsWrldEngine(home: HTMLElement | null): boolean {
  return !!home && engineOwner()?.home === home
}

function showInOwnerHome(): void {
  const top = engineOwner()
  if (!engine || !top) return
  // The highest holder that hosts canvases; the owner itself if none does
  // (WRLD opened before the backdrop's chunk arrived).
  const canvasHolder = holders
    .filter((h) => h.hostsCanvas !== false)
    .reduce<Holder | undefined>((best, h) => (!best || h.priority >= best.priority ? h : best), undefined) ?? top
  if (engine.host.parentElement !== canvasHolder.home) canvasHolder.home.appendChild(engine.host)
  engine.viz.setLayoutProvider(top.layout)
}
