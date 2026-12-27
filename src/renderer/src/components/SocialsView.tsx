import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { SkeletonCards } from './Skeletons'
import { lastThenFresh } from '../lib/apiClient'
import { Cloud, ExternalLink, Facebook, Globe, HeartHandshake, Instagram, Music2, RefreshCw, Youtube, Disc3 } from 'lucide-react'
import { useStorePick } from '../store/useStore'
import { errorMessage } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import {
  followersNote, formatFollowerCount, getSocials, PLATFORM_LABELS, refreshSocials, socialAgoText, updateSocialAccount,
  type SocialAccount, type SocialPlatform, type SocialPost, type SocialsPage,
} from '../lib/socialsApi'
import { GlassSegmented } from './GlassSegmented'
import { Segmented } from './mobile/Segmented'
import { useIsMobile } from '../hooks/useIsMobile'
import { glassPillButton } from './glassControls'
import { LoreShell } from './LoreShell'
import { useKept } from '../hooks/useKept'

// Official socials (backend docs/37-lore-and-socials.md): Juice WRLD's
// accounts, run by his estate, and the Live Free 999 foundation's, with the
// follower count each platform shows publicly and the newest posts from the
// feeds that need no login (YouTube, SoundCloud). Everything opens outside.

/** X's mark; lucide still draws the old bird. */
function XLogo({ size }: { size: number }): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  )
}

const ICONS: Record<SocialPlatform, (size: number) => ReactNode> = {
  youtube: (s) => <Youtube size={s} />,
  instagram: (s) => <Instagram size={s} />,
  x: (s) => <XLogo size={s} />,
  tiktok: (s) => <Music2 size={s} />,
  soundcloud: (s) => <Cloud size={s} />,
  spotify: (s) => <Disc3 size={s} />,
  apple_music: (s) => <Music2 size={s} />,
  facebook: (s) => <Facebook size={s} />,
  website: (s) => <Globe size={s} />,
}

const handleText = (a: SocialAccount): string => {
  if (!a.handle) return PLATFORM_LABELS[a.platform]
  if (a.platform === 'website' || a.platform === 'spotify' || a.platform === 'facebook' || a.handle.startsWith('@')) return a.handle
  return `@${a.handle}`
}

function CountEditor({ account, onSaved }: { account: SocialAccount; onSaved: (a: SocialAccount) => void }): JSX.Element {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(account.followers?.toString() ?? '')
  const [saving, setSaving] = useState(false)
  if (!open) {
    return <button onClick={(e) => { e.preventDefault(); setOpen(true) }} className="text-[11px] text-text-muted hover:text-text-primary underline-offset-2 hover:underline">Set count</button>
  }
  const save = async (): Promise<void> => {
    const n = value.trim() === '' ? null : Number(value.replace(/[,\s]/g, ''))
    if (n !== null && (!Number.isFinite(n) || n < 0)) { showAppToast('Enter a whole number, or leave it empty to clear it.'); return }
    setSaving(true)
    try {
      onSaved(await updateSocialAccount(account.id, { followers: n === null ? null : Math.round(n) }))
      setOpen(false)
    } catch (e) {
      showAppToast(errorMessage(e, "Couldn't save the count"))
    } finally {
      setSaving(false)
    }
  }
  return (
    <span className="flex items-center gap-1.5" onClick={(e) => e.preventDefault()}>
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') void save(); if (e.key === 'Escape') setOpen(false) }}
        inputMode="numeric"
        placeholder="Followers"
        aria-label={`Follower count for ${PLATFORM_LABELS[account.platform]}`}
        autoFocus
        className="w-28 rounded-lg bg-[var(--fill)] px-2 py-1 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/40"
      />
      <button onClick={() => void save()} disabled={saving} className="text-[11px] text-accent hover:underline">{saving ? 'Saving…' : 'Save'}</button>
      <button onClick={() => setOpen(false)} disabled={saving} className="text-[11px] text-text-muted hover:underline">Cancel</button>
    </span>
  )
}

function AccountCard({ a, admin, now, onSaved }: { a: SocialAccount; admin: boolean; now: number; onSaved: (a: SocialAccount) => void }): JSX.Element {
  const note = followersNote(a, now)
  return (
    <a
      href={a.url}
      target="_blank"
      rel="noopener noreferrer"
      className={`glass-card relative rounded-2xl p-4 flex flex-col gap-3 hover:bg-[var(--fill)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${a.active === false ? 'opacity-50' : ''}`}
    >
      <span className="flex items-center gap-3 min-w-0">
        <span className="w-10 h-10 rounded-xl bg-[var(--fill-strong)] text-text-primary flex items-center justify-center shrink-0">{ICONS[a.platform](20)}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-text-primary truncate">{PLATFORM_LABELS[a.platform]}</span>
          <span className="block text-xs text-text-muted truncate">{handleText(a)}</span>
        </span>
        <ExternalLink size={14} className="text-text-muted shrink-0" />
      </span>
      {a.followers != null ? (
        <span className="block">
          <span className="block text-2xl font-bold text-text-primary tabular-nums leading-tight">
            {a.followers_approx && <span className="text-base font-semibold text-text-muted mr-1">about</span>}
            {formatFollowerCount(a.followers, a.followers_approx)}
          </span>
          <span className="block text-[11px] text-text-muted leading-snug mt-0.5">{note}</span>
        </span>
      ) : (
        <span className="block text-xs text-text-muted">{a.platform === 'website' ? 'Help, events and ways to give.' : 'No public count to show here.'}</span>
      )}
      {admin && (
        <span className="flex flex-col gap-1 border-t border-[var(--border)] pt-2" onClick={(e) => e.preventDefault()}>
          <CountEditor account={a} onSaved={onSaved} />
          {a.refresh_error && <span className="text-[11px] text-red-400 break-words">Last refresh: {a.refresh_error}</span>}
          {a.refreshed_at && <span className="text-[11px] text-text-muted">Checked {socialAgoText(a.refreshed_at, now)}</span>}
        </span>
      )}
    </a>
  )
}

function PostCard({ p, account, now }: { p: SocialPost; account?: SocialAccount; now: number }): JSX.Element {
  const [broken, setBroken] = useState(false)
  return (
    <a
      href={p.url}
      target="_blank"
      rel="noopener noreferrer"
      className="glass-card relative rounded-2xl overflow-hidden flex flex-col hover:bg-[var(--fill)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      <span className="block aspect-video bg-[var(--fill-strong)] overflow-hidden">
        {p.thumbnail && !broken ? (
          <img src={p.thumbnail} alt="" loading="lazy" onError={() => setBroken(true)} className="w-full h-full object-cover" />
        ) : (
          <span className="w-full h-full flex items-center justify-center text-text-muted">{ICONS[p.platform](28)}</span>
        )}
      </span>
      <span className="p-3 flex flex-col gap-1 min-w-0">
        <span className="text-sm text-text-primary font-medium leading-snug line-clamp-2">{p.title || 'Untitled post'}</span>
        <span className="flex items-center gap-1.5 text-[11px] text-text-muted">
          {ICONS[p.platform](12)}
          <span className="truncate">{account?.label || PLATFORM_LABELS[p.platform]} · {socialAgoText(p.posted_at, now)}</span>
        </span>
      </span>
    </a>
  )
}

type Filter = 'all' | SocialPlatform

export default function SocialsView(): JSX.Element {
  const { account } = useStorePick('account')
  const admin = !!account?.is_administrator
  const mobile = useIsMobile()
  const [data, setData] = useState<SocialsPage | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [turn, setTurn] = useState(0)
  const [filter, setFilter] = useKept<Filter>('socials.filter', 'all')
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const ctrl = new AbortController()
    setLoading(true)
    lastThenFresh((signal) => getSocials(undefined, signal), ctrl.signal, (d) => { setData(d); setError(''); setNow(Date.now()) })
      .catch((e) => { if (!ctrl.signal.aborted) setError(errorMessage(e, "Couldn't load the socials")) })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false) })
    return () => ctrl.abort()
  }, [turn, admin])

  // Keep "updated 3 minutes ago" honest while the page stays open.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [])

  const byId = useMemo(() => new Map((data?.accounts ?? []).map((a) => [a.id, a])), [data])
  const artist = (data?.accounts ?? []).filter((a) => a.group === 'artist')
  const foundation = (data?.accounts ?? []).filter((a) => a.group === 'foundation')
  const postPlatforms = useMemo(() => [...new Set((data?.posts ?? []).map((p) => p.platform))], [data])
  const filters = useMemo(() => [
    { value: 'all' as Filter, label: 'All' },
    ...postPlatforms.map((p) => ({ value: p as Filter, label: PLATFORM_LABELS[p] })),
  ], [postPlatforms])
  const posts = (data?.posts ?? []).filter((p) => filter === 'all' || p.platform === filter)

  const saved = (a: SocialAccount): void => setData((d) => d && { ...d, accounts: d.accounts.map((x) => (x.id === a.id ? a : x)) })

  const refresh = async (): Promise<void> => {
    setRefreshing(true)
    try {
      const r = await refreshSocials()
      showAppToast(`Refreshed: ${r.posts_read} posts read.`, { tone: 'info' })
      setTurn((t) => t + 1)
    } catch (e) {
      showAppToast(errorMessage(e, "Couldn't refresh"))
    } finally {
      setRefreshing(false)
    }
  }

  const grid = 'grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'

  return (
    <LoreShell
      view="socials"
      title="Official socials"
      subtitle="Juice WRLD's accounts, run by his estate, and the Live Free 999 foundation's. Counts are what each platform shows publicly."
      actions={(
        <>
          {admin && (
            <button onClick={() => void refresh()} disabled={refreshing} className={glassPillButton(false)} title="Read every feed and count now">
              <RefreshCw size={14} className={refreshing ? 'animate-spin motion-reduce:animate-none' : ''} /> {!mobile && 'Refresh feeds'}
            </button>
          )}
          <button onClick={() => setTurn((t) => t + 1)} disabled={loading} className={glassPillButton(false)} title="Reload" aria-label="Reload">
            <RefreshCw size={14} className={loading && !refreshing ? 'animate-spin motion-reduce:animate-none' : ''} />
          </button>
        </>
      )}
    >
      <div>
        {error && !data ? (
          <div className="text-center py-16">
            <p className="text-text-muted text-sm mb-3">{error}</p>
            <button onClick={() => setTurn((t) => t + 1)} className={glassPillButton(false)}>Try again</button>
          </div>
        ) : !data ? (
          <SkeletonCards min="15rem" height={148} />
        ) : (
          <>
            <section className="mb-8">
              <h2 className="text-text-primary text-base font-semibold mb-3">Juice WRLD</h2>
              <div className={grid}>{artist.map((a) => <AccountCard key={a.id} a={a} admin={admin} now={now} onSaved={saved} />)}</div>
            </section>

            {foundation.length > 0 && (
              <section className="mb-8">
                <h2 className="text-text-primary text-base font-semibold mb-1 flex items-center gap-2"><HeartHandshake size={16} className="text-accent" /> Live Free 999</h2>
                <p className="text-text-muted text-xs mb-3 max-w-2xl">
                  The foundation his mother started in his name, for young people dealing with addiction, anxiety and depression.
                  If you need someone now, in the US call or text <a href="tel:988" className="text-accent hover:underline">988</a>; elsewhere,{' '}
                  <a href="https://findahelpline.com/" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">findahelpline.com</a>.
                </p>
                <div className={grid}>{foundation.map((a) => <AccountCard key={a.id} a={a} admin={admin} now={now} onSaved={saved} />)}</div>
              </section>
            )}

            <section>
              <div className="flex flex-wrap items-center gap-3 mb-3">
                <h2 className="text-text-primary text-base font-semibold">Latest posts</h2>
                {filters.length > 2 && (mobile && filters.length <= 4
                  ? <div className="w-full"><Segmented options={filters} value={filter} onChange={setFilter} /></div>
                  : <GlassSegmented options={filters} value={filter} onChange={setFilter} ariaLabel="Platform" />)}
              </div>
              {posts.length === 0 ? (
                <p className="text-text-muted text-sm py-8">No posts yet. Feeds are read every few hours.</p>
              ) : (
                <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
                  {posts.map((p) => <PostCard key={p.id} p={p} account={byId.get(p.account)} now={now} />)}
                </div>
              )}
              <p className="text-[11px] text-text-muted mt-3">Instagram, X and Facebook posts aren&apos;t shown: those platforms have no public feed. Open the accounts above to see them.</p>
            </section>
          </>
        )}
      </div>
    </LoreShell>
  )
}
