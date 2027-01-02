// What the lyrics put behind themselves for a few seconds: plain dark, a night sky, fire, rain, a storm, the deep of
// the sea, space, the light of heaven, or the haze of a dream. WRLD has it over its whole background (WrldBackdrop); a stage with nothing behind it that can change has it
// behind the words (WordBlock.dim). Everything that moves is a picture painted once and slid about by the compositor, so
// a scene costs a few milliseconds as it comes and next to nothing while it's up.
import { nightSky } from './nightSky'
import { ease, grain, painted, tiled } from './noise'
import type { Backdrop } from './scene'

/** How long one takes to come, and to go, in ms. */
export const DOWN = 450
export const UP = 1100
const EASE = 'cubic-bezier(0.4, 0, 0.2, 1)'
/** How much of the background each covers. */
const COVER: Record<Backdrop, number> = { dark: 0.84, night: 0.95, fire: 0.96, rain: 0.94, storm: 0.96, ocean: 0.95, space: 0.97, heaven: 0.94, dream: 0.8 }
/** How long after a storm comes its lightning strikes, in ms: on the word that brought it. */
const STRIKE = 220

/** The backdrops of one place: the one that's up, and any still going. */
interface Shown { kind: Backdrop; color?: string; el: HTMLElement }
export class Backdrops {
  up: Shown | null = null
  /** The haze of a dream, which goes on for longer: under the others, that come and go over it. */
  haze: Shown | null = null
  private paced = 0
  constructor(readonly host: HTMLElement) {}

  /** `kind` for so many seconds, over what's there; already up, it stays so much longer. 0 seconds: it goes. */
  show(kind: Backdrop, seconds: number, color?: string): void {
    const place = kind === 'dream' ? 'haze' : 'up'
    if (!(seconds > 0)) { this.leave(place); return }
    let shown = this[place]
    if (shown?.kind !== kind || shown.color !== color) {
      this.leave(place)
      const el = SCENES[kind](this.host.clientWidth, this.host.clientHeight, color)
      Object.assign(el.style, { position: 'absolute', inset: '0', overflow: 'hidden', opacity: '0' })
      this.host.insertBefore(el, place === 'haze' ? this.host.firstChild : null)
      this[place] = shown = { kind, color, el }
    }
    const { el } = shown, hold = Math.max(seconds * 1000, DOWN), all = hold + UP, cover = COVER[kind]
    this.turn(el, [{ opacity: cover, offset: DOWN / all }, { opacity: cover, offset: hold / all, easing: EASE }, { opacity: 0 }], all)
  }

  /** What's up goes `rate` times as fast for so many seconds: what runs or swings without end, that is. */
  pace(rate: number, seconds: number): void {
    clearTimeout(this.paced)
    const at = (rate: number): void => { for (const move of this.host.getAnimations({ subtree: true })) if (move.effect?.getTiming().iterations === Infinity) move.updatePlaybackRate(rate) }
    // Not quite 0, which would leave them nothing to go on from.
    at(rate || 1e-4)
    if (!rate) this.drain(seconds)
    this.paced = window.setTimeout(() => at(1), seconds * 1000)
  }

  /** The color goes out of everything behind the lyrics, theirs or not, for `seconds`, while it stands still. */
  private drain(seconds: number): void {
    const grey = box('', { inset: '0', backdropFilter: 'grayscale(1) brightness(0.72)' }), all = seconds * 1000 + 160
    this.host.appendChild(grey)
    grey.animate([{ opacity: 0 }, { opacity: 1, offset: 70 / all }, { opacity: 1, offset: 1 - 160 / all }, { opacity: 0 }], { duration: all }).onfinish = () => grey.remove()
  }

  /** The one that's up goes, or the haze. */
  private leave(place: 'up' | 'haze'): void {
    const el = this[place]?.el
    this[place] = null
    if (el) this.turn(el, [{ opacity: 0 }], DOWN)
  }

  /** `el` goes through `frames` from however much of it is seen now, and is taken away. */
  private turn(el: HTMLElement, frames: Keyframe[], duration: number): void {
    const before = el.getAnimations(), { opacity } = getComputedStyle(el)
    el.animate([{ opacity, easing: EASE }, ...frames], { duration }).onfinish = () => {
      el.remove()
      if (this.up?.el === el) this.up = null
      if (this.haze?.el === el) this.haze = null
    }
    before.forEach((move) => move.cancel())
  }
}

type Paint = CanvasRenderingContext2D
const between = (from: number, to: number): number => from + (to - from) * Math.random()

function box(background: string, style: Partial<CSSStyleDeclaration> = {}): HTMLDivElement {
  const el = document.createElement('div')
  Object.assign(el.style, { position: 'absolute', background, ...style })
  return el
}

/** A canvas to paint on, `wide` by `tall`, at `sharp` of the screen's own sharpness. */
function sheet(wide: number, tall: number, sharp = 1, read = false): [HTMLCanvasElement, Paint] {
  const canvas = document.createElement('canvas'), ratio = Math.min(window.devicePixelRatio || 1, 2) * sharp
  canvas.width = Math.max(1, Math.round(wide * ratio))
  canvas.height = Math.max(1, Math.round(tall * ratio))
  const g = canvas.getContext('2d', { willReadFrequently: read })!
  g.scale(canvas.width / Math.max(wide, 1), canvas.height / Math.max(tall, 1))
  Object.assign(canvas.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%' })
  return [canvas, g]
}

/** What's painted on a sheet, blurred: all of it at once, which costs a fraction of blurring each thing as it's painted.
 *  A coarse sheet of gradients needs it: a canvas dithers them, and drawn up to size that shows as a grid. */
function soften(canvas: HTMLCanvasElement, blur: number): HTMLCanvasElement {
  const soft = canvas.cloneNode() as HTMLCanvasElement, g = soft.getContext('2d')!
  g.filter = `blur(${blur}px)`
  g.drawImage(canvas, 0, 0)
  return soft
}

/** A tile, `name`d, of `count` things repeated over the whole scene and running through it without end, `speed` px a second, up if
 *  it's under 0. `make` gives a thing: how to paint it from its top left corner. */
function streaming(name: string, wide: number, tall: number, speed: number, count: number, make: () => (g: Paint) => void): HTMLDivElement {
  const layer = box('', { left: '0', right: '0', top: `${-tall}px`, bottom: `${-tall}px`, willChange: 'transform' })
  tiled(layer, name, wide, tall, () => {
    const [canvas, g] = sheet(wide, tall, 1, true)
    for (let i = 0; i < count; i++) {
      const paint = make(), x = Math.random() * wide, y = Math.random() * tall
      // What runs over an edge goes on at the one across from it.
      for (const left of [x, x - wide]) for (const top of [y, y - tall]) { g.save(); g.translate(left, top); paint(g); g.restore() }
    }
    return canvas
  })
  layer.animate([{ transform: 'translateY(0px)' }, { transform: `translateY(${speed > 0 ? tall : -tall}px)` }], { duration: tall / Math.abs(speed) * 1000, iterations: Infinity })
  return layer
}

/** `el` swings between `from` and `to` for as long as it's there. */
function swing(el: HTMLElement, from: Keyframe, to: Keyframe, duration: number): void {
  el.animate([from, to], { duration, delay: -duration * Math.random(), iterations: Infinity, direction: 'alternate', easing: 'ease-in-out' })
}

// ---- fire ----

function fire(width: number, height: number): HTMLElement {
  const scene = box('linear-gradient(to bottom, #090202 0%, #1c0602 45%, #4a1303 78%, #7a2404 100%)')
  const glow = box('radial-gradient(ellipse 75% 100% at 50% 100%, rgba(255, 128, 24, 0.6), rgba(255, 70, 0, 0.2) 55%, transparent)', { left: '-5%', right: '-5%', bottom: '0', height: '62%' })
  swing(glow, { opacity: 0.7 }, { opacity: 1 }, 430)
  scene.appendChild(glow)
  // Three rows of flames, the back one tallest and reddest.
  const rows: [number, number, string[]][] = [
    [0.6, 9, ['rgba(255, 96, 10, 0.5)', 'rgba(206, 40, 0, 0.42)']],
    [0.42, 7, ['rgba(255, 146, 34, 0.7)', 'rgba(240, 72, 4, 0.55)']],
    [0.26, 6, ['rgba(255, 224, 136, 0.9)', 'rgba(255, 140, 26, 0.7)']],
  ]
  rows.forEach(([share, blur, [base, mid]], row) => {
    const tall = height * share, wide = width * 1.12, unit = Math.max(tall * (0.2 + 0.07 * row), 16)
    const [sheer, g] = sheet(wide, tall, 0.5)
    Object.assign(sheer.style, { left: '-6%', top: 'auto', bottom: '-2%', width: '112%', height: `${100 * share}%`, transformOrigin: '50% 100%', willChange: 'transform' })
    // Most of them low, a few licking up high.
    for (let x = -unit / 2; x < wide + unit; x += unit * between(0.35, 0.7)) tongue(g, x, tall, unit * between(0.45, 0.95), tall * (0.3 + 0.65 * Math.random() ** 1.7), base, mid)
    const flames = soften(sheer, blur / 2)
    scene.appendChild(flames)
    swing(flames, { transform: `scaleY(0.84) skewX(${row % 2 ? -5 : 5}deg)` }, { transform: `scaleY(1.1) skewX(${row % 2 ? 5 : -5}deg)` }, 620 - 110 * row)
  })
  for (const [size, speed, count] of [[1.5, -150, 26], [2.4, -250, 18]]) {
    const sway = box('', { inset: '0', maskImage: 'linear-gradient(to top, #000 45%, transparent 96%)' })
    sway.appendChild(streaming(`ember ${size}`, 460 + 90 * size, 620 + 60 * size, speed, count, () => {
      const r = size * between(0.5, 1.15), hot = Math.random() < 0.4 ? '255, 226, 150' : '255, 150, 50'
      return (g) => {
        const light = g.createRadialGradient(4 * r, 4 * r, 0, 4 * r, 4 * r, 4 * r)
        light.addColorStop(0, `rgba(${hot}, 1)`)
        light.addColorStop(0.24, `rgba(${hot}, 0.9)`)
        light.addColorStop(0.36, 'rgba(255, 96, 10, 0.35)')
        light.addColorStop(1, 'rgba(255, 80, 0, 0)')
        g.fillStyle = light
        g.fillRect(0, 0, 8 * r, 8 * r)
      }
    }))
    swing(sway, { translate: '-14px 0px' }, { translate: '14px 0px' }, 1500 + 300 * size)
    scene.appendChild(sway)
  }
  return scene
}

/** One flame standing on the bottom edge: broad at its foot, leaning to a point. */
function tongue(g: Paint, x: number, foot: number, half: number, tall: number, base: string, mid: string): void {
  const lean = half * between(-1, 1), sway = -lean * between(0.4, 1.1), top = foot - tall
  const at = (share: number): number => foot - tall * share
  const color = g.createLinearGradient(0, foot, 0, top)
  color.addColorStop(0, base)
  color.addColorStop(0.5, mid)
  color.addColorStop(1, 'rgba(180, 20, 0, 0)')
  g.fillStyle = color
  g.beginPath()
  g.moveTo(x - half, foot + 6)
  // Swelling out over its foot, drawn in at the neck, and its tip curling back.
  g.bezierCurveTo(x - half * 1.25, at(0.2), x - half * 0.75 + sway, at(0.38), x - half * 0.3 + sway, at(0.56))
  g.bezierCurveTo(x - half * 0.05 + sway, at(0.72), x + lean * 0.4, at(0.86), x + lean, top)
  g.bezierCurveTo(x + half * 0.3 + lean, at(0.84), x + half * 0.5 + sway, at(0.72), x + half * 0.45 + sway, at(0.54))
  g.bezierCurveTo(x + half * 0.7 + sway, at(0.36), x + half * 1.25, at(0.2), x + half, foot + 6)
  g.fill()
}

// ---- rain ----

/** A color (#rrggbb) richer and darker, at `light` of its brightness. */
function deep(color: string, light: number): string {
  const rgb = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)), grey = 0.7 * Math.min(...rgb)
  return `rgb(${rgb.map((v) => Math.round((v - grey) * light)).join(', ')})`
}

/** Rain, grey unless it's of a `color` ("purple rain"). */
function rain(width: number, height: number, color?: string, storm = false): HTMLElement {
  const sky = color ? deep(color, 0.34) : storm ? '#0b1018' : '#131c27'
  const low = color ? deep(color, storm ? 0.6 : 0.85) : storm ? '#1a2532' : '#2b3b4b'
  const scene = box(`linear-gradient(to bottom, ${sky}, ${low})`)
  const [sheer, g] = sheet(width * 1.3, height * 0.5, 0.3)
  for (let i = 0; i < 26; i++) {
    const r = height * between(0.09, 0.2), x = width * 1.3 * Math.random(), y = height * 0.5 * between(0.05, 0.55), light = between(0, storm ? 34 : 60)
    const tint = color ? deep(color, light / 200) : `rgb(${light}, ${light + 6}, ${light + 14})`
    const puff = g.createRadialGradient(x, y, 0, x, y, r * 1.6)
    puff.addColorStop(0, tint.replace(')', ', 0.5)'))
    puff.addColorStop(1, tint.replace(')', ', 0)'))
    g.fillStyle = puff
    g.fillRect(x - 2 * r, y - 2 * r, 4 * r, 4 * r)
  }
  const clouds = soften(sheer, 3)
  Object.assign(clouds.style, { position: 'absolute', left: '-15%', top: '-12%', width: '130%', height: '50%' })
  swing(clouds, { translate: '-3% 0' }, { translate: '3% 0' }, 9000)
  scene.appendChild(clouds)
  // Three depths of it, slanting: the nearest longest and fastest.
  const slant = box('', { inset: '-14%', rotate: storm ? '14deg' : '7deg' })
  const ink = color ? `color-mix(in srgb, ${color} 45%, #fff)` : '#e4effc', kind = `${storm ? 'storm' : 'rain'} ${ink}`
  for (const [long, thick, alpha, speed, count] of [[26, 0.9, 0.34, 820, 95], [48, 1.2, 0.42, 1250, 60], [92, 1.8, 0.5, 1950, 26]]) {
    slant.appendChild(streaming(`${kind} ${long}`, 430 + long, 620 + 2 * long, speed * (storm ? 1.25 : 1), Math.round(count * (storm ? 1.35 : 1)), () => {
      const tall = long * between(0.6, 1.2), seen = alpha * between(0.5, 1)
      return (g) => {
        const fall = g.createLinearGradient(0, 0, 0, tall)
        fall.addColorStop(0, 'rgba(255, 255, 255, 0)')
        fall.addColorStop(1, ink)
        g.globalAlpha = seen
        g.fillStyle = fall
        g.fillRect(0, 0, thick, tall)
      }
    }))
  }
  scene.appendChild(slant)
  // Drops running down the glass, stopping and starting.
  for (let i = 0; i < Math.min(Math.round(width / 90), 18); i++) {
    const wide = between(3, 5.5), tall = between(26, 70), from = height * between(-0.1, 0.7)
    const drop = box('linear-gradient(to bottom, transparent, rgba(225, 238, 255, 0.2) 60%, rgba(240, 247, 255, 0.75))',
      { left: `${100 * Math.random()}%`, top: '0', width: `${wide}px`, height: `${tall}px`, borderRadius: '99px', opacity: '0' })
    const at = (part: number): string => `translateY(${from + part * height * 0.42}px)`
    drop.animate([{ transform: at(0), opacity: 0 }, { transform: at(0.06), opacity: 0.8, offset: 0.12 }, { transform: at(0.34), opacity: 0.9, offset: 0.34 }, { transform: at(0.38), opacity: 0.9, offset: 0.58 },
      { transform: at(0.9), opacity: 0.8, offset: 0.86 }, { transform: at(1), opacity: 0 }], { duration: between(1900, 3400), delay: between(-1500, 900), iterations: Infinity })
    scene.appendChild(drop)
  }
  return scene
}

/** Rain driven hard, with lightning: a strike on the word that brought it, and sheet lightning farther off after. No more
 *  than two flashes in a second, and none for someone who asked for less motion (they get no backdrops at all). */
function storm(width: number, height: number, color?: string): HTMLElement {
  const scene = rain(width, height, color, true)
  const flash = box('radial-gradient(ellipse 90% 80% at 50% 0%, rgba(226, 234, 255, 0.95), rgba(150, 172, 235, 0.45) 60%, rgba(120, 140, 210, 0.25))', { inset: '0', opacity: '0' })
  const [bolt, g] = sheet(width, height)
  bolt.style.opacity = '0'
  lightning(g, width * between(0.2, 0.8), width, height)
  flash.animate([{ opacity: 0 }, { opacity: 0.62, offset: 0.06 }, { opacity: 0.12, offset: 0.3 }, { opacity: 0.4, offset: 0.4 }, { opacity: 0 }], { duration: 760, delay: STRIKE })
  bolt.animate([{ opacity: 1 }, { opacity: 0.9, offset: 0.2 }, { opacity: 0.35, offset: 0.32 }, { opacity: 1, offset: 0.4 }, { opacity: 0 }], { duration: 820, delay: STRIKE })
  flash.animate([{ opacity: 0 }, { opacity: 0.26, offset: 0.12 }, { opacity: 0 }], { duration: 700, delay: STRIKE + 2100 })
  scene.append(flash, bolt)
  return scene
}

/** A bolt from the top at `x`, jagged, with a couple of branches dying out. */
function lightning(g: Paint, x: number, width: number, height: number): void {
  const strike = (x: number, y: number, until: number, thick: number, lean: number): void => {
    const points = [[x, y]]
    while (y < until) { y += Math.max(height * between(0.025, 0.06), 4); x += width * (between(-0.022, 0.022) + lean); points.push([x, y]) }
    for (const [wide, color] of [[thick * 5, 'rgba(140, 165, 255, 0.22)'], [thick * 2.2, 'rgba(190, 205, 255, 0.55)'], [thick, '#fff']] as const) {
      g.lineWidth = wide
      g.strokeStyle = color
      g.beginPath()
      points.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)))
      g.stroke()
    }
    if (thick > 2) for (const share of [0.35, 0.6]) {
      const [bx, by] = points[Math.floor(points.length * share)]
      strike(bx, by, by + height * between(0.12, 0.24), thick * 0.45, (Math.random() < 0.5 ? -1 : 1) * between(0.012, 0.022))
    }
  }
  g.lineJoin = 'round'
  g.shadowColor = 'rgba(150, 175, 255, 0.9)'
  g.shadowBlur = 18
  strike(x, -10, height * between(0.55, 0.75), 3, 0)
}

// ---- the sea ----

/** Under the surface, looking up: light broken by the waves over it into a moving web, coming down in shafts that thicken and
 *  thin, into water that's dark soon after. What drifts in it is what a lamp would show there. */
function ocean(width: number, height: number): HTMLElement {
  const w = Math.max(width, 1), h = Math.max(height, 1)
  const scene = box('linear-gradient(to bottom, #176a7f 0%, #0e4f69 14%, #083753 34%, #052239 58%, #031325 80%, #020a17 100%)')
  scene.appendChild(box('radial-gradient(ellipse 58% 74% at 56% -14%, rgba(164, 226, 222, 0.78) 0%, rgba(84, 172, 180, 0.46) 28%, rgba(34, 110, 132, 0.2) 58%, transparent 100%)', { inset: '0' }))

  // The surface, going off into the distance: two webs of light crossing, of which only what they share is seen.
  const roof = box('', { left: '0', right: '0', top: '0', height: '56%', overflow: 'hidden', perspective: `${Math.round(h * 0.42)}px`, perspectiveOrigin: '56% 100%', mixBlendMode: 'screen', maskImage: 'radial-gradient(ellipse 62% 100% at 56% 0%, #000 0%, rgba(0, 0, 0, 0.6) 34%, rgba(0, 0, 0, 0.16) 68%, transparent 100%)' })
  for (const [i, [across, along, time]] of [[1, 0, 15000], [-1, 1, 19000]].entries()) {
    // Each is tilted by itself: tilted together as one, a line showed where the tiles of the one in front meet.
    const size = Math.round(h * 0.62), web = box(DEEP, { left: `${-Math.round(0.7 * w) - size}px`, top: `${-Math.round(0.04 * h) - size}px`, width: `${Math.round(2.4 * w) + 2 * size}px`, height: `${Math.round(1.5 * h) + 2 * size}px`, transformOrigin: `${size + Math.round(1.25 * w)}px ${size}px`, willChange: 'transform', mixBlendMode: i ? 'darken' : 'normal' })
    tiled(web, `web ${i}`, size, size, () => webOfLight(i))
    web.animate([{ transform: 'rotateX(-68deg) translate(0px, 0px)' }, { transform: `rotateX(-68deg) translate(${across * size}px, ${along * size}px)` }], { duration: time, iterations: Infinity })
    roof.appendChild(web)
  }
  scene.appendChild(roof)

  // The shafts: one fan of light seen through the gaps of another turning against it, so each comes and goes by itself.
  const fan = box('', { inset: '0', overflow: 'hidden', mixBlendMode: 'screen', isolation: 'isolate' })
  for (const [i, [tilt, time]] of [[3.2, 7600], [-4.4, 6100]].entries()) {
    const rays = shafts(w, h, !!i)
    Object.assign(rays.style, { position: 'absolute', left: '-20%', top: '-30%', width: '140%', height: '130%', transformOrigin: '54.3% -11.5%', willChange: 'transform' })
    swing(rays, { transform: `rotate(${-tilt}deg)` }, { transform: `rotate(${tilt}deg)` }, time)
    fan.appendChild(rays)
  }
  scene.appendChild(fan)

  // Specks hanging in it, the near ones out of focus, all carried along together.
  for (const [size, soft, speed, count, seen] of [[0.9, 0.3, 7, 90, 0.5], [1.7, 0.6, 13, 26, 0.34], [7, 1, 26, 7, 0.07]]) {
    const sway = box('', { inset: '0' })
    sway.appendChild(streaming(`speck ${size}`, 700 + 30 * size, 620 + 50 * size, speed, count, () => {
      const r = size * between(0.6, 1.5), light = seen * between(0.3, 1)
      return (g) => {
        const speck = g.createRadialGradient(r, r, 0, r, r, r)
        speck.addColorStop(0, `rgba(190, 226, 224, ${light.toFixed(3)})`)
        speck.addColorStop(1 - 0.7 * soft, `rgba(190, 226, 224, ${(light * 0.8).toFixed(3)})`)
        speck.addColorStop(1, 'rgba(190, 226, 224, 0)')
        g.fillStyle = speck
        g.fillRect(0, 0, 2 * r, 2 * r)
      }
    }))
    swing(sway, { translate: `${-7 - 2 * size}px 0px` }, { translate: `${7 + 2 * size}px 0px` }, 3400 + 260 * size)
    scene.appendChild(sway)
  }
  scene.appendChild(box('radial-gradient(ellipse 78% 92% at 54% 24%, transparent 40%, rgba(0, 4, 12, 0.62) 100%)', { inset: '0' }))
  scene.appendChild(grain(0.045))
  return scene
}

/** The water between the lights of a web, and under them. */
const DEEP = 'rgb(20, 62, 74)'

/** The bright web that waves throw on whatever is under them; it goes on across its edges. */
function webOfLight(phase: number): HTMLCanvasElement {
  // The sines are looked up: there are over a million of them.
  const STEPS = 4096, table = Float32Array.from({ length: STEPS }, (_, i) => Math.sin(2 * Math.PI * i / STEPS)), turn = STEPS / (2 * Math.PI)
  const sin = (a: number): number => table[Math.round(a * turn) & (STEPS - 1)], cos = (a: number): number => sin(a + Math.PI / 2), size = 224
  return painted(size, size, (put, px, py) => {
    const x = 2 * Math.PI * px / size, y = 2 * Math.PI * py / size
    let u = x, v = y, sum = 1
    for (let n = 0; n < 5; n++) {
      const t = (23 + 7.3 * phase) * (1 - 3.5 / (n + 1)), was = u
      u = x + cos(t - u) + sin(t + v)
      v = y + sin(t - v) + cos(t + was)
      const a = 1.235 / (sin(u + t) || 1e-4), b = 1.235 / (cos(v + t) || 1e-4)
      sum += 1 / Math.sqrt(a * a + b * b)
    }
    const light = Math.min(Math.abs(1.17 - (sum / 5) ** 1.4) ** 8, 1)
    put(20 + 215 * light, 62 + 190 * light, 74 + 176 * light, 1)
  })
}

/** Light from one place over the surface, uneven all the way round, dimmer the deeper it goes; or the dark between, to go over it. */
function shafts(w: number, h: number, dark: boolean): HTMLCanvasElement {
  const wide = 260, tall = Math.min(Math.round(wide * 1.3 * h / (1.4 * w)), 500), ways = 1024, light = new Float32Array(ways)
  // Every so often a wide one, with thinner and thinner ones in it.
  for (const [count, share] of [[23, 0.42], [59, 0.34], [131, 0.24]]) {
    const knots = Array.from({ length: count + 1 }, () => Math.random())
    for (let i = 0; i < ways; i++) {
      const at = i / ways * count, k = Math.floor(at)
      light[i] += share * (knots[k] + (knots[k + 1] - knots[k]) * ease(0, 1, at - k))
    }
  }
  return painted(wide, tall, (put, x, y) => {
    const dx = (x / wide - 0.543) * 1.4 * w / h, deep = 1.3 * y / tall - 0.3, dy = deep + 0.45, way = Math.atan2(dx, dy) / Math.PI + 0.5, at = way * (ways - 1), k = Math.floor(at)
    const here = light[k] + ((light[k + 1] ?? light[k]) - light[k]) * (at - k)
    if (dark) put(0, 0, 0, 1 - ease(0.26, 0.7, here))
    else put(142, 212, 214, 0.66 * ease(0.26, 0.8, here) * Math.exp(-2.1 * Math.max(deep, 0) - ((dx / 0.9) ** 2)) * (1 - ease(0.6, 1, deep)))
  })
}

// ---- space ----

/** Out in space: stars coming toward you and going by, past clouds of light and a planet with its ring. */
function space(width: number, height: number): HTMLElement {
  const scene = box('#03030f')
  const [sheer, g] = sheet(width * 1.3, height * 1.3, 0.3), sky = g.createRadialGradient(width * 0.4, height * 0.25, 0, width * 0.4, height * 0.25, Math.max(width, height))
  for (const [at, color] of [[0, '#1a1246'], [0.46, '#0a0824'], [1, '#03030f']] as const) sky.addColorStop(at, color)
  g.fillStyle = sky
  g.fillRect(0, 0, width * 1.3, height * 1.3)
  g.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 34; i++) {
    // Strewn along a band from one corner to the other.
    const along = Math.random(), r = height * between(0.14, 0.4), light = NEBULA[Math.floor(Math.random() * NEBULA.length)]
    const x = width * 1.3 * along, y = height * 1.3 * (0.85 - 0.7 * along) + height * between(-0.2, 0.2), puff = g.createRadialGradient(x, y, 0, x, y, r)
    puff.addColorStop(0, `rgba(${light}, 0.14)`)
    puff.addColorStop(0.5, `rgba(${light}, 0.045)`)
    puff.addColorStop(1, `rgba(${light}, 0)`)
    g.fillStyle = puff
    g.fillRect(x - r, y - r, 2 * r, 2 * r)
  }
  const clouds = soften(sheer, 3)
  Object.assign(clouds.style, { position: 'absolute', left: '-15%', top: '-15%', width: '130%', height: '130%' })
  swing(clouds, { transform: 'scale(1) rotate(-1.5deg)' }, { transform: 'scale(1.08) rotate(1.5deg)' }, 7000)
  scene.appendChild(clouds)
  const layers = 4, time = 6400, count = Math.min(Math.max(Math.round(width * height / 9000), 40), 170)
  const field = (i: number): void => {
    const [stars, g] = sheet(width, height, 0.75)
    for (let n = 0; n < count; n++) {
      const x = width * Math.random(), y = height * Math.random(), r = 0.35 + 0.95 * Math.random() ** 3, light = Math.random() < 0.3 ? '188, 208, 255' : '255, 255, 255'
      if (r > 0.9) {
        const glow = g.createRadialGradient(x, y, 0, x, y, 6 * r)
        glow.addColorStop(0, `rgba(${light}, 0.4)`)
        glow.addColorStop(1, `rgba(${light}, 0)`)
        g.fillStyle = glow
        g.fillRect(x - 6 * r, y - 6 * r, 12 * r, 12 * r)
      }
      g.fillStyle = `rgba(${light}, ${between(0.5, 1).toFixed(2)})`
      g.beginPath()
      g.arc(x, y, r, 0, 2 * Math.PI)
      g.fill()
    }
    stars.style.willChange = 'transform, opacity'
    stars.animate([{ transform: 'scale(0.7)', opacity: 0 }, { opacity: 0.95, offset: 0.3 }, { opacity: 0.95, offset: 0.7 }, { transform: 'scale(2.7)', opacity: 0 }], { duration: time, delay: -time * i / layers, iterations: Infinity, easing: 'cubic-bezier(0.45, 0, 0.9, 0.7)' })
    scene.appendChild(stars)
  }
  for (let i = 0; i < layers - 1; i++) field(i)
  const r = Math.min(Math.max(Math.min(width, height) * 0.15, 26), 190), planet = ringed(r), left = Math.random() < 0.5 ? 0.16 : 0.84
  Object.assign(planet.style, { left: `${width * left - 3 * r}px`, top: `${height * between(0.2, 0.34) - 3 * r}px`, width: `${6 * r}px`, height: `${6 * r}px`, willChange: 'transform' })
  planet.animate([{ transform: `translate(${(0.5 - left) * 0.5 * r}px, ${0.25 * r}px) scale(0.86)` }, { transform: `translate(${(left - 0.5) * 1.3 * r}px, ${-0.35 * r}px) scale(1.22)` }], { duration: 9000, fill: 'both' })
  scene.appendChild(planet)
  field(layers - 1)
  return scene
}
const NEBULA = ['126, 60, 255', '226, 60, 170', '40, 110, 255', '90, 40, 200']

/** A planet of radius `r` with a ring round it, lit from the upper left, in the middle of a sheet six times that wide. */
function ringed(r: number): HTMLCanvasElement {
  const [canvas, g] = sheet(6 * r, 6 * r)
  g.translate(3 * r, 3 * r)
  g.rotate(-0.36)
  const glow = g.createRadialGradient(0, 0, 0.9 * r, 0, 0, 1.5 * r)
  glow.addColorStop(0, 'rgba(255, 176, 128, 0.32)')
  glow.addColorStop(1, 'rgba(255, 140, 160, 0)')
  g.fillStyle = glow
  g.fillRect(-1.5 * r, -1.5 * r, 3 * r, 3 * r)
  // The ring's far half goes behind the planet, its near half before it.
  const ring = (from: number): void => {
    for (const [out, wide, color] of [[1.42, 0.1, 'rgba(255, 214, 176, 0.45)'], [1.62, 0.2, 'rgba(240, 190, 170, 0.75)'], [1.86, 0.17, 'rgba(206, 160, 196, 0.55)'], [2.04, 0.05, 'rgba(255, 226, 214, 0.4)']] as const) {
      g.strokeStyle = color
      g.lineWidth = wide * r * 0.42
      g.beginPath()
      g.ellipse(0, 0, out * r, 0.27 * out * r, 0, from, from + Math.PI)
      g.stroke()
    }
  }
  ring(Math.PI)
  g.save()
  g.beginPath()
  g.arc(0, 0, r, 0, 2 * Math.PI)
  g.clip()
  const bands = g.createLinearGradient(0, -r, 0, r)
  for (const [at, color] of [[0, '#a95c6e'], [0.16, '#e6a07e'], [0.3, '#c9736c'], [0.42, '#f3c295'], [0.55, '#d98873'], [0.68, '#efb288'], [0.82, '#b0627a'], [1, '#7a3f6c']] as const) bands.addColorStop(at, color)
  g.fillStyle = bands
  g.fillRect(-r, -r, 2 * r, 2 * r)
  const shade = g.createRadialGradient(-0.45 * r, -0.4 * r, 0.2 * r, -0.2 * r, -0.15 * r, 1.45 * r)
  shade.addColorStop(0, 'rgba(255, 244, 224, 0.4)')
  shade.addColorStop(0.35, 'rgba(30, 6, 40, 0)')
  shade.addColorStop(0.8, 'rgba(12, 4, 30, 0.86)')
  shade.addColorStop(1, 'rgba(6, 3, 18, 0.96)')
  g.fillStyle = shade
  g.fillRect(-r, -r, 2 * r, 2 * r)
  g.restore()
  ring(0)
  return canvas
}

// ---- heaven ----

/** Light breaking through from above, in shafts that sway and breathe, with gold dust hanging in it and cloud banked up
 *  below. */
function heaven(width: number, height: number): HTMLElement {
  const scene = box('radial-gradient(ellipse 85% 95% at 50% -18%, #fff3cf 0%, #f2cc86 20%, #b98a6c 38%, #5d5276 62%, #232645 100%)')
  for (const [count, alpha, tilt, time] of [[8, 0.42, 3, 5200], [6, 0.34, -4, 3900]]) {
    const [sheer, g] = sheet(width * 1.4, height * 1.1, 0.4), top = { x: 0.7 * width, y: -0.35 * height }
    Object.assign(sheer.style, { left: '-20%', width: '140%', height: '110%', transformOrigin: '50% -32%', willChange: 'transform, opacity', mixBlendMode: 'screen' })
    for (let i = 0; i < count; i++) {
      const way = (i + between(0.25, 0.75)) / count * 2.1 - 1.05, wide = between(0.03, 0.085), long = height * between(1.1, 1.5)
      const light = g.createRadialGradient(top.x, top.y, 0.3 * height, top.x, top.y, long)
      light.addColorStop(0, `rgba(255, 244, 208, ${alpha})`)
      light.addColorStop(1, 'rgba(255, 214, 140, 0)')
      g.fillStyle = light
      g.beginPath()
      g.moveTo(top.x, top.y)
      for (const side of [-1, 1]) g.lineTo(top.x + 2 * long * Math.sin(way + side * wide), top.y + 2 * long * Math.cos(way + side * wide))
      g.fill()
    }
    const rays = soften(sheer, 5)
    swing(rays, { transform: `rotate(${-tilt}deg)`, opacity: 0.5 }, { transform: `rotate(${tilt}deg)`, opacity: 1 }, time)
    scene.appendChild(rays)
  }
  for (const [low, alpha, side, time] of [[0.96, 0.16, 1, 12000], [1.08, 0.26, -1, 9000]]) {
    const [sheer, g] = sheet(width * 1.4, height * 0.5, 0.25)
    for (let i = 0; i < 26; i++) {
      const r = height * between(0.08, 0.2), x = width * 1.4 * (i + Math.random()) / 26, y = height * (0.5 * low - between(0, 0.16))
      const puff = g.createRadialGradient(x, y, 0, x, y, r)
      for (const [at, share] of [[0, 1], [0.5, 0.6], [1, 0]]) puff.addColorStop(at, `rgba(255, 214, 178, ${(alpha * share).toFixed(3)})`)
      g.fillStyle = puff
      g.fillRect(x - r, y - r, 2 * r, 2 * r)
    }
    const bank = soften(sheer, 4)
    Object.assign(bank.style, { left: '-20%', top: '50%', width: '140%', height: '50%', willChange: 'transform', mixBlendMode: 'screen' })
    swing(bank, { transform: `translateX(${-3 * side}%)` }, { transform: `translateX(${3 * side}%)` }, time)
    scene.appendChild(bank)
  }
  const sway = box('', { inset: '0' })
  sway.appendChild(streaming('heaven', 520, 640, -16, 44, () => {
    const r = between(0.7, 2.3), seen = between(0.3, 0.9)
    return (g) => {
      const c = 2.6 * r, mote = g.createRadialGradient(c, c, 0, c, c, c)
      for (const [at, share] of [[0, 1], [0.3, 0.7], [1, 0]]) mote.addColorStop(at, `rgba(255, 238, 190, ${(seen * share).toFixed(3)})`)
      g.fillStyle = mote
      g.fillRect(0, 0, 2 * c, 2 * c)
    }
  }))
  swing(sway, { translate: '-10px 0px' }, { translate: '10px 0px' }, 4200)
  scene.appendChild(sway)
  return scene
}

// ---- a dream ----

/** Asleep: a haze of soft colors rolling by, over whatever's there, with lights out of focus floating up through it. A
 *  nightmare's is of a `color`. */
function dream(width: number, height: number, color?: string): HTMLElement {
  const scene = box(color ? `linear-gradient(to bottom, #080306, ${deep(color, 0.55)})` : 'linear-gradient(to bottom, rgba(22, 16, 58, 0.94), rgba(58, 34, 92, 0.86) 60%, rgba(96, 52, 104, 0.8))')
  const lights = color ? ['150, 20, 34', '70, 10, 40', '30, 6, 16', '110, 14, 20'] : HAZE
  for (const [count, alpha, side, time] of [[13, 0.3, 1, 11000], [9, 0.24, -1, 8000]]) {
    const [sheer, g] = sheet(width * 1.5, height * 1.2, 0.2)
    for (let i = 0; i < count; i++) {
      const r = height * between(0.22, 0.5), x = width * 1.5 * (i + Math.random()) / count, y = height * 1.2 * between(0.12, 0.95), light = lights[i % lights.length]
      const puff = g.createRadialGradient(0, 0, 0, 0, 0, r)
      for (const [at, share] of [[0, 1], [0.45, 0.5], [1, 0]]) puff.addColorStop(at, `rgba(${light}, ${(alpha * share).toFixed(3)})`)
      g.save()
      // Wider than they're tall, as mist lies.
      g.translate(x, y)
      g.scale(1.7, 0.8)
      g.fillStyle = puff
      g.fillRect(-r, -r, 2 * r, 2 * r)
      g.restore()
    }
    const mist = soften(sheer, 6)
    Object.assign(mist.style, { position: 'absolute', left: '-25%', top: '-10%', width: '150%', height: '120%', willChange: 'transform' })
    swing(mist, { transform: `translateX(${-7 * side}%) scale(1)` }, { transform: `translateX(${7 * side}%) scale(1.12)` }, time)
    scene.appendChild(mist)
  }
  if (color) return scene
  const sway = box('', { inset: '0', maskImage: 'linear-gradient(to top, transparent, #000 25% 70%, transparent)' })
  sway.appendChild(streaming('dream', 620, 760, -26, 13, () => {
    const r = between(5, 24), light = HAZE[Math.floor(Math.random() * HAZE.length)], seen = between(0.12, 0.34)
    return (g) => {
      const c = 1.2 * r, orb = g.createRadialGradient(c, c, 0, c, c, r)
      for (const [at, share] of [[0, 0.55], [0.75, 0.8], [0.9, 1], [1, 0]]) orb.addColorStop(at, `rgba(${light}, ${(seen * share).toFixed(3)})`)
      g.fillStyle = orb
      g.fillRect(0, 0, 2 * c, 2 * c)
    }
  }))
  swing(sway, { translate: '-16px 0px' }, { translate: '16px 0px' }, 5200)
  scene.appendChild(sway)
  return scene
}
const HAZE = ['206, 178, 255', '255, 176, 222', '142, 180, 255', '236, 214, 255']

const SCENES: Record<Backdrop, (width: number, height: number, color?: string) => HTMLElement> = {
  dark: () => box('#02030c'), night: nightSky, fire, rain, storm, ocean, space, heaven, dream,
}
