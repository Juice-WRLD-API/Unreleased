import { API_HOST } from '../lib/apiServers'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CheckCircle2, X } from 'lucide-react'
import { useEscapeToClose } from '../hooks/useEscapeToClose'
import { closeRunnerGame, runnerBest, saveRunnerBest, useRunnerGameOpen } from '../lib/runnerGame'
import { useServiceStatus } from '../lib/serviceStatus'

// "Offline Run": a small endless runner to pass the time while
// juicewrldapi.com is down. Opened from the outage banner, the Status page or
// the terminal (`runner`). Everything is drawn on one canvas in theme colors;
// nothing here touches the network.

const W = 640
const H = 200
const GROUND = 168
const PLAYER_X = 64
const STAND_H = 38
const DUCK_H = 22
const PLAYER_W = 24
const GRAVITY = 2300
const FAST_FALL = 5200
const JUMP_V = -720
const SHORT_HOP_V = -480
const START_SPEED = 320
const MAX_SPEED = 760
const ACCEL = 7
const NOTE_POINTS = 25
const FLYERS_FROM = 250

type Phase = 'ready' | 'running' | 'over'

interface Obstacle { kind: 'bars' | 'flyer'; x: number; y: number; w: number; h: number; bars?: number[] }
interface Note { x: number; y: number; taken: boolean; t: number }
interface Pop { x: number; y: number; t: number }

interface World {
  phase: Phase
  y: number
  vy: number
  ducking: boolean
  speed: number
  distance: number
  bonus: number
  nextSpawn: number
  nextNote: number
  obstacles: Obstacle[]
  notes: Note[]
  pops: Pop[]
  runT: number
  overAt: number
  bgOffset: number
}

const freshWorld = (): World => ({
  phase: 'ready', y: GROUND, vy: 0, ducking: false,
  speed: START_SPEED, distance: 0, bonus: 0, nextSpawn: 260, nextNote: 520,
  obstacles: [], notes: [], pops: [], runT: 0, overAt: 0, bgOffset: 0,
})

const scoreOf = (w: World): number => Math.floor(w.distance / 10) + w.bonus
const rand = (a: number, b: number): number => a + Math.random() * (b - a)

interface Palette { fg: string; muted: string; accent: string }

function readPalette(): Palette {
  const cs = getComputedStyle(document.documentElement)
  const v = (name: string, fallback: string): string => cs.getPropertyValue(name).trim() || fallback
  return { fg: v('--text-primary', '#f5f5f5'), muted: v('--text-muted', '#8a8a8a'), accent: v('--accent', '#a855f7') }
}

function spawnObstacle(w: World): void {
  const score = scoreOf(w)
  if (score > FLYERS_FROM && Math.random() < 0.3) {
    // A stray "502" drifting in at head height (duck) or knee height (jump).
    const high = Math.random() < 0.6
    const h = 18
    const y = high ? GROUND - STAND_H - 4 : GROUND - 30
    w.obstacles.push({ kind: 'flyer', x: W + 10, y, w: 40, h })
  } else {
    const count = 1 + Math.floor(Math.random() * Math.min(3, 1 + score / 300))
    const bars: number[] = []
    for (let i = 0; i < count; i++) bars.push(rand(16, score > 400 ? 46 : 38))
    const width = count * 9 + (count - 1) * 4
    w.obstacles.push({ kind: 'bars', x: W + 10, y: GROUND - Math.max(...bars), w: width, h: Math.max(...bars), bars })
  }
  // The gap scales with speed so the run stays fair as it speeds up.
  w.nextSpawn = w.distance + w.speed * rand(0.7, 1.45)
}

function spawnNote(w: World): void {
  w.notes.push({ x: W + 10, y: GROUND - rand(50, 110), taken: false, t: 0 })
  w.nextNote = w.distance + rand(700, 1500)
}

function overlaps(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

function playerBox(w: World): { x: number; y: number; w: number; h: number } {
  const h = w.ducking && w.y >= GROUND ? DUCK_H : STAND_H
  // A few pixels of forgiveness on every side.
  return { x: PLAYER_X + 4, y: w.y - h + 4, w: PLAYER_W - 8, h: h - 6 }
}

function step(w: World, dt: number): void {
  if (w.phase !== 'running') return
  w.speed = Math.min(MAX_SPEED, w.speed + ACCEL * dt)
  const dx = w.speed * dt
  w.distance += dx
  w.bgOffset += dx
  w.runT += dt * (w.speed / START_SPEED)

  const airborne = w.y < GROUND || w.vy < 0
  if (airborne) {
    w.vy += (w.ducking ? FAST_FALL : GRAVITY) * dt
    w.y += w.vy * dt
    if (w.y >= GROUND) { w.y = GROUND; w.vy = 0 }
  }

  if (w.distance >= w.nextSpawn) spawnObstacle(w)
  if (w.distance >= w.nextNote) spawnNote(w)

  for (const o of w.obstacles) o.x -= o.kind === 'flyer' ? dx * 1.12 : dx
  w.obstacles = w.obstacles.filter((o) => o.x + o.w > -20)
  for (const n of w.notes) { n.x -= dx; n.t += dt }
  w.notes = w.notes.filter((n) => n.x > -20 && !n.taken)
  for (const p of w.pops) p.t += dt
  w.pops = w.pops.filter((p) => p.t < 0.7)

  const box = playerBox(w)
  for (const n of w.notes) {
    if (overlaps(box, { x: n.x - 7, y: n.y - 14, w: 16, h: 20 })) {
      n.taken = true
      w.bonus += NOTE_POINTS
      w.pops.push({ x: n.x, y: n.y, t: 0 })
    }
  }
  for (const o of w.obstacles) {
    if (o.kind === 'bars' && o.bars) {
      let bx = o.x
      for (const bh of o.bars) {
        if (overlaps(box, { x: bx + 1, y: GROUND - bh + 2, w: 7, h: bh })) { w.phase = 'over'; break }
        bx += 13
      }
    } else if (overlaps(box, { x: o.x + 3, y: o.y + 3, w: o.w - 6, h: o.h - 6 })) {
      w.phase = 'over'
    }
    if (w.phase === 'over') { w.overAt = performance.now(); break }
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
  ctx.fill()
}

function drawRunner(ctx: CanvasRenderingContext2D, w: World, p: Palette): void {
  const ducking = w.ducking && w.y >= GROUND
  const x = PLAYER_X
  const feet = w.y
  ctx.fillStyle = p.fg
  ctx.strokeStyle = p.fg
  ctx.lineCap = 'round'

  if (ducking) {
    // Low and long, head forward.
    roundRect(ctx, x, feet - 16, 22, 10, 5)
    ctx.beginPath(); ctx.arc(x + 25, feet - 15, 6, 0, Math.PI * 2); ctx.fill()
    ctx.strokeStyle = p.accent; ctx.lineWidth = 2.5
    ctx.beginPath(); ctx.arc(x + 25, feet - 15, 8.5, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke()
    ctx.fillStyle = p.accent
    roundRect(ctx, x + 17, feet - 18, 4, 6, 2)
    ctx.strokeStyle = p.fg; ctx.lineWidth = 3
    const s = Math.sin(w.runT * 22) * 4
    ctx.beginPath(); ctx.moveTo(x + 6, feet - 7); ctx.lineTo(x + 3 + s, feet); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(x + 14, feet - 7); ctx.lineTo(x + 14 - s, feet); ctx.stroke()
    return
  }

  // Legs: a two-beat stride on the ground, tucked in the air.
  ctx.lineWidth = 3.5
  const inAir = w.y < GROUND
  const s = inAir ? 0 : Math.sin(w.runT * 22) * 6
  const hip = feet - 13
  if (inAir) {
    ctx.beginPath(); ctx.moveTo(x + 9, hip); ctx.lineTo(x + 5, hip + 8); ctx.lineTo(x + 10, hip + 12); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(x + 15, hip); ctx.lineTo(x + 19, hip + 9); ctx.stroke()
  } else {
    ctx.beginPath(); ctx.moveTo(x + 10, hip); ctx.lineTo(x + 10 + s, feet); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(x + 14, hip); ctx.lineTo(x + 14 - s, feet); ctx.stroke()
  }
  // Hoodie body and a swinging arm.
  roundRect(ctx, x + 4, feet - 30, 16, 19, 6)
  ctx.lineWidth = 3
  ctx.beginPath(); ctx.moveTo(x + 13, feet - 25); ctx.lineTo(x + 13 - s * 0.8, feet - 15); ctx.stroke()
  // Head with headphones.
  ctx.beginPath(); ctx.arc(x + 13, feet - 35, 6.5, 0, Math.PI * 2); ctx.fill()
  ctx.strokeStyle = p.accent; ctx.lineWidth = 2.5
  ctx.beginPath(); ctx.arc(x + 13, feet - 35, 9, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke()
  ctx.fillStyle = p.accent
  roundRect(ctx, x + 3, feet - 38, 4.5, 7, 2)
  roundRect(ctx, x + 18.5, feet - 38, 4.5, 7, 2)
}

function drawNote(ctx: CanvasRenderingContext2D, n: Note, p: Palette): void {
  const bob = Math.sin(n.t * 5) * 3
  ctx.fillStyle = p.accent
  ctx.strokeStyle = p.accent
  ctx.lineWidth = 2.5
  ctx.beginPath(); ctx.ellipse(n.x, n.y + bob, 5, 4, -0.4, 0, Math.PI * 2); ctx.fill()
  ctx.beginPath(); ctx.moveTo(n.x + 4.5, n.y + bob - 1); ctx.lineTo(n.x + 4.5, n.y + bob - 15); ctx.lineTo(n.x + 10, n.y + bob - 11); ctx.stroke()
}

function draw(ctx: CanvasRenderingContext2D, w: World, p: Palette, best: number): void {
  ctx.clearRect(0, 0, W, H)

  // Far back: a slow row of equalizer bars, very faint.
  ctx.globalAlpha = 0.12
  ctx.fillStyle = p.muted
  const spacing = 22
  const off = (w.bgOffset * 0.25) % spacing
  for (let i = -1; i < W / spacing + 2; i++) {
    const gx = i * spacing - off
    const seed = Math.floor((w.bgOffset * 0.25) / spacing) + i
    const h = 12 + Math.abs(Math.sin(seed * 12.9898) * 43758.5453 % 1) * 46
    roundRect(ctx, gx, GROUND - h, 12, h, 3)
  }
  ctx.globalAlpha = 1

  // Ground line with scrolling specks.
  ctx.fillStyle = p.muted
  ctx.fillRect(0, GROUND, W, 1.5)
  ctx.globalAlpha = 0.5
  const g = w.bgOffset % 37
  for (let i = 0; i < W / 37 + 2; i++) {
    const gx = i * 37 - g
    ctx.fillRect(gx, GROUND + 6 + (i % 3) * 4, 3 + (i % 4) * 2, 1.5)
  }
  ctx.globalAlpha = 1

  for (const n of w.notes) drawNote(ctx, n, p)

  for (const o of w.obstacles) {
    if (o.kind === 'bars' && o.bars) {
      // Signal bars: the tallest in the accent, the rest in the text colour.
      ctx.fillStyle = p.fg
      let bx = o.x
      for (const bh of o.bars) { roundRect(ctx, bx, GROUND - bh, 9, bh, 2.5); bx += 13 }
    } else {
      ctx.fillStyle = '#ef4444'
      roundRect(ctx, o.x, o.y, o.w, o.h, 9)
      ctx.fillStyle = '#fff'
      ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('502', o.x + o.w / 2, o.y + o.h / 2 + 0.5)
    }
  }

  drawRunner(ctx, w, p)

  for (const pop of w.pops) {
    ctx.globalAlpha = 1 - pop.t / 0.7
    ctx.fillStyle = p.accent
    ctx.font = '700 12px ui-monospace, SFMono-Regular, Menlo, monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(`+${NOTE_POINTS}`, pop.x, pop.y - 18 - pop.t * 30)
  }
  ctx.globalAlpha = 1

  // Score, top right.
  ctx.font = '600 13px ui-monospace, SFMono-Regular, Menlo, monospace'
  ctx.textAlign = 'right'
  ctx.textBaseline = 'top'
  const score = String(scoreOf(w)).padStart(5, '0')
  ctx.fillStyle = p.muted
  ctx.fillText(best > 0 ? `HI ${String(best).padStart(5, '0')}` : '', W - 82, 12)
  ctx.fillStyle = p.fg
  ctx.fillText(score, W - 14, 12)

  if (w.phase !== 'running') {
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = p.fg
    ctx.font = '700 16px system-ui, sans-serif'
    ctx.fillText(w.phase === 'ready' ? 'Press Space or click to run' : 'Signal lost', W / 2, 70)
    ctx.fillStyle = p.muted
    ctx.font = '500 12px system-ui, sans-serif'
    ctx.fillText(w.phase === 'ready' ? 'Jump the bars, duck the 502s, grab the notes' : 'Space or click to run again', W / 2, 94)
  }
}

export default function RunnerGame(): JSX.Element | null {
  const open = useRunnerGameOpen()
  const status = useServiceStatus()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const worldRef = useRef<World>(freshWorld())
  const bestRef = useRef(runnerBest())
  const [best, setBest] = useState(bestRef.current)
  // Was it down when the game opened? Then say so once it's back.
  const [wasDown, setWasDown] = useState(false)

  useEscapeToClose(closeRunnerGame, open)

  useEffect(() => {
    if (open && status.state === 'down') setWasDown(true)
    if (!open) setWasDown(false)
  }, [open, status.state])

  useEffect(() => {
    if (!open) return
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    worldRef.current = freshWorld()
    const palette = readPalette()

    const dpr = Math.min(window.devicePixelRatio || 1, 3)
    canvas.width = W * dpr
    canvas.height = H * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    const jump = (): void => {
      const w = worldRef.current
      if (w.phase === 'over') {
        if (performance.now() - w.overAt < 450) return
        worldRef.current = freshWorld()
        worldRef.current.phase = 'running'
        worldRef.current.vy = JUMP_V
        worldRef.current.y = GROUND - 0.01
        return
      }
      if (w.phase === 'ready') w.phase = 'running'
      if (w.y >= GROUND) { w.vy = JUMP_V; w.y = GROUND - 0.01 }
    }
    const releaseJump = (): void => {
      const w = worldRef.current
      // Letting go early makes a short hop.
      if (w.vy < SHORT_HOP_V) w.vy = SHORT_HOP_V
    }
    const setDuck = (on: boolean): void => { worldRef.current.ducking = on }

    const isJumpKey = (e: KeyboardEvent): boolean => e.code === 'Space' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W'
    const isDuckKey = (e: KeyboardEvent): boolean => e.key === 'ArrowDown' || e.key === 's' || e.key === 'S'

    // Capture phase so Space doesn't also pause the music underneath.
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (isJumpKey(e)) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) jump() } else if (isDuckKey(e)) { e.preventDefault(); e.stopPropagation(); setDuck(true) }
    }
    const onKeyUp = (e: KeyboardEvent): void => {
      if (isJumpKey(e)) { e.stopPropagation(); releaseJump() } else if (isDuckKey(e)) { e.stopPropagation(); setDuck(false) }
    }

    // Pointer: press to jump, drag down to duck (or drop fast mid-air).
    let pointerStartY: number | null = null
    const onPointerDown = (e: PointerEvent): void => {
      e.preventDefault()
      pointerStartY = e.clientY
      canvas.setPointerCapture(e.pointerId)
      jump()
    }
    const onPointerMove = (e: PointerEvent): void => {
      if (pointerStartY !== null && e.clientY - pointerStartY > 24) setDuck(true)
    }
    const onPointerUp = (): void => { pointerStartY = null; releaseJump(); setDuck(false) }

    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    canvas.addEventListener('pointerdown', onPointerDown)
    canvas.addEventListener('pointermove', onPointerMove)
    canvas.addEventListener('pointerup', onPointerUp)
    canvas.addEventListener('pointercancel', onPointerUp)

    let raf = 0
    let last = performance.now()
    let wasRunning = false
    const frame = (now: number): void => {
      // Clamp so a hidden tab or a long frame doesn't teleport through bars.
      const dt = Math.min(0.033, (now - last) / 1000)
      last = now
      const w = worldRef.current
      step(w, dt)
      if (wasRunning && w.phase === 'over') {
        const s = scoreOf(w)
        if (s > bestRef.current) { bestRef.current = s; saveRunnerBest(s); setBest(s) }
      }
      wasRunning = w.phase === 'running'
      draw(ctx, w, palette, bestRef.current)
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointercancel', onPointerUp)
    }
  }, [open])

  if (!open) return null

  const back = wasDown && status.state === 'up'
  const down = status.state === 'down'

  return createPortal(
    <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-black/45 animate-scrim-in" onPointerDown={(e) => { if (e.target === e.currentTarget) closeRunnerGame() }}>
      <div role="dialog" aria-label="Offline Run" className="relative glass-thick glass-specular rounded-2xl w-full max-w-[680px] p-4 pt-3 animate-scale-in">
        <div className="flex items-center gap-2 mb-2">
          <div className="min-w-0">
            <p className="text-text-primary text-sm font-semibold leading-tight">Offline Run</p>
            <p className="text-text-secondary text-xs mt-0.5">
              {back ? `${API_HOST} is back. Finish your run or close this.` : down ? `${API_HOST} is down. Run while it comes back.` : 'Space or ↑ to jump, ↓ to duck.'}
            </p>
          </div>
          {back && <CheckCircle2 size={16} className="text-green-400 shrink-0" />}
          <span className="ml-auto text-text-muted text-xs tabular-nums shrink-0">{best > 0 ? `Best ${best}` : ''}</span>
          <button onClick={closeRunnerGame} title="Close" aria-label="Close" className="p-1 rounded-md text-text-muted hover:text-text-primary shrink-0">
            <X size={16} />
          </button>
        </div>
        <canvas
          ref={canvasRef}
          className="block w-full rounded-xl bg-[var(--fill)] touch-none select-none cursor-pointer"
          style={{ aspectRatio: `${W} / ${H}` }}
        />
        <p className="text-text-muted text-[11px] mt-2">Space, ↑ or click to jump · hold for a higher jump · ↓ or drag down to duck · Esc closes</p>
      </div>
    </div>,
    document.body,
  )
}
