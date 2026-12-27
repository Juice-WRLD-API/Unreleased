// The earth, for a word that names a country or its language: painted once from its coasts and some noise, and drawn turning as a
// ball the lyrics lie on.
import { clouds, ease } from './noise'

const WIDE = 720, TALL = 360
/** The coasts, as [longitude, latitude] pairs in a row; coarse, as the noise roughens them. */
const LAND = [
  '-168 66 -156 71 -140 70 -125 70 -115 68 -100 68 -94 72 -85 69 -82 67 -94 59 -92 57 -82 55 -79 52 -78 58 -77 62 -70 61 -64 60 -60 55 -56 52 -65 49 -64 46 -60 46 -66 44 -70 42 -74 40 -76 37 -76 35 -81 31 -80 26 -82 28 -84 30 -90 29 -97 27 -97 22 -94 18 -90 21 -87 21 -88 16 -83 15 -83 10 -77 8 -80 7 -85 10 -91 14 -97 16 -105 20 -107 24 -112 30 -114 31 -110 24 -112 26 -115 31 -118 34 -124 40 -124 48 -130 54 -140 60 -150 60 -158 56 -163 55 -157 59 -165 62',
  '-125 72 -105 73 -95 75 -80 74 -75 78 -62 82 -90 82 -115 77', '-82 73 -70 70 -62 66 -66 62 -75 65 -85 70', '-55 82 -30 83 -20 80 -20 73 -30 68 -42 60 -50 62 -54 68 -58 75 -68 77',
  '-77 8 -72 12 -62 10 -52 5 -50 0 -44 -2 -35 -6 -38 -13 -40 -20 -48 -26 -54 -34 -58 -38 -65 -42 -68 -50 -66 -55 -73 -52 -75 -46 -73 -38 -71 -30 -70 -18 -76 -14 -81 -6 -80 1',
  '-6 35 10 37 11 33 20 31 32 31 35 27 38 19 43 12 51 12 48 5 41 -2 40 -11 35 -20 35 -24 31 -30 26 -34 18 -34 15 -27 12 -17 13 -9 9 0 9 4 4 6 -5 5 -9 5 -13 9 -17 14 -16 21 -13 27 -9 32',
  '-9 37 -9 43 -2 43 -1 46 -5 48 2 51 8 54 9 57 11 54 20 55 22 59 29 60 22 61 21 64 25 65 18 63 17 61 19 60 16 56 12 56 10 59 5 59 5 62 14 67 25 71 40 67 35 64 45 67 60 69 70 73 80 73 100 78 113 74 140 73 160 70 180 69 178 63 163 60 162 55 157 51 156 57 162 62 150 59 140 54 141 48 132 43 129 41 129 36 126 35 125 39 121 39 118 38 122 37 120 34 122 31 120 27 114 22 108 21 106 19 109 13 105 9 100 13 102 6 104 1 101 3 98 9 97 16 94 17 90 22 87 21 80 15 80 10 77 8 73 17 72 21 67 24 57 26 56 27 50 30 48 30 51 25 56 25 59 22 55 17 45 13 42 17 35 28 35 32 36 36 27 37 26 40 30 41 41 41 37 45 33 46 28 44 26 40.5 23 37 20 40 19 42 13 45 18 40 16 38 12 42 8 44 3 43 0 40 -2 37 -6 36',
  '-5 50 1 51 2 53 -2 56 -2 58 -5 58 -6 56 -3 54 -5 52', '-10 52 -6 52 -6 55 -8 55 -10 54', '-24 65 -18 66 -14 65 -19 63', '130 31 132 34 136 34 140 35 142 39 141 41 145 43 142 45 140 42 139 38 133 35 130 33',
  '44 -25 47 -25 50 -16 49 -12 44 -17', '109 1 117 7 119 5 116 -4 110 -3', '95 5 104 -2 106 -6 100 -1', '105 -7 114 -7 114 -9 106 -8', '120 1 125 1 121 -2 123 -5 120 -5', '131 -1 141 -3 147 -6 150 -10 142 -9 138 -8 132 -4',
  '120 18 122 18 124 13 126 7 122 7 120 14', '80 9 82 7 80 6', '114 -22 122 -18 129 -15 132 -11 136 -12 136 -16 141 -17 142 -11 146 -19 153 -26 153 -32 150 -38 144 -38 138 -35 131 -32 124 -33 115 -34 114 -28', '145 -41 148 -41 147 -43',
  '173 -35 178 -38 175 -41', '173 -41 171 -46 167 -46', '-85 22 -80 23 -74 20 -78 20', '-74 19.8 -68.5 19 -69 18 -74 18', '-67.3 18.6 -65.5 18.5 -66 17.8', '-78.4 18.6 -76.2 18 -77.5 17.7',
]
/** Where it's dry, as [longitude, latitude, how far each way]. */
const DRY = [[8, 23, 34, 11], [45, 24, 14, 11], [62, 33, 14, 9], [92, 42, 26, 9], [134, -25, 15, 9], [-111, 35, 9, 10], [20, -24, 9, 7], [-69, -24, 5, 12], [-67, -44, 5, 8]] as const

/** The earth laid flat, four bytes a point: its color, and how much of the sun it throws back. */
let earth: Promise<Uint8ClampedArray> | null = null
/** Gets the earth ready. It's painted a band at a time, each in a turn of its own, so it never holds the page up. */
export function readyEarth(): Promise<Uint8ClampedArray> { return earth ??= paintEarth() }
const turn = (): Promise<void> => new Promise((done) => setTimeout(done))

async function paintEarth(): Promise<Uint8ClampedArray> {
  await turn()
  const canvas = document.createElement('canvas')
  canvas.width = WIDE
  canvas.height = TALL
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  g.filter = 'blur(1.6px)'
  for (const coast of LAND) {
    const at = coast.split(' ').map(Number)
    g.beginPath()
    for (let i = 0; i < at.length; i += 2) g.lineTo((at[i] + 180) * WIDE / 360, (90 - at[i + 1]) * TALL / 180)
    g.fill()
  }
  const flat = g.getImageData(0, 0, WIDE, TALL).data, all = new Uint8ClampedArray(4 * WIDE * TALL)
  const size = 256, lumps = clouds(size, 8, 5)
  await turn()
  const wisps = clouds(size, 5, 6)
  const from = (field: Float32Array, x: number, y: number): number => {
    const left = Math.floor(x), up = Math.floor(y), e = x - left, f = y - up, a = (up & 255) * size, b = ((up + 1) & 255) * size, c = left & 255, d = (left + 1) & 255
    return (field[a + c] * (1 - e) + field[a + d] * e) * (1 - f) + (field[b + c] * (1 - e) + field[b + d] * e) * f
  }
  for (let y = 0; y < TALL; y++) {
    if (y % 60 === 0) await turn()
    const lat = 90 - (y + 0.5) * 180 / TALL, off = Math.abs(lat)
    for (let x = 0; x < WIDE; x++) {
      const i = 4 * (y * WIDE + x), lon = (x + 0.5) * 360 / WIDE - 180, rough = from(lumps, x * 1024 / WIDE, y * 1.42), fine = from(lumps, x * 2560 / WIDE, y * 3.5)
      const solid = lat < -70 - 6 * (rough - 0.5) ? 1 : ease(0.42, 0.58, flat[i + 3] / 255 + 0.75 * (rough - 0.5))
      let dry = 0
      for (const [across, up, wide, tall] of DRY) dry += Math.exp(-(((lon - across) / wide) ** 2) - ((lat - up) / tall) ** 2)
      dry = Math.min(Math.max(1.25 * dry + 0.9 * (rough - 0.5), 0), 1)
      const cold = ease(48, 68, off + 14 * (rough - 0.5)), ice = Math.max(ease(74, 80, off + 10 * (fine - 0.5)), lon > -60 && lon < -18 && lat > 60 && lat < 84 ? 0.95 : 0, lat < -66 ? 1 : 0), shade = 0.72 + 0.56 * fine
      const land = [[38, 74, 34], [176, 142, 92], [96, 92, 70], [232, 240, 246]], sea = ease(0, 0.42, flat[i + 3] / 255 + 0.25 * (rough - 0.3))
      // None by the poles, where they'd be drawn together into a star.
      const cloud = 0.88 * (1 - ease(54, 70, off)) * ease(0.5, 0.74, from(wisps, x * 1024 / WIDE + 60 * rough, y * 2.1 + 34 * fine) + 0.05 * Math.cos(6 * lat * Math.PI / 180))
      for (let c = 0; c < 3; c++) {
        let color = land[0][c] + (land[1][c] - land[0][c]) * dry
        color = (color + (land[2][c] - color) * cold) * shade
        color += (land[3][c] - color) * ice
        const water = [[7, 26, 62], [20, 84, 116]][0][c] + ([20, 84, 116][c] - [7, 26, 62][c]) * sea
        color = water + (color - water) * solid
        all[i + c] = color + ([244, 247, 251][c] - color) * cloud
      }
      all[i + 3] = 255 * (1 - solid) * (1 - cloud)
    }
  }
  return all
}

/** How far over to us its north leans, in degrees: enough for all he sings of. */
const LEAN = 24
/** Points across the ball as it's drawn. */
const ACROSS = 400
/** For each point of the ball, its row in the earth laid flat, how far round it is from the middle, and the light on it. */
interface Ball { at: Uint32Array; row: Uint32Array; round: Float32Array; light: Float32Array; shine: Float32Array; rim: Float32Array; edge: Float32Array }
let ball: Ball | null = null
function ballOf(): Ball {
  if (ball) return ball
  const at: number[] = [], row: number[] = [], round: number[] = [], light: number[] = [], shine: number[] = [], rim: number[] = [], edge: number[] = []
  const r = ACROSS / 2 - 1, lean = LEAN * Math.PI / 180
  for (let y = 0; y < ACROSS; y++) for (let x = 0; x < ACROSS; x++) {
    const u = (x + 0.5 - ACROSS / 2) / r, v = -(y + 0.5 - ACROSS / 2) / r, far = Math.hypot(u, v)
    if (far > 1 + 1 / r) continue
    const z = Math.sqrt(Math.max(1 - u * u - v * v, 0)), up = v * Math.cos(lean) + z * Math.sin(lean), out = z * Math.cos(lean) - v * Math.sin(lean)
    at.push(4 * (y * ACROSS + x))
    row.push(Math.min(Math.floor((0.5 - Math.asin(Math.min(Math.max(up, -1), 1)) / Math.PI) * TALL), TALL - 1))
    round.push(Math.atan2(u, out) / (2 * Math.PI) * WIDE)
    // The sun is up to the left, and behind us.
    const sun = -0.5 * u + 0.42 * v + 0.76 * z
    light.push(0.05 + 1.12 * ease(-0.12, 0.95, sun))
    shine.push(Math.max(-0.27 * u + 0.23 * v + 0.94 * z, 0) ** 60 * 0.75)
    rim.push((1 - z) ** 2.6 * ease(-0.35, 0.6, sun))
    edge.push(Math.min(Math.max((1 - far) * r + 0.5, 0), 1))
  }
  return ball = { at: Uint32Array.from(at), row: Uint32Array.from(row), round: Float32Array.from(round), light: Float32Array.from(light), shine: Float32Array.from(shine), rim: Float32Array.from(rim), edge: Float32Array.from(edge) }
}

/** Where a place lies on the ball once it has turned there: how far over its middle, in parts of the ball's half. */
export const heightOn = (lat: number): number => Math.sin((lat - LEAN) * Math.PI / 180)

/** The ball drawn in `canvas`, turned to `lon`, and from then on to wherever it's told. */
export class Globe {
  private readonly pen: CanvasRenderingContext2D
  private readonly image: ImageData
  private asked = 0
  constructor(readonly canvas: HTMLCanvasElement, public lon: number) {
    canvas.width = canvas.height = ACROSS
    this.pen = canvas.getContext('2d')!
    this.image = this.pen.createImageData(ACROSS, ACROSS)
  }

  /** Turns to `lon` in `ms`, `wait` ms from now, the shorter way round; at once for 0. */
  turn(lon: number, ms: number, wait = 0): void {
    const asked = ++this.asked
    void readyEarth().then((flat) => {
      const begins = performance.now() + wait
      let from: number | null = null, way = 0
      const step = (): void => {
        if (asked !== this.asked || (from != null && !this.canvas.isConnected)) return
        const t = ms ? Math.min(Math.max((performance.now() - begins) / ms, 0), 1) : 1
        if (from == null) { from = this.lon; way = ((lon - from + 540) % 360 + 360) % 360 - 180 } else if (t === 0) { requestAnimationFrame(step); return }
        this.draw(flat, from + way * (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2))
        if (t < 1) requestAnimationFrame(step)
      }
      step()
    })
  }

  private draw(flat: Uint8ClampedArray, lon: number): void {
    this.lon = lon
    const { at, row, round, light, shine, rim, edge } = ballOf(), { data } = this.image, turned = (lon + 180) / 360 * WIDE + 2 * WIDE
    for (let i = 0; i < at.length; i++) {
      const x = turned + round[i], left = Math.floor(x), e = x - left, line = row[i] * WIDE, a = 4 * (line + left % WIDE), b = 4 * (line + (left + 1) % WIDE), n = at[i], sun = light[i], sky = rim[i]
      const glint = shine[i] * (flat[a + 3] + (flat[b + 3] - flat[a + 3]) * e)
      data[n] = (flat[a] + (flat[b] - flat[a]) * e) * sun + glint + 70 * sky
      data[n + 1] = (flat[a + 1] + (flat[b + 1] - flat[a + 1]) * e) * sun + glint + 140 * sky
      data[n + 2] = (flat[a + 2] + (flat[b + 2] - flat[a + 2]) * e) * sun + 0.92 * glint + 235 * sky
      data[n + 3] = 255 * edge[i]
    }
    this.pen.putImageData(this.image, 0, 0)
  }
}
