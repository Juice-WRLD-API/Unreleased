// Ready-made racks and the user's own saved ones, and saved settings for single effects.
import { ls } from '../persist'
import type { FxPreset, FxType, SmEffect } from './effects'
import { uid } from './id'

export interface SavedRack { id: string; name: string; rack: SmEffect[] }

const fx = (type: FxType, p?: Record<string, number>, mix?: number): SmEffect => ({ id: type, type, ...(p ? { p } : {}), ...(mix != null ? { mix } : {}) })

/** Starting points, made for a rap vocal over a two-track beat. */
export const READY_RACKS: { name: string; hint: string; for: 'voice' | 'beat' | 'master'; rack: SmEffect[] }[] = [
  {
    name: 'Lead vocal', hint: 'Tuned, bright and up front', for: 'voice',
    rack: [
      fx('gate', { threshold: -52, range: 18, release: 220 }), fx('tune', { speed: 14, human: 12, flex: 8 }),
      fx('eq', { lowCut: 1, lowCutHz: 95, aHz: 300, a: -3, cHz: 4200, c: 2.5, highHz: 10500, high: 3 }),
      fx('comp', { threshold: -24, ratio: 4, attack: 5, release: 80 }), fx('deess', { threshold: -36, range: 9 }),
      fx('comp', { threshold: -16, ratio: 2.5, attack: 18, release: 160, knee: 10 }), fx('exciter', { amount: 18 }),
    ],
  },
  {
    name: 'Doubles', hint: 'Thinner and to the sides, under the lead', for: 'voice',
    rack: [fx('tune', { speed: 5, human: 5 }), fx('eq', { lowCut: 1, lowCutHz: 180, aHz: 350, a: -4, cHz: 3500, c: -2, highHz: 9000, high: 3 }), fx('comp', { threshold: -30, ratio: 6, attack: 3, release: 70 }), fx('deess', { threshold: -40, range: 14 }), fx('widener', { haas: 14, mono: 200 })],
  },
  {
    name: 'Ad-libs', hint: 'Filtered, wide and echoing', for: 'voice',
    rack: [fx('tune', { speed: 3, human: 0 }), fx('eq', { lowCut: 1, lowCutHz: 260, cHz: 4000, c: 3, highCut: 1, highCutHz: 9500 }), fx('comp', { threshold: -30, ratio: 6, attack: 2, release: 60 }), fx('delay', { note: 7, ping: 1, feedback: 38, highCut: 3800, lowCut: 400 }, 0.28), fx('reverb', { size: 60, decay: 2.4, lowCut: 350 }, 0.22)],
  },
  {
    name: 'Phone call', hint: 'Narrow and gritty', for: 'voice',
    rack: [fx('eq', { lowCut: 1, lowCutHz: 420, bHz: 1700, b: 6, bQ: 0.7, highCut: 1, highCutHz: 3400 }), fx('drive', { mode: 1, drive: 12 }), fx('comp', { threshold: -28, ratio: 8 })],
  },
  {
    name: 'Clean up only', hint: 'Low cut, gate and a light touch', for: 'voice',
    rack: [fx('gate', { threshold: -48, range: 24, release: 200 }), fx('eq', { lowCut: 1, lowCutHz: 85, aHz: 300, a: -2 }), fx('comp', { threshold: -20, ratio: 2, attack: 15, release: 160, knee: 12 })],
  },
  {
    name: 'Room for the voice', hint: 'Dips the beat where the words are', for: 'beat',
    rack: [fx('eq', { aHz: 350, a: -1.5, bHz: 2200, b: -2.5, bQ: 0.6 })],
  },
  {
    name: 'Loud master', hint: 'Glue, then a limiter at -1 dB', for: 'master',
    rack: [fx('comp', { threshold: -16, ratio: 1.8, attack: 30, release: 200, knee: 12 }), fx('limiter', { gain: 4, ceiling: -1 })],
  },
  { name: 'Safe master', hint: 'Only catches peaks', for: 'master', rack: [fx('limiter', { ceiling: -1 })] },
]

const RACKS = 'sessionMaker:racks', PRESETS = 'sessionMaker:fxPresets'

export const savedRacks = (): SavedRack[] => ls.get<SavedRack[]>(RACKS) ?? []
export function saveRack(name: string, rack: SmEffect[]): void { ls.set(RACKS, [...savedRacks().filter((r) => r.name !== name), { id: uid(), name, rack }]) }
export function deleteRack(id: string): void { ls.set(RACKS, savedRacks().filter((r) => r.id !== id)) }

export const savedPresets = (type: FxType): FxPreset[] => ls.get<Partial<Record<FxType, FxPreset[]>>>(PRESETS)?.[type] ?? []
export function savePreset(type: FxType, preset: FxPreset): void {
  const all = ls.get<Partial<Record<FxType, FxPreset[]>>>(PRESETS) ?? {}
  ls.set(PRESETS, { ...all, [type]: [...(all[type] ?? []).filter((x) => x.name !== preset.name), preset] })
}
export function deletePreset(type: FxType, name: string): void {
  const all = ls.get<Partial<Record<FxType, FxPreset[]>>>(PRESETS) ?? {}
  ls.set(PRESETS, { ...all, [type]: (all[type] ?? []).filter((x) => x.name !== name) })
}
