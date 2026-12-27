import { closeTopLayer } from '../hooks/useEscapeToClose'
import { useStore } from '../store/useStore'
import { runBackHandlers } from './backHandlers'

/** The mouse's Back button and Alt+Left: closes what is open on top of the
 *  page, then what the page itself has open (an article, a folder), and only
 *  then leaves the page. */
export function pressBack(): void {
  if (closeTopLayer() || runBackHandlers()) return
  useStore.getState().navigateHistory('back')
}
