import { deviceLabel, toggleDevicesPanel, useDevicesPanel, useDevicesStore } from '../../store/devicesStore'
import { useStore } from '../../store/useStore'
import { movePlayback } from '../deviceSync'
import type { PlaybackDevice } from '../devicesApi'
import { renameThisDevice } from '../devicesSocket'
import { asJson, fail, parseArgs, type TermCommand, type TermCtx } from './types'

// The account's connected players: what the devices button in the player bar
// shows (lib/deviceSync.ts). The player commands (play, pause, next, volume…)
// already go to whichever device plays.

const USAGE = [
  'devices [--json]               your connected devices and which one plays',
  'devices play <name | number>   move playback to a device ("here" for this one)',
  'devices rename <name>          name this device',
  'devices open                   open the devices panel',
].join('\n  ')

const SUBS = ['play', 'rename', 'open']

function listed(): PlaybackDevice[] {
  const { me, devices } = useDevicesStore.getState()
  return [...devices].sort((a, b) => Number(b.id === me) - Number(a.id === me))
}

function needConnection(): void {
  const { status } = useDevicesStore.getState()
  if (status === 'open') return
  if (!useStore.getState().account) fail('sign in first: devices are found through your account')
  if (!useStore.getState().connectDevices) fail('switched off (set connect-devices on)')
  fail('not connected to your devices right now')
}

function pick(word: string): PlaybackDevice {
  const devices = listed()
  const q = word.toLowerCase()
  if (q === 'here' || q === 'me') return devices[0]
  const byNumber = /^\d+$/.test(q) ? devices[Number(q) - 1] : undefined
  if (byNumber) return byNumber
  const named = devices.map((d) => ({ d, label: deviceLabel(d, devices).toLowerCase() }))
  const exact = named.filter((n) => n.label === q)
  const hits = exact.length ? exact : named.filter((n) => n.label.includes(q))
  if (hits.length !== 1) fail(hits.length ? `"${word}" matches ${hits.map((h) => deviceLabel(h.d, devices)).join(', ')}` : `no device "${word}" (devices for the list)`)
  return hits[0].d
}

function printDevices(ctx: TermCtx): void {
  needConnection()
  const { me, active, state } = useDevicesStore.getState()
  const devices = listed()
  devices.forEach((d, i) => {
    const on = d.id === active
    const playing = d.id === me ? useStore.getState().isPlaying : !!state?.playing
    const notes = [d.id === me ? 'this device' : '', !d.online ? 'reconnecting' : on ? (playing ? 'playing' : 'paused') : ''].filter(Boolean)
    ctx.print(`${on ? '▶' : ' '} ${i + 1}  ${deviceLabel(d, devices)}${notes.length ? `  (${notes.join(', ')})` : ''}`, on ? 'ok' : 'plain')
  })
  if (devices.length < 2) ctx.print('open Unreleased on another device with the same account and it shows up here', 'dim')
}

export const DEVICE_COMMANDS: TermCommand[] = [
  {
    name: 'devices', aliases: ['device'], group: 'Player', usage: 'devices [play <name | number | here> | rename <name> | open]',
    description: 'Your other devices: see what they play, control them, and move playback between them',
    covers: ['devicesApi.fetchDevicesTicket', 'devicesSocket.renameThisDevice', 'deviceSync.movePlayback'],
    complete: (before, partial) => {
      const p = partial.toLowerCase()
      if (before.length === 0) return SUBS.filter((v) => v.startsWith(p))
      if (before[0] === 'play' && before.length === 1) {
        const devices = listed()
        return ['here', ...devices.map((d) => deviceLabel(d, devices))].filter((n) => n.toLowerCase().startsWith(p))
      }
      return []
    },
    run: async (args, ctx) => {
      const { rest, bool } = parseArgs(args, [])
      const sub = (rest.shift() ?? '').toLowerCase()
      if (!sub) {
        const { status, me, active, devices, state } = useDevicesStore.getState()
        if (asJson(ctx, bool.has('json'), { status, me, active, devices, state })) return
        printDevices(ctx)
        return
      }
      switch (sub) {
        case 'play': {
          needConnection()
          const word = rest.join(' ').trim()
          if (!word) fail('usage: devices play <name | number | here>')
          const to = pick(word)
          const label = deviceLabel(to, useDevicesStore.getState().devices)
          if (to.id === useDevicesStore.getState().active) { ctx.print(`already on ${label}`, 'dim'); return }
          if (!useStore.getState().currentTrack) fail('nothing is playing to move')
          movePlayback(to.id)
          ctx.print(`moving playback to ${label}`, 'ok')
          return
        }
        case 'rename': {
          const name = rest.join(' ').trim()
          if (!name) fail('usage: devices rename <name>')
          renameThisDevice(name)
          ctx.print(`this device is now "${name.slice(0, 40)}"`, 'ok')
          return
        }
        case 'open':
          needConnection()
          if (!useDevicesPanel.getState().open) toggleDevicesPanel()
          return
        default:
          fail(`usage:\n  ${USAGE}`)
      }
    },
  },
]
