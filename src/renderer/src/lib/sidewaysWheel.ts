// The mouse wheel scrolls a sideways strip while it can still move that way;
// at either end it falls through to the page. Each notch moves a target and
// the strip eases toward it frame by frame, so a wheel glides instead of
// jumping 100px at a time. lib/smoothWheel leaves these events alone, since
// they arrive with their default already prevented.

/** Returns the function that takes the listeners off again. */
export function attachSidewaysWheel(strip: HTMLElement): () => void {
  let target = strip.scrollLeft
  let frame = 0
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  const glide = (): void => {
    const diff = target - strip.scrollLeft
    const before = strip.scrollLeft
    if (Math.abs(diff) < 0.5) { strip.scrollLeft = target; frame = 0; return }
    strip.scrollLeft += diff * 0.2
    // The browser may round the last fraction away: stop rather than spin.
    if (strip.scrollLeft === before) { strip.scrollLeft = target; frame = 0; return }
    frame = requestAnimationFrame(glide)
  }
  const onWheel = (e: WheelEvent): void => {
    if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return
    const max = strip.scrollWidth - strip.clientWidth
    if (max <= 0) return
    const from = frame ? target : strip.scrollLeft
    if ((e.deltaY < 0 && from <= 0) || (e.deltaY > 0 && from >= max - 1)) return
    e.preventDefault()
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * strip.clientWidth : e.deltaY
    target = Math.max(0, Math.min(max, from + delta))
    if (reduced.matches) { strip.scrollLeft = target; return }
    if (!frame) frame = requestAnimationFrame(glide)
  }
  // An arrow click or a drag takes over: start the next wheel from there.
  const onScroll = (): void => { if (!frame) target = strip.scrollLeft }
  strip.addEventListener('scroll', onScroll, { passive: true })
  strip.addEventListener('wheel', onWheel, { passive: false })
  return () => {
    cancelAnimationFrame(frame)
    strip.removeEventListener('scroll', onScroll)
    strip.removeEventListener('wheel', onWheel)
  }
}
