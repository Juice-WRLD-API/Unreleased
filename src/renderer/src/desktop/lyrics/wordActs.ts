// Words that act out what they say, in the fisheye lyric style (wordblock.ts). A word that names a color is written in
// it, but purple means lean: both pour in as purple liquid and slosh, and so do potions. Water, what's wet, tears and
// sweat are clear blue liquid, blood is dark red, fire and the devil burn, ice frosts over and glints, rain drips, "high"
// floats up, "fall" drops, "spin" rolls over, "shake" shivers, a ghost fades, a heart beats and smoke drifts off.
// What's gone crumbles to dust, what's broken cracks and slips, and "alone" is left so: the other words back away.
// A chain hangs gold from its word and swings, a brand's name is cut from its cloth (brands.ts), a drink is poured in
// its color, bubbling if it's fizzy, and money is banknote green, bills fluttering off it.
// Diamonds and what's set with them are cut in facets that take turns to catch the light, flaring as they do (jewels.ts), and a
// watch is gold, bust down.
// Cake is frosted, with sprinkles, and cookies are full of chocolate chips.
// A car is painted like one and drives in behind its headlights, a light flickers on like neon ("lights out": and off
// again), "skrrt" skids in and leaves its tires' marks and smoke, the dark takes the whole scene down with it, and a night
// brings a sky of its own, moon and stars. Fire, space, rain, storms and the sea fill what's behind too (backdrops.ts).
// A gun is dark steel and goes off with a flash, a kick and a shell thrown out, as its sound does ("grrah", "pew"); voices
// whisper round "crazy", a scream is drawn out and shakes the lens, and at a whisper the other words go dim.
// Tears well up on the letters of their word, run down them and fall.
// Drugs are glossy two-tone capsules that sway, with pills tumbling off them.
// "Purr", the way he purrs it, glows rose and breathes, a slow lean rolling along it, sultry.
// "Stop" stops everything dead for a beat. Bass is thrown about by the song's low end, a guitar is plucked, what's about singing
// waves with his voice, and time ticks. Heaven has a halo, feathers and its light behind it, a camera flashes and leaves
// its word a printed photo, and a mirror shows the whole block again upside down.
// 999 comes in as 666 and is turned over, digit by digit.
import { colorNamedBy, LYRIC_COLORS } from '../../lib/lyricColors'
import type { Backdrop } from './scene'
import { brandBeside, brandNamed, clothOf, isElsewhere, type Brand } from './brands'

export type Act = 'liquid' | 'flame' | 'frost' | 'drip' | 'float' | 'fall' | 'spin' | 'shiver' | 'ghost' | 'pulse' | 'smoke' | 'nines' | 'pill' | 'dust' | 'crack' | 'alone' | 'chain' | 'brand' | 'cash' | 'car' | 'treat' | 'light' | 'out' | 'dark' | 'night' | 'skid' | 'shot' | 'voices' | 'scream' | 'hush' | 'dream' | 'wake' | 'fast' | 'slow' | 'phone' | 'pain' | 'tears' | 'love' | 'eyes' | 'halt' | 'bass' | 'pluck' | 'sing' | 'tick' | 'holy' | 'photo' | 'mirror' | 'blade' | 'magic' | 'fangs' | 'bite' | 'purr' | 'till' | 'rock' | 'phony' | 'snort' | 'nation' | 'cig' | 'cupid' | 'stiff' | 'jiggle' | 'jewel'

const WORDS: Record<Exclude<Act, 'liquid' | 'nines' | 'pill' | 'brand' | 'car' | 'treat' | 'out' | 'skid' | 'shot' | 'wake' | 'blade' | 'fangs' | 'bite' | 'till' | 'phony' | 'nation' | 'cig' | 'cupid' | 'stiff' | 'jiggle'>, string> = {
  flame: 'fire fires flame flames flaming flamin burn burns burning burnin burnt burned blaze blazing blazin '
    + 'ablaze inferno lit hot hotter hottest heat heated torch torches lighter lighters ignite ignited hellfire '
    + 'explode explosion volcano lava devil devils devilish demon demons demonic satan satanic lucifer hell',
  frost: 'ice icy iced cold colder coldest freeze freezing freezin froze frozen frost frosty snow snowing winter '
    + 'chill chilly numb numbs sub-zero subzero iceberg icebox icee freezer freezes snowin arctic crystal crystals',
  // Which ice, rings, stones and shine are jewelry too hangs on the words beside them (isJewelry).
  jewel: 'diamond diamonds vvs vvss gem gems jewel jewels jewelry jewellery jeweler jewelers jeweller carat carats karat karats bling blinged baguette baguettes '
    + 'pendant pendants earring earrings bracelet bracelets bezel bezels bustdown bust-down bussdown pointers rhinestone rhinestones emeralds rubies sapphires '
    + 'glisten glistens glistening glistenin glistin sparkle sparkles sparkling sparklin gleam gleams gleaming gleamin',
  tears: 'tears teardrop teardrops cry cries crying cryin cried crybaby crybabies weep weeps weeping weepin wept sob sobs sobbing sobbin',
  drip: 'rain rains raining rainin rainy drip drips '
    + 'dripping drippin pour pouring pourin raindrop raindrops rainstorm storm stormy drippy dripped '
    + 'pours poured leak leaks leakin leaking spill spilled spillin spilling melt melts '
    + 'meltin melting melted',
  float: 'high higher highest fly flying flyin flew float floating floatin sky skies soar soaring '
    + 'levitate levitating floats flies flown bird birds plane planes jet rocket rockets spaceship '
    + 'spaceships space moon moonlight star stars mars jupiter saturn pluto neptune planet planets galaxy galaxies astronaut astronauts orbit orbiting comet comets asteroid asteroids '
    + 'meteor meteors alien aliens ufo ufos rise rises risin rising skyline balloon balloons',
  fall: 'fall falls falling fallin fell fallen drop drops dropping droppin dropped down crash crashing crashin '
    + 'crashed sink sinking sinkin sank drown drowning drownin drowned crashes sinks drowns downfall downhill '
    + 'low lower lowest slip slips slippin slipping slipped stumble stumbled stumblin stumbling tumble tumblin '
    + 'tumbling dive dives divin diving collapse collapsed collapsing',
  spin: 'spin spins spinning spinnin spun roll rolling rollin rolled twist twisted twisting twistin around turn '
    + 'turning turnin tornado hurricane whirl dizzy rolls turns turned swerve swerves swervin swerving flip flips flippin '
    + 'flipping flipped circle circles spiral spiralin spiraling dizziness trippy carousel rollercoaster twirl '
    + 'twirlin twirling',
  // The sultry way he uses it, not a cat or an engine.
  snort: 'snort snorts snorted snortin snorting sniff sniffs sniffed sniffin sniffing',
  rock: 'rockstar rockstars rock-star rock-stars',
  purr: 'purr purrs purring purrin purred',
  shiver: 'shake shakes shaking shakin shook tremble trembling shiver shivering scared nervous paranoid panic '
    + 'panicking anxious anxiety quake earthquake rattle shivers shivered trembled rattled rattlin rattling '
    + 'thunder thunders thundering scare scares scary scarier fear fears afraid terrified paranoia nerves panicked',
  ghost: 'ghost ghosts ghosting ghostin fade fades faded fading fadin vanish vanished disappear disappeared '
    + 'invisible haunt haunted haunting spirit ghosted haunts hauntin vanishes vanishing disappears disappearin '
    + 'disappearing spirits phantom phantoms shadow shadows',
  pulse: 'heart hearts heartbeat heartbeats pulse heartless',
  // Not "left", as often a side as a leaving, nor "broke", mostly out of money.
  dust: 'gone goner leave leaves leaving leavin bye goodbye goodbyes farewell depart departed dust',
  crack: 'break breaks breaking breakin broken breakdown breakdowns shatter shatters shattered shattering crack cracks cracked '
    + 'cracking crackin fracture fractured heartbreak heartbreaks heartbreaker heartbreakers heartbreaking heartbroken brokenhearted heart-broke heart-broken break-up break-ups',
  // Not "band", "check", "paper", "buck" or "stack", each as often something else.
  cash: 'money cash racks rack bands dollar dollars bucks bankroll bankrolls guap hundreds dough moolah loot cheddar stacks '
    + 'benjamin benjamins franklins payday million millions',
  chain: 'chain chains chained chainz cuban cubans necklace necklaces choker chokers',
  light: 'light lights neon spotlight spotlights headlight headlights flashlight flashlights streetlight streetlights lightning bright brighter '
    + 'brightest glow glows glowing glowin shine shines shining shinin',
  dark: 'dark darkness darker darkest darkened blackout',
  night: 'night nights midnight nighttime',
  voices: 'voice voices crazy crazier craziest craziness insane insanity psycho psychos psychotic psychopath psychopathic maniac maniacs lunatic lunatics deranged delusional',
  // Not "loud" or "louder", mostly weed. "Shout" isn't one before "out" (actsTogether).
  scream: 'scream screams screaming screamin screamed yell yells yelling yellin yelled shouts shouting shoutin shouted holler hollers hollering hollerin',
  hush: 'whisper whispers whispering whisperin whispered quiet quieter quietly silent silence silently hush hushed shh shhh shush',
  // Not "coma" or "unconscious": with him that's no dream.
  dream: 'dream dreams dreamin dreaming dreamed dreamt dreamer dreamers dreamy dreamland daydream daydreams daydreamin daydreaming nightmare nightmares '
    + 'sleep sleeps sleepin sleeping asleep slept sleepy nap naps nappin napping snooze snoozin snoozing',
  // Not "run", "rush" or "quick": running up a check, a high, a word.
  fast: 'fast faster fastest fast-paced speed speeds speeding speedin zoom zooms zoomin zooming vroom racing racin sprint sprinting sprintin hurry',
  slow: 'slow slower slowly slowest slowed slowin slowing slo-mo slow-mo slomo slow-motion',
  // Not "ring", as often a wedding's, nor "cell", as often a prison's, but beside a phone (actsTogether).
  phone: 'phone phones cellphone cellphones iphone iphones motorola motorolas telephone telephones ringtone ringtones facetime facetimed facetimin facetiming voicemail voicemails '
    + 'text texts texted textin texting',
  pain: 'pain pains painful hurt hurts hurtin hurting ache aches aching achin achy heartache heartaches bruise bruises bruised sore ouch agony misery '
    + 'suffer suffers suffered suffering sufferin torture tortured wound wounds wounded scar scars scarred',
  love: 'love loves loved loving lovin lover lovers lovebird lovebirds love-birds love-lookin in-love',
  eyes: 'eye eyes eyed eyeball eyeballs stare stares stared starin staring',
  // Which of these say it, and "wait" and "hold up", hangs on the words beside them (actBeside).
  halt: 'stop stops stopped pause paused',
  // And 808, and a beat that's music (actsTogether).
  bass: 'bass subwoofer subwoofers woofer woofers speaker speakers',
  pluck: 'guitar guitars violin violins strings chords',
  sing: 'sing sings singing singin sang song songs music melody melodies melodic lullaby lullabies harmony harmonies tune tunes choir opera',
  // Not "times", which are only how often.
  tick: 'time clock clocks tick tock tick-tock hourglass stopwatch second seconds minute minutes hour hours',
  holy: 'heaven heavens heavenly angel angels angelic halo halos god wing wings',
  photo: 'camera cameras picture pictures photo photos pic pics polaroid polaroids selfie selfies snapshot snapshots mugshot mugshots photograph photographs paparazzi',
  mirror: 'mirror mirrors reflection reflections',
  // Which "spell" casts one hangs on the words beside it (isMagic).
  magic: 'spell spells spellbound magic magical magically magician magicians abracadabra hocus pocus hocus-pocus wizard wizards witch witches witchcraft sorcerer sorcery '
    + 'enchanted enchanting enchantment bewitched voodoo hex hexed',
  alone: 'alone lonely lonelier loneliest loneliness lonesome loner solo',
  smoke: 'smoke smokes smoking smokin smoked smoky cloud clouds haze hazy fog foggy vapor smog smoker smokers '
    + 'smokescreen blunt blunts weed vape vapes vapin vaping puff puffs puffin puffing kush spliff spliffs '
    + 'cigarette cigarettes cigar cigars cigarillo cigarillos backwood backwoods stoned hotbox exhale exhaled '
    + 'exhalin exhaling ash ashes ashtray cloudy steam mist',
}
const ACTS = new Map<string, Act>(Object.entries(WORDS).flatMap(([act, words]) => words.split(' ').map((w) => [w, act as Act])))

/** Drugs, by the color of their capsule. What a word about being hooked on them says isn't here: that's no toy. */
const PILLS: Record<string, string> = {
  '#ff5348': 'drug drugs druggie drugged drugging pill pills dope narcotic narcotics opiate opiates dose doses meds medicine medicated '
    + 'medication prescription prescriptions painkiller painkillers vicodin',
  '#4d94ff': 'perc percs perk perks perky perkys perkies percy percys percies percocet percocets percosets oxy oxys oxycodone oxycontin roxy roxys roxies',
  '#4fcf83': 'xan xans xanny xannys xannies xanax xanned xannied xannin xanning klonopin klonopins',
  '#ff6fb8': 'molly mollys mollies mollie ecstasy',
  '#ff9a3d': 'adderall addy addys addies',
}
const CAPSULES = new Map(Object.entries(PILLS).flatMap(([color, words]) => words.split(' ').map((w) => [w, color] as const)))

/** Juice's own names: they land hardest. */
const NAMES = new Set(['juice', 'wrld', 'juicewrld', 'jarad'])

/** Water, what's soaked in it, and sweat, poured a clear blue. Tears aren't: they run down their word (tears). */
const WATER = new Set(('water watery waters wet wetter wettest soak soaks soaked soakin soaking drench drenched ocean oceans waterfall waterfalls river rivers sea underwater swim swims swimming swimmin swam tide tides '
  + 'sweat sweats sweaty sweatin sweating').split(' '))
const WATER_COLOR = '#4fc3f7'

/** Drinks with a color of their own. "Coke" isn't one: he hardly ever means the soda. */
const POURED: Record<string, string> = {
  '#6b3216': 'cola coca-cola pepsi', '#ff7a12': 'fanta', '#35c45c': 'sprite', '#f2d680': 'champagne', '#e8a62c': 'beer beers',
  '#7d1140': 'wine', '#c06a1c': 'hennessy henny henn cognac whiskey liquor bourbon',
}
const POURS = new Map(Object.entries(POURED).flatMap(([color, words]) => words.split(' ').map((w) => [w, color] as const)))
const FIZZY = new Set('cola coca-cola pepsi fanta sprite champagne beer beers soda sodas'.split(' '))

/** Blood, poured dark red. */
const BLOOD = new Set('blood bloody bleed bleeds bleeding bleedin bled nosebleed nosebleeds'.split(' '))
const BLOOD_COLOR = '#960510'

/** Lean, what Juice calls it, and a potion, poured purple. */
const DRINKS = new Set('lean drank syrup codeine wock wockhardt actavis tris promethazine sip sippin sipping sips sipped mud muddy potion potions soda sodas'.split(' '))

/** A word without what's round it: "Rollin'," is rollin, "heart's" is heart. */
const trimmed = (word: string): string => word.toLowerCase().replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').replace(/['’]s$/, '')

/** Joined-up words that say what their first part does, or their last: "diamond-watchin'", "money-making"; "late-night", "million-dollar". */
const LED = new Set(('diamond diamonds iced cold winter snow money cash lean water drug pill perc percs ecstasy oxy semi glock pistol gun hell fire heart blunt '
  + 'fast slow dream dreams space night crash razor magic').split(' '))
const ENDED = new Set(('diamond diamonds million millions dollar dollars hundreds cold pill pills gun guns ak tec tecs night lit heat smoking smokin royce speed '
  + 'flips around turn stumbling shaking space drip water lean phone phones blade blades knife').split(' '))
/** Joined-up words that say something else, and those about being hooked. */
const APART = new Set('hi-tec one-night ten-speed semi-addict drug-addict drug-addicts drug-addicted drug-abuser drug-abusers drug-abusing perc-a-holic'.split(' '))

/** A sung word as the lists hold it. Of a joined-up one, the part that says what it is: also of one stuttered ("l-l-lean"),
 *  said over ("cash-cash") or drawn out ("cry-y-y"). */
function bare(word: string): string {
  const whole = trimmed(word)
  if (!whole.includes('-') || APART.has(whole) || /^ring-/.test(whole) || ACTS.has(whole) || POURS.has(whole) || brandNamed(whole)) return whole
  const parts = whole.split('-'), first = parts[0], last = parts[parts.length - 1]
  if (parts.every((part) => part && last.startsWith(part))) return last
  if (parts.slice(1).every((part) => part && first.endsWith(part)) || LED.has(first)) return first
  return ENDED.has(last) ? last : whole
}

/** The color of the liquid a word is poured in: purple for lean, the soda it's in and the word itself, a drink's own,
 *  water's blue, or blood's red. */
export function liquidColorOf(word: string): string | undefined {
  return (colorNamedBy(word) === LYRIC_COLORS.purple || /^purps?$/.test(bare(word)) ? LYRIC_COLORS.purple : undefined) ?? POURS.get(bare(word)) ?? (DRINKS.has(bare(word)) ? LYRIC_COLORS.purple : WATER.has(bare(word)) ? WATER_COLOR : BLOOD.has(bare(word)) ? BLOOD_COLOR : undefined)
}

/** Whether a word drips more than one that's only colored: water, and blood. */
export const isRunny = (word: string): boolean => WATER.has(bare(word)) || BLOOD.has(bare(word))

/** Whether what a word is poured in bubbles. */
export const isFizzy = (word: string): boolean => FIZZY.has(bare(word))

/** The brand a word names. */
export const brandOf = (word: string): Brand | undefined => brandNamed(bare(word))

/** The color of the capsule a drug's word is drawn as. */
export const pillColorOf = (word: string): string | undefined => CAPSULES.get(bare(word))

/** How a cracked word comes apart: at a letter (where "heart" ends in "heartbreak"), or in so many pieces. */
export function crackOf(word: string): { after?: number; pieces: number } {
  const core = bare(word), lead = Math.max(word.toLowerCase().indexOf(core), 0)
  const seam = /^(?:heart(?=-?br)|broken(?=heart))/.exec(core)
  return seam ? { after: lead + seam[0].length, pieces: 2 } : { pieces: core.startsWith('shatter') ? 4 : 2 }
}

/** Juice's own name. */
export const isHisName = (word: string): boolean => NAMES.has(bare(word))

/** A word as it's looked for beside others: without its ending s, and nothing at all if it's an amount of money. */
const core = (word: string): string => (/[$£€%]/.test(word) ? '' : word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/[-–—]/g, '').replace(/['’]?s$/, ''))

/** The brand each word of a line names, by where it is: on its own, or with the one beside it ("Louis V", "Rolls Royce"). */
export function brandsIn(words: readonly string[]): Map<number, Brand> {
  const found = new Map<number, Brand>()
  words.forEach((word, i) => {
    const brand = brandOf(word) ?? brandBeside(core(word), words[i - 1] && bare(words[i - 1]), words[i + 1] && bare(words[i + 1]))
    // Lil Uzi is a man, and Google Chrome no metal.
    if (brand && !(i && { steel: 'lil', chrome: 'google' }[brand as string] === bare(words[i - 1]))) found.set(i, brand)
    // As much a name as a country, but for "Puerto Rico".
    if (bare(word) === 'rico' && i && bare(words[i - 1]) === 'puerto') found.set(i, 'puertorico')
    if (isWatch(words, i)) found.set(i, 'watch')
    // "Double R", as Rolls-Royce signs its cars.
    if (bare(word) === 'double' && core(words[i + 1] ?? '') === 'r') found.set(i, 'royce').set(i + 1, 'royce')
  })
  const plain = [...found.values()].some((brand) => clothOf(brand)?.nation) ? words.map(bare) : []
  for (const [i, brand] of [...found]) if (clothOf(brand)?.nation && isElsewhere(plain, i)) found.delete(i)
  return found
}
const actOfBrand = (brand: Brand): Act => (clothOf(brand)?.car ? 'car' : clothOf(brand)?.jewel ? 'jewel' : clothOf(brand)?.treat ? 'treat' : clothOf(brand)?.gun ? 'shot' : clothOf(brand)?.blade ? 'blade' : clothOf(brand)?.fangs ? 'fangs' : clothOf(brand)?.till ? 'till' : clothOf(brand)?.phony ? 'phony' : clothOf(brand)?.nation ? 'nation' : clothOf(brand)?.cig ? 'cig' : 'brand')

/** A gun's sound, however he spells it. "Brr" is one far more often than it's cold. */
const NOISE = /^(?:gr+a+h*|gr+t+|brr+a*h*|br+t+|pew+|baow+|blaow+|blam|pow|bang|boom|fah|bah)$/
const isNoise = (word: string): boolean => word.split('-').some((part) => NOISE.test(part)) && word.split('-').every((part) => NOISE.test(part) || /^sh+$/.test(part))
const FIRES = new Set('shoot shoots shooting shootin shootout shootouts gunshot gunshots gunfire spray sprays spraying sprayin blast blasts blasting blastin'.split(' '))
/** "Six shots", "got shot", "shot him down": gunfire. "Ass shots", "bank shot" and a shot of something aren't. */
const SOME = /^(?:\d+|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|forty|fifty|sixty|hundred|thousand)$/
const WAS = new Set('get gets got gettin getting i he she they just been was cupid who and'.split(' '))
const WHOM = new Set("him them em at down dead up".split(' '))

/** Whether the word at `i` of a line is a gun going off. */
function isShot(words: readonly string[], i: number): boolean {
  const word = bare(words[i]), before = words[i - 1] == null ? '' : bare(words[i - 1]), after = words[i + 1] == null ? '' : bare(words[i + 1])
  if (isNoise(word)) return !(word === 'bang' && before === 'gang') && after !== 'beep'
  if (word === 'shots') return after === 'fired' || after !== 'of' && SOME.test(core(words[i - 1] ?? ''))
  if (word === 'shot') return after !== 'of' && (WAS.has(before) || WHOM.has(after))
  // "Having a blast", "on blast", "spray paint", "shoot a video".
  return FIRES.has(word) && !(word === 'blast' && /^(?:a|on|past)$/.test(before)) && after !== 'paint'
    && !(word.startsWith('shoot') && (after === 'for' || words.slice(i + 1, i + 5).some((w) => /^(?:videos?|movies?|dice|craps|hoops?|threes?|throws?|jumpers?|shot|stars?|flares|felton|curry)$/.test(bare(w)))))
}

/** Whether a gun goes off again and again. */
export const isRapid = (word: string): boolean => /^(?:b?gr|br|spray|draco|uzi|ak|chop|semi|boom-|pew-|bah-|fah-)/.test(trimmed(word))

/** What's said of a thing that isn't so: "can't sleep", "never slow down", "won't wake up". */
const NOT = /^(?:no|not|never|barely|hardly|without|nobody|(?:can|don|ain|won|couldn|wouldn|didn|doesn|isn|wasn|aren)['’]?t|cannot|ion)$/
/** Whether the word at `i` is said not to be, at most `reach` words before it and with no comma between. What he "can't help but"
 *  do, he does. */
function isNot(words: readonly string[], i: number, reach = 3): boolean {
  for (let n = i - 1; n >= i - reach && n >= 0 && !/[,;.!?]$/.test(words[n]); n--) if (NOT.test(bare(words[n])) && !/^help but$/.test(words.slice(n + 1, n + 3).map(bare).join(' '))) return true
  return false
}
/** Sleep that isn't: death, and "they slept on me". */
const FOR_GOOD = /\b(?:forever|eternal\w*|dead|die[ds]?|dying|death|graves?|caskets?|coffins?|tombs?|kill\w*|murder\w*|put(?:tin['’]?|ting)? (?:\w+ ){1,2}to sleep)\b/i
const SLEEP = /^(?:sleep(?:s|in|ing|y)?|asleep|slept|nap(?:s|pin|ping)?|snooz(?:e|in|ing))$/
const PHONE = /^(?:phones?|cellphones?|iphones?|motorolas?|telephones?|call(?:s|in|ing|ed)?|ringtones?|voicemails?)$/

const OVERDOSE = /\b(?:over ?dos\w*|o\.?d\.?(?:['’]?(?:s|d|ed|in|ing))?)\b/i
/** Lines about hurting oneself: no bruise is drawn over those. */
const HARM = /\b(?:(?:hurt|cut)(?:s|ting|tin['’]?|ing|in['’]?)? (?:my|your|him|her)self|wrists?|suicid\w*|kill(?:ed|ing|in['’]?)? myself)\b/i

const HARD = /^(?:cocaine|coke|heroin|fentanyl|crack)$/

/** Whether a word is a stare, which has eyes of its own. */
const isStare = (word: string): boolean => /^star(?:e[ds]?|ing?)$/.test(bare(word))
/** How the eyes in a line are: open, half shut or closed, or staring; bloodshot; and what color, if it says. */
export interface Eyes { lids: 'open' | 'low' | 'closed' | 'stare'; red: boolean; color?: string }
export function eyesOf(words: readonly string[], i: number): Eyes {
  if (isStare(words[i])) return { lids: 'stare', red: false }
  const near = (reach: number, what: RegExp): boolean => words.some((word, n) => n !== i && Math.abs(n - i) <= reach && !words.slice(Math.min(n, i), Math.max(n, i)).some((between) => /[,;.!?]$/.test(between)) && what.test(bare(word)) && !isNot(words, n))
  const color = i ? colorNamedBy(words[i - 1]) : undefined, red = near(2, /^(?:red|bloodshot)$/)
  return { lids: near(3, /^(?:clos(?:e|es|ed|in|ing)|shut|shuts|shuttin|shutting)$/) ? 'closed' : near(2, /^(?:low|heavy|sleepy|droopy|chinky)$/) ? 'low' : 'open', red, ...(color && !red ? { color } : {}) }
}

/** Whether a word is sleep itself, not a dream in it. */
export const isSleep = (word: string): boolean => SLEEP.test(bare(word))
/** Whether a dream is a bad one. */
export const isNightmare = (word: string): boolean => bare(word).startsWith('nightmare')

/** The end of what's being said: the last word, or one with a stop after it. */
const ends = (words: readonly string[], i: number): boolean => i === words.length - 1 || /[,;:.!?…—–-]["”'’)]*$/.test(words[i])
/** Whether the word at `i` of a line has everything stop: "stop", but not "can't stop"; "wait" and "hold up" said to someone,
 *  not "wait for me", "make me wait" or "what's the hold up". */
function isHalt(words: readonly string[], i: number): boolean {
  const at = (n: number): string => (words[n] == null ? '' : bare(words[n])), word = at(i), before = at(i - 1), after = at(i + 1)
  if (word === 'wait') return !isNot(words, i, 6) && !/^(?:to|me|always|i|gon|gonna|will|just|you|the|and)$/.test(before) && (ends(words, i) || /^(?:wait|a|up)$/.test(after))
  if (/^(?:up|on)$/.test(word)) return /^hol[d']*$/.test(before) && !/^(?:the|to|can|gotta|just)$/.test(at(i - 2)) && !isNot(words, i - 1) && (ends(words, i) || /^(?:hold|wait)$/.test(after))
  // Nor a stop on the way somewhere, nor a heart's.
  return ACTS.get(word) === 'halt' && !isNot(words, i, 6) && !/^(?:by|signs?|lights?)$/.test(after) && !/^(?:bus|truck|train|wing|pit|one|non|hearts?)$/.test(before)
}
/** Whether the word at `i` is of heaven: not God only sworn by ("on God", "oh my God", "swear to God"), what's given as a
 *  name, angel dust, or wings to eat. */
function isHoly(words: readonly string[], i: number): boolean {
  const word = bare(words[i]), before = i ? bare(words[i - 1]) : '', after = words[i + 1] == null ? '' : bare(words[i + 1])
  if (ACTS.get(word) !== 'holy' || isNot(words, i)) return false
  if (word === 'god') return !/^(?:on|my|oh|ugly|dr|doctor)$/.test(before) && !/^dam/.test(after) && !words.slice(Math.max(i - 5, 0), i).some((w) => /^(?:swear|swears|swearin|swore|promise|word)$/.test(bare(w)))
  if (word.startsWith('wing')) return !/^(?:chicken|hot|pepper|lemon|buffalo|eat|eatin)$/.test(before) && after !== 'stop'
  return !(word === 'angel' && after === 'dust')
}
/** Whether the word at `i` is of magic: a spell cast, not a word spelled out or a cold spell; nor Magic the ballplayer, or
 *  the club. */
function isMagic(words: readonly string[], i: number): boolean {
  const word = bare(words[i]), before = i ? bare(words[i - 1]) : '', after = words[i + 1] == null ? '' : bare(words[i + 1])
  if (isNot(words, i)) return false
  if (word === 'spell') return !/^(?:it|out|my|your|his|her|that|check|name|word)$/.test(after) && !/^(?:to|can|can't|could|i|you|he|she|they|gotta|let|cold|dry|hot)$/.test(before)
  if (word === 'spells') return !/^(?:it|that|which|name)$/.test(before)
  if (word === 'magic') return !/^(?:city|johnson)$/.test(after) && !(i > 0 && /^\W*Magic\W*$/.test(words[i]) && !/[.!?(]\W*$/.test(words[i - 1]) && !/^\W*\(/.test(words[i]) && !/^(?:trick|tricks|touch|happens|show)$/.test(after))
  return true
}
/** Whether the word at `i` is teeth in someone: not a little bit, a bite to eat, "bite down" on something, or a style bitten. */
function isBite(words: readonly string[], i: number): boolean {
  const at = (n: number): string => (words[n] == null ? '' : bare(words[n])), word = at(i), before = at(i - 1), after = at(i + 1)
  if (word === 'bit') return /^(?:get|gets|got|gettin|getting|been|was)$/.test(before) && !/^(?:of|more|less|too)$/.test(after)
  if (!/^(?:bite|bites|bitin|biting|bitten)$/.test(word) || isNot(words, i) || /^(?:no|frost)$/.test(before) || /^(?:down|into)$/.test(after) || before === 'a' && after === 'to') return false
  return !words.slice(i + 1, i + 5).some((other) => /^(?:dust|bullet|swag|style|styles|drip|flow|flows|sauce|wave|sound|tongue)$/.test(bare(other))) && !words.some((other) => /^(?:diamonds?|pointers?|vvs)$/.test(bare(other)))
}
/** Time as it passes, not one of many: not "every time" or "the last time". */
const ONCE = /^(?:every|each|this|that|last|first|next|one|two|three|another|any|same|third|final|only|whole|good|better|best|great|nice|fun|hard|bad|rough|night|day|some|what|show|game|big|part|full|dead|prime|more)$/

/** What's worn, or where: a line with one of these is about jewelry. */
const WORN = /^(?:diamonds?|vvs+|baguettes?|jewel\w*|carats?|karats?|bling|chains?|necklaces?|chokers?|cubans?|rollies?|rolex(?:es)?|pateks?|cartiers?|aps?|wrists?|necks?|pinky|pinkies|fingers?|ears?|earrings?|bracelets?|bezels?|pendants?|bust-?down|pointers?|grillz|glist\w*)$/
/** Of those, what shines itself, and isn't only where it's worn. */
const SHINES = /^(?:diamonds?|vvs+|baguettes?|jewel\w*|chains?|rollies?|rolex(?:es)?|pateks?|aps?|glist\w*|chandeliers?)$/
/** Whether the word at `i` of a line, which may be something else, is jewelry: "my ice", not "over ice"; "wedding ring", not a
 *  phone's; "these stones", not sticks and stones. Nothing sparkles beside a cut wrist. */
function isJewelry(words: readonly string[], i: number): boolean {
  const word = bare(words[i]), at = (n: number): string => (words[n] == null ? '' : bare(words[n])), before = at(i - 1), after = at(i + 1)
  const beside = (kind: RegExp): boolean => words.some((other, n) => n !== i && kind.test(bare(other)))
  if (!/^(?:ice|iced|icy|froze|frozen|flood|floods|flooded|rings?|stones|rocks|grills?|grillz|shin(?:e|es|ing|in)|shiny)$/.test(word) || /\b(?:slit|cut|slic)\w*\b/i.test(words.join(' '))) return false
  if (/^ic|^froz/.test(word)) {
    if (/^(?:over|cold|as|like|tray)$/.test(before) || after === 'tray' || beside(/^(?:hearts?|love|coke|cup|cream|champagne|mind)$/)) return false
    return /^iced-out/.test(trimmed(words[i])) || word === 'iced' && after === 'out' || beside(WORN) || word === 'ice' && /^(?:my|this|these|your|got|wear|wearin|rockin)$/.test(before)
  }
  if (word.startsWith('flood')) return beside(WORN) || at(i + 2) === 'richard'
  if (word.startsWith('ring')) return /^(?:wedding|engagement|promise|championship|diamond|pinky|finger|nose|gold|these|them)$/.test(before) || before === 'my' && !/^(?:tone|around|bells?)$/.test(after) || beside(/^(?:diamonds?|vvs+|carats?|chains?|gold|fingers?)$/)
  if (word === 'stones') return /^(?:these|solid|certified|rihanna)$/.test(before) || beside(WORN)
  if (word === 'rocks') return /^(?:baguettes?|diamonds?)$/.test(before)
  if (word === 'grillz') return true
  if (word.startsWith('grill')) return /^(?:gold|diamond)$/.test(before) || beside(SHINES)
  return beside(SHINES)
}
/** Whether the word at `i` is a watch, not watching: "my watch", "a gold watch". */
const isWatch = (words: readonly string[], i: number): boolean => /^watch$/.test(bare(words[i])) && /^(?:my|his|her|your|a|new|gold|diamond|rolex|cartier|ap|patek|wrist)$/.test(i ? bare(words[i - 1]) : '')
  && !/^(?:me|him|them|you|it|how|what|that|this|out|yo|your|the|my|a)$/.test(words[i + 1] == null ? '' : bare(words[i + 1])) && !words.slice(Math.max(i - 3, 0), i).some((other) => /^(?:not|die|died)$/.test(bare(other)))

/** What the word at `i` of a line acts out of these, which hang on the words round them; null, they say nothing of it. */
function actBeside(words: readonly string[], i: number): Act | undefined | null {
  const word = bare(words[i]), at = (n: number): string => (words[n] == null ? '' : bare(words[n])), before = at(i - 1), after = at(i + 1), own = ACTS.get(word)
  if (/^(?:wakes?|woken?|wakin|waking)$/.test(word)) return (after === 'up' || at(i + 2) === 'up') && !isNot(words, i) ? 'wake' : undefined
  if (word === 'awake') return isNot(words, i) ? undefined : 'wake'
  if (own === 'dream') {
    // "Dream team"; "blue dream" is weed.
    if (after === 'team' || before === 'blue' || isNot(words, i)) return undefined
    if (SLEEP.test(word) && (FOR_GOOD.test(words.join(' ')) || after === 'on' && /^(?:me|us|him|her|em|them|you|my|the)$/.test(at(i + 2)) && !/^(?:floor|couch|bed|ground|plane|jet|pillow)$/.test(at(i + 3)))) return undefined
  }
  if ((own === 'slow' || own === 'fast') && isNot(words, i)) return undefined
  if (word === 'motion' && /^slow$/.test(before) && !isNot(words, i - 1)) return 'slow'
  // "Tears me apart".
  if (word === 'tears' && /^(?:me|us|it|him|her|you|them|my|this)$/.test(after)) return words.slice(i + 2, i + 5).some((other) => bare(other) === 'apart') ? 'crack' : undefined
  if (/^watchin(?:g)?$/.test(word) && before === 'diamond' || isJewelry(words, i)) return 'jewel'
  if (word === 'cell') return after === 'phone' || /^(?:my|your|her|his)$/.test(before) && at(i - 2) !== 'in' ? 'phone' : null
  if (/^ring(?:-ring)+$/.test(word)) return 'phone'
  if (/^(?:ring|rings|ringin|ringing|rang)$/.test(word)) return word === 'ring' && [before, after].some((other) => /^ring(?:-ring)*$/.test(other)) || words.some((other) => PHONE.test(bare(other))) ? 'phone' : null
  // Not one he hasn't got, nor for what he's hooked on.
  if (own === 'love') return isNot(words, i) || /^(?:fake|lost)$/.test(before) || [after, at(i + 2)].some((other) => CAPSULES.has(other) || DRINKS.has(other) || HARD.test(other)) ? undefined : 'love'
  if (own === 'halt' || /^(?:wait|up|on)$/.test(word)) return isHalt(words, i) ? 'halt' : own === 'halt' ? undefined : null
  if (own === 'holy') return isHoly(words, i) ? 'holy' : undefined
  if (own === 'magic') return isMagic(words, i) ? 'magic' : undefined
  if (/^bit/.test(word) && isBite(words, i)) return 'bite'
  // Not what he doesn't, nor beside an overdose: that's no toy.
  if (own === 'snort') return isNot(words, i) || OVERDOSE.test(words.join(' ')) ? undefined : 'snort'
  // Not the jeans.
  if (own === 'rock' || word === 'rock' && /^stars?$/.test(after) || /^stars?$/.test(word) && before === 'rock') return /^(?:denim|jeans?|games)$/.test(word === 'rock' ? at(i + 2) : after) ? undefined : 'rock'
  if (/^prr+$/.test(word)) return words.some((other) => /^purr/.test(bare(other))) ? 'purr' : null
  // "Pussy" purrs the same, sultry - but not the coward's ("pussy boy", "stop bein' a pussy"), nor the cat's.
  if (/^puss(?:y|ies)$/.test(word)) {
    if (/^cats?$/.test(after)) return undefined
    if (/^(?:ass|asses|boy|boys|nigga|niggas|niggaz|shit|bitch|bitches|energy|move|moves|vibe|vibes|behaviou?r)$/.test(after)) return undefined
    if (/^(?:being|bein|be|actin|acting|acted|stop|quit|such)$/.test(before)
      || before === 'a' && /^(?:being|bein|such|you|u|he|she|they|ya|lil|little|some|no|big|stop|quit|actin|acting)$/.test(at(i - 2))) return undefined
    return 'purr'
  }
  // The rest he uses plainly, each acting out its own way, guarded so the ordinary sense stays put. "Wet" already pours
  // as water, so it's left alone. Sultry-soft ones glow rose (purr), a release drips, heat burns, a moan waves with the
  // voice, and the throbbing ones beat.
  if (/^(?:thot|thots|slut|sluts|slutty|sexy|sex|sexual)$/.test(word)) return /^(?:tape|offender|offenders|crime|crimes|ed|education)$/.test(after) ? null : 'purr'
  if (/^(?:cum|cums|cumming|cummin)$/.test(word)) return 'drip'
  if (/^(?:nut|nutted|nuttin|nutting)$/.test(word)) {
    const sexual = word !== 'nut' || /^(?:bust|busted|bustin|busting|bussin|make|makes|made|makin|making|gon|gonna|finna|bout|wanna|hard)$/.test(before)
      || before === 'a' && /^bust/.test(at(i - 2)) || /^(?:on|in|inside)$/.test(after)
    return sexual ? 'drip' : null
  }
  if (word === 'horny') return 'flame'
  if (/^(?:moan|moans|moaning|moanin)$/.test(word)) return 'sing'
  if (/^freaks?$/.test(word)) return after === 'out' || /^(?:control|accident|nature|show|circus|flag|occurrence)$/.test(after) ? null
    : /^(?:a|lil|little|my|you|u|she|he|they|real|nasty|such|that|freaky)$/.test(before) ? 'pulse' : null
  if (word === 'freaky') return 'pulse'
  if (word === 'head') return (/^(?:give|gave|givin|giving|get|got|gettin|getting|some|sloppy|top|that)$/.test(before)
    && !/^(?:up|ache|aches|band|bands|phone|phones|first|start|coach|master|line|lock|honcho|strong|out|on|off|to|for)$/.test(after)) || after === 'game' ? 'pulse' : null
  if (word === 'throat') return !words.some((w) => /^(?:cut|cuts|slit|slits|slice|slash|chok|grab|grabbed|grabbin|rip)/.test(bare(w))) && (after === 'game' || /^(?:deep|down)$/.test(before)) ? 'pulse' : null
  if (/^suck(?:s|ed|in|ing)?$/.test(word)) return /^(?:me|it|this|that|my|his|her|him|dick|cock|balls|toes|on)$/.test(after) ? 'pulse' : null
  // It stands up and throbs - but not the gun he cocks, the rooster, Moby Dick, or the jerk ("don't be a dick").
  if (word === 'cock') return /^(?:back|it|the|that|gun|guns|glock|hammer|a|strap|pistol|fist|fists|eyebrow|eyebrows|ear|ears|head)$/.test(after)
    || /^(?:half|re|cocka)$/.test(before) || after === 'a' && /^(?:gun|pistol)$/.test(at(i + 2)) ? null : 'stiff'
  if (/^dicks?$/.test(word)) return before === 'moby' || /^(?:around|move|moves|head|tracy|cheney|clark|van|wolf)$/.test(after) ? null : 'stiff'
  if (word === 'penis') return 'stiff'
  // Soft and heavy, they bounce - but not a booby trap, nor tit for tat.
  if (/^boob(?:s|ies|ie|y)?$/.test(word)) return word === 'booby' && /^traps?$/.test(after) ? null : 'jiggle'
  if (/^(?:tits?|titt(?:y|ys|ie|ies))$/.test(word)) return word === 'tit' && (after === 'for' || before === 'for') ? null : 'jiggle'
  // Purple he drinks, but where he smokes it; and Purps makes beats.
  if (/^purps?$/.test(word)) return words.some((other) => /^(?:smok|blunt|roll|weed|puff)/.test(bare(other))) ? 'smoke' : after === 'on' && at(i + 3) === 'beat' || /^what/.test(after) ? undefined : 'liquid'
  // Said of a phone.
  if (/^motos?$/.test(word)) return words.some((other) => PHONE.test(bare(other))) ? 'phone' : null
  if (word === 'time') return ONCE.test(before) || before === 'the' && /^(?:all|by|at|most|half)$/.test(at(i - 2)) ? undefined : 'tick'
  if (word === 'second') return /^(?:a|per|every|each|split)$/.test(before) ? 'tick' : undefined
  // "Minute Maid", and the tick that bites.
  if (word === 'minute' && after === 'maid' || word === 'tick' && before === 'a') return undefined
  if (/^beats?$/.test(word)) return /^(?:the|this|that|my|these|on)$/.test(before) && !/^(?:up|it|my|your|his|her|the|em|him|me|you|down|case)$/.test(after) ? 'bass' : null
  if (word === 'bass' && after === 'pro' || word === 'tunes' && before === 'looney' || word === 'tune' && ['up', 'you', 'him', 'her', 'them', 'in', 'out'].includes(after)) return undefined
  if ((own === 'pluck' || own === 'photo') && isNot(words, i) || /^s[ia]ng/.test(word) && isNot(words, i)) return undefined
  // "Picture me rollin'".
  if (word === 'picture' && /^(?:me|us|this|that|it|you|him|her)$/.test(after) && !/^(?:a|the|my|your|her|his|this|that|one)$/.test(before)) return undefined
  if (own === 'pain' && (word === 'sore' && after === 'loser' || HARM.test(words.join(' ')))) return undefined
  return null
}

const SELF = /\b(?:my (?:own )?(?:head|brains?|skull|temple|mouth)|(?:my|him|her|your)self|the[my]selves|shoot me|suicid\w*|roulette|end it all)\b/i
const SUICIDE = /\b(?:suicid\w*|kill(?:ed|ing|in['’]?)? myself|my (?:own )?brains|(?:gun|glock|pistol) (?:to|at|on) my head|roulette|end it all)\b/i

/** What a blade must not be drawn beside. */
const SLIT = /\b(?:slit\w*|wrists?|kill me|bleed(?:ing|in['’]?)? out)\b/i

/** Which lines no gun goes off in, and no blade cuts: those that have him, or anyone, turn one on himself, those beside
 *  one about suicide, and, for a blade, those with or beside a cut wrist or anyone hurting themselves. */
export function quietLines(lines: readonly string[]): boolean[] {
  const near = (i: number): string[] => [lines[i - 1] ?? '', lines[i], lines[i + 1] ?? '']
  return lines.map((line, i) => SELF.test(line) || SUICIDE.test(lines[i - 1] ?? '') || SUICIDE.test(lines[i + 1] ?? '')
    || line.split(/\s+/).some((word) => clothOf(brandNamed(bare(word)) ?? '')?.blade) && near(i).some((other) => SLIT.test(other) || HARM.test(other)))
}

/** The words of a line that act something out only together, by where they are in it: "sub zero", the diamonds of "double V", the V of "Louis V",
 *  "lights out", and those that say 999, and what's a gun going off (none at all: what looks like one isn't). Its digits turn over from 666 ('nines'), and a "nine" spelled out rolls. A nine counts only in a 999, after "triple", or in three in a row - not one on its own. */
export function actsTogether(words: readonly string[]): Map<number, Act | undefined> {
  const cores = words.map(core)
  const found = new Map<number, Act | undefined>()
  cores.forEach((core, i) => {
    if (core === 'sub' && cores[i + 1] === 'zero') found.set(i, 'frost').set(i + 1, 'frost')
    if (/^(?:double|triple)$/.test(core) && cores[i + 1] === 'v') found.set(i, 'jewel').set(i + 1, 'jewel')
    if (core === '808') found.set(i, 'bass')
    if (core === 'light' && /^(?:out|off)$/.test(cores[i + 1] ?? '')) found.set(i, 'out').set(i + 1, 'dark')
  })
  const brands = brandsIn(words)
  for (const [i, brand] of brands) found.set(i, actOfBrand(brand))
  words.forEach((word, i) => {
    if (isShot(words, i)) found.set(i, 'shot')
    else if (brandOf(word) && !brands.has(i)) found.set(i, undefined)
    // "Voices" are in his head; a voice is only one there.
    if (bare(word) === 'voice' && !words.some((other) => bare(other) === 'head')) found.set(i, undefined)
    if (/^shout$/.test(bare(word)) && !/^(?:out|to|the)$/.test(bare(words[i + 1] ?? ''))) found.set(i, 'scream')
  })
  // Cupid's is an arrow, whatever he's said to shoot with; a gun named beside it still goes off.
  const cupid = cores.indexOf('cupid')
  if (cupid >= 0) cores.forEach((core, i) => {
    if (core === 'cupid' || core === 'arrow' || (i > cupid && i <= cupid + 3 && /^shoo?t(?:in|ing)?$/.test(core))) found.set(i, 'cupid')
  })
  words.forEach((_, i) => {
    const act = actBeside(words, i)
    if (act !== null) found.set(i, act)
  })
  const one = (i: number): Act | undefined => (cores[i] === '9' ? 'nines' : cores[i] === 'nine' ? 'spin' : undefined)
  cores.forEach((core, i) => {
    if (/^(?:(?:999)+|triple9)$/.test(core)) found.set(i, 'nines')
    else if (/^(?:(?:nine){3}|triplenine)$/.test(core)) found.set(i, 'spin')
    else if (one(i)) {
      let from = i, to = i
      while (one(from - 1)) from--
      while (one(to + 1)) to++
      if (to - from >= 2 || (from === i && cores[i - 1] === 'triple')) found.set(i, one(i)!)
    }
  })
  return found
}

/** Tires: "skrrt", as many r's as he likes, once or over and over. */
const SKRRT = /^skr+t*(?:-skr+t*)*$/

/** Words that change what's behind the lyrics. Not "wave" or "surf", mostly a style or a crowd, nor "lit" or "blazin'". */
const BEHIND = new Map<string, Backdrop>(Object.entries({
  fire: 'fire fires flame flames flaming flamin burn burns burning burnin inferno hellfire wildfire bonfire ablaze volcano lava',
  rain: 'rain rains raining rainin rainy raindrop raindrops raincloud rainclouds',
  storm: 'storm storms stormy storming stormin rainstorm rainstorms thunder thunders thundering thunderstorm thunderstorms lightning hurricane tornado',
  space: 'jupiter saturn pluto neptune venus galaxy galaxies spaceship spaceships astronaut astronauts planet planets universe nasa ufo ufos alien aliens orbit orbiting comet comets asteroid asteroids meteor meteors',
  ocean: 'ocean oceans sea seas underwater drown drowns drowning drownin drowned swim swims swimming swimmin swam tide tides',
}).flatMap(([kind, words]) => words.split(' ').map((w) => [w, kind as Backdrop])))
/** What comes before "hell" when it's the place: "go to hell", "been through some hell" - not "what the hell". */
const TO_HELL = new Set('to in from through thru into some raise raisin raising'.split(' '))

/** Whether the word at `i` of a line (all of them bare) is out in space: "outer space", not "personal space" or "out of
 *  space"; a rocket, not a "pocket rocket"; "on the moon", not the one that shines; Mars, not Bruno. */
function isInSpace(words: readonly string[], i: number): boolean {
  const before = words[i - 1] ?? '', after = words[i + 1] ?? ''
  if (words[i] === 'space') return /^(?:outt?er|outta|in|into|from|deep)$/.test(before) || /^(?:ships?|travel\w*|suit|station|cadet)$/.test(after)
  if (words[i] === 'rocket') return !/^(?:pocket|johnny|crotch|the)$/.test(before) && !/^launch/.test(after) && !words.includes('dunk')
  if (words[i] === 'moon') return before === 'the' && /^(?:on|to|from|over)$/.test(words[i - 2] ?? '') && after !== 'boots'
  return words[i] === 'mars' && before !== 'bruno'
}

/** The words of a line that change what's behind the lyrics, by where they are in it. Rain a color comes in it: "purple
 *  rain". */
export function backdropsIn(words: readonly string[]): Map<number, { kind: Backdrop; color?: string }> {
  const plain = words.map(bare)
  const found = new Map<number, { kind: Backdrop; color?: string }>()
  plain.forEach((word, i) => {
    const kind = word === 'hell' ? (TO_HELL.has(plain[i - 1]) && !/^(?:yeah|no|nah|naw)$/.test(plain[i + 1] ?? '') ? 'fire' : undefined)
      // The team.
      : isHoly(words, i) && !word.startsWith('wing') ? 'heaven' : word === 'thunder' && plain[i - 1] === 'okc' ? undefined : isInSpace(plain, i) ? 'space' : BEHIND.get(word)
    const color = kind === 'rain' && i ? colorNamedBy(words[i - 1]) : undefined
    if (kind) found.set(i, { kind, ...(color ? { color } : {}) })
  })
  return found
}

/** Which two letters of a word for breasts bounce: its double o or t ("boobs", "titty"), else its two t's ("tits"). */
export function bouncersOf(text: string): number[] {
  const lower = text.toLowerCase(), pair = /oo|tt/.exec(lower)
  return pair ? [pair.index, pair.index + 1] : [...lower].flatMap((letter, i) => (letter === 't' ? [i] : [])).slice(0, 2)
}

/** What a word acts out, if anything. */
export function actOf(word: string): Act | undefined {
  const brand = brandOf(word)
  return brand ? actOfBrand(brand) : liquidColorOf(word) ? 'liquid' : pillColorOf(word) ? 'pill' : SKRRT.test(bare(word)) ? 'skid' : ACTS.get(bare(word))
}
