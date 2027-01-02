// Mixing by itself. Every track is listened to and gets what it needs to reach the sound
// asked for: a gate, EQ, two gentle compressors and a de-esser set from its own numbers, a
// fader, a place left to right, some of a shared room and echo, and a master at the right
// loudness. "Like the original" works out what the released mix did to the beat and to the
// voices from the bounce itself, and does the same.
import { audibleSpans, clipSpeed, isBeatTrack, projectEnd, renderProject, type BufferFor, type SmClip, type SmProject, type SmTrack } from '../sessionMaker'
import { dbToLin, linToDb } from './dsp/core'
import { GAIN_MAX } from './automation'
import type { FxType, SmEffect } from './effects'
import { finish, stemProject, type Sound } from './exporters'
import { uid } from './id'
import { TONES, at, bandFrames, eqCurve, fitEq, level, listenTo, lufsOf, mono, through, type Heard } from './listen'
import { addBus, patchStrip, removeBus, setSend, withRack, MASTER } from './mix'
import { projectKey } from './mixSpec'

export type Part = 'beat' | 'lead' | 'double' | 'adlib' | 'harmony' | 'sound' | 'skip'
export const PARTS: { id: Part; name: string; does: string }[] = [
  { id: 'lead', name: 'Lead', does: 'Up front, in the middle' },
  { id: 'double', name: 'Double', does: 'Under the lead, at the sides' },
  { id: 'adlib', name: 'Ad-lib', does: 'Thinner and wetter, off to one side' },
  { id: 'harmony', name: 'Harmony', does: 'Soft, spread around the lead' },
  { id: 'beat', name: 'Beat', does: 'Makes room for the voice' },
  { id: 'sound', name: 'Instrument', does: 'Keeps its level, only cleaned up' },
  { id: 'skip', name: 'Leave alone', does: 'Stays exactly as it is' },
]
const isVoice = (p: Part): boolean => p === 'lead' || p === 'double' || p === 'adlib' || p === 'harmony'

const SAYS: [RegExp, Part][] = [
  [/\b(beat|instrumental|inst|2 ?-?track|two ?-?track)\b/i, 'beat'],
  [/ad[ _-]?lib|\badl?s?\b|\bad ?\d/i, 'adlib'],
  [/\b(dbl|dub|doub|stack|dup)|(^|[\W_])(dbl|dub)s?([\W_\d]|$)|double/i, 'double'],
  [/harm|\bhmy|\bhi(gh)? ?oct|\blow ?oct|octave|\boct\b/i, 'harmony'],
  [/808|\b(drum|kick|snare|clap|hat|perc|bass|synth|piano|keys|guitar|gtr|pad|strings|sfx|loop|sample)s?\b/i, 'sound'],
  [/lead|main|\bld\b|(^|[\W_])ld([\W_\d]|$)|vox|vocal|voc\b|verse|\bvs\b|hook|\bhk\b|chorus|intro|outro|bridge/i, 'lead'],
]
/** What a take or track calls itself, if it does. */
export const saysPart = (text: string): Part | undefined => SAYS.find(([re]) => re.test(text.replace(/_/g, ' ')))?.[1]
const heardClips = (t: SmTrack): SmClip[] => t.clips.filter((c) => !c.muted)

/** What each track is, from its name and its takes', and from which tracks sound at the same time. */
export function guessParts(p: SmProject, takeName: (id: string) => string | undefined): Record<string, Part> {
  const out: Record<string, Part> = {}, folder = new Map((p.folders ?? []).map((f) => [f.id, f.name]))
  const sure = new Set<string>()
  for (const t of p.tracks) {
    if (t.muted || !heardClips(t).length) { out[t.id] = 'skip'; continue }
    if (isBeatTrack(t)) { out[t.id] = 'beat'; continue }
    const takes = heardClips(t).map((c) => saysPart(c.name ?? takeName(c.takeId) ?? '')).filter((x): x is Part => !!x)
    const usual = takes.length ? [...new Set(takes)].sort((a, b) => takes.filter((x) => x === b).length - takes.filter((x) => x === a).length)[0] : undefined
    const named = saysPart(t.name)
    out[t.id] = named ?? usual ?? saysPart(folder.get(t.folder ?? '') ?? '') ?? 'lead'
    if (named === 'lead' || /\b(lead|main)\b/i.test(t.name)) sure.add(t.id)
  }
  // Two leads singing over each other are a lead and its double.
  const spans = (t: SmTrack): [number, number][] => heardClips(t).map((c) => [c.start, c.start + c.length])
  const leads = p.tracks.filter((t) => out[t.id] === 'lead')
  for (const t of leads) {
    if (sure.has(t.id)) continue
    const mine = spans(t), long = mine.reduce((s, [a, b]) => s + b - a, 0)
    const over = leads.some((o) => o !== t && out[o.id] === 'lead' && (sure.has(o.id) || leads.indexOf(o) < leads.indexOf(t))
      && mine.reduce((s, [a, b]) => s + spans(o).reduce((n, [c, d]) => n + Math.max(0, Math.min(b, d) - Math.max(a, c)), 0), 0) > long * 0.6)
    if (over) out[t.id] = 'double'
  }
  return out
}

// ─── The sounds to choose from ───────────────────────────────────────────────

export type VibeId = 'clean' | 'radio' | 'dreamy' | 'dark' | 'raw'
interface Vibe {
  id: VibeId; name: string; hint: string
  /** Lead over the beat, LU. */
  voice: number
  /** Extra highs and lows on the voices, dB. */
  air: number; warm: number
  /** How hard the voices are held in place, dB of turning down at the loudest. */
  hold: number
  drive?: { mode: number; drive: number; mix: number }
  /** Sends from the lead, dB; the room's length in seconds and how bright it and the echo are, Hz. */
  room: number; echo: number; decay: number; bright: number
  tune: Record<string, number>
  /** How loud it ends up, LUFS, and a last touch on the whole mix. */
  loud: number; master?: Record<string, number>
}
export const VIBES: Vibe[] = [
  { id: 'clean', name: 'Clean', hint: 'Natural and even, a little space', voice: 0.5, air: 1, warm: 0, hold: 7, room: -17, echo: -24, decay: 1.6, bright: 9000, tune: { speed: 45, human: 40, flex: 30 }, loud: -12 },
  { id: 'radio', name: 'Radio', hint: 'Bright, close and loud', voice: 1.5, air: 3, warm: -0.5, hold: 11, drive: { mode: 1, drive: 5, mix: 0.35 }, room: -20, echo: -19, decay: 1.3, bright: 10000, tune: { speed: 14, human: 12, flex: 8 }, loud: -9, master: { high: 0.8, low: 0.5 } },
  { id: 'dreamy', name: 'Dreamy', hint: 'Long reverb and echoes behind the voice', voice: -0.5, air: 1.5, warm: 0, hold: 9, room: -9.5, echo: -13, decay: 4.2, bright: 6500, tune: { speed: 10, human: 10, flex: 5 }, loud: -11 },
  { id: 'dark', name: 'Dark', hint: 'Warm, with the top rolled off', voice: -0.5, air: -4, warm: 2.5, hold: 9, drive: { mode: 2, drive: 7, mix: 0.5 }, room: -13.5, echo: -17, decay: 2.8, bright: 4000, tune: { speed: 14, human: 12, flex: 8 }, loud: -10.5, master: { high: -1.5, low: 1 } },
  { id: 'raw', name: 'Raw', hint: 'Dry, driven and in your face', voice: 2, air: 1.5, warm: 0.5, hold: 14, drive: { mode: 1, drive: 14, mix: 0.6 }, room: -27, echo: -22, decay: 0.8, bright: 7000, tune: { speed: 0, human: 0, flex: 0 }, loud: -8, master: { low: 1.5 } },
]

/** A close voice in a finished mix, dB in each of TONES. */
const VOICE = [-40, -36, -30, -20, -11, -5, -2, -0.5, 0, -0.5, -0.5, -1, -2, -3.5, -5, -6.5, -7.5, -8.5, -9.5, -10, -11, -12, -13, -14.5, -17, -20, -25]
const flat = (c: readonly number[], a = 9, b = 18): number[] => { const mid = c.slice(a, b).reduce((s, v) => s + v, 0) / (b - a); return c.map((v) => v - mid) }
/** Where each part sits against the lead, LU, how much of the room and echo it gets on top, dB, and how thin it is. */
const SEATS: Record<string, { under: number; wet: number; thin: number; hold: number }> = {
  lead: { under: 0, wet: 0, thin: 0, hold: 0 }, double: { under: -7, wet: 1, thin: 2, hold: 3 }, adlib: { under: -5, wet: 5, thin: 4, hold: 3 }, harmony: { under: -8, wet: 3, thin: 2, hold: 2 },
}
/** Loudness every track is brought to ahead of its fader, and where the beat then sits. */
const LINE = -18, BEAT = -17

export interface MixPlan {
  /** 'original' does what the bounce in `reference` did. */
  vibe: VibeId | 'original'
  parts: Record<string, Part>
  /** On top of the vibe: the voices' level, dB, and how much room and echo, 0 to 2. */
  voice: number
  space: number
  tune: boolean
  /** Bring the takes on each voice to one loudness first. */
  even: boolean
}
export interface MixNote { name: string; text: string }
export interface Mixed { project: SmProject; notes: MixNote[] }

const fx = (type: FxType, p: Record<string, number>, mix?: number): SmEffect => ({ id: uid(), type, p: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Math.round(v * 10) / 10])), ...(mix != null ? { mix } : {}) })
const between = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x))
const said = (x: number): string => `${x < 0 ? '−' : ''}${Math.abs(x).toFixed(1)}`
const signed = (x: number): string => `${x >= 0 ? '+' : ''}${said(x)}\u00a0dB`

/** What plays on a track, end to end, without the pauses between its clips. */
function heardAudio(t: SmTrack, bufferFor: BufferFor, seconds = 24): Sound | null {
  const clips = heardClips(t).filter((c) => bufferFor(c.takeId)), sr = clips.length ? bufferFor(clips[0].takeId)!.sampleRate : 0
  const all = clips.reduce((s, c) => s + c.length, 0)
  if (!sr || all < 0.2) return null
  // A long track is heard in slices from all over it.
  const share = Math.min(1, seconds / all), parts: Float32Array[][] = []
  for (const c of clips) {
    const b = bufferFor(c.takeId)!, rate = b.sampleRate / sr, L = b.getChannelData(0), R = b.numberOfChannels > 1 ? b.getChannelData(1) : L
    for (const [a, z] of audibleSpans(c)) {
      const n = Math.floor((z - a) * share * sr), from = (c.offset + a * clipSpeed(c)) * b.sampleRate, l = new Float32Array(n), r = new Float32Array(n)
      for (let i = 0; i < n; i++) { const k = Math.min(L.length - 1, Math.max(0, Math.round(c.reversed ? L.length - 1 - from - i * rate : from + i * rate))); l[i] = L[k] * c.gain; r[i] = R[k] * c.gain }
      if (n > sr * 0.05) parts.push([l, r])
    }
  }
  const n = parts.reduce((s, [l]) => s + l.length, 0), out = [new Float32Array(n), new Float32Array(n)]
  let at0 = 0
  for (const [l, r] of parts) { out[0].set(l, at0); out[1].set(r, at0); at0 += l.length }
  return n > sr * 0.2 ? { ch: out, sr } : null
}

/** Turns each clip up or down toward the middle of its track, most of the way. */
function evened(p: SmProject, id: string, bufferFor: BufferFor): { project: SmProject; moved: number } {
  const t = p.tracks.find((x) => x.id === id)!, loud = new Map<string, number>()
  for (const c of heardClips(t)) {
    const s = c.length > 0.6 ? heardAudio({ ...t, clips: [c] }, bufferFor, 20) : null, l = s ? lufsOf(s) : -Infinity
    if (l > -60) loud.set(c.id, l)
  }
  if (loud.size < 2) return { project: p, moved: 0 }
  const mid = at([...loud.values()].sort((a, b) => a - b), 0.5)
  let moved = 0
  const clips = t.clips.map((c) => {
    const l = loud.get(c.id), by = l == null ? 0 : between((mid - l) * 0.75, -6, 6)
    if (Math.abs(by) < 0.7) return c
    moved++
    return { ...c, gain: between(c.gain * dbToLin(by), 0.01, 4) }
  })
  return { project: moved ? { ...p, tracks: p.tracks.map((x) => (x.id === id ? { ...x, clips } : x)) } : p, moved }
}

/** Effects for a voice, each set from how the one before it left the sound. */
function voiceRack(s: Sound, h: Heard, part: Part, v: Vibe, tune: Record<string, number> | null, bpm: number): { rack: SmEffect[]; text: string } {
  const seat = SEATS[part], rack: SmEffect[] = [], told: string[] = []
  let x = s
  const put = (e: SmEffect): void => { rack.push(e); x = through(x, [e], bpm) }
  /** A compressor, with its gain set so what comes out is at the line. */
  const squeeze = (e: SmEffect): void => {
    put(e)
    e.p!.makeup = Math.round(between(LINE - lufsOf(x), -12, 24) * 10) / 10
    x = level(x, e.p!.makeup)
  }
  // Noise between the phrases is only lowered, and only when it's clearly under the words.
  if (h.floor != null && h.top - h.floor > 26 && h.floor > -72) { put(fx('gate', { threshold: between(h.floor + (h.top - h.floor) * 0.38, -80, 0), range: 14, hold: 120, release: 240 })); told.push('quieter pauses') }
  if (tune) { rack.push(fx('tune', { ...v.tune, ...tune })); told.push('tuned') }
  const have = flat(h.curve), want = flat(VOICE).map((g, b) => { const f = TONES[b]; return g + (f > 5000 ? v.air * Math.min(1, Math.log2(f / 5000)) : 0) + (f < 400 ? v.warm - seat.thin : 0) + (seat.thin && f > 3000 ? 1 : 0) })
  // Quiet bands are noise as much as voice; there's nothing to gain in lifting those.
  const weight = TONES.map((f, b) => (f < h.low || f > 14500 ? 0.05 : have[b] < -38 ? 0.15 : 1))
  const eq = fitEq(want.map((g, b) => between((g - have[b]) * 0.65, -9, 5.5)), weight, 7)
  // A lift brings up what's under the voice too, most of all at the bottom.
  eq.low = Math.min(eq.low, 2.5); eq.a = Math.min(eq.a, 3)
  const cut = between(h.low * 0.8, 60, 130) + seat.thin * 22
  put(fx('eq', { ...eq, lowCut: 1, lowCutHz: cut })); told.push(`low cut at ${Math.round(cut)} Hz`)
  const moves = ([['lows', eq.low], ['low mids', eq.a], ['mids', eq.b], ['presence', eq.c], ['highs', eq.high]] as const).filter(([, g]) => Math.abs(g) >= 1.2).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 2)
  for (const [n, g] of moves) told.push(`${n} ${signed(g)}`)
  // A quick one for the peaks, then a slow one that keeps every line as loud as the next.
  const hold = v.hold + seat.hold + between(h.spread - 10, -3, 5), quick = listenTo(x)?.top ?? h.top
  const first = fx('comp', { threshold: between(quick - hold * 0.8, -60, 0), ratio: 4, knee: 6, attack: 4, release: 70, auto: 0 })
  squeeze(first)
  if (v.drive) put(fx('drive', { mode: v.drive.mode, drive: v.drive.drive }, v.drive.mix))
  // S sounds: only what sticks out over the rest of the highs.
  const hiss = listenTo({ sr: x.sr, ch: [highs(x)] })
  if (hiss && hiss.spread > 7) { put(fx('deess', { freq: 5800, threshold: between(hiss.top - 3, -60, 0), range: part === 'lead' ? 8 : 12 })); told.push('softer S sounds') }
  const slow = listenTo(x)?.top ?? -10
  const last = fx('comp', { threshold: between(slow - hold * 0.45, -60, 0), ratio: 2.5, knee: 10, attack: 18, release: 180, auto: 0 })
  squeeze(last)
  return { rack, text: told.join(', ') }
}
/** Everything over about 6 kHz: a difference taken three times falls off fast enough below it. */
function highs(s: Sound): Float32Array {
  const x = mono(s), y = new Float32Array(x.length)
  for (let i = 3; i < x.length; i++) y[i] = (x[i] - 3 * x[i - 1] + 3 * x[i - 2] - x[i - 3]) / 8
  return y
}

/** The mixer's pan, on a whole sound. */
function panned(s: Sound, pan: number): Sound {
  if (!pan) return s
  const [l, r] = [s.ch[0], s.ch[1] ?? s.ch[0]], a = (pan <= 0 ? pan + 1 : pan) * Math.PI / 2, c = Math.cos(a), d = Math.sin(a)
  return { sr: s.sr, ch: pan <= 0 ? [l.map((v, i) => v + r[i] * c), r.map((v) => v * d)] : [l.map((v) => v * c), r.map((v, i) => v + l[i] * d)] }
}

const soundOf = (b: AudioBuffer): Sound => ({ ch: Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i)), sr: b.sampleRate })

/** The stretch with the most singing in it, `long` seconds at most. */
export function busiest(p: SmProject, ids: ReadonlySet<string>, long: number): { from: number; to: number } {
  const end = projectEnd(p), clips = p.tracks.filter((t) => ids.has(t.id)).flatMap(heardClips)
  if (end <= long) return { from: 0, to: end }
  let best = 0, most = -1
  for (let from = 0; from <= end - long; from += 2) { const sung = clips.reduce((s, c) => s + Math.max(0, Math.min(from + long, c.start + c.length) - Math.max(from, c.start)), 0); if (sung > most + 0.01) { most = sung; best = from } }
  return { from: best, to: best + long }
}

const gainOf = (p: SmProject, id: string): number => p.tracks.find((t) => t.id === id)?.gain || 1

/** Mixes the tracks that have a part. Undoes what an earlier auto mix added first. */
export async function autoMix(song: SmProject, bufferFor: BufferFor, plan: MixPlan, original: { sound: Sound; offset: number } | null, onStep: (what: string, done: number) => void, signal?: AbortSignal): Promise<Mixed> {
  const v = VIBES.find((x) => x.id === plan.vibe) ?? VIBES[0], bpm = song.bpm ?? 120, notes: MixNote[] = []
  const ids = song.tracks.filter((t) => (plan.parts[t.id] ?? 'skip') !== 'skip' && heardClips(t).length).map((t) => t.id), partOf = (id: string): Part => plan.parts[id]
  const voices = ids.filter((id) => isVoice(partOf(id))), beats = ids.filter((id) => partOf(id) === 'beat'), sounds = ids.filter((id) => partOf(id) === 'sound'), under = [...beats, ...sounds]
  if (!ids.length) throw new Error('Pick at least one track to mix')
  const stop = (): void => { if (signal?.aborted) throw new DOMException('Stopped', 'AbortError') }
  // Lets the window draw between tracks.
  const breath = (): Promise<void> => new Promise((done) => setTimeout(done))
  let p = (song.mixed?.buses ?? []).reduce(removeBus, song)
  p = { ...p, masterGain: 1, masterRack: undefined, masterAuto: undefined }
  const key = plan.tune ? projectKey(song) : null, tune: Record<string, number> | null = plan.tune ? (key ? { ...key } : { scale: 2 }) : null

  const sides = new Map<string, number>()
  for (const part of ['double', 'adlib', 'harmony'] as const) {
    const of = voices.filter((id) => partOf(id) === part), wide = { double: 0.75, adlib: 0.35, harmony: 0.55 }[part]
    of.forEach((id, i) => sides.set(id, part !== 'adlib' && of.length % 2 && i === of.length - 1 ? 0 : (i % 2 ? 1 : -1) * wide * (i > 1 ? 0.7 : 1)))
  }
  // With nothing else playing there's no beat to sit over: the lead sets the level.
  const lead = (under.length ? BEAT + v.voice : LINE) + plan.voice
  const share = plan.vibe === 'original' ? 0.55 : 0.75
  for (const [i, id] of ids.entries()) {
    const t = p.tracks.find((x) => x.id === id)!, part = partOf(id)
    onStep(`Listening to ${t.name || 'a track'}`, i / ids.length * share)
    await breath(); stop()
    let moved = 0
    if (plan.even && isVoice(part)) ({ project: p, moved } = evened(p, id, bufferFor))
    const s = heardAudio(p.tracks.find((x) => x.id === id)!, bufferFor), h = s && listenTo(s)
    if (!s || !h) { notes.push({ name: t.name, text: 'silent, left alone' }); continue }
    let rack: SmEffect[], text: string, aim: number
    if (isVoice(part)) {
      ({ rack, text } = voiceRack(s, h, part, v, tune, bpm))
      if (sides.get(id) === 0) rack.push(fx('widener', { haas: 14, mono: 200, width: 130 }))
      if (moved) text = `${moved} clip${moved === 1 ? '' : 's'} evened out, ${text}`
      aim = lead + SEATS[part].under
    } else if (part === 'beat') {
      // Dips the beat where the words are, more when it's crowded there.
      const c = flat(h.curve, 4, 23), crowd = c.slice(17, 21).reduce((a, b) => a + b, 0) / 4, dip = voices.length ? between(-1.2 - (crowd + 6) * 0.15, -3, -0.8) : 0
      rack = dip ? [fx('eq', { bHz: 2200, b: dip, bQ: 0.6, aHz: 330, a: dip / 2 })] : []
      text = dip ? `${signed(dip)} around 2 kHz, to make room for the voice` : ''
      aim = BEAT
    } else { rack = h.low > 75 ? [fx('eq', { lowCut: 1, lowCutHz: h.low * 0.6 })] : []; text = rack.length ? 'low rumble cut' : ''; aim = NaN }
    // Panning folds one side into the other, which is louder than the middle.
    const lufs = lufsOf(panned(rack.length ? through(s, rack, bpm) : s, isVoice(part) ? sides.get(id) ?? 0 : t.pan ?? 0))
    p = withRack(p, id, rack)
    // An instrument keeps the balance it was given; the others are set by ear, which is to say loudness.
    const gain = Number.isFinite(aim) ? between(dbToLin(aim - lufs), 0.001, GAIN_MAX) : p.tracks.find((x) => x.id === id)!.gain
    const drawn = p.tracks.find((x) => x.id === id)!.auto?.some((a) => a.to === 'gain' && !a.off && a.pts.length)
    p = patchStrip(p, id, { ...(drawn ? {} : { gain }), sends: undefined, ...(isVoice(part) ? { pan: sides.get(id) || undefined } : {}), ...({ chain: undefined, fx: undefined } as object) })
    notes.push({ name: t.name, text: [text, drawn ? 'its volume line is kept' : `fader ${signed(linToDb(gain))}`].filter(Boolean).join(', ') })
  }

  if (sounds.length) {
    // The instruments move together, as far as the beat did, or to where a beat would sit.
    const by = beats.length ? linToDb(gainOf(p, beats[0])) - linToDb(gainOf(song, beats[0])) : BEAT - lufsOf(soundOf(await renderProject(stemProject({ ...p, masterGain: 1 }, sounds, false), bufferFor, { ...busiest(p, new Set(sounds), 60), tail: false, sampleRate: 48000, safety: false, signal })))
    if (Number.isFinite(by)) for (const id of sounds) p = patchStrip(p, id, { gain: between(gainOf(p, id) * dbToLin(by), 0.001, GAIN_MAX) })
  }

  const made: string[] = []
  const wet = (project: SmProject, by: number): SmProject => {
    let q = project
    if (!voices.length || plan.space <= 0) return q
    const more = 20 * Math.log10(plan.space) + by
    if (!made.length) {
      const room = addBus(q, 'Vocal room', { rack: [fx('reverb', { size: between(v.decay * 22, 10, 95), decay: v.decay, pre: 24, lowCut: 260, highCut: v.bright, damp: 30 }, 1)] })
      const echo = addBus(room.project, 'Vocal echo', { rack: [fx('delay', { ...(song.bpm ? { note: 7 } : { note: 0, time: 340 }), feedback: 32, lowCut: 380, highCut: v.bright * 0.6, ping: 1, duck: 55 }, 1)] })
      q = echo.project; made.push(room.id, echo.id)
    }
    for (const id of voices) {
      const extra = SEATS[partOf(id)].wet
      q = setSend(q, id, made[0], { level: between(dbToLin(v.room + extra + more), 0, 1) })
      q = setSend(q, id, made[1], { level: between(dbToLin(v.echo + extra + more), 0, 1) })
    }
    return q
  }

  let loud = v.loud, match: number[] | null = null
  const span = busiest(p, new Set(voices.length ? voices : ids), 60)
  const render = async (q: SmProject, only: readonly string[], sr: number, a = share, b = share + 0.05): Promise<Sound> => {
    const buf = await renderProject({ ...stemProject(q, only, false), masterGain: 1 }, bufferFor, { ...span, tail: false, sampleRate: sr, safety: false, signal, onProgress: (x) => onStep('Mixing', a + (b - a) * x) })
    stop()
    return soundOf(buf)
  }
  if (plan.vibe === 'original' && original && voices.length && under.length) {
    onStep('Listening to the original', share)
    await breath()
    const sr = original.sound.sr, cut = cutOut(original, span), beat = await render(p, under, sr), dry = await render(p, voices, sr, share + 0.05, share + 0.1)
    const found = unmix(mono(cut), mono(beat), mono(dry), sr)
    if (found) {
      const eqBeat = fitEq(flat(found.beat, 3, 25).map((g) => between(g, -8, 8)), found.sureBeat), eqVoice = fitEq(flat(found.voice, 6, 24).map((g) => between(g, -8, 8)), found.sureVoice)
      const mid = (c: number[], w: number[]): number => c.reduce((s, g, b) => s + g * w[b], 0) / w.reduce((s, x) => s + x, 1e-9)
      // What the EQs take or give on average belongs to the fader.
      const by = between(mid(found.voice.map((g, b) => g - eqCurve(eqVoice)[b]), found.sureVoice) - mid(found.beat.map((g, b) => g - eqCurve(eqBeat)[b]), found.sureBeat), -12, 12)
      for (const id of under) p = withRack(p, id, [...(p.tracks.find((t) => t.id === id)!.rack ?? []), fx('eq', eqBeat)])
      for (const id of voices) {
        const t = p.tracks.find((x) => x.id === id)!, g = t.gain * dbToLin(by + plan.voice)
        p = patchStrip(withRack(p, id, [...(t.rack ?? []), fx('eq', eqVoice)]), id, { gain: between(g, 0.001, GAIN_MAX) })
      }
      const space = found.wetness
      p = wet(p, 0)
      if (space != null && made.length) {
        const mine = wetness(mono(await render(p, voices, sr, share + 0.1, share + 0.14)), null, mono(dry), 1, sr)
        if (mine != null && mine > 1e-7) p = wet(p, between(10 * Math.log10(Math.max(space, 1e-7) / mine), -14, 10))
      }
      loud = between(lufsOf(cut), -24, -6)
      match = TONES.map((_, b) => 10 * Math.log10(found.original[b] + 1e-14))
      notes.unshift({ name: 'From the original', text: `voices ${signed(by)} against the beat, ${space == null ? 'space left at a guess' : 'space matched'}, ${said(loud)} LUFS` })
    } else notes.unshift({ name: 'The original', text: 'couldn’t be told apart into beat and voice, so this is the Clean mix' })
  }
  if (!made.length) p = wet(p, 0)

  // The master: a touch of tone and glue, then as loud as it should be.
  let whole = await render(p, p.tracks.filter((t) => !t.muted).map((t) => t.id), 48000, share + 0.14, 0.92)
  const master: SmEffect[] = []
  if (match) {
    const now = flat(TONES.map((_, b) => 10 * Math.log10(bandFrames(mono(whole), 48000).reduce((s, f) => s + f[b], 1e-14))), 4, 24), then = flat(match, 4, 24)
    const eq = fitEq(then.map((g, b) => between(g - now[b], -5, 5)), TONES.map((f) => (f < 50 || f > 13000 ? 0.2 : 1)), 4)
    if (Object.keys(eq).some((k) => !/Hz|Q$/.test(k) && Math.abs(eq[k]) >= 0.4)) master.push(fx('eq', eq))
  } else if (v.master) master.push(fx('eq', v.master))
  const top = listenTo(whole)?.top ?? -10
  master.push(fx('comp', { threshold: between(top - 4, -60, 0), ratio: 1.8, attack: 30, release: 200, knee: 12, auto: 0 }))
  whole = through(whole, master, bpm)
  onStep('Setting the loudness', 0.93)
  await breath(); stop()
  const done = await finish(whole, loud, -1, signal)
  master.push(fx('limiter', { gain: between(done.gainDb, -12, 24), ceiling: done.limited ? done.ceiling : -1, release: 80 }))
  p = withRack(p, MASTER, master)
  notes.push({ name: 'Master', text: `glue, then peaks held under −1 dB, ${said(done.level.lufs)} LUFS` })
  onStep('Done', 1)
  return { project: { ...p, mixed: { vibe: plan.vibe, buses: made } }, notes }
}

// ─── Reading a finished mix ──────────────────────────────────────────────────

/** The part of the original that plays during `span` of the timeline. */
function cutOut(o: { sound: Sound; offset: number }, span: { from: number; to: number }): Sound {
  const { ch, sr } = o.sound, n = Math.round((span.to - span.from) * sr), from = Math.round((span.from - o.offset) * sr)
  return { sr, ch: ch.map((c) => { const x = new Float32Array(n), a = Math.max(0, from), b = Math.min(c.length, from + n); if (b > a) x.set(c.subarray(a, b), a - from); return x }) }
}

/** How alike two levels move, in dB: 1 is the same, 0 nothing to do with each other. */
function together(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length), x = a.slice(0, n).map((v) => Math.log(v + 1e-14)), y = b.slice(0, n).map((v) => Math.log(v + 1e-14)), mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n
  let xy = 0, xx = 0, yy = 0
  for (let i = 0; i < n; i++) { xy += (x[i] - mx) * (y[i] - my); xx += (x[i] - mx) ** 2; yy += (y[i] - my) ** 2 }
  return xx > 1e-9 && yy > 1e-9 ? xy / Math.sqrt(xx * yy) : 0
}

/** How much of the beat and of the voices is in a finished mix, dB in each of TONES. They have
 *  to line up in time. Null when the mix isn't made of them. */
export function unmix(mix: Float32Array, beat: Float32Array, voice: Float32Array, sr: number): { beat: number[]; voice: number[]; sureBeat: number[]; sureVoice: number[]; original: number[]; wetness: number | null; like: number } | null {
  const M = bandFrames(mix, sr), B = bandFrames(beat, sr), V = bandFrames(voice, sr), n = Math.min(M.length, B.length, V.length)
  if (n < 40) return null
  const a: number[] = [], c: number[] = [], sureA: number[] = [], sureC: number[] = [], original: number[] = [], misses: number[] = []
  for (let k = 0; k < TONES.length; k++) {
    let x = 1, y = 1, all = 0, bAll = 0, vAll = 0
    for (let i = 0; i < n; i++) { all += M[i][k]; bAll += B[i][k]; vAll += V[i][k] }
    original.push(all / n)
    // What neither part explains, reverb mostly, stops the quiet frames from deciding.
    const floor = all / n * 0.05
    x = y = all / (bAll + vAll + 1e-14)
    // Least squares in proportion to the level expected, over and over, as that expectation gets better.
    for (let round = 0; round < 12; round++) {
      let bb = 0, bv = 0, vv = 0, bm = 0, vm = 0
      for (let i = 0; i < n; i++) {
        const b = B[i][k], v = V[i][k], m = M[i][k], e = x * b + y * v + floor, w = 1 / (e * e)
        bb += w * b * b; bv += w * b * v; vv += w * v * v; bm += w * b * m; vm += w * v * m
      }
      const det = bb * vv - bv * bv
      let nx = det > 1e-9 * bb * vv ? (bm * vv - vm * bv) / det : x, ny = det > 1e-9 * bb * vv ? (vm * bb - bm * bv) / det : y
      if (nx <= 0) { nx = 1e-6; ny = vv > 0 ? vm / vv : 0 } else if (ny <= 0) { ny = 1e-6; nx = bb > 0 ? bm / bb : 0 }
      x = Math.max(1e-6, nx); y = Math.max(1e-6, ny)
    }
    a.push(10 * Math.log10(x)); c.push(10 * Math.log10(y))
    // A side only counts where it can be heard past the other.
    const bShare = x * bAll / (x * bAll + y * vAll + 1e-14)
    sureA.push(bAll / n > 1e-11 ? 0.05 + bShare : 0.01); sureC.push(vAll / n > 1e-11 && TONES[k] > 110 ? 0.02 + Math.min(1, (1 - bShare) * 2) : 0.01)
    // Whether the two together rise and fall with the mix.
    if (TONES[k] > 60 && TONES[k] < 12000) misses.push(together(M.map((f) => f[k] + floor), B.map((f, i) => x * f[k] + y * (V[i]?.[k] ?? 0) + floor)))
  }
  const like = at(misses.sort((p, q) => p - q), 0.5)
  if (like < 0.6) return null
  const mid = (s: number[]): number => 10 ** (s.slice(11, 21).reduce((p, q) => p + q, 0) / 100)
  return { beat: a, voice: c, sureBeat: sureA, sureVoice: sureC, original, like, wetness: wetness(mix, beat, voice, mid(a), sr) }
}

/** What's left ringing just after the voice stops, against the voice (and its room) just before. */
export function wetness(mix: Float32Array, beat: Float32Array | null, voice: Float32Array, a: number, sr: number): number | null {
  const hop = N_WET, lo = TONES.findIndex((f) => f > 600), hi = TONES.findIndex((f) => f > 4200)
  const lane = (x: Float32Array): number[] => bandFrames(x, sr, hop).map((f) => { let s = 0; for (let b = lo; b < hi; b++) s += f[b]; return s })
  const M = lane(mix), B = beat ? lane(beat) : null, V = lane(voice), top = at([...V].sort((p, q) => p - q), 0.95), wide = Math.ceil(4096 / hop), step = hop / sr
  const tails: number[] = []
  const pre = Math.round(0.35 / step), post = Math.round(0.3 / step)
  for (let i = pre; i + wide + post < V.length; i++) {
    // The last frame with voice in it, and nothing sung for a while after.
    if (V[i] < top * 0.02 || V[i + wide] > top * 1e-5) continue
    let clear = true
    for (let k = i + wide; k <= i + wide + post; k++) if (V[k] > top * 1e-5) { clear = false; break }
    if (!clear) continue
    let before = 0, left = 0, under = 0
    for (let k = i - pre; k <= i; k++) before += M[k] - (B ? B[k] * a : 0)
    for (let k = i + wide; k < i + wide + post; k++) { left += M[k] - (B ? B[k] * a : 0); under += B ? B[k] * a : 0 }
    if (before > 0 && under / post < before / pre * 0.5) tails.push(left / post / (before / pre))
    i += wide
  }
  return tails.length >= 3 ? Math.max(0, at(tails.sort((p, q) => p - q), 0.5)) : null
}
const N_WET = 1024
