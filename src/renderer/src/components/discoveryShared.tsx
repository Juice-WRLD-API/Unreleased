import { useState, type ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import { useIsMobile } from '../hooks/useIsMobile'
import { BackButton, CompactBar, LargeTitle, LARGE_TITLE_COLLAPSE, useScrolledPast } from './mobile/NavBar'
import { showAppToast } from '../lib/appToast'
import { errorMessage } from '../lib/format'
import { loadAllSongs, songToTrack } from '../lib/juicewrldApi'
import { personImageUrl, ROLE_LABELS, type PersonRole } from '../lib/discoveryApi'
import type { ViewType } from '../types'

// Pieces the discovery pages share: People, Collaborations, Catalogue stats.

export function compact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`
  if (n >= 10_000) return `${Math.round(n / 1000)}K`
  return n.toLocaleString()
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`
}

/** The scroller and header every discovery page uses. Phones get the
 *  compact bar over a large title, like the other pushed screens; these views
 *  are on MOBILE_SCROLL_UNDER and MOBILE_BLEED_TOP in App, so the frame pads
 *  for the dock and the status bar itself. */
export function DiscoveryPage({ view, title, subtitle, onBack, actions, children, wide = false }: {
  view: ViewType
  title: string
  subtitle?: ReactNode
  /** Defaults to the previous view (Home when there is none). */
  onBack?: () => void
  actions?: ReactNode
  children: ReactNode
  wide?: boolean
}): JSX.Element {
  const { setActiveView, previousView } = useStorePick('setActiveView', 'previousView')
  const back = onBack ?? (() => setActiveView(previousView && previousView !== view ? previousView : 'home'))
  const mobile = useIsMobile()
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null)
  const collapsed = useScrolledPast(mobile ? scrollEl : null, LARGE_TITLE_COLLAPSE)
  if (mobile) {
    return (
      <div className="relative flex-1 flex flex-col min-h-0 overflow-hidden">
        <CompactBar title={title} shown={collapsed} leading={<BackButton onClick={back} />} trailing={actions} />
        <div ref={setScrollEl} className="flex-1 min-h-0 overflow-y-auto overscroll-contain pb-dock">
          <LargeTitle title={title} inset="bar" />
          {subtitle && <p className="px-4 -mt-1 mb-3 text-subhead text-text-secondary">{subtitle}</p>}
          <div className="px-4 pb-8">{children}</div>
        </div>
      </div>
    )
  }
  return (
    <div className="flex-1 min-h-0 overflow-y-auto pb-player">
      <div className={`w-full ${wide ? 'max-w-7xl' : 'max-w-6xl'} mx-auto px-4 md:px-6 pt-6 pb-12`}>
        <div className="flex items-center gap-3 mb-1 min-w-0">
          <button
            onClick={back}
            title="Back"
            aria-label="Back"
            className="p-1 -ml-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-overlay transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <ChevronLeft size={18} />
          </button>
          <h1 className="text-text-primary text-xl font-bold truncate min-w-0">{title}</h1>
          {actions && <div className="ml-auto flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
        {subtitle && <p className="text-text-muted text-sm mb-5 md:ml-8">{subtitle}</p>}
        {children}
      </div>
    </div>
  )
}

function initials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase()
}

/** A person's picture, or their initials on a tint picked from the name. */
export function PersonAvatar({ name, image, size = 40 }: { name: string; image?: string; size?: number }): JSX.Element {
  const url = personImageUrl(image)
  let hue = 0
  for (const ch of name) hue = (hue * 31 + ch.charCodeAt(0)) % 360
  return (
    <span
      className="relative shrink-0 rounded-full overflow-hidden flex items-center justify-center font-semibold text-white select-none"
      style={{ width: size, height: size, fontSize: Math.max(10, size * 0.36), background: `hsl(${hue} 45% 42%)` }}
      aria-hidden
    >
      {initials(name)}
      {url && <img src={url} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none' }} />}
    </span>
  )
}

export function RoleChip({ role, count }: { role: PersonRole; count?: number }): JSX.Element {
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--fill)] text-[11px] text-text-secondary whitespace-nowrap">
      {ROLE_LABELS[role]}{count != null && <span className="tabular-nums text-text-muted">{count}</span>}
    </span>
  )
}

/** Plays catalogue songs by internal id, in the order given, starting at
 *  `startId` (the first playable one otherwise). Songs with no audio are
 *  skipped. */
export async function playSongIds(ids: number[], startId?: number): Promise<void> {
  try {
    const all = await loadAllSongs()
    const byId = new Map(all.map((s) => [s.id, s]))
    const tracks = ids.map((id) => byId.get(id)).filter((s) => !!s?.path).map((s) => songToTrack(s!))
    if (!tracks.length) { showAppToast('None of these songs have audio', { tone: 'error' }); return }
    const start = (startId != null && tracks.find((t) => t.id === `jw-${startId}`)) || tracks[0]
    useStore.getState().playTrack(start, tracks)
  } catch (e) {
    showAppToast(errorMessage(e, "Couldn't load the songs"), { tone: 'error' })
  }
}

export function EmptyNote({ icon, children }: { icon: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <div className="text-center py-16">
      <div className="mx-auto text-text-muted mb-3 w-fit">{icon}</div>
      <p className="text-text-muted text-sm max-w-md mx-auto">{children}</p>
    </div>
  )
}
