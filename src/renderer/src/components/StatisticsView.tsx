import { Suspense } from 'react'
import { Loader2 } from 'lucide-react'
import { responsiveView } from '../lib/lazyView'
import { fieldToken, openTrackerSearch } from '../lib/trackerNav'
import { useIsMobile } from '../hooks/useIsMobile'
import { useStorePick } from '../store/useStore'
import { BackButton } from './mobile/NavBar'
import { PageHeader } from './PageHeader'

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
  const { goBack } = useStorePick('goBack')
  // On the desktop it scrolls with the panel, so the panel draws it.
  const header = mobile ? null : (
    <div className="pt-6">
      <PageHeader
        view="statistics"
        title="Statistics"
        subtitle="What everyone listens to here, and what the catalogue holds."
        className=""
        onBack={() => goBack()}
      />
    </div>
  )
  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {mobile && (
        <div className="shrink-0 flex items-center gap-3 px-3 pt-1 pb-1">
          <BackButton onClick={() => goBack()} />
          <h1 className="text-title3 text-text-primary truncate">Statistics</h1>
        </div>
      )}
      <Suspense
        fallback={(
          <div className="px-4 md:px-6">
            {header}
            <div className="flex items-center justify-center h-40 gap-2 text-text-muted"><Loader2 size={18} className="animate-spin" /></div>
          </div>
        )}
      >
        <StatisticsPanel header={header} onOpenEra={(era: string) => openTrackerSearch(fieldToken('era', era))} />
      </Suspense>
    </div>
  )
}

// lib/lazyViews warms views through this: the panel for this viewport.
StatisticsView.preload = (): Promise<unknown> => StatisticsPanel.preload()

export default StatisticsView
