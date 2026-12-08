import type { ReactNode, Ref } from 'react'
import { ChevronLeft } from 'lucide-react'
import { useStorePick } from '../store/useStore'
import { ELECTRON_TITLEBAR_CLEARANCE_Y, IS_ELECTRON } from '../lib/platform'
import type { ViewType } from '../types'

// The page frame Lore and Socials share: a scroller that runs under the
// player bar, a back button and a title row.
export function LoreShell({ view, title, subtitle, actions, children, scrollRef }: {
  view: ViewType
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  children: ReactNode
  scrollRef?: Ref<HTMLDivElement>
}): JSX.Element {
  const { setActiveView, previousView, appMenuPosition } = useStorePick('setActiveView', 'previousView', 'appMenuPosition')
  const back = (): void => setActiveView(previousView && previousView !== view ? previousView : 'home')
  return (
    <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto pb-player">
      <div
        className="w-full max-w-6xl mx-auto px-4 md:px-6 pb-12"
        style={{ paddingTop: IS_ELECTRON && appMenuPosition !== 'title-bar' ? ELECTRON_TITLEBAR_CLEARANCE_Y : 24 }}
      >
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
