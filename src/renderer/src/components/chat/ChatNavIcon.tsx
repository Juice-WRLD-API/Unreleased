import { MessageCircleMore } from 'lucide-react'
import { lazyOverlay } from '../../lib/lazyView'

const ChatUnreadBadge = lazyOverlay(() => import('./ChatUnreadBadge'))

// Not the two square bubbles: those are 999 FM's chat, and staff see both side by side.
export default function ChatNavIcon({ size = 18 }: { size?: number }): JSX.Element {
  return (
    <span className="relative inline-flex">
      <MessageCircleMore size={size} />
      <ChatUnreadBadge />
    </span>
  )
}
