// What's in each take: when it was recorded, how much of it is sung, whether it's a false
// start, empty or the same recording under another name. Works from the peaks a loaded take
// has anyway, and keeps what it found on this device.
import { PEAKS_PER_SEC, type Take } from '../sessionMaker'
import { saysPart, type Part } from './automix'

export interface TakeFacts {
  /** Seconds with something in them. */
  sung: number
  /** From the first sound to the last, seconds into the file. */
  from: number
  to: number
  /** Loudest peak, dB. */
  peak: number
  /** The whole file in WAVE columns, 0-99. */
  wave: number[]
  /** The stretch from the first sound to the last in WAVE columns: two takes with the same one are the same recording. */
  print: number[]
}

export const WAVE = 56
/** A gap shorter than this is a breath, not a pause. */
const BREATH = 0.35

const columns = (p: Float32Array, a: number, b: number, top: number): number[] => Array.from({ length: WAVE }, (_, i) => {
  let m = 0
  for (let j = Math.floor(a + ((b - a) * i) / WAVE), e = Math.max(j + 1, Math.floor(a + ((b - a) * (i + 1)) / WAVE)); j < e && j < p.length; j++) if (p[j] > m) m = p[j]
  return top > 0 ? Math.round((m / top) * 99) : 0
})

/** Reads a take from its peaks (PEAKS_PER_SEC of them a second). */
export function factsOf(peaks: Float32Array): TakeFacts {
  const n = peaks.length
  let top = 0
  for (let i = 0; i < n; i++) if (peaks[i] > top) top = peaks[i]
  // The quietest tenth is the room; a voice stands well clear of it, and of what bleeds from the headphones.
  const quiet = [...peaks].filter((x) => x > 0).sort((a, b) => a - b), room = quiet.length ? quiet[Math.floor(quiet.length / 10)] : 0
  const bar = Math.max(0.004, top * 0.05, Math.min(top * 0.25, room * 3))
  let sung = 0, from = -1, to = 0, last = -1
  if (top > 0.006) {
    for (let i = 0; i < n; i++) {
      if (peaks[i] < bar) continue
      if (from < 0) from = i
      sung += last >= 0 && i - last < BREATH * PEAKS_PER_SEC ? i - last : 1
      last = i; to = i + 1
    }
  }
  if (from < 0) from = 0
  return {
    sung: Math.round((sung / PEAKS_PER_SEC) * 10) / 10, from: from / PEAKS_PER_SEC, to: to / PEAKS_PER_SEC, peak: top > 0 ? Math.round(200 * Math.log10(top)) / 10 : -120,
    wave: columns(peaks, 0, n, top), print: to > from ? columns(peaks, from, to, top) : [],
  }
}

export type Badge = 'empty' | 'start' | 'copy' | 'hot'
export const BADGES: Record<Badge, { name: string; means: string }> = {
  empty: { name: 'Empty', means: 'Nothing to hear in it' },
  start: { name: 'False start', means: 'Stops after a few words, while another take from the same place goes on' },
  copy: { name: 'Copy', means: 'The same recording as' },
  hot: { name: 'Clipped', means: 'Recorded too loud: its peaks are cut off' },
}
export interface TakeNote { badge: Badge; /** The take a copy repeats. */ of?: string }

/** A take's name without its number: "HK LD_03" and "HK LD_01-02" are the same part. */
export const partName = (name: string): string => name.replace(/\.(wav|aiff?|mp3|m4a|aac|flac|ogg)$/i, '').replace(/([ _.-]+\d+)+$/, '').replace(/[ _]+/g, ' ').trim().toLowerCase()

const same = (a: TakeFacts, b: TakeFacts): boolean => {
  if (!a.print.length || !b.print.length || Math.abs(a.to - a.from - (b.to - b.from)) > 0.03 || Math.abs(a.peak - b.peak) > 0.3) return false
  let d = 0
  for (let i = 0; i < WAVE; i++) d += Math.abs(a.print[i] - b.print[i])
  return d / WAVE < 1.5
}

/** What stands out about each take, next to the others. */
export function takeNotes(takes: readonly Take[], facts: Readonly<Record<string, TakeFacts>>): Map<string, TakeNote[]> {
  const out = new Map<string, TakeNote[]>(), parts = new Map<string, Take[]>(), seen: Take[] = []
  for (const t of takes) if (facts[t.id]) { const k = partName(t.name), g = parts.get(k); if (g) g.push(t); else parts.set(k, [t]) }
  // Goes at the same words: they begin together. Sessions name every punch-in the same, so the name alone doesn't say it.
  const goes = (t: Take): Take[] => (parts.get(partName(t.name)) ?? []).filter((o) => (t.position == null ? o.position == null : o.position != null && Math.abs(o.position - t.position) < 1.5))
  for (const t of takes) {
    const f = facts[t.id]
    if (!f) continue
    const notes: TakeNote[] = [], best = Math.max(...goes(t).map((o) => facts[o.id].sung))
    if (f.sung < 0.2) notes.push({ badge: 'empty' })
    else if (f.sung < 6 && f.sung < best * 0.25 && saysPart(t.name) !== 'adlib') notes.push({ badge: 'start' })
    const twin = f.sung >= 0.2 ? seen.find((o) => same(facts[o.id], f)) : undefined
    if (twin) notes.push({ badge: 'copy', of: twin.id }); else seen.push(t)
    if (f.peak > -0.05) notes.push({ badge: 'hot' })
    if (notes.length) out.set(t.id, notes)
  }
  return out
}

// ─── The list ────────────────────────────────────────────────────────────────

export type TakeSort = 'session' | 'name' | 'newest' | 'oldest' | 'long' | 'sung' | 'loud'
export type TakeGroup = 'none' | 'part' | 'day' | 'spot'
export const SORTS: { id: TakeSort; name: string }[] = [
  { id: 'session', name: 'As in the session' }, { id: 'name', name: 'Name' }, { id: 'newest', name: 'Newest first' }, { id: 'oldest', name: 'Oldest first' },
  { id: 'long', name: 'Longest first' }, { id: 'sung', name: 'Most sung first' }, { id: 'loud', name: 'Loudest first' },
]
export const GROUPS: { id: TakeGroup; name: string }[] = [{ id: 'none', name: 'One list' }, { id: 'part', name: 'By what it is' }, { id: 'day', name: 'By day recorded' }, { id: 'spot', name: 'By place in the song' }]

export interface TakeView {
  sort: TakeSort
  group: TakeGroup
  /** Only these; empty means all of them. */
  parts: Part[]
  /** Only takes that aren't on the timeline. */
  unused: boolean
  /** Leaves out false starts, empty takes and copies. */
  tidy: boolean
}
export const PLAIN_VIEW: TakeView = { sort: 'session', group: 'none', parts: [], unused: false, tidy: false }
export const filtersOf = (v: TakeView): number => (v.parts.length ? 1 : 0) + (v.unused ? 1 : 0) + (v.tidy ? 1 : 0)

/** A voice take that says nothing about itself counts as a lead. */
export const takePart = (t: Take): Part => saysPart(t.name) ?? 'lead'
const PART_ORDER: Part[] = ['lead', 'double', 'adlib', 'harmony', 'sound', 'beat', 'skip']
const PART_NAMES: Partial<Record<Part, string>> = { lead: 'Leads', double: 'Doubles', adlib: 'Ad-libs', harmony: 'Harmonies', sound: 'Instruments', beat: 'Beats' }
export const partPlural = (p: Part): string => PART_NAMES[p] ?? p

const dayName = (d: string): string => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** The takes that pass the view's filters, in its order, in its groups. */
export function arrangeTakes(takes: readonly Take[], v: TakeView, facts: Readonly<Record<string, TakeFacts>>, notes: ReadonlyMap<string, TakeNote[]>, placed: (id: string) => boolean): { title: string | null; takes: Take[] }[] {
  const list = takes.filter((t) => (!v.parts.length || v.parts.includes(takePart(t))) && !(v.unused && placed(t.id)) && !(v.tidy && notes.get(t.id)?.some((n) => n.badge !== 'hot')))
  const by: Record<TakeSort, ((a: Take, b: Take) => number) | null> = {
    session: null,
    name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }),
    // Takes without a date go last either way round.
    newest: (a, b) => (b.recordedAt ?? '').localeCompare(a.recordedAt ?? ''),
    oldest: (a, b) => (a.recordedAt ?? '9').localeCompare(b.recordedAt ?? '9'),
    long: (a, b) => (b.duration ?? 0) - (a.duration ?? 0),
    sung: (a, b) => (facts[b.id]?.sung ?? -1) - (facts[a.id]?.sung ?? -1),
    loud: (a, b) => (facts[b.id]?.peak ?? -999) - (facts[a.id]?.peak ?? -999),
  }
  const cmp = by[v.sort]
  if (cmp) list.sort(cmp)
  if (v.group === 'none') return list.length ? [{ title: null, takes: list }] : []
  const groups = new Map<string, Take[]>(), into = (k: string, t: Take): void => { const g = groups.get(k); if (g) g.push(t); else groups.set(k, [t]) }
  if (v.group === 'part') {
    for (const t of list) into(takePart(t), t)
    return PART_ORDER.filter((p) => groups.has(p)).map((p) => ({ title: partPlural(p), takes: groups.get(p)! }))
  }
  if (v.group === 'day') {
    for (const t of list) into(t.recordedAt?.slice(0, 10) ?? '', t)
    const days = [...groups.keys()].filter(Boolean).sort()
    if (v.sort === 'newest') days.reverse()
    return [...days.map((d) => ({ title: dayName(d), takes: groups.get(d)! })), ...(groups.has('') ? [{ title: 'No date', takes: groups.get('')! }] : [])]
  }
  // Takes that start within a second of each other are goes at the same part.
  const spots: { at: number; takes: Take[] }[] = []
  for (const t of [...list].filter((x) => x.position != null).sort((a, b) => a.position! - b.position!)) {
    const last = spots[spots.length - 1]
    if (last && t.position! - last.at <= 1) last.takes.push(t); else spots.push({ at: t.position!, takes: [t] })
  }
  const order = new Map(list.map((t, i) => [t.id, i])), loose = list.filter((t) => t.position == null)
  return [...spots.map((s) => ({ title: `From ${clock(s.at)}`, takes: s.takes.sort((a, b) => order.get(a.id)! - order.get(b.id)!) })), ...(loose.length ? [{ title: 'No place saved', takes: loose }] : [])]
}

// ─── Kept on this device ─────────────────────────────────────────────────────

const DB = 'session-maker-takes', STORE = 'facts'
let db: Promise<IDBDatabase> | null = null
const database = (): Promise<IDBDatabase> => (db ??= new Promise((resolve, reject) => {
  const ask = indexedDB.open(DB, 1)
  ask.onupgradeneeded = () => { ask.result.createObjectStore(STORE) }
  ask.onsuccess = () => resolve(ask.result)
  ask.onerror = () => { db = null; reject(ask.error) }
}))

/** What an earlier visit found, by take. */
export async function keptFacts(zipPath: string): Promise<Record<string, TakeFacts>> {
  try {
    const s = (await database()).transaction(STORE).objectStore(STORE)
    return await new Promise((resolve, reject) => { const r = s.get(zipPath); r.onsuccess = () => resolve((r.result as Record<string, TakeFacts>) ?? {}); r.onerror = () => reject(r.error) })
  } catch { return {} }
}
export async function keepFacts(zipPath: string, facts: Record<string, TakeFacts>): Promise<void> {
  try { (await database()).transaction(STORE, 'readwrite').objectStore(STORE).put(facts, zipPath) } catch { /* storage off: they're worked out again next time */ }
}
