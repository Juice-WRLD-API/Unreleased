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

/** Seconds a word takes when nothing says when it ends. */
export const WORD_PACE = 0.45
/** Extra time a line counts as still sung after its words, for a held note. */
const HOLD = 0.75

/**
 * Until when a word-timed line counts as sung, for deciding whether a
 * bracketed line starting after it is sung over it: its closing stamp, or else
 * its last timed word plus an easy pace for that word and any after it, plus
 * a held note.
 */
export function leadLineEnd(lastWordStart: number, wordsFromLast: number, closing: number | null): number {
  return closing ?? lastWordStart + WORD_PACE * Math.max(wordsFromLast, 1) + HOLD
}
