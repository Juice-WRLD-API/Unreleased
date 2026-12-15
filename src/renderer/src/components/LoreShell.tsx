import { useState, type ReactNode, type RefObject } from 'react'
import { ChevronLeft } from 'lucide-react'
import { useStorePick } from '../store/useStore'
import { useIsMobile } from '../hooks/useIsMobile'
import { BackButton, CompactBar, LargeTitle, LARGE_TITLE_COLLAPSE, useScrolledPast } from './mobile/NavBar'
import type { ViewType } from '../types'

// The page frame Lore and Socials share. Desktop: a scroller that runs under
// the player bar, a back button and a title row. Phones: the compact bar with
// a back button over a large title, like the other pushed screens.
export function LoreShell({ view, title, plainTitle, subtitle, actions, children, scrollRef }: {
  view: ViewType
  title: ReactNode
  /** The title as text, for the phone's compact bar. */
  plainTitle: string
  subtitle?: ReactNode
  actions?: ReactNode
  children: ReactNode
  scrollRef?: RefObject<HTMLDivElement>
}): JSX.Element {
  const { setActiveView, previousView } = useStorePick('setActiveView', 'previousView')
  const mobile = useIsMobile()
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null)
  const collapsed = useScrolledPast(mobile ? scrollEl : null, LARGE_TITLE_COLLAPSE)
  const back = (): void => setActiveView(previousView && previousView !== view ? previousView : 'home')
  const attach = (el: HTMLDivElement | null): void => {
    setScrollEl(el)
    if (scrollRef) (scrollRef as { current: HTMLDivElement | null }).current = el
  }

  if (mobile) {
    return (
      <div className="relative flex-1 flex flex-col min-h-0 overflow-hidden">
        <CompactBar title={plainTitle} shown={collapsed} leading={<BackButton onClick={back} />} trailing={actions} />
        <div ref={attach} className="flex-1 min-h-0 overflow-y-auto overscroll-contain pb-dock">
          <LargeTitle title={plainTitle} inset="bar" />
          {subtitle && <p className="px-4 -mt-1 mb-3 text-subhead text-text-secondary">{subtitle}</p>}
          <div className="px-4 pb-8">{children}</div>
        </div>
      </div>
    )
  }

  return (
    <div ref={attach} className="flex-1 min-h-0 overflow-y-auto pb-player">
      <div className="w-full max-w-6xl mx-auto px-4 md:px-6 pt-6 pb-12">
        <div className="flex items-center gap-3 mb-1 min-w-0">
          <button
            onClick={back}
            title="Back"
            aria-label="Back"
            className="p-1 -ml-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-[var(--fill)] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <ChevronLeft size={18} />
          </button>
          <h1 className="text-text-primary text-xl font-bold truncate min-w-0">{title}</h1>
          {actions && <div className="ml-auto flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
        {subtitle && <p className="text-text-muted text-sm mb-5 md:ml-8">{subtitle}</p>}
        {children}
      </div>
    </div>
  )
}
