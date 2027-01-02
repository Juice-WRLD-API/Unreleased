import { useEffect, useMemo, useRef, useState } from 'react'
import ThemedCheckbox from './ThemedCheckbox'
import ThemedDatePicker from './ThemedDatePicker'
import { HandCoins, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { ModalOverlay } from './Modal'
import ThemedSelect from './ThemedSelect'
import { useStore } from '../store/useStore'
import { useCanManage } from '../hooks/useChannelRoles'
import { canPropose as accountCanPropose } from '../lib/userApi'
import { loadAllSongs, type JWApiSong } from '../lib/juicewrldApi'
import { showAppToast } from '../lib/appToast'
import { errorMessage } from '../lib/format'
import {
  buyToInput, formatBuyDate, formatUsd, GROUP_BUY_OG, GROUP_BUY_OUTCOMES, groupBuysChanged, OG_LABEL, onGroupBuysChanged,
  OUTCOME_LABEL, proposeGroupBuy, songGroupBuys, type GroupBuy, type GroupBuyInput, type GroupBuyOg, type GroupBuyOutcome, type GroupBuyProposal,
} from '../lib/groupBuysApi'
import { askFirst } from '../lib/askFirst'

// Pieces shared by the Group buys page and the song page's block. Money is
// what fans listed, never verified: say "listed goal". No links are ever
// rendered from a buy's text (the server strips them anyway).

export const OUTCOME_TONE: Record<GroupBuyOutcome, string> = {
  finished: 'bg-emerald-500/15 text-emerald-400',
  not_finished: 'bg-red-500/15 text-red-400',
  ongoing: 'bg-amber-500/15 text-amber-400',
  unknown: 'bg-[var(--fill)] text-text-muted',
}

export function OutcomeBadge({ outcome }: { outcome: GroupBuyOutcome }): JSX.Element {
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${OUTCOME_TONE[outcome]}`}>
      {OUTCOME_LABEL[outcome]}
    </span>
  )
}

export function FakeBadge(): JSX.Element {
  return <span className="inline-flex px-1.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-red-500/15 text-red-400">Fake</span>
}

/** Anyone signed in proposes; trusted accounts review, and their own changes apply at once. */
export function useGroupBuyRoles(): { canPropose: boolean; canReview: boolean } {
  const account = useStore((s) => s.account)
  return { canPropose: accountCanPropose(account), canReview: useCanManage() }
}

function afterProposal(p: GroupBuyProposal, what: string): void {
  if (p.status === 'approved') {
    showAppToast(`${what} saved`, { tone: 'info' })
    groupBuysChanged()
  } else {
    showAppToast(`${what} sent for review`, { tone: 'info' })
  }
}

/** Proposes removing a buy, after asking. */
export async function proposeRemoveGroupBuy(buy: GroupBuy): Promise<void> {
  if (!(await askFirst({ title: `Remove the group buy “${buy.title}”?`, text: 'A trusted account has to approve it, unless you are one.', action: 'Remove', danger: true }))) return
  try {
    afterProposal(await proposeGroupBuy('delete', {}, buy.id), 'Removal')
  } catch (e) {
    showAppToast(errorMessage(e, "Couldn't remove the group buy"), { tone: 'error' })
  }
}

// ─── The song page's block ───────────────────────────────────────────────────

/** "Group buys" on a song. Nothing at all when it has none, except an Add button for anyone who can propose. */
export function SongGroupBuys({ songId, songName, className = '' }: { songId: number; songName: string; className?: string }): JSX.Element | null {
  const [buys, setBuys] = useState<GroupBuy[] | null>(null)
  const [turn, setTurn] = useState(0)
  const [editing, setEditing] = useState<GroupBuy | 'new' | null>(null)
  const { canPropose } = useGroupBuyRoles()

  useEffect(() => onGroupBuysChanged(() => setTurn((t) => t + 1)), [])
  useEffect(() => {
    let stale = false
    songGroupBuys(songId).then((b) => { if (!stale) setBuys(b) }, () => { if (!stale) setBuys([]) })
    return () => { stale = true }
  }, [songId, turn])

  const editor = editing && (
    <GroupBuyEditor
      buy={editing === 'new' ? null : editing}
      presetSongs={[{ id: songId, name: songName }]}
      onClose={() => setEditing(null)}
    />
  )
  if (!buys) return null
  if (buys.length === 0) {
    if (!canPropose) return null
    return (
      <>
        <button onClick={() => setEditing('new')} className={`${className} w-full flex items-center justify-center gap-2 py-2 text-xs text-text-muted hover:text-text-primary`}>
          <HandCoins size={13} /> Add a group buy for this song
        </button>
        {editor}
      </>
    )
  }
  return (
    <div className={className}>
      <div className="flex items-center gap-2 mb-2">
        <HandCoins size={14} className="text-text-muted" />
        <p className="text-[10px] font-semibold uppercase tracking-widest text-text-muted">Group buys</p>
        {canPropose && (
          <button onClick={() => setEditing('new')} title="Add a group buy" aria-label="Add a group buy" className="ml-auto p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-[var(--fill)]">
            <Plus size={13} />
          </button>
        )}
        <button
          onClick={() => useStore.getState().setActiveView('groupbuys')}
          className={`${canPropose ? '' : 'ml-auto '}text-[11px] text-text-muted hover:text-text-primary`}
        >
          All group buys
        </button>
      </div>
      <div className="space-y-2">
        {buys.map((b) => (
          <div key={b.id} className="rounded-xl bg-[var(--fill)] px-3 py-2.5 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <OutcomeBadge outcome={b.outcome} />
              {b.is_fake && <FakeBadge />}
              {b.blind && <span className="text-[11px] text-text-muted">Blind buy</span>}
              {canPropose && (
                <button onClick={() => setEditing(b)} title="Edit this group buy" aria-label="Edit this group buy" className="ml-auto p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-[var(--fill-strong)]">
                  <Pencil size={12} />
                </button>
              )}
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
              <dt className="text-text-muted">Listed goal</dt><dd className="text-text-primary">{formatUsd(b.goal_usd)}</dd>
              {b.raised_usd != null && <><dt className="text-text-muted">Listed raised</dt><dd className="text-text-primary">{formatUsd(b.raised_usd)}</dd></>}
              <dt className="text-text-muted">Started</dt><dd className="text-text-primary">{formatBuyDate(b.started_on)}</dd>
              <dt className="text-text-muted">Ended</dt><dd className="text-text-primary">{formatBuyDate(b.ended_on)}</dd>
              <dt className="text-text-muted">OG file surfaced</dt><dd className="text-text-primary">{OG_LABEL[b.og_surfaced]}</dd>
              {b.host && <><dt className="text-text-muted">Host</dt><dd className="text-text-primary truncate">{b.host}</dd></>}
            </dl>
            {(b.songs?.length ?? 0) > 1 && (
              <p className="mt-2 text-text-muted">
                Bundled: <span className="text-text-secondary">{b.songs!.filter((s) => s.id !== songId).map((s) => s.name).join(', ')}</span>
              </p>
            )}
            {b.notes && <p className="mt-2 text-text-secondary whitespace-pre-wrap leading-relaxed">{b.notes}</p>}
          </div>
        ))}
      </div>
      <p className="mt-1.5 text-[10px] text-text-muted">Amounts are what fans listed, not verified.</p>
      {editor}
    </div>
  )
}

// ─── The editor ──────────────────────────────────────────────────────────────

interface PickedSong { id: number; name: string; era?: string | null }

function SongPicker({ value, onChange }: { value: PickedSong[]; onChange: (v: PickedSong[]) => void }): JSX.Element {
  const [query, setQuery] = useState('')
  const [all, setAll] = useState<JWApiSong[] | null>(null)
  const [open, setOpen] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open || all) return
    loadAllSongs().then(setAll, () => setAll([]))
  }, [open, all])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent): void => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q || !all) return []
    const taken = new Set(value.map((s) => s.id))
    const out: JWApiSong[] = []
    for (const s of all) {
      if (taken.has(s.id) || !s.name.toLowerCase().includes(q)) continue
      out.push(s)
      if (out.length >= 8) break
    }
    return out
  }, [query, all, value])

  return (
    <div ref={boxRef} className="relative">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {value.map((s) => (
            <span key={s.id} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full bg-[var(--fill-strong)] text-xs text-text-primary">
              {s.name}
              <button onClick={() => onChange(value.filter((v) => v.id !== s.id))} aria-label={`Remove ${s.name}`} className="p-0.5 rounded-full text-text-muted hover:text-text-primary">
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="relative">
        <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
        <input
          value={query}
          onChange={(e) => { setQuery(e.target.value); setOpen(true) }}
          onFocus={() => setOpen(true)}
          placeholder={all || !open ? 'Add a song by name' : 'Loading songs…'}
          className={`${FIELD} pl-8`}
        />
      </div>
      {open && matches.length > 0 && (
        <div className="absolute z-10 left-0 right-0 mt-1 menu-glass is-panel !rounded-xl overflow-hidden">
          {matches.map((s) => (
            <button
              key={s.id}
              onClick={() => { onChange([...value, { id: s.id, name: s.name, era: s.era?.name }]); setQuery('') }}
              className="w-full text-left px-3 py-2 text-xs hover:bg-[var(--fill)] flex items-center gap-2"
            >
              <span className="text-text-primary truncate">{s.name}</span>
              <span className="ml-auto text-text-muted shrink-0">{s.era?.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

const FIELD = 'w-full px-3 py-2 rounded-lg bg-[var(--fill)] text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-accent/40'
const LABEL = 'block text-[11px] font-medium text-text-muted mb-1'

interface Draft {
  songs: PickedSong[]
  title: string
  goal: string
  raised: string
  started: string
  ended: string
  outcome: GroupBuyOutcome
  og: GroupBuyOg
  blind: boolean
  fake: boolean
  host: string
  notes: string
}

function draftFrom(buy: GroupBuy | null, presetSongs: PickedSong[]): Draft {
  return {
    songs: buy ? (buy.songs ?? []).map((s) => ({ id: s.id, name: s.name, era: s.era?.name })) : presetSongs,
    title: buy?.title ?? '',
    goal: buy?.goal_usd != null ? String(buy.goal_usd) : '',
    raised: buy?.raised_usd != null ? String(buy.raised_usd) : '',
    started: buy?.started_on ?? '',
    ended: buy?.ended_on ?? '',
    outcome: buy?.outcome ?? 'unknown',
    og: buy?.og_surfaced ?? 'unknown',
    blind: buy?.blind ?? false,
    fake: buy?.is_fake ?? false,
    host: buy?.host ?? '',
    notes: buy?.notes ?? '',
  }
}

function inputFrom(d: Draft): GroupBuyInput {
  return {
    title: d.title.trim(),
    songs: d.songs.map((s) => s.id),
    goal_usd: d.goal.trim() || null,
    raised_usd: d.raised.trim() || null,
    started_on: d.started || null,
    ended_on: d.ended || null,
    outcome: d.outcome,
    og_surfaced: d.og,
    blind: d.blind,
    is_fake: d.fake,
    host: d.host.trim(),
    notes: d.notes.trim(),
  }
}

const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const money = (v: unknown): number | null => {
  if (v == null || v === '') return null
  const n = Number(String(v).replace(/[$,\s]/g, ''))
  return Number.isFinite(n) ? n : NaN
}

/** Only the fields that differ from the buy, for an update proposal. */
function changedFields(next: GroupBuyInput, before: GroupBuyInput): GroupBuyInput {
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(next) as (keyof GroupBuyInput)[]) {
    const a = next[key]
    const b = before[key]
    const same = key === 'goal_usd' || key === 'raised_usd' ? money(a) === money(b)
      : key === 'songs' ? sameValue([...(a as number[])].sort(), [...((b as number[]) ?? [])].sort())
        : sameValue(a, b)
    if (!same) out[key] = a
  }
  return out as GroupBuyInput
}

/** Add (no `buy`) or edit a group buy. Sent as a proposal; a manager's applies at once. */
export function GroupBuyEditor({ buy = null, presetSongs = [], onClose }: {
  buy?: GroupBuy | null
  presetSongs?: PickedSong[]
  onClose: () => void
}): JSX.Element {
  const [draft, setDraft] = useState<Draft>(() => draftFrom(buy, presetSongs))
  const [editorNotes, setEditorNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { canReview } = useGroupBuyRoles()
  const set = <K extends keyof Draft>(key: K, value: Draft[K]): void => setDraft((d) => ({ ...d, [key]: value }))

  const goalBad = Number.isNaN(money(draft.goal)) || Number.isNaN(money(draft.raised))
  const datesBad = !!(draft.started && draft.ended && draft.ended < draft.started)
  const empty = !draft.title.trim() && draft.songs.length === 0

  const submit = async (): Promise<void> => {
    if (busy || goalBad || datesBad || empty) return
    const next = inputFrom(draft)
    const data = buy ? changedFields(next, buyToInput(buy)) : next
    if (buy && Object.keys(data).length === 0) { onClose(); return }
    setBusy(true)
    setError('')
    try {
      afterProposal(await proposeGroupBuy(buy ? 'update' : 'create', data, buy?.id, editorNotes.trim()), buy ? 'Edit' : 'Group buy')
      onClose()
    } catch (e) {
      setError(errorMessage(e, "Couldn't send it"))
    } finally {
      setBusy(false)
    }
  }

  const outcomeOptions = GROUP_BUY_OUTCOMES.map((o) => ({ value: o, label: OUTCOME_LABEL[o] }))
  const ogOptions = GROUP_BUY_OG.map((o) => ({ value: o, label: OG_LABEL[o] }))

  return (
    <ModalOverlay
      onClose={onClose}
      zIndexClassName="z-[170]"
      panelClassName="bg-surface border border-[var(--border)] rounded-t-2xl md:rounded-2xl shadow-2xl w-full md:max-w-lg max-h-[92svh]"
      minWidth={380} minHeight={420}
    >
      {({ onHandleMouseDown }) => (
        <div className="bg-surface w-full h-full flex flex-col min-h-0">
          <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)] shrink-0" onMouseDown={onHandleMouseDown}>
            <h2 className="flex items-center gap-2 text-text-primary text-sm font-semibold">
              {buy ? <Pencil size={15} /> : <Plus size={15} />} {buy ? 'Edit group buy' : 'Add a group buy'}
            </h2>
            <button onClick={onClose} aria-label="Close" className="p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-[var(--fill)]"><X size={16} /></button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto">
            <div className="px-5 py-4 space-y-4">
              <div>
                <span className={LABEL}>Songs</span>
                <SongPicker value={draft.songs} onChange={(v) => set('songs', v)} />
              </div>
              <label className="block">
                <span className={LABEL}>Title (defaults to the song names)</span>
                <input value={draft.title} onChange={(e) => set('title', e.target.value)} maxLength={255} className={FIELD} />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className={LABEL}>Listed goal (USD)</span>
                  <input value={draft.goal} onChange={(e) => set('goal', e.target.value)} inputMode="decimal" placeholder="Unknown" className={FIELD} />
                </label>
                <label className="block">
                  <span className={LABEL}>Listed raised (USD)</span>
                  <input value={draft.raised} onChange={(e) => set('raised', e.target.value)} inputMode="decimal" placeholder="Unknown" className={FIELD} />
                </label>
                <div>
                  <span className={LABEL}>Started</span>
                  <ThemedDatePicker value={draft.started} onChange={(v) => set('started', v)} title="Started" placeholder="Unknown" className={FIELD} />
                </div>
                <div>
                  <span className={LABEL}>Ended</span>
                  <ThemedDatePicker value={draft.ended} onChange={(v) => set('ended', v)} title="Ended" placeholder="Unknown" className={FIELD} />
                </div>
                <div>
                  <span className={LABEL}>Outcome</span>
                  <ThemedSelect value={draft.outcome} onChange={(v) => set('outcome', v as GroupBuyOutcome)} options={outcomeOptions} className={FIELD} />
                </div>
                <div>
                  <span className={LABEL}>OG file surfaced</span>
                  <ThemedSelect value={draft.og} onChange={(v) => set('og', v as GroupBuyOg)} options={ogOptions} className={FIELD} />
                </div>
              </div>
              <div className="flex flex-wrap gap-4 text-sm text-text-primary">
                <label className="inline-flex items-center gap-2">
                  <ThemedCheckbox checked={draft.blind} onChange={(v) => set('blind', v)} />
                  Blind buy (song not named beforehand)
                </label>
                <label className="inline-flex items-center gap-2">
                  <ThemedCheckbox checked={draft.fake} onChange={(v) => set('fake', v)} />
                  Fake or scam
                </label>
              </div>
              <label className="block">
                <span className={LABEL}>Host (a name only)</span>
                <input value={draft.host} onChange={(e) => set('host', e.target.value)} maxLength={120} className={FIELD} />
              </label>
              <label className="block">
                <span className={LABEL}>Notes</span>
                <textarea value={draft.notes} onChange={(e) => set('notes', e.target.value)} rows={3} maxLength={4000} className={`${FIELD} resize-y`} />
              </label>
              <p className="text-[11px] text-text-muted leading-relaxed">
                History only: no seller contact, invites or payment links. Links are removed when it's saved.
              </p>
              {!canReview && (
                <label className="block">
                  <span className={LABEL}>Note for the reviewer (optional)</span>
                  <input value={editorNotes} onChange={(e) => setEditorNotes(e.target.value)} maxLength={2000} className={FIELD} />
                </label>
              )}
              {(goalBad || datesBad || error) && (
                <p className="text-xs text-red-400">
                  {goalBad ? 'Amounts must be numbers.' : datesBad ? 'The end date is before the start.' : error}
                </p>
              )}
              <div className="flex gap-2 justify-end pt-1">
                {buy && (
                  <button
                    onClick={() => { onClose(); void proposeRemoveGroupBuy(buy) }}
                    className="mr-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-red-400 hover:bg-red-500/10"
                  >
                    <Trash2 size={13} /> Remove
                  </button>
                )}
                <button onClick={onClose} className="px-3 py-1.5 rounded-lg bg-[var(--fill)] text-text-primary text-xs">Cancel</button>
                <button onClick={() => { void submit() }} disabled={busy || goalBad || datesBad || empty} className="px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-medium disabled:opacity-50">
                  {canReview ? 'Save' : 'Send for review'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </ModalOverlay>
  )
}
