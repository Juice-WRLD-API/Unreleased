import { EQ_BANDS, EQ_BOOST_MAX, EQ_GAIN_LIMIT, sanitizeFx, type AudioFx } from './audioEffects'
import type { PartySound } from './partyApi'
import { isPartyHost, usePartyStore } from '../store/partyStore'
import { useStore } from '../store/useStore'

// A listening party sounds the way the host's player does: the host's EQ
// bands, boost and effects ride on every state frame, and members hear the
// party through them instead of their own (unless they turn that off in the
// party dialog). Nothing is written to the member's own EQ settings, so theirs
// comes back as soon as they leave, play on their own or turn it off.
// Balance and mono stay each listener's (they're about their ears and
// headphones), and so does slowed + reverb, whose speed change would pull
// them out of sync.

export interface HostSound {
  eqEnabled: boolean
  gains: number[]
  boost: number
  fx: AudioFx
}

/** What this player puts on the frames it sends: the host's own EQ. Another
 *  controller passes on the party's, so playing a song doesn't swap the
 *  party's sound for theirs. */
export function partySoundToSend(): PartySound | null {
  const p = usePartyStore.getState()
  if (!isPartyHost(p)) return p.state?.eq ?? null
  const s = useStore.getState()
  return { enabled: s.eqEnabled, gains: s.eqGains, boost: s.eqBoost, fx: { ...s.audioFx } as unknown as PartySound['fx'] }
}

const clamp = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback

let lastKey = ''
let last: HostSound | null = null

function hostSoundOf(p: ReturnType<typeof usePartyStore.getState>): HostSound | null {
  if (!p.party || !p.me || !p.useHostEq || !p.following || isPartyHost(p)) return null
  const eq = p.state?.eq
  if (!eq || !Array.isArray(eq.gains) || eq.gains.length !== EQ_BANDS.length) return null
  // Every heartbeat brings a fresh copy; hand back the same object while it's unchanged.
  const key = JSON.stringify(eq)
  if (key !== lastKey) {
    lastKey = key
    last = {
      eqEnabled: !!eq.enabled,
      gains: eq.gains.map((g) => clamp(g, -EQ_GAIN_LIMIT, EQ_GAIN_LIMIT, 0)),
      boost: clamp(eq.boost, 1, EQ_BOOST_MAX, 1),
      fx: sanitizeFx(eq.fx),
    }
  }
  return last
}

/** The host's sound while this player should use it, else null. */
export function useHostSound(): HostSound | null {
  return usePartyStore(hostSoundOf)
}

export function hostSoundNow(): HostSound | null {
  return hostSoundOf(usePartyStore.getState())
}
