// Press and hold as a right-click. iOS and iPadOS never fire `contextmenu` for
// a held finger, in any browser, so on an iPad (which gets the desktop
// layout) every right-click menu was out of reach. A held finger now sends
// the event itself, at the finger, and each onContextMenu works as it is.
//
// Android and touch screens on Windows fire the event natively and are left
// alone, and so are phone layouts, whose rows have hold gestures of their own
// (components/mobile/useLongPress).
//
// Something with its own idea of a hold takes `data-own-hold`. Fields, links,
// video and selectable text keep iOS's.
import { IS_IOS } from './platform'

// Under the ~500 ms at which iOS lifts a draggable row, which ends the touch.
const HOLD_MS = 420
/** Finger travel, in px, past which a press is a scroll or a drag. */
const SLOP_PX = 10
/** How long after a touch the browser may still send the mouse events it makes up for it. */
const TOUCH_MOUSE_MS = 800

const OWN_HOLD = 'input, textarea, select, video, audio, a[href], [contenteditable="true"], [role="menu"], [data-own-hold]'

interface Point { x: number; y: number }

let lastTouchAt = -Infinity

/** Whether a mouse event now is one the browser made up for a tap, not a real pointer hovering. */
export const touchedLately = (): boolean => performance.now() - lastTouchAt < TOUCH_MOUSE_MS

function isSelectable(el: Element): boolean {
  const style = getComputedStyle(el)
  const value = style.userSelect || style.webkitUserSelect
  return value === 'text' || value === 'all'
}

/** `skip` is asked at each touch: true leaves that one alone. */
export function installTouchMenu(skip?: () => boolean): void {
  let timer: ReturnType<typeof setTimeout> | null = null
  let from: Point | null = null
  // A menu opened under the finger that is still down.
  let opened = false
  // Where it opened. Outlives the touch, which iOS cancels when it lifts a draggable row.
  let heldAt: Point | null = null

  const cancel = (): void => {
    if (timer) { clearTimeout(timer); timer = null }
    from = null
  }
  const farFrom = (a: Point, x: number, y: number): boolean => Math.hypot(x - a.x, y - a.y) > SLOP_PX

  window.addEventListener('touchstart', () => {
    lastTouchAt = performance.now()
    cancel()
    opened = false
    heldAt = null
  }, { capture: true, passive: true })
  window.addEventListener('touchend', () => { lastTouchAt = performance.now() }, { capture: true, passive: true })

  if (!IS_IOS) return
  // Keeps Safari's own image preview from opening over the menu (index.css).
  document.documentElement.classList.add('touch-hold')

  const hold = (target: Element, at: Point): void => {
    timer = null
    from = null
    // A list may have redrawn its rows under the finger.
    const el = target.isConnected ? target : document.elementFromPoint(at.x, at.y)
    if (!el) return
    const event = new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, composed: true, view: window, button: 2, clientX: at.x, clientY: at.y,
    })
    el.dispatchEvent(event)
    // Every handler that opens a menu prevents the browser's. Nothing here has one: the tap stays a tap.
    if (!event.defaultPrevented) return
    opened = true
    heldAt = at
  }

  // Bubbling, so a control that stops touchstart opts out.
  window.addEventListener('touchstart', (e) => {
    const target = e.target
    if (e.touches.length !== 1 || !(target instanceof Element) || skip?.()) return
    if (target.closest(OWN_HOLD) || isSelectable(target)) return
    const at = { x: e.touches[0].clientX, y: e.touches[0].clientY }
    from = at
    timer = setTimeout(() => hold(target, at), HOLD_MS)
  }, { passive: true })
  window.addEventListener('touchmove', (e) => {
    if (from && farFrom(from, e.touches[0].clientX, e.touches[0].clientY)) cancel()
  }, { capture: true, passive: true })
  window.addEventListener('touchend', (e) => {
    cancel()
    // Without this, lifting the finger clicks what's under it and closes the menu.
    if (opened && e.cancelable) e.preventDefault()
    opened = false
  }, { capture: true, passive: false })
  window.addEventListener('touchcancel', () => { cancel(); opened = false }, { capture: true, passive: true })
  // Should iOS ever send its own, one menu is enough.
  window.addEventListener('contextmenu', (e) => { if (e.isTrusted) cancel() }, true)

  // Holding on past the menu lifts a draggable row, as iOS does everywhere:
  // let go and the menu stays, move and it gives way to the drag. A cover or
  // icon that isn't meant to be dragged isn't lifted.
  window.addEventListener('dragstart', (e) => {
    if (heldAt && !(e.target instanceof Element && e.target.closest('[draggable="true"]'))) e.preventDefault()
  }, true)
  window.addEventListener('dragover', (e) => {
    if (!heldAt || !farFrom(heldAt, e.clientX, e.clientY)) return
    heldAt = null
    // Menus close on a press outside them.
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, view: window }))
  }, true)
}
