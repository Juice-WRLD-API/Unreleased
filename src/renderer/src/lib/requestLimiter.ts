// Caps how many requests one burst sends at once. The server counts open
// requests per network (backend juicewrldapi/admission.py), so a list that
// fans out a request per row waits its turn here instead of being refused.

export interface RequestLimiter {
  run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T>
}

export function createRequestLimiter(maxActive: number): RequestLimiter {
  let active = 0
  const waiting: Array<() => void> = []

  const release = (): void => {
    active--
    const next = waiting.shift()
    if (next) next()
  }

  const acquire = (signal?: AbortSignal): Promise<void> => {
    if (active < maxActive) {
      active++
      return Promise.resolve()
    }
    return new Promise<void>((resolve, reject) => {
      const start = (): void => {
        signal?.removeEventListener('abort', onAbort)
        active++
        resolve()
      }
      const onAbort = (): void => {
        const at = waiting.indexOf(start)
        if (at >= 0) waiting.splice(at, 1)
        reject(new DOMException('Aborted', 'AbortError'))
      }
      if (signal?.aborted) { onAbort(); return }
      signal?.addEventListener('abort', onAbort, { once: true })
      waiting.push(start)
    })
  }

  return {
    async run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
      await acquire(signal)
      try {
        return await task()
      } finally {
        release()
      }
    },
  }
}

export const songLookups = createRequestLimiter(6)
