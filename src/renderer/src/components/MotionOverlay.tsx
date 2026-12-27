import { forwardRef, useRef } from 'react'
import { useDialogFocus } from '../hooks/useDialogFocus'
import { useOverlayMotion } from '../hooks/useOverlayMotion'

// Drop-in <div> for a hand-rolled modal's full-window root (the `fixed
// inset-0` scrim) that gives it the same open/close motion and keyboard focus
// as ModalOverlay - see useOverlayMotion and useDialogFocus. The dialog must be the root's last child.
//
// A `glass-scrim` in className moves off the root onto a layer of its own
// behind the dialog, so the dialog's own blur (.modal-glass) sees the page:
// an ancestor with a backdrop-filter would hide it. The layer lets clicks
// through, so `e.target === e.currentTarget` checks on the root still work.
export const MotionOverlay = forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className = '', children, ...props }, forwardedRef) => {
    const ownRef = useRef<HTMLDivElement>(null)
    useOverlayMotion(ownRef)
    useDialogFocus(ownRef)
    const scrim = /\bglass-scrim\b/.test(className)
    return (
      <div
        {...props}
        className={scrim ? className.replace(/\s*\bglass-scrim\b/, '') : className}
        ref={(el) => {
          ;(ownRef as React.MutableRefObject<HTMLDivElement | null>).current = el
          if (typeof forwardedRef === 'function') forwardedRef(el)
          else if (forwardedRef) forwardedRef.current = el
        }}
      >
        {scrim && <div aria-hidden="true" className="absolute inset-0 glass-scrim pointer-events-none" />}
        {children}
      </div>
    )
  }
)
MotionOverlay.displayName = 'MotionOverlay'
