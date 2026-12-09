import { useEffect } from 'react'
import { subscribeNotifications } from '../lib/notificationSocket'
import { showNotificationBanner } from '../lib/chatNotifications'
import { openNotificationTarget } from '../lib/openNotification'

// An administrator reviewed one of your Juice Lore suggestions
// (notifications socket, `lore_suggestion.reviewed`): a banner that opens
// the Lore page, plus an entry in the notification area. Main window only,
// or pop-outs would raise it twice.
export default function LoreSuggestionNotifier(): null {
  useEffect(() => subscribeNotifications((frame) => {
    if (frame.type !== 'lore_suggestion' || frame.action !== 'reviewed') return
    const f = frame as unknown as { id?: number; status?: string; kind?: string; note?: string }
    if (typeof f.id !== 'number') return
    const part = f.kind === 'events' ? 'chronology' : 'story'
    const target = { view: 'lore' as const }
    showNotificationBanner({
      id: f.id,
      tag: `lore-suggestion-${f.id}-${f.status}`,
      kind: 'app',
      title: f.status === 'approved' ? `Your suggestion for the Juice Lore ${part} was added` : `Your suggestion for the Juice Lore ${part} wasn't added`,
      body: f.note || (f.status === 'approved' ? 'Thanks for helping out.' : ''),
      target,
      onOpen: () => openNotificationTarget(target),
    })
  }), [])
  return null
}
