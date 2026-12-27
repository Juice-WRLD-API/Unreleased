import type { ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'
import { NAV_ITEMS } from '../lib/navItems'
import type { ViewType } from '../types'

// The title row of a page: back button, the page's menu icon, its name, then
// anything that acts on the whole page, with one line about the page below.
// The page itself owns the scroller, its width and the space above.
export function PageHeader({ view, title, subtitle, onBack, actions, icon, iconClass = 'text-accent', className = 'mb-5' }: {
  /** The page's own view: its icon in the menu is the one shown here. */
  view: ViewType
  title: ReactNode
  subtitle?: ReactNode
  /** Left out on the menu's own pages, which nothing leads back from. */
  onBack?: () => void
  actions?: ReactNode
  /** A different icon, or null for none (a person's page, say). */
  icon?: ReactNode
  iconClass?: string
  className?: string
}): JSX.Element {
  const shown = icon === undefined ? NAV_ITEMS.find((i) => i.view === view)?.icon : icon
  return (
    <header className={className}>
      <div className="flex items-center gap-3 min-w-0 min-h-9">
        {onBack && <button
          onClick={onBack}
          title="Back"
          aria-label="Back"
          className="p-1 -ml-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-[var(--fill)] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          <ChevronLeft size={18} />
        </button>}
        {shown && <span className={`shrink-0 [&>svg]:w-5 [&>svg]:h-5 ${iconClass}`} aria-hidden>{shown}</span>}
        <h1 className="text-text-primary text-xl font-bold truncate min-w-0">{title}</h1>
        {actions && <div className="ml-auto flex items-center gap-2 shrink-0">{actions}</div>}
      </div>
      {subtitle && <p className="text-text-muted text-sm mt-1">{subtitle}</p>}
    </header>
  )
}
