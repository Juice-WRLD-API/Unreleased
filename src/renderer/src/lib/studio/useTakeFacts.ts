// What the bin knows about each take (lib/studio/takeInfo), filled in as takes load, and for
// every take by itself once the session is on this device.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { computePeaks, downloadsVersion, loadTake, readTake, subscribeDownloads, type LoadedTake, type ScannedSession, type Take } from '../sessionMaker'
import { factsOf, keepFacts, keptFacts, takeNotes, type TakeFacts, type TakeNote } from './takeInfo'

const worth = (t: Take): boolean => (t.kind === 'take' || t.kind === 'other') && !t.remote
const idle = (): Promise<void> => new Promise((r) => { requestIdleCallback(() => r(), { timeout: 400 }) })

export function useTakeFacts(session: ScannedSession, loaded: ReadonlyMap<string, LoadedTake>): { facts: Record<string, TakeFacts>; notes: Map<string, TakeNote[]>; known: number; total: number; working: boolean } {
  const [facts, setFacts] = useState<Record<string, TakeFacts>>({}), [ready, setReady] = useState(false), [working, setWorking] = useState(false)
  const now = useRef(facts); now.current = facts
  useSyncExternalStore(subscribeDownloads, downloadsVersion)
  const { zipPath, takes } = session, here = !!session.zip.local
  useEffect(() => {
    let off = false
    void (zipPath ? keptFacts(zipPath) : Promise.resolve({})).then((kept) => { if (!off) { setFacts((f) => ({ ...kept, ...f })); setReady(true) } })
    return () => { off = true }
  }, [zipPath])
  useEffect(() => {
    if (!ready) return
    const fresh = takes.filter((t) => worth(t) && !now.current[t.id] && loaded.has(t.id))
    if (fresh.length) setFacts((f) => ({ ...f, ...Object.fromEntries(fresh.map((t) => [t.id, factsOf(loaded.get(t.id)!.peaks)])) }))
  }, [ready, loaded, takes])
  // The rest, one after another while nothing else is going on. Only from this device: over the network it would be the whole session.
  useEffect(() => {
    if (!ready) return
    const left = takes.filter((t) => worth(t) && !now.current[t.id] && (here || t.imported))
    if (!left.length) return
    let off = false
    setWorking(true)
    void (async () => {
      let found: Record<string, TakeFacts> = {}, told = performance.now()
      const tell = (): void => { const f = found; found = {}; told = performance.now(); setFacts((cur) => ({ ...cur, ...f })) }
      for (const t of left) {
        await idle()
        if (off) return
        if (now.current[t.id]) continue
        try { found[t.id] = factsOf(t.imported ? (await loadTake(session, t)).peaks : computePeaks(await readTake(session, t))) } catch { continue }
        if (off) return
        if (performance.now() - told > 600) tell()
      }
      tell(); setWorking(false)
    })()
    return () => { off = true; setWorking(false) }
    // The session object changes with every rename; which takes there are is what counts.
  }, [ready, here, takes.length, zipPath]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ready || !zipPath) return
    const id = setTimeout(() => { void keepFacts(zipPath, Object.fromEntries(Object.entries(facts).filter(([k]) => takes.some((t) => t.id === k && !t.imported)))) }, 1500)
    return () => clearTimeout(id)
  }, [facts]) // eslint-disable-line react-hooks/exhaustive-deps
  const mine = useMemo(() => takes.filter(worth), [takes]), notes = useMemo(() => takeNotes(mine, facts), [mine, facts])
  return { facts, notes, known: mine.filter((t) => facts[t.id]).length, total: mine.length, working }
}
