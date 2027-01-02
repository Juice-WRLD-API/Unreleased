/** A TTL-cached loader. Callable to fetch (or reuse) the value; `peek` reads
 *  the live entry without starting a fetch. */
export interface TtlCache<T> {
  (): Promise<T>
  /** The in-flight or cached promise if one is live within the TTL, else
   *  null. Never starts a fetch - callers use it to reuse work someone else
   *  already paid for, and fall back to their own cheaper path when cold. */
  peek(): Promise<T> | null
}

/** For a loader that gave a stand-in (an old copy) for the real answer. */
export interface Held<T> {
  /** The real one is in after all: hand this out from now on. */
  replace(data: T): void
  /** Ask again this soon, not after the whole TTL. */
  retryIn(ms: number): void
}

export function createTtlCache<T>(ttlMs: number, fetcher: (held: Held<T>) => Promise<T>): TtlCache<T> {
  let cache: { promise: Promise<T>; ts: number } | null = null
  const fresh = (): boolean => cache != null && Date.now() - cache.ts <= ttlMs
  const load = function load(): Promise<T> {
    if (!fresh()) {
      const mine = { ts: Date.now() } as { promise: Promise<T>; ts: number }
      mine.promise = fetcher({
        replace: (data) => { mine.promise = Promise.resolve(data); mine.ts = Date.now() },
        retryIn: (ms) => { mine.ts = Date.now() - ttlMs + ms },
      })
      cache = mine
    }
    const entry = cache!
    entry.promise.catch(() => { if (cache === entry) cache = null })
    return entry.promise
  } as TtlCache<T>
  load.peek = (): Promise<T> | null => (fresh() ? cache!.promise : null)
  return load
}
