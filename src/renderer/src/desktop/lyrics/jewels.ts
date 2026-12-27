// The stones jewelry is made of in the fisheye lyric style (wordblock.ts): a word cut from one diamond, facet by facet
// ('cut'), or gold set all over with small round ones ('pave'). A diamond is as dark as it's bright, side by side, and
// throws a little color; what makes it sparkle is which of its facets have the light just then, so those are drawn apart,
// in sheets that take turns (WordBlock.perform).

export type Setting = 'cut' | 'pave'

/** How many sheets of lit facets there are to take turns. */
export const SHEETS = 2

type Pen = CanvasRenderingContext2D

/** How many facets, or stones, go across before they come round again, and how wide each is, in ems. */
const ACROSS: Record<Setting, number> = { cut: 14, pave: 14 }
const WIDE: Record<Setting, number> = { cut: 0.12, pave: 0.108 }
/** How wide a sheet is before it repeats, in whole pixels, for type of `size`. */
export const roundOf = (setting: Setting, size: number): number => Math.round(ACROSS[setting] * WIDE[setting] * size)

/** From the light side of a diamond to its dark one. Mostly light, or its word couldn't be read. */
const TONES = ['#ffffff', '#eaf6ff', '#ffffff', '#cfe8fa', '#a9d0ec', '#ffffff', '#7fb0d8', '#ffffff', '#4c7fae', '#dcf0fd', '#264b72', '#8fbfe2']
/** The light it breaks up. */
const FIRE = ['#ffd0ec', '#b9fff2', '#fff2b3', '#cbbcff', '#a9dcff', '#ffcfae']

/** The same number between 0 and 1 for the same place, always. */
const at = (a: number, b: number, c = 0): number => { const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return v - Math.floor(v) }

/** Whether the facet or stone with this `chance` has the light on the sheet `n`. */
const isLit = (chance: number, n: number): boolean => chance >= n * 0.2 && chance < n * 0.2 + 0.2

/** One diamond's facets over a sheet `w` by `h`, or only those with the light on the sheet `lit`. They stand from `line`
 *  up and down, so it's the same facets either way. */
function facets(g: Pen, size: number, line: number, w: number, h: number, lit?: number): void {
  const many = ACROSS.cut, wide = roundOf('cut', size) / many, tall = 0.9 * wide
  const corner = (col: number, row: number): [number, number] => {
    const c = ((col % many) + many) % many
    return [(col + (row % 2 ? 0.5 : 0) + 0.5 * (at(c, row, 1) - 0.5)) * wide, line + (row + 0.5 * (at(c, row, 2) - 0.5)) * tall]
  }
  g.lineJoin = 'round'
  for (let row = -Math.ceil(line / tall) - 1; row * tall + line < h + tall; row++) {
    for (let col = -2; col * wide < w + wide; col++) {
      const c = ((col % many) + many) % many, odd = row % 2 !== 0
      const [a, b, d, e] = [corner(col, row), corner(col + 1, row), corner(col, row + 1), corner(col + 1, row + 1)]
      for (const [half, three] of (odd ? [[a, b, e], [a, e, d]] : [[a, b, d], [b, e, d]]).entries()) {
        const chance = at(c, row, 3 + half)
        if (lit != null && !isLit(chance, lit)) continue
        const colored = at(c, row, 7 + half), fire = FIRE[Math.floor(colored * 997) % FIRE.length]
        g.beginPath()
        for (const [x, y] of three) g.lineTo(x, y)
        g.closePath()
        g.fillStyle = lit != null ? (colored < 0.3 ? fire : '#ffffff') : colored < 0.16 ? fire : TONES[Math.floor(at(c, row, 5 + half) * TONES.length)]
        g.fill()
        // The edge between two facets catches the light too.
        g.lineWidth = 0.006 * size
        g.strokeStyle = 'rgba(255, 255, 255, 0.75)'
        g.stroke()
      }
    }
  }
}

/** Round stones set close together in gold, over a sheet `w` by `h`, or only those with the light on the sheet `lit`. */
function stones(g: Pen, size: number, line: number, w: number, h: number, lit?: number): void {
  const many = ACROSS.pave, wide = roundOf('pave', size) / many, tall = 0.87 * wide, r = 0.47 * wide
  for (let row = -Math.ceil(line / tall) - 1; row * tall + line < h + tall; row++) {
    for (let col = -1; col * wide < w + wide; col++) {
      const c = ((col % many) + many) % many
      if (lit != null && !isLit(at(c, row, 3), lit)) continue
      stone(g, (col + (row % 2 ? 0.5 : 0)) * wide, line + (row - 0.5) * tall, r, at(c, row, 4), lit != null)
    }
  }
}

/** A round brilliant from above, its middle at (x, y): facets by turns light and dark round a bright table. `turn`, from
 *  0 to 1, tells one from another; `lit`, it has the light. */
export function stone(g: Pen, x: number, y: number, r: number, turn: number, lit = false): void {
  const round = (radius: number, color: string): void => { g.beginPath(); g.arc(x, y, radius, 0, 2 * Math.PI); g.fillStyle = color; g.fill() }
  if (lit) { round(r, turn < 0.35 ? FIRE[Math.floor(turn * 997) % FIRE.length] : '#ffffff'); round(0.6 * r, '#ffffff'); return }
  round(r, '#cfe6f7')
  for (let i = 0; i < 8; i++) {
    const from = (i + turn) * Math.PI / 4
    g.beginPath()
    g.moveTo(x, y)
    g.arc(x, y, r, from, from + Math.PI / 4)
    g.closePath()
    g.fillStyle = i === Math.floor(turn * 8) ? FIRE[Math.floor(turn * 997) % FIRE.length] : i % 2 ? '#ffffff' : ['#5f8db6', '#8db7d8', '#3f6a94'][(i >> 1) % 3]
    g.fill()
  }
  round(0.46 * r, '#f4fbff')
}

/** Covers a sheet with stones; `lit`, only those that have the light on that one, with nothing between them. */
export function jeweled(g: Pen, setting: Setting, size: number, line: number, w: number, h: number, lit?: number): void {
  if (setting === 'cut') facets(g, size, line, w, h, lit)
  else stones(g, size, line, w, h, lit)
}
