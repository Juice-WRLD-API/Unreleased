// Open/closed state for the outage runner game (components/RunnerGame.tsx).
// Kept outside React so the outage banner, the Status page and the terminal
// can all open it. Main window only; App mounts the game.
import { useSyncExternalStore } from 'react'

let open = false
const listeners = new Set<() => void>()

function set(next: boolean): void {
  if (open === next) return
  open = next
  listeners.forEach((l) => l())
}

export const openRunnerGame = (): void => set(true)
export const closeRunnerGame = (): void => set(false)
export const isRunnerGameOpen = (): boolean => open

function subscribe(l: () => void): () => void {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

export function useRunnerGameOpen(): boolean {
  return useSyncExternalStore(subscribe, isRunnerGameOpen, isRunnerGameOpen)
}

const BEST_KEY = 'unreleased:runnerBest'

export function runnerBest(): number {
  try { return Math.max(0, Number(localStorage.getItem(BEST_KEY)) || 0) } catch { return 0 }
}

export function saveRunnerBest(score: number): void {
  try { localStorage.setItem(BEST_KEY, String(Math.floor(score))) } catch { /* private window */ }
}
