import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useStore } from '../store/useStore'
import {
  fieldLabel, getPublicProposalDetail, historyValueText,
  type PendingChange, type PublicProposal, type PublicProposalDetail,
} from '../lib/communityApi'
import { isAbortError } from '../lib/apiClient'
import { diffLines, LineDiff, WordDiff } from './ChangeDiff'

// What a pending suggestion would change, field by field, so people can see
// what they vote on (backend docs/45-community-editing.md, "A pending
// proposal in full"). Signed in only, like voting. Loads when first shown.

// Pending suggestions don't change while they wait, so one fetch per id
// serves every row and every reopen this session.
const details = new Map<number, PublicProposalDetail>()

const WORD_DIFF_CHARS = 120
const NOW_PREVIEW_CHARS = 160

function Empty(): JSX.Element {
  return <span className="italic text-text-muted">empty</span>
}

function ChangeBody({ before, after }: { before: string; after: string }): JSX.Element {
  if (before.includes('\n') || after.includes('\n')) return <LineDiff lines={diffLines(before, after)} className="mt-1" />
  if (before && after && before.length + after.length > WORD_DIFF_CHARS) return <WordDiff before={before} after={after} className="mt-1" />
  return (
    <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 break-words">
      {before ? <span className="text-red-300/90 line-through decoration-red-400/50">{before}</span> : <Empty />}
      <span className="text-text-muted">→</span>
      {after ? <span className="text-emerald-300">{after}</span> : <Empty />}
    </div>
  )
}

function ChangeItem({ change, creating }: { change: PendingChange; creating: boolean }): JSX.Element {
  const before = historyValueText(change.before)
  const after = historyValueText(change.after)
  const moved = 'now' in change
  const now = moved ? historyValueText(change.now) : ''
  return (
    <div className="text-xs">
      <span className="font-medium text-text-primary">{fieldLabel(change.field)}</span>
      {creating
        ? <p className="mt-0.5 whitespace-pre-wrap break-words text-emerald-300">{after || <Empty />}</p>
        : <ChangeBody before={before} after={after} />}
      {moved && (
        <p className="mt-1 text-[11px] text-amber-400/90">
          The song has changed since this was sent.
          {now.includes('\n') || now.length > NOW_PREVIEW_CHARS ? '' : <> It now says: {now ? <span className="text-text-secondary">{now}</span> : <Empty />}</>}
        </p>
      )}
    </div>
  )
}

export function SuggestionChanges({ proposal, className = '' }: {
  proposal: Pick<PublicProposal, 'id' | 'change_type'>
  className?: string
}): JSX.Element {
  const signedIn = useStore((s) => !!s.account)
  const [detail, setDetail] = useState<PublicProposalDetail | null>(() => details.get(proposal.id) ?? null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!signedIn) return
    const cached = details.get(proposal.id)
    if (cached) { setDetail(cached); return }
    const ctrl = new AbortController()
    setError(null)
    getPublicProposalDetail(proposal.id, ctrl.signal)
      .then((d) => { details.set(proposal.id, d); setDetail(d) })
      .catch((err) => {
        if (isAbortError(err)) return
        const message = err instanceof Error ? err.message : String(err)
        setError(/404|not found/i.test(message) ? 'This edit has been reviewed already.' : message)
      })
    return () => ctrl.abort()
  }, [proposal.id, signedIn, attempt])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  if (!signedIn) {
    return (
      <p className={`text-xs text-text-muted ${className}`}>
        <button onClick={() => useStore.getState().setShowUserAuth(true)} className="font-medium text-accent hover:underline">Sign in</button>
        {' '}to see what this edit changes.
      </p>
    )
  }
  if (error) {
    return (
      <p className={`flex items-center gap-2 text-xs text-red-400 ${className}`}>
        {error}
        <button onClick={retry} className="text-accent hover:underline">Try again</button>
      </p>
    )
  }
  if (!detail) {
    return <div className={`flex justify-center py-3 ${className}`}><Loader2 size={15} className="animate-spin text-text-muted" /></div>
  }
  if (proposal.change_type === 'delete') {
    return <p className={`text-xs text-red-300 ${className}`}>Removes this song from the catalogue.</p>
  }
  if (!detail.changes.length) {
    return <p className={`text-xs text-text-muted ${className}`}>Nothing here differs from what the song says now.</p>
  }
  const creating = proposal.change_type === 'create'
  return (
    <div className={`space-y-2.5 ${className}`}>
      {detail.changes.map((c) => <ChangeItem key={c.field} change={c} creating={creating} />)}
    </div>
  )
}
