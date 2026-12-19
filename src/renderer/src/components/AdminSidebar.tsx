// The admin console's navigation: a glass pane down the left, sections
// grouped into Review (queues people are waiting on), Manage and System,
// with pending counts on the queues. Collapses to icons below `lg`.
import type { ReactNode } from 'react'
import {
  BarChart2, Bot, Captions, Clock, FileCheck, FilePen, Film, Flag, FlaskConical, FolderSync, Heart,
  Image as ImageIcon, AudioLines, KeyRound, MessageSquare, Newspaper, Radio, ScrollText, Server, ShieldBan, UserCheck, Users, Clapperboard, Video, Contact, HandCoins, Link2, MessageSquareQuote, BookOpenText,
  type LucideIcon,
} from 'lucide-react'
import type { AdminNavItem, AdminTab } from '../hooks/useAdminQueue'

const ICONS: Partial<Record<AdminTab, LucideIcon>> = {
  proposals: FilePen,
  'cover-art': ImageIcon,
  'community-edits': AudioLines,
  'lore-suggestions': BookOpenText,
  'comp-proposals': FileCheck,
  'comp-replace': FolderSync,
  applications: UserCheck,
  reports: Flag,
  feedback: MessageSquare,
  users: Users,
  stats: BarChart2,
  channels: Radio,
  'news-channels': Newspaper,
  eras: Clock,
  'cdn-nodes': Server,
  beta: FlaskConical,
  lyrics: Captions,
  thanks: Heart,
  'wrld-footage': Film,
  'footage-proposals': Clapperboard,
  'group-buys': HandCoins,
  'ip-blocklist': ShieldBan,
  'song-links': Link2,
  annotations: MessageSquareQuote,
  'person-fixes': Contact,
  'api-keys': KeyRound,
  'support-bot': Bot,
  'snippet-fixes': Clapperboard,
  'cover-fixes': ImageIcon,
  'footage-submissions': Video,
  logs: ScrollText,
}

// A tab missing from every group (a new one) lands in System.
const GROUPS: { label: string; ids: AdminTab[] }[] = [
  { label: 'Review', ids: ['proposals', 'cover-art', 'community-edits', 'footage-submissions', 'lore-suggestions', 'comp-proposals', 'group-buys', 'song-links', 'annotations', 'person-fixes', 'snippet-fixes', 'cover-fixes', 'footage-proposals', 'applications', 'reports', 'feedback'] },
  { label: 'Manage', ids: ['users', 'channels', 'news-channels', 'eras', 'comp-replace', 'beta', 'thanks', 'wrld-footage'] },
  { label: 'System', ids: ['stats', 'cdn-nodes', 'lyrics', 'ip-blocklist', 'api-keys', 'support-bot', 'logs'] },
]

export function adminTabIcon(id: AdminTab): LucideIcon {
  return ICONS[id] ?? ScrollText
}

export default function AdminSidebar({ nav, tab, onSelect, title, subtitle, leading, trailing }: {
  nav: AdminNavItem[]
  tab: AdminTab
  onSelect: (t: AdminTab) => void
  title: string
  subtitle?: string | null
  /** Back / Dock / Dashboard, before the title. */
  leading?: ReactNode
  /** Pop-out, after the title. */
  trailing?: ReactNode
}): JSX.Element {
  const grouped = new Set(GROUPS.flatMap(g => g.ids))
  const groups = GROUPS.map((g, i) => ({
    label: g.label,
    items: [
      ...g.ids.map(id => nav.find(n => n.id === id)).filter((n): n is AdminNavItem => !!n),
      ...(i === GROUPS.length - 1 ? nav.filter(n => !grouped.has(n.id)) : []),
    ],
  })).filter(g => g.items.length > 0)
  const waiting = nav.reduce((sum, n) => sum + (n.badge ?? 0), 0)

  return (
    <aside className="shrink-0 w-[60px] lg:w-60 my-3 ml-3 glass-pane rounded-2xl flex flex-col overflow-hidden">
      <div className="shrink-0 flex items-center gap-1 px-2 lg:px-3 pt-3 pb-2">
        {leading}
        <div className="hidden lg:block min-w-0 flex-1 px-1">
          <p className="text-sm font-bold text-text-primary truncate">{title}</p>
          <p className="text-[11px] text-text-muted truncate">
            {waiting > 0 ? `${waiting} waiting for review` : subtitle || 'All caught up'}
          </p>
        </div>
        <div className="hidden lg:flex">{trailing}</div>
      </div>

      <nav className="flex-1 overflow-y-auto px-2 pb-3 no-scrollbar">
        {groups.map((g, gi) => (
          <div key={g.label}>
            <p className="hidden lg:block px-2.5 pt-4 pb-1.5 text-[10px] font-bold uppercase tracking-widest text-text-muted">{g.label}</p>
            {gi > 0 && <div className="lg:hidden mx-2 my-2 h-px bg-[var(--border)]" />}
            <div className="flex flex-col gap-0.5">
              {g.items.map(item => {
                const Icon = adminTabIcon(item.id)
                const on = item.id === tab
                return (
                  <button key={item.id} onClick={() => onSelect(item.id)} title={item.label}
                    aria-current={on ? 'page' : undefined}
                    className={`relative w-full flex items-center justify-center lg:justify-start gap-2.5 h-9 px-2.5 rounded-xl text-[13px] transition-colors ${
                      on ? 'bg-accent/15 text-accent font-semibold' : 'text-text-secondary hover:bg-[var(--fill)] hover:text-text-primary'
                    }`}>
                    <Icon size={16} className="shrink-0" />
                    <span className="hidden lg:block flex-1 min-w-0 truncate text-left">{item.label}</span>
                    {!!item.badge && (
                      <>
                        <span className={`hidden lg:inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-bold tabular-nums ${
                          on ? 'bg-accent text-white' : 'bg-accent/20 text-accent'
                        }`}>{item.badge}</span>
                        <span className="lg:hidden absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-accent" />
                      </>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </nav>
    </aside>
  )
}
