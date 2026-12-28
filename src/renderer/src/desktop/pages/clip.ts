// A lyric clip, drawn a frame at a time in a hidden window: the main process steps it on and takes a picture of each
// frame (electron/lyricClip.js). It's WRLD's own background and JWA Lyrics, in a page whose time stands still between
// frames (clip/clock.ts), hearing a sound worked out ahead (clip/sound.ts).
import './base.css'
import '../lyrics/lyrics.css'
import './clip.css'
import { ClipClock, painted } from '../clip/clock'
import { hear, type Heard } from '../clip/sound'
import type { ClipJob } from '../clip/job'
import { Backdrops } from '../lyrics/backdrops'
import { epochNow, type StageSong } from '../lyrics/scene'
import { WordBlock } from '../lyrics/wordblock'
import { Visualizer } from '../../lib/viz'
import { onLyricBackdrop, onLyricPace, onStageCue, sceneGlow, setCueTarget } from '../../lib/wrldCues'
import logo from '../../assets/logo.png'

interface ClipBridge { job: () => Promise<ClipJob | null>; progress: (share: number) => void }
const bridge = (window as unknown as { clipPage: ClipBridge }).clipPage

/** The lyrics' size: their box is 440 wide at 1. */
const SCALE = 2.4
/** How much of the run-up is drawn, in seconds, for the scene to be under way as the clip starts; the rest is only heard. */
const DRAWN = 2
/** The rehearsal's frames are this far apart, in ms: it's only there to have every picture painted before it counts. */
const COARSE = 1000 / 30

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, name: string, parent: HTMLElement): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag)
  e.className = name
  parent.appendChild(e)
  return e
}

let job: ClipJob
let clock: ClipClock
let heard: Heard
let viz: Visualizer | null = null
let block: WordBlock
let song: StageSong
let mark: HTMLElement
/** The clip's frames so far. */
let drawn = 0
/** The mark's color for a frame and the next two (electron/lyricClip.js reads them). */
const MARKS = ['#f00', '#0f0', '#00f']
/** Where the page's clock was at the start of the sound. */
let zero = 0

/** Where the song is, from the start of the sound. */
const at = (): number => (clock.now - zero) / 1000

/** The cover behind it all, blurred once: as a filter on the page it would be worked out again for every frame. Under a
 *  visualizer it's as dark as WRLD has it, for the scene to show. */
async function paintBack(canvas: HTMLCanvasElement, src: string): Promise<void> {
  const img = new Image()
  img.src = src
  await img.decode()
  const { width, height } = job
  canvas.width = width
  canvas.height = height
  const pen = canvas.getContext('2d')!
  pen.filter = `blur(80px) ${job.scene ? 'brightness(0.24) saturate(2.4)' : 'brightness(0.5) saturate(1.6)'}`
  // Well over the edges, or the blur would let the dark in there.
  const size = 1.25 * Math.max(width / img.naturalWidth, height / img.naturalHeight), w = size * img.naturalWidth, h = size * img.naturalHeight
  pen.drawImage(img, (width - w) / 2, (height - h) / 2, w, h)
}

async function setOut(): Promise<void> {
  const root = el('div', '', document.body)
  root.id = 'clip'
  mark = el('div', '', document.body)
  mark.id = 'mark'
  const pictures: Promise<unknown>[] = []
  const picture = (name: string, src: string, parent: HTMLElement): void => {
    const img = el('img', name, parent)
    img.alt = ''
    img.src = src
    pictures.push(img.decode().catch(() => img.remove()))
  }
  if (job.cover) await paintBack(el('canvas', 'back', root), job.cover).catch(() => {})
  el('div', 'wash', root)
  if (job.scene) {
    root.classList.add('scene')
    const host = el('div', 'full', root)
    viz = new Visualizer(el('canvas', 'full', host), el('canvas', 'full', host))
    const { mode, quality, usePalette, palette, accent } = job.scene
    viz.setMode(mode)
    viz.setQuality(quality)
    viz.setUsePalette(usePalette)
    viz.syncAccent(accent)
    viz.setArtworkPalette(palette)
    viz.setPlaying(true)
    const words = { x: (job.width - 440 * SCALE) / 2, y: 430, w: 440 * SCALE, h: 800, strength: 0.4 }
    viz.setLayoutProvider(() => ({ focus: null, protect: [words], intensity: 0.9 }))
    setCueTarget(viz)
    viz.start()
  }
  const drops = new Backdrops(el('div', 'drops', root))
  onLyricBackdrop((kind, seconds, color) => drops.show(kind, seconds, color))
  onLyricPace((rate, seconds) => drops.pace(rate, seconds))
  block = new WordBlock(el('div', 'words lyric-stage', root))
  if (job.info) {
    const row = el('div', 'song', root)
    if (job.cover) picture('art', job.cover, row)
    const names = el('div', 'names', row)
    el('div', 'title', names).textContent = job.title
    el('div', 'artist', names).textContent = job.artist
    picture('logo', logo, row)
  }
  await Promise.all(pictures)
}

async function step(ms: number): Promise<void> {
  const frame = viz && heard.frame(at() + ms / 1000)
  if (frame) viz!.feedAudio(frame)
  await clock.step(ms)
}

/** Up to the start of the clip: the song heard from well before it, as WRLD would have by then. */
async function runUp(): Promise<void> {
  zero = clock.now
  block.hearAfresh()
  block.show(song, {
    clock: { running: true, seconds: job.from - job.lead, at: epochNow(), rate: 1 }, isSeen: true, colors: job.colors, face: job.face, scale: SCALE,
    meter: () => heard.meter(at()), cue: onStageCue, glow: sceneGlow(), room: 'open', lens: job.lens, effects: job.effects,
  })
  await clock.skim(Math.max(job.lead - DRAWN, 0) * 1000)
  while (at() < job.lead - 0.001) await step(Math.min(COARSE, (job.lead - at()) * 1000))
}

/** Sets the clip out and goes through it once, for every picture in it to be painted, then stands at its start. */
async function ready(): Promise<number> {
  const found = await bridge.job()
  if (!found) throw new Error('No clip to draw')
  job = found
  heard = await hear(job.sound, job.scene ? job.fps : 0)
  clock = new ClipClock()
  // No title or artist for the block: the clip starts on its first word, and says what it is underneath.
  song = { id: 'clip', title: '', artist: '', lyrics: { isSynced: true, lines: job.lines } }
  await setOut()
  await runUp()
  const long = job.to - job.from
  while (at() < job.lead + long) {
    await step(COARSE)
    bridge.progress(Math.min((at() - job.lead) / long, 1))
  }
  await runUp()
  await painted()
  return Math.round(long * job.fps)
}

/** The next frame: which of the marks it wears. */
async function next(): Promise<number> {
  const color = drawn++ % MARKS.length
  mark.style.backgroundColor = MARKS[color]
  await step(1000 / job.fps)
  return color
}

Object.assign(window, { lyricClip: { ready, next } })
