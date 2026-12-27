// Getting a mix out: which stems there are, how loud it goes, and the files themselves.
import type { SmMarker, SmProject } from '../sessionMaker'
import { mixOffline } from './dsp/offline'
import type { FxSpec } from './dsp/mixer'
import { effectSpec, heardStrips } from './mixSpec'
import { integrated, truePeak } from './loudness'

/** Sound on its way out, one or two channels of it. */
export interface Sound { ch: Float32Array[]; sr: number }

// ─── What to export ──────────────────────────────────────────────────────────

export type Split = 'mix' | 'two' | 'folders' | 'tracks'
export interface Stem { name: string; ids: string[] }

/** The files a project comes apart into. Lanes nobody hears are left out. */
export function stemsOf(p: SmProject, how: Split, isBeat: (t: SmProject['tracks'][number]) => boolean): Stem[] {
  const heard = heardStrips(p), lanes = p.tracks.filter((t) => heard.get(t.id) !== 'off' && t.clips.some((c) => !c.muted)), name = (t: SmProject['tracks'][number], i: number): string => t.name.trim() || `Track ${i + 1}`
  if (how === 'mix') return lanes.length ? [{ name: '', ids: lanes.map((t) => t.id) }] : []
  if (how === 'tracks') return lanes.map((t) => ({ name: name(t, p.tracks.indexOf(t)), ids: [t.id] }))
  if (how === 'two') {
    const beat = lanes.filter(isBeat), voice = lanes.filter((t) => !isBeat(t))
    return [{ name: 'Vocals', ids: voice.map((t) => t.id) }, { name: 'Beat', ids: beat.map((t) => t.id) }].filter((s) => s.ids.length)
  }
  const out: Stem[] = [], byFolder = new Map<string, Stem>()
  for (const t of lanes) {
    const f = t.folder ? p.folders?.find((x) => x.id === t.folder) : undefined
    if (!f) { out.push({ name: name(t, p.tracks.indexOf(t)), ids: [t.id] }); continue }
    let s = byFolder.get(f.id)
    if (!s) { s = { name: f.name.trim() || 'Folder', ids: [] }; byFolder.set(f.id, s); out.push(s) }
    s.ids.push(t.id)
  }
  return out
}

/** The project with only these lanes sounding: with everything left linear, the stems add up to the mix. */
export function stemProject(p: SmProject, ids: readonly string[], master: boolean): SmProject {
  const keep = new Set(ids)
  return {
    ...p, tracks: p.tracks.map((t) => (keep.has(t.id) ? t : { ...t, muted: true, solo: false })),
    ...(master ? {} : { masterRack: undefined, masterAuto: p.masterAuto?.filter((a) => a.to === 'gain') }),
  }
}

/** File names that are safe everywhere and don't repeat. */
export function fileNames(base: string, stems: readonly Stem[], ext: string): string[] {
  const clean = (s: string): string => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\.+$/, ''), used = new Set<string>()
  return stems.map((s, i) => {
    const root = [clean(base) || 'Session', ...(s.name ? [`${stems.length > 9 && i < 9 ? '0' : ''}${i + 1} ${clean(s.name) || 'Track'}`] : [])].join(' - ')
    let name = root
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${root} (${n})`
    used.add(name.toLowerCase())
    return `${name}.${ext}`
  })
}

// ─── How loud ────────────────────────────────────────────────────────────────

export interface Level { lufs: number; peakDb: number }
const db = (x: number): number => (x > 0 ? 20 * Math.log10(x) : -Infinity)

/** Runs finished sound through a gain and, if asked, a limiter; also how loud it comes out. */
async function pass(s: Sound, gain: number, limit: FxSpec | null, signal?: AbortSignal, peaks = true): Promise<{ sound: Sound; level: Level }> {
  const length = s.ch[0].length / s.sr
  const mix = await mixOffline({
    spec: { bpm: 120, masterGain: 1, echoSeconds: 0.3, reverbSeconds: 1, preDelay: 0, lanes: [{ id: 'x', gain: 1, pan: 0 }], safety: false, ...(limit ? { rack: [limit] } : {}) },
    clips: { x: [{ ch: s.ch, sr: s.sr, start: 0, offset: 0, rate: 1, length: length + 1, gain, fadeIn: 0, fadeOut: 0 }] }, from: 0, duration: length, sampleRate: s.sr,
  }, undefined, signal)
  const ch = s.ch.length === 1 && !limit ? [mix.L] : [mix.L, mix.R]
  return { sound: { ch, sr: s.sr }, level: { lufs: integrated(mix.loud), peakDb: peaks ? db(truePeak(ch)) : 0 } }
}

export const levelOf = async (s: Sound): Promise<Level> => (await pass(s, 1, null)).level

/** Brings a mix to `target` LUFS with its peaks under `ceiling` dB; without a target it only turns down what would clip. */
export async function finish(s: Sound, target: number | null, ceiling = -1, signal?: AbortSignal): Promise<{ sound: Sound; level: Level; gainDb: number; limited: boolean; /** Where the limiter had to stop peaks. */ ceiling: number }> {
  const was = await pass(s, 1, null, signal)
  if (!Number.isFinite(was.level.peakDb)) return { sound: s, level: was.level, gainDb: 0, limited: false, ceiling }
  if (target == null || !Number.isFinite(was.level.lufs)) {
    if (was.level.peakDb <= 0) return { sound: s, level: was.level, gainDb: 0, limited: false, ceiling }
    const down = -0.3 - was.level.peakDb, k = 10 ** (down / 20)
    return { sound: { sr: s.sr, ch: s.ch.map((c) => c.map((x) => x * k)) }, level: { lufs: was.level.lufs + down, peakDb: -0.3 }, gainDb: down, limited: false, ceiling }
  }
  let gain = target - was.level.lufs
  if (was.level.peakDb + gain <= ceiling) { const r = await pass(s, 10 ** (gain / 20), null, signal); return { ...r, gainDb: gain, limited: false, ceiling } }
  // The limiter takes some of the loudness back, so ask for a little more until it lands.
  let out = was, before = { gain: 0, lufs: was.level.lufs }, top = ceiling - 0.1, peak = 0
  for (let i = 0; i < 9; i++) {
    out = await pass(s, 1, effectSpec({ id: 'out', type: 'limiter', p: { gain, ceiling: top, release: 80 } }), signal, false)
    // The limiter sees the samples; bright sounds go higher between them. It stops them that much earlier.
    peak = db(truePeak(out.sound.ch))
    const over = peak - ceiling, short = target - out.level.lufs, rise = Math.min(1, (out.level.lufs - before.lufs) / (gain - before.gain))
    // Past a point more gain only flattens it.
    const there = Math.abs(short) < 0.1 || gain >= 24 || (i > 0 && gain > before.gain && rise < 0.15)
    if (i === 8 || (over <= 0 && there)) break
    if (over > 0) top = Math.max(ceiling - 4, top - over - 0.05)
    if (there) continue
    before = { gain, lufs: out.level.lufs }
    gain = Math.max(-24, Math.min(24, gain + Math.max(-6, Math.min(6, short / Math.max(0.2, rise)))))
  }
  return { sound: out.sound, level: { lufs: out.level.lufs, peakDb: peak }, gainDb: gain, limited: true, ceiling: top }
}

// ─── Files ───────────────────────────────────────────────────────────────────

export type FileType = 'wav24' | 'wav16' | 'wav32' | 'aiff24' | 'mp3'
export const FILE_TYPES: { id: FileType; name: string; ext: string; hint: string }[] = [
  { id: 'wav24', name: 'WAV 24-bit', ext: 'wav', hint: 'Full quality, opens everywhere' },
  { id: 'wav16', name: 'WAV 16-bit', ext: 'wav', hint: 'CD quality, smaller' },
  { id: 'wav32', name: 'WAV 32-bit float', ext: 'wav', hint: 'For more mixing: never clips' },
  { id: 'aiff24', name: 'AIFF 24-bit', ext: 'aiff', hint: 'For Logic and older Macs' },
  { id: 'mp3', name: 'MP3 320', ext: 'mp3', hint: 'To send and listen to' },
]

/** A made-up but repeatable run of noise, so the same mix exports to the same file. */
function noise(): () => number { let s = 22222; return () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5 } }

/** An 80-bit float, which AIFF writes its sample rate in. */
function extended(v: DataView, at: number, x: number): void {
  const e = Math.floor(Math.log2(x)), m = BigInt(Math.round(x)) << BigInt(63 - e)
  v.setUint16(at, 16383 + e); v.setBigUint64(at + 2, m)
}

/** The file's bytes; MP3 is made elsewhere. Markers go into a WAV as cue points, which most editors show. */
export function encodeSound(s: Sound, type: Exclude<FileType, 'mp3'>, markers: readonly Pick<SmMarker, 'at' | 'name'>[] = []): ArrayBuffer {
  const ch = s.ch.length, n = s.ch[0].length, size = type === 'wav16' ? 2 : type === 'wav32' ? 4 : 3, data = n * ch * size, aiff = type === 'aiff24'
  const names = markers.map((m) => new TextEncoder().encode(`${m.name}\0`)), cue = !aiff && markers.length ? 12 + 24 * markers.length : 0
  const labels = cue ? 12 + names.reduce((a, x) => a + 12 + x.length + (x.length & 1), 0) : 0
  const head = aiff ? 54 : type === 'wav32' ? 58 : 44, out = new ArrayBuffer(head + data + (data & 1) + cue + labels), v = new DataView(out)
  const str = (o: number, t: string): void => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)) }
  if (aiff) {
    str(0, 'FORM'); v.setUint32(4, out.byteLength - 8); str(8, 'AIFFCOMM'); v.setUint32(16, 18); v.setUint16(20, ch); v.setUint32(22, n); v.setUint16(26, 24); extended(v, 28, s.sr)
    str(38, 'SSND'); v.setUint32(42, data + 8)
  } else {
    str(0, 'RIFF'); v.setUint32(4, out.byteLength - 8, true); str(8, 'WAVEfmt '); v.setUint32(16, type === 'wav32' ? 18 : 16, true); v.setUint16(20, type === 'wav32' ? 3 : 1, true); v.setUint16(22, ch, true)
    v.setUint32(24, s.sr, true); v.setUint32(28, s.sr * ch * size, true); v.setUint16(32, ch * size, true); v.setUint16(34, size * 8, true)
    // Float files say how many samples there are in a chunk of its own.
    if (type === 'wav32') { str(38, 'fact'); v.setUint32(42, 4, true); v.setUint32(46, n, true) }
    str(head - 8, 'data'); v.setUint32(head - 4, data, true)
  }
  let o = head
  const r = noise()
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
    const x = s.ch[c][i]
    if (size === 4) { v.setFloat32(o, x, true); o += 4; continue }
    // 16 bits get a whisper of noise, which keeps quiet tails from breaking up.
    const q = size === 2 ? Math.round(x * 32767 + r() + r()) : Math.round(x * 8388607), top = size === 2 ? 32767 : 8388607, y = q > top ? top : q < -top - 1 ? -top - 1 : q
    if (size === 2) v.setInt16(o, y, true)
    else if (aiff) { v.setUint8(o, (y >> 16) & 255); v.setUint8(o + 1, (y >> 8) & 255); v.setUint8(o + 2, y & 255) } else { v.setUint8(o, y & 255); v.setUint8(o + 1, (y >> 8) & 255); v.setUint8(o + 2, (y >> 16) & 255) }
    o += size
  }
  if (cue) {
    o += data & 1
    str(o, 'cue '); v.setUint32(o + 4, cue - 8, true); v.setUint32(o + 8, markers.length, true); o += 12
    markers.forEach((m, i) => { const at = Math.min(n, Math.max(0, Math.round(m.at * s.sr))); v.setUint32(o, i + 1, true); v.setUint32(o + 4, at, true); str(o + 8, 'data'); v.setUint32(o + 20, at, true); o += 24 })
    str(o, 'LIST'); v.setUint32(o + 4, labels - 8, true); str(o + 8, 'adtl'); o += 12
    names.forEach((x, i) => { str(o, 'labl'); v.setUint32(o + 4, 4 + x.length, true); v.setUint32(o + 8, i + 1, true); new Uint8Array(out).set(x, o + 12); o += 12 + x.length + (x.length & 1) })
  }
  return out
}
