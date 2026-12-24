// Uneven light and cloud, for the backdrops that should look like a photograph and not like a drawing (the night, the sea):
// worked out point by point on small sheets, which the browser smooths as it draws them up to size.

/** Soft noise `size` points square that goes on across its edges, from 0 to 1: lumps, `cells` of them across, with finer ones on them. */
export function clouds(size: number, cells: number, octaves = 5): Float32Array {
  const field = new Float32Array(size * size)
  let share = 1, all = 0
  for (let o = 0; o < octaves; o++, cells *= 2, share *= 0.5) {
    all += share
    const knots = Float32Array.from({ length: cells * cells }, () => Math.random()), step = cells / size
    for (let y = 0; y < size; y++) {
      const v = y * step, top = Math.floor(v), f = v - top, fy = f * f * (3 - 2 * f), row = top * cells, next = ((top + 1) % cells) * cells
      for (let x = 0; x < size; x++) {
        const u = x * step, left = Math.floor(u), e = u - left, fx = e * e * (3 - 2 * e), right = (left + 1) % cells
        const over = knots[row + left] + (knots[row + right] - knots[row + left]) * fx, under = knots[next + left] + (knots[next + right] - knots[next + left]) * fx
        field[y * size + x] += share * (over + (under - over) * fy)
      }
    }
  }
  for (let i = 0; i < field.length; i++) field[i] /= all
  return field
}

/** 0 up to `from`, 1 past `to`, and eased between them. */
export function ease(from: number, to: number, at: number): number {
  const t = Math.min(Math.max((at - from) / (to - from), 0), 1)
  return t * t * (3 - 2 * t)
}

/** A canvas `wide` by `tall` points, each given its color by `point`: red, green and blue to 255, and how much of it from 0 to 1. */
export function painted(wide: number, tall: number, point: (put: (r: number, g: number, b: number, a: number) => void, x: number, y: number) => void): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = wide = Math.max(1, Math.round(wide))
  canvas.height = tall = Math.max(1, Math.round(tall))
  const g = canvas.getContext('2d', { willReadFrequently: true })!, image = g.getImageData(0, 0, wide, tall), { data } = image
  let i = 0
  const put = (r: number, g: number, b: number, a: number): void => { data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a * 255 }
  for (let y = 0; y < tall; y++) for (let x = 0; x < wide; x++, i += 4) point(put, x, y)
  g.putImageData(image, 0, 0)
  return canvas
}

/** The pictures made so far, by name: each is painted once and made a picture of off the page's thread, or a scene would
 *  hold the page up as it comes. */
const pictures = new Map<string, Promise<string>>()

/** What `paint` paints, as a CSS image. */
export function pictureOf(name: string, paint: () => HTMLCanvasElement): Promise<string> {
  let picture = pictures.get(name)
  // In a turn of its own, so a scene of several never holds the page up for all of them at once.
  if (!picture) pictures.set(name, picture = new Promise((done) => setTimeout(() => paint().toBlob((blob) => done(blob ? `url("${URL.createObjectURL(blob)}")` : 'none')))))
  return picture
}

/** A layer of `el`'s covered in the picture `name`d, `wide` by `tall` px and over again. */
export function tiled(el: HTMLElement, name: string, wide: number, tall: number, paint: () => HTMLCanvasElement): void {
  el.style.backgroundSize = `${wide}px ${tall}px`
  void pictureOf(name, paint).then((picture) => { el.style.backgroundImage = picture })
}

/** The grain of a photograph taken in little light, over a whole scene. It also keeps a slow fade from showing in steps. */
export function grain(strength: number): HTMLDivElement {
  const el = document.createElement('div')
  Object.assign(el.style, { position: 'absolute', inset: '0', opacity: String(strength) })
  tiled(el, 'grain', 192, 192, () => painted(192, 192, (put) => {
    const light = Math.random() < 0.5 ? 0 : 255
    put(light, light, light, (light ? 0.5 : 1) * Math.random() ** 2)
  }))
  return el
}
