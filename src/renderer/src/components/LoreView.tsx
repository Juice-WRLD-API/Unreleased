import { isValidElement, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { BookOpenText, LifeBuoy, ListOrdered, Pencil, RefreshCw, ScrollText } from 'lucide-react'
import { useStorePick } from '../store/useStore'
import { useIsMobile } from '../hooks/useIsMobile'
import { errorMessage } from '../lib/format'
import {
  getLore, getLoreEvents, loreDateLabel, updateLore, updateLoreEvents,
  type LoreEvent, type LorePage, type LoreSource,
} from '../lib/loreApi'
import { GlassSegmented } from './GlassSegmented'
import { Segmented } from './mobile/Segmented'
import { glassPillButton } from './glassControls'
import { LoreShell } from './LoreShell'

// Juice Lore (backend docs/37-lore-and-socials.md): the sourced article with
// a contents list and numbered references, and the dated chronology. Every
// `[n]` in the article becomes a superscript that jumps to source n.

type Tab = 'story' | 'chronology'
const TABS: { value: Tab; label: string }[] = [
  { value: 'story', label: 'Story' },
  { value: 'chronology', label: 'Chronology' },
]

const CITE_RE = /\[(\d{1,4})\](?![(:])/g
const reduceMotion = (): boolean => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function textOf(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children)
  return ''
}

function safeHref(href: string | undefined): string | undefined {
  if (!href) return undefined
  try {
    const url = new URL(href, 'https://x.invalid')
    return ['http:', 'https:', 'mailto:', 'tel:', 'sms:'].includes(url.protocol) ? href : undefined
  } catch {
    return undefined
  }
}

function sourceTitle(s: LoreSource | undefined): string {
  if (!s) return 'Source missing'
  return [s.publisher, s.title, s.date].filter(Boolean).join(' · ')
}

function Cite({ n, source, onJump }: { n: number; source?: LoreSource; onJump?: (n: number) => void }): JSX.Element {
  const cls = 'text-[10px] font-semibold text-accent hover:underline px-[1px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 rounded'
  return (
    <sup className="leading-none">
      {onJump ? (
        <a href={`#lore-ref-${n}`} onClick={(e) => { e.preventDefault(); onJump(n) }} title={sourceTitle(source)} className={cls}>[{n}]</a>
      ) : source ? (
        <a href={source.url} target="_blank" rel="noopener noreferrer" title={sourceTitle(source)} className={cls}>[{n}]</a>
      ) : (
        <span className={cls}>[{n}]</span>
      )}
    </sup>
  )
}

function References({ sources, flash }: { sources: LoreSource[]; flash: number | null }): JSX.Element {
  return (
    <section className="mt-10" aria-labelledby="lore-references">
      <h2 id="lore-references" className="text-text-primary text-lg font-bold mb-3 flex items-center gap-2">
        <ListOrdered size={18} className="text-text-muted" /> References
      </h2>
      <ol className="space-y-1.5 text-[13px] text-text-secondary">
        {sources.map((s) => (
          <li
            key={s.n}
            id={`lore-ref-${s.n}`}
            className={`flex gap-2 rounded-lg px-2 py-1 -mx-2 scroll-mt-24 transition-colors duration-500 ${flash === s.n ? 'bg-accent/15' : ''}`}
          >
            <span className="w-8 shrink-0 text-right tabular-nums text-text-muted">{s.n}.</span>
            <span className="min-w-0 break-words">
              <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-text-primary hover:text-accent hover:underline">{s.title}</a>
              {s.publisher && <span className="text-text-muted">. {s.publisher}</span>}
              {s.date && <span className="text-text-muted">, {loreDateLabel(s.date, s.date.length === 4 ? 'year' : s.date.length === 7 ? 'month' : 'day')}</span>}
              <span className="text-text-muted">.</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

function HelpCard(): JSX.Element {
  return (
    <div className="glass-card relative rounded-2xl p-4 text-[13px] text-text-secondary">
      <p className="text-text-primary font-semibold flex items-center gap-2 mb-1.5"><LifeBuoy size={15} className="text-accent" /> Need someone to talk to?</p>
      <p className="leading-relaxed">
        In the US, call or text <a href="tel:988" className="text-accent hover:underline">988</a>, or text HOME to <a href="sms:741741" className="text-accent hover:underline">741741</a>.
        Elsewhere, <a href="https://findahelpline.com/" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">findahelpline.com</a> lists free lines near you.
      </p>
      <p className="leading-relaxed mt-1.5">
        <a href="https://www.livefree999.org/" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">Live Free 999</a> is the foundation his mother started in his name.
      </p>
    </div>
  )
}

// ── Story ────────────────────────────────────────────────────────────────

function Story({ page, scroller, mobile }: { page: LorePage; scroller: React.RefObject<HTMLDivElement>; mobile: boolean }): JSX.Element {
  const [active, setActive] = useState(page.chapters[0]?.id ?? '')
  const [flash, setFlash] = useState<number | null>(null)
  const flashTimer = useRef<number>()
  const sources = useMemo(() => new Map(page.sources.map((s) => [s.n, s])), [page.sources])
  const ids = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of page.chapters) if (!map.has(c.title)) map.set(c.title, c.id)
    return map
  }, [page.chapters])
  const body = useMemo(() => page.body.replace(CITE_RE, (_m, n: string) => `[${n}](#cite-${n})`), [page.body])

  const scrollToId = useCallback((id: string, block: ScrollLogicalPosition = 'start') => {
    document.getElementById(id)?.scrollIntoView({ block, behavior: reduceMotion() ? 'auto' : 'smooth' })
  }, [])

  const jumpToSource = useCallback((n: number) => {
    scrollToId(`lore-ref-${n}`, 'center')
    setFlash(n)
    window.clearTimeout(flashTimer.current)
    flashTimer.current = window.setTimeout(() => setFlash(null), 1800)
  }, [scrollToId])
  useEffect(() => () => window.clearTimeout(flashTimer.current), [])

  // Which chapter is being read: the last heading above the top fifth of the scroller.
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    let frame = 0
    const update = (): void => {
      frame = 0
      const top = el.getBoundingClientRect().top + el.clientHeight * 0.2
      let current = page.chapters[0]?.id ?? ''
      for (const h of el.querySelectorAll<HTMLElement>('[data-lore-heading]')) {
        if (h.getBoundingClientRect().top <= top) current = h.id
        else break
      }
      setActive((prev) => (prev === current ? prev : current))
    }
    const onScroll = (): void => { if (!frame) frame = requestAnimationFrame(update) }
    el.addEventListener('scroll', onScroll, { passive: true })
    update()
    return () => { el.removeEventListener('scroll', onScroll); if (frame) cancelAnimationFrame(frame) }
  }, [scroller, page.chapters])

  const components = useMemo<Components>(() => {
    const heading = (level: 2 | 3) => ({ children }: { children?: ReactNode }) => {
      const id = ids.get(textOf(children).replace(/[*_]/g, '').trim())
      const cls = level === 2
        ? 'text-text-primary text-xl font-bold mt-10 mb-3 first:mt-0 scroll-mt-6'
        : 'text-text-primary text-base font-semibold mt-7 mb-2 scroll-mt-6'
      const Tag = level === 2 ? 'h2' : 'h3'
      return <Tag id={id} data-lore-heading={id ? '' : undefined} className={cls}>{children}</Tag>
    }
    return {
      h1: ({ children }) => <h2 className="text-text-primary text-xl font-bold mt-10 mb-3">{children}</h2>,
      h2: heading(2),
      h3: heading(3),
      p: ({ children }) => <p className="text-[15px] text-text-secondary leading-7 my-4">{children}</p>,
      a: ({ href, children }) => {
        const cite = /^#cite-(\d+)$/.exec(href ?? '')
        if (cite) {
          const n = parseInt(cite[1], 10)
          return <Cite n={n} source={sources.get(n)} onJump={jumpToSource} />
        }
        const safe = safeHref(href)
        if (!safe) return <span>{children}</span>
        const external = /^https?:/i.test(safe)
        return <a href={safe} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined} className="text-accent hover:underline">{children}</a>
      },
      strong: ({ children }) => <strong className="font-semibold text-text-primary">{children}</strong>,
      em: ({ children }) => <em className="italic">{children}</em>,
      ul: ({ children }) => <ul className="list-disc pl-5 my-4 space-y-1.5 text-[15px] text-text-secondary marker:text-text-muted">{children}</ul>,
      ol: ({ children }) => <ol className="list-decimal pl-5 my-4 space-y-1.5 text-[15px] text-text-secondary marker:text-text-muted">{children}</ol>,
      li: ({ children }) => <li className="leading-7">{children}</li>,
      blockquote: ({ children }) => <blockquote className="border-l-2 border-accent/40 pl-4 my-4 text-text-muted italic">{children}</blockquote>,
      hr: () => <hr className="border-[var(--border)] my-8" />,
      img: () => null,
      table: ({ children }) => <div className="overflow-x-auto my-4 rounded-xl border border-[var(--border)]"><table className="w-full text-sm">{children}</table></div>,
      th: ({ children }) => <th className="text-left px-3 py-2 text-text-muted text-xs font-semibold border-b border-[var(--border)]">{children}</th>,
      td: ({ children }) => <td className="px-3 py-2 text-text-secondary border-b border-[var(--border)]">{children}</td>,
    }
  }, [ids, sources, jumpToSource])

  const toc = (
    <nav aria-label="Contents">
      <ol className="space-y-0.5">
        {page.chapters.map((c) => (
          <li key={c.id}>
            <a
              href={`#${c.id}`}
              onClick={(e) => { e.preventDefault(); scrollToId(c.id) }}
              aria-current={active === c.id ? 'true' : undefined}
              className={`block rounded-lg py-1 pr-2 text-[13px] leading-snug transition-colors ${c.level === 3 ? 'pl-5' : 'pl-2'} ${active === c.id ? 'bg-[var(--fill)] text-text-primary font-medium' : 'text-text-muted hover:text-text-primary'}`}
            >
              {c.title}
            </a>
          </li>
        ))}
        <li>
          <a
            href="#lore-references"
            onClick={(e) => { e.preventDefault(); scrollToId('lore-references') }}
            className="block rounded-lg py-1 pl-2 pr-2 text-[13px] text-text-muted hover:text-text-primary"
          >
            References
          </a>
        </li>
      </ol>
    </nav>
  )

  return (
    <div className={mobile ? '' : 'grid grid-cols-[220px_minmax(0,1fr)] gap-8 items-start'}>
      {mobile ? (
        <details className="glass-card relative rounded-2xl px-4 py-3 mb-4">
          <summary className="cursor-pointer text-sm font-semibold text-text-primary">Contents</summary>
          <div className="mt-2">{toc}</div>
        </details>
      ) : (
        <aside className="sticky top-4 max-h-[calc(100vh-var(--player-dock,0px)-80px)] overflow-y-auto space-y-4 pb-2">
          {toc}
          <HelpCard />
        </aside>
      )}
      <article className="min-w-0 max-w-[70ch]">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>{body}</ReactMarkdown>
        {mobile && <div className="mt-6"><HelpCard /></div>}
        <References sources={page.sources} flash={flash} />
      </article>
    </div>
  )
}

// ── Chronology ───────────────────────────────────────────────────────────

function Chronology({ events, page }: { events: LoreEvent[]; page: LorePage | null }): JSX.Element {
  const sources = useMemo(() => new Map((page?.sources ?? []).map((s) => [s.n, s])), [page])
  const years = useMemo(() => {
    const out: Array<{ year: string; events: LoreEvent[] }> = []
    for (const e of events) {
      const year = e.date.slice(0, 4)
      const last = out[out.length - 1]
      if (last?.year === year) last.events.push(e)
      else out.push({ year, events: [e] })
    }
    return out
  }, [events])
  if (events.length === 0) return <p className="text-text-muted text-sm text-center py-16">No events yet.</p>
  return (
    <div className="max-w-3xl">
      {years.map((y) => (
        <section key={y.year} className="relative pl-16 pb-6">
          <h2 className="absolute left-0 top-0 text-text-primary text-lg font-bold tabular-nums">{y.year}</h2>
          <ol className="border-l border-[var(--border)] pl-5 space-y-3">
            {y.events.map((e) => (
              <li key={e.id} className="relative">
                <span className="absolute -left-[25px] top-[7px] w-2 h-2 rounded-full bg-accent" aria-hidden />
                <p className="text-[11px] font-medium text-text-muted uppercase tracking-wide">
                  {e.precision === 'year' ? 'During the year' : loreDateLabel(e.date, e.precision)}
                </p>
                <p className="text-[15px] text-text-secondary leading-relaxed">
                  {e.text}
                  {e.sources.map((n) => <Cite key={n} n={n} source={sources.get(n)} />)}
                </p>
              </li>
            ))}
          </ol>
        </section>
      ))}
      <p className="text-[11px] text-text-muted mt-2">Each number opens its source.</p>
    </div>
  )
}

// ── Administrator editors ────────────────────────────────────────────────

function ArticleEditor({ page, onSaved, onCancel }: { page: LorePage; onSaved: (p: LorePage) => void; onCancel: () => void }): JSX.Element {
  const [title, setTitle] = useState(page.title)
  const [body, setBody] = useState(page.body)
  const [sources, setSources] = useState(() => JSON.stringify(page.sources, null, 1))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const save = async (): Promise<void> => {
    let parsed: LoreSource[]
    try { parsed = JSON.parse(sources) } catch { setError('The source list is not valid JSON.'); return }
    setSaving(true)
    setError('')
    try { onSaved(await updateLore({ title, body, sources: parsed })) } catch (e) { setError(errorMessage(e, "Couldn't save")) } finally { setSaving(false) }
  }
  const field = 'w-full rounded-xl bg-[var(--fill)] px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/40'
  return (
    <div className="space-y-3 max-w-4xl">
      <label className="block text-xs text-text-muted">Title<input value={title} onChange={(e) => setTitle(e.target.value)} className={`${field} mt-1`} /></label>
      <label className="block text-xs text-text-muted">
        Article (Markdown; ## for chapters, ### for sections, [n] cites source n)
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={26} spellCheck className={`${field} mt-1 font-mono text-xs leading-5`} />
      </label>
      <label className="block text-xs text-text-muted">
        Sources (JSON: n, title, publisher, date, url)
        <textarea value={sources} onChange={(e) => setSources(e.target.value)} rows={12} spellCheck={false} className={`${field} mt-1 font-mono text-xs leading-5`} />
      </label>
      {error && <p className="text-sm text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button onClick={() => void save()} disabled={saving} className={glassPillButton(true)}>{saving ? 'Saving…' : 'Save'}</button>
        <button onClick={onCancel} disabled={saving} className={glassPillButton(false)}>Cancel</button>
      </div>
    </div>
  )
}

function EventsEditor({ events, onSaved, onCancel }: { events: LoreEvent[]; onSaved: (e: LoreEvent[]) => void; onCancel: () => void }): JSX.Element {
  const [text, setText] = useState(() => JSON.stringify(events.map(({ date, text: t, sources }) => ({ date, text: t, sources })), null, 1))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const save = async (): Promise<void> => {
    let parsed: Array<Pick<LoreEvent, 'date' | 'text' | 'sources'>>
    try { parsed = JSON.parse(text) } catch { setError('Not valid JSON.'); return }
    setSaving(true)
    setError('')
    try { onSaved(await updateLoreEvents(parsed)) } catch (e) { setError(errorMessage(e, "Couldn't save")) } finally { setSaving(false) }
  }
  return (
    <div className="space-y-3 max-w-4xl">
      <label className="block text-xs text-text-muted">
        Events (JSON: date as YYYY, YYYY-MM or YYYY-MM-DD, text, sources as numbers from the article&apos;s list). Saving replaces the whole chronology.
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={28} spellCheck={false} className="w-full rounded-xl bg-[var(--fill)] px-3 py-2 mt-1 font-mono text-xs leading-5 text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/40" />
      </label>
      {error && <p className="text-sm text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button onClick={() => void save()} disabled={saving} className={glassPillButton(true)}>{saving ? 'Saving…' : 'Save'}</button>
        <button onClick={onCancel} disabled={saving} className={glassPillButton(false)}>Cancel</button>
      </div>
    </div>
  )
}

// ── Page ─────────────────────────────────────────────────────────────────

export default function LoreView(): JSX.Element {
  const { account } = useStorePick('account')
  const isAdmin = !!account?.is_administrator
  const mobile = useIsMobile()
  const scroller = useRef<HTMLDivElement>(null)
  const [tab, setTab] = useState<Tab>('story')
  const [page, setPage] = useState<LorePage | null>(null)
  const [events, setEvents] = useState<LoreEvent[] | null>(null)
  const [error, setError] = useState('')
  const [turn, setTurn] = useState(0)
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    let live = true
    const force = turn > 0
    getLore(force).then((p) => { if (live) { setPage(p); setError('') } }).catch((e) => { if (live) setError(errorMessage(e, "Couldn't load the story")) })
    getLoreEvents(force).then((e) => { if (live) setEvents(e) }).catch(() => {})
    return () => { live = false }
  }, [turn])

  useEffect(() => { setEditing(false); scroller.current?.scrollTo({ top: 0 }) }, [tab])

  const updated = page?.updated_at ? new Date(page.updated_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : ''
  const subtitle = page
    ? `His life and music, with a source behind every fact. ${page.word_count.toLocaleString()} words · ${page.sources.length} sources${updated ? ` · updated ${updated}` : ''}`
    : 'His life and music, with a source behind every fact.'

  return (
    <LoreShell
      view="lore"
      plainTitle="Juice Lore"
      title={<span className="flex items-center gap-2"><BookOpenText size={20} className="text-accent shrink-0" /> Juice Lore</span>}
      subtitle={subtitle}
      scrollRef={scroller}
      actions={(
        <>
          {isAdmin && page && !editing && (
            <button onClick={() => setEditing(true)} className={glassPillButton(false)} title={tab === 'story' ? 'Edit the article' : 'Edit the chronology'}>
              <Pencil size={14} /> {!mobile && 'Edit'}
            </button>
          )}
          <button onClick={() => setTurn((t) => t + 1)} className={glassPillButton(false)} title="Reload" aria-label="Reload"><RefreshCw size={14} /></button>
        </>
      )}
    >
      <div className="mb-5 md:ml-8">
        {mobile
          ? <Segmented options={TABS} value={tab} onChange={setTab} />
          : <GlassSegmented options={TABS} value={tab} onChange={setTab} ariaLabel="Lore section" />}
      </div>
      <div className="md:ml-8">
        {error && !page ? (
          <div className="text-center py-16">
            <p className="text-text-muted text-sm mb-3">{error}</p>
            <button onClick={() => setTurn((t) => t + 1)} className={glassPillButton(false)}>Try again</button>
          </div>
        ) : !page ? (
          <p className="text-text-muted text-sm text-center py-16">Loading…</p>
        ) : editing && tab === 'story' ? (
          <ArticleEditor page={page} onSaved={(p) => { setPage(p); setEditing(false) }} onCancel={() => setEditing(false)} />
        ) : editing && tab === 'chronology' ? (
          <EventsEditor events={events ?? []} onSaved={(e) => { setEvents(e); setEditing(false) }} onCancel={() => setEditing(false)} />
        ) : tab === 'story' ? (
          <Story page={page} scroller={scroller} mobile={mobile} />
        ) : events ? (
          <Chronology events={events} page={page} />
        ) : (
          <p className="text-text-muted text-sm text-center py-16 flex items-center justify-center gap-2"><ScrollText size={15} /> Loading…</p>
        )}
      </div>
    </LoreShell>
  )
}
