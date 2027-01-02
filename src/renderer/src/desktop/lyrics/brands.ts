// What a brand's name is cut from in the fisheye lyric style (wordblock.ts): a cloth in the spirit of what it sells,
// edged as its bags and belts are, or, for a car, its paint with a chrome edge. Cake and
// cookies are made the same way, of themselves. Suggestions of them, not their marks.

/** `edge`: the letters' outer rim and the one inside it. `ink`: the color its name has in an adlib. `weave` covers the
 *  sheet `w` by `h`; sizes are in `s`, one em, and `line` is where the letters stand. `car`: it's a car's paint; `treat`: it's to eat; `gun`: it goes off; `jewel`: it's set with
 *  diamonds, or cut from one (jewels.ts). */
export interface Cloth { jewel?: Setting; nation?: Nation; cig?: boolean; car?: boolean; treat?: boolean; gun?: boolean; blade?: boolean; fangs?: boolean; till?: boolean; phony?: boolean; edge: readonly [string, string]; ink: string; weave: (g: CanvasRenderingContext2D, s: number, line: number, w: number, h: number) => void }

import { jeweled, type Setting } from './jewels'
import { FLAGS, isElsewhere, NATIONS, type Nation } from './nations'
export { isElsewhere }

type Pen = CanvasRenderingContext2D

function fill(g: Pen, color: string | CanvasGradient, w: number, h: number): void { g.fillStyle = color; g.fillRect(0, 0, w, h) }

/** A gradient down the letters, from `s` above where they stand to a little under. */
function sheen(g: Pen, s: number, line: number, stops: readonly (readonly [number, string])[]): CanvasGradient {
  const down = g.createLinearGradient(0, line - 0.75 * s, 0, line + 0.25 * s)
  for (const [at, color] of stops) down.addColorStop(at, color)
  return down
}

/** Slanting lines `apart` from each other across the sheet, the way `way` (1 or -1) says. */
function slant(g: Pen, color: string, wide: number, apart: number, way: number, w: number, h: number): void {
  g.strokeStyle = color
  g.lineWidth = wide
  g.beginPath()
  for (let x = -h; x < w + h; x += apart) { g.moveTo(x, way > 0 ? h : 0); g.lineTo(x + h, way > 0 ? 0 : h) }
  g.stroke()
}

/** `draw` at every spot of a grid `apart` wide, every other row half a step along; `odd` tells the two kinds apart. */
function scatter(apart: number, w: number, h: number, draw: (x: number, y: number, odd: boolean) => void): void {
  for (let row = 0, y = 0; y < h + apart; y += apart / 2, row++) {
    for (let x = row % 2 ? apart / 2 : 0; x < w + apart; x += apart) draw(x, y, row % 2 === 1)
  }
}

const GOLD = [[0, '#fff0b0'], [0.35, '#eebf4a'], [0.6, '#c48a1c'], [0.8, '#f3cf6a'], [1, '#b07a14']] as const

/** A car's glossy paint: the sky in its shoulder, a hard horizon across its side, and the road's light under that. */
const paint = (light: string, body: string, deep: string): Cloth => ({ car: true, edge: ['#16191e', '#f2f6fa'], ink: light, weave(g, s, line, w, h) {
  fill(g, sheen(g, s, line, [[0, light], [0.2, light], [0.4, body], [0.5, body], [0.515, deep], [0.62, deep], [0.86, body], [1, light]]), w, h)
  // The light along the top of it, rolling as the body does.
  const top = line - 0.6 * s, gleam = g.createLinearGradient(0, top, 0, top + 0.2 * s)
  gleam.addColorStop(0, 'rgba(255, 255, 255, 0.1)')
  gleam.addColorStop(1, 'rgba(255, 255, 255, 0.8)')
  g.fillStyle = gleam
  g.beginPath()
  g.moveTo(0, top)
  for (let x = 0; x <= w + 0.1 * s; x += 0.05 * s) g.lineTo(x, top + 0.15 * s + 0.04 * s * Math.sin(x / (0.42 * s)))
  g.lineTo(w, top)
  g.fill()
} })

export const SPRINKLES = ['#ffffff', '#ffe14d', '#4dc9ff', '#7be36b', '#ff5a5a', '#b07bff']

const CLOTHS = {
  /** Green, red, green: the red across the middle of the small letters, so every letter has all three. */
  gucci: { edge: ['#6b4a0c', '#f0cb62'], ink: '#2fb377', weave(g, s, line, w, h) {
    fill(g, sheen(g, s, line, [[0, '#0b7a4b'], [0.42, '#0b7a4b'], [0.42, '#d31224'], [0.61, '#d31224'], [0.61, '#0b7a4b'], [1, '#0b7a4b']]), w, h)
  } },
  /** Brown canvas, printed with gold flowers and diamonds. */
  louis: { edge: ['#2c170a', '#d8ae62'], ink: '#d8ae62', weave(g, s, line, w, h) {
    fill(g, sheen(g, s, line, [[0, '#6b4227'], [1, '#43250f']]), w, h)
    g.fillStyle = '#d9b06a'
    const r = 0.05 * s
    scatter(0.27 * s, w, h, (x, y, odd) => {
      g.beginPath()
      if (odd) { g.moveTo(x, y - 1.5 * r); g.quadraticCurveTo(x, y, x + 1.3 * r, y); g.quadraticCurveTo(x, y, x, y + 1.5 * r); g.quadraticCurveTo(x, y, x - 1.3 * r, y); g.quadraticCurveTo(x, y, x, y - 1.5 * r) }
      else for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) { g.moveTo(x + 0.75 * dx * r + 0.62 * r, y + 0.75 * dy * r); g.arc(x + 0.75 * dx * r, y + 0.75 * dy * r, 0.62 * r, 0, 2 * Math.PI) }
      g.fill()
    })
  } },
  /** Gold, a black Greek key running through it. */
  versace: { edge: ['#17110a', '#f8dc86'], ink: '#f0c04a', weave(g, s, line, w, h) {
    fill(g, sheen(g, s, line, GOLD), w, h)
    const u = 0.062 * s, foot = line - 0.1 * s
    g.strokeStyle = '#17110a'
    g.lineWidth = 0.6 * u
    g.beginPath()
    for (let x = 0; x < w; x += 6 * u) {
      for (const [n, [dx, up]] of ([[0, 0], [0, 4], [4, 4], [4, 1.4], [2, 1.4], [2, 2.6]] as const).entries()) {
        if (n) g.lineTo(x + dx * u, foot - up * u); else g.moveTo(x + dx * u, foot)
      }
      g.moveTo(x, foot)
      g.lineTo(x + 6 * u, foot)
    }
    g.stroke()
  } },
  /** Tan and brown blocks, locked head to foot. */
  fendi: { edge: ['#24140a', '#e2bb7c'], ink: '#d9a65c', weave(g, s, _line, w, h) {
    fill(g, '#c8985a', w, h)
    g.fillStyle = '#4b2c16'
    const u = 0.05 * s
    scatter(6 * u, w, h, (x, y, odd) => {
      const way = odd ? -1 : 1
      for (const [dx, dy, long, tall] of [[-1.2, -1.4, 0.9, 2.8], [-1.2, -1.4, 2.4, 0.8], [-1.2, -0.2, 1.8, 0.7]]) {
        g.fillRect(x + (way > 0 ? dx : -dx - long) * u, y + (way > 0 ? dy : -dy - tall) * u, long * u, tall * u)
      }
    })
  } },
  /** Beige, checked in black, white and a thin red. */
  burberry: { edge: ['#33261a', '#f3e2c2'], ink: '#dcc08d', weave(g, s, _line, w, h) {
    fill(g, '#d9bd8c', w, h)
    const apart = 0.46 * s
    const band = (color: string, at: number, wide: number): void => {
      g.fillStyle = color
      for (let x = at * s; x < w; x += apart) g.fillRect(x, 0, wide * s, h)
      for (let y = at * s; y < h; y += apart) g.fillRect(0, y, w, wide * s)
    }
    for (const at of [0, 0.07, 0.14]) band('rgba(28, 24, 22, 0.75)', at, 0.036)
    for (const at of [0.04, 0.11]) band('rgba(255, 255, 255, 0.6)', at, 0.024)
    band('#c0202b', 0.31, 0.018)
  } },
  /** Black, printed with chevrons of little dots. */
  goyard: { edge: ['#0b0a09', '#d79a48'], ink: '#d79a48', weave(g, s, _line, w, h) {
    fill(g, '#1b1917', w, h)
    const step = 0.052 * s, wave = 4
    for (let i = 0, x = 0; x < w; x += step, i++) {
      const rise = Math.abs(i % (2 * wave) - wave) * step
      for (let n = 0, y = -wave * step; y < h; y += 1.35 * step, n++) {
        g.fillStyle = n % 3 === 2 ? '#f1e4c8' : '#cf8a37'
        g.beginPath()
        g.arc(x, y + rise, 0.34 * step, 0, 2 * Math.PI)
        g.fill()
      }
    }
  } },
  /** Navy, woven on the slant. */
  dior: { edge: ['#0b1224', '#dfe6f2'], ink: '#9db4dc', weave(g, s, _line, w, h) {
    fill(g, '#22345c', w, h)
    slant(g, '#aebbd6', 0.036 * s, 0.17 * s, 1, w, h)
    slant(g, '#5b70a0', 0.02 * s, 0.17 * s, -1, w, h)
  } },
  /** Black leather, quilted, stitched where its lines cross. */
  chanel: { edge: ['#000000', '#f4f1ea'], ink: '#f4f1ea', weave(g, s, line, w, h) {
    fill(g, sheen(g, s, line, [[0, '#3a3a3d'], [1, '#121213']]), w, h)
    for (const way of [1, -1]) { slant(g, '#000000', 0.03 * s, 0.24 * s, way, w, h); g.save(); g.translate(0, 0.022 * s); slant(g, '#77777c', 0.012 * s, 0.24 * s, way, w, h); g.restore() }
  } },
  /** Washed black leather, creased, on a thick bone-white sole. */
  rick: { edge: ['#0b0a0a', '#e9e2d0'], ink: '#d8d0bd', weave(g, s, line, w, h) {
    fill(g, sheen(g, s, line, [[0, '#4a4644'], [0.45, '#242221'], [1, '#141313']]), w, h)
    scatter(0.2 * s, w, h, (x, y, odd) => {
      const chance = Math.abs(Math.sin(x * 5.3 + y * 11.7) * 437.5) % 1, long = (0.05 + 0.09 * chance) * s, bend = (chance - 0.5) * 0.09 * s
      for (const [color, down] of [['rgba(0, 0, 0, 0.55)', 0], ['rgba(214, 206, 196, 0.26)', 0.014 * s]] as const) {
        g.strokeStyle = color
        g.lineWidth = 0.013 * s
        g.beginPath()
        g.moveTo(x - long, y + (odd ? bend : -bend) + down)
        g.quadraticCurveTo(x + bend, y + down, x + long, y + 0.6 * bend + down)
        g.stroke()
      }
    })
    const sole = line - 0.135 * s
    g.fillStyle = sheen(g, s, line, [[0.6, '#f4eede'], [0.8, '#d9d0ba'], [1, '#b8ad94']])
    g.fillRect(0, sole, w, h - sole)
    g.fillStyle = '#0b0a0a'
    g.fillRect(0, sole - 0.012 * s, w, 0.02 * s)
    g.fillStyle = 'rgba(120, 108, 86, 0.6)'
    g.fillRect(0, line - 0.055 * s, w, 0.012 * s)
  } },
  /** A gun's dark steel, its slide cut with grooves. */
  steel: { gun: true, edge: ['#0a0c0f', '#dbe4ec'], ink: '#c3ced9', weave(g, s, line, w, h) {
    fill(g, sheen(g, s, line, [[0, '#dfe7ee'], [0.18, '#9aa6b2'], [0.46, '#6d7884'], [0.5, '#434c56'], [0.78, '#66717d'], [1, '#aab6c2']]), w, h)
    for (let x = 0; x < w; x += 0.62 * s) {
      for (let n = 0; n < 5; n++) {
        const at = x + n * 0.055 * s
        g.fillStyle = 'rgba(0, 0, 0, 0.6)'
        g.fillRect(at, 0, 0.022 * s, h)
        g.fillStyle = 'rgba(214, 226, 238, 0.3)'
        g.fillRect(at + 0.022 * s, 0, 0.01 * s, h)
      }
    }
  } },
  /** Green camouflage. */
  bape: { edge: ['#1a200e', '#d6d0a0'], ink: '#a9b86a', weave(g, s, _line, w, h) {
    fill(g, '#7d8a48', w, h)
    const step = 0.2 * s
    for (const [n, color] of ['#3f4d25', '#b9ad78', '#5b3f27'].entries()) {
      g.fillStyle = color
      for (let i = 0; i * step < w + step; i++) {
        for (let j = 0; j * step < h + step; j++) {
          // Scattered, but the same every time the word is drawn.
          const chance = Math.abs(Math.sin((i + 1) * 12.99 + (j + 1) * 78.23 + n * 37.7) * 43758.5) % 1
          if (chance > 0.45) continue
          g.beginPath()
          for (const [dx, dy, r] of [[0, 0, 0.5], [0.45, 0.2, 0.36], [-0.3, 0.35, 0.32]]) { g.moveTo((i + chance + dx + r) * step, (j + dy) * step); g.arc((i + chance + dx) * step, (j + dy) * step, r * step, 0, 2 * Math.PI) }
          g.fill()
        }
      }
    }
  } },
  /** White, striped black on the slant. */
  offwhite: { edge: ['#000000', '#ffffff'], ink: '#ffffff', weave(g, s, _line, w, h) {
    fill(g, '#ffffff', w, h)
    slant(g, '#111111', 0.085 * s, 0.24 * s, 1, w, h)
  } },
  /** Orange leather. */
  hermes: { edge: ['#5a2405', '#ffd9b0'], ink: '#ff8a3c', weave(g, s, line, w, h) { fill(g, sheen(g, s, line, [[0, '#ff8f3f'], [1, '#d95a0c']]), w, h) } },
  /** Orange, hard-edged in white. */
  vlone: { edge: ['#000000', '#ffffff'], ink: '#ff7a1f', weave(g, _s, _line, w, h) { fill(g, '#ff6a13', w, h) } },
  /** A gold watch, bust down: set all over with diamonds. */
  watch: { jewel: 'pave', edge: ['#4d3304', '#fff1bd'], ink: '#f0c04a', weave(g, s, line, w, h) {
    fill(g, sheen(g, s, line, GOLD), w, h)
    jeweled(g, 'pave', s, line, w, h)
  } },
  /** One diamond, cut in the word's shape. */
  diamond: { jewel: 'cut', edge: ['#12202f', '#f4fbff'], ink: '#dff3ff', weave(g, s, line, w, h) { jeweled(g, 'cut', s, line, w, h) } },
  /** Sponge with a layer of cream, pink frosting running down it, and sprinkles. */
  cake: { treat: true, edge: ['#5a2a1c', '#fff1dc'], ink: '#ffa3d0', weave(g, s, line, w, h) {
    fill(g, sheen(g, s, line, [[0, '#f0c98a'], [1, '#d99b50']]), w, h)
    g.fillStyle = '#fff6e6'
    g.fillRect(0, line - 0.15 * s, w, 0.055 * s)
    const frosting = (color: string, up: number): void => {
      g.fillStyle = color
      g.beginPath()
      g.moveTo(0, 0)
      for (let x = 0; x <= w + 0.02 * s; x += 0.02 * s) g.lineTo(x, line - (0.31 + up) * s + 0.05 * s * Math.sin(x / (0.055 * s)) + 0.045 * s * Math.sin(x / (0.13 * s) + 1))
      g.lineTo(w, 0)
      g.fill()
    }
    frosting('#e8609f', 0)
    frosting('#ff9ccd', 0.03)
    scatter(0.16 * s, w, line - 0.4 * s, (x, y, odd) => {
      const chance = Math.abs(Math.sin(x * 12.99 + y * 78.23) * 43758.5) % 1
      g.save()
      g.translate(x + (chance - 0.5) * 0.06 * s, y)
      g.rotate(chance * 6.3)
      g.fillStyle = SPRINKLES[Math.floor(chance * 97) % SPRINKLES.length]
      g.fillRect(-0.03 * s, -0.01 * s, (odd ? 0.055 : 0.065) * s, 0.021 * s)
      g.restore()
    })
  } },
  /** Baked golden, full of chocolate chips. */
  cookie: { treat: true, edge: ['#5b3110', '#f0c283'], ink: '#e0a45a', weave(g, s, line, w, h) {
    fill(g, sheen(g, s, line, [[0, '#ecb871'], [0.55, '#d79648'], [1, '#a9692a']]), w, h)
    scatter(0.075 * s, w, h, (x, y, odd) => {
      g.fillStyle = odd ? 'rgba(255, 232, 188, 0.28)' : 'rgba(110, 60, 18, 0.25)'
      g.fillRect(x + 0.02 * s * Math.sin(y), y + 0.02 * s * Math.sin(x), 0.018 * s, 0.018 * s)
    })
    scatter(0.24 * s, w, h, (x, y) => {
      const chance = Math.abs(Math.sin(x * 3.7 + y * 9.1) * 437.5) % 1, r = (0.042 + 0.022 * chance) * s
      const cx = x + (chance - 0.5) * 0.09 * s, cy = y + (0.5 - chance) * 0.05 * s
      for (const [color, dx, share] of [['#3a1b0b', 0, 1], ['#7a4526', -0.3, 0.32]] as const) {
        g.fillStyle = color
        g.beginPath()
        g.ellipse(cx + dx * r, cy + dx * r, share * r, 0.85 * share * r, chance * 3, 0, 2 * Math.PI)
        g.fill()
      }
    })
  } },
  bentley: paint('#58b98d', '#0f6a48', '#04261a'),
  royce: paint('#aab2bf', '#2a2e36', '#050608'),
  maybach: paint('#f3e2c0', '#b99a68', '#4a3618'),
  mercedes: paint('#f4f8fb', '#a9b4bf', '#4c5661'),
  lambo: paint('#d9ff6b', '#6fd000', '#1f5600'),
  ferrari: paint('#ff8672', '#dc0a0a', '#5c0000'),
  porsche: paint('#8fdcff', '#1587d0', '#063a63'),
  bmw: paint('#8ab6ff', '#1f55cf', '#0a1f5c'),
  audi: paint('#cdd4da', '#7f8990', '#363d43'),
  tesla: paint('#ffffff', '#dfe5ec', '#8b96a4'),
  hellcat: paint('#ffbd78', '#f4600a', '#6e2300'),
  corvette: paint('#fff39a', '#ffcf0a', '#8c6300'),
  bugatti: paint('#6cb2ff', '#1246b8', '#030f38'),
  mclaren: paint('#ffd08a', '#ff8a12', '#7d3800'),
  /** A blade: bright steel, with a line where it's ground down to its edge. */
  blade: { blade: true, edge: ['#0c1116', '#f4f9fd'], ink: '#e2ecf4', weave(g, s, line, w, h) {
    fill(g, sheen(g, s, line, [[0, '#aebdca'], [0.2, '#f6fbff'], [0.42, '#8fa1b1'], [0.56, '#5f7080'], [0.565, '#f2f8fc'], [0.75, '#ffffff'], [1, '#b9c8d4']]), w, h)
    slant(g, 'rgba(255, 255, 255, 0.55)', 0.09 * s, 1.1 * s, 1, w, h)
  } },
  /** A cigarette: white paper, and at the end it's held by, cork with a gold ring. */
  cig: { cig: true, edge: ['#4a4238', '#fffdf6'], ink: '#f1ead8', weave(g, s, line, w, h) {
    fill(g, sheen(g, s, line, [[0, '#ffffff'], [0.4, '#f6f2e8'], [1, '#cdc6b6']]), w, h)
    g.fillStyle = 'rgba(120, 110, 92, 0.16)'
    for (let x = 0; x < w; x += 0.05 * s) g.fillRect(x, 0, 0.012 * s, h)
    const cork = 0.25 * s + 0.24 * (w - 0.5 * s)
    g.fillStyle = sheen(g, s, line, [[0, '#eab272'], [0.4, '#d0893f'], [1, '#8f531c']])
    g.fillRect(0, 0, cork, h)
    g.fillStyle = 'rgba(96, 48, 10, 0.45)'
    for (let i = 0; i < 90 * cork / s; i++) g.fillRect((i * 0.618 % 1) * cork, line - (i * 0.377 % 1) * 0.8 * s, 0.035 * s, 0.014 * s)
    g.fillStyle = '#e9c25a'
    g.fillRect(cork - 0.03 * s, 0, 0.035 * s, h)
  } },
  /** What's left of one, and what's burning. */
  ash: { cig: true, edge: ['#1b1b1e', '#8b8b90'], ink: '#8a8a90', weave(g, s, line, w, h) {
    fill(g, '#5d5c60', w, h)
    for (let i = 0; i < 150 * w / s; i++) { g.fillStyle = i % 3 ? 'rgba(30, 30, 33, 0.5)' : 'rgba(202, 200, 198, 0.55)'; g.fillRect((i * 0.6180339 % 1) * w, line - (i * 0.3771 % 1) * 0.85 * s + 0.1 * s, 0.05 * s, 0.025 * s) }
  } },
  coal: { cig: true, edge: ['#c02a04', '#ffd98a'], ink: '#ff8a3c', weave(g, s, line, w, h) { fill(g, sheen(g, s, line, [[0, '#ff7a1c'], [0.4, '#fff0a6'], [0.7, '#ff8f24'], [1, '#d93408']]), w, h) } },
  /** What's under the gold of something phony: cheap plastic, yellowed, with the seam of its mold and too much shine. */
  plastic: { phony: true, edge: ['#5d5438', '#f7f1da'], ink: '#d9cfa8', weave(g, s, line, w, h) {
    fill(g, sheen(g, s, line, [[0, '#f3ecd0'], [0.45, '#dbd0a6'], [1, '#b3a675']]), w, h)
    // Lit through by a bulb over it, as nothing solid would be.
    g.fillStyle = 'rgba(255, 255, 255, 0.85)'
    g.fillRect(0, line - 0.6 * s, w, 0.045 * s)
    g.fillStyle = 'rgba(98, 86, 48, 0.5)'
    g.fillRect(0, line - 0.29 * s, w, 0.016 * s)
    g.fillStyle = 'rgba(255, 255, 255, 0.55)'
    g.fillRect(0, line - 0.274 * s, w, 0.012 * s)
  } },
  /** Gold, for the sound of a till. */
  till: { till: true, edge: ['#3a2000', '#fff6d0'], ink: '#ffd65c', weave(g, s, line, w, h) {
    fill(g, sheen(g, s, line, [[0, '#fff3b8'], [0.34, '#f7cd50'], [0.5, '#c08216'], [0.53, '#8f5a0a'], [0.72, '#f1c149'], [1, '#ffe99f']]), w, h)
    slant(g, 'rgba(255, 252, 232, 0.5)', 0.08 * s, 1.3 * s, 1, w, h)
  } },
  /** The red lining of a vampire's cape, black in its folds. */
  vampire: { fangs: true, edge: ['#150003', '#ff7a7a'], ink: '#ff5d5d', weave(g, s, line, w, h) {
    fill(g, sheen(g, s, line, [[0, '#ff4a4a'], [0.4, '#c40d1e'], [0.8, '#7a0412'], [1, '#4a000a']]), w, h)
    slant(g, 'rgba(20, 0, 4, 0.4)', 0.13 * s, 0.55 * s, 1, w, h)
  } },
  aston: paint('#a3d9c2', '#2c7a60', '#0b3024'),
  maserati: paint('#96a4e8', '#2a3a9a', '#0c1340'),
  rover: paint('#c3cdbf', '#56675a', '#1c261f'),
  /** Polished until it shows what's round it, which goes by in it (wordblock.ts, mirror). */
  chrome: { edge: ['#0b0f14', '#eef5fb'], ink: '#dfe9f2', weave(g, s, line, w, h) { fill(g, sheen(g, s, line, [[0, '#7f9ab5'], [0.3, '#ffffff'], [0.5, '#4a657f'], [0.52, '#0a0d11'], [0.72, '#8d8f94'], [0.82, '#fffaf0'], [1, '#6d7681']]), w, h) } },
  coupe: paint('#ff93a5', '#cc1236', '#520013'),
  mazda: paint('#ff9a8c', '#c01226', '#4a0410'),
  jaguar: paint('#cfe0ee', '#6d8aa5', '#233647'),
  mustang: paint('#a6cfa8', '#2f6340', '#0d2416'),
  gtr: paint('#eef2f6', '#b4bcc6', '#4f5966'),
  jeep: paint('#dcd6a4', '#77784c', '#2f301a'),
  ...FLAGS,
} satisfies Record<string, Cloth>

export type Brand = keyof typeof CLOTHS
export const clothOf = (look: string): Cloth | undefined => (CLOTHS as Partial<Record<string, Cloth>>)[look]

const NAMES: Record<Brand, string> = {
  gucci: 'gucci guccis', louis: 'louis vuitton vuittons vitton lv louie', versace: 'versace versaces', fendi: 'fendi fendis', burberry: 'burberry',
  goyard: 'goyard', dior: 'dior diors', chanel: 'chanel chanels', bape: 'bape bapes', rick: 'owens owen ricks',
  // Not "stick", "pole", "heat" or "tool", each as often itself.
  steel: 'gun guns glock glocks draco dracos choppa choppas chopper choppers pistol pistols rifle rifles shotgun shotguns shotty uzi uzis ak aks ak-47 ar-15 beretta berettas tec tecs kel-tec kel-tecs semi semis semi-auto carbine',
  blade: 'blade blades switchblade switchblades razorblade razorblades razor razors knife knives jackknife jackknives sword swords machete machetes katana katanas saber sabers dagger daggers scissors sharp sharper sharpest sharpen sharpened',
  vampire: 'vampire vampires vamp vamps dracula draculas fang fangs',
  cig: 'cig cigs cigarette cigarettes ciggie ciggies loosie loosies loosie-loosie', ash: '', coal: '', ...NATIONS,
  plastic: 'phony phonies phoney',
  till: 'cha-ching cha-chings chaching ka-ching kaching ca-ching ker-ching kerching',
  offwhite: 'off-white', hermes: 'hermes hermès birkin birkins',
  cake: 'cake cakes cupcake cupcakes', cookie: 'cookie cookies',
  bentley: 'bentley bentleys bentayga', royce: 'royce royces wraith wraiths double-r rr', maybach: 'maybach maybachs', mercedes: 'mercedes benz benzes benzs mercedes-benz amg g-wagon g-wagons',
  // He drops an accent, or the end of it.
  lambo: 'lambo lambos lamborghini lamborghinis lamborghin urus murciélago murciélagos murcielago murcielagos murciela aventador aventadors gallardo gallardos diablo huracan huracán', ferrari: 'ferrari ferraris rari raris laferrari', porsche: 'porsche porsches panamera carrera', bmw: 'bmw bmws beamer beamers bimmer bimmers',
  audi: 'audi audis', tesla: 'tesla teslas', hellcat: 'hellcat hellcats trackhawk trackhawks challenger challengers srt', corvette: 'corvette corvettes vette vettes camaro camaros', bugatti: 'bugatti bugattis',
  mclaren: 'mclaren mclarens', aston: 'aston', maserati: 'maserati maseratis masi masis mazi mazis', mazda: 'mazda mazdas', rover: 'rover rovers', coupe: 'coupe coupes',
  jaguar: 'jaguar jaguars jag jags', mustang: 'mustang mustangs', gtr: 'gtr gt-r', jeep: 'jeep jeeps',
  chrome: 'chrome chromes chromed', vlone: 'vlone', watch: 'rollie rollies rolly rolex rolexes patek pateks cartier cartiers ap aps audemars mille',
  // Which words are diamonds is in wordActs.ts (jewel).
  diamond: '',
}
const BY_NAME = new Map((Object.keys(NAMES) as Brand[]).flatMap((brand) => NAMES[brand].split(' ').filter(Boolean).map((name) => [name, brand] as const)))

/** Words that belong to a brand's name only beside its other one: by that one, and whether they come before it. */
const BESIDE: Partial<Record<string, readonly [Brand, 'before' | 'after']>> = { v: ['louis', 'after'], rick: ['rick', 'before'], roll: ['royce', 'before'], range: ['rover', 'before'], martin: ['aston', 'after'], richard: ['watch', 'before'], heart: ['chrome', 'after'] }

/** The brand a word (bare, in small letters, without an ending s) names with the ones `before` and `after` it. */
export function brandBeside(word: string, before: string | undefined, after: string | undefined): Brand | undefined {
  const [brand, where] = BESIDE[word] ?? []
  return brand && brandNamed((where === 'before' ? after : before) ?? '') === brand ? brand : undefined
}

/** The brand a word (bare, in small letters) names. */
export const brandNamed = (word: string): Brand | undefined => BY_NAME.get(word)
