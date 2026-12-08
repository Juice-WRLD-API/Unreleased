import { useEffect, useState } from 'react'
import ThemedCheckbox from './ThemedCheckbox'
import { adminListChannelMembers, adminSetChannelMember, fetchChannelList, type Channel } from '../lib/channelApi'
import type { AdminUser } from '../lib/userApi'
import { showAppToast } from '../lib/appToast'
import { errorMessage } from '../lib/format'

// One fetch of every channel's members per admin console visit; a user's
// per-channel trust is read from it, and toggles patch it optimistically.
let membersCache: Promise<{ channels: Channel[]; trusted: Map<number, Set<number>> }> | null = null

function loadTrust(): Promise<{ channels: Channel[]; trusted: Map<number, Set<number>> }> {
  if (!membersCache) {
    membersCache = (async () => {
      const channels = (await fetchChannelList()).filter((c) => c.is_active && !c.is_primary)
      const trusted = new Map<number, Set<number>>()
      await Promise.all(channels.map(async (c) => {
        const rows = await adminListChannelMembers(c.id)
        trusted.set(c.id, new Set(rows.filter((r) => r.manager_enabled).map((r) => r.user_id)))
      }))
      return { channels, trusted }
    })()
    membersCache.catch(() => { membersCache = null })
  }
  return membersCache
}

/** "Trusted on <channel>" switches for the non-primary channels. The primary
 *  channel follows the global Trusted switch above them. */
export function ChannelTrustToggles({ userId }: { userId: number }): JSX.Element | null {
  const [state, setState] = useState<{ channels: Channel[]; trusted: Map<number, Set<number>> } | null>(null)

  useEffect(() => {
    let live = true
    loadTrust().then((s) => { if (live) setState(s) }).catch(() => {})
    return () => { live = false }
  }, [])

  if (!state || state.channels.length === 0) return null

  const toggle = async (channel: Channel, on: boolean): Promise<void> => {
    const set = state.trusted.get(channel.id) ?? new Set<number>()
    const apply = (value: boolean): void => {
      if (value) set.add(userId); else set.delete(userId)
      state.trusted.set(channel.id, set)
      setState({ ...state })
    }
    apply(on)
    try {
      await adminSetChannelMember(channel.id, { user_id: userId, manager_enabled: on })
    } catch (e) {
      apply(!on)
      showAppToast(errorMessage(e, "Couldn't update the channel"))
    }
  }

  return (
    <>
      {state.channels.map((c) => (
        <label key={c.id} className="flex items-center justify-between gap-2 text-sm text-text-secondary cursor-pointer pl-3">
          <span className="min-w-0">
            Trusted on {c.name}
            <span className="block text-[11px] text-text-muted">Approves proposals in that channel only</span>
          </span>
          <ThemedCheckbox variant="switch" checked={!!state.trusted.get(c.id)?.has(userId)}
            onChange={(v) => { void toggle(c, v) }} />
        </label>
      ))}
    </>
  )
}

/** Block or unblock an account from proposing, with the reason they see. */
export function ProposalBlockField({ user, onSave }: {
  user: Pick<AdminUser, 'user_id' | 'proposals_blocked' | 'proposals_blocked_reason'>
  onSave: (blocked: boolean, reason: string) => void
}): JSX.Element {
  const saved = user.proposals_blocked_reason ?? ''
  const [reason, setReason] = useState(saved)
  useEffect(() => { setReason(saved) }, [saved, user.user_id])
  const blocked = !!user.proposals_blocked
  const changed = blocked && reason.trim() !== saved

  return (
    <div className="space-y-1.5 mb-3">
      <p className="text-[10px] font-bold uppercase tracking-widest text-text-muted">Proposals</p>
      <label className="flex items-center justify-between gap-2 text-sm text-text-secondary cursor-pointer">
        <span className="min-w-0">
          Block from proposing
          <span className="block text-[11px] text-text-muted">They can still see and withdraw what they sent</span>
        </span>
        <ThemedCheckbox variant="switch" checked={blocked} onChange={(v) => onSave(v, reason.trim())} />
      </label>
      {blocked && (
        <form
          className="flex items-center gap-2 pl-3 text-xs"
          onSubmit={(e) => { e.preventDefault(); if (changed) onSave(true, reason.trim()) }}
        >
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            placeholder="Reason (shown to them)"
            aria-label="Reason for blocking"
            className="min-w-0 flex-1 rounded-lg bg-[var(--fill)] px-2 py-1 text-text-primary outline-none focus:ring-1 focus:ring-accent"
          />
          {changed && (
            <button type="submit" className="shrink-0 rounded-lg bg-accent px-2.5 py-1 font-semibold text-white hover:opacity-90">
              Save
            </button>
          )}
        </form>
      )}
    </div>
  )
}
