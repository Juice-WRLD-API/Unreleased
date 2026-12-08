// BPM and musical key with where each came from (backend docs/40-bpm-and-key.md).
// `analysis` and `filename` values are estimates from `manage.py analyze_bpm_key`;
// anyone signed in can confirm or correct one through a song edit proposal,
// and once a trusted account approves it the source becomes `editor`.
import type { BpmKeySource, JWApiSong } from './juicewrldApi'
import { createProposal, type SongEditProposal } from './userApi'

export type BpmKeyField = 'bpm' | 'key'

export interface BpmKeyValue {
  value: string
  source: BpmKeySource
  estimate: boolean
  /** 0..1 for estimates, null for people's values. */
  confidence: number | null
}

type BpmKeySong = Pick<JWApiSong, 'bpm' | 'key' | 'bpm_source' | 'key_source' | 'bpm_confidence' | 'key_confidence'>

export const isEstimateSource = (source: BpmKeySource | null | undefined): boolean =>
  source === 'analysis' || source === 'filename'

export function bpmKeyValue(song: BpmKeySong, field: BpmKeyField): BpmKeyValue | null {
  const raw = field === 'bpm' ? song.bpm : song.key
  const value = raw == null ? '' : String(raw).trim()
  if (!value) return null
  const source = ((field === 'bpm' ? song.bpm_source : song.key_source) ?? '') as BpmKeySource
  const confidence = (field === 'bpm' ? song.bpm_confidence : song.key_confidence) ?? null
  return { value, source, estimate: isEstimateSource(source), confidence }
}

export const SOURCE_LABELS: Record<BpmKeySource, string> = {
  editor: 'entered by a person',
  analysis: 'estimated from the audio',
  filename: "from the beat's name",
  '': '',
}

/** "Estimated from the audio (72% sure)" and the like, for tooltips. */
export function bpmKeyHint(v: BpmKeyValue): string {
  const what = SOURCE_LABELS[v.source]
  if (!what) return ''
  const sure = v.estimate && v.confidence != null ? ` (${Math.round(v.confidence * 100)}% sure)` : ''
  return what.charAt(0).toUpperCase() + what.slice(1) + sure
}

const PITCHES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
const LETTER: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }

/** "am", "F#m", "a minor", "Ebmaj" to the server's spelling ("A minor"). null if unreadable. */
export function normalizeKeyName(text: string): string | null {
  const m = /^\s*([a-g])\s*([#♯b♭]?)\s*(m|min|minor|maj|major)?\s*$/i.exec(text)
  if (!m) return null
  let pc = LETTER[m[1].toLowerCase()]
  if (m[2] === '#' || m[2] === '♯') pc += 1
  if (m[2] === 'b' || m[2] === '♭') pc -= 1
  const minor = !!m[3] && /^m(in(or)?)?$/i.test(m[3])
  return `${PITCHES[(pc + 12) % 12]} ${minor ? 'minor' : 'major'}`
}

/** A tempo as the server stores it ("150", "142.5"). null if not a sane tempo. */
export function normalizeBpm(text: string): string | null {
  const n = Number(text.trim())
  if (!Number.isFinite(n) || n < 30 || n > 300) return null
  const r = Math.round(n * 10) / 10
  return Number.isInteger(r) ? String(r) : r.toFixed(1)
}

/**
 * Proposes BPM/key for a song. `values` changes a field; `confirm` keeps the
 * current value but marks it as a person's once approved.
 */
export function proposeBpmKey(
  song: Pick<JWApiSong, 'id' | 'name' | 'bpm' | 'key'>,
  values: Partial<Record<BpmKeyField, string>>,
  confirm: BpmKeyField[] = [],
): Promise<SongEditProposal> {
  const proposed: Record<string, unknown> = {}
  for (const field of ['bpm', 'key'] as const) {
    const next = values[field]
    if (next != null) proposed[field] = next
    if (confirm.includes(field)) {
      proposed[field] ??= String((field === 'bpm' ? song.bpm : song.key) ?? '')
      proposed[`${field}_source`] = 'editor'
    }
  }
  if (!Object.keys(proposed).length) return Promise.reject(new Error('Nothing to propose.'))
  const what = [proposed.bpm != null ? 'BPM' : '', proposed.key != null ? 'key' : ''].filter(Boolean).join(' and ')
  const verb = Object.keys(values).length ? 'Set' : 'Confirm'
  return createProposal({
    song: song.id,
    change_type: 'update',
    title: `${verb} ${what}: ${song.name}`,
    proposed_data: proposed,
  })
}
