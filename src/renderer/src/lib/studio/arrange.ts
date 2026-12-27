// Edits to the arrangement: cutting, joining, crossfading, taking time out or putting it
// in, copying between projects, and the automation that goes along when clips move.
import { clipSpeed, isBeatTrack, normalizeFolders, takeTime, type SmClip, type SmMarker, type SmProject, type SmTrack } from '../sessionMaker'
import { autoTarget, autoValue, shiftPoints, tidyPoints, type AutoPoint, type SmAutomation } from './automation'
import { uid } from './id'

const EPS = 1e-6
export const clipEnd = (c: SmClip): number => c.start + c.length
export const clipsOf = (p: SmProject, ids: readonly string[]): SmClip[] => { const set = new Set(ids); return p.tracks.flatMap((t) => t.clips.filter((c) => set.has(c.id))) }
export const spanOf = (clips: readonly SmClip[]): { from: number; to: number } | null => (clips.length ? { from: Math.min(...clips.map((c) => c.start)), to: Math.max(...clips.map(clipEnd)) } : null)

/** Changes some clips; `f` gives what stands in a clip's place. Tracks it leaves alone stay the same object. */
export function mapClips(p: SmProject, ids: readonly string[] | null, f: (c: SmClip, t: SmTrack) => SmClip | SmClip[] | null): SmProject {
  const set = ids && new Set(ids)
  let any = false
  const tracks = p.tracks.map((t) => {
    if (set && !t.clips.some((c) => set.has(c.id))) return t
    let mine = false
    const clips = t.clips.flatMap((c) => { if (set && !set.has(c.id)) return [c]; const x = f(c, t); if (x !== c) mine = true; return x ?? [] })
    if (!mine) return t
    any = true
    return { ...t, clips }
  })
  return any ? { ...p, tracks } : p
}

/** The clip as two, or null when `at` isn't inside it. The left part keeps the id. */
export function cutClip(c: SmClip, at: number, least = 0.005): [SmClip, SmClip] | null {
  if (at <= c.start + least || at >= clipEnd(c) - least) return null
  return [
    { ...c, length: at - c.start, fadeIn: Math.min(c.fadeIn, at - c.start), fadeOut: 0 },
    { ...c, id: uid(), start: at, offset: takeTime(c, at), length: clipEnd(c) - at, fadeIn: 0, fadeOut: Math.min(c.fadeOut, clipEnd(c) - at) },
  ]
}

/** Cuts clips at a time. `ids` null is every clip there. */
export const cutAt = (p: SmProject, ids: readonly string[] | null, at: number): SmProject => mapClips(p, ids, (c) => cutClip(c, at) ?? c)

/** Everyone in the groups these clips are in, them included. */
export function withGroups(p: SmProject, ids: readonly string[]): string[] {
  const groups = new Set(clipsOf(p, ids).map((c) => c.group).filter(Boolean))
  if (!groups.size) return [...ids]
  const more = p.tracks.flatMap((t) => t.clips.filter((c) => c.group && groups.has(c.group) && !ids.includes(c.id)).map((c) => c.id))
  return [...more, ...ids]
}
export function groupClips(p: SmProject, ids: readonly string[], on: boolean): SmProject {
  const group = uid()
  return mapClips(p, withGroups(p, ids), (c) => { const { group: _, ...rest } = c; return on ? { ...rest, group } : c.group ? rest : c })
}

/** Moves the start or end of clips by the same time, each as far as its take goes. */
export function trimClips(p: SmProject, ids: readonly string[], side: 'start' | 'end', by: number, lengthOf: (c: SmClip) => number, least = 0.05): SmProject {
  const within = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x))
  return mapClips(p, ids, (c) => {
    if (side === 'start') {
      const at = within(c.start + by, Math.max(0, c.start - c.offset / clipSpeed(c)), Math.max(c.start, clipEnd(c) - least)), length = clipEnd(c) - at
      return Math.abs(at - c.start) < EPS ? c : { ...c, start: at, offset: takeTime(c, at), length, fadeIn: Math.min(c.fadeIn, length) }
    }
    const end = within(clipEnd(c) + by, Math.min(clipEnd(c), c.start + least), Math.max(clipEnd(c), c.start + (lengthOf(c) - c.offset) / clipSpeed(c))), length = end - c.start
    return Math.abs(end - clipEnd(c)) < EPS ? c : { ...c, length, fadeOut: Math.min(c.fadeOut, length) }
  })
}

/** Puts clips on the grid. Grouped ones keep their distances: the earliest goes on it and takes the rest along. */
export function lineUp(p: SmProject, ids: readonly string[], snap: (t: number) => number): SmProject {
  const all = withGroups(p, ids), first = new Map<string, number>()
  for (const c of clipsOf(p, all)) if (c.group) first.set(c.group, Math.min(first.get(c.group) ?? Infinity, c.start))
  return mapClips(p, all, (c) => {
    const from = c.group ? first.get(c.group)! : c.start, by = Math.max(0, snap(from)) - from
    return Math.abs(by) < EPS ? c : { ...c, start: c.start + by }
  })
}

/** The whole number of bars nearest to a clip's length; a half or a quarter bar for short ones. */
export function barsNear(length: number, bar: number): number {
  const n = length / bar
  return n >= 0.75 ? Math.max(1, Math.round(n)) : n >= 0.375 ? 0.5 : 0.25
}

/** Neighbours that are one take running on become one clip again. */
export function joinClips(p: SmProject, ids: readonly string[]): { project: SmProject; ids: string[]; joined: number } {
  const set = new Set(ids), kept: string[] = []
  let joined = 0
  const tracks = p.tracks.map((t) => {
    const mine = t.clips.filter((c) => set.has(c.id)).sort((a, b) => a.start - b.start)
    if (!mine.length) return t
    const out: SmClip[] = [mine[0]]
    for (const c of mine.slice(1)) {
      const a = out[out.length - 1]
      const runsOn = a.takeId === c.takeId && !!a.reversed === !!c.reversed && Math.abs(clipSpeed(a) - clipSpeed(c)) < 1e-9 && (a.pitch ?? 0) === (c.pitch ?? 0) && !!a.keepPitch === !!c.keepPitch
        && c.start <= clipEnd(a) + 0.002 && Math.abs(takeTime(a, c.start) - c.offset) < 0.003
      if (!runsOn) { out.push(c); continue }
      joined++
      const silent = [...(a.silent ?? []), ...(c.silent ?? [])].sort((x, y) => x[0] - y[0])
      out[out.length - 1] = { ...a, length: Math.max(clipEnd(a), clipEnd(c)) - a.start, fadeOut: c.fadeOut, ...(c.fadeOutCurve != null ? { fadeOutCurve: c.fadeOutCurve } : {}), ...(silent.length ? { silent } : {}) }
    }
    kept.push(...out.map((c) => c.id))
    return out.length === mine.length ? t : { ...t, clips: [...t.clips.filter((c) => !set.has(c.id)), ...out] }
  })
  return { project: joined ? { ...p, tracks } : p, ids: kept, joined }
}

/** Fades each clip into the next where they overlap on a lane. Clips that only touch are given
 *  `least` seconds of overlap out of the audio past their edges, as far as there is any. */
export function crossfade(p: SmProject, ids: readonly string[], lengthOf: (takeId: string) => number, least = 0.02): { project: SmProject; made: number } {
  const set = new Set(ids)
  let made = 0
  const tracks = p.tracks.map((t) => {
    if (t.clips.filter((c) => set.has(c.id)).length < 2) return t
    const clips = [...t.clips].sort((a, b) => a.start - b.start), before = made
    for (let i = 0; i < clips.length; i++) {
      let a = clips[i]
      if (!set.has(a.id)) continue
      const j = clips.findIndex((c, k) => k > i && set.has(c.id) && c.start > a.start + EPS)
      if (j < 0) continue
      let b = clips[j]
      if (b.start > clipEnd(a) + 0.002 || clipEnd(b) <= clipEnd(a) + EPS) continue
      let over = clipEnd(a) - b.start
      if (over < least) {
        const spare = Math.max(0, (lengthOf(a.takeId) - takeTime(a, clipEnd(a))) / clipSpeed(a)), back = b.offset / clipSpeed(b)
        const right = Math.min(least / 2, spare), left = Math.min(least - right, back)
        a = { ...a, length: a.length + right }
        b = { ...b, start: b.start - left, offset: b.offset - left * clipSpeed(b), length: b.length + left }
        over = clipEnd(a) - b.start
      }
      if (over < 0.001) continue
      clips[i] = { ...a, fadeOut: over, fadeOutCurve: 0.5, fadeIn: Math.min(a.fadeIn, a.length - over) }
      clips[j] = { ...b, fadeIn: over, fadeInCurve: 0.5, fadeOut: Math.min(b.fadeOut, b.length - over) }
      made++
    }
    return made > before ? { ...t, clips } : t
  })
  return { project: made ? { ...p, tracks } : p, made }
}

/** Changes every line of automation in the project. */
function mapAuto(p: SmProject, f: (a: SmAutomation, host: SmProject['tracks'][number] | NonNullable<SmProject['buses']>[number] | null) => AutoPoint[]): SmProject {
  const each = (auto: SmAutomation[] | undefined, host: Parameters<typeof f>[1]): SmAutomation[] | undefined => {
    if (!auto?.length) return auto
    const next = auto.map((a) => { const pts = f(a, host); return pts === a.pts ? a : { ...a, pts } })
    return next.every((a, i) => a === auto[i]) ? auto : next
  }
  const put = <T extends { auto?: SmAutomation[] }>(s: T): T => { const auto = each(s.auto, s as never); return auto === s.auto ? s : { ...s, auto } }
  const masterAuto = each(p.masterAuto, null)
  return { ...p, tracks: p.tracks.map(put), ...(p.buses ? { buses: p.buses.map(put) } : {}), ...(masterAuto !== p.masterAuto ? { masterAuto } : {}) }
}

/** The line's value at `t` as a point, so cutting time out or in leaves its shape alone. */
function pointAt(p: SmProject, a: SmAutomation, host: { rack?: SmTrack['rack'] } | null, t: number): AutoPoint | null {
  if (!a.pts.length || t <= a.pts[0].t || t >= a.pts[a.pts.length - 1].t) return null
  const target = autoTarget({ rack: host ? host.rack : p.masterRack }, a.to, (id) => p.buses?.find((b) => b.id === id)?.name ?? 'Bus', () => '')
  return target && { t, v: autoValue(a.pts, t, target) }
}

/** Takes a stretch of time out of everything and closes the gap. */
export function cutTime(p: SmProject, from: number, to: number): SmProject {
  const by = to - from
  if (by <= EPS) return p
  const cut = cutAt(cutAt(p, null, from), null, to)
  const moved = { ...cut, tracks: cut.tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => !(c.start >= from - 0.006 && clipEnd(c) <= to + 0.006)).map((c) => (c.start >= to - 0.006 ? { ...c, start: Math.max(from, c.start - by) } : c)) })) }
  const auto = mapAuto(moved, (a, host) => {
    const l = pointAt(p, a, host, from), r = pointAt(p, a, host, to)
    return tidyPoints([...a.pts.filter((x) => x.t < from), ...(l ? [l] : []), ...(r ? [{ ...r, t: from }] : []), ...a.pts.filter((x) => x.t > to).map((x) => ({ ...x, t: x.t - by }))])
  })
  const markers = p.markers?.filter((m) => m.at < from + EPS || m.at >= to - EPS).map((m) => (m.at >= to - EPS ? { ...m, at: m.at - by } : m))
  return tidy({ ...auto, ...(markers ? { markers } : {}) }, p, (t) => (t <= from ? t : t >= to ? t - by : from))
}

/** Makes room: everything from `at` on moves `by` seconds later, clips across it are cut. */
export function insertTime(p: SmProject, at: number, by: number): SmProject {
  if (by <= EPS) return p
  const cut = cutAt(p, null, at)
  const moved = { ...cut, tracks: cut.tracks.map((t) => ({ ...t, clips: t.clips.map((c) => (c.start >= at - 0.006 ? { ...c, start: c.start + by } : c)) })) }
  const auto = mapAuto(moved, (a, host) => {
    const x = pointAt(p, a, host, at)
    return tidyPoints([...a.pts.filter((q) => q.t < at), ...(x ? [x, { ...x, t: at + by }] : []), ...a.pts.filter((q) => q.t >= at).map((q) => ({ ...q, t: q.t + by }))])
  })
  const markers = p.markers?.map((m) => (m.at >= at - EPS ? { ...m, at: m.at + by } : m))
  return tidy({ ...auto, ...(markers ? { markers } : {}) }, p, (t) => (t < at ? t : t + by))
}

/** Plays a stretch of the arrangement again right after itself. */
export function repeatTime(p: SmProject, from: number, to: number): SmProject {
  const by = to - from
  if (by <= EPS) return p
  const roomy = insertTime(p, to, by)
  const cut = cutAt(cutAt(p, null, from), null, to)
  const copies = new Map(cut.tracks.map((t) => [t.id, t.clips.filter((c) => c.start >= from - 0.006 && clipEnd(c) <= to + 0.006).map((c) => ({ ...c, id: uid(), start: c.start + by }))]))
  const next = { ...roomy, tracks: roomy.tracks.map((t) => (copies.get(t.id)?.length ? { ...t, clips: [...t.clips, ...copies.get(t.id)!] } : t)) }
  const was = new Map([...p.tracks, ...(p.buses ?? [])].flatMap((s) => (s.auto ?? []).map((a) => [a.id, { a, host: s as { rack?: SmTrack['rack'] } | null }] as const)))
  for (const a of p.masterAuto ?? []) was.set(a.id, { a, host: null })
  const auto = mapAuto(next, (a) => {
    const o = was.get(a.id)
    if (!o?.a.pts.length) return a.pts
    const l = pointAt(p, o.a, o.host, from), r = pointAt(p, o.a, o.host, to)
    return tidyPoints([...a.pts.filter((x) => x.t <= to || x.t >= to + by), ...[...(l ? [l] : []), ...o.a.pts.filter((x) => x.t > from && x.t < to), ...(r ? [r] : [])].map((x) => ({ ...x, t: x.t + by }))])
  })
  const again = (p.markers ?? []).filter((m) => m.at >= from - EPS && m.at < to - EPS).map((m) => ({ ...m, id: uid(), at: m.at + by }))
  return again.length ? { ...auto, markers: sortMarkers([...(auto.markers ?? []), ...again]) } : auto
}

function tidy(p: SmProject, was: SmProject, at: (t: number) => number): SmProject {
  const out = normalizeFolders({ ...p, tracks: p.tracks })
  return was.loop ? { ...out, loop: { ...was.loop, start: at(was.loop.start), end: Math.max(at(was.loop.start) + 0.05, at(was.loop.end)) } } : out
}

/** Deletes clips and moves what comes after them on the same lanes up by as much. */
export function rippleDelete(p: SmProject, ids: readonly string[]): SmProject {
  const set = new Set(ids)
  return {
    ...p,
    tracks: p.tracks.map((t) => {
      const gone = t.clips.filter((c) => set.has(c.id)).sort((a, b) => a.start - b.start)
      if (!gone.length) return t
      // Overlapping ones only count once.
      const spans: [number, number][] = []
      for (const c of gone) { const last = spans[spans.length - 1]; if (last && c.start <= last[1] + EPS) last[1] = Math.max(last[1], clipEnd(c)); else spans.push([c.start, clipEnd(c)]) }
      return { ...t, clips: t.clips.filter((c) => !set.has(c.id)).map((c) => { const by = spans.reduce((s, [a, b]) => s + (c.start >= b - EPS ? b - a : c.start > a ? c.start - a : 0), 0); return by ? { ...c, start: c.start - by } : c }) }
    }),
  }
}

/** The parts of a clip that aren't silence, as clips of their own. `peaks` is the take's drawing,
 *  `rate` its peaks a second; the threshold is dB below the clip's own loudest moment, or just above the room's noise. */
export function stripSilence(c: SmClip, peaks: Float32Array, rate: number, o: { threshold?: number; gap?: number; pad?: number } = {}): SmClip[] {
  const speed = clipSpeed(c), n = Math.max(1, Math.floor(c.length * speed * rate)), at = Math.floor(c.offset * rate)
  let top = 0
  for (let i = 0; i < n; i++) top = Math.max(top, peaks[at + i] ?? 0)
  // What the quiet tenth of the clip sounds like is the room; close to the voice, it's the voice.
  const quiet = (peaks.slice(at, at + n).sort()[Math.floor(n / 10)] ?? 0) * 2.2
  const floor = Math.max(0.0008, top * 10 ** (-(o.threshold ?? 38) / 20), o.threshold == null && quiet < top * 0.1 ? quiet : 0), gap = (o.gap ?? 0.35) * speed * rate, pad = (o.pad ?? 0.06) * speed * rate
  const parts: [number, number][] = []
  for (let i = 0; i < n; i++) {
    if ((peaks[at + i] ?? 0) < floor) continue
    const last = parts[parts.length - 1]
    if (last && i - last[1] <= gap) last[1] = i + 1
    else parts.push([i, i + 1])
  }
  // A click on its own isn't singing.
  const kept = parts.filter(([a, b]) => b - a > 0.03 * speed * rate).map(([a, b]): [number, number] => [Math.max(0, a - pad), Math.min(n, b + pad)])
  if (!kept.length || (kept.length === 1 && kept[0][0] === 0 && kept[0][1] >= n - 1)) return [c]
  const fade = 0.008
  return kept.map(([a, b], i) => {
    const start = c.start + a / rate / speed, length = Math.min(clipEnd(c) - start, (b - a) / rate / speed)
    return { ...c, id: i ? uid() : c.id, start, length, offset: takeTime(c, start), fadeIn: a === 0 ? c.fadeIn : fade, fadeOut: b >= n - 1 ? c.fadeOut : fade }
  })
}

/** Automation moves along with clips that only moved sideways on their own lane. */
export function carryAuto(was: SmProject, now: SmProject): SmProject {
  const before = new Map(was.tracks.map((t) => [t.id, t]))
  let any = false
  const tracks = now.tracks.map((t) => {
    const o = before.get(t.id)
    if (!t.auto?.length || !o || o.clips === t.clips) return t
    const old = new Map(o.clips.map((c) => [c.id, c]))
    const moved = t.clips.flatMap((c) => { const x = old.get(c.id); return x && x.length === c.length && Math.abs(x.start - c.start) > EPS ? [{ from: x.start, to: clipEnd(x), by: c.start - x.start }] : [] })
    if (!moved.length || moved.some((m) => Math.abs(m.by - moved[0].by) > EPS)) return t
    // One block, whatever lies between them included; the far end first, so they don't run into each other.
    const spans = moved.sort((a, b) => (moved[0].by > 0 ? b.from - a.from : a.from - b.from))
    const auto = t.auto.map((a) => { const pts = spans.reduce((q, m) => shiftPoints(q, m.from, m.to, m.by), a.pts); return pts === a.pts ? a : { ...a, pts } })
    if (auto.every((a, i) => a === t.auto![i])) return t
    any = true
    return { ...t, auto }
  })
  return any ? { ...now, tracks } : now
}

// ─── Copy and paste ──────────────────────────────────────────────────────────

/** Clips cut loose from a project, with what another project needs to play them. */
export interface ClipCopy {
  zipPath: string
  from: string
  /** `lane`: lanes below the first one copied. `at`: seconds after the first clip. */
  clips: { lane: number; laneName: string; at: number; clip: SmClip }[]
  imports: NonNullable<SmProject['imports']>
  remotes: NonNullable<SmProject['remotes']>
  names: Record<string, string>
}

export function copyClips(p: SmProject, ids: readonly string[]): ClipCopy | null {
  const set = new Set(ids), found = p.tracks.flatMap((t, i) => t.clips.filter((c) => set.has(c.id)).map((clip) => ({ clip, i, name: t.name })))
  if (!found.length) return null
  const lane = Math.min(...found.map((f) => f.i)), first = Math.min(...found.map((f) => f.clip.start)), takes = new Set(found.map((f) => f.clip.takeId))
  return structuredClone({
    zipPath: p.zipPath, from: p.name,
    clips: found.map((f) => ({ lane: f.i - lane, laneName: f.name, at: f.clip.start - first, clip: f.clip })),
    imports: (p.imports ?? []).filter((x) => takes.has(x.id)), remotes: (p.remotes ?? []).filter((x) => takes.has(x.id)),
    names: Object.fromEntries(Object.entries(p.takeNames ?? {}).filter(([id]) => takes.has(id))),
  })
}

/** Where copied clips belong here: the track they came from by name, else a voice on a voice and a beat on the beat. */
export function laneFor(p: SmProject, copy: ClipCopy): number {
  const name = copy.clips.find((c) => c.lane === 0)?.laneName ?? '', same = p.tracks.findIndex((t) => t.name === name)
  if (same >= 0) return same
  const beat = /\b(beat|instrumental)\b/i.test(name)
  return Math.max(0, p.tracks.findIndex((t) => isBeatTrack(t) === beat))
}

/** Puts copied clips at `at`, their top lane on `lane`. Clips whose audio lives in another session's zip can't come along. */
export function pasteClips(p: SmProject, copy: ClipCopy, at: number, lane: number, known: (takeId: string) => boolean): { project: SmProject; ids: string[]; left: number } {
  const own = new Set([...copy.imports, ...copy.remotes].map((x) => x.id))
  const ok = copy.clips.filter((c) => known(c.clip.takeId) || own.has(c.clip.takeId))
  if (!ok.length) return { project: p, ids: [], left: copy.clips.length }
  const tracks = [...p.tracks], ids: string[] = [], groups = new Map<string, string>()
  for (const x of ok) {
    const i = lane + x.lane
    while (tracks.length <= i) tracks.push({ id: uid(), name: ok.find((y) => lane + y.lane === tracks.length)?.laneName ?? `Track ${tracks.length + 1}`, gain: 1, muted: false, solo: false, clips: [] })
    const clip = { ...structuredClone(x.clip), id: uid(), start: at + x.at }
    if (clip.group) { if (!groups.has(clip.group)) groups.set(clip.group, uid()); clip.group = groups.get(clip.group) }
    ids.push(clip.id)
    tracks[i] = { ...tracks[i], clips: [...tracks[i].clips, clip] }
  }
  const add = <T extends { id: string }>(have: T[] | undefined, more: T[]): T[] | undefined => { const fresh = more.filter((m) => !have?.some((h) => h.id === m.id)); return fresh.length ? [...(have ?? []), ...fresh] : have }
  const imports = add(p.imports, copy.imports), remotes = add(p.remotes, copy.remotes)
  return {
    project: { ...p, tracks, ...(imports ? { imports } : {}), ...(remotes ? { remotes } : {}), ...(Object.keys(copy.names).length ? { takeNames: { ...copy.names, ...p.takeNames } } : {}) },
    ids, left: copy.clips.length - ok.length,
  }
}

// ─── Markers ─────────────────────────────────────────────────────────────────

export const SECTION_NAMES = ['Intro', 'Verse', 'Pre-hook', 'Hook', 'Bridge', 'Outro'] as const
export const SECTION_COLORS: Record<string, string> = { intro: '#94a3b8', verse: '#60a5fa', 'pre-hook': '#22d3ee', hook: '#f472b6', chorus: '#f472b6', bridge: '#fbbf24', outro: '#94a3b8' }
export const markerColor = (m: SmMarker): string => m.color ?? SECTION_COLORS[m.name.toLowerCase().replace(/\s*\d+$/, '')] ?? '#a78bfa'

export const sortMarkers = (m: SmMarker[]): SmMarker[] => [...m].sort((a, b) => a.at - b.at)
export function addMarker(p: SmProject, at: number, o: Partial<SmMarker> = {}): { project: SmProject; id: string } {
  const id = uid(), n = (p.markers ?? []).filter((m) => !m.section).length + 1
  return { project: { ...p, markers: sortMarkers([...(p.markers ?? []), { id, at: Math.max(0, at), name: `Marker ${n}`, ...o }]) }, id }
}
export function patchMarker(p: SmProject, id: string, patch: Partial<SmMarker>): SmProject {
  return { ...p, markers: sortMarkers((p.markers ?? []).map((m) => (m.id === id ? { ...m, ...patch } : m))) }
}
export function dropMarker(p: SmProject, id: string): SmProject {
  const markers = (p.markers ?? []).filter((m) => m.id !== id)
  const { markers: _, ...rest } = p
  return markers.length ? { ...rest, markers } : rest
}
/** A name that isn't taken yet: a second verse is "Verse 2". */
export function sectionName(p: SmProject, name: string): string {
  const same = (p.markers ?? []).filter((m) => m.section && m.name.replace(/\s*\d+$/, '') === name)
  return same.length && name !== 'Intro' && name !== 'Outro' ? `${name} ${same.length + 1}` : name
}
/** The sections with where they end: at the next one, or the end of the song. */
export function sectionsOf(p: Pick<SmProject, 'markers'>, end: number): { m: SmMarker; from: number; to: number }[] {
  const all = sortMarkers((p.markers ?? []).filter((m) => m.section))
  return all.map((m, i) => ({ m, from: m.at, to: all[i + 1]?.at ?? Math.max(end, m.at + 0.5) }))
}
