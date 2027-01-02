import { useState, type ReactNode, type RefObject } from 'react'
import { useStorePick } from '../store/useStore'
import { useIsMobile } from '../hooks/useIsMobile'
import { BackButton, CompactBar, LargeTitle, LARGE_TITLE_COLLAPSE, useScrolledPast } from './mobile/NavBar'
import type { ViewType } from '../types'
import { PageHeader } from './PageHeader'

// The page frame Lore and Socials share. Desktop: a scroller that runs under
// the player bar, a back button and a title row. Phones: the compact bar with
// a back button over a large title, like the other pushed screens.
export function LoreShell({ view, title, subtitle, actions, children, scrollRef }: {
  view: ViewType
  title: string
  subtitle?: ReactNode
  actions?: ReactNode
  children: ReactNode
  scrollRef?: RefObject<HTMLDivElement>
}): JSX.Element {
  const { goBack } = useStorePick('goBack')
  const mobile = useIsMobile()
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null)
  const collapsed = useScrolledPast(mobile ? scrollEl : null, LARGE_TITLE_COLLAPSE)
  const back = (): void => goBack()
  const attach = (el: HTMLDivElement | null): void => {
    setScrollEl(el)
    if (scrollRef) (scrollRef as { current: HTMLDivElement | null }).current = el
  }

  if (mobile) {
    return (
      <div className="relative flex-1 flex flex-col min-h-0 overflow-hidden">
        <CompactBar title={title} shown={collapsed} leading={<BackButton onClick={back} />} trailing={actions} />
        <div ref={attach} className="flex-1 min-h-0 overflow-y-auto overscroll-contain pb-dock">
          <LargeTitle title={title} inset="bar" />
          {subtitle && <p className="px-4 -mt-1 mb-3 text-subhead text-text-secondary">{subtitle}</p>}
          <div className="px-4 pb-8">{children}</div>
        </div>
      </div>
    )
  }

  return (
    <div ref={attach} className="flex-1 min-h-0 overflow-y-auto pb-player">
      <div className="w-full max-w-6xl mx-auto px-4 md:px-6 pt-6 pb-12">
        <PageHeader view={view} title={title} subtitle={subtitle} onBack={back} actions={actions} />
        {children}
      </div>
    </div>
  )
}
