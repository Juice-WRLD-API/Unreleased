// Community works (Discography → Community works, /community-works): every
// session edit, archive remix or edit, and approved fan upload in one list,
// each tied to the song it comes from where that can be worked out.
//
// Three sources, all public:
// - Session edits: the primary channel's `Session Edits/<n. Era (Sessions)>/`
//   folders (lib/sessionEditsApi), linked to songs the way playback links them.
// - Archive remixes and edits: seven of the primary channel's
//   `Remixes & Edits/` folders. The others there (Features, Live, OG, Tracks…)
//   aren't edits, so they stay out.
// - Community-made: approved fan uploads (`/accounts/community-edits/public/`,
//   backend docs/23-community-edits.md), with who made them.
import type { Track } from '../types'
import {
  apiFilePathToTrack, buildImageUrl, listFilesRecursive, loadAllSongs, normalizeSongTitle, parseDuration,
  type JWApiSong,
} from './juicewrldApi'
import { loadSessionEditFiles, loadSessionEditLinks } from './sessionEditsApi'
import { listPublicCommunityEdits, type CommunityEdit, type CommunityEditKind } from './communityEditsApi'
import { routeUrl } from './apiServers'

export type WorkSource = 'session' | 'archive' | 'community'

export const WORK_SOURCE_LABELS: Record<WorkSource, string> = {
  session: 'Session edits',
  archive: 'Remixes and edits',
  community: 'Community-made',
}

export interface WorkSong {
  id: number
  name: string
  imageUrl?: string
}

export interface CommunityWork {
  /** The track id it plays under, unique across sources. */
  id: string
  source: WorkSource
  title: string
  /** Short label for the badge: Session edit, Remix, Stem edit… */
  kind: string
  /** Section it is listed under: the era for session edits, the kind for
   *  archive files, "Community-made" for fan uploads. */
  group: string
  /** Sorts sections: era number, folder order. */
  groupOrder: number
  /** Seconds, 0 when unknown. */
  duration: number
  song: WorkSong | null
  /** Who made it (fan uploads only). */
  maker: { id: number; name: string } | null
  /** ISO time it arrived, when known. */
  addedAt: string | null
  /** Where it sits in Files, for Show in Files. */
  file: { path: string; channel: string | null } | null
  /** The submission behind a fan upload, for trusted accounts' Edit and Take down. */
  edit: CommunityEdit | null
  track: Track
}

export interface CommunityWorks {
  works: CommunityWork[]
  /** Sources that failed to load; the rest still show. */
  failed: WorkSource[]
}

/** The `Remixes & Edits/` folders that hold edits, in the order they're listed. */
export const ARCHIVE_EDIT_FOLDERS: { folder: string; kind: string }[] = [
  { folder: 'Remix', kind: 'Remix' },
  { folder: 'Remixes', kind: 'Remix' },
  { folder: 'Edit', kind: 'Edit' },
  { folder: 'Edits', kind: 'Edit' },
  { folder: 'Stem Edit', kind: 'Stem edit' },
  { folder: 'Remaster', kind: 'Remaster' },
  { folder: 'Extended', kind: 'Extended' },
]
const ARCHIVE_ROOT = 'Remixes & Edits'

export const COMMUNITY_KIND_LABELS: Record<CommunityEditKind | 'studio_edit' | 'remaster', string> = {
  remix: 'Remix',
  session_edit: 'Session edit',
  stem_edit: 'Stem edit',
  studio_edit: 'Studio edit',
  remaster: 'Fan remaster',
  other: 'Edit',
}

const AUDIO = /\.(mp3|wav|flac|m4a|aac|ogg|opus|aiff?)$/i

function workSong(song: JWApiSong | undefined): WorkSong | null {
  return song ? { id: song.id, name: song.name, imageUrl: buildImageUrl(song.image_url) } : null
}

/** "9. Death Race For Love (Sessions)" → era 9, "Death Race For Love". */
function eraFolder(folder: string): { label: string; order: number } {
  const m = /^\s*(\d+)\.\s*(.*)$/.exec(folder)
  const label = (m ? m[2] : folder).replace(/\s*\(Sessions?\)\s*$/i, '').trim() || folder
  return { label, order: m ? Number(m[1]) : 999 }
}

/** A file title down to the song it names: brackets ("(Remix)", "[Prod. X]"),
 *  a stray "mp3" left in the name and punctuation all go. */
function songKey(title: string): string {
  return normalizeSongTitle(title.replace(/[[(][^)\]]*[)\]]/g, ' ').replace(/\b(mp3|wav|flac|m4a)\b/gi, ' '))
}

const CATEGORY_RANK: Record<JWApiSong['category'], number> = { released: 0, unreleased: 1, unsurfaced: 2, recording_session: 3 }

/** Loose title → song. Where titles collide the released song wins, then
 *  unreleased; a tie at the same rank is left unmatched rather than guessed. */
function songIndex(songs: JWApiSong[]): Map<string, JWApiSong> {
  const best = new Map<string, { song: JWApiSong; rank: number; tie: boolean }>()
  for (const song of songs) {
    const key = songKey(song.name)
    if (!key) continue
    const rank = CATEGORY_RANK[song.category] ?? 9
    const cur = best.get(key)
    if (!cur || rank < cur.rank) best.set(key, { song, rank, tie: false })
    else if (rank === cur.rank && cur.song.id !== song.id) cur.tie = true
  }
  const out = new Map<string, JWApiSong>()
  for (const [key, v] of best) if (!v.tie) out.set(key, v.song)
  return out
}

async function sessionWorks(songsById: Map<number, JWApiSong>): Promise<CommunityWork[]> {
  const [files, links] = await Promise.all([loadSessionEditFiles(''), loadSessionEditLinks('')])
  const songByPath = new Map<string, number>()
  for (const [songId, link] of links) songByPath.set(link.path, songId)
  return files.filter((f) => AUDIO.test(f.path)).map((f): CommunityWork => {
    const era = eraFolder(f.era)
    const songId = songByPath.get(f.path)
    const track = apiFilePathToTrack(f.path)
    const duration = parseDuration(f.duration)
    return {
      id: track.id,
      source: 'session',
      title: f.name,
      kind: 'Session edit',
      group: era.label,
      groupOrder: era.order,
      duration,
      song: workSong(songId != null ? songsById.get(songId) : undefined),
      maker: null,
      addedAt: null,
      file: { path: f.path, channel: null },
      edit: null,
      track: { ...track, duration },
    }
  })
}

async function archiveWorks(index: Map<string, JWApiSong>): Promise<CommunityWork[]> {
  const perFolder = await Promise.all(ARCHIVE_EDIT_FOLDERS.map(async ({ folder, kind }, order) => {
    const entries = await listFilesRecursive(`${ARCHIVE_ROOT}/${folder}`)
    return entries.filter((e) => AUDIO.test(e.name)).map((e): CommunityWork => {
      const track = apiFilePathToTrack(e.path, e.name)
      const duration = parseDuration(e.duration)
      return {
        id: track.id,
        source: 'archive',
        title: track.title,
        kind,
        group: kind === 'Remix' ? 'Remixes' : kind === 'Edit' ? 'Edits' : kind === 'Stem edit' ? 'Stem edits' : kind === 'Remaster' ? 'Remasters' : kind,
        groupOrder: order,
        duration,
        song: workSong(index.get(songKey(track.title))),
        maker: null,
        addedAt: e.modified ?? null,
        file: { path: e.path, channel: null },
        edit: null,
        track: { ...track, duration },
      }
    })
  }))
  return perFolder.flat()
}

/** A fan upload as a track: from its place in Files once filed there, else
 *  from the submission's own public audio. */
export function communityEditTrack(edit: CommunityEdit, imageUrl?: string): Track {
  const base = edit.comp_path
    ? apiFilePathToTrack(edit.comp_path, undefined, edit.comp_channel ?? undefined)
    : {
        ...apiFilePathToTrack(`community-edit-${edit.id}.${edit.extension || 'mp3'}`),
        id: `community-edit-${edit.id}`,
        streamUrl: routeUrl(`/accounts/community-edits/${edit.id}/audio/`),
        imageUrl: undefined,
      }
  return {
    ...base,
    title: edit.title,
    artist: edit.submitter_username ? `Juice WRLD · ${edit.submitter_username}` : 'Juice WRLD',
    album: 'Community-made',
    duration: edit.duration || 0,
    imageUrl: base.imageUrl ?? imageUrl,
  }
}

async function allApprovedEdits(): Promise<CommunityEdit[]> {
  const out: CommunityEdit[] = []
  for (let offset = 0; offset < 5000;) {
    const page = await listPublicCommunityEdits({ limit: 200, offset })
    out.push(...page.results)
    offset += page.results.length
    if (page.results.length === 0 || offset >= page.count) break
  }
  return out
}

/** An approved fan upload as the page lists it. */
export function communityEditWork(edit: CommunityEdit, songsById?: Map<number, JWApiSong>): CommunityWork {
  const song = workSong(edit.song != null ? songsById?.get(edit.song) : undefined)
    ?? (edit.song != null && edit.song_name ? { id: edit.song, name: edit.song_name } : null)
  const track = communityEditTrack(edit, song?.imageUrl)
  return {
    id: track.id,
    source: 'community',
    title: edit.title,
    kind: COMMUNITY_KIND_LABELS[edit.kind as keyof typeof COMMUNITY_KIND_LABELS] ?? 'Edit',
    group: 'Community-made',
    groupOrder: 0,
    duration: edit.duration || 0,
    song,
    maker: edit.submitter_id != null && edit.submitter_username ? { id: edit.submitter_id, name: edit.submitter_username } : null,
    addedAt: edit.reviewed_at ?? edit.created_at,
    file: edit.comp_path ? { path: edit.comp_path, channel: edit.comp_channel } : null,
    edit,
    track,
  }
}

async function communityUploads(songsById: Map<number, JWApiSong>): Promise<CommunityWork[]> {
  const edits = await allApprovedEdits()
  return edits.map((edit) => communityEditWork(edit, songsById))
}

async function fetchCommunityWorks(): Promise<CommunityWorks> {
  const songs = await loadAllSongs().catch(() => [] as JWApiSong[])
  const songsById = new Map(songs.map((s) => [s.id, s]))
  const index = songIndex(songs)
  const sources: [WorkSource, Promise<CommunityWork[]>][] = [
    ['community', communityUploads(songsById)],
    ['session', sessionWorks(songsById)],
    ['archive', archiveWorks(index)],
  ]
  const settled = await Promise.allSettled(sources.map(([, p]) => p))
  const works: CommunityWork[] = []
  const failed: WorkSource[] = []
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') works.push(...r.value)
    else failed.push(sources[i][0])
  })
  // A file can sit in two folders; keep the first.
  const seen = new Set<string>()
  const unique = works.filter((w) => (seen.has(w.id) ? false : (seen.add(w.id), true)))
  if (failed.length === sources.length) throw settled.find((r): r is PromiseRejectedResult => r.status === 'rejected')!.reason
  return { works: unique, failed }
}

let cached: { at: number; promise: Promise<CommunityWorks> } | null = null

/** Everything the page lists, kept for five minutes. `force` loads again
 *  (Try again after a source failed). */
export function loadCommunityWorks(force = false): Promise<CommunityWorks> {
  if (!force && cached && Date.now() - cached.at < 5 * 60_000) return cached.promise
  const promise = fetchCommunityWorks()
  cached = { at: Date.now(), promise }
  promise.catch(() => { if (cached?.promise === promise) cached = null })
  return promise
}

/** Puts a changed fan upload in place of `id` in the kept list (or takes it
 *  out with null), so the page shows the change on its next visit too. */
export function replaceCachedWork(list: CommunityWorks, id: string, work: CommunityWork | null): CommunityWorks {
  const swap = (l: CommunityWorks): CommunityWorks => ({
    ...l,
    works: work ? l.works.map((w) => (w.id === id ? work : w)) : l.works.filter((w) => w.id !== id),
  })
  const next = swap(list)
  if (cached) cached = { at: cached.at, promise: cached.promise.then((l) => (l === list ? next : swap(l))) }
  return next
}

/** Matches a work against a search: its title, its song and who made it. */
export function workMatches(w: CommunityWork, q: string): boolean {
  if (!q) return true
  const needle = q.toLowerCase()
  return w.title.toLowerCase().includes(needle)
    || !!w.song?.name.toLowerCase().includes(needle)
    || !!w.maker?.name.toLowerCase().includes(needle)
    || w.kind.toLowerCase().includes(needle)
}
