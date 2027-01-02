// Projects to start from, and one project's mix put on another.
import { ls } from '../persist'
import { isBeatTrack, normalizeFolders, type SmProject, type SmTrack } from '../sessionMaker'
import { MASTER, addBus, addReturn, cloneRack, copyStrip, removeBus, setKey, setOut, setSend, withRack } from './mix'
import type { SmBus } from './mixSpec'
import type { SmEffect } from './effects'
import { READY_RACKS } from './racks'
import { saysPart, type Part } from './automix'
import { uid } from './id'

/** What a template keeps: tracks, folders, effects and routing. No clips, automation or anything else tied to one song. */
export type Setup = Pick<SmProject, 'tracks'> & Partial<Pick<SmProject, 'folders' | 'buses' | 'masterRack' | 'masterGain' | 'echoNote' | 'reverbSize' | 'beatsPerBar'>>
export interface Template { id: string; name: string; at: number; setup: Setup }

const TEMPLATES = 'sessionMaker:templates'

export const savedTemplates = (): Template[] => ls.get<Template[]>(TEMPLATES) ?? []
/** One of the same name is replaced. False when the device has no room for it. */
export const saveTemplate = (name: string, p: SmProject): boolean =>
  ls.trySet(TEMPLATES, [...savedTemplates().filter((t) => t.name !== name), { id: uid(), name, at: Date.now(), setup: setupOf(p) }].sort((a, b) => a.name.localeCompare(b.name)))
export const deleteTemplate = (id: string): void => ls.set(TEMPLATES, savedTemplates().filter((t) => t.id !== id))

export function setupOf(p: SmProject): Setup {
  // Effects in the song's key go back to none, and take the next song's.
  const noKey = (f: SmEffect): SmEffect => {
    if (!p.key || !f.p || (f.p.key ?? 0) !== p.key.root || (f.p.scale ?? 0) !== p.key.scale) return f
    const { key: _, scale: __, ...rest } = f.p
    return { ...f, p: rest }
  }
  const bare = <T extends SmTrack | SmBus>(s: T): T => { const { auto: _, ...rest } = s; return { ...rest, ...(s.rack ? { rack: s.rack.map(noKey) } : {}), muted: false, solo: false } as T }
  return structuredClone({
    tracks: p.tracks.map((t) => ({ ...bare(t), ...(isBeatTrack(t) ? { role: 'beat' as const } : {}), clips: [] })),
    ...(p.folders?.length ? { folders: p.folders } : {}), ...(p.buses?.length ? { buses: p.buses.map(bare) } : {}),
    ...(p.masterRack?.length ? { masterRack: p.masterRack.map(noKey) } : {}), masterGain: p.masterGain,
    ...(p.echoNote ? { echoNote: p.echoNote } : {}), ...(p.reverbSize ? { reverbSize: p.reverbSize } : {}), ...(p.beatsPerBar ? { beatsPerBar: p.beatsPerBar } : {}),
  })
}

/** The setup with ids of its own throughout, so two projects made from it never share any. */
function renewed(s: Setup): { setup: Setup; lane: Map<string, SmTrack> } {
  const bus = new Map<string, string>(), folder = new Map((s.folders ?? []).map((f) => [f.id, uid()])), lane = new Map<string, SmTrack>()
  const made = (s.buses ?? []).map((b) => { const c = copyStrip(b); bus.set(b.id, c.id); return c })
  const led = <T extends SmTrack | SmBus>(x: T): T => {
    const { out, sends, ...rest } = x
    const to = sends?.filter((d) => bus.has(d.to)).map((d) => ({ ...d, to: bus.get(d.to)! }))
    return { ...rest, ...(out && bus.has(out) ? { out: bus.get(out) } : {}), ...(to?.length ? { sends: to } : {}) } as T
  }
  const tracks = s.tracks.map((t) => {
    const { folder: f, ...c } = led(copyStrip(t))
    const next: SmTrack = { ...c, clips: [], ...(f && folder.has(f) ? { folder: folder.get(f) } : {}), ...(t.plugins ? { plugins: t.plugins.map((pl) => ({ ...pl, id: uid() })) } : {}) }
    lane.set(t.id, next)
    return next
  })
  return {
    lane,
    setup: {
      ...s, tracks, ...(s.folders ? { folders: s.folders.map((f) => ({ ...f, id: folder.get(f.id)! })) } : {}),
      ...(s.buses ? { buses: made.map(led) } : {}), ...(s.masterRack ? { masterRack: cloneRack(s.masterRack) } : {}),
    },
  }
}

/** A new project laid out like the template. */
export const startFrom = (blank: SmProject, setup: Setup): SmProject => normalizeFolders({ ...blank, folders: [], ...renewed(setup).setup })

// ─── One project's mix on another ────────────────────────────────────────────

const plain = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
const partOf = (t: SmTrack): Part => (isBeatTrack(t) ? 'beat' : saysPart(t.name) ?? 'lead')

/** For each lane, the one in the other project to mix it like: the same name, else the same part. '' where there's none. */
export function pairLanes(p: SmProject, from: Setup): Record<string, string> {
  const left = [...from.tracks], out: Record<string, string> = {}
  const take = (t: SmTrack, hit: SmTrack | undefined): void => { if (hit) { out[t.id] = hit.id; const i = left.indexOf(hit); if (i >= 0) left.splice(i, 1) } }
  for (const t of p.tracks) take(t, left.find((x) => plain(x.name) === plain(t.name)))
  for (const t of p.tracks) if (!(t.id in out)) take(t, left.find((x) => partOf(x) === partOf(t)))
  // More doubles here than there: they share the setting of the first.
  for (const t of p.tracks) if (!(t.id in out)) out[t.id] = from.tracks.find((x) => partOf(x) === partOf(t))?.id ?? ''
  return out
}

/** Puts the other project's faders, effects, sends and buses on the lanes paired with one of its own; the rest keep theirs.
 *  Its buses take the place of the ones here. Volume and pan automation stays, that of replaced effects goes. */
export function mixFrom(p: SmProject, from: Setup, pairs: Readonly<Record<string, string>>, master = true): SmProject {
  let next = p
  const used = new Set(Object.values(pairs)), old = p.buses ?? []
  // Lanes that keep their own mix still need the buses it goes to.
  const keep = new Set<string>(), follow = (s: SmTrack | SmBus): void => { for (const id of [s.out, ...(s.sends ?? []).map((x) => x.to)]) if (id && !keep.has(id)) { keep.add(id); const b = old.find((x) => x.id === id); if (b) follow(b) } }
  for (const t of p.tracks) if (!pairs[t.id]) follow(t)
  next = { ...next, tracks: next.tracks.map((t) => { if (!pairs[t.id]) return t; const { sends: _, out: __, ...rest } = t; return { ...rest, ...(t.auto ? { auto: t.auto.filter((a) => !a.to.startsWith('send:')) } : {}) } }) }
  for (const b of old) if (!keep.has(b.id)) next = removeBus(next, b.id)
  // Two lanes mixed like one each get their own copy of its effects.
  const { setup, lane } = renewed({ ...from, tracks: from.tracks.filter((t) => used.has(t.id)) })
  const taken = new Set((next.buses ?? []).map((b) => b.name))
  const buses = [...(next.buses ?? []), ...(setup.buses ?? []).map((b) => { let name = b.name; for (let i = 2; taken.has(name); i++) name = `${b.name} ${i}`; taken.add(name); return { ...b, name } })]
  if (buses.length) next = { ...next, buses }
  for (const t of next.tracks) {
    const like = lane.get(pairs[t.id] ?? '')
    if (!like) continue
    next = withRack(next, t.id, cloneRack(like.rack ?? []))
    next = {
      ...next, tracks: next.tracks.map((x) => {
        if (x.id !== t.id) return x
        const { pan: _, width: __, fx: ___, chain: ____, plugins: _____, ...rest } = x
        const { gain, pan, width, fx, chain, plugins, sends, out } = like
        return structuredClone({ ...rest, gain, ...(pan != null ? { pan } : {}), ...(width != null ? { width } : {}), ...(fx ? { fx } : {}), ...(chain ? { chain } : {}), ...(sends ? { sends } : {}), ...(out ? { out } : {}), ...(plugins ? { plugins: plugins.map((pl) => ({ ...pl, id: uid() })) } : {}) })
      }),
    }
  }
  if (master) next = { ...withRack(next, MASTER, cloneRack(from.masterRack ?? [])), masterGain: from.masterGain ?? 1 }
  next = { ...next, ...(from.echoNote ? { echoNote: from.echoNote } : {}), ...(from.reverbSize ? { reverbSize: from.reverbSize } : {}) }
  // Tuning goes to this song's key, not the other's.
  return p.key ? setKey(next, p.key) : next
}

// ─── Ready-made ──────────────────────────────────────────────────────────────

const rack = (name: string): SmTrack['rack'] => cloneRack(READY_RACKS.find((r) => r.name === name)!.rack)
const lane = (name: string, like?: string, more: Partial<SmTrack> = {}): SmTrack => ({ id: uid(), name, gain: 1, muted: false, solo: false, clips: [], ...(like ? { rack: rack(like) } : {}), ...more })
const beat = (): SmTrack => lane('Beat', 'Room for the voice', { role: 'beat' })
const blank = (tracks: SmTrack[], folders: SmProject['folders'] = []): SmProject => ({ v: 1, id: '', name: '', zipPath: '', bpm: null, gridOffset: 0, masterGain: 1, tracks, folders, masterRack: rack('Safe master'), createdAt: 0, updatedAt: 0 })

/** A reverb and an echo, with every voice sending some to each. */
function withSpace(p: SmProject): SmProject {
  const room = addReturn(p, 'reverb'), echo = addReturn(room.project, 'delay')
  let next = echo.project
  for (const t of p.tracks) {
    const part = partOf(t), loud: Partial<Record<Part, [number, number]>> = { lead: [0.16, 0.1], double: [0.12, 0], adlib: [0.28, 0.22], harmony: [0.24, 0.08] }
    const [r, d] = loud[part] ?? [0, 0]
    if (r) next = setSend(next, t.id, room.id, { level: r })
    if (d) next = setSend(next, t.id, echo.id, { level: d })
  }
  return next
}

export const READY_TEMPLATES: { id: string; name: string; hint: string; make: () => Setup }[] = [
  {
    id: 'voice', name: 'Voice over a beat', hint: 'Lead, doubles and ad-libs, ready mixed',
    make: () => setupOf(withSpace(blank([beat(), lane('Lead', 'Lead vocal'), lane('Double left', 'Doubles', { pan: -0.7, gain: 0.6 }), lane('Double right', 'Doubles', { pan: 0.7, gain: 0.6 }), lane('Ad-libs', 'Ad-libs', { gain: 0.6 })]))),
  },
  {
    id: 'song', name: 'Whole song', hint: 'A folder of takes for the hook and each verse',
    make: () => {
      const folders = ['Hook', 'Verse 1', 'Verse 2'].map((name) => ({ id: uid(), name }))
      const takes = folders.flatMap((f) => [1, 2, 3].map((n) => lane(`${f.name} ${n}`, 'Lead vocal', { folder: f.id })))
      return setupOf(withSpace(blank([beat(), ...takes, lane('Doubles', 'Doubles', { gain: 0.6 }), lane('Ad-libs', 'Ad-libs', { gain: 0.6 })], folders)))
    },
  },
  {
    id: 'stems', name: 'Remix from stems', hint: 'Drums, bass and melody grouped, with the voice on top',
    make: () => {
      const parts = ['Drums', 'Bass', 'Melody'].map((n) => lane(n)), voice = lane('Vocals', 'Clean up only')
      const g = addBus(blank([voice, ...parts]), 'Beat')
      return setupOf(withSpace(parts.reduce((p, t) => setOut(p, t.id, g.id), withRack(g.project, g.id, rack('Room for the voice')!))))
    },
  },
]

/** One of yours or a ready-made one, by its name. */
export function setupNamed(name: string): Setup | null {
  const same = (x: { name: string }): boolean => x.name.toLowerCase() === name.trim().toLowerCase()
  return savedTemplates().find(same)?.setup ?? READY_TEMPLATES.find(same)?.make() ?? null
}
