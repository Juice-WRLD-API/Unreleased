import { useState } from 'react'
import { AlertCircle, Loader2, PencilLine, X } from 'lucide-react'
import { ModalOverlay, LockToggle } from './Modal'
import { SongPicker } from './CommunityEditSubmitModal'
import { errorMessage } from '../lib/format'
import {
  adminUpdateCommunityEdit, ALL_COMMUNITY_EDIT_KINDS, COMMUNITY_EDIT_MAX_NOTES, COMMUNITY_EDIT_MAX_TITLE,
  type CommunityEdit, type CommunityEditChanges, type CommunityEditKind,
} from '../lib/communityEditsApi'

// Trusted accounts change a fan upload's title, kind, song and notes, from
// Community works' menu and the admin Remixes & edits queue. An approved one
// moves in Files to match (backend docs/23-community-edits.md, "Editing").
// Notes only show where the payload carries them: the public list leaves them out.

export default function CommunityEditEditDialog({ edit, onClose, onSaved }: {
  edit: CommunityEdit
  onClose: () => void
  onSaved: (updated: CommunityEdit) => void
}): JSX.Element {
  const startKind: CommunityEditKind = ALL_COMMUNITY_EDIT_KINDS.some((k) => k.id === edit.kind) ? edit.kind : 'other'
  const startSong = edit.song != null ? { id: edit.song, name: edit.song_name ?? `Song ${edit.song}` } : null
  const hasNotes = typeof edit.notes === 'string'
  const [title, setTitle] = useState(edit.title)
  const [kind, setKind] = useState<CommunityEditKind>(startKind)
  const [song, setSong] = useState<{ id: number; name: string } | null>(startSong)
  const [notes, setNotes] = useState(edit.notes ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const changes: CommunityEditChanges = {}
  if (title.trim() !== edit.title) changes.title = title.trim()
  if (kind !== edit.kind) changes.kind = kind
  if ((song?.id ?? null) !== edit.song) changes.song = song?.id ?? null
  if (hasNotes && notes.trim() !== edit.notes) changes.notes = notes.trim()
  const changed = Object.keys(changes).length > 0
  const moves = edit.status === 'approved' && ('title' in changes || 'kind' in changes || 'song' in changes)

  const save = async (): Promise<void> => {
    setSaving(true)
    setError(null)
    try {
      onSaved(await adminUpdateCommunityEdit(edit.id, changes))
      onClose()
    } catch (e) {
      setError(errorMessage(e, "Couldn't save the changes"))
      setSaving(false)
    }
  }

  return (
    <ModalOverlay
      onClose={onClose}
      zIndexClassName="z-[170]"
      panelClassName="bg-surface border border-[var(--border)] rounded-t-2xl md:rounded-2xl shadow-2xl w-full md:max-w-lg max-h-[92svh]"
      minWidth={420} minHeight={320}
    >
      {({ onHandleMouseDown, locked, toggleLock, canLock }) => (
      <div className="bg-surface w-full h-full flex flex-col min-h-0">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)] shrink-0" onMouseDown={onHandleMouseDown}>
          <h2 className="flex items-center gap-2 text-text-primary text-sm font-semibold min-w-0">
            <PencilLine size={15} className="text-accent shrink-0" /> <span className="truncate">Edit “{edit.title}”</span>
          </h2>
          <div className="flex items-center gap-1">
            {canLock && <LockToggle locked={locked} onClick={toggleLock} />}
            <button onClick={onClose} title="Close" className="text-text-muted hover:text-text-primary transition-colors">
              <X size={18} />
            </button>
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3.5">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={COMMUNITY_EDIT_MAX_TITLE}
            placeholder="Title"
            className="w-full bg-surface border border-[var(--border)] rounded-lg px-3 py-2 text-xs text-text-primary placeholder:text-text-muted/60 focus:outline-none focus:border-accent/50"
          />
          <div className="flex flex-wrap gap-1">
            {ALL_COMMUNITY_EDIT_KINDS.map((k) => (
              <button key={k.id} onClick={() => setKind(k.id)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-medium transition-colors ${
                  kind === k.id ? 'bg-accent/15 text-accent' : 'text-text-muted hover:text-text-primary hover:bg-surface-overlay'
                }`}>
                {k.label}
              </button>
            ))}
          </div>
          <SongPicker value={song} onChange={setSong} placeholder="Made from which song? (optional)" />
          {hasNotes && (
            <div>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                maxLength={COMMUNITY_EDIT_MAX_NOTES}
                placeholder="Notes (only reviewers and the maker see these)"
                className="w-full resize-none bg-surface border border-[var(--border)] rounded-lg px-3 py-2.5 text-xs text-text-primary placeholder:text-text-muted/60 focus:outline-none focus:border-accent/50 leading-relaxed"
              />
              <span className="text-[10px] text-text-muted/60">{notes.length}/{COMMUNITY_EDIT_MAX_NOTES}</span>
            </div>
          )}
          {moves && (
            <p className="text-[11px] text-text-muted leading-relaxed">
              The file is renamed or moved in Files (Community channel) to match: type and era folder, “title by maker”.
            </p>
          )}
          {error && (
            <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-xs">
              <AlertCircle size={13} className="shrink-0 mt-0.5" /> {error}
            </div>
          )}
          <button
            onClick={() => void save()}
            disabled={!changed || saving || !title.trim()}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-accent text-white text-sm font-semibold transition-opacity disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-90"
          >
            {saving ? <><Loader2 size={14} className="animate-spin" /> Saving…</> : 'Save changes'}
          </button>
        </div>
      </div>
      )}
    </ModalOverlay>
  )
}
