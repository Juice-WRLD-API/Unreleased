// A night sky, for the words that say it's night, as a camera left open would see it: thousands of stars, most of them
// barely there, the Milky Way behind them, and the moon lighting the thin cloud that drifts past it. WRLD puts it over its
// whole background (WrldBackdrop); a stage with nothing behind it that can go dark has it behind the words
// (WordBlock.dim). Its stars are strewn afresh each time, so no two nights are the same.
import { clouds, ease, grain, painted, tiled } from './noise'

const SKY = 'linear-gradient(to bottom, #02040b 0%, #040917 32%, #071229 64%, #0c1d38 86%, #142a46 100%)'
/** What color the stars are, from the hot ones to the cool, and how many of each. */
const STARLIGHT: [string, number][] = [['#b9ccff', 0.24], ['#dfe7ff', 0.36], ['#fffaf2', 0.24], ['#ffe6c4', 0.11], ['#ffcf9e', 0.05]]
/** The brightest stars shimmer in this many lots, each at a pace of its own, in ms. */
const SHIMMER = [1900, 2700]

/** Which way the Milky Way lies: how far a point is from the middle of it, and how far along, in shares of the sky's height. */
const across = (x: number, y: number): number => (x - 0.22) * 0.83 + (y - 0.62) * 0.56

export function nightSky(width: number, height: number): HTMLDivElement {
  const sky = document.createElement('div'), place = <T extends HTMLElement>(el: T, style: Partial<CSSStyleDeclaration>): T => { Object.assign(el.style, { position: 'absolute', ...style }); return el }
  place(sky, { inset: '0', background: SKY })
  const w = Math.max(width, 1), h = Math.max(height, 1), field = (noise ??= clouds(256, 4, 6))
  const lump = (x: number, y: number): number => field[(Math.floor(y) & 255) * 256 + (Math.floor(x) & 255)]

  // The Milky Way: light in uneven clouds, with the dust in front of its middle.
  const fine = 360, tall = Math.min(Math.round(fine * h / w), 600), from = Math.random() * 256
  const band = (x: number, y: number): number => Math.exp(-((across(x, y) / 0.17) ** 2))
  sky.appendChild(place(painted(fine, tall, (put, x, y) => {
    const u = x / tall, v = y / tall, near = band(u, v), n = lump(x * 0.7 + from, y * 0.7), m = lump(y * 1.9 + 70, x * 1.9 + from)
    const dust = ease(0.4, 0.6, lump(x * 0.95 + 31, y * 0.95 + from)) * Math.exp(-(((across(u, v) + 0.02) / 0.085) ** 2))
    const light = near * ease(0.2, 0.78, n) * (0.2 + 1.5 * m) * (1 - 0.88 * dust) * (1 - 0.75 * v * v)
    put(148 + 58 * near * m, 168 + 34 * near * m, 220 - 22 * near * m, 0.36 * light)
  }), { left: '0', top: '0', width: '100%', height: '100%' }))

  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  const sheet = (): CanvasRenderingContext2D => {
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(w * ratio)
    canvas.height = Math.round(h * ratio)
    const g = canvas.getContext('2d')!
    g.scale(ratio, ratio)
    sky.appendChild(place(canvas, { left: '0', top: '0', width: '100%', height: '100%' }))
    return g
  }
  const still = sheet(), shimmering = SHIMMER.map((pace) => {
    const g = sheet()
    // Unevenly, and never by much: it's the air they're seen through.
    g.canvas.animate([1, 0.62, 0.9, 0.7, 1, 0.55, 0.85, 1].map((opacity) => ({ opacity })), { duration: pace, delay: -pace * Math.random(), iterations: Infinity })
    return g
  })
  for (let i = Math.min(Math.round(w * h / 150), 14000), bright = 0; i > 0; i--) {
    const x = Math.random() * w, y = Math.random() * h
    // Closer together in the Milky Way, and lost in the haze low down.
    if (Math.random() > 0.26 + 0.74 * band(x / h, y / h)) continue
    const light = Math.min(0.1 / (1 - 0.9985 * Math.random()) ** 0.7, 3.6) * (1 - 0.62 * (y / h) ** 2)
    star(light > 1.1 ? shimmering[bright++ % shimmering.length] : still, x, y, light, 1 / ratio)
  }
  moon(place, sky, w, h)
  sky.appendChild(grain(0.05))
  return sky
}
/** The clouds the sky is made of, worked out once. */
let noise: Float32Array | null = null

/** One star: a point as bright as its `light`, and once that's past 1, a wider one in a faint glow. */
function star(g: CanvasRenderingContext2D, x: number, y: number, light: number, dot: number): void {
  let pick = Math.random(), color = STARLIGHT[0][0]
  for (const [tint, share] of STARLIGHT) { color = tint; if ((pick -= share) < 0) break }
  g.fillStyle = color
  g.globalAlpha = Math.min(light, 1)
  if (light < 0.5) { g.fillRect(x, y, Math.max(dot, 0.7), Math.max(dot, 0.7)); return }
  const r = 0.48 + 0.2 * light
  g.beginPath()
  g.arc(x, y, r, 0, 2 * Math.PI)
  g.fill()
  if (light < 1.1) return
  for (const [reach, alpha] of [[2.1, 0.2], [4, 0.07], [7.5, 0.025]]) {
    g.globalAlpha = alpha * Math.min(light / 2, 1)
    g.beginPath()
    g.arc(x, y, r * reach, 0, 2 * Math.PI)
    g.fill()
  }
}

/** The moon, a few days off full, in its glow, and cloud going by in front of it. */
function moon(place: <T extends HTMLElement>(el: T, style: Partial<CSSStyleDeclaration>) => T, sky: HTMLElement, w: number, h: number): void {
  const r = Math.min(Math.max(Math.min(w, h) * 0.034, 9), 34), x = w * 0.47, y = Math.max(h * 0.17, r * 2.4), around = `at ${x.toFixed(1)}px ${y.toFixed(1)}px`
  // Light falls off fast from it, then goes a long way.
  const glow = [[1, 0.42], [1.5, 0.27], [2.4, 0.16], [4, 0.085], [7, 0.042], [12, 0.018], [20, 0.006], [30, 0]].map(([far, alpha]) => `rgba(176, 198, 232, ${alpha}) ${(far * r).toFixed(1)}px`)
  const lit = document.createElement('div')
  sky.appendChild(place(lit, { inset: '0', background: `radial-gradient(circle ${around}, ${glow.join(', ')})` }))

  const size = Math.round(r * 2 * Math.min(window.devicePixelRatio || 1, 2)) + 4, mid = size / 2, edge = mid - 2, field = noise!
  // Craters young enough to be bright: where they are on its face, and how far their rays go.
  const craters = [[-0.12, 0.72, 0.62], [-0.32, -0.12, 0.22], [-0.62, -0.1, 0.12], [0.42, 0.5, 0.1]]
  const face = painted(size, size, (put, px, py) => {
    const u = (px + 0.5 - mid) / edge, v = (py + 0.5 - mid) / edge, far = Math.hypot(u, v)
    if (far > 1 + 1 / edge) return
    const z = Math.sqrt(Math.max(1 - far * far, 0)), sun = -0.62 * u - 0.2 * v + 0.76 * z
    // Its seas are dark and smooth, mostly up and to the left; the rest is rough.
    const at = (s: number, shift: number): number => field[((Math.floor((v + 2) * s) + shift) & 255) * 256 + ((Math.floor((u + 2) * s)) & 255)]
    const seas = ease(0.44, 0.62, at(34, 90) + 0.2 * Math.exp(-(((u + 0.25) ** 2 + (v + 0.3) ** 2) / 0.32)) - 0.1 * ease(0.2, 0.9, v))
    let white = 0.9 - 0.4 * seas + 0.22 * (at(120, 11) - 0.5)
    for (const [cx, cy, reach] of craters) {
      const d = Math.hypot(u - cx, v - cy), way = Math.atan2(v - cy, u - cx)
      white += 0.26 * Math.exp(-((d / 0.05) ** 2)) + 0.14 * Math.exp(-d / (reach * 0.5)) * (0.5 + 0.5 * Math.cos(way * 9 + 3 * Math.sin(way * 4)))
    }
    // Lit evenly nearly to its edge, as dust is, then dark within a little of where the sun sets on it; and what's dark is
    // no darker than the glow of the air before it.
    const day = ease(-0.04, 0.42, sun) ** 0.8, light = Math.min(1.16 * white, 1) * (0.4 + 0.6 * day)
    put(255 * light, 252 * light, 244 * light, day * Math.min(Math.max((1 - far) * edge + 0.5, 0), 1))
  })
  const wide = size / (size - 4) * r
  sky.appendChild(place(face, { left: `${(x - wide).toFixed(2)}px`, top: `${(y - wide).toFixed(2)}px`, width: `${(2 * wide).toFixed(2)}px`, height: `${(2 * wide).toFixed(2)}px` }))

  // Thin cloud, seen where the moon is behind it.
  const veil = document.createElement('div'), drift = document.createElement('div'), run = Math.round(Math.max(h * 1.9, 500))
  place(veil, { inset: '0', overflow: 'hidden', maskImage: `radial-gradient(ellipse ${Math.round(r * 24)}px ${Math.round(r * 15)}px ${around}, #000 0%, rgba(0, 0, 0, 0.62) 18%, rgba(0, 0, 0, 0.24) 45%, rgba(0, 0, 0, 0.09) 75%, rgba(0, 0, 0, 0.05) 100%)` })
  place(drift, { top: '0', bottom: '0', left: `${-run}px`, right: '0', willChange: 'transform' })
  tiled(drift, 'night cloud', run, Math.round(run * 0.5), () => painted(256, 256, (put, cx, cy) => {
    const n = lumpAt(cx, cy * 2) * 0.62 + lumpAt(cx * 2 + 40, cy * 3 + 90) * 0.38
    put(172, 188, 214, 0.62 * ease(0.47, 0.74, n))
  }))
  drift.animate([{ transform: 'translateX(0px)' }, { transform: `translateX(${run}px)` }], { duration: run / 13 * 1000, delay: -run / 13 * 1000 * Math.random(), iterations: Infinity })
  veil.appendChild(drift)
  sky.appendChild(veil)
}
const lumpAt = (x: number, y: number): number => noise![(y & 255) * 256 + (x & 255)]
