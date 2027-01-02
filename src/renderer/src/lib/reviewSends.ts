// Approvals and rejections on their way to the server, for every review queue.
// A reviewer doesn't wait for the answer: the row counts as decided from the
// click, and only comes back when the server refuses it.
//
// Kept here and not in the tabs, so a list loaded while some are still going
// out (a tab switch, a reload) leaves those rows out too. Each queue sends one
// at a time, in the order they were decided: two approvals can want the same
// file name, and comp changes can build on each other.

export interface ReviewSends {
  /** Decided rows a list shouldn't offer as pending any more. */
  decided: ReadonlySet<number>
  /** The ones the server hasn't answered yet. */
  sending: ReadonlySet<number>
}

// How long an answered row stays decided. A list asked for before the answer
// can land after it and still call the row pending.
const SETTLE_MS = 15_000

const NONE: ReviewSends = { decided: new Set(), sending: new Set() }
const states = new Map<string, ReviewSends>()
const tails = new Map<string, Promise<unknown>>()
const watchers = new Map<string, Set<() => void>>()

export function reviewSendsOf(queue: string): ReviewSends {
  return states.get(queue) ?? NONE
}

export function watchReviewSends(queue: string, fn: () => void): () => void {
  let set = watchers.get(queue)
  if (!set) watchers.set(queue, (set = new Set()))
  set.add(fn)
  return () => { set!.delete(fn) }
}

function changeSends(queue: string, edit: (decided: Set<number>, sending: Set<number>) => void): void {
  const was = reviewSendsOf(queue)
  const decided = new Set(was.decided)
  const sending = new Set(was.sending)
  edit(decided, sending)
  states.set(queue, { decided, sending })
  watchers.get(queue)?.forEach((fn) => fn())
}

/** Offer these rows again (a report that was reopened). */
export function forgetReview(queue: string, ids: number[]): void {
  changeSends(queue, (decided) => ids.forEach((id) => decided.delete(id)))
}

/** Marks the rows decided at once and sends the review when its turn comes.
 *  `send` may return ids the server didn't review; those come back, as all of
 *  them do when it throws (the error is passed on). Nothing is sent when every
 *  row is on its way already. */
export async function sendReview(queue: string, wanted: number[], send: () => Promise<number[] | void>): Promise<void> {
  const ids = wanted.filter((id) => !reviewSendsOf(queue).sending.has(id))
  if (!ids.length) return
  changeSends(queue, (decided, sending) => ids.forEach((id) => { decided.add(id); sending.add(id) }))
  const turn = (tails.get(queue) ?? Promise.resolve()).then(send)
  tails.set(queue, turn.catch(() => {}))
  let back: number[] = ids
  try {
    back = (await turn) || []
  } finally {
    changeSends(queue, (decided, sending) => {
      ids.forEach((id) => sending.delete(id))
      back.forEach((id) => decided.delete(id))
    })
    const done = ids.filter((id) => !back.includes(id))
    if (done.length) {
      setTimeout(() => {
        // Not one that was decided again in the meantime.
        forgetReview(queue, done.filter((id) => !reviewSendsOf(queue).sending.has(id)))
      }, SETTLE_MS)
    }
  }
}
