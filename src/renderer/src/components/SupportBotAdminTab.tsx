import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Bot, Loader2, Power } from 'lucide-react'
import {
  forgetSupportThread, getSupportBotState, getSupportPrompts, getSupportSettings, getSupportStatus, setSupportThread,
  updateSupportPrompt, updateSupportSettings, SUPPORT_PROMPT_MAX,
  type SupportBotState, type SupportPrompt, type SupportSettings, type SupportSettingsPatch, type SupportStatus,
  type SupportThread, type SupportTuning,
} from '../lib/supportBotApi'
import { errorMessage } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { relativeTime } from './adminShared'
import { ADMIN_AREA, ADMIN_BTN, ADMIN_FIELD, CardChip, PageSection, Pane, PaneField, QueuePage, RefreshButton } from './adminQueue'
import ThemedCheckbox from './ThemedCheckbox'
import ThemedSelect from './ThemedSelect'
import { SupportConversations, SupportPeople, SupportTickets } from './SupportBotRecords'
import { SupportArticles, SupportFiles, SupportGaps } from './SupportBotKnowledge'
import { EmptyPane, Loading, supportError } from './supportBotShared'
import { askFirst } from '../lib/askFirst'
import Slider from './Slider'

// Admin tab for the Discord support bot (support-bot/): whether it answers, its settings, prompts, help
// content, tickets, every stored conversation, the notes it keeps about people, and the threads it follows.
// The service is reached through nginx at /juicewrld/support/ (lib/supportBotApi.ts). Terminal: `supportbot`.

type Section = 'overview' | 'settings' | 'prompts' | 'articles' | 'tickets' | 'conversations' | 'people' | 'gaps' | 'files'

const SECTIONS: { id: Section; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'settings', label: 'Settings' },
  { id: 'prompts', label: 'Prompts' },
  { id: 'articles', label: 'Help articles' },
  { id: 'tickets', label: 'Tickets' },
  { id: 'conversations', label: 'Conversations' },
  { id: 'people', label: 'People' },
  { id: 'gaps', label: 'Gaps' },
  { id: 'files', label: 'Indexed files' },
]

export default function SupportBotAdminTab(): JSX.Element {
  const [section, setSection] = useState<Section>('overview')
  const [settings, setSettings] = useState<SupportSettings | null>(null)
  const [state, setState] = useState<SupportBotState | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    const ctrl = new AbortController()
    getSupportSettings(ctrl.signal).then(setSettings).catch(() => {})
    getSupportBotState(ctrl.signal).then(setState).catch(() => {})
    return () => ctrl.abort()
  }, [refreshKey])

  // On/off is quick to undo, so the switch moves at once and goes back if the service refuses.
  const setAnswering = async (on: boolean): Promise<void> => {
    const before = settings
    setSettings((s) => (s ? { ...s, answering: on } : s))
    setState((s) => (s ? { ...s, answering: on } : s))
    try {
      setSettings(await updateSupportSettings({ answering: on }))
    } catch (e) {
      setSettings(before)
      setState((s) => (s && before ? { ...s, answering: before.answering } : s))
      showAppToast(`Couldn't turn the bot ${on ? 'on' : 'off'}: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
    }
  }

  const answering = settings?.answering ?? state?.answering
  return (
    <QueuePage
      title="Support bot"
      wide
      description={<>The Discord support bot: what it knows and says, what it filed, everything it stored, and the threads it
        follows. Changes reach the bot within 30 seconds, without a restart.</>}
      actions={<>
        {answering !== undefined && (
          <button onClick={() => void setAnswering(!answering)}
            title={answering ? 'Stop the bot reading and answering anything' : 'Let the bot answer again'}
            className={answering ? ADMIN_BTN.good : ADMIN_BTN.danger}>
            <Power size={13} /> {answering ? 'Answering' : 'Turned off'}
          </button>
        )}
        <RefreshButton onClick={() => setRefreshKey((k) => k + 1)} />
      </>}
      toolbar={
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-1 px-1">
          {SECTIONS.map((s) => (
            <CardChip key={s.id} active={section === s.id} onClick={() => setSection(s.id)}>{s.label}</CardChip>
          ))}
        </div>
      }
    >
      <div key={`${section}-${refreshKey}`} className="space-y-6">
        {section === 'overview' && <Overview state={state} onState={setState} onOpen={setSection} />}
        {section === 'settings' && <SettingsSection settings={settings} onSettings={setSettings} guilds={state?.presence.guilds ?? []} />}
        {section === 'prompts' && <PromptsSection />}
        {section === 'articles' && <SupportArticles />}
        {section === 'tickets' && <SupportTickets />}
        {section === 'conversations' && <SupportConversations />}
        {section === 'people' && <SupportPeople />}
        {section === 'gaps' && <SupportGaps />}
        {section === 'files' && <SupportFiles />}
      </div>
    </QueuePage>
  )
}

// ── Overview: status and live state ─────────────────────────────────────────

function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: 'good' | 'bad' }): JSX.Element {
  return (
    <div className="min-w-0">
      <p className="text-[11px] text-text-muted">{label}</p>
      <p className={`text-sm font-semibold truncate ${tone === 'good' ? 'text-emerald-400' : tone === 'bad' ? 'text-red-400' : 'text-text-primary'}`}>{value}</p>
    </div>
  )
}

function Overview({ state, onState, onOpen }: {
  state: SupportBotState | null
  onState: (s: SupportBotState) => void
  onOpen: (s: Section) => void
}): JSX.Element {
  const [status, setStatus] = useState<SupportStatus | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    getSupportStatus(ctrl.signal).then(setStatus)
      .catch((e) => { if (!ctrl.signal.aborted) setError(supportError(e, 'Could not reach the support service.')) })
    return () => ctrl.abort()
  }, [])

  const threadName = (t: SupportThread): string => t.name || `Thread ${t.thread_id}`
  const channelName = useCallback((id: string): string => {
    for (const g of state?.presence.guilds ?? []) {
      const c = g.channels.find((x) => x.id === id)
      if (c) return `#${c.name}`
    }
    return id ? `#${id}` : ''
  }, [state])

  // Following and staff-took-over are quick toggles: change the row at once, put it back if refused.
  const toggle = async (t: SupportThread, patch: { following?: boolean; staff_took_over?: boolean }): Promise<void> => {
    if (!state) return
    const swap = (rows: SupportThread[]): void => onState({ ...state, threads: rows })
    const next = { ...t, ...patch }
    swap(state.threads.map((x) => (x.thread_id === t.thread_id ? next : x)).filter((x) => x.following || x.staff_took_over))
    try {
      await setSupportThread(t.thread_id, patch)
    } catch (e) {
      swap(state.threads)
      showAppToast(`Couldn't change ${threadName(t)}: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
    }
  }

  const forget = async (t: SupportThread): Promise<void> => {
    if (!state || !(await askFirst({ title: `Forget ${threadName(t)}?`, text: 'The bot stops following it and its conversation starts over.', action: 'Forget', danger: true }))) return
    try {
      await forgetSupportThread(t.thread_id, true)
      onState({ ...state, threads: state.threads.filter((x) => x.thread_id !== t.thread_id) })
    } catch (e) {
      showAppToast(`Couldn't forget ${threadName(t)}: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
    }
  }

  const p = state?.presence
  return (
    <>
      {error && <p className="text-xs text-red-400">{error}</p>}
      <PageSection title="Status">
        {!status && !error ? <Loading /> : (
          <Pane>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <Stat label="Discord bot" value={p ? (p.online ? `Online${p.name ? ` · ${p.name}` : ''}` : p.seen_at ? `Last seen ${relativeTime(p.seen_at)}` : 'Never checked in') : '—'}
                tone={p ? (p.online ? 'good' : 'bad') : undefined} />
              <Stat label="Answering" value={state ? (state.answering ? 'Yes' : 'Turned off') : '—'} tone={state ? (state.answering ? 'good' : 'bad') : undefined} />
              <Stat label="Model server" value={status ? (status.model_server ? status.model : 'Down') : '—'} tone={status ? (status.model_server ? 'good' : 'bad') : undefined} />
              <Stat label="Embeddings" value={status ? (status.embeddings === null ? 'Keywords only' : status.embeddings ? status.embed_model : 'Down') : '—'}
                tone={status?.embeddings === false ? 'bad' : undefined} />
              <Stat label="Help articles" value={status ? `${status.articles} on · ${status.chunks} pieces` : '—'} />
              <Stat label="Open tickets" value={status ? `${status.open_tickets.bug ?? 0} bugs · ${status.open_tickets.suggestion ?? 0} ideas` : '—'} />
              <Stat label="Waiting for staff" value={status ? status.waiting_for_staff : '—'} tone={status?.waiting_for_staff ? 'bad' : undefined} />
              <Stat label="Running since" value={p?.started_at ? relativeTime(p.started_at) : '—'} />
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <button className={ADMIN_BTN.quiet} onClick={() => onOpen('tickets')}>Tickets</button>
              <button className={ADMIN_BTN.quiet} onClick={() => onOpen('conversations')}>Conversations</button>
              <button className={ADMIN_BTN.quiet} onClick={() => onOpen('gaps')}>Gaps</button>
            </div>
          </Pane>
        )}
      </PageSection>

      <PageSection title={`Threads${state?.threads.length ? ` · ${state.threads.length}` : ''}`}>
        {!state ? <Loading /> : !state.threads.length ? (
          <EmptyPane>The bot isn&apos;t following any thread. It follows one once it&apos;s mentioned there.</EmptyPane>
        ) : (
          <Pane list>
            {state.threads.map((t) => (
              <div key={t.thread_id} className="px-4 py-3 flex items-center gap-3">
                <div className="w-9 h-9 shrink-0 max-sm:hidden grid place-items-center rounded-xl bg-[var(--fill)] text-text-muted">
                  <Bot size={16} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-text-primary truncate">{threadName(t)}</p>
                  <p className="text-[11px] text-text-muted truncate">
                    {t.parent_id && <>{channelName(t.parent_id)} · </>}
                    {t.staff_took_over ? 'staff took over' : t.following ? 'answering follow-ups' : 'not following'}
                    {' · '}{t.updated_by === 'bot' ? 'by the bot' : t.updated_by ? `by ${t.updated_by}` : ''} {relativeTime(t.updated_at)}
                  </p>
                </div>
                <label className="flex items-center gap-2 text-[11px] text-text-secondary" title="Answer follow-ups here without a mention">
                  <ThemedCheckbox variant="switch" checked={t.following} onChange={(v) => void toggle(t, { following: v })} />
                  Follow
                </label>
                <label className="flex items-center gap-2 text-[11px] text-text-secondary" title="Stay quiet here until someone mentions the bot">
                  <ThemedCheckbox variant="switch" checked={t.staff_took_over} onChange={(v) => void toggle(t, { staff_took_over: v })} />
                  Staff
                </label>
                <button className={ADMIN_BTN.quiet} onClick={() => void forget(t)} title="Stop following and start its conversation over">Forget</button>
              </div>
            ))}
          </Pane>
        )}
      </PageSection>
    </>
  )
}

// ── Settings ────────────────────────────────────────────────────────────────

function IdPicker({ label, ids, options, onChange, hint }: {
  label: string
  ids: string[]
  options: { id: string; name: string }[]
  onChange: (ids: string[]) => void
  hint: string
}): JSX.Element {
  const [typed, setTyped] = useState('')
  const name = (id: string): string => options.find((o) => o.id === id)?.name ?? id
  const add = (id: string): void => {
    const clean = id.trim()
    if (/^\d{5,25}$/.test(clean) && !ids.includes(clean)) onChange([...ids, clean])
    setTyped('')
  }
  const left = options.filter((o) => !ids.includes(o.id))
  return (
    <div>
      <span className="block text-[11px] font-semibold text-text-muted mb-1.5">{label}</span>
      <div className="flex flex-wrap gap-1.5 mb-2">
        {!ids.length && <span className="text-[11px] text-text-muted">None</span>}
        {ids.map((id) => (
          <CardChip key={id} onClick={() => onChange(ids.filter((x) => x !== id))} title="Remove">{name(id)} ×</CardChip>
        ))}
      </div>
      <div className="flex gap-2">
        {left.length > 0 && (
          <ThemedSelect className={`${ADMIN_FIELD} !w-1/2 text-left`} value="" placeholder="Add…" searchable
            title={`Add to ${label}`} onChange={add} options={left.map((o) => ({ value: o.id, label: o.name }))} />
        )}
        <input className={ADMIN_FIELD} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Or paste an id"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(typed) } }} />
      </div>
      <p className="mt-1.5 text-[11px] text-text-muted">{hint}</p>
    </div>
  )
}

function TuningRow({ row, value, onChange }: {
  row: SupportTuning
  value: number | string | boolean | null | undefined
  onChange: (v: number | string | boolean | null | undefined) => void
}): JSX.Element {
  // `undefined` = unchanged, `null` = back to .env, anything else = new override.
  const shown = value === undefined ? row.value : value === null ? row.env_value : value
  const overridden = value === undefined ? row.overridden : value !== null
  return (
    <div className="px-4 py-3 flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-xs text-text-primary">{row.label}</p>
        <p className="text-[11px] text-text-muted">
          {overridden ? <>Set here · .env says {String(row.env_value)}</> : 'From .env'}
          {row.min !== null && row.max !== null && <> · {row.min} to {row.max}</>}
        </p>
      </div>
      {row.type === 'bool' ? (
        <ThemedCheckbox variant="switch" checked={Boolean(shown)} onChange={(v) => onChange(v)} />
      ) : (
        <input className={`${ADMIN_FIELD} !w-28 shrink-0 text-right`} value={String(shown)}
          inputMode={row.type === 'rate' ? 'text' : 'decimal'}
          onChange={(e) => {
            const raw = e.target.value
            if (row.type === 'rate') return onChange(raw)
            const n = Number(raw)
            onChange(raw.trim() === '' || Number.isNaN(n) ? raw : n)
          }} />
      )}
      <button className={`${ADMIN_BTN.quiet} ${overridden ? '' : 'invisible'}`} onClick={() => onChange(null)} title="Use the .env value again">
        Reset
      </button>
    </div>
  )
}

function SettingsSection({ settings, onSettings, guilds }: {
  settings: SupportSettings | null
  onSettings: (s: SupportSettings) => void
  guilds: SupportBotState['presence']['guilds']
}): JSX.Element {
  const [draft, setDraft] = useState<SupportSettingsPatch>({})
  const [saving, setSaving] = useState(false)
  if (!settings) return <Loading />

  const value = <K extends keyof SupportSettingsPatch>(k: K): NonNullable<SupportSettingsPatch[K]> =>
    (draft[k] ?? (settings as unknown as SupportSettingsPatch)[k]) as NonNullable<SupportSettingsPatch[K]>
  const set = (patch: SupportSettingsPatch): void => setDraft((d) => ({ ...d, ...patch }))
  const setTuning = (key: SupportTuning['key'], v: number | string | boolean | null | undefined): void =>
    setDraft((d) => {
      const tuning = { ...(d.tuning ?? {}) }
      if (v === undefined) delete tuning[key]
      else tuning[key] = v
      return { ...d, tuning }
    })
  const dirty = Object.keys(draft).some((k) => k !== 'tuning') || Object.keys(draft.tuning ?? {}).length > 0
  const channels = guilds.flatMap((g) => g.channels.map((c) => ({ id: c.id, name: c.kind === 'category' ? `${c.name} (category)` : `${c.kind === 'forum' ? 'forum ' : '#'}${c.name}` })))
  const roles = guilds.flatMap((g) => g.roles.map((r) => ({ id: r.id, name: `@${r.name}` })))

  const save = async (): Promise<void> => {
    setSaving(true)
    try {
      const body = { ...draft }
      if (body.tuning && !Object.keys(body.tuning).length) delete body.tuning
      onSettings(await updateSupportSettings(body))
      setDraft({})
      showAppToast('Support bot settings saved')
    } catch (e) {
      showAppToast(`Couldn't save: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <PageSection title="How it talks">
        <Pane>
          <PaneField label="Personality (tone only; the rules prompt always comes after it)">
            <textarea className={ADMIN_AREA} rows={4} maxLength={2000} value={value('personality')}
              onChange={(e) => set({ personality: e.target.value })} />
          </PaneField>
          <PaneField label={`Temperature · ${value('temperature').toFixed(2)} (0 sticks to the facts, 1 is loose)`}>
            <Slider min={0} max={1} step={0.05} value={value('temperature')} className="w-full"
              onChange={(e) => set({ temperature: Number(e.target.value) })} />
          </PaneField>
          <label className="flex items-center justify-between gap-3 text-xs text-text-primary">
            Let people ask it to remember things about them
            <ThemedCheckbox variant="switch" checked={value('remember_members')} onChange={(v) => set({ remember_members: v })} />
          </label>
        </Pane>
      </PageSection>

      <PageSection title="Where it answers">
        <Pane>
          <IdPicker label="Support channels, forums and categories" ids={value('support_channel_ids')} options={channels}
            onChange={(ids) => set({ support_channel_ids: ids })}
            hint="Every message there is answered without a mention. Added to the ones in the bot's .env." />
          <IdPicker label="Staff roles" ids={value('staff_role_ids')} options={roles}
            onChange={(ids) => set({ staff_role_ids: ids })}
            hint="Treated as staff in chat (the bot steps back when they write) and allowed to use /support." />
        </Pane>
      </PageSection>

      <PageSection title="Tuning">
        <Pane list>
          {settings.tuning.map((row) => (
            <TuningRow key={row.key} row={row} value={draft.tuning?.[row.key]} onChange={(v) => setTuning(row.key, v)} />
          ))}
        </Pane>
      </PageSection>

      <div className="flex items-center gap-2">
        <button className={ADMIN_BTN.primary} disabled={!dirty || saving} onClick={() => void save()}>
          {saving && <Loader2 size={13} className="animate-spin" />} Save
        </button>
        <button className={ADMIN_BTN.quiet} disabled={!dirty || saving} onClick={() => setDraft({})}>Discard</button>
        <p className="text-[11px] text-text-muted ml-auto">
          {settings.updated_by ? `Last changed by ${settings.updated_by} ` : 'Last changed '}{relativeTime(settings.updated_at)}
        </p>
      </div>
    </>
  )
}

// ── Prompts ─────────────────────────────────────────────────────────────────

function PromptsSection(): JSX.Element {
  const [prompts, setPrompts] = useState<SupportPrompt[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const ctrl = new AbortController()
    getSupportPrompts(ctrl.signal).then(setPrompts)
      .catch((e) => { if (!ctrl.signal.aborted) setError(supportError(e, 'Could not load the prompts.')) })
    return () => ctrl.abort()
  }, [])

  const edit = (p: SupportPrompt): void => { setOpen(p.key); setText(p.text) }
  const save = async (p: SupportPrompt): Promise<void> => {
    if (!text.trim() && !(await askFirst({ title: `Empty the ${p.label} prompt?`, text: 'The bot runs without it, and there is no default to go back to.', action: 'Empty it', danger: true }))) return
    setSaving(true)
    try {
      const saved = await updateSupportPrompt(p.key, text)
      setPrompts((list) => (list ?? []).map((x) => (x.key === p.key ? saved : x)))
      setOpen(null)
    } catch (e) {
      showAppToast(`Couldn't save ${p.label}: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
    } finally {
      setSaving(false)
    }
  }

  if (error) return <p className="text-xs text-red-400">{error}</p>
  if (!prompts) return <Loading />
  return (
    <PageSection title="Prompts">
      <p className="px-1 text-[11px] text-text-muted">
        What the bot sends the model. A change applies from the next message, and there is nothing to reset to, so copy a
        prompt before rewriting it. The rules prompt decides what the bot may do. Draft and gaps must keep asking for their JSON.
      </p>
      <Pane list>
        {prompts.map((p) => (
          <div key={p.key} className="px-4 py-3 space-y-2">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-text-primary">
                  {p.label} <code className="font-mono text-[11px] font-normal text-text-muted">{p.key}</code>
                  {!p.text && <span className="text-[11px] font-normal text-amber-400"> · empty</span>}
                </p>
                <p className="text-[11px] text-text-muted">
                  {p.used}{p.updated_at && <> · changed {relativeTime(p.updated_at)}{p.updated_by && ` by ${p.updated_by}`}</>}
                </p>
              </div>
              {open !== p.key && <button className={ADMIN_BTN.quiet} onClick={() => edit(p)}>Edit</button>}
            </div>
            {open === p.key ? (
              <>
                <textarea className={`${ADMIN_AREA} font-mono`} rows={12} maxLength={SUPPORT_PROMPT_MAX} value={text}
                  onChange={(e) => setText(e.target.value)} />
                <div className="flex items-center gap-2">
                  <button className={ADMIN_BTN.primary} disabled={saving || text === p.text} onClick={() => void save(p)}>
                    {saving && <Loader2 size={13} className="animate-spin" />} Save
                  </button>
                  <button className={ADMIN_BTN.quiet} disabled={saving} onClick={() => setOpen(null)}>Cancel</button>
                  <span className="ml-auto text-[11px] tabular-nums text-text-muted">{text.length} / {SUPPORT_PROMPT_MAX}</span>
                </div>
              </>
            ) : p.text && (
              <p className="text-[11px] text-text-secondary whitespace-pre-wrap line-clamp-3">{p.text}</p>
            )}
          </div>
        ))}
      </Pane>
    </PageSection>
  )
}
