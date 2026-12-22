import { useStore } from '../store/useStore'
import { IS_MOBILE } from './platform'

// Reduce effects (Settings → Appearance → Effects, `set reduce-effects`): the
// glass chrome's backdrop blurs, the liquid lens and the WRLD skin's moving
// backdrop all cost GPU time every frame, which a laptop's basic integrated
// graphics can't spare. With it on, html.reduce-effects swaps the blurs for
// denser fills (index.css), the lens stays off and the skin's visualizer only
// runs on the WRLD tab. 'auto' turns it on for low-end machines.

export type ReduceEffectsMode = 'auto' | 'on' | 'off'

/** Four threads or fewer (an i3, a Celeron, a Pentium), or under 8 GB of
 *  memory. Chromium caps `deviceMemory` at 8, so it can only tell machines
 *  below that apart. Phones are left out: iPhones report few cores whatever
 *  they can do, so 'auto' would take the glass off all of them. */
export const LOW_END_DEVICE: boolean = (() => {
  if (typeof navigator === 'undefined' || IS_MOBILE) return false
  const cores = navigator.hardwareConcurrency || 0
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  return (cores > 0 && cores <= 4) || (memory != null && memory < 8)
})()

export const effectsReduced = (mode: ReduceEffectsMode): boolean =>
  mode === 'on' || (mode === 'auto' && LOW_END_DEVICE)

/** Keeps html.reduce-effects in step with the setting, in every window. */
export function installReduceEffects(): void {
  const setClass = (mode: ReduceEffectsMode): void => {
    document.documentElement.classList.toggle('reduce-effects', effectsReduced(mode))
  }
  setClass(useStore.getState().reduceEffects)
  useStore.subscribe((s, prev) => { if (s.reduceEffects !== prev.reduceEffects) setClass(s.reduceEffects) })
}
