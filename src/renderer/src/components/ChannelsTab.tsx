import { useState } from 'react'
import { Loader2, Plus, Check, AlertCircle, Radio, Users, Power, X as XIcon } from 'lucide-react'
import type { Channel } from '../lib/channelApi'
import type { AdminUser } from '../lib/userApi'
import { discordHandle } from '../lib/format'
import {
  MEMBER_FLAGS, useChannelList, useToggleChannelActive, useChannelMembers,
  useCreateChannel, useEditChannel,
} from '../hooks/useChannelsAdmin'
import ThemedSelect from './ThemedSelect'
import {
  ADMIN_BTN, ADMIN_FIELD, CardLabel, CardThumb, Pane, PaneField, QueueCard, QueueEmpty, QueueList, QueuePage, RefreshButton,
} from './adminQueue'
import { glassPillButton } from './glassControls'

// Admin → Channels: the Files-tab sources (comp, redemptionz, …) and who can
// do what in each. One card per channel; opening it shows its name and
// description (not for the primary channel) and its members.

function CreatePane({ onCreated, onClose }: { onCreated: () => void; onClose: () => void }): JSX.Element {
  const { name, setName, description, setDescription, busy, error, submit } = useCreateChannel(() => { onCreated(); onClose() })

  return (
    <Pane className="mb-3">
      <div className="flex items-center gap-2">
        <p className="flex-1 text-sm font-semibold text-text-primary">New channel</p>
        <button onClick={onClose} title="Close" className="p-1.5 rounded-full text-text-muted hover:text-text-primary hover:bg-[var(--fill)]"><XIcon size={14} /></button>
      </div>
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Channel name - e.g. Sessions Comp" className={ADMIN_FIELD} />
      <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description (optional)" className={ADMIN_FIELD} />
      {error && <p className="text-xs text-red-400 flex items-center gap-1.5"><AlertCircle size={12} />{error}</p>}
      <div className="flex items-center gap-3">
        <p className="flex-1 text-[11px] text-text-muted leading-relaxed">
          An empty root folder is created on disk. Its inner structure is built later from the contributor dashboard.
        </p>
        <button onClick={submit} disabled={busy || !name.trim()} className={ADMIN_BTN.primary}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Create channel
        </button>
      </div>
    </Pane>
  )
}

function DetailsForm({ channel, onSaved }: { channel: Channel; onSaved: () => void }): JSX.Element {
  const { name, setName, description, setDescription, busy, error, save } = useEditChannel(channel, onSaved)
  const dirty = name.trim() !== channel.name || description.trim() !== (channel.description ?? '')

  return (
    <div className="space-y-2.5">
      <div className="grid sm:grid-cols-2 gap-2.5">
        <PaneField label="Name"><input value={name} onChange={(e) => setName(e.target.value)} className={ADMIN_FIELD} /></PaneField>
        <PaneField label="Description"><input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" className={ADMIN_FIELD} /></PaneField>
      </div>
      {error && <p className="text-xs text-red-400 flex items-center gap-1.5"><AlertCircle size={12} />{error}</p>}
      {dirty && (
        <div className="flex justify-end">
          <button onClick={save} disabled={busy || !name.trim()} className={ADMIN_BTN.primary}>
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Save
          </button>
        </div>
      )}
    </div>
  )
}

function Members({ channel, users }: { channel: Channel; users: AdminUser[] }): JSX.Element {
  const [addUserId, setAddUserId] = useState('')
  const { members, loading, busyUser, error, setFlag, addable, addMember } = useChannelMembers(channel.id, users)

  const onAdd = async (): Promise<void> => {
    const id = Number(addUserId)
    if (!id) return
    await addMember(id)
    setAddUserId('')
  }

  return (
    <div>
      <CardLabel><Users size={11} /> Members{members.length ? ` · ${members.length}` : ''}</CardLabel>
      <div className="flex items-center gap-2 mb-2.5">
        <ThemedSelect
          value={String(addUserId)}
          onChange={setAddUserId}
          searchable
          placeholder="Add a user…"
          options={addable.map((u) => ({ value: String(u.user_id), label: discordHandle(u) }))}
          className={`${ADMIN_FIELD} flex-1 min-w-0 flex items-center justify-between`}
        />
        <button onClick={onAdd} disabled={!addUserId} className={ADMIN_BTN.quiet}><Plus size={13} /> Add</button>
      </div>
      {error && <p className="text-xs text-red-400 mb-2 flex items-center gap-1.5"><AlertCircle size={12} />{error}</p>}
      {loading ? (
        <div className="flex justify-center py-6"><Loader2 size={16} className="animate-spin text-text-muted" /></div>
      ) : members.length === 0 ? (
        <p className="rounded-xl bg-[var(--fill)] px-3.5 py-3 text-xs text-text-muted">No members yet.</p>
      ) : (
        <div className="rounded-xl bg-[var(--fill)] divide-y divide-[var(--border)] overflow-hidden">
          {members.map((m) => (
            <div key={m.user_id} className="px-3.5 py-2.5">
              <div className="flex items-center gap-2 mb-1.5">
                <p className="text-[13px] font-medium text-text-primary flex-1 truncate">{m.username}</p>
                {busyUser === m.user_id && <Loader2 size={13} className="animate-spin text-text-muted" />}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {MEMBER_FLAGS.map(({ key, label }) => {
                  const on = !!m[key]
                  return (
                    <button
                      key={key as string}
                      onClick={() => setFlag(m.user_id, { [key]: !on })}
                      disabled={busyUser === m.user_id}
                      aria-pressed={on}
                      className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-medium transition-colors ${
                        on ? 'bg-accent/15 text-accent' : 'bg-[var(--fill)] text-text-muted hover:text-text-primary hover:bg-[var(--fill-strong)]'
                      }`}
                    >
                      {on && <Check size={11} />}{label}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export default function ChannelsTab(): JSX.Element {
  const { channels, users, loading, reload } = useChannelList()
  const [openId, setOpenId] = useState<number | null>(null)
  const [creating, setCreating] = useState(false)
  const { busyId, toggleActive } = useToggleChannelActive(reload)

  return (
    <QueuePage
      title="Channels"
      description="The sources in Files, and who can propose, review or manage in each."
      actions={<>
        <button onClick={() => setCreating((c) => !c)} className={glassPillButton(creating)}><Plus size={14} /> New channel</button>
        <RefreshButton onClick={reload} loading={loading} />
      </>}
    >
      {creating && <CreatePane onCreated={reload} onClose={() => setCreating(false)} />}
      {channels.length === 0 && <QueueEmpty loading={loading} title="No channels" />}
      <QueueList loading={loading && channels.length > 0}>
        {channels.map((c) => {
          const open = openId === c.id
          return (
            <QueueCard
              key={c.id}
              id={c.id}
              open={open}
              onToggle={() => setOpenId(open ? null : c.id)}
              muted={!c.is_active}
              leading={<CardThumb size="sm"><Radio size={16} className={c.is_active ? 'text-accent' : ''} /></CardThumb>}
              eyebrow={<>
                <span className="font-mono">{c.slug}</span>
                {c.is_primary && <span className="font-semibold text-accent">Primary</span>}
                {!c.is_active && <span className="font-semibold text-red-400">Off</span>}
              </>}
              title={c.name}
              meta={c.description ? <span className="truncate">{c.description}</span> : undefined}
            >
              {!c.is_primary && <DetailsForm key={`${c.id}:${c.name}:${c.description ?? ''}`} channel={c} onSaved={reload} />}
              <Members channel={c} users={users} />
              {!c.is_primary && (
                <div className="flex justify-end">
                  <button onClick={() => toggleActive(c)} disabled={busyId === c.id} className={c.is_active ? ADMIN_BTN.danger : ADMIN_BTN.good}>
                    {busyId === c.id ? <Loader2 size={13} className="animate-spin" /> : <Power size={13} />}
                    {c.is_active ? 'Deactivate' : 'Reactivate'}
                  </button>
                </div>
              )}
            </QueueCard>
          )
        })}
      </QueueList>
    </QueuePage>
  )
}
