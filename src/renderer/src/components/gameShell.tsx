// Shared furniture for the Games tab - the pieces Heardle and Wordle both draw
// so the two read as one tab rather than two apps that happen to sit together.
//
// The tab holds one view per game (see App's routing) instead of a wrapper that
// swaps children: each game owns a full-page layout with its own corner
// controls, and nesting those under a shared chrome bar meant two rows of
// chrome doing the same job.
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'
import { useStorePick } from '../store/useStore'
import { rememberTabView } from '../lib/navItems'
import ScrollRow from './ScrollRow'
import type { ViewType } from '../types'
import { useIsMobile } from '../hooks/useIsMobile'

export type GameId = Extract<ViewType, 'games' | 'heardle' | 'wordle' | 'hilo' | 'leakedfirst' | 'beatcredit' | 'buyin' | 'tierlist'>

const GAMES: { id: GameId; label: string }[] = [
  { id: 'games', label: 'All' },
  { id: 'heardle', label: 'Heardle' },
  { id: 'wordle', label: 'Wordle' },
  { id: 'hilo', label: 'HiLo' },
  { id: 'leakedfirst', label: 'Leaked First' },
  { id: 'beatcredit', label: 'Beat Credit' },
  { id: 'buyin', label: 'Buy-In' },
  { id: 'tierlist', label: 'Tier List' },
]

/** The games in the tab, as a pill row. Sits above each game's hero - the
 *  corner controls own the very top of the pane, so this is the first thing in
 *  the scroll flow rather than another floating layer to dodge them. */
export function GameSwitcher({ current }: { current: GameId }): JSX.Element {
  const { setActiveView } = useStorePick('setActiveView')
  const isMobile = useIsMobile()
  // Whichever game is on screen is the one the Games tab reopens on.
  useEffect(() => { rememberTabView(current) }, [current])
  const here = useRef<HTMLButtonElement>(null)
  // Not scrollIntoView: that would scroll the page's own boxes sideways too.
  useLayoutEffect(() => {
    const tab = here.current
    const row = tab?.closest<HTMLElement>('.scroll-row')
    if (tab && row) row.scrollLeft += tab.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - tab.offsetWidth) / 2
  }, [])
  // Phones: eight games are too many for the iOS segmented control (it is
  // for two to four), so they get a row of chips that scrolls sideways.
  if (isMobile) {
    return (
      <div className="flex gap-1.5 mb-6 -mx-4 px-4 overflow-x-auto no-scrollbar" data-native-wheel>
        {GAMES.map((g) => (
          <button
            key={g.id}
            onClick={() => setActiveView(g.id)}
            aria-pressed={current === g.id}
            className={`shrink-0 h-8 px-3.5 rounded-full whitespace-nowrap text-footnote transition-opacity ${
              current === g.id
                ? 'bg-accent text-white font-semibold'
                : 'glass-track text-text-primary font-medium active:opacity-60'
            }`}
          >
            {g.label}
          </button>
        ))}
      </div>
    )
  }
  return (
    // The row scrolls sideways where the games don't fit, between the page's
    // corner buttons, and centers once they do.
    <ScrollRow className="flex mb-5 mx-[7.75rem]">
      <div className="glass-seg glass-specular shrink-0 mx-auto">
        {GAMES.map((g) => (
          <button
            key={g.id}
            ref={current === g.id ? here : undefined}
            onClick={() => setActiveView(g.id)}
            className={`px-3.5 py-1.5 rounded-full whitespace-nowrap text-[10px] font-bold uppercase tracking-[0.18em] transition-colors ${
              current === g.id
                ? 'bg-accent text-white'
                : 'text-text-muted hover:text-text-primary'
            }`}
          >
            {g.label}
          </button>
        ))}
      </div>
    </ScrollRow>
  )
}

/** A game page's corners: back on the left, its own buttons on the right. The
 *  hero owns the middle, so they sit out of its way. */
export function GameCorners({ current, children }: { current: GameId; children?: ReactNode }): JSX.Element {
  const { setActiveView, goBack } = useStorePick('setActiveView', 'goBack')
  // From another game, back goes to the page all of them hang off.
  return (
    <>
      <div className="absolute top-4 left-4 z-20">
        <button
          onClick={() => goBack(current === 'games' ? 'home' : 'games', GAMES.map((g) => g.id).filter((id) => id !== 'games'))}
          title="Back"
          aria-label="Back"
          className="p-2.5 rounded-xl text-text-muted hover:text-text-primary hover:bg-[var(--fill)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          <ChevronLeft size={22} />
        </button>
      </div>
      {children && (
        <div className="absolute top-4 right-4 z-20 flex items-center gap-1.5">{children}</div>
      )}
    </>
  )
}

/** Starfield + a wash of the accent behind the card. Built from gradients
 *  rather than an image so it inherits whatever skin is active instead of
 *  fighting it. */
export function GameBackdrop(): JSX.Element {
  return (
    <>
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none opacity-[0.5]"
        style={{
          backgroundImage: [
            'radial-gradient(1px 1px at 18% 24%, var(--text-muted), transparent)',
            'radial-gradient(1px 1px at 73% 12%, var(--text-muted), transparent)',
            'radial-gradient(1px 1px at 41% 67%, var(--text-muted), transparent)',
            'radial-gradient(1px 1px at 89% 58%, var(--text-muted), transparent)',
            'radial-gradient(1px 1px at 8% 82%, var(--text-muted), transparent)',
            'radial-gradient(1px 1px at 57% 91%, var(--text-muted), transparent)',
          ].join(','),
          backgroundSize: '220px 220px',
        }}
      />
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 h-80 pointer-events-none"
        style={{ background: 'radial-gradient(60% 100% at 50% 0%, color-mix(in srgb, var(--accent) 14%, transparent), transparent)' }}
      />
    </>
  )
}

// ─── Settings-panel primitives ────────────────────────────────────────────────

export function Field({ label, hint, children }: {
  label: string; hint?: string; children: React.ReactNode
}): JSX.Element {
  return (
    <div className="py-3 border-b border-[var(--separator)] md:border-[var(--border)] last:border-b-0">
      <div className="flex items-center gap-3">
        <div className="min-w-0">
          <div className="text-body md:text-sm md:tracking-normal text-text-primary md:font-medium">{label}</div>
          {hint && <div className="text-footnote md:text-xs md:tracking-normal text-text-muted mt-0.5">{hint}</div>}
        </div>
        <div className="ml-auto shrink-0">{children}</div>
      </div>
    </div>
  )
}

export function Segmented<T extends string>({ options, value, onChange }: {
  options: { id: T; label: string }[]
  value: T
  onChange: (v: T) => void
}): JSX.Element {
  return (
    // Phones: an iOS segmented capsule (raised thumb, no accent fill);
    // desktop keeps its bordered accent toggle.
    <div className="flex p-0.5 md:p-0 rounded-full md:rounded-lg bg-[var(--fill)] md:bg-transparent md:border md:border-[var(--border)] overflow-hidden">
      {options.map((o) => (
        <button
          key={o.id}
          onClick={() => onChange(o.id)}
          className={`px-3.5 md:px-2.5 py-1.5 md:py-1 rounded-full md:rounded-none text-footnote md:text-xs md:tracking-normal font-semibold transition-colors ${
            value === o.id
              ? 'bg-[var(--control-thumb)] text-text-primary shadow-[0_3px_8px_rgb(0_0_0/0.12)] md:shadow-none md:bg-accent md:text-white'
              : 'text-text-secondary md:text-text-muted hover:text-text-primary'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export const numberInput = 'w-16 h-9 md:h-8 px-2.5 md:px-2 rounded-[10px] md:rounded-lg bg-[var(--fill)] md:bg-[var(--surface-overlay)] border border-transparent md:border-[var(--border)] text-body md:text-sm md:tracking-normal text-text-primary text-right focus:outline-none focus:border-accent/50'
