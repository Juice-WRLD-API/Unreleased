import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import { ChevronDown, ChevronUp, Crown, Link2, Maximize2, Music2, RefreshCw, Send, Users, X } from 'lucide-react'
import { useStore } from '../store/useStore'
import { useVizStore } from '../store/vizStore'
import { canControlParty, isPartyHost, openPartyDialog, usePartyStore } from '../store/partyStore'
import type { PartyMember } from '../lib/partyApi'
import { formatPartyCode, partyCodeFrom, partyInviteUrl, partyTrackOf, PARTY_MAX_TEXT, samePartyTrack } from '../lib/partyApi'
import { createParty, dismissPartyPending, joinParty, markPartyRead, sendPartyChat } from '../lib/partySocket'
import { syncToParty } from '../lib/partySync'
import { buildImageUrl } from '../lib/juicewrldApi'
import { copyText } from '../lib/clipboard'
import { showAppToast } from '../lib/appToast'
import { useWrldCard } from '../hooks/useWrldCard'
import { FallbackImg } from './ProgressiveCover'

// The listening party as a card in WRLD: what the party is playing, who is
// in, and the chat. Up while this window is in a party (folded on request),
// or opened from WRLD's toolbar to start or join one. Members, settings and
// leaving stay in the full dialog (PartyDialog), one click away in the
// header. Settings > Lyrics & WRLD turns it off.

const HEADER = 48

const iconButton = 'p-1 rounded-lg text-white/40 hover:text-white/80 hover:bg-white/10 transition-colors'
const field = 'flex-1 min-w-0 h-9 rounded-full bg-white/10 px-3.5 text-sm text-white placeholder:text-white/35 outline-none focus-visible:ring-1 focus-visible:ring-white/30'

function Face({ member, ring }: { member: Pick<PartyMember, 'name' | 'avatar' | 'away'>; ring?: boolean }): JSX.Element {
  const [broken, setBroken] = useState(false)
  return (
    <span
      className={`relative w-7 h-7 shrink-0 rounded-full overflow-hidden bg-white/15 text-white/70 text-[11px] font-semibold flex items-center justify-center ${ring ? 'ring-2 ring-black/60' : ''} ${member.away ? 'opacity-40' : ''}`}
      title={member.away ? `${member.name} (reconnecting)` : member.name}
    >
      {member.avatar && !broken
        ? <img src={member.avatar} alt="" className="w-full h-full object-cover" onError={() => setBroken(true)} />
        : (member.name.trim()[0] ?? '?').toUpperCase()}
    </span>
  )
}

function StartOrJoin(): JSX.Element {
  const signedIn = useStore((s) => !!s.account)
  const busy = usePartyStore((s) => s.busy)
  const error = usePartyStore((s) => s.error)
  const [code, setCode] = useState('')

  if (!signedIn) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-center px-6 gap-3">
        <Users size={26} className="text-white/50" />
        <p className="text-white/60 text-sm">Sign in to start a listening party or join a friend’s.</p>
        <button onClick={() => useStore.getState().setShowUserAuth(true)} className="px-4 py-2 rounded-full bg-[var(--accent)] text-white text-sm font-medium">Sign in</button>
      </div>
    )
  }

  const submit = (e: FormEvent): void => {
    e.preventDefault()
    if (!partyCodeFrom(code)) { usePartyStore.setState({ error: 'A party code is six letters and numbers.' }); return }
    void joinParty(partyCodeFrom(code)).catch((err: Error) => usePartyStore.setState({ error: err.message }))
  }

  return (
    <div className="flex-1 flex flex-col justify-center px-5 pb-5 gap-5">
      <div>
        <p className="text-white/85 text-sm font-semibold">Listen together</p>
        <p className="text-white/50 text-xs mt-1">Everyone in the party hears the same song at the same moment, each on their own device.</p>
        <button
          onClick={() => { void createParty().catch((err: Error) => usePartyStore.setState({ error: err.message })) }}
          disabled={!!busy}
          className="mt-3 px-4 py-2 rounded-full bg-[var(--accent)] text-white text-sm font-medium disabled:opacity-50"
        >
          {busy === 'create' ? 'Starting…' : 'Start a party'}
        </button>
      </div>
      <form onSubmit={submit}>
        <p className="text-white/50 text-xs mb-2">Or join one with a code or invite link</p>
        <div className="flex gap-2">
          <input
            value={code}
            onChange={(e) => { setCode(e.target.value); if (error) usePartyStore.setState({ error: '' }) }}
            placeholder="ABC 123"
            aria-label="Party code"
            spellCheck={false}
            maxLength={120}
            className={`${field} font-mono tracking-widest uppercase`}
          />
          <button type="submit" disabled={!!busy || !code.trim()} className="px-4 rounded-full bg-white/15 hover:bg-white/25 text-white text-sm font-medium disabled:opacity-40 shrink-0 transition-colors">
            {busy === 'join' ? 'Joining…' : 'Join'}
          </button>
        </div>
        {error && <p role="alert" className="text-red-400 text-xs mt-2">{error}</p>}
      </form>
    </div>
  )
}

function InParty(): JSX.Element {
  const party = usePartyStore((s) => s.party)!
  const me = usePartyStore((s) => s.me)
  const state = usePartyStore((s) => s.state)
  const following = usePartyStore((s) => s.following)
  const awaitingTap = usePartyStore((s) => s.awaitingTap)
  const messages = usePartyStore((s) => s.messages)
  const pending = usePartyStore((s) => s.pending)
  const control = usePartyStore(canControlParty)
  const host = usePartyStore(isPartyHost)
  const currentTrack = useStore((s) => s.currentTrack)
  const hostName = useMemo(() => party.members.find((m) => m.id === party.hostId)?.name ?? 'The host', [party])
  const [text, setText] = useState('')
  const listRef = useRef<HTMLDivElement>(null)

  // The chat is on screen here, so its lines count as read.
  useEffect(() => { markPartyRead() }, [messages.length])
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages.length, pending.length])

  const track = state?.track ?? null
  const matches = !!track && samePartyTrack(partyTrackOf(currentTrack), track)
  const sources = [matches ? currentTrack?.imageUrl : undefined, buildImageUrl(track?.image)]
  const present = party.members.filter((m) => !m.away)
  const faces = party.members.slice(0, 6)

  const send = (): void => {
    const body = text.trim()
    if (!body) return
    setText('')
    void sendPartyChat(body)
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() }
  }
  const copyInvite = (): void => {
    copyText(partyInviteUrl(party.code)).then(() => showAppToast('Invite link copied.', { tone: 'info' }), () => showAppToast('Couldn’t copy the invite link.'))
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="px-4 pb-3 flex items-center gap-3">
        <div className="w-11 h-11 rounded-lg overflow-hidden bg-white/10 shrink-0 flex items-center justify-center">
          {track && sources.some(Boolean)
            ? <FallbackImg sources={sources} className="w-full h-full object-cover" stallMs={6000} />
            : <Music2 size={18} className="text-white/40" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-white/40">
            {track ? (state?.playing ? 'Playing in the party' : 'Paused') : 'Nothing playing'}
          </p>
          <p className="text-white/90 text-sm font-semibold truncate">{track?.title ?? (control ? 'Play something to start' : `Waiting for ${host ? 'you' : hostName}`)}</p>
          {track && <p className="text-white/50 text-xs truncate">{track.artist || 'Juice WRLD'}</p>}
        </div>
      </div>

      {following && awaitingTap && (
        <p role="status" className="mx-4 mb-3 rounded-xl bg-white/10 px-3 py-2 text-white/80 text-xs">
          Tap anywhere to listen along. Your browser waits for that before it plays sound.
        </p>
      )}
      {!following && (
        <div className="mx-4 mb-3 flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2">
          <p className="text-white/70 text-xs flex-1">You’re listening on your own.</p>
          <button onClick={syncToParty} className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--accent)] text-white text-xs font-medium shrink-0">
            <RefreshCw size={12} /> Sync
          </button>
        </div>
      )}

      <div className="px-4 pb-3 flex items-center gap-2 border-b border-white/10">
        <div className="flex -space-x-2">
          {faces.map((m) => <Face key={m.id} member={m} ring />)}
        </div>
        <span className="text-white/50 text-xs tabular-nums flex items-center gap-1 min-w-0">
          {party.members.length > faces.length && <span>+{party.members.length - faces.length}</span>}
          {present.length} listening
          {party.hostId === me?.id && <Crown size={11} className="text-amber-400 shrink-0" aria-label="You are the host" />}
        </span>
        <button onClick={copyInvite} title="Copy the invite link" className="ml-auto flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-white/60 hover:text-white hover:bg-white/10 transition-colors shrink-0">
          <Link2 size={12} /> Invite
        </button>
      </div>

      <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-1.5">
        {!messages.length && !pending.length && <p className="text-white/35 text-xs py-4 text-center">Say hi to the party.</p>}
        {messages.map((m) => (
          <p key={m.id} className="text-[13px] leading-snug break-words">
            <span className={`font-semibold ${m.user_id === me?.id ? 'text-[var(--accent)]' : 'text-white/90'}`}>{m.name}</span>{' '}
            <span className="text-white/65">{m.text}</span>
          </p>
        ))}
        {pending.map((p) => (
          <p key={p.nonce} className={`text-[13px] leading-snug break-words ${p.error ? '' : 'opacity-50'}`}>
            <span className="font-semibold text-[var(--accent)]">{me?.name ?? 'You'}</span>{' '}
            <span className="text-white/65">{p.text}</span>
            {p.error && (
              <span className="text-red-400 text-xs ml-1.5">
                {p.error}
                <button onClick={() => dismissPartyPending(p.nonce)} className="ml-1 align-middle" aria-label="Dismiss"><X size={11} /></button>
              </span>
            )}
          </p>
        ))}
      </div>
      <div className="p-3 pt-0 flex gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          maxLength={PARTY_MAX_TEXT}
          placeholder="Message the party"
          aria-label="Message the party"
          className={field}
        />
        <button onClick={send} disabled={!text.trim()} aria-label="Send" className="w-9 h-9 rounded-full bg-[var(--accent)] text-white flex items-center justify-center disabled:opacity-40 shrink-0">
          <Send size={14} />
        </button>
      </div>
    </div>
  )
}

export default function WrldPartyWidget(): JSX.Element | null {
  const party = usePartyStore((s) => s.party)
  const unread = usePartyStore((s) => s.unread)
  const playlistLeft = useStore((s) => s.desktop.playlist.inWrld && s.desktop.playlist.side === 'left')
  const { wrldParty, wrldPartyOpen, wrldPartyCollapsed, wrldPartyPlace, wrldPartySize, setWrldPartyOpen, setWrldPartyCollapsed, setWrldPartyPlace, setWrldPartySize } = useVizStore()
  const shown = wrldParty && (!!party || wrldPartyOpen)
  const collapsed = wrldPartyCollapsed && !!party
  const card = useWrldCard({
    width: 340, height: 460, minWidth: 280, minHeight: 300, header: HEADER,
    place: wrldPartyPlace,
    // Across from the 999 FM card (right) and clear of a playlist docked on the left.
    defaultPlace: { x: playlistLeft ? 0.84 : 0.16, y: 0.5 },
    size: wrldPartySize,
    collapsed,
    onPlace: setWrldPartyPlace,
    onSize: setWrldPartySize,
  })

  return (
    // z-[15]: over the layout (z-10, later in the page, so at z-10 it covered the card and took its clicks), under the side menu (z-20).
    <div ref={card.layerRef} className="absolute inset-0 z-[15] overflow-hidden pointer-events-none" style={{ left: 'var(--wrld-left, 0px)', right: 'var(--wrld-right, 0px)' }}>
      {shown && card.ready && (
        <section
          aria-label="Listening party"
          className="absolute pointer-events-auto flex flex-col rounded-[22px] overflow-hidden border border-white/10 bg-black/45 backdrop-blur-2xl shadow-[0_24px_60px_rgba(0,0,0,0.45)] animate-wrld-view-in"
          style={{ left: card.left, top: card.top, width: card.width, height: card.height }}
        >
          <div
            className={`shrink-0 flex items-center gap-1.5 pl-4 pr-3 select-none touch-none ${card.moving ? 'cursor-grabbing' : 'cursor-grab'}`}
            style={{ height: HEADER }}
            {...card.header}
            onDoubleClick={(e) => { if (party && !(e.target as HTMLElement).closest('button')) setWrldPartyCollapsed(!wrldPartyCollapsed) }}
          >
            <Users size={14} className={party ? 'text-[var(--accent)]' : 'text-white/40'} />
            <span className="text-white/80 text-xs font-bold tracking-[0.1em] uppercase">Party</span>
            {party && <span className="text-white/45 text-[11px] font-mono tracking-widest">{formatPartyCode(party.code)}</span>}
            {collapsed && unread > 0 && (
              <span className="min-w-[16px] h-4 px-1 rounded-full bg-red-500/80 text-white text-[10px] font-bold flex items-center justify-center tabular-nums" aria-label={`${unread} new messages`}>
                {unread > 99 ? '99+' : unread}
              </span>
            )}
            <button onClick={() => openPartyDialog()} title="Open the full party: members, settings and leaving" aria-label="Open the full party" className={`ml-auto ${iconButton}`}>
              <Maximize2 size={13} />
            </button>
            {party && (
              <button
                onClick={() => setWrldPartyCollapsed(!wrldPartyCollapsed)}
                title={wrldPartyCollapsed ? 'Open the party card' : 'Fold the party card away'}
                aria-label={wrldPartyCollapsed ? 'Open the party card' : 'Fold the party card away'}
                aria-expanded={!wrldPartyCollapsed}
                className={iconButton}
              >
                {wrldPartyCollapsed ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>
            )}
            {!party && (
              <button onClick={() => setWrldPartyOpen(false)} title="Close the party card" aria-label="Close the party card" className={iconButton}>
                <X size={15} />
              </button>
            )}
          </div>
          {!collapsed && (party ? <InParty /> : <StartOrJoin />)}
          {!collapsed && (
            <div
              role="separator"
              aria-label="Resize the party card (double-click for the default size)"
              title="Drag to resize; double-click for the default size"
              className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize touch-none group"
              {...card.corner}
              onDoubleClick={() => setWrldPartySize(null)}
            >
              <span className="absolute right-1 bottom-1 w-2 h-2 border-r-2 border-b-2 border-white/25 rounded-br-[3px] group-hover:border-white/60 transition-colors" />
            </div>
          )}
        </section>
      )}
    </div>
  )
}
