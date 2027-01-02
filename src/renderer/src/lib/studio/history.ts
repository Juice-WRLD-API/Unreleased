// The undo history: every step keeps the project as it was before it, and a name for
// what changed, worked out from the two projects when the edit didn't give one.
import type { SmClip, SmProject, SmTrack } from '../sessionMaker'

export interface Step { p: SmProject; what: string; at: number }

const many = (n: number, one: string, more = `${one}s`): string => (n === 1 ? one : `${n} ${more}`)
const near = (a: number | undefined, b: number | undefined): boolean => Math.abs((a ?? 0) - (b ?? 0)) < 1e-9

function describeClips(was: Map<string, { c: SmClip; t: SmTrack }>, now: Map<string, { c: SmClip; t: SmTrack }>, clipName: (c: SmClip) => string): string | null {
  const added = [...now.values()].filter((x) => !was.has(x.c.id)), gone = [...was.values()].filter((x) => !now.has(x.c.id))
  const changed = [...now.values()].filter((x) => { const w = was.get(x.c.id); return w && (w.c !== x.c || w.t.id !== x.t.id) }).map((x) => ({ a: was.get(x.c.id)!, b: x }))
  const who = (list: { c: SmClip }[]): string => (list.length === 1 ? clipName(list[0].c) : `${list.length} clips`)
  // A split leaves the first part where it was and adds the rest beside it.
  if (added.length && changed.length && added.length <= changed.length && changed.every(({ a, b }) => b.c.length < a.c.length)) return `Split ${who(changed.map((x) => x.b))}`
  if (added.length && gone.length) return `Replace ${many(gone.length, 'clip')}`
  if (added.length) return `Add ${who(added)}`
  if (gone.length) return `Delete ${who(gone)}`
  if (!changed.length) return null
  const all = (f: (a: SmClip, b: SmClip) => boolean): boolean => changed.every(({ a, b }) => f(a.c, b.c))
  const name = who(changed.map((x) => x.b))
  if (changed.some(({ a, b }) => a.t.id !== b.t.id)) return `Move ${name} to another track`
  if (all((a, b) => near(a.length, b.length) && near(a.offset, b.offset) && !near(a.start, b.start))) return `Move ${name}`
  if (all((a, b) => !!a.muted !== !!b.muted)) return `${changed[0].b.c.muted ? 'Mute' : 'Unmute'} ${name}`
  if (all((a, b) => !!a.reversed !== !!b.reversed)) return `Reverse ${name}`
  if (all((a, b) => (a.speed ?? 1) !== (b.speed ?? 1) || (a.pitch ?? 0) !== (b.pitch ?? 0) || !!a.keepPitch !== !!b.keepPitch)) return `Speed and pitch of ${name}`
  if (all((a, b) => !near(a.gain, b.gain))) return `Volume of ${name}`
  if (all((a, b) => !near(a.pan, b.pan))) return `Pan of ${name}`
  if (all((a, b) => near(a.length, b.length) && near(a.offset, b.offset) && (!near(a.fadeIn, b.fadeIn) || !near(a.fadeOut, b.fadeOut) || a.fadeInCurve !== b.fadeInCurve || a.fadeOutCurve !== b.fadeOutCurve))) return `Fade ${name}`
  if (all((a, b) => near(a.start, b.start) && near(a.length, b.length) && !near(a.offset, b.offset))) return `Slip ${name}`
  if (all((a, b) => !near(a.length, b.length))) return `Trim ${name}`
  if (all((a, b) => JSON.stringify(a.silent ?? []) !== JSON.stringify(b.silent ?? []))) return 'Comp the takes'
  if (all((a, b) => a.name !== b.name)) return `Rename ${name}`
  if (all((a, b) => a.color !== b.color)) return `Color ${name}`
  return `Edit ${name}`
}

/** What changed from one project to the next, in a few words. */
export function describeChange(a: SmProject, b: SmProject, takeName: (id: string) => string | undefined = () => undefined): string {
  const clipName = (c: SmClip): string => c.name || b.takeNames?.[c.takeId] || takeName(c.takeId) || 'a clip'
  if (a.tracks !== b.tracks) {
    const at = new Map(a.tracks.map((t) => [t.id, t])), bt = new Map(b.tracks.map((t) => [t.id, t]))
    const index = (p: SmProject): Map<string, { c: SmClip; t: SmTrack }> => new Map(p.tracks.flatMap((t) => t.clips.map((c) => [c.id, { c, t }] as const)))
    const added = b.tracks.filter((t) => !at.has(t.id)), gone = a.tracks.filter((t) => !bt.has(t.id))
    if (gone.length && !added.length) return `Delete ${gone.length === 1 ? gone[0].name || 'a track' : `${gone.length} tracks`}`
    const clips = describeClips(index(a), index(b), clipName)
    if (added.length && !clips) return `Add ${added.length === 1 ? added[0].name || 'a track' : `${added.length} tracks`}`
    if (clips) return clips
    const changed = b.tracks.filter((t) => at.get(t.id) !== t), who = changed.length === 1 ? changed[0].name || 'a track' : `${changed.length} tracks`
    if (changed.length) {
      const all = (f: (x: SmTrack, y: SmTrack) => boolean): boolean => changed.every((t) => f(at.get(t.id)!, t))
      if (all((x, y) => x.muted !== y.muted)) return `${changed[0].muted ? 'Mute' : 'Unmute'} ${who}`
      if (all((x, y) => x.solo !== y.solo)) return `${changed[0].solo ? 'Solo' : 'Unsolo'} ${who}`
      if (all((x, y) => x.gain !== y.gain)) return `Volume of ${who}`
      if (all((x, y) => x.pan !== y.pan)) return `Pan of ${who}`
      if (all((x, y) => x.name !== y.name)) return `Rename ${who}`
      if (all((x, y) => x.folder !== y.folder)) return `Folder of ${who}`
      if (all((x, y) => x.color !== y.color)) return `Color ${who}`
      if (all((x, y) => x.auto !== y.auto)) return `Automation on ${who}`
      if (all((x, y) => x.chain !== y.chain || x.fx !== y.fx || x.plugins !== y.plugins || x.rack !== y.rack)) return `Effects on ${who}`
      return `Edit ${who}`
    }
    return 'Move tracks'
  }
  if (a.buses !== b.buses) {
    const n = (b.buses?.length ?? 0) - (a.buses?.length ?? 0)
    return n > 0 ? 'New bus' : n < 0 ? 'Delete a bus' : 'Edit a bus'
  }
  if (a.masterRack !== b.masterRack) return 'Master effects'
  if (a.masterAuto !== b.masterAuto) return 'Master automation'
  if (a.markers !== b.markers) {
    const n = (b.markers?.length ?? 0) - (a.markers?.length ?? 0)
    return n > 0 ? `Add ${many(n, 'a marker', 'markers')}` : n < 0 ? `Delete ${many(-n, 'a marker', 'markers')}` : 'Edit a marker'
  }
  if (a.bpm !== b.bpm) return b.bpm ? `Tempo to ${Number(b.bpm.toFixed(2))} BPM` : 'Clear the tempo'
  if (a.gridOffset !== b.gridOffset) return 'Move bar 1'
  if (a.beatsPerBar !== b.beatsPerBar) return `${b.beatsPerBar ?? 4} beats in a bar`
  if (a.masterGain !== b.masterGain) return 'Master volume'
  if (a.loop !== b.loop) return 'Loop'
  if (a.reference !== b.reference) return 'Original to compare with'
  if (a.name !== b.name) return 'Rename the project'
  if (a.key !== b.key) return 'Key'
  if (a.notes !== b.notes) return 'Notes'
  if (a.folders !== b.folders) return 'Take folder'
  if (a.takeNames !== b.takeNames) return 'Rename a take'
  if (a.takeCategories !== b.takeCategories || a.takeCategory !== b.takeCategory) return 'Take categories'
  if (a.imports !== b.imports) return 'Imported files'
  return 'Edit'
}
