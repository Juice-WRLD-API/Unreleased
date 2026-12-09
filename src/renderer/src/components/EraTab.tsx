import { useMemo, useState } from 'react'
import { Loader2, Plus, Check, AlertCircle, Clock, Trash2, X as XIcon } from 'lucide-react'
import type { Era } from '../lib/erasApi'
import { matchesQuery } from './adminShared'
import { useEraList, useCreateEra, useEditEra, sortByName } from '../hooks/useErasAdmin'
import {
  ADMIN_BTN, ADMIN_FIELD, CardThumb, Pane, PaneField, QueueCard, QueueEmpty, QueueError, QueueList, QueuePage, QueueSearchField, RefreshButton,
} from './adminQueue'
import { glassPillButton } from './glassControls'

// Admin → Eras: the periods songs are filed under. One card per era; opening
// it edits the era in place.

function CreatePane({ onCreated, onClose }: { onCreated: (era: Era) => void; onClose: () => void }): JSX.Element {
  const { name, setName, busy, error, submit } = useCreateEra((era) => { onCreated(era); onClose() })

  return (
    <Pane className="mb-3">
      <div className="flex items-center gap-2">
        <p className="flex-1 text-sm font-semibold text-text-primary">New era</p>
        <button onClick={onClose} title="Close" className="p-1.5 rounded-full text-text-muted hover:text-text-primary hover:bg-[var(--fill)]"><XIcon size={14} /></button>
      </div>
      <div className="flex items-center gap-2">
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') submit() }}
          placeholder="Era name - e.g. Late 2019" className={`${ADMIN_FIELD} flex-1`} />
        <button onClick={submit} disabled={busy || !name.trim()} className={ADMIN_BTN.primary}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Create era
        </button>
      </div>
      {error && <p className="text-xs text-red-400 flex items-center gap-1.5"><AlertCircle size={12} />{error}</p>}
    </Pane>
  )
}

function EraForm({ era, onSaved, onDeleted }: { era: Era; onSaved: (era: Era) => void; onDeleted: () => void }): JSX.Element {
  const {
    name, setName, description, setDescription, timeFrame, setTimeFrame, playCount, setPlayCount,
    busy, deleting, error, dirty, save, remove,
  } = useEditEra(era, onSaved, onDeleted)

  return (
    <>
      <div className="grid sm:grid-cols-2 gap-2.5">
        <PaneField label="Name"><input value={name} onChange={(e) => setName(e.target.value)} className={ADMIN_FIELD} /></PaneField>
        <PaneField label="Time frame"><input value={timeFrame} onChange={(e) => setTimeFrame(e.target.value)} placeholder="e.g. January - June 2018" className={ADMIN_FIELD} /></PaneField>
        <PaneField label="Description"><input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" className={ADMIN_FIELD} /></PaneField>
        <PaneField label="Play count"><input type="number" value={playCount} onChange={(e) => setPlayCount(e.target.value)} className={`${ADMIN_FIELD} tabular-nums`} /></PaneField>
      </div>
      {error && <p className="text-xs text-red-400 flex items-center gap-1.5"><AlertCircle size={12} />{error}</p>}
      <div className="flex items-center justify-end gap-2">
        <button onClick={remove} disabled={deleting} className={ADMIN_BTN.danger}>
          {deleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />} Delete
        </button>
        <button onClick={save} disabled={busy || !dirty || !name.trim()} className={ADMIN_BTN.primary}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Save changes
        </button>
      </div>
    </>
  )
}

export default function EraTab(): JSX.Element {
  const { eras, setEras, loading, error, selectedId, setSelectedId, reload } = useEraList()
  const [creating, setCreating] = useState(false)
  const [query, setQuery] = useState('')
  const visible = useMemo(() => eras.filter((e) => matchesQuery(query, e.name, e.time_frame, e.description, `#${e.id}`)), [eras, query])

  return (
    <QueuePage
      title="Eras"
      description="The periods of Juice's work that songs are filed under."
      actions={<>
        <button onClick={() => setCreating((c) => !c)} className={glassPillButton(creating)}><Plus size={14} /> New era</button>
        <RefreshButton onClick={reload} loading={loading} />
      </>}
      toolbar={<QueueSearchField value={query} onChange={setQuery} placeholder="Search eras" matches={visible.length} total={eras.length} />}
    >
      {error && <QueueError message={error} />}
      {creating && (
        <CreatePane onClose={() => setCreating(false)}
          onCreated={(era) => { setEras((prev) => sortByName([...prev, era])); setQuery(''); setSelectedId(era.id) }} />
      )}
      {eras.length === 0 && !error && <QueueEmpty loading={loading} title="No eras" />}
      {eras.length > 0 && visible.length === 0 && <QueueEmpty title="No matches" hint="Nothing matches that search." />}
      <QueueList loading={loading && eras.length > 0}>
        {visible.map((e) => {
          const open = selectedId === e.id
          return (
            <QueueCard
              key={e.id}
              id={e.id}
              open={open}
              onToggle={() => setSelectedId(open ? null : e.id)}
              leading={<CardThumb size="sm"><Clock size={16} /></CardThumb>}
              eyebrow={<>
                <span>#{e.id}</span>
                <span className="tabular-nums">{e.play_count.toLocaleString()} plays</span>
              </>}
              title={e.name}
              meta={e.time_frame ? <span className="truncate">{e.time_frame}</span> : undefined}
            >
              <EraForm
                key={e.id}
                era={e}
                onSaved={(updated) => setEras((prev) => sortByName(prev.map((x) => x.id === updated.id ? updated : x)))}
                onDeleted={() => { setEras((prev) => prev.filter((x) => x.id !== e.id)); setSelectedId(null) }}
              />
            </QueueCard>
          )
        })}
      </QueueList>
    </QueuePage>
  )
}
