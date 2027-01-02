import { useEffect, useState } from 'react'
import { Loader2, Sparkles, Trash2 } from 'lucide-react'
import {
  clearSupportGaps, createSupportArticle, deleteSupportArticle, deleteSupportGap, getSupportArticles, getSupportFiles,
  getSupportGaps, removeSupportFile, updateSupportArticle,
  type SupportArticle, type SupportGaps as Gaps, type SupportIndexedFile,
} from '../lib/supportBotApi'
import { showAppToast } from '../lib/appToast'
import { relativeTime } from './adminShared'
import { ADMIN_AREA, ADMIN_BTN, ADMIN_FIELD, ADMIN_ICON_BTN, CardChip, PageSection, Pane, PaneField, QueueSearchField } from './adminQueue'
import ThemedCheckbox from './ThemedCheckbox'
import { EmptyPane, Loading, failToast as fail, supportError, useDebounced } from './supportBotShared'
import { askFirst } from '../lib/askFirst'

// Help articles and drafts, gaps and indexed files for the Support bot admin tab (SupportBotAdminTab.tsx).

// ── Articles ────────────────────────────────────────────────────────────────

type ArticleShow = 'live' | 'drafts'

export function SupportArticles(): JSX.Element {
  const [show, setShow] = useState<ArticleShow>('live')
  const [query, setQuery] = useState('')
  const q = useDebounced(query)
  const [rows, setRows] = useState<SupportArticle[] | null>(null)
  const [count, setCount] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<number | 'new' | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    getSupportArticles({ q, draft: show === 'drafts' }, ctrl.signal)
      .then((d) => { setRows(d.results); setCount(d.count); setError(null) })
      .catch((e) => { if (!ctrl.signal.aborted) setError(supportError(e, 'Could not load help articles.')) })
    return () => ctrl.abort()
  }, [show, q])

  const replace = (a: SupportArticle): void => setRows((list) => {
    const rest = (list ?? []).filter((x) => x.id !== a.id)
    // An approved draft leaves the drafts list.
    return a.draft === (show === 'drafts') ? [...rest, a].sort((x, y) => x.title.localeCompare(y.title)) : rest
  })

  // Switching an article on or off is quick to undo: change at once, go back if refused.
  const toggle = async (a: SupportArticle, enabled: boolean): Promise<void> => {
    setRows((list) => (list ?? []).map((x) => (x.id === a.id ? { ...x, enabled } : x)))
    try {
      replace(await updateSupportArticle(a.id, { enabled }))
    } catch (e) {
      setRows((list) => (list ?? []).map((x) => (x.id === a.id ? a : x)))
      fail(`switch ${a.title} ${enabled ? 'on' : 'off'}`, e)
    }
  }

  const remove = async (a: SupportArticle): Promise<void> => {
    if (!(await askFirst({ title: `Delete “${a.title}”?`, text: 'Switching it off keeps it; deleting can’t be undone.', action: 'Delete', danger: true }))) return
    try {
      await deleteSupportArticle(a.id)
      setRows((list) => (list ?? []).filter((x) => x.id !== a.id))
      setCount((n) => n - 1)
    } catch (e) {
      fail(`delete ${a.title}`, e)
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <CardChip active={show === 'live'} onClick={() => setShow('live')}>Articles</CardChip>
        <CardChip active={show === 'drafts'} onClick={() => setShow('drafts')}>Drafts to review</CardChip>
        <QueueSearchField value={query} onChange={setQuery} placeholder="Words in the title or text" matches={rows?.length ?? 0} total={count} />
        <button className={ADMIN_BTN.primary} onClick={() => setOpen('new')}>New article</button>
      </div>
      {open === 'new' && (
        <Pane>
          <ArticleEditor onCancel={() => setOpen(null)} onSaved={(a) => { setOpen(null); if (show === 'live') { replace(a); setCount((n) => n + 1) } }} />
        </Pane>
      )}
      {error && <p className="text-xs text-red-400">{error}</p>}
      {!error && !rows && <Loading />}
      {rows && (
        <PageSection title={`${show === 'drafts' ? 'Drafts' : 'Help articles'}${count ? ` · ${count}` : ''}`}>
          {show === 'drafts' && (
            <p className="px-1 text-[11px] text-text-muted">
              Written by the model from solved threads (/support learn). They stay off until you switch them on.
            </p>
          )}
          {!rows.length ? <EmptyPane>{query ? 'Nothing matches.' : show === 'drafts' ? 'No drafts waiting.' : 'No help articles yet.'}</EmptyPane> : (
            <Pane list>
              {rows.map((a) => (
                <div key={a.id} className="px-4 py-3 space-y-3">
                  <div className="flex items-center gap-3">
                    <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(open === a.id ? null : a.id)}>
                      <p className={`text-sm font-semibold truncate ${a.enabled ? 'text-text-primary' : 'text-text-muted'}`}>{a.title}</p>
                      <p className="text-[11px] text-text-muted truncate">
                        #{a.id} · {a.chunk_count} piece{a.chunk_count === 1 ? '' : 's'}
                        {a.source && ` · from ${a.source}`}{a.updated_by && ` · ${a.updated_by}`} · {relativeTime(a.updated_at)}
                      </p>
                    </button>
                    <label className="flex items-center gap-2 text-[11px] text-text-secondary" title={a.draft ? 'Approve: the bot starts using it' : 'The bot uses it'}>
                      <ThemedCheckbox variant="switch" checked={a.enabled} onChange={(v) => void toggle(a, v)} />
                      {a.draft ? 'Approve' : 'On'}
                    </label>
                    <button className={ADMIN_ICON_BTN} onClick={() => void remove(a)} title="Delete"><Trash2 size={14} /></button>
                  </div>
                  {open === a.id && <ArticleEditor article={a} onCancel={() => setOpen(null)} onSaved={(x) => { replace(x); setOpen(null) }} />}
                </div>
              ))}
            </Pane>
          )}
        </PageSection>
      )}
    </>
  )
}

function ArticleEditor({ article, onSaved, onCancel }: {
  article?: SupportArticle
  onSaved: (a: SupportArticle) => void
  onCancel: () => void
}): JSX.Element {
  const [title, setTitle] = useState(article?.title ?? '')
  const [body, setBody] = useState(article?.body ?? '')
  const [busy, setBusy] = useState(false)
  const changed = !article || title !== article.title || body !== article.body

  const save = async (): Promise<void> => {
    setBusy(true)
    try {
      onSaved(article ? await updateSupportArticle(article.id, { title, body }) : await createSupportArticle({ title, body }))
    } catch (e) {
      fail('save the article', e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      <PaneField label="Title">
        <input className={ADMIN_FIELD} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
      </PaneField>
      <PaneField label="Text (Markdown; each heading becomes its own search result)">
        <textarea className={`${ADMIN_AREA} font-mono`} rows={12} maxLength={20000} value={body} onChange={(e) => setBody(e.target.value)} />
      </PaneField>
      <div className="flex items-center gap-2">
        <button className={ADMIN_BTN.primary} disabled={busy || !changed || !title.trim() || !body.trim()} onClick={() => void save()}>
          {busy && <Loader2 size={13} className="animate-spin" />} {article ? 'Save' : 'Add article'}
        </button>
        <button className={ADMIN_BTN.quiet} disabled={busy} onClick={onCancel}>Cancel</button>
        <span className="ml-auto text-[11px] tabular-nums text-text-muted">{body.length} / 20000</span>
      </div>
    </div>
  )
}

// ── Gaps ────────────────────────────────────────────────────────────────────

export function SupportGaps(): JSX.Element {
  const [days, setDays] = useState(14)
  const [data, setData] = useState<Gaps | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [grouping, setGrouping] = useState(false)

  useEffect(() => {
    const ctrl = new AbortController()
    setData(null)
    getSupportGaps(days, false, ctrl.signal).then((d) => { setData(d); setError(null) })
      .catch((e) => { if (!ctrl.signal.aborted) setError(supportError(e, 'Could not load gaps.')) })
    return () => ctrl.abort()
  }, [days])

  const group = async (): Promise<void> => {
    setGrouping(true)
    try { setData(await getSupportGaps(days, true)) } catch (e) { fail('group the questions', e) } finally { setGrouping(false) }
  }
  const remove = async (id: number): Promise<void> => {
    try {
      await deleteSupportGap(id)
      setData((d) => (d ? { ...d, count: d.count - 1, questions: d.questions.filter((x) => x.id !== id) } : d))
    } catch (e) {
      fail('delete the question', e)
    }
  }
  const clear = async (): Promise<void> => {
    if (!(await askFirst({ title: 'Mark every question so far as dealt with?', text: 'Do it once articles cover them.', action: 'Mark them' }))) return
    try {
      const { cleared } = await clearSupportGaps()
      setData((d) => (d ? { ...d, count: 0, questions: [], topics: null } : d))
      showAppToast(`Marked ${cleared} question${cleared === 1 ? '' : 's'} as dealt with`)
    } catch (e) {
      fail('clear the gaps', e)
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {[7, 14, 30, 90].map((n) => <CardChip key={n} active={days === n} onClick={() => setDays(n)}>{n} days</CardChip>)}
        <button className={`${ADMIN_BTN.quiet} ml-auto`} disabled={grouping || !data?.count} onClick={() => void group()}>
          {grouping ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />} Group into topics
        </button>
        <button className={ADMIN_BTN.danger} disabled={!data?.count} onClick={() => void clear()}>Mark all dealt with</button>
      </div>
      <p className="px-1 text-[11px] text-text-muted">
        Questions no help article matched (and no song lookup or ticket covered): what to write about next.
      </p>
      {error && <p className="text-xs text-red-400">{error}</p>}
      {!error && !data && <Loading />}
      {data?.topics && (
        <PageSection title="Topics">
          <Pane list>
            {data.topics.map((t) => (
              <div key={t.topic} className="px-4 py-3">
                <p className="text-sm font-semibold text-text-primary">{t.topic} <span className="text-[11px] font-normal text-text-muted">· {t.count}</span></p>
                <p className="text-[11px] text-text-muted">{t.examples.slice(0, 3).join(' · ')}</p>
              </div>
            ))}
          </Pane>
        </PageSection>
      )}
      {data && (
        <PageSection title={`Questions${data.count ? ` · ${data.count}` : ''}`}>
          {!data.questions.length ? <EmptyPane>Nothing unanswered in the last {days} days.</EmptyPane> : (
            <Pane list>
              {data.questions.map((g) => (
                <div key={g.id} className="px-4 py-2.5 flex items-center gap-3">
                  <p className="flex-1 min-w-0 text-xs text-text-primary">{g.question}</p>
                  <span className="shrink-0 text-[11px] text-text-muted">{relativeTime(g.created_at)}</span>
                  <button className={ADMIN_ICON_BTN} onClick={() => void remove(g.id)} title="Delete"><Trash2 size={13} /></button>
                </div>
              ))}
            </Pane>
          )}
          {data.count > data.questions.length && <p className="text-[11px] text-text-muted text-center">The latest {data.questions.length} of {data.count}.</p>}
        </PageSection>
      )}
    </>
  )
}

// ── Indexed files ───────────────────────────────────────────────────────────

export function SupportFiles(): JSX.Element {
  const [rows, setRows] = useState<SupportIndexedFile[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    getSupportFiles(ctrl.signal).then(setRows)
      .catch((e) => { if (!ctrl.signal.aborted) setError(supportError(e, 'Could not load indexed files.')) })
    return () => ctrl.abort()
  }, [])

  const remove = async (f: SupportIndexedFile): Promise<void> => {
    if (!(await askFirst({ title: `Take ${f.path} out of help search?`, text: 'It comes back the next time support_index runs over it.', action: 'Take out', danger: true }))) return
    try {
      await removeSupportFile(f.source)
      setRows((list) => (list ?? []).filter((x) => x.source !== f.source))
    } catch (e) {
      fail(`remove ${f.path}`, e)
    }
  }

  if (error) return <p className="text-xs text-red-400">{error}</p>
  if (!rows) return <Loading />
  return (
    <PageSection title={`Indexed files${rows.length ? ` · ${rows.length}` : ''}`}>
      <p className="px-1 text-[11px] text-text-muted">
        Markdown files on the server that <code className="font-mono">support_index</code> put into help search. They can&apos;t be
        edited here; turn one into an article with <code className="font-mono">support_import</code> to edit it from the app.
      </p>
      {!rows.length ? <EmptyPane>No files are indexed; help search uses articles only.</EmptyPane> : (
        <Pane list>
          {rows.map((f) => (
            <div key={f.source} className="px-4 py-2.5 flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-mono text-text-primary truncate">{f.path}</p>
                <p className="text-[11px] text-text-muted">{f.chunks} piece{f.chunks === 1 ? '' : 's'} · {relativeTime(f.updated_at)}</p>
              </div>
              <button className={ADMIN_ICON_BTN} onClick={() => void remove(f)} title="Take out of search"><Trash2 size={13} /></button>
            </div>
          ))}
        </Pane>
      )}
    </PageSection>
  )
}
