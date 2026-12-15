import { Users } from 'lucide-react'
import { openPartyDialog, usePartyStore } from '../store/partyStore'
import { formatPartyCode } from '../lib/partyApi'

/** The player bar's way back to the party pop-up, shown only while in a party.
 *  Its own component so party updates don't re-render the Player. */
export default function PartyBarButton(): JSX.Element | null {
  const party = usePartyStore((s) => s.party)
  const unread = usePartyStore((s) => s.unread)
  const following = usePartyStore((s) => s.following)
  const onPage = usePartyStore((s) => s.dialogOpen)
  if (!party) return null
  const listening = party.members.filter((m) => !m.away).length
  return (
    <button
      onClick={() => openPartyDialog()}
      title={`Listening party ${formatPartyCode(party.code)} · ${listening} listening${following ? '' : ' · not in sync'}`}
      aria-label="Open the listening party"
      className={`bar-tool ${onPage || following ? 'is-on' : ''}`}
    >
      <Users size={16} />
      <span className="bar-badge">
        {Math.min(listening, 99)}
      </span>
      {unread > 0 && !onPage && <span className="absolute bottom-0.5 right-0.5 w-2 h-2 rounded-full bg-red-500" aria-label="New messages" />}
    </button>
  )
}
