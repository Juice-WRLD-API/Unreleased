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

/** Calls `open` (which switches to WRLD) and slides WRLD up from the bar, or
 *  just opens it when there's no bar on screen or the user asked for reduced
 *  motion. `from` is the view being left, kept under the sheet. */
export function expandToWrld(open: () => void, from: ViewType): void {
  const bar = document.querySelector<HTMLElement>('[data-wrld-expand="bar"]')
  if (!bar || bar.offsetHeight === 0 || from === 'wrld' || current
    || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    open()
    return
  }
  setCurrent({ under: from, barTop: bar.getBoundingClientRect().top, started: false })
  open()
}

/** Called by setActiveView just before it switches to WRLD from `from`:
 *  keeps that page under WRLD for the cross-fade. Does nothing while the
 *  player bar's slide is already set up, or with reduced motion. */
export function fadeIntoWrld(from: ViewType): void {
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
