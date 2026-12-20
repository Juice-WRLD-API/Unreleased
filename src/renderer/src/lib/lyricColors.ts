// Colored words in the lyrics. They come from lyric notes (docs/32-lyric-annotations.md): a note can color stretches
// of the lines it covers, kept beside the lyrics on the server, never written into them. lib/annotationAnchors.ts
// places a song's note colors on the lines a view shows (noteColorSpans); this module draws them.

/** The colors the note dialog offers, as the lyrics draw them. Notes may use any hex color. */
export const LYRIC_COLORS: Record<string, string> = {
  yellow: '#fcba03',
  gold: '#e8b730',
  orange: '#ff8a1f',
  red: '#ff3b3b',
  pink: '#ff5fb0',
  purple: '#a970ff',
  blue: '#3d8bff',
  cyan: '#2fd6e8',
  green: '#3ddc6b',
  white: '#ffffff',
  gray: '#9a9a9a',
}

/** A color the terminal or a form was given by name or hex, as a hex color; null when it's neither. */
export function lyricColorOf(name: string): string | null {
  const v = name.trim().toLowerCase()
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/.test(v)) return v
  return LYRIC_COLORS[v === 'grey' ? 'gray' : v] ?? null
}

/** Color words the note dialog doesn't offer, each light enough to read over a dark picture. Black is left out: it
 *  couldn't be seen there. */
const MORE_COLOR_WORDS: Record<string, string> = {
  grey: LYRIC_COLORS.gray,
  golden: LYRIC_COLORS.gold,
  silver: '#c9ced6',
  brown: '#b5743f',
  violet: '#9a6bff',
  lavender: '#c9b0ff',
  magenta: '#ff4fd8',
  crimson: '#f0304f',
  scarlet: '#ff4a2e',
  maroon: '#c23a52',
  turquoise: '#36dcc8',
  teal: '#23b8b0',
}
const COLOR_WORDS = new Map([...Object.entries(LYRIC_COLORS), ...Object.entries(MORE_COLOR_WORDS)])

/** The color a sung word names, "Purple," or "red's" say, as a hex color; undefined when it names none. */
export function colorNamedBy(word: string): string | undefined {
  return COLOR_WORDS.get(word.toLowerCase().replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').replace(/['’]s$/, ''))
}

/** A stretch of a line's text drawn in a color: `from` up to, not including, `to`. */
export interface ColorSpan { from: number; to: number; color: string }

/** Per-character colors as spans. */
export function colorSpans(colors: readonly (string | undefined)[]): ColorSpan[] {
  const spans: ColorSpan[] = []
  for (let i = 0; i < colors.length; i++) {
    const c = colors[i]
    if (!c) continue
    const last = spans[spans.length - 1]
    if (last && last.color === c && last.to === i) last.to = i + 1
    else spans.push({ from: i, to: i + 1, color: c })
  }
  return spans
}

/** The color of a word, from the colors of its characters: that of its first letter or digit, else its first. */
export function colorOfWord(word: string, colors: readonly (string | undefined)[], at = 0): string | undefined {
  const letter = /[\p{L}\p{N}]/u.exec(word)?.index ?? 0
  return colors[at + letter]
}

/** The colors of each character of `text` (`length` of them), from spans. */
export function colorsFromSpans(spans: readonly ColorSpan[] | undefined, length: number): (string | undefined)[] {
  const colors = new Array<string | undefined>(length).fill(undefined)
  for (const s of spans ?? []) colors.fill(s.color, s.from, Math.min(s.to, length))
  return colors
}

/** Each word of a line (split on spaces) with its color, from the line's spans. */
export function wordColors(text: string, spans: readonly ColorSpan[] | undefined): { text: string; color?: string }[] {
  const colors = spans?.length ? colorsFromSpans(spans, text.length) : null
  return [...text.matchAll(/\S+/g)].map((m) => {
    const color = colors ? colorOfWord(m[0], colors, m.index ?? 0) : undefined
    return color ? { text: m[0], color } : { text: m[0] }
  })
}

/** A timed line with its color stretches set to `spans`, and each of its words (whose text, joined with spaces, is
 *  the line's) in its color. The same line back when there's nothing to change. */
export function paintLine<L extends { text: string; colors?: ColorSpan[]; words?: W[] }, W extends { text: string; color?: string }>(
  line: L, spans: readonly ColorSpan[] | undefined,
): L {
  if (!spans?.length && !line.colors?.length) return line
  const colors = spans?.length ? colorsFromSpans(spans, line.text.length) : null
  let at = 0
  const words = line.words?.map((w) => {
    const found = line.text.indexOf(w.text, at)
    const here = found >= 0 ? found : at
    at = here + w.text.length
    const color = colors ? colorOfWord(w.text, colors, here) : undefined
    if (color === w.color) return w
    const { color: _old, ...rest } = w
    return (color ? { ...rest, color } : rest) as W
  })
  const { colors: _was, ...rest } = line
  return { ...rest, ...(spans?.length ? { colors: [...spans] } : {}), ...(words ? { words } : {}) } as L
}
