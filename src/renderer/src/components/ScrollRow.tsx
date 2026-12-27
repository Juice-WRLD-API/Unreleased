import { useEffect, useRef, type HTMLAttributes, type ReactNode } from 'react'
import { attachSidewaysWheel } from '../lib/sidewaysWheel'

/** A row that scrolls sideways (chips, small cards): no scrollbar, the wheel
 *  moves it, and an edge fades out while there is more past it. */
export default function ScrollRow({ children, className = '', ...rest }: HTMLAttributes<HTMLDivElement> & { children: ReactNode }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = ref.current
    if (!row) return
    const update = (): void => {
      const max = row.scrollWidth - row.clientWidth
      row.toggleAttribute('data-more-left', row.scrollLeft > 1)
      row.toggleAttribute('data-more-right', row.scrollLeft < max - 1)
    }
    update()
    const detach = attachSidewaysWheel(row)
    row.addEventListener('scroll', update, { passive: true })
    // The row's own box, and its children coming or going.
    const ro = new ResizeObserver(update)
    ro.observe(row)
    const mo = new MutationObserver(update)
    mo.observe(row, { childList: true })
    return () => {
      detach()
      row.removeEventListener('scroll', update)
      ro.disconnect()
      mo.disconnect()
    }
  }, [])
  return <div ref={ref} {...rest} className={`scroll-row overflow-x-auto no-scrollbar ${className}`}>{children}</div>
}
