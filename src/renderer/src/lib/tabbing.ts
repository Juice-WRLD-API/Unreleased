/**
 * Marks the page (html.tabbing) while someone moves through it with Tab, for the
 * focus outline. :focus-visible alone isn't enough: a button clicked with the
 * mouse starts to match it at the next shortcut key.
 */
export function installTabbing(): void {
  const root = document.documentElement
  window.addEventListener('keydown', (e) => { if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) root.classList.add('tabbing') }, true)
  window.addEventListener('pointerdown', () => root.classList.remove('tabbing'), true)
}
