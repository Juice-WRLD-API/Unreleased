import { useEffect, useState, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { errorMessage } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { Pane } from './adminQueue'

// Small pieces the Support bot admin tab's sections share (SupportBotAdminTab, SupportBotRecords, SupportBotKnowledge).

export function Loading(): JSX.Element {
  return <div className="py-10 flex justify-center"><Loader2 size={18} className="animate-spin text-text-muted" /></div>
}

export function EmptyPane({ children }: { children: ReactNode }): JSX.Element {
  return <Pane><p className="text-xs text-text-muted text-center py-2">{children}</p></Pane>
}

/** A load error, saying so when the service itself isn't behind /juicewrld/support/ yet. */
export function supportError(e: unknown, fallback: string): string {
  const msg = errorMessage(e, fallback)
  return /\b(404|502|504)\b/.test(msg) && !/ticket|article|conversation|message|note|question|file/i.test(msg)
    ? `${fallback} The support service may not be reachable at /juicewrld/support/ yet (${msg}).`
    : msg
}

export function failToast(what: string, e: unknown): void {
  showAppToast(`Couldn't ${what}: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
}

export function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = window.setTimeout(() => setV(value), ms)
    return () => window.clearTimeout(t)
  }, [value, ms])
  return v
}
