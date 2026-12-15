import { useEffect, useState } from 'react'
import { ChevronDown, Undo2 } from 'lucide-react'
import { errorMessage } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import {
  getLoreSuggestions, loreSuggestionSummary, withdrawLoreSuggestion,
  type LoreSuggestion, type LoreSuggestionStatus,
} from '../lib/loreApi'

// The listener's own Lore suggestions, on the Lore page: what they sent,
// whether it went in, the reviewer's note, and Withdraw while it waits.
// Hidden until they have sent one.

const STATUS: Record<LoreSuggestionStatus, { label: string; cls: string }> = {
  pending: { label: 'Waiting for review', cls: 'bg-amber-500/15 text-amber-300' },
  approved: { label: 'Added', cls: 'bg-emerald-500/15 text-emerald-300' },
  rejected: { label: 'Not added', cls: 'bg-red-500/15 text-red-300' },
  withdrawn: { label: 'Withdrawn', cls: 'bg-[var(--fill-strong)] text-text-muted' },
}

export function LoreMySuggestions({ refreshKey }: { refreshKey: number }): JSX.Element | null {
  const [rows, setRows] = useState<LoreSuggestion[]>([])
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<number | null>(null)

  useEffect(() => {
    let live = true
    getLoreSuggestions({ limit: 50 }).then((d) => { if (live) setRows(d.results) }).catch(() => {})
    return () => { live = false }
  }, [refreshKey])

  if (rows.length === 0) return null
  const pending = rows.filter((r) => r.status === 'pending').length

  const withdraw = async (id: number): Promise<void> => {
    setBusy(id)
    try {
      const s = await withdrawLoreSuggestion(id)
      setRows((rs) => rs.map((r) => (r.id === id ? s : r)))
    } catch (e) {
      showAppToast(errorMessage(e, "Couldn't withdraw it"), { tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="glass-card relative rounded-2xl px-4 py-3 mb-5 max-w-4xl">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="w-full flex items-center gap-2 text-left">
        <span className="text-sm font-semibold text-text-primary flex-1">
          Your suggestions <span className="text-text-muted font-normal">({pending ? `${pending} waiting for review` : rows.length})</span>
        </span>
        <ChevronDown size={16} className={`text-text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <ol className="mt-3 space-y-2">
          {rows.map((r) => {
            const st = STATUS[r.status]
            return (
              <li key={r.id} className="rounded-xl bg-[var(--fill)] px-3 py-2.5 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={`rounded-full px-2 py-0.5 font-medium ${st.cls}`}>{st.label}</span>
                  <span className="text-text-primary font-medium">{r.kind === 'article' ? 'Story' : 'Chronology'}</span>
                  <span className="text-text-muted">{new Date(r.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                  {r.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => void withdraw(r.id)}
                      disabled={busy === r.id}
                      className="ml-auto inline-flex items-center gap-1 text-text-muted hover:text-text-primary disabled:opacity-40"
                    >
                      <Undo2 size={12} /> Withdraw
                    </button>
                  )}
                </div>
                <p className="text-[13px] text-text-secondary">{loreSuggestionSummary(r)}</p>
                {r.note && <p className="text-xs text-text-muted italic">“{r.note}”</p>}
                {r.review_note && (
                  <p className="text-xs text-text-secondary">
                    <span className="text-text-muted">{r.reviewer_username || 'The reviewer'}:</span> {r.review_note}
                  </p>
                )}
                {r.status === 'approved' && !!r.applied.skipped?.length && (
                  <p className="text-xs text-text-muted">Some parts had changed on the page in the meantime and were left out: {r.applied.skipped.join(' ')}</p>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
