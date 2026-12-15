import { useEffect, useRef, useState } from 'react'
import { ThumbsUp } from 'lucide-react'
import { useStore } from '../store/useStore'
import { setProposalVote, type PublicProposal } from '../lib/communityApi'
import { showAppToast } from '../lib/appToast'

/** Members' vote on a pending proposal (backend docs/45-community-editing.md).
 *  Optimistic: the count moves at once and rolls back with a toast if the
 *  server refuses. Your own proposals can't be voted on. */
export function SuggestionVote({ proposal, onChange, size = 'md' }: {
  proposal: Pick<PublicProposal, 'id' | 'vote_count' | 'voted' | 'mine'>
  onChange?: (state: { vote_count: number; voted: boolean }) => void
  size?: 'sm' | 'md'
}): JSX.Element {
  const [state, setState] = useState({ vote_count: proposal.vote_count, voted: proposal.voted })
  // The latest request wins; an older reply landing late is ignored.
  const seq = useRef(0)
  useEffect(() => { setState({ vote_count: proposal.vote_count, voted: proposal.voted }) }, [proposal.id, proposal.vote_count, proposal.voted])

  const toggle = (): void => {
    if (!useStore.getState().account) { useStore.getState().setShowUserAuth(true); return }
    if (proposal.mine) return
    const before = state
    const next = { voted: !before.voted, vote_count: Math.max(0, before.vote_count + (before.voted ? -1 : 1)) }
    setState(next)
    onChange?.(next)
    const mine = ++seq.current
    setProposalVote(proposal.id, next.voted).then((res) => {
      if (mine !== seq.current) return
      const settled = { vote_count: res.vote_count, voted: res.voted }
      setState(settled)
      onChange?.(settled)
    }).catch((err) => {
      if (mine !== seq.current) return
      setState(before)
      onChange?.(before)
      showAppToast(`Couldn't save your vote: ${err instanceof Error ? err.message : String(err)}`)
    })
  }

  const small = size === 'sm'
  return (
    <button
      onClick={(e) => { e.stopPropagation(); toggle() }}
      disabled={proposal.mine}
      aria-pressed={state.voted}
      title={proposal.mine ? 'Your proposal' : state.voted ? 'Take back your vote' : 'Vote for this edit'}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full font-semibold tabular-nums transition-colors disabled:opacity-50 ${
        small ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      } ${state.voted ? 'bg-accent text-white' : 'bg-[var(--fill)] text-text-secondary hover:bg-[var(--fill-strong)] hover:text-text-primary'}`}
    >
      <ThumbsUp size={small ? 11 : 13} className={state.voted ? 'fill-current' : ''} />
      {state.vote_count.toLocaleString()}
    </button>
  )
}
