import { useEffect, useState } from 'react'
import { Check, Pencil } from 'lucide-react'
import type { JWApiSong } from '../lib/juicewrldApi'
import { bpmKeyHint, bpmKeyValue, normalizeBpm, normalizeKeyName, proposeBpmKey, type BpmKeyField, type BpmKeyValue } from '../lib/bpmKey'
import { canPropose } from '../lib/userApi'
import { showAppToast } from '../lib/appToast'
import { useStore } from '../store/useStore'

export const hasBpmKey = (song: JWApiSong): boolean => !!(bpmKeyValue(song, 'bpm') || bpmKeyValue(song, 'key'))

function Value({ v, suffix = '' }: { v: BpmKeyValue; suffix?: string }): JSX.Element {
  const hint = bpmKeyHint(v)
  return (
    <span className="inline-flex items-center gap-1.5" title={hint || undefined}>
      <span className="text-text-primary">{v.value}{suffix}</span>
      {v.estimate && (
        <span className="rounded-full bg-[var(--fill)] px-1.5 py-px text-[9px] font-semibold uppercase tracking-wider text-text-muted">
          est.
        </span>
      )}
    </span>
  )
}

/**
 * BPM and key, with estimates marked. Anyone signed in can confirm an
 * estimate in one click or propose a correction; both go to review.
 */
export default function BpmKeyDetails({ song }: { song: JWApiSong }): JSX.Element | null {
  const account = useStore((s) => s.account)
  const bpm = bpmKeyValue(song, 'bpm')
  const key = bpmKeyValue(song, 'key')
  const [sent, setSent] = useState(false)
  const [editing, setEditing] = useState(false)
  const [bpmText, setBpmText] = useState('')
  const [keyText, setKeyText] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => { setSent(false); setEditing(false) }, [song.id])

  if (!bpm && !key) return null
  const estimates = [bpm?.estimate && 'bpm', key?.estimate && 'key'].filter(Boolean) as BpmKeyField[]
  const allowed = canPropose(account) && estimates.length > 0 && !sent

  const confirm = (): void => {
    // Optimistic: the proposal is cheap and reversible, so say it's sent now.
    setSent(true)
    proposeBpmKey(song, {}, estimates).catch((e: unknown) => {
      setSent(false)
      showAppToast(e instanceof Error ? e.message : 'Could not send the confirmation.')
    })
  }

  const startEdit = (): void => {
    setBpmText(bpm?.value ?? '')
    setKeyText(key?.value ?? '')
    setEditing(true)
  }

  const submit = async (): Promise<void> => {
    const values: { bpm?: string; key?: string } = {}
    if (bpmText.trim() && bpmText.trim() !== bpm?.value) {
      const n = normalizeBpm(bpmText)
      if (!n) { showAppToast('BPM should be a number like 150.'); return }
      values.bpm = n
    }
    if (keyText.trim() && keyText.trim() !== key?.value) {
      const k = normalizeKeyName(keyText)
      if (!k) { showAppToast('Key should look like "A minor" or "F#m".'); return }
      values.key = k
    }
    if (!values.bpm && !values.key) { setEditing(false); return }
    setBusy(true)
    try {
      await proposeBpmKey(song, values)
      setEditing(false)
      setSent(true)
    } catch (e) {
      showAppToast(e instanceof Error ? e.message : 'Could not send the correction.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-1.5 text-xs">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {bpm && <Value v={bpm} suffix=" BPM" />}
        {key && <Value v={key} />}
      </p>
      {sent && <p className="text-text-muted">Sent for review. Thanks!</p>}
      {allowed && !editing && (
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={confirm}
            className="inline-flex items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 py-1 text-[11px] text-text-secondary hover:bg-[var(--fill-strong)] hover:text-text-primary transition-colors"
          >
            <Check size={12} /> Sounds right
          </button>
          <button
            type="button"
            onClick={startEdit}
            className="inline-flex items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 py-1 text-[11px] text-text-secondary hover:bg-[var(--fill-strong)] hover:text-text-primary transition-colors"
          >
            <Pencil size={12} /> Correct it
          </button>
        </div>
      )}
      {editing && (
        <form
          className="flex flex-wrap items-center gap-1.5"
          onSubmit={(e) => { e.preventDefault(); void submit() }}
        >
          <input
            value={bpmText}
            onChange={(e) => setBpmText(e.target.value)}
            placeholder="BPM"
            inputMode="decimal"
            aria-label="BPM"
            className="w-16 rounded-lg bg-[var(--fill)] px-2 py-1 text-xs text-text-primary outline-none focus:bg-[var(--fill-strong)]"
          />
          <input
            value={keyText}
            onChange={(e) => setKeyText(e.target.value)}
            placeholder="Key, e.g. A minor"
            aria-label="Key"
            className="w-32 rounded-lg bg-[var(--fill)] px-2 py-1 text-xs text-text-primary outline-none focus:bg-[var(--fill-strong)]"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded-full bg-accent px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
          >
            Propose
          </button>
          <button type="button" onClick={() => setEditing(false)} className="px-1.5 py-1 text-[11px] text-text-muted hover:text-text-primary">
            Cancel
          </button>
        </form>
      )}
    </div>
  )
}
