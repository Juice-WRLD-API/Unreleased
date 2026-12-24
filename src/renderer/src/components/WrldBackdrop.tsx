import { useEffect, useRef } from 'react'
import { Backdrops } from '../desktop/lyrics/backdrops'
import { onLyricBackdrop, onLyricPace } from '../lib/wrldCues'

// What the lyrics put behind themselves for a few seconds (Fisheye's "dark", "night", "fire", "rain", "ocean"…,
// desktop/lyrics/backdrops.ts): over WRLD's whole background - cover, visualizer, video, Edge light - and under
// everything else on the page.
export default function WrldBackdrop(): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const backdrops = new Backdrops(ref.current!)
    const stopShow = onLyricBackdrop((kind, seconds, color) => backdrops.show(kind, seconds, color))
    const stopPace = onLyricPace((rate, seconds) => backdrops.pace(rate, seconds))
    return () => { stopShow(); stopPace() }
  }, [])
  return <div ref={ref} className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden />
}
