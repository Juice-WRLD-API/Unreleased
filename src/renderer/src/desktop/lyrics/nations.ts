// The countries he names, and their languages: each has its flag for its letters' cloth, where on the globe it lies, its money,
// and what it's called there.
import type { Cloth } from './brands'

type Pen = CanvasRenderingContext2D
/** Where a country is, as [latitude, longitude], and the sign of its money. */
export interface Nation { at: readonly [number, number]; sign: string }

/** Bands of `colors` across the letters, or down them from the word's one end to the other. */
const bands = (colors: readonly string[], down = false) => (g: Pen, s: number, line: number, w: number, h: number): void => {
  const top = line - 0.72 * s, each = (down ? w - 0.5 * s : 0.76 * s) / colors.length
  colors.forEach((color, i) => {
    g.fillStyle = color
    if (down) g.fillRect(i ? 0.25 * s + i * each : 0, 0, w, h)
    else g.fillRect(0, i ? top + i * each : 0, w, h)
  })
}
const star = (g: Pen, x: number, y: number, r: number, color: string): void => {
  g.fillStyle = color
  g.beginPath()
  for (let i = 0; i < 10; i++) { const a = Math.PI * (i / 5 - 0.5), far = i % 2 ? 0.42 * r : r; g.lineTo(x + far * Math.cos(a), y + far * Math.sin(a)) }
  g.fill()
}
const flag = (lat: number, lon: number, sign: string, edge: readonly [string, string], ink: string, weave: Cloth['weave']): Cloth => ({ nation: { at: [lat, lon], sign }, edge, ink, weave })
const stripes = (g: Pen, s: number, line: number, w: number, h: number): void => bands(['#c8202f', '#fbfbfb', '#c8202f', '#fbfbfb', '#c8202f', '#fbfbfb', '#c8202f'])(g, s, line, w, h)
const DARK = '#10131a', PALE = '#f4f6fa'

export const FLAGS = {
  usa: flag(38, -97, '$', ['#0d1430', PALE], '#ff7a82', (g, s, line, w, h) => {
    stripes(g, s, line, w, h)
    const wide = 0.25 * s + 0.36 * (w - 0.5 * s)
    g.fillStyle = '#20306f'
    g.fillRect(0, 0, wide, line - 0.28 * s)
    for (let row = 0, y = line - 0.68 * s; y < line - 0.3 * s; y += 0.105 * s, row++) for (let x = 0.3 * s + (row % 2) * 0.07 * s; x < wide - 0.03 * s; x += 0.14 * s) star(g, x, y, 0.036 * s, '#ffffff')
  }),
  britain: flag(53, -2, '£', ['#0a1130', PALE], '#8fa6ff', (g, s, line, w, h) => {
    const top = line - 0.72 * s, tall = 0.76 * s, middle = top + tall / 2, across = w / 2
    g.fillStyle = '#1d2f80'
    g.fillRect(0, 0, w, h)
    const cross = (color: string, wide: number, slanted: number): void => {
      g.strokeStyle = color
      g.lineWidth = slanted
      g.beginPath(); g.moveTo(0.2 * s, top); g.lineTo(w - 0.2 * s, top + tall); g.moveTo(0.2 * s, top + tall); g.lineTo(w - 0.2 * s, top); g.stroke()
      g.fillStyle = color
      g.fillRect(0, middle - wide / 2, w, wide)
      g.fillRect(across - 0.8 * wide, 0, 1.6 * wide, h)
    }
    cross('#ffffff', 0.27 * s, 0.17 * s)
    cross('#cf1b34', 0.15 * s, 0.06 * s)
  }),
  spain: flag(40, -4, '€', ['#3a0508', '#ffe9a6'], '#ffce3a', bands(['#c4161c', '#ffc61a', '#ffc61a', '#c4161c'])),
  china: flag(35, 104, '¥', ['#3a0305', '#ffd2c2'], '#ff6a5c', (g, s, line, w, h) => {
    bands(['#de2a1c'])(g, s, line, w, h)
    for (let x = 0.42 * s, i = 0; x < w; x += 0.36 * s, i++) star(g, x, line - (i % 2 ? 0.2 : 0.46) * s, (i ? 0.075 : 0.13) * s, '#ffde2e')
  }),
  russia: flag(60, 90, '₽', ['#0c1230', '#ffffff'], '#a9b9ff', bands(['#fbfbfd', '#1f45b0', '#d2232c'])),
  france: flag(47, 2, '€', ['#0a1130', '#ffffff'], '#a9b9ff', bands(['#22409c', '#fbfbfd', '#e4323f'], true)),
  italy: flag(43, 12, '€', ['#06200f', '#ffffff'], '#7fe0a0', bands(['#128a46', '#fbfbfd', '#d02b36'], true)),
  germany: flag(51, 10, '€', [DARK, '#ffe9a6'], '#ffce3a', bands(['#17171a', '#d8201c', '#ffcb1f'])),
  mexico: flag(23, -102, '$', ['#04200f', '#ffffff'], '#6fd79a', bands(['#0c6b47', '#fbfbfd', '#ce1a30'], true)),
  japan: flag(36, 138, '¥', ['#4a0a14', '#ffffff'], '#ff9aa6', (g, s, line, w, h) => {
    bands(['#fbfbfd'])(g, s, line, w, h)
    g.fillStyle = '#c4122f'
    g.beginPath()
    g.arc(w / 2, line - 0.33 * s, 0.4 * s, 0, 2 * Math.PI)
    g.fill()
  }),
  jamaica: flag(18, -77, '$', [DARK, '#ffe680'], '#ffd83a', (g, s, line, w, h) => {
    bands(['#0f9a47', '#111413', '#0f9a47'])(g, s, line, w, h)
    g.strokeStyle = '#ffd21f'
    g.lineWidth = 0.13 * s
    g.beginPath(); g.moveTo(0.2 * s, line - 0.72 * s); g.lineTo(w - 0.2 * s, line); g.moveTo(0.2 * s, line); g.lineTo(w - 0.2 * s, line - 0.72 * s); g.stroke()
  }),
  brazil: flag(-10, -52, 'R$', ['#04240f', '#fff2a0'], '#7fe07f', (g, s, line, w, h) => {
    const middle = line - 0.34 * s
    bands(['#129a48'])(g, s, line, w, h)
    g.fillStyle = '#ffdc1e'
    g.beginPath(); g.moveTo(0.3 * s, middle); g.lineTo(w / 2, middle - 0.36 * s); g.lineTo(w - 0.3 * s, middle); g.lineTo(w / 2, middle + 0.36 * s); g.fill()
    g.fillStyle = '#1c2f80'
    g.beginPath(); g.arc(w / 2, middle, 0.21 * s, 0, 2 * Math.PI); g.fill()
  }),
  haiti: flag(19, -72.5, 'G', ['#0a1030', '#ffffff'], '#93a4ff', bands(['#1b36a4', '#d51f3b'])),
  colombia: flag(4, -73, '$', ['#2a1c00', '#fff2b0'], '#ffd83a', bands(['#ffd01f', '#ffd01f', '#1c3f96', '#cf1a30'])),
  greece: flag(39, 22, '€', ['#071a3c', '#ffffff'], '#8fc0ff', bands(['#1c63b7', '#fbfbfd', '#1c63b7', '#fbfbfd', '#1c63b7', '#fbfbfd', '#1c63b7'])),
  canada: flag(56, -100, '$', ['#4a060c', '#ffffff'], '#ff8088', bands(['#dc1c28', '#fbfbfd', '#fbfbfd', '#dc1c28'], true)),
  cuba: flag(22, -79, '$', ['#0a1030', '#ffffff'], '#93a4ff', bands(['#1c3f9c', '#fbfbfd', '#1c3f9c', '#fbfbfd', '#1c3f9c'])),
  puertorico: flag(18, -66, '$', ['#0a1030', '#ffffff'], '#ff8a90', (g, s, line, w, h) => {
    bands(['#e01f30', '#fbfbfd', '#e01f30', '#fbfbfd', '#e01f30'])(g, s, line, w, h)
    g.fillStyle = '#1c4fae'
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0.2 * s, line - 0.76 * s); g.lineTo(0.95 * s, line - 0.34 * s); g.lineTo(0.2 * s, line + 0.06 * s); g.lineTo(0, h); g.fill()
    star(g, 0.46 * s, line - 0.33 * s, 0.13 * s, '#ffffff')
  }),
  europe: flag(50, 12, '€', ['#040c34', '#ffe58a'], '#ffd83a', (g, s, line, w, h) => {
    bands(['#14389c'])(g, s, line, w, h)
    for (let x = 0.32 * s, i = 0; x < w - 0.2 * s; x += 0.2 * s, i++) star(g, x, line - (i % 2 ? 0.2 : 0.44) * s, 0.07 * s, '#ffd21f')
  }),
  australia: flag(-25, 134, '$', ['#040c34', '#ffffff'], '#93a4ff', (g, s, line, w, h) => {
    bands(['#142a80'])(g, s, line, w, h)
    for (let x = 0.36 * s, i = 0; x < w - 0.2 * s; x += 0.34 * s, i++) star(g, x, line - (i % 2 ? 0.18 : 0.44) * s, 0.085 * s, '#ffffff')
  }),
} satisfies Record<string, Cloth>

export const NATIONS: Record<keyof typeof FLAGS, string> = {
  usa: 'american americans america usa', britain: 'english british london england', spain: 'spanish spain barcelona', china: 'chinese china', russia: 'russian russians russia moscow', france: 'french france paris',
  italy: 'italian italians italy italia', germany: 'german germans germany', mexico: 'mexican mexicans mexico', japan: 'japanese japan tokyo', jamaica: 'jamaican jamaicans jamaica', brazil: 'brazilian brazilians brazil',
  haiti: 'haitian haitians haiti', colombia: 'colombian colombians colombia', greece: 'greek greece', canada: 'canadian canadians canada', cuba: 'cuba', puertorico: 'puerto rican ricans', europe: 'european europeans europe', australia: 'australian australia',
}

/** What a country or its language is called there, where that's another word. */
const THERE: Partial<Record<string, string>> = {
  spanish: 'Español', spain: 'España', chinese: '中文', china: '中国', russian: 'Русский', russians: 'Русские', russia: 'Россия', moscow: 'Москва', french: 'Français', italian: 'Italiano', italians: 'Italiani', italy: 'Italia', german: 'Deutsch', germans: 'Deutsche',
  germany: 'Deutschland', mexican: 'Mexicano', mexicans: 'Mexicanos', mexico: 'México', japanese: '日本語', japan: '日本', tokyo: '東京', brazilian: 'Brasileiro', brazil: 'Brasil', haitian: 'Ayisyen', haiti: 'Ayiti', colombian: 'Colombiano', greek: 'Ελληνικά', greece: 'Ελλάδα',
}
export const calledThere = (word: string): string | undefined => THERE[word.toLowerCase().replace(/[^\p{L}]+/gu, '')]

/** Whether the word at `i` of a line (bare, in small letters) is of something else than the country it names: a kiss, a cigar's link, a
 *  show, fine china; how someone looks; or a roulette, which is no toy. */
export function isElsewhere(words: readonly string[], i: number): boolean {
  return words.includes('roulette') || /^(?:kiss\w*|fr(?:y|ies)|toast|montana|idol|sniper|cream|dad|psycho|express|link|cigar|white|vanilla|tips?|style)$/.test(words[i + 1] ?? '')
    || /^(?:fine|african|native|look|looks|lookin|looking|eyes)$/.test(words[i - 1] ?? '') || words[i] === 'puerto' && !/^ric/.test(words[i + 1] ?? '')
}
