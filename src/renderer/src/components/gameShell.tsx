// Shared furniture for the Games tab - the pieces Heardle and Wordle both draw
// so the two read as one tab rather than two apps that happen to sit together.
//
// The tab holds one view per game (see App's routing) instead of a wrapper that
// swaps children: each game owns a full-page layout with its own corner
// controls, and nesting those under a shared chrome bar meant two rows of
// chrome doing the same job.
import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'
import { useStorePick } from '../store/useStore'
import { rememberTabView } from '../lib/navItems'
import { useIsMobile } from '../hooks/useIsMobile'
import ScrollRow from './ScrollRow'
import { ELECTRON_TITLEBAR_CLEARANCE_Y, IS_ELECTRON } from '../lib/platform'
import type { ViewType } from '../types'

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
  const { setActiveView, navStyle, sidebarPosition, autoHideNav } = useStorePick('setActiveView', 'navStyle', 'sidebarPosition', 'autoHideNav')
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
  // A visible floating nav pill on the top edge is centred over this row, so
  // drop the row below it. (Mobile has no pill; its caller already offsets.)
  const belowPill = !isMobile && navStyle === 'pill' && sidebarPosition === 'top' && !autoHideNav
  return (
    // The row scrolls sideways where the games don't fit, between the page's
    // corner buttons, and centers once they do.
    <ScrollRow className={`flex mb-5 ${isMobile ? '-mx-4 px-4' : 'mx-[7.75rem]'} ${belowPill ? 'mt-14' : ''}`}>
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
 *  hero owns the middle, so they sit out of its way. On desktop the right-hand
 *  ones go below the window's own buttons, which are in that same corner. */
export function GameCorners({ current, children }: { current: GameId; children?: ReactNode }): JSX.Element {
  const { setActiveView, goBack, appMenuPosition } = useStorePick('setActiveView', 'goBack', 'appMenuPosition')
  // From another game, back goes to the page all of them hang off.
  // no-drag keeps Electron's title strip from swallowing the clicks.
  const noDrag = { WebkitAppRegion: 'no-drag' } as CSSProperties
  return (
    <>
      <div className="absolute top-4 left-4 z-20" style={noDrag}>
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
        <div
          className="absolute right-4 z-20 flex items-center gap-1.5"
          style={{ ...noDrag, top: IS_ELECTRON && appMenuPosition !== 'title-bar' ? ELECTRON_TITLEBAR_CLEARANCE_Y : 16 }}
        >
          {children}
        </div>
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
    <div className="py-3 border-b border-[var(--border)] last:border-b-0">
      <div className="flex items-center gap-3">
        <div className="min-w-0">
          <div className="text-sm text-text-primary font-medium">{label}</div>
          {hint && <div className="text-xs text-text-muted mt-0.5">{hint}</div>}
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
    <div className="flex rounded-lg border border-[var(--border)] overflow-hidden">
      {options.map((o) => (
        <button
          key={o.id}
          onClick={() => onChange(o.id)}
          className={`px-2.5 py-1 text-xs font-semibold transition-colors ${
            value === o.id ? 'bg-accent text-white' : 'text-text-muted hover:text-text-primary'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export const numberInput = 'w-16 h-8 px-2 rounded-lg bg-[var(--surface-overlay)] border border-[var(--border)] text-sm text-text-primary text-right focus:outline-none focus:border-accent/50'
