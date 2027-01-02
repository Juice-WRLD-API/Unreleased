import type { ReactNode } from 'react'
import { X } from 'lucide-react'

// What can be done with the songs or files picked in a list. It floats over
// the bottom of the list, above the player, so its parent must be positioned
// and the list ends with a <SelectionBarRoom /> to keep its last rows in reach.

export const SELECT_BTN = 'flex items-center gap-1.5 h-8 px-3 rounded-full bg-[var(--fill)] hover:bg-[var(--fill-strong)] text-text-primary text-xs font-medium whitespace-nowrap disabled:opacity-50 transition-colors'
export const SELECT_BTN_DANGER = 'flex items-center gap-1.5 h-8 px-3 rounded-full bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs font-medium whitespace-nowrap disabled:opacity-50 transition-colors'
export const SELECT_BTN_MAIN = 'flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-accent text-white text-xs font-semibold whitespace-nowrap hover:brightness-105 disabled:opacity-50 transition-[filter,opacity]'
export const SELECT_LINK = 'text-xs text-text-secondary hover:text-text-primary px-2 h-8 rounded-full whitespace-nowrap disabled:opacity-50 transition-colors'

export default function SelectionBar({ label, notice, onExit, children }: {
  label: ReactNode
  /** A line above the bar, for something that went wrong with the selection. */
  notice?: ReactNode
  onExit: () => void
  children: ReactNode
}): JSX.Element {
  return (
    <div className="absolute inset-x-0 bottom-0 sticky-dock z-30 px-4 pb-3 pt-1 pointer-events-none" onClick={(e) => e.stopPropagation()}>
      {notice && (
        <div className="pointer-events-auto glass-thick glass-specular relative w-fit max-w-full mx-auto mb-2 rounded-2xl px-4 py-2 flex items-center gap-2 text-amber-400 text-xs font-medium">
          {notice}
        </div>
      )}
      <div className="pointer-events-auto glass-thick glass-specular relative rounded-[24px] pl-5 pr-2 py-2 flex flex-wrap items-center justify-end gap-1.5" role="toolbar" aria-label="Selection">
        <span className="text-sm text-text-primary font-medium flex-1 min-w-fit flex items-center gap-1.5">{label}</span>
        {children}
        <button
          onClick={onExit}
          className="w-8 h-8 shrink-0 flex items-center justify-center rounded-full hover:bg-[var(--fill)] transition-colors"
          title="Exit selection"
          aria-label="Exit selection"
        >
          <X size={15} className="text-text-muted" />
        </button>
      </div>
    </div>
  )
}

/** The end of a list while the bar covers it. */
export function SelectionBarRoom(): JSX.Element {
  return <div aria-hidden className="h-16 shrink-0" />
}
