// Where the listener has been: pages, and what was open on them (which song,
// album, person or playlist). Back and Forward step through these, and a page
// that is come back to gets its scroll position (lib/pageScroll) and its
// filters (hooks/useKept) back. Imports nothing, so the tests can run it.

export interface Place { view: string; id: string | number | null }
/** `history` is the browser's own Back or Forward, which doesn't say which one it was. */
export type NavHow = 'new' | 'back' | 'forward' | 'history'

const MAX = 50

export const placeKey = (p: Place): string => `${p.view}:${p.id ?? ''}`
const same = (a: Place | undefined, b: Place | undefined): boolean => !!a && !!b && a.view === b.view && a.id === b.id

interface Steps { here: Place; back: Place[]; forward: Place[]; cameBack: boolean }

export interface NavHistory {
  here: () => Place
  /** This place was come back to, not opened anew. */
  cameBack: () => boolean
  how: () => NavHow
  /** Changes made by `act` are a step in this direction. */
  during: (how: NavHow, act: () => void) => void
  /** The browser's own Back or Forward: everything until the end of the event. */
  browserStep: () => void
  /** Where a step would lead, or null at the end. */
  next: (way: 'back' | 'forward') => Place | null
  /** Forgets the last places on the way back that aren't worth stopping at. */
  skipBack: (views: string[]) => void
  moved: (to: Place) => void
  /** Already changed once in this turn: the page on screen is not the one being left. */
  midTurn: () => boolean
  startAt: (place: Place) => void
}

export function createNavHistory(start: Place): NavHistory {
  let at: Steps = { here: start, back: [], forward: [], cameBack: false }
  let how: NavHow = 'new'
  let turn: Steps | null = null

  const next: NavHistory['next'] = (way) => {
    const list = at[way]
    while (same(list[list.length - 1], at.here)) list.pop()
    return list[list.length - 1] ?? null
  }

  return {
    here: () => at.here,
    cameBack: () => at.cameBack,
    how: () => how,
    during: (way, act) => { how = way; try { act() } finally { how = 'new' } },
    browserStep: () => { how = 'history'; setTimeout(() => { how = 'new' }, 0) },
    next,
    skipBack: (views) => { for (let p = next('back'); p && views.includes(p.view); p = next('back')) at.back.pop() },
    midTurn: () => turn !== null,
    startAt: (place) => { at = { here: place, back: [], forward: [], cameBack: false }; turn = null },
    moved: (to) => {
      // Opening something can take several changes to the store (which album,
      // then the page). Within one turn only where it ends up counts.
      if (turn) at = turn
      else queueMicrotask(() => { turn = null })
      turn = { ...at, back: [...at.back], forward: [...at.forward] }
      if (same(at.here, to)) return
      const from = at.here
      const top = at.back[at.back.length - 1]
      const way = how !== 'history' ? how
        : same(top, to) ? 'back' : same(at.forward[at.forward.length - 1], to) ? 'forward' : 'history'
      const back = [...at.back]
      let forward = [...at.forward]
      if (way === 'back') { back.pop(); forward.push(from) }
      else if (way === 'forward') { forward.pop(); back.push(from) }
      else if (way === 'new') { if (!same(top, from)) back.push(from); forward = [] }
      // Straight back to where they just were counts too, whichever way they took.
      at = { here: to, back: back.slice(-MAX), forward: forward.slice(-MAX), cameBack: way !== 'new' || same(top, to) }
    },
  }
}

export const nav = createNavHistory({ view: 'home', id: null })
