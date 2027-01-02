// Finds where a line runs through a list - "Percs, Xans, lean" - for the fisheye lyric style (wordblock.ts), which
// builds it up item by item. The commas tell the items apart, but they part half of any sentence too, so an item has to
// be the name of something: three words at most, none of them one that only holds a sentence together, or a shout.

const LOOSE = new Set(("i i'm im i'll i'd i've you you're u ur your you'll we we're they they're he he's she she's it it's its me him her us them "
  + "this that these those that's there there's here who what what's when where which how why if not don't dont can't cant won't ain't aint "
  + "didn't doesn't isn't wasn't couldn't wouldn't could've would've should've never ever just still even though 'cause cause cuz because since "
  + "until till too also only really very is are was were be been am do does did done has have had got get gotta gonna wanna tryna finna will "
  + "would could should can may might must let let's said say says know think see look tell told came come comin' go goin' going gone keep need "
  + "want love hate feel feelin' make made take took put gave give call called stop leave up down out off back over again away all my mine our to "
  + "of for with from by at as in on into about than but so then now like well please yeah yea yah ya uh huh uh-huh mm mm-mm hmm hm mhm oh ooh ohh "
  + "ah woah whoa ayy ay aye hey no nah na la da okay ok yup yuh ha haha skrt skrrt brr brrt woo bih baby babe bro bruh boy girl dude yo man damn "
  + "dammit goddamn shit fuck bitch bitches nigga niggas hoe hoes lil' god lord sir wait go sorry bye goodbye hello hi alright right sad mad bad "
  + "good better best high low boom bang pow bow baow grrah bah beep pew phew gas eh").split(' '))
const MOST_WORDS = 3
const LEAST_ITEMS = 3

const bare = (word: string): string => word.toLowerCase().replace(/’/g, "'").replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, '')
const names = (words: string[]): boolean => words.every((w) => !LOOSE.has(w))

/** A word said over and over in a line, by where the first of them is and the word after the last: three times or more, or
 *  twice with a comma between ("wasted, wasted" - not "that that"). A 999 spelled out isn't one. */
export function oversIn(words: readonly string[]): { from: number; to: number }[] {
  const plain = words.map((word) => word.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')), found: { from: number; to: number }[] = []
  for (let from = 0, to = 1; from < words.length; from = to, to = from + 1) {
    while (to < words.length && plain[to] === plain[from]) to++
    if (plain[from] && !/^(?:9+|nines?)$/.test(plain[from]) && (to - from > 2 || to - from === 2 && /[,!?.…—–][”"’')\]]*$/.test(words[from]))) found.push({ from, to })
  }
  return found
}

/** A list in a line: where it begins and ends (the word after its last), and where each of its items begins. */
export interface ListRun { from: number; to: number; items: number[] }

/** The lists a line runs through. The words leading up to one ("I got Percs, Xans, lean") aren't of it, only the last. */
export function listsIn(words: readonly string[]): ListRun[] {
  const parts: { from: number; to: number }[] = []
  let from = 0
  words.forEach((word, i) => { if (i === words.length - 1 || /,["”’)]*$/.test(word)) { parts.push({ from, to: i + 1 }); from = i + 1 } })
  const found: ListRun[] = []
  let run: { from: number; to: number }[] = [], said = new Set<string>()
  const close = (): void => {
    if (run.length >= LEAST_ITEMS) found.push({ from: run[0].from, to: run[run.length - 1].to, items: run.map((item) => item.from) })
    run = []
    said = new Set()
  }
  parts.forEach((part, i) => {
    const all = words.slice(part.from, part.to).map(bare).filter(Boolean)
    const own = /^(?:and|or)$/.test(all[0] ?? '') ? all.slice(1) : all
    const last = own[own.length - 1], whole = own.join(' ')
    const named = own.length > 0 && own.length <= MOST_WORDS && names(own) && !said.has(whole) && !said.has(last)
    if (!named) close()
    if (named) run.push(part)
    // Not an item, but what leads up to the first one.
    else if (last && i < parts.length - 1 && names([last])) run.push({ from: part.to - 1, to: part.to })
    if (last) said.add(named ? whole : last)
  })
  close()
  return found
}

/** Phrases one after another built the same way, "money, I'ma make, hearts, I'ma break": from which of those given up to which, and for
 *  each of them which of its words are the ones that stay the same, and how many only lead up to it ("and"). */
export interface PatternRun { from: number; to: number; frames: boolean[][]; leads: number[] }

const LEAST_ALIKE = 3
const LONGEST = 7
/** What may lead up to a phrase and isn't of it. */
const LEADS = new Set("and but so or then yeah yeah' uh huh ayy ay ah oh well 'cause cause cuz because now nah no'".split(' '))
/** A sound and no word: "woah-woah", "uh-huh". */
const isSound = (word: string): boolean => word === '-' || word.split('-').every((part) => /^(?:o+h+|a+h+|u+h+|huh|wo+a*h*|whoa+|yeah+|yuh|ay+e*|hey|la+|na+|da+|m+h*m*|hmm+|wait|way)$/.test(part))
/** Words so common that having just them in the same place says nothing. */
const WEAK = new Set(("a an the i i'm im i'll i've i'd you you're your he he's she she's it it's we we're they they're me my him her his us them that this is was are be been "
  + 'to of in on at for with from up out down off and but or so if as do did don\'t got get have had just like all not then when').split(' '))

const leadOf = (words: readonly string[]): number => { let n = 0; while (n < words.length - 2 && LEADS.has(words[n])) n++; return n }

/** The words a run of phrases has in common, by where they stand in each; null if it isn't one way of saying different things. */
function framesOf(phrases: readonly (readonly string[])[]): boolean[][] | null {
  const leads = phrases.map(leadOf)
  const own = phrases.map((words, i) => words.slice(leads[i])), sizes = own.map((words) => words.length), least = Math.min(...sizes), most = Math.max(...sizes)
  if (least < 2 || most > LONGEST || most - least > 2) return null
  const alike = (at: (words: readonly string[]) => string | undefined): boolean => own.every((words) => !!at(words) && at(words) === at(own[0]))
  let same: (n: number, size: number) => boolean
  if (least === most) {
    const held = own[0].map((_, n) => alike((words) => words[n]))
    same = (n) => held[n]
  } else {
    let head = 0, foot = 0
    while (head < least - 1 && alike((words) => words[head])) head++
    while (foot < least - 1 - head && alike((words) => words[words.length - 1 - foot])) foot++
    same = (n, size) => n < head || n >= size - foot
  }
  const frame = own[0].filter((_, n) => same(n, sizes[0])), others = own.map((words) => words.filter((word, n) => !same(n, words.length) && !isSound(word)).join(' '))
  if (frame.every(isSound) || others.some((other) => !other) || new Set(others).size < others.length) return null
  if (frame.length * 2 < most && (frame.length * 3 < most || frame.every((word) => WEAK.has(word)))) return null
  return own.map((words, i) => [...Array<boolean>(leads[i]).fill(false), ...words.map((_, n) => same(n, words.length))])
}

/** The runs of phrases built the same way among `phrases`, three at least. Where `parted` says so, one doesn't go on from the one before. */
export function patternsIn(phrases: readonly (readonly string[])[], parted: (at: number) => boolean = () => false): PatternRun[] {
  // However he drops his g's and his apostrophes.
  const plain = phrases.map((words) => words.map(bare).map((word) => (word.length > 4 ? word.replace(/in[g']$/, 'in') : word).replace(/'+$/, '') || '-')), found: PatternRun[] = []
  for (let from = 0; from + LEAST_ALIKE <= plain.length;) {
    let to = from + 1, frames: boolean[][] | null = null
    while (to < plain.length && !parted(to)) {
      const more = framesOf(plain.slice(from, to + 1))
      if (!more) break
      frames = more
      to++
    }
    if (frames && to - from >= LEAST_ALIKE) { found.push({ from, to, frames, leads: plain.slice(from, to).map(leadOf) }); from = to } else from++
  }
  return found
}
