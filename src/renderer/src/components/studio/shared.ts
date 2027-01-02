// What Studio's parts share that isn't a component: sizes, colours, and what was last copied.
import type { FxCopy, SmProject } from '../../lib/sessionMaker'
import type { SmEffect } from '../../lib/studio/effects'
import { TRACK_COLORS } from './ui'

/** Heights of the marker lane, an automation lane and the map of the whole song. */
export const MARKER_H = 22, AUTO_H = 68, MAP_H = 30

/** A track's colour: its own, or the one its place gives it. */
export const laneColor = (p: SmProject, i: number): string => p.tracks[i]?.color ?? TRACK_COLORS[i % TRACK_COLORS.length]

/** Effects copied out of a rack, to paste into another. */
export const rackClipboard: { held: { rack: SmEffect[]; from: string } | null } = { held: null }

/** Effects copied from a lane, for pasting onto others - kept across projects this session. */
export const fxClipboard: { held: { fx: FxCopy; from: string } | null } = { held: null }

export interface Band { name: string; hz: string; gain?: string; q?: string; on?: string }
export const BANDS: Band[] = [
  { name: 'Low cut', hz: 'lowCutHz', on: 'lowCut' }, { name: 'Low shelf', hz: 'lowHz', gain: 'low' },
  { name: 'Low mid', hz: 'aHz', gain: 'a', q: 'aQ' }, { name: 'Mid', hz: 'bHz', gain: 'b', q: 'bQ' }, { name: 'High mid', hz: 'cHz', gain: 'c', q: 'cQ' },
  { name: 'High shelf', hz: 'highHz', gain: 'high' }, { name: 'High cut', hz: 'highCutHz', on: 'highCut' },
]

/** Effects whose picture needs the sound itself. */
export const LISTENS = new Set<SmEffect['type']>(['eq', 'comp', 'gate', 'deess', 'limiter', 'exciter', 'filter', 'crush', 'vinyl', 'phaser', 'flanger'])
