import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useStore } from '../store/useStore'
import { getWrldFootage, onWrldFootageChange, type WrldFootageClip } from '../lib/wrldFootageApi'
import { attachFootage, footageShown, setFootageClips, setFootagePlaying } from '../lib/wrldFootage'

// Footage of Juice in WRLD while the song has no video of its own (WrldMusicVideo decides when). The reel itself,
// with its two <video> elements, is lib/wrldFootage.ts and outlives this component.

const FADE_MS = 600

let keptClips: WrldFootageClip[] | null = null

export default function WrldFootage({ active, onVisible }: {
  /** Wanted on screen now. */
  active: boolean
  /** The reel has a frame up and is fading in (true), or is going (false). */
  onVisible: (visible: boolean) => void
}): JSX.Element | null {
  const [clips, setClips] = useState<WrldFootageClip[] | null>(keptClips)
  useEffect(() => {
    let live = true
    const load = (force: boolean): void => {
      getWrldFootage(force).then((c) => { if (live) { keptClips = c; setClips(c) } }, (err) => console.warn('[WrldFootage]', err))
    }
    load(false)
    const off = onWrldFootageChange(() => load(true))
    return () => { live = false; off() }
  }, [])
  useEffect(() => { if (clips) setFootageClips(clips) }, [clips])

  const on = active && !!clips?.length
  const hostRef = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(() => on && footageShown())
  const onVisibleRef = useRef(onVisible)
  onVisibleRef.current = onVisible

  useLayoutEffect(() => {
    const host = hostRef.current
    if (!on || !host) { setVisible(false); return }
    setVisible(footageShown())
    return attachFootage(host, (shown) => setVisible(shown))
  }, [on])
  useEffect(() => { onVisibleRef.current(visible) }, [visible])
  useEffect(() => () => onVisibleRef.current(false), [])

  const playing = useStore((s) => s.radioFmActive || s.isPlaying)
  useEffect(() => { if (on) setFootagePlaying(playing) }, [on, playing])

  if (!clips?.length) return null
  return (
    <div
      className="absolute inset-0 pointer-events-none overflow-hidden transition-opacity ease-[cubic-bezier(0.4,0,0.2,1)]"
      style={{ opacity: visible ? 1 : 0, transitionDuration: `${FADE_MS}ms` }}
      aria-hidden
    >
      {/* The reel's <video> elements are put in here by hand (lib/wrldFootage), so they outlive this component. */}
      <div ref={hostRef} className="absolute inset-0" />
      {/* Keeps WRLD's text readable over a bright frame. */}
      <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-black/10 to-black/40" />
    </div>
  )
}
