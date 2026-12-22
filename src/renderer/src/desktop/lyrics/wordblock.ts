// The lyrics set the way a lyric edit sets them: each phrase as a small stack of big type in the song's own colors,
// centered and bulging toward the viewer as through a fisheye lens, filled in word by word exactly as the words are
// sung - nothing ever shifting - and, when the next phrase begins, gone: where the song is loud it shatters, its words
// breaking into shards that fly off toward the viewer; elsewhere it may fall, dissolve, or draw back and hang faint in
// the distance behind the next one. Most words rise into place out of a blur; others are cut in by hand: a phrase's last word
// slams in and shakes the frame; some flip up like cards, open like blinds, pour in letter by letter, whip in from
// the side or fly back out of the lens; some come in the second color or as outlines, and a word that names a color
// is in that color. Some words act out what they say (wordActs.ts): a color pours in as liquid, fire burns, rain
// drips, "high" floats up. Adlibs drift up beside the stack, some nearer than it and some
// farther off. The whole block moves with the song too: the camera turns and
// creeps closer over each phrase, a kick pushes the lens out, and a word held long swells until it's let go. Where the
// song is loud the type is bigger, the bulge deeper and more words slam; where it's quiet, smaller, flatter and softer.
//
// The bulge is real 3D: each word is cut into narrow upright strips, and every strip is laid on a sphere and turned
// to face out from it - which is also what lets a word shatter, flip, or open like blinds. Points are kept from the
// block's middle, y up, and turned into the page's y-down only at the transform.
import { BeatFollower, hsbToRgb, type AlbumColors, type Meter } from '../light/engine'
import { colorNamedBy } from '../../lib/lyricColors'
import { faceCSS, STANDARD_FACE } from './looks'
import { cssColor, matchedSize, measure, metricsOf, rgbOf, type RGB } from './type'
import { InterludeMark } from './interlude'
import { AHEAD, clockTime, type LyricRenderer, type StageClock, type StageCue, type StageLook, type StageSong } from './scene'
import { adlibPieces, type TimedLyrics, type TimedWord } from './timing'
import { actOf, liquidColorOf, type Act } from './wordActs'

const MOST = 4          // rows in one block at most; a longer phrase runs on into another
const SLACK = 1.5       // a step back this small is the clock being corrected, not a jump
const NEAR = 1.15       // how close the camera stands (lyrics.css's scale on .wb-block)
const SLAM = 0.2        // how long a slammed word takes to land, and the least it may
const SLAM_LEAST = 0.12
const HELD = 0.8        // a word sung at least this long is a held note
const BEAT_EVERY = 33   // how often, in ms, the music is listened to for a kick
/** How far (dB) the song must be over its usual loudness to be loud, and under it to be quiet. */
const LOUD = 1
const QUIET = -3
const PAST = 0.2        // how much a block left in the distance still shows
const LANDS = 240       // near enough how long, in ms, a word takes to come in (a slam lands as it's sung)
const EARS = { sensitivity: 0.5, smoothness: 0.5 }

// ---- how each word comes in ----

const LITTLE = new Set(['a', 'an', 'the', 'to', 'of', 'in', 'on', 'at', 'and', 'or', 'but', 'i', 'im', "i'm", 'i’m', 'you', 'me',
  'my', 'it', 'is', 'be', 'we', 'so', 'for', 'with', 'that', 'this', 'just', 'like', 'oh', 'yeah', 'uh'])

type Entrance = 'rise' | 'slam' | 'pour' | 'whip' | 'flip' | 'blinds' | 'zoom'
interface WordStyle { entrance: Entrance; accent: boolean; outline: boolean }
const isLittle = (word: string): boolean => LITTLE.has(word.toLowerCase().replace(/^[\p{P}]+|[\p{P}]+$/gu, ''))

const MASK = (1n << 64n) - 1n

/** How a word comes in and how it's inked, as an editor would pick: the same word in the same place always gets the same. */
function pickStyle(word: string, index: number, count: number, position: number): WordStyle {
  let seed = 1469598103934665603n
  for (const byte of new TextEncoder().encode(`${position}:${word}`)) seed = ((seed ^ BigInt(byte)) * 1099511628211n) & MASK
  const next = (): number => { seed = (seed * 6364136223846793005n + 1442695040888963407n) & MASK; return Number((seed >> 33n) & 0xFFFFFFn) / 0xFFFFFF }
  const letters = [...word].filter((c) => /\p{L}/u.test(c)).length
  const little = isLittle(word)
  const last = index === count - 1 && count > 1
  if (last && !little) return { entrance: 'slam', accent: next() < 0.35, outline: false }
  if (little || letters < 3) return { entrance: next() < 0.3 ? 'flip' : 'rise', accent: false, outline: false }
  const roll = next()
  const entrance: Entrance = roll < 0.16 ? (letters >= 5 ? 'pour' : 'flip') : roll < 0.3 ? 'flip' : roll < 0.4 ? (letters >= 4 ? 'blinds' : 'rise')
    : roll < 0.5 ? 'whip' : roll < 0.6 ? 'zoom' : 'rise'
  const paint = next()
  return { entrance, accent: paint < 0.24, outline: paint > 0.9 && letters >= 4 }
}

/** How a word acting something out comes in, when it isn't the one slammed: liquid and what falls from above, what
 *  floats from below, and what spins on its edge. */
const ENTERS: Partial<Record<Act, Entrance>> = { liquid: 'pour', fall: 'pour', float: 'rise', spin: 'flip' }

/** How loud the song is beside its usual self, and what a block that comes in then is like: the size of its type, and
 *  the lens's radius (a smaller one bulges more). */
type Mood = 'loud' | 'even' | 'quiet'
const MOODS: Record<Mood, { size: number; curve: number }> = {
  loud: { size: 1.08, curve: 0.88 },
  even: { size: 1, curve: 1 },
  quiet: { size: 0.88, curve: 1.25 },
}
/** Among a loud block's plain words, how many slam in besides its last, and how hard beside that one. */
const MORE_SLAMS = 0.3
const LESSER = 0.6

/** How a block goes as the next one comes: `linger`, it stays in the distance behind it. `drift` is for a pause. */
type Exit = 'shatter' | 'fall' | 'dissolve' | 'linger' | 'drift'
/** The ways out with how often each is taken, by how loud the song is just then. */
const EXITS: Record<Mood, [Exit, number][]> = {
  loud: [['shatter', 0.7], ['linger', 0.3]],
  even: [['shatter', 0.4], ['linger', 0.3], ['fall', 0.15], ['dissolve', 0.15]],
  quiet: [['dissolve', 0.45], ['linger', 0.35], ['fall', 0.2]],
}

interface Palette { main: RGB; second: RGB }

/** The type's two colors from the song's artwork, each lifted until it reads over a dark picture; grey artwork gets
 *  warm white and the edit's golden yellow. */
function paletteOf(colors: AlbumColors | null): Palette {
  if (!colors) return { main: [0.97, 0.95, 0.9], second: [0.96, 0.8, 0.37] }
  const legible = (c: AlbumColors['primary'], extra = 0): RGB => {
    const rgb = hsbToRgb({ hue: c.hue, saturation: Math.min(c.saturation, 0.9), brightness: 1 })
    const light = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
    const whiten = Math.max(extra, light < 0.5 ? (0.5 - light) * 1.1 : 0)
    return rgb.map((v) => v + (1 - v) * whiten) as RGB
  }
  const apart = Math.abs(colors.primary.hue - colors.secondary.hue)
  return { main: legible(colors.primary), second: Math.min(apart, 1 - apart) > 0.08 ? legible(colors.secondary) : legible(colors.primary, 0.55) }
}

/** How a word's letters are filled: plainly in its ink or, for a word acting out what it says, as liquid of its ink,
 *  as fire, or as ice. */
type Look = 'plain' | 'liquid' | 'flame' | 'frost'
/** What moves inside such letters: the liquid's surface sloshing across, the fire's tongues running up, or a glint
 *  sweeping over the ice. `period`: how far one round of it goes; `tile`, the picture repeated; `under`, a CSS
 *  background that stays put behind it. */
interface Flow { kind: 'wave' | 'rise' | 'glint'; period: number; tile?: string; under?: string }

interface Art {
  picture: string; size: { width: number; height: number }; baseline: { x: number; y: number }
  /** How far down the box the letters begin, and where across their feet stand on the baseline (drops fall from them). */
  top?: number; feet?: number[]
  /** For a look with something moving inside: the letters alone, to show it through, and what moves. */
  mask?: string; flow?: Flow
}

/** A word as drawn: the commas, periods and quotes around it are left off (phrases still break on them first).
 *  A word that is only punctuation keeps it, and ! and ? stay. */
const shown = (text: string): string => text.replace(/^[\s,.;:…—–"“”‘()[\]-]+|[\s,.;:…—–"“”()[\]-]+$/g, '') || text

let penContext: CanvasRenderingContext2D | null = null

/** Words already drawn, the most recently used last. Encoding a word's picture is the slow part of a new line, and
 *  songs (and the style picker's made-up lines) keep coming back to the same words in the same face, size and color. */
const drawn = new Map<string, Art>()
const DRAWN_MOST = 300

function drawWord(text: string, key: string, size: number, inkColor: RGB, outline: boolean, look: Look = 'plain'): Art {
  const id = JSON.stringify([text, key, size, inkColor, outline, look, window.devicePixelRatio || 1])
  let art = drawn.get(id)
  if (art) drawn.delete(id)
  else art = paintWord(text, key, size, inkColor, outline, look)
  drawn.set(id, art)
  if (drawn.size > DRAWN_MOST) drawn.delete(drawn.keys().next().value!)
  return art
}

/** A word drawn once: its letters with a soft shadow under them. (The blur a word comes in from is the strips' own
 *  filter, in enter.) In a look of its own the letters are the glass the liquid fills, embers under the fire, or the
 *  ice itself, and the letters alone are drawn again to show what moves inside them through. */
function paintWord(text: string, key: string, size: number, inkColor: RGB, outline: boolean, look: Look): Art {
  const font = faceCSS(key, size)
  penContext ??= document.createElement('canvas').getContext('2d')!
  penContext.font = font
  penContext.letterSpacing = '0px'
  const m = penContext.measureText(text)
  const ascent = m.fontBoundingBoxAscent || size * 0.9, descent = m.fontBoundingBoxDescent || size * 0.25
  const margin = Math.ceil(0.3 * size)
  const box = { width: Math.ceil(m.width + 2 * margin), height: Math.ceil(ascent + descent + 2 * margin) }
  const scale = Math.min(window.devicePixelRatio || 1, 2)
  const line = margin + ascent, top = line - (m.actualBoundingBoxAscent || 0.7 * size)
  // Drawn on the CPU: the picture is read straight back out, and reading a GPU canvas waits for everything the GPU
  // has queued - with WRLD's visualizer running, a frame or two.
  const sheet = (): CanvasRenderingContext2D => {
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(box.width * scale)
    canvas.height = Math.ceil(box.height * scale)
    const g = canvas.getContext('2d', { willReadFrequently: true })!
    g.scale(scale, scale)
    g.font = font
    return g
  }
  const g = sheet()
  g.shadowColor = 'rgba(0, 0, 0, 0.4)'
  g.shadowBlur = 0.22 * size * scale
  g.shadowOffsetY = 0.03 * size * scale
  if (look !== 'plain') { g.fillStyle = glassOf(g, look, inkColor, top, line, size); g.fillText(text, margin, line) }
  else if (outline) { g.lineWidth = 0.045 * size; g.lineJoin = 'round'; g.strokeStyle = cssColor(inkColor); g.strokeText(text, margin, line) }
  else { g.fillStyle = cssColor(inkColor); g.fillText(text, margin, line) }
  if (look === 'liquid' || look === 'frost') {
    // The rim catching the light.
    g.shadowColor = 'transparent'
    g.lineWidth = 0.022 * size
    g.strokeStyle = look === 'frost' ? 'rgba(255, 255, 255, 0.6)' : cssColor(mix(inkColor, WHITE, 0.5), 0.75)
    g.strokeText(text, margin, line)
  }
  if (look === 'frost') {
    // Light caught in the ice's facets.
    g.save()
    g.globalCompositeOperation = 'source-atop'
    g.strokeStyle = 'rgba(255, 255, 255, 0.55)'
    g.lineWidth = 0.018 * size
    for (let i = 0; i < 3; i++) {
      const x = margin + m.width * (0.12 + 0.32 * i)
      g.beginPath()
      g.moveTo(x, top)
      g.lineTo(x + 0.35 * size, line)
      g.stroke()
    }
    g.restore()
  }
  const art: Art = { picture: g.canvas.toDataURL(), size: box, baseline: { x: margin, y: margin + descent }, top }
  const feet = (sheet: CanvasRenderingContext2D): number[] => feetOf(sheet, line - 0.04 * size, scale, size)
  if (look === 'plain') return { ...art, feet: feet(g) }
  // The glass is see-through: the letters alone say where they stand.
  const letters = sheet()
  letters.fillStyle = '#fff'
  letters.fillText(text, margin, line)
  return { ...art, feet: feet(letters), mask: letters.canvas.toDataURL(), flow: flowOf(look, inkColor, size, box.height, line) }
}

/** `a` turned `amount` of the way to `b`. */
const mix = (a: RGB, b: RGB, amount: number): RGB => a.map((v, i) => v + (b[i] - v) * amount) as RGB
const WHITE: RGB = [1, 1, 1], BLACK: RGB = [0, 0, 0]

/** What a look's letters are filled with: the empty glass the liquid fills, embers under the fire, or the ice. */
function glassOf(g: CanvasRenderingContext2D, look: Look, ink: RGB, top: number, line: number, size: number): string | CanvasGradient {
  if (look === 'liquid') return cssColor(mix(ink, BLACK, 0.55), 0.45)
  const fill = g.createLinearGradient(0, top, 0, line + 0.25 * size)
  const stops: [number, string][] = look === 'flame'
    ? [[0, '#3a0800'], [0.8, '#7a1800'], [1, '#5a1000']]
    : [[0, '#ffffff'], [0.45, '#d6f4ff'], [0.8, '#86cff2'], [1, '#5fb4e6']]
  for (const [at, color] of stops) fill.addColorStop(at, color)
  return fill
}

/** Where across the letters stand on the baseline: the middle of each run of ink along the row `y`. */
function feetOf(g: CanvasRenderingContext2D, y: number, scale: number, size: number): number[] {
  const { width } = g.canvas
  const row = g.getImageData(0, Math.round(y * scale), width, 1).data
  const feet: number[] = []
  let from = -1
  for (let x = 0; x <= width; x++) {
    const inked = x < width && row[4 * x + 3] >= 200
    if (inked && from < 0) from = x
    else if (!inked && from >= 0) { if (x - from >= 0.05 * size * scale) feet.push((from + x) / 2 / scale); from = -1 }
  }
  return feet
}

const tiles = new Map<string, string>()

/** A picture `width` by `height` drawn by `draw` once, and kept by `id`. */
function tile(id: unknown[], width: number, height: number, draw: (g: CanvasRenderingContext2D) => void): string {
  const key = JSON.stringify([...id, window.devicePixelRatio || 1])
  let picture = tiles.get(key)
  if (picture) return picture
  const scale = Math.min(window.devicePixelRatio || 1, 2)
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * scale)
  canvas.height = Math.ceil(height * scale)
  const g = canvas.getContext('2d')!
  g.scale(scale, scale)
  draw(g)
  picture = canvas.toDataURL()
  tiles.set(key, picture)
  if (tiles.size > 40) tiles.delete(tiles.keys().next().value!)
  return picture
}

/** What moves inside a look's letters (see Flow). */
function flowOf(look: Look, ink: RGB, size: number, height: number, line: number): Flow {
  if (look === 'frost') return { kind: 'glint', period: 0.9 * size }
  if (look === 'flame') {
    const side = Math.round(0.9 * size), top = line - 0.75 * size
    return { kind: 'rise', period: side, tile: tile(['fire', side], side, side, (g) => fireTongues(g, side)),
      under: `linear-gradient(180deg, #d4200c ${top}px, #ff6a00 ${top + 0.35 * size}px, #ffb52e ${line - 0.15 * size}px, #fff1b0 ${line + 0.1 * size}px)` }
  }
  const period = Math.round(1.3 * size)
  return { kind: 'wave', period, tile: tile(['liquid', ink, size, height, line], period, height, (g) => liquid(g, ink, size, period, height, line)) }
}

/** One length of liquid, to repeat across a word: its surface a little under the letters' tops, rippling and catching
 *  the light, lighter near the top and deeper below, with a few bubbles in it. */
function liquid(g: CanvasRenderingContext2D, ink: RGB, size: number, period: number, height: number, line: number): void {
  const surface = line - 0.42 * size, swell = 0.035 * size
  const level = (x: number): number => surface + swell * Math.sin(2 * Math.PI * x / period) + 0.4 * swell * Math.sin(4 * Math.PI * x / period + 1)
  const edge = (): void => {
    g.beginPath()
    for (let x = 0; x <= period; x++) { if (x) g.lineTo(x, level(x)); else g.moveTo(x, level(x)) }
  }
  edge()
  g.lineTo(period, height)
  g.lineTo(0, height)
  g.closePath()
  const body = g.createLinearGradient(0, surface - swell, 0, height)
  body.addColorStop(0, cssColor(mix(ink, WHITE, 0.45)))
  body.addColorStop(Math.min(Math.max((line - surface + swell) / (height - surface + swell), 0.05), 0.95), cssColor(ink))
  body.addColorStop(1, cssColor(mix(ink, BLACK, 0.45)))
  g.fillStyle = body
  g.fill()
  edge()
  g.strokeStyle = 'rgba(255, 255, 255, 0.8)'
  g.lineWidth = 0.022 * size
  g.stroke()
  g.save()
  g.translate(0, 0.1 * size)
  edge()
  g.strokeStyle = 'rgba(255, 255, 255, 0.16)'
  g.lineWidth = 0.06 * size
  g.stroke()
  g.restore()
  const random = seeded(period)
  for (let i = 0; i < 4; i++) {
    const r = (0.015 + 0.02 * random()) * size
    const x = r + random() * (period - 2 * r), y = surface + 0.16 * size + random() * Math.max(line - surface - 0.2 * size, 0)
    g.beginPath()
    g.arc(x, y, r, 0, 2 * Math.PI)
    g.fillStyle = 'rgba(255, 255, 255, 0.18)'
    g.fill()
    g.strokeStyle = 'rgba(255, 255, 255, 0.55)'
    g.lineWidth = 0.006 * size
    g.stroke()
  }
}

/** A square of fire to repeat over a word and run upward: bright tongues and dark gaps, wrapped at its edges so it tiles. */
function fireTongues(g: CanvasRenderingContext2D, side: number): void {
  const random = seeded(side * 7)
  for (let i = 0; i < 10; i++) {
    const x = random() * side, y = random() * side, wide = (0.06 + 0.08 * random()) * side, tall = (0.18 + 0.22 * random()) * side
    const bright = i % 3 !== 0
    for (const dx of [-side, 0, side]) for (const dy of [-side, 0, side]) {
      g.save()
      g.translate(x + dx, y + dy)
      g.scale(wide, tall)
      const glow = g.createRadialGradient(0, 0, 0, 0, 0, 1)
      glow.addColorStop(0, bright ? 'rgba(255, 248, 200, 0.75)' : 'rgba(90, 5, 0, 0.5)')
      glow.addColorStop(1, bright ? 'rgba(255, 200, 80, 0)' : 'rgba(90, 5, 0, 0)')
      g.fillStyle = glow
      g.beginPath()
      g.arc(0, 0, 1, 0, 2 * Math.PI)
      g.fill()
      g.restore()
    }
  }
}

// ---- a small repeatable random number source: the same seed, the same numbers ----
function seeded(seed: number): () => number {
  let state = (1469598103934665603n ^ BigInt.asUintN(64, BigInt(Math.trunc(seed)))) & MASK
  const next = (): number => { state = (state * 6364136223846793005n + 1442695040888963407n) & MASK; return Number((state >> 33n) & 0xFFFFFFn) / 0xFFFFFF }
  next()
  return next
}

interface Cue {
  text: string; start: number; end: number; page: number; row: number; rows: number; x: number; shrink: number; style: WordStyle; color?: string; held: number
  /** What the word acts out, and how its letters are filled for it. */
  act?: Act; look: Look
}
interface Point { x: number; y: number }
/** A strip of a word, with where it stands kept beside it. */
type Strip = HTMLDivElement & { _spot: Point; _word: Point; _seed: number; _final: string; _flow?: HTMLDivElement }
type Move = (el: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) => void

// ---- the block ----

export class WordBlock implements LyricRenderer {
  host: HTMLElement
  lens: HTMLDivElement
  blockEl: HTMLDivElement
  /** The adlibs nearer than the block, and those behind it. */
  adlibHost: HTMLDivElement
  adlibsBehind: HTMLDivElement
  /** The block left in the distance. */
  past: HTMLElement | null = null
  /** How loud the song is now, and usually, in dB; null until it's heard. */
  loudness: { now: number; usual: number } | null = null
  /** What the block now up is like. */
  mood: Mood = 'even'
  tell: ((cue: StageCue) => void) | null = null
  interlude: InterludeMark
  song: StageSong | null = null
  clock: StageClock | null = null
  isSeen = true
  colors: AlbumColors | null = null
  palette: Palette | null = null
  face = STANDARD_FACE
  s = 1
  fontSize = 64
  cap = 40
  pitch = 64
  blockHeight = 256
  cues: Cue[] = []
  adlibs: TimedWord[] = []
  page = -1
  words = new Map<number, Strip[]>()
  pageLayers: Strip[] = []
  arts = new Map<number, Art>()
  shown = -1
  nextAdlib = 0
  adlibSide = 1
  resting = false
  titleShown = false
  alarm = 0
  /** The camera's move over the block, and the held words swelling: the two that wait while the song is paused. */
  camera: Animation | null = null
  swells: Animation[] = []
  meter: (() => Meter) | null = null
  ears = 0
  beat = new BeatFollower()
  kicking = false

  constructor(host: HTMLElement) {
    this.host = host
    host.innerHTML = '<div class="wb-adlibs"></div><div class="wb-lens"><div class="wb-block"></div></div><div class="wb-adlibs"></div>'
    this.lens = host.querySelector('.wb-lens')!
    this.blockEl = host.querySelector('.wb-block')!
    const [behind, front] = host.querySelectorAll<HTMLDivElement>('.wb-adlibs')
    this.adlibsBehind = behind
    this.adlibHost = front
    // Through a break in the singing, where the block was.
    this.interlude = new InterludeMark(host)
  }

  get size(): number { return 64 * this.s }
  get width(): number { return 5.1 * this.size }
  get radius(): number { return 172 * this.s * MOODS[this.mood].curve }
  get eye(): number { return 360 * this.s }

  /** Everything the block follows; it sets itself afresh only when the song, its look or the clock's course changed. */
  // The app's picked lyric colors (`tune`) are left out on purpose: the block is always in the cover's own colors.
  // Those picks are shared with the plain list, where white and grey are the usual choice, and here they drained
  // every word of color.
  show(song: StageSong, { clock, isSeen, colors, face, scale, meter, cue }: StageLook): void {
    let redo = false
    this.meter = meter ?? null
    this.tell = cue ?? null
    if (face !== this.face) { this.face = face; this.song = null; this.arts.clear() }
    if (JSON.stringify(colors) !== JSON.stringify(this.colors)) {
      this.colors = colors
      this.palette = paletteOf(colors)
      this.arts.clear(); redo = true
    }
    if (!this.palette) this.palette = paletteOf(colors)
    if (song.id !== this.song?.id) this.loudness = null
    if (scale !== this.s || song.id !== this.song?.id || song.lyrics !== this.song?.lyrics) {
      this.s = scale
      this.song = song
      this.fontSize = matchedSize(this.face, this.size)
      const own = metricsOf(this.face, this.fontSize), standard = metricsOf(STANDARD_FACE, this.size)
      this.cap = own.cap
      this.pitch = 1.02 * this.size * Math.max(1, (own.ascent + own.descent) / Math.max(standard.ascent + standard.descent, 1))
      this.shapeBlock()
      this.cues = this.typeset(song.lyrics)
      // A list of short adlibs comes apart, each piece drifting up in its own place at its own time.
      this.adlibs = song.lyrics.lines.flatMap((l) => (l.adlibs || []).flatMap(adlibPieces)).sort((a, b) => a.start - b.start)
      this.arts.clear()
      redo = true
    }
    const clockChanged = JSON.stringify(clock) !== JSON.stringify(this.clock)
    this.clock = clock
    // The note stops with the song.
    this.interlude.hold(!clock?.running)
    if (isSeen !== this.isSeen) { this.isSeen = isSeen; redo = redo || isSeen }
    if (redo) this.rebuild()
    else if (clockChanged) this.catchUp()
    this.holdMoves()
    this.listen()
    this.schedule()
  }

  stop(): void {
    clearTimeout(this.alarm)
    clearInterval(this.ears)
    this.ears = 0
    this.release(null)
    this.steady()
    this.interlude.hide(false)
    this.adlibHost.innerHTML = ''
    this.adlibsBehind.innerHTML = ''
    this.song = null
  }

  destroy(): void {
    this.stop()
    this.host.innerHTML = ''
  }

  shapeBlock(): void {
    const height = MOST * this.pitch
    this.blockHeight = height
    Object.assign(this.blockEl.style, { width: `${this.width}px`, height: `${height}px`, marginLeft: `${-this.width / 2}px`, marginTop: `${-height / 2}px` })
    for (const el of [this.lens, this.adlibHost, this.adlibsBehind]) el.style.perspective = `${this.eye}px`
  }

  get now(): number | null {
    if (!this.clock) return null
    return clockTime(this.clock)
  }
  get isRunning(): boolean { return this.isSeen && Boolean(this.clock?.running) }
  get rate(): number { return this.clock?.rate || 1 }
  /** The camera, the kicks and the swelling are left out for someone who asked for less motion or lighter effects. */
  get calm(): boolean { return this.still || this.light }
  /** Less motion was asked for. */
  get still(): boolean { return window.matchMedia('(prefers-reduced-motion: reduce)').matches }
  /** Lighter effects were asked for: no layer of the stage is blurred. */
  get light(): boolean { return document.documentElement.classList.contains('reduce-effects') }

  /** The newest word due by `time`; -1 when none is. */
  cueAt(time: number): number {
    let low = 0, high = this.cues.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (this.cues[middle].start <= time) low = middle + 1; else high = middle
    }
    return low - 1
  }

  rebuild(): void {
    const now = this.now
    if (!this.isSeen || now == null) return
    this.nextAdlib = this.adlibs.findIndex((a) => a.start > now)
    if (this.nextAdlib < 0) this.nextAdlib = this.adlibs.length
    const target = this.cueAt(now)
    this.shown = -1
    this.resting = false
    this.interlude.hide(false)
    if (target < 0) { this.showTitle(); return }
    this.cut(this.cues[target].page, false)
    this.reveal(target, false)
    if (this.shouldRest(now)) this.rest(false)
  }

  /** The clock moved: words just due come in; anything else sets the block afresh - except a small step back. */
  catchUp(): void {
    const now = this.now
    if (!this.isSeen || now == null) return
    const target = this.cueAt(now)
    if (target === this.shown) return
    if (target > this.shown && target - this.shown <= 3 && target >= 0) this.advance(target, now)
    else if (target < this.shown && this.cues[this.shown] && this.cues[this.shown].start - now < SLACK) return
    else this.rebuild()
  }

  schedule(): void {
    clearTimeout(this.alarm)
    const now = this.now
    if (!this.isRunning || now == null) return
    const next: number[] = []
    const word = this.cues[this.shown + 1]
    if (word) next.push(word.page === this.page && !this.resting && !this.titleShown ? word.start - AHEAD : word.start)
    if (this.adlibs[this.nextAdlib]) next.push(this.adlibs[this.nextAdlib].start)
    const rest = this.restTime()
    if (rest != null) next.push(rest)
    if (!next.length) return
    const due = Math.min(...next)
    this.alarm = window.setTimeout(() => this.tick(), Math.max((due - now) * 1000 / this.rate, 1))
  }

  tick(): void {
    const now = this.now
    if (!this.isRunning || now == null) return
    while (this.adlibs[this.nextAdlib] && this.adlibs[this.nextAdlib].start <= now) {
      if (now - this.adlibs[this.nextAdlib].start < 0.8) this.drift(this.adlibs[this.nextAdlib], now)
      this.nextAdlib++
    }
    const target = this.cueAt(now)
    const due = target > this.shown
    if (due) this.advance(target, now)
    const soon = this.cueAt(now + AHEAD)
    if (soon > this.shown && this.cues[soon].page === this.page && !this.resting && !this.titleShown) this.reveal(soon, true, now)
    else if (!due && !this.resting && this.shouldRest(now)) this.rest(true)
    this.schedule()
  }

  advance(target: number, now: number): void {
    if (this.cues[target].page !== this.page || this.resting || this.titleShown) this.cut(this.cues[target].page, true)
    this.reveal(target, true, now)
  }

  restTime(): number | null {
    if (this.resting || !this.cues[this.shown]) return null
    const after = this.cues[this.shown].end + 1.6
    const next = this.cues[this.shown + 1] ? this.cues[this.shown + 1].start : Infinity
    return next - after > 1.2 ? after : null
  }
  shouldRest(now: number): boolean { const after = this.restTime(); return after != null && now >= after }

  // ---- the block ----

  cut(next: number, animated: boolean): void {
    // Where the camera is, read before the old block's strips are moved, as they are in release.
    const from = animated ? getComputedStyle(this.blockEl).transform : null
    this.release(animated ? this.exit() : null, from)
    this.interlude.hide(animated)
    this.page = next
    this.mood = this.moodNow()
    this.resting = false
    this.titleShown = false
    this.cues.forEach((cue, index) => {
      if (cue.page !== next) return
      const art = this.art(index)
      this.words.set(index, this.strips(art, cue.x, this.baseline(cue.row, cue.rows), index))
    })
    this.film(from)
  }

  // ---- the block moving with the song ----
  // Each move has a property of the block to itself, so they add up: the camera its transform, a kick its scale, a
  // slam's jolt its translate.

  /** When `page` comes in, and when it goes: as the next one starts, or for a pause in the singing. */
  pageSpan(page: number): { start: number; end: number } {
    const own = this.cues.filter((cue) => cue.page === page)
    if (!own.length) return { start: 0, end: 0 }
    const last = own[own.length - 1]
    const next = this.cues[this.cues.indexOf(last) + 1]
    const rests = last.end + 1.6
    return { start: own[0].start, end: next && next.start - rests <= 1.2 ? next.start : rests }
  }

  /** The camera `t` (0 to 1) of the way through a block: closer, and turned from one side to the other - the other
   *  way on the next block. `reach`: how much of the whole move there's time for. */
  pose(t: number, reach: number): string {
    const turn = (2 * t - 1) * (this.page % 2 ? 1 : -1) * reach
    return `scale(${NEAR * MOODS[this.mood].size * (1 + 0.05 * t * reach)}) rotateX(${0.8 * turn}deg) rotateY(${2.4 * turn}deg)`
  }

  /** The camera's move over the block now up, from where it is in it; `from`, where the last block left it, is eased
   *  out of as that one shatters. */
  film(from: string | null): void {
    const now = this.now, was = this.camera
    this.camera = null
    this.blockEl.style.transform = this.pose(0, 0)
    const { start, end } = this.pageSpan(this.page)
    if (now != null && end > start && !this.calm) {
      const reach = Math.min((end - start) / 3, 1)
      const at = (time: number): string => this.pose(Math.min(Math.max((time - start) / (end - start), 0), 1), reach)
      const left = Math.max(end - now, 0.01)
      const settle = Math.min(0.42, left / 2)
      const frames: Keyframe[] = from
        ? [{ transform: from, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }, { transform: at(now + settle), offset: settle / left }, { transform: at(end) }]
        : [{ transform: at(now) }, { transform: at(end) }]
      this.camera = this.blockEl.animate(frames, { duration: left * 1000 / this.rate, fill: 'forwards' })
    }
    was?.cancel()
  }

  /** The camera back where it stands when nothing moves it. */
  steady(): void {
    this.camera?.cancel()
    this.camera = null
    this.mood = 'even'
    this.blockEl.style.transform = ''
  }

  /** The camera and the held words wait while the song does. */
  holdMoves(): void {
    for (const move of this.camera ? [this.camera, ...this.swells] : this.swells) {
      if (!this.isRunning && move.playState === 'running') move.pause()
      else if (this.isRunning && move.playState === 'paused') move.play()
    }
  }

  /** Listens for kicks while the song runs in sight. */
  listen(): void {
    const wanted = this.isRunning && this.meter != null && !this.calm
    if (wanted === Boolean(this.ears)) return
    clearInterval(this.ears)
    this.ears = 0
    this.beat.reset()
    this.kicking = false
    if (!wanted) return
    let last = performance.now()
    this.ears = window.setInterval(() => {
      const now = performance.now()
      const heard = this.meter?.(), seconds = Math.min((now - last) / 1000, 0.3)
      this.beat.follow(heard?.punch || 0, EARS, seconds)
      if (heard) this.gauge(heard.decibels, seconds)
      last = now
      const kicking = this.beat.kick > 0.45
      if (kicking && !this.kicking && this.page >= 0 && !this.resting && !this.titleShown) this.kick(Math.min(this.beat.kick, 1))
      this.kicking = kicking
    }, BEAT_EVERY)
  }

  /** Follows how loud the song is, beside how loud it usually is; its silences don't count. */
  gauge(decibels: number, seconds: number): void {
    if (decibels < -50) return
    const l = this.loudness ??= { now: decibels, usual: decibels }
    l.now += (decibels - l.now) * (1 - Math.exp(-seconds / 1.2))
    l.usual += (decibels - l.usual) * (1 - Math.exp(-seconds / 15))
  }

  moodNow(): Mood {
    const over = this.loudness ? this.loudness.now - this.loudness.usual : 0
    return over > LOUD ? 'loud' : over < QUIET ? 'quiet' : 'even'
  }

  /** How a word comes in, in the block's mood: softly where the song is quiet, and where it's loud more of them slam. */
  entrance(cue: Cue): Entrance {
    const own = cue.style.entrance
    if (this.mood === 'quiet') return own === 'slam' || own === 'whip' || own === 'zoom' ? 'rise' : own
    if (this.mood !== 'loud' || own !== 'rise' || isLittle(cue.text) || cue.text.length < 3) return own
    return seeded(Math.round(cue.start * 1000))() < MORE_SLAMS ? 'slam' : own
  }

  /** Tells the scene behind the lyrics of a moment `wait` seconds from now. */
  signal(cue: StageCue, wait: number): void {
    if (this.tell && !this.still) window.setTimeout(() => { if (this.isRunning) this.tell?.(cue) }, wait * 1000)
  }

  /** How the block now up goes: by how loud the song is, the same each time the song comes by here as loud. */
  exit(): Exit {
    if (this.still) return 'dissolve'
    // The song's name, before the first words.
    if (this.page < 0) return 'shatter'
    // The two that blur a whole layer are left out where effects are kept light.
    const ways = EXITS[this.moodNow()].filter(([way]) => !this.light || way === 'shatter' || way === 'fall')
    const first = this.cues.find((cue) => cue.page === this.page)
    let roll = seeded(Math.round((first?.start ?? 0) * 1000))() * ways.reduce((sum, [, share]) => sum + share, 0)
    for (const [way, share] of ways) { roll -= share; if (roll <= 0) return way }
    return ways[0][0]
  }

  /** A kick: the lens pushed toward the viewer and settling. Deeper than it is wide, so the bulge itself swells. */
  kick(strength: number): void {
    const now = getComputedStyle(this.blockEl).scale
    const wide = 1 + 0.03 * strength, deep = 1 + 0.2 * strength
    this.blockEl.animate([
      { scale: now && now !== 'none' ? now : '1 1 1', easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' },
      { scale: `${wide} ${wide} ${deep}`, offset: 0.2, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' },
      { scale: '1 1 1' },
    ], { duration: 420 })
  }

  art(index: number): Art {
    let art = this.arts.get(index)
    if (!art) {
      const cue = this.cues[index]
      art = drawWord(cue.text, this.face, this.fontSize * cue.shrink, this.tintOf(cue), cue.style.outline && cue.look === 'plain', cue.look)
      this.arts.set(index, art)
    }
    return art
  }

  /** A word's ink: a color of its own (a lyric note's, or the one it names or is poured in) rather than the cover's. */
  tintOf(cue: Cue): RGB {
    const palette = this.palette!
    return cue.color ? rgbOf(cue.color) : cue.style.accent ? palette.second : palette.main
  }

  reveal(target: number, animated: boolean, now: number | null = null): void {
    if (target <= this.shown) return
    for (let index = Math.max(this.shown + 1, 0); index <= target; index++) {
      const strips = this.words.get(index), art = this.arts.get(index)
      if (!strips || !art) continue
      const cue = this.cues[index]
      const entrance = animated ? this.entrance(cue) : null
      const wait = now == null ? 0 : Math.max(cue.start - now, 0) / this.rate
      const act = cue.act && !this.calm ? cue.act : undefined
      // A word turning about its own strips doesn't swell as well.
      const held = cue.held && !this.calm && act !== 'spin' && act !== 'pulse' ? cue.held / this.rate : 0
      strips.forEach((strip, number) => this.enter(strip, art, entrance, number, wait, held))
      if (act) this.perform(cue, index, strips, art, entrance ? wait * 1000 + (entrance === 'slam' ? 0 : LANDS) : null, Math.max(cue.end - cue.start, 0.3) * 1000 / this.rate)
      if (entrance === 'slam') {
        const landing = Math.max(wait, SLAM_LEAST), strength = cue.style.entrance === 'slam' ? 1 : LESSER
        this.shake(landing, strength)
        this.signal({ kind: 'slam', strength }, landing)
      }
      const named = animated ? (cue.act === 'liquid' ? cue.color : colorNamedBy(cue.text)) : undefined
      if (named) this.signal({ kind: 'color', color: named }, wait)
    }
    this.shown = target
  }

  /** A word's strips: the picture cut into narrow upright slices, each laid on the sphere where its part of the word
   *  falls and turned to face out, unseen until the word is due; `flat`, they stand where they fall, off the lens. */
  strips(art: Art, x: number, baseline: number, seed: number, flat = false): Strip[] {
    const size = art.size
    const count = Math.max(1, Math.ceil(size.width / (0.45 * this.size)))
    const slice = size.width / count
    const corner = { x: x - this.width / 2 - art.baseline.x, y: baseline - this.blockHeight / 2 - art.baseline.y }
    const middle = { x: corner.x + size.width / 2, y: corner.y + size.height / 2 }
    const out: Strip[] = []
    for (let index = 0; index < count; index++) {
      const strip = document.createElement('div') as Strip
      strip.className = 'wb-strip'
      const overlap = 0.5
      const w = slice + 2 * overlap
      Object.assign(strip.style, { width: `${w}px`, height: `${size.height}px`, marginLeft: `${-w / 2}px`, marginTop: `${-size.height / 2}px`,
        backgroundImage: `url("${art.picture}")`, backgroundSize: `${size.width}px ${size.height}px`, backgroundPosition: `${-(index * slice - overlap)}px 0px`, opacity: '0' })
      const spot = { x: corner.x + (index + 0.5) * slice, y: corner.y + size.height / 2 }
      strip._spot = spot
      strip._word = middle
      strip._seed = seed
      strip._final = flat ? this.flat(spot) : this.bulge(spot)
      strip.style.transform = strip._final
      if (art.flow) strip._flow = this.flowIn(strip, art, -(index * slice - overlap))
      this.blockEl.appendChild(strip)
      this.pageLayers.push(strip)
      out.push(strip)
    }
    return out
  }

  /** What moves inside a word's letters (Art's flow), set in one of its strips: shown only through the letters, and
   *  laid across the whole word so each strip shows its own part of it. `offset`: where the word begins in the strip. */
  flowIn(strip: Strip, art: Art, offset: number): HTMLDivElement {
    const { width, height } = art.size, flow = art.flow!, p = flow.period
    const box = document.createElement('div')
    box.className = 'wb-flow'
    Object.assign(box.style, { maskImage: `url("${art.mask}")`, maskSize: `${width}px ${height}px`, maskPosition: `${offset}px 0px`, backgroundImage: flow.under ?? '' })
    const inner = document.createElement('div')
    inner.className = flow.kind === 'glint' ? 'wb-move wb-glint' : 'wb-move'
    const picture = flow.tile ? `url("${flow.tile}")` : ''
    if (flow.kind === 'wave') Object.assign(inner.style, { left: `${offset}px`, width: `${width + p}px`, height: `${height}px`, backgroundImage: picture, backgroundSize: `${p}px ${height}px` })
    else if (flow.kind === 'rise') Object.assign(inner.style, { left: `${offset}px`, width: `${width}px`, height: `${height + p}px`, backgroundImage: picture, backgroundSize: `${p}px ${p}px` })
    // The glint waits just before the word.
    else Object.assign(inner.style, { left: `${offset - p}px`, width: `${p}px`, height: `${height}px` })
    box.appendChild(inner)
    strip.appendChild(box)
    return inner
  }

  /** A word acting out what it says (wordActs.ts), as it lands `at` ms from now and is sung for `sung` ms; set afresh
   *  (`at` null), only what goes on and on, with the word left where it would be by then. Not for someone who asked
   *  for less motion or lighter effects. */
  perform(cue: Cue, index: number, strips: Strip[], art: Art, at: number | null, sung: number): void {
    const k = this.size, random = seeded(Math.round(cue.start * 1000) + 17)
    // What a word keeps doing keeps time across its strips.
    const zero = document.timeline?.currentTime ?? null
    const loop: Move = (el, frames, options) => {
      const move = el.animate(frames, { iterations: Infinity, ...options })
      if (zero != null) move.startTime = zero
    }
    const once: Move = (el, frames, options) => {
      if (at != null) el.animate(frames, { fill: 'forwards', ...options, delay: at + Number(options.delay ?? 0) })
    }
    const start = at ?? 0
    const flow = art.flow
    if (flow) for (const strip of strips) {
      const inner = strip._flow
      if (!inner) continue
      if (flow.kind === 'wave') {
        loop(inner, [{ transform: 'translateX(0px)' }, { transform: `translateX(${-flow.period}px)` }], { duration: 2400 })
        loop(inner, [{ translate: '0px 0px' }, { translate: `0px ${0.025 * k}px` }], { duration: 1300, direction: 'alternate', easing: 'ease-in-out', composite: 'add' })
        // Filling up as it's sung.
        once(inner, [{ translate: `0px ${0.8 * art.size.height}px` }, { translate: '0px 0px' }], { duration: Math.min(Math.max(sung, 380), 1000), easing: 'cubic-bezier(0.3, 0, 0.2, 1)', fill: 'backwards' })
      } else if (flow.kind === 'rise') loop(inner, [{ transform: 'translateY(0px)' }, { transform: `translateY(${-flow.period}px)` }], { duration: 1100 })
      else {
        const past = `translateX(${art.size.width + flow.period}px)`
        loop(inner, [{ transform: 'translateX(0px)', easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }, { transform: past, offset: 0.3 }, { transform: past }], { duration: 3400, delay: start })
      }
    }
    const ink = cssColor(this.tintOf(cue))
    switch (cue.act) {
      case 'liquid': this.beads(cue, index, art, 'drop', ink, start, 2, loop); break
      case 'drip': this.beads(cue, index, art, 'drop', ink, start, 3, loop); break
      case 'flame': this.beads(cue, index, art, 'ember', ink, start, 3, loop); break
      case 'frost': {
        // Setting with a shiver.
        const d = 0.02 * k
        for (const strip of strips) once(strip, [{ translate: '0px 0px' }, { translate: `${d}px 0px` }, { translate: `${-d}px 0px` }, { translate: `${d / 2}px 0px` }, { translate: '0px 0px' }], { duration: 260, fill: 'none' })
        break
      }
      case 'float': {
        const up = `0px ${-0.16 * k}px`
        strips.forEach((strip, n) => {
          if (at == null) strip.style.translate = up
          else once(strip, [{ translate: '0px 0px' }, { translate: up }], { duration: 1000, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' })
          loop(strip, [{ translate: '0px 0px' }, { translate: `0px ${-0.05 * k}px` }], { duration: 1500, delay: start + 1000 + n * 80, direction: 'alternate', easing: 'ease-in-out', composite: 'add' })
        })
        break
      }
      case 'fall': {
        // Dropping, bouncing, and left hanging lower.
        const drop = 0.24 * k
        strips.forEach((strip, n) => {
          if (at == null) { strip.style.translate = `0px ${drop}px`; return }
          once(strip, [{ translate: '0px 0px', easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' }, { translate: `0px ${1.3 * drop}px`, offset: 0.55, easing: 'cubic-bezier(0.2, 0.8, 0.4, 1)' },
            { translate: `0px ${0.8 * drop}px`, offset: 0.78, easing: 'ease-in' }, { translate: `0px ${drop}px` }], { duration: 700, delay: n * 45 })
        })
        break
      }
      case 'spin':
        // Rolling over, strip after strip, once it has come in.
        strips.forEach((strip, n) => once(strip, [{ transform: `${strip._final} rotateY(0turn)` }, { transform: `${strip._final} rotateY(1turn)` }],
          { duration: 760, delay: 120 + n * 30, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'none' }))
        break
      case 'shiver': {
        const d = 0.03 * k
        const frames: Keyframe[] = [{ translate: '0px 0px' }, ...Array.from({ length: 6 }, () => ({ translate: `${(random() - 0.5) * 2 * d}px ${(random() - 0.5) * 2 * d}px` })), { translate: '0px 0px' }]
        for (const strip of strips) once(strip, frames, { duration: 300, iterations: Math.min(Math.max(Math.round(sung / 300), 1), 8), fill: 'none' })
        break
      }
      case 'ghost':
        // Flickering, and left faint.
        for (const strip of strips) {
          if (at == null) { strip.style.opacity = '0.45'; continue }
          once(strip, [{ opacity: 1 }, { opacity: 0.35, offset: 0.2 }, { opacity: 0.9, offset: 0.35 }, { opacity: 0.25, offset: 0.6 }, { opacity: 0.6, offset: 0.8 }, { opacity: 0.45 }],
            { duration: 1200, delay: 0.4 * sung })
        }
        break
      case 'pulse':
        // A heartbeat: two beats, the first the harder.
        for (const strip of strips) {
          const { _spot: spot, _word: word, _final: final } = strip
          const out = (grow: number): string => this.bulge({ x: word.x + (spot.x - word.x) * grow, y: word.y + (spot.y - word.y) * grow }, 0, grow)
          once(strip, [{ transform: final }, { transform: out(1.14), offset: 0.12 }, { transform: final, offset: 0.3 }, { transform: out(1.08), offset: 0.42 }, { transform: final, offset: 0.6 }, { transform: final }],
            { duration: 900, delay: 100, iterations: sung > 1200 ? 3 : 2, fill: 'none' })
        }
        break
      case 'smoke':
        // Its strips drifting up apart, hazy.
        for (const strip of strips) {
          const drift = `${(random() - 0.5) * 0.14 * k}px ${-(0.22 + 0.16 * random()) * k}px`
          if (at == null) { Object.assign(strip.style, { translate: drift, opacity: '0.4' }); continue }
          once(strip, [{ translate: '0px 0px', opacity: 1, filter: 'blur(0px)' }, { translate: drift, opacity: 0.4, filter: `blur(${(0.04 * k).toFixed(1)}px)` }],
            { duration: 1800, delay: 0.5 * sung, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' })
        }
        break
    }
  }

  /** Drops falling from a word's feet, or embers rising off its top, over and over while it's up: `most` of them, the
   *  first after `start` ms. Each stands on the sphere as a strip does, so it goes with the word. */
  beads(cue: Cue, index: number, art: Art, kind: 'drop' | 'ember', ink: string, start: number, most: number, loop: Move): void {
    const k = this.size, random = seeded(Math.round(cue.start * 1000) + 99)
    const corner = { x: cue.x - this.width / 2 - art.baseline.x, y: this.baseline(cue.row, cue.rows) - this.blockHeight / 2 - art.baseline.y }
    const middle = { x: corner.x + art.size.width / 2, y: corner.y + art.size.height / 2 }
    let across: number[]
    if (kind === 'drop') {
      across = [...(art.feet ?? [])]
      for (let i = across.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [across[i], across[j]] = [across[j], across[i]] }
      across = across.slice(0, most)
    } else across = Array.from({ length: most }, () => art.baseline.x + random() * Math.max(art.size.width - 2 * art.baseline.x, 1))
    for (const x of across) {
      const el = document.createElement('div') as Strip
      el.className = kind === 'drop' ? 'wb-drop' : 'wb-ember'
      const wide = (kind === 'drop' ? 0.085 : 0.05) * k * cue.shrink, tall = (kind === 'drop' ? 0.115 : 0.05) * k * cue.shrink
      const spot = { x: corner.x + x, y: kind === 'drop' ? corner.y + art.baseline.y : corner.y + art.size.height - (art.top ?? art.size.height / 2) }
      el._spot = spot
      el._word = middle
      el._seed = index
      el._final = this.bulge(spot)
      Object.assign(el.style, { width: `${wide}px`, height: `${tall}px`, marginLeft: `${-wide / 2}px`, marginTop: `${kind === 'drop' ? -0.2 * tall : -tall / 2}px`, transform: el._final })
      if (kind === 'drop') el.style.backgroundColor = ink
      this.blockEl.appendChild(el)
      this.pageLayers.push(el)
      const f = el._final
      if (kind === 'drop') {
        const fall = (0.9 + 0.4 * random()) * k
        loop(el, [{ transform: `${f} translate3d(0px, 0px, 0px) scale(0.2)`, opacity: 0 },
          { transform: `${f} translate3d(0px, ${0.05 * k}px, 0px) scale(1)`, opacity: 1, offset: 0.35, easing: 'cubic-bezier(0.55, 0, 1, 0.45)' },
          { transform: `${f} translate3d(0px, ${fall}px, 0px) scale(0.85, 1.2)`, opacity: 0 }], { duration: 1500 + 900 * random(), delay: start + 1600 * random() })
      } else {
        const up = (0.7 + 0.5 * random()) * k, side = (random() - 0.5) * 0.4 * k
        loop(el, [{ transform: `${f} translate3d(0px, 0px, 0px) scale(1)`, opacity: 0 },
          { transform: `${f} translate3d(${0.2 * side}px, ${-0.12 * up}px, 0px) scale(1)`, opacity: 1, offset: 0.15 },
          { transform: `${f} translate3d(${side}px, ${-up}px, 0px) scale(0.3)`, opacity: 0 }], { duration: 900 + 600 * random(), delay: start + 900 * random(), easing: 'ease-out' })
      }
    }
  }

  /** A point of the flat block (from its middle, y up) carried onto the sphere, each strip turned to face out. */
  bulge(point: Point, lift = 0, grow = 1): string {
    const r = this.radius, across = point.x / r, up = (point.y + lift) / r
    const tx = r * Math.cos(up) * Math.sin(across), ty = r * Math.sin(up), tz = r * (Math.cos(up) * Math.cos(across) - 1)
    return `translate3d(${tx}px, ${-ty}px, ${tz}px) rotateY(${across}rad) rotateX(${up}rad) scale(${grow})`
  }
  flat(point: Point): string { return `translate3d(${point.x}px, ${-point.y}px, 0px)` }

  /** A strip coming in, the way its word enters; with no entrance it's simply there. `wait`: how long until it's due.
   *  `held`: how long the word is sung, if it's a held note. */
  enter(strip: Strip, art: Art, entrance: Entrance | null, number: number, wait = 0, held = 0): void {
    const spot = strip._spot, word = strip._word, final = strip._final
    strip.style.opacity = '1'
    if (!entrance) return
    let from: string, duration = 220, delay = 0, focused = true, easing = 'cubic-bezier(0.2, 0.8, 0.3, 1)'
    switch (entrance) {
      case 'rise': from = this.bulge(spot, -0.14 * this.size, 1.08); break
      case 'slam': {
        const grow = 1.75
        from = this.bulge({ x: word.x + (spot.x - word.x) * grow, y: word.y + (spot.y - word.y) * grow }, 0, grow)
        // Set off early, to land as it's sung.
        duration = Math.min(Math.max(wait, SLAM_LEAST), SLAM) * 1000
        delay = -Math.min(duration, wait * 1000)
        easing = 'cubic-bezier(0.5, 0, 0.9, 0.6)'
        break
      }
      case 'pour': from = this.bulge(spot, 0.42 * this.size); delay = number * 28; duration = 240; focused = false; easing = 'cubic-bezier(0.25, 1.35, 0.5, 1)'; break
      case 'whip': {
        const side = art.size.width % 2 < 1 ? -1 : 1
        from = this.bulge({ x: spot.x + side * 0.9 * this.size, y: spot.y })
        duration = 180
        easing = 'cubic-bezier(0.1, 0.9, 0.2, 1)'
        break
      }
      case 'flip': from = `${final} rotateX(${Math.PI / 2 * 0.97}rad)`; delay = number * 14; duration = 340; focused = false; easing = 'cubic-bezier(0.3, 1.45, 0.5, 1)'; break
      case 'blinds': from = `${final} rotateY(${Math.PI / 2 * 0.97}rad)`; delay = number * 24; duration = 260; focused = false; break
      case 'zoom': from = `translate3d(0px, ${0.25 * this.size}px, ${0.62 * this.eye}px) ${final}`; duration = 300; easing = 'cubic-bezier(0.12, 0.85, 0.3, 1)'; break
      default: return
    }
    const begin = delay + wait * 1000
    strip.animate([{ transform: from }, { transform: final }], { duration, delay: begin, easing, fill: 'backwards' })
    strip.animate([{ opacity: 0 }, { opacity: 1 }], { duration: Math.min(120, duration), delay: begin, fill: 'backwards' })
    if (focused) strip.animate([{ filter: `blur(${(0.06 * this.size).toFixed(1)}px)` }, { filter: 'blur(0px)' }], { duration: Math.min(duration, 200), delay: begin, fill: 'backwards' })
    if (held) this.swell(strip, begin + duration, (wait + held) * 1000)
  }

  /** A held word, from `from` to `until` (ms): its strips spread along the lens and lean out of it for as long as it's
   *  sung, then settle back. */
  swell(strip: Strip, from: number, until: number): void {
    const time = until - from
    if (time < 250) return
    const amount = Math.min(time / 2000, 1), back = 260
    const grow = 1 + 0.12 * amount
    const { _spot: spot, _word: word, _final: final } = strip
    const out = `${this.bulge({ x: word.x + (spot.x - word.x) * grow, y: word.y + (spot.y - word.y) * grow }, 0, grow)} translateZ(${26 * amount * this.s}px)`
    this.swells.push(strip.animate([
      { transform: final, easing: 'cubic-bezier(0.4, 0, 0.6, 1)' },
      { transform: out, offset: time / (time + back), easing: 'cubic-bezier(0.4, 0, 0.2, 1)' },
      { transform: final },
    ], { duration: time + back, delay: from }))
  }

  /** The jolt of a word landing hard, `landing` seconds from now: the frame knocked a few points and settling. */
  shake(landing: number, strength = 1): void {
    const s = this.s * strength
    const steps = [[0, 0], [6, -5], [-5, 4], [3, -2], [-1, 1], [0, 0]]
    const offsets = [0, 0.2, 0.43, 0.63, 0.83, 1]
    this.blockEl.animate(steps.map(([x, y], i) => ({ translate: `${x * s}px ${-y * s}px`, offset: offsets[i] })), { duration: 220, delay: Math.max(landing * 1000 - 44, 0) })
  }

  // ---- going ----

  /** The block goes, `way`; set afresh (null), it's simply gone. Shattering, every strip flies off toward the viewer
   *  and out from the middle, each a little its own way, tumbling; falling, its words drop one by one; for a pause in
   *  the singing it drifts back and fades. `camera`: where the camera had the block. */
  release(way: Exit | null, camera: string | null = null): void {
    const old = this.pageLayers
    this.pageLayers = []
    this.words = new Map()
    this.swells = []
    this.page = -1
    if (!way) { old.forEach((l) => l.remove()); this.forget(false); return }
    if (way === 'dissolve' || way === 'linger') { this.recede(old, way === 'linger', camera); return }
    const drifting = way === 'drift', falling = way === 'fall'
    const duration = drifting ? 800 : falling ? 460 : 340
    // Where every strip is, read before any is moved: a read after a move works the page's styles out again, strip by strip.
    const from = old.map((layer) => { const style = getComputedStyle(layer); return { transform: style.transform, opacity: style.opacity } })
    old.forEach((layer, index) => {
      const { transform: fromTransform, opacity: fromOpacity } = from[index]
      const word = layer._word || { x: 0, y: 0 }
      const random = seeded((layer._seed || 0) * 31 + Math.round(word.x))
      let target: string, delay = 0
      if (falling) {
        // By the word: its strips share their numbers, so it drops whole, tipping about its middle.
        const own = seeded(layer._seed || 0)
        delay = own() * 110
        const tip = (own() - 0.5) * 0.7, across = (own() - 0.5) * 40 * this.s, down = (1.6 + own() * 0.6) * this.pitch
        target = `translate3d(${word.x + across}px, ${down - word.y}px, 0px) rotate(${tip}rad) translate3d(${-word.x}px, ${word.y}px, 0px) ${layer._final}`
      } else if (drifting) target = `translate3d(0px, ${-20 * this.s}px, ${-260 * this.s}px) ${layer._final}`
      else {
        const out = { x: word.x * 1.1 + (random() - 0.5) * 60 * this.s, y: word.y * 1.1 + (random() - 0.3) * 50 * this.s }
        const ax = random(), ay = random()
        target = `translate3d(${out.x}px, ${-out.y}px, ${0.55 * this.eye}px) ${layer._final} rotate3d(${ax}, ${-ay}, 1, ${(random() - 0.5) * 2.2}rad)`
      }
      layer.getAnimations().forEach((a) => a.cancel())
      layer.style.transform = target
      layer.style.opacity = '0'
      layer.animate([{ transform: fromTransform === 'none' ? layer._final : fromTransform, opacity: fromOpacity }, { transform: target, opacity: 0 }],
        { duration, delay, fill: 'backwards', easing: drifting ? 'cubic-bezier(0.4, 0, 0.2, 1)' : falling ? 'cubic-bezier(0.4, 0, 0.9, 0.7)' : 'cubic-bezier(0.55, 0, 1, 0.5)' })
      window.setTimeout(() => layer.remove(), duration + delay + 20)
    })
    this.forget(true)
  }

  /** The block goes as one, in a layer of its own behind the lens, its words still finishing what they were doing:
   *  blurred away where it stands or, `staying`, drawn back and up to hang faint in the distance until the next goes. */
  recede(strips: Strip[], staying: boolean, camera: string | null): void {
    const scale = getComputedStyle(this.blockEl).scale
    this.forget(true)
    const layer = document.createElement('div')
    layer.className = 'wb-past'
    layer.style.perspective = `${this.eye}px`
    const block = this.blockEl.cloneNode(false) as HTMLDivElement
    block.append(...strips)
    layer.appendChild(block)
    this.host.insertBefore(layer, this.lens)
    const s = this.s, duration = staying ? 900 : 420
    const from = { transform: camera ?? `scale(${NEAR})`, scale: scale && scale !== 'none' ? scale : '1 1 1' }
    const to = this.still ? from : { transform: staying ? `translate3d(0px, ${-150 * s}px, ${-200 * s}px) scale(${NEAR})` : `translate3d(0px, ${-14 * s}px, ${-60 * s}px) scale(${NEAR})`, scale: '1 1 1' }
    const easing = 'cubic-bezier(0.3, 0, 0.2, 1)'
    block.animate([from, to], { duration, easing, fill: 'forwards' })
    // Most of the fade comes first, out of the new words' way.
    const blur = this.light ? 'blur(0px)' : `blur(${(staying ? 2.2 : 7) * s}px)`
    layer.animate([{ opacity: 1, filter: 'blur(0px)' }, { opacity: staying ? PAST : 0, filter: blur }], { duration: 420, easing, fill: 'forwards' })
    if (staying) this.past = layer
    else window.setTimeout(() => layer.remove(), duration + 20)
  }

  /** The block in the distance goes too. */
  forget(animated: boolean): void {
    const past = this.past
    this.past = null
    if (!past) return
    if (!animated) { past.remove(); return }
    past.animate([{ opacity: getComputedStyle(past).opacity }, { opacity: 0 }], { duration: 400, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' })
    window.setTimeout(() => past.remove(), 420)
  }

  /** The singing has paused: the block drifts off into the distance, and for a break longer than a breath or two the
   *  note stands where it was. */
  rest(animated: boolean): void {
    this.resting = true
    this.release(animated ? 'drift' : null)
    const now = this.now, cue = this.cues[this.shown], next = this.cues[this.shown + 1]
    if (now == null || !cue || (next && next.start - now < 2.5)) return
    const palette = this.palette!
    this.interlude.show({ now, next: next ? next.start : null, size: 46 * this.s, color: cssColor(palette.main),
      glow: cssColor(palette.second), animated, began: cue.end + 1.6, frozen: !this.clock?.running })
    this.interlude.at(this.host.clientWidth / 2, this.host.clientHeight * 0.45)
  }

  /** Before the singing starts: the song's name set as a block in the middle, its artist beneath, smaller - flat, off the lens. */
  showTitle(): void {
    if (!this.song) return
    this.release(null)
    this.steady()
    this.titleShown = true
    const palette = this.palette!
    let name = this.song.title
    for (const mark of [' (', ' [', ' - ']) { const i = name.indexOf(mark); if (i > 0) name = name.slice(0, i) }
    const rows = this.rows(name.split(/\s+/).filter(Boolean)).slice(0, MOST - 1)
    rows.forEach((row, number) => {
      for (const [text, x, shrink] of this.center(row)) {
        const art = drawWord(text, this.face, this.fontSize * shrink, palette.main, false)
        this.strips(art, x, this.baseline(number, rows.length + 1), number, true).forEach((strip, i) => this.enter(strip, art, 'flip', i))
      }
    })
    if (!this.song.artist) return
    const art = drawWord(this.song.artist, this.face, this.fontSize * 0.4, palette.second, false)
    const x = (this.width - art.size.width) / 2 + art.baseline.x
    this.strips(art, x, this.baseline(rows.length, rows.length + 1) + 0.3 * this.size, 99, true).forEach((strip, i) => this.enter(strip, art, 'blinds', i))
  }

  // ---- adlibs ----

  /** How far off an adlib floats, as a share of the eye's distance: over 0, nearer than the block; under, behind it.
   *  One with words to follow stays closer to the block, where it reads. */
  depth(long: boolean): number {
    if (this.calm) return 0
    const near = Math.random() < 0.45, far = Math.random()
    return near ? 0.08 + far * (long ? 0.06 : 0.2) : -(0.12 + far * (long ? 0.1 : 0.38))
  }

  /** An adlib rises faintly just beside the words being sung, as it's sung, and fades; the sides take turns. One
   *  with word times of its own fills in word by word as they're sung, and stays until its last word is. */
  drift(adlib: TimedWord, now: number): void {
    const palette = this.palette!
    const el = document.createElement('div')
    el.className = 'wb-adlib'
    const parts = adlib.parts && adlib.parts.length > 1 && adlib.parts.some((p) => p.start > adlib.start) ? adlib.parts : null
    if (parts) {
      parts.forEach((part, i) => {
        if (i) el.append(' ')
        const word = document.createElement('span')
        word.textContent = i === parts.length - 1 ? part.text.replace(/[,;]$/, '') : part.text
        if (!adlib.color) word.style.color = colorNamedBy(part.text) ?? ''
        el.appendChild(word)
        // Faint until it's sung, then lit in a short fade.
        const wait = (part.start - now) * 1000
        if (wait > 0) word.animate([{ opacity: 0.3 }, { opacity: 0.3, offset: wait / (wait + 180) }, { opacity: 1 }], { duration: wait + 180 })
      })
    } else {
      adlib.text.split(/(\s+)/).forEach((text) => {
        const named = adlib.color ? undefined : colorNamedBy(text)
        if (!named) { el.append(text); return }
        const word = document.createElement('span')
        word.textContent = text
        word.style.color = named
        el.appendChild(word)
      })
    }
    el.style.font = faceCSS(this.face, this.fontSize * 0.4)
    el.style.color = adlib.color ?? cssColor(palette.second)
    let depth = this.depth(parts != null)
    ;(depth < 0 ? this.adlibsBehind : this.adlibHost).appendChild(el)
    const host = this.host.getBoundingClientRect()
    const rowBox = this.rowSeen(host)
    const gap = (10 + Math.random() * 18) * this.s
    const margin = 12 * this.s, width = el.offsetWidth
    // Half its width as seen: nearer is larger. One too wide to stand that near stands level with the block.
    let half = width / 2 / (1 - depth)
    const room = Math.max(rowBox.left, host.width - rowBox.right) - gap - margin
    if (depth > 0 && 2 * half > room) { depth = 0; half = width / 2 }
    const spot = (side: number): number => (side > 0 ? rowBox.right + gap + half : rowBox.left - gap - half)
    const fits = (x: number): boolean => x - half >= margin && x + half <= host.width - margin
    this.adlibSide = -this.adlibSide
    if (!fits(spot(this.adlibSide)) && fits(spot(-this.adlibSide))) this.adlibSide = -this.adlibSide
    const x = Math.min(Math.max(spot(this.adlibSide), half + margin), host.width - half - margin)
    const y = rowBox.middle + (Math.random() - 0.5) * 0.36 * this.pitch
    // Where it must stand for the lens to show it at (x, y), that far off; turned to face out, as the block's edge is.
    const middle = { x: host.width / 2, y: host.height * 0.45 }
    const at = { x: middle.x + (x - middle.x) * (1 - depth), y: middle.y + (y - middle.y) * (1 - depth) }
    Object.assign(el.style, { left: `${at.x - width / 2}px`, top: `${at.y - el.offsetHeight / 2}px` })
    if (depth) el.style.transform = `translateZ(${depth * this.eye}px) rotateY(${x > middle.x ? 14 : -14}deg)`
    if (depth < -0.25 && !this.light) el.style.filter = `blur(${(-1.8 * depth * this.s).toFixed(1)}px)`
    const longest = parts ? parts[parts.length - 1].start - now + 1.2 : 2
    const life = Math.min(Math.max(adlib.end - now + 0.8, 1.2), Math.max(longest, 2)) * 1000
    const seen = 0.72 + 0.5 * Math.min(depth, 0)
    const lift = depth ? 0.07 * this.eye : 0
    el.animate([{ opacity: 0, translate: '0 0 0' }, { opacity: seen, offset: 0.1 }, { opacity: seen, offset: 0.6 }, { opacity: 0, translate: `0 ${-26 * this.s}px ${lift}px` }], { duration: life, easing: 'ease-out', fill: 'forwards' })
    window.setTimeout(() => el.remove(), life)
  }

  /** The row being sung, as seen on screen: where its words begin and end across, and its middle's height. */
  rowSeen(host: DOMRect): { left: number; right: number; middle: number } {
    const cue = this.cues[this.shown]
    const center = { x: host.width / 2, y: host.height * 0.45 }
    if (!cue || cue.page !== this.page || this.resting || this.titleShown) return { left: center.x - this.width * 0.35, right: center.x + this.width * 0.35, middle: center.y }
    const row = this.cues.filter((c) => c.page === cue.page && c.row === cue.row)
    const start = Math.min(...row.map((c) => c.x))
    const end = Math.max(...row.map((c) => c.x + measure(c.text, this.face, this.fontSize) * c.shrink))
    const height = this.baseline(cue.row, cue.rows) - this.blockHeight / 2 + this.cap / 2
    const near = NEAR * MOODS[this.mood].size
    const seen = (p: Point): Point => {
      const r = this.radius, across = p.x / r, up = p.y / r
      const away = 1 - r * (Math.cos(up) * Math.cos(across) - 1) / this.eye
      return { x: center.x + near * r * Math.cos(up) * Math.sin(across) / away, y: center.y - near * r * Math.sin(up) / away }
    }
    const left = seen({ x: start - this.width / 2, y: height }), right = seen({ x: end - this.width / 2, y: height })
    return { left: left.x, right: right.x, middle: (left.y + right.y) / 2 }
  }

  // ---- type ----

  /** Where a row's letters stand, in a block of `rows` rows kept to the middle of the box (from the bottom, y up). */
  baseline(row: number, rows: number): number {
    const top = (MOST - rows) / 2 * this.pitch
    return this.blockHeight - top - row * this.pitch - this.cap * 1.08
  }

  /** Every word of the song, placed: each line split into the phrases it's sung in, each phrase wrapped in the box,
   *  four rows to a block, each row centered. */
  typeset(lyrics: TimedLyrics): Cue[] {
    const cues: Cue[] = []
    let page = 0
    for (const line of lyrics.lines) {
      if (!line.words?.length) continue
      for (const phrase of this.phrases(line.words)) {
        const rows = this.rows(phrase.map((w) => shown(w.text)))
        let index = 0
        rows.forEach((row, number) => {
          if (number > 0 && number % MOST === 0) page++
          const inBlock = Math.min(rows.length - Math.floor(number / MOST) * MOST, MOST)
          for (const [text, x, shrink] of this.center(row)) {
            const word = phrase[index]
            // A note's color comes first: such a word is drawn plainly in it, and pours in as nothing.
            const liquid = word.color ? undefined : liquidColorOf(text)
            const own = actOf(text), act = own === 'liquid' ? (liquid ? own : undefined) : own
            let style = pickStyle(text, index, phrase.length, cues.length)
            if (act && ENTERS[act] && style.entrance !== 'slam') style = { ...style, entrance: ENTERS[act]! }
            cues.push({ text, start: word.start, end: word.end, page, row: number % MOST, rows: inBlock, x, shrink, style, color: word.color ?? liquid,
              act, look: liquid ? 'liquid' : !word.color && (act === 'flame' || act === 'frost') ? act : 'plain',
              // Only the lyrics' own word times tell a held note; a spread line's are a guess.
              held: line.wordTimed && word.end - word.start >= HELD ? word.end - word.start : 0 })
            index++
          }
        })
        page++
      }
    }
    return cues.sort((a, b) => a.start - b.start)
  }

  /** A line's words in the phrases they're sung in: a comma, a question or an exclamation ends one, as a breath does -
   *  as long as two words at least stand on each side. */
  phrases(words: TimedWord[]): TimedWord[][] {
    const phrases: TimedWord[][] = []
    let current: TimedWord[] = []
    words.forEach((word, index) => {
      current.push(word)
      if (current.length < 2 || words.length - index - 1 < 2) return
      if (',;:!?…—'.includes(word.text.slice(-1))) { phrases.push(current); current = [] }
    })
    if (current.length) phrases.push(current)
    return phrases
  }

  /** Words into rows no wider than the box, as a text box wraps them. */
  rows(words: string[]): string[][] {
    const space = measure(' ', this.face, this.fontSize)
    const rows: string[][] = []
    let row: string[] = [], used = 0
    for (const word of words) {
      const length = measure(word, this.face, this.fontSize)
      if (row.length && used + space + length > this.width) { rows.push(row); row = []; used = 0 }
      used += (row.length ? space : 0) + length
      row.push(word)
    }
    if (row.length) rows.push(row)
    return rows
  }

  /** A row's words with where each starts across the box, the row centered; a single word wider than the box shrinks. */
  center(row: string[]): [string, number, number][] {
    const lengths = row.map((w) => measure(w, this.face, this.fontSize))
    const space = measure(' ', this.face, this.fontSize)
    const total = lengths.reduce((a, b) => a + b, 0) + space * (row.length - 1)
    if (row.length === 1 && total > this.width) return [[row[0], 0, this.width / Math.max(total, 1)]]
    let x = (this.width - total) / 2
    return row.map((word, i) => { const at = x; x += lengths[i] + space; return [word, at, 1] })
  }
}
