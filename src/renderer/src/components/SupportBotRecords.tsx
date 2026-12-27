import { useEffect, useState } from 'react'
import { Loader2, Pencil, Trash2, X as XIcon } from 'lucide-react'
import {
  addSupportNote, deleteSupportConversation, deleteSupportMessage, deleteSupportNote, forgetSupportPerson,
  getSupportConversation, getSupportConversations, getSupportNotes, getSupportPeople, getSupportTickets,
  updateSupportConversation, updateSupportMessage, updateSupportNote, updateSupportTicket,
  type SupportConversation, type SupportMessage, type SupportNotes, type SupportPerson, type SupportTicket,
  type SupportTicketStatus,
} from '../lib/supportBotApi'
import { relativeTime } from './adminShared'
import { ADMIN_AREA, ADMIN_BTN, ADMIN_FIELD, ADMIN_ICON_BTN, CardChip, PageSection, Pane, QueueSearchField } from './adminQueue'
import ThemedSelect from './ThemedSelect'
import { EmptyPane, Loading, failToast as fail, supportError, useDebounced } from './supportBotShared'
import { askFirst } from '../lib/askFirst'

// Tickets, conversations and people for the Support bot admin tab (SupportBotAdminTab.tsx).

const PAGE = 50

// ── Tickets ─────────────────────────────────────────────────────────────────

const STATUS_LABELS: Record<SupportTicketStatus, string> = {
  open: 'Open', in_progress: 'In progress', resolved: 'Resolved', closed: "Closed (won't do)", duplicate: 'Duplicate',
}
const STATUS_OPTIONS = Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))

type TicketShow = 'active' | 'done' | 'all'

export function SupportTickets(): JSX.Element {
  const [show, setShow] = useState<TicketShow>('active')
  const [kind, setKind] = useState<'' | 'bug' | 'suggestion'>('')
  const [query, setQuery] = useState('')
  const q = useDebounced(query)
  const [rows, setRows] = useState<SupportTicket[] | null>(null)
  const [count, setCount] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<number | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    const status: SupportTicketStatus[] | undefined = show === 'active' ? ['open', 'in_progress']
      : show === 'done' ? ['resolved', 'closed', 'duplicate'] : undefined
    getSupportTickets({ status, kind: kind || undefined, q, limit: 200 }, ctrl.signal)
      .then((d) => { setRows(d.results); setCount(d.count); setError(null) })
      .catch((e) => { if (!ctrl.signal.aborted) setError(supportError(e, 'Could not load tickets.')) })
    return () => ctrl.abort()
  }, [show, kind, q])

  const replace = (t: SupportTicket): void => setRows((list) => (list ?? []).map((x) => (x.id === t.id ? t : x)))

  // Status is a quick change: the row moves at once and goes back if the service refuses.
  const setStatus = async (t: SupportTicket, status: SupportTicketStatus): Promise<void> => {
    replace({ ...t, status })
    try { replace(await updateSupportTicket(t.id, { status })) } catch (e) { replace(t); fail(`change #${t.id}`, e) }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {(['active', 'done', 'all'] as TicketShow[]).map((s) => (
          <CardChip key={s} active={show === s} onClick={() => setShow(s)}>{s === 'active' ? 'Open' : s === 'done' ? 'Done' : 'All'}</CardChip>
        ))}
        <span className="w-px h-5 bg-[var(--border)]" />
        {(['', 'bug', 'suggestion'] as const).map((k) => (
          <CardChip key={k || 'any'} active={kind === k} onClick={() => setKind(k)}>{k === '' ? 'Any kind' : k === 'bug' ? 'Bugs' : 'Ideas'}</CardChip>
        ))}
        <QueueSearchField value={query} onChange={setQuery} placeholder="Words in the title or summary" matches={rows?.length ?? 0} total={count} />
      </div>
      {error && <p className="text-xs text-red-400">{error}</p>}
      {!error && !rows && <Loading />}
      {rows && (
        <PageSection title={`Tickets${count ? ` · ${count}` : ''}`}>
          {!rows.length ? <EmptyPane>{query ? 'No ticket matches.' : 'Nothing here.'}</EmptyPane> : (
            <Pane list>
              {rows.map((t) => (
                <TicketRow key={t.id} ticket={t} open={open === t.id} onToggle={() => setOpen(open === t.id ? null : t.id)}
                  onStatus={(s) => void setStatus(t, s)} onSaved={replace} />
              ))}
            </Pane>
          )}
          {count > rows.length && <p className="text-[11px] text-text-muted text-center">Showing {rows.length} of {count}. Search to narrow it down.</p>}
        </PageSection>
      )}
    </>
  )
}

function TicketRow({ ticket: t, open, onToggle, onStatus, onSaved }: {
  ticket: SupportTicket
  open: boolean
  onToggle: () => void
  onStatus: (s: SupportTicketStatus) => void
  onSaved: (t: SupportTicket) => void
}): JSX.Element {
  const [notes, setNotes] = useState(t.staff_notes)
  const [dup, setDup] = useState(t.duplicate_of ? String(t.duplicate_of) : '')
  const [busy, setBusy] = useState(false)
  useEffect(() => { setNotes(t.staff_notes); setDup(t.duplicate_of ? String(t.duplicate_of) : '') }, [t])

  const save = async (): Promise<void> => {
    setBusy(true)
    try {
      const patch: { staff_notes?: string; duplicate_of?: number | null } = {}
      if (notes !== t.staff_notes) patch.staff_notes = notes
      const dupId = dup.trim() ? Number(dup.replace('#', '')) : null
      if (dupId !== t.duplicate_of) patch.duplicate_of = dupId
      onSaved(await updateSupportTicket(t.id, patch))
    } catch (e) {
      fail(`save #${t.id}`, e)
    } finally {
      setBusy(false)
    }
  }

  const detail = (label: string, text: string): JSX.Element | null => text ? (
    <div><p className="text-[11px] font-semibold text-text-muted">{label}</p><p className="text-xs text-text-secondary whitespace-pre-wrap">{text}</p></div>
  ) : null

  return (
    <div className="px-4 py-3 space-y-3">
      <div className="flex items-center gap-3">
        <button className="min-w-0 flex-1 text-left" onClick={onToggle}>
          <p className="text-sm font-semibold text-text-primary truncate">
            <span className="text-text-muted font-normal">#{t.id}</span> {t.title}
          </p>
          <p className="text-[11px] text-text-muted truncate">
            {t.kind === 'bug' ? 'Bug' : 'Idea'}{t.platform && ` · ${t.platform}`}{t.app_version && ` ${t.app_version}`}
            {' · '}{t.reporter_name || t.reporter_discord_id}{t.supporter_count > 1 && ` +${t.supporter_count - 1}`}
            {' · '}{relativeTime(t.created_at)}
          </p>
        </button>
        <ThemedSelect className={`${ADMIN_FIELD} !w-40 shrink-0 text-left`} value={t.status} options={STATUS_OPTIONS}
          onChange={(v) => onStatus(v as SupportTicketStatus)} title="Status" />
      </div>
      {open && (
        <div className="space-y-2.5">
          {detail('Summary', t.summary)}
          {detail('Steps', t.steps)}
          {detail('Expected', t.expected)}
          {detail('Actual', t.actual)}
          <textarea className={ADMIN_AREA} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Staff notes (only staff see these)" />
          <div className="flex flex-wrap items-center gap-2">
            <input className={`${ADMIN_FIELD} !w-40`} value={dup} onChange={(e) => setDup(e.target.value)} placeholder="Duplicate of #" />
            <button className={ADMIN_BTN.primary} disabled={busy || (notes === t.staff_notes && dup === (t.duplicate_of ? String(t.duplicate_of) : ''))} onClick={() => void save()}>
              {busy && <Loader2 size={13} className="animate-spin" />} Save
            </button>
            <p className="ml-auto text-[11px] text-text-muted">
              {t.reviewed_by_username && <>Last changed by {t.reviewed_by_username} · </>}{relativeTime(t.updated_at)}
              {t.conversation && <> · conversation {t.conversation}</>}
            </p>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Conversations ───────────────────────────────────────────────────────────

type ConvShow = 'open' | 'staff' | 'all'

export function SupportConversations({ user }: { user?: string } = {}): JSX.Element {
  const [show, setShow] = useState<ConvShow>(user ? 'all' : 'open')
  const [query, setQuery] = useState('')
  const q = useDebounced(query)
  const [rows, setRows] = useState<SupportConversation[] | null>(null)
  const [count, setCount] = useState(0)
  const [offset, setOffset] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<number | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    getSupportConversations({
      q, user, open: show === 'open' ? true : undefined, needsStaff: show === 'staff' ? true : undefined, limit: PAGE, offset,
    }, ctrl.signal)
      .then((d) => { setRows((r) => (offset ? [...(r ?? []), ...d.results] : d.results)); setCount(d.count); setError(null) })
      .catch((e) => { if (!ctrl.signal.aborted) setError(supportError(e, 'Could not load conversations.')) })
    return () => ctrl.abort()
  }, [show, q, user, offset])
  useEffect(() => { setOffset(0) }, [show, q, user])

  const replace = (c: SupportConversation): void => setRows((list) => (list ?? []).map((x) => (x.id === c.id ? { ...x, ...c } : x)))
  const remove = async (c: SupportConversation): Promise<void> => {
    if (!(await askFirst({ title: `Delete this conversation with ${c.discord_username || c.discord_user_id}?`, text: `${c.message_count === undefined ? 'Its messages go' : c.message_count === 1 ? 'Its one message goes' : `Its ${c.message_count} messages go`} too. This can’t be undone.`, action: 'Delete', danger: true }))) return
    try {
      await deleteSupportConversation(c.id)
      setRows((list) => (list ?? []).filter((x) => x.id !== c.id))
      setCount((n) => n - 1)
    } catch (e) {
      fail('delete the conversation', e)
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {(['open', 'staff', 'all'] as ConvShow[]).map((s) => (
          <CardChip key={s} active={show === s} onClick={() => setShow(s)}>{s === 'open' ? 'Open' : s === 'staff' ? 'Waiting for staff' : 'All'}</CardChip>
        ))}
        <QueueSearchField value={query} onChange={setQuery} placeholder="Name, Discord id, thread id or words said" matches={rows?.length ?? 0} total={count} />
      </div>
      {error && <p className="text-xs text-red-400">{error}</p>}
      {!error && !rows && <Loading />}
      {rows && (
        <PageSection title={`Conversations${count ? ` · ${count}` : ''}`}>
          {!rows.length ? <EmptyPane>{query ? 'Nothing matches.' : 'No conversations here.'}</EmptyPane> : (
            <Pane list>
              {rows.map((c) => (
                <ConversationRow key={c.id} conv={c} open={open === c.id} onToggle={() => setOpen(open === c.id ? null : c.id)}
                  onChange={replace} onDelete={() => void remove(c)} />
              ))}
            </Pane>
          )}
          {count > rows.length && (
            <div className="flex justify-center">
              <button className={ADMIN_BTN.quiet} onClick={() => setOffset(rows.length)}>Show more ({count - rows.length} left)</button>
            </div>
          )}
        </PageSection>
      )}
    </>
  )
}

function ConversationRow({ conv: c, open, onToggle, onChange, onDelete }: {
  conv: SupportConversation
  open: boolean
  onToggle: () => void
  onChange: (c: SupportConversation) => void
  onDelete: () => void
}): JSX.Element {
  const [full, setFull] = useState<SupportConversation | null>(null)
  useEffect(() => {
    if (!open) return
    const ctrl = new AbortController()
    getSupportConversation(c.id, ctrl.signal).then(setFull)
      .catch((e) => { if (!ctrl.signal.aborted) fail('load the conversation', e) })
    return () => ctrl.abort()
  }, [open, c.id])

  // Closing and the staff flag are quick switches: change at once, go back if refused.
  const patch = async (p: { needs_staff?: boolean; closed?: boolean }): Promise<void> => {
    const before = c
    onChange({ ...c, ...('needs_staff' in p ? { needs_staff: !!p.needs_staff } : {}), ...('closed' in p ? { closed_at: p.closed ? new Date().toISOString() : null, ...(p.closed ? { needs_staff: false } : {}) } : {}) })
    try {
      const saved = await updateSupportConversation(c.id, p)
      onChange(saved)
      setFull((f) => (f ? saved : f))
    } catch (e) {
      onChange(before)
      fail('change the conversation', e)
    }
  }

  const setMessages = (messages: SupportMessage[]): void => setFull((f) => (f ? { ...f, messages } : f))

  return (
    <div className="px-4 py-3 space-y-3">
      <div className="flex items-center gap-3">
        <button className="min-w-0 flex-1 text-left" onClick={onToggle}>
          <p className="text-sm font-semibold text-text-primary truncate">
            {c.discord_username || c.discord_user_id}
            {c.needs_staff && <span className="text-[11px] font-normal text-amber-400"> · waiting for staff</span>}
            {c.closed_at && <span className="text-[11px] font-normal text-text-muted"> · closed</span>}
          </p>
          <p className="text-[11px] text-text-muted truncate">
            {c.message_count ?? 0} messages · {relativeTime(c.updated_at)}
            {c.ticket_ids.length > 0 && <> · tickets {c.ticket_ids.map((id) => `#${id}`).join(', ')}</>}
            {c.last_message && <> · {c.last_message.role === 'assistant' ? 'Bot: ' : ''}{c.last_message.content}</>}
          </p>
        </button>
        <button className={ADMIN_BTN.quiet} onClick={() => void patch({ closed: !c.closed_at })}
          title={c.closed_at ? 'Open it again: the next message there continues it' : 'Close it: the next message there starts fresh'}>
          {c.closed_at ? 'Reopen' : 'Close'}
        </button>
        <button className={ADMIN_ICON_BTN} onClick={onDelete} title="Delete the conversation"><Trash2 size={14} /></button>
      </div>
      {open && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-text-muted">
            <span>Thread or channel <code className="font-mono">{c.key}</code> · user <code className="font-mono">{c.discord_user_id}</code></span>
            <button className={`${ADMIN_BTN.quiet} ml-auto`} onClick={() => void patch({ needs_staff: !c.needs_staff })}>
              {c.needs_staff ? 'Mark handled' : 'Mark waiting for staff'}
            </button>
          </div>
          {c.needs_staff && c.staff_reason && <p className="text-xs text-amber-400">Handed off: {c.staff_reason}</p>}
          {!full ? <Loading /> : !full.messages?.length ? <p className="text-xs text-text-muted">No messages left.</p> : (
            <div className="space-y-2">
              {full.messages.map((m) => (
                <MessageRow key={m.id} message={m}
                  onSaved={(next) => setMessages(full.messages!.map((x) => (x.id === next.id ? next : x)))}
                  onDeleted={() => setMessages(full.messages!.filter((x) => x.id !== m.id))} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function MessageRow({ message: m, onSaved, onDeleted }: {
  message: SupportMessage
  onSaved: (m: SupportMessage) => void
  onDeleted: () => void
}): JSX.Element {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(m.content)
  const [busy, setBusy] = useState(false)

  const save = async (): Promise<void> => {
    setBusy(true)
    try { onSaved(await updateSupportMessage(m.id, text)); setEditing(false) } catch (e) { fail('save the message', e) } finally { setBusy(false) }
  }
  const remove = async (): Promise<void> => {
    if (!(await askFirst({ title: 'Delete this message?', text: 'The bot will no longer remember it being said.', action: 'Delete', danger: true }))) return
    try { await deleteSupportMessage(m.id); onDeleted() } catch (e) { fail('delete the message', e) }
  }

  const bot = m.role === 'assistant'
  return (
    <div className={`rounded-xl px-3 py-2 ${bot ? 'bg-accent/10' : 'bg-[var(--fill)]'}`}>
      <div className="flex items-center gap-2">
        <p className="text-[11px] font-semibold text-text-muted flex-1">
          {bot ? 'Bot' : 'Member'} · {relativeTime(m.created_at)}
          {m.tool_calls.length > 0 && <> · used {m.tool_calls.map((t) => t.name).join(', ')}</>}
          {m.sources.length > 0 && <> · notes: {m.sources.map((s) => s.title).join(', ')}</>}
        </p>
        {!editing && <button className={ADMIN_ICON_BTN} onClick={() => { setText(m.content); setEditing(true) }} title="Edit"><Pencil size={12} /></button>}
        <button className={ADMIN_ICON_BTN} onClick={() => void remove()} title="Delete"><Trash2 size={12} /></button>
      </div>
      {editing ? (
        <div className="space-y-2 mt-1">
          <textarea className={ADMIN_AREA} rows={4} maxLength={8000} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="flex gap-2">
            <button className={ADMIN_BTN.primary} disabled={busy || !text.trim() || text === m.content} onClick={() => void save()}>Save</button>
            <button className={ADMIN_BTN.quiet} onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <p className="text-xs text-text-primary whitespace-pre-wrap break-words">{m.content}</p>
      )}
    </div>
  )
}

// ── People ──────────────────────────────────────────────────────────────────

export function SupportPeople(): JSX.Element {
  const [query, setQuery] = useState('')
  const q = useDebounced(query)
  const [rows, setRows] = useState<SupportPerson[] | null>(null)
  const [count, setCount] = useState(0)
  const [remembering, setRemembering] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    getSupportPeople(q, ctrl.signal)
      .then((d) => { setRows(d.results); setCount(d.count); setRemembering(d.remembering); setError(null) })
      .catch((e) => { if (!ctrl.signal.aborted) setError(supportError(e, 'Could not load people.')) })
    return () => ctrl.abort()
  }, [q])

  const setNotes = (id: string, n: number): void => setRows((list) => (list ?? []).map((p) => (p.discord_user_id === id ? { ...p, notes: n } : p)))

  return (
    <>
      <QueueSearchField value={query} onChange={setQuery} placeholder="Name, Discord id or words in a note" matches={rows?.length ?? 0} total={count} />
      {!remembering && <p className="text-[11px] text-amber-400">Remembering is off in Settings: the bot neither reads nor adds notes.</p>}
      {error && <p className="text-xs text-red-400">{error}</p>}
      {!error && !rows && <Loading />}
      {rows && (
        <PageSection title={`People${count ? ` · ${count}` : ''}`}>
          {!rows.length ? <EmptyPane>{query ? 'Nobody matches.' : 'Nobody has talked to the bot yet.'}</EmptyPane> : (
            <Pane list>
              {rows.map((p) => (
                <div key={p.discord_user_id} className="px-4 py-3 space-y-3">
                  <button className="w-full text-left" onClick={() => setOpen(open === p.discord_user_id ? null : p.discord_user_id)}>
                    <p className="text-sm font-semibold text-text-primary truncate">
                      {p.name || p.discord_user_id}
                      {p.waiting_for_staff && <span className="text-[11px] font-normal text-amber-400"> · waiting for staff</span>}
                    </p>
                    <p className="text-[11px] text-text-muted truncate">
                      <code className="font-mono">{p.discord_user_id}</code> · {p.conversations} conversation{p.conversations === 1 ? '' : 's'}
                      {' · '}{p.notes} note{p.notes === 1 ? '' : 's'}{p.last_seen && <> · seen {relativeTime(p.last_seen)}</>}
                    </p>
                  </button>
                  {open === p.discord_user_id && <PersonDetail person={p} onNotes={(n) => setNotes(p.discord_user_id, n)} />}
                </div>
              ))}
            </Pane>
          )}
        </PageSection>
      )}
    </>
  )
}

function PersonDetail({ person, onNotes }: { person: SupportPerson; onNotes: (n: number) => void }): JSX.Element {
  const [data, setData] = useState<SupportNotes | null>(null)
  const [adding, setAdding] = useState('')
  const [editing, setEditing] = useState<{ number: number; text: string } | null>(null)
  const [showChats, setShowChats] = useState(false)
  const id = person.discord_user_id

  useEffect(() => {
    const ctrl = new AbortController()
    getSupportNotes(id, ctrl.signal).then(setData).catch((e) => { if (!ctrl.signal.aborted) fail('load the notes', e) })
    return () => ctrl.abort()
  }, [id])

  const take = (d: SupportNotes): void => { setData(d); onNotes(d.notes.length) }
  const run = async (what: string, call: () => Promise<SupportNotes>): Promise<void> => {
    try { take(await call()) } catch (e) { fail(what, e) }
  }

  return (
    <div className="space-y-2">
      {!data ? <Loading /> : (
        <>
          {!data.notes.length && <p className="text-xs text-text-muted">No saved notes.</p>}
          {data.notes.map((n) => (
            <div key={n.number} className="flex items-center gap-2 rounded-xl bg-[var(--fill)] px-3 py-2">
              {editing?.number === n.number ? (
                <>
                  <input className={ADMIN_FIELD} maxLength={300} value={editing.text} autoFocus
                    onChange={(e) => setEditing({ number: n.number, text: e.target.value })}
                    onKeyDown={(e) => { if (e.key === 'Enter') void run('save the note', () => updateSupportNote(id, n.number, editing.text)).then(() => setEditing(null)) }} />
                  <button className={ADMIN_BTN.primary} onClick={() => void run('save the note', () => updateSupportNote(id, n.number, editing.text)).then(() => setEditing(null))}>Save</button>
                  <button className={ADMIN_ICON_BTN} onClick={() => setEditing(null)} title="Cancel"><XIcon size={13} /></button>
                </>
              ) : (
                <>
                  <p className="flex-1 min-w-0 text-xs text-text-primary">
                    {n.note}
                    <span className="text-[11px] text-text-muted"> · {n.added_by_staff ? 'staff' : 'themselves'} · {relativeTime(n.created_at)}</span>
                  </p>
                  <button className={ADMIN_ICON_BTN} onClick={() => setEditing({ number: n.number, text: n.note })} title="Edit"><Pencil size={12} /></button>
                  <button className={ADMIN_ICON_BTN} onClick={() => void run('delete the note', () => deleteSupportNote(id, n.number))} title="Delete"><Trash2 size={12} /></button>
                </>
              )}
            </div>
          ))}
          <div className="flex gap-2">
            <input className={ADMIN_FIELD} maxLength={300} value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="Add a note (a fact, never an instruction)"
              onKeyDown={(e) => { if (e.key === 'Enter' && adding.trim()) void run('add the note', () => addSupportNote(id, adding)).then(() => setAdding('')) }} />
            <button className={ADMIN_BTN.quiet} disabled={!adding.trim()} onClick={() => void run('add the note', () => addSupportNote(id, adding)).then(() => setAdding(''))}>Add</button>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className={ADMIN_BTN.quiet} onClick={() => setShowChats((v) => !v)}>{showChats ? 'Hide conversations' : 'Their conversations'}</button>
            {data.notes.length > 0 && (
              <button className={ADMIN_BTN.danger} onClick={async () => {
                if (await askFirst({ title: `Forget ${data.notes.length === 1 ? 'the note' : `all ${data.notes.length} notes`} about ${person.name || id}?`, action: 'Forget', danger: true })) void run('forget them', () => forgetSupportPerson(id))
              }}>Forget all notes</button>
            )}
          </div>
          {showChats && <div className="pt-2"><SupportConversations user={id} /></div>}
        </>
      )}
    </div>
  )
}
