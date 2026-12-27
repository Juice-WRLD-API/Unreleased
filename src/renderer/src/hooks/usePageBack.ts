import { useStore } from '../store/useStore'
import type { ViewType } from '../types'
import { useBackToClose } from './useBackToClose'

/** Back closes what a page has open inside itself (a folder, an article)
 *  before it leaves the page. Only while the page is the one showing: one left
 *  under WRLD stays mounted. */
export function usePageBack(view: ViewType, close: () => void, active: boolean): void {
  const here = useStore((s) => s.activeView === view)
  useBackToClose(close, active && here)
}
