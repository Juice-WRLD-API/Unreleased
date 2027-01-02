import { memo, useEffect, useMemo, useState } from 'react'
import { SkeletonCards } from './Skeletons'
import { lastThenFresh } from '../lib/apiClient'
import { Contact, Pencil, Play, RefreshCw, Search, UserPlus, X } from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import { useIsMobile } from '../hooks/useIsMobile'
import { errorMessage } from '../lib/format'
import { CATEGORY_LABELS } from '../lib/juicewrldApi'
import { listEras, loadEraFullNames } from '../lib/eras'
import { canPropose, trackIdToSongId } from '../lib/userApi'
import { useCanManage } from '../hooks/useChannelRoles'
import {
  getPeople, getPerson, PEOPLE_SORT_LABELS, PEOPLE_SORTS, PERSON_ROLES, ROLE_PLURALS,
  type PeopleSort, type PersonDetail, type PersonRole, type PersonSummary,
  type PeoplePage,
} from '../lib/discoveryApi'
import { openPerson } from '../lib/peopleNav'
import { GlassSegmented } from './GlassSegmented'
import { GLASS_SEARCH, GLASS_SEARCH_WRAP, glassPillButton } from './glassControls'
import ThemedSelect from './ThemedSelect'
import { LoadMoreSentinel } from './LoadMoreSentinel'
import PersonEditor from './PersonEditor'
import { compact, DiscoveryPage, EmptyNote, PersonAvatar, playSongIds, plural, RoleChip } from './discoveryShared'
import { useKept, useOnChange } from '../hooks/useKept'
import { nav } from '../lib/navHistory'

// People: everyone credited on the catalogue (producers, engineers, featured
// artists, leakers, cover artists), from the backend's people index
// (docs/36-discovery.md). The list pages 60 at a time; /people/<slug> shows
// one person with their songs by era. The open person lives in the store
// (peopleSlug) so the desktop app, which has no address bar, keeps it too.

type RoleFilter = '' | PersonRole
const ROLE_OPTIONS: { value: RoleFilter; label: string }[] = [
  { value: '', label: 'Everyone' },
  ...PERSON_ROLES.map((r) => ({ value: r as RoleFilter, label: ROLE_PLURALS[r] })),
]

function slugFromPath(): string | null {
  const m = window.location.pathname.match(/^\/people\/([^/]+)\/?$/)
  return m ? decodeURIComponent(m[1]) : null
}

// Kept from rendering again as more pages load under it.
const PersonRow = memo(function PersonRow({ person: p }: { person: PersonSummary }): JSX.Element {
  return (
    <button
      onClick={() => openPerson(p.slug)}
      className="w-full grid grid-cols-[minmax(0,2fr)_minmax(0,2fr)_80px_80px_90px_minmax(0,1.6fr)] gap-3 items-center px-4 py-2 text-left text-sm border-b border-[var(--border)] last:border-b-0 hover:bg-[var(--fill)] transition-colors"
    >
      <span className="min-w-0 flex items-center gap-2.5">
        <PersonAvatar name={p.name} image={p.image_path} size={28} />
        <span className="truncate text-text-primary font-medium">{p.name}</span>
      </span>
      <span className="min-w-0 flex gap-1 overflow-hidden [mask-image:linear-gradient(to_right,#000_calc(100%-1rem),transparent)]">
        {p.roles.slice(0, 3).map((r) => <RoleChip key={r} role={r} count={p.role_counts[r]} />)}
      </span>
      <span className="text-right tabular-nums text-text-primary">{p.song_count.toLocaleString()}</span>
      <span className="text-right tabular-nums text-text-secondary">{p.released_count.toLocaleString()}</span>
      <span className="text-right tabular-nums text-text-secondary">{compact(p.play_count)}</span>
      <span className="truncate text-xs text-text-muted pl-4" title={p.eras.join(', ')}>{p.eras.join(', ')}</span>
    </button>
  )
})

function PeopleList(): JSX.Element {
  const canManage = useCanManage()
  const mobile = useIsMobile()
  const [q, setQ] = useKept('people.q', '')
  const [debounced, setDebounced] = useKept('people.debounced', '')
  const [role, setRole] = useKept<RoleFilter>('people.role', '')
  const [era, setEra] = useKept('people.era', '')
  const [sort, setSort] = useKept<PeopleSort>('people.sort', 'songs')
  // What the rows on hand are for, so coming back to them doesn't load them again.
  const [loaded, setLoaded] = useKept('people.loaded', '')
  const [rows, setRows] = useKept<PersonSummary[] | null>('people.rows', null)
  const [count, setCount] = useKept('people.count', 0)
  const [page, setPage] = useKept('people.page', 1)
  const [more, setMore] = useKept('people.more', false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [turn, setTurn] = useState(0)
  const [eras, setEras] = useState<string[]>(() => listEras().map((e) => e.name))
  const [adding, setAdding] = useState(false)

  useEffect(() => { loadEraFullNames().then(() => setEras(listEras().map((e) => e.name)), () => {}) }, [])
  useEffect(() => { const t = setTimeout(() => setDebounced(q), 250); return () => clearTimeout(t) }, [q])
  useOnChange(() => setPage(1), [debounced, role, era, sort, turn])

  useEffect(() => {
    const wanted = JSON.stringify([debounced, role, era, sort, page, turn])
    if (loaded === wanted) return
    const ctrl = new AbortController()
    setLoading(true)
    const load = (signal?: AbortSignal): Promise<PeoplePage> => getPeople({ q: debounced, role, era, sort, page, signal })
    const show = (res: PeoplePage): void => {
      setRows((prev) => (page === 1 || !prev ? res.results : [...prev, ...res.results]))
      setCount(res.count)
      setMore(!!res.next)
      setError('')
      setLoaded(wanted)
    }
    ;(page === 1 ? lastThenFresh(load, ctrl.signal, show, !!debounced) : load(ctrl.signal).then(show))
      .catch((e) => { if (!ctrl.signal.aborted) setError(errorMessage(e, "Couldn't load people")) })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false) })
    return () => ctrl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, role, era, sort, page, turn])

  const filtered = !!(debounced.trim() || role || era)

  return (
    <DiscoveryPage
      view="people"
      title="People"
      subtitle="Everyone credited on Juice's songs: producers, engineers, featured artists, leakers and cover artists."
      actions={(
        <>
          {canManage && (
            <button onClick={() => setAdding(true)} className={glassPillButton(false)} title="Add someone the credits don't name">
              <UserPlus size={14} /> Add
            </button>
          )}
          <button onClick={() => setTurn((t) => t + 1)} disabled={loading} className={glassPillButton(false)} title="Reload" aria-label="Reload">
            <RefreshCw size={14} className={loading ? 'animate-spin motion-reduce:animate-none' : ''} />
          </button>
        </>
      )}
    >
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className={`${GLASS_SEARCH_WRAP} flex-1 min-w-[200px]`}>
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" aria-label="Search people" className={`${GLASS_SEARCH} pl-9 pr-9`} />
          {q && (
            <button onClick={() => setQ('')} aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-text-muted hover:text-text-primary">
              <X size={13} />
            </button>
          )}
        </div>
        {mobile ? (
          <ThemedSelect
            value={role}
            onChange={(v) => setRole(v as RoleFilter)}
            options={ROLE_OPTIONS}
            className="glass-field glass-specular relative h-10 px-3.5 rounded-full text-xs text-text-primary min-w-[130px]"
          />
        ) : <GlassSegmented options={ROLE_OPTIONS} value={role} onChange={setRole} ariaLabel="Role" />}
        <ThemedSelect
          value={era}
          onChange={setEra}
          options={[{ value: '', label: 'Every era' }, ...eras.map((e) => ({ value: e, label: e }))]}
          className="glass-field glass-specular relative h-10 md:h-9 px-3.5 rounded-full text-xs text-text-primary min-w-[110px]"
        />
        <ThemedSelect
          value={sort}
          onChange={(v) => setSort(v as PeopleSort)}
          options={PEOPLE_SORTS.map((s) => ({ value: s, label: PEOPLE_SORT_LABELS[s] }))}
          className="glass-field glass-specular relative h-10 md:h-9 px-3.5 rounded-full text-xs text-text-primary min-w-[120px]"
        />
      </div>

      {error && !rows ? (
        <div className="text-center py-16">
          <p className="text-text-muted text-sm mb-3">{error}</p>
          <button onClick={() => setTurn((t) => t + 1)} className={glassPillButton(false)}>Try again</button>
        </div>
      ) : !rows ? (
        <SkeletonCards className="gap-2.5" min="17rem" height={74} />
      ) : rows.length === 0 ? (
        <EmptyNote icon={<Contact size={32} />}>{filtered ? 'Nobody matches.' : 'The people index is still being built. Check back in an hour.'}</EmptyNote>
      ) : mobile ? (
        <div className="space-y-2">
          {rows.map((p) => (
            <button key={p.slug} onClick={() => openPerson(p.slug)} className="glass-card relative w-full text-left rounded-2xl px-4 py-3 flex items-center gap-3">
              <PersonAvatar name={p.name} image={p.image_path} size={40} />
              <span className="min-w-0 flex-1">
                <span className="block text-text-primary text-sm font-semibold truncate">{p.name}</span>
                <span className="block text-xs text-text-muted truncate">
                  {p.roles.slice(0, 2).map((r) => ROLE_PLURALS[r].replace(/s$/, '')).join(', ')} · {plural(p.song_count, 'song')}
                </span>
              </span>
              <span className="text-xs text-text-muted tabular-nums shrink-0">{p.released_count} released</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="glass-pane rounded-2xl overflow-hidden">
          <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,2fr)_80px_80px_90px_minmax(0,1.6fr)] gap-3 px-4 py-2.5 border-b border-[var(--border)] text-[11px] font-medium text-text-muted">
            <span>Name</span><span>Credited as</span><span className="text-right">Songs</span><span className="text-right">Released</span><span className="text-right">Plays</span><span className="pl-4">Eras</span>
          </div>
          {rows.map((p) => <PersonRow key={p.slug} person={p} />)}
        </div>
      )}
      {rows && <LoadMoreSentinel hasMore={more} loading={loading} onVisible={() => { if (!loading) setPage((n) => n + 1) }} />}
      {rows && rows.length > 0 && <p className="text-[11px] text-text-muted mt-3">{rows.length} of {plural(count, 'person', 'people')} shown.</p>}
      {adding && <PersonEditor person={null} direct onClose={() => setAdding(false)} onSaved={(slug) => { if (slug) openPerson(slug) }} />}
    </DiscoveryPage>
  )
}

function PersonPage({ slug }: { slug: string }): JSX.Element {
  const { account, currentTrack, setInfoSongId, setPeopleSlug } = useStorePick('account', 'currentTrack', 'setInfoSongId', 'setPeopleSlug')
  const canManage = useCanManage()
  const mobile = useIsMobile()
  const mayPropose = canPropose(account)
  const [person, setPerson] = useState<PersonDetail | null>(null)
  const [error, setError] = useState('')
  const [turn, setTurn] = useState(0)
  const [editing, setEditing] = useState(false)
  const [bioOpen, setBioOpen] = useState(false)
  const [role, setRole] = useKept<RoleFilter>('person.role', '')

  useEffect(() => {
    const ctrl = new AbortController()
    setError('')
    setRole('')
    lastThenFresh((signal) => getPerson(slug, signal), ctrl.signal, setPerson)
      .catch((e) => { if (!ctrl.signal.aborted) setError(errorMessage(e, "Couldn't load this person")) })
    return () => ctrl.abort()
  }, [slug, turn])

  const eras = useMemo(() => (person?.eras_detail ?? [])
    .map((e) => ({ ...e, songs: role ? e.songs.filter((s) => s.roles.includes(role)) : e.songs }))
    .filter((e) => e.songs.length), [person, role])
  const songIds = useMemo(() => eras.flatMap((e) => e.songs.map((s) => s.id)), [eras])
  const playing = currentTrack ? trackIdToSongId(currentTrack.id) : null

  const roleOptions = useMemo(() => {
    const present = PERSON_ROLES.filter((r) => person?.role_counts[r])
    return present.length > 1 ? [{ value: '' as RoleFilter, label: 'All' }, ...present.map((r) => ({ value: r as RoleFilter, label: ROLE_PLURALS[r] }))] : []
  }, [person])

  // The list, unless they came from somewhere else (a song's credits, say).
  const back = (): void => { if (nav.next('back')) useStore.getState().goBack(); else setPeopleSlug(null) }

  if (error && !person) {
    return (
      <DiscoveryPage view="people" title="People" onBack={back}>
        <div className="text-center py-16">
          <p className="text-text-muted text-sm mb-3">{error}</p>
          <button onClick={() => setTurn((t) => t + 1)} className={glassPillButton(false)}>Try again</button>
        </div>
      </DiscoveryPage>
    )
  }
  if (!person) {
    return <DiscoveryPage view="people" title="People" onBack={back}><p className="text-text-muted text-sm text-center py-16">Loading…</p></DiscoveryPage>
  }

  const long = person.bio.length > 420

  return (
    <DiscoveryPage
      view="people"
      title={person.name}
      icon={null}
      onBack={back}
      actions={(canManage || mayPropose) ? (
        <button onClick={() => setEditing(true)} className={glassPillButton(false)} title={canManage ? 'Edit this person' : 'Suggest a change'}>
          <Pencil size={14} /> {canManage ? 'Edit' : 'Suggest a change'}
        </button>
      ) : undefined}
    >
      <div className="glass-pane rounded-2xl p-4 md:p-5 mt-3 flex flex-col md:flex-row gap-4 md:items-center">
        <PersonAvatar name={person.name} image={person.image_path} size={mobile ? 64 : 84} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap gap-1.5">
            {PERSON_ROLES.filter((r) => person.role_counts[r]).map((r) => <RoleChip key={r} role={r} count={person.role_counts[r]} />)}
          </div>
          <p className="text-sm text-text-secondary mt-2">
            {plural(person.song_count, 'song')} · {person.released_count} released · {compact(person.play_count)} plays here
          </p>
          {person.eras.length > 0 && <p className="text-xs text-text-muted mt-1 truncate" title={person.eras.join(', ')}>Eras: {person.eras.join(', ')}</p>}
          {person.aliases.length > 0 && <p className="text-xs text-text-muted mt-0.5 truncate">Also credited as {person.aliases.join(', ')}</p>}
        </div>
        {songIds.length > 0 && (
          <button onClick={() => { void playSongIds(songIds) }} className="self-start md:self-center inline-flex items-center gap-2 px-4 py-2 rounded-full bg-accent text-white text-sm font-semibold">
            <Play size={15} fill="currentColor" /> Play
          </button>
        )}
      </div>

      {person.bio ? (
        <div className="glass-pane rounded-2xl px-4 py-3 mt-3">
          <p className={`text-sm text-text-primary whitespace-pre-wrap leading-relaxed ${long && !bioOpen ? 'line-clamp-5' : ''}`}>{person.bio}</p>
          {long && <button onClick={() => setBioOpen((o) => !o)} className="text-xs text-[var(--accent)] mt-1 hover:underline">{bioOpen ? 'Less' : 'More'}</button>}
        </div>
      ) : (canManage || mayPropose) && (
        <button onClick={() => setEditing(true)} className="mt-3 text-xs text-text-muted hover:text-text-primary">
          No bio yet. {canManage ? 'Write one.' : 'Suggest one.'}
        </button>
      )}

      {person.often_with.length > 0 && (
        <div className="mt-5">
          <p className="text-[11px] font-medium text-text-muted mb-2">Often credited with</p>
          <div className="flex flex-wrap gap-1.5">
            {person.often_with.map((o) => (
              <button key={o.slug} onClick={() => openPerson(o.slug)} className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-[var(--fill)] hover:bg-[var(--fill-strong)] text-xs text-text-primary">
                <PersonAvatar name={o.name} size={20} />
                {o.name}<span className="text-text-muted tabular-nums">{o.shared}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center gap-2 mt-6 mb-2">
        <h2 className="text-text-primary text-base font-semibold">Songs</h2>
        {roleOptions.length > 0 && <div className="ml-auto"><GlassSegmented options={roleOptions} value={role} onChange={setRole} ariaLabel="Credited as" /></div>}
      </div>
      {eras.map((era) => (
        <div key={era.id} className="mb-4">
          <p className="text-xs font-semibold text-text-secondary mb-1.5">
            {era.name}{era.time_frame ? <span className="font-normal text-text-muted"> · {era.time_frame}</span> : null}
            <span className="font-normal text-text-muted"> · {era.songs.length}</span>
          </p>
          <div className={mobile ? 'glass-card relative rounded-2xl overflow-hidden' : 'glass-pane rounded-2xl overflow-hidden'}>
            {era.songs.map((s) => {
              const on = playing === s.id
              return (
                <div key={s.id} className="group flex items-center gap-3 px-3 py-2 border-b border-[var(--border)] last:border-b-0 hover:bg-[var(--fill)] transition-colors">
                  <button
                    onClick={() => { void playSongIds(songIds, s.id) }}
                    disabled={!s.has_audio}
                    aria-label={s.has_audio ? `Play ${s.name}` : `${s.name} has no audio`}
                    title={s.has_audio ? 'Play' : 'No audio'}
                    className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-[var(--fill-strong)] disabled:opacity-30"
                  >
                    <Play size={14} fill={on ? 'currentColor' : 'none'} className={on ? 'text-[var(--accent)]' : ''} />
                  </button>
                  <button onClick={() => setInfoSongId(s.id)} className="min-w-0 flex-1 text-left" title="Song info">
                    <span className={`block text-sm truncate ${on ? 'text-[var(--accent)]' : 'text-text-primary'}`}>{s.name}</span>
                    <span className="block text-[11px] text-text-muted truncate">
                      {CATEGORY_LABELS[s.category] ?? s.category}{mobile ? '' : ` · ${s.roles.map((r) => ROLE_PLURALS[r].replace(/s$/, '').toLowerCase()).join(', ')}`}
                    </span>
                  </button>
                  {s.length && <span className="text-xs text-text-muted tabular-nums shrink-0">{s.length}</span>}
                </div>
              )
            })}
          </div>
        </div>
      ))}
      {editing && (
        <PersonEditor
          person={person}
          direct={canManage}
          onClose={() => setEditing(false)}
          onSaved={(next) => {
            if (next && next !== slug) openPerson(next)
            else if (next) setTurn((t) => t + 1)
          }}
        />
      )}
    </DiscoveryPage>
  )
}

export default function PeopleView(): JSX.Element {
  const { peopleSlug } = useStorePick('peopleSlug')
  // The address names the person on the web: take it on mount and on
  // Back/Forward. The desktop app (file:) has no path; the store carries it.
  useEffect(() => {
    if (window.location.protocol === 'file:') return
    const sync = (): void => {
      if (!window.location.pathname.startsWith('/people')) return
      const slug = slugFromPath()
      if (slug !== useStore.getState().peopleSlug) useStore.setState({ peopleSlug: slug })
    }
    sync()
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [])
  // Keyed, so another person starts at the top with nothing of the last one.
  return peopleSlug ? <PersonPage key={peopleSlug} slug={peopleSlug} /> : <PeopleList />
}
