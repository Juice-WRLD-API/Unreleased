// Reads what a song was made from out of its free-text tracker fields, for
// the Tracker's beat:/loop:/midi:/kit:/pack:/og: filters, the Beats strip and
// the song page's links (docs/41-search.md).
//
// `instrumentals` holds labelled lines such as
//   Instrumental: NM - Cite 150BPM
//   MIDI: Fleet
//   Loop Kit: Nick Mira - Bolt
// but labels are often glued onto the previous value with no newline
// ("…prod by CbmixLoop: …", "…161BPM Loop: NM - Pale"), carry a number
// ("Instrumental (2): …"), or are missing (a bare beat name). `file_names`
// holds "Session Title: x.ptx", "File Name (1): …" and bare names.
// Pure: no imports, so the CLI can compile it.

export interface BeatCredits {
  /** Beat names: `Instrumental`, `Instrumental Stems`, `Open Verse File` and unlabelled lines. */
  instrumental: string[]
  midi: string[]
  /** `Loop` and `Loop Stems`. */
  loop: string[]
  loopStems: string[]
  loopKit: string[]
  beatPack: string[]
}

type Slot = 'instrumental' | 'instrumentalStems' | 'openVerse' | 'midi' | 'loop' | 'loopStems' | 'loopKit' | 'beatPack'

// Longest label first, so "Loop Kit" wins over "Loop".
const INSTRUMENTAL_LABELS: [string, Slot][] = [
  ['instrumental stems', 'instrumentalStems'],
  ['open verse file', 'openVerse'],
  ['instrumental', 'instrumental'],
  ['loop stems', 'loopStems'],
  ['loop kit', 'loopKit'],
  ['beat pack', 'beatPack'],
  ['midi', 'midi'],
  ['loop', 'loop'],
]
const INSTRUMENTAL_LABEL_RE = /(instrumental stems|open verse file|instrumental|loop stems|loop kit|beat pack|midi|loop)[ \t]*(?:\([^)\n]{0,12}\))?[ \t]*:/gi
const SLOT_OF = new Map(INSTRUMENTAL_LABELS)

const EMPTY = new Set(['', 'n/a', 'na', 'none', 'unknown', '?', '-'])

function cleanValue(v: string): string {
  const t = v.replace(/\s+/g, ' ').trim()
  // Only a value quoted end to end loses its quotes; a quoted title at the
  // start of a longer value keeps them.
  const q = /^["“”]([^"“”]*)["“”]$/.exec(t)
  return q ? q[1].trim() : t
}

function pushUnique(list: string[], value: string): void {
  const v = cleanValue(value)
  if (EMPTY.has(v.toLowerCase())) return
  const low = v.toLowerCase()
  if (!list.some((x) => x.toLowerCase() === low)) list.push(v)
}

function emptyCredits(): BeatCredits {
  return { instrumental: [], midi: [], loop: [], loopStems: [], loopKit: [], beatPack: [] }
}

/** Splits `instrumentals` (plus `instrumental_names`, read the same way) into
 *  its labelled parts. Every list keeps the text as written, deduplicated. */
export function parseBeatCredits(instrumentals: string | null | undefined, instrumentalNames?: string | null): BeatCredits {
  const out = emptyCredits()
  for (const text of [instrumentals, instrumentalNames]) {
    if (!text || EMPTY.has(text.trim().toLowerCase())) continue
    const marks: { at: number; end: number; slot: Slot }[] = []
    INSTRUMENTAL_LABEL_RE.lastIndex = 0
    for (let m = INSTRUMENTAL_LABEL_RE.exec(text); m; m = INSTRUMENTAL_LABEL_RE.exec(text)) {
      marks.push({ at: m.index, end: m.index + m[0].length, slot: SLOT_OF.get(m[1].toLowerCase()) as Slot })
    }
    const addChunk = (slot: Slot, chunk: string): void => {
      for (const line of chunk.split(/\r?\n/)) {
        switch (slot) {
          case 'instrumental': case 'instrumentalStems': case 'openVerse': pushUnique(out.instrumental, line); break
          case 'loopStems': pushUnique(out.loopStems, line); pushUnique(out.loop, line); break
          default: pushUnique(out[slot], line)
        }
      }
    }
    // Text before the first label (or with no label at all) is the beat's name.
    addChunk('instrumental', text.slice(0, marks.length ? marks[0].at : text.length))
    marks.forEach((mk, i) => addChunk(mk.slot, text.slice(mk.end, i + 1 < marks.length ? marks[i + 1].at : text.length)))
  }
  return out
}

export interface FileNameEntry {
  /** "File Name", "Session Title", "Folder Title"…, or '' for a bare name. */
  label: string
  /** What the label's parentheses held ("1", "Explicit"), or ''. */
  qualifier: string
  value: string
}

const FILE_LABELS: Record<string, string> = {
  'file name': 'File Name', 'file names': 'File Name', 'filename': 'File Name',
  'session title': 'Session Title', 'session titles': 'Session Title', 'session': 'Session Title',
  'folder title': 'Folder Title', 'folder name': 'Folder Title', 'folder': 'Folder Title',
  'clean file': 'Clean File', 'explicit file': 'Explicit File', 'clean': 'Clean File', 'explicit': 'Explicit File',
  'trackouts': 'Trackouts', 'stems': 'Stems', 'open verse file': 'Open Verse File',
}
const FILE_LINE_RE = /^\s*([A-Za-z][A-Za-z ]{1,24}?)\s*(?:\(([^)]{1,20})\))?\s*:\s*(.*)$/

/** One entry per line of `file_names`; a line whose "label" isn't a known
 *  one (a file name with a colon in it) stays whole and unlabelled. */
export function parseFileNames(text: string | null | undefined): FileNameEntry[] {
  if (!text || EMPTY.has(text.trim().toLowerCase())) return []
  const out: FileNameEntry[] = []
  for (const line of text.split(/\r?\n/)) {
    const m = FILE_LINE_RE.exec(line)
    const label = m ? FILE_LABELS[m[1].trim().toLowerCase().replace(/\s+/g, ' ')] : undefined
    const value = cleanValue(label && m ? m[3] : line)
    if (EMPTY.has(value.toLowerCase())) continue
    out.push({ label: label ?? '', qualifier: label && m ? (m[2] ?? '').trim() : '', value })
  }
  return out
}

// ─── Tempo ───────────────────────────────────────────────────────────────────

const BPM_RE = /(\d{2,3}(?:\.\d+)?)\s*bpm\b|\bbpm\s*(\d{2,3}(?:\.\d+)?)/i

/** The tempo written in a beat's name ("Cite 150BPM", "BPM137", "97 BPM"), or null. */
export function bpmInText(text: string): number | null {
  const m = BPM_RE.exec(text)
  if (!m) return null
  const n = Number(m[1] ?? m[2])
  return n >= 40 && n <= 260 ? n : null
}

/** A song's tempo: its own `bpm` field, else the one in its beat's name. */
export function songTempo(bpm: string | number | null | undefined, credits: BeatCredits): number | null {
  const own = typeof bpm === 'number' ? bpm : bpm ? parseFloat(bpm) : NaN
  if (Number.isFinite(own) && own > 0) return own
  for (const name of credits.instrumental) {
    const n = bpmInText(name)
    if (n != null) return n
  }
  return null
}

export interface NumberRange { min: number; max: number }

/** `140-160`, `>150`, `>=150`, `<100`, `150` (±0.5) or `150+`. Null when it isn't one. */
export function parseNumberRange(value: string): NumberRange | null {
  const v = value.replace(/\s+/g, '')
  let m = /^(\d+(?:\.\d+)?)(?:-|–|\.\.)(\d+(?:\.\d+)?)$/.exec(v)
  if (m) { const a = Number(m[1]), b = Number(m[2]); return { min: Math.min(a, b), max: Math.max(a, b) } }
  m = /^(>=?|<=?)(\d+(?:\.\d+)?)$/.exec(v)
  if (m) {
    const n = Number(m[2])
    if (m[1] === '>') return { min: n + 1e-9, max: Infinity }
    if (m[1] === '>=') return { min: n, max: Infinity }
    if (m[1] === '<') return { min: -Infinity, max: n - 1e-9 }
    return { min: -Infinity, max: n }
  }
  m = /^(\d+(?:\.\d+)?)\+$/.exec(v)
  if (m) return { min: Number(m[1]), max: Infinity }
  m = /^(\d+(?:\.\d+)?)$/.exec(v)
  if (m) { const n = Number(m[1]); return { min: n - 0.5, max: n + 0.5 } }
  return null
}

// ─── Musical key ─────────────────────────────────────────────────────────────

/** 'minor' / 'major' from a key such as "A minor", "Am", "F# Major", "C#m", or null. */
export function keyMode(key: string | null | undefined): 'minor' | 'major' | null {
  const k = (key ?? '').trim()
  if (!k) return null
  if (/\bmin(or)?\b/i.test(k) || /^[A-G][#b♯♭]?m$/.test(k)) return 'minor'
  if (/\bmaj(or)?\b/i.test(k) || /^[A-G][#b♯♭]?$/.test(k)) return 'major'
  return null
}

// ─── Beat names, grouped ─────────────────────────────────────────────────────

/** A beat's name without the tempo, for showing and grouping: "NM - Cite 150BPM" → "NM - Cite". */
export function beatDisplayName(name: string): string {
  return name
    .replace(/[\s_-]*\d{2,3}(?:\.\d+)?\s*bpm\b/gi, '')
    .replace(/[\s_-]*\bbpm\s*\d{2,3}(?:\.\d+)?/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s_\-.,:;]+$/, '')
    .trim() || name.trim()
}

/** The grouping key: lowercase letters and digits, single spaces. */
export function beatKey(name: string): string {
  return beatDisplayName(name).toLowerCase().replace(/['’‘]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
}
