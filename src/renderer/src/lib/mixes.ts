// Mixes of songs that go well with others, worked out on this device from the
// catalogue (lib/songMix.ts does the picking): "Start a mix" in a song's menu,
// the terminal's `mix`, and what Autoplay puts after the queue.
import type { Track } from '../types'
import { useStore } from '../store/useStore'
import { showAppToast } from './appToast'
import { personKey } from './discoveryApi'
import { loadAllSongs, songToTrack, type JWApiSong } from './juicewrldApi'
import { songDates } from './onThisDay'
import { isSongLiked } from './searchLookups'
import { getSongRelated } from './songExtrasApi'
import { mixTitle, pickMix, type MixSong } from './songMix'
import { songBpm } from './trackerSearch'
import { trackIdToSongId } from './userApi'

export const MIX_SIZE = 25

/** Shorter than this it's a snippet or a tag, not a song for a mix. */
const MIN_SECONDS = 60
/** How long to wait for what other listeners played after the song. */
const RELATED_WAIT_MS = 2500

const seconds = (length: string | null | undefined): number =>
  (length ?? '').split(':').reduce((sum, part) => sum * 60 + (Number(part) || 0), 0)

export interface MixIndex {
  byId: Map<number, MixSong>
  byTitle: Map<string, MixSong>
  /** Songs with audio that can go in a mix. */
  pool: MixSong[]
  songs: Map<number, JWApiSong>
  /** A producer's name as it's mostly written, by its key. */
  names: Map<string, string>
}
let index: { from: JWApiSong[]; built: MixIndex } | null = null

const dayOf = (d: { year: number; month: number; day: number } | undefined): number | null =>
  d ? Date.UTC(d.year, d.month - 1, d.day) / 86_400_000 : null

export async function loadMixIndex(): Promise<MixIndex> {
  const from = await loadAllSongs()
  if (index?.from === from) return index.built
  const built: MixIndex = { byId: new Map(), byTitle: new Map(), pool: [], songs: new Map(), names: new Map() }
  for (const s of from) {
    const dates = songDates(s)
    const producers = (s.producers ?? '').split(/[,&/;\n]/).map((name) => name.trim())
    for (const name of producers) if (!built.names.has(personKey(name))) built.names.set(personKey(name), name)
    const song: MixSong = {
      id: s.id,
      title: mixTitle(s.name),
      era: s.era?.name ?? null,
      category: s.category,
      producers: producers.map(personKey).filter((p) => p && p !== 'unknown'),
      tempo: songBpm(s),
      key: s.key ?? null,
      day: dayOf(dates.find((d) => d.kind === 'recorded')),
      surfaced: dayOf(dates.find((d) => d.kind === 'surfaced')),
      rating: s.rating_avg ?? null,
      ratings: s.rating_count ?? 0,
    }
    built.byId.set(s.id, song)
    built.songs.set(s.id, s)
    if (!s.path || seconds(s.length) < MIN_SECONDS) continue
    built.pool.push(song)
    if (!built.byTitle.has(song.title)) built.byTitle.set(song.title, song)
  }
  index = { from, built }
  return built
}

/** The catalogue song behind a track. A file of his from this PC or the archive goes by its title. */
function seedOf(track: Track, all: MixIndex): MixSong | null {
  const id = trackIdToSongId(track.id)
  if (id != null) return all.byId.get(id) ?? null
  if (!/juice\s*wrld/i.test(`${track.artist} ${track.albumArtist}`)) return null
  return all.byTitle.get(mixTitle(track.title)) ?? null
}

/**
 * Up to `count` songs that go well after `seeds`, in the order to play them.
 * None of `queued` comes again, in any version. Empty when no seed is a song
 * of the catalogue.
 */
export async function mixAfter(seeds: readonly Track[], count = MIX_SIZE, queued: readonly Track[] = []): Promise<Track[]> {
  const all = await loadMixIndex()
  const from = seeds.map((t) => seedOf(t, all)).filter((s): s is MixSong => !!s)
  if (!from.length) return []
  const alsoPlayed = await Promise.race([
    getSongRelated(from[0].id).then((r) => r.also_played.map((s) => s.id), () => [] as number[]),
    new Promise<number[]>((done) => setTimeout(done, RELATED_WAIT_MS, [])),
  ])
  const titles = new Set([...seeds, ...queued].map((t) => seedOf(t, all)?.title ?? mixTitle(t.title)))
  const pool = all.pool.filter((s) => !titles.has(s.title))
  const { playHistory } = useStore.getState()
  const picks = pickMix(from, pool, count, {
    alsoPlayed,
    liked: new Set(pool.filter((s) => isSongLiked(s.id)).map((s) => s.id)),
    recent: new Set(playHistory.map((t) => trackIdToSongId(t.id)).filter((id): id is number => id != null)),
  })
  return picks.map((s) => songToTrack(all.songs.get(s.id)!))
}

const songs = (n: number): string => `${n} similar ${n === 1 ? 'song' : 'songs'}`

/**
 * Plays a song and a mix after it. The song that's on already keeps playing
 * and only what comes after it changes, with a way back. Returns how many
 * songs came up; 0 when there was nothing to go by.
 */
export async function startMix(track: Track): Promise<number> {
  let mix: Track[] = []
  try {
    mix = await mixAfter([track])
  } catch {
    showAppToast('Couldn’t load the songs for a mix')
    return 0
  }
  if (!mix.length) {
    showAppToast(`Nothing to go by for a mix from “${track.title}”`, { tone: 'info' })
    return 0
  }
  const s = useStore.getState()
  const note = `Mix from “${track.title}”: ${songs(mix.length)} up next`
  if (s.currentTrack?.id !== track.id || s.radioFmActive) {
    s.playCollection([track, ...mix])
    showAppToast(note, { tone: 'info' })
    return mix.length
  }
  const before = {
    queue: s.queue, queueOriginal: s.queueOriginal, queueIndex: s.queueIndex, queueFilter: s.queueFilter,
    queueSource: s.queueSource, queueSongPool: s.queueSongPool,
    radioMode: s.radioMode, radioNext: s.radioNext, radioFilter: s.radioFilter,
  }
  s.clearQueue()
  s.insertInQueue(mix, null)
  const { queue: made } = useStore.getState()
  showAppToast(note, {
    tone: 'info',
    action: { label: 'Undo', onClick: () => { if (useStore.getState().queue === made) useStore.setState(before) } },
  })
  return mix.length
}
