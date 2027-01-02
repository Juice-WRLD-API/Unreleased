// Sounds made from a clip: a reverse-reverb swell into it, echoes of its last word, and a
// bounce with its track's effects printed. Each becomes a clip of its own, so both ways of
// mixing hear the same thing and it can be trimmed, faded and undone like any other.
import { importAudioFiles, renderProject, uid, type BufferFor, type SmClip, type SmProject, type SmTrack } from '../sessionMaker'
import { spanOf } from './arrange'
import { makeFx } from './dsp/effects'
import { encodeSound, type Sound } from './exporters'

const frames = (s: Sound): number => s.ch[0].length
const peakOf = (ch: readonly Float32Array[], from = 0, to = ch[0].length): number => { let m = 0; for (const c of ch) for (let i = Math.max(0, from); i < to && i < c.length; i++) m = Math.max(m, Math.abs(c[i])); return m }
const scaled = (s: Sound, g: number): Sound => { for (const c of s.ch) for (let i = 0; i < c.length; i++) c[i] *= g; return s }

/** Where the first and last sound are, in frames. Anything 30 dB under the loudest moment is silence. */
export function soundIn(s: Sound): { from: number; to: number; peak: number } {
  const n = frames(s), peak = peakOf(s.ch), bar = Math.max(peak * 0.032, 1e-4)
  let from = n, to = 0
  for (const c of s.ch) {
    let i = 0; while (i < n && Math.abs(c[i]) < bar) i++
    let j = n - 1; while (j > i && Math.abs(c[j]) < bar) j--
    if (i < n) { from = Math.min(from, i); to = Math.max(to, j + 1) }
  }
  return from < to ? { from, to, peak } : { from: 0, to: 0, peak: 0 }
}

/** The start of a sound run backwards through a big room and turned round again: it swells for `seconds` and stops where the sound begins. */
export function swellOf(s: Sound, seconds: number): { sound: Sound; onset: number } | null {
  const at = soundIn(s), sr = s.sr
  if (!at.peak) return null
  const n = Math.round(seconds * sr), head = Math.min(at.to - at.from, Math.round(sr * Math.min(1.2, Math.max(0.2, seconds * 0.4))))
  const L = new Float32Array(n + head), R = new Float32Array(n + head), a = s.ch[0], b = s.ch[1] ?? a
  for (let i = 0; i < head; i++) { const j = at.from + head - 1 - i, g = Math.min(1, i / (0.01 * sr)); L[i] = a[j] * g; R[i] = b[j] * g }
  const room = makeFx('reverb', sr)!
  room.set([70, Math.max(1.2, seconds * 1.5), 0, 220, 7000, 25, 100, 0], 120)
  for (let i = 0; i < L.length; i += 128) room.process(L.subarray(i, i + 128), R.subarray(i, i + 128), Math.min(128, L.length - i), i / sr)
  const out = [new Float32Array(n), new Float32Array(n)]
  // The room starts to answer while the head still plays; what counts is the ring after it, so that's what's kept.
  const skip = Math.max(0, head - Math.round(0.02 * sr)), rise = Math.round(n * 0.35), stop = Math.round(0.004 * sr)
  for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) out[c][i] = (c ? R : L)[Math.min(L.length - 1, skip + n - 1 - i)] * Math.min(1, i / rise) ** 2 * Math.min(1, (n - i) / stop)
  const sound: Sound = { ch: out, sr }, p = peakOf(out)
  return { sound: scaled(sound, p > 0 ? at.peak * 0.6 / p : 1), onset: at.from / sr }
}

/** The last word of a sound, in frames: back to the last gap of 90 ms, but no more than `most` seconds. */
export function lastWord(s: Sound, most: number): { from: number; to: number } | null {
  const at = soundIn(s), sr = s.sr
  if (!at.peak) return null
  const hop = Math.round(sr * 0.01), bar = at.peak * 0.08, first = Math.max(at.from, at.to - Math.round(most * sr))
  let from = first, quiet = 0
  for (let i = at.to - hop; i > first; i -= hop) {
    if (peakOf(s.ch, i, i + hop) < bar) { if (++quiet >= 9 && at.to - i > sr * 0.12 + quiet * hop) { from = i + quiet * hop; break } } else quiet = 0
  }
  return { from, to: at.to }
}

/** Echoes of a sound every `step` seconds, each quieter, duller and on the other side. The first is one step after the sound began. */
export function echoesOf(s: Sound, step: number, keep = 0.55): Sound {
  const sr = s.sr, d = Math.round(step * sr), times = Math.min(16, Math.ceil(Math.log(0.004) / Math.log(keep))), n = frames(s)
  const out = [new Float32Array(d * (times - 1) + n), new Float32Array(d * (times - 1) + n)]
  // One voice for the word; its stereo comes from the sides taking turns.
  let word = Float32Array.from(s.ch[0], (x, i) => (x + (s.ch[1] ?? s.ch[0])[i]) / 2)
  const ease = Math.round(sr * 0.006)
  for (let i = 0; i < Math.min(ease, n); i++) { word[i] *= i / ease; word[n - 1 - i] *= i / ease }
  for (let k = 0; k < times; k++) {
    const lo = 1 - Math.exp((-2 * Math.PI * (4200 * 0.86 ** k + 500)) / sr), hi = 1 - Math.exp((-2 * Math.PI * (180 + 25 * k)) / sr), next = new Float32Array(n)
    let a = 0, a2 = 0, b = 0
    for (let i = 0; i < n; i++) { a += lo * (word[i] - a); a2 += lo * (a - a2); b += hi * (a2 - b); next[i] = a2 - b }
    word = next
    const g = 0.7 * keep ** k, l = k % 2 ? 0.35 : 1, r = k % 2 ? 1 : 0.35
    for (let i = 0; i < n; i++) { out[0][k * d + i] += word[i] * g * l; out[1][k * d + i] += word[i] * g * r }
  }
  return { ch: out, sr }
}

// ─── On the timeline ─────────────────────────────────────────────────────────

const soundOf = (b: AudioBuffer): Sound => ({ ch: Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i).slice()), sr: b.sampleRate })
/** Whether nothing on a track is in the way. The clip a sound came from may be, by a little: its breath before the first word, say. */
const free = (t: SmTrack, from: number, to: number, but?: string): boolean => t.clips.every((c) => Math.min(to, c.start + c.length) - Math.max(from, c.start) <= (c.id === but ? 0.3 : 1e-3))

/** Puts a made sound beside the clip it came from: on its track when there's room, else on a track like it. */
export function besideClip(p: SmProject, trackId: string, clip: SmClip, from: string): { project: SmProject; id: string } {
  const i = p.tracks.findIndex((t) => t.id === trackId), t = p.tracks[i], end = clip.start + clip.length, spare = `${t.name} extras`
  const j = free(t, clip.start, end, from) ? i : p.tracks.findIndex((x) => x.name === spare && x.folder === t.folder && free(x, clip.start, end))
  if (j >= 0) return { project: { ...p, tracks: p.tracks.map((x, k) => (k === j ? { ...x, clips: [clip, ...x.clips] } : x)) }, id: clip.id }
  const lane: SmTrack = { ...structuredClone(t), id: uid(), name: spare, clips: [clip], auto: undefined, muted: false, solo: t.solo, role: undefined, rack: t.rack?.map((e) => ({ ...structuredClone(e), id: uid() })) }
  return { project: { ...p, tracks: [...p.tracks.slice(0, i + 1), lane, ...p.tracks.slice(i + 1)] }, id: clip.id }
}

/** One clip by itself with nothing on it, from its own start. */
const alone = (p: SmProject, c: SmClip): SmProject => ({
  ...p, tracks: [{ id: 'alone', name: 'alone', gain: 1, muted: false, solo: false, clips: [{ ...c, start: 0, gain: 1, pan: undefined, muted: false, fadeIn: 0, fadeOut: 0 }] }],
  buses: undefined, masterRack: undefined, masterAuto: undefined, masterGain: 1, reference: null,
})

async function keep(p: SmProject, sound: Sound, name: string): Promise<{ project: SmProject; takeId: string; length: number }> {
  const { imported } = await importAudioFiles([new File([encodeSound(sound, 'wav32', []) ], `${name.replace(/[\\/:*?"<>|]/g, ' ')}.wav`, { type: 'audio/wav' })])
  if (!imported.length) throw new Error('This device has no room for it')
  return { project: { ...p, imports: [...(p.imports ?? []), { ...imported[0], name }] }, takeId: imported[0].id, length: frames(sound) / sound.sr }
}

export type Throw = { kind: 'swell' | 'echo'; seconds: number }

/** Adds a swell into a clip, or echoes after it. Resolves with the new project and clip, or null when the clip is silent. */
export async function addThrow(get: () => SmProject, clipId: string, what: Throw, name: string, bufferFor: BufferFor): Promise<{ project: SmProject; id: string } | null> {
  const p = get(), track = p.tracks.find((t) => t.clips.some((c) => c.id === clipId)), clip = track?.clips.find((c) => c.id === clipId)
  if (!track || !clip) return null
  const sound = soundOf(await renderProject(alone(p, clip), bufferFor, { sampleRate: 48000, to: clip.length, tail: false, safety: false }))
  let made: Sound, start: number, label: string
  if (what.kind === 'swell') {
    const first = soundIn(sound), room = clip.start + first.from / sound.sr, seconds = Math.min(what.seconds, room), out = seconds < 0.1 ? null : swellOf(sound, seconds)
    if (!out) return null
    made = out.sound; start = clip.start + out.onset - seconds; label = `${name} swell`
  } else {
    const word = lastWord(sound, Math.min(1.6, Math.max(0.4, what.seconds * 1.5)))
    if (!word) return null
    made = echoesOf({ ch: sound.ch.map((c) => c.slice(word.from, word.to)), sr: sound.sr }, what.seconds); start = clip.start + word.from / sound.sr + what.seconds; label = `${name} echo`
  }
  const at = await keep(get(), made, label), now = at.project.tracks.find((t) => t.clips.some((c) => c.id === clipId)) ?? track
  return besideClip(at.project, now.id, { id: uid(), takeId: at.takeId, name: label, start: Math.max(0, start), offset: 0, length: at.length, gain: clip.gain, pan: clip.pan, fadeIn: 0, fadeOut: 0 }, clipId)
}

/** The clips as they sound now, with their tracks' effects, faders and sends, as one clip on a plain track; the clips themselves are muted. */
export async function bounceClips(get: () => SmProject, ids: readonly string[], name: string, bufferFor: BufferFor): Promise<{ project: SmProject; id: string } | null> {
  const p = get(), set = new Set(ids), tracks = p.tracks.map((t) => ({ ...t, solo: false, muted: false, clips: t.clips.filter((c) => set.has(c.id)).map((c) => ({ ...c, muted: false })) })), span = spanOf(tracks.flatMap((t) => t.clips))
  if (!span) return null
  const buf = await renderProject({ ...p, tracks: tracks.filter((t) => t.clips.length), masterRack: undefined, masterAuto: undefined, masterGain: 1, reference: null }, bufferFor, { sampleRate: 48000, from: span.from, to: span.to, tail: true, safety: false })
  const sound = soundOf(buf), at = soundIn(sound)
  if (!at.peak) return null
  const end = Math.min(frames(sound), Math.max(Math.round((span.to - span.from) * sound.sr), at.to + sound.sr / 4))
  const k = await keep(get(), { ch: sound.ch.map((c) => c.slice(0, end)), sr: sound.sr }, name)
  const clip: SmClip = { id: uid(), takeId: k.takeId, name, start: span.from, offset: 0, length: k.length, gain: 1, fadeIn: 0, fadeOut: 0 }
  const last = k.project.tracks.reduce((n, t, i) => (t.clips.some((c) => set.has(c.id)) ? i : n), 0), home = k.project.tracks[last].folder
  let to = last + 1
  while (home && to < k.project.tracks.length && k.project.tracks[to].folder === home) to++
  const lane: SmTrack = { id: uid(), name: 'Bounce', gain: 1, muted: false, solo: false, clips: [clip] }
  const muted = k.project.tracks.map((t) => (t.clips.some((c) => set.has(c.id)) ? { ...t, clips: t.clips.map((c) => (set.has(c.id) ? { ...c, muted: true } : c)) } : t))
  return { project: { ...k.project, tracks: [...muted.slice(0, to), lane, ...muted.slice(to)] }, id: clip.id }
}
