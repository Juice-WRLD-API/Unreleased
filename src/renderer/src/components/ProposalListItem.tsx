import { useEffect, useState } from 'react'
import { Loader2, Pencil, RefreshCw, Trash2, ChevronDown, ChevronUp, MessageSquare, Check, X } from 'lucide-react'
import { getProposal, type SongEditProposal } from '../lib/userApi'
import { STATUS_STYLES, formatDate, changeTypeLabel } from '../lib/proposalSearch'
import { ProposalDiff } from './adminShared'
import { useQueueMenus } from './queueMenus'
import { clickable } from '../lib/a11y'

// "My proposals" row - extracted from the filteredProposals.map(...) block
// duplicated in EditorProfileView.desktop.tsx/.mobile.tsx. The two were
// layout-identical; the only real differences were hover-reveal actions vs
// always-visible touch actions, and hover: vs active: button states, both
// handled here via `variant` rather than forking the file.
export interface ProposalListItemProps {
  proposal: SongEditProposal
  onEdit: (p: SongEditProposal) => void
  onResubmit: (p: SongEditProposal) => void
  onDelete: (id: number) => void
  resubmittingId: number | null
  deletingId: number | null
  variant?: 'desktop' | 'mobile'
  /** Whether this row's data panel is open - lifted to the parent list so
   *  expanding one row can collapse whatever else was open (see
   *  EditorProfileView's expandedProposalId). */
  expanded: boolean
  onToggleExpand: () => void
  /** Staff only - adds approve/deny to a pending row (an admin reviewing
   *  their own proposal without detouring through the Admin queue). */
  onReview?: (p: SongEditProposal, action: 'approve' | 'reject') => void
  reviewingId?: ReadonlySet<number>
}

export default function ProposalListItem({
  proposal: p, onEdit, onResubmit, onDelete, resubmittingId, deletingId, variant = 'desktop',
  expanded, onToggleExpand, onReview, reviewingId,
}: ProposalListItemProps): JSX.Element {
  const isMobile = variant === 'mobile'
  // Null for a proposed new song, which has no record to open a menu for.
  const songId = p.song
  const menus = useQueueMenus()
  const s = STATUS_STYLES[p.status]
  const reviewing = !!reviewingId?.has(p.id)
  const busy = resubmittingId === p.id || deletingId === p.id || reviewing
  const iconSize = isMobile ? 13 : 12

  // A decided proposal (approved/rejected/reversed) has no edit UI of its
  // own - this is the only way to see what it actually changed. Pending
  // proposals skip this: their data is already on screen via the Edit
  // button, and it's still a live draft rather than a settled diff.
  // The list response this row came from is a summary without
  // proposed_data/original_snapshot, so the first expand fetches the full
  // proposal. A decided proposal's diff is immutable, so it's fetched once.
  const viewable = p.status !== 'pending'
  const [full, setFull] = useState<SongEditProposal | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const needsFull = expanded && viewable && !p.proposed_data && full?.id !== p.id
  useEffect(() => {
    if (!needsFull) return
    let cancelled = false
    setLoadFailed(false)
    getProposal(p.id)
      .then((data) => { if (!cancelled) setFull(data) })
      .catch(() => { if (!cancelled) setLoadFailed(true) })
    return () => { cancelled = true }
  }, [needsFull, p.id])
  const diffProposal = p.proposed_data ? p : full?.id === p.id ? full : null

  const toggleExpanded = (): void => {
    if (!viewable) return
    onToggleExpand()
  }

  const actionBtnCls = isMobile
    ? 'w-8 h-8 flex items-center justify-center rounded-lg text-text-muted transition-colors disabled:opacity-40'
    : 'p-1.5 rounded-lg text-text-muted transition-all disabled:opacity-40'

  return (
    <div
      onContextMenu={menus && songId ? (e) => menus.openSong(songId, e) : undefined}
      className={`rounded-xl overflow-hidden bg-surface/60 border border-[var(--border)] transition-colors ${isMobile ? '' : 'hover:border-accent/30 group'}`}
    >
      <div className="flex items-stretch gap-0">
        <div className={`w-1 shrink-0 ${s.bar}`} />
        <div
          {...(viewable ? clickable(toggleExpanded) : {})}
          className={`flex items-center flex-1 min-w-0 py-3 ${isMobile ? 'gap-2 px-3' : 'gap-3 px-3.5'} ${viewable ? 'cursor-pointer' : ''}`}
        >
          <div className="flex-1 min-w-0">
            <p className="text-text-primary text-sm font-medium truncate">{p.title || `Song #${p.song}`}</p>
            <p className="text-text-muted text-xs mt-0.5">{changeTypeLabel(p.change_type)} · {formatDate(p.created_at)}</p>
          </div>
          <span className={`shrink-0 px-2 py-0.5 rounded-full text-xs font-medium ${s.badge}`}>{s.label}</span>
          {viewable && (
            expanded ? <ChevronUp size={14} className="shrink-0 text-text-muted" /> : <ChevronDown size={14} className="shrink-0 text-text-muted" />
          )}
          {p.status === 'pending' && (
            <div
              onClick={(e) => e.stopPropagation()}
              className={`flex items-center gap-0.5 shrink-0 ${isMobile ? '' : 'md:opacity-0 md:group-hover:opacity-100 transition-opacity'}`}
            >
              {onReview && (
                <>
                  <button
                    onClick={() => onReview(p, 'approve')}
                    disabled={busy}
                    title="Approve proposal"
                    className={`${actionBtnCls} ${isMobile ? 'active:text-emerald-400 active:bg-emerald-500/10' : 'hover:text-emerald-400 hover:bg-emerald-500/10'}`}
                  >
                    {reviewing ? <Loader2 size={iconSize} className="animate-spin" /> : <Check size={iconSize} />}
                  </button>
                  <button
                    onClick={() => onReview(p, 'reject')}
                    disabled={busy}
                    title="Deny proposal"
                    className={`${actionBtnCls} ${isMobile ? 'active:text-red-400 active:bg-red-500/10' : 'hover:text-red-400 hover:bg-red-500/10'}`}
                  >
                    <X size={iconSize} />
                  </button>
                </>
              )}
              <button
                onClick={() => onEdit(p)}
                title="Edit proposal"
                className={`${actionBtnCls} ${isMobile ? 'active:text-text-primary active:bg-surface-raised' : 'hover:text-text-primary hover:bg-surface-raised'}`}
              >
                <Pencil size={iconSize} />
              </button>
              <button
                onClick={() => onResubmit(p)}
                disabled={busy}
                title="Resubmit proposal (withdraws and re-submits fresh)"
                className={`${actionBtnCls} ${isMobile ? 'active:text-accent active:bg-accent/10' : 'hover:text-accent hover:bg-accent/10'}`}
              >
                {resubmittingId === p.id ? <Loader2 size={iconSize} className="animate-spin" /> : <RefreshCw size={iconSize} />}
              </button>
              <button
                onClick={() => onDelete(p.id)}
                disabled={busy}
                title="Withdraw proposal"
                className={`${actionBtnCls} ${isMobile ? 'active:text-red-400 active:bg-red-500/10' : 'hover:text-red-400 hover:bg-red-500/10'}`}
              >
                {deletingId === p.id ? <Loader2 size={iconSize} className="animate-spin" /> : <Trash2 size={iconSize} />}
              </button>
            </div>
          )}
        </div>
      </div>

      {expanded && viewable && (
        <div className="border-t border-[var(--border)] bg-[var(--surface-raised)]">
          {(p.reviewer_username || p.review_notes) && (
            <p className="flex items-start gap-1.5 px-4 pt-3 text-[11px] text-text-muted italic">
              <Check size={11} className="shrink-0 mt-0.5" />
              {p.reviewer_username ? `${p.reviewer_username}: ` : ''}{p.review_notes || '(no review notes)'}
            </p>
          )}
          {p.editor_notes && (
            <p className="flex items-start gap-1.5 px-4 pt-2 text-[11px] text-text-muted italic">
              <MessageSquare size={11} className="shrink-0 mt-0.5" />
              {p.editor_notes}
            </p>
          )}
          {diffProposal
            ? <ProposalDiff proposal={diffProposal} stacked={isMobile} />
            : loadFailed
              ? <p className="text-text-muted text-xs italic p-4">Couldn't load the changes.</p>
              : <p className="flex items-center gap-1.5 text-text-muted text-xs p-4"><Loader2 size={12} className="animate-spin" /> Loading changes…</p>}
        </div>
      )}
    </div>
  )
}
