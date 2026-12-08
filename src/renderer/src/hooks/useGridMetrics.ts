import { useLayoutEffect, useState } from 'react'

/** Columns and row stride of a CSS grid, read from the grid itself so both
 *  follow its width. For windowing a card grid by row (useVirtualWindowEl).
 *  Until it mounts: one column at a rough stride, so the first render stays
 *  a few cards. Same measure as PlaylistsView's grid. */
export function useGridMetrics(el: HTMLElement | null, guessStride = 200): { cols: number; stride: number } {
  const [metrics, setMetrics] = useState({ cols: 1, stride: guessStride })
  useLayoutEffect(() => {
    if (!el) return
    const measure = (): void => {
      const style = getComputedStyle(el)
      const cols = style.gridTemplateColumns.split(' ').filter(Boolean).length || 1
      // Fractional height: offsetHeight rounds, and the error adds up per row.
      const card = (el.firstElementChild as HTMLElement | null)?.getBoundingClientRect().height ?? 0
      if (card <= 0) return
      const stride = card + (parseFloat(style.rowGap) || 0)
      setMetrics((prev) => (prev.cols === cols && prev.stride === stride ? prev : { cols, stride }))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])
  return metrics
}
