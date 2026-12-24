// How heavy the fisheye's letters stand (wordblock.ts): as heavy as he's singing loud, beside how loud he usually does.

/** The weight, from 0 (the thinnest) to 1, of a word sung as loud as usual, and of one not sung yet. */
export const EVEN = 0.4
/** How much of the whole range one usual difference in loudness is. */
const REACH = 0.3
/** The least usual difference, in dB: a voice pressed flat would otherwise jump at nothing. */
const LEAST = 1.8

export class VoiceFollower {
  /** The voice's level now, its usual one while he sings, and how far it usually is from that, all in dB. */
  level = 0
  usual = 0
  spread = 3
  /** How long he's been heard singing, in seconds: at first the usual is found out quickly. */
  sung = 0

  /** Hears the voice for `seconds`, `singing` or not, and says how heavy the letters are now. */
  hear(decibels: number, singing: boolean, seconds: number): number {
    if (!(decibels > -70)) return EVEN
    if (!this.sung) this.usual = this.level = decibels
    this.level += (decibels - this.level) * (1 - Math.exp(-seconds / (decibels > this.level ? 0.03 : 0.08)))
    if (singing) {
      this.sung += seconds
      const share = 1 - Math.exp(-seconds / Math.min(0.5 + this.sung, 12))
      this.usual += (this.level - this.usual) * share
      this.spread += (Math.abs(this.level - this.usual) - this.spread) * share
    }
    return Math.min(Math.max(EVEN + REACH * (this.level - this.usual) / Math.max(this.spread, LEAST), 0), 1)
  }
}
