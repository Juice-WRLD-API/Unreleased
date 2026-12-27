import { Suspense } from 'react'
import { Loader2 } from 'lucide-react'
import { lazyView } from '../lib/lazyView'
import { fieldToken, openTrackerSearch } from '../lib/trackerNav'
import { ELECTRON_TITLEBAR_CLEARANCE_Y, IS_ELECTRON } from '../lib/platform'
import { useStorePick } from '../store/useStore'
import { PageHeader } from './PageHeader'

// Catalogue statistics, a page of its own in the side menu's Discography
// group (it used to be a Discography tab). The body is StatisticsPanel; an
// era opens Discography's Songs filtered to it.

const StatisticsPanel = lazyView(() => import('./StatisticsPanel'))

export default function StatisticsView(): JSX.Element {
  const { goBack, appMenuPosition } = useStorePick('goBack', 'appMenuPosition')
  const header = (
    <div style={{ paddingTop: IS_ELECTRON && appMenuPosition !== 'title-bar' ? ELECTRON_TITLEBAR_CLEARANCE_Y : 24 }}>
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
      <Suspense
        fallback={(
          <div className="px-4 md:px-6">
            {header}
            <div className="flex items-center justify-center h-40 gap-2 text-text-muted"><Loader2 size={18} className="animate-spin" /></div>
          </div>
        )}
      >
        <StatisticsPanel header={header} onOpenEra={(era) => openTrackerSearch(fieldToken('era', era))} />
      </Suspense>
    </div>
  )
}
