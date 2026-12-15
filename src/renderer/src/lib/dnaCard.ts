// The Listening DNA share card: a 1080x1350 PNG drawn on a canvas (no cover
// images, so nothing can taint it). Made only when the person presses Save,
// Copy or Share on the DNA page, or runs `dna card` in the terminal.

import { ERA_PALETTES } from './eraPalettes'
import { eraSwatch } from './statisticsShared'
import { dnaPeriodLabel, type ListeningDna } from './listeningDna'
import { formatListeningTime } from './listeningStats'
import { shareOrigin } from './platform'

export const DNA_CARD_WIDTH = 1080
export const DNA_CARD_HEIGHT = 1350

const FONT = '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif'

/** An era's color: the first color of its artwork's palette, when some song
 *  of that era in the profile carries the era image, else the era swatch. */
export function dnaEraColor(era: string, dna: Pick<ListeningDna, 'top'>, images?: Map<string, string | null>): string {
  const image = images?.get(era) ?? dna.top.find((t) => t.song.era?.name === era)?.song.image_url ?? null
  const pal = image ? ERA_PALETTES[image] : undefined
  if (pal?.[0]) return `rgb(${pal[0].r}, ${pal[0].g}, ${pal[0].b})`
  return eraSwatch(era)
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, h / 2, w / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

function fitText(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text
  let t = text
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1)
  return `${t.trimEnd()}…`
}

export function drawDnaCard(canvas: HTMLCanvasElement, dna: ListeningDna, opts: { name?: string | null; eraImages?: Map<string, string | null> } = {}): void {
  canvas.width = DNA_CARD_WIDTH
  canvas.height = DNA_CARD_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available')
  const W = DNA_CARD_WIDTH
  const H = DNA_CARD_HEIGHT
  const pad = 84
  const topEra = dna.eras[0]
  const accent = topEra ? dnaEraColor(topEra.key, dna, opts.eraImages) : '#8b5cf6'

  // Background: near-black with the top era's color glowing from the corner.
  ctx.fillStyle = '#0c0c10'
  ctx.fillRect(0, 0, W, H)
  const glow = ctx.createRadialGradient(W * 0.85, H * 0.08, 40, W * 0.85, H * 0.08, W * 1.1)
  glow.addColorStop(0, accent)
  glow.addColorStop(1, 'rgba(12,12,16,0)')
  ctx.globalAlpha = 0.45
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)
  ctx.globalAlpha = 1

  let y = pad + 20
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = 'rgba(255,255,255,0.6)'
  ctx.font = `600 30px ${FONT}`
  ctx.fillText('LISTENING DNA', pad, y)
  ctx.textAlign = 'right'
  ctx.fillText(dnaPeriodLabel(dna.period).toUpperCase(), W - pad, y)
  ctx.textAlign = 'left'

  y += 120
  ctx.fillStyle = '#ffffff'
  ctx.font = `800 104px ${FONT}`
  ctx.fillText(fitText(ctx, topEra ? topEra.label : 'Just getting started', W - pad * 2), pad, y)
  y += 58
  ctx.fillStyle = 'rgba(255,255,255,0.72)'
  ctx.font = `500 36px ${FONT}`
  const who = opts.name ? `${opts.name}'s ` : 'Your '
  ctx.fillText(topEra ? `${who}top era · ${Math.round(topEra.share * 100)}% of plays` : `${who}DNA fills in as you listen`, pad, y)

  // The fingerprint: one strip, each era as wide as its share.
  y += 56
  const stripW = W - pad * 2
  const stripH = 64
  ctx.save()
  roundRect(ctx, pad, y, stripW, stripH, 20)
  ctx.clip()
  ctx.fillStyle = 'rgba(255,255,255,0.08)'
  ctx.fillRect(pad, y, stripW, stripH)
  let x = pad
  for (const era of dna.eras) {
    const w = era.share * stripW
    if (w < 1) continue
    ctx.fillStyle = dnaEraColor(era.key, dna, opts.eraImages)
    ctx.fillRect(x, y, w + 0.5, stripH)
    x += w
  }
  ctx.restore()
  y += stripH + 46
  ctx.font = `500 28px ${FONT}`
  x = pad
  for (const era of dna.eras.slice(0, 5)) {
    const label = `${era.label} ${Math.round(era.share * 100)}%`
    const w = ctx.measureText(label).width + 40
    if (x + w > W - pad) break
    ctx.fillStyle = dnaEraColor(era.key, dna, opts.eraImages)
    ctx.beginPath()
    ctx.arc(x + 9, y - 9, 9, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.8)'
    ctx.fillText(label, x + 26, y)
    x += w + 10
  }

  // Depth: four columns.
  y += 70
  const colW = (W - pad * 2) / 4
  dna.depth.forEach((d, i) => {
    const cx = pad + i * colW
    ctx.fillStyle = '#ffffff'
    ctx.font = `700 54px ${FONT}`
    ctx.fillText(`${Math.round(d.share * 100)}%`, cx, y)
    ctx.fillStyle = 'rgba(255,255,255,0.6)'
    ctx.font = `500 28px ${FONT}`
    ctx.fillText(d.label, cx, y + 42)
  })

  // Tags.
  y += 110
  ctx.font = `600 30px ${FONT}`
  x = pad
  let rowY = y
  for (const tag of dna.tags.slice(0, 5)) {
    const w = ctx.measureText(tag.label).width + 48
    if (x + w > W - pad) { x = pad; rowY += 70 }
    if (rowY > y + 70) break
    roundRect(ctx, x, rowY - 40, w, 58, 29)
    ctx.fillStyle = 'rgba(255,255,255,0.12)'
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.fillText(tag.label, x + 24, rowY)
    x += w + 14
  }
  y = (dna.tags.length ? rowY : y - 40) + 90

  // Top 5.
  ctx.fillStyle = 'rgba(255,255,255,0.6)'
  ctx.font = `600 28px ${FONT}`
  ctx.fillText('TOP SONGS', pad, y)
  y += 24
  for (const [i, t] of dna.top.slice(0, 5).entries()) {
    y += 64
    ctx.fillStyle = accent
    ctx.font = `800 44px ${FONT}`
    ctx.fillText(String(i + 1), pad, y)
    ctx.fillStyle = '#ffffff'
    ctx.font = `600 40px ${FONT}`
    const playsText = `${t.plays.toLocaleString()}`
    ctx.save()
    ctx.font = `500 32px ${FONT}`
    const pw = ctx.measureText(playsText).width
    ctx.restore()
    ctx.fillText(fitText(ctx, t.song.name, W - pad * 2 - 70 - pw - 30), pad + 70, y)
    ctx.fillStyle = 'rgba(255,255,255,0.55)'
    ctx.font = `500 32px ${FONT}`
    ctx.textAlign = 'right'
    ctx.fillText(playsText, W - pad, y)
    ctx.textAlign = 'left'
  }

  // Footer.
  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  ctx.font = `500 28px ${FONT}`
  ctx.fillText(`${dna.plays.toLocaleString()} plays · ${dna.songs.toLocaleString()} songs · ${formatListeningTime(dna.seconds)}`, pad, H - pad)
  ctx.textAlign = 'right'
  ctx.fillText(shareOrigin().replace(/^https?:\/\//, ''), W - pad, H - pad)
  ctx.textAlign = 'left'
}

export function dnaCardBlob(dna: ListeningDna, opts: { name?: string | null; eraImages?: Map<string, string | null> } = {}): Promise<Blob> {
  const canvas = document.createElement('canvas')
  drawDnaCard(canvas, dna, opts)
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not make the image'))), 'image/png'))
}

export function dnaCardFileName(dna: ListeningDna): string {
  return `listening-dna-${dnaPeriodLabel(dna.period).toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`
}
