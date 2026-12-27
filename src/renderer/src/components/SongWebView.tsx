import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Info, Maximize2, Minus, Monitor, Play, Plus, RefreshCw, Search, X } from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import { ELECTRON_TITLEBAR_CLEARANCE_Y, IS_ELECTRON, IS_MOBILE } from '../lib/platform'
import { errorMessage } from '../lib/format'
import { getSongGraph, type EdgeKind, type SongGraph } from '../lib/discoveryApi'
import { songWebLayout } from '../lib/songWeb'
import { PageHeader } from './PageHeader'
import ThemedSelect from './ThemedSelect'
import { GLASS_SEARCH, GLASS_SEARCH_WRAP, glassPillButton } from './glassControls'
import { compact, DiscoveryPage, EmptyNote, playSongIds, plural } from './discoveryShared'
import { useKept } from '../hooks/useKept'

// The song web (`song-web`, /web): every song as a dot, colored by era,
// linked to songs that share a producer, an album, a key or a close tempo
// (/web/graph/, docs/36-discovery.md). The layout comes from a worker and is
// cached by the graph's hash (lib/songWeb.ts). The camera lives in refs and
// the canvas redraws on demand, so panning and zooming never re-render React.
// Nothing drifts: the layout is still, and camera moves are instant under
// reduced motion.

type View = { s: number; x: number; y: number }

const KIND_LABELS: Record<EdgeKind, string> = {
  producer: 'Same producer',
  album: 'Same album',
  key: 'Same key',
  tempo: 'Close tempo',
}
const KIND_HUES: Record<EdgeKind, number> = { producer: 205, album: 32, key: 285, tempo: 145 }
const MIN_SCALE = 0.05
const MAX_SCALE = 14
const CELL = 24
const CARD_WIDTH = 300

// Hues go round by the golden angle from the biggest era down, so the eras that
// fill the map look nothing alike (by their order the six biggest were all green
// to cyan).
function eraColors(sizes: number[]): string[] {
  const out = sizes.map(() => 'hsl(220 8% 58%)')
  sizes.map((size, e) => ({ size, e })).sort((a, b) => b.size - a.size || a.e - b.e)
    .forEach(({ e }, rank) => { out[e] = `hsl(${Math.round(140 + rank * 137.508) % 360} 66% 62%)` })
  return out
}

function nodeRadius(plays: number): number {
  return 2.4 + Math.log10(1 + plays) * 1.2
}

function reducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

function categoryLabel(c: string | undefined): string {
  if (!c) return ''
  const s = c.replace(/_/g, ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const cellKey = (cx: number, cy: number): number => (cx + 50000) * 100000 + (cy + 50000)

export default function SongWebView(): JSX.Element {
  return IS_MOBILE ? <PhoneNote /> : <SongWeb />
}

function PhoneNote(): JSX.Element {
  return (
    <DiscoveryPage view="song-web" title="Song web">
      <EmptyNote icon={<Monitor size={32} />}>
        The song web needs a bigger screen. Open it on a computer, at player.juicewrldapi.com or in the desktop app.
      </EmptyNote>
    </DiscoveryPage>
  )
}

function SongWeb(): JSX.Element {
  const { goBack, appMenuPosition } = useStorePick('goBack', 'appMenuPosition')
  const [graph, setGraph] = useState<SongGraph | null>(null)
  const [pos, setPos] = useState<Float32Array | null>(null)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [turn, setTurn] = useState(0)
  const [kinds, setKinds] = useState<Set<EdgeKind> | null>(null)
  // The era and the picked song are places in the graph's lists. What's kept
  // for coming back are the era's name and the song's id: the web may have been
  // rebuilt since.
  const [era, setEra] = useState('')
  const [focus, setFocus] = useState<number | null>(null)
  const [left, setLeft] = useKept<{ era: string; song: number | null }>('songweb.left', { era: '', song: null })
  const backTo = useRef<number | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [q, setQ] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<View>({ s: 1, x: 0, y: 0 })
  const sizeRef = useRef({ w: 0, h: 0, dpr: 1 })
  const fittedRef = useRef(false)
  // True while the map shows the automatic fit. Any drag, zoom or jump to a
  // song clears it; until then a resize fits again rather than only
  // re-centring, since the box can still be settling after the first fit.
  const autoFitRef = useRef(true)
  const fitRef = useRef<(animate: boolean) => boolean>(() => false)
  const frameRef = useRef(0)
  const tweenRef = useRef(0)
  const dragRef = useRef<{ id: number; sx: number; sy: number; vx: number; vy: number; moved: boolean } | null>(null)
  const drawRef = useRef<() => void>(() => {})

  useEffect(() => {
    const ctrl = new AbortController()
    setError('')
    setProgress(0)
    setPos(null)
    ;(async () => {
      const g = await getSongGraph(ctrl.signal)
      if (ctrl.signal.aborted) return
      setGraph(g)
      const eraAt = g.eras.indexOf(left.era)
      const songAt = left.song == null ? -1 : g.nodes.findIndex((n) => n[0] === left.song)
      setEra(eraAt < 0 ? '' : String(eraAt))
      setFocus(songAt < 0 ? null : songAt)
      backTo.current = songAt < 0 ? null : songAt
      setKinds((k) => k ?? new Set(g.kinds.filter((kind) => (g.edge_counts[kind] ?? 0) > 0)))
      const p = await songWebLayout(g, setProgress, ctrl.signal)
      if (!ctrl.signal.aborted) { fittedRef.current = false; autoFitRef.current = true; setPos(p) }
    })().catch((e) => { if (!ctrl.signal.aborted) setError(errorMessage(e, "Couldn't load the song web")) })
    return () => ctrl.abort()
  }, [turn])

  const model = useMemo(() => {
    if (!graph || !pos || pos.length !== graph.nodes.length * 2) return null
    const n = graph.nodes.length
    const eraCount = graph.eras.length
    const radius = new Float32Array(n)
    const eraOf = new Int16Array(n)
    graph.nodes.forEach((node, i) => { radius[i] = nodeRadius(node[3]); eraOf[i] = node[2] })
    const byEra: number[][] = Array.from({ length: eraCount + 1 }, () => [])
    for (let i = 0; i < n; i++) byEra[eraOf[i] < 0 ? eraCount : eraOf[i]].push(i)
    const adj: [number, number, number][][] = Array.from({ length: n }, () => [])
    const byKind: number[][] = graph.kinds.map(() => [])
    for (const [a, b, k, w] of graph.edges) {
      if (a >= n || b >= n || !byKind[k]) continue
      adj[a].push([b, k, w])
      adj[b].push([a, k, w])
      byKind[k].push(a, b)
    }
    const grid = new Map<number, number[]>()
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (let i = 0; i < n; i++) {
      const x = pos[i * 2], y = pos[i * 2 + 1]
      const key = cellKey(Math.floor(x / CELL), Math.floor(y / CELL))
      const cell = grid.get(key)
      if (cell) cell.push(i); else grid.set(key, [i])
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
    // Era labels sit above each cluster.
    const labels = byEra.map((list) => {
      if (!list.length) return null
      let sx = 0, top = Infinity
      for (const i of list) { sx += pos[i * 2]; top = Math.min(top, pos[i * 2 + 1]) }
      return { x: sx / list.length, y: top }
    })
    // The biggest eras' names go first, so where two would meet the smaller
    // one waits until there is room (zooming in makes it).
    const labelOrder = byEra.map((_l, e) => e).filter((e) => e < eraCount && labels[e]).sort((a, b) => byEra[b].length - byEra[a].length)
    // One color for the songs that belong to no era.
    const colors = [...eraColors(byEra.slice(0, eraCount).map((l) => l.length)), 'hsl(220 8% 58%)']
    return { n, eraCount, radius, eraOf, byEra, adj, byKind, grid, bounds: { minX, minY, maxX, maxY }, labels, labelOrder, colors }
  }, [graph, pos])

  const colorOf = (e: number): string => model?.colors[e < 0 ? model.eraCount : e] ?? 'transparent'

  const eraIdx = era === '' ? null : Number(era)
  const lit = useMemo(() => {
    if (focus == null || !model || !graph || !kinds) return null
    const set = new Set<number>([focus])
    for (const [o, k] of model.adj[focus]) if (kinds.has(graph.kinds[k])) set.add(o)
    return set
  }, [focus, model, graph, kinds])

  const schedule = useCallback(() => {
    if (frameRef.current) return
    frameRef.current = requestAnimationFrame(() => { frameRef.current = 0; drawRef.current() })
  }, [])

  drawRef.current = () => {
    const c = canvasRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    const { w, h, dpr } = sizeRef.current
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    if (!model || !graph || !pos || !kinds || !w || !h) return
    const v = viewRef.current
    const style = getComputedStyle(c)
    const ink = style.color
    const font = style.fontFamily
    const pad = 24
    const on = (x: number, y: number): boolean => x > -pad && x < w + pad && y > -pad && y < h + pad

    // Links: each era's own in its color, the ones between eras behind them
    // and fainter (there are three times as many).
    ctx.lineCap = 'round'
    ctx.lineWidth = Math.min(1, 0.35 + v.s * 0.25)
    const between = new Path2D()
    const within = model.byEra.map(() => new Path2D())
    graph.kinds.forEach((kind, k) => {
      if (!kinds.has(kind)) return
      const list = model.byKind[k]
      for (let e = 0; e < list.length; e += 2) {
        const a = list[e], b = list[e + 1]
        const ea = model.eraOf[a], eb = model.eraOf[b]
        if (eraIdx != null && ea !== eraIdx && eb !== eraIdx) continue
        const ax = pos[a * 2] * v.s + v.x, ay = pos[a * 2 + 1] * v.s + v.y
        const bx = pos[b * 2] * v.s + v.x, by = pos[b * 2 + 1] * v.s + v.y
        if (!on(ax, ay) && !on(bx, by)) continue
        const path = ea === eb && ea >= 0 ? within[ea] : between
        path.moveTo(ax, ay)
        path.lineTo(bx, by)
      }
    })
    ctx.strokeStyle = ink
    ctx.globalAlpha = focus == null ? Math.min(0.06, 0.006 + v.s * 0.014) : 0.012
    ctx.stroke(between)
    ctx.globalAlpha = focus == null ? Math.min(0.42, 0.16 + v.s * 0.08) : 0.06
    within.forEach((path, e) => { ctx.strokeStyle = model.colors[e]; ctx.stroke(path) })
    if (focus != null) {
      const fx = pos[focus * 2] * v.s + v.x, fy = pos[focus * 2 + 1] * v.s + v.y
      ctx.lineWidth = 1.6
      ctx.globalAlpha = 0.85
      for (const kind of graph.kinds) {
        if (!kinds.has(kind)) continue
        ctx.strokeStyle = `hsl(${KIND_HUES[kind]} 75% 60%)`
        ctx.beginPath()
        for (const [o, k] of model.adj[focus]) {
          if (graph.kinds[k] !== kind) continue
          ctx.moveTo(fx, fy)
          ctx.lineTo(pos[o * 2] * v.s + v.x, pos[o * 2 + 1] * v.s + v.y)
        }
        ctx.stroke()
      }
    }

    // Songs, one fill per era for the lit and the dimmed.
    const screenR = (i: number): number => Math.max(1.3, Math.min(model.radius[i] * v.s, model.radius[i] * 2.2))
    for (let e = 0; e <= model.eraCount; e++) {
      const list = model.byEra[e]
      if (!list.length) continue
      const full = new Path2D()
      const dim = new Path2D()
      for (const i of list) {
        const x = pos[i * 2] * v.s + v.x, y = pos[i * 2 + 1] * v.s + v.y
        if (!on(x, y)) continue
        const r = screenR(i)
        const dimmed = (eraIdx != null && model.eraOf[i] !== eraIdx) || (lit != null && !lit.has(i))
        const path = dimmed ? dim : full
        path.moveTo(x + r, y)
        path.arc(x, y, r, 0, Math.PI * 2)
      }
      ctx.fillStyle = model.colors[e]
      ctx.globalAlpha = 0.16
      ctx.fill(dim)
      ctx.globalAlpha = 0.92
      ctx.fill(full)
    }

    // Rings.
    ctx.strokeStyle = ink
    ctx.globalAlpha = 1
    for (const [i, width, gap] of [[focus, 2, 3], [hover, 1.5, 2]] as [number | null, number, number][]) {
      if (i == null) continue
      ctx.lineWidth = width
      ctx.beginPath()
      ctx.arc(pos[i * 2] * v.s + v.x, pos[i * 2 + 1] * v.s + v.y, screenR(i) + gap, 0, Math.PI * 2)
      ctx.stroke()
    }

    // Era names above their clusters (hidden while a song is focused).
    ctx.fillStyle = ink
    if (focus == null) {
      ctx.textAlign = 'center'
      const taken: [number, number, number, number][] = []
      for (const e of model.labelOrder) {
        const l = model.labels[e]
        if (!l) continue
        const px = Math.round(11 + Math.min(5, Math.sqrt(model.byEra[e].length) / 5))
        const x = l.x * v.s + v.x, y = Math.max(l.y * v.s + v.y - 10, px + 6)
        if (!on(x, y)) continue
        ctx.font = `600 ${px}px ${font}`
        const half = ctx.measureText(graph.eras[e]).width / 2 + 5
        const box: [number, number, number, number] = [x - half, y - px, x + half, y + 5]
        if (eraIdx !== e && taken.some((o) => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1])) continue
        taken.push(box)
        ctx.globalAlpha = eraIdx != null && eraIdx !== e ? 0.25 : 0.88
        ctx.fillText(graph.eras[e], x, y)
      }
    }
    // Song names: the focused song and its links, or everything on screen
    // once zoomed in far enough. A name goes right of its dot, or left where
    // another one is in the way; with no room on either side it waits for a
    // closer look (or the pointer). The most played go first.
    ctx.font = `500 11px ${font}`
    ctx.textAlign = 'left'
    ctx.globalAlpha = 0.85
    const named: number[] = []
    if (lit) named.push(...lit)
    else if (v.s > 2.4) {
      for (let i = 0; i < model.n && named.length < 250; i++) {
        const x = pos[i * 2] * v.s + v.x, y = pos[i * 2 + 1] * v.s + v.y
        if (x > 0 && x < w && y > 0 && y < h && (eraIdx == null || model.eraOf[i] === eraIdx)) named.push(i)
      }
    }
    const first = (i: number): number => (i === hover ? 2 : i === focus ? 1 : 0)
    named.sort((a, b) => first(b) - first(a) || graph.nodes[b][3] - graph.nodes[a][3])
    const names: [number, number, number][] = [] // left, right, baseline
    for (const i of named) {
      const x = pos[i * 2] * v.s + v.x, y = pos[i * 2 + 1] * v.s + v.y
      if (!on(x, y)) continue
      const wide = ctx.measureText(graph.nodes[i][1]).width
      const off = screenR(i) + 4
      const at = [x + off, x - off - wide].find((l) => names.every(([a, b, line]) => l > b + 6 || l + wide < a - 6 || Math.abs(y - line) > 12))
      if (at === undefined && !first(i)) continue
      const left = at ?? x + off
      names.push([left, left + wide, y])
      ctx.fillText(graph.nodes[i][1], left, y + 4)
    }
    ctx.globalAlpha = 1
  }

  useEffect(() => { schedule() }, [schedule, model, kinds, era, focus, hover, lit])
  // Reset the ids too: a remount (Strict Mode does one) would otherwise see a
  // frame still "pending" and schedule() would never draw again.
  useEffect(() => () => {
    cancelAnimationFrame(frameRef.current); frameRef.current = 0
    cancelAnimationFrame(tweenRef.current); tweenRef.current = 0
  }, [])

  const stopTween = (): void => { cancelAnimationFrame(tweenRef.current); tweenRef.current = 0 }

  const moveTo = useCallback((target: View, animate: boolean) => {
    cancelAnimationFrame(tweenRef.current)
    tweenRef.current = 0
    const { w, h } = sizeRef.current
    if (!animate || reducedMotion() || !w) { viewRef.current = target; schedule(); return }
    const a = { ...viewRef.current }
    const from = { x: (w / 2 - a.x) / a.s, y: (h / 2 - a.y) / a.s }
    const to = { x: (w / 2 - target.x) / target.s, y: (h / 2 - target.y) / target.s }
    const start = performance.now()
    const step = (now: number): void => {
      const u = Math.min(1, (now - start) / 520)
      const t = u * u * (3 - 2 * u)
      const s = Math.exp(Math.log(a.s) + (Math.log(target.s) - Math.log(a.s)) * t)
      const cx = from.x + (to.x - from.x) * t, cy = from.y + (to.y - from.y) * t
      viewRef.current = { s, x: w / 2 - cx * s, y: h / 2 - cy * s }
      drawRef.current()
      tweenRef.current = u < 1 ? requestAnimationFrame(step) : 0
    }
    tweenRef.current = requestAnimationFrame(step)
  }, [schedule])

  // Returns whether it could fit: it needs the layout and the box's size.
  const fit = useCallback((animate: boolean): boolean => {
    const { w, h } = sizeRef.current
    if (!model || !w || !h) return false
    autoFitRef.current = true
    const b = model.bounds
    const top = 34, edge = 18
    const s = Math.max(MIN_SCALE, Math.min(MAX_SCALE, Math.min((w - edge * 2) / (b.maxX - b.minX), (h - top - edge) / (b.maxY - b.minY))))
    const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2
    moveTo({ s, x: w / 2 - cx * s, y: (h + top - edge) / 2 - cy * s }, animate)
    return true
  }, [model, moveTo])
  fitRef.current = fit

  const centreOn = useCallback((i: number) => {
    const { w, h } = sizeRef.current
    if (!pos || !w) return
    autoFitRef.current = false
    const s = Math.max(viewRef.current.s, 1.8)
    // Leave room for the song card on the right.
    const cx = w > CARD_WIDTH * 2 ? (w - CARD_WIDTH) / 2 : w / 2
    moveTo({ s, x: cx - pos[i * 2] * s, y: h / 2 - pos[i * 2 + 1] * s }, true)
  }, [pos, moveTo])

  // Canvas size follows its box.
  useEffect(() => {
    const wrap = wrapRef.current, c = canvasRef.current
    if (!wrap || !c) return
    const ro = new ResizeObserver(() => {
      const r = wrap.getBoundingClientRect()
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const { w: ow, h: oh } = sizeRef.current
      sizeRef.current = { w: r.width, h: r.height, dpr }
      c.width = Math.round(r.width * dpr)
      c.height = Math.round(r.height * dpr)
      c.style.width = `${r.width}px`
      c.style.height = `${r.height}px`
      // Keep the middle of the map in the middle, or fit again while the
      // map still shows the automatic fit.
      if (autoFitRef.current && fitRef.current(false)) {
        fittedRef.current = true
        return
      }
      if (fittedRef.current && ow && oh) {
        viewRef.current = { ...viewRef.current, x: viewRef.current.x + (r.width - ow) / 2, y: viewRef.current.y + (r.height - oh) / 2 }
      }
      drawRef.current()
    })
    ro.observe(wrap)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    // The layout may arrive before or after the box is measured; whichever
    // comes last fits (the resize observer covers the other order).
    if (!model || fittedRef.current) return
    if (fit(false)) fittedRef.current = true
  })
  // Back to the song that was picked.
  useEffect(() => {
    if (backTo.current == null || !model || !fittedRef.current) return
    centreOn(backTo.current)
    backTo.current = null
  })
  useEffect(() => {
    if (graph) setLeft({ era: era === '' ? '' : graph.eras[Number(era)] ?? '', song: focus == null ? null : graph.nodes[focus]?.[0] ?? null })
  }, [graph, era, focus, setLeft])

  const hit = useCallback((px: number, py: number): number | null => {
    if (!model || !pos) return null
    const v = viewRef.current
    const wx = (px - v.x) / v.s, wy = (py - v.y) / v.s
    const reach = Math.max(8, 7 / v.s)
    const span = Math.ceil(reach / CELL)
    const cx = Math.floor(wx / CELL), cy = Math.floor(wy / CELL)
    let best: number | null = null
    let bestD = Infinity
    for (let dx = -span; dx <= span; dx++) {
      for (let dy = -span; dy <= span; dy++) {
        const cell = model.grid.get(cellKey(cx + dx, cy + dy))
        if (!cell) continue
        for (const i of cell) {
          if (eraIdx != null && model.eraOf[i] !== eraIdx) continue
          const ddx = pos[i * 2] - wx, ddy = pos[i * 2 + 1] - wy
          const d = Math.sqrt(ddx * ddx + ddy * ddy)
          const limit = Math.max(model.radius[i], 7 / v.s)
          if (d <= limit && d < bestD) { best = i; bestD = d }
        }
      }
    }
    return best
  }, [model, pos, eraIdx])

  const zoomAt = useCallback((px: number, py: number, factor: number) => {
    stopTween()
    autoFitRef.current = false
    const v = viewRef.current
    const s = Math.max(MIN_SCALE, Math.min(MAX_SCALE, v.s * factor))
    const k = s / v.s
    viewRef.current = { s, x: px - (px - v.x) * k, y: py - (py - v.y) * k }
    setHover(null)
    schedule()
  }, [schedule])

  // The wheel zooms; it needs a listener that isn't passive to keep it from
  // the page's smooth wheel (the canvas is also marked data-native-wheel).
  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const r = c.getBoundingClientRect()
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1
      zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * unit * 0.0018))
    }
    c.addEventListener('wheel', onWheel, { passive: false })
    return () => c.removeEventListener('wheel', onWheel)
  }, [zoomAt])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || focus == null) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return
      setFocus(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [focus])

  const local = (e: React.PointerEvent | React.MouseEvent): [number, number] => {
    const r = canvasRef.current!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    if (e.button !== 0) return
    stopTween()
    e.currentTarget.setPointerCapture(e.pointerId)
    const v = viewRef.current
    dragRef.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y, moved: false }
  }
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const drag = dragRef.current
    if (drag && drag.id === e.pointerId) {
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 4) { drag.moved = true; setHover(null) }
      if (drag.moved) {
        autoFitRef.current = false
        viewRef.current = { ...viewRef.current, x: drag.vx + dx, y: drag.vy + dy }
        schedule()
      }
      return
    }
    const [px, py] = local(e)
    const i = hit(px, py)
    setHover((prev) => (prev === i ? prev : i))
  }
  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const drag = dragRef.current
    dragRef.current = null
    if (!drag || drag.id !== e.pointerId || drag.moved) return
    const [px, py] = local(e)
    setFocus(hit(px, py))
  }
  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>): void => {
    if (!graph) return
    const [px, py] = local(e)
    const i = hit(px, py)
    if (i != null) void playSongIds([graph.nodes[i][0]])
  }

  const zoomBy = (factor: number): void => {
    const { w, h } = sizeRef.current
    zoomAt(w / 2, h / 2, factor)
  }

  const pick = (i: number): void => {
    setFocus(i)
    setQ('')
    setSearchOpen(false)
    centreOn(i)
  }

  const matches = useMemo(() => {
    const needle = q.trim().toLowerCase()
    if (!graph || !needle) return []
    const out: { i: number; starts: boolean; plays: number }[] = []
    graph.nodes.forEach((node, i) => {
      const name = node[1].toLowerCase()
      const at = name.indexOf(needle)
      if (at >= 0) out.push({ i, starts: at === 0, plays: node[3] })
    })
    out.sort((a, b) => Number(b.starts) - Number(a.starts) || b.plays - a.plays)
    return out.slice(0, 8).map((m) => m.i)
  }, [graph, q])

  const eraOptions = useMemo(() => [
    { value: '', label: 'Every era' },
    ...(graph?.eras ?? []).map((name, i) => ({ value: String(i), label: name })).filter((_o, i) => !model || model.byEra[i]?.length > 0),
  ], [graph, model])

  const toggleKind = (kind: EdgeKind): void => {
    setKinds((prev) => {
      const next = new Set(prev ?? [])
      if (next.has(kind)) next.delete(kind); else next.add(kind)
      return next
    })
  }

  const back = (): void => goBack()

  // Hover card sits beside the dot.
  let tip: { left: number; top: number; i: number } | null = null
  if (hover != null && pos && !dragRef.current) {
    const v = viewRef.current
    tip = { i: hover, left: pos[hover * 2] * v.s + v.x + 12, top: pos[hover * 2 + 1] * v.s + v.y + 12 }
  }

  const focused = focus != null && graph ? graph.nodes[focus] : null
  const neighbours = useMemo(() => {
    if (focus == null || !model || !graph || !kinds) return []
    return graph.kinds.filter((kind) => kinds.has(kind)).map((kind) => ({
      kind,
      items: model.adj[focus]
        .filter(([, k]) => graph.kinds[k] === kind)
        .sort((a, b) => b[2] - a[2] || graph.nodes[b[0]][3] - graph.nodes[a[0]][3])
        .map(([o]) => o),
    })).filter((g) => g.items.length > 0)
  }, [focus, model, graph, kinds])

  return (
    <div
      className="flex-1 min-h-0 flex flex-col px-4 md:px-6 pb-4"
      style={{ paddingTop: IS_ELECTRON && appMenuPosition !== 'title-bar' ? ELECTRON_TITLEBAR_CLEARANCE_Y : 24 }}
    >
      <PageHeader
        view="song-web"
        title="Song web"
        className="mb-3"
        subtitle={graph ? `${plural(graph.nodes.length, 'song')}, colored by era and linked to songs they share something with.` : 'Every song, colored by era and linked to songs they share something with.'}
        onBack={back}
        actions={(
          <button onClick={() => setTurn((t) => t + 1)} className={glassPillButton(false)} title="Reload" aria-label="Reload">
            <RefreshCw size={14} />
          </button>
        )}
      />

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className={`${GLASS_SEARCH_WRAP} w-64`}>
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
          <input
            value={q}
            onChange={(e) => { setQ(e.target.value); setSearchOpen(true) }}
            onFocus={() => setSearchOpen(true)}
            onBlur={() => setSearchOpen(false)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matches.length) pick(matches[0])
              if (e.key === 'Escape') { setQ(''); setSearchOpen(false) }
            }}
            placeholder="Find a song"
            aria-label="Find a song"
            disabled={!model}
            className={`${GLASS_SEARCH} pl-9 pr-9`}
          />
          {q && (
            <button onClick={() => setQ('')} aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-text-muted hover:text-text-primary">
              <X size={13} />
            </button>
          )}
          {searchOpen && matches.length > 0 && graph && (
            <div className="absolute left-0 right-0 top-full mt-1 z-30 menu-glass overflow-hidden">
              {matches.map((i) => (
                <button
                  key={i}
                  onMouseDown={(e) => { e.preventDefault(); pick(i) }}
                  className="w-full text-left px-3 py-1.5 text-sm text-text-primary hover:bg-[var(--fill)] flex items-center gap-2"
                >
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: colorOf(graph.nodes[i][2]) }} />
                  <span className="truncate flex-1">{graph.nodes[i][1]}</span>
                  <span className="text-[11px] text-text-muted truncate max-w-[40%]">{graph.eras[graph.nodes[i][2]] ?? ''}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <ThemedSelect
          value={era}
          onChange={(v) => { setEra(v); setFocus(null) }}
          options={eraOptions}
          className="glass-field glass-specular relative h-9 px-3.5 rounded-full text-xs text-text-primary min-w-[120px]"
        />
        {graph && kinds && graph.kinds.map((kind) => {
          const count = graph.edge_counts[kind] ?? 0
          const on = kinds.has(kind)
          return (
            <button
              key={kind}
              onClick={() => toggleKind(kind)}
              disabled={count === 0}
              aria-pressed={on}
              title={count === 0 ? 'Data coming: these links show once songs have this filled in' : `${compact(count)} links`}
              className={`h-9 px-3 rounded-full text-xs inline-flex items-center gap-1.5 transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${on ? 'bg-[var(--fill-strong)] text-text-primary' : 'bg-[var(--fill)] text-text-muted hover:text-text-primary'}`}
            >
              <span className="w-2 h-2 rounded-full" style={{ background: `hsl(${KIND_HUES[kind]} 75% 60%)`, opacity: on ? 1 : 0.4 }} />
              {KIND_LABELS[kind]}
              {count === 0 && <span className="text-[10px] text-text-muted">data coming</span>}
            </button>
          )
        })}
      </div>

      <div ref={wrapRef} className="glass-pane relative flex-1 min-h-[320px] rounded-2xl overflow-hidden">
        <canvas
          ref={canvasRef}
          data-native-wheel
          className={`absolute inset-0 block text-text-primary touch-none ${hover != null ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => { dragRef.current = null }}
          onPointerLeave={() => setHover(null)}
          onDoubleClick={onDoubleClick}
          role="img"
          aria-label="Map of songs. Use the search box to find a song and see its links."
        />

        {!model && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
            {error ? (
              <>
                <p className="text-text-muted text-sm mb-3">{error}</p>
                <button onClick={() => setTurn((t) => t + 1)} className={glassPillButton(false)}>Try again</button>
              </>
            ) : (
              <>
                <p className="text-text-muted text-sm mb-2">{graph ? `Laying out ${plural(graph.nodes.length, 'song')}…` : 'Loading the catalogue…'}</p>
                {graph && (
                  <div className="w-48 h-1 rounded-full bg-[var(--fill)] overflow-hidden">
                    <div className="h-full bg-accent rounded-full" style={{ width: `${Math.round(progress * 100)}%` }} />
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {tip && graph && (
          <div
            className="absolute z-10 pointer-events-none rounded-lg bg-surface-raised border border-[var(--border)] shadow-lg px-2.5 py-1.5 max-w-[240px]"
            style={{ left: tip.left, top: tip.top }}
          >
            <p className="text-xs font-semibold text-text-primary truncate">{graph.nodes[tip.i][1]}</p>
            <p className="text-[11px] text-text-muted truncate">
              {[graph.eras[graph.nodes[tip.i][2]], categoryLabel(graph.categories[graph.nodes[tip.i][4]]), `${compact(graph.nodes[tip.i][3])} plays`].filter(Boolean).join(' · ')}
            </p>
          </div>
        )}

        {model && (
          <div className="absolute left-3 bottom-3 flex items-center gap-1">
            <button onClick={() => zoomBy(1.4)} className={glassPillButton(false)} title="Zoom in" aria-label="Zoom in"><Plus size={14} /></button>
            <button onClick={() => zoomBy(1 / 1.4)} className={glassPillButton(false)} title="Zoom out" aria-label="Zoom out"><Minus size={14} /></button>
            <button onClick={() => fit(true)} className={glassPillButton(false)} title="Show everything" aria-label="Show everything"><Maximize2 size={14} /></button>
            <span className="ml-2 text-[11px] text-text-muted hidden lg:inline">Drag to move, scroll to zoom, click a song to see its links, double-click to play.</span>
          </div>
        )}

        {focused && focus != null && graph && (
          <div
            className="absolute right-3 top-3 bottom-3 menu-glass is-panel flex flex-col overflow-hidden"
            style={{ width: CARD_WIDTH }}
          >
            <div className="p-4 border-b border-[var(--border)]">
              <div className="flex items-start gap-2">
                <span className="mt-1.5 w-2.5 h-2.5 rounded-full shrink-0" style={{ background: colorOf(focused[2]) }} />
                <div className="min-w-0 flex-1">
                  <p className="text-text-primary font-semibold leading-snug break-words">{focused[1]}</p>
                  <p className="text-xs text-text-muted mt-0.5">
                    {[graph.eras[focused[2]], categoryLabel(graph.categories[focused[4]]), `${compact(focused[3])} plays`].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <button onClick={() => setFocus(null)} aria-label="Close" title="Close (Esc)" className="p-1 rounded-full text-text-muted hover:text-text-primary hover:bg-[var(--fill)]">
                  <X size={14} />
                </button>
              </div>
              <div className="flex gap-2 mt-3">
                <button onClick={() => void playSongIds([focused[0]])} className="h-8 px-3 rounded-full bg-accent text-white text-xs font-medium inline-flex items-center gap-1.5">
                  <Play size={13} /> Play
                </button>
                <button onClick={() => useStore.getState().setInfoSongId(focused[0])} className="h-8 px-3 rounded-full bg-[var(--fill)] hover:bg-[var(--fill-strong)] text-text-primary text-xs inline-flex items-center gap-1.5">
                  <Info size={13} /> Song info
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4">
              {neighbours.length === 0 && <p className="text-xs text-text-muted px-1">No links for this song with the kinds picked above.</p>}
              {neighbours.map(({ kind, items }) => (
                <div key={kind}>
                  <div className="flex items-center gap-2 px-1 mb-1">
                    <span className="w-2 h-2 rounded-full" style={{ background: `hsl(${KIND_HUES[kind]} 75% 60%)` }} />
                    <span className="text-[11px] font-medium text-text-secondary flex-1">{KIND_LABELS[kind]}</span>
                    <button
                      onClick={() => void playSongIds([focused[0], ...items.map((o) => graph.nodes[o][0])])}
                      className="text-[11px] text-text-muted hover:text-text-primary inline-flex items-center gap-1"
                      title="Play this song and these"
                    >
                      <Play size={11} /> Play all
                    </button>
                  </div>
                  {items.map((o) => (
                    <button
                      key={o}
                      onClick={() => pick(o)}
                      onDoubleClick={() => void playSongIds([graph.nodes[o][0]])}
                      className="w-full text-left px-2 py-1 rounded-lg text-sm text-text-primary hover:bg-[var(--fill)] flex items-center gap-2"
                    >
                      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: colorOf(graph.nodes[o][2]) }} />
                      <span className="truncate flex-1">{graph.nodes[o][1]}</span>
                      <span className="text-[11px] text-text-muted shrink-0">{graph.eras[graph.nodes[o][2]] ?? ''}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
