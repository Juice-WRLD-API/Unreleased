import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { smallCoverUrl } from '../lib/juicewrldApi'
import { FallbackImg } from './ProgressiveCover'

// Small motion pieces for the player controls. Each one animates on a change
// of its key, never on mount, and compares against the previous key itself -
// so StrictMode's dev-only effect re-run (same key) doesn't fire it either.

const ENTER_EASE = 'cubic-bezier(0.33, 0, 0.15, 1)'
const reducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Play <-> pause (or any icon pair): the new icon scales up into place with a
 *  slight overshoot instead of a hard cut. */
export function SwapIcon({ swapKey, children }: { swapKey: string | boolean; children: ReactNode }): JSX.Element {
  const ref = useRef<HTMLSpanElement>(null)
  const prev = useRef(swapKey)
  useLayoutEffect(() => {
    if (prev.current === swapKey) return
    prev.current = swapKey
    if (reducedMotion()) return
    ref.current?.animate(
      [{ opacity: 0, transform: 'scale(0.55)' }, { opacity: 1, transform: 'scale(1)' }],
      { duration: 260, easing: 'cubic-bezier(0.3, 1.25, 0.5, 1)' },
    )
  }, [swapKey])
  return <span ref={ref} className="inline-flex">{children}</span>
}

/** Title/artist block that slides in when the track changes: from the right
 *  for the next song in the queue, from the left for the previous one, and a
 *  small rise when it's neither (a song started from a list). `order` is the
 *  queue position the direction is read from. */
export function TrackSwap({ swapKey, order, className, children }: {
  swapKey: string
  order?: number
  className?: string
  children: ReactNode
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const prev = useRef({ swapKey, order })
  useLayoutEffect(() => {
    const p = prev.current
    prev.current = { swapKey, order }
    if (p.swapKey === swapKey || reducedMotion()) return
    const step = order != null && p.order != null ? order - p.order : 0
    ref.current?.animate(
      [
        { opacity: 0, transform: step === 1 || step === -1 ? `translateX(${step * 16}px)` : 'translateY(6px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 380, easing: ENTER_EASE },
    )
  }, [swapKey, order])
  return <div ref={ref} className={className}>{children}</div>
}

/** A cover request that hasn't answered by now moves on to the next copy. */
const COVER_STALL_MS = 4000

/** How long the previous song's cover stays up while the new one loads. Past
 *  this it fades out, so a slow cover doesn't leave old art beside the new
 *  title for long. */
const COVER_HOLD_MS = 900

/** Cover art that crossfades between songs: the old cover stays put while the
 *  new one loads, then the new one fades in over it and the old layer is
 *  dropped once that fade ends. Fading the old one out at once left a gray box
 *  on every skip (and a dip mid-crossfade even for cached art). If the new
 *  cover takes longer than COVER_HOLD_MS the old one fades out anyway. At most
 *  two layers. Fills its parent. `src` is the cover as the track holds it:
 *  the small copy is tried first, then the sized one, so one stalled or failed
 *  `small=1` request doesn't leave the box blank (Now Playing loads both, which
 *  is why it showed the art while the bar didn't). onError fires only once
 *  every copy has failed. */
export function CoverFade({ src, alt = '', onError }: { src: string; alt?: string; onError?: () => void }): JSX.Element {
  const [layers, setLayers] = useState([{ src, ready: false }])
  const [holdOver, setHoldOver] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const top = layers[layers.length - 1]
  if (top.src !== src) {
    // Keep the newest cover that has actually shown, so quick skips past
    // covers that never loaded still have something under the incoming one.
    const shown = [...layers].reverse().find((l) => l.ready)
    setLayers(!shown ? [{ src, ready: false }] : shown.src === src ? [shown] : [shown, { src, ready: false }])
  }
  const markReady = (s: string): void => setLayers((ls) => {
    if (!ls.some((x) => x.src === s && !x.ready)) return ls
    const next = ls.map((x) => (x.src === s ? { ...x, ready: true } : x))
    // No transition runs under reduced motion, so nothing would drop the old layer.
    return reducedMotion() && next[next.length - 1].src === s ? next.slice(-1) : next
  })
  const waiting = layers.length > 1 && !top.ready
  useEffect(() => {
    if (!waiting) return
    const t = setTimeout(() => setHoldOver(top.src), COVER_HOLD_MS)
    return () => clearTimeout(t)
  }, [waiting, top.src])
  // Stays set once the new cover lands, so an old one already faded out doesn't come back.
  const dropOld = layers.length > 1 && holdOver === top.src
  // An image that has already loaded fires no load event. When the src flips A -> B -> A
  // before B loads (offline cover vs. API cover as a song starts), React keeps A's <img>
  // by key, so it never became ready and the cover stayed invisible.
  useLayoutEffect(() => {
    const loaded = [...(box.current?.querySelectorAll<HTMLElement>('[data-cover]') ?? [])]
      .filter((el) => { const img = el.querySelector('img'); return !!img && img.complete && img.naturalWidth > 0 })
      .map((el) => el.dataset.cover)
    setLayers((ls) => ls.some((l) => !l.ready && loaded.includes(l.src))
      ? ls.map((x) => (!x.ready && loaded.includes(x.src) ? { ...x, ready: true } : x))
      : ls)
    // Run when the source changes, not again because this effect marked it ready.
  }, [src])
  return (
    <div ref={box} className="relative w-full h-full">
      {layers.map((l, i) => {
        const isTop = i === layers.length - 1
        return (
          // Fades itself (below) - data-no-fade keeps it out of lib/imageFade's
          // load fade. transitionend bubbles up from the <img> to here: the top
          // layer finishing its fade-in drops everything under it; an old layer
          // finishing its fade-out (held too long) drops itself.
          <span
            key={l.src}
            data-cover={l.src}
            data-no-fade
            onTransitionEnd={() => setLayers((ls) => {
              const t = ls[ls.length - 1]
              if (t.src === l.src) return t.ready && ls.length > 1 ? [t] : ls
              return ls.some((x) => x.src === l.src) ? ls.filter((x) => x.src !== l.src) : ls
            })}
          >
            <FallbackImg
              sources={[smallCoverUrl(l.src), l.src]}
              alt={isTop ? alt : ''}
              className="cover-fade absolute inset-0 w-full h-full object-cover"
              style={{ opacity: isTop ? (l.ready ? 1 : 0) : (dropOld ? 0 : 1) }}
              stallMs={COVER_STALL_MS}
              onLoad={() => markReady(l.src)}
              onError={isTop ? onError : undefined}
            />
          </span>
        )
      })}
    </div>
  )
}

/** The like heart: a pop with a ring bursting out of it when the song becomes
 *  liked (from here, a hotkey or a menu - anything that flips it for the same
 *  song), a small dip when it's unliked. Switching songs never animates it. */
export function LikePop({ liked, trackKey, children }: { liked: boolean; trackKey: string; children: ReactNode }): JSX.Element {
  const iconRef = useRef<HTMLSpanElement>(null)
  const ringRef = useRef<HTMLSpanElement>(null)
  const prev = useRef({ liked, trackKey })
  useLayoutEffect(() => {
    const p = prev.current
    prev.current = { liked, trackKey }
    if (p.trackKey !== trackKey || p.liked === liked || reducedMotion()) return
    if (liked) {
      iconRef.current?.animate(
        [
          { transform: 'scale(1)', easing: 'cubic-bezier(0.2, 0, 0.4, 1)' },
          { transform: 'scale(1.4)', offset: 0.3, easing: 'cubic-bezier(0.4, 0, 0.6, 1)' },
          { transform: 'scale(0.9)', offset: 0.65, easing: 'cubic-bezier(0.4, 0, 0.6, 1)' },
          { transform: 'scale(1)' },
        ],
        { duration: 480 },
      )
      ringRef.current?.animate(
        [{ opacity: 0.7, transform: 'scale(0.5)' }, { opacity: 0, transform: 'scale(1.9)' }],
        { duration: 520, easing: ENTER_EASE },
      )
    } else {
      iconRef.current?.animate(
        [{ transform: 'scale(1)' }, { transform: 'scale(0.75)', offset: 0.4 }, { transform: 'scale(1)' }],
        { duration: 260, easing: 'cubic-bezier(0.4, 0, 0.6, 1)' },
      )
    }
  }, [liked, trackKey])
  return (
    <span className="relative inline-flex">
      <span ref={ringRef} aria-hidden className="absolute inset-0 rounded-full border border-current opacity-0 pointer-events-none" />
      <span ref={iconRef} className="inline-flex">{children}</span>
    </span>
  )
}
