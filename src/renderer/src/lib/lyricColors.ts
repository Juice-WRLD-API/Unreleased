// Colored words written into the lyrics themselves: `<yellow>R Kelly</yellow>`, or a hex color, `<#ff4fa3>word</>`.
// A tag closes with `</name>`, `</>` or the same tag again (`<yellow>R Kelly<yellow>`); one left open runs to the end
// of its line. Only the names below and hex colors are tags: any other `<…>` is lyrics, and enhanced LRC's word times
// (`<0:06.88>`) are never read as one. Tags work in plain and synced lyrics alike, and every view takes them out of
// the text it shows, searches or copies.

/** The color names a tag may use, as the lyrics draw them. */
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
  grey: '#9a9a9a',
}

const TAG_RE = /<(\/?)\s*(#[0-9a-f]{6}|#[0-9a-f]{3}|[a-z]+)?\s*>/gi

/** The color a tag's name stands for, or null when it isn't a color tag. */
function colorOfName(name: string | undefined): string | null {
  if (!name) return null
  if (name.startsWith('#')) return name.toLowerCase()
  return LYRIC_COLORS[name.toLowerCase()] ?? null
}

/** A stretch of a line's text drawn in a color: `from` up to, not including, `to`. */
export interface ColorSpan { from: number; to: number; color: string }

/**
 * The text with its color tags taken out, and the color of each character left (undefined where none). Read line by
 * line: a tag never carries over a line break.
 */
export function readColorTags(raw: string): { text: string; colors: (string | undefined)[] } {
  if (!raw.includes('<')) return { text: raw, colors: new Array(raw.length).fill(undefined) }
  let text = ''
  const colors: (string | undefined)[] = []
  // Open tags, innermost last, by the name they were opened with.
  let open: { name: string; color: string }[] = []
  let from = 0
  const keep = (piece: string): void => {
    for (const ch of piece) {
      if (ch === '\n') open = []
      text += ch
      // A surrogate pair is two code units of text: give both the color.
      for (let k = 0; k < ch.length; k++) colors.push(open.length ? open[open.length - 1].color : undefined)
    }
  }
  for (const m of raw.matchAll(TAG_RE)) {
    const closing = m[1] === '/'
    const name = m[2]?.toLowerCase()
    const color = colorOfName(name)
    // `</>` closes whatever is open; anything else must name a color.
    if (!color && !(closing && !name)) continue
    const at = m.index ?? 0
    keep(raw.slice(from, at))
    from = at + m[0].length
    if (closing) {
      if (!name) open.pop()
      else {
        const i = open.map((o) => o.name).lastIndexOf(name)
        if (i >= 0) open.splice(i, 1)
      }
    } else if (open.length && open[open.length - 1].name === name) open.pop() // the same tag again closes it
    else open.push({ name: name!, color: color! })
  }
  keep(raw.slice(from))
  return { text, colors }
}

/** The text with its color tags taken out: for anything that shows, searches, copies or exports lyrics as text. */
export function stripColorTags(raw: string): string {
  return raw.includes('<') ? readColorTags(raw).text : raw
}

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
