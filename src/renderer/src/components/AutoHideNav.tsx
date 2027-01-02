import React, { useEffect, useRef, useState } from 'react'
import { useStore, type SidebarPosition } from '../store/useStore'

/** Fired on window when the top nav pill's published --nav-pill-* edges change. */
export const NAV_PILL_EVENT = 'nav-pill-change'

const HIDE_DELAY_MS = 300
const SLIDE_MS = 200

const EDGE: Record<SidebarPosition, { box: string; hidden: string; zone: string }> = {
  left: { box: 'top-0 bottom-0 left-0', hidden: 'translateX(-100%)', zone: 'top-0 bottom-0 left-0' },
  right: { box: 'top-0 bottom-0 right-0', hidden: 'translateX(100%)', zone: 'top-0 bottom-0 right-0' },
  top: { box: 'top-0 inset-x-0', hidden: 'translateY(-100%)', zone: 'top-0 inset-x-0' },
  bottom: { box: 'bottom-0 inset-x-0', hidden: 'translateY(100%)', zone: 'bottom-0 inset-x-0' },
}

// Floating pill variant: the wrapper spans the edge, padded, and centres the
// pill along it. The wrapper itself ignores the pointer so only the pill is hit.
const PILL_BOX: Record<SidebarPosition, string> = {
  left: 'top-0 bottom-0 left-0 items-center',
  right: 'top-0 bottom-0 right-0 items-center',
  top: 'top-0 inset-x-0 justify-center items-start',
  bottom: 'bottom-0 inset-x-0 justify-center items-end',
}

/**
 * Desktop overlay for the nav menu. With `autoHide` it behaves like Windows'
 * auto-hide taskbar: the menu floats over the page, off-screen, and slides in
 * when the pointer touches the edge it lives on, then slides back out shortly
 * after the pointer leaves. With `pill` the menu floats as a rounded bar inset
 * from the edge; without `autoHide` it simply stays visible over the page.
 */
export default function AutoHideNav({ position, autoHide = true, pill = false, children }: {
  position: SidebarPosition
  autoHide?: boolean
  pill?: boolean
  children: React.ReactNode
}): JSX.Element {
  const hotZonePx = useStore((s) => s.autoHideNavZone)
  // The floating nav sits at z-40, above WRLD's fullscreen portal (z-30) -
  // step out of the way entirely while that immersive view is up.
  const wrldFullscreen = useStore((s) => s.wrldFullscreen)
  const [hovered, setHovered] = useState(false)
  const open = !autoHide || hovered
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const edge = EDGE[position]
  const vertical = position === 'left' || position === 'right'

  const clear = (): void => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
  }
  const show = (): void => { clear(); setHovered(true) }
  // Rearranging nav items is an HTML5 drag, which fires pointerleave (and no
  // more pointer events) the moment it starts - stay open until it ends.
  const dragging = useRef(false)
  const hideSoon = (): void => {
    clear()
    if (dragging.current) return
    timer.current = setTimeout(() => setHovered(false), HIDE_DELAY_MS)
  }
  const wrapRef = useRef<HTMLDivElement>(null)
  useEffect(() => clear, [])
  useEffect(() => {
    if (!autoHide) return
    const start = (e: DragEvent): void => {
      if (e.target instanceof Node && wrapRef.current?.contains(e.target)) { dragging.current = true; show() }
    }
    const end = (): void => { if (dragging.current) { dragging.current = false; hideSoon() } }
    document.addEventListener('dragstart', start)
    document.addEventListener('dragend', end)
    document.addEventListener('drop', end)
    return () => {
      document.removeEventListener('dragstart', start)
      document.removeEventListener('dragend', end)
      document.removeEventListener('drop', end)
    }
  }, [autoHide])
  // Pointer jumping to another monitor can skip the element's own leave event,
  // so also close when it leaves the page or the window loses focus.
  useEffect(() => {
    if (!autoHide || !hovered) return
    const hide = (): void => hideSoon()
    document.documentElement.addEventListener('mouseleave', hide)
    window.addEventListener('blur', hide)
    return () => {
      document.documentElement.removeEventListener('mouseleave', hide)
      window.removeEventListener('blur', hide)
    }
  }, [autoHide, hovered])

  // A top pill floats over the page, so publish where it reaches (bottom and
  // left/right edges) - page overlays pinned to the top (WRLD's visualizer
  // toolbar) drop below it only when they'd actually run into it.
  useEffect(() => {
    const pillEl = wrapRef.current?.firstElementChild
    if (!pill || position !== 'top' || !pillEl) return
    const root = document.documentElement
    const update = (): void => {
      const r = pillEl.getBoundingClientRect()
      root.style.setProperty('--nav-pill-top', `${Math.ceil(r.bottom)}px`)
      root.style.setProperty('--nav-pill-left', `${Math.floor(r.left)}px`)
      root.style.setProperty('--nav-pill-right', `${Math.ceil(r.right)}px`)
      window.dispatchEvent(new Event(NAV_PILL_EVENT))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(pillEl)
    // Centred, so a window resize moves it without resizing it.
    window.addEventListener('resize', update)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', update)
      for (const v of ['--nav-pill-top', '--nav-pill-left', '--nav-pill-right']) root.style.removeProperty(v)
      window.dispatchEvent(new Event(NAV_PILL_EVENT))
    }
  }, [pill, position, wrldFullscreen])

  // A bottom pill floats above the player bar, over the end of every page.
  // Publish its height so scrollers and bottom notices clear it too
  // (--bottom-dock, index.css).
  useEffect(() => {
    const wrap = wrapRef.current
    if (!pill || position !== 'bottom' || !wrap) return
    const root = document.documentElement
    const update = (): void => {
      // The pill is gone on some pages (the terminal) and hidden below md:
      // both read as 0. It comes back as a new element, so look it up here and
      // watch the wrapper, which stays.
      const h = (wrap.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0
      if (h) root.style.setProperty('--nav-pill-h', `${h}px`)
      else root.style.removeProperty('--nav-pill-h')
      root.toggleAttribute('data-bottom-pill', h > 0)
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(wrap)
    return () => {
      ro.disconnect()
      root.style.removeProperty('--nav-pill-h')
      root.removeAttribute('data-bottom-pill')
    }
  }, [pill, position, wrldFullscreen])

  // A side pill floats over the page's left or right edge. Publish how far in
  // it reaches (--nav-side-left / --nav-side-right) so a view with a sidebar
  // pinned to that edge (Admin) can step clear of it.
  useEffect(() => {
    const pillEl = wrapRef.current?.firstElementChild
    if (!pill || autoHide || (position !== 'left' && position !== 'right') || !pillEl) return
    const root = document.documentElement
    const prop = position === 'left' ? '--nav-side-left' : '--nav-side-right'
    const update = (): void => {
      const r = pillEl.getBoundingClientRect()
      // Hidden below md (display: none) reads as a zero rect.
      const reach = r.width === 0 ? 0 : position === 'left' ? Math.ceil(r.right) : Math.ceil(window.innerWidth - r.left)
      root.style.setProperty(prop, `${reach}px`)
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(pillEl)
    window.addEventListener('resize', update)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', update)
      root.style.removeProperty(prop)
    }
  }, [pill, autoHide, position, wrldFullscreen])

  if (wrldFullscreen) return <></>
  return (
    <>
      {autoHide && (
        <div
          aria-hidden
          onPointerEnter={show}
          // Reached the edge but moved away without touching the menu: close.
          onPointerLeave={(e) => { if (!(e.relatedTarget instanceof Node && wrapRef.current?.contains(e.relatedTarget))) hideSoon() }}
          className={`fixed z-40 hidden md:block ${edge.zone}`}
          style={vertical ? { width: hotZonePx } : { height: hotZonePx }}
        />
      )}
      <div
        ref={wrapRef}
        onPointerEnter={autoHide ? show : undefined}
        onPointerLeave={autoHide ? hideSoon : undefined}
        // Keep it open while a control inside has keyboard focus.
        onFocus={autoHide ? show : undefined}
        onBlur={autoHide ? (e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hideSoon() } : undefined}
        className={`fixed z-40 hidden md:flex ${
          pill
            ? `${PILL_BOX[position]} p-3 pointer-events-none`
            : `${edge.box} ${open ? 'shadow-2xl' : 'pointer-events-none'}`
        }`}
        style={autoHide ? {
          transform: open ? 'none' : edge.hidden,
          visibility: open ? 'visible' : 'hidden',
          transition: `transform ${SLIDE_MS}ms ease-out, visibility 0s linear ${open ? '0s' : `${SLIDE_MS}ms`}`,
        // A bottom pill sits above the floating player bar instead of over
        // its controls (--player-dock: Player.tsx).
        } : pill && position === 'bottom' ? { bottom: 'max(0px, calc(var(--player-dock, 0px) - 8px))' } : undefined}
      >
        {children}
      </div>
    </>
  )
}
