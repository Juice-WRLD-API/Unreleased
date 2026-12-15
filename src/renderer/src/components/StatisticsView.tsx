import { Suspense } from 'react'
import { Loader2 } from 'lucide-react'
import { responsiveView } from '../lib/lazyView'
import { fieldToken, openTrackerSearch } from '../lib/trackerNav'
import { useIsMobile } from '../hooks/useIsMobile'
import { useStorePick } from '../store/useStore'
import { BackButton } from './mobile/NavBar'

// Catalogue statistics, a page of its own in the side menu's Discography
// group (it used to be a Discography tab). The body is StatisticsPanel
// (.desktop/.mobile); an era opens Discography's Songs filtered to it. On
// MOBILE_SCROLL_UNDER and SCROLL_UNDER in App: the panels pad for the dock and
// the player bar themselves.

const StatisticsPanel = responsiveView(
  () => import('./StatisticsPanel.desktop'),
  () => import('./StatisticsPanel.mobile'),
)

function StatisticsView(): JSX.Element {
  const mobile = useIsMobile()
  const { setActiveView, previousView } = useStorePick('setActiveView', 'previousView')
  const back = (): void => setActiveView(previousView && previousView !== 'statistics' ? previousView : 'home')
  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {mobile ? (
        <div className="shrink-0 flex items-center gap-3 px-3 pt-1 pb-1">
          <BackButton onClick={back} />
          <h1 className="text-title3 text-text-primary truncate">Statistics</h1>
        </div>
      ) : (
        <div className="px-4 md:px-5 pt-4 md:pt-5 shrink-0">
          <h1 className="text-text-primary text-xl font-bold">Statistics</h1>
        </div>
      )}
      <Suspense fallback={<div className="flex items-center justify-center h-40 gap-2 text-text-muted"><Loader2 size={18} className="animate-spin" /></div>}>
        <StatisticsPanel onOpenEra={(era: string) => openTrackerSearch(fieldToken('era', era))} />
      </Suspense>
    </div>
  )
}

// lib/lazyViews warms views through this: the panel for this viewport.
StatisticsView.preload = (): Promise<unknown> => StatisticsPanel.preload()

export default StatisticsView
