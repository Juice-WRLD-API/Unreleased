import { RefObject, useEffect } from 'react'

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled):not([type=hidden]), select:not(:disabled), textarea:not(:disabled), [contenteditable=true], [tabindex]:not([tabindex="-1"])'

/** The open dialogs, innermost last. */
const open: RefObject<HTMLElement>[] = []

/** The dialog inside an overlay is its last child; the scrim, if it has a layer of its own, comes first. */
function panelOf(root: HTMLElement | null): HTMLElement | null {
  const el = root?.lastElementChild
  return el instanceof HTMLElement ? el : null
}

function onTab(e: KeyboardEvent): void {
  if (e.key !== 'Tab' || e.defaultPrevented || e.ctrlKey || e.altKey) return
  const panel = panelOf(open[open.length - 1]?.current ?? null)
  if (!panel) return
  const at = document.activeElement
  // Focus somewhere else is in a menu this dialog opened, which sits outside it.
  if (at && at !== document.body && !panel.contains(at)) return
  const stops = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0)
  if (!stops.length) { e.preventDefault(); return }
  const first = stops[0]
  const last = stops[stops.length - 1]
  const outside = !at || at === document.body || at === panel
  if (e.shiftKey ? outside || at === first : at === last || at === document.body) {
    e.preventDefault()
    ;(e.shiftKey ? last : first).focus()
  }
}

let ids = 0

/** Says what the panel is, unless it already does, and names it after its own heading. */
function describe(panel: HTMLElement): void {
  if (panel.hasAttribute('role') || panel.querySelector('[role=dialog], [role=alertdialog]')) return
  panel.setAttribute('role', 'dialog')
  panel.setAttribute('aria-modal', 'true')
  if (panel.hasAttribute('aria-label') || panel.hasAttribute('aria-labelledby')) return
  const title = panel.querySelector('h1, h2, h3')
  if (!title) return
  title.id ||= `dialog-title-${++ids}`
  panel.setAttribute('aria-labelledby', title.id)
}

/**
 * Keyboard focus for a dialog that covers the page: it moves in on opening
 * (unless a field in there took it already), Tab goes round inside, and closing
 * gives it back to whatever had it. `ref` is the overlay's full-window root.
 */
export function useDialogFocus(ref: RefObject<HTMLElement>, enabled = true): void {
  useEffect(() => {
    const panel = panelOf(ref.current)
    if (!enabled || !panel) return
    describe(panel)
    // A field with autoFocus took it before this ran, so what had it then is
    // no longer known; `before` is only used when it lies outside the dialog.
    const before = panel.contains(document.activeElement) ? lastOutside : document.activeElement
    if (!panel.contains(document.activeElement)) {
      if (!panel.hasAttribute('tabindex')) panel.tabIndex = -1
      panel.focus({ preventScroll: true })
    }
    open.push(ref)
    if (open.length === 1) window.addEventListener('keydown', onTab)
    return () => {
      open.splice(open.indexOf(ref), 1)
      if (!open.length) window.removeEventListener('keydown', onTab)
      const at = document.activeElement
      if (at && at !== document.body && !panel.contains(at)) return
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true })
    }
    // Opening and closing only; the dialog's own re-renders are neither.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled])
}

/** What had focus before the newest element that took it. */
let lastOutside: Element | null = null
document.addEventListener('focusin', (e) => { if (e.relatedTarget instanceof Element) lastOutside = e.relatedTarget })
