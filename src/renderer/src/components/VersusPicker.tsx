// 1v1 for every game that has it: Heardle (its own panel), Wordle and HiLo
// (GameVersusPanel). Heardle's Versus tab and the games home both show this.
import { useState } from 'react'
import { GlassSegmented } from './GlassSegmented'
import HeardleVersusPanel from './HeardleVersusPanel'
import GameVersusPanel from './GameVersusPanel'
import type { VersusGame } from '../lib/gamesApi'

const KEY = 'unreleased:games:versus'

function readGame(fallback: VersusGame): VersusGame {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'heardle' || v === 'wordle' || v === 'hilo' ? v : fallback
  } catch {
    return fallback
  }
}

/** `initial` opens on that game (Heardle's page passes 'heardle'); without it
 *  the picker reopens on the last game chosen. */
export default function VersusPicker({ initial, onClose }: { initial?: VersusGame; onClose?: () => void }): JSX.Element {
  const [game, setGame] = useState<VersusGame>(() => initial ?? readGame('heardle'))
  const choose = (g: VersusGame): void => {
    setGame(g)
    try { localStorage.setItem(KEY, g) } catch {}
  }
  return (
    <div>
      <div className="flex justify-center mb-4">
        <GlassSegmented<VersusGame>
          ariaLabel="1v1 game"
          value={game}
          onChange={choose}
          options={[{ value: 'heardle', label: 'Heardle' }, { value: 'wordle', label: 'Wordle' }, { value: 'hilo', label: 'HiLo' }]}
        />
      </div>
      {/* One panel at a time: each opens the match socket, and two would both get the pairing. */}
      {game === 'heardle'
        ? <HeardleVersusPanel embedded onClose={onClose ?? (() => {})} />
        : <GameVersusPanel key={game} game={game} />}
    </div>
  )
}
