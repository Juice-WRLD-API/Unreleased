// Studio's effects as people see them: names, settings, presets. What they do to the
// sound is in dsp/effects.ts and dsp/pitch.ts (and native/vsthost/session_fx.h), which
// read the settings by their place in these lists: add new ones at the end only.
import { NOTE_BEATS } from './dsp/core'

export type FxType = 'eq' | 'comp' | 'limiter' | 'deess' | 'gate' | 'tune' | 'pitch' | 'harmony' | 'doubler' | 'reverb' | 'delay' | 'widener'
  | 'chorus' | 'flanger' | 'phaser' | 'drive' | 'exciter' | 'crush' | 'filter' | 'tapestop' | 'autopan' | 'pump' | 'shaper' | 'vinyl' | 'utility'

export interface FxParam {
  id: string
  label: string
  min: number
  max: number
  def: number
  unit?: 'Hz' | 'dB' | 'ms' | 's' | '%' | 'st' | 'ct' | ':1' | 'bits' | 'Q'
  /** Knob travel follows the logarithm of the value. */
  log?: boolean
  step?: number
  /** A choice: the value is the option's index. */
  options?: string[]
  /** An on/off switch. */
  toggle?: boolean
  /** Not shown as a knob: another control sets it. */
  hidden?: boolean
}

export interface FxPreset { name: string; p: Record<string, number>; mix?: number }

export interface FxDef {
  type: FxType
  name: string
  /** One line on what it's for. */
  hint: string
  group: 'Voice' | 'Tone' | 'Level' | 'Space' | 'Movement' | 'Color'
  /** Other words people look for it by. */
  also: string
  params: FxParam[]
  presets: FxPreset[]
  /** What its meter shows. */
  meter?: 'reduction' | 'note'
  /** The mix a new one starts at; missing is 1. */
  mix?: number
}

const NOTES = ['Off', '1 bar', '1/2', '1/2 dot', '1/4', '1/4 dot', '1/8', '1/8 dot', '1/8 trip', '1/16', '1/16 trip', '1/32']
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
/** Scales by the semitones they allow above the key. */
export const SCALES: { name: string; steps: number[] }[] = [
  { name: 'Minor', steps: [0, 2, 3, 5, 7, 8, 10] },
  { name: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] },
  { name: 'Chromatic', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  { name: 'Harmonic minor', steps: [0, 2, 3, 5, 7, 8, 11] },
  { name: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
  { name: 'Minor pentatonic', steps: [0, 3, 5, 7, 10] },
  { name: 'Major pentatonic', steps: [0, 2, 4, 7, 9] },
]

/** The notes a key and scale allow, a bit each, C first. `off` takes notes out. */
export function scaleMask(key: number, scale: number, off = 0): number {
  let m = 0
  for (const s of (SCALES[Math.round(scale)] ?? SCALES[0]).steps) m |= 1 << ((Math.round(key) + s) % 12)
  return m & ~off & 4095
}

const pct = (id: string, label: string, def: number, max = 100, min = 0): FxParam => ({ id, label, min, max, def, unit: '%', step: 1 })
const hz = (id: string, label: string, def: number, min: number, max: number): FxParam => ({ id, label, min, max, def, unit: 'Hz', log: true })
const db = (id: string, label: string, def: number, min: number, max: number): FxParam => ({ id, label, min, max, def, unit: 'dB', step: 0.1 })
const ms = (id: string, label: string, def: number, min: number, max: number, log = true): FxParam => ({ id, label, min, max, def, unit: 'ms', log })
const sw = (id: string, label: string, def = 0): FxParam => ({ id, label, min: 0, max: 1, def, toggle: true })
const pick = (id: string, label: string, options: string[], def = 0): FxParam => ({ id, label, min: 0, max: options.length - 1, def, options, step: 1 })
const KEY: FxParam = pick('key', 'Key', NOTE_NAMES)
const SCALE: FxParam = pick('scale', 'Scale', SCALES.map((s) => s.name))
const SKIP: FxParam = { id: 'skip', label: 'Notes left out', min: 0, max: 4095, def: 0, hidden: true }

export const EFFECTS: FxDef[] = [
  {
    type: 'tune', name: 'Tune', group: 'Voice', hint: 'Pulls a voice onto the notes of a key', also: 'autotune auto-tune pitch correction melodyne antares vocal key', meter: 'note',
    params: [
      { id: 'mask', label: 'Notes', min: 0, max: 4095, def: 4095, hidden: true },
      ms('speed', 'Retune', 18, 0, 400, false), pct('flex', 'Flex', 0), pct('human', 'Humanize', 10), pct('vibrato', 'Vibrato', 0, 100, -100),
      { id: 'transpose', label: 'Transpose', min: -24, max: 24, def: 0, unit: 'st', step: 1 }, { id: 'detune', label: 'Detune', min: -100, max: 100, def: 0, unit: 'ct', step: 1 },
      { id: 'formant', label: 'Formant', min: -12, max: 12, def: 0, unit: 'st', step: 0.1 }, pct('amount', 'Amount', 100),
      pick('voice', 'Voice', ['Any', 'High', 'Middle', 'Low']), pct('tracking', 'Tracking', 60), sw('classic', 'Classic'),
      KEY, SCALE, SKIP,
    ],
    presets: [
      { name: 'Hard tune', p: { speed: 0, human: 0, flex: 0 } },
      { name: 'Classic hard', p: { speed: 0, human: 0, flex: 0, classic: 1 } },
      { name: 'Juice', p: { speed: 14, human: 12, flex: 8, vibrato: 0 } },
      { name: 'Natural', p: { speed: 60, human: 45, flex: 35 } },
      { name: 'Barely there', p: { speed: 120, human: 60, flex: 55, amount: 80 } },
      { name: 'Ad-libs, high', p: { speed: 4, human: 0, formant: 2.5 } },
      { name: 'Ad-libs, low', p: { speed: 4, human: 0, transpose: -12, formant: -3 } },
      { name: 'Robot', p: { speed: 0, human: 0, vibrato: -100, tracking: 90 } },
    ],
  },
  {
    type: 'eq', name: 'EQ', group: 'Tone', hint: 'Seven bands with a live spectrum', also: 'equalizer equaliser parametric bass treble low cut high pass filter fruity',
    params: [
      sw('lowCut', 'Low cut'), hz('lowCutHz', 'Low cut', 90, 20, 1000), pick('slope', 'Slope', ['12 dB', '24 dB'], 1),
      hz('lowHz', 'Low shelf', 120, 20, 1000), db('low', 'Low', 0, -18, 18),
      hz('aHz', 'Low mid', 300, 40, 2000), db('a', 'Low mid', 0, -18, 18), { id: 'aQ', label: 'Width', min: 0.2, max: 12, def: 1, unit: 'Q', log: true },
      hz('bHz', 'Mid', 1000, 100, 8000), db('b', 'Mid', 0, -18, 18), { id: 'bQ', label: 'Width', min: 0.2, max: 12, def: 1, unit: 'Q', log: true },
      hz('cHz', 'High mid', 3500, 500, 16000), db('c', 'High mid', 0, -18, 18), { id: 'cQ', label: 'Width', min: 0.2, max: 12, def: 1, unit: 'Q', log: true },
      hz('highHz', 'High shelf', 9000, 1000, 18000), db('high', 'High', 0, -18, 18),
      sw('highCut', 'High cut'), hz('highCutHz', 'High cut', 16000, 1000, 20000), db('out', 'Output', 0, -18, 18),
    ],
    presets: [
      { name: 'Vocal clean-up', p: { lowCut: 1, lowCutHz: 95, aHz: 320, a: -3, aQ: 1.2, cHz: 3800, c: 2, highHz: 10000, high: 2.5 } },
      { name: 'Bright lead', p: { lowCut: 1, lowCutHz: 110, aHz: 280, a: -4, cHz: 4500, c: 3.5, cQ: 0.8, highHz: 11000, high: 5 } },
      { name: 'Warm', p: { lowCut: 1, lowCutHz: 70, lowHz: 180, low: 2.5, cHz: 3000, c: -1.5, highHz: 9000, high: -2 } },
      { name: 'Phone', p: { lowCut: 1, lowCutHz: 420, bHz: 1700, b: 6, bQ: 0.7, highCut: 1, highCutHz: 3400 } },
      { name: 'Behind a wall', p: { highCut: 1, highCutHz: 1000, lowHz: 160, low: 4 } },
      { name: 'Ad-lib thin', p: { lowCut: 1, lowCutHz: 260, cHz: 4000, c: 3 } },
      { name: 'Beat, room for the voice', p: { aHz: 350, a: -1.5, bHz: 2200, b: -2.5, bQ: 0.6 } },
    ],
  },
  {
    type: 'comp', name: 'Compressor', group: 'Level', hint: 'Evens out loud and quiet words', also: 'compression dynamics glue level', meter: 'reduction',
    params: [db('threshold', 'Threshold', -24, -60, 0), { id: 'ratio', label: 'Ratio', min: 1, max: 20, def: 4, unit: ':1', log: true }, db('knee', 'Knee', 6, 0, 24),
      ms('attack', 'Attack', 6, 0.1, 200), ms('release', 'Release', 90, 5, 1200), db('makeup', 'Gain', 0, -12, 24), sw('auto', 'Auto gain', 1)],
    presets: [
      { name: 'Vocal', p: { threshold: -24, ratio: 4, attack: 5, release: 80 } },
      { name: 'In your face', p: { threshold: -32, ratio: 8, attack: 1, release: 50, knee: 3 } },
      { name: 'Gentle', p: { threshold: -20, ratio: 2, attack: 15, release: 160, knee: 12 } },
      { name: 'Bus glue', p: { threshold: -16, ratio: 2, attack: 30, release: 200, knee: 10 } },
      { name: 'Smash', p: { threshold: -42, ratio: 20, attack: 0.3, release: 40, knee: 0, makeup: 8 }, mix: 0.5 },
    ],
  },
  {
    type: 'deess', name: 'De-esser', group: 'Voice', hint: 'Softens harsh S and T sounds', also: 'sibilance esses harsh deesser', meter: 'reduction',
    params: [hz('freq', 'From', 6000, 2000, 12000), db('threshold', 'Threshold', -34, -60, 0), db('range', 'Most', 10, 0, 24), sw('wide', 'Whole voice'), sw('listen', 'Listen')],
    presets: [{ name: 'Soft', p: { threshold: -30, range: 6 } }, { name: 'Firm', p: { threshold: -40, range: 14 } }, { name: 'Dark voice', p: { freq: 4500, threshold: -36, range: 10 } }],
  },
  {
    type: 'gate', name: 'Gate', group: 'Level', hint: 'Closes between phrases, so breaths and headphones drop out', also: 'noise gate expander silence bleed breath', meter: 'reduction',
    params: [db('threshold', 'Threshold', -46, -80, 0), db('range', 'Closes by', 30, 0, 80), ms('attack', 'Attack', 1, 0.1, 50), ms('hold', 'Hold', 80, 0, 1000, false), ms('release', 'Release', 140, 5, 1500)],
    presets: [{ name: 'Clean gaps', p: {} }, { name: 'Tight', p: { threshold: -38, range: 60, hold: 30, release: 50 } }, { name: 'Just lower it', p: { threshold: -44, range: 10, release: 250 } }],
  },
  {
    type: 'pitch', name: 'Pitch', group: 'Voice', hint: 'Moves a voice up or down without changing its length', also: 'pitch shifter transpose semitones formant chipmunk deep',
    params: [{ id: 'semis', label: 'Semitones', min: -24, max: 24, def: 0, unit: 'st', step: 1 }, { id: 'cents', label: 'Fine', min: -100, max: 100, def: 0, unit: 'ct', step: 1 },
      { id: 'formant', label: 'Formant', min: -12, max: 12, def: 0, unit: 'st', step: 0.1 }, pick('kind', 'For', ['One voice', 'Anything'])],
    presets: [{ name: 'Octave down', p: { semis: -12, formant: -2 } }, { name: 'Octave up', p: { semis: 12, formant: 3 } }, { name: 'Deeper voice', p: { semis: 0, formant: -4 } }, { name: 'Smaller voice', p: { semis: 0, formant: 4 } }],
  },
  {
    type: 'harmony', name: 'Harmony', group: 'Voice', hint: 'Sings up to three parts along with the voice, in key', also: 'harmonizer harmoniser backing vocals thirds fifths choir', meter: 'note',
    params: [
      { id: 'mask', label: 'Notes', min: 0, max: 4095, def: 4095, hidden: true },
      { id: 'aStep', label: 'Part 1', min: -14, max: 14, def: 2, step: 1 }, pct('aLevel', 'Level 1', 45), pct('aPan', 'Pan 1', -60, 100, -100),
      { id: 'bStep', label: 'Part 2', min: -14, max: 14, def: -3, step: 1 }, pct('bLevel', 'Level 2', 35), pct('bPan', 'Pan 2', 60, 100, -100),
      { id: 'cStep', label: 'Part 3', min: -14, max: 14, def: -7, step: 1 }, pct('cLevel', 'Level 3', 0), pct('cPan', 'Pan 3', 0, 100, -100),
      { id: 'formant', label: 'Formant', min: -12, max: 12, def: 0, unit: 'st', step: 0.1 }, pct('lead', 'Lead', 100), ms('loose', 'Loosen', 0, 0, 40, false),
      KEY, SCALE, SKIP,
    ],
    presets: [
      { name: 'Third above', p: { aStep: 2, aLevel: 50, aPan: 0, bLevel: 0 } },
      { name: 'Wide thirds', p: { aStep: 2, aLevel: 45, aPan: -80, bStep: -5, bLevel: 40, bPan: 80 } },
      { name: 'Octave under', p: { aStep: -7, aLevel: 55, aPan: 0, bLevel: 0, formant: -1 } },
      { name: 'Choir', p: { aStep: 2, aLevel: 40, aPan: -70, bStep: 4, bLevel: 35, bPan: 70, cStep: -7, cLevel: 40, formant: 0.5 } },
    ],
  },
  {
    type: 'doubler', name: 'Doubler', group: 'Voice', hint: 'Adds slightly detuned copies at the sides', also: 'double micro shift widen stack adt',
    params: [pick('voices', 'Copies', ['2', '4', '6']), { id: 'detune', label: 'Detune', min: 0, max: 50, def: 9, unit: 'ct', step: 0.5 }, ms('delay', 'Delay', 14, 3, 60), pct('width', 'Width', 100), pct('level', 'Level', 60)],
    presets: [{ name: 'Wide lead', p: {} }, { name: 'Thick', p: { voices: 1, detune: 14, delay: 18, level: 75 } }, { name: 'Six at once', p: { voices: 2, detune: 18, delay: 22, level: 85 } }],
  },
  {
    type: 'reverb', name: 'Reverb', group: 'Space', hint: 'A room around the sound', also: 'verb room hall plate space ambience', mix: 0.25,
    params: [pct('size', 'Size', 55), { id: 'decay', label: 'Decay', min: 0.2, max: 12, def: 2.2, unit: 's', log: true }, ms('pre', 'Pre-delay', 20, 0, 250, false), hz('lowCut', 'Low cut', 220, 20, 1500), hz('highCut', 'High cut', 9000, 800, 20000), pct('damp', 'Damping', 35), pct('width', 'Width', 100, 150), pct('duck', 'Duck', 0)],
    presets: [
      { name: 'Vocal plate', p: { size: 40, decay: 1.8, pre: 25, lowCut: 280, highCut: 8500, damp: 25 } },
      { name: 'Small room', p: { size: 10, decay: 0.6, pre: 5, damp: 50 } },
      { name: 'Hall', p: { size: 85, decay: 3.4, pre: 35, damp: 40 } },
      { name: 'Endless', p: { size: 100, decay: 10, pre: 40, damp: 20, lowCut: 350 } },
      { name: 'Out of the way', p: { size: 60, decay: 2.6, pre: 30, duck: 70 } },
    ],
  },
  {
    type: 'delay', name: 'Delay', group: 'Space', hint: 'Echoes in time with the beat', also: 'echo repeat ping pong throw slap', mix: 0.25,
    params: [pick('note', 'Note', NOTES, 7), ms('time', 'Time', 350, 1, 4000), pct('feedback', 'Feedback', 35, 98), hz('lowCut', 'Low cut', 250, 20, 1500), hz('highCut', 'High cut', 5000, 800, 20000), sw('ping', 'Ping-pong'), pct('width', 'Width', 100, 150), pct('duck', 'Duck', 0), pct('wobble', 'Wobble', 0)],
    presets: [
      { name: 'Dotted eighth', p: {} }, { name: 'Quarter ping-pong', p: { note: 4, ping: 1, feedback: 45 } },
      { name: 'Slap', p: { note: 0, time: 95, feedback: 0, highCut: 7000 } }, { name: 'Throw', p: { note: 2, feedback: 55, highCut: 3000, lowCut: 500 } },
      { name: 'Out of the way', p: { duck: 75, feedback: 40 } }, { name: 'Old tape', p: { note: 4, wobble: 60, highCut: 2600, feedback: 50 } },
    ],
  },
  {
    type: 'widener', name: 'Width', group: 'Space', hint: 'Wider or narrower, with the low end kept in the middle', also: 'stereo widener imager separation mono',
    params: [pct('width', 'Width', 130, 200), { id: 'mono', label: 'Mono below', min: 0, max: 500, def: 120, unit: 'Hz', step: 1 }, ms('haas', 'Spread', 0, 0, 30, false)],
    presets: [{ name: 'Wider', p: { width: 150 } }, { name: 'Narrow', p: { width: 50 } }, { name: 'Mono', p: { width: 0 } }, { name: 'One voice to both sides', p: { haas: 14, mono: 200 } }],
  },
  {
    type: 'chorus', name: 'Chorus', group: 'Movement', hint: 'Shimmering copies', also: 'ensemble detune shimmer', mix: 0.4,
    params: [{ id: 'rate', label: 'Rate', min: 0.05, max: 8, def: 0.7, unit: 'Hz', log: true }, pct('depth', 'Depth', 45), ms('delay', 'Delay', 14, 4, 45), pct('feedback', 'Feedback', 0, 70), pct('width', 'Width', 100)],
    presets: [{ name: 'Slow', p: { rate: 0.3 } }, { name: 'Deep', p: { rate: 0.5, depth: 80 }, mix: 0.5 }, { name: 'Vibrato', p: { rate: 5, depth: 25, width: 0 }, mix: 1 }],
  },
  {
    type: 'flanger', name: 'Flanger', group: 'Movement', hint: 'A sweeping, metallic whoosh', also: 'jet sweep comb', mix: 0.6,
    params: [{ id: 'rate', label: 'Rate', min: 0.02, max: 6, def: 0.25, unit: 'Hz', log: true }, pct('depth', 'Depth', 70), ms('delay', 'Delay', 2, 0.2, 12), pct('feedback', 'Feedback', 45, 95, -95), pct('width', 'Width', 50)],
    presets: [{ name: 'Slow jet', p: { rate: 0.1, feedback: 70 } }, { name: 'Hollow', p: { feedback: -70 } }],
  },
  {
    type: 'phaser', name: 'Phaser', group: 'Movement', hint: 'A soft swirl', also: 'swirl allpass', mix: 0.7,
    params: [{ id: 'rate', label: 'Rate', min: 0.02, max: 8, def: 0.4, unit: 'Hz', log: true }, pct('depth', 'Depth', 70), hz('centre', 'Center', 900, 150, 6000), pct('feedback', 'Feedback', 30, 92), pick('stages', 'Stages', ['4', '6', '8', '12'], 1), pct('width', 'Width', 50)],
    presets: [{ name: 'Slow swirl', p: { rate: 0.15, stages: 2 } }, { name: 'Fast', p: { rate: 3 } }],
  },
  {
    type: 'autopan', name: 'Auto pan', group: 'Movement', hint: 'Moves side to side, or pulses the volume', also: 'tremolo pan gate stutter chop trance',
    params: [pick('note', 'Note', NOTES, 4), { id: 'rate', label: 'Rate', min: 0.05, max: 20, def: 1, unit: 'Hz', log: true }, pct('depth', 'Depth', 60), pick('mode', 'Moves', ['Volume', 'Side to side'], 1), pct('square', 'Square', 0)],
    presets: [{ name: 'Side to side', p: { note: 2 } }, { name: 'Tremolo', p: { mode: 0, note: 6 } }, { name: 'Chop', p: { mode: 0, note: 9, depth: 100, square: 100 } }],
  },
  {
    type: 'pump', name: 'Pump', group: 'Movement', hint: 'Dips on every beat, like a sidechain to the kick', also: 'sidechain ducking kickstart volume shaper',
    params: [pick('note', 'Every', NOTES.slice(1), 3), pct('depth', 'Depth', 60), pct('shape', 'Shape', 0, 100, -100), pct('offset', 'Offset', 0, 100)],
    presets: [{ name: 'Every beat', p: {} }, { name: 'Hard', p: { depth: 95 } }, { name: 'Half time', p: { note: 1, shape: 30 } }],
  },
  {
    type: 'filter', name: 'One-knob filter', group: 'Movement', hint: 'Left closes from the top, right from the bottom', also: 'dj filter low pass high pass sweep',
    params: [pct('pos', 'Filter', 0, 100, -100), pct('res', 'Resonance', 15)],
    presets: [{ name: 'Under water', p: { pos: -65 } }, { name: 'Radio intro', p: { pos: 55 } }],
  },
  {
    type: 'tapestop', name: 'Tape stop', group: 'Movement', hint: 'Slows to a halt while Stop is on; draw Stop as automation', also: 'vinyl brake turntable slow down',
    params: [sw('stop', 'Stop'), { id: 'down', label: 'Slows over', min: 0.05, max: 5, def: 0.8, unit: 's', log: true }, { id: 'up', label: 'Starts over', min: 0.02, max: 3, def: 0.1, unit: 's', log: true }],
    presets: [{ name: 'Quick brake', p: { down: 0.35 } }, { name: 'Long wind-down', p: { down: 2.2, up: 0.4 } }],
  },
  {
    type: 'drive', name: 'Drive', group: 'Color', hint: 'From a little warmth to full distortion', also: 'distortion saturation overdrive tube tape clipper fuzz',
    params: [pick('mode', 'Kind', ['Soft', 'Tube', 'Tape', 'Hard', 'Fold']), db('drive', 'Drive', 8, 0, 42), pct('tone', 'Tone', 0, 100, -100), db('out', 'Output', 0, -24, 12)],
    presets: [{ name: 'Warm tube', p: { mode: 1, drive: 6 } }, { name: 'Tape', p: { mode: 2, drive: 10, tone: -15 } }, { name: 'Blown out', p: { mode: 3, drive: 30 } }, { name: 'Megaphone', p: { mode: 3, drive: 24, tone: 60, out: -6 }, mix: 0.7 }],
  },
  {
    type: 'exciter', name: 'Air', group: 'Tone', hint: 'Adds sparkle by making new highs', also: 'exciter enhancer harmonic brightness fresh air',
    params: [hz('from', 'From', 5000, 1000, 12000), pct('amount', 'Amount', 35), pct('warm', 'Warmth', 20)],
    presets: [{ name: 'A little', p: { amount: 20 } }, { name: 'Dull phone recording', p: { from: 3000, amount: 70 } }],
  },
  {
    type: 'shaper', name: 'Punch', group: 'Level', hint: 'More or less hit, more or less body', also: 'transient shaper designer attack sustain',
    params: [pct('attack', 'Attack', 0, 100, -100), pct('body', 'Body', 0, 100, -100), db('out', 'Output', 0, -18, 12)],
    presets: [{ name: 'Harder drums', p: { attack: 50 } }, { name: 'Drier room', p: { body: -60 } }, { name: 'Longer tails', p: { body: 60 } }],
  },
  {
    type: 'crush', name: 'Bitcrusher', group: 'Color', hint: 'Old sampler grit', also: 'bit crush lofi lo-fi downsample 8 bit',
    params: [{ id: 'bits', label: 'Bits', min: 1, max: 16, def: 10, unit: 'bits', step: 0.5 }, hz('rate', 'Sample rate', 12000, 400, 48000)],
    presets: [{ name: 'Sampler', p: { bits: 12, rate: 22000 } }, { name: 'Game', p: { bits: 5, rate: 8000 } }],
  },
  {
    type: 'vinyl', name: 'Old record', group: 'Color', hint: 'Wobble, crackle and a worn top end', also: 'vinyl lofi lo-fi wow flutter crackle hiss tape cassette',
    params: [pct('wow', 'Wow', 25), pct('flutter', 'Flutter', 20), pct('crackle', 'Crackle', 30), pct('hiss', 'Hiss', 10), pct('age', 'Age', 30)],
    presets: [{ name: 'Dusty', p: {} }, { name: 'Cassette', p: { wow: 40, flutter: 45, crackle: 0, hiss: 45, age: 45 } }, { name: 'Attic find', p: { wow: 60, crackle: 90, hiss: 40, age: 85 } }],
  },
  {
    type: 'limiter', name: 'Limiter', group: 'Level', hint: 'Louder, and never over the ceiling', also: 'maximizer brickwall loudness master ceiling', meter: 'reduction',
    params: [db('gain', 'Gain', 0, -12, 24), db('ceiling', 'Ceiling', -1, -12, 0), ms('release', 'Release', 80, 5, 1000)],
    presets: [{ name: 'Safety', p: {} }, { name: 'Loud', p: { gain: 6, release: 60 } }, { name: 'Very loud', p: { gain: 10, release: 40 } }],
  },
  {
    type: 'utility', name: 'Utility', group: 'Level', hint: 'Gain, mono, swapped sides, flipped polarity', also: 'gain trim phase invert polarity mono swap',
    params: [db('gain', 'Gain', 0, -48, 24), sw('mono', 'Mono'), sw('swap', 'Swap sides'), sw('flipL', 'Flip left'), sw('flipR', 'Flip right')],
    presets: [],
  },
]

const byType = new Map(EFFECTS.map((e) => [e.type, e]))
export const fxDef = (type: string): FxDef | undefined => byType.get(type as FxType)

/** Effects matching what was typed, best first; all of them for nothing. */
export function searchEffects(q: string): FxDef[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return EFFECTS
  const score = (e: FxDef): number => {
    const name = e.name.toLowerCase(), rest = `${e.also} ${e.group} ${e.hint}`.toLowerCase()
    let s = 0
    for (const w of words) {
      if (name.startsWith(w)) s += 3
      else if (name.includes(w)) s += 2
      else if (rest.includes(w)) s += 1
      else return 0
    }
    return s
  }
  return EFFECTS.map((e) => [e, score(e)] as const).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).map(([e]) => e)
}

/** One effect on a strip. Settings left at their defaults aren't stored. */
export interface SmEffect {
  id: string
  type: FxType
  /** Switched off; missing is on. */
  off?: boolean
  /** How much of it is heard, 0 to 1; missing is all of it. */
  mix?: number
  p?: Record<string, number>
}

export const paramOf = (def: FxDef, id: string): FxParam | undefined => def.params.find((x) => x.id === id)

export const fxValue = (fx: SmEffect, param: FxParam): number => {
  const v = fx.p?.[param.id]
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(param.max, Math.max(param.min, v)) : param.def
}

/** The settings as the engines take them: every one, in order, with the scale worked out into notes. */
export function fxNumbers(fx: SmEffect): number[] {
  const def = fxDef(fx.type)
  if (!def) return []
  const out = def.params.map((q) => fxValue(fx, q))
  const mask = def.params.findIndex((q) => q.id === 'mask')
  if (mask >= 0) {
    const at = (id: string): number => out[def.params.findIndex((q) => q.id === id)]
    out[mask] = scaleMask(at('key'), at('scale'), at('skip'))
  }
  return out
}

/** Where a value sits on its control, 0 to 1, and back. */
export const toKnob = (q: FxParam, v: number): number =>
  q.log && q.min > 0 ? Math.log(v / q.min) / Math.log(q.max / q.min) : (v - q.min) / (q.max - q.min || 1)
export function fromKnob(q: FxParam, x: number): number {
  const u = Math.min(1, Math.max(0, x))
  const v = q.log && q.min > 0 ? q.min * (q.max / q.min) ** u : q.min + (q.max - q.min) * u
  return q.step ? Math.min(q.max, Math.max(q.min, Math.round(v / q.step) * q.step)) : v
}

const short = (v: number, digits: number): string => Number(v.toFixed(digits)).toString()

export function showValue(q: FxParam, v: number): string {
  if (q.options) return q.options[Math.round(v)] ?? ''
  if (q.toggle) return v > 0 ? 'On' : 'Off'
  switch (q.unit) {
    case 'Hz': return v >= 1000 ? `${short(v / 1000, v >= 10000 ? 1 : 2)} kHz` : `${short(v, v < 10 ? 2 : 0)} Hz`
    case 'dB': return `${v > 0 && q.min < 0 && q.max > 0 ? '+' : ''}${short(v, 1)} dB`
    case 'ms': return v >= 1000 ? `${short(v / 1000, 2)} s` : `${short(v, v < 10 ? 1 : 0)} ms`
    case 's': return `${short(v, 2)} s`
    case '%': return `${Math.round(v)}%`
    case 'st': return `${v > 0 ? '+' : ''}${short(v, 1)} st`
    case 'ct': return `${v > 0 ? '+' : ''}${short(v, 1)} ct`
    case ':1': return `${short(v, 1)}:1`
    case 'bits': return `${short(v, 1)} bits`
    default: return short(v, 2)
  }
}

/** Reads what someone typed for a value: "2.5k", "-6 dB", "1/8". */
export function readValue(q: FxParam, text: string): number | null {
  const s = text.trim().toLowerCase()
  if (q.options) { const i = q.options.findIndex((o) => o.toLowerCase() === s); if (i >= 0) return i }
  const m = /(-?\d+(?:[.,]\d+)?)\s*(k|s\b|ms)?/.exec(s)
  if (!m) return null
  let v = Number(m[1].replace(',', '.'))
  if (m[2] === 'k') v *= 1000
  if (q.unit === 'ms' && m[2] === 's') v *= 1000
  return Number.isFinite(v) ? Math.min(q.max, Math.max(q.min, v)) : null
}

/** Seconds an effect can ring on after the sound stops. */
export function fxTailSeconds(fx: SmEffect, bpm: number): number {
  const def = fxDef(fx.type)
  if (!def || fx.off) return 0
  const v = (id: string): number => { const q = paramOf(def, id); return q ? fxValue(fx, q) : 0 }
  if (fx.type === 'reverb') return v('decay') * 1.1 + v('pre') / 1000 + 0.2
  if (fx.type === 'delay') {
    const beats = NOTE_BEATS[Math.round(v('note'))], time = beats > 0 ? beats * 60 / (bpm || 120) : v('time') / 1000, fb = v('feedback') / 100
    return Math.min(20, time * (fb > 0.01 ? 1 + Math.log(0.003) / Math.log(fb) : 1.2))
  }
  return 0.1
}
