// Words that act out what they say, in the fisheye lyric style (wordblock.ts): a word that names a color pours in as
// that color's liquid and sloshes, lean is purple liquid, fire burns, ice frosts over and glints, rain and tears drip,
// "high" floats up, "fall" drops, "spin" rolls over, "shake" shivers, a ghost fades, a heart beats and smoke drifts off.
import { colorNamedBy, LYRIC_COLORS } from '../../lib/lyricColors'

export type Act = 'liquid' | 'flame' | 'frost' | 'drip' | 'float' | 'fall' | 'spin' | 'shiver' | 'ghost' | 'pulse' | 'smoke'

const WORDS: Record<Exclude<Act, 'liquid'>, string> = {
  flame: 'fire fires flame flames flaming flamin burn burns burning burnin burnt burned blaze blazing blazin ablaze inferno lit',
  frost: 'ice icy iced cold colder coldest freeze freezing freezin froze frozen frost frosty snow snowing winter chill chilly',
  drip: 'rain rains raining rainin rainy tears teardrop teardrops cry cries crying cryin cried drip drips dripping drippin '
    + 'bleed bleeding bleedin wet soaked pour pouring pourin',
  float: 'high higher highest fly flying flyin flew float floating floatin sky skies heaven heavens soar soaring levitate levitating',
  fall: 'fall falls falling fallin fell fallen drop drops dropping droppin dropped down crash crashing crashin crashed '
    + 'sink sinking sinkin sank drown drowning drownin drowned',
  spin: 'spin spins spinning spinnin spun roll rolling rollin rolled twist twisted twisting twistin around turn turning turnin tornado whirl dizzy',
  shiver: 'shake shakes shaking shakin shook tremble trembling shiver shivering scared nervous paranoid panic panicking anxious anxiety quake earthquake rattle',
  ghost: 'ghost ghosts ghosting ghostin fade fades faded fading fadin vanish vanished gone disappear disappeared invisible haunt haunted haunting spirit',
  pulse: 'heart hearts heartbeat heartbeats pulse',
  smoke: 'smoke smokes smoking smokin smoked smoky cloud clouds haze hazy fog foggy vapor smog',
}
const ACTS = new Map<string, Act>(Object.entries(WORDS).flatMap(([act, words]) => words.split(' ').map((w) => [w, act as Act])))

/** What Juice calls lean, poured purple. */
const DRINKS = new Set('lean drank syrup codeine wock wockhardt actavis tris promethazine sip sippin sipping'.split(' '))

/** A sung word as the lists hold it: "Rollin'," is rollin, "heart's" is heart. */
const bare = (word: string): string => word.toLowerCase().replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').replace(/['’]s$/, '')

/** The color of the liquid a word is poured in: the color it names, or purple for lean. */
export function liquidColorOf(word: string): string | undefined {
  return colorNamedBy(word) ?? (DRINKS.has(bare(word)) ? LYRIC_COLORS.purple : undefined)
}

/** What a word acts out, if anything. */
export function actOf(word: string): Act | undefined {
  return liquidColorOf(word) ? 'liquid' : ACTS.get(bare(word))
}
