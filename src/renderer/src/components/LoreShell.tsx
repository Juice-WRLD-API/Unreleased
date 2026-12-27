import type { ReactNode, Ref } from 'react'
import { useStorePick } from '../store/useStore'
import { ELECTRON_TITLEBAR_CLEARANCE_Y, IS_ELECTRON } from '../lib/platform'
import type { ViewType } from '../types'
import { PageHeader } from './PageHeader'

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
  const { goBack, appMenuPosition } = useStorePick('goBack', 'appMenuPosition')
  const back = (): void => goBack()
  return (
    <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto pb-player">
      <div
        className="w-full max-w-6xl mx-auto px-4 md:px-6 pb-12"
        style={{ paddingTop: IS_ELECTRON && appMenuPosition !== 'title-bar' ? ELECTRON_TITLEBAR_CLEARANCE_Y : 24 }}
      >
        <PageHeader view={view} title={title} subtitle={subtitle} onBack={back} actions={actions} />
        {children}
      </div>
    </div>
  )
}
