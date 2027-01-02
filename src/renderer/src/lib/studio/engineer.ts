// The engineer's own session: finds the Pro Tools files inside a session's zip and
// turns one into Studio's lanes, clips, markers and tempo. Their mix (volumes, effects)
// isn't in what ptx.ts reads, so every lane starts at 0 dB.
import type { ScannedSession, SmClip, SmMarker, SmProject, SmTrack, Take } from '../sessionMaker'
import { readEntry, type ZipEntry } from '../remoteZip'
import { parsePtx, type PtxClip, type PtxSession, type PtxTrack } from './ptx'
import { uid } from './id'

export interface EngineerFile {
  entry: ZipEntry
  name: string
  /** One of Pro Tools' own automatic copies. */
  backup: boolean
}

const fileName = (path: string): string => path.split('/').pop() ?? path
const natural = (a: string, b: string): number => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

/** The Pro Tools sessions in a zip, the likeliest one to want first: real sessions with
 *  the last version on top (a far smaller file is an empty start), then the backups. */
export function engineerFiles(entries: readonly ZipEntry[]): EngineerFile[] {
  const all = entries
    .filter((e) => !e.isDir && e.size > 0x40 && /\.pt[xf]$/i.test(e.name) && !/(^|\/)(__MACOSX\/|\._)/.test(e.name))
    .map((entry) => ({ entry, name: fileName(entry.name).replace(/\.pt[xf]$/i, ''), backup: /session file backups\/|\.bak\.\d+\.pt[xf]$/i.test(entry.name) }))
  const most = Math.max(0, ...all.filter((f) => !f.backup).map((f) => f.entry.size))
  const thin = (f: EngineerFile): number => Number(!f.backup && f.entry.size < most * 0.4)
  return all.sort((a, b) => Number(a.backup) - Number(b.backup) || thin(a) - thin(b) || natural(b.name, a.name))
}

const read = new Map<string, Promise<PtxSession>>()

export function readEngineerFile(session: ScannedSession, f: EngineerFile): Promise<PtxSession> {
  const key = `${session.zipPath}\u0000${f.entry.name}`
  let p = read.get(key)
  if (!p) {
    p = readEntry(session.zip, f.entry).then((raw) => {
      const s = parsePtx(new Uint8Array(raw))
      if (!s) throw new Error('This Pro Tools file can’t be read')
      return s
    })
    p.catch(() => read.delete(key))
    read.set(key, p)
  }
  return p
}

export interface EngineerTrack {
  index: number
  name: string
  stereo: boolean
  clips: number
  /** Clips whose recording isn't in the zip. */
  missing: number
  takes: Set<string>
}

export interface EngineerPlan {
  session: PtxSession
  tracks: EngineerTrack[]
  /** Recordings the arrangement uses that aren't in the zip. */
  missingFiles: string[]
  /** The take behind each of the session's files, by index. */
  takeOf: (Take | undefined)[]
  bpm: number | null
}

/** Pairs a Pro Tools session's recordings with the zip's takes. Two takes can share a
 *  name in different folders; the one nearest the session file is meant. */
export function planEngineer(session: PtxSession, takes: readonly Take[], from: string, namedBpm: number | null): EngineerPlan {
  const home = from.split('/').slice(0, -1).join('/')
  const byName = new Map<string, Take[]>()
  const stem = (n: string): string => `/${n.toLowerCase().replace(/(\.[lr])?\.\w+$/, '')}`
  for (const t of takes) for (const e of t.entries) for (const k of [fileName(e.name).toLowerCase(), stem(fileName(e.name))]) {
    const list = byName.get(k)
    if (!list) byName.set(k, [t])
    else if (!list.includes(t)) list.push(t)
  }
  const near = (t: Take): number => {
    const a = home.split('/'), b = t.entries[0].name.split('/')
    let n = 0
    while (n < a.length && n < b.length && a[n] === b[n]) n++
    return n * 100 - b.length
  }
  const takeOf = session.files.map((f) => {
    const found = byName.get(f.name.toLowerCase()) ?? byName.get(`${f.name}.wav`.toLowerCase())
      // The beat is sometimes only there as the MP3 it was made from.
      ?? byName.get(stem(f.name))
    return found && [...found].sort((a, b) => near(b) - near(a))[0]
  })
  const missing = new Set<string>()
  const tracks = session.tracks.map((t, index): EngineerTrack => {
    const used = new Set<string>()
    let gone = 0
    for (const c of t.clips) {
      const take = takeOf[c.file]
      if (take) used.add(take.id)
      else { gone++; missing.add(session.files[c.file].name) }
    }
    return { index, name: t.name, stereo: t.channels > 1, clips: t.clips.length, missing: gone, takes: used }
  }).filter((t) => t.clips > 0)
  // 120 is what Pro Tools says when nobody set a tempo: the beat's own name knows better.
  const bpm = session.bpm != null && (session.bpm !== 120 || !namedBpm) ? Math.round(session.bpm * 1000) / 1000 : namedBpm
  return { session, tracks, missingFiles: [...missing], takeOf, bpm }
}

/** Where clips on one track overlap, Pro Tools plays only the later one. */
export function layered(clips: readonly PtxClip[]): PtxClip[] {
  let out: PtxClip[] = []
  for (const c of [...clips].sort((a, b) => a.start - b.start)) {
    const end = c.start + c.length
    out = out.flatMap((o) => {
      const oEnd = o.start + o.length
      if (oEnd <= c.start || o.start >= end) return [o]
      const parts: PtxClip[] = []
      if (o.start < c.start) parts.push({ ...o, length: c.start - o.start })
      if (oEnd > end) parts.push({ ...o, start: end, offset: o.offset + end - o.start, length: oEnd - end })
      return parts
    })
    out.push(c)
  }
  return out.sort((a, b) => a.start - b.start)
}

const BEAT_NAME = /\b(beat|instrumental|inst|2 ?trk|two ?track|2mix|bpm|music)\b/i

/** The plan's tracks as Studio's. `pick` holds the indexes of the tracks to bring. */
export function engineerTracks(plan: EngineerPlan, pick: ReadonlySet<number>): SmTrack[] {
  const { session } = plan, sr = session.sampleRate
  const toClips = (t: PtxTrack): SmClip[] => layered(t.clips).flatMap((c) => {
    const take = plan.takeOf[c.file]
    if (!take) return []
    // A clip can't run past its recording (a few samples off after a file was cut).
    const offset = c.offset / sr, length = Math.min(c.length / sr, (take.duration ?? Infinity) - offset)
    if (length < 0.002) return []
    const name = c.name.replace(/\.[LR]$/, '').trim()
    return [{ id: uid(), takeId: take.id, start: c.start / sr, offset, length, gain: 1, fadeIn: 0, fadeOut: 0, ...(name && name !== take.name ? { name } : {}) }]
  })
  const out = plan.tracks.filter((t) => pick.has(t.index)).map((t): SmTrack => ({
    id: uid(), name: t.name, gain: 1, muted: false, solo: false, clips: toClips(session.tracks[t.index]),
  })).filter((t) => t.clips.length)
  const kind = new Map(plan.takeOf.flatMap((t) => (t ? [[t.id, t.kind] as const] : [])))
  const beat = out.find((t) => t.clips.some((c) => kind.get(c.takeId) === 'beat')) ?? out.find((t) => BEAT_NAME.test(t.name))
  if (beat) beat.role = 'beat'
  return beat ? [beat, ...out.filter((t) => t !== beat)] : out
}

/** The project with the engineer's arrangement in it: instead of what's on the timeline,
 *  or on new lanes under it. */
export function applyEngineer(p: SmProject, plan: EngineerPlan, pick: ReadonlySet<number>, keep: boolean): SmProject {
  const tracks = engineerTracks(plan, pick)
  const markers = plan.session.markers.map((m): SmMarker => ({ id: uid(), at: m.at, name: m.name || 'Marker', section: true }))
  if (keep) {
    // One beat is enough.
    const has = p.tracks.some((t) => t.role === 'beat' && t.clips.length)
    return {
      ...p,
      tracks: [...p.tracks.filter((t) => t.clips.length), ...tracks.map((t) => { const { role, ...rest } = t; return role && !has ? t : rest })],
      ...(!p.markers?.length && markers.length ? { markers } : {}),
    }
  }
  // Bar 1 is the start of a session with a real tempo; otherwise it's where the beat comes in.
  const beatAt = tracks.find((t) => t.role === 'beat')?.clips[0]?.start ?? 0
  const real = plan.bpm != null && plan.bpm === (plan.session.bpm == null ? null : Math.round(plan.session.bpm * 1000) / 1000)
  let gridOffset = beatAt
  if (real) {
    // ...unless the beat clearly sits between that grid's sixteenths.
    const step = 15 / plan.bpm!, off = beatAt - Math.round(beatAt / step) * step
    gridOffset = Math.abs(off) < 0.03 ? 0 : beatAt
  }
  const { folders: _, ...rest } = p
  return { ...rest, tracks, bpm: plan.bpm ?? p.bpm, gridOffset, markers: markers.length ? markers : p.markers, loop: null }
}

/** Bytes the picked tracks' recordings take to stream. */
export function engineerBytes(plan: EngineerPlan, pick: ReadonlySet<number>, takes: readonly Take[]): number {
  const used = new Set(plan.tracks.filter((t) => pick.has(t.index)).flatMap((t) => [...t.takes]))
  return takes.reduce((s, t) => (used.has(t.id) ? s + t.entries.reduce((n, e) => n + e.compressedSize, 0) : s), 0)
}
