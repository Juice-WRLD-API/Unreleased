import { useStore } from '../../store/useStore'
import { canControlParty, isPartyHost, openPartyDialog, setUseHostEq, usePartyStore } from '../../store/partyStore'
import { formatPartyCode, partyCodeFrom, partyInviteUrl } from '../partyApi'
import {
  createParty, currentPosition, endParty, joinParty, leaveParty, makePartyHost, removeFromParty,
  sendPartyChat, setPartySettings,
} from '../partySocket'
import { syncToParty } from '../partySync'
import { asJson, confirmAction, fail, parseArgs, type TermCommand, type TermCtx } from './types'

// Listening parties from the terminal: the same socket and player sync as the
// party dialog (lib/partySocket.ts, lib/partySync.ts).

const USAGE = [
  'party [--json]                      the party you are in',
  'party start                         start one and print its code',
  'party join <code | invite link>',
  'party leave',
  'party end [-y]                      host: end it for everyone',
  'party say <text>                    post in the party chat',
  'party chat [--limit N] [--json]     the last lines',
  'party sync                          follow the party again after playing on your own',
  'party eq <on|off>                   hear the party through the host’s EQ (on by default)',
  'party control <on|off>              host: let everyone control playback',
  'party lock <on|off>                 host: keep new people out',
  'party host <member>                 host: hand the party over',
  'party kick <member>                 host: remove someone',
  'party invite                        print the invite link',
  'party open                          open the party page',
].join('\n  ')

const SUBS = ['start', 'join', 'leave', 'end', 'say', 'chat', 'sync', 'eq', 'control', 'lock', 'host', 'kick', 'invite', 'open']

function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function needParty(): NonNullable<ReturnType<typeof usePartyStore.getState>['party']> {
  const party = usePartyStore.getState().party
  if (!party) fail('not in a party (party start, or party join <code>)')
  return party as NonNullable<typeof party>
}

function needHost(): void {
  needParty()
  if (!isPartyHost(usePartyStore.getState())) fail('only the host can do that')
}

function onOff(word: string | undefined): boolean {
  const w = (word ?? '').toLowerCase()
  if (w === 'on' || w === 'yes' || w === 'true') return true
  if (w === 'off' || w === 'no' || w === 'false') return false
  return fail('say on or off')
}

function findMember(word: string | undefined): number {
  const party = needParty()
  if (!word) fail('name a member (party for the list)')
  const n = Number(word)
  const byId = party.members.find((m) => m.id === n)
  if (byId) return byId.id
  const q = (word as string).toLowerCase()
  const hits = party.members.filter((m) => m.name.toLowerCase() === q)
  const loose = hits.length ? hits : party.members.filter((m) => m.name.toLowerCase().includes(q))
  if (loose.length !== 1) fail(loose.length ? `"${word}" matches ${loose.map((m) => m.name).join(', ')}` : `no member "${word}"`)
  return loose[0].id
}

function printParty(ctx: TermCtx): void {
  const s = usePartyStore.getState()
  const party = s.party
  if (!party) {
    ctx.print(s.status === 'connecting' ? 'rejoining your party…' : 'not in a party', 'dim')
    return
  }
  const host = party.members.find((m) => m.id === party.hostId)
  ctx.print(`party ${formatPartyCode(party.code)}  · ${party.members.filter((m) => !m.away).length} listening${s.status === 'open' ? '' : ' · reconnecting'}`, 'plain')
  ctx.print(`invite: ${partyInviteUrl(party.code)}`, 'dim')
  const st = s.state
  if (st?.track) ctx.print(`${st.playing ? 'playing' : 'paused'}: ${st.track.title}${st.track.artist ? ` - ${st.track.artist}` : ''}  ${clock(currentPosition(st))}${st.track.duration ? ` / ${clock(st.track.duration)}` : ''}`, 'plain')
  else ctx.print(st ? 'the host is playing something only they have' : 'nothing playing yet', 'dim')
  const next = s.queue?.tracks ?? []
  if (next.length) ctx.print(`up next: ${next.slice(0, 3).map((t) => t.title).join(', ')}${next.length > 3 || s.queue?.more ? ', …' : ''}  (${next.length}${s.queue?.more ? '+' : ''})`, 'dim')
  ctx.print(`control: ${party.everyoneControls ? 'everyone' : `${host?.name ?? 'host'} only`}${party.locked ? ' · locked' : ''}${canControlParty(s) ? ' · you control playback' : ''}${s.following ? '' : ' · you are not in sync (party sync)'}`, 'dim')
  for (const m of party.members) {
    ctx.print(`  ${m.id === party.hostId ? '★' : ' '} ${m.name}${m.id === s.me?.id ? ' (you)' : ''}${m.away ? '  reconnecting' : ''}   #${m.id}`, m.away ? 'dim' : 'plain')
  }
}

export const PARTY_COMMANDS: TermCommand[] = [
  {
    name: 'party', group: 'Player', usage: 'party [start | join | leave | end | say | chat | sync | eq | control | lock | host | kick | invite | open] ...',
    description: 'Listening parties: start one or join with a code, and everyone hears the same song at the same moment',
    covers: [
      'partyApi.fetchPartyTicket', 'partyApi.trackFromParty', 'partySync.syncToParty',
      'partySocket.createParty', 'partySocket.joinParty', 'partySocket.leaveParty', 'partySocket.endParty',
      'partySocket.sendPartyChat', 'partySocket.setPartySettings', 'partySocket.makePartyHost',
      'partySocket.removeFromParty', 'partySocket.requestPartySync',
    ],
    complete: (before, partial) => {
      const p = partial.toLowerCase()
      if (before.length === 0) return SUBS.filter((v) => v.startsWith(p))
      if ((before[0] === 'control' || before[0] === 'lock' || before[0] === 'eq') && before.length === 1) return ['on', 'off'].filter((v) => v.startsWith(p))
      if ((before[0] === 'host' || before[0] === 'kick') && before.length === 1) {
        return (usePartyStore.getState().party?.members ?? []).map((m) => m.name).filter((n) => n.toLowerCase().startsWith(p))
      }
      return []
    },
    run: async (args, ctx) => {
      const { rest, bool, value } = parseArgs(args, ['limit'])
      const sub = (rest.shift() ?? '').toLowerCase()
      const json = bool.has('json')
      if (!sub) {
        const s = usePartyStore.getState()
        if (asJson(ctx, json, { status: s.status, party: s.party, state: s.state, queue: s.queue, following: s.following, useHostEq: s.useHostEq })) return
        printParty(ctx)
        return
      }
      switch (sub) {
        case 'start': {
          if (usePartyStore.getState().party) fail('already in a party (party leave first)')
          const code = await createParty()
          ctx.print(`party ${formatPartyCode(code)} started. Send friends the code or ${partyInviteUrl(code)}`, 'ok')
          return
        }
        case 'join': {
          const code = partyCodeFrom(rest.join(' '))
          if (!code) fail('usage: party join <code | invite link>')
          await joinParty(code)
          printParty(ctx)
          return
        }
        case 'leave':
          needParty()
          leaveParty()
          ctx.print('left the party', 'ok')
          return
        case 'end':
          needHost()
          if (!(await confirmAction(ctx, 'End the party for everyone?', bool.has('y')))) return
          endParty()
          return
        case 'say': {
          needParty()
          const text = rest.join(' ').trim()
          if (!text) fail('usage: party say <text>')
          if (!(await sendPartyChat(text))) fail(usePartyStore.getState().pending.find((p) => p.text === text)?.error ?? 'not sent')
          ctx.print('sent', 'ok')
          return
        }
        case 'chat': {
          needParty()
          const limit = Math.max(1, Math.min(200, Number(value.get('limit') ?? 20) || 20))
          const lines = usePartyStore.getState().messages.slice(-limit)
          if (asJson(ctx, json, lines)) return
          if (!lines.length) { ctx.print('no messages yet', 'dim'); return }
          for (const m of lines) ctx.print(`${m.name}: ${m.text}`, 'plain')
          return
        }
        case 'sync':
          needParty()
          if (canControlParty(usePartyStore.getState()) && usePartyStore.getState().state?.by === usePartyStore.getState().me?.id) {
            ctx.print('you are the one playing; everyone follows you', 'dim')
            return
          }
          syncToParty()
          ctx.print('following the party', 'ok')
          return
        case 'eq': {
          if (!rest[0]) {
            ctx.print(usePartyStore.getState().useHostEq ? 'you hear parties through the host’s EQ' : 'you hear parties through your own EQ', 'plain')
            return
          }
          const on = onOff(rest[0])
          setUseHostEq(on)
          ctx.print(on ? 'hearing the party through the host’s EQ' : 'hearing the party through your own EQ', 'ok')
          return
        }
        case 'control':
          needHost()
          setPartySettings({ everyoneControls: onOff(rest[0]) })
          ctx.print(onOff(rest[0]) ? 'everyone can control playback' : 'only you control playback', 'ok')
          return
        case 'lock':
          needHost()
          setPartySettings({ locked: onOff(rest[0]) })
          ctx.print(onOff(rest[0]) ? 'locked: no one new can join' : 'unlocked', 'ok')
          return
        case 'host': {
          needHost()
          const id = findMember(rest.join(' '))
          if (id === usePartyStore.getState().me?.id) fail('you are already the host')
          makePartyHost(id)
          return
        }
        case 'kick': {
          needHost()
          const id = findMember(rest.join(' '))
          if (id === usePartyStore.getState().me?.id) fail('use party leave or party end')
          removeFromParty(id)
          return
        }
        case 'invite': {
          const party = needParty()
          ctx.print(partyInviteUrl(party.code), 'plain')
          return
        }
        case 'open':
          openPartyDialog()
          return
        default:
          fail(`usage:\n  ${USAGE}`)
      }
    },
  },
]
