import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { nav, placeKey } from '../lib/navHistory'

const kept = new Map<string, unknown>()

/** useState for a page's search, filters and sort: coming back to the page
 *  finds them as they were left, opening it anew starts over. `name` must be
 *  the page's only one. */
export function useKept<T>(name: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const key = useRef('')
  if (!key.current) key.current = `${placeKey(nav.here())}|${name}`
  const [value, setValue] = useState<T>(() => (
    nav.cameBack() && kept.has(key.current) ? kept.get(key.current) as T
      : typeof initial === 'function' ? (initial as () => T)() : initial
  ))
  useEffect(() => { kept.set(key.current, value) }, [value])
  return [value, setValue]
}

/** useEffect for what a change of `deps` resets (the page of a list, say). It
 *  doesn't run on mount, where it would undo what was kept. */
export function useOnChange(run: () => void, deps: readonly unknown[]): void {
  const seen = useRef(deps)
  useEffect(() => {
    if (deps.every((d, i) => Object.is(d, seen.current[i]))) return
    seen.current = deps
    run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}
