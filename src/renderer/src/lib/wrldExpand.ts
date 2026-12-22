import { useLayoutEffect, useSyncExternalStore } from 'react'
import type { ViewType } from '../types'

// Opening WRLD from the desktop player bar: WRLD slides up like a sheet from
// where the bar sat, over the page you were on. From anywhere else (the menu,
// the terminal, a hotkey: every setActiveView('wrld')) it fades and rises in
// over that page instead (fadeIntoWrld). Everything stays live (no
// view-transition snapshots, which flatten the glass nav pill): App keeps the
// previous view mounted under WRLD until the entrance ends, and WRLD animates
// its own page with transform and opacity. When WRLD's page is see-through
// (the WRLD skin, `data-wrld-clear`), the page under it fades out alongside.
// Minimizing it again (collapseWrld: WRLD's down arrow, or Back) is the slide
// in reverse: the view switches at once and App keeps WRLD mounted over the
// page until it has slid down to the bar.

const DURATION_MS = 550
/** The cross-fade from the menu: quicker than the sheet, it covers no distance. */
const FADE_MS = 450
/** How far WRLD rises as it fades in. */
const RISE_PX = 14
const EASING = 'cubic-bezier(0.4, 0, 0.2, 1)'
/** Corner radius of the floating bar the sheet grows out of. */
const BAR_RADIUS = 22
/** Drop the view under WRLD if WRLD hasn't mounted by then. */
const GIVE_UP_MS = 3000

/** barTop: where the player bar sat, for the slide; null for the cross-fade. */
type Expand = { under: ViewType; barTop: number | null; started: boolean }

let current: Expand | null = null
let giveUp: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()

function setCurrent(next: Expand | null): void {
  const ended = current !== null && next === null
  current = next
  // Player holds --player-dock while the slide runs (the page under WRLD keeps
  // its layout). With the bar gone now, release that room.
  if (ended && !document.querySelector('[data-wrld-expand="bar"]')) {
    document.documentElement.style.setProperty('--player-dock', '0px')
  }
  if (giveUp) { clearTimeout(giveUp); giveUp = null }
  if (next) giveUp = setTimeout(() => { if (current === next && !next.started) setCurrent(null) }, GIVE_UP_MS)
  listeners.forEach((l) => l())
}

function subscribe(l: () => void): () => void {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

/** The view to keep on screen under WRLD while the sheet slides up, or null. */
export function useWrldExpandUnder(): ViewType | null {
  return useSyncExternalStore(subscribe, () => current?.under ?? null)
}

/** True while the slide is pending or running, so WRLD skips its usual fade. */
export function isExpandingToWrld(): boolean {
  return current !== null
}

/** The page WRLD was opened from with the player bar: where its down arrow
 *  goes back to. Null when it was opened any other way. */
let openedFrom: ViewType | null = null

function setOpenedFrom(view: ViewType | null): void {
  if (openedFrom === view) return
  openedFrom = view
  listeners.forEach((l) => l())
}

export function wrldOpenedFrom(): ViewType | null {
  return openedFrom
}

export function useWrldOpenedFrom(): ViewType | null {
  return useSyncExternalStore(subscribe, wrldOpenedFrom)
}

/** The page WRLD is sliding down off, or null. */
let collapsing: { to: ViewType } | null = null
let collapseTimer: ReturnType<typeof setTimeout> | null = null

function setCollapsing(next: { to: ViewType } | null): void {
  collapsing = next
  if (collapseTimer) { clearTimeout(collapseTimer); collapseTimer = null }
  // Never leave WRLD over the page if the slide doesn't report its end.
  if (next) collapseTimer = setTimeout(() => setCollapsing(null), DURATION_MS + 500)
  listeners.forEach((l) => l())
}

const getCollapsing = (): { to: ViewType } | null => collapsing

/** True while WRLD slides down: App keeps it mounted over the new page. */
export function useWrldCollapsing(): boolean {
  return useSyncExternalStore(subscribe, getCollapsing) !== null
}

/** The same, for the page coming back, which skips its usual fade. */
export function isCollapsingWrld(): boolean {
  return collapsing !== null
}

/** Calls `leave` (which switches from WRLD to `to`) and slides WRLD down to
 *  the player bar over that page. Just leaves with reduced motion. */
export function collapseWrld(to: ViewType, leave: () => void): void {
  if (collapsing || document.visibilityState === 'hidden'
    || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    leave()
    return
  }
  // Minimized before it finished opening: the close picks up from there.
  if (current) setCurrent(null)
  setCollapsing({ to })
  leave()
}

/** Calls `open` (which switches to WRLD) and slides WRLD up from the bar, or
 *  just opens it when there's no bar on screen or the user asked for reduced
 *  motion. `from` is the view being left, kept under the sheet. */
export function expandToWrld(open: () => void, from: ViewType): void {
  const bar = document.querySelector<HTMLElement>('[data-wrld-expand="bar"]')
  if (from === 'wrld') return
  const shown = !!bar && bar.offsetHeight > 0
  if (shown && !current && !collapsing
    && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    setCurrent({ under: from, barTop: bar.getBoundingClientRect().top, started: false })
  }
  open()
  // After open: setActiveView forgets the last opener. Phones have no bar, and
  // their WRLD (WrldView.mobile) closes its own way.
  if (shown) setOpenedFrom(from)
}

/** Called by setActiveView just before it switches to WRLD from `from`:
 *  keeps that page under WRLD for the cross-fade. Does nothing while the
 *  player bar's slide is already set up, or with reduced motion.
 *  `returning`: WRLD is being come back to (Back/Forward, closing the
 *  terminal), so it keeps the page its down arrow goes to. */
export function fadeIntoWrld(from: ViewType, returning: boolean): void {
  if (!returning) setOpenedFrom(null)
  // Reopened while it was still sliding down: it's still mounted, so there's
  // no entrance to run. Dropping the slide puts it back in place.
  if (collapsing) { setCollapsing(null); return }
  if (from === 'wrld' || current || document.visibilityState === 'hidden'
    || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  // Phones' WRLD (WrldView.mobile) runs no entrance, and they have no player bar.
  if (!document.querySelector<HTMLElement>('[data-wrld-expand="bar"]')?.offsetHeight) return
  setCurrent({ under: from, barTop: null, started: false })
  ghostPlayerBar()
}

/** The player bar is gone the moment WRLD opens (WRLD has its own controls).
 *  For the cross-fade, a copy is left where it was to fade and sink out with
 *  the page (the .exit-ghost copy hooks/useExitGhost uses for menus). Put in
 *  before the next paint, once React has dropped the real bar; skipped if
 *  that hasn't happened by then. */
function ghostPlayerBar(): void {
  const bar = document.querySelector<HTMLElement>('[data-wrld-expand="bar"]')
  const parent = bar?.parentNode
  if (!bar || !parent || bar.offsetHeight === 0) return
  const next = bar.nextSibling
  const ghost = bar.cloneNode(true) as HTMLElement
  ghost.removeAttribute('data-wrld-expand')
  ghost.style.opacity = getComputedStyle(bar).opacity
  requestAnimationFrame(() => {
    if (bar.isConnected || !parent.isConnected) return
    ghost.classList.add('exit-ghost')
    ghost.setAttribute('inert', '')
    ghost.setAttribute('aria-hidden', 'true')
    ghost.setAttribute('data-no-fade', '')
    parent.insertBefore(ghost, next?.parentNode === parent ? next : null)
    const done = (): void => ghost.remove()
    ghost.animate([{ opacity: 0, transform: `translateY(${RISE_PX}px)` }], {
      duration: FADE_MS * 0.6, easing: EASING, fill: 'forwards',
    }).finished.then(done, done)
    // A hidden window doesn't advance animations.
    window.setTimeout(done, 1000)
  })
}

/** The page App keeps under WRLD, as ViewFade wraps it. */
function underPage(view: ViewType): HTMLElement | null {
  const el = document.querySelector(`[data-view="${view}"]`)?.firstElementChild
  return el instanceof HTMLElement ? el : null
}

/** WRLD calls this with its page element: slides it down to the player bar
 *  once collapseWrld has switched to the page under it. */
export function useWrldCollapseOut(ref: React.RefObject<HTMLElement>): void {
  const run = useSyncExternalStore(subscribe, getCollapsing)
  useLayoutEffect(() => {
    const el = ref.current
    if (!run) return
    if (!el) { setCollapsing(null); return }
    // Where it is now, in case it was still on its way up.
    const { transform, opacity } = getComputedStyle(el)
    const box = el.getBoundingClientRect()
    const shifted = transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m42
    el.getAnimations().forEach((a) => a.cancel())
    const under = underPage(run.to)
    under?.getAnimations().forEach((a) => a.cancel())
    // The bar is back in this same commit. Narrow windows have none: WRLD
    // slides all the way out.
    const bar = document.querySelector<HTMLElement>('[data-wrld-expand="bar"]')
    const hasBar = !!bar && bar.offsetHeight > 0
    const offset = hasBar ? Math.max(0, bar.getBoundingClientRect().top - (box.top - shifted)) : box.height
    const late = (share: number): KeyframeAnimationOptions => ({
      duration: DURATION_MS * share, delay: DURATION_MS * (1 - share), easing: EASING,
    })
    const slide = el.animate(
      [
        { transform, borderRadius: '0' },
        { transform: `translateY(${offset}px)`, borderRadius: `${BAR_RADIUS}px ${BAR_RADIUS}px 0 0` },
      ],
      { duration: DURATION_MS, easing: EASING, fill: 'forwards' },
    )
    const others = [
      el.animate([{ opacity }, { opacity: 0 }], { ...late(0.4), fill: 'both' }),
      hasBar && bar.animate(
        [{ opacity: 0, transform: `translateY(${RISE_PX}px)` }, { opacity: 1, transform: 'none' }],
        { ...late(0.5), fill: 'backwards' },
      ),
      // A see-through WRLD would show the page whole from the first frame.
      el.hasAttribute('data-wrld-clear') && under?.animate([{ opacity: 0 }, { opacity: 1 }], { ...late(0.7), fill: 'backwards' }),
    ]
    slide.onfinish = () => { if (collapsing === run) setCollapsing(null) }
    return () => {
      slide.onfinish = null
      slide.cancel()
      others.forEach((a) => { if (a) a.cancel() })
    }
  }, [ref, run])
}

/** WRLD calls this with its page element: on mount, runs the slide or the
 *  cross-fade if one is pending. */
export function useWrldExpandIn(ref: React.RefObject<HTMLElement>): void {
  useLayoutEffect(() => {
    const el = ref.current
    const expand = current
    if (!el || !expand || expand.started) return
    expand.started = true
    let slide: Animation
    let fade: Animation
    if (expand.barTop === null) {
      slide = el.animate(
        [{ transform: `translateY(${RISE_PX}px)` }, { transform: 'none' }],
        { duration: FADE_MS, easing: EASING },
      )
      fade = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: EASING })
    } else {
      const offset = Math.max(0, expand.barTop - el.getBoundingClientRect().top)
      slide = el.animate(
        [
          { transform: `translateY(${offset}px)`, borderRadius: `${BAR_RADIUS}px ${BAR_RADIUS}px 0 0` },
          { transform: 'none', borderRadius: '0' },
        ],
        { duration: DURATION_MS, easing: EASING },
      )
      fade = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DURATION_MS * 0.4, easing: EASING })
    }
    // A see-through WRLD would show the page under it whole: fade that out
    // as WRLD comes in. Held at 0 until the page unmounts with the expand.
    const under = el.hasAttribute('data-wrld-clear') ? underPage(expand.under) : null
    const underFade = under?.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: (expand.barTop === null ? FADE_MS : DURATION_MS) * 0.7, easing: EASING, fill: 'forwards',
    })
    slide.onfinish = () => {
      if (current === expand) setCurrent(null)
      // Gone with the expand, unless held under the terminal (hidden there).
      setTimeout(() => underFade?.cancel(), 0)
    }
    return () => {
      slide.onfinish = null
      slide.cancel()
      fade.cancel()
      underFade?.cancel()
      // StrictMode (dev) unmounts and remounts at once: let the remount run
      // the slide again. A real unmount mid-slide ends the expand.
      expand.started = false
      setTimeout(() => { if (current === expand && !expand.started) setCurrent(null) }, 0)
    }
  }, [ref])
}
