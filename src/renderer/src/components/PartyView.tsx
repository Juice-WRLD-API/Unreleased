import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import { ChevronLeft, Copy, Crown, Link2, LogOut, Music2, PartyPopper, RefreshCw, Send, UserMinus, Users, X } from 'lucide-react'
import { useStorePick } from '../store/useStore'
import { canControlParty, isPartyHost, usePartyStore } from '../store/partyStore'
import type { PartyMember, PartyState } from '../lib/partyApi'
import { formatPartyCode, partyCodeFrom, partyInviteUrl, partyTrackOf, PARTY_MAX_TEXT, rememberPartyInvite, samePartyTrack, takePartyInvite } from '../lib/partyApi'
import {
  createParty, currentPosition, dismissPartyPending, endParty, joinParty, leaveParty, makePartyHost,
  markPartyRead, removeFromParty, sendPartyChat, setPartySettings,
} from '../lib/partySocket'
import { syncToParty } from '../lib/partySync'
import { buildImageUrl } from '../lib/juicewrldApi'
import { copyText } from '../lib/clipboard'
import { showAppToast } from '../lib/appToast'
import { glassPillButton, GLASS_SEARCH, GLASS_SEARCH_WRAP } from './glassControls'
import { SettingsGroup, Row, Toggle } from './SettingsRow'
import { FallbackImg } from './ProgressiveCover'

/** The code in the address bar (/party/ABC123), when the page opened from an invite. */
function codeFromLocation(): string {
  return partyCodeFrom(window.location.pathname) || partyCodeFrom(new URLSearchParams(window.location.search).get('code') ?? '')
}

function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function Avatar({ member, size = 32 }: { member: Pick<PartyMember, 'name' | 'avatar'>; size?: number }): JSX.Element {
  const [broken, setBroken] = useState(false)
  const initial = (member.name.trim()[0] ?? '?').toUpperCase()
  return (
    <span
      className="relative shrink-0 rounded-full overflow-hidden bg-[var(--fill-strong)] text-text-secondary flex items-center justify-center font-semibold"
      style={{ width: size, height: size, fontSize: size * 0.42 }}
      aria-hidden
    >
      {member.avatar && !broken
        ? <img src={member.avatar} alt="" className="w-full h-full object-cover" onError={() => setBroken(true)} />
        : initial}
    </span>
  )
}

function StartOrJoin({ signedIn }: { signedIn: boolean }): JSX.Element {
  const { setShowUserAuth } = useStorePick('setShowUserAuth')
  const busy = usePartyStore((s) => s.busy)
  const error = usePartyStore((s) => s.error)
  const [code, setCode] = useState(codeFromLocation)
  const tried = useRef(false)

  const join = (value = code): void => {
    void joinParty(partyCodeFrom(value)).catch((e: Error) => usePartyStore.setState({ error: e.message }))
  }

  // An invite link joins straight away once signed in.
  useEffect(() => {
    const fromLink = codeFromLocation()
    if (!fromLink) return
    if (!signedIn) { rememberPartyInvite(fromLink); return }
    if (tried.current) return
    tried.current = true
    takePartyInvite()
    // Used up: left in the address bar it would rejoin the party after Leave.
    window.history.replaceState(window.history.state, '', '/party')
    join(fromLink)
  }, [signedIn])

  const submit = (e: FormEvent): void => {
    e.preventDefault()
    if (!partyCodeFrom(code)) { usePartyStore.setState({ error: 'A party code is six letters and numbers.' }); return }
    join()
  }

  if (!signedIn) {
    return (
      <section className="glass-pane rounded-2xl p-6 text-center max-w-lg mx-auto">
        <Users size={28} className="mx-auto text-accent mb-3" />
        <h2 className="text-text-primary text-lg font-semibold">Listen together</h2>
        <p className="text-text-secondary text-sm mt-1.5">Sign in to start a listening party or join a friend’s. Everyone hears the same song at the same moment, wherever they are.</p>
        <button onClick={() => setShowUserAuth(true)} className="mt-4 px-4 py-2 rounded-full bg-accent text-white text-sm font-medium">Sign in</button>
      </section>
    )
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section className="glass-pane rounded-2xl p-5 flex flex-col">
        <PartyPopper size={24} className="text-accent mb-2" />
        <h2 className="text-text-primary text-base font-semibold">Start a party</h2>
        <p className="text-text-secondary text-sm mt-1 flex-1">You get a code to send to friends. What you play, they hear, in sync. Each person streams on their own device.</p>
        <button
          onClick={() => { void createParty().catch((e: Error) => usePartyStore.setState({ error: e.message })) }}
          disabled={!!busy}
          className="mt-4 self-start px-4 py-2 rounded-full bg-accent text-white text-sm font-medium disabled:opacity-50"
        >
          {busy === 'create' ? 'Starting…' : 'Start a party'}
        </button>
      </section>
      <section className="glass-pane rounded-2xl p-5">
        <Link2 size={24} className="text-accent mb-2" />
        <h2 className="text-text-primary text-base font-semibold">Join a party</h2>
        <p className="text-text-secondary text-sm mt-1">Enter the code a friend sent you, or paste their invite link.</p>
        <form onSubmit={submit} className="mt-4 flex gap-2">
          <div className={`${GLASS_SEARCH_WRAP} flex-1`}>
            <input
              value={code}
              onChange={(e) => { setCode(e.target.value); if (error) usePartyStore.setState({ error: '' }) }}
              placeholder="ABC 123"
              aria-label="Party code"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={120}
              className={`${GLASS_SEARCH} px-4 font-mono tracking-widest uppercase`}
            />
          </div>
          <button type="submit" disabled={!!busy || !code.trim()} className="px-4 rounded-full bg-accent text-white text-sm font-medium disabled:opacity-50">
            {busy === 'join' ? 'Joining…' : 'Join'}
          </button>
        </form>
        {error && <p role="alert" className="text-red-400 text-xs mt-2">{error}</p>}
      </section>
    </div>
  )
}

function NowPlayingCard({ state, hostName }: { state: PartyState | null; hostName: string }): JSX.Element {
  const { currentTrack } = useStorePick('currentTrack')
  const following = usePartyStore((s) => s.following)
  const awaitingTap = usePartyStore((s) => s.awaitingTap)
  const control = usePartyStore(canControlParty)
  const [, setNow] = useState(0)
  useEffect(() => {
    if (!state?.playing) return
    const id = setInterval(() => setNow((n) => n + 1), 1000)
    return () => clearInterval(id)
  }, [state?.playing])

  const track = state?.track ?? null
  const mine = partyTrackOf(currentTrack)
  const matches = !!track && samePartyTrack(mine, track)
  const position = state ? currentPosition(state) : 0
  const sources = [matches ? currentTrack?.imageUrl : undefined, buildImageUrl(track?.image)]

  return (
    <section className="glass-pane rounded-2xl p-4">
      <div className="flex items-center gap-4">
        <div className="w-20 h-20 rounded-xl overflow-hidden bg-[var(--fill)] shrink-0 flex items-center justify-center">
          {track && sources.some(Boolean)
            ? <FallbackImg sources={sources} className="w-full h-full object-cover" stallMs={6000} />
            : <Music2 size={28} className="text-text-muted" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
            {track ? (state?.playing ? 'Playing in the party' : 'Paused') : 'Nothing playing'}
          </p>
          <p className="text-text-primary text-base font-semibold truncate">{track?.title ?? (control ? 'Play something to start' : `Waiting for ${hostName}`)}</p>
          {track && <p className="text-text-secondary text-sm truncate">{track.artist || 'Juice WRLD'}</p>}
          {track && (
            <p className="text-text-muted text-xs mt-0.5 tabular-nums">
              {clock(position)}{track.duration ? ` / ${clock(track.duration)}` : ''}
            </p>
          )}
        </div>
      </div>
      {!track && state && !control && (
        <p className="text-text-muted text-xs mt-3">{hostName} is playing something only they have (a local or donor file), so it can’t be shared.</p>
      )}
      {following && awaitingTap && (
        <p role="status" className="mt-3 rounded-xl bg-[var(--fill)] px-3 py-2 text-text-primary text-xs">
          Tap anywhere to listen along. Your browser waits for that before it plays sound.
        </p>
      )}
      {!following && (
        <div className="mt-3 flex items-center gap-3 rounded-xl bg-[var(--fill)] px-3 py-2">
          <p className="text-text-secondary text-xs flex-1">You’re listening on your own. The party keeps going without you until you sync.</p>
          <button onClick={syncToParty} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-accent text-white text-xs font-medium shrink-0">
            <RefreshCw size={12} /> Sync
          </button>
        </div>
      )}
      <p className="text-text-muted text-xs mt-3">
        {control
          ? 'What you play here is what everyone in the party hears.'
          : `${hostName} picks what plays. Pausing or playing something yourself takes you out of sync.`}
      </p>
    </section>
  )
}

function MemberRow({ member, hostId, meId, canManage }: { member: PartyMember; hostId: number; meId: number; canManage: boolean }): JSX.Element {
  const isHost = member.id === hostId
  const isMe = member.id === meId
  return (
    <li className="flex items-center gap-3 py-2.5 border-b border-[var(--border)] last:border-b-0">
      <span className={member.away ? 'opacity-40' : ''}><Avatar member={member} /></span>
      <div className="min-w-0 flex-1">
        <p className="text-text-primary text-sm truncate flex items-center gap-1.5">
          {member.name}{isMe && <span className="text-text-muted text-xs">(you)</span>}
          {isHost && <Crown size={13} className="text-amber-400 shrink-0" aria-label="Host" />}
        </p>
        <p className="text-text-muted text-[11px]">{member.away ? 'Reconnecting…' : isHost ? 'Host' : 'Listening'}</p>
      </div>
      {canManage && !isMe && (
        <div className="flex items-center gap-1">
          {!member.away && (
            <button onClick={() => makePartyHost(member.id)} title="Make host" aria-label={`Make ${member.name} host`} className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-[var(--fill)]">
              <Crown size={15} />
            </button>
          )}
          <button onClick={() => removeFromParty(member.id)} title="Remove from party" aria-label={`Remove ${member.name}`} className="p-1.5 rounded-lg text-text-muted hover:text-red-400 hover:bg-[var(--fill)]">
            <UserMinus size={15} />
          </button>
        </div>
      )}
    </li>
  )
}

function PartyChat(): JSX.Element {
  const messages = usePartyStore((s) => s.messages)
  const pending = usePartyStore((s) => s.pending)
  const me = usePartyStore((s) => s.me)
  const [text, setText] = useState('')
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => { markPartyRead() }, [messages.length])
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages.length, pending.length])

  const submit = (): void => {
    const body = text.trim()
    if (!body) return
    setText('')
    void sendPartyChat(body)
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() }
  }

  return (
    <section className="glass-pane rounded-2xl flex flex-col min-h-[320px] max-h-[60vh] md:max-h-none md:h-full overflow-hidden">
      <h3 className="px-4 pt-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-text-muted">Chat</h3>
      <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto px-4 space-y-2 pb-2">
        {!messages.length && !pending.length && <p className="text-text-muted text-xs py-6 text-center">Say hi to the party.</p>}
        {messages.map((m) => (
          <p key={m.id} className="text-sm break-words">
            <span className={`font-semibold ${m.user_id === me?.id ? 'text-accent' : 'text-text-primary'}`}>{m.name}</span>{' '}
            <span className="text-text-secondary">{m.text}</span>
          </p>
        ))}
        {pending.map((p) => (
          <p key={p.nonce} className={`text-sm break-words ${p.error ? '' : 'opacity-50'}`}>
            <span className="font-semibold text-accent">{me?.name ?? 'You'}</span>{' '}
            <span className="text-text-secondary">{p.text}</span>
            {p.error && (
              <span className="text-red-400 text-xs ml-1.5">
                {p.error}
                <button onClick={() => dismissPartyPending(p.nonce)} className="ml-1 align-middle" aria-label="Dismiss"><X size={11} /></button>
              </span>
            )}
          </p>
        ))}
      </div>
      <div className="p-3 border-t border-[var(--border)] flex gap-2">
        <div className={`${GLASS_SEARCH_WRAP} flex-1`}>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKey}
            maxLength={PARTY_MAX_TEXT}
            placeholder="Message the party"
            aria-label="Message the party"
            className={`${GLASS_SEARCH} px-4`}
          />
        </div>
        <button onClick={submit} disabled={!text.trim()} aria-label="Send" className="w-10 h-10 md:w-9 md:h-9 rounded-full bg-accent text-white flex items-center justify-center disabled:opacity-40 shrink-0">
          <Send size={15} />
        </button>
      </div>
    </section>
  )
}

function InParty(): JSX.Element {
  const party = usePartyStore((s) => s.party)!
  const me = usePartyStore((s) => s.me)!
  const state = usePartyStore((s) => s.state)
  const status = usePartyStore((s) => s.status)
  const host = usePartyStore(isPartyHost)
  const hostName = useMemo(() => party.members.find((m) => m.id === party.hostId)?.name ?? 'The host', [party])
  const present = party.members.filter((m) => !m.away).length

  const copy = (text: string, what: string): void => {
    copyText(text).then(() => showAppToast(`${what} copied.`, { tone: 'info' }), () => showAppToast(`Couldn’t copy the ${what.toLowerCase()}.`))
  }

  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <div className="space-y-4 min-w-0">
        <section className="glass-pane rounded-2xl p-4 flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">Party code</p>
            <p className="text-text-primary text-3xl font-bold font-mono tracking-[0.2em]">{formatPartyCode(party.code)}</p>
            {status !== 'open' && <p className="text-amber-400 text-xs mt-0.5">Reconnecting…</p>}
          </div>
          <div className="flex gap-2">
            <button onClick={() => copy(partyInviteUrl(party.code), 'Invite link')} className={glassPillButton(false)}><Link2 size={14} /> Copy invite</button>
            <button onClick={() => copy(party.code, 'Code')} className={glassPillButton(false)}><Copy size={14} /> Code</button>
          </div>
        </section>

        <NowPlayingCard state={state} hostName={host ? 'You' : hostName} />

        <SettingsGroup title={`In the party · ${present}`}>
          <ul>
            {party.members.map((m) => <MemberRow key={m.id} member={m} hostId={party.hostId} meId={me.id} canManage={host} />)}
          </ul>
        </SettingsGroup>

        {host && (
          <SettingsGroup title="Party settings" footer="Locking keeps new people out; anyone already in can still come back.">
            <Row icon={Music2} iconColor="#8b5cf6" label="Everyone can control playback" sub="Anyone can play, pause, skip and seek for the party">
              <Toggle on={party.everyoneControls} onClick={() => setPartySettings({ everyoneControls: !party.everyoneControls })} />
            </Row>
            <Row icon={Users} iconColor="#0ea5e9" label="Lock the party" sub="No one new can join">
              <Toggle on={party.locked} onClick={() => setPartySettings({ locked: !party.locked })} />
            </Row>
          </SettingsGroup>
        )}

        <div className="flex flex-wrap gap-2">
          <button onClick={leaveParty} className={glassPillButton(false)}><LogOut size={14} /> Leave party</button>
          {host && (
            <button onClick={endParty} className="h-10 md:h-9 px-3.5 rounded-full text-xs font-medium text-white bg-red-500/90 hover:bg-red-500 flex items-center gap-1.5">
              <X size={14} /> End for everyone
            </button>
          )}
        </div>
      </div>
      <div className="min-w-0 md:sticky md:top-4 md:h-[min(36rem,calc(100vh-12rem))]">
        <PartyChat />
      </div>
    </div>
  )
}

export default function PartyView(): JSX.Element {
  const { setActiveView, previousView, account } = useStorePick('setActiveView', 'previousView', 'account')
  const backView = previousView && previousView !== 'party' ? previousView : 'home'
  const party = usePartyStore((s) => s.party)
  const status = usePartyStore((s) => s.status)
  const wanted = status === 'connecting' && !party

  useEffect(() => { markPartyRead() }, [])

  // In a party the invite code has done its job (see StartOrJoin).
  useEffect(() => {
    if (party && window.location.pathname.startsWith('/party/')) window.history.replaceState(window.history.state, '', '/party')
  }, [party?.code])

  return (
    <div className="flex-1 min-h-0 overflow-y-auto pb-player">
      <div className="w-full max-w-5xl mx-auto px-4 md:px-6 pt-6 pb-12">
        <div className="flex items-center gap-3 mb-5">
          <button
            onClick={() => setActiveView(backView)}
            title="Back"
            aria-label="Back"
            className="p-1 -ml-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-overlay transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <ChevronLeft size={18} />
          </button>
          <h1 className="text-text-primary text-xl font-bold">Listening party</h1>
        </div>
        {party
          ? <InParty />
          : wanted && !usePartyStore.getState().busy
            ? <p className="text-text-muted text-sm">Rejoining your party…</p>
            : <StartOrJoin signedIn={!!account} />}
      </div>
    </div>
  )
}
