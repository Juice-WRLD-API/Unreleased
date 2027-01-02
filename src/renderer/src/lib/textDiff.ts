// Word-level diff for review screens (Lore suggestions). Plain LCS over
// words and the spaces between them; a pair too big for that falls back to
// "all removed, all added" rather than freezing the page.

export interface DiffPart {
  kind: 'same' | 'add' | 'remove'
  text: string
}

const MAX_CELLS = 4_000_000

function joinRuns(parts: DiffPart[]): DiffPart[] {
  const out: DiffPart[] = []
  for (const p of parts) {
    if (!p.text) continue
    const last = out[out.length - 1]
    if (last && last.kind === p.kind) last.text += p.text
    else out.push({ ...p })
  }
  return out
}

// Punctuation round a word is a piece of its own: "Mira" to "Mira, DT" adds
// ", DT" and leaves "Mira" alone.
const words = (s: string): string[] => s.split(/(\s+|[,;:.!?()[\]"“”])/).filter(Boolean)

export function diffWords(before: string, after: string): DiffPart[] {
  if (before === after) return [{ kind: 'same', text: before }]
  const a = words(before)
  const b = words(after)
  // Trim the shared lead and end first: most edits touch a few words.
  let lead = 0
  while (lead < a.length && lead < b.length && a[lead] === b[lead]) lead++
  let endA = a.length
  let endB = b.length
  while (endA > lead && endB > lead && a[endA - 1] === b[endB - 1]) { endA--; endB-- }
  const head: DiffPart = { kind: 'same', text: a.slice(0, lead).join('') }
  const tail: DiffPart = { kind: 'same', text: a.slice(endA).join('') }
  const x = a.slice(lead, endA)
  const y = b.slice(lead, endB)
  if (x.length * y.length > MAX_CELLS) {
    return joinRuns([head, { kind: 'remove', text: x.join('') }, { kind: 'add', text: y.join('') }, tail])
  }
  const w = y.length + 1
  const table = new Uint32Array((x.length + 1) * w)
  for (let i = x.length - 1; i >= 0; i--) {
    for (let j = y.length - 1; j >= 0; j--) {
      table[i * w + j] = x[i] === y[j] ? table[(i + 1) * w + j + 1] + 1 : Math.max(table[(i + 1) * w + j], table[i * w + j + 1])
    }
  }
  const mid: DiffPart[] = []
  let i = 0
  let j = 0
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) { mid.push({ kind: 'same', text: x[i] }); i++; j++ }
    else if (table[(i + 1) * w + j] >= table[i * w + j + 1]) { mid.push({ kind: 'remove', text: x[i] }); i++ }
    else { mid.push({ kind: 'add', text: y[j] }); j++ }
  }
  while (i < x.length) mid.push({ kind: 'remove', text: x[i++] })
  while (j < y.length) mid.push({ kind: 'add', text: y[j++] })
  return joinRuns([head, ...mid, tail])
}
