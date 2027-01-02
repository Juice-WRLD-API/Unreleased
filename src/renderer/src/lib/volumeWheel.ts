// The mouse wheel turns the volume up and down over anything marked
// `data-volume-wheel` (the volume button and slider of every player).
import { useStore } from '../store/useStore'

// One notch of a wheel, about 100px, moves it 5%.
const PER_PX = 0.05 / 100

/** On the document, so it runs before smoothWheel's listener on the window,
 *  which leaves an event alone once its default is prevented. */
export function installVolumeWheel(): void {
  // What a trackpad's small steps add up to before they are worth 1%.
  let left = 0
  document.addEventListener('wheel', (e) => {
    if (e.ctrlKey || !(e.target instanceof Element) || !e.target.closest('[data-volume-wheel]')) return
    e.preventDefault()
    const px = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 33 : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? e.deltaY * 100 : e.deltaY
    if (left && Math.sign(left) === Math.sign(px)) left = 0
    left -= px * PER_PX
    const percent = Math.trunc(Math.round(left * 1000) / 10)
    if (!percent) return
    left -= percent / 100
    const { volume, setVolume } = useStore.getState()
    const next = Math.max(0, Math.min(1, Math.round(volume * 100 + percent) / 100))
    if (next !== volume) setVolume(next)
  }, { passive: false })
}
