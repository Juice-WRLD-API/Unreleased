import { useState } from 'react'
import { ModalOverlay, LockToggle } from './Modal'
import { X, Plus, Check, Trash2, Pencil, Hash } from 'lucide-react'
import { createChannel, updateChannel, deleteChannel, type NewsChannel } from '../lib/newsApi'
import { errorMessage } from '../lib/format'

interface EditorProps {
  channels: NewsChannel[]
  // Called after any successful change so the parent can refetch the list.
  onChanged: () => void
}

interface Props extends EditorProps {
  onClose: () => void
}

// The add/rename/delete list on its own, so the admin console's News channels
// tab can host it without the modal chrome.
/** `page`: the admin console's tab, as glass panes on the backdrop; otherwise
 *  the plain rows of the News feed's dialog. */
export function NewsChannelsEditor({ channels, onChanged, page = false }: EditorProps & { page?: boolean }): JSX.Element {
  const [newLabel, setNewLabel] = useState('')
  const [newDescription, setNewDescription] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editLabel, setEditLabel] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // id currently pending deletion confirmation
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      onChanged()
    } catch (err) {
      setError(errorMessage(err, 'Something went wrong'))
    } finally {
      setBusy(false)
    }
  }

  const add = async (): Promise<void> => {
    const label = newLabel.trim()
    if (!label) return
    await run(() => createChannel({ label, description: newDescription.trim() }))
    setNewLabel('')
    setNewDescription('')
  }

  const startEdit = (c: NewsChannel): void => {
    setEditingId(c.id)
    setEditLabel(c.label)
    setEditDescription(c.description ?? '')
  }

  const saveEdit = async (id: string): Promise<void> => {
    const label = editLabel.trim()
    if (!label) return
    await run(() => updateChannel(id, { label, description: editDescription.trim() }))
    setEditingId(null)
  }

  // Escape cancels the rename and stops there - without stopPropagation it
  // would also reach the modal's own Escape handling and close the whole dialog.
  const editKeyDown = (e: React.KeyboardEvent, id: string): void => {
    if (e.key === 'Enter') saveEdit(id)
    if (e.key === 'Escape') { e.stopPropagation(); setEditingId(null) }
  }

  const remove = async (id: string): Promise<void> => {
    await run(() => deleteChannel(id))
    setConfirmDelete(null)
  }

  const field = 'flex-1 min-w-0 bg-[var(--fill)] rounded-xl px-3.5 py-2 text-sm text-text-primary placeholder:text-text-muted outline-none focus:ring-1 focus:ring-accent/40 transition-shadow'
  const iconBtn = 'p-2 rounded-full text-text-muted hover:text-text-primary hover:bg-[var(--fill)] transition-colors disabled:opacity-40'

  return (
    <div className={page ? 'space-y-4' : 'px-5 py-4 space-y-3'}>
      {/* Existing channels */}
      {channels.length === 0 ? (
        <p className={`text-sm text-text-muted py-4 text-center ${page ? 'glass-pane rounded-2xl' : ''}`}>No channels yet - add one below.</p>
      ) : (
        <ul className={page ? 'glass-pane rounded-2xl divide-y divide-[var(--border)] overflow-hidden' : 'space-y-1.5'}>
          {channels.map((c) => (
            <li key={c.id} className={page ? 'flex items-center gap-2 px-4 py-3' : 'flex items-center gap-2 rounded-xl bg-[var(--fill)] px-3 py-2'}>
              {editingId === c.id ? (
                <>
                  <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                    <input
                      autoFocus
                      className={field}
                      value={editLabel}
                      onChange={(e) => setEditLabel(e.target.value)}
                      onKeyDown={(e) => editKeyDown(e, c.id)}
                      placeholder="Channel name"
                      maxLength={80}
                    />
                    <input
                      className={field}
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                      onKeyDown={(e) => editKeyDown(e, c.id)}
                      placeholder="Description (optional)"
                      maxLength={280}
                    />
                  </div>
                  <button onClick={() => saveEdit(c.id)} disabled={busy} className={iconBtn} title="Save"><Check size={16} /></button>
                  <button onClick={() => setEditingId(null)} disabled={busy} className={iconBtn} title="Cancel"><X size={16} /></button>
                </>
              ) : confirmDelete === c.id ? (
                <>
                  <span className="flex-1 text-xs text-text-secondary">Delete “{c.label}”? Only channels with no posts can be deleted.</span>
                  <button onClick={() => remove(c.id)} disabled={busy} className="px-3 py-1 rounded-full text-xs font-semibold bg-red-500/15 text-red-400 hover:bg-red-500/25 transition-colors" title="Confirm delete">Delete</button>
                  <button onClick={() => setConfirmDelete(null)} disabled={busy} className={iconBtn} title="Cancel"><X size={16} /></button>
                </>
              ) : (
                <>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-text-primary truncate">{c.label}</p>
                    {c.description && <p className="text-xs text-text-muted truncate">{c.description}</p>}
                  </div>
                  <button onClick={() => startEdit(c)} disabled={busy} className={iconBtn} title="Rename"><Pencil size={14} /></button>
                  <button onClick={() => setConfirmDelete(c.id)} disabled={busy} className={`${iconBtn} hover:text-red-400`} title="Delete"><Trash2 size={14} /></button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Add new */}
      <div className={`flex flex-col gap-2 ${page ? 'glass-pane rounded-2xl p-4' : 'pt-1'}`}>
        <div className="flex items-center gap-2">
          <input
            className={field}
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') add() }}
            placeholder="New channel name"
            maxLength={80}
          />
          <button
            onClick={add}
            disabled={busy || !newLabel.trim()}
            className="shrink-0 flex items-center gap-1.5 h-9 px-4 rounded-full text-xs font-semibold bg-accent text-white hover:opacity-90 transition-opacity disabled:opacity-40"
          >
            <Plus size={15} /> Add
          </button>
        </div>
        <input
          className={field}
          value={newDescription}
          onChange={(e) => setNewDescription(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') add() }}
          placeholder="Description (optional)"
          maxLength={280}
        />
      </div>

      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  )
}

export default function NewsChannelsModal({ channels, onClose, onChanged }: Props): JSX.Element {
  return (
    <ModalOverlay
      onClose={onClose}
      zIndexClassName="z-[170]"
      panelClassName="bg-surface border border-[var(--border)] rounded-t-2xl md:rounded-2xl shadow-2xl w-full md:max-w-md max-h-[92svh]"
      minWidth={380} minHeight={380}
    >
      {({ onHandleMouseDown, locked, toggleLock, canLock }) => (
      <div className="bg-surface w-full h-full flex flex-col min-h-0">
        <div
          className={`flex items-center justify-between px-5 py-4 border-b border-[var(--border)] shrink-0 ${canLock ? 'cursor-grab active:cursor-grabbing' : ''}`}
          onMouseDown={onHandleMouseDown}
        >
          <h2 className="flex items-center gap-2 text-text-primary text-sm font-semibold">
            <Hash size={15} className="text-accent" /> Manage channels
          </h2>
          <div className="flex items-center gap-1">
            {canLock && <LockToggle locked={locked} onClick={toggleLock} />}
            <button onClick={onClose} title="Close" className="text-text-muted hover:text-text-primary transition-colors">
              <X size={18} />
            </button>
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto">

          <NewsChannelsEditor channels={channels} onChanged={onChanged} />
        </div>
      </div>
      )}
    </ModalOverlay>
  )
}
