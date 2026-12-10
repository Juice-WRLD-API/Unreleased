// Hover that keeps working on an iPad with a trackpad or mouse. Safari there can stop sending pointer events for that
// pointer while it still sends mouse events (WebKit bug 236390, seen after the Dock or a multi-finger gesture), so a
// hover built on pointermove alone went dead: WRLD's queue cards stopped leaning toward the cursor. Each listens to
// both, and a mousemove counts only when no pointermove came just before it (one move is then handled once). The
// mousemove a browser sends after a finger tap is no hover, and is left out.

const PAIRED_MS = 100
const AFTER_TOUCH_MS = 800

/** Calls `fn` for each move of the pointer over `target`. Returns the remover. */
export function onHoverMove(target: EventTarget, fn: (event: MouseEvent) => void, options?: AddEventListenerOptions): () => void {
  let pointerAt = -Infinity
  let touchAt = -Infinity
  const onPointer = (event: Event): void => {
    pointerAt = event.timeStamp
    fn(event as MouseEvent)
  }
  const onMouse = (event: Event): void => {
    if (event.timeStamp - pointerAt < PAIRED_MS || event.timeStamp - touchAt < AFTER_TOUCH_MS) return
    fn(event as MouseEvent)
  }
  const onTouch = (event: Event): void => { touchAt = event.timeStamp }
  const passive = { passive: true, capture: typeof options === 'object' && !!options.capture }
  target.addEventListener('pointermove', onPointer, options)
  target.addEventListener('mousemove', onMouse, options)
  target.addEventListener('touchstart', onTouch, passive)
  target.addEventListener('touchend', onTouch, passive)
  return () => {
    target.removeEventListener('pointermove', onPointer, options)
    target.removeEventListener('mousemove', onMouse, options)
    target.removeEventListener('touchstart', onTouch, passive)
    target.removeEventListener('touchend', onTouch, passive)
  }
}

/** Calls `fn` when the pointer leaves `target` (or enters it, with `'enter'`). It may run twice for one crossing, so
 *  `fn` must not mind. */
export function onHoverEdge(target: EventTarget, edge: 'enter' | 'leave', fn: () => void): void {
  target.addEventListener(edge === 'enter' ? 'pointerenter' : 'pointerleave', fn)
  target.addEventListener(edge === 'enter' ? 'mouseenter' : 'mouseleave', fn)
}
