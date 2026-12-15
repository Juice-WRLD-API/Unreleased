import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowDown, ArrowUp, ArrowUpDown, Bold, ChevronDown, Italic, Link2, Plus, Quote, Search, Trash2, TriangleAlert, X,
} from 'lucide-react'
import { errorMessage } from '../lib/format'
import {
  loreDateLabel, suggestLoreArticle, suggestLoreEvents, updateLore, updateLoreEvents,
  type LoreEvent, type LorePage, type LorePrecision, type LoreSource, type LoreSuggestion,
} from '../lib/loreApi'
import ThemedSelect, { type ThemedSelectOption } from './ThemedSelect'
import { GlassSegmented } from './GlassSegmented'
import { GLASS_SEARCH, GLASS_SEARCH_WRAP, glassPillButton } from './glassControls'

// Administrator editors for Juice Lore (backend docs/37-lore-and-socials.md).
// The API takes Markdown and whole JSON lists; these forms hide both, so
// nobody has to hand-write `[{n, title, …}]` or count brackets: the article
// is edited chapter by chapter, sources and events are cards, dates are
// year / month / day boxes, and citations are picked from the source list.
// With `suggest` the same forms send a suggestion for administrators to
// review instead of saving.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const CITE_RE = /\[(\d{1,4})\](?![(:])/g
const HEADING_RE = /^(#{2,3})\s+(.+?)\s*#*\s*$/

const FIELD = 'w-full rounded-xl bg-[var(--fill)] px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-accent/40'
const SELECT = 'rounded-xl bg-[var(--fill)] px-3 py-2 text-sm text-text-primary'
const BAD = 'ring-2 ring-red-400/60'
const ICON_BTN = 'shrink-0 p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-[var(--fill)] disabled:opacity-30 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50'

let keySeq = 0
const newKey = (): string => `k${++keySeq}`

function citedIn(text: string): number[] {
  return [...text.matchAll(CITE_RE)].map((m) => Number(m[1]))
}

function sourceLabel(s: LoreSource): string {
  return `${s.n}. ${s.publisher ? `${s.publisher}: ` : ''}${s.title || 'Untitled'}`
}

function precisionOf(date: string): LorePrecision {
  return date.length === 4 ? 'year' : date.length === 7 ? 'month' : 'day'
}

/** What's wrong with a YYYY[-MM[-DD]] date, in words, or ''. */
function dateProblem(value: string, optional: boolean): string {
  if (!value) return optional ? '' : 'Give at least a year.'
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(value)
  if (!m) return 'The year needs four digits.'
  if (m[3]) {
    const y = Number(m[1])
    const mo = Number(m[2])
    const last = new Date(Date.UTC(y, mo, 0)).getUTCDate()
    const d = Number(m[3])
    if (d < 1 || d > last) return `${MONTHS[mo - 1]} ${y} has ${last} days.`
  }
  return ''
}

/** Two clicks for anything that throws away typing: the first arms, the second runs. */
function useArm(): [string | null, (id: string, run: () => void) => void] {
  const [armed, setArmed] = useState<string | null>(null)
  const timer = useRef<number>()
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const press = (id: string, run: () => void): void => {
    window.clearTimeout(timer.current)
    if (armed === id) { setArmed(null); run(); return }
    setArmed(id)
    timer.current = window.setTimeout(() => setArmed(null), 3000)
  }
  return [armed, press]
}

function Problems({ items }: { items: string[] }): JSX.Element | null {
  if (!items.length) return null
  return <p className="text-xs text-red-400 flex items-start gap-1.5"><TriangleAlert size={13} className="shrink-0 mt-px" />{items.join(' ')}</p>
}

function SuggestIntro(): JSX.Element {
  return (
    <p className="glass-card relative rounded-2xl px-4 py-3 text-[13px] text-text-secondary leading-relaxed">
      <span className="text-text-primary font-semibold">You&apos;re suggesting an edit.</span> An admin reviews it before it goes on the page,
      and you&apos;ll get a notification when they do. Back every new fact with a source: a link to an interview, article or post.
    </p>
  )
}

function SuggestNote({ value, onChange }: { value: string; onChange: (v: string) => void }): JSX.Element {
  return (
    <label className="block text-xs text-text-muted">
      Note for the reviewer (optional)
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value.slice(0, 2000))}
        rows={2}
        placeholder="What you changed and why, or where it comes from"
        className={`${FIELD} mt-1 leading-6`}
      />
    </label>
  )
}

// ── Date boxes ───────────────────────────────────────────────────────────

const MONTH_OPTIONS: ThemedSelectOption[] = [{ value: '', label: 'No month' }, ...MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))]

/** Year, month and day boxes for a YYYY, YYYY-MM or YYYY-MM-DD value. Leave
 *  the day (or month) empty when only the month (or year) is known. */
function DateParts({ value, onChange, optional = false, invalid = false }: {
  value: string
  onChange: (v: string) => void
  optional?: boolean
  invalid?: boolean
}): JSX.Element {
  const [y0, m0, d0] = value.split('-')
  const [year, setYear] = useState(y0 ?? '')
  const [month, setMonth] = useState(m0 ? String(Number(m0)) : '')
  const [day, setDay] = useState(d0 ? String(Number(d0)) : '')
  const emit = (y: string, m: string, d: string): void => {
    let out = y
    if (y && m) {
      out += `-${m.padStart(2, '0')}`
      if (d) out += `-${d.padStart(2, '0')}`
    }
    onChange(out)
  }
  return (
    <div className="flex items-center gap-1.5">
      <input
        value={year}
        onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 4); setYear(v); emit(v, month, day) }}
        inputMode="numeric"
        placeholder={optional ? 'Year' : 'Year*'}
        aria-label="Year"
        className={`${FIELD} w-[4.75rem] tabular-nums ${invalid && year.length !== 4 ? BAD : ''}`}
      />
      <ThemedSelect
        value={month}
        onChange={(v) => { setMonth(v); emit(year, v, v ? day : '') ; if (!v) setDay('') }}
        options={MONTH_OPTIONS}
        placeholder="No month"
        title="Month (leave empty if only the year is known)"
        className={`${SELECT} w-[8.25rem]`}
      />
      <input
        value={day}
        onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 2); setDay(v); emit(year, month, v) }}
        inputMode="numeric"
        placeholder="Day"
        aria-label="Day"
        title={month ? 'Day (leave empty if only the month is known)' : 'Pick a month first'}
        disabled={!month}
        className={`${FIELD} w-[3.75rem] tabular-nums disabled:opacity-40 ${invalid && day && dateProblem(value, optional) ? BAD : ''}`}
      />
    </div>
  )
}

// ── Sources ──────────────────────────────────────────────────────────────

function NewSourceForm({ onAdd, onCancel }: { onAdd: (s: Omit<LoreSource, 'n'>) => void; onCancel: () => void }): JSX.Element {
  const [s, setS] = useState<Omit<LoreSource, 'n'>>({ title: '', publisher: '', date: '', url: '' })
  const [tried, setTried] = useState(false)
  const problems = sourceProblems({ ...s, n: 0 })
  return (
    <div className="rounded-xl bg-[var(--fill)] p-3 space-y-2">
      <p className="text-xs font-semibold text-text-primary">New source</p>
      <input autoFocus value={s.url} onChange={(e) => setS({ ...s, url: e.target.value.trim() })} placeholder="Link (https://…)*" className={`${FIELD} bg-[var(--fill-strong)] ${tried && !/^https?:\/\//i.test(s.url) ? BAD : ''}`} />
      <input value={s.title} onChange={(e) => setS({ ...s, title: e.target.value })} placeholder="Title of the article, video or post*" className={`${FIELD} bg-[var(--fill-strong)] ${tried && !s.title.trim() ? BAD : ''}`} />
      <div className="flex flex-wrap gap-2">
        <input value={s.publisher} onChange={(e) => setS({ ...s, publisher: e.target.value })} placeholder="Publisher (site, outlet or channel)" className={`${FIELD} bg-[var(--fill-strong)] flex-1 min-w-[12rem]`} />
        <DateParts value={s.date} onChange={(date) => setS((p) => ({ ...p, date }))} optional invalid={tried} />
      </div>
      {tried && <Problems items={problems} />}
      <div className="flex gap-2">
        <button type="button" onClick={() => { setTried(true); if (!problems.length) onAdd({ ...s, title: s.title.trim(), publisher: s.publisher.trim() }) }} className={glassPillButton(true)}>Add source</button>
        <button type="button" onClick={onCancel} className={glassPillButton(false)}>Cancel</button>
      </div>
    </div>
  )
}

function sourceProblems(s: LoreSource): string[] {
  const out: string[] = []
  if (!s.title.trim()) out.push('Give it a title.')
  if (!/^https?:\/\/\S+/i.test(s.url.trim())) out.push('The link must start with https:// (or http://).')
  const d = dateProblem(s.date, true)
  if (d) out.push(d)
  return out
}

interface SourceRow extends LoreSource { key: string }

const toSourceRows = (sources: LoreSource[]): SourceRow[] => sources.map((s) => ({ ...s, key: newKey() }))
const fromSourceRows = (rows: SourceRow[]): LoreSource[] => rows.map(({ key: _k, ...s }) => ({ ...s, title: s.title.trim(), publisher: s.publisher.trim(), url: s.url.trim() }))

function SourcesEditor({ rows, setRows, cited, showProblems }: {
  rows: SourceRow[]
  setRows: (fn: (rows: SourceRow[]) => SourceRow[]) => void
  /** How many times each source number is cited (article and chronology). */
  cited: Map<number, number>
  showProblems: boolean
}): JSX.Element {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const broken = showProblems && rows.some((r) => sourceProblems(r).length > 0)
  const shown = open || broken
  const q = query.trim().toLowerCase()
  const visible = q
    ? rows.filter((r) => String(r.n) === q || `${r.title} ${r.publisher} ${r.url}`.toLowerCase().includes(q))
    : rows
  const patch = (key: string, p: Partial<LoreSource>): void => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)))
  const add = (): void => {
    const key = newKey()
    setRows((rs) => [...rs, { key, n: rs.reduce((m, r) => Math.max(m, r.n), 0) + 1, title: '', publisher: '', date: '', url: '' }])
    setQuery('')
    setFocusKey(key)
  }
  useEffect(() => {
    if (!focusKey) return
    const el = document.querySelector<HTMLInputElement>(`[data-source-key="${focusKey}"]`)
    el?.scrollIntoView({ block: 'center' })
    el?.focus()
    setFocusKey(null)
  }, [focusKey])

  return (
    <section className="space-y-3">
      <button type="button" onClick={() => setOpen(!shown)} aria-expanded={shown} className="flex items-center gap-2 text-text-primary font-semibold">
        <ChevronDown size={16} className={`text-text-muted transition-transform ${shown ? '' : '-rotate-90'}`} />
        Sources <span className="text-text-muted font-normal text-sm">({rows.length})</span>
      </button>
      {shown && (
        <>
          <p className="text-xs text-text-muted">
            Every fact needs a source. Each one keeps its number for good, so citations never shift. A source that is cited somewhere can&apos;t be removed until those citations are.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {rows.length > 6 && (
              <div className={`${GLASS_SEARCH_WRAP} flex-1 min-w-[12rem] max-w-sm`}>
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a source" className={`${GLASS_SEARCH} pl-9 pr-3`} />
              </div>
            )}
            <button type="button" onClick={add} className={glassPillButton(false)}><Plus size={14} /> Add source</button>
          </div>
          <ol className="space-y-2">
            {visible.map((r) => {
              const uses = cited.get(r.n) ?? 0
              const problems = showProblems ? sourceProblems(r) : []
              return (
                <li key={r.key} className="glass-card relative rounded-2xl p-3 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="w-10 shrink-0 text-xs font-semibold tabular-nums text-accent">[{r.n}]</span>
                    <input
                      data-source-key={r.key}
                      value={r.title}
                      onChange={(e) => patch(r.key, { title: e.target.value })}
                      placeholder="Title of the article, video or post*"
                      className={`${FIELD} ${showProblems && !r.title.trim() ? BAD : ''}`}
                    />
                    <button
                      type="button"
                      onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                      disabled={uses > 0}
                      title={uses > 0 ? `Cited ${uses} ${uses === 1 ? 'time' : 'times'}. Remove those citations first.` : 'Remove this source'}
                      aria-label="Remove source"
                      className={ICON_BTN}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2 sm:pl-12">
                    <input value={r.publisher} onChange={(e) => patch(r.key, { publisher: e.target.value })} placeholder="Publisher (site, outlet or channel)" className={`${FIELD} flex-1 min-w-[12rem]`} />
                    <DateParts value={r.date} onChange={(date) => patch(r.key, { date })} optional invalid={showProblems} />
                  </div>
                  <div className="sm:pl-12 space-y-1.5">
                    <input value={r.url} onChange={(e) => patch(r.key, { url: e.target.value })} placeholder="Link (https://…)*" className={`${FIELD} ${showProblems && !/^https?:\/\/\S+/i.test(r.url.trim()) ? BAD : ''}`} />
                    <p className="text-[11px] text-text-muted">{uses ? `Cited ${uses} ${uses === 1 ? 'time' : 'times'}` : 'Not cited anywhere yet'}</p>
                    <Problems items={problems} />
                  </div>
                </li>
              )
            })}
          </ol>
          {q && visible.length === 0 && <p className="text-sm text-text-muted">No source matches “{query}”.</p>}
        </>
      )}
    </section>
  )
}

/** Chips for the sources an event cites, plus a picker that can also add a new source. */
function CitePicker({ value, sources, onChange, onAddSource }: {
  value: number[]
  sources: LoreSource[]
  onChange: (v: number[]) => void
  onAddSource: (s: Omit<LoreSource, 'n'>) => number
}): JSX.Element {
  const [adding, setAdding] = useState(false)
  const byN = useMemo(() => new Map(sources.map((s) => [s.n, s])), [sources])
  const options = useMemo<ThemedSelectOption[]>(() => [
    { value: 'new', label: '+ New source…' },
    ...sources.filter((s) => !value.includes(s.n)).map((s) => ({ value: String(s.n), label: sourceLabel(s) })),
  ], [sources, value])
  const put = (n: number): void => onChange([...new Set([...value, n])].sort((a, b) => a - b))
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {value.map((n) => {
          const s = byN.get(n)
          return (
            <span key={n} title={s ? `${sourceLabel(s)}\n${s.url}` : undefined} className={`inline-flex items-center gap-1 rounded-full pl-2.5 pr-1 py-0.5 text-xs ${s ? 'bg-accent/15 text-text-primary' : 'bg-red-500/15 text-red-300'}`}>
              <span className="font-semibold tabular-nums">[{n}]</span>
              <span className="max-w-[14rem] truncate">{s ? (s.publisher || s.title) : 'not in the source list'}</span>
              <button type="button" onClick={() => onChange(value.filter((x) => x !== n))} aria-label={`Remove source ${n}`} className="rounded-full p-0.5 hover:bg-[var(--fill-strong)]"><X size={12} /></button>
            </span>
          )
        })}
        <ThemedSelect
          value=""
          onChange={(v) => { if (v === 'new') setAdding(true); else if (v) put(Number(v)) }}
          options={options}
          placeholder={value.length ? 'Add another source' : 'Add a source'}
          searchable
          className="rounded-full bg-[var(--fill)] px-3 py-1 text-xs text-text-primary w-48"
          menuClassName="min-w-[22rem]"
        />
      </div>
      {adding && <NewSourceForm onAdd={(s) => { put(onAddSource(s)); setAdding(false) }} onCancel={() => setAdding(false)} />}
    </div>
  )
}

// ── Article ──────────────────────────────────────────────────────────────

interface Block {
  key: string
  /** 0 for the text before the first heading. */
  level: 0 | 2 | 3
  title: string
  text: string
  /** The block exactly as loaded, written back untouched unless edited. */
  raw: string | null
}

const trimBlank = (s: string): string => s.replace(/^\s*\n/, '').replace(/\s+$/, '')

function splitArticle(body: string): Block[] {
  const lines = body.split('\n')
  const heads: Array<{ i: number; level: 2 | 3; title: string }> = []
  let fence = false
  lines.forEach((line, i) => {
    if (line.trimStart().startsWith('```')) { fence = !fence; return }
    const m = fence ? null : HEADING_RE.exec(line)
    if (m) heads.push({ i, level: m[1].length as 2 | 3, title: m[2] })
  })
  const blocks: Block[] = []
  const first = heads[0]?.i ?? lines.length
  if (first > 0) {
    const raw = lines.slice(0, first).join('\n')
    blocks.push({ key: newKey(), level: 0, title: '', text: trimBlank(raw), raw })
  }
  heads.forEach((h, k) => {
    const end = heads[k + 1]?.i ?? lines.length
    blocks.push({ key: newKey(), level: h.level, title: h.title, text: trimBlank(lines.slice(h.i + 1, end).join('\n')), raw: lines.slice(h.i, end).join('\n') })
  })
  return blocks
}

function joinArticle(blocks: Block[]): string {
  return blocks
    .map((b) => {
      if (b.raw !== null) return b.raw
      if (b.level === 0) return b.text.trim() ? `${b.text.trim()}\n` : null
      return `${'#'.repeat(b.level)} ${b.title.trim() || 'Untitled'}\n\n${b.text.trim()}\n`
    })
    .filter((s): s is string => s !== null)
    .join('\n')
}

/** Mirrors the backend's chapters() so the preview's contents list matches. */
function chaptersOf(body: string): LorePage['chapters'] {
  const out: LorePage['chapters'] = []
  const seen = new Map<string, number>()
  let fence = false
  for (const line of body.split('\n')) {
    if (line.trimStart().startsWith('```')) { fence = !fence; continue }
    const m = fence ? null : HEADING_RE.exec(line)
    if (!m) continue
    const title = m[2].replace(/\*/g, '').replace(/_/g, ' ').trim()
    const base = title.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').toLowerCase().replace(/[^\w\s-]/g, '').replace(/[-\s]+/g, '-').replace(/^[-_]+|[-_]+$/g, '') || 'section'
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    out.push({ id: n === 0 ? base : `${base}-${n + 1}`, title, level: m[1].length as 2 | 3 })
  }
  return out
}

const rowsFor = (text: string): number => Math.min(28, Math.max(4, text.split('\n').length + Math.ceil(text.length / 95)))

type ArticleMode = 'chapters' | 'text' | 'preview'
const ARTICLE_MODES: { value: ArticleMode; label: string; title: string }[] = [
  { value: 'chapters', label: 'By chapter', title: 'Edit one chapter at a time' },
  { value: 'text', label: 'Whole text', title: 'The whole article as Markdown' },
  { value: 'preview', label: 'Preview', title: 'How the page will look' },
]

export function ArticleEditor({ page, events, onSaved, onCancel, renderPreview, suggest = false, onSuggested }: {
  page: LorePage
  events: LoreEvent[]
  onSaved: (p: LorePage) => void
  onCancel: () => void
  renderPreview: (p: LorePage) => ReactNode
  /** Send a suggestion for review instead of saving. */
  suggest?: boolean
  onSuggested?: (s: LoreSuggestion) => void
}): JSX.Element {
  const [note, setNote] = useState('')
  const [title, setTitle] = useState(page.title)
  const [mode, setMode] = useState<ArticleMode>('chapters')
  const [blocks, setBlocks] = useState(() => splitArticle(page.body))
  const [plain, setPlain] = useState(page.body)
  const [sources, setSourcesRaw] = useState(() => toSourceRows(page.sources))
  const [showProblems, setShowProblems] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [armed, arm] = useArm()
  const [hasCaret, setHasCaret] = useState(false)
  const [newSource, setNewSource] = useState(false)
  const active = useRef<{ el: HTMLTextAreaElement; set: (v: string) => void } | null>(null)

  const body = mode === 'text' ? plain : joinArticle(blocks)
  const sourceList = useMemo(() => fromSourceRows(sources), [sources])
  const setSources = (fn: (rows: SourceRow[]) => SourceRow[]): void => setSourcesRaw(fn)

  const cited = useMemo(() => {
    const m = new Map<number, number>()
    for (const n of citedIn(body)) m.set(n, (m.get(n) ?? 0) + 1)
    for (const e of events) for (const n of e.sources) m.set(n, (m.get(n) ?? 0) + 1)
    return m
  }, [body, events])
  const missing = useMemo(() => {
    const have = new Set(sources.map((s) => s.n))
    return [...new Set(citedIn(body))].filter((n) => !have.has(n)).sort((a, b) => a - b)
  }, [body, sources])
  const dirty = title !== page.title || body !== page.body || JSON.stringify(sourceList) !== JSON.stringify(page.sources)

  const switchMode = (next: ArticleMode): void => {
    if (next === mode) return
    if (mode === 'text' && next !== 'text') setBlocks(splitArticle(plain))
    if (mode !== 'text' && next === 'text') setPlain(joinArticle(blocks))
    active.current = null
    setHasCaret(false)
    setMode(next)
  }

  const patchBlock = (key: string, p: Partial<Block>): void =>
    setBlocks((bs) => bs.map((b) => (b.key === key ? { ...b, ...p, raw: null } : b)))
  const moveBlock = (key: string, by: -1 | 1): void => setBlocks((bs) => {
    const i = bs.findIndex((b) => b.key === key)
    const j = i + by
    if (i < 0 || j < 0 || j >= bs.length || bs[j].level === 0) return bs
    const out = bs.slice()
    ;[out[i], out[j]] = [out[j], out[i]]
    // A block that moves may now be the last one, so let it end with a blank line.
    return out.map((b) => (b.key === key || b.key === bs[j].key ? { ...b, raw: null } : b))
  })
  const addBlockAfter = (key: string | null, level: 2 | 3): void => {
    const block: Block = { key: newKey(), level, title: '', text: '', raw: null }
    setBlocks((bs) => {
      const i = key ? bs.findIndex((b) => b.key === key) : bs.length - 1
      const out = bs.map((b, k) => (k === i ? { ...b, raw: null } : b))
      out.splice(i + 1, 0, block)
      return out
    })
    window.requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`[data-block-title="${block.key}"]`)?.focus())
  }

  const caret = (set: (v: string) => void) => ({
    onFocus: (e: React.FocusEvent<HTMLTextAreaElement>) => { active.current = { el: e.currentTarget, set }; setHasCaret(true) },
  })

  /** Wrap the selection (or a placeholder) in the last text box that had the caret. */
  const insert = (before: string, after = '', placeholder = '', selectAfter = false): void => {
    const a = active.current
    if (!a || !a.el.isConnected) return
    const { el } = a
    const v = el.value
    const s = el.selectionStart
    const e = el.selectionEnd
    const picked = v.slice(s, e) || placeholder
    a.set(v.slice(0, s) + before + picked + after + v.slice(e))
    window.requestAnimationFrame(() => {
      el.focus()
      if (selectAfter) el.setSelectionRange(s + before.length + picked.length + 2, s + before.length + picked.length + after.length - 1)
      else el.setSelectionRange(s + before.length, s + before.length + picked.length)
    })
  }
  const cite = (n: number): void => {
    const a = active.current
    if (!a || !a.el.isConnected) return
    const e = a.el.selectionEnd
    a.el.setSelectionRange(e, e)
    insert(`[${n}]`)
  }
  const citeOptions = useMemo<ThemedSelectOption[]>(() => [
    { value: 'new', label: '+ New source…' },
    ...sourceList.map((s) => ({ value: String(s.n), label: sourceLabel(s) })),
  ], [sourceList])

  const save = async (): Promise<void> => {
    const problems: string[] = []
    if (!title.trim()) problems.push('The article needs a title.')
    const badSources = sources.filter((s) => sourceProblems(s).length > 0)
    if (badSources.length) problems.push(`${badSources.length === 1 ? 'Source' : 'Sources'} ${badSources.map((s) => s.n).join(', ')} ${badSources.length === 1 ? 'needs' : 'need'} fixing.`)
    if (missing.length) problems.push(`The text cites ${missing.map((n) => `[${n}]`).join(', ')}, which ${missing.length === 1 ? "isn't" : "aren't"} in the source list.`)
    if (mode === 'chapters' && blocks.some((b) => b.level > 0 && !b.title.trim())) problems.push('Every chapter and section needs a title.')
    if (problems.length) { setShowProblems(true); setError(problems.join(' ')); return }
    setSaving(true)
    setError('')
    try {
      if (suggest) onSuggested?.(await suggestLoreArticle(page, { title: title.trim(), body, sources: sourceList }, note.trim()))
      else onSaved(await updateLore({ title: title.trim(), body, sources: sourceList }))
    } catch (e) {
      setError(errorMessage(e, "Couldn't save"))
    } finally {
      setSaving(false)
    }
  }

  const toolButton = 'flex items-center justify-center w-8 h-8 rounded-lg text-text-secondary hover:text-text-primary hover:bg-[var(--fill)] disabled:opacity-35 disabled:pointer-events-none'
  const keepCaret = (e: React.MouseEvent): void => e.preventDefault()
  const chapterCount = blocks.filter((b) => b.level === 2).length

  return (
    <div className="space-y-5 max-w-4xl">
      {suggest && <SuggestIntro />}
      <label className="block text-xs text-text-muted">
        Title
        <input value={title} onChange={(e) => setTitle(e.target.value)} className={`${FIELD} mt-1 text-base font-semibold ${showProblems && !title.trim() ? BAD : ''}`} />
      </label>

      <section className="space-y-3">
        <div className="sticky top-0 z-10 -mx-2 px-2 py-2 glass-bar rounded-2xl flex flex-wrap items-center gap-2">
          <GlassSegmented options={ARTICLE_MODES} value={mode} onChange={switchMode} ariaLabel="Editor view" />
          {mode !== 'preview' && (
            <div className="flex items-center gap-0.5" title={hasCaret ? undefined : 'Click into the text first'}>
              <button type="button" onMouseDown={keepCaret} onClick={() => insert('**', '**', 'bold text')} disabled={!hasCaret} className={toolButton} title="Bold" aria-label="Bold"><Bold size={15} /></button>
              <button type="button" onMouseDown={keepCaret} onClick={() => insert('*', '*', 'italic text')} disabled={!hasCaret} className={toolButton} title="Italic" aria-label="Italic"><Italic size={15} /></button>
              <button type="button" onMouseDown={keepCaret} onClick={() => insert('[', '](https://)', 'link text', true)} disabled={!hasCaret} className={toolButton} title="Link" aria-label="Link"><Link2 size={15} /></button>
              <button type="button" onMouseDown={keepCaret} onClick={() => insert('\n> ', '\n', 'quote')} disabled={!hasCaret} className={toolButton} title="Quote" aria-label="Quote"><Quote size={15} /></button>
              <ThemedSelect
                value=""
                onChange={(v) => { if (v === 'new') setNewSource(true); else if (v) cite(Number(v)) }}
                options={citeOptions}
                placeholder="Cite a source…"
                searchable
                disabled={!hasCaret}
                title={hasCaret ? 'Puts [n] after the cursor' : 'Click into the text first'}
                className="rounded-full bg-[var(--fill)] px-3 py-1.5 text-xs text-text-primary w-44 ml-1"
                menuClassName="min-w-[24rem]"
              />
            </div>
          )}
        </div>

        {newSource && (
          <NewSourceForm
            onAdd={(s) => {
              const n = sources.reduce((m, r) => Math.max(m, r.n), 0) + 1
              setSources((rs) => [...rs, { ...s, n, key: newKey() }])
              setNewSource(false)
              cite(n)
            }}
            onCancel={() => setNewSource(false)}
          />
        )}

        {missing.length > 0 && (
          <p className="text-xs text-red-400 flex items-start gap-1.5">
            <TriangleAlert size={13} className="shrink-0 mt-px" />
            The text cites {missing.map((n) => `[${n}]`).join(', ')}, which {missing.length === 1 ? "isn't" : "aren't"} in the source list below. Add the source, or remove the number.
          </p>
        )}

        {mode === 'preview' ? (
          <div className="rounded-2xl border border-[var(--border)] p-4 md:p-6">
            {renderPreview({ ...page, title, body, sources: sourceList, chapters: chaptersOf(body) })}
          </div>
        ) : mode === 'text' ? (
          <label className="block text-xs text-text-muted">
            Start a chapter with <code>## </code>, a section inside it with <code>### </code>. Put a source&apos;s number in brackets after a fact, like <code>[4]</code>.
            <textarea value={plain} onChange={(e) => setPlain(e.target.value)} {...caret(setPlain)} rows={28} spellCheck className={`${FIELD} mt-1 font-mono text-xs leading-5`} />
          </label>
        ) : (
          <>
            <p className="text-xs text-text-muted">
              {chapterCount} {chapterCount === 1 ? 'chapter' : 'chapters'}. Write plain paragraphs; leave an empty line between them. Use <span className="text-text-secondary">Cite a source</span> to put a source&apos;s number after a fact.
            </p>
            <ol className="space-y-3">
              {blocks.map((b, i) => (
                <li key={b.key} className={`glass-card relative rounded-2xl p-3 space-y-2 ${b.level === 3 ? 'sm:ml-8' : ''}`}>
                  {b.level === 0 ? (
                    <p className="text-xs font-semibold text-text-muted">Opening text (before the first chapter)</p>
                  ) : (
                    <div className="flex items-center gap-2">
                      <ThemedSelect
                        value={String(b.level)}
                        onChange={(v) => patchBlock(b.key, { level: Number(v) as 2 | 3 })}
                        options={[{ value: '2', label: 'Chapter' }, { value: '3', label: 'Section' }]}
                        title="A section sits inside the chapter above it"
                        className={`${SELECT} w-[7.5rem] shrink-0`}
                      />
                      <input
                        data-block-title={b.key}
                        value={b.title}
                        onChange={(e) => patchBlock(b.key, { title: e.target.value })}
                        placeholder={b.level === 2 ? 'Chapter title' : 'Section title'}
                        className={`${FIELD} font-semibold ${showProblems && !b.title.trim() ? BAD : ''}`}
                      />
                      <button type="button" onClick={() => moveBlock(b.key, -1)} disabled={i === 0 || blocks[i - 1].level === 0} className={ICON_BTN} title="Move up" aria-label="Move up"><ArrowUp size={15} /></button>
                      <button type="button" onClick={() => moveBlock(b.key, 1)} disabled={i === blocks.length - 1} className={ICON_BTN} title="Move down" aria-label="Move down"><ArrowDown size={15} /></button>
                      <button
                        type="button"
                        onClick={() => arm(b.key, () => setBlocks((bs) => bs.filter((x) => x.key !== b.key)))}
                        className={`${ICON_BTN} ${armed === b.key ? 'text-red-400 hover:text-red-400' : ''}`}
                        title={armed === b.key ? 'Click again to delete it and its text' : 'Delete'}
                        aria-label="Delete"
                      >
                        {armed === b.key ? <span className="text-[11px] font-semibold px-1">Delete?</span> : <Trash2 size={15} />}
                      </button>
                    </div>
                  )}
                  <textarea
                    value={b.text}
                    onChange={(e) => patchBlock(b.key, { text: e.target.value })}
                    {...caret((v) => patchBlock(b.key, { text: v }))}
                    rows={rowsFor(b.text)}
                    spellCheck
                    placeholder="Write this part of the story…"
                    className={`${FIELD} leading-6`}
                  />
                  <div className="flex gap-3 text-xs">
                    <button type="button" onClick={() => addBlockAfter(b.key, 2)} className="text-text-muted hover:text-accent flex items-center gap-1"><Plus size={12} /> Chapter below</button>
                    <button type="button" onClick={() => addBlockAfter(b.key, 3)} className="text-text-muted hover:text-accent flex items-center gap-1"><Plus size={12} /> Section below</button>
                  </div>
                </li>
              ))}
            </ol>
            {blocks.length === 0 && (
              <button type="button" onClick={() => addBlockAfter(null, 2)} className={glassPillButton(false)}><Plus size={14} /> Add a chapter</button>
            )}
          </>
        )}
      </section>

      <SourcesEditor rows={sources} setRows={setSources} cited={cited} showProblems={showProblems} />

      {suggest && <SuggestNote value={note} onChange={setNote} />}
      {error && <p className="text-sm text-red-400">{error}</p>}
      <div className="flex gap-2 pb-4">
        <button onClick={() => void save()} disabled={saving || !dirty} className={glassPillButton(true)}>{saving ? (suggest ? 'Sending…' : 'Saving…') : (suggest ? 'Send suggestion' : 'Save')}</button>
        <button
          onClick={() => (dirty ? arm('cancel', onCancel) : onCancel())}
          disabled={saving}
          className={glassPillButton(false)}
        >
          {armed === 'cancel' ? 'Discard changes?' : 'Cancel'}
        </button>
      </div>
    </div>
  )
}

// ── Chronology ───────────────────────────────────────────────────────────

interface EventRow { key: string; date: string; text: string; sources: number[] }

/** The server sorts by the event's date with a missing month or day read as
 *  the first, then by the order sent; sort the same way so ties keep ours. */
const dateKey = (d: string): string => (d.length === 4 ? `${d}-01-01` : d.length === 7 ? `${d}-01` : d)
const byDate = (rows: EventRow[]): EventRow[] => rows.map((r, i) => [r, i] as const)
  .sort(([a, i], [b, j]) => dateKey(a.date).localeCompare(dateKey(b.date)) || i - j)
  .map(([r]) => r)

export function EventsEditor({ events, page, onSaved, onCancel, suggest = false, onSuggested }: {
  events: LoreEvent[]
  page: LorePage
  /** `page` is set when new sources were saved along with the events. */
  onSaved: (events: LoreEvent[], page?: LorePage) => void
  onCancel: () => void
  /** Send a suggestion for review instead of saving. */
  suggest?: boolean
  onSuggested?: (s: LoreSuggestion) => void
}): JSX.Element {
  const [note, setNote] = useState('')
  const [rows, setRows] = useState<EventRow[]>(() => events.map((e) => ({ key: newKey(), date: e.date, text: e.text, sources: e.sources })))
  const [sources, setSources] = useState<LoreSource[]>(page.sources)
  const [query, setQuery] = useState('')
  const [showProblems, setShowProblems] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [armed, arm] = useArm()
  const [focusKey, setFocusKey] = useState<string | null>(null)

  const have = useMemo(() => new Set(sources.map((s) => s.n)), [sources])
  const problemsOf = (r: EventRow): string[] => {
    const out: string[] = []
    const d = dateProblem(r.date, false)
    if (d) out.push(d)
    if (!r.text.trim()) out.push('Say what happened.')
    const gone = r.sources.filter((n) => !have.has(n))
    if (gone.length) out.push(`Source ${gone.join(', ')} isn't in the list.`)
    return out
  }
  const original = useMemo(() => JSON.stringify(events.map(({ date, text, sources: s }) => ({ date, text, sources: s }))), [events])
  const current = JSON.stringify(rows.map(({ date, text, sources: s }) => ({ date, text, sources: s })))
  const dirty = current !== original || sources.length !== page.sources.length

  const q = query.trim().toLowerCase()
  const visible = q ? rows.filter((r) => r.date.startsWith(q) || r.text.toLowerCase().includes(q)) : rows
  const patch = (key: string, p: Partial<EventRow>): void => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)))
  const move = (key: string, by: -1 | 1): void => setRows((rs) => {
    const i = rs.findIndex((r) => r.key === key)
    const j = i + by
    if (i < 0 || j < 0 || j >= rs.length) return rs
    const out = rs.slice()
    ;[out[i], out[j]] = [out[j], out[i]]
    return out
  })
  const add = (): void => {
    const key = newKey()
    setRows((rs) => [{ key, date: '', text: '', sources: [] }, ...rs])
    setQuery('')
    setFocusKey(key)
  }
  useEffect(() => {
    if (!focusKey) return
    const el = document.querySelector<HTMLElement>(`[data-event-key="${focusKey}"] input`)
    el?.scrollIntoView({ block: 'center' })
    el?.focus()
    setFocusKey(null)
  }, [focusKey])
  const addSource = (s: Omit<LoreSource, 'n'>): number => {
    const n = sources.reduce((m, x) => Math.max(m, x.n), 0) + 1
    setSources((ss) => [...ss, { ...s, n }])
    return n
  }

  const save = async (): Promise<void> => {
    const bad = rows.filter((r) => problemsOf(r).length > 0)
    if (bad.length) {
      setShowProblems(true)
      setQuery('')
      setError(`${bad.length} ${bad.length === 1 ? 'event needs' : 'events need'} fixing (marked in red).`)
      window.requestAnimationFrame(() => document.querySelector(`[data-event-key="${bad[0].key}"]`)?.scrollIntoView({ block: 'center' }))
      return
    }
    setSaving(true)
    setError('')
    try {
      if (suggest) {
        const plain = (list: Array<Pick<EventRow, 'date' | 'text' | 'sources'>>) => list.map((r) => ({ date: r.date, text: r.text.trim(), sources: r.sources }))
        onSuggested?.(await suggestLoreEvents(plain(events), plain(byDate(rows)), page.sources, sources, note.trim()))
        return
      }
      // New sources go into the article's list first: the server refuses an
      // event that cites a number the list doesn't have.
      const savedPage = sources.length !== page.sources.length ? await updateLore({ sources }) : undefined
      const sorted = byDate(rows)
      const saved = await updateLoreEvents(sorted.map((r) => ({ date: r.date, text: r.text.trim(), sources: r.sources })))
      onSaved(saved, savedPage)
    } catch (e) {
      setError(errorMessage(e, "Couldn't save"))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4 max-w-4xl">
      {suggest && <SuggestIntro />}
      <div className="sticky top-0 z-10 -mx-2 px-2 py-2 glass-bar rounded-2xl flex flex-wrap items-center gap-2">
        <button type="button" onClick={add} className={glassPillButton(true)}><Plus size={14} /> Add event</button>
        <div className={`${GLASS_SEARCH_WRAP} flex-1 min-w-[12rem] max-w-sm`}>
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find by year or words" className={`${GLASS_SEARCH} pl-9 pr-3`} />
        </div>
        <button type="button" onClick={() => setRows(byDate)} disabled={!!q} className={glassPillButton(false)} title="Put the list in date order now (saving does this too)"><ArrowUpDown size={14} /> Sort by date</button>
      </div>
      <p className="text-xs text-text-muted">
        {rows.length} events. Leave the day empty if only the month is known, and the month empty if only the year is. Events go in date order when you save; ones on the same date keep the order they have here.
      </p>

      <ol className="space-y-2">
        {visible.map((r) => {
          const i = rows.indexOf(r)
          const problems = showProblems ? problemsOf(r) : []
          const shownAs = r.date && !dateProblem(r.date, false)
            ? (precisionOf(r.date) === 'year' ? `Shown as “During the year” under ${r.date}` : `Shown as ${loreDateLabel(r.date, precisionOf(r.date))}`)
            : ''
          return (
            <li key={r.key} data-event-key={r.key} className={`glass-card relative rounded-2xl p-3 space-y-2 ${problems.length ? 'ring-1 ring-red-400/50' : ''}`}>
              <div className="flex flex-wrap items-center gap-2">
                <DateParts value={r.date} onChange={(date) => patch(r.key, { date })} invalid={showProblems} />
                {shownAs && <span className="text-[11px] text-text-muted">{shownAs}</span>}
                <div className="ml-auto flex items-center">
                  <button type="button" onClick={() => move(r.key, -1)} disabled={!!q || i === 0} className={ICON_BTN} title="Move up (for events on the same date)" aria-label="Move up"><ArrowUp size={15} /></button>
                  <button type="button" onClick={() => move(r.key, 1)} disabled={!!q || i === rows.length - 1} className={ICON_BTN} title="Move down (for events on the same date)" aria-label="Move down"><ArrowDown size={15} /></button>
                  <button
                    type="button"
                    onClick={() => (r.text.trim() ? arm(r.key, () => setRows((rs) => rs.filter((x) => x.key !== r.key))) : setRows((rs) => rs.filter((x) => x.key !== r.key)))}
                    className={`${ICON_BTN} ${armed === r.key ? 'text-red-400 hover:text-red-400' : ''}`}
                    title={armed === r.key ? 'Click again to delete' : 'Delete this event'}
                    aria-label="Delete event"
                  >
                    {armed === r.key ? <span className="text-[11px] font-semibold px-1">Delete?</span> : <Trash2 size={15} />}
                  </button>
                </div>
              </div>
              <textarea
                value={r.text}
                onChange={(e) => patch(r.key, { text: e.target.value })}
                rows={Math.max(2, Math.ceil(r.text.length / 90))}
                spellCheck
                placeholder="What happened? One or two sentences."
                className={`${FIELD} leading-6 ${showProblems && !r.text.trim() ? BAD : ''}`}
              />
              <CitePicker value={r.sources} sources={sources} onChange={(s) => patch(r.key, { sources: s })} onAddSource={addSource} />
              <Problems items={problems} />
            </li>
          )
        })}
      </ol>
      {q && visible.length === 0 && <p className="text-sm text-text-muted">No event matches “{query}”.</p>}

      {suggest && <SuggestNote value={note} onChange={setNote} />}
      {error && <p className="text-sm text-red-400">{error}</p>}
      <div className="flex gap-2 pb-4">
        <button onClick={() => void save()} disabled={saving || !dirty} className={glassPillButton(true)}>{saving ? (suggest ? 'Sending…' : 'Saving…') : (suggest ? 'Send suggestion' : 'Save')}</button>
        <button onClick={() => (dirty ? arm('cancel', onCancel) : onCancel())} disabled={saving} className={glassPillButton(false)}>
          {armed === 'cancel' ? 'Discard changes?' : 'Cancel'}
        </button>
      </div>
    </div>
  )
}
