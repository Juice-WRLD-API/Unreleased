import { Suspense } from 'react'
import { Loader2 } from 'lucide-react'
import { lazyView } from '../lib/lazyView'
import { fieldToken, openTrackerSearch } from '../lib/trackerNav'

// Catalogue statistics, a page of its own in the side menu's Discography
// group (it used to be a Discography tab). The body is StatisticsPanel; an
// era opens Discography's Songs filtered to it.

const StatisticsPanel = lazyView(() => import('./StatisticsPanel'))

export default function StatisticsView(): JSX.Element {
  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <div className="px-4 md:px-5 pt-4 md:pt-5 shrink-0">
        <h1 className="text-text-primary text-xl font-bold">Statistics</h1>
      </div>
      <Suspense fallback={<div className="flex items-center justify-center h-40 gap-2 text-text-muted"><Loader2 size={18} className="animate-spin" /></div>}>
        <StatisticsPanel onOpenEra={(era) => openTrackerSearch(fieldToken('era', era))} />
      </Suspense>
    </div>
  )
}
