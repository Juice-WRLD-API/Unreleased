// The lyrics set the way a lyric edit sets them: each phrase as a small stack of big type in the song's own colors,
// centered and bulging toward the viewer as through a fisheye lens, filled in word by word exactly as the words are
// sung - nothing ever shifting - and, when the next phrase begins, gone: where the song is loud it shatters, its words
// breaking into shards that fly off toward the viewer; elsewhere it may fall, dissolve, or draw back and hang faint in
// the distance behind the next one. Most words rise into place out of a blur; others are cut in by hand: a phrase's last word
// slams in and shakes the frame; some flip up like cards, open like blinds, pour in letter by letter, whip in from
// the side or fly back out of the lens; some come in the second color or as outlines, and a word that names a color
// is in that color. Some words act out what they say (wordActs.ts): a color pours in as liquid, fire burns, rain
// drips, "high" floats up, 999 turns over from 666. A word of sleep or dreams puts the whole lens to sleep until one of
// waking, or a while passes; "slow" drags everything down with it for a moment. Every other word is as heavy as he's loud while he sings it, and
// is left as heavy as it was sung (voice.ts). Things he lists come a row each, every one larger and landing harder than
// the last, those before it stepping back (lists.ts). Adlibs drift up beside the stack, some nearer than it and some
// farther off. The whole block moves with the song too: the camera turns and
// creeps closer over each phrase, a kick pushes the lens out, and a word held long swells until it's let go. Where the
// song is loud the type is bigger, the bulge deeper and more words slam; where it's quiet, smaller, flat and softer. The
// blocks aren't all the same stack either: some line up on one side, some make one word large, some fill the box (compose.ts).
// When it drops, from quiet to loud at once, the whole lens lunges. A phrase done with goes on a beat, if one comes
// before the next is sung; a hook comes in the same way each time; a word or a line said again at once
// knocks the one before it back, so they hang one behind another, and so does whatever cuts off a line he breaks off;
// through a long break the last phrase floats off behind the note; and the song's last words rise away one by one. The
// lens leans a little toward the pointer, like a thing being looked round.
//
// The bulge is real 3D: each word is cut into narrow upright strips, and every strip is laid on a sphere and turned
// to face out from it - which is also what lets a word shatter, flip, or open like blinds. Points are kept from the
// block's middle, y up, and turned into the page's y-down only at the transform.
import { BeatFollower, hsbToRgb, type AlbumColors, type Meter } from '../light/engine'
import { colorNamedBy } from '../../lib/lyricColors'
import { faceCSS, STANDARD_FACE, type Lens, type WordEffects } from './looks'
import { cssColor, matchedSize, measure, metricsOf, rgbOf, type RGB } from './type'
import { InterludeMark } from './interlude'
import { listsIn, oversIn, patternsIn } from './lists'
import { compose, subdue } from './compose'
import { pictureOf } from './noise'
import { Globe, heightOn, readyEarth } from './globe'
import { calledThere } from './nations'
import { Backdrops, DOWN, UP } from './backdrops'
import { EVEN, VoiceFollower } from './voice'
import { AHEAD, clockTime, type Backdrop, type LyricRenderer, type StageClock, type StageCue, type StageLook, type StageSong } from './scene'
import { adlibPieces, type TimedLyrics, type TimedWord } from './timing'
import { clothOf, SPRINKLES, type Brand } from './brands'
import { jeweled, roundOf, SHEETS, stone } from './jewels'
import { actOf, actsTogether, backdropsIn, bouncersOf, brandOf, brandsIn, crackOf, eyesOf, isFizzy, isHisName, isNightmare, isRapid, isRunny, isSleep, liquidColorOf, pillColorOf, quietLines, type Act, type Eyes } from './wordActs'

const MOST = 4          // rows in one block at most; a longer phrase runs on into another
const SLACK = 1.5       // a step back this small is the clock being corrected, not a jump
const NEAR = 1.15       // how close the camera stands (lyrics.css's scale on .wb-block)
const SLAM = 0.2        // how long a slammed word takes to land, and the least it may
const SLAM_LEAST = 0.12
const HELD = 0.8        // a word sung at least this long is a held note
/** The lens fading out toward its sides, for what comes in from beyond them: the box it's in (a widget's frame, even)
 *  would cut it off hard. */
const EDGES = 'linear-gradient(90deg, transparent, rgba(0, 0, 0, 0.22) 5%, rgba(0, 0, 0, 0.78) 11%, #000 16% 84%, rgba(0, 0, 0, 0.78) 89%, rgba(0, 0, 0, 0.22) 95%, transparent)'
const PUFFS = 14       // how many puffs of smoke a skid leaves
const DRAW_EVERY = 30   // how far apart, in ms, words are drawn ahead
const BEAT_EVERY = 33   // how often, in ms, the music is listened to for a kick
/** How far (dB) the song must be over its usual loudness to be loud, and under it to be quiet. */
const LOUD = 1
const QUIET = -3
const PAST = 0.2        // how much a block left in the distance still shows
/** A word or a line said again at once knocks the one before it back, so they stand one behind another - as does whatever
 *  comes right after a line broken off ("take this up-"): each this much
 *  smaller than the one it's behind, and how much of each is still seen, from the last one back. */
const BEYOND = { word: 0.8, line: 0.7 }
const HEARD = { word: [0.6, 0.4, 0.25, 0.14], line: [0.5, 0.28, 0.14] }
/** How far from the newest the last of these stands, each clear of the one before: their heights, the newest's first. */
const farOff = (tall: readonly number[]): number => tall.reduce((sum, one) => sum + one, 0) - (tall[0] + tall[tall.length - 1]) / 2
/** A line he breaks off, or that's cut off. */
const BROKEN = /[-–—]["”'’)]*$/
const PILED = 1.2      // how large a word said over and over stands
const SOON = 4         // how long after a line, in s, it may be said again and still be a repeat, or cut it off
const TURN = 0.9        // a beat this near the next phrase, in seconds, may bring it in
const READ = 0.35       // but not before the last word has stood this long
const TRACE = 0.13      // how much is left to see of a word gone to dust
const GRAINS = 6        // how many ways its grains blow
const ALIKE_LEAST = 0.42     // how small phrases built the same way may be set to have a row each, or they're shown like any others
const SQUEEZE = 0.8          // how much smaller than the rest the longest part of one may be set
const LEAD = 0.65            // and what only leads up to one
const ALIKE_WITHIN = 2.5     // and how long, in s, one may come after the one before it
const LISTED = [0.84, 1.14]   // how large the first thing in a list stands, and the last
const STEP = 0.32      // how far, in ems, those already named step back each time, and how much they fade
/** What a word can put behind the lyrics (backdrops.ts): how bright the words stay before it, and how long it holds, in
 *  ms, past the word itself. */
const BEHIND: Record<Backdrop, { bright: number; hold: number }> = {
  dark: { bright: 0.62, hold: 900 }, night: { bright: 0.82, hold: 2600 }, fire: { bright: 1, hold: 2600 },
  rain: { bright: 0.92, hold: 2900 }, storm: { bright: 0.9, hold: 2900 }, ocean: { bright: 0.94, hold: 2900 }, space: { bright: 1, hold: 3600 }, heaven: { bright: 1, hold: 3200 }, dream: { bright: 1, hold: 0 },
}
/** How far what's behind the words rocks them, in ems: the water, and space, where nothing weighs anything. */
const ROCKS: Partial<Record<Backdrop, number>> = { ocean: 0.09, space: 0.13 }
const HOLSTERED = 6    // how long, in s, before a gun only named goes off again; its sound always does
const BURST = 95       // how far apart, in ms, one going off again and again kicks
/** Into how many rows of flakes a phony word's gold is cut, and how many of them stay on. */
const FLAKES = 4
const HOLDS = 0.14
/** How many coins a till throws, and a stage's lights: where they hang and how they lean, how far they swing and how fast. */
const COINS = 9
const LIGHTS = [{ x: -2.1, lean: -21, wave: 6, time: 2300 }, { x: 0.2, lean: 3, wave: 9, time: 3100 }, { x: 2.3, lean: 23, wave: 7, time: 2700 }]
const FLASHES = 350    // the least from one muzzle's flash to the next, in ms: never more than three in a second
/** How long, in s, he dreams on after the last word of it, if nothing wakes him; how much slower everything behind goes
 *  meanwhile, and how much softer the lens kicks. */
const DREAMS = 6
/** ...and how far off, in s, what wakes him may be for him to dream on until it. */
const ASLEEP = 18
const DREAMY = 0.45
const MUFFLED = 0.35
const NIGHTMARE = '#8c1626'
/** "Slow": how fast what's moving goes then, how much faster it catches up after, and for how long, in ms. */
const DRAG = 0.18
const HURRY = 1.9
const CATCH = 850
/** "Stop": how long everything stands still, in ms, at the least and the most (it goes on as the next word lands), and how
 *  long it takes to get going again. */
const STANDS = [420, 850]
const SNAP = 380
/** How far, in ems, bass throws its word about at its hardest, and singing lifts its own at its loudest. */
const BOOMS = 0.075
const WAVES = 0.15
/** A clock's ticks round a word: how many take it once round, and how long each is, in ms; and how far it then rocks. */
const TICKS = 8
const TICKED = 150
const TOCK = 1.5
/** How far a word printed as a photo tilts, and how much of the lyrics their reflection shows. */
const TILT = 3.5
const SHEEN = 0.5
const BLUSH = 0.35     // how flushed a love that isn't at its fullest is left
const VOICES = 6       // how many of them whisper round a word
const AGAIN = 20       // how long, in s, before fire, rain or the sea comes back: a hook that says it ten times would wear it out
/** How long, in s, before each of these is at its fullest again (Cue.full), if it's only so now and then. */
const FULL: Partial<Record<Act, number>> = { nation: AGAIN, rock: AGAIN, love: AGAIN, purr: AGAIN, tick: AGAIN, halt: 6, photo: 4, jewel: 12 }
const BETWEEN = 3      // and before another of them takes its place
/** The globe behind the lyrics: how wide it is, in heights of the block, and how far behind them it stands at least, in sizes of the type. */
const GLOBE = { wide: 1.5, deep: 2.4 }
const PAID = /^\W*(?:cash|money|count\w*|bread|racks?|bands?|dollars?|euros?)\W*$/i
const BURNS = 2600     // how long, in ms, a cigarette's word takes to burn as far as it does
const ARROW = { wide: 1000, tall: 150 }
const AWAY = 0.26       // how much the words that back away from one alone still show
const SLANT = 0.55      // how far a crack leans from a word's top to its foot, in ems
const LEANS = 3500      // how long, in ms, the lens leans toward the pointer once that's still
/** The song drops when it's this much louder (dB) than it has been at any time in the last `CALM` seconds, for `SURE`
 *  seconds; `RISE` is how long the jump itself may take, and `APART` the least from one drop to the next. */
const JUMP = 4
const CALM = 2.3
const RISE = 0.3
const SURE = 0.07
const APART = 8
const LEAVES = 1500     // how long, in ms, each of the song's last words takes to rise away, and how long after the one before
const AFTER = 130
const LANDS = 240       // near enough how long, in ms, a word takes to come in (a slam lands as it's sung)
const EARS = { sensitivity: 0.5, smoothness: 0.5 }

// ---- how each word comes in ----

const LITTLE = new Set(['a', 'an', 'the', 'to', 'of', 'in', 'on', 'at', 'and', 'or', 'but', 'i', 'im', "i'm", 'i’m', 'you', 'me',
  'my', 'it', 'is', 'be', 'we', 'so', 'for', 'with', 'that', 'this', 'just', 'like', 'oh', 'yeah', 'uh'])

type Entrance = 'rise' | 'slam' | 'pour' | 'whip' | 'flip' | 'blinds' | 'zoom' | 'drive' | 'skid' | 'streak' | 'drift' | 'carry'
interface WordStyle { entrance: Entrance; accent: boolean; outline: boolean }
/** Sounds more than words: over and over they knock, but softly. */
const FILLER = /^(?:y+e+a+h+|ya+h?|a+y+|hey+|o+h+|uh+|u+h*huh|huh|w+h?oa+h?|wh?o+ah?|oo+h?|a+h+|m+h?m+|la|na|ohoh|okay|ok)$/
/** Moves a word on from where the pushes before this one left it. Told to stay, as a browser drops an animation that has
 *  run its course once a later one has too, though they add up. */
const push = (el: HTMLElement, frames: Keyframe[], timing: KeyframeAnimationOptions): void => el.animate(frames, { ...timing, composite: 'add' }).persist()
/** A box in another. */
const within = (el: HTMLElement): HTMLDivElement => { const inner = document.createElement('div'); el.appendChild(inner); return inner }
/** What a phrase is known by when it's sung again: its words alone. */
const keyOf = (words: readonly TimedWord[] | undefined): string => (words ?? []).map((w) => w.text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')).filter(Boolean).join(' ')
const isLittle = (word: string): boolean => LITTLE.has(word.toLowerCase().replace(/^[\p{P}]+|[\p{P}]+$/gu, ''))

const MASK = (1n << 64n) - 1n

function hashOf(text: string): bigint {
  let hash = 1469598103934665603n
  for (const byte of new TextEncoder().encode(text)) hash = ((hash ^ BigInt(byte)) * 1099511628211n) & MASK
  return hash
}

/** How a word comes in and how it's inked, as an editor would pick: the same word in the same place always gets the
 *  same. `place`: where it is in the song or, in a hook, in the hook. Juice's own name always slams. */
function pickStyle(word: string, index: number, count: number, place: number | string): WordStyle {
  if (isHisName(word)) return { entrance: 'slam', accent: true, outline: false }
  let seed = hashOf(`${place}:${word}`)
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
 *  floats from below, what spins on its edge, and a car from the side. */
const ENTERS: Partial<Record<Act, Entrance>> = { liquid: 'pour', fall: 'pour', float: 'rise', spin: 'flip', car: 'drive', skid: 'skid', scream: 'slam', halt: 'slam', eyes: 'rise', hush: 'rise', dream: 'rise', wake: 'rise', fast: 'streak', slow: 'rise', stiff: 'rise', jiggle: 'pour' }
/** Those that come in so even where the word would have slammed. */
const ALWAYS = new Set<Act>(['car', 'skid', 'halt', 'hush', 'dream', 'wake', 'fast', 'slow'])

/** A stretch of the song, in its seconds, he's asleep for: from a word of sleep or dreams until one of waking, or a while
 *  after the last of them. `dark`: a nightmare. */
interface Sleep { from: number; to: number; woken: boolean; dark: boolean }
export function sleepsIn(cues: readonly Cue[]): Sleep[] {
  const sleeps: Sleep[] = []
  cues.forEach(({ act, text, start, end }, i) => {
    if (act !== 'dream') return
    const last = sleeps[sleeps.length - 1], dark = isNightmare(text)
    const waking = cues.slice(i + 1).find((cue) => cue.act === 'wake' && cue.start < end + ASLEEP)
    const until = { to: waking?.start ?? end + DREAMS, woken: !!waking }
    if (last && start < last.to) Object.assign(last, until, { dark: last.dark || dark })
    else sleeps.push({ from: start, ...until, dark })
  })
  return sleeps
}

/** Which lines no gun goes off in, what's sung over them counted in. */
const quietIn = (lyrics: TimedLyrics): boolean[] => quietLines(lyrics.lines.map((line) => [line.text, ...(line.adlibs || []).map((adlib) => adlib.text)].join(' ')))
  .map((quiet, i) => quiet || !!lyrics.lines[i].quiet)

/** What each word of a line acts out; in a `quiet` one no gun goes off. */
function actsIn(texts: string[], quiet = false): (Act | undefined)[] {
  const together = actsTogether(texts)
  return texts.map((text, i) => (together.has(i) ? together.get(i) : actOf(text))).map((act) => (quiet && (act === 'shot' || act === 'blade' || act === 'cupid') ? undefined : act))
}

/** How loud the song is beside its usual self. */
type Mood = 'loud' | 'even' | 'quiet'
/** What a block is like: the size of its type, and the lens's radius (a smaller one bulges more). `lean`: the most it leans
 *  toward the pointer, in degrees. A loud one is so round that, leaning further with the camera's turn on top, it would
 *  hide the end of a full row. `turn`: how much further than that one the camera turns, and `push`, how much larger a kick
 *  makes it: what has no bulge to swell shows less of both. */
interface Shape { size: number; curve: number; lean: number; turn: number; push: number }
/** So round a lens that it's flat, all but. */
const FLAT = 30
/** ...by how loud the song is as it comes in, and the lens asked for (looks.ts). On the lens a row's last letters are squeezed to
 *  a third or less of their width, so it's kept for where the song is loud. The flatter, the wider a row is seen, and so
 *  the smaller the type is, or the adlibs would have no room beside it. */
const SHAPES: Record<Lens, Record<Mood, Shape>> = {
  auto: {
    loud: { size: 1.08, curve: 1, lean: 4.5, turn: 1, push: 0.03 },
    even: { size: 0.95, curve: 2.2, lean: 8, turn: 1.6, push: 0.04 },
    quiet: { size: 0.83, curve: FLAT, lean: 8, turn: 2.4, push: 0.04 },
  },
  off: {
    loud: { size: 0.89, curve: FLAT, lean: 8, turn: 2.4, push: 0.055 },
    even: { size: 0.85, curve: FLAT, lean: 8, turn: 2.4, push: 0.045 },
    quiet: { size: 0.8, curve: FLAT, lean: 8, turn: 2.4, push: 0.04 },
  },
  full: {
    loud: { size: 1.08, curve: 0.88, lean: 4.5, turn: 1, push: 0.03 },
    even: { size: 1, curve: 1, lean: 8, turn: 1, push: 0.03 },
    quiet: { size: 0.88, curve: 1.25, lean: 8, turn: 1, push: 0.03 },
  },
}
/** Among a loud block's plain words, how many slam in besides its last, and how hard beside that one. */
const MORE_SLAMS = 0.3
const LESSER = 0.6
/** How hard Juice's own name lands. */
const STAR = 1.7

/** How a block goes as the next one comes: `linger`, it stays in the distance behind it. `drift` is for a pause,
 *  `farewell` for the song's last words, and `knock` for a line said again at once, or broken off: back behind the next. */
type Exit = 'knock' | 'shatter' | 'fall' | 'dissolve' | 'linger' | 'drift' | 'farewell'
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
 *  as fire, as ice, as a glossy capsule of two colors, engraved as a banknote is, as a neon tube, as a phone's dark
 *  glass, bruised, or cut from a brand's cloth. 'fizz' is a liquid full of bubbles. */
type Look = 'plain' | 'liquid' | 'fizz' | 'flame' | 'frost' | 'pill' | 'cash' | 'neon' | 'screen' | 'warm' | 'magic' | 'bruise' | Brand
/** What moves inside such letters: the liquid's surface sloshing across, the fire's tongues running up, or a glint
 *  sweeping over ice, a capsule or gold; or a bruise spreading. `period`: how far one round of it goes; `tile`, the picture repeated; `under`, a CSS
 *  background that stays put behind it; `gems`, a jewel's facets that have the light, in sheets as wide as `round` before they repeat. */
interface Flow { kind: 'wave' | 'mirror' | 'rise' | 'glint' | 'stain'; period: number; tile?: string; under?: string; from?: Point; gems?: string[]; round?: number }

interface Art {
  picture: string; size: { width: number; height: number }; baseline: { x: number; y: number }
  /** How far down the box the letters begin and end, and where across their feet stand on the baseline (drops fall from them). */
  top?: number; foot?: number; feet?: number[]
  /** For a word whose digits turn over: the letters without their shadow, which would turn with them. */
  bare?: string
  /** For a word that stands as heavy as it's sung: what makes it heavier, one laid over the other. Without them it's at
   *  its thinnest. They take a while to draw, so that's left to `thicken`: one each time, and gone once it has them all. */
  heavy?: string[]
  thicken?: () => void
  /** For a neon word or a phone's, drawn unlit: it lit, laid over it. */
  lit?: string
  /** For a look with something moving inside: the letters alone, to show it through, and what moves. */
  mask?: string; flow?: Flow
}

/** A word as drawn: the commas, periods and quotes around it are left off (phrases still break on them first).
 *  A word that is only punctuation keeps it, and ! and ? stay. */
const shown = (text: string): string => text.replace(/^[\s,.;:…—–"“”‘()[\]-]+|[\s,.;:…—–"“”()[\]-]+$/g, '') || text

let penContext: CanvasRenderingContext2D | null = null

/** How far a strip goes on under the next, so nothing shows between them: one of the screen's own pixels. */
const lapOf = (): number => 1 / (window.devicePixelRatio || 1)
/** Where a word's picture `width` wide is cut into strips about `piece` wide. Each is an odd number of the screen's pixels,
 *  and so an even one with the pixel it goes on: the browser rounds a strip's box and its half to whole ones, and rounded,
 *  two strips would lie over each other by more or less than what's thinned for it (lap). */
export function cutsIn(width: number, piece: number): number[] {
  const count = Math.max(1, Math.ceil(width / piece)), one = lapOf(), cuts: number[] = []
  for (let i = 1, at = 0; i < count; i++) {
    at += 2 * Math.max(Math.round((i * width / count / one - at - 1) / 2), 0) + 1
    cuts.push(at * one)
  }
  return cuts
}
/** Thins what's see-through where two strips will lie over each other, so that the two together come to what was drawn: a
 *  glow twice over is a bright line down it at every cut. Letters are solid, and stay so. */
export function lap(g: CanvasRenderingContext2D, cuts: readonly number[], scale: number): void {
  for (const cut of cuts) {
    const from = cut * scale, to = (cut + lapOf()) * scale, x = Math.floor(from), wide = Math.ceil(to) - x
    const column = g.getImageData(x, 0, wide, g.canvas.height), { data } = column
    const over = Array.from({ length: wide }, (_, i) => Math.min(x + i + 1, to) - Math.max(x + i, from))
    for (let i = 3; i < data.length; i += 4) if (data[i] && data[i] < 255) data[i] = Math.round(255 * (1 - (1 - data[i] / 255) ** (1 / (1 + over[(i >> 2) % wide]))))
    g.putImageData(column, x, 0)
  }
}

/** Words already drawn, the most recently used last. Encoding a word's picture is the slow part of a new line, and
 *  songs (and the style picker's made-up lines) keep coming back to the same words in the same face, size and color. */
const drawn = new Map<string, Art>()
const DRAWN_MOST = 300

function drawWord(text: string, key: string, size: number, inkColor: RGB, outline: boolean, piece: number, look: Look = 'plain', glow: string | null = null, turning = false, weighs = false): Art {
  const id = JSON.stringify([text, key, size, inkColor, outline, piece, look, glow, turning, weighs, window.devicePixelRatio || 1])
  let art = drawn.get(id)
  if (art) drawn.delete(id)
  else art = paintWord(text, key, size, inkColor, outline, piece, look, glow, turning, weighs)
  drawn.set(id, art)
  if (drawn.size > DRAWN_MOST) drawn.delete(drawn.keys().next().value!)
  return art
}

/** A word drawn once: its letters with a soft shadow under them. (The blur a word comes in from is the strips' own
 *  filter, in enter.) In a look of its own the letters are the glass the liquid fills, embers under the fire, or the
 *  ice itself, and the letters alone are drawn again to show what moves inside them through. `glow`: a color for a
 *  plain word to glow in. `turning`: its letters are wanted without their shadow too.
 *  `weighs`: it stands as heavy as it's sung, so it's drawn thin, with what makes it heavy apart. `piece`: how wide it's
 *  going to be cut (cutsIn). */
function paintWord(text: string, key: string, size: number, inkColor: RGB, outline: boolean, piece: number, look: Look, glow: string | null, turning: boolean, weighs: boolean): Art {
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
  const stroke = (g: CanvasRenderingContext2D): void => { g.lineWidth = (weighs ? 0.034 : 0.045) * size; g.lineJoin = 'round'; g.strokeStyle = cssColor(inkColor); g.strokeText(text, margin, line) }
  // Plain letters shaved all round, off the page: on it, their shadow would go too.
  const slim = weighs && look === 'plain' && !outline ? slimOf(key) * size : 0
  const shaved = slim ? sheet() : null
  if (shaved) {
    shaved.fillStyle = cssColor(inkColor)
    shaved.fillText(text, margin, line)
    shaved.globalCompositeOperation = 'destination-out'
    shaved.lineWidth = slim
    shaved.lineJoin = 'round'
    shaved.strokeText(text, margin, line)
  }
  const letter = (g: CanvasRenderingContext2D): void => {
    if (shaved) { g.drawImage(shaved.canvas, 0, 0, box.width, box.height); return }
    if (look === 'neon') tube(g, text, margin, line, size, inkColor, false)
    else if (look !== 'plain') { g.fillStyle = glassOf(g, look, inkColor, top, line, size); g.fillText(text, margin, line) }
    else if (outline) stroke(g)
    else { g.fillStyle = cssColor(inkColor); g.fillText(text, margin, line) }
  }
  letter(g)
  if (glow && look === 'plain') {
    // Over the dark shadow that keeps it readable, and under the letters drawn again.
    g.shadowColor = glow
    g.shadowBlur = 0.26 * size * scale
    g.shadowOffsetY = 0
    letter(g)
  }
  if (look === 'liquid' || look === 'fizz' || look === 'frost' || look === 'pill') {
    // The rim catching the light.
    g.shadowColor = 'transparent'
    g.lineWidth = 0.022 * size
    g.strokeStyle = look === 'frost' ? 'rgba(255, 255, 255, 0.6)' : look === 'pill' ? 'rgba(255, 255, 255, 0.45)' : cssColor(mix(inkColor, WHITE, 0.5), 0.75)
    g.strokeText(text, margin, line)
  }
  if (look === 'cash') {
    // Engraved: fine waving lines across the letters, and a dark edge.
    g.save()
    g.globalCompositeOperation = 'source-atop'
    g.shadowColor = 'transparent'
    g.strokeStyle = 'rgba(12, 72, 42, 0.42)'
    g.lineWidth = 0.013 * size
    for (let y = top - 0.05 * size; y < box.height; y += 0.055 * size) {
      g.beginPath()
      for (let x = 0; x <= box.width; x += 0.04 * size) g.lineTo(x, y + 0.022 * size * Math.sin(x / (0.09 * size)))
      g.stroke()
    }
    g.restore()
    g.shadowColor = 'transparent'
    g.lineWidth = 0.024 * size
    g.lineJoin = 'round'
    g.strokeStyle = '#14522f'
    g.strokeText(text, margin, line)
  }
  const cloth = clothOf(look)
  if (cloth) {
    // The cloth on the letters alone, not on their shadow; then its edge, the dark side first.
    const cut = sheet()
    cut.fillText(text, margin, line)
    cut.globalCompositeOperation = 'source-in'
    const bolt = sheet()
    cloth.weave(bolt, size, line, box.width, box.height)
    cut.drawImage(bolt.canvas, 0, 0, box.width, box.height)
    g.shadowColor = 'transparent'
    g.drawImage(cut.canvas, 0, 0, box.width, box.height)
    g.lineJoin = 'round'
    for (const [color, wide] of [[cloth.edge[0], cloth.jewel ? 0.045 : 0.062], [cloth.edge[1], cloth.jewel ? 0.018 : 0.034]] as const) {
      g.strokeStyle = color
      g.lineWidth = wide * size
      g.strokeText(text, margin, line)
    }
  }
  if (look === 'screen') {
    // The phone's metal rim.
    g.shadowColor = 'transparent'
    g.lineJoin = 'round'
    for (const [color, wide] of [['#3c414b', 0.06], ['#a9b0bd', 0.03]] as const) {
      g.strokeStyle = color
      g.lineWidth = wide * size
      g.strokeText(text, margin, line)
    }
  }
  if (look === 'pill') {
    // The shine along a capsule's top.
    g.save()
    g.globalCompositeOperation = 'source-atop'
    const tall = line - top, shine = g.createLinearGradient(0, top + 0.08 * tall, 0, top + 0.34 * tall)
    shine.addColorStop(0, 'rgba(255, 255, 255, 0.65)')
    shine.addColorStop(1, 'rgba(255, 255, 255, 0)')
    g.fillStyle = shine
    g.fillRect(0, top + 0.08 * tall, box.width, 0.26 * tall)
    g.restore()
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
  const letters = [...text], cuts = turning ? letters.slice(1).map((_, i) => margin + penContext!.measureText(letters.slice(0, i + 1).join('')).width) : cutsIn(box.width, piece)
  lap(g, cuts, scale)
  const art: Art = { picture: g.canvas.toDataURL(), size: box, baseline: { x: margin, y: margin + descent }, top, foot: line + (m.actualBoundingBoxDescent || 0) }
  if (turning) {
    const clean = sheet()
    letter(clean)
    art.bare = clean.canvas.toDataURL()
  }
  const feet = (sheet: CanvasRenderingContext2D): number[] => feetOf(sheet, line - 0.04 * size, scale, size)
  if (look === 'neon' || look === 'screen' || look === 'warm' || look === 'magic') {
    const lamp = sheet()
    if (look === 'neon') tube(lamp, text, margin, line, size, inkColor, true, scale)
    else if (look === 'warm' || look === 'magic') flushed(lamp, text, margin, top, line, size, scale, look)
    else screen(lamp, text, margin, top, line, size, scale)
    lap(lamp, cuts, scale)
    art.lit = lamp.canvas.toDataURL()
  }
  const whole = (art: Art): Art => {
    if (weighs) art.thicken = () => {
      const heavy = art.heavy ??= []
      heavy.push(heavier(sheet(), text, margin, line, size, look, outline, inkColor, (heavy.length + 1) / WEIGHTS))
      if (heavy.length === WEIGHTS) delete art.thicken
    }
    return art
  }
  if ((look === 'plain' && !outline) || look === 'neon' || look === 'screen' || look === 'warm' || look === 'magic') return whole({ ...art, feet: feet(g) })
  // The glass is see-through, and an outline stands on both its edges: the letters alone say where they stand.
  const alone = sheet()
  alone.fillStyle = '#fff'
  alone.fillText(text, margin, line)
  if (look === 'plain') return whole({ ...art, feet: feet(alone) })
  return whole({ ...art, feet: feet(alone), mask: alone.canvas.toDataURL(), flow: look === 'bruise' ? bruise(box.width, box.height, margin, top, line, size) : flowOf(look, inkColor, size, box.height, line) })
}

/** A phone's screen lit, in a word's shape: its wallpaper, glowing, and the light along the glass. */
function screen(g: CanvasRenderingContext2D, text: string, margin: number, top: number, line: number, size: number, scale: number): void {
  const paper = g.createLinearGradient(0, top - 0.05 * size, 0.25 * size, line + 0.1 * size)
  for (const [at, color] of [[0, '#9be8ff'], [0.35, '#6aa5ff'], [0.68, '#b38cff'], [1, '#ff9fce']] as const) paper.addColorStop(at, color)
  g.fillStyle = paper
  g.shadowColor = 'rgba(120, 180, 255, 0.9)'
  g.shadowBlur = 0.24 * size * scale
  g.fillText(text, margin, line)
  g.shadowBlur = 0
  g.shadowColor = 'transparent'
  g.save()
  g.globalCompositeOperation = 'source-atop'
  const shine = g.createLinearGradient(0, top, 0.5 * size, top + 0.7 * size)
  shine.addColorStop(0, 'rgba(255, 255, 255, 0.7)')
  shine.addColorStop(0.55, 'rgba(255, 255, 255, 0.08)')
  g.fillStyle = shine
  g.fillRect(0, 0, g.canvas.width, g.canvas.height)
  g.restore()
  g.lineJoin = 'round'
  g.lineWidth = 0.02 * size
  g.strokeStyle = 'rgba(255, 255, 255, 0.85)'
  g.strokeText(text, margin, line)
}

/** A bruise over a word `width` by `height`, letters from `top` to `line`: purple nearly to black in its middle, red round
 *  that, and yellow and green where it's fading. It spreads from its middle. */
function bruise(width: number, height: number, margin: number, top: number, line: number, size: number): Flow {
  const long = width - 2 * margin, middle = { x: margin + 0.56 * long, y: (top + line) / 2 + 0.06 * size }
  const picture = tile(['bruise', width, height, top, line], width, height, (g) => {
    const random = seeded(Math.round(width * 7))
    const blot = (x: number, y: number, rx: number, ry: number, stops: [number, string][]): void => {
      const color = g.createRadialGradient(0, 0, 0, 0, 0, 1)
      for (const [at, tint] of stops) color.addColorStop(at, tint)
      g.save()
      g.translate(x, y)
      g.scale(rx, ry)
      g.fillStyle = color
      g.beginPath()
      g.arc(0, 0, 1, 0, 2 * Math.PI)
      g.fill()
      g.restore()
    }
    blot(middle.x, middle.y, 0.62 * long + 0.1 * size, 0.62 * size, [[0, 'rgba(176, 160, 40, 0.75)'], [0.6, 'rgba(150, 150, 60, 0.6)'], [1, 'rgba(150, 160, 70, 0)']])
    blot(middle.x, middle.y, 0.5 * long + 0.05 * size, 0.5 * size, [[0, 'rgba(120, 26, 70, 0.95)'], [0.55, 'rgba(134, 40, 90, 0.85)'], [1, 'rgba(140, 60, 100, 0)']])
    for (let i = 0; i < Math.max(Math.round(2.4 * long / size), 3); i++) {
      blot(middle.x + (random() - 0.5) * 0.75 * long, middle.y + (random() - 0.5) * 0.5 * size, (0.2 + 0.22 * random()) * size, (0.16 + 0.18 * random()) * size,
        [[0, 'rgba(44, 12, 74, 0.95)'], [0.5, 'rgba(76, 24, 104, 0.8)'], [1, 'rgba(110, 40, 120, 0)']])
    }
  })
  return { kind: 'stain', period: 0, tile: picture, from: middle }
}

/** A word bent out of glass tube, in ink's color: `lit`, white-hot in the middle and glowing round it. */
function tube(g: CanvasRenderingContext2D, text: string, margin: number, line: number, size: number, ink: RGB, lit: boolean, scale = 1): void {
  g.lineJoin = 'round'
  const draw = (color: string, wide: number, glow = 0): void => {
    g.strokeStyle = color
    g.lineWidth = wide * size
    if (lit) { g.shadowColor = cssColor(ink); g.shadowBlur = glow * size * scale }
    g.strokeText(text, margin, line)
  }
  if (!lit) { g.fillStyle = 'rgba(10, 10, 16, 0.5)'; g.fillText(text, margin, line); draw(cssColor(mix(ink, [0.25, 0.25, 0.3], 0.6)), 0.05); return }
  g.fillStyle = cssColor(ink, 0.22)
  g.fillText(text, margin, line)
  for (const glow of [0.28, 0.28, 0.1]) draw(cssColor(ink), 0.06, glow)
  draw(cssColor(mix(ink, WHITE, 0.88)), 0.026)
}

/** How much wider a word sung its loudest stands than its letters are, in ems, off both sides together. */
const HEAVY = 0.066
/** How many steps heavier than its thinnest a word can stand. It's always at a whole one, but while it goes from one to
 *  the next: half seen, a step is a halo round the letters. */
const WEIGHTS = 3
/** Where a word stands before it's sung. */
const REST = Math.round(EVEN * WEIGHTS)

/** What makes a word heavier, `share` of the way to its heaviest: plain letters drawn again with a wide edge or, round letters filled with something, a
 *  wider rim of their own that leaves them as they are. */
function heavier(g: CanvasRenderingContext2D, text: string, margin: number, line: number, size: number, look: Look, outline: boolean, ink: RGB, share: number): string {
  const plain = look === 'plain'
  g.lineJoin = 'round'
  g.strokeStyle = g.fillStyle = plain || look === 'bruise' ? cssColor(ink) : clothOf(look)?.edge[0] ?? (look === 'cash' ? '#14522f' : look === 'flame' ? '#ff9a3c' : look === 'frost' ? '#d6f4ff' : cssColor(mix(ink, WHITE, 0.3)))
  // Plain letters start from what was shaved off them: the first step is as good as their own weight.
  g.lineWidth = (outline ? 0.034 + HEAVY * share : clothOf(look) ? (clothOf(look)!.jewel ? 0.045 : 0.062) + HEAVY * share : plain ? HEAVY * (share - 1 / WEIGHTS) * 1.3 + 0.004 : HEAVY * share) * size
  g.strokeText(text, margin, line)
  if (plain && !outline) g.fillText(text, margin, line)
  else if (!plain) {
    g.globalCompositeOperation = 'destination-out'
    g.lineWidth = (clothOf(look)?.jewel ? 0.038 : clothOf(look) ? 0.055 : 0.01) * size
    g.strokeText(text, margin, line)
    g.fillText(text, margin, line)
  }
  return g.canvas.toDataURL()
}

const slims = new Map<string, number>()
/** How much can be shaved off a face's letters, in ems off both sides together, with nothing of them lost: a face
 *  with hairlines loses too much of itself, and isn't. */
function slimOf(key: string): number {
  const known = slims.get(key)
  if (known != null) return known
  const size = 60, canvas = document.createElement('canvas')
  canvas.width = 4 * size
  canvas.height = 2 * size
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  g.font = faceCSS(key, size)
  g.lineJoin = 'round'
  const ink = (): number => {
    const { data } = g.getImageData(0, 0, canvas.width, canvas.height)
    let sum = 0
    for (let i = 3; i < data.length; i += 4) sum += data[i]
    return sum
  }
  const left = (slim: number): number => {
    g.clearRect(0, 0, canvas.width, canvas.height)
    g.globalCompositeOperation = 'source-over'
    g.fillText('neat', 0.3 * size, 1.3 * size)
    const whole = ink()
    g.globalCompositeOperation = 'destination-out'
    g.lineWidth = slim * size
    g.strokeText('neat', 0.3 * size, 1.3 * size)
    return whole ? ink() / whole : 0
  }
  const slim = [0.03, 0.02, 0.012].find((slim) => left(slim) > 0.78) ?? 0
  slims.set(key, slim)
  return slim
}

/** `a` turned `amount` of the way to `b`. */
const mix = (a: RGB, b: RGB, amount: number): RGB => a.map((v, i) => v + (b[i] - v) * amount) as RGB
const WHITE: RGB = [1, 1, 1], BLACK: RGB = [0, 0, 0]

/** What a look's letters are filled with: the empty glass the liquid fills, embers under the fire, the ice, a
 *  capsule's two halves, or a banknote's green; under a brand's cloth, its dark edge. */
function glassOf(g: CanvasRenderingContext2D, look: Look, ink: RGB, top: number, line: number, size: number): string | CanvasGradient {
  if (look === 'liquid' || look === 'fizz') return cssColor(mix(ink, BLACK, 0.55), 0.68)
  const cloth = clothOf(look)
  if (cloth) return cloth.edge[0]
  if (look === 'bruise' || look === 'warm' || look === 'magic') return cssColor(ink)
  if (look === 'screen') return '#141821'
  if (look === 'pill') {
    // The colored half over the white one, with the seam between.
    const halves = g.createLinearGradient(0, top, 0, line)
    const parts: [number, string][] = [[0, cssColor(mix(ink, WHITE, 0.2))], [0.46, cssColor(ink)], [0.5, cssColor(mix(ink, BLACK, 0.4))], [0.53, '#ffffff'], [1, '#d3d9e6']]
    for (const [at, color] of parts) halves.addColorStop(at, color)
    return halves
  }
  const fill = g.createLinearGradient(0, top, 0, line + 0.25 * size)
  const stops: [number, string][] = look === 'flame'
    ? [[0, '#3a0800'], [0.8, '#7a1800'], [1, '#5a1000']]
    : look === 'cash' ? [[0, '#e6f7d2'], [0.5, '#a3dda4'], [1, '#5bb57a']]
    : [[0, '#ffffff'], [0.45, '#d6f4ff'], [0.8, '#86cff2'], [1, '#5fb4e6']]
  for (const [at, color] of stops) fill.addColorStop(at, color)
  return fill
}

/** A fang, the left one: its outer side bowed, its inner one nearly straight, down to a point. */
const fangDrawn = (): string => tile(['fang'], 60, 126, (g) => {
  g.beginPath()
  g.moveTo(5, 4)
  g.bezierCurveTo(2, 56, 16, 96, 42, 122)
  g.bezierCurveTo(44, 84, 56, 46, 55, 4)
  g.closePath()
  const ivory = g.createLinearGradient(0, 0, 60, 0)
  for (const [at, color] of [[0, '#c9bfa8'], [0.35, '#fffdf4'], [0.7, '#f1ead8'], [1, '#b7aa90']] as const) ivory.addColorStop(at, color)
  g.fillStyle = ivory
  g.fill()
  g.lineWidth = 2.5
  g.strokeStyle = 'rgba(52, 34, 26, 0.7)'
  g.stroke()
})

/** A tear: round below and drawn to a point above, clear, with the light in it. Or, `red`, a drop of blood. */
const tearDrawn = (red = false): string => tile(['tear', red], 58, 84, (g) => {
  const shape = (): void => {
    g.beginPath()
    g.moveTo(29, 3)
    g.bezierCurveTo(33, 22, 54, 34, 54, 55)
    g.bezierCurveTo(54, 71, 43, 81, 29, 81)
    g.bezierCurveTo(15, 81, 4, 71, 4, 55)
    g.bezierCurveTo(4, 34, 25, 22, 29, 3)
    g.closePath()
  }
  const water = g.createLinearGradient(0, 3, 0, 81)
  for (const [at, clear, blood] of [[0, '#e9f8ff', '#e0313b'], [0.45, '#8fd3fb', '#b30d18'], [0.8, '#4aaef0', '#7c040d'], [1, '#9fe0ff', '#c01722']] as const) water.addColorStop(at, red ? blood : clear)
  shape()
  g.fillStyle = water
  g.fill()
  g.lineWidth = 3
  g.strokeStyle = red ? 'rgba(60, 0, 6, 0.75)' : 'rgba(24, 92, 158, 0.75)'
  g.stroke()
  g.fillStyle = `rgba(255, 255, 255, ${red ? 0.6 : 0.95})`
  g.beginPath()
  g.ellipse(18, 50, 5, 11, 0.35, 0, 2 * Math.PI)
  g.fill()
  g.beginPath()
  g.ellipse(39, 69, 6, 3, -0.6, 0, 2 * Math.PI)
  g.fill()
})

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

/** A word flushed with love: rose, lighter where the light falls, and warm all round. */
function flushed(g: CanvasRenderingContext2D, text: string, margin: number, top: number, line: number, size: number, scale: number, look: 'warm' | 'magic'): void {
  const rose = g.createLinearGradient(0, top, 0, line + 0.1 * size)
  for (const [at, color] of [[0, look === 'warm' ? '#fff0f3' : '#fdf7ff'], [0.45, look === 'warm' ? '#ffb3c4' : '#d8b4ff'], [1, look === 'warm' ? '#ff5f86' : '#8b54ff']] as const) rose.addColorStop(at, color)
  g.fillStyle = rose
  g.shadowColor = look === 'warm' ? 'rgba(255, 70, 115, 0.85)' : 'rgba(146, 72, 255, 0.95)'
  g.shadowBlur = 0.3 * size * scale
  g.fillText(text, margin, line)
}

/** The soft heart of light behind a love at its fullest. */
const heartDrawn = (): string => tile(['heart'], 220, 200, (g) => {
  const glow = g.createRadialGradient(110, 92, 6, 110, 100, 105)
  glow.addColorStop(0, 'rgba(255, 120, 150, 0.95)')
  glow.addColorStop(0.6, 'rgba(250, 60, 105, 0.8)')
  glow.addColorStop(1, 'rgba(225, 30, 85, 0.55)')
  g.filter = 'blur(9px)'
  g.fillStyle = glow
  g.beginPath()
  g.moveTo(110, 172)
  g.bezierCurveTo(20, 112, 22, 34, 68, 30)
  g.bezierCurveTo(92, 28, 106, 44, 110, 62)
  g.bezierCurveTo(114, 44, 128, 28, 152, 30)
  g.bezierCurveTo(198, 34, 200, 112, 110, 172)
  g.fill()
})

/** How tall a letter stands in the face `key` at `size`. */
function tallOf(letter: string, key: string, size: number): number {
  penContext ??= document.createElement('canvas').getContext('2d')!
  penContext.font = faceCSS(key, size)
  return penContext.measureText(letter).actualBoundingBoxAscent || 0.5 * size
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

/** Where a chain (goldChain) has its pendant's middle, and how wide that is from there, in ems. */
const PENDANT = { down: 0.16, wide: 0.115 }
/** A gold chain hung between `from` and `to` across a picture `width` wide, `deep` at its lowest, its links lying along
 *  it, a diamond set in each, with one far larger in a pendant in the middle; `twice`, a shorter one inside it. In ems of `size`. */
function goldChain(g: CanvasRenderingContext2D, from: number, to: number, deep: number, size: number, twice: boolean): void {
  const hang = (a: number, b: number, low: number, medallion: boolean): void => {
    const at = (t: number): Point => ({ x: a + (b - a) * t, y: 0.05 * size + low * 4 * t * (1 - t) })
    const link = 0.085 * size, links: { x: number; y: number; turn: number }[] = []
    let last = at(0), gone = 0
    for (let i = 1; i <= 400; i++) {
      const p = at(i / 400), step = Math.hypot(p.x - last.x, p.y - last.y)
      gone += step
      if (gone >= link) { links.push({ ...p, turn: Math.atan2(p.y - last.y, p.x - last.x) }); gone = 0 }
      last = p
    }
    // Each in three strokes: its dark edge, the gold, and the light along its top.
    links.forEach(({ x, y, turn }, i) => {
      for (const [color, wide, lit] of [['#5c3d05', 0.05, false], ['#e3a81f', 0.032, false], ['#fff2b0', 0.012, true]] as const) {
        g.strokeStyle = color
        g.lineWidth = wide * size
        g.beginPath()
        if (lit) g.ellipse(x, y - 0.006 * size, 0.6 * link, 0.36 * link, turn + (i % 2 ? 0.25 : -0.25), Math.PI * 1.05, Math.PI * 1.7)
        else g.ellipse(x, y, 0.62 * link, 0.38 * link, turn + (i % 2 ? 0.25 : -0.25), 0, 2 * Math.PI)
        g.stroke()
      }
    })
    links.forEach(({ x, y }, i) => stone(g, x, y, 0.4 * link, (i * 0.618) % 1))
    if (!medallion) return
    const { x } = at(0.5), y = low + PENDANT.down * size, r = PENDANT.wide * size
    const face = g.createRadialGradient(x - 0.35 * r, y - 0.4 * r, 0.1 * r, x, y, r)
    face.addColorStop(0, '#fff6c4')
    face.addColorStop(0.45, '#f0bd3a')
    face.addColorStop(1, '#a06c0c')
    g.beginPath()
    g.arc(x, y, r, 0, 2 * Math.PI)
    g.fillStyle = face
    g.fill()
    g.lineWidth = 0.02 * size
    g.strokeStyle = '#5c3d05'
    g.stroke()
    g.shadowColor = 'transparent'
    stone(g, x, y, 0.78 * r, 0.4)
  }
  g.shadowColor = 'rgba(0, 0, 0, 0.45)'
  g.shadowBlur = 0.06 * size
  g.shadowOffsetY = 0.03 * size
  if (twice) { const inset = 0.1 * (to - from); hang(from + inset, to - inset, 0.55 * deep, false) }
  hang(from, to, deep, true)
}

/** What moves inside a look's letters (see Flow). */
/** What polished metal shows of the world round it: a pale sky deepening down to a hard, dark horizon that swells and dips
 *  as the metal curves, the ground lit again under it, and here and there a lamp. Its two ends meet, so it can go round. */
function mirror(g: CanvasRenderingContext2D, size: number, wide: number, height: number, line: number): void {
  const top = line - 0.78 * size, tall = 1.05 * size, step = size / 40
  for (let x = 0; x < wide; x += step) {
    const a = 2 * Math.PI * x / wide, horizon = 0.5 + 0.075 * Math.sin(2 * a) + 0.05 * Math.sin(5 * a + 1) + 0.025 * Math.sin(9 * a + 2)
    const down = g.createLinearGradient(0, top, 0, top + tall)
    for (const [at, color] of [[0, '#5f7d9c'], [0.3 * horizon, '#dcecfa'], [0.62 * horizon, '#ffffff'], [0.86 * horizon, '#8fb0d0'], [horizon, '#46617e'], [horizon + 0.012, '#07090d'], [horizon + 0.12, '#1d232c'], [horizon + 0.24, '#8d8f94'], [horizon + 0.33, '#fffaf0'], [1, '#6d7681']] as const) down.addColorStop(Math.min(at, 1), color)
    g.fillStyle = down
    g.fillRect(x, 0, step + 0.6, height)
  }
  for (const [at, broad] of [[0.18, 0.09], [0.24, 0.025], [0.67, 0.13]] as const) {
    const lamp = g.createLinearGradient((at - broad / 2) * wide, 0, (at + broad / 2) * wide, 0)
    for (const [stop, seen] of [[0, 0], [0.35, 0.85], [0.65, 0.85], [1, 0]] as const) lamp.addColorStop(stop, `rgba(255, 255, 255, ${seen})`)
    g.fillStyle = lamp
    g.fillRect((at - broad / 2) * wide, 0, broad * wide, height)
  }
}

function flowOf(look: Look, ink: RGB, size: number, height: number, line: number): Flow | undefined {
  if (clothOf(look)?.treat || clothOf(look)?.blade || clothOf(look)?.phony || clothOf(look)?.cig) return undefined
  if (look === 'chrome') { const wide = Math.round(3 * size); return { kind: 'mirror', period: wide, tile: tile(['mirror', wide, height, line], wide, height, (g) => mirror(g, size, wide, height, line)) } }
  const jewel = clothOf(look)?.jewel, round = jewel && roundOf(jewel, size)
  if (jewel && round) return { kind: 'glint', period: 0.9 * size, round, gems: Array.from({ length: SHEETS }, (_, n) => tile(['gems', jewel, n, size, height, line], round, height, (g) => jeweled(g, jewel, size, line, round, height, n))) }
  if (look === 'frost' || look === 'pill' || look === 'cash' || clothOf(look)) return { kind: 'glint', period: 0.9 * size }
  if (look === 'flame') {
    const side = Math.round(0.9 * size), top = line - 0.75 * size
    return { kind: 'rise', period: side, tile: tile(['fire', side], side, side, (g) => fireTongues(g, side)),
      under: `linear-gradient(180deg, #d4200c ${top}px, #ff6a00 ${top + 0.35 * size}px, #ffb52e ${line - 0.15 * size}px, #fff1b0 ${line + 0.1 * size}px)` }
  }
  const period = Math.round(1.3 * size)
  return { kind: 'wave', period, tile: tile([look, ink, size, height, line], period, height, (g) => liquid(g, ink, size, period, height, line, look === 'fizz')) }
}

/** One length of liquid, to repeat across a word: its surface a little under the letters' tops, rippling and catching
 *  the light, lighter near the top and deeper below, with a few bubbles in it. A dark one (blood) is thick: it only
 *  brightens toward the top, where white would turn it to milk, and has no bubbles, unless it's `fizzy` (cola). */
function liquid(g: CanvasRenderingContext2D, ink: RGB, size: number, period: number, height: number, line: number, fizzy = false): void {
  const surface = line - 0.42 * size, swell = 0.035 * size
  const thick = ink[0] + ink[1] + ink[2] < 0.9, light: RGB = thick ? [Math.min(1.4 * ink[0], 1), Math.min(1.4 * ink[1], 1), Math.min(1.4 * ink[2], 1)] : mix(ink, WHITE, 0.45)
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
  body.addColorStop(0, cssColor(light))
  body.addColorStop(Math.min(Math.max((line - surface + swell) / (height - surface + swell), 0.05), 0.95), cssColor(ink))
  body.addColorStop(1, cssColor(mix(ink, BLACK, 0.45)))
  g.fillStyle = body
  g.fill()
  edge()
  g.strokeStyle = thick ? cssColor(mix(light, WHITE, 0.5), 0.8) : 'rgba(255, 255, 255, 0.8)'
  g.lineWidth = 0.022 * size
  g.stroke()
  g.save()
  g.translate(0, 0.1 * size)
  edge()
  g.strokeStyle = `rgba(255, 255, 255, ${thick ? 0.07 : 0.16})`
  g.lineWidth = 0.06 * size
  g.stroke()
  g.restore()
  if (thick && !fizzy) return
  const random = seeded(period)
  for (let i = 0; i < (fizzy ? 22 : 4); i++) {
    const r = (fizzy ? 0.009 + 0.017 * random() : 0.015 + 0.02 * random()) * size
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

export interface Cue {
  text: string; start: number; end: number; page: number; row: number; rows: number; x: number; shrink: number; style: WordStyle; color?: string; held: number
  /** How far over the foot of the box it stands, where its rows aren't all of a size (compose.ts). */
  foot?: number
  /** What the word acts out, and how its letters are filled for it. */
  act?: Act; look: Look
  /** What it puts behind the lyrics. */
  backdrop?: { kind: Backdrop; color?: string }
  /** In a hook, a phrase the song comes back to: a number of its own for each word there, the same every time. */
  hook?: { seed: number }
  /** In a list, which of its items the word is of and how many there are; `ends`, it's the item's last word. */
  item?: { number: number; count: number; ends: boolean }
  /** In one of several phrases built the same way: whether it's one of the words that stay the same, and then how far over
   *  it is from where it stood in the row before. */
  alike?: { same: boolean; over: number }
  /** Of a word said over and over, which time this is and of how many; those before it go back and down, or up (-1). */
  over?: { number: number; count: number; way: 1 | -1 }
  /** Its line knocks the one before it back: it says that again, or cuts it off. */
  knocks?: true
  /** What it does at its fullest, as not every one is: love, time, a stop, a photo (FULL). */
  full?: boolean
  /** How the eyes in it are. */
  eyes?: Eyes
  /** A country in a line about money: its own comes off the word. */
  cash?: true
}
/** Words sung in one breath, or a list: then where each of its items begins. `over`: where in it a word begins that's said
 *  over and over to its end. `alike`: it's one of several built the same way, which share a block, a row each. */
type Phrase = TimedWord[] & { items?: number[]; over?: number; alike?: Alike }
/** Which row of how many in its block a phrase has, which of its words are the ones that stay the same, and where across the
 *  box each word starts and how large it's set. */
interface Alike { row: number; rows: number; frame: boolean[]; places: { x: number; share: number }[] }
interface Point { x: number; y: number }
/** A strip of a word, with where it stands kept beside it. */
type Strip = HTMLDivElement & { _spot: Point; _word: Point; _seed: number; _final: string; _flow?: HTMLDivElement; _nine?: HTMLDivElement; _shade?: HTMLDivElement
  /** For a word that comes apart: where the word begins in the strip, the strip's part of it whole, and in bits. */
  _left: number; _heavy?: HTMLDivElement[]; _lit?: HTMLDivElement; _chain?: HTMLDivElement; _gems?: HTMLDivElement[]; _flares?: HTMLDivElement[]; _powder?: HTMLDivElement; _solid?: HTMLDivElement; _bits?: Bit[]
  /** For an eye: what looks about in it. */
  _iris?: HTMLDivElement }
/** A bit of a word, with where it's to go (px and degrees) if it's a broken piece. */
type Bit = HTMLDivElement & { _to?: { x: number; y: number; turn: number } }
type Move = (el: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) => void

/** The colors fire, ice and gold have in an adlib, whose letters aren't filled or hung with them. */
const ADLIB_INK: Partial<Record<Act, string>> = { flame: '#ff9a3c', frost: '#bfeaff', jewel: '#dff3ff', cash: '#8fdc9c', chain: '#f0c04a', shot: '#ffd98a', light: '#fff2a8', out: '#fff2a8', dark: '#8f97b8', night: '#b9c4f2', dream: '#d9c8ff', phone: '#9ecbff', tears: '#a9dcff', pain: '#c79ae0', love: '#ff9db4', cupid: '#ff9db4', purr: '#ff8fb0', holy: '#ffe9a8', mirror: '#dfe9f2', rock: '#ff9a7a', magic: '#cfa8ff', bite: '#ff7373' }
/** What an adlib's word does for each act, small beside the block's: it's left at the last frame. */
const ADLIB_MOVES: Partial<Record<Act, { frames: Keyframe[]; duration: number; times?: number }>> = {
  liquid: { duration: 1600, frames: [{ translate: '0 0' }, { translate: '0 -0.08em' }, { translate: '0 0.08em' }, { translate: '0 0' }] },
  pill: { duration: 1900, frames: [{ rotate: '0deg' }, { rotate: '-7deg' }, { rotate: '7deg' }, { rotate: '0deg' }] },
  flame: { duration: 260, times: 5, frames: [{ scale: '1 1' }, { scale: '1 1.14' }, { scale: '1 1' }] },
  frost: { duration: 90, times: 4, frames: [{ translate: '0 0' }, { translate: '0.04em 0' }, { translate: '-0.04em 0' }, { translate: '0 0' }] },
  jewel: { duration: 800, times: 2, frames: [{ textShadow: '0 0 0 rgba(255, 255, 255, 0)', scale: '1' }, { textShadow: '0 0 0.45em rgba(235, 247, 255, 0.95)', scale: '1.08', offset: 0.35 }, { textShadow: '0 0 0 rgba(255, 255, 255, 0)', scale: '1' }] },
  tears: { duration: 1100, frames: [{ translate: '0 0' }, { translate: '0 0.3em' }] },
  drip: { duration: 1100, frames: [{ translate: '0 0' }, { translate: '0 0.3em' }] },
  float: { duration: 1100, frames: [{ translate: '0 0' }, { translate: '0 -0.45em' }] },
  fall: { duration: 600, frames: [{ translate: '0 0' }, { translate: '0 0.5em', offset: 0.55 }, { translate: '0 0.3em', offset: 0.78 }, { translate: '0 0.4em' }] },
  spin: { duration: 760, frames: [{ rotate: 'y 0deg' }, { rotate: 'y 360deg' }] },
  purr: { duration: 2200, frames: [{ translate: '0 0' }, { translate: '0.06em 0', offset: 0.25 }, { translate: '0 0', offset: 0.5 }, { translate: '-0.06em 0', offset: 0.75 }, { translate: '0 0' }] },
  snort: { duration: 700, frames: [{ translate: '0 0' }, { translate: '0 -0.12em', offset: 0.35 }, { translate: '0.05em 0', offset: 0.5 }, { translate: '-0.05em 0', offset: 0.62 }, { translate: '0.03em 0', offset: 0.76 }, { translate: '0 0' }] },
  phony: { duration: 900, frames: [{ color: '#ffd65c' }, { color: '#ffe9a0', offset: 0.35 }, { color: '#d9cfa8' }] },
  rock: { duration: 620, frames: [0, 1, -0.9, 0.8, -0.8, 0.6, -0.5, 0.35, -0.2, 0].map((by) => ({ translate: `${0.05 * by}em ${0.12 * by}em`, easing: 'step-end' })) },
  shiver: { duration: 160, times: 5, frames: [{ translate: '0 0' }, { translate: '0.06em -0.04em' }, { translate: '-0.05em 0.05em' }, { translate: '0 0' }] },
  voices: { duration: 420, times: 4, frames: [{ translate: '0 0', textShadow: '0.5em -0.45em 0.06em rgba(255, 255, 255, 0), -0.6em 0.4em 0.06em rgba(255, 255, 255, 0)' },
    { translate: '0.05em -0.03em', textShadow: '0.5em -0.45em 0.06em rgba(255, 255, 255, 0.5), -0.6em 0.4em 0.06em rgba(255, 255, 255, 0.1)' },
    { translate: '-0.05em 0.02em', textShadow: '0.4em -0.5em 0.06em rgba(255, 255, 255, 0.12), -0.7em 0.35em 0.06em rgba(255, 255, 255, 0.45)' }, { translate: '0 0', textShadow: '0.5em -0.45em 0.06em rgba(255, 255, 255, 0), -0.6em 0.4em 0.06em rgba(255, 255, 255, 0)' }] },
  scream: { duration: 100, times: 8, frames: [{ scale: '1.12 1.4', translate: '0 0' }, { scale: '1.16 1.5', translate: '0.05em -0.03em' }, { scale: '1.12 1.42', translate: '-0.05em 0.03em' }, { scale: '1.12 1.4', translate: '0 0' }] },
  dream: { duration: 2600, frames: [{ translate: '0 0', filter: 'blur(0px)' }, { translate: '0.12em -0.3em', filter: 'blur(0.05em)' }] },
  wake: { duration: 620, frames: [{ scale: '1 0.05' }, { scale: '1 0.5', offset: 0.3 }, { scale: '1 0.06', offset: 0.5 }, { scale: '1 1.12', offset: 0.8 }, { scale: '1 1' }] },
  fast: { duration: 260, frames: [{ translate: '-3em 0', scale: '1.8 1' }, { translate: '0.15em 0', scale: '0.95 1', offset: 0.7 }, { translate: '0 0', scale: '1 1' }] },
  slow: { duration: 1900, frames: [{ scale: '1 1', translate: '0 0' }, { scale: '1.35 0.94', translate: '0 0.12em' }] },
  phone: { duration: 90, times: 6, frames: [{ translate: '0 0' }, { translate: '0.05em 0' }, { translate: '-0.05em 0' }, { translate: '0 0' }] },
  pain: { duration: 620, frames: [{ scale: '1', translate: '0 0' }, { scale: '0.78', translate: '0.08em 0', offset: 0.15 }, { scale: '0.82', translate: '-0.07em 0', offset: 0.3 }, { scale: '0.86', translate: '0.04em 0', offset: 0.45 }, { scale: '1', translate: '0 0' }] },
  hush: { duration: 700, frames: [{ scale: '1', opacity: 1 }, { scale: '0.72', opacity: 0.6 }] },
  eyes: { duration: 900, times: 2, frames: [{ scale: '1 1' }, { scale: '1 1', offset: 0.55 }, { scale: '1 0.08', offset: 0.7 }, { scale: '1 1', offset: 0.85 }, { scale: '1 1' }] },
  love: { duration: 900, times: 2, frames: [{ scale: '1' }, { scale: '1.12', offset: 0.3 }, { scale: '1' }] },
  halt: { duration: 700, frames: [{ scale: '1', filter: 'grayscale(0)' }, { scale: '1.22', filter: 'grayscale(1)', offset: 0.1 }, { scale: '1.22', filter: 'grayscale(1)', offset: 0.8 }, { scale: '1', filter: 'grayscale(0)' }] },
  bass: { duration: 420, times: 3, frames: [{ translate: '0 0', scale: '1' }, { translate: '0.09em -0.05em', scale: '1.12', offset: 0.1 }, { translate: '-0.08em 0.06em', offset: 0.2 }, { translate: '0.05em 0.03em', offset: 0.32 }, { translate: '0 0', scale: '1', offset: 0.55 }, { translate: '0 0', scale: '1' }] },
  pluck: { duration: 900, frames: [0, 1, -0.85, 0.7, -0.55, 0.4, -0.28, 0.16, -0.08, 0].map((by) => ({ translate: `0 ${0.12 * by}em` })) },
  sing: { duration: 900, times: 2, frames: [{ translate: '0 0', rotate: '0deg' }, { translate: '0 -0.14em', rotate: '-3deg' }, { translate: '0 0', rotate: '0deg' }, { translate: '0 0.1em', rotate: '3deg' }, { translate: '0 0', rotate: '0deg' }] },
  blade: { duration: 340, frames: [{ translate: '0 0', transform: 'skewX(0deg)' }, { translate: '0.16em -0.05em', transform: 'skewX(-22deg)', offset: 0.2 }, { translate: '0 0', transform: 'skewX(0deg)' }] },
  magic: { duration: 1200, times: 2, frames: [{ rotate: '0deg', scale: '1' }, { rotate: '-6deg', scale: '1.12' }, { rotate: '6deg', scale: '1.12' }, { rotate: '0deg', scale: '1' }] },
  fangs: { duration: 300, times: 2, frames: [{ translate: '0 0' }, { translate: '0 0.22em', offset: 0.35 }, { translate: '0 0' }] },
  bite: { duration: 300, times: 2, frames: [{ scale: '1 1' }, { scale: '1.08 0.62', offset: 0.35 }, { scale: '1 1' }] },
  tick: { duration: 1000, times: 2, frames: [{ rotate: '5deg', offset: 0 }, { rotate: '5deg', offset: 0.44 }, { rotate: '-7deg', offset: 0.48 }, { rotate: '-5deg', offset: 0.54 }, { rotate: '-5deg', offset: 0.94 }, { rotate: '0deg', offset: 1 }] },
  holy: { duration: 1300, frames: [{ translate: '0 0', textShadow: '0 0 0 rgba(255, 226, 150, 0)' }, { translate: '0 -0.4em', textShadow: '0 0 0.5em rgba(255, 226, 150, 0.9)' }] },
  photo: { duration: 320, frames: [{ scale: '1.25', rotate: '0deg' }, { scale: '1', rotate: '-6deg' }] },
  mirror: { duration: 900, frames: [{ scale: '1 1' }, { scale: '1 -1', offset: 0.35 }, { scale: '1 -1', offset: 0.65 }, { scale: '1 1' }] },
  ghost: { duration: 1100, frames: [{ opacity: 1 }, { opacity: 0.25, offset: 0.2 }, { opacity: 0.85, offset: 0.4 }, { opacity: 0.2, offset: 0.65 }, { opacity: 0.5 }] },
  pulse: { duration: 800, times: 2, frames: [{ scale: '1' }, { scale: '1.18', offset: 0.14 }, { scale: '1', offset: 0.34 }, { scale: '1.1', offset: 0.48 }, { scale: '1' }] },
  dust: { duration: 1400, frames: [{ translate: '0 0', filter: 'blur(0px)', opacity: 1 }, { translate: '0.7em -0.35em', filter: 'blur(2px)', opacity: 0.12 }] },
  car: { duration: 420, frames: [{ translate: '-2.5em 0' }, { translate: '0.12em 0', offset: 0.7 }, { translate: '0 0' }] },
  light: { duration: 700, frames: [{ opacity: 0.2 }, { opacity: 1, offset: 0.1 }, { opacity: 0.2, offset: 0.2 }, { opacity: 0.9, offset: 0.4 }, { opacity: 0.3, offset: 0.5 }, { opacity: 1 }] },
  out: { duration: 1100, frames: [{ opacity: 1 }, { opacity: 0.3, offset: 0.5 }, { opacity: 0.9, offset: 0.6 }, { opacity: 0.3 }] },
  crack: { duration: 420, frames: [{ translate: '0 0', rotate: '0deg' }, { translate: '0 0', rotate: '-3deg', offset: 0.3 }, { translate: '0 0.16em', rotate: '9deg' }] },
  chain: { duration: 1300, frames: [{ rotate: '0deg' }, { rotate: '9deg', offset: 0.2 }, { rotate: '-7deg', offset: 0.5 }, { rotate: '4deg', offset: 0.75 }, { rotate: '0deg' }] },
  smoke: { duration: 1500, frames: [{ translate: '0 0', filter: 'blur(0px)', opacity: 1 }, { translate: '0.15em -0.5em', filter: 'blur(1.5px)', opacity: 0.5 }] },
}
/** The acts whose words don't stand heavier the louder they're sung (WordBlock.weighs). */
const UNWEIGHED = new Set<Act>(['cig', 'cupid', 'phony', 'snort', 'nines', 'dust', 'crack', 'light', 'out', 'hush', 'phone', 'love', 'purr', 'eyes', 'blade', 'magic', 'stiff'])
/** A digit of a 999 turning over. */
const NINE = { frames: [{ rotate: '180deg' }, { rotate: '360deg' }], duration: 520, delay: 140, apart: 110, easing: 'cubic-bezier(0.5, 0, 0.3, 1.25)' }

/** What tells a word's grains apart, for each way they blow: a tile letting through its own share of a fine random
 *  check, all of them together everything. */
let sieves: string[] | null = null
function grainTiles(): string[] {
  if (sieves) return sieves
  const cells = 48, dot = 3, random = seeded(999)
  const sheets = Array.from({ length: GRAINS }, () => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = cells * dot
    return canvas.getContext('2d', { willReadFrequently: true })!
  })
  for (let x = 0; x < cells; x++) {
    for (let y = 0; y < cells; y++) sheets[Math.min(Math.floor(random() * GRAINS), GRAINS - 1)].fillRect(x * dot, y * dot, dot, dot)
  }
  sieves = sheets.map((g) => g.canvas.toDataURL())
  return sieves
}
/** How wide a tile is laid, in ems: a grain is a 48th of it. */
const TILE = 1.5

/** A small feather lying on its side, its quill to the left. */
const featherDrawn = (): string => tile(['feather'], 60, 26, (g) => {
  const vane = g.createLinearGradient(0, 2, 0, 24)
  vane.addColorStop(0, '#ffffff')
  vane.addColorStop(1, '#cfd6ea')
  g.fillStyle = vane
  g.beginPath()
  g.moveTo(9, 15)
  g.bezierCurveTo(18, 1, 42, 0, 58, 9)
  g.bezierCurveTo(48, 22, 24, 26, 9, 15)
  g.fill()
  // Where its barbs have come apart.
  g.globalCompositeOperation = 'destination-out'
  for (const [x, y, up] of [[24, 3, 1], [38, 2, 1], [30, 23, -1], [44, 19, -1]]) {
    g.beginPath()
    g.moveTo(x, y - 2 * up)
    g.lineTo(x + 3, y - 2 * up)
    g.lineTo(x - 4, y + 8 * up)
    g.fill()
  }
  g.globalCompositeOperation = 'source-over'
  g.strokeStyle = 'rgba(150, 160, 190, 0.9)'
  g.lineWidth = 1.2
  g.beginPath()
  g.moveTo(1, 17)
  g.quadraticCurveTo(24, 13, 55, 9.5)
  g.stroke()
})

/** A string bent as far as it goes, the way it's drawn over and over from side to side. */
/** An electric guitar lying on its side, its neck to the right, lit from over it. */
const GUITAR = { wide: 1040, tall: 376 }
function arrowDrawn(): HTMLCanvasElement {
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d')!, { wide, tall } = ARROW, middle = tall / 2
  canvas.width = wide
  canvas.height = tall
  const ramp = (from: number, to: number, stops: [number, string][]): CanvasGradient => { const all = g.createLinearGradient(0, from, 0, to); for (const [at, color] of stops) all.addColorStop(at, color); return all }
  g.shadowColor = 'rgba(0, 0, 0, 0.5)'
  g.shadowBlur = 8
  g.shadowOffsetY = 4
  g.fillStyle = ramp(middle - 8, middle + 8, [[0, '#fff1c9'], [0.35, '#e2b35c'], [1, '#7c4d14']])
  g.fillRect(40, middle - 7, wide - 170, 14)
  // Its feathers, one over the shaft and one under it, their barbs slanting back.
  for (const side of [-1, 1]) {
    g.fillStyle = ramp(middle, middle + side * 56, [[0, '#ff5d88'], [0.55, '#ffa9c0'], [1, '#fff0f4']])
    g.beginPath()
    g.moveTo(186, middle + side * 6)
    g.quadraticCurveTo(150, middle + side * 50, 96, middle + side * 58)
    g.lineTo(18, middle + side * 58)
    g.lineTo(56, middle + side * 6)
    g.fill()
    g.save()
    g.shadowColor = 'transparent'
    g.strokeStyle = 'rgba(170, 26, 72, 0.4)'
    g.lineWidth = 2
    for (let x = 62; x < 182; x += 9) { g.beginPath(); g.moveTo(x, middle + side * 8); g.lineTo(x - 36, middle + side * 56); g.stroke() }
    g.restore()
  }
  // Its head's a heart, point first.
  const tip = wide - 14, back = wide - 140
  g.fillStyle = ramp(middle - 58, middle + 58, [[0, '#ffc2d0'], [0.32, '#ff4b78'], [0.7, '#d01246'], [1, '#7d0324']])
  g.beginPath()
  g.moveTo(tip, middle)
  g.bezierCurveTo(tip - 54, middle - 34, back + 48, middle - 74, back + 8, middle - 52)
  g.bezierCurveTo(back - 26, middle - 34, back + 2, middle - 6, back + 26, middle)
  g.bezierCurveTo(back + 2, middle + 6, back - 26, middle + 34, back + 8, middle + 52)
  g.bezierCurveTo(back + 48, middle + 74, tip - 54, middle + 34, tip, middle)
  g.fill()
  g.shadowColor = 'transparent'
  g.strokeStyle = 'rgba(255, 255, 255, 0.75)'
  g.lineWidth = 6
  g.lineCap = 'round'
  g.beginPath()
  g.moveTo(back + 12, middle - 36)
  g.quadraticCurveTo(back + 46, middle - 42, back + 78, middle - 24)
  g.stroke()
  return canvas
}

function guitarDrawn(): HTMLCanvasElement {
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d')!, fill = (style: string | CanvasGradient): void => { g.fillStyle = style; g.fill() }
  canvas.width = GUITAR.wide
  canvas.height = GUITAR.tall
  const run = (x0: number, y0: number, x1: number, y1: number, stops: [number, string][]): CanvasGradient => { const ramp = g.createLinearGradient(x0, y0, x1, y1); for (const [at, color] of stops) ramp.addColorStop(at, color); return ramp }
  const body = new Path2D('M338 158 C340 140 374 130 393 104 C402 86 384 70 360 77 C320 90 292 105 262 98 C234 91 214 60 158 57 C86 54 33 104 31 182 C29 264 86 320 156 319 C206 318 226 287 256 279 C292 270 322 293 354 287 C382 281 390 262 373 248 C354 233 340 233 338 222 Z')
  const head = new Path2D('M860 173 C878 171 884 158 900 152 L996 139 C1012 137 1020 150 1012 163 C1003 178 985 184 972 196 C958 210 926 214 900 212 C884 211 874 208 860 207 Z')
  // Cherry, going to black round its edge, under a thick clear coat.
  const burst = g.createRadialGradient(178, 176, 20, 190, 188, 196)
  for (const [at, color] of [[0, '#d8431f'], [0.42, '#a01713'], [0.78, '#4a0609'], [1, '#120203']] as const) burst.addColorStop(at, color)
  g.fillStyle = burst
  g.fill(body)
  g.save()
  g.clip(body)
  g.lineWidth = 9
  g.strokeStyle = 'rgba(0, 0, 0, 0.5)'
  g.stroke(body)
  g.lineWidth = 5
  g.strokeStyle = run(0, 50, 0, 320, [[0, '#fff4dc'], [0.4, '#c9b48c'], [1, '#4b3a26']])
  g.stroke(body)
  g.filter = 'blur(9px)'
  g.beginPath()
  g.ellipse(168, 96, 104, 20, -0.06, 0, 2 * Math.PI)
  fill('rgba(255, 238, 226, 0.5)')
  g.beginPath()
  g.ellipse(332, 104, 34, 9, -0.35, 0, 2 * Math.PI)
  fill('rgba(255, 238, 226, 0.42)')
  g.restore()
  g.fillStyle = run(0, 138, 0, 214, [[0, '#4a4348'], [0.3, '#17131a'], [1, '#050406']])
  g.fill(head)
  g.lineWidth = 2
  g.strokeStyle = 'rgba(255, 244, 226, 0.5)'
  g.stroke(head)
  // The neck: rosewood, its frets closer the higher they are.
  g.beginPath()
  g.moveTo(312, 168); g.lineTo(862, 174); g.lineTo(862, 206); g.lineTo(312, 212); g.closePath()
  fill(run(0, 168, 0, 212, [[0, '#7a5540'], [0.16, '#3d251a'], [0.8, '#22130d'], [1, '#0c0604']]))
  const fret = (n: number): number => 172 + 690 * 2 ** (-n / 12)
  for (let n = 1; n <= 20; n++) { g.beginPath(); g.rect(fret(n) - 1, 170, 2.4, 40); fill(run(0, 170, 0, 210, [[0, '#ffffff'], [0.4, '#b9bcc2'], [1, '#5f6268']])) }
  for (const n of [3, 5, 7, 9, 12, 15, 17]) { g.beginPath(); g.ellipse((fret(n) + fret(n - 1)) / 2, 190, 4.4, 4.4, 0, 0, 2 * Math.PI); fill('#e9e2d2') }
  g.beginPath()
  g.rect(859, 173, 6, 34)
  fill('#efe7d4')
  const metal = (x: number, y: number, w: number, h: number): void => {
    g.beginPath()
    g.roundRect(x - 1.5, y - 1.5, w + 3, h + 6, 4)
    fill('rgba(0, 0, 0, 0.55)')
    g.beginPath()
    g.roundRect(x, y, w, h, 4)
    fill(run(x, y, x + 0.5 * w, y + h, [[0, '#ffffff'], [0.25, '#aeb4bd'], [0.5, '#f4f6f9'], [0.62, '#6c727c'], [1, '#c7ccd4']]))
  }
  metal(272, 154, 27, 72); metal(212, 154, 27, 72); metal(162, 158, 14, 64); metal(130, 160, 11, 60)
  for (const [x, y] of [[236, 254], [196, 276], [152, 286]]) {
    const knob = g.createRadialGradient(x - 4, y - 5, 1, x, y, 13)
    for (const [at, color] of [[0, '#fff6dc'], [0.3, '#d9a94a'], [0.75, '#6b4410'], [1, '#1c0f02']] as const) knob.addColorStop(at, color)
    g.beginPath(); g.arc(x, y + 3, 13.5, 0, 2 * Math.PI); fill('rgba(0, 0, 0, 0.5)')
    g.beginPath(); g.arc(x, y, 12, 0, 2 * Math.PI); fill(knob)
  }
  for (let i = 0; i < 6; i++) {
    const peg = 886 + 21 * i, foot = 169 + 8.4 * i
    metal(peg - 5, 146 - 2.7 * i - 12, 10, 12)
    g.beginPath()
    g.moveTo(136, foot); g.lineTo(168, foot); g.lineTo(862, 178 + 4.8 * i); g.lineTo(peg, 160 - 1.6 * i)
    g.lineWidth = 2 - 0.2 * i
    g.strokeStyle = 'rgba(0, 0, 0, 0.35)'
    g.save(); g.translate(0, 3); g.stroke(); g.restore()
    g.strokeStyle = i < 3 ? '#e3c890' : '#f3f5f8'
    g.stroke()
  }
  return canvas
}
const stringDrawn = (): string => tile(['string'], 400, 44, (g) => {
  g.strokeStyle = '#ffe3a0'
  g.lineWidth = 2
  g.beginPath()
  for (let x = 0; x <= 400; x += 8) g.lineTo(x, 22 + 19 * Math.sin(Math.PI * x / 400))
  g.stroke()
})
/** How tall a letter stands, `size` big. */
function heightOf(letter: string, key: string, size: number): number {
  penContext ??= document.createElement('canvas').getContext('2d')!
  penContext.font = faceCSS(key, size)
  const m = penContext.measureText(letter)
  return (m.actualBoundingBoxAscent || 0.6 * size) - (m.actualBoundingBoxDescent || 0)
}

/** A clock's face in `ink`, with no hands but the hour's and the minute's, which stand still. */
const clockDrawn = (ink: string): string => tile(['clock', ink], 200, 200, (g) => {
  g.translate(100, 100)
  g.strokeStyle = g.fillStyle = ink
  g.lineCap = 'round'
  g.lineWidth = 2.6
  g.beginPath()
  g.arc(0, 0, 96, 0, 2 * Math.PI)
  g.stroke()
  for (let i = 0; i < 60; i++) {
    const hour = i % 5 === 0
    g.lineWidth = hour ? 3.6 : 1.2
    g.beginPath()
    g.moveTo(0, -90)
    g.lineTo(0, hour ? -77 : -85)
    g.stroke()
    g.rotate(Math.PI / 30)
  }
  for (const [turn, long, wide] of [[-0.95, 46, 6], [1.02, 68, 4]]) {
    g.save()
    g.rotate(turn)
    g.lineWidth = wide
    g.beginPath()
    g.moveTo(0, 0)
    g.lineTo(0, -long)
    g.stroke()
    g.restore()
  }
})
/** The one that ticks round a clock, and the letters of "time" with it. */
const TICKING: Keyframe[] = [...Array.from({ length: TICKS }, (_, i) => [[0, 0], [1.18, 0.38], [0.94, 0.55], [1, 0.68]].map(([way, at]) => ({ rotate: `${((i + way) * 360 / TICKS).toFixed(1)}deg`, offset: (i + at) / TICKS }))).flat(), { rotate: '360deg', offset: 1 }]
/** A string's swing after it's plucked, dying away: how far, from one side to the other, over and over. */
const PLUCKED = Array.from({ length: 31 }, (_, i) => (i % 2 ? 1 : -1) * Math.exp(-i / 9) * (i && i < 30 ? 1 : 0))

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
  /** While one of the words has put something behind them all: what it is, the words' own dimming and swaying, and where
   *  there's no scene to have it, what's behind them here. */
  backdrop: { kind: Backdrop; color?: string } | null = null
  night: Backdrops | null = null
  dimming: Animation | null = null
  sway: Animation | null = null
  /** When he's asleep, in the song's own time; and while he is, that stretch and the lens gone soft and adrift. */
  sleeps: Sleep[] = []
  dream: { sleep: Sleep; moves: Animation[] } | null = null
  /** Until when everything drags ("slow"). */
  draggedUntil = 0
  /** While the lyrics are seen reflected under themselves. */
  glass: Animation | null = null
  /** When a muzzle, or a camera, last flashed, or is about to. */
  flashed = 0
  /** The globe behind the block, if there's one, how wide it is, and where the last one was turned to. */
  globe: { ball: Globe; wide: number; deep: number } | null = null
  facing: number | null = null
  /** When it starts to go again. */
  darkUntil = 0
  /** The lines knocked back by the one shown, hanging one behind another: the last first. */
  trail: { layer: HTMLElement; block: HTMLElement; rows: number; from: string }[] = []
  /** How loud the song is now, and usually, in dB; null until it's heard. */
  loudness: { now: number; usual: number } | null = null
  /** What's been heard lately, for telling a drop: how loud, moment by moment (seconds of listening, dB), how long it
   *  has been louder than all that, and when the last drop was. */
  hearing: { time: number; level: number; heard: [number, number][]; over: number; dropped: number } | null = null
  /** What's round the lyrics' box (StageLook.room), and how far the lens reaches past it, each way. */
  room: 'open' | 'frame' | null = null
  spare: Point = { x: 0, y: 0 }
  /** The colors of the scene behind, for the words to glow in. */
  glow: readonly string[] | null = null
  /** How loud the song was as the block now up came in. */
  mood: Mood = 'even'
  /** The lens and the word effects asked for. */
  roundness: Lens = 'auto'
  effects: WordEffects = 'subtle'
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
  /** How loud he's singing, and the word that's standing as heavy: how heavy it has been, for how long. */
  voice = new VoiceFollower()
  sung: { index: number; sum: number; time: number; step: number } | null = null
  /** How high the words that sing are lifted just now, of the most. */
  lifted = 0
  /** The wait before the next word is drawn ahead. */
  drawing = 0
  ears = 0
  beat = new BeatFollower()
  kicking = false
  /** Where the pointer was last seen, the frame that will lean the lens to it, and the wait before it's level again. */
  pointer: Point = { x: 0, y: 0 }
  leaning = 0
  idle = 0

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
    // The stage lets the pointer through, so it's followed over the whole window.
    window.addEventListener('pointermove', this.follow, { passive: true })
    document.documentElement.addEventListener('pointerleave', this.level)
  }

  get size(): number { return 64 * this.s }
  get width(): number { return 5.1 * this.size }
  /** What the block now up is like. */
  get shape(): Shape { return SHAPES[this.roundness][this.mood] }
  get radius(): number { return 172 * this.s * this.shape.curve }
  get eye(): number { return 360 * this.s }

  /** Everything the block follows; it sets itself afresh only when the song, its look or the clock's course changed. */
  // The app's picked lyric colors (`tune`) are left out on purpose: the block is always in the cover's own colors.
  // Those picks are shared with the plain list, where white and grey are the usual choice, and here they drained
  // every word of color.
  show(song: StageSong, { clock, isSeen, colors, face, scale, meter, cue, glow, room, lens = 'auto', effects = 'subtle' }: StageLook): void {
    let redo = false
    if (lens !== this.roundness) { this.roundness = lens; redo = true }
    if (effects !== this.effects) { this.effects = effects; this.song = null; this.arts.clear() }
    if ((room ?? null) !== this.room) { this.room = room ?? null; this.host.classList.toggle('wb-open', !!room) }
    if ((glow ?? null)?.join() !== this.glow?.join()) {
      this.glow = glow ?? null
      // The words up keep the glow they came in with: setting them afresh would show.
      for (const index of [...this.arts.keys()]) if (!this.words.has(index)) this.arts.delete(index)
    }
    this.meter = meter ?? null
    this.tell = cue ?? null
    if (face !== this.face) { this.face = face; this.song = null; this.arts.clear() }
    if (JSON.stringify(colors) !== JSON.stringify(this.colors)) {
      this.colors = colors
      this.palette = paletteOf(colors)
      this.arts.clear(); redo = true
    }
    if (!this.palette) this.palette = paletteOf(colors)
    if (song.id !== this.song?.id) this.hearAfresh()
    if (scale !== this.s || song.id !== this.song?.id || song.lyrics !== this.song?.lyrics) {
      this.s = scale
      this.song = song
      this.fontSize = matchedSize(this.face, this.size)
      const own = metricsOf(this.face, this.fontSize), standard = metricsOf(STANDARD_FACE, this.size)
      this.cap = own.cap
      this.pitch = 1.02 * this.size * Math.max(1, (own.ascent + own.descent) / Math.max(standard.ascent + standard.descent, 1))
      this.shapeBlock()
      this.cues = this.typeset(song.lyrics)
      if (this.effects === 'subtle') subdue(this.cues)
      compose(this.cues, { width: this.width, height: this.blockHeight, pitch: this.pitch, cap: this.cap, random: seeded,
        wide: (text) => measure(text, this.face, this.fontSize), slight: (text) => isLittle(text) || FILLER.test(text.toLowerCase().replace(/[^\p{L}]+/gu, '')) })
      this.sleeps = sleepsIn(this.cues)
      if (!this.calm && this.cues.some((cue) => cue.act === 'nation')) void readyEarth()
      // A list of short adlibs comes apart, each piece drifting up in its own place at its own time.
      const quiet = quietIn(song.lyrics)
      this.adlibs = song.lyrics.lines.flatMap((l, i) => (l.adlibs || []).flatMap(adlibPieces).map((a) => (quiet[i] ? { ...a, quiet: true } : a))).sort((a, b) => a.start - b.start)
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
    clearTimeout(this.drawing)
    this.ears = 0
    this.release(null)
    this.brighten()
    this.rouse()
    this.steady()
    this.interlude.hide(false)
    this.adlibHost.innerHTML = ''
    this.adlibsBehind.innerHTML = ''
    this.song = null
  }

  destroy(): void {
    this.stop()
    window.removeEventListener('pointermove', this.follow)
    document.documentElement.removeEventListener('pointerleave', this.level)
    cancelAnimationFrame(this.leaning)
    clearTimeout(this.idle)
    this.host.classList.remove('wb-open')
    this.host.innerHTML = ''
  }

  shapeBlock(): void {
    const height = MOST * this.pitch
    this.blockHeight = height
    Object.assign(this.blockEl.style, { width: `${this.width}px`, height: `${height}px`, marginLeft: `${-this.width / 2}px`, marginTop: `${-height / 2}px` })
    for (const el of [this.lens, this.adlibHost, this.adlibsBehind]) el.style.perspective = `${this.eye}px`
  }

  /** The song is to be heard afresh from somewhere before: what's known of how loud it is goes. */
  hearAfresh(): void {
    this.loudness = null
    this.hearing = null
    this.voice = new VoiceFollower()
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
    // A jump in the song isn't the song dropping.
    this.hearing = null
    this.brighten()
    this.rouse()
    const target = this.cueAt(now)
    this.shown = -1
    this.resting = false
    this.interlude.hide(false)
    if (target < 0) { this.showTitle(); return }
    this.cut(this.cues[target].page, false)
    this.reveal(target, false)
    this.doze(null)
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
    const first = this.cues.find((cue) => cue.page === next)
    this.release(animated ? (first?.knocks && this.page >= 0 && !this.resting && !this.titleShown ? 'knock' : this.exit()) : null, from, first)
    this.interlude.hide(animated)
    this.stretch()
    this.page = next
    this.mood = this.moodNow()
    if (this.blockEl.style.rotate) this.lean()
    this.resting = false
    this.titleShown = false
    this.cues.forEach((cue, index) => {
      if (cue.page !== next) return
      const art = this.art(index)
      const strips = this.strips(art, cue.x, this.footOf(cue), index, false, this.turns(cue) ? cue : undefined)
      this.words.set(index, strips)
      this.dress(index)
      if (cue.act === 'chain') this.hang(cue, strips, art)
      if (this.calm) return
      // Leaning into it.
      if (cue.act === 'fast') this.stand(strips, (final) => `${final} skewX(-13deg)`)
      if (cue.act === 'dust') this.grind(strips)
      if (cue.act === 'crack') this.crack(cue, strips, art)
      if (cue.act === 'blade') this.slice(cue, strips, art)
      if (cue.act === 'phony') this.gild(cue, index, strips)
      if (cue.act === 'cig') this.roll(cue, strips)
      if (cue.act === 'snort') this.pour(cue, strips, art)
    })
    this.film(from)
    this.drawAhead(next)
  }

  /** A word's strips stand otherwise than flat on the lens, from the start. */
  stand(strips: Strip[], to: (final: string) => string): void {
    for (const strip of strips) strip.style.transform = strip._final = to(strip._final)
  }

  /** Draws what the words of the block `page`, and then the one after it, still want for, a picture at a time and well
   *  apart, so a block's coming in doesn't wait for it. */
  drawAhead(page: number): void {
    clearTimeout(this.drawing)
    const undrawn = (i: number): boolean => !this.arts.has(i), thin = (i: number): boolean => this.arts.get(i)?.thicken != null
    const wants = (page: number, what: (i: number) => boolean): number => this.cues.findIndex((cue, i) => cue.page === page && what(i))
    const index = [wants(page, thin), wants(page + 1, undrawn), wants(page + 1, thin)].find((i) => i >= 0) ?? -1
    if (index < 0 || !this.isSeen) return
    this.drawing = window.setTimeout(() => {
      this.arts.get(index)?.thicken?.()
      this.art(index)
      this.dress(index)
      this.drawAhead(page)
    }, DRAW_EVERY)
  }

  /** Gives a word that's up what makes it heavier, once that's drawn. */
  dress(index: number): void {
    const heavy = this.arts.get(index)?.heavy
    if (!heavy) return
    for (const strip of this.words.get(index) ?? []) strip._heavy?.forEach((layer, i) => { if (heavy[i]) layer.style.backgroundImage = `url("${heavy[i]}")` })
  }

  // ---- the block moving with the song ----
  // Each move has a property of the block to itself, so they add up: the camera its transform, a kick its scale, a
  // slam's jolt its translate, and the lean its rotate.

  /** The lens leans toward the pointer, once a frame at most; a finger isn't followed. */
  follow = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return
    this.pointer = { x: event.clientX, y: event.clientY }
    this.leaning ||= requestAnimationFrame(() => { this.leaning = 0; this.lean() })
  }
  lean(): void {
    clearTimeout(this.idle)
    if (!this.isSeen || this.calm) { this.level(); return }
    const box = this.host.getBoundingClientRect()
    if (!box.width || !box.height) return
    const part = (at: number, from: number, size: number, middle: number): number => Math.min(Math.max((at - from - middle * size) / (0.5 * size), -1), 1)
    const x = part(this.pointer.x, box.left, box.width, 0.5), y = part(this.pointer.y, box.top, box.height, 0.45)
    // One turn, about the line across the way to the pointer; less up and down than to the sides.
    const up = -0.7 * y, far = Math.hypot(up, x)
    this.blockEl.style.rotate = far ? `${(up / far).toFixed(3)} ${(x / far).toFixed(3)} 0 ${(this.shape.lean * Math.min(far, 1)).toFixed(2)}deg` : ''
    this.gaze(box)
    this.idle = window.setTimeout(this.level, LEANS)
  }
  level = (): void => {
    clearTimeout(this.idle)
    this.blockEl.style.rotate = ''
    this.gaze(null)
  }

  /** When `page` comes in, and when it goes: as the next one starts, or for a pause in the singing. */
  pageSpan(page: number): { start: number; end: number } {
    const own = this.cues.filter((cue) => cue.page === page)
    if (!own.length) return { start: 0, end: 0 }
    const last = own[own.length - 1]
    const next = this.cues[this.cues.indexOf(last) + 1]
    const rests = last.end + 1.6
    return { start: own[0].start, end: next && next.start - rests <= 1.2 ? next.start : rests }
  }

  /** Which way the camera turns over the block: the other way on the next, and a hook's always the same. */
  get side(): number {
    const hook = this.cues.find((cue) => cue.page === this.page)?.hook
    return (hook ? hook.seed : this.page) % 2 ? 1 : -1
  }

  /** The camera `t` (0 to 1) of the way through a block: closer, and turned from one side to the other - the other
   *  way on the next block. `reach`: how much of the whole move there's time for. */
  pose(t: number, reach: number): string {
    const { size, turn: more } = this.shape, turn = (2 * t - 1) * this.side * reach * more
    return `scale(${NEAR * size * (1 + 0.05 * t * reach)}) rotateX(${0.8 * turn}deg) rotateY(${2.4 * turn}deg)`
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
    for (const move of [...(this.camera ? [this.camera] : []), ...(this.dream?.moves ?? []), ...this.swells]) {
      if (!this.isRunning && move.playState === 'running') move.pause()
      else if (this.isRunning && move.playState === 'paused') {
        move.play()
        // It may have cleared behind him meanwhile.
        if (move === this.dream?.moves[0]) this.haze()
      }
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
    this.hearing = null
    if (!wanted) return
    let last = performance.now()
    this.ears = window.setInterval(() => {
      const now = performance.now()
      const heard = this.meter?.(), seconds = Math.min((now - last) / 1000, 0.3)
      this.beat.follow(heard?.punch || 0, EARS, seconds)
      if (heard) {
        const drops = this.hearsDrop(heard.decibels, seconds)
        this.gauge(heard.decibels, seconds)
        this.sound(this.sing(heard.voice, seconds), seconds)
        if (drops) this.drop()
      }
      last = now
      const kicking = this.beat.kick > 0.45
      if (kicking && !this.kicking && this.page >= 0 && !this.resting && !this.titleShown) {
        const lunging = this.hearing != null && this.hearing.time - this.hearing.dropped < 1
        if (!this.turn() && !lunging) this.kick(Math.min(this.beat.kick, 1))
      }
      this.kicking = kicking
    }, BEAT_EVERY)
  }

  /** On a beat: the next phrase's block comes in, still empty, if this one is done with and that one's nearly due - so
   *  the change lands on the beat rather than just after it. */
  turn(): boolean {
    const now = this.now, last = this.cues[this.shown], next = this.cues[this.shown + 1]
    if (now == null || !last || !next || last.page !== this.page || next.page === this.page) return false
    if (now < last.end || now < last.start + READ || next.start - now > TURN) return false
    this.cut(next.page, true)
    this.schedule()
    return true
  }

  /** Whether the song drops here: all at once louder than at any time in the last seconds, and than it usually is. */
  hearsDrop(decibels: number, seconds: number): boolean {
    const level = Math.max(decibels, -50)
    const h = this.hearing ??= { time: 0, level, heard: [], over: 0, dropped: -Infinity }
    h.time += seconds
    h.level += (level - h.level) * (1 - Math.exp(-seconds / 0.06))
    h.heard.push([h.time, h.level])
    while (h.heard[0][0] < h.time - CALM) h.heard.shift()
    // Not heard for long enough to say.
    if (h.time < CALM) return false
    const before = Math.max(...h.heard.filter(([time]) => time <= h.time - RISE).map(([, was]) => was))
    h.over = h.level > before + JUMP && h.level > (this.loudness?.usual ?? -Infinity) ? h.over + seconds : 0
    if (h.over < SURE || h.time - h.dropped < APART) return false
    h.dropped = h.time
    h.over = 0
    return true
  }

  /** The song drops: the lens draws back a breath and lunges, the bulge swelling with it, and the frame shakes. A block
   *  that was flat, or nearly, swells out into the lens. The next one comes in as loud as the song now is. */
  drop(): void {
    if (this.loudness && this.hearing) this.loudness.now = Math.max(this.loudness.now, this.hearing.level)
    this.signal({ kind: 'drop' }, 0)
    // No one sleeps through that.
    if (this.dream) this.rouse(true)
    if (this.calm || this.page < 0 || this.resting || this.titleShown) return
    this.swellOut()
    const out = 'cubic-bezier(0.2, 0.8, 0.3, 1)', back = 'cubic-bezier(0.4, 0, 0.2, 1)'
    this.lens.animate([{ scale: '1', easing: 'ease-out' }, { scale: '0.92', offset: 0.07, easing: out }, { scale: '1.2', offset: 0.24, easing: back }, { scale: '1' }], { duration: 1100 })
    this.blockEl.animate([{ scale: '1 1 1', offset: 0 }, { scale: '1 1 1', offset: 0.07, easing: out }, { scale: '1.04 1.04 1.7', offset: 0.24, easing: back }, { scale: '1 1 1' }], { duration: 1100 })
    this.shake(0.15, STAR)
  }

  /** The block up takes the shape of a loud one, its words carried out onto the lens as it lunges, and stays so until it
   *  goes. Not one with a word acting something out: its moves are told from where it stood. */
  swellOut(): void {
    if (this.roundness !== 'auto' || this.mood === 'loud' || this.cues.some((cue) => cue.page === this.page && cue.act)) return
    const camera = getComputedStyle(this.blockEl).transform
    this.mood = 'loud'
    this.swells.forEach((held) => held.cancel())
    this.swells = []
    for (const strip of this.pageLayers) {
      const flat = strip._final
      strip.style.transform = strip._final = this.bulge(strip._spot)
      // Kept there after, as the last word may still be on its way to where it stood before.
      if (strip._seed <= this.shown) strip.animate([{ transform: flat }, { transform: strip._final }], { duration: 270, delay: 77, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)', fill: 'both' })
    }
    this.film(camera)
  }

  /** Follows how loud the song is, beside how loud it usually is; its silences don't count. */
  gauge(decibels: number, seconds: number): void {
    if (decibels < -50) return
    const l = this.loudness ??= { now: decibels, usual: decibels }
    l.now += (decibels - l.now) * (1 - Math.exp(-seconds / 1.2))
    l.usual += (decibels - l.usual) * (1 - Math.exp(-seconds / 15))
  }

  /** What a word landing `at` ms from now, and sung for `sung` ms, puts behind them all; nothing, set afresh (null). */
  fall(kind: Backdrop, at: number | null, sung: number, color?: string): void {
    if (at != null) this.dim(kind, Math.max(at - 200, 0), Math.min(Math.max(sung, 500), 1500) + BEHIND[kind].hold, color)
  }

  /** `kind` comes behind the words, `wait` ms from now, for `time` ms: in the scene, or, with no scene to tell, just here,
   *  the words darker before it. Up already, it stays so for longer, rather than going in between; and it's no darker for
   *  "dark" where something is. */
  dim(kind: Backdrop, wait: number, time: number, color?: string): void {
    const was = this.backdrop
    if (was && kind === 'dark') ({ kind, color } = was)
    // Of what's on the lens, its brightness alone: it may be soft with a dream too.
    const from = (was && /brightness\([^)]*\)/.exec(getComputedStyle(this.lens).filter)?.[0]) || 'brightness(1)'
    if (was) {
      time = was.kind === kind ? Math.max(wait + time, this.darkUntil - Date.now() - DOWN) : wait + time
      wait = 0
    }
    this.backdrop = { kind, color }
    this.darkUntil = Date.now() + wait + DOWN + time
    const all = DOWN + time + UP, ease = 'cubic-bezier(0.4, 0, 0.2, 1)', dark = { filter: `brightness(${BEHIND[kind].bright})` }
    const before = this.dimming
    const dimming = this.dimming = this.lens.animate([{ filter: from, easing: ease }, { ...dark, offset: DOWN / all }, { ...dark, offset: (DOWN + time) / all, easing: ease }, { filter: 'brightness(1)' }], { duration: all, delay: wait, composite: 'add' })
    before?.cancel()
    if (kind !== was?.kind) this.sway?.cancel()
    const rocks = ROCKS[kind]
    if (rocks && was?.kind !== kind) {
      const d = rocks * this.size, at = (x: number, y: number, turn: number): Keyframe => ({ translate: `${x * d}px ${y * d}px`, rotate: `${turn}deg`, easing: 'ease-in-out' })
      this.sway = this.lens.animate([at(0, 0, 0), at(1, -1, 1.3), at(-0.6, 0.7, -0.8), at(-1, -0.6, -1.4), at(0.7, 0.8, 0.9), at(0, 0, 0)], { duration: all, delay: wait })
    }
    window.setTimeout(() => { if (this.dimming === dimming) this.behind(kind, (DOWN + time) / 1000, color) }, wait)
    window.setTimeout(() => { if (this.dimming === dimming) this.brighten() }, wait + all + 20)
  }

  /** `kind` behind the words for so many seconds: the scene's to show, or this block's own where there's none. */
  behind(kind: Backdrop, seconds: number, color?: string): void {
    if (this.tell) { this.tell({ kind: 'backdrop', backdrop: kind, seconds, ...(color ? { color } : {}) }); return }
    if (!this.night) {
      const host = document.createElement('div')
      host.className = 'wb-backdrop'
      this.host.insertBefore(host, this.host.firstChild)
      this.night = new Backdrops(host)
    }
    this.night.show(kind, seconds, color)
  }

  /** What's behind the words goes at once: its time is over, or the song has jumped. */
  brighten(): void {
    if (this.backdrop && this.dimming?.playState === 'running') this.tell?.({ kind: 'backdrop', backdrop: this.backdrop.kind, seconds: 0 })
    this.night?.host.remove()
    this.dimming?.cancel()
    this.sway?.cancel()
    this.night = this.dimming = this.sway = this.backdrop = null
  }

  /** He falls asleep as a word lands `at` ms from now or, set afresh (null), is asleep by now: until he wakes, the lens is
   *  soft and glowing and drifts as on water, kicks reach it from far off, words float in, and behind it all a haze
   *  rolls by, everything there going slower. */
  doze(at: number | null): void {
    const now = this.now, rate = this.rate
    if (now == null || this.calm) return
    const lands = now + (at ?? 0) * rate / 1000 + 0.02, sleep = this.sleeps.find(({ from, to }) => lands >= from && lands < to)
    if (sleep && this.dream?.sleep === sleep) this.haze()
    if (!sleep || this.dream?.sleep === sleep) return
    this.rouse()
    const all = (sleep.to - sleep.from) * 1000 / rate, wait = (sleep.from - now) * 1000 / rate, k = this.size
    const comes = Math.min(1000 / all, 0.4), goes = sleep.woken ? Math.max(1 - 60 / all, comes) : Math.max(1 - 1600 / all, comes)
    const soft = `blur(${(0.012 * k).toFixed(2)}px) drop-shadow(0px 0px ${(0.13 * k).toFixed(1)}px ${sleep.dark ? 'rgba(255, 70, 70, 0.6)' : 'rgba(214, 190, 255, 0.75)'})`
    const sharp = 'blur(0px) drop-shadow(0px 0px 0px rgba(214, 190, 255, 0))', ease = 'cubic-bezier(0.4, 0, 0.2, 1)', d = 0.085 * k
    const timing: KeyframeAnimationOptions = { duration: all, delay: wait, composite: 'add' }
    const veil = this.lens.animate([{ filter: sharp, easing: ease }, { filter: soft, offset: comes }, { filter: soft, offset: goes, easing: ease }, { filter: sharp }], timing)
    // From one side to the other and round, never quite the same way twice.
    const steps = Math.max(Math.round(all / 2600), 2), random = seeded(Math.round(sleep.from * 1000))
    const drift = this.lens.animate(Array.from({ length: steps + 1 }, (_, i): Keyframe => {
      const way = !i || i === steps ? 0 : i % 2 ? 1 : -1, much = 0.6 + 0.4 * random()
      return { translate: `${way * much * d}px ${(random() - 0.5) * 2 * Math.abs(way) * d}px`, rotate: `${way * much * 1.1}deg`, scale: `${1 + 0.035 * Math.abs(way) * random()}`, easing: 'ease-in-out' }
    }), { duration: all, delay: wait, composite: 'add' })
    const dream = this.dream = { sleep, moves: [veil, drift] }
    veil.onfinish = () => { if (this.dream === dream) this.dream = null }
    window.setTimeout(() => { if (this.dream === dream) this.haze() }, Math.max(wait, 0))
  }

  /** What's behind a dream, for as long as is left of it. */
  haze(): void {
    const sleep = this.dream?.sleep, left = sleep ? (sleep.to - (this.now ?? sleep.to)) / this.rate : 0
    if (left < 0.5 || !this.isRunning) return
    this.behind('dream', left, sleep!.dark ? NIGHTMARE : undefined)
    this.signal({ kind: 'pace', rate: DREAMY, seconds: left }, 0)
  }

  /** He's asleep no more, all at once: `woken`, by something, so what's behind clears with it. */
  rouse(woken = false): void {
    const dream = this.dream
    this.dream = null
    if (!dream) return
    dream.moves.forEach((move) => move.cancel())
    if (this.tell || this.night) this.behind('dream', 0)
    this.tell?.({ kind: 'pace', rate: 1, seconds: 0 })
    if (woken && !this.calm) this.dazzle(0)
  }

  /** Eyes opening on the light: the words glare, `wait` ms from now, and settle. */
  dazzle(wait: number): void {
    this.lens.animate([{ filter: 'brightness(1)', easing: 'ease-out' }, { filter: 'brightness(1.75)', offset: 0.1, easing: 'cubic-bezier(0.3, 0, 0.3, 1)' }, { filter: 'brightness(1)' }], { duration: 900, delay: wait, composite: 'add' })
  }

  /** From a word landing `wait` ms from now, for `time` ms, everything that's going goes slow - the camera, what falls and
   *  flows in the words, and all behind them - and then hurries to catch up. */
  // A `rate` of 0 ("stop"): it all stands dead still, its color gone, and snaps back in.
  drag(wait: number, time: number, rate = DRAG): void {
    const after = rate ? CATCH : SNAP
    if (Date.now() + wait < this.draggedUntil) return
    this.draggedUntil = Date.now() + wait + time + after
    let going: Animation[] = []
    const camera = this.camera
    const at = (rate: number): void => { for (const move of going) move.updatePlaybackRate(rate); if (camera && camera === this.camera) camera.updatePlaybackRate(rate) }
    window.setTimeout(() => {
      going = this.lens.getAnimations({ subtree: true }).filter((move) => move.effect?.getTiming().iterations === Infinity)
      // Not quite 0, which would leave them nothing to go on from.
      at(rate || 1e-4)
      this.signal({ kind: 'pace', rate, seconds: time / 1000 }, 0)
      this.night?.pace(rate, time / 1000)
      const all = time + 160
      if (!rate) this.lens.animate([{ filter: 'grayscale(0)' }, { filter: 'grayscale(1)', offset: 60 / all }, { filter: 'grayscale(1)', offset: time / all }, { filter: 'grayscale(0)' }], { duration: all, composite: 'add' })
    }, wait)
    window.setTimeout(() => {
      at(HURRY)
      if (!this.dream) this.signal({ kind: 'pace', rate: HURRY, seconds: after / 1000 }, 0)
      if (rate || !this.isRunning) return
      this.kick(1.5)
      this.lens.animate([{ scale: '1', easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' }, { scale: '1.05', offset: 0.25, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }, { scale: '1' }], { duration: SNAP })
      this.signal({ kind: 'slam', strength: 0.8 }, 0)
    }, wait + time)
    window.setTimeout(() => {
      at(1)
      const left = this.dream ? (this.dream.sleep.to - (this.now ?? 0)) / this.rate : 0
      if (left > 0) this.signal({ kind: 'pace', rate: DREAMY, seconds: left }, 0)
    }, wait + time + after)
  }

  /** The word being sung stands as heavy as he's loud; once sung it's left as heavy as it was in all. */
  sing(decibels: number, seconds: number): number {
    const now = this.now
    if (now == null) return 0
    const index = this.cueAt(now), singing = index >= 0 && now < this.cues[index].end
    const weight = this.voice.hear(decibels, singing, seconds)
    if (this.sung && (!singing || index !== this.sung.index)) {
      this.weigh(this.sung.index, Math.round(WEIGHTS * this.sung.sum / this.sung.time), 400)
      this.sung = null
    }
    if (!singing) return 0
    const sung = this.sung ??= { index, sum: 0, time: 1e-6, step: REST }
    sung.sum += weight * seconds
    sung.time += seconds
    // Well past halfway to the next step, or it would flicker between two.
    if (Math.abs(WEIGHTS * weight - sung.step) < 0.65) return weight
    sung.step = Math.round(WEIGHTS * weight)
    this.weigh(index, sung.step, 90)
    return weight
  }

  /** The words that go with the music itself: bass is thrown about by the low end, and what's about singing waves as high as
   *  he's `loud`. */
  sound(loud: number, seconds: number): void {
    const now = this.now, k = this.size, phase = performance.now() / 150
    this.lifted += (loud - this.lifted) * (1 - Math.exp(-seconds / 0.12))
    for (const [index, strips] of this.words) {
      const { act, start } = this.cues[index]
      if ((act !== 'bass' && act !== 'sing') || index > this.shown || now == null || now < start) continue
      const by = BOOMS * k * this.beat.kick, all = `${((2 * Math.random() - 1) * by).toFixed(1)}px ${((2 * Math.random() - 1) * by).toFixed(1)}px ${(0.35 * k * this.beat.kick).toFixed(1)}px`
      for (const strip of strips) Object.assign(strip.style, act === 'bass' ? { translate: all } : this.waved(strip, 0.02 + WAVES * this.lifted, phase))
    }
  }

  /** The word at `index` comes to stand `step` steps heavier than its thinnest in `time` ms. */
  weigh(index: number, step: number, time: number): void {
    for (const { _heavy: heavy } of this.words.get(index) ?? []) {
      heavy?.forEach((layer, i) => Object.assign(layer.style, { transitionDuration: `${time}ms`, opacity: i < step ? '1' : '0' }))
    }
  }

  /** Whether a word stands as heavy as it's sung: where the song is heard, and not for a word that comes apart, turns
   *  over or is a light. */
  weighs(cue: Cue): boolean {
    return this.meter != null && !this.calm && !this.turns(cue) && !(cue.act && UNWEIGHED.has(cue.act))
  }

  moodNow(): Mood {
    const over = this.loudness ? this.loudness.now - this.loudness.usual : 0
    return over > LOUD ? 'loud' : over < QUIET ? 'quiet' : 'even'
  }

  /** How a word comes in, in the block's mood: softly where the song is quiet, and where it's loud more of them slam. */
  entrance(cue: Cue): Entrance {
    const own = cue.style.entrance
    if (cue.act === 'hush' || cue.act === 'wake' || cue.act === 'slow') return 'rise'
    // In a dream nothing lands: it floats up into sight.
    if (this.dream && cue.start > this.dream.sleep.from && cue.start < this.dream.sleep.to && !(cue.act && ENTERS[cue.act] && cue.act !== 'dream' && cue.act !== 'scream')) return 'drift'
    if (isHisName(cue.text) || cue.item) return own
    if (this.mood === 'quiet') return own === 'slam' || own === 'whip' || own === 'zoom' ? 'rise' : own
    if (this.mood !== 'loud' || own !== 'rise' || isLittle(cue.text) || cue.text.length < 3) return own
    return seeded(cue.hook?.seed ?? Math.round(cue.start * 1000))() < MORE_SLAMS ? 'slam' : own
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
    let roll = seeded(first?.hook?.seed ?? Math.round((first?.start ?? 0) * 1000))() * ways.reduce((sum, [, share]) => sum + share, 0)
    for (const [way, share] of ways) { roll -= share; if (roll <= 0) return way }
    return ways[0][0]
  }

  /** A kick: the lens pushed toward the viewer and settling. Deeper than it is wide, so the bulge itself swells. */
  kick(strength: number): void {
    if (this.dream) strength *= MUFFLED
    const now = getComputedStyle(this.blockEl).scale
    const wide = 1 + this.shape.push * strength, deep = 1 + 0.2 * strength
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
      art = drawWord(cue.text, this.face, this.fontSize * cue.shrink, this.tintOf(cue), cue.style.outline && cue.look === 'plain', this.piece, cue.look,
        this.glow?.length ? this.glow[index % this.glow.length] : null, this.turns(cue), this.weighs(cue))
      this.arts.set(index, art)
    }
    return art
  }

  /** Whether a word's letters turn, each about its own middle: a 999, or a "time" at its fullest. */
  turns(cue: Cue): boolean { return !this.calm && (cue.act === 'nines' || (cue.act === 'tick' && !!cue.full)) }

  /** A word's ink: a color of its own (a lyric note's, or the one it names or is poured in) rather than the cover's. */
  tintOf(cue: Cue): RGB {
    const palette = this.palette!
    if (cue.color) return rgbOf(cue.color)
    return cue.style.accent ? palette.second : palette.main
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
      const held = cue.held && !this.calm && act !== 'spin' && act !== 'pulse' && act !== 'fast' && act !== 'slow' && act !== 'wake' && act !== 'eyes' && act !== 'sing' && act !== 'pluck' ? cue.held / this.rate : 0
      strips.forEach((strip, number) => this.enter(strip, art, entrance, number, wait, held))
      const lands = entrance ? wait * 1000 + (entrance === 'slam' ? 0 : LANDS) : null
      const sung = Math.max(cue.end - cue.start, 0.3) * 1000 / this.rate
      if (act) this.perform(cue, index, strips, art, lands, sung)
      if (cue.backdrop && !this.calm) this.fall(cue.backdrop.kind, lands, sung, cue.backdrop.color)
      this.isolate(index, lands)
      this.gather(index, lands)
      this.build(index, lands)
      this.pile(index, entrance ? wait * 1000 : null)
      if (entrance === 'slam') {
        const landing = Math.max(wait, SLAM_LEAST), { item, over } = cue
        // In a list each lands harder than the one before.
        const strength = item ? 0.4 + 0.9 * item.number / (item.count - 1) : over ? 0.35 + 0.55 * over.number / (over.count - 1) : cue.style.entrance === 'slam' ? 1 : LESSER
        // His own name lands hardest, and knocks the lens as well.
        const star = !this.calm && isHisName(cue.text)
        this.shake(landing, star ? STAR : strength)
        if (star) window.setTimeout(() => { if (this.isRunning) this.kick(1.5) }, landing * 1000)
        this.signal({ kind: 'slam', strength: Math.min(strength, 1) }, landing)
        if (item && item.number === item.count - 1 && !this.calm) window.setTimeout(() => { if (this.isRunning) this.kick(1.3) }, landing * 1000)
      }
      const named = animated && this.effects !== 'off' ? (cue.act === 'liquid' ? cue.color : colorNamedBy(cue.text)) : undefined
      if (named) this.signal({ kind: 'color', color: named }, wait)
    }
    this.shown = target
  }

  /** Round a word saying it's alone, every other one backs away: those already up as it lands, `at` ms from now, and
   *  those after it once they've been read. */
  isolate(index: number, at: number | null): void {
    if (this.calm) return
    const isLone = (i: number): boolean => this.cues[i]?.page === this.page && this.cues[i].act === 'alone'
    if (isLone(index)) {
      for (let i = index - 1; this.cues[i]?.page === this.page; i--) if (!isLone(i)) this.backOff(i, index, at)
      return
    }
    for (let i = index - 1; this.cues[i]?.page === this.page; i--) if (isLone(i)) { this.backOff(index, i, at == null ? null : at + 420); return }
  }

  /** Round a love at its fullest the other words lean in: those before it as it lands, those after once they've been read. */
  gather(index: number, at: number | null): void {
    if (this.calm) return
    const isFull = (i: number): boolean => this.cues[i]?.page === this.page && this.cues[i].act === 'love' && !!this.cues[i].full
    if (isFull(index)) {
      for (let i = index - 1; this.cues[i]?.page === this.page; i--) this.leanIn(i, index, at)
      return
    }
    for (let i = index - 1; this.cues[i]?.page === this.page; i--) if (isFull(i)) { this.leanIn(index, i, at == null ? null : at + 300); return }
  }

  /** The word at `index` leans in to the one at `love`, tipping toward it. */
  leanIn(index: number, love: number, at: number | null): void {
    const from = this.words.get(index)?.[0]?._word, to = this.words.get(love)?.[0]?._word
    if (!from || !to) return
    const k = this.size, x = to.x - from.x, y = to.y - from.y, far = Math.hypot(x, y) || 1
    const turn = 5 * Math.min(Math.max(x / (1.5 * k), -1), 1), back = this.turned(from, turn)
    const near = `${(back.x + 0.1 * k * x / far).toFixed(2)}px ${(back.y - 0.12 * k * y / far).toFixed(2)}px ${(0.15 * k).toFixed(1)}px`
    const timing: KeyframeAnimationOptions = { duration: at == null ? 0 : 1100, delay: at ?? 0, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' }
    for (const layer of this.pageLayers) {
      if (layer._seed === index) push(layer, [{ translate: '0px 0px 0px', rotate: '0deg' }, { translate: near, rotate: `${turn.toFixed(2)}deg` }], timing)
    }
  }

  /** What puts a word back in its place once each of its strips has turned `turn` degrees about the block's middle, so that it
   *  has turned about its own (`word`). */
  turned(word: Point, turn: number): Point {
    const a = turn * Math.PI / 180, { x, y } = word
    return { x: x - (x * Math.cos(a) + y * Math.sin(a)), y: -y - (x * Math.sin(a) - y * Math.cos(a)) }
  }

  /** A strip as it stands on a wave running through its word, `high` ems of it, at `phase`. */
  waved(strip: Strip, high: number, phase: number): { transform: string } {
    const at = phase - 2.2 * strip._spot.x / this.size
    return this.bent(strip, high * this.size * Math.sin(at), -2.2 * high * Math.cos(at))
  }

  /** A strip moved `down`, and slanted to run on into those beside it where the word is as steep as `slope` there: only moved, it
   *  would cut through its letters, and turned, it would leave a gap. */
  bent(strip: Strip, down: number, slope: number): { transform: string } {
    return { transform: `translateY(${down.toFixed(2)}px) ${strip._final} skewY(${Math.atan(slope).toFixed(4)}rad)` }
  }

  /** A word said over and over knocks those before it back as it lands, one behind another and each fainter. */
  pile(index: number, at: number | null): void {
    const over = this.cues[index].over
    if (!over?.number) return
    const fresh = at == null || this.calm, tall = 0.74 * this.size * this.cues[index].shrink, to = this.words.get(index)?.[0]?._word ?? { x: 0, y: 0 }
    // Smaller by being farther: put where it's seen that far under (or over) the newest.
    const stand = (n: number): [number, number, number] => { const share = BEYOND.word ** n; return [to.x / share - to.x, (over.way * tall * farOff(Array.from({ length: n + 1 }, (_, i) => BEYOND.word ** i)) - to.y) / share + to.y, this.eye * (1 - 1 / share)] }
    const timing: KeyframeAnimationOptions = { duration: fresh ? 0 : 380, delay: fresh ? 0 : at, fill: 'forwards' }
    for (const layer of this.pageLayers) {
      const before = index - layer._seed
      if (before < 1 || before > over.number) continue
      const was = stand(before - 1), step = (by: number): string => stand(before).map((v, i) => `${((v - was[i]) * by).toFixed(1)}px`).join(' ')
      push(layer, [{ translate: step(0), easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)' }, { translate: step(1.2), offset: 0.45, easing: 'ease-in-out' }, { translate: step(1) }], timing)
      // What falls from it or rises off it goes altogether.
      layer.animate([{ opacity: layer.className === 'wb-strip' ? HEARD.word[before - 1] ?? 0 : 0 }], timing)
    }
  }

  /** In a list, the things already named step back once more as the next lands, `at` ms from now; set afresh (null), they
   *  have. */
  build(index: number, at: number | null): void {
    const { item, alike } = this.cues[index]
    if (this.calm || !item?.ends) return
    // The last of several built the same way has them all stand together again.
    const together = !!alike && item.number === item.count - 1
    for (let i = index - 1; this.cues[i]?.page === this.page; i--) {
      const steps = this.cues[i].item ? item.number - this.cues[i].item!.number : 0
      if (steps < 1) continue
      const timing: KeyframeAnimationOptions = { duration: at == null ? 0 : 420, delay: at ?? 0, easing: 'cubic-bezier(0.3, 0, 0.2, 1)', fill: 'forwards' }
      for (const layer of this.pageLayers) {
        if (layer._seed !== i) continue
        push(layer, [{ translate: '0px 0px 0px' }, { translate: `0px 0px ${((together ? steps - 1 : -1) * STEP * this.size).toFixed(1)}px` }], timing)
        if (layer.className === 'wb-strip') layer.animate([{ opacity: together ? 1 : Math.max(1 - STEP * 0.75 * steps, 0.45) }], timing)
      }
    }
  }

  /** The word at `index` goes back into the distance, away from the one at `lone`; set afresh (`at` null), it's there. */
  backOff(index: number, lone: number, at: number | null): void {
    const from = this.words.get(lone)?.[0]?._word
    if (!from) return
    const timing: KeyframeAnimationOptions = { duration: at == null ? 0 : 900, delay: at ?? 0, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' }
    for (const layer of this.pageLayers) {
      if (layer._seed !== index) continue
      const x = layer._word.x - from.x, y = layer._word.y - from.y, far = Math.hypot(x, y) || 1
      const away = `${(0.3 * this.size * x / far).toFixed(1)}px ${(-0.3 * this.size * y / far).toFixed(1)}px ${(-1.6 * this.size).toFixed(1)}px`
      // Over whatever it's acting out. What falls from it or rises off it goes altogether.
      push(layer, [{ translate: '0px 0px 0px' }, { translate: away }], timing)
      layer.animate([{ opacity: layer.className === 'wb-strip' ? AWAY : 0 }], timing)
    }
  }

  /** About how wide a word's strips are. */
  get piece(): number { return 0.45 * this.size }

  /** A word's strips: the picture cut into narrow upright slices, each laid on the sphere where its part of the word
   *  falls and turned to face out, unseen until the word is due; `flat`, they stand where they fall, off the lens.
   *  `nines`: a word saying 999, cut between its characters instead, so each 9 can turn over in its own strip. */
  strips(art: Art, x: number, baseline: number, seed: number, flat = false, nines?: Cue): Strip[] {
    const size = art.size
    const letters = nines ? [...nines.text] : []
    const cuts = cutsIn(size.width, this.piece), count = nines ? letters.length : cuts.length + 1
    const ends = letters.map((_, i) => art.baseline.x + measure(letters.slice(0, i + 1).join(''), this.face, this.fontSize) * nines!.shrink)
    // Where strip `i` begins; the word's margins go with its first and last.
    const edge = (i: number): number => (i <= 0 ? 0 : i >= count ? size.width : nines ? ends[i - 1] : cuts[i - 1])
    const corner = { x: x - this.width / 2 - art.baseline.x, y: baseline - this.blockHeight / 2 - art.baseline.y }
    const middle = { x: corner.x + size.width / 2, y: corner.y + size.height / 2 }
    const out: Strip[] = []
    for (let index = 0; index < count; index++) {
      const strip = document.createElement('div') as Strip
      strip.className = 'wb-strip'
      const left = edge(index), w = edge(index + 1) - left + lapOf()
      Object.assign(strip.style, { width: `${w}px`, height: `${size.height}px`, marginLeft: `${-w / 2}px`, marginTop: `${-size.height / 2}px`,
        backgroundImage: `url("${art.picture}")`, backgroundSize: `${size.width}px ${size.height}px`, backgroundPosition: `${-left}px 0px`, opacity: '0' })
      const spot = { x: corner.x + left + w / 2, y: corner.y + size.height / 2 }
      strip._spot = spot
      strip._word = middle
      strip._seed = seed
      strip._left = -left
      strip._final = flat ? this.flat(spot) : this.bulge(spot)
      strip.style.transform = strip._final
      if (!flat && (art.heavy || art.thicken)) {
        strip._heavy = Array.from({ length: WEIGHTS }, (_, i) => {
          const heavy = document.createElement('div')
          heavy.className = 'wb-part wb-heavy'
          Object.assign(heavy.style, { backgroundSize: strip.style.backgroundSize, backgroundPosition: strip.style.backgroundPosition, opacity: i < REST ? '1' : '0' })
          strip.appendChild(heavy)
          return heavy
        })
      }
      if (art.lit) {
        const lit = document.createElement('div')
        lit.className = 'wb-part wb-lit'
        Object.assign(lit.style, { backgroundImage: `url("${art.lit}")`, backgroundSize: strip.style.backgroundSize, backgroundPosition: strip.style.backgroundPosition })
        strip.appendChild(lit)
        strip._lit = lit
      }
      if (art.flow) strip._flow = this.flowIn(strip, art, -left)
      if (nines && (letters[index] === '9' || nines.act === 'tick')) {
        // The digit in a layer of its own, turned about its own middle: a 9 upside down is a 6. Under it the digit with
        // its shadow, which stays put. So are the letters that tick round.
        const from = index ? ends[index - 1] : art.baseline.x
        const [shade, nine] = this.parts(strip, 2)
        if (art.bare) nine.style.backgroundImage = `url("${art.bare}")`
        nine.style.transformOrigin = `${(from + ends[index]) / 2 - left}px ${nines.act === 'tick' ? size.height - art.baseline.y - heightOf(letters[index], this.face, this.fontSize * nines.shrink) / 2 : ((art.top ?? 0) + (art.foot ?? size.height)) / 2}px`
        strip._shade = shade
        strip._nine = nine
      }
      this.blockEl.appendChild(strip)
      this.pageLayers.push(strip)
      out.push(strip)
    }
    return out
  }

  /** A strip's picture handed to `count` layers inside it, each showing all of it, to move by themselves. */
  parts(strip: Strip, count: number): Bit[] {
    const { backgroundImage, backgroundSize, backgroundPosition } = strip.style
    strip.style.backgroundImage = 'none'
    return Array.from({ length: count }, () => {
      const part = document.createElement('div')
      part.className = 'wb-part'
      Object.assign(part.style, { backgroundImage, backgroundSize, backgroundPosition })
      strip.appendChild(part)
      return part
    })
  }

  /** A word made ready to go to dust: under the whole of it, unseen until then, its grains, sorted by the way they'll blow. */
  grind(strips: Strip[]): void {
    const side = `${TILE * this.size}px`
    for (const strip of strips) {
      const [solid, ...bits] = this.parts(strip, 1 + GRAINS)
      bits.forEach((bit, i) => Object.assign(bit.style, { opacity: '0', maskImage: `url("${grainTiles()[i]}")`, maskSize: `${side} ${side}` }))
      strip._solid = solid
      strip._bits = bits
    }
  }

  /** A gold chain hung from one end of a word's feet to the other, two for "chains", cut into its strips as the word is. */
  hang(cue: Cue, strips: Strip[], art: Art): void {
    const k = this.size * cue.shrink, { width, height } = art.size, feet = art.feet ?? []
    const from = Math.min(art.baseline.x + 0.12 * k, ...feet), to = Math.max(width - art.baseline.x - 0.12 * k, ...feet)
    const deep = Math.min(0.42 * k, 0.2 * (to - from) + 0.1 * k), tall = Math.ceil(deep + 0.4 * k), twice = /s\W*$/i.test(cue.text)
    const picture = tile(['chain', width, from, to, deep, k, twice], width, tall, (g) => goldChain(g, from, to, deep, k, twice))
    for (const strip of strips) {
      const chain = document.createElement('div')
      chain.className = 'wb-chain'
      Object.assign(chain.style, { top: `${height - art.baseline.y - 0.1 * k}px`, height: `${tall}px`, backgroundImage: `url("${picture}")`,
        backgroundSize: `${width}px ${tall}px`, backgroundPosition: `${strip._left}px 0px` })
      strip.appendChild(chain)
      strip._chain = chain
    }
    // Where its stones flare: the pendant's, and one off to either side.
    for (const [t, wide] of [[0.5, 0.85], [0.2, 0.45], [0.8, 0.45]] as const) {
      const x = from + (to - from) * t, y = t === 0.5 ? deep + PENDANT.down * k : 0.05 * k + deep * 4 * t * (1 - t)
      const strip = strips.find((strip) => x + strip._left >= 0 && x + strip._left < parseFloat(strip.style.width))
      if (!strip?._chain) continue
      const flare = within(strip._chain)
      flare.className = 'wb-flare'
      Object.assign(flare.style, { left: `${x + strip._left - wide * k / 2}px`, top: `${y - wide * k / 2}px`, width: `${wide * k}px`, height: `${wide * k}px` })
      ;(strip._flares ??= []).push(flare)
    }
  }

  /** A stone flares as it turns through the light, for a moment, now and then: `f` is where it stands. */
  flare(el: HTMLElement, f: string, start: number, random: () => number, loop: Move): void {
    const share = 0.55 + 0.45 * random(), dark = { transform: `${f} scale(0.1) rotate(20deg)`, opacity: 0 }
    loop(el, [{ transform: `${f} scale(0.1) rotate(0deg)`, opacity: 0, easing: 'cubic-bezier(0.3, 0, 0.3, 1)' }, { transform: `${f} scale(${share.toFixed(2)}) rotate(8deg)`, opacity: 1, offset: 0.14, easing: 'cubic-bezier(0.4, 0, 0.6, 1)' }, { ...dark, offset: 0.36 }, dark],
      { duration: 1700 + 1400 * random(), delay: start + 900 * random() })
  }

  /** A word made ready to break: under the whole of it, unseen until then, its pieces, cut along jagged lines from top
   *  to bottom, each with how far it slips and tips. "Heartbreak" parts at the heart, its halves falling open. */
  crack(cue: Cue, strips: Strip[], art: Art): void {
    const { width, height } = art.size, k = this.size * cue.shrink, random = seeded(Math.round(cue.start * 1000) + 5)
    const { after, pieces } = crackOf(cue.text), begins = art.baseline.x, long = width - 2 * begins, foot = height - art.baseline.y
    const seams = after != null ? [begins + measure(cue.text.slice(0, after), this.face, this.fontSize) * cue.shrink]
      : Array.from({ length: pieces - 1 }, (_, i) => begins + long * ((i + 1) / pieces + 0.12 * (random() - 0.5)))
    const lines = seams.map((at, i) => {
      const slant = after != null ? 0 : (i % 2 ? -1 : 1) * SLANT * k
      return Array.from({ length: 10 }, (_, n): Point => ({ x: at + slant * (n / 9 - 0.5) + (n % 2 ? 1 : -1) * (0.015 + 0.03 * random()) * k, y: n / 9 * height }))
    })
    const edge = (x: number): Point[] => [{ x, y: 0 }, { x, y: height }]
    const bounds = [edge(-width), ...lines, edge(2 * width)]
    const slips = Array.from({ length: pieces }, (_, i) => {
      if (after != null) return { x: (i ? 0.03 : -0.03) * k, y: 0.02 * k, turn: i ? 7 : -7 }
      if (!i) return { x: -0.04 * k, y: 0, turn: -1.5 }
      // Down along the crack, and a little off it.
      const y = (i % 2 ? 0.17 : 0.05) * k
      return { x: (0.03 + 0.05 * i) * k + (i % 2 ? y * SLANT * k / height : 0), y, turn: i % 2 ? 2.5 : -3 }
    })
    for (const strip of strips) {
      const at = strip._left, from = -at, to = from + parseFloat(strip.style.width)
      const here = slips.flatMap((slip, i) => {
        const left = bounds[i], right = bounds[i + 1]
        if (Math.min(...left.map((p) => p.x)) > to || Math.max(...right.map((p) => p.x)) < from) return []
        // A half of a heart tips about its foot at the crack, a piece about its own middle.
        const about = after != null ? seams[0] : ((i ? seams[i - 1] : begins) + (seams[i] ?? begins + long)) / 2
        return [{ slip, about, shape: [...left, ...[...right].reverse()].map((p) => `${(p.x + at).toFixed(1)}px ${p.y.toFixed(1)}px`).join(', ') }]
      })
      const [solid, ...bits] = this.parts(strip, 1 + here.length)
      bits.forEach((bit, i) => {
        Object.assign(bit.style, { opacity: '0', clipPath: `polygon(${here[i].shape})`, transformOrigin: `${(here[i].about + at).toFixed(1)}px ${foot}px` })
        bit._to = here[i].slip
      })
      strip._solid = solid
      strip._bits = bits
    }
  }

  /** A line of white powder under a word, from its first letter to its last, cut into its strips as the word is. */
  pour(cue: Cue, strips: Strip[], art: Art): void {
    const k = this.size * cue.shrink, { width, height } = art.size, from = art.baseline.x, to = width - art.baseline.x, tall = Math.ceil(0.2 * k)
    const picture = tile(['powder', width, from, to, k], width, tall, (g) => {
      const random = seeded(Math.round(width) + 7)
      for (let i = 0; i < 26 * (to - from) / k + 60; i++) {
        // Heaped along its middle, a few grains astray.
        const x = from + (to - from) * random(), off = (random() + random() + random() - 1.5) / 1.5, end = Math.min((x - from) / (0.12 * k), (to - x) / (0.12 * k), 1), y = tall / 2 + off * 0.075 * k * end
        const r = (0.012 + 0.022 * (1 - Math.abs(off)) * random()) * k, lit = Math.round(212 + 43 * (0.5 - 0.5 * off))
        g.fillStyle = `rgb(${lit}, ${lit}, ${Math.min(lit + 6, 255)})`
        g.beginPath()
        g.arc(x, y, r, 0, 2 * Math.PI)
        g.fill()
      }
    })
    for (const strip of strips) {
      const powder = document.createElement('div')
      powder.className = 'wb-chain'
      Object.assign(powder.style, { top: `${height - art.baseline.y + 0.05 * k}px`, height: `${tall}px`, backgroundImage: `url("${picture}")`, backgroundSize: `${width}px ${tall}px`, backgroundPosition: `${strip._left}px 0px` })
      strip.appendChild(powder)
      strip._powder = powder
    }
  }

  /** It goes up in one breath, from the first letter to the last, its grains drawn into the word; which has it, and starts. */
  snort(cue: Cue, index: number, strips: Strip[], at: number | null, sung: number, once: Move): void {
    if (at == null) { for (const strip of strips) if (strip._powder) strip._powder.style.opacity = '0'; return }
    const k = this.size * cue.shrink, random = seeded(Math.round(cue.start * 1000) + 91), long = Math.min(Math.max(0.8 * sung, 480), 1100), count = Math.max(strips.length, 1), word = strips[0]._word
    strips.forEach((strip, n) => {
      const when = 160 + long * n / count
      if (strip._powder) once(strip._powder, [{ opacity: 1 }, { opacity: 0 }], { duration: long / count + 60, delay: when })
      for (let i = 0; i < 3; i++) {
        const size = (0.03 + 0.03 * random()) * k, foot = { x: strip._spot.x + (random() - 0.5) * 0.2 * k, y: word.y - this.cap * cue.shrink / 2 - 0.12 * k }, [spot, deep] = this.onLens(foot, 0.06 * k)
        const grain = this.lay('wb-grain', index, word, size, size, spot, deep), f = grain._final, on = (0.35 + 0.5 * random()) * k, up = (0.35 + 0.35 * random()) * k
        once(grain, [{ transform: f, opacity: 0 }, { transform: `translate3d(${(0.25 * on).toFixed(1)}px, ${(-0.12 * up).toFixed(1)}px, 0px) ${f}`, opacity: 1, offset: 0.2, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)' }, { transform: `translate3d(${on.toFixed(1)}px, ${(-up).toFixed(1)}px, 0px) ${f} scale(0.3)`, opacity: 0.9, offset: 0.92 }, { transform: `translate3d(${on.toFixed(1)}px, ${(-up).toFixed(1)}px, 0px) ${f} scale(0.1)`, opacity: 0 }],
          { duration: 300 + 160 * random(), delay: when + 90 * i * random(), fill: 'none' })
      }
      // Lifted as the breath passes, then the jolt of it.
      once(strip, [{ translate: '0px 0px', easing: 'ease-out' }, { translate: `0px ${(-0.07 * k).toFixed(1)}px`, offset: 0.4, easing: 'ease-in-out' }, { translate: '0px 0px' }], { duration: 340, delay: when })
      once(strip, Array.from({ length: 11 }, (_, i) => ({ translate: `${((i % 2 ? 1 : -1) * 0.028 * k * (1 - i / 10)).toFixed(2)}px 0px`, filter: `brightness(${(1 + 0.7 * (1 - i / 10)).toFixed(2)})` })), { duration: 520, delay: 160 + long + 160, fill: 'none' })
    })
  }

  /** A country or its language, in the letters of its flag: the globe behind the block turns to it, and it's put up as it's called there,
   *  then turned over, strip by strip, into the word he says, as on a station's board. In a line about money some of theirs comes off it. */
  visit(cue: Cue, index: number, strips: Strip[], at: number | null, sung: number, once: Move): void {
    const nation = clothOf(cue.look)?.nation, k = this.size * cue.shrink
    if (!nation) return
    const [lat, lon] = nation.at, centre = { x: 0, y: 0 }
    if (!this.globe && cue.full) {
      // Behind the corners of the block, which bend back the furthest, and as large to the eye as if it weren't.
      const deep = Math.max(GLOBE.deep * this.size, 0.4 * this.size - this.onLens({ x: this.width / 2, y: this.blockHeight / 2 }, 0)[1]), wide = GLOBE.wide * this.blockHeight * (this.eye + deep) / (this.eye + GLOBE.deep * this.size)
      const el = this.lay('wb-globe', index, centre, wide, wide, centre, -deep), canvas = document.createElement('canvas')
      el.appendChild(canvas)
      el.style.opacity = '1'
      this.globe = { ball: new Globe(canvas, this.facing ?? lon - 80), wide, deep }
      once(el, [{ opacity: 0, transform: `${el._final} scale(0.72)` }, { opacity: 1, transform: el._final }], { duration: 620, delay: -260, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)', fill: 'both' })
    }
    if (this.globe) {
      const takes = Math.min(Math.max(1.1 * sung, 420), 1000), { ball, wide, deep } = this.globe
      ball.turn(lon, at == null ? 0 : takes, Math.max((at ?? 0) - 200, 0))
      this.facing = lon
      if (at != null) {
        const ping = this.lay('wb-ping', index, centre, 0.36 * wide, 0.36 * wide, { x: 0, y: 0.49 * wide * heightOn(lat) }, 0.1 * this.size - deep), f = ping._final
        once(ping, [{ transform: `${f} scale(0.05)`, opacity: 1 }, { transform: `${f} scale(1)`, opacity: 0 }], { duration: 1100, delay: takes - 260, easing: 'cubic-bezier(0.1, 0.6, 0.4, 1)', fill: 'none' })
      }
    }
    if (at == null) return
    const there = calledThere(cue.text)
    if (there) {
      const own = measure(cue.text, this.face, this.fontSize) * cue.shrink, theirs = measure(there, this.face, this.fontSize) * cue.shrink, fits = Math.min(1.12 * own / Math.max(theirs, 1), 1)
      const art = drawWord(there, this.face, this.fontSize * cue.shrink * fits, this.tintOf(cue), false, this.piece, cue.look)
      const boards = this.strips(art, cue.x + (own - theirs * fits) / 2, this.footOf(cue), index), stays = Math.min(Math.max(0.35 * sung, 150), 420)
      const over = (strip: Strip, n: number, of: number, comes: boolean, delay: number): void => {
        const f = strip._final, edge = { transform: `${f} rotateX(${comes ? 88 : -88}deg)` }, face = { transform: f, opacity: 1 }
        once(strip, comes ? [{ ...edge, opacity: 0 }, { ...edge, opacity: 1, offset: 0.01, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1.3)' }, face] : [{ ...face, easing: 'ease-in' }, { ...edge, opacity: 1, offset: 0.99 }, { ...edge, opacity: 0 }],
          { duration: comes ? 170 : 110, delay: delay + 130 * n / of, fill: comes ? 'backwards' : 'forwards' })
      }
      boards.forEach((board, n) => {
        // Not one of the word's own strips, which a list shows again.
        board.className += ' wb-there'
        board.style.opacity = '0'
        once(board, [{ opacity: 1 }, { opacity: 1 }], { duration: 260 + stays, delay: -110, fill: 'none' })
        over(board, n, boards.length, true, -110)
        over(board, n, boards.length, false, stays)
      })
      strips.forEach((strip, n) => over(strip, n, strips.length, true, stays + 110))
    }
    if (!cue.cash) return
    const random = seeded(Math.round(cue.start * 1000) + 57), word = strips[0]._word, long = measure(cue.text, this.face, this.fontSize) * cue.shrink
    for (let i = 0; i < 6; i++) {
      const [spot, deep] = this.onLens({ x: word.x + ((i + 0.5) / 6 - 0.5) * 0.95 * long, y: word.y }, -0.12 * k), sign = this.lay('wb-sign', index, word, k, 0.8 * k, spot, deep), f = sign._final
      sign.textContent = nation.sign
      Object.assign(sign.style, { fontSize: `${((0.36 + 0.24 * random()) * k).toFixed(1)}px`, lineHeight: `${(0.8 * k).toFixed(1)}px`, color: clothOf(cue.look)!.ink })
      const side = (random() - 0.5) * 1.3 * k, up = (0.75 + 0.65 * random()) * k, turn = (random() - 0.5) * 50
      once(sign, [{ transform: `${f} scale(0.3)`, opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.6 }, { transform: `translate3d(${side.toFixed(1)}px, ${(-up).toFixed(1)}px, 0px) ${f} rotate(${turn.toFixed(0)}deg)`, opacity: 0 }],
        { duration: 900 + 400 * random(), delay: 60 + 40 * i, easing: 'cubic-bezier(0.1, 0.6, 0.4, 1)', fill: 'none' })
    }
  }

  /** A cigarette's word made ready to burn: in each strip its paper, the ash it goes to, and what's glowing between them. */
  roll(cue: Cue, strips: Strip[]): void {
    const [ash, coal] = (['ash', 'coal'] as const).map((look) => drawWord(cue.text, this.face, this.fontSize * cue.shrink, this.tintOf(cue), false, this.piece, look))
    for (const strip of strips) {
      const [paper] = this.parts(strip, 1), rest = [ash, coal].map((art) => {
        const part = within(strip)
        part.className = 'wb-part'
        Object.assign(part.style, { backgroundImage: `url("${art.picture}")`, backgroundSize: `${art.size.width}px ${art.size.height}px`, backgroundPosition: `${strip._left}px 0px`, clipPath: 'inset(0 0 0 100%)' })
        return part
      })
      strip._bits = [paper, ...rest]
    }
  }

  /** It burns down from its far end, a glow with a ragged edge creeping along its letters; what it leaves is ash, some of which drops, and
   *  smoke curls up from where it's burning. Set afresh, it has burnt as far as it does. */
  burn(cue: Cue, index: number, strips: Strip[], art: Art, at: number | null, start: number, loop: Move, once: Move): void {
    const k = this.size * cue.shrink, random = seeded(Math.round(cue.start * 1000) + 47), word = strips[0]._word, long = art.size.width - 2 * art.baseline.x, STEPS = 24
    const from = art.baseline.x + long + 0.1 * k, to = art.baseline.x + 0.42 * long, line = (t: number): number => from + (to - from) * t
    const ragged = [0, 0.05, -0.02, 0.04, -0.04, 0.03, 0].map((by) => by * k)
    for (const strip of strips) {
      const left = -strip._left, wide = parseFloat(strip.style.width), [paper, ash, coal] = strip._bits ?? []
      if (!coal) continue
      const edge = (x: number): string[] => ragged.map((by, i) => `${Math.min(Math.max(x + by - left, 0), wide).toFixed(1)}px ${(i / (ragged.length - 1) * 100).toFixed(1)}%`)
      const shapes: [Bit, (x: number) => string][] = [
        [paper, (x) => `polygon(0px 0%, ${edge(x).join(', ')}, 0px 100%)`],
        [ash, (x) => `polygon(${wide.toFixed(1)}px 0%, ${edge(x).join(', ')}, ${wide.toFixed(1)}px 100%)`],
        [coal, (x) => `polygon(${[...edge(x - 0.03 * k), ...edge(x + 0.1 * k).reverse()].join(', ')})`],
      ]
      for (const [part, shape] of shapes) {
        part.style.clipPath = shape(line(at == null ? 1 : 0))
        once(part, Array.from({ length: STEPS + 1 }, (_, i) => ({ clipPath: shape(line(i / STEPS)) })), { duration: BURNS, delay: 80, easing: 'linear' })
      }
      loop(coal, [{ filter: 'brightness(0.85)' }, { filter: 'brightness(1.25)' }], { duration: 640, direction: 'alternate', easing: 'ease-in-out' })
    }
    const spotAt = (t: number, up = 0): [Point, number] => this.onLens({ x: word.x - art.size.width / 2 + line(t), y: word.y + up }, 0.08 * k)
    const place = ([spot, deep]: [Point, number]): string => `translate3d(${spot.x.toFixed(1)}px, ${(-spot.y).toFixed(1)}px, ${deep.toFixed(1)}px)`
    const creep = Array.from({ length: 7 }, (_, i) => ({ transform: place(spotAt(i / 6)) }))
    const [spot, deep] = spotAt(1), glow = this.lay('wb-coalglow', index, word, 1.1 * k, 1.1 * k, spot, deep), smoke = this.lay('wb-wisps', index, word, 0.5 * k, 0.5 * k, spot, deep)
    for (const el of [glow, smoke]) { el.style.opacity = '1'; once(el, creep, { duration: BURNS, delay: 80, easing: 'linear', fill: 'both' }) }
    once(glow, [{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'ease-out', fill: 'both' })
    // So many, each so faint, that they run together into one thread that curls and thins out.
    for (let i = 0; i < 26; i++) {
      const puff = within(smoke), sway = 0.17 * k * Math.sin(i / 26 * 4 * Math.PI) + 0.03 * (random() - 0.5) * k, up = (2 + 0.12 * random()) * k
      loop(puff, [{ transform: 'translate(0px, 0px) scale(0.16, 0.42)', opacity: 0 }, { opacity: 0.5, offset: 0.06 }, { transform: `translate(${(0.7 * sway).toFixed(1)}px, ${(-0.3 * up).toFixed(1)}px) scale(0.26, 0.6)`, opacity: 0.42, offset: 0.3 },
        { transform: `translate(${(-1.1 * sway).toFixed(1)}px, ${(-0.65 * up).toFixed(1)}px) scale(0.55, 0.85)`, opacity: 0.22, offset: 0.65 }, { transform: `translate(${(2 * sway).toFixed(1)}px, ${(-up).toFixed(1)}px) scale(1.3, 1.2)`, opacity: 0 }],
        { duration: 2600, delay: start + 60 + 100 * i, fill: 'backwards' })
    }
    if (at == null) return
    for (let i = 0; i < 9; i++) {
      const t = (i + 0.6) / 9, size = (0.05 + 0.06 * random()) * k, [spot, deep] = spotAt(t, (0.1 - 0.4 * random()) * this.cap), flake = this.lay('wb-ashes', index, word, 1.7 * size, size, { x: spot.x + 0.14 * k, y: spot.y }, deep), f = flake._final
      const side = (random() - 0.3) * 0.5 * k, down = (1 + 0.7 * random()) * k, turn = 200 * (random() - 0.5)
      once(flake, [{ transform: f, opacity: 0 }, { opacity: 0.95, offset: 0.08 }, { transform: `translate3d(${side.toFixed(1)}px, ${(0.5 * down).toFixed(1)}px, 0px) ${f} rotate(${turn.toFixed(0)}deg)`, opacity: 0.9, offset: 0.6 }, { transform: `translate3d(${(0.4 * side).toFixed(1)}px, ${down.toFixed(1)}px, 0px) ${f} rotate(${(2 * turn).toFixed(0)}deg)`, opacity: 0 }],
        { duration: 1100 + 400 * random(), delay: 80 + BURNS * t + 120 * random(), easing: 'cubic-bezier(0.4, 0, 0.8, 0.8)', fill: 'none' })
    }
  }

  /** Cupid's arrow: in from off the block and through the word, its tail this side of the letters and its point beyond them. They jolt,
   *  it quivers, and they flush. Where he's said to shoot, it's that word it hits, and his name only flushes. */
  strike(cue: Cue, index: number, strips: Strip[], at: number | null, once: Move): void {
    const k = this.size * cue.shrink, word = strips[0]._word, long = Math.max(measure(cue.text, this.face, this.fontSize) * cue.shrink + 2.5 * k, 4.2 * k), random = seeded(Math.round(cue.start * 1000) + 39)
    const flies = 190, [middle, deep] = this.onLens({ x: word.x, y: word.y + 0.02 * k }, 0), after = this.cues.slice(index + 1, index + 4).filter((next) => next.page === cue.page)
    const aims = after.some((next) => next.act === 'cupid'), lean = after[0]?.row === cue.row ? 17 : 9
    for (const before of aims ? [] : [false, true]) {
      const arrow = this.lay('wb-arrow', index, word, long, long * ARROW.tall / ARROW.wide, middle, deep + (before ? 0.1 : -0.22) * k, ` rotateZ(${lean}deg)`), f = arrow._final
      void pictureOf('arrow', arrowDrawn).then((picture) => { arrow.style.backgroundImage = picture })
      if (before) arrow.style.clipPath = 'inset(-20% 57% -20% -5%)'
      arrow.style.opacity = '1'
      once(arrow, [{ transform: `${f} translateX(${(-8 * this.size).toFixed(1)}px)`, opacity: 0 }, { opacity: 1, offset: 0.15 }, { transform: f, opacity: 1 }], { duration: flies, delay: -flies, easing: 'linear', fill: 'both' })
      once(arrow, Array.from({ length: 13 }, (_, i) => ({ transform: `${f} rotateZ(${((i % 2 ? -1 : 1) * (i ? 3.2 : 0) * (1 - i / 12) ** 1.4).toFixed(2)}deg)` })), { duration: 780, easing: 'linear', fill: 'none' })
    }
    for (const strip of strips) {
      const { _lit: lit } = strip
      if (lit && at == null) lit.style.opacity = '0.75'
      if (lit) once(lit, [{ opacity: 0, easing: 'ease-out' }, { opacity: 1, offset: 0.2, easing: 'ease-in-out' }, { opacity: 0.75 }], { duration: 1100, delay: -20, fill: 'both' })
      if (!aims) once(strip, [{ translate: '0px 0px', easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)' }, { translate: `${(0.2 * k).toFixed(1)}px ${(0.03 * k).toFixed(1)}px`, offset: 0.14, easing: 'ease-in-out' }, { translate: `${(-0.05 * k).toFixed(1)}px 0px`, offset: 0.48, easing: 'ease-in-out' }, { translate: '0px 0px' }], { duration: 520, fill: 'none' })
    }
    if (at == null || aims) return
    this.shake(at / 1000, 0.6)
    for (let i = 0; i < 6; i++) {
      const wide = (0.2 + 0.16 * random()) * k, side = (random() - 0.4) * 1.9 * k, up = (0.7 + 0.8 * random()) * k, heart = this.lay('wb-heart', index, word, wide, wide / 1.1, middle, deep - 0.1 * k), f = heart._final
      heart.style.backgroundImage = `url("${heartDrawn()}")`
      once(heart, [{ transform: `${f} scale(0.3)`, opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: `translate3d(${side.toFixed(1)}px, ${(-up).toFixed(1)}px, 0px) ${f} rotate(${(0.02 * side).toFixed(0)}deg)`, opacity: 0 }], { duration: 900 + 400 * random(), delay: 25 * i, easing: 'cubic-bezier(0.1, 0.6, 0.4, 1)', fill: 'none' })
    }
  }

  /** A phony word's gold, laid over the plastic in flakes with ragged edges, each of which can come off by itself. */
  gild(cue: Cue, index: number, strips: Strip[]): void {
    const { picture, size, top = 0, foot = size.height } = drawWord(cue.text, this.face, this.fontSize * cue.shrink, this.tintOf(cue), false, this.piece, 'till', this.glow?.length ? this.glow[index % this.glow.length] : null, false, false)
    const random = seeded(Math.round(cue.start * 1000) + 83), k = this.size * cue.shrink
    // Where one row of flakes ends and the next begins, at every edge between two strips, so they meet there too.
    const seams = Array.from({ length: strips.length + 1 }, () => Array.from({ length: FLAKES - 1 }, (_, i) => top + (foot - top) * ((i + 1) / FLAKES + 0.17 * (random() - 0.5))))
    strips.forEach((strip, n) => {
      const wide = parseFloat(strip.style.width), middle = seams[n].map((y, i) => (y + seams[n + 1][i]) / 2 + 0.07 * (random() - 0.5) * k)
      strip._bits = Array.from({ length: FLAKES }, (_, i) => {
        const flake = document.createElement('div') as Bit, along = (row: number): [number, number][] => (row < 0 ? [[0, 0], [wide, 0]] : row === FLAKES - 1 ? [[0, size.height], [wide, size.height]] : [[0, seams[n][row]], [wide / 2, middle[row]], [wide, seams[n + 1][row]]])
        flake.className = 'wb-part'
        const edge = [...along(i - 1), ...along(i).reverse()].map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`)
        Object.assign(flake.style, { backgroundImage: `url("${picture}")`, backgroundSize: `${size.width}px ${size.height}px`, backgroundPosition: `${strip._left}px 0px`, clipPath: `polygon(${edge.join(', ')})`,
          transformOrigin: `50% ${((edge.length ? (i + 0.5) / FLAKES * (foot - top) + top : 0)).toFixed(1)}px` })
        // A few of them hold on.
        flake._to = { x: 0, y: random() < HOLDS ? 0 : 1, turn: 0 }
        strip.appendChild(flake)
        return flake
      })
    })
  }

  /** Where a blade goes through a word, in its picture: the point in the middle of its letters, and how much the cut climbs. */
  slash(cue: Cue, art: Art): Point & { climb: number } {
    const { width, height } = art.size, foot = height - art.baseline.y, tall = this.cap * cue.shrink
    return { x: width / 2, y: foot - 0.48 * tall, climb: Math.min(0.7 * tall / Math.max(width - 2 * art.baseline.x, 1), 0.5) }
  }

  /** A word made ready to be cut in two: under the whole of it, unseen until then, what's over the cut and what's under it,
   *  each with how far it slides along it. */
  slice(cue: Cue, strips: Strip[], art: Art): void {
    const cut = this.slash(cue, art), k = this.size * cue.shrink, far = 2 * art.size.height, slide = 0.055 * k
    for (const strip of strips) {
      const from = -4, to = parseFloat(strip.style.width) + 4, y = (x: number): string => `${x.toFixed(1)}px ${(cut.y - cut.climb * (x - strip._left - cut.x)).toFixed(2)}px`
      const [solid, ...halves] = this.parts(strip, 3)
      halves.forEach((half, i) => {
        const past = i ? far : -far, way = i ? -1 : 1
        Object.assign(half.style, { opacity: '0', clipPath: `polygon(${y(from)}, ${y(to)}, ${to}px ${past}px, ${from}px ${past}px)` })
        half._to = { x: way * slide, y: way * (-cut.climb * slide - 0.012 * k), turn: 0 }
      })
      strip._solid = solid
      strip._bits = halves
    }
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
    if (flow.kind === 'wave' || flow.kind === 'mirror') Object.assign(inner.style, { left: `${offset}px`, width: `${width + p}px`, height: `${height}px`, backgroundImage: picture, backgroundSize: `${p}px ${height}px` })
    else if (flow.kind === 'stain') Object.assign(inner.style, { left: `${offset}px`, width: `${width}px`, height: `${height}px`, backgroundImage: picture, backgroundSize: `${width}px ${height}px`, transformOrigin: `${flow.from!.x}px ${flow.from!.y}px` })
    else if (flow.kind === 'rise') Object.assign(inner.style, { left: `${offset}px`, width: `${width}px`, height: `${height + p}px`, backgroundImage: picture, backgroundSize: `${p}px ${p}px` })
    // The glint waits just before the word.
    else Object.assign(inner.style, { left: `${offset - p}px`, width: `${p}px`, height: `${height}px` })
    strip._gems = flow.gems?.map((sheet) => {
      const gems = within(box)
      gems.className = 'wb-gems'
      Object.assign(gems.style, { left: `${offset}px`, width: `${width}px`, height: `${height}px`, backgroundImage: `url("${sheet}")`, backgroundSize: `${flow.round}px ${height}px`, opacity: '0' })
      return gems
    })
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
      } else if (flow.kind === 'mirror') {
        // The world goes by in it, and a light catches on its edge.
        loop(inner, [{ transform: 'translateX(0px)' }, { transform: `translateX(${-flow.period}px)` }], { duration: 6500 })
        this.beads(cue, index, art, 'star', '#ffffff', start, 2, loop)
      } else if (flow.kind === 'stain') once(inner, [{ transform: 'scale(0.12)', opacity: 0 }, { opacity: 1, offset: 0.25 }, { transform: 'scale(1)', opacity: 1 }], { duration: 1500, delay: 160, easing: 'cubic-bezier(0.25, 0.5, 0.4, 1)', fill: 'both' })
      else if (flow.kind === 'rise') loop(inner, [{ transform: 'translateY(0px)' }, { transform: `translateY(${-flow.period}px)` }], { duration: 1100 })
      else {
        const past = `translateX(${art.size.width + flow.period}px)`
        loop(inner, [{ transform: 'translateX(0px)', easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }, { transform: past, offset: 0.3 }, { transform: past }], { duration: 3400, delay: start })
      }
    }
    const ink = cssColor(this.tintOf(cue))
    switch (cue.act) {
      case 'liquid':
        if (isFizzy(cue.text)) this.beads(cue, index, art, 'bubble', ink, start, 5, loop)
        else this.beads(cue, index, art, 'drop', ink, start, isRunny(cue.text) ? 4 : 2, loop)
        break
      case 'tears': this.weep(cue, index, strips, art, at, start, loop); break
      case 'drip': this.beads(cue, index, art, 'drop', ink, start, 3, loop); break
      case 'flame': this.beads(cue, index, art, 'ember', ink, start, 3, loop); break
      case 'frost': {
        // Setting with a shiver.
        const d = 0.02 * k
        for (const strip of strips) once(strip, [{ translate: '0px 0px' }, { translate: `${d}px 0px` }, { translate: `${-d}px 0px` }, { translate: `${d / 2}px 0px` }, { translate: '0px 0px' }], { duration: 260, fill: 'none' })
        break
      }
      case 'jewel': {
        // Every facet blazes as it lands; then they take turns, and here and there one flares.
        for (const strip of strips) strip._gems?.forEach((gems, n) => {
          loop(gems, [{ opacity: 0 }, { opacity: 0.15, offset: 0.3 }, { opacity: 1, offset: 0.5 }, { opacity: 0.15, offset: 0.7 }, { opacity: 0 }], { duration: 1300 + 550 * n, delay: start + 350 * n, easing: 'ease-in-out' })
          once(gems, [{ opacity: 1 }, { opacity: 0 }], { duration: 650, easing: 'cubic-bezier(0.4, 0, 0.6, 1)', fill: 'none' })
        })
        this.beads(cue, index, art, 'flare', ink, start, cue.full ? 5 : 3, loop)
        if (!cue.full) break
        // The room it throws its colors round.
        const word = strips[0]._word, wide = Math.min(art.size.width + 2.4 * k, 8 * k), prism = this.lay('wb-prism', index, word, wide, wide, word, -0.9 * k), f = prism._final
        if (at == null) prism.style.opacity = '0.4'
        else once(prism, [{ opacity: 0 }, { opacity: 0.75, offset: 0.3 }, { opacity: 0.4 }], { duration: 1300, easing: 'ease-in-out', fill: 'both' })
        loop(prism, [{ transform: `${f} rotate(0deg)` }, { transform: `${f} rotate(360deg)` }], { duration: 48000 })
        break
      }
      case 'halt': {
        // Everything stands still until the next word, or for a beat.
        const next = this.cues[index + 1]
        if (at != null && cue.full) this.drag(at, Math.min(Math.max(next ? (next.start - cue.start) * 1000 / this.rate - 60 : Infinity, STANDS[0]), STANDS[1]), 0)
        break
      }
      case 'bass':
      case 'sing': {
        // With the music itself, where that's heard (sound); without, as it might go.
        const d = BOOMS * k, throws: Keyframe[] = [{ translate: '0px 0px 0px' }, { translate: `${d}px ${-0.6 * d}px ${0.3 * k}px`, offset: 0.07 }, { translate: `${-0.8 * d}px ${0.7 * d}px ${0.2 * k}px`, offset: 0.15 }, { translate: `${0.4 * d}px ${0.3 * d}px ${0.1 * k}px`, offset: 0.24 }, { translate: '0px 0px 0px', offset: 0.4 }, { translate: '0px 0px 0px' }]
        for (const strip of strips) {
          if (this.meter) strip.style.transition = 'translate 50ms linear, transform 50ms linear'
          else if (cue.act === 'bass') loop(strip, throws, { duration: 560, delay: start })
          else loop(strip, Array.from({ length: 13 }, (_, i) => this.waved(strip, 0.5 * WAVES, i / 6 * Math.PI)), { duration: 950, delay: start })
        }
        break
      }
      case 'pluck': this.strum(cue, index, strips, art, start, loop, once); break
      case 'tick': {
        // Rocking with each tick, all of it at once; at its fullest its letters first tick once round, a clock behind them.
        const word = strips[0]._word, round = cue.full ? TICKS * TICKED : 0
        const stand = (turn: number, offset: number): Keyframe => { const { x, y } = this.turned(word, turn); return { translate: `${x.toFixed(2)}px ${y.toFixed(2)}px`, rotate: `${turn}deg`, offset } }
        for (const strip of strips) loop(strip, [stand(TOCK, 0), stand(TOCK, 0.45), stand(-1.6 * TOCK, 0.48), stand(-TOCK, 0.53), stand(-TOCK, 0.95), stand(1.6 * TOCK, 0.98), stand(TOCK, 1)], { duration: 1000, delay: start + round, composite: 'add' })
        if (!cue.full) break
        for (const { _nine: letter, _shade: shade } of strips) {
          if (letter) once(letter, TICKING, { duration: round, fill: 'none' })
          if (shade) once(shade, [{ opacity: 0 }, { opacity: 1 }], { duration: 350, delay: round, easing: 'ease-out', fill: 'backwards' })
        }
        const wide = 2.7 * k, clock = this.lay('wb-clock', index, word, wide, wide, word, -1.1 * k), hand = within(clock)
        clock.style.backgroundImage = `url("${clockDrawn(ink)}")`
        hand.className = 'wb-hand'
        if (at == null) clock.style.opacity = '0.5'
        else once(clock, [{ opacity: 0 }, { opacity: 0.5 }], { duration: 450, delay: -120, easing: 'ease-out' })
        once(hand, TICKING, { duration: round, fill: 'none' })
        loop(hand, [{ rotate: '0deg' }, { rotate: '360deg' }], { duration: 60000, easing: 'steps(60)', delay: start + round })
        break
      }
      case 'photo': this.print(cue, index, strips, art, at, once); break
      case 'mirror': this.reflect(cue.rows, at); break
      case 'holy':
      case 'float': {
        const up = `0px ${-0.16 * k}px`, floats = cue.act === 'holy' ? [...strips, ...this.hallow(cue, index, strips, art, start, loop, once)] : strips
        floats.forEach((strip, n) => {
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
      case 'purr': {
        // Sultry: it glows rose and breathes for as long as it's up, a slow lean rolling along it end to end, with a fine
        // purr trembling under it; at its fullest the glow blooms warmer.
        for (const { _lit: lit } of strips) {
          if (!lit) continue
          const low = cue.full ? 0.72 : BLUSH, high = cue.full ? 1 : 0.68
          if (at == null) { lit.style.opacity = String(cue.full ? 0.85 : BLUSH); continue }
          once(lit, [{ opacity: 0, easing: 'ease-out' }, { opacity: high, offset: 0.3, easing: 'ease-in-out' }, { opacity: low }], { duration: 1300, delay: -80, fill: 'both' })
          loop(lit, [{ opacity: low }, { opacity: high }], { duration: 1500, delay: start + 1300, direction: 'alternate', easing: 'ease-in-out' })
        }
        if (at == null) break
        const buzz = 0.012 * k, sway = 0.05 * k
        strips.forEach((strip, n) => {
          const tremble: Keyframe[] = [{ translate: '0px 0px' }, ...Array.from({ length: 5 }, () => ({ translate: `${((random() - 0.5) * 2 * buzz).toFixed(2)}px ${((random() - 0.5) * 2 * buzz).toFixed(2)}px` })), { translate: '0px 0px' }]
          loop(strip, tremble, { duration: 230, composite: 'add' })
          loop(strip, [{ translate: '0px 0px', easing: 'ease-in-out' }, { translate: `${sway}px 0px`, offset: 0.25, easing: 'ease-in-out' }, { translate: '0px 0px', offset: 0.5, easing: 'ease-in-out' }, { translate: `${-sway}px 0px`, offset: 0.75, easing: 'ease-in-out' }, { translate: '0px 0px' }],
            { duration: 2600, delay: start + 70 * n, composite: 'add' })
        })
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
      case 'nines': {
        // In as 666, then turned over one after another, their shadow coming in once they stand. Set afresh, they're
        // 999 already.
        const nines = strips.flatMap((strip) => strip._nine ?? [])
        nines.forEach((nine, n) => once(nine, NINE.frames, { duration: NINE.duration, delay: NINE.delay + n * NINE.apart, easing: NINE.easing, fill: 'backwards' }))
        const stand = NINE.delay + (nines.length - 1) * NINE.apart + NINE.duration
        for (const strip of strips) if (strip._shade) once(strip._shade, [{ opacity: 0 }, { opacity: 1 }], { duration: 350, delay: stand, easing: 'ease-out', fill: 'backwards' })
        break
      }
      case 'pill': {
        // Woozy: swaying in a slow wave from end to end, with a few pills tumbling off.
        const w = 0.03 * k, ease = 'ease-in-out'
        strips.forEach((strip, n) => loop(strip, [{ translate: '0px 0px', easing: ease }, { translate: `${w}px ${-1.7 * w}px`, easing: ease }, { translate: '0px 0px', easing: ease },
          { translate: `${-w}px ${1.7 * w}px`, easing: ease }, { translate: '0px 0px' }], { duration: 2800, delay: start + n * 170 }))
        this.beads(cue, index, art, 'pill', ink, start, 3, loop)
        break
      }
      case 'treat':
        // Sprinkles tumbling off a cake, crumbs off a cookie.
        if (cue.look === 'cookie') this.beads(cue, index, art, 'chip', '#b87a36', start, 5, loop)
        else this.beads(cue, index, art, 'sprinkle', ink, start, 6, loop)
        break
      case 'cash':
        this.beads(cue, index, art, 'bill', ink, start, 3, loop)
        break
      case 'car': if (at != null) this.headlights(cue, index, strips, art, at - LANDS); break
      case 'skid': if (at != null) this.skid(cue, index, strips, art, at - LANDS); break
      case 'shot': if (at != null) this.shoot(cue, index, strips, art, at); break
      case 'voices': {
        this.whisperers(cue, index, strips, art, start, loop)
        // The word itself can't keep still, all of it at once.
        const jerk = (): string => `${(random() - 0.5) * 0.14 * k}px ${(random() - 0.5) * 0.1 * k}px`, [a, b, c, d] = [jerk(), jerk(), jerk(), jerk()]
        for (const strip of strips) {
          once(strip, [{ translate: '0px 0px' }, { translate: a }, { translate: b }, { translate: c }, { translate: '0px 0px' }], { duration: 300, composite: 'add', fill: 'none' })
          loop(strip, [{ translate: '0px 0px' }, { translate: '0px 0px', offset: 0.86 }, { translate: d, offset: 0.89 }, { translate: a, offset: 0.93 }, { translate: b, offset: 0.96 }, { translate: '0px 0px' }], { duration: 1500, delay: start + 300, composite: 'add' })
        }
        break
      }
      case 'scream': {
        // Its letters drawn out tall and trembling for as long as he holds it, and the lens with them.
        if (at == null) break
        const time = Math.min(Math.max(sung, 420), 2600), all = time + 520, tall = (by: number): string => ` scale(1, ${by})`
        // A wave runs along it, so no letter tears where two strips of it meet.
        const jolts = [0, 1, 2].map(() => ({ x: (random() - 0.5) * 0.08 * k, phase: 2 * Math.PI * random() }))
        for (const strip of strips) {
          const f = strip._final, [a, b, c] = jolts.map(({ x, phase }) => `${x}px ${0.05 * k * Math.sin(phase + 2.4 * strip._spot.x / k)}px`)
          once(strip, [{ transform: f + tall(1), easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' }, { transform: f + tall(1.62), offset: 130 / all }, { transform: f + tall(1.44), offset: time / all, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }, { transform: f + tall(1) }], { duration: all, fill: 'none' })
          once(strip, [{ translate: '0px 0px' }, { translate: a }, { translate: b }, { translate: c }, { translate: '0px 0px' }], { duration: 105, iterations: Math.ceil(time / 105), composite: 'add', fill: 'none' })
        }
        this.tremble(at, time)
        break
      }
      case 'dream':
        // Breathing in and out, slowly; sleep with its z's, a dream with a glimmer or two.
        for (const strip of strips) {
          const { _spot: spot, _word: word, _final: final } = strip, full = this.bulge({ x: word.x + (spot.x - word.x) * 1.05, y: word.y + (spot.y - word.y) * 1.05 }, 0.05 * k, 1.05)
          loop(strip, [{ transform: final }, { transform: full }], { duration: 2100, delay: start + 900, direction: 'alternate', easing: 'ease-in-out' })
        }
        if (isSleep(cue.text)) this.snore(cue, index, strips, art, start, loop)
        else if (!isNightmare(cue.text)) this.beads(cue, index, art, 'star', ink, start, 4, loop)
        this.doze(at)
        break
      case 'wake': {
        // Its eyes: half open, shut again, and wide.
        if (at == null) break
        const open = (by: number): string => ` scale(1, ${by})`
        for (const strip of strips) {
          const f = strip._final
          strip.animate([{ transform: f + open(0.04), easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }, { transform: f + open(0.5), offset: 0.32, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }, { transform: f + open(0.05), offset: 0.5, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' }, { transform: f + open(1.12), offset: 0.8, easing: 'ease-in-out' }, { transform: f + open(1) }],
            { duration: 640, delay: Math.max(at - LANDS, 0), fill: 'backwards' })
        }
        if (this.dream) { this.dazzle(at); this.signal({ kind: 'slam', strength: 0.7 }, at / 1000) }
        break
      }
      case 'fast': if (at != null) this.streak(cue, index, strips, art, at - LANDS); break
      case 'slow':
        // Drawn out wide, a slow swell running along it, and everything else slowed down with it.
        if (at != null) {
          const time = Math.min(Math.max(1.6 * sung, 1300), 2400)
          strips.forEach((strip, n) => {
            const { _spot: spot, _word: word, _final: final } = strip, wide = `${this.bulge({ x: word.x + (spot.x - word.x) * 1.16, y: spot.y })} scale(1.16, 1)`
            strip.animate([{ transform: final, easing: 'cubic-bezier(0.3, 0, 0.4, 1)' }, { transform: wide, offset: 0.6, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }, { transform: final }], { duration: time + CATCH, delay: at })
            strip.animate([{ translate: '0px 0px', easing: 'ease-in-out' }, { translate: `0px ${0.1 * k}px`, offset: 0.35, easing: 'ease-in-out' }, { translate: `0px ${-0.05 * k}px`, offset: 0.75, easing: 'ease-in-out' }, { translate: '0px 0px' }], { duration: time, delay: at + 70 * n, composite: 'add' })
          })
          this.drag(at, time)
        }
        break
      case 'phone': this.buzz(cue, index, strips, art, at, loop, once); break
      case 'pain':
        // It flinches: shrinks back, shuddering, and comes back slowly. The bruise is in its letters (stain).
        if (at == null) break
        for (const strip of strips) {
          const { _spot: spot, _word: word, _final: final } = strip, small = (by: number, back: number, x: number): string => `translate3d(${x * k}px, 0px, ${-back * k}px) ${this.bulge({ x: word.x + (spot.x - word.x) * by, y: word.y + (spot.y - word.y) * by }, 0, by)}`
          strip.animate([{ transform: final, easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)' }, { transform: small(0.84, 0.6, 0.05), offset: 0.1 }, { transform: small(0.85, 0.6, -0.045), offset: 0.18 }, { transform: small(0.86, 0.55, 0.035), offset: 0.26 }, { transform: small(0.87, 0.5, -0.02), offset: 0.34, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }, { transform: final }], { duration: 900, delay: at })
        }
        this.shake(at / 1000, 0.7)
        break
      case 'love':
        // It flushes, and at its fullest stays so, a heart of light beating behind it.
        for (const { _lit: lit } of strips) {
          if (!lit) continue
          if (at == null) lit.style.opacity = cue.full ? '1' : String(BLUSH)
          else if (cue.full) once(lit, [{ opacity: 0 }, { opacity: 1 }], { duration: 560, delay: -80, easing: 'ease-out', fill: 'both' })
          else once(lit, [{ opacity: 0, easing: 'ease-out' }, { opacity: 0.95, offset: 0.25, easing: 'ease-in-out' }, { opacity: BLUSH }], { duration: 1500, delay: -80, fill: 'both' })
        }
        if (cue.full) {
          const word = strips[0]._word, wide = Math.max(1.3 * art.size.width, 3.6 * k), heart = this.lay('wb-heart', index, word, wide, wide / 1.1, word, -1.3 * k), f = heart._final
          heart.style.backgroundImage = `url("${heartDrawn()}")`
          if (at == null) heart.style.opacity = '0.5'
          else once(heart, [{ opacity: 0 }, { opacity: 0.5 }], { duration: 900, easing: 'ease-out' })
          loop(heart, [1, 1.09, 1.01, 1.05, 1, 1].map((by, i) => ({ transform: `${f} scale(${by})`, offset: [0, 0.12, 0.26, 0.36, 0.56, 1][i], easing: 'ease-in-out' })), { duration: 1450, delay: start })
        }
        break
      case 'eyes': this.watch(cue, index, strips, art, at, start, sung, loop, once); break
      case 'hush':
        // Said close by and small, and the others go dim to let it be heard.
        for (const strip of strips) {
          const { _spot: spot, _word: word } = strip
          const small = (by: number): string => `translate3d(0px, 0px, ${0.3 * k}px) ${this.bulge({ x: word.x + (spot.x - word.x) * by, y: word.y + (spot.y - word.y) * by }, 0, by)}`
          strip._final = strip.style.transform = small(0.66)
          if (at != null) strip.animate([{ transform: small(0.56) }, { transform: small(0.66) }], { duration: LANDS + Math.max(sung, 500), delay: Math.max(at - LANDS, 0), easing: 'ease-out', fill: 'backwards' })
        }
        if (at != null) for (const layer of this.pageLayers) {
          if (layer._seed === index || layer.className !== 'wb-strip') continue
          layer.animate([{ opacity: 1, easing: 'ease-out' }, { opacity: 0.2, offset: 0.16 }, { opacity: 0.2, offset: 0.62, easing: 'ease-in-out' }, { opacity: 1 }], { duration: Math.min(sung, 1600) + 1300, delay: Math.max(at - LANDS, 0) })
        }
        break
      case 'light':
      case 'out': {
        // Catching like a neon tube, then burning with a blink now and then; "lights out", and it dies as "out" is sung.
        const dies = cue.act === 'out' ? Math.max(((this.cues[index + 1]?.start ?? cue.end) - cue.start) * 1000 / this.rate, 250) + 120 : null
        for (const { _lit: lit } of strips) {
          if (!lit) continue
          if (at == null) { if (dies) lit.style.opacity = '0'; continue }
          once(lit, [0, 0, 1, 0.1, 0.1, 0.9, 0.15, 0.15, 1, 0.7, 1].map((opacity, i) => ({ opacity, offset: [0, 0.1, 0.13, 0.2, 0.34, 0.37, 0.46, 0.62, 0.65, 0.78, 1][i] })), { duration: dies ? Math.min(dies, 620) : 620, delay: -140, fill: 'both' })
          if (dies) once(lit, [{ opacity: 1 }, { opacity: 0.15, offset: 0.12 }, { opacity: 0.8, offset: 0.25 }, { opacity: 0, offset: 0.4 }, { opacity: 0.35, offset: 0.55 }, { opacity: 0 }], { duration: 420, delay: dies })
          else loop(lit, [{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0.45, offset: 0.815 }, { opacity: 1, offset: 0.83 }, { opacity: 0.6, offset: 0.86 }, { opacity: 1, offset: 0.875 }, { opacity: 1 }], { duration: 2900 + 900 * random(), delay: start + 620 })
        }
        break
      }
      case 'dark': this.fall('dark', at, sung); break
      case 'night':
        this.fall('night', at, sung)
        this.beads(cue, index, art, 'star', ink, start, 7, loop)
        break
      case 'dust':
        // Crumbling from its far end as it's let go, the grains blown off that way, and a trace of it left.
        strips.forEach((strip, n) => {
          if (!strip._solid) return
          if (at == null) { strip._solid.style.opacity = String(TRACE); return }
          const delay = Math.max(0.7 * sung, 420) + (strips.length - 1 - n) * 80
          once(strip._solid, [{ opacity: 1 }, { opacity: TRACE }], { duration: 420, delay, easing: 'ease-in' })
          for (const bit of strip._bits ?? []) {
            const far = (0.5 + 1.2 * random()) * k, up = (0.05 + 0.75 * random()) * k
            once(bit, [{ translate: '0px 0px', rotate: '0deg', opacity: 1 }, { opacity: 0.85, offset: 0.5 }, { translate: `${far}px ${-up}px`, rotate: `${(random() - 0.4) * 50}deg`, opacity: 0 }],
              { duration: 1100 + 900 * random(), delay: delay + 200 * random(), easing: 'cubic-bezier(0.45, 0, 0.75, 0.7)', fill: 'none' })
          }
        })
        break
      case 'crack': {
        // It cracks, holds a moment, then the pieces slip; and stays broken.
        const breaks = 160, slip = (bit: Bit, share: number): Keyframe => ({ translate: `${(bit._to!.x * share).toFixed(2)}px ${(bit._to!.y * share).toFixed(2)}px`, rotate: `${bit._to!.turn * share}deg` })
        for (const strip of strips) {
          if (!strip._solid) continue
          if (at == null) strip._solid.style.opacity = '0'
          else once(strip._solid, [{ opacity: 1 }, { opacity: 0 }], { duration: 1, delay: breaks })
          for (const bit of strip._bits ?? []) {
            if (at == null) Object.assign(bit.style, { opacity: '1', ...slip(bit, 1) })
            else once(bit, [{ opacity: 1, ...slip(bit, 0) }, { opacity: 1, ...slip(bit, 0.3), offset: 0.08 }, { opacity: 1, ...slip(bit, 0.3), offset: 0.4, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' },
              { opacity: 1, ...slip(bit, 1.2), offset: 0.75, easing: 'ease-out' }, { opacity: 1, ...slip(bit, 1) }], { duration: 700, delay: breaks })
          }
        }
        if (at != null) {
          this.shake((at + breaks) / 1000 + 0.04, 0.8)
          this.beads(cue, index, art, 'chip', ink, start + breaks + 200, 4, loop)
        }
        break
      }
      case 'snort': this.snort(cue, index, strips, at, sung, once); break
      case 'phony':
        // It lands as solid gold and catches the light; then the gold lifts and comes off in flakes, from its far end on.
        if (at != null) this.beads(cue, index, art, 'star', '#fff6d0', start, 3, (el, frames, options) => { el.animate(frames, { ...options, iterations: 1 }) })
        strips.forEach((strip, n) => {
          const peels = Math.min(Math.max(0.45 * sung, 380), 900) + (strips.length - 1 - n) / Math.max(strips.length, 1) * 520
          for (const [i, flake] of (strip._bits ?? []).entries()) {
            if (!flake._to?.y) continue
            if (at == null) { flake.style.opacity = '0'; continue }
            const side = random() < 0.4 ? -1 : 1, delay = peels + 60 * i + 170 * random(), far = side * (0.1 + 0.5 * random()) * k, down = (1.3 + 0.9 * random()) * k, turn = side * (60 + 200 * random())
            once(flake, [{ transform: 'none', opacity: 1, easing: 'cubic-bezier(0.3, 0, 0.6, 1)' }, { transform: `translate3d(${(0.12 * far).toFixed(1)}px, ${(-0.07 * k).toFixed(1)}px, ${(0.16 * k).toFixed(1)}px) rotate3d(1, ${0.6 * side}, 0, ${48 * side}deg)`, opacity: 1, offset: 0.24, easing: 'cubic-bezier(0.4, 0, 0.9, 0.7)' },
              { opacity: 1, offset: 0.75 }, { transform: `translate3d(${far.toFixed(1)}px, ${down.toFixed(1)}px, ${(0.35 * k).toFixed(1)}px) rotate3d(1, ${0.6 * side}, 0.3, ${(turn + 200 * side).toFixed(0)}deg)`, opacity: 0 }], { duration: 950 + 350 * random(), delay })
          }
        })
        break
      case 'till': this.ring(cue, index, strips, art, at, start, loop, once); break
      case 'nation': this.visit(cue, index, strips, at, sung, once); break
      case 'cig': this.burn(cue, index, strips, art, at, start, loop, once); break
      case 'cupid': this.strike(cue, index, strips, at, once); break
      case 'rock': this.rock(cue, index, strips, art, at, start, loop, once); break
      case 'blade': {
        // A blade goes through it, light along its edge; a moment later the halves slide apart along the cut, and stay so.
        const cuts = 150, apart = (bit: Bit, share: number): Keyframe => ({ translate: `${(bit._to!.x * share).toFixed(2)}px ${(bit._to!.y * share).toFixed(2)}px` })
        for (const strip of strips) {
          if (!strip._solid) continue
          if (at == null) strip._solid.style.opacity = '0'
          else once(strip._solid, [{ opacity: 1 }, { opacity: 0 }], { duration: 1, delay: cuts })
          for (const bit of strip._bits ?? []) {
            if (at == null) Object.assign(bit.style, { opacity: '1', ...apart(bit, 1) })
            else once(bit, [{ opacity: 1, ...apart(bit, 0) }, { opacity: 1, ...apart(bit, 0), offset: 0.3, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }, { opacity: 1, ...apart(bit, 1) }], { duration: 420, delay: cuts })
          }
        }
        this.beads(cue, index, art, 'star', '#ffffff', start + cuts, 2, loop)
        if (at == null) break
        const { x, y, climb } = this.slash(cue, art), size = this.size * cue.shrink, word = strips[0]._word, long = Math.min(art.size.width + 0.9 * size, 6 * size)
        const [spot, deep] = this.onLens({ x: word.x + x - art.size.width / 2, y: word.y + art.size.height / 2 - y }, 0.12 * k)
        const edge = this.lay('wb-slash', index, word, long, 0.11 * size, spot, deep, ` rotate(${(-Math.atan(climb)).toFixed(4)}rad)`), f = edge._final
        once(edge, [{ transform: `${f} translateX(-52%) scaleX(0.04)`, opacity: 1, easing: 'cubic-bezier(0.5, 0, 0.8, 0.6)' }, { transform: `${f} scaleX(1)`, opacity: 1, offset: 0.4, easing: 'cubic-bezier(0.1, 0.6, 0.4, 1)' },
          { transform: `${f} translateX(38%) scaleX(0.24)`, opacity: 0 }], { duration: 330, delay: cuts - 130 })
        break
      }
      case 'magic': this.enchant(cue, index, strips, art, at, start, loop, once); break
      case 'fangs': this.fangs(cue, index, strips, art, at, start, loop, once); break
      case 'bite': this.bite(cue, index, strips, art, at, start, loop, once); break
      case 'chain':
        // Swinging hard as the word lands, then gently for as long as it's up.
        for (const { _chain: chain } of strips) {
          if (!chain) continue
          once(chain, [{ opacity: 0, scale: '1 0.2' }, { opacity: 1, scale: '1 1.2', offset: 0.55 }, { opacity: 1, scale: '1 1' }], { duration: 420, easing: 'cubic-bezier(0.3, 0, 0.3, 1)', fill: 'backwards' })
          loop(chain, [{ transform: 'skewX(-4deg)' }, { transform: 'skewX(4deg)' }], { duration: 1250, direction: 'alternate', easing: 'ease-in-out' })
          once(chain, [{ transform: 'skewX(0deg)' }, { transform: 'skewX(20deg)', offset: 0.12 }, { transform: 'skewX(-14deg)', offset: 0.36 }, { transform: 'skewX(8deg)', offset: 0.6 }, { transform: 'skewX(-4deg)', offset: 0.82 }, { transform: 'skewX(0deg)' }],
            { duration: 2300, easing: 'ease-in-out', composite: 'add', fill: 'none' })
        }
        for (const { _flares: flares } of strips) flares?.forEach((el) => this.flare(el, '', start + 300, random, loop))
        break
      case 'alone':
        // A step nearer, as the others back away (isolate).
        for (const strip of strips) {
          const near = `0px 0px ${0.35 * k}px`
          if (at == null) strip.style.translate = near
          else once(strip, [{ translate: '0px 0px 0px' }, { translate: near }], { duration: 900, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' })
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
      case 'stiff': {
        // The funny one: it stands up (it rises in), then throbs on like a cartoon boing - swells toward you and juts up
        // stiff with a springy overshoot, jiggles back down, and does it again, over and over.
        const spring = 'cubic-bezier(0.2, 1.9, 0.35, 1)'
        for (const strip of strips) {
          const { _spot: spot, _word: word } = strip
          const jut = (grow: number, up: number): string =>
            `${this.bulge({ x: word.x + (spot.x - word.x) * grow, y: word.y + (spot.y - word.y) * grow }, 0, grow)} translateY(${(-up * k).toFixed(1)}px)`
          if (at == null) { strip.style.transform = jut(1.1, 0.05); continue }
          loop(strip, [
            { transform: jut(1, 0), easing: spring },
            { transform: jut(1.22, 0.17), offset: 0.22 },
            { transform: jut(1.02, 0.02), offset: 0.44, easing: 'ease-in-out' },
            { transform: jut(1.14, 0.09), offset: 0.62, easing: spring },
            { transform: jut(1.0, 0.01), offset: 0.82, easing: 'ease-in-out' },
            { transform: jut(1, 0) },
          ], { duration: 1000, delay: start + 200 })
        }
        // Its i ("dick", "penis") is drawn as what the word's about; with no i ("cock"), the upright of its k is.
        this.member(cue, strips, art, ink)
        break
      }
      case 'jiggle': {
        // Its two o's (or t's) bounce, soft and heavy: each lands, springs back up and wobbles to rest, the second a beat behind the
        // first, and the rest of the word gives a little with them. One curve runs through the whole word (bent), so the
        // strips stay joined and the letters aren't cut.
        const word = strips[0]._word, wide = measure('o', this.face, this.fontSize) * cue.shrink, spots = bouncersOf(cue.text)
        const left = word.x - art.size.width / 2 + art.baseline.x
        const middleOf = (i: number): number => (measure(cue.text.slice(0, i), this.face, this.fontSize) + measure(cue.text[i], this.face, this.fontSize) / 2) * cue.shrink
        const middles = spots.map((i) => left + middleOf(i))
        const reach = 0.9 * wide, far = 0.15 * k * cue.shrink, all = 1500, steps = 30
        // How far one o is down `ms` into its bounce, as a share of `far`: a spring that dies away, and is still well before the end.
        const spring = (ms: number): number => (ms <= 0 || ms >= 1150 ? 0 : Math.sin(2 * Math.PI * ms / 340) * Math.exp(-ms / 280) * (ms > 850 ? Math.cos(Math.PI / 2 * (ms - 850) / 300) ** 2 : 1))
        // How much of an o's bounce reaches `x`, and how steeply that changes there.
        const bump = (x: number, middle: number): [number, number] => {
          const off = x - middle, u = Math.PI / 2 * Math.min(Math.abs(off) / reach, 1)
          return [Math.cos(u) ** 2, -Math.sign(off) * Math.sin(2 * u) * Math.PI / (2 * reach)]
        }
        for (const strip of strips) {
          if (at == null) continue
          const x = strip._spot.x, bumps = middles.map((middle) => bump(x, middle))
          loop(strip, Array.from({ length: steps + 1 }, (_, n) => {
            const ms = n / steps * all, lead = spring(ms)
            let down = 0.2 * lead, slope = 0
            bumps.forEach(([share, steep], o) => { const by = o ? spring(ms - 90) : lead; down += share * by; slope += steep * by })
            return { ...this.bent(strip, far * down, far * slope), offset: n / steps }
          }), { duration: all, delay: start + 140 })
        }
        // A nipple in the middle of each, as high as an o's middle, on the strip there so it bounces with it.
        const tall = tallOf('o', this.face, this.fontSize * cue.shrink), dot = 0.24 * tall
        for (const i of spots) {
          const x = art.baseline.x + middleOf(i)
          this.pin('wb-nipple', strips, x, art.size.height - art.baseline.y - (tall + dot) / 2, dot, dot)
        }
        break
      }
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

  /** A word plucked like a string, again and again: it swings, most in its middle, and dies away, as three strings do that run through
   *  behind it. */
  strum(cue: Cue, index: number, strips: Strip[], art: Art, start: number, loop: Move, once: Move): void {
    const k = this.size, word = strips[0]._word, long = art.size.width + 0.5 * k, all = 3000, swing = 1500
    const across = (far: number, at: (by: number) => Keyframe): Keyframe[] => [...PLUCKED.map((by, i) => ({ ...at(far * by), offset: i / PLUCKED.length * swing / all, easing: 'ease-in-out' })), at(0)]
    for (const strip of strips) {
      const along = Math.PI * Math.min(Math.max((strip._spot.x - word.x) / long, -0.5), 0.5)
      loop(strip, across(0.11 * k, (by) => this.bent(strip, by * Math.cos(along), -by * Math.PI / long * Math.sin(along))), { duration: all, delay: start })
    }
    const foot = word.y + art.baseline.y - 0.5 * art.size.height, tall = this.cap * cue.shrink
    for (let i = 0; i < 3; i++) {
      const [at, deep] = this.onLens({ x: word.x, y: foot + tall * (0.2 + 0.3 * i) }, 0), wide = 1.15 * long + 0.8 * k
      const string = this.lay('wb-string', index, word, wide, 0.34 * k, at, deep - 0.32 * k)
      const still = within(string), bent = within(string)
      Object.assign(still.style, { height: `${(0.018 + 0.008 * i) * k}px` })
      bent.style.backgroundImage = `url("${stringDrawn()}")`
      string.style.opacity = '0.8'
      once(string, [{ opacity: 0 }, { opacity: 0.8 }], { duration: 200, delay: -120, fill: 'both' })
      // Bent, it's a picture of a string at its farthest, thrown from side to side; as it settles, the straight one shows.
      loop(bent, across(1, (by) => ({ scale: `1 ${by.toFixed(3)}`, opacity: Math.min(Math.abs(3 * by), 1) })), { duration: all, delay: start + 25 * i })
      loop(still, across(1, (by) => ({ opacity: 1 - Math.min(Math.abs(3 * by), 1) })), { duration: all, delay: start + 25 * i })
    }
  }

  /** A till rings: "cha" goes down as its key does, "ching" springs out as the drawer, and a handful of coins with it. */
  ring(cue: Cue, index: number, strips: Strip[], art: Art, at: number | null, start: number, loop: Move, once: Move): void {
    this.beads(cue, index, art, 'star', '#fff3c0', start + 500, 2, loop)
    if (at == null) return
    const k = this.size * cue.shrink, word = strips[0]._word, random = seeded(Math.round(cue.start * 1000) + 61), open = 130
    const left = word.x - art.size.width / 2 + art.baseline.x, right = word.x + art.size.width / 2 - art.baseline.x
    const drawer = left + measure(cue.text.slice(0, Math.max(cue.text.search(/ching/i), 0)), this.face, this.fontSize) * cue.shrink
    for (const strip of strips) {
      const { _spot: spot, _final: final } = strip, out = (far: number): string => `translate3d(0px, 0px, ${(far * k).toFixed(1)}px) ${final}`
      if (spot.x < drawer) once(strip, [{ translate: '0px 0px', easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' }, { translate: `0px ${0.13 * k}px`, offset: 0.4, easing: 'ease-in-out' }, { translate: '0px 0px' }], { duration: 260 })
      else once(strip, [{ transform: final, easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)' }, { transform: out(0.75), offset: 0.26, easing: 'ease-in-out' }, { transform: out(0.3), offset: 0.6, easing: 'ease-in-out' }, { transform: out(0.38) }], { duration: 620, delay: open })
    }
    this.shake((at + open) / 1000, 0.6)
    for (let i = 0; i < COINS; i++) {
      const x = drawer + (right - drawer) * (i + random()) / COINS, wide = (0.2 + 0.07 * random()) * k, side = (x - (drawer + right) / 2) / k
      const [spot, deep] = this.onLens({ x, y: word.y }, 0), coin = this.lay('wb-coin', index, word, wide, wide, spot, deep + 0.15 * k), f = coin._final
      // Up and out, some of them at the viewer, and down past everything, each tumbling about a line of its own.
      const up = 2.4 + 1.2 * random(), far = 0.9 * side + 0.8 * (random() - 0.5), near = 1.5 * random(), turn = (random() < 0.5 ? -1 : 1) * (700 + 700 * random()), axis = `1, ${(1.2 * (random() - 0.5)).toFixed(2)}, 0`
      once(coin, Array.from({ length: 11 }, (_, n) => { const t = n / 10; return { transform: `translate3d(${(far * t * k).toFixed(1)}px, ${((-up * 2 * t + 8.4 * t * t) * k).toFixed(1)}px, ${(near * t * k).toFixed(1)}px) ${f} rotate3d(${axis}, ${(turn * t).toFixed(0)}deg)`, opacity: t < 0.9 ? 1 : 0 } }),
        { duration: 1250 + 250 * random(), delay: open + 25 * i * random(), fill: 'none' })
    }
  }

  /** A chord, loud enough to break up: the word's strips are thrown up and down as flatly as the sound is cut off, and
   *  settle. At its fullest there's the guitar behind it, and the lights of a stage. */
  rock(cue: Cue, index: number, strips: Strip[], art: Art, at: number | null, start: number, loop: Move, once: Move): void {
    const k = this.size * cue.shrink, word = strips[0]._word, random = seeded(Math.round(cue.start * 1000) + 71)
    if (at != null) {
      for (const strip of strips) once(strip, Array.from({ length: 16 }, (_, i) => ({ translate: `0px ${(i < 15 ? (random() < 0.5 ? -1 : 1) * 0.11 * k * (1 - i / 15) ** 1.5 : 0).toFixed(2)}px`, easing: 'step-end' })), { duration: 760, fill: 'none' })
      this.shake(at / 1000, 1)
    }
    if (!cue.full) return
    // Written in two, it's behind both.
    const next = this.cues[index + 1], end = next?.act === 'rock' && next.page === cue.page && next.row === cue.row ? next.x + measure(next.text, this.face, this.fontSize) * next.shrink : null
    const wide = end == null ? art.size.width : end - cue.x
    const [middle, deep] = this.onLens({ x: end == null ? word.x : (cue.x + end) / 2 - this.width / 2, y: word.y }, 0)
    LIGHTS.forEach(({ x, lean, wave, time }, i) => {
      const beam = this.lay('wb-spot', index, word, 5 * k, 6.4 * k, { x: middle.x + x * k, y: middle.y - 0.4 * k }, deep - 2 * k), light = within(beam)
      if (i === 1) light.style.setProperty('--wb-light', this.tintOf(cue).map((v) => Math.round(255 * (0.35 + 0.65 * v))).join(', '))
      beam.style.opacity = '1'
      light.style.transform = `rotate(${lean}deg)`
      once(beam, [{ opacity: 0 }, { opacity: 1 }], { duration: 420, delay: 90 * i, easing: 'ease-out', fill: 'both' })
      loop(light, [{ transform: `rotate(${lean - wave}deg)` }, { transform: `rotate(${lean + wave}deg)` }], { duration: time, delay: start - time * random(), direction: 'alternate', easing: 'ease-in-out' })
    })
    const long = Math.min(Math.max(1.32 * wide, 5 * k), 8 * k), guitar = this.lay('wb-guitar', index, word, long, long * GUITAR.tall / GUITAR.wide, { x: middle.x - 0.1 * k, y: middle.y - 0.1 * k }, deep - 0.9 * k), body = within(guitar)
    void pictureOf('guitar', guitarDrawn).then((picture) => { body.style.backgroundImage = picture })
    guitar.style.opacity = '1'
    once(guitar, [{ transform: `translate3d(${-1.4 * k}px, ${1.2 * k}px, 0px) ${guitar._final} rotate(14deg)`, opacity: 0 }, { opacity: 1, offset: 0.5 }, { transform: guitar._final, opacity: 1 }], { duration: 460, delay: -120, easing: 'cubic-bezier(0.15, 0.8, 0.3, 1.04)', fill: 'both' })
    loop(body, [{ transform: 'rotate(-20deg)' }, { transform: 'rotate(-23.5deg)' }], { duration: 1300, delay: start, direction: 'alternate', easing: 'ease-in-out' })
  }

  /** What a word of heaven has about it: a halo over it, or, for wings, just their feathers, a few drifting down. The halo's given back,
   *  to float with it. */
  hallow(cue: Cue, index: number, strips: Strip[], art: Art, start: number, loop: Move, once: Move): Strip[] {
    this.beads(cue, index, art, 'feather', '#ffffff', start, /^wing/i.test(cue.text) ? 4 : cue.backdrop ? 3 : 2, loop)
    if (/^wing/i.test(cue.text)) return []
    const k = this.size * cue.shrink, word = strips[0]._word, wide = Math.min(Math.max(0.62 * (art.size.width - 2 * art.baseline.x), 0.8 * k), 1.5 * k)
    const [at, deep] = this.onLens({ x: word.x, y: word.y + 0.5 * art.size.height - (art.top ?? 0) + 0.13 * k }, 0)
    const halo = this.lay('wb-halo', index, word, wide, 0.24 * wide, at, deep - 0.3 * k), f = halo._final
    Object.assign(halo.style, { borderWidth: `${0.055 * k}px`, opacity: '1' })
    once(halo, [{ transform: `translateY(${-0.5 * k}px) ${f}`, opacity: 0 }, { transform: f, opacity: 1 }], { duration: 800, easing: 'cubic-bezier(0.3, 0, 0.2, 1)', fill: 'both' })
    loop(halo, [{ filter: 'brightness(1)' }, { filter: 'brightness(1.25)' }], { duration: 1100, delay: start, direction: 'alternate', easing: 'ease-in-out' })
    return [halo]
  }

  /** A camera takes the word as it lands: one soft flash, at its fullest, and it's left as a photo printed with its white
   *  border, a little askew. */
  print(cue: Cue, index: number, strips: Strip[], art: Art, at: number | null, once: Move): void {
    const k = this.size * cue.shrink, word = strips[0]._word, turn = TILT * this.sideOf(art), { x, y } = this.turned(word, turn)
    const half = 0.5 * art.size.width - 0.1 * k, head = word.y + 0.5 * art.size.height, top = head - (art.top ?? 0) + 0.12 * k, foot = head - (art.foot ?? art.size.height) - 0.09 * k
    // Behind all of the word, which bends away toward its ends and over; its edges where the word's are seen from here.
    const edges = [[word.x - half, word.y], [word.x + half, word.y], [word.x, top], [word.x, foot]].map(([x, y]) => this.onLens({ x, y }, 0))
    const deep = Math.min(...edges.map(([, z]) => z)) - 0.3 * k, eye = this.eye / (NEAR * this.shape.size)
    const [left, right, high, low] = edges.map(([p, z], i) => (i < 2 ? p.x : p.y) * (eye - deep) / (eye - z)), rim = 0.08 * k, under = 0.2 * k
    const card = this.lay('wb-photo', index, word, right - left + 2 * rim, high - low + rim + under, { x: (left + right) / 2, y: (high + rim + low - under) / 2 }, deep)
    const picture = within(card), white = within(picture)
    Object.assign(picture.style, { inset: `${rim}px ${rim}px ${under}px` })
    const askew = { translate: `${x.toFixed(2)}px ${y.toFixed(2)}px`, rotate: `${turn}deg` }
    for (const layer of [...strips, card]) {
      if (at == null) Object.assign(layer.style, askew)
      else once(layer, [{ translate: '0px 0px', rotate: '0deg' }, askew], { duration: 420, delay: 60, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' })
    }
    if (at == null) { card.style.opacity = '1'; white.style.opacity = '0'; return }
    once(card, [{ opacity: 0 }, { opacity: 1 }], { duration: 90, easing: 'linear', fill: 'both' })
    once(white, [{ opacity: 0.9 }, { opacity: 0 }], { duration: 560, delay: 40, easing: 'cubic-bezier(0.3, 0, 0.2, 1)', fill: 'both' })
    if (!cue.full || !this.mayFlash(at)) return
    // Over all of the stage and what's clear round it, gone by its edges.
    const near = NEAR * this.shape.size, front = 0.5 * this.size, share = (1 - front * near / this.eye) / near
    const reach = (long: number, spare: number): number => (this.room === 'open' ? 1.8 * long : long + 2 * spare) * share
    const glare = this.lay('wb-glare', index, word, reach(this.host.clientWidth, this.spare.x), 0.9 * reach(this.host.clientHeight, this.spare.y), { x: 0, y: 0 }, front)
    glare.animate([{ opacity: 0 }, { opacity: 0.62, offset: 0.12, easing: 'cubic-bezier(0.2, 0.6, 0.4, 1)' }, { opacity: 0 }], { duration: 640, delay: at, fill: 'backwards' })
    window.setTimeout(() => glare.remove(), at + 660)
  }

  /** From a mirror's word on, `at` ms from now or already (null), the whole block is seen again upside down under itself. It
   *  goes as the block does (unmirror). `rows`: how many it has. */
  reflect(rows: number, at: number | null): void {
    const tall = this.host.clientHeight + 2 * this.spare.y, near = NEAR * this.shape.size, [foot, deep] = this.onLens({ x: 0, y: this.baseline(rows - 1, rows) - this.blockHeight / 2 }, 0)
    // Where the foot of its last row is seen, and a little under it.
    const floor = 0.45 * tall + 0.1 * this.spare.y - foot.y * near / (1 - deep * near / this.eye) + 0.2 * this.size
    this.lens.style.setProperty('-webkit-box-reflect', `below ${(2 * (floor - tall)).toFixed(1)}px linear-gradient(transparent ${(floor - 3.6 * this.size).toFixed(1)}px, rgba(0, 0, 0, var(--wb-glass)) ${floor.toFixed(1)}px, transparent ${(floor + 1).toFixed(1)}px)`)
    this.glass?.cancel()
    this.glass = this.lens.animate([{ '--wb-glass': 0 }, { '--wb-glass': SHEEN }] as unknown as Keyframe[], { duration: at == null ? 0 : 800, delay: at ?? 0, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'both' })
  }

  /** The reflection goes. */
  unmirror(animated: boolean): void {
    const glass = this.glass
    if (!glass) return
    this.glass = null
    const clear = (): void => { if (!this.glass) this.lens.style.removeProperty('-webkit-box-reflect') }
    if (animated) this.lens.animate([{ '--wb-glass': SHEEN }, { '--wb-glass': 0 }] as unknown as Keyframe[], { duration: 260, easing: 'ease-in' }).onfinish = clear
    else clear()
    glass.cancel()
  }

  /** In a frame, the lens reaches as far past the lyrics' box as is clear on both sides of it (lyrics.css). */
  stretch(): void {
    const box = this.room === 'frame' ? this.host.getBoundingClientRect() : null
    const clear = (before: number, after: number): number => Math.max(Math.floor(Math.min(before, after)), 0)
    this.spare = box?.width ? { x: clear(box.left, window.innerWidth - box.right), y: clear(box.top, window.innerHeight - box.bottom) } : { x: 0, y: 0 }
    this.host.style.setProperty('--wb-room-x', `${this.spare.x}px`)
    this.host.style.setProperty('--wb-room-y', `${this.spare.y}px`)
  }

  /** The lens fades out toward its sides (EDGES), from `start` ms on, for `time` ms: what comes in from outside would be cut
   *  off there. With all the window round it, it isn't. */
  soften(start: number, time: number): void {
    if (this.room === 'open') return
    this.lens.animate([{ maskImage: EDGES }, { maskImage: EDGES }], { duration: time, delay: start })
  }

  /** A car's headlights, coming in with it from the side at `start` ms and sweeping on over the rest of the lens. */
  headlights(cue: Cue, index: number, strips: Strip[], art: Art, start: number): void {
    const k = this.size, word = strips[0]._word, beam = document.createElement('div') as Strip
    const wide = 3.4 * k, tall = 1.9 * k, side = this.sideOf(art), half = 0.5 * art.size.width
    this.soften(start, 1300)
    beam.className = 'wb-beam'
    Object.assign(beam, { _spot: word, _word: word, _seed: index, _final: `translate3d(${word.x}px, ${-word.y + 0.1 * k * cue.shrink}px, ${0.2 * k}px)` })
    Object.assign(beam.style, { width: `${wide}px`, height: `${tall}px`, marginLeft: `${-wide / 2}px`, marginTop: `${-tall / 2}px`, transform: beam._final })
    this.blockEl.appendChild(beam)
    this.pageLayers.push(beam)
    const at = (x: number): string => `translateX(${x}px) ${beam._final}`
    beam.animate([{ transform: at(side * (6 * k - half)), opacity: 1, easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)' }, { transform: at(-side * half), opacity: 1, offset: 0.32, easing: 'cubic-bezier(0.5, 0, 0.9, 0.7)' },
      { transform: at(-side * (half + 5 * k)), opacity: 0 }], { duration: 1300, delay: start, fill: 'none' })
  }

  /** The whole lens trembles, `wait` ms from now, for `time` ms. */
  tremble(wait: number, time: number): void {
    const d = 0.045 * this.size, steps = [[0, 0], [1, -0.6], [-0.8, 0.9], [0.5, 0.7], [-1, -0.5], [0, 0]]
    this.lens.animate(steps.map(([x, y]) => ({ translate: `${x * d}px ${y * d}px` })), { duration: 130, iterations: Math.ceil(time / 130), delay: wait, composite: 'add' })
  }

  /** Where a point of the layout is on the lens, `off` its face, as `lay` takes it. */
  onLens(point: Point, off: number): [Point, number] {
    const r = this.radius + off, across = point.x / this.radius, up = point.y / this.radius
    return [{ x: r * Math.cos(up) * Math.sin(across), y: r * Math.sin(up) }, r * Math.cos(up) * Math.cos(across) - this.radius]
  }

  /** Something of its own in the block: `wide` by `tall`, its middle at `at` (y up), `deep` from the lens's face. It goes
   *  as the word at `index` does. */
  lay(kind: string, index: number, word: Point, wide: number, tall: number, at: Point, deep: number, turn = ''): Strip {
    const el = document.createElement('div') as Strip
    el.className = kind
    Object.assign(el, { _spot: at, _word: word, _seed: index, _final: `translate3d(${at.x}px, ${-at.y}px, ${deep}px)${turn}` })
    Object.assign(el.style, { width: `${wide}px`, height: `${tall}px`, marginLeft: `${-wide / 2}px`, marginTop: `${-tall / 2}px`, transform: el._final })
    this.blockEl.appendChild(el)
    this.pageLayers.push(el)
    return el
  }

  /** Whether a muzzle may flash `wait` ms from now (FLASHES). */
  mayFlash(wait: number): boolean {
    const when = Date.now() + wait
    if (when - this.flashed < FLASHES) return false
    this.flashed = when
    return true
  }

  /** The two e's of "eyes" are eyes: they open as it lands, blink together, glance about and look at the pointer - or fall
   *  shut, where they're said to be. A "stare" has them for its a and its e: far too wide, never blinking, and coming closer. */
  watch(cue: Cue, index: number, strips: Strip[], art: Art, at: number | null, start: number, sung: number, loop: Move, once: Move): void {
    const k = this.fontSize * cue.shrink, word = strips[0]._word, { lids, red, color } = cue.eyes!, random = seeded(Math.round(cue.start * 1000) + 41)
    const palette = this.palette!, ink = cssColor(this.tintOf(cue)), iris = color ?? cssColor(cue.style.accent ? palette.main : palette.second)
    const corner = { x: word.x - art.size.width / 2 + art.baseline.x, y: word.y - art.size.height / 2 + art.baseline.y }
    const tall = tallOf('e', this.face, k), wide = measure('e', this.face, this.fontSize) * cue.shrink, across = 1.16 * Math.max(tall, wide)
    // How far down the upper lid comes, and up the lower.
    const pose = { open: [0.16, 0.05], low: [0.5, 0.1], shut: [0.6, 0.42], stare: [0, 0] } as const, stares = lids === 'stare', open = pose[lids === 'low' ? 'low' : stares ? 'stare' : 'open'], left = lids === 'closed' ? pose.shut : open
    const blink = 3300 + 1700 * random(), wander = 5200 + 1500 * random(), glance = (random() < 0.5 ? -1 : 1) * 0.09 * across
    // "Staring" has no e: its n is as large.
    const spots = stares ? [cue.text.indexOf('a'), Math.max(cue.text.lastIndexOf('e'), cue.text.lastIndexOf('n'))] : [...cue.text].flatMap((letter, i) => (letter === 'e' ? [i] : [])).slice(0, 2)
    for (const i of spots) {
      const spot = { x: corner.x + measure(cue.text.slice(0, i), this.face, this.fontSize) * cue.shrink + (stares ? measure(cue.text[i], this.face, this.fontSize) * cue.shrink : wide) / 2, y: corner.y + tall / 2 }
      const eye = this.lay(red ? 'wb-eye wb-red' : 'wb-eye', index, word, across, across, spot, 0)
      eye._final = eye.style.transform = `${this.bulge(spot)} translateZ(${(0.05 * k).toFixed(1)}px)`
      const [ball, upper, lower] = ['wb-iris', 'wb-lid', 'wb-lid wb-under'].map((kind) => { const el = document.createElement('div'); el.className = kind; eye.appendChild(el); return el })
      ball.style.setProperty('--iris', iris)
      eye._iris = ball
      if (stares) ball.style.scale = '0.74'
      const lid = (el: HTMLElement, n: 0 | 1): void => {
        const by = (share: number): string => `translateY(${(n ? 100 - 100 * share : 100 * share - 100).toFixed(1)}%)`
        el.style.backgroundColor = ink
        el.style.transform = by(left[n])
        once(el, [{ transform: by(pose.shut[n]), easing: 'cubic-bezier(0.3, 0, 0.2, 1)' }, { transform: by(open[n]) }], { duration: stares ? 900 : 300, delay: stares ? 260 : 190, fill: 'both' })
        if (stares) return
        if (lids === 'closed') once(el, [{ transform: by(open[n]), easing: 'cubic-bezier(0.4, 0, 0.3, 1)' }, { transform: by(pose.shut[n]) }], { duration: 480, delay: 780 })
        else loop(el, [{ transform: by(open[n]) }, { transform: by(open[n]), offset: 0.95, easing: 'ease-in' }, { transform: by(pose.shut[n]), offset: 0.97 }, { transform: by(pose.shut[n]), offset: 0.978, easing: 'ease-out' }, { transform: by(open[n]) }], { duration: blink, delay: start + 520 })
      }
      lid(upper, 0)
      lid(lower, 1)
      if (!stares) loop(ball, [[0, 0], [0, 0.42], [1, 0.45], [1, 0.62], [-0.8, 0.66], [-0.8, 0.84], [0, 0.88], [0, 1]].map(([way, offset]) => ({ transform: `translate(${(way * glance).toFixed(2)}px, ${(0.3 * Math.abs(way * glance)).toFixed(2)}px)`, offset })), { duration: wander, delay: start + 900 })
      // First the word itself, to be read.
      if (at == null) eye.style.opacity = '1'
      else once(eye, [{ opacity: 0 }, { opacity: 1 }], { duration: 110, delay: stares ? 180 : 70, fill: 'both' })
    }
    if (stares && at != null) for (const layer of this.pageLayers) {
      if (layer._seed === index) push(layer, [{ translate: '0px 0px 0px' }, { translate: `0px 0px ${(0.55 * k).toFixed(1)}px` }], { duration: Math.max(sung, 1300) + 900, delay: at + 420, easing: 'cubic-bezier(0.4, 0, 0.3, 1)', fill: 'forwards' })
    }
    if (this.blockEl.style.rotate) this.gaze(this.host.getBoundingClientRect())
  }

  /** The eyes there are look at the pointer, each from where it is; without one (null), straight ahead. */
  gaze(box: DOMRect | null): void {
    const near = NEAR * this.shape.size
    for (const { _iris: iris, _spot: spot } of this.pageLayers) {
      if (!iris) continue
      if (!box) { iris.style.translate = ''; continue }
      const x = this.pointer.x - box.left - box.width / 2 - near * spot.x, y = this.pointer.y - box.top - 0.45 * box.height + near * spot.y, far = Math.hypot(x, y) || 1
      const by = 0.13 * this.size * Math.min(far / (1.2 * this.size), 1)
      iris.style.translate = `${(by * x / far).toFixed(1)}px ${(0.8 * by * y / far).toFixed(1)}px`
    }
  }

  /** A word in tears: it heaves as it's sung, and one here and there wells up on the face of a letter, runs down it leaving
   *  it wet, hangs from its foot and falls. */
  weep(cue: Cue, index: number, strips: Strip[], art: Art, at: number | null, start: number, loop: Move): void {
    const k = this.size * cue.shrink, random = seeded(Math.round(cue.start * 1000) + 61), word = strips[0]._word
    const corner = { x: word.x - art.size.width / 2, y: word.y - art.size.height / 2 }
    // A sob or two: caught up, and let go.
    if (at != null) for (const strip of strips) strip.animate([0, -0.05, 0.02, -0.035, 0.015, 0].map((up) => ({ translate: `0px ${up * k}px`, easing: 'ease-in-out' })), { duration: 760, delay: at + 120, composite: 'add' })
    const feet = [...(art.feet ?? [])].map((x) => ({ x, by: random() })).sort((a, b) => a.by - b.by).slice(0, Math.min(Math.max(Math.round(art.size.width / this.size), 2), 4))
    feet.forEach(({ x }, i) => {
      const spot = { x: corner.x + x, y: corner.y + art.baseline.y }, high = (0.3 + 0.12 * random()) * k, fall = (2.6 + 1.2 * random()) * k
      // What it leaves wet is on the very strip it runs down, which leans as the letter does.
      const on = strips.reduce((best, strip) => (Math.abs(strip._spot.x - spot.x) < Math.abs(best._spot.x - spot.x) ? strip : best))
      const f = `${on._final} translate3d(${spot.x - on._spot.x}px, ${on._spot.y - spot.y}px, ${0.03 * k}px)`
      const wide = (0.17 + 0.06 * random()) * k, tall = 1.45 * wide, timing: KeyframeAnimationOptions = { duration: 2800 + 900 * random(), delay: start + 150 + 600 * i }
      const wet = this.lay('wb-wet', index, word, 0.55 * wide, high, spot, 0), tear = this.lay('wb-tear', index, word, wide, tall, spot, 0)
      wet._final = wet.style.transform = `${f} translateY(${-high / 2}px)`
      // Down the lens to the letter's foot, and from there straight down, past whatever is below.
      const down = (y: number): string => { const [p, deep] = this.onLens({ x: spot.x, y: spot.y - Math.min(y, 0) }, 0.05 * k); return `translate3d(${p.x}px, ${-p.y + Math.max(y, 0)}px, ${deep}px)` }
      tear._final = tear.style.transform = down(0)
      tear.style.backgroundImage = `url("${tearDrawn()}")`
      const drop = (y: number, sx: number, sy: number): string => `${down(y)} scale(${sx}, ${sy})`
      loop(tear, [{ transform: drop(-high, 0, 0), opacity: 0, easing: 'ease-out' }, { transform: drop(-high, 0.95, 0.85), opacity: 1, offset: 0.2, easing: 'ease-in-out' }, { transform: drop(-0.94 * high, 1.1, 1), opacity: 1, offset: 0.32, easing: 'cubic-bezier(0.6, 0, 0.7, 1)' },
        { transform: drop(-0.35 * high, 0.92, 1.12), opacity: 1, offset: 0.45, easing: 'ease-out' }, { transform: drop(0.02 * k, 1, 1), opacity: 1, offset: 0.58, easing: 'ease-in-out' }, { transform: drop(0.07 * k, 1.08, 1.12), opacity: 1, offset: 0.68, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' },
        { transform: drop(0.75 * fall, 0.85, 1.3), opacity: 1, offset: 0.91 }, { transform: drop(fall, 0.8, 1.4), opacity: 0 }], timing)
      loop(wet, [{ transform: `${wet._final} scaleY(0)`, opacity: 0.85, offset: 0 }, { transform: `${wet._final} scaleY(0)`, opacity: 0.85, offset: 0.32, easing: 'cubic-bezier(0.6, 0, 0.7, 1)' }, { transform: `${wet._final} scaleY(0.65)`, opacity: 0.85, offset: 0.45, easing: 'ease-out' },
        { transform: `${wet._final} scaleY(1)`, opacity: 0.8, offset: 0.58 }, { transform: `${wet._final} scaleY(1)`, opacity: 0, offset: 0.96 }, { transform: `${wet._final} scaleY(1)`, opacity: 0 }], timing)
    })
  }

  /** A word under a spell: it lights up violet, breathing, and sparks go round it, behind it and before it. */
  enchant(cue: Cue, index: number, strips: Strip[], art: Art, at: number | null, start: number, loop: Move, once: Move): void {
    for (const { _lit: lit } of strips) {
      if (!lit) continue
      if (at == null) lit.style.opacity = '1'
      once(lit, [{ opacity: 0 }, { opacity: 1 }], { duration: 480, delay: -80, easing: 'ease-out', fill: 'both' })
      loop(lit, [{ filter: 'brightness(1)' }, { filter: 'brightness(1.22)' }], { duration: 1200, delay: start, direction: 'alternate', easing: 'ease-in-out' })
    }
    const k = this.size * cue.shrink, word = strips[0]._word, wide = Math.min(art.size.width / 2 - art.baseline.x + 0.3 * k, 2.6 * this.size), most = 6, steps = 16
    const foot = word.y + art.baseline.y - 0.5 * art.size.height, middle = { x: word.x, y: foot + 0.45 * this.cap * cue.shrink }, [, face] = this.onLens(middle, 0)
    for (let i = 0; i < most; i++) {
      const size = (0.24 + 0.14 * (i % 3)) * k, mote = this.lay('wb-mote', index, word, size, size, middle, face)
      // Round it, a little tilted: small and faint at the back, where the word hides them.
      loop(mote, Array.from({ length: steps + 1 }, (_, n) => {
        const turn = 2 * Math.PI * n / steps, near = Math.sin(turn), over = wide * Math.cos(turn)
        return { transform: `translate3d(${(middle.x + over).toFixed(1)}px, ${(-middle.y + 0.3 * k * near - 0.16 * over + 0.12 * k * Math.sin(3 * turn + i)).toFixed(1)}px, ${(face + 0.55 * k * near).toFixed(1)}px) rotate(${n * 45 % 90}deg) scale(${(0.72 + 0.28 * near).toFixed(3)})`, opacity: 0.62 + 0.38 * near }
      }), { duration: 3400 + 400 * (i % 2), delay: start, iterationStart: i / most })
    }
  }

  /** Something on the face of a word's letters, `wide` by `tall`: its top's middle at `x`, `y` in the word's picture. It's
   *  part of the strip there, so it goes where the letters go. */
  pin(kind: string, strips: Strip[], x: number, y: number, wide: number, tall: number): HTMLDivElement {
    const on = strips.find((strip) => x < parseFloat(strip.style.width) - strip._left) ?? strips[strips.length - 1], el = within(on)
    el.className = kind
    Object.assign(el.style, { left: `${(x + on._left - wide / 2).toFixed(1)}px`, top: `${y.toFixed(1)}px`, width: `${wide.toFixed(1)}px`, height: `${tall.toFixed(1)}px` })
    return el
  }

  /** The i of a word about one, drawn as a cartoon one: a shaft with its head where the dot was and two balls at its foot,
   *  in the word's ink and wider than the letter, so the i is hidden under it. A word with no i has its k's upright drawn
   *  so, its arms left on. Pinned, so it throbs with the word. */
  member(cue: Cue, strips: Strip[], art: Art, ink: string): void {
    const lower = cue.text.toLowerCase(), dotted = lower.indexOf('i'), i = dotted >= 0 ? dotted : lower.lastIndexOf('k')
    if (i < 0) return
    const k = this.fontSize * cue.shrink, letter = cue.text[i], high = tallOf(letter, this.face, k) + 0.02 * k
    // An i's stem is its middle; a k's stands at its left.
    const x = art.baseline.x + (measure(cue.text.slice(0, i), this.face, this.fontSize) + measure(letter, this.face, this.fontSize) * (dotted >= 0 ? 0.5 : 0.24)) * cue.shrink
    const shaft = 0.2 * k, ball = 0.22 * k, wide = 2 * ball, foot = art.size.height - art.baseline.y + 0.02 * k
    const body = this.pin('wb-member', strips, x, foot - high, wide, high)
    body.style.setProperty('--ink', ink)
    const part = (kind: string, left: number, top: number, w: number, h: number): void => {
      const el = within(body)
      el.className = kind
      Object.assign(el.style, { left: `${left.toFixed(1)}px`, top: `${top.toFixed(1)}px`, width: `${w.toFixed(1)}px`, height: `${h.toFixed(1)}px` })
    }
    // Balls first, so the shaft stands in front of them.
    part('wb-ball', wide / 2 - 0.97 * ball, high - ball, ball, ball)
    part('wb-ball', wide / 2 - 0.03 * ball, high - ball, ball, ball)
    part('wb-shaft', (wide - shaft) / 2, 0.12 * high, shaft, 0.88 * high - 0.35 * ball)
    part('wb-tip', (wide - 1.25 * shaft) / 2, 0, 1.25 * shaft, 0.27 * high)
  }

  /** Two places on a word's letters about `gap` apart, the nearest its middle: where they stand in its picture. */
  pair(art: Art, gap: number): [number, number] {
    const feet = [...(art.feet ?? [])], middle = art.size.width / 2
    let best: [number, number] = [middle - gap / 2, middle + gap / 2], least = 0.9 * gap
    for (const a of feet) for (const b of feet) {
      const off = Math.abs(b - a - gap) + 0.35 * Math.abs((a + b) / 2 - middle)
      if (b > a && off < least) { least = off; best = [a, b] }
    }
    return best
  }

  /** Blood off the point at `from`, now and then: it gathers, and falls. */
  bleeds(index: number, word: Point, from: Point, k: number, start: number, loop: Move): void {
    const [at, deep] = this.onLens(from, 0.04 * k), drop = this.lay('wb-tear', index, word, 0.12 * k, 0.17 * k, at, deep), f = drop._final
    drop.style.backgroundImage = `url("${tearDrawn(true)}")`
    const down = (y: number, size: number): string => `${f} translateY(${(y * k).toFixed(1)}px) scale(${size})`
    loop(drop, [{ transform: down(0, 0), opacity: 1, easing: 'ease-out' }, { transform: down(0.05, 1), opacity: 1, offset: 0.5, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' }, { transform: down(1.5, 0.95), opacity: 1, offset: 0.76 }, { transform: down(2, 0.9), opacity: 0, offset: 0.84 }, { transform: down(2, 0.9), opacity: 0 }],
      { duration: 2300, delay: start })
  }

  /** A vampire's word grows two fangs, bares them, and one drips. */
  fangs(cue: Cue, index: number, strips: Strip[], art: Art, at: number | null, start: number, loop: Move, once: Move): void {
    const k = this.size * cue.shrink, word = strips[0]._word, foot = word.y + art.baseline.y - 0.5 * art.size.height, tall = 0.4 * k
    this.pair(art, 0.62 * k).forEach((x, i) => {
      const fang = this.pin('wb-fang', strips, x, art.size.height - art.baseline.y - 0.02 * k, 0.2 * k, tall), way = i ? 'scaleX(-1)' : 'scaleX(1)'
      fang.style.backgroundImage = `url("${fangDrawn()}")`
      fang.style.transform = way
      once(fang, [{ transform: `${way} scaleY(0)` }, { transform: `${way} scaleY(1.15)`, offset: 0.7 }, { transform: way }], { duration: 300, delay: 160, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'both' })
      if (i) this.bleeds(index, word, { x: word.x + x - art.size.width / 2 - 0.04 * k, y: foot - tall + 0.03 * k }, k, start + 620, loop)
    })
    // Bared: a snap down at whatever's under it.
    if (at != null) for (const strip of strips) strip.animate([0, -0.05, 0.1, 0].map((down) => ({ translate: `0px ${down * k}px`, easing: 'ease-in-out' })), { duration: 340, delay: at + 420, composite: 'add' })
  }

  /** A word bitten: two fangs sink into it and are gone, and where they were it bleeds. */
  bite(cue: Cue, index: number, strips: Strip[], art: Art, at: number | null, start: number, loop: Move, once: Move): void {
    const k = this.size * cue.shrink, word = strips[0]._word, foot = word.y + art.baseline.y - 0.5 * art.size.height, high = 0.3 * k, sinks = 200
    this.pair(art, 0.5 * k).forEach((at0, i) => {
      const x = word.x + at0 - art.size.width / 2, stands = art.size.height - art.baseline.y, spot = { x, y: foot + high }
      const run = this.pin('wb-gore', strips, at0, stands - high, 0.075 * k, high), hole = this.pin('wb-hole', strips, at0, stands - high - 0.085 * k, 0.15 * k, 0.17 * k)
      once(hole, [{ opacity: 0, transform: 'scale(0.4)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 90, delay: sinks, fill: 'both' })
      once(run, [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], { duration: 900 + 500 * i, delay: sinks + 160, easing: 'cubic-bezier(0.4, 0, 0.6, 1)', fill: 'both' })
      this.bleeds(index, word, { x, y: foot }, k, start + sinks + 1000 + 700 * i, loop)
      if (at == null) return
      const tall = 0.5 * k, [over, deep] = this.onLens({ x, y: spot.y + tall / 2 }, 0.14 * k), fang = this.lay('wb-bites', index, word, 0.22 * k, tall, over, deep, i ? ' scaleX(-1)' : ''), g = fang._final
      fang.style.backgroundImage = `url("${fangDrawn()}")`
      once(fang, [{ transform: `${g} translateY(${-0.7 * k}px)`, opacity: 0, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' }, { transform: g, opacity: 1, offset: 0.36 }, { transform: g, opacity: 1, offset: 0.6, easing: 'cubic-bezier(0.4, 0, 0.6, 1)' },
        { transform: `${g} translateY(${-0.55 * k}px)`, opacity: 0 }], { duration: 560, fill: 'both' })
    })
    if (at != null) for (const strip of strips) strip.animate([0, 0.08, 0.05, -0.02, 0].map((down) => ({ translate: `0px ${down * k}px`, easing: 'ease-out' })), { duration: 380, delay: at + sinks - 20, composite: 'add' })
  }

  /** The z's of a sleeper, one after another, rising off the end of the word, growing and swaying as they go. */
  snore(cue: Cue, index: number, strips: Strip[], art: Art, start: number, loop: Move): void {
    const k = this.size * cue.shrink, word = strips[0]._word, half = art.size.width / 2 - art.baseline.x, ink = cssColor(mix(this.tintOf(cue), WHITE, 0.55)), most = 3
    for (let i = 0; i < most; i++) {
      const size = (0.4 + 0.1 * i) * this.fontSize * cue.shrink, z = this.lay('wb-voice', index, word, 0.8 * size, 1.2 * size, ...this.onLens({ x: word.x + half + 0.1 * k, y: word.y + 0.12 * k }, -0.15 * k)), f = z._final
      z.textContent = 'z'
      Object.assign(z.style, { font: faceCSS(this.face, size), lineHeight: `${1.2 * size}px`, color: ink })
      const at = (x: number, y: number, turn: number, grow: number): string => `${f} translate(${x * k}px, ${-y * k}px) rotate(${turn}deg) scale(${grow})`
      loop(z, [{ transform: at(0, 0, -8, 0.4), opacity: 0 }, { transform: at(0.16, 0.1, 8, 0.75), opacity: 1, offset: 0.2 }, { transform: at(0.36, 0.34, -6, 1), opacity: 0.95, offset: 0.55 }, { transform: at(0.8, 0.66, 12, 1.2), opacity: 0 }],
        { duration: 2700, delay: start + 200 + 900 * i, easing: 'linear' })
    }
  }

  /** What a word going by fast leaves, from `start` ms on: itself smeared out behind it, and the air whipping past. */
  streak(cue: Cue, index: number, strips: Strip[], art: Art, start: number): void {
    const k = this.size, word = strips[0]._word, side = this.sideOf(art), random = seeded(Math.round(cue.start * 1000) + 71), { width, height } = art.size
    this.soften(start, 900)
    const smear = this.lay('wb-smear', index, word, width, height, word, -0.12 * k)
    Object.assign(smear.style, { backgroundImage: `url("${art.picture}")`, backgroundSize: `${width}px ${height}px`, transformOrigin: side > 0 ? '15% 50%' : '85% 50%' })
    const s = smear._final, at = (x: number, long: number): string => `${s} translateX(${side * x * k}px) scaleX(${long}) skewX(-13deg)`
    smear.animate([{ transform: at(5, 3.4), opacity: 0.75, easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)' }, { transform: at(0.3, 2.3), opacity: 0.5, offset: 0.4, easing: 'cubic-bezier(0.3, 0, 0.3, 1)' }, { transform: at(0, 1), opacity: 0 }], { duration: 640, delay: start })
    for (let i = 0; i < 9; i++) {
      const long = (1.8 + 2.6 * random()) * k, line = this.lay('wb-wind', index, word, long, (0.014 + 0.026 * random()) * k, { x: 0, y: word.y + (random() - 0.5) * 3 * k }, (random() - 0.6) * 1.2 * k), f = line._final
      line.animate([{ transform: `translateX(${side * 7 * k}px) ${f}`, opacity: 0.2 + 0.6 * random() }, { transform: `translateX(${-side * 7 * k}px) ${f}`, opacity: 0.1 }], { duration: 260 + 200 * random(), delay: start + 420 * random() })
    }
    this.signal({ kind: 'pace', rate: this.dream ? 1 : 3, seconds: 0.7 }, Math.max(start, 0) / 1000)
  }

  /** A phone going off as its word lands `at` ms from now: its screen lights, and it buzzes twice, over and over, with
   *  more on it than he'll ever answer. */
  buzz(cue: Cue, index: number, strips: Strip[], art: Art, at: number | null, loop: Move, once: Move): void {
    const k = this.size * cue.shrink, word = strips[0]._word, half = art.size.width / 2 - art.baseline.x, start = at ?? 0, duration = 2700, d = 0.022 * k
    // The two buzzes, as shares of a round.
    const rings: [number, number][] = [[0.004, 0.13], [0.2, 0.33]], shakes: Keyframe[] = [{ translate: '0px 0px', offset: 0 }]
    for (const [from, to] of rings) {
      for (let i = 0; i <= 8; i++) shakes.push({ translate: i === 0 || i === 8 ? '0px 0px' : `${i % 2 ? d : -d}px ${i % 4 < 2 ? 0.3 * d : -0.3 * d}px`, offset: from + (to - from) * i / 8 })
    }
    shakes.push({ translate: '0px 0px', offset: 1 })
    for (const strip of strips) {
      loop(strip, shakes, { duration, delay: start, composite: 'add' })
      if (strip._lit) {
        loop(strip._lit, [{ opacity: 1 }, { opacity: 1, offset: 0.62 }, { opacity: 0.55, offset: 0.72 }, { opacity: 0.55, offset: 0.995 }, { opacity: 1 }], { duration, delay: start })
        once(strip._lit, [{ opacity: 0 }, { opacity: 1 }], { duration: 90, fill: 'backwards' })
      }
    }
    for (const side of [-1, 1]) for (const [far, tall] of [[0.12, 0.34], [0.24, 0.56]]) {
      const arc = this.lay('wb-buzz', index, word, 0.2 * k, tall * k, ...this.onLens({ x: word.x + side * (half + (far - 0.1) * k), y: word.y }, 0.02 * k), side < 0 ? ' scaleX(-1)' : '')
      loop(arc, [{ opacity: 0, offset: 0 }, ...rings.flatMap(([from, to]) => [{ opacity: 0, offset: from }, { opacity: 0.85, offset: from + 0.02 }, { opacity: 0.7, offset: to - 0.02 }, { opacity: 0, offset: to }]), { opacity: 0, offset: 1 }], { duration, delay: start + 1100 * (far - 0.12) })
    }
    const tall = 0.24 * k, badge = this.lay('wb-badge', index, word, 1.95 * tall, tall, ...this.onLens({ x: word.x + half - 0.06 * k, y: word.y + 0.36 * k }, 0.1 * k)), f = badge._final
    badge.textContent = '999'
    Object.assign(badge.style, { fontSize: `${0.72 * tall}px`, lineHeight: `${tall}px`, opacity: '1' })
    if (at != null) badge.animate([{ transform: `${f} scale(0)`, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' }, { transform: `${f} scale(1.25)`, offset: 0.6, easing: 'ease-in-out' }, { transform: `${f} scale(1)` }], { duration: 320, delay: at + 260, fill: 'backwards' })
  }

  /** A gun going off `at` ms from now, at the end of its word: the flash, the word thrown back (again and again, for one
   *  that fires so), its brass thrown out and a wisp of smoke, and the lens kicked. */
  shoot(cue: Cue, index: number, strips: Strip[], art: Art, at: number): void {
    const k = this.size * cue.shrink, word = strips[0]._word, side = this.sideOf(art), random = seeded(Math.round(cue.start * 1000) + 31)
    const half = art.size.width / 2 - art.baseline.x, times = isRapid(cue.text) ? 3 : 1, back = `${-0.2 * side * k}px ${-0.05 * k}px`
    for (const strip of strips) for (let i = 0; i < times; i++) {
      strip.animate([{ translate: '0px 0px', easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)' }, { translate: back, offset: 0.22, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }, { translate: '0px 0px' }], { duration: i < times - 1 ? BURST : 380, delay: at + i * BURST, composite: 'add' })
    }
    const muzzle = { x: word.x + side * (half + 0.3 * k), y: word.y + 0.05 * k }
    if (this.mayFlash(at)) {
      const wide = 2.3 * k, flash = this.lay('wb-flash', index, word, wide, wide, muzzle, 0.1 * k, side < 0 ? ' scaleX(-1)' : ''), f = flash._final
      const time = 130 + (times - 1) * BURST
      // Reaching out of the lyrics' box with no room there: it fades, and has no smoke.
      const out = this.room !== 'open' && Math.abs(muzzle.x) + 0.6 * wide > this.host.clientWidth / 2 + this.spare.x
      if (out) this.soften(at, time)
      // One flash however often it fires: it only swells, and doesn't flicker.
      flash.animate([{ opacity: 1, transform: `${f} scale(0.55)` }, { opacity: 1, transform: `${f} scale(1.05) rotate(9deg)`, offset: 0.3 }, { opacity: 0.9, transform: `${f} scale(0.85) rotate(-6deg)`, offset: 0.6 }, { opacity: 0, transform: `${f} scale(1.15)` }], { duration: time, delay: at })
      if (!out) for (let i = 0; i < 3; i++) {
        const size = (0.45 + 0.3 * random()) * k, puff = this.lay('wb-puff', index, word, size, size, muzzle, -0.15 * k), p = puff._final, x = side * (0.2 + 0.5 * random()) * k, y = -(0.4 + 0.5 * random()) * k
        puff.animate([{ transform: `${p} scale(0.3)`, opacity: 0 }, { transform: `${p} translate(${0.3 * x}px, ${0.2 * y}px) scale(1)`, opacity: 0.5, offset: 0.2 }, { transform: `${p} translate(${x}px, ${y}px) scale(2)`, opacity: 0 }], { duration: 1000 + 500 * random(), delay: at + times * BURST + 90 * i, easing: 'cubic-bezier(0.2, 0.6, 0.4, 1)' })
      }
      window.setTimeout(() => { if (this.isRunning) this.kick(times > 1 ? 0.85 : 1.1) }, at)
      this.signal({ kind: 'slam', strength: 0.5 }, at / 1000)
    }
    for (let i = 0; i < times; i++) {
      const shell = this.lay('wb-shell', index, word, 0.17 * k, 0.07 * k, { x: word.x + side * 0.55 * half, y: word.y + 0.36 * k }, 0.25 * k), s = shell._final
      this.toss(shell, (x, y, turn) => ({ transform: `${s} translate(${x * k}px, ${y * k}px) rotate(${turn}deg)` }), -side, at + i * BURST, random)
    }
  }

  /** Brass thrown up and out the way `side` says, `wait` ms from now, and falling, spinning. `at` places it, in ems. */
  toss(el: HTMLElement, at: (x: number, y: number, turn: number) => Keyframe, side: number, wait: number, random: () => number): void {
    const far = side * (0.5 + 0.6 * random()), up = 2.3 + 0.9 * random(), turn = side * (500 + 500 * random())
    const steps = [0, 0.12, 0.25, 0.4, 0.55, 0.7, 0.85, 1]
    el.animate(steps.map((t) => ({ ...at(far * t, -up * t + 4.4 * t * t, turn * t), opacity: t < 0.8 ? 1 : 0, offset: t })), { duration: 880, delay: wait })
  }

  /** The voices round a word: it, small and faint, whispered again and again here and there, none in step with another. */
  whisperers(cue: Cue, index: number, strips: Strip[], art: Art, start: number, loop: Move): void {
    const k = this.size * cue.shrink, word = strips[0]._word, half = art.size.width / 2 - art.baseline.x, random = seeded(Math.round(cue.start * 1000) + 53)
    const text = cue.text.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ''), ink = cssColor(mix(this.tintOf(cue), WHITE, 0.35)), turns = random()
    for (let i = 0; i < VOICES; i++) {
      const size = this.fontSize * cue.shrink * (0.34 + 0.3 * random()), round = 2 * Math.PI * (turns + (i + 0.5 * random()) / VOICES)
      const voice = this.lay('wb-voice', index, word, measure(text, this.face, size), 1.2 * size, { x: word.x + Math.cos(round) * (0.85 * half + 0.8 * k), y: word.y + Math.sin(round) * 0.95 * k }, -(0.3 + 0.7 * random()) * k), f = voice._final
      voice.textContent = text
      Object.assign(voice.style, { font: faceCSS(this.face, size), lineHeight: `${1.2 * size}px`, color: ink })
      const near = (): string => `${f} translate(${(random() - 0.5) * 0.3 * k}px, ${(random() - 0.5) * 0.2 * k}px) scale(${1 + 0.16 * random()})`
      loop(voice, [{ transform: near(), opacity: 0 }, { transform: near(), opacity: 0.62, offset: 0.14 }, { transform: near(), opacity: 0.16, offset: 0.3 }, { transform: near(), opacity: 0.5, offset: 0.44 }, { transform: near(), opacity: 0, offset: 0.72 }, { transform: f, opacity: 0 }],
        { duration: 1500 + 1000 * random(), delay: start + 150 * i, easing: 'ease-in-out' })
    }
  }

  /** What a word skidding in leaves, setting off at `start` ms: two marks from the side it came from, burnt hot and cooling,
   *  and the smoke off its tires. */
  skid(cue: Cue, index: number, strips: Strip[], art: Art, start: number): void {
    const k = this.size * cue.shrink, word = strips[0]._word, side = this.sideOf(art), random = seeded(Math.round(cue.start * 1000) + 7)
    const foot = { x: word.x, y: word.y - art.size.height / 2 + art.baseline.y - 0.1 * k }, half = art.size.width / 2 - art.baseline.x
    this.soften(start, 2900)
    const long = half + 3.4 * k, marks = this.lay('wb-skid', index, word, long, 0.62 * k, { x: foot.x + side * long / 2, y: foot.y }, -0.1 * k, ` rotateX(66deg)${side > 0 ? ' scaleX(-1)' : ''}`)
    marks.style.transformOrigin = '50% 50%'
    marks.animate([{ opacity: 0, clipPath: 'inset(0 100% 0 0)' }, { opacity: 0.85, clipPath: 'inset(0 0% 0 0)', offset: 0.12 }, { opacity: 0.75, clipPath: 'inset(0 0% 0 0)', offset: 0.55 }, { opacity: 0, clipPath: 'inset(0 0% 0 0)' }], { duration: 2800, delay: start, easing: 'ease-out' })
    for (let i = 0; i < PUFFS; i++) {
      // Thickest where it stops, and behind the words.
      const back = i / PUFFS, wide = (0.9 + 0.8 * random()) * k
      const puff = this.lay('wb-puff', index, word, wide, wide, { x: foot.x + side * (half * (0.7 - 1.2 * random() * (1 - back)) + back * 2.4 * k), y: foot.y + 0.15 * k }, -(1 + 0.2 * random()) * k), f = puff._final
      const x = side * (0.3 + 0.9 * random()) * k, y = -(0.35 + 0.65 * random()) * k
      puff.animate([{ transform: `${f} scale(0.25)`, opacity: 0 }, { transform: `${f} translate(${0.35 * x}px, ${0.25 * y}px) scale(1)`, opacity: 0.8, offset: 0.2 }, { transform: `${f} translate(${x}px, ${y}px) scale(${1.9 + 0.7 * random()})`, opacity: 0 }],
        { duration: 1300 + 900 * random(), delay: start + 60 + 260 * (1 - back) + 90 * random(), easing: 'cubic-bezier(0.2, 0.6, 0.4, 1)' })
    }
  }

  /** The side a word comes in from: 1 the right, -1 the left; the same word always the same. */
  sideOf(art: Art): number { return art.size.width % 2 < 1 ? -1 : 1 }

  /** Drops, pills or banknotes falling from a word's feet, embers or bubbles rising off its top or stars twinkling over it, stones flaring on it, on and on while it's up, or chips
   *  falling just once: `most` of them, the first after `start` ms. Each stands on the sphere as a strip does, so it goes with the word. */
  beads(cue: Cue, index: number, art: Art, kind: 'drop' | 'pill' | 'chip' | 'bill' | 'ember' | 'bubble' | 'star' | 'flare' | 'sprinkle' | 'feather', ink: string, start: number, most: number, loop: Move): void {
    const k = this.size, random = seeded(Math.round(cue.start * 1000) + 99)
    const corner = { x: cue.x - this.width / 2 - art.baseline.x, y: this.footOf(cue) - this.blockHeight / 2 - art.baseline.y }
    const middle = { x: corner.x + art.size.width / 2, y: corner.y + art.size.height / 2 }
    let across: number[]
    const rises = kind === 'ember' || kind === 'bubble' || kind === 'star' || kind === 'flare'
    if (!rises) {
      across = [...(art.feet ?? [])]
      for (let i = across.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [across[i], across[j]] = [across[j], across[i]] }
      across = across.slice(0, most)
    } else across = Array.from({ length: most }, () => art.baseline.x + random() * Math.max(art.size.width - 2 * art.baseline.x, 1))
    for (const x of across) {
      const el = document.createElement('div') as Strip
      el.className = `wb-${kind}`
      const [wide, tall] = { drop: [0.085, 0.115], pill: [0.24, 0.105], chip: [0.11, 0.09], bill: [0.34, 0.16], ember: [0.05, 0.05], bubble: [0.07, 0.07], star: [0.36, 0.36], flare: [0.95, 0.95], sprinkle: [0.1, 0.034], feather: [0.56, 0.24] }[kind].map((share) => share * k * cue.shrink)
      const spot = { x: corner.x + x, y: !rises ? corner.y + art.baseline.y : corner.y + art.size.height - (art.top ?? art.size.height / 2) }
      if (kind === 'star') spot.y += (0.75 * random() - 0.15) * k
      if (kind === 'flare') spot.y -= 0.85 * random() * this.cap * cue.shrink
      el._spot = spot
      el._word = middle
      el._seed = index
      el._final = kind === 'flare' ? `${this.bulge(spot)} translateZ(${0.05 * k}px)` : this.bulge(spot)
      Object.assign(el.style, { width: `${wide}px`, height: `${tall}px`, marginLeft: `${-wide / 2}px`, marginTop: `${kind === 'drop' ? -0.2 * tall : -tall / 2}px`, transform: el._final })
      if (kind === 'bubble') el.style.borderColor = cssColor(mix(rgbOf(ink), WHITE, 0.55))
      if (kind === 'sprinkle') el.style.backgroundColor = SPRINKLES[Math.floor(random() * SPRINKLES.length)]
      if (kind === 'drop' || kind === 'chip') el.style.backgroundColor = ink
      if (kind === 'feather') el.style.backgroundImage = `url("${featherDrawn()}")`
      if (kind === 'pill') el.style.backgroundImage = `linear-gradient(90deg, ${ink} 50%, #f4f6fb 50%)`
      this.blockEl.appendChild(el)
      this.pageLayers.push(el)
      const f = el._final
      if (kind === 'flare') { this.flare(el, f, start, random, loop); continue }
      if (kind === 'star') {
        const share = 0.4 + 0.6 * random()
        loop(el, [{ transform: `${f} scale(0.2) rotate(0deg)`, opacity: 0 }, { transform: `${f} scale(${share}) rotate(20deg)`, opacity: 1, offset: 0.4 }, { transform: `${f} scale(0.2) rotate(40deg)`, opacity: 0 }],
          { duration: 1500 + 1300 * random(), delay: start + 900 * random(), easing: 'ease-in-out' })
        continue
      }
      if (kind === 'chip') {
        const fall = (0.8 + 0.6 * random()) * k, side = (random() - 0.5) * 0.7 * k, turn = (random() - 0.5) * 900
        loop(el, [{ transform: `${f} translate3d(0px, 0px, 0px) rotate(0deg)`, opacity: 1 },
          { transform: `${f} translate3d(${0.7 * side}px, ${0.5 * fall}px, 0px) rotate(${0.7 * turn}deg)`, opacity: 1, offset: 0.7 },
          { transform: `${f} translate3d(${side}px, ${fall}px, 0px) rotate(${turn}deg)`, opacity: 0 }], { duration: 550 + 300 * random(), delay: start + 120 * random(), iterations: 1, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' })
      } else if (kind === 'feather') {
        // Rocking down on the air, tipping up at the end of each swing.
        const fall = (1.1 + 0.5 * random()) * k, side = (random() < 0.5 ? -1 : 1) * (0.26 + 0.16 * random()) * k, tip = Math.sign(side) * (20 + 14 * random())
        const at = (part: number, way: number, seen: number): Keyframe => ({ opacity: seen, offset: part, easing: 'ease-in-out', transform: `${f} translate3d(${way * side}px, ${part * fall}px, ${-0.35 * k}px) rotate(${-way * tip}deg)` })
        loop(el, [at(0, 0, 0), at(0.14, 1, 0.95), at(0.38, -1, 0.95), at(0.62, 1, 0.95), at(0.84, -0.9, 0.9), at(1, 0, 0)], { duration: 4200 + 1400 * random(), delay: start + 1900 * random() })
      } else if (kind === 'bill') {
        // Fluttering down: rocking from side to side, tipping over the way it slides.
        const fall = (1.2 + 0.5 * random()) * k, side = (random() < 0.5 ? -1 : 1) * (0.16 + 0.14 * random()) * k, tip = Math.sign(side) * (16 + 12 * random())
        const at = (part: number, way: number, seen: number): Keyframe => ({ opacity: seen, offset: part,
          transform: `${f} translate3d(${way * side}px, ${part * fall}px, ${0.12 * k}px) rotate(${way * tip}deg) rotateX(${35 + 25 * way}deg)` })
        loop(el, [at(0, 0, 0), at(0.15, 0.7, 1), at(0.35, -0.8, 1), at(0.57, 0.9, 1), at(0.8, -0.8, 1), at(1, 0.4, 0)],
          { duration: 3000 + 1000 * random(), delay: start + 1800 * random(), easing: 'linear' })
      } else if (kind === 'pill' || kind === 'sprinkle') {
        const fall = (0.9 + 0.5 * random()) * k, side = (random() - 0.5) * 0.6 * k, lean = random() * 360, turn = (random() < 0.5 ? -1 : 1) * (240 + 240 * random())
        loop(el, [{ transform: `${f} translate3d(0px, 0px, 0px) rotate(${lean}deg) scale(0.3)`, opacity: 0 },
          { transform: `${f} translate3d(${0.12 * side}px, ${0.06 * k}px, 0px) rotate(${lean + 0.15 * turn}deg) scale(1)`, opacity: 1, offset: 0.18, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' },
          { transform: `${f} translate3d(${0.75 * side}px, ${0.7 * fall}px, 0px) rotate(${lean + 0.75 * turn}deg) scale(1)`, opacity: 1, offset: 0.75 },
          { transform: `${f} translate3d(${side}px, ${fall}px, 0px) rotate(${lean + turn}deg) scale(0.9)`, opacity: 0 }], { duration: 1900 + 900 * random(), delay: start + 1500 * random() })
      } else if (kind === 'drop') {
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

  /** A point of the flat block (from its middle, y up) carried onto the sphere, each strip turned to face out, and
   *  narrowed as the sphere is there (the matrix): the farther above or below its middle, the closer the edges of two
   *  neighbors run together. At full width they overlapped, and one's cut edge stood out past the other's letters. */
  bulge(point: Point, lift = 0, grow = 1): string {
    const r = this.radius, across = point.x / r, up = (point.y + lift) / r
    const tx = r * Math.cos(up) * Math.sin(across), ty = r * Math.sin(up), tz = r * (Math.cos(up) * Math.cos(across) - 1)
    return `translate3d(${tx}px, ${-ty}px, ${tz}px) rotateY(${across}rad) rotateX(${up}rad) scale(${grow}) matrix3d(${Math.cos(up)}, 0, 0, 0, 0, 1, 0, ${-Math.tan(up) / r}, 0, 0, 1, 0, 0, 0, 0, 1)`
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
        const side = this.sideOf(art)
        from = this.bulge({ x: spot.x + side * 0.9 * this.size, y: spot.y })
        duration = 180
        easing = 'cubic-bezier(0.1, 0.9, 0.2, 1)'
        break
      }
      case 'carry':
        // Down from where it stood in the row above.
        from = this.bulge({ x: spot.x - (this.cues[strip._seed].alike?.over ?? 0), y: spot.y + this.pitch })
        duration = 300
        delay = -Math.min(150, wait * 1000)
        focused = false
        easing = 'cubic-bezier(0.4, 0, 0.2, 1)'
        break
      case 'drive':
        // The whole of it from beyond the lens, braking.
        from = `translate3d(${this.sideOf(art) * 6 * this.size}px, 0px, 0px) ${final}`; duration = 440; easing = 'cubic-bezier(0.1, 0.8, 0.25, 1.05)'; break
      case 'skid': {
        // Sideways and too fast: past its place, its tail swinging round, then caught.
        const side = this.sideOf(art), k = this.size
        const at = (x: number, turn: number): string => `translate3d(${word.x + x * side * k}px, ${-word.y}px, 0px) rotateZ(${turn * side}deg) translate3d(${-word.x}px, ${word.y}px, 0px) ${final}`
        strip.animate([{ transform: at(5, -3), easing: 'cubic-bezier(0.1, 0.7, 0.4, 1)' }, { transform: at(-0.42, 11), offset: 0.46, easing: 'ease-in-out' }, { transform: at(0.12, -4), offset: 0.74, easing: 'ease-in-out' }, { transform: at(0, 0) }], { duration: 720, delay: wait * 1000, fill: 'backwards' })
        strip.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 80, delay: wait * 1000, fill: 'backwards' })
        return
      }
      case 'streak': from = `translate3d(${this.sideOf(art) * 7 * this.size}px, 0px, 0px) ${final} scale(1.6, 1)`; duration = 260; easing = 'cubic-bezier(0.1, 0.75, 0.25, 1.06)'; break
      case 'drift': {
        // Up out of the haze, end after end.
        const from = this.bulge(spot, -0.3 * this.size), begin = wait * 1000 + 30 * number
        strip.animate([{ transform: from }, { transform: final }], { duration: 900, delay: begin, easing: 'cubic-bezier(0.2, 0.6, 0.3, 1)', fill: 'backwards' })
        strip.animate([{ opacity: 0, filter: `blur(${(0.1 * this.size).toFixed(1)}px)` }, { opacity: 1, filter: 'blur(0px)' }], { duration: 480, delay: begin, easing: 'ease-out', fill: 'backwards' })
        if (held) this.swell(strip, begin + 900, (wait + held) * 1000)
        return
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
    // Out from the middle of the sphere its strips stand farther apart, and are that much wider, or gaps would show.
    const nearer = 26 * amount * this.s
    const out = `${this.bulge({ x: word.x + (spot.x - word.x) * grow, y: word.y + (spot.y - word.y) * grow }, 0, grow * (1 + nearer / this.radius))} translateZ(${nearer}px)`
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
   *  the singing it drifts back and fades; and the song's last words rise away one after another. `camera`: where the camera had the block. */
  release(way: Exit | null, camera: string | null = null, next?: Cue): void {
    const old = this.pageLayers
    this.pageLayers = []
    this.words = new Map()
    this.swells = []
    this.globe = null
    this.page = -1
    this.unmirror(way != null)
    if (!way) { old.forEach((l) => l.remove()); this.forget(false); return }
    if (way === 'knock') { this.knock(old, camera, next); return }
    if (way === 'dissolve' || way === 'linger') { this.recede(old, way === 'linger', camera); return }
    const drifting = way === 'drift', falling = way === 'fall', leaving = way === 'farewell'
    const duration = leaving ? LEAVES : drifting ? 800 : falling ? 460 : 340
    // Its words in the order they were sung, for going one after another.
    const order = leaving ? [...new Set(old.map((layer) => layer._seed || 0))].sort((a, b) => a - b) : []
    // Where every strip is, read before any is moved: a read after a move works the page's styles out again, strip by strip.
    const from = old.map((layer) => { const style = getComputedStyle(layer); return { transform: style.transform, opacity: style.opacity, translate: style.translate, rotate: style.rotate } })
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
      } else if (leaving) {
        const own = seeded(layer._seed || 0)
        delay = order.indexOf(layer._seed || 0) * AFTER
        target = `translate3d(${0.4 * word.x + (own() - 0.5) * 40 * this.s}px, ${-(1 + 0.6 * own()) * this.pitch}px, ${0.3 * this.eye}px) ${layer._final}`
      } else if (drifting) target = `translate3d(0px, ${-20 * this.s}px, ${-260 * this.s}px) ${layer._final}`
      else {
        const out = { x: word.x * 1.1 + (random() - 0.5) * 60 * this.s, y: word.y * 1.1 + (random() - 0.3) * 50 * this.s }
        const ax = random(), ay = random()
        target = `translate3d(${out.x}px, ${-out.y}px, ${0.55 * this.eye}px) ${layer._final} rotate3d(${ax}, ${-ay}, 1, ${(random() - 0.5) * 2.2}rad)`
      }
      layer.getAnimations().forEach((a) => a.cancel())
      // From where its act left it: hung lower, or backed away.
      if (from[index].translate && from[index].translate !== 'none') layer.style.translate = from[index].translate
      if (from[index].rotate && from[index].rotate !== 'none') layer.style.rotate = from[index].rotate
      layer.style.transform = target
      layer.style.opacity = '0'
      layer.animate([{ transform: fromTransform === 'none' ? layer._final : fromTransform, opacity: fromOpacity }, { transform: target, opacity: 0 }],
        { duration, delay, fill: 'backwards', easing: drifting || leaving ? 'cubic-bezier(0.4, 0, 0.2, 1)' : falling ? 'cubic-bezier(0.4, 0, 0.9, 0.7)' : 'cubic-bezier(0.55, 0, 1, 0.5)' })
      if (leaving) layer.animate([{ filter: 'blur(0px)' }, { filter: `blur(${(4 * this.s).toFixed(1)}px)` }], { duration, delay, easing: 'ease-in', fill: 'backwards' })
      window.setTimeout(() => layer.remove(), duration + delay + 20)
    })
    this.forget(true)
  }

  /** A line said again at once, or broken off: the block goes back behind the new one as its first word (`next`) lands, and those already
   *  there a step farther. */
  knock(strips: Strip[], camera: string | null, next?: Cue): void {
    const past = this.past
    this.past = null
    this.fade(past, true)
    const layer = document.createElement('div'), block = this.blockEl.cloneNode(false) as HTMLDivElement
    layer.className = 'wb-past wb-trail'
    layer.style.perspective = `${this.eye}px`
    block.style.rotate = ''
    block.append(...strips)
    layer.appendChild(block)
    this.host.insertBefore(layer, this.lens)
    this.trail.unshift({ layer, block, rows: this.cues[strips[0]?._seed]?.rows ?? 1, from: camera ?? `scale(${NEAR})` })
    const wait = next && this.now != null ? Math.min(Math.max(next.start - this.now, 0) / this.rate, TURN) * 1000 : 0
    const tall = [next?.rows ?? 1, ...this.trail.map(({ rows }, n) => rows * BEYOND.line ** (n + 1))].map((rows) => NEAR * this.pitch * rows)
    const timing: KeyframeAnimationOptions = { duration: this.calm ? 0 : 520, delay: this.calm ? 0 : wait, fill: 'both' }
    this.trail.forEach((one, n) => {
      const at = (by: number): string => `translate3d(0px, ${(-by * farOff(tall.slice(0, n + 2))).toFixed(1)}px, 0px) scale(${(NEAR * BEYOND.line ** (n + 1) / by).toFixed(4)})`
      one.block.animate([{ transform: one.from, easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)' }, { transform: at(1.08), offset: 0.45, easing: 'ease-in-out' }, { transform: at(1) }], timing)
      one.layer.animate([{ opacity: HEARD.line[n - 1] ?? (n ? 0 : 1) }, { opacity: HEARD.line[n] ?? 0 }], { ...timing, easing: 'ease-out' })
      one.from = at(1)
    })
    for (const { layer } of this.trail.splice(HEARD.line.length)) this.fade(layer, true)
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
    this.fade(past, animated)
    this.trail.forEach(({ layer }) => this.fade(layer, animated))
    this.trail = []
  }

  /** A layer behind the lens goes. */
  fade(layer: HTMLElement | null | undefined, animated: boolean): void {
    if (!layer) return
    if (!animated) { layer.remove(); return }
    layer.animate([{ opacity: getComputedStyle(layer).opacity }, { opacity: 0 }], { duration: 400, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' })
    window.setTimeout(() => layer.remove(), 420)
  }

  /** The singing has paused: the block drifts off into the distance, and for a break longer than a breath or two the
   *  note stands where it was, counting the singing back in, with the last phrase hanging faint behind it and floating
   *  slowly off. After the song's last words, those rise away instead. */
  rest(animated: boolean): void {
    this.resting = true
    const now = this.now, cue = this.cues[this.shown], next = this.cues[this.shown + 1]
    const long = now != null && cue != null && (!next || next.start - now >= 2.5)
    const floats = animated && long && !this.calm, words = this.words.size
    this.release(!animated ? null : !floats ? 'drift' : next ? 'linger' : 'farewell', floats ? getComputedStyle(this.blockEl).transform : null)
    if (!long) return
    if (floats && next && this.past) {
      this.swells.push(this.past.animate([{ translate: '0px 0px' }, { translate: `0px ${-70 * this.s}px` }], { duration: (next.start - now) * 1000 / this.rate, fill: 'forwards' }))
    }
    const palette = this.palette!
    this.interlude.show({ now, next: next ? next.start : null, size: 46 * this.s, color: cssColor(palette.main),
      glow: cssColor(palette.second), animated, began: cue.end + 1.6, count: true, after: floats && !next ? LEAVES / 2 + words * AFTER : 0, frozen: !this.clock?.running })
    this.interlude.at(this.host.clientWidth / 2, this.host.clientHeight * 0.45)
  }

  /** Before the singing starts: the song's name set as a block in the middle, its artist beneath, smaller - flat, off the lens. */
  showTitle(): void {
    if (!this.song) return
    this.release(null)
    this.steady()
    this.drawAhead(-1)
    this.titleShown = true
    const palette = this.palette!
    let name = this.song.title
    for (const mark of [' (', ' [', ' - ']) { const i = name.indexOf(mark); if (i > 0) name = name.slice(0, i) }
    const rows = this.rows(name.split(/\s+/).filter(Boolean)).slice(0, MOST - 1)
    rows.forEach((row, number) => {
      for (const [text, x, shrink] of this.center(row)) {
        const art = drawWord(text, this.face, this.fontSize * shrink, palette.main, false, this.piece)
        this.strips(art, x, this.baseline(number, rows.length + 1), number, true).forEach((strip, i) => this.enter(strip, art, 'flip', i))
      }
    })
    if (!this.song.artist) return
    const art = drawWord(this.song.artist, this.face, this.fontSize * 0.4, palette.second, false, this.piece)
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
      const acts = this.actsIn(parts.map((part) => part.text), adlib.quiet)
      parts.forEach((part, i) => {
        if (i) el.append(' ')
        const word = document.createElement('span')
        const text = i === parts.length - 1 ? part.text.replace(/[,;]$/, '') : part.text
        word.textContent = text
        el.appendChild(word)
        // Faint until it's sung, then lit in a short fade.
        const wait = Math.max((part.start - now) * 1000, 0)
        if (wait) word.animate([{ opacity: 0.3 }, { opacity: 0.3, offset: wait / (wait + 180) }, { opacity: 1 }], { duration: wait + 180 })
        this.actOut(word, text, acts[i], wait, adlib.color != null)
      })
    } else {
      const texts = adlib.text.split(/\s+/).filter(Boolean), acts = this.actsIn(texts, adlib.quiet)
      let turns = 0
      texts.forEach((text, i) => {
        if (i) el.append(' ')
        if (!acts[i]) { el.append(text); return }
        const word = document.createElement('span')
        word.textContent = text
        el.appendChild(word)
        // One car, or one shot, after another.
        this.actOut(word, text, acts[i], acts[i] === 'skid' || acts[i] === 'shot' ? 190 * turns++ : 0, adlib.color != null)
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
    // Out of focus far off, and all of them a little in a dream.
    const haze = Math.max(depth < -0.25 ? -1.8 * depth * this.s : 0, this.dream ? 0.8 * this.s : 0)
    if (haze && !this.light) el.style.filter = `blur(${haze.toFixed(1)}px)`
    const longest = parts ? parts[parts.length - 1].start - now + 1.2 : 2
    const life = Math.min(Math.max(adlib.end - now + 0.8, 1.2), Math.max(longest, 2)) * 1000
    const seen = 0.72 + 0.5 * Math.min(depth, 0)
    const lift = depth ? 0.07 * this.eye : 0
    el.animate([{ opacity: 0, translate: '0 0 0' }, { opacity: seen, offset: 0.1 }, { opacity: seen, offset: 0.6 }, { opacity: 0, translate: `0 ${-26 * this.s}px ${lift}px` }], { duration: life, easing: 'ease-out', fill: 'forwards' })
    window.setTimeout(() => el.remove(), life)
  }

  /** What the words act out, unless none are to. */
  actsIn(texts: string[], quiet = false): (Act | undefined)[] { return this.effects === 'off' ? texts.map(() => undefined) : actsIn(texts, quiet) }

  /** An adlib's word acting out what it says, `wait` ms from now, as the block's words do but simply: its color, unless
   *  a lyric note gave the adlib one, and one small move. */
  actOut(word: HTMLElement, text: string, act: Act | undefined, wait: number, painted: boolean): void {
    if (!painted && !act && this.effects !== 'off') word.style.color = colorNamedBy(text) ?? ''
    if (!act) return
    if (!painted) word.style.color = liquidColorOf(text) ?? pillColorOf(text) ?? clothOf(brandOf(text) ?? '')?.ink ?? ADLIB_INK[act] ?? ''
    if (this.calm) return
    const at = wait + LANDS
    if (act === 'nines') {
      // Each 9 on its own, turned about its own middle.
      const { ascent, descent, cap } = metricsOf(this.face, 0.4 * this.fontSize)
      let turned = 0
      word.textContent = ''
      for (const letter of text) {
        if (letter !== '9') { word.append(letter); continue }
        const nine = document.createElement('span')
        nine.textContent = letter
        Object.assign(nine.style, { display: 'inline-block', lineHeight: `${ascent + descent}px`, transformOrigin: `50% ${ascent - cap / 2}px` })
        word.appendChild(nine)
        nine.animate(NINE.frames, { duration: NINE.duration, delay: at + NINE.delay + turned++ * NINE.apart, easing: NINE.easing, fill: 'backwards' })
      }
      return
    }
    if (act === 'skid') { this.skidOut(word, wait); return }
    if (act === 'shot') { this.shootOut(word, text, wait); return }
    if (act === 'till') { this.ringOut(word, at); return }
    const move = ADLIB_MOVES[act]
    if (!move) return
    word.style.display = 'inline-block'
    word.animate(move.frames, { duration: move.duration, iterations: move.times ?? 1, delay: at, easing: 'ease-in-out', fill: 'forwards' })
  }

  /** An adlib's gun goes off `wait` ms from now, as a word's does (shoot), but small. */
  shootOut(word: HTMLElement, text: string, wait: number): void {
    Object.assign(word.style, { display: 'inline-block', position: 'relative' })
    const side = Math.random() < 0.5 ? -1 : 1, times = isRapid(text) ? 3 : 1, at = wait + 70, edge = side > 0 ? 'right' : 'left'
    for (let i = 0; i < times; i++) {
      word.animate([{ translate: '0 0', easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)' }, { translate: `${-0.28 * side}em -0.06em`, offset: 0.22, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }, { translate: '0 0' }], { duration: i < times - 1 ? BURST : 320, delay: at + i * BURST, composite: 'add' })
    }
    const beside = (kind: string, style: Partial<CSSStyleDeclaration>): HTMLElement => {
      const el = document.createElement('span')
      el.className = kind
      Object.assign(el.style, { left: 'auto', top: 'auto', ...style })
      word.appendChild(el)
      return el
    }
    if (this.mayFlash(at)) {
      beside('wb-flash', { width: '2.6em', height: '2.6em', [edge]: '-1.7em', bottom: '-0.7em' })
        .animate([{ opacity: 1, scale: `${0.5 * side} 0.5` }, { opacity: 1, scale: `${side} 1`, offset: 0.3 }, { opacity: 0.9, scale: `${0.8 * side} 0.8`, offset: 0.6 }, { opacity: 0, scale: `${1.1 * side} 1.1` }], { duration: 130 + (times - 1) * BURST, delay: at })
      window.setTimeout(() => { if (this.isRunning) this.kick(0.4) }, at)
    }
    for (let i = 0; i < Math.min(times, 2); i++) {
      this.toss(beside('wb-shell', { width: '0.3em', height: '0.13em', [edge]: '0.3em', bottom: '0.9em' }), (x, y, turn) => ({ transform: `translate(${1.5 * x}em, ${1.3 * y}em) rotate(${turn}deg)` }), -side, at + 2 * i * BURST, Math.random)
    }
  }

  /** An adlib's till rings, `wait` ms from now, as a word's does (ring), but small. */
  ringOut(word: HTMLElement, wait: number): void {
    Object.assign(word.style, { display: 'inline-block', position: 'relative' })
    word.animate([{ scale: '1', easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)' }, { scale: '1 0.86', offset: 0.2 }, { scale: '1.2', offset: 0.45, easing: 'ease-in-out' }, { scale: '1.08' }], { duration: 520, delay: wait, fill: 'forwards' })
    for (let i = 0; i < 5; i++) {
      const coin = document.createElement('span')
      coin.className = 'wb-coin'
      Object.assign(coin.style, { left: `${40 + 12 * i}%`, top: '20%', width: '0.36em', height: '0.36em' })
      word.appendChild(coin)
      this.toss(coin, (x, y, turn) => ({ transform: `translate(${1.4 * x}em, ${1.1 * y}em) rotate3d(1, ${0.2 * i - 0.4}, 0, ${turn}deg)` }), i < 2 ? -1 : 1, wait + 110 + 30 * i, Math.random)
    }
  }

  /** An adlib's "skrrt" skids into its place, `wait` ms from now, with its marks and its smoke. */
  skidOut(word: HTMLElement, wait: number): void {
    Object.assign(word.style, { display: 'inline-block', position: 'relative' })
    const side = Math.random() < 0.5 ? -1 : 1
    word.animate([{ translate: `${3.4 * side}em 0`, rotate: `${-4 * side}deg`, opacity: 0, easing: 'cubic-bezier(0.1, 0.7, 0.4, 1)' }, { opacity: 1, offset: 0.12 }, { translate: `${-0.32 * side}em 0`, rotate: `${12 * side}deg`, offset: 0.46 }, { translate: `${0.1 * side}em 0`, rotate: `${-5 * side}deg`, offset: 0.74 }, { translate: '0 0', rotate: '0deg', opacity: 1 }],
      { duration: 700, delay: wait, fill: 'backwards' })
    const behind = (kind: string, style: Partial<CSSStyleDeclaration>): HTMLElement => {
      const el = document.createElement('span')
      el.className = kind
      Object.assign(el.style, { left: 'auto', top: 'auto', [side > 0 ? 'right' : 'left']: '0', bottom: '0', ...style })
      word.appendChild(el)
      return el
    }
    for (let i = 0; i < 6; i++) {
      const wide = 0.7 + 0.6 * Math.random(), x = side * (0.2 + 1.1 * Math.random()), y = -(0.3 + 0.7 * Math.random())
      behind('wb-puff', { width: `${wide}em`, height: `${wide}em`, [side > 0 ? 'right' : 'left']: `${1.5 * Math.random() - 0.5}em` })
        .animate([{ transform: 'scale(0.25)', opacity: 0 }, { transform: `translate(${0.35 * x}em, ${0.25 * y}em) scale(1)`, opacity: 0.95, offset: 0.2 }, { transform: `translate(${x}em, ${y}em) scale(2.1)`, opacity: 0 }],
          { duration: 1000 + 700 * Math.random(), delay: wait + 180 + 220 * Math.random(), easing: 'cubic-bezier(0.2, 0.6, 0.4, 1)' })
    }
  }

  /** The row being sung, as seen on screen: where its words begin and end across, and its middle's height. */
  rowSeen(host: DOMRect): { left: number; right: number; middle: number } {
    const cue = this.cues[this.shown]
    const center = { x: host.width / 2, y: host.height * 0.45 }
    if (!cue || cue.page !== this.page || this.resting || this.titleShown) return { left: center.x - this.width * 0.35, right: center.x + this.width * 0.35, middle: center.y }
    // Beside a small row of a block that has a large one, it would be over the end of that.
    const row = this.cues.filter((c) => c.page === cue.page && (c.row === cue.row || cue.foot != null))
    const start = Math.min(...row.map((c) => c.x))
    const end = Math.max(...row.map((c) => c.x + measure(c.text, this.face, this.fontSize) * c.shrink))
    const height = this.footOf(cue) - this.blockHeight / 2 + this.cap * (cue.foot != null ? cue.shrink : 1) / 2
    const near = NEAR * this.shape.size
    const seen = (p: Point): Point => {
      const r = this.radius, across = p.x / r, up = p.y / r
      const away = 1 - r * (Math.cos(up) * Math.cos(across) - 1) / this.eye
      return { x: center.x + near * r * Math.cos(up) * Math.sin(across) / away, y: center.y - near * r * Math.sin(up) / away }
    }
    const left = seen({ x: start - this.width / 2, y: height }), right = seen({ x: end - this.width / 2, y: height })
    return { left: left.x, right: right.x, middle: (left.y + right.y) / 2 }
  }

  // ---- type ----

  /** The song's hooks: told a phrase, gives the words it's known by if it's one the song sings again (three words or more). */
  hooks(lines: readonly Phrase[][]): (phrase: TimedWord[]) => string | undefined {
    const times = new Map<string, number>()
    for (const phrase of lines.flat()) times.set(keyOf(phrase), (times.get(keyOf(phrase)) ?? 0) + 1)
    return (phrase) => (phrase.length >= 3 && times.get(keyOf(phrase))! >= 2 ? keyOf(phrase) : undefined)
  }

  /** Every line in the phrases it's shown in. One said twice in a row is kept whole where it fits, or its first half would
   *  come back behind its second. */
  phrased(lyrics: TimedLyrics): Phrase[][] {
    const keys = lyrics.lines.map((line) => keyOf(line.words)), alike = this.alike(lyrics)
    return lyrics.lines.map((line, i) => {
      if (!line.words?.length) return []
      const whole = !!keys[i] && (keys[i] === keys[i - 1] || keys[i] === keys[i + 1]), phrases: Phrase[] = []
      let from = 0
      for (const { at, phrase } of alike.get(i) ?? []) {
        if (at > from) phrases.push(...this.phrases(line.words.slice(from, at)))
        phrases.push(phrase)
        from = at + phrase.length
      }
      if (from < line.words.length) phrases.push(...this.phrases(from ? line.words.slice(from) : line.words, whole))
      return phrases
    })
  }

  /** The phrases built the same way as those next to them ("money, I'ma make, hearts, I'ma break"), whole lines or parts
   *  of them, by the line they're in and the word they begin at. They have a row each, the words that stay the same right
   *  under one another. */
  alike(lyrics: TimedLyrics): Map<number, { at: number; phrase: Phrase }[]> {
    type Part = { line: number; at: number; words: TimedWord[] }
    const lines: Part[] = [], parts: Part[] = [], found = new Map<number, { at: number; phrase: Phrase }[]>()
    lyrics.lines.forEach(({ words }, line) => {
      if (!words?.length) return
      lines.push({ line, at: 0, words })
      let at = 0
      words.forEach((word, i) => { if (i === words.length - 1 || /[,;:!?.…—–][”"’')\]]*$/.test(word.text)) { parts.push({ line, at, words: words.slice(at, i + 1) }); at = i + 1 } })
    })
    const space = measure(' ', this.face, this.fontSize)
    const set = (all: Part[], apart: (part: Part) => boolean): void => {
      const later = (n: number): boolean => apart(all[n]) || apart(all[n - 1]) || all[n].words[0].start - all[n - 1].words[all[n - 1].words.length - 1].end > ALIKE_WITHIN
      for (const run of patternsIn(all.map((part) => part.words.map((word) => word.text)), later)) {
        const count = run.to - run.from, most = count > MOST && count % MOST === 1 ? MOST - 1 : MOST
        // Each in three: up to the first word they share, from there to the last of those, and the rest. What only leads up
        // to one ("and") is set smaller, and so is the longest first or last part, a little, or it would make them all small.
        const thirds = run.frames.map((frame, i) => {
          const lengths = all[run.from + i].words.map((word, n) => (measure(shown(word.text), this.face, this.fontSize) + space) * (n < run.leads[i] ? LEAD : 1))
          const first = frame.indexOf(true), last = frame.lastIndexOf(true) + 1, sum = (some: number[]): number => some.reduce((a, b) => a + b, 0)
          return { lengths, first, last, wide: [sum(lengths.slice(0, first)), sum(lengths.slice(first, last)), sum(lengths.slice(last))] }
        })
        const zones = [0, 1, 2].map((part) => {
          const each = thirds.map(({ wide }) => wide[part]).sort((a, b) => a - b), most = each[each.length - 1]
          return part === 1 ? most : Math.max(SQUEEZE * most, each[Math.floor(each.length / 2)])
        })
        const total = zones[0] + zones[1] + zones[2] - space, share = Math.min(1, this.width / total)
        if (share < ALIKE_LEAST) continue
        const column = (this.width - total * share) / 2 + zones[0] * share
        run.frames.forEach((frame, i) => {
          const { line, at, words } = all[run.from + i], row = i % most, { lengths, first, last, wide } = thirds[i]
          const fits = zones.map((zone, part) => share * Math.min(1, zone / Math.max(wide[part], 1)))
          let x = column - wide[0] * fits[0]
          const places = lengths.map((length, n) => { const fit = fits[n < first ? 0 : n < last ? 1 : 2], start = x; x += length * fit; return { x: start, share: fit * (n < run.leads[i] ? LEAD : 1) } })
          found.set(line, [...found.get(line) ?? [], { at, phrase: Object.assign([...words], { alike: { row, rows: Math.min(count - (i - row), most), frame, places } }) }])
        })
      }
    }
    set(lines, () => false)
    const whole = new Set(found.keys())
    set(parts, (part) => whole.has(part.line))
    return found
  }

  /** Where a row's letters stand, in a block of `rows` rows kept to the middle of the box (from the bottom, y up). */
  baseline(row: number, rows: number): number {
    const top = (MOST - rows) / 2 * this.pitch
    return this.blockHeight - top - row * this.pitch - this.cap * 1.08
  }

  /** Where a word's own row stands. */
  footOf(cue: Cue): number { return cue.foot ?? this.baseline(cue.row, cue.rows) }

  /** Every word of the song, placed: each line split into the phrases it's sung in, each phrase wrapped in the box,
   *  four rows to a block, each row centered. */
  typeset(lyrics: TimedLyrics): Cue[] {
    const cues: Cue[] = []
    const phrased = this.phrased(lyrics), hooks = this.hooks(phrased), quietly = quietIn(lyrics)
    const plain = this.effects === 'off'
    let page = 0, before = { key: '', until: -Infinity, broken: false }
    for (const [number, line] of lyrics.lines.entries()) {
      if (!line.words?.length) continue
      const texts = line.words.map((w) => w.text), paid = texts.some((text) => PAID.test(text)), quiet = quietly[number], acts = this.actsIn(texts, quiet)
      const brands = plain ? new Map<number, Brand>() : brandsIn(texts), behind = plain ? new Map<number, never>() : backdropsIn(texts)
      const acted = new Map(line.words.map((word, i) => [word, { act: acts[i], brand: quiet && /^(?:steel|chrome|blade)$/.test(brands.get(i) ?? '') ? undefined : brands.get(i), backdrop: behind.get(i), eyes: acts[i] === 'eyes' ? eyesOf(texts, i) : undefined }]))
      for (const phrase of phrased[number]) {
        // Eyes are two of the letter e, so there's no capital in them.
        const hook = hooks(phrase), { items, over, alike } = phrase, texts = phrase.map((w) => (acted.get(w)!.eyes ? shown(w.text).toLowerCase() : shown(w.text)))
        // A list has a row for each thing in it, each larger than the last.
        // A word said over and over has the last to itself, all of them in the one place.
        // One built the same way as the one before it goes under it, on the same block.
        if (alike?.row) page--
        const rows = alike ? [texts] : items ? items.map((from, i) => texts.slice(from, items[i + 1])) : over != null ? [...this.rows(texts.slice(0, over)), texts.slice(over)] : this.rows(texts)
        // The same again, or the end of it ("in the morning, the morning") - or anything, where he broke off.
        const key = keyOf(phrase), last = phrase[phrase.length - 1], fits = rows.length <= MOST
        const knocks = phrase[0].start - before.until < SOON && (before.broken || (fits && !!key && ` ${before.key}`.endsWith(` ${key}`)))
        before = { key: fits ? key : '', until: last.end, broken: last === line.words[line.words.length - 1] && BROKEN.test(last.text) }
        let index = 0
        rows.forEach((row, nth) => {
          const number = alike ? alike.row : nth
          if (!alike && number > 0 && number % MOST === 0) page++
          // With a word said over and over goes a row more, for those knocked back: under it or, with nothing over it, over it.
          const block = Math.floor(number / MOST), piled = !alike && over != null && number === rows.length - 1, way = number % MOST ? 1 : -1
          const inBlock = alike ? alike.rows : Math.min(rows.length - block * MOST + (over != null && block === Math.floor((rows.length - 1) / MOST) ? 1 : 0), MOST)
          for (const [text, x, shrink] of alike ? row.map((word, i): [string, number, number] => [word, alike.places[i].x, alike.places[i].share]) : piled ? row.flatMap((word) => this.center([word], PILED)) : this.center(row, items ? LISTED[0] + (LISTED[1] - LISTED[0]) * number / (rows.length - 1) : 1)) {
            const word = phrase[index]
            // A note's color comes first: such a word is drawn plainly in it, and pours in as nothing.
            const { act: own, brand, backdrop, eyes } = acted.get(word)!, pours = plain ? undefined : liquidColorOf(text)
            const liquid = word.color || !own || own === 'smoke' ? undefined : pours, pill = word.color || plain ? undefined : pillColorOf(text), act = own === 'liquid' ? (liquid ? own : undefined) : own
            let style = pickStyle(text, index, phrase.length, hook ? `${hook}:${index}` : cues.length)
            if (act && ENTERS[act] && (style.entrance !== 'slam' || ALWAYS.has(act))) style = { ...style, entrance: ENTERS[act]! }
            const ends = items ? index + 1 === (items[number + 1] ?? phrase.length) : false
            if (items && act !== 'car' && act !== 'skid') style = { ...style, entrance: ends ? 'slam' : style.entrance === 'slam' ? 'rise' : style.entrance }
            // All the same, each landing on the one before.
            if (piled) style = { accent: index > over ? cues[cues.length - 1].style.accent : style.accent, outline: false, entrance: index > over && !(act && ENTERS[act]) ? (FILLER.test(keyOf([word])) ? 'rise' : 'slam') : style.entrance }
            const same = !!alike?.frame[index], above = same && alike!.row ? cues.filter((c) => c.page === page && c.row === alike!.row - 1 && c.alike?.same)[alike!.frame.slice(0, index).filter(Boolean).length] : undefined
            // What stays the same is only drawn round, and comes down from the row before; what's new is what counts.
            if (alike && !(act && ALWAYS.has(act))) {
              const last = alike.frame.lastIndexOf(false)
              style = same ? { accent: false, outline: !act && !brand && !word.color, entrance: above ? 'carry' : 'rise' } : { accent: true, outline: false, entrance: act && ENTERS[act] ? ENTERS[act]! : index === last ? 'slam' : 'rise' }
            }
            // Turning, outlines would be a scribble.
            if (eyes || act === 'tick' || act === 'stiff') style = { ...style, outline: false }
            cues.push({ text, start: word.start, end: word.end, page, row: number % MOST + (piled && way < 0 ? 1 : 0), rows: inBlock, x, shrink, style, color: word.color ?? pours ?? pill ?? (plain ? undefined : colorNamedBy(text)),
              ...(hook ? { hook: { seed: Number(hashOf(`${hook}:${index}`) & 0xFFFFFFFFn) } } : {}),
              ...(items ? { item: { number, count: items.length, ends } } : {}),
              ...(alike ? { item: { number, count: alike.rows, ends: index === phrase.length - 1 }, alike: { same, over: above ? x - above.x : 0 } } : {}),
              ...(piled ? { over: { number: index - over, count: row.length, way } as const } : {}),
              ...(knocks && !block ? { knocks } : {}),
              ...(eyes ? { eyes } : {}),
              ...(act === 'nation' && paid ? { cash: true } as const : {}),
              ...(backdrop ? { backdrop } : {}),
              act, look: word.color ? 'plain' : liquid ? (isFizzy(text) ? 'fizz' : 'liquid') : pill ? 'pill' : brand ?? (act === 'light' || act === 'out' ? 'neon'
                : act === 'love' || act === 'purr' || act === 'cupid' ? 'warm' : act === 'magic' ? 'magic' : act === 'phone' ? 'screen' : act === 'pain' ? 'bruise' : act === 'mirror' ? 'chrome' : act === 'jewel' ? 'diamond' : act === 'flame' || act === 'frost' || act === 'cash' ? act : 'plain'),
              // Only the lyrics' own word times tell a held note; a spread line's are a guess.
              held: line.wordTimed && word.end - word.start >= HELD ? word.end - word.start : 0 })
            index++
          }
        })
        page++
      }
    }
    cues.sort((a, b) => a.start - b.start)
    let fired = -Infinity
    for (const cue of cues) {
      if (cue.act !== 'shot') continue
      if (cue.look === 'steel' && cue.start - fired < HOLSTERED) cue.act = undefined
      else fired = cue.start
    }
    const filled = new Map<Act, number>()
    for (const cue of cues) {
      if (!cue.act || !(cue.start - (filled.get(cue.act) ?? -Infinity) >= (FULL[cue.act] ?? Infinity))) continue
      cue.full = true
      filled.set(cue.act, cue.start)
    }
    // The globe stays for a list of them, over as many blocks as it takes.
    let abroad: Cue | undefined
    for (const cue of cues) {
      if (cue.act !== 'nation') continue
      if (abroad?.full && cue.start - abroad.end < 1) cue.full = true
      abroad = cue
    }
    // Not every time it's said.
    const last = new Map<Backdrop, number>()
    let any = -Infinity
    for (const cue of cues) {
      if (!cue.backdrop) continue
      const kind = cue.backdrop.kind === 'storm' ? 'rain' : cue.backdrop.kind
      if (cue.start - any < BETWEEN || cue.start - (last.get(kind) ?? -Infinity) < AGAIN) { delete cue.backdrop; continue }
      last.set(kind, any = cue.start)
    }
    return cues
  }

  /** A line's words in the phrases they're sung in, a list it runs through being one by itself. One word leading up to a
   *  list goes with it. */
  phrases(words: TimedWord[], whole = false): Phrase[] {
    const phrases: Phrase[] = []
    let from = 0
    for (const list of listsIn(words.map((w) => w.text))) {
      const start = list.from - from === 1 ? from : list.from
      if (start > from) phrases.push(...this.spoken(words.slice(from, start), whole))
      phrases.push(Object.assign(words.slice(start, list.to), { items: list.items.map((at, i) => (i ? at - start : 0)) }))
      from = list.to
    }
    if (from < words.length) phrases.push(...this.spoken(words.slice(from), whole))
    return phrases
  }

  /** Words breath by breath, but for one said over and over ("fast, fast, fast"): that's kept together, after what leads
   *  up to it. */
  spoken(words: TimedWord[], whole: boolean): Phrase[] {
    const phrases: Phrase[] = []
    let from = 0
    for (const run of oversIn(words.map((w) => w.text))) {
      const lead = run.from > from ? this.breaths(words.slice(from, run.from), whole) : [], last = lead.pop() ?? []
      phrases.push(...lead, Object.assign([...last, ...words.slice(run.from, run.to)], { over: last.length }))
      from = run.to
    }
    if (from < words.length) phrases.push(...this.breaths(words.slice(from), whole))
    return phrases
  }

  /** A comma, a question or an exclamation ends a phrase, as a breath does - as long as two words at least stand on each
   *  side. */
  breaths(words: TimedWord[], whole = false): Phrase[] {
    if (whole && this.rows(words.map((w) => shown(w.text))).length <= MOST) return [words]
    const phrases: Phrase[] = []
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

  /** A row's words with where each starts across the box, the row centered, `grown` times their usual size; a single
   *  word wider than the box shrinks, and so does a row of a list. */
  center(row: string[], grown = 1): [string, number, number][] {
    const lengths = row.map((w) => measure(w, this.face, this.fontSize))
    const space = measure(' ', this.face, this.fontSize)
    const total = lengths.reduce((a, b) => a + b, 0) + space * (row.length - 1)
    const share = row.length === 1 || grown !== 1 ? Math.min(grown, this.width / Math.max(total, 1)) : 1
    let x = (this.width - total * share) / 2
    return row.map((word, i) => { const at = x; x += (lengths[i] + space) * share; return [word, at, share] })
  }
}
