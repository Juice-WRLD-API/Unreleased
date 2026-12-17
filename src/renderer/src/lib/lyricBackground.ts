// Background vocals in word-synced lyrics: an adlib or second voice sung over
// a line instead of after it. In the LRC it is a line of its own, wholly in
// brackets, timed where it comes in:
//
//   [0:06.88] <0:06.88>I'm <0:07.20>still <0:07.60>here<0:09.40>
//   [0:07.90] <0:07.90>(still <0:08.30>here)<0:08.90>
//
// It belongs to the line above when that line is word-timed and still being
// sung as it starts. The players then keep the line above lit and show this
// one under it, lighting its own words, instead of letting it take over.
// Other players just see an ordinary line. Line-timed lyrics never attach
// anything: they don't say when a line ends, and the catalogue has a thousand
// bracketed lines that are sung on their own.
//
// No imports, so the sync tool's model (and its tests) can use it as it is.

/** A line wholly in brackets: "(still here)", "(yeah) (yeah)". */
export function isBackgroundText(text: string): boolean {
  const t = text.trim()
  if (!t.startsWith('(') || !t.endsWith(')')) return false
  return t.replace(/\([^)\r\n]*\)/g, '').trim() === ''
}

/**
 * Which words of a line sit inside brackets: "I'm still here (yeah)" ->
 * [false, false, false, true]. The players' rule (wordRuns): balanced pairs
 * on the joined words, a word counting by its first character, so a stray
 * "(" stays a lyric. A line wholly in brackets is all true.
 */
export function bracketedWords(words: readonly string[]): boolean[] {
  const text = words.join(' ')
  const inside = new Array<boolean>(text.length).fill(false)
  for (const m of text.matchAll(/\([^)\r\n]*\)/g)) inside.fill(true, m.index ?? 0, (m.index ?? 0) + m[0].length)
  let at = 0
  return words.map((w) => {
    const r = inside[at] ?? false
    at += w.length + 1
    return r
  })
}

/** Seconds a word takes when nothing says when it ends. */
export const WORD_PACE = 0.45
/** Longest a last word can be held, in seconds. The catalogue's longest real one is about 9; a closing stamp
 *  further out than this is a mistake, and is ignored. */
export const MAX_LAST_WORD = 12
/** Extra time a line counts as still sung after its words, for a held note. */
const HOLD = 0.75

/**
 * Until when a word-timed line counts as sung, for deciding whether a
 * bracketed line starting after it is sung over it: its closing stamp, or else
 * its last timed word plus an easy pace for that word and any after it, plus
 * a held note. The last word is the last one sung, not the last one written:
 * an adlib at the end of a line can come in over the words before it. A closing
 * stamp from before that word is that adlib's, and says nothing about the line.
 */
export function leadLineEnd(lastWordStart: number, wordsFromLast: number, closing: number | null): number {
  return closing !== null && closing >= lastWordStart ? closing : lastWordStart + WORD_PACE * Math.max(wordsFromLast, 1) + HOLD
}

/** Two starts closer than this are the same moment, not an overlap. */
const SAME_TIME = 0.05

/**
 * When a word-timed line ends, if it is still sung as the next one starts;
 * null when it isn't. Its closing stamp says so, or, without one (a line
 * tapped by hand has none), a word of it that starts after the next line
 * does: that word and any after it then last an easy pace.
 */
export function sungPastNext(lastWordStart: number, wordsFromLast: number, closing: number | null, nextStart: number): number | null {
  if (closing !== null && closing >= lastWordStart && closing - lastWordStart <= MAX_LAST_WORD) return closing > nextStart ? closing : null
  return lastWordStart > nextStart + SAME_TIME ? lastWordStart + WORD_PACE * Math.max(wordsFromLast, 1) : null
}
