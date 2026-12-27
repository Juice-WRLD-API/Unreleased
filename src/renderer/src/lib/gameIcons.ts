import { ArrowUpDown, CalendarClock, Coins, Gamepad2, Grid3x3, Headphones, ListOrdered, SlidersVertical, type LucideIcon } from 'lucide-react'
import type { ViewType } from '../types'

/** One icon per game, so a row of them can be told apart at a glance. */
const GAME_ICONS: Partial<Record<ViewType, LucideIcon>> = {
  heardle: Headphones,
  wordle: Grid3x3,
  hilo: ArrowUpDown,
  leakedfirst: CalendarClock,
  beatcredit: SlidersVertical,
  buyin: Coins,
  tierlist: ListOrdered,
}

export const gameIcon = (view: ViewType): LucideIcon => GAME_ICONS[view] ?? Gamepad2
