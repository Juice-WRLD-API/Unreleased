// Shared data/logic for the comp (recording session) file-proposal review
// queue. Desktop and mobile CompProposalsTab wrap this in their own layout.
import { useCallback, useEffect, useRef, useState } from 'react'
import * as userApi from '../lib/userApi'
import type { CompFileProposal, ProposalStatus } from '../lib/userApi'
import { errorMessage } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { reviewSendsOf } from '../lib/reviewSends'
import { useReviewQueue } from './useReviewQueue'

const QUEUE = 'comp-files'

/** Loads a comp-admin route's bytes into an object URL - the staging file
 *  isn't public like a live comp/ path, so it needs the same authed fetch
 *  downloadStaging already uses, just kept in memory instead of saved to
 *  disk. Torn down (URL revoked) on unmount or when the source URL changes,
 *  since a leaked object URL pins the blob in memory for the page's life. */
export function useAuthedBlobUrl(url: string | null): { src: string | null; loading: boolean; error: boolean; bytes: number | null } {
  const [state, setState] = useState<{ src: string | null; loading: boolean; error: boolean; bytes: number | null }>(
    { src: null, loading: !!url, error: false, bytes: null },
  )
  useEffect(() => {
    if (!url) { setState({ src: null, loading: false, error: false, bytes: null }); return }
    let cancelled = false
    let objectUrl: string | null = null
    setState({ src: null, loading: true, error: false, bytes: null })
    userApi.fetchAuthedBlob(url)
      .then((blob) => {
        if (cancelled) return
        objectUrl = URL.createObjectURL(blob)
        setState({ src: objectUrl, loading: false, error: false, bytes: blob.size })
      })
      .catch(() => { if (!cancelled) setState({ src: null, loading: false, error: true, bytes: null }) })
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [url])
  return state
}

export function useCompProposalsQueue(
  activeChannel: string,
  onChanged: (() => void) | undefined,
): {
  status: ProposalStatus | ''
  setStatus: (s: ProposalStatus | '') => void
  proposals: CompFileProposal[]
  selected: CompFileProposal | null
  setSelected: (p: CompFileProposal | null) => void
  loading: boolean
  actionId: number | null
  reviewNotes: string
  setReviewNotes: (v: string) => void
  error: string | null
  setError: (v: string | null) => void
  loadError: string | null
  reload: () => void
  doReview: (p: CompFileProposal, action: 'approve' | 'reject', reopen?: () => void) => Promise<void>
  doReverse: (id: number) => Promise<void>
  downloadStaging: (p: CompFileProposal) => void
  isSending: (id: number) => boolean
  doReviewAll: (ids: number[], action: 'approve' | 'reject') => Promise<void>
} {
  const [status, setStatus] = useState<ProposalStatus | ''>('pending')
  const [loaded, setProposals] = useState<CompFileProposal[]>([])
  const [selected, setSelected] = useState<CompFileProposal | null>(null)
  const [loading, setLoading] = useState(true)
  const [actionId, setActionId] = useState<number | null>(null)
  // Per proposal, so the text typed for one never rides along into the next,
  // and is still there when a review comes back refused.
  const [notes, setNotes] = useState<Record<number, string>>({})
  const [refreshKey, setRefreshKey] = useState(0)
  const [error, setError] = useState<string | null>(null)
  // Separate from `error` (review/reverse action failures, shown in the detail
  // pane) - this covers the list fetch itself and has to stay visible even
  // with nothing selected, since a channel-access failure clears the list.
  const [loadError, setLoadError] = useState<string | null>(null)
  const { rows: proposals, isSending, review: sendReview } = useReviewQueue(QUEUE, loaded, status === 'pending')
  // The filter showing now: an answer can come after the reviewer switched.
  const statusRef = useRef(status)
  statusRef.current = status
  // The next load is only to bring the list up to date: no dimming over the
  // card being read.
  const quiet = useRef(false)

  const selectedId = selected?.id
  const reviewNotes = selectedId != null ? notes[selectedId] ?? '' : ''
  const setReviewNotes = useCallback((v: string): void => {
    if (selectedId != null) setNotes(n => ({ ...n, [selectedId]: v }))
  }, [selectedId])

  useEffect(() => {
    let stale = false
    const wasQuiet = quiet.current
    quiet.current = false
    if (!wasQuiet) setLoading(true)
    setLoadError(null)
    userApi.adminListCompProposals(status || undefined, activeChannel)
      .then(rows => {
        if (stale) return
        setProposals(rows)
        if (!wasQuiet) setSelected(rows[0] ?? null)
      })
      .catch((e) => {
        if (stale || wasQuiet) return
        setLoadError(errorMessage(e, 'Could not load comp proposals'))
        // Don't leave the previous channel's list on screen underneath the
        // error - its approve/reject actions would still be live against the
        // wrong channel context.
        setProposals([])
        setSelected(null)
      })
      .finally(() => { if (!stale) setLoading(false) })
    return () => { stale = true }
  }, [status, refreshKey, activeChannel])

  const reload = useCallback((): void => {
    setRefreshKey(k => k + 1)
    onChanged?.()
  }, [onChanged])

  // For the reviewed rows' neighbors (a change can settle others), once
  // nothing is on its way any more: in a run of reviews only the last asks.
  const catchUp = useCallback((): void => {
    if (reviewSendsOf(QUEUE).sending.size > 0) return
    quiet.current = true
    reload()
  }, [reload])

  // The review/reverse endpoints hand back the updated row. Dropped from view
  // outright when it no longer matches the current status filter, same as the
  // server-side list would show.
  const applyReviewResult = useCallback((updated: CompFileProposal): void => {
    setProposals(prev => {
      const next = prev.map(p => p.id === updated.id ? updated : p)
      const now = statusRef.current
      return now && updated.status !== now ? next.filter(p => p.id !== updated.id) : next
    })
  }, [])

  const doReview = useCallback(async (p: CompFileProposal, action: 'approve' | 'reject', reopen?: () => void): Promise<void> => {
    const name = p.file_path.split('/').pop() || p.file_path
    await sendReview(p.id, async () => {
      applyReviewResult(await userApi.adminReviewCompProposal(p.id, { action, review_notes: notes[p.id] ?? '', channel: activeChannel }))
    }, { failed: `Couldn't ${action} “${name}”`, reopen })
    catchUp()
  }, [notes, activeChannel, sendReview, applyReviewResult, catchUp])

  // The backend preserves proposal order for dependent file/folder changes.
  const doReviewAll = useCallback(async (ids: number[], action: 'approve' | 'reject'): Promise<void> => {
    if (ids.length === 0) return
    await sendReview(ids, async () => {
      const result = await userApi.adminReviewCompProposalsBatch(ids, action, activeChannel)
      for (const row of result.results) {
        if (row.proposal) applyReviewResult(row.proposal)
      }
      const failed = result.results.filter(row => row.result === 'failed' || row.result === 'not_run')
      if (failed.length) showAppToast(`${failed.length} proposals weren't reviewed. ${failed[0].detail ?? 'Try again.'}`)
      return failed.map(row => row.id)
    }, { failed: `Couldn't ${action} these proposals` })
    catchUp()
  }, [activeChannel, sendReview, applyReviewResult, catchUp])

  const doReverse = useCallback(async (id: number): Promise<void> => {
    setActionId(id)
    setError(null)
    try {
      const updated = await userApi.adminReverseCompProposal(id, activeChannel)
      applyReviewResult(updated)
      reload()
    } catch (e) {
      setError(errorMessage(e, 'Could not reverse this proposal'))
    } finally {
      setActionId(null)
    }
  }, [activeChannel, applyReviewResult, reload])

  const downloadStaging = useCallback((p: CompFileProposal): void => {
    userApi.adminFetchCompProposalStaging(p.id, activeChannel)
      .then(blob => {
        const href = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = href
        a.download = p.staging_filename || 'staged-file'
        // Anchor has to be in the document for the click to count in some
        // browsers, and the object URL has to outlive the click - revoking it
        // on the same tick cancels the download before it starts.
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(href), 60_000)
      })
      .catch(() => {})
  }, [activeChannel])

  return {
    status, setStatus, proposals, selected, setSelected, loading, actionId,
    reviewNotes, setReviewNotes, error, setError, loadError, reload,
    doReview, doReverse, downloadStaging, isSending, doReviewAll,
  }
}
