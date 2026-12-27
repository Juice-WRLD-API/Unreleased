import { useEffect, useRef, useState } from 'react'
import { pictureIn } from '../lib/letterbox'

// A video's poster frame for a wide card. The frames come padded with black bars
// (lib/letterbox.ts); this cuts the bars off and fills the room beside an upright
// video with its own blurred colors. A frame that is black all over (videos that
// fade in) gives way to `cover`. Drawn once per frame, so nothing is left to blur
// while a grid scrolls.

const SAMPLE_W = 80, SAMPLE_H = 60
const OUT_W = 480, OUT_H = 270

// A row of posters often loads at once. They are drawn one a frame, so a scrolling grid never waits for all of them.
const waiting: (() => void)[] = []
function inTurn(draw: () => void): () => void {
  const next = (): void => { waiting.shift()?.(); if (waiting.length) requestAnimationFrame(next) }
  waiting.push(draw)
  if (waiting.length === 1) requestAnimationFrame(next)
  return () => { const i = waiting.indexOf(draw); if (i > 0) waiting.splice(i, 1) }
}

let sampler: CanvasRenderingContext2D | null = null
function sample(img: HTMLImageElement): ReturnType<typeof pictureIn> {
  if (!sampler) {
    const c = document.createElement('canvas')
    c.width = SAMPLE_W; c.height = SAMPLE_H
    sampler = c.getContext('2d', { willReadFrequently: true })
  }
  if (!sampler) return { x: 0, y: 0, w: 1, h: 1 }
  sampler.drawImage(img, 0, 0, SAMPLE_W, SAMPLE_H)
  return pictureIn(sampler.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data, SAMPLE_W, SAMPLE_H)
}

function paint(canvas: HTMLCanvasElement, img: HTMLImageElement, p: NonNullable<ReturnType<typeof pictureIn>>): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  canvas.width = OUT_W; canvas.height = OUT_H
  const x = p.x * img.naturalWidth, y = p.y * img.naturalHeight
  const w = p.w * img.naturalWidth, h = p.h * img.naturalHeight
  // Fills the card, cut a little above the middle: that's where faces are.
  const cover = (): void => {
    const s = Math.max(OUT_W / w, OUT_H / h)
    const cw = OUT_W / s, ch = OUT_H / s
    ctx.drawImage(img, x + (w - cw) / 2, y + (h - ch) * 0.38, cw, ch, 0, 0, OUT_W, OUT_H)
  }
  if (w / h > 1.15) { cover(); return }
  // Overdrawn, so the blur has no soft edge of its own inside the card.
  ctx.save()
  ctx.filter = 'blur(22px) saturate(1.25) brightness(0.62)'
  ctx.translate(OUT_W / 2, OUT_H / 2); ctx.scale(1.25, 1.25); ctx.translate(-OUT_W / 2, -OUT_H / 2)
  cover()
  ctx.restore()
  // The video itself stays a good deal larger than fitting it whole would make it.
  const s = Math.max(OUT_H / h, Math.min((OUT_W * 0.46) / w, (OUT_H * 1.45) / h))
  const ch = OUT_H / s
  const dw = w * s
  ctx.shadowColor = 'rgba(0, 0, 0, 0.5)'
  ctx.shadowBlur = 24
  ctx.drawImage(img, x, y + (h - ch) * 0.38, w, ch, (OUT_W - dw) / 2, 0, dw, OUT_H)
}

export default function VideoPoster({ src, cover, className = '' }: {
  src: string
  /** Shown when the video has no frame to show. */
  cover?: string
  /** Position, size and any hover motion; the picture fills it. */
  className?: string
}): JSX.Element | null {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<'loading' | 'drawn' | 'plain' | 'none'>('loading')
  useEffect(() => { setState('loading') }, [src])

  const drop = useRef<() => void>()
  useEffect(() => () => drop.current?.(), [])

  const onLoad = (img: HTMLImageElement): void => {
    // Decoded away from the page's thread first; drawing an undecoded image would do it here.
    const queue = (): void => { drop.current?.(); drop.current = inTurn(() => { if (img.isConnected) draw(img) }) }
    img.decode().then(queue, queue)
  }
  const draw = (img: HTMLImageElement): void => {
    try {
      const picture = sample(img)
      if (!picture) { setState('none'); return }
      if (canvasRef.current) paint(canvasRef.current, img, picture)
      setState('drawn')
    } catch {
      // Not readable (a server without CORS headers): show it as it is.
      setState('plain')
    }
  }

  if (state === 'none') {
    return cover
      ? <img src={cover} alt="" className={`${className} object-cover brightness-[0.55] saturate-[0.85]`} onError={(e) => { e.currentTarget.style.display = 'none' }} />
      : null
  }
  return (
    <>
      <img
        key={src}
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        crossOrigin="anonymous"
        onLoad={(e) => onLoad(e.currentTarget)}
        onError={() => setState('none')}
        className={`${className} object-cover ${state === 'plain' ? '' : 'opacity-0'}`}
      />
      <canvas
        ref={canvasRef}
        aria-hidden
        className={`${className} object-cover transition-opacity duration-300 motion-reduce:transition-none ${state === 'drawn' ? 'opacity-100' : 'opacity-0'}`}
      />
    </>
  )
}
