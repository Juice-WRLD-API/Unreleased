// A panel that hangs under the button that opened it, until a click outside or Esc.
import React, { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

export function Popover({ anchor, label, width, most = 560, onClose, className = '', children }: { anchor: HTMLElement; label: string; width: number; most?: number; onClose: () => void; className?: string; children: React.ReactNode }): JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const at = anchor.getBoundingClientRect(), left = Math.max(8, Math.min(window.innerWidth - width - 8, at.left - 20))
  useEffect(() => {
    const down = (e: PointerEvent): void => {
      const t = e.target as Element
      // A menu opened from inside is drawn elsewhere in the page.
      if (!box.current?.contains(t) && !anchor.contains(t) && !t.closest?.('[role=listbox],[role=menu]')) onClose()
    }
    const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    document.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key, true) }
  }, [anchor, onClose])
  return createPortal(
    <div ref={box} role="dialog" aria-label={label} className={`fixed z-[165] flex flex-col menu-glass is-panel !p-0 overflow-hidden animate-menu-pop ${className}`} style={{ width, left, top: at.bottom + 6, maxHeight: `min(${most}px, ${window.innerHeight - at.bottom - 24}px)` }}>{children}</div>,
    document.body,
  )
}
