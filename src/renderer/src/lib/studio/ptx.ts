// Reads a Pro Tools session (.ptx, .ptf): its tracks, and which stretch of which
// recording sits where on each - the engineer's own arrangement, for Studio to
// open on. Read only, and only what Studio uses: nothing here knows the mix.
//
// The file is lightly scrambled (each byte XORed with a repeating pattern), then a
// tree of blocks: 'Z', a type (u16), a size (u32) and a content id (u16), followed
// by data with more blocks inside it. Strings are a u32 length and the bytes.
// Versions 5 to 9 and 10 onwards number the same content differently.

export interface PtxClip {
  /** The clip's name in the session, "HK LD_05-01". */
  name: string
  /** Index into PtxSession.files. */
  file: number
  /** Samples: where it sits on the timeline, where it starts in the recording, and how much of it plays. */
  start: number
  offset: number
  length: number
}

export interface PtxTrack {
  name: string
  /** 1 for mono, 2 for stereo. */
  channels: number
  clips: PtxClip[]
}

export interface PtxFile { name: string; length: number }

/** A memory location: "Verse", "Hook"... `at` in seconds. */
export interface PtxMarker { name: string; at: number }

export interface PtxSession {
  version: number
  sampleRate: number
  /** The session's tempo, or null when it was never set. A session with tempo changes gives its first. */
  bpm: number | null
  markers: PtxMarker[]
  files: PtxFile[]
  tracks: PtxTrack[]
}

interface Block { type: number; id: number; at: number; end: number; kids: Block[] }

const Z = 0x5a

/** Undoes the scrambling. The first 20 bytes are plain and say which pattern it is. */
function unscramble(src: Uint8Array): Uint8Array | null {
  const kind = src[0x12], key = src[0x13]
  // Older files move along the pattern every byte, newer ones every 4 KB.
  const old = kind === 0x01
  if (!old && kind !== 0x05) return null
  const mul = old ? 53 : 11
  let step = 0
  for (let i = 0; i < 256; i++) if (((i * mul) & 0xff) === key) { step = old ? i : 256 - i; break }
  const out = src.slice()
  for (let i = 0x14; i < out.length; i++) out[i] ^= ((old ? i : i >> 12) * step) & 0xff
  return out
}

class Reader {
  readonly v: DataView
  constructor(readonly b: Uint8Array, readonly big: boolean) { this.v = new DataView(b.buffer, b.byteOffset, b.byteLength) }
  u8(o: number): number { return o >= 0 && o < this.b.length ? this.b[o] : 0 }
  u16(o: number): number { return o >= 0 && o + 2 <= this.b.length ? this.v.getUint16(o, !this.big) : 0 }
  u32(o: number): number { return o >= 0 && o + 4 <= this.b.length ? this.v.getUint32(o, !this.big) : 0 }
  /** An unsigned number of `n` bytes, 0 to 8. */
  uint(o: number, n: number): number {
    let x = 0
    for (let i = 0; i < n; i++) x = x * 256 + this.u8(o + (this.big ? i : n - 1 - i))
    return x
  }
  /** The length of the string at `o`, or -1 when there can't be one there. */
  strLen(o: number): number { const n = this.u32(o); return n <= 4096 && o + 4 + n <= this.b.length ? n : -1 }
  str(o: number): string {
    const n = this.strLen(o)
    if (n <= 0) return ''
    const bytes = this.b.subarray(o + 4, o + 4 + n)
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return new TextDecoder('windows-1252').decode(bytes) }
  }
}

/** The block at `at`, with every block inside it; null when there's none there. */
function readBlock(r: Reader, at: number, limit: number, depth = 0): Block | null {
  if (r.u8(at) !== Z || at + 9 > limit || depth > 24) return null
  const type = r.u16(at + 1), size = r.u32(at + 3)
  const end = at + 7 + size
  // The type's high byte is always 0; a 'Z' in ordinary data almost never passes both.
  if (type & 0xff00 || end > limit || size < 2) return null
  const kids: Block[] = []
  for (let p = at + 9; p < end;) {
    const kid = r.b[p] === Z ? readBlock(r, p, end, depth + 1) : null
    if (kid) { kids.push(kid); p = kid.end } else p++
  }
  return { type, id: r.u16(at + 7), at: at + 7, end, kids }
}

function* walk(blocks: Block[]): Generator<Block> {
  for (const b of blocks) { yield b; yield* walk(b.kids) }
}

/** Three numbers packed one after another, each as wide as a header says: offset, length and start. */
function threePoint(r: Reader, o: number): { offset: number; length: number; start: number; end: number } {
  const w = r.big ? [r.u8(o + 4), r.u8(o + 3), r.u8(o + 2)] : [r.u8(o + 1), r.u8(o + 2), r.u8(o + 3)]
  const [a, b, c] = w.map((x) => x >> 4)
  const p = o + 5
  return { offset: r.uint(p, a), length: r.uint(p + a, b), start: r.uint(p + a + b, c), end: p + a + b + c }
}

function readVersion(r: Reader): number {
  const b = readBlock(r, 0x1f, Math.min(r.b.length, 0x1f + 4096))
  if (b?.id === 0x2067) return 2 + r.u32(b.at + 20)
  if (b?.id === 0x0003) return r.u32(b.at + 3 + r.strLen(b.at + 3) + 8)
  return r.u8(0x40) || r.u8(0x3d) || r.u8(0x3a) + 2
}

const AUDIO_TYPES = new Set(['WAVE', 'EVAW', 'AIFF', 'FFIA'])

function readFiles(r: Reader, blocks: Block[]): PtxFile[] {
  const out: PtxFile[] = []
  for (const list of walk(blocks)) {
    if (list.id !== 0x1004) continue
    const count = r.u32(list.at + 2)
    for (const names of list.kids) {
      if (names.id !== 0x103a) continue
      for (let p = names.at + 11; p < names.end && out.length < count;) {
        const n = r.strLen(p)
        if (n < 0) break
        const name = r.str(p)
        const kind = String.fromCharCode(r.u8(p + 4 + n), r.u8(p + 5 + n), r.u8(p + 6 + n), r.u8(p + 7 + n))
        p += n + 4 + 9
        // Folder names sit among the files, and only files carry a type or an extension.
        if (AUDIO_TYPES.has(kind) || (!r.u8(p - 9) && /\.(wav|aiff?)$/i.test(name))) out.push({ name, length: 0 })
      }
    }
    let i = 0
    for (const info of list.kids) {
      if (info.id !== 0x1003) continue
      for (const k of info.kids) if (k.id === 0x1001 && out[i]) out[i++].length = r.uint(k.at + 8, 8)
    }
    if (out.length) break
  }
  return out
}

interface Region { name: string; file: number; offset: number; length: number; start: number }

function readRegions(r: Reader, blocks: Block[]): Region[] {
  const out: Region[] = []
  for (const list of walk(blocks)) {
    if (list.id !== 0x100b && list.id !== 0x262a) continue
    for (const b of list.kids) {
      if (b.id !== 0x1008 && b.id !== 0x2629) continue
      const at = b.at + 11
      const n = r.strLen(at)
      if (n < 0) { out.push({ name: '', file: -1, offset: 0, length: 0, start: 0 }); continue }
      const t = threePoint(r, at + 4 + n)
      const first = b.kids[0]
      out.push({ name: r.str(at), file: first ? r.u32(first.end) : -1, offset: t.offset, length: t.length, start: t.start })
    }
  }
  return out
}

/** The audio tracks in order, one row for each channel: a stereo track holds two. */
function readTrackNames(r: Reader, blocks: Block[]): { name: string; channels: number[] }[] {
  const out: { name: string; channels: number[] }[] = []
  for (const list of walk(blocks)) {
    if (list.id !== 0x1015) continue
    for (const b of list.kids) {
      if (b.id !== 0x1014) continue
      const n = r.strLen(b.at + 2)
      if (n < 0) continue
      const at = b.at + 2 + n + 5
      const count = Math.min(r.u32(at), 16)
      out.push({ name: r.str(b.at + 2), channels: Array.from({ length: count }, (_, i) => r.u16(at + 4 + i * 2)) })
    }
    if (out.length) break
  }
  return out
}

interface Placed { row: number; region: number; start: number; name: string }

function readPlacements(r: Reader, blocks: Block[]): Placed[] {
  const out: Placed[] = []
  const place = (e: Block, row: number, name: string): void => { out.push({ row, region: r.u32(e.at + 4), start: r.u32(e.at + 9), name }) }
  const old = [...walk(blocks)].filter((b) => b.id === 0x1012)
  const now = [...walk(blocks)].filter((b) => b.id === 0x1054)
  let row = 0
  for (const list of now.length ? now : old) {
    for (const c of list.kids) {
      if (c.id !== 0x1011 && c.id !== 0x1052) continue
      const name = r.str(c.at + 2)
      for (const d of c.kids) {
        if (d.id === 0x100f) { for (const e of d.kids) if (e.id === 0x100e) place(e, row, name) }
        // Newer files place fades as clips of their own; those aren't recordings. Where the mark is depends on the version.
        else if (d.id === 0x1050 && (d.end - d.at < 46 ? r.u8(d.end - 1) === 0 : r.u8(d.at + 46) !== 1)) {
          for (const e of d.kids) if (e.id === 0x104f) place(e, row, name)
        }
      }
      row++
    }
  }
  return out
}

/** Musical positions count up from here, 960,000 to a beat. */
const TICK_ZERO = 1e12
const TICKS_PER_BEAT = 960_000

interface TempoEvent { beat: number; bpm: number }

function readTempo(r: Reader, blocks: Block[]): TempoEvent[] {
  const out: TempoEvent[] = []
  for (const b of walk(blocks)) {
    if (b.id !== 0x2028) continue
    for (let p = b.at; p + 40 <= b.end; p++) {
      if (r.b[p] !== 0x54 || r.b[p + 1] !== 0x4d || r.b[p + 2] !== 0x53) continue
      const beat = (r.uint(p + 19, 8) - TICK_ZERO) / TICKS_PER_BEAT
      const bpm = r.v.getFloat64(p + 29, !r.big)
      if (bpm >= 20 && bpm <= 400 && beat >= 0) out.push({ beat, bpm })
    }
    if (out.length) break
  }
  return out.sort((a, b) => a.beat - b.beat)
}

function beatToSeconds(tempo: TempoEvent[], beat: number): number {
  let sec = 0, at = 0, bpm = tempo[0]?.bpm ?? 120
  for (const t of tempo) {
    if (t.beat >= beat) break
    sec += (t.beat - at) * 60 / bpm
    at = t.beat
    bpm = t.bpm
  }
  return sec + (beat - at) * 60 / bpm
}

function readMarkers(r: Reader, blocks: Block[], tempo: TempoEvent[]): PtxMarker[] {
  const byNumber = new Map<number, PtxMarker>()
  for (const b of walk(blocks)) {
    if (b.id !== 0x2077) continue
    const n = r.strLen(b.at + 8)
    if (n < 0) continue
    // The top byte of the position is a flag.
    const beat = (r.uint(b.at + 12 + n, 6) - TICK_ZERO) / TICKS_PER_BEAT
    if (beat >= 0 && beat < 1e5) byNumber.set(r.u16(b.at + 2), { name: r.str(b.at + 8).trim(), at: beatToSeconds(tempo, beat) })
  }
  return [...byNumber.values()].sort((a, b) => a.at - b.at)
}

/** Parses a session, or null when it isn't one this can read. */
export function parsePtx(src: Uint8Array): PtxSession | null {
  if (src.length < 0x40 || src[0] !== 0x03) return null
  const plain = unscramble(src)
  if (!plain) return null
  const r = new Reader(plain, plain[0x11] !== 0)
  const blocks: Block[] = []
  for (let p = 0x14; p < plain.length;) {
    const b = plain[p] === Z ? readBlock(r, p, plain.length) : null
    if (b) { blocks.push(b); p = b.end } else p++
  }
  let sampleRate = 0
  for (const b of walk(blocks)) if (b.id === 0x1028) { sampleRate = r.u32(b.at + 4); break }
  if (sampleRate < 8000 || sampleRate > 384000) return null
  const files = readFiles(r, blocks)
  const regions = readRegions(r, blocks)
  const names = readTrackNames(r, blocks)
  const placed = readPlacements(r, blocks)
  // Rows run over the channels: row n is whichever track owns channel n.
  const ofRow = new Map<number, { track: number; lead: boolean }>()
  let row = 0
  names.forEach((t, track) => { for (let i = 0; i < Math.max(1, t.channels.length); i++) ofRow.set(row++, { track, lead: i === 0 }) })
  const tracks: PtxTrack[] = names.map((t) => ({ name: t.name, channels: Math.max(1, t.channels.length), clips: [] }))
  for (const p of placed) {
    const at = ofRow.get(p.row)
    const region = regions[p.region]
    // A stereo clip is there once for each side; the left one stands for both.
    if (!at?.lead || !region || region.length <= 0 || region.file < 0 || region.file >= files.length) continue
    tracks[at.track].clips.push({ name: region.name, file: region.file, start: p.start, offset: region.offset, length: region.length })
  }
  for (const t of tracks) t.clips.sort((a, b) => a.start - b.start)
  const tempo = readTempo(r, blocks)
  return { version: readVersion(r), sampleRate, bpm: tempo[0]?.bpm ?? null, markers: readMarkers(r, blocks, tempo), files, tracks }
}
