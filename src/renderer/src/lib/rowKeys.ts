// Walking a song list with the keyboard: down from the list's search box goes
// into the list, the arrows move through it, Enter plays, Ctrl+Space selects
// and the menu key opens the song's menu (the browser does that one). Works on
// anything whose rows or cards carry data-track-drag.
//
// Nothing here runs until a row has the focus, which only the search box (or
// Tab, where rows are tab stops) gives it, so arrows bound as hotkeys keep
// working everywhere else.

const ROW = '[data-track-drag]'

export interface Box { left: number; top: number; width: number; height: number }
export type Way = 'up' | 'down' | 'left' | 'right'

/** Which box is next from `from`: the closest one on the nearest line that way. -1 when there is none. */
export function nextBox(boxes: Box[], from: number, way: Way): number {
  const at = boxes[from]
  if (!at) return -1
  const midX = at.left + at.width / 2
  const midY = at.top + at.height / 2
  let best = -1
  let bestLine = Infinity
  let bestOff = Infinity
  boxes.forEach((b, i) => {
    if (i === from) return
    const dx = b.left + b.width / 2 - midX
    const dy = b.top + b.height / 2 - midY
    const sideways = way === 'left' || way === 'right'
    const ahead = sideways ? (way === 'right' ? dx : -dx) : way === 'down' ? dy : -dy
    const off = Math.abs(sideways ? dy : dx)
    // Sideways stays on its own line; up and down skip whatever shares it.
    if (ahead <= 1 || (sideways && off > at.height / 2) || (!sideways && ahead < at.height / 2)) return
    if (ahead < bestLine - 1 || (ahead < bestLine + 1 && off < bestOff)) { best = i; bestLine = ahead; bestOff = off }
  })
  return best
}

const WAYS: Record<string, Way> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }

function scrollerOf(el: Element): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p
  }
  return null
}

const rowsIn = (box: ParentNode): HTMLElement[] =>
  [...box.querySelectorAll<HTMLElement>(ROW)].filter((r) => r.offsetParent !== null)

/** Where a list may show a row: under a floating nav bar, above the player and the menu pill (--bottom-dock in index.css). */
function room(scroller: HTMLElement): { top: number; bottom: number } {
  const css = getComputedStyle(document.documentElement)
  const px = (name: string): number => parseFloat(css.getPropertyValue(name)) || 0
  const box = scroller.getBoundingClientRect()
  const player = px('--player-dock')
  const dock = document.documentElement.hasAttribute('data-bottom-pill') ? Math.max(0, player - 8) + 12 + px('--nav-pill-h') : player
  return { top: Math.max(box.top, px('--nav-dock')) + 6, bottom: Math.min(box.bottom, window.innerHeight - dock) - 8 }
}

function focusRow(row: HTMLElement): void {
  if (row.tabIndex < 0) row.tabIndex = -1
  row.focus({ preventScroll: true })
  const scroller = scrollerOf(row)
  if (!scroller) return
  const r = row.getBoundingClientRect()
  const { top, bottom } = room(scroller)
  // A card taller than the room shows its top.
  if (r.top < top || r.height > bottom - top) scroller.scrollTop -= top - r.top
  else if (r.bottom > bottom) scroller.scrollTop += r.bottom - bottom
}

let searchBox: HTMLInputElement | null = null

function move(row: HTMLElement, way: Way): void {
  const scroller = scrollerOf(row)
  const rows = rowsIn(scroller ?? document.querySelector('main') ?? document)
  const next = nextBox(rows.map((r) => r.getBoundingClientRect()), rows.indexOf(row), way)
  if (next >= 0) { focusRow(rows[next]); return }
  // Off the top of the list, back to the box it was entered from.
  if (way === 'up' && (!scroller || scroller.scrollTop < row.offsetHeight) && searchBox?.isConnected) {
    searchBox.focus()
    return
  }
  // Only the rows near the screen exist: scroll one on, and look again from
  // where this one was, since a tall card is taken away as it leaves.
  if ((way === 'up' || way === 'down') && scroller) {
    const was = scroller.scrollTop
    const at = row.getBoundingClientRect()
    scroller.scrollTop += (way === 'down' ? 1 : -1) * row.offsetHeight
    const moved = scroller.scrollTop - was
    if (!moved) return
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (document.activeElement !== row && document.activeElement !== document.body) return
      const now = rowsIn(scroller).filter((r) => r !== row)
      const here = { left: at.left, top: at.top - moved, width: at.width, height: at.height }
      const found = nextBox([here, ...now.map((r) => r.getBoundingClientRect())], 0, way)
      if (found > 0) focusRow(now[found - 1])
    }))
  }
}

function play(row: HTMLElement): void {
  const button = row.querySelector<HTMLElement>('button[title="Play"], button[aria-label^="Play"], button[aria-label^="Pause"]')
  // While selecting, rows have a tick box in place of the button.
  if (button) button.click()
  else row.click()
}

function onRowKey(e: KeyboardEvent): void {
  const row = e.target as HTMLElement | null
  if (!row?.matches?.(ROW) || e.altKey || e.metaKey || e.shiftKey) return
  const way = WAYS[e.key]
  if (way && !e.ctrlKey) move(row, way)
  else if (e.key === 'Enter' && !e.ctrlKey && !e.repeat) play(row)
  else if (e.key === ' ' && e.ctrlKey && !e.repeat) row.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
  else return
  // The arrows and Enter are the list's while a row has the focus.
  e.preventDefault()
  e.stopPropagation()
}

function onSearchKey(e: KeyboardEvent): void {
  if (e.key !== 'ArrowDown' || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.isComposing) return
  const box = e.target as HTMLInputElement | null
  if (box?.tagName !== 'INPUT' || !/^(text|search)$/.test(box.type)) return
  // A box with suggestions of its own uses the arrow for them.
  if (box.getAttribute('role') === 'combobox' || box.getAttribute('aria-expanded') === 'true') return
  const page = box.closest('main')
  if (!page || box.closest('[role=dialog]')) return
  const below = box.getBoundingClientRect().bottom
  const first = rowsIn(page).find((r) => {
    const scroller = scrollerOf(r)
    const b = r.getBoundingClientRect()
    // The first one showing at least its lower half.
    return b.top + b.height / 2 >= Math.max(below, scroller ? room(scroller).top : 0) && b.top < window.innerHeight
  })
  if (!first) return
  e.preventDefault()
  searchBox = box
  focusRow(first)
}

export function installRowKeys(): void {
  window.addEventListener('keydown', onRowKey, true)
  document.addEventListener('keydown', onSearchKey)
}
