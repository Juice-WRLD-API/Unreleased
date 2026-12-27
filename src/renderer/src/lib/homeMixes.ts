// Home's Mixes: a few lists of songs made from what was played and liked on this
// device, the same ones all day (lib/mixPlans.ts decides what goes in them).
// Nothing about the listening leaves the device for it.
import type { Track } from '../types'
import { useStore } from '../store/useStore'
import { eraFullName, loadEraFullNames } from './eras'
import { songToTrack } from './juicewrldApi'
import { planMixes, type MixKind, type MixPlan } from './mixPlans'
import { loadMixIndex, MIX_SIZE, type MixIndex } from './mixes'
import { trackIdToSongId } from './userApi'

export interface HomeMix {
  kind: MixKind
  title: string
  /** Why it's there. */
  why: string
  tracks: Track[]
}

function named(plan: MixPlan, all: MixIndex): Pick<HomeMix, 'title' | 'why'> {
  switch (plan.kind) {
    case 'song': return { title: `Like “${all.songs.get(Number(plan.about))?.name ?? ''}”`, why: 'You had it on a lot this week' }
    case 'likes': return { title: 'From your likes', why: 'Goes with songs you liked' }
    case 'era': return { title: eraFullName(plan.about) ?? plan.about ?? '', why: 'The era you play most' }
    case 'producer': return { title: all.names.get(plan.about ?? '') ?? plan.about ?? '', why: 'The producer you play most' }
    case 'again': return { title: 'Been a while', why: 'Songs you used to play' }
    case 'new': return { title: 'New to you', why: 'Highly rated, not played yet' }
    case 'surfaced': return { title: 'Surfaced lately', why: 'Out in the past year' }
  }
}

let made: { key: string; mixes: HomeMix[] } | null = null
/** Goes up when other ones are asked for. */
let turn = 0

/**
 * Today's mixes; `other` asks for a new set. They're made again once there is a
 * good deal more to go by (the first plays and likes, signing in), not at every
 * play. Empty when there's nothing to make one of.
 */
export async function homeMixes(other = false): Promise<HomeMix[]> {
  if (other) turn++
  const { listeningPlays, likedTrackIds, account } = useStore.getState()
  const day = `${new Date().toDateString()}/${turn}`
  const much = (n: number): number => Math.round(Math.log2(n + 1))
  const key = `${day}/${account?.id ?? ''}/${much(listeningPlays.length)}/${much(likedTrackIds.length)}`
  if (made?.key === key) return made.mixes
  const [all] = await Promise.all([loadMixIndex(), loadEraFullNames().catch(() => {})])
  const plans = planMixes(all.pool, {
    plays: listeningPlays.map((p) => ({ song: p.song, at: Date.parse(p.played_at) })).filter((p) => Number.isFinite(p.at)),
    liked: new Set(likedTrackIds.map(trackIdToSongId).filter((id): id is number => id != null)),
    now: Date.now(),
  }, day, MIX_SIZE)
  const mixes = plans.map((plan) => ({
    kind: plan.kind,
    ...named(plan, all),
    tracks: plan.songs.map((s) => songToTrack(all.songs.get(s.id)!)),
  }))
  made = { key, mixes }
  return mixes
}
