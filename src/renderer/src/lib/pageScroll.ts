// How far down each page was when it was left, and putting it back there when
// the listener comes back to it (lib/navHistory). A page mounts anew every
// time, and its list may still be loading or load in pages, so this keeps
// trying until the page is long enough, or until the listener does something.
import { placeKey, type Place } from './navHistory'

const TRY_MS = 6000
/** Once there, how long to hold it: a list that finishes loading can jump to its top. */
const HOLD_MS = 500
/** A page this long too short is one that loads more at its end. */
const SHORT_MS = 350
const KEEP = 100

const tops = new Map<string, number>()

/** The page's own scroller: the largest one, without looking into small boxes or other scrollers. */
function scrollerOf(view: string): HTMLElement | null {
  const page = document.querySelector(`main [data-view="${CSS.escape(view)}"]`)
  if (!page) return null
  const tall = window.innerHeight * 0.35
  let best: HTMLElement | null = null
  let boxes = [...page.children]
  for (let depth = 0; boxes.length && depth < 12; depth++) {
    const inside: Element[] = []
    for (const el of boxes) {
      if (!(el instanceof HTMLElement)) continue
      if (el.clientHeight < tall) {
        if (el.clientHeight === 0 && getComputedStyle(el).display === 'contents') inside.push(...el.children)
        continue
      }
      if (el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY)) {
        if (!best || el.clientWidth * el.clientHeight > best.clientWidth * best.clientHeight) best = el
      } else inside.push(...el.children)
    }
    boxes = inside
  }
  return best
}

let trying: { key: string; stop: () => void } | null = null

export function rememberScroll(place: Place): void {
  const key = placeKey(place)
  // Left again before it was put back: what is kept still holds.
  if (trying?.key === key) { trying.stop(); return }
  trying?.stop()
  tops.delete(key)
  const top = scrollerOf(place.view)?.scrollTop ?? 0
  if (top > 0) tops.set(key, top)
  if (tops.size > KEEP) tops.delete(tops.keys().next().value as string)
}

export function putScrollBack(place: Place): void {
  const top = tops.get(placeKey(place))
  if (top) scrollPage(place, top)
}

/** For a page that shows one thing after another in the same scroller, such as
 *  folders: `to` starts at its top, or where it was left when going back to it. */
export function swapScroll(from: Place, to: Place, back: boolean): void {
  if (placeKey(from) === placeKey(to)) return
  rememberScroll(from)
  scrollPage(to, (back && tops.get(placeKey(to))) || 0)
}

function scrollPage(place: Place, top: number): void {
  trying?.stop()
  const key = placeKey(place)
  let frame = 0
  const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const
  const stop = (): void => {
    cancelAnimationFrame(frame)
    inputs.forEach((type) => window.removeEventListener(type, stop, true))
    trying = null
  }
  inputs.forEach((type) => window.addEventListener(type, stop, { capture: true, passive: true }))
  trying = { key, stop }

  const began = performance.now()
  let there = 0
  let room = -1
  let roomSince = 0
  const go = (): void => {
    const now = performance.now()
    if (now - began > TRY_MS) { stop(); return }
    frame = requestAnimationFrame(go)
    const el = scrollerOf(place.view)
    if (!el) return
    const max = el.scrollHeight - el.clientHeight
    if (max !== room) { room = max; roomSince = now }
    if (max >= top - 2) {
      if (Math.abs(el.scrollTop - top) > 2) el.scrollTop = top
      // Placeholders are only as long as the page by chance.
      if (el.querySelector('[role=status][aria-label=Loading]')) return
      there ||= now
      if (now - there > HOLD_MS) stop()
    } else if (now - roomSince > SHORT_MS) el.scrollTop = max
  }
  frame = requestAnimationFrame(go)
}
