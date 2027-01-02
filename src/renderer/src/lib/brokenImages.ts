// A picture that won't load shows the browser's torn-page icon and an outline.
// For one that is only decoration (alt=""), an empty spot looks better: hidden
// until something does load in it. One with a real alt keeps showing its text.
export function installBrokenImages(): void {
  const decoration = (e: Event): HTMLImageElement | null =>
    e.target instanceof HTMLImageElement && !e.target.alt ? e.target : null
  // Neither event bubbles, so they're caught on the way down.
  document.addEventListener('error', (e) => { decoration(e)?.setAttribute('data-broken', '') }, true)
  document.addEventListener('load', (e) => { decoration(e)?.removeAttribute('data-broken') }, true)
}
