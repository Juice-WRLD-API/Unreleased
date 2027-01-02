import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { reviewSendsOf, sendReview, watchReviewSends } from '../lib/reviewSends'
import { showAppToast } from '../lib/appToast'

export interface ReviewOptions {
  /** What to say when it didn't go through: "Couldn't approve “Lean Wit Me”". The server's reason is added. */
  failed: string
  /** Opens the card again, for the notice's Show button. */
  reopen?: () => void
}

/** Brings the open card into view once it has changed: all of it when it fits,
 *  else from its top. Places come from the layout, as the cards are still
 *  sliding into the gap. */
function showOpenCard(): void {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const card = [...document.querySelectorAll<HTMLElement>('[data-queue-card][data-open]:not(.exit-ghost)')]
      .find((el) => el.getClientRects().length)
    const page = card?.closest<HTMLElement>('[data-queue-page]')
    const list = card?.offsetParent
    if (!card || !page || !list) return
    const gap = 12
    const top = list.getBoundingClientRect().top - page.getBoundingClientRect().top + card.offsetTop
    const bottom = top + card.offsetHeight
    const fits = card.offsetHeight + gap * 2 <= page.clientHeight
    const by = !fits || top < gap ? top - gap : Math.max(0, bottom + gap - page.clientHeight)
    if (Math.abs(by) < 1) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    page.scrollBy({ top: by, behavior: still ? 'auto' : 'smooth' })
  }))
}

/** A review queue that doesn't wait for the server: `review` takes the rows
 *  out of `rows` at once, so the next card opens, and sends in the background.
 *  A refused one comes back with a notice saying why.
 *
 *  `pendingOnly`: the list shows pending rows only, so a decided one leaves it.
 *  In a mixed list ("All") it stays put, and `isSending` is for its spinner. */
export function useReviewQueue<T extends { id: number; status?: string }>(queue: string, loaded: T[], pendingOnly: boolean): {
  rows: T[]
  isSending: (id: number) => boolean
  review: (ids: number | number[], send: () => Promise<number[] | void>, opts: ReviewOptions) => Promise<void>
} {
  const [sends, setSends] = useState(() => reviewSendsOf(queue))
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    const follow = (): void => setSends(reviewSendsOf(queue))
    follow()
    const stop = watchReviewSends(queue, follow)
    return () => { mounted.current = false; stop() }
  }, [queue])

  const rows = useMemo(() => (pendingOnly && sends.decided.size
    ? loaded.filter((r) => r.status !== 'pending' || !sends.decided.has(r.id))
    : loaded), [loaded, sends, pendingOnly])

  const isSending = useCallback((id: number) => sends.sending.has(id), [sends])

  const review = useCallback(async (ids: number | number[], send: () => Promise<number[] | void>, opts: ReviewOptions): Promise<void> => {
    const sent = sendReview(queue, Array.isArray(ids) ? ids : [ids], send)
    if (pendingOnly) showOpenCard()
    try {
      await sent
    } catch (e) {
      const why = e instanceof Error && e.message ? `: ${e.message}` : ''
      const { reopen } = opts
      showAppToast(`${opts.failed}${why}`, {
        action: reopen && mounted.current ? { label: 'Show', onClick: () => { reopen(); showOpenCard() } } : undefined,
      })
    }
  }, [queue, pendingOnly])

  return { rows, isSending, review }
}
