import { useEffect, useState } from 'react'
import { MessagesSquare, ShieldCheck, SquarePen } from 'lucide-react'
import { useChatStore } from '../../store/chatStore'
import { useOpenModal } from './modalHost'
import { ChannelList, DmList, ServerRail } from './Navigator'
import RoomHeader, { type SidePanel } from './RoomHeader'
import RoomPane from './RoomPane'
import SearchPanel from './SearchPanel'
import { DmInfoPanel, MembersPanel, PinsPanel, ThreadPanel } from './SidePanels'

function EmptyMain(): JSX.Element {
  const activeServerId = useChatStore((s) => s.activeServerId)
  const openModal = useOpenModal()
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-center px-8">
      <div className="relative mb-5">
        <span className="absolute inset-0 rounded-3xl bg-accent/20 blur-2xl" />
        <span className="relative glass-pane w-20 h-20 rounded-3xl flex items-center justify-center text-accent">
          <MessagesSquare size={36} />
        </span>
      </div>
      <h2 className="text-xl font-bold text-text-primary">{activeServerId === null ? 'Your conversations' : 'Pick a channel'}</h2>
      <p className="mt-1.5 max-w-sm text-sm text-text-muted leading-relaxed">
        {activeServerId === null
          ? 'Choose a conversation on the left, or start a new one with any staff member.'
          : 'Choose a channel on the left to jump into the conversation.'}
      </p>
      {activeServerId === null && (
        <>
          <button onClick={() => openModal({ kind: 'new-dm' })} className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-accent text-white text-sm font-bold hover:brightness-110">
            <SquarePen size={15} />New message
          </button>
          <p className="mt-4 inline-flex items-center gap-1.5 text-[11px] text-text-muted"><ShieldCheck size={13} className="text-accent" />Direct messages are end-to-end encrypted</p>
        </>
      )}
    </div>
  )
}

// Below this, the fixed-width rail + channel list + a pushed-in side panel
// would leave the message pane with too little room, so the panel floats
// over the messages instead of squeezing them.
const COMPACT_PANEL_QUERY = '(max-width: 1100px)'

function useCompactPanel(): boolean {
  const [compact, setCompact] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(COMPACT_PANEL_QUERY).matches
  )
  useEffect(() => {
    const mql = window.matchMedia(COMPACT_PANEL_QUERY)
    const onChange = (): void => setCompact(mql.matches)
    onChange()
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [])
  return compact
}

export default function ChatViewDesktop(): JSX.Element {
  const active = useChatStore((s) => s.active)
  const activeServerId = useChatStore((s) => s.activeServerId)
  const threadRootId = useChatStore((s) => s.threadRootId)
  const openThread = useChatStore((s) => s.openThread)
  const openModal = useOpenModal()
  const [panel, setPanel] = useState<SidePanel>(null)
  const compact = useCompactPanel()

  const serverId = active?.kind === 'channel' ? activeServerId : null
  const showThread = !!active && threadRootId !== null
  // A panel left open from another room type (Members from a channel, Info
  // from a DM) has nothing to show here and would leave an empty strip.
  const panelFits = panel === 'search' || panel === 'pins'
    || (panel === 'members' && serverId !== null)
    || (panel === 'info' && active?.kind === 'conversation')
  const sideOpen = !!active && (showThread || panelFits)
  const sideClassName = compact
    ? 'flex absolute inset-y-2 right-2 z-30 rounded-2xl overflow-hidden bg-surface shadow-2xl'
    : 'flex min-h-0 py-2 pr-2'

  return (
    <div className="relative flex-1 min-w-0 h-full flex overflow-hidden" style={{ ['--chat-rail' as string]: 'var(--surface)' }}>
      {/* Rail and list share one docked glass pane, like the app sidebar. */}
      <div className="glass-pane shrink-0 min-h-0 flex m-2 mr-0 rounded-2xl overflow-hidden">
        <ServerRail />
        <div className="w-[264px] shrink-0 min-h-0 flex flex-col">
          {activeServerId === null ? <DmList /> : <ChannelList serverId={activeServerId} />}
        </div>
      </div>
      <main className="relative flex-1 min-w-0 min-h-0 flex">
        {active ? (
          <RoomPane
            key={`${active.kind}:${active.id}`}
            room={active}
            header={<RoomHeader room={active} panel={showThread ? null : panel} onPanel={(p) => { openThread(null); setPanel(p) }} />}
          />
        ) : (
          <EmptyMain />
        )}
        {sideOpen && (
          <div className={sideClassName}>
            {active && showThread && <ThreadPanel room={active} rootId={threadRootId!} onClose={() => openThread(null)} />}
            {active && !showThread && panel === 'search' && <SearchPanel room={active} onClose={() => setPanel(null)} />}
            {active && !showThread && panel === 'pins' && <PinsPanel room={active} onClose={() => setPanel(null)} />}
            {active && !showThread && panel === 'members' && serverId !== null && (
              <MembersPanel serverId={serverId} onClose={() => setPanel(null)} onAddMembers={() => openModal({ kind: 'add-members', serverId })} />
            )}
            {active?.kind === 'conversation' && !showThread && panel === 'info' && (
              <DmInfoPanel conversationId={active.id} onClose={() => setPanel(null)} onAddPeople={() => openModal({ kind: 'add-to-dm', conversationId: active.id })} />
            )}
          </div>
        )}
      </main>
    </div>
  )
}
